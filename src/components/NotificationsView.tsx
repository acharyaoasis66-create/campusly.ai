import { useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { formatRelativeTime } from '../lib/constants';
import { markAllNotificationsRead, markNotificationRead } from '../services/firestoreService';
import type { NotificationItem } from '../types/campusly';
import { Avatar } from './Avatar';

interface NotificationsViewProps {
  notifications: NotificationItem[];
  onNavigateTarget: (item: NotificationItem) => void;
}

export function NotificationsView({ notifications, onNavigateTarget }: NotificationsViewProps) {
  const [filter, setFilter] = useState<'all' | 'unread'>('all');

  const unreadIds = notifications.filter((n) => !n.isRead).map((n) => n.id);
  const visible =
    filter === 'unread' ? notifications.filter((n) => !n.isRead) : notifications;

  return (
    <div className="space-y-4">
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
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-xl transition-all ${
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
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-xl tabular-nums transition-all ${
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
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-[#E5E3DC] dark:border-[#242C3D] bg-white dark:bg-[#121722] hover:bg-slate-50 dark:hover:bg-slate-800/60 text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>Mark all read</span>
            </button>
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
              className={`w-full px-5 py-4 text-left flex items-start gap-3.5 transition-colors hover:bg-[#F7F6F2] dark:hover:bg-[#171E2C] ${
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
                <span
                  aria-label="Unread"
                  className="w-2 h-2 rounded-full bg-[#2553FF] shrink-0 mt-2"
                />
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
