import { useEffect, useState } from 'react';
import { Bell, BellRing, CheckCheck, ExternalLink, RefreshCw, Send, ShieldCheck } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { formatRelativeTime } from '../lib/constants';
import {
  getActivePushSubscription,
  getBlockedNotificationGuidance,
  getBrowserNotificationPermission,
  getNotificationPreferences,
  isEmbeddedFrame,
  isVapidConfigured,
  registerWebPushSubscription,
  requestBrowserNotificationPermission,
  saveNotificationPreferences,
  sendBrowserNotification,
  subscribePermissionChanges,
  triggerInAppAlertPreview,
  type NotificationPreferences,
} from '../lib/notifications';
import {
  invokeBackgroundTestPush,
  markAllNotificationsRead,
  markNotificationRead,
} from '../services/campuslyService';
import type { NotificationItem } from '../types/campusly';
import { Avatar } from './Avatar';

interface NotificationsViewProps {
  notifications: NotificationItem[];
  onNavigateTarget: (item: NotificationItem) => void;
}

export function NotificationsView({ notifications, onNavigateTarget }: NotificationsViewProps) {
  const { profile } = useAuth();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [permission, setPermission] = useState(getBrowserNotificationPermission());
  const [prefs, setPrefs] = useState<NotificationPreferences>(getNotificationPreferences());
  const [hasPushSub, setHasPushSub] = useState(false);
  const [busyPush, setBusyPush] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const embedded = isEmbeddedFrame();
  const vapidReady = isVapidConfigured();
  const blockedGuidance = getBlockedNotificationGuidance();

  useEffect(() => {
    void getActivePushSubscription().then((sub) => setHasPushSub(Boolean(sub)));

    const onSync = () => {
      setPrefs(getNotificationPreferences());
      setPermission(getBrowserNotificationPermission());
      void getActivePushSubscription().then((sub) => setHasPushSub(Boolean(sub)));
    };
    window.addEventListener('campusly:notif-prefs-changed', onSync);
    const unsubscribePerm = subscribePermissionChanges((nextPerm) => {
      setPermission(nextPerm);
      if (nextPerm === 'granted' && profile) {
        const updated = saveNotificationPreferences({ browserEnabled: true });
        setPrefs(updated);
        void registerWebPushSubscription(profile.uid, updated).then((res) => {
          setHasPushSub(res.mode === 'web_push');
          setStatusNote(
            res.mode === 'web_push'
              ? 'Background Web Push active! Alerts will arrive even when Campusly is closed.'
              : 'Device notifications unlocked! OS alerts are active while Campusly is open.',
          );
        });
      }
    });
    return () => {
      window.removeEventListener('campusly:notif-prefs-changed', onSync);
      unsubscribePerm();
    };
  }, [profile]);

  const handleEnableDeviceAlerts = async () => {
    setStatusNote(null);
    if (embedded) {
      setStatusNote(blockedGuidance.message);
      return;
    }
    setBusyPush(true);
    try {
      const result = await requestBrowserNotificationPermission();
      setPermission(result);
      if (result === 'granted') {
        const updated = saveNotificationPreferences({ browserEnabled: true });
        setPrefs(updated);
        if (profile) {
          const pushRes = await registerWebPushSubscription(profile.uid, updated);
          setHasPushSub(pushRes.mode === 'web_push');
          if (pushRes.mode === 'web_push') {
            setStatusNote(
              'Background Web Push enabled on this device—alerts will arrive even when the tab or app is closed.',
            );
          } else if (pushRes.error) {
            setStatusNote(
              `In-tab alerts enabled. Background push setup note: ${pushRes.error}`,
            );
          } else {
            setStatusNote(
              'In-tab device alerts enabled. Add VITE_VAPID_PUBLIC_KEY and deploy the push Edge Function to deliver alerts when Campusly is closed.',
            );
          }
        }
        await sendBrowserNotification({
          title: 'Campusly notifications are live',
          body: 'You will now receive alerts for messages, stories, replies, and followers.',
          tag: 'campusly-enabled',
        });
      } else if (result === 'denied') {
        setStatusNote(blockedGuidance.message);
      } else if (result === 'unsupported') {
        setStatusNote('This browser does not support OS notifications—in-app live banners remain active.');
      }
    } finally {
      setBusyPush(false);
    }
  };

  const handleRecheckPermission = () => {
    const current = getBrowserNotificationPermission();
    setPermission(current);
    if (current === 'granted') {
      void handleEnableDeviceAlerts();
    } else if (current === 'denied') {
      setStatusNote(blockedGuidance.message);
    } else {
      void handleEnableDeviceAlerts();
    }
  };

  const handleSendTest = async () => {
    setStatusNote(null);
    triggerInAppAlertPreview({
      title: 'Test alert from Campusly',
      body: 'Live notifications are working—new DMs, comments, and follows will alert you here.',
    });

    if (permission === 'granted' && prefs.browserEnabled) {
      if (hasPushSub) {
        try {
          const res = await invokeBackgroundTestPush();
          if (res.sent > 0) {
            setStatusNote(
              `Real background Web Push sent to ${res.sent} registered device${res.sent === 1 ? '' : 's'}.`,
            );
            return;
          }
        } catch {
          // Fall back cleanly to local SW notification if Edge Function isn't deployed yet
        }
      }
      const ok = await sendBrowserNotification({
        title: 'Test alert from Campusly',
        body: 'Device alerts are configured on this browser.',
        tag: 'campusly-test',
      });
      setStatusNote(
        ok
          ? hasPushSub
            ? 'Local device alert sent. Deploy the Supabase send-push-notification Edge Function for closed-tab delivery.'
            : 'Test notification sent to this device and as a live banner.'
          : 'Live in-app test banner triggered.',
      );
    } else {
      setStatusNote('Live in-app test banner triggered.');
    }
  };

  const unreadIds = notifications.filter((n) => !n.isRead).map((n) => n.id);
  const visible =
    filter === 'unread' ? notifications.filter((n) => !n.isRead) : notifications;
  const deviceActive = permission === 'granted' && prefs.browserEnabled;
  const showBlockedState = !deviceActive && (embedded || permission === 'denied');

  return (
    <div className="space-y-4 animate-campus-fade">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#121417] dark:text-white tracking-tight">
            Notifications
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Live updates for followers, reactions, stories, comments, and direct messages.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center p-1 bg-[#EAE7DF] dark:bg-[#121722] rounded-2xl">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`min-h-[36px] px-3.5 py-1.5 text-xs font-semibold rounded-xl transition-all cursor-pointer ${
                filter === 'all'
                  ? 'bg-white dark:bg-[#1E2636] text-[#121417] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setFilter('unread')}
              className={`min-h-[36px] px-3.5 py-1.5 text-xs font-semibold rounded-xl tabular-nums transition-all cursor-pointer ${
                filter === 'unread'
                  ? 'bg-white dark:bg-[#1E2636] text-[#121417] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Unread ({unreadIds.length})
            </button>
          </div>

          {unreadIds.length > 0 && (
            <button
              type="button"
              onClick={() => markAllNotificationsRead(unreadIds)}
              className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-white dark:bg-[#121722] hover:bg-slate-50 dark:hover:bg-slate-800/60 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>Mark all read</span>
            </button>
          )}
        </div>
      </div>

      {/* Device & Background Web Push Configuration Card */}
      <div className="campus-card rounded-3xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
              hasPushSub && deviceActive
                ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                : 'bg-[#EEF2FF] dark:bg-[#1A2542] text-[#2553FF] dark:text-[#6E92FF]'
            }`}
          >
            {hasPushSub && deviceActive ? (
              <ShieldCheck className="w-5 h-5" />
            ) : (
              <BellRing className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0 space-y-0.5">
            <p className="text-sm font-semibold text-[#121417] dark:text-white">
              {deviceActive
                ? hasPushSub
                  ? 'Background push active on this device'
                  : 'Device alerts active (in-tab)'
                : showBlockedState
                  ? blockedGuidance.title
                  : 'Turn on background push notifications'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {statusNote ||
                (deviceActive
                  ? hasPushSub
                    ? 'Registered with Web Push. New DMs, replies, and followers can notify this device even when Campusly is closed.'
                    : vapidReady
                      ? 'Browser alerts are enabled. Tap Sync push to register background delivery for closed tabs.'
                      : 'Browser alerts are enabled while open. Configure VITE_VAPID_PUBLIC_KEY & the Supabase push Edge Function for closed-tab background delivery.'
                  : showBlockedState
                    ? blockedGuidance.message
                    : 'Get instant alerts on your phone or desktop—even when Campusly is closed—when classmates message or reply to you.')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleSendTest}
            className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-900/10 dark:border-white/10 bg-[#F8F7F4] dark:bg-[#192130] hover:border-[#2553FF]/40 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Test alert</span>
          </button>

          {deviceActive && !hasPushSub && vapidReady && (
            <button
              type="button"
              disabled={busyPush}
              onClick={handleEnableDeviceAlerts}
              className="min-h-[40px] px-3.5 py-2 rounded-xl campus-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busyPush ? 'animate-spin' : ''}`} />
              <span>Sync push</span>
            </button>
          )}

          {!deviceActive && permission !== 'unsupported' && (
            <>
              {blockedGuidance.showOpenFullTab ? (
                <a
                  href={typeof window !== 'undefined' ? window.location.href : '/'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[40px] px-3.5 py-2 rounded-xl campus-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <span>Open full tab</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              ) : permission === 'denied' ? (
                <button
                  type="button"
                  onClick={handleRecheckPermission}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl campus-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Re-check</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busyPush}
                  onClick={handleEnableDeviceAlerts}
                  className="min-h-[42px] px-4 py-2 rounded-xl campus-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
                >
                  <Bell className="w-3.5 h-3.5" />
                  <span>{busyPush ? 'Enabling...' : 'Enable push'}</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="campus-card rounded-3xl p-10 text-center space-y-2">
          <Bell className="w-6 h-6 text-slate-400 mx-auto" />
          <p className="text-sm font-semibold text-[#121417] dark:text-white">
            {filter === 'unread' ? 'All caught up!' : 'No notifications yet'}
          </p>
          <p className="text-xs text-slate-500">
            When classmates react, reply, follow, or message you, alerts appear here in real time.
          </p>
        </div>
      ) : (
        <div className="campus-card rounded-3xl divide-y divide-[#ECEAE3] dark:divide-[#1E2433] overflow-hidden">
          {visible.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => {
                if (!n.isRead) void markNotificationRead(n.id);
                onNavigateTarget(n);
              }}
              className={`w-full px-5 py-4 text-left flex items-start gap-3.5 transition-colors hover:bg-[#F7F6F2] dark:hover:bg-[#171E2C] cursor-pointer ${
                !n.isRead ? 'bg-[#EEF2FF]/60 dark:bg-[#1A2542]/45' : ''
              }`}
            >
              <Avatar src={n.actorAvatarUrl} name={n.actorName} size="md" />
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-[#121417] dark:text-slate-100 truncate">
                    {n.title}
                  </p>
                  <span className="text-[11px] text-slate-400 shrink-0">
                    {formatRelativeTime(n.createdAt)}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 line-clamp-2 leading-relaxed">
                  {n.body}
                </p>
              </div>
              {!n.isRead && (
                <span className="text-[11px] font-semibold text-[#2553FF] dark:text-[#6E92FF] shrink-0 mt-0.5">
                  New
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
