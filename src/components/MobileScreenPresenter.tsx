import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eraser,
  ImagePlus,
  Moon,
  PenTool,
  Sun,
  Trash2,
  Undo2,
} from 'lucide-react';
import { hapticTap } from '../lib/haptics';

export type MobilePresenterMode = 'photos' | 'whiteboard';

interface StrokePoint {
  x: number;
  y: number;
}

interface Stroke {
  color: string;
  width: number;
  points: StrokePoint[];
}

interface SlideItem {
  id: string;
  url: string;
  image: HTMLImageElement;
  strokes: Stroke[];
}

interface MobileScreenPresenterProps {
  mode: MobilePresenterMode;
  initialFiles?: File[];
  visible: boolean;
  onStreamReady: (stream: MediaStream) => void;
}

const CANVAS_W = 1280;
const CANVAS_H = 720;

const PEN_COLORS = [
  { id: 'coral', value: '#FF5A36', label: 'Coral' },
  { id: 'cobalt', value: '#2575FC', label: 'Blue' },
  { id: 'amber', value: '#F59E0B', label: 'Amber' },
  { id: 'emerald', value: '#10B981', label: 'Green' },
  { id: 'ink', value: '#FFFFFF', label: 'White' },
];

function loadImageFile(file: File): Promise<SlideItem | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        url,
        image: img,
        strokes: [],
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

