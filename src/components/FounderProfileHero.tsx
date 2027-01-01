import {
  Award,
  BadgeCheck,
  Check,
  Crown,
  Edit3,
  Flag,
  Lock,
  MapPin,
  MessageSquare,
  Share2,
  ShieldCheck,
  Sparkles,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { isSafeUrl } from '../lib/constants';
import type { UserProfile, UserQuestStats } from '../types/campusly';
import { Avatar } from './Avatar';
import { VerifiedBadge } from './VerifiedBadge';

interface FounderProfileHeroProps {
  profile: UserProfile;
  isOwn: boolean;
  isAdminSelf: boolean;
  isFollowing: boolean;
  isPending: boolean;
  followersCount: number;
  followingCount: number;
  postsCount: number;
  pendingFollowRequestsCount: number;
  openReportsCount: number;
  pendingVerificationsCount: number;
  questStats: UserQuestStats | null;
  copiedShare: boolean;
  actionError: string | null;
  activeTab: 'posts' | 'bookmarks' | 'reports' | 'verification';
  onFollowToggle: () => void;
  onMessageClick: () => void;
  onEditClick: () => void;
  onShareClick: () => void;
  onOpenList: (type: 'followers' | 'following' | 'requests') => void;
  onSelectTab: (tab: 'posts' | 'bookmarks' | 'reports' | 'verification') => void;
}

/**
 * Completely distinct, executive Obsidian + Champagne Gold showcase layout
 * rendered exclusively for the Campusly Founder profile.
 * Intentionally maintains high-contrast dark obsidian geometry in both light
 * and dark app themes so it stands out immediately in a single glance.
 */
export function FounderProfileHero({
  profile,
  isOwn,
  isAdminSelf,
  isFollowing,
  isPending,
  followersCount,
  followingCount,
  postsCount,
  pendingFollowRequestsCount,
  openReportsCount,
  pendingVerificationsCount,
  questStats,
  copiedShare,
  actionError,
  activeTab,
  onFollowToggle,
  onMessageClick,
  onEditClick,
  onShareClick,
  onOpenList,
  onSelectTab,
}: FounderProfileHeroProps) {
  const hasCover = isSafeUrl(profile.coverUrl);

  return (
    <section className="relative rounded-[30px] overflow-hidden bg-[#120D05] text-amber-50 border border-amber-400/60 shadow-[0_26px_76px_-22px_rgba(245,158,11,0.48),0_12px_36px_-18px_rgba(0,0,0,0.88)]">
      {/* Ambient architectural background layers */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        {hasCover && (
          <img
            src={profile.coverUrl}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover opacity-25 scale-105"
          />
        )}
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(251,191,36,0.38),transparent_52%),radial-gradient(ellipse_at_bottom_left,rgba(217,119,6,0.24),transparent_52%),linear-gradient(155deg,#181106_0%,#120D05_48%,#241806_100%)]" />
        <div className="absolute inset-0 opacity-[0.14] bg-[linear-gradient(to_right,rgba(251,191,36,0.5)_1px,transparent_1px),linear-gradient(to_bottom,rgba(251,191,36,0.5)_1px,transparent_1px)] bg-[size:36px_36px]" />
        <div className="absolute -top-24 -right-24 w-72 h-72 rounded-full bg-amber-400/22 blur-3xl" />
        <div className="absolute top-0 inset-x-0 h-[2.5px] bg-gradient-to-r from-transparent via-amber-200 to-transparent opacity-95" />
      </div>

      {/* Content */}
      <div className="relative z-10 p-5 sm:p-8 space-y-6">
        {/* Top Editorial Signature Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-amber-400/20">
          <div className="inline-flex items-center gap-2 text-[10px] sm:text-[11px] font-mono font-semibold tracking-[0.2em] uppercase text-amber-300/95">
            <span className="w-2 h-2 rounded-full bg-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.95)]" />
            <span>Campusly Founder Edition</span>
          </div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400/12 border border-amber-300/35 text-[10px] font-bold tracking-[0.16em] uppercase text-amber-200">
            <Crown className="w-3 h-3 text-amber-400" strokeWidth={2.5} />
            <span>Creator & Owner</span>
          </div>
        </div>

        {/* Main Centerpiece Hero */}
        <div className="flex flex-col md:flex-row md:items-center gap-6 md:gap-8">
          {/* Beveled Gold Framed Portrait */}
          <div className="relative shrink-0 self-start md:self-center">
            <div className="absolute -inset-2.5 rounded-[30px] border border-amber-400/35 bg-gradient-to-br from-amber-400/20 via-transparent to-orange-500/15 pointer-events-none" />
            <div className="absolute -top-1 -left-1 w-3.5 h-3.5 border-t-2 border-l-2 border-amber-300 rounded-tl-md pointer-events-none" />
            <div className="absolute -top-1 -right-1 w-3.5 h-3.5 border-t-2 border-r-2 border-amber-300 rounded-tr-md pointer-events-none" />
            <div className="absolute -bottom-1 -left-1 w-3.5 h-3.5 border-b-2 border-l-2 border-amber-300 rounded-bl-md pointer-events-none" />
            <div className="absolute -bottom-1 -right-1 w-3.5 h-3.5 border-b-2 border-r-2 border-amber-300 rounded-br-md pointer-events-none" />

            <Avatar
              src={profile.avatarUrl}
              name={profile.displayName}
              size="xl"
              className="w-24 h-24 sm:w-28 sm:h-28 text-2xl sm:text-3xl rounded-[24px] ring-2 ring-amber-300/80 shadow-[0_0_40px_rgba(245,158,11,0.35)]"
            />
            <span
              title="Verified Campusly Founder"
              className="absolute -bottom-2.5 -right-2.5 w-9 h-9 rounded-xl bg-gradient-to-br from-amber-300 via-amber-400 to-orange-500 text-slate-950 flex items-center justify-center ring-2 ring-[#070A12] shadow-[0_6px_20px_rgba(245,158,11,0.55)]"
            >
              <Crown className="w-4 h-4" strokeWidth={2.6} />
            </span>
          </div>

          {/* Editorial Name, Handle & Actions */}
          <div className="flex-1 min-w-0 space-y-3.5">
            {actionError && (
              <p className="text-xs font-medium text-rose-300 bg-rose-500/15 border border-rose-500/30 rounded-xl px-3 py-2">
                {actionError}
              </p>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-black tracking-tight leading-none bg-gradient-to-r from-[#FFFBEB] via-[#FDE68A] to-[#F59E0B] bg-clip-text text-transparent">
                  {profile.displayName}
                </h1>
                <VerifiedBadge
                  userId={profile.uid}
                  isVerified={true}
                  isFounder={true}
                  size="lg"
                  className="scale-110 sm:scale-125"
                />
                {profile.isPrivate && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-amber-200/70">
                    <Lock className="w-3.5 h-3.5" />
                    Private
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm">
                <span className="font-mono text-amber-300/90 font-semibold">
                  @{profile.username}
                </span>
                <span className="text-amber-400/40" aria-hidden="true">•</span>
                <span className="inline-flex items-center gap-1.5 text-slate-200 font-medium">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  <span>Founder & Lead Builder, Campusly</span>
                </span>
              </div>
            </div>

            {/* Founder Manifesto / Bio Block */}
            {profile.bio ? (
              <blockquote className="border-l-2 border-amber-400/80 pl-3.5 sm:pl-4 py-0.5 text-sm sm:text-[15px] text-slate-100/95 leading-relaxed max-w-2xl">
                {profile.bio}
              </blockquote>
            ) : (
              <blockquote className="border-l-2 border-amber-400/80 pl-3.5 sm:pl-4 py-0.5 text-sm text-amber-100/80 leading-relaxed max-w-2xl">
                Building the social home for students across campus — verified founder account.
              </blockquote>
            )}

            {/* Metadata Pills Row */}
            {(profile.college || profile.department || profile.course || profile.academicYear) && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300/90">
                {profile.college && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-amber-400/80" />
                    {profile.college}
                  </span>
                )}
                {profile.department && (
                  <span className="text-slate-400">· {profile.department}</span>
                )}
                {(profile.course || profile.academicYear) && (
                  <span className="text-slate-400">
                    · {[profile.course, profile.academicYear].filter(Boolean).join(' · ')}
                  </span>
                )}
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              {isOwn ? (
                <>
                  {pendingFollowRequestsCount > 0 && (
                    <button
                      type="button"
                      onClick={() => onOpenList('requests')}
                      className="min-h-[42px] px-3.5 py-2 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-300/40 text-amber-200 text-xs font-bold cursor-pointer transition-colors"
                    >
                      {pendingFollowRequestsCount} follow{' '}
                      {pendingFollowRequestsCount === 1 ? 'request' : 'requests'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onEditClick}
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-gradient-to-r from-amber-300 via-amber-400 to-orange-400 hover:brightness-105 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 shadow-[0_8px_24px_-8px_rgba(245,158,11,0.7)] transition-all cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit Founder Profile</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onFollowToggle}
                    className={`min-h-[42px] px-5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-all cursor-pointer ${
                      isFollowing
                        ? 'bg-white/10 hover:bg-white/15 text-amber-200 border border-amber-400/40'
                        : isPending
                          ? 'bg-white/10 text-slate-200 border border-white/15'
                          : 'bg-gradient-to-r from-amber-300 via-amber-400 to-orange-400 hover:brightness-105 text-slate-950 shadow-[0_8px_24px_-8px_rgba(245,158,11,0.7)]'
                    }`}
                  >
                    {isFollowing ? (
                      <>
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>Following</span>
                      </>
                    ) : isPending ? (
                      <span>Requested</span>
                    ) : (
                      <>
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>Follow Founder</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={onMessageClick}
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/15 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5 text-amber-300" />
                    <span>Message</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={onShareClick}
                aria-label="Share founder profile"
                className="min-h-[42px] min-w-[42px] rounded-xl bg-white/[0.07] hover:bg-white/[0.14] border border-white/15 text-amber-200 flex items-center justify-center transition-colors cursor-pointer"
              >
                {copiedShare ? (
                  <Check className="w-4 h-4 text-emerald-400" />
                ) : (
                  <Share2 className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Architectural Metric Deck */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 pt-2">
          <button
            type="button"
            onClick={() => onOpenList('followers')}
            className="text-left rounded-2xl p-3.5 sm:p-4 bg-white/[0.045] hover:bg-white/[0.08] border border-amber-400/20 hover:border-amber-400/45 transition-all cursor-pointer"
          >
            <p className="font-display text-2xl sm:text-3xl font-black tabular-nums text-white leading-none">
              {followersCount}
            </p>
            <p className="mt-1.5 text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.14em] text-amber-200/75">
              Followers
            </p>
          </button>

          <button
            type="button"
            onClick={() => onOpenList('following')}
            className="text-left rounded-2xl p-3.5 sm:p-4 bg-white/[0.045] hover:bg-white/[0.08] border border-amber-400/20 hover:border-amber-400/45 transition-all cursor-pointer"
          >
            <p className="font-display text-2xl sm:text-3xl font-black tabular-nums text-white leading-none">
              {followingCount}
            </p>
            <p className="mt-1.5 text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.14em] text-amber-200/75">
              Following
            </p>
          </button>

          <div className="rounded-2xl p-3.5 sm:p-4 bg-white/[0.045] border border-amber-400/20">
            <p className="font-display text-2xl sm:text-3xl font-black tabular-nums text-white leading-none">
              {postsCount}
            </p>
            <p className="mt-1.5 text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.14em] text-amber-200/75">
              Dispatches
            </p>
          </div>

          <div className="rounded-2xl p-3.5 sm:p-4 bg-gradient-to-br from-amber-400/18 via-amber-500/10 to-orange-500/12 border border-amber-300/40">
            <div className="flex items-center gap-1.5 text-amber-300">
              <ShieldCheck className="w-5 h-5" />
              <span className="font-display text-base sm:text-lg font-black leading-none">
                Verified
              </span>
            </div>
            <p className="mt-2 text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.14em] text-amber-200/85">
              Official Account
            </p>
          </div>
        </div>

        {/* Optional Interests & Quest Stats Line */}
        {((profile.interests && profile.interests.length > 0) ||
          (questStats && (questStats.totalXp > 0 || questStats.badges.length > 0))) && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/10 text-xs text-slate-300">
            {profile.interests && profile.interests.length > 0 && (
              <p className="truncate">
                <span className="text-amber-300/80 font-semibold">Focus:</span>{' '}
                {profile.interests.join(' · ')}
              </p>
            )}
            {questStats && (questStats.totalXp > 0 || questStats.badges.length > 0) && (
              <div className="inline-flex items-center gap-2 tabular-nums">
                <span className="inline-flex items-center gap-1 text-amber-300 font-semibold">
                  <Award className="w-3.5 h-3.5" />
                  Lv.{questStats.level}
                </span>
                <span className="text-white/25">·</span>
                <span className="font-mono font-semibold text-white">{questStats.totalXp} XP</span>
              </div>
            )}
          </div>
        )}

        {/* Founder Command Dock (owner/admin only) */}
        {isAdminSelf && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => onSelectTab('reports')}
              className={`group flex items-center justify-between gap-3 rounded-2xl p-3.5 sm:px-4 border text-left transition-all cursor-pointer ${
                activeTab === 'reports'
                  ? 'bg-rose-500/20 border-rose-400/60 shadow-[0_8px_24px_-10px_rgba(244,63,94,0.45)]'
                  : 'bg-white/[0.045] hover:bg-white/[0.09] border-white/12 hover:border-rose-400/45'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-rose-500/18 text-rose-300 flex items-center justify-center shrink-0">
                  <Flag className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white truncate">Reports Inbox</p>
                  <p className="text-[11px] text-slate-300/80 truncate">
                    Review & remove flagged content
                  </p>
                </div>
              </div>
              <span
                className={`px-2.5 py-1 rounded-full text-xs font-black tabular-nums shrink-0 ${
                  openReportsCount > 0
                    ? 'bg-rose-500 text-white'
                    : 'bg-white/10 text-slate-300'
                }`}
              >
                {openReportsCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onSelectTab('verification')}
              className={`group flex items-center justify-between gap-3 rounded-2xl p-3.5 sm:px-4 border text-left transition-all cursor-pointer ${
                activeTab === 'verification'
                  ? 'bg-sky-500/20 border-sky-400/60 shadow-[0_8px_24px_-10px_rgba(14,165,233,0.45)]'
                  : 'bg-white/[0.045] hover:bg-white/[0.09] border-white/12 hover:border-sky-400/45'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-sky-500/18 text-sky-300 flex items-center justify-center shrink-0">
                  <BadgeCheck className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white truncate">Verification Queue</p>
                  <p className="text-[11px] text-slate-300/80 truncate">
                    Approve or decline blue ticks
                  </p>
                </div>
              </div>
              <span
                className={`px-2.5 py-1 rounded-full text-xs font-black tabular-nums shrink-0 ${
                  pendingVerificationsCount > 0
                    ? 'bg-sky-500 text-white'
                    : 'bg-white/10 text-slate-300'
                }`}
              >
                {pendingVerificationsCount}
              </span>
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
