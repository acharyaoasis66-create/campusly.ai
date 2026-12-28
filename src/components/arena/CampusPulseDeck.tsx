import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDown,
  ArrowUp,
  Flame,
  Gamepad2,
  Maximize2,
  Minimize2,
  Sparkles,
  Swords,
  ThumbsDown,
  ThumbsUp,
  Zap,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { playArenaPop, playStreakLevelUp, playWrongBuzz } from '../../lib/arenaAudio';
import { useBackButtonClose } from '../../lib/backNavigation';
import { hapticTap } from '../../lib/haptics';
import {
  type ArenaMode,
  type ArenaStats,
  type ArenaTake,
  type BlitzQuestion,
  generateBlitzDeck,
  loadUserTakeVotes,
  saveUserTakeVote,
  type SubmitArenaRunResponse,
  submitArenaRunToServer,
  type TakeChoice,
  voteHotTakeServer,
} from '../../services/arenaService';

interface CampusPulseDeckProps {
  takes: ArenaTake[];
  stats: ArenaStats;
  onStatsUpdated: (next: ArenaStats) => void;
  onRunSubmitted?: (res: SubmitArenaRunResponse) => void;
  onBroadcastVote?: (takeId: string, choice: TakeChoice) => void;
  onLaunchMode?: (mode: ArenaMode) => void;
}

type PulseCardItem =
  | { id: string; kind: 'take'; take: ArenaTake }
  | { id: string; kind: 'quiz'; question: BlitzQuestion }
  | {
      id: string;
      kind: 'dilemma';
      prompt: string;
      optionA: string;
      optionB: string;
      baseVotesA: number;
      baseVotesB: number;
      tag: string;
    }
  | {
      id: string;
      kind: 'challenge';
      title: string;
      subtitle: string;
      targetMode: ArenaMode;
      ctaLabel: string;
    };

const CAMPUS_DILEMMAS: Array<{
  id: string;
  tag: string;
  prompt: string;
  optionA: string;
  optionB: string;
  baseVotesA: number;
  baseVotesB: number;
}> = [
  {
    id: 'dil_parking_8am',
    tag: 'Campus Dilemma',
    prompt: 'Pick one permanent semester perk:',
    optionA: 'Zero 8 AM classes forever',
    optionB: 'Front-row spot outside every building',
    baseVotesA: 248,
    baseVotesB: 112,
  },
  {
    id: 'dil_exam_cheat',
    tag: 'Finals Week',
    prompt: 'Before a brutal final, would you rather have:',
    optionA: '1 handwritten two-sided cheat sheet',
    optionB: '15 extra minutes + open notes for last 5 mins',
    baseVotesA: 215,
    baseVotesB: 146,
  },
  {
    id: 'dil_coffee_wifi',
    tag: 'Dorm Survival',
    prompt: 'You can only keep ONE during submission night:',
    optionA: 'Unlimited free iced espresso',
    optionB: 'Gigabit zero-drop dorm Wi-Fi',
    baseVotesA: 94,
    baseVotesB: 289,
  },
  {
    id: 'dil_group_or_solo',
    tag: 'Semester Strategy',
    prompt: 'Which assignment setup clears faster?',
    optionA: 'Solo sprint with 100% control',
    optionB: 'Random 4-person squad with shared load',
    baseVotesA: 263,
    baseVotesB: 98,
  },
  {
    id: 'dil_night_owl',
    tag: 'Campus Rhythm',
    prompt: 'Peak brainpower unlocks at:',
    optionA: '6:30 AM library sunrise grind',
    optionB: '1:45 AM midnight desk lamp flow',
    baseVotesA: 109,
    baseVotesB: 274,
  },
];

