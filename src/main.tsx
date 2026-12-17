import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

const SW_RELOAD_COOLDOWN_MS = 20_000;
const SW_RELOAD_KEY = 'campusly_sw_last_reload_at';
const SW_UPDATE_INTERVAL_MS = 10 * 60 * 1000;
const SW_UPDATE_THROTTLE_MS = 30_000;

let swReloadTriggered = false;

function safeReloadForUpdate() {
  if (typeof window === 'undefined' || swReloadTriggered) return;

  try {
    const rawLast = window.sessionStorage.getItem(SW_RELOAD_KEY);
    const lastReloadAt = rawLast ? Number(rawLast) : 0;
    if (Number.isFinite(lastReloadAt) && Date.now() - lastReloadAt < SW_RELOAD_COOLDOWN_MS) {
      return;
    }
    window.sessionStorage.setItem(SW_RELOAD_KEY, String(Date.now()));
  } catch {
    // Restricted embedded WebViews may block sessionStorage; in-memory guard still protects this runtime
  }

  swReloadTriggered = true;
  window.location.reload();
}

// Recover gracefully if an active session tries to lazy-load an older hashed chunk after deploy
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    safeReloadForUpdate();
  });
}

// Register custom Workbox + Web Push service worker with deterministic update lifecycle
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  // Capture whether an active controller already existed before registration
  // so first-time installs never trigger a reload, while updates refresh safely once.
  const hadInitialController = Boolean(navigator.serviceWorker.controller);

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadInitialController) {
      safeReloadForUpdate();
    }
  });

  registerSW({
    immediate: true,
    onNeedReload() {
      if (hadInitialController) {
        safeReloadForUpdate();
      }
    },
    onRegisteredSW(swUrl, registration) {
      if (!registration) return;

      // Ensure HTTP cache is bypassed whenever checking /sw.js
      void navigator.serviceWorker
        .register(swUrl, {
          scope: registration.scope || '/',
          updateViaCache: 'none',
        })
        .catch(() => {});

      const promoteWaitingWorker = (reg: ServiceWorkerRegistration) => {
        if (reg.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
      };

      promoteWaitingWorker(registration);

      registration.addEventListener('updatefound', () => {
        const installing = registration.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) {
            promoteWaitingWorker(registration);
          }
        });
      });

      let lastCheckAt = 0;
      const checkForUpdate = () => {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
        const now = Date.now();
        if (now - lastCheckAt < SW_UPDATE_THROTTLE_MS) return;
        lastCheckAt = now;
        registration
          .update()
          .then(() => promoteWaitingWorker(registration))
          .catch(() => {});
      };

      // Check immediately, periodically, and whenever the user returns to the tab / WebView
      checkForUpdate();
      window.setInterval(checkForUpdate, SW_UPDATE_INTERVAL_MS);
      window.addEventListener('focus', checkForUpdate);
      window.addEventListener('online', checkForUpdate);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          checkForUpdate();
        }
      });
    },
    onRegisterError(err) {
      console.warn('Service worker registration skipped:', err);
    },
  });
}

createRoot(document.getElementById('root')!).render(<App />);
