import React, { useState } from 'react';
import {
  AlertTriangle,
  KeyRound,
  LogOut,
  Monitor,
  Moon,
  Shield,
  Smartphone,
  Sun,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTheme, type ThemePreference } from '../contexts/ThemeContext';
import { PWAInstallButton } from './PWAInstallButton';

export function SettingsView() {
  const {
    firebaseUser,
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

  if (!profile || !firebaseUser) return null;

  const isPasswordProvider = firebaseUser.providerData.some(
    (p) => p.providerId === 'password',
  );

  const handleThemeChange = async (next: ThemePreference) => {
    setTheme(next); // Immediate UI change (<16ms)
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
          Manage your appearance, privacy, notifications, and active session.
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
              className={`min-h-[44px] px-3 py-2.5 rounded-2xl border text-xs font-semibold flex items-center justify-center gap-2 transition-all ${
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
              {firebaseUser.email}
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
              Approve new followers before they can see your posts.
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
              className="px-4 py-2 rounded-xl bg-[#121417] dark:bg-white text-white dark:text-[#121417] text-xs font-semibold hover:opacity-90 transition-opacity"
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
              Active on this browser · Provider:{' '}
              {firebaseUser.providerData[0]?.providerId || 'email'}
            </p>
          </div>
          <button
            type="button"
            onClick={logout}
            className="min-h-[40px] px-4 py-2 rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] hover:bg-slate-50 dark:hover:bg-slate-800/60 text-xs font-semibold flex items-center gap-2 transition-colors"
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
              className="text-xs font-semibold text-rose-600 dark:text-rose-400 hover:underline flex items-center gap-1.5"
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
                  className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131822]"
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
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 text-white"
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
