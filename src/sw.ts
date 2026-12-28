/// <reference lib="webworker" />
import { cacheNames, clientsClaim } from 'workbox-core';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { ExpirationPlugin } from 'workbox-expiration';
import { cleanupOutdatedCaches, matchPrecache, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst, NetworkOnly, StaleWhileRevalidate } from 'workbox-strategies';

declare let self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null } | string>;
};

const PAGES_CACHE = 'campus-pages-v2';
const ASSETS_CACHE = 'campus-assets-v1';
const MANIFEST_CACHE = 'campus-manifest-v1';
const GOOGLE_FONTS_CACHE = 'google-fonts-cache';
const GSTATIC_FONTS_CACHE = 'gstatic-fonts-cache';
const UNSPLASH_IMAGES_CACHE = 'campus-images-cache';
const SUPABASE_MEDIA_CACHE = 'campus-storage-media-v1';
const LOCAL_ASSETS_CACHE = 'campus-local-assets-v2';

const ACTIVE_RUNTIME_CACHES = new Set([
  PAGES_CACHE,
  ASSETS_CACHE,
  MANIFEST_CACHE,
  GOOGLE_FONTS_CACHE,
  GSTATIC_FONTS_CACHE,
  UNSPLASH_IMAGES_CACHE,
  SUPABASE_MEDIA_CACHE,
  LOCAL_ASSETS_CACHE,
]);

// Activate new service worker versions immediately so app updates and background push stay current
self.addEventListener('install', (event: ExtendableEvent) => {
  event.waitUntil(self.skipWaiting());
});

clientsClaim();
cleanupOutdatedCaches();

// Clean up obsolete caches and stale cached HTML whenever a new service worker activates
self.addEventListener('activate', (event: ExtendableEvent) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.map((key) => {
          // Keep current Workbox precache and active runtime caches;
          // purge pages cache on activation so post-deploy navigations never serve previous HTML
          if (key === PAGES_CACHE || (key !== cacheNames.precache && !ACTIVE_RUNTIME_CACHES.has(key))) {
            return caches.delete(key);
          }
          return Promise.resolve(false);
        }),
      );
      await self.clients.claim();
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      for (const client of windowClients) {
        if (client.url.startsWith(self.location.origin)) {
          client.postMessage({ type: 'CAMPUSLY_SW_ACTIVATED' });
        }
      }
    })(),
  );
});

// 1. HTML / App Shell Navigations: ALWAYS try network first with no-store so returning users
//    and installed PWAs / in-app browsers receive the latest deployment immediately,
//    falling back to precached index.html only when offline.
const navigationStrategy = new NetworkFirst({
  cacheName: PAGES_CACHE,
  networkTimeoutSeconds: 6,
  fetchOptions: {
    cache: 'no-store',
  },
  plugins: [
    new CacheableResponsePlugin({ statuses: [200] }),
    {
      handlerDidError: async () => {
        return (
          (await matchPrecache('/index.html')) ||
          (await matchPrecache('index.html')) ||
          Response.error()
        );
      },
    },
  ],
});

