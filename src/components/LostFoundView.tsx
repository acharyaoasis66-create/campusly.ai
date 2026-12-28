import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Calendar,
  CheckCircle2,
  Filter,
  Image as ImageIcon,
  MapPin,
  MessageSquare,
  PackageSearch,
  Plus,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { formatRelativeTime } from '../lib/constants';
import { hapticTap } from '../lib/haptics';
import {
  fetchLostFoundById,
  fetchLostFoundListings,
  getCategoryLabel,
  LOST_FOUND_CATEGORIES,
} from '../services/lostFoundService';
import type { LostFoundCategory, LostFoundListing } from '../types/campusly';
import { Avatar } from './Avatar';
import { CollapsibleListItem } from './CollapsibleListItem';
import { LostFoundDetailModal, LostFoundFormModal } from './LostFoundModal';

interface LostFoundViewProps {
  initialListingId?: string | null;
  onClearInitialListing?: () => void;
  onOpenProfile: (uid: string) => void;
  onOpenChat: (conversationId: string) => void;
}

type LostFoundTab = 'all' | 'lost' | 'found' | 'mine';

export function LostFoundView({
  initialListingId,
  onClearInitialListing,
  onOpenProfile,
  onOpenChat,
}: LostFoundViewProps) {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const uid = profile?.uid || '';
  const userCollege = (profile?.college || '').trim();

  const [listings, setListings] = useState<LostFoundListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [migrationRequired, setMigrationRequired] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Filters & tabs
  const [activeTab, setActiveTab] = useState<LostFoundTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [myCollegeOnly, setMyCollegeOnly] = useState(false);
  const [selectedCollege, setSelectedCollege] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'all' | LostFoundCategory>('all');
  const [dateRange, setDateRange] = useState<'any' | '7d' | '30d'>('any');
  const [locationFilter, setLocationFilter] = useState('');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');
  const [includeResolved, setIncludeResolved] = useState(false);

  // Modals
  const [formOpen, setFormOpen] = useState(false);
  const [editingListing, setEditingListing] = useState<LostFoundListing | null>(null);
  const [selectedListing, setSelectedListing] = useState<LostFoundListing | null>(null);

  const loadListings = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetchLostFoundListings();
      setListings(res.listings);
      setMigrationRequired(res.migrationRequired);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load Lost & Found.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadListings();
  }, [loadListings]);

  // Open deep-linked listing from notification or URL param
  useEffect(() => {
    if (!initialListingId) return;
    const match = listings.find((l) => l.id === initialListingId);
    if (match) {
      setSelectedListing(match);
      onClearInitialListing?.();
      return;
    }
    let active = true;
    fetchLostFoundById(initialListingId)
      .then((item) => {
        if (!active) return;
        if (item) {
          setSelectedListing(item);
        }
        onClearInitialListing?.();
      })
      .catch(() => {
        if (!active) return;
        onClearInitialListing?.();
      });
    return () => {
      active = false;
    };
  }, [initialListingId, listings, onClearInitialListing]);

  const distinctColleges = useMemo(() => {
    const map = new Map<string, string>();
    if (userCollege) map.set(userCollege.toLowerCase(), userCollege);
    for (const item of listings) {
      const clean = item.collegeName.trim();
      if (clean && !map.has(clean.toLowerCase())) {
        map.set(clean.toLowerCase(), clean);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [listings, userCollege]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (myCollegeOnly) count += 1;
    if (selectedCollege) count += 1;
    if (selectedCategory !== 'all') count += 1;
    if (dateRange !== 'any') count += 1;
    if (locationFilter.trim()) count += 1;
    if (includeResolved) count += 1;
    return count;
  }, [
    dateRange,
    includeResolved,
    locationFilter,
    myCollegeOnly,
    selectedCategory,
    selectedCollege,
  ]);

  const filteredListings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const locQ = locationFilter.trim().toLowerCase();
    const nowMs = Date.now();
    const rangeMs =
      dateRange === '7d' ? 7 * 86400000 : dateRange === '30d' ? 30 * 86400000 : null;

    const list = listings.filter((item) => {
      if (activeTab === 'lost' && item.listingType !== 'lost') return false;
      if (activeTab === 'found' && item.listingType !== 'found') return false;
      if (activeTab === 'mine' && item.userId !== uid) return false;

      if (activeTab !== 'mine' && !includeResolved && item.status !== 'active') {
        return false;
      }

      if (myCollegeOnly && userCollege) {
        if (item.collegeName.trim().toLowerCase() !== userCollege.toLowerCase()) return false;
      } else if (selectedCollege) {
        if (item.collegeName.trim().toLowerCase() !== selectedCollege.toLowerCase()) return false;
      }

      if (selectedCategory !== 'all' && item.category !== selectedCategory) return false;

      if (rangeMs !== null) {
        const refTime = new Date(item.eventDate || String(item.createdAt || '')).getTime();
        if (Number.isFinite(refTime) && nowMs - refTime > rangeMs) return false;
      }

      if (locQ && !item.location.toLowerCase().includes(locQ)) return false;

      if (q) {
        const haystack = [
          item.itemName,
          item.description,
          item.location,
          item.collegeName,
          item.additionalDetails,
          getCategoryLabel(item.category),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });

    list.sort((a, b) => {
      const aMs = new Date(String(a.createdAt || 0)).getTime() || 0;
      const bMs = new Date(String(b.createdAt || 0)).getTime() || 0;
      return sortOrder === 'newest' ? bMs - aMs : aMs - bMs;
    });

    return list;
  }, [
    activeTab,
    dateRange,
    includeResolved,
    listings,
    locationFilter,
    myCollegeOnly,
    searchQuery,
    selectedCategory,
    selectedCollege,
    sortOrder,
    uid,
    userCollege,
  ]);

  const clearAllFilters = () => {
    setMyCollegeOnly(false);
    setSelectedCollege('');
    setSelectedCategory('all');
    setDateRange('any');
    setLocationFilter('');
    setIncludeResolved(false);
    setSearchQuery('');
  };

  const handleSavedListing = (saved: LostFoundListing, isEdit: boolean) => {
    setListings((prev) => {
      if (isEdit) {
        return prev.map((item) => (item.id === saved.id ? saved : item));
      }
      return [saved, ...prev];
    });
    if (selectedListing?.id === saved.id) {
      setSelectedListing(saved);
    }
    showToast({
      title: isEdit ? 'Listing updated' : 'Listing published to Lost & Found',
      tone: 'success',
    });
  };

  return (
    <div className="space-y-4 pb-8 min-w-0">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 pt-1">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-xs font-semibold text-indigo-600 dark:text-indigo-400">
            <PackageSearch className="w-4 h-4 shrink-0" />
            <span>Campus Lost &amp; Found</span>
          </div>
          <h1 className="font-display text-2xl sm:text-[30px] font-extrabold tracking-[-0.03em] text-[#0F172A] dark:text-white leading-tight">
            Lost &amp; Found Board
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Reconnect lost items with students across your college or nearby campuses.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            hapticTap('medium');
            setEditingListing(null);
            setFormOpen(true);
          }}
          className="w-full sm:w-auto min-h-[44px] px-4 rounded-2xl campus-btn-primary text-xs font-bold inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Report Lost / Found</span>
        </button>
      </div>

      {/* Tabs + Quick My College Scope */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex overflow-x-auto no-scrollbar sm:inline-flex items-center gap-1 p-1 bg-white/80 dark:bg-[#101522] rounded-2xl border border-slate-900/[0.06] dark:border-white/[0.08]" data-no-flip-swipe>
          {(
            [
              { id: 'all', label: 'All Items', shortLabel: 'All' },
              { id: 'lost', label: 'Lost', shortLabel: 'Lost' },
              { id: 'found', label: 'Found', shortLabel: 'Found' },
              { id: 'mine', label: 'My Listings', shortLabel: 'Mine' },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  hapticTap('light');
                  setActiveTab(tab.id);
                }}
                className={`flex-1 sm:flex-initial min-h-[44px] sm:min-h-[42px] px-3 sm:px-3.5 py-1.5 rounded-xl text-xs font-bold shrink-0 whitespace-nowrap transition-all cursor-pointer ${
                  active
                    ? 'bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                <span className="sm:hidden">{tab.shortLabel}</span>
                <span className="hidden sm:inline">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {userCollege && (
          <button
            type="button"
            onClick={() => {
              hapticTap('light');
              setMyCollegeOnly((v) => !v);
              setSelectedCollege('');
            }}
            className={`w-full sm:w-auto min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors cursor-pointer ${
              myCollegeOnly
                ? 'border-indigo-500 bg-indigo-500/12 text-indigo-700 dark:text-indigo-300'
                : 'border-slate-900/10 dark:border-white/10 bg-white dark:bg-[#161D2F] text-slate-700 dark:text-slate-200'
            }`}
          >
            <Building2 className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate max-w-[240px] sm:max-w-[190px]">
              {myCollegeOnly ? `My Campus: ${userCollege}` : 'All Colleges'}
            </span>
          </button>
        )}
      </div>

      {/* Search + Expandable Filter Drawer Trigger */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search items, locations, colleges..."
            className="w-full min-h-[44px] pl-10 pr-3 rounded-2xl campus-glass text-[16px] sm:text-sm text-[#0F172A] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/35"
          />
        </div>

        <button
          type="button"
          onClick={() => setFiltersOpen((o) => !o)}
          className={`min-h-[44px] px-3.5 rounded-2xl border text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer ${
            filtersOpen || activeFilterCount > 0
              ? 'border-indigo-500 bg-indigo-500/12 text-indigo-700 dark:text-indigo-300'
              : 'campus-glass text-slate-700 dark:text-slate-200'
          }`}
        >
          <Filter className="w-4 h-4" />
          <span>Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
        </button>
      </div>

      {/* Expandable Filter Panel */}
      {filtersOpen && (
        <div className="campus-card rounded-[24px] p-4 space-y-3.5 animate-campus-fade">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="block space-y-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                College
              </span>
              <select
                value={myCollegeOnly ? userCollege : selectedCollege}
                onChange={(e) => {
                  setMyCollegeOnly(false);
                  setSelectedCollege(e.target.value);
                }}
                className="w-full min-h-[44px] sm:min-h-[42px] rounded-xl border border-slate-900/10 dark:border-white/10 bg-[#F6F8FC] dark:bg-[#161D2F] px-3 text-[16px] sm:text-xs font-semibold text-[#0F172A] dark:text-white"
              >
                <option value="">All Colleges</option>
                {distinctColleges.map((col) => (
                  <option key={col} value={col}>
                    {col}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Category
              </span>
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value as 'all' | LostFoundCategory)}
                className="w-full min-h-[44px] sm:min-h-[42px] rounded-xl border border-slate-900/10 dark:border-white/10 bg-[#F6F8FC] dark:bg-[#161D2F] px-3 text-[16px] sm:text-xs font-semibold text-[#0F172A] dark:text-white"
              >
                <option value="all">All Categories</option>
                {LOST_FOUND_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Date Window
              </span>
              <select
                value={dateRange}
                onChange={(e) => setDateRange(e.target.value as 'any' | '7d' | '30d')}
                className="w-full min-h-[44px] sm:min-h-[42px] rounded-xl border border-slate-900/10 dark:border-white/10 bg-[#F6F8FC] dark:bg-[#161D2F] px-3 text-[16px] sm:text-xs font-semibold text-[#0F172A] dark:text-white"
              >
                <option value="any">Any Date</option>
                <option value="7d">Last 7 Days</option>
                <option value="30d">Last 30 Days</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Sort Order
              </span>
              <select
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value as 'newest' | 'oldest')}
                className="w-full min-h-[44px] sm:min-h-[42px] rounded-xl border border-slate-900/10 dark:border-white/10 bg-[#F6F8FC] dark:bg-[#161D2F] px-3 text-[16px] sm:text-xs font-semibold text-[#0F172A] dark:text-white"
              >
                <option value="newest">Newest First</option>
                <option value="oldest">Oldest First</option>
              </select>
            </label>
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5 sm:gap-3 pt-1">
            <input
              type="text"
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
              placeholder="Filter by spot (e.g. Library, Hostel, Gate)"
              className="w-full sm:w-auto sm:flex-1 min-w-0 min-h-[44px] rounded-xl border border-slate-900/10 dark:border-white/10 bg-[#F6F8FC] dark:bg-[#161D2F] px-3 text-[16px] sm:text-xs text-[#0F172A] dark:text-white placeholder:text-slate-400"
            />

            <div className="flex items-center justify-between sm:justify-end gap-3">
              <label className="min-h-[44px] inline-flex items-center gap-2.5 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeResolved}
                  onChange={(e) => setIncludeResolved(e.target.checked)}
                  className="w-5 h-5 sm:w-4 sm:h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>Show my resolved</span>
              </label>

              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="min-h-[44px] px-3 text-xs font-bold text-[#FF5C35] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Database Migration Notice (only if table hasn't been created yet) */}
      {migrationRequired && (
        <div className="campus-card rounded-[24px] p-4 sm:p-5 border border-amber-500/35 bg-amber-50/75 dark:bg-amber-500/10 text-xs space-y-1.5">
          <p className="font-bold text-amber-900 dark:text-amber-200">
            Lost &amp; Found database tables need one-time SQL setup
          </p>
          <p className="text-amber-800 dark:text-amber-300 leading-relaxed">
            Run <code className="font-mono font-semibold">supabase/migrations/20261217_arena_and_lost_found.sql</code> in your Supabase SQL Editor to enable Lost &amp; Found listings, photos, and Storage cleanup triggers.
          </p>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-2xl p-4 bg-rose-500/10 border border-rose-500/25 text-xs font-semibold text-rose-600 dark:text-rose-400">
          {errorMsg}
        </div>
      )}

      {/* Listings Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="campus-card rounded-[24px] p-4 space-y-3">
              <div className="h-40 rounded-2xl campus-skeleton" />
              <div className="h-4 w-2/3 rounded campus-skeleton" />
              <div className="h-3 w-full rounded campus-skeleton" />
              <div className="h-3 w-1/2 rounded campus-skeleton" />
            </div>
          ))}
        </div>
      ) : filteredListings.length === 0 ? (
        <div className="campus-card rounded-[26px] p-8 sm:p-10 text-center space-y-3">
          <PackageSearch className="w-8 h-8 mx-auto text-indigo-500/80" />
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-[#0F172A] dark:text-white">
              {activeTab === 'mine'
                ? 'You haven’t posted any Lost & Found items yet'
                : 'No matching listings found'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto leading-relaxed">
              {activeFilterCount > 0 || searchQuery.trim()
                ? 'Try clearing a filter or searching across all campuses.'
                : 'Report a misplaced item or help return something you found on campus.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {(activeFilterCount > 0 || searchQuery.trim()) && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="min-h-[44px] sm:min-h-[42px] px-4 rounded-xl border border-slate-900/12 dark:border-white/12 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Clear Filters
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setEditingListing(null);
                setFormOpen(true);
              }}
              className="min-h-[44px] sm:min-h-[42px] px-4 rounded-xl campus-btn-primary text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Report Item</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <AnimatePresence initial={false}>
            {filteredListings.map((item) => {
              const cover = item.media?.[0]?.imageUrl || '';
              const isFound = item.listingType === 'found';
              const isOwner = item.userId === uid;
              const resolvedLabel =
                item.status === 'resolved'
                  ? isFound
                    ? 'Returned'
                    : 'Found'
                  : item.status === 'closed'
                    ? 'Closed'
                    : null;

              return (
                <CollapsibleListItem key={item.id}>
                  <article className="campus-card campus-card-interactive rounded-[24px] overflow-hidden flex flex-col min-w-0 h-full">
                {/* Clickable Card Body */}
                <button
                  type="button"
                  onClick={() => setSelectedListing(item)}
                  className="text-left flex-1 flex flex-col min-w-0 cursor-pointer"
                >
                  {cover ? (
                    <div className="relative h-44 w-full bg-slate-100 dark:bg-slate-900 overflow-hidden">
                      <img
                        src={cover}
                        alt={item.itemName}
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                      {item.media.length > 1 && (
                        <span className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded-lg bg-black/65 text-white text-[11px] font-bold inline-flex items-center gap-1 tabular-nums">
                          <ImageIcon className="w-3 h-3" />
                          <span>{item.media.length}</span>
                        </span>
                      )}
                    </div>
                  ) : null}

                  <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between space-y-3 min-w-0 w-full">
                    <div className="space-y-2 min-w-0">
                      <div className="flex items-center justify-between gap-2 text-[11px] font-extrabold uppercase tracking-wider">
                        <span
                          className={
                            isFound
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-[#E04322] dark:text-[#FF7D5D]'
                          }
                        >
                          {isFound ? 'FOUND' : 'LOST'} · {getCategoryLabel(item.category)}
                        </span>
                        {resolvedLabel ? (
                          <span className="text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{resolvedLabel}</span>
                          </span>
                        ) : (
                          <span className="font-mono font-normal normal-case text-slate-400">
                            {formatRelativeTime(item.createdAt)}
                          </span>
                        )}
                      </div>

                      <h3 className="font-display text-base sm:text-lg font-extrabold text-[#0F172A] dark:text-white leading-snug line-clamp-1">
                        {item.itemName}
                      </h3>

                      <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
                        {item.description}
                      </p>
                    </div>

                    <div className="space-y-1.5 text-[11.5px] text-slate-500 dark:text-slate-400 pt-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {item.collegeVerified ? (
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        ) : (
                          <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        )}
                        <span className="truncate font-semibold text-slate-700 dark:text-slate-200">
                          {item.collegeName}
                        </span>
                        <span className="text-[10.5px] text-slate-400 shrink-0">
                          {item.collegeVerified ? '· Verified' : '· Self-reported'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        {item.location && (
                          <span className="inline-flex items-center gap-1 min-w-0 truncate max-w-full">
                            <MapPin className="w-3 h-3 text-indigo-500 shrink-0" />
                            <span className="truncate">{item.location}</span>
                          </span>
                        )}
                        {item.eventDate && (
                          <span className="inline-flex items-center gap-1 tabular-nums shrink-0">
                            <Calendar className="w-3 h-3 text-slate-400" />
                            <span>{item.eventDate}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </button>

                {/* Card Footer Bar */}
                <div className="px-3.5 sm:px-5 py-2.5 sm:py-3 border-t border-slate-900/[0.06] dark:border-white/[0.07] bg-[#F8FAFD] dark:bg-[#131928] flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenProfile(item.userId)}
                    className="min-h-[44px] sm:min-h-[40px] flex items-center gap-2 min-w-0 text-left cursor-pointer"
                  >
                    <Avatar src={item.ownerAvatarUrl} name={item.ownerDisplayName} size="xs" />
                    <span className="text-xs font-semibold text-[#0F172A] dark:text-slate-200 truncate">
                      {item.ownerDisplayName}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedListing(item)}
                    className="min-h-[44px] sm:min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#1C2438] border border-slate-900/10 dark:border-white/10 text-xs font-bold text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-1.5 shrink-0 hover:border-indigo-500/40 cursor-pointer"
                  >
                    {!isOwner && item.status === 'active' ? (
                      <>
                        <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                        <span>{isFound ? 'Contact Finder' : 'Contact Owner'}</span>
                      </>
                    ) : (
                      <span>{isOwner ? 'Manage' : 'Details'}</span>
                    )}
                  </button>
                </div>
                  </article>
                </CollapsibleListItem>
              );
            })}
          </AnimatePresence>
        </div>
      )}

      {/* Create / Edit Modal */}
      <LostFoundFormModal
        open={formOpen}
        editingListing={editingListing}
        onClose={() => {
          setFormOpen(false);
          setEditingListing(null);
        }}
        onSaved={handleSavedListing}
      />

      {/* Detail & Contact Modal */}
      <LostFoundDetailModal
        listing={selectedListing}
        onClose={() => setSelectedListing(null)}
        onOpenProfile={onOpenProfile}
        onOpenChat={onOpenChat}
        onEdit={(item) => {
          setEditingListing(item);
          setFormOpen(true);
        }}
        onUpdated={(updated) => handleSavedListing(updated, true)}
        onDeleted={(deletedId) => {
          setListings((prev) => prev.filter((item) => item.id !== deletedId));
          setSelectedListing(null);
          showToast({ title: 'Listing deleted' });
        }}
      />
    </div>
  );
}
