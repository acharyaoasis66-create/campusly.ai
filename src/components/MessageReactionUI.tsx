import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  CornerUpLeft,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useBackButtonClose } from '../lib/backNavigation';
import { hapticTap } from '../lib/haptics';
import type { DirectMessage } from '../types/campusly';
import { Avatar } from './Avatar';

export interface QuickReactionDef {
  emoji: string;
  label: string;
}

/** Exact Facebook Messenger 6-reaction set (including Sad/Crying 😢) */
export const MESSENGER_QUICK_REACTIONS: QuickReactionDef[] = [
  { emoji: '❤️', label: 'Love' },
  { emoji: '😂', label: 'Haha' },
  { emoji: '😮', label: 'Wow' },
  { emoji: '😢', label: 'Sad' },
  { emoji: '😡', label: 'Angry' },
  { emoji: '👍', label: 'Like' },
];

export interface ExtendedEmojiItem {
  emoji: string;
  keywords: string;
  category: 'Popular' | 'Faces' | 'Gestures' | 'Campus';
}

export const EXTENDED_REACTION_EMOJIS: ExtendedEmojiItem[] = [
  // Popular (😭 loudly crying right up front alongside top Messenger reactions)
  { emoji: '😭', keywords: 'cry crying sob sad tears loudly', category: 'Popular' },
  { emoji: '😢', keywords: 'cry crying tear sad', category: 'Popular' },
  { emoji: '🔥', keywords: 'fire lit hot flame', category: 'Popular' },
  { emoji: '💀', keywords: 'skull dead laughing', category: 'Popular' },
  { emoji: '🥺', keywords: 'pleading puppy eyes cute sad', category: 'Popular' },
  { emoji: '🫶', keywords: 'heart hands love', category: 'Popular' },
  { emoji: '💯', keywords: '100 hundred perfect', category: 'Popular' },
  { emoji: '🙌', keywords: 'raised hands praise celebrate', category: 'Popular' },
  { emoji: '😍', keywords: 'heart eyes love', category: 'Popular' },
  { emoji: '🤯', keywords: 'mind blown shocked', category: 'Popular' },
  { emoji: '🙏', keywords: 'please thanks pray', category: 'Popular' },
  { emoji: '🎉', keywords: 'party celebrate confetti', category: 'Popular' },
  // Faces
  { emoji: '🥹', keywords: 'holding back tears touched cry happy', category: 'Faces' },
  { emoji: '🤣', keywords: 'rofl laugh rolling', category: 'Faces' },
  { emoji: '😅', keywords: 'sweat smile nervous laugh', category: 'Faces' },
  { emoji: '😊', keywords: 'blush smile happy', category: 'Faces' },
  { emoji: '🥰', keywords: 'smiling hearts love', category: 'Faces' },
  { emoji: '😎', keywords: 'cool sunglasses', category: 'Faces' },
  { emoji: '🤔', keywords: 'thinking hmm wonder', category: 'Faces' },
  { emoji: '🫠', keywords: 'melting embarrassed', category: 'Faces' },
  { emoji: '😱', keywords: 'scream shocked omg', category: 'Faces' },
  { emoji: '😤', keywords: 'huffing frustrated proud', category: 'Faces' },
  { emoji: '😴', keywords: 'sleepy tired zzz', category: 'Faces' },
  { emoji: '🥳', keywords: 'party birthday celebrate', category: 'Faces' },
  { emoji: '😬', keywords: 'grimace awkward yikes', category: 'Faces' },
  { emoji: '🙄', keywords: 'eye roll whatever', category: 'Faces' },
  { emoji: '😔', keywords: 'pensive sad down', category: 'Faces' },
  { emoji: '😞', keywords: 'disappointed sad', category: 'Faces' },
  { emoji: '🤧', keywords: 'sneeze tissue sick cry', category: 'Faces' },
  { emoji: '🫡', keywords: 'salute respect yes sir', category: 'Faces' },
  // Gestures & Hearts
  { emoji: '👎', keywords: 'thumbs down dislike no', category: 'Gestures' },
  { emoji: '👏', keywords: 'clap applause bravo', category: 'Gestures' },
  { emoji: '🤝', keywords: 'handshake deal agree', category: 'Gestures' },
  { emoji: '✌️', keywords: 'peace victory', category: 'Gestures' },
  { emoji: '🤞', keywords: 'fingers crossed luck', category: 'Gestures' },
  { emoji: '💪', keywords: 'muscle strong flex', category: 'Gestures' },
  { emoji: '👀', keywords: 'eyes look watching', category: 'Gestures' },
  { emoji: '💔', keywords: 'broken heart sad', category: 'Gestures' },
  { emoji: '🧡', keywords: 'orange heart love', category: 'Gestures' },
  { emoji: '💙', keywords: 'blue heart love', category: 'Gestures' },
  { emoji: '✨', keywords: 'sparkles shine magic', category: 'Gestures' },
  { emoji: '⚡', keywords: 'lightning fast energy', category: 'Gestures' },
  // Campus & Fun
  { emoji: '📚', keywords: 'books study library', category: 'Campus' },
  { emoji: '☕️', keywords: 'coffee cafe caffeine', category: 'Campus' },
  { emoji: '💻', keywords: 'laptop code study', category: 'Campus' },
  { emoji: '🚀', keywords: 'rocket launch go', category: 'Campus' },
  { emoji: '🏆', keywords: 'trophy win award', category: 'Campus' },
  { emoji: '🍕', keywords: 'pizza food', category: 'Campus' },
  { emoji: '🎧', keywords: 'headphones music', category: 'Campus' },
  { emoji: '✅', keywords: 'check done yes', category: 'Campus' },
];

