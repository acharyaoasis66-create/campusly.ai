import { useEffect, useMemo, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { seedStarterCampusContent } from '../lib/seedData';
import { subscribeRecentPosts } from '../services/firestoreService';
import type { Post } from '../types/campusly';
import { PostCard } from './PostCard';
import { PostComposer } from './PostComposer';

type FeedTab = 'for_you' | 'following' | 'campus';

interface FeedViewProps {
  onOpenProfile: (uid: string) => void;
  onOpenCommunity: (communityId: string) => void;
}

export function FeedView({ onOpenProfile, onOpenCommunity }: FeedViewProps) {
  const { profile, followingIds } = useAuth();
  const [tab, setTab] = useState<FeedTab>('for_you');
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [seedNote, setSeedNote] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    const unsub = subscribeRecentPosts((items) => {
      setPosts(items);
      setLoading(false);
    });
    return unsub;
  }, []);

  const filteredPosts = useMemo(() => {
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
  }, [posts, tab, profile, followingIds]);

  const handleSeed = async () => {
    if (!profile || seeding) return;
    setSeeding(true);
    setSeedNote(null);
    try {
      const added = await seedStarterCampusContent(profile);
      if (!added) {
        setSeedNote('Starter campus pack and sample photos are already loaded.');
      }
    } catch (err) {
      setSeedNote(err instanceof Error ? err.message : 'Unable to populate starter pack.');
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Instant Segmented Feed Switcher */}
      <div className="flex items-center justify-between gap-4 pb-1">
        <div className="flex items-center gap-1 p-1 bg-[#EAE7DF] dark:bg-[#121722] rounded-2xl border border-slate-900/[0.05] dark:border-white/[0.06]">
          {(
            [
              { id: 'for_you', label: 'For You' },
              { id: 'following', label: 'Following' },
              { id: 'campus', label: 'Campus' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`min-h-[36px] px-4 py-1.5 text-xs font-semibold rounded-xl transition-all whitespace-nowrap shrink-0 ${
                tab === item.id
                  ? 'bg-white dark:bg-[#1C2536] text-[#121417] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-[#121417] dark:hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        {profile?.college && (
          <span className="hidden sm:inline text-xs font-medium text-slate-500 dark:text-slate-400 truncate max-w-[210px]">
            {profile.college}
          </span>
        )}
      </div>

      <PostComposer
        defaultScope={tab === 'campus' ? 'campus' : 'public'}
        onPostCreated={(newPost) => {
          setPosts((prev) => (prev.some((p) => p.id === newPost.id) ? prev : [newPost, ...prev]));
        }}
      />

      {seedNote && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 rounded-xl px-4 py-2.5 text-xs text-amber-800 dark:text-amber-300">
          {seedNote}
        </div>
      )}

      {!loading && tab === 'for_you' && posts.length > 0 && posts.length < 3 && (
        <div className="campus-card rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs space-y-0.5">
            <p className="font-semibold text-[#121417] dark:text-white">
              Preview photo galleries, polls, communities & events
            </p>
            <p className="text-slate-500 dark:text-slate-400">
              Load starter campus posts with photography, clubs, study notes, and sample listings.
            </p>
          </div>
          <button
            type="button"
            disabled={seeding}
            onClick={handleSeed}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl campus-btn-primary text-xs font-semibold disabled:opacity-60 shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{seeding ? 'Loading pack...' : 'Load sample photos & pack'}</span>
          </button>
        </div>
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
        <div className="campus-card rounded-3xl p-9 text-center space-y-3">
          <h3 className="font-display text-xl font-bold text-[#121417] dark:text-white">
            {tab === 'following'
              ? 'Your Following feed is quiet'
              : tab === 'campus'
                ? 'No posts from your campus yet'
                : 'Start your campus conversation'}
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            {tab === 'following'
              ? 'Follow fellow students in Explore to see their updates here.'
              : 'Publish your first post above or populate starter campus communities, photo posts, study spaces, and sample listings.'}
          </p>
          {posts.length === 0 && (
            <button
              type="button"
              disabled={seeding}
              onClick={handleSeed}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl campus-btn-primary text-xs font-semibold disabled:opacity-60"
            >
              <Sparkles className="w-4 h-4" />
              <span>{seeding ? 'Populating...' : 'Populate starter campus pack'}</span>
            </button>
          )}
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
