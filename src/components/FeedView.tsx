import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { fetchFeedPosts, fetchPostById, subscribeRecentPosts } from '../services/campuslyService';
import type { Post } from '../types/campusly';
import { PostCard } from './PostCard';
import { PostComposer } from './PostComposer';
import { StoriesBar } from './StoriesBar';

type FeedTab = 'for_you' | 'following' | 'campus' | 'saved';

interface FeedViewProps {
  onOpenProfile: (uid: string) => void;
  onOpenCommunity: (communityId: string) => void;
  onOpenConversation?: (conversationId: string) => void;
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
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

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
      const timer = window.setTimeout(() => {
        const el = document.getElementById(`post-${highlightedPostId}`);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 180);
      return () => window.clearTimeout(timer);
    }

    let active = true;
    void fetchPostById(highlightedPostId)
      .then((found) => {
        if (!active || !found) return;
        setPinnedTargetPost(found);
        window.setTimeout(() => {
          const el = document.getElementById(`post-${highlightedPostId}`);
          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 180);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [highlightedPostId, posts]);

  const handleRefresh = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const { posts: latest } = await fetchFeedPosts({ pageSize: 40 });
      setPosts(latest);
    } catch {
      // Non-blocking refresh failure
    } finally {
      window.setTimeout(() => setRefreshing(false), 350);
    }
  }, [refreshing]);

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

  return (
    <div className="space-y-5">
      {/* Editorial Campus Greeting Header */}
      <div className="flex items-end justify-between gap-4 pb-1 border-b border-slate-900/[0.08] dark:border-white/[0.08]">
        <div className="pb-3 min-w-0">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
            {[profile?.college, profile?.department].filter(Boolean).join(' · ') || 'Campus Commons'}
          </p>
          <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-[-0.028em] text-[#121417] dark:text-white leading-tight truncate">
            {getTimeGreeting()}, {firstName}
          </h1>
        </div>

        <button
          type="button"
          onClick={handleRefresh}
          aria-label="Refresh feed"
          className="mb-2.5 min-h-[40px] min-w-[40px] sm:px-3 rounded-xl border border-slate-900/10 dark:border-white/10 bg-white dark:bg-[#121722] hover:border-[#2553FF]/40 text-slate-600 dark:text-slate-300 inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors active:scale-95 shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-[#2553FF]' : ''}`} />
          <span className="hidden sm:inline">Refresh</span>
        </button>
      </div>

      {/* Deep-linked post indicator banner */}
      {highlightedPostId && (
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl bg-[#2553FF]/[0.07] dark:bg-[#4B74FF]/12 border border-[#2553FF]/20 dark:border-[#4B74FF]/25 text-xs">
          <span className="font-medium text-[#121417] dark:text-slate-100">
            Showing highlighted {highlightedCommentId ? 'mention in comments' : 'post'}
          </span>
          {onClearHighlight && (
            <button
              type="button"
              onClick={onClearHighlight}
              aria-label="Dismiss highlight"
              className="inline-flex items-center gap-1 font-semibold text-[#2553FF] dark:text-[#6E92FF] hover:underline cursor-pointer"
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

      {/* Scrollable Touch-Friendly Segmented Feed Switcher */}
      <div className="flex items-center gap-1 p-1 bg-[#EAE7DF] dark:bg-[#121722] rounded-2xl border border-slate-900/[0.06] dark:border-white/[0.07] overflow-x-auto no-scrollbar">
        {(
          [
            { id: 'for_you', label: 'For You' },
            { id: 'following', label: 'Following' },
            { id: 'campus', label: 'Campus' },
            { id: 'saved', label: 'Saved' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`flex-1 min-h-[40px] px-3.5 py-1.5 text-xs font-semibold rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              tab === item.id
                ? 'bg-white dark:bg-[#1C2536] text-[#121417] dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-[#121417] dark:hover:text-white'
            }`}
          >
            {item.label}
            {item.id === 'saved' && bookmarkedPostIds.size > 0 && (
              <span className="ml-1.5 font-mono text-[10px] opacity-70 tabular-nums">
                {bookmarkedPostIds.size}
              </span>
            )}
          </button>
        ))}
      </div>

      {tab !== 'saved' && (
        <PostComposer
          defaultScope={tab === 'campus' ? 'campus' : 'public'}
          onPostCreated={(newPost) => {
            setPosts((prev) => (prev.some((p) => p.id === newPost.id) ? prev : [newPost, ...prev]));
          }}
        />
      )}

      {loading ? (
        <div className="space-y-4" aria-busy="true" aria-label="Loading campus posts">
          {[1, 2, 3].map((n) => (
            <div key={n} className="campus-card rounded-3xl p-5 space-y-4">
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
        <div className="campus-card rounded-3xl p-8 sm:p-10 text-center space-y-2.5">
          <h3 className="font-display text-xl font-bold text-[#121417] dark:text-white">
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
          {filteredPosts.map((post) => (
            <div key={post.id} id={`post-${post.id}`}>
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
          ))}
        </div>
      )}
    </div>
  );
}
