import { FLIP_GAME_BY_ID } from '../components/flip/flipGameCatalog';
import { supabase } from '../lib/supabase';

export interface FlipChallengeSeed {
  gameId: string;
  roomCode: string;
  challengerName?: string;
  targetScore?: number | null;
}

export interface FlipDuelPlayer {
  uid: string;
  displayName: string;
  avatarUrl?: string;
  role: 'host' | 'guest';
  joinedAt: string;
}

export interface FlipDuelScoreEvent {
  uid: string;
  displayName: string;
  score: number;
  nonce: string;
}

export interface FlipDuelFinishEvent {
  uid: string;
  displayName: string;
  score: number;
  label?: string;
  nonce: string;
}

export interface FlipDuelSignalEvent {
  uid: string;
  displayName: string;
  nonce: string;
}

export interface FlipDuelEmojiEvent {
  uid: string;
  emoji: '🔥' | '😂' | '💀' | '👏' | '⚡';
  nonce: string;
}

export interface FlipDuelRoomHandle {
  sendScore: (score: number) => void;
  sendFinish: (score: number, label?: string) => void;
  sendStartMatch: () => void;
  sendRematchRequest: () => void;
  sendEmoji: (emoji: FlipDuelEmojiEvent['emoji']) => void;
  unsubscribe: () => void;
}

export const FLIP_DUEL_EMOJIS: FlipDuelEmojiEvent['emoji'][] = ['🔥', '😂', '💀', '👏', '⚡'];

export function generateFlipRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 5; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function sanitizeFlipRoomCode(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 8);
}

export function buildFlipChallengeUrl(input: {
  gameId: string;
  roomCode: string;
  challengerName?: string;
  targetScore?: number | null;
}): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://campusly.app';
  const params = new URLSearchParams();
  params.set('route', 'flip');
  params.set('flipGame', input.gameId);
  params.set('flipRoom', sanitizeFlipRoomCode(input.roomCode));
  if (input.challengerName) {
    params.set('challenger', input.challengerName.slice(0, 32));
  }
  if (typeof input.targetScore === 'number' && Number.isFinite(input.targetScore) && input.targetScore > 0) {
    params.set('target', String(Math.round(input.targetScore)));
  }
  return `${origin}/?${params.toString()}`;
}

export function parseFlipChallengeUrl(rawUrl: string): (FlipChallengeSeed & { gameTitle: string; unitLabel: string }) | null {
  try {
    const parsed = new URL(
      rawUrl,
      typeof window !== 'undefined' ? window.location.origin : 'https://campusly.app',
    );
    if (parsed.searchParams.get('route') !== 'flip') return null;
    const gameId = (parsed.searchParams.get('flipGame') || '').trim();
    const roomCode = sanitizeFlipRoomCode(parsed.searchParams.get('flipRoom') || '');
    if (!gameId || !roomCode) return null;

    const def = FLIP_GAME_BY_ID[gameId];
    if (!def) return null;

    const rawTarget = parsed.searchParams.get('target');
    const parsedTarget = rawTarget !== null && rawTarget !== '' ? Number(rawTarget) : NaN;
    const targetScore = Number.isFinite(parsedTarget) && parsedTarget > 0 ? Math.round(parsedTarget) : null;
    const challengerName = (parsed.searchParams.get('challenger') || '').trim().slice(0, 32) || undefined;

    return {
      gameId: def.id,
      roomCode,
      challengerName,
      targetScore,
      gameTitle: def.title,
      unitLabel: def.unitLabel || '',
    };
  } catch {
    return null;
  }
}

