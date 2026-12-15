import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  ExternalLink,
  KeyRound,
  LogOut,
  Monitor,
  Moon,
  RefreshCw,
  Send,
  Shield,
  Smartphone,
  Sun,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTheme, type ThemePreference } from '../contexts/ThemeContext';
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
  unregisterWebPushSubscription,
  type NotificationPreferences,
} from '../lib/notifications';
import {
  invokeBackgroundTestPush,
  updatePushSubscriptionCategoryPrefs,
} from '../services/campuslyService';
import { PWAInstallButton } from './PWAInstallButton';

export function SettingsView() {
  const {
    authUser,
    profile,
    privateSettings,
    updateOwnProfile,
    updatePrivateSettings,
    changePassword,
    deleteAccount,
    logout,
  } = useAuth();
  const { theme, setTheme } = useTheme();

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwMsg, setPwMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [notifPermission, setNotifPermission] = useState(getBrowserNotificationPermission());
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreferences>(getNotificationPreferences());
  const [hasPushSub, setHasPushSub] = useState(false);
  const [notifMsg, setNotifMsg] = useState<string | null>(null);

  const embedded = isEmbeddedFrame();
  const vapidReady = isVapidConfigured();
  const blockedGuidance = getBlockedNotificationGuidance();

  useEffect(() => {
    void getActivePushSubscription().then((sub) => setHasPushSub(Boolean(sub)));

    const sync = () => {
      setNotifPrefs(getNotificationPreferences());
      setNotifPermission(getBrowserNotificationPermission());
      void getActivePushSubscription().then((sub) => setHasPushSub(Boolean(sub)));
    };
    window.addEventListener('campusly:notif-prefs-changed', sync);
    const unsubPerm = subscribePermissionChanges((nextPerm) => {
      setNotifPermission(nextPerm);
      if (nextPerm === 'granted' && profile) {
        const updated = saveNotificationPreferences({ browserEnabled: true });
        setNotifPrefs(updated);
        void registerWebPushSubscription(profile.uid, updated).then((res) => {
          setHasPushSub(res.mode === 'web_push');
          setNotifMsg(
            res.mode === 'web_push'
              ? 'Background Web Push unlocked and registered on this device.'
              : 'Device notifications unlocked on this browser.',
          );
        });
      }
    });
    return () => {
      window.removeEventListener('campusly:notif-prefs-changed', sync);
      unsubPerm();
    };
  }, [profile]);

  const updateDeviceNotifPref = (patch: Partial<NotificationPreferences>) => {
    const next = saveNotificationPreferences(patch);
    setNotifPrefs(next);
    if (profile && (patch.notifyMessages !== undefined || patch.notifySocial !== undefined)) {
      void updatePushSubscriptionCategoryPrefs(profile.uid, {
        notifyMessages: next.notifyMessages,
        notifySocial: next.notifySocial,
      }).catch(() => {});
    }
  };

  const handleToggleBrowserAlerts = async (checked: boolean) => {
    setNotifMsg(null);
    if (!checked) {
      updateDeviceNotifPref({ browserEnabled: false });
      await unregisterWebPushSubscription();
      setHasPushSub(false);
      setNotifMsg('Device push alerts disabled for this browser.');
      return;
    }
    if (embedded) {
      updateDeviceNotifPref({ browserEnabled: false });
      setNotifMsg(blockedGuidance.message);
      return;
    }
    const perm = await requestBrowserNotificationPermission();
    setNotifPermission(perm);
    if (perm === 'granted') {
      const next = saveNotificationPreferences({ browserEnabled: true });
      setNotifPrefs(next);
      if (profile) {
        const res = await registerWebPushSubscription(profile.uid, next);
        setHasPushSub(res.mode === 'web_push');
        setNotifMsg(
          res.mode === 'web_push'
            ? 'Background Web Push registered—alerts will arrive even when Campusly is closed.'
            : vapidReady
              ? `In-tab alerts enabled.${res.error ? ` (${res.error})` : ''}`
              : 'In-tab device alerts enabled. Configure VITE_VAPID_PUBLIC_KEY & Edge Function for closed-tab delivery.',
        );
      }
    } else if (perm === 'denied') {
      updateDeviceNotifPref({ browserEnabled: false });
      setNotifMsg(blockedGuidance.message);
    } else if (perm === 'unsupported') {
      setNotifMsg('This browser does not support OS alerts; in-app banners still work.');
    }
  };

  const handleRecheckPermission = () => {
    const current = getBrowserNotificationPermission();
    setNotifPermission(current);
    if (current === 'granted') {
      void handleToggleBrowserAlerts(true);
    } else if (current === 'denied') {
      setNotifMsg(blockedGuidance.message);
    } else {
      void handleToggleBrowserAlerts(true);
    }
  };

  if (!profile || !authUser) return null;

  const authProvider = String(authUser.app_metadata?.provider || 'email');
  const isPasswordProvider = authProvider === 'email';

  const handleThemeChange = async (next: ThemePreference) => {
    setTheme(next);
    try {
      await updatePrivateSettings({ theme: next });
    } catch {
      // Non-blocking persistence error
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    if (newPassword.length < 8) {
      setPwMsg({ type: 'err', text: 'Password must be at least 8 characters.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwMsg({ type: 'err', text: 'Passwords do not match.' });
      return;
    }
    try {
      await changePassword(newPassword);
      setNewPassword('');
      setConfirmPassword('');
      setPwMsg({ type: 'ok', text: 'Password updated successfully.' });
    } catch (err) {
      setPwMsg({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Re-authentication required. Sign out and back in before changing password.',
      });
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#121417] dark:text-white tracking-tight">
          Settings & Account
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Manage your appearance, privacy, background push notifications, and active session.
        </p>
      </div>

      {/* Theme */}
      <section className="campus-card rounded-3xl p-5 sm:p-6 space-y-3.5">
        <h2 className="text-sm font-bold text-[#121417] dark:text-white">Appearance</h2>
        <div className="grid grid-cols-3 gap-2.5">
          {(
            [
              { id: 'light', label: 'Light', Icon: Sun },
              { id: 'dark', label: 'Dark', Icon: Moon },
              { id: 'system', label: 'System', Icon: Monitor },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => handleThemeChange(id)}
              className={`min-h-[44px] px-3 py-2.5 rounded-2xl border text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                theme === id
                  ? 'border-[#2553FF] bg-[#EEF2FF] dark:bg-[#1A2542] text-[#2553FF] dark:text-[#6E92FF] shadow-xs'
                  : 'border-[#E5E3DC] dark:border-[#242C3D] hover:bg-slate-50 dark:hover:bg-slate-800/60'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </section>

      {/* Install App (PWA) */}
      <section className="campus-card rounded-3xl p-5 sm:p-6 space-y-3.5">
        <div className="flex items-center gap-2">
          <Smartphone className="w-4 h-4 text-[#2553FF] dark:text-[#6E92FF]" />
          <h2 className="text-sm font-bold text-[#121417] dark:text-white">Campusly App</h2>
        </div>
        <PWAInstallButton variant="settings" />
      </section>

      {/* Live & Background Push Notifications */}
      <section className="campus-card rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BellRing className="w-4 h-4 text-[#2553FF] dark:text-[#6E92FF]" />
            <h2 className="text-sm font-bold text-[#121417] dark:text-white">
              Notifications & Background Push
            </h2>
          </div>
          <button
            type="button"
            onClick={async () => {
              setNotifMsg(null);
              triggerInAppAlertPreview({
                title: 'Campusly test notification',
                body: 'Live alerts are active—new DMs, replies, and follows will notify you here.',
              });
              if (notifPermission === 'granted' && notifPrefs.browserEnabled) {
                if (hasPushSub) {
                  try {
                    const res = await invokeBackgroundTestPush();
                    if (res.sent > 0) {
                      setNotifMsg(
                        `Background Web Push delivered to ${res.sent} subscribed device${res.sent === 1 ? '' : 's'}.`,
                      );
                      return;
                    }
                  } catch {
                    // Fall back to local notification if Edge Function isn't deployed yet
                  }
                }
                const ok = await sendBrowserNotification({
                  title: 'Campusly test notification',
                  body: 'Device alerts are configured and ready on this device.',
                  tag: 'campusly-settings-test',
                });
                setNotifMsg(
                  ok
                    ? 'Test alert delivered to this device and as a live banner.'
                    : 'Live in-app test banner triggered.',
                );
              } else {
                setNotifMsg('Live in-app test banner triggered.');
              }
            }}
            className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-900/10 dark:border-white/10 text-xs font-semibold inline-flex items-center gap-1.5 hover:border-[#2553FF]/40 transition-colors cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Send test</span>
          </button>
        </div>

        {(embedded || notifPermission === 'denied') && notifPermission !== 'granted' && (
          <div className="rounded-2xl border border-amber-500/25 bg-amber-500/[0.07] dark:bg-amber-400/[0.08] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <p className="text-xs font-semibold text-[#121417] dark:text-white">
                {blockedGuidance.title}
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {blockedGuidance.message}
              </p>
            </div>
            <div className="shrink-0">
              {blockedGuidance.showOpenFullTab ? (
                <a
                  href={typeof window !== 'undefined' ? window.location.href : '/'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[36px] px-3 py-1.5 rounded-xl campus-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <span>Open full tab</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              ) : (
                <button
                  type="button"
                  onClick={handleRecheckPermission}
                  className="min-h-[36px] px-3 py-1.5 rounded-xl campus-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Re-check</span>
                </button>
              )}
            </div>
          </div>
        )}

        <label className="flex items-center justify-between gap-4 py-1 cursor-pointer">
          <div>
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Background device push alerts
            </p>
            <p className="text-xs text-slate-500">
              {hasPushSub && notifPermission === 'granted' && notifPrefs.browserEnabled
                ? 'Active via Web Push—alerts arrive even when Campusly is closed.'
                : 'Register this device with Web Push for phone & desktop notifications.'}
            </p>
          </div>
          <input
            type="checkbox"
            checked={notifPermission === 'granted' && notifPrefs.browserEnabled}
            onChange={(e) => void handleToggleBrowserAlerts(e.target.checked)}
            className="w-4 h-4 accent-[#2553FF]"
          />
        </label>

        <label className="flex items-center justify-between gap-4 py-1 cursor-pointer">
          <div>
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              In-app live banners
            </p>
            <p className="text-xs text-slate-500">
              Slide in clickable alerts while you are browsing Campusly.
            </p>
          </div>
          <input
            type="checkbox"
            checked={notifPrefs.inAppBanners}
            onChange={(e) => updateDeviceNotifPref({ inAppBanners: e.target.checked })}
            className="w-4 h-4 accent-[#2553FF]"
          />
        </label>

        <label className="flex items-center justify-between gap-4 py-1 cursor-pointer">
          <div>
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Alert chime sound
            </p>
            <p className="text-xs text-slate-500">
              Play a soft tone when a new notification arrives.
            </p>
          </div>
          <input
            type="checkbox"
            checked={notifPrefs.soundEnabled}
            onChange={(e) => updateDeviceNotifPref({ soundEnabled: e.target.checked })}
            className="w-4 h-4 accent-[#2553FF]"
          />
        </label>

        <div className="pt-2 border-t border-[#ECEAE3] dark:border-[#1E2433] grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="flex items-center justify-between gap-3 rounded-2xl bg-[#F7F6F2] dark:bg-[#0D111A] border border-[#ECEAE3] dark:border-[#1E2433] px-3.5 py-2.5 cursor-pointer">
            <span className="text-xs font-semibold text-[#121417] dark:text-slate-100">
              Direct messages
            </span>
            <input
              type="checkbox"
              checked={notifPrefs.notifyMessages}
              onChange={(e) => updateDeviceNotifPref({ notifyMessages: e.target.checked })}
              className="w-4 h-4 accent-[#2553FF]"
            />
          </label>
          <label className="flex items-center justify-between gap-3 rounded-2xl bg-[#F7F6F2] dark:bg-[#0D111A] border border-[#ECEAE3] dark:border-[#1E2433] px-3.5 py-2.5 cursor-pointer">
            <span className="text-xs font-semibold text-[#121417] dark:text-slate-100">
              Follows, stories, reactions & replies
            </span>
            <input
              type="checkbox"
              checked={notifPrefs.notifySocial}
              onChange={(e) => updateDeviceNotifPref({ notifySocial: e.target.checked })}
              className="w-4 h-4 accent-[#2553FF]"
            />
          </label>
        </div>

        {notifMsg && (
          <p className="text-xs font-medium text-[#2553FF] dark:text-[#6E92FF]">{notifMsg}</p>
        )}
      </section>

      {/* Account Info & Privacy */}
      <section className="campus-card rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Shield className="w-4 h-4 text-[#2553FF] dark:text-[#6E92FF]" />
          <h2 className="text-sm font-bold text-[#121417] dark:text-white">
            Account & Privacy
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-[#F7F6F2] dark:bg-[#0D111A] border border-[#ECEAE3] dark:border-[#1E2433] rounded-2xl p-3.5">
          <div>
            <p className="text-slate-500">Email</p>
            <p className="font-semibold text-[#121417] dark:text-slate-100 truncate">
              {authUser.email}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Handle</p>
            <p className="font-semibold text-[#121417] dark:text-slate-100">@{profile.username}</p>
          </div>
        </div>

        <label className="flex items-center justify-between gap-4 py-1 cursor-pointer">
          <div>
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Private student profile
            </p>
            <p className="text-xs text-slate-500">
              Approve new followers before they can see your posts, stories, and notes.
            </p>
          </div>
          <input
            type="checkbox"
            checked={profile.isPrivate}
            onChange={(e) => updateOwnProfile({ isPrivate: e.target.checked })}
            className="w-4 h-4"
          />
        </label>

        <label className="flex items-center justify-between gap-4 py-1 cursor-pointer">
          <div>
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Email digest & deadline notifications
            </p>
            <p className="text-xs text-slate-500">
              Receive updates on saved opportunity deadlines and replies.
            </p>
          </div>
          <input
            type="checkbox"
            checked={privateSettings?.emailNotifications ?? true}
            onChange={(e) =>
              updatePrivateSettings({ emailNotifications: e.target.checked })
            }
            className="w-4 h-4"
          />
        </label>

        <div className="flex items-center justify-between gap-4 py-1">
          <div>
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Direct message privacy
            </p>
            <p className="text-xs text-slate-500">Control who can initiate new chats with you.</p>
          </div>
          <select
            value={privateSettings?.dmPrivacy ?? 'everyone'}
            onChange={(e) =>
              updatePrivateSettings({
                dmPrivacy: e.target.value as 'everyone' | 'following',
              })
            }
            className="px-3 py-1.5 text-xs rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
          >
            <option value="everyone">All students</option>
            <option value="following">People I follow</option>
          </select>
        </div>
      </section>

      {/* Password Management */}
      {isPasswordProvider && (
        <section className="campus-card rounded-3xl p-5 sm:p-6 space-y-3.5">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#2553FF] dark:text-[#6E92FF]" />
            <h2 className="text-sm font-bold text-[#121417] dark:text-white">Change Password</h2>
          </div>
          <form onSubmit={handlePasswordChange} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="New password (8+ chars)"
                className="px-3.5 py-2.5 text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
              />
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Confirm new password"
                className="px-3.5 py-2.5 text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
              />
            </div>
            {pwMsg && (
              <p
                className={`text-xs ${
                  pwMsg.type === 'ok' ? 'text-emerald-600' : 'text-rose-600'
                }`}
              >
                {pwMsg.text}
              </p>
            )}
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-[#121417] dark:bg-white text-white dark:text-[#121417] text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer"
            >
              Update password
            </button>
          </form>
        </section>
      )}

      {/* Sessions & Danger Zone */}
      <section className="campus-card rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-[#121417] dark:text-white">Session</h2>
            <p className="text-xs text-slate-500">
              Active on this browser · Provider: {authProvider}
            </p>
          </div>
          <button
            type="button"
            onClick={logout}
            className="min-h-[40px] px-4 py-2 rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] hover:bg-slate-50 dark:hover:bg-slate-800/60 text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign out</span>
          </button>
        </div>

        <div className="border-t border-[#ECEAE3] dark:border-[#1E2433] pt-4 space-y-3">
          {!deleteConfirm ? (
            <button
              type="button"
              onClick={() => setDeleteConfirm(true)}
              className="text-xs font-semibold text-rose-600 dark:text-rose-400 hover:underline flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete Campusly account</span>
            </button>
          ) : (
            <div className="p-4 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 space-y-2.5">
              <p className="text-xs font-semibold text-rose-800 dark:text-rose-200 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                This permanently removes your profile, settings, and username reservation.
              </p>
              {deleteError && <p className="text-xs text-rose-600">{deleteError}</p>}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteConfirm(false)}
                  className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131822] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await deleteAccount();
                    } catch (err) {
                      setDeleteError(
                        err instanceof Error
                          ? err.message
                          : 'Please sign out and sign back in to confirm account deletion.',
                      );
                    }
                  }}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 text-white cursor-pointer"
                >
                  Confirm permanent deletion
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
