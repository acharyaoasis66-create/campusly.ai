import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { formatRelativeTime, isSafeUrl } from '../lib/constants';
import {
  fetchAdminVerificationRequests,
  reviewVerificationRequest,
  setUserVerifiedStatus,
} from '../services/campuslyService';
import type {
  VerificationRequestRecord,
  VerificationRequestStatus,
} from '../types/campusly';
import { Avatar } from './Avatar';
import { VerifiedBadge } from './VerifiedBadge';

interface AdminVerificationPanelProps {
  onOpenProfile: (uid: string) => void;
  onPendingCountChange?: (count: number) => void;
}

const FILTER_OPTIONS: Array<{ value: VerificationRequestStatus | 'all'; label: string }> = [
  { value: 'pending', label: 'Pending' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'all', label: 'All' },
];

export function AdminVerificationPanel({
  onOpenProfile,
  onPendingCountChange,
}: AdminVerificationPanelProps) {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const isAdmin = Boolean(profile?.isAdmin);

  const [filter, setFilter] = useState<VerificationRequestStatus | 'all'>('pending');
  const [requests, setRequests] = useState<VerificationRequestRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [migrationMissing, setMigrationMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [copiedPath, setCopiedPath] = useState(false);

  const loadRequests = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminVerificationRequests('all', 150);
      setMigrationMissing(res.migrationMissing);
      setRequests(res.requests);
      onPendingCountChange?.(res.requests.filter((r) => r.status === 'pending').length);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load verification requests.');
    } finally {
      setLoading(false);
    }
  }, [isAdmin, onPendingCountChange]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  if (!isAdmin) return null;

  const visibleRequests =
    filter === 'all' ? requests : requests.filter((r) => r.status === filter);
  const pendingCount = requests.filter((r) => r.status === 'pending').length;

  const handleDecision = async (
    req: VerificationRequestRecord,
    decision: 'approved' | 'rejected',
  ) => {
    if (busyId) return;
    setBusyId(req.id);
    setError(null);
    try {
      const note = notesById[req.id] ?? '';
      await reviewVerificationRequest(req.id, decision, note, req.userId);
      setRequests((prev) => {
        const next = prev.map((item) =>
          item.id === req.id
            ? {
                ...item,
                status: decision,
                reviewerNote: note.trim(),
                isVerified: decision === 'approved' ? true : item.isVerified,
                reviewedAt: new Date().toISOString(),
              }
            : item,
        );
        onPendingCountChange?.(next.filter((r) => r.status === 'pending').length);
        return next;
      });
      showToast({
        id: `ver-${req.id}-${decision}`,
        title:
          decision === 'approved'
            ? `Verified tick granted to @${req.username}`
            : `Declined request from @${req.username}`,
        tone: decision === 'approved' ? 'success' : 'info',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update request.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleTick = async (req: VerificationRequestRecord, nextVerified: boolean) => {
    if (busyId) return;
    setBusyId(req.id);
    setError(null);
    try {
      await setUserVerifiedStatus(req.userId, nextVerified);
      setRequests((prev) =>
        prev.map((item) =>
          item.userId === req.userId ? { ...item, isVerified: nextVerified } : item,
        ),
      );
      showToast({
        id: `ver-toggle-${req.userId}`,
        title: nextVerified
          ? `Verification tick granted to @${req.username}`
          : `Verification tick removed from @${req.username}`,
        tone: 'success',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update verification badge.');
    } finally {
      setBusyId(null);
    }
  };

  if (migrationMissing) {
    return (
      <div className="campus-card rounded-[24px] p-5 sm:p-6 space-y-3 border border-amber-400/40 dark:border-amber-500/30">
        <div className="flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
          <div className="space-y-1 min-w-0">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Activate Verification Applications
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Run{' '}
              <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-mono break-all">
                supabase/migrations/20270102_founder_reports_and_verification.sql
              </code>{' '}
              in your Supabase SQL Editor to enable verification requests and founder approvals.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(
                  'supabase/migrations/20270102_founder_reports_and_verification.sql',
                );
                setCopiedPath(true);
                window.setTimeout(() => setCopiedPath(false), 1800);
              } catch {
                // Ignore clipboard failure
              }
            }}
            className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            {copiedPath ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedPath ? 'Path copied' : 'Copy migration path'}</span>
          </button>
          <button
            type="button"
            onClick={() => void loadRequests()}
            className="min-h-[40px] px-3.5 py-1.5 rounded-xl campus-btn-primary text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Check again</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="campus-card rounded-[24px] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-sky-500/12 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
              <BadgeCheck className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white truncate">
                Verification Requests
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {pendingCount} pending · approve to grant the blue tick mark
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadRequests()}
            className="min-h-[40px] sm:min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {FILTER_OPTIONS.map((opt) => {
            const active = filter === opt.value;
            const count =
              opt.value === 'all'
                ? requests.length
                : requests.filter((r) => r.status === opt.value).length;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => setFilter(opt.value)}
                className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white'
                    : 'bg-transparent text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {opt.label} ({count})
              </button>
            );
          })}
        </div>

        {error && (
          <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-700 dark:text-rose-300">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {loading ? (
        <div className="campus-card rounded-[24px] p-8 flex items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Loading verification requests...</span>
        </div>
      ) : visibleRequests.length === 0 ? (
        <div className="campus-card rounded-[24px] p-8 text-center space-y-1.5">
          <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto" />
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            No {filter === 'all' ? '' : `${filter} `}requests
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Applications from members seeking a verification tick will appear here.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleRequests.map((req) => {
            const isBusy = busyId === req.id;
            const statusStyle =
              req.status === 'approved'
                ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                : req.status === 'rejected'
                  ? 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25'
                  : 'bg-amber-500/12 text-amber-800 dark:text-amber-300 border-amber-500/25';

            return (
              <article
                key={req.id}
                className="campus-card rounded-[22px] p-4 sm:p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenProfile(req.userId)}
                    className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer group"
                  >
                    <Avatar src={req.avatarUrl} name={req.displayName} size="md" />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1 truncate group-hover:underline">
                        <span className="truncate">{req.displayName}</span>
                        <VerifiedBadge
                          userId={req.userId}
                          isVerified={req.isVerified}
                          isFounder={req.isFounder}
                          size="xs"
                        />
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        @{req.username || 'member'}
                        {req.college ? ` · ${req.college}` : ''}
                        {' · '}
                        {formatRelativeTime(req.createdAt)}
                      </p>
                    </div>
                  </button>

                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold capitalize border shrink-0 ${statusStyle}`}
                  >
                    {req.status}
                  </span>
                </div>

                <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap break-words rounded-xl bg-slate-50 dark:bg-[#0D1320] border border-slate-200/80 dark:border-slate-800 p-3">
                  {req.reason}
                </p>

                {req.portfolioUrl && isSafeUrl(req.portfolioUrl) && (
                  <a
                    href={req.portfolioUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline break-all"
                  >
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    <span>{req.portfolioUrl}</span>
                  </a>
                )}

                {req.status === 'pending' && (
                  <input
                    type="text"
                    maxLength={300}
                    value={notesById[req.id] ?? ''}
                    onChange={(e) =>
                      setNotesById((prev) => ({ ...prev, [req.id]: e.target.value }))
                    }
                    placeholder="Optional note to applicant (shown if declined)..."
                    className="w-full min-h-[40px] sm:min-h-[36px] px-3 py-1.5 text-[16px] sm:text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] text-slate-900 dark:text-white placeholder:text-slate-400"
                  />
                )}

                {req.status !== 'pending' && req.reviewerNote && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Note: {req.reviewerNote}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  {req.status === 'pending' ? (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDecision(req, 'approved')}
                        className="min-h-[40px] sm:min-h-[34px] px-3.5 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <BadgeCheck className="w-3.5 h-3.5" />
                        <span>Approve & grant tick</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDecision(req, 'rejected')}
                        className="min-h-[40px] sm:min-h-[34px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                      >
                        <XCircle className="w-3.5 h-3.5 text-rose-500" />
                        <span>Decline</span>
                      </button>
                    </>
                  ) : !req.isFounder ? (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleToggleTick(req, !req.isVerified)}
                      className="min-h-[40px] sm:min-h-[34px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                    >
                      <BadgeCheck className="w-3.5 h-3.5 text-sky-500" />
                      <span>{req.isVerified ? 'Revoke tick' : 'Grant tick'}</span>
                    </button>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
