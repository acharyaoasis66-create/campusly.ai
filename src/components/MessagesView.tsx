import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCheck,
  Image as ImageIcon,
  MessageSquarePlus,
  RotateCcw,
  Search,
  Send,
  X,
} from 'lucide-react';
import type { QueryDocumentSnapshot } from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { CURATED_MEDIA_OPTIONS, formatRelativeTime, isSafeUrl } from '../lib/constants';
import {
  ensureConversation,
  fetchAllProfiles,
  fetchOlderMessages,
  markConversationRead,
  sendDirectMessage,
  subscribeConversationMessages,
  uploadMediaFile,
} from '../services/firestoreService';
import type { Conversation, DirectMessage, UserProfile } from '../types/campusly';
import { Avatar } from './Avatar';

interface MessagesViewProps {
  conversations: Conversation[];
  activeConversationId: string | null;
  onSelectConversation: (id: string | null) => void;
  onOpenProfile: (uid: string) => void;
}

export function MessagesView({
  conversations,
  activeConversationId,
  onSelectConversation,
  onOpenProfile,
}: MessagesViewProps) {
  const { profile } = useAuth();
  const [searchQuery, setSearchQuery] = useState('');
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [directory, setDirectory] = useState<UserProfile[]>([]);
  const [directoryFilter, setDirectoryFilter] = useState('');

  // Active thread state
  const [serverMessages, setServerMessages] = useState<DirectMessage[]>([]);
  const [olderMessages, setOlderMessages] = useState<DirectMessage[]>([]);
  const [optimisticQueue, setOptimisticQueue] = useState<DirectMessage[]>([]);
  const [oldestDoc, setOldestDoc] = useState<QueryDocumentSnapshot | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMoreOlder, setHasMoreOlder] = useState(true);

  const [draft, setDraft] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [imagePickerOpen, setImagePickerOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const prevScrollHeightRef = useRef<number>(0);

  const activeConv = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) || null,
    [conversations, activeConversationId],
  );

  // Subscribe to live messages for selected conversation
  useEffect(() => {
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

    const unsub = subscribeConversationMessages(activeConversationId, 30, (msgs, oldest) => {
      setServerMessages(msgs);
      setOldestDoc(oldest);
      setHasMoreOlder(msgs.length >= 30);
      // Reconcile optimistic messages that have appeared from server
      const serverIds = new Set(msgs.map((m) => m.id));
      setOptimisticQueue((prev) => prev.filter((m) => !serverIds.has(m.id)));
    });

    return unsub;
  }, [activeConversationId]);

  // Clear unread count & mark incoming messages read when viewing
  useEffect(() => {
    if (!activeConversationId || !profile || serverMessages.length === 0) return;
    const unreadIds = serverMessages
      .filter((m) => m.senderId !== profile.uid && !m.readBy?.includes(profile.uid))
      .map((m) => m.id);
    const currentUnread = activeConv?.unreadCounts?.[profile.uid] || 0;
    if (unreadIds.length > 0 || currentUnread > 0) {
      markConversationRead(activeConversationId, profile.uid, unreadIds);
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
      // Preserve scroll position after prepending older messages
      const delta = el.scrollHeight - prevScrollHeightRef.current;
      el.scrollTop = delta;
      prevScrollHeightRef.current = 0;
    } else {
      el.scrollTop = el.scrollHeight;
    }
  }, [mergedMessages.length, activeConversationId]);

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

  const openNewChatModal = async () => {
    setChatError(null);
    setNewChatOpen(true);
    try {
      const list = await fetchAllProfiles(50);
      setDirectory(list.filter((u) => u.uid !== profile?.uid));
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Unable to load student directory.');
    }
  };

  if (!profile) return null;

  const peerId = activeConv?.participantIds.find((id) => id !== profile.uid) || '';
  const peerProfile = activeConv?.participantProfiles?.[peerId];

  const filteredConversations = conversations.filter((c) => {
    if (!searchQuery.trim()) return true;
    const otherId = c.participantIds.find((id) => id !== profile.uid) || '';
    const other = c.participantProfiles?.[otherId];
    const q = searchQuery.toLowerCase();
    return (
      other?.displayName?.toLowerCase().includes(q) ||
      other?.username?.toLowerCase().includes(q) ||
      c.lastMessageText?.toLowerCase().includes(q)
    );
  });

  const dispatchMessage = async (
    msgId: string,
    text: string,
    img: string,
    isRetry = false,
  ) => {
    if (!activeConversationId || !peerId) return;
    if (!isRetry) {
      const optimistic: DirectMessage = {
        id: msgId,
        senderId: profile.uid,
        text,
        imageUrl: img,
        readBy: [profile.uid],
        createdAt: null,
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
        recipientId: peerId,
        text,
        imageUrl: img,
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
    const img = imageUrl.trim();
    if ((!text && !img) || !activeConversationId || !peerId) return;
    if (img && !isSafeUrl(img)) return;

    const msgId = `msg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    setDraft('');
    setImageUrl('');
    setImagePickerOpen(false);
    await dispatchMessage(msgId, text, img, false);
  };

  return (
    <div className="campus-card rounded-3xl overflow-hidden grid grid-cols-1 md:grid-cols-12 h-[calc(100dvh-132px)] lg:h-[calc(100dvh-96px)] min-h-[520px]">
      {/* Inbox List */}
      <aside
        className={`md:col-span-5 lg:col-span-4 border-r border-slate-900/[0.07] dark:border-white/[0.07] flex flex-col min-h-0 ${
          activeConversationId ? 'hidden md:flex' : 'flex'
        }`}
      >
        <div className="p-4 border-b border-slate-900/[0.06] dark:border-white/[0.07] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h1 className="font-display text-lg font-bold text-[#121417] dark:text-white">
              Messages
            </h1>
            <button
              type="button"
              onClick={openNewChatModal}
              className="min-h-[36px] px-3 py-1.5 rounded-xl campus-btn-primary text-xs font-semibold flex items-center gap-1.5"
            >
              <MessageSquarePlus className="w-4 h-4" />
              <span>New chat</span>
            </button>
          </div>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search conversations..."
              className="w-full min-h-[38px] pl-9 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
          {filteredConversations.length === 0 ? (
            <div className="p-6 text-center space-y-2">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                No conversations yet
              </p>
              <p className="text-xs text-slate-500">
                Start a direct message with any classmate on Campusly.
              </p>
            </div>
          ) : (
            filteredConversations.map((conv) => {
              const otherId = conv.participantIds.find((id) => id !== profile.uid) || '';
              const other = conv.participantProfiles?.[otherId] || {
                displayName: 'Student',
                username: 'student',
                avatarUrl: '',
              };
              const unread = conv.unreadCounts?.[profile.uid] || 0;
              const isSelected = conv.id === activeConversationId;

              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => onSelectConversation(conv.id)}
                  className={`w-full px-4 py-3.5 text-left flex items-center gap-3 transition-colors ${
                    isSelected
                      ? 'bg-blue-50/70 dark:bg-blue-950/30'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <Avatar src={other.avatarUrl} name={other.displayName} size="md" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {other.displayName}
                      </span>
                      <span className="text-[11px] text-slate-400 shrink-0 tabular-nums">
                        {formatRelativeTime(conv.lastMessageAt || conv.updatedAt)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <p
                        className={`text-xs truncate ${
                          unread > 0
                            ? 'font-semibold text-slate-900 dark:text-white'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {conv.lastMessageText || 'Say hello!'}
                      </p>
                      {unread > 0 && (
                        <span className="shrink-0 min-w-[20px] h-5 px-1.5 rounded-full bg-blue-700 text-white text-[11px] font-bold flex items-center justify-center tabular-nums">
                          {unread}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Conversation Thread */}
      <section
        className={`md:col-span-7 lg:col-span-8 flex flex-col min-h-0 ${
          activeConversationId ? 'flex' : 'hidden md:flex'
        }`}
      >
        {!activeConv ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
            <MessageSquarePlus className="w-8 h-8 text-blue-600" />
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Select a conversation
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 max-w-sm">
              Choose an existing thread on the left or start a real-time 1-to-1 chat with another
              student.
            </p>
            <button
              type="button"
              onClick={openNewChatModal}
              className="px-4 py-2 rounded-xl bg-blue-700 text-white text-xs font-semibold"
            >
              Start a conversation
            </button>
          </div>
        ) : (
          <>
            {/* Thread Header */}
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => onSelectConversation(null)}
                  aria-label="Back to inbox"
                  className="md:hidden min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => peerId && onOpenProfile(peerId)}
                  className="flex items-center gap-2.5 min-w-0 text-left"
                >
                  <Avatar
                    src={peerProfile?.avatarUrl}
                    name={peerProfile?.displayName || 'Student'}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {peerProfile?.displayName || 'Student'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      @{peerProfile?.username || 'student'}
                    </p>
                  </div>
                </button>
              </div>
            </div>

            {/* Messages Scroll Region */}
            <div
              ref={scrollContainerRef}
              className="flex-1 overflow-y-auto px-4 py-4 space-y-3 min-h-0"
            >
              {hasMoreOlder && oldestDoc && (
                <div className="text-center pb-2">
                  <button
                    type="button"
                    disabled={loadingOlder}
                    onClick={handleLoadOlder}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    {loadingOlder ? 'Loading history...' : 'Load older messages'}
                  </button>
                </div>
              )}

              {mergedMessages.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  No messages yet. Break the ice with {peerProfile?.displayName || 'your classmate'}!
                </div>
              ) : (
                mergedMessages.map((msg) => {
                  const isMine = msg.senderId === profile.uid;
                  const isReadByPeer = isMine && msg.readBy?.includes(peerId);
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[80%] sm:max-w-[70%] rounded-2xl px-3.5 py-2.5 text-sm space-y-2 ${
                          isMine
                            ? 'bg-[#2553FF] text-white rounded-br-sm shadow-xs'
                            : 'bg-[#F2F0EA] dark:bg-[#1A2232] text-[#121417] dark:text-slate-100 rounded-bl-sm'
                        }`}
                      >
                        {msg.imageUrl && isSafeUrl(msg.imageUrl) && (
                          <img
                            src={msg.imageUrl}
                            alt="Message attachment"
                            referrerPolicy="no-referrer"
                            className="rounded-xl max-h-60 object-cover"
                          />
                        )}
                        {msg.text && <p className="whitespace-pre-wrap break-words">{msg.text}</p>}
                      </div>

                      <div className="flex items-center gap-1.5 mt-1 px-1 text-[11px] text-slate-400">
                        {msg.failed ? (
                          <button
                            type="button"
                            onClick={() => dispatchMessage(msg.id, msg.text, msg.imageUrl || '', true)}
                            className="text-rose-600 dark:text-rose-400 flex items-center gap-1 font-medium hover:underline"
                          >
                            <AlertCircle className="w-3 h-3" />
                            <span>Failed · Tap to retry</span>
                            <RotateCcw className="w-3 h-3" />
                          </button>
                        ) : (
                          <>
                            <span>
                              {msg.pending ? 'Sending...' : formatRelativeTime(msg.createdAt)}
                            </span>
                            {isMine && !msg.pending && (
                              <span title={isReadByPeer ? 'Read' : 'Delivered'}>
                                {isReadByPeer ? (
                                  <CheckCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                                ) : (
                                  <Check className="w-3.5 h-3.5" />
                                )}
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Mobile Keyboard-Safe Composer */}
            <form
              onSubmit={handleSend}
              className="p-3 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-[#131822] shrink-0 pb-safe space-y-2"
            >
              {imagePickerOpen && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="url"
                      value={imageUrl}
                      onChange={(e) => setImageUrl(e.target.value)}
                      placeholder="Paste image URL, upload, or pick below"
                      className="flex-1 min-h-[38px] px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
                    />
                    <label className="min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 flex items-center cursor-pointer">
                      {uploading ? 'Uploading...' : 'File'}
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          setUploading(true);
                          setMediaError(null);
                          try {
                            const url = await uploadMediaFile(profile.uid, 'messages', file);
                            setImageUrl(url);
                          } catch (err) {
                            setMediaError(
                              err instanceof Error
                                ? `${err.message} (You can pick a campus photo below.)`
                                : 'Upload failed.',
                            );
                          } finally {
                            setUploading(false);
                          }
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setImagePickerOpen(false);
                        setImageUrl('');
                        setMediaError(null);
                      }}
                      className="p-2 text-slate-400"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex items-center gap-2 overflow-x-auto pb-1">
                    {CURATED_MEDIA_OPTIONS.map((opt) => (
                      <button
                        key={opt.url}
                        type="button"
                        onClick={() => setImageUrl(opt.url)}
                        title={opt.label}
                        className={`shrink-0 w-14 h-10 rounded-lg overflow-hidden border-2 transition-colors ${
                          imageUrl === opt.url
                            ? 'border-blue-600'
                            : 'border-slate-200 dark:border-slate-700 hover:border-blue-400'
                        }`}
                      >
                        <img
                          src={opt.url}
                          alt={opt.label}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ))}
                  </div>

                  {mediaError && <p className="text-[11px] text-rose-600">{mediaError}</p>}
                </div>
              )}

              <div className="flex items-end gap-2">
                <button
                  type="button"
                  onClick={() => setImagePickerOpen((o) => !o)}
                  aria-label="Attach image"
                  className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white shrink-0"
                >
                  <ImageIcon className="w-5 h-5" />
                </button>
                <textarea
                  rows={1}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSend(e);
                    }
                  }}
                  placeholder="Message..."
                  className="flex-1 min-h-[44px] max-h-28 px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14] resize-none focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <button
                  type="submit"
                  disabled={!draft.trim() && !imageUrl.trim()}
                  aria-label="Send message"
                  className="min-h-[44px] min-w-[48px] px-4 rounded-xl campus-btn-primary font-semibold flex items-center justify-center shrink-0 disabled:opacity-40"
                >
                  <Send className="w-4 h-4" />
                </button>
              </div>
            </form>
          </>
        )}
      </section>

      {/* New Chat Picker Modal */}
      {newChatOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#131822] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold">New direct message</h3>
              <button
                type="button"
                onClick={() => setNewChatOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="search"
              value={directoryFilter}
              onChange={(e) => setDirectoryFilter(e.target.value)}
              placeholder="Find a student by name or @handle..."
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
            />
            {chatError && <p className="text-xs text-rose-600">{chatError}</p>}
            <div className="flex-1 overflow-y-auto space-y-2">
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
                    className="w-full p-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-3 text-left"
                  >
                    <Avatar src={u.avatarUrl} name={u.displayName} size="sm" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">{u.displayName}</p>
                      <p className="text-xs text-slate-500 truncate">
                        @{u.username}
                        {u.college ? ` · ${u.college}` : ''}
                      </p>
                    </div>
                  </button>
                ))}
              {directory.length === 0 && (
                <p className="text-xs text-slate-500 py-6 text-center">
                  No other student accounts registered yet. Sign in from a second browser/incognito
                  window to test live 1-to-1 messaging!
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
