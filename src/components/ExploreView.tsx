import { useEffect, useMemo, useState } from 'react';
import { Briefcase, BookOpen, Building2, Search, Users } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  fetchAllProfiles,
  subscribeCommunities,
  subscribeOpportunities,
  subscribeRecentPosts,
  subscribeStudySpaces,
  toggleFollowUser,
} from '../services/campuslyService';
import type { Community, Opportunity, Post, StudySpace, UserProfile } from '../types/campusly';
import { Avatar } from './Avatar';
import { PostCard } from './PostCard';

interface ExploreViewProps {
  initialQuery?: string;
  onOpenProfile: (uid: string) => void;
  onOpenCommunity: (communityId: string) => void;
  onNavigateTab: (tab: 'study' | 'opportunities') => void;
}

export function ExploreView({
  initialQuery = '',
  onOpenProfile,
  onOpenCommunity,
  onNavigateTab,
}: ExploreViewProps) {
  const { profile, followingIds, pendingFollowIds, optimisticSetFollowState } = useAuth();
  const [searchText, setSearchText] = useState(initialQuery);
  const [filter, setFilter] = useState<'all' | 'students' | 'posts' | 'communities' | 'colleges'>('all');

  const [students, setStudents] = useState<UserProfile[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [communities, setCommunities] = useState<Community[]>([]);
  const [studySpaces, setStudySpaces] = useState<StudySpace[]>([]);
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setSearchText(initialQuery);
  }, [initialQuery]);

  useEffect(() => {
    let active = true;
    fetchAllProfiles(60).then((list) => {
      if (active) {
        setStudents(list);
        setLoading(false);
      }
    });
    const unsubPosts = subscribeRecentPosts(setPosts, { maxCount: 40 });
    const unsubComms = subscribeCommunities(setCommunities);
    const unsubStudy = subscribeStudySpaces(setStudySpaces);
    const unsubOpps = subscribeOpportunities(setOpportunities);
    return () => {
      active = false;
      unsubPosts();
      unsubComms();
      unsubStudy();
      unsubOpps();
    };
  }, []);

  const q = searchText.trim().toLowerCase();

  const matchingStudents = useMemo(
    () =>
      students.filter((s) => {
        if (s.uid === profile?.uid) return false;
        if (!q) return true;
        return (
          s.displayName.toLowerCase().includes(q) ||
          s.username.toLowerCase().includes(q) ||
          s.college.toLowerCase().includes(q) ||
          s.department.toLowerCase().includes(q) ||
          s.interests?.some((i) => i.toLowerCase().includes(q))
        );
      }),
    [students, q, profile?.uid],
  );

  const matchingPosts = useMemo(() => {
    const sorted = [...posts].sort((a, b) => {
      const aScore = Object.values(a.reactionCounts || {}).reduce((s, n) => s + n, 0) + (a.commentsCount || 0);
      const bScore = Object.values(b.reactionCounts || {}).reduce((s, n) => s + n, 0) + (b.commentsCount || 0);
      return bScore - aScore;
    });
    if (!q) return sorted.slice(0, 12);
    return sorted.filter(
      (p) =>
        p.content.toLowerCase().includes(q) ||
        p.authorDisplayName.toLowerCase().includes(q) ||
        p.authorCollege.toLowerCase().includes(q),
    );
  }, [posts, q]);

  const matchingCommunities = useMemo(
    () =>
      communities.filter(
        (c) =>
          !q ||
          c.name.toLowerCase().includes(q) ||
          c.category.toLowerCase().includes(q) ||
          c.college.toLowerCase().includes(q) ||
          c.description.toLowerCase().includes(q),
      ),
    [communities, q],
  );

  const collegesList = useMemo(() => {
    const counts = new Map<string, number>();
    students.forEach((s) => {
      if (s.college?.trim()) {
        counts.set(s.college.trim(), (counts.get(s.college.trim()) || 0) + 1);
      }
    });
    return Array.from(counts.entries())
      .filter(([name]) => !q || name.toLowerCase().includes(q))
      .sort((a, b) => b[1] - a[1]);
  }, [students, q]);

  const handleFollow = async (target: UserProfile) => {
    if (!profile) return;
    const isFollowing = followingIds.has(target.uid);
    const isPending = pendingFollowIds.has(target.uid);
    const currentlyActive = isFollowing || isPending;
    const prevState: 'none' | 'pending' | 'accepted' = isFollowing
      ? 'accepted'
      : isPending
        ? 'pending'
        : 'none';
    const optimisticNext = currentlyActive ? 'none' : target.isPrivate ? 'pending' : 'accepted';

    optimisticSetFollowState(target.uid, optimisticNext);
    try {
      await toggleFollowUser(profile, target, currentlyActive);
    } catch {
      optimisticSetFollowState(target.uid, prevState);
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-3.5">
        <div>
          <h1 className="font-display text-2xl sm:text-[30px] font-bold tracking-tight text-[#0F172A] dark:text-white leading-tight">
            Explore Campus
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Find classmates, clubs, trending threads, and study circles across campuses.
          </p>
        </div>
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Search students, posts, communities, or colleges..."
            className="w-full min-h-[46px] pl-11 pr-4 py-2.5 text-[16px] sm:text-sm rounded-2xl border border-slate-900/[0.08] dark:border-white/[0.09] bg-white/90 dark:bg-[#101522]/90 backdrop-blur-md shadow-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/35 focus:border-indigo-500 transition-all"
          />
        </div>

        <div className="-mx-3 px-3 sm:mx-0 sm:px-0 overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-1.5 pb-1 w-max min-w-full">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'students', label: 'Students' },
                { id: 'posts', label: 'Trending Posts' },
                { id: 'communities', label: 'Communities' },
                { id: 'colleges', label: 'Colleges' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`min-h-[42px] sm:min-h-[38px] px-4 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  filter === tab.id
                    ? 'bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] shadow-sm'
                    : 'bg-white/90 dark:bg-[#101522] text-slate-600 dark:text-slate-400 border border-slate-900/[0.07] dark:border-white/[0.08] hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Students & Suggested Accounts */}
      {(filter === 'all' || filter === 'students') && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[#0F172A] dark:text-white">
              {q ? 'Matching students' : 'Students on Campusly'}
            </h2>
            <span className="text-xs font-mono text-slate-500 tabular-nums">{matchingStudents.length} found</span>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[0, 1].map((i) => (
                <div key={i} className="campus-card rounded-[22px] p-4 flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full campus-skeleton shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3.5 w-28 rounded-md campus-skeleton" />
                    <div className="h-2.5 w-40 rounded-md campus-skeleton" />
                  </div>
                </div>
              ))}
            </div>
          ) : matchingStudents.length === 0 ? (
            <div className="campus-card rounded-[24px] p-6 text-sm text-slate-500">
              No students match your search yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {matchingStudents.slice(0, filter === 'students' ? 30 : 4).map((student) => {
                const isFollowing = followingIds.has(student.uid);
                const isPending = pendingFollowIds.has(student.uid);
                return (
                  <div
                    key={student.uid}
                    className="campus-card campus-card-interactive rounded-[22px] p-4 flex items-center justify-between gap-3"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenProfile(student.uid)}
                      className="flex items-center gap-3 min-w-0 text-left cursor-pointer"
                    >
                      <Avatar src={student.avatarUrl} name={student.displayName} size="md" />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#0F172A] dark:text-slate-100 truncate">
                          {student.displayName}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          @{student.username}
                          {student.college ? ` · ${student.college}` : ''}
                        </p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleFollow(student)}
                      className={`min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-semibold shrink-0 transition-all cursor-pointer ${
                        isFollowing
                          ? 'border border-slate-900/12 dark:border-white/12 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/5'
                          : isPending
                            ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                            : 'campus-btn-primary'
                      }`}
                    >
                      {isFollowing ? 'Following' : isPending ? 'Requested' : 'Follow'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Colleges Directory */}
      {(filter === 'all' || filter === 'colleges') && collegesList.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-base font-bold text-[#0F172A] dark:text-white flex items-center gap-2">
            <span className="w-6 h-6 rounded-lg bg-indigo-500/12 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <Building2 className="w-3.5 h-3.5" />
            </span>
            <span>Active Colleges</span>
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {collegesList.map(([collegeName, count]) => (
              <button
                key={collegeName}
                type="button"
                onClick={() => setSearchText(collegeName)}
                className="campus-card campus-card-interactive rounded-[22px] p-4 text-left flex items-center justify-between gap-3 cursor-pointer"
              >
                <span className="text-sm font-semibold text-[#0F172A] dark:text-slate-100 truncate">
                  {collegeName}
                </span>
                <span className="text-xs font-mono text-slate-500 tabular-nums shrink-0">
                  {count} {count === 1 ? 'student' : 'students'}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Communities */}
      {(filter === 'all' || filter === 'communities') && (
        <section className="space-y-3">
          <h2 className="font-display text-base font-bold text-[#0F172A] dark:text-white flex items-center gap-2">
            <span className="w-6 h-6 rounded-lg bg-violet-500/12 text-violet-600 dark:text-violet-400 flex items-center justify-center">
              <Users className="w-3.5 h-3.5" />
            </span>
            <span>Popular Communities</span>
          </h2>
          {matchingCommunities.length === 0 ? (
            <p className="text-xs text-slate-500">No communities match your search.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {matchingCommunities.slice(0, filter === 'communities' ? 20 : 4).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onOpenCommunity(c.id)}
                  className="campus-card campus-card-interactive rounded-[22px] p-4 text-left space-y-1.5 cursor-pointer"
                >
                  <p className="font-display text-sm font-bold text-[#0F172A] dark:text-slate-100 truncate">
                    {c.name}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                    {c.description}
                  </p>
                  <p className="text-[11px] text-slate-500 tabular-nums pt-1 font-medium">
                    {c.category} · {c.memberCount} {c.memberCount === 1 ? 'member' : 'members'}
                  </p>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Academic Study Spaces & Opportunities Quick Links */}
      {filter === 'all' && (studySpaces.length > 0 || opportunities.length > 0) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => onNavigateTab('study')}
            className="campus-card campus-card-interactive rounded-[22px] p-4 text-left flex items-start gap-3 cursor-pointer"
          >
            <div className="w-10 h-10 rounded-2xl bg-indigo-500/12 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <BookOpen className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <p className="font-display text-sm font-bold text-[#0F172A] dark:text-white">
                Study Spaces ({studySpaces.length})
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                {studySpaces[0]?.title || 'Collaborate on notes, Q&A, and live study rooms.'}
              </p>
            </div>
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('opportunities')}
            className="campus-card campus-card-interactive rounded-[22px] p-4 text-left flex items-start gap-3 cursor-pointer"
          >
            <div className="w-10 h-10 rounded-2xl bg-[#FF5C35]/12 text-[#FF5C35] dark:text-[#FF7A56] flex items-center justify-center shrink-0">
              <Briefcase className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <p className="font-display text-sm font-bold text-[#0F172A] dark:text-white">
                Opportunities ({opportunities.length})
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                {opportunities[0]?.title || 'Track internships, hackathons, and scholarships.'}
              </p>
            </div>
          </button>
        </div>
      )}

      {/* Trending Discussions */}
      {(filter === 'all' || filter === 'posts') && (
        <section className="space-y-3">
          <h2 className="font-display text-base font-bold text-[#0F172A] dark:text-white">
            {q ? 'Matching discussions' : 'Trending discussions'}
          </h2>
          {matchingPosts.length === 0 ? (
            <div className="campus-card rounded-[24px] p-6 text-sm text-slate-500">
              No discussions match your search yet.
            </div>
          ) : (
            <div className="space-y-4">
              {matchingPosts.map((p) => (
                <PostCard
                  key={p.id}
                  post={p}
                  onOpenProfile={onOpenProfile}
                  onOpenCommunity={onOpenCommunity}
                />
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