registerRoute(
  new NavigationRoute(navigationStrategy, {
    denylist: [/^\/api\//, /^\/sw\.js$/, /^\/manifest\.webmanifest$/, /^\/version\.json$/],
  }),
);

// 2. Build Version Check & Manifest: never cache /version.json; NetworkFirst for manifest
registerRoute(
  ({ url }) => url.origin === self.location.origin && url.pathname === '/version.json',
  new NetworkOnly(),
);

registerRoute(
  ({ url }) => url.origin === self.location.origin && url.pathname === '/manifest.webmanifest',
  new NetworkFirst({
    cacheName: MANIFEST_CACHE,
    networkTimeoutSeconds: 4,
    fetchOptions: {
      cache: 'no-cache',
    },
    plugins: [new CacheableResponsePlugin({ statuses: [200] })],
  }),
);

// 3. Authenticated & User-Specific API Requests: NEVER cache in Service Worker Cache Storage
registerRoute(
  ({ url }) =>
    (url.origin === self.location.origin && url.pathname.startsWith('/api/')) ||
    (url.hostname.endsWith('.supabase.co') && !url.pathname.startsWith('/storage/v1/object/public/')),
  new NetworkOnly(),
);

// 4. Precache only stable shell assets (never ephemeral hashed /assets/*.js chunks that 404 on deploy skew)
const safePrecacheManifest = (self.__WB_MANIFEST || []).filter((entry) => {
  const url = typeof entry === 'string' ? entry : entry.url;
  return !/^\/?assets\/.+\.(js|css)$/.test(url);
});
precacheAndRoute(safePrecacheManifest);

// 4b. Runtime-cache content-hashed Vite /assets/* bundles safely (only HTTP 200 responses are cached)
registerRoute(
  ({ url }) => url.origin === self.location.origin && url.pathname.startsWith('/assets/'),
  new CacheFirst({
    cacheName: ASSETS_CACHE,
    plugins: [
      new CacheableResponsePlugin({ statuses: [200] }),
      new ExpirationPlugin({ maxEntries: 120, maxAgeSeconds: 60 * 60 * 24 * 30 }),
    ],
  }),
);

// 5. Cache Google Fonts stylesheets & font files
registerRoute(
  ({ url }) => url.origin === 'https://fonts.googleapis.com',
  new CacheFirst({
    cacheName: GOOGLE_FONTS_CACHE,
    plugins: [
      new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  }),
);

registerRoute(
  ({ url }) => url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: GSTATIC_FONTS_CACHE,
    plugins: [
      new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  }),
);

registerRoute(
  ({ url }) => url.origin === 'https://images.unsplash.com',
  new StaleWhileRevalidate({
    cacheName: UNSPLASH_IMAGES_CACHE,
    plugins: [
      new ExpirationPlugin({ maxEntries: 40, maxAgeSeconds: 60 * 60 * 24 * 30 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  }),
);

// Cache Supabase Storage public avatars & post photos for instant mobile scrolling
registerRoute(
  ({ url, request }) =>
    request.destination === 'image' &&
    url.hostname.endsWith('.supabase.co') &&
    url.pathname.startsWith('/storage/v1/object/public/'),
  new StaleWhileRevalidate({
    cacheName: SUPABASE_MEDIA_CACHE,
    plugins: [
      new ExpirationPlugin({ maxEntries: 120, maxAgeSeconds: 60 * 60 * 24 * 14 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  }),
);

// Cache local Campusly photography assets with StaleWhileRevalidate so updates propagate safely
registerRoute(
  ({ url, request }) =>
    request.destination === 'image' &&
    url.origin === self.location.origin &&
    url.pathname.startsWith('/src/assets/'),
  new StaleWhileRevalidate({
    cacheName: LOCAL_ASSETS_CACHE,
    plugins: [
      new ExpirationPlugin({ maxEntries: 24, maxAgeSeconds: 60 * 60 * 24 * 30 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  }),
);

interface CampuslyPushPayload {
  id?: string;
  title?: string;
  body?: string;
  tag?: string;
  url?: string;
  targetType?: string;
  targetId?: string;
  type?: string;
  avatarUrl?: string;
  icon?: string;
  badge?: string;
  timestamp?: number;
}

// Track recently displayed notification tags briefly to prevent rapid duplicate flashes
const recentTags = new Map<string, number>();

function isDuplicateTag(tag: string): boolean {
  const now = Date.now();
  const prev = recentTags.get(tag);
  if (prev && now - prev < 2500) return true;
  recentTags.set(tag, now);
  if (recentTags.size > 50) {
    for (const [k, ts] of recentTags) {
      if (now - ts > 10000) recentTags.delete(k);
    }
  }
  return false;
}

function sanitizeInternalUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '/?route=notifications';
  const trimmed = raw.trim();
  // Only allow safe root-relative Campusly paths (reject protocol-relative "//..." and external URLs)
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  return '/?route=notifications';
}

function toAbsoluteAppUrl(path: string): string {
  return new URL(path, self.location.origin).href;
}

function sanitizeAssetUrl(raw: unknown, fallbackPath: string): string {
  const fallback = toAbsoluteAppUrl(fallbackPath);
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return toAbsoluteAppUrl(trimmed);
  }
  return fallback;
}

function sanitizeIconUrl(raw: unknown, fallbackPath: string): string {
  const fallback = toAbsoluteAppUrl(fallbackPath);
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1024) return fallback;

  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return toAbsoluteAppUrl(trimmed);
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return fallback;
    if (parsed.username || parsed.password) return fallback;
    return parsed.href;
  } catch {
    return fallback;
  }
}

async function resolveReachableIconUrl(candidateUrl: string, fallbackUrl: string): Promise<string> {
  if (candidateUrl === fallbackUrl) return fallbackUrl;
  try {
    const parsed = new URL(candidateUrl);
    const isSupabasePublicStorage =
      parsed.hostname.endsWith('.supabase.co') &&
      parsed.pathname.startsWith('/storage/v1/object/public/');
    const isSameOrigin = parsed.origin === self.location.origin;

    // Only preflight-check CORS-friendly public storage or same-origin URLs so
    // third-party OAuth avatar CDNs are never rejected due to CORS headers.
    if (!isSupabasePublicStorage && !isSameOrigin) {
      return candidateUrl;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    try {
      const res = await fetch(candidateUrl, {
        method: 'HEAD',
        mode: 'cors',
        cache: 'force-cache',
        signal: controller.signal,
      });
      if (res.status === 404 || res.status === 410) return fallbackUrl;
      return candidateUrl;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // On timeout, CORS quirk, or network hiccup, still pass the validated URL so OS can load it directly
    return candidateUrl;
  }
}

function parsePushPayload(event: PushEvent): CampuslyPushPayload {
  if (!event.data) {
    return {
      title: 'Campusly',
      body: 'You have a new campus notification.',
    };
  }
  try {
    const parsed = event.data.json();
    if (parsed && typeof parsed === 'object') {
      return parsed as CampuslyPushPayload;
    }
  } catch {
    // Fall through to plain-text parsing
  }
  try {
    const text = event.data.text()?.trim();
    if (text) {
      return {
        title: 'Campusly',
        body: text,
      };
    }
  } catch {
    // Ignore unreadable payload
  }
  return {
    title: 'Campusly',
    body: 'You have a new campus notification.',
  };
}

// Background Web Push event — runs independently of React even when all tabs/windows are closed
self.addEventListener('push', (event: PushEvent) => {
  event.waitUntil(
    (async () => {
      try {
        const data = parsePushPayload(event);
        const title = String(data.title || 'Campusly').trim().slice(0, 120) || 'Campusly';
        const body =
          String(data.body || 'Tap to open Campusly.').trim().slice(0, 240) ||
          'Tap to open Campusly.';
        const tag = String(data.tag || data.id || `campusly-${Date.now()}`).slice(0, 120);

        if (isDuplicateTag(tag)) return;

        const safeUrl = sanitizeInternalUrl(data.url);
        const fallbackIcon = toAbsoluteAppUrl('/pwa-192x192.png');
        const candidateIcon = sanitizeIconUrl(data.avatarUrl || data.icon, '/pwa-192x192.png');
        const icon = await resolveReachableIconUrl(candidateIcon, fallbackIcon);
        const badge = sanitizeAssetUrl(data.badge, '/notification-badge.png');

        const isIncomingCall =
          data.type === 'call' && !/^missed\b/i.test(title);

        const notificationOptions: NotificationOptions & {
          actions?: Array<{ action: string; title: string }>;
          renotify?: boolean;
          timestamp?: number;
          vibrate?: number[];
        } = {
          body,
          icon,
          badge,
          tag,
          renotify: true,
          requireInteraction: isIncomingCall,
          ...(isIncomingCall ? { vibrate: [300, 150, 300, 150, 450] } : {}),
          timestamp: typeof data.timestamp === 'number' ? data.timestamp : Date.now(),
          data: {
            url: safeUrl,
            targetType: typeof data.targetType === 'string' ? data.targetType : '',
            targetId: typeof data.targetId === 'string' ? data.targetId : '',
            type: typeof data.type === 'string' ? data.type : '',
          },
          actions: isIncomingCall
            ? [{ action: 'open', title: 'Answer' }]
            : data.type === 'message'
              ? [{ action: 'open', title: 'Open chat' }]
              : data.type === 'quest'
                ? [{ action: 'open', title: 'View quest' }]
                : data.type === 'arena'
                  ? [{ action: 'open', title: 'Vote Hot Take' }]
                  : [{ action: 'open', title: 'Open' }],
        };

        await self.registration.showNotification(title, notificationOptions);
      } catch {
        // Browsers require showing a visible notification on push events; show safe fallback
        await self.registration.showNotification('Campusly', {
          body: 'You have a new campus update.',
          icon: toAbsoluteAppUrl('/pwa-192x192.png'),
          badge: toAbsoluteAppUrl('/notification-badge.png'),
          tag: `campusly-fallback-${Date.now()}`,
          data: { url: '/?route=notifications' },
        });
      }
    })(),
  );
});

// Notification click — focus existing Campusly window and route, or open a new window
self.addEventListener('notificationclick', (event: NotificationEvent) => {
  event.notification.close();

  const notifData = (event.notification.data || {}) as {
    url?: string;
    targetType?: string;
    targetId?: string;
    type?: string;
  };

  const targetPath = sanitizeInternalUrl(notifData.url);

  event.waitUntil(
    (async () => {
      const targetAbsolute = new URL(targetPath, self.location.origin).href;
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });

      for (const client of windowClients) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          try {
            await client.focus();
            client.postMessage({
              type: 'CAMPUSLY_NOTIFICATION_NAVIGATE',
              url: targetPath,
              targetType: notifData.targetType || '',
              targetId: notifData.targetId || '',
              notifType: notifData.type || '',
            });
            return;
          } catch {
            // If focusing fails, fall through to opening a new window
          }
        }
      }

      if (self.clients.openWindow) {
        await self.clients.openWindow(targetAbsolute);
      }
    })(),
  );
});

// Handle browser-initiated push subscription key rotations cleanly
self.addEventListener('pushsubscriptionchange', (rawEvent: Event) => {
  const event = rawEvent as ExtendableEvent & {
    oldSubscription?: PushSubscription | null;
    newSubscription?: PushSubscription | null;
  };

  event.waitUntil(
    (async () => {
      try {
        let nextSub = event.newSubscription || null;
        if (!nextSub && event.oldSubscription?.options?.applicationServerKey) {
          nextSub = await self.registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: event.oldSubscription.options.applicationServerKey,
          });
        }
        const windowClients = await self.clients.matchAll({
          type: 'window',
          includeUncontrolled: true,
        });
        for (const client of windowClients) {
          if (client.url.startsWith(self.location.origin)) {
            client.postMessage({
              type: 'CAMPUSLY_PUSH_SUBSCRIPTION_CHANGED',
              oldEndpoint: event.oldSubscription?.endpoint || '',
              newEndpoint: nextSub?.endpoint || '',
            });
          }
        }
      } catch {
        // Subscription will be re-synced automatically on next app launch
      }
    })(),
  );
});

// Allow frontend to trigger immediate SW activation or HTML cache purge on deploy detection
self.addEventListener('message', (event: ExtendableMessageEvent) => {
  if (!event.data || typeof event.data !== 'object') return;
  if (event.data.type === 'SKIP_WAITING') {
    event.waitUntil(self.skipWaiting());
  } else if (event.data.type === 'PURGE_PAGES_CACHE') {
    event.waitUntil(caches.delete(PAGES_CACHE));
  }
});
