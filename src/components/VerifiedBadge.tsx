import { useEffect, useState } from 'react';
import { BadgeCheck, Crown } from 'lucide-react';
import {
  getCachedProfileBadge,
  requestProfileBadge,
  seedProfileBadgeCache,
  subscribeProfileBadges,
  type ProfileBadgeInfo,
} from '../services/campuslyService';

interface VerifiedBadgeProps {
  /** Optional user ID for automatic batched lookup when explicit flags are unavailable */
  userId?: string;
  /** Explicit verified status from a loaded profile */
  isVerified?: boolean;
  /** Explicit founder status from a loaded profile */
  isFounder?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<VerifiedBadgeProps['size']>, string> = {
  xs: 'w-3 h-3',
  sm: 'w-3.5 h-3.5',
  md: 'w-4 h-4',
  lg: 'w-5 h-5',
};

/**
 * Renders the Campusly verification tick mark:
 * - Gold/amber verified tick for the Campusly Founder
 * - Crisp sky/indigo verified tick for founder-approved verified members
 */
export function VerifiedBadge({
  userId,
  isVerified,
  isFounder,
  size = 'sm',
  className = '',
}: VerifiedBadgeProps) {
  const hasExplicit = isVerified !== undefined || isFounder !== undefined;

  const [resolved, setResolved] = useState<ProfileBadgeInfo | null>(() => {
    if (hasExplicit) {
      return {
        isFounder: Boolean(isFounder),
        isVerified: Boolean(isVerified || isFounder),
      };
    }
    return userId ? getCachedProfileBadge(userId) : null;
  });

  useEffect(() => {
    if (hasExplicit) {
      const info: ProfileBadgeInfo = {
        isFounder: Boolean(isFounder),
        isVerified: Boolean(isVerified || isFounder),
      };
      if (userId) seedProfileBadgeCache(userId, info);
      setResolved(info);
      return;
    }

    if (!userId) {
      setResolved(null);
      return;
    }

    const cached = getCachedProfileBadge(userId);
    if (cached) {
      setResolved(cached);
    } else {
      requestProfileBadge(userId);
    }

    return subscribeProfileBadges((updates) => {
      const hit = updates[userId];
      if (hit) setResolved(hit);
    });
  }, [userId, isVerified, isFounder, hasExplicit]);

  const showFounder = Boolean(resolved?.isFounder);
  const showVerified = Boolean(resolved?.isVerified || showFounder);
  if (!showVerified) return null;

  if (showFounder) {
    return (
      <span
        className={`inline-flex items-center shrink-0 align-middle ${className}`}
        title="Campusly Founder · Verified"
        aria-label="Verified Campusly Founder"
      >
        <BadgeCheck
          className={`${SIZE_CLASSES[size]} text-amber-500 dark:text-amber-400 fill-amber-500/20 drop-shadow-[0_0_6px_rgba(245,158,11,0.35)]`}
          strokeWidth={2.4}
        />
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center shrink-0 align-middle ${className}`}
      title="Verified member"
      aria-label="Verified member"
    >
      <BadgeCheck
        className={`${SIZE_CLASSES[size]} text-sky-500 dark:text-sky-400 fill-sky-500/20`}
        strokeWidth={2.4}
      />
    </span>
  );
}

export function FounderBadgeLabel({ className = '' }: { className?: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold tracking-wide uppercase bg-gradient-to-r from-amber-500/15 via-yellow-400/20 to-orange-500/15 text-amber-800 dark:text-amber-300 border border-amber-400/50 dark:border-amber-400/35 shadow-[0_2px_10px_-3px_rgba(245,158,11,0.35)] shrink-0 ${className}`}
    >
      <Crown className="w-3 h-3 text-amber-600 dark:text-amber-400" strokeWidth={2.4} />
      <span>Founder</span>
    </span>
  );
}
