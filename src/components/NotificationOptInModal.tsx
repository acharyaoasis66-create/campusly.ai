import { useEffect, useState } from 'react';
import { BellRing, ExternalLink, Flame, MessageSquare, RefreshCw, ShieldCheck, X } from 'lucide-react';
import {
  getBlockedNotificationGuidance,
  getBrowserNotificationPermission,
  getPushDiagnostics,
  isEmbeddedFrame,
  registerWebPushSubscription,
  requestBrowserNotificationPermission,
  saveNotificationPreferences,
  subscribePermissionChanges,
  type PushDiagnostics,
} from '../lib/notifications';
import { hapticTap } from '../lib/haptics';

interface NotificationOptInModalProps {
  open: boolean;
  userId: string;
  onDismiss: () => void;
  onEnabled: () => void;
}

export function NotificationOptInModal({
  open,
  userId,
  onDismiss,
  onEnabled,
}: NotificationOptInModalProps) {
  const [permission, setPermission] = useState(getBrowserNotificationPermission());
  const [diag, setDiag] = useState<PushDiagnostics | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const embedded = isEmbeddedFrame();
  const blockedGuidance = getBlockedNotificationGuidance();

  useEffect(() => {
    if (!open) return;
    let active = true;
    setFeedback(null);
    void getPushDiagnostics(userId).then((res) => {
      if (!active) return;
      setDiag(res);
      setPermission(res.permission);
    });
    const unsub = subscribePermissionChanges((next) => {
      setPermission(next);
      void getPushDiagnostics(userId).then((res) => {
        if (active) setDiag(res);
      });
    });
    return () => {
      active = false;
      unsub();
    };
  }, [open, userId]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        e.preventDefault();
        onDismiss();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onDismiss]);

  if (!open) return null;

  const iosNeedsInstall = Boolean(diag?.iosNeedsHomeScreen);
  const isDenied = permission === 'denied';
  const needsResyncOnly = permission === 'granted';

  const handleTurnOn = async () => {
    hapticTap('medium');
    setFeedback(null);

    if (embedded) {
      setFeedback(blockedGuidance.message);
      return;
    }
    if (iosNeedsInstall) {
      setFeedback(blockedGuidance.message);
      return;
    }

    setBusy(true);
    try {
      const nextPerm =
        permission === 'granted' ? 'granted' : await requestBrowserNotificationPermission();
      setPermission(nextPerm);

      if (nextPerm === 'granted') {
        const updatedPrefs = saveNotificationPreferences({
          browserEnabled: true,
          inAppBanners: true,
        });
        const pushRes = await registerWebPushSubscription(userId, updatedPrefs, {
          forceRenew: Boolean(diag?.hasLocalSubscription && !diag?.applicationServerKeyMatches),
        });
        if (pushRes.mode === 'web_push' || pushRes.mode === 'missing_vapid') {
          onEnabled();
          return;
        }
        if (pushRes.mode === 'error' && pushRes.error) {
          setFeedback(pushRes.error);
          return;
        }
        onEnabled();
        return;
      }

      if (nextPerm === 'denied') {
        setFeedback(blockedGuidance.message);
      } else {
        setFeedback('Tap Allow when your browser asks for notification permission.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRecheck = async () => {
    hapticTap('light');
    setFeedback(null);
    const next = await getPushDiagnostics(userId);
    setDiag(next);
    setPermission(next.permission);
    if (next.permission === 'granted') {
      await handleTurnOn();
    } else if (next.permission === 'denied') {
      setFeedback(blockedGuidance.message);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="campusly-notif-optin-title"
      className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-[3px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onDismiss}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-[430px] bg-white dark:bg-[#0E1422] rounded-t-[30px] sm:rounded-[28px] border border-slate-900/10 dark:border-white/12 shadow-2xl px-5 pt-3.5 pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)] sm:p-6 space-y-5 animate-sheet-up sm:campus-modal-enter"
      >
        <div className="sm:hidden w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto" />

        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-[#1A63F5]/12 dark:bg-blue-500/18 text-[#1A63F5] dark:text-blue-400 flex items-center justify-center shrink-0">
              <BellRing className="w-6 h-6" />
            </div>
            <div>
              <h2
                id="campusly-notif-optin-title"
                className="font-display text-lg font-bold text-[#0F172A] dark:text-white leading-tight"
              >
                {isDenied
                  ? 'Turn Notifications Back On'
                  : needsResyncOnly
                    ? 'Reconnect Device Alerts'
                    : 'Turn On Notifications'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Stay synced across web and installed PWA
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close notification prompt"
            className="min-h-[44px] min-w-[44px] -mr-2 -mt-2 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.08] cursor-pointer"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        <div className="space-y-2.5 rounded-2xl bg-[#F5F7FB] dark:bg-[#151D30] border border-slate-900/[0.06] dark:border-white/[0.08] p-3.5">
          <div className="flex items-center gap-2.5 text-xs text-[#0F172A] dark:text-slate-100">
            <span className="w-7 h-7 rounded-xl bg-[#FF5C35]/12 text-[#FF5C35] flex items-center justify-center shrink-0">
              <Flame className="w-4 h-4" />
            </span>
            <span className="font-medium leading-snug">
              Daily Hot Take drops so you can vote before campus consensus locks
            </span>
          </div>
          <div className="flex items-center gap-2.5 text-xs text-[#0F172A] dark:text-slate-100">
            <span className="w-7 h-7 rounded-xl bg-[#1A63F5]/12 text-[#1A63F5] dark:text-blue-400 flex items-center justify-center shrink-0">
              <MessageSquare className="w-4 h-4" />
            </span>
            <span className="font-medium leading-snug">
              Instant DMs, live calls, 1v1 game challenges, and @mentions
            </span>
          </div>
          <div className="flex items-center gap-2.5 text-xs text-[#0F172A] dark:text-slate-100">
            <span className="w-7 h-7 rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </span>
            <span className="font-medium leading-snug">
              Works in the background even when Campusly is closed
            </span>
          </div>
        </div>

        {(feedback || isDenied || iosNeedsInstall || embedded) && (
          <div className="rounded-2xl border border-amber-500/25 bg-amber-500/[0.08] px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
            {feedback || blockedGuidance.message}
          </div>
        )}

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          {blockedGuidance.showOpenFullTab ? (
            <a
              href={typeof window !== 'undefined' ? window.location.href : '/'}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 min-h-[48px] px-4 py-2.5 rounded-2xl campus-btn-primary text-sm font-bold inline-flex items-center justify-center gap-2"
            >
              <span>Open in Full Tab</span>
              <ExternalLink className="w-4 h-4" />
            </a>
          ) : isDenied ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRecheck()}
              className="flex-1 min-h-[48px] px-4 py-2.5 rounded-2xl campus-btn-primary text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
              <span>I Enabled Them — Re-check</span>
            </button>
          ) : !iosNeedsInstall ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleTurnOn()}
              className="flex-1 min-h-[48px] px-4 py-2.5 rounded-2xl campus-btn-primary text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <BellRing className="w-4 h-4" />
              <span>
                {busy
                  ? 'Enabling...'
                  : needsResyncOnly
                    ? 'Sync Notifications'
                    : 'Turn On Notifications'}
              </span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={onDismiss}
            className="min-h-[48px] px-4 py-2.5 rounded-2xl border border-slate-900/10 dark:border-white/12 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer"
          >
            Not now
          </button>
        </div>
      </div>
    </div>
  );
}
