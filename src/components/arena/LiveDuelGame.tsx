import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Bot, Check, Copy, Play, RotateCcw, Share2, Swords, UserPlus, Users, Zap } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
  playArenaPop,
  playDuelFlash,
  playVictoryFanfare,
  playWrongBuzz,
} from '../../lib/arenaAudio';
import { hapticTap } from '../../lib/haptics';
import { supabase } from '../../lib/supabase';
import {
  type ArenaStats,
  GHOST_DIFFICULTIES,
  type GhostDifficulty,
  type SubmitArenaRunResponse,
  subscribeArenaQuickMatch,
  submitArenaRunToServer,
} from '../../services/arenaService';
import { createPost } from '../../services/campuslyService';
import { ArenaInviteModal } from './ArenaInviteModal';
import { WaitingMiniArcade } from './WaitingMiniArcade';

interface LiveDuelGameProps {
  stats: ArenaStats;
  autoJoinCode?: { room: string; nonce: number } | null;
  onAutoJoinConsumed?: () => void;
  onStatsUpdated: (next: ArenaStats) => void;
  onRunSubmitted?: (res: SubmitArenaRunResponse) => void;
}

type DuelMode = 'lobby' | 'waiting_friend' | 'playing' | 'match_over';
type RoundPhase = 'countdown' | 'arming' | 'active' | 'round_result';

interface ColorOption {
  name: string;
  hex: string;
}

const STROOP_COLORS: ColorOption[] = [
  { name: 'RED', hex: '#EF4444' },
  { name: 'BLUE', hex: '#2563EB' },
  { name: 'GREEN', hex: '#10B981' },
  { name: 'AMBER', hex: '#F59E0B' },
];

interface DuelChallenge {
  round: number;
  kind: 'reflex' | 'stroop';
  wordText: string;
  inkColor: ColorOption;
  delayMs: number;
}

function makeRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 4; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function buildRoundChallenge(round: number): DuelChallenge {
  // Rounds 1, 3, 5 = pure Reflex Flash; Rounds 2, 4 = Stroop Color Trap
  const kind: 'reflex' | 'stroop' = round % 2 === 1 ? 'reflex' : 'stroop';
  const wordPick = STROOP_COLORS[Math.floor(Math.random() * STROOP_COLORS.length)];
  const others = STROOP_COLORS.filter((c) => c.name !== wordPick.name);
  const inkPick = others[Math.floor(Math.random() * others.length)];
  return {
    round,
    kind,
    wordText: wordPick.name,
    inkColor: inkPick,
    delayMs: 1100 + Math.floor(Math.random() * 1400),
  };
}

const CONFETTI_PIECES = [
  { left: '14%', dx: '-28px', color: '#FF5C35', delay: '0ms' },
  { left: '28%', dx: '-12px', color: '#1A63F5', delay: '40ms' },
  { left: '44%', dx: '8px', color: '#10B981', delay: '80ms' },
  { left: '62%', dx: '18px', color: '#F59E0B', delay: '30ms' },
  { left: '78%', dx: '28px', color: '#8B5CF6', delay: '60ms' },
  { left: '88%', dx: '14px', color: '#FF5C35', delay: '100ms' },
];

