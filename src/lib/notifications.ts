import {
  deletePushSubscriptionFromSupabase,
  fetchPushSubscriptionStatus,
  savePushSubscriptionToSupabase,
  setUserGlobalPushSetting,
  type PushDeviceSyncStatus,
} from '../services/campuslyService';
import type { NotificationItem } from '../types/campusly';

export interface NotificationPreferences {
  browserEnabled: boolean;
  inAppBanners: boolean;
  soundEnabled: boolean;
  notifyMessages: boolean;
  notifySocial: boolean;
}

export interface PushDiagnostics {
  supported: boolean;
  secureContext: boolean;
  embedded: boolean;
  isIOS: boolean;
  isStandalone: boolean;
  iosNeedsHomeScreen: boolean;
  permission: NotificationPermission | 'unsupported';
  vapidConfigured: boolean;
  vapidPublicKeyPrefix: string;
  serviceWorkerActive: boolean;
  serviceWorkerScope: string | null;
  hasLocalSubscription: boolean;
  localEndpointHost: string | null;
  applicationServerKeyMatches: boolean;
  serverSync: PushDeviceSyncStatus;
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
  const raw = import.meta.env.VITE_VAPID_PUBLIC_KEY || '';
  return raw
    .trim()
    .replace(/^["']+|["']+$/g, '')
    .replace(/\s+/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

export function isVapidConfigured(): boolean {
  return getVapidPublicKey().length >= 32;
}

export function getVapidPublicKeyPrefix(): string {
  return getVapidPublicKey().slice(0, 8);
}

export function isBrowserNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.isSecureContext &&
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

export function isIOSDevice(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

export function isStandaloneDisplayMode(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function isIOSWithoutStandalone(): boolean {
  return isIOSDevice() && !isStandaloneDisplayMode();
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
      title: 'Open in a full browser tab for background push',
      message:
        'Browsers block OS notification prompts inside embedded iframes. Open Campusly in its own tab (or install it as a PWA) to enable true background push notifications.',
      showOpenFullTab: true,
    };
  }
  if (isIOSWithoutStandalone()) {
    return {
      title: 'Add Campusly to your Home Screen first (iOS/iPadOS 16.4+)',
      message:
        'Apple requires Safari web apps to be installed on your Home Screen before background push can be enabled. Tap Share → Add to Home Screen, then open Campusly from your Home Screen and enable notifications there.',
      showOpenFullTab: false,
    };
  }
  return {
    title: 'Notifications are blocked in browser site settings',
    message:
      'Open your browser site settings (click the tune or lock icon next to the URL, or Site Settings on mobile) → change Notifications from Block to Allow → then click Re-check.',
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

function arrayBufferToBase64Url(buffer: ArrayBuffer | null): string {
  if (!buffer) return '';
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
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

function subscriptionKeyMatchesVapid(sub: PushSubscription, expectedVapidKey: string): boolean {
  if (!expectedVapidKey) return false;
  const existingKey = sub.options?.applicationServerKey;
  if (!existingKey) return true; // Older browser without options.applicationServerKey
  try {
    const existingBytes = new Uint8Array(existingKey);
    const expectedBytes = urlBase64ToUint8Array(expectedVapidKey);
    if (existingBytes.length !== expectedBytes.length) return false;
    for (let i = 0; i < existingBytes.length; i += 1) {
      if (existingBytes[i] !== expectedBytes[i]) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function getEndpointHost(endpoint: string | null | undefined): string | null {
  if (!endpoint) return null;
  try {
    return new URL(endpoint).host;
  } catch {
    return null;
  }
}

/**
 * Ensures Campusly's root service worker (/sw.js at scope "/") is registered and active.
 * Rejects cleanly on timeout instead of hanging indefinitely on navigator.serviceWorker.ready.
 */
export async function ensureServiceWorkerReady(timeoutMs = 8000): Promise<ServiceWorkerRegistration> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    throw new Error('Service workers are not supported in this browser.');
  }

  let reg =
    (await navigator.serviceWorker.getRegistration('/')) ||
    (await navigator.serviceWorker.getRegistration());

  if (!reg) {
    try {
      reg = await navigator.serviceWorker.register('/sw.js', {
        scope: '/',
        updateViaCache: 'none',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Service worker registration failed.';
      throw new Error(`Could not register Campusly service worker (/sw.js): ${msg}`);
    }
  }

  // Trigger an immediate update check if a newer worker is waiting
  if (reg.waiting) {
    reg.waiting.postMessage({ type: 'SKIP_WAITING' });
  }

  if (reg.active) {
    return reg;
  }

  const readyReg = await Promise.race<ServiceWorkerRegistration>([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) =>
      window.setTimeout(
        () =>
          reject(
            new Error(
              'Service worker did not activate in time. Reload the page once and try again.',
            ),
          ),
        timeoutMs,
      ),
    ),
  ]);

  return readyReg;
}

export async function getActivePushSubscription(): Promise<PushSubscription | null> {
  if (!isWebPushSupported()) return null;
  try {
    const reg =
      (await navigator.serviceWorker.getRegistration('/')) ||
      (await navigator.serviceWorker.getRegistration());
    if (!reg) return null;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function getPushDiagnostics(userId?: string | null): Promise<PushDiagnostics> {
  const supported = isWebPushSupported();
  const secureContext = typeof window !== 'undefined' ? window.isSecureContext : false;
  const embedded = isEmbeddedFrame();
  const isIOS = isIOSDevice();
  const isStandalone = isStandaloneDisplayMode();
  const iosNeedsHomeScreen = isIOS && !isStandalone;
  const permission = getBrowserNotificationPermission();
  const vapidKey = getVapidPublicKey();
  const vapidConfigured = vapidKey.length >= 32;

  let serviceWorkerActive = false;
  let serviceWorkerScope: string | null = null;
  let localSub: PushSubscription | null = null;

  if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const reg =
        (await navigator.serviceWorker.getRegistration('/')) ||
        (await navigator.serviceWorker.getRegistration());
      if (reg) {
        serviceWorkerActive = Boolean(reg.active);
        serviceWorkerScope = reg.scope || null;
        if ('pushManager' in reg) {
          localSub = await reg.pushManager.getSubscription();
        }
      }
    } catch {
      // Non-fatal diagnostic error
    }
  }

  const applicationServerKeyMatches = localSub
    ? subscriptionKeyMatchesVapid(localSub, vapidKey)
    : false;

  let serverSync: PushDeviceSyncStatus = {
    totalDevices: 0,
    currentDeviceSynced: false,
    updatedAt: null,
  };

  if (userId) {
    try {
      serverSync = await fetchPushSubscriptionStatus(userId, localSub?.endpoint || null);
    } catch {
      // Non-fatal diagnostic error
    }
  }

  return {
    supported,
    secureContext,
    embedded,
    isIOS,
    isStandalone,
    iosNeedsHomeScreen,
    permission,
    vapidConfigured,
    vapidPublicKeyPrefix: vapidKey.slice(0, 8),
    serviceWorkerActive,
    serviceWorkerScope,
    hasLocalSubscription: Boolean(localSub),
    localEndpointHost: getEndpointHost(localSub?.endpoint),
    applicationServerKeyMatches,
    serverSync,
  };
}

async function subscribeFresh(
  reg: ServiceWorkerRegistration,
  vapidKey: string,
): Promise<PushSubscription> {
  const appServerKey = urlBase64ToUint8Array(vapidKey);
  return reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: appServerKey.buffer as ArrayBuffer,
  });
}

function extractSubscriptionKeys(subscription: PushSubscription): {
  endpoint: string;
  p256dh: string;
  auth: string;
} {
  const json = subscription.toJSON();
  const p256dh =
    json.keys?.p256dh ||
    arrayBufferToBase64Url(subscription.getKey('p256dh')) ||
    arrayBufferToBase64(subscription.getKey('p256dh'));
  const auth =
    json.keys?.auth ||
    arrayBufferToBase64Url(subscription.getKey('auth')) ||
    arrayBufferToBase64(subscription.getKey('auth'));
  return {
    endpoint: subscription.endpoint || '',
    p256dh,
    auth,
  };
}

export async function registerWebPushSubscription(
  userId: string,
  prefs: Pick<NotificationPreferences, 'notifyMessages' | 'notifySocial'>,
  options?: { forceRenew?: boolean },
): Promise<{
  mode: 'web_push' | 'missing_vapid' | 'permission_required' | 'unsupported' | 'error';
  endpoint?: string;
  rotated?: boolean;
  error?: string;
}> {
  if (!isWebPushSupported()) {
    return {
      mode: 'unsupported',
      error: isIOSWithoutStandalone()
        ? 'Add Campusly to your Home Screen (iOS 16.4+) to enable Web Push.'
        : 'This browser does not support Web Push notifications.',
    };
  }
  if (Notification.permission !== 'granted') {
    return {
      mode: 'permission_required',
      error: 'Browser notification permission has not been granted yet.',
    };
  }
  const vapidKey = getVapidPublicKey();
  if (!vapidKey || vapidKey.length < 32) {
    return {
      mode: 'missing_vapid',
      error:
        'VITE_VAPID_PUBLIC_KEY is missing in this frontend build. Add it to your hosting environment variables and redeploy.',
    };
  }

  try {
    const reg = await ensureServiceWorkerReady();
    let subscription = await reg.pushManager.getSubscription();
    let rotated = false;

    // Detect stale subscription created with a different VAPID public key (or explicit forceRenew)
    if (subscription && (options?.forceRenew || !subscriptionKeyMatchesVapid(subscription, vapidKey))) {
      const staleEndpoint = subscription.endpoint;
      await subscription.unsubscribe().catch(() => {});
      if (staleEndpoint) {
        await deletePushSubscriptionFromSupabase(staleEndpoint).catch(() => {});
      }
      subscription = null;
      rotated = true;
    }

    if (!subscription) {
      subscription = await subscribeFresh(reg, vapidKey);
    }

    let keys = extractSubscriptionKeys(subscription);
    if (!keys.endpoint || !keys.p256dh || !keys.auth) {
      return { mode: 'error', error: 'Browser did not return valid Web Push encryption keys.' };
    }

    try {
      await savePushSubscriptionToSupabase({
        userId,
        endpoint: keys.endpoint,
        p256dh: keys.p256dh,
        auth: keys.auth,
        notifyMessages: prefs.notifyMessages,
        notifySocial: prefs.notifySocial,
      });
    } catch (saveErr) {
      // If another Campusly account previously saved this exact browser endpoint,
      // PostgreSQL RLS rejects updating their row. Unsubscribe + re-subscribe to obtain
      // a fresh unique endpoint for the current account.
      const errCode = (saveErr as { code?: string })?.code || '';
      const errMsg = saveErr instanceof Error ? saveErr.message : '';
      const isEndpointOwnershipConflict =
        errCode === '42501' ||
        errCode === '23505' ||
        /row-level security|duplicate key|unique constraint/i.test(errMsg);

      if (!isEndpointOwnershipConflict) {
        throw saveErr;
      }

      await subscription.unsubscribe().catch(() => {});
      subscription = await subscribeFresh(reg, vapidKey);
      rotated = true;
      keys = extractSubscriptionKeys(subscription);
      if (!keys.endpoint || !keys.p256dh || !keys.auth) {
        return { mode: 'error', error: 'Unable to obtain fresh Web Push encryption keys.' };
      }

      await savePushSubscriptionToSupabase({
        userId,
        endpoint: keys.endpoint,
        p256dh: keys.p256dh,
        auth: keys.auth,
        notifyMessages: prefs.notifyMessages,
        notifySocial: prefs.notifySocial,
      });
    }

    return { mode: 'web_push', endpoint: keys.endpoint, rotated };
  } catch (err) {
    return {
      mode: 'error',
      error: err instanceof Error ? err.message : 'Unable to register background push.',
    };
  }
}

export async function unregisterWebPushSubscription(userId?: string): Promise<void> {
  if (!isWebPushSupported()) return;
  try {
    const sub = await getActivePushSubscription();
    if (sub) {
      const endpoint = sub.endpoint;
      await sub.unsubscribe().catch(() => {});
      if (endpoint) {
        await deletePushSubscriptionFromSupabase(endpoint);
      }
    }
    if (userId) {
      // Check whether any other devices remain for this user; only keep global setting aligned
      const status = await fetchPushSubscriptionStatus(userId, null);
      if (status.totalDevices === 0) {
        await setUserGlobalPushSetting(userId, false);
      }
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
  if (item.type === 'call') {
    return prefs.notifyMessages || prefs.notifySocial;
  }
  return prefs.notifySocial;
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
