import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw, Share2, Sparkles, Trophy, Undo2 } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { playMergeChord, playVictoryFanfare } from '../../lib/arenaAudio';
import { hapticTap } from '../../lib/haptics';
import {
  type ArenaStats,
  awardArenaProgress,
  type SubmitArenaRunResponse,
  submitArenaRunToServer,
} from '../../services/arenaService';
import { createPost } from '../../services/campuslyService';

interface Campus2048GameProps {
  stats: ArenaStats;
  onStatsUpdated: (next: ArenaStats) => void;
  onRunSubmitted?: (res: SubmitArenaRunResponse) => void;
}

type Grid = number[][];
type Direction = 'up' | 'down' | 'left' | 'right';

const TIER_LABELS: Record<number, string> = {
  2: 'Nap',
  4: 'Coffee',
  8: 'Notes',
  16: 'Quiz',
  32: 'Lab',
  64: 'Midterm',
  128: 'Project',
  256: 'All-Night',
  512: 'Intern',
  1024: 'Grad',
  2048: 'Legend',
  4096: 'Dean',
};

const MILESTONE_TILES = [64, 128, 256, 512, 1024, 2048];

const TIER_STYLES: Record<number, string> = {
  0: 'bg-slate-200/70 dark:bg-white/[0.04] text-transparent',
  2: 'bg-white dark:bg-[#1E263A] text-[#0F172A] dark:text-slate-100 border border-slate-900/[0.07] dark:border-white/[0.08]',
  4: 'bg-[#EEF2FF] dark:bg-[#232B47] text-indigo-900 dark:text-indigo-100 border border-indigo-500/15',
  8: 'bg-[#FFE8DF] dark:bg-[#3A211A] text-[#C83717] dark:text-[#FF9D82]',
  16: 'bg-[#FF9F7A] text-white',
  32: 'bg-[#FF7349] text-white',
  64: 'bg-[#FF5136] text-white',
  128: 'bg-[#4F6AF5] text-white',
  256: 'bg-[#3653E8] text-white',
  512: 'bg-[#7C3AED] text-white',
  1024: 'bg-[#0D9488] text-white',
  2048: 'bg-gradient-to-br from-[#FF5C35] via-[#F59E0B] to-[#1A63F5] text-white shadow-lg shadow-[#FF5C35]/30',
};

function createEmptyGrid(): Grid {
  return Array.from({ length: 4 }, () => [0, 0, 0, 0]);
}

function cloneGrid(grid: Grid): Grid {
  return grid.map((row) => [...row]);
}

function spawnTile(grid: Grid): { grid: Grid; spawnedAt: [number, number] | null } {
  const empty: Array<[number, number]> = [];
  for (let r = 0; r < 4; r += 1) {
    for (let c = 0; c < 4; c += 1) {
      if (grid[r][c] === 0) empty.push([r, c]);
    }
  }
  if (empty.length === 0) return { grid, spawnedAt: null };
  const [r, c] = empty[Math.floor(Math.random() * empty.length)];
  const next = cloneGrid(grid);
  next[r][c] = Math.random() < 0.88 ? 2 : 4;
  return { grid: next, spawnedAt: [r, c] };
}

function makeInitialGrid(): Grid {
  const first = spawnTile(createEmptyGrid()).grid;
  return spawnTile(first).grid;
}

function slideRowLeft(row: number[]): { row: number[]; gained: number; highestMerge: number; mergedCols: number[] } {
  const nonZero = row.filter((v) => v !== 0);
  const out: number[] = [];
  const mergedCols: number[] = [];
  let gained = 0;
  let highestMerge = 0;

  let i = 0;
  while (i < nonZero.length) {
    if (i + 1 < nonZero.length && nonZero[i] === nonZero[i + 1]) {
      const merged = nonZero[i] * 2;
      mergedCols.push(out.length);
      out.push(merged);
      gained += merged;
      if (merged > highestMerge) highestMerge = merged;
      i += 2;
    } else {
      out.push(nonZero[i]);
      i += 1;
    }
  }
  while (out.length < 4) out.push(0);
  return { row: out, gained, highestMerge, mergedCols };
}

function gridsEqual(a: Grid, b: Grid): boolean {
  for (let r = 0; r < 4; r += 1) {
    for (let c = 0; c < 4; c += 1) {
      if (a[r][c] !== b[r][c]) return false;
    }
  }
  return true;
}

