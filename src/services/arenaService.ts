import { supabase } from '../lib/supabase';

export type ArenaMode =
  | 'pulse'
  | 'hot_takes'
  | '2048'
  | 'blitz'
  | 'duel'
  | 'bolt_grid'
  | 'word_clash'
  | 'draw_guess';
export type LeaderboardScope = 'daily' | 'weekly' | 'all_time' | 'friends' | 'college';
export type GhostDifficulty = 'chill' | 'varsity' | 'deans_list';

export interface ArenaTake {
  id: string;
  prompt: string;
  category: 'Campus Life' | 'Tech & Careers' | 'Dorm Debates' | 'Pop Culture';
  authorId?: string | null;
  authorName: string;
  agreeVotes: number;
  capVotes: number;
  isCommunity?: boolean;
  createdAt?: string;
}

export interface ArenaStats {
  xp: number;
  dailyStreak: number;
  lastActiveDate: string; // YYYY-MM-DD
  takesVoted: number;
  mindReaderStreak: number;
  bestMindReaderStreak: number;
  best2048Score: number;
  best2048Tile: number;
  bestBlitzScore: number;
  bestBlitzStreak: number;
  duelWins: number;
  duelMatches: number;
  fastestReactionMs: number | null;
  pulseCardsCleared: number;
  boltGridWins: number;
  wordClashBest: number;
  drawGuessWins: number;
}

export interface ArenaRankInfo {
  title: string;
  nextTitle: string | null;
  minXp: number;
  nextXp: number;
  progressPct: number;
}

export interface BlitzQuestion {
  id: string;
  tag: 'Campus' | 'Speed Math' | 'Tech' | 'Word Dash' | 'Pop';
  tier: 'warmup' | 'pro' | 'overdrive';
  prompt: string;
  options: string[];
  correctIndex: number;
}

export interface DailyChallengeSpec {
  dateKey: string;
  mode: ArenaMode;
  title: string;
  objective: string;
  rewardXp: number;
}

export interface ArenaLeaderboardEntry {
  userId: string;
  displayName: string;
  username: string;
  avatarUrl: string;
  collegeName: string;
  collegeVerified: boolean;
  xp: number;
  dailyStreak: number;
  bestScore: number;
  isSelf: boolean;
}

export interface ArenaCollegeStanding {
  collegeName: string;
  verifiedPlayers: number;
  totalPlayers: number;
  verifiedXp: number;
  totalXp: number;
}

export interface ArenaLeaderboardResult {
  scope: LeaderboardScope;
  dailyChallengeMode: ArenaMode;
  dailyChallengeDate: string;
  dailyChallengeCompleted: boolean;
  entries: ArenaLeaderboardEntry[];
  colleges: ArenaCollegeStanding[];
  migrationRequired?: boolean;
}

export interface SubmitArenaRunResponse {
  xpEarned: number;
  dailyBonusXp: number;
  dailyChallengeClaimedNow: boolean;
  dailyChallengeMode: ArenaMode;
  dailyChallengeCompleted: boolean;
  stats: ArenaStats;
  syncedToServer: boolean;
  rateLimited?: boolean;
  errorMessage?: string;
}

const STATS_PREFIX = 'campusly_arena_stats_v1_';
const VOTES_PREFIX = 'campusly_arena_votes_v1_';
const CUSTOM_TAKES_KEY = 'campusly_arena_custom_takes_v1';
const DAILY_CLAIMED_PREFIX = 'campusly_arena_daily_claimed_v1_';

const RANK_TIERS: Array<{ title: string; minXp: number }> = [
  { title: 'Dorm Rookie', minXp: 0 },
  { title: 'Quad Contender', minXp: 150 },
  { title: 'Campus Ace', minXp: 450 },
  { title: 'Hackathon Pro', minXp: 950 },
  { title: "Dean's Legend", minXp: 1800 },
  { title: 'Chancellor Myth', minXp: 3200 },
];

export const GHOST_DIFFICULTIES: Array<{
  id: GhostDifficulty;
  label: string;
  desc: string;
  reflexRangeMs: [number, number];
  stroopRangeMs: [number, number];
}> = [
  {
    id: 'chill',
    label: 'Chill Bot',
    desc: '~380ms reflex · warm-up pace',
    reflexRangeMs: [320, 445],
    stroopRangeMs: [680, 960],
  },
  {
    id: 'varsity',
    label: 'Varsity Bot',
    desc: '~270ms reflex · competitive',
    reflexRangeMs: [225, 330],
    stroopRangeMs: [500, 740],
  },
  {
    id: 'deans_list',
    label: "Dean's List",
    desc: '~200ms reflex · razor fast',
    reflexRangeMs: [165, 250],
    stroopRangeMs: [390, 590],
  },
];

export function isMissingSchemaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const msg = String((err as { message?: string }).message || '').toLowerCase();
  const code = String((err as { code?: string }).code || '');
  return (
    code === '42P01' ||
    code === '42883' ||
    code === 'PGRST202' ||
    code === 'PGRST205' ||
    msg.includes('could not find the function') ||
    msg.includes('schema cache') ||
    msg.includes('does not exist')
  );
}

