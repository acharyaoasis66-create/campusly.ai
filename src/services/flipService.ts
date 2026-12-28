import { FLIP_GAME_BY_ID, FLIP_GAME_CATALOG } from '../components/flip/flipGameCatalog';
import { supabase } from '../lib/supabase';
import type { Post } from '../types/campusly';

export type FlipEmoji = '❤️' | '🔥' | '😂' | '💀' | '👏';

export const FLIP_EMOJIS: FlipEmoji[] = ['❤️', '🔥', '😂', '💀', '👏'];

const RECENT_STORAGE_KEY = 'campusly_flip_seen_v4';
const MAX_RECENT_KEYS = 160;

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
  | { id: string; kind: 'game'; gameId: string; themeIndex: number; salt: number }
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

function makeSalt(seedNonce: number, waveIndex: number, step: number): number {
  return Math.abs((seedNonce + waveIndex * 37 + step * 13 + Math.floor(Math.random() * 997)) % 100000);
}

export function buildSingleGameCard(gameId: string, seedNonce = Date.now()): FlipCardItem {
  const def = FLIP_GAME_BY_ID[gameId] || FLIP_GAME_CATALOG[0];
  return {
    id: `game:${def.id}:pick:${seedNonce}:${Math.random().toString(36).slice(2, 6)}`,
    kind: 'game',
    gameId: def.id,
    themeIndex: def.themeIndex,
    salt: makeSalt(seedNonce, 0, 1),
  };
}

/**
 * Generates a high-variety infinite-scroll wave interleaving unplayed games
 * from the 124-game Flip Arcade catalog alongside live campus posts & Drop CTAs.
 * Uses a diverse, pure-arcade & campus social mix.
 */
export function buildFlipWave(
  posts: Post[],
  seedNonce: number,
  waveIndex: number,
  recentKeys: string[] = [],
  existingGameIdsTail: string[] = [],
): FlipCardItem[] {
  const recentSet = new Set(recentKeys);
  const lastGameId = existingGameIdsTail[existingGameIdsTail.length - 1];

  const unplayedGames = shuffle(
    FLIP_GAME_CATALOG.filter((g) => !recentSet.has(`game:${g.id}`)),
  );
  const playedGames = shuffle(
    FLIP_GAME_CATALOG.filter((g) => recentSet.has(`game:${g.id}`)),
  );

  // Pull a diverse batch of 18 games per wave so scrolling stays snappy while surfacing all 124 games
  const batchSize = 18;
  const candidatePool = [...unplayedGames, ...playedGames].filter((g) => g.id !== lastGameId);

  let pickedGames = candidatePool.slice(0, batchSize);
  if (waveIndex === 0) {
    // Lead Wave 0 with a strong signature hit + varied fresh picks across engines
    const signatureStarter = shuffle(
      FLIP_GAME_CATALOG.filter((g) => g.featured),
    )[0];
    if (signatureStarter) {
      pickedGames = [
        signatureStarter,
        ...pickedGames.filter((g) => g.id !== signatureStarter.id),
      ].slice(0, batchSize);
    }
  }

  const freshPosts = shuffle(posts.filter((p) => !recentSet.has(`post:${p.id}`)));
  const olderPosts = shuffle(posts.filter((p) => recentSet.has(`post:${p.id}`)));
  const postQueue = [...freshPosts, ...olderPosts];

  const deck: FlipCardItem[] = [];
  let pIdx = 0;

  pickedGames.forEach((gameDef, idx) => {
    const salt = makeSalt(seedNonce, waveIndex, idx);
    deck.push({
      id: `game:${gameDef.id}:${seedNonce}:w${waveIndex}:${idx}:${salt}`,
      kind: 'game',
      gameId: gameDef.id,
      themeIndex: gameDef.themeIndex,
      salt,
    });

    // Interleave campus posts regularly after every ~3 games
    if (pIdx < postQueue.length && (idx % 3 === 2 || (idx > 0 && Math.random() > 0.72))) {
      const p = postQueue[pIdx++];
      deck.push({
        id: `post:${p.id}:w${waveIndex}:${idx}`,
        kind: 'post',
        post: p,
        themeIndex: (waveIndex + idx) % 6,
      });
    }

    if (idx === 10) {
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
