import { useCallback, useEffect, useRef, useState } from 'react';
import { Flag, RotateCcw } from 'lucide-react';
import { playFlipSfx } from '../../../lib/flipAudio';
import { hapticTap } from '../../../lib/haptics';
import { FlipGameShell, type ShellPhase } from '../FlipGameShell';
import { getFlipGameBest, saveFlipGameBest, type FlipGameDef } from '../flipGameCatalog';
import type { ChaosCardCommonProps } from '../FlipChaosCards';

interface EngineProps extends ChaosCardCommonProps {
  game: FlipGameDef;
}

export function FlipBoardStrategyGames(props: EngineProps) {
  switch (props.game.variant) {
    case 'grid_2048':
      return <Merge2048Game {...props} size={4} />;
    case 'mini_1024':
      return <Merge2048Game {...props} size={3} />;
    case 'tic_tac_toe':
      return <TicTacGame {...props} size={3} target={3} />;
    case 'misere_4x4':
      return <TicTacGame {...props} size={4} target={3} />;
    case 'connect_four':
      return <ConnectFourGame {...props} />;
    case 'minesweeper_6':
      return <MinesweeperGame {...props} size={6} minesCount={6} />;
    case 'minesweeper_8':
      return <MinesweeperGame {...props} size={8} minesCount={10} />;
    case 'slider_15':
      return <TileSlideGame {...props} size={4} />;
    case 'slider_8':
      return <TileSlideGame {...props} size={3} />;
    case 'lights_out':
      return <LightsOutGame {...props} mode="cross" size={5} />;
    case 'circuit_flip':
      return <LightsOutGame {...props} mode="rowcol" size={4} />;
    case 'othello_6x6':
      return <Othello6Game {...props} />;
    case 'gomoku_8x8':
      return <Gomoku8Game {...props} />;
    case 'nim_stones':
      return <NimStonesGame {...props} />;
    case 'battleship_mini':
      return <BattleshipRadarGame {...props} />;
    case 'pipe_link':
      return <PipeLinkGame {...props} />;
    case 'sokoban_crate':
      return <SokobanGame {...props} />;
    case 'nonogram_5':
      return <Nonogram5Game {...props} />;
    case 'knights_hop':
      return <KnightsTourGame {...props} />;
    case 'peg_solitaire':
    default:
      return <PegSolitaireGame {...props} />;
  }
}

// ============================================================================
// 1 & 2. 2048 (4x4) & 1024 BLITZ (3x3)
// ============================================================================
function slideLine(row: number[]): { line: number[]; gained: number } {
  const nonZero = row.filter((v) => v > 0);
  const res: number[] = [];
  let gained = 0;
  for (let i = 0; i < nonZero.length; i += 1) {
    if (i + 1 < nonZero.length && nonZero[i] === nonZero[i + 1]) {
      const merged = nonZero[i] * 2;
      res.push(merged);
      gained += merged;
      i += 1;
    } else {
      res.push(nonZero[i]);
    }
  }
  while (res.length < row.length) res.push(0);
  return { line: res, gained };
}

function spawnTile2048(board: number[]): number[] {
  const empties = board.map((v, i) => (v === 0 ? i : -1)).filter((i) => i >= 0);
  if (empties.length === 0) return board;
  const pick = empties[Math.floor(Math.random() * empties.length)];
  const copy = [...board];
  copy[pick] = Math.random() < 0.9 ? 2 : 4;
  return copy;
}

function canMove2048(board: number[], size: number): boolean {
  if (board.includes(0)) return true;
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      const v = board[r * size + c];
      if (c + 1 < size && board[r * size + c + 1] === v) return true;
      if (r + 1 < size && board[(r + 1) * size + c] === v) return true;
    }
  }
  return false;
}

