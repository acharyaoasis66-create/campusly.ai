import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  Flame,
  Gamepad2,
  Grid2x2,
  Grid3x3,
  Paintbrush,
  Sparkles,
  Swords,
  Trophy,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { isArenaMuted, setArenaMuted } from '../lib/arenaAudio';
import { hapticTap } from '../lib/haptics';
import { recordLoopAction } from '../lib/retentionLoop';
import {
  type ArenaMode,
  type ArenaStats,
  type ArenaTake,
  fetchArenaProfileAndDailyState,
  getAllHotTakes,
  getArenaRank,
  getDailyChallengeSpec,
  getMsUntilDailyUtcReset,
  isLocalDailyChallengeClaimed,
  loadArenaStats,
  type SubmitArenaRunResponse,
  subscribeArenaPresenceAndPulse,
  type TakeChoice,
} from '../services/arenaService';
import { ArenaLeaderboard } from './arena/ArenaLeaderboard';
import { BoltGridGame } from './arena/BoltGridGame';
import { Campus2048Game } from './arena/Campus2048Game';
import { CampusPulseDeck } from './arena/CampusPulseDeck';
import { DrawGuessGame } from './arena/DrawGuessGame';
import { FeverBlitzGame } from './arena/FeverBlitzGame';
import { HotTakesDeck } from './arena/HotTakesDeck';
import { LiveDuelGame } from './arena/LiveDuelGame';
import { WordClashGame } from './arena/WordClashGame';

interface ArenaViewProps {
  initialMode?: ArenaMode | 'leaderboard';
  joinRequest?: { mode: ArenaMode; room: string; nonce: number } | null;
  onClearJoinRequest?: () => void;
  onOpenProfile?: (uid: string) => void;
}

type ArenaTab = ArenaMode | 'leaderboard';

const MODE_TABS: Array<{
  id: ArenaTab;
  label: string;
  sublabel: string;
  Icon: typeof Flame;
}> = [
  { id: 'hot_takes', label: 'Hot Takes', sublabel: 'Swipe & debate', Icon: Flame },
  { id: 'bolt_grid', label: 'Bolt Grid', sublabel: '1v1 Strategy', Icon: Grid3x3 },
  { id: 'word_clash', label: 'Word Clash', sublabel: '1v1 Vocab', Icon: Sparkles },
  { id: 'draw_guess', label: 'Draw & Guess', sublabel: 'Live canvas', Icon: Paintbrush },
  { id: 'duel', label: '1v1 Duel', sublabel: 'Live reflex', Icon: Swords },
  { id: 'blitz', label: '60s Blitz', sublabel: 'Fever sprint', Icon: Zap },
  { id: '2048', label: 'Campus 2048', sublabel: 'Merge puzzle', Icon: Grid2x2 },
  { id: 'leaderboard', label: 'Rankings', sublabel: '5 boards', Icon: Trophy },
];

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = String(Math.floor(totalSec / 3600)).padStart(2, '0');
  const mins = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
  const secs = String(totalSec % 60).padStart(2, '0');
  return `${hrs}:${mins}:${secs}`;
}

