/**
 * High-performance offscreen Canvas 2D sprite, pattern, and backdrop cache
 * designed so mobile browsers render at locked 60fps with zero per-frame
 * texture resampling, gradient allocations, or shadowBlur passes.
 */

export function getOptimalGameDpr(): number {
  if (typeof window === 'undefined') return 1;
  const raw = window.devicePixelRatio || 1;
  // 1.5x on compact phones keeps sharp Retina edges while cutting GPU fill-rate by ~44% vs 2.0x
  return window.innerWidth < 768 ? Math.min(1.5, raw) : Math.min(2, raw);
}

/**
 * Downscales a high-res tile texture ONCE into a GPU-cache-friendly 256x256
 * seamless offscreen canvas so ctx.createPattern never resamples a 4MB bitmap per frame.
 */
export function buildTiledTextureCanvas(
  img: HTMLImageElement,
  tileSize = 256,
): HTMLCanvasElement | null {
  if (!img.complete || img.naturalWidth <= 0) return null;
  const c = document.createElement('canvas');
  c.width = tileSize;
  c.height = tileSize;
  const cctx = c.getContext('2d', { alpha: false });
  if (!cctx) return null;
  cctx.drawImage(img, 0, 0, tileSize, tileSize);
  return c;
}

/**
 * Pre-renders a backdrop photograph to the exact target display size ONCE
 * so per-frame drawImage is a 1:1 blit with zero live image decoding/scaling.
 */
export function buildScaledBackdropCanvas(
  img: HTMLImageElement,
  targetW: number,
  targetH: number,
): HTMLCanvasElement | null {
  if (!img.complete || img.naturalWidth <= 0 || targetW <= 0 || targetH <= 0) return null;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(targetW));
  c.height = Math.max(1, Math.round(targetH));
  const cctx = c.getContext('2d', { alpha: false });
  if (!cctx) return null;
  cctx.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

/**
 * Pre-bakes a radial glow sprite onto a tiny square offscreen canvas so
 * lights/halos/headlight pools become ultra-fast single drawImage blits.
 */
export function buildRadialGlowSprite(
  size: number,
  innerColor: string,
  outerColor: string,
  midStop?: { offset: number; color: string },
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const cctx = c.getContext('2d');
  if (!cctx) return c;
  const half = size * 0.5;
  const g = cctx.createRadialGradient(half, half, 0, half, half, half);
  g.addColorStop(0, innerColor);
  if (midStop) g.addColorStop(midStop.offset, midStop.color);
  g.addColorStop(1, outerColor);
  cctx.fillStyle = g;
  cctx.fillRect(0, 0, size, size);
  return c;
}

/**
 * Tracks canvas CSS size via ResizeObserver instead of calling getBoundingClientRect()
 * every animation frame (eliminates forced layout reads on mobile).
 */
export function observeCanvasSize(
  canvas: HTMLCanvasElement,
  minW = 260,
  minH = 320,
): { getSize: () => { width: number; height: number }; disconnect: () => void } {
  let cssW = Math.max(minW, canvas.clientWidth || minW);
  let cssH = Math.max(minH, canvas.clientHeight || minH);

  const update = () => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w > 0 && h > 0) {
      cssW = Math.max(minW, w);
      cssH = Math.max(minH, h);
    }
  };
  update();

  let observer: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(update);
    observer.observe(canvas);
  }

  return {
    getSize: () => ({ width: cssW, height: cssH }),
    disconnect: () => {
      observer?.disconnect();
    },
  };
}
