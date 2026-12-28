/**
 * Campusly Daily Loop — Client-side retention, streak, combo, daily spark,
 * and Mystery Crate reward engine.
 *
 * Persists per authenticated user in localStorage with zero backend migrations
 * and zero fake users/stats. Emits real-time events for instant XP/combo toasts
 * and celebrates milestones through Pip + subtle haptics/audio.
 */
import { hapticTap } from './haptics';
import { emitPipEvent } from './pipEvents';

export type LoopActionType =
  | 'react'
  | 'save'
  | 'post'
  | 'comment'
  | 'vote'
  | 'spark'
  | 'arena'
  | 'spin'
  | 'crate';

export type CollectibleRarity = 'common' | 'rare' | 'epic' | 'mythic';

export interface LoopCollectible {
  id: string;
  title: string;
  kind: 'title' | 'perk' | 'aura';
  rarity: CollectibleRarity;
  description: string;
  unlockedAt: string;
}

export interface DailySparkQuestion {
  id: string;
  prompt: string;
  optionA: string;
  optionB: string;
  tag: string;
}

export interface DailyRitualStatus {
  id: 'engage' | 'spark' | 'create_or_play';
  label: string;
  detail: string;
  progress: number;
  target: number;
  done: boolean;
  xpBonus: number;
}

export interface RetentionState {
  version: 1;
  streakDays: number;
  bestStreak: number;
  freezeShields: number;
  lastActiveDay: string;
  lastFreezeGrantStreak: number;
  totalXp: number;
  dayKey: string;
  todayXp: number;
  todayCounts: {
    react: number;
    save: number;
    post: number;
    comment: number;
    vote: number;
    spark: number;
    arena: number;
  };
  dailySparkChoice: 'a' | 'b' | null;
  dailySpinUsed: boolean;
  dailySpinResult: { label: string; detail: string; xp: number; prompt?: string } | null;
  crateClaimed: boolean;
  lastCrateReward: LoopCollectible | null;
  equippedTitleId: string | null;
  collectibles: LoopCollectible[];
  soundEnabled: boolean;
}

export interface RetentionToastEvent {
  id: number;
  xp: number;
  combo: number;
  label: string;
  sublabel?: string;
  tone: 'xp' | 'combo' | 'milestone' | 'crate' | 'streak';
}

export const DAILY_SPARK_QUESTIONS: DailySparkQuestion[] = [
  {
    id: 'spark-canteen',
    prompt: 'One has to vanish from campus forever:',
    optionA: '8 AM lectures',
    optionB: 'Surprise viva tests',
    tag: 'Campus Debate',
  },
  {
    id: 'spark-wifi',
    prompt: 'Instant power for finals week:',
    optionA: 'Zero-sleep energy',
    optionB: 'Photographic memory for 24h',
    tag: 'Finals',
  },
  {
    id: 'spark-group',
    prompt: 'Worse group-project betrayal:',
    optionA: '"I will do the slides" ghoster',
    optionB: 'Rewrites everything at 2 AM',
    tag: 'Group Work',
  },
  {
    id: 'spark-seat',
    prompt: 'Best lecture hall survival seat:',
    optionA: 'Back row next to outlet',
    optionB: 'Window middle, invisible zone',
    tag: 'Classroom',
  },
  {
    id: 'spark-deadline',
    prompt: 'Your real submission style:',
    optionA: '11:58 PM adrenaline rush',
    optionB: 'Done early, anxious anyway',
    tag: 'Deadlines',
  },
  {
    id: 'spark-money',
    prompt: 'Free ₹5,000 campus voucher:',
    optionA: 'Unlimited canteen coffee',
    optionB: 'No attendance rule for a month',
    tag: 'Would You Rather',
  },
  {
    id: 'spark-friend',
    prompt: 'Who are you in your squad?',
    optionA: 'The notes supplier',
    optionB: 'The "let us skip today" voice',
    tag: 'Squad Check',
  },
  {
    id: 'spark-exam',
    prompt: 'Walking out of a tough exam:',
    optionA: 'Compare every single answer',
    optionB: 'Delete subject from memory',
    tag: 'Exams',
  },
  {
    id: 'spark-hostel',
    prompt: 'Peak late-night campus moment:',
    optionA: '3 AM Maggi & chaos talk',
    optionB: 'Roof walk with lo-fi playlist',
    tag: 'Night Life',
  },
  {
    id: 'spark-career',
    prompt: 'Pick one guaranteed offer:',
    optionA: 'Remote startup + wild growth',
    optionB: 'Big brand + chill 9-to-5',
    tag: 'Future',
  },
  {
    id: 'spark-prof',
    prompt: 'Instant green flag in a professor:',
    optionA: 'Ends class 15 mins early',
    optionB: 'Uploads exact exam pattern',
    tag: 'Campus Life',
  },
  {
    id: 'spark-fest',
    prompt: 'Best part of college fest:',
    optionA: 'Concert night energy',
    optionB: 'Free food & random drama',
    tag: 'Fest',
  },
  {
    id: 'spark-text',
    prompt: 'Most terrifying campus text:',
    optionA: '"We need to talk about the lab"',
    optionB: '"Attendance sheet just went out"',
    tag: 'Real Talk',
  },
  {
    id: 'spark-skill',
    prompt: 'Pick a campus superpower:',
    optionA: 'Always find empty study seat',
    optionB: 'Auto-know who is free to hang',
    tag: 'Superpower',
  },
];

