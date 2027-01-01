import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Flag,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
  User,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { formatRelativeTime, isSafeUrl } from '../lib/constants';
import {
  deleteReportedTarget,
  fetchAdminReports,
  resolveAdminReport,
} from '../services/campuslyService';
import type { AdminReportRecord, ReportStatus } from '../types/campusly';
import { Avatar } from './Avatar';

interface AdminReportsPanelProps {
  onOpenProfile: (uid: string) => void;
  onOpenCommunity?: (communityId: string) => void;
  onOpenCountChange?: (count: number) => void;
}

const FILTER_OPTIONS: Array<{ value: ReportStatus | 'all'; label: string }> = [
  { value: 'open', label: 'Open' },
  { value: 'action_taken', label: 'Action taken' },
  { value: 'reviewed', label: 'Reviewed' },
  { value: 'dismissed', label: 'Dismissed' },
  { value: 'all', label: 'All' },
];

const STATUS_BADGE: Record<ReportStatus, { label: string; className: string }> = {
  open: {
    label: 'Open',
    className:
      'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25',
  },
  reviewed: {
    label: 'Reviewed',
    className:
      'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/25',
  },
  dismissed: {
    label: 'Dismissed',
    className:
      'bg-slate-500/12 text-slate-700 dark:text-slate-300 border-slate-500/25',
  },
  action_taken: {
    label: 'Action taken',
    className:
      'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
  },
};