export function subscribeFlipDuelRoom(input: {
  roomCode: string;
  gameId: string;
  uid: string;
  displayName: string;
  avatarUrl?: string;
  role: 'host' | 'guest';
  onPlayersChange: (players: FlipDuelPlayer[]) => void;
  onScoreUpdate: (event: FlipDuelScoreEvent) => void;
  onMatchFinish: (event: FlipDuelFinishEvent) => void;
  onMatchStart: (event: FlipDuelSignalEvent) => void;
  onRematchRequest: (event: FlipDuelSignalEvent) => void;
  onEmoji: (event: FlipDuelEmojiEvent) => void;
  onStatusChange?: (status: 'connecting' | 'live' | 'error') => void;
}): FlipDuelRoomHandle {
  const safeRoom = sanitizeFlipRoomCode(input.roomCode);
  const channelName = `campusly_flip_duel_${safeRoom}`;
  const seenNonces = new Set<string>();

  const acceptOnce = (nonce: unknown): boolean => {
    if (typeof nonce !== 'string' || !nonce) return false;
    if (seenNonces.has(nonce)) return false;
    seenNonces.add(nonce);
    if (seenNonces.size > 160) {
      const first = seenNonces.values().next().value;
      if (typeof first === 'string') seenNonces.delete(first);
    }
    return true;
  };

  input.onStatusChange?.('connecting');

  const channel = supabase.channel(channelName, {
    config: {
      presence: { key: input.uid },
      broadcast: { self: false },
    },
  });

  const syncPresence = () => {
    try {
      const state = channel.presenceState();
      const map = new Map<string, FlipDuelPlayer>();
      Object.entries(state).forEach(([key, metas]) => {
        if (!Array.isArray(metas) || metas.length === 0) return;
        const meta = metas[metas.length - 1] as Partial<FlipDuelPlayer> | undefined;
        if (!meta) return;
        const pUid = typeof meta.uid === 'string' && meta.uid ? meta.uid : key;
        map.set(pUid, {
          uid: pUid,
          displayName: typeof meta.displayName === 'string' && meta.displayName ? meta.displayName : 'Player',
          avatarUrl: typeof meta.avatarUrl === 'string' ? meta.avatarUrl : undefined,
          role: meta.role === 'host' ? 'host' : 'guest',
          joinedAt: typeof meta.joinedAt === 'string' ? meta.joinedAt : new Date().toISOString(),
        });
      });
      input.onPlayersChange(Array.from(map.values()));
    } catch {
      // Ignore transient presence read issues
    }
  };

  channel
    .on('presence', { event: 'sync' }, syncPresence)
    .on('presence', { event: 'join' }, syncPresence)
    .on('presence', { event: 'leave' }, syncPresence)
    .on('broadcast', { event: 'score_update' }, ({ payload }) => {
      if (
        payload &&
        typeof payload.uid === 'string' &&
        typeof payload.score === 'number' &&
        acceptOnce(payload.nonce)
      ) {
        input.onScoreUpdate(payload as FlipDuelScoreEvent);
      }
    })
    .on('broadcast', { event: 'match_finish' }, ({ payload }) => {
      if (
        payload &&
        typeof payload.uid === 'string' &&
        typeof payload.score === 'number' &&
        acceptOnce(payload.nonce)
      ) {
        input.onMatchFinish(payload as FlipDuelFinishEvent);
      }
    })
    .on('broadcast', { event: 'match_start' }, ({ payload }) => {
      if (payload && typeof payload.uid === 'string' && acceptOnce(payload.nonce)) {
        input.onMatchStart(payload as FlipDuelSignalEvent);
      }
    })
    .on('broadcast', { event: 'rematch_request' }, ({ payload }) => {
      if (payload && typeof payload.uid === 'string' && acceptOnce(payload.nonce)) {
        input.onRematchRequest(payload as FlipDuelSignalEvent);
      }
    })
    .on('broadcast', { event: 'duel_emoji' }, ({ payload }) => {
      if (
        payload &&
        typeof payload.uid === 'string' &&
        typeof payload.emoji === 'string' &&
        acceptOnce(payload.nonce)
      ) {
        input.onEmoji(payload as FlipDuelEmojiEvent);
      }
    })
    .subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        input.onStatusChange?.('live');
        try {
          await channel.track({
            uid: input.uid,
            displayName: input.displayName,
            avatarUrl: input.avatarUrl || '',
            role: input.role,
            joinedAt: new Date().toISOString(),
          });
        } catch {
          // Ignore track error
        }
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        input.onStatusChange?.('error');
      }
    });

  const makeNonce = () => `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  return {
    sendScore(score) {
      void channel.send({
        type: 'broadcast',
        event: 'score_update',
        payload: {
          uid: input.uid,
          displayName: input.displayName,
          score: Math.round(score),
          nonce: makeNonce(),
        } satisfies FlipDuelScoreEvent,
      });
    },
    sendFinish(score, label) {
      void channel.send({
        type: 'broadcast',
        event: 'match_finish',
        payload: {
          uid: input.uid,
          displayName: input.displayName,
          score: Math.round(score),
          label,
          nonce: makeNonce(),
        } satisfies FlipDuelFinishEvent,
      });
    },
    sendStartMatch() {
      void channel.send({
        type: 'broadcast',
        event: 'match_start',
        payload: {
          uid: input.uid,
          displayName: input.displayName,
          nonce: makeNonce(),
        } satisfies FlipDuelSignalEvent,
      });
    },
    sendRematchRequest() {
      void channel.send({
        type: 'broadcast',
        event: 'rematch_request',
        payload: {
          uid: input.uid,
          displayName: input.displayName,
          nonce: makeNonce(),
        } satisfies FlipDuelSignalEvent,
      });
    },
    sendEmoji(emoji) {
      void channel.send({
        type: 'broadcast',
        event: 'duel_emoji',
        payload: {
          uid: input.uid,
          emoji,
          nonce: makeNonce(),
        } satisfies FlipDuelEmojiEvent,
      });
    },
    unsubscribe() {
      void supabase.removeChannel(channel);
    },
  };
}
