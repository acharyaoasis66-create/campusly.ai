import { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { playFlipSfx } from '../../../lib/flipAudio';
import { hapticTap } from '../../../lib/haptics';
import { FlipGameShell, type ShellPhase } from '../FlipGameShell';
import { getFlipGameBest, saveFlipGameBest, type FlipGameDef } from '../flipGameCatalog';
import type { ChaosCardCommonProps } from '../FlipChaosCards';

interface EngineProps extends ChaosCardCommonProps {
  game: FlipGameDef;
}

export function FlipMathLogicGames(props: EngineProps) {
  switch (props.game.variant) {
    case 'math_sprint':
    case 'prime_hunter':
    case 'binary_blitz':
    case 'sequence_iq':
    case 'equation_op':
    case 'fraction_clash':
    case 'roman_blitz':
    case 'modulo_clock':
    case 'percent_dash':
      return <MathQuizEngine {...props} />;
    case 'make_24':
      return <Make24Game {...props} />;
    case 'hanoi_tower':
      return <HanoiTowerGame {...props} />;
    case 'sudoku_mini':
      return <MiniSudokuGame {...props} />;
    case 'magic_square':
      return <MagicSquareGame {...props} />;
    case 'higher_lower':
    default:
      return <HigherLowerGame {...props} />;
  }
}

function isPrimeNum(n: number): boolean {
  if (n < 2) return false;
  for (let i = 2; i * i <= n; i += 1) {
    if (n % i === 0) return false;
  }
  return true;
}

function toRoman(n: number): string {
  const map: Array<[number, string]> = [
    [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
  ];
  let rem = n;
  let out = '';
  for (const [v, s] of map) {
    while (rem >= v) {
      out += s;
      rem -= v;
    }
  }
  return out;
}

interface MathPrompt {
  prompt: string;
  options: string[];
  answerIdx: number;
  hint?: string;
}

function generateMathPrompt(variant: string, lvl: number): MathPrompt {
  const wrongSet = (correct: number, spreads: number[]) => {
    const s = new Set<number>([correct]);
    for (const d of spreads) {
      const cand = Math.max(0, correct + d);
      if (cand !== correct) s.add(cand);
      if (s.size === 4) break;
    }
    while (s.size < 4) s.add(correct + s.size + 1);
    const arr = [...s].sort(() => Math.random() - 0.5).map(String);
    return { arr, idx: arr.indexOf(String(correct)) };
  };

  if (variant === 'math_sprint') {
    const op = Math.random();
    const a = 4 + Math.floor(Math.random() * (12 + lvl * 2));
    const b = 3 + Math.floor(Math.random() * (10 + lvl));
    if (op < 0.4) {
      const ans = a + b;
      const w = wrongSet(ans, [-3, 2, 5, -1, 10]);
      return { prompt: `${a} + ${b} = ?`, options: w.arr, answerIdx: w.idx };
    }
    if (op < 0.72) {
      const big = Math.max(a, b) + 6;
      const sm = Math.min(a, b);
      const ans = big - sm;
      const w = wrongSet(ans, [-2, 3, 1, -4]);
      return { prompt: `${big} − ${sm} = ?`, options: w.arr, answerIdx: w.idx };
    }
    const ma = 2 + Math.floor(Math.random() * 11);
    const mb = 3 + Math.floor(Math.random() * 9);
    const ans = ma * mb;
    const w = wrongSet(ans, [-ma, mb, 4, -3]);
    return { prompt: `${ma} × ${mb} = ?`, options: w.arr, answerIdx: w.idx };
  }

  if (variant === 'prime_hunter') {
    const n = 11 + Math.floor(Math.random() * 78);
    const prime = isPrimeNum(n);
    return {
      prompt: `Is ${n} Prime or Composite?`,
      options: ['Prime', 'Composite'],
      answerIdx: prime ? 0 : 1,
    };
  }

  if (variant === 'binary_blitz') {
    const val = 3 + Math.floor(Math.random() * (lvl > 4 ? 28 : 13));
    const bits = val.toString(2).padStart(lvl > 4 ? 5 : 4, '0');
    const w = wrongSet(val, [-2, 1, 2, 4, -1]);
    return { prompt: `Binary: ${bits}`, options: w.arr, answerIdx: w.idx, hint: 'Convert to decimal' };
  }

  if (variant === 'sequence_iq') {
    const mode = lvl % 3;
    const start = 2 + Math.floor(Math.random() * 8);
    if (mode === 0) {
      const step = 3 + Math.floor(Math.random() * 7);
      const seq = [0, 1, 2, 3].map((i) => start + i * step);
      const ans = start + 4 * step;
      const w = wrongSet(ans, [step, -step, 2, -3]);
      return { prompt: `${seq.join(', ')}, ?`, options: w.arr, answerIdx: w.idx };
    }
    if (mode === 1) {
      const ratio = 2;
      const seq = [0, 1, 2, 3].map((i) => start * Math.pow(ratio, i));
      const ans = start * 16;
      const w = wrongSet(ans, [8, -4, 16, -8]);
      return { prompt: `${seq.join(', ')}, ?`, options: w.arr, answerIdx: w.idx };
    }
    const d1 = 2 + Math.floor(Math.random() * 4);
    const seq = [start, start + d1, start + d1 * 3, start + d1 * 6];
    const ans = start + d1 * 10;
    const w = wrongSet(ans, [d1, -d1, 3, -2]);
    return { prompt: `${seq.join(', ')}, ?`, options: w.arr, answerIdx: w.idx };
  }

  if (variant === 'equation_op') {
    const ops = ['+', '−', '×', '÷'];
    const kind = Math.floor(Math.random() * 4);
    if (kind === 0) {
      const a = 4 + Math.floor(Math.random() * 14);
      const b = 3 + Math.floor(Math.random() * 12);
      return { prompt: `${a} [ ? ] ${b} = ${a + b}`, options: ops, answerIdx: 0 };
    }
    if (kind === 1) {
      const a = 12 + Math.floor(Math.random() * 16);
      const b = 2 + Math.floor(Math.random() * 10);
      return { prompt: `${a} [ ? ] ${b} = ${a - b}`, options: ops, answerIdx: 1 };
    }
    if (kind === 2) {
      const a = 2 + Math.floor(Math.random() * 9);
      const b = 2 + Math.floor(Math.random() * 9);
      return { prompt: `${a} [ ? ] ${b} = ${a * b}`, options: ops, answerIdx: 2 };
    }
    const b = 2 + Math.floor(Math.random() * 7);
    const res = 2 + Math.floor(Math.random() * 8);
    return { prompt: `${b * res} [ ? ] ${b} = ${res}`, options: ops, answerIdx: 3 };
  }

  if (variant === 'fraction_clash') {
    const pairs = [
      ['3/4', '5/7', 0],
      ['2/3', '5/8', 0],
      ['4/9', '1/2', 1],
      ['35%', '1/3', 0],
      ['5/6', '80%', 0],
      ['3/7', '45%', 1],
      ['7/12', '5/9', 0],
      ['60%', '5/8', 1],
    ] as const;
    const pick = pairs[Math.floor(Math.random() * pairs.length)];
    return {
      prompt: 'Which side is larger?',
      options: [pick[0], pick[1]],
      answerIdx: pick[2],
    };
  }

  if (variant === 'roman_blitz') {
    const val = 4 + Math.floor(Math.random() * 54);
    const w = wrongSet(val, [-2, 1, 5, -5, 10]);
    return { prompt: `Roman: ${toRoman(val)}`, options: w.arr, answerIdx: w.idx };
  }

  if (variant === 'modulo_clock') {
    const mod = 4 + Math.floor(Math.random() * 8);
    const num = mod * (2 + Math.floor(Math.random() * 4)) + Math.floor(Math.random() * mod);
    const ans = num % mod;
    const w = wrongSet(ans, [1, -1, 2, -2, 3]);
    return {
      prompt: `${num} mod ${mod} = ?`,
      options: w.arr,
      answerIdx: w.idx,
      hint: `Remainder when dividing ${num} by ${mod}`,
    };
  }

  // percent_dash
  const pct = [10, 15, 20, 25, 30, 50][Math.floor(Math.random() * 6)];
  const base = [40, 60, 80, 120, 200, 160][Math.floor(Math.random() * 6)];
  const ans = (pct * base) / 100;
  const w = wrongSet(ans, [-5, 5, 10, -10, 4]);
  return { prompt: `${pct}% of ${base} = ?`, options: w.arr, answerIdx: w.idx };
}

function MathQuizEngine({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [timeLeft, setTimeLeft] = useState(28);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [q, setQ] = useState<MathPrompt>(() => generateMathPrompt(game.variant, 1));
  const scoreRef = useRef(0);
  const onRewardRef = useRef(onReward);
  onRewardRef.current = onReward;

  const start = () => {
    scoreRef.current = 0;
    setScore(0);
    setStreak(0);
    setTimeLeft(28);
    setQ(generateMathPrompt(game.variant, 1));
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
      onRewardRef.current(`${game.title} ${finalScore}`, Math.min(70, 10 + Math.floor(finalScore / 12)));
    }
  }, [phase, timeLeft, game.id, game.title]);

  const choose = (idx: number) => {
    if (phase !== 'playing') return;
    if (idx === q.answerIdx) {
      const nextStreak = streak + 1;
      const ns = scoreRef.current + 15 + Math.min(25, nextStreak * 3);
      scoreRef.current = ns;
      setScore(ns);
      setStreak(nextStreak);
      setBest(saveFlipGameBest(game.id, ns));
      playFlipSfx('match');
      hapticTap('light');
      setQ(generateMathPrompt(game.variant, nextStreak));
    } else {
      setStreak(0);
      playFlipSfx('fail');
      hapticTap('medium');
      setTimeLeft((t) => Math.max(0, t - 2));
      setQ(generateMathPrompt(game.variant, 0));
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={`${timeLeft}s left · Streak ${streak}×`}
      isActive={isActive}
      onStart={start}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div className="flex-1 flex flex-col items-center justify-center p-5 gap-6 text-center">
        <div>
          {q.hint && <p className="text-xs font-semibold text-white/60 mb-1">{q.hint}</p>}
          <h3 className="font-mono text-3xl sm:text-4xl font-black text-white">{q.prompt}</h3>
        </div>
        <div
          className="grid grid-cols-2 gap-2.5 w-full max-w-[300px] flip-3d-board p-3 rounded-2xl bg-black/35 border border-white/15"
        >
          {q.options.map((opt, idx) => (
            <button
              key={`${opt}-${idx}`}
              type="button"
              onClick={() => choose(idx)}
              className="min-h-[54px] rounded-2xl bg-white/15 hover:bg-white/25 border border-white/20 font-mono text-lg font-black text-white cursor-pointer flip-3d-key"
            >
              {opt}
            </button>
          ))}
        </div>
      </div>
    </FlipGameShell>
  );
}

// MAKE 24 GAME
const HAND_24_SETS: Array<[number, number, number, number]> = [
  [3, 3, 8, 8],
  [4, 7, 8, 8],
  [2, 3, 4, 6],
  [1, 5, 5, 5],
  [6, 6, 6, 6],
  [2, 2, 6, 8],
  [3, 4, 4, 2],
  [5, 6, 7, 8],
];

function Make24Game({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [nums, setNums] = useState<number[]>([]);
  const [selIdx, setSelIdx] = useState<number | null>(null);
  const [op, setOp] = useState<'+' | '-' | '*' | '/' | null>(null);
  const [roundIdx, setRoundIdx] = useState(0);
  const [hintMsg, setHintMsg] = useState<string | null>(null);

  const loadHand = (idx: number) => {
    setNums([...HAND_24_SETS[idx % HAND_24_SETS.length]]);
    setSelIdx(null);
    setOp(null);
    setHintMsg(null);
  };

  const start = () => {
    setScore(0);
    setRoundIdx(0);
    loadHand(0);
    setPhase('playing');
  };

  const tapNum = (idx: number) => {
    if (phase !== 'playing') return;
    if (selIdx === null || op === null) {
      setSelIdx(idx);
      playFlipSfx('tick');
      return;
    }
    if (selIdx === idx) {
      setSelIdx(null);
      setOp(null);
      return;
    }
    const a = nums[selIdx];
    const b = nums[idx];
    let res: number | null = null;
    if (op === '+') res = a + b;
    if (op === '-') res = a - b;
    if (op === '*') res = a * b;
    if (op === '/' && b !== 0) res = a / b;
    if (res === null || !Number.isFinite(res)) {
      playFlipSfx('fail');
      return;
    }
    const next = nums.filter((_, i) => i !== selIdx && i !== idx);
    next.push(Math.round(res * 1000) / 1000);
    setNums(next);
    setSelIdx(null);
    setOp(null);
    playFlipSfx('pop');

    if (next.length === 1) {
      if (Math.abs(next[0] - 24) < 0.001) {
        const ns = score + 60;
        setScore(ns);
        setBest(saveFlipGameBest(game.id, ns));
        playFlipSfx('win');
        hapticTap('medium');
        onReward('Made 24!', 45);
        const nr = roundIdx + 1;
        setRoundIdx(nr);
        loadHand(nr);
      } else {
        playFlipSfx('fail');
        setHintMsg(`Got ${Number.isInteger(next[0]) ? next[0] : next[0].toFixed(1)} (need 24) — tap Reset Cards`);
      }
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={hintMsg || 'Pick number → operator → number = 24'}
      isActive={isActive}
      onStart={start}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div className="flex-1 flex flex-col items-center justify-between p-5">
        <div className="flex flex-wrap justify-center gap-2.5 pt-2">
          {nums.map((n, i) => (
            <button
              key={i}
              type="button"
              onClick={() => tapNum(i)}
              className={`w-16 h-16 rounded-2xl font-mono text-2xl font-black cursor-pointer flip-3d-key ${
                selIdx === i
                  ? 'bg-[#FF5C35] text-white border-2 border-white flip-3d-key-accent'
                  : 'bg-white/15 border border-white/25 text-white'
              }`}
            >
              {Number.isInteger(n) ? n : n.toFixed(1)}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-4 gap-2.5 w-full max-w-[270px] flip-3d-board p-2.5 rounded-2xl bg-black/35 border border-white/15">
          {(['+', '-', '*', '/'] as const).map((symbol) => (
            <button
              key={symbol}
              type="button"
              onClick={() => {
                setOp(symbol);
                playFlipSfx('tick');
              }}
              className={`min-h-[50px] rounded-2xl font-mono text-xl font-black cursor-pointer flip-3d-key ${
                op === symbol
                  ? 'bg-amber-400 text-[#0F172A]'
                  : 'bg-white/12 border border-white/20 text-white'
              }`}
            >
              {symbol === '*' ? '×' : symbol === '/' ? '÷' : symbol === '-' ? '−' : '+'}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => loadHand(roundIdx)}
          className="min-h-[42px] px-5 rounded-full bg-white/12 border border-white/20 text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset Cards
        </button>
      </div>
    </FlipGameShell>
  );
}

// TOWER OF HANOI (4 RINGS)
function HanoiTowerGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [pegs, setPegs] = useState<number[][]>([[4, 3, 2, 1], [], []]);
  const [selPeg, setSelPeg] = useState<number | null>(null);
  const [moves, setMoves] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));

  const start = () => {
    setPegs([[4, 3, 2, 1], [], []]);
    setSelPeg(null);
    setMoves(0);
    setPhase('playing');
  };

  const tapPeg = (pIdx: number) => {
    if (phase !== 'playing') return;
    if (selPeg === null) {
      if (pegs[pIdx].length > 0) {
        setSelPeg(pIdx);
        playFlipSfx('tick');
      }
      return;
    }
    if (selPeg === pIdx) {
      setSelPeg(null);
      return;
    }
    const src = pegs[selPeg];
    const dst = pegs[pIdx];
    const ring = src[src.length - 1];
    if (dst.length === 0 || dst[dst.length - 1] > ring) {
      const next = pegs.map((p) => [...p]);
      next[selPeg].pop();
      next[pIdx].push(ring);
      const nm = moves + 1;
      setPegs(next);
      setMoves(nm);
      setSelPeg(null);
      playFlipSfx('stack', 5 - ring);
      hapticTap('light');
      if (next[2].length === 4) {
        const pts = Math.max(40, 220 - (nm - 15) * 6);
        setBest(saveFlipGameBest(game.id, pts));
        setPhase('over');
        playFlipSfx('win');
        onReward(`Hanoi in ${nm} moves!`, 60);
      }
    } else {
      playFlipSfx('fail');
      setSelPeg(null);
    }
  };

  const ringColors = ['', '#FF5C35', '#FACC15', '#34D399', '#38BDF8'];

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={moves}
      best={best}
      statusText={`Move all 4 rings to Peg 3 · Optimal: 15`}
      isActive={isActive}
      onStart={start}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
      overTitle="Tower Solved!"
    >
      <div className="flex-1 flex items-center justify-center p-4">
        <div className="grid grid-cols-3 gap-3 w-full max-w-[330px] h-56 flip-3d-board p-3 rounded-2xl bg-black/35 border border-white/15">
          {pegs.map((stack, pIdx) => (
            <button
              key={pIdx}
              type="button"
              onClick={() => tapPeg(pIdx)}
              className={`relative rounded-2xl border flex flex-col-reverse items-center pb-3 pt-4 gap-1.5 cursor-pointer flip-3d-key ${
                selPeg === pIdx
                  ? 'bg-white/18 border-[#FF5C35]'
                  : 'bg-white/8 border-white/15'
              }`}
            >
              <div className="absolute top-3 bottom-3 w-2 rounded-full bg-gradient-to-r from-white/30 to-white/10" />
              {stack.map((r) => (
                <div
                  key={r}
                  className="relative z-10 h-7 rounded-full border border-white/35 flip-3d-sphere"
                  style={{ width: `${32 + r * 15}%`, backgroundColor: ringColors[r] }}
                />
              ))}
            </button>
          ))}
        </div>
      </div>
    </FlipGameShell>
  );
}

// MINI SUDOKU 4x4
const SUDOKU_PRESETS = [
  {
    puzzle: [1, 0, 0, 4, 0, 4, 1, 0, 0, 3, 4, 0, 4, 0, 0, 2],
    sol: [1, 2, 3, 4, 3, 4, 1, 2, 2, 3, 4, 1, 4, 1, 2, 3],
  },
  {
    puzzle: [0, 2, 0, 4, 4, 0, 2, 0, 0, 4, 0, 2, 2, 0, 4, 0],
    sol: [1, 2, 3, 4, 4, 3, 2, 1, 3, 4, 1, 2, 2, 1, 4, 3],
  },
];

function MiniSudokuGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [board, setBoard] = useState<number[]>([]);
  const [presetIdx, setPresetIdx] = useState(0);
  const [sel, setSel] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));

  const start = () => {
    const idx = Math.floor(Math.random() * SUDOKU_PRESETS.length);
    setPresetIdx(idx);
    setBoard([...SUDOKU_PRESETS[idx].puzzle]);
    setSel(null);
    setScore(0);
    setPhase('playing');
  };

  const enterNum = (n: number) => {
    if (phase !== 'playing' || sel === null || SUDOKU_PRESETS[presetIdx].puzzle[sel] !== 0) return;
    const next = [...board];
    next[sel] = n;
    setBoard(next);
    playFlipSfx('tick');
    if (next.every((v, i) => v === SUDOKU_PRESETS[presetIdx].sol[i])) {
      setScore(100);
      setBest(saveFlipGameBest(game.id, 100));
      setPhase('over');
      playFlipSfx('win');
      onReward('Mini Sudoku Solved!', 50);
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText="Fill every row, column & 2×2 box with 1–4"
      isActive={isActive}
      onStart={start}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
      overTitle="Sudoku Complete!"
    >
      <div className="flex-1 flex flex-col items-center justify-between p-4 gap-3">
        <div className="grid grid-cols-4 gap-1.5 w-full max-w-[260px] flip-3d-board p-2.5 rounded-2xl bg-black/40 border border-white/15">
          {board.map((v, i) => {
            const fixed = SUDOKU_PRESETS[presetIdx].puzzle[i] !== 0;
            return (
              <button
                key={i}
                type="button"
                onClick={() => !fixed && setSel(i)}
                className={`aspect-square rounded-xl font-mono text-xl font-black border cursor-pointer flip-3d-key ${
                  fixed
                    ? 'bg-white/20 border-white/30 text-white cursor-default'
                    : sel === i
                      ? 'bg-[#FF5C35]/40 border-[#FF5C35] text-white'
                      : 'bg-white/8 border-white/15 text-sky-300'
                }`}
              >
                {v || ''}
              </button>
            );
          })}
        </div>
        <div className="grid grid-cols-4 gap-2 w-full max-w-[260px]">
          {[1, 2, 3, 4].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => enterNum(n)}
              className="min-h-[46px] rounded-xl bg-white text-[#0F172A] font-mono text-lg font-black cursor-pointer flip-3d-key flip-3d-key-light"
            >
              {n}
            </button>
          ))}
        </div>
      </div>
    </FlipGameShell>
  );
}

