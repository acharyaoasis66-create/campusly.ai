import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  generateFlipRoomCode,
  sanitizeFlipRoomCode,
  subscribeFlipDuelRoom,
  type FlipChallengeSeed,
  type FlipDuelEmojiEvent,
  type FlipDuelPlayer,
  type FlipDuelRoomHandle,
} from '../../services/flipChallengeService';
import { FLIP_GAME_BY_ID, type FlipGameDef } from './flipGameCatalog';

export interface ActiveFlipChallenge {
  gameId: string;
  roomCode: string;
  role: 'host' | 'guest';
  connectionStatus: 'connecting' | 'live' | 'error';
  players: FlipDuelPlayer[];
  opponentName: string | null;
  opponentUid: string | null;
  opponentAvatarUrl?: string;
  opponentConnected: boolean;
  opponentScore: number | null;
  opponentFinishedScore: number | null;
  targetScore: number | null;
  myScore: number;
  myFinishedScore: number | null;
  rematchRequestedByOpponent: boolean;
  startSignalNonce: number;
  rematchSignalNonce: number;
  lastOpponentEmoji: { emoji: FlipDuelEmojiEvent['emoji']; nonce: number } | null;
}

interface FlipChallengeModalRequest {
  game: FlipGameDef;
  targetScore: number | null;
  roomCode: string;
}

interface FlipChallengeContextValue {
  challenge: ActiveFlipChallenge | null;
  modalRequest: FlipChallengeModalRequest | null;
  openChallengeModal: (game: FlipGameDef, targetScore?: number | null) => void;
  closeChallengeModal: () => void;
  joinChallenge: (seed: FlipChallengeSeed & { role?: 'host' | 'guest' }) => void;
  leaveChallenge: () => void;
  reportScore: (gameId: string, score: number) => void;
  reportFinish: (gameId: string, score: number, label?: string) => void;
  triggerMatchStart: () => void;
  triggerRematch: () => void;
  sendDuelEmoji: (emoji: FlipDuelEmojiEvent['emoji']) => void;
  consumeRemoteStart: (gameId: string, cb: () => void) => () => void;
}

const FlipChallengeContext = createContext<FlipChallengeContextValue | null>(null);

interface FlipChallengeProviderProps {
  uid: string;
  displayName: string;
  avatarUrl?: string;
  initialChallenge?: FlipChallengeSeed | null;
  onJumpToGame?: (gameId: string) => void;
  onShowToast?: (message: string) => void;
  children: React.ReactNode;
}

