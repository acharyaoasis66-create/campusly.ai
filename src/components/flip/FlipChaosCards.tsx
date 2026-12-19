import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BatteryWarning,
  Bomb,
  Brain,
  Crosshair,
  DoorClosed,
  RotateCcw,
  Share2,
  Sparkles,
  Timer,
  Zap,
} from 'lucide-react';
import { motion } from 'motion/react';
import atticFaceImg from '../../assets/images/attic_face_scare_1797686325077.jpg';
import cctvWindowImg from '../../assets/images/cctv_window_scare_1797686326916.jpg';
import darkWoodsImg from '../../assets/images/dark_woods_eyes_scare_1797684743620.jpg';
import elevatorGlitchImg from '../../assets/images/elevator_glitch_scare_1797686328637.jpg';
import ghostHallwayImg from '../../assets/images/ghost_hallway_scare_1797684744878.jpg';
import hauntedDoorImg from '../../assets/images/haunted_door_scare_1797684744074.jpg';
import shadowMirrorImg from '../../assets/images/shadow_mirror_scare_1797684746080.jpg';
import stairwellCrawlImg from '../../assets/images/stairwell_crawl_scare_1797686328104.jpg';
import {
  playFlipSfx,
  playHorrorBuildup,
  playHorrorScare,
  stopHorrorAudio,
  type HorrorBuildupProfile,
  type HorrorScareProfile,
} from '../../lib/flipAudio';
import { hapticTap } from '../../lib/haptics';

export const HORROR_REEL_ASSETS = [
  ghostHallwayImg,
  hauntedDoorImg,
  shadowMirrorImg,
  darkWoodsImg,
  atticFaceImg,
  stairwellCrawlImg,
  cctvWindowImg,
  elevatorGlitchImg,
];

export type HorrorScareVariant =
  | 'hallway'
  | 'door'
  | 'mirror'
  | 'woods'
  | 'attic'
  | 'stairwell'
  | 'window'
  | 'elevator';