const CRATE_POOL: Array<Omit<LoopCollectible, 'unlockedAt'>> = [
  {
    id: 'title-early-bird',
    title: 'First-Row Menace',
    kind: 'title',
    rarity: 'common',
    description: 'Always shows up before the campus wakes up.',
  },
  {
    id: 'title-canteen-regular',
    title: 'Canteen Diplomat',
    kind: 'title',
    rarity: 'common',
    description: 'Knows every table, shortcut, and iced coffee hack.',
  },
  {
    id: 'title-chai-tactician',
    title: 'Chai Tactician',
    kind: 'title',
    rarity: 'common',
    description: 'Turns a 10-minute break into a two-hour debrief.',
  },
  {
    id: 'title-night-owl',
    title: '2 AM Architect',
    kind: 'title',
    rarity: 'rare',
    description: 'Peaks when library lights start humming.',
  },
  {
    id: 'title-plot-twist',
    title: 'Plot Twist Starter',
    kind: 'title',
    rarity: 'rare',
    description: 'Drops takes that split the whole group chat.',
  },
  {
    id: 'aura-coral-spark',
    title: 'Coral Flare Aura',
    kind: 'aura',
    rarity: 'rare',
    description: 'Warm campus spark glow on your Daily Loop card.',
  },
  {
    id: 'title-arena-hunter',
    title: 'Arena Menace',
    kind: 'title',
    rarity: 'epic',
    description: 'Refuses to lose a single Campus Arena streak.',
  },
  {
    id: 'aura-midnight-indigo',
    title: 'Midnight Indigo Frame',
    kind: 'aura',
    rarity: 'epic',
    description: 'Deep electric ring unlocked by dedicated grinders.',
  },
  {
    id: 'perk-extra-shield',
    title: 'Bonus Streak Shield',
    kind: 'perk',
    rarity: 'epic',
    description: 'Grants +1 Streak Freeze shield to guard your run.',
  },
  {
    id: 'title-quad-legend',
    title: 'Quad Legend',
    kind: 'title',
    rarity: 'mythic',
    description: 'Mythic campus status. Everyone sees the flame.',
  },
  {
    id: 'title-campus-icon',
    title: 'Unstoppable Icon',
    kind: 'title',
    rarity: 'mythic',
    description: 'Mythic drop earned from completing the Daily Loop.',
  },
];

const SPIN_OUTCOMES: Array<{ label: string; detail: string; xp: number; prompt?: string }> = [
  {
    label: '+35 Bonus XP',
    detail: 'Jackpot surge added straight to your Loop level.',
    xp: 35,
  },
  {
    label: 'Hot Take Dare',
    detail: 'Post your wildest harmless campus food opinion.',
    xp: 20,
    prompt: 'Unpopular campus opinion: the best snack spot near campus is actually...',
  },
  {
    label: 'Squad Callout',
    detail: 'Tag someone who owes you coffee after this week.',
    xp: 20,
    prompt: 'Public reminder to my squad: who still owes me chai this week?',
  },
  {
    label: 'Study Confession',
    detail: 'Admit the longest you stared at one slide.',
    xp: 20,
    prompt: 'Be honest: what is the longest you have stared at a single lecture slide without absorbing one word?',
  },
  {
    label: '+25 Focus Boost',
    detail: 'Momentum locked. Keep the combo alive!',
    xp: 25,
  },
  {
    label: 'Late Night Prompt',
    detail: 'Ask campus what song is looping in their head.',
    xp: 20,
    prompt: 'Campus check: drop the ONE song stuck in your head right now.',
  },
];

