import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Gamepad2, Link2, Search, Send, Share2, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useBackButtonClose } from '../../lib/backNavigation';
import { hapticTap } from '../../lib/haptics';
import type { ArenaMode } from '../../services/arenaService';
import {
  createNotification,
  ensureConversation,
  fetchAllProfiles,
  sendDirectMessage,
} from '../../services/campuslyService';
import type { UserProfile } from '../../types/campusly';
import { Avatar } from '../Avatar';

interface ArenaInviteModalProps {
  open: boolean;
  onClose: () => void;
  gameMode: ArenaMode;
  gameTitle: string;
  roomCode: string;
}

export function ArenaInviteModal({
  open,
  onClose,
  gameMode,
  gameTitle,
  roomCode,
}: ArenaInviteModalProps) {
  const { profile, followingIds } = useAuth();
  useBackButtonClose(open, onClose);

  const [candidates, setCandidates] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [sendingIds, setSendingIds] = useState<Record<string, boolean>>({});
  const [invitedIds, setInvitedIds] = useState<Record<string, boolean>>({});
  const [copiedLink, setCopiedLink] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const copiedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, open]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
    };
  }, []);

  const inviteUrl = useMemo(() => {
    if (typeof window === 'undefined' || !roomCode) return '';
    return `${window.location.origin}/?route=arena&arenaMode=${encodeURIComponent(gameMode)}&room=${encodeURIComponent(roomCode)}`;
  }, [gameMode, roomCode]);

  useEffect(() => {
    if (!open || !profile) return;
    setErrorMsg(null);
    setLoading(true);
    let active = true;
    void fetchAllProfiles(80)
      .then((list) => {
        if (!active) return;
        const peers = list
          .filter((u) => u.uid !== profile.uid)
          .sort((a, b) => {
            const aFollow = followingIds.has(a.uid) ? 1 : 0;
            const bFollow = followingIds.has(b.uid) ? 1 : 0;
            if (aFollow !== bFollow) return bFollow - aFollow;
            return a.displayName.localeCompare(b.displayName);
          });
        setCandidates(peers);
      })
      .catch(() => {
        if (active) setErrorMsg('Could not load classmates right now.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [followingIds, open, profile]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return candidates;
    return candidates.filter(
      (u) =>
        u.displayName.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        (u.college || '').toLowerCase().includes(q),
    );
  }, [candidates, query]);

  if (!open) return null;

  const handleInviteFriend = async (friend: UserProfile) => {
    if (!profile || sendingIds[friend.uid] || invitedIds[friend.uid]) return;
    setErrorMsg(null);
    setSendingIds((prev) => ({ ...prev, [friend.uid]: true }));
    hapticTap('medium');

    try {
      const convId = await ensureConversation(profile, friend);
      const msgId = `msg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const inviteText = `🎮 Join me in ${gameTitle}! Room ${roomCode}\n${inviteUrl}`;

      await sendDirectMessage({
        conversationId: convId,
        messageId: msgId,
        sender: profile,
        recipientId: friend.uid,
        text: inviteText,
      });

      await createNotification({
        recipientId: friend.uid,
        actor: profile,
        type: 'arena',
        title: `${profile.displayName} invited you to ${gameTitle}!`,
        body: `Tap to join live room ${roomCode} right now.`,
        targetType: 'arena',
        targetId: `${gameMode}::${roomCode}`,
      });

      setInvitedIds((prev) => ({ ...prev, [friend.uid]: true }));
      hapticTap('success');
    } catch {
      setErrorMsg(`Could not send invite to ${friend.displayName}. You can still copy the invite link below.`);
    } finally {
      setSendingIds((prev) => ({ ...prev, [friend.uid]: false }));
    }
  };

  const handleCopyLink = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopiedLink(true);
      hapticTap('light');
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleNativeShare = async () => {
    if (!inviteUrl || typeof navigator === 'undefined' || !navigator.share) return;
    try {
      await navigator.share({
        title: `Join ${gameTitle} on Campusly`,
        text: `Play ${gameTitle} with me! Room code: ${roomCode}`,
        url: inviteUrl,
      });
    } catch {
      // Cancelled share
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Invite a friend to ${gameTitle}`}
      onClick={onClose}
      className="fixed inset-0 h-[100dvh] z-[100] bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md max-h-[88dvh] flex flex-col overflow-hidden bg-white dark:bg-[#101522] rounded-t-[28px] sm:rounded-[28px] border border-slate-900/10 dark:border-white/10 shadow-2xl animate-sheet-up sm:campus-modal-enter"
      >
        <div className="px-4 sm:px-5 pt-3 pb-3 border-b border-slate-900/[0.06] dark:border-white/[0.07] shrink-0 space-y-2.5">
          <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto" />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-9 h-9 rounded-xl campus-brand-gradient text-white flex items-center justify-center shrink-0 shadow-xs">
                <Gamepad2 className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <h3 className="font-display text-sm sm:text-base font-extrabold text-[#0F172A] dark:text-white truncate">
                  Invite to {gameTitle}
                </h3>
                <p className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400">
                  Room {roomCode} · 1-tap join in chat &amp; alerts
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close invite modal"
              className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-white/[0.08] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search friends or classmates..."
              className="w-full min-h-[44px] pl-9 pr-3.5 rounded-xl border border-slate-900/10 dark:border-white/10 bg-[#F6F8FC] dark:bg-[#161D2F] text-[16px] sm:text-xs text-[#0F172A] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/35"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain-sheet px-4 sm:px-5 py-3 space-y-2">
          {errorMsg && (
            <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-500/10 rounded-xl px-3 py-2">
              {errorMsg}
            </p>
          )}

          {loading ? (
            <div className="space-y-2 py-2">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-14 rounded-2xl campus-skeleton" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-8">
              {query.trim() ? 'No matching classmates found.' : 'No classmates available yet—copy the invite link below!'}
            </p>
          ) : (
            filtered.map((friend) => {
              const isSent = Boolean(invitedIds[friend.uid]);
              const isBusy = Boolean(sendingIds[friend.uid]);
              const isFriend = followingIds.has(friend.uid);
              return (
                <div
                  key={friend.uid}
                  className="p-2.5 rounded-2xl border border-slate-900/[0.06] dark:border-white/[0.08] bg-[#F8FAFC] dark:bg-[#141B2D] flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar src={friend.avatarUrl} name={friend.displayName} size="sm" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#0F172A] dark:text-white truncate">
                        {friend.displayName}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        @{friend.username}
                        {isFriend ? ' · Following' : friend.college ? ` · ${friend.college}` : ''}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isSent || isBusy}
                    onClick={() => void handleInviteFriend(friend)}
                    className={`min-h-[44px] sm:min-h-[38px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-all cursor-pointer ${
                      isSent
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25'
                        : 'campus-btn-primary disabled:opacity-60'
                    }`}
                  >
                    {isSent ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Invited</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-3.5 h-3.5" />
                        <span>{isBusy ? 'Sending...' : 'Invite'}</span>
                      </>
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="px-4 sm:px-5 py-3 border-t border-slate-900/[0.06] dark:border-white/[0.07] bg-slate-50/80 dark:bg-[#0D121E]/90 flex flex-wrap items-center gap-2 pb-sheet-safe sm:pb-3">
          <button
            type="button"
            onClick={handleCopyLink}
            className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-slate-900/12 dark:border-white/12 bg-white dark:bg-[#171E30] text-xs font-bold text-[#0F172A] dark:text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {copiedLink ? <Check className="w-4 h-4 text-emerald-500" /> : <Link2 className="w-4 h-4" />}
            <span>{copiedLink ? 'Invite Link Copied' : 'Copy Invite Link'}</span>
          </button>
          {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
            <button
              type="button"
              onClick={handleNativeShare}
              aria-label="Share invite link"
              className="min-h-[44px] px-3.5 rounded-xl border border-slate-900/12 dark:border-white/12 bg-white dark:bg-[#171E30] text-xs font-bold text-[#0F172A] dark:text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Share2 className="w-4 h-4" />
              <span>Share</span>
            </button>
          )}
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(roomCode);
                hapticTap('light');
              } catch {}
            }}
            className="min-h-[44px] px-3 rounded-xl border border-slate-900/12 dark:border-white/12 bg-white dark:bg-[#171E30] text-xs font-mono font-bold text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-1 cursor-pointer"
            title="Copy room code"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>{roomCode}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