export function LiveDuelGame({
  stats,
  autoJoinCode = null,
  onAutoJoinConsumed,
  onStatsUpdated,
  onRunSubmitted,
}: LiveDuelGameProps) {
  const { profile } = useAuth();
  const uid = profile?.uid || `guest_${Math.random().toString(36).slice(2, 7)}`;
  const myName = profile?.displayName || 'You';

  const [duelMode, setDuelMode] = useState<DuelMode>('lobby');
  const [vsGhost, setVsGhost] = useState(false);
  const [ghostDifficulty, setGhostDifficulty] = useState<GhostDifficulty>('varsity');
  const [roomCode, setRoomCode] = useState('');
  const [joinInput, setJoinInput] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [opponentName, setOpponentName] = useState('Opponent');
  const [opponentLeft, setOpponentLeft] = useState(false);
  const [isHost, setIsHost] = useState(false);

  const [round, setRound] = useState(1);
  const [countdownNum, setCountdownNum] = useState(3);
  const [roundPhase, setRoundPhase] = useState<RoundPhase>('countdown');
  const [challenge, setChallenge] = useState<DuelChallenge>(() => buildRoundChallenge(1));
  const [myScore, setMyScore] = useState(0);
  const [oppScore, setOppScore] = useState(0);
  const [myRoundMs, setMyRoundMs] = useState<number | null>(null);
  const [oppRoundMs, setOppRoundMs] = useState<number | null>(null);
  const [roundBanner, setRoundBanner] = useState<string>('');
  const [lastMatchXp, setLastMatchXp] = useState<number | null>(null);
  const [lastDailyBonus, setLastDailyBonus] = useState(0);
  const [shareMsg, setShareMsg] = useState<string | null>(null);
  const [quickMatching, setQuickMatching] = useState(false);
  const [queueCount, setQueueCount] = useState(1);

  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const quickUnsubRef = useRef<(() => void) | null>(null);
  const countdownTimerRef = useRef<number | null>(null);
  const armTimerRef = useRef<number | null>(null);
  const ghostTimerRef = useRef<number | null>(null);
  const nextRoundTimerRef = useRef<number | null>(null);
  const oppTimeoutRef = useRef<number | null>(null);
  const copiedTimerRef = useRef<number | null>(null);
  const shareTimerRef = useRef<number | null>(null);
  const goTimeRef = useRef<number>(0);
  const matchSubmittedRef = useRef(false);
  const peerJoinedRef = useRef(false);

  const clearTimers = useCallback(() => {
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    if (armTimerRef.current !== null) {
      window.clearTimeout(armTimerRef.current);
      armTimerRef.current = null;
    }
    if (ghostTimerRef.current !== null) {
      window.clearTimeout(ghostTimerRef.current);
      ghostTimerRef.current = null;
    }
    if (nextRoundTimerRef.current !== null) {
      window.clearTimeout(nextRoundTimerRef.current);
      nextRoundTimerRef.current = null;
    }
    if (oppTimeoutRef.current !== null) {
      window.clearTimeout(oppTimeoutRef.current);
      oppTimeoutRef.current = null;
    }
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = null;
    }
    if (shareTimerRef.current !== null) {
      window.clearTimeout(shareTimerRef.current);
      shareTimerRef.current = null;
    }
  }, []);

  const leaveChannel = useCallback(() => {
    if (quickUnsubRef.current) {
      quickUnsubRef.current();
      quickUnsubRef.current = null;
    }
    if (channelRef.current) {
      void supabase.removeChannel(channelRef.current);
      channelRef.current = null;
    }
    peerJoinedRef.current = false;
  }, []);

  useEffect(() => {
    return () => {
      clearTimers();
      leaveChannel();
    };
  }, [clearTimers, leaveChannel]);

  const startRoundChallenge = useCallback(
    (nextChallenge: DuelChallenge, ghostMode: boolean, difficulty: GhostDifficulty) => {
      clearTimers();
      setChallenge(nextChallenge);
      setRound(nextChallenge.round);
      setMyRoundMs(null);
      setOppRoundMs(null);
      setRoundBanner('');
      setOpponentLeft(false);

      const launchArming = () => {
        setRoundPhase('arming');
        armTimerRef.current = window.setTimeout(() => {
          goTimeRef.current = performance.now();
          setRoundPhase('active');
          playDuelFlash();

          if (ghostMode) {
            const preset =
              GHOST_DIFFICULTIES.find((d) => d.id === difficulty) || GHOST_DIFFICULTIES[1];
            const [minMs, maxMs] =
              nextChallenge.kind === 'reflex' ? preset.reflexRangeMs : preset.stroopRangeMs;
            const botMs = minMs + Math.floor(Math.random() * Math.max(1, maxMs - minMs));
            ghostTimerRef.current = window.setTimeout(() => {
              setOppRoundMs((prev) => (prev === null ? botMs : prev));
            }, botMs);
          }
        }, nextChallenge.delayMs);
      };

      // 3-2-1 countdown on Round 1 (quick crisp anticipation without slowing rounds 2-5)
      if (nextChallenge.round === 1) {
        setRoundPhase('countdown');
        setCountdownNum(3);
        let c = 3;
        playArenaPop('agree');
        countdownTimerRef.current = window.setInterval(() => {
          c -= 1;
          if (c <= 0) {
            if (countdownTimerRef.current !== null) {
              window.clearInterval(countdownTimerRef.current);
              countdownTimerRef.current = null;
            }
            launchArming();
          } else {
            setCountdownNum(c);
            playArenaPop('agree');
          }
        }, 620);
      } else {
        launchArming();
      }
    },
    [clearTimers],
  );

  // Guard against stuck active rounds if a live opponent disconnects silently
  useEffect(() => {
    if (duelMode !== 'playing' || vsGhost || roundPhase !== 'active' || myRoundMs === null || oppRoundMs !== null) {
      return undefined;
    }
    oppTimeoutRef.current = window.setTimeout(() => {
      setOpponentLeft(true);
    }, 10000);
    return () => {
      if (oppTimeoutRef.current !== null) {
        window.clearTimeout(oppTimeoutRef.current);
        oppTimeoutRef.current = null;
      }
    };
  }, [duelMode, myRoundMs, oppRoundMs, roundPhase, vsGhost]);

  // Resolve a round once both players have recorded a result (ms or 9999 penalty)
  useEffect(() => {
    if (duelMode !== 'playing' || roundPhase !== 'active') return;
    if (myRoundMs === null || oppRoundMs === null) return;

    clearTimers();
    setRoundPhase('round_result');

    let nextMyScore = myScore;
    let nextOppScore = oppScore;
    let banner = 'Draw round!';

    if (myRoundMs < oppRoundMs) {
      nextMyScore += 1;
      banner = `You took Round ${round}! (${myRoundMs >= 9000 ? 'Penalty' : `${myRoundMs}ms`} vs ${
        oppRoundMs >= 9000 ? 'Fault' : `${oppRoundMs}ms`
      })`;
      playArenaPop('agree');
    } else if (oppRoundMs < myRoundMs) {
      nextOppScore += 1;
      banner = `${opponentName} edged Round ${round} (${
        oppRoundMs >= 9000 ? 'Fault' : `${oppRoundMs}ms`
      } vs ${myRoundMs >= 9000 ? 'Fault' : `${myRoundMs}ms`})`;
      playWrongBuzz();
    }

    setMyScore(nextMyScore);
    setOppScore(nextOppScore);
    setRoundBanner(banner);

    const validFastest = myRoundMs < 9000 && challenge.kind === 'reflex' ? myRoundMs : null;

    nextRoundTimerRef.current = window.setTimeout(() => {
      if (round >= 5 || nextMyScore >= 3 || nextOppScore >= 3) {
        setDuelMode('match_over');
        const didWin = nextMyScore > nextOppScore;
        if (didWin) playVictoryFanfare();

        if (!matchSubmittedRef.current) {
          matchSubmittedRef.current = true;
          void submitArenaRunToServer({
            uid,
            gameMode: 'duel',
            score: nextMyScore,
            reactionMs: validFastest,
            won: didWin,
            localXpFallback: didWin ? 45 : 18,
            localPatch: (prev) => ({
              duelWins: prev.duelWins + (didWin ? 1 : 0),
              duelMatches: prev.duelMatches + 1,
              fastestReactionMs:
                validFastest !== null
                  ? prev.fastestReactionMs === null
                    ? validFastest
                    : Math.min(prev.fastestReactionMs, validFastest)
                  : prev.fastestReactionMs,
            }),
          }).then((res) => {
            setLastMatchXp(res.xpEarned);
            setLastDailyBonus(res.dailyBonusXp);
            onStatsUpdated(res.stats);
            onRunSubmitted?.(res);
          });
        }
      } else if (vsGhost || isHost) {
        const upcoming = buildRoundChallenge(round + 1);
        if (!vsGhost && channelRef.current) {
          void channelRef.current.send({
            type: 'broadcast',
            event: 'round_start',
            payload: upcoming,
          });
        }
        startRoundChallenge(upcoming, vsGhost, ghostDifficulty);
      }
    }, 1500);
  }, [
    challenge.kind,
    clearTimers,
    duelMode,
    ghostDifficulty,
    isHost,
    myRoundMs,
    myScore,
    onRunSubmitted,
    onStatsUpdated,
    oppRoundMs,
    oppScore,
    opponentName,
    round,
    roundPhase,
    startRoundChallenge,
    uid,
    vsGhost,
  ]);

  // Connect to a Supabase Realtime Duel Room
  const connectRoom = useCallback((code: string, hostRole: boolean, knownOpponent?: string) => {
    leaveChannel();
    clearTimers();
    setQuickMatching(false);
    const cleanCode = code.trim().toUpperCase();
    setRoomCode(cleanCode);
    setIsHost(hostRole);
    setVsGhost(false);
    setOpponentLeft(false);
    setOpponentName(knownOpponent || 'Opponent');
    setLastMatchXp(null);
    setLastDailyBonus(0);
    matchSubmittedRef.current = false;
    setMyScore(0);
    setOppScore(0);
    setInviteOpen(false);
    setDuelMode('waiting_friend');

    const ch = supabase.channel(`campusly_duel_${cleanCode}`, {
      config: { presence: { key: uid } },
    });
    channelRef.current = ch;

    ch.on('presence', { event: 'sync' }, () => {
      const state = ch.presenceState();
      const peers = Object.entries(state)
        .filter(([key]) => key !== uid)
        .map(([, metas]) => (metas as Array<{ name?: string }>)[0]?.name || 'Classmate');

      if (peers.length > 0) {
        peerJoinedRef.current = true;
        setOpponentLeft(false);
        setOpponentName(peers[0]);
        setInviteOpen(false);
        if (hostRole) {
          const firstChallenge = buildRoundChallenge(1);
          setDuelMode('playing');
          void ch.send({
            type: 'broadcast',
            event: 'round_start',
            payload: firstChallenge,
          });
          startRoundChallenge(firstChallenge, false, ghostDifficulty);
        }
      } else if (peerJoinedRef.current) {
        // Opponent disconnected mid-match
        setOpponentLeft(true);
      }
    })
      .on('broadcast', { event: 'round_start' }, ({ payload }) => {
        if (payload && typeof payload === 'object' && 'round' in payload) {
          setOpponentLeft(false);
          setLastMatchXp(null);
          setLastDailyBonus(0);
          matchSubmittedRef.current = false;
          setInviteOpen(false);
          setDuelMode('playing');
          startRoundChallenge(payload as DuelChallenge, false, ghostDifficulty);
        }
      })
      .on('broadcast', { event: 'player_tap' }, ({ payload }) => {
        if (
          payload &&
          typeof payload === 'object' &&
          (payload as { uid?: string }).uid !== uid &&
          typeof (payload as { ms?: number }).ms === 'number'
        ) {
          setOppRoundMs((payload as { ms: number }).ms);
        }
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await ch.track({ uid, name: myName, joinedAt: Date.now() });
        }
      });
  }, [clearTimers, ghostDifficulty, leaveChannel, myName, startRoundChallenge, uid]);

  useEffect(() => {
    if (!autoJoinCode?.room) return;
    connectRoom(autoJoinCode.room, false);
    onAutoJoinConsumed?.();
  }, [autoJoinCode?.nonce, autoJoinCode?.room, connectRoom, onAutoJoinConsumed]);

  const startQuickMatch = () => {
    leaveChannel();
    clearTimers();
    setQuickMatching(true);
    setQueueCount(1);
    setDuelMode('waiting_friend');
    quickUnsubRef.current = subscribeArenaQuickMatch({
      mode: 'duel',
      uid,
      displayName: myName,
      onWaitingCount: setQueueCount,
      onMatched: ({ roomCode: matchedCode, isHost: host, opponentName: opp }) => {
        connectRoom(matchedCode, host, opp);
      },
    });
  };

  const launchGhostDuel = (difficultyOverride?: GhostDifficulty) => {
    const activeDifficulty = difficultyOverride ?? ghostDifficulty;
    const presetLabel =
      GHOST_DIFFICULTIES.find((d) => d.id === activeDifficulty)?.label || 'Ghost Rival';
    leaveChannel();
    clearTimers();
    setQuickMatching(false);
    setVsGhost(true);
    setIsHost(true);
    setOpponentLeft(false);
    setOpponentName(presetLabel);
    setMyScore(0);
    setOppScore(0);
    setLastMatchXp(null);
    setLastDailyBonus(0);
    matchSubmittedRef.current = false;
    setShareMsg(null);
    setDuelMode('playing');
    startRoundChallenge(buildRoundChallenge(1), true, activeDifficulty);
  };

  const handleClaimForfeitAndFinish = () => {
    clearTimers();
    setMyScore((s) => Math.max(s, 3));
    setDuelMode('match_over');
    playVictoryFanfare();
    if (!matchSubmittedRef.current) {
      matchSubmittedRef.current = true;
      void submitArenaRunToServer({
        uid,
        gameMode: 'duel',
        score: Math.max(myScore, 3),
        reactionMs: myRoundMs && myRoundMs < 9000 ? myRoundMs : null,
        won: true,
        localXpFallback: 30,
        localPatch: (prev) => ({
          duelWins: prev.duelWins + 1,
          duelMatches: prev.duelMatches + 1,
        }),
      }).then((res) => {
        setLastMatchXp(res.xpEarned);
        setLastDailyBonus(res.dailyBonusXp);
        onStatsUpdated(res.stats);
        onRunSubmitted?.(res);
      });
    }
  };

  const submitTapResult = (ms: number) => {
    if (myRoundMs !== null || duelMode !== 'playing') return;
    setMyRoundMs(ms);
    if (ms < 9000) {
      hapticTap('medium');
      playArenaPop('agree');
    } else {
      hapticTap('light');
      playWrongBuzz();
    }
    if (!vsGhost && channelRef.current) {
      void channelRef.current.send({
        type: 'broadcast',
        event: 'player_tap',
        payload: { uid, ms },
      });
    }
  };

  const handleReflexAction = () => {
    if (roundPhase === 'arming') {
      submitTapResult(9500);
      return;
    }
    if (roundPhase === 'active') {
      const elapsed = Math.max(45, Math.round(performance.now() - goTimeRef.current));
      submitTapResult(elapsed);
    }
  };

  const handleStroopChoice = (colorName: string) => {
    if (roundPhase !== 'active') return;
    if (colorName === challenge.inkColor.name) {
      const elapsed = Math.max(80, Math.round(performance.now() - goTimeRef.current));
      submitTapResult(elapsed);
    } else {
      submitTapResult(9500);
    }
  };

  const handleCopyCode = async () => {
    if (!roomCode) return;
    try {
      await navigator.clipboard.writeText(roomCode);
      setCopiedCode(true);
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleShareWin = async () => {
    if (!profile) return;
    setShareMsg('Posting...');
    try {
      await createPost({
        author: profile,
        feedScope: 'public',
        type: 'text',
        content: `Won a 1v1 Reflex Duel (${myScore}–${oppScore}) against ${opponentName} in Campus Arena! Drop into a room and challenge me.`,
      });
      setShareMsg('Posted to Feed');
      if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
      shareTimerRef.current = window.setTimeout(() => setShareMsg(null), 2500);
    } catch {
      setShareMsg('Could not post');
      if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
      shareTimerRef.current = window.setTimeout(() => setShareMsg(null), 2500);
    }
  };

  if (duelMode === 'lobby') {
    return (
      <div className="space-y-4">
        <div className="campus-card rounded-[28px] p-5 sm:p-7 space-y-5">
          <div className="space-y-1.5">
            <p className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
              Real-Time 1v1 Challenge · Best of 5
            </p>
            <h2 className="font-display text-2xl font-extrabold text-[#0F172A] dark:text-white">
              Live Reflex &amp; Color Duel
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-lg">
              Challenge a classmate over live sync or pick a calibrated Ghost Rival tier to sharpen your reaction speed.
            </p>
          </div>

          {/* Ghost Difficulty Calibration Selector */}
          <div className="space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Ghost Rival Calibration
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {GHOST_DIFFICULTIES.map((tier) => {
                const active = ghostDifficulty === tier.id;
                return (
                  <button
                    key={tier.id}
                    type="button"
                    onClick={() => setGhostDifficulty(tier.id)}
                    className={`min-h-[48px] px-3.5 py-2.5 rounded-2xl border text-left transition-all cursor-pointer ${
                      active
                        ? 'border-[#FF5C35] bg-[#FFF3EE] dark:bg-[#2A1713] text-[#0F172A] dark:text-white'
                        : 'border-slate-900/[0.08] dark:border-white/[0.08] bg-[#F7F9FD] dark:bg-[#151C2E] text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <p className="text-xs font-bold">{tier.label}</p>
                    <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {tier.desc}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={startQuickMatch}
              className="min-h-[56px] px-4 py-3 rounded-2xl campus-btn-primary text-left flex items-center gap-3 cursor-pointer"
            >
              <Zap className="w-5 h-5 shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-bold truncate">Quick Match</p>
                <p className="text-[11px] opacity-85 truncate">Auto-pair online</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => connectRoom(makeRoomCode(), true)}
              className="min-h-[56px] px-4 py-3 rounded-2xl border border-indigo-500/25 bg-[#EEF2FF] dark:bg-[#171C33] text-[#0F172A] dark:text-white text-left flex items-center gap-3 cursor-pointer"
            >
              <Users className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-bold truncate">Friend Room</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">4-char live code</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => launchGhostDuel()}
              className="min-h-[56px] px-4 py-3 rounded-2xl campus-btn-warm text-left flex items-center gap-3 cursor-pointer"
            >
              <Bot className="w-5 h-5 shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-bold truncate">Ghost Rival</p>
                <p className="text-[11px] opacity-85 truncate">
                  {GHOST_DIFFICULTIES.find((d) => d.id === ghostDifficulty)?.label} · Instant
                </p>
              </div>
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (joinInput.trim().length >= 4) {
                connectRoom(joinInput, false);
              }
            }}
            className="flex flex-col sm:flex-row gap-2.5 pt-1"
          >
            <input
              type="text"
              value={joinInput}
              onChange={(e) => setJoinInput(e.target.value.toUpperCase().slice(0, 6))}
              placeholder="Enter friend’s room code (e.g. K7Q2)"
              className="flex-1 min-w-0 min-h-[46px] rounded-2xl border border-slate-900/10 dark:border-white/10 bg-[#F6F8FC] dark:bg-[#161D2F] px-4 text-[16px] sm:text-sm font-mono uppercase tracking-widest text-[#0F172A] dark:text-white placeholder:normal-case placeholder:tracking-normal placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/35"
            />
            <button
              type="submit"
              disabled={joinInput.trim().length < 4}
              className="w-full sm:w-auto min-h-[46px] px-5 rounded-2xl bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] text-xs font-bold disabled:opacity-40 cursor-pointer shrink-0"
            >
              Join Duel
            </button>
          </form>

          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Duel wins {stats.duelWins}/{stats.duelMatches}
            {stats.fastestReactionMs !== null ? ` · Your PB reflex: ${stats.fastestReactionMs}ms` : ''}
          </p>
        </div>
      </div>
    );
  }

  if (duelMode === 'waiting_friend') {
    return (
      <div className="campus-card rounded-[28px] p-5 sm:p-7 text-center space-y-5">
        <Swords className="w-8 h-8 mx-auto text-indigo-600 dark:text-indigo-400" />
        <div className="space-y-1">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
            {quickMatching ? `Matching Online (${queueCount} in queue)` : 'Waiting for Classmate'}
          </p>
          {!quickMatching && (
            <p className="font-display text-4xl font-extrabold tracking-[0.2em] text-[#0F172A] dark:text-white font-mono">
              {roomCode}
            </p>
          )}
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {quickMatching
              ? 'Warm up with floating targets below—you will jump straight in when paired!'
              : 'Share this code with a friend so they can tap “Join Duel”. Starts automatically when both join!'}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2.5">
          {!quickMatching && (
            <>
              <button
                type="button"
                onClick={() => setInviteOpen(true)}
                className="min-h-[44px] px-4 rounded-xl campus-btn-primary text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>Invite Friend</span>
              </button>
              <button
                type="button"
                onClick={handleCopyCode}
                className="min-h-[44px] px-4 rounded-xl border border-slate-900/12 dark:border-white/12 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copiedCode ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                <span>{copiedCode ? 'Code Copied' : 'Copy Code'}</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => launchGhostDuel()}
            className="min-h-[44px] px-4 rounded-xl campus-btn-warm text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>Fight Ghost Rival Instead</span>
          </button>
          <button
            type="button"
            onClick={() => {
              leaveChannel();
              setDuelMode('lobby');
            }}
            className="min-h-[44px] px-4 rounded-xl text-xs font-semibold text-slate-500 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
          >
            Cancel
          </button>
        </div>

        <WaitingMiniArcade />

        <ArenaInviteModal
          open={inviteOpen}
          onClose={() => setInviteOpen(false)}
          gameMode="duel"
          gameTitle="1v1 Reflex Duel"
          roomCode={roomCode}
        />
      </div>
    );
  }

  if (duelMode === 'match_over') {
    const won = myScore > oppScore;
    return (
      <div className="relative overflow-hidden campus-card rounded-[28px] p-6 sm:p-8 text-center space-y-5 animate-campus-fade">
        {won &&
          CONFETTI_PIECES.map((piece, i) => (
            <span
              key={i}
              aria-hidden="true"
              style={
                {
                  left: piece.left,
                  backgroundColor: piece.color,
                  animationDelay: piece.delay,
                  '--arena-dx': piece.dx,
                } as React.CSSProperties
              }
              className="pointer-events-none absolute top-4 w-2.5 h-2.5 rounded-xs animate-arena-confetti"
            />
          ))}

        <p className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 tabular-nums">
          {won ? 'Victory' : 'Match Complete'}
          {lastMatchXp !== null ? ` · +${lastMatchXp} XP` : ''}
          {lastDailyBonus > 0 ? ` (+${lastDailyBonus} Daily Bonus!)` : ''}
        </p>
        <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0F172A] dark:text-white">
          {won ? 'You Dominated the Duel!' : `${opponentName} Took This Set`}
        </h2>
        <p className="font-display text-lg sm:text-xl font-bold text-slate-600 dark:text-slate-300 tabular-nums">
          {myName} {myScore} — {oppScore} {opponentName}
        </p>

        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              if (vsGhost) {
                launchGhostDuel();
              } else {
                setMyScore(0);
                setOppScore(0);
                setLastMatchXp(null);
                setLastDailyBonus(0);
                matchSubmittedRef.current = false;
                const first = buildRoundChallenge(1);
                setDuelMode('playing');
                if (channelRef.current) {
                  void channelRef.current.send({ type: 'broadcast', event: 'round_start', payload: first });
                }
                startRoundChallenge(first, false, ghostDifficulty);
              }
            }}
            className="min-h-[46px] px-5 rounded-2xl campus-btn-primary text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Rematch</span>
          </button>
          {profile && won && (
            <button
              type="button"
              onClick={handleShareWin}
              className="min-h-[46px] px-5 rounded-2xl border border-slate-900/15 dark:border-white/15 bg-white dark:bg-[#171E30] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Share2 className="w-4 h-4" />
              <span>{shareMsg || 'Brag on Feed'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              leaveChannel();
              setDuelMode('lobby');
            }}
            className="min-h-[46px] px-4 rounded-2xl text-xs font-semibold text-slate-500 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
          >
            Back to Lobby
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Live Scoreboard */}
      <div className="campus-card rounded-2xl px-3 sm:px-4 py-3 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 text-xs sm:text-sm tabular-nums">
        <span className="font-bold text-[#0F172A] dark:text-white truncate">
          {myName} <span className="text-indigo-600 dark:text-indigo-400">{myScore}</span>
        </span>
        <span className="text-[10.5px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-400 text-center whitespace-nowrap">
          R{round}/5 · {challenge.kind === 'reflex' ? 'Reflex' : 'Color'}
        </span>
        <span className="font-bold text-[#0F172A] dark:text-white truncate text-right">
          <span className="text-[#FF5C35]">{oppScore}</span> {opponentName}
        </span>
      </div>

      {/* Disconnect Grace Handler for Live Friend Rooms */}
      {opponentLeft && !vsGhost && (
        <div className="rounded-2xl p-4 bg-amber-50 dark:bg-amber-500/12 border border-amber-500/30 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200 font-semibold min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{opponentName} disconnected or timed out.</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleClaimForfeitAndFinish}
              className="min-h-[44px] sm:min-h-[38px] px-3 rounded-xl bg-amber-600 text-white font-bold cursor-pointer"
            >
              Claim Forfeit
            </button>
            <button
              type="button"
              onClick={() => {
                clearTimers();
                leaveChannel();
                setDuelMode('lobby');
              }}
              className="min-h-[44px] sm:min-h-[38px] px-3 rounded-xl border border-amber-600/30 font-semibold text-amber-900 dark:text-amber-200 cursor-pointer"
            >
              Exit Room
            </button>
          </div>
        </div>
      )}

      {/* Round Countdown Overlay / Stage */}
      {roundPhase === 'countdown' ? (
        <div className="campus-card rounded-[26px] sm:rounded-[28px] min-h-[220px] sm:min-h-[260px] p-5 sm:p-6 flex flex-col items-center justify-center text-center space-y-2 animate-campus-fade">
          <p className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
            Get Ready · Round 1 Starting
          </p>
          <p key={countdownNum} className="font-display text-6xl font-extrabold text-[#0F172A] dark:text-white animate-arena-tile-pop">
            {countdownNum}
          </p>
          {stats.fastestReactionMs !== null && (
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Personal Best Reflex: {stats.fastestReactionMs}ms
            </p>
          )}
        </div>
      ) : challenge.kind === 'reflex' ? (
        <button
          type="button"
          onPointerDown={(e) => {
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            e.preventDefault();
            handleReflexAction();
          }}
          onClick={(e) => {
            if (e.detail !== 0) return;
            handleReflexAction();
          }}
          className={`w-full min-h-[240px] sm:min-h-[260px] rounded-[26px] sm:rounded-[28px] p-5 sm:p-6 flex flex-col items-center justify-center text-center gap-2 transition-colors cursor-pointer select-none ${
            roundPhase === 'arming'
              ? 'bg-[#FFF3EE] dark:bg-[#2A1713] border-2 border-[#FF5C35]/35 text-[#E04322] dark:text-[#FF8566]'
              : roundPhase === 'active'
                ? 'bg-emerald-500 text-white shadow-xl shadow-emerald-500/30'
                : 'campus-card text-[#0F172A] dark:text-white'
          }`}
        >
          {roundPhase === 'arming' && (
            <>
              <p className="font-display text-2xl sm:text-3xl font-extrabold">WAIT FOR GREEN...</p>
              <p className="text-xs opacity-80">Don’t tap early or you get a false-start penalty</p>
            </>
          )}
          {roundPhase === 'active' && (
            <>
              <p className="font-display text-3xl sm:text-4xl font-extrabold">TAP NOW!</p>
              <p className="text-xs font-semibold opacity-90">
                {myRoundMs !== null
                  ? myRoundMs >= 9000
                    ? 'False start! Waiting for opponent...'
                    : `Locked in ${myRoundMs}ms — waiting...`
                  : 'Fastest finger takes the point'}
              </p>
            </>
          )}
          {roundPhase === 'round_result' && (
            <p className="font-display text-lg sm:text-xl font-bold tabular-nums">{roundBanner}</p>
          )}
        </button>
      ) : (
        <div className="campus-card rounded-[26px] sm:rounded-[28px] p-4 sm:p-7 text-center space-y-4 sm:space-y-5">
          {roundPhase === 'arming' && (
            <div className="py-8 sm:py-10 space-y-2">
              <p className="font-display text-xl sm:text-2xl font-extrabold text-[#0F172A] dark:text-white">
                GET READY: STROOP TRAP
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Tap the <strong>INK COLOR</strong> of the word — ignore what the word says!
              </p>
            </div>
          )}

          {roundPhase === 'active' && (
            <>
              <div className="space-y-1">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Tap the INK COLOR
                </p>
                <p
                  className="font-display text-4xl sm:text-5xl font-extrabold tracking-wide py-2 sm:py-3"
                  style={{ color: challenge.inkColor.hex }}
                >
                  {challenge.wordText}
                </p>
                {myRoundMs !== null && (
                  <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 tabular-nums">
                    {myRoundMs >= 9000
                      ? 'Wrong color! Waiting for opponent...'
                      : `Locked in ${myRoundMs}ms!`}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                {STROOP_COLORS.map((col) => (
                  <button
                    key={col.name}
                    type="button"
                    disabled={myRoundMs !== null}
                    onPointerDown={(e) => {
                      if (e.pointerType === 'mouse' && e.button !== 0) return;
                      e.preventDefault();
                      handleStroopChoice(col.name);
                    }}
                    onClick={(e) => {
                      if (e.detail !== 0) return;
                      handleStroopChoice(col.name);
                    }}
                    className="min-h-[60px] sm:min-h-[58px] rounded-2xl border border-slate-900/10 dark:border-white/10 bg-[#F6F8FC] dark:bg-[#171E30] font-display text-sm font-extrabold flex items-center justify-center gap-2.5 active:scale-95 transition-transform disabled:opacity-50 cursor-pointer"
                  >
                    <span
                      className="w-3.5 h-3.5 rounded-full shrink-0"
                      style={{ backgroundColor: col.hex }}
                    />
                    <span className="text-[#0F172A] dark:text-white">{col.name}</span>
                  </button>
                ))}
              </div>
            </>
          )}

          {roundPhase === 'round_result' && (
            <div className="py-10">
              <p className="font-display text-xl font-bold text-[#0F172A] dark:text-white tabular-nums">
                {roundBanner}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
