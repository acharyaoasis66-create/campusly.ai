import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Flame } from 'lucide-react';
import { playFlipSfx } from '../../../lib/flipAudio';
import { getOptimalGameDpr, observeCanvasSize } from '../../../lib/flipCanvasCache';
import { hapticTap } from '../../../lib/haptics';
import { FlipGameShell, type ShellPhase } from '../FlipGameShell';
import { getFlipGameBest, saveFlipGameBest, type FlipGameDef } from '../flipGameCatalog';
import type { ChaosCardCommonProps } from '../FlipChaosCards';

interface EngineProps extends ChaosCardCommonProps {
  game: FlipGameDef;
}

export function FlipRacingExtraGames(props: EngineProps) {
  switch (props.game.variant) {
    case 'drag_shift':
      return <DragShiftGame {...props} />;
    case 'pit_stop':
      return <PitStopGame {...props} />;
    case 'wheelie_king':
      return <WheelieBalanceGame {...props} />;
    default:
      return <CorridorRacersCanvas {...props} />;
  }
}

// 1. DRAG STRIP SHIFT (5-GEAR REDLINE TIMING)
function DragShiftGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [gear, setGear] = useState(1);
  const [rpm, setRpm] = useState(20);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [feedback, setFeedback] = useState('Shift inside green zone (74%–90%)!');
  const rpmRef = useRef(20);

  const start = () => {
    setGear(1);
    setRpm(20);
    rpmRef.current = 20;
    setScore(0);
    setFeedback('Revving Gear 1 — wait for green!');
    setPhase('playing');
    playFlipSfx('nitro');
  };

  useEffect(() => {
    if (phase !== 'playing' || !isActive) return undefined;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      rpmRef.current += dt * (42 + gear * 15);
      if (rpmRef.current >= 100) {
        rpmRef.current = 28;
        setFeedback('Over-rev! Missed optimal torque');
        playFlipSfx('fail');
      }
      setRpm(rpmRef.current);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [phase, isActive, gear]);

  const shift = () => {
    const r = rpmRef.current;
    const pts = r >= 74 && r <= 90 ? 80 : r >= 60 && r <= 95 ? 40 : 10;
    const ns = score + pts;
    setScore(ns);
    setFeedback(pts === 80 ? 'PERFECT SHIFT! +80' : pts === 40 ? 'Good shift +40' : 'Early shift +10');
    playFlipSfx(pts === 80 ? 'nitro' : 'pop');
    hapticTap(pts === 80 ? 'medium' : 'light');

    if (gear >= 5) {
      setBest(saveFlipGameBest(game.id, ns));
      setPhase('over');
      onReward(`Drag Strip ${ns}!`, Math.min(70, 15 + Math.floor(ns / 6)));
    } else {
      setGear((g) => g + 1);
      rpmRef.current = 24;
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={`Gear ${gear}/5`}
      isActive={isActive}
      onStart={start}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div className="flex-1 flex flex-col items-center justify-between p-5 text-center">
        <div>
          <p className="font-mono text-5xl font-black text-white">G{gear}</p>
          <p className="text-xs font-bold text-amber-300 mt-1">{feedback}</p>
        </div>

        <div className="w-full max-w-[300px] space-y-2">
          <div className="relative h-8 rounded-full bg-white/10 border border-white/20 overflow-hidden">
            <div className="absolute inset-y-0 left-[74%] w-[16%] bg-emerald-400/55 border-x border-emerald-300" />
            <div
              className="h-full bg-gradient-to-r from-sky-400 via-amber-400 to-rose-500 transition-none"
              style={{ width: `${rpm}%` }}
            />
          </div>
          <p className="font-mono text-xs text-white/60 tabular-nums">{Math.round(rpm * 85)} RPM</p>
        </div>

        <button
          type="button"
          onClick={shift}
          className="min-h-[54px] px-10 rounded-full bg-[#FF5C35] text-white text-sm font-black inline-flex items-center gap-2 shadow-xl cursor-pointer active:scale-90"
        >
          <Flame className="w-4 h-4 fill-current" />
          SHIFT GEAR
        </button>
      </div>
    </FlipGameShell>
  );
}

// 2. F1 PIT CREW
function PitStopGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [tires, setTires] = useState([false, false, false, false]);
  const [elapsed, setElapsed] = useState(0);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const startRef = useRef(0);

  const start = () => {
    setTires([false, false, false, false]);
    setElapsed(0);
    setScore(0);
    startRef.current = performance.now();
    setPhase('playing');
  };

  useEffect(() => {
    if (phase !== 'playing' || !isActive) return undefined;
    let raf = 0;
    const tick = () => {
      setElapsed(performance.now() - startRef.current);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [phase, isActive]);

  const swapTire = (i: number) => {
    if (tires[i]) return;
    const next = [...tires];
    next[i] = true;
    setTires(next);
    playFlipSfx('stack', next.filter(Boolean).length * 2);
    hapticTap('medium');
    if (next.every(Boolean)) {
      const ms = performance.now() - startRef.current;
      const pts = Math.max(50, Math.round(500 - ms * 0.1));
      setScore(pts);
      setBest(saveFlipGameBest(game.id, pts));
      setPhase('over');
      playFlipSfx('win');
      onReward(`Pit Stop ${(ms / 1000).toFixed(2)}s!`, 55);
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={`Clock: ${(elapsed / 1000).toFixed(2)}s`}
      isActive={isActive}
      onStart={start}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
      overSubtitle={`Pit Time: ${(elapsed / 1000).toFixed(2)}s · Best: ${best}`}
    >
      <div className="flex-1 flex flex-col items-center justify-center p-5 gap-4">
        <p className="font-mono text-3xl font-black text-amber-300 tabular-nums">
          {(elapsed / 1000).toFixed(2)}s
        </p>
        <div className="grid grid-cols-2 gap-4 w-full max-w-[260px]">
          {['FL Wheel', 'FR Wheel', 'RL Wheel', 'RR Wheel'].map((lbl, i) => (
            <button
              key={lbl}
              type="button"
              onClick={() => swapTire(i)}
              className={`min-h-[76px] rounded-2xl border font-black text-xs cursor-pointer active:scale-90 transition-all ${
                tires[i]
                  ? 'bg-emerald-500 border-emerald-300 text-[#052E16]'
                  : 'bg-white/15 border-white/25 text-white'
              }`}
            >
              {tires[i] ? '✓ LOCKED' : `🔧 ${lbl}`}
            </button>
          ))}
        </div>
      </div>
    </FlipGameShell>
  );
}

// 3. MOTO WHEELIE BALANCE
function WheelieBalanceGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [dist, setDist] = useState(0);
  const [angle, setAngle] = useState(25);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const gasRef = useRef(false);
  const stateRef = useRef({ angle: 28, angVel: 0, dist: 0 });

  const start = () => {
    stateRef.current = { angle: 28, angVel: 0, dist: 0 };
    gasRef.current = false;
    setAngle(28);
    setDist(0);
    setPhase('playing');
  };

  useEffect(() => {
    if (phase !== 'playing' || !isActive) return undefined;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const s = stateRef.current;
      s.angVel += (gasRef.current ? 155 : -130) * dt;
      s.angVel *= Math.pow(0.25, dt);
      s.angle += s.angVel * dt;
      s.dist += dt * 42;
      setAngle(s.angle);
      setDist(Math.floor(s.dist));
      if (s.angle <= 2 || s.angle >= 88) {
        const finalD = Math.floor(s.dist);
        setBest(saveFlipGameBest(game.id, finalD));
        playFlipSfx('crash');
        setPhase('over');
        if (finalD > 40) onReward(`Wheelie ${finalD}m`, Math.min(60, 10 + Math.floor(finalD / 10)));
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [phase, isActive, game.id, onReward]);

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={dist}
      best={best}
      statusText={`Hold GAS to lift, release to drop (Angle ${Math.round(angle)}°)`}
      isActive={isActive}
      onStart={start}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div className="flex-1 flex flex-col items-center justify-between p-5">
        <div className="w-full max-w-[280px] h-2 rounded-full bg-white/15 overflow-hidden">
          <div className="h-full bg-amber-400" style={{ width: `${Math.min(100, Math.max(0, angle))}%` }} />
        </div>
        <div
          className="text-7xl select-none transition-none"
          style={{ transform: `rotate(${-angle}deg)` }}
        >
          🏍️
        </div>
        <button
          type="button"
          onPointerDown={() => { gasRef.current = true; }}
          onPointerUp={() => { gasRef.current = false; }}
          onPointerLeave={() => { gasRef.current = false; }}
          className="w-full max-w-[260px] min-h-[58px] rounded-full bg-[#FF5C35] text-white text-sm font-black shadow-xl cursor-pointer active:scale-95"
        >
          HOLD THROTTLE
        </button>
      </div>
    </FlipGameShell>
  );
}

// 4-10. CORRIDOR RACERS CANVAS (Ski Slalom, Kayak, Grand Prix, Dune, Drone, Ice Drifter, Bullet Track)
const CORRIDOR_THEMES: Record<string, { bg: string; track: string; obs: string; player: string; icy?: boolean; rail?: boolean }> = {
  turbo_slalom: { bg: '#0F172A', track: '#E2E8F0', obs: '#EF4444', player: '#0284C7' },
  rapids_kayak: { bg: '#064E3B', track: '#0284C7', obs: '#57534E', player: '#FACC15' },
  circuit_time: { bg: '#18181B', track: '#27272A', obs: '#F97316', player: '#EF4444' },
  dune_jump: { bg: '#451A03', track: '#D97706', obs: '#78350F', player: '#38BDF8' },
  drone_canyon: { bg: '#1E1B4B', track: '#312E81', obs: '#EC4899', player: '#22D3EE' },
  ice_drifter: { bg: '#0C4A6E', track: '#BAE6FD', obs: '#1E293B', player: '#FF5C35', icy: true },
  bullet_track: { bg: '#090D16', track: '#1E293B', obs: '#F43F5E', player: '#22C55E', rail: true },
};

function CorridorRacersCanvas({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const theme = CORRIDOR_THEMES[game.variant] || CORRIDOR_THEMES.circuit_time;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const inputRef = useRef({ left: false, right: false });
  const stateRef = useRef({
    px: 0.5,
    vx: 0,
    speed: 0.72,
    score: 0,
    scroll: 0,
    spawn: 0.5,
    obs: [] as Array<{ x: number; y: number; w: number }>,
  });

  const start = useCallback(() => {
    stateRef.current = { px: 0.5, vx: 0, speed: 0.75, score: 0, scroll: 0, spawn: 0.5, obs: [] };
    inputRef.current = { left: false, right: false };
    setScore(0);
    setPhase('playing');
    playFlipSfx('pop');
  }, []);

  useEffect(() => {
    if (phase !== 'playing' || !isActive) return undefined;
    const onD = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a') inputRef.current.left = true;
      if (e.key === 'ArrowRight' || e.key === 'd') inputRef.current.right = true;
    };
    const onU = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a') inputRef.current.left = false;
      if (e.key === 'ArrowRight' || e.key === 'd') inputRef.current.right = false;
    };
    window.addEventListener('keydown', onD);
    window.addEventListener('keyup', onU);
    return () => {
      window.removeEventListener('keydown', onD);
      window.removeEventListener('keyup', onU);
    };
  }, [phase, isActive]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return undefined;
    const watcher = observeCanvasSize(canvas);
    let raf = 0;
    let last = performance.now();

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const dpr = getOptimalGameDpr();
      const { width, height } = watcher.getSize();
      const w = Math.max(240, Math.floor(width * dpr));
      const h = Math.max(260, Math.floor(height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }

      const s = stateRef.current;
      if (phase === 'playing' && isActive) {
        s.speed = Math.min(1.85, s.speed + dt * 0.03);
        s.scroll = (s.scroll + dt * s.speed * 400) % 60;
        s.score += dt * 45 * s.speed;
        const steer = (inputRef.current.right ? 1 : 0) - (inputRef.current.left ? 1 : 0);
        const accel = theme.icy ? 1.8 : 2.9;
        const drag = theme.icy ? 0.25 : 0.04;
        s.vx += steer * accel * dt;
        s.vx *= Math.pow(drag, dt);
        s.px = Math.max(0.14, Math.min(0.86, s.px + s.vx * dt));

        s.spawn -= dt;
        if (s.spawn <= 0) {
          s.obs.push({
            x: 0.16 + Math.random() * 0.68,
            y: -0.08,
            w: 0.14 + Math.random() * 0.08,
          });
          s.spawn = Math.max(0.32, 0.85 - s.speed * 0.26);
        }
        s.obs.forEach((o) => { o.y += dt * s.speed * 0.72; });
        s.obs = s.obs.filter((o) => o.y < 1.12);

        for (const o of s.obs) {
          if (Math.abs(o.y - 0.82) < 0.055 && Math.abs(o.x - s.px) < o.w * 0.5 + 0.035) {
            const finalS = Math.floor(s.score);
            setScore(finalS);
            setBest(saveFlipGameBest(game.id, finalS));
            playFlipSfx('crash');
            setPhase('over');
            if (finalS > 50) onReward(`${game.title} ${finalS}`, Math.min(70, 10 + Math.floor(finalS / 40)));
            break;
          }
        }
        setScore(Math.floor(s.score));
      }

      ctx.fillStyle = theme.bg;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = theme.track;
      ctx.fillRect(w * 0.1, 0, w * 0.8, h);

      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      for (let y = -60 + s.scroll; y < h; y += 60) {
        ctx.fillRect(w * 0.5 - 2 * dpr, y, 4 * dpr, 28 * dpr);
      }

      for (const o of s.obs) {
        ctx.fillStyle = theme.obs;
        ctx.beginPath();
        ctx.roundRect((o.x - o.w * 0.5) * w, o.y * h - 14 * dpr, o.w * w, 28 * dpr, 6 * dpr);
        ctx.fill();
      }

      // Craft / Racer
      ctx.save();
      ctx.translate(s.px * w, h * 0.82);
      ctx.rotate(s.vx * 0.45);
      ctx.fillStyle = theme.player;
      ctx.beginPath();
      ctx.roundRect(-15 * dpr, -22 * dpr, 30 * dpr, 44 * dpr, 8 * dpr);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(-9 * dpr, -12 * dpr, 18 * dpr, 10 * dpr);
      ctx.restore();

      if (phase === 'playing' && isActive) raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => {
      watcher.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [phase, isActive, game.id, game.title, onReward, theme]);

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText="Steer clear of hazards"
      isActive={isActive}
      onStart={start}
      onPause={() => setPhase('paused')}
      onResume={() => setPhase('playing')}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div className="relative flex-1 min-h-0">
        <canvas ref={canvasRef} className="w-full h-full block" />
        {phase === 'playing' && (
          <div className="absolute bottom-3 inset-x-4 flex justify-between pointer-events-auto">
            <button
              type="button"
              onPointerDown={() => { inputRef.current.left = true; }}
              onPointerUp={() => { inputRef.current.left = false; }}
              onPointerLeave={() => { inputRef.current.left = false; }}
              className="w-16 h-14 rounded-2xl bg-black/55 border border-white/25 text-white flex items-center justify-center cursor-pointer active:scale-90"
            >
              <ChevronLeft className="w-7 h-7" />
            </button>
            <button
              type="button"
              onPointerDown={() => { inputRef.current.right = true; }}
              onPointerUp={() => { inputRef.current.right = false; }}
              onPointerLeave={() => { inputRef.current.right = false; }}
              className="w-16 h-14 rounded-2xl bg-black/55 border border-white/25 text-white flex items-center justify-center cursor-pointer active:scale-90"
            >
              <ChevronRight className="w-7 h-7" />
            </button>
          </div>
        )}
      </div>
    </FlipGameShell>
  );
}
