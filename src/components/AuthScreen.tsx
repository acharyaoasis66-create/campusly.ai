import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  MailCheck,
  Moon,
  Sun,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { CAMPUS_IMAGES } from '../lib/constants';
import { PipMascot } from './PipMascot';
import { PWAInstallButton } from './PWAInstallButton';

type AuthMode = 'signin' | 'signup' | 'reset';
type ScreenView = 'landing' | 'auth';

export function AuthScreen() {
  const {
    pendingConfirmationEmail,
    isPasswordRecovery,
    signUpWithEmail,
    signInWithEmail,
    sendResetEmail,
    resendVerificationEmail,
    clearPendingConfirmation,
    changePassword,
  } = useAuth();
  const { resolvedTheme, toggleTheme } = useTheme();

  const [screen, setScreen] = useState<ScreenView>('landing');
  const [mode, setMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const passwordRules = [
    { label: 'At least 8 characters', ok: password.length >= 8 },
    {
      label: 'Contains a letter and a number',
      ok: /[a-zA-Z]/.test(password) && /\d/.test(password),
    },
  ];

  const openAuth = (nextMode: AuthMode) => {
    setMode(nextMode);
    setError(null);
    setInfo(null);
    setScreen('auth');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const scrollToSection = (sectionId: string) => {
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  // Password recovery completion view when user clicks Supabase reset link
  if (isPasswordRecovery) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F5F0] dark:bg-[#0A0D13] px-4 py-12">
        <div className="max-w-md w-full campus-card rounded-3xl p-7 sm:p-8 space-y-5">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[#EEF2FF] dark:bg-[#1A2542] text-[#2553FF] dark:text-[#6B8FFF] flex items-center justify-center">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-display text-xl font-bold text-[#121417] dark:text-white">
                Set a new password
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Choose a strong password for your Campusly account.
              </p>
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-xl p-3">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setError(null);
              if (!passwordRules.every((r) => r.ok)) {
                setError('Please satisfy all password requirements.');
                return;
              }
              if (password !== confirmPassword) {
                setError('Passwords do not match.');
                return;
              }
              setBusy(true);
              try {
                await changePassword(password);
                setPassword('');
                setConfirmPassword('');
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Unable to update password.');
              } finally {
                setBusy(false);
              }
            }}
            className="space-y-4"
          >
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                New Password
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter new password"
                className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-900/10 dark:border-white/10 bg-[#F8F7F4] dark:bg-[#0A0D13] text-[#121417] dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Confirm Password
              </label>
              <input
                type="password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repeat new password"
                className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-900/10 dark:border-white/10 bg-[#F8F7F4] dark:bg-[#0A0D13] text-[#121417] dark:text-white"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl campus-btn-primary text-sm font-semibold disabled:opacity-60"
            >
              {busy ? 'Updating...' : 'Update password & enter Campusly'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // Pending email confirmation view (shown when Supabase email confirmation is enabled)
  if (pendingConfirmationEmail) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F5F0] dark:bg-[#0A0D13] px-4 py-12">
        <div className="max-w-md w-full campus-card rounded-3xl p-7 sm:p-8 space-y-5">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[#EEF2FF] dark:bg-[#1A2542] text-[#2553FF] dark:text-[#6B8FFF] flex items-center justify-center">
              <MailCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-xl font-bold text-[#121417] dark:text-white">
                Confirm your student email
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {pendingConfirmationEmail}
              </p>
            </div>
          </div>

          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            We sent a confirmation link to your inbox. Click the link to verify your email address,
            then sign in to enter your campus feed, study rooms, and communities.
          </p>

          {error && (
            <div className="flex items-start gap-2 text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-xl p-3">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {info && (
            <div className="flex items-start gap-2 text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 rounded-xl p-3">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{info}</span>
            </div>
          )}

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => {
                setEmail(pendingConfirmationEmail);
                clearPendingConfirmation();
                setMode('signin');
                setScreen('auth');
                setError(null);
                setInfo('Once you confirm the email link, sign in below.');
              }}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl campus-btn-primary text-sm font-semibold"
            >
              Back to sign in
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError(null);
                try {
                  await resendVerificationEmail(pendingConfirmationEmail);
                  setInfo('Confirmation email resent. Check your inbox and spam folder.');
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Could not resend email.');
                } finally {
                  setBusy(false);
                }
              }}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
            >
              {busy ? 'Sending...' : 'Resend confirmation email'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setBusy(true);

    try {
      if (mode === 'reset') {
        await sendResetEmail(email);
        setInfo('Password reset link sent. Check your inbox to choose a new password.');
      } else if (mode === 'signup') {
        if (!displayName.trim()) throw new Error('Please enter your display name.');
        if (!passwordRules.every((r) => r.ok)) {
          throw new Error('Please satisfy all password requirements.');
        }
        await signUpWithEmail({ email, password, displayName, username });
      } else {
        await signInWithEmail(email, password);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      if (msg.toLowerCase().includes('invalid login credentials')) {
        setError('Invalid email or password. Please check your credentials and try again.');
      } else if (msg.toLowerCase().includes('user already registered')) {
        setError('An account with this email already exists. Try signing in instead.');
      } else {
        setError(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  // Dedicated Editorial Auth View (inspired by calm full-bleed student auth flows)
  if (screen === 'auth') {
    return (
      <div className="min-h-screen bg-[#F6F5F0] dark:bg-[#0A0D13] text-[#121417] dark:text-[#F2F4F8] flex flex-col">
        <header className="w-full max-w-[1320px] mx-auto px-5 sm:px-8 lg:px-12 h-20 flex items-center justify-between gap-8 border-b border-slate-900/10 dark:border-white/10">
          <button
            type="button"
            onClick={() => setScreen('landing')}
            className="font-display text-[26px] font-bold tracking-[-0.04em] text-[#121417] dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            campusly<span className="text-[#2553FF] dark:text-[#6E92FF]">.</span>
          </button>

          <button
            type="button"
            onClick={() => setScreen('landing')}
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-[#2553FF] dark:hover:text-[#6E92FF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to home</span>
          </button>
        </header>

        <main className="flex-1 w-full max-w-[1320px] mx-auto px-5 sm:px-8 lg:px-12 py-12 sm:py-16 flex items-start justify-center">
          <div className="w-full max-w-[440px] space-y-7">
            <div className="space-y-3">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {mode === 'signin'
                  ? 'Member sign in'
                  : mode === 'signup'
                    ? 'Student registration'
                    : 'Account recovery'}
              </p>
              <h1 className="font-display text-[clamp(2.4rem,5vw,3.5rem)] font-semibold tracking-[-0.035em] leading-[1.01] text-[#121417] dark:text-white [text-wrap:balance]">
                {mode === 'signin' ? (
                  <>
                    Welcome{' '}
                    <span className="text-[#2553FF] dark:text-[#6E92FF]">back.</span>
                  </>
                ) : mode === 'signup' ? (
                  <>
                    Make yourself{' '}
                    <span className="text-[#2553FF] dark:text-[#6E92FF]">at home.</span>
                  </>
                ) : (
                  <>
                    Reset your{' '}
                    <span className="text-[#2553FF] dark:text-[#6E92FF]">password.</span>
                  </>
                )}
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {mode === 'signin'
                  ? 'Step back into your campus feed, study rooms, clubs, and conversations.'
                  : mode === 'signup'
                    ? 'Claim your handle and join classmates across feeds, study spaces, and events.'
                    : 'Enter the email address for your account and we will send a secure reset link.'}
              </p>
            </div>

            {mode !== 'reset' && (
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#EAE8DF] dark:bg-[#141A26] border border-slate-900/10 dark:border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    setMode('signin');
                    setError(null);
                    setInfo(null);
                  }}
                  className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    mode === 'signin'
                      ? 'bg-white dark:bg-[#1E2738] text-[#121417] dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-[#121417] dark:hover:text-white'
                  }`}
                >
                  Log in
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('signup');
                    setError(null);
                    setInfo(null);
                  }}
                  className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    mode === 'signup'
                      ? 'bg-white dark:bg-[#1E2738] text-[#121417] dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-[#121417] dark:hover:text-white'
                  }`}
                >
                  Create account
                </button>
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-xl p-3.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {info && (
              <div className="flex items-start gap-2.5 text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 rounded-xl p-3.5">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{info}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'signup' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Display name
                    </label>
                    <input
                      type="text"
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Your name"
                      className="w-full min-h-[46px] px-3.5 py-2.5 text-sm rounded-xl border border-slate-900/15 dark:border-white/15 bg-white dark:bg-[#121722] text-[#121417] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#2553FF]/35 focus:border-[#2553FF] transition-colors"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Username
                    </label>
                    <input
                      type="text"
                      required
                      value={username}
                      onChange={(e) =>
                        setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, ''))
                      }
                      placeholder="yourhandle"
                      className="w-full min-h-[46px] px-3.5 py-2.5 text-sm rounded-xl border border-slate-900/15 dark:border-white/15 bg-white dark:bg-[#121722] text-[#121417] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#2553FF]/35 focus:border-[#2553FF] transition-colors"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Email address
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@university.edu"
                  className="w-full min-h-[46px] px-3.5 py-2.5 text-sm rounded-xl border border-slate-900/15 dark:border-white/15 bg-white dark:bg-[#121722] text-[#121417] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#2553FF]/35 focus:border-[#2553FF] transition-colors"
                />
              </div>

              {mode !== 'reset' && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Password
                    </label>
                    {mode === 'signin' && (
                      <button
                        type="button"
                        onClick={() => {
                          setMode('reset');
                          setError(null);
                          setInfo(null);
                        }}
                        className="text-xs font-semibold text-[#2553FF] dark:text-[#6E92FF] hover:underline cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter password"
                      className="w-full min-h-[46px] pl-3.5 pr-11 py-2.5 text-sm rounded-xl border border-slate-900/15 dark:border-white/15 bg-white dark:bg-[#121722] text-[#121417] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#2553FF]/35 focus:border-[#2553FF] transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-slate-500 hover:text-[#121417] dark:hover:text-white cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {mode === 'signup' && (
                    <div className="mt-2.5 space-y-1.5">
                      {passwordRules.map((rule) => (
                        <p
                          key={rule.label}
                          className={`text-xs flex items-center gap-1.5 ${
                            rule.ok
                              ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>{rule.label}</span>
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[48px] px-5 py-2.5 rounded-xl campus-btn-primary text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
              >
                <span>
                  {busy
                    ? 'Please wait...'
                    : mode === 'signin'
                      ? 'Log in to Campusly'
                      : mode === 'signup'
                        ? 'Create your account'
                        : 'Send reset link'}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            {mode === 'reset' && (
              <div className="pt-2 text-center text-xs text-slate-600 dark:text-slate-400">
                Remembered your password?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setMode('signin');
                    setError(null);
                    setInfo(null);
                  }}
                  className="font-semibold text-[#2553FF] dark:text-[#6E92FF] hover:underline cursor-pointer"
                >
                  Back to log in
                </button>
              </div>
            )}
          </div>
        </main>

        <footer className="w-full max-w-[1320px] mx-auto px-5 sm:px-8 lg:px-12 py-6 border-t border-slate-900/10 dark:border-white/10 flex items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <span>Made for students, made together.</span>
          <button
            type="button"
            onClick={toggleTheme}
            className="inline-flex items-center gap-1.5 font-medium text-slate-600 dark:text-slate-300 hover:text-[#2553FF] dark:hover:text-[#6E92FF] transition-colors cursor-pointer"
          >
            {resolvedTheme === 'dark' ? (
              <>
                <Sun className="w-3.5 h-3.5" />
                <span>Light mode</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5" />
                <span>Dark mode</span>
              </>
            )}
          </button>
        </footer>
      </div>
    );
  }

  // Full Editorial Landing Page
  return (
    <div className="min-h-screen bg-[#F6F5F0] dark:bg-[#0A0D13] text-[#121417] dark:text-[#F2F4F8] flex flex-col">
      {/* Strict 3-Zone Top Bar */}
      <header className="w-full max-w-[1320px] mx-auto px-5 sm:px-8 lg:px-12 h-20 flex items-center justify-between gap-8 border-b border-slate-900/10 dark:border-white/10">
        <a
          href="#commons"
          onClick={(e) => {
            e.preventDefault();
            scrollToSection('commons');
          }}
          className="font-display text-[26px] font-bold tracking-[-0.04em] text-[#121417] dark:text-white whitespace-nowrap shrink-0"
        >
          campusly<span className="text-[#2553FF] dark:text-[#6E92FF]">.</span>
        </a>

        <nav
          aria-label="Primary"
          className="hidden md:flex items-center gap-8 text-sm font-medium text-slate-600 dark:text-slate-300"
        >
          <a
            href="#commons"
            onClick={(e) => {
              e.preventDefault();
              scrollToSection('commons');
            }}
            className="hover:text-[#121417] dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Commons
          </a>
          <a
            href="#manifesto"
            onClick={(e) => {
              e.preventDefault();
              scrollToSection('manifesto');
            }}
            className="hover:text-[#121417] dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Manifesto
          </a>
          <a
            href="#inside"
            onClick={(e) => {
              e.preventDefault();
              scrollToSection('inside');
            }}
            className="hover:text-[#121417] dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Inside
          </a>
          <button
            type="button"
            onClick={() => openAuth('signin')}
            className="hover:text-[#121417] dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Log in
          </button>
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            onClick={() => openAuth('signup')}
            className="min-h-[42px] px-5 py-2 rounded-xl bg-[#121417] dark:bg-[#F2F4F8] text-[#F6F5F0] dark:text-[#0A0D13] hover:bg-[#2553FF] dark:hover:bg-[#6E92FF] dark:hover:text-white text-sm font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Join Campusly</span>
            <ArrowUpRight className="w-4 h-4" />
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1320px] mx-auto px-5 sm:px-8 lg:px-12">
        {/* 1. Editorial Hero Split */}
        <section
          id="commons"
          className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-10 items-stretch py-12 sm:py-16 lg:py-20"
        >
          <div className="lg:col-span-6 flex flex-col justify-between gap-10">
            <div className="space-y-6">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-2">
                <span>Made for the in-between</span>
                <span aria-hidden="true">·</span>
                <span>Student Social Commons</span>
              </p>

              <h1 className="font-display text-[clamp(2.85rem,5.2vw,4.65rem)] font-semibold tracking-[-0.036em] leading-[0.99] text-[#121417] dark:text-white [text-wrap:balance]">
                Your campus.
                <br />
                Your people.
                <br />
                <span className="text-[#2553FF] dark:text-[#6E92FF]">Your kind of place.</span>
              </h1>

              <p className="text-[15px] sm:text-base text-slate-600 dark:text-slate-300 max-w-md leading-[1.75]">
                Find your circle, share what you are making, and see what is happening around you.
                Campusly brings together student feeds, study rooms, communities, events, and
                real-time messaging in one calm place.
              </p>

              <div className="flex flex-wrap items-center gap-6 pt-2">
                <button
                  type="button"
                  onClick={() => openAuth('signup')}
                  className="min-h-[48px] px-6 py-2.5 rounded-xl campus-btn-primary text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Make yourself at home</span>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => openAuth('signin')}
                  className="min-h-[44px] text-sm font-semibold text-[#121417] dark:text-[#F2F4F8] border-b border-slate-900/25 dark:border-white/25 hover:border-[#2553FF] hover:text-[#2553FF] dark:hover:border-[#6E92FF] dark:hover:text-[#6E92FF] pb-0.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Already a member? Log in
                </button>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-900/10 dark:border-white/10 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
              <div className="flex items-center gap-3">
                <span className="w-6 h-px bg-[#2553FF] dark:bg-[#6E92FF]" aria-hidden="true" />
                <span>Good people. Shared study rooms. Real campus life.</span>
              </div>
              <button
                type="button"
                onClick={toggleTheme}
                className="inline-flex items-center gap-1.5 font-medium text-slate-600 dark:text-slate-300 hover:text-[#2553FF] dark:hover:text-[#6E92FF] transition-colors whitespace-nowrap cursor-pointer"
              >
                {resolvedTheme === 'dark' ? (
                  <>
                    <Sun className="w-3.5 h-3.5" />
                    <span>Light</span>
                  </>
                ) : (
                  <>
                    <Moon className="w-3.5 h-3.5" />
                    <span>Dark</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Right Column: Layered Campus Scene + Interactive Pip */}
          <div className="lg:col-span-6 flex">
            <div
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const x = (e.clientX - rect.left) / rect.width - 0.5;
                const y = (e.clientY - rect.top) / rect.height - 0.5;
                setTilt({ rx: -y * 3.5, ry: x * 4.5 });
              }}
              onMouseLeave={() => setTilt({ rx: 0, ry: 0 })}
              style={{
                transform: `perspective(1200px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
              }}
              className="w-full rounded-3xl bg-[#ECEAE2] dark:bg-[#121722] border border-slate-900/10 dark:border-white/10 p-5 sm:p-6 flex flex-col justify-between gap-5 transition-transform duration-200 ease-out will-change-transform"
            >
              {/* Primary Campus Visual */}
              <div className="relative aspect-[16/10] w-full rounded-2xl overflow-hidden bg-gradient-to-br from-[#2553FF]/15 via-slate-200 to-[#F9632B]/15 dark:from-[#2553FF]/25 dark:via-[#192130] dark:to-[#F9632B]/20">
                {!failedImages.heroQuad && (
                  <img
                    src={CAMPUS_IMAGES.heroQuad}
                    alt="Students collaborating on a sunlit university campus quad"
                    referrerPolicy="no-referrer"
                    onError={() => setFailedImages((prev) => ({ ...prev, heroQuad: true }))}
                    className="w-full h-full object-cover"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent" />
                <div className="absolute bottom-4 left-5 right-5 text-white space-y-1">
                  <p className="text-xs font-medium text-white/80">
                    The open commons · For You · Following · My Campus
                  </p>
                  <p className="font-display text-lg sm:text-xl font-semibold leading-snug">
                    Golden hour on the quad, club nights & midnight study jams
                  </p>
                </div>
              </div>

              {/* Architectural Two-Tile Strip (inspired by layered campus scene cards) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <button
                  type="button"
                  onClick={() => scrollToSection('inside')}
                  className="text-left rounded-2xl bg-[#F6F5F0] dark:bg-[#0E131D] border border-slate-900/10 dark:border-white/10 px-4 py-3.5 hover:border-[#2553FF]/45 dark:hover:border-[#6E92FF]/45 transition-colors cursor-pointer"
                >
                  <p className="text-xs font-medium text-[#2553FF] dark:text-[#6E92FF]">
                    Ideas in motion
                  </p>
                  <p className="font-display text-base font-semibold text-[#121417] dark:text-white mt-1">
                    Study together
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                    Course spaces, shared notes, Q&A threads, and live study chat.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => scrollToSection('inside')}
                  className="text-left rounded-2xl bg-[#F6F5F0] dark:bg-[#0E131D] border border-slate-900/10 dark:border-white/10 px-4 py-3.5 hover:border-[#2553FF]/45 dark:hover:border-[#6E92FF]/45 transition-colors cursor-pointer"
                >
                  <p className="text-xs font-medium text-[#F9632B] dark:text-[#FF8A5C]">
                    What&apos;s happening
                  </p>
                  <p className="font-display text-base font-semibold text-[#121417] dark:text-white mt-1">
                    Clubs & campus life
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                    Student collectives, event RSVPs, direct messages, and internships.
                  </p>
                </button>
              </div>

              {/* Interactive Pip Stage */}
              <div className="pt-3 border-t border-slate-900/10 dark:border-white/10 flex items-center justify-between gap-4">
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm font-semibold text-[#121417] dark:text-white">
                    Meet Pip, your campus owl
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Tap, drag, or toss Pip across the screen before heading in.
                  </p>
                </div>
                <div className="shrink-0 -my-2">
                  <PipMascot docked={false} />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 2. Editorial Manifesto ("Room to be all of you.") */}
        <section
          id="manifesto"
          className="border-t border-slate-900/10 dark:border-white/10 pt-8 pb-16 sm:pb-24"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Your life, all in one place</span>
            <span className="font-mono tabular-nums">01 — 03</span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 items-end gap-8 py-10 sm:py-14">
            <h2 className="lg:col-span-6 font-display text-[clamp(2.35rem,4.4vw,3.75rem)] font-semibold tracking-[-0.032em] leading-[1.02] text-[#121417] dark:text-white [text-wrap:balance]">
              Room to be
              <br />
              <span className="text-[#2553FF] dark:text-[#6E92FF]">all of you.</span>
            </h2>

            <p className="lg:col-span-6 lg:pl-10 text-[15px] sm:text-base text-slate-600 dark:text-slate-300 max-w-lg leading-[1.78]">
              Campus is more than lectures and attendance sheets. It is the people you click with,
              the side projects you care about, and the unscripted moments that turn a school into
              yours.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 border-t border-slate-900/10 dark:border-white/10 divide-y md:divide-y-0 md:divide-x divide-slate-900/10 dark:divide-white/10">
            <article className="py-7 md:pr-8 space-y-3">
              <p className="font-mono text-xs font-medium text-[#2553FF] dark:text-[#6E92FF] tabular-nums">
                01.
              </p>
              <h3 className="font-display text-xl font-semibold text-[#121417] dark:text-white">
                Find your circle
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-xs">
                Meet students who share your courses, clubs, and curiosities—whether across the
                hall or across departments.
              </p>
            </article>

            <article className="py-7 md:px-8 space-y-3">
              <p className="font-mono text-xs font-medium text-[#2553FF] dark:text-[#6E92FF] tabular-nums">
                02.
              </p>
              <h3 className="font-display text-xl font-semibold text-[#121417] dark:text-white">
                Put it out there
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-xs">
                Share photos, quick polls, project launches, questions, and everyday wins with the
                people who actually get it.
              </p>
            </article>

            <article className="py-7 md:pl-8 space-y-3">
              <p className="font-mono text-xs font-medium text-[#2553FF] dark:text-[#6E92FF] tabular-nums">
                03.
              </p>
              <h3 className="font-display text-xl font-semibold text-[#121417] dark:text-white">
                Show up together
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-xs">
                Make room for real-time study groups, campus events with instant RSVPs, student
                communities, and new opportunities.
              </p>
            </article>
          </div>
        </section>

        {/* 3. Asymmetric Editorial Showcase ("Inside Campusly") */}
        <section
          id="inside"
          className="border-t border-slate-900/10 dark:border-white/10 pt-8 pb-16 sm:pb-24 space-y-10"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Inside Campusly</span>
            <span>Built for everyday student life</span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* Wide Marquee Photo Card */}
            <div className="lg:col-span-7 relative rounded-3xl overflow-hidden border border-slate-900/10 dark:border-white/10 min-h-[340px] sm:min-h-[420px] bg-gradient-to-br from-slate-200 to-slate-300 dark:from-[#161E2E] dark:to-[#0E131D] flex flex-col justify-end">
              {!failedImages.coffeeStudy && (
                <img
                  src={CAMPUS_IMAGES.coffeeStudy}
                  alt="Students collaborating over laptops and notebooks in a campus coffee lounge"
                  referrerPolicy="no-referrer"
                  onError={() => setFailedImages((prev) => ({ ...prev, coffeeStudy: true }))}
                  className="absolute inset-0 w-full h-full object-cover"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent" />
              <div className="relative z-10 p-6 sm:p-8 text-white max-w-xl space-y-2">
                <p className="text-xs font-medium text-white/80">
                  Study Spaces · Peer Notes · Course Q&A
                </p>
                <h3 className="font-display text-2xl sm:text-3xl font-semibold leading-tight [text-wrap:balance]">
                  Built for exam week and midnight study breakthroughs
                </h3>
                <p className="text-sm text-white/85 leading-relaxed">
                  Organize spaces by subject, trade study guides and past papers, mark accepted
                  answers, and talk live with classmates preparing for the same finals.
                </p>
              </div>
            </div>

            {/* Asymmetric Secondary Editorial Panel */}
            <div className="lg:col-span-5 rounded-3xl overflow-hidden border border-slate-900/10 dark:border-white/10 bg-white dark:bg-[#121722] flex flex-col">
              <div className="relative aspect-[16/10] w-full bg-gradient-to-br from-[#2553FF]/15 to-[#F9632B]/15 dark:from-[#1B253A] dark:to-[#121722]">
                {!failedImages.designClub && (
                  <img
                    src={CAMPUS_IMAGES.designClub}
                    alt="Student design and builder collective collaborating together on campus"
                    referrerPolicy="no-referrer"
                    onError={() => setFailedImages((prev) => ({ ...prev, designClub: true }))}
                    className="w-full h-full object-cover"
                  />
                )}
              </div>
              <div className="p-6 sm:p-7 flex-1 flex flex-col justify-between gap-5">
                <div className="space-y-2">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Communities · Campus Events · Opportunities
                  </p>
                  <h3 className="font-display text-2xl font-semibold text-[#121417] dark:text-white leading-snug">
                    Clubs, meetups, and what comes next
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    Start student-led communities, publish campus workshops and mixers with live
                    RSVPs, and keep a personal tracker for internships, hackathons, and
                    scholarships.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => openAuth('signup')}
                  className="self-start inline-flex items-center gap-1.5 text-sm font-semibold text-[#2553FF] dark:text-[#6E92FF] hover:underline underline-offset-4 cursor-pointer"
                >
                  <span>Start your profile</span>
                  <ArrowUpRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Clean Hairline Capability Rail */}
          <div className="grid grid-cols-1 md:grid-cols-3 border-t border-slate-900/10 dark:border-white/10 divide-y md:divide-y-0 md:divide-x divide-slate-900/10 dark:divide-white/10">
            <div className="py-6 md:pr-8 space-y-1.5">
              <h4 className="font-display text-base font-semibold text-[#121417] dark:text-white">
                Real-time direct messaging
              </h4>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Start 1-to-1 conversations with live delivery, read states, and photo sharing.
              </p>
            </div>
            <div className="py-6 md:px-8 space-y-1.5">
              <h4 className="font-display text-base font-semibold text-[#121417] dark:text-white">
                Privacy on your terms
              </h4>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Choose open or private accounts, approve follow requests, and control who can
                message you.
              </p>
            </div>
            <div className="py-6 md:pl-8 space-y-1.5">
              <h4 className="font-display text-base font-semibold text-[#121417] dark:text-white">
                Installable campus app
              </h4>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Add Campusly to your phone or desktop for full-screen access with light and dark
                themes.
              </p>
            </div>
          </div>
        </section>

        {/* 4. Editorial Closing CTA Band */}
        <section className="border-t border-slate-900/10 dark:border-white/10 py-14 sm:py-20 flex flex-col lg:flex-row lg:items-end justify-between gap-8">
          <div className="space-y-3 max-w-xl">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Open for students
            </p>
            <h2 className="font-display text-[clamp(2rem,3.8vw,3.1rem)] font-semibold tracking-[-0.03em] leading-[1.05] text-[#121417] dark:text-white [text-wrap:balance]">
              Ready to step into the commons?
            </h2>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
              Sign up with your email and handle in seconds, set up your campus profile, and make
              the space yours.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-5 shrink-0">
            <button
              type="button"
              onClick={() => openAuth('signup')}
              className="min-h-[48px] px-6 py-2.5 rounded-xl campus-btn-primary text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <span>Create your account</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => openAuth('signin')}
              className="min-h-[44px] px-2 text-sm font-semibold text-[#121417] dark:text-[#F2F4F8] hover:text-[#2553FF] dark:hover:text-[#6E92FF] transition-colors whitespace-nowrap cursor-pointer"
            >
              Log in
            </button>
          </div>
        </section>
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="w-full max-w-[1320px] mx-auto px-5 sm:px-8 lg:px-12 py-8 border-t border-slate-900/10 dark:border-white/10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <a
            href="#commons"
            onClick={(e) => {
              e.preventDefault();
              scrollToSection('commons');
            }}
            className="font-display text-xl font-bold tracking-[-0.04em] text-[#121417] dark:text-white whitespace-nowrap"
          >
            campusly<span className="text-[#2553FF] dark:text-[#6E92FF]">.</span>
          </a>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Made for students, made together.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <PWAInstallButton variant="compact" />
          <button
            type="button"
            onClick={() => openAuth('signup')}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#2553FF] dark:text-[#6E92FF] hover:underline underline-offset-4 whitespace-nowrap cursor-pointer"
          >
            <span>Come on in</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </footer>
    </div>
  );
}
