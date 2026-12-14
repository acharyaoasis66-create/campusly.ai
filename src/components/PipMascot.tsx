import React, { useEffect, useId, useRef, useState } from 'react';

type PipMood = 'idle' | 'happy' | 'grabbed' | 'scream' | 'ouch' | 'dizzy' | 'sleepy';

interface PipMascotProps {
  /** Floating docked mode in app corner vs inline showcase mode on welcome screen */
  docked?: boolean;
}

const HAPPY_QUIPS = [
  'Coffee run?',
  'Ace that midterm!',
  'Toss me again!',
  'Study session time?',
  'You got this!',
  'Campus is buzzing!',
];

const OUCH_QUIPS = ['BONK!', 'OWWW!', 'WHOA—WALL!', 'MY GLASSES!'];

export function PipMascot({ docked = true }: PipMascotProps) {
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

  const moodRef = useRef<PipMood>('idle');
  moodRef.current = mood;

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
    globalMouseX: 0,
    globalMouseY: 0,
    hasMouseMoved: false,
    eyeX: 0,
    eyeY: 0,
    scarfSway: 0,
    throwSamples: [] as Array<{ vx: number; vy: number; t: number }>,
    idlePhase: 0,
    lastInteractionTime: performance.now(),
    speechTimer: 0 as number | ReturnType<typeof setTimeout>,
    dizzyTimer: 0 as number | ReturnType<typeof setTimeout>,
    quipIndex: 0,
  });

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
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, [isReducedMotion]);

  // Natural blinking loop when idle or grabbed
  useEffect(() => {
    if (isReducedMotion) return;
    let blinkTimeout = 0;
    let openTimeout = 0;

    const scheduleBlink = () => {
      const delay = 2600 + Math.random() * 2800;
      blinkTimeout = window.setTimeout(() => {
        if (moodRef.current === 'idle') {
          setIsBlinking(true);
          openTimeout = window.setTimeout(() => {
            setIsBlinking(false);
            scheduleBlink();
          }, 135);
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

  const showReaction = (nextMood: PipMood, text: string, duration = 1250, followWithDizzy = false) => {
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
          setMood('idle');
          setSpeech('');
        }, 900);
      }, 650);
    } else {
      physicsRef.current.speechTimer = window.setTimeout(() => {
        setMood((prev) => (prev === nextMood ? 'idle' : prev));
        setSpeech('');
      }, duration);
    }
  };

  useEffect(() => {
    if (isReducedMotion) return;

    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.032, Math.max(0.004, (now - lastTs) / 1000));
      lastTs = now;
      const p = physicsRef.current;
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

            if (distFromHome < 0.8 && Math.hypot(p.vx, p.vy) < 8) {
              p.x = 0;
              p.y = 0;
              p.vx = 0;
              p.vy = 0;
              p.angle = 0;
              p.angularVelocity = 0;
              p.scaleX = 1;
              p.scaleY = 1;
              p.isSettling = false;
            }
          } else if (distFromHome > 0.5 || speed > 5) {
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

            if (hitEdge && impactSpeed > 320) {
              p.angularVelocity = (p.vx >= 0 ? 1 : -1) * Math.min(500, impactSpeed * 0.36);
              const quip = OUCH_QUIPS[Math.floor(Math.random() * OUCH_QUIPS.length)];
              showReaction('ouch', quip, 900, impactSpeed > 640);
            }

            if (Math.hypot(p.vx, p.vy) < 95 && p.y >= maxY - 12) {
              p.isSettling = true;
            }
          } else {
            // Cozy idle breathing & sleepy check after 38s
            p.idlePhase += dt * 2.5;
            const sleepy = moodRef.current === 'sleepy';
            const amp = sleepy ? 1.4 : 2.6;
            const breathY = Math.sin(p.idlePhase * (sleepy ? 0.65 : 1)) * amp;
            const breathScale = 1 + Math.sin(p.idlePhase * (sleepy ? 0.65 : 1)) * 0.024;
            const dizzyWobble =
              moodRef.current === 'dizzy' ? Math.sin(p.idlePhase * 5.2) * 8 : 0;

            if (
              docked &&
              moodRef.current === 'idle' &&
              now - p.lastInteractionTime > 38000
            ) {
              setMood('sleepy');
            }

            el.style.transform = `translate3d(0px, ${breathY.toFixed(2)}px, 0) rotate(${dizzyWobble.toFixed(1)}deg) scale(${breathScale.toFixed(3)}, ${(2 - breathScale).toFixed(3)})`;
          }
        }

        const isActiveFlight = p.isDragging || p.isSettling || Math.hypot(p.x, p.y) > 0.5 || Math.hypot(p.vx, p.vy) > 5;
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

        // Smooth eye pupil tracking toward cursor (only when idle/grabbed)
        if (p.hasMouseMoved && leftPupilRef.current && rightPupilRef.current) {
          const rect = el.getBoundingClientRect();
          const cx = rect.left + rect.width * 0.5;
          const cy = rect.top + rect.height * 0.42;
          const dx = p.globalMouseX - cx;
          const dy = p.globalMouseY - cy;
          const dist = Math.hypot(dx, dy) || 1;
          const maxOffset = 2.6;
          const targetX = (dx / dist) * Math.min(maxOffset, dist / 48);
          const targetY = (dy / dist) * Math.min(maxOffset, dist / 48);
          p.eyeX += (targetX - p.eyeX) * Math.min(1, dt * 14);
          p.eyeY += (targetY - p.eyeY) * Math.min(1, dt * 14);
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

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [isReducedMotion, docked]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDismissedHint(true);

    const p = physicsRef.current;
    p.lastInteractionTime = performance.now();
    p.isDragging = true;
    p.isSettling = false;
    p.vx = 0;
    p.vy = 0;
    p.angularVelocity = 0;
    p.angle = 0;
    p.scaleX = 1.09;
    p.scaleY = 0.91;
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

    if (isReducedMotion) {
      p.x = 0;
      p.y = 0;
      setHeartKey((k) => k + 1);
      showReaction('happy', HAPPY_QUIPS[p.quipIndex++ % HAPPY_QUIPS.length], 1200);
      return;
    }

    const now = performance.now();
    const recent = p.throwSamples.filter((s) => now - s.t < 110);
    if (recent.length > 0) {
      const avgVx = recent.reduce((acc, s) => acc + s.vx, 0) / recent.length;
      const avgVy = recent.reduce((acc, s) => acc + s.vy, 0) / recent.length;
      p.vx = Math.max(-2600, Math.min(2600, avgVx));
      p.vy = Math.max(-2600, Math.min(2600, avgVy));
    }

    const throwSpeed = Math.hypot(p.vx, p.vy);
    if (throwSpeed > 820) {
      p.angularVelocity = (p.vx >= 0 ? 1 : -1) * Math.min(720, throwSpeed * 0.42);
      showReaction('scream', 'AAAAAAAHHHHH!', 1350);
    } else if (throwSpeed > 220) {
      p.angularVelocity = (p.vx >= 0 ? 1 : -1) * 150;
      showReaction('happy', 'Weeee!', 950);
    } else {
      // Gentle tap / pet -> joyful hop & heart pop
      p.vy = -260;
      p.isSettling = true;
      setHeartKey((k) => k + 1);
      const quip = HAPPY_QUIPS[p.quipIndex++ % HAPPY_QUIPS.length];
      showReaction('happy', quip, 1300);
    }
  };

  const wingFlap = mood === 'scream' || mood === 'grabbed';
  const wingJoy = mood === 'happy';

  return (
    <div
      ref={containerRef}
      className={
        docked
          ? 'fixed bottom-20 right-4 lg:bottom-6 lg:right-6 z-40 select-none'
          : 'relative inline-block select-none'
      }
    >
      {/* Grounded Ambient Shadow */}
      <div
        ref={shadowRef}
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-1 left-1/2 -translate-x-1/2 w-12 h-2.5 rounded-full bg-slate-900/25 dark:bg-black/55 blur-[4px] transition-opacity"
      />

      <div
        ref={bodyRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onMouseEnter={() => {
          physicsRef.current.lastInteractionTime = performance.now();
          if (mood === 'sleepy') setMood('idle');
        }}
        role="button"
        tabIndex={0}
        aria-label="Pip, Campusly mascot. Tap to say hi or drag and toss Pip across the screen!"
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setHeartKey((k) => k + 1);
            const quip = HAPPY_QUIPS[physicsRef.current.quipIndex++ % HAPPY_QUIPS.length];
            showReaction('happy', quip, 1300);
          }
        }}
        className="relative w-[76px] h-[76px] cursor-grab active:cursor-grabbing touch-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2553FF] rounded-full will-change-transform"
      >
        {/* Expressive Speech Bubble */}
        {speech && (
          <div className="absolute -top-11 left-1/2 -translate-x-1/2 whitespace-nowrap px-3 py-1 rounded-xl bg-[#121417] dark:bg-white text-white dark:text-[#121417] text-[11px] font-bold tracking-tight shadow-lg pointer-events-none">
            {speech}
            <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-2 h-2 rotate-45 bg-[#121417] dark:bg-white" />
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
          <div className="hidden lg:block absolute -top-9 right-0 whitespace-nowrap px-2.5 py-1 rounded-lg bg-white/95 dark:bg-[#192130]/95 border border-slate-200/80 dark:border-white/10 text-[11px] font-semibold text-slate-700 dark:text-slate-200 shadow-sm pointer-events-none">
            Tap or toss Pip
          </div>
        )}

        {/* Layered Art-Directed Pip Character SVG */}
        <svg
          viewBox="0 0 96 96"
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

          {/* Little Feet (dangle when grabbed) */}
          <g
            transform={
              mood === 'grabbed'
                ? 'translate(0, 3)'
                : mood === 'happy'
                  ? 'translate(0, -1)'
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
              wingFlap
                ? 'rotate(-46 75 48) translate(5, -8)'
                : wingJoy
                  ? 'rotate(-24 75 48) translate(2, -3)'
                  : 'rotate(-4 75 48)'
            }
          />

          {/* Ear Tufts (Feathered Owl Crown) */}
          <path d="M27 28 C21 19, 20 13, 24 12 C29 12, 34 18, 37 22 Z" fill="#1C42D6" />
          <path d="M26 24 C23 19, 23 15, 25 14.5 C28 15, 31 18.5, 33 21 Z" fill="#5A85FF" opacity="0.55" />
          <path d="M69 28 C75 19, 76 13, 72 12 C67 12, 62 18, 59 22 Z" fill="#1C42D6" />
          <path d="M70 24 C73 19, 73 15, 71 14.5 C68 15, 65 18.5, 63 21 Z" fill="#5A85FF" opacity="0.55" />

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

          {/* Little Head Tuft Crest */}
          <path
            d="M44 18 C45 12, 48 10, 50 13 C52 10.5, 55 13, 53 18 Z"
            fill="#2553FF"
          />

          {/* Warm Ivory Chest Belly + Subtle Feather Chevrons */}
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
            opacity={mood === 'happy' ? '0.68' : '0.35'}
          />
          <ellipse
            cx="67.5"
            cy="48.5"
            rx="4.6"
            ry="2.6"
            fill="#FF8A80"
            opacity={mood === 'happy' ? '0.68' : '0.35'}
          />

          {/* Knitted Varsity Campus Scarf + Swaying Tail */}
          <g ref={scarfTailRef}>
            <path
              d="M54 65 L62 64 L65 78 C65.3 79.5, 64 80.5, 62.5 80.5 L56.5 80 C55 80, 54 78.8, 54 77.3 Z"
              fill="#DC4616"
            />
            <line x1="55.2" y1="73" x2="63.6" y2="72.4" stroke="#FFE0C2" strokeWidth="2.1" strokeLinecap="round" />
            <line x1="56" y1="77" x2="64.1" y2="76.4" stroke="#FFE0C2" strokeWidth="1.6" strokeLinecap="round" opacity="0.85" />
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
          <path d="M47.2 39.2 Q48 37.8 48.8 39.2" fill="none" stroke="#121417" strokeWidth="2.4" strokeLinecap="round" />
          {/* Subtle Lens Glass Reflection */}
          <path d="M31 34.5 Q33 32 36.5 32.2" fill="none" stroke="#FFFFFF" strokeWidth="1.7" strokeLinecap="round" opacity="0.85" />
          <path d="M53 34.5 Q55 32 58.5 32.2" fill="none" stroke="#FFFFFF" strokeWidth="1.7" strokeLinecap="round" opacity="0.85" />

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
              <circle cx="37" cy="39.5" r="4.5" fill="none" stroke="#121417" strokeWidth="2" strokeDasharray="7 3" />
              <circle cx="37" cy="39.5" r="1.5" fill="#121417" />
              <circle cx="59" cy="39.5" r="4.5" fill="none" stroke="#121417" strokeWidth="2" strokeDasharray="7 3" />
              <circle cx="59" cy="39.5" r="1.5" fill="#121417" />
            </>
          ) : mood === 'happy' ? (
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
                <circle cx="37" cy="39.5" r={mood === 'grabbed' ? '4.8' : '4.2'} fill="#121417" />
                <circle cx="38.5" cy="37.7" r="1.55" fill="#FFFFFF" />
                <circle cx="35.6" cy="41.2" r="0.7" fill="#FFFFFF" opacity="0.75" />
              </g>
              <g ref={rightPupilRef}>
                <circle cx="59" cy="39.5" r={mood === 'grabbed' ? '4.8' : '4.2'} fill="#121417" />
                <circle cx="60.5" cy="37.7" r="1.55" fill="#FFFFFF" />
                <circle cx="57.6" cy="41.2" r="0.7" fill="#FFFFFF" opacity="0.75" />
              </g>
            </>
          )}

          {/* Expressive Beak */}
          {mood === 'scream' ? (
            <g>
              <ellipse cx="48" cy="51.5" rx="6" ry="7.2" fill="#9A3412" stroke="#121417" strokeWidth="1.6" />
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
          ) : mood === 'happy' ? (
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
        </svg>
      </div>
    </div>
  );
}