function hasMovesAvailable(grid: Grid): boolean {
  for (let r = 0; r < 4; r += 1) {
    for (let c = 0; c < 4; c += 1) {
      if (grid[r][c] === 0) return true;
      if (r < 3 && grid[r][c] === grid[r + 1][c]) return true;
      if (c < 3 && grid[r][c] === grid[r][c + 1]) return true;
    }
  }
  return false;
}

function getMaxTile(grid: Grid): number {
  let max = 0;
  for (let r = 0; r < 4; r += 1) {
    for (let c = 0; c < 4; c += 1) {
      if (grid[r][c] > max) max = grid[r][c];
    }
  }
  return max;
}

export function Campus2048Game({ stats, onStatsUpdated, onRunSubmitted }: Campus2048GameProps) {
  const { profile } = useAuth();
  const uid = profile?.uid || 'guest';

  const [grid, setGrid] = useState<Grid>(() => makeInitialGrid());
  const [score, setScore] = useState(0);
  const [undosLeft, setUndosLeft] = useState(3);
  const [history, setHistory] = useState<Array<{ grid: Grid; score: number }>>([]);
  const [poppedKey, setPoppedKey] = useState<string | null>(null);
  const [scoreBurst, setScoreBurst] = useState<{ id: number; amount: number } | null>(null);
  const [milestoneNotice, setMilestoneNotice] = useState<string | null>(null);
  const [won2048, setWon2048] = useState(false);
  const [keepPlayingAfterWin, setKeepPlayingAfterWin] = useState(false);
  const [gameOver, setGameOver] = useState(false);
  const [newPbRun, setNewPbRun] = useState(false);
  const [shareMsg, setShareMsg] = useState<string | null>(null);

  const swipeRef = useRef<{ x: number; y: number } | null>(null);
  const sessionInitialBestRef = useRef(stats.best2048Score);
  const syncedMilestonesRef = useRef<Set<number>>(new Set());
  const runSubmittedRef = useRef(false);
  const milestoneTimerRef = useRef<number | null>(null);
  const shareTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (milestoneTimerRef.current !== null) window.clearTimeout(milestoneTimerRef.current);
      if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
    };
  }, []);

  const syncServerRun = useCallback(
    async (finalScore: number, maxTile: number, won: boolean) => {
      const xpFallback = Math.min(75, Math.max(6, Math.round(finalScore / 110)));
      const res = await submitArenaRunToServer({
        uid,
        gameMode: '2048',
        score: finalScore,
        maxTile,
        won,
        localXpFallback: xpFallback,
        localPatch: (prev) => ({
          best2048Score: Math.max(prev.best2048Score, finalScore),
          best2048Tile: Math.max(prev.best2048Tile, maxTile),
        }),
      });
      onStatsUpdated(res.stats);
      onRunSubmitted?.(res);
    },
    [onRunSubmitted, onStatsUpdated, uid],
  );

  const applyMove = useCallback(
    (dir: Direction) => {
      if (gameOver || (won2048 && !keepPlayingAfterWin)) return;

      const working = createEmptyGrid();
      let totalGained = 0;
      let highestMerge = 0;
      const mergedCells: string[] = [];

      if (dir === 'left' || dir === 'right') {
        for (let r = 0; r < 4; r += 1) {
          const line = dir === 'left' ? [...grid[r]] : [...grid[r]].reverse();
          const res = slideRowLeft(line);
          totalGained += res.gained;
          if (res.highestMerge > highestMerge) highestMerge = res.highestMerge;
          const finalLine = dir === 'left' ? res.row : [...res.row].reverse();
          working[r] = finalLine;
          res.mergedCols.forEach((colIdx) => {
            const actualCol = dir === 'left' ? colIdx : 3 - colIdx;
            mergedCells.push(`${r}-${actualCol}`);
          });
        }
      } else {
        for (let c = 0; c < 4; c += 1) {
          const col = [grid[0][c], grid[1][c], grid[2][c], grid[3][c]];
          const line = dir === 'up' ? col : [...col].reverse();
          const res = slideRowLeft(line);
          totalGained += res.gained;
          if (res.highestMerge > highestMerge) highestMerge = res.highestMerge;
          const finalLine = dir === 'up' ? res.row : [...res.row].reverse();
          for (let r = 0; r < 4; r += 1) working[r][c] = finalLine[r];
          res.mergedCols.forEach((rowIdx) => {
            const actualRow = dir === 'up' ? rowIdx : 3 - rowIdx;
            mergedCells.push(`${actualRow}-${c}`);
          });
        }
      }

      if (gridsEqual(grid, working)) return;

      setHistory((prev) => [...prev.slice(-8), { grid: cloneGrid(grid), score }]);
      const spawned = spawnTile(working);
      const nextScore = score + totalGained;
      const maxTile = getMaxTile(spawned.grid);

      setGrid(spawned.grid);
      setScore(nextScore);

      if (sessionInitialBestRef.current > 0 && nextScore > sessionInitialBestRef.current && !newPbRun) {
        setNewPbRun(true);
      }

      if (mergedCells.length > 0) {
        setPoppedKey(mergedCells[0]);
      } else if (spawned.spawnedAt) {
        setPoppedKey(`${spawned.spawnedAt[0]}-${spawned.spawnedAt[1]}`);
      }

      if (totalGained > 0) {
        hapticTap(highestMerge >= 64 ? 'medium' : 'light');
        playMergeChord(highestMerge || 4);
        setScoreBurst({ id: Date.now(), amount: totalGained });

        // Local immediate stats progression (preserves fast feedback without spamming RPC every 2-tile merge)
        const localXpBump = highestMerge >= 256 ? 12 : highestMerge >= 64 ? 5 : 1;
        const nextStats = awardArenaProgress(uid, (prev) => ({
          xp: prev.xp + localXpBump,
          best2048Score: Math.max(prev.best2048Score, nextScore),
          best2048Tile: Math.max(prev.best2048Tile, maxTile),
        }));
        onStatsUpdated(nextStats);

        // Milestone rewards synced with server RPC cleanly once per milestone tier per run
        if (highestMerge >= 128 && !syncedMilestonesRef.current.has(highestMerge)) {
          syncedMilestonesRef.current.add(highestMerge);
          const tierLabel = TIER_LABELS[highestMerge] || String(highestMerge);
          setMilestoneNotice(`Unlocked ${highestMerge} · ${tierLabel}!`);
          if (milestoneTimerRef.current !== null) window.clearTimeout(milestoneTimerRef.current);
          milestoneTimerRef.current = window.setTimeout(() => setMilestoneNotice(null), 2400);
          if (highestMerge >= 256 && !runSubmittedRef.current) {
            void syncServerRun(nextScore, maxTile, maxTile >= 2048);
          }
        }
      }

      if (!won2048 && maxTile >= 2048) {
        setWon2048(true);
        playVictoryFanfare();
        if (!runSubmittedRef.current) {
          runSubmittedRef.current = true;
          void syncServerRun(nextScore, maxTile, true);
        }
      } else if (!hasMovesAvailable(spawned.grid)) {
        setGameOver(true);
        if (!runSubmittedRef.current) {
          runSubmittedRef.current = true;
          void syncServerRun(nextScore, maxTile, maxTile >= 2048);
        }
      }
    },
    [
      gameOver,
      grid,
      keepPlayingAfterWin,
      newPbRun,
      onStatsUpdated,
      score,
      syncServerRun,
      uid,
      won2048,
    ],
  );

  // Keyboard support: Arrow keys & WASD
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const map: Record<string, Direction> = {
        ArrowLeft: 'left',
        a: 'left',
        A: 'left',
        ArrowRight: 'right',
        d: 'right',
        D: 'right',
        ArrowUp: 'up',
        w: 'up',
        W: 'up',
        ArrowDown: 'down',
        s: 'down',
        S: 'down',
      };
      const dir = map[e.key];
      if (dir) {
        e.preventDefault();
        applyMove(dir);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [applyMove]);

  const handleUndo = () => {
    if (undosLeft <= 0 || history.length === 0) return;
    const prev = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    setGrid(prev.grid);
    setScore(prev.score);
    setUndosLeft((u) => u - 1);
    setGameOver(false);
    hapticTap('light');
  };

  const handleRestart = () => {
    if (score >= 150 && !runSubmittedRef.current) {
      void syncServerRun(score, getMaxTile(grid), won2048);
    }
    setGrid(makeInitialGrid());
    setScore(0);
    setUndosLeft(3);
    setHistory([]);
    setWon2048(false);
    setKeepPlayingAfterWin(false);
    setGameOver(false);
    setPoppedKey(null);
    setMilestoneNotice(null);
    setNewPbRun(false);
    sessionInitialBestRef.current = stats.best2048Score;
    syncedMilestonesRef.current = new Set();
    runSubmittedRef.current = false;
    hapticTap('light');
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    swipeRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!swipeRef.current) return;
    const touch = e.changedTouches[0];
    if (!touch) return;
    const dx = touch.clientX - swipeRef.current.x;
    const dy = touch.clientY - swipeRef.current.y;
    swipeRef.current = null;

    if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
    if (Math.abs(dx) > Math.abs(dy)) {
      applyMove(dx > 0 ? 'right' : 'left');
    } else {
      applyMove(dy > 0 ? 'down' : 'up');
    }
  };

  const handleShareScore = async () => {
    if (!profile) return;
    setShareMsg('Posting...');
    const maxTile = Math.max(getMaxTile(grid), stats.best2048Tile);
    const tierName = TIER_LABELS[maxTile] || String(maxTile);
    try {
      await createPost({
        author: profile,
        feedScope: 'public',
        type: 'text',
        content: `Hit ${Math.max(score, stats.best2048Score).toLocaleString()} pts (reached ${maxTile} · ${tierName}) in Campus 2048 on Campus Arena! Can you beat my semester run?`,
      });
      setShareMsg('Posted to Feed');
      if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
      shareTimerRef.current = window.setTimeout(() => setShareMsg(null), 2500);
    } catch {
      setShareMsg('Failed to post');
      if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
      shareTimerRef.current = window.setTimeout(() => setShareMsg(null), 2500);
    }
  };

  const currentBest = Math.max(score, stats.best2048Score);
  const currentMaxTile = getMaxTile(grid);

  return (
    <div className="space-y-4">
      {/* Header + Live Scoreboard */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-lg sm:text-xl font-bold text-[#0F172A] dark:text-white">
            Campus 2048
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            Merge Nap → Coffee → Notes → Legend · Swipe or Arrow / WASD
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={undosLeft <= 0 || history.length === 0}
            onClick={handleUndo}
            className="min-h-[44px] px-3 rounded-xl border border-slate-900/10 dark:border-white/10 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5 inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
            <span>Undo ({undosLeft})</span>
          </button>
          <button
            type="button"
            onClick={handleRestart}
            className="min-h-[44px] px-3 rounded-xl campus-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>New Run</span>
          </button>
        </div>
      </div>

      {/* College Tier Progression Strip */}
      <div className="-mx-3 px-3 sm:mx-0 sm:px-0 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        {MILESTONE_TILES.map((tier) => {
          const unlocked = currentMaxTile >= tier;
          return (
            <div
              key={tier}
              className={`px-2.5 py-1 rounded-xl text-[11px] font-bold shrink-0 tabular-nums border transition-colors ${
                unlocked
                  ? 'border-indigo-500/35 bg-indigo-500/12 text-indigo-700 dark:text-indigo-300'
                  : 'border-slate-900/[0.06] dark:border-white/[0.06] text-slate-400 dark:text-slate-500'
              }`}
            >
              {tier} {TIER_LABELS[tier]}
            </div>
          );
        })}
      </div>

      {/* Score & Personal Best row */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
        <div className="relative campus-card rounded-2xl px-3.5 sm:px-4 py-3 flex items-center justify-between gap-2 min-w-0">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Score
            </p>
            <p className="font-display text-xl sm:text-2xl font-extrabold text-[#0F172A] dark:text-white tabular-nums truncate">
              {score.toLocaleString()}
            </p>
          </div>
          {scoreBurst && (
            <span
              key={scoreBurst.id}
              className="pointer-events-none font-display text-sm font-extrabold text-[#FF5C35] tabular-nums animate-arena-score-rise shrink-0"
            >
              +{scoreBurst.amount}
            </span>
          )}
        </div>

        <div className="campus-card rounded-2xl px-3.5 sm:px-4 py-3 flex items-center justify-between gap-2 min-w-0">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1">
              <span>Best</span>
              {newPbRun && (
                <span className="text-[#FF5C35] font-extrabold inline-flex items-center gap-0.5">
                  <Sparkles className="w-3 h-3" />NEW
                </span>
              )}
            </p>
            <p className="font-display text-xl sm:text-2xl font-extrabold text-indigo-600 dark:text-indigo-400 tabular-nums truncate">
              {currentBest.toLocaleString()}
            </p>
          </div>
          <Trophy className="w-5 h-5 text-amber-500 shrink-0" />
        </div>
      </div>

      {milestoneNotice && (
        <div className="rounded-xl px-3.5 py-2 bg-emerald-500/12 border border-emerald-500/25 text-xs font-bold text-emerald-700 dark:text-emerald-300 flex items-center justify-center gap-1.5 animate-campus-fade">
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          <span>{milestoneNotice}</span>
        </div>
      )}

      {/* 4x4 Interactive Swipe Board (320px-430px safe sizing) */}
      <div className="relative max-w-[390px] mx-auto w-full">
        <div
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={() => {
            swipeRef.current = null;
          }}
          className="touch-none select-none rounded-[22px] sm:rounded-[26px] p-2 sm:p-3 bg-[#E4E8F2] dark:bg-[#101626] border border-slate-900/[0.07] dark:border-white/[0.08] shadow-inner"
        >
          <div className="grid grid-cols-4 gap-1.5 sm:gap-2.5">
            {grid.map((row, r) =>
              row.map((val, c) => {
                const key = `${r}-${c}`;
                const style =
                  TIER_STYLES[val] ||
                  'bg-gradient-to-br from-amber-500 to-rose-600 text-white shadow-md';
                const label = TIER_LABELS[val] || '';
                const isPopped = poppedKey === key && val > 0;
                return (
                  <div
                    key={key}
                    className={`aspect-square rounded-xl sm:rounded-2xl flex flex-col items-center justify-center p-0.5 sm:p-1 transition-colors duration-150 overflow-hidden ${style} ${
                      isPopped ? 'animate-arena-tile-pop' : ''
                    }`}
                  >
                    {val > 0 && (
                      <>
                        <span
                          className={`font-display font-extrabold leading-none tabular-nums ${
                            val >= 1000 ? 'text-[15px] sm:text-lg' : 'text-lg sm:text-xl'
                          }`}
                        >
                          {val}
                        </span>
                        <span className="text-[8.5px] sm:text-[10px] font-semibold opacity-80 leading-tight mt-0.5 truncate max-w-full px-0.5">
                          {label}
                        </span>
                      </>
                    )}
                  </div>
                );
              }),
            )}
          </div>
        </div>

        {/* Win / Game Over Overlay */}
        {(gameOver || (won2048 && !keepPlayingAfterWin)) && (
          <div className="absolute inset-0 rounded-[22px] sm:rounded-[26px] bg-white/90 dark:bg-[#0D121E]/92 backdrop-blur-sm flex flex-col items-center justify-center text-center p-4 sm:p-6 space-y-4 animate-campus-fade">
            <h3 className="font-display text-xl sm:text-2xl font-extrabold text-[#0F172A] dark:text-white">
              {won2048 ? 'Legend Status Unlocked!' : newPbRun ? 'New Personal Best!' : 'Semester Complete'}
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 tabular-nums">
              Final Score <strong className="text-indigo-600 dark:text-indigo-400">{score.toLocaleString()}</strong>
              {' · '}
              Top Tile <strong>{currentMaxTile}</strong>
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              {won2048 && !keepPlayingAfterWin && (
                <button
                  type="button"
                  onClick={() => setKeepPlayingAfterWin(true)}
                  className="min-h-[44px] px-4 rounded-xl campus-btn-warm text-xs font-bold cursor-pointer"
                >
                  Keep Playing
                </button>
              )}
              <button
                type="button"
                onClick={handleRestart}
                className="min-h-[44px] px-4 rounded-xl campus-btn-primary text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Play Again</span>
              </button>
              {profile && (
                <button
                  type="button"
                  onClick={handleShareScore}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-900/15 dark:border-white/15 bg-white dark:bg-[#171E30] text-xs font-bold text-[#0F172A] dark:text-white inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Share2 className="w-4 h-4" />
                  <span>{shareMsg || 'Share Score'}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Tap D-pad fallback for one-handed thumb comfort */}
      <div className="max-w-[390px] mx-auto grid grid-cols-4 gap-1.5 sm:gap-2">
        {(
          [
            { dir: 'left', arrow: '←', word: 'Left' },
            { dir: 'up', arrow: '↑', word: 'Up' },
            { dir: 'down', arrow: '↓', word: 'Down' },
            { dir: 'right', arrow: '→', word: 'Right' },
          ] as const
        ).map((btn) => (
          <button
            key={btn.dir}
            type="button"
            onClick={() => applyMove(btn.dir)}
            className="min-h-[46px] px-1 rounded-xl bg-white dark:bg-[#171E30] border border-slate-900/[0.08] dark:border-white/[0.08] text-[11px] sm:text-xs font-semibold text-slate-700 dark:text-slate-200 active:scale-95 transition-transform cursor-pointer inline-flex items-center justify-center gap-1"
          >
            <span aria-hidden="true">{btn.arrow}</span>
            <span>{btn.word}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