export function MobileScreenPresenter({
  mode,
  initialFiles,
  visible,
  onStreamReady,
}: MobileScreenPresenterProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamStartedRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [slides, setSlides] = useState<SlideItem[]>([]);
  const [slideIdx, setSlideIdx] = useState(0);
  const [boardStrokes, setBoardStrokes] = useState<Stroke[]>([]);
  const [darkBoard, setDarkBoard] = useState(mode === 'photos');
  const [penColor, setPenColor] = useState<string>('#FF5A36');
  const [penWidth, setPenWidth] = useState<number>(6);
  const [isEraser, setIsEraser] = useState(false);

  const activeStrokeRef = useRef<Stroke | null>(null);
  const slidesRef = useRef<SlideItem[]>([]);
  slidesRef.current = slides;
  const slideIdxRef = useRef(slideIdx);
  slideIdxRef.current = slideIdx;
  const boardStrokesRef = useRef<Stroke[]>([]);
  boardStrokesRef.current = boardStrokes;
  const darkBoardRef = useRef(darkBoard);
  darkBoardRef.current = darkBoard;
  const pulseRef = useRef(0);

  const onStreamReadyRef = useRef(onStreamReady);
  onStreamReadyRef.current = onStreamReady;

  const paintCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const curSlides = slidesRef.current;
    const curSlide = curSlides[slideIdxRef.current] ?? null;
    const isDark = curSlide ? true : darkBoardRef.current;

    // 1. Background
    ctx.fillStyle = isDark ? '#0B101C' : '#FAFBFD';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    if (curSlide) {
      // Draw selected photo/screenshot centered cleanly
      const img = curSlide.image;
      const scale = Math.min(CANVAS_W / img.naturalWidth, CANVAS_H / img.naturalHeight);
      const drawW = img.naturalWidth * scale;
      const drawH = img.naturalHeight * scale;
      const drawX = (CANVAS_W - drawW) / 2;
      const drawY = (CANVAS_H - drawH) / 2;
      ctx.drawImage(img, drawX, drawY, drawW, drawH);
    } else {
      // Subtle dot grid for whiteboard
      ctx.fillStyle = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.09)';
      const step = 36;
      for (let x = step; x < CANVAS_W; x += step) {
        for (let y = step; y < CANVAS_H; y += step) {
          ctx.beginPath();
          ctx.arc(x, y, 1.35, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (boardStrokesRef.current.length === 0 && !activeStrokeRef.current) {
        ctx.save();
        ctx.fillStyle = isDark ? 'rgba(255,255,255,0.34)' : 'rgba(15,23,42,0.34)';
        ctx.font = '600 30px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(
          mode === 'photos'
            ? 'Tap + Add Photo below to share a screenshot or slide'
            : 'Draw anywhere on the board — streaming live',
          CANVAS_W / 2,
          CANVAS_H / 2,
        );
        ctx.restore();
      }
    }

    // 2. Render strokes
    const strokesToDraw = curSlide ? curSlide.strokes : boardStrokesRef.current;
    const allStrokes = activeStrokeRef.current
      ? [...strokesToDraw, activeStrokeRef.current]
      : strokesToDraw;

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const stroke of allStrokes) {
      if (stroke.points.length === 0) continue;
      ctx.strokeStyle = stroke.color;
      ctx.lineWidth = stroke.width;
      ctx.beginPath();
      if (stroke.points.length === 1) {
        const pt = stroke.points[0];
        ctx.fillStyle = stroke.color;
        ctx.arc(pt.x, pt.y, stroke.width / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
        for (let i = 1; i < stroke.points.length - 1; i += 1) {
          const midX = (stroke.points[i].x + stroke.points[i + 1].x) / 2;
          const midY = (stroke.points[i].y + stroke.points[i + 1].y) / 2;
          ctx.quadraticCurveTo(stroke.points[i].x, stroke.points[i].y, midX, midY);
        }
        const last = stroke.points[stroke.points.length - 1];
        ctx.lineTo(last.x, last.y);
        ctx.stroke();
      }
    }

    // 3. Subtle corner keepalive pixel toggle so iOS Safari / Android Chrome encoders
    // always emit crisp keyframes even when the slide is static.
    pulseRef.current = (pulseRef.current + 1) % 2;
    ctx.fillStyle = pulseRef.current === 0 ? 'rgba(255,255,255,0.015)' : 'rgba(0,0,0,0.015)';
    ctx.fillRect(0, 0, 2, 2);
  }, [mode]);

  // Load any initial image files selected from the mobile share sheet
  useEffect(() => {
    if (!initialFiles || initialFiles.length === 0) return;
    let cancelled = false;
    void Promise.all(initialFiles.map((f) => loadImageFile(f))).then((loaded) => {
      if (cancelled) {
        for (const item of loaded) {
          if (item) URL.revokeObjectURL(item.url);
        }
        return;
      }
      const valid = loaded.filter((x): x is SlideItem => Boolean(x));
      if (valid.length > 0) {
        setSlides(valid);
        setSlideIdx(0);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [initialFiles]);

  // Revoke object URLs on unmount
  useEffect(() => {
    return () => {
      for (const item of slidesRef.current) {
        URL.revokeObjectURL(item.url);
      }
    };
  }, []);

  // Paint on state changes + gentle 5fps keepalive for mobile WebRTC video encoders
  useEffect(() => {
    paintCanvas();
  }, [slides, slideIdx, boardStrokes, darkBoard, paintCanvas]);

  useEffect(() => {
    const id = window.setInterval(() => {
      paintCanvas();
    }, 200);
    return () => window.clearInterval(id);
  }, [paintCanvas]);

  // Start capturing canvas stream once ready
  useEffect(() => {
    if (streamStartedRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas || typeof canvas.captureStream !== 'function') return;
    paintCanvas();
    streamStartedRef.current = true;
    const stream = canvas.captureStream(24);
    onStreamReadyRef.current(stream);
  }, [paintCanvas]);

  const getCanvasCoords = (e: React.PointerEvent<HTMLCanvasElement>): StrokePoint | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;

    // Account for object-contain letterboxing inside the display element
    const canvasAspect = CANVAS_W / CANVAS_H;
    const elemAspect = rect.width / rect.height;
    let renderW = rect.width;
    let renderH = rect.height;
    let offsetX = 0;
    let offsetY = 0;

    if (elemAspect > canvasAspect) {
      renderW = rect.height * canvasAspect;
      offsetX = (rect.width - renderW) / 2;
    } else {
      renderH = rect.width / canvasAspect;
      offsetY = (rect.height - renderH) / 2;
    }

    const x = ((e.clientX - rect.left - offsetX) / renderW) * CANVAS_W;
    const y = ((e.clientY - rect.top - offsetY) / renderH) * CANVAS_H;
    return {
      x: Math.max(0, Math.min(CANVAS_W, x)),
      y: Math.max(0, Math.min(CANVAS_H, y)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getCanvasCoords(e);
    if (!pt) return;
    e.currentTarget.setPointerCapture(e.pointerId);

    const curSlide = slidesRef.current[slideIdxRef.current];
    const effectiveColor = isEraser
      ? curSlide || darkBoard
        ? '#0B101C'
        : '#FAFBFD'
      : penColor === '#FFFFFF' && !darkBoard && !curSlide
        ? '#0F172A'
        : penColor;

    activeStrokeRef.current = {
      color: effectiveColor,
      width: isEraser ? 26 : penWidth,
      points: [pt],
    };
    paintCanvas();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!activeStrokeRef.current) return;
    const pt = getCanvasCoords(e);
    if (!pt) return;
    activeStrokeRef.current.points.push(pt);
    paintCanvas();
  };

  const finishStroke = () => {
    const finished = activeStrokeRef.current;
    if (!finished) return;
    activeStrokeRef.current = null;
    if (slidesRef.current[slideIdxRef.current]) {
      const targetIndex = slideIdxRef.current;
      setSlides((prev) =>
        prev.map((slide, i) =>
          i === targetIndex ? { ...slide, strokes: [...slide.strokes, finished] } : slide,
        ),
      );
    } else {
      setBoardStrokes((prev) => [...prev, finished]);
    }
  };

  const handleAddFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    const loaded = await Promise.all(files.map((f) => loadImageFile(f)));
    const valid = loaded.filter((x): x is SlideItem => Boolean(x));
    if (valid.length === 0) return;
    hapticTap('light');
    setSlides((prev) => {
      const next = [...prev, ...valid];
      setSlideIdx(prev.length);
      return next;
    });
  };

  const handleUndo = () => {
    hapticTap('light');
    if (slides[slideIdx]) {
      setSlides((prev) =>
        prev.map((slide, i) =>
          i === slideIdx ? { ...slide, strokes: slide.strokes.slice(0, -1) } : slide,
        ),
      );
    } else {
      setBoardStrokes((prev) => prev.slice(0, -1));
    }
  };

  const handleClear = () => {
    hapticTap('medium');
    if (slides[slideIdx]) {
      setSlides((prev) =>
        prev.map((slide, i) => (i === slideIdx ? { ...slide, strokes: [] } : slide)),
      );
    } else {
      setBoardStrokes([]);
    }
  };

  const currentSlide = slides[slideIdx] ?? null;
  const hasStrokes = currentSlide ? currentSlide.strokes.length > 0 : boardStrokes.length > 0;

  return (
    <div
      className={
        visible
          ? 'relative w-full h-full bg-[#060911] flex flex-col items-center justify-center pt-[calc(env(safe-area-inset-top)+92px)] sm:pt-24 pb-[calc(env(safe-area-inset-bottom)+146px)] sm:pb-36 px-2 sm:px-6'
          : 'pointer-events-none fixed -left-[9999px] top-0 w-[320px] h-[180px] opacity-0 overflow-hidden'
      }
    >
      {/* Interactive HD Canvas */}
      <canvas
        ref={canvasRef}
        width={CANVAS_W}
        height={CANVAS_H}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
        className="w-full h-full object-contain touch-none rounded-2xl border border-white/12 shadow-2xl cursor-crosshair"
      />

      {/* Hidden Photo/Screenshot Picker */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          void handleAddFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Compact Floating Presenter Toolbar above the Call Control Dock */}
      {visible && (
        <div className="pointer-events-auto absolute inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+90px)] sm:bottom-[92px] z-30 flex justify-center">
          <div className="inline-flex flex-wrap items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-2xl bg-[#0D1320]/88 backdrop-blur-2xl border border-white/14 shadow-2xl text-xs text-white max-w-full">
            {/* Slide Navigation (when 2+ photos/screenshots loaded) */}
            {slides.length > 1 && (
              <div className="inline-flex items-center gap-1 pr-1.5 border-r border-white/12">
                <button
                  type="button"
                  disabled={slideIdx <= 0}
                  onClick={() => {
                    hapticTap('light');
                    setSlideIdx((i) => Math.max(0, i - 1));
                  }}
                  aria-label="Previous photo"
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-35 flex items-center justify-center cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="font-mono text-[11px] tabular-nums px-1 text-white/85">
                  {slideIdx + 1}/{slides.length}
                </span>
                <button
                  type="button"
                  disabled={slideIdx >= slides.length - 1}
                  onClick={() => {
                    hapticTap('light');
                    setSlideIdx((i) => Math.min(slides.length - 1, i + 1));
                  }}
                  aria-label="Next photo"
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-35 flex items-center justify-center cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Add Screenshot / Photo */}
            <button
              type="button"
              onClick={() => {
                hapticTap('light');
                fileInputRef.current?.click();
              }}
              className="h-8 px-2.5 rounded-full bg-[#1A63F5] hover:bg-[#1555D4] text-white font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <ImagePlus className="w-3.5 h-3.5" />
              <span>{slides.length > 0 ? 'Add' : 'Photo'}</span>
            </button>

            {/* Pen Colors */}
            <div className="inline-flex items-center gap-1 px-1">
              {PEN_COLORS.map((c) => {
                const displayColor =
                  c.id === 'ink' && !darkBoard && !currentSlide ? '#0F172A' : c.value;
                const selected = !isEraser && penColor === c.value;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      hapticTap('light');
                      setIsEraser(false);
                      setPenColor(c.value);
                    }}
                    aria-label={`${c.label} pen`}
                    className={`w-6 h-6 rounded-full flex items-center justify-center transition-transform cursor-pointer ${
                      selected ? 'ring-2 ring-white scale-110' : 'opacity-80 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: displayColor }}
                  />
                );
              })}
            </div>

            {/* Pen Size Toggle */}
            <button
              type="button"
              onClick={() => {
                hapticTap('light');
                setIsEraser(false);
                setPenWidth((w) => (w === 6 ? 12 : 6));
              }}
              aria-label="Toggle stroke thickness"
              title={penWidth === 6 ? 'Switch to highlighter thickness' : 'Switch to fine pen'}
              className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                !isEraser && penWidth === 12
                  ? 'bg-white text-slate-900'
                  : 'bg-white/10 hover:bg-white/20 text-white'
              }`}
            >
              <PenTool className="w-3.5 h-3.5" />
            </button>

            {/* Eraser (Whiteboard mode) */}
            {!currentSlide && (
              <button
                type="button"
                onClick={() => {
                  hapticTap('light');
                  setIsEraser((e) => !e);
                }}
                aria-label="Eraser"
                className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  isEraser
                    ? 'bg-white text-slate-900'
                    : 'bg-white/10 hover:bg-white/20 text-white'
                }`}
              >
                <Eraser className="w-3.5 h-3.5" />
              </button>
            )}

            {/* Dark / Light Paper Toggle (Whiteboard mode) */}
            {!currentSlide && (
              <button
                type="button"
                onClick={() => {
                  hapticTap('light');
                  setDarkBoard((d) => !d);
                }}
                aria-label="Toggle board theme"
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
              >
                {darkBoard ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              </button>
            )}

            {/* Undo & Clear */}
            <button
              type="button"
              disabled={!hasStrokes}
              onClick={handleUndo}
              aria-label="Undo last stroke"
              className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-35 text-white flex items-center justify-center cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!hasStrokes}
              onClick={handleClear}
              aria-label="Clear annotations"
              className="w-8 h-8 rounded-full bg-white/10 hover:bg-rose-500/80 disabled:opacity-35 text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