export function FlipChallengeProvider({
  uid,
  displayName,
  avatarUrl,
  initialChallenge = null,
  onJumpToGame,
  onShowToast,
  children,
}: FlipChallengeProviderProps) {
  const [challenge, setChallenge] = useState<ActiveFlipChallenge | null>(null);
  const [modalRequest, setModalRequest] = useState<FlipChallengeModalRequest | null>(null);

  const handleRef = useRef<FlipDuelRoomHandle | null>(null);
  const lastScoreSentAtRef = useRef(0);
  const lastSentScoreRef = useRef<number | null>(null);
  const challengeRef = useRef<ActiveFlipChallenge | null>(null);
  const startListenersRef = useRef<Map<string, Set<() => void>>>(new Map());
  const toastRef = useRef(onShowToast);
  const jumpRef = useRef(onJumpToGame);

  useEffect(() => {
    challengeRef.current = challenge;
  }, [challenge]);

  useEffect(() => {
    toastRef.current = onShowToast;
    jumpRef.current = onJumpToGame;
  }, [onJumpToGame, onShowToast]);

  const cleanupChannel = useCallback(() => {
    if (handleRef.current) {
      handleRef.current.unsubscribe();
      handleRef.current = null;
    }
    lastSentScoreRef.current = null;
    lastScoreSentAtRef.current = 0;
  }, []);

  useEffect(() => () => cleanupChannel(), [cleanupChannel]);

  const connectRoom = useCallback(
    (seed: FlipChallengeSeed & { role: 'host' | 'guest' }) => {
      const safeRoom = sanitizeFlipRoomCode(seed.roomCode);
      if (!safeRoom || !FLIP_GAME_BY_ID[seed.gameId]) return;

      const cur = challengeRef.current;
      if (cur && cur.roomCode === safeRoom && cur.gameId === seed.gameId && handleRef.current) {
        if (typeof seed.targetScore === 'number' && seed.targetScore > 0) {
          setChallenge((prev) =>
            prev ? { ...prev, targetScore: seed.targetScore ?? prev.targetScore } : prev,
          );
        }
        return;
      }

      cleanupChannel();

      const nextState: ActiveFlipChallenge = {
        gameId: seed.gameId,
        roomCode: safeRoom,
        role: seed.role,
        connectionStatus: 'connecting',
        players: [],
        opponentName: seed.challengerName || null,
        opponentUid: null,
        opponentConnected: false,
        opponentScore: seed.targetScore ?? null,
        opponentFinishedScore: seed.targetScore ?? null,
        targetScore: seed.targetScore ?? null,
        myScore: 0,
        myFinishedScore: null,
        rematchRequestedByOpponent: false,
        startSignalNonce: 0,
        rematchSignalNonce: 0,
        lastOpponentEmoji: null,
      };
      challengeRef.current = nextState;
      setChallenge(nextState);

      const handle = subscribeFlipDuelRoom({
        roomCode: safeRoom,
        gameId: seed.gameId,
        uid,
        displayName,
        avatarUrl,
        role: seed.role,
        onStatusChange: (connectionStatus) => {
          setChallenge((prev) =>
            prev && prev.roomCode === safeRoom ? { ...prev, connectionStatus } : prev,
          );
        },
        onPlayersChange: (players) => {
          const opp = players.find((p) => p.uid !== uid) || null;
          setChallenge((prev) => {
            if (!prev || prev.roomCode !== safeRoom) return prev;
            const becameConnected = Boolean(opp) && !prev.opponentConnected;
            if (becameConnected && opp) {
              toastRef.current?.(`${opp.displayName} joined your Flip duel!`);
            }
            return {
              ...prev,
              players,
              opponentConnected: Boolean(opp),
              opponentUid: opp?.uid || prev.opponentUid,
              opponentName: opp?.displayName || prev.opponentName,
              opponentAvatarUrl: opp?.avatarUrl || prev.opponentAvatarUrl,
            };
          });
        },
        onScoreUpdate: (evt) => {
          if (evt.uid === uid) return;
          setChallenge((prev) => {
            if (!prev || prev.roomCode !== safeRoom) return prev;
            return {
              ...prev,
              opponentConnected: true,
              opponentUid: evt.uid,
              opponentName: evt.displayName || prev.opponentName,
              opponentScore: evt.score,
            };
          });
        },
        onMatchFinish: (evt) => {
          if (evt.uid === uid) return;
          toastRef.current?.(`${evt.displayName} finished with ${evt.score}!`);
          setChallenge((prev) => {
            if (!prev || prev.roomCode !== safeRoom) return prev;
            return {
              ...prev,
              opponentConnected: true,
              opponentUid: evt.uid,
              opponentName: evt.displayName || prev.opponentName,
              opponentScore: evt.score,
              opponentFinishedScore: evt.score,
            };
          });
        },
        onMatchStart: (evt) => {
          if (evt.uid === uid) return;
          setModalRequest(null);
          setChallenge((prev) => {
            if (!prev || prev.roomCode !== safeRoom) return prev;
            return {
              ...prev,
              myScore: 0,
              myFinishedScore: null,
              opponentScore: 0,
              opponentFinishedScore: null,
              rematchRequestedByOpponent: false,
              startSignalNonce: Date.now(),
            };
          });
          toastRef.current?.(`${evt.displayName} started the duel — GO!`);
          const listeners = startListenersRef.current.get(seed.gameId);
          listeners?.forEach((fn) => fn());
        },
        onRematchRequest: (evt) => {
          if (evt.uid === uid) return;
          toastRef.current?.(`${evt.displayName} wants a rematch!`);
          setChallenge((prev) => {
            if (!prev || prev.roomCode !== safeRoom) return prev;
            return {
              ...prev,
              rematchRequestedByOpponent: true,
              rematchSignalNonce: Date.now(),
            };
          });
        },
        onEmoji: (evt) => {
          if (evt.uid === uid) return;
          setChallenge((prev) =>
            prev && prev.roomCode === safeRoom
              ? { ...prev, lastOpponentEmoji: { emoji: evt.emoji, nonce: Date.now() } }
              : prev,
          );
        },
      });

      handleRef.current = handle;
    },
    [avatarUrl, cleanupChannel, displayName, uid],
  );

  // Auto-join deep-linked challenge room once
  const consumedInitRef = useRef<string | null>(null);
  useEffect(() => {
    if (!initialChallenge) return;
    const key = `${initialChallenge.gameId}::${initialChallenge.roomCode}`;
    if (consumedInitRef.current === key) return;
    consumedInitRef.current = key;
    connectRoom({
      ...initialChallenge,
      role: 'guest',
    });
  }, [connectRoom, initialChallenge]);

  const openChallengeModal = useCallback(
    (game: FlipGameDef, targetScore?: number | null) => {
      const existing = challengeRef.current;
      const roomCode =
        existing && existing.gameId === game.id ? existing.roomCode : generateFlipRoomCode();
      const nextTarget =
        typeof targetScore === 'number' && Number.isFinite(targetScore) && targetScore > 0
          ? Math.round(targetScore)
          : existing && existing.gameId === game.id
            ? existing.targetScore ?? (existing.myFinishedScore || null)
            : null;

      connectRoom({
        gameId: game.id,
        roomCode,
        targetScore: nextTarget,
        role: existing && existing.gameId === game.id ? existing.role : 'host',
      });

      setModalRequest({
        game,
        roomCode,
        targetScore: nextTarget,
      });
    },
    [connectRoom],
  );

  const closeChallengeModal = useCallback(() => {
    setModalRequest(null);
  }, []);

  const joinChallenge = useCallback(
    (seed: FlipChallengeSeed & { role?: 'host' | 'guest' }) => {
      connectRoom({
        ...seed,
        role: seed.role || 'guest',
      });
      setModalRequest(null);
      jumpRef.current?.(seed.gameId);
    },
    [connectRoom],
  );

  const leaveChallenge = useCallback(() => {
    cleanupChannel();
    challengeRef.current = null;
    setChallenge(null);
    setModalRequest(null);
  }, [cleanupChannel]);

  const reportScore = useCallback((gameId: string, score: number) => {
    const cur = challengeRef.current;
    if (!cur || cur.gameId !== gameId) return;
    const rounded = Math.round(score);
    if (lastSentScoreRef.current === rounded) return;
    const now = performance.now();
    if (now - lastScoreSentAtRef.current < 600) return;
    lastScoreSentAtRef.current = now;
    lastSentScoreRef.current = rounded;
    handleRef.current?.sendScore(rounded);
    setChallenge((prev) =>
      prev && prev.gameId === gameId ? { ...prev, myScore: rounded } : prev,
    );
  }, []);

  const reportFinish = useCallback((gameId: string, score: number, label?: string) => {
    const cur = challengeRef.current;
    if (!cur || cur.gameId !== gameId) return;
    const rounded = Math.round(score);
    handleRef.current?.sendFinish(rounded, label);
    setChallenge((prev) => {
      if (!prev || prev.gameId !== gameId) return prev;
      return {
        ...prev,
        myScore: rounded,
        myFinishedScore: rounded,
        targetScore: prev.opponentConnected ? prev.targetScore : rounded > 0 ? rounded : prev.targetScore,
      };
    });
  }, []);

  const triggerMatchStart = useCallback(() => {
    const cur = challengeRef.current;
    if (!cur) return;
    setModalRequest(null);
    setChallenge((prev) =>
      prev
        ? {
            ...prev,
            myScore: 0,
            myFinishedScore: null,
            opponentScore: prev.opponentConnected ? 0 : prev.opponentScore,
            opponentFinishedScore: prev.opponentConnected ? null : prev.opponentFinishedScore,
            rematchRequestedByOpponent: false,
            startSignalNonce: Date.now(),
          }
        : prev,
    );
    handleRef.current?.sendStartMatch();
    const listeners = startListenersRef.current.get(cur.gameId);
    listeners?.forEach((fn) => fn());
  }, []);

  const triggerRematch = useCallback(() => {
    const cur = challengeRef.current;
    if (!cur) return;
    handleRef.current?.sendRematchRequest();
    setChallenge((prev) =>
      prev
        ? {
            ...prev,
            myScore: 0,
            myFinishedScore: null,
            opponentScore: prev.opponentConnected ? 0 : prev.opponentScore,
            opponentFinishedScore: prev.opponentConnected ? null : prev.opponentFinishedScore,
            rematchRequestedByOpponent: false,
          }
        : prev,
    );
    const listeners = startListenersRef.current.get(cur.gameId);
    listeners?.forEach((fn) => fn());
  }, []);

  const sendDuelEmoji = useCallback((emoji: FlipDuelEmojiEvent['emoji']) => {
    handleRef.current?.sendEmoji(emoji);
  }, []);

  const consumeRemoteStart = useCallback((gameId: string, cb: () => void) => {
    let set = startListenersRef.current.get(gameId);
    if (!set) {
      set = new Set();
      startListenersRef.current.set(gameId, set);
    }
    set.add(cb);
    return () => {
      set?.delete(cb);
    };
  }, []);

  const value = useMemo<FlipChallengeContextValue>(
    () => ({
      challenge,
      modalRequest,
      openChallengeModal,
      closeChallengeModal,
      joinChallenge,
      leaveChallenge,
      reportScore,
      reportFinish,
      triggerMatchStart,
      triggerRematch,
      sendDuelEmoji,
      consumeRemoteStart,
    }),
    [
      challenge,
      closeChallengeModal,
      consumeRemoteStart,
      joinChallenge,
      leaveChallenge,
      modalRequest,
      openChallengeModal,
      reportFinish,
      reportScore,
      sendDuelEmoji,
      triggerMatchStart,
      triggerRematch,
    ],
  );

  return (
    <FlipChallengeContext.Provider value={value}>{children}</FlipChallengeContext.Provider>
  );
}

export function useFlipChallenge(): FlipChallengeContextValue | null {
  return useContext(FlipChallengeContext);
}