// MAGIC SQUARE 15 (3x3)
function MagicSquareGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [grid, setGrid] = useState<number[]>([8, 1, 6, 3, 5, 7, 4, 9, 2]);
  const [sel, setSel] = useState<number | null>(null);
  const [moves, setMoves] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));

  const start = () => {
    const arr = [8, 1, 6, 3, 5, 7, 4, 9, 2];
    for (let i = 0; i < 6; i += 1) {
      const a = Math.floor(Math.random() * 9);
      const b = Math.floor(Math.random() * 9);
      [arr[a], arr[b]] = [arr[b], arr[a]];
    }
    setGrid(arr);
    setSel(null);
    setMoves(0);
    setPhase('playing');
  };

  const checkSolved = (g: number[]) => {
    const lines = [
      [0, 1, 2], [3, 4, 5], [6, 7, 8],
      [0, 3, 6], [1, 4, 7], [2, 5, 8],
      [0, 4, 8], [2, 4, 6],
    ];
    return lines.every(([a, b, c]) => g[a] + g[b] + g[c] === 15);
  };

  const tapCell = (idx: number) => {
    if (phase !== 'playing') return;
    if (sel === null) {
      setSel(idx);
      playFlipSfx('tick');
    } else if (sel === idx) {
      setSel(null);
    } else {
      const next = [...grid];
      [next[sel], next[idx]] = [next[idx], next[sel]];
      const nm = moves + 1;
      setGrid(next);
      setMoves(nm);
      setSel(null);
      playFlipSfx('pop');
      if (checkSolved(next)) {
        const pts = Math.max(40, 160 - nm * 8);
        setBest(saveFlipGameBest(game.id, pts));
        setPhase('over');
        playFlipSfx('win');
        onReward('Magic Square 15!', 55);
      }
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={moves}
      best={best}
      statusText="Tap 2 tiles to swap · Every row/col/diag = 15"
      isActive={isActive}
      onStart={start}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
      overTitle="Magic Square Balanced!"
    >
      <div className="flex-1 flex flex-col items-center justify-center p-5 gap-4">
        <div className="grid grid-cols-3 gap-2.5 w-full max-w-[240px] flip-3d-board p-3 rounded-2xl bg-black/40 border border-white/15">
          {grid.map((n, i) => (
            <button
              key={i}
              type="button"
              onClick={() => tapCell(i)}
              className={`aspect-square rounded-2xl font-mono text-2xl font-black border cursor-pointer flip-3d-key ${
                sel === i
                  ? 'bg-[#FF5C35] border-white text-white flip-3d-key-accent'
                  : 'bg-white/15 border-white/25 text-white'
              }`}
            >
              {n}
            </button>
          ))}
        </div>
      </div>
    </FlipGameShell>
  );
}