export function CampusPulseDeck({
  takes,
  stats,
  onStatsUpdated,
  onRunSubmitted,
  onBroadcastVote,
  onLaunchMode,
}: CampusPulseDeckProps) {
  const { profile } = useAuth();
  const uid = profile?.uid || 'guest';

  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [sessionXp, setSessionXp] = useState(0);
  const [combo, setCombo] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);

  useBackButtonClose(fullscreen, () => setFullscreen(false));

  const [votesByTake, setVotesByTake] = useState<Record<string, TakeChoice>>(() =>
    loadUserTakeVotes(uid),
  );
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [dilemmaVotes, setDilemmaVotes] = useState<Record<string, 'A' | 'B'>>({});
  const [quizBank] = useState<BlitzQuestion[]>(() => generateBlitzDeck(30));

  const touchStartYRef = useRef<number | null>(null);
  const wheelLockRef = useRef<number>(0);

  const pulseStream = useMemo<PulseCardItem[]>(() => {
    const items: PulseCardItem[] = [];
    const maxLen = Math.max(takes.length, quizBank.length, 16);
    for (let i = 0; i < maxLen; i += 1) {
      if (takes[i]) {
        items.push({ id: `pulse_take_${takes[i].id}`, kind: 'take', take: takes[i] });
      }
      if (quizBank[i]) {
        items.push({ id: `pulse_quiz_${quizBank[i].id}`, kind: 'quiz', question: quizBank[i] });
      }
      if (i % 3 === 1) {
        const dil = CAMPUS_DILEMMAS[Math.floor(i / 3) % CAMPUS_DILEMMAS.length];
        items.push({ ...dil, id: `pulse_dil_${dil.id}_${i}`, kind: 'dilemma' });
      }
      if (i % 5 === 3) {
        const challenges: Array<{
          title: string;
          subtitle: string;
          targetMode: ArenaMode;
          ctaLabel: string;
        }> = [
          {
            title: 'Up for a 30-Second Bolt Grid Duel?',
            subtitle: 'No draws allowed — your oldest piece vanishes after 3 moves.',
            targetMode: 'bolt_grid',
            ctaLabel: 'Play Bolt Grid 1v1',
          },
          {
            title: 'Challenge the Campus in Word Clash',
            subtitle: 'Chain words off the last letter faster than your rival.',
            targetMode: 'word_clash',
            ctaLabel: 'Start Word Clash',
          },
          {
            title: 'Live Canvas Draw & Guess Room',
            subtitle: 'Sketch fast, guess faster with live multiplayer strokes.',
            targetMode: 'draw_guess',
            ctaLabel: 'Join Draw & Guess',
          },
        ];
        const ch = challenges[Math.floor(i / 5) % challenges.length];
        items.push({ id: `pulse_chal_${i}`, kind: 'challenge', ...ch });
      }
    }
    return items;
  }, [quizBank, takes]);

  const activeCard = pulseStream[index % Math.max(1, pulseStream.length)];

  const goNext = useCallback(() => {
    hapticTap('light');
    setDirection(1);
    setIndex((prev) => (prev + 1) % Math.max(1, pulseStream.length));
  }, [pulseStream.length]);

  const goPrev = useCallback(() => {
    hapticTap('light');
    setDirection(-1);
    setIndex((prev) => (prev - 1 + Math.max(1, pulseStream.length)) % Math.max(1, pulseStream.length));
  }, [pulseStream.length]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        document.activeElement?.tagName === 'INPUT' ||
        document.activeElement?.tagName === 'TEXTAREA'
      ) {
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'Escape' && fullscreen) {
        setFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fullscreen, goNext, goPrev]);

  const awardPulseXp = (xpGain: number, won: boolean, nextStreak: number) => {
    setSessionXp((x) => x + xpGain);
    void submitArenaRunToServer({
      uid,
      gameMode: 'pulse',
      score: stats.pulseCardsCleared + 1,
      streak: nextStreak,
      won,
      localXpFallback: xpGain,
      localPatch: (prev) => ({
        pulseCardsCleared: (prev.pulseCardsCleared || 0) + 1,
      }),
    }).then((res) => {
      onStatsUpdated(res.stats);
      onRunSubmitted?.(res);
    });
  };

  const handleVoteTake = (take: ArenaTake, choice: TakeChoice) => {
    if (votesByTake[take.id]) return;
    saveUserTakeVote(uid, take.id, choice);
    setVotesByTake((prev) => ({ ...prev, [take.id]: choice }));
    onBroadcastVote?.(take.id, choice);

    const aTotal = take.agreeVotes + (choice === 'agree' ? 1 : 0);
    const cTotal = take.capVotes + (choice === 'cap' ? 1 : 0);
    const majority: TakeChoice = aTotal >= cTotal ? 'agree' : 'cap';
    const matched = choice === majority;
    const nextCombo = matched ? combo + 1 : 0;
    setCombo(nextCombo);

    if (matched) {
      playStreakLevelUp(Math.max(2, nextCombo));
      hapticTap('medium');
    } else {
      playArenaPop(choice);
      hapticTap('light');
    }

    void voteHotTakeServer(take.id, choice);
    awardPulseXp(matched ? 18 : 10, matched, nextCombo);
  };

  const handleAnswerQuiz = (question: BlitzQuestion, optIdx: number) => {
    if (quizAnswers[question.id] !== undefined) return;
    setQuizAnswers((prev) => ({ ...prev, [question.id]: optIdx }));
    const correct = optIdx === question.correctIndex;
    const nextCombo = correct ? combo + 1 : 0;
    setCombo(nextCombo);
    if (correct) {
      playStreakLevelUp(Math.max(2, nextCombo));
      hapticTap('medium');
      awardPulseXp(20 + Math.min(15, nextCombo * 2), true, nextCombo);
    } else {
      playWrongBuzz();
      hapticTap('light');
      awardPulseXp(6, false, 0);
    }
  };

  const handleVoteDilemma = (cardId: string, pick: 'A' | 'B') => {
    if (dilemmaVotes[cardId]) return;
    setDilemmaVotes((prev) => ({ ...prev, [cardId]: pick }));
    playArenaPop(pick === 'A' ? 'agree' : 'cap');
    hapticTap('medium');
    const nextCombo = combo + 1;
    setCombo(nextCombo);
    awardPulseXp(14, true, nextCombo);
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    touchStartYRef.current = e.touches[0].clientY;
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (touchStartYRef.current === null || e.changedTouches.length !== 1) return;
    const dy = e.changedTouches[0].clientY - touchStartYRef.current;
    touchStartYRef.current = null;
    if (dy < -46) {
      goNext();
    } else if (dy > 46) {
      goPrev();
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const now = performance.now();
    if (now - wheelLockRef.current < 340) return;
    if (Math.abs(e.deltaY) > 28) {
      wheelLockRef.current = now;
      if (e.deltaY > 0) goNext();
      else goPrev();
    }
  };

  if (!activeCard) return null;

  const wrapperClass = fullscreen
    ? 'fixed inset-0 z-50 h-[100dvh] bg-[#070B14] flex flex-col justify-between pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] pb-[calc(env(safe-area-inset-bottom,0px)+0.75rem)] pl-[calc(env(safe-area-inset-left,0px)+0.75rem)] pr-[calc(env(safe-area-inset-right,0px)+0.75rem)] sm:p-6'
    : 'space-y-3.5';

  return (
    <div className={wrapperClass}>
      {/* Pulse HUD Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-xl campus-brand-gradient text-white flex items-center justify-center shrink-0 shadow-sm">
            <Sparkles className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <p
              className={`font-display text-sm font-extrabold truncate ${
                fullscreen ? 'text-white' : 'text-[#0F172A] dark:text-white'
              }`}
            >
              Campus Pulse · Swipe Drops
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
              Swipe ↑↓ for nonstop takes, brain bites &amp; duels · +{sessionXp} XP this run
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {combo >= 2 && (
            <span className="px-2.5 py-1 rounded-xl bg-[#FF5C35]/15 text-[#FF5C35] text-xs font-extrabold tabular-nums inline-flex items-center gap-1">
              <Flame className="w-3.5 h-3.5" />
              {combo}x
            </span>
          )}
          <button
            type="button"
            onClick={() => setFullscreen((f) => !f)}
            aria-label={fullscreen ? 'Exit full screen Pulse' : 'Expand full screen Pulse'}
            className="min-h-[44px] min-w-[44px] rounded-xl campus-glass text-slate-700 dark:text-slate-200 flex items-center justify-center cursor-pointer"
          >
            {fullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Vertical Swipeable Reel-Style Interactive Stage */}
      <div
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={() => {
          touchStartYRef.current = null;
        }}
        onWheel={handleWheel}
        className={`relative overflow-hidden rounded-[28px] border border-slate-900/10 dark:border-white/12 shadow-xl ${
          fullscreen
            ? 'flex-1 min-h-0 my-3 max-w-lg w-full mx-auto flex flex-col justify-center'
            : 'min-h-[360px] sm:min-h-[430px] flex flex-col justify-center'
        } bg-gradient-to-br from-[#0F172A] via-[#131D36] to-[#1A1332] text-white select-none`}
      >
        {/* Subtle Glass Specular Top Highlight */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-white/10 to-transparent"
        />

        {/* Right Side Vertical Swipe Controls (Reels-style thumb rail) */}
        <div className="absolute right-2.5 sm:right-3.5 top-1/2 -translate-y-1/2 z-20 flex flex-col gap-2">
          <button
            type="button"
            onClick={goPrev}
            aria-label="Previous Pulse card"
            className="w-11 h-11 sm:w-10 sm:h-10 rounded-2xl bg-white/12 hover:bg-white/22 backdrop-blur-md border border-white/18 text-white flex items-center justify-center active:scale-90 transition-transform cursor-pointer"
          >
            <ArrowUp className="w-4 h-4" />
          </button>
          <span className="text-[10px] font-mono font-bold text-white/65 text-center tabular-nums">
            {index + 1}
          </span>
          <button
            type="button"
            onClick={goNext}
            aria-label="Next Pulse card"
            className="w-11 h-11 sm:w-10 sm:h-10 rounded-2xl bg-white/12 hover:bg-white/22 backdrop-blur-md border border-white/18 text-white flex items-center justify-center active:scale-90 transition-transform cursor-pointer"
          >
            <ArrowDown className="w-4 h-4" />
          </button>
        </div>

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={activeCard.id}
            initial={{ opacity: 0, y: direction > 0 ? 48 : -48, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: direction > 0 ? -48 : 48, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            className="relative z-10 p-5 sm:p-7 pr-14 sm:pr-16 flex flex-col justify-between gap-5 min-h-[340px]"
          >
            {activeCard.kind === 'take' &&
              (() => {
                const { take } = activeCard;
                const choice = votesByTake[take.id];
                const agreeTotal = take.agreeVotes + (choice === 'agree' ? 1 : 0);
                const capTotal = take.capVotes + (choice === 'cap' ? 1 : 0);
                const agreePct = Math.round(
                  (agreeTotal / Math.max(1, agreeTotal + capTotal)) * 100,
                );
                return (
                  <>
                    <div className="space-y-3">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[#FF7E5F] inline-flex items-center gap-1.5">
                        <Flame className="w-3.5 h-3.5" />
                        Hot Take · {take.category}
                      </span>
                      <h3 className="font-display text-xl sm:text-2xl font-extrabold leading-snug text-white">
                        “{take.prompt}”
                      </h3>
                      <p className="text-xs text-white/60">Dropped by {take.authorName}</p>
                    </div>

                    {choice ? (
                      <div className="space-y-3 animate-campus-fade">
                        <div className="flex items-center justify-between text-xs font-bold tabular-nums">
                          <span className="text-emerald-300">Facts {agreePct}%</span>
                          <span className="text-white/75">
                            You voted {choice === 'agree' ? 'Facts' : 'Cap'}
                          </span>
                          <span className="text-[#FF8566]">{100 - agreePct}% Cap</span>
                        </div>
                        <div className="h-2.5 w-full rounded-full bg-white/15 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-teal-300 transition-all duration-500"
                            style={{ width: `${agreePct}%` }}
                          />
                        </div>
                        <button
                          type="button"
                          onClick={goNext}
                          className="w-full min-h-[46px] rounded-2xl bg-white text-[#0F172A] text-xs font-extrabold cursor-pointer active:scale-[0.98] transition-transform"
                        >
                          Swipe Next Drop ↓
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => handleVoteTake(take, 'cap')}
                          className="min-h-[52px] rounded-2xl bg-[#FF5C35]/20 hover:bg-[#FF5C35]/32 border border-[#FF5C35]/45 text-white font-display text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer active:scale-95 transition-transform"
                        >
                          <ThumbsDown className="w-4 h-4 text-[#FF8566]" />
                          Cap
                        </button>
                        <button
                          type="button"
                          onClick={() => handleVoteTake(take, 'agree')}
                          className="min-h-[52px] rounded-2xl bg-emerald-500/20 hover:bg-emerald-500/32 border border-emerald-400/45 text-white font-display text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer active:scale-95 transition-transform"
                        >
                          <ThumbsUp className="w-4 h-4 text-emerald-300" />
                          Facts
                        </button>
                      </div>
                    )}
                  </>
                );
              })()}

            {activeCard.kind === 'quiz' &&
              (() => {
                const { question } = activeCard;
                const picked = quizAnswers[question.id];
                const answered = picked !== undefined;
                return (
                  <>
                    <div className="space-y-2.5">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-sky-300 inline-flex items-center gap-1.5">
                        <Zap className="w-3.5 h-3.5" />
                        Brain Bite · {question.tag}
                      </span>
                      <h3 className="font-display text-xl sm:text-2xl font-extrabold leading-snug text-white">
                        {question.prompt}
                      </h3>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {question.options.map((opt, optIdx) => {
                        const isCorrect = optIdx === question.correctIndex;
                        const isPicked = picked === optIdx;
                        let cls =
                          'bg-white/10 hover:bg-white/18 border-white/15 text-white';
                        if (answered) {
                          if (isCorrect) {
                            cls = 'bg-emerald-500/30 border-emerald-400 text-emerald-100';
                          } else if (isPicked) {
                            cls = 'bg-rose-500/30 border-rose-400 text-rose-100';
                          } else {
                            cls = 'bg-white/5 border-white/10 text-white/50';
                          }
                        }
                        return (
                          <button
                            key={opt}
                            type="button"
                            disabled={answered}
                            onClick={() => handleAnswerQuiz(question, optIdx)}
                            className={`min-h-[46px] px-3.5 py-2 rounded-2xl border text-left text-xs sm:text-sm font-bold transition-all active:scale-[0.98] cursor-pointer ${cls}`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>

                    {answered && (
                      <button
                        type="button"
                        onClick={goNext}
                        className="w-full min-h-[46px] sm:min-h-[44px] rounded-2xl bg-white text-[#0F172A] text-xs font-extrabold cursor-pointer"
                      >
                        {picked === question.correctIndex ? 'Correct! +XP · Next Drop ↓' : 'Next Drop ↓'}
                      </button>
                    )}
                  </>
                );
              })()}

            {activeCard.kind === 'dilemma' &&
              (() => {
                const picked = dilemmaVotes[activeCard.id];
                const totalA = activeCard.baseVotesA + (picked === 'A' ? 1 : 0);
                const totalB = activeCard.baseVotesB + (picked === 'B' ? 1 : 0);
                const pctA = Math.round((totalA / Math.max(1, totalA + totalB)) * 100);
                return (
                  <>
                    <div className="space-y-2.5">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300 inline-flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5" />
                        {activeCard.tag}
                      </span>
                      <h3 className="font-display text-xl sm:text-2xl font-extrabold leading-snug text-white">
                        {activeCard.prompt}
                      </h3>
                    </div>

                    <div className="space-y-2.5">
                      {(
                        [
                          { side: 'A' as const, label: activeCard.optionA, pct: pctA },
                          { side: 'B' as const, label: activeCard.optionB, pct: 100 - pctA },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.side}
                          type="button"
                          disabled={Boolean(picked)}
                          onClick={() => handleVoteDilemma(activeCard.id, opt.side)}
                          className={`relative overflow-hidden w-full min-h-[54px] px-4 py-3 rounded-2xl border text-left flex items-center justify-between gap-3 transition-all cursor-pointer ${
                            picked === opt.side
                              ? 'border-indigo-400 bg-indigo-500/25 text-white'
                              : 'border-white/16 bg-white/10 hover:bg-white/16 text-white'
                          }`}
                        >
                          {picked && (
                            <span
                              className="absolute inset-y-0 left-0 bg-white/14 transition-all duration-500"
                              style={{ width: `${opt.pct}%` }}
                            />
                          )}
                          <span className="relative text-xs sm:text-sm font-bold leading-snug">
                            {opt.label}
                          </span>
                          {picked && (
                            <span className="relative font-mono text-xs font-extrabold tabular-nums shrink-0">
                              {opt.pct}%
                            </span>
                          )}
                        </button>
                      ))}
                      {picked && (
                        <button
                          type="button"
                          onClick={goNext}
                          className="w-full min-h-[46px] sm:min-h-[44px] rounded-2xl bg-white text-[#0F172A] text-xs font-extrabold cursor-pointer"
                        >
                          Next Drop ↓
                        </button>
                      )}
                    </div>
                  </>
                );
              })()}

            {activeCard.kind === 'challenge' && (
              <>
                <div className="space-y-3">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-300 inline-flex items-center gap-1.5">
                    <Swords className="w-3.5 h-3.5" />
                    Live Multiplayer Drop
                  </span>
                  <h3 className="font-display text-2xl sm:text-3xl font-extrabold leading-tight text-white">
                    {activeCard.title}
                  </h3>
                  <p className="text-sm text-white/75 leading-relaxed">{activeCard.subtitle}</p>
                </div>

                <div className="flex flex-col sm:flex-row gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      hapticTap('medium');
                      setFullscreen(false);
                      onLaunchMode?.(activeCard.targetMode);
                    }}
                    className="flex-1 min-h-[50px] px-5 rounded-2xl campus-btn-warm text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Gamepad2 className="w-4 h-4" />
                    <span>{activeCard.ctaLabel}</span>
                  </button>
                  <button
                    type="button"
                    onClick={goNext}
                    className="min-h-[50px] px-5 rounded-2xl bg-white/12 hover:bg-white/20 text-xs font-bold text-white cursor-pointer"
                  >
                    Skip ↓
                  </button>
                </div>
              </>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}
