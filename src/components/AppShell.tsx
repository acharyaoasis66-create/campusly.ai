import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Bell,
  BookOpen,
  Briefcase,
  Calendar,
  Compass,
  Flame,
  Home,
  Menu,
  MessageSquare,
  Moon,
  PenSquare,
  Plus,
  Search,
  Settings,
  Sun,
  User,
  Users,
  X,
} from 'lucide-react';
import { AudioCallProvider } from '../contexts/AudioCallContext';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { captureInviteTokenFromUrl, getPendingInviteToken } from '../lib/groupInvites';
import {
  getBrowserNotificationPermission,
  getNotificationPreferences,
  playNotificationChime,
  registerWebPushSubscription,
  shouldNotifyForItem,
  syncAppBadgeAndTitle,
} from '../lib/notifications';
import { emitPipEvent } from '../lib/pipEvents';
import {
  markConversationNotificationsRead,
  markNotificationRead,
  subscribeConversations,
  subscribeEvents,
  subscribeNotifications,
} from '../services/campuslyService';
import type { AppRoute, CampusEvent, Conversation, NotificationItem } from '../types/campusly';
import { AudioCallOverlay } from './AudioCallOverlay';
import { Avatar } from './Avatar';
import { CommandPalette } from './CommandPalette';
import { CommunitiesView } from './CommunitiesView';
import { EventsView } from './EventsView';
import { ExploreView } from './ExploreView';
import { FeedView } from './FeedView';
import { GroupInviteAcceptModal } from './GroupInviteAcceptModal';
import { MessagesView } from './MessagesView';
import { NotificationsView } from './NotificationsView';
import { OpportunitiesView } from './OpportunitiesView';
import { PipMascot } from './PipMascot';
import { PostComposer } from './PostComposer';
import { ProfileView } from './ProfileView';
import { PWAInstallButton } from './PWAInstallButton';
import { QuestsView } from './QuestsView';
import { SettingsView } from './SettingsView';
import { StudyView } from './StudyView';

function EditorialWordmark({ size = 'md' }: { size?: 'sm' | 'md' }) {
  return (
    <span
      className={`font-display font-bold tracking-[-0.04em] text-[#121417] dark:text-white whitespace-nowrap ${
        size === 'sm' ? 'text-[22px]' : 'text-[25px]'
      }`}
    >
      campusly<span className="text-[#2553FF] dark:text-[#6E92FF]">.</span>
    </span>
  );
}

