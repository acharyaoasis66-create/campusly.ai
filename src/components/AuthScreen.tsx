import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Bell,
  BookOpen,
  Calendar,
  CheckCircle2,
  Eye,
  EyeOff,
  Home,
  KeyRound,
  Link2,
  Lock,
  MailCheck,
  MessageSquare,
  Moon,
  Smartphone,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { CAMPUS_IMAGES } from '../lib/constants';
import {
  captureInviteTokenFromUrl,
  clearPendingInviteToken,
  fetchGroupInvitePreview,
} from '../lib/groupInvites';
import type { GroupInvitePreview } from '../types/campusly';
import { Avatar } from './Avatar';
import { BrandMark } from './BrandMark';
import { PipMascot } from './PipMascot';
import { PWAInstallButton } from './PWAInstallButton';

type AuthMode = 'signin' | 'signup' | 'reset';
type ScreenView = 'landing' | 'auth';
type TourTabId = 'feed' | 'study' | 'chat' | 'clubs';

const TOUR_TABS: Array<{
  id: TourTabId;
  label: string;
  eyebrow: string;
  title: string;
  description: string;
  points: string[];
  image: string;
  imageAlt: string;
  ctaLabel: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'feed',
    label: 'Stories & Feed',
    eyebrow: '24h Stories · For You · Following · My Campus',
    title: 'Your campus pulse in stories, polls, and calm streams',
    description:
      'Share 24-hour photo and video stories right above the feed, post campus polls and project updates, and switch between everyone on campus, people you follow, and your Saved archive.',
    points: [
      'Full-screen 24-hour photo & video stories with viewer lists and reactions',
      'Pinch-to-zoom mobile photo viewer and real-time campus polls',
      'Clean chronological and campus-scoped feeds with zero algorithm clutter',
    ],
    image: CAMPUS_IMAGES.heroQuad,
    imageAlt: 'Students sharing campus updates on a sunlit university quad',
    ctaLabel: 'Open your campus feed',
    Icon: Home,
  },
  {
    id: 'chat',
    label: 'Notes & DMs',
    eyebrow: '24h Notes · Live Presence · Reactions · File Sharing',
    title: 'Floating campus notes and instant student DMs',
    description:
      'Drop a 60-character note above the inbox when you are at the library or grabbing coffee, then jump into real-time 1-to-1 threads with replies, emoji reactions, photos, study files, and typing indicators.',
    points: [
      '24-hour floating Notes above your inbox—tap any classmate note to reply',
      'Replies, message reactions, edits, file attachments, and read receipts',
      'Background push alerts, conversation pinning, muting, and DM privacy controls',
    ],
    image: CAMPUS_IMAGES.designClub,
    imageAlt: 'Students talking and collaborating together in a campus studio',
    ctaLabel: 'Start chatting on Campusly',
    Icon: MessageSquare,
  },
  {
    id: 'study',
    label: 'Study Rooms',
    eyebrow: 'Course Spaces · Notes · Q&A · Focus Timer',
    title: 'Built for exam week and late-night breakthroughs',
    description:
      'Create dedicated rooms by subject or course code. Trade study guides and past papers, ask questions with accepted answers, chat live with classmates, and run Pip’s 25-minute Pomodoro timer.',
    points: [
      'Course-organized resources, guides, and past papers',
      'Peer Q&A threads where authors mark the best answer',
      'Live room chat plus Pip’s built-in 25m/5m focus timer',
    ],
    image: CAMPUS_IMAGES.coffeeStudy,
    imageAlt: 'Students collaborating with laptops and notebooks in a campus coffee lounge',
    ctaLabel: 'Start a study room',
    Icon: BookOpen,
  },
  {
    id: 'clubs',
    label: 'Clubs & Events',
    eyebrow: 'Communities · Campus RSVPs · Opportunity Tracker',
    title: 'Find your club, show up, and track what comes next',
    description:
      'Launch student communities for your dorm, major, or hobby, publish workshops and campus nights with live RSVPs, and track internships, hackathons, and scholarships from saved to accepted.',
    points: [
      'Public or private student communities with owner & moderator roles',
      'Campus event listings with one-tap Going / Interested RSVPs',
      'Personal tracker for internships, hackathons, and scholarships',
    ],
    image: CAMPUS_IMAGES.designClub,
    imageAlt: 'Student collective hosting a campus design and builder session',
    ctaLabel: 'Explore clubs & events',
    Icon: Calendar,
  },
];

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
  const [tourTab, setTourTab] = useState<TourTabId>('feed');
  const [claimHandle, setClaimHandle] = useState('');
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
  const [invitePreview, setInvitePreview] = useState<GroupInvitePreview | null>(null);
  const [inviteDismissed, setInviteDismissed] = useState(false);

  useEffect(() => {
    const token = captureInviteTokenFromUrl();
    if (!token) return;
    let active = true;
    void fetchGroupInvitePreview(token)
      .then((preview) => {
        if (!active) return;
        setInvitePreview(preview);
        if (preview.valid) {
          setMode('signup');
          setScreen('auth');
        }
      })
      .catch(() => {
        // Keep token stored so post-login modal can retry or explain
      });
    return () => {
      active = false;
    };
  }, []);

  const dismissInviteBanner = () => {
    clearPendingInviteToken();
    setInviteDismissed(true);
    setInvitePreview(null);
  };

  const passwordRules = [
    { label: 'At least 8 characters', ok: password.length >= 8 },
    {
      label: 'Contains a letter and a number',
      ok: /[a-zA-Z]/.test(password) && /\d/.test(password),
    },
  ];

  const openAuth = (nextMode: AuthMode, prefilledHandle?: string) => {
    setMode(nextMode);
    setError(null);
    setInfo(null);
    if (prefilledHandle) {
      const clean = prefilledHandle.toLowerCase().replace(/[^a-z0-9_.]/g, '').slice(0, 28);
      if (clean.length >= 3) {
        setUsername(clean);
        setInfo(`Claiming @${clean} — finish your student account below.`);
      }
    }
    setScreen('auth');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleClaimSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    openAuth('signup', claimHandle);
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
      <div className="min-h-[100dvh] pt-safe pb-safe flex items-center justify-center campus-canvas-bg px-4 py-12">
        <div className="max-w-md w-full campus-card rounded-[28px] p-7 sm:p-8 space-y-5">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 flex items-center justify-center">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-display text-xl font-bold text-[#0F172A] dark:text-white">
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
              if (busy) return;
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
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter new password"
                className="w-full min-h-[46px] px-3.5 py-2 text-[16px] sm:text-sm rounded-xl border border-slate-900/10 dark:border-white/10 bg-[#F8F7F4] dark:bg-[#0A0D13] text-[#121417] dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Confirm Password
              </label>
              <input
                type="password"
                required
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repeat new password"
                className="w-full min-h-[46px] px-3.5 py-2 text-[16px] sm:text-sm rounded-xl border border-slate-900/10 dark:border-white/10 bg-[#F8F7F4] dark:bg-[#0A0D13] text-[#121417] dark:text-white"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[46px] px-4 py-2.5 rounded-xl campus-btn-primary text-sm font-semibold disabled:opacity-60 cursor-pointer"
            >
              {busy ? 'Updating...' : 'Update password & enter Campusly'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // Pending email confirmation view
  if (pendingConfirmationEmail) {
    return (
      <div className="min-h-[100dvh] pt-safe pb-safe flex items-center justify-center campus-canvas-bg px-4 py-12">
        <div className="max-w-md w-full campus-card rounded-[28px] p-7 sm:p-8 space-y-5">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 flex items-center justify-center">
              <MailCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-xl font-bold text-[#0F172A] dark:text-white">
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
              className="w-full min-h-[46px] px-4 py-2.5 rounded-xl campus-btn-primary text-sm font-semibold cursor-pointer"
            >
              Back to sign in
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                if (busy) return;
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
              className="w-full min-h-[46px] px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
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
    if (busy) return;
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

  // Dedicated Flagship Split-Stage Auth View
  if (screen === 'auth') {
    return (
      <div className="min-h-[100dvh] pt-safe campus-canvas-bg text-[#0F172A] dark:text-[#F4F6FB] flex flex-col">
        <header className="w-full max-w-[1320px] mx-auto px-4 sm:px-8 lg:px-12 h-16 sm:h-20 flex items-center justify-between gap-4 border-b border-slate-900/[0.07] dark:border-white/[0.08]">
          <button
            type="button"
            onClick={() => setScreen('landing')}
            className="min-h-[44px] inline-flex items-center whitespace-nowrap shrink-0 cursor-pointer"
          >
            <BrandMark size="md" />
          </button>

          <button
            type="button"
            onClick={() => setScreen('landing')}
            className="min-h-[44px] inline-flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to home</span>
          </button>
        </header>

        <main className="flex-1 w-full max-w-[1200px] mx-auto px-5 sm:px-8 lg:px-12 py-8 sm:py-12 flex items-center justify-center animate-campus-fade">
          <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            {/* Desktop Atmospheric Visual Stage */}
            <div className="hidden lg:flex lg:col-span-6 relative rounded-[32px] overflow-hidden campus-card">
              {!failedImages.authVisual && (
                <img
                  src={CAMPUS_IMAGES.coffeeStudy}
                  alt="University students collaborating in a warm campus coffee lounge"
                  referrerPolicy="no-referrer"
                  onError={() => setFailedImages((prev) => ({ ...prev, authVisual: true }))}
                  className="w-full h-full object-cover"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#090D18]/90 via-[#090D18]/35 to-[#090D18]/10" />
              <div className="absolute inset-x-7 bottom-7 text-white space-y-4">
                <p className="text-xs font-medium text-white/80">
                  Stories · Live DMs · Video Calls · Study Rooms · Quests
                </p>
                <h2 className="font-display text-3xl font-bold leading-tight [text-wrap:balance]">
                  The social home built for everyday campus life.
                </h2>
                <div className="flex items-center justify-between gap-4 pt-3 border-t border-white/15">
                  <p className="text-xs text-white/80 leading-relaxed max-w-xs">
                    Sign in to catch up with classmates, drop into study sessions, or jump on a call.
                  </p>
                  <div className="shrink-0 -my-3">
                    <PipMascot docked={false} />
                  </div>
                </div>
              </div>
            </div>

            {/* Crisp Auth Form Card */}
            <div className="lg:col-span-6 flex items-center justify-center">
              <div className="w-full max-w-[460px] campus-card rounded-[28px] p-6 sm:p-8 space-y-6">
                {invitePreview && !inviteDismissed && (
                  <div className="rounded-2xl border border-indigo-500/25 dark:border-indigo-400/30 bg-indigo-50/70 dark:bg-indigo-500/10 p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                          {invitePreview.valid ? (
                            invitePreview.targetType === 'group_chat' ? (
                              <MessageSquare className="w-4 h-4" />
                            ) : (
                              <Users className="w-4 h-4" />
                            )
                          ) : (
                            <Link2 className="w-4 h-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                            {invitePreview.valid
                              ? invitePreview.targetType === 'group_chat'
                                ? 'Group chat invite'
                                : 'Community invite'
                              : 'Invite link unavailable'}
                          </p>
                          <p className="font-display text-sm font-bold text-[#0F172A] dark:text-white truncate">
                            {invitePreview.valid
                              ? invitePreview.name || 'Campusly Group'
                              : invitePreview.reason || 'This link has expired or been revoked.'}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={dismissInviteBanner}
                        aria-label="Dismiss invitation"
                        className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {invitePreview.valid && (
                      <div className="flex items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-300">
                        <div className="flex items-center gap-2 min-w-0">
                          {invitePreview.inviterName && (
                            <>
                              <Avatar
                                src={invitePreview.inviterAvatarUrl}
                                name={invitePreview.inviterName}
                                size="xs"
                              />
                              <span className="truncate">
                                Invited by <strong className="font-semibold">{invitePreview.inviterName}</strong>
                              </span>
                            </>
                          )}
                        </div>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                          {invitePreview.memberCount || 1}{' '}
                          {(invitePreview.memberCount || 1) === 1 ? 'member' : 'members'}
                        </span>
                      </div>
                    )}

                    {invitePreview.valid && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Sign up or log in below — you&apos;ll join automatically once inside.
                      </p>
                    )}
                  </div>
                )}

                <div className="space-y-2">
                  <p className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
                    {mode === 'signin'
                      ? 'Member sign in'
                      : mode === 'signup'
                        ? 'Student registration'
                        : 'Account recovery'}
                  </p>
                  <h1 className="font-display text-[clamp(2rem,6vw,2.75rem)] font-bold tracking-[-0.03em] leading-[1.04] text-[#0F172A] dark:text-white [text-wrap:balance]">
                    {mode === 'signin'
                      ? 'Welcome back.'
                      : mode === 'signup'
                        ? 'Join your campus.'
                        : 'Reset password.'}
                  </h1>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {mode === 'signin'
                      ? 'Step back into your campus feed, study rooms, clubs, and live chats.'
                      : mode === 'signup'
                        ? 'Claim your handle and connect with classmates in under a minute.'
                        : 'Enter your email address and we will send a secure reset link.'}
                  </p>
                </div>

                {mode !== 'reset' && (
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-[#EEF1F7] dark:bg-[#171E30] border border-slate-900/[0.06] dark:border-white/[0.07]">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setMode('signin');
                        setError(null);
                        setInfo(null);
                      }}
                      className={`min-h-[42px] rounded-xl text-xs font-semibold transition-all whitespace-nowrap cursor-pointer disabled:opacity-60 ${
                        mode === 'signin'
                          ? 'bg-white dark:bg-[#222B42] text-[#0F172A] dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
                      }`}
                    >
                      Log in
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setMode('signup');
                        setError(null);
                        setInfo(null);
                      }}
                      className={`min-h-[42px] rounded-xl text-xs font-semibold transition-all whitespace-nowrap cursor-pointer disabled:opacity-60 ${
                        mode === 'signup'
                          ? 'bg-white dark:bg-[#222B42] text-[#0F172A] dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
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
                          autoComplete="name"
                          value={displayName}
                          onChange={(e) => setDisplayName(e.target.value)}
                          placeholder="Your name"
                          className="w-full min-h-[46px] px-3.5 py-2.5 text-[16px] sm:text-sm rounded-xl border border-slate-900/12 dark:border-white/12 bg-[#F8FAFD] dark:bg-[#0B0F1A] text-[#0F172A] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/35 focus:border-indigo-500 transition-colors"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                          Username
                        </label>
                        <input
                          type="text"
                          required
                          autoComplete="username"
                          value={username}
                          onChange={(e) =>
                            setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, ''))
                          }
                          placeholder="yourhandle"
                          className="w-full min-h-[46px] px-3.5 py-2.5 text-[16px] sm:text-sm rounded-xl border border-slate-900/12 dark:border-white/12 bg-[#F8FAFD] dark:bg-[#0B0F1A] text-[#0F172A] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/35 focus:border-indigo-500 transition-colors"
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
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@university.edu"
                      className="w-full min-h-[46px] px-3.5 py-2.5 text-[16px] sm:text-sm rounded-xl border border-slate-900/12 dark:border-white/12 bg-[#F8FAFD] dark:bg-[#0B0F1A] text-[#0F172A] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/35 focus:border-indigo-500 transition-colors"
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
                            className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                          >
                            Forgot password?
                          </button>
                        )}
                      </div>
                      <div className="relative">
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Enter password"
                          className="w-full min-h-[46px] pl-3.5 pr-12 py-2.5 text-[16px] sm:text-sm rounded-xl border border-slate-900/12 dark:border-white/12 bg-[#F8FAFD] dark:bg-[#0B0F1A] text-[#0F172A] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/35 focus:border-indigo-500 transition-colors"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((s) => !s)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-500 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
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
                    className="w-full min-h-[48px] px-5 py-3 rounded-2xl campus-btn-primary text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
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
                      className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      Back to log in
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </main>

        <footer className="w-full max-w-[1320px] mx-auto px-5 sm:px-8 lg:px-12 py-5 border-t border-slate-900/[0.07] dark:border-white/[0.08] flex items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400 pb-safe">
          <span>Made for students, made together.</span>
          <button
            type="button"
            onClick={toggleTheme}
            className="min-h-[40px] inline-flex items-center gap-1.5 font-medium text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-300 transition-colors cursor-pointer"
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
        </footer>
      </div>
    );
  }

  const activeTour = TOUR_TABS.find((t) => t.id === tourTab) || TOUR_TABS[0];

  // Flagship Consumer-App Landing Page
  return (
    <div className="min-h-[100dvh] pb-safe campus-canvas-bg text-[#0F172A] dark:text-[#F4F6FB] flex flex-col">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 pt-safe bg-white/80 dark:bg-[#0B0F1A]/82 backdrop-blur-xl border-b border-slate-900/[0.06] dark:border-white/[0.08]">
        <div className="w-full max-w-[1320px] mx-auto px-4 sm:px-8 lg:px-12 h-16 sm:h-[74px] flex items-center justify-between gap-4 sm:gap-8">
          <a
            href="#commons"
            onClick={(e) => {
              e.preventDefault();
              scrollToSection('commons');
            }}
            className="inline-flex items-center whitespace-nowrap shrink-0"
          >
            <BrandMark size="md" />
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
              className="hover:text-[#0F172A] dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Commons
            </a>
            <a
              href="#tour"
              onClick={(e) => {
                e.preventDefault();
                scrollToSection('tour');
              }}
              className="hover:text-[#0F172A] dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Tour
            </a>
            <a
              href="#manifesto"
              onClick={(e) => {
                e.preventDefault();
                scrollToSection('manifesto');
              }}
              className="hover:text-[#0F172A] dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Manifesto
            </a>
            <button
              type="button"
              onClick={() => openAuth('signin')}
              className="hover:text-[#0F172A] dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Log in
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => openAuth('signin')}
              className="md:hidden min-h-[44px] px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap cursor-pointer"
            >
              Log in
            </button>
            <button
              type="button"
              onClick={() => openAuth('signup')}
              className="min-h-[42px] px-4 sm:px-5 py-2 rounded-2xl campus-btn-primary text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Join Campusly</span>
              <ArrowUpRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1320px] mx-auto px-4 sm:px-8 lg:px-12">
        {/* 1. Luminous Hero + Instant Handle Claim Bar */}
        <section
          id="commons"
          className="grid grid-cols-1 lg:grid-cols-12 gap-8 sm:gap-10 items-stretch py-10 sm:py-16 lg:py-20"
        >
          <div className="lg:col-span-6 flex flex-col justify-between gap-7 sm:gap-10">
            <div className="space-y-5 sm:space-y-6">
              <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 flex flex-wrap items-center gap-2">
                <span>Student Social Commons</span>
                <span aria-hidden="true" className="text-slate-400">·</span>
                <span className="text-slate-500 dark:text-slate-400 font-medium">Made for everyday college life</span>
              </p>

              <h1 className="font-display text-[clamp(2.4rem,8vw,4.6rem)] font-bold tracking-[-0.036em] leading-[0.98] text-[#0F172A] dark:text-white [text-wrap:balance]">
                Your campus.
                <br />
                Your people.
                <br />
                <span className="bg-gradient-to-r from-indigo-600 via-violet-600 to-[#FF5C35] dark:from-indigo-400 dark:via-violet-400 dark:to-[#FF7A56] bg-clip-text text-transparent">
                  Alive in one place.
                </span>
              </h1>

              <p className="text-[15px] sm:text-base text-slate-600 dark:text-slate-300 max-w-md leading-[1.7]">
                Share 24-hour stories and campus notes, jump into real-time group chats and video
                calls with screen sharing, trade course guides, and discover clubs &amp; quests.
              </p>

              {/* High-Conversion Handle Claim Form */}
              <form
                onSubmit={handleClaimSubmit}
                className="max-w-md rounded-2xl campus-card p-1.5 focus-within:ring-2 focus-within:ring-indigo-500/35 focus-within:border-indigo-500 transition-all"
              >
                <div className="flex flex-col sm:flex-row sm:items-center gap-1.5">
                  <label className="flex-1 flex items-center pl-3.5 pr-2 min-h-[46px] cursor-text min-w-0">
                    <span className="font-mono text-xs sm:text-sm text-slate-400 select-none shrink-0">
                      campusly/@
                    </span>
                    <input
                      type="text"
                      value={claimHandle}
                      onChange={(e) =>
                        setClaimHandle(e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, ''))
                      }
                      placeholder="yourhandle"
                      aria-label="Choose your Campusly handle"
                      className="w-full min-w-0 bg-transparent text-[16px] sm:text-sm font-semibold text-[#0F172A] dark:text-white placeholder:text-slate-400/80 placeholder:font-normal focus:outline-none ml-0.5"
                    />
                  </label>

                  <button
                    type="submit"
                    className="min-h-[46px] px-5 py-2.5 rounded-xl campus-btn-primary text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>Claim handle</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </form>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => openAuth('signin')}
                  className="min-h-[40px] text-sm font-semibold text-[#0F172A] dark:text-[#F4F6FB] border-b border-slate-900/25 dark:border-white/25 hover:border-indigo-600 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors whitespace-nowrap cursor-pointer"
                >
                  Already a member? Log in
                </button>

                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Free for students · Ready in 30 seconds
                </span>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-900/[0.08] dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
              <span>Stories &amp; Notes · Video calls &amp; screen share · Study spaces · PWA</span>
              <button
                type="button"
                onClick={toggleTheme}
                className="min-h-[36px] inline-flex items-center gap-1.5 font-medium text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors whitespace-nowrap cursor-pointer"
              >
                {resolvedTheme === 'dark' ? (
                  <>
                    <Sun className="w-3.5 h-3.5" />
                    <span>Preview Light</span>
                  </>
                ) : (
                  <>
                    <Moon className="w-3.5 h-3.5" />
                    <span>Preview Dark</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Right Column: Frosted Interactive Campus Stage + Pip */}
          <div className="lg:col-span-6 flex">
            <div
              onMouseMove={(e) => {
                if (typeof window !== 'undefined' && window.innerWidth < 1024) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const x = (e.clientX - rect.left) / rect.width - 0.5;
                const y = (e.clientY - rect.top) / rect.height - 0.5;
                setTilt({ rx: -y * 2.4, ry: x * 3.2 });
              }}
              onMouseLeave={() => setTilt({ rx: 0, ry: 0 })}
              style={{
                transform: `perspective(1200px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
              }}
              className="w-full rounded-[30px] campus-glass p-4 sm:p-5 flex flex-col justify-between gap-4 transition-transform duration-200 ease-out"
            >
              {/* Primary Campus Visual */}
              <div className="relative aspect-[16/10] w-full rounded-[22px] overflow-hidden bg-slate-200 dark:bg-[#171E30]">
                {!failedImages.heroQuad && (
                  <img
                    src={CAMPUS_IMAGES.heroQuad}
                    alt="Students gathering on a sunlit modern university courtyard terrace"
                    width={1200}
                    height={750}
                    fetchPriority="high"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={() => setFailedImages((prev) => ({ ...prev, heroQuad: true }))}
                    className="w-full h-full object-cover"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#090D18]/85 via-[#090D18]/20 to-transparent" />
                <div className="absolute bottom-4 left-4 right-4 sm:bottom-5 sm:left-5 sm:right-5 text-white space-y-1">
                  <p className="text-[11px] sm:text-xs font-medium text-white/80">
                    24h Stories · Floating Notes · Group Video &amp; Screen Share
                  </p>
                  <p className="font-display text-[16px] sm:text-xl font-bold leading-snug">
                    Golden hour on the quad, club nights &amp; midnight study jams
                  </p>
                </div>
              </div>

              {/* 2-Col Interactive Feature Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setTourTab('chat');
                    scrollToSection('tour');
                  }}
                  className="text-left rounded-2xl bg-[#F6F8FC] dark:bg-[#141B2B] border border-slate-900/[0.06] dark:border-white/[0.07] px-4 py-3.5 hover:border-[#FF5C35]/45 transition-all hover:-translate-y-0.5 cursor-pointer"
                >
                  <p className="text-xs font-semibold text-[#FF5C35] dark:text-[#FF8462]">
                    24-hour social
                  </p>
                  <p className="font-display text-base font-bold text-[#0F172A] dark:text-white mt-0.5">
                    Stories, Notes &amp; Calls
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                    Group chats, swipe-to-reply, @mentions, and free video calls with screen share.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setTourTab('study');
                    scrollToSection('tour');
                  }}
                  className="text-left rounded-2xl bg-[#F6F8FC] dark:bg-[#141B2B] border border-slate-900/[0.06] dark:border-white/[0.07] px-4 py-3.5 hover:border-indigo-500/45 transition-all hover:-translate-y-0.5 cursor-pointer"
                >
                  <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                    Academic &amp; clubs
                  </p>
                  <p className="font-display text-base font-bold text-[#0F172A] dark:text-white mt-0.5">
                    Study rooms &amp; Quests
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                    Course spaces, shared notes, Q&amp;A threads, student clubs, and campus quests.
                  </p>
                </button>
              </div>

              {/* Interactive Pip Companion Strip */}
              <div className="pt-3 border-t border-slate-900/[0.07] dark:border-white/[0.08] flex items-center justify-between gap-3 sm:gap-4">
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm font-semibold text-[#0F172A] dark:text-white">
                    Meet Pip — tap, double-tap flip, or toss
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Unlock 5 outfits &amp; Pip&apos;s study Pomodoro timer once you&apos;re inside.
                  </p>
                </div>
                <div className="shrink-0 -my-2">
                  <PipMascot docked={false} />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 2. Interactive Feature Tour */}
        <section
          id="tour"
          className="border-t border-slate-900/[0.08] dark:border-white/[0.08] pt-10 pb-16 sm:pb-24 space-y-8"
        >
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-5">
            <div className="space-y-2 max-w-xl">
              <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                Take a quick look inside
              </p>
              <h2 className="font-display text-[clamp(2rem,5vw,3.15rem)] font-bold tracking-[-0.03em] leading-[1.04] text-[#0F172A] dark:text-white [text-wrap:balance]">
                Everything campus life needs,{' '}
                <span className="text-indigo-600 dark:text-indigo-400">in one lively flow.</span>
              </h2>
            </div>

            <div
              role="tablist"
              aria-label="Campusly spaces tour"
              className="flex items-center gap-1 p-1 rounded-2xl bg-[#EAEFF8] dark:bg-[#121828] border border-slate-900/[0.06] dark:border-white/[0.08] overflow-x-auto no-scrollbar max-w-full"
            >
              {TOUR_TABS.map((item) => {
                const active = item.id === tourTab;
                const Icon = item.Icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setTourTab(item.id)}
                    className={`min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-white dark:bg-[#202940] text-[#0F172A] dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Active Tour Panel */}
          <div
            key={activeTour.id}
            className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-stretch animate-campus-fade"
          >
            <div className="lg:col-span-7 relative rounded-[28px] overflow-hidden campus-card aspect-[16/10] lg:aspect-auto lg:min-h-[380px] bg-slate-200 dark:bg-[#161E2E]">
              {!failedImages[activeTour.id] && (
                <img
                  src={activeTour.image}
                  alt={activeTour.imageAlt}
                  width={1200}
                  height={750}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={() =>
                    setFailedImages((prev) => ({ ...prev, [activeTour.id]: true }))
                  }
                  className="w-full h-full object-cover"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#090D18]/80 via-[#090D18]/15 to-transparent" />
              <div className="absolute bottom-4 left-4 right-4 sm:bottom-5 sm:left-5 sm:right-5 text-white">
                <p className="text-xs font-medium text-white/90">{activeTour.eyebrow}</p>
              </div>
            </div>

            <div className="lg:col-span-5 rounded-[28px] campus-card p-6 sm:p-8 flex flex-col justify-between gap-6">
              <div className="space-y-4">
                <p className="text-xs font-semibold text-[#FF5C35]">
                  {activeTour.label}
                </p>
                <h3 className="font-display text-2xl sm:text-[28px] font-bold tracking-[-0.025em] leading-tight text-[#0F172A] dark:text-white [text-wrap:balance]">
                  {activeTour.title}
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {activeTour.description}
                </p>

                <ul className="space-y-2.5 pt-3 border-t border-slate-900/[0.07] dark:border-white/[0.08]">
                  {activeTour.points.map((pt) => (
                    <li
                      key={pt}
                      className="flex items-start gap-2.5 text-sm text-slate-700 dark:text-slate-200"
                    >
                      <CheckCircle2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                      <span>{pt}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                onClick={() => openAuth('signup', claimHandle)}
                className="w-full sm:w-auto self-start min-h-[46px] px-5 py-2.5 rounded-2xl campus-btn-primary text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <span>{activeTour.ctaLabel}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>

        {/* 3. Manifesto */}
        <section
          id="manifesto"
          className="border-t border-slate-900/[0.08] dark:border-white/[0.08] pt-10 pb-16 sm:pb-24"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Your life, all in one place</span>
            <span className="font-mono tabular-nums">01 — 03</span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 items-end gap-6 sm:gap-8 py-9 sm:py-14">
            <h2 className="lg:col-span-6 font-display text-[clamp(2.25rem,6vw,3.75rem)] font-bold tracking-[-0.032em] leading-[1.02] text-[#0F172A] dark:text-white [text-wrap:balance]">
              Room to be
              <br />
              <span className="text-indigo-600 dark:text-indigo-400">all of you.</span>
            </h2>

            <p className="lg:col-span-6 lg:pl-10 text-[15px] sm:text-base text-slate-600 dark:text-slate-300 max-w-lg leading-[1.78]">
              Campus is more than lectures and attendance sheets. It is the people you click with,
              the late-night projects you care about, and the unscripted moments that turn a school
              into yours.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 border-t border-slate-900/[0.08] dark:border-white/[0.08] divide-y md:divide-y-0 md:divide-x divide-slate-900/[0.08] dark:divide-white/[0.08]">
            <article className="py-6 sm:py-7 md:pr-8 space-y-2.5">
              <p className="font-mono text-xs font-medium text-indigo-600 dark:text-indigo-400 tabular-nums">
                01.
              </p>
              <h3 className="font-display text-xl font-bold text-[#0F172A] dark:text-white">
                Find your circle
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-xs">
                Meet students who share your courses, clubs, and curiosities—whether across the
                hall or across departments.
              </p>
            </article>

            <article className="py-6 sm:py-7 md:px-8 space-y-2.5">
              <p className="font-mono text-xs font-medium text-[#FF5C35] tabular-nums">
                02.
              </p>
              <h3 className="font-display text-xl font-bold text-[#0F172A] dark:text-white">
                Put it out there
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-xs">
                Share photos, quick polls, project launches, questions, and everyday wins with the
                people who actually get it.
              </p>
            </article>

            <article className="py-6 sm:py-7 md:pl-8 space-y-2.5">
              <p className="font-mono text-xs font-medium text-emerald-600 dark:text-emerald-400 tabular-nums">
                03.
              </p>
              <h3 className="font-display text-xl font-bold text-[#0F172A] dark:text-white">
                Show up together
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-xs">
                Make room for real-time study groups, campus events with instant RSVPs, student
                communities, and new opportunities.
              </p>
            </article>
          </div>
        </section>

        {/* 4. Everyday Craft Highlights */}
        <section className="border-t border-slate-900/[0.08] dark:border-white/[0.08] pt-10 pb-16 sm:pb-24 space-y-8">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Built for phone &amp; desktop</span>
            <span>Fast, private, installable</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-[24px] campus-card p-5 space-y-3">
              <span className="w-10 h-10 rounded-2xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                <Smartphone className="w-5 h-5" />
              </span>
              <h3 className="font-display text-base font-bold text-[#0F172A] dark:text-white">
                Runs like a native app
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Install to your phone home screen with thumb-zone navigation, swipe replies, and
                double-tap photo hearts.
              </p>
            </div>

            <div className="rounded-[24px] campus-card p-5 space-y-3">
              <span className="w-10 h-10 rounded-2xl bg-[#FFF2ED] dark:bg-[#FF5C35]/15 text-[#FF5C35] flex items-center justify-center">
                <Bell className="w-5 h-5" />
              </span>
              <h3 className="font-display text-base font-bold text-[#0F172A] dark:text-white">
                Background push alerts
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Opt into Web Push notifications for DMs, @mentions, and incoming calls—even when
                your tab is closed.
              </p>
            </div>

            <div className="rounded-[24px] campus-card p-5 space-y-3">
              <span className="w-10 h-10 rounded-2xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                <Lock className="w-5 h-5" />
              </span>
              <h3 className="font-display text-base font-bold text-[#0F172A] dark:text-white">
                Privacy you control
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Choose open or approval-only private profiles, restrict DMs to people you follow,
                and block anyone anytime.
              </p>
            </div>

            <div className="rounded-[24px] campus-card p-5 space-y-3">
              <span className="w-10 h-10 rounded-2xl bg-violet-50 dark:bg-violet-500/15 text-violet-600 dark:text-violet-400 flex items-center justify-center">
                {resolvedTheme === 'dark' ? (
                  <Sun className="w-5 h-5" />
                ) : (
                  <Moon className="w-5 h-5" />
                )}
              </span>
              <h3 className="font-display text-base font-bold text-[#0F172A] dark:text-white">
                Daylight &amp; midnight modes
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Easy on the eyes from 8 AM lectures to 2 AM study sessions—synced automatically
                across your devices.
              </p>
            </div>
          </div>
        </section>

        {/* 5. Closing Band */}
        <section className="border-t border-slate-900/[0.08] dark:border-white/[0.08] py-14 sm:py-20 flex flex-col lg:flex-row lg:items-end justify-between gap-8">
          <div className="space-y-3 max-w-xl">
            <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
              Open for students
            </p>
            <h2 className="font-display text-[clamp(2rem,6vw,3.25rem)] font-bold tracking-[-0.03em] leading-[1.04] text-[#0F172A] dark:text-white [text-wrap:balance]">
              Ready to step into the commons?
            </h2>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
              Claim your handle in under a minute, meet Pip, and make Campusly your own.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3.5 sm:gap-5 shrink-0">
            <button
              type="button"
              onClick={() => openAuth('signup', claimHandle)}
              className="w-full sm:w-auto min-h-[50px] px-6 py-3 rounded-2xl campus-btn-primary text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <span>Create free account</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => openAuth('signin')}
              className="w-full sm:w-auto min-h-[46px] px-4 py-2.5 rounded-2xl border border-slate-900/12 dark:border-white/12 sm:border-transparent text-sm font-semibold text-[#0F172A] dark:text-[#F4F6FB] hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors whitespace-nowrap cursor-pointer"
            >
              Log in
            </button>
          </div>
        </section>
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="w-full max-w-[1320px] mx-auto px-4 sm:px-8 lg:px-12 py-8 border-t border-slate-900/[0.08] dark:border-white/[0.08] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-safe">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <a
            href="#commons"
            onClick={(e) => {
              e.preventDefault();
              scrollToSection('commons');
            }}
            className="inline-flex items-center whitespace-nowrap"
          >
            <BrandMark size="sm" />
          </a>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Made for students, made together.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <PWAInstallButton variant="compact" />
          <button
            type="button"
            onClick={toggleTheme}
            className="min-h-[36px] inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer"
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
          <button
            type="button"
            onClick={() => openAuth('signup', claimHandle)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline underline-offset-4 whitespace-nowrap cursor-pointer"
          >
            <span>Come on in</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </footer>
    </div>
  );
}
