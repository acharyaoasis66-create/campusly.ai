import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BadgeCheck,
  Check,
  Copy,
  Download,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { fetchAdminAccounts } from '../services/campuslyService';
import type { AdminAccountRecord, TimestampValue } from '../types/campusly';
import { Avatar } from './Avatar';

interface AdminAccountsPanelProps {
  onOpenProfile?: (uid: string) => void;
  compactHeader?: boolean;
}

const ADMIN_MIGRATION_SQL = `-- Run in Supabase SQL Editor (supabase/migrations/20261219_admin_accounts_directory.sql)
update public.profiles p
set is_admin = true
from auth.users u
where p.id = u.id
  and lower(u.email) = 'gamingboss848@gmail.com'
  and p.is_admin = false;

drop function if exists public.admin_list_accounts(text, integer, integer);

create or replace function public.admin_list_accounts(
  p_search text default '',
  p_limit integer default 250,
  p_offset integer default 0
)
returns table (
  user_id uuid,
  email text,
  username text,
  display_name text,
  avatar_url text,
  college text,
  college_verified boolean,
  department text,
  academic_year text,
  is_admin boolean,
  is_private boolean,
  onboarding_completed boolean,
  email_confirmed boolean,
  auth_provider text,
  created_at timestamptz,
  last_sign_in_at timestamptz,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_is_admin boolean := false;
  v_search text := lower(trim(coalesce(p_search, '')));
  v_limit integer := least(greatest(coalesce(p_limit, 250), 1), 500);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  if v_uid is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  select exists (
    select 1 from public.profiles p where p.id = v_uid and p.is_admin = true
  ) into v_is_admin;

  if not v_is_admin then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;

  return query
  with filtered as (
    select
      u.id as user_id,
      coalesce(nullif(trim(u.email), ''), nullif(trim(ups.email), ''), '') as email,
      coalesce(p.username, '') as username,
      coalesce(
        nullif(trim(p.display_name), ''),
        nullif(trim(u.raw_user_meta_data->>'display_name'), ''),
        nullif(trim(split_part(coalesce(u.email, ''), '@', 1)), ''),
        'Pending Student'
      ) as display_name,
      coalesce(p.avatar_url, '') as avatar_url,
      coalesce(p.college, '') as college,
      coalesce(p.college_verified, false) as college_verified,
      coalesce(p.department, '') as department,
      coalesce(p.academic_year, '') as academic_year,
      coalesce(p.is_admin, false) as is_admin,
      coalesce(p.is_private, false) as is_private,
      coalesce(p.onboarding_completed, false) as onboarding_completed,
      (u.email_confirmed_at is not null) as email_confirmed,
      coalesce(u.raw_app_meta_data->>'provider', 'email') as auth_provider,
      coalesce(u.created_at, p.created_at) as created_at,
      u.last_sign_in_at
    from auth.users u
    left join public.profiles p on p.id = u.id
    left join public.user_private_settings ups on ups.user_id = u.id
    where u.deleted_at is null
      and (
        v_search = ''
        or strpos(lower(coalesce(u.email, '')), v_search) > 0
        or strpos(lower(coalesce(ups.email, '')), v_search) > 0
        or strpos(lower(coalesce(p.username, '')), v_search) > 0
        or strpos(lower(coalesce(p.display_name, '')), v_search) > 0
        or strpos(lower(coalesce(p.college, '')), v_search) > 0
        or strpos(lower(coalesce(p.department, '')), v_search) > 0
      )
  )
  select
    f.user_id, f.email, f.username, f.display_name, f.avatar_url, f.college,
    f.college_verified, f.department, f.academic_year, f.is_admin, f.is_private,
    f.onboarding_completed, f.email_confirmed, f.auth_provider, f.created_at,
    f.last_sign_in_at, count(*) over () as total_count
  from filtered f
  order by f.created_at desc nulls last
  limit v_limit offset v_offset;
end;
$$;

revoke all on function public.admin_list_accounts(text, integer, integer) from public;
revoke all on function public.admin_list_accounts(text, integer, integer) from anon;
grant execute on function public.admin_list_accounts(text, integer, integer) to authenticated;
notify pgrst, 'reload schema';`;