const LEVEL_THRESHOLDS = [
  { level: 1, min: 0, title: 'Fresh Face' },
  { level: 2, min: 100, title: 'Regular' },
  { level: 3, min: 260, title: 'Spark Starter' },
  { level: 4, min: 480, title: 'Campus Pulse' },
  { level: 5, min: 780, title: 'Main Character' },
  { level: 6, min: 1180, title: 'Quad Icon' },
  { level: 7, min: 1700, title: 'Mythic Legend' },
];

const STORAGE_PREFIX = 'campusly_daily_loop_v1_';
const TOAST_EVENT = 'campusly:retention-toast';
const STATE_EVENT = 'campusly:retention-state';
const COMBO_WINDOW_MS = 18_000;

let comboCounter = 0;
let lastComboTime = 0;
let toastSeq = 0;

function todayKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function dayDiff(olderKey: string, newerKey: string): number {
  if (!olderKey) return 999;
  const a = new Date(`${olderKey}T00:00:00`);
  const b = new Date(`${newerKey}T00:00:00`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 999;
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

export function getTodaySparkQuestion(now = new Date()): DailySparkQuestion {
  const start = new Date(now.getFullYear(), 0, 0);
  const diff = now.getTime() - start.getTime();
  const dayOfYear = Math.floor(diff / 86_400_000);
  return DAILY_SPARK_QUESTIONS[Math.abs(dayOfYear) % DAILY_SPARK_QUESTIONS.length];
}

export function getMsUntilLocalMidnight(now = new Date()): number {
  const next = new Date(now);
  next.setHours(24, 0, 0, 0);
  return Math.max(0, next.getTime() - now.getTime());
}

export function getLoopLevelInfo(totalXp: number) {
  let current = LEVEL_THRESHOLDS[0];
  let next = LEVEL_THRESHOLDS[1];
  for (let i = 0; i < LEVEL_THRESHOLDS.length; i += 1) {
    if (totalXp >= LEVEL_THRESHOLDS[i].min) {
      current = LEVEL_THRESHOLDS[i];
      next = LEVEL_THRESHOLDS[i + 1] || {
        level: current.level + 1,
        min: current.min + 600,
        title: 'Immortal Campus',
      };
    }
  }
  const span = Math.max(1, next.min - current.min);
  const into = Math.max(0, totalXp - current.min);
  return {
    level: current.level,
    title: current.title,
    nextMin: next.min,
    xpInto: into,
    xpSpan: span,
    pct: Math.min(100, Math.round((into / span) * 100)),
  };
}

function emptyCounts() {
  return {
    react: 0,
    save: 0,
    post: 0,
    comment: 0,
    vote: 0,
    spark: 0,
    arena: 0,
  };
}

function createInitialState(day = todayKey()): RetentionState {
  return {
    version: 1,
    streakDays: 1,
    bestStreak: 1,
    freezeShields: 1, // Welcome shield so day-1 users feel invested immediately
    lastActiveDay: day,
    lastFreezeGrantStreak: 0,
    totalXp: 0,
    dayKey: day,
    todayXp: 0,
    todayCounts: emptyCounts(),
    dailySparkChoice: null,
    dailySpinUsed: false,
    dailySpinResult: null,
    crateClaimed: false,
    lastCrateReward: null,
    equippedTitleId: null,
    collectibles: [],
    soundEnabled: true,
  };
}

function storageKey(uid: string): string {
  return `${STORAGE_PREFIX}${uid || 'guest'}`;
}

export function loadRetentionState(uid: string): RetentionState {
  const today = todayKey();
  if (typeof window === 'undefined') return createInitialState(today);
  try {
    const raw = window.localStorage.getItem(storageKey(uid));
    if (!raw) {
      const fresh = createInitialState(today);
      window.localStorage.setItem(storageKey(uid), JSON.stringify(fresh));
      return fresh;
    }
    const parsed = JSON.parse(raw) as Partial<RetentionState>;
    const base: RetentionState = {
      ...createInitialState(today),
      ...parsed,
      todayCounts: {
        ...emptyCounts(),
        ...(parsed.todayCounts || {}),
      },
      collectibles: Array.isArray(parsed.collectibles) ? parsed.collectibles : [],
    };

    // Roll over daily counters and calculate real streak / freeze shield protection
    if (base.dayKey !== today) {
      const gap = dayDiff(base.lastActiveDay, today);
      if (gap === 1) {
        base.streakDays = Math.max(1, base.streakDays + 1);
      } else if (gap === 2 && base.freezeShields > 0) {
        base.freezeShields -= 1;
        base.streakDays = Math.max(1, base.streakDays + 1);
        emitToast({
          id: ++toastSeq,
          xp: 0,
          combo: 0,
          label: 'Streak Saved!',
          sublabel: `Shield protected your ${base.streakDays}-day flame`,
          tone: 'streak',
        });
      } else if (gap > 1) {
        base.streakDays = 1;
      }

      if (base.streakDays > base.bestStreak) {
        base.bestStreak = base.streakDays;
      }
      if (
        base.streakDays > 0 &&
        base.streakDays % 3 === 0 &&
        base.lastFreezeGrantStreak !== base.streakDays &&
        base.freezeShields < 3
      ) {
        base.freezeShields += 1;
        base.lastFreezeGrantStreak = base.streakDays;
      }

      base.dayKey = today;
      base.lastActiveDay = today;
      base.todayXp = 0;
      base.todayCounts = emptyCounts();
      base.dailySparkChoice = null;
      base.dailySpinUsed = false;
      base.dailySpinResult = null;
      base.crateClaimed = false;
      saveRetentionState(uid, base, false);
    }

    return base;
  } catch {
    return createInitialState(today);
  }
}

function saveRetentionState(uid: string, state: RetentionState, notify = true): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey(uid), JSON.stringify(state));
  } catch {
    // Storage full / private mode
  }
  if (notify) {
    try {
      window.dispatchEvent(
        new CustomEvent(STATE_EVENT, { detail: { uid, state } }),
      );
    } catch {
      // Ignore
    }
  }
}

