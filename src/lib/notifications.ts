import type { NotificationItem } from '../types/campusly';

export interface NotificationPreferences {
  browserEnabled: boolean;
  inAppBanners: boolean;
  soundEnabled: boolean;
  notifyMessages: boolean;
  notifySocial: boolean;
}

const PREFS_STORAGE_KEY = 'campusly_notification_prefs';
const BASE_TITLE = 'Campusly — Your campus. Your people. Your world.';

export const DEFAULT_NOTIFICATION_PREFS: NotificationPreferences = {
  browserEnabled: false,
  inAppBanners: true,
  soundEnabled: false,
  notifyMessages: true,
  notifySocial: true,
};

export function isBrowserNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function isEmbeddedFrame(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function isIOSWithoutStandalone(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!isIOS) return false;
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return !isStandalone;
}

export function getBrowserNotificationPermission(): NotificationPermission | 'unsupported' {
  if (!isBrowserNotificationSupported()) return 'unsupported';
  return Notification.permission;
}

export function getBlockedNotificationGuidance(): {
  title: string;
  message: string;
  showOpenFullTab: boolean;
} {
  if (isEmbeddedFrame()) {
    return {
      title: 'Open in a full tab for device push alerts',
      message:
        'Browsers block OS notification prompts inside embedded previews. Open Campusly in its own tab (or your installed app) to allow device alerts—in-app live banners and chimes work right here.',
      showOpenFullTab: true,
    };
  }
  if (isIOSWithoutStandalone()) {
    return {
      title: 'Add Campusly to your Home Screen first',
      message:
        'On iPhone & iPad, Safari only allows push alerts from installed web apps. Tap Share → Add to Home Screen, then open Campusly from your Home Screen.',
      showOpenFullTab: false,
    };
  }
  return {
    title: 'Notifications are blocked in site settings',
    message:
      'Click the tune or lock icon beside the address bar → Site settings → change Notifications to Allow, then tap Re-check.',
    showOpenFullTab: false,
  };
}

export function subscribePermissionChanges(
  onChange: (permission: NotificationPermission | 'unsupported') => void,
): () => void {
  if (typeof window === 'undefined') return () => {};
  const emit = () => onChange(getBrowserNotificationPermission());

  window.addEventListener('focus', emit);
  document.addEventListener('visibilitychange', emit);

  let permStatus: PermissionStatus | null = null;
  if ('permissions' in navigator && typeof navigator.permissions.query === 'function') {
    navigator.permissions
      .query({ name: 'notifications' as PermissionName })
      .then((status) => {
        permStatus = status;
        status.onchange = emit;
      })
      .catch(() => {
        // Not all browsers support querying notification permission
      });
  }

  return () => {
    window.removeEventListener('focus', emit);
    document.removeEventListener('visibilitychange', emit);
    if (permStatus) {
      permStatus.onchange = null;
    }
  };
}

export function triggerInAppAlertPreview(payload: { title: string; body: string }): void {
  if (typeof window === 'undefined') return;
  const prefs = getNotificationPreferences();
  if (prefs.soundEnabled) {
    playNotificationChime();
  }
  window.dispatchEvent(new CustomEvent('campusly:preview-alert', { detail: payload }));
}

export function getNotificationPreferences(): NotificationPreferences {
  if (typeof window === 'undefined') return DEFAULT_NOTIFICATION_PREFS;
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_NOTIFICATION_PREFS;
    const parsed = JSON.parse(raw) as Partial<NotificationPreferences>;
    return {
      browserEnabled: Boolean(parsed.browserEnabled),
      inAppBanners: parsed.inAppBanners !== false,
      soundEnabled: Boolean(parsed.soundEnabled),
      notifyMessages: parsed.notifyMessages !== false,
      notifySocial: parsed.notifySocial !== false,
    };
  } catch {
    return DEFAULT_NOTIFICATION_PREFS;
  }
}

export function saveNotificationPreferences(
  updates: Partial<NotificationPreferences>,
): NotificationPreferences {
  const next = { ...getNotificationPreferences(), ...updates };
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent('campusly:notif-prefs-changed', { detail: next }));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export async function requestBrowserNotificationPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  if (!isBrowserNotificationSupported()) return 'unsupported';
  try {
    const permission = await Notification.requestPermission();
    if (permission === 'granted') {
      saveNotificationPreferences({ browserEnabled: true });
    }
    return permission;
  } catch {
    return Notification.permission;
  }
}

export function shouldNotifyForItem(
  item: NotificationItem,
  prefs: NotificationPreferences,
): boolean {
  if (item.type === 'message') {
    return prefs.notifyMessages;
  }
  return prefs.notifySocial;
}

export async function sendBrowserNotification(options: {
  title: string;
  body: string;
  tag?: string;
  onClick?: () => void;
}): Promise<boolean> {
  if (!isBrowserNotificationSupported() || Notification.permission !== 'granted') {
    return false;
  }

  try {
    // Prefer active Service Worker registration for mobile PWA compatibility
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && 'showNotification' in reg) {
        await reg.showNotification(options.title, {
          body: options.body,
          icon: '/icon.svg',
          badge: '/icon.svg',
          tag: options.tag || 'campusly-alert',
        });
        return true;
      }
    }

    const notif = new Notification(options.title, {
      body: options.body,
      icon: '/icon.svg',
      tag: options.tag || 'campusly-alert',
    });
    if (options.onClick) {
      notif.onclick = () => {
        window.focus();
        options.onClick?.();
        notif.close();
      };
    }
    return true;
  } catch {
    return false;
  }
}

export function playNotificationChime(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    const now = ctx.currentTime;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.setValueAtTime(880, now + 0.08);
    gain.gain.setValueAtTime(0.05, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.start(now);
    osc.stop(now + 0.29);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 450);
  } catch {
    // Ignore autoplay restrictions
  }
}

export function syncAppBadgeAndTitle(unreadCount: number): void {
  if (typeof document !== 'undefined') {
    document.title = unreadCount > 0 ? `(${unreadCount}) Campusly` : BASE_TITLE;
  }
  if (typeof navigator !== 'undefined') {
    const nav = navigator as Navigator & {
      setAppBadge?: (count?: number) => Promise<void>;
      clearAppBadge?: () => Promise<void>;
    };
    try {
      if (unreadCount > 0 && typeof nav.setAppBadge === 'function') {
        void nav.setAppBadge(unreadCount).catch(() => {});
      } else if (unreadCount === 0 && typeof nav.clearAppBadge === 'function') {
        void nav.clearAppBadge().catch(() => {});
      }
    } catch {
      // Ignore unsupported platforms
    }
  }
}
