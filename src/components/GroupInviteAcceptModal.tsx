import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Lock,
  MessageSquare,
  Users,
  X,
} from 'lucide-react';
import { isSafeUrl } from '../lib/constants';
import {
  acceptGroupInvite,
  clearPendingInviteToken,
  fetchGroupInvitePreview,
} from '../lib/groupInvites';
import { emitPipEvent } from '../lib/pipEvents';
import type { GroupInviteAcceptResult, GroupInvitePreview } from '../types/campusly';
import { Avatar } from './Avatar';

interface GroupInviteAcceptModalProps {
  token: string | null;
  onDismiss: () => void;
  onJoined: (result: GroupInviteAcceptResult) => void;
}

export function GroupInviteAcceptModal({
  token,
  onDismiss,
  onJoined,
}: GroupInviteAcceptModalProps) {
  const [preview, setPreview] = useState<GroupInvitePreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setPreview(null);
      setError(null);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    void fetchGroupInvitePreview(token)
      .then((res) => {
        if (!active) return;
        setPreview(res);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load this invite.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token]);

  const handleClose = () => {
    clearPendingInviteToken();
    onDismiss();
  };

  useEffect(() => {
    if (!token) {
      setJoining(false);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !joining) {
        clearPendingInviteToken();
        onDismiss();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [token, joining, onDismiss]);

  if (!token || typeof document === 'undefined') return null;

  const handleAccept = async () => {
    if (joining) return;
    setJoining(true);
    setError(null);
    try {
      const result = await acceptGroupInvite(token);
      clearPendingInviteToken();
      if (!result.alreadyMember) {
        emitPipEvent({
          type: 'group_joined',
          message: `Welcome to ${result.name}!`,
        });
      }
      onJoined(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join this group.');
    } finally {
      setJoining(false);
    }
  };

  const isCommunity = preview?.targetType === 'community';

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Group invitation"
      onClick={handleClose}
      className="fixed inset-0 z-[98] h-[100dvh] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md bg-white dark:bg-[#131822] border border-slate-900/10 dark:border-white/12 rounded-t-3xl sm:rounded-3xl overflow-hidden shadow-2xl campus-modal-enter pb-safe"
      >
        {loading ? (
          <div className="p-8 flex flex-col items-center justify-center gap-3 text-slate-500">
            <Loader2 className="w-6 h-6 animate-spin text-[#2553FF]" />
            <p className="text-sm font-medium">Checking group invitation…</p>
          </div>
        ) : error && !preview ? (
          <div className="p-6 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 text-rose-600 dark:text-rose-400">
                <AlertCircle className="w-5 h-5 shrink-0" />
                <h3 className="font-display text-base font-bold">Could not open invite</h3>
              </div>
              <button
                type="button"
                onClick={handleClose}
                aria-label="Close"
                className="p-1.5 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{error}</p>
            <button
              type="button"
              onClick={handleClose}
              className="w-full min-h-[44px] rounded-xl campus-btn-primary text-xs font-semibold cursor-pointer"
            >
              Continue to Campusly
            </button>
          </div>
        ) : preview && !preview.valid ? (
          <div className="p-6 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 text-amber-600 dark:text-amber-400">
                <AlertCircle className="w-5 h-5 shrink-0" />
                <h3 className="font-display text-base font-bold text-[#121417] dark:text-white">
                  Invite link unavailable
                </h3>
              </div>
              <button
                type="button"
                onClick={handleClose}
                aria-label="Close"
                className="p-1.5 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {preview.reason || 'This invite link has expired or been revoked by a group member.'}
            </p>
            <button
              type="button"
              onClick={handleClose}
              className="w-full min-h-[44px] rounded-xl campus-btn-primary text-xs font-semibold cursor-pointer"
            >
              Got it
            </button>
          </div>
        ) : preview ? (
          <>
            {/* Cover / Header Banner */}
            <div className="relative h-28 bg-gradient-to-br from-[#2553FF] via-[#1C3FB8] to-[#0E162B] overflow-hidden">
              {isSafeUrl(preview.coverUrl) && (
                <img
                  src={preview.coverUrl}
                  alt={preview.name || 'Group'}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/25 to-transparent" />
              <button
                type="button"
                onClick={handleClose}
                aria-label="Dismiss invitation"
                className="absolute top-3 right-3 w-8 h-8 rounded-full bg-black/45 text-white hover:bg-black/65 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
              <div className="absolute bottom-3 left-5 right-5 flex items-center gap-2 text-white">
                {isCommunity ? (
                  <Users className="w-4 h-4 text-[#F9632B]" />
                ) : (
                  <MessageSquare className="w-4 h-4 text-[#8CA8FF]" />
                )}
                <span className="text-xs font-semibold tracking-wide uppercase text-white/90">
                  {isCommunity ? 'Community invitation' : 'Group chat invitation'}
                </span>
                {preview.isPrivate && <Lock className="w-3.5 h-3.5 text-white/80 ml-auto" />}
              </div>
            </div>

            <div className="p-5 sm:p-6 space-y-4">
              {/* Group details */}
              <div className="space-y-1.5">
                <h2 className="font-display text-xl font-bold text-[#121417] dark:text-white leading-snug">
                  {preview.name || 'Campusly Group'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {preview.memberCount || 1}{' '}
                  {(preview.memberCount || 1) === 1 ? 'member' : 'members'}
                  {preview.category ? ` · ${preview.category}` : ''}
                  {preview.college ? ` · ${preview.college}` : ''}
                </p>
                {preview.description && (
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed pt-1 line-clamp-3">
                    {preview.description}
                  </p>
                )}
              </div>

              {/* Inviter */}
              {preview.inviterName && (
                <div className="flex items-center gap-2.5 p-2.5 rounded-2xl bg-[#F6F5F0] dark:bg-[#192131]">
                  <Avatar
                    src={preview.inviterAvatarUrl}
                    name={preview.inviterName}
                    size="sm"
                  />
                  <div className="min-w-0 text-xs">
                    <p className="text-slate-500 dark:text-slate-400">Invited by</p>
                    <p className="font-semibold text-[#121417] dark:text-white truncate">
                      {preview.inviterName}
                    </p>
                  </div>
                </div>
              )}

              {preview.alreadyMember && (
                <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 rounded-xl p-3">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>You&apos;re already a member of this group.</span>
                </div>
              )}

              {error && (
                <div className="flex items-start gap-2 text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-xl p-3">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex flex-col-reverse sm:flex-row items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleClose}
                  className="w-full sm:w-auto sm:flex-1 min-h-[44px] px-4 rounded-xl border border-slate-900/12 dark:border-white/14 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-[#F6F5F0] dark:hover:bg-[#1C2536] transition-colors cursor-pointer"
                >
                  Not now
                </button>
                <button
                  type="button"
                  disabled={joining}
                  onClick={() => void handleAccept()}
                  className="w-full sm:w-auto sm:flex-[1.5] min-h-[44px] px-5 rounded-xl campus-btn-primary text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-55 cursor-pointer"
                >
                  {joining ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <span>{preview.alreadyMember ? 'Open group' : 'Accept & join'}</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>
            </div>
          </>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
