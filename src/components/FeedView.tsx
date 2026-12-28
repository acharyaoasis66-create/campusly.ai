import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type React from 'react';
import { ArrowUp, Gamepad2, RefreshCw, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useAuth } from '../contexts/AuthContext';
import { hapticTap } from '../lib/haptics';
import type { ArenaMode } from '../services/arenaService';
import { fetchFeedPosts, fetchPostById, subscribeRecentPosts } from '../services/campuslyService';
import type { Post } from '../types/campusly';
import { CollapsibleListItem } from './CollapsibleListItem';
import { DailyLoopCard } from './DailyLoopCard';
import { PostCard } from './PostCard';
import { PostComposer } from './PostComposer';
import { StoriesBar } from './StoriesBar';

type FeedTab = 'for_you' | 'following' | 'campus' | 'saved';

interface FeedViewProps {
  onOpenProfile: (uid: string) => void;
  onOpenCommunity: (communityId: string) => void;
  onOpenConversation?: (conversationId: string) => void;
  onOpenArena?: (mode?: ArenaMode | 'leaderboard') => void;
  initialStoryId?: string | null;
  onInitialStoryHandled?: () => void;
  highlightedPostId?: string | null;
  highlightedCommentId?: string | null;
  onClearHighlight?: () => void;
}

function getTimeGreeting(): string {
  const hr = new Date().getHours();
  if (hr < 5) return 'Late night on campus';
  if (hr < 12) return 'Good morning';
  if (hr < 17) return 'Good afternoon';
  return 'Good evening';
}

