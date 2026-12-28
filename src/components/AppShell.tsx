import React, { lazy, startTransition, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Bell,
  BookOpen,
  Briefcase,
  Calendar,
  Compass,
  Flame,
  Gamepad2,
  Home,
  Layers,
  Menu,
  MessageSquare,
  Moon,
  PackageSearch,
  PenSquare,
  Plus,
  Search,
  Settings,
  Sparkles,
  Sun,
  User,
  Users,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { AudioCallProvider } from '../contexts/AudioCallContext';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import {
  ChristmasFairyLights,
  ChristmasSnowfall,
  ChristmasToggleButton,
} from './ChristmasTheme';
import { consumeTopBackCloseHandler, useBackButtonClose } from '../lib/backNavigation';
import { captureInviteTokenFromUrl, getPendingInviteToken } from '../lib/groupInvites';
import { hapticTap } from '../lib/haptics';
import {
  getBrowserNotificationPermission,
  getNotificationPreferences,
  getPushDiagnostics,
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
import type { ArenaMode } from '../services/arenaService';
import { dispatchDailyHotTakeNotification } from '../services/dailyHotTakeNotification';
import { parseFlipChallengeUrl, type FlipChallengeSeed } from '../services/flipChallengeService';
import type { AppRoute, CampusEvent, Conversation, NotificationItem } from '../types/campusly';
import { AudioCallOverlay } from './AudioCallOverlay';
import { Avatar } from './Avatar';
import { BrandMark } from './BrandMark';
import { FeedView } from './FeedView';
import { NotificationOptInModal } from './NotificationOptInModal';
import { PipMascot } from './PipMascot';
import { PostComposer } from './PostComposer';
import { PWAInstallButton } from './PWAInstallButton';
import { RetentionToastLayer } from './RetentionToastLayer';

// Code-split secondary views & modals to keep initial mobile/laptop startup fast
const loadArenaView = () => import('./ArenaView').then((m) => ({ default: m.ArenaView }));
const loadCommandPalette = () =>
  import('./CommandPalette').then((m) => ({ default: m.CommandPalette }));
const loadCommunitiesView = () =>
  import('./CommunitiesView').then((m) => ({ default: m.CommunitiesView }));
const loadEventsView = () => import('./EventsView').then((m) => ({ default: m.EventsView }));
const loadExploreView = () => import('./ExploreView').then((m) => ({ default: m.ExploreView }));
const loadGroupInviteAcceptModal = () =>
  import('./GroupInviteAcceptModal').then((m) => ({ default: m.GroupInviteAcceptModal }));
const loadLostFoundView = () =>
  import('./LostFoundView').then((m) => ({ default: m.LostFoundView }));
const loadMessagesView = () =>
  import('./MessagesView').then((m) => ({ default: m.MessagesView }));
const loadNotificationsView = () =>
  import('./NotificationsView').then((m) => ({ default: m.NotificationsView }));
const loadOpportunitiesView = () =>
  import('./OpportunitiesView').then((m) => ({ default: m.OpportunitiesView }));
const loadProfileView = () => import('./ProfileView').then((m) => ({ default: m.ProfileView }));
const loadQuestsView = () => import('./QuestsView').then((m) => ({ default: m.QuestsView }));
const loadSettingsView = () =>
  import('./SettingsView').then((m) => ({ default: m.SettingsView }));
const loadStudyView = () => import('./StudyView').then((m) => ({ default: m.StudyView }));
const loadFlipView = () => import('./FlipView').then((m) => ({ default: m.FlipView }));

const ArenaView = lazy(loadArenaView);
const CommandPalette = lazy(loadCommandPalette);
const CommunitiesView = lazy(loadCommunitiesView);
const EventsView = lazy(loadEventsView);
const ExploreView = lazy(loadExploreView);
const FlipView = lazy(loadFlipView);
const GroupInviteAcceptModal = lazy(loadGroupInviteAcceptModal);
const LostFoundView = lazy(loadLostFoundView);
const MessagesView = lazy(loadMessagesView);
const NotificationsView = lazy(loadNotificationsView);
const OpportunitiesView = lazy(loadOpportunitiesView);
const ProfileView = lazy(loadProfileView);
const QuestsView = lazy(loadQuestsView);
const SettingsView = lazy(loadSettingsView);
const StudyView = lazy(loadStudyView);

const ROUTE_PREFETCHERS: Partial<Record<AppRoute, () => Promise<unknown>>> = {
  flip: loadFlipView,
  arena: loadArenaView,
  lost_found: loadLostFoundView,
  explore: loadExploreView,
  messages: loadMessagesView,
  communities: loadCommunitiesView,
  study: loadStudyView,
  quests: loadQuestsView,
  opportunities: loadOpportunitiesView,
  events: loadEventsView,
  notifications: loadNotificationsView,
  profile: loadProfileView,
  settings: loadSettingsView,
};

function prefetchRoute(target: AppRoute) {
  const loader = ROUTE_PREFETCHERS[target];
  if (loader) {
    void loader().catch(() => {});
  }
}

function RouteSkeleton() {
  return (
    <div className="space-y-4 py-1" aria-busy="true" aria-label="Loading view">
      <div className="h-9 w-48 rounded-2xl campus-skeleton" />
      <div className="campus-card rounded-[26px] p-5 space-y-3.5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full campus-skeleton shrink-0" />
          <div className="space-y-2 flex-1">
            <div className="h-3.5 w-36 rounded-lg campus-skeleton" />
            <div className="h-2.5 w-24 rounded-lg campus-skeleton" />
          </div>
        </div>
        <div className="h-3.5 w-[90%] rounded-lg campus-skeleton" />
        <div className="h-3.5 w-[68%] rounded-lg campus-skeleton" />
      </div>
      <div className="campus-card rounded-[26px] p-5 space-y-3">
        <div className="h-3.5 w-[80%] rounded-lg campus-skeleton" />
        <div className="h-28 w-full rounded-2xl campus-skeleton" />
      </div>
    </div>
  );
}

interface CampusHistorySnapshot {
  __campusly: true;
  index: number;
  route: AppRoute;
  activeConversationId: string | null;
  viewedProfileUid: string;
  selectedCommunityId: string | null;
  selectedQuestId: string | null;
  pendingStudySpaceId: string | null;
}

function isCampusSnapshot(state: unknown): state is CampusHistorySnapshot {
  return Boolean(
    state &&
      typeof state === 'object' &&
      (state as { __campusly?: unknown }).__campusly === true &&
      typeof (state as { route?: unknown }).route === 'string',
  );
}

function isSameSnapshot(a: CampusHistorySnapshot, b: CampusHistorySnapshot): boolean {
  return (
    a.route === b.route &&
    a.activeConversationId === b.activeConversationId &&
    a.viewedProfileUid === b.viewedProfileUid &&
    a.selectedCommunityId === b.selectedCommunityId &&
    a.selectedQuestId === b.selectedQuestId &&
    a.pendingStudySpaceId === b.pendingStudySpaceId
  );
}

export function AppShell() {
  const { profile, updatePrivateSettings } = useAuth();
  const { resolvedTheme, toggleTheme } = useTheme();
  const { showToast: pushToast } = useToast();

  const handleToggleTheme = (origin?: React.MouseEvent) => {
    const next = toggleTheme(origin);
    updatePrivateSettings({ theme: next }).catch(() => {
      // Non-blocking persistence error; local theme is already updated
    });
  };

  const [route, setRoute] = useState<AppRoute>('feed');
  const [arenaInitialMode, setArenaInitialMode] = useState<ArenaMode | 'leaderboard'>('pulse');
  const [arenaJoinRequest, setArenaJoinRequest] = useState<{
    mode: ArenaMode;
    room: string;
    nonce: number;
  } | null>(null);
  const [flipChallengeRequest, setFlipChallengeRequest] = useState<FlipChallengeSeed | null>(null);
  const [viewedProfileUid, setViewedProfileUid] = useState<string>(profile?.uid || '');
  const [selectedCommunityId, setSelectedCommunityId] = useState<string | null>(null);
  const [selectedQuestId, setSelectedQuestId] = useState<string | null>(null);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [activeStoryId, setActiveStoryId] = useState<string | null>(null);
  const [highlightedPostId, setHighlightedPostId] = useState<string | null>(null);
  const [highlightedCommentId, setHighlightedCommentId] = useState<string | null>(null);
  const [pendingStudySpaceId, setPendingStudySpaceId] = useState<string | null>(null);
  const [pendingLostFoundId, setPendingLostFoundId] = useState<string | null>(null);
  const [pendingInviteToken, setPendingInviteToken] = useState<string | null>(() =>
    captureInviteTokenFromUrl() || getPendingInviteToken(),
  );
  const [globalSearchQuery, setGlobalSearchQuery] = useState('');
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [quickComposeOpen, setQuickComposeOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [notifPromptOpen, setNotifPromptOpen] = useState(false);
  const [feedSwipeOffset, setFeedSwipeOffset] = useState(0);
  const feedSwipeRef = useRef<{
    tracking: boolean;
    locked: boolean;
    cancelled: boolean;
    startX: number;
    startY: number;
    startTime: number;
  }>({
    tracking: false,
    locked: false,
    cancelled: false,
    startX: 0,
    startY: 0,
    startTime: 0,
  });

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [upcomingEvents, setUpcomingEvents] = useState<CampusEvent[]>([]);
  const [liveAlert, setLiveAlert] = useState<NotificationItem | null>(null);
  const seenNotifIdsRef = useRef<Set<string> | null>(null);
  const dailyTakeCheckDoneRef = useRef<string | null>(null);
  const liveAlertTimerRef = useRef<number | null>(null);
  const dailyTakeTimerRef = useRef<number | null>(null);
  const routeRef = useRef<AppRoute>(route);
  const activeConversationIdRef = useRef<string | null>(activeConversationId);
  const scrollPositionsRef = useRef<Partial<Record<AppRoute, number>>>({});
  const currentSnapshotRef = useRef<CampusHistorySnapshot>({
    __campusly: true,
    index: 1,
    route: 'feed',
    activeConversationId: null,
    viewedProfileUid: profile?.uid || '',
    selectedCommunityId: null,
    selectedQuestId: null,
    pendingStudySpaceId: null,
  });
  const historyStackRef = useRef<CampusHistorySnapshot[]>([currentSnapshotRef.current]);
  const exitConfirmUntilRef = useRef<number>(0);
  const initialHrefRef = useRef<string>(
    typeof window !== 'undefined' && window.location.search ? window.location.href : '',
  );

  useEffect(() => {
    routeRef.current = route;
    activeConversationIdRef.current = activeConversationId;
  }, [route, activeConversationId]);

  const showToast = useCallback(
    (msg: string) => {
      pushToast(msg);
    },
    [pushToast],
  );

  // Register shell-level overlays so hardware/gesture Back closes them instead of leaving the page
  useBackButtonClose(mobileMoreOpen, () => setMobileMoreOpen(false));
  useBackButtonClose(quickComposeOpen, () => setQuickComposeOpen(false));
  useBackButtonClose(commandOpen, () => setCommandOpen(false));
  useBackButtonClose(notifPromptOpen, () => setNotifPromptOpen(false));
  useBackButtonClose(Boolean(pendingInviteToken), () => setPendingInviteToken(null));

  useEffect(() => {
    if (!mobileMoreOpen && !quickComposeOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (quickComposeOpen) {
        e.preventDefault();
        setQuickComposeOpen(false);
      } else if (mobileMoreOpen) {
        e.preventDefault();
        setMobileMoreOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMoreOpen, quickComposeOpen]);

  const applySnapshotToState = useCallback(
    (snap: CampusHistorySnapshot, options?: { resetScroll?: boolean; immediate?: boolean }) => {
      const prevRoute = routeRef.current;
      scrollPositionsRef.current[prevRoute] = window.scrollY;
      setMobileMoreOpen(false);
      prefetchRoute(snap.route);

      const apply = () => {
        setRoute(snap.route);
        setActiveConversationId(snap.activeConversationId);
        if (snap.viewedProfileUid) setViewedProfileUid(snap.viewedProfileUid);
        setSelectedCommunityId(snap.selectedCommunityId);
        setSelectedQuestId(snap.selectedQuestId);
        setPendingStudySpaceId(snap.pendingStudySpaceId);
      };

      if (options?.immediate) {
        apply();
      } else {
        startTransition(apply);
      }

      const targetY = options?.resetScroll ? 0 : (scrollPositionsRef.current[snap.route] ?? 0);
      window.requestAnimationFrame(() => {
        window.scrollTo({ top: targetY, behavior: 'auto' });
      });
    },
    [],
  );

  const commitNavigation = useCallback(
    (
      patch: Partial<Omit<CampusHistorySnapshot, '__campusly' | 'index'>>,
      options?: { resetScroll?: boolean; replace?: boolean; silentHaptic?: boolean; immediate?: boolean },
    ) => {
      const prev = currentSnapshotRef.current;
      setMobileMoreOpen(false);
      if (!options?.silentHaptic) hapticTap('light');

      const next: CampusHistorySnapshot = {
        __campusly: true,
        index: options?.replace ? prev.index : prev.index + 1,
        route: patch.route ?? prev.route,
        activeConversationId:
          patch.activeConversationId !== undefined
            ? patch.activeConversationId
            : prev.activeConversationId,
        viewedProfileUid:
          patch.viewedProfileUid !== undefined ? patch.viewedProfileUid : prev.viewedProfileUid,
        selectedCommunityId:
          patch.selectedCommunityId !== undefined
            ? patch.selectedCommunityId
            : prev.selectedCommunityId,
        selectedQuestId:
          patch.selectedQuestId !== undefined ? patch.selectedQuestId : prev.selectedQuestId,
        pendingStudySpaceId:
          patch.pendingStudySpaceId !== undefined
            ? patch.pendingStudySpaceId
            : prev.pendingStudySpaceId,
      };

      if (isSameSnapshot(prev, next)) {
        if (!options?.resetScroll) {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
        return;
      }

      currentSnapshotRef.current = next;
      if (options?.replace) {
        historyStackRef.current[Math.max(0, historyStackRef.current.length - 1)] = next;
        try {
          window.history.replaceState(next, '');
        } catch {
          // Ignore History API restriction
        }
      } else {
        historyStackRef.current = [...historyStackRef.current, next].slice(-50);
        try {
          window.history.pushState(next, '');
        } catch {
          // Ignore History API restriction
        }
      }

      applySnapshotToState(next, {
        resetScroll: options?.resetScroll,
        immediate: options?.immediate,
      });
    },
    [applySnapshotToState],
  );

  // Initialize mobile-friendly root history guard & listen to hardware/gesture Back (popstate)
  useEffect(() => {
    const existing = window.history.state;
    if (isCampusSnapshot(existing)) {
      currentSnapshotRef.current = existing;
      historyStackRef.current = [existing];
      applySnapshotToState(existing, { immediate: true });
    } else {
      const rootSnap: CampusHistorySnapshot = {
        ...currentSnapshotRef.current,
        index: 1,
      };
      currentSnapshotRef.current = rootSnap;
      historyStackRef.current = [rootSnap];
      try {
        // Entry 0 acts as an exit sentinel so pressing Back on Feed never kills the app abruptly
        window.history.replaceState({ __campuslySentinel: true }, '', window.location.pathname);
        window.history.pushState(rootSnap, '', window.location.pathname);
      } catch {
        // Ignore History API restriction
      }
    }

    const onPopState = (event: PopStateEvent) => {
      // 1. If any modal, bottom sheet, reaction tray, or image lightbox is open, close it and stay put
      if (consumeTopBackCloseHandler()) {
        hapticTap('light');
        try {
          window.history.pushState(currentSnapshotRef.current, '');
        } catch {
          // Ignore History API restriction
        }
        return;
      }

      const incoming = event.state;

      // 2. Hit the root sentinel (user pressed Back from the root Feed screen)
      if (!isCampusSnapshot(incoming)) {
        if (currentSnapshotRef.current.route !== 'feed') {
          const feedSnap: CampusHistorySnapshot = {
            ...currentSnapshotRef.current,
            index: 1,
            route: 'feed',
            activeConversationId: null,
          };
          currentSnapshotRef.current = feedSnap;
          historyStackRef.current = [feedSnap];
          try {
            window.history.pushState(feedSnap, '');
          } catch {
            // Ignore History API restriction
          }
          applySnapshotToState(feedSnap, { immediate: true });
          return;
        }

        const now = Date.now();
        if (now < exitConfirmUntilRef.current) {
          // Confirmed second Back press within 2.2s — allow natural app/browser exit
          exitConfirmUntilRef.current = 0;
          window.history.back();
          return;
        }

        exitConfirmUntilRef.current = now + 2200;
        hapticTap('light');
        showToast('Press back again to exit');
        try {
          window.history.pushState(currentSnapshotRef.current, '');
        } catch {
          // Ignore History API restriction
        }
        return;
      }

      // 3. Normal in-app Back/Forward navigation to a previous Campusly screen
      exitConfirmUntilRef.current = 0;
      currentSnapshotRef.current = incoming;
      const existingIdx = historyStackRef.current.findIndex((s) => s.index === incoming.index);
      if (existingIdx !== -1) {
        historyStackRef.current = historyStackRef.current.slice(0, existingIdx + 1);
      } else {
        historyStackRef.current = [...historyStackRef.current, incoming].slice(-50);
      }
      hapticTap('light');
      applySnapshotToState(incoming, { immediate: true });
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [applySnapshotToState, showToast]);

  // Warm up the most common secondary tabs when the main thread is idle
  useEffect(() => {
    const warmUp = () => {
      prefetchRoute('messages');
      prefetchRoute('explore');
    };
    const ric = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void });
    if (typeof ric.requestIdleCallback === 'function') {
      const id = ric.requestIdleCallback(warmUp, { timeout: 2200 });
      return () => ric.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(warmUp, 1500);
    return () => window.clearTimeout(timer);
  }, []);

  const navigateTo = useCallback(
    (nextRoute: AppRoute, options?: { resetScroll?: boolean }) => {
      commitNavigation({ route: nextRoute }, options);
    },
    [commitNavigation],
  );

  const openArena = useCallback(
    (mode: ArenaMode | 'leaderboard' = 'pulse', roomCode?: string) => {
      setArenaInitialMode(mode);
      if (roomCode && mode !== 'leaderboard') {
        setArenaJoinRequest({
          mode,
          room: roomCode.trim().toUpperCase(),
          nonce: Date.now(),
        });
      } else {
        setArenaJoinRequest(null);
      }
      navigateTo('arena', { resetScroll: true });
    },
    [navigateTo],
  );

  const openFlipChallenge = useCallback(
    (seed: FlipChallengeSeed) => {
      setFlipChallengeRequest({ ...seed });
      navigateTo('flip', { resetScroll: true });
    },
    [navigateTo],
  );

  const handleSelectConversation = useCallback(
    (nextId: string | null) => {
      if (nextId === null) {
        const stack = historyStackRef.current;
        const prev = stack.length >= 2 ? stack[stack.length - 2] : null;
        if (prev && prev.route === 'messages' && prev.activeConversationId === null) {
          window.history.back();
          return;
        }
      }
      commitNavigation(
        { route: 'messages', activeConversationId: nextId },
        { resetScroll: true, immediate: true },
      );
    },
    [commitNavigation],
  );

  const handleSelectCommunity = useCallback(
    (nextId: string | null) => {
      if (nextId === null) {
        const stack = historyStackRef.current;
        const prev = stack.length >= 2 ? stack[stack.length - 2] : null;
        if (prev && prev.route === 'communities' && prev.selectedCommunityId === null) {
          window.history.back();
          return;
        }
      }
      commitNavigation(
        { route: 'communities', selectedCommunityId: nextId },
        { resetScroll: true, immediate: true },
      );
    },
    [commitNavigation],
  );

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
        const lostFound = parsed.searchParams.get('lostFound');
        const arenaModeParam = parsed.searchParams.get('arenaMode');
        const arenaRoomParam = parsed.searchParams.get('room');

        if (invite) {
          setPendingInviteToken(invite);
          return;
        }
        if (r === 'flip') {
          const parsedFlip = parseFlipChallengeUrl(rawUrl);
          if (parsedFlip) {
            setFlipChallengeRequest({
              gameId: parsedFlip.gameId,
              roomCode: parsedFlip.roomCode,
              challengerName: parsedFlip.challengerName,
              targetScore: parsedFlip.targetScore,
            });
            commitNavigation({ route: 'flip' }, { resetScroll: true, silentHaptic: true, immediate: true });
            return;
          }
        }
        if (arenaRoomParam && arenaModeParam) {
          setArenaInitialMode(arenaModeParam as ArenaMode);
          setArenaJoinRequest({
            mode: arenaModeParam as ArenaMode,
            room: arenaRoomParam.trim().toUpperCase(),
            nonce: Date.now(),
          });
          commitNavigation({ route: 'arena' }, { resetScroll: true, silentHaptic: true, immediate: true });
          return;
        }
        if (conv) {
          // Seed Messages inbox beneath a deep-linked chat so Back goes Chat -> Inbox -> Feed
          if (currentSnapshotRef.current.route !== 'messages') {
            commitNavigation(
              { route: 'messages', activeConversationId: null },
              { silentHaptic: true, immediate: true },
            );
          }
          commitNavigation(
            { route: 'messages', activeConversationId: conv },
            { resetScroll: true, silentHaptic: true, immediate: true },
          );
        } else if (uid) {
          commitNavigation(
            { route: 'profile', viewedProfileUid: uid },
            { resetScroll: true, silentHaptic: true, immediate: true },
          );
        } else if (comm) {
          commitNavigation(
            { route: 'communities', selectedCommunityId: comm },
            { resetScroll: true, silentHaptic: true, immediate: true },
          );
        } else if (quest) {
          commitNavigation(
            { route: 'quests', selectedQuestId: quest },
            { resetScroll: true, silentHaptic: true, immediate: true },
          );
        } else if (space) {
          commitNavigation(
            { route: 'study', pendingStudySpaceId: space },
            { resetScroll: true, silentHaptic: true, immediate: true },
          );
        } else if (lostFound) {
          setPendingLostFoundId(lostFound);
          commitNavigation({ route: 'lost_found' }, { resetScroll: true, silentHaptic: true, immediate: true });
        } else if (post) {
          setHighlightedPostId(post);
          setHighlightedCommentId(comment || null);
          commitNavigation({ route: 'feed' }, { silentHaptic: true, immediate: true });
        } else if (story) {
          setActiveStoryId(story);
          commitNavigation({ route: 'feed' }, { silentHaptic: true, immediate: true });
        } else if (
          r &&
          [
            'feed',
            'arena',
            'lost_found',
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
            'flip',
          ].includes(r)
        ) {
          commitNavigation({ route: r as AppRoute }, { silentHaptic: true, immediate: true });
        }
      } catch {
        // Ignore malformed URL
      }
    };

    if (initialHrefRef.current) {
      const pendingHref = initialHrefRef.current;
      initialHrefRef.current = '';
      applyDeepLinkFromUrl(pendingHref);
    }

    const onSwMessage = (event: MessageEvent) => {
      const data = event.data as {
        type?: string;
        url?: string;
        targetType?: string;
        targetId?: string;
        notifType?: string;
        actorName?: string;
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
        if (currentSnapshotRef.current.route !== 'messages') {
          commitNavigation(
            { route: 'messages', activeConversationId: null },
            { silentHaptic: true, immediate: true },
          );
        }
        commitNavigation(
          { route: 'messages', activeConversationId: data.targetId },
          { resetScroll: true, silentHaptic: true, immediate: true },
        );
      } else if (data.targetType === 'profile' && data.targetId) {
        commitNavigation(
          { route: 'profile', viewedProfileUid: data.targetId },
          { resetScroll: true, silentHaptic: true, immediate: true },
        );
      } else if (data.targetType === 'community' && data.targetId) {
        commitNavigation(
          { route: 'communities', selectedCommunityId: data.targetId },
          { resetScroll: true, silentHaptic: true, immediate: true },
        );
      } else if (data.targetType === 'quest' && data.targetId) {
        commitNavigation(
          { route: 'quests', selectedQuestId: data.targetId },
          { resetScroll: true, silentHaptic: true, immediate: true },
        );
      } else if (data.targetType === 'study' && data.targetId) {
        commitNavigation(
          { route: 'study', pendingStudySpaceId: data.targetId },
          { resetScroll: true, silentHaptic: true, immediate: true },
        );
      } else if (data.targetType === 'lost_found') {
        setPendingLostFoundId(data.targetId || null);
        commitNavigation({ route: 'lost_found' }, { resetScroll: true, silentHaptic: true, immediate: true });
      } else if (data.targetType === 'arena') {
        const rawTarget = data.targetId || '';
        if (rawTarget.startsWith('flip::')) {
          const [, fGameId, fRoom, fTargetStr] = rawTarget.split('::');
          const parsedTarget = fTargetStr ? Number(fTargetStr) : NaN;
          if (fGameId && fRoom) {
            setFlipChallengeRequest({
              gameId: fGameId,
              roomCode: fRoom.trim().toUpperCase(),
              challengerName: typeof data.actorName === 'string' ? data.actorName : undefined,
              targetScore: Number.isFinite(parsedTarget) && parsedTarget > 0 ? Math.round(parsedTarget) : null,
            });
            commitNavigation({ route: 'flip' }, { resetScroll: true, silentHaptic: true, immediate: true });
            return;
          }
        }
        const [aMode, aRoom] = rawTarget.split('::');
        const targetMode = (aMode || 'pulse') as ArenaMode;
        setArenaInitialMode(targetMode);
        if (aRoom) {
          setArenaJoinRequest({ mode: targetMode, room: aRoom.trim().toUpperCase(), nonce: Date.now() });
        }
        commitNavigation({ route: 'arena' }, { resetScroll: true, silentHaptic: true, immediate: true });
      } else if (data.targetType === 'post' && data.targetId) {
        const [pId, cId] = data.targetId.split('::');
        setHighlightedPostId(pId || null);
        setHighlightedCommentId(cId || null);
        commitNavigation({ route: 'feed' }, { silentHaptic: true, immediate: true });
      } else if (data.targetType === 'story' && data.targetId) {
        setActiveStoryId(data.targetId);
        commitNavigation({ route: 'feed' }, { silentHaptic: true, immediate: true });
      } else {
        commitNavigation({ route: 'notifications' }, { silentHaptic: true, immediate: true });
      }
    };

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', onSwMessage);
      return () => navigator.serviceWorker.removeEventListener('message', onSwMessage);
    }
    return undefined;
  }, [commitNavigation]);

  // Prompt anyone with notifications off immediately upon entering the app
  useEffect(() => {
    if (!profile?.uid) return;
    let cancelled = false;
    const dismissKey = `campusly_notif_prompt_dismissed_${profile.uid}`;
    try {
      if (window.sessionStorage.getItem(dismissKey) === '1') {
        return undefined;
      }
    } catch {
      // Ignore storage restrictions
    }

    const checkEntryNotifications = async () => {
      const perm = getBrowserNotificationPermission();
      const prefs = getNotificationPreferences();
      if (perm === 'unsupported') return;

      if (perm !== 'granted' || !prefs.browserEnabled) {
        if (!cancelled) setNotifPromptOpen(true);
        return;
      }

      const diag = await getPushDiagnostics(profile.uid);
      if (cancelled) return;
      if (diag.supported && diag.vapidConfigured && !diag.serverSync.currentDeviceSynced) {
        setNotifPromptOpen(true);
      }
    };

    void checkEntryNotifications();
    return () => {
      cancelled = true;
    };
  }, [profile?.uid]);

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

      // Seed seen IDs on first snapshot so login never spams old notifications,
      // then check once per day whether Today's Hot Take CTA notification should go out.
      if (seenNotifIdsRef.current === null) {
        seenNotifIdsRef.current = new Set(items.map((n) => n.id));
        if (dailyTakeCheckDoneRef.current !== profile.uid) {
          dailyTakeCheckDoneRef.current = profile.uid;
          if (dailyTakeTimerRef.current) window.clearTimeout(dailyTakeTimerRef.current);
          dailyTakeTimerRef.current = window.setTimeout(() => {
            dailyTakeTimerRef.current = null;
            void dispatchDailyHotTakeNotification({
              profile,
              existingNotifications: items,
            }).then((ctaAlert) => {
              if (!ctaAlert) return;
              const currentPrefs = getNotificationPreferences();
              if (currentPrefs.inAppBanners) {
                setLiveAlert(ctaAlert);
                if (liveAlertTimerRef.current) window.clearTimeout(liveAlertTimerRef.current);
                liveAlertTimerRef.current = window.setTimeout(() => setLiveAlert(null), 8500);
              }
              emitPipEvent({
                type: 'daily_hot_take',
                message: "Today's Hot Take is live — Vote now!",
              });
            });
          }, 1600);
        }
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
        const isIncomingCallAlert =
          latest.type === 'call' && latest.title.toLowerCase().startsWith('incoming ');
        const prefs = getNotificationPreferences();
        if (!isIncomingCallAlert && shouldNotifyForItem(latest, prefs)) {
          if (prefs.inAppBanners) {
            setLiveAlert(latest);
            if (liveAlertTimerRef.current) window.clearTimeout(liveAlertTimerRef.current);
            liveAlertTimerRef.current = window.setTimeout(
              () => setLiveAlert(null),
              latest.type === 'arena' ? 8000 : 5000,
            );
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
          } else if (latest.type === 'arena') {
            emitPipEvent({
              type: 'daily_hot_take',
              message: latest.title || "Today's Hot Take is live!",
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
      if (dailyTakeTimerRef.current) window.clearTimeout(dailyTakeTimerRef.current);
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
    commitNavigation({ route: 'profile', viewedProfileUid: uid }, { resetScroll: true });
  };

  const openCommunity = (communityId: string) => {
    commitNavigation(
      { route: 'communities', selectedCommunityId: communityId },
      { resetScroll: true },
    );
  };

  const openChat = (convId: string) => {
    commitNavigation(
      { route: 'messages', activeConversationId: convId },
      { resetScroll: true, immediate: true },
    );
  };

  const handleGlobalSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    navigateTo('explore', { resetScroll: true });
  };

  const handleNotificationTarget = (item: NotificationItem) => {
    if (item.targetType === 'conversation') {
      openChat(item.targetId);
    } else if (item.targetType === 'profile') {
      openProfile(item.targetId);
    } else if (item.targetType === 'community') {
      openCommunity(item.targetId);
    } else if (item.targetType === 'quest') {
      commitNavigation({ route: 'quests', selectedQuestId: item.targetId || null }, { resetScroll: true });
    } else if (item.targetType === 'study') {
      commitNavigation(
        { route: 'study', pendingStudySpaceId: item.targetId || null },
        { resetScroll: true },
      );
    } else if (item.targetType === 'lost_found') {
      setPendingLostFoundId(item.targetId || null);
      navigateTo('lost_found', { resetScroll: true });
    } else if (item.targetType === 'arena') {
      const rawTarget = item.targetId || '';
      if (rawTarget.startsWith('flip::')) {
        const [, fGameId, fRoom, fTargetStr] = rawTarget.split('::');
        const parsedTarget = fTargetStr ? Number(fTargetStr) : NaN;
        if (fGameId && fRoom) {
          openFlipChallenge({
            gameId: fGameId,
            roomCode: fRoom.trim().toUpperCase(),
            challengerName: item.actorName || undefined,
            targetScore: Number.isFinite(parsedTarget) && parsedTarget > 0 ? Math.round(parsedTarget) : null,
          });
          return;
        }
      }
      const [aMode, aRoom] = rawTarget.split('::');
      openArena((aMode || 'pulse') as ArenaMode, aRoom || undefined);
    } else if (item.targetType === 'story') {
      setActiveStoryId(item.targetId);
      navigateTo('feed');
    } else if (item.targetType === 'post' && item.targetId) {
      const [postId, commentId] = item.targetId.split('::');
      setHighlightedPostId(postId || null);
      setHighlightedCommentId(commentId || null);
      navigateTo('feed');
    } else {
      navigateTo('feed');
    }
  };

  type NavItemDef = {
    id: AppRoute;
    label: string;
    Icon: React.ComponentType<{ className?: string }>;
    badge?: number;
    accentTone?: 'indigo' | 'coral' | 'violet' | 'emerald';
  };

  const navGroups: Array<{ label: string; items: NavItemDef[] }> = [
    {
      label: 'Discover',
      items: [
        { id: 'feed', label: 'Feed', Icon: Home, accentTone: 'indigo' },
        { id: 'flip', label: 'Flip', Icon: Layers, accentTone: 'coral' },
        { id: 'arena', label: 'Campus Arena', Icon: Gamepad2, accentTone: 'coral' },
        { id: 'explore', label: 'Explore', Icon: Compass, accentTone: 'violet' },
        { id: 'messages', label: 'Messages', Icon: MessageSquare, badge: unreadMessagesCount, accentTone: 'indigo' },
        { id: 'notifications', label: 'Alerts', Icon: Bell, badge: unreadNotificationsCount, accentTone: 'coral' },
      ],
    },
    {
      label: 'Campus Life',
      items: [
        { id: 'lost_found', label: 'Lost & Found', Icon: PackageSearch, accentTone: 'indigo' },
        { id: 'communities', label: 'Communities', Icon: Users, accentTone: 'violet' },
        { id: 'study', label: 'Study Rooms', Icon: BookOpen, accentTone: 'indigo' },
        { id: 'quests', label: 'Quests', Icon: Flame, accentTone: 'coral' },
        { id: 'events', label: 'Events', Icon: Calendar, accentTone: 'emerald' },
        { id: 'opportunities', label: 'Opportunities', Icon: Briefcase, accentTone: 'emerald' },
      ],
    },
    {
      label: 'You',
      items: [
        { id: 'profile', label: 'Profile', Icon: User, accentTone: 'indigo' },
        { id: 'settings', label: 'Settings', Icon: Settings, accentTone: 'indigo' },
      ],
    },
  ];

  const isMessagesRoute = route === 'messages';
  const isMobileChatOpen = isMessagesRoute && Boolean(activeConversationId);
  const activeMobileTab: 'feed' | 'flip' | 'arena' | 'messages' | 'more' = mobileMoreOpen
    ? 'more'
    : route === 'feed' || route === 'flip' || route === 'arena' || route === 'messages'
      ? route
      : 'more';

  const isInsideHorizontalScroller = (startEl: HTMLElement | null): boolean => {
    let el = startEl;
    let depth = 0;
    while (el && depth < 8) {
      if (el.dataset?.noFlipSwipe !== undefined) return true;
      const tag = el.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (el.scrollWidth > el.clientWidth + 6) {
        const ox = window.getComputedStyle(el).overflowX;
        if (ox === 'auto' || ox === 'scroll') return true;
      }
      el = el.parentElement;
      depth += 1;
    }
    return false;
  };

  const handleShellTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (
      typeof window === 'undefined' ||
      window.innerWidth >= 1024 ||
      route !== 'feed' ||
      mobileMoreOpen ||
      quickComposeOpen ||
      commandOpen ||
      e.touches.length !== 1
    ) {
      feedSwipeRef.current.tracking = false;
      return;
    }
    const target = e.target as HTMLElement | null;
    if (target?.closest('[role="dialog"]') || isInsideHorizontalScroller(target)) {
      feedSwipeRef.current.tracking = false;
      return;
    }
    const t = e.touches[0];
    feedSwipeRef.current = {
      tracking: true,
      locked: false,
      cancelled: false,
      startX: t.clientX,
      startY: t.clientY,
      startTime: performance.now(),
    };
  };

  const handleShellTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const s = feedSwipeRef.current;
    if (!s.tracking || s.cancelled || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - s.startX;
    const dy = t.clientY - s.startY;
    if (!s.locked) {
      if (Math.abs(dy) > 12 && Math.abs(dy) >= Math.abs(dx)) {
        s.cancelled = true;
        return;
      }
      if (dx > 10) {
        s.cancelled = true;
        return;
      }
      if (dx < -16 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        s.locked = true;
        prefetchRoute('flip');
      } else {
        return;
      }
    }
    setFeedSwipeOffset(Math.min(0, Math.max(-window.innerWidth, dx)));
  };

  const handleShellTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const s = feedSwipeRef.current;
    if (!s.tracking) return;
    const wasLocked = s.locked;
    const endX = e.changedTouches[0]?.clientX ?? s.startX;
    const dx = endX - s.startX;
    const dt = Math.max(1, performance.now() - s.startTime);
    const velocity = Math.abs(dx) / dt;
    s.tracking = false;
    s.locked = false;
    s.cancelled = false;
    setFeedSwipeOffset(0);
    if (!wasLocked) return;
    const threshold = Math.min(100, window.innerWidth * 0.24);
    if (dx < -threshold || (dx < -48 && velocity > 0.42)) {
      hapticTap('light');
      navigateTo('flip');
    }
  };

  const handleShellTouchCancel = () => {
    feedSwipeRef.current = {
      tracking: false,
      locked: false,
      cancelled: false,
      startX: 0,
      startY: 0,
      startTime: 0,
    };
    setFeedSwipeOffset(0);
  };

  return (
    <AudioCallProvider>
    <div
      onTouchStart={handleShellTouchStart}
      onTouchMove={handleShellTouchMove}
      onTouchEnd={handleShellTouchEnd}
      onTouchCancel={handleShellTouchCancel}
      className={`${
        isMessagesRoute
          ? 'h-[100dvh] overflow-hidden lg:h-auto lg:min-h-[100dvh] lg:overflow-visible'
          : 'min-h-[100dvh]'
      } campus-canvas-bg text-[#0F172A] dark:text-[#F4F6FB]`}
    >
      {/* Festive Christmas garland & gentle falling snow (paused during Flip games for clarity) */}
      <ChristmasFairyLights className={route === 'flip' ? 'hidden' : ''} />
      {route !== 'flip' && <ChristmasSnowfall />}

      {/* Compact Native-Feel Liquid Glass Mobile Top Bar (hidden on Messages so Chats has one clean full-bleed header) */}
      <header
        className={`${
          isMessagesRoute ? 'hidden' : 'lg:hidden'
        } sticky top-0 z-30 pt-safe nav-no-callout campus-liquid-bar border-b`}
      >
        <div className="relative z-10 h-[52px] pl-[max(0.75rem,env(safe-area-inset-left,0px))] pr-[max(0.75rem,env(safe-area-inset-right,0px))] sm:px-4 flex items-center justify-between gap-2 sm:gap-4">
          <button
            type="button"
            onClick={() => navigateTo('feed')}
            className="min-h-[44px] inline-flex items-center whitespace-nowrap shrink-0 active:scale-[0.98] transition-transform cursor-pointer"
          >
            <BrandMark size="sm" />
          </button>

          <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                hapticTap('medium');
                setMobileMoreOpen(false);
                setQuickComposeOpen(true);
              }}
              aria-label="Create new post"
              className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center active:scale-95 transition-transform cursor-pointer"
            >
              <span className="w-8 h-8 rounded-xl campus-btn-primary text-white flex items-center justify-center shadow-sm">
                <Plus className="w-4 h-4 stroke-[2.5]" />
              </span>
            </button>
            <button
              type="button"
              onMouseEnter={() => void loadCommandPalette().catch(() => {})}
              onTouchStart={() => void loadCommandPalette().catch(() => {})}
              onClick={() => {
                hapticTap('light');
                setCommandOpen(true);
              }}
              aria-label="Quick search and jump"
              className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-indigo-500/10 hover:text-indigo-600 dark:hover:text-indigo-300 active:scale-95 transition-all cursor-pointer"
            >
              <Search className="w-[19px] h-[19px]" />
            </button>
            <button
              type="button"
              onTouchStart={() => prefetchRoute('notifications')}
              onClick={() => navigateTo('notifications')}
              aria-label="Notifications"
              className="relative min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-indigo-500/10 hover:text-indigo-600 dark:hover:text-indigo-300 active:scale-95 transition-all cursor-pointer"
            >
              <Bell className="w-[19px] h-[19px]" />
              {unreadNotificationsCount > 0 && (
                <span className="absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-[#FF5C35] text-white text-[10px] font-bold flex items-center justify-center tabular-nums shadow-sm shadow-[#FF5C35]/40">
                  {unreadNotificationsCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onTouchStart={() => prefetchRoute('profile')}
              onClick={() => openProfile(profile.uid)}
              aria-label="Open profile"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center active:scale-95 transition-transform cursor-pointer"
            >
              <Avatar src={profile.avatarUrl} name={profile.displayName} size="xs" className="ring-2 ring-indigo-500/20" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Responsive Container */}
      <div
        className={`max-w-[1560px] mx-auto lg:grid lg:grid-cols-12 lg:gap-5 xl:gap-7 2xl:gap-8 ${
          isMessagesRoute ? 'h-full lg:h-auto px-0 lg:px-6' : 'px-3 sm:px-6'
        }`}
      >
        {/* Desktop Floating Liquid Glass App Rail */}
        <aside className="hidden lg:flex lg:col-span-3 xl:col-span-2 flex-col py-4 sticky top-0 h-[100dvh] min-w-0">
          <div className="campus-liquid-dock rounded-[28px] p-3.5 flex flex-col justify-between gap-3 h-full overflow-y-auto no-scrollbar relative">
            <div className="space-y-4">
              {/* Brand & Theme Switch */}
              <div className="px-1.5 pt-0.5 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => navigateTo('feed')}
                  className="inline-flex items-center whitespace-nowrap active:scale-[0.98] transition-transform cursor-pointer"
                >
                  <BrandMark size="md" />
                </button>
                <div className="flex items-center gap-1.5 shrink-0">
                  <ChristmasToggleButton variant="icon" />
                  <button
                    type="button"
                    onClick={(e) => handleToggleTheme(e)}
                    aria-label="Toggle light or dark theme"
                    className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-500 hover:text-[#0F172A] dark:hover:text-white bg-white/55 dark:bg-white/[0.08] border border-white/60 dark:border-white/[0.12] hover:scale-105 active:scale-95 transition-all cursor-pointer shadow-xs"
                  >
                    {resolvedTheme === 'dark' ? (
                      <Sun className="w-4 h-4 text-amber-400" />
                    ) : (
                      <Moon className="w-4 h-4 text-indigo-600" />
                    )}
                  </button>
                </div>
              </div>

              {/* Primary Compose CTA */}
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={() => setQuickComposeOpen(true)}
                className="w-full min-h-[42px] px-4 py-2 rounded-2xl campus-btn-primary text-[13px] font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                <PenSquare className="w-4 h-4" />
                <span>Create post</span>
              </motion.button>

              {/* Grouped Liquid Glass Navigation */}
              <nav className="space-y-3.5" aria-label="Primary navigation">
                {navGroups.map((group) => (
                  <div key={group.label} className="space-y-0.5">
                    <p className="px-2.5 pb-1 text-[11px] font-semibold text-slate-400 dark:text-slate-500 select-none">
                      {group.label}
                    </p>
                    {group.items.map(({ id, label, Icon, badge, accentTone }) => {
                      const active =
                        route === id && (id !== 'profile' || viewedProfileUid === profile.uid);
                      const activeIconBg =
                        accentTone === 'coral'
                          ? 'campus-brand-gradient text-white shadow-sm shadow-[#FF5C35]/35'
                          : accentTone === 'violet'
                            ? 'bg-violet-600 text-white shadow-sm shadow-violet-500/35'
                            : accentTone === 'emerald'
                              ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-500/35'
                              : 'bg-indigo-600 text-white shadow-sm shadow-indigo-500/35';
                      return (
                        <motion.button
                          key={id}
                          type="button"
                          whileTap={{ scale: 0.97 }}
                          onMouseEnter={() => prefetchRoute(id)}
                          onFocus={() => prefetchRoute(id)}
                          onClick={() => {
                            if (id === 'profile') {
                              openProfile(profile.uid);
                            } else if (id === 'communities') {
                              commitNavigation({ route: 'communities', selectedCommunityId: null });
                            } else if (id === 'messages') {
                              commitNavigation({ route: 'messages', activeConversationId: null });
                            } else if (id === 'arena') {
                              openArena('pulse');
                            } else {
                              navigateTo(id);
                            }
                          }}
                          className={`group relative w-full min-h-[40px] px-2 py-1.5 rounded-2xl text-[13px] flex items-center justify-between gap-2 transition-colors duration-150 whitespace-nowrap cursor-pointer ${
                            active
                              ? 'text-[#0F172A] dark:text-white font-semibold'
                              : 'text-slate-600 dark:text-slate-300 font-medium hover:bg-white/45 dark:hover:bg-white/[0.06] hover:text-[#0F172A] dark:hover:text-white'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="desktop-liquid-pill"
                              transition={{ type: 'spring', stiffness: 420, damping: 32, mass: 0.85 }}
                              className="absolute inset-0 rounded-2xl campus-liquid-pill pointer-events-none"
                            />
                          )}
                          <span className="relative z-10 flex items-center gap-2.5 min-w-0">
                            <span
                              className={`w-7 h-7 rounded-[10px] flex items-center justify-center shrink-0 transition-all duration-150 ${
                                active
                                  ? activeIconBg
                                  : id === 'arena'
                                    ? 'bg-[#FF5C35]/14 text-[#FF5C35] dark:bg-[#FF5C35]/20 dark:text-[#FF7D5D]'
                                    : 'bg-slate-900/[0.045] dark:bg-white/[0.06] text-slate-500 dark:text-slate-400 group-hover:text-[#0F172A] dark:group-hover:text-white'
                              }`}
                            >
                              <Icon className="w-[15px] h-[15px]" />
                            </span>
                            <span className="truncate">{label}</span>
                          </span>
                          {badge !== undefined && badge > 0 ? (
                            <span
                              className={`relative z-10 min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold flex items-center justify-center tabular-nums ${
                                active
                                  ? 'bg-indigo-600 text-white'
                                  : 'bg-[#FF5C35] text-white shadow-xs shadow-[#FF5C35]/30'
                              }`}
                            >
                              {badge}
                            </span>
                          ) : (
                            id === 'arena' && (
                              <span
                                className={`relative z-10 inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded-lg ${
                                  active
                                    ? 'text-[#FF5C35] dark:text-[#FF8566]'
                                    : 'text-[#FF5C35]/85 dark:text-[#FF7D5D]/90'
                                }`}
                              >
                                <Sparkles className="w-2.5 h-2.5" />
                                <span>Live</span>
                              </span>
                            )
                          )}
                        </motion.button>
                      );
                    })}
                  </div>
                ))}
              </nav>
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-900/[0.06] dark:border-white/[0.08]">
              <PWAInstallButton variant="rail" />
              <button
                type="button"
                onClick={() => openProfile(profile.uid)}
                className="w-full p-2 rounded-2xl bg-white/50 dark:bg-white/[0.05] border border-white/60 dark:border-white/[0.08] hover:border-indigo-500/35 flex items-center gap-2.5 text-left transition-colors cursor-pointer"
              >
                <Avatar src={profile.avatarUrl} name={profile.displayName} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[#0F172A] dark:text-white truncate">
                    {profile.displayName}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    @{profile.username}
                  </p>
                </div>
              </button>
            </div>
          </div>
        </aside>

        {/* Center Main Content */}
        <main
          className={`min-w-0 ${
            isMessagesRoute
              ? 'h-full lg:h-auto lg:col-span-9 xl:col-span-10 py-0 lg:py-4'
              : 'lg:col-span-9 xl:col-span-7 py-3.5 sm:py-6 pb-[calc(env(safe-area-inset-bottom,0px)+6.75rem)] lg:pb-10'
          }`}
        >
          <div key={route === 'flip' ? 'feed' : route} className={isMessagesRoute ? 'h-full' : 'campus-view-enter'}>
            <Suspense fallback={<RouteSkeleton />}>
              {(route === 'feed' || route === 'flip') && (
                <FeedView
                  onOpenProfile={openProfile}
                  onOpenCommunity={openCommunity}
                  onOpenConversation={openChat}
                  onOpenArena={openArena}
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
              {route === 'arena' && (
                <ArenaView
                  initialMode={arenaInitialMode}
                  joinRequest={arenaJoinRequest}
                  onClearJoinRequest={() => setArenaJoinRequest(null)}
                  onOpenProfile={openProfile}
                />
              )}
              {route === 'lost_found' && (
                <LostFoundView
                  initialListingId={pendingLostFoundId}
                  onClearInitialListing={() => setPendingLostFoundId(null)}
                  onOpenProfile={openProfile}
                  onOpenChat={openChat}
                />
              )}
              {route === 'quests' && (
                <QuestsView
                  initialQuestId={selectedQuestId}
                  onClearInitialQuest={() => setSelectedQuestId(null)}
                  onOpenProfile={openProfile}
                  onOpenFeed={() => navigateTo('feed')}
                />
              )}
              {route === 'explore' && (
                <ExploreView
                  initialQuery={globalSearchQuery}
                  onOpenProfile={openProfile}
                  onOpenCommunity={openCommunity}
                  onNavigateTab={(t) => navigateTo(t)}
                />
              )}
              {route === 'messages' && (
                <MessagesView
                  conversations={conversations}
                  activeConversationId={activeConversationId}
                  onSelectConversation={handleSelectConversation}
                  onOpenProfile={openProfile}
                  onJoinArenaRoom={(mode, room) => openArena(mode as ArenaMode, room)}
                  onJoinFlipChallenge={(seed) => openFlipChallenge(seed)}
                />
              )}
              {route === 'communities' && (
                <CommunitiesView
                  selectedCommunityId={selectedCommunityId}
                  onSelectCommunity={handleSelectCommunity}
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
              {route === 'settings' && <SettingsView onOpenProfile={openProfile} />}
            </Suspense>
          </div>
        </main>

        {/* Desktop Right Context Rail */}
        {route !== 'messages' && (
          <aside className="hidden xl:block xl:col-span-3 py-4 space-y-4 sticky top-0 h-[100dvh] min-w-0 overflow-y-auto no-scrollbar">
            {/* Search & Quick Jump */}
            <form onSubmit={handleGlobalSearchSubmit} className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={globalSearchQuery}
                onChange={(e) => setGlobalSearchQuery(e.target.value)}
                placeholder="Search people, rooms, clubs..."
                className="w-full min-h-[44px] pl-10 pr-14 py-2 text-xs rounded-2xl campus-glass text-[#0F172A] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/35 focus:border-indigo-500 transition-all"
              />
              <button
                type="button"
                onClick={() => setCommandOpen(true)}
                aria-label="Open Quick Jump"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 px-2 py-0.5 rounded-lg bg-slate-900/[0.06] dark:bg-white/[0.08] text-[10px] font-mono text-slate-500 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-300 transition-colors cursor-pointer"
              >
                ⌘K
              </button>
            </form>

            {/* Colorful 2x2 Campus Spaces Launcher */}
            <div className="campus-glass rounded-[24px] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-[15px] font-bold text-[#0F172A] dark:text-white">
                  Jump into Campus
                </h2>
              </div>
              <button
                type="button"
                onMouseEnter={() => prefetchRoute('arena')}
                onClick={() => navigateTo('arena')}
                className="w-full group p-3 rounded-2xl bg-gradient-to-r from-[#FFF3EE] to-[#EEF2FF] dark:from-[#2A1713] dark:to-[#171C33] border border-[#FF5C35]/20 hover:border-indigo-500/45 text-left flex items-center justify-between gap-3 transition-all hover:-translate-y-0.5 cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-8 h-8 rounded-xl campus-brand-gradient text-white flex items-center justify-center shrink-0 shadow-sm">
                    <Gamepad2 className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#0F172A] dark:text-white truncate">
                      Campus Arena
                    </p>
                    <p className="text-[10.5px] text-slate-500 dark:text-slate-400 leading-tight truncate">
                      Daily Challenge &amp; Rankings
                    </p>
                  </div>
                </div>
                <ArrowUpRight className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
              </button>
              <button
                type="button"
                onMouseEnter={() => prefetchRoute('lost_found')}
                onClick={() => navigateTo('lost_found')}
                className="w-full group p-3 rounded-2xl bg-[#EEF2FF] dark:bg-[#171C33] border border-indigo-500/20 hover:border-indigo-500/45 text-left flex items-center justify-between gap-3 transition-all hover:-translate-y-0.5 cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                    <PackageSearch className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#0F172A] dark:text-white truncate">
                      Lost &amp; Found
                    </p>
                    <p className="text-[10.5px] text-slate-500 dark:text-slate-400 leading-tight truncate">
                      Report or reunite items
                    </p>
                  </div>
                </div>
                <ArrowUpRight className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
              </button>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onMouseEnter={() => prefetchRoute('quests')}
                  onClick={() => navigateTo('quests')}
                  className="group p-3 rounded-2xl bg-[#FFF3EE] dark:bg-[#2A1713] border border-[#FF5C35]/15 hover:border-[#FF5C35]/40 text-left space-y-2 transition-all hover:-translate-y-0.5 cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <span className="w-8 h-8 rounded-xl bg-[#FF5C35] text-white flex items-center justify-center shadow-sm shadow-[#FF5C35]/35">
                      <Flame className="w-4 h-4" />
                    </span>
                    <ArrowUpRight className="w-3.5 h-3.5 text-[#FF5C35]/70 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-[#0F172A] dark:text-white">Quests</p>
                    <p className="text-[10.5px] text-slate-500 dark:text-slate-400 leading-tight mt-0.5">
                      XP & mysteries
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onMouseEnter={() => prefetchRoute('study')}
                  onClick={() => navigateTo('study')}
                  className="group p-3 rounded-2xl bg-[#EEF2FF] dark:bg-[#171C33] border border-indigo-500/15 hover:border-indigo-500/40 text-left space-y-2 transition-all hover:-translate-y-0.5 cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <span className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm shadow-indigo-500/35">
                      <BookOpen className="w-4 h-4" />
                    </span>
                    <ArrowUpRight className="w-3.5 h-3.5 text-indigo-500/70 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-[#0F172A] dark:text-white">Study</p>
                    <p className="text-[10.5px] text-slate-500 dark:text-slate-400 leading-tight mt-0.5">
                      Rooms & Q&A
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onMouseEnter={() => prefetchRoute('communities')}
                  onClick={() => navigateTo('communities')}
                  className="group p-3 rounded-2xl bg-[#F5F0FF] dark:bg-[#201833] border border-violet-500/15 hover:border-violet-500/40 text-left space-y-2 transition-all hover:-translate-y-0.5 cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <span className="w-8 h-8 rounded-xl bg-violet-600 text-white flex items-center justify-center shadow-sm shadow-violet-500/35">
                      <Users className="w-4 h-4" />
                    </span>
                    <ArrowUpRight className="w-3.5 h-3.5 text-violet-500/70 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-[#0F172A] dark:text-white">Clubs</p>
                    <p className="text-[10.5px] text-slate-500 dark:text-slate-400 leading-tight mt-0.5">
                      Student groups
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onMouseEnter={() => prefetchRoute('opportunities')}
                  onClick={() => navigateTo('opportunities')}
                  className="group p-3 rounded-2xl bg-[#ECFDF5] dark:bg-[#102721] border border-emerald-500/15 hover:border-emerald-500/40 text-left space-y-2 transition-all hover:-translate-y-0.5 cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <span className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-sm shadow-emerald-500/35">
                      <Briefcase className="w-4 h-4" />
                    </span>
                    <ArrowUpRight className="w-3.5 h-3.5 text-emerald-600/70 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-[#0F172A] dark:text-white">Careers</p>
                    <p className="text-[10.5px] text-slate-500 dark:text-slate-400 leading-tight mt-0.5">
                      Internships
                    </p>
                  </div>
                </button>
              </div>
            </div>

            {/* Upcoming Campus Events Widget */}
            <div className="campus-glass rounded-[24px] p-4 space-y-3.5">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-[15px] font-bold text-[#0F172A] dark:text-white">
                  Upcoming Events
                </h2>
                <button
                  type="button"
                  onClick={() => navigateTo('events')}
                  className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  See all
                </button>
              </div>
              {upcomingEvents.length === 0 ? (
                <button
                  type="button"
                  onClick={() => navigateTo('events')}
                  className="w-full p-3.5 rounded-2xl border border-dashed border-slate-900/12 dark:border-white/12 text-left hover:border-indigo-500/40 transition-colors cursor-pointer"
                >
                  <p className="text-xs font-semibold text-[#0F172A] dark:text-white">
                    Host a campus meetup
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                    Schedule a study jam, hackathon, or club night with live RSVPs.
                  </p>
                </button>
              ) : (
                <div className="space-y-2.5">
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
                        onClick={() => navigateTo('events')}
                        className="w-full p-2 -mx-2 rounded-2xl hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.05] text-left flex items-center gap-3 group transition-colors cursor-pointer"
                      >
                        <div className="w-11 h-11 rounded-xl overflow-hidden border border-slate-900/[0.08] dark:border-white/[0.09] bg-white dark:bg-[#171F30] flex flex-col shrink-0 shadow-xs">
                          <span className="text-[9px] font-bold uppercase tracking-wider bg-indigo-600 text-white text-center py-0.5 leading-none">
                            {month}
                          </span>
                          <span className="flex-1 flex items-center justify-center font-display text-sm font-bold text-[#0F172A] dark:text-white tabular-nums">
                            {day}
                          </span>
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-[#0F172A] dark:text-slate-100 truncate group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                            {evt.title}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums mt-0.5">
                            {evt.location} · {evt.rsvpCount} going
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Mobile Floating Liquid Glass Dock (opaque-frosted with direct backdrop blur so content never bleeds through) */}
      <nav
        aria-label="Mobile navigation"
        className={`lg:hidden fixed bottom-[max(0.5rem,env(safe-area-inset-bottom,0px))] left-[max(0.625rem,env(safe-area-inset-left,0px))] right-[max(0.625rem,env(safe-area-inset-right,0px))] sm:left-5 sm:right-5 max-w-[440px] mx-auto z-30 rounded-[28px] p-1.5 nav-no-callout campus-liquid-dock ${
          isMobileChatOpen ? 'hidden' : ''
        }`}
      >
        <div className="relative z-10 grid grid-cols-5 min-h-[54px] items-center">
          <motion.button
            type="button"
            whileTap={{ scale: 0.91 }}
            onClick={() => navigateTo('feed')}
            className={`relative min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-[20px] text-[10px] transition-colors cursor-pointer ${
              activeMobileTab === 'feed'
                ? 'text-indigo-700 dark:text-white font-bold'
                : 'text-slate-600 dark:text-slate-300 font-medium'
            }`}
          >
            {activeMobileTab === 'feed' && (
              <motion.span
                layoutId="mobile-liquid-lens"
                transition={{ type: 'spring', stiffness: 460, damping: 32, mass: 0.8 }}
                className="absolute inset-0.5 rounded-[20px] campus-liquid-pill pointer-events-none"
              />
            )}
            <Home className="relative z-10 w-[20px] h-[20px]" />
            <span className="relative z-10">Feed</span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.91 }}
            onTouchStart={() => prefetchRoute('flip')}
            onClick={() => navigateTo('flip')}
            className={`relative min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-[20px] text-[10px] transition-colors cursor-pointer ${
              activeMobileTab === 'flip'
                ? 'text-indigo-700 dark:text-white font-bold'
                : 'text-slate-600 dark:text-slate-300 font-medium'
            }`}
          >
            {activeMobileTab === 'flip' && (
              <motion.span
                layoutId="mobile-liquid-lens"
                transition={{ type: 'spring', stiffness: 460, damping: 32, mass: 0.8 }}
                className="absolute inset-0.5 rounded-[20px] campus-liquid-pill pointer-events-none"
              />
            )}
            <Layers className="relative z-10 w-[20px] h-[20px]" />
            <span className="relative z-10">Flip</span>
          </motion.button>

          {/* Center Elevated Refractive Liquid Glass Arena & Pulse Orb */}
          <div className="relative flex items-center justify-center">
            <motion.button
              type="button"
              whileTap={{ scale: 0.88 }}
              whileHover={{ scale: 1.04 }}
              onTouchStart={() => prefetchRoute('arena')}
              onClick={() => openArena('pulse')}
              aria-label="Open Campus Arena and Pulse"
              className={`relative min-h-[50px] min-w-[54px] -mt-3.5 px-2.5 py-1.5 rounded-[22px] campus-liquid-orb text-white flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer ${
                activeMobileTab === 'arena'
                  ? 'ring-2 ring-white/90 dark:ring-white/70 scale-[1.06]'
                  : ''
              }`}
            >
              <Gamepad2 className="w-[20px] h-[20px] drop-shadow-xs" />
              <span className="text-[9.5px] font-extrabold tracking-tight leading-none">
                Arena
              </span>
            </motion.button>
          </div>

          <motion.button
            type="button"
            whileTap={{ scale: 0.91 }}
            onTouchStart={() => prefetchRoute('messages')}
            onClick={() => commitNavigation({ route: 'messages', activeConversationId: null })}
            className={`relative min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-[20px] text-[10px] transition-colors cursor-pointer ${
              activeMobileTab === 'messages'
                ? 'text-indigo-700 dark:text-white font-bold'
                : 'text-slate-600 dark:text-slate-300 font-medium'
            }`}
          >
            {activeMobileTab === 'messages' && (
              <motion.span
                layoutId="mobile-liquid-lens"
                transition={{ type: 'spring', stiffness: 460, damping: 32, mass: 0.8 }}
                className="absolute inset-0.5 rounded-[20px] campus-liquid-pill pointer-events-none"
              />
            )}
            <MessageSquare className="relative z-10 w-[20px] h-[20px]" />
            <span className="relative z-10">Chat</span>
            {unreadMessagesCount > 0 && (
              <span className="z-20 absolute top-1 right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-[#FF5C35] text-white text-[9px] font-bold flex items-center justify-center tabular-nums shadow-xs">
                {unreadMessagesCount}
              </span>
            )}
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.91 }}
            onClick={() => {
              hapticTap('light');
              setMobileMoreOpen((o) => !o);
            }}
            className={`relative min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-[20px] text-[10px] transition-colors cursor-pointer ${
              activeMobileTab === 'more'
                ? 'text-indigo-700 dark:text-white font-bold'
                : 'text-slate-600 dark:text-slate-300 font-medium'
            }`}
          >
            {activeMobileTab === 'more' && (
              <motion.span
                layoutId="mobile-liquid-lens"
                transition={{ type: 'spring', stiffness: 460, damping: 32, mass: 0.8 }}
                className="absolute inset-0.5 rounded-[20px] campus-liquid-pill pointer-events-none"
              />
            )}
            <Menu className="relative z-10 w-[20px] h-[20px]" />
            <span className="relative z-10">More</span>
          </motion.button>
        </div>
      </nav>

      {/* Mobile App-Launcher Liquid Glass Bottom Sheet */}
      {mobileMoreOpen && (
        <div
          onClick={() => setMobileMoreOpen(false)}
          className="lg:hidden fixed inset-0 z-40 bg-black/45 backdrop-blur-xs flex items-end"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-h-[88dvh] flex flex-col overflow-hidden rounded-t-[30px] shadow-2xl animate-sheet-up nav-no-callout bg-white/95 dark:bg-[#0E1422]/95 backdrop-blur-2xl border-t border-slate-900/10 dark:border-white/12"
          >
            <div className="relative z-10 px-4 sm:px-5 pt-3 pb-2.5 shrink-0 space-y-2.5 border-b border-slate-900/[0.06] dark:border-white/[0.08]">
              <div className="w-10 h-1.5 bg-slate-300/80 dark:bg-slate-600/80 rounded-full mx-auto" />
              <div className="flex items-center justify-between">
                <BrandMark size="sm" />
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMoreOpen(false);
                      setQuickComposeOpen(true);
                    }}
                    className="min-h-[42px] sm:min-h-[38px] px-3 rounded-xl campus-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <PenSquare className="w-3.5 h-3.5" />
                    <span>New Post</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileMoreOpen(false)}
                    aria-label="Close menu"
                    className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center hover:bg-slate-900/[0.06] dark:hover:bg-white/[0.08] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            <div className="relative z-10 flex-1 overflow-y-auto overscroll-contain-sheet px-4 sm:px-5 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)] space-y-3.5">
              <div className="grid grid-cols-2 gap-2 sm:gap-2.5">
                <button
                  type="button"
                  onTouchStart={() => prefetchRoute('arena')}
                  onClick={() => openArena('pulse')}
                  className="col-span-2 min-h-[58px] px-3.5 py-2.5 rounded-2xl border border-[#FF5C35]/25 bg-gradient-to-r from-[#FFF3EE]/90 to-[#EEF2FF]/90 dark:from-[#2A1713]/90 dark:to-[#171C33]/90 text-xs font-bold flex items-center justify-between gap-3 active:scale-[0.98] transition-transform cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-9 h-9 rounded-xl campus-liquid-orb text-white flex items-center justify-center shrink-0">
                      <Sparkles className="w-4 h-4" />
                    </span>
                    <div className="text-left min-w-0">
                      <p className="text-[#0F172A] dark:text-white truncate">Campus Pulse &amp; Arena</p>
                      <p className="text-[10.5px] font-medium text-slate-600 dark:text-slate-300 truncate">
                        Swipe stream, Bolt Grid, Word Clash, Draw &amp; Guess
                      </p>
                    </div>
                  </div>
                  <ArrowUpRight className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                </button>
                {(
                  [
                    { id: 'explore', label: 'Explore', Icon: Compass, bg: 'bg-gradient-to-br from-violet-600 to-indigo-600 text-white' },
                    { id: 'lost_found', label: 'Lost & Found', Icon: PackageSearch, bg: 'bg-indigo-600 text-white' },
                    { id: 'quests', label: 'Quests', Icon: Flame, bg: 'bg-[#FF5C35] text-white' },
                    { id: 'communities', label: 'Communities', Icon: Users, bg: 'bg-violet-600 text-white' },
                    { id: 'study', label: 'Study Rooms', Icon: BookOpen, bg: 'bg-indigo-500 text-white' },
                    { id: 'opportunities', label: 'Opportunities', Icon: Briefcase, bg: 'bg-emerald-600 text-white' },
                    { id: 'events', label: 'Campus Events', Icon: Calendar, bg: 'bg-sky-600 text-white' },
                    { id: 'notifications', label: 'Notifications', Icon: Bell, bg: 'bg-amber-500 text-white' },
                    { id: 'profile', label: 'My Profile', Icon: User, bg: 'bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900' },
                    { id: 'settings', label: 'Settings', Icon: Settings, bg: 'bg-slate-500 text-white' },
                  ] as const
                ).map(({ id, label, Icon, bg }) => {
                  const isCurrent = route === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onTouchStart={() => prefetchRoute(id)}
                      onClick={() => {
                        if (id === 'profile') {
                          openProfile(profile.uid);
                        } else if (id === 'communities') {
                          commitNavigation({ route: 'communities', selectedCommunityId: null });
                        } else {
                          navigateTo(id);
                        }
                      }}
                      className={`min-h-[52px] px-2.5 sm:px-3 py-2 rounded-2xl border text-xs font-semibold flex items-center gap-2.5 active:scale-[0.97] transition-transform cursor-pointer min-w-0 ${
                        isCurrent
                          ? 'border-indigo-500/45 bg-indigo-500/10 dark:bg-indigo-500/15'
                          : 'border-slate-900/[0.07] dark:border-white/[0.08] bg-[#F6F8FC] dark:bg-[#171E30]'
                      }`}
                    >
                      <span className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 shadow-xs ${bg}`}>
                        <Icon className="w-4 h-4" />
                      </span>
                      <span className="truncate text-[#0F172A] dark:text-white">{label}</span>
                    </button>
                  );
                })}
              </div>
              <div className="space-y-2.5">
                <PWAInstallButton variant="rail" />
                <ChristmasToggleButton variant="full" />
                <button
                  type="button"
                  onClick={(e) => handleToggleTheme(e)}
                  className="w-full min-h-[46px] px-4 py-2.5 rounded-2xl bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] text-xs font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition-transform cursor-pointer"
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
        </div>
      )}

      {/* Quick Compose Bottom Sheet (Mobile) / Modal (Desktop) */}
      {quickComposeOpen && (
        <div
          onClick={() => setQuickComposeOpen(false)}
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-xl bg-[#F5F7FB] dark:bg-[#0D121E] rounded-t-[28px] sm:rounded-[28px] p-4 sm:p-5 border border-slate-900/10 dark:border-white/10 shadow-2xl space-y-3 max-h-[90dvh] overflow-y-auto overscroll-contain-sheet campus-modal-enter pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)] sm:pb-5"
          >
            <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto" />
            <div className="flex items-center justify-between px-1">
              <h2 className="font-display text-lg font-bold text-[#0F172A] dark:text-white">
                Share with Campusly
              </h2>
              <button
                type="button"
                onClick={() => setQuickComposeOpen(false)}
                aria-label="Close composer"
                className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <PostComposer
              onPostCreated={() => {
                setQuickComposeOpen(false);
                navigateTo('feed', { resetScroll: true });
                showToast('Post published to your campus feed');
              }}
            />
          </div>
        </div>
      )}

      {/* Quick Jump Command Palette (Cmd+K / Mobile Search) */}
      {commandOpen && (
        <Suspense fallback={null}>
          <CommandPalette
            open={commandOpen}
            onClose={() => setCommandOpen(false)}
            resolvedTheme={resolvedTheme}
            onToggleTheme={handleToggleTheme}
            onNavigate={(next) => {
              if (next === 'profile') {
                openProfile(profile.uid);
              } else if (next === 'communities') {
                commitNavigation({ route: 'communities', selectedCommunityId: null });
              } else {
                navigateTo(next);
              }
            }}
            onOpenProfile={openProfile}
            onOpenCommunity={openCommunity}
            onOpenQuickCompose={() => setQuickComposeOpen(true)}
          />
        </Suspense>
      )}

      {/* Live Clickable In-App Notification Banner */}
      {liveAlert && (
        <div
          role="status"
          className={`fixed ${
            isMessagesRoute
              ? 'top-[max(0.75rem,env(safe-area-inset-top,0px))]'
              : 'top-[calc(env(safe-area-inset-top,0px)+3.75rem)]'
          } lg:top-5 right-3 left-3 sm:left-auto sm:right-5 sm:w-[376px] z-50 animate-campus-fade`}
        >
          <div
            className={`border rounded-2xl shadow-2xl p-3.5 flex items-start gap-3 ${
              liveAlert.type === 'arena'
                ? 'bg-white dark:bg-[#161E2E] border-[#FF5C35]/40'
                : 'bg-white dark:bg-[#161E2E] border-slate-900/12 dark:border-white/14'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                if (!liveAlert.id.startsWith('preview-')) {
                  if (!liveAlert.isRead) void markNotificationRead(liveAlert.id).catch(() => {});
                  handleNotificationTarget(liveAlert);
                } else {
                  navigateTo('notifications');
                }
                setLiveAlert(null);
              }}
              className="flex-1 min-w-0 flex items-start gap-3 text-left cursor-pointer"
            >
              {liveAlert.type === 'arena' ? (
                <span className="w-9 h-9 rounded-xl bg-[#FF5C35] text-white flex items-center justify-center shrink-0">
                  <Flame className="w-4.5 h-4.5" />
                </span>
              ) : (
                <Avatar src={liveAlert.actorAvatarUrl} name={liveAlert.actorName} size="sm" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-[#121417] dark:text-white truncate">
                  {liveAlert.title}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 mt-0.5 leading-snug">
                  {liveAlert.body}
                </p>
                {liveAlert.type === 'arena' && (
                  <span className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold text-[#FF5C35]">
                    <span>Vote Facts or Cap</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </span>
                )}
              </div>
            </button>
            <button
              type="button"
              onClick={() => setLiveAlert(null)}
              aria-label="Dismiss notification"
              className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-slate-400 hover:text-[#121417] dark:hover:text-white shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Non-blocking Daily Loop XP & Combo Burst Toasts */}
      <RetentionToastLayer />

      {/* Right-Edge Instagram-style Swipe Peek Indicator on Mobile Feed */}
      {feedSwipeOffset < -6 && route === 'feed' && (
        <div
          aria-hidden="true"
          className="lg:hidden fixed inset-y-0 right-0 w-full z-40 pointer-events-none bg-[#05060A] campus-gpu-layer flex items-center pl-6 shadow-2xl"
          style={{
            transform: `translate3d(calc(100% + ${feedSwipeOffset}px), 0, 0)`,
          }}
        >
          <div className="flex items-center gap-2 text-white/90">
            <Layers className="w-5 h-5" />
            <span className="font-display text-lg font-extrabold tracking-tight">Flip</span>
          </div>
        </div>
      )}

      {/* Full-Screen Immersive Campusly Flip Deck with smooth slide transition */}
      <AnimatePresence>
        {route === 'flip' && (
          <Suspense fallback={null}>
            <FlipView
              key="flip-theater"
              onClose={() => navigateTo('feed')}
              onOpenProfile={(targetUid) => openProfile(targetUid)}
              onShowToast={showToast}
              initialChallenge={flipChallengeRequest}
              onInitialChallengeConsumed={() => setFlipChallengeRequest(null)}
            />
          </Suspense>
        )}
      </AnimatePresence>

      {/* Context-Aware Interactive Pip Mascot (kept off mobile chats to avoid overlapping messages/inbox rows) */}
      {!isMobileChatOpen && (
        <div className={isMessagesRoute ? 'hidden lg:block' : ''}>
          <PipMascot
            docked
            route={route}
            unreadCount={unreadMessagesCount + unreadNotificationsCount}
            displayName={profile.displayName}
            onNavigate={(next) => navigateTo(next)}
            onOpenArena={(mode) => openArena(mode)}
          />
        </div>
      )}

      {/* Immediate Opt-In Notification Prompt for Users With Notifications Off */}
      <NotificationOptInModal
        open={notifPromptOpen}
        userId={profile.uid}
        onDismiss={() => {
          setNotifPromptOpen(false);
          try {
            window.sessionStorage.setItem(`campusly_notif_prompt_dismissed_${profile.uid}`, '1');
          } catch {
            // Ignore
          }
        }}
        onEnabled={() => {
          setNotifPromptOpen(false);
          showToast('Notifications enabled! You will get daily Hot Takes & live alerts.');
          void dispatchDailyHotTakeNotification({
            profile,
            existingNotifications: notifications,
          }).then((ctaAlert) => {
            if (!ctaAlert) return;
            setLiveAlert(ctaAlert);
            if (liveAlertTimerRef.current) window.clearTimeout(liveAlertTimerRef.current);
            liveAlertTimerRef.current = window.setTimeout(() => setLiveAlert(null), 8500);
          });
        }}
      />

      {/* Shareable Group Invitation Acceptance Modal */}
      {pendingInviteToken && (
        <Suspense fallback={null}>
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
                openCommunity(res.targetId);
              } else {
                openChat(res.targetId);
              }
            }}
          />
        </Suspense>
      )}

      {/* Global Free WebRTC Audio & Video Calling Overlay */}
      <AudioCallOverlay />
    </div>
    </AudioCallProvider>
  );
}
