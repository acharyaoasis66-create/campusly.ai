import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  LogOut,
  Pause,
  Play,
  RotateCcw,
  Trophy,
} from 'lucide-react';
import { playFlipSfx } from '../../lib/flipAudio';
import { hapticTap } from '../../lib/haptics';
import type { ChaosCardCommonProps } from './FlipChaosCards';

function useNonPassiveTouchLock(
  ref: RefObject<HTMLDivElement | null>,
  locked: boolean,
) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !locked) return undefined;
    const blockMove = (e: TouchEvent) => {
      e.preventDefault();
      e.stopPropagation();
    };
    el.addEventListener('touchmove', blockMove, { passive: false });
    return () => el.removeEventListener('touchmove', blockMove);
  }, [ref, locked]);
}

function PauseOverlay({
  title,
  onResume,
  onExit,
  onNext,
}: {
  title: string;
  onResume: () => void;
  onExit: () => void;
  onNext: () => void;
}) {
  return (
    <div
      className="absolute inset-0 z-20 bg-black/72 backdrop-blur-xs flex flex-col items-center justify-center gap-3.5 p-6 text-center"
      onClick={(e) => e.stopPropagation()}
    >
      <p className="text-xs font-bold text-amber-300 uppercase tracking-widest">Paused</p>
      <h3 className="font-display text-3xl font-black text-white leading-none">{title}</h3>
      <p className="text-xs text-white/70 max-w-[220px]">
        Scroll unlocked — swipe to another card or resume your run.
      </p>
      <div className="flex flex-col w-full max-w-[200px] gap-2 pt-1">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onResume();
          }}
          className="min-h-[46px] px-6 rounded-full bg-white text-[#0F172A] text-sm font-black inline-flex items-center justify-center gap-2 cursor-pointer active:scale-95 transition-transform"
        >
          <Play className="w-4 h-4 fill-current" />
          Resume
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onExit();
          }}
          className="min-h-[44px] px-5 rounded-full bg-white/15 border border-white/25 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          Exit Game
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onNext();
          }}
          className="min-h-[40px] px-5 rounded-full text-white/75 hover:text-white text-xs font-bold cursor-pointer"
        >
          Skip to Next Card
        </button>
      </div>
    </div>
  );
}

function readBest(key: string): number {
  try {
    const val = Number(window.localStorage.getItem(key));
    return Number.isFinite(val) && val > 0 ? Math.floor(val) : 0;
  } catch {
    return 0;
  }
}

function saveBest(key: string, score: number): void {
  try {
    window.localStorage.setItem(key, String(Math.floor(score)));
  } catch {
    return;
  }
}

// ============================================================================
// 1. CAMPUS DASH — Pseudo-3D Perspective Endless 3-Lane Runner
//    (Subway Surfers / Temple Run inspired, 60fps HTML5 Canvas)
// ============================================================================
type DashObstacleKind = 'low' | 'train' | 'overhead';

interface DashObstacle {
  lane: number;
  z: number;
  kind: DashObstacleKind;
  color: string;
}

interface DashCoin {
  lane: number;
  z: number;
  collected: boolean;
}

interface DashParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}

const DASH_BEST_KEY = 'campusly_dash_best';

