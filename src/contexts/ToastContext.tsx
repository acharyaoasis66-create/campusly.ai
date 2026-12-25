import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

export type ToastTone = 'default' | 'success' | 'error' | 'info';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  id?: string;
  title: string;
  description?: string;
  tone?: ToastTone;
  duration?: number;
  action?: ToastAction;
}

export interface ToastItem extends Required<Pick<ToastOptions, 'id' | 'title' | 'tone' | 'duration'>> {
  description?: string;
  action?: ToastAction;
  createdAt: number;
}

interface ToastContextValue {
  toasts: ToastItem[];
  showToast: (input: string | ToastOptions) => string;
  dismissToast: (id: string) => void;
  pauseToast: (id: string) => void;
  resumeToast: (id: string) => void;
  clearToasts: () => void;
}

const ToastContext = createContext<ToastContextValue | undefined>(undefined);

let toastSeq = 0;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());
  const remainingRef = useRef<Map<string, { remaining: number; startedAt: number }>>(new Map());

  const clearTimer = useCallback((id: string) => {
    const t = timersRef.current.get(id);
    if (t !== undefined) {
      window.clearTimeout(t);
      timersRef.current.delete(id);
    }
  }, []);

  const dismissToast = useCallback(
    (id: string) => {
      clearTimer(id);
      remainingRef.current.delete(id);
      setToasts((prev) => prev.filter((item) => item.id !== id));
    },
    [clearTimer],
  );

  const scheduleDismiss = useCallback(
    (id: string, duration: number) => {
      clearTimer(id);
      if (duration <= 0) return;
      remainingRef.current.set(id, { remaining: duration, startedAt: Date.now() });
      const handle = window.setTimeout(() => {
        dismissToast(id);
      }, duration);
      timersRef.current.set(id, handle);
    },
    [clearTimer, dismissToast],
  );

  const pauseToast = useCallback(
    (id: string) => {
      const meta = remainingRef.current.get(id);
      if (!meta) return;
      clearTimer(id);
      const elapsed = Date.now() - meta.startedAt;
      remainingRef.current.set(id, {
        remaining: Math.max(800, meta.remaining - elapsed),
        startedAt: Date.now(),
      });
    },
    [clearTimer],
  );

  const resumeToast = useCallback(
    (id: string) => {
      const meta = remainingRef.current.get(id);
      if (!meta) return;
      scheduleDismiss(id, meta.remaining);
    },
    [scheduleDismiss],
  );

  const showToast = useCallback(
    (input: string | ToastOptions): string => {
      const opts: ToastOptions = typeof input === 'string' ? { title: input } : input;
      const id = opts.id || `toast_${++toastSeq}_${Date.now().toString(36)}`;
      const tone: ToastTone = opts.tone || 'default';
      const duration = opts.duration ?? (opts.action ? 4500 : tone === 'error' ? 4200 : 3000);

      const nextItem: ToastItem = {
        id,
        title: opts.title,
        description: opts.description,
        tone,
        duration,
        action: opts.action,
        createdAt: Date.now(),
      };

      setToasts((prev) => {
        const withoutSame = prev.filter((item) => item.id !== id);
        const kept = withoutSame.slice(-3);
        const dropped = withoutSame.slice(0, Math.max(0, withoutSame.length - 3));
        for (const d of dropped) {
          clearTimer(d.id);
          remainingRef.current.delete(d.id);
        }
        return [...kept, nextItem];
      });

      scheduleDismiss(id, duration);
      return id;
    },
    [clearTimer, scheduleDismiss],
  );

  const clearToasts = useCallback(() => {
    for (const id of timersRef.current.keys()) {
      clearTimer(id);
    }
    remainingRef.current.clear();
    setToasts([]);
  }, [clearTimer]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const handle of timers.values()) {
        window.clearTimeout(handle);
      }
      timers.clear();
    };
  }, []);

  return (
    <ToastContext.Provider
      value={{ toasts, showToast, dismissToast, pauseToast, resumeToast, clearToasts }}
    >
      {children}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}
