import { useEffect, useState } from 'react';
import { Sparkles, Target } from 'lucide-react';
import { playArenaPop } from '../../lib/arenaAudio';
import { hapticTap } from '../../lib/haptics';

interface OrbTarget {
  id: number;
  x: number;
  y: number;
  size: number;
  hue: string;
}

const ORB_COLORS = ['#FF5C35', '#1A63F5', '#10B981', '#F59E0B', '#8B5CF6'];

function makeOrb(id: number): OrbTarget {
  return {
    id,
    x: 12 + Math.floor(Math.random() * 76),
    y: 16 + Math.floor(Math.random() * 68),
    size: 44 + Math.floor(Math.random() * 12),
    hue: ORB_COLORS[id % ORB_COLORS.length],
  };
}

export function WaitingMiniArcade() {
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);
  const [orb, setOrb] = useState<OrbTarget>(() => makeOrb(1));

  useEffect(() => {
    const id = window.setInterval(() => {
      setOrb((prev) => makeOrb(prev.id + 1));
    }, 1550);
    return () => window.clearInterval(id);
  }, []);

  const handleHit = () => {
    hapticTap('light');
    playArenaPop('agree');
    setScore((prev) => {
      const next = prev + 1;
      setBest((b) => Math.max(b, next));
      return next;
    });
    setOrb((prev) => makeOrb(prev.id + 1));
  };

  return (
    <div className="rounded-2xl border border-indigo-500/20 bg-[#F5F7FC] dark:bg-[#0C111E] p-3 sm:p-4 space-y-2.5 text-left">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-bold text-[#0F172A] dark:text-white inline-flex items-center gap-1.5">
          <Target className="w-3.5 h-3.5 text-[#FF5C35]" />
          Warm-Up Target Practice While You Wait
        </span>
        <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400 tabular-nums inline-flex items-center gap-1">
          <Sparkles className="w-3 h-3" />
          Hits {score} · Best {best}
        </span>
      </div>

      <div className="relative h-36 sm:h-40 w-full rounded-xl bg-white dark:bg-[#131A2C] border border-slate-900/[0.06] dark:border-white/[0.07] overflow-hidden select-none">
        <button
          key={orb.id}
          type="button"
          onPointerDown={(e) => {
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            e.preventDefault();
            handleHit();
          }}
          onClick={(e) => {
            if (e.detail !== 0) return;
            handleHit();
          }}
          aria-label="Tap warm-up target"
          style={{
            left: `${orb.x}%`,
            top: `${orb.y}%`,
            width: `${orb.size}px`,
            height: `${orb.size}px`,
            backgroundColor: orb.hue,
          }}
          className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full shadow-lg flex items-center justify-center text-white font-bold text-xs active:scale-75 transition-transform cursor-pointer animate-arena-tile-pop"
        >
          +1
        </button>
        <p className="pointer-events-none absolute bottom-2 left-3 text-[10.5px] text-slate-400">
          Tap orbs to keep your reflex warm — auto-switches when your opponent joins!
        </p>
      </div>
    </div>
  );
}
