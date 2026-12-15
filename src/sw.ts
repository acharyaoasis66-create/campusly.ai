/// <reference lib="webworker" />
import { clientsClaim } from 'workbox-core';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { ExpirationPlugin } from 'workbox-expiration';
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';
import { registerRoute } from 'workbox-routing';
import { CacheFirst, StaleWhileRevalidate } from 'workbox-strategies';

declare let self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null } | string>;
};

// Activate new service worker versions immediately so background push handlers stay current
self.addEventListener('install', () => {
  void self.skipWaiting();
});

clientsClaim();
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST || []);

// Cache Google Fonts stylesheets & font files
registerRoute(
  ({ url }) => url.origin === 'https://fonts.googleapis.com',
  new CacheFirst({
    cacheName: 'google-fonts-cache',
    plugins: [
      new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  }),
);

registerRoute(
  ({ url }) => url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: 'gstatic-fonts-cache',
    plugins: [
      new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 }),
      new CacheableResponsePlugin({ statuses: [0, 200] }),
    ],
  }),
);

registerRoute(
  ({ url }) => url.origin === 'https://images.unsplash.com',
  new StaleWhileRevalidate({
    cacheName: 'campus-images-cache',
    plugins: [
      new ExpirationPlugin({ maxEntries: 40, maxAgeSeconds: 60 * 60 * 24 * 30 }),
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

function sanitizeAssetUrl(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  return fallback;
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
        const icon = sanitizeAssetUrl(data.icon, '/pwa-192x192.png');
        const badge = sanitizeAssetUrl(data.badge, '/pwa-192x192.png');

        const notificationOptions: NotificationOptions & {
          actions?: Array<{ action: string; title: string }>;
          renotify?: boolean;
          timestamp?: number;
        } = {
          body,
          icon,
          badge,
          tag,
          renotify: true,
          timestamp: typeof data.timestamp === 'number' ? data.timestamp : Date.now(),
          data: {
            url: safeUrl,
            targetType: typeof data.targetType === 'string' ? data.targetType : '',
            targetId: typeof data.targetId === 'string' ? data.targetId : '',
            type: typeof data.type === 'string' ? data.type : '',
          },
          actions:
            data.type === 'message'
              ? [{ action: 'open', title: 'Open chat' }]
              : data.type === 'quest'
                ? [{ action: 'open', title: 'View quest' }]
                : [{ action: 'open', title: 'Open' }],
        };

        await self.registration.showNotification(title, notificationOptions);
      } catch {
        // Browsers require showing a visible notification on push events; show safe fallback
        await self.registration.showNotification('Campusly', {
          body: 'You have a new campus update.',
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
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

// Allow frontend to trigger immediate SW activation when needed
self.addEventListener('message', (event: ExtendableMessageEvent) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    void self.skipWaiting();
  }
});
