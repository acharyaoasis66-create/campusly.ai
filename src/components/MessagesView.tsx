import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  ArrowLeft,
  BellOff,
  BellRing,
  Check,
  CheckCheck,
  ChevronDown,
  CornerUpLeft,
  Download,
  ExternalLink,
  FileText,
  Gamepad2,
  Image as ImageIcon,
  Link2,
  Loader2,
  MessageSquarePlus,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  Search,
  Send,
  Smile,
  Swords,
  Trash2,
  Users,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import { parseFlipChallengeUrl, type FlipChallengeSeed } from '../services/flipChallengeService';
import { useAudioCall } from '../contexts/AudioCallContext';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { useMentionInput } from '../hooks/useMentionInput';
import { useBackButtonClose } from '../lib/backNavigation';
import { formatRelativeTime, isSafeUrl } from '../lib/constants';
import { hapticTap } from '../lib/haptics';
import type { MentionCandidate } from '../lib/mentions';
import { supabase } from '../lib/supabase';
import {
  cleanupDiscardedMediaUrl,
  deleteDirectMessage,
  editDirectMessage,
  ensureConversation,
  fetchAllProfiles,
  fetchOlderMessages,
  formatCallDurationCompact,
  markConversationNotificationsRead,
  markConversationRead,
  sendDirectMessage,
  subscribeConversationCalls,
  subscribeConversationMessages,
  subscribeConversationPrefs,
  toggleMessageReaction,
  updateConversationPref,
  uploadAttachmentFile,
  uploadMediaFile,
} from '../services/campuslyService';
import type {
  CallSession,
  Conversation,
  ConversationUserPref,
  DirectMessage,
  MentionRef,
  TimestampValue,
  UserProfile,
} from '../types/campusly';
import { Avatar } from './Avatar';
import { CreateGroupModal, GroupAvatar, GroupInfoModal } from './GroupChatModals';
import { ImageLightbox } from './ImageLightbox';
import { MentionAutocomplete } from './MentionAutocomplete';
import { MentionText } from './MentionText';
import {
  MESSENGER_QUICK_REACTIONS,
  MessageLongPressOverlay,
  MessageReactionsSheet,
  MoreReactionsPicker,
  type ReactorProfileInfo,
} from './MessageReactionUI';
import { NotesStrip } from './NotesStrip';
import { ShareGroupInviteModal } from './ShareGroupInviteModal';
import { SwipeActionRow } from './SwipeActionRow';

interface MessagesViewProps {
  conversations: Conversation[];
  activeConversationId: string | null;
  onSelectConversation: (id: string | null) => void;
  onOpenProfile: (uid: string) => void;
  onJoinArenaRoom?: (mode: string, roomCode: string) => void;
  onJoinFlipChallenge?: (seed: FlipChallengeSeed) => void;
}

const ARENA_MODE_LABELS: Record<string, string> = {
  bolt_grid: 'Bolt Grid 1v1',
  word_clash: 'Word Clash',
  draw_guess: 'Draw & Guess',
  duel: '1v1 Reflex Duel',
};

function parseArenaInviteLink(rawUrl: string): { mode: string; room: string; label: string } | null {
  try {
    const parsed = new URL(rawUrl, typeof window !== 'undefined' ? window.location.origin : 'https://campusly.app');
    if (parsed.searchParams.get('route') !== 'arena') return null;
    const mode = parsed.searchParams.get('arenaMode') || '';
    const room = (parsed.searchParams.get('room') || '').trim().toUpperCase();
    if (!mode || !room) return null;
    return {
      mode,
      room,
      label: ARENA_MODE_LABELS[mode] || 'Campus Arena',
    };
  } catch {
    return null;
  }
}

const COMPOSER_EMOJIS = [
  '😊',
  '😂',
  '😢',
  '😭',
  '🔥',
  '❤️',
  '🙌',
  '👏',
  '🎉',
  '🥺',
  '☕️',
  '💻',
  '✨',
  '🤝',
  '👀',
  '💯',
];