function emitToast(toast: RetentionToastEvent): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent<RetentionToastEvent>(TOAST_EVENT, { detail: toast }));
  } catch {
    // Ignore
  }
}

let sharedLoopAudioCtx: AudioContext | null = null;

function getLoopAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return null;
  try {
    if (!sharedLoopAudioCtx || sharedLoopAudioCtx.state === 'closed') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      sharedLoopAudioCtx = new AudioCtx();
    }
    if (sharedLoopAudioCtx.state === 'suspended') {
      void sharedLoopAudioCtx.resume().catch(() => {});
    }
    return sharedLoopAudioCtx;
  } catch {
    return null;
  }
}

export function playLoopChime(
  kind: 'xp' | 'combo' | 'crate' | 'complete',
  enabled: boolean,
): void {
  if (!enabled || typeof window === 'undefined') return;
  const ctx = getLoopAudioCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;

    const notes =
      kind === 'crate'
        ? [523.25, 659.25, 783.99, 1046.5]
        : kind === 'combo'
          ? [587.33, 880]
          : kind === 'complete'
            ? [440, 554.37, 659.25]
            : [659.25];

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = kind === 'crate' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.065);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.065);
      gain.gain.exponentialRampToValueAtTime(0.055, now + idx * 0.065 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.065 + 0.19);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.065);
      osc.stop(now + idx * 0.065 + 0.22);
    });
  } catch {
    // Ignore autoplay restrictions
  }
}

export function getDailyRituals(state: RetentionState): DailyRitualStatus[] {
  const engageCount = state.todayCounts.react + state.todayCounts.save + state.todayCounts.comment;
  const sparkDone = state.dailySparkChoice !== null || state.todayCounts.vote > 0;
  const createOrPlayCount = state.todayCounts.post + state.todayCounts.arena + state.todayCounts.comment;

  return [
    {
      id: 'engage',
      label: 'Warm up the feed',
      detail: 'React, save, or reply twice',
      progress: Math.min(2, engageCount),
      target: 2,
      done: engageCount >= 2,
      xpBonus: 25,
    },
    {
      id: 'spark',
      label: "Vote today's Spark",
      detail: 'Pick a side on the daily showdown',
      progress: sparkDone ? 1 : 0,
      target: 1,
      done: sparkDone,
      xpBonus: 20,
    },
    {
      id: 'create_or_play',
      label: 'Drop a post or play Arena',
      detail: 'Share a thought, comment, or match',
      progress: Math.min(1, createOrPlayCount),
      target: 1,
      done: createOrPlayCount >= 1,
      xpBonus: 30,
    },
  ];
}

