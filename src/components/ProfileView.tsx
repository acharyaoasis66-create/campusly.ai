import { useEffect, useState } from 'react';
import {
  Bookmark,
  Check,
  Edit3,
  Lock,
  MessageSquare,
  Share2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  ACADEMIC_DEPARTMENTS,
  ACADEMIC_YEARS,
  CAMPUS_IMAGES,
  CURATED_MEDIA_OPTIONS,
  isSafeUrl,
  POPULAR_COLLEGES,
} from '../lib/constants';
import {
  ensureConversation,
  fetchBookmarkedPosts,
  fetchFeedPosts,
  fetchFollowersAndFollowing,
  fetchUserProfile,
  respondToFollowRequest,
  toggleFollowUser,
} from '../services/firestoreService';
import type { FollowEdge, Post, UserProfile } from '../types/campusly';
import { Avatar } from './Avatar';
import { PostCard } from './PostCard';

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

  const isOwn = currentUser?.uid === targetUid;
  const [viewedProfile, setViewedProfile] = useState<UserProfile | null>(
    isOwn ? currentUser : null,
  );
  const [posts, setPosts] = useState<Post[]>([]);
  const [bookmarkedPosts, setBookmarkedPosts] = useState<Post[]>([]);
  const [followers, setFollowers] = useState<FollowEdge[]>([]);
  const [following, setFollowing] = useState<FollowEdge[]>([]);
  const [pendingRequests, setPendingRequests] = useState<FollowEdge[]>([]);
  const [activeTab, setActiveTab] = useState<'posts' | 'bookmarks'>('posts');
  const [listModal, setListModal] = useState<'followers' | 'following' | 'requests' | null>(null);
  const [listProfiles, setListProfiles] = useState<UserProfile[]>([]);
  const [editOpen, setEditOpen] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [loading, setLoading] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);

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
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setActiveTab('posts');

    Promise.all([
      isOwn ? Promise.resolve(currentUser) : fetchUserProfile(targetUid),
      fetchFeedPosts({ authorId: targetUid, pageSize: 30 }),
      fetchFollowersAndFollowing(targetUid),
    ])
      .then(([prof, postsRes, graph]) => {
        if (!active) return;
        setViewedProfile(prof);
        setPosts(postsRes.posts);
        setFollowers(graph.followers);
        setFollowing(graph.following);
        setPendingRequests(graph.pendingRequests);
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
      <div className="bg-white dark:bg-[#131822] border border-slate-200 dark:border-slate-800 rounded-2xl p-8 animate-pulse space-y-4">
        <div className="h-32 bg-slate-200 dark:bg-slate-800 rounded-xl" />
        <div className="h-6 w-48 bg-slate-200 dark:bg-slate-800 rounded" />
      </div>
    );
  }

  const isFollowing = followingIds.has(viewedProfile.uid);
  const isPending = pendingFollowIds.has(viewedProfile.uid);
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

  return (
    <div className="space-y-5">
      <section className="campus-card rounded-3xl overflow-hidden">
        {/* Cover Image */}
        <div className="h-40 sm:h-52 w-full bg-slate-200 dark:bg-slate-800 relative overflow-hidden">
          <img
            src={
              isSafeUrl(viewedProfile.coverUrl)
                ? viewedProfile.coverUrl
                : CAMPUS_IMAGES.heroQuad
            }
            alt={`${viewedProfile.displayName} cover`}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-transparent" />
        </div>

        <div className="px-5 sm:px-6 pb-6">
          <div className="flex flex-wrap items-end justify-between gap-3 -mt-10 relative z-10">
            <Avatar
              src={viewedProfile.avatarUrl}
              name={viewedProfile.displayName}
              size="xl"
              className="ring-4 ring-white dark:ring-[#121722] shadow-md"
            />

            <div className="flex items-center gap-2 pt-12 sm:pt-0">
              {isOwn ? (
                <>
                  {pendingRequests.length > 0 && (
                    <button
                      type="button"
                      onClick={() => openListModal('requests')}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 text-xs font-semibold border border-amber-200 dark:border-amber-800"
                    >
                      {pendingRequests.length} follow{' '}
                      {pendingRequests.length === 1 ? 'request' : 'requests'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={openEditor}
                    className="min-h-[38px] px-4 py-1.5 rounded-xl border border-slate-900/12 dark:border-white/12 bg-white dark:bg-[#192130] hover:bg-slate-50 dark:hover:bg-[#202A3D] text-xs font-semibold flex items-center gap-1.5 transition-colors"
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
                    className={`min-h-[38px] px-4 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all ${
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
                    className="min-h-[38px] px-4 py-1.5 rounded-xl border border-slate-900/12 dark:border-white/12 bg-white dark:bg-[#192130] hover:bg-slate-50 dark:hover:bg-[#202A3D] text-xs font-semibold flex items-center gap-1.5 transition-colors"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Message</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(
                      `${window.location.origin}/?u=${viewedProfile.username}`,
                    );
                    setCopiedShare(true);
                    setTimeout(() => setCopiedShare(false), 1800);
                  } catch {
                    // Ignore
                  }
                }}
                aria-label="Share profile"
                className="min-h-[38px] min-w-[38px] rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center hover:bg-slate-50 dark:hover:bg-slate-800"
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
              <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                {viewedProfile.displayName}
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

            <div className="flex items-center gap-5 pt-2 text-sm">
              <button
                type="button"
                onClick={() => openListModal('followers')}
                className="hover:underline tabular-nums"
              >
                <strong className="text-slate-900 dark:text-white">{followers.length}</strong>{' '}
                <span className="text-slate-500">Followers</span>
              </button>
              <button
                type="button"
                onClick={() => openListModal('following')}
                className="hover:underline tabular-nums"
              >
                <strong className="text-slate-900 dark:text-white">{following.length}</strong>{' '}
                <span className="text-slate-500">Following</span>
              </button>
              <span className="tabular-nums">
                <strong className="text-slate-900 dark:text-white">{posts.length}</strong>{' '}
                <span className="text-slate-500">Posts</span>
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Profile Tabs */}
      {isOwn && (
        <div className="flex items-center gap-1 p-1 bg-[#EAE7DF] dark:bg-[#121722] rounded-2xl w-fit border border-slate-900/[0.05] dark:border-white/[0.06]">
          <button
            type="button"
            onClick={() => setActiveTab('posts')}
            className={`min-h-[36px] px-4 py-1.5 rounded-xl text-xs font-semibold transition-all ${
              activeTab === 'posts'
                ? 'bg-white dark:bg-[#1C2536] text-[#121417] dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Posts
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('bookmarks')}
            className={`min-h-[36px] px-4 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all ${
              activeTab === 'bookmarks'
                ? 'bg-white dark:bg-[#1C2536] text-[#121417] dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Bookmark className="w-3.5 h-3.5" />
            <span>Saved ({bookmarkedPostIds.size})</span>
          </button>
        </div>
      )}

      {/* Profile Feed or Private Gate */}
      {!canViewPrivatePosts ? (
        <div className="bg-white dark:bg-[#131822] border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-2">
          <Lock className="w-6 h-6 text-slate-400 mx-auto" />
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            This student profile is private
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Follow @{viewedProfile.username} to view their posts and updates once approved.
          </p>
        </div>
      ) : activeTab === 'bookmarks' ? (
        bookmarkedPosts.length === 0 ? (
          <div className="bg-white dark:bg-[#131822] border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center text-sm text-slate-500">
            No bookmarked posts yet. Save posts from your feed to revisit them here.
          </div>
        ) : (
          <div className="space-y-4">
            {bookmarkedPosts.map((p) => (
              <PostCard
                key={p.id}
                post={p}
                onOpenProfile={onOpenProfile}
                onOpenCommunity={onOpenCommunity}
              />
            ))}
          </div>
        )
      ) : posts.length === 0 ? (
        <div className="bg-white dark:bg-[#131822] border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center text-sm text-slate-500">
          No posts published yet.
        </div>
      ) : (
        <div className="space-y-4">
          {posts.map((p) => (
            <PostCard
              key={p.id}
              post={p}
              onOpenProfile={onOpenProfile}
              onOpenCommunity={onOpenCommunity}
              onDeleted={(id) => setPosts((prev) => prev.filter((item) => item.id !== id))}
            />
          ))}
        </div>
      )}

      {/* Followers / Following / Requests Modal */}
      {listModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#131822] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 max-h-[80vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold capitalize">{listModal}</h3>
              <button
                type="button"
                onClick={() => setListModal(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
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
                      className="flex items-center gap-2.5 min-w-0 text-left"
                    >
                      <Avatar src={u.avatarUrl} name={u.displayName} size="sm" />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold truncate">{u.displayName}</p>
                        <p className="text-xs text-slate-500 truncate">@{u.username}</p>
                      </div>
                    </button>
                    {listModal === 'requests' && currentUser && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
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
                            }
                          }}
                          className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-blue-700 text-white"
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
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
                            }
                          }}
                          className="px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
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
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveProfile}
            className="w-full max-w-lg bg-white dark:bg-[#131822] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 my-8"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold">Edit Profile</h3>
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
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
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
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
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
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
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">College</label>
                <input
                  list="edit-colleges"
                  value={editForm.college}
                  onChange={(e) => setEditForm((f) => ({ ...f, college: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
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
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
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
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Academic Year</label>
                <select
                  value={editForm.academicYear}
                  onChange={(e) => setEditForm((f) => ({ ...f, academicYear: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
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
                <label className="block text-xs font-medium mb-1">Avatar Photo URL or Preset</label>
                <input
                  value={editForm.avatarUrl}
                  onChange={(e) => setEditForm((f) => ({ ...f, avatarUrl: e.target.value }))}
                  placeholder="Paste URL or pick a campus preset below"
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14] mb-2"
                />
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {CURATED_MEDIA_OPTIONS.map((m) => (
                    <button
                      key={`av_${m.url}`}
                      type="button"
                      onClick={() => setEditForm((f) => ({ ...f, avatarUrl: m.url }))}
                      title={m.label}
                      className={`shrink-0 w-10 h-10 rounded-full overflow-hidden border-2 transition-colors ${
                        editForm.avatarUrl === m.url
                          ? 'border-blue-600'
                          : 'border-slate-200 dark:border-slate-700 hover:border-blue-400'
                      }`}
                    >
                      <img
                        src={m.url}
                        alt={m.label}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1.5">Cover Photo</label>
                <div className="grid grid-cols-4 gap-2">
                  {CURATED_MEDIA_OPTIONS.map((m) => (
                    <button
                      key={`cv_${m.url}`}
                      type="button"
                      onClick={() => setEditForm((f) => ({ ...f, coverUrl: m.url }))}
                      title={m.label}
                      className={`aspect-[16/10] rounded-lg overflow-hidden border-2 transition-colors ${
                        editForm.coverUrl === m.url
                          ? 'border-blue-600'
                          : 'border-slate-200 dark:border-slate-700 hover:border-blue-400'
                      }`}
                    >
                      <img
                        src={m.url}
                        alt={m.label}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={editForm.isPrivate}
                onChange={(e) => setEditForm((f) => ({ ...f, isPrivate: e.target.checked }))}
              />
              <span>Private profile (require approval for new followers)</span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                className="px-4 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-blue-700 text-white disabled:opacity-50"
              >
                {savingEdit ? 'Saving...' : 'Save changes'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