export function FeedView({
  onOpenProfile,
  onOpenCommunity,
  onOpenConversation,
  onOpenArena,
  initialStoryId,
  onInitialStoryHandled,
  highlightedPostId = null,
  highlightedCommentId = null,
  onClearHighlight,
}: FeedViewProps) {
  const { profile, followingIds, bookmarkedPostIds } = useAuth();
  const [tab, setTab] = useState<FeedTab>('for_you');
  const [posts, setPosts] = useState<Post[]>([]);
  const [pinnedTargetPost, setPinnedTargetPost] = useState<Post | null>(null);
  const [composerPrefill, setComposerPrefill] = useState<{ text: string; nonce: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [pullDistance, setPullDistance] = useState(0);
  const pullStateRef = useRef({
    tracking: false,
    armed: false,
    cancelled: false,
    hapticFired: false,
    startX: 0,
    startY: 0,
  });

  const highlightScrollTimerRef = useRef<number | null>(null);
  const refreshTimerRef = useRef<number | null>(null);
  const composerScrollTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (highlightScrollTimerRef.current) window.clearTimeout(highlightScrollTimerRef.current);
      if (refreshTimerRef.current) window.clearTimeout(refreshTimerRef.current);
      if (composerScrollTimerRef.current) window.clearTimeout(composerScrollTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setLoading(true);
    const unsub = subscribeRecentPosts((items) => {
      setPosts(items);
      setLoading(false);
    });
    return unsub;
  }, []);

  // Ensure a deep-linked post (e.g. from a @mention notification) is visible even if older
  useEffect(() => {
    if (!highlightedPostId) {
      setPinnedTargetPost(null);
      return;
    }
    setTab('for_you');

    const exists = posts.some((p) => p.id === highlightedPostId);
    if (exists) {
      setPinnedTargetPost(null);
      if (highlightScrollTimerRef.current) window.clearTimeout(highlightScrollTimerRef.current);
      highlightScrollTimerRef.current = window.setTimeout(() => {
        const el = document.getElementById(`post-${highlightedPostId}`);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 180);
      return () => {
        if (highlightScrollTimerRef.current) window.clearTimeout(highlightScrollTimerRef.current);
      };
    }

    if (pinnedTargetPost?.id === highlightedPostId) {
      return;
    }

    let active = true;
    void fetchPostById(highlightedPostId)
      .then((found) => {
        if (!active || !found) return;
        setPinnedTargetPost(found);
        if (highlightScrollTimerRef.current) window.clearTimeout(highlightScrollTimerRef.current);
        highlightScrollTimerRef.current = window.setTimeout(() => {
          const el = document.getElementById(`post-${highlightedPostId}`);
          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 180);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [highlightedPostId, posts, pinnedTargetPost?.id]);

  const handleRefresh = useCallback(async () => {
    if (refreshing) return;
    hapticTap('light');
    setRefreshing(true);
    try {
      const { posts: latest } = await fetchFeedPosts({ pageSize: 40 });
      setPosts(latest);
      hapticTap('success');
    } catch {
      // Non-blocking refresh failure
    } finally {
      if (refreshTimerRef.current) window.clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = window.setTimeout(() => setRefreshing(false), 350);
    }
  }, [refreshing]);

  const PULL_THRESHOLD = 56;

  const handleTouchStart = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (refreshing || e.touches.length !== 1 || window.scrollY > 2) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      const touch = e.touches[0];
      pullStateRef.current = {
        tracking: true,
        armed: false,
        cancelled: false,
        hapticFired: false,
        startX: touch.clientX,
        startY: touch.clientY,
      };
    },
    [refreshing],
  );

  const handleTouchMove = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      const s = pullStateRef.current;
      if (!s.tracking || s.cancelled || e.touches.length !== 1) return;
      const touch = e.touches[0];
      const dx = touch.clientX - s.startX;
      const dy = touch.clientY - s.startY;

      if (!s.armed) {
        if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 8) {
          s.cancelled = true;
          return;
        }
        if (dy < 8 || window.scrollY > 2) {
          if (dy < -6) s.cancelled = true;
          return;
        }
        s.armed = true;
      }

      if (dy <= 0) {
        setPullDistance(0);
        return;
      }

      const damped = Math.min(82, Math.round(Math.pow(dy, 0.84) * 1.15));
      if (damped >= PULL_THRESHOLD && !s.hapticFired) {
        s.hapticFired = true;
        hapticTap('medium');
      }
      setPullDistance(damped);
    },
    [],
  );

  const handleTouchEnd = useCallback(() => {
    const s = pullStateRef.current;
    if (!s.tracking) return;
    const shouldRefresh = s.armed && pullDistance >= PULL_THRESHOLD;
    s.tracking = false;
    s.armed = false;
    s.cancelled = false;
    s.hapticFired = false;
    setPullDistance(0);
    if (shouldRefresh) {
      void handleRefresh();
    }
  }, [pullDistance, handleRefresh]);

  const handleTouchCancel = useCallback(() => {
    const s = pullStateRef.current;
    s.tracking = false;
    s.armed = false;
    s.cancelled = false;
    s.hapticFired = false;
    setPullDistance(0);
  }, []);

  const filteredPosts = useMemo(() => {
    let base = posts;
    if (tab === 'for_you' && pinnedTargetPost && !posts.some((p) => p.id === pinnedTargetPost.id)) {
      base = [pinnedTargetPost, ...posts];
    }
    if (tab === 'saved') {
      return base.filter((p) => bookmarkedPostIds.has(p.id));
    }
    if (tab === 'following') {
      return base.filter(
        (p) => p.authorId === profile?.uid || followingIds.has(p.authorId),
      );
    }
    if (tab === 'campus') {
      const myCollege = (profile?.college || '').trim().toLowerCase();
      if (!myCollege) {
        return base.filter((p) => p.feedScope === 'campus' || p.authorId === profile?.uid);
      }
      return base.filter(
        (p) =>
          p.authorCollege?.trim().toLowerCase() === myCollege ||
          p.feedScope === 'campus',
      );
    }
    return base;
  }, [posts, pinnedTargetPost, tab, profile, followingIds, bookmarkedPostIds]);

  const firstName = (profile?.displayName || '').trim().split(/\s+/)[0] || 'there';

  const pullReady = pullDistance >= PULL_THRESHOLD;

  return (
    <div
      className="space-y-5 relative"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
    >
      {/* Native-Feel Mobile Pull-to-Refresh Indicator */}
      {(pullDistance > 4 || refreshing) && (
        <div
          aria-live="polite"
          className="lg:hidden flex items-center justify-center overflow-hidden transition-[height,opacity] duration-200 ease-out pointer-events-none"
          style={{
            height: refreshing ? 46 : Math.min(54, Math.round(pullDistance * 0.72)),
            opacity: refreshing ? 1 : Math.min(1, pullDistance / 34),
          }}
        >
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full campus-glass text-[11px] font-semibold text-slate-700 dark:text-slate-200 shadow-sm">
            <RefreshCw
              className={`w-3.5 h-3.5 transition-transform ${
                refreshing
                  ? 'animate-spin text-indigo-600 dark:text-indigo-400'
                  : pullReady
                    ? 'text-indigo-600 dark:text-indigo-400'
                    : 'text-slate-500'
              }`}
              style={
                refreshing
                  ? undefined
                  : { transform: `rotate(${Math.min(360, pullDistance * 5)}deg)` }
              }
            />
            <span>
              {refreshing
                ? 'Refreshing campus...'
                : pullReady
                  ? 'Release to refresh'
                  : 'Pull to refresh'}
            </span>
          </div>
        </div>
      )}

      {/* Lively Editorial Campus Greeting Header */}
      <div className="flex items-end justify-between gap-4 pt-1 pb-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 truncate">
            {[profile?.college, profile?.department].filter(Boolean).join(' · ') || 'Campus Commons'}
          </p>
          <h1 className="font-display text-2xl sm:text-[30px] font-bold tracking-[-0.03em] text-[#0F172A] dark:text-white leading-tight truncate mt-0.5">
            {getTimeGreeting()}, {firstName}
          </h1>
        </div>

        <button
          type="button"
          onClick={handleRefresh}
          aria-label="Refresh feed"
          className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:px-3.5 rounded-2xl campus-glass hover:border-indigo-500/40 text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-all active:scale-95 shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-indigo-600 dark:text-indigo-400' : ''}`} />
          <span className="hidden sm:inline">Refresh</span>
        </button>
      </div>

      {/* Deep-linked post indicator banner */}
      {highlightedPostId && (
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-500/25 text-xs">
          <span className="font-medium text-[#0F172A] dark:text-slate-100">
            Showing highlighted {highlightedCommentId ? 'mention in comments' : 'post'}
          </span>
          {onClearHighlight && (
            <button
              type="button"
              onClick={onClearHighlight}
              aria-label="Dismiss highlight"
              className="inline-flex items-center gap-1 font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Dismiss</span>
            </button>
          )}
        </div>
      )}

      {/* Horizontally Scrollable 24-Hour Campus Stories Tray */}
      <StoriesBar
        onOpenProfile={onOpenProfile}
        onOpenConversation={onOpenConversation}
        initialStoryId={initialStoryId}
        onInitialStoryHandled={onInitialStoryHandled}
      />

      {/* Daily Loop Streak, 3-Ritual Progress Ring, Daily Spark & Mystery Crate */}
      <DailyLoopCard
        onOpenArena={onOpenArena}
        onStartPostWithPrompt={(prompt) => {
          setTab('for_you');
          setComposerPrefill({ text: prompt, nonce: Date.now() });
          if (composerScrollTimerRef.current) window.clearTimeout(composerScrollTimerRef.current);
          composerScrollTimerRef.current = window.setTimeout(() => {
            const el = document.getElementById('feed-post-composer');
            if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }, 80);
        }}
      />

      {/* Liquid Glass Segmented Feed Switcher */}
      <div className="flex items-center gap-1 p-1.5 campus-liquid-bar rounded-[20px] border overflow-x-auto no-scrollbar">
        {(
          [
            { id: 'for_you', label: 'For You' },
            { id: 'following', label: 'Following' },
            { id: 'campus', label: 'Campus' },
            { id: 'saved', label: 'Saved' },
          ] as const
        ).map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                hapticTap('light');
                setTab(item.id);
              }}
              className={`relative flex-1 min-h-[42px] sm:min-h-[38px] px-2 sm:px-3.5 py-1.5 text-xs font-semibold rounded-2xl transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'text-[#0F172A] dark:text-white font-bold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="feed-tab-liquid-pill"
                  transition={{ type: 'spring', stiffness: 450, damping: 32, mass: 0.8 }}
                  className="absolute inset-0 rounded-2xl campus-liquid-pill pointer-events-none"
                />
              )}
              <span className="relative z-10 inline-flex items-center justify-center">
                {item.label}
                {item.id === 'saved' && bookmarkedPostIds.size > 0 && (
                  <span className="ml-1.5 font-mono text-[10px] opacity-75 tabular-nums">
                    {bookmarkedPostIds.size}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>

      {tab !== 'saved' && (
        <div id="feed-post-composer">
          <PostComposer
            defaultScope={tab === 'campus' ? 'campus' : 'public'}
            prefill={composerPrefill}
            onPostCreated={(newPost) => {
              setComposerPrefill(null);
              setPosts((prev) => (prev.some((p) => p.id === newPost.id) ? prev : [newPost, ...prev]));
            }}
          />
        </div>
      )}

      {loading ? (
        <div className="space-y-4" aria-busy="true" aria-label="Loading campus posts">
          {[1, 2, 3].map((n) => (
            <div key={n} className="campus-card rounded-[26px] p-5 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full campus-skeleton shrink-0" />
                <div className="space-y-2 flex-1">
                  <div className="h-3.5 w-36 rounded-lg campus-skeleton" />
                  <div className="h-2.5 w-24 rounded-lg campus-skeleton" />
                </div>
              </div>
              <div className="space-y-2">
                <div className="h-3.5 w-[92%] rounded-lg campus-skeleton" />
                <div className="h-3.5 w-[74%] rounded-lg campus-skeleton" />
              </div>
              {n === 1 && <div className="h-44 w-full rounded-2xl campus-skeleton" />}
              <div className="flex items-center gap-4 pt-1 border-t border-slate-900/[0.06] dark:border-white/[0.06]">
                <div className="h-7 w-16 rounded-xl campus-skeleton" />
                <div className="h-7 w-16 rounded-xl campus-skeleton" />
                <div className="h-7 w-14 rounded-xl campus-skeleton ml-auto" />
              </div>
            </div>
          ))}
        </div>
      ) : filteredPosts.length === 0 ? (
        <div className="campus-card rounded-[26px] p-8 sm:p-10 text-center space-y-2.5">
          <h3 className="font-display text-xl font-bold text-[#0F172A] dark:text-white">
            {tab === 'saved'
              ? 'No saved posts yet'
              : tab === 'following'
                ? 'Your Following feed is quiet'
                : tab === 'campus'
                  ? 'No posts from your campus yet'
                  : 'Start your campus conversation'}
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            {tab === 'saved'
              ? 'Tap Save on any post, study tip, or campus update to keep it handy here.'
              : tab === 'following'
                ? 'Follow fellow students in Explore to see their updates here.'
                : 'Publish your first post above to start the conversation with your campus.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <AnimatePresence initial={false}>
            {filteredPosts.map((post) => (
              <CollapsibleListItem key={post.id}>
                <div id={`post-${post.id}`}>
                  <PostCard
                    post={post}
                    onOpenProfile={onOpenProfile}
                    onOpenCommunity={onOpenCommunity}
                    isHighlighted={post.id === highlightedPostId}
                    highlightedCommentId={
                      post.id === highlightedPostId ? highlightedCommentId : null
                    }
                    onDeleted={(id) => {
                      setPosts((prev) => prev.filter((p) => p.id !== id));
                      if (pinnedTargetPost?.id === id) setPinnedTargetPost(null);
                    }}
                  />
                </div>
              </CollapsibleListItem>
            ))}
          </AnimatePresence>

          {/* End-of-feed momentum bridge — never leave a dead end */}
          <div className="campus-card rounded-[26px] p-5 sm:p-6 text-center space-y-3">
            <p className="font-display text-base sm:text-lg font-bold text-[#0F172A] dark:text-white">
              You&apos;re caught up — keep the streak rolling
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
              Jump straight into a live Arena match or drop a hot take while your combo multiplier is warm.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {onOpenArena && (
                <button
                  type="button"
                  onClick={() => onOpenArena('pulse')}
                  className="min-h-[40px] px-4 rounded-xl campus-btn-primary text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Gamepad2 className="w-3.5 h-3.5" />
                  Play Campus Arena
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  hapticTap('light');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="min-h-[40px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-[#0F172A] dark:text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowUp className="w-3.5 h-3.5" />
                Back to Top
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
