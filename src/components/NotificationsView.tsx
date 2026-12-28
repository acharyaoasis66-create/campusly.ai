import { useEffect, useState } from 'react';
import { AtSign, Bell, BellRing, Check, CheckCheck, EyeOff, ExternalLink, Flame, Gamepad2, PackageSearch, RefreshCw, Send, ShieldCheck } from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { formatRelativeTime } from '../lib/constants';
import {
  getBlockedNotificationGuidance,
  getBrowserNotificationPermission,
  getPushDiagnostics,
  getVapidPublicKeyPrefix,
  isEmbeddedFrame,
  registerWebPushSubscription,
  requestBrowserNotificationPermission,
  saveNotificationPreferences,
  subscribePermissionChanges,
  unregisterWebPushSubscription,
  type PushDiagnostics,
} from '../lib/notifications';
import {
  invokeBackgroundTestPush,
  markAllNotificationsRead,
  markNotificationRead,
} from '../services/campuslyService';
import type { NotificationItem } from '../types/campusly';
import { Avatar } from './Avatar';
import { CollapsibleListItem } from './CollapsibleListItem';
import { SwipeActionRow } from './SwipeActionRow';

interface NotificationsViewProps {
  notifications: NotificationItem[];
  onNavigateTarget: (item: NotificationItem) => void;
}

