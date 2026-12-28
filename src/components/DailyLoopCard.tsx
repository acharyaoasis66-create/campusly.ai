import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Dices,
  Flame,
  Gamepad2,
  Gift,
  Shield,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useAuth } from '../contexts/AuthContext';
import { hapticTap } from '../lib/haptics';
import {
  claimDailyMysteryCrate,
  getDailyRituals,
  getLoopLevelInfo,
  getMsUntilLocalMidnight,
  getTodaySparkQuestion,
  isCrateUnlocked,
  loadRetentionState,
  recordLoopAction,
  setEquippedTitle,
  spinDailyPrompt,
  subscribeRetentionState,
  toggleLoopSound,
  type CollectibleRarity,
  type LoopCollectible,
  type RetentionState,
} from '../lib/retentionLoop';
import type { ArenaMode } from '../services/arenaService';

type HubTab = 'rituals' | 'spark' | 'vault';

interface DailyLoopCardProps {
  onOpenArena?: (mode?: ArenaMode | 'leaderboard') => void;
  onStartPostWithPrompt?: (prompt: string) => void;
}

const CONFETTI_OFFSETS = [
  { x: -64, y: -58, r: -140, c: 'bg-[#FF5C35]' },
  { x: -42, y: -74, r: 90, c: 'bg-indigo-500' },
  { x: -16, y: -84, r: -60, c: 'bg-amber-400' },
  { x: 18, y: -80, r: 120, c: 'bg-emerald-500' },
  { x: 46, y: -70, r: -110, c: 'bg-violet-500' },
  { x: 68, y: -54, r: 160, c: 'bg-[#FF5C35]' },
  { x: -56, y: -26, r: 70, c: 'bg-amber-400' },
  { x: 58, y: -22, r: -85, c: 'bg-indigo-500' },
  { x: -28, y: -44, r: 140, c: 'bg-emerald-500' },
  { x: 30, y: -40, r: -130, c: 'bg-violet-500' },
];

