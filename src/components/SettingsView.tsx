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
import { ChristmasToggleButton } from './ChristmasTheme';
import { useToast } from '../contexts/ToastContext';
import {
  getBlockedNotificationGuidance,
  getBrowserNotificationPermission,
  getNotificationPreferences,
  getPushDiagnostics,
  getVapidPublicKeyPrefix,
  isEmbeddedFrame,
  registerWebPushSubscription,
  requestBrowserNotificationPermission,
  saveNotificationPreferences,
  subscribePermissionChanges,
  unregisterWebPushSubscription,
  type NotificationPreferences,
  type PushDiagnostics,
} from '../lib/notifications';
import {
  checkForPwaUpdateNow,
  getCurrentBuildId,
} from '../lib/pwaUpdate';
import {
  invokeBackgroundTestPush,
  updatePushSubscriptionCategoryPrefs,
} from '../services/campuslyService';
import { AdminAccountsPanel } from './AdminAccountsPanel';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsViewProps {
  onOpenProfile?: (uid: string) => void;
}

export function SettingsView({ onOpenProfile }: SettingsViewProps) {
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
  const { showToast } = useToast();

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwMsg, setPwMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [notifPermission, setNotifPermission] = useState(getBrowserNotificationPermission());
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreferences>(getNotificationPreferences());
  const [pushDiag, setPushDiag] = useState<PushDiagnostics | null>(null);
  const [busyPush, setBusyPush] = useState(false);
  const [testingPush, setTestingPush] = useState(false);
  const [notifFeedback, setNotifFeedback] = useState<{
    tone: 'ok' | 'warn' | 'err';
    text: string;
  } | null>(null);
  const [checkingPwaUpdate, setCheckingPwaUpdate] = useState(false);
  const [pwaUpdateMsg, setPwaUpdateMsg] = useState<string | null>(null);
  const [changingPw, setChangingPw] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  const embedded = isEmbeddedFrame();
  const blockedGuidance = getBlockedNotificationGuidance();

  const refreshDiagnostics = async (uid?: string | null) => {
    const diag = await getPushDiagnostics(uid);
    setPushDiag(diag);
    setNotifPermission(diag.permission);
  };

  useEffect(() => {
    void refreshDiagnostics(profile?.uid);

    const sync = () => {
      setNotifPrefs(getNotificationPreferences());
      void refreshDiagnostics(profile?.uid);
    };
    window.addEventListener('campusly:notif-prefs-changed', sync);
    window.addEventListener('campusly:push-sub-rotated', sync);
    const unsubPerm = subscribePermissionChanges((nextPerm) => {
      setNotifPermission(nextPerm);
      void refreshDiagnostics(profile?.uid);
    });
    return () => {
      window.removeEventListener('campusly:notif-prefs-changed', sync);
      window.removeEventListener('campusly:push-sub-rotated', sync);
      unsubPerm();
    };
  }, [profile?.uid]);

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

  const handleEnablePush = async (forceRenew = false) => {
    if (!profile) return;
    setNotifFeedback(null);
    if (embedded) {
      setNotifFeedback({ tone: 'warn', text: blockedGuidance.message });
      return;
    }
    setBusyPush(true);
    try {
      const perm = await requestBrowserNotificationPermission();
      setNotifPermission(perm);
      if (perm === 'denied') {
        updateDeviceNotifPref({ browserEnabled: false });
        setNotifFeedback({ tone: 'warn', text: blockedGuidance.message });
        await refreshDiagnostics(profile.uid);
        return;
      }
      if (perm === 'unsupported') {
        setNotifFeedback({
          tone: 'warn',
          text: 'This browser does not support Web Push notifications.',
        });
        await refreshDiagnostics(profile.uid);
        return;
      }
      if (perm !== 'granted') {
        setNotifFeedback({
          tone: 'warn',
          text: 'Permission prompt was dismissed. Click Enable push notifications whenever you are ready.',
        });
        await refreshDiagnostics(profile.uid);
        return;
      }

      const next = saveNotificationPreferences({ browserEnabled: true });
      setNotifPrefs(next);

      const res = await registerWebPushSubscription(profile.uid, next, { forceRenew });
      await refreshDiagnostics(profile.uid);

      if (res.mode === 'web_push') {
        setNotifFeedback({
          tone: 'ok',
          text: res.rotated
            ? 'Push subscription refreshed and saved to Supabase. Use Send test push below to verify OS delivery.'
            : 'Background push subscription active and synced to Supabase. Use Send test push below to verify OS delivery.',
        });
      } else if (res.mode === 'missing_vapid') {
        setNotifFeedback({
          tone: 'err',
          text:
            res.error ||
            'VITE_VAPID_PUBLIC_KEY is missing in this build. Add it to your hosting environment variables and redeploy.',
        });
      } else {
        setNotifFeedback({
          tone: 'err',
          text: res.error || 'Could not create a Web Push subscription on this device.',
        });
      }
    } finally {
      setBusyPush(false);
    }
  };

  const handleDisablePush = async () => {
    if (!profile) return;
    setNotifFeedback(null);
    setBusyPush(true);
    try {
      updateDeviceNotifPref({ browserEnabled: false });
      await unregisterWebPushSubscription(profile.uid);
      await refreshDiagnostics(profile.uid);
      setNotifFeedback({
        tone: 'ok',
        text: 'Background push notifications disabled on this device and removed from the server.',
      });
    } finally {
      setBusyPush(false);
    }
  };

  const handleRecheckPermission = async () => {
    if (busyPush) return;
    setNotifFeedback(null);
    await refreshDiagnostics(profile?.uid);
    const current = getBrowserNotificationPermission();
    if (current === 'granted') {
      await handleEnablePush(false);
    } else if (current === 'denied') {
      setNotifFeedback({ tone: 'warn', text: blockedGuidance.message });
    }
  };

  const handleSendRealTestPush = async () => {
    if (!profile) return;
    setNotifFeedback(null);
    setTestingPush(true);
    try {
      const res = await invokeBackgroundTestPush();
      await refreshDiagnostics(profile.uid);

      const localPrefix = getVapidPublicKeyPrefix();
      const keyMismatch =
        Boolean(res.vapidPublicKeyPrefix) &&
        Boolean(localPrefix) &&
        res.vapidPublicKeyPrefix !== localPrefix;

      if (keyMismatch) {
        setNotifFeedback({
          tone: 'err',
          text: 'VAPID public key mismatch between this frontend build and the Supabase Edge Function. Update VITE_VAPID_PUBLIC_KEY to match server VAPID_PUBLIC_KEY, redeploy, then re-enable notifications.',
        });
        return;
      }

      if (res.subscriptionsFound === 0) {
        setNotifFeedback({
          tone: 'warn',
          text: 'No push subscription is registered on the server for your account. Click Enable push notifications first.',
        });
        return;
      }

      if (res.sent > 0 && res.failed === 0) {
        const providerHosts = Array.from(
          new Set((res.results || []).filter((r) => r.ok).map((r) => r.provider)),
        ).join(', ');
        setNotifFeedback({
          tone: 'ok',
          text: `Push provider accepted delivery for ${res.sent} device${res.sent === 1 ? '' : 's'}${providerHosts ? ` (${providerHosts})` : ''}. Your OS notification should appear shortly.`,
        });
      } else if (res.sent > 0 && res.failed > 0) {
        const firstFailure = (res.results || []).find((r) => !r.ok);
        setNotifFeedback({
          tone: 'warn',
          text: `Delivered to ${res.sent} device(s), failed on ${res.failed}${res.removed ? ` (${res.removed} stale removed)` : ''}. ${firstFailure?.reason || ''}`,
        });
      } else {
        const firstFailure = (res.results || []).find((r) => !r.ok);
        setNotifFeedback({
          tone: 'err',
          text:
            firstFailure?.reason ||
            res.message ||
            'Push provider rejected delivery. Try clicking Re-sync push subscription and test again.',
        });
      }
    } catch (err) {
      setNotifFeedback({
        tone: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Test push failed to reach the send-push-notification Edge Function.',
      });
    } finally {
      setTestingPush(false);
    }
  };

  if (!profile || !authUser) return null;

  const authProvider = String(authUser.app_metadata?.provider || 'email');
  const isPasswordProvider = authProvider === 'email';

  const handleThemeChange = async (
    next: ThemePreference,
    e?: React.MouseEvent<HTMLButtonElement>,
  ) => {
    setTheme(next, e);
    try {
      await updatePrivateSettings({ theme: next });
    } catch {
      // Non-blocking persistence error
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (changingPw) return;
    setPwMsg(null);
    if (newPassword.length < 8) {
      setPwMsg({ type: 'err', text: 'Password must be at least 8 characters.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwMsg({ type: 'err', text: 'Passwords do not match.' });
      return;
    }
    setChangingPw(true);
    try {
      await changePassword(newPassword);
      setNewPassword('');
      setConfirmPassword('');
      setPwMsg({ type: 'ok', text: 'Password updated successfully.' });
      showToast({ title: 'Password updated', tone: 'success' });
    } catch (err) {
      setPwMsg({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Re-authentication required. Sign out and back in before changing password.',
      });
    } finally {
      setChangingPw(false);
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
              onClick={(e) => handleThemeChange(id, e)}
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
        <div className="pt-2 border-t border-[#ECEAE3] dark:border-[#1E2433]">
          <ChristmasToggleButton variant="full" />
        </div>
      </section>

      {/* Install App (PWA) */}
      <section className="campus-card rounded-3xl p-5 sm:p-6 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-[#2553FF] dark:text-[#6E92FF]" />
            <h2 className="text-sm font-bold text-[#121417] dark:text-white">Campusly App</h2>
          </div>
          <span className="text-[11px] font-mono text-slate-400">
            Build {getCurrentBuildId()}
          </span>
        </div>
        <PWAInstallButton variant="settings" />
        <div className="pt-2 border-t border-[#ECEAE3] dark:border-[#1E2433] flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {pwaUpdateMsg || 'Updates install automatically whenever you open or resume the app.'}
          </p>
          <button
            type="button"
            disabled={checkingPwaUpdate}
            onClick={async () => {
              setCheckingPwaUpdate(true);
              setPwaUpdateMsg('Checking for latest version...');
              const res = await checkForPwaUpdateNow({ force: true });
              setCheckingPwaUpdate(false);
              if (res === 'updated') {
                setPwaUpdateMsg('Updating to latest version...');
              } else if (res === 'offline') {
                setPwaUpdateMsg('Offline — will update automatically when reconnected.');
              } else if (res === 'up-to-date') {
                setPwaUpdateMsg('You are on the latest version.');
              } else {
                setPwaUpdateMsg('Could not check right now. Try again shortly.');
              }
            }}
            className="min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 rounded-xl border border-slate-900/10 dark:border-white/10 text-xs font-semibold inline-flex items-center gap-1.5 hover:border-[#2553FF]/40 transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checkingPwaUpdate ? 'animate-spin' : ''}`} />
            <span>{checkingPwaUpdate ? 'Checking...' : 'Check for updates'}</span>
          </button>
        </div>
      </section>

      {/* Live & Background Push Notifications */}
      <section className="campus-card rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BellRing className="w-4 h-4 text-[#2553FF] dark:text-[#6E92FF]" />
            <h2 className="text-sm font-bold text-[#121417] dark:text-white">
              Background Push Notifications
            </h2>
          </div>
          <button
            type="button"
            disabled={testingPush || !pushDiag?.serverSync.totalDevices}
            onClick={() => void handleSendRealTestPush()}
            className="min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 rounded-xl border border-slate-900/10 dark:border-white/10 text-xs font-semibold inline-flex items-center gap-1.5 hover:border-[#2553FF]/40 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{testingPush ? 'Sending...' : 'Send test push'}</span>
          </button>
        </div>

        {/* Clear browser permission & push subscription status */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="rounded-2xl bg-[#F7F6F2] dark:bg-[#0D111A] border border-[#ECEAE3] dark:border-[#1E2433] px-3.5 py-2.5">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Browser permission
            </p>
            <p className="text-xs font-semibold text-[#121417] dark:text-white mt-0.5">
              {notifPermission === 'granted'
                ? 'Allowed'
                : notifPermission === 'denied'
                  ? 'Blocked in browser settings'
                  : notifPermission === 'unsupported'
                    ? 'Not supported in this browser'
                    : 'Not requested yet'}
            </p>
          </div>
          <div className="rounded-2xl bg-[#F7F6F2] dark:bg-[#0D111A] border border-[#ECEAE3] dark:border-[#1E2433] px-3.5 py-2.5">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Push subscription status
            </p>
            <p className="text-xs font-semibold text-[#121417] dark:text-white mt-0.5">
              {!pushDiag
                ? 'Checking...'
                : pushDiag.iosNeedsHomeScreen
                  ? 'Add to Home Screen required (iOS 16.4+)'
                  : !pushDiag.vapidConfigured
                    ? 'VAPID public key missing in build'
                    : pushDiag.hasLocalSubscription &&
                        pushDiag.applicationServerKeyMatches &&
                        pushDiag.serverSync.currentDeviceSynced
                      ? `Active & synced (${pushDiag.serverSync.totalDevices} device${pushDiag.serverSync.totalDevices === 1 ? '' : 's'})`
                      : pushDiag.hasLocalSubscription && !pushDiag.applicationServerKeyMatches
                        ? 'Needs re-sync (VAPID key changed)'
                        : pushDiag.hasLocalSubscription
                          ? 'Subscribed locally — not synced to server'
                          : 'Not subscribed on this device'}
            </p>
          </div>
        </div>

        {/* Contextual guidance for embedded preview, iOS Safari, or denied browser permission */}
        {(embedded || pushDiag?.iosNeedsHomeScreen || notifPermission === 'denied') &&
          notifPermission !== 'granted' && (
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
                    className="min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 rounded-xl campus-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <span>Open full tab</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                ) : notifPermission === 'denied' ? (
                  <button
                    type="button"
                    onClick={() => void handleRecheckPermission()}
                    className="min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 rounded-xl campus-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Re-check</span>
                  </button>
                ) : null}
              </div>
            </div>
          )}

        {/* Explicit Enable / Re-sync / Disable actions */}
        <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
          {!(
            notifPermission === 'granted' &&
            pushDiag?.hasLocalSubscription &&
            pushDiag?.applicationServerKeyMatches &&
            pushDiag?.serverSync.currentDeviceSynced
          ) ? (
            <button
              type="button"
              disabled={busyPush || embedded || Boolean(pushDiag?.iosNeedsHomeScreen) || notifPermission === 'unsupported'}
              onClick={() => void handleEnablePush(Boolean(pushDiag?.hasLocalSubscription && !pushDiag?.applicationServerKeyMatches))}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-xl campus-btn-primary text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <BellRing className="w-3.5 h-3.5" />
              <span>
                {busyPush
                  ? 'Registering...'
                  : notifPermission === 'granted' && pushDiag?.hasLocalSubscription
                    ? 'Re-sync push subscription'
                    : 'Enable push notifications'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              disabled={busyPush}
              onClick={() => void handleEnablePush(true)}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-[38px] px-3.5 py-1.5 rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busyPush ? 'animate-spin' : ''}`} />
              <span>Refresh subscription</span>
            </button>
          )}

          {(pushDiag?.hasLocalSubscription || notifPrefs.browserEnabled) && (
            <button
              type="button"
              disabled={busyPush}
              onClick={() => void handleDisablePush()}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-[38px] px-3.5 py-1.5 rounded-xl border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-rose-500/[0.06] transition-colors cursor-pointer disabled:opacity-50"
            >
              <span>Disable on this device</span>
            </button>
          )}
        </div>

        <label className="min-h-[48px] flex items-center justify-between gap-4 py-1.5 cursor-pointer">
          <div>
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              In-app live banners
            </p>
            <p className="text-xs text-slate-500">
              Slide in clickable alerts while you are actively browsing Campusly.
            </p>
          </div>
          <input
            type="checkbox"
            checked={notifPrefs.inAppBanners}
            onChange={(e) => updateDeviceNotifPref({ inAppBanners: e.target.checked })}
            className="w-5 h-5 sm:w-4 sm:h-4 accent-[#2553FF] shrink-0"
          />
        </label>

        <label className="min-h-[48px] flex items-center justify-between gap-4 py-1.5 cursor-pointer">
          <div>
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Alert chime sound
            </p>
            <p className="text-xs text-slate-500">
              Play a soft tone when a new notification arrives while Campusly is open.
            </p>
          </div>
          <input
            type="checkbox"
            checked={notifPrefs.soundEnabled}
            onChange={(e) => updateDeviceNotifPref({ soundEnabled: e.target.checked })}
            className="w-5 h-5 sm:w-4 sm:h-4 accent-[#2553FF] shrink-0"
          />
        </label>

        <div className="pt-2 border-t border-[#ECEAE3] dark:border-[#1E2433] grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="min-h-[48px] flex items-center justify-between gap-3 rounded-2xl bg-[#F7F6F2] dark:bg-[#0D111A] border border-[#ECEAE3] dark:border-[#1E2433] px-3.5 py-2.5 cursor-pointer">
            <span className="text-xs font-semibold text-[#121417] dark:text-slate-100">
              Direct messages
            </span>
            <input
              type="checkbox"
              checked={notifPrefs.notifyMessages}
              onChange={(e) => updateDeviceNotifPref({ notifyMessages: e.target.checked })}
              className="w-5 h-5 sm:w-4 sm:h-4 accent-[#2553FF] shrink-0"
            />
          </label>
          <label className="min-h-[48px] flex items-center justify-between gap-3 rounded-2xl bg-[#F7F6F2] dark:bg-[#0D111A] border border-[#ECEAE3] dark:border-[#1E2433] px-3.5 py-2.5 cursor-pointer">
            <span className="text-xs font-semibold text-[#121417] dark:text-slate-100">
              Follows, stories, quests & replies
            </span>
            <input
              type="checkbox"
              checked={notifPrefs.notifySocial}
              onChange={(e) => updateDeviceNotifPref({ notifySocial: e.target.checked })}
              className="w-5 h-5 sm:w-4 sm:h-4 accent-[#2553FF] shrink-0"
            />
          </label>
        </div>

        {notifFeedback && (
          <p
            className={`text-xs font-medium leading-relaxed ${
              notifFeedback.tone === 'err'
                ? 'text-rose-600 dark:text-rose-400'
                : notifFeedback.tone === 'warn'
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {notifFeedback.text}
          </p>
        )}

        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
          Background push uses your browser&apos;s persistent service worker. Delivery depends on OS
          power settings and will be suppressed if notifications are muted in system settings or the
          app is force-stopped.
        </p>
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

        <label className="min-h-[48px] flex items-center justify-between gap-4 py-1.5 cursor-pointer">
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
            className="w-5 h-5 sm:w-4 sm:h-4 accent-[#2553FF] shrink-0"
          />
        </label>

        <label className="min-h-[48px] flex items-center justify-between gap-4 py-1.5 cursor-pointer">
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
            className="w-5 h-5 sm:w-4 sm:h-4 accent-[#2553FF] shrink-0"
          />
        </label>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 py-1">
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
            className="w-full sm:w-auto min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-[16px] sm:text-xs rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
          >
            <option value="everyone">All students</option>
            <option value="following">People I follow</option>
          </select>
        </div>
      </section>

      {/* Admin-Only Accounts & Emails Directory */}
      {profile.isAdmin && (
        <section className="campus-card rounded-3xl p-5 sm:p-6">
          <AdminAccountsPanel onOpenProfile={onOpenProfile} />
        </section>
      )}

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
                className="min-h-[44px] px-3.5 py-2.5 text-[16px] sm:text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
              />
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Confirm new password"
                className="min-h-[44px] px-3.5 py-2.5 text-[16px] sm:text-sm rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-[#F7F6F2] dark:bg-[#0D111A] focus:border-[#2553FF] outline-none"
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
              disabled={changingPw}
              className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-xl bg-[#121417] dark:bg-white text-white dark:text-[#121417] text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50"
            >
              {changingPw ? 'Updating...' : 'Update password'}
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
            className="min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] hover:bg-slate-50 dark:hover:bg-slate-800/60 text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer"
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
              className="min-h-[44px] sm:min-h-0 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:underline flex items-center gap-1.5 cursor-pointer"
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
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={deletingAccount}
                  onClick={() => setDeleteConfirm(false)}
                  className="min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131822] cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deletingAccount}
                  onClick={async () => {
                    if (deletingAccount) return;
                    setDeletingAccount(true);
                    setDeleteError(null);
                    try {
                      await deleteAccount();
                    } catch (err) {
                      setDeleteError(
                        err instanceof Error
                          ? err.message
                          : 'Please sign out and sign back in to confirm account deletion.',
                      );
                    } finally {
                      setDeletingAccount(false);
                    }
                  }}
                  className="min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 text-white cursor-pointer disabled:opacity-50"
                >
                  {deletingAccount ? 'Deleting...' : 'Confirm permanent deletion'}
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
