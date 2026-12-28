import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Check,
  Clock,
  Copy,
  Link2,
  Loader2,
  RefreshCw,
  Share2,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  buildGroupInviteUrl,
  copyTextToClipboard,
  createOrGetGroupInvite,
  revokeGroupInvite,
  shareGroupInviteLink,
} from '../lib/groupInvites';
import type { GroupInviteRecord, GroupInviteTargetType } from '../types/campusly';

interface ShareGroupInviteModalProps {
  open: boolean;
  onClose: () => void;
  targetType: GroupInviteTargetType;
  targetId: string;
  groupName: string;
}

const EXPIRY_OPTIONS: Array<{ label: string; days: number | null }> = [
  { label: '7 days', days: 7 },
  { label: '14 days', days: 14 },
  { label: '30 days', days: 30 },
  { label: 'Never expires', days: null },
];

export function ShareGroupInviteModal({
  open,
  onClose,
  targetType,
  targetId,
  groupName,
}: ShareGroupInviteModalProps) {
  const [invite, setInvite] = useState<GroupInviteRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [mutating, setMutating] = useState<'regen' | 'revoke' | null>(null);
  const [expiryDays, setExpiryDays] = useState<number | null>(14);
  const [copied, setCopied] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const copiedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
        copiedTimerRef.current = null;
      }
    };
  }, []);

  const loadInvite = useCallback(
    async (forceNew = false, customExpiry?: number | null) => {
      setError(null);
      setStatusMessage(null);
      if (forceNew) setMutating('regen');
      else setLoading(true);
      try {
        const record = await createOrGetGroupInvite({
          targetType,
          targetId,
          forceNew,
          expiresInDays: customExpiry !== undefined ? customExpiry : expiryDays,
        });
        setInvite(record);
        if (forceNew) {
          setStatusMessage('Fresh invite link created. The previous link was deactivated.');
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load invite link.');
      } finally {
        setLoading(false);
        setMutating(null);
      }
    },
    [expiryDays, targetId, targetType],
  );

  useEffect(() => {
    if (!open) return;
    setCopied(false);
    setStatusMessage(null);
    void loadInvite(false);
  }, [open, loadInvite]);

  useEffect(() => {
    if (!open) {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
        copiedTimerRef.current = null;
      }
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const inviteUrl = invite?.token ? buildGroupInviteUrl(invite.token) : '';
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const kindLabel = targetType === 'community' ? 'community' : 'group chat';

  const formatExpiry = (value: GroupInviteRecord['expiresAt']) => {
    if (!value) return 'Never expires';
    const d = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(d.getTime())) return 'Active';
    return `Expires ${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;
  };

  const scheduleCopiedReset = () => {
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current);
    }
    copiedTimerRef.current = window.setTimeout(() => {
      copiedTimerRef.current = null;
      setCopied(false);
    }, 2200);
  };

  const handleCopy = async () => {
    if (!inviteUrl) return;
    const ok = await copyTextToClipboard(inviteUrl);
    if (ok) {
      setCopied(true);
      setStatusMessage('Invite link copied to clipboard.');
      scheduleCopiedReset();
    } else {
      setError('Could not copy automatically. Select and copy the link above.');
    }
  };

  const handleShare = async () => {
    if (!inviteUrl) return;
    const outcome = await shareGroupInviteLink({
      url: inviteUrl,
      groupName,
      targetType,
    });
    if (outcome === 'copied') {
      setCopied(true);
      setStatusMessage('Invite link copied to clipboard.');
      scheduleCopiedReset();
    } else if (outcome === 'shared') {
      setStatusMessage('Invite shared.');
    }
  };

  const handleRevoke = async () => {
    if (!invite?.id || mutating) return;
    setMutating('revoke');
    setError(null);
    setStatusMessage(null);
    try {
      await revokeGroupInvite(invite.id);
      setInvite(null);
      setStatusMessage('Invite link revoked. Anyone with the old link can no longer use it.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to revoke invite link.');
    } finally {
      setMutating(null);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Invite classmates to ${groupName}`}
      onClick={onClose}
      className="fixed inset-0 z-[96] h-[100dvh] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md bg-white dark:bg-[#131822] border border-slate-900/10 dark:border-white/12 rounded-t-[28px] sm:rounded-3xl p-5 sm:p-6 pb-sheet-safe sm:pb-6 space-y-4 max-h-[90dvh] overflow-y-auto overscroll-contain-sheet shadow-2xl animate-sheet-up sm:animate-none sm:campus-modal-enter"
      >
        <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto -mt-1" />
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-[#EEF2FF] dark:bg-[#1B2746] text-[#2553FF] dark:text-[#8CA8FF] flex items-center justify-center shrink-0">
              <Link2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-base font-bold text-[#121417] dark:text-white truncate">
                Invite to {groupName}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Share this link so classmates can join your {kindLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close invite dialog"
            className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="flex items-start gap-2 text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-xl p-3">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {statusMessage && (
          <div className="flex items-start gap-2 text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 rounded-xl p-3">
            <Check className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{statusMessage}</span>
          </div>
        )}

        {loading ? (
          <div className="py-8 flex flex-col items-center justify-center gap-2.5 text-slate-500">
            <Loader2 className="w-5 h-5 animate-spin text-[#2553FF]" />
            <span className="text-xs font-medium">Generating secure invite link…</span>
          </div>
        ) : invite ? (
          <>
            {/* Link Box */}
            <div className="space-y-2">
              <label className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500 dark:text-slate-400">
                Shareable invite link
              </label>
              <div className="flex items-center gap-2 p-1.5 rounded-2xl bg-[#F6F5F0] dark:bg-[#0B0E14] border border-slate-900/10 dark:border-white/10">
                <input
                  type="text"
                  readOnly
                  value={inviteUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  aria-label="Group invite URL"
                  className="flex-1 min-w-0 bg-transparent px-2.5 py-2 font-mono text-xs text-[#121417] dark:text-slate-200 focus:outline-none truncate"
                />
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-all cursor-pointer ${
                    copied
                      ? 'bg-emerald-600 text-white'
                      : 'bg-[#121417] dark:bg-white text-white dark:text-[#121417] hover:bg-[#2553FF] dark:hover:bg-[#E7ECFF]'
                  }`}
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 px-0.5">
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  <span>{formatExpiry(invite.expiresAt)}</span>
                </span>
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Users className="w-3.5 h-3.5" />
                  <span>
                    {invite.usesCount} {invite.usesCount === 1 ? 'join' : 'joins'} via link
                  </span>
                </span>
              </div>
            </div>

            {/* Primary Actions */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="min-h-[44px] px-4 rounded-xl campus-btn-primary text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copied ? 'Link copied!' : 'Copy invite link'}</span>
              </button>
              {canNativeShare ? (
                <button
                  type="button"
                  onClick={() => void handleShare()}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-900/12 dark:border-white/14 bg-white dark:bg-[#192131] hover:bg-[#F6F5F0] dark:hover:bg-[#202A3E] text-xs font-semibold text-[#121417] dark:text-white inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Share2 className="w-4 h-4" />
                  <span>Share via apps</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={mutating !== null}
                  onClick={() => void loadInvite(true, expiryDays)}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-900/12 dark:border-white/14 bg-white dark:bg-[#192131] hover:bg-[#F6F5F0] dark:hover:bg-[#202A3E] text-xs font-semibold text-[#121417] dark:text-white inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-4 h-4 ${mutating === 'regen' ? 'animate-spin' : ''}`} />
                  <span>Generate fresh link</span>
                </button>
              )}
            </div>

            {/* Link Controls */}
            <div className="pt-3 border-t border-slate-900/[0.07] dark:border-white/[0.08] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="campusly-invite-expiry"
                  className="text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  New link expiration
                </label>
                <select
                  id="campusly-invite-expiry"
                  value={expiryDays === null ? 'never' : String(expiryDays)}
                  onChange={(e) => {
                    const next = e.target.value === 'never' ? null : Number(e.target.value);
                    setExpiryDays(next);
                  }}
                  className="min-h-[34px] px-2.5 rounded-lg border border-slate-900/12 dark:border-white/12 bg-[#F6F5F0] dark:bg-[#0B0E14] text-xs font-medium text-[#121417] dark:text-white"
                >
                  {EXPIRY_OPTIONS.map((opt) => (
                    <option key={opt.label} value={opt.days === null ? 'never' : String(opt.days)}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={mutating !== null}
                  onClick={() => void loadInvite(true, expiryDays)}
                  className="min-h-[36px] px-3 rounded-xl text-xs font-semibold text-[#2553FF] dark:text-[#86A4FF] hover:bg-[#EEF2FF] dark:hover:bg-[#1B2746]/70 inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${mutating === 'regen' ? 'animate-spin' : ''}`} />
                  <span>Reset link</span>
                </button>

                <button
                  type="button"
                  disabled={mutating !== null}
                  onClick={() => void handleRevoke()}
                  className="min-h-[36px] px-3 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {mutating === 'revoke' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  <span>Revoke link</span>
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="py-4 text-center space-y-3">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              There is no active invite link for this {kindLabel} right now.
            </p>
            <button
              type="button"
              onClick={() => void loadInvite(true, expiryDays)}
              className="min-h-[42px] px-4 rounded-xl campus-btn-primary text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Link2 className="w-4 h-4" />
              <span>Create new invite link</span>
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