export function AppShell() {
  const { profile, updatePrivateSettings } = useAuth();
  const { resolvedTheme, toggleTheme } = useTheme();

  const handleToggleTheme = () => {
    const next = toggleTheme();
    updatePrivateSettings({ theme: next }).catch(() => {
      // Non-blocking persistence error; local theme is already updated
    });
  };

  const [route, setRoute] = useState<AppRoute>('feed');
  const [viewedProfileUid, setViewedProfileUid] = useState<string>(profile?.uid || '');
  const [selectedCommunityId, setSelectedCommunityId] = useState<string | null>(null);
  const [selectedQuestId, setSelectedQuestId] = useState<string | null>(null);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [activeStoryId, setActiveStoryId] = useState<string | null>(null);
  const [highlightedPostId, setHighlightedPostId] = useState<string | null>(null);
  const [highlightedCommentId, setHighlightedCommentId] = useState<string | null>(null);
  const [pendingStudySpaceId, setPendingStudySpaceId] = useState<string | null>(null);
  const [pendingInviteToken, setPendingInviteToken] = useState<string | null>(() =>
    captureInviteTokenFromUrl() || getPendingInviteToken(),
  );
  const [globalSearchQuery, setGlobalSearchQuery] = useState('');
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [quickComposeOpen, setQuickComposeOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [upcomingEvents, setUpcomingEvents] = useState<CampusEvent[]>([]);
  const [liveAlert, setLiveAlert] = useState<NotificationItem | null>(null);
  const seenNotifIdsRef = useRef<Set<string> | null>(null);
  const liveAlertTimerRef = useRef<number | null>(null);
  const routeRef = useRef<AppRoute>(route);
  const activeConversationIdRef = useRef<string | null>(activeConversationId);

  useEffect(() => {
    routeRef.current = route;
    activeConversationIdRef.current = activeConversationId;
  }, [route, activeConversationId]);

  // Immediately clear unread message notifications for whichever conversation is open
  useEffect(() => {
    if (!profile || route !== 'messages' || !activeConversationId) return;
    setNotifications((prev) =>
      prev.map((n) =>
        !n.isRead &&
        n.type === 'message' &&
        n.targetType === 'conversation' &&
        n.targetId === activeConversationId
          ? { ...n, isRead: true }
          : n,
      ),
    );
    setLiveAlert((prev) =>
      prev && prev.type === 'message' && prev.targetId === activeConversationId ? null : prev,
    );
    void markConversationNotificationsRead(activeConversationId, profile.uid);
  }, [profile, route, activeConversationId]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 2600);
  };

  // Global Cmd+K / Ctrl+K shortcut for Quick Jump Command Palette & preview alert listener
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((o) => !o);
      }
    };
    const onPreviewAlert = (e: Event) => {
      const detail = (e as CustomEvent<{ title?: string; body?: string }>).detail;
      if (!detail) return;
      const previewItem: NotificationItem = {
        id: `preview-${Date.now()}`,
        recipientId: profile?.uid || '',
        actorId: profile?.uid || '',
        actorName: profile?.displayName || 'Campusly',
        actorUsername: profile?.username || 'campusly',
        actorAvatarUrl: profile?.avatarUrl || '',
        type: 'comment',
        title: detail.title || 'Test alert from Campusly',
        body: detail.body || 'Live in-app alerts are active on this device.',
        targetId: '',
        targetType: 'post',
        isRead: true,
        createdAt: new Date().toISOString(),
      };
      setLiveAlert(previewItem);
      if (liveAlertTimerRef.current) window.clearTimeout(liveAlertTimerRef.current);
      liveAlertTimerRef.current = window.setTimeout(() => setLiveAlert(null), 5000);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('campusly:preview-alert', onPreviewAlert);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('campusly:preview-alert', onPreviewAlert);
    };
  }, [profile]);

  // Deep-link routing from closed-tab Web Push notifications (URL query params & SW postMessage)
  useEffect(() => {
    const applyDeepLinkFromUrl = (rawUrl: string) => {
      try {
        const parsed = new URL(rawUrl, window.location.origin);
        const invite = parsed.searchParams.get('invite');
        const r = parsed.searchParams.get('route');
        const conv = parsed.searchParams.get('conversation');
        const uid = parsed.searchParams.get('uid');
        const comm = parsed.searchParams.get('community');
        const story = parsed.searchParams.get('story');
        const quest = parsed.searchParams.get('quest');
        const post = parsed.searchParams.get('post');
        const comment = parsed.searchParams.get('comment');
        const space = parsed.searchParams.get('space');

        if (invite) {
          setPendingInviteToken(invite);
          return;
        }
        if (conv) {
          setActiveConversationId(conv);
          setRoute('messages');
        } else if (uid) {
          setViewedProfileUid(uid);
          setRoute('profile');
        } else if (comm) {
          setSelectedCommunityId(comm);
          setRoute('communities');
        } else if (quest) {
          setSelectedQuestId(quest);
          setRoute('quests');
        } else if (space) {
          setPendingStudySpaceId(space);
          setRoute('study');
        } else if (post) {
          setHighlightedPostId(post);
          setHighlightedCommentId(comment || null);
          setRoute('feed');
        } else if (story) {
          setActiveStoryId(story);
          setRoute('feed');
        } else if (
          r &&
          [
            'feed',
            'explore',
            'quests',
            'messages',
            'communities',
            'study',
            'opportunities',
            'events',
            'notifications',
            'profile',
            'settings',
          ].includes(r)
        ) {
          setRoute(r as AppRoute);
        }
      } catch {
        // Ignore malformed URL
      }
    };

    if (window.location.search) {
      applyDeepLinkFromUrl(window.location.href);
      window.history.replaceState({}, '', window.location.pathname);
    }

    const onSwMessage = (event: MessageEvent) => {
      const data = event.data as {
        type?: string;
        url?: string;
        targetType?: string;
        targetId?: string;
        notifType?: string;
      };
      if (!data) return;

      if (data.type === 'CAMPUSLY_PUSH_SUBSCRIPTION_CHANGED') {
        window.dispatchEvent(new CustomEvent('campusly:push-sub-rotated'));
        return;
      }

      if (data.type !== 'CAMPUSLY_NOTIFICATION_NAVIGATE') return;
      if (data.notifType === 'call' || data.targetType === 'conversation') {
        window.dispatchEvent(new CustomEvent('campusly:check-incoming-call'));
      }
      if (data.url) {
        applyDeepLinkFromUrl(data.url);
      } else if (data.targetType === 'conversation' && data.targetId) {
        setActiveConversationId(data.targetId);
        setRoute('messages');
      } else if (data.targetType === 'profile' && data.targetId) {
        setViewedProfileUid(data.targetId);
        setRoute('profile');
      } else if (data.targetType === 'community' && data.targetId) {
        setSelectedCommunityId(data.targetId);
        setRoute('communities');
      } else if (data.targetType === 'quest' && data.targetId) {
        setSelectedQuestId(data.targetId);
        setRoute('quests');
      } else if (data.targetType === 'study' && data.targetId) {
        setPendingStudySpaceId(data.targetId);
        setRoute('study');
      } else if (data.targetType === 'post' && data.targetId) {
        const [pId, cId] = data.targetId.split('::');
        setHighlightedPostId(pId || null);
        setHighlightedCommentId(cId || null);
        setRoute('feed');
      } else if (data.targetType === 'story' && data.targetId) {
        setActiveStoryId(data.targetId);
        setRoute('feed');
      } else {
        setRoute('notifications');
      }
    };

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', onSwMessage);
      return () => navigator.serviceWorker.removeEventListener('message', onSwMessage);
    }
    return undefined;
  }, []);

  useEffect(() => {
    if (!profile) return;
    setViewedProfileUid((prev) => prev || profile.uid);
    seenNotifIdsRef.current = null;

    // Quietly keep VAPID Web Push subscription synced in Supabase if already granted
    const syncExistingPush = () => {
      const currentPrefs = getNotificationPreferences();
      if (currentPrefs.browserEnabled && getBrowserNotificationPermission() === 'granted') {
        void registerWebPushSubscription(profile.uid, currentPrefs).catch(() => {});
      }
    };
    syncExistingPush();
    window.addEventListener('campusly:push-sub-rotated', syncExistingPush);

    const u1 = subscribeConversations(profile.uid, setConversations);
    const u2 = subscribeNotifications(profile.uid, (items) => {
      const viewingConvId =
        routeRef.current === 'messages' ? activeConversationIdRef.current : null;

      // Auto-mark incoming message notifications read if that exact conversation is already open
      const autoReadIds = viewingConvId
        ? items
            .filter(
              (n) =>
                !n.isRead &&
                n.type === 'message' &&
                n.targetType === 'conversation' &&
                n.targetId === viewingConvId,
            )
            .map((n) => n.id)
        : [];

      if (autoReadIds.length > 0) {
        const autoReadSet = new Set(autoReadIds);
        setNotifications(items.map((n) => (autoReadSet.has(n.id) ? { ...n, isRead: true } : n)));
        void markConversationNotificationsRead(viewingConvId!, profile.uid);
      } else {
        setNotifications(items);
      }

      // Seed seen IDs on first snapshot so login never spams old notifications
      if (seenNotifIdsRef.current === null) {
        seenNotifIdsRef.current = new Set(items.map((n) => n.id));
        return;
      }

      const freshUnread = items.filter(
        (n) =>
          !n.isRead &&
          !seenNotifIdsRef.current!.has(n.id) &&
          !(
            viewingConvId &&
            n.type === 'message' &&
            n.targetType === 'conversation' &&
            n.targetId === viewingConvId
          ),
      );
      for (const n of items) {
        seenNotifIdsRef.current.add(n.id);
      }

      if (freshUnread.length > 0) {
        const latest = freshUnread[0];
        const prefs = getNotificationPreferences();
        if (shouldNotifyForItem(latest, prefs)) {
          if (prefs.inAppBanners) {
            setLiveAlert(latest);
            if (liveAlertTimerRef.current) window.clearTimeout(liveAlertTimerRef.current);
            liveAlertTimerRef.current = window.setTimeout(() => setLiveAlert(null), 5000);
          }
          if (prefs.soundEnabled) {
            playNotificationChime();
          }
          if (latest.type === 'mention') {
            emitPipEvent({
              type: 'mention_received',
              message: `${latest.actorName} mentioned you!`,
            });
          } else if (latest.type === 'message') {
            emitPipEvent({
              type: 'message_received',
              message: `New message from ${latest.actorName}`,
            });
          } else {
            emitPipEvent({
              type: 'notification',
              message: latest.title || `New update from ${latest.actorName}`,
            });
          }
          // OS notifications are delivered exclusively by the Service Worker push handler
          // via the Supabase webhook + send-push-notification Edge Function to prevent duplicates.
        }
      }
    });
    const u3 = subscribeEvents(setUpcomingEvents);
    return () => {
      window.removeEventListener('campusly:push-sub-rotated', syncExistingPush);
      u1();
      u2();
      u3();
      if (liveAlertTimerRef.current) window.clearTimeout(liveAlertTimerRef.current);
    };
  }, [profile]);

  const unreadMessagesCount = useMemo(() => {
    if (!profile) return 0;
    return conversations.reduce((sum, c) => sum + (c.unreadCounts?.[profile.uid] || 0), 0);
  }, [conversations, profile]);

  const unreadNotificationsCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications],
  );

  // Sync browser tab title & installed PWA app badge count
  useEffect(() => {
    syncAppBadgeAndTitle(unreadMessagesCount + unreadNotificationsCount);
    return () => syncAppBadgeAndTitle(0);
  }, [unreadMessagesCount, unreadNotificationsCount]);

  if (!profile) return null;

  const openProfile = (uid: string) => {
    setViewedProfileUid(uid);
    setRoute('profile');
    setMobileMoreOpen(false);
  };

  const openCommunity = (communityId: string) => {
    setSelectedCommunityId(communityId);
    setRoute('communities');
    setMobileMoreOpen(false);
  };

  const openChat = (convId: string) => {
    setActiveConversationId(convId);
    setRoute('messages');
    setMobileMoreOpen(false);
  };

  const handleGlobalSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setRoute('explore');
  };

  const handleNotificationTarget = (item: NotificationItem) => {
    if (item.targetType === 'conversation') {
      openChat(item.targetId);
    } else if (item.targetType === 'profile') {
      openProfile(item.targetId);
    } else if (item.targetType === 'community') {
      openCommunity(item.targetId);
    } else if (item.targetType === 'quest') {
      setSelectedQuestId(item.targetId || null);
      setRoute('quests');
    } else if (item.targetType === 'study') {
      setPendingStudySpaceId(item.targetId || null);
      setRoute('study');
    } else if (item.targetType === 'story') {
      setActiveStoryId(item.targetId);
      setRoute('feed');
    } else if (item.targetType === 'post' && item.targetId) {
      const [postId, commentId] = item.targetId.split('::');
      setHighlightedPostId(postId || null);
      setHighlightedCommentId(commentId || null);
      setRoute('feed');
    } else {
      setRoute('feed');
    }
  };

  const navItems: Array<{
    id: AppRoute;
    label: string;
    Icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: 'feed', label: 'Feed', Icon: Home },
    { id: 'quests', label: 'Quests', Icon: Flame },
    { id: 'explore', label: 'Explore', Icon: Compass },
    { id: 'messages', label: 'Messages', Icon: MessageSquare, badge: unreadMessagesCount },
    { id: 'communities', label: 'Communities', Icon: Users },
    { id: 'study', label: 'Study', Icon: BookOpen },
    { id: 'opportunities', label: 'Opportunities', Icon: Briefcase },
    { id: 'events', label: 'Events', Icon: Calendar },
    {
      id: 'notifications',
      label: 'Notifications',
      Icon: Bell,
      badge: unreadNotificationsCount,
    },
    { id: 'profile', label: 'Profile', Icon: User },
    { id: 'settings', label: 'Settings', Icon: Settings },
  ];

  const isMobileChatOpen = route === 'messages' && Boolean(activeConversationId);

  return (
    <AudioCallProvider>
    <div className="min-h-screen bg-[#F6F5F0] dark:bg-[#0A0D13] text-[#121417] dark:text-[#F2F4F8]">
      {/* Compact Mobile Top Bar (52px, stays within 15% sticky budget with bottom bar) */}
      <header className="lg:hidden sticky top-0 z-30 h-[52px] px-4 bg-[#F6F5F0]/90 dark:bg-[#0A0D13]/90 backdrop-blur-md border-b border-slate-900/[0.08] dark:border-white/[0.08] flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => setRoute('feed')}
          className="min-h-[44px] inline-flex items-center whitespace-nowrap shrink-0 cursor-pointer"
        >
          <EditorialWordmark size="sm" />
        </button>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setCommandOpen(true)}
            aria-label="Quick search and jump"
            className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-900/5 dark:hover:bg-white/5 active:scale-95 transition-transform cursor-pointer"
          >
            <Search className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => setRoute('notifications')}
            aria-label="Notifications"
            className="relative min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-900/5 dark:hover:bg-white/5 active:scale-95 transition-transform cursor-pointer"
          >
            <Bell className="w-5 h-5" />
            {unreadNotificationsCount > 0 && (
              <span className="absolute top-2 right-2 min-w-[16px] h-4 px-1 rounded-full bg-[#F9632B] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                {unreadNotificationsCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => openProfile(profile.uid)}
            aria-label="Open profile"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center active:scale-95 transition-transform cursor-pointer"
          >
            <Avatar src={profile.avatarUrl} name={profile.displayName} size="xs" />
          </button>
        </div>
      </header>

      {/* Main Responsive Container */}
      <div
        className={`max-w-[1380px] mx-auto lg:grid lg:grid-cols-12 lg:gap-8 ${
          isMobileChatOpen ? 'px-0 md:px-6' : 'px-3 sm:px-6'
        }`}
      >
        {/* Desktop Left Navigation Rail */}
        <aside className="hidden lg:flex lg:col-span-3 xl:col-span-2 flex-col justify-between gap-4 sticky top-0 h-screen overflow-y-auto no-scrollbar py-5">
          <div className="space-y-5">
            <div className="px-2 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setRoute('feed')}
                className="inline-flex items-center whitespace-nowrap cursor-pointer"
              >
                <EditorialWordmark />
              </button>
              <button
                type="button"
                onClick={handleToggleTheme}
                aria-label="Toggle light or dark theme"
                className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-500 hover:text-[#121417] dark:hover:text-white hover:bg-slate-900/[0.06] dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
              >
                {resolvedTheme === 'dark' ? (
                  <Sun className="w-4 h-4 text-amber-400" />
                ) : (
                  <Moon className="w-4 h-4" />
                )}
              </button>
            </div>

            <nav className="space-y-0.5">
              {navItems.map(({ id, label, Icon, badge }) => {
                const active =
                  route === id && (id !== 'profile' || viewedProfileUid === profile.uid);
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      if (id === 'profile') setViewedProfileUid(profile.uid);
                      if (id === 'communities') setSelectedCommunityId(null);
                      setRoute(id);
                    }}
                    className={`w-full min-h-[40px] px-3.5 py-2 rounded-xl text-[13.5px] flex items-center justify-between gap-2 transition-all duration-150 whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-[#121417] dark:bg-white text-white dark:text-[#121417] font-semibold shadow-sm'
                        : 'text-slate-600 dark:text-slate-300 font-medium hover:bg-slate-900/[0.055] dark:hover:bg-white/[0.06] hover:text-[#121417] dark:hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="w-[17px] h-[17px] shrink-0" />
                      <span>{label}</span>
                    </span>
                    {badge !== undefined && badge > 0 && (
                      <span
                        className={`min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold flex items-center justify-center tabular-nums ${
                          active ? 'bg-[#2553FF] text-white' : 'bg-[#F9632B] text-white'
                        }`}
                      >
                        {badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            <button
              type="button"
              onClick={() => setQuickComposeOpen(true)}
              className="w-full min-h-[42px] px-4 py-2 rounded-xl campus-btn-primary text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
            >
              <PenSquare className="w-4 h-4" />
              <span>New post</span>
            </button>
          </div>

          <div className="space-y-2.5">
            <PWAInstallButton variant="rail" />
            <button
              type="button"
              onClick={() => openProfile(profile.uid)}
              className="w-full p-2.5 rounded-2xl campus-card flex items-center gap-2.5 text-left hover:border-[#2553FF]/35 dark:hover:border-[#4B74FF]/40 transition-colors cursor-pointer"
            >
              <Avatar src={profile.avatarUrl} name={profile.displayName} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-[#121417] dark:text-white truncate">
                  {profile.displayName}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  @{profile.username}
                </p>
              </div>
            </button>
          </div>
        </aside>

        {/* Center Main Content */}
        <main
          className={`${
            route === 'messages'
              ? 'lg:col-span-9 xl:col-span-10'
              : 'lg:col-span-9 xl:col-span-7'
          } ${isMobileChatOpen ? 'py-0 md:py-6 pb-0' : 'py-4 sm:py-6 pb-24 lg:pb-10'}`}
        >
          <div key={route} className="campus-view-enter">
            {route === 'feed' && (
              <FeedView
                onOpenProfile={openProfile}
                onOpenCommunity={openCommunity}
                onOpenConversation={openChat}
                initialStoryId={activeStoryId}
                onInitialStoryHandled={() => setActiveStoryId(null)}
                highlightedPostId={highlightedPostId}
                highlightedCommentId={highlightedCommentId}
                onClearHighlight={() => {
                  setHighlightedPostId(null);
                  setHighlightedCommentId(null);
                }}
              />
            )}
            {route === 'quests' && (
              <QuestsView
                initialQuestId={selectedQuestId}
                onClearInitialQuest={() => setSelectedQuestId(null)}
                onOpenProfile={openProfile}
                onOpenFeed={() => setRoute('feed')}
              />
            )}
            {route === 'explore' && (
              <ExploreView
                initialQuery={globalSearchQuery}
                onOpenProfile={openProfile}
                onOpenCommunity={openCommunity}
                onNavigateTab={(t) => setRoute(t)}
              />
            )}
            {route === 'messages' && (
              <MessagesView
                conversations={conversations}
                activeConversationId={activeConversationId}
                onSelectConversation={setActiveConversationId}
                onOpenProfile={openProfile}
              />
            )}
            {route === 'communities' && (
              <CommunitiesView
                selectedCommunityId={selectedCommunityId}
                onSelectCommunity={setSelectedCommunityId}
                onOpenProfile={openProfile}
              />
            )}
            {route === 'study' && (
              <StudyView
                initialSpaceId={pendingStudySpaceId}
                onClearInitialSpace={() => setPendingStudySpaceId(null)}
                onOpenProfile={openProfile}
              />
            )}
            {route === 'opportunities' && <OpportunitiesView />}
            {route === 'events' && <EventsView />}
            {route === 'notifications' && (
              <NotificationsView
                notifications={notifications}
                onNavigateTarget={handleNotificationTarget}
              />
            )}
            {route === 'profile' && (
              <ProfileView
                targetUid={viewedProfileUid || profile.uid}
                onOpenProfile={openProfile}
                onOpenCommunity={openCommunity}
                onStartChat={openChat}
              />
            )}
            {route === 'settings' && <SettingsView />}
          </div>
        </main>

        {/* Desktop Right Context Rail */}
        {route !== 'messages' && (
          <aside className="hidden xl:block xl:col-span-3 py-6 space-y-5 sticky top-0 h-screen overflow-y-auto">
            <div className="space-y-2">
              <form onSubmit={handleGlobalSearchSubmit} className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={globalSearchQuery}
                  onChange={(e) => setGlobalSearchQuery(e.target.value)}
                  placeholder="Search Campusly..."
                  className="w-full min-h-[42px] pl-10 pr-14 py-2 text-xs rounded-2xl border border-slate-900/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#121722] focus:outline-none focus:ring-2 focus:ring-[#2553FF]/35 focus:border-[#2553FF] transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setCommandOpen(true)}
                  aria-label="Open Quick Jump"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded-md border border-slate-900/10 dark:border-white/10 text-[10px] font-mono text-slate-500 dark:text-slate-400 hover:text-[#2553FF] cursor-pointer"
                >
                  ⌘K
                </button>
              </form>
            </div>

            {/* Upcoming Campus Events Widget */}
            <div className="campus-card rounded-2xl p-4.5 space-y-3.5">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-[15px] font-bold text-[#121417] dark:text-white">
                  Upcoming Events
                </h2>
                <button
                  type="button"
                  onClick={() => setRoute('events')}
                  className="text-xs font-semibold text-[#2553FF] dark:text-[#6E92FF] hover:underline cursor-pointer"
                >
                  View all
                </button>
              </div>
              {upcomingEvents.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  No events scheduled yet. Host a study jam or club meetup!
                </p>
              ) : (
                <div className="space-y-3">
                  {upcomingEvents.slice(0, 3).map((evt) => {
                    const dt = new Date(evt.startsAt);
                    const hasDate = !Number.isNaN(dt.getTime());
                    const month = hasDate
                      ? dt.toLocaleString(undefined, { month: 'short' })
                      : 'Soon';
                    const day = hasDate ? String(dt.getDate()) : '·';
                    return (
                      <button
                        key={evt.id}
                        type="button"
                        onClick={() => setRoute('events')}
                        className="w-full text-left flex items-center gap-3 group cursor-pointer"
                      >
                        <div className="w-10 h-10 rounded-xl bg-[#F4F2EC] dark:bg-[#192130] border border-slate-900/[0.06] dark:border-white/[0.06] flex flex-col items-center justify-center shrink-0">
                          <span className="text-[9px] font-bold uppercase tracking-wider text-[#2553FF] dark:text-[#6E92FF] leading-none">
                            {month}
                          </span>
                          <span className="font-display text-sm font-bold text-[#121417] dark:text-white leading-tight tabular-nums">
                            {day}
                          </span>
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-[#121417] dark:text-slate-100 truncate group-hover:text-[#2553FF] dark:group-hover:text-[#6E92FF] transition-colors">
                            {evt.title}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
                            {evt.location} · {evt.rsvpCount} going
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Student Ecosystem Quick Shortcuts */}
            <div className="campus-card rounded-2xl p-4.5 space-y-2.5">
              <h2 className="font-display text-[15px] font-bold text-[#121417] dark:text-white">
                Campus Spaces
              </h2>
              <div className="divide-y divide-slate-900/[0.06] dark:divide-white/[0.06] text-xs">
                <button
                  type="button"
                  onClick={() => setRoute('quests')}
                  className="w-full py-2.5 text-left text-[#F9632B] hover:opacity-80 flex items-center justify-between transition-colors font-semibold cursor-pointer"
                >
                  <span>Campusly Quests & Mysteries</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setRoute('study')}
                  className="w-full py-2.5 text-left text-slate-700 dark:text-slate-300 hover:text-[#2553FF] dark:hover:text-[#6E92FF] flex items-center justify-between transition-colors font-medium cursor-pointer"
                >
                  <span>Study Spaces & Q&A</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
                </button>
                <button
                  type="button"
                  onClick={() => setRoute('opportunities')}
                  className="w-full py-2.5 text-left text-slate-700 dark:text-slate-300 hover:text-[#2553FF] dark:hover:text-[#6E92FF] flex items-center justify-between transition-colors font-medium cursor-pointer"
                >
                  <span>Internships & Hackathons</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
                </button>
                <button
                  type="button"
                  onClick={() => setRoute('communities')}
                  className="w-full pt-2.5 pb-0.5 text-left text-slate-700 dark:text-slate-300 hover:text-[#2553FF] dark:hover:text-[#6E92FF] flex items-center justify-between transition-colors font-medium cursor-pointer"
                >
                  <span>Student Communities</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
                </button>
              </div>
            </div>
          </aside>
        )}
      </div>

      {/* Mobile Thumb-Zone Bottom Tab Bar with Integrated Quick Compose Trigger */}
      {!isMobileChatOpen && (
        <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/92 dark:bg-[#121722]/92 backdrop-blur-md border-t border-slate-900/[0.08] dark:border-white/[0.08] pb-safe">
          <div className="grid grid-cols-5 h-[58px] items-center">
            <button
              type="button"
              onClick={() => {
                setRoute('feed');
                setMobileMoreOpen(false);
              }}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[10px] transition-colors active:scale-95 cursor-pointer ${
                route === 'feed'
                  ? 'text-[#2553FF] dark:text-[#6E92FF] font-semibold'
                  : 'text-slate-500 dark:text-slate-400 font-medium'
              }`}
            >
              <Home className="w-[21px] h-[21px]" />
              <span>Feed</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setRoute('explore');
                setMobileMoreOpen(false);
              }}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[10px] transition-colors active:scale-95 cursor-pointer ${
                route === 'explore'
                  ? 'text-[#2553FF] dark:text-[#6E92FF] font-semibold'
                  : 'text-slate-500 dark:text-slate-400 font-medium'
              }`}
            >
              <Compass className="w-[21px] h-[21px]" />
              <span>Explore</span>
            </button>

            {/* Center One-Tap Compose Action */}
            <div className="flex items-center justify-center">
              <button
                type="button"
                onClick={() => {
                  setMobileMoreOpen(false);
                  setQuickComposeOpen(true);
                }}
                aria-label="Create new post"
                className="w-11 h-11 rounded-2xl campus-btn-primary flex items-center justify-center active:scale-95 transition-transform cursor-pointer"
              >
                <Plus className="w-5 h-5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setRoute('messages');
                setMobileMoreOpen(false);
              }}
              className={`relative min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[10px] transition-colors active:scale-95 cursor-pointer ${
                route === 'messages'
                  ? 'text-[#2553FF] dark:text-[#6E92FF] font-semibold'
                  : 'text-slate-500 dark:text-slate-400 font-medium'
              }`}
            >
              <MessageSquare className="w-[21px] h-[21px]" />
              <span>Chat</span>
              {unreadMessagesCount > 0 && (
                <span className="absolute top-1.5 right-3 min-w-[16px] h-4 px-1 rounded-full bg-[#F9632B] text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                  {unreadMessagesCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setMobileMoreOpen((o) => !o)}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[10px] transition-colors active:scale-95 cursor-pointer ${
                mobileMoreOpen
                  ? 'text-[#2553FF] dark:text-[#6E92FF] font-semibold'
                  : 'text-slate-500 dark:text-slate-400 font-medium'
              }`}
            >
              <Menu className="w-[21px] h-[21px]" />
              <span>More</span>
            </button>
          </div>
        </nav>
      )}

      {/* Mobile More Bottom Sheet */}
      {mobileMoreOpen && (
        <div
          onClick={() => setMobileMoreOpen(false)}
          className="lg:hidden fixed inset-0 z-40 bg-black/50 backdrop-blur-sm flex items-end"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full bg-white dark:bg-[#121722] rounded-t-3xl px-5 pt-3 pb-8 space-y-4 border-t border-slate-900/10 dark:border-white/10 shadow-2xl animate-sheet-up"
          >
            <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto" />
            <div className="flex items-center justify-between">
              <EditorialWordmark size="sm" />
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                aria-label="Close menu"
                className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {(
                [
                  { id: 'quests', label: 'Campus Quests', Icon: Flame },
                  { id: 'communities', label: 'Communities', Icon: Users },
                  { id: 'study', label: 'Study Spaces', Icon: BookOpen },
                  { id: 'opportunities', label: 'Opportunities', Icon: Briefcase },
                  { id: 'events', label: 'Campus Events', Icon: Calendar },
                  { id: 'notifications', label: 'Notifications', Icon: Bell },
                  { id: 'profile', label: 'My Profile', Icon: User },
                  { id: 'settings', label: 'Settings', Icon: Settings },
                ] as const
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    if (id === 'profile') setViewedProfileUid(profile.uid);
                    if (id === 'communities') setSelectedCommunityId(null);
                    setRoute(id);
                    setMobileMoreOpen(false);
                  }}
                  className="min-h-[48px] px-3.5 py-3 rounded-2xl border border-slate-900/10 dark:border-white/10 bg-[#F8F7F4] dark:bg-[#192130] text-xs font-semibold flex items-center gap-2.5 active:scale-[0.98] transition-transform cursor-pointer"
                >
                  <Icon className="w-4 h-4 text-[#2553FF] dark:text-[#6E92FF] shrink-0" />
                  <span className="truncate">{label}</span>
                </button>
              ))}
            </div>
            <div className="space-y-2.5">
              <PWAInstallButton variant="rail" />
              <button
                type="button"
                onClick={handleToggleTheme}
                className="w-full min-h-[46px] px-4 py-2.5 rounded-2xl bg-[#121417] dark:bg-white text-white dark:text-[#121417] text-xs font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition-transform cursor-pointer"
              >
                {resolvedTheme === 'dark' ? (
                  <>
                    <Sun className="w-4 h-4" />
                    <span>Switch to Light Mode</span>
                  </>
                ) : (
                  <>
                    <Moon className="w-4 h-4" />
                    <span>Switch to Dark Mode</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Compose Bottom Sheet (Mobile) / Modal (Desktop) */}
      {quickComposeOpen && (
        <div
          onClick={() => setQuickComposeOpen(false)}
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-xl bg-[#F6F5F0] dark:bg-[#0D121C] rounded-t-3xl sm:rounded-3xl p-4 sm:p-5 border border-slate-900/10 dark:border-white/10 shadow-2xl space-y-3 max-h-[90vh] overflow-y-auto animate-sheet-up pb-7 sm:pb-5"
          >
            <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto" />
            <div className="flex items-center justify-between px-1">
              <h2 className="font-display text-base font-bold text-[#121417] dark:text-white">
                Share with Campusly
              </h2>
              <button
                type="button"
                onClick={() => setQuickComposeOpen(false)}
                aria-label="Close composer"
                className="min-h-[38px] min-w-[38px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <PostComposer
              onPostCreated={() => {
                setQuickComposeOpen(false);
                setRoute('feed');
                showToast('Post published to your campus feed');
              }}
            />
          </div>
        </div>
      )}

      {/* Quick Jump Command Palette (Cmd+K / Mobile Search) */}
      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        resolvedTheme={resolvedTheme}
        onToggleTheme={handleToggleTheme}
        onNavigate={(next) => {
          if (next === 'profile') setViewedProfileUid(profile.uid);
          if (next === 'communities') setSelectedCommunityId(null);
          setRoute(next);
        }}
        onOpenProfile={openProfile}
        onOpenCommunity={openCommunity}
        onOpenQuickCompose={() => setQuickComposeOpen(true)}
      />

      {/* Live Clickable In-App Notification Banner */}
      {liveAlert && (
        <div
          role="status"
          className="fixed top-16 lg:top-5 right-3 left-3 sm:left-auto sm:right-5 sm:w-[360px] z-50 animate-campus-fade"
        >
          <div className="bg-white dark:bg-[#161E2E] border border-slate-900/12 dark:border-white/14 rounded-2xl shadow-2xl p-3.5 flex items-start gap-3">
            <button
              type="button"
              onClick={() => {
                if (!liveAlert.id.startsWith('preview-')) {
                  if (!liveAlert.isRead) void markNotificationRead(liveAlert.id).catch(() => {});
                  handleNotificationTarget(liveAlert);
                } else {
                  setRoute('notifications');
                }
                setLiveAlert(null);
              }}
              className="flex-1 min-w-0 flex items-start gap-3 text-left cursor-pointer"
            >
              <Avatar src={liveAlert.actorAvatarUrl} name={liveAlert.actorName} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-[#121417] dark:text-white truncate">
                  {liveAlert.title}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 mt-0.5 leading-snug">
                  {liveAlert.body}
                </p>
              </div>
            </button>
            <button
              type="button"
              onClick={() => setLiveAlert(null)}
              aria-label="Dismiss notification"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-[#121417] dark:hover:text-white shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Brief Tactile Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-2xl bg-[#121417] dark:bg-white text-white dark:text-[#121417] text-xs font-semibold shadow-xl animate-campus-fade whitespace-nowrap"
        >
          {toastMessage}
        </div>
      )}

      {/* Context-Aware Interactive Pip Mascot */}
      {!isMobileChatOpen && (
        <PipMascot
          docked
          route={route}
          unreadCount={unreadMessagesCount + unreadNotificationsCount}
          displayName={profile.displayName}
          onNavigate={(next) => setRoute(next)}
        />
      )}

      {/* Shareable Group Invitation Acceptance Modal */}
      <GroupInviteAcceptModal
        token={pendingInviteToken}
        onDismiss={() => setPendingInviteToken(null)}
        onJoined={(res) => {
          setPendingInviteToken(null);
          showToast(
            res.alreadyMember
              ? `Opened ${res.name}`
              : `Joined ${res.name}`,
          );
          if (res.targetType === 'community') {
            setSelectedCommunityId(res.targetId);
            setRoute('communities');
          } else {
            setActiveConversationId(res.targetId);
            setRoute('messages');
          }
        }}
      />

      {/* Global Free WebRTC Audio & Video Calling Overlay */}
      <AudioCallOverlay />
    </div>
    </AudioCallProvider>
  );
}