export interface ChaosCardCommonProps {
  isActive: boolean;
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
            className="min-h-[54px] px-8 rounded-full bg-white text-[#0F172A] text-sm font-extrabold shadow-xl active:scale-95 transition-transform cursor-pointer"
          >
            Start Clock
          </button>
        )}
        {phase === 'running' && (
          <button
            type="button"
            onClick={stop}
            className="min-h-[64px] px-12 rounded-full bg-[#FF5C35] text-white text-base font-black shadow-2xl shadow-[#FF5C35]/40 active:scale-90 transition-transform cursor-pointer"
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

      <motion.button
        type="button"
        whileTap={{ scale: 0.94 }}
        onClick={tapPad}
        className={`w-full max-w-[300px] h-[180px] rounded-[28px] font-display text-3xl font-black shadow-2xl transition-colors cursor-pointer flex flex-col items-center justify-center gap-2 ${padBg}`}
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
          <div className="grid grid-cols-2 gap-2.5 w-full max-w-[300px]">
            {COLOR_OPTIONS.map((c) => (
              <button
                key={c.name}
                type="button"
                onClick={() => pick(c.name)}
                className="min-h-[50px] rounded-2xl bg-white/15 hover:bg-white/25 border border-white/20 text-sm font-extrabold text-white active:scale-95 transition-transform cursor-pointer"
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
export function TapFrenzyCard({ onReward, onNextCard }: ChaosCardCommonProps) {
  const [phase, setPhase] = useState<'idle' | 'playing' | 'done'>('idle');
  const [hits, setHits] = useState(0);
  const [timeLeft, setTimeLeft] = useState(6);
  const [pos, setPos] = useState({ x: 50, y: 50 });
  const [targetEmoji, setTargetEmoji] = useState('🪳');
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
    };
  }, []);

  const jump = () => {
    const emojis = ['🪳', '🐸', '🍕', '👻', '⚡', '🎯'];
    setTargetEmoji(emojis[Math.floor(Math.random() * emojis.length)]);
    setPos({
      x: 16 + Math.random() * 68,
      y: 18 + Math.random() * 64,
    });
  };

  const start = () => {
    setHits(0);
    setTimeLeft(6);
    setPhase('playing');
    jump();
    playFlipSfx('pop');
    const started = Date.now();
    timerRef.current = window.setInterval(() => {
      const left = Math.max(0, 6 - (Date.now() - started) / 1000);
      setTimeLeft(left);
      if (left <= 0) {
        if (timerRef.current !== null) window.clearInterval(timerRef.current);
        setPhase('done');
        playFlipSfx('win');
      }
    }, 80);
  };

  const hitTarget = () => {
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

      <div className="relative w-full max-w-[330px] h-[240px] rounded-[28px] bg-black/30 border border-white/15 overflow-hidden">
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
              onClick={hitTarget}
              animate={{ left: `${pos.x}%`, top: `${pos.y}%` }}
              transition={{ type: 'spring', stiffness: 650, damping: 28 }}
              className="absolute -translate-x-1/2 -translate-y-1/2 w-14 h-14 rounded-full bg-white/15 border border-white/30 text-3xl flex items-center justify-center active:scale-75 cursor-pointer"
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
          <button
            type="button"
            onClick={onNextCard}
            className="min-h-[46px] px-6 rounded-full bg-white text-[#0F172A] text-sm font-extrabold cursor-pointer"
          >
            Escape to Next Card
          </button>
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

          <div className="w-full max-w-[310px] space-y-2.5">
            {puzzle.wires.map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => cutWire(w.id)}
                className="w-full min-h-[50px] px-4 rounded-2xl bg-black/35 border border-white/15 flex items-center gap-3 hover:bg-white/10 active:scale-95 transition-all cursor-pointer"
              >
                <span className={`flex-1 h-2.5 rounded-full ${w.cls} shadow-md`} />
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
// 6. HORROR REEL JUMPSCARE — Found-footage buildup -> full-screen real ghost!
// ============================================================================
type ScarePacingMode = 'heartbeat' | 'false_calm' | 'glitch_burst' | 'zoom_lunge';
type ScareFlashStyle = 'negative' | 'crimson' | 'lightning' | 'crt';

interface HorrorScenarioConfig {
  img: string;
  cam: string;
  hook: string;
  timestamp: string;
  afterLine: string;
  buildup: HorrorBuildupProfile;
  scream: HorrorScareProfile;
  pacing: ScarePacingMode;
  flash: ScareFlashStyle;
  afterTitle: string;
  scareText: string;
}

const HORROR_SCENARIOS: Record<HorrorScareVariant, HorrorScenarioConfig> = {
  hallway: {
    img: ghostHallwayImg,
    cam: 'CAM 04 · HOSTEL CORRIDOR B',
    hook: 'Look at the far end of the hallway before the light cuts out...',
    timestamp: '03:14:22 AM',
    afterLine: 'Nobody was supposed to be in Wing B at 3 AM.',
    buildup: 'heartbeat',
    scream: 'banshee',
    pacing: 'heartbeat',
    flash: 'negative',
    afterTitle: 'Did your soul just leave?',
    scareText: 'DON’T BLINK',
  },
  door: {
    img: hauntedDoorImg,
    cam: 'CAM 09 · ROOM 404 DOOR',
    hook: 'The door clicked open by itself. Watch the narrow gap...',
    timestamp: '02:47:09 AM',
    afterLine: 'Do not answer if someone knocks twice tonight.',
    buildup: 'drone',
    scream: 'demon',
    pacing: 'zoom_lunge',
    flash: 'crimson',
    afterTitle: 'Check your door lock.',
    scareText: 'IT’S OPEN',
  },
  mirror: {
    img: shadowMirrorImg,
    cam: 'RAW CLIP · WASHROOM MIRROR',
    hook: 'Wait for the steam on the glass to clear...',
    timestamp: '04:01:55 AM',
    afterLine: 'Your reflection shouldn’t move before you do.',
    buildup: 'static',
    scream: 'static_scream',
    pacing: 'glitch_burst',
    flash: 'crt',
    afterTitle: 'Never look at 4 AM.',
    scareText: 'BEHIND YOU',
  },
  woods: {
    img: darkWoodsImg,
    cam: 'FLASHLIGHT · LIBRARY SHORTCUT',
    hook: 'Someone heard footsteps in the trees. Wait for the beam...',
    timestamp: '01:58:41 AM',
    afterLine: 'Always take the long lit path back to the dorm.',
    buildup: 'waterphone',
    scream: 'corridor_wail',
    pacing: 'false_calm',
    flash: 'lightning',
    afterTitle: 'Okay that one was evil.',
    scareText: 'RUN',
  },
  attic: {
    img: atticFaceImg,
    cam: 'PHONE FLASH · TOP FLOOR ATTIC',
    hook: 'Heard scratching straight above the ceiling fan. Turn brightness up...',
    timestamp: '03:33:07 AM',
    afterLine: 'The trapdoor had a padlock on the OUTSIDE last week.',
    buildup: 'waterphone',
    scream: 'violin_shriek',
    pacing: 'false_calm',
    flash: 'negative',
    afterTitle: 'Never look straight up.',
    scareText: 'IT SEES YOU',
  },
  stairwell: {
    img: stairwellCrawlImg,
    cam: 'CCTV 12 · NORTH STAIRWELL',
    hook: 'Motion alert triggered on Floor 3. Nobody logged into the building...',
    timestamp: '02:19:48 AM',
    afterLine: 'Take the elevator. Wait... maybe don’t take the elevator either.',
    buildup: 'heartbeat',
    scream: 'demon',
    pacing: 'glitch_burst',
    flash: 'crimson',
    afterTitle: 'That came straight at us.',
    scareText: 'IT’S CLIMBING',
  },
  window: {
    img: cctvWindowImg,
    cam: 'DORM CAM · 4TH FLOOR WINDOW',
    hook: 'Loud storm outside. Wait for the next lightning flash...',
    timestamp: '01:42:16 AM',
    afterLine: 'There is no balcony outside the 4th floor window.',
    buildup: 'drone',
    scream: 'banshee',
    pacing: 'zoom_lunge',
    flash: 'lightning',
    afterTitle: 'Close the curtains tonight.',
    scareText: 'LET ME IN',
  },
  elevator: {
    img: elevatorGlitchImg,
    cam: 'ELEVATOR B · JAMMED DOORS',
    hook: 'Elevator stopped between floors 6 and 7. Keep watching the crack...',
    timestamp: '03:51:04 AM',
    afterLine: 'Pressing Door Close does nothing once it notices the camera.',
    buildup: 'static',
    scream: 'corridor_wail',
    pacing: 'heartbeat',
    flash: 'crt',
    afterTitle: 'Taking the stairs forever.',
    scareText: 'FLOOR 0',
  },
};

const AFTER_REPLAY_PUNCHLINES = [
  'Bet you turned your volume down after that.',
  'Be honest — did you throw your phone?',
  'Send this to your bravest friend with sound ON.',
  'Okay swipe fast before the next one hits.',
];

export function HorrorReelScareCard({
  variant,
  isActive,
  salt = 0,
  onReward,
  onSharePrank,
  onNextCard,
}: ChaosCardCommonProps & { variant: HorrorScareVariant }) {
  const scene = HORROR_SCENARIOS[variant];
  const [stage, setStage] = useState<'reel' | 'blackout' | 'scare' | 'after'>('reel');
  const [flicker, setFlicker] = useState(false);
  const [flashBurst, setFlashBurst] = useState(false);
  const [runNonce, setRunNonce] = useState(0);
  const rewardGivenRef = useRef(false);

  const reducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const afterJoke = useMemo(
    () => AFTER_REPLAY_PUNCHLINES[(Math.abs(salt) + runNonce) % AFTER_REPLAY_PUNCHLINES.length],
    [salt, runNonce],
  );

  useEffect(() => {
    if (!isActive) {
      stopHorrorAudio();
      return undefined;
    }
    if (stage !== 'reel') return undefined;

    // First play uses the curated scenario sound; replays randomize so it stays unpredictable
    playHorrorBuildup(runNonce === 0 ? scene.buildup : undefined);

    const delay =
      scene.pacing === 'false_calm'
        ? 1750 + Math.floor(Math.random() * 750)
        : scene.pacing === 'glitch_burst'
          ? 1200 + Math.floor(Math.random() * 650)
          : 1350 + Math.floor(Math.random() * 800);

    const timers: number[] = [];

    if (scene.pacing === 'glitch_burst') {
      [delay - 560, delay - 420, delay - 260, delay - 140].forEach((at, i) => {
        if (at > 180) {
          timers.push(window.setTimeout(() => setFlicker(i % 2 === 0), at));
        }
      });
    } else if (scene.pacing === 'heartbeat') {
      [delay - 720, delay - 480, delay - 280, delay - 120].forEach((at, i) => {
        if (at > 120) {
          timers.push(window.setTimeout(() => setFlicker(i % 2 === 0), at));
        }
      });
    } else {
      timers.push(window.setTimeout(() => setFlicker(true), Math.max(250, delay - 420)));
    }

    const triggerScare = () => {
      setFlicker(false);
      setStage('scare');
      setFlashBurst(true);
      playHorrorScare(runNonce === 0 ? scene.scream : undefined);
      hapticTap('success');
      timers.push(window.setTimeout(() => setFlashBurst(false), 160));
      if (!rewardGivenRef.current) {
        rewardGivenRef.current = true;
        onReward('Survived the Reel!', 35);
      }
    };

    if (scene.pacing === 'false_calm') {
      // Drop to dead black briefly to lower their guard before slamming the scream!
      timers.push(
        window.setTimeout(() => {
          stopHorrorAudio();
          setStage('blackout');
        }, Math.max(400, delay - 240)),
      );
      timers.push(window.setTimeout(triggerScare, delay));
    } else {
      timers.push(window.setTimeout(triggerScare, delay));
    }

    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      stopHorrorAudio();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive, stage, runNonce]);

  useEffect(() => {
    if (stage !== 'scare') return undefined;
    const t = window.setTimeout(() => setStage('after'), 1500);
    return () => window.clearTimeout(t);
  }, [stage]);

  const replay = () => {
    setFlicker(false);
    setFlashBurst(false);
    setRunNonce((n) => n + 1);
    setStage('reel');
  };

  const flashOverlayClass =
    scene.flash === 'crimson'
      ? 'bg-rose-600/80'
      : scene.flash === 'lightning'
        ? 'bg-sky-100/90'
        : scene.flash === 'crt'
          ? 'bg-emerald-200/75'
          : 'bg-white/95';

  return (
    <div
      className="absolute inset-0 z-10 overflow-hidden bg-black"
      onClick={(e) => {
        e.stopPropagation();
        if (stage === 'reel' || stage === 'blackout') {
          setFlicker(false);
          setStage('scare');
          setFlashBurst(true);
          window.setTimeout(() => setFlashBurst(false), 160);
          playHorrorScare();
          hapticTap('success');
        }
      }}
    >
      <motion.img
        src={scene.img}
        alt={scene.cam}
        initial={false}
        animate={
          stage === 'blackout'
            ? { scale: 1.02, opacity: 0 }
            : stage === 'scare'
              ? reducedMotion
                ? { scale: 1.08, opacity: 1 }
                : {
                    scale: [1.05, 1.38, 1.18, 1.44, 1.2],
                    x: [0, -22, 22, -14, 14, -8, 0],
                    y: [0, 10, -10, 7, -6, 0],
                    rotate: [0, -1.8, 1.8, -1.2, 0],
                    opacity: 1,
                  }
              : stage === 'reel'
                ? scene.pacing === 'zoom_lunge'
                  ? { scale: flicker ? 1.22 : 1.04, opacity: flicker ? 0.45 : 0.2 }
                  : { scale: flicker ? 1.14 : 1.02, opacity: flicker ? 0.48 : 0.22 }
                : { scale: 1.04, opacity: 0.46 }
        }
        transition={
          stage === 'scare'
            ? { duration: 0.42, ease: [0.16, 1, 0.3, 1] }
            : stage === 'blackout'
              ? { duration: 0.06 }
              : { duration: 1.15, ease: 'easeOut' }
        }
        className={`w-full h-full object-cover select-none ${
          stage === 'scare'
            ? flashBurst && scene.flash === 'negative'
              ? 'invert contrast-200 brightness-125'
              : 'contrast-135 brightness-110 saturate-125'
            : stage === 'reel'
              ? 'brightness-50 contrast-125 grayscale-[35%]'
              : 'contrast-125 brightness-75'
        }`}
      />

      {/* Visceral impact flash overlay */}
      {flashBurst && (
        <div
          aria-hidden="true"
          className={`absolute inset-0 z-30 pointer-events-none ${flashOverlayClass}`}
        />
      )}

      {/* Subtle heartbeat crimson vignette pulse during tension buildup */}
      {stage === 'reel' && scene.pacing === 'heartbeat' && flicker && (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_38%,rgba(190,18,60,0.42)_100%)] pointer-events-none"
        />
      )}

      <div
        aria-hidden="true"
        className="absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_28%,rgba(0,0,0,0.9)_100%)] pointer-events-none"
      />

      <div className="absolute top-16 left-4 right-4 flex items-center justify-between font-mono text-[10px] tracking-widest text-white/75 pointer-events-none">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
          {scene.cam}
        </span>
        <span>{scene.timestamp}</span>
      </div>

      {stage === 'scare' && (
        <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 text-center pointer-events-none z-20">
          <p className="font-mono text-4xl sm:text-5xl font-black text-rose-500 tracking-[0.18em] drop-shadow-[0_0_28px_rgba(244,63,94,0.95)]">
            {scene.scareText}
          </p>
        </div>
      )}

      {stage === 'reel' && (
        <div className="absolute inset-x-6 bottom-28 text-center space-y-3 pointer-events-none">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-rose-400">
            Found Footage · Sound On
          </p>
          <p className="font-display text-xl sm:text-2xl font-bold text-white leading-snug drop-shadow-lg">
            {scene.hook}
          </p>
          <p className="text-[11px] text-white/55">
            {scene.pacing === 'false_calm'
              ? 'Nothing is moving... wait for it.'
              : scene.pacing === 'heartbeat'
                ? 'Listen closely...'
                : 'Watch the shadows...'}
          </p>
        </div>
      )}

      {stage === 'after' && (
        <div className="absolute inset-x-6 bottom-24 text-center space-y-4">
          <div className="space-y-1">
            <p className="font-display text-3xl sm:text-4xl font-black text-white drop-shadow-xl">
              {scene.afterTitle}
            </p>
            <p className="text-xs sm:text-sm text-white/85 max-w-xs mx-auto">
              {scene.afterLine}
            </p>
            <p className="text-[11px] text-rose-300/85 font-semibold pt-0.5">
              {afterJoke}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={replay}
              className="min-h-[44px] px-4 rounded-full bg-white/18 border border-white/25 backdrop-blur-md text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              New Scream
            </button>
            {onSharePrank && (
              <button
                type="button"
                onClick={() =>
                  onSharePrank(
                    `Open Campusly Flip with volume MAX and wait for the ${scene.cam.toLowerCase()} clip...`,
                  )
                }
                className="min-h-[44px] px-4 rounded-full bg-[#FF5C35] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                Prank a Friend
              </button>
            )}
            <button
              type="button"
              onClick={onNextCard}
              className="min-h-[44px] px-5 rounded-full bg-white text-[#0F172A] text-xs font-extrabold cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 6B. QUICK TRIVIA / BRAIN SHOCK — Fresh rotating facts & myth-busters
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
// 7. FAKE BATTERY GLITCH — "1% BATTERY!" -> Real full-screen jumpscare!
// ============================================================================
export function FakeGlitchCard({
  isActive,
  salt = 0,
  onReward,
  onSharePrank,
  onNextCard,
}: ChaosCardCommonProps) {
  const [stage, setStage] = useState<'bait' | 'scare' | 'after'>('bait');
  const [flashBurst, setFlashBurst] = useState(false);
  const [scareNonce, setScareNonce] = useState(0);
  const rewardGivenRef = useRef(false);
  const scareImg = useMemo(
    () => HORROR_REEL_ASSETS[Math.abs(salt + 1 + scareNonce * 3) % HORROR_REEL_ASSETS.length],
    [salt, scareNonce],
  );
  const reducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    if (isActive && stage === 'bait') {
      playFlipSfx('glitch');
    }
    return () => {
      if (!isActive) stopHorrorAudio();
    };
  }, [isActive, stage]);

  useEffect(() => {
    if (stage !== 'scare') return undefined;
    const f = window.setTimeout(() => setFlashBurst(false), 160);
    const t = window.setTimeout(() => setStage('after'), 1480);
    return () => {
      window.clearTimeout(f);
      window.clearTimeout(t);
    };
  }, [stage]);

  const tapToFix = () => {
    if (stage !== 'bait') return;
    setFlashBurst(true);
    setStage('scare');
    playHorrorScare();
    hapticTap('success');
    if (!rewardGivenRef.current) {
      rewardGivenRef.current = true;
      onReward('Survived the 1% Scare!', 35);
    }
  };

  if (stage === 'scare' || stage === 'after') {
    return (
      <div
        className="absolute inset-0 z-20 overflow-hidden bg-black"
        onClick={(e) => e.stopPropagation()}
      >
        <motion.img
          src={scareImg}
          alt="Battery glitch jumpscare"
          initial={false}
          animate={
            stage === 'scare'
              ? reducedMotion
                ? { scale: 1.08, opacity: 1 }
                : {
                    scale: [1.05, 1.38, 1.18, 1.44, 1.2],
                    x: [0, -22, 22, -14, 14, -8, 0],
                    y: [0, 10, -10, 7, -6, 0],
                    rotate: [0, -1.8, 1.8, -1.2, 0],
                    opacity: 1,
                  }
              : { scale: 1.04, opacity: 0.48 }
          }
          transition={
            stage === 'scare'
              ? { duration: 0.42, ease: [0.16, 1, 0.3, 1] }
              : { duration: 0.8, ease: 'easeOut' }
          }
          className={`w-full h-full object-cover select-none ${
            stage === 'scare'
              ? flashBurst
                ? 'invert contrast-200 brightness-125'
                : 'contrast-135 brightness-110 saturate-125'
              : 'contrast-110 brightness-75'
          }`}
        />

        {flashBurst && (
          <div aria-hidden="true" className="absolute inset-0 z-30 bg-rose-600/75 pointer-events-none" />
        )}

        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_25%,rgba(0,0,0,0.88)_100%)] pointer-events-none"
        />

        {stage === 'scare' && (
          <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 text-center pointer-events-none">
            <p className="font-mono text-4xl sm:text-5xl font-black text-rose-500 tracking-widest drop-shadow-[0_0_24px_rgba(244,63,94,0.9)]">
              0% CRITICAL
            </p>
          </div>
        )}

        {stage === 'after' && (
          <div className="absolute inset-x-6 bottom-24 text-center space-y-4">
            <div className="space-y-1">
              <p className="font-display text-3xl sm:text-4xl font-black text-white drop-shadow-xl">
                Gotcha! Battery&apos;s fine.
              </p>
              <p className="text-xs sm:text-sm text-white/85 max-w-xs mx-auto">
                Be honest — did you jump when you tapped Emergency Save?
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setScareNonce((n) => n + 1);
                  setFlashBurst(false);
                  setStage('bait');
                }}
                className="min-h-[44px] px-4 rounded-full bg-white/18 border border-white/25 backdrop-blur-md text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Replay
              </button>
              {onSharePrank && (
                <button
                  type="button"
                  onClick={() =>
                    onSharePrank('Open Campusly Flip — if you see 1% battery, tap Emergency Save fast')
                  }
                  className="min-h-[44px] px-4 rounded-full bg-[#FF5C35] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  Prank a Friend
                </button>
              )}
              <button
                type="button"
                onClick={onNextCard}
                className="min-h-[44px] px-5 rounded-full bg-white text-[#0F172A] text-xs font-extrabold cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className="my-auto flex flex-col items-center text-center gap-5 w-full"
      onClick={(e) => e.stopPropagation()}
    >
      <motion.button
        type="button"
        onClick={tapToFix}
        animate={{ x: [0, -3, 3, -2, 0] }}
        transition={{ repeat: Infinity, duration: 1.6, repeatDelay: 0.8 }}
        className="w-full max-w-[320px] rounded-[28px] bg-black/80 border border-rose-500/60 p-6 space-y-4 cursor-pointer shadow-2xl"
      >
        <BatteryWarning className="w-12 h-12 text-rose-500 mx-auto" />
        <div className="space-y-1">
          <p className="font-mono text-2xl font-black text-rose-400">BATTERY 1%</p>
          <p className="text-xs text-white/75">
            Device shutting down in 3 seconds. Tap to emergency save your streak!
          </p>
        </div>
        <span className="inline-flex min-h-[42px] px-5 rounded-xl bg-rose-600 text-white text-xs font-bold items-center">
          Emergency Save
        </span>
      </motion.button>
    </div>
  );
}

// ============================================================================
// 8. 3 MYSTERY DOORS — Jackpot / Jumpscare / Chaos Dare
// ============================================================================
const DARES = [
  'Drop your weirdest harmless campus confession on the feed right now.',
  'Text the 3rd person in your chat: "We need to talk about the chairs."',
  'Tell everyone on Campusly what food keeps you alive during exams.',
  'Rate the campus Wi-Fi today using only three emojis.',
  'Post an unpopular opinion that 70% of students will instantly fight you on.',
  'Compliment a random classmate today without explaining why.',
  'Change your status or drop the last song stuck in your head.',
  'Ask the feed to settle your biggest trivial debate right now.',
  'Describe your current sleep schedule in one brutally honest sentence.',
  'Share the funniest thing a professor said this semester.',
];

export function MysteryDoorsCard({
  salt = 0,
  onReward,
  onSharePrank,
  onPostPrompt,
  onNextCard,
}: ChaosCardCommonProps) {
  const outcomes = useMemo(() => {
    const arr = ['jackpot', 'scare', 'dare'] as const;
    return [...arr].sort(() => Math.random() - 0.5);
  }, []);
  const [pickedIdx, setPickedIdx] = useState<number | null>(null);
  const [scareStage, setScareStage] = useState<'none' | 'scare' | 'after'>('none');
  const [flashBurst, setFlashBurst] = useState(false);
  const [scareNonce, setScareNonce] = useState(0);
  const dare = useMemo(() => DARES[Math.abs(salt) % DARES.length], [salt]);
  const scareImg = useMemo(
    () => HORROR_REEL_ASSETS[Math.abs(salt + 2 + scareNonce * 3) % HORROR_REEL_ASSETS.length],
    [salt, scareNonce],
  );
  const reducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    if (scareStage !== 'scare') return undefined;
    const f = window.setTimeout(() => setFlashBurst(false), 160);
    const t = window.setTimeout(() => setScareStage('after'), 1480);
    return () => {
      window.clearTimeout(f);
      window.clearTimeout(t);
    };
  }, [scareStage]);

  const choose = (idx: number) => {
    if (pickedIdx !== null) return;
    setPickedIdx(idx);
    const kind = outcomes[idx];
    if (kind === 'jackpot') {
      playFlipSfx('win');
      hapticTap('success');
      onReward('DOOR JACKPOT!', 65);
    } else if (kind === 'scare') {
      setFlashBurst(true);
      setScareStage('scare');
      playHorrorScare();
      hapticTap('success');
      onReward('Cursed Door!', 35);
    } else {
      playFlipSfx('pop');
      hapticTap('medium');
      onReward('Dare Accepted!', 25);
    }
  };

  const resetDoors = () => {
    setPickedIdx(null);
    setFlashBurst(false);
    setScareNonce((n) => n + 1);
    setScareStage('none');
  };

  const result = pickedIdx !== null ? outcomes[pickedIdx] : null;

  if (result === 'scare' && (scareStage === 'scare' || scareStage === 'after')) {
    return (
      <div
        className="absolute inset-0 z-20 overflow-hidden bg-black"
        onClick={(e) => e.stopPropagation()}
      >
        <motion.img
          src={scareImg}
          alt="Cursed door jumpscare"
          initial={false}
          animate={
            scareStage === 'scare'
              ? reducedMotion
                ? { scale: 1.08, opacity: 1 }
                : {
                    scale: [1.05, 1.38, 1.18, 1.44, 1.2],
                    x: [0, -22, 22, -14, 14, -8, 0],
                    y: [0, 10, -10, 7, -6, 0],
                    rotate: [0, -1.8, 1.8, -1.2, 0],
                    opacity: 1,
                  }
              : { scale: 1.04, opacity: 0.48 }
          }
          transition={
            scareStage === 'scare'
              ? { duration: 0.42, ease: [0.16, 1, 0.3, 1] }
              : { duration: 0.8, ease: 'easeOut' }
          }
          className={`w-full h-full object-cover select-none ${
            scareStage === 'scare'
              ? flashBurst
                ? 'invert contrast-200 brightness-125'
                : 'contrast-135 brightness-110 saturate-125'
              : 'contrast-110 brightness-75'
          }`}
        />

        {flashBurst && (
          <div aria-hidden="true" className="absolute inset-0 z-30 bg-white/90 pointer-events-none" />
        )}

        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_25%,rgba(0,0,0,0.88)_100%)] pointer-events-none"
        />

        {scareStage === 'scare' && (
          <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 text-center pointer-events-none">
            <p className="font-mono text-4xl sm:text-5xl font-black text-rose-500 tracking-widest drop-shadow-[0_0_24px_rgba(244,63,94,0.9)]">
              WRONG DOOR
            </p>
          </div>
        )}

        {scareStage === 'after' && (
          <div className="absolute inset-x-6 bottom-24 text-center space-y-4">
            <div className="space-y-1">
              <p className="font-display text-3xl sm:text-4xl font-black text-white drop-shadow-xl">
                Wrong door!
              </p>
              <p className="text-xs sm:text-sm text-white/85 max-w-xs mx-auto">
                You picked the haunted one. Dare your friends to pick Door {(pickedIdx ?? 0) + 1}.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={resetDoors}
                className="min-h-[44px] px-4 rounded-full bg-white/18 border border-white/25 backdrop-blur-md text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Replay
              </button>
              {onSharePrank && (
                <button
                  type="button"
                  onClick={() =>
                    onSharePrank(
                      `Open Campusly Flip and pick Door ${(pickedIdx ?? 0) + 1} with your sound ON`,
                    )
                  }
                  className="min-h-[44px] px-4 rounded-full bg-[#FF5C35] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  Prank a Friend
                </button>
              )}
              <button
                type="button"
                onClick={onNextCard}
                className="min-h-[44px] px-5 rounded-full bg-white text-[#0F172A] text-xs font-extrabold cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className="my-auto flex flex-col items-center text-center gap-5 w-full"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="space-y-1">
        <p className="text-xs font-semibold text-violet-300 inline-flex items-center gap-1.5">
          <DoorClosed className="w-3.5 h-3.5" />
          Roulette · Pick One Door
        </p>
        <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
          +65 XP, a Jumpscare, or a Dare?
        </h2>
      </div>

      {result === null ? (
        <div className="grid grid-cols-3 gap-3 w-full max-w-[330px]">
          {[0, 1, 2].map((i) => (
            <motion.button
              key={i}
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={() => choose(i)}
              className="h-[150px] rounded-[24px] bg-white/12 hover:bg-white/20 border border-white/25 flex flex-col items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <span className="text-4xl">🚪</span>
              <span className="text-xs font-extrabold text-white">Door {i + 1}</span>
            </motion.button>
          ))}
        </div>
      ) : (
        <div className="space-y-3 max-w-xs">
          <div className="text-6xl">
            {result === 'jackpot' ? '🏆' : '🎭'}
          </div>
          <h3 className="font-display text-3xl font-black text-white">
            {result === 'jackpot' ? '+65 XP JACKPOT!' : 'CHAOS DARE'}
          </h3>
          <p className="text-sm text-white/85">
            {result === 'jackpot'
              ? 'Pure luck. Your Daily Loop XP just exploded.'
              : dare}
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-1">
            {result === 'dare' && onPostPrompt && (
              <button
                type="button"
                onClick={() => onPostPrompt(`Campus Flip Dare: ${dare}`)}
                className="min-h-[42px] px-4 rounded-full bg-[#FF5C35] text-white text-xs font-extrabold cursor-pointer"
              >
                Post It
              </button>
            )}
            <button
              type="button"
              onClick={onNextCard}
              className="min-h-[42px] px-5 rounded-full bg-white text-[#0F172A] text-xs font-extrabold cursor-pointer"
            >
              Next Surprise
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 9. CHAOS FORTUNE — Brutally hilarious random campus prediction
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

  const reveal = () => {
    if (spinning) return;
    setSpinning(true);
    playFlipSfx('pop');
    hapticTap('medium');
    window.setTimeout(() => {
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