export function getTodayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getUtcTodayKey(date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getYesterdayKey(): string {
  const now = new Date();
  now.setDate(now.getDate() - 1);
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// Matches Postgres modulo: mod((v_today - date '2026-01-01'), 4)
export function getDailyChallengeSpec(date = new Date()): DailyChallengeSpec {
  const utcMid = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  const epoch = Date.UTC(2026, 0, 1);
  const dayDiff = Math.floor((utcMid - epoch) / 86400000);
  const idx = ((dayDiff % 4) + 4) % 4;
  const dateKey = getUtcTodayKey(date);

  if (idx === 0) {
    return {
      dateKey,
      mode: 'hot_takes',
      title: 'Mind-Reader Run',
      objective: 'Reach a 3x Mind-Reader streak in Campus Hot Takes',
      rewardXp: 80,
    };
  }
  if (idx === 1) {
    return {
      dateKey,
      mode: '2048',
      title: 'All-Nighter Climb',
      objective: 'Forge a 256 tile (or score 1,800+) in Campus 2048',
      rewardXp: 90,
    };
  }
  if (idx === 2) {
    return {
      dateKey,
      mode: 'blitz',
      title: 'Clockwork Sprinter',
      objective: 'Score 350+ points in a 60s Fever Blitz run',
      rewardXp: 95,
    };
  }
  return {
    dateKey,
    mode: 'duel',
    title: 'Reflex Champion',
    objective: 'Win a Best-of-5 Live Reflex or Ghost Rival Duel',
    rewardXp: 85,
  };
}

export function getMsUntilDailyUtcReset(now = new Date()): number {
  const nextUtcMidnight = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
    0,
    0,
    0,
  );
  return Math.max(0, nextUtcMidnight - now.getTime());
}

export function isLocalDailyChallengeClaimed(uid: string, dateKey = getUtcTodayKey()): boolean {
  try {
    return localStorage.getItem(`${DAILY_CLAIMED_PREFIX}${uid}`) === dateKey;
  } catch {
    return false;
  }
}

export function markLocalDailyChallengeClaimed(uid: string, dateKey = getUtcTodayKey()): void {
  try {
    localStorage.setItem(`${DAILY_CLAIMED_PREFIX}${uid}`, dateKey);
  } catch {
    // Ignore storage errors
  }
}

export function getDefaultArenaStats(): ArenaStats {
  return {
    xp: 0,
    dailyStreak: 0,
    lastActiveDate: '',
    takesVoted: 0,
    mindReaderStreak: 0,
    bestMindReaderStreak: 0,
    best2048Score: 0,
    best2048Tile: 0,
    bestBlitzScore: 0,
    bestBlitzStreak: 0,
    duelWins: 0,
    duelMatches: 0,
    fastestReactionMs: null,
    pulseCardsCleared: 0,
    boltGridWins: 0,
    wordClashBest: 0,
    drawGuessWins: 0,
  };
}

export function loadArenaStats(uid: string): ArenaStats {
  try {
    const raw = localStorage.getItem(`${STATS_PREFIX}${uid}`);
    if (!raw) return getDefaultArenaStats();
    const parsed = JSON.parse(raw) as Partial<ArenaStats>;
    return {
      ...getDefaultArenaStats(),
      ...parsed,
    };
  } catch {
    return getDefaultArenaStats();
  }
}

export function saveArenaStats(uid: string, stats: ArenaStats): ArenaStats {
  try {
    localStorage.setItem(`${STATS_PREFIX}${uid}`, JSON.stringify(stats));
  } catch {
    // Ignore storage errors
  }
  return stats;
}

export function awardArenaProgress(
  uid: string,
  updater: (prev: ArenaStats) => Partial<ArenaStats>,
): ArenaStats {
  const prev = loadArenaStats(uid);
  const today = getTodayKey();
  const yesterday = getYesterdayKey();

  let dailyStreak = prev.dailyStreak;
  if (prev.lastActiveDate !== today) {
    dailyStreak = prev.lastActiveDate === yesterday ? prev.dailyStreak + 1 : 1;
  }

  const patch = updater(prev);
  const next: ArenaStats = {
    ...prev,
    ...patch,
    dailyStreak,
    lastActiveDate: today,
  };
  return saveArenaStats(uid, next);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mergeServerProfileIntoLocal(uid: string, row: any): ArenaStats {
  const local = loadArenaStats(uid);
  const merged: ArenaStats = {
    xp: Math.max(local.xp, Number(row.total_xp || 0)),
    dailyStreak: Math.max(local.dailyStreak, Number(row.daily_streak || 0)),
    lastActiveDate: row.last_challenge_date || local.lastActiveDate,
    takesVoted: Math.max(local.takesVoted, Number(row.takes_voted || 0)),
    mindReaderStreak: local.mindReaderStreak,
    bestMindReaderStreak: Math.max(
      local.bestMindReaderStreak,
      Number(row.best_hot_takes_streak || 0),
    ),
    best2048Score: Math.max(local.best2048Score, Number(row.best_2048_score || 0)),
    best2048Tile: Math.max(local.best2048Tile, Number(row.best_2048_tile || 0)),
    bestBlitzScore: Math.max(local.bestBlitzScore, Number(row.best_blitz_score || 0)),
    bestBlitzStreak: Math.max(local.bestBlitzStreak, Number(row.best_blitz_streak || 0)),
    duelWins: Math.max(local.duelWins, Number(row.duel_wins || 0)),
    duelMatches: Math.max(local.duelMatches, Number(row.duel_matches || 0)),
    fastestReactionMs:
      row.fastest_reflex_ms != null
        ? local.fastestReactionMs != null
          ? Math.min(local.fastestReactionMs, Number(row.fastest_reflex_ms))
          : Number(row.fastest_reflex_ms)
        : local.fastestReactionMs,
    pulseCardsCleared: Math.max(local.pulseCardsCleared, Number(row.pulse_cards_cleared || 0)),
    boltGridWins: Math.max(local.boltGridWins, Number(row.bolt_grid_wins || 0)),
    wordClashBest: Math.max(local.wordClashBest, Number(row.word_clash_best || 0)),
    drawGuessWins: Math.max(local.drawGuessWins, Number(row.draw_guess_wins || 0)),
  };
  // Always trust server total_xp once synced if server record exists
  if (typeof row.total_xp === 'number') {
    merged.xp = row.total_xp;
  }
  return saveArenaStats(uid, merged);
}

export async function fetchArenaProfileAndDailyState(uid: string): Promise<{
  stats: ArenaStats;
  dailyChallengeCompleted: boolean;
  migrationRequired: boolean;
}> {
  const local = loadArenaStats(uid);
  const localClaimed = isLocalDailyChallengeClaimed(uid);
  if (!uid || uid === 'guest') {
    return { stats: local, dailyChallengeCompleted: localClaimed, migrationRequired: false };
  }

  try {
    const todayUtc = getUtcTodayKey();
    const [profileRes, claimRes] = await Promise.all([
      supabase.from('arena_profiles').select('*').eq('user_id', uid).maybeSingle(),
      supabase
        .from('arena_score_events')
        .select('id')
        .eq('user_id', uid)
        .eq('game_mode', 'daily_challenge')
        .eq('challenge_date', todayUtc)
        .maybeSingle(),
    ]);

    if (profileRes.error && isMissingSchemaError(profileRes.error)) {
      return { stats: local, dailyChallengeCompleted: localClaimed, migrationRequired: true };
    }

    const nextStats = profileRes.data ? mergeServerProfileIntoLocal(uid, profileRes.data) : local;
    const serverCompleted = Boolean(claimRes.data);
    if (serverCompleted) {
      markLocalDailyChallengeClaimed(uid, todayUtc);
    }

    return {
      stats: nextStats,
      dailyChallengeCompleted: serverCompleted || localClaimed,
      migrationRequired: false,
    };
  } catch {
    return { stats: local, dailyChallengeCompleted: localClaimed, migrationRequired: false };
  }
}

export async function submitArenaRunToServer(input: {
  uid: string;
  gameMode: ArenaMode;
  score?: number;
  streak?: number;
  maxTile?: number;
  reactionMs?: number | null;
  won?: boolean;
  localXpFallback: number;
  localPatch: (prev: ArenaStats) => Partial<ArenaStats>;
}): Promise<SubmitArenaRunResponse> {
  const spec = getDailyChallengeSpec();
  const isDailyCandidate = input.gameMode === spec.mode;

  // Immediate local update so UI is responsive even offline
  const preStats = awardArenaProgress(input.uid, (prev) => ({
    ...input.localPatch(prev),
    xp: prev.xp + Math.max(0, input.localXpFallback),
  }));

  if (!input.uid || input.uid === 'guest') {
    return {
      xpEarned: input.localXpFallback,
      dailyBonusXp: 0,
      dailyChallengeClaimedNow: false,
      dailyChallengeMode: spec.mode,
      dailyChallengeCompleted: isLocalDailyChallengeClaimed(input.uid),
      stats: preStats,
      syncedToServer: false,
    };
  }

  try {
    const rpcScore = Math.max(0, Math.round(input.score ?? 0));
    const rpcStreak = Math.max(0, Math.round(input.streak ?? 0));
    const rpcTile = Math.max(0, Math.round(input.maxTile ?? 0));
    const rpcMs =
      typeof input.reactionMs === 'number' && Number.isFinite(input.reactionMs)
        ? Math.round(input.reactionMs)
        : null;

    let { data, error } = await supabase.rpc('submit_arena_game_run', {
      p_game_mode: input.gameMode,
      p_score: rpcScore,
      p_streak: rpcStreak,
      p_max_tile: rpcTile,
      p_reaction_ms: rpcMs,
      p_won: Boolean(input.won),
      p_is_daily_challenge: isDailyCandidate,
    });

    // Backward-compatibility: map new Arcade modes cleanly through core validated RPC modes
    if (error && (error.message || '').toLowerCase().includes('unsupported arena game mode')) {
      const compatMode: 'hot_takes' | '2048' | 'blitz' | 'duel' =
        input.gameMode === 'pulse' ? 'hot_takes' : input.gameMode === 'word_clash' ? 'blitz' : 'duel';
      const fallbackRes = await supabase.rpc('submit_arena_game_run', {
        p_game_mode: compatMode,
        p_score: compatMode === 'hot_takes' ? Math.min(30, rpcScore) : Math.min(350, rpcScore),
        p_streak: Math.min(20, rpcStreak),
        p_max_tile: 0,
        p_reaction_ms: rpcMs,
        p_won: Boolean(input.won),
        p_is_daily_challenge: false,
      });
      data = fallbackRes.data;
      error = fallbackRes.error;
    }

    if (error) {
      const msg = error.message || '';
      if (msg.toLowerCase().includes('slow down')) {
        return {
          xpEarned: 0,
          dailyBonusXp: 0,
          dailyChallengeClaimedNow: false,
          dailyChallengeMode: spec.mode,
          dailyChallengeCompleted: isLocalDailyChallengeClaimed(input.uid),
          stats: preStats,
          syncedToServer: false,
          rateLimited: true,
          errorMessage: msg,
        };
      }
      return {
        xpEarned: input.localXpFallback,
        dailyBonusXp: 0,
        dailyChallengeClaimedNow: false,
        dailyChallengeMode: spec.mode,
        dailyChallengeCompleted: isLocalDailyChallengeClaimed(input.uid),
        stats: preStats,
        syncedToServer: false,
      };
    }

    const payload = (data || {}) as {
      xpEarned?: number;
      dailyBonusXp?: number;
      dailyChallengeClaimedNow?: boolean;
      dailyChallengeMode?: ArenaMode;
      dailyChallengeCompleted?: boolean;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      profile?: any;
    };

    const syncedStats = payload.profile
      ? mergeServerProfileIntoLocal(input.uid, payload.profile)
      : preStats;

    if (payload.dailyChallengeCompleted) {
      markLocalDailyChallengeClaimed(input.uid, spec.dateKey);
    }

    return {
      xpEarned: Number(payload.xpEarned ?? input.localXpFallback),
      dailyBonusXp: Number(payload.dailyBonusXp ?? 0),
      dailyChallengeClaimedNow: Boolean(payload.dailyChallengeClaimedNow),
      dailyChallengeMode: payload.dailyChallengeMode ?? spec.mode,
      dailyChallengeCompleted: Boolean(payload.dailyChallengeCompleted),
      stats: syncedStats,
      syncedToServer: true,
    };
  } catch {
    return {
      xpEarned: input.localXpFallback,
      dailyBonusXp: 0,
      dailyChallengeClaimedNow: false,
      dailyChallengeMode: spec.mode,
      dailyChallengeCompleted: isLocalDailyChallengeClaimed(input.uid),
      stats: preStats,
      syncedToServer: false,
    };
  }
}

export async function fetchArenaLeaderboards(
  scope: LeaderboardScope,
  college?: string | null,
): Promise<ArenaLeaderboardResult> {
  const spec = getDailyChallengeSpec();
  try {
    const { data, error } = await supabase.rpc('get_arena_leaderboards', {
      p_scope: scope,
      p_college: college && college.trim() ? college.trim() : null,
    });

    if (error) {
      return {
        scope,
        dailyChallengeMode: spec.mode,
        dailyChallengeDate: spec.dateKey,
        dailyChallengeCompleted: false,
        entries: [],
        colleges: [],
        migrationRequired: isMissingSchemaError(error),
      };
    }

    const parsed = (data || {}) as Partial<ArenaLeaderboardResult>;
    return {
      scope: parsed.scope || scope,
      dailyChallengeMode: parsed.dailyChallengeMode || spec.mode,
      dailyChallengeDate: parsed.dailyChallengeDate || spec.dateKey,
      dailyChallengeCompleted: Boolean(parsed.dailyChallengeCompleted),
      entries: Array.isArray(parsed.entries) ? parsed.entries : [],
      colleges: Array.isArray(parsed.colleges) ? parsed.colleges : [],
      migrationRequired: false,
    };
  } catch {
    return {
      scope,
      dailyChallengeMode: spec.mode,
      dailyChallengeDate: spec.dateKey,
      dailyChallengeCompleted: false,
      entries: [],
      colleges: [],
    };
  }
}

export function getArenaRank(xp: number): ArenaRankInfo {
  let idx = 0;
  for (let i = 0; i < RANK_TIERS.length; i += 1) {
    if (xp >= RANK_TIERS[i].minXp) idx = i;
  }
  const current = RANK_TIERS[idx];
  const next = RANK_TIERS[idx + 1] ?? null;
  if (!next) {
    return {
      title: current.title,
      nextTitle: null,
      minXp: current.minXp,
      nextXp: current.minXp,
      progressPct: 100,
    };
  }
  const span = Math.max(1, next.minXp - current.minXp);
  const progressPct = Math.min(100, Math.max(0, Math.round(((xp - current.minXp) / span) * 100)));
  return {
    title: current.title,
    nextTitle: next.title,
    minXp: current.minXp,
    nextXp: next.minXp,
    progressPct,
  };
}

// Curated starter deck of campus hot takes with realistic initial community tallies
export const SEED_HOT_TAKES: ArenaTake[] = [
  {
    id: 'take_8am_trap',
    prompt: '8:00 AM lectures should automatically count as extra credit for showing up.',
    category: 'Campus Life',
    authorName: 'Campus Pulse',
    agreeVotes: 184,
    capVotes: 38,
  },
  {
    id: 'take_group_projects',
    prompt: 'Doing a group project alone at 2 AM is actually less stressful than chasing 4 teammates.',
    category: 'Campus Life',
    authorName: 'Campus Pulse',
    agreeVotes: 162,
    capVotes: 54,
  },
  {
    id: 'take_iced_coffee',
    prompt: 'Iced coffee tastes noticeably better during winter exam week than in July.',
    category: 'Dorm Debates',
    authorName: 'Campus Pulse',
    agreeVotes: 141,
    capVotes: 89,
  },
  {
    id: 'take_dsa_interviews',
    prompt: 'Memorizing 150 LeetCode problems barely predicts how good someone is on a real product team.',
    category: 'Tech & Careers',
    authorName: 'Campus Pulse',
    agreeVotes: 196,
    capVotes: 44,
  },
  {
    id: 'take_library_floors',
    prompt: 'The top floor of the library is strictly for panicked typing, zero whispering allowed.',
    category: 'Campus Life',
    authorName: 'Campus Pulse',
    agreeVotes: 173,
    capVotes: 29,
  },
  {
    id: 'take_hostel_maggi',
    prompt: 'Midnight noodles with roommates taste better than any restaurant meal under $25.',
    category: 'Dorm Debates',
    authorName: 'Campus Pulse',
    agreeVotes: 168,
    capVotes: 61,
  },
  {
    id: 'take_dark_mode',
    prompt: 'Anyone using Light Mode in an IDE after midnight should have their commit privileges paused.',
    category: 'Tech & Careers',
    authorName: 'Campus Pulse',
    agreeVotes: 155,
    capVotes: 77,
  },
  {
    id: 'take_attendance',
    prompt: 'Mandatory 75% attendance hurts self-learners more than it helps distracted students.',
    category: 'Campus Life',
    authorName: 'Campus Pulse',
    agreeVotes: 204,
    capVotes: 36,
  },
  {
    id: 'take_hackathons',
    prompt: 'Free pizza and hoodies are half the reason people sign up for 36-hour hackathons.',
    category: 'Tech & Careers',
    authorName: 'Campus Pulse',
    agreeVotes: 149,
    capVotes: 83,
  },
  {
    id: 'take_slides_pdf',
    prompt: 'Professors who ban laptops and still read word-for-word off slides are testing our patience.',
    category: 'Campus Life',
    authorName: 'Campus Pulse',
    agreeVotes: 211,
    capVotes: 27,
  },
  {
    id: 'take_pineapple_pizza',
    prompt: 'Pineapple on late-night fest pizza is completely valid and people just hate fun.',
    category: 'Dorm Debates',
    authorName: 'Campus Pulse',
    agreeVotes: 88,
    capVotes: 134,
  },
  {
    id: 'take_voice_notes',
    prompt: 'Sending a 4-minute voice note instead of 2 sentences of text should be a campus felony.',
    category: 'Pop Culture',
    authorName: 'Campus Pulse',
    agreeVotes: 171,
    capVotes: 58,
  },
  {
    id: 'take_tabs_open',
    prompt: 'Having 47 browser tabs open during finals week is a legitimate productivity system.',
    category: 'Campus Life',
    authorName: 'Campus Pulse',
    agreeVotes: 159,
    capVotes: 64,
  },
  {
    id: 'take_ai_notes',
    prompt: 'Clean handwritten cheat-sheets still beat passive PDF highlighting before an exam.',
    category: 'Campus Life',
    authorName: 'Campus Pulse',
    agreeVotes: 166,
    capVotes: 51,
  },
  {
    id: 'take_startup_idea',
    prompt: 'Every CS sophomore goes through a phase of pitching a "campus rideshare or food app."',
    category: 'Tech & Careers',
    authorName: 'Campus Pulse',
    agreeVotes: 192,
    capVotes: 31,
  },
  {
    id: 'take_spotify_wrapped',
    prompt: 'Studying with video game soundtracks beats lo-fi hip hop when a deadline is under 3 hours away.',
    category: 'Pop Culture',
    authorName: 'Campus Pulse',
    agreeVotes: 132,
    capVotes: 91,
  },
  {
    id: 'take_canteen_chai',
    prompt: 'Canteen chai/coffee tastes 10x better right after surviving a brutal viva or lab exam.',
    category: 'Dorm Debates',
    authorName: 'Campus Pulse',
    agreeVotes: 205,
    capVotes: 19,
  },
  {
    id: 'take_friday_classes',
    prompt: 'Friday classes after 2 PM are basically attendance-only ghost towns.',
    category: 'Campus Life',
    authorName: 'Campus Pulse',
    agreeVotes: 198,
    capVotes: 26,
  },
  {
    id: 'take_open_book',
    prompt: 'Open-book exams are secretly ten times harder than closed-book memory tests.',
    category: 'Campus Life',
    authorName: 'Campus Pulse',
    agreeVotes: 189,
    capVotes: 33,
  },
  {
    id: 'take_lab_partners',
    prompt: 'A reliable lab partner is rarer and more valuable than a 9.5 CGPA.',
    category: 'Campus Life',
    authorName: 'Campus Pulse',
    agreeVotes: 177,
    capVotes: 41,
  },
  {
    id: 'take_internship_ghosting',
    prompt: 'Companies that make students take a 3-hour coding test should at least send a real rejection email.',
    category: 'Tech & Careers',
    authorName: 'Campus Pulse',
    agreeVotes: 228,
    capVotes: 14,
  },
  {
    id: 'take_hostel_wifi',
    prompt: 'Campus Wi-Fi speed drops precisely 15 minutes before every assignment submission deadline.',
    category: 'Dorm Debates',
    authorName: 'Campus Pulse',
    agreeVotes: 214,
    capVotes: 22,
  },
  {
    id: 'take_front_row',
    prompt: 'Sitting in the second-to-last row is the mathematically optimal lecture seat.',
    category: 'Campus Life',
    authorName: 'Campus Pulse',
    agreeVotes: 169,
    capVotes: 48,
  },
  {
    id: 'take_dual_monitors',
    prompt: 'Once you code on a second monitor in college, going back to a single 13-inch screen feels claustrophobic.',
    category: 'Tech & Careers',
    authorName: 'Campus Pulse',
    agreeVotes: 191,
    capVotes: 35,
  },
];

export type TakeChoice = 'agree' | 'cap';

export function loadUserTakeVotes(uid: string): Record<string, TakeChoice> {
  try {
    const raw = localStorage.getItem(`${VOTES_PREFIX}${uid}`);
    return raw ? (JSON.parse(raw) as Record<string, TakeChoice>) : {};
  } catch {
    return {};
  }
}

export function saveUserTakeVote(uid: string, takeId: string, choice: TakeChoice): Record<string, TakeChoice> {
  const existing = loadUserTakeVotes(uid);
  const next = { ...existing, [takeId]: choice };
  try {
    localStorage.setItem(`${VOTES_PREFIX}${uid}`, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

export function loadCustomTakes(): ArenaTake[] {
  try {
    const raw = localStorage.getItem(CUSTOM_TAKES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ArenaTake[]) : [];
  } catch {
    return [];
  }
}

export function saveCustomTake(take: ArenaTake): ArenaTake[] {
  const existing = loadCustomTakes();
  const next = [take, ...existing.filter((t) => t.id !== take.id)].slice(0, 40);
  try {
    localStorage.setItem(CUSTOM_TAKES_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

export function getAllHotTakes(): ArenaTake[] {
  const custom = loadCustomTakes();
  return [...custom, ...SEED_HOT_TAKES];
}

export function getDailyFeaturedTake(): ArenaTake {
  const takes = SEED_HOT_TAKES;
  const now = new Date();
  const daySeed = now.getFullYear() * 372 + now.getMonth() * 31 + now.getDate();
  return takes[daySeed % takes.length];
}

// Fetch live community + seeded Hot Takes & user vote history from Supabase
export async function fetchHotTakesFromServer(uid: string): Promise<{
  takes: ArenaTake[];
  votes: Record<string, TakeChoice>;
}> {
  const fallbackTakes = getAllHotTakes();
  const fallbackVotes = loadUserTakeVotes(uid);

  if (!uid || uid === 'guest') {
    return { takes: fallbackTakes, votes: fallbackVotes };
  }

  try {
    const [takesRes, votesRes] = await Promise.all([
      supabase
        .from('arena_hot_takes')
        .select('*')
        .order('is_community', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(80),
      supabase
        .from('arena_hot_take_votes')
        .select('take_id, choice')
        .eq('user_id', uid),
    ]);

    if (takesRes.error || !takesRes.data || takesRes.data.length === 0) {
      return { takes: fallbackTakes, votes: fallbackVotes };
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const serverTakes: ArenaTake[] = takesRes.data.map((row: any) => ({
      id: row.id,
      prompt: row.prompt,
      category: row.category,
      authorId: row.author_id ?? null,
      authorName: row.author_name || 'Campus Pulse',
      agreeVotes: Number(row.agree_votes || 0),
      capVotes: Number(row.cap_votes || 0),
      isCommunity: Boolean(row.is_community),
      createdAt: row.created_at,
    }));

    const mergedVotes: Record<string, TakeChoice> = { ...fallbackVotes };
    if (!votesRes.error && votesRes.data) {
      for (const row of votesRes.data as Array<{ take_id: string; choice: TakeChoice }>) {
        if (row.choice === 'agree' || row.choice === 'cap') {
          mergedVotes[row.take_id] = row.choice;
        }
      }
      try {
        localStorage.setItem(`${VOTES_PREFIX}${uid}`, JSON.stringify(mergedVotes));
      } catch {
        // Ignore storage errors
      }
    }

    return { takes: serverTakes, votes: mergedVotes };
  } catch {
    return { takes: fallbackTakes, votes: fallbackVotes };
  }
}

export async function voteHotTakeServer(
  takeId: string,
  choice: TakeChoice,
): Promise<{
  agreeVotes: number;
  capVotes: number;
  agreePct: number;
  matchedMajority: boolean;
  alreadyVoted: boolean;
} | null> {
  try {
    const { data, error } = await supabase.rpc('vote_arena_hot_take', {
      p_take_id: takeId,
      p_choice: choice,
    });
    if (error || !data) return null;
    return data as {
      agreeVotes: number;
      capVotes: number;
      agreePct: number;
      matchedMajority: boolean;
      alreadyVoted: boolean;
    };
  } catch {
    return null;
  }
}

export async function createCustomTakeServer(input: {
  uid: string;
  authorName: string;
  prompt: string;
  category: ArenaTake['category'];
}): Promise<ArenaTake> {
  const created: ArenaTake = {
    id: `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    prompt: input.prompt.trim().slice(0, 180),
    category: input.category,
    authorId: input.uid,
    authorName: input.authorName || 'Campus Student',
    agreeVotes: 1,
    capVotes: 0,
    isCommunity: true,
    createdAt: new Date().toISOString(),
  };

  saveCustomTake(created);

  if (input.uid && input.uid !== 'guest') {
    try {
      const { error } = await supabase.from('arena_hot_takes').insert({
        id: created.id,
        prompt: created.prompt,
        category: created.category,
        author_id: input.uid,
        author_name: created.authorName.slice(0, 80),
        agree_votes: 1,
        cap_votes: 0,
        is_community: true,
      });
      if (!error) {
        await supabase.from('arena_hot_take_votes').insert({
          take_id: created.id,
          user_id: input.uid,
          choice: 'agree',
        });
      }
    } catch {
      // Keep take locally if schema isn't applied yet
    }
  }

  return created;
}

// Subscribe to live Arena online presence + community Hot Take drops/votes via Supabase Realtime
export function subscribeArenaPresenceAndPulse(input: {
  uid: string;
  displayName: string;
  onOnlineCount: (count: number) => void;
  onRemoteTakeAdded?: (take: ArenaTake) => void;
  onRemoteTakeVote?: (payload: { takeId: string; choice: TakeChoice }) => void;
}) {
  const channel = supabase.channel('campusly_arena_live_v1', {
    config: { presence: { key: input.uid } },
  });

  channel
    .on('presence', { event: 'sync' }, () => {
      const state = channel.presenceState();
      const count = Object.keys(state).length;
      input.onOnlineCount(Math.max(1, count));
    })
    .on('broadcast', { event: 'take_added' }, ({ payload }) => {
      if (payload && typeof payload === 'object' && 'id' in payload && 'prompt' in payload) {
        input.onRemoteTakeAdded?.(payload as ArenaTake);
      }
    })
    .on('broadcast', { event: 'take_voted' }, ({ payload }) => {
      if (
        payload &&
        typeof payload === 'object' &&
        typeof (payload as { takeId?: unknown }).takeId === 'string' &&
        ((payload as { choice?: unknown }).choice === 'agree' ||
          (payload as { choice?: unknown }).choice === 'cap')
      ) {
        input.onRemoteTakeVote?.(payload as { takeId: string; choice: TakeChoice });
      }
    })
    .subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        await channel.track({
          uid: input.uid,
          name: input.displayName,
          joinedAt: Date.now(),
        });
      }
    });

  return {
    broadcastTakeAdded: (take: ArenaTake) => {
      void channel.send({ type: 'broadcast', event: 'take_added', payload: take });
    },
    broadcastTakeVote: (takeId: string, choice: TakeChoice) => {
      void channel.send({ type: 'broadcast', event: 'take_voted', payload: { takeId, choice } });
    },
    unsubscribe: () => {
      void supabase.removeChannel(channel);
    },
  };
}

export type QuickMatchMode = 'duel' | 'bolt_grid' | 'word_clash' | 'draw_guess';

function generateMatchRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i += 1) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

// Real-time Supabase Presence matchmaker so strangers/campus peers get paired automatically
export function subscribeArenaQuickMatch(input: {
  mode: QuickMatchMode;
  uid: string;
  displayName: string;
  onWaitingCount?: (count: number) => void;
  onMatched: (match: { roomCode: string; isHost: boolean; opponentName: string }) => void;
}) {
  const channel = supabase.channel(`campusly_quickmatch_${input.mode}_v1`, {
    config: { presence: { key: input.uid } },
  });
  let matched = false;

  channel
    .on('presence', { event: 'sync' }, () => {
      if (matched) return;
      const state = channel.presenceState();
      const entries = Object.entries(state)
        .map(([key, metas]) => ({
          uid: key,
          name: (metas as Array<{ name?: string }>)[0]?.name || 'Classmate',
        }))
        .sort((a, b) => a.uid.localeCompare(b.uid));

      input.onWaitingCount?.(entries.length);

      if (entries.length >= 2) {
        const host = entries[0];
        const guest = entries[1];
        if (host.uid === input.uid && guest.uid !== input.uid) {
          matched = true;
          const roomCode = generateMatchRoomCode();
          void channel.send({
            type: 'broadcast',
            event: 'quick_pair',
            payload: {
              hostUid: host.uid,
              hostName: host.name,
              guestUid: guest.uid,
              guestName: guest.name,
              roomCode,
            },
          });
          input.onMatched({
            roomCode,
            isHost: true,
            opponentName: guest.name,
          });
        }
      }
    })
    .on('broadcast', { event: 'quick_pair' }, ({ payload }) => {
      if (matched || !payload || typeof payload !== 'object') return;
      const p = payload as {
        hostUid?: string;
        hostName?: string;
        guestUid?: string;
        guestName?: string;
        roomCode?: string;
      };
      if (!p.roomCode) return;
      if (p.guestUid === input.uid) {
        matched = true;
        input.onMatched({
          roomCode: p.roomCode,
          isHost: false,
          opponentName: p.hostName || 'Classmate',
        });
      }
    })
    .subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        await channel.track({
          uid: input.uid,
          name: input.displayName,
          queuedAt: Date.now(),
        });
      }
    });

  return () => {
    void supabase.removeChannel(channel);
  };
}

// Expanded Trivia Bank (Tiered: warmup -> pro -> overdrive) + Procedural Math & Word Dash
const TRIVIA_BANK: BlitzQuestion[] = [
  {
    id: 'tr_1',
    tag: 'Tech',
    tier: 'warmup',
    prompt: 'Which HTTP status code means "Too Many Requests"?',
    options: ['403', '429', '502', '418'],
    correctIndex: 1,
  },
  {
    id: 'tr_2',
    tag: 'Tech',
    tier: 'warmup',
    prompt: 'What is the average time complexity of lookup in a hash table?',
    options: ['O(n)', 'O(log n)', 'O(1)', 'O(n log n)'],
    correctIndex: 2,
  },
  {
    id: 'tr_3',
    tag: 'Tech',
    tier: 'warmup',
    prompt: 'Which Git command safely combines another branch into your current branch?',
    options: ['git stash', 'git merge', 'git cherry', 'git blame'],
    correctIndex: 1,
  },
  {
    id: 'tr_4',
    tag: 'Campus',
    tier: 'warmup',
    prompt: 'In the Pomodoro technique, how long is one classic focus sprint?',
    options: ['15 minutes', '25 minutes', '40 minutes', '50 minutes'],
    correctIndex: 1,
  },
  {
    id: 'tr_5',
    tag: 'Tech',
    tier: 'warmup',
    prompt: 'Which data structure follows LIFO (Last In, First Out)?',
    options: ['Queue', 'Stack', 'Heap', 'Trie'],
    correctIndex: 1,
  },
  {
    id: 'tr_6',
    tag: 'Pop',
    tier: 'warmup',
    prompt: 'Which planet in our solar system has the shortest day (~10 hours)?',
    options: ['Mars', 'Mercury', 'Jupiter', 'Neptune'],
    correctIndex: 2,
  },
  {
    id: 'tr_7',
    tag: 'Tech',
    tier: 'warmup',
    prompt: 'What does CSS stand for?',
    options: [
      'Creative Style Syntax',
      'Cascading Style Sheets',
      'Computed Screen System',
      'Component Style Schema',
    ],
    correctIndex: 1,
  },
  {
    id: 'tr_8',
    tag: 'Campus',
    tier: 'pro',
    prompt: 'Which sleep stage is most tied to consolidating newly studied memories?',
    options: ['Micro-nap', 'REM & Deep Slow-Wave', 'Light Doze', 'Stage 1 only'],
    correctIndex: 1,
  },
  {
    id: 'tr_9',
    tag: 'Tech',
    tier: 'warmup',
    prompt: 'Which port number is standard for HTTPS traffic?',
    options: ['22', '80', '443', '3000'],
    correctIndex: 2,
  },
  {
    id: 'tr_10',
    tag: 'Pop',
    tier: 'pro',
    prompt: 'How many keys are on a standard full-size concert piano?',
    options: ['76', '84', '88', '92'],
    correctIndex: 2,
  },
  {
    id: 'tr_11',
    tag: 'Tech',
    tier: 'pro',
    prompt: 'Which sorting algorithm has O(n log n) worst-case guaranteed time?',
    options: ['Quick Sort', 'Bubble Sort', 'Merge Sort', 'Insertion Sort'],
    correctIndex: 2,
  },
  {
    id: 'tr_12',
    tag: 'Campus',
    tier: 'warmup',
    prompt: 'What study method forces recall by testing yourself before checking notes?',
    options: ['Active Recall', 'Color Coding', 'Skim Looping', 'Passive Audio'],
    correctIndex: 0,
  },
  {
    id: 'tr_13',
    tag: 'Tech',
    tier: 'pro',
    prompt: 'In TypeScript, which keyword defines a strict set of named values?',
    options: ['struct', 'enum', 'package', 'trait'],
    correctIndex: 1,
  },
  {
    id: 'tr_14',
    tag: 'Pop',
    tier: 'warmup',
    prompt: 'What is the chemical symbol for Gold?',
    options: ['Ag', 'Gd', 'Au', 'Go'],
    correctIndex: 2,
  },
  {
    id: 'tr_15',
    tag: 'Tech',
    tier: 'pro',
    prompt: 'Which command checks disk usage cleanly on Linux?',
    options: ['df -h', 'chmod 777', 'grep -r', 'curl -I'],
    correctIndex: 0,
  },
  {
    id: 'tr_16',
    tag: 'Pop',
    tier: 'pro',
    prompt: 'Which country invented espresso machines in 1884?',
    options: ['France', 'Italy', 'Colombia', 'Austria'],
    correctIndex: 1,
  },
  {
    id: 'tr_17',
    tag: 'Tech',
    tier: 'pro',
    prompt: 'In binary, what decimal value is 10110?',
    options: ['18', '20', '22', '26'],
    correctIndex: 2,
  },
  {
    id: 'tr_18',
    tag: 'Campus',
    tier: 'warmup',
    prompt: 'What does GPA stand for?',
    options: [
      'General Placement Average',
      'Grade Point Average',
      'Guided Performance Assessment',
      'Graduate Progress Audit',
    ],
    correctIndex: 1,
  },
  {
    id: 'tr_19',
    tag: 'Tech',
    tier: 'overdrive',
    prompt: 'What does ACID stand for in database transactions?',
    options: [
      'Atomicity, Consistency, Isolation, Durability',
      'Access, Caching, Indexing, Delivery',
      'Async, Concurrent, Immutable, Distributed',
      'Auth, Control, Integrity, Data',
    ],
    correctIndex: 0,
  },
  {
    id: 'tr_20',
    tag: 'Tech',
    tier: 'overdrive',
    prompt: 'Which HTTP method is defined as idempotent AND creates/replaces a resource?',
    options: ['POST', 'PUT', 'PATCH', 'CONNECT'],
    correctIndex: 1,
  },
  {
    id: 'tr_21',
    tag: 'Tech',
    tier: 'pro',
    prompt: 'Which tree traversal visits Left → Root → Right?',
    options: ['Pre-order', 'In-order', 'Post-order', 'Level-order'],
    correctIndex: 1,
  },
  {
    id: 'tr_22',
    tag: 'Pop',
    tier: 'pro',
    prompt: 'Which gas makes up roughly 78% of Earth’s atmosphere?',
    options: ['Oxygen', 'Argon', 'Nitrogen', 'Carbon Dioxide'],
    correctIndex: 2,
  },
  {
    id: 'tr_23',
    tag: 'Campus',
    tier: 'pro',
    prompt: 'What is the forgetting-curve study strategy of reviewing right before you forget?',
    options: ['Spaced Repetition', 'Massed Cramming', 'Dual Coding', 'Shadowing'],
    correctIndex: 0,
  },
  {
    id: 'tr_24',
    tag: 'Tech',
    tier: 'overdrive',
    prompt: 'In Big-O, what is the worst-case search complexity of a balanced AVL tree?',
    options: ['O(1)', 'O(log n)', 'O(n)', 'O(n log n)'],
    correctIndex: 1,
  },
  {
    id: 'tr_25',
    tag: 'Pop',
    tier: 'overdrive',
    prompt: 'Which year did the first iPhone launch?',
    options: ['2005', '2007', '2008', '2010'],
    correctIndex: 1,
  },
  {
    id: 'tr_26',
    tag: 'Tech',
    tier: 'pro',
    prompt: 'What does DNS translate into IP addresses?',
    options: ['Domain Names', 'MAC Addresses', 'TLS Certificates', 'Port Numbers'],
    correctIndex: 0,
  },
  {
    id: 'tr_27',
    tag: 'Campus',
    tier: 'overdrive',
    prompt: 'Which Feynman Technique step exposes gaps in your knowledge fastest?',
    options: [
      'Highlighting textbook chapters',
      'Explaining it in plain language to a beginner',
      'Copying lecture slides verbatim',
      'Listening at 2x speed',
    ],
    correctIndex: 1,
  },
  {
    id: 'tr_28',
    tag: 'Tech',
    tier: 'overdrive',
    prompt: 'Which SQL clause filters grouped aggregate rows AFTER GROUP BY?',
    options: ['WHERE', 'HAVING', 'DISTINCT', 'QUALIFY'],
    correctIndex: 1,
  },
  {
    id: 'tr_29',
    tag: 'Pop',
    tier: 'warmup',
    prompt: 'How many bits make up 1 byte?',
    options: ['4', '8', '16', '32'],
    correctIndex: 1,
  },
  {
    id: 'tr_30',
    tag: 'Tech',
    tier: 'overdrive',
    prompt: 'Which Web API enables two browsers to exchange media peer-to-peer?',
    options: ['WebGL', 'WebRTC', 'WebUSB', 'WebMIDI'],
    correctIndex: 1,
  },
];

const SCRAMBLE_WORDS: Array<{ word: string; clue: string; tier: 'warmup' | 'pro' | 'overdrive' }> = [
  { word: 'COFFEE', clue: 'Morning exam fuel', tier: 'warmup' },
  { word: 'CAMPUS', clue: 'Where quads & dorms live', tier: 'warmup' },
  { word: 'PYTHON', clue: 'Popular snake & language', tier: 'warmup' },
  { word: 'STREAK', clue: 'Don’t break it daily', tier: 'warmup' },
  { word: 'INTERN', clue: 'Summer tech role', tier: 'warmup' },
  { word: 'BINARY', clue: 'Just 0s and 1s', tier: 'warmup' },
  { word: 'SERVER', clue: 'Handles API requests', tier: 'pro' },
  { word: 'THESIS', clue: 'Final research paper', tier: 'pro' },
  { word: 'DEGREE', clue: 'Earned at graduation', tier: 'warmup' },
  { word: 'PUZZLE', clue: 'Brain teaser challenge', tier: 'warmup' },
  { word: 'SOCKET', clue: 'Real-time network bridge', tier: 'pro' },
  { word: 'MEMORY', clue: 'RAM holds this fast', tier: 'pro' },
  { word: 'KERNEL', clue: 'Core of an OS', tier: 'overdrive' },
  { word: 'VECTOR', clue: 'Direction & magnitude', tier: 'pro' },
  { word: 'DOCKER', clue: 'App container tool', tier: 'pro' },
  { word: 'MATRIX', clue: '2D grid of numbers', tier: 'pro' },
  { word: 'SYNTAX', clue: 'Code grammar rules', tier: 'pro' },
  { word: 'CURSOR', clue: 'DB pointer or text blinker', tier: 'overdrive' },
  { word: 'LAMBDA', clue: 'Anonymous function', tier: 'overdrive' },
  { word: 'ROUTER', clue: 'Directs network packets', tier: 'overdrive' },
  { word: 'QUARTZ', clue: 'Crystal in watches', tier: 'overdrive' },
  { word: 'CIPHER', clue: 'Secret encryption method', tier: 'overdrive' },
  { word: 'SPRINT', clue: 'Agile 2-week build cycle', tier: 'warmup' },
  { word: 'LIBRARY', clue: 'Silent finals sanctuary', tier: 'overdrive' },
];

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function getTierForDeckIndex(index: number): 'warmup' | 'pro' | 'overdrive' {
  if (index < 6) return 'warmup';
  if (index < 15) return 'pro';
  return 'overdrive';
}

function makeMathQuestion(index: number, tier: 'warmup' | 'pro' | 'overdrive'): BlitzQuestion {
  const mode = index % 3;
  let a = 0;
  let b = 0;
  let answer = 0;
  let op = '+';

  if (tier === 'warmup') {
    if (mode === 0) {
      a = 10 + Math.floor(Math.random() * 25);
      b = 9 + Math.floor(Math.random() * 22);
      answer = a + b;
      op = '+';
    } else if (mode === 1) {
      a = 35 + Math.floor(Math.random() * 35);
      b = 8 + Math.floor(Math.random() * 20);
      answer = a - b;
      op = '−';
    } else {
      a = 4 + Math.floor(Math.random() * 8);
      b = 3 + Math.floor(Math.random() * 7);
      answer = a * b;
      op = '×';
    }
  } else if (tier === 'pro') {
    if (mode === 0) {
      a = 24 + Math.floor(Math.random() * 64);
      b = 18 + Math.floor(Math.random() * 48);
      answer = a + b;
      op = '+';
    } else if (mode === 1) {
      a = 72 + Math.floor(Math.random() * 65);
      b = 19 + Math.floor(Math.random() * 42);
      answer = a - b;
      op = '−';
    } else {
      a = 7 + Math.floor(Math.random() * 11);
      b = 6 + Math.floor(Math.random() * 8);
      answer = a * b;
      op = '×';
    }
  } else {
    // Overdrive speed math
    if (mode === 0) {
      a = 68 + Math.floor(Math.random() * 95);
      b = 45 + Math.floor(Math.random() * 88);
      answer = a + b;
      op = '+';
    } else if (mode === 1) {
      a = 135 + Math.floor(Math.random() * 90);
      b = 47 + Math.floor(Math.random() * 62);
      answer = a - b;
      op = '−';
    } else {
      a = 12 + Math.floor(Math.random() * 11);
      b = 7 + Math.floor(Math.random() * 8);
      answer = a * b;
      op = '×';
    }
  }

  const distractors = new Set<number>([answer]);
  const offsets = [-12, -10, -6, -4, -2, -1, 1, 2, 4, 6, 10, 12];
  while (distractors.size < 4) {
    const delta = offsets[Math.floor(Math.random() * offsets.length)];
    const candidate = Math.max(1, answer + delta);
    distractors.add(candidate);
  }
  const options = shuffleArray(Array.from(distractors).map(String));
  return {
    id: `math_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 5)}`,
    tag: 'Speed Math',
    tier,
    prompt: `Quick solve: ${a} ${op} ${b} = ?`,
    options,
    correctIndex: options.indexOf(String(answer)),
  };
}

function makeWordQuestion(index: number, tier: 'warmup' | 'pro' | 'overdrive', usedWords: Set<string>): BlitzQuestion {
  const pool = SCRAMBLE_WORDS.filter((w) => w.tier === tier && !usedWords.has(w.word));
  const fallbackPool = SCRAMBLE_WORDS.filter((w) => !usedWords.has(w.word));
  const pickedList = pool.length > 0 ? pool : fallbackPool.length > 0 ? fallbackPool : SCRAMBLE_WORDS;
  const picked = pickedList[Math.floor(Math.random() * pickedList.length)];
  usedWords.add(picked.word);

  let scrambled = picked.word;
  for (let tries = 0; tries < 6 && scrambled === picked.word; tries += 1) {
    scrambled = shuffleArray(picked.word.split('')).join('');
  }
  const others = shuffleArray(SCRAMBLE_WORDS.filter((w) => w.word !== picked.word))
    .slice(0, 3)
    .map((w) => w.word);
  const options = shuffleArray([picked.word, ...others]);
  return {
    id: `word_${Date.now()}_${index}_${picked.word}`,
    tag: 'Word Dash',
    tier,
    prompt: `Unscramble "${scrambled}" (${picked.clue})`,
    options,
    correctIndex: options.indexOf(picked.word),
  };
}

export function generateBlitzDeck(count = 40, recentIds: string[] = []): BlitzQuestion[] {
  const recentSet = new Set(recentIds.slice(-18));
  const warmupPool = shuffleArray(TRIVIA_BANK.filter((q) => q.tier === 'warmup' && !recentSet.has(q.id)));
  const proPool = shuffleArray(TRIVIA_BANK.filter((q) => q.tier === 'pro' && !recentSet.has(q.id)));
  const overdrivePool = shuffleArray(
    TRIVIA_BANK.filter((q) => q.tier === 'overdrive' && !recentSet.has(q.id)),
  );
  const backupTrivia = shuffleArray(TRIVIA_BANK);
  const usedWords = new Set<string>();
  const deck: BlitzQuestion[] = [];

  for (let i = 0; i < count; i += 1) {
    const tier = getTierForDeckIndex(i);
    const kind = i % 3;

    if (kind === 0) {
      let picked: BlitzQuestion | undefined;
      if (tier === 'warmup') picked = warmupPool.pop() || proPool.pop();
      else if (tier === 'pro') picked = proPool.pop() || overdrivePool.pop() || warmupPool.pop();
      else picked = overdrivePool.pop() || proPool.pop();

      if (!picked) {
        picked = backupTrivia.find((q) => !deck.some((d) => d.id === q.id)) || makeMathQuestion(i, tier);
      }
      deck.push(picked);
    } else if (kind === 1) {
      deck.push(makeMathQuestion(i, tier));
    } else {
      deck.push(makeWordQuestion(i, tier, usedWords));
    }
  }
  return deck;
}
