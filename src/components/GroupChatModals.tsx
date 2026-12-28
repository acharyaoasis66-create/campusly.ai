import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Camera,
  Check,
  Link2,
  Loader2,
  LogOut,
  Pencil,
  Search,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useBackButtonClose } from '../lib/backNavigation';
import { isSafeUrl } from '../lib/constants';
import {
  createGroupConversation,
  leaveGroupConversation,
  updateGroupConversation,
  uploadMediaFile,
} from '../services/campuslyService';
import type { Conversation, ParticipantMiniProfile, UserProfile } from '../types/campusly';
import { Avatar } from './Avatar';
import { ShareGroupInviteModal } from './ShareGroupInviteModal';

interface GroupAvatarProps {
  groupName: string;
  groupAvatarUrl?: string;
  participants: ParticipantMiniProfile[];
  size?: 'sm' | 'md' | 'lg';
}

const GROUP_AVATAR_WRAP: Record<NonNullable<GroupAvatarProps['size']>, string> = {
  sm: 'w-9 h-9',
  md: 'w-10 h-10',
  lg: 'w-14 h-14',
};

export function GroupAvatar({
  groupName,
  groupAvatarUrl,
  participants,
  size = 'md',
}: GroupAvatarProps) {
  const wrapCls = GROUP_AVATAR_WRAP[size];
  const validCustom = isSafeUrl(groupAvatarUrl);

  if (validCustom) {
    return <Avatar src={groupAvatarUrl} name={groupName || 'Group'} size={size} />;
  }

  const first = participants[0];
  const second = participants[1];

  if (!first) {
    return (
      <div
        className={`${wrapCls} shrink-0 rounded-full bg-[#EEF2FF] dark:bg-[#1C2A54] text-[#2553FF] dark:text-[#9DB6FF] flex items-center justify-center ring-1 ring-inset ring-slate-900/10 dark:ring-white/12`}
      >
        <Users className={size === 'lg' ? 'w-6 h-6' : 'w-4 h-4'} />
      </div>
    );
  }

  if (!second) {
    return <Avatar src={first.avatarUrl} name={first.displayName} size={size} />;
  }

  const subSize =
    size === 'lg' ? 'w-9 h-9 text-[11px]' : size === 'md' ? 'w-7 h-7 text-[10px]' : 'w-6 h-6 text-[9px]';

  return (
    <div className={`relative ${wrapCls} shrink-0 select-none`} aria-label={groupName}>
      <div
        className={`absolute top-0 left-0 ${subSize} rounded-full overflow-hidden ring-2 ring-white dark:ring-[#121722] bg-slate-200 dark:bg-slate-800`}
      >
        <Avatar
          src={first.avatarUrl}
          name={first.displayName}
          size="xs"
          className="!w-full !h-full !ring-0"
        />
      </div>
      <div
        className={`absolute bottom-0 right-0 ${subSize} rounded-full overflow-hidden ring-2 ring-white dark:ring-[#121722] bg-slate-200 dark:bg-slate-800`}
      >
        <Avatar
          src={second.avatarUrl}
          name={second.displayName}
          size="xs"
          className="!w-full !h-full !ring-0"
        />
      </div>
    </div>
  );
}

interface CreateGroupModalProps {
  open: boolean;
  onClose: () => void;
  profile: UserProfile;
  directory: UserProfile[];
  onlineUserIds: Set<string>;
  onCreated: (conversationId: string) => void;
}

