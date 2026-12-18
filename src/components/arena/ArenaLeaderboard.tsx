import { useCallback, useEffect, useState } from 'react';
import { Award, Building2, Calendar, CheckCircle2, Flame, RefreshCw, ShieldCheck, Trophy, Users } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { hapticTap } from '../../lib/haptics';
import {
  type ArenaLeaderboardResult,
  fetchArenaLeaderboards,
  type LeaderboardScope,
} from '../../services/arenaService';
import { Avatar } from '../Avatar';

interface ArenaLeaderboardProps {
  onOpenProfile?: (uid: string) => void;
  refreshSignal?: number;
}

const SCOPES: Array<{
  id: LeaderboardScope;
  label: string;
  Icon: typeof Trophy;
}> = [
  { id: 'daily', label: 'Daily', Icon: Flame },
  { id: 'weekly', label: 'Weekly', Icon: Calendar },
  { id: 'all_time', label: 'All-Time', Icon: Trophy },
  { id: 'friends', label: 'Friends', Icon: Users },
  { id: 'college', label: 'Colleges', Icon: Building2 },
];

export function ArenaLeaderboard({ onOpenProfile, refreshSignal = 0 }: ArenaLeaderboardProps) {
  const { profile } = useAuth();
  const [scope, setScope] = useState<LeaderboardScope>('weekly');
  const [selectedCollege, setSelectedCollege] = useState<string>('');
  const [data, setData] = useState<ArenaLeaderboardResult | null>(null);
  const [loading, setLoading] = useState(true);

  const loadBoard = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchArenaLeaderboards(
        scope,
        scope === 'college' ? selectedCollege || null : null,
      );
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [scope, selectedCollege]);

  useEffect(() => {
    void loadBoard();
  }, [loadBoard, refreshSignal]);

  const entries = data?.entries || [];
  const colleges = data?.colleges || [];
  const selfEntry = entries.find((e) => e.isSelf);
  const selfRank = selfEntry ? entries.findIndex((e) => e.isSelf) + 1 : null;

  return (
    <div className="space-y-4">
      {/* Scope Switcher Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-lg sm:text-xl font-bold text-[#0F172A] dark:text-white">
            Campus Leaderboards
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Server-verified Arena XP · Verified campus emails are distinguished from self-reported colleges
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            hapticTap('light');
            void loadBoard();
          }}
          className="min-h-[44px] px-3.5 rounded-xl border border-slate-900/10 dark:border-white/10 bg-white dark:bg-[#171E30] text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 hover:border-indigo-500/40 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-indigo-600 dark:text-indigo-400' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* 5-Scope Switcher (single-row swipe rail on mobile, inline bar on desktop) */}
      <div className="flex items-center gap-1 p-1 overflow-x-auto no-scrollbar sm:overflow-visible bg-white/80 dark:bg-[#101522] rounded-2xl border border-slate-900/[0.06] dark:border-white/[0.08]">
        {SCOPES.map(({ id, label, Icon }) => {
          const active = scope === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                hapticTap('light');
                setScope(id);
              }}
              className={`min-h-[44px] sm:min-h-[42px] px-3 sm:px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center sm:justify-start gap-1.5 shrink-0 sm:flex-1 whitespace-nowrap transition-all cursor-pointer min-w-0 ${
                active
                  ? 'bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[#FF5C35] dark:text-indigo-600' : ''}`} />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </div>

      {/* Schema migration notice when SQL migration hasn't been executed yet */}
      {data?.migrationRequired && (
        <div className="campus-card rounded-[24px] p-4 sm:p-5 border border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 text-xs space-y-1.5">
          <p className="font-bold text-amber-900 dark:text-amber-200">
            Leaderboard database tables need one-time SQL setup
          </p>
          <p className="text-amber-800 dark:text-amber-300 leading-relaxed">
            Run <code className="font-mono font-semibold">supabase/migrations/20261217_arena_and_lost_found.sql</code> in your Supabase SQL Editor to enable live cross-campus rankings and verified server XP validation.
          </p>
        </div>
      )}

      {/* College Standings Breakdown when viewing Colleges tab */}
      {scope === 'college' && colleges.length > 0 && (
        <div className="campus-card rounded-[24px] p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold text-[#0F172A] dark:text-white">
                Top Campuses
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Ranked first by verified .edu/.ac XP, then total campus XP
              </p>
            </div>
            {profile?.college && (
              <button
                type="button"
                onClick={() =>
                  setSelectedCollege((prev) =>
                    prev.toLowerCase() === profile.college.toLowerCase() ? '' : profile.college,
                  )
                }
                className={`min-h-[44px] sm:min-h-[36px] max-w-full truncate px-3 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                  selectedCollege.toLowerCase() === profile.college.toLowerCase()
                    ? 'bg-indigo-600 text-white border-transparent'
                    : 'border-slate-900/10 dark:border-white/10 text-slate-700 dark:text-slate-200 hover:border-indigo-500/40'
                }`}
              >
                {selectedCollege.toLowerCase() === profile.college.toLowerCase()
                  ? 'Showing All Colleges'
                  : `Filter: ${profile.college}`}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {colleges.slice(0, 6).map((col, idx) => {
              const isSelected =
                selectedCollege.toLowerCase() === col.collegeName.toLowerCase();
              return (
                <button
                  key={col.collegeName}
                  type="button"
                  onClick={() =>
                    setSelectedCollege((prev) =>
                      prev.toLowerCase() === col.collegeName.toLowerCase() ? '' : col.collegeName,
                    )
                  }
                  className={`p-3 rounded-2xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
                    isSelected
                      ? 'border-indigo-500 bg-indigo-500/10 dark:bg-indigo-500/15'
                      : 'border-slate-900/[0.07] dark:border-white/[0.08] bg-[#F7F9FD] dark:bg-[#151C2E] hover:border-indigo-500/35'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#0F172A] dark:text-white truncate">
                      #{idx + 1} {col.collegeName}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums truncate">
                      {col.verifiedPlayers > 0
                        ? `${col.verifiedPlayers} verified · ${col.totalPlayers} total`
                        : `${col.totalPlayers} self-reported`}
                    </p>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <p className="text-xs font-extrabold text-indigo-600 dark:text-indigo-400">
                      {(col.verifiedXp > 0 ? col.verifiedXp : col.totalXp).toLocaleString()} XP
                    </p>
                    <p className="text-[10px] text-slate-400">
                      {col.verifiedXp > 0 ? 'Verified XP' : 'Total XP'}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Your Standing Summary Strip (when caller appears in list) */}
      {selfEntry && selfRank !== null && (
        <div className="rounded-2xl px-4 py-3 bg-indigo-600/10 dark:bg-indigo-500/15 border border-indigo-500/25 flex items-center justify-between gap-3 text-xs tabular-nums">
          <div className="flex items-center gap-2.5 min-w-0">
            <Award className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span className="font-bold text-[#0F172A] dark:text-white truncate">
              Your Rank: #{selfRank}
            </span>
          </div>
          <span className="font-extrabold text-indigo-600 dark:text-indigo-400 shrink-0">
            {selfEntry.xp.toLocaleString()} XP
          </span>
        </div>
      )}

      {/* Leaderboard Entries List */}
      <div className="campus-card rounded-[24px] overflow-hidden divide-y divide-slate-900/[0.06] dark:divide-white/[0.07]">
        {loading && entries.length === 0 ? (
          <div className="p-5 space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center gap-3">
                <div className="w-7 h-5 rounded-lg campus-skeleton shrink-0" />
                <div className="w-9 h-9 rounded-full campus-skeleton shrink-0" />
                <div className="flex-1 space-y-1.5">
                  <div className="h-3.5 w-32 rounded campus-skeleton" />
                  <div className="h-2.5 w-24 rounded campus-skeleton" />
                </div>
                <div className="h-4 w-14 rounded campus-skeleton shrink-0" />
              </div>
            ))}
          </div>
        ) : entries.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <Trophy className="w-7 h-7 mx-auto text-amber-500/80" />
            <p className="font-display text-base font-bold text-[#0F172A] dark:text-white">
              {scope === 'friends'
                ? 'No friend scores on the board yet'
                : scope === 'daily'
                  ? 'Be the first on today’s board'
                  : 'No ranked runs yet'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto leading-relaxed">
              {scope === 'friends'
                ? 'Follow classmates on Campusly and finish an Arena run to compare scores head-to-head.'
                : 'Play a round of Hot Takes, Campus 2048, 60s Blitz, or 1v1 Duel to post a server-validated score.'}
            </p>
          </div>
        ) : (
          entries.map((entry, idx) => {
            const rankNum = idx + 1;
            const rankHighlight =
              rankNum === 1
                ? 'text-amber-500'
                : rankNum === 2
                  ? 'text-slate-400'
                  : rankNum === 3
                    ? 'text-[#FF5C35]'
                    : 'text-slate-400 dark:text-slate-500';

            return (
              <button
                key={entry.userId}
                type="button"
                onClick={() => onOpenProfile?.(entry.userId)}
                disabled={!onOpenProfile}
                className={`w-full min-h-[60px] px-3 sm:px-5 py-3 flex items-center gap-2.5 sm:gap-3 text-left transition-colors ${
                  onOpenProfile
                    ? 'hover:bg-slate-900/[0.03] dark:hover:bg-white/[0.04] cursor-pointer'
                    : ''
                } ${entry.isSelf ? 'bg-indigo-500/[0.07] dark:bg-indigo-400/[0.12]' : ''}`}
              >
                <span
                  className={`w-5 sm:w-6 text-center font-display text-sm font-extrabold tabular-nums shrink-0 ${rankHighlight}`}
                >
                  {rankNum}
                </span>

                <Avatar src={entry.avatarUrl} name={entry.displayName} size="sm" />

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1 min-w-0">
                    <span className="text-sm font-bold text-[#0F172A] dark:text-white truncate">
                      {entry.displayName}
                    </span>
                    {entry.isSelf && (
                      <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 shrink-0">
                        (You)
                      </span>
                    )}
                    {entry.collegeVerified ? (
                      <span
                        title="Verified academic email affiliation"
                        className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Verified</span>
                      </span>
                    ) : entry.collegeName ? (
                      <span
                        title="Self-reported college on profile"
                        className="text-[10px] text-slate-400 dark:text-slate-500 shrink-0 hidden sm:inline"
                      >
                        Self-reported
                      </span>
                    ) : null}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    @{entry.username}
                    {entry.collegeName ? ` · ${entry.collegeName}` : ''}
                    {entry.dailyStreak > 0 ? ` · ${entry.dailyStreak}d streak` : ''}
                  </p>
                </div>

                <div className="text-right shrink-0 tabular-nums">
                  <p className="font-display text-sm font-extrabold text-[#0F172A] dark:text-white">
                    {entry.xp.toLocaleString()} XP
                  </p>
                  {entry.bestScore > 0 && (
                    <p className="text-[10.5px] text-slate-400 inline-flex items-center gap-0.5">
                      <CheckCircle2 className="w-2.5 h-2.5 text-emerald-500" />
                      <span>Best {entry.bestScore.toLocaleString()}</span>
                    </p>
                  )}
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
