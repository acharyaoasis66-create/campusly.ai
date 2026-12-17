import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Flame,
  Gamepad2,
  Grid2x2,
  Swords,
  Trophy,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { isArenaMuted, setArenaMuted } from '../lib/arenaAudio';
import { hapticTap } from '../lib/haptics';
import {
  type ArenaMode,
  type ArenaStats,
  type ArenaTake,
  getAllHotTakes,
  getArenaRank,
  loadArenaStats,
  subscribeArenaPresenceAndPulse,
  type TakeChoice,
} from '../services/arenaService';
import { Campus2048Game } from './arena/Campus2048Game';
import { FeverBlitzGame } from './arena/FeverBlitzGame';
import { HotTakesDeck } from './arena/HotTakesDeck';
import { LiveDuelGame } from './arena/LiveDuelGame';

interface ArenaViewProps {
  initialMode?: ArenaMode;
}

const MODE_TABS: Array<{
  id: ArenaMode;
  label: string;
  sublabel: string;
  Icon: typeof Flame;
}> = [
  { id: 'hot_takes', label: 'Hot Takes', sublabel: 'Swipe & debate', Icon: Flame },
  { id: '2048', label: 'Campus 2048', sublabel: 'Merge puzzle', Icon: Grid2x2 },
  { id: 'blitz', label: '60s Blitz', sublabel: 'Fever sprint', Icon: Zap },
  { id: 'duel', label: '1v1 Duel', sublabel: 'Live reflex', Icon: Swords },
];

