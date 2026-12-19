import { supabase } from '../lib/supabase';
import type { Post } from '../types/campusly';

export type FlipEmoji = '❤️' | '🔥' | '😂' | '💀' | '👏';

export const FLIP_EMOJIS: FlipEmoji[] = ['❤️', '🔥', '😂', '💀', '👏'];

export type FlipChaosKind =
  | 'dash'
  | 'nitro_rush'
  | 'apex_drift'
  | 'stack'
  | 'flap'
  | 'snake'
  | 'scare_hallway'
  | 'scare_door'
  | 'scare_mirror'
  | 'scare_woods'
  | 'scare_attic'
  | 'scare_stairwell'
  | 'scare_window'
  | 'scare_elevator'
  | 'trivia'
  | 'stop5'
  | 'reflex'
  | 'color_lie'
  | 'frenzy'
  | 'bomb'
  | 'glitch'
  | 'doors'
  | 'fortune';

const ARCADE_KINDS: FlipChaosKind[] = [
  'nitro_rush',
  'dash',
  'apex_drift',
  'stack',
  'flap',
  'snake',
];

const SCARE_KINDS: FlipChaosKind[] = [
  'scare_hallway',
  'scare_door',
  'scare_mirror',
  'scare_woods',
  'scare_attic',
  'scare_stairwell',
  'scare_window',
  'scare_elevator',
];

const QUICK_CHAOS_KINDS: FlipChaosKind[] = [
  'trivia',
  'stop5',
  'reflex',
  'color_lie',
  'frenzy',
  'bomb',
  'glitch',
  'doors',
  'fortune',
];

const RECENT_STORAGE_KEY = 'campusly_flip_seen_v3';
const MAX_RECENT_KEYS = 64;

export interface FlipReactionBurstEvent {
  cardId: string;
  emoji: FlipEmoji;
  senderId: string;
  nonce: string;
}

export interface FlipLivePostEvent {
  post: Post;
}

export interface FlipChannelHandle {
  sendReactionBurst: (cardId: string, emoji: FlipEmoji) => void;
  sendNewDrop: (post: Post) => void;
  unsubscribe: () => void;
}

const CHANNEL_NAME = 'campusly_flip_live_v1';

export function subscribeFlipLive(input: {
  uid: string;
  displayName: string;
  onPresenceCount: (count: number) => void;
  onReactionBurst: (event: FlipReactionBurstEvent) => void;
  onNewDrop: (event: FlipLivePostEvent) => void;
}): FlipChannelHandle {
  const channel = supabase.channel(CHANNEL_NAME, {
    config: {
      presence: { key: input.uid },
      broadcast: { self: false },
    },
  });

  const syncPresence = () => {
    try {
      const state = channel.presenceState();
      const count = Object.keys(state).length;
      input.onPresenceCount(Math.max(1, count));
    } catch {
      input.onPresenceCount(1);
    }
  };

  channel
    .on('presence', { event: 'sync' }, syncPresence)
    .on('presence', { event: 'join' }, syncPresence)
    .on('presence', { event: 'leave' }, syncPresence)
    .on('broadcast', { event: 'reaction_burst' }, ({ payload }) => {
      if (payload && typeof payload.cardId === 'string' && typeof payload.emoji === 'string') {
        input.onReactionBurst(payload as FlipReactionBurstEvent);
      }
    })
    .on('broadcast', { event: 'new_drop' }, ({ payload }) => {
      if (payload && payload.post && typeof payload.post.id === 'string') {
        input.onNewDrop(payload as FlipLivePostEvent);
      }
    })
    .subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        try {
          await channel.track({
            uid: input.uid,
            name: input.displayName,
            joinedAt: new Date().toISOString(),
          });
        } catch {
          return;
        }
      }
    });

  return {
    sendReactionBurst(cardId, emoji) {
      void channel.send({
        type: 'broadcast',
        event: 'reaction_burst',
        payload: {
          cardId,
          emoji,
          senderId: input.uid,
          nonce: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        } satisfies FlipReactionBurstEvent,
      });
    },
    sendNewDrop(post) {
      void channel.send({
        type: 'broadcast',
        event: 'new_drop',
        payload: { post } satisfies FlipLivePostEvent,
      });
    },
    unsubscribe() {
      void supabase.removeChannel(channel);
    },
  };
}

export type FlipCardItem =
  | { id: string; kind: 'post'; post: Post; themeIndex: number }
  | { id: string; kind: 'chaos'; chaosKind: FlipChaosKind; themeIndex: number; salt: number }
  | { id: string; kind: 'drop_cta'; themeIndex: number };

function shuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function loadRecentFlipKeys(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function recordSeenFlipKey(key: string): void {
  try {
    const prev = loadRecentFlipKeys().filter((k) => k !== key);
    prev.push(key);
    window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(prev.slice(-MAX_RECENT_KEYS)));
  } catch {
    return;
  }
}