export function CreateGroupModal({
  open,
  onClose,
  profile,
  directory,
  onlineUserIds,
  onCreated,
}: CreateGroupModalProps) {
  const [groupName, setGroupName] = useState('');
  const [groupAvatarUrl, setGroupAvatarUrl] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [filter, setFilter] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedUsers = useMemo(() => {
    const map = new Map(directory.map((u) => [u.uid, u]));
    return selectedIds.map((id) => map.get(id)).filter(Boolean) as UserProfile[];
  }, [directory, selectedIds]);

  const filteredDirectory = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return directory.filter(
      (u) =>
        !q ||
        u.displayName.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        (u.college || '').toLowerCase().includes(q),
    );
  }, [directory, filter]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !creating && !uploadingPhoto) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, creating, uploadingPhoto, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const toggleMember = (uid: string) => {
    setSelectedIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid],
    );
  };

  const handlePhotoUpload = async (file: File) => {
    setUploadingPhoto(true);
    setError(null);
    try {
      const url = await uploadMediaFile(profile.uid, 'group-avatars', file);
      setGroupAvatarUrl(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload group photo.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating || uploadingPhoto) return;
    setError(null);
    setCreating(true);
    try {
      const convId = await createGroupConversation({
        creator: profile,
        members: selectedUsers,
        groupName,
        groupAvatarUrl,
      });
      setGroupName('');
      setGroupAvatarUrl('');
      setFilter('');
      setSelectedIds([]);
      onClose();
      onCreated(convId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create group chat.');
    } finally {
      setCreating(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Create group chat"
      onClick={onClose}
      className="fixed inset-0 z-[95] h-[100dvh] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
    >
      <form
        onSubmit={(e) => void handleCreate(e)}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md bg-white dark:bg-[#131822] border border-slate-900/10 dark:border-white/12 rounded-t-[28px] sm:rounded-3xl p-5 pb-sheet-safe sm:pb-5 space-y-4 max-h-[90dvh] flex flex-col overscroll-contain-sheet animate-sheet-up shadow-2xl"
      >
        <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto -mt-1 shrink-0" />
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-bold text-[#121417] dark:text-white">
              Create group chat
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Study groups, project teams, or dorm chats
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close group creator"
            className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Group Photo & Name Row */}
        <div className="flex items-center gap-3">
          <label
            title="Upload group photo"
            className="relative w-14 h-14 rounded-2xl bg-[#F4F2EC] dark:bg-[#1A2233] border border-dashed border-slate-900/18 dark:border-white/18 flex items-center justify-center overflow-hidden shrink-0 cursor-pointer hover:border-[#2553FF] transition-colors"
          >
            {uploadingPhoto ? (
              <Loader2 className="w-5 h-5 animate-spin text-[#2553FF]" />
            ) : groupAvatarUrl && isSafeUrl(groupAvatarUrl) ? (
              <img
                src={groupAvatarUrl}
                alt="Group photo"
                className="w-full h-full object-cover"
              />
            ) : (
              <Camera className="w-5 h-5 text-slate-500 dark:text-slate-400" />
            )}
            <input
              type="file"
              accept="image/*"
              className="hidden"
              disabled={uploadingPhoto}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void handlePhotoUpload(file);
              }}
            />
          </label>

          <div className="flex-1 min-w-0 space-y-1">
            <label
              htmlFor="campusly-group-name"
              className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500 dark:text-slate-400"
            >
              Group name
            </label>
            <input
              id="campusly-group-name"
              type="text"
              maxLength={60}
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              placeholder="e.g. CS 201 Study Squad"
              className="w-full min-h-[44px] px-3.5 py-2 text-[16px] sm:text-sm rounded-xl border border-slate-900/12 dark:border-white/12 bg-[#F7F6F2] dark:bg-[#0B0E14] text-[#121417] dark:text-white focus:outline-none focus:border-[#2553FF]"
            />
          </div>
        </div>

        {/* Selected Member Chips */}
        {selectedUsers.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {selectedUsers.map((u) => (
              <button
                key={u.uid}
                type="button"
                onClick={() => toggleMember(u.uid)}
                className="inline-flex items-center gap-1.5 pl-1.5 pr-2 py-1 rounded-xl bg-[#EEF2FF] dark:bg-[#1B2746] text-[#1D44D8] dark:text-[#9DB6FF] text-xs font-medium shrink-0 hover:bg-[#E1E8FF] dark:hover:bg-[#23325A] transition-colors cursor-pointer"
              >
                <Avatar src={u.avatarUrl} name={u.displayName} size="xs" className="!w-5 !h-5" />
                <span className="max-w-[96px] truncate">{u.displayName.split(' ')[0]}</span>
                <X className="w-3 h-3 opacity-75" />
              </button>
            ))}
          </div>
        )}

        {/* Member Search */}
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Add classmates by name or @handle..."
            className="w-full min-h-[40px] pl-9 pr-3 py-2 text-[16px] sm:text-sm rounded-xl border border-slate-900/12 dark:border-white/12 bg-[#F7F6F2] dark:bg-[#0B0E14] text-[#121417] dark:text-white focus:outline-none focus:border-[#2553FF]"
          />
        </div>

        {error && <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">{error}</p>}

        {/* Selectable Classmate List */}
        <div className="flex-1 overflow-y-auto space-y-1 min-h-[160px] pr-0.5">
          {filteredDirectory.map((u) => {
            const isPicked = selectedIds.includes(u.uid);
            return (
              <button
                key={u.uid}
                type="button"
                onClick={() => toggleMember(u.uid)}
                className={`w-full p-2.5 rounded-xl flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                  isPicked
                    ? 'bg-[#EEF2FF]/90 dark:bg-[#1A2542]/75'
                    : 'hover:bg-[#F7F6F2] dark:hover:bg-slate-800/60'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="relative shrink-0">
                    <Avatar src={u.avatarUrl} name={u.displayName} size="sm" />
                    {onlineUserIds.has(u.uid) && (
                      <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#131822]" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#121417] dark:text-white truncate">
                      {u.displayName}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      @{u.username}
                      {u.college ? ` · ${u.college}` : ''}
                    </p>
                  </div>
                </div>
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                    isPicked
                      ? 'bg-[#2553FF] text-white'
                      : 'border border-slate-300 dark:border-slate-600'
                  }`}
                >
                  {isPicked && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
                </span>
              </button>
            );
          })}
          {filteredDirectory.length === 0 && (
            <p className="text-xs text-slate-500 py-8 text-center">
              No matching classmates found.
            </p>
          )}
        </div>

        {/* Footer CTA */}
        <div className="pt-2 border-t border-slate-900/[0.07] dark:border-white/[0.08] flex items-center justify-between gap-3">
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {selectedUsers.length === 0
              ? 'Select 1+ classmates'
              : `${selectedUsers.length + 1} members total`}
          </span>
          <button
            type="submit"
            disabled={creating || uploadingPhoto || groupName.trim().length < 2 || selectedUsers.length < 1}
            className="min-h-[44px] px-5 rounded-xl campus-btn-primary text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-45 cursor-pointer"
          >
            {creating ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Users className="w-4 h-4" />
            )}
            <span>{creating ? 'Creating...' : 'Create group'}</span>
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}

interface GroupInfoModalProps {
  open: boolean;
  onClose: () => void;
  conversation: Conversation;
  profile: UserProfile;
  directory: UserProfile[];
  onlineUserIds: Set<string>;
  onOpenProfile: (uid: string) => void;
  onLeftGroup: () => void;
}

export function GroupInfoModal({
  open,
  onClose,
  conversation,
  profile,
  directory,
  onlineUserIds,
  onOpenProfile,
  onLeftGroup,
}: GroupInfoModalProps) {
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(conversation.groupName || 'Group Chat');
  const [saving, setSaving] = useState(false);
  const [addingOpen, setAddingOpen] = useState(false);
  const [addFilter, setAddFilter] = useState('');
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);

  useBackButtonClose(inviteOpen, () => setInviteOpen(false));

  useEffect(() => {
    if (!open) {
      setInviteOpen(false);
      return;
    }
    setEditingName(false);
    setDraftName(conversation.groupName || 'Group Chat');
    setAddingOpen(false);
    setAddFilter('');
    setError(null);
    setInviteOpen(false);
  }, [open, conversation.id, conversation.groupName]);

  useEffect(() => {
    if (!open || inviteOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving && !leaving) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, inviteOpen, saving, leaving, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const otherParticipantProfiles = conversation.participantIds
    .filter((id) => id !== profile.uid)
    .map((id) => conversation.participantProfiles[id])
    .filter(Boolean);

  const nonMembers = directory.filter((u) => {
    if (conversation.participantIds.includes(u.uid)) return false;
    const q = addFilter.trim().toLowerCase();
    return (
      !q ||
      u.displayName.toLowerCase().includes(q) ||
      u.username.toLowerCase().includes(q)
    );
  });

  const handleRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError(null);
    setSaving(true);
    try {
      await updateGroupConversation({
        conversation,
        actor: profile,
        groupName: draftName,
      });
      setEditingName(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to rename group.');
    } finally {
      setSaving(false);
    }
  };

  const handlePhotoChange = async (file: File) => {
    setError(null);
    setSaving(true);
    try {
      const url = await uploadMediaFile(profile.uid, 'group-avatars', file);
      await updateGroupConversation({
        conversation,
        actor: profile,
        groupAvatarUrl: url,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update group photo.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddMember = async (member: UserProfile) => {
    setError(null);
    setSaving(true);
    try {
      await updateGroupConversation({
        conversation,
        actor: profile,
        addMembers: [member],
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add classmate.');
    } finally {
      setSaving(false);
    }
  };

  const handleLeave = async () => {
    setError(null);
    setLeaving(true);
    try {
      await leaveGroupConversation(conversation.id);
      onClose();
      onLeftGroup();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to leave group.');
    } finally {
      setLeaving(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Group details"
      onClick={onClose}
      className="fixed inset-0 z-[95] h-[100dvh] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md bg-white dark:bg-[#131822] border border-slate-900/10 dark:border-white/12 rounded-t-[28px] sm:rounded-3xl p-5 pb-sheet-safe sm:pb-5 space-y-4 max-h-[90dvh] flex flex-col overscroll-contain-sheet animate-sheet-up shadow-2xl"
      >
        <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto -mt-1 shrink-0" />
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold text-[#121417] dark:text-white">
            Group info
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close group info"
            className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Identity Section */}
        <div className="flex items-center gap-3.5 p-3 rounded-2xl bg-[#F7F6F2] dark:bg-[#182030]">
          <label
            title="Change group photo"
            className="relative shrink-0 cursor-pointer group"
          >
            <GroupAvatar
              groupName={conversation.groupName || 'Group Chat'}
              groupAvatarUrl={conversation.groupAvatarUrl}
              participants={otherParticipantProfiles}
              size="lg"
            />
            <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-[#121417] dark:bg-white text-white dark:text-[#121417] flex items-center justify-center shadow-sm">
              <Camera className="w-3 h-3" />
            </span>
            <input
              type="file"
              accept="image/*"
              className="hidden"
              disabled={saving}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void handlePhotoChange(file);
              }}
            />
          </label>

          <div className="flex-1 min-w-0">
            {editingName ? (
              <form onSubmit={(e) => void handleRename(e)} className="flex items-center gap-1.5">
                <input
                  type="text"
                  maxLength={60}
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  autoFocus
                  className="flex-1 min-w-0 min-h-[36px] px-2.5 rounded-xl border border-[#2553FF] bg-white dark:bg-[#0D121C] text-sm text-[#121417] dark:text-white focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={saving || draftName.trim().length < 2}
                  className="min-h-[36px] px-3 rounded-xl bg-[#2553FF] text-white text-xs font-semibold disabled:opacity-45 cursor-pointer"
                >
                  Save
                </button>
              </form>
            ) : (
              <div className="flex items-center gap-1.5">
                <p className="font-display text-base font-bold text-[#121417] dark:text-white truncate">
                  {conversation.groupName || 'Group Chat'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setDraftName(conversation.groupName || 'Group Chat');
                    setEditingName(true);
                  }}
                  aria-label="Rename group"
                  className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-[#2553FF] hover:bg-white/70 dark:hover:bg-white/10 cursor-pointer shrink-0"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {conversation.participantIds.length} member
              {conversation.participantIds.length === 1 ? '' : 's'}
            </p>
          </div>
        </div>

        {error && <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">{error}</p>}

        {/* Shareable Invite Link CTA (Available to every group member) */}
        <button
          type="button"
          onClick={() => setInviteOpen(true)}
          className="w-full min-h-[44px] px-3.5 rounded-2xl border border-[#2553FF]/22 dark:border-[#6E92FF]/30 bg-[#EEF2FF]/70 dark:bg-[#1A2542]/65 hover:bg-[#E1E8FF] dark:hover:bg-[#23325A] text-[#2553FF] dark:text-[#8CA8FF] text-xs font-semibold flex items-center justify-between gap-2 transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-2">
            <Link2 className="w-4 h-4" />
            <span>Share group invite link</span>
          </span>
          <span className="text-[11px] font-medium opacity-80">Copy or share</span>
        </button>

        {/* Add Members Toggle */}
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-[0.06em] text-slate-500 dark:text-slate-400">
            Members
          </span>
          <button
            type="button"
            onClick={() => setAddingOpen((o) => !o)}
            className="min-h-[40px] sm:min-h-0 px-2 -mr-2 text-xs font-semibold text-[#2553FF] dark:text-[#7898FF] inline-flex items-center gap-1 hover:underline cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>{addingOpen ? 'Done adding' : 'Add classmates'}</span>
          </button>
        </div>

        {addingOpen && (
          <div className="space-y-2 p-3 rounded-2xl bg-[#F7F6F2] dark:bg-[#0E1420] border border-slate-900/8 dark:border-white/10">
            <input
              type="search"
              value={addFilter}
              onChange={(e) => setAddFilter(e.target.value)}
              placeholder="Search classmates to add..."
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-900/10 dark:border-white/10 bg-white dark:bg-[#131822] text-[16px] sm:text-sm focus:outline-none focus:border-[#2553FF]"
            />
            <div className="max-h-36 overflow-y-auto space-y-1">
              {nonMembers.slice(0, 12).map((u) => (
                <div
                  key={u.uid}
                  className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-xl hover:bg-white dark:hover:bg-[#182030]"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Avatar src={u.avatarUrl} name={u.displayName} size="xs" />
                    <span className="text-xs font-semibold text-[#121417] dark:text-white truncate">
                      {u.displayName}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleAddMember(u)}
                    className="min-h-[38px] sm:min-h-[28px] px-3 rounded-xl bg-[#2553FF] text-white text-[11px] font-semibold disabled:opacity-45 cursor-pointer shrink-0"
                  >
                    Add
                  </button>
                </div>
              ))}
              {nonMembers.length === 0 && (
                <p className="text-xs text-slate-500 text-center py-2">
                  No more classmates to add.
                </p>
              )}
            </div>
          </div>
        )}

        {/* Member Roster */}
        <div className="flex-1 overflow-y-auto space-y-1 min-h-0">
          {conversation.participantIds.map((uid) => {
            const p = conversation.participantProfiles[uid];
            const isMe = uid === profile.uid;
            const isCreator = uid === conversation.createdBy;
            return (
              <button
                key={uid}
                type="button"
                onClick={() => {
                  onClose();
                  onOpenProfile(uid);
                }}
                className="w-full p-2 rounded-xl hover:bg-[#F7F6F2] dark:hover:bg-slate-800/60 flex items-center justify-between gap-3 text-left cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="relative shrink-0">
                    <Avatar
                      src={p?.avatarUrl}
                      name={p?.displayName || 'Student'}
                      size="sm"
                    />
                    {onlineUserIds.has(uid) && (
                      <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#131822]" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#121417] dark:text-white truncate">
                      {p?.displayName || 'Student'}
                      {isMe ? ' (You)' : ''}
                    </p>
                    <p className="text-xs text-slate-500 truncate">
                      @{p?.username || 'student'}
                    </p>
                  </div>
                </div>
                {isCreator && (
                  <span className="text-[11px] font-medium text-slate-400 shrink-0">
                    Creator
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Leave Group */}
        <div className="pt-2 border-t border-slate-900/[0.07] dark:border-white/[0.08]">
          <button
            type="button"
            disabled={leaving}
            onClick={() => void handleLeave()}
            className="w-full min-h-[44px] rounded-xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/65 text-rose-600 dark:text-rose-400 text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            {leaving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <LogOut className="w-4 h-4" />
            )}
            <span>{leaving ? 'Leaving...' : 'Leave group'}</span>
          </button>
        </div>
        <ShareGroupInviteModal
          open={inviteOpen}
          onClose={() => setInviteOpen(false)}
          targetType="group_chat"
          targetId={conversation.id}
          groupName={conversation.groupName || 'Group Chat'}
        />
      </div>
    </div>,
    document.body,
  );
}
