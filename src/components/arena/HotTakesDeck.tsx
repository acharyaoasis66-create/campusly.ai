import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Flame, Plus, RotateCcw, Send, Share2, Sparkles, ThumbsDown, ThumbsUp, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { playArenaPop, playStreakLevelUp } from '../../lib/arenaAudio';
import { hapticTap } from '../../lib/haptics';
import {
  type ArenaStats,
  type ArenaTake,
  createCustomTakeServer,
  fetchHotTakesFromServer,
  loadUserTakeVotes,
  saveUserTakeVote,
  type SubmitArenaRunResponse,
  submitArenaRunToServer,
  type TakeChoice,
  voteHotTakeServer,
} from '../../services/arenaService';
import { createPost } from '../../services/campuslyService';

interface HotTakesDeckProps {
  takes: ArenaTake[];
  stats: ArenaStats;
  onStatsUpdated: (next: ArenaStats) => void;
  onRunSubmitted?: (res: SubmitArenaRunResponse) => void;
  onTakesLoaded?: (takes: ArenaTake[]) => void;
  onCustomTakeAdded: (take: ArenaTake) => void;
  onBroadcastVote: (takeId: string, choice: TakeChoice) => void;
}

const CATEGORIES: ArenaTake['category'][] = [
  'Campus Life',
  'Tech & Careers',
  'Dorm Debates',
  'Pop Culture',
];

type DeckFilter = 'fresh' | 'all' | 'divided' | 'agreed';

