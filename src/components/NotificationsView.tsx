import { useEffect, useState } from 'react';
import { Bell, BellRing, CheckCheck, ExternalLink, RefreshCw, Send } from 'lucide-react';
import { formatRelativeTime } from '../lib/constants';
import {
  getBlockedNotificationGuidance,
  getBrowserNotificationPermission,
  getNotificationPreferences,
  isEmbeddedFrame,
  requestBrowserNotificationPermission,
  saveNotificationPreferences,
  sendBrowserNotification,
  subscribePermissionChanges,
  triggerInAppAlertPreview,
  type NotificationPreferences,
} from '../lib/notifications';
import { markAllNotificationsRead, markNotificationRead } from '../services/campuslyService';
import type { NotificationItem } from '../types/campusly';
import { Avatar } from './Avatar';

interface NotificationsViewProps {
  notifications: NotificationItem[];
  onNavigateTarget: (item: NotificationItem) => void;
}

export function NotificationsView({ notifications, onNavigateTarget }: NotificationsViewProps) {
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [permission, setPermission] = useState(getBrowserNotificationPermission());
  const [prefs, setPrefs] = useState<NotificationPreferences>(getNotificationPreferences());
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const embedded = isEmbeddedFrame();
  const blockedGuidance = getBlockedNotificationGuidance();

  useEffect(() => {
    const onSync = () => {
      setPrefs(getNotificationPreferences());
      setPermission(getBrowserNotificationPermission());
    };
    window.addEventListener('campusly:notif-prefs-changed', onSync);
    const unsubscribePerm = subscribePermissionChanges((nextPerm) => {
      setPermission(nextPerm);
      if (nextPerm === 'granted') {
        const updated = saveNotificationPreferences({ browserEnabled: true });
        setPrefs(updated);
        setStatusNote('Device notifications unlocked! OS alerts are now active.');
      }
    });
    return () => {
      window.removeEventListener('campusly:notif-prefs-changed', onSync);
      unsubscribePerm();
    };
  }, []);

  const handleEnableDeviceAlerts = async () => {
    setStatusNote(null);
    if (embedded) {
      setStatusNote(blockedGuidance.message);
      return;
    }
    const result = await requestBrowserNotificationPermission();
    setPermission(result);
    if (result === 'granted') {
      const updated = saveNotificationPreferences({ browserEnabled: true });
      setPrefs(updated);
      setStatusNote('Device notifications enabled. You will get live alerts for campus activity.');
      await sendBrowserNotification({
        title: 'Campusly notifications are live',
        body: 'You will now receive instant alerts for messages, replies, and followers.',
        tag: 'campusly-enabled',
      });
    } else if (result === 'denied') {
      setStatusNote(blockedGuidance.message);
    } else if (result === 'unsupported') {
      setStatusNote('This browser does not support OS notifications—in-app live banners remain active.');
    }
  };

  const handleRecheckPermission = () => {
    const current = getBrowserNotificationPermission();
    setPermission(current);
    if (current === 'granted') {
      const updated = saveNotificationPreferences({ browserEnabled: true });
      setPrefs(updated);
      setStatusNote('Notifications are now allowed! Device alerts are active.');
    } else if (current === 'denied') {
      setStatusNote(blockedGuidance.message);
    } else {
      void handleEnableDeviceAlerts();
    }
  };

  const handleSendTest = async () => {
    triggerInAppAlertPreview({
      title: 'Test alert from Campusly',
      body: 'Live notifications are working—new DMs, comments, and follows will alert you here.',
    });
    if (permission === 'granted' && prefs.browserEnabled) {
      const ok = await sendBrowserNotification({
        title: 'Test alert from Campusly',
        body: 'Everything is configured—new DMs, comments, and follows will notify you here.',
        tag: 'campusly-test',
      });
      setStatusNote(
        ok
          ? 'Test notification sent to this device and as a live banner.'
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
            Live updates for followers, reactions, comments, and direct messages.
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

      {/* Device & Push Notification Configuration Card */}
      <div className="campus-card rounded-3xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-[#EEF2FF] dark:bg-[#1A2542] text-[#2553FF] dark:text-[#6E92FF] flex items-center justify-center shrink-0">
            <BellRing className="w-4 h-4" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <p className="text-sm font-semibold text-[#121417] dark:text-white">
              {deviceActive
                ? 'Device notifications active'
                : showBlockedState
                  ? blockedGuidance.title
                  : 'Turn on live device alerts'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {statusNote ||
                (deviceActive
                  ? 'New direct messages, replies, and followers will alert this device and update your app badge.'
                  : showBlockedState
                    ? blockedGuidance.message
                    : 'Get instant alerts on your phone or desktop when classmates message or reply to you.')}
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
                  onClick={handleEnableDeviceAlerts}
                  className="min-h-[42px] px-4 py-2 rounded-xl campus-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Bell className="w-3.5 h-3.5" />
                  <span>Enable alerts</span>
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
                if (!n.isRead) markNotificationRead(n.id);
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
