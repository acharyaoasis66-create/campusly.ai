import React, { useCallback, useEffect, useRef, useState } from 'react';
import { hapticTap } from '../lib/haptics';

export interface SwipeActionConfig {
  label: string;
  icon: React.ReactNode;
  toneClass: string;
  onTrigger: () => void | Promise<void>;
}

interface SwipeActionRowProps {
  children: React.ReactNode;
  leftAction?: SwipeActionConfig; // Revealed when swiping right (positive dx)
  rightAction?: SwipeActionConfig; // Revealed when swiping left (negative dx)
  disabled?: boolean;
  className?: string;
  contentClassName?: string;
}

const COMMIT_THRESHOLD = 72;
const FULL_SWIPE_THRESHOLD = 116;
const MAX_PULL = 148;

export function SwipeActionRow({
  children,
  leftAction,
  rightAction,
  disabled = false,
  className = '',
  contentClassName = '',
}: SwipeActionRowProps) {
  const [offsetX, setOffsetX] = useState(0);
  const [dragging, setDragging] = useState(false);

  const offsetRef = useRef(0);
  const startRef = useRef<{
    x: number;
    y: number;
    locked: 'x' | 'y' | null;
    active: boolean;
    crossedThreshold: boolean;
  }>({
    x: 0,
    y: 0,
    locked: null,
    active: false,
    crossedThreshold: false,
  });
  const suppressClickUntilRef = useRef(0);

  const updateOffset = useCallback((next: number) => {
    offsetRef.current = next;
    setOffsetX(next);
  }, []);

  useEffect(() => {
    if (disabled && offsetRef.current !== 0) {
      updateOffset(0);
      setDragging(false);
    }
  }, [disabled, updateOffset]);

  const handleTouchStart = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (disabled || (!leftAction && !rightAction) || e.touches.length !== 1) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-no-row-swipe]')) return;
      const t = e.touches[0];
      startRef.current = {
        x: t.clientX,
        y: t.clientY,
        locked: null,
        active: true,
        crossedThreshold: false,
      };
    },
    [disabled, leftAction, rightAction],
  );

  const handleTouchMove = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      const state = startRef.current;
      if (!state.active || e.touches.length !== 1) return;

      const t = e.touches[0];
      const dx = t.clientX - state.x;
      const dy = t.clientY - state.y;

      if (state.locked === null) {
        const absX = Math.abs(dx);
        const absY = Math.abs(dy);
        if (absX < 8 && absY < 8) return;
        if (absX > absY * 1.35 && absX > 10) {
          if ((dx > 0 && !leftAction) || (dx < 0 && !rightAction)) {
            state.active = false;
            return;
          }
          state.locked = 'x';
          setDragging(true);
        } else {
          state.locked = 'y';
          state.active = false;
          return;
        }
      }

      if (state.locked !== 'x') return;

      // Rubber-band beyond full pull limit
      const raw =
        dx > 0
          ? leftAction
            ? dx
            : 0
          : rightAction
            ? dx
            : 0;
      const sign = raw >= 0 ? 1 : -1;
      const mag = Math.abs(raw);
      const damped =
        mag <= MAX_PULL ? mag : MAX_PULL + Math.min(28, (mag - MAX_PULL) * 0.25);
      const nextOffset = sign * damped;

      if (mag >= COMMIT_THRESHOLD && !state.crossedThreshold) {
        state.crossedThreshold = true;
        hapticTap('light');
      } else if (mag < COMMIT_THRESHOLD && state.crossedThreshold) {
        state.crossedThreshold = false;
      }

      updateOffset(nextOffset);
    },
    [leftAction, rightAction, updateOffset],
  );

  const finishTouch = useCallback(() => {
    const state = startRef.current;
    if (!state.active && state.locked !== 'x') return;
    const finalX = offsetRef.current;
    const wasLockedX = state.locked === 'x';
    state.active = false;
    state.locked = null;
    setDragging(false);

    if (!wasLockedX) return;

    if (Math.abs(finalX) > 12) {
      suppressClickUntilRef.current = Date.now() + 260;
    }

    if (finalX >= COMMIT_THRESHOLD && leftAction) {
      hapticTap(finalX >= FULL_SWIPE_THRESHOLD ? 'medium' : 'light');
      updateOffset(0);
      void leftAction.onTrigger();
      return;
    }
    if (finalX <= -COMMIT_THRESHOLD && rightAction) {
      hapticTap(finalX <= -FULL_SWIPE_THRESHOLD ? 'medium' : 'light');
      updateOffset(0);
      void rightAction.onTrigger();
      return;
    }

    updateOffset(0);
  }, [leftAction, rightAction, updateOffset]);

  const cancelTouch = useCallback(() => {
    const state = startRef.current;
    if (!state.active && state.locked !== 'x' && offsetRef.current === 0) return;
    state.active = false;
    state.locked = null;
    setDragging(false);
    if (offsetRef.current !== 0) {
      updateOffset(0);
    }
  }, [updateOffset]);

  const handleClickCapture = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (Date.now() < suppressClickUntilRef.current) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, []);

  const revealSide = offsetX > 2 ? 'left' : offsetX < -2 ? 'right' : null;
  const activeAction = revealSide === 'left' ? leftAction : revealSide === 'right' ? rightAction : undefined;
  const progress = Math.min(1, Math.abs(offsetX) / COMMIT_THRESHOLD);
  const ready = Math.abs(offsetX) >= COMMIT_THRESHOLD;

  return (
    <div
      data-no-flip-swipe
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={finishTouch}
      onTouchCancel={cancelTouch}
      onClickCapture={handleClickCapture}
      className={`relative overflow-hidden ${className}`}
    >
      {/* Revealed action backdrop */}
      {revealSide && activeAction && (
        <div
          aria-hidden="true"
          className={`absolute inset-0 flex items-center px-5 pointer-events-none transition-colors duration-150 ${
            revealSide === 'left' ? 'justify-start' : 'justify-end'
          } ${activeAction.toneClass}`}
          style={{
            opacity: Math.max(0.35, Math.min(1, progress * 1.15)),
          }}
        >
          <div
            className="flex items-center gap-2 text-xs font-bold tracking-tight transition-transform duration-150"
            style={{
              transform: `scale(${ready ? 1.06 : 0.88 + progress * 0.12})`,
            }}
          >
            {activeAction.icon}
            <span>{activeAction.label}</span>
          </div>
        </div>
      )}

      {/* Foreground interactive surface */}
      <div
        className={`relative z-[1] ${contentClassName}`}
        style={{
          transform: offsetX !== 0 ? `translate3d(${offsetX}px, 0, 0)` : undefined,
          transition: dragging ? 'none' : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
          willChange: dragging ? 'transform' : undefined,
        }}
      >
        {children}
      </div>
    </div>
  );
}
