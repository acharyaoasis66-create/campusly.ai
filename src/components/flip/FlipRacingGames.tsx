import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Flame,
  LogOut,
  Pause,
  Play,
  RotateCcw,
  Trophy,
  Zap,
} from 'lucide-react';
import nitroBackdropUrl from '../../assets/images/nitro_rush_backdrop_1797685940741.jpg';
import asphaltTexUrl from '../../assets/images/street_asphalt_texture_1797685940804.jpg';
import { playFlipSfx } from '../../lib/flipAudio';
import { hapticTap } from '../../lib/haptics';
import type { ChaosCardCommonProps } from './FlipChaosCards';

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

function useNonPassiveTouchLock(ref: RefObject<HTMLDivElement | null>, locked: boolean) {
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

function RacingPauseOverlay({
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
      className="absolute inset-0 z-20 bg-black/74 backdrop-blur-xs flex flex-col items-center justify-center gap-3.5 p-6 text-center"
      onClick={(e) => e.stopPropagation()}
    >
      <p className="text-xs font-bold text-amber-300 uppercase tracking-widest">Paused</p>
      <h3 className="font-display text-3xl font-black text-white leading-none">{title}</h3>
      <p className="text-xs text-white/70 max-w-[220px]">
        Scroll unlocked — swipe to another card or drop back in at full throttle.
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

// ============================================================================
// 1. NITRO RUSH — High-Adrenaline 3D-Perspective Highway Supercar Racer
//    Features photoreal coastal night backdrop, real road sheen, traffic weave,
//    near-miss combo bursts, volumetric headlights & 420 KM/H NITRO surge!
// ============================================================================
interface TrafficCar {
  lane: number;
  z: number;
  speedRatio: number;
  color: string;
  accent: string;
  kind: 'coupe' | 'suv' | 'truck';
  passed: boolean;
}

interface NitroPickup {
  lane: number;
  z: number;
  collected: boolean;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}

const NITRO_BEST_KEY = 'campusly_nitro_rush_best';

const TRAFFIC_PALETTE = [
  { color: '#E2E8F0', accent: '#94A3B8' },
  { color: '#3B82F6', accent: '#1D4ED8' },
  { color: '#FACC15', accent: '#CA8A04' },
  { color: '#10B981', accent: '#047857' },
  { color: '#A855F7', accent: '#6B21A8' },
  { color: '#475569', accent: '#1E293B' },
];

export function NitroRushGame({
  isActive,
  onReward,
  onNextCard,
  onGameActiveChange,
}: ChaosCardCommonProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const backdropRef = useRef<HTMLImageElement | null>(null);
  const asphaltRef = useRef<HTMLImageElement | null>(null);

  const [phase, setPhase] = useState<'idle' | 'playing' | 'paused' | 'over'>('idle');
  const [score, setScore] = useState(0);
  const [kmh, setKmh] = useState(145);
  const [nitroPct, setNitroPct] = useState(65);
  const [nitroActive, setNitroActive] = useState(false);
  const [comboLabel, setComboLabel] = useState<string | null>(null);
  const [best, setBest] = useState(() => readBest(NITRO_BEST_KEY));

  useNonPassiveTouchLock(containerRef, phase === 'playing' && isActive);

  useEffect(() => {
    const bg = new Image();
    bg.src = nitroBackdropUrl;
    backdropRef.current = bg;
    const road = new Image();
    road.src = asphaltTexUrl;
    asphaltRef.current = road;
  }, []);

  const stateRef = useRef({
    lane: 1,
    renderLane: 1,
    tilt: 0,
    speed: 1.0,
    roadOffset: 0,
    distance: 0,
    bonusScore: 0,
    nitro: 65,
    boosting: false,
    boostTimer: 0,
    nearMissStreak: 0,
    spawnTimer: 0.45,
    pickupTimer: 1.8,
    shake: 0,
    traffic: [] as TrafficCar[],
    pickups: [] as NitroPickup[],
    sparks: [] as Spark[],
    running: false,
    comboTimer: 0,
  });

  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const shiftLane = useCallback((dir: -1 | 1) => {
    const s = stateRef.current;
    if (!s.running) return;
    const next = Math.max(0, Math.min(3, s.lane + dir));
    if (next !== s.lane) {
      s.lane = next;
      s.tilt = dir * 0.24;
      hapticTap('light');
      playFlipSfx('tick');
    }
  }, []);

  const triggerNitro = useCallback(() => {
    const s = stateRef.current;
    if (!s.running || s.boosting || s.nitro < 35) return;
    s.boosting = true;
    s.boostTimer = 2.6;
    s.shake = 7;
    setNitroActive(true);
    playFlipSfx('nitro');
    hapticTap('medium');
  }, []);

  const startGame = useCallback(() => {
    const s = stateRef.current;
    s.lane = 1;
    s.renderLane = 1;
    s.tilt = 0;
    s.speed = 1.05;
    s.roadOffset = 0;
    s.distance = 0;
    s.bonusScore = 0;
    s.nitro = 65;
    s.boosting = false;
    s.boostTimer = 0;
    s.nearMissStreak = 0;
    s.spawnTimer = 0.45;
    s.pickupTimer = 1.6;
    s.shake = 0;
    s.traffic = [];
    s.pickups = [];
    s.sparks = [];
    s.running = true;
    s.comboTimer = 0;
    setScore(0);
    setKmh(165);
    setNitroPct(65);
    setNitroActive(false);
    setComboLabel(null);
    setPhase('playing');
    hapticTap('medium');
    playFlipSfx('nitro');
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
        shiftLane(-1);
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        shiftLane(1);
      } else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        triggerNitro();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, isActive, shiftLane, triggerNitro]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    let rafId = 0;
    let last = performance.now();
    let hudTick = 0;

    const project = (lanePos: number, z: number, w: number, h: number) => {
      const horizonY = h * 0.43;
      const bottomY = h * 0.99;
      const persp = Math.pow(Math.max(0.02, z), 1.48);
      const y = horizonY + (bottomY - horizonY) * persp;
      const halfRoad = w * 0.065 + w * 0.47 * persp;
      const x = w * 0.5 + (lanePos - 1.5) * (halfRoad * 0.49);
      const scale = 0.14 + persp * 1.02;
      return { x, y, halfRoad, scale };
    };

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
        if (s.boosting) {
          s.boostTimer -= dt;
          s.nitro = Math.max(0, s.nitro - dt * 36);
          if (s.boostTimer <= 0 || s.nitro <= 0) {
            s.boosting = false;
            setNitroActive(false);
          }
        } else {
          s.nitro = Math.min(100, s.nitro + dt * 5.2);
        }

        const baseTarget = Math.min(2.05, s.speed + dt * 0.028);
        s.speed = baseTarget;
        const effectiveSpeed = s.boosting ? s.speed * 1.68 : s.speed;

        s.distance += dt * effectiveSpeed * 55;
        s.roadOffset = (s.roadOffset + dt * effectiveSpeed * 4.4) % 1;
        s.renderLane += (s.lane - s.renderLane) * Math.min(1, dt * 15);
        s.tilt *= Math.pow(0.015, dt);

        if (s.comboTimer > 0) {
          s.comboTimer -= dt;
          if (s.comboTimer <= 0) {
            setComboLabel(null);
            s.nearMissStreak = 0;
          }
        }

        s.spawnTimer -= dt;
        if (s.spawnTimer <= 0) {
          const openLane = Math.floor(Math.random() * 4);
          const count = effectiveSpeed > 1.55 && Math.random() > 0.35 ? 2 : Math.random() > 0.55 ? 2 : 1;
          const used = new Set<number>([openLane]);
          for (let i = 0; i < count; i += 1) {
            const avail = [0, 1, 2, 3].filter((l) => !used.has(l));
            if (avail.length === 0) break;
            const lane = avail[Math.floor(Math.random() * avail.length)];
            used.add(lane);
            const pal = TRAFFIC_PALETTE[Math.floor(Math.random() * TRAFFIC_PALETTE.length)];
            const r = Math.random();
            s.traffic.push({
              lane,
              z: 0.03,
              speedRatio: 0.34 + Math.random() * 0.16,
              color: pal.color,
              accent: pal.accent,
              kind: r < 0.58 ? 'coupe' : r < 0.85 ? 'suv' : 'truck',
              passed: false,
            });
          }
          s.spawnTimer = Math.max(0.42, 1.05 - effectiveSpeed * 0.25);
        }

        s.pickupTimer -= dt;
        if (s.pickupTimer <= 0) {
          s.pickups.push({
            lane: Math.floor(Math.random() * 4),
            z: 0.03,
            collected: false,
          });
          s.pickupTimer = 2.4 + Math.random() * 1.4;
        }

        s.traffic.forEach((car) => {
          car.z += dt * (effectiveSpeed - car.speedRatio * 0.5) * 0.72;
        });
        s.pickups.forEach((p) => {
          p.z += dt * effectiveSpeed * 0.72;
        });

        for (const p of s.pickups) {
          if (!p.collected && p.z > 0.76 && p.z < 0.9 && Math.abs(p.lane - s.renderLane) < 0.58) {
            p.collected = true;
            s.nitro = Math.min(100, s.nitro + 34);
            s.bonusScore += 100;
            playFlipSfx('coin');
            hapticTap('light');
            const pt = project(p.lane, p.z, w, h);
            for (let i = 0; i < 8; i += 1) {
              s.sparks.push({
                x: pt.x,
                y: pt.y - 20 * pt.scale * dpr,
                vx: (Math.random() - 0.5) * 240,
                vy: (Math.random() - 0.9) * 180,
                life: 0.4,
                color: '#38BDF8',
              });
            }
          }
        }

        for (const car of s.traffic) {
          if (car.z > 0.79 && car.z < 0.89 && Math.abs(car.lane - s.renderLane) < 0.47) {
            if (s.boosting) {
              // Nitro ram shatters traffic into sparks instead of instant cheap death!
              car.z = 2;
              s.bonusScore += 150;
              s.shake = 12;
              playFlipSfx('crash');
              hapticTap('medium');
              const pt = project(car.lane, 0.84, w, h);
              for (let i = 0; i < 14; i += 1) {
                s.sparks.push({
                  x: pt.x,
                  y: pt.y - 28 * dpr,
                  vx: (Math.random() - 0.5) * 420,
                  vy: (Math.random() - 0.8) * 320,
                  life: 0.55,
                  color: i % 2 === 0 ? '#FF5C35' : '#FACC15',
                });
              }
            } else {
              s.running = false;
              s.shake = 22;
              playFlipSfx('crash');
              hapticTap('success');
              const finalScore = Math.floor(s.distance + s.bonusScore);
              setScore(finalScore);
              setPhase('over');
              setNitroActive(false);
              setBest((prev) => {
                const next = Math.max(prev, finalScore);
                if (next > prev) saveBest(NITRO_BEST_KEY, next);
                return next;
              });
              onReward(`Nitro Rush ${finalScore}`, Math.min(90, 20 + Math.floor(finalScore / 80)));
              break;
            }
          } else if (!car.passed && car.z >= 0.89) {
            car.passed = true;
            if (Math.abs(car.lane - s.renderLane) < 1.15) {
              s.nearMissStreak += 1;
              const pts = 50 * Math.min(5, s.nearMissStreak);
              s.bonusScore += pts;
              s.nitro = Math.min(100, s.nitro + 12);
              s.comboTimer = 2.0;
              setComboLabel(`NEAR MISS +${pts}`);
              playFlipSfx('near_miss');
            }
          }
        }

        s.traffic = s.traffic.filter((c) => c.z < 1.25);
        s.pickups = s.pickups.filter((p) => p.z < 1.2 && !p.collected);

        hudTick += dt;
        if (hudTick > 0.07) {
          hudTick = 0;
          setScore(Math.floor(s.distance + s.bonusScore));
          setKmh(Math.floor(130 + effectiveSpeed * 108));
          setNitroPct(Math.round(s.nitro));
        }
      }

      if (s.shake > 0) s.shake = Math.max(0, s.shake - dt * 52);
      s.sparks.forEach((sp) => {
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.vy += 480 * dt;
        sp.life -= dt;
      });
      s.sparks = s.sparks.filter((sp) => sp.life > 0);

      ctx.save();
      if (s.shake > 0) {
        ctx.translate((Math.random() - 0.5) * s.shake * dpr, (Math.random() - 0.5) * s.shake * dpr);
      }

      // 1. Real photorealistic night coastal bridge skyline backdrop
      const bg = backdropRef.current;
      if (bg && bg.complete && bg.naturalWidth > 0) {
        const panX = (1.5 - s.renderLane) * 14 * dpr;
        const imgAspect = bg.naturalWidth / bg.naturalHeight;
        const drawH = h * 0.62;
        const drawW = Math.max(w * 1.14, drawH * imgAspect);
        ctx.drawImage(bg, (w - drawW) / 2 + panX, -h * 0.08, drawW, drawH);
      } else {
        const sky = ctx.createLinearGradient(0, 0, 0, h * 0.45);
        sky.addColorStop(0, '#050816');
        sky.addColorStop(1, '#1E1B4B');
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, w, h * 0.45);
      }

      // Dark coastal water/shoulder beneath horizon
      const shoulder = ctx.createLinearGradient(0, h * 0.43, 0, h);
      shoulder.addColorStop(0, '#0B1120');
      shoulder.addColorStop(1, '#03050A');
      ctx.fillStyle = shoulder;
      ctx.fillRect(0, h * 0.43, w, h * 0.57);

      // 2. Perspective Highway Surface with real texture sheen
      const tL = project(-0.62, 0.02, w, h);
      const tR = project(3.62, 0.02, w, h);
      const bL = project(-0.62, 1.04, w, h);
      const bR = project(3.62, 1.04, w, h);

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(tL.x, tL.y);
      ctx.lineTo(tR.x, tR.y);
      ctx.lineTo(bR.x, bR.y);
      ctx.lineTo(bL.x, bL.y);
      ctx.closePath();
      ctx.clip();

      const roadImg = asphaltRef.current;
      if (roadImg && roadImg.complete && roadImg.naturalWidth > 0) {
        const pat = ctx.createPattern(roadImg, 'repeat');
        if (pat) {
          ctx.fillStyle = pat;
          ctx.fillRect(0, h * 0.43, w, h * 0.58);
        }
      } else {
        ctx.fillStyle = '#181E2B';
        ctx.fill();
      }
      const roadShade = ctx.createLinearGradient(0, h * 0.43, 0, h);
      roadShade.addColorStop(0, 'rgba(5,8,22,0.82)');
      roadShade.addColorStop(0.28, 'rgba(15,23,42,0.34)');
      roadShade.addColorStop(1, 'rgba(2,6,14,0.48)');
      ctx.fillStyle = roadShade;
      ctx.fillRect(0, h * 0.43, w, h * 0.58);

      // Moving speed bands for blistering velocity sensation
      for (let i = 0; i < 12; i += 1) {
        const z = (i + s.roadOffset) / 12;
        const zNext = Math.min(1.05, z + 0.042);
        const lA = project(0.5, z, w, h);
        const lB = project(0.5, zNext, w, h);
        ctx.strokeStyle = `rgba(255,255,255,${0.25 + z * 0.55})`;
        ctx.lineWidth = (1.5 + z * 4) * dpr;
        [0.5, 1.5, 2.5].forEach((lane) => {
          const p1 = project(lane, z, w, h);
          const p2 = project(lane, zNext, w, h);
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.stroke();
        });
        void lA;
        void lB;
      }
      ctx.restore();

      // Guardrails + glowing streetlamp posts receding into mist
      ctx.strokeStyle = s.boosting ? '#38BDF8' : '#FF5C35';
      ctx.lineWidth = 3.5 * dpr;
      ctx.beginPath();
      ctx.moveTo(tL.x, tL.y);
      ctx.lineTo(bL.x, bL.y);
      ctx.moveTo(tR.x, tR.y);
      ctx.lineTo(bR.x, bR.y);
      ctx.stroke();

      for (let i = 0; i < 7; i += 1) {
        const z = (i + s.roadOffset) / 7;
        [-0.78, 3.78].forEach((edge) => {
          const p = project(edge, z, w, h);
          const postH = 128 * p.scale * dpr;
          ctx.fillStyle = '#334155';
          ctx.fillRect(p.x - 2 * p.scale * dpr, p.y - postH, 4 * p.scale * dpr, postH);
          const glow = ctx.createRadialGradient(p.x, p.y - postH, 0, p.x, p.y - postH, 28 * p.scale * dpr);
          glow.addColorStop(0, 'rgba(255,214,130,0.95)');
          glow.addColorStop(1, 'rgba(255,140,60,0)');
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(p.x, p.y - postH, 28 * p.scale * dpr, 0, Math.PI * 2);
          ctx.fill();
        });
      }

      // 3. Nitro pickups + traffic cars sorted back-to-front
      const drawables = [
        ...s.pickups.filter((p) => !p.collected).map((p) => ({ kind: 'pickup' as const, z: p.z, p })),
        ...s.traffic.map((c) => ({ kind: 'car' as const, z: c.z, c })),
      ].sort((a, b) => a.z - b.z);

      for (const item of drawables) {
        if (item.kind === 'pickup') {
          const pt = project(item.p.lane, item.p.z, w, h);
          const r = 16 * pt.scale * dpr;
          const g = ctx.createRadialGradient(pt.x, pt.y - 18 * pt.scale * dpr, 2, pt.x, pt.y - 18 * pt.scale * dpr, r * 2);
          g.addColorStop(0, 'rgba(56,189,248,0.95)');
          g.addColorStop(1, 'rgba(56,189,248,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y - 18 * pt.scale * dpr, r * 2, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#0EA5E9';
          ctx.beginPath();
          ctx.arc(pt.x, pt.y - 18 * pt.scale * dpr, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#E0F2FE';
          ctx.lineWidth = 2.5 * dpr;
          ctx.stroke();
        } else {
          const car = item.c;
          const pt = project(car.lane, car.z, w, h);
          const cw = (car.kind === 'truck' ? 68 : car.kind === 'suv' ? 62 : 56) * pt.scale * dpr;
          const ch = (car.kind === 'truck' ? 74 : car.kind === 'suv' ? 50 : 38) * pt.scale * dpr;
          const x = pt.x - cw / 2;
          const y = pt.y - ch;

          // Contact shadow
          ctx.fillStyle = 'rgba(0,0,0,0.58)';
          ctx.beginPath();
          ctx.ellipse(pt.x, pt.y + 3 * pt.scale * dpr, cw * 0.56, 8 * pt.scale * dpr, 0, 0, Math.PI * 2);
          ctx.fill();

          // Red brake-light glow pool on wet asphalt
          const lightPool = ctx.createRadialGradient(pt.x, pt.y + 4 * dpr, 2, pt.x, pt.y + 4 * dpr, cw * 0.65);
          lightPool.addColorStop(0, 'rgba(239,68,68,0.42)');
          lightPool.addColorStop(1, 'rgba(239,68,68,0)');
          ctx.fillStyle = lightPool;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y + 4 * dpr, cw * 0.65, 0, Math.PI * 2);
          ctx.fill();

          // Body + cabin shading
          ctx.fillStyle = '#0B0F19';
          ctx.fillRect(x + cw * 0.06, pt.y - 10 * pt.scale * dpr, cw * 0.2, 12 * pt.scale * dpr);
          ctx.fillRect(x + cw * 0.74, pt.y - 10 * pt.scale * dpr, cw * 0.2, 12 * pt.scale * dpr);

          const bodyGrad = ctx.createLinearGradient(x, y, x + cw, y + ch);
          bodyGrad.addColorStop(0, car.color);
          bodyGrad.addColorStop(1, car.accent);
          ctx.fillStyle = bodyGrad;
          ctx.beginPath();
          ctx.roundRect(x, y, cw, ch * 0.9, 8 * pt.scale * dpr);
          ctx.fill();

          // Rear windshield
          ctx.fillStyle = '#0F172A';
          ctx.beginPath();
          ctx.roundRect(x + cw * 0.14, y + ch * 0.12, cw * 0.72, ch * 0.34, 4 * pt.scale * dpr);
          ctx.fill();

          // Twin LED taillights
          ctx.fillStyle = '#FF2D55';
          ctx.fillRect(x + cw * 0.1, y + ch * 0.6, cw * 0.24, ch * 0.14);
          ctx.fillRect(x + cw * 0.66, y + ch * 0.6, cw * 0.24, ch * 0.14);
        }
      }

      // 4. Player Supercar — glossy crimson-black hypercar with glowing taillights & nitro exhaust!
      const pp = project(s.renderLane, 0.87, w, h);
      ctx.save();
      ctx.translate(pp.x, pp.y);
      ctx.rotate(s.tilt);
      const pw = 66 * dpr;
      const ph = 42 * dpr;

      ctx.fillStyle = 'rgba(0,0,0,0.68)';
      ctx.beginPath();
      ctx.ellipse(0, 6 * dpr, pw * 0.62, 10 * dpr, 0, 0, Math.PI * 2);
      ctx.fill();

      // Rear underglow
      const under = ctx.createRadialGradient(0, 0, 4, 0, 0, pw * 0.8);
      under.addColorStop(0, s.boosting ? 'rgba(56,189,248,0.75)' : 'rgba(255,56,100,0.45)');
      under.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = under;
      ctx.beginPath();
      ctx.arc(0, 0, pw * 0.8, 0, Math.PI * 2);
      ctx.fill();

      // Wide racing tires
      ctx.fillStyle = '#090D16';
      ctx.fillRect(-pw * 0.5, -12 * dpr, 15 * dpr, 18 * dpr);
      ctx.fillRect(pw * 0.5 - 15 * dpr, -12 * dpr, 15 * dpr, 18 * dpr);

      // Sculpted lower chassis
      const carGrad = ctx.createLinearGradient(-pw / 2, -ph, pw / 2, 0);
      carGrad.addColorStop(0, '#DC2626');
      carGrad.addColorStop(0.5, '#FF3B30');
      carGrad.addColorStop(1, '#7F1D1D');
      ctx.fillStyle = carGrad;
      ctx.beginPath();
      ctx.roundRect(-pw / 2, -ph * 0.72, pw, ph * 0.68, 9 * dpr);
      ctx.fill();

      // Aerodynamic cockpit canopy
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.moveTo(-pw * 0.34, -ph * 0.68);
      ctx.lineTo(-pw * 0.22, -ph * 1.12);
      ctx.lineTo(pw * 0.22, -ph * 1.12);
      ctx.lineTo(pw * 0.34, -ph * 0.68);
      ctx.closePath();
      ctx.fill();

      // Carbon-fiber rear GT wing
      ctx.fillStyle = '#0B0F19';
      ctx.fillRect(-pw * 0.46, -ph * 0.94, pw * 0.92, 5 * dpr);
      ctx.fillRect(-pw * 0.3, -ph * 0.94, 4 * dpr, 12 * dpr);
      ctx.fillRect(pw * 0.3 - 4 * dpr, -ph * 0.94, 4 * dpr, 12 * dpr);

      // Aggressive full-width LED tail light bar
      ctx.fillStyle = '#FF1E56';
      ctx.shadowColor = '#FF1E56';
      ctx.shadowBlur = 14 * dpr;
      ctx.fillRect(-pw * 0.42, -ph * 0.48, pw * 0.84, 5.5 * dpr);
      ctx.shadowBlur = 0;

      // Twin exhaust nitro flames
      if (s.boosting) {
        const flameH = (22 + Math.random() * 20) * dpr;
        [-pw * 0.2, pw * 0.2].forEach((ex) => {
          const fg = ctx.createLinearGradient(ex, -4 * dpr, ex, flameH);
          fg.addColorStop(0, '#FFFFFF');
          fg.addColorStop(0.35, '#38BDF8');
          fg.addColorStop(1, 'rgba(14,165,233,0)');
          ctx.fillStyle = fg;
          ctx.beginPath();
          ctx.moveTo(ex - 7 * dpr, -4 * dpr);
          ctx.lineTo(ex, flameH);
          ctx.lineTo(ex + 7 * dpr, -4 * dpr);
          ctx.closePath();
          ctx.fill();
        });
      }
      ctx.restore();

      // 5. Radial speedlines on high speed / NITRO surge
      if (s.running && (s.boosting || s.speed > 1.45)) {
        ctx.strokeStyle = s.boosting ? 'rgba(125,211,252,0.52)' : 'rgba(255,255,255,0.22)';
        ctx.lineWidth = (s.boosting ? 2.5 : 1.5) * dpr;
        const count = s.boosting ? 18 : 8;
        for (let i = 0; i < count; i += 1) {
          const ang = (i / count) * Math.PI * 2 + (now * 0.002);
          const r1 = w * (0.28 + ((now * 0.004 + i) % 0.14));
          const r2 = r1 + w * (s.boosting ? 0.2 : 0.1);
          ctx.beginPath();
          ctx.moveTo(w * 0.5 + Math.cos(ang) * r1, h * 0.48 + Math.sin(ang) * r1);
          ctx.lineTo(w * 0.5 + Math.cos(ang) * r2, h * 0.48 + Math.sin(ang) * r2);
          ctx.stroke();
        }
      }

      for (const sp of s.sparks) {
        ctx.fillStyle = sp.color;
        ctx.globalAlpha = Math.max(0, sp.life * 2);
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 4 * dpr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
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
      onClick={(e) => e.stopPropagation()}
      onTouchStart={(e) => {
        if (phase !== 'playing') return;
        e.stopPropagation();
        const t = e.touches[0];
        touchStartRef.current = { x: t.clientX, y: t.clientY };
      }}
      onTouchMove={(e) => {
        if (phase === 'playing') e.stopPropagation();
      }}
      onTouchEnd={(e) => {
        if (phase !== 'playing' || !touchStartRef.current) return;
        e.stopPropagation();
        const t = e.changedTouches[0];
        const dx = t.clientX - touchStartRef.current.x;
        const dy = t.clientY - touchStartRef.current.y;
        touchStartRef.current = null;
        if (Math.abs(dx) < 18 && Math.abs(dy) < 18) return;
        if (Math.abs(dx) > Math.abs(dy)) shiftLane(dx < 0 ? -1 : 1);
        else if (dy < -24) triggerNitro();
      }}
      style={{ touchAction: phase === 'playing' ? 'none' : 'pan-y' }}
    >
      <div className="relative w-full h-full rounded-[26px] overflow-hidden border border-white/15 bg-[#050816] shadow-2xl">
        <canvas ref={canvasRef} className="w-full h-full block" />

        {/* Adrenaline Speedometer HUD */}
        <div className="absolute top-3.5 inset-x-4 flex items-start justify-between pointer-events-none">
          <div>
            <p className="font-mono text-2xl font-black text-white tabular-nums leading-none drop-shadow">
              {score}
            </p>
            <p className={`font-mono text-xs font-extrabold tabular-nums mt-0.5 ${nitroActive ? 'text-sky-300' : 'text-amber-300'}`}>
              {kmh} KM/H
            </p>
          </div>
          <div className="flex items-start gap-2">
            <div className="text-right">
              <p className="text-[10px] font-bold text-white/60 uppercase tracking-wider">Best</p>
              <p className="font-mono text-sm font-extrabold text-white tabular-nums">{best}</p>
            </div>
            {phase === 'playing' && (
              <button
                type="button"
                aria-label="Pause Nitro Rush"
                onClick={pauseGame}
                className="pointer-events-auto w-9 h-9 rounded-xl bg-black/55 border border-white/25 text-white flex items-center justify-center cursor-pointer active:scale-90"
              >
                <Pause className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {comboLabel && phase === 'playing' && (
          <div className="absolute top-16 inset-x-0 text-center pointer-events-none">
            <span className="font-display text-lg font-black text-amber-300 tracking-wide drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">
              {comboLabel}
            </span>
          </div>
        )}

        {/* Controls + Nitro Tank */}
        {phase === 'playing' && (
          <div className="absolute bottom-4 inset-x-3 space-y-2.5 pointer-events-auto">
            <div className="h-2 w-full max-w-[180px] mx-auto rounded-full bg-black/55 border border-white/20 overflow-hidden">
              <div
                className={`h-full transition-all duration-100 ${nitroActive ? 'bg-sky-300' : 'bg-gradient-to-r from-[#FF5C35] to-sky-400'}`}
                style={{ width: `${nitroPct}%` }}
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Steer left"
                  onClick={() => shiftLane(-1)}
                  className="w-13 h-12 rounded-2xl bg-black/50 border border-white/25 text-white flex items-center justify-center active:scale-90 cursor-pointer"
                >
                  <ChevronLeft className="w-6 h-6" />
                </button>
                <button
                  type="button"
                  aria-label="Steer right"
                  onClick={() => shiftLane(1)}
                  className="w-13 h-12 rounded-2xl bg-black/50 border border-white/25 text-white flex items-center justify-center active:scale-90 cursor-pointer"
                >
                  <ChevronRight className="w-6 h-6" />
                </button>
              </div>
              <button
                type="button"
                onClick={triggerNitro}
                disabled={nitroPct < 35 && !nitroActive}
                className={`min-h-[48px] px-5 rounded-2xl text-xs font-black inline-flex items-center gap-1.5 shadow-lg active:scale-90 transition-all cursor-pointer disabled:opacity-40 ${
                  nitroActive
                    ? 'bg-sky-400 text-[#041C2C]'
                    : 'bg-gradient-to-r from-[#FF5C35] to-amber-400 text-[#111827]'
                }`}
              >
                <Flame className="w-4 h-4 fill-current" />
                {nitroActive ? 'BOOSTING' : 'NITRO'}
              </button>
            </div>
          </div>
        )}

        {phase === 'paused' && (
          <RacingPauseOverlay
            title="Nitro Rush"
            onResume={resumeGame}
            onExit={exitGame}
            onNext={() => {
              exitGame();
              onNextCard();
            }}
          />
        )}

        {phase === 'idle' && (
          <div className="absolute inset-0 bg-black/42 backdrop-blur-[2px] flex flex-col items-center justify-center gap-4 p-6 text-center">
            <p className="text-xs font-bold text-sky-300 tracking-widest uppercase">
              Night Highway Racer
            </p>
            <h2 className="font-display text-4xl font-black text-white leading-none">
              Nitro Rush
            </h2>
            <p className="text-xs text-white/80 max-w-[235px]">
              Weave through 4 lanes at 300+ KM/H. Score near-miss combos to charge NITRO and smash straight through traffic.
            </p>
            <button
              type="button"
              onClick={startGame}
              className="min-h-[52px] px-8 rounded-full bg-white text-[#0F172A] text-sm font-black inline-flex items-center gap-2 shadow-xl active:scale-95 transition-transform cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              Hit the Gas
            </button>
          </div>
        )}

        {phase === 'over' && (
          <div className="absolute inset-0 bg-black/68 backdrop-blur-xs flex flex-col items-center justify-center gap-4 p-6 text-center">
            <Trophy className="w-10 h-10 text-amber-300" />
            <div>
              <p className="font-mono text-4xl font-black text-white tabular-nums">{score}</p>
              <p className="text-xs text-white/75 mt-1">Best run {best}</p>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={startGame}
                className="min-h-[48px] px-6 rounded-full bg-[#FF5C35] text-white text-sm font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                Race Again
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
// 2. APEX DRIFT — Top-Down Street Drift Racer with Real Asphalt Texture,
//    Persistent Skid Marks, Tire Smoke & Multiplier Combos!
// ============================================================================
interface DriftRival {
  x: number; // 0..1 track relative
  y: number;
  speed: number;
  color: string;
}

interface SkidMark {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  alpha: number;
}

interface DriftSmoke {
  x: number;
  y: number;
  r: number;
  life: number;
  color: string;
}

const DRIFT_BEST_KEY = 'campusly_apex_drift_best';

export function ApexDriftGame({
  isActive,
  onReward,
  onNextCard,
  onGameActiveChange,
}: ChaosCardCommonProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const asphaltRef = useRef<HTMLImageElement | null>(null);
  const [phase, setPhase] = useState<'idle' | 'playing' | 'paused' | 'over'>('idle');
  const [score, setScore] = useState(0);
  const [mult, setMult] = useState(1);
  const [best, setBest] = useState(() => readBest(DRIFT_BEST_KEY));

  useNonPassiveTouchLock(containerRef, phase === 'playing' && isActive);

  useEffect(() => {
    const img = new Image();
    img.src = asphaltTexUrl;
    asphaltRef.current = img;
  }, []);

  const inputRef = useRef({ left: false, right: false });
  const stateRef = useRef({
    carX: 0.5,
    vx: 0,
    angle: 0,
    scroll: 0,
    curvePhase: 0,
    speed: 0.85,
    score: 0,
    driftTime: 0,
    mult: 1,
    spawnTimer: 0.9,
    rivals: [] as DriftRival[],
    skids: [] as SkidMark[],
    smoke: [] as DriftSmoke[],
    running: false,
    prevX: 0.5,
    lastSmokeTime: 0,
  });

  const startGame = useCallback(() => {
    const s = stateRef.current;
    s.carX = 0.5;
    s.prevX = 0.5;
    s.vx = 0;
    s.angle = 0;
    s.scroll = 0;
    s.curvePhase = 0;
    s.speed = 0.88;
    s.score = 0;
    s.driftTime = 0;
    s.mult = 1;
    s.spawnTimer = 0.8;
    s.rivals = [];
    s.skids = [];
    s.smoke = [];
    s.running = true;
    inputRef.current = { left: false, right: false };
    setScore(0);
    setMult(1);
    setPhase('playing');
    hapticTap('medium');
    playFlipSfx('drift');
  }, []);

  useEffect(() => {
    const activePlay = isActive && phase === 'playing';
    onGameActiveChange?.(activePlay);
    if (!isActive) {
      stateRef.current.running = false;
      inputRef.current = { left: false, right: false };
      setPhase((p) => (p === 'playing' ? 'paused' : p));
    }
    return () => {
      if (activePlay) onGameActiveChange?.(false);
    };
  }, [isActive, phase, onGameActiveChange]);

  const pauseGame = useCallback(() => {
    stateRef.current.running = false;
    inputRef.current = { left: false, right: false };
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
    inputRef.current = { left: false, right: false };
    setPhase('idle');
    onGameActiveChange?.(false);
  }, [onGameActiveChange]);

  useEffect(() => {
    if (phase !== 'playing' || !isActive) return undefined;
    const onDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') inputRef.current.left = true;
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') inputRef.current.right = true;
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') inputRef.current.left = false;
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') inputRef.current.right = false;
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, [phase, isActive]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    let rafId = 0;
    let last = performance.now();
    let hudTick = 0;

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

      const roadWidth = w * 0.72;
      const roadLeftAt = (yRatio: number) => {
        const sway = Math.sin(s.curvePhase + (1 - yRatio) * 2.1) * (w * 0.08);
        return (w - roadWidth) * 0.5 + sway;
      };

      if (s.running) {
        s.speed = Math.min(1.85, s.speed + dt * 0.025);
        s.scroll += dt * s.speed * 420;
        s.curvePhase += dt * s.speed * 0.9;

        const steerInput = (inputRef.current.right ? 1 : 0) - (inputRef.current.left ? 1 : 0);
        s.vx += steerInput * dt * 2.95;
        s.vx *= Math.pow(0.08, dt);
        s.prevX = s.carX;
        s.carX += s.vx * dt;
        s.angle += (steerInput * 0.52 + s.vx * 0.28 - s.angle) * Math.min(1, dt * 11);

        const drifting = Math.abs(s.angle) > 0.22;
        if (drifting) {
          s.driftTime += dt;
          s.mult = Math.min(5, 1 + Math.floor(s.driftTime * 1.1));
          s.score += dt * 95 * s.mult;
          if (now - s.lastSmokeTime > 55) {
            s.lastSmokeTime = now;
            const px = s.carX * w;
            const py = h * 0.74;
            s.smoke.push({
              x: px - 12 * dpr,
              y: py + 16 * dpr,
              r: 6 * dpr,
              life: 0.45,
              color: s.mult >= 4 ? 'rgba(255,92,53,0.55)' : 'rgba(241,245,249,0.5)',
            });
            s.smoke.push({
              x: px + 12 * dpr,
              y: py + 16 * dpr,
              r: 6 * dpr,
              life: 0.45,
              color: s.mult >= 4 ? 'rgba(250,204,21,0.55)' : 'rgba(241,245,249,0.5)',
            });
          }
          s.skids.push({
            x1: s.prevX * w - 11 * dpr,
            y1: h * 0.74,
            x2: s.carX * w - 11 * dpr,
            y2: h * 0.74 + dt * s.speed * 420 * dpr,
            alpha: 0.65,
          });
          s.skids.push({
            x1: s.prevX * w + 11 * dpr,
            y1: h * 0.74,
            x2: s.carX * w + 11 * dpr,
            y2: h * 0.74 + dt * s.speed * 420 * dpr,
            alpha: 0.65,
          });
        } else {
          s.driftTime = Math.max(0, s.driftTime - dt * 1.5);
          s.mult = 1 + Math.floor(s.driftTime * 1.1);
          s.score += dt * 32;
        }

        const rLeft = roadLeftAt(0.74);
        const rRight = rLeft + roadWidth;
        const px = s.carX * w;
        if (px < rLeft + 18 * dpr || px > rRight - 18 * dpr) {
          s.running = false;
          playFlipSfx('crash');
          hapticTap('success');
          const finalScore = Math.floor(s.score);
          setScore(finalScore);
          setPhase('over');
          setBest((prev) => {
            const next = Math.max(prev, finalScore);
            if (next > prev) saveBest(DRIFT_BEST_KEY, next);
            return next;
          });
          onReward(`Apex Drift ${finalScore}`, Math.min(90, 20 + Math.floor(finalScore / 60)));
        }

        s.spawnTimer -= dt;
        if (s.spawnTimer <= 0) {
          const colors = ['#38BDF8', '#A855F7', '#FACC15', '#10B981'];
          s.rivals.push({
            x: 0.16 + Math.random() * 0.68,
            y: -0.1,
            speed: 0.42 + Math.random() * 0.18,
            color: colors[Math.floor(Math.random() * colors.length)],
          });
          s.spawnTimer = Math.max(0.55, 1.35 - s.speed * 0.34);
        }

        for (const r of s.rivals) {
          r.y += dt * (s.speed * 0.72 - r.speed * 0.18);
          const rx = roadLeftAt(r.y) + r.x * roadWidth;
          const ry = r.y * h;
          if (Math.abs(rx - px) < 30 * dpr && Math.abs(ry - h * 0.74) < 52 * dpr) {
            s.running = false;
            playFlipSfx('crash');
            hapticTap('success');
            const finalScore = Math.floor(s.score);
            setScore(finalScore);
            setPhase('over');
            setBest((prev) => {
              const next = Math.max(prev, finalScore);
              if (next > prev) saveBest(DRIFT_BEST_KEY, next);
              return next;
            });
            onReward(`Apex Drift ${finalScore}`, Math.min(90, 20 + Math.floor(finalScore / 60)));
            break;
          }
        }
        s.rivals = s.rivals.filter((r) => r.y < 1.2);

        hudTick += dt;
        if (hudTick > 0.08) {
          hudTick = 0;
          setScore(Math.floor(s.score));
          setMult(s.mult);
        }
      }

      // Advance skid marks & smoke
      s.skids.forEach((sk) => {
        sk.y1 += dt * s.speed * 420 * dpr * (s.running ? 1 : 0);
        sk.y2 += dt * s.speed * 420 * dpr * (s.running ? 1 : 0);
        sk.alpha -= dt * 0.65;
      });
      s.skids = s.skids.filter((sk) => sk.alpha > 0.02 && sk.y1 < h + 40);

      s.smoke.forEach((sm) => {
        sm.y += dt * s.speed * 180 * dpr;
        sm.r += dt * 26 * dpr;
        sm.life -= dt;
      });
      s.smoke = s.smoke.filter((sm) => sm.life > 0);

      // 1. Dark turf shoulders
      ctx.fillStyle = '#0A120E';
      ctx.fillRect(0, 0, w, h);

      // 2. Winding asphalt track slices with real PBR texture
      const slices = 24;
      const sliceH = h / slices + 2;
      const roadImg = asphaltRef.current;
      const pat = roadImg && roadImg.complete && roadImg.naturalWidth > 0 ? ctx.createPattern(roadImg, 'repeat') : null;

      for (let i = 0; i < slices; i += 1) {
        const yRatio = i / slices;
        const y = i * (h / slices);
        const left = roadLeftAt(yRatio);
        const kerbStripe = Math.floor((y + s.scroll * dpr) / (28 * dpr)) % 2 === 0;

        // Red/white racing rumble curbs
        ctx.fillStyle = kerbStripe ? '#EF4444' : '#F8FAFC';
        ctx.fillRect(left - 11 * dpr, y, 11 * dpr, sliceH);
        ctx.fillRect(left + roadWidth, y, 11 * dpr, sliceH);

        // Asphalt surface
        if (pat) {
          ctx.save();
          ctx.translate(left, s.scroll * dpr);
          ctx.fillStyle = pat;
          ctx.fillRect(0, y - s.scroll * dpr, roadWidth, sliceH);
          ctx.restore();
        } else {
          ctx.fillStyle = '#1E2430';
          ctx.fillRect(left, y, roadWidth, sliceH);
        }

        // Center dashed apex line
        if (kerbStripe) {
          ctx.fillStyle = 'rgba(255,255,255,0.42)';
          ctx.fillRect(left + roadWidth * 0.5 - 2 * dpr, y, 4 * dpr, sliceH * 0.85);
        }
      }

      // 3. Burned rubber skid marks
      ctx.lineWidth = 4 * dpr;
      for (const sk of s.skids) {
        ctx.strokeStyle = `rgba(10,12,18,${sk.alpha})`;
        ctx.beginPath();
        ctx.moveTo(sk.x1, sk.y1);
        ctx.lineTo(sk.x2, sk.y2);
        ctx.stroke();
      }

      // 4. Tire smoke
      for (const sm of s.smoke) {
        ctx.fillStyle = sm.color;
        ctx.globalAlpha = Math.max(0, sm.life * 1.8);
        ctx.beginPath();
        ctx.arc(sm.x, sm.y, sm.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      const drawTopCar = (x: number, y: number, ang: number, body: string, glow?: string) => {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(ang);
        const cw = 34 * dpr;
        const ch = 60 * dpr;

        if (glow) {
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.ellipse(0, -ch * 0.72, cw * 0.85, ch * 0.65, 0, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = 'rgba(0,0,0,0.52)';
        ctx.beginPath();
        ctx.roundRect(-cw / 2 + 4 * dpr, -ch / 2 + 6 * dpr, cw, ch, 8 * dpr);
        ctx.fill();

        ctx.fillStyle = body;
        ctx.beginPath();
        ctx.roundRect(-cw / 2, -ch / 2, cw, ch, 8 * dpr);
        ctx.fill();

        ctx.fillStyle = '#0F172A';
        ctx.beginPath();
        ctx.roundRect(-cw * 0.36, -ch * 0.24, cw * 0.72, ch * 0.44, 5 * dpr);
        ctx.fill();

        // Racing stripe
        ctx.fillStyle = 'rgba(255,255,255,0.8)';
        ctx.fillRect(-2.5 * dpr, -ch / 2, 5 * dpr, ch * 0.26);

        // Headlights
        ctx.fillStyle = '#FEF08A';
        ctx.fillRect(-cw * 0.38, -ch / 2 + 2 * dpr, 7 * dpr, 4 * dpr);
        ctx.fillRect(cw * 0.38 - 7 * dpr, -ch / 2 + 2 * dpr, 7 * dpr, 4 * dpr);

        ctx.restore();
      };

      // Rivals
      for (const r of s.rivals) {
        drawTopCar(roadLeftAt(r.y) + r.x * roadWidth, r.y * h, 0, r.color);
      }

      // Player drift coupe with headlight cone
      drawTopCar(
        s.carX * w,
        h * 0.74,
        s.angle,
        '#FF5C35',
        'rgba(254,240,138,0.16)',
      );

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [onReward]);

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full flex flex-col items-center justify-center"
      onClick={(e) => e.stopPropagation()}
      style={{ touchAction: phase === 'playing' ? 'none' : 'pan-y' }}
    >
      <div className="relative w-full h-full rounded-[26px] overflow-hidden border border-white/15 bg-[#0A120E] shadow-2xl">
        <canvas ref={canvasRef} className="w-full h-full block" />

        <div className="absolute top-3.5 inset-x-4 flex items-start justify-between pointer-events-none">
          <div>
            <p className="font-mono text-3xl font-black text-white tabular-nums leading-none drop-shadow">
              {score}
            </p>
            {mult > 1 && (
              <p className="text-xs font-black text-amber-300 mt-0.5 inline-flex items-center gap-1">
                <Zap className="w-3.5 h-3.5 fill-current" />
                DRIFT ×{mult}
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
                aria-label="Pause Apex Drift"
                onClick={pauseGame}
                className="pointer-events-auto w-9 h-9 rounded-xl bg-black/55 border border-white/25 text-white flex items-center justify-center cursor-pointer active:scale-90"
              >
                <Pause className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Split-Screen Touch Hold Steering */}
        {phase === 'playing' && (
          <div className="absolute inset-x-0 bottom-0 h-44 flex pointer-events-auto">
            <button
              type="button"
              aria-label="Drift left"
              onPointerDown={() => {
                inputRef.current.left = true;
                hapticTap('light');
              }}
              onPointerUp={() => {
                inputRef.current.left = false;
              }}
              onPointerLeave={() => {
                inputRef.current.left = false;
              }}
              onPointerCancel={() => {
                inputRef.current.left = false;
              }}
              className="flex-1 flex items-end justify-start p-5 text-white/65 active:text-white cursor-pointer"
            >
              <span className="w-13 h-13 rounded-2xl bg-black/45 border border-white/25 flex items-center justify-center">
                <ChevronLeft className="w-7 h-7" />
              </span>
            </button>
            <button
              type="button"
              aria-label="Drift right"
              onPointerDown={() => {
                inputRef.current.right = true;
                hapticTap('light');
              }}
              onPointerUp={() => {
                inputRef.current.right = false;
              }}
              onPointerLeave={() => {
                inputRef.current.right = false;
              }}
              onPointerCancel={() => {
                inputRef.current.right = false;
              }}
              className="flex-1 flex items-end justify-end p-5 text-white/65 active:text-white cursor-pointer"
            >
              <span className="w-13 h-13 rounded-2xl bg-black/45 border border-white/25 flex items-center justify-center">
                <ChevronRight className="w-7 h-7" />
              </span>
            </button>
          </div>
        )}

        {phase === 'paused' && (
          <RacingPauseOverlay
            title="Apex Drift"
            onResume={resumeGame}
            onExit={exitGame}
            onNext={() => {
              exitGame();
              onNextCard();
            }}
          />
        )}

        {phase === 'idle' && (
          <div className="absolute inset-0 bg-black/48 backdrop-blur-[2px] flex flex-col items-center justify-center gap-4 p-6 text-center">
            <p className="text-xs font-bold text-amber-300 tracking-widest uppercase">
              Circuit Drift Racer
            </p>
            <h2 className="font-display text-4xl font-black text-white leading-none">
              Apex Drift
            </h2>
            <p className="text-xs text-white/80 max-w-[235px]">
              Hold left or right to kick the tail out, burn rubber through winding curbs, and dodge rivals for ×5 drift combos.
            </p>
            <button
              type="button"
              onClick={startGame}
              className="min-h-[52px] px-8 rounded-full bg-white text-[#0F172A] text-sm font-black inline-flex items-center gap-2 shadow-xl active:scale-95 transition-transform cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              Start Drifting
            </button>
          </div>
        )}

        {phase === 'over' && (
          <div className="absolute inset-0 bg-black/68 backdrop-blur-xs flex flex-col items-center justify-center gap-4 p-6 text-center">
            <Trophy className="w-10 h-10 text-amber-300" />
            <div>
              <p className="font-mono text-4xl font-black text-white tabular-nums">{score}</p>
              <p className="text-xs text-white/75 mt-1">Best drift {best}</p>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={startGame}
                className="min-h-[48px] px-6 rounded-full bg-[#FF5C35] text-white text-sm font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                Drift Again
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
