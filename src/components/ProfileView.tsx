import React, { useEffect, useRef, useState } from 'react';
import {
  Award,
  BadgeCheck,
  Bookmark,
  Check,
  Clock,
  Edit3,
  Flag,
  Lock,
  MessageSquare,
  Share2,
  Upload,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { useBackButtonClose } from '../lib/backNavigation';
import {
  ACADEMIC_DEPARTMENTS,
  ACADEMIC_YEARS,
  isSafeUrl,
  POPULAR_COLLEGES,
} from '../lib/constants';
import {
  ensureConversation,
  fetchAdminReports,
  fetchAdminVerificationRequests,
  fetchBookmarkedPosts,
  fetchFeedPosts,
  fetchFollowersAndFollowing,
  fetchMyVerificationRequest,
  fetchUserProfile,
  respondToFollowRequest,
  toggleFollowUser,
  uploadMediaFile,
} from '../services/campuslyService';
import { fetchUserQuestStats } from '../services/questsService';
import type {
  FollowEdge,
  Post,
  UserProfile,
  UserQuestStats,
  VerificationRequestRecord,
} from '../types/campusly';
import { AdminReportsPanel } from './AdminReportsPanel';
import { AdminVerificationPanel } from './AdminVerificationPanel';
import { Avatar } from './Avatar';
import { CollapsibleListItem } from './CollapsibleListItem';
import { FounderProfileHero } from './FounderProfileHero';
import { PostCard } from './PostCard';
import { VerificationRequestModal } from './VerificationRequestModal';
import { VerifiedBadge } from './VerifiedBadge';

interface ProfileViewProps {
  targetUid: string;
  onOpenProfile: (uid: string) => void;
  onOpenCommunity: (communityId: string) => void;
  onStartChat: (conversationId: string) => void;
}

export function ProfileView({
  targetUid,
  onOpenProfile,
  onOpenCommunity,
  onStartChat,
}: ProfileViewProps) {
  const {
    profile: currentUser,
    bookmarkedPostIds,
    followingIds,
    pendingFollowIds,
    updateOwnProfile,
    optimisticSetFollowState,
  } = useAuth();
  const { showToast } = useToast();

  const isOwn = currentUser?.uid === targetUid;
  const [viewedProfile, setViewedProfile] = useState<UserProfile | null>(
    isOwn ? currentUser : null,
  );
  const [posts, setPosts] = useState<Post[]>([]);
  const [bookmarkedPosts, setBookmarkedPosts] = useState<Post[]>([]);
  const [followers, setFollowers] = useState<FollowEdge[]>([]);
  const [following, setFollowing] = useState<FollowEdge[]>([]);
  const [pendingRequests, setPendingRequests] = useState<FollowEdge[]>([]);
  const [activeTab, setActiveTab] = useState<'posts' | 'bookmarks' | 'reports' | 'verification'>('posts');
  const [listModal, setListModal] = useState<'followers' | 'following' | 'requests' | null>(null);
  const [listProfiles, setListProfiles] = useState<UserProfile[]>([]);
  const [editOpen, setEditOpen] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [loading, setLoading] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);
  const [questStats, setQuestStats] = useState<UserQuestStats | null>(null);
  const [openReportsCount, setOpenReportsCount] = useState<number>(0);
  const [pendingVerificationsCount, setPendingVerificationsCount] = useState<number>(0);
  const [myVerificationReq, setMyVerificationReq] = useState<VerificationRequestRecord | null>(null);
  const [verifyModalOpen, setVerifyModalOpen] = useState(false);

  // Edit profile form state
  const [editForm, setEditForm] = useState({
    displayName: '',
    username: '',
    bio: '',
    college: '',
    department: '',
    course: '',
    academicYear: '',
    avatarUrl: '',
    coverUrl: '',
    isPrivate: false,
  });
  const [editError, setEditError] = useState<string | null>(null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [respondingRequestUid, setRespondingRequestUid] = useState<string | null>(null);
  const copiedShareTimerRef = useRef<number | null>(null);

  const canCloseEdit = !savingEdit && !uploadingAvatar && !uploadingCover;
  useBackButtonClose(Boolean(listModal), () => setListModal(null));
  useBackButtonClose(editOpen, () => {
    if (canCloseEdit) setEditOpen(false);
  });

  useEffect(() => {
    return () => {
      if (copiedShareTimerRef.current) window.clearTimeout(copiedShareTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!listModal && !editOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (editOpen) {
        if (canCloseEdit) setEditOpen(false);
      } else if (listModal) {
        setListModal(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [listModal, editOpen, canCloseEdit]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setActiveTab('posts');

    Promise.all([
      isOwn ? Promise.resolve(currentUser) : fetchUserProfile(targetUid),
      fetchFeedPosts({ authorId: targetUid, pageSize: 30 }),
      fetchFollowersAndFollowing(targetUid),
      fetchUserQuestStats(targetUid).catch(() => null),
    ])
      .then(([prof, postsRes, graph, qStats]) => {
        if (!active) return;
        setViewedProfile(prof);
        setPosts(postsRes.posts);
        setFollowers(graph.followers);
        setFollowing(graph.following);
        setPendingRequests(graph.pendingRequests);
        setQuestStats(qStats);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [targetUid, isOwn, currentUser]);

  useEffect(() => {
    if (!isOwn || activeTab !== 'bookmarks') return;
    fetchBookmarkedPosts(Array.from(bookmarkedPostIds)).then(setBookmarkedPosts);
  }, [isOwn, activeTab, bookmarkedPostIds]);

  // Preload open report & pending verification badge counts for admin's own profile
  useEffect(() => {
    if (!isOwn || !currentUser?.isAdmin) return;
    let active = true;
    fetchAdminReports('open', 100)
      .then((res) => {
        if (active && !res.migrationMissing) setOpenReportsCount(res.reports.length);
      })
      .catch(() => {
        // Non-blocking badge count
      });
    fetchAdminVerificationRequests('pending', 100)
      .then((res) => {
        if (active && !res.migrationMissing) setPendingVerificationsCount(res.requests.length);
      })
      .catch(() => {
        // Non-blocking badge count
      });
    return () => {
      active = false;
    };
  }, [isOwn, currentUser?.isAdmin]);

  // Load current member's verification application status if not already verified
  useEffect(() => {
    if (!isOwn || !currentUser || currentUser.isVerified || currentUser.isFounder) {
      setMyVerificationReq(null);
      return;
    }
    let active = true;
    fetchMyVerificationRequest(currentUser.uid)
      .then((res) => {
        if (active && !res.migrationMissing) setMyVerificationReq(res.request);
      })
      .catch(() => {
        // Non-blocking lookup
      });
    return () => {
      active = false;
    };
  }, [isOwn, currentUser]);

  // Lightweight body class toggle (must stay ABOVE early returns to keep hook order stable)
  const isFounderProfile = Boolean(viewedProfile?.isFounder);
  useEffect(() => {
    if (!isFounderProfile) {
      document.body.classList.remove('is-founder-profile');
      return;
    }
    document.body.classList.add('is-founder-profile');
    return () => {
      document.body.classList.remove('is-founder-profile');
    };
  }, [isFounderProfile]);

  const openListModal = async (type: 'followers' | 'following' | 'requests') => {
    setListModal(type);
    const uids =
      type === 'followers'
        ? followers.map((f) => f.followerId)
        : type === 'following'
          ? following.map((f) => f.targetId)
          : pendingRequests.map((f) => f.followerId);
    const profs = await Promise.all(uids.slice(0, 30).map((u) => fetchUserProfile(u)));
    setListProfiles(profs.filter((p): p is UserProfile => Boolean(p)));
  };

  if (loading || !viewedProfile) {
    return (
      <div className="campus-card rounded-[28px] p-6 space-y-4">
        <div className="h-36 campus-skeleton rounded-2xl" />
        <div className="h-6 w-48 campus-skeleton rounded-lg" />
      </div>
    );
  }

  const isFollowing = followingIds.has(viewedProfile.uid);
  const isPending = pendingFollowIds.has(viewedProfile.uid);
  const isFounder = isFounderProfile;
  const isAdminSelf = isOwn && Boolean(currentUser?.isAdmin);
  const canViewPrivatePosts = isOwn || !viewedProfile.isPrivate || isFollowing;

  const handleFollowToggle = async () => {
    if (!currentUser) return;
    const currentlyActive = isFollowing || isPending;
    const prevState: 'none' | 'pending' | 'accepted' = isFollowing
      ? 'accepted'
      : isPending
        ? 'pending'
        : 'none';
    const nextOptimistic = currentlyActive
      ? 'none'
      : viewedProfile.isPrivate
        ? 'pending'
        : 'accepted';
    optimisticSetFollowState(viewedProfile.uid, nextOptimistic);
    setActionError(null);
    try {
      await toggleFollowUser(currentUser, viewedProfile, currentlyActive);
      const refreshed = await fetchFollowersAndFollowing(viewedProfile.uid);
      setFollowers(refreshed.followers);
    } catch (err) {
      optimisticSetFollowState(viewedProfile.uid, prevState);
      setActionError(err instanceof Error ? err.message : 'Unable to update follow status.');
    }
  };

  const handleMessageClick = async () => {
    if (!currentUser) return;
    setActionError(null);
    try {
      const convId = await ensureConversation(currentUser, viewedProfile);
      onStartChat(convId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to start conversation.');
    }
  };

  const openEditor = () => {
    setEditForm({
      displayName: viewedProfile.displayName,
      username: viewedProfile.username,
      bio: viewedProfile.bio || '',
      college: viewedProfile.college || '',
      department: viewedProfile.department || '',
      course: viewedProfile.course || '',
      academicYear: viewedProfile.academicYear || '',
      avatarUrl: viewedProfile.avatarUrl || '',
      coverUrl: viewedProfile.coverUrl || '',
      isPrivate: Boolean(viewedProfile.isPrivate),
    });
    setEditError(null);
    setEditOpen(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingEdit || uploadingAvatar || uploadingCover) return;
    setSavingEdit(true);
    setEditError(null);
    try {
      await updateOwnProfile(editForm);
      setEditOpen(false);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleShareProfile = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/?u=${viewedProfile.username}`);
      setCopiedShare(true);
      if (copiedShareTimerRef.current) window.clearTimeout(copiedShareTimerRef.current);
      copiedShareTimerRef.current = window.setTimeout(() => setCopiedShare(false), 1800);
      showToast({ id: 'profile-copy', title: 'Profile link copied', tone: 'success' });
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className={`space-y-5 ${isFounder ? 'founder-profile-shell pb-6' : ''}`}>
      {isFounder ? (
        <FounderProfileHero
          profile={viewedProfile}
          isOwn={isOwn}
          isAdminSelf={isAdminSelf}
          isFollowing={isFollowing}
          isPending={isPending}
          followersCount={followers.length}
          followingCount={following.length}
          postsCount={posts.length}
          pendingFollowRequestsCount={pendingRequests.length}
          openReportsCount={openReportsCount}
          pendingVerificationsCount={pendingVerificationsCount}
          questStats={questStats}
          copiedShare={copiedShare}
          actionError={actionError}
          activeTab={activeTab}
          onFollowToggle={handleFollowToggle}
          onMessageClick={handleMessageClick}
          onEditClick={openEditor}
          onShareClick={handleShareProfile}
          onOpenList={openListModal}
          onSelectTab={setActiveTab}
        />
      ) : (
      <section className="campus-card rounded-[28px] overflow-hidden relative">
        {/* Cover Banner */}
        <div className="h-40 sm:h-52 w-full campus-brand-gradient relative overflow-hidden">
          {isSafeUrl(viewedProfile.coverUrl) ? (
            <img
              src={viewedProfile.coverUrl}
              alt={`${viewedProfile.displayName} cover`}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full bg-[radial-gradient(circle_at_top_right,rgba(255,255,255,0.28),transparent_55%),radial-gradient(circle_at_bottom_left,rgba(15,23,42,0.35),transparent_55%)]" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-transparent pointer-events-none" />
        </div>

        <div className="px-4 sm:px-6 pb-5 sm:pb-6">
          <div className="flex flex-wrap items-end justify-between gap-3 -mt-11 relative z-10">
            <Avatar
              src={viewedProfile.avatarUrl}
              name={viewedProfile.displayName}
              size="xl"
              className="ring-4 ring-white dark:ring-[#101522] shadow-xl shrink-0"
            />

            <div className="flex flex-wrap items-center gap-2 pt-12 sm:pt-0">
              {isOwn ? (
                <>
                  {pendingRequests.length > 0 && (
                    <button
                      type="button"
                      onClick={() => openListModal('requests')}
                      className="min-h-[44px] sm:min-h-[38px] px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 text-xs font-semibold border border-amber-200 dark:border-amber-800 cursor-pointer"
                    >
                      {pendingRequests.length} follow{' '}
                      {pendingRequests.length === 1 ? 'request' : 'requests'}
                    </button>
                  )}
                  {!viewedProfile.isVerified && !isFounder && (
                    <button
                      type="button"
                      onClick={() => setVerifyModalOpen(true)}
                      className={`min-h-[44px] sm:min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer border ${
                        myVerificationReq?.status === 'pending'
                          ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-300/60 dark:border-amber-700/60'
                          : 'bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border-sky-300/60 dark:border-sky-700/60 hover:bg-sky-100 dark:hover:bg-sky-900/40'
                      }`}
                    >
                      {myVerificationReq?.status === 'pending' ? (
                        <>
                          <Clock className="w-3.5 h-3.5" />
                          <span>Pending tick</span>
                        </>
                      ) : (
                        <>
                          <BadgeCheck className="w-3.5 h-3.5" />
                          <span>{myVerificationReq?.status === 'rejected' ? 'Reapply' : 'Get verified'}</span>
                        </>
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={openEditor}
                    className="min-h-[44px] sm:min-h-[38px] px-4 py-1.5 rounded-xl border border-slate-900/12 dark:border-white/12 bg-white dark:bg-[#192130] hover:bg-slate-50 dark:hover:bg-[#202A3D] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit profile</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleFollowToggle}
                    className={`min-h-[44px] sm:min-h-[38px] px-4 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                      isFollowing
                        ? 'border border-slate-900/12 dark:border-white/12 hover:bg-slate-50 dark:hover:bg-slate-800'
                        : isPending
                          ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                          : 'campus-btn-primary'
                    }`}
                  >
                    {isFollowing ? (
                      <>
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>Following</span>
                      </>
                    ) : isPending ? (
                      <span>Requested</span>
                    ) : (
                      <>
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>Follow</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleMessageClick}
                    className="min-h-[44px] sm:min-h-[38px] px-4 py-1.5 rounded-xl border border-slate-900/12 dark:border-white/12 bg-white dark:bg-[#192130] hover:bg-slate-50 dark:hover:bg-[#202A3D] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Message</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={handleShareProfile}
                aria-label="Share profile"
                className="min-h-[44px] min-w-[44px] sm:min-h-[38px] sm:min-w-[38px] rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                {copiedShare ? (
                  <Check className="w-4 h-4 text-emerald-600" />
                ) : (
                  <Share2 className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          <div className="mt-3 space-y-2">
            {actionError && <p className="text-xs text-rose-600">{actionError}</p>}
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <span>{viewedProfile.displayName}</span>
                <VerifiedBadge
                  userId={viewedProfile.uid}
                  isVerified={viewedProfile.isVerified}
                  isFounder={false}
                  size="lg"
                />
              </h1>
              {viewedProfile.isPrivate && (
                <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                  <Lock className="w-3.5 h-3.5" />
                  Private
                </span>
              )}
            </div>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              @{viewedProfile.username}
              {viewedProfile.college ? ` · ${viewedProfile.college}` : ''}
              {viewedProfile.department ? ` · ${viewedProfile.department}` : ''}
            </p>
            {(viewedProfile.course || viewedProfile.academicYear) && (
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {[viewedProfile.course, viewedProfile.academicYear].filter(Boolean).join(' · ')}
              </p>
            )}
            {viewedProfile.bio && (
              <p className="text-sm text-slate-800 dark:text-slate-200 pt-1 leading-relaxed">
                {viewedProfile.bio}
              </p>
            )}
            {viewedProfile.interests && viewedProfile.interests.length > 0 && (
              <p className="text-xs text-slate-500 dark:text-slate-400 pt-1">
                Interests: {viewedProfile.interests.join(' · ')}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 pt-2 text-sm">
              <button
                type="button"
                onClick={() => openListModal('followers')}
                className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1 hover:underline tabular-nums cursor-pointer"
              >
                <strong className="text-slate-900 dark:text-white">{followers.length}</strong>{' '}
                <span className="text-slate-500">Followers</span>
              </button>
              <button
                type="button"
                onClick={() => openListModal('following')}
                className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1 hover:underline tabular-nums cursor-pointer"
              >
                <strong className="text-slate-900 dark:text-white">{following.length}</strong>{' '}
                <span className="text-slate-500">Following</span>
              </button>
              <span className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1 tabular-nums">
                <strong className="text-slate-900 dark:text-white">{posts.length}</strong>{' '}
                <span className="text-slate-500">Posts</span>
              </span>
            </div>

            {questStats && (questStats.totalXp > 0 || questStats.badges.length > 0) && (
              <div className="mt-3 pt-3 border-t border-slate-900/[0.07] dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 tabular-nums">
                  <span className="inline-flex items-center gap-1 font-semibold text-[#FF5C35]">
                    <Award className="w-3.5 h-3.5" />
                    Quest Level {questStats.level}
                  </span>
                  <span className="text-slate-400">·</span>
                  <span className="font-mono font-semibold text-[#0F172A] dark:text-white">
                    {questStats.totalXp} XP
                  </span>
                  <span className="text-slate-400">·</span>
                  <span className="text-slate-600 dark:text-slate-400">
                    {questStats.completedCount}{' '}
                    {questStats.completedCount === 1 ? 'quest completed' : 'quests completed'}
                  </span>
                </div>
                {questStats.badges.length > 0 && (
                  <p className="text-slate-500 dark:text-slate-400">
                    Badges: {questStats.badges.slice(0, 4).map((b) => b.label).join(' · ')}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </section>
      )}

      {/* Profile Tabs */}
      {isOwn && (
        <div
          className={`flex items-center gap-1 p-1 rounded-2xl w-fit max-w-full overflow-x-auto no-scrollbar border ${
            isFounder
              ? 'bg-[#0B101D] border-amber-400/25 shadow-md'
              : 'bg-[#EEF1F7] dark:bg-[#101522] border-slate-900/[0.05] dark:border-white/[0.07]'
          }`}
        >
          <button
            type="button"
            onClick={() => setActiveTab('posts')}
            className={`min-h-[42px] sm:min-h-[38px] px-4 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
              activeTab === 'posts'
                ? isFounder
                  ? 'bg-gradient-to-r from-amber-300 to-amber-500 text-slate-950 font-bold shadow-sm'
                  : 'bg-white dark:bg-[#1A2236] text-[#0F172A] dark:text-white shadow-sm'
                : isFounder
                  ? 'text-slate-300 hover:text-amber-200'
                  : 'text-slate-600 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
            }`}
          >
            {isFounder ? 'Dispatches' : 'Posts'}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('bookmarks')}
            className={`min-h-[42px] sm:min-h-[38px] px-4 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'bookmarks'
                ? isFounder
                  ? 'bg-gradient-to-r from-amber-300 to-amber-500 text-slate-950 font-bold shadow-sm'
                  : 'bg-white dark:bg-[#1A2236] text-[#0F172A] dark:text-white shadow-sm'
                : isFounder
                  ? 'text-slate-300 hover:text-amber-200'
                  : 'text-slate-600 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
            }`}
          >
            <Bookmark className="w-3.5 h-3.5" />
            <span>Saved ({bookmarkedPostIds.size})</span>
          </button>
          {isAdminSelf && (
            <>
              <button
                type="button"
                onClick={() => setActiveTab('reports')}
                className={`min-h-[42px] sm:min-h-[38px] px-4 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-all cursor-pointer ${
                  activeTab === 'reports'
                    ? isFounder
                      ? 'bg-rose-500/25 text-rose-200 border border-rose-400/40 shadow-sm'
                      : 'bg-white dark:bg-[#1A2236] text-rose-700 dark:text-rose-300 shadow-sm'
                    : isFounder
                      ? 'text-slate-300 hover:text-rose-200'
                      : 'text-slate-600 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                <Flag className="w-3.5 h-3.5" />
                <span>Reports</span>
                {openReportsCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-600 text-white tabular-nums">
                    {openReportsCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('verification')}
                className={`min-h-[42px] sm:min-h-[38px] px-4 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-all cursor-pointer ${
                  activeTab === 'verification'
                    ? isFounder
                      ? 'bg-sky-500/25 text-sky-200 border border-sky-400/40 shadow-sm'
                      : 'bg-white dark:bg-[#1A2236] text-sky-700 dark:text-sky-300 shadow-sm'
                    : isFounder
                      ? 'text-slate-300 hover:text-sky-200'
                      : 'text-slate-600 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                <BadgeCheck className="w-3.5 h-3.5" />
                <span>Verification</span>
                {pendingVerificationsCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-sky-600 text-white tabular-nums">
                    {pendingVerificationsCount}
                  </span>
                )}
              </button>
            </>
          )}
        </div>
      )}

      {/* Profile Feed, Admin Panels, or Private Gate */}
      {isAdminSelf && activeTab === 'reports' ? (
        <AdminReportsPanel
          onOpenProfile={onOpenProfile}
          onOpenCommunity={onOpenCommunity}
          onOpenCountChange={setOpenReportsCount}
        />
      ) : isAdminSelf && activeTab === 'verification' ? (
        <AdminVerificationPanel
          onOpenProfile={onOpenProfile}
          onPendingCountChange={setPendingVerificationsCount}
        />
      ) : !canViewPrivatePosts ? (
        <div className={`${isFounder ? 'founder-empty-state' : 'bg-white dark:bg-[#131822] border border-slate-200 dark:border-slate-800'} rounded-2xl p-8 text-center space-y-2`}>
          <Lock className={`w-6 h-6 mx-auto ${isFounder ? 'text-amber-400/80' : 'text-slate-400'}`} />
          <h3 className={`text-base font-semibold ${isFounder ? 'text-amber-50' : 'text-slate-900 dark:text-white'}`}>
            This student profile is private
          </h3>
          <p className={`text-sm ${isFounder ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400'}`}>
            Follow @{viewedProfile.username} to view their posts and updates once approved.
          </p>
        </div>
      ) : activeTab === 'bookmarks' ? (
        bookmarkedPosts.length === 0 ? (
          <div className={`${isFounder ? 'founder-empty-state text-amber-100/75' : 'bg-white dark:bg-[#131822] border border-slate-200 dark:border-slate-800 text-slate-500'} rounded-2xl p-8 text-center text-sm`}>
            No bookmarked posts yet. Save posts from your feed to revisit them here.
          </div>
        ) : (
          <div className="space-y-4">
            <AnimatePresence initial={false}>
              {bookmarkedPosts.map((p) => (
                <CollapsibleListItem key={p.id}>
                  <PostCard
                    post={p}
                    onOpenProfile={onOpenProfile}
                    onOpenCommunity={onOpenCommunity}
                    onDeleted={(id) => {
                      setBookmarkedPosts((prev) => prev.filter((item) => item.id !== id));
                      setPosts((prev) => prev.filter((item) => item.id !== id));
                    }}
                  />
                </CollapsibleListItem>
              ))}
            </AnimatePresence>
          </div>
        )
      ) : posts.length === 0 ? (
        <div className={`${isFounder ? 'founder-empty-state text-amber-100/75' : 'bg-white dark:bg-[#131822] border border-slate-200 dark:border-slate-800 text-slate-500'} rounded-2xl p-8 text-center text-sm`}>
          {isFounder ? 'No founder dispatches published yet.' : 'No posts published yet.'}
        </div>
      ) : (
        <div className="space-y-4">
          <AnimatePresence initial={false}>
            {posts.map((p) => (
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

      {/* Followers / Following / Requests Modal */}
      {listModal && (
        <div
          onClick={() => setListModal(null)}
          className="fixed inset-0 z-50 h-[100dvh] bg-black/65 sm:backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full sm:max-w-md border rounded-t-[28px] sm:rounded-3xl p-5 pb-sheet-safe sm:pb-5 space-y-4 max-h-[90dvh] overflow-y-auto overscroll-contain-sheet animate-sheet-up ${
              isFounder
                ? 'founder-modal-surface'
                : 'bg-white dark:bg-[#131822] border-slate-200 dark:border-slate-800'
            }`}
          >
            <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto -mt-1" />
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold capitalize">{listModal}</h3>
              <button
                type="button"
                onClick={() => setListModal(null)}
                aria-label="Close modal"
                className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {listProfiles.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">No accounts to display.</p>
            ) : (
              <div className="space-y-2.5">
                {listProfiles.map((u) => (
                  <div key={u.uid} className="flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setListModal(null);
                        onOpenProfile(u.uid);
                      }}
                      className="flex items-center gap-2.5 min-w-0 min-h-[44px] text-left flex-1"
                    >
                      <Avatar src={u.avatarUrl} name={u.displayName} size="sm" />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold truncate flex items-center gap-1">
                          <span className="truncate">{u.displayName}</span>
                          <VerifiedBadge
                            userId={u.uid}
                            isVerified={u.isVerified}
                            isFounder={u.isFounder}
                            size="xs"
                          />
                        </p>
                        <p className="text-xs text-slate-500 truncate">@{u.username}</p>
                      </div>
                    </button>
                    {listModal === 'requests' && currentUser && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={respondingRequestUid === u.uid}
                          onClick={async () => {
                            if (respondingRequestUid === u.uid) return;
                            setRespondingRequestUid(u.uid);
                            try {
                              await respondToFollowRequest(
                                `${u.uid}_${currentUser.uid}`,
                                true,
                                currentUser,
                                u.uid,
                              );
                              setPendingRequests((prev) =>
                                prev.filter((r) => r.followerId !== u.uid),
                              );
                              setListProfiles((prev) => prev.filter((item) => item.uid !== u.uid));
                            } catch (err) {
                              setActionError(
                                err instanceof Error ? err.message : 'Unable to accept request.',
                              );
                            } finally {
                              setRespondingRequestUid(null);
                            }
                          }}
                          className="min-h-[40px] sm:min-h-[32px] px-3 py-1.5 text-xs font-semibold rounded-xl bg-blue-700 text-white disabled:opacity-50 cursor-pointer"
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          disabled={respondingRequestUid === u.uid}
                          onClick={async () => {
                            if (respondingRequestUid === u.uid) return;
                            setRespondingRequestUid(u.uid);
                            try {
                              await respondToFollowRequest(
                                `${u.uid}_${currentUser.uid}`,
                                false,
                                currentUser,
                                u.uid,
                              );
                              setPendingRequests((prev) =>
                                prev.filter((r) => r.followerId !== u.uid),
                              );
                              setListProfiles((prev) => prev.filter((item) => item.uid !== u.uid));
                            } catch (err) {
                              setActionError(
                                err instanceof Error ? err.message : 'Unable to decline request.',
                              );
                            } finally {
                              setRespondingRequestUid(null);
                            }
                          }}
                          className="min-h-[40px] sm:min-h-[32px] px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 disabled:opacity-50 cursor-pointer"
                        >
                          Decline
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Edit Profile Modal */}
      {editOpen && (
        <div
          onClick={() => {
            if (canCloseEdit) setEditOpen(false);
          }}
          className="fixed inset-0 z-50 h-[100dvh] bg-black/65 sm:backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onSubmit={handleSaveProfile}
            onClick={(e) => e.stopPropagation()}
            className={`w-full sm:max-w-lg border rounded-t-[28px] sm:rounded-3xl p-5 sm:p-6 pb-sheet-safe sm:pb-6 space-y-4 max-h-[92dvh] overflow-y-auto overscroll-contain-sheet animate-sheet-up ${
              isFounder
                ? 'founder-modal-surface'
                : 'bg-white dark:bg-[#131822] border-slate-200 dark:border-slate-800'
            }`}
          >
            <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto -mt-1" />
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-lg font-bold">Edit Profile</h3>
              <button
                type="button"
                disabled={!canCloseEdit}
                onClick={() => {
                  if (canCloseEdit) setEditOpen(false);
                }}
                aria-label="Close modal"
                className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-45"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {editError && <p className="text-xs text-rose-600">{editError}</p>}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Display Name</label>
                <input
                  required
                  value={editForm.displayName}
                  onChange={(e) => setEditForm((f) => ({ ...f, displayName: e.target.value }))}
                  className="w-full min-h-[44px] px-3 py-2 text-[16px] sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Username</label>
                <input
                  required
                  value={editForm.username}
                  onChange={(e) =>
                    setEditForm((f) => ({
                      ...f,
                      username: e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, ''),
                    }))
                  }
                  className="w-full min-h-[44px] px-3 py-2 text-[16px] sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Bio</label>
              <textarea
                rows={3}
                maxLength={320}
                value={editForm.bio}
                onChange={(e) => setEditForm((f) => ({ ...f, bio: e.target.value }))}
                className="w-full px-3 py-2 text-[16px] sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">College</label>
                <input
                  list="edit-colleges"
                  value={editForm.college}
                  onChange={(e) => setEditForm((f) => ({ ...f, college: e.target.value }))}
                  className="w-full min-h-[44px] px-3 py-2 text-[16px] sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
                />
                <datalist id="edit-colleges">
                  {POPULAR_COLLEGES.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Department</label>
                <input
                  list="edit-depts"
                  value={editForm.department}
                  onChange={(e) => setEditForm((f) => ({ ...f, department: e.target.value }))}
                  className="w-full min-h-[44px] px-3 py-2 text-[16px] sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
                />
                <datalist id="edit-depts">
                  {ACADEMIC_DEPARTMENTS.map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Course</label>
                <input
                  value={editForm.course}
                  onChange={(e) => setEditForm((f) => ({ ...f, course: e.target.value }))}
                  className="w-full min-h-[44px] px-3 py-2 text-[16px] sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Academic Year</label>
                <select
                  value={editForm.academicYear}
                  onChange={(e) => setEditForm((f) => ({ ...f, academicYear: e.target.value }))}
                  className="w-full min-h-[44px] px-3 py-2 text-[16px] sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
                >
                  <option value="">Select year</option>
                  {ACADEMIC_YEARS.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium mb-1">Avatar Photo (optional)</label>
                <div className="flex items-center gap-2">
                  <input
                    type="url"
                    value={editForm.avatarUrl}
                    onChange={(e) => setEditForm((f) => ({ ...f, avatarUrl: e.target.value }))}
                    placeholder="https://..."
                    className="flex-1 min-w-0 min-h-[44px] px-3 py-2 text-[16px] sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
                  />
                  {currentUser && (
                    <label className="min-h-[44px] px-3.5 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer flex items-center gap-1.5 shrink-0">
                      <Upload className="w-3.5 h-3.5" />
                      <span>{uploadingAvatar ? 'Uploading...' : 'Upload'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (!file) return;
                          setUploadingAvatar(true);
                          setEditError(null);
                          try {
                            const url = await uploadMediaFile(currentUser.uid, 'avatars', file);
                            setEditForm((f) => ({ ...f, avatarUrl: url }));
                          } catch (err) {
                            setEditError(
                              err instanceof Error
                                ? err.message
                                : 'Avatar upload failed. Try pasting an image URL.',
                            );
                          } finally {
                            setUploadingAvatar(false);
                          }
                        }}
                      />
                    </label>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Cover Photo (optional)</label>
                <div className="flex items-center gap-2">
                  <input
                    type="url"
                    value={editForm.coverUrl}
                    onChange={(e) => setEditForm((f) => ({ ...f, coverUrl: e.target.value }))}
                    placeholder="https://..."
                    className="flex-1 min-w-0 min-h-[44px] px-3 py-2 text-[16px] sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
                  />
                  {currentUser && (
                    <label className="min-h-[44px] px-3.5 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer flex items-center gap-1.5 shrink-0">
                      <Upload className="w-3.5 h-3.5" />
                      <span>{uploadingCover ? 'Uploading...' : 'Upload'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (!file) return;
                          setUploadingCover(true);
                          setEditError(null);
                          try {
                            const url = await uploadMediaFile(currentUser.uid, 'covers', file);
                            setEditForm((f) => ({ ...f, coverUrl: url }));
                          } catch (err) {
                            setEditError(
                              err instanceof Error
                                ? err.message
                                : 'Cover upload failed. Try pasting an image URL.',
                            );
                          } finally {
                            setUploadingCover(false);
                          }
                        }}
                      />
                    </label>
                  )}
                </div>
              </div>
            </div>

            <label className="flex items-center gap-2.5 min-h-[44px] sm:min-h-0 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={editForm.isPrivate}
                onChange={(e) => setEditForm((f) => ({ ...f, isPrivate: e.target.checked }))}
                className="w-4 h-4 rounded"
              />
              <span>Private profile (require approval for new followers)</span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={!canCloseEdit}
                onClick={() => {
                  if (canCloseEdit) setEditOpen(false);
                }}
                className="min-h-[44px] sm:min-h-[38px] px-4 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer disabled:opacity-45"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!canCloseEdit}
                className="min-h-[44px] sm:min-h-[38px] px-5 py-2 text-xs font-semibold rounded-xl bg-blue-700 text-white disabled:opacity-50 cursor-pointer"
              >
                {savingEdit ? 'Saving...' : uploadingAvatar || uploadingCover ? 'Uploading...' : 'Save changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {isOwn && currentUser && (
        <VerificationRequestModal
          open={verifyModalOpen}
          existingRequest={myVerificationReq}
          userId={currentUser.uid}
          onClose={() => setVerifyModalOpen(false)}
          onSubmitted={(req) => {
            setMyVerificationReq(req);
            setVerifyModalOpen(false);
            showToast({
              id: 'ver-submitted',
              title: 'Verification request submitted for review',
              tone: 'success',
            });
          }}
        />
      )}
    </div>
  );
}
