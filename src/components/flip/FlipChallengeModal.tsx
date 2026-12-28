import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  Link2,
  Play,
  Search,
  Send,
  Share2,
  Swords,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useBackButtonClose } from '../../lib/backNavigation';
import { hapticTap } from '../../lib/haptics';
import {
  createNotification,
  ensureConversation,
  fetchAllProfiles,
  sendDirectMessage,
} from '../../services/campuslyService';
import {
  buildFlipChallengeUrl,
  sanitizeFlipRoomCode,
} from '../../services/flipChallengeService';
import type { UserProfile } from '../../types/campusly';
import { Avatar } from '../Avatar';
import { useFlipChallenge } from './FlipChallengeContext';

export function FlipChallengeModal() {
  const { profile, followingIds } = useAuth();
  const ctx = useFlipChallenge();
  const request = ctx?.modalRequest || null;
  const open = Boolean(request);
  const activeChallenge =
    ctx?.challenge && request && ctx.challenge.gameId === request.game.id
      ? ctx.challenge
      : null;

  useBackButtonClose(open, () => ctx?.closeChallengeModal());

  const [candidates, setCandidates] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [roomInput, setRoomInput] = useState('');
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
        ctx?.closeChallengeModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [ctx, open]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open || !profile) return;
    setErrorMsg(null);
    setInvitedIds({});
    setRoomInput('');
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
        if (active) setErrorMsg('Could not load classmates right now. You can still share the link.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [followingIds, open, profile]);

  const inviteUrl = useMemo(() => {
    if (!request) return '';
    return buildFlipChallengeUrl({
      gameId: request.game.id,
      roomCode: request.roomCode,
      challengerName: profile?.displayName || 'A friend',
      targetScore: request.targetScore,
    });
  }, [profile?.displayName, request]);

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

  if (!open || !request || !ctx) return null;

  const targetLabel =
    request.targetScore && request.targetScore > 0
      ? `Beat ${request.targetScore}${request.game.unitLabel || ''}`
      : 'Live 1v1 Duel';

  const handleInviteFriend = async (friend: UserProfile) => {
    if (!profile || sendingIds[friend.uid] || invitedIds[friend.uid]) return;
    setErrorMsg(null);
    setSendingIds((prev) => ({ ...prev, [friend.uid]: true }));
    hapticTap('medium');

    try {
      const convId = await ensureConversation(profile, friend);
      const msgId = `msg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const scoreBit =
        request.targetScore && request.targetScore > 0
          ? ` — Beat ${request.targetScore}${request.game.unitLabel || ''}!`
          : ' — Live 1v1!';
      const inviteText = `⚔️ I challenge you to ${request.game.title}${scoreBit}\nRoom ${request.roomCode}\n${inviteUrl}`;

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
        title: `${profile.displayName} challenged you in ${request.game.title}!`,
        body:
          request.targetScore && request.targetScore > 0
            ? `Beat ${request.targetScore}${request.game.unitLabel || ''} in Room ${request.roomCode}.`
            : `Tap to enter live 1v1 Room ${request.roomCode}.`,
        targetType: 'arena',
        targetId: `flip::${request.game.id}::${request.roomCode}::${request.targetScore || 0}`,
      });

      setInvitedIds((prev) => ({ ...prev, [friend.uid]: true }));
      hapticTap('success');
    } catch {
      setErrorMsg(`Could not DM ${friend.displayName}. Copy the challenge link below instead.`);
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
        title: `${request.game.title} — Campusly 1v1 Challenge`,
        text:
          request.targetScore && request.targetScore > 0
            ? `Can you beat ${request.targetScore}${request.game.unitLabel || ''} in ${request.game.title}? Room ${request.roomCode}`
            : `1v1 me in ${request.game.title} on Campusly! Room ${request.roomCode}`,
        url: inviteUrl,
      });
    } catch {
      // Share cancelled
    }
  };

  const handleJoinCode = () => {
    const clean = sanitizeFlipRoomCode(roomInput);
    if (clean.length < 4) {
      setErrorMsg('Enter a valid 5-character room code.');
      return;
    }
    hapticTap('medium');
    ctx.joinChallenge({
      gameId: request.game.id,
      roomCode: clean,
      role: 'guest',
    });
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Challenge a friend in ${request.game.title}`}
      data-no-flip-swipe="true"
      className="fixed inset-0 z-[95] bg-black/82 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={() => ctx.closeChallengeModal()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md max-h-[88dvh] rounded-t-[26px] sm:rounded-[26px] bg-[#0B1020] border border-white/15 text-white flex flex-col overflow-hidden shadow-2xl pb-[env(safe-area-inset-bottom,0px)]"
      >
        {/* Header */}
        <div className="shrink-0 p-4 border-b border-white/10 flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border border-white/20"
              style={{ background: `${request.game.accent}28`, color: request.game.accent }}
            >
              <Swords className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <p className="font-display text-base font-black leading-tight truncate">
                Challenge · {request.game.title}
              </p>
              <p className="text-[11px] font-bold text-white/65 mt-0.5 tabular-nums">
                Room <span className="font-mono text-white">{request.roomCode}</span> · {targetLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => ctx.closeChallengeModal()}
            aria-label="Close challenge modal"
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Live opponent status strip */}
        <div
          className={`shrink-0 mx-4 mt-3 px-3.5 py-2.5 rounded-2xl border flex items-center justify-between gap-2 ${
            activeChallenge?.opponentConnected
              ? 'bg-emerald-500/15 border-emerald-400/40'
              : 'bg-white/[0.05] border-white/10'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                activeChallenge?.opponentConnected
                  ? 'bg-emerald-400 animate-pulse'
                  : 'bg-amber-400'
              }`}
            />
            <p className="text-xs font-bold truncate">
              {activeChallenge?.opponentConnected
                ? `${activeChallenge.opponentName || 'Opponent'} joined — Ready!`
                : activeChallenge?.connectionStatus === 'error'
                  ? 'Room link ready (share below)'
                  : 'Waiting for a friend to join live...'}
            </p>
          </div>
          {activeChallenge?.opponentConnected && (
            <button
              type="button"
              onClick={() => {
                hapticTap('medium');
                ctx.triggerMatchStart();
              }}
              className="shrink-0 min-h-[34px] px-3.5 rounded-full bg-emerald-400 text-[#052E16] text-[11px] font-black inline-flex items-center gap-1 cursor-pointer active:scale-95"
            >
              <Play className="w-3 h-3 fill-current" />
              START DUEL
            </button>
          )}
        </div>

        {/* Share link actions */}
        <div className="shrink-0 px-4 pt-3 flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCopyLink()}
            className="flex-1 min-h-[42px] px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98]"
          >
            {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedLink ? 'Link Copied!' : 'Copy Challenge Link'}
          </button>
          {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
            <button
              type="button"
              onClick={() => void handleNativeShare()}
              className="min-h-[42px] px-3.5 rounded-xl bg-[#FF5C35] hover:bg-[#ff6d4a] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98]"
            >
              <Share2 className="w-3.5 h-3.5" />
              Share
            </button>
          )}
        </div>

        {/* Join existing room code */}
        <div className="shrink-0 px-4 pt-2.5 flex items-center gap-2">
          <div className="relative flex-1">
            <Link2 className="w-3.5 h-3.5 text-white/45 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={roomInput}
              onChange={(e) => setRoomInput(sanitizeFlipRoomCode(e.target.value))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleJoinCode();
              }}
              placeholder="Have a room code? e.g. K9P2W"
              maxLength={8}
              className="w-full min-h-[38px] pl-8 pr-3 rounded-xl bg-black/35 border border-white/15 text-xs font-mono font-bold text-white placeholder:font-sans placeholder:font-normal placeholder:text-white/40 focus:outline-none focus:border-white/40"
            />
          </div>
          <button
            type="button"
            onClick={handleJoinCode}
            disabled={roomInput.length < 4}
            className="min-h-[38px] px-3.5 rounded-xl bg-white text-[#0F172A] text-xs font-black disabled:opacity-40 cursor-pointer"
          >
            Join
          </button>
        </div>

        {/* Search friends */}
        <div className="shrink-0 px-4 pt-3 pb-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-white/45 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search friends on Campusly..."
              className="w-full min-h-[38px] pl-8 pr-3 rounded-xl bg-white/[0.06] border border-white/12 text-xs font-medium text-white placeholder:text-white/45 focus:outline-none focus:border-white/35"
            />
          </div>
        </div>

        {errorMsg && (
          <p className="shrink-0 px-4 pb-1.5 text-[11px] font-medium text-rose-300">{errorMsg}</p>
        )}

        {/* Friend list */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 pb-4 space-y-1.5">
          {loading ? (
            <p className="text-xs text-white/55 text-center py-6">Loading classmates...</p>
          ) : filtered.length === 0 ? (
            <div className="text-center py-6 space-y-1">
              <Users className="w-6 h-6 text-white/35 mx-auto" />
              <p className="text-xs text-white/60">
                No classmates found — copy the link above and drop it in any group chat!
              </p>
            </div>
          ) : (
            filtered.map((friend) => {
              const sending = Boolean(sendingIds[friend.uid]);
              const invited = Boolean(invitedIds[friend.uid]);
              return (
                <div
                  key={friend.uid}
                  className="flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07]"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar src={friend.avatarUrl} name={friend.displayName} size="sm" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white truncate">{friend.displayName}</p>
                      <p className="text-[11px] text-white/55 truncate">@{friend.username}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={sending || invited}
                    onClick={() => void handleInviteFriend(friend)}
                    className={`shrink-0 min-h-[34px] px-3 rounded-full text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer transition-all active:scale-95 disabled:cursor-default ${
                      invited
                        ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-300'
                        : 'bg-white text-[#0F172A] hover:bg-white/90'
                    }`}
                  >
                    {invited ? (
                      <>
                        <Check className="w-3 h-3" />
                        Sent
                      </>
                    ) : sending ? (
                      'Sending...'
                    ) : (
                      <>
                        <Send className="w-3 h-3" />
                        Challenge
                      </>
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
