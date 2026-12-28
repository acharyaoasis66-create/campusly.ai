import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Link2, Lock, Plus, Search, Shield, Upload, Users, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useBackButtonClose } from '../lib/backNavigation';
import { COMMUNITY_CATEGORIES, isSafeUrl } from '../lib/constants';
import { emitPipEvent } from '../lib/pipEvents';
import {
  cleanupDiscardedMediaUrl,
  createCommunity,
  fetchCommunityById,
  subscribeCommunities,
  subscribeCommunityMembers,
  subscribeRecentPosts,
  toggleCommunityMembership,
  updateCommunityMemberRole,
  uploadMediaFile,
} from '../services/campuslyService';
import type { Community, CommunityMember, Post } from '../types/campusly';
import { Avatar } from './Avatar';
import { PostCard } from './PostCard';
import { PostComposer } from './PostComposer';
import { ShareGroupInviteModal } from './ShareGroupInviteModal';

interface CommunitiesViewProps {
  selectedCommunityId: string | null;
  onSelectCommunity: (id: string | null) => void;
  onOpenProfile: (uid: string) => void;
}

function getCommunityBannerGradient(category: string): string {
  const key = category.toLowerCase();
  if (key.includes('tech') || key.includes('cod') || key.includes('ai')) {
    return 'from-indigo-600 via-violet-600 to-slate-950';
  }
  if (key.includes('art') || key.includes('music') || key.includes('design') || key.includes('photo')) {
    return 'from-rose-500 via-orange-500 to-amber-600';
  }
  if (key.includes('gam') || key.includes('esport')) {
    return 'from-fuchsia-600 via-purple-600 to-indigo-950';
  }
  if (key.includes('sport') || key.includes('fit') || key.includes('health')) {
    return 'from-emerald-500 via-teal-600 to-slate-900';
  }
  if (key.includes('career') || key.includes('place') || key.includes('startup') || key.includes('biz')) {
    return 'from-sky-500 via-indigo-600 to-slate-950';
  }
  return 'from-indigo-600 via-purple-600 to-[#FF5C35]';
}