function Merge2048Game({
  game,
  isActive,
  onReward,
  onNextCard,
  onGameActiveChange,
  size,
}: EngineProps & { size: number }) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [board, setBoard] = useState<number[]>(() => Array(size * size).fill(0));
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const touchRef = useRef<{ x: number; y: number } | null>(null);

  const start = useCallback(() => {
    let b = Array(size * size).fill(0);
    b = spawnTile2048(spawnTile2048(b));
    setBoard(b);
    setScore(0);
    setPhase('playing');
    playFlipSfx('pop');
  }, [size]);

  const move = useCallback(
    (dir: 'left' | 'right' | 'up' | 'down') => {
      if (phase !== 'playing') return;
      const next = [...board];
      let gained = 0;

      for (let i = 0; i < size; i += 1) {
        const line: number[] = [];
        for (let j = 0; j < size; j += 1) {
          const r = dir === 'left' || dir === 'right' ? i : dir === 'up' ? j : size - 1 - j;
          const c = dir === 'up' || dir === 'down' ? i : dir === 'left' ? j : size - 1 - j;
          line.push(board[r * size + c]);
        }
        const slid = slideLine(line);
        gained += slid.gained;
        for (let j = 0; j < size; j += 1) {
          const r = dir === 'left' || dir === 'right' ? i : dir === 'up' ? j : size - 1 - j;
          const c = dir === 'up' || dir === 'down' ? i : dir === 'left' ? j : size - 1 - j;
          next[r * size + c] = slid.line[j];
        }
      }

      if (next.every((v, idx) => v === board[idx])) return;
      const withNew = spawnTile2048(next);
      const ns = score + gained;
      setBoard(withNew);
      setScore(ns);
      setBest(saveFlipGameBest(game.id, ns));
      playFlipSfx(gained > 0 ? 'stack' : 'tick', Math.min(12, Math.floor(ns / 80)));
      hapticTap('light');

      if (!canMove2048(withNew, size)) {
        playFlipSfx('fail');
        setPhase('over');
        if (ns >= 100) onReward(`${game.title} ${ns}`, Math.min(70, 15 + Math.floor(ns / 60)));
      }
    },
    [board, game.id, game.title, onReward, phase, score, size],
  );

  useEffect(() => {
    if (phase !== 'playing' || !isActive) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a') { e.preventDefault(); move('left'); }
      if (e.key === 'ArrowRight' || e.key === 'd') { e.preventDefault(); move('right'); }
      if (e.key === 'ArrowUp' || e.key === 'w') { e.preventDefault(); move('up'); }
      if (e.key === 'ArrowDown' || e.key === 's') { e.preventDefault(); move('down'); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, isActive, move]);

  const tileColor = (v: number) => {
    if (v === 0) return 'bg-white/8 text-transparent';
    if (v === 2) return 'bg-slate-200 text-slate-900';
    if (v === 4) return 'bg-amber-200 text-slate-900';
    if (v === 8) return 'bg-orange-400 text-white';
    if (v === 16) return 'bg-[#FF5C35] text-white';
    if (v === 32) return 'bg-rose-500 text-white';
    if (v === 64) return 'bg-purple-500 text-white';
    return 'bg-amber-400 text-[#0F172A] shadow-[0_0_16px_rgba(250,204,21,0.5)]';
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText="Swipe or use arrow keys to merge"
      isActive={isActive}
      onStart={start}
      onPause={() => setPhase('paused')}
      onResume={() => setPhase('playing')}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div
        className="flex-1 flex flex-col items-center justify-center p-4 gap-3 touch-none"
        onTouchStart={(e) => {
          touchRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        }}
        onTouchEnd={(e) => {
          if (!touchRef.current) return;
          const dx = e.changedTouches[0].clientX - touchRef.current.x;
          const dy = e.changedTouches[0].clientY - touchRef.current.y;
          touchRef.current = null;
          if (Math.abs(dx) < 18 && Math.abs(dy) < 18) return;
          if (Math.abs(dx) > Math.abs(dy)) move(dx > 0 ? 'right' : 'left');
          else move(dy > 0 ? 'down' : 'up');
        }}
      >
        <div
          className="grid gap-2 w-full max-w-[300px] p-2.5 rounded-2xl bg-black/50 border border-white/20 flip-3d-board"
          style={{ gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))` }}
        >
          {board.map((v, i) => (
            <div
              key={i}
              className={`aspect-square rounded-xl font-mono text-xl font-black flex items-center justify-center transition-colors ${v > 0 ? 'flip-3d-key' : ''} ${tileColor(v)}`}
            >
              {v || ''}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-4 gap-1.5 w-full max-w-[260px]">
          {(['left', 'up', 'down', 'right'] as const).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => move(d)}
              className="min-h-[38px] rounded-xl bg-white/12 text-xs font-extrabold text-white cursor-pointer"
            >
              {d === 'left' ? '←' : d === 'right' ? '→' : d === 'up' ? '↑' : '↓'}
            </button>
          ))}
        </div>
      </div>
    </FlipGameShell>
  );
}

// ============================================================================
// 3 & 4. TIC-TAC-TOE (3x3) & ANTI-TIC-TAC (4x4)
// ============================================================================
function checkLineWinner(board: Array<'X' | 'O' | null>, size: number, target: number): 'X' | 'O' | null {
  const dirs = [[1, 0], [0, 1], [1, 1], [1, -1]];
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      const p = board[r * size + c];
      if (!p) continue;
      for (const [dr, dc] of dirs) {
        let count = 1;
        for (let k = 1; k < target; k += 1) {
          const nr = r + dr * k;
          const nc = c + dc * k;
          if (nr >= 0 && nr < size && nc >= 0 && nc < size && board[nr * size + nc] === p) {
            count += 1;
          } else break;
        }
        if (count >= target) return p;
      }
    }
  }
  return null;
}

function TicTacGame({
  game,
  isActive,
  onReward,
  onNextCard,
  onGameActiveChange,
  size,
  target,
}: EngineProps & { size: number; target: number }) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [board, setBoard] = useState<Array<'X' | 'O' | null>>(() => Array(size * size).fill(null));
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [status, setStatus] = useState(`Your move (X) — align ${target}`);
  const roundTimerRef = useRef<number | null>(null);
  const roundLockedRef = useRef(false);

  const clearRoundTimer = useCallback(() => {
    if (roundTimerRef.current !== null) {
      window.clearTimeout(roundTimerRef.current);
      roundTimerRef.current = null;
    }
    roundLockedRef.current = false;
  }, []);

  useEffect(() => clearRoundTimer, [clearRoundTimer]);

  const resetRound = useCallback(
    (newScore: number) => {
      roundLockedRef.current = false;
      setBoard(Array(size * size).fill(null));
      setScore(newScore);
      setStatus(`Your move (X) — align ${target}`);
    },
    [size, target],
  );

  const start = () => {
    clearRoundTimer();
    resetRound(0);
    setPhase('playing');
  };

  const tapCell = (i: number) => {
    if (board[i] || phase !== 'playing' || roundLockedRef.current) return;
    const next = [...board];
    next[i] = 'X';
    playFlipSfx('tick');
    const winX = checkLineWinner(next, size, target);
    if (winX === 'X') {
      const ns = score + 50;
      roundLockedRef.current = true;
      setBoard(next);
      setScore(ns);
      setBest(saveFlipGameBest(game.id, ns));
      setStatus('YOU WIN! +50');
      playFlipSfx('win');
      onReward(`${game.title} Win!`, 40);
      clearRoundTimer();
      roundLockedRef.current = true;
      roundTimerRef.current = window.setTimeout(() => {
        roundTimerRef.current = null;
        resetRound(ns);
      }, 750);
      return;
    }
    const empties = next.map((v, idx) => (v === null ? idx : -1)).filter((idx) => idx >= 0);
    if (empties.length === 0) {
      roundLockedRef.current = true;
      setBoard(next);
      setStatus('Draw! +10');
      const ns = score + 10;
      setScore(ns);
      clearRoundTimer();
      roundLockedRef.current = true;
      roundTimerRef.current = window.setTimeout(() => {
        roundTimerRef.current = null;
        resetRound(ns);
      }, 700);
      return;
    }
    // Smart bot: win if possible, else block X win, else center/random
    let botMove: number | undefined;
    for (const c of empties) {
      const test = [...next];
      test[c] = 'O';
      if (checkLineWinner(test, size, target) === 'O') { botMove = c; break; }
    }
    if (botMove === undefined) {
      for (const c of empties) {
        const test = [...next];
        test[c] = 'X';
        if (checkLineWinner(test, size, target) === 'X') { botMove = c; break; }
      }
    }
    if (botMove === undefined) {
      botMove = empties[Math.floor(Math.random() * empties.length)];
    }
    next[botMove] = 'O';
    setBoard(next);
    if (checkLineWinner(next, size, target) === 'O') {
      playFlipSfx('fail');
      setPhase('over');
    } else if (!next.includes(null)) {
      roundLockedRef.current = true;
      const ns = score + 10;
      setScore(ns);
      clearRoundTimer();
      roundLockedRef.current = true;
      roundTimerRef.current = window.setTimeout(() => {
        roundTimerRef.current = null;
        resetRound(ns);
      }, 700);
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={status}
      isActive={isActive}
      onStart={start}
      onExit={() => {
        clearRoundTimer();
        setPhase('idle');
      }}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div className="flex-1 flex items-center justify-center p-5">
        <div
          className="grid gap-2.5 w-full max-w-[270px] flip-3d-board p-3 rounded-2xl bg-black/40 border border-white/15"
          style={{ gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))` }}
        >
          {board.map((cell, i) => (
            <button
              key={i}
              type="button"
              onClick={() => tapCell(i)}
              className="aspect-square rounded-2xl bg-white/12 border border-white/25 font-display text-3xl font-black flex items-center justify-center cursor-pointer flip-3d-key"
              style={{ color: cell === 'X' ? '#FF5C35' : cell === 'O' ? '#38BDF8' : 'transparent' }}
            >
              {cell || '·'}
            </button>
          ))}
        </div>
      </div>
    </FlipGameShell>
  );
}

