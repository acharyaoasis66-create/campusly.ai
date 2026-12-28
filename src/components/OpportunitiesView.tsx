import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { useBackButtonClose } from '../lib/backNavigation';
import { isSafeUrl, OPPORTUNITY_CATEGORIES } from '../lib/constants';
import {
  createOpportunity,
  fetchOpportunitySyncOverview,
  removeSavedOpportunity,
  setOpportunitySyncEnabled,
  subscribeOpportunities,
  subscribeSavedOpportunities,
  triggerManualUnstopSync,
  upsertSavedOpportunity,
} from '../services/campuslyService';
import type {
  Opportunity,
  OpportunityCategory,
  OpportunitySyncConfig,
  OpportunitySyncRun,
  SavedOpportunityRecord,
  TimestampValue,
} from '../types/campusly';
import { CollapsibleListItem } from './CollapsibleListItem';
import { SwipeActionRow } from './SwipeActionRow';

function formatShortDate(value: TimestampValue | undefined): string {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatDateTime(value: TimestampValue | undefined): string {
  if (!value) return 'Never';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return 'Never';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function isOpportunityExpired(opp: Opportunity): boolean {
  if (opp.status === 'expired' || opp.status === 'unavailable') return true;
  if (opp.deadlineAt) {
    const ms = Date.parse(String(opp.deadlineAt));
    if (!Number.isNaN(ms) && ms < Date.now()) return true;
  }
  return false;
}

function formatWorkMode(opp: Opportunity): string {
  if (opp.workMode === 'online') return 'Online';
  if (opp.workMode === 'offline') return 'In-person';
  if (opp.workMode === 'hybrid') return 'Hybrid';
  return opp.isRemote ? 'Remote' : '';
}

function formatParticipation(type: Opportunity['participationType']): string {
  if (type === 'individual') return 'Individual';
  if (type === 'team') return 'Team';
  if (type === 'both') return 'Individual or Team';
  return '';
}

export function OpportunitiesView() {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [savedMap, setSavedMap] = useState<Record<string, SavedOpportunityRecord>>({});
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [trackerTab, setTrackerTab] = useState<'browse' | 'tracker'>('browse');
  const [createOpen, setCreateOpen] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const busyOppIdsRef = useRef<Set<string>>(new Set());

  useBackButtonClose(createOpen, () => {
    if (!creating) setCreateOpen(false);
  });

  useEffect(() => {
    if (!createOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !creating) {
        setCreateOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [createOpen, creating]);

  // Admin-only Unstop sync state (only loaded when profile.isAdmin is true)
  const [adminPanelOpen, setAdminPanelOpen] = useState(false);
  const [syncConfig, setSyncConfig] = useState<OpportunitySyncConfig | null>(null);
  const [syncRuns, setSyncRuns] = useState<OpportunitySyncRun[]>([]);
  const [syncLoading, setSyncLoading] = useState(false);
  const [syncTriggering, setSyncTriggering] = useState(false);
  const [syncToggling, setSyncToggling] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [expandedRunErrors, setExpandedRunErrors] = useState<Record<string, boolean>>({});

  const [form, setForm] = useState({
    title: '',
    organization: '',
    category: 'internship' as OpportunityCategory,
    description: '',
    eligibility: '',
    deadline: '',
    applyUrl: '',
    location: 'Remote',
    isRemote: true,
  });

  useEffect(() => {
    const u1 = subscribeOpportunities(setOpportunities);
    if (!profile) return u1;
    const u2 = subscribeSavedOpportunities(profile.uid, setSavedMap);
    return () => {
      u1();
      u2();
    };
  }, [profile]);

  const loadSyncOverview = useCallback(async () => {
    if (!profile?.isAdmin) return;
    setSyncLoading(true);
    setSyncError(null);
    try {
      const overview = await fetchOpportunitySyncOverview();
      setSyncConfig(overview.config);
      setSyncRuns(overview.runs);
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Unable to load sync status.');
    } finally {
      setSyncLoading(false);
    }
  }, [profile?.isAdmin]);

  useEffect(() => {
    if (profile?.isAdmin && adminPanelOpen) {
      void loadSyncOverview();
    }
  }, [profile?.isAdmin, adminPanelOpen, loadSyncOverview]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return opportunities.filter((o) => {
      if (o.isSampleListing) return false;
      const expired = isOpportunityExpired(o);
      if (trackerTab === 'tracker') {
        if (!savedMap[o.id]) return false;
      } else if (expired) {
        return false;
      }
      if (categoryFilter !== 'all' && o.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        o.title.toLowerCase().includes(q) ||
        o.organization.toLowerCase().includes(q) ||
        o.description.toLowerCase().includes(q) ||
        o.location.toLowerCase().includes(q) ||
        o.eligibility.toLowerCase().includes(q) ||
        (o.rewardText || '').toLowerCase().includes(q) ||
        (o.source === 'unstop' && 'unstop'.includes(q)) ||
        (o.skills || []).some((skill) => skill.toLowerCase().includes(q))
      );
    });
  }, [opportunities, savedMap, trackerTab, categoryFilter, search]);

  if (!profile) return null;

  const latestRun = syncRuns[0] ?? null;

  const handleManualSync = async () => {
    if (!profile.isAdmin || syncTriggering) return;
    setSyncTriggering(true);
    setSyncError(null);
    setSyncMessage(null);
    try {
      const res = await triggerManualUnstopSync();
      setSyncMessage(
        `Sync ${res.status}: ${res.discoveredCount} discovered, ${res.insertedCount} added, ${res.updatedCount} updated, ${res.expiredCount} expired${res.failedCount ? `, ${res.failedCount} warnings` : ''}.`,
      );
      await loadSyncOverview();
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Unable to run Unstop sync.');
      await loadSyncOverview().catch(() => {});
    } finally {
      setSyncTriggering(false);
    }
  };

  const handleToggleAutoSync = async () => {
    if (!profile.isAdmin || !syncConfig || syncToggling) return;
    const nextEnabled = !syncConfig.enabled;
    setSyncToggling(true);
    setSyncError(null);
    try {
      await setOpportunitySyncEnabled(nextEnabled, profile.uid);
      setSyncConfig((prev) => (prev ? { ...prev, enabled: nextEnabled } : prev));
      setSyncMessage(
        nextEnabled
          ? `Automatic Unstop sync enabled (every ${syncConfig.scheduleHours}h).`
          : 'Automatic Unstop sync paused.',
      );
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Unable to update auto-sync setting.');
    } finally {
      setSyncToggling(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating) return;
    if (form.applyUrl.trim() && !isSafeUrl(form.applyUrl.trim())) {
      setFormError('Please enter a valid https:// application URL.');
      return;
    }
    setCreating(true);
    setFormError(null);
    try {
      await createOpportunity({ creator: profile, ...form });
      setCreateOpen(false);
      showToast({ title: 'Opportunity published', tone: 'success' });
      setForm({
        title: '',
        organization: '',
        category: 'internship',
        description: '',
        eligibility: '',
        deadline: '',
        applyUrl: '',
        location: 'Remote',
        isRemote: true,
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to share opportunity.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="w-full max-w-full min-w-0 space-y-4 sm:space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl sm:text-[30px] font-bold text-[#0F172A] dark:text-white tracking-tight leading-tight">
            Opportunities
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Internships, hackathons, scholarships, workshops, and student programs.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {profile.isAdmin && (
            <button
              type="button"
              onClick={() => setAdminPanelOpen((open) => !open)}
              className="min-h-[44px] sm:min-h-[42px] px-3.5 py-2 rounded-2xl text-xs font-semibold flex items-center gap-1.5 border border-slate-900/10 dark:border-white/10 bg-white/90 dark:bg-[#101522] text-[#0F172A] dark:text-white hover:bg-slate-50 dark:hover:bg-white/5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <ShieldCheck className="w-4 h-4 text-indigo-500 shrink-0" />
              <span>Unstop Sync</span>
              {adminPanelOpen ? (
                <ChevronUp className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className={`campus-btn-primary min-h-[44px] sm:min-h-[42px] px-4 py-2 rounded-2xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
              profile.isAdmin ? 'flex-1 sm:flex-initial' : 'w-full sm:w-auto'
            }`}
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>Share opportunity</span>
          </button>
        </div>
      </div>

      {/* Admin-Only Unstop Sync Controls & Diagnostics */}
      {profile.isAdmin && adminPanelOpen && (
        <div className="campus-card rounded-[22px] sm:rounded-[24px] p-4 sm:p-5 space-y-4 border border-indigo-500/15 min-w-0 overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-display text-sm font-bold text-[#0F172A] dark:text-white flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-indigo-500 shrink-0" />
                <span>Unstop Synchronization Controls (Admin)</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 break-words">
                Scheduled backend sync every {syncConfig?.scheduleHours ?? 48} hours · Last
                successful sync: {formatDateTime(syncConfig?.lastSuccessfulSyncAt)}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={syncToggling || !syncConfig}
                onClick={handleToggleAutoSync}
                className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                  syncConfig?.enabled
                    ? 'border-emerald-600/40 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400'
                    : 'border-slate-900/10 dark:border-white/10 text-slate-600 dark:text-slate-300'
                }`}
              >
                Auto-Sync: {syncConfig?.enabled ? 'Enabled' : 'Paused'}
              </button>

              <button
                type="button"
                disabled={syncTriggering}
                onClick={handleManualSync}
                className="min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] flex items-center gap-1.5 hover:opacity-90 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 shrink-0 ${syncTriggering ? 'animate-spin' : ''}`}
                />
                <span>{syncTriggering ? 'Syncing Unstop...' : 'Sync Unstop Now'}</span>
              </button>
            </div>
          </div>

          {syncMessage && (
            <p className="text-xs text-emerald-700 dark:text-emerald-400 break-words">
              {syncMessage}
            </p>
          )}
          {syncError && (
            <p className="text-xs text-rose-600 dark:text-rose-400 flex items-start gap-1.5 break-words">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span className="min-w-0 break-words">{syncError}</span>
            </p>
          )}

          {latestRun && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1">
              {[
                { label: 'Discovered', value: latestRun.discoveredCount },
                { label: 'Added', value: latestRun.insertedCount },
                { label: 'Updated', value: latestRun.updatedCount },
                { label: 'Expired', value: latestRun.expiredCount },
                { label: 'Failed', value: latestRun.failedCount },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="last:col-span-2 sm:last:col-span-1 rounded-xl px-3 py-2 bg-[#F5F7FB] dark:bg-[#0B0F1A] border border-slate-900/[0.06] dark:border-white/[0.06]"
                >
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">{stat.label}</p>
                  <p className="font-mono text-base font-bold tabular-nums text-[#0F172A] dark:text-white">
                    {stat.value}
                  </p>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-2 pt-1 border-t border-slate-900/[0.06] dark:border-white/[0.07]">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Recent Sync Runs
              </p>
              <button
                type="button"
                disabled={syncLoading}
                onClick={loadSyncOverview}
                className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                {syncLoading ? 'Refreshing...' : 'Refresh log'}
              </button>
            </div>

            {syncRuns.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No synchronization runs recorded yet. Click Sync Unstop Now to populate listings.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {syncRuns.map((run) => {
                  const hasErrors = Boolean(run.errorSummary || run.errorDetails.length > 0);
                  const showErr = Boolean(expandedRunErrors[run.id]);
                  return (
                    <div
                      key={run.id}
                      className="rounded-xl px-3 py-2 text-xs bg-[#F5F7FB]/80 dark:bg-[#0B0F1A]/80 border border-slate-900/[0.05] dark:border-white/[0.06] space-y-1 min-w-0"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                          <span
                            className={`font-semibold capitalize ${
                              run.status === 'completed'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : run.status === 'failed'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {run.status.replace('_', ' ')}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className="capitalize text-slate-600 dark:text-slate-300">
                            {run.triggerType}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className="text-slate-500 dark:text-slate-400">
                            {formatDateTime(run.startedAt)}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-400">
                          +{run.insertedCount} / ~{run.updatedCount} / -{run.expiredCount}
                          {run.failedCount > 0 ? ` (${run.failedCount} err)` : ''}
                        </span>
                      </div>

                      {hasErrors && (
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedRunErrors((prev) => ({ ...prev, [run.id]: !prev[run.id] }))
                            }
                            className="text-[11px] text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                          >
                            {showErr ? 'Hide error details' : 'View error details'}
                          </button>
                          {showErr && (
                            <div className="mt-1 space-y-0.5 text-[11px] text-slate-600 dark:text-slate-400 font-mono break-all">
                              {run.errorSummary && <p>{run.errorSummary}</p>}
                              {run.errorDetails.slice(0, 6).map((err, idx) => (
                                <p key={`${run.id}_${idx}`}>
                                  [{err.scope}
                                  {err.itemId ? `#${err.itemId}` : ''}] {err.message}
                                </p>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tabs + Search */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3 min-w-0">
        <div className="grid grid-cols-2 sm:inline-flex items-center p-1 bg-[#EEF1F7] dark:bg-[#101522] rounded-2xl border border-slate-900/[0.05] dark:border-white/[0.07] shrink-0">
          <button
            type="button"
            onClick={() => setTrackerTab('browse')}
            className={`min-h-[42px] sm:min-h-[38px] px-3.5 py-2 sm:py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
              trackerTab === 'browse'
                ? 'bg-white dark:bg-[#1A2236] text-[#0F172A] dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
            }`}
          >
            All Listings
          </button>
          <button
            type="button"
            onClick={() => setTrackerTab('tracker')}
            className={`min-h-[42px] sm:min-h-[38px] px-3.5 py-2 sm:py-1.5 rounded-xl text-xs font-semibold tabular-nums whitespace-nowrap transition-all cursor-pointer ${
              trackerTab === 'tracker'
                ? 'bg-white dark:bg-[#1A2236] text-[#0F172A] dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
            }`}
          >
            My Tracker ({Object.keys(savedMap).length})
          </button>
        </div>

        <div className="relative w-full sm:flex-1 sm:max-w-sm min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search role, org, skills, or location..."
            className="w-full min-h-[44px] sm:min-h-[42px] pl-10 pr-3 py-1.5 text-[16px] sm:text-xs rounded-2xl border border-slate-900/[0.08] dark:border-white/[0.09] bg-white/90 dark:bg-[#101522]/90 focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500 outline-none transition-all"
          />
        </div>
      </div>

      {/* Horizontal Category Filter Strip — Contained cleanly for mobile swipe */}
      <div className="-mx-3.5 px-3.5 sm:mx-0 sm:px-0 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-1.5 pb-1 w-max min-w-full">
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={`min-h-[42px] sm:min-h-[36px] px-3.5 py-1 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
              categoryFilter === 'all'
                ? 'bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] shadow-sm'
                : 'bg-white/90 dark:bg-[#101522] text-slate-600 dark:text-slate-400 border border-slate-900/[0.07] dark:border-white/[0.08] hover:text-[#0F172A] dark:hover:text-white'
            }`}
          >
            All
          </button>
          {OPPORTUNITY_CATEGORIES.map((c) => (
            <button
              key={c.value}
              type="button"
              onClick={() => setCategoryFilter(c.value)}
              className={`min-h-[42px] sm:min-h-[36px] px-3.5 py-1 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                categoryFilter === c.value
                  ? 'bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] shadow-sm'
                  : 'bg-white/90 dark:bg-[#101522] text-slate-600 dark:text-slate-400 border border-slate-900/[0.07] dark:border-white/[0.08] hover:text-[#0F172A] dark:hover:text-white'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      {actionError && <p className="text-xs text-rose-600 break-words">{actionError}</p>}

      {filtered.length === 0 ? (
        <div className="campus-card rounded-[24px] sm:rounded-[26px] p-8 sm:p-10 text-center space-y-2">
          <Briefcase className="w-6 h-6 text-indigo-400 mx-auto" />
          <p className="font-display text-base font-bold text-[#0F172A] dark:text-white">
            {trackerTab === 'tracker' ? 'No saved or applied opportunities yet' : 'No listings found'}
          </p>
          <p className="text-xs text-slate-500">
            Share a real student internship, hackathon, or scholarship with your campus.
          </p>
        </div>
      ) : (
        <div className="space-y-3.5 sm:space-y-4">
          <AnimatePresence initial={false}>
            {filtered.map((opp) => {
              const saved = savedMap[opp.id];
              const expired = isOpportunityExpired(opp);
              const workModeLabel = formatWorkMode(opp);
              const participationLabel = formatParticipation(opp.participationType);
              const startLabel = formatShortDate(opp.startsAt);
              const endLabel = formatShortDate(opp.endsAt);
              const deadlineLabel = opp.deadline || formatShortDate(opp.deadlineAt);
              const isExpanded = Boolean(expandedIds[opp.id]);
              const hasLongDesc = opp.description.length > 260;
              const visibleDescription =
                hasLongDesc && !isExpanded
                  ? `${opp.description.slice(0, 260).trimEnd()}…`
                  : opp.description;
              const safeLogoUrl = opp.logoUrl && isSafeUrl(opp.logoUrl) ? opp.logoUrl : '';

              const handleToggleSaved = async () => {
                if (busyOppIdsRef.current.has(opp.id)) return;
                busyOppIdsRef.current.add(opp.id);
                setActionError(null);
                try {
                  if (saved) {
                    const prevStatus = saved.status;
                    const prevNotes = saved.notes;
                    await removeSavedOpportunity(profile.uid, opp.id);
                    showToast({
                      id: `opp-unsave-${opp.id}`,
                      title: 'Removed from tracker',
                      action: {
                        label: 'Undo',
                        onClick: () => {
                          void upsertSavedOpportunity(profile.uid, opp.id, prevStatus, prevNotes);
                        },
                      },
                    });
                  } else {
                    await upsertSavedOpportunity(profile.uid, opp.id, 'saved');
                    showToast({
                      id: `opp-save-${opp.id}`,
                      title: 'Saved to My Tracker',
                      tone: 'success',
                    });
                  }
                } catch (err) {
                  setActionError(
                    err instanceof Error ? err.message : 'Unable to update saved status.',
                  );
                } finally {
                  busyOppIdsRef.current.delete(opp.id);
                }
              };

              const handleMarkApplied = async () => {
                if (busyOppIdsRef.current.has(opp.id)) return;
                busyOppIdsRef.current.add(opp.id);
                setActionError(null);
                try {
                  await upsertSavedOpportunity(profile.uid, opp.id, 'applied');
                  showToast({
                    id: `opp-applied-${opp.id}`,
                    title: 'Marked as applied',
                    tone: 'success',
                  });
                } catch (err) {
                  setActionError(
                    err instanceof Error ? err.message : 'Unable to mark as applied.',
                  );
                } finally {
                  busyOppIdsRef.current.delete(opp.id);
                }
              };

              return (
                <CollapsibleListItem key={opp.id}>
                  <SwipeActionRow
                    className="rounded-[22px] sm:rounded-[26px]"
                    leftAction={{
                      label: saved ? 'Remove' : 'Save',
                      icon: <Bookmark className={`w-4 h-4 ${saved ? '' : 'fill-current'}`} />,
                      toneClass: saved
                        ? 'bg-slate-700 text-white'
                        : 'bg-indigo-600 text-white',
                      onTrigger: handleToggleSaved,
                    }}
                    rightAction={
                      trackerTab === 'tracker' && saved
                        ? {
                            label: 'Remove',
                            icon: <Trash2 className="w-4 h-4" />,
                            toneClass: 'bg-rose-600 text-white',
                            onTrigger: handleToggleSaved,
                          }
                        : saved?.status !== 'applied' &&
                            saved?.status !== 'interviewing' &&
                            saved?.status !== 'accepted'
                          ? {
                              label: 'Applied',
                              icon: <CheckCircle2 className="w-4 h-4" />,
                              toneClass: 'bg-emerald-600 text-white',
                              onTrigger: handleMarkApplied,
                            }
                          : undefined
                    }
                  >
                    <div className="campus-card campus-card-interactive rounded-[22px] sm:rounded-[26px] p-4 sm:p-6 space-y-3 min-w-0 overflow-hidden">
                      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 sm:gap-3 min-w-0">
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          {safeLogoUrl && (
                            <img
                              src={safeLogoUrl}
                              alt={opp.organization ? `${opp.organization} logo` : opp.title}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="w-10 h-10 rounded-xl object-contain bg-white border border-slate-900/[0.07] p-1 shrink-0 mt-0.5"
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="text-xs text-slate-500 dark:text-slate-400 break-words leading-relaxed">
                              <span className="capitalize font-semibold text-indigo-600 dark:text-indigo-400">
                                {opp.category.replace('_', ' ')}
                              </span>
                              {opp.organization ? ` · ${opp.organization}` : ''}
                              {opp.location ? ` · ${opp.location}` : ''}
                              {workModeLabel &&
                              opp.location.toLowerCase() !== workModeLabel.toLowerCase()
                                ? ` (${workModeLabel})`
                                : ''}
                              {' · '}
                              {opp.source === 'unstop' ? (
                                <span className="text-slate-600 dark:text-slate-300 font-medium">
                                  Source: Unstop
                                </span>
                              ) : (
                                <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                                  Student Posted
                                </span>
                              )}
                              {expired && (
                                <span className="ml-1.5 text-rose-600 dark:text-rose-400 font-semibold">
                                  · {opp.status === 'unavailable' ? 'Unavailable' : 'Expired'}
                                </span>
                              )}
                            </p>
                            <h3 className="font-display text-base sm:text-lg font-bold text-[#0F172A] dark:text-white mt-0.5 break-words leading-snug">
                              {opp.title}
                            </h3>
                          </div>
                        </div>

                        {deadlineLabel && (
                          <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400 shrink-0">
                            Deadline: {deadlineLabel}
                          </span>
                        )}
                      </div>

                      {(opp.rewardText || participationLabel || startLabel || endLabel) && (
                        <p className="text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-3 gap-y-1 break-words">
                          {opp.rewardText && (
                            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                              {opp.rewardText}
                            </span>
                          )}
                          {participationLabel && <span>Participation: {participationLabel}</span>}
                          {startLabel && endLabel && startLabel !== endLabel ? (
                            <span>
                              Dates: {startLabel} – {endLabel}
                            </span>
                          ) : startLabel ? (
                            <span>Starts: {startLabel}</span>
                          ) : null}
                        </p>
                      )}

                      {visibleDescription && (
                        <div className="space-y-1 min-w-0">
                          <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line break-words">
                            {visibleDescription}
                          </p>
                          {hasLongDesc && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedIds((prev) => ({ ...prev, [opp.id]: !prev[opp.id] }))
                              }
                              className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                            >
                              {isExpanded ? 'Show less' : 'Read more'}
                            </button>
                          )}
                        </div>
                      )}

                      {opp.eligibility && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 break-words">
                          Eligibility: {opp.eligibility}
                        </p>
                      )}

                      {opp.skills && opp.skills.length > 0 && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 break-words">
                          Skills: {opp.skills.slice(0, 6).join(', ')}
                        </p>
                      )}

                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 pt-2.5 border-t border-slate-900/[0.06] dark:border-white/[0.07]">
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() => void handleToggleSaved()}
                            className={`min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 border transition-colors cursor-pointer whitespace-nowrap ${
                              saved
                                ? 'border-indigo-500/60 text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-500/15'
                                : 'border-slate-900/10 dark:border-white/10 hover:bg-slate-50 dark:hover:bg-white/5'
                            }`}
                          >
                            <Bookmark className={`w-3.5 h-3.5 ${saved ? 'fill-current' : ''}`} />
                            <span>{saved ? 'Saved' : 'Save'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleMarkApplied()}
                            className={`min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 border transition-colors cursor-pointer whitespace-nowrap ${
                              saved?.status === 'applied' ||
                              saved?.status === 'interviewing' ||
                              saved?.status === 'accepted'
                                ? 'border-emerald-600 text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40'
                                : 'border-slate-900/10 dark:border-white/10 hover:bg-slate-50 dark:hover:bg-white/5'
                            }`}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>
                              {saved?.status === 'applied'
                                ? 'Applied'
                                : saved?.status === 'interviewing'
                                  ? 'Interviewing'
                                  : saved?.status === 'accepted'
                                    ? 'Accepted'
                                    : 'Mark applied'}
                            </span>
                          </button>

                          {saved && (
                            <select
                              value={saved.status}
                              onChange={async (e) => {
                                if (busyOppIdsRef.current.has(opp.id)) return;
                                busyOppIdsRef.current.add(opp.id);
                                setActionError(null);
                                try {
                                  await upsertSavedOpportunity(
                                    profile.uid,
                                    opp.id,
                                    e.target.value as SavedOpportunityRecord['status'],
                                    saved.notes,
                                  );
                                } catch (err) {
                                  setActionError(
                                    err instanceof Error ? err.message : 'Unable to update status.',
                                  );
                                } finally {
                                  busyOppIdsRef.current.delete(opp.id);
                                }
                              }}
                              aria-label="Application status"
                              className="min-h-[44px] sm:min-h-[36px] px-2.5 py-1 text-[16px] sm:text-xs rounded-xl border border-slate-900/10 dark:border-white/10 bg-[#F5F7FB] dark:bg-[#0B0F1A]"
                            >
                              <option value="saved">Saved</option>
                              <option value="applied">Applied</option>
                              <option value="interviewing">Interviewing</option>
                              <option value="accepted">Accepted</option>
                            </select>
                          )}
                        </div>

                        {isSafeUrl(opp.applyUrl) && (
                          <a
                            href={opp.applyUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="w-full sm:w-auto min-h-[44px] sm:min-h-[36px] px-4 py-1.5 rounded-xl bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] text-xs font-semibold flex items-center justify-center gap-1.5 hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
                          >
                            <span>{opp.source === 'unstop' ? 'Apply on Unstop' : 'Apply link'}</span>
                            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                          </a>
                        )}
                      </div>
                    </div>
                  </SwipeActionRow>
                </CollapsibleListItem>
              );
            })}
          </AnimatePresence>
        </div>
      )}

      {createOpen && (
        <div
          onClick={() => {
            if (!creating) setCreateOpen(false);
          }}
          className="fixed inset-0 z-50 h-[100dvh] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onSubmit={handleCreate}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[92dvh] flex flex-col overflow-hidden campus-card rounded-t-[28px] sm:rounded-3xl animate-sheet-up"
          >
            <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mt-3 shrink-0" />
            <div className="flex items-center justify-between px-5 sm:px-6 pt-3 pb-3 border-b border-slate-900/[0.06] dark:border-white/[0.07] shrink-0">
              <h3 className="font-display text-lg font-bold text-[#121417] dark:text-white">
                Share an Opportunity
              </h3>
              <button
                type="button"
                disabled={creating}
                onClick={() => setCreateOpen(false)}
                aria-label="Close"
                className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain-sheet px-5 sm:px-6 py-4 space-y-3.5 min-h-0">
              {formError && <p className="text-xs text-rose-600 break-words">{formError}</p>}
              <input
                required
                minLength={3}
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                placeholder="Title (e.g. Summer SWE Intern)"
                className="w-full min-h-[44px] px-3.5 py-2.5 text-[16px] sm:text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  required
                  minLength={2}
                  value={form.organization}
                  onChange={(e) => setForm((f) => ({ ...f, organization: e.target.value }))}
                  placeholder="Organization / Host"
                  className="min-h-[44px] px-3.5 py-2.5 text-[16px] sm:text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
                />
                <select
                  value={form.category}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, category: e.target.value as OpportunityCategory }))
                  }
                  className="min-h-[44px] px-3.5 py-2.5 text-[16px] sm:text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
                >
                  {OPPORTUNITY_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <textarea
                required
                minLength={10}
                rows={3}
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="Description, role details, or prizes..."
                className="w-full px-3.5 py-2.5 text-[16px] sm:text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  required
                  type="date"
                  value={form.deadline}
                  onChange={(e) => setForm((f) => ({ ...f, deadline: e.target.value }))}
                  className="min-h-[44px] px-3.5 py-2.5 text-[16px] sm:text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
                />
                <input
                  required
                  value={form.location}
                  onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
                  placeholder="Location (e.g. Boston, MA or Remote)"
                  className="min-h-[44px] px-3.5 py-2.5 text-[16px] sm:text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  value={form.eligibility}
                  onChange={(e) => setForm((f) => ({ ...f, eligibility: e.target.value }))}
                  placeholder="Eligibility (optional)"
                  className="min-h-[44px] px-3.5 py-2.5 text-[16px] sm:text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
                />
                <input
                  type="url"
                  value={form.applyUrl}
                  onChange={(e) => setForm((f) => ({ ...f, applyUrl: e.target.value }))}
                  placeholder="Application URL (https://...)"
                  className="min-h-[44px] px-3.5 py-2.5 text-[16px] sm:text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
                />
              </div>
              <label className="min-h-[44px] flex items-center gap-2.5 text-xs font-medium cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={form.isRemote}
                  onChange={(e) => setForm((f) => ({ ...f, isRemote: e.target.checked }))}
                  className="w-5 h-5 sm:w-4 sm:h-4 accent-[#2553FF]"
                />
                <span>Remote-friendly</span>
              </label>
            </div>
            <div className="flex justify-end gap-2 px-5 sm:px-6 pt-3 pb-sheet-safe sm:pb-4 border-t border-slate-900/[0.06] dark:border-white/[0.07] shrink-0">
              <button
                type="button"
                disabled={creating}
                onClick={() => setCreateOpen(false)}
                className="min-h-[44px] px-4 py-2 text-xs font-medium rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="min-h-[44px] campus-btn-primary px-5 py-2 text-xs font-semibold rounded-xl disabled:opacity-50 cursor-pointer"
              >
                {creating ? 'Publishing...' : 'Publish'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
