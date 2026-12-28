import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { playFlipSfx, playFlipTone } from '../../../lib/flipAudio';
import { hapticTap } from '../../../lib/haptics';
import { FlipGameShell, type ShellPhase } from '../FlipGameShell';
import { getFlipGameBest, saveFlipGameBest, type FlipGameDef } from '../flipGameCatalog';
import type { ChaosCardCommonProps } from '../FlipChaosCards';

interface EngineProps extends ChaosCardCommonProps {
  game: FlipGameDef;
}

export function FlipMemoryRhythmGames(props: EngineProps) {
  switch (props.game.variant) {
    case 'simon_pulse':
      return <SimonPulseGame {...props} />;
    case 'memory_4x4':
    case 'symbol_match':
      return <PairMatchGame {...props} />;
    case 'chimp_test':
      return <ChimpRecallGame {...props} />;
    case 'matrix_recall':
      return <MatrixRecallGame {...props} />;
    case 'beat_drop':
      return <BeatDropGame {...props} />;
    case 'piano_tiles':
      return <PianoTilesGame {...props} />;
    case 'shell_shuffle':
      return <CupShuffleGame {...props} />;
    case 'pitch_match':
      return <PitchMatchGame {...props} />;
    case 'reverse_digits':
      return <ReverseDigitsGame {...props} />;
    case 'chroma_oddity':
      return <ChromaOddityGame {...props} />;
    case 'flash_counter':
    default:
      return <FlashCounterGame {...props} />;
  }
}

// 1. SIMON PULSE
const SIMON_PADS = [
  { id: 0, color: '#EF4444', freq: 329.63, label: 'Red' },
  { id: 1, color: '#3B82F6', freq: 440.0, label: 'Blue' },
  { id: 2, color: '#22C55E', freq: 523.25, label: 'Green' },
  { id: 3, color: '#FACC15', freq: 659.25, label: 'Gold' },
];

function SimonPulseGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [seq, setSeq] = useState<number[]>([]);
  const [stepIdx, setStepIdx] = useState(0);
  const [showing, setShowing] = useState(false);
  const [litPad, setLitPad] = useState<number | null>(null);
  const timersRef = useRef<number[]>([]);

  const clearTimers = () => {
    timersRef.current.forEach((t) => window.clearTimeout(t));
    timersRef.current = [];
  };

  useEffect(() => () => clearTimers(), []);

  const playSequence = useCallback((arr: number[]) => {
    clearTimers();
    setShowing(true);
    setStepIdx(0);
    arr.forEach((padId, i) => {
      timersRef.current.push(
        window.setTimeout(() => {
          setLitPad(padId);
          playFlipTone(SIMON_PADS[padId].freq, 0.22);
        }, 380 + i * 520),
      );
      timersRef.current.push(
        window.setTimeout(() => {
          setLitPad(null);
        }, 380 + i * 520 + 280),
      );
    });
    timersRef.current.push(
      window.setTimeout(() => {
        setShowing(false);
      }, 380 + arr.length * 520),
    );
  }, []);

  const start = () => {
    clearTimers();
    const first = [Math.floor(Math.random() * 4)];
    setSeq(first);
    setScore(0);
    setPhase('playing');
    playSequence(first);
  };

  const tapPad = (padId: number) => {
    if (showing || phase !== 'playing') return;
    setLitPad(padId);
    playFlipTone(SIMON_PADS[padId].freq, 0.16);
    hapticTap('light');
    timersRef.current.push(window.setTimeout(() => setLitPad(null), 160));

    if (seq[stepIdx] === padId) {
      if (stepIdx + 1 >= seq.length) {
        const nextScore = seq.length * 20;
        setScore(nextScore);
        setBest(saveFlipGameBest(game.id, nextScore));
        const nextSeq = [...seq, Math.floor(Math.random() * 4)];
        setSeq(nextSeq);
        playSequence(nextSeq);
      } else {
        setStepIdx((i) => i + 1);
      }
    } else {
      playFlipSfx('fail');
      setPhase('over');
      if (score > 0) onReward(`Simon Streak ${seq.length - 1}`, Math.min(65, 10 + score / 4));
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={showing ? 'Watch sequence...' : `Your turn (${stepIdx}/${seq.length})`}
      isActive={isActive}
      onStart={start}
      onExit={() => {
        clearTimers();
        setPhase('idle');
      }}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div className="flex-1 flex flex-col items-center justify-center p-5 gap-4">
        <div className="grid grid-cols-2 gap-3 w-full max-w-[280px] aspect-square flip-3d-board p-3 rounded-3xl bg-black/45 border border-white/15">
          {SIMON_PADS.map((p) => {
            const active = litPad === p.id;
            return (
              <button
                key={p.id}
                type="button"
                aria-label={p.label}
                disabled={showing}
                onClick={() => tapPad(p.id)}
                className="rounded-3xl border-2 border-white/25 flip-3d-key cursor-pointer"
                style={{
                  backgroundColor: p.color,
                  opacity: active ? 1 : 0.45,
                  boxShadow: active ? `0 0 28px ${p.color}, 0 4px 0 rgba(0,0,0,0.6)` : undefined,
                }}
              />
            );
          })}
        </div>
      </div>
    </FlipGameShell>
  );
}

