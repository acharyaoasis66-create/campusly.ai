import {
  deletePushSubscriptionFromSupabase,
  savePushSubscriptionToSupabase,
} from '../services/campuslyService';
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

export function getVapidPublicKey(): string {
  return (import.meta.env.VITE_VAPID_PUBLIC_KEY || '').trim();
}

export function isVapidConfigured(): boolean {
  return getVapidPublicKey().length >= 32;
}

export function isBrowserNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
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
        'Browsers block OS notification prompts inside embedded previews. Open Campusly in its own tab (or your installed app) to allow background push alerts—in-app live banners work right here.',
      showOpenFullTab: true,
    };
  }
  if (isIOSWithoutStandalone()) {
    return {
      title: 'Add Campusly to your Home Screen first',
      message:
        'On iPhone & iPad, Safari only delivers background push alerts from installed Home Screen apps (iOS 16.4+). Tap Share → Add to Home Screen, then open Campusly from your Home Screen.',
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

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function arrayBufferToBase64(buffer: ArrayBuffer | null): string {
  if (!buffer) return '';
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary);
}

export async function getActivePushSubscription(): Promise<PushSubscription | null> {
  if (!isWebPushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return null;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function registerWebPushSubscription(
  userId: string,
  prefs: Pick<NotificationPreferences, 'notifyMessages' | 'notifySocial'>,
): Promise<{
  mode: 'web_push' | 'local_only' | 'unsupported';
  endpoint?: string;
  error?: string;
}> {
  if (!isWebPushSupported()) {
    return { mode: 'unsupported' };
  }
  if (Notification.permission !== 'granted') {
    return { mode: 'local_only' };
  }
  const vapidKey = getVapidPublicKey();
  if (!vapidKey) {
    return { mode: 'local_only' };
  }

  try {
    const reg = await navigator.serviceWorker.ready;
    let subscription = await reg.pushManager.getSubscription();
    if (!subscription) {
      const appServerKey = urlBase64ToUint8Array(vapidKey);
      subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appServerKey.buffer as ArrayBuffer,
      });
    }

    const json = subscription.toJSON();
    const p256dh = json.keys?.p256dh || arrayBufferToBase64(subscription.getKey('p256dh'));
    const auth = json.keys?.auth || arrayBufferToBase64(subscription.getKey('auth'));
    if (!subscription.endpoint || !p256dh || !auth) {
      return { mode: 'local_only', error: 'Browser did not return valid Web Push keys.' };
    }

    await savePushSubscriptionToSupabase({
      userId,
      endpoint: subscription.endpoint,
      p256dh,
      auth,
      notifyMessages: prefs.notifyMessages,
      notifySocial: prefs.notifySocial,
    });

    return { mode: 'web_push', endpoint: subscription.endpoint };
  } catch (err) {
    return {
      mode: 'local_only',
      error: err instanceof Error ? err.message : 'Unable to register background push.',
    };
  }
}

export async function unregisterWebPushSubscription(): Promise<void> {
  if (!isWebPushSupported()) return;
  try {
    const sub = await getActivePushSubscription();
    if (!sub) return;
    const endpoint = sub.endpoint;
    await sub.unsubscribe().catch(() => {});
    if (endpoint) {
      await deletePushSubscriptionFromSupabase(endpoint);
    }
  } catch {
    // Non-blocking cleanup
  }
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
  url?: string;
  targetType?: string;
  targetId?: string;
  onClick?: () => void;
}): Promise<boolean> {
  if (!isBrowserNotificationSupported() || Notification.permission !== 'granted') {
    return false;
  }

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && 'showNotification' in reg) {
        await reg.showNotification(options.title, {
          body: options.body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag: options.tag || 'campusly-alert',
          data: {
            url: options.url || '/?route=notifications',
            targetType: options.targetType || '',
            targetId: options.targetId || '',
          },
        });
        return true;
      }
    }

    const notif = new Notification(options.title, {
      body: options.body,
      icon: '/pwa-192x192.png',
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