function formatCountdown(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const h = String(Math.floor(sec / 3600)).padStart(2, '0');
  const m = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

function rarityLabelClass(rarity: CollectibleRarity): string {
  switch (rarity) {
    case 'mythic':
      return 'text-[#FF5C35] font-bold';
    case 'epic':
      return 'text-violet-600 dark:text-violet-400 font-bold';
    case 'rare':
      return 'text-indigo-600 dark:text-indigo-400 font-semibold';
    case 'common':
    default:
      return 'text-slate-500 dark:text-slate-400 font-semibold';
  }
}

export function DailyLoopCard({ onOpenArena, onStartPostWithPrompt }: DailyLoopCardProps) {
  const { profile } = useAuth();
  const uid = profile?.uid || 'guest';

  const [state, setState] = useState<RetentionState>(() => loadRetentionState(uid));
  const [expanded, setExpanded] = useState(false);
  const [tab, setTab] = useState<HubTab>('rituals');
  const [countdown, setCountdown] = useState(() => formatCountdown(getMsUntilLocalMidnight()));
  const [burstKey, setBurstKey] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [freshReward, setFreshReward] = useState<LoopCollectible | null>(null);
  const spinTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setState(loadRetentionState(uid));
    return subscribeRetentionState(uid, (next) => setState(next));
  }, [uid]);

  useEffect(() => {
    return () => {
      if (spinTimerRef.current !== null) {
        window.clearTimeout(spinTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      setCountdown(formatCountdown(getMsUntilLocalMidnight()));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const spark = useMemo(() => getTodaySparkQuestion(), []);
  const rituals = useMemo(() => getDailyRituals(state), [state]);
  const doneCount = rituals.filter((r) => r.done).length;
  const crateReady = isCrateUnlocked(state) && !state.crateClaimed;
  const levelInfo = useMemo(() => getLoopLevelInfo(state.totalXp), [state.totalXp]);
  const equippedTitle = useMemo(
    () => state.collectibles.find((c) => c.id === state.equippedTitleId) || null,
    [state.collectibles, state.equippedTitleId],
  );

  const hasCoralAura = state.collectibles.some((c) => c.id === 'aura-coral-spark');
  const hasIndigoAura = state.collectibles.some((c) => c.id === 'aura-midnight-indigo');
  const auraBorder = hasCoralAura
    ? 'ring-1 ring-[#FF5C35]/35'
    : hasIndigoAura
      ? 'ring-1 ring-indigo-500/35'
      : '';

  const ringCircumference = 2 * Math.PI * 16;
  const ringOffset = ringCircumference * (1 - doneCount / rituals.length);

  const handleOpenCrate = () => {
    if (!crateReady) {
      setExpanded(true);
      setTab('rituals');
      return;
    }
    const { state: next, reward } = claimDailyMysteryCrate(uid);
    setState(next);
    setFreshReward(reward);
    setBurstKey((k) => k + 1);
    setExpanded(true);
    setTab('rituals');
  };

  const handleSparkVote = (choice: 'a' | 'b') => {
    if (state.dailySparkChoice) return;
    const next = recordLoopAction(uid, 'spark', {
      sparkChoice: choice,
      customLabel: choice === 'a' ? spark.optionA : spark.optionB,
    });
    setState(next);
  };

  const handleSpin = () => {
    if (spinning || state.dailySpinUsed) return;
    hapticTap('medium');
    setSpinning(true);
    if (spinTimerRef.current !== null) {
      window.clearTimeout(spinTimerRef.current);
    }
    spinTimerRef.current = window.setTimeout(() => {
      spinTimerRef.current = null;
      const { state: next } = spinDailyPrompt(uid);
      setState(next);
      setSpinning(false);
    }, 520);
  };

  const handleShareTake = () => {
    const picked = state.dailySparkChoice === 'a' ? spark.optionA : spark.optionB;
    const draft = `Today's Campus Spark: "${spark.prompt}"\nMy pick: ${picked}.\n\nChange my mind in the comments.`;
    onStartPostWithPrompt?.(draft);
  };

  return (
    <section
      aria-label="Daily campus streak and rewards"
      className={`campus-card rounded-[24px] overflow-hidden relative transition-shadow ${auraBorder}`}
    >
      {/* Always-visible compact thumb-friendly strip */}
      <div className="px-3.5 sm:px-4 py-3 flex items-center justify-between gap-2.5">
        <button
          type="button"
          onClick={() => {
            hapticTap('light');
            setExpanded((v) => !v);
          }}
          className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer group"
        >
          {/* SVG Ritual Progress Ring + Flame */}
          <div className="relative w-10 h-10 shrink-0 flex items-center justify-center">
            <svg className="w-10 h-10 -rotate-90" viewBox="0 0 40 40" aria-hidden="true">
              <circle
                cx="20"
                cy="20"
                r="16"
                fill="none"
                strokeWidth="3"
                className="stroke-slate-200/80 dark:stroke-slate-800"
              />
              <circle
                cx="20"
                cy="20"
                r="16"
                fill="none"
                strokeWidth="3"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringOffset}
                className="stroke-[#FF5C35] transition-all duration-300"
              />
            </svg>
            <Flame className="w-4 h-4 text-[#FF5C35] absolute" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[13px] font-extrabold text-[#0F172A] dark:text-white tabular-nums whitespace-nowrap">
                {state.streakDays}-day streak
              </span>
              {equippedTitle && (
                <>
                  <span className="text-slate-300 dark:text-slate-600 hidden sm:inline" aria-hidden="true">
                    ·
                  </span>
                  <span className="hidden sm:inline text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 truncate">
                    {equippedTitle.title}
                  </span>
                </>
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
              {doneCount}/3 rituals · Lv {levelInfo.level} · {state.todayXp} XP today
              {state.freezeShields > 0 ? ` · ${state.freezeShields} shield` : ''}
            </p>
          </div>
        </button>

        {/* Right Quick Action: Glowing Crate button when unlocked, else expand */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleOpenCrate}
            className={`min-h-[40px] px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-transform active:scale-95 ${
              crateReady
                ? 'bg-gradient-to-r from-[#FF5C35] to-amber-500 text-white shadow-md shadow-[#FF5C35]/25'
                : state.crateClaimed
                  ? 'bg-slate-100 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400'
                  : 'bg-[#EEF2FF] dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
            }`}
          >
            <Gift className="w-3.5 h-3.5 shrink-0" />
            <span>
              {crateReady ? 'Open Crate' : state.crateClaimed ? 'Opened' : `${doneCount}/3`}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              hapticTap('light');
              setExpanded((v) => !v);
            }}
            aria-label={expanded ? 'Collapse daily loop' : 'Expand daily loop'}
            className="min-h-[40px] min-w-[36px] rounded-xl text-slate-500 hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.06] flex items-center justify-center cursor-pointer"
          >
            {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Expandable interactive hub */}
      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            key="loop-body"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden border-t border-slate-900/[0.06] dark:border-white/[0.07]"
          >
            <div className="p-4 space-y-4">
              {/* Segmented controls + reset timer + mute */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-slate-900/70">
                  {(
                    [
                      { id: 'rituals', label: 'Rituals' },
                      { id: 'spark', label: 'Daily Spark' },
                      { id: 'vault', label: `Vault (${state.collectibles.length})` },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        hapticTap('light');
                        setTab(item.id);
                      }}
                      className={`px-3 py-1.5 min-h-[34px] rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                        tab === item.id
                          ? 'bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Reset {countdown}</span>
                  <button
                    type="button"
                    onClick={() => setState(toggleLoopSound(uid))}
                    aria-label={state.soundEnabled ? 'Mute reward chimes' : 'Enable reward chimes'}
                    className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-pointer"
                  >
                    {state.soundEnabled ? (
                      <Volume2 className="w-3.5 h-3.5" />
                    ) : (
                      <VolumeX className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              {/* TAB 1: RITUALS + MYSTERY CRATE */}
              {tab === 'rituals' && (
                <div className="space-y-3">
                  <div className="divide-y divide-slate-900/[0.06] dark:divide-white/[0.07]">
                    {rituals.map((r) => (
                      <div key={r.id} className="py-2.5 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                              r.done
                                ? 'bg-emerald-500 text-white'
                                : 'border border-slate-300 dark:border-slate-700 text-slate-400'
                            }`}
                          >
                            {r.done ? (
                              <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                            ) : (
                              <span className="text-[10px] font-bold tabular-nums">
                                {r.progress}/{r.target}
                              </span>
                            )}
                          </span>
                          <div className="min-w-0">
                            <p
                              className={`text-xs font-semibold truncate ${
                                r.done
                                  ? 'text-slate-400 dark:text-slate-500 line-through'
                                  : 'text-[#0F172A] dark:text-white'
                              }`}
                            >
                              {r.label}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {r.detail}
                            </p>
                          </div>
                        </div>
                        <span className="text-[11px] font-mono font-semibold text-indigo-600 dark:text-indigo-400 tabular-nums shrink-0">
                          +{r.xpBonus} XP
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* Mystery Crate Reveal Stage */}
                  <div className="relative rounded-2xl bg-slate-50/90 dark:bg-slate-900/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 overflow-hidden">
                    {burstKey > 0 && (
                      <div
                        key={burstKey}
                        aria-hidden="true"
                        className="absolute inset-0 pointer-events-none flex items-center justify-center"
                      >
                        {CONFETTI_OFFSETS.map((p, idx) => (
                          <motion.span
                            key={idx}
                            initial={{ x: 0, y: 0, scale: 1, opacity: 1, rotate: 0 }}
                            animate={{ x: p.x, y: p.y, scale: 0.7, opacity: 0, rotate: p.r }}
                            transition={{ duration: 0.85, ease: [0.16, 1, 0.3, 1] }}
                            className={`w-2 h-2 rounded-sm ${p.c}`}
                          />
                        ))}
                      </div>
                    )}

                    <div className="space-y-0.5 min-w-0 relative z-10">
                      {freshReward || (state.crateClaimed && state.lastCrateReward) ? (
                        <>
                          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            Today&apos;s crate unlocked ·{' '}
                            <span className={rarityLabelClass((freshReward || state.lastCrateReward)!.rarity)}>
                              {(freshReward || state.lastCrateReward)!.rarity}
                            </span>
                          </p>
                          <p className="text-sm font-extrabold text-[#0F172A] dark:text-white">
                            {(freshReward || state.lastCrateReward)!.title}
                          </p>
                          <p className="text-[11px] text-slate-600 dark:text-slate-300">
                            {(freshReward || state.lastCrateReward)!.description}
                          </p>
                        </>
                      ) : crateReady ? (
                        <>
                          <p className="text-sm font-extrabold text-[#0F172A] dark:text-white">
                            Your Mystery Crate is unlocked
                          </p>
                          <p className="text-[11px] text-slate-600 dark:text-slate-300">
                            Crack it open for a random title, aura frame, or bonus streak shield.
                          </p>
                        </>
                      ) : (
                        <>
                          <p className="text-xs font-bold text-[#0F172A] dark:text-white">
                            Daily Mystery Crate
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Finish all 3 rituals (or hit 100 XP today) to roll a rare campus drop.
                          </p>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0 relative z-10">
                      {crateReady ? (
                        <button
                          type="button"
                          onClick={handleOpenCrate}
                          className="min-h-[40px] px-4 rounded-xl bg-gradient-to-r from-[#FF5C35] to-amber-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer active:scale-95 transition-transform"
                        >
                          <Gift className="w-3.5 h-3.5" />
                          Crack Open
                        </button>
                      ) : !state.crateClaimed ? (
                        <button
                          type="button"
                          onClick={() => setTab('spark')}
                          className="min-h-[40px] px-3.5 rounded-xl bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] text-xs font-bold cursor-pointer whitespace-nowrap"
                        >
                          Vote Spark
                        </button>
                      ) : onOpenArena ? (
                        <button
                          type="button"
                          onClick={() => onOpenArena('pulse')}
                          className="min-h-[40px] px-3.5 rounded-xl bg-[#EEF2FF] dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <Gamepad2 className="w-3.5 h-3.5" />
                          Play Arena
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: DAILY SPARK + LUCKY SPIN */}
              {tab === 'spark' && (
                <div className="space-y-4">
                  <div className="space-y-2.5">
                    <p className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                      {spark.tag} · Pick your side
                    </p>
                    <h3 className="text-sm font-extrabold text-[#0F172A] dark:text-white leading-snug">
                      {spark.prompt}
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {(['a', 'b'] as const).map((choice) => {
                        const text = choice === 'a' ? spark.optionA : spark.optionB;
                        const picked = state.dailySparkChoice === choice;
                        const dimmed = state.dailySparkChoice !== null && !picked;
                        return (
                          <button
                            key={choice}
                            type="button"
                            onClick={() => handleSparkVote(choice)}
                            disabled={state.dailySparkChoice !== null}
                            className={`min-h-[46px] px-3.5 py-2.5 rounded-2xl text-left text-xs font-semibold transition-all flex items-center justify-between gap-2 cursor-pointer disabled:cursor-default ${
                              picked
                                ? 'bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] shadow-sm'
                                : dimmed
                                  ? 'bg-slate-100/70 dark:bg-slate-900/50 text-slate-400 dark:text-slate-500'
                                  : 'bg-slate-100 dark:bg-slate-800/80 text-[#0F172A] dark:text-white hover:bg-indigo-50 dark:hover:bg-indigo-500/15'
                            }`}
                          >
                            <span>{text}</span>
                            {picked && <Check className="w-4 h-4 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>

                    {state.dailySparkChoice && (
                      <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          Locked in! Start a debate with real classmates.
                        </span>
                        <div className="flex items-center gap-2">
                          {onStartPostWithPrompt && (
                            <button
                              type="button"
                              onClick={handleShareTake}
                              className="min-h-[34px] px-3 rounded-xl campus-btn-primary text-xs font-semibold cursor-pointer whitespace-nowrap"
                            >
                              Post My Take
                            </button>
                          )}
                          {onOpenArena && (
                            <button
                              type="button"
                              onClick={() => onOpenArena('hot_takes')}
                              className="min-h-[34px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-[#0F172A] dark:text-white cursor-pointer whitespace-nowrap"
                            >
                              More Hot Takes
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Daily Lucky Prompt Spin */}
                  <div className="pt-3 border-t border-slate-900/[0.06] dark:border-white/[0.07] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                      <p className="text-xs font-bold text-[#0F172A] dark:text-white flex items-center gap-1.5">
                        <Dices className="w-3.5 h-3.5 text-[#FF5C35]" />
                        {state.dailySpinResult ? state.dailySpinResult.label : 'Daily Lucky Spin'}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {state.dailySpinResult
                          ? state.dailySpinResult.detail
                          : 'Spin once daily for bonus XP or a viral campus dare.'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {!state.dailySpinUsed ? (
                        <button
                          type="button"
                          onClick={handleSpin}
                          disabled={spinning}
                          className="min-h-[38px] px-4 rounded-xl bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          <Dices className={`w-3.5 h-3.5 ${spinning ? 'animate-spin' : ''}`} />
                          {spinning ? 'Spinning...' : 'Spin Now'}
                        </button>
                      ) : state.dailySpinResult?.prompt && onStartPostWithPrompt ? (
                        <button
                          type="button"
                          onClick={() => onStartPostWithPrompt(state.dailySpinResult!.prompt!)}
                          className="min-h-[38px] px-3.5 rounded-xl bg-[#FF5C35] text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                        >
                          Use Prompt
                        </button>
                      ) : (
                        <span className="text-[11px] font-medium text-slate-400">Spun today</span>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: VAULT (Level, Freeze Shields, Unlocked Titles) */}
              {tab === 'vault' && (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-[#0F172A] dark:text-white flex items-center gap-1.5">
                        <Trophy className="w-3.5 h-3.5 text-amber-500" />
                        Level {levelInfo.level} · {levelInfo.title}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {state.totalXp} / {levelInfo.nextMin} XP
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-indigo-600 to-[#FF5C35] transition-all duration-300"
                        style={{ width: `${levelInfo.pct}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      Best streak: {state.bestStreak} days · Freeze shields:{' '}
                      <span className="inline-flex items-center gap-0.5 font-semibold text-indigo-600 dark:text-indigo-400">
                        <Shield className="w-3 h-3" /> {state.freezeShields}
                      </span>{' '}
                      (earn +1 every 3-day streak)
                    </p>
                  </div>

                  {state.collectibles.length === 0 ? (
                    <div className="rounded-2xl bg-slate-50 dark:bg-slate-900/60 p-4 text-center space-y-1">
                      <Sparkles className="w-5 h-5 text-slate-400 mx-auto" />
                      <p className="text-xs font-semibold text-[#0F172A] dark:text-white">
                        Your vault is empty
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Finish 3 rituals today to crack open your first Mystery Crate.
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-900/[0.06] dark:divide-white/[0.07]">
                      {state.collectibles.map((item) => {
                        const isEquipped = item.id === state.equippedTitleId;
                        return (
                          <div
                            key={item.id}
                            className="py-2.5 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[#0F172A] dark:text-white truncate">
                                {item.title}{' '}
                                <span className={`text-[10.5px] ml-1 ${rarityLabelClass(item.rarity)}`}>
                                  {item.rarity}
                                </span>
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                {item.description}
                              </p>
                            </div>
                            {item.kind === 'title' && (
                              <button
                                type="button"
                                onClick={() =>
                                  setState(setEquippedTitle(uid, isEquipped ? null : item.id))
                                }
                                className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold shrink-0 cursor-pointer ${
                                  isEquipped
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                                }`}
                              >
                                {isEquipped ? 'Equipped' : 'Equip'}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