// ============================================================================
// 5. CONNECT 4 PRO (6 rows x 7 cols)
// ============================================================================
function ConnectFourGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const ROWS = 6;
  const COLS = 7;
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [grid, setGrid] = useState<number[]>(() => Array(ROWS * COLS).fill(0));
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));

  const start = () => {
    setGrid(Array(ROWS * COLS).fill(0));
    setScore(0);
    setPhase('playing');
  };

  const findRow = (g: number[], col: number) => {
    for (let r = ROWS - 1; r >= 0; r -= 1) {
      if (g[r * COLS + col] === 0) return r;
    }
    return -1;
  };

  const check4 = (g: number[], player: number) => {
    for (let r = 0; r < ROWS; r += 1) {
      for (let c = 0; c < COLS; c += 1) {
        for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
          let ok = true;
          for (let k = 0; k < 4; k += 1) {
            const nr = r + dr * k;
            const nc = c + dc * k;
            if (nr < 0 || nr >= ROWS || nc < 0 || nc >= COLS || g[nr * COLS + nc] !== player) {
              ok = false;
              break;
            }
          }
          if (ok) return true;
        }
      }
    }
    return false;
  };

  const dropCol = (col: number) => {
    if (phase !== 'playing') return;
    const r = findRow(grid, col);
    if (r < 0) return;
    const next = [...grid];
    next[r * COLS + col] = 1;
    playFlipSfx('pop');
    if (check4(next, 1)) {
      const ns = score + 80;
      setGrid(next);
      setScore(ns);
      setBest(saveFlipGameBest(game.id, ns));
      playFlipSfx('win');
      onReward('Connect 4 Victory!', 60);
      setPhase('over');
      return;
    }
    const validCols = Array.from({ length: COLS }, (_, i) => i).filter((c) => findRow(next, c) >= 0);
    if (validCols.length === 0) {
      setGrid(next);
      setPhase('over');
      return;
    }
    let botCol: number | undefined;
    for (const c of validCols) {
      const br = findRow(next, c);
      const t = [...next];
      t[br * COLS + c] = 2;
      if (check4(t, 2)) { botCol = c; break; }
    }
    if (botCol === undefined) {
      for (const c of validCols) {
        const br = findRow(next, c);
        const t = [...next];
        t[br * COLS + c] = 1;
        if (check4(t, 1)) { botCol = c; break; }
      }
    }
    if (botCol === undefined) {
      botCol = validCols.includes(3) && Math.random() < 0.45
        ? 3
        : validCols[Math.floor(Math.random() * validCols.length)];
    }
    const botR = findRow(next, botCol);
    next[botR * COLS + botCol] = 2;
    setGrid(next);
    if (check4(next, 2)) {
      playFlipSfx('fail');
      setPhase('over');
    } else {
      setScore((s) => s + 5);
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText="Tap any column to drop Red disc"
      isActive={isActive}
      onStart={start}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div className="flex-1 flex flex-col items-center justify-center p-3 gap-2">
        <div className="grid grid-cols-7 gap-1.5 w-full max-w-[320px] p-2.5 rounded-2xl bg-indigo-950/85 border border-white/25 flip-3d-board">
          {grid.map((cell, idx) => {
            const col = idx % COLS;
            return (
              <button
                key={idx}
                type="button"
                onClick={() => dropCol(col)}
                className={`aspect-square rounded-full border cursor-pointer transition-colors ${
                  cell === 1
                    ? 'bg-rose-500 border-rose-300 flip-3d-sphere'
                    : cell === 2
                      ? 'bg-amber-400 border-amber-200 flip-3d-sphere'
                      : 'bg-[#070B1A] border-white/15 shadow-[inset_0_3px_6px_rgba(0,0,0,0.85)]'
                }`}
              />
            );
          })}
        </div>
      </div>
    </FlipGameShell>
  );
}

// ============================================================================
// 6 & 7. MINESWEEPER (6x6 & 8x8)
// ============================================================================
interface MineCell {
  mine: boolean;
  revealed: boolean;
  flagged: boolean;
  adj: number;
}

function buildMineBoard(size: number, minesCount: number): MineCell[] {
  const total = size * size;
  const mineSet = new Set<number>();
  while (mineSet.size < minesCount) mineSet.add(Math.floor(Math.random() * total));
  const cells: MineCell[] = Array.from({ length: total }, (_, i) => ({
    mine: mineSet.has(i),
    revealed: false,
    flagged: false,
    adj: 0,
  }));
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      let count = 0;
      for (let dr = -1; dr <= 1; dr += 1) {
        for (let dc = -1; dc <= 1; dc += 1) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= 0 && nr < size && nc >= 0 && nc < size && cells[nr * size + nc].mine) count += 1;
        }
      }
      cells[r * size + c].adj = count;
    }
  }
  return cells;
}

