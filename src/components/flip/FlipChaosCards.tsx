import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bomb,
  Brain,
  Crosshair,
  RotateCcw,
  Sparkles,
  Timer,
  Zap,
} from 'lucide-react';
import { motion } from 'motion/react';
import { playFlipSfx } from '../../lib/flipAudio';
import { hapticTap } from '../../lib/haptics';

export interface ChaosCardCommonProps {
  isActive: boolean;
  isNearby?: boolean;
  salt?: number;
  onReward: (label: string, xp: number) => void;
  onSharePrank?: (message: string) => void;
  onPostPrompt?: (prompt: string) => void;
  onNextCard: () => void;
  onGameActiveChange?: (active: boolean) => void;
}

// ============================================================================
// 1. STOP AT 5.00! — Millisecond nerve-breaker
// ============================================================================
export function StopAtFiveCard({ onReward, onNextCard }: ChaosCardCommonProps) {
  const [phase, setPhase] = useState<'idle' | 'running' | 'done'>('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  const startRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const [bestDiff, setBestDiff] = useState<number | null>(() => {
    try {
      const v = Number(window.localStorage.getItem('campusly_flip_best_5s'));
      return Number.isFinite(v) && v >= 0 ? v : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const start = () => {
    hapticTap('light');
    playFlipSfx('pop');
    startRef.current = performance.now();
    setElapsedMs(0);
    setPhase('running');

    const tick = () => {
      const now = performance.now() - startRef.current;
      setElapsedMs(now);
      if (now < 9990) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        setPhase('done');
        playFlipSfx('fail');
      }
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  const stop = () => {
    if (phase !== 'running') return;
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    const finalMs = performance.now() - startRef.current;
    setElapsedMs(finalMs);
    setPhase('done');
    const diff = Math.abs(finalMs - 5000);
    if (bestDiff === null || diff < bestDiff) {
      setBestDiff(diff);
      try {
        window.localStorage.setItem('campusly_flip_best_5s', String(Math.round(diff)));
      } catch {
        // Ignore
      }
    }
    if (diff <= 60) {
      playFlipSfx('win');
      hapticTap('success');
      onReward('SURGICAL 5.00!', 60);
    } else if (diff <= 220) {
      playFlipSfx('win');
      hapticTap('medium');
      onReward('Insane Timing!', 30);
    } else {
      playFlipSfx('fail');
      hapticTap('light');
      onReward('So close!', 10);
    }
  };

  const diffSec = Math.abs(elapsedMs - 5000) / 1000;
  const verdict =
    diffSec <= 0.06
      ? 'GODLIKE TIMING'
      : diffSec <= 0.22
        ? 'Ice in your veins'
        : diffSec <= 0.55
          ? 'Respectable... try again'
          : 'Way off. One more go.';

  return (
    <div
      className="my-auto flex flex-col items-center text-center gap-5 w-full"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="space-y-1">
        <p className="text-xs font-semibold text-amber-300 inline-flex items-center gap-1.5">
          <Timer className="w-3.5 h-3.5" />
          Micro-Game · Blind Timing
        </p>
        <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
          Freeze it on exactly 5.00s
        </h2>
      </div>

      {/* Timer display hides numbers past 2.5s to turn it into pure mental chaos! */}
      <div className="font-mono text-6xl sm:text-7xl font-black tracking-tight tabular-nums text-white drop-shadow-lg">
        {phase === 'running' && elapsedMs > 2350
          ? '?.??'
          : (elapsedMs / 1000).toFixed(2)}
      </div>

      {phase === 'running' && elapsedMs > 2350 && (
        <p className="text-xs font-bold text-amber-300 animate-pulse">
          BLIND ZONE — trust your gut!
        </p>
      )}

      {phase === 'done' && (
        <div className="space-y-1">
          <p className="text-lg font-extrabold text-white">{verdict}</p>
          <p className="text-xs text-white/75 tabular-nums">
            Off by {diffSec.toFixed(2)}s
            {bestDiff !== null ? ` · Best: ${(bestDiff / 1000).toFixed(2)}s` : ''}
          </p>
        </div>
      )}

      <div className="flex items-center gap-3 pt-2">
        {phase === 'idle' && (
          <button
            type="button"
            onClick={start}
            className="min-h-[54px] px-8 rounded-full bg-white text-[#0F172A] text-sm font-extrabold flip-3d-key flip-3d-key-light cursor-pointer"
          >
            Start Clock
          </button>
        )}
        {phase === 'running' && (
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              stop();
            }}
            onClick={(e) => {
              if (e.detail === 0) stop();
            }}
            className="min-h-[64px] px-12 rounded-full bg-[#FF5C35] text-white text-base font-black flip-3d-key flip-3d-key-accent cursor-pointer touch-none"
          >
            FREEZE!
          </button>
        )}
        {phase === 'done' && (
          <>
            <button
              type="button"
              onClick={start}
              className="min-h-[48px] px-5 rounded-full bg-white text-[#0F172A] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Again
            </button>
            <button
              type="button"
              onClick={onNextCard}
              className="min-h-[48px] px-5 rounded-full bg-white/15 border border-white/25 text-white text-xs font-bold cursor-pointer"
            >
              Next Surprise
            </button>
          </>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// 2. REFLEX DUEL — Exact millisecond reaction test
// ============================================================================
export function ReflexFlashCard({ onReward, onNextCard }: ChaosCardCommonProps) {
  const [phase, setPhase] = useState<'idle' | 'wait' | 'go' | 'early' | 'done'>('idle');
  const [reactionMs, setReactionMs] = useState<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const goTimeRef = useRef(0);
  const lastPointerTapRef = useRef(0);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const begin = () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    hapticTap('light');
    setReactionMs(null);
    setPhase('wait');
    const delay = 1400 + Math.random() * 2400;
    timerRef.current = window.setTimeout(() => {
      goTimeRef.current = performance.now();
      setPhase('go');
      playFlipSfx('flash');
      hapticTap('medium');
    }, delay);
  };

  const tapPad = () => {
    if (phase === 'idle' || phase === 'done' || phase === 'early') {
      begin();
      return;
    }
    if (phase === 'wait') {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      setPhase('early');
      playFlipSfx('fail');
      hapticTap('light');
      return;
    }
    if (phase === 'go') {
      const ms = Math.round(performance.now() - goTimeRef.current);
      setReactionMs(ms);
      setPhase('done');
      if (ms < 240) {
        playFlipSfx('win');
        hapticTap('success');
        onReward(`${ms}ms Reflexes!`, 45);
      } else {
        playFlipSfx('pop');
        onReward(`${ms}ms Reflex`, 18);
      }
    }
  };

  const padBg =
    phase === 'go'
      ? 'bg-emerald-400 text-[#052E16]'
      : phase === 'wait'
        ? 'bg-rose-600 text-white'
        : phase === 'early'
          ? 'bg-amber-400 text-[#1F1300]'
          : 'bg-white/15 border border-white/25 text-white';

  const padLabel =
    phase === 'idle'
      ? 'Tap to Arm'
      : phase === 'wait'
        ? 'WAIT...'
        : phase === 'go'
          ? 'TAP NOW!'
          : phase === 'early'
            ? 'TOO EARLY! Retry'
            : `${reactionMs} ms`;

  return (
    <div
      className="my-auto flex flex-col items-center text-center gap-5 w-full"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="space-y-1">
        <p className="text-xs font-semibold text-emerald-300 inline-flex items-center gap-1.5">
          <Zap className="w-3.5 h-3.5" />
          Micro-Game · Reflex Check
        </p>
        <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
          Tap the instant it turns green
        </h2>
      </div>

      <div className="flip-3d-perspective w-full max-w-[300px]">
        <motion.button
          type="button"
          whileTap={{ scale: 0.94 }}
          onPointerDown={(e) => {
            e.preventDefault();
            lastPointerTapRef.current = performance.now();
            tapPad();
          }}
          onClick={() => {
            if (performance.now() - lastPointerTapRef.current < 450) return;
            tapPad();
          }}
          className={`w-full h-[180px] rounded-[28px] font-display text-3xl font-black flip-3d-board transition-colors cursor-pointer flex flex-col items-center justify-center gap-2 touch-none ${padBg}`}
        >
          <span>{padLabel}</span>
          {phase === 'done' && reactionMs !== null && (
            <span className="text-xs font-bold opacity-85">
              {reactionMs < 210
                ? 'Superhuman reflexes'
                : reactionMs < 290
                  ? 'Locked in!'
                  : 'Still waking up? Tap to retry'}
            </span>
          )}
        </motion.button>
      </div>

      {phase === 'done' && (
        <button
          type="button"
          onClick={onNextCard}
          className="min-h-[42px] px-5 rounded-full bg-white/15 border border-white/25 text-xs font-bold text-white cursor-pointer"
        >
          Next Surprise
        </button>
      )}
    </div>
  );
}

// ============================================================================
// 3. COLOR LIE (Stroop Brain Break) — 3 rapid rounds
// ============================================================================
const COLOR_OPTIONS = [
  { name: 'RED', hex: '#EF4444' },
  { name: 'BLUE', hex: '#3B82F6' },
  { name: 'GREEN', hex: '#22C55E' },
  { name: 'GOLD', hex: '#FACC15' },
];

export function ColorLieCard({ onReward, onNextCard }: ChaosCardCommonProps) {
  const [round, setRound] = useState(0);
  const [score, setScore] = useState(0);
  const [done, setDone] = useState(false);

  const puzzle = useMemo(() => {
    const wordIdx = (round * 3 + Math.floor(Math.random() * 4)) % 4;
    const inkIdx = (wordIdx + 1 + Math.floor(Math.random() * 3)) % 4;
    return {
      word: COLOR_OPTIONS[wordIdx].name,
      ink: COLOR_OPTIONS[inkIdx],
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round, done]);

  const pick = (name: string) => {
    if (done) return;
    const correct = name === puzzle.ink.name;
    const nextScore = score + (correct ? 1 : 0);
    setScore(nextScore);
    if (correct) {
      playFlipSfx('pop');
      hapticTap('light');
    } else {
      playFlipSfx('fail');
      hapticTap('medium');
    }
    if (round >= 2) {
      setDone(true);
      if (nextScore === 3) {
        playFlipSfx('win');
        onReward('Brain Unbroken 3/3!', 45);
      } else {
        onReward(`${nextScore}/3 Color Lie`, 15);
      }
    } else {
      setRound((r) => r + 1);
    }
  };

  return (
    <div
      className="my-auto flex flex-col items-center text-center gap-5 w-full"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="space-y-1">
        <p className="text-xs font-semibold text-sky-300">
          Brain Breaker · Round {Math.min(3, round + 1)}/3
        </p>
        <h2 className="font-display text-xl sm:text-2xl font-extrabold text-white">
          Tap the INK COLOR, not the word
        </h2>
      </div>

      {done ? (
        <div className="space-y-4">
          <p className="font-display text-5xl font-black text-white tabular-nums">
            {score}/3
          </p>
          <p className="text-sm text-white/80">
            {score === 3 ? 'Flawless brain wiring.' : 'Your eyes lied to you.'}
          </p>
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => {
                setRound(0);
                setScore(0);
                setDone(false);
              }}
              className="min-h-[44px] px-5 rounded-full bg-white text-[#0F172A] text-xs font-extrabold cursor-pointer"
            >
              Play Again
            </button>
            <button
              type="button"
              onClick={onNextCard}
              className="min-h-[44px] px-5 rounded-full bg-white/15 border border-white/25 text-xs font-bold text-white cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      ) : (
        <>
          <div
            className="font-display text-6xl font-black tracking-tight drop-shadow-xl py-3"
            style={{ color: puzzle.ink.hex }}
          >
            {puzzle.word}
          </div>
          <div className="grid grid-cols-2 gap-2.5 w-full max-w-[300px] flip-3d-board p-3 rounded-2xl bg-black/35 border border-white/15">
            {COLOR_OPTIONS.map((c) => (
              <button
                key={c.name}
                type="button"
                onClick={() => pick(c.name)}
                className="min-h-[50px] rounded-2xl bg-white/15 hover:bg-white/25 border border-white/20 text-sm font-extrabold text-white flip-3d-key cursor-pointer"
              >
                {c.name}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ============================================================================
// 4. TAP FRENZY — 6-second teleporting target chase
// ============================================================================
export function TapFrenzyCard({ isActive, onReward, onNextCard }: ChaosCardCommonProps) {
  const [phase, setPhase] = useState<'idle' | 'playing' | 'done'>('idle');
  const [hits, setHits] = useState(0);
  const [timeLeft, setTimeLeft] = useState(6);
  const [pos, setPos] = useState({ x: 50, y: 50 });
  const [targetEmoji, setTargetEmoji] = useState('🪳');
  const lastTapRef = useRef(0);

  const jump = () => {
    const emojis = ['🪳', '🐸', '🍕', '👻', '⚡', '🎯'];
    setTargetEmoji(emojis[Math.floor(Math.random() * emojis.length)]);
    setPos({
      x: 16 + Math.random() * 68,
      y: 18 + Math.random() * 64,
    });
  };

  useEffect(() => {
    if (phase !== 'playing' || !isActive) return undefined;
    let last = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const dt = (now - last) / 1000;
      last = now;
      setTimeLeft((prev) => {
        const next = Math.max(0, prev - dt);
        if (next <= 0) {
          window.clearInterval(id);
          setPhase('done');
          playFlipSfx('win');
        }
        return next;
      });
    }, 80);
    return () => window.clearInterval(id);
  }, [phase, isActive]);

  const start = () => {
    setHits(0);
    setTimeLeft(6);
    setPhase('playing');
    jump();
    playFlipSfx('pop');
  };

  const hitTarget = () => {
    if (phase !== 'playing') return;
    const next = hits + 1;
    setHits(next);
    hapticTap('light');
    playFlipSfx('tick');
    jump();
    if (next === 10) {
      onReward('10-Hit Frenzy!', 40);
    }
  };

  return (
    <div
      className="my-auto flex flex-col items-center text-center gap-4 w-full"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="space-y-1">
        <p className="text-xs font-semibold text-orange-300 inline-flex items-center gap-1.5">
          <Crosshair className="w-3.5 h-3.5" />
          Chaos Sprint · {timeLeft.toFixed(1)}s
        </p>
        <h2 className="font-display text-2xl font-extrabold text-white">
          Catch as many as you can
        </h2>
      </div>

      <div className="relative w-full max-w-[330px] h-[240px] rounded-[28px] bg-black/40 border border-white/20 overflow-hidden flip-3d-board">
        {phase === 'idle' && (
          <button
            type="button"
            onClick={start}
            className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-white cursor-pointer"
          >
            <span className="text-5xl">🎯</span>
            <span className="min-h-[44px] px-6 rounded-full bg-white text-[#0F172A] text-sm font-extrabold inline-flex items-center">
              Start 6s Frenzy
            </span>
          </button>
        )}

        {phase === 'playing' && (
          <>
            <span className="absolute top-3 left-4 font-mono text-lg font-black text-white/90 tabular-nums">
              {hits}
            </span>
            <motion.button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                lastTapRef.current = performance.now();
                hitTarget();
              }}
              onClick={() => {
                if (performance.now() - lastTapRef.current < 450) return;
                hitTarget();
              }}
              animate={{ left: `${pos.x}%`, top: `${pos.y}%` }}
              transition={{ type: 'spring', stiffness: 650, damping: 28 }}
              className="absolute -translate-x-1/2 -translate-y-1/2 w-14 h-14 rounded-full bg-white/15 border border-white/30 text-3xl flex items-center justify-center active:scale-75 cursor-pointer touch-none"
            >
              {targetEmoji}
            </motion.button>
          </>
        )}

        {phase === 'done' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-4">
            <p className="font-display text-5xl font-black text-white tabular-nums">
              {hits} hits
            </p>
            <p className="text-xs text-white/75">
              {hits >= 11 ? 'Cracked thumb speed!' : hits >= 7 ? 'Solid reflexes.' : 'They escaped!'}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={start}
                className="min-h-[40px] px-4 rounded-full bg-white text-[#0F172A] text-xs font-extrabold cursor-pointer"
              >
                Rematch
              </button>
              <button
                type="button"
                onClick={onNextCard}
                className="min-h-[40px] px-4 rounded-full bg-white/15 text-white text-xs font-bold cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// 5. BOMB DEFUSE — Cut the right wire before boom!
// ============================================================================
const BOMB_PUZZLES = [
  {
    clue: 'Cut the wire that is NOT red, NOT blue, and NOT on the right.',
    wires: [
      { id: 'red', label: 'Red', cls: 'bg-rose-500' },
      { id: 'green', label: 'Green', cls: 'bg-emerald-500' },
      { id: 'blue', label: 'Blue', cls: 'bg-sky-500' },
      { id: 'amber', label: 'Gold', cls: 'bg-amber-400' },
    ],
    answer: 'green',
  },
  {
    clue: 'Cut the wire with the fewest letters.',
    wires: [
      { id: 'purple', label: 'Violet', cls: 'bg-violet-500' },
      { id: 'red', label: 'Red', cls: 'bg-rose-500' },
      { id: 'amber', label: 'Gold', cls: 'bg-amber-400' },
      { id: 'teal', label: 'Cyan', cls: 'bg-cyan-400' },
    ],
    answer: 'red',
  },
  {
    clue: 'Cut the wire that is the color of a stop light GO.',
    wires: [
      { id: 'amber', label: 'Gold', cls: 'bg-amber-400' },
      { id: 'red', label: 'Red', cls: 'bg-rose-500' },
      { id: 'green', label: 'Green', cls: 'bg-emerald-500' },
      { id: 'blue', label: 'Blue', cls: 'bg-sky-500' },
    ],
    answer: 'green',
  },
  {
    clue: 'Cut the ONLY wire that starts with a vowel.',
    wires: [
      { id: 'red', label: 'Red', cls: 'bg-rose-500' },
      { id: 'blue', label: 'Blue', cls: 'bg-sky-500' },
      { id: 'orange', label: 'Orange', cls: 'bg-orange-500' },
      { id: 'pink', label: 'Pink', cls: 'bg-pink-400' },
    ],
    answer: 'orange',
  },
  {
    clue: 'Cut the wire matching the color of a ripe banana.',
    wires: [
      { id: 'violet', label: 'Violet', cls: 'bg-violet-500' },
      { id: 'yellow', label: 'Yellow', cls: 'bg-yellow-400' },
      { id: 'cyan', label: 'Cyan', cls: 'bg-cyan-400' },
      { id: 'rose', label: 'Rose', cls: 'bg-rose-500' },
    ],
    answer: 'yellow',
  },
  {
    clue: 'Cut the SECOND wire from the bottom.',
    wires: [
      { id: 'amber', label: 'Amber', cls: 'bg-amber-400' },
      { id: 'teal', label: 'Teal', cls: 'bg-teal-400' },
      { id: 'blue', label: 'Blue', cls: 'bg-sky-500' },
      { id: 'red', label: 'Red', cls: 'bg-rose-500' },
    ],
    answer: 'blue',
  },
  {
    clue: 'Cut the wire with exactly SIX letters in its label.',
    wires: [
      { id: 'red', label: 'Red', cls: 'bg-rose-500' },
      { id: 'silver', label: 'Silver', cls: 'bg-slate-300' },
      { id: 'gold', label: 'Gold', cls: 'bg-amber-400' },
      { id: 'lime', label: 'Lime', cls: 'bg-lime-400' },
    ],
    answer: 'silver',
  },
  {
    clue: 'Cut the wire that is NOT warm (ignore red, gold, orange).',
    wires: [
      { id: 'red', label: 'Red', cls: 'bg-rose-500' },
      { id: 'orange', label: 'Orange', cls: 'bg-orange-500' },
      { id: 'cobalt', label: 'Blue', cls: 'bg-blue-500' },
      { id: 'gold', label: 'Gold', cls: 'bg-amber-400' },
    ],
    answer: 'cobalt',
  },
];

export function BombDefuseCard({ isActive, salt = 0, onReward, onNextCard }: ChaosCardCommonProps) {
  const puzzle = useMemo(
    () => BOMB_PUZZLES[Math.abs(salt) % BOMB_PUZZLES.length],
    [salt],
  );
  const [phase, setPhase] = useState<'armed' | 'defused' | 'boom'>('armed');
  const [secondsLeft, setSecondsLeft] = useState(8);

  useEffect(() => {
    if (!isActive || phase !== 'armed') return undefined;
    const id = window.setInterval(() => {
      setSecondsLeft((s) => {
        if (s <= 1) {
          window.clearInterval(id);
          setPhase('boom');
          playFlipSfx('boom');
          hapticTap('success');
          return 0;
        }
        playFlipSfx('tick');
        return s - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [isActive, phase]);

  const cutWire = (wireId: string) => {
    if (phase !== 'armed') return;
    if (wireId === puzzle.answer) {
      setPhase('defused');
      playFlipSfx('win');
      hapticTap('success');
      onReward('Bomb Defused!', 50);
    } else {
      setPhase('boom');
      playFlipSfx('boom');
      hapticTap('success');
    }
  };

  return (
    <motion.div
      animate={phase === 'boom' ? { x: [0, -14, 14, -10, 10, 0] } : undefined}
      transition={{ duration: 0.45 }}
      className="my-auto flex flex-col items-center text-center gap-5 w-full"
      onClick={(e) => e.stopPropagation()}
    >
      {phase === 'boom' ? (
        <div className="space-y-3">
          <div className="text-7xl">💥</div>
          <h2 className="font-display text-4xl font-black text-rose-400">KABOOM!</h2>
          <p className="text-sm text-white/80 max-w-xs mx-auto">
            You just blew up the library Wi-Fi. Answer was <strong>{puzzle.answer}</strong>.
          </p>
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSecondsLeft(8);
                setPhase('armed');
              }}
              className="min-h-[46px] px-5 rounded-full bg-white/15 border border-white/25 text-white text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Retry
            </button>
            <button
              type="button"
              onClick={onNextCard}
              className="min-h-[46px] px-6 rounded-full bg-white text-[#0F172A] text-sm font-extrabold cursor-pointer"
            >
              Next Card
            </button>
          </div>
        </div>
      ) : phase === 'defused' ? (
        <div className="space-y-3">
          <div className="text-7xl">😎</div>
          <h2 className="font-display text-3xl font-black text-emerald-300">DEFUSED!</h2>
          <p className="text-sm text-white/80">With {secondsLeft}s to spare. Campus saved.</p>
          <button
            type="button"
            onClick={onNextCard}
            className="min-h-[46px] px-6 rounded-full bg-white text-[#0F172A] text-sm font-extrabold cursor-pointer"
          >
            Keep Flipping
          </button>
        </div>
      ) : (
        <>
          <div className="space-y-1">
            <p className="text-xs font-semibold text-rose-300 inline-flex items-center gap-1.5">
              <Bomb className="w-3.5 h-3.5" />
              Panic Puzzle · {secondsLeft}s left
            </p>
            <h2 className="font-display text-2xl font-extrabold text-white leading-snug max-w-sm">
              {puzzle.clue}
            </h2>
          </div>

          <div className="w-full max-w-[310px] space-y-2.5 flip-3d-board p-3 rounded-2xl bg-black/40 border border-white/15">
            {puzzle.wires.map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => cutWire(w.id)}
                className="w-full min-h-[50px] px-4 rounded-2xl bg-black/45 border border-white/20 flex items-center gap-3 hover:bg-white/10 flip-3d-key cursor-pointer"
              >
                <span className={`flex-1 h-2.5 rounded-full ${w.cls} shadow-[0_2px_6px_rgba(0,0,0,0.5),inset_0_1px_1px_rgba(255,255,255,0.6)]`} />
                <span className="text-xs font-extrabold text-white w-14 text-right">
                  {w.label}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </motion.div>
  );
}

// ============================================================================
// 6. QUICK TRIVIA / BRAIN SHOCK — Fresh rotating facts & myth-busters
// ============================================================================
const TRIVIA_BANK = [
  {
    q: 'Which animal actually sleeps with one half of its brain awake?',
    opts: ['Dolphin', 'Koala', 'Sloth', 'Owl'],
    answer: 0,
    fact: 'Dolphins rest one hemisphere at a time so they keep swimming and breathing.',
  },
  {
    q: 'How long is the shortest commercial flight in the world?',
    opts: ['12 minutes', '90 seconds', '5 minutes', '22 minutes'],
    answer: 1,
    fact: 'Westray to Papa Westray in Scotland often finishes in under 2 minutes.',
  },
  {
    q: 'Which planet spins completely backwards compared to most others?',
    opts: ['Mars', 'Jupiter', 'Venus', 'Mercury'],
    answer: 2,
    fact: 'On Venus, the sun rises in the west and sets in the east.',
  },
  {
    q: 'What is technically considered a berry in botany?',
    opts: ['Strawberry', 'Raspberry', 'Banana', 'Blackberry'],
    answer: 2,
    fact: 'Bananas and avocados are true berries. Strawberries are not.',
  },
  {
    q: 'How many hearts does an octopus have?',
    opts: ['One', 'Two', 'Three', 'Five'],
    answer: 2,
    fact: 'Two pump blood to the gills and the third pumps it to the rest of the body.',
  },
  {
    q: 'Which country has the most time zones in the world?',
    opts: ['Russia', 'United States', 'France', 'Australia'],
    answer: 2,
    fact: 'Thanks to overseas territories, France spans 12 time zones.',
  },
  {
    q: 'What was the very first item ever sold on eBay in 1995?',
    opts: ['A broken laser pointer', 'A vinyl record', 'A baseball card', 'A textbook'],
    answer: 0,
    fact: 'Someone gladly paid $14.83 for a broken laser pointer.',
  },
  {
    q: 'Which human sense is most strongly tied to sudden vivid memory?',
    opts: ['Sight', 'Hearing', 'Smell', 'Touch'],
    answer: 2,
    fact: 'The olfactory bulb connects directly to the brain’s emotional memory hub.',
  },
  {
    q: 'What is the only food that naturally never spoils?',
    opts: ['White rice', 'Honey', 'Peanut butter', 'Popcorn'],
    answer: 1,
    fact: 'Edible honey over 3,000 years old has been found sealed in ancient tombs.',
  },
  {
    q: 'Which movie character was originally going to be a parrot?',
    opts: ['Yoda', 'Shrek', 'Woody', 'Olaf'],
    answer: 0,
    fact: 'Early concept art for Star Wars nearly gave Yoda a completely different look.',
  },
  {
    q: 'About how many lightning bolts strike Earth every single second?',
    opts: ['5', '100', '2,000', '12'],
    answer: 1,
    fact: 'Roughly 8 million strikes hit Earth every single day.',
  },
  {
    q: 'Which everyday app started out as a podcast directory before pivoting?',
    opts: ['Instagram', 'Twitter', 'Spotify', 'Snapchat'],
    answer: 1,
    fact: 'Twitter grew out of an internal hackathon at a podcast startup called Odeo.',
  },
];

export function QuickTriviaCard({ salt = 0, onReward, onNextCard }: ChaosCardCommonProps) {
  const item = useMemo(() => TRIVIA_BANK[Math.abs(salt) % TRIVIA_BANK.length], [salt]);
  const [picked, setPicked] = useState<number | null>(null);

  const choose = (idx: number) => {
    if (picked !== null) return;
    setPicked(idx);
    if (idx === item.answer) {
      playFlipSfx('win');
      hapticTap('success');
      onReward('Big Brain Trivia!', 40);
    } else {
      playFlipSfx('fail');
      hapticTap('light');
      onReward('Learned Something!', 10);
    }
  };

  return (
    <div
      className="my-auto flex flex-col items-center text-center gap-5 w-full"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="space-y-1.5">
        <p className="text-xs font-semibold text-cyan-300 inline-flex items-center gap-1.5">
          <Brain className="w-3.5 h-3.5" />
          Mind Twist Trivia
        </p>
        <h2 className="font-display text-2xl sm:text-[28px] font-extrabold text-white leading-snug max-w-sm">
          {item.q}
        </h2>
      </div>

      <div className="w-full max-w-[320px] space-y-2">
        {item.opts.map((opt, idx) => {
          const isPicked = picked === idx;
          const isCorrect = idx === item.answer;
          let cls = 'bg-white/12 border-white/20 text-white hover:bg-white/20';
          if (picked !== null) {
            if (isCorrect) cls = 'bg-emerald-500 border-emerald-400 text-[#052E16]';
            else if (isPicked) cls = 'bg-rose-500 border-rose-400 text-white';
            else cls = 'bg-white/5 border-white/10 text-white/50';
          }
          return (
            <button
              key={opt}
              type="button"
              onClick={() => choose(idx)}
              disabled={picked !== null}
              className={`w-full min-h-[48px] px-4 rounded-2xl border text-sm font-bold transition-all active:scale-[0.98] cursor-pointer disabled:cursor-default ${cls}`}
            >
              {opt}
            </button>
          );
        })}
      </div>

      {picked !== null && (
        <div className="space-y-3 max-w-xs">
          <p className="text-xs sm:text-sm text-white/85 leading-relaxed">{item.fact}</p>
          <button
            type="button"
            onClick={onNextCard}
            className="min-h-[44px] px-6 rounded-full bg-white text-[#0F172A] text-xs font-extrabold cursor-pointer"
          >
            Next Card
          </button>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 7. CAMPUS ORACLE — Random campus fortune card
// ============================================================================
const FORTUNES = [
  'You are surviving the next 48 hours purely on vibes, iced coffee, and blind confidence.',
  'Someone on this campus thinks you are way cooler than you think you are.',
  'Your next accidental eye contact in the corridor will live rent-free in your head for 3 days.',
  'The assignment you are avoiding right now just grew slightly stronger.',
  'You are one spontaneous "let us go grab food" away from a core memory.',
  'Plot twist incoming before Friday night. Do not mute the group chat.',
  'Your phone battery is about to survive longer than your attention span.',
  'An absurdly funny moment awaits you within the next 24 hours. Keep your eyes open.',
  'Your next risky guess on a multiple-choice question will magically hit.',
  'Somebody is waiting for you to send the first text tonight.',
  'Tomorrow’s lunch decision will determine the entire mood of your week.',
  'Drink water right now. Yes, the oracle literally saw you forgetting.',
];

export function ChaosFortuneCard({ salt = 0, onReward, onPostPrompt, onNextCard }: ChaosCardCommonProps) {
  const [fortune, setFortune] = useState<string | null>(null);
  const [spinning, setSpinning] = useState(false);
  const revealTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (revealTimerRef.current !== null) window.clearTimeout(revealTimerRef.current);
    };
  }, []);

  const reveal = () => {
    if (spinning) return;
    setSpinning(true);
    playFlipSfx('pop');
    hapticTap('medium');
    if (revealTimerRef.current !== null) window.clearTimeout(revealTimerRef.current);
    revealTimerRef.current = window.setTimeout(() => {
      revealTimerRef.current = null;
      const f = FORTUNES[Math.abs(salt) % FORTUNES.length];
      setFortune(f);
      setSpinning(false);
      playFlipSfx('win');
      onReward('Fortune Unlocked!', 20);
    }, 450);
  };

  return (
    <div
      className="my-auto flex flex-col items-center text-center gap-5 w-full"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="space-y-1">
        <p className="text-xs font-semibold text-amber-300 inline-flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5" />
          Mystery Card · Campus Oracle
        </p>
        <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
          Tap to crack your campus fortune
        </h2>
      </div>

      {!fortune ? (
        <motion.button
          type="button"
          onClick={reveal}
          whileTap={{ scale: 0.92 }}
          animate={spinning ? { rotate: [0, -8, 8, -8, 0] } : undefined}
          className="w-40 h-40 rounded-full bg-white/15 border border-white/25 text-7xl flex items-center justify-center shadow-2xl cursor-pointer"
        >
          🥠
        </motion.button>
      ) : (
        <div className="space-y-4 max-w-sm">
          <p className="font-display text-2xl font-bold text-white leading-snug">
            &ldquo;{fortune}&rdquo;
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            {onPostPrompt && (
              <button
                type="button"
                onClick={() => onPostPrompt(`My Campus Flip fortune just called me out:\n"${fortune}"`)}
                className="min-h-[42px] px-4 rounded-full bg-[#FF5C35] text-white text-xs font-extrabold cursor-pointer"
              >
                Post This
              </button>
            )}
            <button
              type="button"
              onClick={onNextCard}
              className="min-h-[42px] px-5 rounded-full bg-white text-[#0F172A] text-xs font-extrabold cursor-pointer"
            >
              Next Card
            </button>
          </div>
        </div>
      )}

      {!fortune && (
        <p className="text-xs text-white/60 inline-flex items-center gap-1">
          <AlertTriangle className="w-3.5 h-3.5" />
          May be alarmingly accurate
        </p>
      )}
    </div>
  );
}
