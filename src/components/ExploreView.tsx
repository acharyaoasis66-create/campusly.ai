import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Briefcase,
  Building2,
  ChevronLeft,
  ChevronRight,
  Search,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { useBackButtonClose } from '../lib/backNavigation';
import {
  fetchAllProfiles,
  subscribeCommunities,
  subscribeOpportunities,
  subscribeRecentPosts,
  subscribeStudySpaces,
  toggleFollowUser,
} from '../services/campuslyService';
import type { Community, Opportunity, Post, StudySpace, UserProfile } from '../types/campusly';
import { AdminAccountsPanel } from './AdminAccountsPanel';
import { Avatar } from './Avatar';
import { CollapsibleListItem } from './CollapsibleListItem';
import { PostCard } from './PostCard';
import { VerifiedBadge } from './VerifiedBadge';

interface ExploreViewProps {
  initialQuery?: string;
  onOpenProfile: (uid: string) => void;
  onOpenCommunity: (communityId: string) => void;
  onNavigateTab: (tab: 'study' | 'opportunities') => void;
}

interface SuggestedStudentItem {
  student: UserProfile;
  score: number;
  reason: string;
}

function rankSuggestedStudent(
  student: UserProfile,
  currentUser: UserProfile | null,
  isFollowingOrPending: boolean,
): SuggestedStudentItem {
  let score = isFollowingOrPending ? 0 : 50;
  let reason = `@${student.username}`;

  const myCollege = (currentUser?.college || '').trim().toLowerCase();
  const theirCollege = (student.college || '').trim().toLowerCase();
  const myDept = (currentUser?.department || '').trim().toLowerCase();
  const theirDept = (student.department || '').trim().toLowerCase();
  const myInterests = new Set(
    (currentUser?.interests || []).map((item) => item.trim().toLowerCase()).filter(Boolean),
  );
  const sharedInterest = (student.interests || []).find((item) =>
    myInterests.has(item.trim().toLowerCase()),
  );

  if (myCollege && theirCollege && myCollege === theirCollege) {
    score += 30;
    if (myDept && theirDept && myDept === theirDept) {
      score += 14;
      reason = `${student.department} · Same campus`;
    } else {
      reason = `At ${student.college}`;
    }
  } else if (sharedInterest) {
    score += 20;
    reason = `Into ${sharedInterest}`;
  } else if (myDept && theirDept && myDept === theirDept) {
    score += 15;
    reason = student.department;
  } else if (student.college?.trim()) {
    score += 6;
    reason = student.college.trim();
  } else if (student.department?.trim()) {
    score += 4;
    reason = student.department.trim();
  } else if (student.bio?.trim()) {
    score += 2;
    reason = student.bio.trim();
  }

  if (student.avatarUrl) score += 8;
  if (student.collegeVerified) score += 5;

  return { student, score, reason };
}