export function NotificationsView({ notifications, onNavigateTarget }: NotificationsViewProps) {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const [permission, setPermission] = useState(getBrowserNotificationPermission());
  const [pushDiag, setPushDiag] = useState<PushDiagnostics | null>(null);
  const [busyPush, setBusyPush] = useState(false);
  const [testingPush, setTestingPush] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<{
    tone: 'ok' | 'warn' | 'err';
    text: string;
  } | null>(null);
  const embedded = isEmbeddedFrame();
  const blockedGuidance = getBlockedNotificationGuidance();

  const refreshDiagnostics = async (uid?: string | null) => {
    const diag = await getPushDiagnostics(uid);
    setPushDiag(diag);
    setPermission(diag.permission);
  };

  useEffect(() => {
    void refreshDiagnostics(profile?.uid);

    const onSync = () => {
      void refreshDiagnostics(profile?.uid);
    };
    window.addEventListener('campusly:notif-prefs-changed', onSync);
    window.addEventListener('campusly:push-sub-rotated', onSync);
    const unsubscribePerm = subscribePermissionChanges((nextPerm) => {
      setPermission(nextPerm);
      void refreshDiagnostics(profile?.uid);
    });
    return () => {
      window.removeEventListener('campusly:notif-prefs-changed', onSync);
      window.removeEventListener('campusly:push-sub-rotated', onSync);
      unsubscribePerm();
    };
  }, [profile?.uid]);

  const handleEnableDeviceAlerts = async (forceRenew = false) => {
    if (!profile) return;
    setStatusFeedback(null);
    if (embedded) {
      setStatusFeedback({ tone: 'warn', text: blockedGuidance.message });
      return;
    }
    setBusyPush(true);
    try {
      const result = await requestBrowserNotificationPermission();
      setPermission(result);
      if (result === 'granted') {
        const updated = saveNotificationPreferences({ browserEnabled: true });
        const pushRes = await registerWebPushSubscription(profile.uid, updated, { forceRenew });
        await refreshDiagnostics(profile.uid);
        if (pushRes.mode === 'web_push') {
          setStatusFeedback({
            tone: 'ok',
            text: 'Background Web Push active and synced on this device. Tap Send test push to verify OS delivery.',
          });
        } else {
          setStatusFeedback({
            tone: 'err',
            text:
              pushRes.error ||
              'Unable to register background push subscription. Check VITE_VAPID_PUBLIC_KEY and service worker status.',
          });
        }
      } else if (result === 'denied') {
        setStatusFeedback({ tone: 'warn', text: blockedGuidance.message });
        await refreshDiagnostics(profile.uid);
      } else if (result === 'unsupported') {
        setStatusFeedback({
          tone: 'warn',
          text: 'This browser does not support Web Push—in-app live banners remain active.',
        });
        await refreshDiagnostics(profile.uid);
      }
    } finally {
      setBusyPush(false);
    }
  };

  const handleDisableDeviceAlerts = async () => {
    if (!profile) return;
    setStatusFeedback(null);
    setBusyPush(true);
    try {
      saveNotificationPreferences({ browserEnabled: false });
      await unregisterWebPushSubscription(profile.uid);
      await refreshDiagnostics(profile.uid);
      setStatusFeedback({
        tone: 'ok',
        text: 'Background push disabled on this device.',
      });
    } finally {
      setBusyPush(false);
    }
  };

  const handleRecheckPermission = async () => {
    setStatusFeedback(null);
    await refreshDiagnostics(profile?.uid);
    const current = getBrowserNotificationPermission();
    if (current === 'granted') {
      await handleEnableDeviceAlerts(false);
    } else if (current === 'denied') {
      setStatusFeedback({ tone: 'warn', text: blockedGuidance.message });
    }
  };

  const handleSendTest = async () => {
    if (!profile) return;
    setStatusFeedback(null);
    setTestingPush(true);
    try {
      const res = await invokeBackgroundTestPush();
      await refreshDiagnostics(profile.uid);

      const localPrefix = getVapidPublicKeyPrefix();
      if (res.vapidPublicKeyPrefix && localPrefix && res.vapidPublicKeyPrefix !== localPrefix) {
        setStatusFeedback({
          tone: 'err',
          text: 'VAPID public key mismatch between frontend build and Edge Function. Update VITE_VAPID_PUBLIC_KEY, redeploy, and re-enable notifications.',
        });
        return;
      }

      if (res.subscriptionsFound === 0) {
        setStatusFeedback({
          tone: 'warn',
          text: 'No push subscription is saved on the server yet. Click Enable push first.',
        });
        return;
      }

      if (res.sent > 0 && res.failed === 0) {
        setStatusFeedback({
          tone: 'ok',
          text: `Real Web Push accepted by push provider for ${res.sent} device${res.sent === 1 ? '' : 's'}.`,
        });
      } else {
        const firstFailure = (res.results || []).find((r) => !r.ok);
        setStatusFeedback({
          tone: 'err',
          text:
            firstFailure?.reason ||
            res.message ||
            `Delivery failed for ${res.failed} device(s). Try re-syncing push.`,
        });
      }
    } catch (err) {
      setStatusFeedback({
        tone: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Unable to reach send-push-notification Edge Function.',
      });
    } finally {
      setTestingPush(false);
    }
  };

  const activeNotifications = notifications.filter((n) => !dismissedIds.includes(n.id));
  const unreadIds = activeNotifications.filter((n) => !n.isRead).map((n) => n.id);
  const visible =
    filter === 'unread'
      ? activeNotifications.filter((n) => !n.isRead)
      : activeNotifications;

  const dismissNotification = (item: NotificationItem) => {
    setDismissedIds((prev) => (prev.includes(item.id) ? prev : [...prev, item.id]));
    if (!item.isRead) {
      void markNotificationRead(item.id).catch(() => {});
    }
    showToast({
      id: `dismiss-notif-${item.id}`,
      title: 'Notification dismissed',
      action: {
        label: 'Undo',
        onClick: () => {
          setDismissedIds((prev) => prev.filter((id) => id !== item.id));
        },
      },
    });
  };

  const isFullySynced = Boolean(
    permission === 'granted' &&
      pushDiag?.hasLocalSubscription &&
      pushDiag?.applicationServerKeyMatches &&
      pushDiag?.serverSync.currentDeviceSynced,
  );
  const showBlockedState =
    !isFullySynced && (embedded || Boolean(pushDiag?.iosNeedsHomeScreen) || permission === 'denied');

  return (
    <div className="space-y-4 animate-campus-fade">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-[30px] font-bold text-[#0F172A] dark:text-white tracking-tight leading-tight">
            Notifications
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Live updates for @mentions, followers, reactions, stories, quests, comments, and messages.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center p-1 bg-[#EEF1F7] dark:bg-[#101522] rounded-2xl border border-slate-900/[0.05] dark:border-white/[0.07]">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`min-h-[42px] sm:min-h-[36px] px-3.5 py-1.5 text-xs font-semibold rounded-xl transition-all cursor-pointer ${
                filter === 'all'
                  ? 'bg-white dark:bg-[#1A2236] text-[#0F172A] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setFilter('unread')}
              className={`min-h-[42px] sm:min-h-[36px] px-3.5 py-1.5 text-xs font-semibold rounded-xl tabular-nums transition-all cursor-pointer ${
                filter === 'unread'
                  ? 'bg-white dark:bg-[#1A2236] text-[#0F172A] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
              }`}
            >
              Unread ({unreadIds.length})
            </button>
          </div>

          {unreadIds.length > 0 && (
            <button
              type="button"
              onClick={() => {
                void markAllNotificationsRead(unreadIds).catch(() => {});
                showToast({
                  id: 'notif-all-read',
                  title: 'All notifications marked as read',
                  tone: 'success',
                });
              }}
              className="min-h-[44px] sm:min-h-[40px] px-3.5 py-1.5 rounded-2xl border border-slate-900/[0.08] dark:border-white/[0.09] bg-white/90 dark:bg-[#101522] hover:bg-slate-50 dark:hover:bg-white/5 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <CheckCheck className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>Mark all read</span>
            </button>
          )}
        </div>
      </div>

      {/* Background Web Push Status & Controls Card */}
      <div className="campus-card rounded-[26px] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
              isFullySynced
                ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                : 'bg-indigo-500/12 text-indigo-600 dark:text-indigo-400'
            }`}
          >
            {isFullySynced ? <ShieldCheck className="w-5 h-5" /> : <BellRing className="w-4 h-4" />}
          </div>
          <div className="min-w-0 space-y-0.5">
            <p className="text-sm font-semibold text-[#0F172A] dark:text-white">
              {isFullySynced
                ? `Background push active (${pushDiag?.serverSync.totalDevices || 1} device${(pushDiag?.serverSync.totalDevices || 1) === 1 ? '' : 's'})`
                : showBlockedState
                  ? blockedGuidance.title
                  : permission === 'granted' && pushDiag && !pushDiag.vapidConfigured
                    ? 'VAPID public key missing in build'
                    : permission === 'granted'
                      ? 'Push subscription needs sync'
                      : 'Enable background push notifications'}
            </p>
            <p
              className={`text-xs leading-relaxed ${
                statusFeedback?.tone === 'err'
                  ? 'text-rose-600 dark:text-rose-400 font-medium'
                  : statusFeedback?.tone === 'warn'
                    ? 'text-amber-700 dark:text-amber-400 font-medium'
                    : statusFeedback?.tone === 'ok'
                      ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                      : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {statusFeedback?.text ||
                (isFullySynced
                  ? 'Registered with Web Push and synced to Supabase. New messages and campus updates can notify this device even when Campusly is closed.'
                  : showBlockedState
                    ? blockedGuidance.message
                    : permission === 'granted' && pushDiag && !pushDiag.vapidConfigured
                      ? 'Add VITE_VAPID_PUBLIC_KEY to your hosting environment variables and redeploy to subscribe this device.'
                      : permission === 'granted'
                        ? 'Browser permission is allowed, but this device is not yet synced with the push server. Tap Sync push.'
                        : 'Get real OS notifications on your phone or desktop—even when Campusly is closed.')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
          {Boolean(pushDiag?.serverSync.totalDevices) && (
            <button
              type="button"
              disabled={testingPush}
              onClick={() => void handleSendTest()}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-900/10 dark:border-white/10 bg-[#F5F7FB] dark:bg-[#161D2F] hover:border-indigo-400/50 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>{testingPush ? 'Sending...' : 'Send test push'}</span>
            </button>
          )}

          {isFullySynced ? (
            <button
              type="button"
              disabled={busyPush}
              onClick={() => void handleDisableDeviceAlerts()}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-3.5 py-2 rounded-xl border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-rose-500/[0.06] transition-colors cursor-pointer disabled:opacity-50"
            >
              <span>Disable</span>
            </button>
          ) : permission !== 'unsupported' ? (
            <>
              {blockedGuidance.showOpenFullTab ? (
                <a
                  href={typeof window !== 'undefined' ? window.location.href : '/'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-3.5 py-2 rounded-xl campus-btn-primary text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <span>Open full tab</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              ) : permission === 'denied' ? (
                <button
                  type="button"
                  onClick={() => void handleRecheckPermission()}
                  className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-3.5 py-2 rounded-xl campus-btn-primary text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Re-check</span>
                </button>
              ) : !pushDiag?.iosNeedsHomeScreen ? (
                <button
                  type="button"
                  disabled={busyPush}
                  onClick={() =>
                    void handleEnableDeviceAlerts(
                      Boolean(pushDiag?.hasLocalSubscription && !pushDiag?.applicationServerKeyMatches),
                    )
                  }
                  className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-xl campus-btn-primary text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
                >
                  {permission === 'granted' ? (
                    <RefreshCw className={`w-3.5 h-3.5 ${busyPush ? 'animate-spin' : ''}`} />
                  ) : (
                    <Bell className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {busyPush
                      ? 'Syncing...'
                      : permission === 'granted'
                        ? 'Sync push'
                        : 'Enable push'}
                  </span>
                </button>
              ) : null}
            </>
          ) : null}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="campus-card rounded-[26px] p-10 text-center space-y-2">
          <Bell className="w-6 h-6 text-indigo-400 mx-auto" />
          <p className="font-display text-base font-bold text-[#0F172A] dark:text-white">
            {filter === 'unread' ? 'All caught up!' : 'No notifications yet'}
          </p>
          <p className="text-xs text-slate-500">
            When classmates react, reply, follow, or message you, alerts appear here in real time.
          </p>
        </div>
      ) : (
        <div className="campus-card rounded-[26px] divide-y divide-slate-900/[0.05] dark:divide-white/[0.06] overflow-hidden">
          <AnimatePresence initial={false}>
            {visible.map((n) => (
              <CollapsibleListItem key={n.id}>
                <SwipeActionRow
                  leftAction={
                    !n.isRead
                      ? {
                          label: 'Mark read',
                          icon: <Check className="w-4 h-4" />,
                          toneClass: 'bg-indigo-600 text-white',
                          onTrigger: () => {
                            void markNotificationRead(n.id).catch(() => {});
                            showToast({
                              id: 'notif-mark-read',
                              title: 'Marked as read',
                              tone: 'success',
                            });
                          },
                        }
                      : undefined
                  }
                  rightAction={{
                    label: 'Dismiss',
                    icon: <EyeOff className="w-4 h-4" />,
                    toneClass: 'bg-slate-800 dark:bg-slate-700 text-white',
                    onTrigger: () => dismissNotification(n),
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (!n.isRead) void markNotificationRead(n.id).catch(() => {});
                      onNavigateTarget(n);
                    }}
                    className={`w-full px-4 py-3.5 sm:px-5 sm:py-4 text-left flex items-start gap-3 sm:gap-3.5 transition-colors bg-white dark:bg-[#101522] hover:bg-[#F5F7FB] dark:hover:bg-[#151C2E] cursor-pointer ${
                      !n.isRead ? 'bg-[#F3F6FE] dark:bg-[#131C30]' : ''
                    }`}
                  >
                    <div className="relative shrink-0">
                      <Avatar src={n.actorAvatarUrl} name={n.actorName} size="md" />
                      {n.type === 'mention' && (
                        <span
                          aria-hidden="true"
                          className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-gradient-to-br from-[#2575FC] to-[#124FD1] text-white flex items-center justify-center ring-2 ring-white dark:ring-[#101522]"
                        >
                          <AtSign className="w-3 h-3" />
                        </span>
                      )}
                      {n.type === 'lost_found' && (
                        <span
                          aria-hidden="true"
                          className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center ring-2 ring-white dark:ring-[#101522]"
                        >
                          <PackageSearch className="w-3 h-3" />
                        </span>
                      )}
                      {n.type === 'arena' && (
                        <span
                          aria-hidden="true"
                          className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-[#FF5C35] text-white flex items-center justify-center ring-2 ring-white dark:ring-[#101522]"
                        >
                          {n.targetId.startsWith('hot_takes') ? (
                            <Flame className="w-3 h-3" />
                          ) : (
                            <Gamepad2 className="w-3 h-3" />
                          )}
                        </span>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-[#0F172A] dark:text-slate-100 truncate">
                          {n.title}
                        </p>
                        <span className="text-[11px] font-mono text-slate-400 shrink-0">
                          {formatRelativeTime(n.createdAt)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 line-clamp-2 leading-relaxed">
                        {n.body}
                      </p>
                      {n.type === 'arena' && n.targetId.startsWith('hot_takes') && (
                        <span className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold text-[#FF5C35]">
                          <span>Vote Facts or Cap →</span>
                        </span>
                      )}
                    </div>
                    {!n.isRead && (
                      <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5">
                        New
                      </span>
                    )}
                  </button>
                </SwipeActionRow>
              </CollapsibleListItem>
            ))}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}
