import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Flame, Plus, RotateCcw, Send, Share2, ThumbsDown, ThumbsUp, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { playArenaPop, playStreakLevelUp } from '../../lib/arenaAudio';
import { hapticTap } from '../../lib/haptics';
import {
  type ArenaStats,
  type ArenaTake,
  awardArenaProgress,
  loadUserTakeVotes,
  saveCustomTake,
  saveUserTakeVote,
  type TakeChoice,
} from '../../services/arenaService';
import { createPost } from '../../services/campuslyService';

interface HotTakesDeckProps {
  takes: ArenaTake[];
  stats: ArenaStats;
  onStatsUpdated: (next: ArenaStats) => void;
  onCustomTakeAdded: (take: ArenaTake) => void;
  onBroadcastVote: (takeId: string, choice: TakeChoice) => void;
}

const CATEGORIES: ArenaTake['category'][] = [
  'Campus Life',
  'Tech & Careers',
  'Dorm Debates',
  'Pop Culture',
];

export function HotTakesDeck({
  takes,
  stats,
  onStatsUpdated,
  onCustomTakeAdded,
  onBroadcastVote,
}: HotTakesDeckProps) {
  const { profile } = useAuth();
  const uid = profile?.uid || 'guest';

  const [votesByTake, setVotesByTake] = useState<Record<string, TakeChoice>>(() =>
    loadUserTakeVotes(uid),
  );
  const [cursor, setCursor] = useState(0);
  const [revealedResult, setRevealedResult] = useState<{
    take: ArenaTake;
    choice: TakeChoice;
    agreePct: number;
    matchedMajority: boolean;
    xpEarned: number;
  } | null>(null);

  // Pointer drag physics state
  const [dragX, setDragX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; pointerId: number } | null>(null);
  const advanceTimerRef = useRef<number | null>(null);

  // Drop-a-take drawer state
  const [composerOpen, setComposerOpen] = useState(false);
  const [draftPrompt, setDraftPrompt] = useState('');
  const [draftCategory, setDraftCategory] = useState<ArenaTake['category']>('Campus Life');
  const [alsoPostToFeed, setAlsoPostToFeed] = useState(false);
  const [submittingTake, setSubmittingTake] = useState(false);
  const [shareStatus, setShareStatus] = useState<string | null>(null);

  useEffect(() => {
    setVotesByTake(loadUserTakeVotes(uid));
  }, [uid]);

  useEffect(() => {
    return () => {
      if (advanceTimerRef.current !== null) {
        window.clearTimeout(advanceTimerRef.current);
      }
    };
  }, []);

  const unvotedTakes = useMemo(
    () => takes.filter((t) => !votesByTake[t.id]),
    [takes, votesByTake],
  );

  const deck = unvotedTakes.length > 0 ? unvotedTakes : takes;
  const activeTake = deck[cursor % deck.length] ?? null;
  const nextTake = deck.length > 1 ? deck[(cursor + 1) % deck.length] : null;
  const allCleared = unvotedTakes.length === 0 && takes.length > 0;

  const commitVote = useCallback(
    (choice: TakeChoice) => {
      if (!activeTake || revealedResult) return;
      hapticTap(choice === 'agree' ? 'medium' : 'light');

      const agreeTotal = activeTake.agreeVotes + (choice === 'agree' ? 1 : 0);
      const capTotal = activeTake.capVotes + (choice === 'cap' ? 1 : 0);
      const total = Math.max(1, agreeTotal + capTotal);
      const agreePct = Math.round((agreeTotal / total) * 100);
      const majorityChoice: TakeChoice = agreeTotal >= capTotal ? 'agree' : 'cap';
      const matchedMajority = choice === majorityChoice;

      const updatedVotes = saveUserTakeVote(uid, activeTake.id, choice);
      setVotesByTake(updatedVotes);
      onBroadcastVote(activeTake.id, choice);

      const nextStreak = matchedMajority ? stats.mindReaderStreak + 1 : 0;
      const xpEarned = matchedMajority ? 15 + Math.min(15, nextStreak * 3) : 10;

      if (matchedMajority && nextStreak >= 2) {
        playStreakLevelUp(nextStreak);
      } else {
        playArenaPop(choice);
      }

      const nextStats = awardArenaProgress(uid, (prev) => ({
        xp: prev.xp + xpEarned,
        takesVoted: prev.takesVoted + 1,
        mindReaderStreak: matchedMajority ? prev.mindReaderStreak + 1 : 0,
        bestMindReaderStreak: Math.max(
          prev.bestMindReaderStreak,
          matchedMajority ? prev.mindReaderStreak + 1 : 0,
        ),
      }));
      onStatsUpdated(nextStats);

      setDragX(choice === 'agree' ? 140 : -140);
      setDragging(false);
      setRevealedResult({
        take: activeTake,
        choice,
        agreePct,
        matchedMajority,
        xpEarned,
      });

      if (advanceTimerRef.current !== null) {
        window.clearTimeout(advanceTimerRef.current);
      }
      advanceTimerRef.current = window.setTimeout(() => {
        setRevealedResult(null);
        setDragX(0);
        setCursor((c) => c + 1);
      }, 1500);
    },
    [activeTake, onBroadcastVote, onStatsUpdated, revealedResult, stats.mindReaderStreak, uid],
  );

  // Keyboard support: Left Arrow = Cap, Right Arrow = Facts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (composerOpen) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        commitVote('cap');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        commitVote('agree');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commitVote, composerOpen]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (revealedResult || composerOpen) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
    setDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || !dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    setDragX(dx);
  };

  const handlePointerEnd = () => {
    if (!dragging) return;
    setDragging(false);
    dragStartRef.current = null;
    if (dragX > 76) {
      commitVote('agree');
    } else if (dragX < -76) {
      commitVote('cap');
    } else {
      setDragX(0);
    }
  };

  const handleSubmitNewTake = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = draftPrompt.trim();
    if (clean.length < 10 || submittingTake) return;
    setSubmittingTake(true);
    try {
      const created: ArenaTake = {
        id: `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        prompt: clean.slice(0, 180),
        category: draftCategory,
        authorName: profile?.displayName || 'Campus Student',
        agreeVotes: 1,
        capVotes: 0,
        isCommunity: true,
        createdAt: new Date().toISOString(),
      };
      saveCustomTake(created);
      onCustomTakeAdded(created);
      playStreakLevelUp(2);

      const nextStats = awardArenaProgress(uid, (prev) => ({
        xp: prev.xp + 20,
      }));
      onStatsUpdated(nextStats);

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
      // Keep take locally even if feed post fails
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
      window.setTimeout(() => setShareStatus(null), 2600);
    } catch {
      setShareStatus('Could not post right now');
      window.setTimeout(() => setShareStatus(null), 2600);
    }
  };

  const swipeDir: TakeChoice | null = dragX > 28 ? 'agree' : dragX < -28 ? 'cap' : null;
  const swipeIntensity = Math.min(1, Math.abs(dragX) / 96);

  return (
    <div className="space-y-4">
      {/* Header strip — clean editorial metrics with dot separators */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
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
            <span>{unvotedTakes.length} fresh in deck</span>
            {' · '}
            <span>Best streak {stats.bestMindReaderStreak}</span>
          </p>
        </div>

        <div className="flex items-center gap-2">
          {profile && stats.bestMindReaderStreak >= 2 && (
            <button
              type="button"
              onClick={handleShareStreakToFeed}
              className="min-h-[40px] px-3 rounded-xl border border-slate-900/10 dark:border-white/10 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>{shareStatus || 'Share Streak'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setComposerOpen((v) => !v)}
            className="min-h-[40px] px-3.5 rounded-xl campus-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {composerOpen ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            <span>{composerOpen ? 'Close' : 'Drop a Take'}</span>
          </button>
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
            className="w-full rounded-2xl border border-slate-900/10 dark:border-white/10 bg-[#F6F8FC] dark:bg-[#161D2F] px-3.5 py-2.5 text-sm text-[#0F172A] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/35"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setDraftCategory(cat)}
                  className={`min-h-[34px] px-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                    draftCategory === cat
                      ? 'bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A]'
                      : 'bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-white/10'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-3 ml-auto">
              {profile && (
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={alsoPostToFeed}
                    onChange={(e) => setAlsoPostToFeed(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <span>Also poll Feed</span>
                </label>
              )}
              <button
                type="submit"
                disabled={draftPrompt.trim().length < 10 || submittingTake}
                className="min-h-[40px] px-4 rounded-xl campus-btn-warm text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-45 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{submittingTake ? 'Dropping...' : 'Drop Live'}</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Interactive Swipe Deck Stage */}
      <div className="relative min-h-[295px] sm:min-h-[320px] flex items-center justify-center select-none">
        {/* Background stacked card preview */}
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
            className="relative w-full campus-card rounded-[28px] p-6 sm:p-8 flex flex-col justify-between min-h-[270px] sm:min-h-[296px] touch-none cursor-grab active:cursor-grabbing overflow-hidden"
          >
            {/* Dynamic swipe stamp overlays */}
            {swipeDir === 'agree' && !revealedResult && (
              <div
                style={{ opacity: Math.max(0.2, swipeIntensity) }}
                className="pointer-events-none absolute top-5 right-5 px-3 py-1 rounded-xl border-2 border-emerald-500 text-emerald-600 dark:text-emerald-400 font-display text-sm font-extrabold tracking-wide rotate-6"
              >
                FACTS
              </div>
            )}
            {swipeDir === 'cap' && !revealedResult && (
              <div
                style={{ opacity: Math.max(0.2, swipeIntensity) }}
                className="pointer-events-none absolute top-5 left-5 px-3 py-1 rounded-xl border-2 border-[#FF5C35] text-[#FF5C35] font-display text-sm font-extrabold tracking-wide -rotate-6"
              >
                CAP
              </div>
            )}

            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                {activeTake.category}
              </span>
              <span className="text-slate-400 dark:text-slate-500 tabular-nums">
                by {activeTake.authorName} · {activeTake.agreeVotes + activeTake.capVotes} votes
              </span>
            </div>

            <div className="my-5 sm:my-6">
              <p className="font-display text-xl sm:text-2xl font-bold leading-snug text-[#0F172A] dark:text-white">
                “{activeTake.prompt}”
              </p>
            </div>

            {/* Instant Consensus Bar after voting */}
            {revealedResult ? (
              <div className="space-y-2.5 animate-campus-fade">
                <div className="flex items-center justify-between text-xs font-bold tabular-nums">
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

      {/* Big Tactile Action Controls (>= 44px touch targets) */}
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          disabled={!activeTake || Boolean(revealedResult)}
          onClick={() => commitVote('cap')}
          className="min-h-[52px] rounded-2xl border border-[#FF5C35]/25 bg-[#FFF3EE] dark:bg-[#2A1713] hover:border-[#FF5C35]/55 text-[#E04322] dark:text-[#FF7D5D] font-display text-sm font-bold inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-all disabled:opacity-50 cursor-pointer"
        >
          <ThumbsDown className="w-4 h-4" />
          <span>Cap (Disagree)</span>
        </button>

        <button
          type="button"
          disabled={!activeTake || Boolean(revealedResult)}
          onClick={() => commitVote('agree')}
          className="min-h-[52px] rounded-2xl border border-emerald-500/25 bg-[#ECFDF5] dark:bg-[#102721] hover:border-emerald-500/55 text-emerald-700 dark:text-emerald-300 font-display text-sm font-bold inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-all disabled:opacity-50 cursor-pointer"
        >
          <ThumbsUp className="w-4 h-4" />
          <span>Facts (Agree)</span>
        </button>
      </div>

      {allCleared && (
        <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-indigo-50 dark:bg-indigo-500/12 text-xs">
          <span className="text-slate-700 dark:text-slate-200 font-medium">
            You’ve voted on every take in the deck. Drop a new take or replay any card above!
          </span>
          <button
            type="button"
            onClick={() => setCursor((c) => c + 1)}
            className="shrink-0 font-semibold text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-1 hover:underline cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Next</span>
          </button>
        </div>
      )}
    </div>
  );
}