function formatShortDate(ts: TimestampValue): string {
  if (!ts) return '—';
  const date = ts instanceof Date ? ts : new Date(ts);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function AdminAccountsPanel({
  onOpenProfile,
  compactHeader = false,
}: AdminAccountsPanelProps) {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const isAdmin = Boolean(profile?.isAdmin);

  const [accounts, setAccounts] = useState<AdminAccountRecord[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [migrationMissing, setMigrationMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);
  const copiedIdTimerRef = useRef<number | null>(null);
  const copiedSqlTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copiedIdTimerRef.current) window.clearTimeout(copiedIdTimerRef.current);
      if (copiedSqlTimerRef.current) window.clearTimeout(copiedSqlTimerRef.current);
    };
  }, []);

  const loadAccounts = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminAccounts({ limit: 500, offset: 0 });
      setAccounts(res.accounts);
      setTotalCount(res.totalCount);
      setMigrationMissing(res.migrationMissing);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Campusly accounts.');
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin) return;
    void loadAccounts();
  }, [isAdmin, loadAccounts]);

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return accounts;
    return accounts.filter(
      (acc) =>
        acc.displayName.toLowerCase().includes(q) ||
        acc.username.toLowerCase().includes(q) ||
        acc.email.toLowerCase().includes(q) ||
        acc.college.toLowerCase().includes(q) ||
        acc.department.toLowerCase().includes(q),
    );
  }, [accounts, search]);

  const confirmedCount = useMemo(
    () => accounts.filter((acc) => acc.emailConfirmed).length,
    [accounts],
  );

  const onboardedCount = useMemo(
    () => accounts.filter((acc) => acc.onboardingCompleted).length,
    [accounts],
  );

  if (!isAdmin) return null;

  const handleCopyEmail = async (userId: string, email: string) => {
    if (!email) return;
    try {
      await navigator.clipboard.writeText(email);
      setCopiedId(userId);
      showToast({ id: `copy-email-${userId}`, title: `Copied ${email}`, tone: 'success' });
      if (copiedIdTimerRef.current) window.clearTimeout(copiedIdTimerRef.current);
      copiedIdTimerRef.current = window.setTimeout(() => {
        setCopiedId((cur) => (cur === userId ? null : cur));
      }, 1600);
    } catch {
      showToast({ title: 'Unable to copy email', tone: 'error' });
    }
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(ADMIN_MIGRATION_SQL);
      setCopiedSql(true);
      showToast({ id: 'copy-admin-sql', title: 'SQL migration copied', tone: 'success' });
      if (copiedSqlTimerRef.current) window.clearTimeout(copiedSqlTimerRef.current);
      copiedSqlTimerRef.current = window.setTimeout(() => setCopiedSql(false), 2000);
    } catch {
      showToast({ title: 'Unable to copy SQL', tone: 'error' });
    }
  };

  const handleExportCsv = () => {
    if (filteredAccounts.length === 0) return;
    const header = [
      'Display Name',
      'Username',
      'Email',
      'College',
      'Department',
      'Email Confirmed',
      'Onboarding Completed',
      'Role',
      'Created At',
      'Last Sign In',
    ];
    const rows = filteredAccounts.map((acc) => [
      acc.displayName,
      acc.username ? `@${acc.username}` : '',
      acc.email,
      acc.college,
      acc.department,
      acc.emailConfirmed ? 'Confirmed' : 'Pending',
      acc.onboardingCompleted ? 'Completed' : 'Incomplete',
      acc.isAdmin ? 'Admin' : 'Student',
      acc.createdAt ? new Date(acc.createdAt).toISOString() : '',
      acc.lastSignInAt ? new Date(acc.lastSignInAt).toISOString() : '',
    ]);
    const csv = [header, ...rows].map((row) => row.map((c) => escapeCsvCell(c)).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `campusly-accounts-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    showToast({
      id: 'export-csv',
      title: `Exported ${filteredAccounts.length} accounts to CSV`,
      tone: 'success',
    });
  };

  return (
    <div className="space-y-4">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          {!compactHeader && (
            <h2 className="text-sm font-bold text-[#121417] dark:text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#2553FF] dark:text-[#6E92FF] shrink-0" />
              <span>Admin Accounts Directory</span>
            </h2>
          )}
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Restricted to Campusly admins · Every registered account and verified email address.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadAccounts()}
            disabled={loading}
            className="min-h-[40px] sm:min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-900/10 dark:border-white/10 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-white/5 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={loading || filteredAccounts.length === 0}
            className="min-h-[40px] sm:min-h-[36px] px-3 py-1.5 rounded-xl bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-45 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download CSV</span>
          </button>
        </div>
      </div>

      {/* Summary Strip */}
      {!migrationMissing && !error && (
        <div className="grid grid-cols-3 border border-slate-900/[0.08] dark:border-white/[0.08] rounded-2xl divide-x divide-slate-900/[0.08] dark:divide-white/[0.08] bg-[#F7F6F2]/70 dark:bg-[#0D111A]/80">
          <div className="px-2.5 sm:px-3.5 py-2.5 min-w-0">
            <p className="text-[10.5px] sm:text-[11px] text-slate-500 dark:text-slate-400 truncate">Total accounts</p>
            <p className="text-base sm:text-lg font-bold text-[#0F172A] dark:text-white font-mono tabular-nums mt-0.5">
              {loading ? '—' : totalCount}
            </p>
          </div>
          <div className="px-2.5 sm:px-3.5 py-2.5 min-w-0">
            <p className="text-[10.5px] sm:text-[11px] text-slate-500 dark:text-slate-400 truncate">Confirmed</p>
            <p className="text-base sm:text-lg font-bold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums mt-0.5">
              {loading ? '—' : confirmedCount}
            </p>
          </div>
          <div className="px-2.5 sm:px-3.5 py-2.5 min-w-0">
            <p className="text-[10.5px] sm:text-[11px] text-slate-500 dark:text-slate-400 truncate">Onboarded</p>
            <p className="text-base sm:text-lg font-bold text-[#0F172A] dark:text-white font-mono tabular-nums mt-0.5">
              {loading ? '—' : onboardedCount}
            </p>
          </div>
        </div>
      )}

      {/* Search Bar */}
      {!migrationMissing && (
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by email, name, @username, or college..."
            className="w-full min-h-[44px] sm:min-h-[40px] pl-10 pr-4 py-2 text-[16px] sm:text-xs rounded-xl border border-slate-900/[0.08] dark:border-white/[0.09] bg-[#F7F6F2] dark:bg-[#0D111A] focus:outline-none focus:ring-2 focus:ring-indigo-500/35 focus:border-indigo-500 transition-all"
          />
        </div>
      )}

      {/* Setup Notice if SQL RPC isn't installed yet */}
      {migrationMissing ? (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/[0.07] dark:bg-amber-400/[0.08] p-4 space-y-3">
          <div className="space-y-1">
            <p className="text-xs font-bold text-[#0F172A] dark:text-white">
              Admin directory SQL function needs one-time setup
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Apply the admin directory migration in your Supabase Dashboard SQL Editor so Campusly
              can securely read registered user emails exclusively for verified admins.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopySql()}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl campus-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              {copiedSql ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedSql ? 'SQL copied' : 'Copy SQL migration'}</span>
            </button>
            <button
              type="button"
              onClick={() => void loadAccounts()}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-900/12 dark:border-white/15 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-white/60 dark:hover:bg-white/5 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Re-check</span>
            </button>
          </div>
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-rose-500/25 bg-rose-500/[0.06] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs font-medium text-rose-700 dark:text-rose-300">{error}</p>
          <button
            type="button"
            onClick={() => void loadAccounts()}
            className="min-h-[36px] px-3.5 py-1.5 rounded-xl border border-rose-500/30 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-500/10 cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      ) : loading ? (
        <div className="space-y-2">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-12 rounded-xl border border-slate-900/[0.06] dark:border-white/[0.06] campus-skeleton"
            />
          ))}
        </div>
      ) : filteredAccounts.length === 0 ? (
        <div className="rounded-2xl border border-slate-900/[0.08] dark:border-white/[0.08] p-6 text-center space-y-1">
          <p className="text-sm font-semibold text-[#0F172A] dark:text-white">
            No matching accounts
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {search.trim()
              ? 'Try clearing your search filter to see all registered Campusly accounts.'
              : 'No created accounts were returned.'}
          </p>
        </div>
      ) : (
        <>
          {/* Desktop High-Density Accounts Table */}
          <div className="hidden md:block border border-slate-900/[0.08] dark:border-white/[0.08] rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-900/[0.08] dark:border-white/[0.08] bg-[#F7F6F2] dark:bg-[#0D111A] text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-3.5">Account</th>
                    <th className="py-2.5 px-3.5">Email</th>
                    <th className="py-2.5 px-3.5">Campus</th>
                    <th className="py-2.5 px-3.5">Status</th>
                    <th className="py-2.5 px-3.5 text-right">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-900/[0.06] dark:divide-white/[0.06] text-xs">
                  {filteredAccounts.map((acc) => (
                    <tr
                      key={acc.userId}
                      className="hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors"
                    >
                      <td className="py-2.5 px-3.5 max-w-[220px]">
                        <button
                          type="button"
                          onClick={() => onOpenProfile?.(acc.userId)}
                          disabled={!onOpenProfile}
                          className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer disabled:cursor-default group"
                        >
                          <Avatar src={acc.avatarUrl} name={acc.displayName} size="xs" />
                          <div className="min-w-0">
                            <p className="font-semibold text-[#0F172A] dark:text-slate-100 truncate flex items-center gap-1 group-hover:underline">
                              <span className="truncate">{acc.displayName}</span>
                              {acc.collegeVerified && (
                                <BadgeCheck className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                              )}
                              {acc.isPrivate && (
                                <Lock className="w-3 h-3 text-slate-400 shrink-0" />
                              )}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {acc.username ? `@${acc.username}` : 'No handle'}
                              {acc.isAdmin ? ' · Admin' : ''}
                            </p>
                          </div>
                        </button>
                      </td>
                      <td className="py-2.5 px-3.5 max-w-[240px]">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-mono text-[11.5px] text-[#0F172A] dark:text-slate-200 truncate">
                            {acc.email || '—'}
                          </span>
                          {acc.email && (
                            <button
                              type="button"
                              onClick={() => void handleCopyEmail(acc.userId, acc.email)}
                              aria-label={`Copy ${acc.email}`}
                              className="p-1 rounded-md text-slate-400 hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
                            >
                              {copiedId === acc.userId ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3.5 max-w-[180px]">
                        <p className="text-[#0F172A] dark:text-slate-200 truncate">
                          {acc.college || '—'}
                        </p>
                        {acc.department && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {acc.department}
                          </p>
                        )}
                      </td>
                      <td className="py-2.5 px-3.5 whitespace-nowrap">
                        <div className="flex items-center gap-1.5 text-[11px]">
                          <span
                            className={
                              acc.emailConfirmed
                                ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                                : 'font-semibold text-amber-700 dark:text-amber-400'
                            }
                          >
                            {acc.emailConfirmed ? 'Confirmed' : 'Pending'}
                          </span>
                          <span aria-hidden="true" className="text-slate-400">
                            ·
                          </span>
                          <span className="text-slate-500 dark:text-slate-400">
                            {acc.onboardingCompleted ? 'Active' : 'Onboarding'}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3.5 text-right whitespace-nowrap font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {formatShortDate(acc.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Stacked List */}
          <div className="md:hidden divide-y divide-slate-900/[0.08] dark:divide-white/[0.08] border border-slate-900/[0.08] dark:border-white/[0.08] rounded-2xl overflow-hidden">
            {filteredAccounts.map((acc) => (
              <div key={acc.userId} className="p-3.5 space-y-2 bg-white/60 dark:bg-[#101522]/60">
                <div className="flex items-center justify-between gap-2.5">
                  <button
                    type="button"
                    onClick={() => onOpenProfile?.(acc.userId)}
                    disabled={!onOpenProfile}
                    className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer disabled:cursor-default"
                  >
                    <Avatar src={acc.avatarUrl} name={acc.displayName} size="sm" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#0F172A] dark:text-white truncate flex items-center gap-1">
                        <span className="truncate">{acc.displayName}</span>
                        {acc.collegeVerified && (
                          <BadgeCheck className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                        )}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {acc.username ? `@${acc.username}` : 'No handle'}
                        {acc.isAdmin ? ' · Admin' : ''}
                        {acc.college ? ` · ${acc.college}` : ''}
                      </p>
                    </div>
                  </button>
                  <span className="text-[11px] font-mono text-slate-500 tabular-nums shrink-0">
                    {formatShortDate(acc.createdAt)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="font-mono text-xs text-[#0F172A] dark:text-slate-200 truncate">
                    {acc.email || 'No email'}
                  </span>
                  {acc.email && (
                    <button
                      type="button"
                      onClick={() => void handleCopyEmail(acc.userId, acc.email)}
                      className="min-h-[40px] px-3 py-1 rounded-lg border border-slate-900/10 dark:border-white/10 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      {copiedId === acc.userId ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                  <span
                    className={
                      acc.emailConfirmed
                        ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                        : 'font-semibold text-amber-700 dark:text-amber-400'
                    }
                  >
                    {acc.emailConfirmed ? 'Confirmed' : 'Pending'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{acc.onboardingCompleted ? 'Onboarded' : 'Onboarding'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="capitalize">{acc.authProvider}</span>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