function MinesweeperGame({
  game,
  isActive,
  onReward,
  onNextCard,
  onGameActiveChange,
  size,
  minesCount,
}: EngineProps & { size: number; minesCount: number }) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [cells, setCells] = useState<MineCell[]>([]);
  const [flagMode, setFlagMode] = useState(false);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));

  const start = () => {
    setCells(buildMineBoard(size, minesCount));
    setFlagMode(false);
    setScore(0);
    setPhase('playing');
  };

  const reveal = (idx: number) => {
    if (phase !== 'playing') return;
    const next = cells.map((c) => ({ ...c }));
    const target = next[idx];
    if (target.revealed) return;
    if (flagMode) {
      target.flagged = !target.flagged;
      setCells(next);
      playFlipSfx('tick');
      return;
    }
    if (target.flagged) return;
    if (target.mine) {
      next.forEach((c) => { if (c.mine) c.revealed = true; });
      setCells(next);
      playFlipSfx('boom');
      setPhase('over');
      return;
    }
    const queue = [idx];
    let opened = 0;
    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (next[cur].revealed || next[cur].mine) continue;
      next[cur].revealed = true;
      opened += 1;
      if (next[cur].adj === 0) {
        const r = Math.floor(cur / size);
        const c = cur % size;
        for (let dr = -1; dr <= 1; dr += 1) {
          for (let dc = -1; dc <= 1; dc += 1) {
            const nr = r + dr;
            const nc = c + dc;
            if (nr >= 0 && nr < size && nc >= 0 && nc < size) queue.push(nr * size + nc);
          }
        }
      }
    }
    const ns = score + opened * 10;
    setCells(next);
    setScore(ns);
    setBest(saveFlipGameBest(game.id, ns));
    playFlipSfx('pop');
    const safeRemaining = next.filter((c) => !c.mine && !c.revealed).length;
    if (safeRemaining === 0) {
      const bonus = ns + 100;
      setScore(bonus);
      setBest(saveFlipGameBest(game.id, bonus));
      setPhase('over');
      playFlipSfx('win');
      onReward(`${game.title} Cleared!`, 65);
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={`${minesCount} Mines · ${flagMode ? 'FLAG MODE' : 'DIG MODE'}`}
      isActive={isActive}
      onStart={start}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div className="flex-1 flex flex-col items-center justify-center p-3 gap-2.5">
        <button
          type="button"
          onClick={() => setFlagMode((f) => !f)}
          className={`min-h-[38px] px-4 rounded-full text-xs font-black inline-flex items-center gap-1.5 cursor-pointer ${
            flagMode ? 'bg-amber-400 text-[#0F172A]' : 'bg-white/15 text-white'
          }`}
        >
          <Flag className="w-3.5 h-3.5" />
          {flagMode ? 'Flagging Active' : 'Switch to Flag Mode'}
        </button>
        <div
          className="grid gap-1 w-full max-w-[300px] flip-3d-board p-2 rounded-2xl bg-black/40 border border-white/15"
          style={{ gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))` }}
        >
          {cells.map((c, i) => (
            <button
              key={i}
              type="button"
              onClick={() => reveal(i)}
              className={`aspect-square rounded-lg font-mono text-xs font-black border cursor-pointer ${
                c.revealed
                  ? c.mine
                    ? 'bg-rose-600 border-rose-400 text-white'
                    : 'bg-white/18 border-white/10 text-white'
                  : 'bg-white/10 border-white/20 text-amber-300 flip-3d-key'
              }`}
            >
              {c.revealed ? (c.mine ? '💣' : c.adj || '') : c.flagged ? '🚩' : ''}
            </button>
          ))}
        </div>
      </div>
    </FlipGameShell>
  );
}

// ============================================================================
// 8 & 9. TILE SLIDE PUZZLES (3x3 & 4x4)
// ============================================================================
function TileSlideGame({
  game,
  isActive,
  onReward,
  onNextCard,
  onGameActiveChange,
  size,
}: EngineProps & { size: number }) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [tiles, setTiles] = useState<number[]>([]);
  const [moves, setMoves] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));

  const start = () => {
    const arr = Array.from({ length: size * size }, (_, i) => (i + 1) % (size * size));
    let empty = arr.length - 1;
    // Perform 80 valid legal random slides so puzzle is 100% solvable!
    for (let s = 0; s < 80; s += 1) {
      const r = Math.floor(empty / size);
      const c = empty % size;
      const nbs: number[] = [];
      if (r > 0) nbs.push((r - 1) * size + c);
      if (r < size - 1) nbs.push((r + 1) * size + c);
      if (c > 0) nbs.push(r * size + c - 1);
      if (c < size - 1) nbs.push(r * size + c + 1);
      const pick = nbs[Math.floor(Math.random() * nbs.length)];
      [arr[empty], arr[pick]] = [arr[pick], arr[empty]];
      empty = pick;
    }
    setTiles(arr);
    setMoves(0);
    setPhase('playing');
  };

  const tapTile = (idx: number) => {
    if (phase !== 'playing') return;
    const empty = tiles.indexOf(0);
    const r1 = Math.floor(idx / size);
    const c1 = idx % size;
    const r2 = Math.floor(empty / size);
    const c2 = empty % size;
    if (Math.abs(r1 - r2) + Math.abs(c1 - c2) !== 1) return;
    const next = [...tiles];
    [next[idx], next[empty]] = [next[empty], next[idx]];
    const nm = moves + 1;
    setTiles(next);
    setMoves(nm);
    playFlipSfx('tick');
    if (next.every((v, i) => v === (i + 1) % (size * size))) {
      const pts = Math.max(40, 220 - nm * 3);
      setBest(saveFlipGameBest(game.id, pts));
      setPhase('over');
      playFlipSfx('win');
      onReward(`${game.title} in ${nm}!`, 60);
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={moves}
      best={best}
      statusText={`Arrange 1..${size * size - 1} in order`}
      isActive={isActive}
      onStart={start}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
      overTitle="Puzzle Solved!"
    >
      <div className="flex-1 flex items-center justify-center p-4">
        <div
          className="grid gap-2 w-full max-w-[290px] flip-3d-board p-2.5 rounded-2xl bg-black/45 border border-white/15"
          style={{ gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))` }}
        >
          {tiles.map((v, i) => (
            <button
              key={i}
              type="button"
              onClick={() => v !== 0 && tapTile(i)}
              className={`aspect-square rounded-2xl font-mono text-xl font-black transition-all ${
                v === 0
                  ? 'bg-black/30'
                  : 'bg-white/18 hover:bg-white/25 border border-white/30 text-white cursor-pointer flip-3d-key'
              }`}
            >
              {v || ''}
            </button>
          ))}
        </div>
      </div>
    </FlipGameShell>
  );
}