// 2 & 3. MEMORY PAIR FLIP (4x4 & 4x3 Symbols)
const PAIR_EMOJIS = ['🚀', '⚡', '🎧', '🍕', '🦊', '🏆', '💎', '🔥'];
const PAIR_SYMBOLS = ['◆', '★', '▲', '●', '✦', '⬢'];

function PairMatchGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const isSymbols = game.variant === 'symbol_match';
  const pool = isSymbols ? PAIR_SYMBOLS : PAIR_EMOJIS;
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [cards, setCards] = useState<string[]>([]);
  const [flipped, setFlipped] = useState<number[]>([]);
  const [matched, setMatched] = useState<Set<number>>(new Set());
  const [moves, setMoves] = useState(0);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const flipTimerRef = useRef<number | null>(null);

  const clearFlipTimer = useCallback(() => {
    if (flipTimerRef.current !== null) {
      window.clearTimeout(flipTimerRef.current);
      flipTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearFlipTimer, [clearFlipTimer]);

  const start = () => {
    clearFlipTimer();
    const deck = [...pool, ...pool].sort(() => Math.random() - 0.5);
    setCards(deck);
    setFlipped([]);
    setMatched(new Set());
    setMoves(0);
    setScore(0);
    setPhase('playing');
    playFlipSfx('pop');
  };

  const flipCard = (idx: number) => {
    if (phase !== 'playing' || flipped.length >= 2 || flipped.includes(idx) || matched.has(idx)) return;
    playFlipSfx('card');
    hapticTap('light');
    const next = [...flipped, idx];
    setFlipped(next);
    if (next.length === 2) {
      const nm = moves + 1;
      setMoves(nm);
      const [a, b] = next;
      if (cards[a] === cards[b]) {
        const updated = new Set(matched);
        updated.add(a);
        updated.add(b);
        setMatched(updated);
        setFlipped([]);
        playFlipSfx('match');
        hapticTap('medium');
        const nextScore = updated.size * 15;
        setScore(nextScore);
        if (updated.size === cards.length) {
          const bonus = Math.max(20, 180 - nm * 6);
          const total = nextScore + bonus;
          setScore(total);
          setBest(saveFlipGameBest(game.id, total));
          setPhase('over');
          playFlipSfx('win');
          onReward(`${game.title} Cleared!`, 55);
        }
      } else {
        clearFlipTimer();
        flipTimerRef.current = window.setTimeout(() => {
          flipTimerRef.current = null;
          setFlipped([]);
        }, 520);
      }
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={`Moves: ${moves} · Pairs ${matched.size / 2}/${pool.length}`}
      isActive={isActive}
      onStart={start}
      onExit={() => {
        clearFlipTimer();
        setPhase('idle');
      }}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
      overTitle="All Pairs Matched!"
    >
      <div className="flex-1 flex items-center justify-center p-4">
        <div className="grid grid-cols-4 gap-2 w-full max-w-[320px] flip-3d-board p-2.5 rounded-2xl bg-black/45 border border-white/15">
          {cards.map((sym, i) => {
            const shown = flipped.includes(i) || matched.has(i);
            return (
              <button
                key={i}
                type="button"
                onClick={() => flipCard(i)}
                className={`aspect-square rounded-2xl border font-bold text-2xl flex items-center justify-center cursor-pointer flip-3d-key ${
                  matched.has(i)
                    ? 'bg-emerald-500/30 border-emerald-400 text-white'
                    : shown
                      ? 'bg-white text-[#0F172A] border-white flip-3d-key-light'
                      : 'bg-white/12 border-white/20 text-white/35'
                }`}
              >
                {shown ? sym : '?'}
              </button>
            );
          })}
        </div>
      </div>
    </FlipGameShell>
  );
}

// 4. CHIMP RECALL TEST
function ChimpRecallGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [level, setLevel] = useState(4);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [cells, setCells] = useState<Record<number, number>>({});
  const [hidden, setHidden] = useState(false);
  const [nextNum, setNextNum] = useState(1);

  const setupRound = (count: number) => {
    const indices = Array.from({ length: 16 }, (_, i) => i).sort(() => Math.random() - 0.5).slice(0, count);
    const map: Record<number, number> = {};
    indices.forEach((cellIdx, i) => {
      map[cellIdx] = i + 1;
    });
    setCells(map);
    setHidden(false);
    setNextNum(1);
  };

  const start = () => {
    setLevel(4);
    setScore(0);
    setupRound(4);
    setPhase('playing');
    playFlipSfx('pop');
  };

  const tapCell = (cellIdx: number) => {
    if (phase !== 'playing') return;
    const val = cells[cellIdx];
    if (!val) return;
    if (val === 1 && !hidden) {
      setHidden(true);
    }
    if (val === nextNum) {
      playFlipSfx('note', val);
      hapticTap('light');
      const copy = { ...cells };
      delete copy[cellIdx];
      setCells(copy);
      if (val >= level) {
        const ns = score + level * 25;
        setScore(ns);
        setBest(saveFlipGameBest(game.id, ns));
        const nl = Math.min(10, level + 1);
        setLevel(nl);
        playFlipSfx('levelup');
        setupRound(nl);
      } else {
        setNextNum(val + 1);
      }
    } else {
      playFlipSfx('fail');
      setPhase('over');
      if (score > 0) onReward(`Chimp Recall ${score}`, Math.min(60, 10 + Math.floor(score / 10)));
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={`Tap 1→${level} in order (${hidden ? 'Hidden!' : 'Tap 1 to hide'})`}
      isActive={isActive}
      onStart={start}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div className="flex-1 flex items-center justify-center p-4">
        <div className="grid grid-cols-4 gap-2 w-full max-w-[300px] flip-3d-board p-2.5 rounded-2xl bg-black/45 border border-white/15">
          {Array.from({ length: 16 }, (_, idx) => {
            const val = cells[idx];
            if (!val) {
              return <div key={idx} className="aspect-square rounded-2xl bg-white/[0.03]" />;
            }
            return (
              <button
                key={idx}
                type="button"
                onClick={() => tapCell(idx)}
                className={`aspect-square rounded-2xl font-mono text-xl font-black flex items-center justify-center cursor-pointer flip-3d-key ${
                  hidden
                    ? 'bg-white border-2 border-amber-300 text-transparent flip-3d-key-light'
                    : 'bg-white/15 border border-white/25 text-white'
                }`}
              >
                {val}
              </button>
            );
          })}
        </div>
      </div>
    </FlipGameShell>
  );
}

// 5. MATRIX MEMORY
function MatrixRecallGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [score, setScore] = useState(0);
  const [lvl, setLvl] = useState(1);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [targets, setTargets] = useState<Set<number>>(new Set());
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [revealing, setRevealing] = useState(true);
  const revealTimerRef = useRef<number | null>(null);

  const clearRevealTimer = useCallback(() => {
    if (revealTimerRef.current !== null) {
      window.clearTimeout(revealTimerRef.current);
      revealTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearRevealTimer, [clearRevealTimer]);

  const gridSize = lvl >= 4 ? 4 : 3;
  const loadLevel = (nextLvl: number) => {
    clearRevealTimer();
    const gs = nextLvl >= 4 ? 4 : 3;
    const total = gs * gs;
    const count = Math.min(total - 2, 2 + nextLvl);
    const chosen = new Set(
      Array.from({ length: total }, (_, i) => i)
        .sort(() => Math.random() - 0.5)
        .slice(0, count),
    );
    setTargets(chosen);
    setPicked(new Set());
    setRevealing(true);
    revealTimerRef.current = window.setTimeout(() => {
      revealTimerRef.current = null;
      setRevealing(false);
    }, 1250);
  };

  const start = () => {
    setLvl(1);
    setScore(0);
    setPhase('playing');
    loadLevel(1);
  };

  const tap = (i: number) => {
    if (phase !== 'playing' || revealing || picked.has(i)) return;
    if (targets.has(i)) {
      const next = new Set(picked);
      next.add(i);
      setPicked(next);
      playFlipSfx('note', next.size);
      hapticTap('light');
      if (next.size === targets.size) {
        const ns = score + targets.size * 20;
        setScore(ns);
        setBest(saveFlipGameBest(game.id, ns));
        const nl = lvl + 1;
        setLvl(nl);
        playFlipSfx('levelup');
        loadLevel(nl);
      }
    } else {
      playFlipSfx('fail');
      setPhase('over');
      if (score > 0) onReward(`Matrix Level ${lvl}`, Math.min(60, 15 + lvl * 8));
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={revealing ? 'Memorize glowing tiles!' : `Level ${lvl} · ${picked.size}/${targets.size}`}
      isActive={isActive}
      onStart={start}
      onExit={() => {
        clearRevealTimer();
        setPhase('idle');
      }}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div className="flex-1 flex items-center justify-center p-5">
        <div
          className="grid gap-2.5 w-full max-w-[290px] flip-3d-board p-2.5 rounded-2xl bg-black/45 border border-white/15"
          style={{ gridTemplateColumns: `repeat(${gridSize}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: gridSize * gridSize }, (_, i) => {
            const lit = (revealing && targets.has(i)) || picked.has(i);
            return (
              <button
                key={i}
                type="button"
                disabled={revealing}
                onClick={() => tap(i)}
                className={`aspect-square rounded-2xl border cursor-pointer flip-3d-key ${
                  lit
                    ? 'bg-emerald-400 border-emerald-200 shadow-[0_0_20px_rgba(52,211,153,0.55)]'
                    : 'bg-white/10 border-white/20'
                }`}
              />
            );
          })}
        </div>
      </div>
    </FlipGameShell>
  );
}

// 6. BEAT DROP 3-LANE RHYTHM
interface BeatNote {
  id: number;
  lane: number;
  y: number;
  hit: boolean;
}

function BeatDropGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [misses, setMisses] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [notes, setNotes] = useState<BeatNote[]>([]);
  const stateRef = useRef({ notes: [] as BeatNote[], nextId: 1, spawn: 0.4, score: 0, combo: 0, misses: 0 });

  const start = () => {
    stateRef.current = { notes: [], nextId: 1, spawn: 0.2, score: 0, combo: 0, misses: 0 };
    setNotes([]);
    setScore(0);
    setCombo(0);
    setMisses(0);
    setPhase('playing');
    playFlipSfx('pop');
  };

  useEffect(() => {
    if (phase !== 'playing' || !isActive) return undefined;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const s = stateRef.current;
      s.spawn -= dt;
      if (s.spawn <= 0) {
        s.notes.push({
          id: s.nextId++,
          lane: Math.floor(Math.random() * 3),
          y: 0,
          hit: false,
        });
        s.spawn = Math.max(0.32, 0.65 - s.score * 0.0005);
      }
      const speed = 56 + Math.min(45, s.score * 0.04);
      s.notes.forEach((n) => {
        n.y += speed * dt;
      });
      const dropped = s.notes.filter((n) => n.y > 96 && !n.hit).length;
      if (dropped > 0) {
        s.misses += dropped;
        s.combo = 0;
        setCombo(0);
        setMisses(s.misses);
        playFlipSfx('fail');
        if (s.misses >= 5) {
          setBest(saveFlipGameBest(game.id, s.score));
          setPhase('over');
          if (s.score > 0) onReward(`Beat Drop ${s.score}`, Math.min(65, 15 + Math.floor(s.score / 25)));
          return;
        }
      }
      s.notes = s.notes.filter((n) => !n.hit && n.y <= 96);
      setNotes([...s.notes]);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [phase, isActive, game.id, onReward]);

  const hitLane = (lane: number) => {
    if (phase !== 'playing') return;
    const s = stateRef.current;
    const cand = s.notes.find((n) => !n.hit && n.lane === lane && n.y >= 64 && n.y <= 94);
    if (cand) {
      cand.hit = true;
      s.combo += 1;
      const gain = 15 + Math.min(35, s.combo * 3);
      s.score += gain;
      setScore(s.score);
      setCombo(s.combo);
      playFlipSfx('note', lane + (s.combo % 5));
      hapticTap('light');
    } else {
      s.combo = 0;
      setCombo(0);
      playFlipSfx('tick');
    }
  };

  const laneColors = ['#FF5C35', '#38BDF8', '#A855F7'];

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={`Combo ${combo}× · Misses ${misses}/5`}
      isActive={isActive}
      onStart={start}
      onPause={() => setPhase('paused')}
      onResume={() => setPhase('playing')}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div className="flex-1 flex flex-col p-3 gap-2 flip-3d-perspective">
        <div className="relative flex-1 rounded-2xl bg-[#070B1A] border border-white/20 overflow-hidden flip-3d-board">
          <div className="absolute inset-y-0 left-1/3 w-px bg-white/12" />
          <div className="absolute inset-y-0 left-2/3 w-px bg-white/12" />
          <div className="absolute inset-x-0 bottom-[18%] h-10 bg-white/10 border-y border-white/30" />
          {notes.map((n) => (
            <div
              key={n.id}
              className="absolute w-[28%] h-7 -translate-x-1/2 rounded-full flip-3d-sphere border border-white/35"
              style={{
                left: `${16.66 + n.lane * 33.33}%`,
                top: `${n.y}%`,
                backgroundColor: laneColors[n.lane],
              }}
            />
          ))}
        </div>
        <div className="grid grid-cols-3 gap-2">
          {[0, 1, 2].map((l) => (
            <button
              key={l}
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                hitLane(l);
              }}
              onClick={(e) => {
                if (e.detail === 0) hitLane(l);
              }}
              className="min-h-[54px] rounded-2xl border border-white/25 font-black text-white text-sm flip-3d-key cursor-pointer touch-none"
              style={{ backgroundColor: `${laneColors[l]}55` }}
            >
              TAP
            </button>
          ))}
        </div>
      </div>
    </FlipGameShell>
  );
}

// 7. NEON PIANO TILES
function PianoTilesGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [rows, setRows] = useState<number[]>([]);
  const [score, setScore] = useState(0);
  const [timeLeft, setTimeLeft] = useState(20);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const scoreRef = useRef(0);
  const onRewardRef = useRef(onReward);
  onRewardRef.current = onReward;

  const start = () => {
    scoreRef.current = 0;
    setRows([0, 1, 2, 3].map(() => Math.floor(Math.random() * 4)));
    setScore(0);
    setTimeLeft(20);
    setPhase('playing');
    playFlipSfx('pop');
  };

  useEffect(() => {
    if (phase !== 'playing' || !isActive) return undefined;
    const id = window.setInterval(() => {
      setTimeLeft((t) => Math.max(0, t - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [phase, isActive]);

  useEffect(() => {
    if (phase !== 'playing' || timeLeft > 0) return;
    const finalScore = scoreRef.current;
    setPhase('over');
    setBest(saveFlipGameBest(game.id, finalScore));
    if (finalScore > 0) {
      onRewardRef.current(`Piano Tiles ${finalScore}`, Math.min(60, 10 + Math.floor(finalScore / 15)));
    }
  }, [phase, timeLeft, game.id]);

  const tapBottomRow = (col: number) => {
    if (phase !== 'playing') return;
    if (rows[3] === col) {
      const ns = scoreRef.current + 10;
      scoreRef.current = ns;
      setScore(ns);
      setBest(saveFlipGameBest(game.id, ns));
      playFlipSfx('note', ns / 10);
      hapticTap('light');
      setRows((prev) => [Math.floor(Math.random() * 4), ...prev.slice(0, 3)]);
    } else {
      playFlipSfx('fail');
      setBest(saveFlipGameBest(game.id, scoreRef.current));
      setPhase('over');
      if (scoreRef.current > 0) {
        onRewardRef.current(`Piano Tiles ${scoreRef.current}`, Math.min(60, 10 + Math.floor(scoreRef.current / 15)));
      }
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={`Tap bottom lit tile! · ${timeLeft}s`}
      isActive={isActive}
      onStart={start}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div className="flex-1 flex flex-col justify-center p-4">
        <div className="grid grid-rows-4 gap-2 w-full max-w-[300px] mx-auto h-[300px] flip-3d-board p-2.5 rounded-2xl bg-black/45 border border-white/15">
          {rows.map((targetCol, rIdx) => (
            <div key={rIdx} className="grid grid-cols-4 gap-2">
              {[0, 1, 2, 3].map((cIdx) => {
                const isLit = targetCol === cIdx;
                const isBottom = rIdx === 3;
                return (
                  <button
                    key={cIdx}
                    type="button"
                    onPointerDown={(e) => {
                      if (!isBottom) return;
                      e.preventDefault();
                      tapBottomRow(cIdx);
                    }}
                    onClick={(e) => {
                      if (isBottom && e.detail === 0) tapBottomRow(cIdx);
                    }}
                    className={`rounded-xl border transition-all touch-none ${
                      isLit
                        ? isBottom
                          ? 'bg-indigo-400 border-white flip-3d-key cursor-pointer'
                          : 'bg-indigo-500/60 border-indigo-300/45 flip-3d-key'
                        : isBottom
                          ? 'bg-white/6 border-white/15 cursor-pointer'
                          : 'bg-white/[0.03] border-white/10'
                    }`}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </FlipGameShell>
  );
}

// 8. SHELL SHUFFLE
function CupShuffleGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [cupOrder, setCupOrder] = useState([0, 1, 2]); // cupId at slot i
  const [ballCupId] = useState(1);
  const [revealBall, setRevealBall] = useState(true);
  const [shuffling, setShuffling] = useState(false);
  const timersRef = useRef<number[]>([]);
  const ivRef = useRef<number | null>(null);

  const clearShuffleTimers = useCallback(() => {
    timersRef.current.forEach((t) => window.clearTimeout(t));
    timersRef.current = [];
    if (ivRef.current !== null) {
      window.clearInterval(ivRef.current);
      ivRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!isActive) clearShuffleTimers();
    return () => clearShuffleTimers();
  }, [isActive, clearShuffleTimers]);

  const runShuffle = useCallback((speedMs: number, swaps: number) => {
    clearShuffleTimers();
    setRevealBall(true);
    setShuffling(true);
    timersRef.current.push(
      window.setTimeout(() => {
        setRevealBall(false);
        let step = 0;
        ivRef.current = window.setInterval(() => {
          step += 1;
          setCupOrder((prev) => {
            const next = [...prev];
            const a = Math.floor(Math.random() * 3);
            const b = (a + 1 + Math.floor(Math.random() * 2)) % 3;
            [next[a], next[b]] = [next[b], next[a]];
            return next;
          });
          playFlipSfx('tick');
          if (step >= swaps) {
            if (ivRef.current !== null) {
              window.clearInterval(ivRef.current);
              ivRef.current = null;
            }
            setShuffling(false);
          }
        }, speedMs);
      }, 900),
    );
  }, [clearShuffleTimers]);

  const start = () => {
    clearShuffleTimers();
    setScore(0);
    setCupOrder([0, 1, 2]);
    setPhase('playing');
    runShuffle(320, 6);
  };

  const pickSlot = (slotIdx: number) => {
    if (phase !== 'playing' || shuffling || revealBall) return;
    setRevealBall(true);
    if (cupOrder[slotIdx] === ballCupId) {
      const ns = score + 30;
      setScore(ns);
      setBest(saveFlipGameBest(game.id, ns));
      playFlipSfx('win');
      hapticTap('medium');
      timersRef.current.push(
        window.setTimeout(() => runShuffle(Math.max(170, 320 - ns), Math.min(11, 6 + Math.floor(ns / 30))), 800),
      );
    } else {
      playFlipSfx('fail');
      timersRef.current.push(
        window.setTimeout(() => {
          setPhase('over');
          if (score > 0) onReward(`Cup Shuffle ${score}`, Math.min(55, 10 + score / 5));
        }, 750),
      );
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={shuffling ? 'Track the gold ball!' : revealBall ? 'Eyes locked...' : 'Pick the cup!'}
      isActive={isActive}
      onStart={start}
      onExit={() => {
        clearShuffleTimers();
        setPhase('idle');
      }}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div className="flex-1 flex items-center justify-center p-5">
        <div className="grid grid-cols-3 gap-4 w-full max-w-[300px] flip-3d-board p-3 rounded-2xl bg-black/40 border border-white/15">
          {cupOrder.map((cupId, slotIdx) => {
            const hasBall = cupId === ballCupId;
            return (
              <motion.button
                key={cupId}
                layout
                type="button"
                transition={{ type: 'spring', stiffness: 450, damping: 28 }}
                onClick={() => pickSlot(slotIdx)}
                className="h-32 rounded-3xl bg-white/12 border border-white/25 flex flex-col items-center justify-center gap-2 cursor-pointer flip-3d-key"
              >
                <span className="text-4xl">{revealBall && hasBall ? '🟡' : '🥤'}</span>
                <span className="text-[11px] font-bold text-white/60">Cup {slotIdx + 1}</span>
              </motion.button>
            );
          })}
        </div>
      </div>
    </FlipGameShell>
  );
}

// 9. EAR PITCH DUEL
function PitchMatchGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [score, setScore] = useState(0);
  const [round, setRound] = useState(1);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [freqs, setFreqs] = useState<[number, number]>([440, 520]);
  const toneTimerRef = useRef<number | null>(null);

  const clearToneTimer = useCallback(() => {
    if (toneTimerRef.current !== null) {
      window.clearTimeout(toneTimerRef.current);
      toneTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearToneTimer, [clearToneTimer]);

  const playPair = (f1: number, f2: number) => {
    clearToneTimer();
    playFlipTone(f1, 0.25);
    toneTimerRef.current = window.setTimeout(() => {
      toneTimerRef.current = null;
      playFlipTone(f2, 0.25);
    }, 340);
  };

  const nextRound = (lvl: number) => {
    const f1 = 280 + Math.random() * 260;
    const gap = Math.max(12, 85 - lvl * 11) * (Math.random() > 0.5 ? 1 : -1);
    const f2 = f1 + gap;
    setFreqs([f1, f2]);
    playPair(f1, f2);
  };

  const start = () => {
    clearToneTimer();
    setScore(0);
    setRound(1);
    setPhase('playing');
    nextRound(1);
  };

  const guess = (dir: 'higher' | 'lower') => {
    if (phase !== 'playing') return;
    const actual = freqs[1] > freqs[0] ? 'higher' : 'lower';
    if (dir === actual) {
      const ns = score + 25;
      setScore(ns);
      setBest(saveFlipGameBest(game.id, ns));
      playFlipSfx('match');
      if (round >= 7) {
        setPhase('over');
        playFlipSfx('win');
        onReward('Golden Ear 7/7!', 65);
      } else {
        const nr = round + 1;
        setRound(nr);
        nextRound(nr);
      }
    } else {
      playFlipSfx('fail');
      setPhase('over');
      if (score > 0) onReward(`Ear Pitch ${score}`, Math.min(55, 10 + score / 5));
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={`Round ${round}/7 · Listen to Tone 1 → Tone 2`}
      isActive={isActive}
      onStart={start}
      onExit={() => {
        clearToneTimer();
        setPhase('idle');
      }}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div className="flex-1 flex flex-col items-center justify-center p-5 gap-6 text-center">
        <button
          type="button"
          onClick={() => playPair(freqs[0], freqs[1])}
          className="min-h-[48px] px-6 rounded-full bg-white/15 border border-white/25 text-white text-xs font-extrabold cursor-pointer"
        >
          🔊 Replay Tones
        </button>
        <p className="text-base font-bold text-white">Was the second tone...</p>
        <div className="grid grid-cols-2 gap-3 w-full max-w-[290px]">
          <button
            type="button"
            onClick={() => guess('higher')}
            className="min-h-[56px] rounded-2xl bg-emerald-500 text-[#052E16] text-sm font-black cursor-pointer flip-3d-key"
          >
            ↑ HIGHER
          </button>
          <button
            type="button"
            onClick={() => guess('lower')}
            className="min-h-[56px] rounded-2xl bg-sky-400 text-[#041C2C] text-sm font-black cursor-pointer flip-3d-key"
          >
            ↓ LOWER
          </button>
        </div>
      </div>
    </FlipGameShell>
  );
}

// 10. REVERSE DIGITS RECALL
function ReverseDigitsGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [digits, setDigits] = useState('');
  const [entered, setEntered] = useState('');
  const [showing, setShowing] = useState(true);
  const showTimerRef = useRef<number | null>(null);

  const clearShowTimer = useCallback(() => {
    if (showTimerRef.current !== null) {
      window.clearTimeout(showTimerRef.current);
      showTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearShowTimer, [clearShowTimer]);

  const loadSeq = (len: number) => {
    clearShowTimer();
    const s = Array.from({ length: len }, () => Math.floor(Math.random() * 10)).join('');
    setDigits(s);
    setEntered('');
    setShowing(true);
    showTimerRef.current = window.setTimeout(() => {
      showTimerRef.current = null;
      setShowing(false);
    }, 1500);
  };

  const start = () => {
    clearShowTimer();
    setScore(0);
    setPhase('playing');
    loadSeq(4);
  };

  const pushDigit = (d: string) => {
    if (phase !== 'playing' || showing) return;
    const next = entered + d;
    setEntered(next);
    playFlipSfx('tick');
    const targetRev = digits.split('').reverse().join('');
    if (next.length === targetRev.length) {
      if (next === targetRev) {
        const ns = score + digits.length * 15;
        setScore(ns);
        setBest(saveFlipGameBest(game.id, ns));
        playFlipSfx('levelup');
        loadSeq(Math.min(9, digits.length + 1));
      } else {
        playFlipSfx('fail');
        setPhase('over');
        if (score > 0) onReward(`Reverse Recall ${score}`, Math.min(55, 10 + score / 5));
      }
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={showing ? 'Memorize sequence' : 'Enter digits BACKWARDS'}
      isActive={isActive}
      onStart={start}
      onExit={() => {
        clearShowTimer();
        setPhase('idle');
      }}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div className="flex-1 flex flex-col items-center justify-between p-4 gap-3">
        <div className="py-3 text-center">
          <p className="font-mono text-4xl font-black tracking-[0.25em] text-white">
            {showing ? digits : entered.padEnd(digits.length, '•')}
          </p>
        </div>
        <div className="grid grid-cols-5 gap-2 w-full max-w-[300px] flip-3d-board p-2.5 rounded-2xl bg-black/40 border border-white/15">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'].map((d) => (
            <button
              key={d}
              type="button"
              disabled={showing}
              onClick={() => pushDigit(d)}
              className="min-h-[48px] rounded-xl bg-white/15 border border-white/25 font-mono text-lg font-black text-white cursor-pointer flip-3d-key"
            >
              {d}
            </button>
          ))}
        </div>
      </div>
    </FlipGameShell>
  );
}

// 11. CHROMA EYE TEST
function ChromaOddityGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [level, setLevel] = useState(1);
  const [roundNonce, setRoundNonce] = useState(0);
  const [score, setScore] = useState(0);
  const [timeLeft, setTimeLeft] = useState(25);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const scoreRef = useRef(0);
  const onRewardRef = useRef(onReward);
  onRewardRef.current = onReward;

  const gridN = level < 3 ? 3 : level < 7 ? 4 : 5;
  const puzzle = useMemo(() => {
    const hue = Math.floor(Math.random() * 360);
    const diff = Math.max(5, 22 - level * 2);
    const oddIdx = Math.floor(Math.random() * (gridN * gridN));
    return {
      base: `hsl(${hue}, 72%, 50%)`,
      odd: `hsl(${hue}, 72%, ${50 + diff}%)`,
      oddIdx,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [level, gridN, roundNonce]);

  const start = () => {
    scoreRef.current = 0;
    setLevel(1);
    setRoundNonce((n) => n + 1);
    setScore(0);
    setTimeLeft(25);
    setPhase('playing');
  };

  useEffect(() => {
    if (phase !== 'playing' || !isActive) return undefined;
    const id = window.setInterval(() => {
      setTimeLeft((t) => Math.max(0, t - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [phase, isActive]);

  useEffect(() => {
    if (phase !== 'playing' || timeLeft > 0) return;
    const finalScore = scoreRef.current;
    setPhase('over');
    setBest(saveFlipGameBest(game.id, finalScore));
    if (finalScore > 0) {
      onRewardRef.current(`Chroma Score ${finalScore}`, Math.min(60, 10 + Math.floor(finalScore / 10)));
    }
  }, [phase, timeLeft, game.id]);

  const pick = (i: number) => {
    if (phase !== 'playing') return;
    if (i === puzzle.oddIdx) {
      const ns = scoreRef.current + 15;
      scoreRef.current = ns;
      setScore(ns);
      setBest(saveFlipGameBest(game.id, ns));
      setLevel((l) => l + 1);
      setRoundNonce((n) => n + 1);
      playFlipSfx('match');
      hapticTap('light');
    } else {
      playFlipSfx('fail');
      setTimeLeft((t) => Math.max(0, t - 2));
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={`Level ${level} · ${timeLeft}s`}
      isActive={isActive}
      onStart={start}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div className="flex-1 flex items-center justify-center p-5">
        <div
          className="grid gap-2 w-full max-w-[290px] aspect-square flip-3d-board p-2.5 rounded-2xl bg-black/45 border border-white/15"
          style={{ gridTemplateColumns: `repeat(${gridN}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: gridN * gridN }, (_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => pick(i)}
              className="rounded-xl cursor-pointer flip-3d-key"
              style={{ backgroundColor: i === puzzle.oddIdx ? puzzle.odd : puzzle.base }}
            />
          ))}
        </div>
      </div>
    </FlipGameShell>
  );
}

// 12. FLASH COUNTER
function FlashCounterGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [score, setScore] = useState(0);
  const [round, setRound] = useState(1);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [dots, setDots] = useState<Array<{ x: number; y: number }>>([]);
  const [visible, setVisible] = useState(true);
  const [choices, setChoices] = useState<number[]>([]);
  const flashTimerRef = useRef<number | null>(null);

  const clearFlashTimer = useCallback(() => {
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearFlashTimer, [clearFlashTimer]);

  const loadRound = (lvl: number) => {
    clearFlashTimer();
    const count = 4 + lvl + Math.floor(Math.random() * 4);
    const pts = Array.from({ length: count }, () => ({
      x: 12 + Math.random() * 76,
      y: 15 + Math.random() * 70,
    }));
    setDots(pts);
    setVisible(true);
    const opts = new Set<number>([count]);
    while (opts.size < 4) {
      const alt = Math.max(2, count + Math.floor(Math.random() * 5) - 2);
      opts.add(alt);
    }
    setChoices([...opts].sort((a, b) => a - b));
    flashTimerRef.current = window.setTimeout(() => {
      flashTimerRef.current = null;
      setVisible(false);
    }, 780);
  };

  const start = () => {
    clearFlashTimer();
    setScore(0);
    setRound(1);
    setPhase('playing');
    loadRound(1);
  };

  const answer = (n: number) => {
    if (phase !== 'playing' || visible) return;
    if (n === dots.length) {
      const ns = score + 25;
      setScore(ns);
      setBest(saveFlipGameBest(game.id, ns));
      playFlipSfx('match');
      if (round >= 6) {
        setPhase('over');
        playFlipSfx('win');
        onReward('Eagle Eye 6/6!', 60);
      } else {
        const nr = round + 1;
        setRound(nr);
        loadRound(nr);
      }
    } else {
      playFlipSfx('fail');
      setPhase('over');
      if (score > 0) onReward(`Flash Count ${score}`, Math.min(55, 10 + score / 5));
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={`Round ${round}/6 · ${visible ? 'Count fast!' : 'How many appeared?'}`}
      isActive={isActive}
      onStart={start}
      onExit={() => {
        clearFlashTimer();
        setPhase('idle');
      }}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div className="flex-1 flex flex-col justify-between p-4 gap-3">
        <div className="relative flex-1 rounded-2xl bg-black/45 border border-white/20 overflow-hidden flip-3d-board">
          {visible ? (
            dots.map((d, i) => (
              <span
                key={i}
                className="absolute w-5 h-5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-amber-300 flip-3d-sphere shadow-[0_0_14px_#FACC15]"
                style={{ left: `${d.x}%`, top: `${d.y}%` }}
              />
            ))
          ) : (
            <div className="absolute inset-0 flex items-center justify-center text-sm font-bold text-white/55">
              Select count below
            </div>
          )}
        </div>
        <div className="grid grid-cols-4 gap-2">
          {choices.map((c) => (
            <button
              key={c}
              type="button"
              disabled={visible}
              onClick={() => answer(c)}
              className="min-h-[48px] rounded-xl bg-white/15 border border-white/25 font-mono text-lg font-black text-white cursor-pointer flip-3d-key disabled:opacity-40"
            >
              {c}
            </button>
          ))}
        </div>
      </div>
    </FlipGameShell>
  );
}