export function AdminReportsPanel({
  onOpenProfile,
  onOpenCommunity,
  onOpenCountChange,
}: AdminReportsPanelProps) {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const isAdmin = Boolean(profile?.isAdmin);

  const [filter, setFilter] = useState<ReportStatus | 'all'>('open');
  const [reports, setReports] = useState<AdminReportRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [migrationMissing, setMigrationMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [copiedPath, setCopiedPath] = useState(false);

  const loadReports = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminReports('all', 150);
      setMigrationMissing(res.migrationMissing);
      setReports(res.reports);
      const openCount = res.reports.filter((r) => r.status === 'open').length;
      onOpenCountChange?.(openCount);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load reports.');
    } finally {
      setLoading(false);
    }
  }, [isAdmin, onOpenCountChange]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  if (!isAdmin) return null;

  const visibleReports =
    filter === 'all' ? reports : reports.filter((r) => r.status === filter);
  const openCount = reports.filter((r) => r.status === 'open').length;

  const handleResolve = async (report: AdminReportRecord, status: ReportStatus) => {
    if (busyId) return;
    setBusyId(report.id);
    setError(null);
    try {
      const note = notesById[report.id] ?? report.adminNote ?? '';
      await resolveAdminReport(report.id, status, note);
      setReports((prev) => {
        const next = prev.map((r) =>
          r.id === report.id
            ? {
                ...r,
                status,
                adminNote: note.trim(),
                resolvedAt: status === 'open' ? null : new Date().toISOString(),
              }
            : r,
        );
        onOpenCountChange?.(next.filter((r) => r.status === 'open').length);
        return next;
      });
      showToast({
        id: `rep-${report.id}-${status}`,
        title:
          status === 'dismissed'
            ? 'Report dismissed'
            : status === 'reviewed'
              ? 'Marked as reviewed'
              : status === 'open'
                ? 'Report reopened'
                : 'Report updated',
        tone: 'success',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update report.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteTarget = async (report: AdminReportRecord) => {
    if (busyId) return;
    setBusyId(report.id);
    setError(null);
    try {
      const note = notesById[report.id] || 'Removed by Campusly founder/admin';
      await deleteReportedTarget(report.id, note);
      setConfirmDeleteId(null);
      await loadReports();
      showToast({
        id: `rep-del-${report.id}`,
        title: `Reported ${report.targetType} permanently deleted`,
        tone: 'success',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete reported content.');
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
              Activate Admin Reports Queue
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Run the migration file{' '}
              <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-mono break-all">
                supabase/migrations/20270102_founder_reports_and_verification.sql
              </code>{' '}
              in your Supabase SQL Editor to enable the in-app reports moderation queue, founder styling, and verification applications.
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
            className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            {copiedPath ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedPath ? 'Path copied' : 'Copy migration path'}</span>
          </button>
          <button
            type="button"
            onClick={() => void loadReports()}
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
            <div className="w-9 h-9 rounded-xl bg-rose-500/12 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
              <Flag className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white truncate">
                Reported Content
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {openCount} open {openCount === 1 ? 'report' : 'reports'} · {reports.length} total
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadReports()}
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
                ? reports.length
                : reports.filter((r) => r.status === opt.value).length;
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
          <span>Loading reports...</span>
        </div>
      ) : visibleReports.length === 0 ? (
        <div className="campus-card rounded-[24px] p-8 text-center space-y-1.5">
          <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto" />
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            All clear here
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            No {filter === 'all' ? '' : `${filter.replace('_', ' ')} `}reports in the queue.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleReports.map((report) => {
            const statusInfo = STATUS_BADGE[report.status] || STATUS_BADGE.open;
            const preview = report.targetPreview;
            const isBusy = busyId === report.id;
            const canDeleteTarget =
              (report.targetType === 'post' || report.targetType === 'comment') &&
              Boolean(preview?.exists);

            return (
              <article
                key={report.id}
                className="campus-card rounded-[22px] p-4 sm:p-5 space-y-3.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => onOpenProfile(report.reporterId)}
                      className="shrink-0 cursor-pointer"
                    >
                      <Avatar
                        src={report.reporterAvatarUrl}
                        name={report.reporterDisplayName}
                        size="sm"
                      />
                    </button>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        <button
                          type="button"
                          onClick={() => onOpenProfile(report.reporterId)}
                          className="hover:underline cursor-pointer"
                        >
                          {report.reporterDisplayName}
                        </button>{' '}
                        <span className="font-normal text-slate-500 dark:text-slate-400">
                          reported a {report.targetType}
                        </span>
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        @{report.reporterUsername || 'member'} · {formatRelativeTime(report.createdAt)}
                      </p>
                    </div>
                  </div>

                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border shrink-0 ${statusInfo.className}`}
                  >
                    {statusInfo.label}
                  </span>
                </div>

                {/* Reason */}
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-rose-700 dark:text-rose-300">
                    Reason: {report.reason}
                  </p>
                  {report.details && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      “{report.details}”
                    </p>
                  )}
                </div>

                {/* Reported Content Preview */}
                <div className="rounded-2xl bg-slate-50 dark:bg-[#0D1320] border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-2">
                  {!preview?.exists ? (
                    <p className="text-xs text-slate-500 italic">
                      This {report.targetType} has already been deleted or is no longer available.
                    </p>
                  ) : report.targetType === 'community' ? (
                    <div className="space-y-1">
                      <button
                        type="button"
                        onClick={() => onOpenCommunity?.(report.targetId)}
                        className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                      >
                        {preview.communityName || 'Community'}
                      </button>
                      {preview.content && (
                        <p className="text-xs text-slate-700 dark:text-slate-300 line-clamp-3">
                          {preview.content}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {preview.authorId && (
                        <button
                          type="button"
                          onClick={() => onOpenProfile(preview.authorId!)}
                          className="flex items-center gap-2 text-left cursor-pointer group"
                        >
                          <Avatar
                            src={preview.authorAvatarUrl}
                            name={preview.authorDisplayName || 'Member'}
                            size="xs"
                          />
                          <div className="min-w-0">
                            <span className="text-xs font-semibold text-slate-900 dark:text-white group-hover:underline">
                              {preview.authorDisplayName || 'Member'}
                            </span>
                            {preview.authorUsername && (
                              <span className="text-[11px] text-slate-500 ml-1">
                                @{preview.authorUsername}
                              </span>
                            )}
                          </div>
                        </button>
                      )}
                      {preview.content && (
                        <p className="text-xs text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words leading-relaxed">
                          {preview.content}
                        </p>
                      )}
                      {report.targetType === 'post' &&
                        preview.imageUrl &&
                        isSafeUrl(preview.imageUrl) && (
                          <div className="flex items-center gap-2">
                            <img
                              src={preview.imageUrl}
                              alt="Reported attachment"
                              referrerPolicy="no-referrer"
                              className="h-20 w-28 object-cover rounded-xl border border-slate-200 dark:border-slate-700"
                            />
                            {(preview.imageCount || 0) > 1 && (
                              <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                                <ImageIcon className="w-3.5 h-3.5" />+
                                {(preview.imageCount || 1) - 1} more
                              </span>
                            )}
                          </div>
                        )}
                    </div>
                  )}
                </div>

                {/* Admin Note */}
                <input
                  type="text"
                  maxLength={500}
                  value={notesById[report.id] ?? report.adminNote}
                  onChange={(e) =>
                    setNotesById((prev) => ({ ...prev, [report.id]: e.target.value }))
                  }
                  placeholder="Optional moderation note (internal)..."
                  className="w-full min-h-[40px] sm:min-h-[36px] px-3 py-1.5 text-[16px] sm:text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] text-slate-900 dark:text-white placeholder:text-slate-400"
                />

                {/* Inline Delete Confirmation */}
                {confirmDeleteId === report.id ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30">
                    <p className="text-xs font-medium text-rose-800 dark:text-rose-200">
                      Permanently delete this {report.targetType}? This cannot be undone.
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[36px] px-3 py-1 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-600 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDeleteTarget(report)}
                        className="min-h-[36px] px-3 py-1 text-xs font-semibold rounded-lg bg-rose-600 text-white hover:bg-rose-700 cursor-pointer disabled:opacity-50"
                      >
                        {isBusy ? 'Deleting...' : `Confirm delete`}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {report.targetType === 'user' && preview?.exists && (
                      <button
                        type="button"
                        onClick={() => onOpenProfile(report.targetId)}
                        className="min-h-[40px] sm:min-h-[34px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <User className="w-3.5 h-3.5" />
                        <span>View profile</span>
                      </button>
                    )}

                    {canDeleteTarget && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmDeleteId(report.id)}
                        className="min-h-[40px] sm:min-h-[34px] px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete {report.targetType}</span>
                      </button>
                    )}

                    {report.status === 'open' ? (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleResolve(report, 'reviewed')}
                          className="min-h-[40px] sm:min-h-[34px] px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Mark reviewed</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleResolve(report, 'dismissed')}
                          className="min-h-[40px] sm:min-h-[34px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Dismiss</span>
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleResolve(report, 'open')}
                        className="min-h-[40px] sm:min-h-[34px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reopen</span>
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