// ============================================================================
// 10 & 11. LIGHTS OUT (CROSS 5x5) & ROW-COL CIRCUIT (4x4)
// ============================================================================
function LightsOutGame({
  game,
  isActive,
  onReward,
  onNextCard,
  onGameActiveChange,
  mode,
  size,
}: EngineProps & { mode: 'cross' | 'rowcol'; size: number }) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [lit, setLit] = useState<boolean[]>([]);
  const [moves, setMoves] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));

  const toggle = (arr: boolean[], idx: number) => {
    const r = Math.floor(idx / size);
    const c = idx % size;
    if (mode === 'cross') {
      [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]].forEach(([dr, dc]) => {
        const nr = r + dr;
        const nc = c + dc;
        if (nr >= 0 && nr < size && nc >= 0 && nc < size) {
          arr[nr * size + nc] = !arr[nr * size + nc];
        }
      });
    } else {
      for (let i = 0; i < size; i += 1) {
        arr[r * size + i] = !arr[r * size + i];
        if (i !== r) arr[i * size + c] = !arr[i * size + c];
      }
    }
  };

  const start = () => {
    const arr = Array(size * size).fill(false);
    for (let k = 0; k < 6; k += 1) toggle(arr, Math.floor(Math.random() * arr.length));
    if (arr.every((v) => !v)) toggle(arr, 0);
    setLit(arr);
    setMoves(0);
    setPhase('playing');
  };

  const tap = (idx: number) => {
    if (phase !== 'playing') return;
    const next = [...lit];
    toggle(next, idx);
    const nm = moves + 1;
    setLit(next);
    setMoves(nm);
    playFlipSfx('tick');
    if (next.every((v) => !v)) {
      const pts = Math.max(40, 200 - nm * 10);
      setBest(saveFlipGameBest(game.id, pts));
      setPhase('over');
      playFlipSfx('win');
      onReward(`${game.title} Cleared!`, 55);
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={moves}
      best={best}
      statusText="Turn every lit bulb dark"
      isActive={isActive}
      onStart={start}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
      overTitle="All Bulbs Dark!"
    >
      <div className="flex-1 flex items-center justify-center p-4">
        <div
          className="grid gap-2 w-full max-w-[290px] flip-3d-board p-2.5 rounded-2xl bg-black/45 border border-white/15"
          style={{ gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))` }}
        >
          {lit.map((on, i) => (
            <button
              key={i}
              type="button"
              onClick={() => tap(i)}
              className={`aspect-square rounded-2xl border cursor-pointer flip-3d-key ${
                on
                  ? 'bg-amber-400 border-amber-200 shadow-[0_0_20px_rgba(250,204,21,0.65)]'
                  : 'bg-white/8 border-white/15'
              }`}
            />
          ))}
        </div>
      </div>
    </FlipGameShell>
  );
}

// ============================================================================
// 12. OTHELLO 6x6
// ============================================================================
function getOthelloFlips(b: number[], r: number, c: number, player: number): number[] {
  if (b[r * 6 + c] !== 0) return [];
  const opp = player === 1 ? 2 : 1;
  const flips: number[] = [];
  for (let dr = -1; dr <= 1; dr += 1) {
    for (let dc = -1; dc <= 1; dc += 1) {
      if (dr === 0 && dc === 0) continue;
      const line: number[] = [];
      let nr = r + dr;
      let nc = c + dc;
      while (nr >= 0 && nr < 6 && nc >= 0 && nc < 6 && b[nr * 6 + nc] === opp) {
        line.push(nr * 6 + nc);
        nr += dr;
        nc += dc;
      }
      if (line.length > 0 && nr >= 0 && nr < 6 && nc >= 0 && nc < 6 && b[nr * 6 + nc] === player) {
        flips.push(...line);
      }
    }
  }
  return flips;
}

function Othello6Game({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [board, setBoard] = useState<number[]>(() => Array(36).fill(0));
  const [score, setScore] = useState(2);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));

  const start = () => {
    const b = Array(36).fill(0);
    b[2 * 6 + 2] = 2; b[2 * 6 + 3] = 1;
    b[3 * 6 + 2] = 1; b[3 * 6 + 3] = 2;
    setBoard(b);
    setScore(2);
    setPhase('playing');
  };

  const validMoves = (b: number[], player: number) =>
    b.map((_, i) => i).filter((i) => getOthelloFlips(b, Math.floor(i / 6), i % 6, player).length > 0);

  const tap = (idx: number) => {
    if (phase !== 'playing') return;
    const flips = getOthelloFlips(board, Math.floor(idx / 6), idx % 6, 1);
    if (flips.length === 0) return;
    const next = [...board];
    next[idx] = 1;
    flips.forEach((f) => { next[f] = 1; });
    playFlipSfx('pop');

    // Bot moves (loops automatically if player has no legal moves and bot still does)
    do {
      const botMoves = validMoves(next, 2);
      if (botMoves.length === 0) break;
      botMoves.sort(
        (a, b) =>
          getOthelloFlips(next, Math.floor(b / 6), b % 6, 2).length -
          getOthelloFlips(next, Math.floor(a / 6), a % 6, 2).length,
      );
      const bm = botMoves[0];
      const bf = getOthelloFlips(next, Math.floor(bm / 6), bm % 6, 2);
      next[bm] = 2;
      bf.forEach((f) => { next[f] = 2; });
    } while (validMoves(next, 1).length === 0 && validMoves(next, 2).length > 0);

    setBoard(next);
    const mine = next.filter((v) => v === 1).length;
    setScore(mine * 10);
    if (validMoves(next, 1).length === 0 && validMoves(next, 2).length === 0) {
      const oppCount = next.filter((v) => v === 2).length;
      const finalScore = mine * 10 + (mine > oppCount ? 80 : 0);
      setScore(finalScore);
      setBest(saveFlipGameBest(game.id, finalScore));
      setPhase('over');
      if (mine > oppCount) {
        playFlipSfx('win');
        onReward('Othello 6×6 Win!', 60);
      } else {
        playFlipSfx('fail');
      }
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText="Place emerald discs to flank & flip white"
      isActive={isActive}
      onStart={start}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div className="flex-1 flex items-center justify-center p-4">
        <div className="grid grid-cols-6 gap-1.5 w-full max-w-[300px] p-2.5 rounded-2xl bg-[#0F5132] border border-white/25 flip-3d-board">
          {board.map((v, i) => {
            const legal = getOthelloFlips(board, Math.floor(i / 6), i % 6, 1).length > 0;
            return (
              <button
                key={i}
                type="button"
                onClick={() => tap(i)}
                className="aspect-square rounded-lg bg-emerald-900/75 border border-white/15 flex items-center justify-center cursor-pointer shadow-[inset_0_2px_4px_rgba(0,0,0,0.45)]"
              >
                {v === 1 && <span className="w-7 h-7 rounded-full bg-emerald-400 flip-3d-sphere" />}
                {v === 2 && <span className="w-7 h-7 rounded-full bg-slate-100 flip-3d-sphere" />}
                {v === 0 && legal && <span className="w-2.5 h-2.5 rounded-full bg-white/40" />}
              </button>
            );
          })}
        </div>
      </div>
    </FlipGameShell>
  );
}

// ============================================================================
// 13. GOMOKU 5-IN-A-ROW (8x8)
// ============================================================================
function Gomoku8Game({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const SIZE = 8;
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [board, setBoard] = useState<Array<'X' | 'O' | null>>(() => Array(SIZE * SIZE).fill(null));
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));

  const start = () => {
    setBoard(Array(SIZE * SIZE).fill(null));
    setScore(0);
    setPhase('playing');
  };

  const tap = (idx: number) => {
    if (phase !== 'playing' || board[idx]) return;
    const next = [...board];
    next[idx] = 'X';
    playFlipSfx('tick');
    if (checkLineWinner(next, SIZE, 5) === 'X') {
      const ns = score + 120;
      setBoard(next);
      setScore(ns);
      setBest(saveFlipGameBest(game.id, ns));
      playFlipSfx('win');
      setPhase('over');
      onReward('Five in a Row!', 65);
      return;
    }
    const empties = next.map((v, i) => (v === null ? i : -1)).filter((i) => i >= 0);
    if (empties.length === 0) { setBoard(next); setPhase('over'); return; }
    // Pick empty adjacent to recent stones if available
    const near = empties.filter((i) => {
      const r = Math.floor(i / SIZE);
      const c = i % SIZE;
      return [-1, 0, 1].some((dr) =>
        [-1, 0, 1].some((dc) => {
          const nr = r + dr; const nc = c + dc;
          return nr >= 0 && nr < SIZE && nc >= 0 && nc < SIZE && next[nr * SIZE + nc] !== null;
        }),
      );
    });
    const pick = (near.length > 0 ? near : empties)[Math.floor(Math.random() * (near.length || empties.length))];
    next[pick] = 'O';
    setBoard(next);
    if (checkLineWinner(next, SIZE, 5) === 'O') {
      playFlipSfx('fail');
      setPhase('over');
    } else {
      setScore((s) => s + 10);
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText="Link 5 orange stones in any direction"
      isActive={isActive}
      onStart={start}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div className="flex-1 flex items-center justify-center p-3">
        <div className="grid grid-cols-8 gap-1 w-full max-w-[310px] p-2.5 rounded-2xl bg-amber-950/75 border border-white/20 flip-3d-board">
          {board.map((cell, i) => (
            <button
              key={i}
              type="button"
              onClick={() => tap(i)}
              className="aspect-square rounded-md bg-white/8 border border-white/12 flex items-center justify-center cursor-pointer"
            >
              {cell === 'X' && <span className="w-5 h-5 rounded-full bg-[#FF5C35] flip-3d-sphere" />}
              {cell === 'O' && <span className="w-5 h-5 rounded-full bg-sky-400 flip-3d-sphere" />}
            </button>
          ))}
        </div>
      </div>
    </FlipGameShell>
  );
}

// ============================================================================
// 14. NIM MATCHSTICKS
// ============================================================================
function NimStonesGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [stones, setStones] = useState(15);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [msg, setMsg] = useState('Take the LAST token to win!');
  const [botThinking, setBotThinking] = useState(false);
  const botTimerRef = useRef<number | null>(null);

  const clearBotTimer = useCallback(() => {
    if (botTimerRef.current !== null) {
      window.clearTimeout(botTimerRef.current);
      botTimerRef.current = null;
    }
    setBotThinking(false);
  }, []);

  useEffect(() => clearBotTimer, [clearBotTimer]);

  const start = () => {
    clearBotTimer();
    setStones(15);
    setScore(0);
    setMsg('Take 1, 2, or 3 tokens');
    setPhase('playing');
  };

  const take = (n: number) => {
    if (phase !== 'playing' || botThinking || n > stones) return;
    const rem = Math.max(0, stones - n);
    setStones(rem);
    playFlipSfx('tick');
    if (rem === 0) {
      const ns = score + 100;
      setScore(ns);
      setBest(saveFlipGameBest(game.id, ns));
      setPhase('over');
      playFlipSfx('win');
      onReward('Nim Strategy Win!', 50);
      return;
    }
    const bot = rem % 4 === 0 ? 1 + Math.floor(Math.random() * Math.min(3, rem)) : rem % 4;
    setBotThinking(true);
    clearBotTimer();
    setBotThinking(true);
    botTimerRef.current = window.setTimeout(() => {
      botTimerRef.current = null;
      setBotThinking(false);
      const after = Math.max(0, rem - bot);
      setStones(after);
      setMsg(`Bot took ${bot} (${after} left)`);
      if (after === 0) {
        playFlipSfx('fail');
        setPhase('over');
      }
    }, 320);
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={msg}
      isActive={isActive}
      onStart={start}
      onExit={() => {
        clearBotTimer();
        setPhase('idle');
      }}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div className="flex-1 flex flex-col items-center justify-between p-5 text-center">
        <p className="font-mono text-4xl font-black text-amber-300">{stones} left</p>
        <div className="flex flex-wrap justify-center gap-2 max-w-[260px]">
          {Array.from({ length: stones }, (_, i) => (
            <span key={i} className="w-6 h-6 rounded-full bg-amber-400 flip-3d-sphere" />
          ))}
        </div>
        <div className="grid grid-cols-3 gap-2.5 w-full max-w-[280px]">
          {[1, 2, 3].map((n) => (
            <button
              key={n}
              type="button"
              disabled={botThinking || n > stones}
              onClick={() => take(n)}
              className="min-h-[48px] rounded-2xl bg-white text-[#0F172A] font-black text-sm disabled:opacity-30 cursor-pointer flip-3d-key flip-3d-key-light"
            >
              Take {n}
            </button>
          ))}
        </div>
      </div>
    </FlipGameShell>
  );
}

// ============================================================================
// 15. FLEET RADAR (BATTLESHIP 6x6)
// ============================================================================
function BattleshipRadarGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [ships, setShips] = useState<Set<number>>(new Set());
  const [shots, setShots] = useState<Set<number>>(new Set());
  const [ammo, setAmmo] = useState(18);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));

  const start = () => {
    const s = new Set<number>();
    while (s.size < 6) s.add(Math.floor(Math.random() * 36));
    setShips(s);
    setShots(new Set());
    setAmmo(18);
    setScore(0);
    setPhase('playing');
  };

  const fire = (idx: number) => {
    if (phase !== 'playing' || shots.has(idx) || ammo <= 0) return;
    const ns = new Set(shots);
    ns.add(idx);
    setShots(ns);
    const na = ammo - 1;
    setAmmo(na);
    const hit = ships.has(idx);
    const hitsTotal = [...ships].filter((p) => ns.has(p)).length;
    if (hit) {
      playFlipSfx('boom');
      hapticTap('medium');
      setScore(hitsTotal * 25);
    } else {
      playFlipSfx('tick');
    }
    if (hitsTotal >= ships.size) {
      const total = hitsTotal * 25 + na * 10;
      setScore(total);
      setBest(saveFlipGameBest(game.id, total));
      setPhase('over');
      playFlipSfx('win');
      onReward('Fleet Sunk!', 60);
    } else if (na === 0) {
      setBest(saveFlipGameBest(game.id, hitsTotal * 25));
      setPhase('over');
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={`Targets left: ${ships.size - [...ships].filter((p) => shots.has(p)).length} · Ammo ${ammo}`}
      isActive={isActive}
      onStart={start}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div className="flex-1 flex items-center justify-center p-4">
        <div className="grid grid-cols-6 gap-1.5 w-full max-w-[300px] flip-3d-board p-2.5 rounded-2xl bg-[#041022] border border-sky-400/25">
          {Array.from({ length: 36 }, (_, i) => {
            const shot = shots.has(i);
            const hit = shot && ships.has(i);
            return (
              <button
                key={i}
                type="button"
                onClick={() => fire(i)}
                className={`aspect-square rounded-xl border text-base font-bold cursor-pointer flip-3d-key ${
                  hit
                    ? 'bg-rose-500 border-rose-300 text-white'
                    : shot
                      ? 'bg-white/5 border-white/10 text-white/40'
                      : 'bg-sky-500/22 border-sky-400/35 hover:bg-sky-500/38'
                }`}
              >
                {hit ? '💥' : shot ? '•' : ''}
              </button>
            );
          })}
        </div>
      </div>
    </FlipGameShell>
  );
}

// ============================================================================
// 16. PIPE LINK 5x5
// ============================================================================
function PipeLinkGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  // Simple solvable path across row 2 or bent path: players rotate segments along middle rows to align horizontal flow!
  const [rots, setRots] = useState<number[]>([]);
  const [moves, setMoves] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));

  const start = () => {
    setRots(Array.from({ length: 16 }, () => Math.floor(Math.random() * 4)));
    setMoves(0);
    setPhase('playing');
  };

  const rotate = (i: number) => {
    if (phase !== 'playing') return;
    const next = [...rots];
    next[i] = (next[i] + 1) % 4;
    const nm = moves + 1;
    setRots(next);
    setMoves(nm);
    playFlipSfx('tick');
    // Win when all 4 pipes in ANY single row align horizontally (rot % 2 === 0)
    const rowWon = [0, 1, 2, 3].some((r) => [0, 1, 2, 3].every((c) => next[r * 4 + c] % 2 === 0));
    if (rowWon) {
      const pts = Math.max(40, 160 - nm * 8);
      setBest(saveFlipGameBest(game.id, pts));
      setPhase('over');
      playFlipSfx('win');
      onReward('Circuit Linked!', 50);
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={moves}
      best={best}
      statusText="Align any complete horizontal row of conduits"
      isActive={isActive}
      onStart={start}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
      overTitle="Power Connected!"
    >
      <div className="flex-1 flex items-center justify-center p-5">
        <div className="grid grid-cols-4 gap-2 w-full max-w-[270px] flip-3d-board p-2.5 rounded-2xl bg-black/45 border border-white/15">
          {rots.map((rot, i) => (
            <button
              key={i}
              type="button"
              onClick={() => rotate(i)}
              className="aspect-square rounded-2xl bg-white/12 border border-white/25 flex items-center justify-center cursor-pointer flip-3d-key"
            >
              <div
                className={`w-full h-3 rounded-full transition-transform ${
                  rot % 2 === 0 ? 'bg-cyan-400 shadow-[0_0_12px_#22D3EE]' : 'bg-white/40'
                }`}
                style={{ transform: `rotate(${rot * 90}deg)` }}
              />
            </button>
          ))}
        </div>
      </div>
    </FlipGameShell>
  );
}

// ============================================================================
// 17. SOKOBAN CRATE PUSHER (6x6)
// ============================================================================
function SokobanGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [player, setPlayer] = useState({ r: 1, c: 1 });
  const [crates, setCrates] = useState<Array<{ r: number; c: number }>>([{ r: 2, c: 2 }, { r: 3, c: 2 }]);
  const goals = [{ r: 4, c: 4 }, { r: 2, c: 4 }];
  const [moves, setMoves] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));

  const start = () => {
    setPlayer({ r: 1, c: 1 });
    setCrates([{ r: 2, c: 2 }, { r: 3, c: 2 }]);
    setMoves(0);
    setPhase('playing');
  };

  const step = useCallback((dr: number, dc: number) => {
    if (phase !== 'playing') return;
    const nr = player.r + dr;
    const nc = player.c + dc;
    if (nr < 0 || nr >= 6 || nc < 0 || nc >= 6) return;
    const crateIdx = crates.findIndex((cr) => cr.r === nr && cr.c === nc);
    let nextCrates = crates;
    if (crateIdx >= 0) {
      const cr2 = nr + dr;
      const cc2 = nc + dc;
      if (cr2 < 0 || cr2 >= 6 || cc2 < 0 || cc2 >= 6) return;
      if (crates.some((o) => o.r === cr2 && o.c === cc2)) return;
      nextCrates = crates.map((o, idx) => (idx === crateIdx ? { r: cr2, c: cc2 } : o));
      setCrates(nextCrates);
      playFlipSfx('pop');
    } else {
      playFlipSfx('tick');
    }
    setPlayer({ r: nr, c: nc });
    const nm = moves + 1;
    setMoves(nm);
    const solved = goals.every((g) => nextCrates.some((c) => c.r === g.r && c.c === g.c));
    if (solved) {
      const pts = Math.max(50, 180 - nm * 4);
      setBest(saveFlipGameBest(game.id, pts));
      setPhase('over');
      playFlipSfx('win');
      onReward('Warehouse Cleared!', 55);
    }
  }, [phase, player, crates, moves, goals, game.id, onReward]);

  useEffect(() => {
    if (phase !== 'playing' || !isActive) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a') { e.preventDefault(); step(0, -1); }
      if (e.key === 'ArrowRight' || e.key === 'd') { e.preventDefault(); step(0, 1); }
      if (e.key === 'ArrowUp' || e.key === 'w') { e.preventDefault(); step(-1, 0); }
      if (e.key === 'ArrowDown' || e.key === 's') { e.preventDefault(); step(1, 0); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, isActive, step]);

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={moves}
      best={best}
      statusText="Push yellow crates onto green targets"
      isActive={isActive}
      onStart={start}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
      overTitle="Crates Docked!"
    >
      <div className="flex-1 flex flex-col items-center justify-between p-3 gap-2">
        <div className="grid grid-cols-6 gap-1 w-full max-w-[260px] flip-3d-board p-2 rounded-2xl bg-black/45 border border-white/15">
          {Array.from({ length: 36 }, (_, idx) => {
            const r = Math.floor(idx / 6);
            const c = idx % 6;
            const isGoal = goals.some((g) => g.r === r && g.c === c);
            const isCrate = crates.some((cr) => cr.r === r && cr.c === c);
            const isMe = player.r === r && player.c === c;
            return (
              <div
                key={idx}
                className={`aspect-square rounded-lg border flex items-center justify-center text-base ${
                  isGoal ? 'bg-emerald-500/25 border-emerald-400/50' : 'bg-white/8 border-white/10'
                }`}
              >
                {isMe ? '🤖' : isCrate ? '📦' : isGoal ? '◎' : ''}
              </div>
            );
          })}
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => step(0, -1)} className="w-11 h-11 rounded-xl bg-white/15 font-black text-white cursor-pointer flip-3d-key">←</button>
          <button type="button" onClick={() => step(-1, 0)} className="w-11 h-11 rounded-xl bg-white/15 font-black text-white cursor-pointer flip-3d-key">↑</button>
          <button type="button" onClick={() => step(1, 0)} className="w-11 h-11 rounded-xl bg-white/15 font-black text-white cursor-pointer flip-3d-key">↓</button>
          <button type="button" onClick={() => step(0, 1)} className="w-11 h-11 rounded-xl bg-white/15 font-black text-white cursor-pointer flip-3d-key">→</button>
          <button type="button" onClick={start} aria-label="Reset Sokoban" className="w-11 h-11 rounded-xl bg-white/15 text-white flex items-center justify-center cursor-pointer flip-3d-key">
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </div>
    </FlipGameShell>
  );
}

// ============================================================================
// 18. NONOGRAM PICROSS 5x5
// ============================================================================
const NONOGRAM_TARGET = [
  0, 1, 1, 1, 0,
  1, 1, 0, 1, 1,
  1, 1, 1, 1, 1,
  0, 1, 1, 1, 0,
  0, 0, 1, 0, 0,
]; // Heart pixel art!

function runLengths(vals: number[]): string {
  const out: number[] = [];
  let cur = 0;
  for (const v of vals) {
    if (v === 1) cur += 1;
    else if (cur > 0) { out.push(cur); cur = 0; }
  }
  if (cur > 0) out.push(cur);
  return out.length ? out.join(' ') : '0';
}

function Nonogram5Game({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [grid, setGrid] = useState<number[]>(() => Array(25).fill(0));
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));

  const start = () => {
    setGrid(Array(25).fill(0));
    setScore(0);
    setPhase('playing');
  };

  const toggle = (i: number) => {
    if (phase !== 'playing') return;
    const next = [...grid];
    next[i] = next[i] ? 0 : 1;
    setGrid(next);
    playFlipSfx('tick');
    if (next.every((v, idx) => v === NONOGRAM_TARGET[idx])) {
      setScore(120);
      setBest(saveFlipGameBest(game.id, 120));
      setPhase('over');
      playFlipSfx('win');
      onReward('Picross Solved!', 55);
    }
  };

  const rowClues = [0, 1, 2, 3, 4].map((r) => runLengths(NONOGRAM_TARGET.slice(r * 5, r * 5 + 5)));
  const colClues = [0, 1, 2, 3, 4].map((c) => runLengths([0, 1, 2, 3, 4].map((r) => NONOGRAM_TARGET[r * 5 + c])));

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText="Paint cells matching row/column run counts"
      isActive={isActive}
      onStart={start}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
      overTitle="Pixel Art Revealed!"
    >
      <div className="flex-1 flex flex-col items-center justify-center p-4">
        <div className="grid grid-cols-6 gap-1 w-full max-w-[280px] items-center flip-3d-board p-2.5 rounded-2xl bg-black/45 border border-white/15">
          <div />
          {colClues.map((cl, i) => (
            <div key={i} className="text-center font-mono text-[10px] font-bold text-pink-300 leading-tight">
              {cl}
            </div>
          ))}
          {[0, 1, 2, 3, 4].map((r) => (
            <div key={r} className="contents">
              <div className="text-right pr-1 font-mono text-[10px] font-bold text-pink-300">
                {rowClues[r]}
              </div>
              {[0, 1, 2, 3, 4].map((c) => {
                const idx = r * 5 + c;
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => toggle(idx)}
                    className={`aspect-square rounded-lg border cursor-pointer flip-3d-key ${
                      grid[idx] ? 'bg-pink-500 border-pink-300' : 'bg-white/10 border-white/15'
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

// ============================================================================
// 19. KNIGHT'S TOUR 5x5
// ============================================================================
function KnightsTourGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [visited, setVisited] = useState<number[]>([0]);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));

  const start = () => {
    setVisited([0]);
    setPhase('playing');
  };

  const curr = visited[visited.length - 1];
  const isLegal = (idx: number) => {
    if (visited.includes(idx)) return false;
    const dr = Math.abs(Math.floor(curr / 5) - Math.floor(idx / 5));
    const dc = Math.abs((curr % 5) - (idx % 5));
    return (dr === 2 && dc === 1) || (dr === 1 && dc === 2);
  };

  const tap = (idx: number) => {
    if (phase !== 'playing' || !isLegal(idx)) return;
    const next = [...visited, idx];
    setVisited(next);
    setBest(saveFlipGameBest(game.id, next.length * 10));
    playFlipSfx('pop');
    const anyLeft = Array.from({ length: 25 }, (_, i) => i).some((i) => {
      if (next.includes(i)) return false;
      const dr = Math.abs(Math.floor(idx / 5) - Math.floor(i / 5));
      const dc = Math.abs((idx % 5) - (i % 5));
      return (dr === 2 && dc === 1) || (dr === 1 && dc === 2);
    });
    if (!anyLeft || next.length === 25) {
      setPhase('over');
      if (next.length >= 18) {
        playFlipSfx('win');
        onReward(`Knight Tour ${next.length}/25!`, Math.min(70, next.length * 3));
      }
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={visited.length * 10}
      best={best}
      statusText={`Visited ${visited.length}/25 · Jump in L-shapes`}
      isActive={isActive}
      onStart={start}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div className="flex-1 flex items-center justify-center p-4">
        <div className="grid grid-cols-5 gap-1.5 w-full max-w-[290px] flip-3d-board p-2.5 rounded-2xl bg-black/45 border border-white/15">
          {Array.from({ length: 25 }, (_, i) => {
            const isCurr = i === curr;
            const seen = visited.includes(i);
            const legal = isLegal(i);
            return (
              <button
                key={i}
                type="button"
                onClick={() => tap(i)}
                className={`aspect-square rounded-xl border text-base font-black flex items-center justify-center cursor-pointer flip-3d-key ${
                  isCurr
                    ? 'bg-indigo-500 border-white text-white'
                    : seen
                      ? 'bg-white/20 border-white/15 text-white/40'
                      : legal
                        ? 'bg-emerald-500/25 border-emerald-400 text-emerald-300'
                        : 'bg-white/5 border-white/10'
                }`}
              >
                {isCurr ? '♞' : seen ? visited.indexOf(i) + 1 : legal ? '•' : ''}
              </button>
            );
          })}
        </div>
      </div>
    </FlipGameShell>
  );
}

// ============================================================================
// 20. PEG SOLITAIRE 5x5
// ============================================================================
function PegSolitaireGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [pegs, setPegs] = useState<boolean[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));

  const start = () => {
    const arr = Array(25).fill(true);
    arr[12] = false; // Empty center
    setPegs(arr);
    setSel(null);
    setScore(0);
    setPhase('playing');
  };

  const tap = (idx: number) => {
    if (phase !== 'playing') return;
    if (pegs[idx]) {
      setSel(sel === idx ? null : idx);
      playFlipSfx('tick');
      return;
    }
    if (sel === null) return;
    const r1 = Math.floor(sel / 5); const c1 = sel % 5;
    const r2 = Math.floor(idx / 5); const c2 = idx % 5;
    if ((Math.abs(r1 - r2) === 2 && c1 === c2) || (Math.abs(c1 - c2) === 2 && r1 === r2)) {
      const mid = ((r1 + r2) / 2) * 5 + (c1 + c2) / 2;
      if (pegs[mid]) {
        const next = [...pegs];
        next[sel] = false;
        next[mid] = false;
        next[idx] = true;
        setPegs(next);
        setSel(null);
        const ns = score + 15;
        setScore(ns);
        setBest(saveFlipGameBest(game.id, ns));
        playFlipSfx('pop');
        if (next.filter(Boolean).length <= 1) {
          setPhase('over');
          playFlipSfx('win');
          onReward('Solo Peg Master!', 75);
        }
      }
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={`Pegs left: ${pegs.filter(Boolean).length} · Jump over neighbors`}
      isActive={isActive}
      onStart={start}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div className="flex-1 flex flex-col items-center justify-center p-4 gap-3">
        <div className="grid grid-cols-5 gap-2 w-full max-w-[270px] flip-3d-board p-3 rounded-2xl bg-black/45 border border-white/15">
          {pegs.map((has, i) => (
            <button
              key={i}
              type="button"
              onClick={() => tap(i)}
              className={`aspect-square rounded-full border flex items-center justify-center cursor-pointer ${
                has
                  ? sel === i
                    ? 'bg-[#FF5C35] border-white scale-110 flip-3d-sphere'
                    : 'bg-rose-400 border-rose-200 flip-3d-sphere'
                  : 'bg-white/10 border-white/20 shadow-[inset_0_2px_5px_rgba(0,0,0,0.75)]'
              }`}
            />
          ))}
        </div>
        <button
          type="button"
          onClick={() => {
            setBest(saveFlipGameBest(game.id, score));
            setPhase('over');
          }}
          className="text-xs font-bold text-white/60 hover:text-white cursor-pointer"
        >
          Finish &amp; Bank Score
        </button>
      </div>
    </FlipGameShell>
  );
}
