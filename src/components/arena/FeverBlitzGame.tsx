import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Flame, Play, RotateCcw, Share2, Timer, Zap } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
  playArenaPop,
  playStreakLevelUp,
  playVictoryFanfare,
  playWrongBuzz,
} from '../../lib/arenaAudio';
import { hapticTap } from '../../lib/haptics';
import {
  type ArenaStats,
  awardArenaProgress,
  type BlitzQuestion,
  generateBlitzDeck,
} from '../../services/arenaService';
import { createPost } from '../../services/campuslyService';

interface FeverBlitzGameProps {
  stats: ArenaStats;
  onStatsUpdated: (next: ArenaStats) => void;
}

type Phase = 'ready' | 'playing' | 'finished';

function getMultiplier(streak: number): number {
  if (streak >= 8) return 4;
  if (streak >= 5) return 3;
  if (streak >= 3) return 2;
  return 1;
}

function getFeverLabel(mult: number): string {
  if (mult >= 4) return '4x GODLIKE';
  if (mult === 3) return '3x HYPER';
  if (mult === 2) return '2x FEVER';
  return '1x WARMUP';
}

export function FeverBlitzGame({ stats, onStatsUpdated }: FeverBlitzGameProps) {
  const { profile } = useAuth();
  const uid = profile?.uid || 'guest';

  const [phase, setPhase] = useState<Phase>('ready');
  const [deck, setDeck] = useState<BlitzQuestion[]>(() => generateBlitzDeck());
  const [qIndex, setQIndex] = useState(0);
  const [timeLeft, setTimeLeft] = useState(60);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestRunStreak, setBestRunStreak] = useState(0);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [feedback, setFeedback] = useState<{
    selectedIndex: number;
    isCorrect: boolean;
    pointsEarned: number;
    bonusSec: number;
  } | null>(null);
  const [shareMsg, setShareMsg] = useState<string | null>(null);

  const lockRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const advanceRef = useRef<number | null>(null);
  const scoreRef = useRef(0);
  const bestRunStreakRef = useRef(0);

  scoreRef.current = score;
  bestRunStreakRef.current = bestRunStreak;

  const finishRound = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (advanceRef.current !== null) {
      window.clearTimeout(advanceRef.current);
      advanceRef.current = null;
    }
    lockRef.current = false;
    setPhase('finished');

    const finalScore = scoreRef.current;
    const runStreak = bestRunStreakRef.current;
    const xpGain = Math.max(15, Math.min(90, Math.round(finalScore / 22)));
    if (finalScore >= 200) playVictoryFanfare();

    const nextStats = awardArenaProgress(uid, (prev) => ({
      xp: prev.xp + xpGain,
      bestBlitzScore: Math.max(prev.bestBlitzScore, finalScore),
      bestBlitzStreak: Math.max(prev.bestBlitzStreak, runStreak),
    }));
    onStatsUpdated(nextStats);
  }, [onStatsUpdated, uid]);

  useEffect(() => {
    if (phase !== 'playing') return undefined;
    timerRef.current = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          finishRound();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [finishRound, phase]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      if (advanceRef.current !== null) window.clearTimeout(advanceRef.current);
    };
  }, []);

  const startRound = () => {
    setDeck(generateBlitzDeck());
    setQIndex(0);
    setTimeLeft(60);
    setScore(0);
    setStreak(0);
    setBestRunStreak(0);
    setAnsweredCount(0);
    setCorrectCount(0);
    setFeedback(null);
    setShareMsg(null);
    lockRef.current = false;
    setPhase('playing');
    hapticTap('medium');
    playArenaPop('agree');
  };

  const currentQuestion = deck[qIndex % deck.length];

  const handleSelectOption = useCallback(
    (optIndex: number) => {
      if (phase !== 'playing' || lockRef.current || !currentQuestion) return;
      lockRef.current = true;

      const isCorrect = optIndex === currentQuestion.correctIndex;
      setAnsweredCount((c) => c + 1);

      if (isCorrect) {
        const nextStreak = streak + 1;
        const mult = getMultiplier(nextStreak);
        const pointsEarned = 25 * mult;
        const bonusSec = nextStreak > 0 && nextStreak % 5 === 0 ? 2 : 0;

        hapticTap(mult >= 3 ? 'medium' : 'light');
        if (nextStreak >= 3) {
          playStreakLevelUp(nextStreak);
        } else {
          playArenaPop('agree');
        }

        setStreak(nextStreak);
        setBestRunStreak((b) => Math.max(b, nextStreak));
        setCorrectCount((c) => c + 1);
        setScore((s) => s + pointsEarned);
        if (bonusSec > 0) {
          setTimeLeft((t) => Math.min(75, t + bonusSec));
        }
        setFeedback({ selectedIndex: optIndex, isCorrect: true, pointsEarned, bonusSec });
      } else {
        hapticTap('light');
        playWrongBuzz();
        setStreak(0);
        setFeedback({ selectedIndex: optIndex, isCorrect: false, pointsEarned: 0, bonusSec: 0 });
      }

      advanceRef.current = window.setTimeout(() => {
        setFeedback(null);
        setQIndex((idx) => {
          const next = idx + 1;
          if (next >= deck.length) {
            setDeck(generateBlitzDeck());
            return 0;
          }
          return next;
        });
        lockRef.current = false;
      }, 360);
    },
    [currentQuestion, deck.length, phase, streak],
  );

  // Keyboard 1-4 hotkeys during live blitz
  useEffect(() => {
    if (phase !== 'playing') return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4') {
        e.preventDefault();
        handleSelectOption(Number(e.key) - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSelectOption, phase]);

  const handleShareScore = async () => {
    if (!profile) return;
    setShareMsg('Posting...');
    const accuracy = answeredCount > 0 ? Math.round((correctCount / answeredCount) * 100) : 0;
    try {
      await createPost({
        author: profile,
        feedScope: 'public',
        type: 'text',
        content: `Dropped ${score.toLocaleString()} pts (${accuracy}% accuracy · ${bestRunStreak}x streak) in 60s Fever Blitz on Campus Arena! Beat that timer.`,
      });
      setShareMsg('Shared to Feed');
      window.setTimeout(() => setShareMsg(null), 2600);
    } catch {
      setShareMsg('Could not share');
      window.setTimeout(() => setShareMsg(null), 2600);
    }
  };

  const mult = getMultiplier(streak);
  const accuracy = answeredCount > 0 ? Math.round((correctCount / answeredCount) * 100) : 100;

  if (phase === 'ready') {
    return (
      <div className="campus-card rounded-[28px] p-6 sm:p-8 space-y-6">
        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-wider text-[#FF5C35]">
            60-Second Brain Sprint
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0F172A] dark:text-white">
            Fever Blitz
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 max-w-lg leading-relaxed">
            Rapid-fire Campus Trivia, Speed Math, and Word Scrambles. Chain correct answers to unlock{' '}
            <strong className="text-[#0F172A] dark:text-white">2x → 3x → 4x Fever</strong> and earn{' '}
            <strong className="text-emerald-600 dark:text-emerald-400">+2s bonus clock</strong> every 5-streak.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-6 text-xs text-slate-500 dark:text-slate-400 tabular-nums border-y border-slate-900/[0.07] dark:border-white/[0.08] py-3.5">
          <div>
            <span className="block text-[11px] uppercase tracking-wider text-slate-400">Best Score</span>
            <span className="font-display text-lg font-extrabold text-[#0F172A] dark:text-white">
              {stats.bestBlitzScore.toLocaleString()}
            </span>
          </div>
          <div>
            <span className="block text-[11px] uppercase tracking-wider text-slate-400">Longest Streak</span>
            <span className="font-display text-lg font-extrabold text-[#FF5C35]">
              {stats.bestBlitzStreak}x
            </span>
          </div>
          <div>
            <span className="block text-[11px] uppercase tracking-wider text-slate-400">Controls</span>
            <span className="font-display text-sm font-bold text-[#0F172A] dark:text-white">
              Tap or Keys 1–4
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={startRound}
          className="min-h-[52px] px-6 rounded-2xl campus-btn-warm text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <Play className="w-4 h-4 fill-current" />
          <span>Start 60s Sprint</span>
        </button>
      </div>
    );
  }

  if (phase === 'finished') {
    return (
      <div className="campus-card rounded-[28px] p-6 sm:p-8 space-y-6 animate-campus-fade">
        <div className="space-y-1">
          <p className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
            Sprint Complete
          </p>
          <h2 className="font-display text-3xl font-extrabold text-[#0F172A] dark:text-white tabular-nums">
            {score.toLocaleString()} pts
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {score > 0 && score >= stats.bestBlitzScore
              ? 'New Personal Best! '
              : ''}
            {correctCount}/{answeredCount} correct · {accuracy}% accuracy · Best streak {bestRunStreak}x
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={startRound}
            className="min-h-[48px] px-5 rounded-2xl campus-btn-warm text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Play Again</span>
          </button>
          {profile && (
            <button
              type="button"
              onClick={handleShareScore}
              className="min-h-[48px] px-5 rounded-2xl border border-slate-900/15 dark:border-white/15 bg-white dark:bg-[#171E30] text-xs font-bold text-[#0F172A] dark:text-white inline-flex items-center gap-2 cursor-pointer"
            >
              <Share2 className="w-4 h-4" />
              <span>{shareMsg || 'Share to Feed'}</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Live HUD */}
      <div className="campus-card rounded-2xl px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-4 tabular-nums">
          <div className="flex items-center gap-1.5">
            <Timer
              className={`w-4 h-4 ${
                timeLeft <= 10 ? 'text-[#FF5C35] animate-pulse' : 'text-indigo-600 dark:text-indigo-400'
              }`}
            />
            <span
              className={`font-display text-lg font-extrabold ${
                timeLeft <= 10 ? 'text-[#FF5C35]' : 'text-[#0F172A] dark:text-white'
              }`}
            >
              {timeLeft}s
            </span>
          </div>

          <div className="text-sm font-bold text-[#0F172A] dark:text-white">
            {score.toLocaleString()} <span className="text-xs font-medium text-slate-400">pts</span>
          </div>
        </div>

        <div className="flex items-center gap-2 tabular-nums">
          <Flame className={`w-4 h-4 ${mult >= 2 ? 'text-[#FF5C35]' : 'text-slate-400'}`} />
          <span
            className={`text-xs font-extrabold ${
              mult >= 3
                ? 'text-[#FF5C35]'
                : mult === 2
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {getFeverLabel(mult)} · {streak} streak
          </span>
        </div>
      </div>

      {/* Timer Bar */}
      <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
        <div
          className={`h-full transition-all duration-300 ${
            timeLeft <= 10 ? 'bg-[#FF5C35]' : 'bg-indigo-600 dark:bg-indigo-400'
          }`}
          style={{ width: `${Math.min(100, Math.round((timeLeft / 60) * 100))}%` }}
        />
      </div>

      {/* Active Prompt Card */}
      {currentQuestion && (
        <div className="campus-card rounded-[26px] p-5 sm:p-7 space-y-5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-1">
              <Zap className="w-3.5 h-3.5" />
              {currentQuestion.tag}
            </span>
            {feedback && (
              <span
                className={`font-bold tabular-nums animate-campus-fade ${
                  feedback.isCorrect ? 'text-emerald-600 dark:text-emerald-400' : 'text-[#FF5C35]'
                }`}
              >
                {feedback.isCorrect
                  ? `+${feedback.pointsEarned}${feedback.bonusSec > 0 ? ` · +${feedback.bonusSec}s!` : ''}`
                  : 'Streak reset'}
              </span>
            )}
          </div>

          <h3 className="font-display text-lg sm:text-xl font-bold text-[#0F172A] dark:text-white leading-snug">
            {currentQuestion.prompt}
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {currentQuestion.options.map((opt, idx) => {
              let stateStyle =
                'border-slate-900/[0.08] dark:border-white/[0.08] bg-[#F6F8FC] dark:bg-[#171E30] hover:border-indigo-500/45 text-[#0F172A] dark:text-white';
              if (feedback) {
                if (idx === currentQuestion.correctIndex) {
                  stateStyle =
                    'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300';
                } else if (idx === feedback.selectedIndex && !feedback.isCorrect) {
                  stateStyle =
                    'border-[#FF5C35] bg-[#FF5C35]/15 text-[#FF5C35]';
                }
              }

              return (
                <button
                  key={`${currentQuestion.id}_${idx}`}
                  type="button"
                  onClick={() => handleSelectOption(idx)}
                  className={`min-h-[52px] px-4 py-3 rounded-2xl border text-left text-sm font-semibold flex items-center gap-3 active:scale-[0.98] transition-all cursor-pointer ${stateStyle}`}
                >
                  <span className="font-mono text-xs opacity-55 shrink-0">{idx + 1}</span>
                  <span className="leading-snug">{opt}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