export function ArenaView({ initialMode = 'hot_takes' }: ArenaViewProps) {
  const { profile } = useAuth();
  const uid = profile?.uid || 'guest';
  const displayName = profile?.displayName || 'Student';

  const [mode, setMode] = useState<ArenaMode>(initialMode);
  const [muted, setMuted] = useState<boolean>(() => isArenaMuted());
  const [stats, setStats] = useState<ArenaStats>(() => loadArenaStats(uid));
  const [takes, setTakes] = useState<ArenaTake[]>(() => getAllHotTakes());
  const [onlineCount, setOnlineCount] = useState<number>(1);

  const pulseRef = useRef<ReturnType<typeof subscribeArenaPresenceAndPulse> | null>(null);

  useEffect(() => {
    setStats(loadArenaStats(uid));
  }, [uid]);

  useEffect(() => {
    setTakes(getAllHotTakes());
  }, []);

  useEffect(() => {
    const sub = subscribeArenaPresenceAndPulse({
      uid,
      displayName,
      onOnlineCount: (count) => setOnlineCount(count),
      onRemoteTakeAdded: (remoteTake) => {
        setTakes((prev) => (prev.some((t) => t.id === remoteTake.id) ? prev : [remoteTake, ...prev]));
      },
      onRemoteTakeVote: ({ takeId, choice }) => {
        setTakes((prev) =>
          prev.map((t) => {
            if (t.id !== takeId) return t;
            return {
              ...t,
              agreeVotes: t.agreeVotes + (choice === 'agree' ? 1 : 0),
              capVotes: t.capVotes + (choice === 'cap' ? 1 : 0),
            };
          }),
        );
      },
    });
    pulseRef.current = sub;
    return () => {
      sub.unsubscribe();
      pulseRef.current = null;
    };
  }, [displayName, uid]);

  const rank = useMemo(() => getArenaRank(stats.xp), [stats.xp]);

  const handleToggleSound = () => {
    const next = !muted;
    setMuted(next);
    setArenaMuted(next);
    hapticTap('light');
  };

  const handleCustomTakeAdded = (take: ArenaTake) => {
    setTakes((prev) => [take, ...prev]);
    pulseRef.current?.broadcastTakeAdded(take);
  };

  const handleBroadcastVote = (takeId: string, choice: TakeChoice) => {
    setTakes((prev) =>
      prev.map((t) => {
        if (t.id !== takeId) return t;
        return {
          ...t,
          agreeVotes: t.agreeVotes + (choice === 'agree' ? 1 : 0),
          capVotes: t.capVotes + (choice === 'cap' ? 1 : 0),
        };
      }),
    );
    pulseRef.current?.broadcastTakeVote(takeId, choice);
  };

  return (
    <div className="space-y-5 pb-6">
      {/* Arena Masthead */}
      <div className="flex flex-wrap items-start justify-between gap-4 pt-1">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-xs font-semibold text-indigo-600 dark:text-indigo-400">
            <Gamepad2 className="w-4 h-4 shrink-0" />
            <span>Campus Arena · {onlineCount} playing live</span>
          </div>
          <h1 className="font-display text-2xl sm:text-[30px] font-extrabold tracking-[-0.03em] text-[#0F172A] dark:text-white leading-tight">
            Play, Debate &amp; Duel
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <strong className="text-[#0F172A] dark:text-white">{rank.title}</strong>
            {' · '}
            <span>{stats.xp.toLocaleString()} Arena XP</span>
            {stats.dailyStreak > 0 && (
              <>
                {' · '}
                <span className="font-semibold text-[#FF5C35]">{stats.dailyStreak}d streak</span>
              </>
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={handleToggleSound}
          aria-label={muted ? 'Unmute Arena sound effects' : 'Mute Arena sound effects'}
          className="min-h-[42px] px-3.5 rounded-2xl campus-glass text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-2 hover:border-indigo-500/40 cursor-pointer"
        >
          {muted ? <VolumeX className="w-4 h-4 text-slate-400" /> : <Volume2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />}
          <span>{muted ? 'Muted' : 'Sound On'}</span>
        </button>
      </div>

      {/* Mode Switcher Tabs (Real interactive buttons, 44px+ hit areas) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {MODE_TABS.map(({ id, label, sublabel, Icon }) => {
          const active = mode === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                hapticTap('light');
                setMode(id);
              }}
              className={`min-h-[54px] px-3.5 py-2.5 rounded-2xl border text-left flex items-center gap-3 transition-all cursor-pointer ${
                active
                  ? 'bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] border-transparent shadow-sm'
                  : 'campus-card hover:border-indigo-500/35 text-[#0F172A] dark:text-white'
              }`}
            >
              <Icon
                className={`w-4 h-4 shrink-0 ${
                  active
                    ? 'text-[#FF5C35] dark:text-indigo-600'
                    : 'text-indigo-600 dark:text-indigo-400'
                }`}
              />
              <div className="min-w-0">
                <p className="text-xs font-bold leading-tight truncate">{label}</p>
                <p
                  className={`text-[10.5px] leading-tight truncate mt-0.5 ${
                    active ? 'opacity-75' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {sublabel}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Responsive Split: Active Stage + Side Records/Rank Panel on large views */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-8">
          {mode === 'hot_takes' && (
            <HotTakesDeck
              takes={takes}
              stats={stats}
              onStatsUpdated={setStats}
              onCustomTakeAdded={handleCustomTakeAdded}
              onBroadcastVote={handleBroadcastVote}
            />
          )}
          {mode === '2048' && <Campus2048Game stats={stats} onStatsUpdated={setStats} />}
          {mode === 'blitz' && <FeverBlitzGame stats={stats} onStatsUpdated={setStats} />}
          {mode === 'duel' && <LiveDuelGame stats={stats} onStatsUpdated={setStats} />}
        </div>

        {/* Clean Personal Records & Arena Rank Column */}
        <aside className="lg:col-span-4 space-y-4">
          <div className="campus-card rounded-[24px] p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-[#0F172A] dark:text-white inline-flex items-center gap-1.5">
                <Trophy className="w-4 h-4 text-amber-500" />
                <span>Arena Ladder</span>
              </h3>
              <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
                {stats.xp} XP
              </span>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#0F172A] dark:text-white">{rank.title}</span>
                <span className="text-slate-400 tabular-nums">
                  {rank.nextTitle ? `Next: ${rank.nextTitle} (${rank.nextXp})` : 'Max Rank'}
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#1A63F5] to-[#FF5C35] transition-all duration-300"
                  style={{ width: `${rank.progressPct}%` }}
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-900/[0.07] dark:border-white/[0.08] space-y-2.5 text-xs tabular-nums">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">Takes Rated</span>
                <span className="font-bold text-[#0F172A] dark:text-white">{stats.takesVoted}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">Mind-Reader Best</span>
                <span className="font-bold text-[#FF5C35]">{stats.bestMindReaderStreak}x</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">Campus 2048 Best</span>
                <span className="font-bold text-[#0F172A] dark:text-white">
                  {stats.best2048Score.toLocaleString()}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">60s Blitz Best</span>
                <span className="font-bold text-indigo-600 dark:text-indigo-400">
                  {stats.bestBlitzScore.toLocaleString()} pts
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">1v1 Duel Wins</span>
                <span className="font-bold text-[#0F172A] dark:text-white">
                  {stats.duelWins} / {stats.duelMatches}
                </span>
              </div>
              {stats.fastestReactionMs !== null && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Fastest Reflex</span>
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">
                    {stats.fastestReactionMs} ms
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="campus-card rounded-[24px] p-4 space-y-2">
            <p className="text-xs font-bold text-[#0F172A] dark:text-white">
              Quick Dopamine Loop
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Rate 5 campus hot takes, chase a 4x Fever streak in Blitz, or send a 4-letter 1v1 Duel code in group chat to settle who reacts fastest.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