// HIGHER OR LOWER CARD DECK
function HigherLowerGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [curr, setCurr] = useState(7);
  const [streak, setStreak] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));

  const start = () => {
    setCurr(2 + Math.floor(Math.random() * 11));
    setStreak(0);
    setPhase('playing');
  };

  const call = (dir: 'high' | 'low') => {
    if (phase !== 'playing') return;
    let next = 1 + Math.floor(Math.random() * 13);
    while (next === curr) next = 1 + Math.floor(Math.random() * 13);
    const won = dir === 'high' ? next > curr : next < curr;
    setCurr(next);
    if (won) {
      const ns = streak + 1;
      setStreak(ns);
      setBest(saveFlipGameBest(game.id, ns));
      playFlipSfx('match');
      hapticTap('light');
    } else {
      playFlipSfx('fail');
      setPhase('over');
      if (streak > 0) onReward(`High-Low ${streak} streak!`, Math.min(60, 10 + streak * 6));
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={streak}
      best={best}
      statusText="Range: 1 to 13 · Call next card"
      isActive={isActive}
      onStart={start}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div className="flex-1 flex flex-col items-center justify-center p-5 gap-6">
        <div className="w-32 h-44 rounded-3xl bg-white text-[#0F172A] flip-3d-key flip-3d-key-light flex items-center justify-center font-mono text-6xl font-black">
          {curr}
        </div>
        <div className="grid grid-cols-2 gap-3 w-full max-w-[280px]">
          <button
            type="button"
            onClick={() => call('high')}
            className="min-h-[54px] rounded-2xl bg-emerald-500 text-[#052E16] text-sm font-black cursor-pointer flip-3d-key"
          >
            ↑ HIGHER
          </button>
          <button
            type="button"
            onClick={() => call('low')}
            className="min-h-[54px] rounded-2xl bg-rose-500 text-white text-sm font-black cursor-pointer flip-3d-key"
          >
            ↓ LOWER
          </button>
        </div>
      </div>
    </FlipGameShell>
  );
}