export function CommunitiesView({
  selectedCommunityId,
  onSelectCommunity,
  onOpenProfile,
}: CommunitiesViewProps) {
  const { profile } = useAuth();
  const [communities, setCommunities] = useState<Community[]>([]);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [createOpen, setCreateOpen] = useState(false);

  const [form, setForm] = useState({
    name: '',
    description: '',
    category: COMMUNITY_CATEGORIES[0],
    college: profile?.college || '',
    coverUrl: '',
    isPrivate: false,
  });
  const [uploadingCover, setUploadingCover] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Selected community detail state
  const [commPosts, setCommPosts] = useState<Post[]>([]);
  const [members, setMembers] = useState<CommunityMember[]>([]);
  const [detailTab, setDetailTab] = useState<'feed' | 'members'>('feed');
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [fetchedCommunity, setFetchedCommunity] = useState<Community | null>(null);
  const [membershipBusy, setMembershipBusy] = useState(false);
  const [updatingRoleUid, setUpdatingRoleUid] = useState<string | null>(null);
  const membershipBusyRef = useRef(false);

  useBackButtonClose(createOpen, () => {
    if (!creating && !uploadingCover) setCreateOpen(false);
  });
  useBackButtonClose(inviteModalOpen, () => setInviteModalOpen(false));

  useEffect(() => {
    if (!createOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !creating && !uploadingCover) {
        setCreateOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [createOpen, creating, uploadingCover]);

  useEffect(() => {
    return subscribeCommunities(setCommunities);
  }, []);

  const listedCommunity = communities.find((c) => c.id === selectedCommunityId) || null;
  const activeCommunity =
    listedCommunity || (fetchedCommunity?.id === selectedCommunityId ? fetchedCommunity : null);

  useEffect(() => {
    if (!selectedCommunityId || listedCommunity) {
      setFetchedCommunity(null);
      return;
    }
    let active = true;
    void fetchCommunityById(selectedCommunityId).then((comm) => {
      if (active) setFetchedCommunity(comm);
    });
    return () => {
      active = false;
    };
  }, [selectedCommunityId, listedCommunity]);

  useEffect(() => {
    setDetailTab('feed');
    setActionError(null);
    if (!selectedCommunityId) {
      setCommPosts([]);
      setMembers([]);
      return;
    }
    const unsubPosts = subscribeRecentPosts(setCommPosts, {
      communityId: selectedCommunityId,
      maxCount: 30,
    });
    const unsubMembers = subscribeCommunityMembers(selectedCommunityId, setMembers);
    return () => {
      unsubPosts();
      unsubMembers();
    };
  }, [selectedCommunityId]);

  if (!profile) return null;

  const isMember = members.some((m) => m.userId === profile.uid);
  const myRole = members.find((m) => m.userId === profile.uid)?.role;
  const isOwner = activeCommunity?.ownerId === profile.uid;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating || uploadingCover) return;
    if (form.name.trim().length < 2 || form.description.trim().length < 4) {
      setFormError('Please provide a community name and short description.');
      return;
    }
    setCreating(true);
    setFormError(null);
    try {
      const id = await createCommunity({
        owner: profile,
        ...form,
      });
      setCreateOpen(false);
      setForm({
        name: '',
        description: '',
        category: COMMUNITY_CATEGORIES[0],
        college: profile.college || '',
        coverUrl: '',
        isPrivate: false,
      });
      onSelectCommunity(id);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to create community.');
    } finally {
      setCreating(false);
    }
  };

  if (activeCommunity) {
    return (
      <div className="space-y-5">
        <button
          type="button"
          onClick={() => onSelectCommunity(null)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>All communities</span>
        </button>

        <div className="campus-card rounded-[28px] overflow-hidden">
          <div className={`relative h-40 sm:h-48 w-full bg-gradient-to-br ${getCommunityBannerGradient(activeCommunity.category)} overflow-hidden`}>
            {isSafeUrl(activeCommunity.coverUrl) ? (
              <img
                src={activeCommunity.coverUrl}
                alt={activeCommunity.name}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-end p-5 sm:p-6 bg-[radial-gradient(circle_at_top_right,rgba(255,255,255,0.28),transparent_55%)]">
                <span className="text-xs font-semibold tracking-wider uppercase text-white/90">
                  {activeCommunity.category}
                </span>
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent pointer-events-none" />
          </div>
          <div className="p-5 sm:p-6 space-y-3.5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0F172A] dark:text-white truncate">
                    {activeCommunity.name}
                  </h1>
                  {activeCommunity.isPrivate && (
                    <Lock className="w-4 h-4 text-slate-400 shrink-0" aria-label="Private community" />
                  )}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                  {activeCommunity.category}
                  {activeCommunity.college ? ` · ${activeCommunity.college}` : ''} ·{' '}
                  {members.length || activeCommunity.memberCount}{' '}
                  {(members.length || activeCommunity.memberCount) === 1 ? 'member' : 'members'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {(isMember || isOwner) && (
                  <button
                    type="button"
                    onClick={() => setInviteModalOpen(true)}
                    className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-indigo-500/25 dark:border-indigo-400/30 bg-indigo-50/80 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-100/80 dark:hover:bg-indigo-500/25 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>Invite link</span>
                  </button>
                )}

                {!isOwner && (
                  <button
                    type="button"
                    disabled={membershipBusy}
                    onClick={async () => {
                      if (membershipBusyRef.current) return;
                      membershipBusyRef.current = true;
                      setMembershipBusy(true);
                      setActionError(null);
                      try {
                        await toggleCommunityMembership(activeCommunity.id, profile, isMember);
                        if (!isMember) {
                          emitPipEvent({
                            type: 'group_joined',
                            message: `Joined ${activeCommunity.name}!`,
                          });
                        }
                      } catch (err) {
                        setActionError(
                          err instanceof Error ? err.message : 'Unable to update membership.',
                        );
                      } finally {
                        membershipBusyRef.current = false;
                        setMembershipBusy(false);
                      }
                    }}
                    className={`min-h-[40px] px-4 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer disabled:opacity-50 ${
                      isMember
                        ? 'border border-slate-900/12 dark:border-white/12 hover:bg-slate-50 dark:hover:bg-white/5'
                        : 'campus-btn-primary'
                    }`}
                  >
                    {isMember ? 'Leave community' : 'Join community'}
                  </button>
                )}
              </div>
            </div>

            {actionError && <p className="text-xs text-rose-600">{actionError}</p>}

            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              {activeCommunity.description}
            </p>

            <div className="flex items-center gap-1 p-1 bg-[#EEF1F7] dark:bg-[#0B0F1A] rounded-2xl w-fit">
              <button
                type="button"
                onClick={() => setDetailTab('feed')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  detailTab === 'feed'
                    ? 'bg-white dark:bg-[#192136] text-[#0F172A] dark:text-white shadow-sm'
                    : 'text-slate-500'
                }`}
              >
                Community Feed
              </button>
              <button
                type="button"
                onClick={() => setDetailTab('members')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold tabular-nums transition-all cursor-pointer ${
                  detailTab === 'members'
                    ? 'bg-white dark:bg-[#192136] text-[#0F172A] dark:text-white shadow-sm'
                    : 'text-slate-500'
                }`}
              >
                Members ({members.length})
              </button>
            </div>
          </div>
        </div>

        {detailTab === 'feed' ? (
          <div className="space-y-4">
            {isMember || isOwner ? (
              <PostComposer
                defaultScope="community"
                communityId={activeCommunity.id}
                communityName={activeCommunity.name}
              />
            ) : (
              <div className="bg-white dark:bg-[#131822] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 text-xs text-slate-500 flex items-center justify-between gap-3">
                <span>Join this community to post and collaborate with members.</span>
                <button
                  type="button"
                  disabled={membershipBusy}
                  onClick={async () => {
                    if (membershipBusyRef.current) return;
                    membershipBusyRef.current = true;
                    setMembershipBusy(true);
                    setActionError(null);
                    try {
                      await toggleCommunityMembership(activeCommunity.id, profile, false);
                    } catch (err) {
                      setActionError(
                        err instanceof Error ? err.message : 'Unable to join community.',
                      );
                    } finally {
                      membershipBusyRef.current = false;
                      setMembershipBusy(false);
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-blue-700 text-white font-semibold shrink-0 disabled:opacity-50"
                >
                  Join
                </button>
              </div>
            )}

            {commPosts.length === 0 ? (
              <div className="bg-white dark:bg-[#131822] border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center text-sm text-slate-500">
                No community posts yet. Start the first conversation!
              </div>
            ) : (
              commPosts.map((p) => (
                <PostCard
                  key={p.id}
                  post={p}
                  onOpenProfile={onOpenProfile}
                  onOpenCommunity={onSelectCommunity}
                />
              ))
            )}
          </div>
        ) : (
          <div className="bg-white dark:bg-[#131822] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
            {members.map((m) => (
              <div key={m.userId} className="p-4 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => onOpenProfile(m.userId)}
                  className="flex items-center gap-3 text-left min-w-0"
                >
                  <Avatar src={m.avatarUrl} name={m.displayName} size="sm" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">{m.displayName}</p>
                    <p className="text-xs text-slate-500 truncate">
                      @{m.username} · <span className="capitalize">{m.role}</span>
                    </p>
                  </div>
                </button>
                {isOwner && m.userId !== profile.uid && (
                  <button
                    type="button"
                    disabled={updatingRoleUid === m.userId}
                    onClick={async () => {
                      if (updatingRoleUid) return;
                      setUpdatingRoleUid(m.userId);
                      setActionError(null);
                      try {
                        await updateCommunityMemberRole(
                          activeCommunity.id,
                          m.userId,
                          m.role === 'moderator' ? 'member' : 'moderator',
                        );
                      } catch (err) {
                        setActionError(
                          err instanceof Error ? err.message : 'Unable to update member role.',
                        );
                      } finally {
                        setUpdatingRoleUid(null);
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-1 disabled:opacity-50"
                  >
                    <Shield className="w-3.5 h-3.5" />
                    <span>{m.role === 'moderator' ? 'Remove Mod' : 'Make Mod'}</span>
                  </button>
                )}
              </div>
            ))}
            {myRole === 'owner' && members.length === 1 && (
              <div className="p-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span>Invite classmates from your campus to grow this community.</span>
                <button
                  type="button"
                  onClick={() => setInviteModalOpen(true)}
                  className="text-[#2553FF] dark:text-[#8CA8FF] font-semibold inline-flex items-center gap-1 hover:underline cursor-pointer"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>Share invite link</span>
                </button>
              </div>
            )}
          </div>
        )}

        <ShareGroupInviteModal
          open={inviteModalOpen}
          onClose={() => setInviteModalOpen(false)}
          targetType="community"
          targetId={activeCommunity.id}
          groupName={activeCommunity.name}
        />
      </div>
    );
  }

  const filtered = communities.filter((c) => {
    const matchesCat = categoryFilter === 'All' || c.category === categoryFilter;
    const q = search.toLowerCase();
    const matchesSearch =
      !q ||
      c.name.toLowerCase().includes(q) ||
      c.description.toLowerCase().includes(q) ||
      c.college.toLowerCase().includes(q);
    return matchesCat && matchesSearch;
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-[30px] font-bold tracking-tight text-[#0F172A] dark:text-white leading-tight">
            Communities
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Clubs, coding circles, placement prep, gaming, music, and college spaces.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="min-h-[42px] px-4 py-2 rounded-2xl campus-btn-primary text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Create community</span>
        </button>
      </div>

      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search communities by topic or college..."
          className="w-full min-h-[46px] pl-11 pr-4 py-2 text-sm rounded-2xl border border-slate-900/[0.08] dark:border-white/[0.09] bg-white/90 dark:bg-[#101522]/90 backdrop-blur-md shadow-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/35 focus:border-indigo-500 transition-all"
        />
      </div>

      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {['All', ...COMMUNITY_CATEGORIES].map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategoryFilter(cat)}
            className={`min-h-[36px] px-3.5 py-1 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
              categoryFilter === cat
                ? 'bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] shadow-sm'
                : 'bg-white/90 dark:bg-[#101522] text-slate-600 dark:text-slate-400 border border-slate-900/[0.07] dark:border-white/[0.08] hover:text-[#0F172A] dark:hover:text-white'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="campus-card rounded-[26px] p-10 text-center space-y-2">
          <Users className="w-6 h-6 text-indigo-400 mx-auto" />
          <p className="font-display text-base font-bold text-[#0F172A] dark:text-white">No communities found</p>
          <p className="text-xs text-slate-500">
            Create the first student community for your interest or university!
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {filtered.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => onSelectCommunity(c.id)}
              className="group campus-card campus-card-interactive rounded-[26px] overflow-hidden text-left flex flex-col cursor-pointer"
            >
              <div className={`relative aspect-[16/9] w-full bg-gradient-to-br ${getCommunityBannerGradient(c.category)} overflow-hidden`}>
                {isSafeUrl(c.coverUrl) ? (
                  <img
                    src={c.coverUrl}
                    alt={c.name}
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    className="w-full h-full object-cover group-hover:scale-[1.04] transition-transform duration-300 ease-out"
                  />
                ) : (
                  <div className="w-full h-full flex items-end justify-between p-4 bg-[radial-gradient(circle_at_top_right,rgba(255,255,255,0.26),transparent_60%)]">
                    <span className="text-[11px] font-semibold tracking-wider uppercase text-white/90">
                      {c.category}
                    </span>
                    <Users className="w-5 h-5 text-white/75" />
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-transparent pointer-events-none" />
              </div>
              <div className="p-4.5 space-y-1.5 flex-1">
                <h3 className="font-display text-base font-bold text-[#0F172A] dark:text-white truncate">
                  {c.name}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed">
                  {c.description}
                </p>
                <p className="text-[11px] text-slate-500 pt-1.5 tabular-nums font-medium">
                  {c.category}
                  {c.college ? ` · ${c.college}` : ''} · {c.memberCount}{' '}
                  {c.memberCount === 1 ? 'member' : 'members'}
                </p>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Create Community Modal */}
      {createOpen && (
        <div
          onClick={() => {
            if (!creating && !uploadingCover) setCreateOpen(false);
          }}
          className="fixed inset-0 z-50 h-[100dvh] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onSubmit={handleCreate}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white dark:bg-[#131822] border border-slate-200 dark:border-slate-800 rounded-t-[28px] sm:rounded-3xl p-5 sm:p-6 pb-sheet-safe sm:pb-6 space-y-4 max-h-[92dvh] overflow-y-auto overscroll-contain-sheet animate-sheet-up"
          >
            <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto -mt-1" />
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-lg font-bold">Create a Community</h3>
              <button
                type="button"
                disabled={creating || uploadingCover}
                onClick={() => setCreateOpen(false)}
                aria-label="Close modal"
                className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && <p className="text-xs text-rose-600">{formError}</p>}

            <div>
              <label className="block text-xs font-medium mb-1">Community Name</label>
              <input
                required
                minLength={2}
                maxLength={80}
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="e.g. Competitive Programming Guild"
                className="w-full min-h-[44px] px-3 py-2 text-[16px] sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Category</label>
              <select
                value={form.category}
                onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                className="w-full min-h-[44px] px-3 py-2 text-[16px] sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
              >
                {COMMUNITY_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Description</label>
              <textarea
                required
                rows={3}
                minLength={4}
                maxLength={500}
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="What will students discuss or build together?"
                className="w-full px-3 py-2 text-[16px] sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">College (optional)</label>
              <input
                value={form.college}
                onChange={(e) => setForm((f) => ({ ...f, college: e.target.value }))}
                placeholder="All campuses"
                className="w-full min-h-[44px] px-3 py-2 text-[16px] sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5">Cover Photo (optional)</label>
              <div className="flex items-center gap-2">
                <input
                  type="url"
                  value={form.coverUrl}
                  onChange={(e) => setForm((f) => ({ ...f, coverUrl: e.target.value }))}
                  placeholder="https://..."
                  className="flex-1 min-w-0 min-h-[44px] px-3 py-2 text-[16px] sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
                />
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
                      setFormError(null);
                      try {
                        const url = await uploadMediaFile(profile.uid, 'communities', file);
                        setForm((f) => ({ ...f, coverUrl: url }));
                      } catch (err) {
                        setFormError(
                          err instanceof Error
                            ? err.message
                            : 'Upload failed. Try pasting an image URL instead.',
                        );
                      } finally {
                        setUploadingCover(false);
                      }
                    }}
                  />
                </label>
              </div>
              {isSafeUrl(form.coverUrl) && (
                <div className="mt-2 relative aspect-[16/9] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700">
                  <img
                    src={form.coverUrl}
                    alt="Cover preview"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const removed = form.coverUrl;
                      setForm((f) => ({ ...f, coverUrl: '' }));
                      if (removed) void cleanupDiscardedMediaUrl(removed);
                    }}
                    aria-label="Remove cover image"
                    className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/70 text-white flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={creating || uploadingCover}
                onClick={() => setCreateOpen(false)}
                className="min-h-[44px] sm:min-h-[38px] px-4 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating || uploadingCover}
                className="min-h-[44px] sm:min-h-[38px] px-5 py-2 text-xs font-semibold rounded-xl campus-btn-primary disabled:opacity-50 cursor-pointer"
              >
                {creating ? 'Creating...' : 'Create'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