export function isCrateUnlocked(state: RetentionState): boolean {
  const rituals = getDailyRituals(state);
  return rituals.every((r) => r.done) || state.todayXp >= 100;
}

const ACTION_XP: Record<LoopActionType, { base: number; label: string }> = {
  react: { base: 8, label: 'Nice vibe' },
  save: { base: 6, label: 'Saved for later' },
  comment: { base: 18, label: 'Conversation sparked' },
  post: { base: 28, label: 'Fresh drop' },
  vote: { base: 10, label: 'Vote locked' },
  spark: { base: 20, label: 'Daily Spark voted' },
  arena: { base: 22, label: 'Arena energy' },
  spin: { base: 20, label: 'Lucky Spin' },
  crate: { base: 40, label: 'Crate cracked' },
};

export function recordLoopAction(
  uid: string,
  action: LoopActionType,
  options?: { sparkChoice?: 'a' | 'b'; customLabel?: string; bonusXp?: number },
): RetentionState {
  const state = loadRetentionState(uid);
  const now = Date.now();
  const prevDoneCount = getDailyRituals(state).filter((r) => r.done).length;
  const wasCrateReady = isCrateUnlocked(state);
  const prevLevel = getLoopLevelInfo(state.totalXp).level;

  if (now - lastComboTime <= COMBO_WINDOW_MS && action !== 'crate') {
    comboCounter = Math.min(5, comboCounter + 1);
  } else {
    comboCounter = 1;
  }
  lastComboTime = now;

  const multiplier = comboCounter >= 4 ? 3 : comboCounter >= 2 ? 2 : 1;
  const meta = ACTION_XP[action];
  const rawXp = (options?.bonusXp ?? meta.base) * multiplier;

  // Update counters
  if (action === 'react') state.todayCounts.react += 1;
  if (action === 'save') state.todayCounts.save += 1;
  if (action === 'comment') state.todayCounts.comment += 1;
  if (action === 'post') state.todayCounts.post += 1;
  if (action === 'vote') state.todayCounts.vote += 1;
  if (action === 'spark') {
    state.todayCounts.spark += 1;
    if (options?.sparkChoice) state.dailySparkChoice = options.sparkChoice;
  }
  if (action === 'arena') state.todayCounts.arena += 1;

  state.totalXp += rawXp;
  state.todayXp += rawXp;

  const newDoneCount = getDailyRituals(state).filter((r) => r.done).length;
  const nowCrateReady = isCrateUnlocked(state);
  const newLevel = getLoopLevelInfo(state.totalXp).level;

  saveRetentionState(uid, state);

  if (action === 'post' || action === 'spark' || newDoneCount > prevDoneCount) {
    hapticTap('success');
  } else {
    hapticTap('light');
  }

  if (newLevel > prevLevel) {
    playLoopChime('complete', state.soundEnabled);
    emitToast({
      id: ++toastSeq,
      xp: rawXp,
      combo: multiplier,
      label: `Level ${newLevel} Unlocked!`,
      sublabel: getLoopLevelInfo(state.totalXp).title,
      tone: 'milestone',
    });
    emitPipEvent({ type: 'milestone', title: `Level ${newLevel}`, message: getLoopLevelInfo(state.totalXp).title });
  } else if (!wasCrateReady && nowCrateReady && !state.crateClaimed) {
    playLoopChime('crate', state.soundEnabled);
    emitToast({
      id: ++toastSeq,
      xp: rawXp,
      combo: multiplier,
      label: 'Mystery Crate Ready!',
      sublabel: 'Crack it open at the top of your feed',
      tone: 'crate',
    });
    emitPipEvent({ type: 'quest_complete', title: 'Daily Crate Ready!' });
  } else if (multiplier >= 2) {
    playLoopChime('combo', state.soundEnabled);
    emitToast({
      id: ++toastSeq,
      xp: rawXp,
      combo: multiplier,
      label: multiplier === 3 ? '3x On Fire' : '2x Combo',
      sublabel: options?.customLabel || meta.label,
      tone: 'combo',
    });
  } else {
    playLoopChime('xp', state.soundEnabled);
    emitToast({
      id: ++toastSeq,
      xp: rawXp,
      combo: 1,
      label: options?.customLabel || meta.label,
      tone: 'xp',
    });
  }

  return state;
}

