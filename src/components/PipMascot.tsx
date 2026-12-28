import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Coffee,
  Dices,
  EyeOff,
  Flame,
  Gamepad2,
  Music,
  Pause,
  Pizza,
  Play,
  RotateCcw,
  Sparkles,
  Timer,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useBackButtonClose } from '../lib/backNavigation';
import { subscribePipEvents, type PipEventDetail } from '../lib/pipEvents';
import type { ArenaMode } from '../services/arenaService';
import type { AppRoute } from '../types/campusly';

type PipMood =
  | 'idle'
  | 'happy'
  | 'grabbed'
  | 'scream'
  | 'ouch'
  | 'dizzy'
  | 'sleepy'
  | 'studying'
  | 'caffeinated'
  | 'vibing'
  | 'waving'
  | 'celebrating'
  | 'surprised'
  | 'curious'
  | 'dancing'
  | 'oracle';

type PipOutfit = 'classic' | 'scholar' | 'lofi' | 'beanie' | 'wizard' | 'shades' | 'champion';

interface PipStats {
  tosses: number;
  maxBounces: number;
  sessionsCompleted: number;
  xp: number;
  tricks: number;
}

export interface PipMascotProps {
  /** Floating docked mode in app corner vs inline showcase mode on welcome screen */
  docked?: boolean;
  route?: AppRoute;
  unreadCount?: number;
  displayName?: string;
  onNavigate?: (route: AppRoute) => void;
  onOpenArena?: (mode?: ArenaMode | 'leaderboard') => void;
}

const OUTFITS: Array<{ id: PipOutfit; label: string; vibe: string }> = [
  { id: 'classic', label: 'Varsity', vibe: 'Campus scarf' },
  { id: 'scholar', label: 'Scholar', vibe: 'Grad cap' },
  { id: 'lofi', label: 'Lo-Fi', vibe: 'Headphones' },
  { id: 'beanie', label: 'Beanie', vibe: 'Cozy knit' },
  { id: 'wizard', label: '2 AM Mage', vibe: 'Finals hat' },
  { id: 'shades', label: 'Cool Shades', vibe: 'Quad icon' },
  { id: 'champion', label: 'Crown', vibe: 'Arena king' },
];

const BOND_RANKS = [
  { minXp: 0, title: 'Hatchling', nextXp: 60 },
  { minXp: 60, title: 'Study Buddy', nextXp: 160 },
  { minXp: 160, title: 'Midnight Owl', nextXp: 320 },
  { minXp: 320, title: 'Quad Legend', nextXp: 550 },
  { minXp: 550, title: 'Campus Icon', nextXp: 1000 },
];

const ORACLE_ANSWERS = [
  '100% YES — Go do it right now!',
  'Coffee first, then conquer it.',
  'Future you will thank you. Yes!',
  'Queue a 1v1 Arena match first!',
  '25-minute sprint, then zero guilt!',
  'Bold move — Pip approves!',
  'Plot twist: take a 5-min breather.',
  'Trust your gut — make the move!',
];

const OUCH_QUIPS = ['BONK!', 'OWWW!', 'WHOA—WALL!', 'MY GLASSES!'];
const STORAGE_OUTFIT_KEY = 'campusly_pip_outfit';
const STORAGE_STATS_KEY = 'campusly_pip_stats';
const STORAGE_SOUND_KEY = 'campusly_pip_sound';
const STORAGE_TUCKED_KEY = 'campusly_pip_tucked';
const STORAGE_SIDE_KEY = 'campusly_pip_dock_side';
const SESSION_WELCOMED_KEY = 'campusly_pip_welcomed_v1';

function getBondProgress(xp: number) {
  let current = BOND_RANKS[0];
  for (const rank of BOND_RANKS) {
    if (xp >= rank.minXp) current = rank;
  }
  const level = BOND_RANKS.indexOf(current) + 1;
  const span = Math.max(1, current.nextXp - current.minXp);
  const pct = Math.min(100, Math.round(((xp - current.minXp) / span) * 100));
  return { level, title: current.title, nextXp: current.nextXp, pct };
}

let sharedPipAudioCtx: AudioContext | null = null;

function getPipAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedPipAudioCtx && sharedPipAudioCtx.state !== 'closed') {
    if (sharedPipAudioCtx.state === 'suspended') {
      void sharedPipAudioCtx.resume().catch(() => {});
    }
    return sharedPipAudioCtx;
  }
  const AudioCtx =
    window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  sharedPipAudioCtx = new AudioCtx();
  return sharedPipAudioCtx;
}

function playPipChirp(kind: 'happy' | 'bonk' | 'complete' | 'flip' | 'dance', enabled: boolean) {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const ctx = getPipAudioContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    const now = ctx.currentTime;

    if (kind === 'happy') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(760, now + 0.09);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.start(now);
      osc.stop(now + 0.15);
    } else if (kind === 'flip') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(420, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.16);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.start(now);
      osc.stop(now + 0.21);
    } else if (kind === 'bonk') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(210, now);
      osc.frequency.exponentialRampToValueAtTime(95, now + 0.12);
      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.start(now);
      osc.stop(now + 0.15);
    } else if (kind === 'dance') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(659.25, now + 0.08);
      osc.frequency.setValueAtTime(783.99, now + 0.16);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      osc.start(now);
      osc.stop(now + 0.35);
    } else {
      // Gentle two-note chime for study timer finish
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, now);
      osc.frequency.setValueAtTime(880, now + 0.14);
      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
      osc.start(now);
      osc.stop(now + 0.46);
    }
    osc.onended = () => {
      try {
        osc.disconnect();
        gain.disconnect();
      } catch {
        // Ignore disconnect errors
      }
    };
  } catch {
    // Ignore autoplay / audio context restrictions
  }
}

