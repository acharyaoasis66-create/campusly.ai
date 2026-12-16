import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  ArrowLeft,
  BellOff,
  BellRing,
  Check,
  CheckCheck,
  CornerUpLeft,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Link2,
  Loader2,
  MessageSquarePlus,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Phone,
  Pin,
  PinOff,
  RotateCcw,
  Search,
  Send,
  Smile,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import { useAudioCall } from '../contexts/AudioCallContext';
import { useAuth } from '../contexts/AuthContext';
import { useMentionInput } from '../hooks/useMentionInput';
import { formatRelativeTime, isSafeUrl } from '../lib/constants';
import type { MentionCandidate } from '../lib/mentions';
import { supabase } from '../lib/supabase';
import {
  deleteDirectMessage,
  editDirectMessage,
  ensureConversation,
  fetchAllProfiles,
  fetchOlderMessages,
  markConversationNotificationsRead,
  markConversationRead,
  sendDirectMessage,
  subscribeConversationMessages,
  subscribeConversationPrefs,
  toggleMessageReaction,
  updateConversationPref,
  uploadAttachmentFile,
  uploadMediaFile,
} from '../services/campuslyService';
import type {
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
import { NotesStrip } from './NotesStrip';
import { ShareGroupInviteModal } from './ShareGroupInviteModal';

interface MessagesViewProps {
  conversations: Conversation[];
  activeConversationId: string | null;
  onSelectConversation: (id: string | null) => void;
  onOpenProfile: (uid: string) => void;
}

const QUICK_REACTIONS = ['❤️', '😂', '🔥', '👍', '😮', '🙌'];
const COMPOSER_EMOJIS = [
  '😊',
  '😂',
  '🔥',
  '❤️',
  '🙌',
  '👏',
  '🎉',
  '📚',
  '☕️',
  '💻',
  '✨',
  '🤝',
  '👀',
  '🫡',
  '🚀',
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
}: MessagesViewProps) {
  const { profile, privateSettings } = useAuth();
  const { startCall, activeCall } = useAudioCall();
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
  const [directory, setDirectory] = useState<UserProfile[]>([]);
  const [directoryFilter, setDirectoryFilter] = useState('');
  const [chatError, setChatError] = useState<string | null>(null);

  // Active thread state
  const [serverMessages, setServerMessages] = useState<DirectMessage[]>([]);
  const [olderMessages, setOlderMessages] = useState<DirectMessage[]>([]);
  const [optimisticQueue, setOptimisticQueue] = useState<DirectMessage[]>([]);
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

  // Per-message interactions & Instagram-style right-swipe-to-reply state
  const [activeActionMsgId, setActiveActionMsgId] = useState<string | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; caption?: string } | null>(
    null,
  );
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [swipeState, setSwipeState] = useState<{ msgId: string; offset: number } | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const prevScrollHeightRef = useRef<number>(0);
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
  const highlightTimerRef = useRef<number | null>(null);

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
    setEmojiOpen(false);
    setHeaderMenuOpen(false);
    setMediaError(null);

    if (!activeConversationId) {
      setServerMessages([]);
      setOlderMessages([]);
      setOptimisticQueue([]);
      setOldestDoc(null);
      setHasMoreOlder(true);
      return;
    }

    setOlderMessages([]);
    setOptimisticQueue([]);
    setHasMoreOlder(true);

    const unsub = subscribeConversationMessages(activeConversationId, 35, (msgs, oldest) => {
      setServerMessages(msgs);
      setOldestDoc(oldest);
      setHasMoreOlder(msgs.length >= 35);
      const serverIds = new Set(msgs.map((m) => m.id));
      setOptimisticQueue((prev) => prev.filter((m) => !serverIds.has(m.id)));
    });

    return unsub;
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

  // Auto-scroll to bottom when new live messages arrive (unless loading older history)
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    if (prevScrollHeightRef.current > 0) {
      const delta = el.scrollHeight - prevScrollHeightRef.current;
      el.scrollTop = delta;
      prevScrollHeightRef.current = 0;
    } else {
      el.scrollTop = el.scrollHeight;
    }
  }, [mergedMessages.length, activeConversationId, typingByConv[activeConversationId || '']]);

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
  };

  const handleMessageTouchMove = (e: React.TouchEvent, msg: DirectMessage) => {
    const gesture = swipeGestureRef.current;
    if (!gesture || gesture.msgId !== msg.id) return;
    const touch = e.touches[0];
    if (!touch) return;

    const dx = touch.clientX - gesture.startX;
    const dy = touch.clientY - gesture.startY;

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
    const gesture = swipeGestureRef.current;
    swipeGestureRef.current = null;
    if (!gesture || gesture.msgId !== msg.id) return;

    if (gesture.offset > 6) {
      justSwipedRef.current = true;
      window.setTimeout(() => {
        justSwipedRef.current = false;
      }, 260);
    }

    const shouldReply = gesture.offset >= SWIPE_REPLY_THRESHOLD;
    setSwipeState(null);
    if (shouldReply) {
      triggerReplyForMessage(msg, senderDisplayName);
    }
  };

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

  const sortedAndFilteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...conversations]
      .filter((c) => {
        if (inboxFilter === 'unread' && (c.unreadCounts?.[profile.uid] || 0) === 0) {
          return false;
        }
        if (inboxFilter === 'groups' && !c.isGroup) {
          return false;
        }
        if (!q) return true;
        if (c.groupName?.toLowerCase().includes(q)) return true;
        if (c.lastMessageText?.toLowerCase().includes(q)) return true;
        return c.participantIds.some((pid) => {
          if (pid === profile.uid) return false;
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
  }, [conversations, convPrefs, inboxFilter, searchQuery, profile.uid]);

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
    msgMention.resetMentions();
    setPendingImageUrl('');
    setPendingFile(null);
    setReplyTo(null);
    setEmojiOpen(false);
    setMediaError(null);
    broadcastTyping(false);

    await dispatchMessage(
      msgId,
      { text, imageUrl: img, file, reply: replySnapshot, mentions: mentionSnapshot },
      false,
    );
  };

  const handleReact = async (msg: DirectMessage, emoji: string) => {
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
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : 'Unable to delete message.');
    }
  };

  const handleImageUpload = async (file: File) => {
    setUploadingLabel('Uploading photo...');
    setMediaError(null);
    try {
      const url = await uploadMediaFile(profile.uid, 'messages', file);
      setPendingImageUrl(url);
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : 'Photo upload failed.');
    } finally {
      setUploadingLabel(null);
    }
  };

  const handleFileUpload = async (file: File) => {
    setUploadingLabel(`Uploading ${file.name.slice(0, 24)}...`);
    setMediaError(null);
    try {
      const uploaded = await uploadAttachmentFile(profile.uid, file);
      setPendingFile(uploaded);
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : 'File upload failed.');
    } finally {
      setUploadingLabel(null);
    }
  };

  return (
    <div
      className={`grid grid-cols-1 md:grid-cols-12 overflow-hidden bg-white dark:bg-[#121722] ${
        activeConversationId
          ? 'h-[calc(100dvh-52px)] md:h-[calc(100dvh-96px)] md:rounded-3xl md:campus-card'
          : 'campus-card rounded-3xl h-[calc(100dvh-132px)] lg:h-[calc(100dvh-96px)] min-h-[520px]'
      }`}
    >
      {/* Left Inbox Column */}
      <aside
        className={`md:col-span-5 lg:col-span-4 border-r border-slate-900/[0.08] dark:border-white/[0.08] flex flex-col min-h-0 ${
          activeConversationId ? 'hidden md:flex' : 'flex'
        }`}
      >
        {/* Inbox Header & Search */}
        <div className="p-4 border-b border-slate-900/[0.06] dark:border-white/[0.07] space-y-3 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h1 className="font-display text-xl font-bold text-[#0F172A] dark:text-white leading-tight">
                Messages
              </h1>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {onlineUserIds.size > 1
                  ? `${onlineUserIds.size - 1} classmate${onlineUserIds.size - 1 === 1 ? '' : 's'} online`
                  : 'Real-time student inbox'}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void openCreateGroupModal()}
                title="Create a group chat"
                aria-label="Create group chat"
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#EEF1F7] dark:bg-[#171E30] hover:bg-[#E2E8F0] dark:hover:bg-[#1F2940] text-[#0F172A] dark:text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Users className="w-3.5 h-3.5 text-[#FF5C35]" />
                <span>Group</span>
              </button>
              <button
                type="button"
                onClick={() => void openNewChatModal()}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl campus-btn-primary text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <MessageSquarePlus className="w-4 h-4" />
                <span>New</span>
              </button>
            </div>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search chats, groups, or classmates..."
              className="w-full min-h-[40px] pl-9.5 pr-3 py-1.5 text-[16px] sm:text-xs rounded-xl border border-slate-900/[0.08] dark:border-white/[0.09] bg-[#F5F7FB] dark:bg-[#0B0F1A] text-[#0F172A] dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500 transition-all"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setInboxFilter('all')}
              className={`min-h-[32px] px-3 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                inboxFilter === 'all'
                  ? 'bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] shadow-xs'
                  : 'bg-[#EEF1F7] dark:bg-[#171E30] text-slate-600 dark:text-slate-300'
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setInboxFilter('unread')}
              className={`min-h-[32px] px-3 rounded-xl text-xs font-semibold transition-all inline-flex items-center gap-1.5 cursor-pointer ${
                inboxFilter === 'unread'
                  ? 'bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] shadow-xs'
                  : 'bg-[#EEF1F7] dark:bg-[#171E30] text-slate-600 dark:text-slate-300'
              }`}
            >
              <span>Unread</span>
              {unreadConvCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#FF5C35] text-white text-[10px] leading-none tabular-nums">
                  {unreadConvCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setInboxFilter('groups')}
              className={`min-h-[32px] px-3 rounded-xl text-xs font-semibold transition-all inline-flex items-center gap-1.5 cursor-pointer ${
                inboxFilter === 'groups'
                  ? 'bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] shadow-xs'
                  : 'bg-[#EEF1F7] dark:bg-[#171E30] text-slate-600 dark:text-slate-300'
              }`}
            >
              <Users className="w-3 h-3" />
              <span>Groups</span>
              {groupConvCount > 0 && (
                <span className="text-[10px] opacity-75 tabular-nums">{groupConvCount}</span>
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
        <div className="flex-1 overflow-y-auto divide-y divide-slate-900/[0.05] dark:divide-white/[0.06] min-h-0">
          {sortedAndFilteredConversations.length === 0 ? (
            <div className="p-8 text-center space-y-2.5">
              <div className="w-11 h-11 rounded-2xl bg-[#F4F2EC] dark:bg-[#192130] text-[#2553FF] dark:text-[#6E92FF] flex items-center justify-center mx-auto">
                {inboxFilter === 'groups' ? (
                  <Users className="w-5 h-5" />
                ) : (
                  <MessageSquarePlus className="w-5 h-5" />
                )}
              </div>
              <p className="text-sm font-semibold text-[#121417] dark:text-white">
                {inboxFilter === 'unread'
                  ? 'No unread messages'
                  : inboxFilter === 'groups'
                    ? 'No group chats yet'
                    : searchQuery.trim()
                      ? 'No matching conversations'
                      : 'Your inbox is quiet'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-[230px] mx-auto leading-relaxed">
                {inboxFilter === 'unread'
                  ? 'You are completely caught up on all messages.'
                  : inboxFilter === 'groups'
                    ? 'Create a study squad, project team, or dorm chat with classmates.'
                    : 'Start a direct chat, create a group, or tap any note above to reply.'}
              </p>
              {inboxFilter === 'groups' && (
                <button
                  type="button"
                  onClick={() => void openCreateGroupModal()}
                  className="mt-1 min-h-[38px] px-4 rounded-xl campus-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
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
                <div
                  key={conv.id}
                  className={`group relative flex items-center transition-colors ${
                    isSelected
                      ? 'bg-indigo-50/85 dark:bg-indigo-500/[0.12]'
                      : 'hover:bg-[#F5F7FB] dark:hover:bg-[#151C2E]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectConversation(conv.id)}
                    className="flex-1 min-w-0 px-4 py-3.5 text-left flex items-center gap-3 cursor-pointer"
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
                          className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#121722]"
                        />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 min-w-0">
                          <span className="text-sm font-semibold text-[#121417] dark:text-slate-100 truncate">
                            {rowTitle}
                          </span>
                          {isGroup && (
                            <span className="text-[11px] font-medium text-slate-400 shrink-0 tabular-nums">
                              · {conv.participantIds.length}
                            </span>
                          )}
                          {isPinned && (
                            <Pin className="w-3 h-3 text-[#F9632B] shrink-0 fill-current" />
                          )}
                          {isMuted && (
                            <BellOff className="w-3 h-3 text-slate-400 shrink-0" />
                          )}
                        </span>
                        <span className="text-[11px] text-slate-400 shrink-0 tabular-nums">
                          {formatRelativeTime(conv.lastMessageAt || conv.updatedAt)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        {typingName ? (
                          <p className="text-xs font-medium text-indigo-600 dark:text-indigo-400 truncate">
                            {isGroup ? `${typingName.split(' ')[0]} is typing...` : 'typing...'}
                          </p>
                        ) : (
                          <p
                            className={`text-xs truncate ${
                              unread > 0
                                ? 'font-semibold text-[#0F172A] dark:text-white'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {lastSenderName ? `${lastSenderName}: ` : ''}
                            {conv.lastMessageText || 'Say hello!'}
                          </p>
                        )}
                        {unread > 0 && (
                          <span
                            className={`shrink-0 min-w-[20px] h-5 px-1.5 rounded-full text-white text-[11px] font-bold flex items-center justify-center tabular-nums ${
                              isMuted ? 'bg-slate-400 dark:bg-slate-600' : 'bg-[#FF5C35]'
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
                      className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-[#F9632B] hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer"
                    >
                      {isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => void handleTogglePref(conv.id, 'isMuted', e)}
                      aria-label={isMuted ? 'Unmute conversation' : 'Mute conversation'}
                      title={isMuted ? 'Unmute' : 'Mute'}
                      className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-[#2553FF] hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer"
                    >
                      {isMuted ? (
                        <BellRing className="w-3.5 h-3.5" />
                      ) : (
                        <BellOff className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Right Conversation Thread Column */}
      <section
        className={`md:col-span-7 lg:col-span-8 flex flex-col min-h-0 min-w-0 bg-[#F6F8FC] dark:bg-[#090D16] ${
          activeConversationId ? 'flex' : 'hidden md:flex'
        }`}
      >
        {!activeConv ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-4">
            <div className="w-16 h-16 rounded-[24px] campus-brand-gradient text-white flex items-center justify-center shadow-lg shadow-indigo-500/25">
              <MessageSquarePlus className="w-7 h-7" />
            </div>
            <div className="space-y-1">
              <h2 className="font-display text-xl font-bold text-[#0F172A] dark:text-white">
                Campus Messages & Groups
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 max-w-sm leading-relaxed">
                Select a chat on the left, create a study group, or swipe right on any message to
                reply inline.
              </p>
            </div>
            <div className="flex items-center justify-center gap-2.5 flex-wrap">
              <button
                type="button"
                onClick={() => void openNewChatModal()}
                className="min-h-[42px] px-5 py-2 rounded-2xl campus-btn-primary text-xs font-semibold cursor-pointer"
              >
                New direct message
              </button>
              <button
                type="button"
                onClick={() => void openCreateGroupModal()}
                className="min-h-[42px] px-4 py-2 rounded-2xl bg-white dark:bg-[#151C2E] border border-slate-900/10 dark:border-white/12 hover:border-[#FF5C35]/50 text-[#0F172A] dark:text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Users className="w-4 h-4 text-[#FF5C35]" />
                <span>Create group</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Thread Header */}
            <div className="px-3 sm:px-5 py-2.5 sm:py-3 border-b border-slate-900/[0.06] dark:border-white/[0.08] bg-white/92 dark:bg-[#101522]/92 backdrop-blur-xl flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => onSelectConversation(null)}
                  aria-label="Back to inbox"
                  className="md:hidden min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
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
                      <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#121722]" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#121417] dark:text-white truncate group-hover:text-[#2553FF] dark:group-hover:text-[#6E92FF] transition-colors">
                      {isGroupConv
                        ? activeConv.groupName || 'Group Chat'
                        : peerProfile?.displayName || 'Student'}
                    </p>
                    <p className="text-[11px] truncate">
                      {peerTypingName ? (
                        <span className="text-[#2553FF] dark:text-[#6E92FF] font-medium">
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
              <div className="relative flex items-center gap-1 shrink-0">
                {isGroupConv ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setGroupInviteOpen(true)}
                      title="Share group invite link"
                      aria-label="Share group invite link"
                      className="min-h-[38px] min-w-[38px] px-2.5 rounded-xl flex items-center justify-center gap-1.5 bg-[#2553FF]/10 dark:bg-[#4B74FF]/15 hover:bg-[#2553FF]/18 dark:hover:bg-[#4B74FF]/25 text-[#2553FF] dark:text-[#6E92FF] transition-colors active:scale-95 cursor-pointer"
                    >
                      <Link2 className="w-4 h-4" />
                      <span className="hidden sm:inline text-xs font-semibold">Invite</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void openGroupInfoModal()}
                      title="View group members & settings"
                      aria-label="Group members and info"
                      className="min-h-[38px] min-w-[38px] px-2.5 rounded-xl flex items-center justify-center gap-1.5 bg-[#F3F1EA] dark:bg-[#1A2233] hover:bg-[#E9E5DA] dark:hover:bg-[#232D43] text-[#121417] dark:text-white transition-colors active:scale-95 cursor-pointer"
                    >
                      <Users className="w-4 h-4 text-[#F9632B]" />
                      <span className="hidden sm:inline text-xs font-semibold">Members</span>
                    </button>
                  </>
                ) : (
                  peerId && (
                    <>
                      <button
                        type="button"
                        disabled={Boolean(activeCall)}
                        onClick={() =>
                          void startCall({
                            conversationId: activeConv.id,
                            peerId,
                            peerName: peerProfile?.displayName || 'Student',
                            peerAvatarUrl: peerProfile?.avatarUrl || '',
                            callType: 'audio',
                          })
                        }
                        title={activeCall ? 'Call already in progress' : 'Start free audio call'}
                        aria-label={`Audio call ${peerProfile?.displayName || 'student'}`}
                        className="min-h-[38px] min-w-[38px] px-2.5 rounded-xl flex items-center justify-center gap-1.5 bg-[#2553FF]/10 hover:bg-[#2553FF]/18 text-[#2553FF] dark:text-[#7898FF] disabled:opacity-40 transition-colors cursor-pointer"
                      >
                        <Phone className="w-4 h-4" />
                        <span className="hidden xl:inline text-xs font-semibold">Audio</span>
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(activeCall)}
                        onClick={() =>
                          void startCall({
                            conversationId: activeConv.id,
                            peerId,
                            peerName: peerProfile?.displayName || 'Student',
                            peerAvatarUrl: peerProfile?.avatarUrl || '',
                            callType: 'video',
                          })
                        }
                        title={activeCall ? 'Call already in progress' : 'Start free video call'}
                        aria-label={`Video call ${peerProfile?.displayName || 'student'}`}
                        className="min-h-[38px] min-w-[38px] px-2.5 rounded-xl flex items-center justify-center gap-1.5 bg-[#F9632B]/12 hover:bg-[#F9632B]/20 text-[#D94A18] dark:text-[#FF8A5C] disabled:opacity-40 transition-colors cursor-pointer"
                      >
                        <Video className="w-4 h-4" />
                        <span className="hidden xl:inline text-xs font-semibold">Video</span>
                      </button>
                    </>
                  )
                )}
                <button
                  type="button"
                  onClick={() => void handleTogglePref(activeConv.id, 'isPinned')}
                  aria-label={activePref?.isPinned ? 'Unpin conversation' : 'Pin conversation'}
                  className={`hidden sm:flex min-h-[36px] min-w-[36px] rounded-xl items-center justify-center transition-colors cursor-pointer ${
                    activePref?.isPinned
                      ? 'bg-[#F9632B]/12 text-[#F9632B]'
                      : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Pin className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleTogglePref(activeConv.id, 'isMuted')}
                  aria-label={activePref?.isMuted ? 'Unmute conversation' : 'Mute conversation'}
                  className={`hidden sm:flex min-h-[36px] min-w-[36px] rounded-xl items-center justify-center transition-colors cursor-pointer ${
                    activePref?.isMuted
                      ? 'bg-slate-900/10 dark:bg-white/10 text-[#121417] dark:text-white'
                      : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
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
                  className="sm:hidden min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <MoreHorizontal className="w-5 h-5" />
                </button>

                {headerMenuOpen && (
                  <div className="sm:hidden absolute right-0 top-11 z-30 w-48 rounded-2xl bg-white dark:bg-[#171E2C] border border-slate-900/10 dark:border-white/12 shadow-xl p-1.5 space-y-1">
                    <button
                      type="button"
                      onClick={() => {
                        setHeaderMenuOpen(false);
                        void handleTogglePref(activeConv.id, 'isPinned');
                      }}
                      className="w-full px-3 py-2 rounded-xl text-left text-xs font-medium flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Pin className="w-3.5 h-3.5 text-[#F9632B]" />
                      <span>{activePref?.isPinned ? 'Unpin chat' : 'Pin chat'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setHeaderMenuOpen(false);
                        void handleTogglePref(activeConv.id, 'isMuted');
                      }}
                      className="w-full px-3 py-2 rounded-xl text-left text-xs font-medium flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      {activePref?.isMuted ? (
                        <BellRing className="w-3.5 h-3.5 text-[#2553FF]" />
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
              onClick={() => {
                setActiveActionMsgId(null);
                setHeaderMenuOpen(false);
              }}
              className="flex-1 overflow-y-auto overflow-x-hidden px-3 sm:px-5 py-4 min-h-0"
            >
              {hasMoreOlder && oldestDoc && (
                <div className="text-center pb-4">
                  <button
                    type="button"
                    disabled={loadingOlder}
                    onClick={handleLoadOlder}
                    className="px-3.5 py-1.5 text-xs font-semibold rounded-xl border border-slate-900/10 dark:border-white/10 bg-white dark:bg-[#141A26] text-slate-600 dark:text-slate-300 hover:border-[#2553FF]/40 transition-colors cursor-pointer"
                  >
                    {loadingOlder ? 'Loading older messages...' : 'Load older messages'}
                  </button>
                </div>
              )}

              {mergedMessages.length === 0 ? (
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
                  {mergedMessages.map((msg, idx) => {
                    const prev = idx > 0 ? mergedMessages[idx - 1] : null;
                    const next = idx < mergedMessages.length - 1 ? mergedMessages[idx + 1] : null;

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

                    const curDate = toDateObj(msg.createdAt);
                    const prevDate = toDateObj(prev?.createdAt);
                    const nextDate = toDateObj(next?.createdAt);

                    const showDateSep =
                      !prev ||
                      (curDate &&
                        prevDate &&
                        curDate.toDateString() !== prevDate.toDateString());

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
                      ? `${samePrevSender ? 'rounded-tr-md' : 'rounded-tr-2xl'} ${
                          sameNextSender ? 'rounded-br-md' : 'rounded-br-sm'
                        } rounded-l-2xl`
                      : `${samePrevSender ? 'rounded-tl-md' : 'rounded-tl-2xl'} ${
                          sameNextSender ? 'rounded-bl-md' : 'rounded-bl-sm'
                        } rounded-r-2xl`;

                    const reactionEntries = Object.entries(msg.reactions || {});
                    const groupedReactions = reactionEntries.reduce<
                      Record<string, { count: number; mine: boolean }>
                    >((acc, [uid, emoji]) => {
                      if (!acc[emoji]) acc[emoji] = { count: 0, mine: false };
                      acc[emoji].count += 1;
                      if (uid === profile.uid) acc[emoji].mine = true;
                      return acc;
                    }, {});

                    const linkPreview =
                      !msg.isDeleted && msg.text ? extractFirstSafeUrl(msg.text) : null;

                    const showActions = activeActionMsgId === msg.id;
                    const activeSwipeOffset =
                      swipeState?.msgId === msg.id ? swipeState.offset : 0;
                    const swipeProgress = Math.min(1, activeSwipeOffset / SWIPE_REPLY_THRESHOLD);
                    const swipeReady = activeSwipeOffset >= SWIPE_REPLY_THRESHOLD;
                    const isHighlighted = highlightedMsgId === msg.id;

                    return (
                      <React.Fragment key={msg.id}>
                        {showDateSep && (
                          <div className="flex items-center justify-center py-3">
                            <span className="px-3 py-1 rounded-full bg-[#EAE7DF]/90 dark:bg-[#182030] text-[11px] font-medium text-slate-600 dark:text-slate-400">
                              {getDateSeparatorLabel(msg.createdAt)}
                            </span>
                          </div>
                        )}

                        <div
                          data-msg-id={msg.id}
                          onTouchStart={(e) => handleMessageTouchStart(e, msg)}
                          onTouchMove={(e) => handleMessageTouchMove(e, msg)}
                          onTouchEnd={() => handleMessageTouchEnd(msg, senderName)}
                          onTouchCancel={() => setSwipeState(null)}
                          className={`group relative flex flex-col rounded-2xl transition-colors ${
                            isMine ? 'items-end' : 'items-start'
                          } ${samePrevSender ? 'mt-0.5' : 'mt-3'} ${
                            isHighlighted ? 'bg-[#F9632B]/12 py-1 -mx-1.5 px-1.5' : ''
                          }`}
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
                                  ? 'bg-[#F9632B] text-white'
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
                                  className="flex items-center gap-1.5 bg-white dark:bg-[#161E2E] border border-[#2553FF] rounded-2xl p-2 shadow-sm"
                                >
                                  <input
                                    type="text"
                                    value={editingText}
                                    onChange={(e) => setEditingText(e.target.value)}
                                    autoFocus
                                    className="min-w-[180px] flex-1 bg-transparent text-sm text-[#121417] dark:text-white focus:outline-none px-1.5"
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
                                    className="px-2.5 py-1 rounded-lg bg-[#2553FF] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                                  >
                                    Save
                                  </button>
                                </form>
                              ) : (
                                <div
                                  onClick={(e) => {
                                    if (justSwipedRef.current) return;
                                    if (msg.isDeleted || msg.pending) return;
                                    e.stopPropagation();
                                    setActiveActionMsgId((prevId) =>
                                      prevId === msg.id ? null : msg.id,
                                    );
                                  }}
                                  className={`px-3.5 py-2.5 text-sm space-y-2 break-words transition-colors ${bubbleRadii} ${
                                    msg.isDeleted
                                      ? 'bg-transparent border border-dashed border-slate-300 dark:border-slate-700 text-slate-400 italic'
                                      : isMine
                                        ? 'bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-sm shadow-indigo-500/20'
                                        : 'bg-white dark:bg-[#161D2F] text-[#0F172A] dark:text-slate-100 border border-slate-900/[0.06] dark:border-white/[0.08] shadow-xs'
                                  }`}
                                >
                                  {msg.isDeleted ? (
                                    <p className="text-xs">This message was deleted</p>
                                  ) : (
                                    <>
                                      {/* Quoted Reply Context (tap to jump to original message) */}
                                      {msg.replyToText && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            if (msg.replyToId) jumpToMessage(msg.replyToId);
                                          }}
                                          className={`w-full text-left px-2.5 py-1.5 rounded-xl text-xs border-l-2 transition-opacity hover:opacity-90 cursor-pointer ${
                                            isMine
                                              ? 'bg-black/20 border-white/80 text-white/95'
                                              : 'bg-[#F5F7FB] dark:bg-[#0D1322] border-[#FF5C35] text-slate-600 dark:text-slate-300'
                                          }`}
                                        >
                                          {msg.replyToSenderName && (
                                            <p className="font-semibold text-[11px] opacity-90 truncate">
                                              {msg.replyToSenderName}
                                            </p>
                                          )}
                                          <p className="line-clamp-2 opacity-85">
                                            {msg.replyToText}
                                          </p>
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
                                              : 'bg-[#F7F6F2] dark:bg-[#121824] border-slate-900/10 dark:border-white/10 hover:border-[#2553FF]/40 text-[#121417] dark:text-white'
                                          }`}
                                        >
                                          <div
                                            className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                                              isMine
                                                ? 'bg-white/18'
                                                : 'bg-[#EEF2FF] dark:bg-[#1A2542] text-[#2553FF] dark:text-[#6E92FF]'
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

                                      {/* Safe Link Preview Card */}
                                      {linkPreview && (
                                        <a
                                          href={linkPreview.url}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          onClick={(e) => e.stopPropagation()}
                                          className={`flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl border text-xs transition-colors ${
                                            isMine
                                              ? 'bg-black/16 border-white/20 hover:bg-black/25 text-white'
                                              : 'bg-[#F7F6F2] dark:bg-[#121824] border-slate-900/10 dark:border-white/10 hover:border-[#2553FF]/40 text-[#121417] dark:text-white'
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
                                      )}
                                    </>
                                  )}
                                </div>
                              )}

                              {/* Reaction Chips */}
                              {!msg.isDeleted && Object.keys(groupedReactions).length > 0 && (
                                <div
                                  className={`flex flex-wrap gap-1 -mt-1.5 px-1 z-10 ${
                                    isMine ? 'justify-end' : 'justify-start'
                                  }`}
                                >
                                  {Object.entries(groupedReactions).map(([emoji, info]) => (
                                    <button
                                      key={emoji}
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void handleReact(msg, emoji);
                                      }}
                                      className={`px-1.5 py-0.5 rounded-full text-xs border shadow-xs flex items-center gap-0.5 cursor-pointer transition-transform active:scale-95 ${
                                        info.mine
                                          ? 'bg-[#EEF2FF] dark:bg-[#1A2542] border-[#2553FF]/40 text-[#2553FF] dark:text-[#6E92FF]'
                                          : 'bg-white dark:bg-[#161E2E] border-slate-900/10 dark:border-white/12 text-slate-700 dark:text-slate-200'
                                      }`}
                                    >
                                      <span>{emoji}</span>
                                      {info.count > 1 && (
                                        <span className="text-[10px] font-semibold tabular-nums">
                                          {info.count}
                                        </span>
                                      )}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>

                            {/* Quick Hover / Tap Action Bar */}
                            {!msg.isDeleted && !msg.pending && editingMsgId !== msg.id && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className={`flex items-center gap-0.5 shrink-0 transition-opacity ${
                                  showActions
                                    ? 'opacity-100'
                                    : 'opacity-0 pointer-events-none sm:group-hover:opacity-100 sm:group-hover:pointer-events-auto'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => triggerReplyForMessage(msg, senderName)}
                                  aria-label="Reply to message"
                                  title="Reply"
                                  className="w-7 h-7 rounded-lg bg-white dark:bg-[#171E2C] border border-slate-900/10 dark:border-white/10 flex items-center justify-center text-slate-500 hover:text-[#2553FF] cursor-pointer"
                                >
                                  <CornerUpLeft className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setActiveActionMsgId((prevId) =>
                                      prevId === msg.id ? null : msg.id,
                                    )
                                  }
                                  aria-label="React to message"
                                  title="React"
                                  className="w-7 h-7 rounded-lg bg-white dark:bg-[#171E2C] border border-slate-900/10 dark:border-white/10 flex items-center justify-center text-slate-500 hover:text-[#F9632B] cursor-pointer"
                                >
                                  <Smile className="w-3.5 h-3.5" />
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
                                    className="w-7 h-7 rounded-lg bg-white dark:bg-[#171E2C] border border-slate-900/10 dark:border-white/10 flex items-center justify-center text-slate-500 hover:text-[#121417] dark:hover:text-white cursor-pointer"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                {isMine && (
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteMessage(msg.id)}
                                    aria-label="Delete message"
                                    title="Delete"
                                    className="w-7 h-7 rounded-lg bg-white dark:bg-[#171E2C] border border-slate-900/10 dark:border-white/10 flex items-center justify-center text-slate-500 hover:text-rose-600 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            )}
                          </div>

                          {/* Floating Reaction Tray when tapped */}
                          {showActions && !msg.isDeleted && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className={`mt-1.5 flex items-center gap-1 px-2 py-1 rounded-full bg-white dark:bg-[#182132] border border-slate-900/10 dark:border-white/12 shadow-lg ${
                                isMine ? 'mr-1' : 'ml-9'
                              }`}
                            >
                              {QUICK_REACTIONS.map((emoji) => (
                                <button
                                  key={emoji}
                                  type="button"
                                  onClick={() => void handleReact(msg, emoji)}
                                  className="w-7 h-7 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-base flex items-center justify-center transition-transform hover:scale-115 active:scale-95 cursor-pointer"
                                >
                                  {emoji}
                                </button>
                              ))}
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
                                  <span>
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
                                        <CheckCheck className="w-3.5 h-3.5 text-[#2553FF] dark:text-[#6E92FF]" />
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
                      <div className="px-3.5 py-2.5 rounded-2xl rounded-bl-sm bg-white dark:bg-[#192131] border border-slate-900/[0.07] dark:border-white/[0.07] flex items-center gap-1.5">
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

            {/* Mobile Keyboard-Safe Message Composer */}
            <form
              onSubmit={handleSend}
              className="px-3 sm:px-4 pt-2.5 pb-3 border-t border-slate-900/[0.06] dark:border-white/[0.08] bg-white/95 dark:bg-[#101522]/95 backdrop-blur-xl shrink-0 space-y-2"
              style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom, 0px))' }}
            >
              {/* Reply Banner Preview */}
              {replyTo && (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#F5F7FB] dark:bg-[#161D2F] border-l-2 border-[#FF5C35]">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-[#FF5C35] truncate">
                      Replying to {replyTo.senderName}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300 truncate">
                      {replyTo.text}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyTo(null)}
                    aria-label="Cancel reply"
                    className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white shrink-0 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Attachment & Upload Preview */}
              {(pendingImageUrl || pendingFile || uploadingLabel) && (
                <div className="flex flex-wrap items-center gap-2">
                  {uploadingLabel && (
                    <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#EEF2FF] dark:bg-[#1A2542] text-[#2553FF] dark:text-[#6E92FF] text-xs font-medium">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>{uploadingLabel}</span>
                    </div>
                  )}
                  {pendingImageUrl && isSafeUrl(pendingImageUrl) && (
                    <div className="relative inline-block">
                      <img
                        src={pendingImageUrl}
                        alt="Pending upload"
                        className="h-16 w-16 rounded-xl object-cover border border-slate-900/10 dark:border-white/10"
                      />
                      <button
                        type="button"
                        onClick={() => setPendingImageUrl('')}
                        aria-label="Remove photo"
                        className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-[#121417] text-white flex items-center justify-center shadow-sm cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                  {pendingFile && (
                    <div className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-[#F7F6F2] dark:bg-[#182030] border border-slate-900/10 dark:border-white/10 text-xs">
                      <FileText className="w-4 h-4 text-[#2553FF] shrink-0" />
                      <span className="max-w-[160px] truncate font-medium">
                        {pendingFile.name}
                      </span>
                      <span className="text-[10px] text-slate-400">
                        {formatFileSize(pendingFile.size)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPendingFile(null)}
                        aria-label="Remove file"
                        className="text-slate-400 hover:text-rose-500 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              )}

              {mediaError && <p className="text-xs text-rose-600 dark:text-rose-400">{mediaError}</p>}

              {/* Quick Emoji Picker Drawer */}
              {emojiOpen && (
                <div className="p-2 rounded-2xl bg-[#F7F6F2] dark:bg-[#182030] border border-slate-900/8 dark:border-white/10 grid grid-cols-8 gap-1">
                  {COMPOSER_EMOJIS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => {
                        setDraft((prev) => `${prev}${emoji}`);
                        textareaRef.current?.focus();
                      }}
                      className="h-9 rounded-xl hover:bg-white dark:hover:bg-[#232D42] text-lg flex items-center justify-center transition-transform active:scale-90 cursor-pointer"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              )}

              {/* Input Bar */}
              <div className="flex items-end gap-1.5 sm:gap-2">
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setEmojiOpen((o) => !o)}
                    aria-label="Toggle emoji picker"
                    className={`min-h-[42px] min-w-[38px] rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                      emojiOpen
                        ? 'bg-[#EEF2FF] dark:bg-[#1A2542] text-[#2553FF] dark:text-[#6E92FF]'
                        : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Smile className="w-5 h-5" />
                  </button>

                  <label
                    aria-label="Upload photo"
                    title="Send photo"
                    className="min-h-[42px] min-w-[38px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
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
                    className="min-h-[42px] min-w-[38px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Paperclip className="w-5 h-5" />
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

                <div className="flex-1 min-w-0 relative">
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
                        ? 'Message the group... (type @ to mention)'
                        : 'Write a message... (type @ to mention)'
                    }
                    className="w-full min-h-[42px] max-h-[116px] px-4 py-2.5 text-[16px] sm:text-sm rounded-2xl border border-slate-900/[0.09] dark:border-white/[0.1] bg-[#F5F7FB] dark:bg-[#0B0F1A] text-[#0F172A] dark:text-white resize-none focus:outline-none focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500 transition-all"
                  />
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
                  className="min-h-[42px] min-w-[44px] px-3.5 rounded-2xl campus-btn-primary font-semibold flex items-center justify-center shrink-0 disabled:opacity-40 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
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
              className="w-full sm:max-w-md bg-white dark:bg-[#131822] border border-slate-900/10 dark:border-white/12 rounded-t-3xl sm:rounded-3xl p-5 space-y-4 max-h-[82dvh] flex flex-col animate-sheet-up pb-safe"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-[#121417] dark:text-white">
                  New direct message
                </h3>
                <button
                  type="button"
                  onClick={() => setNewChatOpen(false)}
                  className="w-8 h-8 rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => void openCreateGroupModal()}
                className="w-full p-2.5 rounded-2xl bg-[#FFF4EE] dark:bg-[#2A1A14] border border-[#F9632B]/25 hover:border-[#F9632B]/50 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-full bg-[#F9632B] text-white flex items-center justify-center shrink-0">
                    <Users className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#121417] dark:text-white">
                      Create a group chat
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300 truncate">
                      Chat with multiple classmates together
                    </p>
                  </div>
                </div>
                <span className="text-xs font-semibold text-[#D94A18] dark:text-[#FF8A5C] shrink-0">
                  Start
                </span>
              </button>

              <input
                type="search"
                value={directoryFilter}
                onChange={(e) => setDirectoryFilter(e.target.value)}
                placeholder="Find a student by name or @handle..."
                autoFocus
                className="w-full min-h-[42px] px-3.5 py-2 text-[16px] sm:text-sm rounded-xl border border-slate-900/12 dark:border-white/12 bg-[#F7F6F2] dark:bg-[#0B0E14] text-[#121417] dark:text-white focus:outline-none focus:border-[#2553FF]"
              />
              {chatError && <p className="text-xs text-rose-600">{chatError}</p>}
              <div className="flex-1 overflow-y-auto space-y-1.5 min-h-0">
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
                      className="w-full p-2.5 rounded-xl hover:bg-[#F7F6F2] dark:hover:bg-slate-800/70 flex items-center gap-3 text-left cursor-pointer"
                    >
                      <div className="relative shrink-0">
                        <Avatar src={u.avatarUrl} name={u.displayName} size="sm" />
                        {onlineUserIds.has(u.uid) && (
                          <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#131822]" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#121417] dark:text-white truncate">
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
