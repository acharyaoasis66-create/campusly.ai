import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, Check, Copy, Heart, RotateCcw, Send, Sparkles, Users, Zap } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { playArenaPop, playStreakLevelUp, playVictoryFanfare, playWrongBuzz } from '../../lib/arenaAudio';
import { hapticTap } from '../../lib/haptics';
import { supabase } from '../../lib/supabase';
import {
  type ArenaStats,
  type SubmitArenaRunResponse,
  subscribeArenaQuickMatch,
  submitArenaRunToServer,
} from '../../services/arenaService';
import { WaitingMiniArcade } from './WaitingMiniArcade';

interface WordClashGameProps {
  stats: ArenaStats;
  onStatsUpdated: (next: ArenaStats) => void;
  onRunSubmitted?: (res: SubmitArenaRunResponse) => void;
}

type ClashMode = 'lobby' | 'waiting' | 'playing' | 'match_over';

const BOT_VOCABULARY = [
  'APPLE', 'ALUMNI', 'ARCADE', 'ATLAS', 'AUDIO', 'BADGE', 'BINARY', 'BLITZ', 'BOOKS', 'BRAIN',
  'CAMPUS', 'COFFEE', 'CODING', 'CREDIT', 'CIPHER', 'DEGREE', 'DESIGN', 'DORM', 'DRAMA', 'DOCKER',
  'ENERGY', 'EXAMS', 'EVENTS', 'ENGINE', 'ESSAY', 'FINALS', 'FOCUS', 'FORUM', 'FRIEND', 'FUTURE',
  'GAMING', 'GRADES', 'GRAPH', 'GUITAR', 'GLOBAL', 'HACK', 'HOSTEL', 'HONOR', 'HYPER', 'HOST',
  'IDEAS', 'INTERN', 'INDEX', 'INPUT', 'IMAGE', 'JAZZ', 'JOURNAL', 'JUMP', 'JUNIOR', 'KERNEL',
  'KEYPAD', 'KNIGHT', 'KINETIC', 'LABS', 'LAPTOP', 'LECTURE', 'LIBRARY', 'LOGIC', 'MAGIC', 'MATRIX',
  'MEMORY', 'MENTOR', 'MUSIC', 'NETWORK', 'NOTES', 'NIGHT', 'NOODLES', 'NUMBER', 'OFFICE', 'ORBIT',
  'OUTPUT', 'OPTION', 'PAPER', 'PARTY', 'PIZZA', 'PLAYER', 'PYTHON', 'PUZZLE', 'QUEST', 'QUIZ',
  'QUARTZ', 'QUEUE', 'RALLY', 'REACT', 'RECORD', 'RESUME', 'ROUTER', 'SALARY', 'SCHOOL', 'SCRIPT',
  'SENIOR', 'SERVER', 'SIGNAL', 'SKETCH', 'SNACK', 'SOCKET', 'SPRING', 'SPRINT', 'SQUAD', 'STREAK',
  'STUDY', 'SUMMIT', 'SYNTAX', 'TABLET', 'TALENT', 'TARGET', 'THESIS', 'TIMER', 'TRACK', 'TROPHY',
  'TUTOR', 'UNION', 'UPDATE', 'UPLOAD', 'VECTOR', 'VIDEO', 'VIRAL', 'VISION', 'VOICE', 'VOTES',
  'WALLET', 'WINTER', 'WISDOM', 'WIZARD', 'WRITER', 'XENON', 'YIELD', 'YOUTH', 'ZENITH', 'ZERO',
];

const STARTER_WORDS = ['CAMPUS', 'COFFEE', 'ARCADE', 'CODING', 'STREAK', 'FINALS', 'PYTHON'];

function makeRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 4; i += 1) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

function isPlausibleWord(word: string): boolean {
  if (!/^[A-Z]{3,18}$/.test(word)) return false;
  if (BOT_VOCABULARY.includes(word)) return true;
  // Require at least one vowel or Y and avoid absurd triple-consonant spam
  if (!/[AEIOUY]/.test(word)) return false;
  if (/(.)\1\1/.test(word)) return false;
  return true;
}

