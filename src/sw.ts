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

self.skipWaiting();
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
}

// Track recently shown notification tags in memory to prevent duplicate flashes
const recentTags = new Map<string, number>();

function isDuplicateTag(tag: string): boolean {
  const now = Date.now();
  const prev = recentTags.get(tag);
  if (prev && now - prev < 4000) return true;
  recentTags.set(tag, now);
  if (recentTags.size > 40) {
    for (const [k, ts] of recentTags) {
      if (now - ts > 10000) recentTags.delete(k);
    }
  }
  return false;
}

// Background Web Push event — works even when all Campusly tabs are closed
self.addEventListener('push', (event: PushEvent) => {
  event.waitUntil(
    (async () => {
      let data: CampuslyPushPayload = {};
      try {
        if (event.data) {
          data = event.data.json() as CampuslyPushPayload;
        }
      } catch {
        data = {
          title: 'Campusly',
          body: event.data?.text() || 'You have a new campus update.',
        };
      }

      const title = (data.title || 'Campusly').slice(0, 120);
      const body = (data.body || 'Tap to open Campusly.').slice(0, 240);
      const tag = data.tag || data.id || `campusly-${Date.now()}`;

      if (isDuplicateTag(tag)) return;

      // If Campusly is currently focused in the foreground, skip OS popup to avoid duplicate noise
      // (in-app live banners already handle foreground alerts cleanly).
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      const hasFocusedClient = windowClients.some(
        (client) => client.visibilityState === 'visible' && client.focused,
      );
      if (hasFocusedClient && data.type !== 'test') {
        return;
      }

      const safeUrl =
        typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/?route=notifications';

      const notificationOptions: NotificationOptions & {
        actions?: Array<{ action: string; title: string }>;
        renotify?: boolean;
      } = {
        body,
        icon: data.icon || '/pwa-192x192.png',
        badge: data.badge || '/pwa-192x192.png',
        tag,
        renotify: true,
        data: {
          url: safeUrl,
          targetType: data.targetType || '',
          targetId: data.targetId || '',
          type: data.type || '',
        },
        actions:
          data.type === 'message'
            ? [{ action: 'open', title: 'Open chat' }]
            : [{ action: 'open', title: 'View' }],
      };

      await self.registration.showNotification(title, notificationOptions);
    })(),
  );
});

// Notification click — focus existing Campusly tab and navigate, or open a new window
self.addEventListener('notificationclick', (event: NotificationEvent) => {
  event.notification.close();

  const notifData = (event.notification.data || {}) as {
    url?: string;
    targetType?: string;
    targetId?: string;
    type?: string;
  };

  const targetPath =
    typeof notifData.url === 'string' && notifData.url.startsWith('/')
      ? notifData.url
      : '/?route=notifications';

  event.waitUntil(
    (async () => {
      const targetAbsolute = new URL(targetPath, self.location.origin).href;
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });

      for (const client of windowClients) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          await client.focus();
          client.postMessage({
            type: 'CAMPUSLY_NOTIFICATION_NAVIGATE',
            url: targetPath,
            targetType: notifData.targetType || '',
            targetId: notifData.targetId || '',
          });
          return;
        }
      }

      if (self.clients.openWindow) {
        await self.clients.openWindow(targetAbsolute);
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