const URL_REGEX = /(https?:\/\/[^\s<>"']+)/gi;

const SENDER_NAME_TINTS = [
  'text-[#1D44D8] dark:text-[#84A4FF]',
  'text-[#C2410C] dark:text-[#FFA070]',
  'text-[#0F766E] dark:text-[#6EE7D4]',
  'text-[#6D28D9] dark:text-[#C4A5FF]',
  'text-[#A16207] dark:text-[#FCD34D]',
];

function getSenderNameTint(uid: string): string {
  let hash = 0;
  for (let i = 0; i < uid.length; i += 1) {
    hash = (hash * 31 + uid.charCodeAt(i)) >>> 0;
  }
  return SENDER_NAME_TINTS[hash % SENDER_NAME_TINTS.length];
}

const SWIPE_REPLY_THRESHOLD = 52;
const SWIPE_MAX_OFFSET = 78;

function toDateObj(ts: TimestampValue | undefined): Date | null {
  if (!ts) return null;
  const d = ts instanceof Date ? ts : new Date(ts);
  return Number.isNaN(d.getTime()) ? null : d;
}

function getDateSeparatorLabel(ts: TimestampValue | undefined): string {
  const d = toDateObj(ts);
  if (!d) return 'Today';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfMsg = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfMsg) / 86400000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return d.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

function formatMessageClock(ts: TimestampValue | undefined): string {
  const d = toDateObj(ts);
  if (!d) return '';
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function extractFirstSafeUrl(text: string): { url: string; host: string; path: string } | null {
  const matches = text.match(URL_REGEX);
  if (!matches) return null;
  for (const raw of matches) {
    const cleaned = raw.replace(/[),.!?;:]+$/, '');
    if (!isSafeUrl(cleaned)) continue;
    try {
      const parsed = new URL(cleaned);
      const path = parsed.pathname === '/' ? '' : parsed.pathname;
      return {
        url: cleaned,
        host: parsed.hostname.replace(/^www\./, ''),
        path: path.slice(0, 48),
      };
    } catch {
      // Ignore malformed URLs
    }
  }
  return null;
}


export function MessagesView({
  conversations,
  activeConversationId,
  onSelectConversation,
  onOpenProfile,
  onJoinArenaRoom,
  onJoinFlipChallenge,
}: MessagesViewProps) {
  const { profile, privateSettings } = useAuth();
  const { showToast } = useToast();
  const { startCall, activeCall, elapsedSeconds, setMinimized } = useAudioCall();
  const [searchQuery, setSearchQuery] = useState('');
  const [inboxFilter, setInboxFilter] = useState<'all' | 'unread' | 'groups'>('all');
  const [convPrefs, setConvPrefs] = useState<Record<string, ConversationUserPref>>({});
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(new Set());
  const [typingByConv, setTypingByConv] = useState<Record<string, string>>({});

  // New chat & Group modals
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [groupInfoOpen, setGroupInfoOpen] = useState(false);
  const [groupInviteOpen, setGroupInviteOpen] = useState(false);

  useBackButtonClose(newChatOpen, () => setNewChatOpen(false));
  useBackButtonClose(createGroupOpen, () => setCreateGroupOpen(false));
  useBackButtonClose(groupInfoOpen, () => setGroupInfoOpen(false));
  useBackButtonClose(groupInviteOpen, () => setGroupInviteOpen(false));
  const [directory, setDirectory] = useState<UserProfile[]>([]);
  const [directoryFilter, setDirectoryFilter] = useState('');
  const [chatError, setChatError] = useState<string | null>(null);

  // Active thread state
  const [serverMessages, setServerMessages] = useState<DirectMessage[]>([]);
  const [olderMessages, setOlderMessages] = useState<DirectMessage[]>([]);
  const [optimisticQueue, setOptimisticQueue] = useState<DirectMessage[]>([]);
  const [threadCalls, setThreadCalls] = useState<CallSession[]>([]);
  const [oldestDoc, setOldestDoc] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMoreOlder, setHasMoreOlder] = useState(true);

  // Composer state
  const [draft, setDraft] = useState('');
  const msgMention = useMentionInput({ value: draft, onChange: setDraft });
  const [pendingImageUrl, setPendingImageUrl] = useState('');
  const [pendingFile, setPendingFile] = useState<{
    url: string;
    name: string;
    size: number;
    type: string;
  } | null>(null);
  const [replyTo, setReplyTo] = useState<{ id: string; text: string; senderName: string } | null>(
    null,
  );
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [uploadingLabel, setUploadingLabel] = useState<string | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);

  // Per-message interactions, Facebook Messenger reactions & Instagram-style right-swipe-to-reply
  const [activeActionMsgId, setActiveActionMsgId] = useState<string | null>(null);
  const [longPressMsgId, setLongPressMsgId] = useState<string | null>(null);
  const [moreReactionsMsgId, setMoreReactionsMsgId] = useState<string | null>(null);
  const [reactionDetailsMsgId, setReactionDetailsMsgId] = useState<string | null>(null);
  const [hoveredReactionLabel, setHoveredReactionLabel] = useState<string | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; caption?: string } | null>(
    null,
  );
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [swipeState, setSwipeState] = useState<{ msgId: string; offset: number } | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const prevScrollHeightRef = useRef<number>(0);
  const wasNearBottomRef = useRef<boolean>(true);
  const lastScrolledConvIdRef = useRef<string | null>(null);
  const typingChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const lastTypingBroadcastRef = useRef<number>(0);
  const typingTimeoutRef = useRef<number | null>(null);
  const swipeGestureRef = useRef<{
    msgId: string;
    startX: number;
    startY: number;
    locked: 'horizontal' | 'vertical' | null;
    triggeredHaptic: boolean;
    offset: number;
  } | null>(null);
  const justSwipedRef = useRef(false);
  const justSwipedTimerRef = useRef<number | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const justLongPressedRef = useRef(false);
  const justLongPressedTimerRef = useRef<number | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const lastBubbleTapRef = useRef<{ msgId: string; at: number } | null>(null);
  const singleTapTimerRef = useRef<number | null>(null);

  const activeConv = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) || null,
    [conversations, activeConversationId],
  );

  const priorityMentionUsers = useMemo<MentionCandidate[]>(() => {
    if (!activeConv || !profile) return [];
    return activeConv.participantIds
      .filter((id) => id !== profile.uid)
      .map((id) => {
        const p = activeConv.participantProfiles?.[id];
        return {
          uid: id,
          username: p?.username || 'student',
          displayName: p?.displayName || 'Student',
          avatarUrl: p?.avatarUrl || '',
        };
      });
  }, [activeConv, profile]);

  // Subscribe to pinned & muted preferences
  useEffect(() => {
    if (!profile) return;
    const unsub = subscribeConversationPrefs(profile.uid, setConvPrefs);
    return unsub;
  }, [profile]);

  // Global Supabase Realtime Presence for live online dots
  useEffect(() => {
    if (!profile) return;
    const channel = supabase.channel('campusly_online_presence', {
      config: { presence: { key: profile.uid } },
    });

    const syncOnline = () => {
      const state = channel.presenceState();
      setOnlineUserIds(new Set(Object.keys(state)));
    };

    channel
      .on('presence', { event: 'sync' }, syncOnline)
      .on('presence', { event: 'join' }, syncOnline)
      .on('presence', { event: 'leave' }, syncOnline)
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await channel.track({ uid: profile.uid, online_at: new Date().toISOString() });
        }
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [profile]);

  // Typing Broadcast channel for active conversation
  useEffect(() => {
    if (!activeConversationId || !profile) {
      typingChannelRef.current = null;
      return;
    }

    const channel = supabase.channel(`campusly_typing_${activeConversationId}`);
    channel
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        const senderId = String(payload?.senderId || '');
        const senderName = String(payload?.senderName || 'Classmate');
        const isTyping = Boolean(payload?.isTyping);
        if (!senderId || senderId === profile.uid) return;

        setTypingByConv((prev) => {
          if (!isTyping) {
            const copy = { ...prev };
            delete copy[activeConversationId];
            return copy;
          }
          return { ...prev, [activeConversationId]: senderName };
        });

        if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
        if (isTyping) {
          typingTimeoutRef.current = window.setTimeout(() => {
            setTypingByConv((prev) => {
              const copy = { ...prev };
              delete copy[activeConversationId];
              return copy;
            });
          }, 3000);
        }
      })
      .subscribe();

    typingChannelRef.current = channel;

    return () => {
      if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
      typingChannelRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, [activeConversationId, profile]);

  const broadcastTyping = (isTyping: boolean) => {
    if (!typingChannelRef.current || !profile) return;
    const now = Date.now();
    if (isTyping && now - lastTypingBroadcastRef.current < 1400) return;
    lastTypingBroadcastRef.current = now;
    void typingChannelRef.current.send({
      type: 'broadcast',
      event: 'typing',
      payload: {
        senderId: profile.uid,
        senderName: profile.displayName,
        isTyping,
      },
    });
  };

  // Subscribe to live messages for selected conversation
  useEffect(() => {
    setReplyTo(null);
    setEditingMsgId(null);
    setActiveActionMsgId(null);
    setLongPressMsgId(null);
    setMoreReactionsMsgId(null);
    setReactionDetailsMsgId(null);
    setEmojiOpen(false);
    setHeaderMenuOpen(false);
    setMediaError(null);
    swipeGestureRef.current = null;
    setSwipeState(null);
    wasNearBottomRef.current = true;

    if (!activeConversationId) {
      setServerMessages([]);
      setOlderMessages([]);
      setOptimisticQueue([]);
      setThreadCalls([]);
      setOldestDoc(null);
      setHasMoreOlder(true);
      return;
    }

    setOlderMessages([]);
    setOptimisticQueue([]);
    setThreadCalls([]);
    setHasMoreOlder(true);

    const unsub = subscribeConversationMessages(activeConversationId, 35, (msgs, oldest) => {
      setServerMessages(msgs);
      setOldestDoc(oldest);
      setHasMoreOlder(msgs.length >= 35);
      const serverIds = new Set(msgs.map((m) => m.id));
      setOptimisticQueue((prev) => prev.filter((m) => !serverIds.has(m.id)));
    });
    const unsubCalls = subscribeConversationCalls(activeConversationId, 40, setThreadCalls);

    return () => {
      unsub();
      unsubCalls();
    };
  }, [activeConversationId]);

  // Clear unread count, message read receipts, & matching message notifications when viewing
  useEffect(() => {
    if (!activeConversationId || !profile) return;
    void markConversationNotificationsRead(activeConversationId, profile.uid);
    if (serverMessages.length === 0) return;
    const unreadIds = serverMessages
      .filter((m) => m.senderId !== profile.uid && !m.readBy?.includes(profile.uid))
      .map((m) => m.id);
    const currentUnread = activeConv?.unreadCounts?.[profile.uid] || 0;
    if (unreadIds.length > 0 || currentUnread > 0) {
      void markConversationRead(activeConversationId, profile.uid, unreadIds);
    }
  }, [activeConversationId, profile, serverMessages, activeConv]);

  // Merge older paginated + live + optimistic with strict duplicate prevention
  const mergedMessages = useMemo(() => {
    const seen = new Set<string>();
    const combined: DirectMessage[] = [];
    for (const list of [olderMessages, serverMessages, optimisticQueue]) {
      for (const m of list) {
        if (!seen.has(m.id)) {
          seen.add(m.id);
          combined.push(m);
        }
      }
    }
    return combined;
  }, [olderMessages, serverMessages, optimisticQueue]);

  // Chronological DM + Call timeline (Instagram DM style)
  const timelineItems = useMemo(() => {
    type TimelineItem =
      | { kind: 'message'; id: string; createdAt: TimestampValue; msg: DirectMessage }
      | { kind: 'call'; id: string; createdAt: TimestampValue; call: CallSession };

    const items: TimelineItem[] = [
      ...mergedMessages.map((msg) => ({
        kind: 'message' as const,
        id: `m_${msg.id}`,
        createdAt: msg.createdAt,
        msg,
      })),
      ...threadCalls.map((call) => ({
        kind: 'call' as const,
        id: `c_${call.id}`,
        createdAt: call.createdAt,
        call,
      })),
    ];

    items.sort((a, b) => {
      const tA = toDateObj(a.createdAt)?.getTime() ?? 0;
      const tB = toDateObj(b.createdAt)?.getTime() ?? 0;
      return tA - tB;
    });
    return items;
  }, [mergedMessages, threadCalls]);

  // Auto-scroll to bottom when switching threads or when already near bottom (unless loading older history)
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const isNewConv = lastScrolledConvIdRef.current !== activeConversationId;
    if (prevScrollHeightRef.current > 0) {
      const delta = el.scrollHeight - prevScrollHeightRef.current;
      el.scrollTop = delta;
      prevScrollHeightRef.current = 0;
    } else if (isNewConv || wasNearBottomRef.current) {
      el.scrollTop = el.scrollHeight;
      wasNearBottomRef.current = true;
    }
    lastScrolledConvIdRef.current = activeConversationId;
  }, [timelineItems.length, activeConversationId, typingByConv[activeConversationId || '']]);

  // Auto-resize composer textarea
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(116, Math.max(42, ta.scrollHeight))}px`;
  }, [draft]);

  const handleLoadOlder = async () => {
    if (!activeConversationId || !oldestDoc || loadingOlder) return;
    const el = scrollContainerRef.current;
    if (el) prevScrollHeightRef.current = el.scrollHeight;
    setLoadingOlder(true);
    try {
      const res = await fetchOlderMessages(activeConversationId, oldestDoc, 25);
      setOlderMessages((prev) => [...res.messages, ...prev]);
      setOldestDoc(res.oldestDoc);
      if (res.messages.length < 25) setHasMoreOlder(false);
    } finally {
      setLoadingOlder(false);
    }
  };

  const loadDirectoryIfNeeded = async () => {
    try {
      const list = await fetchAllProfiles(60);
      setDirectory(list.filter((u) => u.uid !== profile?.uid));
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Unable to load student directory.');
    }
  };

  const openNewChatModal = async () => {
    setChatError(null);
    setNewChatOpen(true);
    await loadDirectoryIfNeeded();
  };

  const openCreateGroupModal = async () => {
    setChatError(null);
    setNewChatOpen(false);
    setCreateGroupOpen(true);
    await loadDirectoryIfNeeded();
  };

  const openGroupInfoModal = async () => {
    setGroupInfoOpen(true);
    await loadDirectoryIfNeeded();
  };

  const triggerReplyForMessage = (msg: DirectMessage, senderDisplayName: string) => {
    setReplyTo({
      id: msg.id,
      text: msg.text || (msg.imageUrl ? 'Photo' : msg.fileName || 'Attachment'),
      senderName: senderDisplayName,
    });
    setActiveActionMsgId(null);
    textareaRef.current?.focus();
  };

  const jumpToMessage = (messageId: string) => {
    const target = scrollContainerRef.current?.querySelector(
      `[data-msg-id="${CSS.escape(messageId)}"]`,
    );
    if (!target) return;
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(messageId);
    if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedMsgId((cur) => (cur === messageId ? null : cur));
    }, 1400);
  };

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearLongPressTimer();
      if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
      if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
      if (justLongPressedTimerRef.current) window.clearTimeout(justLongPressedTimerRef.current);
      if (justSwipedTimerRef.current) window.clearTimeout(justSwipedTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const hasEscapeTarget =
      Boolean(headerMenuOpen) ||
      (newChatOpen && !createGroupOpen && !groupInfoOpen && !groupInviteOpen) ||
      Boolean(emojiOpen) ||
      Boolean(activeActionMsgId) ||
      Boolean(editingMsgId);
    if (!hasEscapeTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (longPressMsgId || moreReactionsMsgId || reactionDetailsMsgId || lightboxImage) return;
      if (headerMenuOpen) {
        setHeaderMenuOpen(false);
      } else if (emojiOpen) {
        setEmojiOpen(false);
      } else if (activeActionMsgId) {
        setActiveActionMsgId(null);
      } else if (editingMsgId) {
        setEditingMsgId(null);
        setEditingText('');
      } else if (newChatOpen && !createGroupOpen && !groupInfoOpen && !groupInviteOpen) {
        setNewChatOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    headerMenuOpen,
    newChatOpen,
    createGroupOpen,
    groupInfoOpen,
    groupInviteOpen,
    emojiOpen,
    activeActionMsgId,
    editingMsgId,
    longPressMsgId,
    moreReactionsMsgId,
    reactionDetailsMsgId,
    lightboxImage,
  ]);

  const triggerLongPressOverlay = (msgId: string) => {
    swipeGestureRef.current = null;
    setSwipeState(null);
    setActiveActionMsgId(null);
    justLongPressedRef.current = true;
    hapticTap('medium');
    setLongPressMsgId(msgId);
    if (justLongPressedTimerRef.current) window.clearTimeout(justLongPressedTimerRef.current);
    justLongPressedTimerRef.current = window.setTimeout(() => {
      justLongPressedRef.current = false;
      justLongPressedTimerRef.current = null;
    }, 420);
  };

  const handleMessageTouchStart = (e: React.TouchEvent, msg: DirectMessage) => {
    if (msg.isDeleted || msg.pending || editingMsgId === msg.id) return;
    const touch = e.touches[0];
    if (!touch) return;
    swipeGestureRef.current = {
      msgId: msg.id,
      startX: touch.clientX,
      startY: touch.clientY,
      locked: null,
      triggeredHaptic: false,
      offset: 0,
    };
    clearLongPressTimer();
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      triggerLongPressOverlay(msg.id);
    }, 380);
  };

  const handleMessageTouchMove = (e: React.TouchEvent, msg: DirectMessage) => {
    const gesture = swipeGestureRef.current;
    if (!gesture || gesture.msgId !== msg.id) return;
    const touch = e.touches[0];
    if (!touch) return;

    const dx = touch.clientX - gesture.startX;
    const dy = touch.clientY - gesture.startY;

    // Any intentional movement cancels long-press so scroll & swipe-to-reply stay effortless
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) {
      clearLongPressTimer();
    }

    if (!gesture.locked) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        gesture.locked = 'vertical';
        return;
      }
      if (dx > 10 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        gesture.locked = 'horizontal';
      } else {
        return;
      }
    }

    if (gesture.locked !== 'horizontal') return;

    // Strictly right-swipe with Instagram-style rubber-band resistance
    const clampedDx = Math.max(0, dx);
    const damped =
      clampedDx <= SWIPE_REPLY_THRESHOLD
        ? clampedDx
        : Math.min(SWIPE_MAX_OFFSET, SWIPE_REPLY_THRESHOLD + (clampedDx - SWIPE_REPLY_THRESHOLD) * 0.28);

    gesture.offset = damped;
    if (damped >= SWIPE_REPLY_THRESHOLD && !gesture.triggeredHaptic) {
      gesture.triggeredHaptic = true;
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(12);
        } catch {
          // Ignore unsupported haptics
        }
      }
    }
    setSwipeState({ msgId: msg.id, offset: damped });
  };

  const handleMessageTouchEnd = (msg: DirectMessage, senderDisplayName: string) => {
    clearLongPressTimer();
    const gesture = swipeGestureRef.current;
    swipeGestureRef.current = null;
    if (!gesture || gesture.msgId !== msg.id) return;

    if (gesture.offset > 6) {
      justSwipedRef.current = true;
      if (justSwipedTimerRef.current) window.clearTimeout(justSwipedTimerRef.current);
      justSwipedTimerRef.current = window.setTimeout(() => {
        justSwipedRef.current = false;
        justSwipedTimerRef.current = null;
      }, 260);
    }

    const shouldReply = gesture.offset >= SWIPE_REPLY_THRESHOLD;
    setSwipeState(null);
    if (shouldReply) {
      triggerReplyForMessage(msg, senderDisplayName);
    }
  };

  const handleMessageMouseDown = (e: React.MouseEvent, msg: DirectMessage) => {
    if (e.button !== 0) return;
    if (msg.isDeleted || msg.pending || editingMsgId === msg.id) return;
    clearLongPressTimer();
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      const selection = window.getSelection()?.toString();
      if (selection && selection.trim().length > 0) return;
      triggerLongPressOverlay(msg.id);
    }, 450);
  };

  const sortedAndFilteredConversations = useMemo(() => {
    if (!profile) return [];
    const uid = profile.uid;
    const q = searchQuery.trim().toLowerCase();
    return [...conversations]
      .filter((c) => {
        if (inboxFilter === 'unread' && (c.unreadCounts?.[uid] || 0) === 0) {
          return false;
        }
        if (inboxFilter === 'groups' && !c.isGroup) {
          return false;
        }
        if (!q) return true;
        if (c.groupName?.toLowerCase().includes(q)) return true;
        if (c.lastMessageText?.toLowerCase().includes(q)) return true;
        return c.participantIds.some((pid) => {
          if (pid === uid) return false;
          const p = c.participantProfiles?.[pid];
          return (
            p?.displayName?.toLowerCase().includes(q) ||
            p?.username?.toLowerCase().includes(q)
          );
        });
      })
      .sort((a, b) => {
        const pinA = convPrefs[a.id]?.isPinned ? 1 : 0;
        const pinB = convPrefs[b.id]?.isPinned ? 1 : 0;
        if (pinA !== pinB) return pinB - pinA;
        const tA = toDateObj(a.lastMessageAt || a.updatedAt)?.getTime() || 0;
        const tB = toDateObj(b.lastMessageAt || b.updatedAt)?.getTime() || 0;
        return tB - tA;
      });
  }, [conversations, convPrefs, inboxFilter, searchQuery, profile?.uid]);

  if (!profile) return null;

  const isGroupConv = Boolean(activeConv?.isGroup);
  const otherParticipantIds = activeConv
    ? activeConv.participantIds.filter((id) => id !== profile.uid)
    : [];
  const peerId = !isGroupConv ? otherParticipantIds[0] || '' : '';
  const peerProfile = peerId ? activeConv?.participantProfiles?.[peerId] : undefined;
  const activeGroupParticipants = otherParticipantIds
    .map((id) => activeConv?.participantProfiles?.[id])
    .filter(Boolean) as Array<{ displayName: string; username: string; avatarUrl: string }>;
  const activeGroupOnlineCount = otherParticipantIds.filter((id) => onlineUserIds.has(id)).length;
  const isPeerOnline = Boolean(peerId && onlineUserIds.has(peerId));
  const peerTypingName = activeConversationId ? typingByConv[activeConversationId] : undefined;
  const activePref = activeConversationId ? convPrefs[activeConversationId] : undefined;

  const unreadConvCount = conversations.filter(
    (c) => (c.unreadCounts?.[profile.uid] || 0) > 0,
  ).length;
  const groupConvCount = conversations.filter((c) => Boolean(c.isGroup)).length;

  const handleTogglePref = async (
    conversationId: string,
    field: 'isPinned' | 'isMuted',
    e?: React.MouseEvent,
  ) => {
    e?.stopPropagation();
    const current = convPrefs[conversationId];
    const nextVal = !(current?.[field] ?? false);
    setConvPrefs((prev) => ({
      ...prev,
      [conversationId]: {
        conversationId,
        userId: profile.uid,
        isPinned: field === 'isPinned' ? nextVal : Boolean(prev[conversationId]?.isPinned),
        isMuted: field === 'isMuted' ? nextVal : Boolean(prev[conversationId]?.isMuted),
        updatedAt: new Date().toISOString(),
      },
    }));
    try {
      await updateConversationPref(conversationId, profile.uid, { [field]: nextVal });
      showToast({
        id: `conv-pref-${conversationId}`,
        title:
          field === 'isPinned'
            ? nextVal
              ? 'Conversation pinned'
              : 'Conversation unpinned'
            : nextVal
              ? 'Chat muted'
              : 'Chat unmuted',
      });
    } catch {
      // Revert silently if migration hasn't run yet
      setConvPrefs((prev) => ({
        ...prev,
        [conversationId]: {
          conversationId,
          userId: profile.uid,
          isPinned: field === 'isPinned' ? !nextVal : Boolean(prev[conversationId]?.isPinned),
          isMuted: field === 'isMuted' ? !nextVal : Boolean(prev[conversationId]?.isMuted),
          updatedAt: new Date().toISOString(),
        },
      }));
    }
  };

  const dispatchMessage = async (
    msgId: string,
    payload: {
      text: string;
      imageUrl?: string;
      file?: { url: string; name: string; size: number; type: string } | null;
      reply?: { id: string; text: string; senderName: string } | null;
      mentions?: MentionRef[];
    },
    isRetry = false,
  ) => {
    if (!activeConversationId || !activeConv || otherParticipantIds.length === 0) return;
    if (!isRetry) {
      const optimistic: DirectMessage = {
        id: msgId,
        senderId: profile.uid,
        text: payload.text,
        imageUrl: payload.imageUrl || '',
        fileUrl: payload.file?.url || '',
        fileName: payload.file?.name || '',
        fileSize: payload.file?.size || 0,
        fileType: payload.file?.type || '',
        replyToId: payload.reply?.id || null,
        replyToText: payload.reply?.text || '',
        replyToSenderName: payload.reply?.senderName || '',
        mentions: payload.mentions || [],
        reactions: {},
        readBy: [profile.uid],
        createdAt: new Date().toISOString(),
        pending: true,
        failed: false,
      };
      setOptimisticQueue((prev) => [...prev, optimistic]);
    } else {
      setOptimisticQueue((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, pending: true, failed: false } : m)),
      );
    }

    try {
      await sendDirectMessage({
        conversationId: activeConversationId,
        messageId: msgId,
        sender: profile,
        recipientId: peerId || undefined,
        recipientIds: otherParticipantIds,
        groupName: isGroupConv ? activeConv.groupName || 'Group Chat' : undefined,
        text: payload.text,
        imageUrl: payload.imageUrl || '',
        fileUrl: payload.file?.url || '',
        fileName: payload.file?.name || '',
        fileSize: payload.file?.size || 0,
        fileType: payload.file?.type || '',
        replyTo: payload.reply || null,
        mentions: payload.mentions || [],
      });
    } catch {
      setOptimisticQueue((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, pending: false, failed: true } : m)),
      );
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    const img = pendingImageUrl.trim();
    const file = pendingFile;
    if (
      (!text && !img && !file) ||
      !activeConversationId ||
      otherParticipantIds.length === 0 ||
      uploadingLabel
    ) {
      return;
    }
    if (img && !isSafeUrl(img)) return;
    if (file && !isSafeUrl(file.url)) return;

    const msgId = `msg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const replySnapshot = replyTo;
    const mentionSnapshot = [...msgMention.mentions];

    setDraft('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
    msgMention.resetMentions();
    setPendingImageUrl('');
    setPendingFile(null);
    setReplyTo(null);
    setEmojiOpen(false);
    setMediaError(null);
    broadcastTyping(false);
    wasNearBottomRef.current = true;
    hapticTap('light');

    await dispatchMessage(
      msgId,
      { text, imageUrl: img, file, reply: replySnapshot, mentions: mentionSnapshot },
      false,
    );
  };

  const handleReact = async (msg: DirectMessage, emoji: string) => {
    hapticTap('light');
    setActiveActionMsgId(null);
    const prevReactions = { ...(msg.reactions || {}) };
    const nextReactions = { ...prevReactions };
    if (nextReactions[profile.uid] === emoji) {
      delete nextReactions[profile.uid];
    } else {
      nextReactions[profile.uid] = emoji;
    }

    const patch = (list: DirectMessage[]) =>
      list.map((m) => (m.id === msg.id ? { ...m, reactions: nextReactions } : m));
    setServerMessages(patch);
    setOlderMessages(patch);

    try {
      await toggleMessageReaction(msg.id, emoji);
    } catch {
      const rollback = (list: DirectMessage[]) =>
        list.map((m) => (m.id === msg.id ? { ...m, reactions: prevReactions } : m));
      setServerMessages(rollback);
      setOlderMessages(rollback);
    }
  };

  const resolveReactorProfile = (uid: string): ReactorProfileInfo => {
    if (uid === profile.uid) {
      return {
        uid: profile.uid,
        displayName: profile.displayName || 'You',
        username: profile.username || 'you',
        avatarUrl: profile.avatarUrl || '',
      };
    }
    const fromConv = activeConv?.participantProfiles?.[uid];
    if (fromConv) {
      return {
        uid,
        displayName: fromConv.displayName || 'Student',
        username: fromConv.username || 'student',
        avatarUrl: fromConv.avatarUrl || '',
      };
    }
    const fromDir = directory.find((u) => u.uid === uid);
    if (fromDir) {
      return {
        uid,
        displayName: fromDir.displayName || 'Student',
        username: fromDir.username || 'student',
        avatarUrl: fromDir.avatarUrl || '',
      };
    }
    return {
      uid,
      displayName: 'Student',
      username: 'student',
      avatarUrl: '',
    };
  };

  const longPressMessage = longPressMsgId
    ? mergedMessages.find((m) => m.id === longPressMsgId) || null
    : null;
  const moreReactionsMessage = moreReactionsMsgId
    ? mergedMessages.find((m) => m.id === moreReactionsMsgId) || null
    : null;
  const reactionDetailsMessage = reactionDetailsMsgId
    ? mergedMessages.find((m) => m.id === reactionDetailsMsgId) || null
    : null;

  const handleMessageBubbleTap = (msg: DirectMessage, e: React.MouseEvent) => {
    if (justSwipedRef.current || justLongPressedRef.current) return;
    if (msg.isDeleted || msg.pending) return;
    e.stopPropagation();

    const now = Date.now();
    const prev = lastBubbleTapRef.current;
    if (prev && prev.msgId === msg.id && now - prev.at < 280) {
      // Double-tap to quickly heart a message (Messenger / Instagram feel)
      lastBubbleTapRef.current = null;
      if (singleTapTimerRef.current) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      void handleReact(msg, '❤️');
      return;
    }

    lastBubbleTapRef.current = { msgId: msg.id, at: now };
    if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
    singleTapTimerRef.current = window.setTimeout(() => {
      // Dismiss any open desktop inline reaction bar on bubble tap
      setActiveActionMsgId(null);
      singleTapTimerRef.current = null;
    }, 240);
  };

  const handleThreadScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    wasNearBottomRef.current = distanceFromBottom < 180;
    setShowScrollBottom(distanceFromBottom > 220);
  };

  const scrollToLatest = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    wasNearBottomRef.current = true;
    hapticTap('light');
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  };

  const handleSaveEdit = async (msgId: string) => {
    if (!editingText.trim() || savingEdit) return;
    setSavingEdit(true);
    try {
      await editDirectMessage(msgId, editingText);
      const patch = (list: DirectMessage[]) =>
        list.map((m) =>
          m.id === msgId ? { ...m, text: editingText.trim(), isEdited: true } : m,
        );
      setServerMessages(patch);
      setOlderMessages(patch);
      setEditingMsgId(null);
      setEditingText('');
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : 'Unable to edit message.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteMessage = async (msgId: string) => {
    setActiveActionMsgId(null);
    const patch = (list: DirectMessage[]) =>
      list.map((m) =>
        m.id === msgId
          ? { ...m, text: '', imageUrl: '', fileUrl: '', fileName: '', isDeleted: true }
          : m,
      );
    setServerMessages(patch);
    setOlderMessages(patch);
    try {
      await deleteDirectMessage(msgId);
      showToast({ title: 'Message unsent' });
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : 'Unable to delete message.');
    }
  };

  const handleImageUpload = async (file: File) => {
    setUploadingLabel('Uploading photo...');
    setMediaError(null);
    const prevUrl = pendingImageUrl;
    try {
      const url = await uploadMediaFile(profile.uid, 'messages', file);
      setPendingImageUrl(url);
      if (prevUrl && prevUrl !== url) {
        void cleanupDiscardedMediaUrl(prevUrl);
      }
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : 'Photo upload failed.');
    } finally {
      setUploadingLabel(null);
    }
  };

  const handleFileUpload = async (file: File) => {
    setUploadingLabel(`Uploading ${file.name.slice(0, 24)}...`);
    setMediaError(null);
    const prevFileUrl = pendingFile?.url || '';
    try {
      const uploaded = await uploadAttachmentFile(profile.uid, file);
      setPendingFile(uploaded);
      if (prevFileUrl && prevFileUrl !== uploaded.url) {
        void cleanupDiscardedMediaUrl(prevFileUrl);
      }
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : 'File upload failed.');
    } finally {
      setUploadingLabel(null);
    }
  };

  return (
    <div
      className={`grid grid-cols-1 md:grid-cols-12 grid-rows-[minmax(0,1fr)] overflow-hidden bg-white dark:bg-[#0E1422] h-full lg:h-[calc(100dvh-32px)] lg:rounded-[28px] lg:border lg:border-slate-900/[0.075] lg:dark:border-white/[0.085] lg:shadow-[0_10px_28px_-16px_rgba(15,23,42,0.09)] lg:dark:shadow-[0_14px_34px_-18px_rgba(0,0,0,0.72)] ${
        activeConversationId
          ? 'pb-0'
          : 'pb-[calc(58px+env(safe-area-inset-bottom,0px))] lg:pb-0'
      }`}
    >
      {/* Left Inbox Column */}
      <aside
        className={`md:col-span-5 lg:col-span-4 md:border-r border-slate-900/[0.07] dark:border-white/[0.08] bg-white dark:bg-[#0E1422] flex flex-col min-h-0 h-full ${
          activeConversationId ? 'hidden md:flex' : 'flex'
        }`}
      >
        {/* Inbox Header, Search & Segmented Filter */}
        <div className="px-4 pt-[max(0.875rem,env(safe-area-inset-top,0px))] lg:pt-4 pb-3 border-b border-slate-900/[0.06] dark:border-white/[0.07] space-y-3 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h1 className="font-display text-[22px] font-bold tracking-tight text-slate-950 dark:text-white leading-tight">
                Messages
              </h1>
              <p className="mt-0.5 text-[11.5px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                {onlineUserIds.size > 1 ? (
                  <>
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                    <span className="tabular-nums">
                      {onlineUserIds.size - 1} classmate{onlineUserIds.size - 1 === 1 ? '' : 's'} online
                    </span>
                  </>
                ) : (
                  <span>Direct &amp; group chats</span>
                )}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  hapticTap('light');
                  void openCreateGroupModal();
                }}
                title="Create a group chat"
                aria-label="Create group chat"
                className="min-h-[42px] min-w-[42px] rounded-full bg-slate-100 dark:bg-white/[0.08] hover:bg-slate-200/80 dark:hover:bg-white/[0.14] text-slate-800 dark:text-white flex items-center justify-center transition-all active:scale-95 cursor-pointer"
              >
                <Users className="w-[18px] h-[18px] text-[#FF5A36]" />
              </button>
              <button
                type="button"
                onClick={() => {
                  hapticTap('light');
                  void openNewChatModal();
                }}
                title="New direct message"
                aria-label="New direct message"
                className="min-h-[42px] min-w-[42px] rounded-full campus-btn-primary flex items-center justify-center transition-all active:scale-95 cursor-pointer"
              >
                <MessageSquarePlus className="w-[18px] h-[18px]" />
              </button>
            </div>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search chats, groups, or people..."
              className="w-full min-h-[40px] pl-10 pr-9 py-1.5 text-[16px] sm:text-xs rounded-full border border-slate-900/[0.06] dark:border-white/[0.08] bg-slate-100/85 dark:bg-white/[0.05] text-slate-950 dark:text-white placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-[#141C2E] focus:ring-2 focus:ring-[#1A63F5]/20 focus:border-[#1A63F5]/45 transition-all"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-slate-200/90 dark:bg-white/12 text-slate-500 dark:text-slate-300 flex items-center justify-center hover:text-slate-800 dark:hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Native Segmented Inbox Filter */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-slate-100/90 dark:bg-white/[0.05] border border-slate-900/[0.04] dark:border-white/[0.05]">
            <button
              type="button"
              onClick={() => {
                hapticTap('light');
                setInboxFilter('all');
              }}
              className={`min-h-[38px] sm:min-h-[34px] px-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                inboxFilter === 'all'
                  ? 'bg-white dark:bg-[#1B2438] text-slate-950 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => {
                hapticTap('light');
                setInboxFilter('unread');
              }}
              className={`min-h-[38px] sm:min-h-[34px] px-2.5 rounded-xl text-xs font-semibold transition-all inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                inboxFilter === 'unread'
                  ? 'bg-white dark:bg-[#1B2438] text-slate-950 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <span>Unread</span>
              {unreadConvCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#FF5A36] text-white text-[10px] leading-none tabular-nums">
                  {unreadConvCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                hapticTap('light');
                setInboxFilter('groups');
              }}
              className={`min-h-[38px] sm:min-h-[34px] px-2.5 rounded-xl text-xs font-semibold transition-all inline-flex items-center justify-center gap-1 cursor-pointer ${
                inboxFilter === 'groups'
                  ? 'bg-white dark:bg-[#1B2438] text-slate-950 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <span>Groups</span>
              {groupConvCount > 0 && (
                <span className="text-[10px] opacity-70 tabular-nums">{groupConvCount}</span>
              )}
            </button>
          </div>
        </div>

        {/* Instagram-Style 24h Notes Strip */}
        <NotesStrip
          onOpenConversation={onSelectConversation}
          onOpenProfile={onOpenProfile}
        />

        {/* Conversation List */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-2 sm:px-2.5 py-2 space-y-0.5 min-h-0">
          {sortedAndFilteredConversations.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-[#1A63F5]/10 dark:bg-blue-500/15 text-[#1A63F5] dark:text-blue-400 flex items-center justify-center mx-auto">
                {inboxFilter === 'groups' ? (
                  <Users className="w-5 h-5" />
                ) : (
                  <MessageSquarePlus className="w-5 h-5" />
                )}
              </div>
              <p className="text-sm font-semibold text-slate-950 dark:text-white">
                {inboxFilter === 'unread'
                  ? 'All caught up'
                  : inboxFilter === 'groups'
                    ? 'No group chats yet'
                    : searchQuery.trim()
                      ? 'No matching chats'
                      : 'Your inbox is quiet'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-[230px] mx-auto leading-relaxed">
                {inboxFilter === 'unread'
                  ? 'You have read every message in your inbox.'
                  : inboxFilter === 'groups'
                    ? 'Spin up a study squad, project team, or dorm chat.'
                    : 'Start a direct chat, create a group, or tap a note above to reply.'}
              </p>
              {inboxFilter === 'groups' && (
                <button
                  type="button"
                  onClick={() => void openCreateGroupModal()}
                  className="mt-1 min-h-[38px] px-4 rounded-full campus-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Create a group</span>
                </button>
              )}
            </div>
          ) : (
            sortedAndFilteredConversations.map((conv) => {
              const isGroup = Boolean(conv.isGroup);
              const others = conv.participantIds.filter((id) => id !== profile.uid);
              const otherId = others[0] || '';
              const other = conv.participantProfiles?.[otherId] || {
                displayName: 'Student',
                username: 'student',
                avatarUrl: '',
              };
              const groupOtherProfiles = others
                .map((id) => conv.participantProfiles?.[id])
                .filter(Boolean) as Array<{
                displayName: string;
                username: string;
                avatarUrl: string;
              }>;
              const rowTitle = isGroup
                ? conv.groupName || 'Group Chat'
                : other.displayName;
              const unread = conv.unreadCounts?.[profile.uid] || 0;
              const isSelected = conv.id === activeConversationId;
              const pref = convPrefs[conv.id];
              const isPinned = Boolean(pref?.isPinned);
              const isMuted = Boolean(pref?.isMuted);
              const isOnline = isGroup
                ? others.some((id) => onlineUserIds.has(id))
                : Boolean(otherId && onlineUserIds.has(otherId));
              const typingName = typingByConv[conv.id];
              const lastSenderName =
                conv.lastMessageSenderId === profile.uid
                  ? 'You'
                  : isGroup && conv.lastMessageSenderId
                    ? (conv.participantProfiles?.[conv.lastMessageSenderId]?.displayName || '').split(
                        ' ',
                      )[0]
                    : '';

              return (
                <SwipeActionRow
                  key={conv.id}
                  className="rounded-2xl"
                  leftAction={{
                    label: isPinned ? 'Unpin' : 'Pin',
                    icon: isPinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />,
                    toneClass: isPinned
                      ? 'bg-slate-700 text-white'
                      : 'bg-[#FF5A36] text-white',
                    onTrigger: () => void handleTogglePref(conv.id, 'isPinned'),
                  }}
                  rightAction={{
                    label: isMuted ? 'Unmute' : 'Mute',
                    icon: isMuted ? (
                      <BellRing className="w-4 h-4" />
                    ) : (
                      <BellOff className="w-4 h-4" />
                    ),
                    toneClass: isMuted
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-700 dark:bg-slate-600 text-white',
                    onTrigger: () => void handleTogglePref(conv.id, 'isMuted'),
                  }}
                >
                  <div
                    className={`group relative flex items-center rounded-2xl transition-all ${
                      isSelected
                        ? 'bg-[#EEF3FE] dark:bg-[#16223C]'
                        : 'bg-white dark:bg-[#0E1422] hover:bg-[#F3F5F9] dark:hover:bg-[#141B2D]'
                    }`}
                  >
                  <button
                    type="button"
                    onClick={() => {
                      hapticTap('light');
                      onSelectConversation(conv.id);
                    }}
                    className="flex-1 min-w-0 px-3 py-3 text-left flex items-center gap-3 cursor-pointer"
                  >
                    <div className="relative shrink-0">
                      {isGroup ? (
                        <GroupAvatar
                          groupName={rowTitle}
                          groupAvatarUrl={conv.groupAvatarUrl}
                          participants={groupOtherProfiles}
                          size="md"
                        />
                      ) : (
                        <Avatar src={other.avatarUrl} name={other.displayName} size="md" />
                      )}
                      {isOnline && (
                        <span
                          aria-label="Online"
                          className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#0E1422]"
                        />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`text-[14px] truncate ${
                              unread > 0 || isSelected
                                ? 'font-bold text-slate-950 dark:text-white'
                                : 'font-semibold text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {rowTitle}
                          </span>
                          {isGroup && (
                            <span className="text-[11px] font-medium text-slate-400 shrink-0 tabular-nums">
                              · {conv.participantIds.length}
                            </span>
                          )}
                          {isPinned && (
                            <Pin className="w-3 h-3 text-[#FF5A36] shrink-0 fill-current" />
                          )}
                          {isMuted && (
                            <BellOff className="w-3 h-3 text-slate-400 shrink-0" />
                          )}
                        </span>
                        <span
                          className={`text-[11px] shrink-0 tabular-nums ${
                            unread > 0
                              ? 'font-semibold text-[#1A63F5] dark:text-blue-400'
                              : 'text-slate-400'
                          }`}
                        >
                          {formatRelativeTime(conv.lastMessageAt || conv.updatedAt)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        {typingName ? (
                          <p className="text-xs font-semibold text-[#1A63F5] dark:text-blue-400 truncate">
                            {isGroup ? `${typingName.split(' ')[0]} is typing...` : 'typing...'}
                          </p>
                        ) : (
                          (() => {
                            const rawPreview = conv.lastMessageText || 'Say hello!';
                            const isCallPreview =
                              /^(Missed (video|audio) call|Declined (video chat|audio call)|Started (a video chat|an audio call)|(Video chat|Audio call)(\s·|\sended)?)$/i.test(
                                rawPreview.trim(),
                              );
                            return (
                              <p
                                className={`text-[12.5px] truncate ${
                                  unread > 0
                                    ? 'font-semibold text-slate-900 dark:text-slate-100'
                                    : isCallPreview && rawPreview.toLowerCase().startsWith('missed')
                                      ? 'font-medium text-rose-600 dark:text-rose-400'
                                      : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {lastSenderName && !isCallPreview ? `${lastSenderName}: ` : ''}
                                {rawPreview}
                              </p>
                            );
                          })()
                        )}
                        {unread > 0 && (
                          <span
                            className={`shrink-0 min-w-[20px] h-5 px-1.5 rounded-full text-white text-[11px] font-bold flex items-center justify-center tabular-nums shadow-xs ${
                              isMuted ? 'bg-slate-400 dark:bg-slate-600' : 'bg-[#FF5A36]'
                            }`}
                          >
                            {unread}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>

                  {/* Quick Hover Pin/Mute Actions on Desktop */}
                  <div className="hidden sm:flex items-center gap-0.5 pr-2 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                    <button
                      type="button"
                      onClick={(e) => void handleTogglePref(conv.id, 'isPinned', e)}
                      aria-label={isPinned ? 'Unpin conversation' : 'Pin conversation'}
                      title={isPinned ? 'Unpin' : 'Pin'}
                      className="w-7 h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-[#FF5A36] hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer"
                    >
                      {isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => void handleTogglePref(conv.id, 'isMuted', e)}
                      aria-label={isMuted ? 'Unmute conversation' : 'Mute conversation'}
                      title={isMuted ? 'Unmute' : 'Mute'}
                      className="w-7 h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-[#1A63F5] hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer"
                    >
                      {isMuted ? (
                        <BellRing className="w-3.5 h-3.5" />
                      ) : (
                        <BellOff className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                  </div>
                </SwipeActionRow>
              );
            })
          )}
        </div>
      </aside>

      {/* Right Conversation Thread Column */}
      <section
        className={`relative md:col-span-7 lg:col-span-8 flex flex-col min-h-0 h-full min-w-0 campus-chat-canvas ${
          activeConversationId ? 'flex' : 'hidden md:flex'
        }`}
      >
        {!activeConv ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-5">
            <div className="w-16 h-16 rounded-[24px] campus-brand-gradient text-white flex items-center justify-center shadow-[0_14px_34px_-10px_rgba(255,90,54,0.45)]">
              <MessageSquarePlus className="w-7 h-7" />
            </div>
            <div className="space-y-1.5">
              <h2 className="font-display text-xl font-bold text-slate-950 dark:text-white tracking-tight">
                Your Campus Conversations
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 max-w-sm leading-relaxed">
                Pick a conversation, jump on a free voice or video call, or swipe right on any
                message to reply inline.
              </p>
            </div>
            <div className="flex items-center justify-center gap-2.5 flex-wrap">
              <button
                type="button"
                onClick={() => void openNewChatModal()}
                className="min-h-[44px] px-5 py-2 rounded-full campus-btn-primary text-xs font-semibold cursor-pointer"
              >
                New message
              </button>
              <button
                type="button"
                onClick={() => void openCreateGroupModal()}
                className="min-h-[44px] px-4 py-2 rounded-full bg-white dark:bg-[#151D2F] border border-slate-900/10 dark:border-white/12 hover:border-[#FF5A36]/50 text-slate-900 dark:text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Users className="w-4 h-4 text-[#FF5A36]" />
                <span>Create group</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Native Glass Thread Header */}
            <div className="px-3 sm:px-5 pt-[max(0.625rem,env(safe-area-inset-top,0px))] lg:pt-3 pb-2.5 sm:pb-3 border-b border-slate-900/[0.06] dark:border-white/[0.08] bg-white/92 dark:bg-[#0F1523]/92 backdrop-blur-xl flex items-center justify-between gap-2 shrink-0 z-10">
              <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    hapticTap('light');
                    onSelectConversation(null);
                  }}
                  aria-label="Back to inbox"
                  className="md:hidden min-h-[44px] min-w-[44px] -ml-1 rounded-full flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 active:scale-95 transition-all cursor-pointer shrink-0"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (isGroupConv) {
                      void openGroupInfoModal();
                    } else if (peerId) {
                      onOpenProfile(peerId);
                    }
                  }}
                  className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer group"
                >
                  <div className="relative shrink-0">
                    {isGroupConv ? (
                      <GroupAvatar
                        groupName={activeConv.groupName || 'Group Chat'}
                        groupAvatarUrl={activeConv.groupAvatarUrl}
                        participants={activeGroupParticipants}
                        size="sm"
                      />
                    ) : (
                      <Avatar
                        src={peerProfile?.avatarUrl}
                        name={peerProfile?.displayName || 'Student'}
                        size="sm"
                      />
                    )}
                    {!isGroupConv && isPeerOnline && (
                      <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#0F1523]" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-[14.5px] font-bold text-slate-950 dark:text-white truncate group-hover:text-[#1A63F5] dark:group-hover:text-blue-400 transition-colors leading-snug">
                      {isGroupConv
                        ? activeConv.groupName || 'Group Chat'
                        : peerProfile?.displayName || 'Student'}
                    </p>
                    <p className="text-[11.5px] truncate leading-tight">
                      {peerTypingName ? (
                        <span className="text-[#1A63F5] dark:text-blue-400 font-semibold">
                          {isGroupConv
                            ? `${peerTypingName.split(' ')[0]} is typing...`
                            : 'typing...'}
                        </span>
                      ) : isGroupConv ? (
                        <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                          {activeConv.participantIds.length} members
                          {activeGroupOnlineCount > 0 ? ` · ${activeGroupOnlineCount} online` : ''}
                        </span>
                      ) : isPeerOnline ? (
                        <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                          Active now
                        </span>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400">
                          @{peerProfile?.username || 'student'}
                        </span>
                      )}
                    </p>
                  </div>
                </button>
              </div>

              {/* Group Info OR 1-to-1 Audio & Video Call, Pin & Mute Thread Controls */}
              <div className="relative flex items-center gap-1.5 shrink-0">
                {isGroupConv ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        hapticTap('light');
                        setGroupInviteOpen(true);
                      }}
                      title="Share group invite link"
                      aria-label="Share group invite link"
                      className="min-h-[44px] min-w-[44px] sm:min-h-[38px] sm:min-w-[38px] sm:px-3 rounded-full flex items-center justify-center gap-1.5 bg-[#1A63F5]/10 dark:bg-blue-500/15 hover:bg-[#1A63F5]/18 dark:hover:bg-blue-500/25 text-[#1A63F5] dark:text-blue-400 transition-all active:scale-95 cursor-pointer"
                    >
                      <Link2 className="w-4 h-4" />
                      <span className="hidden sm:inline text-xs font-semibold">Invite</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        hapticTap('light');
                        void openGroupInfoModal();
                      }}
                      title="View group members & settings"
                      aria-label="Group members and info"
                      className="min-h-[44px] min-w-[44px] sm:min-h-[38px] sm:min-w-[38px] sm:px-3 rounded-full flex items-center justify-center gap-1.5 bg-slate-100 dark:bg-white/[0.08] hover:bg-slate-200/80 dark:hover:bg-white/[0.14] text-slate-900 dark:text-white transition-all active:scale-95 cursor-pointer"
                    >
                      <Users className="w-4 h-4 text-[#FF5A36]" />
                      <span className="hidden sm:inline text-xs font-semibold">Members</span>
                    </button>
                  </>
                ) : (
                  peerId &&
                  (activeCall &&
                  activeCall.conversationId === activeConv.id &&
                  activeCall.phase !== 'incoming' &&
                  activeCall.phase !== 'ended' &&
                  activeCall.phase !== 'failed' ? (
                    <button
                      type="button"
                      onClick={() => {
                        hapticTap('light');
                        setMinimized(false);
                      }}
                      className="min-h-[44px] sm:min-h-[38px] px-3.5 rounded-full bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm transition-all active:scale-95 cursor-pointer"
                    >
                      <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                      {activeCall.mode === 'video' ? (
                        <Video className="w-3.5 h-3.5" />
                      ) : (
                        <Phone className="w-3.5 h-3.5" />
                      )}
                      <span>Return</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={Boolean(activeCall)}
                        onClick={() => {
                          hapticTap('medium');
                          void startCall({
                            conversationId: activeConv.id,
                            peerId,
                            peerName: peerProfile?.displayName || 'Student',
                            peerAvatarUrl: peerProfile?.avatarUrl || '',
                            callType: 'audio',
                          });
                        }}
                        title={activeCall ? 'Call already in progress' : 'Start free audio call'}
                        aria-label={`Audio call ${peerProfile?.displayName || 'student'}`}
                        className="w-11 h-11 sm:w-auto sm:h-10 sm:px-3.5 rounded-full flex items-center justify-center gap-1.5 bg-[#1A63F5]/10 hover:bg-[#1A63F5]/18 text-[#1A63F5] dark:text-blue-400 disabled:opacity-40 transition-all active:scale-95 cursor-pointer"
                      >
                        <Phone className="w-4 h-4" />
                        <span className="hidden xl:inline text-xs font-semibold">Call</span>
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(activeCall)}
                        onClick={() => {
                          hapticTap('medium');
                          void startCall({
                            conversationId: activeConv.id,
                            peerId,
                            peerName: peerProfile?.displayName || 'Student',
                            peerAvatarUrl: peerProfile?.avatarUrl || '',
                            callType: 'video',
                          });
                        }}
                        title={activeCall ? 'Call already in progress' : 'Start free video call'}
                        aria-label={`Video call ${peerProfile?.displayName || 'student'}`}
                        className="w-11 h-11 sm:w-auto sm:h-10 sm:px-3.5 rounded-full flex items-center justify-center gap-1.5 bg-[#FF5A36]/12 hover:bg-[#FF5A36]/20 text-[#E54522] dark:text-[#FF8566] disabled:opacity-40 transition-all active:scale-95 cursor-pointer"
                      >
                        <Video className="w-4 h-4" />
                        <span className="hidden xl:inline text-xs font-semibold">Video</span>
                      </button>
                    </>
                  ))
                )}
                <button
                  type="button"
                  onClick={() => void handleTogglePref(activeConv.id, 'isPinned')}
                  aria-label={activePref?.isPinned ? 'Unpin conversation' : 'Pin conversation'}
                  className={`hidden sm:flex w-9 h-9 rounded-full items-center justify-center transition-colors cursor-pointer ${
                    activePref?.isPinned
                      ? 'bg-[#FF5A36]/12 text-[#FF5A36]'
                      : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10'
                  }`}
                >
                  <Pin className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleTogglePref(activeConv.id, 'isMuted')}
                  aria-label={activePref?.isMuted ? 'Unmute conversation' : 'Mute conversation'}
                  className={`hidden sm:flex w-9 h-9 rounded-full items-center justify-center transition-colors cursor-pointer ${
                    activePref?.isMuted
                      ? 'bg-slate-900/10 dark:bg-white/12 text-slate-900 dark:text-white'
                      : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10'
                  }`}
                >
                  {activePref?.isMuted ? (
                    <BellOff className="w-4 h-4" />
                  ) : (
                    <BellRing className="w-4 h-4" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setHeaderMenuOpen((o) => !o)}
                  aria-label="Conversation options"
                  className="sm:hidden w-11 h-11 rounded-full flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
                >
                  <MoreHorizontal className="w-5 h-5" />
                </button>

                {headerMenuOpen && (
                  <div className="sm:hidden absolute right-0 top-12 z-30 w-48 rounded-2xl bg-white dark:bg-[#171E2E] border border-slate-900/10 dark:border-white/12 shadow-xl p-1.5 space-y-1">
                    <button
                      type="button"
                      onClick={() => {
                        setHeaderMenuOpen(false);
                        void handleTogglePref(activeConv.id, 'isPinned');
                      }}
                      className="w-full px-3 py-2.5 rounded-xl text-left text-xs font-medium flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-white/8"
                    >
                      <Pin className="w-3.5 h-3.5 text-[#FF5A36]" />
                      <span>{activePref?.isPinned ? 'Unpin chat' : 'Pin chat'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setHeaderMenuOpen(false);
                        void handleTogglePref(activeConv.id, 'isMuted');
                      }}
                      className="w-full px-3 py-2.5 rounded-xl text-left text-xs font-medium flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-white/8"
                    >
                      {activePref?.isMuted ? (
                        <BellRing className="w-3.5 h-3.5 text-[#1A63F5]" />
                      ) : (
                        <BellOff className="w-3.5 h-3.5 text-slate-500" />
                      )}
                      <span>{activePref?.isMuted ? 'Unmute alerts' : 'Mute alerts'}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Messages Scroll Region */}
            <div
              ref={scrollContainerRef}
              onScroll={handleThreadScroll}
              onClick={() => {
                setActiveActionMsgId(null);
                setHeaderMenuOpen(false);
              }}
              className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-3 sm:px-5 py-4 min-h-0"
            >
              {hasMoreOlder && oldestDoc && (
                <div className="text-center pb-4">
                  <button
                    type="button"
                    disabled={loadingOlder}
                    onClick={handleLoadOlder}
                    className="px-4 py-1.5 text-xs font-semibold rounded-full border border-slate-900/10 dark:border-white/10 bg-white/90 dark:bg-[#151D2F]/90 backdrop-blur-md text-slate-600 dark:text-slate-300 hover:border-[#1A63F5]/45 transition-colors cursor-pointer"
                  >
                    {loadingOlder ? 'Loading older messages...' : 'Load older messages'}
                  </button>
                </div>
              )}

              {timelineItems.length === 0 ? (
                <div className="py-16 text-center space-y-2.5">
                  {isGroupConv ? (
                    <div className="flex justify-center">
                      <GroupAvatar
                        groupName={activeConv.groupName || 'Group Chat'}
                        groupAvatarUrl={activeConv.groupAvatarUrl}
                        participants={activeGroupParticipants}
                        size="lg"
                      />
                    </div>
                  ) : (
                    <Avatar
                      src={peerProfile?.avatarUrl}
                      name={peerProfile?.displayName || 'Student'}
                      size="lg"
                      className="mx-auto"
                    />
                  )}
                  <p className="text-sm font-semibold text-[#121417] dark:text-white pt-1">
                    {isGroupConv
                      ? activeConv.groupName || 'Group Chat'
                      : peerProfile?.displayName || 'Your classmate'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {isGroupConv
                      ? `${activeConv.participantIds.length} classmates · swipe right on any message to reply.`
                      : 'Say hello — swipe right on any message to reply inline.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-1">
                  {timelineItems.map((item, idx) => {
                    const prevItem = idx > 0 ? timelineItems[idx - 1] : null;
                    const nextItem = idx < timelineItems.length - 1 ? timelineItems[idx + 1] : null;

                    const curDate = toDateObj(item.createdAt);
                    const prevDate = toDateObj(prevItem?.createdAt);
                    const nextDate = toDateObj(nextItem?.createdAt);

                    const showDateSep =
                      !prevItem ||
                      (curDate &&
                        prevDate &&
                        curDate.toDateString() !== prevDate.toDateString());

                    if (item.kind === 'call') {
                      const call = item.call;
                      const isOutgoing = call.callerId === profile.uid;
                      const isVideo = call.callType === 'video';
                      const expiresMs = call.expiresAt ? new Date(call.expiresAt).getTime() : 0;
                      const isExpiredRinging =
                        call.status === 'ringing' && expiresMs > 0 && expiresMs <= Date.now();
                      const isThisActiveCall = Boolean(activeCall && activeCall.callId === call.id);
                      const isLiveNow =
                        !isExpiredRinging &&
                        (isThisActiveCall ||
                          call.status === 'ringing' ||
                          call.status === 'connecting' ||
                          call.status === 'connected');

                      const answeredMs = call.answeredAt ? new Date(call.answeredAt).getTime() : 0;
                      const endedMs = call.endedAt ? new Date(call.endedAt).getTime() : 0;
                      const durationSec =
                        isThisActiveCall && activeCall?.phase === 'connected'
                          ? elapsedSeconds
                          : answeredMs > 0 && endedMs > answeredMs
                            ? Math.max(1, Math.round((endedMs - answeredMs) / 1000))
                            : 0;

                      const isMissedForCallee =
                        !isOutgoing && (call.status === 'missed' || isExpiredRinging);
                      const isUnansweredByPeer =
                        isOutgoing && (call.status === 'missed' || isExpiredRinging);

                      const clockTime = formatMessageClock(call.createdAt);
                      const callTitle = isLiveNow
                        ? isVideo
                          ? 'Video chat started'
                          : 'Audio call started'
                        : isMissedForCallee
                          ? isVideo
                            ? 'Missed video chat'
                            : 'Missed audio call'
                          : isVideo
                            ? 'Video chat'
                            : 'Audio call';

                      const callSubtitle = isLiveNow
                        ? isThisActiveCall && activeCall?.phase === 'connected'
                          ? `Active now · ${formatCallDurationCompact(elapsedSeconds)}`
                          : call.status === 'connected'
                            ? 'Active now'
                            : 'Ringing...'
                        : isMissedForCallee
                          ? clockTime
                          : isUnansweredByPeer
                            ? `No answer · ${clockTime}`
                            : call.status === 'declined'
                              ? `Declined · ${clockTime}`
                              : call.status === 'busy'
                                ? `Busy · ${clockTime}`
                                : durationSec > 0
                                  ? `${formatCallDurationCompact(durationSec)} · ${clockTime}`
                                  : clockTime;

                      const callerProfile = !isOutgoing
                        ? activeConv.participantProfiles?.[call.callerId] || peerProfile
                        : null;

                      return (
                        <React.Fragment key={item.id}>
                          {showDateSep && (
                            <div className="flex items-center justify-center py-3">
                              <span className="px-3 py-1 rounded-full bg-white/85 dark:bg-[#151D2F]/85 backdrop-blur-md border border-slate-900/[0.05] dark:border-white/[0.07] shadow-xs text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                {getDateSeparatorLabel(item.createdAt)}
                              </span>
                            </div>
                          )}

                          <div
                            className={`flex items-end gap-2 mt-3 ${
                              isOutgoing ? 'justify-end' : 'justify-start'
                            }`}
                          >
                            {!isOutgoing && (
                              <div className="w-7 shrink-0">
                                <Avatar
                                  src={callerProfile?.avatarUrl || call.callerAvatarUrl}
                                  name={callerProfile?.displayName || call.callerName}
                                  size="xs"
                                />
                              </div>
                            )}

                            <div
                              className={`flex items-center gap-3 px-3.5 py-2.5 rounded-[20px] border max-w-[300px] sm:max-w-[330px] shadow-[0_2px_10px_-4px_rgba(15,23,42,0.08)] transition-colors ${
                                isLiveNow
                                  ? 'bg-emerald-50/90 dark:bg-emerald-950/35 border-emerald-500/30 text-slate-950 dark:text-white'
                                  : isMissedForCallee
                                    ? 'bg-white dark:bg-[#161E30] border-rose-500/25 dark:border-rose-400/25 text-slate-950 dark:text-white'
                                    : 'bg-white dark:bg-[#161F31] border-slate-900/[0.07] dark:border-white/[0.09] text-slate-950 dark:text-white'
                              }`}
                            >
                              <div
                                className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                                  isLiveNow
                                    ? 'bg-emerald-500 text-white'
                                    : isMissedForCallee
                                      ? 'bg-rose-500/14 text-rose-600 dark:text-rose-400'
                                      : 'bg-slate-100 dark:bg-white/[0.09] text-slate-700 dark:text-slate-200'
                                }`}
                              >
                                {isLiveNow ? (
                                  isVideo ? (
                                    <Video className="w-4 h-4" />
                                  ) : (
                                    <Phone className="w-4 h-4" />
                                  )
                                ) : isMissedForCallee ? (
                                  isVideo ? (
                                    <VideoOff className="w-4 h-4" />
                                  ) : (
                                    <PhoneMissed className="w-4 h-4" />
                                  )
                                ) : isVideo ? (
                                  <Video className="w-4 h-4" />
                                ) : isOutgoing ? (
                                  <PhoneOutgoing className="w-4 h-4" />
                                ) : (
                                  <PhoneIncoming className="w-4 h-4" />
                                )}
                              </div>

                              <div className="min-w-0 flex-1">
                                <p className="text-[13.5px] font-semibold leading-tight truncate">
                                  {callTitle}
                                </p>
                                <p
                                  className={`mt-0.5 text-[11.5px] tabular-nums truncate ${
                                    isLiveNow
                                      ? 'text-emerald-700 dark:text-emerald-300 font-medium'
                                      : isMissedForCallee
                                        ? 'text-rose-600/85 dark:text-rose-300/90'
                                        : 'text-slate-500 dark:text-slate-400'
                                  }`}
                                >
                                  {callSubtitle}
                                </p>
                              </div>

                              {isThisActiveCall ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    hapticTap('light');
                                    setMinimized(false);
                                  }}
                                  className="min-h-[34px] px-3 rounded-full bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-semibold shrink-0 transition-colors cursor-pointer"
                                >
                                  Open
                                </button>
                              ) : (
                                !isLiveNow &&
                                !isGroupConv &&
                                peerId &&
                                !activeCall && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      hapticTap('medium');
                                      void startCall({
                                        conversationId: activeConv.id,
                                        peerId,
                                        peerName: peerProfile?.displayName || 'Student',
                                        peerAvatarUrl: peerProfile?.avatarUrl || '',
                                        callType: call.callType,
                                      });
                                    }}
                                    className="min-h-[34px] px-3 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.1] dark:hover:bg-white/[0.18] text-slate-900 dark:text-white text-xs font-semibold shrink-0 transition-colors cursor-pointer"
                                  >
                                    Call back
                                  </button>
                                )
                              )}
                            </div>
                          </div>
                        </React.Fragment>
                      );
                    }

                    const msg = item.msg;
                    const prev = prevItem?.kind === 'message' ? prevItem.msg : null;
                    const next = nextItem?.kind === 'message' ? nextItem.msg : null;

                    const isMine = msg.senderId === profile.uid;
                    const senderProfile = isMine
                      ? {
                          displayName: profile.displayName,
                          username: profile.username,
                          avatarUrl: profile.avatarUrl || '',
                        }
                      : activeConv.participantProfiles?.[msg.senderId] ||
                        peerProfile || {
                          displayName: 'Student',
                          username: 'student',
                          avatarUrl: '',
                        };
                    const senderName = senderProfile.displayName || 'Student';
                    const readByOthersCount = isMine
                      ? (msg.readBy || []).filter((id) => id !== profile.uid).length
                      : 0;
                    const isReadByPeer = isMine && readByOthersCount > 0;

                    const samePrevSender =
                      !showDateSep &&
                      prev?.senderId === msg.senderId &&
                      curDate &&
                      prevDate &&
                      curDate.getTime() - prevDate.getTime() < 5 * 60 * 1000;

                    const sameNextSender =
                      next?.senderId === msg.senderId &&
                      curDate &&
                      nextDate &&
                      nextDate.toDateString() === curDate.toDateString() &&
                      nextDate.getTime() - curDate.getTime() < 5 * 60 * 1000;

                    const bubbleRadii = isMine
                      ? `${samePrevSender ? 'rounded-tr-[6px]' : 'rounded-tr-[20px]'} ${
                          sameNextSender ? 'rounded-br-[6px]' : 'rounded-br-[5px]'
                        } rounded-l-[20px]`
                      : `${samePrevSender ? 'rounded-tl-[6px]' : 'rounded-tl-[20px]'} ${
                          sameNextSender ? 'rounded-bl-[6px]' : 'rounded-bl-[5px]'
                        } rounded-r-[20px]`;

                    const reactionEntries = Object.entries(msg.reactions || {});
                    const groupedReactions = reactionEntries.reduce<
                      Record<string, { count: number; mine: boolean }>
                    >((acc, [uid, emoji]) => {
                      if (!acc[emoji]) acc[emoji] = { count: 0, mine: false };
                      acc[emoji].count += 1;
                      if (uid === profile.uid) acc[emoji].mine = true;
                      return acc;
                    }, {});
                    const totalReactionCount = reactionEntries.length;
                    const topReactionEmojis = Object.entries(groupedReactions)
                      .sort((a, b) => b[1].count - a[1].count)
                      .slice(0, 3)
                      .map(([emoji]) => emoji);
                    const myReactionEmoji = msg.reactions?.[profile.uid];

                    const linkPreview =
                      !msg.isDeleted && msg.text ? extractFirstSafeUrl(msg.text) : null;
                    const arenaInvite = linkPreview ? parseArenaInviteLink(linkPreview.url) : null;
                    const flipInvite = linkPreview ? parseFlipChallengeUrl(linkPreview.url) : null;

                    const showActions = activeActionMsgId === msg.id;
                    const activeSwipeOffset =
                      swipeState?.msgId === msg.id ? swipeState.offset : 0;
                    const swipeProgress = Math.min(1, activeSwipeOffset / SWIPE_REPLY_THRESHOLD);
                    const swipeReady = activeSwipeOffset >= SWIPE_REPLY_THRESHOLD;
                    const isHighlighted = highlightedMsgId === msg.id;

                    return (
                      <React.Fragment key={item.id}>
                        {showDateSep && (
                          <div className="flex items-center justify-center py-3">
                            <span className="px-3 py-1 rounded-full bg-white/85 dark:bg-[#151D2F]/85 backdrop-blur-md border border-slate-900/[0.05] dark:border-white/[0.07] shadow-xs text-[11px] font-medium text-slate-500 dark:text-slate-400">
                              {getDateSeparatorLabel(msg.createdAt)}
                            </span>
                          </div>
                        )}

                        <div
                          data-msg-id={msg.id}
                          onTouchStart={(e) => handleMessageTouchStart(e, msg)}
                          onTouchMove={(e) => handleMessageTouchMove(e, msg)}
                          onTouchEnd={() => handleMessageTouchEnd(msg, senderName)}
                          onTouchCancel={() => {
                            clearLongPressTimer();
                            swipeGestureRef.current = null;
                            setSwipeState(null);
                          }}
                          className={`group relative flex flex-col rounded-2xl transition-colors ${
                            isMine ? 'items-end' : 'items-start'
                          } ${samePrevSender ? 'mt-0.5' : 'mt-3'} ${
                            totalReactionCount > 0 ? 'mb-1.5' : ''
                          } ${isHighlighted ? 'bg-[#FF5A36]/12 py-1 -mx-1.5 px-1.5' : ''}`}
                        >
                          {/* Instagram-Style Right-Swipe Reply Indicator */}
                          {activeSwipeOffset > 4 && (
                            <div
                              aria-hidden="true"
                              style={{
                                opacity: swipeProgress,
                                transform: `translateY(-50%) scale(${0.7 + swipeProgress * 0.4})`,
                              }}
                              className={`pointer-events-none absolute left-1 top-1/2 z-10 w-8 h-8 rounded-full flex items-center justify-center shadow-md transition-colors ${
                                swipeReady
                                  ? 'bg-[#FF5A36] text-white'
                                  : 'bg-white dark:bg-[#1B2436] text-slate-500 dark:text-slate-300 border border-slate-900/10 dark:border-white/12'
                              }`}
                            >
                              <CornerUpLeft className="w-4 h-4" />
                            </div>
                          )}

                          {/* Group Sender Name above first bubble of each sender's burst */}
                          {isGroupConv && !isMine && !samePrevSender && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenProfile(msg.senderId);
                              }}
                              className={`pl-9 mb-0.5 text-[11px] font-semibold hover:underline cursor-pointer ${getSenderNameTint(
                                msg.senderId,
                              )}`}
                            >
                              {senderName}
                            </button>
                          )}

                          <div
                            style={{
                              transform:
                                activeSwipeOffset > 0
                                  ? `translate3d(${activeSwipeOffset}px, 0, 0)`
                                  : undefined,
                            }}
                            className={`relative flex items-end gap-2 max-w-[88%] sm:max-w-[74%] ${
                              activeSwipeOffset > 0
                                ? ''
                                : 'transition-transform duration-200 ease-out'
                            } ${isMine ? 'flex-row-reverse' : 'flex-row'}`}
                          >
                            {/* Small sender avatar on last bubble in a group */}
                            {!isMine && (
                              <div className="w-7 shrink-0">
                                {!sameNextSender && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onOpenProfile(msg.senderId);
                                    }}
                                    aria-label={`Open ${senderName}'s profile`}
                                    className="block cursor-pointer"
                                  >
                                    <Avatar
                                      src={senderProfile.avatarUrl}
                                      name={senderName}
                                      size="xs"
                                    />
                                  </button>
                                )}
                              </div>
                            )}

                            <div className="min-w-0 flex flex-col">
                              {editingMsgId === msg.id ? (
                                <form
                                  onSubmit={(e) => {
                                    e.preventDefault();
                                    void handleSaveEdit(msg.id);
                                  }}
                                  className="flex items-center gap-1.5 bg-white dark:bg-[#161E2E] border border-[#1A63F5] rounded-2xl p-2 shadow-sm"
                                >
                                  <input
                                    type="text"
                                    value={editingText}
                                    onChange={(e) => setEditingText(e.target.value)}
                                    autoFocus
                                    className="min-w-0 flex-1 w-full bg-transparent text-[16px] sm:text-sm text-slate-950 dark:text-white focus:outline-none px-1.5"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingMsgId(null);
                                      setEditingText('');
                                    }}
                                    className="px-2 py-1 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="submit"
                                    disabled={savingEdit || !editingText.trim()}
                                    className="px-3 py-1 rounded-full bg-[#1A63F5] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                                  >
                                    Save
                                  </button>
                                </form>
                              ) : (
                                <div
                                  onClick={(e) => handleMessageBubbleTap(msg, e)}
                                  onMouseDown={(e) => handleMessageMouseDown(e, msg)}
                                  onMouseUp={clearLongPressTimer}
                                  onMouseLeave={clearLongPressTimer}
                                  onContextMenu={(e) => {
                                    if (msg.isDeleted || msg.pending || editingMsgId === msg.id) return;
                                    const selectedText = window.getSelection()?.toString();
                                    if (selectedText && selectedText.trim().length > 0) return;
                                    e.preventDefault();
                                    clearLongPressTimer();
                                    triggerLongPressOverlay(msg.id);
                                  }}
                                  className={`px-3.5 py-2.5 text-[14.5px] sm:text-sm space-y-2 break-words transition-all select-none sm:select-text nav-no-callout ${bubbleRadii} ${
                                    msg.isDeleted
                                      ? 'bg-transparent border border-dashed border-slate-300 dark:border-slate-700 text-slate-400 italic'
                                      : isMine
                                        ? 'campus-msg-sent text-white'
                                        : 'bg-white dark:bg-[#161F31] text-slate-950 dark:text-slate-100 border border-slate-900/[0.06] dark:border-white/[0.08] shadow-[0_2px_8px_-4px_rgba(15,23,42,0.08)]'
                                  }`}
                                >
                                  {msg.isDeleted ? (
                                    <p className="text-xs">This message was deleted</p>
                                  ) : (
                                    <>
                                      {/* Quoted Reply Context (clean tinted inset card — tap to jump) */}
                                      {msg.replyToText && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            if (msg.replyToId) jumpToMessage(msg.replyToId);
                                          }}
                                          className={`w-full text-left px-2.5 py-1.5 rounded-xl text-xs transition-opacity hover:opacity-90 cursor-pointer flex items-start gap-2 ${
                                            isMine
                                              ? 'bg-black/18 text-white/95'
                                              : 'bg-slate-100/90 dark:bg-white/[0.06] text-slate-600 dark:text-slate-300'
                                          }`}
                                        >
                                          <CornerUpLeft
                                            className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${
                                              isMine ? 'text-white/75' : 'text-[#FF5A36]'
                                            }`}
                                          />
                                          <div className="min-w-0 flex-1">
                                            {msg.replyToSenderName && (
                                              <p className="font-semibold text-[11px] opacity-90 truncate">
                                                {msg.replyToSenderName}
                                              </p>
                                            )}
                                            <p className="line-clamp-2 opacity-85">
                                              {msg.replyToText}
                                            </p>
                                          </div>
                                        </button>
                                      )}

                                      {/* Image Attachment (opens full-screen ImageLightbox) */}
                                      {msg.imageUrl && isSafeUrl(msg.imageUrl) && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setLightboxImage({
                                              url: msg.imageUrl!,
                                              caption: msg.text || undefined,
                                            });
                                          }}
                                          className="block rounded-xl overflow-hidden focus:outline-none cursor-zoom-in"
                                        >
                                          <img
                                            src={msg.imageUrl}
                                            alt="Shared photo"
                                            loading="lazy"
                                            referrerPolicy="no-referrer"
                                            className="rounded-xl max-h-64 w-auto object-cover"
                                          />
                                        </button>
                                      )}

                                      {/* File Attachment Card */}
                                      {msg.fileUrl && isSafeUrl(msg.fileUrl) && (
                                        <a
                                          href={msg.fileUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          onClick={(e) => e.stopPropagation()}
                                          className={`flex items-center gap-2.5 p-2.5 rounded-xl border transition-colors ${
                                            isMine
                                              ? 'bg-white/14 border-white/20 hover:bg-white/20 text-white'
                                              : 'bg-slate-50 dark:bg-[#101827] border-slate-900/10 dark:border-white/10 hover:border-[#1A63F5]/40 text-slate-950 dark:text-white'
                                          }`}
                                        >
                                          <div
                                            className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                                              isMine
                                                ? 'bg-white/18'
                                                : 'bg-[#1A63F5]/10 dark:bg-blue-500/15 text-[#1A63F5] dark:text-blue-400'
                                            }`}
                                          >
                                            <FileText className="w-4 h-4" />
                                          </div>
                                          <div className="min-w-0 flex-1">
                                            <p className="text-xs font-semibold truncate">
                                              {msg.fileName || 'Attachment'}
                                            </p>
                                            {msg.fileSize ? (
                                              <p className="text-[11px] opacity-75">
                                                {formatFileSize(msg.fileSize)}
                                              </p>
                                            ) : null}
                                          </div>
                                          <Download className="w-4 h-4 shrink-0 opacity-80" />
                                        </a>
                                      )}

                                      {/* Message Text with Safe Links & @Mentions */}
                                      {msg.text && (
                                        <p className="whitespace-pre-wrap break-words leading-relaxed">
                                          <MentionText
                                            text={msg.text}
                                            mentions={msg.mentions}
                                            onOpenProfile={onOpenProfile}
                                            linkifyUrls
                                            variant={isMine ? 'inverted' : 'default'}
                                          />
                                        </p>
                                      )}

                                      {/* Safe Link Preview or 1-Tap Game Invite Card */}
                                      {flipInvite && onJoinFlipChallenge ? (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            hapticTap('medium');
                                            onJoinFlipChallenge({
                                              gameId: flipInvite.gameId,
                                              roomCode: flipInvite.roomCode,
                                              challengerName: flipInvite.challengerName,
                                              targetScore: flipInvite.targetScore,
                                            });
                                          }}
                                          className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl border text-left text-xs transition-all active:scale-[0.98] cursor-pointer ${
                                            isMine
                                              ? 'bg-black/22 border-white/25 hover:bg-black/32 text-white'
                                              : 'bg-gradient-to-r from-[#FFF3EE] to-[#EEF2FF] dark:from-[#2B1510] dark:to-[#131830] border-[#FF5C35]/35 hover:border-[#FF5C35]/60 text-[#0F172A] dark:text-white'
                                          }`}
                                        >
                                          <div className="flex items-center gap-2.5 min-w-0">
                                            <span className="w-8 h-8 rounded-lg bg-[#FF5C35] text-white flex items-center justify-center shrink-0 shadow-xs">
                                              <Swords className="w-4 h-4" />
                                            </span>
                                            <div className="min-w-0">
                                              <p className="font-bold truncate">
                                                {flipInvite.gameTitle}
                                              </p>
                                              <p className="text-[11px] opacity-80 font-mono truncate">
                                                {flipInvite.targetScore
                                                  ? `Beat ${flipInvite.targetScore}${flipInvite.unitLabel} · Room ${flipInvite.roomCode}`
                                                  : `Live 1v1 · Room ${flipInvite.roomCode}`}
                                              </p>
                                            </div>
                                          </div>
                                          <span className="px-2.5 py-1 rounded-lg bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] text-[11px] font-bold shrink-0">
                                            Play
                                          </span>
                                        </button>
                                      ) : arenaInvite && onJoinArenaRoom ? (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            hapticTap('medium');
                                            onJoinArenaRoom(arenaInvite.mode, arenaInvite.room);
                                          }}
                                          className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl border text-left text-xs transition-all active:scale-[0.98] cursor-pointer ${
                                            isMine
                                              ? 'bg-black/20 border-white/25 hover:bg-black/30 text-white'
                                              : 'bg-gradient-to-r from-[#FFF3EE] to-[#EEF2FF] dark:from-[#2A1713] dark:to-[#171C33] border-[#FF5C35]/30 hover:border-indigo-500/45 text-[#0F172A] dark:text-white'
                                          }`}
                                        >
                                          <div className="flex items-center gap-2.5 min-w-0">
                                            <span className="w-8 h-8 rounded-lg campus-brand-gradient text-white flex items-center justify-center shrink-0 shadow-xs">
                                              <Gamepad2 className="w-4 h-4" />
                                            </span>
                                            <div className="min-w-0">
                                              <p className="font-bold truncate">{arenaInvite.label}</p>
                                              <p className="text-[11px] opacity-80 font-mono truncate">
                                                Room {arenaInvite.room} · Tap to join
                                              </p>
                                            </div>
                                          </div>
                                          <span className="px-2.5 py-1 rounded-lg bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] text-[11px] font-bold shrink-0">
                                            Join
                                          </span>
                                        </button>
                                      ) : (
                                        linkPreview && (
                                          <a
                                            href={linkPreview.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            onClick={(e) => e.stopPropagation()}
                                            className={`flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl border text-xs transition-colors ${
                                              isMine
                                                ? 'bg-black/16 border-white/20 hover:bg-black/25 text-white'
                                                : 'bg-slate-50 dark:bg-[#101827] border-slate-900/10 dark:border-white/10 hover:border-[#1A63F5]/40 text-slate-950 dark:text-white'
                                            }`}
                                          >
                                            <div className="min-w-0">
                                              <p className="font-semibold truncate">
                                                {linkPreview.host}
                                              </p>
                                              {linkPreview.path && (
                                                <p className="text-[11px] opacity-75 truncate">
                                                  {linkPreview.path}
                                                </p>
                                              )}
                                            </div>
                                            <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-80" />
                                          </a>
                                        )
                                      )}
                                    </>
                                  )}
                                </div>
                              )}

                              {/* Facebook Messenger Unified Reaction Badge Pill (click to see who reacted) */}
                              {!msg.isDeleted && totalReactionCount > 0 && (
                                <div
                                  className={`flex -mt-2 px-1.5 z-10 ${
                                    isMine ? 'justify-end' : 'justify-start'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      hapticTap('light');
                                      setActiveActionMsgId(null);
                                      setReactionDetailsMsgId(msg.id);
                                    }}
                                    aria-label={`View ${totalReactionCount} reaction${totalReactionCount === 1 ? '' : 's'}`}
                                    title="View reactions"
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[13px] leading-none shadow-sm ring-2 ring-[#F4F6FA] dark:ring-[#090D16] transition-transform hover:scale-105 active:scale-95 cursor-pointer ${
                                      myReactionEmoji
                                        ? 'bg-white dark:bg-[#1C273D] border border-[#1A63F5]/35 text-slate-800 dark:text-white'
                                        : 'bg-white dark:bg-[#182134] border border-slate-900/10 dark:border-white/12 text-slate-700 dark:text-slate-200'
                                    }`}
                                  >
                                    <span className="inline-flex items-center -space-x-0.5">
                                      {topReactionEmojis.map((emoji) => (
                                        <span key={emoji} className="leading-none">
                                          {emoji}
                                        </span>
                                      ))}
                                    </span>
                                    {totalReactionCount > 1 && (
                                      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums pl-0.5">
                                        {totalReactionCount}
                                      </span>
                                    )}
                                  </button>
                                </div>
                              )}
                            </div>

                            {/* Desktop Hover Action Bar (React, Reply, Edit, Delete) */}
                            {!msg.isDeleted && !msg.pending && editingMsgId !== msg.id && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className={`hidden sm:flex items-center gap-0.5 shrink-0 transition-opacity ${
                                  showActions
                                    ? 'opacity-100'
                                    : 'opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    setActiveActionMsgId((prevId) =>
                                      prevId === msg.id ? null : msg.id,
                                    )
                                  }
                                  aria-label="React to message"
                                  title="React"
                                  className="w-7 h-7 rounded-full bg-white dark:bg-[#171F31] border border-slate-900/10 dark:border-white/10 flex items-center justify-center text-slate-500 hover:text-[#1A63F5] cursor-pointer shadow-xs"
                                >
                                  <Smile className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => triggerReplyForMessage(msg, senderName)}
                                  aria-label="Reply to message"
                                  title="Reply"
                                  className="w-7 h-7 rounded-full bg-white dark:bg-[#171F31] border border-slate-900/10 dark:border-white/10 flex items-center justify-center text-slate-500 hover:text-[#1A63F5] cursor-pointer shadow-xs"
                                >
                                  <CornerUpLeft className="w-3.5 h-3.5" />
                                </button>
                                {isMine && msg.text && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingMsgId(msg.id);
                                      setEditingText(msg.text);
                                      setActiveActionMsgId(null);
                                    }}
                                    aria-label="Edit message"
                                    title="Edit"
                                    className="w-7 h-7 rounded-full bg-white dark:bg-[#171F31] border border-slate-900/10 dark:border-white/10 flex items-center justify-center text-slate-500 hover:text-slate-950 dark:hover:text-white cursor-pointer shadow-xs"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                {isMine && (
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteMessage(msg.id)}
                                    aria-label="Delete message"
                                    title="Unsend"
                                    className="w-7 h-7 rounded-full bg-white dark:bg-[#171F31] border border-slate-900/10 dark:border-white/10 flex items-center justify-center text-slate-500 hover:text-rose-600 cursor-pointer shadow-xs"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            )}
                          </div>

                          {/* Facebook Messenger Floating Quick-Reaction Pill (Desktop Smile Click) */}
                          {showActions && !msg.isDeleted && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className={`relative mt-1.5 z-20 ${isMine ? 'mr-1' : 'ml-9'}`}
                            >
                              {hoveredReactionLabel && (
                                <div className="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-slate-950/90 text-white text-[10.5px] font-semibold whitespace-nowrap shadow-md">
                                  {hoveredReactionLabel}
                                </div>
                              )}
                              <div className="flex items-center gap-0.5 px-1.5 py-1 rounded-full bg-white dark:bg-[#1A2234] border border-slate-900/10 dark:border-white/14 shadow-xl campus-reaction-bar-enter">
                                {MESSENGER_QUICK_REACTIONS.map((item, rIdx) => {
                                  const selected = myReactionEmoji === item.emoji;
                                  return (
                                    <button
                                      key={item.emoji}
                                      type="button"
                                      style={{ animationDelay: `${rIdx * 24}ms` }}
                                      onMouseEnter={() => setHoveredReactionLabel(item.label)}
                                      onMouseLeave={() => setHoveredReactionLabel(null)}
                                      onClick={() => {
                                        setHoveredReactionLabel(null);
                                        void handleReact(msg, item.emoji);
                                      }}
                                      aria-label={item.label}
                                      className={`w-9 h-9 rounded-full text-[21px] leading-none flex items-center justify-center transition-transform duration-150 hover:scale-[1.3] hover:-translate-y-1 active:scale-95 cursor-pointer campus-reaction-emoji-pop ${
                                        selected
                                          ? 'bg-[#1A63F5]/14 dark:bg-blue-500/25 ring-2 ring-[#1A63F5]/50'
                                          : ''
                                      }`}
                                    >
                                      {item.emoji}
                                    </button>
                                  );
                                })}
                                <button
                                  type="button"
                                  onMouseEnter={() => setHoveredReactionLabel('More reactions')}
                                  onMouseLeave={() => setHoveredReactionLabel(null)}
                                  onClick={() => {
                                    setHoveredReactionLabel(null);
                                    setActiveActionMsgId(null);
                                    setMoreReactionsMsgId(msg.id);
                                  }}
                                  aria-label="More reactions"
                                  className="w-8 h-8 ml-0.5 rounded-full bg-slate-100 dark:bg-white/[0.1] hover:bg-slate-200 dark:hover:bg-white/[0.18] text-slate-600 dark:text-slate-200 flex items-center justify-center transition-transform hover:scale-110 active:scale-95 cursor-pointer"
                                >
                                  <Plus className="w-4 h-4 stroke-[2.3]" />
                                </button>
                              </div>
                            </div>
                          )}

                          {/* Timestamp, Edited Flag & Read Receipt (only on last in group or failed) */}
                          {(!sameNextSender || msg.failed || msg.pending) && (
                            <div
                              className={`flex items-center gap-1.5 mt-1 text-[10.5px] text-slate-400 ${
                                isMine ? 'pr-1' : 'pl-9'
                              }`}
                            >
                              {msg.failed ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void dispatchMessage(
                                      msg.id,
                                      {
                                        text: msg.text,
                                        imageUrl: msg.imageUrl,
                                        file: msg.fileUrl
                                          ? {
                                              url: msg.fileUrl,
                                              name: msg.fileName || 'File',
                                              size: msg.fileSize || 0,
                                              type: msg.fileType || '',
                                            }
                                          : null,
                                        reply: msg.replyToText
                                          ? {
                                              id: msg.replyToId || '',
                                              text: msg.replyToText,
                                              senderName: msg.replyToSenderName || '',
                                            }
                                          : null,
                                      },
                                      true,
                                    )
                                  }
                                  className="text-rose-600 dark:text-rose-400 flex items-center gap-1 font-semibold hover:underline cursor-pointer"
                                >
                                  <AlertCircle className="w-3 h-3" />
                                  <span>Failed · Tap to retry</span>
                                  <RotateCcw className="w-3 h-3" />
                                </button>
                              ) : (
                                <>
                                  <span className="tabular-nums">
                                    {msg.pending ? 'Sending...' : formatMessageClock(msg.createdAt)}
                                  </span>
                                  {msg.isEdited && !msg.isDeleted && <span>· Edited</span>}
                                  {isMine && !msg.pending && (
                                    <span
                                      title={
                                        isReadByPeer
                                          ? isGroupConv
                                            ? `Seen by ${readByOthersCount}`
                                            : 'Read'
                                          : 'Delivered'
                                      }
                                    >
                                      {isReadByPeer ? (
                                        <CheckCheck className="w-3.5 h-3.5 text-[#1A63F5] dark:text-blue-400" />
                                      ) : (
                                        <Check className="w-3.5 h-3.5" />
                                      )}
                                    </span>
                                  )}
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      </React.Fragment>
                    );
                  })}

                  {/* Live Typing Indicator Bubble */}
                  {peerTypingName && (
                    <div className="flex items-end gap-2 pt-3">
                      {!isGroupConv && (
                        <Avatar
                          src={peerProfile?.avatarUrl}
                          name={peerProfile?.displayName || 'Student'}
                          size="xs"
                        />
                      )}
                      <div className="px-3.5 py-2.5 rounded-[20px] rounded-bl-[5px] bg-white dark:bg-[#172033] border border-slate-900/[0.06] dark:border-white/[0.08] shadow-xs flex items-center gap-1.5">
                        {isGroupConv && (
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-1">
                            {peerTypingName.split(' ')[0]}
                          </span>
                        )}
                        <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce [animation-delay:0ms]" />
                        <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce [animation-delay:120ms]" />
                        <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce [animation-delay:240ms]" />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Floating Scroll-to-Latest Jump Button */}
            {showScrollBottom && (
              <button
                type="button"
                onClick={scrollToLatest}
                aria-label="Scroll to latest messages"
                className="absolute right-4 sm:right-6 bottom-[84px] z-20 w-10 h-10 rounded-full bg-white/95 dark:bg-[#182236]/95 backdrop-blur-xl border border-slate-900/10 dark:border-white/14 shadow-lg text-slate-700 dark:text-slate-100 hover:text-[#1A63F5] dark:hover:text-blue-400 flex items-center justify-center transition-all active:scale-95 cursor-pointer"
              >
                <ChevronDown className="w-5 h-5" />
              </button>
            )}

            {/* Mobile Keyboard-Safe Floating Glass Message Composer */}
            <form
              onSubmit={handleSend}
              className="px-2.5 sm:px-4 pt-2 pb-2.5 border-t border-slate-900/[0.06] dark:border-white/[0.08] bg-white/90 dark:bg-[#0F1523]/92 backdrop-blur-2xl shrink-0 space-y-2 z-10"
              style={{ paddingBottom: 'max(0.65rem, env(safe-area-inset-bottom, 0px))' }}
            >
              {/* Reply Banner Preview (clean tinted surface without accent border stripe) */}
              {replyTo && (
                <div className="flex items-center justify-between gap-2.5 px-3 py-2 rounded-2xl bg-slate-100/90 dark:bg-white/[0.06] border border-slate-900/[0.05] dark:border-white/[0.07]">
                  <div className="flex items-start gap-2 min-w-0">
                    <CornerUpLeft className="w-3.5 h-3.5 text-[#FF5A36] mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-[#FF5A36] truncate">
                        Replying to {replyTo.senderName}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-300 truncate">
                        {replyTo.text}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyTo(null)}
                    aria-label="Cancel reply"
                    className="w-9 h-9 sm:w-7 sm:h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 dark:hover:bg-white/10 dark:hover:text-white shrink-0 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Attachment & Upload Preview */}
              {(pendingImageUrl || pendingFile || uploadingLabel) && (
                <div className="flex flex-wrap items-center gap-2">
                  {uploadingLabel && (
                    <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#1A63F5]/10 dark:bg-blue-500/15 text-[#1A63F5] dark:text-blue-400 text-xs font-medium">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>{uploadingLabel}</span>
                    </div>
                  )}
                  {pendingImageUrl && isSafeUrl(pendingImageUrl) && (
                    <div className="relative inline-block">
                      <img
                        src={pendingImageUrl}
                        alt="Pending upload"
                        className="h-16 w-16 rounded-2xl object-cover border border-slate-900/10 dark:border-white/10"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const removed = pendingImageUrl;
                          setPendingImageUrl('');
                          if (removed) void cleanupDiscardedMediaUrl(removed);
                        }}
                        aria-label="Remove photo"
                        className="absolute -top-2 -right-2 w-7 h-7 sm:w-5 sm:h-5 rounded-full bg-slate-900 text-white flex items-center justify-center shadow-sm cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                      </button>
                    </div>
                  )}
                  {pendingFile && (
                    <div className="inline-flex items-center gap-2 pl-3 pr-1.5 py-1.5 rounded-2xl bg-slate-100 dark:bg-white/[0.07] border border-slate-900/8 dark:border-white/10 text-xs">
                      <FileText className="w-4 h-4 text-[#1A63F5] shrink-0" />
                      <span className="max-w-[160px] truncate font-medium">
                        {pendingFile.name}
                      </span>
                      <span className="text-[10px] text-slate-400">
                        {formatFileSize(pendingFile.size)}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const removed = pendingFile?.url || '';
                          setPendingFile(null);
                          if (removed) void cleanupDiscardedMediaUrl(removed);
                        }}
                        aria-label="Remove file"
                        className="min-w-[32px] min-h-[32px] rounded-full flex items-center justify-center text-slate-400 hover:text-rose-500 cursor-pointer"
                      >
                        <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              )}

              {mediaError && <p className="text-xs text-rose-600 dark:text-rose-400">{mediaError}</p>}

              {/* Quick Emoji Picker Drawer */}
              {emojiOpen && (
                <div className="p-2 rounded-2xl bg-slate-100/90 dark:bg-[#151D2F] border border-slate-900/6 dark:border-white/10 grid grid-cols-8 gap-1">
                  {COMPOSER_EMOJIS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => {
                        hapticTap('light');
                        setDraft((prev) => `${prev}${emoji}`);
                        textareaRef.current?.focus();
                      }}
                      className="h-9 rounded-xl hover:bg-white dark:hover:bg-white/10 text-lg flex items-center justify-center transition-transform active:scale-90 cursor-pointer"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              )}

              {/* Sculpted Native Pill Composer Bar */}
              <div className="flex items-end gap-1.5 sm:gap-2">
                <div className="flex-1 min-w-0 relative flex items-end gap-1 px-1.5 py-1 rounded-[26px] border border-slate-900/[0.09] dark:border-white/[0.11] bg-slate-100/80 dark:bg-[#141C2E] focus-within:bg-white dark:focus-within:bg-[#172136] focus-within:border-[#1A63F5]/45 focus-within:ring-2 focus-within:ring-[#1A63F5]/15 transition-all">
                  <button
                    type="button"
                    onClick={() => {
                      hapticTap('light');
                      setEmojiOpen((o) => !o);
                    }}
                    aria-label="Toggle emoji picker"
                    className={`w-10 h-10 sm:w-9 sm:h-9 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                      emojiOpen
                        ? 'bg-[#1A63F5]/12 text-[#1A63F5] dark:text-blue-400'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-white'
                    }`}
                  >
                    <Smile className="w-5 h-5" />
                  </button>

                  <textarea
                    ref={(el) => {
                      textareaRef.current = el;
                      msgMention.inputRef.current = el;
                    }}
                    rows={1}
                    value={draft}
                    onChange={(e) => {
                      msgMention.handleChange(e);
                      broadcastTyping(e.target.value.trim().length > 0);
                      e.target.style.height = 'auto';
                      e.target.style.height = `${Math.min(e.target.scrollHeight, 116)}px`;
                    }}
                    onClick={msgMention.handleSelectOrClick}
                    onKeyUp={msgMention.handleSelectOrClick}
                    onKeyDown={(e) => {
                      if (msgMention.handleKeyDown(e)) return;
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleSend(e);
                      }
                    }}
                    placeholder={
                      isGroupConv
                        ? 'Message the group...'
                        : 'Message...'
                    }
                    className="w-full min-h-[40px] sm:min-h-[36px] max-h-[116px] py-2 px-1 text-[16px] sm:text-sm bg-transparent text-slate-950 dark:text-white placeholder:text-slate-400 resize-none focus:outline-none leading-snug"
                  />

                  <div className="flex items-center shrink-0">
                    <label
                      aria-label="Upload photo"
                      title="Send photo"
                      className="w-10 h-10 sm:w-9 sm:h-9 rounded-full flex items-center justify-center text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                    >
                      <ImageIcon className="w-5 h-5" />
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        disabled={Boolean(uploadingLabel)}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (file) void handleImageUpload(file);
                        }}
                      />
                    </label>

                    <label
                      aria-label="Attach file"
                      title="Attach file (PDF, notes, zip)"
                      className="w-10 h-10 sm:w-9 sm:h-9 rounded-full flex items-center justify-center text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                    >
                      <Paperclip className="w-[18px] h-[18px]" />
                      <input
                        type="file"
                        accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.md,.csv,.zip,image/*"
                        className="hidden"
                        disabled={Boolean(uploadingLabel)}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (file) void handleFileUpload(file);
                        }}
                      />
                    </label>
                  </div>

                  <MentionAutocomplete
                    range={msgMention.range}
                    currentUid={profile.uid}
                    blockedIds={privateSettings?.blockedUserIds}
                    priorityUsers={priorityMentionUsers}
                    placement="top"
                    selectedIndex={msgMention.selectedIndex}
                    onSelectIndexChange={msgMention.setSelectedIndex}
                    onCandidatesChange={msgMention.setCandidates}
                    onSelect={msgMention.pickCandidate}
                  />
                </div>

                <button
                  type="submit"
                  disabled={
                    Boolean(uploadingLabel) ||
                    (!draft.trim() && !pendingImageUrl.trim() && !pendingFile)
                  }
                  aria-label="Send message"
                  className="w-11 h-11 rounded-full campus-btn-primary flex items-center justify-center shrink-0 disabled:opacity-40 active:scale-95 transition-all cursor-pointer"
                >
                  <Send className="w-4 h-4 translate-x-[0.5px]" />
                </button>
              </div>
            </form>
          </>
        )}
      </section>

      {/* Full-Screen Portal Image Lightbox for Shared Photos */}
      {lightboxImage && (
        <ImageLightbox
          images={[lightboxImage.url]}
          caption={lightboxImage.caption}
          onClose={() => setLightboxImage(null)}
        />
      )}

      {/* New Chat Picker Modal (Portal so it never clips) */}
      {newChatOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Start a direct message"
            onClick={() => setNewChatOpen(false)}
            className="fixed inset-0 z-[95] h-[100dvh] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-md bg-white dark:bg-[#111827] border border-slate-900/10 dark:border-white/12 rounded-t-[28px] sm:rounded-[30px] p-5 pb-sheet-safe sm:pb-5 space-y-4 max-h-[88dvh] flex flex-col overscroll-contain-sheet animate-sheet-up"
            >
              <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto -mt-1 shrink-0" />
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-base font-bold text-slate-950 dark:text-white">
                  New direct message
                </h3>
                <button
                  type="button"
                  onClick={() => setNewChatOpen(false)}
                  aria-label="Close new message dialog"
                  className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] rounded-full flex items-center justify-center hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => void openCreateGroupModal()}
                className="w-full p-3 rounded-2xl bg-[#FF5A36]/[0.08] dark:bg-[#FF5A36]/[0.14] border border-[#FF5A36]/20 hover:border-[#FF5A36]/45 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-full campus-btn-warm text-white flex items-center justify-center shrink-0">
                    <Users className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-950 dark:text-white">
                      Create a group chat
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300 truncate">
                      Chat with multiple classmates together
                    </p>
                  </div>
                </div>
                <span className="text-xs font-semibold text-[#E54522] dark:text-[#FF8566] shrink-0">
                  Start
                </span>
              </button>

              <input
                type="search"
                value={directoryFilter}
                onChange={(e) => setDirectoryFilter(e.target.value)}
                placeholder="Find a student by name or @handle..."
                className="w-full min-h-[44px] px-4 py-2 text-[16px] sm:text-sm rounded-full border border-slate-900/10 dark:border-white/12 bg-slate-100/80 dark:bg-[#0B101D] text-slate-950 dark:text-white focus:outline-none focus:border-[#1A63F5]"
              />
              {chatError && <p className="text-xs text-rose-600">{chatError}</p>}
              <div className="flex-1 overflow-y-auto space-y-1 min-h-0">
                {directory
                  .filter((u) => {
                    const q = directoryFilter.toLowerCase();
                    return (
                      !q ||
                      u.displayName.toLowerCase().includes(q) ||
                      u.username.toLowerCase().includes(q)
                    );
                  })
                  .map((u) => (
                    <button
                      key={u.uid}
                      type="button"
                      onClick={async () => {
                        setChatError(null);
                        try {
                          const convId = await ensureConversation(profile, u);
                          setNewChatOpen(false);
                          onSelectConversation(convId);
                        } catch (err) {
                          setChatError(
                            err instanceof Error ? err.message : 'Unable to start conversation.',
                          );
                        }
                      }}
                      className="w-full p-2.5 rounded-2xl hover:bg-slate-100/90 dark:hover:bg-white/[0.06] flex items-center gap-3 text-left transition-colors cursor-pointer"
                    >
                      <div className="relative shrink-0">
                        <Avatar src={u.avatarUrl} name={u.displayName} size="sm" />
                        {onlineUserIds.has(u.uid) && (
                          <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#111827]" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-950 dark:text-white truncate">
                          {u.displayName}
                        </p>
                        <p className="text-xs text-slate-500 truncate">
                          @{u.username}
                          {u.college ? ` · ${u.college}` : ''}
                        </p>
                      </div>
                    </button>
                  ))}
                {directory.length === 0 && (
                  <p className="text-xs text-slate-500 py-6 text-center">
                    No other student accounts found yet. Invite classmates to join Campusly and
                    start chatting.
                  </p>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* Create Group Chat Modal */}
      <CreateGroupModal
        open={createGroupOpen}
        onClose={() => setCreateGroupOpen(false)}
        profile={profile}
        directory={directory}
        onlineUserIds={onlineUserIds}
        onCreated={(convId) => onSelectConversation(convId)}
      />

      {/* Facebook Messenger Long-Press Reactions & Actions Focus Overlay */}
      <MessageLongPressOverlay
        message={longPressMessage}
        senderName={
          longPressMessage ? resolveReactorProfile(longPressMessage.senderId).displayName : ''
        }
        isMine={Boolean(longPressMessage && longPressMessage.senderId === profile.uid)}
        currentUserReaction={longPressMessage?.reactions?.[profile.uid]}
        onReact={(emoji) => {
          if (longPressMessage) void handleReact(longPressMessage, emoji);
        }}
        onOpenMoreReactions={() => {
          if (!longPressMessage) return;
          const targetId = longPressMessage.id;
          setLongPressMsgId(null);
          setMoreReactionsMsgId(targetId);
        }}
        onReply={() => {
          if (!longPressMessage) return;
          triggerReplyForMessage(
            longPressMessage,
            resolveReactorProfile(longPressMessage.senderId).displayName,
          );
        }}
        onCopy={() => {
          if (longPressMessage?.text && navigator.clipboard?.writeText) {
            void navigator.clipboard.writeText(longPressMessage.text).catch(() => {});
          }
        }}
        onEdit={() => {
          if (!longPressMessage) return;
          setEditingMsgId(longPressMessage.id);
          setEditingText(longPressMessage.text);
        }}
        onDelete={() => {
          if (longPressMessage) void handleDeleteMessage(longPressMessage.id);
        }}
        onClose={() => setLongPressMsgId(null)}
      />

      {/* Facebook Messenger "+" More Reactions Searchable Picker */}
      <MoreReactionsPicker
        open={Boolean(moreReactionsMessage)}
        currentUserReaction={moreReactionsMessage?.reactions?.[profile.uid]}
        onSelectEmoji={(emoji) => {
          if (moreReactionsMessage) void handleReact(moreReactionsMessage, emoji);
        }}
        onClose={() => setMoreReactionsMsgId(null)}
      />

      {/* Facebook Messenger Click-on-Reactions Viewer Sheet ("Who Reacted") */}
      <MessageReactionsSheet
        message={reactionDetailsMessage}
        currentUid={profile.uid}
        resolveProfile={resolveReactorProfile}
        onRemoveOwnReaction={(msg, emoji) => void handleReact(msg, emoji)}
        onOpenProfile={onOpenProfile}
        onClose={() => setReactionDetailsMsgId(null)}
      />

      {/* Group Info & Members Modal */}
      {activeConv && isGroupConv && (
        <>
          <GroupInfoModal
            open={groupInfoOpen}
            onClose={() => setGroupInfoOpen(false)}
            conversation={activeConv}
            profile={profile}
            directory={directory}
            onlineUserIds={onlineUserIds}
            onOpenProfile={onOpenProfile}
            onLeftGroup={() => onSelectConversation(null)}
          />
          <ShareGroupInviteModal
            open={groupInviteOpen}
            onClose={() => setGroupInviteOpen(false)}
            targetType="group_chat"
            targetId={activeConv.id}
            groupName={activeConv.groupName || 'Group Chat'}
          />
        </>
      )}
    </div>
  );
}
