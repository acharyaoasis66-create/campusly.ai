import { registerSW } from 'virtual:pwa-register';

const SW_RELOAD_COOLDOWN_MS = 25_000;
const SW_RELOAD_META_KEY = 'campusly_pwa_reload_meta_v1';
const UPDATE_CHECK_INTERVAL_MS = 90 * 1000;
const UPDATE_CHECK_THROTTLE_MS = 5_000;

interface VersionManifest {
  buildId?: string;
  builtAt?: string;
}

let reloadTriggered = false;
let initialized = false;
let lastCheckTimestamp = 0;
let activeRegistration: ServiceWorkerRegistration | null = null;
let hadInitialController = false;

export function getCurrentBuildId(): string {
  return typeof __APP_BUILD_ID__ !== 'undefined' ? __APP_BUILD_ID__ : 'dev';
}

async function purgePagesCache(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    if (navigator.serviceWorker?.controller) {
      navigator.serviceWorker.controller.postMessage({ type: 'PURGE_PAGES_CACHE' });
    }
    if ('caches' in window) {
      await Promise.all([
        window.caches.delete('campus-pages-v1'),
        window.caches.delete('campus-pages-v2'),
      ]);
    }
  } catch {
    // Ignore cache storage restrictions
  }
}

function canReloadNow(targetBuildId?: string): boolean {
  if (typeof window === 'undefined' || reloadTriggered) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;

  try {
    const raw = window.sessionStorage.getItem(SW_RELOAD_META_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { at?: number; targetBuildId?: string };
      const elapsed = Date.now() - (parsed.at || 0);
      if (elapsed < SW_RELOAD_COOLDOWN_MS) {
        return false;
      }
      if (targetBuildId && parsed.targetBuildId === targetBuildId && elapsed < 120_000) {
        return false;
      }
    }
    window.sessionStorage.setItem(
      SW_RELOAD_META_KEY,
      JSON.stringify({ at: Date.now(), targetBuildId: targetBuildId || 'sw' }),
    );
  } catch {
    // Restricted WebViews may block sessionStorage; in-memory guard still protects
  }

  return true;
}

export async function safeReloadForUpdate(targetBuildId?: string): Promise<boolean> {
  if (!canReloadNow(targetBuildId)) return false;
  reloadTriggered = true;
  await purgePagesCache();
  window.location.reload();
  return true;
}

async function promoteWaitingWorker(reg: ServiceWorkerRegistration | null): Promise<void> {
  if (!reg) return;
  if (reg.waiting) {
    reg.waiting.postMessage({ type: 'SKIP_WAITING' });
  }
}

async function fetchRemoteBuildId(): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as VersionManifest;
    return typeof data.buildId === 'string' && data.buildId.trim() ? data.buildId.trim() : null;
  } catch {
    return null;
  }
}

export async function checkForPwaUpdateNow(
  options?: { force?: boolean },
): Promise<'updated' | 'up-to-date' | 'offline' | 'error'> {
  if (typeof window === 'undefined') return 'up-to-date';
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'offline';

  const now = Date.now();
  if (!options?.force && now - lastCheckTimestamp < UPDATE_CHECK_THROTTLE_MS) {
    return 'up-to-date';
  }
  lastCheckTimestamp = now;

  try {
    // 1. Trigger browser SW script byte-comparison with updateViaCache: 'none'
    if ('serviceWorker' in navigator) {
      const reg =
        activeRegistration ||
        (await navigator.serviceWorker.getRegistration('/')) ||
        (await navigator.serviceWorker.getRegistration()) ||
        null;
      if (reg) {
        activeRegistration = reg;
        await reg.update().catch(() => {});
        await promoteWaitingWorker(reg);
      }
    }

    // 2. Compare server /version.json buildId against currently executing JS bundle
    const currentId = getCurrentBuildId();
    const remoteId = await fetchRemoteBuildId();
    if (remoteId && currentId !== 'dev' && remoteId !== currentId) {
      const reloaded = await safeReloadForUpdate(remoteId);
      return reloaded ? 'updated' : 'up-to-date';
    }

    return 'up-to-date';
  } catch {
    return 'error';
  }
}

export function initPwaAutoUpdater(): void {
  if (typeof window === 'undefined' || initialized) return;
  initialized = true;

  // Recover gracefully if an open production PWA tries to lazy-load a route chunk deleted in a new deploy
  window.addEventListener('vite:preloadError', (event) => {
    if (getCurrentBuildId() === 'dev') return;
    event.preventDefault();
    void safeReloadForUpdate('chunk-preload');
  });

  if ('serviceWorker' in navigator) {
    hadInitialController = Boolean(navigator.serviceWorker.controller);

    // Explicitly pre-register with updateViaCache: 'none' in production only
    // (in dev mode /sw.js falls back to index.html text/html and fails registration)
    if (import.meta.env.PROD) {
      void navigator.serviceWorker
        .register('/sw.js', {
          scope: '/',
          updateViaCache: 'none',
        })
        .then((reg) => {
          activeRegistration = reg;
          void promoteWaitingWorker(reg);
        })
        .catch(() => {});
    }

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadInitialController) {
        void safeReloadForUpdate('sw-controllerchange');
      }
    });

    navigator.serviceWorker.addEventListener('message', (event: MessageEvent) => {
      const data = event.data as { type?: string } | null;
      if (data?.type === 'CAMPUSLY_SW_ACTIVATED' && hadInitialController) {
        void checkForPwaUpdateNow({ force: true });
      }
    });

    if (import.meta.env.PROD) {
      registerSW({
        immediate: true,
        onNeedReload() {
          if (hadInitialController) {
            void safeReloadForUpdate('sw-need-reload');
          }
        },
        onRegisteredSW(swUrl, registration) {
          if (!registration) return;
          activeRegistration = registration;

          void navigator.serviceWorker
            .register(swUrl, {
              scope: registration.scope || '/',
              updateViaCache: 'none',
            })
            .catch(() => {});

          void promoteWaitingWorker(registration);

        registration.addEventListener('updatefound', () => {
          const installing = registration.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              void promoteWaitingWorker(registration);
            }
          });
        });

        void checkForPwaUpdateNow({ force: true });
      },
        onRegisterError(err) {
          console.warn('Service worker registration skipped:', err);
        },
      });
    }
  }

  // Immediate check + fast resume checks for standalone iOS/Android PWAs & desktop tabs
  void checkForPwaUpdateNow();
  window.setInterval(() => {
    void checkForPwaUpdateNow();
  }, UPDATE_CHECK_INTERVAL_MS);

  window.addEventListener('focus', () => {
    void checkForPwaUpdateNow();
  });
  window.addEventListener('online', () => {
    void checkForPwaUpdateNow({ force: true });
  });
  window.addEventListener('pageshow', (event) => {
    // pageshow fires on iOS/Android standalone PWA resume & bfcache restores
    void checkForPwaUpdateNow({ force: Boolean(event.persisted) });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void checkForPwaUpdateNow();
    }
  });
}
