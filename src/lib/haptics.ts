/**
 * Lightweight, safe haptic micro-feedback helper for touch devices.
 * Gracefully no-ops on laptops, desktop browsers, and iOS Safari where Vibration API is unavailable.
 */
export function hapticTap(style: 'light' | 'medium' | 'success' = 'light'): void {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    if (style === 'light') {
      navigator.vibrate(8);
    } else if (style === 'medium') {
      navigator.vibrate(14);
    } else {
      navigator.vibrate([10, 28, 12]);
    }
  } catch {
    // Ignore browser restrictions
  }
}
