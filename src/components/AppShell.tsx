import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Bell,
  BookOpen,
  Briefcase,
  Calendar,
  Compass,
  Home,
  Menu,
  MessageSquare,
  Moon,
  Search,
  Settings,
  Sun,
  User,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import {
  subscribeConversations,
  subscribeEvents,
  subscribeNotifications,
} from '../services/firestoreService';
import type { AppRoute, CampusEvent, Conversation, NotificationItem } from '../types/campusly';
import { Avatar } from './Avatar';
import { CommunitiesView } from './CommunitiesView';
import { EventsView } from './EventsView';
import { ExploreView } from './ExploreView';
import { FeedView } from './FeedView';
import { MessagesView } from './MessagesView';
import { NotificationsView } from './NotificationsView';
import { OpportunitiesView } from './OpportunitiesView';
import { PipMascot } from './PipMascot';
import { ProfileView } from './ProfileView';
import { PWAInstallButton } from './PWAInstallButton';
import { SettingsView } from './SettingsView';
import { StudyView } from './StudyView';

function BrandMark() {
  return (
    <span className="w-7 h-7 rounded-lg bg-[#2553FF] text-white flex items-center justify-center shadow-sm shrink-0">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M16.5 7.5A6.5 6.5 0 1 0 16.5 16.5"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <circle cx="17.5" cy="12" r="2.2" fill="#F9632B" />
      </svg>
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
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [globalSearchQuery, setGlobalSearchQuery] = useState('');
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [upcomingEvents, setUpcomingEvents] = useState<CampusEvent[]>([]);

  useEffect(() => {
    if (!profile) return;
    setViewedProfileUid((prev) => prev || profile.uid);
    const u1 = subscribeConversations(profile.uid, setConversations);
    const u2 = subscribeNotifications(profile.uid, setNotifications);
    const u3 = subscribeEvents(setUpcomingEvents);
    return () => {
      u1();
      u2();
      u3();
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
    <div className="min-h-screen bg-[#F6F5F0] dark:bg-[#0A0D13] text-[#121417] dark:text-[#F2F4F8]">
      {/* Compact Mobile Top Bar (52px) */}
      <header className="lg:hidden sticky top-0 z-30 h-[52px] px-4 bg-[#F6F5F0]/90 dark:bg-[#0A0D13]/90 backdrop-blur-md border-b border-slate-900/[0.07] dark:border-white/[0.07] flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => setRoute('feed')}
          className="inline-flex items-center gap-2 font-display text-lg font-bold tracking-tight whitespace-nowrap shrink-0"
        >
          <BrandMark />
          <span>Campusly</span>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setRoute('explore')}
            aria-label="Search Campusly"
            className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-900/5 dark:hover:bg-white/5"
          >
            <Search className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => setRoute('notifications')}
            aria-label="Notifications"
            className="relative min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-900/5 dark:hover:bg-white/5"
          >
            <Bell className="w-5 h-5" />
            {unreadNotificationsCount > 0 && (
              <span className="absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-[#F9632B] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                {unreadNotificationsCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => openProfile(profile.uid)}
            aria-label="Open profile"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center"
          >
            <Avatar src={profile.avatarUrl} name={profile.displayName} size="xs" />
          </button>
        </div>
      </header>

      {/* Main Responsive Container */}
      <div className="max-w-[1380px] mx-auto px-3 sm:px-6 lg:grid lg:grid-cols-12 lg:gap-8">
        {/* Desktop Left Navigation Rail */}
        <aside className="hidden lg:flex lg:col-span-3 xl:col-span-2 flex-col justify-between sticky top-0 h-screen py-5">
          <div className="space-y-6">
            <div className="px-2 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setRoute('feed')}
                className="inline-flex items-center gap-2.5 font-display text-xl font-bold tracking-tight text-[#121417] dark:text-white whitespace-nowrap"
              >
                <BrandMark />
                <span>Campusly</span>
              </button>
              <button
                type="button"
                onClick={handleToggleTheme}
                aria-label="Toggle light or dark theme"
                className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-500 hover:text-[#121417] dark:hover:text-white hover:bg-slate-900/[0.06] dark:hover:bg-white/[0.08] transition-colors"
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
                    className={`w-full min-h-[42px] px-3.5 py-2 rounded-xl text-[13.5px] flex items-center justify-between gap-2 transition-all duration-150 whitespace-nowrap ${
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
                          active
                            ? 'bg-[#2553FF] text-white'
                            : 'bg-[#F9632B] text-white'
                        }`}
                      >
                        {badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="space-y-2.5">
            <PWAInstallButton variant="rail" />
            <button
              type="button"
              onClick={() => openProfile(profile.uid)}
              className="w-full p-2.5 rounded-2xl campus-card flex items-center gap-2.5 text-left hover:border-[#2553FF]/35 dark:hover:border-[#4B74FF]/40 transition-colors"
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
          className={`py-4 sm:py-6 ${
            route === 'messages'
              ? 'lg:col-span-9 xl:col-span-10'
              : 'lg:col-span-9 xl:col-span-7'
          } ${isMobileChatOpen ? 'pb-2' : 'pb-24 lg:pb-10'}`}
        >
          {route === 'feed' && (
            <FeedView onOpenProfile={openProfile} onOpenCommunity={openCommunity} />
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
          {route === 'study' && <StudyView />}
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
        </main>

        {/* Desktop Right Context Rail */}
        {route !== 'messages' && (
          <aside className="hidden xl:block xl:col-span-3 py-6 space-y-5 sticky top-0 h-screen overflow-y-auto">
            <form onSubmit={handleGlobalSearchSubmit} className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={globalSearchQuery}
                onChange={(e) => setGlobalSearchQuery(e.target.value)}
                placeholder="Search Campusly..."
                className="w-full min-h-[42px] pl-10 pr-3.5 py-2 text-xs rounded-2xl border border-slate-900/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#121722] focus:outline-none focus:ring-2 focus:ring-[#2553FF]/35 focus:border-[#2553FF] transition-colors"
              />
            </form>

            {/* Upcoming Campus Events Widget */}
            <div className="campus-card rounded-2xl p-4.5 space-y-3.5">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-[15px] font-bold text-[#121417] dark:text-white">
                  Upcoming Events
                </h2>
                <button
                  type="button"
                  onClick={() => setRoute('events')}
                  className="text-xs font-semibold text-[#2553FF] dark:text-[#6E92FF] hover:underline"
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
                        className="w-full text-left flex items-center gap-3 group"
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
                  onClick={() => setRoute('study')}
                  className="w-full py-2.5 text-left text-slate-700 dark:text-slate-300 hover:text-[#2553FF] dark:hover:text-[#6E92FF] flex items-center justify-between transition-colors font-medium"
                >
                  <span>Study Spaces & Q&A</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
                </button>
                <button
                  type="button"
                  onClick={() => setRoute('opportunities')}
                  className="w-full py-2.5 text-left text-slate-700 dark:text-slate-300 hover:text-[#2553FF] dark:hover:text-[#6E92FF] flex items-center justify-between transition-colors font-medium"
                >
                  <span>Internships & Hackathons</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
                </button>
                <button
                  type="button"
                  onClick={() => setRoute('communities')}
                  className="w-full pt-2.5 pb-0.5 text-left text-slate-700 dark:text-slate-300 hover:text-[#2553FF] dark:hover:text-[#6E92FF] flex items-center justify-between transition-colors font-medium"
                >
                  <span>Student Communities</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
                </button>
              </div>
            </div>
          </aside>
        )}
      </div>

      {/* Mobile Bottom Navigation Bar (56px, hidden inside open chat so composer stays above keyboard) */}
      {!isMobileChatOpen && (
        <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/92 dark:bg-[#121722]/92 backdrop-blur-md border-t border-slate-900/[0.08] dark:border-white/[0.08] pb-safe">
          <div className="grid grid-cols-5 h-14">
            {(
              [
                { id: 'feed', label: 'Feed', Icon: Home },
                { id: 'explore', label: 'Explore', Icon: Compass },
                {
                  id: 'messages',
                  label: 'Chat',
                  Icon: MessageSquare,
                  badge: unreadMessagesCount,
                },
                { id: 'communities', label: 'Clubs', Icon: Users },
              ] as const
            ).map(({ id, label, Icon, ...rest }) => {
              const badge = 'badge' in rest ? rest.badge : 0;
              const active = route === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setRoute(id);
                    setMobileMoreOpen(false);
                  }}
                  className={`relative flex flex-col items-center justify-center gap-0.5 text-[10px] transition-colors ${
                    active
                      ? 'text-[#2553FF] dark:text-[#6E92FF] font-semibold'
                      : 'text-slate-500 dark:text-slate-400 font-medium'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span>{label}</span>
                  {badge > 0 && (
                    <span className="absolute top-1.5 right-3 min-w-[16px] h-4 px-1 rounded-full bg-[#F9632B] text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                      {badge}
                    </span>
                  )}
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setMobileMoreOpen((o) => !o)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] transition-colors ${
                mobileMoreOpen
                  ? 'text-[#2553FF] dark:text-[#6E92FF] font-semibold'
                  : 'text-slate-500 dark:text-slate-400 font-medium'
              }`}
            >
              <Menu className="w-5 h-5" />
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
            className="w-full bg-white dark:bg-[#121722] rounded-t-3xl px-5 pt-3 pb-8 space-y-4 border-t border-slate-900/10 dark:border-white/10 shadow-2xl"
          >
            <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto" />
            <div className="flex items-center justify-between">
              <span className="font-display text-base font-bold">Campusly Menu</span>
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {(
                [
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
                    setRoute(id);
                    setMobileMoreOpen(false);
                  }}
                  className="min-h-[48px] px-3.5 py-3 rounded-2xl border border-slate-900/10 dark:border-white/10 bg-[#F8F7F4] dark:bg-[#192130] text-xs font-semibold flex items-center gap-2.5 active:scale-[0.98] transition-transform"
                >
                  <Icon className="w-4 h-4 text-[#2553FF] dark:text-[#6E92FF]" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
            <div className="space-y-2.5">
              <PWAInstallButton variant="rail" />
              <button
                type="button"
                onClick={handleToggleTheme}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-[#121417] dark:bg-white text-white dark:text-[#121417] text-xs font-semibold flex items-center justify-center gap-2"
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

      {/* Interactive Pip Mascot (Docked away from active mobile DM composer) */}
      {!isMobileChatOpen && <PipMascot docked />}
    </div>
  );
}
