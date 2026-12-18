import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, Eraser, Paintbrush, RotateCcw, Send, Sparkles, Users, Zap } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { playArenaPop, playVictoryFanfare } from '../../lib/arenaAudio';
import { hapticTap } from '../../lib/haptics';
import { supabase } from '../../lib/supabase';
import {
  type ArenaStats,
  type SubmitArenaRunResponse,
  subscribeArenaQuickMatch,
  submitArenaRunToServer,
} from '../../services/arenaService';
import { WaitingMiniArcade } from './WaitingMiniArcade';

interface DrawGuessGameProps {
  stats: ArenaStats;
  onStatsUpdated: (next: ArenaStats) => void;
  onRunSubmitted?: (res: SubmitArenaRunResponse) => void;
}

type DrawMode = 'lobby' | 'waiting' | 'playing' | 'match_over';

const DRAW_PROMPTS = [
  'COFFEE', 'LAPTOP', 'BACKPACK', 'SUNGLASSES', 'PIZZA', 'GUITAR',
  'ROCKET', 'HEADPHONES', 'BICYCLE', 'CAMPFIRE', 'VOLCANO', 'CAMERA',
  'UMBRELLA', 'TROPHY', 'ASTRONAUT', 'SKATEBOARD',
];

const INK_COLORS = ['#0F172A', '#FF5C35', '#1A63F5', '#10B981', '#F59E0B', '#8B5CF6'];

function makeRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 4; i += 1) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

