import React, { useEffect, useState } from 'react';
import {
  Bookmark,
  Briefcase,
  CheckCircle2,
  ExternalLink,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { isSafeUrl, OPPORTUNITY_CATEGORIES } from '../lib/constants';
import {
  createOpportunity,
  removeSavedOpportunity,
  subscribeOpportunities,
  subscribeSavedOpportunities,
  upsertSavedOpportunity,
} from '../services/firestoreService';
import type { Opportunity, OpportunityCategory, SavedOpportunityRecord } from '../types/campusly';

export function OpportunitiesView() {
  const { profile } = useAuth();
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [savedMap, setSavedMap] = useState<Record<string, SavedOpportunityRecord>>({});
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [trackerTab, setTrackerTab] = useState<'browse' | 'tracker'>('browse');
  const [createOpen, setCreateOpen] = useState(false);

  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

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

  if (!profile) return null;

  const filtered = opportunities.filter((o) => {
    if (trackerTab === 'tracker' && !savedMap[o.id]) return false;
    if (categoryFilter !== 'all' && o.category !== categoryFilter) return false;
    const q = search.toLowerCase();
    return (
      !q ||
      o.title.toLowerCase().includes(q) ||
      o.organization.toLowerCase().includes(q) ||
      o.description.toLowerCase().includes(q) ||
      o.location.toLowerCase().includes(q)
    );
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.applyUrl.trim() && !isSafeUrl(form.applyUrl.trim())) {
      setFormError('Please enter a valid https:// application URL.');
      return;
    }
    setCreating(true);
    setFormError(null);
    try {
      await createOpportunity({ creator: profile, ...form });
      setCreateOpen(false);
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
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#121417] dark:text-white tracking-tight">
            Opportunities
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Internships, hackathons, scholarships, workshops, and student programs.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="campus-btn-primary min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" />
          <span>Share opportunity</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center p-1 bg-[#EAE7DF] dark:bg-[#121722] rounded-2xl">
          <button
            type="button"
            onClick={() => setTrackerTab('browse')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all ${
              trackerTab === 'browse'
                ? 'bg-white dark:bg-[#1E2636] text-[#121417] dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            All Listings
          </button>
          <button
            type="button"
            onClick={() => setTrackerTab('tracker')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold tabular-nums transition-all ${
              trackerTab === 'tracker'
                ? 'bg-white dark:bg-[#1E2636] text-[#121417] dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            My Tracker ({Object.keys(savedMap).length})
          </button>
        </div>

        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search role, org, or location..."
            className="w-full min-h-[40px] pl-10 pr-3 py-1.5 text-xs rounded-2xl border border-[#E5E3DC] dark:border-[#1E2433] bg-white dark:bg-[#121722] focus:border-[#2553FF] outline-none transition-colors"
          />
        </div>
      </div>

      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setCategoryFilter('all')}
          className={`min-h-[34px] px-3.5 py-1 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
            categoryFilter === 'all'
              ? 'bg-[#121417] dark:bg-white text-white dark:text-[#121417]'
              : 'bg-white dark:bg-[#121722] text-slate-600 dark:text-slate-400 border border-[#E5E3DC] dark:border-[#1E2433] hover:border-slate-300 dark:hover:border-slate-700'
          }`}
        >
          All
        </button>
        {OPPORTUNITY_CATEGORIES.map((c) => (
          <button
            key={c.value}
            type="button"
            onClick={() => setCategoryFilter(c.value)}
            className={`min-h-[34px] px-3.5 py-1 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              categoryFilter === c.value
                ? 'bg-[#121417] dark:bg-white text-white dark:text-[#121417]'
                : 'bg-white dark:bg-[#121722] text-slate-600 dark:text-slate-400 border border-[#E5E3DC] dark:border-[#1E2433] hover:border-slate-300 dark:hover:border-slate-700'
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      {actionError && <p className="text-xs text-rose-600">{actionError}</p>}

      {filtered.length === 0 ? (
        <div className="campus-card rounded-3xl p-10 text-center space-y-2">
          <Briefcase className="w-6 h-6 text-slate-400 mx-auto" />
          <p className="text-sm font-semibold text-[#121417] dark:text-white">
            {trackerTab === 'tracker' ? 'No saved or applied opportunities yet' : 'No listings found'}
          </p>
          <p className="text-xs text-slate-500">
            Share a real student internship, hackathon, or scholarship with your campus.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((opp) => {
            const saved = savedMap[opp.id];
            return (
              <div
                key={opp.id}
                className="campus-card rounded-3xl p-5 sm:p-6 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      <span className="capitalize font-semibold text-[#2553FF] dark:text-[#6E92FF]">
                        {opp.category.replace('_', ' ')}
                      </span>{' '}
                      · {opp.organization} · {opp.location}
                      {opp.isRemote ? ' (Remote)' : ''} ·{' '}
                      <span
                        className={
                          opp.isSampleListing
                            ? 'text-amber-700 dark:text-amber-400 font-medium'
                            : 'text-emerald-700 dark:text-emerald-400 font-medium'
                        }
                      >
                        {opp.isSampleListing ? 'Sample Listing' : 'Student Posted'}
                      </span>
                    </p>
                    <h3 className="font-display text-lg font-bold text-[#121417] dark:text-white mt-0.5">
                      {opp.title}
                    </h3>
                  </div>

                  <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                    Deadline: {opp.deadline}
                  </span>
                </div>

                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  {opp.description}
                </p>

                {opp.eligibility && (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Eligibility: {opp.eligibility}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-[#ECEAE3] dark:border-[#1E2433]">
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={async () => {
                        setActionError(null);
                        try {
                          if (saved) {
                            await removeSavedOpportunity(profile.uid, opp.id);
                          } else {
                            await upsertSavedOpportunity(profile.uid, opp.id, 'saved');
                          }
                        } catch (err) {
                          setActionError(
                            err instanceof Error ? err.message : 'Unable to update saved status.',
                          );
                        }
                      }}
                      className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 border transition-colors ${
                        saved
                          ? 'border-[#2553FF] text-[#2553FF] dark:text-[#6E92FF] bg-[#EEF2FF] dark:bg-[#1A2542]'
                          : 'border-[#E5E3DC] dark:border-[#242C3D] hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <Bookmark className={`w-3.5 h-3.5 ${saved ? 'fill-current' : ''}`} />
                      <span>{saved ? 'Saved' : 'Save'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        setActionError(null);
                        try {
                          await upsertSavedOpportunity(profile.uid, opp.id, 'applied');
                        } catch (err) {
                          setActionError(
                            err instanceof Error ? err.message : 'Unable to mark as applied.',
                          );
                        }
                      }}
                      className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 border transition-colors ${
                        saved?.status === 'applied' ||
                        saved?.status === 'interviewing' ||
                        saved?.status === 'accepted'
                          ? 'border-emerald-600 text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40'
                          : 'border-[#E5E3DC] dark:border-[#242C3D] hover:bg-slate-50 dark:hover:bg-slate-800/60'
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
                          }
                        }}
                        aria-label="Application status"
                        className="min-h-[36px] px-2.5 py-1 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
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
                      className="min-h-[36px] px-4 py-1.5 rounded-xl bg-[#121417] dark:bg-white text-white dark:text-[#121417] text-xs font-semibold flex items-center gap-1.5 hover:opacity-90 transition-opacity"
                    >
                      <span>Apply link</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {createOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleCreate}
            className="w-full max-w-lg campus-card rounded-3xl p-6 space-y-4 my-8"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[#121417] dark:text-white">
                Share an Opportunity
              </h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {formError && <p className="text-xs text-rose-600">{formError}</p>}
            <input
              required
              minLength={3}
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="Title (e.g. Summer SWE Intern)"
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                required
                minLength={2}
                value={form.organization}
                onChange={(e) => setForm((f) => ({ ...f, organization: e.target.value }))}
                placeholder="Organization / Host"
                className="px-3.5 py-2.5 text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
              />
              <select
                value={form.category}
                onChange={(e) =>
                  setForm((f) => ({ ...f, category: e.target.value as OpportunityCategory }))
                }
                className="px-3.5 py-2.5 text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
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
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                required
                type="date"
                value={form.deadline}
                onChange={(e) => setForm((f) => ({ ...f, deadline: e.target.value }))}
                className="px-3.5 py-2.5 text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
              />
              <input
                required
                value={form.location}
                onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
                placeholder="Location (e.g. Boston, MA or Remote)"
                className="px-3.5 py-2.5 text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                value={form.eligibility}
                onChange={(e) => setForm((f) => ({ ...f, eligibility: e.target.value }))}
                placeholder="Eligibility (optional)"
                className="px-3.5 py-2.5 text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
              />
              <input
                type="url"
                value={form.applyUrl}
                onChange={(e) => setForm((f) => ({ ...f, applyUrl: e.target.value }))}
                placeholder="Application URL (https://...)"
                className="px-3.5 py-2.5 text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
              />
            </div>
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={form.isRemote}
                onChange={(e) => setForm((f) => ({ ...f, isRemote: e.target.checked }))}
              />
              <span>Remote-friendly</span>
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-4 py-2 text-xs font-medium rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] hover:bg-slate-50 dark:hover:bg-slate-800/60"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="campus-btn-primary px-4 py-2 text-xs font-semibold rounded-xl disabled:opacity-50"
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