function vibrate(pattern: number | number[]) {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore unsupported browsers
  }
}

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function PipMascot({
  docked = true,
  route = 'feed',
  unreadCount = 0,
  displayName,
  onNavigate,
  onOpenArena,
}: PipMascotProps) {
  const uid = useId().replace(/:/g, '');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const shadowRef = useRef<HTMLDivElement | null>(null);
  const leftPupilRef = useRef<SVGGElement | null>(null);
  const rightPupilRef = useRef<SVGGElement | null>(null);
  const scarfTailRef = useRef<SVGGElement | null>(null);

  const [mood, setMood] = useState<PipMood>('idle');
  const [isBlinking, setIsBlinking] = useState(false);
  const [speech, setSpeech] = useState<string>('');
  const [heartKey, setHeartKey] = useState(0);
  const [isReducedMotion, setIsReducedMotion] = useState(false);
  const [dismissedHint, setDismissedHint] = useState(false);
  const [hubOpen, setHubOpen] = useState(false);
  const [oracleVerdict, setOracleVerdict] = useState<string | null>(null);

  useBackButtonClose(docked && hubOpen, () => setHubOpen(false));

  useEffect(() => {
    if (!docked || !hubOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setHubOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [docked, hubOpen]);

  const [outfit, setOutfit] = useState<PipOutfit>(() => {
    if (typeof window === 'undefined') return 'classic';
    const saved = window.localStorage.getItem(STORAGE_OUTFIT_KEY) as PipOutfit | null;
    return saved && OUTFITS.some((o) => o.id === saved) ? saved : 'classic';
  });

  const [soundOn, setSoundOn] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem(STORAGE_SOUND_KEY) === 'true';
  });

  const [tucked, setTucked] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !docked) return false;
    return window.localStorage.getItem(STORAGE_TUCKED_KEY) === 'true';
  });

  const [dockSide, setDockSide] = useState<'right' | 'left'>(() => {
    if (typeof window === 'undefined' || !docked) return 'right';
    return window.localStorage.getItem(STORAGE_SIDE_KEY) === 'left' ? 'left' : 'right';
  });

  const [celebrateKey, setCelebrateKey] = useState(0);

  const [stats, setStats] = useState<PipStats>(() => {
    if (typeof window === 'undefined') {
      return { tosses: 0, maxBounces: 0, sessionsCompleted: 0, xp: 0, tricks: 0 };
    }
    try {
      const parsed = JSON.parse(window.localStorage.getItem(STORAGE_STATS_KEY) || '{}');
      return {
        tosses: Number(parsed.tosses || 0),
        maxBounces: Number(parsed.maxBounces || 0),
        sessionsCompleted: Number(parsed.sessionsCompleted || 0),
        xp: Number(parsed.xp || (Number(parsed.tosses || 0) * 6 + Number(parsed.sessionsCompleted || 0) * 25)),
        tricks: Number(parsed.tricks || 0),
      };
    } catch {
      return { tosses: 0, maxBounces: 0, sessionsCompleted: 0, xp: 0, tricks: 0 };
    }
  });

  // Flexible Pomodoro Focus Timer state (15/25/45m focus or 5/10m break)
  const [timerMode, setTimerMode] = useState<'focus' | 'break'>('focus');
  const [focusMinutes, setFocusMinutes] = useState<15 | 25 | 45>(25);
  const [breakMinutes, setBreakMinutes] = useState<5 | 10>(5);
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [timerRunning, setTimerRunning] = useState(false);

  const moodRef = useRef<PipMood>('idle');
  moodRef.current = mood;
  const soundOnRef = useRef(soundOn);
  soundOnRef.current = soundOn;
  const timerRunningRef = useRef(timerRunning);
  timerRunningRef.current = timerRunning;
  const outfitRef = useRef(outfit);
  outfitRef.current = outfit;
  const focusMinutesRef = useRef(focusMinutes);
  focusMinutesRef.current = focusMinutes;
  const breakMinutesRef = useRef(breakMinutes);
  breakMinutesRef.current = breakMinutes;

  const firstName = useMemo(() => {
    const clean = (displayName || '').trim().split(/\s+/)[0];
    return clean || '';
  }, [displayName]);

  const bond = useMemo(() => getBondProgress(stats.xp), [stats.xp]);

  const contextQuips = useMemo(() => {
    const hr = new Date().getHours();
    const lateNight = hr >= 22 || hr < 5;
    const morning = hr >= 5 && hr < 11;

    const base: string[] = [];
    if (unreadCount > 0) {
      base.push(`You've got ${unreadCount} new ${unreadCount === 1 ? 'ping' : 'pings'}!`);
    }
    if (route === 'study') {
      base.push('Deep focus! Want a sprint timer?', 'Ace that midterm!', 'Notes + coffee = unstoppable.');
    } else if (route === 'arena') {
      base.push('Undefeated energy today!', 'Mind-Reader streak time!', 'Go claim that crown!');
    } else if (route === 'lost_found') {
      base.push('Eagle eyes ON!', 'Hope everything gets returned!');
    } else if (route === 'messages') {
      base.push('Slide into those study DMs!', 'Catching up with friends?');
    } else if (route === 'events') {
      base.push('Save me a front-row seat!', 'Free pizza at campus events?');
    } else if (route === 'communities') {
      base.push('Found your campus crew yet?', 'Clubs make college memorable!');
    } else if (route === 'opportunities') {
      base.push('Manifesting that offer letter!', 'Hackathon weekend soon?');
    }

    if (lateNight) {
      base.push('Night owl squad!', '2 AM brilliance hits different.');
    } else if (morning) {
      base.push(firstName ? `Morning, ${firstName}! Coffee run?` : 'Morning! Coffee run?');
    } else {
      base.push(firstName ? `Hey ${firstName}! Toss me!` : 'Toss me across the screen!');
    }

    base.push('Double-tap me for a flip!', 'Check my sparkles menu!');
    return base;
  }, [route, unreadCount, firstName]);

  const updateStats = useCallback((updater: (prev: PipStats) => PipStats) => {
    setStats((prev) => {
      const next = updater(prev);
      try {
        window.localStorage.setItem(STORAGE_STATS_KEY, JSON.stringify(next));
      } catch {
        // Ignore quota errors
      }
      return next;
    });
  }, []);

  // Persist user customizations
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_OUTFIT_KEY, outfit);
    } catch {
      // Ignore
    }
  }, [outfit]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_SOUND_KEY, String(soundOn));
    } catch {
      // Ignore
    }
  }, [soundOn]);

  useEffect(() => {
    if (!docked) return;
    try {
      window.localStorage.setItem(STORAGE_TUCKED_KEY, String(tucked));
    } catch {
      // Ignore
    }
  }, [tucked, docked]);

  useEffect(() => {
    if (!docked) return;
    try {
      window.localStorage.setItem(STORAGE_SIDE_KEY, dockSide);
    } catch {
      // Ignore
    }
  }, [dockSide, docked]);

  // All 60fps physics & eye-tracking live in refs -> zero React re-renders per frame
  const physicsRef = useRef({
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    angle: 0,
    angularVelocity: 0,
    scaleX: 1,
    scaleY: 1,
    isDragging: false,
    isSettling: false,
    lastPointerX: 0,
    lastPointerY: 0,
    lastPointerTime: 0,
    pointerDownX: 0,
    pointerDownY: 0,
    lastTapTime: 0,
    flightBounces: 0,
    globalMouseX: 0,
    globalMouseY: 0,
    hasMouseMoved: false,
    eyeX: 0,
    eyeY: 0,
    scarfSway: 0,
    throwSamples: [] as Array<{ vx: number; vy: number; t: number }>,
    idlePhase: 0,
    lastInteractionTime: performance.now(),
    lastMouseMoveTime: 0,
    lastAmbientNudgeTime: performance.now(),
    lastReactionEventTime: 0,
    wanderTargetX: 0,
    wanderTargetY: 0,
    nextWanderTime: 0,
    speechTimer: 0 as number | ReturnType<typeof setTimeout>,
    dizzyTimer: 0 as number | ReturnType<typeof setTimeout>,
    quipIndex: 0,
  });

  const getRestingMood = useCallback((): PipMood => {
    if (timerRunningRef.current) return 'studying';
    if (outfitRef.current === 'lofi') return 'vibing';
    return 'idle';
  }, []);

  const showReaction = useCallback(
    (nextMood: PipMood, text: string, duration = 1400, followWithDizzy = false) => {
      physicsRef.current.lastInteractionTime = performance.now();
      setMood(nextMood);
      setSpeech(text);
      window.clearTimeout(physicsRef.current.speechTimer as number);
      window.clearTimeout(physicsRef.current.dizzyTimer as number);

      if (followWithDizzy) {
        physicsRef.current.dizzyTimer = window.setTimeout(() => {
          setMood('dizzy');
          setSpeech('Whoa...');
          physicsRef.current.speechTimer = window.setTimeout(() => {
            setMood(getRestingMood());
            setSpeech('');
          }, 950);
        }, 650);
      } else {
        physicsRef.current.speechTimer = window.setTimeout(() => {
          setMood((prev) => (prev === nextMood ? getRestingMood() : prev));
          setSpeech('');
        }, duration);
      }
    },
    [getRestingMood],
  );

  // Sync resting mood when outfit or timer changes
  useEffect(() => {
    if (moodRef.current === 'idle' || moodRef.current === 'studying' || moodRef.current === 'vibing') {
      setMood(getRestingMood());
    }
  }, [timerRunning, outfit, getRestingMood]);

  const dismissSpeech = useCallback(() => {
    window.clearTimeout(physicsRef.current.speechTimer as number);
    setSpeech('');
    if (
      moodRef.current !== 'grabbed' &&
      moodRef.current !== 'scream' &&
      moodRef.current !== 'ouch'
    ) {
      setMood(getRestingMood());
    }
  }, [getRestingMood]);

  // Welcome wave once per session when opening Campusly
  useEffect(() => {
    if (!docked || tucked) return;
    try {
      if (window.sessionStorage.getItem(SESSION_WELCOMED_KEY) === '1') return;
      window.sessionStorage.setItem(SESSION_WELCOMED_KEY, '1');
    } catch {
      // Ignore storage restrictions
    }
    const timer = window.setTimeout(() => {
      if (physicsRef.current.isDragging) return;
      const hr = new Date().getHours();
      const greet =
        hr < 12
          ? firstName
            ? `Morning, ${firstName}!`
            : 'Good morning!'
          : hr < 18
            ? firstName
              ? `Hey ${firstName}! Ready?`
              : 'Hey! Good to see you!'
            : firstName
              ? `Evening, ${firstName}!`
              : 'Night owl mode!';
      showReaction('waving', greet, 2800);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [docked, tucked, firstName, showReaction]);

  // Contextual reactions from across Campusly (quests, messages, likes, milestones, study breaks)
  useEffect(() => {
    if (!docked) return;
    return subscribePipEvents((detail: PipEventDetail) => {
      if (tucked || physicsRef.current.isDragging) return;
      const now = performance.now();
      const isMajor =
        detail.type === 'quest_complete' ||
        detail.type === 'milestone' ||
        detail.type === 'group_joined' ||
        detail.type === 'surprise';

      // Rate-limit minor reactions so Pip feels attentive, never spammy
      if (!isMajor && now - physicsRef.current.lastReactionEventTime < 14_000) {
        return;
      }
      physicsRef.current.lastReactionEventTime = now;

      if (detail.type === 'quest_complete' || detail.type === 'milestone' || detail.type === 'hot_take_voted') {
        setCelebrateKey((k) => k + 1);
        setHeartKey((k) => k + 1);
        if (!isReducedMotion) {
          physicsRef.current.vy = -340;
          physicsRef.current.angularVelocity = 380;
          physicsRef.current.isSettling = true;
        }
        playPipChirp('complete', soundOnRef.current);
        vibrate([16, 26, 16]);
        showReaction(
          'celebrating',
          detail.message || (detail.title ? `Crushed "${detail.title}"!` : 'Milestone unlocked!'),
          3400,
        );
      } else if (detail.type === 'daily_hot_take') {
        if (!isReducedMotion) {
          physicsRef.current.vy = -250;
          physicsRef.current.isSettling = true;
        }
        playPipChirp('happy', soundOnRef.current);
        showReaction('surprised', detail.message || "Today's Hot Take is live!", 3200);
      } else if (detail.type === 'group_joined') {
        setCelebrateKey((k) => k + 1);
        playPipChirp('happy', soundOnRef.current);
        showReaction('celebrating', detail.message || 'Welcome to the crew!', 2600);
      } else if (detail.type === 'mention_received') {
        if (!isReducedMotion) {
          physicsRef.current.vy = -190;
          physicsRef.current.isSettling = true;
        }
        playPipChirp('happy', soundOnRef.current);
        showReaction('surprised', detail.message || 'Someone @mentioned you!', 2600);
      } else if (detail.type === 'notification' || detail.type === 'message_received') {
        if (!isReducedMotion) {
          physicsRef.current.vy = -140;
          physicsRef.current.isSettling = true;
        }
        showReaction(
          'curious',
          detail.message || (detail.type === 'message_received' ? 'New message!' : 'New ping!'),
          2200,
        );
      } else if (detail.type === 'reaction_sent') {
        setHeartKey((k) => k + 1);
        showReaction('happy', detail.message || 'Spreading good vibes!', 1500);
      } else if (detail.type === 'surprise') {
        if (!isReducedMotion) {
          physicsRef.current.vy = -240;
          physicsRef.current.isSettling = true;
        }
        showReaction('surprised', detail.message || 'Whoa! Didn’t expect that!', 2400);
      } else if (detail.type === 'study_break') {
        showReaction('waving', detail.message || 'Quick stretch & water break?', 3200);
      } else if (detail.type === 'welcome') {
        showReaction('waving', detail.message || 'Hey there!', 2400);
      }
    });
  }, [docked, tucked, isReducedMotion, showReaction]);

  // Gentle study-break encouragement after 45 minutes of active focus
  useEffect(() => {
    if (!docked || tucked) return;
    const id = window.setInterval(() => {
      if (document.visibilityState !== 'visible' || physicsRef.current.isDragging || hubOpen) return;
      showReaction('waving', '45m in! Quick stretch & water?', 3600);
    }, 45 * 60 * 1000);
    return () => window.clearInterval(id);
  }, [docked, tucked, hubOpen, showReaction]);

  // Live Pomodoro countdown interval (pure state tick; completion effects run in dedicated effect)
  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  useEffect(() => {
    if (!timerRunning || secondsLeft > 0) return;
    setTimerRunning(false);
    playPipChirp('complete', soundOnRef.current);
    vibrate([30, 40, 30]);
    if (timerMode === 'focus') {
      updateStats((s) => ({
        ...s,
        sessionsCompleted: s.sessionsCompleted + 1,
        xp: s.xp + 25,
      }));
      setHeartKey((k) => k + 1);
      setCelebrateKey((k) => k + 1);
      physicsRef.current.vy = -340;
      physicsRef.current.angularVelocity = 420;
      physicsRef.current.isSettling = true;
      showReaction('celebrating', `Focus done! Take ${breakMinutesRef.current}m!`, 2800);
      setTimerMode('break');
      setSecondsLeft(breakMinutesRef.current * 60);
    } else {
      showReaction('happy', 'Break over — ready to roll!', 2200);
      setTimerMode('focus');
      setSecondsLeft(focusMinutesRef.current * 60);
    }
  }, [timerRunning, secondsLeft, timerMode, showReaction, updateStats]);

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    setIsReducedMotion(Boolean(mq?.matches));
    const listener = (e: MediaQueryListEvent) => setIsReducedMotion(e.matches);
    mq?.addEventListener('change', listener);
    return () => mq?.removeEventListener('change', listener);
  }, []);

  // Track cursor softly for Pip's eye-following
  useEffect(() => {
    if (isReducedMotion) return;
    const onMove = (e: PointerEvent) => {
      physicsRef.current.globalMouseX = e.clientX;
      physicsRef.current.globalMouseY = e.clientY;
      physicsRef.current.hasMouseMoved = true;
      physicsRef.current.lastMouseMoveTime = performance.now();
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, [isReducedMotion]);

  // Natural blinking loop when idle/studying/vibing/curious
  useEffect(() => {
    if (isReducedMotion) return;
    let blinkTimeout = 0;
    let openTimeout = 0;

    const scheduleBlink = () => {
      const delay = 2500 + Math.random() * 2800;
      blinkTimeout = window.setTimeout(() => {
        if (
          document.visibilityState === 'visible' &&
          (moodRef.current === 'idle' ||
            moodRef.current === 'studying' ||
            moodRef.current === 'vibing' ||
            moodRef.current === 'curious')
        ) {
          setIsBlinking(true);
          openTimeout = window.setTimeout(() => {
            setIsBlinking(false);
            scheduleBlink();
          }, 130);
        } else {
          scheduleBlink();
        }
      }, delay);
    };

    scheduleBlink();
    return () => {
      window.clearTimeout(blinkTimeout);
      window.clearTimeout(openTimeout);
    };
  }, [isReducedMotion]);

  useEffect(() => {
    if (isReducedMotion || tucked) return;

    let rafId = 0;
    let lastTs = performance.now();
    let lastIdlePaintTs = 0;
    let paused = document.visibilityState === 'hidden';

    const step = (now: number) => {
      if (paused) {
        rafId = 0;
        return;
      }
      const p = physicsRef.current;
      const isIdle =
        !p.isDragging &&
        !p.isSettling &&
        Math.abs(p.x) < 0.5 &&
        Math.abs(p.y) < 0.5 &&
        Math.abs(p.vx) < 5 &&
        Math.abs(p.vy) < 5 &&
        Math.abs(p.angularVelocity) < 12;

      if (isIdle && now - lastIdlePaintTs < 42) {
        rafId = requestAnimationFrame(step);
        return;
      }
      if (isIdle) {
        lastIdlePaintTs = now;
      }

      const dt = Math.min(0.05, Math.max(0.004, (now - lastTs) / 1000));
      lastTs = now;
      const el = bodyRef.current;
      const anchor = containerRef.current;

      if (el && anchor) {
        if (!p.isDragging) {
          const speed = Math.hypot(p.vx, p.vy);
          const distFromHome = Math.hypot(p.x, p.y);

          if (p.isSettling || (speed < 45 && distFromHome > 1.5)) {
            p.isSettling = true;
            const springK = 56;
            const damping = 9.2;
            const ax = -springK * p.x - damping * p.vx;
            const ay = -springK * p.y - damping * p.vy;
            p.vx += ax * dt;
            p.vy += ay * dt;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.angle += (-p.angle * 11 - p.angularVelocity * 0.42) * dt;
            p.angularVelocity *= Math.pow(0.05, dt);
            p.scaleX += (1 - p.scaleX) * Math.min(1, dt * 13);
            p.scaleY += (1 - p.scaleY) * Math.min(1, dt * 13);

            if (distFromHome < 0.8 && Math.hypot(p.vx, p.vy) < 8 && Math.abs(p.angle) < 1.5) {
              p.x = 0;
              p.y = 0;
              p.vx = 0;
              p.vy = 0;
              p.angle = 0;
              p.angularVelocity = 0;
              p.scaleX = 1;
              p.scaleY = 1;
              p.isSettling = false;
              p.flightBounces = 0;
            }
          } else if (distFromHome > 0.5 || speed > 5 || Math.abs(p.angularVelocity) > 12) {
            const gravity = 1520;
            const friction = Math.pow(0.46, dt);
            p.vy += gravity * dt;
            p.vx *= friction;
            p.vy *= Math.pow(0.76, dt);
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.angle += p.angularVelocity * dt;
            p.angularVelocity *= Math.pow(0.38, dt);

            const stretch = Math.min(0.28, speed / 2500);
            p.scaleX = 1 - stretch * 0.48;
            p.scaleY = 1 + stretch;

            const rect = anchor.getBoundingClientRect();
            const minX = -rect.left + 8;
            const maxX = window.innerWidth - rect.right - 8;
            const minY = -rect.top + 8;
            const maxY = window.innerHeight - rect.bottom - 8;
            const restitution = 0.68;

            let hitEdge = false;
            let impactSpeed = 0;

            if (p.x < minX) {
              p.x = minX;
              impactSpeed = Math.abs(p.vx);
              p.vx = Math.abs(p.vx) * restitution;
              p.scaleX = 0.72;
              p.scaleY = 1.28;
              hitEdge = true;
            } else if (p.x > maxX) {
              p.x = maxX;
              impactSpeed = Math.abs(p.vx);
              p.vx = -Math.abs(p.vx) * restitution;
              p.scaleX = 0.72;
              p.scaleY = 1.28;
              hitEdge = true;
            }

            if (p.y < minY) {
              p.y = minY;
              impactSpeed = Math.max(impactSpeed, Math.abs(p.vy));
              p.vy = Math.abs(p.vy) * restitution;
              p.scaleX = 1.3;
              p.scaleY = 0.7;
              hitEdge = true;
            } else if (p.y > maxY) {
              p.y = maxY;
              impactSpeed = Math.max(impactSpeed, Math.abs(p.vy));
              p.vy = -Math.abs(p.vy) * restitution;
              p.vx *= 0.86;
              p.scaleX = 1.32;
              p.scaleY = 0.68;
              hitEdge = true;
            }

            if (hitEdge && impactSpeed > 300) {
              p.flightBounces += 1;
              const bounces = p.flightBounces;
              updateStats((s) => ({
                ...s,
                maxBounces: Math.max(s.maxBounces, bounces),
                xp: s.xp + (bounces >= 3 ? 6 : 2),
              }));
              p.angularVelocity = (p.vx >= 0 ? 1 : -1) * Math.min(500, impactSpeed * 0.36);
              playPipChirp(bounces >= 3 ? 'flip' : 'bonk', soundOnRef.current);
              vibrate(14);
              const quip =
                bounces >= 4
                  ? `${bounces}x RICOCHET PRO!`
                  : bounces === 3
                    ? '3x WALL COMBO!'
                    : bounces === 2
                      ? '2x BOUNCE!'
                      : OUCH_QUIPS[Math.floor(Math.random() * OUCH_QUIPS.length)];
              showReaction(bounces >= 3 ? 'celebrating' : 'ouch', quip, 980, impactSpeed > 640);
            }

            if (Math.hypot(p.vx, p.vy) < 95 && p.y >= maxY - 12) {
              p.isSettling = true;
            }
          } else {
            // Cozy idle breathing, caffeinated jitter, dancing groove, vibing sway, celebration bounce, or sleepy nap
            const curMood = moodRef.current;
            const phaseSpeed =
              curMood === 'caffeinated'
                ? 11.5
                : curMood === 'dancing'
                  ? 9.8
                  : curMood === 'celebrating' || curMood === 'oracle'
                    ? 8.5
                    : curMood === 'waving'
                      ? 6.2
                      : curMood === 'vibing'
                        ? 4.2
                        : 2.5;
            p.idlePhase += dt * phaseSpeed;
            const sleepy = curMood === 'sleepy';
            const amp =
              curMood === 'caffeinated'
                ? 4.2
                : curMood === 'dancing' || curMood === 'celebrating'
                  ? 5.5
                  : sleepy
                    ? 1.4
                    : 2.6;
            const breathY = Math.sin(p.idlePhase * (sleepy ? 0.65 : 1)) * amp;
            const breathScale = 1 + Math.sin(p.idlePhase * (sleepy ? 0.65 : 1)) * 0.028;
            const tiltAnim =
              curMood === 'dizzy'
                ? Math.sin(p.idlePhase * 5.2) * 8
                : curMood === 'dancing'
                  ? Math.sin(p.idlePhase * 0.9) * 11
                  : curMood === 'celebrating'
                    ? Math.sin(p.idlePhase * 1.6) * 7
                    : curMood === 'waving'
                      ? Math.sin(p.idlePhase * 1.1) * 4
                      : curMood === 'curious' || curMood === 'oracle'
                        ? 7.5
                        : curMood === 'vibing'
                          ? Math.sin(p.idlePhase) * 4.5
                          : curMood === 'caffeinated'
                            ? Math.sin(p.idlePhase * 1.9) * 5
                            : 0;

            if (
              docked &&
              curMood === 'idle' &&
              !timerRunningRef.current &&
              now - p.lastInteractionTime > 45_000
            ) {
              setMood('sleepy');
            } else if (
              docked &&
              curMood === 'idle' &&
              !timerRunningRef.current &&
              now - p.lastAmbientNudgeTime > 240_000
            ) {
              // Very occasional friendly wave or gentle campus challenge (max once per 4 mins)
              p.lastAmbientNudgeTime = now;
              const nudges = [
                'Up for a quick Quest?',
                'Need a 25m focus sprint?',
                'Just checking in!',
              ];
              showReaction(
                'waving',
                nudges[Math.floor(Math.random() * nudges.length)],
                2600,
              );
            }

            el.style.transform = `translate3d(0px, ${breathY.toFixed(2)}px, 0) rotate(${tiltAnim.toFixed(1)}deg) scale(${breathScale.toFixed(3)}, ${(2 - breathScale).toFixed(3)})`;
          }
        }

        const isActiveFlight =
          p.isDragging ||
          p.isSettling ||
          Math.hypot(p.x, p.y) > 0.5 ||
          Math.hypot(p.vx, p.vy) > 5 ||
          Math.abs(p.angularVelocity) > 12;
        if (isActiveFlight) {
          el.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0) rotate(${p.angle.toFixed(1)}deg) scale(${p.scaleX.toFixed(3)}, ${p.scaleY.toFixed(3)})`;
        }

        // Dynamic soft ground shadow
        if (shadowRef.current) {
          const dist = Math.hypot(p.x, p.y);
          const shadowScale = Math.max(0.28, 1 - dist / 260);
          const shadowOpacity = Math.max(0.08, 0.32 - dist / 420);
          shadowRef.current.style.transform = `scale(${shadowScale.toFixed(2)})`;
          shadowRef.current.style.opacity = shadowOpacity.toFixed(2);
        }

        // Smooth eye pupil tracking toward cursor OR curious autonomous look-around when cursor is idle
        if (leftPupilRef.current && rightPupilRef.current) {
          const pointerRecentlyMoved = p.hasMouseMoved && now - p.lastMouseMoveTime < 4500;
          let targetX = p.wanderTargetX;
          let targetY = p.wanderTargetY;

          if (pointerRecentlyMoved) {
            const rect = el.getBoundingClientRect();
            const cx = rect.left + rect.width * 0.5;
            const cy = rect.top + rect.height * 0.42;
            const dx = p.globalMouseX - cx;
            const dy = p.globalMouseY - cy;
            const dist = Math.hypot(dx, dy) || 1;
            const maxOffset = 2.6;
            targetX = (dx / dist) * Math.min(maxOffset, dist / 48);
            targetY = (dy / dist) * Math.min(maxOffset, dist / 48);
          } else if (now >= p.nextWanderTime) {
            // Natural periodic look-around (left, up-left, center, right)
            const spots: Array<[number, number]> = [
              [-2.2, -0.6],
              [0, 0],
              [2.0, -0.8],
              [-1.4, 0.9],
              [0.6, -1.3],
            ];
            const pick = spots[Math.floor(Math.random() * spots.length)];
            p.wanderTargetX = pick[0];
            p.wanderTargetY = pick[1];
            p.nextWanderTime = now + 2200 + Math.random() * 2600;
            targetX = pick[0];
            targetY = pick[1];
          }

          p.eyeX += (targetX - p.eyeX) * Math.min(1, dt * (pointerRecentlyMoved ? 14 : 6));
          p.eyeY += (targetY - p.eyeY) * Math.min(1, dt * (pointerRecentlyMoved ? 14 : 6));
          const t = `translate(${p.eyeX.toFixed(2)}, ${p.eyeY.toFixed(2)})`;
          leftPupilRef.current.setAttribute('transform', t);
          rightPupilRef.current.setAttribute('transform', t);
        }

        // Subtle scarf tail flutter driven by horizontal motion + idle breeze
        if (scarfTailRef.current) {
          const breeze = Math.sin(p.idlePhase * 1.4) * 3.5;
          const targetSway = Math.max(-24, Math.min(24, -p.vx * 0.025 + breeze));
          p.scarfSway += (targetSway - p.scarfSway) * Math.min(1, dt * 10);
          scarfTailRef.current.setAttribute(
            'transform',
            `rotate(${p.scarfSway.toFixed(1)} 56 64)`,
          );
        }
      }

      rafId = requestAnimationFrame(step);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        paused = true;
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else {
        paused = false;
        lastTs = performance.now();
        if (!rafId) rafId = requestAnimationFrame(step);
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    if (!paused) {
      rafId = requestAnimationFrame(step);
    }
    return () => {
      paused = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [isReducedMotion, docked, tucked, showReaction, updateStats]);

  const doFlipTrick = useCallback(() => {
    const p = physicsRef.current;
    p.vy = -380;
    p.angularVelocity = 680;
    p.isSettling = true;
    setHeartKey((k) => k + 1);
    updateStats((s) => ({ ...s, tricks: s.tricks + 1, xp: s.xp + 8 }));
    playPipChirp('flip', soundOnRef.current);
    vibrate([12, 24, 12]);
    showReaction('happy', '360° Owl Flip!', 1500);
  }, [showReaction, updateStats]);

  const doDanceTrick = useCallback(() => {
    const p = physicsRef.current;
    p.vy = -210;
    p.isSettling = true;
    setCelebrateKey((k) => k + 1);
    updateStats((s) => ({ ...s, tricks: s.tricks + 1, xp: s.xp + 8 }));
    playPipChirp('dance', soundOnRef.current);
    vibrate([10, 18, 10]);
    showReaction('dancing', 'Campus groove mode!', 2600);
  }, [showReaction, updateStats]);

  const askCampusOracle = useCallback(() => {
    const pick = ORACLE_ANSWERS[Math.floor(Math.random() * ORACLE_ANSWERS.length)];
    setOracleVerdict(pick);
    const p = physicsRef.current;
    p.vy = -230;
    p.isSettling = true;
    updateStats((s) => ({ ...s, tricks: s.tricks + 1, xp: s.xp + 5 }));
    playPipChirp('happy', soundOnRef.current);
    vibrate(10);
    showReaction('oracle', pick, 3200);
  }, [showReaction, updateStats]);

  const feedEspresso = () => {
    setHubOpen(false);
    const p = physicsRef.current;
    p.vy = -310;
    p.isSettling = true;
    updateStats((s) => ({ ...s, xp: s.xp + 6 }));
    playPipChirp('flip', soundOnRef.current);
    vibrate(15);
    showReaction('caffeinated', 'ESPRESSO ZOOMIES!!', 3200);
  };

  const feedPizza = () => {
    setHubOpen(false);
    const p = physicsRef.current;
    p.vy = -220;
    p.isSettling = true;
    setHeartKey((k) => k + 1);
    updateStats((s) => ({ ...s, xp: s.xp + 6 }));
    playPipChirp('happy', soundOnRef.current);
    vibrate(10);
    showReaction('happy', 'Best campus slice ever!', 2200);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDismissedHint(true);

    const p = physicsRef.current;
    p.lastInteractionTime = performance.now();
    p.isDragging = true;
    p.isSettling = false;
    p.flightBounces = 0;
    p.vx = 0;
    p.vy = 0;
    p.angularVelocity = 0;
    p.angle = 0;
    p.scaleX = 1.09;
    p.scaleY = 0.91;
    p.pointerDownX = e.clientX;
    p.pointerDownY = e.clientY;
    p.lastPointerX = e.clientX;
    p.lastPointerY = e.clientY;
    p.lastPointerTime = performance.now();
    p.throwSamples = [];
    setMood('grabbed');
    setSpeech('');
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = physicsRef.current;
    if (!p.isDragging) return;
    const now = performance.now();
    const dt = Math.max(0.004, (now - p.lastPointerTime) / 1000);
    const dx = e.clientX - p.lastPointerX;
    const dy = e.clientY - p.lastPointerY;

    p.x += dx;
    p.y += dy;
    p.angle = Math.max(-26, Math.min(26, dx * 0.95));

    const vx = dx / dt;
    const vy = dy / dt;
    p.throwSamples.push({ vx, vy, t: now });
    if (p.throwSamples.length > 6) p.throwSamples.shift();

    p.lastPointerX = e.clientX;
    p.lastPointerY = e.clientY;
    p.lastPointerTime = now;

    if (bodyRef.current) {
      bodyRef.current.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0) rotate(${p.angle.toFixed(1)}deg) scale(1.09, 0.91)`;
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = physicsRef.current;
    if (!p.isDragging) return;
    p.isDragging = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }

    const movedDist = Math.hypot(e.clientX - p.pointerDownX, e.clientY - p.pointerDownY);

    if (isReducedMotion) {
      p.x = 0;
      p.y = 0;
      setHeartKey((k) => k + 1);
      showReaction('happy', contextQuips[p.quipIndex++ % contextQuips.length], 1500);
      return;
    }

    const now = performance.now();
    const recent = p.throwSamples.filter((s) => now - s.t < 110);
    if (recent.length > 0 && movedDist > 12) {
      const avgVx = recent.reduce((acc, s) => acc + s.vx, 0) / recent.length;
      const avgVy = recent.reduce((acc, s) => acc + s.vy, 0) / recent.length;
      p.vx = Math.max(-2600, Math.min(2600, avgVx));
      p.vy = Math.max(-2600, Math.min(2600, avgVy));
    }

    const throwSpeed = movedDist > 12 ? Math.hypot(p.vx, p.vy) : 0;
    if (throwSpeed > 820) {
      updateStats((s) => ({ ...s, tosses: s.tosses + 1, xp: s.xp + 8 }));
      p.angularVelocity = (p.vx >= 0 ? 1 : -1) * Math.min(720, throwSpeed * 0.42);
      vibrate(12);
      showReaction('scream', 'AAAAAAAHHHHH!', 1350);
    } else if (throwSpeed > 220) {
      updateStats((s) => ({ ...s, tosses: s.tosses + 1, xp: s.xp + 5 }));
      p.angularVelocity = (p.vx >= 0 ? 1 : -1) * 150;
      playPipChirp('happy', soundOnRef.current);
      showReaction('happy', 'Weeee!', 950);
    } else {
      // Check for double-tap -> barrel flip!
      if (now - p.lastTapTime < 340) {
        p.lastTapTime = 0;
        doFlipTrick();
      } else {
        p.lastTapTime = now;
        p.vy = -260;
        p.isSettling = true;
        setHeartKey((k) => k + 1);
        updateStats((s) => ({ ...s, xp: s.xp + 3 }));
        playPipChirp('happy', soundOnRef.current);
        vibrate(8);
        const quip = contextQuips[p.quipIndex++ % contextQuips.length];
        showReaction('happy', quip, 1550);
      }
    }
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = physicsRef.current;
    if (!p.isDragging) return;
    p.isDragging = false;
    p.isSettling = true;
    p.vx = 0;
    p.vy = 0;
    p.angularVelocity = 0;
    p.throwSamples = [];
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    setMood(getRestingMood());
  };

  // Tucked edge pill on mobile/desktop when user wants pure reading space
  if (docked && tucked) {
    return (
      <button
        type="button"
        onClick={() => {
          setTucked(false);
          showReaction('waving', 'I am back!', 1400);
        }}
        aria-label="Bring Pip back"
        className={`fixed bottom-[calc(env(safe-area-inset-bottom,0px)+84px)] lg:bottom-6 z-40 min-h-[44px] py-2 bg-white/95 dark:bg-[#161D2B]/95 border border-slate-900/12 dark:border-white/12 shadow-lg backdrop-blur-md flex items-center gap-2 text-xs font-semibold text-[#121417] dark:text-white transition-all cursor-pointer ${
          dockSide === 'left'
            ? 'left-0 pr-3 pl-2.5 rounded-r-2xl border-l-0 hover:pr-4'
            : 'right-0 pl-3 pr-2.5 rounded-l-2xl border-r-0 hover:pl-4'
        }`}
      >
        <span className="w-6 h-6 rounded-full bg-[#2553FF] text-white flex items-center justify-center text-[11px] font-bold">
          P
        </span>
        {timerRunning && (
          <span className="font-mono text-[11px] tabular-nums text-[#2553FF] dark:text-[#6E92FF]">
            {formatTimer(secondsLeft)}
          </span>
        )}
      </button>
    );
  }

  const wingFlap =
    mood === 'scream' ||
    mood === 'grabbed' ||
    mood === 'caffeinated' ||
    mood === 'celebrating' ||
    mood === 'dancing';
  const wingJoy = mood === 'happy' || mood === 'vibing' || mood === 'surprised' || mood === 'oracle';
  const wingWave = mood === 'waving';
  const totalSeconds = timerMode === 'focus' ? focusMinutes * 60 : breakMinutes * 60;
  const timerProgress = Math.max(0, Math.min(100, ((totalSeconds - secondsLeft) / totalSeconds) * 100));

  return (
    <>
      <div
        ref={containerRef}
        className={
          docked
            ? `fixed bottom-[calc(env(safe-area-inset-bottom,0px)+84px)] lg:bottom-6 z-40 select-none flex flex-col items-center ${
                dockSide === 'left'
                  ? 'left-3 sm:left-4 lg:left-6'
                  : 'right-3 sm:right-4 lg:right-6'
              }`
            : 'relative inline-flex flex-col items-center select-none'
        }
      >
        {/* Grounded Ambient Shadow */}
        <div
          ref={shadowRef}
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-1 left-1/2 -translate-x-1/2 w-12 h-2.5 rounded-full bg-slate-900/25 dark:bg-black/55 blur-[4px] transition-opacity"
        />

        {/* Subtle Companion Hub Trigger (docked mode only) */}
        {docked && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setDismissedHint(true);
              setHubOpen((o) => !o);
            }}
            aria-label="Open Pip companion menu"
            title="Pip's outfits, position & study timer"
            className={`absolute -top-2 z-20 w-7 h-7 rounded-full bg-white dark:bg-[#192130] border border-slate-900/12 dark:border-white/15 shadow-sm flex items-center justify-center text-[#2553FF] dark:text-[#6E92FF] hover:scale-110 active:scale-95 transition-transform cursor-pointer ${
              dockSide === 'left' ? '-right-2' : '-left-2'
            }`}
          >
            {timerRunning ? <Timer className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5" />}
          </button>
        )}

        <div
          ref={bodyRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onMouseEnter={() => {
            physicsRef.current.lastInteractionTime = performance.now();
            if (mood === 'sleepy') setMood(getRestingMood());
          }}
          role="button"
          tabIndex={0}
          aria-label="Pip, Campusly owl mascot. Tap to chat, double-tap for a flip, or drag and toss Pip across the screen!"
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setHeartKey((k) => k + 1);
              playPipChirp('happy', soundOnRef.current);
              const quip = contextQuips[physicsRef.current.quipIndex++ % contextQuips.length];
              showReaction('happy', quip, 1500);
            }
          }}
          className="relative w-[72px] h-[72px] sm:w-[78px] sm:h-[78px] cursor-grab active:cursor-grabbing touch-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2553FF] rounded-full will-change-transform"
        >
          {/* Dismissible Expressive Speech Bubble */}
          {speech && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                dismissSpeech();
              }}
              aria-label="Dismiss Pip message"
              title="Tap to dismiss"
              className={`absolute -top-11 whitespace-nowrap max-w-[min(220px,calc(100vw-2rem))] truncate px-3 py-1 rounded-xl bg-[#121417] dark:bg-white text-white dark:text-[#121417] text-[11px] font-bold tracking-tight shadow-lg z-30 cursor-pointer transition-opacity hover:opacity-90 ${
                dockSide === 'left'
                  ? 'left-0 sm:left-1/2 sm:-translate-x-1/2'
                  : 'right-0 sm:left-1/2 sm:right-auto sm:-translate-x-1/2'
              }`}
            >
              {speech}
              <span
                className={`absolute -bottom-1 w-2 h-2 rotate-45 bg-[#121417] dark:bg-white ${
                  dockSide === 'left'
                    ? 'left-6 sm:left-1/2 sm:-translate-x-1/2'
                    : 'right-6 sm:left-1/2 sm:right-auto sm:-translate-x-1/2'
                }`}
              />
            </button>
          )}

          {/* Warm Focus Aura when Timer Runs */}
          {timerRunning && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -inset-1.5 rounded-full bg-indigo-500/20 dark:bg-blue-400/22 blur-md animate-pulse"
            />
          )}

          {/* Celebration Confetti Sparkles */}
          {celebrateKey > 0 && (mood === 'celebrating' || mood === 'dancing') && (
            <div
              key={celebrateKey}
              aria-hidden="true"
              className="pointer-events-none absolute -top-4 inset-x-0 flex items-center justify-center gap-1.5 animate-pip-heart"
            >
              <span className="w-2 h-2 rounded-full bg-[#F9632B]" />
              <span className="w-2 h-2 rotate-45 bg-[#FBBF24]" />
              <span className="w-2 h-2 rounded-full bg-[#2553FF]" />
            </div>
          )}

          {/* Heart Pop on Pet/Tap */}
          {heartKey > 0 && mood === 'happy' && (
            <div
              key={heartKey}
              aria-hidden="true"
              className="pointer-events-none absolute -top-2 right-0 text-[#F9632B] animate-pip-heart"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
              </svg>
            </div>
          )}

          {/* Floating Music Notes when Lo-Fi Vibing or Dancing */}
          {((outfit === 'lofi' && mood === 'vibing') || mood === 'dancing') && !speech && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-3 right-0 text-xs font-bold text-[#F9632B] animate-pip-z"
            >
              ♪
            </div>
          )}

          {/* Sleepy Floating Zs */}
          {mood === 'sleepy' && !speech && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-3 right-1 font-display text-xs font-bold text-[#2553FF] dark:text-[#7B9BFF] animate-pip-z"
            >
              z
            </div>
          )}

          {/* Quiet First-Time Hint */}
          {!dismissedHint && !speech && docked && mood === 'idle' && (
            <div className="hidden lg:block absolute -top-10 right-0 whitespace-nowrap px-2.5 py-1 rounded-lg bg-white/95 dark:bg-[#192130]/95 border border-slate-200/80 dark:border-white/10 text-[11px] font-semibold text-slate-700 dark:text-slate-200 shadow-sm pointer-events-none">
              Tap, double-tap, or toss Pip
            </div>
          )}

          {/* Layered Art-Directed Pip Character SVG */}
          <svg
            viewBox="0 0 96 102"
            className="w-full h-full drop-shadow-[0_6px_12px_rgba(23,43,107,0.28)]"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id={`pipBody-${uid}`} x1="20%" y1="8%" x2="80%" y2="95%">
                <stop offset="0%" stopColor="#3B6BFF" />
                <stop offset="55%" stopColor="#2553FF" />
                <stop offset="100%" stopColor="#1635B5" />
              </linearGradient>
              <linearGradient id={`pipWing-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#2855F0" />
                <stop offset="100%" stopColor="#132C96" />
              </linearGradient>
              <linearGradient id={`pipBelly-${uid}`} x1="50%" y1="0%" x2="50%" y2="100%">
                <stop offset="0%" stopColor="#FFFFFF" />
                <stop offset="100%" stopColor="#E6EEFF" />
              </linearGradient>
              <linearGradient id={`pipScarf-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#FF7A3D" />
                <stop offset="55%" stopColor="#F9632B" />
                <stop offset="100%" stopColor="#DC4616" />
              </linearGradient>
              <linearGradient id={`pipBeak-${uid}`} x1="50%" y1="0%" x2="50%" y2="100%">
                <stop offset="0%" stopColor="#FFB547" />
                <stop offset="100%" stopColor="#F2741F" />
              </linearGradient>
              <radialGradient id={`pipLens-${uid}`} cx="35%" cy="30%" r="70%">
                <stop offset="0%" stopColor="#FFFFFF" />
                <stop offset="100%" stopColor="#EEF3FF" />
              </radialGradient>
            </defs>

            <g transform="translate(0, 6)">
              {/* Dizzy Orbiting Stars */}
              {(mood === 'ouch' || mood === 'dizzy') && (
                <g className="animate-pip-orbit">
                  <path
                    d="M28 14 L29.4 17.2 L32.8 17.5 L30.2 19.7 L31 23 L28 21.2 L25 23 L25.8 19.7 L23.2 17.5 L26.6 17.2 Z"
                    fill="#FBBF24"
                  />
                  <path
                    d="M68 12 L69.1 14.6 L72 14.9 L69.8 16.7 L70.5 19.4 L68 18 L65.5 19.4 L66.2 16.7 L64 14.9 L66.9 14.6 Z"
                    fill="#F9632B"
                  />
                  <circle cx="48" cy="9" r="2.2" fill="#FDE047" />
                </g>
              )}

              {/* Little Feet */}
              <g
                transform={
                  mood === 'grabbed'
                    ? 'translate(0, 3)'
                    : mood === 'happy' || mood === 'caffeinated'
                      ? 'translate(0, -1.5)'
                      : undefined
                }
              >
                <ellipse cx="36" cy="84" rx="8.5" ry="4.5" fill="#F2741F" />
                <ellipse cx="34" cy="83" rx="3" ry="1.6" fill="#FFB547" opacity="0.7" />
                <ellipse cx="60" cy="84" rx="8.5" ry="4.5" fill="#F2741F" />
                <ellipse cx="58" cy="83" rx="3" ry="1.6" fill="#FFB547" opacity="0.7" />
              </g>

              {/* Expressive Wings */}
              <path
                d="M21 44 C10 47, 9 63, 18 67 C23 69, 27 61, 26 52 Z"
                fill={`url(#pipWing-${uid})`}
                transform={
                  wingFlap
                    ? 'rotate(46 21 48) translate(-5, -8)'
                    : wingJoy
                      ? 'rotate(24 21 48) translate(-2, -3)'
                      : 'rotate(4 21 48)'
                }
              />
              <path
                d="M75 44 C86 47, 87 63, 78 67 C73 69, 69 61, 70 52 Z"
                fill={`url(#pipWing-${uid})`}
                transform={
                  wingWave
                    ? 'rotate(-62 75 48) translate(6, -12)'
                    : wingFlap
                      ? 'rotate(-46 75 48) translate(5, -8)'
                      : wingJoy
                        ? 'rotate(-24 75 48) translate(2, -3)'
                        : 'rotate(-4 75 48)'
                }
              />

              {/* Ear Tufts */}
              <path d="M27 28 C21 19, 20 13, 24 12 C29 12, 34 18, 37 22 Z" fill="#1C42D6" />
              <path
                d="M26 24 C23 19, 23 15, 25 14.5 C28 15, 31 18.5, 33 21 Z"
                fill="#5A85FF"
                opacity="0.55"
              />
              <path d="M69 28 C75 19, 76 13, 72 12 C67 12, 62 18, 59 22 Z" fill="#1C42D6" />
              <path
                d="M70 24 C73 19, 73 15, 71 14.5 C68 15, 65 18.5, 63 21 Z"
                fill="#5A85FF"
                opacity="0.55"
              />

              {/* Main Plump Owl Body */}
              <path
                d="M20 51 C20 26, 31 17, 48 17 C65 17, 76 26, 76 51 C76 72, 65 82, 48 82 C31 82, 20 72, 20 51 Z"
                fill={`url(#pipBody-${uid})`}
              />

              {/* Subtle Top Crown Sheen */}
              <path
                d="M32 24 C38 20, 58 20, 64 24 C56 22.5, 40 22.5, 32 24 Z"
                fill="#93B4FF"
                opacity="0.55"
              />

              {/* Head Tuft Crest (when no full hat covers it) */}
              {outfit === 'classic' || outfit === 'lofi' || outfit === 'shades' ? (
                <path
                  d="M44 18 C45 12, 48 10, 50 13 C52 10.5, 55 13, 53 18 Z"
                  fill="#2553FF"
                />
              ) : null}

              {/* Warm Ivory Chest Belly + Feather Chevrons */}
              <ellipse cx="48" cy="60" rx="20" ry="18.5" fill={`url(#pipBelly-${uid})`} />
              <path
                d="M41 59 Q44 62 47 59 M49 59 Q52 62 55 59 M45 65 Q48 68 51 65"
                fill="none"
                stroke="#C7D7FE"
                strokeWidth="1.8"
                strokeLinecap="round"
              />

              {/* Soft Rosy Cheek Blush */}
              <ellipse
                cx="28.5"
                cy="48.5"
                rx="4.6"
                ry="2.6"
                fill="#FF8A80"
                opacity={mood === 'happy' || mood === 'caffeinated' ? '0.72' : '0.35'}
              />
              <ellipse
                cx="67.5"
                cy="48.5"
                rx="4.6"
                ry="2.6"
                fill="#FF8A80"
                opacity={mood === 'happy' || mood === 'caffeinated' ? '0.72' : '0.35'}
              />

              {/* Knitted Varsity Campus Scarf + Swaying Tail */}
              <g ref={scarfTailRef}>
                <path
                  d="M54 65 L62 64 L65 78 C65.3 79.5, 64 80.5, 62.5 80.5 L56.5 80 C55 80, 54 78.8, 54 77.3 Z"
                  fill="#DC4616"
                />
                <line
                  x1="55.2"
                  y1="73"
                  x2="63.6"
                  y2="72.4"
                  stroke="#FFE0C2"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                />
                <line
                  x1="56"
                  y1="77"
                  x2="64.1"
                  y2="76.4"
                  stroke="#FFE0C2"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  opacity="0.85"
                />
              </g>
              <path
                d="M25 62 Q48 71.5 71 62 L68.5 69.5 Q48 78 27.5 69.5 Z"
                fill={`url(#pipScarf-${uid})`}
              />
              <path
                d="M31 66 Q48 73.5 65 66"
                fill="none"
                stroke="#FFE5CC"
                strokeWidth="1.8"
                strokeDasharray="4 4"
                strokeLinecap="round"
                opacity="0.75"
              />

              {/* Round Scholarly Glasses Frame & Lenses */}
              <circle
                cx="37"
                cy="39.5"
                r="10.2"
                fill={`url(#pipLens-${uid})`}
                stroke="#121417"
                strokeWidth="2.4"
              />
              <circle
                cx="59"
                cy="39.5"
                r="10.2"
                fill={`url(#pipLens-${uid})`}
                stroke="#121417"
                strokeWidth="2.4"
              />
              <path
                d="M47.2 39.2 Q48 37.8 48.8 39.2"
                fill="none"
                stroke="#121417"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
              <path
                d="M31 34.5 Q33 32 36.5 32.2"
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="1.7"
                strokeLinecap="round"
                opacity="0.85"
              />
              <path
                d="M53 34.5 Q55 32 58.5 32.2"
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="1.7"
                strokeLinecap="round"
                opacity="0.85"
              />

              {/* Expressive Eyes by Mood */}
              {mood === 'ouch' ? (
                <>
                  <path
                    d="M33.5 36.5 L40.5 42.5 M40.5 36.5 L33.5 42.5"
                    stroke="#121417"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                  />
                  <path
                    d="M55.5 36.5 L62.5 42.5 M62.5 36.5 L55.5 42.5"
                    stroke="#121417"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                  />
                </>
              ) : mood === 'dizzy' ? (
                <>
                  <circle
                    cx="37"
                    cy="39.5"
                    r="4.5"
                    fill="none"
                    stroke="#121417"
                    strokeWidth="2"
                    strokeDasharray="7 3"
                  />
                  <circle cx="37" cy="39.5" r="1.5" fill="#121417" />
                  <circle
                    cx="59"
                    cy="39.5"
                    r="4.5"
                    fill="none"
                    stroke="#121417"
                    strokeWidth="2"
                    strokeDasharray="7 3"
                  />
                  <circle cx="59" cy="39.5" r="1.5" fill="#121417" />
                </>
              ) : mood === 'happy' || mood === 'waving' ? (
                <>
                  <path
                    d="M32.5 40.5 Q37 35 41.5 40.5"
                    fill="none"
                    stroke="#121417"
                    strokeWidth="2.8"
                    strokeLinecap="round"
                  />
                  <path
                    d="M54.5 40.5 Q59 35 63.5 40.5"
                    fill="none"
                    stroke="#121417"
                    strokeWidth="2.8"
                    strokeLinecap="round"
                  />
                </>
              ) : mood === 'caffeinated' || mood === 'celebrating' || mood === 'dancing' || mood === 'oracle' ? (
                <>
                  <circle cx="37" cy="39.5" r="5.3" fill="#121417" />
                  <path
                    d="M37 35.8 L37.9 38.4 L40.5 39.3 L37.9 40.2 L37 42.8 L36.1 40.2 L33.5 39.3 L36.1 38.4 Z"
                    fill="#FDE047"
                  />
                  <circle cx="59" cy="39.5" r="5.3" fill="#121417" />
                  <path
                    d="M59 35.8 L59.9 38.4 L62.5 39.3 L59.9 40.2 L59 42.8 L58.1 40.2 L55.5 39.3 L58.1 38.4 Z"
                    fill="#FDE047"
                  />
                </>
              ) : mood === 'sleepy' || isBlinking ? (
                <>
                  <path
                    d="M32 40.2 Q37 43 42 40.2"
                    fill="none"
                    stroke="#121417"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                  />
                  <path
                    d="M54 40.2 Q59 43 64 40.2"
                    fill="none"
                    stroke="#121417"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                  />
                </>
              ) : mood === 'scream' ? (
                <>
                  <circle cx="37" cy="39.5" r="2.3" fill="#121417" />
                  <circle cx="59" cy="39.5" r="2.3" fill="#121417" />
                </>
              ) : (
                <>
                  <g ref={leftPupilRef}>
                    <circle
                      cx="37"
                      cy="39.5"
                      r={mood === 'grabbed' ? '4.8' : '4.2'}
                      fill="#121417"
                    />
                    <circle cx="38.5" cy="37.7" r="1.55" fill="#FFFFFF" />
                    <circle cx="35.6" cy="41.2" r="0.7" fill="#FFFFFF" opacity="0.75" />
                  </g>
                  <g ref={rightPupilRef}>
                    <circle
                      cx="59"
                      cy="39.5"
                      r={mood === 'grabbed' ? '4.8' : '4.2'}
                      fill="#121417"
                    />
                    <circle cx="60.5" cy="37.7" r="1.55" fill="#FFFFFF" />
                    <circle cx="57.6" cy="41.2" r="0.7" fill="#FFFFFF" opacity="0.75" />
                  </g>
                  {mood === 'studying' && (
                    <>
                      <path
                        d="M30 33.5 L43 35.5"
                        stroke="#121417"
                        strokeWidth="2"
                        strokeLinecap="round"
                      />
                      <path
                        d="M66 33.5 L53 35.5"
                        stroke="#121417"
                        strokeWidth="2"
                        strokeLinecap="round"
                      />
                    </>
                  )}
                </>
              )}

              {/* Expressive Beak */}
              {mood === 'scream' || mood === 'surprised' ? (
                <g>
                  <ellipse
                    cx="48"
                    cy="51.5"
                    rx={mood === 'surprised' ? '4.4' : '6'}
                    ry={mood === 'surprised' ? '5.2' : '7.2'}
                    fill="#9A3412"
                    stroke="#121417"
                    strokeWidth="1.6"
                  />
                  <ellipse cx="48" cy="54.2" rx="3.4" ry="2.8" fill="#FB7185" />
                </g>
              ) : mood === 'ouch' || mood === 'dizzy' ? (
                <path
                  d="M43 52 Q48 47.5 53 52"
                  fill="none"
                  stroke="#EA580C"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                />
              ) : mood === 'happy' || mood === 'caffeinated' || mood === 'celebrating' || mood === 'waving' ? (
                <path
                  d="M42.8 47.2 Q48 45.5 53.2 47.2 L48 54.5 Z"
                  fill={`url(#pipBeak-${uid})`}
                  stroke="#C2410C"
                  strokeWidth="0.9"
                  strokeLinejoin="round"
                />
              ) : (
                <path
                  d="M43.4 47.6 Q48 46.2 52.6 47.6 L48 53.6 Z"
                  fill={`url(#pipBeak-${uid})`}
                  stroke="#C2410C"
                  strokeWidth="0.8"
                  strokeLinejoin="round"
                />
              )}

              {/* Outfit Accessories Layer */}
              {outfit === 'scholar' && (
                <g>
                  <polygon points="48,5 74,15 48,23 22,15" fill="#121417" />
                  <path d="M32 18 L32 23 Q48 27 64 23 L64 18" fill="#1F2937" />
                  <path
                    d="M68 17 L72 28"
                    stroke="#FBBF24"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                  <circle cx="72.5" cy="29.5" r="2.6" fill="#F59E0B" />
                </g>
              )}

              {outfit === 'lofi' && (
                <g>
                  <path
                    d="M21 38 C20 14, 76 14, 75 38"
                    fill="none"
                    stroke="#121417"
                    strokeWidth="4.2"
                    strokeLinecap="round"
                  />
                  <rect x="14" y="33" width="9" height="16" rx="4.5" fill="#121417" />
                  <rect x="19" y="35" width="4" height="12" rx="2" fill="#F9632B" />
                  <rect x="73" y="33" width="9" height="16" rx="4.5" fill="#121417" />
                  <rect x="73" y="35" width="4" height="12" rx="2" fill="#F9632B" />
                </g>
              )}

              {outfit === 'beanie' && (
                <g>
                  <circle cx="48" cy="7" r="4.8" fill="#F9632B" />
                  <path d="M25 24 C27 10, 69 10, 71 24 Z" fill="#1E293B" />
                  <rect x="23" y="21" width="50" height="7.5" rx="3.7" fill="#F9632B" />
                  <line
                    x1="33"
                    y1="22.5"
                    x2="33"
                    y2="27"
                    stroke="#FFE0C2"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                  <line
                    x1="48"
                    y1="22.5"
                    x2="48"
                    y2="27"
                    stroke="#FFE0C2"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                  <line
                    x1="63"
                    y1="22.5"
                    x2="63"
                    y2="27"
                    stroke="#FFE0C2"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                </g>
              )}

              {outfit === 'wizard' && (
                <g>
                  <ellipse cx="48" cy="21" rx="27" ry="5" fill="#1E1B4B" />
                  <path d="M29 21 L46 -4 L67 21 Z" fill="#312E81" />
                  <path d="M31 19 Q48 23 65 19" stroke="#FBBF24" strokeWidth="2.4" fill="none" />
                  <circle cx="46" cy="9" r="1.8" fill="#FDE047" />
                  <circle cx="53" cy="14" r="1.3" fill="#FDE047" />
                </g>
              )}

              {outfit === 'shades' && (
                <g>
                  <rect
                    x="25"
                    y="31.5"
                    width="21"
                    height="14.5"
                    rx="4.5"
                    fill="#0F172A"
                    stroke="#020617"
                    strokeWidth="2"
                  />
                  <rect
                    x="50"
                    y="31.5"
                    width="21"
                    height="14.5"
                    rx="4.5"
                    fill="#0F172A"
                    stroke="#020617"
                    strokeWidth="2"
                  />
                  <line x1="46" y1="36" x2="50" y2="36" stroke="#020617" strokeWidth="2.6" />
                  <line x1="21" y1="35" x2="25" y2="35" stroke="#020617" strokeWidth="2.2" />
                  <line x1="71" y1="35" x2="75" y2="35" stroke="#020617" strokeWidth="2.2" />
                  <line x1="29" y1="42" x2="36" y2="34" stroke="#60A5FA" strokeWidth="2.2" strokeLinecap="round" opacity="0.85" />
                  <line x1="54" y1="42" x2="61" y2="34" stroke="#60A5FA" strokeWidth="2.2" strokeLinecap="round" opacity="0.85" />
                </g>
              )}

              {outfit === 'champion' && (
                <g>
                  <path
                    d="M31 21 L29 6 L40 13 L48 2 L56 13 L67 6 L65 21 Z"
                    fill="#FBBF24"
                    stroke="#D97706"
                    strokeWidth="1.5"
                    strokeLinejoin="round"
                  />
                  <rect x="30" y="19" width="36" height="4" rx="2" fill="#F59E0B" />
                  <circle cx="48" cy="14" r="2.2" fill="#FF3864" />
                  <circle cx="37" cy="15.5" r="1.6" fill="#2563EB" />
                  <circle cx="59" cy="15.5" r="1.6" fill="#2563EB" />
                </g>
              )}
            </g>
          </svg>
        </div>

        {/* Live Pomodoro Readout (shown only while focus timer is actively counting) */}
        {docked && timerRunning && (
          <button
            type="button"
            onClick={() => setHubOpen(true)}
            className="mt-1 px-2.5 py-0.5 rounded-lg bg-[#121417] dark:bg-white text-white dark:text-[#121417] font-mono text-[11px] font-semibold tabular-nums shadow-sm cursor-pointer"
          >
            {formatTimer(secondsLeft)}
          </button>
        )}
      </div>

      {/* Pip Pocket Companion Sheet (Bottom Sheet on Mobile, Compact Floating Card on Desktop) */}
      {docked && hubOpen && (
        <div
          onClick={() => setHubOpen(false)}
          className="fixed inset-0 z-50 bg-black/45 lg:bg-transparent backdrop-blur-[2px] lg:backdrop-blur-none flex items-end lg:items-end lg:justify-end lg:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full lg:w-[360px] lg:mb-24 bg-white dark:bg-[#121722] rounded-t-3xl lg:rounded-3xl border border-slate-900/10 dark:border-white/12 shadow-2xl px-5 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)] lg:p-5 space-y-4 max-h-[86dvh] overflow-y-auto overscroll-contain-sheet animate-sheet-up"
          >
            <div className="lg:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto" />

            {/* Header + Bond Rank Progress */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-display text-base font-bold text-[#121417] dark:text-white">
                      Pip&apos;s Corner
                    </h3>
                    <span className="text-[11px] font-bold text-[#2553FF] dark:text-[#6E92FF] tabular-nums">
                      Lv.{bond.level} · {bond.title}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {stats.tosses} tosses · {stats.maxBounces} max bounces · {stats.sessionsCompleted}{' '}
                    focus wins
                  </p>
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setDockSide((s) => (s === 'right' ? 'left' : 'right'))}
                    aria-label="Move Pip to other corner"
                    title={dockSide === 'right' ? 'Move Pip to left side' : 'Move Pip to right side'}
                    className="min-h-[44px] min-w-[40px] sm:min-h-[38px] sm:min-w-[38px] rounded-xl flex items-center justify-center text-slate-500 hover:text-[#121417] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <ArrowLeftRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSoundOn((s) => !s)}
                    aria-label={soundOn ? 'Mute Pip sounds' : 'Enable Pip sounds'}
                    className="min-h-[44px] min-w-[40px] sm:min-h-[38px] sm:min-w-[38px] rounded-xl flex items-center justify-center text-slate-500 hover:text-[#121417] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {soundOn ? <Volume2 className="w-4 h-4 text-[#2553FF]" /> : <VolumeX className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setHubOpen(false);
                      setTucked(true);
                    }}
                    aria-label="Tuck Pip aside"
                    title="Tuck Pip to edge"
                    className="min-h-[44px] min-w-[40px] sm:min-h-[38px] sm:min-w-[38px] rounded-xl flex items-center justify-center text-slate-500 hover:text-[#121417] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <EyeOff className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setHubOpen(false)}
                    aria-label="Close Pip menu"
                    className="min-h-[44px] min-w-[40px] sm:min-h-[38px] sm:min-w-[38px] rounded-xl flex items-center justify-center text-slate-500 hover:text-[#121417] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10.5px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                  <span>Bond XP: {stats.xp}</span>
                  <span>Next rank: {bond.nextXp} XP</span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#2553FF] to-[#FF5C35] transition-all duration-500"
                    style={{ width: `${bond.pct}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Flexible Study Pomodoro Focus Timer */}
            <div className="rounded-2xl bg-[#F6F5F0] dark:bg-[#0D121C] border border-slate-900/10 dark:border-white/10 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#EAE7DF] dark:bg-[#192130]">
                  <button
                    type="button"
                    onClick={() => {
                      setTimerRunning(false);
                      setTimerMode('focus');
                      setSecondsLeft(focusMinutes * 60);
                    }}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer ${
                      timerMode === 'focus'
                        ? 'bg-white dark:bg-[#253147] text-[#121417] dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Focus {focusMinutes}m
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTimerRunning(false);
                      setTimerMode('break');
                      setSecondsLeft(breakMinutes * 60);
                    }}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer ${
                      timerMode === 'break'
                        ? 'bg-white dark:bg-[#253147] text-[#121417] dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Break {breakMinutes}m
                  </button>
                </div>
                <span className="font-mono text-lg font-bold text-[#121417] dark:text-white tabular-nums">
                  {formatTimer(secondsLeft)}
                </span>
              </div>

              {!timerRunning && (
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400">
                    Duration:
                  </span>
                  <div className="flex items-center gap-1">
                    {timerMode === 'focus'
                      ? ([15, 25, 45] as const).map((mins) => (
                          <button
                            key={mins}
                            type="button"
                            onClick={() => {
                              setFocusMinutes(mins);
                              setSecondsLeft(mins * 60);
                            }}
                            className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold transition-colors cursor-pointer ${
                              focusMinutes === mins
                                ? 'bg-[#2553FF] text-white'
                                : 'bg-white/80 dark:bg-[#192130] text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {mins}m
                          </button>
                        ))
                      : ([5, 10] as const).map((mins) => (
                          <button
                            key={mins}
                            type="button"
                            onClick={() => {
                              setBreakMinutes(mins);
                              setSecondsLeft(mins * 60);
                            }}
                            className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold transition-colors cursor-pointer ${
                              breakMinutes === mins
                                ? 'bg-[#2553FF] text-white'
                                : 'bg-white/80 dark:bg-[#192130] text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {mins}m
                          </button>
                        ))}
                  </div>
                </div>
              )}

              <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-[#2553FF] dark:bg-[#6E92FF] transition-all duration-500"
                  style={{ width: `${timerProgress}%` }}
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const next = !timerRunning;
                    setTimerRunning(next);
                    if (next) {
                      showReaction('studying', 'Study mode ON. You got this!', 1800);
                    }
                  }}
                  className="flex-1 min-h-[44px] px-3 py-2 rounded-xl campus-btn-primary text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {timerRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{timerRunning ? 'Pause session' : 'Start study timer'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTimerRunning(false);
                    setSecondsLeft(timerMode === 'focus' ? focusMinutes * 60 : breakMinutes * 60);
                  }}
                  aria-label="Reset study timer"
                  className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-900/10 dark:border-white/10 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-[#192130] cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Campus Oracle Mini-Toy */}
            <div className="rounded-2xl border border-slate-900/10 dark:border-white/10 bg-[#F8F7F4] dark:bg-[#192130] p-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#121417] dark:text-white">Campus Oracle</p>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                  {oracleVerdict || 'Need a quick yes/no verdict? Ask Pip'}
                </p>
              </div>
              <button
                type="button"
                onClick={askCampusOracle}
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#121417] dark:bg-white text-white dark:text-[#121417] text-xs font-bold inline-flex items-center gap-1.5 shrink-0 active:scale-95 transition-transform cursor-pointer"
              >
                <Dices className="w-3.5 h-3.5" />
                <span>Ask Pip</span>
              </button>
            </div>

            {/* Wardrobe Switcher */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Pip&apos;s outfit
              </p>
              <div className="grid grid-cols-3 gap-2">
                {OUTFITS.map((item) => {
                  const active = outfit === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setOutfit(item.id);
                        playPipChirp('happy', soundOnRef.current);
                        showReaction(
                          item.id === 'lofi' ? 'vibing' : 'happy',
                          `${item.label} look!`,
                          1300,
                        );
                      }}
                      className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-left transition-all cursor-pointer ${
                        active
                          ? 'border-[#2553FF] dark:border-[#6E92FF] bg-[#EEF2FF] dark:bg-[#1A2542]'
                          : 'border-slate-900/10 dark:border-white/10 bg-[#F8F7F4] dark:bg-[#192130] hover:border-slate-900/25 dark:hover:border-white/25'
                      }`}
                    >
                      <p className="text-xs font-semibold text-[#121417] dark:text-white truncate">
                        {item.label}
                      </p>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                        {item.vibe}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Snacks & Tricks */}
            <div className="grid grid-cols-4 gap-2">
              <button
                type="button"
                onClick={feedEspresso}
                className="min-h-[44px] px-2 py-2 rounded-xl border border-slate-900/10 dark:border-white/10 bg-[#F8F7F4] dark:bg-[#192130] hover:border-[#2553FF]/40 text-[11px] font-semibold flex flex-col items-center justify-center gap-0.5 cursor-pointer"
              >
                <Coffee className="w-3.5 h-3.5 text-[#F9632B]" />
                <span>Espresso</span>
              </button>
              <button
                type="button"
                onClick={feedPizza}
                className="min-h-[44px] px-2 py-2 rounded-xl border border-slate-900/10 dark:border-white/10 bg-[#F8F7F4] dark:bg-[#192130] hover:border-[#2553FF]/40 text-[11px] font-semibold flex flex-col items-center justify-center gap-0.5 cursor-pointer"
              >
                <Pizza className="w-3.5 h-3.5 text-amber-500" />
                <span>Slice</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setHubOpen(false);
                  doFlipTrick();
                }}
                className="min-h-[44px] px-2 py-2 rounded-xl border border-slate-900/10 dark:border-white/10 bg-[#F8F7F4] dark:bg-[#192130] hover:border-[#2553FF]/40 text-[11px] font-semibold flex flex-col items-center justify-center gap-0.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#2553FF] dark:text-[#6E92FF]" />
                <span>Flip</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setHubOpen(false);
                  doDanceTrick();
                }}
                className="min-h-[44px] px-2 py-2 rounded-xl border border-slate-900/10 dark:border-white/10 bg-[#F8F7F4] dark:bg-[#192130] hover:border-[#2553FF]/40 text-[11px] font-semibold flex flex-col items-center justify-center gap-0.5 cursor-pointer"
              >
                <Music className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Dance</span>
              </button>
            </div>

            {/* Quick Campus Hooks */}
            {(onOpenArena || onNavigate) && (
              <div className="grid grid-cols-2 gap-2 pt-1">
                {onOpenArena && (
                  <button
                    type="button"
                    onClick={() => {
                      setHubOpen(false);
                      onOpenArena('hot_takes');
                    }}
                    className="min-h-[44px] px-3 rounded-xl bg-[#FFF3EE] dark:bg-[#2A1713] border border-[#FF5C35]/25 text-xs font-bold text-[#E04322] dark:text-[#FF7D5D] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Flame className="w-3.5 h-3.5" />
                    <span>Hot Takes</span>
                  </button>
                )}
                {onNavigate && route !== 'arena' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setHubOpen(false);
                      onNavigate('arena');
                    }}
                    className="min-h-[44px] px-3 rounded-xl bg-[#EEF2FF] dark:bg-[#1A2542] text-xs font-bold text-[#2553FF] dark:text-[#6E92FF] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Gamepad2 className="w-3.5 h-3.5" />
                    <span>Open Arena</span>
                  </button>
                ) : onNavigate && route !== 'study' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setHubOpen(false);
                      onNavigate('study');
                    }}
                    className="min-h-[44px] px-3 rounded-xl bg-[#EEF2FF] dark:bg-[#1A2542] text-xs font-bold text-[#2553FF] dark:text-[#6E92FF] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <span>Study Spaces →</span>
                  </button>
                ) : null}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