export function ExploreView({
  initialQuery = '',
  onOpenProfile,
  onOpenCommunity,
  onNavigateTab,
}: ExploreViewProps) {
  const { profile, followingIds, pendingFollowIds, optimisticSetFollowState } = useAuth();
  const { showToast } = useToast();
  const [searchText, setSearchText] = useState(initialQuery);
  const [filter, setFilter] = useState<'all' | 'students' | 'posts' | 'communities' | 'colleges'>('all');

  const [students, setStudents] = useState<UserProfile[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [communities, setCommunities] = useState<Community[]>([]);
  const [studySpaces, setStudySpaces] = useState<StudySpace[]>([]);
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [loading, setLoading] = useState(true);
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => new Set());
  const [adminModalOpen, setAdminModalOpen] = useState(false);

  const carouselRef = useRef<HTMLDivElement | null>(null);

  useBackButtonClose(Boolean(profile?.isAdmin && adminModalOpen), () => setAdminModalOpen(false));

  useEffect(() => {
    if (!profile?.isAdmin || !adminModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAdminModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [profile?.isAdmin, adminModalOpen]);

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

  const matchingStudents = useMemo(() => {
    const filtered = students.filter((s) => {
      if (s.uid === profile?.uid) return false;
      if (!q && dismissedIds.has(s.uid)) return false;
      if (!q) return true;
      return (
        s.displayName.toLowerCase().includes(q) ||
        s.username.toLowerCase().includes(q) ||
        s.college.toLowerCase().includes(q) ||
        s.department.toLowerCase().includes(q) ||
        s.interests?.some((i) => i.toLowerCase().includes(q))
      );
    });

    return filtered
      .map((student) =>
        rankSuggestedStudent(
          student,
          profile,
          followingIds.has(student.uid) || pendingFollowIds.has(student.uid),
        ),
      )
      .sort((a, b) => b.score - a.score);
  }, [students, q, profile, dismissedIds, followingIds, pendingFollowIds]);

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
    const seen = new Map<string, number>();
    students.forEach((s) => {
      const trimmed = s.college?.trim();
      if (trimmed) {
        seen.set(trimmed, (seen.get(trimmed) || 0) + 1);
      }
    });
    return Array.from(seen.entries())
      .filter(([name]) => !q || name.toLowerCase().includes(q))
      .sort((a, b) => b[1] - a[1])
      .map(([name]) => name);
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

  const handleDismissSuggestion = (student: UserProfile) => {
    setDismissedIds((prev) => {
      const next = new Set(prev);
      next.add(student.uid);
      return next;
    });
    showToast({
      id: `dismiss-suggestion-${student.uid}`,
      title: `Hid ${student.displayName.split(' ')[0]}`,
      action: {
        label: 'Undo',
        onClick: () => {
          setDismissedIds((prev) => {
            const next = new Set(prev);
            next.delete(student.uid);
            return next;
          });
        },
      },
    });
  };

  const slideCarousel = (direction: -1 | 1) => {
    const el = carouselRef.current;
    if (!el) return;
    const step = Math.max(260, Math.round(el.clientWidth * 0.72));
    el.scrollBy({ left: direction * step, behavior: 'smooth' });
  };

  const renderSuggestionCard = (
    item: SuggestedStudentItem,
    layout: 'carousel' | 'grid',
  ) => {
    const { student, reason } = item;
    const isFollowing = followingIds.has(student.uid);
    const isPending = pendingFollowIds.has(student.uid);

    return (
      <div
        key={student.uid}
        className={`campus-card campus-card-interactive rounded-[22px] p-4 flex flex-col items-center text-center relative ${
          layout === 'carousel' ? 'w-[min(45vw,180px)] sm:w-[196px] lg:w-[212px] shrink-0 snap-start' : 'w-full min-w-0'
        }`}
      >
        {!q && (
          <button
            type="button"
            onClick={() => handleDismissSuggestion(student)}
            aria-label={`Dismiss ${student.displayName}`}
            className="absolute top-1.5 right-1.5 w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}

        <button
          type="button"
          onClick={() => onOpenProfile(student.uid)}
          className="flex flex-col items-center w-full min-w-0 pt-1 cursor-pointer group"
        >
          <Avatar
            src={student.avatarUrl}
            name={student.displayName}
            size="lg"
            className="w-16 h-16 ring-2 ring-indigo-500/15 dark:ring-white/15 group-hover:scale-[1.03] transition-transform"
          />
          <div className="mt-2.5 flex items-center justify-center gap-1 w-full min-w-0">
            <span className="text-sm font-bold text-[#0F172A] dark:text-slate-100 truncate group-hover:underline">
              {student.displayName}
            </span>
            <VerifiedBadge
              userId={student.uid}
              isVerified={Boolean(student.isVerified || student.collegeVerified)}
              isFounder={student.isFounder}
              size="sm"
            />
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate w-full">
            @{student.username}
          </p>
          <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300 truncate w-full min-h-[16px]">
            {reason}
          </p>
        </button>

        <button
          type="button"
          onClick={() => void handleFollow(student)}
          className={`mt-3 w-full min-h-[40px] sm:min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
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
  };

  return (
    <div className="space-y-6">
      <div className="space-y-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-2xl sm:text-[30px] font-bold tracking-tight text-[#0F172A] dark:text-white leading-tight">
              Explore Campus
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Find classmates, clubs, trending threads, and study circles across campuses.
            </p>
          </div>
          {profile?.isAdmin && (
            <button
              type="button"
              onClick={() => setAdminModalOpen(true)}
              className="min-h-[42px] sm:min-h-[38px] px-3.5 py-2 rounded-2xl text-xs font-semibold inline-flex items-center gap-1.5 border border-slate-900/10 dark:border-white/10 bg-white/90 dark:bg-[#101522] text-[#0F172A] dark:text-white hover:bg-slate-50 dark:hover:bg-white/5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <ShieldCheck className="w-4 h-4 text-indigo-500 shrink-0" />
              <span>Accounts</span>
            </button>
          )}
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Search people, posts, communities, or colleges..."
            className="w-full min-h-[46px] pl-11 pr-4 py-2.5 text-[16px] sm:text-sm rounded-2xl border border-slate-900/[0.08] dark:border-white/[0.09] bg-white/90 dark:bg-[#101522]/90 backdrop-blur-md shadow-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/35 focus:border-indigo-500 transition-all"
          />
        </div>

        <div className="-mx-3 px-3 sm:mx-0 sm:px-0 overflow-x-auto no-scrollbar" data-no-flip-swipe>
          <div className="flex items-center gap-1.5 pb-1 w-max min-w-full">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'students', label: 'People' },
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

      {/* Instagram-style Suggested For You Profile Cards */}
      {(filter === 'all' || filter === 'students') && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-[#0F172A] dark:text-white">
                {q ? 'Matching people' : 'Suggested for you'}
              </h2>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {filter === 'all' && matchingStudents.length > 2 && (
                <div className="hidden sm:flex items-center gap-1 mr-1">
                  <button
                    type="button"
                    onClick={() => slideCarousel(-1)}
                    aria-label="Previous suggestions"
                    className="w-9 h-9 rounded-full border border-slate-900/[0.08] dark:border-white/[0.1] bg-white/80 dark:bg-[#101522] flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white transition-colors cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => slideCarousel(1)}
                    aria-label="Next suggestions"
                    className="w-9 h-9 rounded-full border border-slate-900/[0.08] dark:border-white/[0.1] bg-white/80 dark:bg-[#101522] flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white transition-colors cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}

              {filter === 'all' && matchingStudents.length > 0 && (
                <button
                  type="button"
                  onClick={() => setFilter('students')}
                  className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer px-1 py-1"
                >
                  See all
                </button>
              )}

              {filter === 'students' && (
                <button
                  type="button"
                  onClick={() => setFilter('all')}
                  className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer px-1 py-1"
                >
                  Slider view
                </button>
              )}
            </div>
          </div>

          {loading ? (
            <div
              className="-mx-3 px-3 sm:mx-0 sm:px-0 flex gap-3 overflow-x-auto no-scrollbar pb-2"
              data-no-flip-swipe
            >
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="w-[min(45vw,180px)] sm:w-[196px] lg:w-[212px] shrink-0 campus-card rounded-[22px] p-4 flex flex-col items-center gap-2.5"
                >
                  <div className="w-16 h-16 rounded-full campus-skeleton" />
                  <div className="h-3.5 w-24 rounded-md campus-skeleton" />
                  <div className="h-2.5 w-20 rounded-md campus-skeleton" />
                  <div className="h-9 w-full rounded-xl campus-skeleton mt-1" />
                </div>
              ))}
            </div>
          ) : matchingStudents.length === 0 ? (
            <div className="campus-card rounded-[24px] p-6 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-slate-500">
                {q ? 'No people match your search yet.' : 'You dismissed all current suggestions.'}
              </p>
              {!q && dismissedIds.size > 0 && (
                <button
                  type="button"
                  onClick={() => setDismissedIds(new Set())}
                  className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  Show suggestions again
                </button>
              )}
            </div>
          ) : filter === 'all' ? (
            <div
              ref={carouselRef}
              data-no-flip-swipe
              className="-mx-3 px-3 sm:mx-0 sm:px-0 flex gap-3 overflow-x-auto snap-x snap-mandatory scroll-smooth no-scrollbar pb-2"
            >
              <AnimatePresence initial={false}>
                {matchingStudents.slice(0, 18).map((item) => (
                  <CollapsibleListItem key={item.student.uid} axis="x" className="shrink-0">
                    {renderSuggestionCard(item, 'carousel')}
                  </CollapsibleListItem>
                ))}
              </AnimatePresence>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-3 2xl:grid-cols-4 gap-3">
              <AnimatePresence initial={false}>
                {matchingStudents.slice(0, 36).map((item) => (
                  <CollapsibleListItem key={item.student.uid}>
                    {renderSuggestionCard(item, 'grid')}
                  </CollapsibleListItem>
                ))}
              </AnimatePresence>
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
            {collegesList.map((collegeName) => (
              <button
                key={collegeName}
                type="button"
                onClick={() => setSearchText(collegeName)}
                className="campus-card campus-card-interactive rounded-[22px] p-4 text-left flex items-center justify-between gap-3 cursor-pointer"
              >
                <span className="text-sm font-semibold text-[#0F172A] dark:text-slate-100 truncate">
                  {collegeName}
                </span>
                <span className="text-xs font-medium text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-1 shrink-0">
                  <span>Explore</span>
                  <ChevronRight className="w-3.5 h-3.5" />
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
              <AnimatePresence initial={false}>
                {matchingPosts.map((p) => (
                  <CollapsibleListItem key={p.id}>
                    <PostCard
                      post={p}
                      onOpenProfile={onOpenProfile}
                      onOpenCommunity={onOpenCommunity}
                      onDeleted={(id) => setPosts((prev) => prev.filter((item) => item.id !== id))}
                    />
                  </CollapsibleListItem>
                ))}
              </AnimatePresence>
            </div>
          )}
        </section>
      )}

      {/* Admin-Only Accounts & Emails Modal */}
      {profile?.isAdmin && adminModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Campusly Admin Accounts Directory"
          onClick={(e) => {
            if (e.target === e.currentTarget) setAdminModalOpen(false);
          }}
        >
          <div className="w-full sm:max-w-4xl max-h-[88dvh] bg-white dark:bg-[#101522] border border-slate-900/10 dark:border-white/12 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-900/[0.08] dark:border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldCheck className="w-4.5 h-4.5 text-indigo-500 shrink-0" />
                <h2 className="font-display text-base font-bold text-[#0F172A] dark:text-white truncate">
                  Campusly Accounts Directory
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setAdminModalOpen(false)}
                aria-label="Close accounts directory"
                className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-slate-500 hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-4.5 h-4.5" />
              </button>
            </div>
            <div className="p-4 sm:p-5 overflow-y-auto">
              <AdminAccountsPanel
                compactHeader
                onOpenProfile={(uid) => {
                  setAdminModalOpen(false);
                  onOpenProfile(uid);
                }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