const CHAOS_THEME_MAP: Record<FlipChaosKind, number> = {
  dash: 1,
  nitro_rush: 0,
  apex_drift: 2,
  stack: 4,
  flap: 2,
  snake: 3,
  scare_hallway: 3,
  scare_door: 3,
  scare_mirror: 3,
  scare_woods: 3,
  scare_attic: 3,
  scare_stairwell: 3,
  scare_window: 3,
  scare_elevator: 3,
  trivia: 0,
  stop5: 0,
  reflex: 2,
  color_lie: 3,
  frenzy: 1,
  bomb: 5,
  glitch: 3,
  doors: 4,
  fortune: 4,
};

function makeSalt(seedNonce: number, waveIndex: number, step: number): number {
  return Math.abs((seedNonce + waveIndex * 37 + step * 13 + Math.floor(Math.random() * 997)) % 100000);
}

/**
 * Generates an infinite-scroll wave of unpredictable, non-repeating cards
 * interleaving real 60fps arcade games, 4 distinct horror Reel jumpscares,
 * trivia, quick micro-games, and real student posts while honoring recent history.
 */
export function buildFlipWave(
  posts: Post[],
  seedNonce: number,
  waveIndex: number,
  recentKeys: string[] = [],
  existingKindsTail: FlipChaosKind[] = [],
): FlipCardItem[] {
  const recentSet = new Set(recentKeys.slice(-22));
  const lastKind = existingKindsTail[existingKindsTail.length - 1];

  const prioritizeFresh = (pool: FlipChaosKind[]) => {
    const fresh = shuffle(pool.filter((k) => !recentSet.has(k)));
    const seen = shuffle(pool.filter((k) => recentSet.has(k)));
    return [...fresh, ...seen];
  };

  const arcadeQueue = prioritizeFresh(ARCADE_KINDS);
  // Select only 3–4 fresh scares per wave and space them apart so you never predict them!
  const scareQueue = prioritizeFresh(SCARE_KINDS).slice(0, waveIndex === 0 ? 4 : 3);
  const quickQueue = prioritizeFresh(QUICK_CHAOS_KINDS);

  const orderedKinds: FlipChaosKind[] = [];
  if (waveIndex === 0) {
    // Open with a real arcade game + quick micro-game + 1 unexpected scare + racer/arcade!
    orderedKinds.push(arcadeQueue.shift()!);
    orderedKinds.push(quickQueue.shift()!);
    if (scareQueue.length > 0) orderedKinds.push(scareQueue.shift()!);
    orderedKinds.push(arcadeQueue.shift()!);
  }

  const nonScarePool = shuffle([...arcadeQueue, ...quickQueue]);
  const spacedScares = shuffle(scareQueue);

  const isScare = (k: FlipChaosKind | undefined) => Boolean(k && k.startsWith('scare_'));
  for (const kind of nonScarePool) {
    const prev = orderedKinds[orderedKinds.length - 1] || lastKind;
    if (prev === kind) {
      orderedKinds.unshift(kind);
    } else {
      orderedKinds.push(kind);
    }
    // Occasionally ambush with a fresh scare only after at least 3 non-scare cards
    if (
      spacedScares.length > 0 &&
      !isScare(orderedKinds[orderedKinds.length - 1]) &&
      !isScare(orderedKinds[orderedKinds.length - 2]) &&
      !isScare(orderedKinds[orderedKinds.length - 3]) &&
      Math.random() > 0.58
    ) {
      orderedKinds.push(spacedScares.shift()!);
    }
  }
  // Safely weave in any leftover scare without placing two back-to-back
  spacedScares.forEach((scareKind, i) => {
    const insertAt = Math.min(orderedKinds.length, 3 + i * 4);
    orderedKinds.splice(insertAt, 0, scareKind);
  });

  const freshPosts = shuffle(posts.filter((p) => !recentSet.has(`post:${p.id}`)));
  const olderPosts = shuffle(posts.filter((p) => recentSet.has(`post:${p.id}`)));
  const postQueue = [...freshPosts, ...olderPosts];

  const deck: FlipCardItem[] = [];
  let pIdx = 0;

  orderedKinds.forEach((kind, idx) => {
    const salt = makeSalt(seedNonce, waveIndex, idx);
    deck.push({
      id: `chaos:${kind}:${seedNonce}:w${waveIndex}:${idx}:${salt}`,
      kind: 'chaos',
      chaosKind: kind,
      themeIndex: CHAOS_THEME_MAP[kind],
      salt,
    });

    if (pIdx < postQueue.length && (idx % 2 === 1 || Math.random() > 0.62)) {
      const p = postQueue[pIdx++];
      deck.push({
        id: `post:${p.id}:w${waveIndex}:${idx}`,
        kind: 'post',
        post: p,
        themeIndex: (waveIndex + idx) % 6,
      });
    }

    if (idx === 8) {
      deck.push({
        id: `drop_cta:${seedNonce}:w${waveIndex}:${idx}`,
        kind: 'drop_cta',
        themeIndex: 1,
      });
    }
  });

  return deck;
}

export function buildFlipChaosDeck(posts: Post[], seedNonce = 0): FlipCardItem[] {
  return buildFlipWave(posts, seedNonce, 0, loadRecentFlipKeys());
}