export interface ReactorProfileInfo {
  uid: string;
  displayName: string;
  username: string;
  avatarUrl: string;
}

interface MoreReactionsPickerProps {
  open: boolean;
  currentUserReaction?: string;
  onSelectEmoji: (emoji: string) => void;
  onClose: () => void;
}

export function MoreReactionsPicker({
  open,
  currentUserReaction,
  onSelectEmoji,
  onClose,
}: MoreReactionsPickerProps) {
  const [query, setQuery] = useState('');
  const [activeCat, setActiveCat] = useState<'All' | 'Popular' | 'Faces' | 'Gestures' | 'Campus'>(
    'All',
  );

  useBackButtonClose(open, onClose);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setActiveCat('All');
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return EXTENDED_REACTION_EMOJIS.filter((item) => {
      if (!q && activeCat !== 'All' && item.category !== activeCat) return false;
      if (!q) return true;
      return item.emoji.includes(q) || item.keywords.includes(q);
    });
  }, [query, activeCat]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="More reactions"
      onClick={onClose}
      className="fixed inset-0 z-[105] h-[100dvh] bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-[380px] bg-white dark:bg-[#141B2B] border border-slate-900/10 dark:border-white/12 rounded-t-[28px] sm:rounded-[26px] shadow-2xl overflow-hidden flex flex-col max-h-[76dvh] animate-sheet-up pb-safe"
      >
        <div className="sm:hidden pt-2.5 pb-1 flex justify-center">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-600" />
        </div>

        {/* Header */}
        <div className="px-4 pt-3 pb-2.5 flex items-center justify-between gap-2">
          <h3 className="font-display text-[15px] font-bold text-slate-950 dark:text-white">
            React to message
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close reactions picker"
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search input */}
        <div className="px-4 pb-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search emoji (e.g. cry, laugh, fire)..."
              className="w-full min-h-[38px] pl-9 pr-3 py-1.5 text-[16px] sm:text-xs rounded-full bg-slate-100 dark:bg-white/[0.07] border border-slate-900/[0.05] dark:border-white/[0.08] text-slate-950 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#1A63F5]"
            />
          </div>
        </div>

        {/* Quick Messenger Row */}
        {!query.trim() && (
          <div className="px-4 pb-2.5 flex items-center justify-between gap-1 border-b border-slate-900/[0.06] dark:border-white/[0.07]">
            {MESSENGER_QUICK_REACTIONS.map((r) => {
              const selected = currentUserReaction === r.emoji;
              return (
                <button
                  key={r.emoji}
                  type="button"
                  onClick={() => {
                    hapticTap('light');
                    onSelectEmoji(r.emoji);
                    onClose();
                  }}
                  title={r.label}
                  className={`w-11 h-11 rounded-full text-[24px] flex items-center justify-center transition-transform hover:scale-120 active:scale-90 cursor-pointer ${
                    selected
                      ? 'bg-[#1A63F5]/14 dark:bg-blue-500/25 ring-2 ring-[#1A63F5]/50'
                      : 'hover:bg-slate-100 dark:hover:bg-white/10'
                  }`}
                >
                  {r.emoji}
                </button>
              );
            })}
          </div>
        )}

        {/* Category Filter Tabs */}
        {!query.trim() && (
          <div className="px-4 pt-2 pb-1 flex items-center gap-1 overflow-x-auto no-scrollbar shrink-0">
            {(['All', 'Popular', 'Faces', 'Gestures', 'Campus'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCat(cat)}
                className={`px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  activeCat === cat
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950'
                    : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/8'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        )}

        {/* Emoji Grid */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-3 py-2.5">
          {filtered.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No matching emojis found
            </p>
          ) : (
            <div className="grid grid-cols-6 sm:grid-cols-7 gap-1">
              {filtered.map((item) => {
                const selected = currentUserReaction === item.emoji;
                return (
                  <button
                    key={item.emoji}
                    type="button"
                    onClick={() => {
                      hapticTap('light');
                      onSelectEmoji(item.emoji);
                      onClose();
                    }}
                    className={`h-11 rounded-2xl text-[24px] flex items-center justify-center transition-transform hover:scale-120 active:scale-90 cursor-pointer ${
                      selected
                        ? 'bg-[#1A63F5]/14 dark:bg-blue-500/25 ring-2 ring-[#1A63F5]/45'
                        : 'hover:bg-slate-100 dark:hover:bg-white/10'
                    }`}
                  >
                    {item.emoji}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

interface MessageLongPressOverlayProps {
  message: DirectMessage | null;
  senderName: string;
  isMine: boolean;
  currentUserReaction?: string;
  onReact: (emoji: string) => void;
  onOpenMoreReactions: () => void;
  onReply: () => void;
  onCopy?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  onClose: () => void;
}

/**
 * Authentic Facebook Messenger Long-Press Focus Overlay:
 * - Dimmed frosted backdrop
 * - Floating white/dark reaction pill with hover/tap scale magnification + tooltip labels + "+" more button
 * - Focused preview of the pressed message bubble
 * - Bottom Messenger-style action bar (Reply, Copy, Edit, Unsend)
 */
export function MessageLongPressOverlay({
  message,
  senderName,
  isMine,
  currentUserReaction,
  onReact,
  onOpenMoreReactions,
  onReply,
  onCopy,
  onEdit,
  onDelete,
  onClose,
}: MessageLongPressOverlayProps) {
  const [hoveredLabel, setHoveredLabel] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const copyCloseTimerRef = useRef<number | null>(null);

  useBackButtonClose(Boolean(message), onClose);

  useEffect(() => {
    if (!message) {
      if (copyCloseTimerRef.current !== null) {
        window.clearTimeout(copyCloseTimerRef.current);
        copyCloseTimerRef.current = null;
      }
      setHoveredLabel(null);
      setCopied(false);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (copyCloseTimerRef.current !== null) {
        window.clearTimeout(copyCloseTimerRef.current);
        copyCloseTimerRef.current = null;
      }
    };
  }, [message, onClose]);

  if (!message || typeof document === 'undefined') return null;

  const previewText =
    message.text || (message.imageUrl ? 'Photo' : message.fileName || 'Attachment');

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Message reactions and actions"
      onClick={onClose}
      className="fixed inset-0 z-[100] h-[100dvh] bg-slate-950/55 backdrop-blur-md flex flex-col justify-between p-4 pt-safe pb-safe animate-campus-fade"
    >
      {/* Top spacer for balanced vertical framing */}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={onClose}
          aria-label="Dismiss"
          className="w-9 h-9 rounded-full bg-black/35 text-white/90 hover:bg-black/50 flex items-center justify-center cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Center Stage: Floating Facebook Messenger Reaction Pill + Focused Bubble Preview */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-md mx-auto flex flex-col gap-3 ${
          isMine ? 'items-end' : 'items-start'
        }`}
      >
        {/* Floating Facebook Messenger Reaction Bar */}
        <div className="relative self-center sm:self-auto">
          {hoveredLabel && (
            <div className="pointer-events-none absolute -top-8 left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-full bg-slate-950/90 text-white text-[11px] font-semibold whitespace-nowrap shadow-md">
              {hoveredLabel}
            </div>
          )}
          <div className="flex items-center gap-0.5 sm:gap-1 px-2 py-1.5 rounded-full bg-white dark:bg-[#1B2335] border border-slate-900/[0.08] dark:border-white/[0.12] shadow-[0_14px_40px_-8px_rgba(0,0,0,0.45)] campus-reaction-bar-enter">
            {MESSENGER_QUICK_REACTIONS.map((item, idx) => {
              const selected = currentUserReaction === item.emoji;
              return (
                <button
                  key={item.emoji}
                  type="button"
                  style={{ animationDelay: `${idx * 26}ms` }}
                  onMouseEnter={() => setHoveredLabel(item.label)}
                  onMouseLeave={() => setHoveredLabel(null)}
                  onClick={() => {
                    hapticTap('medium');
                    onReact(item.emoji);
                    onClose();
                  }}
                  aria-label={item.label}
                  className={`relative w-11 h-11 rounded-full text-[26px] leading-none flex items-center justify-center transition-transform duration-150 hover:scale-[1.32] hover:-translate-y-1.5 active:scale-95 cursor-pointer campus-reaction-emoji-pop ${
                    selected
                      ? 'bg-[#1A63F5]/14 dark:bg-blue-500/25 ring-2 ring-[#1A63F5]/55'
                      : ''
                  }`}
                >
                  <span>{item.emoji}</span>
                  {selected && (
                    <span className="absolute -bottom-0.5 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-[#1A63F5] dark:bg-blue-400" />
                  )}
                </button>
              );
            })}

            {/* Facebook Messenger "+" More Reactions Button */}
            <button
              type="button"
              onMouseEnter={() => setHoveredLabel('More reactions')}
              onMouseLeave={() => setHoveredLabel(null)}
              onClick={() => {
                hapticTap('light');
                onOpenMoreReactions();
              }}
              aria-label="More reactions"
              className="w-10 h-10 ml-0.5 rounded-full bg-slate-100 dark:bg-white/[0.1] hover:bg-slate-200 dark:hover:bg-white/[0.18] text-slate-600 dark:text-slate-200 flex items-center justify-center transition-transform hover:scale-110 active:scale-95 cursor-pointer"
            >
              <Plus className="w-5 h-5 stroke-[2.3]" />
            </button>
          </div>
        </div>

        {/* Focused Message Bubble Snapshot */}
        <div
          className={`max-w-[86%] px-4 py-2.5 rounded-[22px] text-[14.5px] leading-relaxed shadow-2xl ${
            isMine
              ? 'campus-msg-sent text-white rounded-br-[6px]'
              : 'bg-white dark:bg-[#182135] text-slate-950 dark:text-white rounded-bl-[6px] border border-white/15'
          }`}
        >
          {!isMine && (
            <p className="text-[11px] font-semibold opacity-70 mb-0.5">{senderName}</p>
          )}
          {message.imageUrl && (
            <img
              src={message.imageUrl}
              alt="Message media"
              referrerPolicy="no-referrer"
              className="rounded-xl max-h-40 w-auto object-cover mb-1.5"
            />
          )}
          <p className="line-clamp-5 whitespace-pre-wrap break-words">{previewText}</p>
        </div>
      </div>

      {/* Bottom Messenger Action Strip */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md mx-auto rounded-[24px] bg-white/95 dark:bg-[#141B2B]/95 backdrop-blur-xl border border-slate-900/10 dark:border-white/12 shadow-2xl p-1.5 animate-sheet-up"
      >
        <div className="grid grid-flow-col auto-cols-fr gap-1">
          <button
            type="button"
            onClick={() => {
              hapticTap('light');
              onReply();
              onClose();
            }}
            className="min-h-[54px] px-2 py-2 rounded-2xl hover:bg-slate-100 dark:hover:bg-white/[0.08] flex flex-col items-center justify-center gap-1 text-slate-800 dark:text-slate-100 active:scale-95 transition-all cursor-pointer"
          >
            <CornerUpLeft className="w-5 h-5" />
            <span className="text-[11px] font-semibold">Reply</span>
          </button>

          {onCopy && message.text && (
            <button
              type="button"
              onClick={() => {
                if (copied) return;
                hapticTap('light');
                onCopy();
                setCopied(true);
                if (copyCloseTimerRef.current !== null) {
                  window.clearTimeout(copyCloseTimerRef.current);
                }
                copyCloseTimerRef.current = window.setTimeout(() => {
                  copyCloseTimerRef.current = null;
                  onClose();
                }, 380);
              }}
              className="min-h-[54px] px-2 py-2 rounded-2xl hover:bg-slate-100 dark:hover:bg-white/[0.08] flex flex-col items-center justify-center gap-1 text-slate-800 dark:text-slate-100 active:scale-95 transition-all cursor-pointer"
            >
              {copied ? (
                <Check className="w-5 h-5 text-emerald-500" />
              ) : (
                <Copy className="w-5 h-5" />
              )}
              <span className="text-[11px] font-semibold">{copied ? 'Copied' : 'Copy'}</span>
            </button>
          )}

          {isMine && onEdit && message.text && (
            <button
              type="button"
              onClick={() => {
                hapticTap('light');
                onEdit();
                onClose();
              }}
              className="min-h-[54px] px-2 py-2 rounded-2xl hover:bg-slate-100 dark:hover:bg-white/[0.08] flex flex-col items-center justify-center gap-1 text-slate-800 dark:text-slate-100 active:scale-95 transition-all cursor-pointer"
            >
              <Pencil className="w-5 h-5" />
              <span className="text-[11px] font-semibold">Edit</span>
            </button>
          )}

          {isMine && onDelete && (
            <button
              type="button"
              onClick={() => {
                hapticTap('medium');
                onDelete();
                onClose();
              }}
              className="min-h-[54px] px-2 py-2 rounded-2xl hover:bg-rose-50 dark:hover:bg-rose-500/15 flex flex-col items-center justify-center gap-1 text-rose-600 dark:text-rose-400 active:scale-95 transition-all cursor-pointer"
            >
              <Trash2 className="w-5 h-5" />
              <span className="text-[11px] font-semibold">Unsend</span>
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

interface MessageReactionsSheetProps {
  message: DirectMessage | null;
  currentUid: string;
  resolveProfile: (uid: string) => ReactorProfileInfo;
  onRemoveOwnReaction: (msg: DirectMessage, emoji: string) => void;
  onOpenProfile: (uid: string) => void;
  onClose: () => void;
}

/**
 * Exact Facebook Messenger "Reactions" Inspector Sheet:
 * - Tabs: "All <count>" + one tab per emoji with count and blue bottom underline
 * - Scrollable list of everyone who reacted with avatar, name, and big emoji on the right
 * - Tapping your own reaction row removes your reaction ("Tap to remove")
 * - Tapping a classmate's row opens their profile
 */
export function MessageReactionsSheet({
  message,
  currentUid,
  resolveProfile,
  onRemoveOwnReaction,
  onOpenProfile,
  onClose,
}: MessageReactionsSheetProps) {
  const [selectedTab, setSelectedTab] = useState<'all' | string>('all');

  useBackButtonClose(Boolean(message), onClose);

  useEffect(() => {
    setSelectedTab('all');
  }, [message?.id]);

  useEffect(() => {
    if (!message) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [message, onClose]);

  const entries = useMemo(() => {
    if (!message?.reactions) return [];
    const list = Object.entries(message.reactions).map(([uid, emoji]) => ({
      uid,
      emoji,
      isMe: uid === currentUid,
      user: resolveProfile(uid),
    }));
    // Put current user first (exact Facebook Messenger convention)
    list.sort((a, b) => Number(b.isMe) - Number(a.isMe));
    return list;
  }, [message, currentUid, resolveProfile]);

  const emojiTabs = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of entries) {
      counts.set(item.emoji, (counts.get(item.emoji) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [entries]);

  // If the user removes the last reaction of a filtered emoji tab, fall back to 'all' (or close if 0 left)
  useEffect(() => {
    if (!message) return;
    if (entries.length === 0) {
      onClose();
      return;
    }
    if (selectedTab !== 'all' && !emojiTabs.some(([e]) => e === selectedTab)) {
      setSelectedTab('all');
    }
  }, [entries.length, emojiTabs, selectedTab, message, onClose]);

  if (!message || entries.length === 0 || typeof document === 'undefined') return null;

  const visibleEntries =
    selectedTab === 'all' ? entries : entries.filter((e) => e.emoji === selectedTab);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Message reactions"
      onClick={onClose}
      className="fixed inset-0 z-[100] h-[100dvh] bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-[400px] bg-white dark:bg-[#141B2B] border border-slate-900/10 dark:border-white/12 rounded-t-[28px] sm:rounded-[26px] shadow-2xl overflow-hidden flex flex-col max-h-[70dvh] animate-sheet-up pb-safe"
      >
        <div className="sm:hidden pt-2.5 pb-1 flex justify-center">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-600" />
        </div>

        {/* Header */}
        <div className="px-5 pt-3 pb-2 flex items-center justify-between">
          <h3 className="font-display text-[16px] font-bold text-slate-950 dark:text-white">
            Reactions
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close reactions list"
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Facebook-Style Reaction Tabs (All + per emoji) */}
        <div className="px-4 border-b border-slate-900/[0.08] dark:border-white/[0.09] flex items-center gap-1 overflow-x-auto no-scrollbar shrink-0">
          <button
            type="button"
            onClick={() => {
              hapticTap('light');
              setSelectedTab('all');
            }}
            className={`relative px-3.5 py-2.5 text-[13px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              selectedTab === 'all'
                ? 'text-[#1A63F5] dark:text-blue-400'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <span className="tabular-nums">All {entries.length}</span>
            {selectedTab === 'all' && (
              <span className="absolute bottom-0 left-2 right-2 h-[3px] rounded-t-full bg-[#1A63F5] dark:bg-blue-400" />
            )}
          </button>

          {emojiTabs.map(([emoji, count]) => {
            const active = selectedTab === emoji;
            return (
              <button
                key={emoji}
                type="button"
                onClick={() => {
                  hapticTap('light');
                  setSelectedTab(emoji);
                }}
                className={`relative px-3 py-2.5 text-[13px] font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'text-[#1A63F5] dark:text-blue-400'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <span className="text-[16px] leading-none">{emoji}</span>
                <span className="tabular-nums">{count}</span>
                {active && (
                  <span className="absolute bottom-0 left-2 right-2 h-[3px] rounded-t-full bg-[#1A63F5] dark:bg-blue-400" />
                )}
              </button>
            );
          })}
        </div>

        {/* Reactor Rows */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-2.5 space-y-0.5">
          {visibleEntries.map((entry) => (
            <button
              key={`${entry.uid}-${entry.emoji}`}
              type="button"
              onClick={() => {
                hapticTap('light');
                if (entry.isMe) {
                  onRemoveOwnReaction(message, entry.emoji);
                } else {
                  onClose();
                  onOpenProfile(entry.uid);
                }
              }}
              className="w-full px-3 py-2.5 rounded-2xl hover:bg-slate-100/90 dark:hover:bg-white/[0.06] active:scale-[0.99] flex items-center justify-between gap-3 text-left transition-all cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Avatar
                  src={entry.user.avatarUrl}
                  name={entry.user.displayName}
                  size="sm"
                />
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold text-slate-950 dark:text-white truncate">
                    {entry.isMe ? `${entry.user.displayName} (You)` : entry.user.displayName}
                  </p>
                  <p className="text-[11.5px] text-slate-500 dark:text-slate-400 truncate">
                    {entry.isMe ? 'Tap to remove' : `@${entry.user.username}`}
                  </p>
                </div>
              </div>
              <span className="text-[24px] leading-none shrink-0">{entry.emoji}</span>
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
