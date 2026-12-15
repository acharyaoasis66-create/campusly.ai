import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { fetchFeedPosts, subscribeRecentPosts } from '../services/campuslyService';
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
}: FeedViewProps) {
  const { profile, followingIds, bookmarkedPostIds } = useAuth();
  const [tab, setTab] = useState<FeedTab>('for_you');
  const [posts, setPosts] = useState<Post[]>([]);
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
    if (tab === 'saved') {
      return posts.filter((p) => bookmarkedPostIds.has(p.id));
    }
    if (tab === 'following') {
      return posts.filter(
        (p) => p.authorId === profile?.uid || followingIds.has(p.authorId),
      );
    }
    if (tab === 'campus') {
      const myCollege = (profile?.college || '').trim().toLowerCase();
      if (!myCollege) {
        return posts.filter((p) => p.feedScope === 'campus' || p.authorId === profile?.uid);
      }
      return posts.filter(
        (p) =>
          p.authorCollege?.trim().toLowerCase() === myCollege ||
          p.feedScope === 'campus',
      );
    }
    return posts;
  }, [posts, tab, profile, followingIds, bookmarkedPostIds]);

  const firstName = (profile?.displayName || '').trim().split(/\s+/)[0] || 'there';

  return (
    <div className="space-y-5 animate-campus-fade">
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
        <div className="space-y-4">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="campus-card rounded-3xl p-5 space-y-3 animate-pulse"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-slate-200 dark:bg-slate-800" />
                <div className="space-y-1.5 flex-1">
                  <div className="h-3.5 w-32 bg-slate-200 dark:bg-slate-800 rounded" />
                  <div className="h-3 w-24 bg-slate-100 dark:bg-slate-800/60 rounded" />
                </div>
              </div>
              <div className="h-4 w-4/5 bg-slate-200 dark:bg-slate-800 rounded" />
              <div className="h-4 w-2/3 bg-slate-100 dark:bg-slate-800/60 rounded" />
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
            <PostCard
              key={post.id}
              post={post}
              onOpenProfile={onOpenProfile}
              onOpenCommunity={onOpenCommunity}
              onDeleted={(id) => setPosts((prev) => prev.filter((p) => p.id !== id))}
            />
          ))}
        </div>
      )}
    </div>
  );
}