export function HotTakesDeck({
  takes,
  stats,
  onStatsUpdated,
  onRunSubmitted,
  onTakesLoaded,
  onCustomTakeAdded,
  onBroadcastVote,
}: HotTakesDeckProps) {
  const { profile } = useAuth();
  const uid = profile?.uid || 'guest';

  const [votesByTake, setVotesByTake] = useState<Record<string, TakeChoice>>(() =>
    loadUserTakeVotes(uid),
  );
  const [categoryFilter, setCategoryFilter] = useState<'All' | ArenaTake['category']>('All');
  const [trendMode, setTrendMode] = useState<DeckFilter>('fresh');
  const [cursor, setCursor] = useState(0);
  const [revealedResult, setRevealedResult] = useState<{
    take: ArenaTake;
    choice: TakeChoice;
    agreePct: number;
    matchedMajority: boolean;
    xpEarned: number;
    dailyBonusXp: number;
  } | null>(null);

  // Pointer drag physics state
  const [dragX, setDragX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const dragXRef = useRef(0);
  const dragStartRef = useRef<{ x: number; y: number; pointerId: number } | null>(null);
  const advanceTimerRef = useRef<number | null>(null);
  const shareTimerRef = useRef<number | null>(null);

  // Drop-a-take drawer state
  const [composerOpen, setComposerOpen] = useState(false);
  const [draftPrompt, setDraftPrompt] = useState('');
  const [draftCategory, setDraftCategory] = useState<ArenaTake['category']>('Campus Life');
  const [alsoPostToFeed, setAlsoPostToFeed] = useState(false);
  const [submittingTake, setSubmittingTake] = useState(false);
  const [shareStatus, setShareStatus] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setVotesByTake(loadUserTakeVotes(uid));
    fetchHotTakesFromServer(uid)
      .then(({ takes: serverTakes, votes }) => {
        if (!active) return;
        setVotesByTake(votes);
        if (serverTakes.length > 0 && onTakesLoaded) {
          onTakesLoaded(serverTakes);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [onTakesLoaded, uid]);

  useEffect(() => {
    return () => {
      if (advanceTimerRef.current !== null) {
        window.clearTimeout(advanceTimerRef.current);
      }
      if (shareTimerRef.current !== null) {
        window.clearTimeout(shareTimerRef.current);
      }
    };
  }, []);

  const scopedTakes = useMemo(() => {
    return categoryFilter === 'All'
      ? takes
      : takes.filter((t) => t.category === categoryFilter);
  }, [categoryFilter, takes]);

  const unvotedTakes = useMemo(
    () => scopedTakes.filter((t) => !votesByTake[t.id]),
    [scopedTakes, votesByTake],
  );

  const deck = useMemo(() => {
    if (trendMode === 'divided') {
      return [...scopedTakes].sort((a, b) => {
        const aTotal = Math.max(1, a.agreeVotes + a.capVotes);
        const bTotal = Math.max(1, b.agreeVotes + b.capVotes);
        const aSpread = Math.abs(a.agreeVotes / aTotal - 0.5);
        const bSpread = Math.abs(b.agreeVotes / bTotal - 0.5);
        return aSpread - bSpread;
      });
    }
    if (trendMode === 'agreed') {
      return [...scopedTakes].sort((a, b) => {
        const aRatio = Math.max(a.agreeVotes, a.capVotes) / Math.max(1, a.agreeVotes + a.capVotes);
        const bRatio = Math.max(b.agreeVotes, b.capVotes) / Math.max(1, b.agreeVotes + b.capVotes);
        return bRatio - aRatio;
      });
    }
    if (trendMode === 'all') return scopedTakes;
    return unvotedTakes.length > 0 ? unvotedTakes : scopedTakes;
  }, [scopedTakes, trendMode, unvotedTakes]);

  const activeTake = deck.length > 0 ? deck[cursor % deck.length] : null;
  const nextTake = deck.length > 1 ? deck[(cursor + 1) % deck.length] : null;
  const allCleared = unvotedTakes.length === 0 && scopedTakes.length > 0;

  const commitVote = useCallback(
    async (choice: TakeChoice) => {
      if (!activeTake || revealedResult) return;
      hapticTap(choice === 'agree' ? 'medium' : 'light');

      const optimisticAgree = activeTake.agreeVotes + (choice === 'agree' ? 1 : 0);
      const optimisticCap = activeTake.capVotes + (choice === 'cap' ? 1 : 0);
      const optimisticTotal = Math.max(1, optimisticAgree + optimisticCap);
      let agreePct = Math.round((optimisticAgree / optimisticTotal) * 100);
      const optimisticMaj: TakeChoice = optimisticAgree >= optimisticCap ? 'agree' : 'cap';
      let matchedMajority = choice === optimisticMaj;

      const updatedVotes = saveUserTakeVote(uid, activeTake.id, choice);
      setVotesByTake(updatedVotes);
      onBroadcastVote(activeTake.id, choice);

      const nextStreak = matchedMajority ? stats.mindReaderStreak + 1 : 0;
      const optimisticXp = matchedMajority ? 15 + Math.min(15, nextStreak * 2) : 10;

      if (matchedMajority && nextStreak >= 2) {
        playStreakLevelUp(nextStreak);
      } else {
        playArenaPop(choice);
      }

      dragXRef.current = choice === 'agree' ? 140 : -140;
      setDragX(dragXRef.current);
      setDragging(false);
      setRevealedResult({
        take: activeTake,
        choice,
        agreePct,
        matchedMajority,
        xpEarned: optimisticXp,
        dailyBonusXp: 0,
      });

      // Server atomic vote & XP validation (non-blocking)
      const serverVote = await voteHotTakeServer(activeTake.id, choice);
      if (serverVote) {
        agreePct = serverVote.agreePct;
        matchedMajority = serverVote.matchedMajority;
      }

      const confirmedStreak = matchedMajority ? stats.mindReaderStreak + 1 : 0;
      const runRes = await submitArenaRunToServer({
        uid,
        gameMode: 'hot_takes',
        score: stats.takesVoted + 1,
        streak: confirmedStreak,
        won: matchedMajority,
        localXpFallback: optimisticXp,
        localPatch: (prev) => ({
          takesVoted: prev.takesVoted + 1,
          mindReaderStreak: matchedMajority ? prev.mindReaderStreak + 1 : 0,
          bestMindReaderStreak: Math.max(
            prev.bestMindReaderStreak,
            matchedMajority ? prev.mindReaderStreak + 1 : 0,
          ),
        }),
      });

      onStatsUpdated(runRes.stats);
      onRunSubmitted?.(runRes);

      setRevealedResult((prev) =>
        prev && prev.take.id === activeTake.id
          ? {
              ...prev,
              agreePct,
              matchedMajority,
              xpEarned: runRes.xpEarned,
              dailyBonusXp: runRes.dailyBonusXp,
            }
          : prev,
      );

      if (advanceTimerRef.current !== null) {
        window.clearTimeout(advanceTimerRef.current);
      }
      advanceTimerRef.current = window.setTimeout(() => {
        setRevealedResult(null);
        dragXRef.current = 0;
        setDragX(0);
        setCursor((c) => c + 1);
      }, 1550);
    },
    [
      activeTake,
      onBroadcastVote,
      onRunSubmitted,
      onStatsUpdated,
      revealedResult,
      stats.mindReaderStreak,
      stats.takesVoted,
      uid,
    ],
  );

  // Keyboard support: Escape closes composer; Left Arrow = Cap, Right Arrow = Facts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && composerOpen) {
        e.preventDefault();
        setComposerOpen(false);
        return;
      }
      if (composerOpen) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        void commitVote('cap');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        void commitVote('agree');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commitVote, composerOpen]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (revealedResult || composerOpen) return;
    if ((e.target as HTMLElement).closest('button, a, input, textarea, label')) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    dragXRef.current = 0;
    dragStartRef.current = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
    setDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || !dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    dragXRef.current = dx;
    setDragX(dx);
  };

  const handlePointerEnd = () => {
    if (!dragging) return;
    const finalDx = dragXRef.current;
    setDragging(false);
    dragStartRef.current = null;
    if (finalDx > 76) {
      void commitVote('agree');
    } else if (finalDx < -76) {
      void commitVote('cap');
    } else {
      dragXRef.current = 0;
      setDragX(0);
    }
  };

  const handleSubmitNewTake = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = draftPrompt.trim();
    if (clean.length < 10 || submittingTake) return;
    setSubmittingTake(true);
    try {
      const created = await createCustomTakeServer({
        uid,
        authorName: profile?.displayName || 'Campus Student',
        prompt: clean,
        category: draftCategory,
      });
      onCustomTakeAdded(created);
      setVotesByTake(saveUserTakeVote(uid, created.id, 'agree'));
      playStreakLevelUp(2);

      const runRes = await submitArenaRunToServer({
        uid,
        gameMode: 'hot_takes',
        score: stats.takesVoted + 1,
        streak: stats.mindReaderStreak,
        won: true,
        localXpFallback: 20,
        localPatch: (prev) => ({
          takesVoted: prev.takesVoted + 1,
        }),
      });
      onStatsUpdated(runRes.stats);
      onRunSubmitted?.(runRes);

      if (alsoPostToFeed && profile) {
        await createPost({
          author: profile,
          feedScope: 'public',
          type: 'poll',
          content: `Campus Hot Take: ${created.prompt}`,
          pollOptions: ['Facts (Agree)', 'Cap (Disagree)'],
        });
      }

      setDraftPrompt('');
      setAlsoPostToFeed(false);
      setComposerOpen(false);
      setCursor(0);
    } catch {
      setComposerOpen(false);
    } finally {
      setSubmittingTake(false);
    }
  };

  const handleShareStreakToFeed = async () => {
    if (!profile) return;
    setShareStatus('Posting...');
    try {
      await createPost({
        author: profile,
        feedScope: 'public',
        type: 'text',
        content: `Hit a ${stats.bestMindReaderStreak}x Mind-Reader streak in Campus Arena Hot Takes (${stats.takesVoted} campus takes rated)! Think you read the quad better?`,
      });
      setShareStatus('Shared to Feed');
      if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
      shareTimerRef.current = window.setTimeout(() => setShareStatus(null), 2600);
    } catch {
      setShareStatus('Could not post right now');
      if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
      shareTimerRef.current = window.setTimeout(() => setShareStatus(null), 2600);
    }
  };

  const swipeDir: TakeChoice | null = dragX > 28 ? 'agree' : dragX < -28 ? 'cap' : null;
  const swipeIntensity = Math.min(1, Math.abs(dragX) / 96);

  return (
    <div className="space-y-4">
      {/* Header strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-lg sm:text-xl font-bold text-[#0F172A] dark:text-white">
            Campus Hot Takes
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
            {stats.mindReaderStreak > 0 ? (
              <span className="font-semibold text-[#FF5C35]">
                {stats.mindReaderStreak}x Mind-Reader Streak
              </span>
            ) : (
              <span>Swipe right for Facts, left for Cap</span>
            )}
            {' · '}
            <span>{unvotedTakes.length} fresh</span>
            {' · '}
            <span>Best {stats.bestMindReaderStreak}x</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {profile && stats.bestMindReaderStreak >= 2 && (
            <button
              type="button"
              onClick={handleShareStreakToFeed}
              className="min-h-[44px] px-3 rounded-xl border border-slate-900/10 dark:border-white/10 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{shareStatus || 'Share Streak'}</span>
              <span className="sm:hidden">{shareStatus || 'Share'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setComposerOpen((v) => !v)}
            className="min-h-[44px] px-3.5 rounded-xl campus-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {composerOpen ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            <span>{composerOpen ? 'Close' : 'Drop a Take'}</span>
          </button>
        </div>
      </div>

      {/* Category & Opinion Trend Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="-mx-3 px-3 sm:mx-0 sm:px-0 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {(['All', ...CATEGORIES] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setCategoryFilter(cat);
                setCursor(0);
              }}
              className={`min-h-[44px] sm:min-h-[40px] px-3 rounded-xl text-xs font-semibold shrink-0 transition-colors cursor-pointer ${
                categoryFilter === cat
                  ? 'bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A]'
                  : 'bg-white/80 dark:bg-[#171E30] border border-slate-900/[0.07] dark:border-white/[0.08] text-slate-600 dark:text-slate-300'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-3 sm:flex items-center gap-1 bg-white/80 dark:bg-[#101522] p-1 rounded-xl border border-slate-900/[0.06] dark:border-white/[0.08] w-full sm:w-auto shrink-0">
          {(
            [
              { id: 'fresh', label: 'Fresh' },
              { id: 'divided', label: 'Divided' },
              { id: 'agreed', label: 'Consensus' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTrendMode(item.id);
                setCursor(0);
              }}
              className={`min-h-[42px] sm:min-h-[36px] px-2.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                trendMode === item.id
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-500 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Drop a Hot Take Composer */}
      {composerOpen && (
        <form
          onSubmit={handleSubmitNewTake}
          className="campus-card rounded-[24px] p-4 sm:p-5 space-y-3.5 animate-campus-fade"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
              Submit Campus Take (+20 XP)
            </p>
            <span className="text-[11px] font-mono text-slate-400 tabular-nums">
              {draftPrompt.trim().length}/180
            </span>
          </div>

          <textarea
            value={draftPrompt}
            onChange={(e) => setDraftPrompt(e.target.value.slice(0, 180))}
            rows={3}
            placeholder="Drop an unpopular opinion about lectures, dining hall coffee, internships, or finals..."
            className="w-full rounded-2xl border border-slate-900/10 dark:border-white/10 bg-[#F6F8FC] dark:bg-[#161D2F] px-3.5 py-2.5 text-[16px] sm:text-sm text-[#0F172A] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/35"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setDraftCategory(cat)}
                  className={`min-h-[40px] sm:min-h-[34px] px-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                    draftCategory === cat
                      ? 'bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A]'
                      : 'bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-white/10'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3 ml-auto">
              {profile && (
                <label className="min-h-[44px] inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={alsoPostToFeed}
                    onChange={(e) => setAlsoPostToFeed(e.target.checked)}
                    className="w-5 h-5 sm:w-4 sm:h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <span>Also poll Feed</span>
                </label>
              )}
              <button
                type="submit"
                disabled={draftPrompt.trim().length < 10 || submittingTake}
                className="min-h-[44px] sm:min-h-[42px] px-4 rounded-xl campus-btn-warm text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{submittingTake ? 'Dropping...' : 'Drop Live'}</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Interactive Swipe Deck Stage */}
      <div className="relative min-h-[240px] sm:min-h-[320px] flex items-center justify-center select-none">
        {nextTake && !revealedResult && (
          <div
            aria-hidden="true"
            className="absolute inset-x-3 sm:inset-x-6 top-3 bottom-0 rounded-[28px] campus-card opacity-55 scale-[0.96] pointer-events-none"
          />
        )}

        {activeTake && (
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
            style={{
              transform: `translate3d(${dragX}px, ${Math.abs(dragX) * 0.04}px, 0) rotate(${dragX * 0.05}deg)`,
              transition: dragging ? 'none' : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
            className="relative w-full campus-card rounded-[26px] sm:rounded-[28px] p-4 sm:p-8 flex flex-col justify-between min-h-[228px] sm:min-h-[296px] touch-none cursor-grab active:cursor-grabbing overflow-hidden"
          >
            {swipeDir === 'agree' && !revealedResult && (
              <div
                style={{ opacity: Math.max(0.2, swipeIntensity) }}
                className="pointer-events-none absolute top-4 right-4 sm:top-5 sm:right-5 px-3 py-1 rounded-xl border-2 border-emerald-500 text-emerald-600 dark:text-emerald-400 font-display text-sm font-extrabold tracking-wide rotate-6"
              >
                FACTS
              </div>
            )}
            {swipeDir === 'cap' && !revealedResult && (
              <div
                style={{ opacity: Math.max(0.2, swipeIntensity) }}
                className="pointer-events-none absolute top-4 left-4 sm:top-5 sm:left-5 px-3 py-1 rounded-xl border-2 border-[#FF5C35] text-[#FF5C35] font-display text-sm font-extrabold tracking-wide -rotate-6"
              >
                CAP
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 truncate">
                {activeTake.category}
              </span>
              <span className="text-slate-400 dark:text-slate-500 tabular-nums truncate">
                by {activeTake.authorName} · {activeTake.agreeVotes + activeTake.capVotes} votes
              </span>
            </div>

            <div className="my-4 sm:my-6">
              <p className="font-display text-lg sm:text-2xl font-bold leading-snug text-[#0F172A] dark:text-white break-words">
                “{activeTake.prompt}”
              </p>
            </div>

            {revealedResult ? (
              <div className="space-y-2.5 animate-campus-fade">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold tabular-nums">
                  <span className="text-emerald-600 dark:text-emerald-400">
                    Facts {revealedResult.agreePct}%
                  </span>
                  <span
                    className={
                      revealedResult.matchedMajority
                        ? 'text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-1'
                        : 'text-slate-500 dark:text-slate-400'
                    }
                  >
                    {revealedResult.matchedMajority && <Flame className="w-3.5 h-3.5 text-[#FF5C35]" />}
                    {revealedResult.matchedMajority
                      ? `With majority · +${revealedResult.xpEarned} XP`
                      : `Bold dissent · +${revealedResult.xpEarned} XP`}
                    {revealedResult.dailyBonusXp > 0 && (
                      <span className="text-amber-500 inline-flex items-center gap-0.5 ml-1">
                        <Sparkles className="w-3.5 h-3.5" />+{revealedResult.dailyBonusXp} Daily!
                      </span>
                    )}
                  </span>
                  <span className="text-[#FF5C35]">
                    {100 - revealedResult.agreePct}% Cap
                  </span>
                </div>
                <div className="h-3 w-full rounded-full bg-[#FF5C35]/20 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                    style={{ width: `${revealedResult.agreePct}%` }}
                  />
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between text-[11px] text-slate-400 dark:text-slate-500">
                <span>Drag card left or right</span>
                <span className="hidden sm:inline font-mono">Keyboard: ← Cap · Facts →</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Big Tactile Action Controls (>= 54px) */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
        <button
          type="button"
          disabled={!activeTake || Boolean(revealedResult)}
          onClick={() => void commitVote('cap')}
          className="min-h-[54px] px-2.5 sm:px-3 rounded-2xl border border-[#FF5C35]/25 bg-[#FFF3EE] dark:bg-[#2A1713] hover:border-[#FF5C35]/55 text-[#E04322] dark:text-[#FF7D5D] font-display text-sm font-bold inline-flex items-center justify-center gap-1.5 sm:gap-2 active:scale-[0.98] transition-all disabled:opacity-50 cursor-pointer"
        >
          <ThumbsDown className="w-4 h-4 shrink-0" />
          <span className="sm:hidden">Cap</span>
          <span className="hidden sm:inline truncate">Cap (Disagree)</span>
        </button>

        <button
          type="button"
          disabled={!activeTake || Boolean(revealedResult)}
          onClick={() => void commitVote('agree')}
          className="min-h-[54px] px-2.5 sm:px-3 rounded-2xl border border-emerald-500/25 bg-[#ECFDF5] dark:bg-[#102721] hover:border-emerald-500/55 text-emerald-700 dark:text-emerald-300 font-display text-sm font-bold inline-flex items-center justify-center gap-1.5 sm:gap-2 active:scale-[0.98] transition-all disabled:opacity-50 cursor-pointer"
        >
          <ThumbsUp className="w-4 h-4 shrink-0" />
          <span className="sm:hidden">Facts</span>
          <span className="hidden sm:inline truncate">Facts (Agree)</span>
        </button>
      </div>

      {allCleared && (
        <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-indigo-50 dark:bg-indigo-500/12 text-xs">
          <span className="text-slate-700 dark:text-slate-200 font-medium">
            You’ve voted on every take in this deck. Drop a new take or browse divided opinions!
          </span>
          <button
            type="button"
            onClick={() => setCursor((c) => c + 1)}
            className="shrink-0 min-h-[44px] sm:min-h-[36px] px-2.5 font-semibold text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-1 hover:underline cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Next</span>
          </button>
        </div>
      )}
    </div>
  );
}