export function WordClashGame({ stats, onStatsUpdated, onRunSubmitted }: WordClashGameProps) {
  const { profile } = useAuth();
  const uid = profile?.uid || `guest_${Math.random().toString(36).slice(2, 7)}`;
  const myName = profile?.displayName || 'You';

  const [mode, setMode] = useState<ClashMode>('lobby');
  const [vsBot, setVsBot] = useState(false);
  const [isHost, setIsHost] = useState(true);
  const [roomCode, setRoomCode] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [opponentName, setOpponentName] = useState('Lexicon Bot');
  const [quickMatching, setQuickMatching] = useState(false);
  const [queueCount, setQueueCount] = useState(1);

  const [currentWord, setCurrentWord] = useState('CAMPUS');
  const [usedWords, setUsedWords] = useState<string[]>(['CAMPUS']);
  const [isMyTurn, setIsMyTurn] = useState(true);
  const [timeLeft, setTimeLeft] = useState(10);
  const [myLives, setMyLives] = useState(3);
  const [oppLives, setOppLives] = useState(3);
  const [score, setScore] = useState(0);
  const [chainCount, setChainCount] = useState(0);
  const [wordInput, setWordInput] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [lastXp, setLastXp] = useState<number | null>(null);

  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const quickUnsubRef = useRef<(() => void) | null>(null);
  const tickRef = useRef<number | null>(null);
  const botRef = useRef<number | null>(null);
  const submittedRef = useRef(false);

  const clearTimers = useCallback(() => {
    if (tickRef.current !== null) {
      window.clearInterval(tickRef.current);
      tickRef.current = null;
    }
    if (botRef.current !== null) {
      window.clearTimeout(botRef.current);
      botRef.current = null;
    }
  }, []);

  const leaveAll = useCallback(() => {
    clearTimers();
    if (quickUnsubRef.current) {
      quickUnsubRef.current();
      quickUnsubRef.current = null;
    }
    if (channelRef.current) {
      void supabase.removeChannel(channelRef.current);
      channelRef.current = null;
    }
  }, [clearTimers]);

  useEffect(() => () => leaveAll(), [leaveAll]);

  const finishMatch = useCallback(
    (won: boolean, finalScore: number, finalChain: number) => {
      clearTimers();
      setMode('match_over');
      if (won) playVictoryFanfare();
      else playWrongBuzz();

      if (!submittedRef.current) {
        submittedRef.current = true;
        void submitArenaRunToServer({
          uid,
          gameMode: 'word_clash',
          score: finalScore,
          streak: finalChain,
          won,
          localXpFallback: won ? 48 : 18,
          localPatch: (prev) => ({
            wordClashBest: Math.max(prev.wordClashBest || 0, finalScore),
          }),
        }).then((res) => {
          setLastXp(res.xpEarned);
          onStatsUpdated(res.stats);
          onRunSubmitted?.(res);
        });
      }
    },
    [clearTimers, onRunSubmitted, onStatsUpdated, uid],
  );

  // Turn countdown timer
  useEffect(() => {
    if (mode !== 'playing') return undefined;
    tickRef.current = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          if (isMyTurn) {
            playWrongBuzz();
            const nextLives = myLives - 1;
            setMyLives(nextLives);
            setFeedback('Time expired! Lost 1 heart.');
            if (!vsBot && channelRef.current) {
              void channelRef.current.send({
                type: 'broadcast',
                event: 'turn_timeout',
                payload: { uid, nextLives },
              });
            }
            if (nextLives <= 0) {
              finishMatch(false, score, chainCount);
            } else {
              setIsMyTurn(false);
            }
          }
          return 10;
        }
        return prev - 1;
      });
    }, 1000);
    return () => {
      if (tickRef.current !== null) {
        window.clearInterval(tickRef.current);
        tickRef.current = null;
      }
    };
  }, [chainCount, finishMatch, isMyTurn, mode, myLives, score, uid, vsBot]);

  // Smart Vocabulary Bot response
  useEffect(() => {
    if (mode !== 'playing' || !vsBot || isMyTurn) return undefined;
    const needed = currentWord.slice(-1);
    const delay = 1400 + Math.floor(Math.random() * 1400);

    botRef.current = window.setTimeout(() => {
      const candidate = BOT_VOCABULARY.find(
        (w) => w.startsWith(needed) && !usedWords.includes(w),
      );
      if (!candidate) {
        const nextOpp = oppLives - 1;
        setOppLives(nextOpp);
        setFeedback(`${opponentName} got stumped! -1 heart.`);
        if (nextOpp <= 0) {
          finishMatch(true, score + 60, chainCount);
          return;
        }
        setIsMyTurn(true);
        setTimeLeft(10);
        return;
      }

      playArenaPop('cap');
      setCurrentWord(candidate);
      setUsedWords((prev) => [...prev, candidate]);
      setFeedback(`${opponentName} chained "${candidate}"!`);
      setIsMyTurn(true);
      setTimeLeft(10);
    }, delay);

    return () => {
      if (botRef.current !== null) {
        window.clearTimeout(botRef.current);
        botRef.current = null;
      }
    };
  }, [chainCount, currentWord, finishMatch, isMyTurn, mode, oppLives, opponentName, score, usedWords, vsBot]);

  const startBotGame = () => {
    leaveAll();
    const seed = STARTER_WORDS[Math.floor(Math.random() * STARTER_WORDS.length)];
    setQuickMatching(false);
    setVsBot(true);
    setOpponentName('Lexicon Bot');
    setCurrentWord(seed);
    setUsedWords([seed]);
    setIsMyTurn(true);
    setTimeLeft(10);
    setMyLives(3);
    setOppLives(3);
    setScore(0);
    setChainCount(0);
    setWordInput('');
    setFeedback(`Start with "${seed.slice(-1)}"!`);
    setLastXp(null);
    submittedRef.current = false;
    setMode('playing');
  };

  const connectRoom = useCallback(
    (code: string, hostRole: boolean, knownOpponent?: string) => {
      leaveAll();
      setQuickMatching(false);
      const clean = code.trim().toUpperCase();
      const seed = STARTER_WORDS[clean.charCodeAt(0) % STARTER_WORDS.length];
      setRoomCode(clean);
      setVsBot(false);
      setIsHost(hostRole);
      setOpponentName(knownOpponent || 'Classmate');
      setCurrentWord(seed);
      setUsedWords([seed]);
      setIsMyTurn(hostRole);
      setTimeLeft(10);
      setMyLives(3);
      setOppLives(3);
      setScore(0);
      setChainCount(0);
      setWordInput('');
      setFeedback(null);
      setLastXp(null);
      submittedRef.current = false;
      setMode('waiting');

      const ch = supabase.channel(`campusly_word_${clean}`, {
        config: { presence: { key: uid } },
      });
      channelRef.current = ch;

      ch.on('presence', { event: 'sync' }, () => {
        const state = ch.presenceState();
        const peers = Object.entries(state)
          .filter(([k]) => k !== uid)
          .map(([, metas]) => (metas as Array<{ name?: string }>)[0]?.name || 'Classmate');
        if (peers.length > 0) {
          setOpponentName(peers[0]);
          setMode('playing');
        }
      })
        .on('broadcast', { event: 'word_play' }, ({ payload }) => {
          if (!payload || typeof payload !== 'object') return;
          const p = payload as { uid?: string; word?: string };
          if (p.uid !== uid && p.word) {
            playArenaPop('cap');
            setCurrentWord(p.word);
            setUsedWords((prev) => [...prev, p.word!]);
            setFeedback(`Opponent played ${p.word}!`);
            setIsMyTurn(true);
            setTimeLeft(10);
          }
        })
        .on('broadcast', { event: 'turn_timeout' }, ({ payload }) => {
          if (!payload || typeof payload !== 'object') return;
          const p = payload as { uid?: string; nextLives?: number };
          if (p.uid !== uid && typeof p.nextLives === 'number') {
            setOppLives(p.nextLives);
            setFeedback('Opponent ran out of time! -1 heart.');
            if (p.nextLives <= 0) {
              finishMatch(true, score + 60, chainCount);
            } else {
              setIsMyTurn(true);
              setTimeLeft(10);
            }
          }
        })
        .subscribe(async (status) => {
          if (status === 'SUBSCRIBED') {
            await ch.track({ uid, name: myName, joinedAt: Date.now() });
          }
        });
    },
    [chainCount, finishMatch, leaveAll, myName, score, uid],
  );

  const startQuickMatch = () => {
    leaveAll();
    setQuickMatching(true);
    setQueueCount(1);
    setMode('waiting');
    quickUnsubRef.current = subscribeArenaQuickMatch({
      mode: 'word_clash',
      uid,
      displayName: myName,
      onWaitingCount: setQueueCount,
      onMatched: ({ roomCode: matchedCode, isHost: host, opponentName: opp }) => {
        connectRoom(matchedCode, host, opp);
      },
    });
  };

  const handleSubmitWord = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isMyTurn || mode !== 'playing') return;
    const clean = wordInput.trim().toUpperCase();
    const requiredLetter = currentWord.slice(-1);

    if (!clean.startsWith(requiredLetter)) {
      playWrongBuzz();
      setFeedback(`Word must start with "${requiredLetter}"!`);
      return;
    }
    if (usedWords.includes(clean)) {
      playWrongBuzz();
      setFeedback(`"${clean}" was already used!`);
      return;
    }
    if (!isPlausibleWord(clean)) {
      playWrongBuzz();
      setFeedback('Enter a valid 3+ letter English word.');
      return;
    }

    const speedBonus = timeLeft >= 7 ? 25 : 0;
    const points = 20 + clean.length * 3 + speedBonus;
    const nextScore = score + points;
    const nextChain = chainCount + 1;

    hapticTap('medium');
    if (speedBonus > 0) playStreakLevelUp(Math.min(5, nextChain));
    else playArenaPop('agree');

    setScore(nextScore);
    setChainCount(nextChain);
    setCurrentWord(clean);
    setUsedWords((prev) => [...prev, clean]);
    setWordInput('');
    setFeedback(speedBonus > 0 ? `+${points} pts (Speed Bonus!)` : `+${points} pts!`);
    setIsMyTurn(false);
    setTimeLeft(10);

    if (!vsBot && channelRef.current) {
      void channelRef.current.send({
        type: 'broadcast',
        event: 'word_play',
        payload: { uid, word: clean },
      });
    }
  };

  if (mode === 'lobby') {
    return (
      <div className="campus-card rounded-[28px] p-5 sm:p-7 space-y-5">
        <div className="space-y-1.5">
          <p className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
            Real-Time Speed Vocabulary · 3 Hearts
          </p>
          <h2 className="font-display text-2xl font-extrabold text-[#0F172A] dark:text-white flex items-center gap-2">
            <Sparkles className="w-6 h-6 text-[#FF5C35]" />
            <span>Word Chain Clash</span>
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-lg">
            Chain a word starting with the LAST letter of your opponent’s word before the 10-second fuse burns out.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <button
            type="button"
            onClick={startQuickMatch}
            className="min-h-[54px] px-4 py-3 rounded-2xl campus-btn-primary text-left flex items-center gap-3 cursor-pointer"
          >
            <Zap className="w-5 h-5 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold truncate">Quick Match</p>
              <p className="text-[11px] opacity-85 truncate">Auto-pair online</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => connectRoom(makeRoomCode(), true)}
            className="min-h-[54px] px-4 py-3 rounded-2xl border border-indigo-500/25 bg-[#EEF2FF] dark:bg-[#171C33] text-[#0F172A] dark:text-white text-left flex items-center gap-3 cursor-pointer"
          >
            <Users className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold truncate">Friend Room</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">Live 4-char code</p>
            </div>
          </button>

          <button
            type="button"
            onClick={startBotGame}
            className="min-h-[54px] px-4 py-3 rounded-2xl campus-btn-warm text-left flex items-center gap-3 cursor-pointer"
          >
            <Bot className="w-5 h-5 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold truncate">Lexicon Bot</p>
              <p className="text-[11px] opacity-85 truncate">Instant duel</p>
            </div>
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (joinCode.trim().length >= 4) connectRoom(joinCode, false);
          }}
          className="flex flex-col sm:flex-row gap-2.5"
        >
          <input
            type="text"
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.toUpperCase().slice(0, 6))}
            placeholder="Join friend room code (e.g. W8K2)"
            className="flex-1 min-h-[46px] rounded-2xl border border-slate-900/10 dark:border-white/10 bg-[#F6F8FC] dark:bg-[#161D2F] px-4 text-sm font-mono uppercase tracking-widest text-[#0F172A] dark:text-white placeholder:normal-case placeholder:tracking-normal placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/35"
          />
          <button
            type="submit"
            disabled={joinCode.trim().length < 4}
            className="min-h-[46px] px-5 rounded-2xl bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] text-xs font-bold disabled:opacity-40 cursor-pointer"
          >
            Join Clash
          </button>
        </form>

        <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          Personal Best Word Clash: {(stats.wordClashBest || 0).toLocaleString()} pts
        </p>
      </div>
    );
  }

  if (mode === 'waiting') {
    return (
      <div className="campus-card rounded-[28px] p-5 sm:p-7 space-y-5 text-center">
        <div className="space-y-1.5">
          <p className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
            {quickMatching ? `Matching Online (${queueCount} in queue)` : 'Word Clash Room Ready'}
          </p>
          {!quickMatching && (
            <p className="font-display text-4xl font-extrabold font-mono tracking-[0.2em] text-[#0F172A] dark:text-white">
              {roomCode}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
            {!quickMatching && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(roomCode);
                    setCopiedCode(true);
                    window.setTimeout(() => setCopiedCode(false), 1600);
                  } catch {}
                }}
                className="min-h-[42px] px-3.5 rounded-xl border border-slate-900/12 dark:border-white/12 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copiedCode ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                {copiedCode ? 'Copied' : 'Copy Code'}
              </button>
            )}
            <button
              type="button"
              onClick={startBotGame}
              className="min-h-[42px] px-3.5 rounded-xl campus-btn-warm text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Bot className="w-4 h-4" />
              Fight Lexicon Bot Now
            </button>
            <button
              type="button"
              onClick={() => {
                leaveAll();
                setMode('lobby');
              }}
              className="min-h-[42px] px-3.5 rounded-xl text-xs font-semibold text-slate-500 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>

        <WaitingMiniArcade />
      </div>
    );
  }

  if (mode === 'match_over') {
    const won = myLives > 0 && oppLives <= 0;
    return (
      <div className="campus-card rounded-[28px] p-6 sm:p-8 text-center space-y-5 animate-campus-fade">
        <p className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 tabular-nums">
          {won ? 'Word Clash Victory' : 'Match Over'}
          {lastXp !== null ? ` · +${lastXp} XP` : ''}
        </p>
        <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0F172A] dark:text-white">
          {won ? 'You Outlasted Your Rival!' : `${opponentName} Took the Chain`}
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-300 tabular-nums">
          Final Score: <strong>{score.toLocaleString()} pts</strong> · {chainCount} words chained
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => (vsBot ? startBotGame() : connectRoom(makeRoomCode(), isHost))}
            className="min-h-[46px] px-5 rounded-2xl campus-btn-primary text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            Play Again
          </button>
          <button
            type="button"
            onClick={() => {
              leaveAll();
              setMode('lobby');
            }}
            className="min-h-[46px] px-4 rounded-2xl text-xs font-semibold text-slate-500 cursor-pointer"
          >
            Lobby
          </button>
        </div>
      </div>
    );
  }

  const nextLetter = currentWord.slice(-1);

  return (
    <div className="space-y-4">
      {/* Hearts & Timer HUD */}
      <div className="campus-card rounded-2xl px-4 py-3 grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-xs tabular-nums">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-bold text-[#0F172A] dark:text-white truncate">{myName}</span>
          <span className="inline-flex items-center gap-0.5 text-[#FF5C35] shrink-0">
            {Array.from({ length: 3 }, (_, i) => (
              <Heart key={i} className={`w-3.5 h-3.5 ${i < myLives ? 'fill-current' : 'opacity-25'}`} />
            ))}
          </span>
        </div>

        <span
          className={`px-2.5 py-1 rounded-xl font-mono font-extrabold ${
            timeLeft <= 3 ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400' : 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400'
          }`}
        >
          {timeLeft}s
        </span>

        <div className="flex items-center justify-end gap-1.5 min-w-0">
          <span className="inline-flex items-center gap-0.5 text-[#FF5C35] shrink-0">
            {Array.from({ length: 3 }, (_, i) => (
              <Heart key={i} className={`w-3.5 h-3.5 ${i < oppLives ? 'fill-current' : 'opacity-25'}`} />
            ))}
          </span>
          <span className="font-bold text-[#0F172A] dark:text-white truncate">{opponentName}</span>
        </div>
      </div>

      {/* Main Word Chain Stage */}
      <div className="campus-card rounded-[28px] p-5 sm:p-7 space-y-5 text-center">
        <div className="space-y-1.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Active Word · Score {score.toLocaleString()} pts
          </p>
          <p className="font-display text-3xl sm:text-4xl font-extrabold tracking-wide text-[#0F172A] dark:text-white">
            <span>{currentWord.slice(0, -1)}</span>
            <span className="text-[#FF5C35] underline decoration-2 underline-offset-4">
              {nextLetter}
            </span>
          </p>
          <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
            {isMyTurn
              ? `Type any word starting with "${nextLetter}"`
              : `${opponentName} is thinking of a "${nextLetter}" word...`}
          </p>
        </div>

        {feedback && (
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300 animate-campus-fade">
            {feedback}
          </p>
        )}

        <form onSubmit={handleSubmitWord} className="flex gap-2 max-w-md mx-auto">
          <input
            type="text"
            value={wordInput}
            disabled={!isMyTurn}
            onChange={(e) => setWordInput(e.target.value.replace(/[^a-zA-Z]/g, '').toUpperCase())}
            placeholder={isMyTurn ? `${nextLetter}...` : 'Wait for your turn'}
            className="flex-1 min-w-0 min-h-[48px] px-4 rounded-2xl border border-slate-900/12 dark:border-white/12 bg-[#F6F8FC] dark:bg-[#161D2F] text-sm font-bold uppercase tracking-wider text-[#0F172A] dark:text-white placeholder:normal-case placeholder:font-normal focus:outline-none focus:ring-2 focus:ring-indigo-500/40 disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={!isMyTurn || !wordInput.trim()}
            className="min-h-[48px] px-5 rounded-2xl campus-btn-primary text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-45 cursor-pointer shrink-0"
          >
            <Send className="w-4 h-4" />
            <span>Play</span>
          </button>
        </form>

        <div className="text-[11px] text-slate-400 flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
          <span>Chain:</span>
          {usedWords.slice(-6).map((w, i) => (
            <span key={`${w}_${i}`} className="font-mono font-semibold text-slate-500 dark:text-slate-300">
              {w}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
