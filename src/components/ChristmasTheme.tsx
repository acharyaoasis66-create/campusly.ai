import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Snowflake } from 'lucide-react';

const CHRISTMAS_STORAGE_KEY = 'campusly_christmas_theme';

interface ChristmasThemeContextValue {
  isChristmas: boolean;
  setChristmas: (enabled: boolean) => void;
  toggleChristmas: () => boolean;
}

const ChristmasThemeContext = createContext<ChristmasThemeContextValue | undefined>(undefined);

function applyChristmasClass(enabled: boolean) {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('holiday-christmas', enabled);
}

export function ChristmasThemeProvider({ children }: { children: React.ReactNode }) {
  const [isChristmas, setIsChristmasState] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      const saved = window.localStorage.getItem(CHRISTMAS_STORAGE_KEY);
      if (saved === 'false') return false;
      if (saved === 'true') return true;
    } catch {
      // Ignore storage access errors
    }
    return true;
  });

  useEffect(() => {
    applyChristmasClass(isChristmas);
  }, [isChristmas]);

  const setChristmas = useCallback((enabled: boolean) => {
    setIsChristmasState(enabled);
    applyChristmasClass(enabled);
    try {
      window.localStorage.setItem(CHRISTMAS_STORAGE_KEY, String(enabled));
    } catch {
      // Ignore storage errors
    }
  }, []);

  const toggleChristmas = useCallback((): boolean => {
    let next = false;
    setIsChristmasState((prev) => {
      next = !prev;
      applyChristmasClass(next);
      try {
        window.localStorage.setItem(CHRISTMAS_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
    return next;
  }, []);

  const value = useMemo(
    () => ({ isChristmas, setChristmas, toggleChristmas }),
    [isChristmas, setChristmas, toggleChristmas],
  );

  return (
    <ChristmasThemeContext.Provider value={value}>{children}</ChristmasThemeContext.Provider>
  );
}

export function useChristmasTheme() {
  const ctx = useContext(ChristmasThemeContext);
  if (!ctx) {
    throw new Error('useChristmasTheme must be used inside ChristmasThemeProvider');
  }
  return ctx;
}

interface SnowflakeSpec {
  id: number;
  left: string;
  size: number;
  duration: string;
  delay: string;
  drift: string;
  opacity: number;
  desktopOnly?: boolean;
}

// Deterministic specs so React never re-randomizes across renders
const SNOWFLAKES: SnowflakeSpec[] = [
  { id: 0, left: '3%', size: 4, duration: '11.5s', delay: '-1.2s', drift: '18px', opacity: 0.72 },
  { id: 1, left: '8%', size: 3, duration: '14.2s', delay: '-6.4s', drift: '-14px', opacity: 0.56, desktopOnly: true },
  { id: 2, left: '14%', size: 5, duration: '12.8s', delay: '-3.1s', drift: '22px', opacity: 0.66 },
  { id: 3, left: '20%', size: 3.5, duration: '15.4s', delay: '-9.0s', drift: '-18px', opacity: 0.54, desktopOnly: true },
  { id: 4, left: '26%', size: 4.5, duration: '10.6s', delay: '-4.5s', drift: '15px', opacity: 0.76 },
  { id: 5, left: '33%', size: 3, duration: '13.9s', delay: '-7.8s', drift: '-20px', opacity: 0.48 },
  { id: 6, left: '39%', size: 5.5, duration: '16.1s', delay: '-2.3s', drift: '16px', opacity: 0.62, desktopOnly: true },
  { id: 7, left: '45%', size: 4, duration: '11.9s', delay: '-10.1s', drift: '-16px', opacity: 0.68 },
  { id: 8, left: '51%', size: 3, duration: '14.7s', delay: '-5.2s', drift: '19px', opacity: 0.52, desktopOnly: true },
  { id: 9, left: '57%', size: 5, duration: '12.4s', delay: '-0.8s', drift: '-12px', opacity: 0.74 },
  { id: 10, left: '63%', size: 3.5, duration: '15.8s', delay: '-8.3s', drift: '14px', opacity: 0.5, desktopOnly: true },
  { id: 11, left: '69%', size: 4.5, duration: '10.9s', delay: '-3.9s', drift: '-22px', opacity: 0.68 },
  { id: 12, left: '75%', size: 3, duration: '13.5s', delay: '-11.4s', drift: '17px', opacity: 0.56 },
  { id: 13, left: '81%', size: 5, duration: '12.1s', delay: '-6.0s', drift: '-15px', opacity: 0.7, desktopOnly: true },
  { id: 14, left: '87%', size: 4, duration: '14.9s', delay: '-2.7s', drift: '20px', opacity: 0.64 },
  { id: 15, left: '93%', size: 3.5, duration: '11.2s', delay: '-7.1s', drift: '-14px', opacity: 0.58 },
  { id: 16, left: '11%', size: 2.5, duration: '17.0s', delay: '-13.0s', drift: '10px', opacity: 0.44, desktopOnly: true },
  { id: 17, left: '48%', size: 2.5, duration: '16.5s', delay: '-4.2s', drift: '-12px', opacity: 0.42, desktopOnly: true },
  { id: 18, left: '72%', size: 3, duration: '15.1s', delay: '-9.6s', drift: '12px', opacity: 0.46, desktopOnly: true },
  { id: 19, left: '96%', size: 4, duration: '13.1s', delay: '-5.6s', drift: '-18px', opacity: 0.6, desktopOnly: true },
];

export function ChristmasSnowfall({ subtle = false }: { subtle?: boolean }) {
  const { isChristmas } = useChristmasTheme();
  if (!isChristmas) return null;

  return (
    <div
      aria-hidden="true"
      className={`christmas-snow-layer pointer-events-none fixed inset-0 z-[5] overflow-hidden select-none ${
        subtle ? 'opacity-50' : 'opacity-90'
      }`}
    >
      {SNOWFLAKES.map((flake) => (
        <span
          key={flake.id}
          className={`christmas-snowflake ${flake.desktopOnly ? 'hidden sm:block' : ''}`}
          style={
            {
              left: flake.left,
              width: `${flake.size}px`,
              height: `${flake.size}px`,
              opacity: flake.opacity,
              animationDuration: flake.duration,
              animationDelay: flake.delay,
              '--snow-drift': flake.drift,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}

const FAIRY_BULB_COLORS = [
  '#E11D48', // festive crimson
  '#F59E0B', // warm champagne gold
  '#10B981', // pine emerald
  '#38BDF8', // winter ice
];

export function ChristmasFairyLights({ className = '' }: { className?: string }) {
  const { isChristmas } = useChristmasTheme();
  if (!isChristmas) return null;

  const bulbs = Array.from({ length: 24 }, (_, idx) => idx);

  return (
    <div
      aria-hidden="true"
      className={`christmas-lights-bar pointer-events-none fixed top-0 inset-x-0 z-40 h-[12px] overflow-hidden flex items-start justify-between px-1 ${className}`}
    >
      <div className="christmas-lights-wire" />
      {bulbs.map((idx) => {
        const color = FAIRY_BULB_COLORS[idx % FAIRY_BULB_COLORS.length];
        const desktopOnly = idx >= 12;
        return (
          <span
            key={idx}
            className={`christmas-bulb ${desktopOnly ? 'hidden sm:inline-flex' : 'inline-flex'}`}
            style={
              {
                backgroundColor: color,
                boxShadow: `0 0 8px 1px ${color}aa`,
                animationDelay: `${(idx % 4) * 0.75}s`,
              } as React.CSSProperties
            }
          />
        );
      })}
    </div>
  );
}

export function ChristmasToggleButton({
  variant = 'icon',
  className = '',
}: {
  variant?: 'icon' | 'compact' | 'full';
  className?: string;
}) {
  const { isChristmas, toggleChristmas } = useChristmasTheme();

  if (variant === 'full') {
    return (
      <button
        type="button"
        onClick={() => toggleChristmas()}
        aria-pressed={isChristmas}
        className={`w-full min-h-[46px] px-4 py-2.5 rounded-2xl border text-xs font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap ${
          isChristmas
            ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-800 dark:text-emerald-200'
            : 'border-slate-900/10 dark:border-white/15 bg-white/80 dark:bg-white/[0.06] text-slate-700 dark:text-slate-200'
        } ${className}`}
      >
        <Snowflake className={`w-4 h-4 shrink-0 ${isChristmas ? 'text-rose-500 dark:text-rose-400' : ''}`} />
        <span>{isChristmas ? 'Holiday Theme: On' : 'Holiday Theme: Off'}</span>
      </button>
    );
  }

  if (variant === 'compact') {
    return (
      <button
        type="button"
        onClick={() => toggleChristmas()}
        aria-pressed={isChristmas}
        aria-label={isChristmas ? 'Turn off Christmas theme' : 'Turn on Christmas theme'}
        className={`min-h-[44px] sm:min-h-[40px] px-2.5 rounded-full border text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 active:scale-95 ${
          isChristmas
            ? 'bg-emerald-900/80 border-emerald-400/45 text-emerald-100'
            : 'bg-[#090D1D]/85 border-white/15 text-white/80 hover:bg-white/15'
        } ${className}`}
      >
        <Snowflake className={`w-3.5 h-3.5 shrink-0 ${isChristmas ? 'text-amber-300' : ''}`} />
        <span className="hidden md:inline">{isChristmas ? 'Holiday' : 'Holiday Off'}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => toggleChristmas()}
      aria-pressed={isChristmas}
      aria-label={isChristmas ? 'Turn off Christmas theme' : 'Turn on Christmas theme'}
      title={isChristmas ? 'Christmas theme on (click to turn off)' : 'Turn on Christmas theme'}
      className={`min-w-[36px] min-h-[36px] lg:w-8 lg:h-8 lg:min-w-[32px] lg:min-h-[32px] rounded-xl flex items-center justify-center border hover:scale-105 active:scale-95 transition-all cursor-pointer shadow-xs shrink-0 ${
        isChristmas
          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
          : 'bg-white/55 dark:bg-white/[0.08] border-white/60 dark:border-white/[0.12] text-slate-500 hover:text-[#0F172A] dark:hover:text-white'
      } ${className}`}
    >
      <Snowflake className={`w-4 h-4 ${isChristmas ? 'text-rose-600 dark:text-amber-300' : ''}`} />
    </button>
  );
}
