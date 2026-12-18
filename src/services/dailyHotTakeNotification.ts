import {
  getBrowserNotificationPermission,
  getNotificationPreferences,
  playNotificationChime,
} from '../lib/notifications';
import { supabase } from '../lib/supabase';
import type { NotificationItem, UserProfile } from '../types/campusly';
import { getDailyFeaturedTake, loadUserTakeVotes } from './arenaService';

const DAILY_NOTIF_STORAGE_PREFIX = 'campusly_daily_hot_take_notif_';

export function getLocalDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDailyHotTakeNotificationCopy() {
  const take = getDailyFeaturedTake();
  const title = "Today's Hot Take is live — Vote Facts or Cap";
  const body = `"${take.prompt}" — Tap to cast your vote & keep your Mind-Reader streak alive (+25 XP).`;
  return { take, title, body };
}

function hasTriggeredTodayLocally(uid: string, todayKey: string): boolean {
  try {
    return window.localStorage.getItem(`${DAILY_NOTIF_STORAGE_PREFIX}${uid}`) === todayKey;
  } catch {
    return false;
  }
}

function markTriggeredTodayLocally(uid: string, todayKey: string): void {
  try {
    window.localStorage.setItem(`${DAILY_NOTIF_STORAGE_PREFIX}${uid}`, todayKey);
  } catch {
    // Ignore storage quota errors
  }
}

function toTimestampDate(val: NotificationItem['createdAt']): Date | null {
  if (!val) return null;
  const d = val instanceof Date ? val : new Date(val);
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function dispatchDailyHotTakeNotification(input: {
  profile: UserProfile;
  existingNotifications?: NotificationItem[];
}): Promise<NotificationItem | null> {
  if (typeof window === 'undefined' || !input.profile?.uid) return null;

  const { profile, existingNotifications = [] } = input;
  const todayKey = getLocalDateKey();
  const { take, title, body } = getDailyHotTakeNotificationCopy();

  // If user already voted on today's take, don't nudge them for it today
  const votes = loadUserTakeVotes(profile.uid);
  if (votes[take.id]) {
    markTriggeredTodayLocally(profile.uid, todayKey);
    return null;
  }

  // Already sent today on this device?
  if (hasTriggeredTodayLocally(profile.uid, todayKey)) {
    return null;
  }

  // Check if an Arena Hot Take notification already exists for today in their inbox
  const alreadyInInboxToday = existingNotifications.some((item) => {
    if (item.type !== 'arena' || item.targetType !== 'arena') return false;
    if (!item.targetId.startsWith('hot_takes')) return false;
    const d = toTimestampDate(item.createdAt);
    return d ? getLocalDateKey(d) === todayKey : false;
  });

  if (alreadyInInboxToday) {
    markTriggeredTodayLocally(profile.uid, todayKey);
    return null;
  }

  markTriggeredTodayLocally(profile.uid, todayKey);
  const notifId = `daily_take_${todayKey}_${profile.uid.slice(0, 8)}`;

  // 1. Persist to Notifications inbox so user sees it in the Notifications tab as well
  try {
    await supabase.from('notifications').upsert(
      {
        id: notifId,
        recipient_id: profile.uid,
        actor_id: profile.uid,
        actor_name: 'Campus Arena',
        actor_username: 'campus_arena',
        actor_avatar_url: profile.avatarUrl || '',
        type: 'arena',
        title,
        body,
        target_type: 'arena',
        target_id: 'hot_takes',
        is_read: false,
      },
      { onConflict: 'id', ignoreDuplicates: true },
    );
  } catch {
    // Non-fatal if DB insert fails; banner & local push still deliver the CTA
  }

  // 2. Deliver OS Web Push / Service Worker notification when user has browser notifications enabled
  const prefs = getNotificationPreferences();
  const permission = getBrowserNotificationPermission();
  if (permission === 'granted' && prefs.browserEnabled && prefs.notifySocial) {
    let serverPushSent = false;
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const headers: Record<string, string> = {};
      if (session?.access_token) {
        headers.Authorization = `Bearer ${session.access_token}`;
      }
      const { data, error } = await supabase.functions.invoke('send-push-notification', {
        body: {
          action: 'daily_hot_take',
          title,
          body,
          takeId: take.id,
        },
        headers,
      });
      if (!error && Number((data as { sent?: number } | null)?.sent || 0) > 0) {
        serverPushSent = true;
      }
    } catch {
      // Fallback to Service Worker local notification below
    }

    if (!serverPushSent && 'serviceWorker' in navigator) {
      try {
        const reg =
          (await navigator.serviceWorker.getRegistration('/')) ||
          (await navigator.serviceWorker.getRegistration());
        if (reg && typeof reg.showNotification === 'function') {
          await reg.showNotification(title, {
            body,
            icon: '/pwa-192x192.png',
            badge: '/notification-badge.png',
            tag: `campusly-daily-hot-take-${todayKey}`,
            data: {
              url: '/?route=arena&arenaMode=hot_takes',
              targetType: 'arena',
              targetId: 'hot_takes',
              type: 'arena',
            },
          });
        }
      } catch {
        // Ignore if OS notification display is blocked
      }
    }
  }

  if (prefs.soundEnabled) {
    playNotificationChime();
  }

  return {
    id: notifId,
    recipientId: profile.uid,
    actorId: profile.uid,
    actorName: 'Campus Arena',
    actorUsername: 'campus_arena',
    actorAvatarUrl: '',
    type: 'arena',
    title,
    body,
    targetType: 'arena',
    targetId: 'hot_takes',
    isRead: false,
    createdAt: new Date(),
  };
}