export function ArenaView({
  initialMode = 'pulse',
  joinRequest = null,
  onClearJoinRequest,
  onOpenProfile,
}: ArenaViewProps) {
  const { profile } = useAuth();
  const uid = profile?.uid || 'guest';
  const displayName = profile?.displayName || 'Student';

  const [tab, setTab] = useState<ArenaTab>(joinRequest?.mode || initialMode);

  useEffect(() => {
    setTab(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (joinRequest?.mode) {
      setTab(joinRequest.mode);
    }
  }, [joinRequest]);
  const [muted, setMuted] = useState<boolean>(() => isArenaMuted());
  const [stats, setStats] = useState<ArenaStats>(() => loadArenaStats(uid));
  const [takes, setTakes] = useState<ArenaTake[]>(() => getAllHotTakes());
  const [onlineCount, setOnlineCount] = useState<number>(1);
  const [dailyCompleted, setDailyCompleted] = useState<boolean>(() =>
    isLocalDailyChallengeClaimed(uid),
  );
  const [resetCountdown, setResetCountdown] = useState<string>(() =>
    formatCountdown(getMsUntilDailyUtcReset()),
  );
  const [celebrationBanner, setCelebrationBanner] = useState<{
    title: string;
    detail: string;
  } | null>(null);
  const [leaderboardRefresh, setLeaderboardRefresh] = useState(0);

  const pulseRef = useRef<ReturnType<typeof subscribeArenaPresenceAndPulse> | null>(null);
  const prevRankTitleRef = useRef<string>(getArenaRank(stats.xp).title);

  const dailySpec = useMemo(() => getDailyChallengeSpec(), []);

  useEffect(() => {
    let active = true;
    setStats(loadArenaStats(uid));
    setDailyCompleted(isLocalDailyChallengeClaimed(uid));

    fetchArenaProfileAndDailyState(uid)
      .then((res) => {
        if (!active) return;
        setStats(res.stats);
        setDailyCompleted(res.dailyChallengeCompleted);
        prevRankTitleRef.current = getArenaRank(res.stats.xp).title;
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [uid]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setResetCountdown(formatCountdown(getMsUntilDailyUtcReset()));
    }, 1000);
    return () => window.clearInterval(id);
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

  const handleStatsUpdated = useCallback((next: ArenaStats) => {
    setStats(next);
    const nextRankTitle = getArenaRank(next.xp).title;
    if (nextRankTitle !== prevRankTitleRef.current) {
      prevRankTitleRef.current = nextRankTitle;
      setCelebrationBanner({
        title: `Rank Up: ${nextRankTitle}!`,
        detail: `You crossed ${next.xp.toLocaleString()} Arena XP.`,
      });
    }
  }, []);

  const handleRunSubmitted = useCallback((res: SubmitArenaRunResponse) => {
    if (res.dailyChallengeCompleted) {
      setDailyCompleted(true);
    }
    if (res.dailyChallengeClaimedNow) {
      setCelebrationBanner({
        title: `Daily Challenge Complete! +${res.dailyBonusXp} Bonus XP`,
        detail: 'Your daily streak is locked in and cannot be double-claimed today.',
      });
    }
    if (res.syncedToServer) {
      setLeaderboardRefresh((c) => c + 1);
    }
    recordLoopAction(uid, 'arena');
  }, [uid]);

  useEffect(() => {
    if (!celebrationBanner) return undefined;
    const t = window.setTimeout(() => setCelebrationBanner(null), 5000);
    return () => window.clearTimeout(t);
  }, [celebrationBanner]);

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
    recordLoopAction(uid, 'vote', { customLabel: choice === 'agree' ? 'Agreed!' : 'Called cap!' });
  };

  return (
    <div className="space-y-5 pb-6 min-w-0">
      {/* Arena Masthead */}
      <div className="flex flex-wrap items-start justify-between gap-3 pt-1">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-xs font-semibold text-indigo-600 dark:text-indigo-400">
            <Gamepad2 className="w-4 h-4 shrink-0" />
            <span className="truncate">Campus Arena · {onlineCount} live right now</span>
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
          className="min-h-[44px] px-3.5 rounded-2xl campus-glass text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-2 hover:border-indigo-500/40 cursor-pointer shrink-0"
        >
          {muted ? (
            <VolumeX className="w-4 h-4 text-slate-400" />
          ) : (
            <Volume2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
          )}
          <span>{muted ? 'Muted' : 'Sound On'}</span>
        </button>
      </div>

      {/* Rank-Up / Daily Challenge Celebration Banner */}
      {celebrationBanner && (
        <div
          role="status"
          className="rounded-[22px] p-4 bg-gradient-to-r from-[#FF5C35]/15 via-amber-500/15 to-indigo-500/15 border border-[#FF5C35]/30 flex items-center gap-3 animate-campus-fade"
        >
          <Sparkles className="w-5 h-5 text-[#FF5C35] shrink-0" />
          <div className="min-w-0">
            <p className="font-display text-sm font-extrabold text-[#0F172A] dark:text-white">
              {celebrationBanner.title}
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
              {celebrationBanner.detail}
            </p>
          </div>
        </div>
      )}

      {/* Rotating Daily Arena Challenge Hero Card */}
      <div className="campus-card rounded-[24px] p-3.5 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 sm:gap-4 border border-indigo-500/20">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-bold uppercase tracking-wider">
            <span className="text-[#FF5C35] inline-flex items-center gap-1">
              <Award className="w-3.5 h-3.5" />
              Daily Challenge
            </span>
            <span className="text-slate-400 tabular-nums inline-flex items-center gap-1">
              <Clock className="w-3 h-3" />
              Resets {resetCountdown} UTC
            </span>
          </div>
          <h2 className="font-display text-base sm:text-lg font-extrabold text-[#0F172A] dark:text-white leading-snug">
            {dailySpec.title}{' '}
            <span className="text-indigo-600 dark:text-indigo-400 font-bold text-sm">
              (+{dailySpec.rewardXp} Bonus XP)
            </span>
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {dailySpec.objective}
          </p>
        </div>

        <div className="shrink-0">
          {dailyCompleted ? (
            <div className="w-full sm:w-auto min-h-[44px] px-4 rounded-2xl bg-emerald-500/12 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-xs font-bold inline-flex items-center justify-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Completed Today</span>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                hapticTap('medium');
                setTab(dailySpec.mode);
              }}
              className="w-full sm:w-auto min-h-[46px] px-4 rounded-2xl campus-btn-warm text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>Play Challenge</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Flagship Campus Pulse Swipe Spotlight + 8-Mode Arcade Grid */}
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => {
            hapticTap('medium');
            setTab('pulse');
          }}
          className={`w-full min-h-[54px] px-4 py-2.5 rounded-2xl border text-left flex items-center justify-between gap-3 transition-all cursor-pointer ${
            tab === 'pulse'
              ? 'bg-gradient-to-r from-[#FF5C35] via-[#FF3864] to-[#1A63F5] text-white border-transparent shadow-md'
              : 'campus-card hover:border-[#FF5C35]/45 text-[#0F172A] dark:text-white'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <span
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                tab === 'pulse'
                  ? 'bg-white/20 text-white'
                  : 'campus-brand-gradient text-white shadow-xs'
              }`}
            >
              <Sparkles className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-extrabold truncate">
                Campus Pulse · Swipe Stream
              </p>
              <p className={`text-[11px] truncate ${tab === 'pulse' ? 'text-white/85' : 'text-slate-500 dark:text-slate-400'}`}>
                Nonstop vertical swipe drops — hot takes, rapid trivia, dilemmas &amp; instant duels
              </p>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 shrink-0" />
        </button>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {MODE_TABS.map(({ id, label, sublabel, Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  hapticTap('light');
                  setTab(id);
                }}
                className={`min-h-[54px] px-2.5 sm:px-3 py-2 rounded-2xl border text-left flex items-center gap-2 min-w-0 transition-all cursor-pointer ${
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
                <div className="min-w-0 flex-1">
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
      </div>

      {/* Active Stage + Personal Records Rail */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-8 min-w-0 overflow-hidden">
          {tab === 'pulse' && (
            <CampusPulseDeck
              takes={takes}
              stats={stats}
              onStatsUpdated={handleStatsUpdated}
              onRunSubmitted={handleRunSubmitted}
              onBroadcastVote={handleBroadcastVote}
              onLaunchMode={(targetMode) => setTab(targetMode)}
            />
          )}
          {tab === 'hot_takes' && (
            <HotTakesDeck
              takes={takes}
              stats={stats}
              onStatsUpdated={handleStatsUpdated}
              onRunSubmitted={handleRunSubmitted}
              onTakesLoaded={setTakes}
              onCustomTakeAdded={handleCustomTakeAdded}
              onBroadcastVote={handleBroadcastVote}
            />
          )}
          {tab === 'bolt_grid' && (
            <BoltGridGame
              stats={stats}
              autoJoinCode={joinRequest?.mode === 'bolt_grid' ? joinRequest : null}
              onAutoJoinConsumed={onClearJoinRequest}
              onStatsUpdated={handleStatsUpdated}
              onRunSubmitted={handleRunSubmitted}
            />
          )}
          {tab === 'word_clash' && (
            <WordClashGame
              stats={stats}
              autoJoinCode={joinRequest?.mode === 'word_clash' ? joinRequest : null}
              onAutoJoinConsumed={onClearJoinRequest}
              onStatsUpdated={handleStatsUpdated}
              onRunSubmitted={handleRunSubmitted}
            />
          )}
          {tab === 'draw_guess' && (
            <DrawGuessGame
              stats={stats}
              autoJoinCode={joinRequest?.mode === 'draw_guess' ? joinRequest : null}
              onAutoJoinConsumed={onClearJoinRequest}
              onStatsUpdated={handleStatsUpdated}
              onRunSubmitted={handleRunSubmitted}
            />
          )}
          {tab === '2048' && (
            <Campus2048Game
              stats={stats}
              onStatsUpdated={handleStatsUpdated}
              onRunSubmitted={handleRunSubmitted}
            />
          )}
          {tab === 'blitz' && (
            <FeverBlitzGame
              stats={stats}
              onStatsUpdated={handleStatsUpdated}
              onRunSubmitted={handleRunSubmitted}
            />
          )}
          {tab === 'duel' && (
            <LiveDuelGame
              stats={stats}
              autoJoinCode={joinRequest?.mode === 'duel' ? joinRequest : null}
              onAutoJoinConsumed={onClearJoinRequest}
              onStatsUpdated={handleStatsUpdated}
              onRunSubmitted={handleRunSubmitted}
            />
          )}
          {tab === 'leaderboard' && (
            <ArenaLeaderboard
              onOpenProfile={onOpenProfile}
              refreshSignal={leaderboardRefresh}
            />
          )}
        </div>

        {/* Personal Records & Rank Ladder */}
        <aside className="lg:col-span-4 space-y-4 min-w-0">
          <div className="campus-card rounded-[24px] p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-[#0F172A] dark:text-white inline-flex items-center gap-1.5">
                <Trophy className="w-4 h-4 text-amber-500" />
                <span>Arena Ladder</span>
              </h3>
              <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
                {stats.xp.toLocaleString()} XP
              </span>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs gap-2">
                <span className="font-semibold text-[#0F172A] dark:text-white truncate">{rank.title}</span>
                <span className="text-slate-400 tabular-nums shrink-0">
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
                <span className="text-slate-500 dark:text-slate-400">Pulse Drops Cleared</span>
                <span className="font-bold text-[#FF5C35]">{stats.pulseCardsCleared}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">Takes Rated</span>
                <span className="font-bold text-[#0F172A] dark:text-white">{stats.takesVoted}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">Mind-Reader Best</span>
                <span className="font-bold text-[#FF5C35]">{stats.bestMindReaderStreak}x</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">Bolt Grid / Draw Wins</span>
                <span className="font-bold text-[#0F172A] dark:text-white">
                  {stats.boltGridWins} / {stats.drawGuessWins}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">Word Clash Best</span>
                <span className="font-bold text-indigo-600 dark:text-indigo-400">
                  {stats.wordClashBest.toLocaleString()} pts
                </span>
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

          {tab !== 'leaderboard' && (
            <button
              type="button"
              onClick={() => setTab('leaderboard')}
              className="w-full min-h-[48px] campus-card rounded-[24px] p-4 text-left flex items-center justify-between gap-3 hover:border-indigo-500/40 transition-colors cursor-pointer"
            >
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#0F172A] dark:text-white">
                  Check Campus Standings
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Daily, Weekly, Friends &amp; Verified College rankings
                </p>
              </div>
              <ArrowRight className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            </button>
          )}
        </aside>
      </div>
    </div>
  );
}