export function CampusDashGame({
  isActive,
  onReward,
  onNextCard,
  onGameActiveChange,
}: ChaosCardCommonProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [phase, setPhase] = useState<'idle' | 'playing' | 'paused' | 'over'>('idle');
  const [score, setScore] = useState(0);
  const [coins, setCoins] = useState(0);
  const [best, setBest] = useState(() => readBest(DASH_BEST_KEY));
  useNonPassiveTouchLock(containerRef, phase === 'playing' && isActive);

  const stateRef = useRef({
    lane: 1,
    renderLane: 1,
    jumpY: 0,
    jumpVy: 0,
    duckTimer: 0,
    speed: 0.72,
    distance: 0,
    coins: 0,
    gridOffset: 0,
    spawnTimer: 0.6,
    coinTimer: 0.25,
    shake: 0,
    obstacles: [] as DashObstacle[],
    coinItems: [] as DashCoin[],
    particles: [] as DashParticle[],
    running: false,
    dead: false,
  });

  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const steer = useCallback((dir: 'left' | 'right' | 'jump' | 'duck') => {
    const s = stateRef.current;
    if (!s.running) return;
    if (dir === 'left' && s.lane > 0) {
      s.lane -= 1;
      hapticTap('light');
      playFlipSfx('tick');
    } else if (dir === 'right' && s.lane < 2) {
      s.lane += 1;
      hapticTap('light');
      playFlipSfx('tick');
    } else if (dir === 'jump' && s.jumpY <= 0.02) {
      s.jumpVy = 2.65;
      s.duckTimer = 0;
      hapticTap('light');
      playFlipSfx('jump');
    } else if (dir === 'duck') {
      s.duckTimer = 0.62;
      if (s.jumpY > 0) s.jumpVy = -3.8;
      hapticTap('light');
      playFlipSfx('slice');
    }
  }, []);

  const startGame = useCallback(() => {
    const s = stateRef.current;
    s.lane = 1;
    s.renderLane = 1;
    s.jumpY = 0;
    s.jumpVy = 0;
    s.duckTimer = 0;
    s.speed = 0.74;
    s.distance = 0;
    s.coins = 0;
    s.gridOffset = 0;
    s.spawnTimer = 0.45;
    s.coinTimer = 0.2;
    s.shake = 0;
    s.obstacles = [];
    s.coinItems = [];
    s.particles = [];
    s.running = true;
    s.dead = false;
    setScore(0);
    setCoins(0);
    setPhase('playing');
    hapticTap('medium');
    playFlipSfx('pop');
  }, []);

  useEffect(() => {
    const activePlay = isActive && phase === 'playing';
    onGameActiveChange?.(activePlay);
    if (!isActive) {
      stateRef.current.running = false;
      setPhase((p) => (p === 'playing' ? 'paused' : p));
    }
    return () => {
      if (activePlay) onGameActiveChange?.(false);
    };
  }, [isActive, phase, onGameActiveChange]);

  const pauseGame = useCallback(() => {
    stateRef.current.running = false;
    setPhase('paused');
    hapticTap('light');
  }, []);

  const resumeGame = useCallback(() => {
    stateRef.current.running = true;
    setPhase('playing');
    hapticTap('light');
  }, []);

  const exitGame = useCallback(() => {
    stateRef.current.running = false;
    setPhase('idle');
    onGameActiveChange?.(false);
  }, [onGameActiveChange]);

  useEffect(() => {
    if (phase !== 'playing' || !isActive) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        steer('left');
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        steer('right');
      } else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        steer('jump');
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        e.stopPropagation();
        steer('duck');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, isActive, steer]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    let rafId = 0;
    let lastTime = performance.now();
    let hudTick = 0;

    const project = (laneOffset: number, z: number, w: number, h: number) => {
      const horizonY = h * 0.34;
      const roadBottomY = h * 0.94;
      const clampedZ = Math.max(0.03, z);
      const persp = Math.pow(clampedZ, 1.35);
      const y = horizonY + (roadBottomY - horizonY) * persp;
      const halfRoad = (w * 0.09) + (w * 0.44) * persp;
      const x = w * 0.5 + (laneOffset - 1) * (halfRoad * 0.62);
      const scale = 0.22 + persp * 0.95;
      return { x, y, halfRoad, scale };
    };

    const drawFrame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const rect = canvas.getBoundingClientRect();
      const targetW = Math.max(260, Math.floor(rect.width * dpr));
      const targetH = Math.max(320, Math.floor(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const w = canvas.width;
      const h = canvas.height;
      const s = stateRef.current;

      if (s.running) {
        s.speed = Math.min(1.62, s.speed + dt * 0.022);
        s.distance += dt * s.speed * 18;
        s.gridOffset = (s.gridOffset + dt * s.speed * 2.6) % 1;
        s.renderLane += (s.lane - s.renderLane) * Math.min(1, dt * 16);

        if (s.jumpY > 0 || s.jumpVy !== 0) {
          s.jumpY += s.jumpVy * dt;
          s.jumpVy -= 7.4 * dt;
          if (s.jumpY <= 0) {
            s.jumpY = 0;
            s.jumpVy = 0;
          }
        }
        if (s.duckTimer > 0) {
          s.duckTimer = Math.max(0, s.duckTimer - dt);
        }

        s.spawnTimer -= dt;
        if (s.spawnTimer <= 0) {
          const openLane = Math.floor(Math.random() * 3);
          const count = Math.random() > 0.56 ? 2 : 1;
          const colors = ['#FF5C35', '#38BDF8', '#A855F7', '#F43F5E'];
          const used = new Set<number>([openLane]);
          for (let i = 0; i < count; i += 1) {
            const candidate = [0, 1, 2].find((l) => !used.has(l));
            if (candidate === undefined) break;
            used.add(candidate);
            const r = Math.random();
            const kind: DashObstacleKind = r < 0.36 ? 'train' : r < 0.7 ? 'low' : 'overhead';
            s.obstacles.push({
              lane: candidate,
              z: 0.04,
              kind,
              color: colors[Math.floor(Math.random() * colors.length)],
            });
          }
          s.spawnTimer = Math.max(0.58, 1.26 - s.speed * 0.36);
        }

        s.coinTimer -= dt;
        if (s.coinTimer <= 0) {
          const lane = Math.floor(Math.random() * 3);
          for (let i = 0; i < 3; i += 1) {
            s.coinItems.push({ lane, z: 0.03 - i * 0.045, collected: false });
          }
          s.coinTimer = 0.85 + Math.random() * 0.55;
        }

        s.obstacles.forEach((o) => {
          o.z += dt * s.speed * 0.68;
        });
        s.coinItems.forEach((c) => {
          c.z += dt * s.speed * 0.68;
        });

        for (const c of s.coinItems) {
          if (!c.collected && c.z > 0.77 && c.z < 0.91 && Math.abs(c.lane - s.renderLane) < 0.55) {
            c.collected = true;
            s.coins += 1;
            playFlipSfx('coin');
            const p = project(c.lane, c.z, w, h);
            for (let i = 0; i < 6; i += 1) {
              s.particles.push({
                x: p.x,
                y: p.y - 18 * p.scale * dpr,
                vx: (Math.random() - 0.5) * 180,
                vy: (Math.random() - 0.8) * 160,
                life: 0.42,
                color: '#FACC15',
              });
            }
          }
        }

        for (const o of s.obstacles) {
          if (o.z > 0.8 && o.z < 0.9 && Math.abs(o.lane - s.renderLane) < 0.46) {
            const jumpedLow = o.kind === 'low' && s.jumpY > 0.28;
            const duckedHigh = o.kind === 'overhead' && s.duckTimer > 0;
            if (!jumpedLow && !duckedHigh) {
              s.running = false;
              s.dead = true;
              s.shake = 18;
              playFlipSfx('crash');
              hapticTap('success');
              const finalScore = Math.floor(s.distance + s.coins * 15);
              setScore(finalScore);
              setCoins(s.coins);
              setPhase('over');
              setBest((prev) => {
                const next = Math.max(prev, finalScore);
                if (next > prev) saveBest(DASH_BEST_KEY, next);
                return next;
              });
              onReward(`Campus Dash ${finalScore}m`, Math.min(80, 15 + Math.floor(finalScore / 8)));
              break;
            }
          }
        }

        s.obstacles = s.obstacles.filter((o) => o.z < 1.15);
        s.coinItems = s.coinItems.filter((c) => c.z < 1.15 && !c.collected);

        hudTick += dt;
        if (hudTick > 0.08) {
          hudTick = 0;
          setScore(Math.floor(s.distance + s.coins * 15));
          setCoins(s.coins);
        }
      }

      if (s.shake > 0) {
        s.shake = Math.max(0, s.shake - dt * 48);
      }

      s.particles.forEach((pt) => {
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.vy += 420 * dt;
        pt.life -= dt;
      });
      s.particles = s.particles.filter((pt) => pt.life > 0);

      ctx.save();
      if (s.shake > 0) {
        ctx.translate((Math.random() - 0.5) * s.shake * dpr, (Math.random() - 0.5) * s.shake * dpr);
      }

      const sky = ctx.createLinearGradient(0, 0, 0, h * 0.42);
      sky.addColorStop(0, '#090D24');
      sky.addColorStop(0.58, '#1E1B4B');
      sky.addColorStop(1, '#9A3412');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h * 0.42);

      const sunGrad = ctx.createRadialGradient(w * 0.5, h * 0.34, w * 0.02, w * 0.5, h * 0.34, w * 0.24);
      sunGrad.addColorStop(0, 'rgba(255, 224, 130, 0.95)');
      sunGrad.addColorStop(0.45, 'rgba(255, 92, 53, 0.55)');
      sunGrad.addColorStop(1, 'rgba(255, 92, 53, 0)');
      ctx.fillStyle = sunGrad;
      ctx.beginPath();
      ctx.arc(w * 0.5, h * 0.34, w * 0.24, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#0B1022';
      const towers = [0.06, 0.14, 0.22, 0.3, 0.68, 0.76, 0.85, 0.93];
      towers.forEach((tx, idx) => {
        const bw = w * 0.085;
        const bh = h * (0.09 + (idx % 3) * 0.055);
        ctx.fillRect(tx * w - bw / 2, h * 0.34 - bh, bw, bh + 4);
      });

      const ground = ctx.createLinearGradient(0, h * 0.34, 0, h);
      ground.addColorStop(0, '#161B33');
      ground.addColorStop(1, '#070914');
      ctx.fillStyle = ground;
      ctx.fillRect(0, h * 0.34, w, h * 0.66);

      const topL = project(-0.62, 0.03, w, h);
      const topR = project(2.62, 0.03, w, h);
      const botL = project(-0.62, 1.08, w, h);
      const botR = project(2.62, 1.08, w, h);

      ctx.fillStyle = '#1E243B';
      ctx.beginPath();
      ctx.moveTo(topL.x, topL.y);
      ctx.lineTo(topR.x, topR.y);
      ctx.lineTo(botR.x, botR.y);
      ctx.lineTo(botL.x, botL.y);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = 'rgba(255,92,53,0.55)';
      ctx.lineWidth = 2.5 * dpr;
      ctx.beginPath();
      ctx.moveTo(topL.x, topL.y);
      ctx.lineTo(botL.x, botL.y);
      ctx.moveTo(topR.x, topR.y);
      ctx.lineTo(botR.x, botR.y);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(148,163,184,0.34)';
      ctx.lineWidth = 2 * dpr;
      [0.5, 1.5].forEach((laneLine) => {
        const a = project(laneLine, 0.03, w, h);
        const b = project(laneLine, 1.08, w, h);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      });

      for (let i = 0; i < 10; i += 1) {
        const z = ((i + s.gridOffset) / 10);
        const l = project(-0.62, z, w, h);
        const r = project(2.62, z, w, h);
        ctx.strokeStyle = `rgba(99,102,241,${0.08 + z * 0.25})`;
        ctx.lineWidth = (1 + z * 1.5) * dpr;
        ctx.beginPath();
        ctx.moveTo(l.x, l.y);
        ctx.lineTo(r.x, r.y);
        ctx.stroke();
      }

      const drawables = [
        ...s.coinItems.filter((c) => !c.collected && c.z > 0.03).map((c) => ({ kind: 'coin' as const, z: c.z, c })),
        ...s.obstacles.map((o) => ({ kind: 'obs' as const, z: o.z, o })),
      ].sort((a, b) => a.z - b.z);

      for (const item of drawables) {
        if (item.kind === 'coin') {
          const p = project(item.c.lane, item.c.z, w, h);
          const r = 14 * p.scale * dpr;
          const bob = Math.sin(now * 0.008 + item.c.z * 8) * 5 * p.scale * dpr;
          ctx.fillStyle = '#FACC15';
          ctx.beginPath();
          ctx.ellipse(p.x, p.y - 24 * p.scale * dpr + bob, r * (0.75 + Math.abs(Math.sin(now * 0.007)) * 0.25), r, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#FEF08A';
          ctx.lineWidth = 2 * dpr;
          ctx.stroke();
        } else {
          const o = item.o;
          const p = project(o.lane, o.z, w, h);
          const ow = 56 * p.scale * dpr;
          if (o.kind === 'low') {
            const oh = 36 * p.scale * dpr;
            ctx.fillStyle = o.color;
            ctx.fillRect(p.x - ow / 2, p.y - oh, ow, oh);
            ctx.fillStyle = 'rgba(255,255,255,0.8)';
            ctx.fillRect(p.x - ow / 2, p.y - oh, ow, oh * 0.22);
          } else if (o.kind === 'train') {
            const oh = 92 * p.scale * dpr;
            ctx.fillStyle = '#0F172A';
            ctx.fillRect(p.x - ow * 0.56, p.y - oh, ow * 1.12, oh);
            ctx.strokeStyle = o.color;
            ctx.lineWidth = 3 * p.scale * dpr;
            ctx.strokeRect(p.x - ow * 0.56, p.y - oh, ow * 1.12, oh);
            ctx.fillStyle = '#FEF08A';
            const lw = 11 * p.scale * dpr;
            ctx.fillRect(p.x - ow * 0.34, p.y - oh * 0.36, lw, lw * 0.7);
            ctx.fillRect(p.x + ow * 0.34 - lw, p.y - oh * 0.36, lw, lw * 0.7);
            ctx.fillStyle = 'rgba(56,189,248,0.65)';
            ctx.fillRect(p.x - ow * 0.38, p.y - oh * 0.84, ow * 0.76, oh * 0.28);
          } else {
            const legW = 8 * p.scale * dpr;
            const totalH = 98 * p.scale * dpr;
            const barH = 42 * p.scale * dpr;
            ctx.fillStyle = '#64748B';
            ctx.fillRect(p.x - ow * 0.52, p.y - totalH, legW, totalH);
            ctx.fillRect(p.x + ow * 0.52 - legW, p.y - totalH, legW, totalH);
            ctx.fillStyle = '#FACC15';
            ctx.fillRect(p.x - ow * 0.54, p.y - totalH, ow * 1.08, barH);
            ctx.fillStyle = '#111827';
            ctx.fillRect(p.x - ow * 0.54, p.y - totalH + barH * 0.65, ow * 1.08, barH * 0.35);
          }
        }
      }

      const playerP = project(s.renderLane, 0.86, w, h);
      const lift = s.jumpY * 120 * dpr;
      const ducked = s.duckTimer > 0;
      const bodyW = 36 * dpr;
      const bodyH = ducked ? 34 * dpr : 62 * dpr;

      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath();
      ctx.ellipse(playerP.x, playerP.y + 4 * dpr, (ducked ? 22 : 18) * dpr * (1 - Math.min(0.4, s.jumpY * 0.6)), 6 * dpr, 0, 0, Math.PI * 2);
      ctx.fill();

      const py = playerP.y - lift;
      ctx.fillStyle = '#38BDF8';
      ctx.beginPath();
      ctx.roundRect(playerP.x - bodyW / 2, py - bodyH, bodyW, bodyH, 10 * dpr);
      ctx.fill();

      ctx.fillStyle = '#FF5C35';
      ctx.beginPath();
      ctx.arc(playerP.x, py - bodyH - 12 * dpr * (ducked ? 0.6 : 1), 13 * dpr, 0, Math.PI * 2);
      ctx.fill();

      const stride = s.running ? Math.sin(now * 0.022) * 8 * dpr : 0;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(playerP.x - 12 * dpr, py - 8 * dpr + stride * 0.3, 9 * dpr, 12 * dpr);
      ctx.fillRect(playerP.x + 3 * dpr, py - 8 * dpr - stride * 0.3, 9 * dpr, 12 * dpr);

      for (const pt of s.particles) {
        ctx.fillStyle = pt.color;
        ctx.globalAlpha = Math.max(0, pt.life * 2);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 4 * dpr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.restore();

      rafId = requestAnimationFrame(drawFrame);
    };

    rafId = requestAnimationFrame(drawFrame);
    return () => cancelAnimationFrame(rafId);
  }, [onReward]);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (phase !== 'playing') return;
    e.stopPropagation();
    const t = e.touches[0];
    touchStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (phase !== 'playing' || !touchStartRef.current) return;
    e.stopPropagation();
    const t = e.changedTouches[0];
    const dx = t.clientX - touchStartRef.current.x;
    const dy = t.clientY - touchStartRef.current.y;
    touchStartRef.current = null;
    if (Math.abs(dx) < 18 && Math.abs(dy) < 18) return;
    if (Math.abs(dx) > Math.abs(dy)) {
      steer(dx < 0 ? 'left' : 'right');
    } else {
      steer(dy < 0 ? 'jump' : 'duck');
    }
  };

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full flex flex-col items-center justify-center"
      onClick={(e) => e.stopPropagation()}
      onTouchStart={handleTouchStart}
      onTouchMove={(e) => {
        if (phase === 'playing') e.stopPropagation();
      }}
      onTouchEnd={handleTouchEnd}
      style={{ touchAction: phase === 'playing' ? 'none' : 'pan-y' }}
    >
      <div className="relative w-full h-full rounded-[26px] overflow-hidden border border-white/15 bg-[#090D24] shadow-2xl">
        <canvas ref={canvasRef} className="w-full h-full block" />

        <div className="absolute top-3.5 inset-x-4 flex items-start justify-between pointer-events-none">
          <div>
            <p className="font-mono text-2xl font-black text-white tabular-nums leading-none drop-shadow">
              {score}m
            </p>
            <p className="text-[11px] font-bold text-amber-300 tabular-nums mt-0.5">
              {coins} coins
            </p>
          </div>
          <div className="flex items-start gap-2">
            <div className="text-right">
              <p className="text-[10px] font-bold text-white/60 uppercase tracking-wider">Best</p>
              <p className="font-mono text-sm font-extrabold text-white tabular-nums">{best}m</p>
            </div>
            {phase === 'playing' && (
              <button
                type="button"
                aria-label="Pause Campus Dash"
                onClick={pauseGame}
                className="pointer-events-auto w-9 h-9 rounded-xl bg-black/55 border border-white/25 text-white flex items-center justify-center cursor-pointer active:scale-90"
              >
                <Pause className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {phase === 'paused' && (
          <PauseOverlay
            title="Campus Dash"
            onResume={resumeGame}
            onExit={exitGame}
            onNext={() => {
              exitGame();
              onNextCard();
            }}
          />
        )}

        {phase === 'playing' && (
          <div className="absolute bottom-4 inset-x-3 flex items-center justify-between gap-2 pointer-events-auto">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Move left"
                onClick={() => steer('left')}
                className="w-12 h-12 rounded-2xl bg-black/45 border border-white/20 text-white flex items-center justify-center active:scale-90 cursor-pointer"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
              <button
                type="button"
                aria-label="Move right"
                onClick={() => steer('right')}
                className="w-12 h-12 rounded-2xl bg-black/45 border border-white/20 text-white flex items-center justify-center active:scale-90 cursor-pointer"
              >
                <ChevronRight className="w-6 h-6" />
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Duck"
                onClick={() => steer('duck')}
                className="w-12 h-12 rounded-2xl bg-black/45 border border-white/20 text-white flex items-center justify-center active:scale-90 cursor-pointer"
              >
                <ChevronDown className="w-6 h-6" />
              </button>
              <button
                type="button"
                aria-label="Jump"
                onClick={() => steer('jump')}
                className="w-12 h-12 rounded-2xl bg-[#FF5C35] text-white flex items-center justify-center active:scale-90 shadow-lg cursor-pointer"
              >
                <ChevronUp className="w-6 h-6" />
              </button>
            </div>
          </div>
        )}

        {phase === 'idle' && (
          <div className="absolute inset-0 bg-black/45 backdrop-blur-[2px] flex flex-col items-center justify-center gap-4 p-6 text-center">
            <p className="text-xs font-bold text-amber-300 tracking-wide uppercase">
              3D Perspective Runner
            </p>
            <h2 className="font-display text-4xl font-black text-white leading-none">
              Campus Dash
            </h2>
            <p className="text-xs text-white/80 max-w-[230px]">
              Swipe left/right to dodge trains, swipe up to vault barriers, swipe down to slide under yellow gates.
            </p>
            <button
              type="button"
              onClick={startGame}
              className="min-h-[52px] px-8 rounded-full bg-white text-[#0F172A] text-sm font-black inline-flex items-center gap-2 shadow-xl active:scale-95 transition-transform cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              Play Now
            </button>
          </div>
        )}

        {phase === 'over' && (
          <div className="absolute inset-0 bg-black/65 backdrop-blur-xs flex flex-col items-center justify-center gap-4 p-6 text-center">
            <Trophy className="w-10 h-10 text-amber-300" />
            <div>
              <p className="font-mono text-4xl font-black text-white tabular-nums">{score}m</p>
              <p className="text-xs text-white/75 mt-1">
                {coins} coins · Best {best}m
              </p>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={startGame}
                className="min-h-[48px] px-6 rounded-full bg-[#FF5C35] text-white text-sm font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                Run Again
              </button>
              <button
                type="button"
                onClick={onNextCard}
                className="min-h-[48px] px-5 rounded-full bg-white/15 border border-white/25 text-white text-xs font-bold cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// 2. STACK TOWER — 3D Isometric Neon Block Stacker
//    (Ketchapp Stack inspired, razor-sharp slicing + perfect streaks)
// ============================================================================
interface StackSlab {
  x: number;
  width: number;
  hue: number;
}

interface FallingSlice {
  x: number;
  y: number;
  width: number;
  vy: number;
  vx: number;
  hue: number;
}

const STACK_BEST_KEY = 'campusly_stack_best';

export function StackTowerGame({
  isActive,
  onReward,
  onNextCard,
  onGameActiveChange,
}: ChaosCardCommonProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [phase, setPhase] = useState<'idle' | 'playing' | 'paused' | 'over'>('idle');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => readBest(STACK_BEST_KEY));
  const [perfectStreak, setPerfectStreak] = useState(0);
  useNonPassiveTouchLock(containerRef, phase === 'playing' && isActive);

  const stateRef = useRef({
    stack: [] as StackSlab[],
    falling: [] as FallingSlice[],
    moverX: 0,
    moverWidth: 0.54,
    moverDir: 1,
    speed: 0.62,
    hue: 210,
    perfect: 0,
    flash: 0,
    running: false,
  });

  const startGame = useCallback(() => {
    const s = stateRef.current;
    s.stack = [
      { x: 0.23, width: 0.54, hue: 210 },
      { x: 0.23, width: 0.54, hue: 222 },
    ];
    s.falling = [];
    s.moverX = 0;
    s.moverWidth = 0.54;
    s.moverDir = 1;
    s.speed = 0.58;
    s.hue = 234;
    s.perfect = 0;
    s.flash = 0;
    s.running = true;
    setScore(0);
    setPerfectStreak(0);
    setPhase('playing');
    hapticTap('medium');
    playFlipSfx('pop');
  }, []);

  const dropSlab = useCallback(() => {
    const s = stateRef.current;
    if (!s.running) return;
    const prev = s.stack[s.stack.length - 1];
    const diff = s.moverX - prev.x;
    const absDiff = Math.abs(diff);

    if (absDiff >= prev.width) {
      s.running = false;
      const height = s.stack.length - 2;
      s.falling.push({
        x: s.moverX,
        y: s.stack.length,
        width: s.moverWidth,
        vy: 0,
        vx: s.moverDir * 0.3,
        hue: s.hue,
      });
      playFlipSfx('crash');
      hapticTap('success');
      setPhase('over');
      setBest((p) => {
        const next = Math.max(p, height);
        if (next > p) saveBest(STACK_BEST_KEY, next);
        return next;
      });
      onReward(`Stack Tower ${height}`, Math.min(80, 15 + height * 2));
      return;
    }

    if (absDiff < 0.022) {
      s.perfect += 1;
      const grow = s.perfect >= 3 ? Math.min(0.58, prev.width + 0.025) : prev.width;
      s.stack.push({ x: prev.x - (grow - prev.width) / 2, width: grow, hue: s.hue });
      s.moverWidth = grow;
      s.flash = 0.7;
      setPerfectStreak(s.perfect);
      playFlipSfx('stack', s.perfect + 2);
      hapticTap('medium');
    } else {
      s.perfect = 0;
      setPerfectStreak(0);
      const overlapX = Math.max(prev.x, s.moverX);
      const overlapW = prev.width - absDiff;
      s.stack.push({ x: overlapX, width: overlapW, hue: s.hue });
      const sliceW = absDiff;
      const sliceX = diff > 0 ? overlapX + overlapW : s.moverX;
      s.falling.push({
        x: sliceX,
        y: s.stack.length - 1,
        width: sliceW,
        vy: -0.35,
        vx: diff > 0 ? 0.25 : -0.25,
        hue: s.hue,
      });
      s.moverWidth = overlapW;
      playFlipSfx('slice');
      hapticTap('light');
    }

    s.hue = (s.hue + 14) % 360;
    s.moverDir = Math.random() > 0.5 ? 1 : -1;
    s.moverX = s.moverDir === 1 ? -s.moverWidth * 0.4 : 1 - s.moverWidth * 0.6;
    s.speed = Math.min(1.22, 0.58 + (s.stack.length - 2) * 0.024);
    setScore(s.stack.length - 2);
  }, [onReward]);

  useEffect(() => {
    const activePlay = isActive && phase === 'playing';
    onGameActiveChange?.(activePlay);
    if (!isActive) {
      stateRef.current.running = false;
      setPhase((p) => (p === 'playing' ? 'paused' : p));
    }
    return () => {
      if (activePlay) onGameActiveChange?.(false);
    };
  }, [isActive, phase, onGameActiveChange]);

  const pauseGame = useCallback(() => {
    stateRef.current.running = false;
    setPhase('paused');
    hapticTap('light');
  }, []);

  const resumeGame = useCallback(() => {
    stateRef.current.running = true;
    setPhase('playing');
    hapticTap('light');
  }, []);

  const exitGame = useCallback(() => {
    stateRef.current.running = false;
    setPhase('idle');
    onGameActiveChange?.(false);
  }, [onGameActiveChange]);

  useEffect(() => {
    if (phase !== 'playing' || !isActive) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        dropSlab();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, isActive, dropSlab]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    let rafId = 0;
    let last = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const rect = canvas.getBoundingClientRect();
      const targetW = Math.max(260, Math.floor(rect.width * dpr));
      const targetH = Math.max(320, Math.floor(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const w = canvas.width;
      const h = canvas.height;
      const s = stateRef.current;

      if (s.running) {
        s.moverX += s.moverDir * s.speed * dt;
        if (s.moverX + s.moverWidth > 1.04) s.moverDir = -1;
        if (s.moverX < -0.04) s.moverDir = 1;
      }
      if (s.flash > 0) s.flash = Math.max(0, s.flash - dt * 2.5);

      s.falling.forEach((f) => {
        f.y -= f.vy * dt * 8;
        f.vy += 2.2 * dt;
        f.x += f.vx * dt;
      });
      s.falling = s.falling.filter((f) => f.y > -8);

      const bgHue = s.hue;
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, `hsl(${(bgHue + 40) % 360}, 44%, 13%)`);
      grad.addColorStop(1, `hsl(${bgHue}, 36%, 6%)`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      const slabH = 26 * dpr;
      const depth = 12 * dpr;
      const padX = w * 0.1;
      const playW = w * 0.8;
      const visibleBase = Math.max(0, s.stack.length - 10);
      const baseY = h * 0.84;

      const drawSlab3D = (x: number, width: number, layerIndex: number, hue: number, alpha = 1) => {
        const sy = baseY - (layerIndex - visibleBase) * slabH;
        if (sy > h + slabH * 2 || sy < -slabH * 3) return;
        const sx = padX + x * playW;
        const sw = width * playW;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = `hsl(${hue}, 78%, 62%)`;
        ctx.fillRect(sx, sy - slabH, sw, slabH);
        ctx.fillStyle = `hsl(${hue}, 74%, 76%)`;
        ctx.beginPath();
        ctx.moveTo(sx, sy - slabH);
        ctx.lineTo(sx + depth, sy - slabH - depth * 0.65);
        ctx.lineTo(sx + sw + depth, sy - slabH - depth * 0.65);
        ctx.lineTo(sx + sw, sy - slabH);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = `hsl(${hue}, 70%, 42%)`;
        ctx.beginPath();
        ctx.moveTo(sx + sw, sy - slabH);
        ctx.lineTo(sx + sw + depth, sy - slabH - depth * 0.65);
        ctx.lineTo(sx + sw + depth, sy - depth * 0.65);
        ctx.lineTo(sx + sw, sy);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      };

      s.stack.forEach((slab, idx) => {
        drawSlab3D(slab.x, slab.width, idx, slab.hue);
      });

      if (s.running) {
        drawSlab3D(s.moverX, s.moverWidth, s.stack.length, s.hue);
      }

      for (const f of s.falling) {
        drawSlab3D(f.x, f.width, f.y, f.hue, 0.85);
      }

      if (s.flash > 0) {
        ctx.fillStyle = `rgba(255,255,255,${s.flash * 0.25})`;
        ctx.fillRect(0, 0, w, h);
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full flex flex-col items-center justify-center"
      onClick={(e) => {
        e.stopPropagation();
        if (phase === 'playing') dropSlab();
      }}
      style={{ touchAction: phase === 'playing' ? 'none' : 'pan-y' }}
    >
      <div className="relative w-full h-full rounded-[26px] overflow-hidden border border-white/15 bg-[#090D1F] shadow-2xl">
        <canvas ref={canvasRef} className="w-full h-full block cursor-pointer" />

        <div className="absolute top-3.5 inset-x-4 flex items-start justify-between pointer-events-none">
          <div>
            <p className="font-mono text-4xl font-black text-white tabular-nums leading-none drop-shadow">
              {score}
            </p>
            {perfectStreak > 1 && (
              <p className="text-xs font-extrabold text-amber-300 mt-0.5">
                PERFECT ×{perfectStreak}
              </p>
            )}
          </div>
          <div className="flex items-start gap-2">
            <div className="text-right">
              <p className="text-[10px] font-bold text-white/60 uppercase tracking-wider">Best</p>
              <p className="font-mono text-sm font-extrabold text-white tabular-nums">{best}</p>
            </div>
            {phase === 'playing' && (
              <button
                type="button"
                aria-label="Pause Stack Tower"
                onClick={(e) => {
                  e.stopPropagation();
                  pauseGame();
                }}
                className="pointer-events-auto w-9 h-9 rounded-xl bg-black/55 border border-white/25 text-white flex items-center justify-center cursor-pointer active:scale-90"
              >
                <Pause className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {phase === 'paused' && (
          <PauseOverlay
            title="Stack Tower"
            onResume={resumeGame}
            onExit={exitGame}
            onNext={() => {
              exitGame();
              onNextCard();
            }}
          />
        )}

        {phase === 'playing' && (
          <p className="absolute bottom-5 inset-x-0 text-center text-xs font-bold text-white/75 pointer-events-none">
            Tap anywhere to drop block
          </p>
        )}

        {phase === 'idle' && (
          <div className="absolute inset-0 bg-black/45 backdrop-blur-[2px] flex flex-col items-center justify-center gap-4 p-6 text-center">
            <p className="text-xs font-bold text-sky-300 uppercase tracking-wide">
              3D Precision Stacker
            </p>
            <h2 className="font-display text-4xl font-black text-white leading-none">
              Stack Tower
            </h2>
            <p className="text-xs text-white/80 max-w-[230px]">
              Drop moving slabs dead-center to build sky-high. Overhangs slice right off.
            </p>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                startGame();
              }}
              className="min-h-[52px] px-8 rounded-full bg-white text-[#0F172A] text-sm font-black inline-flex items-center gap-2 shadow-xl active:scale-95 transition-transform cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              Start Stacking
            </button>
          </div>
        )}

        {phase === 'over' && (
          <div className="absolute inset-0 bg-black/65 backdrop-blur-xs flex flex-col items-center justify-center gap-4 p-6 text-center">
            <Trophy className="w-10 h-10 text-amber-300" />
            <div>
              <p className="font-mono text-4xl font-black text-white tabular-nums">{score}</p>
              <p className="text-xs text-white/75 mt-1">Best tower {best}</p>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  startGame();
                }}
                className="min-h-[48px] px-6 rounded-full bg-[#FF5C35] text-white text-sm font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                Stack Again
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onNextCard();
                }}
                className="min-h-[48px] px-5 rounded-full bg-white/15 border border-white/25 text-white text-xs font-bold cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// 3. CAMPUS FLAP — Twilight Arcade Flyer with Parallax Skyline & Bonus Rings
// ============================================================================
interface FlapPipe {
  x: number;
  gapY: number;
  gapH: number;
  passed: boolean;
}

const FLAP_BEST_KEY = 'campusly_flap_best';

export function CampusFlapGame({
  isActive,
  onReward,
  onNextCard,
  onGameActiveChange,
}: ChaosCardCommonProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [phase, setPhase] = useState<'idle' | 'playing' | 'paused' | 'over'>('idle');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => readBest(FLAP_BEST_KEY));
  useNonPassiveTouchLock(containerRef, phase === 'playing' && isActive);

  const stateRef = useRef({
    birdY: 0.48,
    birdVy: 0,
    score: 0,
    pipes: [] as FlapPipe[],
    spawnTimer: 1.0,
    skyOffset: 0,
    running: false,
  });

  const startGame = useCallback(() => {
    const s = stateRef.current;
    s.birdY = 0.48;
    s.birdVy = -0.35;
    s.score = 0;
    s.pipes = [];
    s.spawnTimer = 0.65;
    s.running = true;
    setScore(0);
    setPhase('playing');
    hapticTap('medium');
    playFlipSfx('jump');
  }, []);

  const flap = useCallback(() => {
    const s = stateRef.current;
    if (!s.running) return;
    s.birdVy = -0.68;
    hapticTap('light');
    playFlipSfx('jump');
  }, []);

  useEffect(() => {
    const activePlay = isActive && phase === 'playing';
    onGameActiveChange?.(activePlay);
    if (!isActive) {
      stateRef.current.running = false;
      setPhase((p) => (p === 'playing' ? 'paused' : p));
    }
    return () => {
      if (activePlay) onGameActiveChange?.(false);
    };
  }, [isActive, phase, onGameActiveChange]);

  const pauseGame = useCallback(() => {
    stateRef.current.running = false;
    setPhase('paused');
    hapticTap('light');
  }, []);

  const resumeGame = useCallback(() => {
    stateRef.current.running = true;
    setPhase('playing');
    hapticTap('light');
  }, []);

  const exitGame = useCallback(() => {
    stateRef.current.running = false;
    setPhase('idle');
    onGameActiveChange?.(false);
  }, [onGameActiveChange]);

  useEffect(() => {
    if (phase !== 'playing' || !isActive) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        e.stopPropagation();
        flap();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, isActive, flap]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    let rafId = 0;
    let last = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const rect = canvas.getBoundingClientRect();
      const targetW = Math.max(260, Math.floor(rect.width * dpr));
      const targetH = Math.max(320, Math.floor(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const w = canvas.width;
      const h = canvas.height;
      const s = stateRef.current;
      s.skyOffset = (s.skyOffset + dt * (s.running ? 48 : 14)) % w;

      if (s.running) {
        s.birdVy += 1.9 * dt;
        s.birdY += s.birdVy * dt;

        s.spawnTimer -= dt;
        if (s.spawnTimer <= 0) {
          const gapH = Math.max(0.24, 0.31 - s.score * 0.003);
          const gapY = 0.22 + Math.random() * (0.58 - gapH * 0.4);
          s.pipes.push({ x: 1.12, gapY, gapH, passed: false });
          s.spawnTimer = 1.48;
        }

        const pipeSpeed = Math.min(0.56, 0.38 + s.score * 0.007);
        const birdX = 0.28;
        for (const p of s.pipes) {
          p.x -= pipeSpeed * dt;
          if (!p.passed && p.x + 0.06 < birdX) {
            p.passed = true;
            s.score += 1;
            setScore(s.score);
            playFlipSfx('coin');
          }
          const inX = birdX + 0.032 > p.x && birdX - 0.032 < p.x + 0.13;
          const hitTop = s.birdY - 0.025 < p.gapY;
          const hitBot = s.birdY + 0.025 > p.gapY + p.gapH;
          if (inX && (hitTop || hitBot)) {
            s.running = false;
            playFlipSfx('crash');
            hapticTap('success');
            setPhase('over');
            setBest((prev) => {
              const next = Math.max(prev, s.score);
              if (next > prev) saveBest(FLAP_BEST_KEY, next);
              return next;
            });
            onReward(`Campus Flap ${s.score}`, Math.min(75, 12 + s.score * 4));
            break;
          }
        }
        s.pipes = s.pipes.filter((p) => p.x > -0.2);

        if (s.birdY > 0.96 || s.birdY < 0.02) {
          s.running = false;
          playFlipSfx('crash');
          hapticTap('success');
          setPhase('over');
          setBest((prev) => {
            const next = Math.max(prev, s.score);
            if (next > prev) saveBest(FLAP_BEST_KEY, next);
            return next;
          });
          onReward(`Campus Flap ${s.score}`, Math.min(75, 12 + s.score * 4));
        }
      }

      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#0F172A');
      bg.addColorStop(0.65, '#312E81');
      bg.addColorStop(1, '#F97316');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      ctx.fillStyle = 'rgba(15,23,42,0.55)';
      for (let i = -1; i < 8; i += 1) {
        const bx = ((i * w * 0.16 - s.skyOffset * 0.35) % (w * 1.28) + w * 1.28) % (w * 1.28) - w * 0.16;
        const bh = h * (0.14 + (Math.abs(i) % 3) * 0.07);
        ctx.fillRect(bx, h - bh, w * 0.13, bh);
      }

      for (const p of s.pipes) {
        const px = p.x * w;
        const pw = 0.13 * w;
        const topH = p.gapY * h;
        const botY = (p.gapY + p.gapH) * h;

        const pg = ctx.createLinearGradient(px, 0, px + pw, 0);
        pg.addColorStop(0, '#10B981');
        pg.addColorStop(0.5, '#34D399');
        pg.addColorStop(1, '#047857');
        ctx.fillStyle = pg;
        ctx.fillRect(px, 0, pw, topH);
        ctx.fillRect(px, botY, pw, h - botY);

        ctx.fillStyle = '#065F46';
        ctx.fillRect(px - 4 * dpr, topH - 18 * dpr, pw + 8 * dpr, 18 * dpr);
        ctx.fillRect(px - 4 * dpr, botY, pw + 8 * dpr, 18 * dpr);
      }

      const bx = 0.28 * w;
      const by = s.birdY * h;
      const angle = Math.max(-0.5, Math.min(0.8, s.birdVy * 0.9));
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(angle);
      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.ellipse(0, 0, 18 * dpr, 14 * dpr, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FF5C35';
      ctx.beginPath();
      ctx.moveTo(14 * dpr, -3 * dpr);
      ctx.lineTo(26 * dpr, 2 * dpr);
      ctx.lineTo(14 * dpr, 7 * dpr);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(6 * dpr, -4 * dpr, 5 * dpr, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.arc(7.5 * dpr, -4 * dpr, 2.4 * dpr, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [onReward]);

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full flex flex-col items-center justify-center"
      onClick={(e) => {
        e.stopPropagation();
        if (phase === 'playing') flap();
      }}
      style={{ touchAction: phase === 'playing' ? 'none' : 'pan-y' }}
    >
      <div className="relative w-full h-full rounded-[26px] overflow-hidden border border-white/15 bg-[#0F172A] shadow-2xl">
        <canvas ref={canvasRef} className="w-full h-full block cursor-pointer" />

        <div className="absolute top-3.5 inset-x-4 flex items-start justify-between pointer-events-none">
          <p className="font-mono text-4xl font-black text-white tabular-nums drop-shadow">{score}</p>
          <div className="flex items-start gap-2">
            <div className="text-right">
              <p className="text-[10px] font-bold text-white/60 uppercase tracking-wider">Best</p>
              <p className="font-mono text-sm font-extrabold text-white tabular-nums">{best}</p>
            </div>
            {phase === 'playing' && (
              <button
                type="button"
                aria-label="Pause Campus Flap"
                onClick={(e) => {
                  e.stopPropagation();
                  pauseGame();
                }}
                className="pointer-events-auto w-9 h-9 rounded-xl bg-black/55 border border-white/25 text-white flex items-center justify-center cursor-pointer active:scale-90"
              >
                <Pause className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {phase === 'paused' && (
          <PauseOverlay
            title="Campus Flap"
            onResume={resumeGame}
            onExit={exitGame}
            onNext={() => {
              exitGame();
              onNextCard();
            }}
          />
        )}

        {phase === 'idle' && (
          <div className="absolute inset-0 bg-black/45 backdrop-blur-[2px] flex flex-col items-center justify-center gap-4 p-6 text-center">
            <p className="text-xs font-bold text-emerald-300 uppercase tracking-wide">
              Arcade Classic
            </p>
            <h2 className="font-display text-4xl font-black text-white leading-none">
              Campus Flap
            </h2>
            <p className="text-xs text-white/80 max-w-[220px]">
              Tap anywhere to soar through the glowing gates. Don&apos;t blink.
            </p>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                startGame();
              }}
              className="min-h-[52px] px-8 rounded-full bg-white text-[#0F172A] text-sm font-black inline-flex items-center gap-2 shadow-xl active:scale-95 transition-transform cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              Take Off
            </button>
          </div>
        )}

        {phase === 'over' && (
          <div className="absolute inset-0 bg-black/65 backdrop-blur-xs flex flex-col items-center justify-center gap-4 p-6 text-center">
            <Trophy className="w-10 h-10 text-amber-300" />
            <div>
              <p className="font-mono text-4xl font-black text-white tabular-nums">{score}</p>
              <p className="text-xs text-white/75 mt-1">Best run {best}</p>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  startGame();
                }}
                className="min-h-[48px] px-6 rounded-full bg-[#FF5C35] text-white text-sm font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                Fly Again
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onNextCard();
                }}
                className="min-h-[48px] px-5 rounded-full bg-white/15 border border-white/25 text-white text-xs font-bold cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// 4. NEON SNAKE — Cyber Grid Arcade Snake with Golden Bonus Orbs
// ============================================================================
const SNAKE_BEST_KEY = 'campusly_snake_best';
const GRID = 16;

export function NeonSnakeGame({
  isActive,
  onReward,
  onNextCard,
  onGameActiveChange,
}: ChaosCardCommonProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [phase, setPhase] = useState<'idle' | 'playing' | 'paused' | 'over'>('idle');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => readBest(SNAKE_BEST_KEY));
  const touchRef = useRef<{ x: number; y: number } | null>(null);
  useNonPassiveTouchLock(containerRef, phase === 'playing' && isActive);

  const stateRef = useRef({
    snake: [
      { x: 8, y: 8 },
      { x: 7, y: 8 },
      { x: 6, y: 8 },
    ],
    dir: { x: 1, y: 0 },
    nextDir: { x: 1, y: 0 },
    food: { x: 12, y: 8, bonus: false },
    score: 0,
    acc: 0,
    running: false,
  });

  const setDirection = useCallback((nx: number, ny: number) => {
    const s = stateRef.current;
    if (!s.running) return;
    if (nx === -s.dir.x && ny === -s.dir.y) return;
    s.nextDir = { x: nx, y: ny };
    hapticTap('light');
  }, []);

  const spawnFood = () => {
    const s = stateRef.current;
    let x = 0;
    let y = 0;
    for (let tries = 0; tries < 40; tries += 1) {
      x = Math.floor(Math.random() * GRID);
      y = Math.floor(Math.random() * GRID);
      if (!s.snake.some((seg) => seg.x === x && seg.y === y)) break;
    }
    s.food = { x, y, bonus: Math.random() > 0.78 };
  };

  const startGame = useCallback(() => {
    const s = stateRef.current;
    s.snake = [
      { x: 8, y: 8 },
      { x: 7, y: 8 },
      { x: 6, y: 8 },
    ];
    s.dir = { x: 1, y: 0 };
    s.nextDir = { x: 1, y: 0 };
    s.score = 0;
    s.acc = 0;
    s.running = true;
    spawnFood();
    setScore(0);
    setPhase('playing');
    hapticTap('medium');
    playFlipSfx('pop');
  }, []);

  useEffect(() => {
    const activePlay = isActive && phase === 'playing';
    onGameActiveChange?.(activePlay);
    if (!isActive) {
      stateRef.current.running = false;
      setPhase((p) => (p === 'playing' ? 'paused' : p));
    }
    return () => {
      if (activePlay) onGameActiveChange?.(false);
    };
  }, [isActive, phase, onGameActiveChange]);

  const pauseGame = useCallback(() => {
    stateRef.current.running = false;
    setPhase('paused');
    hapticTap('light');
  }, []);

  const resumeGame = useCallback(() => {
    stateRef.current.running = true;
    setPhase('playing');
    hapticTap('light');
  }, []);

  const exitGame = useCallback(() => {
    stateRef.current.running = false;
    setPhase('idle');
    onGameActiveChange?.(false);
  }, [onGameActiveChange]);

  useEffect(() => {
    if (phase !== 'playing' || !isActive) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        setDirection(-1, 0);
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        setDirection(1, 0);
      } else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        e.stopPropagation();
        setDirection(0, -1);
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        e.stopPropagation();
        setDirection(0, 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, isActive, setDirection]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    let rafId = 0;
    let last = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const rect = canvas.getBoundingClientRect();
      const target = Math.max(240, Math.floor(Math.min(rect.width, rect.height) * dpr));
      if (canvas.width !== target || canvas.height !== target) {
        canvas.width = target;
        canvas.height = target;
      }

      const size = canvas.width;
      const cell = size / GRID;
      const s = stateRef.current;

      if (s.running) {
        const stepInterval = Math.max(0.075, 0.145 - s.score * 0.0025);
        s.acc += dt;
        while (s.acc >= stepInterval && s.running) {
          s.acc -= stepInterval;
          s.dir = s.nextDir;
          const head = s.snake[0];
          const nx = head.x + s.dir.x;
          const ny = head.y + s.dir.y;

          const hitWall = nx < 0 || nx >= GRID || ny < 0 || ny >= GRID;
          const hitSelf = s.snake.some((seg) => seg.x === nx && seg.y === ny);
          if (hitWall || hitSelf) {
            s.running = false;
            playFlipSfx('crash');
            hapticTap('success');
            setPhase('over');
            setBest((prev) => {
              const next = Math.max(prev, s.score);
              if (next > prev) saveBest(SNAKE_BEST_KEY, next);
              return next;
            });
            onReward(`Neon Snake ${s.score}`, Math.min(75, 12 + s.score * 3));
            break;
          }

          s.snake.unshift({ x: nx, y: ny });
          if (nx === s.food.x && ny === s.food.y) {
            s.score += s.food.bonus ? 3 : 1;
            setScore(s.score);
            playFlipSfx('coin');
            spawnFood();
          } else {
            s.snake.pop();
          }
        }
      }

      ctx.fillStyle = '#070B19';
      ctx.fillRect(0, 0, size, size);

      ctx.strokeStyle = 'rgba(99,102,241,0.14)';
      ctx.lineWidth = Math.max(1, dpr * 0.75);
      for (let i = 0; i <= GRID; i += 1) {
        ctx.beginPath();
        ctx.moveTo(i * cell, 0);
        ctx.lineTo(i * cell, size);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, i * cell);
        ctx.lineTo(size, i * cell);
        ctx.stroke();
      }

      const fx = (s.food.x + 0.5) * cell;
      const fy = (s.food.y + 0.5) * cell;
      const pulse = 0.85 + Math.sin(now * 0.01) * 0.15;
      ctx.fillStyle = s.food.bonus ? '#FACC15' : '#FF5C35';
      ctx.beginPath();
      ctx.arc(fx, fy, cell * 0.36 * pulse, 0, Math.PI * 2);
      ctx.fill();

      s.snake.forEach((seg, idx) => {
        const pct = 1 - idx / Math.max(1, s.snake.length);
        ctx.fillStyle = idx === 0 ? '#67E8F9' : `rgba(56,189,248,${0.4 + pct * 0.55})`;
        ctx.beginPath();
        ctx.roundRect(seg.x * cell + 2 * dpr, seg.y * cell + 2 * dpr, cell - 4 * dpr, cell - 4 * dpr, 5 * dpr);
        ctx.fill();
      });

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [onReward]);

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full flex flex-col items-center justify-center gap-3"
      onClick={(e) => e.stopPropagation()}
      onTouchStart={(e) => {
        if (phase !== 'playing') return;
        e.stopPropagation();
        const t = e.touches[0];
        touchRef.current = { x: t.clientX, y: t.clientY };
      }}
      onTouchMove={(e) => {
        if (phase === 'playing') e.stopPropagation();
      }}
      onTouchEnd={(e) => {
        if (phase !== 'playing' || !touchRef.current) return;
        e.stopPropagation();
        const t = e.changedTouches[0];
        const dx = t.clientX - touchRef.current.x;
        const dy = t.clientY - touchRef.current.y;
        touchRef.current = null;
        if (Math.abs(dx) < 18 && Math.abs(dy) < 18) return;
        if (Math.abs(dx) > Math.abs(dy)) setDirection(dx < 0 ? -1 : 1, 0);
        else setDirection(0, dy < 0 ? -1 : 1);
      }}
      style={{ touchAction: phase === 'playing' ? 'none' : 'pan-y' }}
    >
      <div className="w-full max-w-[330px] flex items-center justify-between px-1">
        <div>
          <p className="text-[11px] font-bold text-cyan-300 uppercase tracking-wide">Neon Snake</p>
          <p className="font-mono text-2xl font-black text-white tabular-nums leading-none">{score}</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="text-right">
            <p className="text-[10px] font-bold text-white/60 uppercase tracking-wider">Best</p>
            <p className="font-mono text-sm font-extrabold text-white tabular-nums">{best}</p>
          </div>
          {phase === 'playing' && (
            <button
              type="button"
              aria-label="Pause Neon Snake"
              onClick={pauseGame}
              className="w-9 h-9 rounded-xl bg-white/12 border border-white/25 text-white flex items-center justify-center cursor-pointer active:scale-90"
            >
              <Pause className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div className="relative w-full max-w-[330px] aspect-square rounded-[24px] overflow-hidden border border-white/15 bg-[#070B19] shadow-2xl">
        <canvas ref={canvasRef} className="w-full h-full block" />

        {phase === 'paused' && (
          <PauseOverlay
            title="Neon Snake"
            onResume={resumeGame}
            onExit={exitGame}
            onNext={() => {
              exitGame();
              onNextCard();
            }}
          />
        )}

        {phase === 'idle' && (
          <div className="absolute inset-0 bg-black/50 backdrop-blur-[2px] flex flex-col items-center justify-center gap-3 p-5 text-center">
            <h2 className="font-display text-3xl font-black text-white">Neon Snake</h2>
            <p className="text-xs text-white/80 max-w-[200px]">
              Swipe or use the pad. Gold orbs give +3.
            </p>
            <button
              type="button"
              onClick={startGame}
              className="min-h-[48px] px-7 rounded-full bg-white text-[#0F172A] text-sm font-black inline-flex items-center gap-2 cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              Play Snake
            </button>
          </div>
        )}

        {phase === 'over' && (
          <div className="absolute inset-0 bg-black/68 backdrop-blur-xs flex flex-col items-center justify-center gap-3 p-5 text-center">
            <Trophy className="w-9 h-9 text-amber-300" />
            <p className="font-mono text-3xl font-black text-white tabular-nums">{score}</p>
            <p className="text-xs text-white/75">Best {best}</p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={startGame}
                className="min-h-[44px] px-5 rounded-full bg-[#FF5C35] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                Retry
              </button>
              <button
                type="button"
                onClick={onNextCard}
                className="min-h-[44px] px-4 rounded-full bg-white/15 border border-white/25 text-white text-xs font-bold cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {phase === 'playing' && (
        <div className="grid grid-cols-3 gap-1.5 w-[156px]">
          <div />
          <button
            type="button"
            aria-label="Snake up"
            onClick={() => setDirection(0, -1)}
            className="h-11 rounded-xl bg-white/12 border border-white/20 text-white flex items-center justify-center active:scale-90 cursor-pointer"
          >
            <ChevronUp className="w-5 h-5" />
          </button>
          <div />
          <button
            type="button"
            aria-label="Snake left"
            onClick={() => setDirection(-1, 0)}
            className="h-11 rounded-xl bg-white/12 border border-white/20 text-white flex items-center justify-center active:scale-90 cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            aria-label="Snake down"
            onClick={() => setDirection(0, 1)}
            className="h-11 rounded-xl bg-white/12 border border-white/20 text-white flex items-center justify-center active:scale-90 cursor-pointer"
          >
            <ChevronDown className="w-5 h-5" />
          </button>
          <button
            type="button"
            aria-label="Snake right"
            onClick={() => setDirection(1, 0)}
            className="h-11 rounded-xl bg-white/12 border border-white/20 text-white flex items-center justify-center active:scale-90 cursor-pointer"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>
      )}
    </div>
  );
}
