import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useBackButtonClose } from '../lib/backNavigation';

interface ImageLightboxProps {
  images: string[];
  initialIndex?: number;
  caption?: string;
  onClose: () => void;
}

function getTouchDistance(t1: React.Touch, t2: React.Touch): number {
  const dx = t1.clientX - t2.clientX;
  const dy = t1.clientY - t2.clientY;
  return Math.hypot(dx, dy);
}

export function ImageLightbox({
  images,
  initialIndex = 0,
  caption,
  onClose,
}: ImageLightboxProps) {
  const safeImages = images.filter(Boolean);
  useBackButtonClose(safeImages.length > 0, onClose);
  const [index, setIndex] = useState(
    Math.min(Math.max(0, initialIndex), Math.max(0, safeImages.length - 1)),
  );
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dismissOffsetY, setDismissOffsetY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const lastTapRef = useRef<number>(0);
  const pinchStartRef = useRef<{ dist: number; scale: number } | null>(null);
  const dragStartRef = useRef<{
    x: number;
    y: number;
    originX: number;
    originY: number;
    mode: 'pan' | 'dismiss' | 'swipe';
  } | null>(null);

  const resetTransform = useCallback(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
    setDismissOffsetY(0);
    setIsDragging(false);
  }, []);

  const goPrev = useCallback(() => {
    if (safeImages.length <= 1) return;
    resetTransform();
    setIndex((i) => (i > 0 ? i - 1 : safeImages.length - 1));
  }, [safeImages.length, resetTransform]);

  const goNext = useCallback(() => {
    if (safeImages.length <= 1) return;
    resetTransform();
    setIndex((i) => (i < safeImages.length - 1 ? i + 1 : 0));
  }, [safeImages.length, resetTransform]);

  // Lock background page scroll while viewer is open
  useEffect(() => {
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
    };
  }, []);

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowLeft') {
        goPrev();
      } else if (e.key === 'ArrowRight') {
        goNext();
      } else if (e.key === '+' || e.key === '=') {
        setScale((s) => Math.min(4, +(s + 0.5).toFixed(2)));
      } else if (e.key === '-') {
        setScale((s) => {
          const next = Math.max(1, +(s - 0.5).toFixed(2));
          if (next === 1) setOffset({ x: 0, y: 0 });
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, goPrev, goNext]);

  const toggleDoubleZoom = () => {
    if (scale > 1.05) {
      resetTransform();
    } else {
      setScale(2.35);
      setOffset({ x: 0, y: 0 });
    }
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      pinchStartRef.current = {
        dist: getTouchDistance(e.touches[0], e.touches[1]),
        scale,
      };
      dragStartRef.current = null;
      return;
    }

    if (e.touches.length === 1) {
      const now = performance.now();
      if (now - lastTapRef.current < 280) {
        lastTapRef.current = 0;
        toggleDoubleZoom();
        return;
      }
      lastTapRef.current = now;

      const touch = e.touches[0];
      dragStartRef.current = {
        x: touch.clientX,
        y: touch.clientY,
        originX: offset.x,
        originY: offset.y,
        mode: scale > 1.05 ? 'pan' : 'dismiss',
      };
      setIsDragging(true);
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchStartRef.current) {
      const dist = getTouchDistance(e.touches[0], e.touches[1]);
      const ratio = dist / Math.max(1, pinchStartRef.current.dist);
      const nextScale = Math.min(4, Math.max(1, pinchStartRef.current.scale * ratio));
      setScale(nextScale);
      if (nextScale <= 1.02) {
        setOffset({ x: 0, y: 0 });
      }
      return;
    }

    if (e.touches.length === 1 && dragStartRef.current) {
      const touch = e.touches[0];
      const dx = touch.clientX - dragStartRef.current.x;
      const dy = touch.clientY - dragStartRef.current.y;

      if (dragStartRef.current.mode === 'pan') {
        const maxPan = 220 * scale;
        setOffset({
          x: Math.max(-maxPan, Math.min(maxPan, dragStartRef.current.originX + dx)),
          y: Math.max(-maxPan, Math.min(maxPan, dragStartRef.current.originY + dy)),
        });
      } else {
        // Determine vertical swipe-to-dismiss vs horizontal gallery swipe
        if (Math.abs(dy) > Math.abs(dx) && dy > 0) {
          setDismissOffsetY(dy);
        }
      }
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (e.touches.length < 2) {
      pinchStartRef.current = null;
    }
    if (dragStartRef.current && e.changedTouches.length > 0) {
      const touch = e.changedTouches[0];
      const dx = touch.clientX - dragStartRef.current.x;
      const dy = touch.clientY - dragStartRef.current.y;

      if (dragStartRef.current.mode === 'dismiss') {
        if (dy > 110 && Math.abs(dy) > Math.abs(dx)) {
          onClose();
          return;
        }
        if (safeImages.length > 1 && Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy)) {
          if (dx < 0) goNext();
          else goPrev();
        }
      }
    }
    dragStartRef.current = null;
    setIsDragging(false);
    setDismissOffsetY(0);
  };

  const handleTouchCancel = () => {
    pinchStartRef.current = null;
    dragStartRef.current = null;
    setIsDragging(false);
    setDismissOffsetY(0);
  };

  if (safeImages.length === 0 || typeof document === 'undefined') return null;

  const currentUrl = safeImages[index];
  const backdropOpacity = Math.max(0.35, 0.94 - Math.abs(dismissOffsetY) / 380);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Full screen image viewer"
      className="fixed inset-0 z-[100] h-[100dvh] w-full flex flex-col select-none touch-none"
      style={{ backgroundColor: `rgba(8, 10, 14, ${backdropOpacity})` }}
      onClick={() => {
        if (scale <= 1.05) onClose();
      }}
    >
      {/* Safe-Area Top Controls Bar */}
      <header
        onClick={(e) => e.stopPropagation()}
        className="relative z-20 flex items-center justify-between gap-3 px-3 sm:px-5 pb-2.5 text-white shrink-0"
        style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top, 0px))' }}
      >
        <div className="flex items-center gap-2 min-w-0">
          {safeImages.length > 1 && (
            <span className="px-2.5 py-1 rounded-full bg-white/12 text-xs font-mono font-medium tabular-nums">
              {index + 1} / {safeImages.length}
            </span>
          )}
          {scale > 1.05 && (
            <button
              type="button"
              onClick={resetTransform}
              className="min-h-[36px] px-2.5 py-1 rounded-full bg-white/12 hover:bg-white/20 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{Math.round(scale * 100)}%</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() =>
              setScale((s) => {
                const next = Math.max(1, +(s - 0.5).toFixed(2));
                if (next === 1) setOffset({ x: 0, y: 0 });
                return next;
              })
            }
            disabled={scale <= 1}
            aria-label="Zoom out"
            className="hidden sm:flex min-h-[40px] min-w-[40px] rounded-full bg-white/12 hover:bg-white/22 disabled:opacity-35 items-center justify-center transition-colors cursor-pointer"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setScale((s) => Math.min(4, +(s + 0.5).toFixed(2)))}
            disabled={scale >= 4}
            aria-label="Zoom in"
            className="hidden sm:flex min-h-[40px] min-w-[40px] rounded-full bg-white/12 hover:bg-white/22 disabled:opacity-35 items-center justify-center transition-colors cursor-pointer"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close image viewer"
            className="min-h-[42px] min-w-[42px] rounded-full bg-white/16 hover:bg-white/28 text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Main Viewport Stage */}
      <div
        className="relative flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden px-2 sm:px-10"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchCancel}
      >
        {safeImages.length > 1 && (
          <>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                goPrev();
              }}
              aria-label="Previous image"
              className="hidden sm:flex absolute left-4 z-20 w-11 h-11 rounded-full bg-white/14 hover:bg-white/25 text-white items-center justify-center transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                goNext();
              }}
              aria-label="Next image"
              className="hidden sm:flex absolute right-4 z-20 w-11 h-11 rounded-full bg-white/14 hover:bg-white/25 text-white items-center justify-center transition-colors cursor-pointer"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
          </>
        )}

        <img
          src={currentUrl}
          alt={caption || `Expanded photo ${index + 1}`}
          referrerPolicy="no-referrer"
          draggable={false}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => {
            e.stopPropagation();
            toggleDoubleZoom();
          }}
          className="max-w-full max-h-full w-auto h-auto object-contain rounded-lg shadow-2xl select-none"
          style={{
            transform: `translate3d(${offset.x}px, ${offset.y + dismissOffsetY}px, 0) scale(${scale})`,
            transition: isDragging ? 'none' : 'transform 180ms cubic-bezier(0.16, 1, 0.3, 1)',
          }}
        />
      </div>

      {/* Safe-Area Bottom Hint & Caption */}
      <footer
        onClick={(e) => e.stopPropagation()}
        className="relative z-20 px-4 pt-2 text-center text-white/75 shrink-0"
        style={{ paddingBottom: 'max(0.85rem, env(safe-area-inset-bottom, 0px))' }}
      >
        {caption ? (
          <p className="text-xs sm:text-sm max-w-xl mx-auto line-clamp-2 text-white/90">{caption}</p>
        ) : (
          <p className="text-[11px] text-white/55">
            Double-tap or pinch to zoom · Swipe down to close
          </p>
        )}
      </footer>
    </div>,
    document.body,
  );
}
