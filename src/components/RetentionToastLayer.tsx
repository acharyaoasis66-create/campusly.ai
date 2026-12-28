import { useEffect, useRef, useState } from 'react';
import { Flame, Gift, Sparkles, Trophy, Zap } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { subscribeRetentionToasts, type RetentionToastEvent } from '../lib/retentionLoop';

export function RetentionToastLayer() {
  const [items, setItems] = useState<RetentionToastEvent[]>([]);
  const timersRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    const timers = timersRef.current;
    const unsub = subscribeRetentionToasts((evt) => {
      setItems((prev) => [...prev.slice(-2), evt]);
      const id = window.setTimeout(() => {
        timers.delete(id);
        setItems((prev) => prev.filter((item) => item.id !== evt.id));
      }, 1650);
      timers.add(id);
    });
    return () => {
      unsub();
      for (const id of timers) {
        window.clearTimeout(id);
      }
      timers.clear();
    };
  }, []);

  if (items.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed top-[calc(env(safe-area-inset-top,0px)+4.1rem)] lg:top-5 right-3 sm:right-5 z-[60] flex flex-col items-end gap-1.5 pointer-events-none max-w-[calc(100vw-1.5rem)]"
    >
      <AnimatePresence mode="popLayout">
        {items.map((item) => {
          const isCrate = item.tone === 'crate';
          const isCombo = item.tone === 'combo';
          const isMilestone = item.tone === 'milestone';
          const isStreak = item.tone === 'streak';

          const toneCls = isCrate
            ? 'bg-gradient-to-r from-[#FF5C35] to-amber-500 text-white shadow-[#FF5C35]/30'
            : isMilestone
              ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-indigo-500/30'
              : isCombo
                ? 'bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] shadow-slate-900/20'
                : isStreak
                  ? 'bg-amber-500 text-white shadow-amber-500/30'
                  : 'bg-white/95 dark:bg-[#141A29]/95 text-[#0F172A] dark:text-white border border-slate-900/10 dark:border-white/15 shadow-lg';

          const Icon = isCrate
            ? Gift
            : isMilestone
              ? Trophy
              : isCombo
                ? Flame
                : isStreak
                  ? Sparkles
                  : Zap;

          return (
            <motion.div
              key={item.id}
              layout
              initial={{ opacity: 0, y: -10, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -12, scale: 0.94 }}
              transition={{ type: 'spring', stiffness: 520, damping: 30, mass: 0.65 }}
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-2xl shadow-md backdrop-blur-md text-xs font-bold ${toneCls}`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate max-w-[180px]">{item.label}</span>
              {item.xp > 0 && (
                <span className="font-mono tabular-nums text-[11px] opacity-90 whitespace-nowrap">
                  +{item.xp} XP
                </span>
              )}
              {item.sublabel && (
                <span className="hidden sm:inline text-[11px] font-medium opacity-80 truncate max-w-[160px]">
                  · {item.sublabel}
                </span>
              )}
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