export function spinDailyPrompt(uid: string): {
  state: RetentionState;
  result: { label: string; detail: string; xp: number; prompt?: string };
} {
  const state = loadRetentionState(uid);
  if (state.dailySpinUsed && state.dailySpinResult) {
    return { state, result: state.dailySpinResult };
  }
  const pick = SPIN_OUTCOMES[Math.floor(Math.random() * SPIN_OUTCOMES.length)];
  state.dailySpinUsed = true;
  state.dailySpinResult = pick;
  saveRetentionState(uid, state, false);
  const updated = recordLoopAction(uid, 'spin', {
    bonusXp: pick.xp,
    customLabel: pick.label,
  });
  return { state: updated, result: pick };
}

export function claimDailyMysteryCrate(uid: string): {
  state: RetentionState;
  reward: LoopCollectible | null;
} {
  const state = loadRetentionState(uid);
  if (!isCrateUnlocked(state) || state.crateClaimed) {
    return { state, reward: state.lastCrateReward };
  }

  // Weighted variable reward roll
  const roll = Math.random();
  const targetRarity: CollectibleRarity =
    roll > 0.93 ? 'mythic' : roll > 0.72 ? 'epic' : roll > 0.35 ? 'rare' : 'common';

  const ownedIds = new Set(state.collectibles.map((c) => c.id));
  const candidatesByRarity = CRATE_POOL.filter(
    (c) => c.rarity === targetRarity && !ownedIds.has(c.id),
  );
  const fallbackUnowned = CRATE_POOL.filter((c) => !ownedIds.has(c.id));
  const pool =
    candidatesByRarity.length > 0
      ? candidatesByRarity
      : fallbackUnowned.length > 0
        ? fallbackUnowned
        : CRATE_POOL;

  const picked = pool[Math.floor(Math.random() * pool.length)];
  const reward: LoopCollectible = {
    ...picked,
    unlockedAt: new Date().toISOString(),
  };

  if (reward.id === 'perk-extra-shield') {
    state.freezeShields = Math.min(5, state.freezeShields + 1);
  }
  if (!ownedIds.has(reward.id)) {
    state.collectibles = [reward, ...state.collectibles];
  }
  if (reward.kind === 'title' && !state.equippedTitleId) {
    state.equippedTitleId = reward.id;
  }

  state.crateClaimed = true;
  state.lastCrateReward = reward;
  state.totalXp += 40;
  state.todayXp += 40;

  saveRetentionState(uid, state);
  hapticTap('success');
  playLoopChime('crate', state.soundEnabled);
  emitToast({
    id: ++toastSeq,
    xp: 40,
    combo: 0,
    label: reward.title,
    sublabel: `${reward.rarity.toUpperCase()} drop added to Vault`,
    tone: 'crate',
  });
  emitPipEvent({ type: 'surprise', title: reward.title });

  return { state, reward };
}

export function setEquippedTitle(uid: string, titleId: string | null): RetentionState {
  const state = loadRetentionState(uid);
  state.equippedTitleId = titleId;
  saveRetentionState(uid, state);
  hapticTap('light');
  return state;
}

export function toggleLoopSound(uid: string): RetentionState {
  const state = loadRetentionState(uid);
  state.soundEnabled = !state.soundEnabled;
  saveRetentionState(uid, state);
  return state;
}

export function subscribeRetentionToasts(
  listener: (event: RetentionToastEvent) => void,
): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (e: Event) => {
    const custom = e as CustomEvent<RetentionToastEvent>;
    if (custom?.detail) listener(custom.detail);
  };
  window.addEventListener(TOAST_EVENT, handler);
  return () => window.removeEventListener(TOAST_EVENT, handler);
}

export function subscribeRetentionState(
  uid: string,
  listener: (state: RetentionState) => void,
): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (e: Event) => {
    const custom = e as CustomEvent<{ uid: string; state: RetentionState }>;
    if (custom?.detail && custom.detail.uid === uid) {
      listener(custom.detail.state);
    }
  };
  window.addEventListener(STATE_EVENT, handler);
  return () => window.removeEventListener(STATE_EVENT, handler);
}