export function DrawGuessGame({ stats, onStatsUpdated, onRunSubmitted }: DrawGuessGameProps) {
  const { profile } = useAuth();
  const uid = profile?.uid || `guest_${Math.random().toString(36).slice(2, 7)}`;
  const myName = profile?.displayName || 'You';

  const [mode, setMode] = useState<DrawMode>('lobby');
  const [soloSketch, setSoloSketch] = useState(false);
  const [roomCode, setRoomCode] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [opponentName, setOpponentName] = useState('Classmate');
  const [quickMatching, setQuickMatching] = useState(false);
  const [queueCount, setQueueCount] = useState(1);

  const [isDrawer, setIsDrawer] = useState(true);
  const [secretWord, setSecretWord] = useState('PIZZA');
  const [round, setRound] = useState(1);
  const [timeLeft, setTimeLeft] = useState(45);
  const [myScore, setMyScore] = useState(0);
  const [oppScore, setOppScore] = useState(0);
  const [brushColor, setBrushColor] = useState(INK_COLORS[0]);
  const [guessInput, setGuessInput] = useState('');
  const [feedLogs, setFeedLogs] = useState<Array<{ id: string; sender: string; text: string; hit?: boolean }>>([]);
  const [lastXp, setLastXp] = useState<number | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const quickUnsubRef = useRef<(() => void) | null>(null);
  const timerRef = useRef<number | null>(null);
  const submittedRef = useRef(false);

  const clearCanvasLocal = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }, []);

  const drawSegmentLocal = useCallback(
    (x0: number, y0: number, x1: number, y1: number, color: string) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.strokeStyle = color;
      ctx.lineWidth = 4.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(x0 * canvas.width, y0 * canvas.height);
      ctx.lineTo(x1 * canvas.width, y1 * canvas.height);
      ctx.stroke();
    },
    [],
  );

  const leaveAll = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (quickUnsubRef.current) {
      quickUnsubRef.current();
      quickUnsubRef.current = null;
    }
    if (channelRef.current) {
      void supabase.removeChannel(channelRef.current);
      channelRef.current = null;
    }
  }, []);

  useEffect(() => () => leaveAll(), [leaveAll]);

  useEffect(() => {
    if (mode === 'playing') {
      clearCanvasLocal();
    }
  }, [clearCanvasLocal, mode, round]);

  const finishMatch = useCallback(
    (finalMy: number, finalOpp: number) => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setMode('match_over');
      const won = finalMy >= finalOpp;
      if (won) playVictoryFanfare();
      if (!submittedRef.current) {
        submittedRef.current = true;
        void submitArenaRunToServer({
          uid,
          gameMode: 'draw_guess',
          score: finalMy,
          won,
          localXpFallback: won ? 45 : 22,
          localPatch: (prev) => ({
            drawGuessWins: (prev.drawGuessWins || 0) + (won ? 1 : 0),
          }),
        }).then((res) => {
          setLastXp(res.xpEarned);
          onStatsUpdated(res.stats);
          onRunSubmitted?.(res);
        });
      }
    },
    [onRunSubmitted, onStatsUpdated, uid],
  );

  const advanceRound = useCallback(
    (nextMy: number, nextOpp: number) => {
      if (round >= 4) {
        finishMatch(nextMy, nextOpp);
        return;
      }
      const nextWord = DRAW_PROMPTS[(round + Math.floor(Math.random() * 5)) % DRAW_PROMPTS.length];
      setRound((r) => r + 1);
      setIsDrawer((d) => !d);
      setSecretWord(nextWord);
      setTimeLeft(45);
      clearCanvasLocal();

      if (!soloSketch && channelRef.current) {
        void channelRef.current.send({
          type: 'broadcast',
          event: 'round_advance',
          payload: { uid, nextRound: round + 1, nextWord, drawerUid: !isDrawer ? uid : '' },
        });
      }
    },
    [clearCanvasLocal, finishMatch, isDrawer, round, soloSketch, uid],
  );

  useEffect(() => {
    if (mode !== 'playing') return undefined;
    timerRef.current = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          if (isDrawer || soloSketch) {
            advanceRound(myScore, oppScore);
          }
          return 45;
        }
        return prev - 1;
      });
    }, 1000);
    return () => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [advanceRound, isDrawer, mode, myScore, oppScore, soloSketch]);

  const connectRoom = useCallback(
    (code: string, hostRole: boolean, knownOpponent?: string) => {
      leaveAll();
      setQuickMatching(false);
      setSoloSketch(false);
      const clean = code.trim().toUpperCase();
      const firstWord = DRAW_PROMPTS[clean.charCodeAt(0) % DRAW_PROMPTS.length];
      setRoomCode(clean);
      setIsDrawer(hostRole);
      setOpponentName(knownOpponent || 'Classmate');
      setSecretWord(firstWord);
      setRound(1);
      setTimeLeft(45);
      setMyScore(0);
      setOppScore(0);
      setFeedLogs([]);
      setLastXp(null);
      submittedRef.current = false;
      setMode('waiting');

      const ch = supabase.channel(`campusly_draw_${clean}`, {
        config: { presence: { key: uid } },
      });
      channelRef.current = ch;

      ch.on('presence', { event: 'sync' }, () => {
        const state = ch.presenceState();
        const peers = Object.entries(state)
          .filter(([k]) => k !== uid)
          .map(([, metas]) => (metas as Array<{ name?: string }>)[0]?.name || 'Classmate');
        if (peers.length > 0) {
          setOpponentName(peers[0]);
          setMode('playing');
        }
      })
        .on('broadcast', { event: 'stroke' }, ({ payload }) => {
          if (!payload || typeof payload !== 'object') return;
          const p = payload as {
            uid?: string;
            x0?: number;
            y0?: number;
            x1?: number;
            y1?: number;
            color?: string;
          };
          if (
            p.uid !== uid &&
            typeof p.x0 === 'number' &&
            typeof p.y0 === 'number' &&
            typeof p.x1 === 'number' &&
            typeof p.y1 === 'number'
          ) {
            drawSegmentLocal(p.x0, p.y0, p.x1, p.y1, p.color || '#0F172A');
          }
        })
        .on('broadcast', { event: 'clear_canvas' }, ({ payload }) => {
          if ((payload as { uid?: string })?.uid !== uid) clearCanvasLocal();
        })
        .on('broadcast', { event: 'guess_msg' }, ({ payload }) => {
          if (!payload || typeof payload !== 'object') return;
          const p = payload as { uid?: string; sender?: string; text?: string; hit?: boolean };
          if (p.uid !== uid && p.text) {
            setFeedLogs((prev) => [
              ...prev.slice(-18),
              { id: `${Date.now()}_${Math.random()}`, sender: p.sender || 'Classmate', text: p.text!, hit: p.hit },
            ]);
            if (p.hit) {
              playVictoryFanfare();
              const nextOpp = oppScore + 100;
              const nextMy = myScore + 60;
              setOppScore(nextOpp);
              setMyScore(nextMy);
              if (isDrawer) advanceRound(nextMy, nextOpp);
            }
          }
        })
        .on('broadcast', { event: 'round_advance' }, ({ payload }) => {
          if (!payload || typeof payload !== 'object') return;
          const p = payload as { uid?: string; nextRound?: number; nextWord?: string; drawerUid?: string };
          if (p.uid !== uid && p.nextWord) {
            setRound(p.nextRound || 2);
            setSecretWord(p.nextWord);
            setIsDrawer(p.drawerUid === uid);
            setTimeLeft(45);
            clearCanvasLocal();
          }
        })
        .subscribe(async (status) => {
          if (status === 'SUBSCRIBED') {
            await ch.track({ uid, name: myName, joinedAt: Date.now() });
          }
        });
    },
    [advanceRound, clearCanvasLocal, drawSegmentLocal, isDrawer, leaveAll, myName, myScore, oppScore, uid],
  );

  const startQuickMatch = () => {
    leaveAll();
    setQuickMatching(true);
    setQueueCount(1);
    setMode('waiting');
    quickUnsubRef.current = subscribeArenaQuickMatch({
      mode: 'draw_guess',
      uid,
      displayName: myName,
      onWaitingCount: setQueueCount,
      onMatched: ({ roomCode: matchedCode, isHost: host, opponentName: opp }) => {
        connectRoom(matchedCode, host, opp);
      },
    });
  };

  const startSoloPractice = () => {
    leaveAll();
    setSoloSketch(true);
    setIsDrawer(true);
    setOpponentName('Studio Practice');
    setSecretWord(DRAW_PROMPTS[Math.floor(Math.random() * DRAW_PROMPTS.length)]);
    setRound(1);
    setTimeLeft(45);
    setMyScore(0);
    setOppScore(0);
    setFeedLogs([]);
    setLastXp(null);
    submittedRef.current = false;
    setMode('playing');
  };

  const getRelPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawer) return;
    drawingRef.current = true;
    const pt = getRelPoint(e);
    lastPtRef.current = pt;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawer || !drawingRef.current || !lastPtRef.current) return;
    const nextPt = getRelPoint(e);
    const prevPt = lastPtRef.current;
    drawSegmentLocal(prevPt.x, prevPt.y, nextPt.x, nextPt.y, brushColor);
    lastPtRef.current = nextPt;

    if (!soloSketch && channelRef.current) {
      void channelRef.current.send({
        type: 'broadcast',
        event: 'stroke',
        payload: { uid, x0: prevPt.x, y0: prevPt.y, x1: nextPt.x, y1: nextPt.y, color: brushColor },
      });
    }
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
    lastPtRef.current = null;
  };

  const handleGuessSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isDrawer || !guessInput.trim()) return;
    const raw = guessInput.trim();
    const hit = raw.toUpperCase() === secretWord.toUpperCase();
    setGuessInput('');
    hapticTap(hit ? 'medium' : 'light');

    setFeedLogs((prev) => [
      ...prev.slice(-18),
      { id: `${Date.now()}`, sender: myName, text: hit ? `Guessed "${secretWord}"!` : raw, hit },
    ]);

    if (!soloSketch && channelRef.current) {
      void channelRef.current.send({
        type: 'broadcast',
        event: 'guess_msg',
        payload: { uid, sender: myName, text: hit ? `Guessed "${secretWord}"!` : raw, hit },
      });
    }

    if (hit) {
      playVictoryFanfare();
      const nextMy = myScore + 100;
      const nextOpp = oppScore + 60;
      setMyScore(nextMy);
      setOppScore(nextOpp);
    } else {
      playArenaPop('cap');
    }
  };

  if (mode === 'lobby') {
    return (
      <div className="campus-card rounded-[28px] p-5 sm:p-7 space-y-5">
        <div className="space-y-1.5">
          <p className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
            Live Collaborative Canvas · 45s Rounds
          </p>
          <h2 className="font-display text-2xl font-extrabold text-[#0F172A] dark:text-white flex items-center gap-2">
            <Paintbrush className="w-6 h-6 text-[#FF5C35]" />
            <span>Campus Draw &amp; Guess</span>
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-lg">
            Sketch fast on a touch canvas while your classmate guesses your strokes live over real-time sync.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <button
            type="button"
            onClick={startQuickMatch}
            className="min-h-[54px] px-4 py-3 rounded-2xl campus-btn-primary text-left flex items-center gap-3 cursor-pointer"
          >
            <Zap className="w-5 h-5 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold truncate">Quick Match</p>
              <p className="text-[11px] opacity-85 truncate">Pair with a peer</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => connectRoom(makeRoomCode(), true)}
            className="min-h-[54px] px-4 py-3 rounded-2xl border border-indigo-500/25 bg-[#EEF2FF] dark:bg-[#171C33] text-[#0F172A] dark:text-white text-left flex items-center gap-3 cursor-pointer"
          >
            <Users className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold truncate">Create Room</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">4-char invite</p>
            </div>
          </button>

          <button
            type="button"
            onClick={startSoloPractice}
            className="min-h-[54px] px-4 py-3 rounded-2xl campus-btn-warm text-left flex items-center gap-3 cursor-pointer"
          >
            <Sparkles className="w-5 h-5 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold truncate">Sketch Warmup</p>
              <p className="text-[11px] opacity-85 truncate">Solo prompt pad</p>
            </div>
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (joinCode.trim().length >= 4) connectRoom(joinCode, false);
          }}
          className="flex flex-col sm:flex-row gap-2.5"
        >
          <input
            type="text"
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.toUpperCase().slice(0, 6))}
            placeholder="Join friend draw room (e.g. D4R9)"
            className="flex-1 min-h-[46px] rounded-2xl border border-slate-900/10 dark:border-white/10 bg-[#F6F8FC] dark:bg-[#161D2F] px-4 text-sm font-mono uppercase tracking-widest text-[#0F172A] dark:text-white placeholder:normal-case placeholder:tracking-normal placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/35"
          />
          <button
            type="submit"
            disabled={joinCode.trim().length < 4}
            className="min-h-[46px] px-5 rounded-2xl bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] text-xs font-bold disabled:opacity-40 cursor-pointer"
          >
            Join Room
          </button>
        </form>

        <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          Draw &amp; Guess Wins: {stats.drawGuessWins || 0}
        </p>
      </div>
    );
  }

  if (mode === 'waiting') {
    return (
      <div className="campus-card rounded-[28px] p-5 sm:p-7 space-y-5 text-center">
        <div className="space-y-1.5">
          <p className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
            {quickMatching ? `Finding Sketch Partner (${queueCount} in queue)` : 'Draw Room Ready'}
          </p>
          {!quickMatching && (
            <p className="font-display text-4xl font-extrabold font-mono tracking-[0.2em] text-[#0F172A] dark:text-white">
              {roomCode}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
            {!quickMatching && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(roomCode);
                    setCopiedCode(true);
                    window.setTimeout(() => setCopiedCode(false), 1600);
                  } catch {}
                }}
                className="min-h-[42px] px-3.5 rounded-xl border border-slate-900/12 dark:border-white/12 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copiedCode ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                {copiedCode ? 'Copied' : 'Copy Code'}
              </button>
            )}
            <button
              type="button"
              onClick={startSoloPractice}
              className="min-h-[42px] px-3.5 rounded-xl campus-btn-warm text-xs font-bold cursor-pointer"
            >
              Sketch Solo While Ready
            </button>
            <button
              type="button"
              onClick={() => {
                leaveAll();
                setMode('lobby');
              }}
              className="min-h-[42px] px-3.5 rounded-xl text-xs font-semibold text-slate-500 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>

        <WaitingMiniArcade />
      </div>
    );
  }

  if (mode === 'match_over') {
    const won = myScore >= oppScore;
    return (
      <div className="campus-card rounded-[28px] p-6 sm:p-8 text-center space-y-5 animate-campus-fade">
        <p className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 tabular-nums">
          {soloSketch ? 'Sketch Complete' : won ? 'Victory' : 'Round Complete'}
          {lastXp !== null ? ` · +${lastXp} XP` : ''}
        </p>
        <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0F172A] dark:text-white">
          {soloSketch ? 'Great Warm-Up Sketches!' : won ? 'Master Illustrator!' : `${opponentName} Took the Crown`}
        </h2>
        {!soloSketch && (
          <p className="font-display text-lg font-bold text-slate-600 dark:text-slate-300 tabular-nums">
            {myName} {myScore} — {oppScore} {opponentName}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => (soloSketch ? startSoloPractice() : connectRoom(makeRoomCode(), true))}
            className="min-h-[46px] px-5 rounded-2xl campus-btn-primary text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            Play Again
          </button>
          <button
            type="button"
            onClick={() => {
              leaveAll();
              setMode('lobby');
            }}
            className="min-h-[46px] px-4 rounded-2xl text-xs font-semibold text-slate-500 cursor-pointer"
          >
            Lobby
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      <div className="campus-card rounded-2xl px-4 py-2.5 flex items-center justify-between gap-2 text-xs tabular-nums">
        <span className="font-bold text-[#0F172A] dark:text-white">
          {isDrawer ? `Draw: ${secretWord}` : `Guess: ${secretWord.length} letters`}
        </span>
        <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
          R{round}/4 · {timeLeft}s
        </span>
        {!soloSketch && (
          <span className="font-bold text-[#FF5C35]">
            {myScore}–{oppScore}
          </span>
        )}
      </div>

      <div className="campus-card rounded-[26px] p-3.5 sm:p-4 space-y-3">
        <canvas
          ref={canvasRef}
          width={640}
          height={380}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="w-full aspect-[16/10] rounded-2xl bg-white border border-slate-900/10 touch-none cursor-crosshair"
        />

        {isDrawer ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {INK_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setBrushColor(hex)}
                  aria-label={`Color ${hex}`}
                  style={{ backgroundColor: hex }}
                  className={`w-8 h-8 rounded-full transition-transform cursor-pointer ${
                    brushColor === hex ? 'scale-115 ring-2 ring-offset-2 ring-indigo-500' : ''
                  }`}
                />
              ))}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  clearCanvasLocal();
                  if (!soloSketch && channelRef.current) {
                    void channelRef.current.send({ type: 'broadcast', event: 'clear_canvas', payload: { uid } });
                  }
                }}
                className="min-h-[38px] px-3 rounded-xl border border-slate-900/12 dark:border-white/12 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Eraser className="w-3.5 h-3.5" />
                Clear
              </button>
              {soloSketch && (
                <button
                  type="button"
                  onClick={() => advanceRound(myScore + 40, 0)}
                  className="min-h-[38px] px-3 rounded-xl campus-btn-primary text-xs font-bold cursor-pointer"
                >
                  Next Prompt
                </button>
              )}
            </div>
          </div>
        ) : (
          <form onSubmit={handleGuessSubmit} className="flex gap-2">
            <input
              type="text"
              value={guessInput}
              onChange={(e) => setGuessInput(e.target.value)}
              placeholder={`Type your guess (${secretWord.length} letters)...`}
              className="flex-1 min-h-[44px] px-3.5 rounded-2xl border border-slate-900/12 dark:border-white/12 bg-[#F6F8FC] dark:bg-[#161D2F] text-xs text-[#0F172A] dark:text-white"
            />
            <button
              type="submit"
              disabled={!guessInput.trim()}
              className="min-h-[44px] px-4 rounded-2xl campus-btn-primary text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              Guess
            </button>
          </form>
        )}

        {feedLogs.length > 0 && (
          <div className="max-h-24 overflow-y-auto space-y-1 text-xs pt-1 border-t border-slate-900/[0.06] dark:border-white/[0.07]">
            {feedLogs.map((log) => (
              <p
                key={log.id}
                className={
                  log.hit ? 'font-bold text-emerald-600 dark:text-emerald-400' : 'text-slate-600 dark:text-slate-300'
                }
              >
                <strong>{log.sender}:</strong> {log.text}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
