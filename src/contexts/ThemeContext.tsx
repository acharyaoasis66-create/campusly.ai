import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

export type ThemePreference = 'light' | 'dark' | 'system';

export interface ThemeWipeOrigin {
  clientX?: number;
  clientY?: number;
  currentTarget?: EventTarget | null;
}

interface ThemeContextValue {
  theme: ThemePreference;
  resolvedTheme: 'light' | 'dark';
  setTheme: (next: ThemePreference, origin?: ThemeWipeOrigin) => void;
  toggleTheme: (origin?: ThemeWipeOrigin) => 'light' | 'dark';
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

const STORAGE_KEY = 'campusly_theme_preference';

function resolveTheme(pref: ThemePreference): 'light' | 'dark' {
  if (pref === 'light' || pref === 'dark') return pref;
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

function applyThemeToDocument(resolved: 'light' | 'dark') {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.classList.toggle('dark', resolved === 'dark');
  root.style.colorScheme = resolved;
  const metaTheme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.content = resolved === 'dark' ? '#07090F' : '#F5F7FB';
  }
}

function extractWipePoint(origin?: ThemeWipeOrigin): { x: number; y: number } {
  if (typeof window === 'undefined') return { x: 0, y: 0 };
  if (
    origin &&
    typeof origin.clientX === 'number' &&
    typeof origin.clientY === 'number' &&
    (origin.clientX !== 0 || origin.clientY !== 0)
  ) {
    return { x: origin.clientX, y: origin.clientY };
  }
  const el = origin?.currentTarget as HTMLElement | null | undefined;
  if (el && typeof el.getBoundingClientRect === 'function') {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 || rect.height > 0) {
      return {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      };
    }
  }
  return {
    x: Math.round(window.innerWidth * 0.5),
    y: Math.round(window.innerHeight * 0.14),
  };
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemePreference>(() => {
    if (typeof window === 'undefined') return 'light';
    const saved = window.localStorage.getItem(STORAGE_KEY) as ThemePreference | null;
    return saved === 'dark' || saved === 'light' || saved === 'system' ? saved : 'light';
  });

  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>(() => resolveTheme(theme));
  const resolvedRef = useRef<'light' | 'dark'>(resolvedTheme);
  resolvedRef.current = resolvedTheme;

  useEffect(() => {
    const apply = (pref: ThemePreference) => {
      const next = resolveTheme(pref);
      setResolvedTheme(next);
      applyThemeToDocument(next);
    };

    apply(theme);

    if (theme === 'system' && window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const handler = () => apply('system');
      mq.addEventListener('change', handler);
      return () => mq.removeEventListener('change', handler);
    }
  }, [theme]);

  const setTheme = useCallback((next: ThemePreference, origin?: ThemeWipeOrigin) => {
    const nextResolved = resolveTheme(next);
    const isMobileOrTouch =
      typeof window !== 'undefined' &&
      (window.innerWidth < 1024 ||
        Boolean(window.matchMedia?.('(pointer: coarse)').matches) ||
        Boolean(window.matchMedia?.('(hover: none)').matches));
    const shouldWipe =
      Boolean(origin) &&
      !isMobileOrTouch &&
      nextResolved !== resolvedRef.current &&
      typeof document !== 'undefined' &&
      typeof window !== 'undefined' &&
      !document.hidden &&
      !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches &&
      typeof (document as Document & { startViewTransition?: unknown }).startViewTransition ===
        'function';

    const commit = () => {
      setThemeState(next);
      setResolvedTheme(nextResolved);
      applyThemeToDocument(nextResolved);
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // Ignore storage errors
      }
    };

    if (!shouldWipe) {
      if (typeof document !== 'undefined' && nextResolved !== resolvedRef.current) {
        const root = document.documentElement;
        root.classList.add('theme-switching');
        commit();
        window.setTimeout(() => {
          root.classList.remove('theme-switching');
        }, 200);
      } else {
        commit();
      }
      return;
    }

    const root = document.documentElement;
    const { x, y } = extractWipePoint(origin);
    const maxRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y),
    );

    root.style.setProperty('--theme-wipe-x', `${x}px`);
    root.style.setProperty('--theme-wipe-y', `${y}px`);
    root.style.setProperty('--theme-wipe-r', `${Math.ceil(maxRadius)}px`);
    root.classList.add('theme-wiping');

    const safetyTimer = window.setTimeout(() => {
      root.classList.remove('theme-wiping');
    }, 520);

    try {
      const docWithVt = document as Document & {
        startViewTransition: (cb: () => void) => {
          ready: Promise<void>;
          finished: Promise<void>;
        };
      };
      const transition = docWithVt.startViewTransition(() => {
        flushSync(() => {
          commit();
        });
      });

      void transition.finished.finally(() => {
        window.clearTimeout(safetyTimer);
        root.classList.remove('theme-wiping');
      });
    } catch {
      window.clearTimeout(safetyTimer);
      root.classList.remove('theme-wiping');
      commit();
    }
  }, []);

  const toggleTheme = useCallback(
    (origin?: ThemeWipeOrigin): 'light' | 'dark' => {
      const next: 'light' | 'dark' = resolvedRef.current === 'dark' ? 'light' : 'dark';
      setTheme(next, origin);
      return next;
    },
    [setTheme],
  );

  return (
    <ThemeContext.Provider value={{ theme, resolvedTheme, setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
