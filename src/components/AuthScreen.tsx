import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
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

  const passwordRules = [
    { label: 'At least 8 characters', ok: password.length >= 8 },
    {
      label: 'Contains a letter and a number',
      ok: /[a-zA-Z]/.test(password) && /\d/.test(password),
    },
  ];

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
                className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-900/10 dark:border-white/10 bg-[#F8F7F4] dark:bg-[#0A0D13]"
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
                className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-900/10 dark:border-white/10 bg-[#F8F7F4] dark:bg-[#0A0D13]"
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
            then sign in to unlock posting, messaging, and communities on Campusly.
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
        setInfo('Password reset link sent! Check your inbox to choose a new password.');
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

  return (
    <div className="min-h-screen bg-[#F6F5F0] dark:bg-[#0A0D13] text-[#121417] dark:text-[#F2F4F8] flex flex-col">
      {/* 3-Zone Top Bar */}
      <header className="w-full max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8 border-b border-slate-900/[0.06] dark:border-white/[0.06]">
        <a
          href="#campus-commons"
          className="inline-flex items-center gap-2.5 font-display text-xl font-bold tracking-tight whitespace-nowrap shrink-0"
        >
          <span className="w-7 h-7 rounded-lg bg-[#2553FF] text-white flex items-center justify-center shadow-sm">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M16.5 7.5A6.5 6.5 0 1 0 16.5 16.5"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
              />
              <circle cx="17.5" cy="12" r="2.2" fill="#F9632B" />
            </svg>
          </span>
          <span>Campusly</span>
        </a>

        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-400">
          <a
            href="#campus-commons"
            className="hover:text-[#121417] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Communities
          </a>
          <a
            href="#campus-commons"
            className="hover:text-[#121417] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Study Spaces
          </a>
          <a
            href="#campus-commons"
            className="hover:text-[#121417] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Messaging
          </a>
          <a
            href="#campus-commons"
            className="hover:text-[#121417] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Opportunities
          </a>
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          <PWAInstallButton variant="compact" />
          <button
            type="button"
            onClick={toggleTheme}
            className="min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-xl border border-slate-900/10 dark:border-white/10 bg-white dark:bg-[#121722] hover:bg-slate-50 dark:hover:bg-[#192130] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            {resolvedTheme === 'dark' ? (
              <>
                <Sun className="w-3.5 h-3.5 text-amber-400" />
                <span>Light</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5 text-[#2553FF]" />
                <span>Dark</span>
              </>
            )}
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-8 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
        {/* Editorial Left Column */}
        <div className="lg:col-span-7 space-y-6" id="campus-commons">
          <div className="space-y-3.5">
            <p className="text-xs font-semibold text-[#2553FF] dark:text-[#6E92FF] flex items-center gap-2">
              <span>Student Social Commons</span>
              <span aria-hidden="true" className="text-slate-400">
                ·
              </span>
              <span className="text-slate-500 dark:text-slate-400">Real-Time Campus Life</span>
            </p>
            <h1 className="font-display text-4xl sm:text-[52px] font-bold tracking-[-0.03em] text-[#121417] dark:text-white leading-[1.04] [text-wrap:balance]">
              Your campus. Your people. Your world.
            </h1>
            <p className="text-base sm:text-[17px] text-slate-600 dark:text-slate-300 max-w-xl leading-relaxed">
              Where dorm updates, student clubs, midnight study rooms, campus events, and direct
              messages live together—fast, personal, and built only for students.
            </p>
          </div>

          {/* Interactive 3D-Tilt Editorial Showcase Card + Pip */}
          <div
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const x = (e.clientX - rect.left) / rect.width - 0.5;
              const y = (e.clientY - rect.top) / rect.height - 0.5;
              setTilt({ rx: -y * 5, ry: x * 7 });
            }}
            onMouseLeave={() => setTilt({ rx: 0, ry: 0 })}
            style={{
              transform: `perspective(1100px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
            }}
            className="relative campus-card rounded-3xl overflow-hidden transition-transform duration-200 ease-out will-change-transform"
          >
            <div className="relative aspect-[16/9] w-full overflow-hidden bg-slate-200 dark:bg-slate-800">
              <img
                src={CAMPUS_IMAGES.heroQuad}
                alt="Students collaborating on a sunlit university campus quad"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
              <div className="absolute bottom-4 left-5 right-5 flex items-end justify-between gap-4 text-white">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-white/80">
                    For You · Following · My Campus
                  </p>
                  <p className="font-display text-lg sm:text-xl font-bold leading-snug truncate">
                    Golden hour on the quad, live study jams & club nights
                  </p>
                </div>
              </div>
            </div>

            <div className="px-5 py-4 flex items-center justify-between gap-4 bg-white dark:bg-[#121722]">
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-semibold text-[#121417] dark:text-white truncate">
                  Meet Pip — tap or toss our campus owl
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Social Feed · 1-to-1 DMs · Study Q&A · Internships
                </p>
              </div>
              <div className="shrink-0 -my-2">
                <PipMascot docked={false} />
              </div>
            </div>
          </div>

          {/* Secondary Editorial Photo Strip */}
          <div className="grid grid-cols-2 gap-3.5">
            <div className="relative aspect-[16/9] rounded-2xl overflow-hidden border border-slate-900/10 dark:border-white/10 bg-slate-200 dark:bg-slate-800">
              <img
                src={CAMPUS_IMAGES.coffeeStudy}
                alt="Students working together in a campus coffee lounge"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/15 to-transparent" />
              <p className="absolute bottom-2.5 left-3.5 right-3 text-xs font-semibold text-white truncate">
                Study Spaces & Peer Notes
              </p>
            </div>
            <div className="relative aspect-[16/9] rounded-2xl overflow-hidden border border-slate-900/10 dark:border-white/10 bg-slate-200 dark:bg-slate-800">
              <img
                src={CAMPUS_IMAGES.designClub}
                alt="Creative design collective collaborating on campus"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/15 to-transparent" />
              <p className="absolute bottom-2.5 left-3.5 right-3 text-xs font-semibold text-white truncate">
                Clubs, Builders & Campus Events
              </p>
            </div>
          </div>
        </div>

        {/* Auth Form Right Column */}
        <div className="lg:col-span-5">
          <div className="campus-card rounded-3xl p-6 sm:p-8 space-y-6">
            {/* Segmented Mode Toggle */}
            {mode !== 'reset' ? (
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#EFECE5] dark:bg-[#0A0D13] rounded-2xl">
                <button
                  type="button"
                  onClick={() => {
                    setMode('signin');
                    setError(null);
                    setInfo(null);
                  }}
                  className={`min-h-[38px] rounded-xl text-xs font-semibold transition-all ${
                    mode === 'signin'
                      ? 'bg-white dark:bg-[#192130] text-[#121417] dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-[#121417] dark:hover:text-white'
                  }`}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('signup');
                    setError(null);
                    setInfo(null);
                  }}
                  className={`min-h-[38px] rounded-xl text-xs font-semibold transition-all ${
                    mode === 'signup'
                      ? 'bg-white dark:bg-[#192130] text-[#121417] dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-[#121417] dark:hover:text-white'
                  }`}
                >
                  Create account
                </button>
              </div>
            ) : null}

            <div>
              <h2 className="font-display text-2xl font-bold text-[#121417] dark:text-white">
                {mode === 'signin'
                  ? 'Welcome back'
                  : mode === 'signup'
                    ? 'Join your campus'
                    : 'Reset password'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {mode === 'signin'
                  ? 'Jump back into your campus feed, clubs, and chats.'
                  : mode === 'signup'
                    ? 'Claim your handle and meet classmates in seconds.'
                    : 'Enter your email to receive a secure reset link.'}
              </p>
            </div>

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

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'signup' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Display Name
                    </label>
                    <input
                      type="text"
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Your name"
                      className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-900/10 dark:border-white/10 bg-[#F8F7F4] dark:bg-[#0A0D13] focus:outline-none focus:ring-2 focus:ring-[#2553FF]/40 focus:border-[#2553FF] transition-colors"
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
                      className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-900/10 dark:border-white/10 bg-[#F8F7F4] dark:bg-[#0A0D13] focus:outline-none focus:ring-2 focus:ring-[#2553FF]/40 focus:border-[#2553FF] transition-colors"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Email Address
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@university.edu"
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border border-slate-900/10 dark:border-white/10 bg-[#F8F7F4] dark:bg-[#0A0D13] focus:outline-none focus:ring-2 focus:ring-[#2553FF]/40 focus:border-[#2553FF] transition-colors"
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
                        className="text-xs font-semibold text-[#2553FF] dark:text-[#6E92FF] hover:underline"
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
                      className="w-full min-h-[44px] pl-3.5 pr-11 py-2 text-sm rounded-xl border border-slate-900/10 dark:border-white/10 bg-[#F8F7F4] dark:bg-[#0A0D13] focus:outline-none focus:ring-2 focus:ring-[#2553FF]/40 focus:border-[#2553FF] transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-slate-500 hover:text-[#121417] dark:hover:text-white"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {mode === 'signup' && (
                    <div className="mt-2 space-y-1">
                      {passwordRules.map((rule) => (
                        <p
                          key={rule.label}
                          className={`text-[11px] flex items-center gap-1.5 ${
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
                className="w-full min-h-[46px] px-4 py-2.5 rounded-xl campus-btn-primary text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <span>
                  {busy
                    ? 'Please wait...'
                    : mode === 'signin'
                      ? 'Sign in'
                      : mode === 'signup'
                        ? 'Create account'
                        : 'Send reset email'}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            {mode === 'reset' && (
              <div className="pt-1 text-center text-xs text-slate-600 dark:text-slate-400">
                Remembered your password?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setMode('signin');
                    setError(null);
                    setInfo(null);
                  }}
                  className="font-semibold text-[#2553FF] dark:text-[#6E92FF] hover:underline"
                >
                  Back to sign in
                </button>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
