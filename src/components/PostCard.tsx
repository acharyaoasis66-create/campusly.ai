import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  ExternalLink,
  Flag,
  Heart,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Share2,
  SmilePlus,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { useMentionInput } from '../hooks/useMentionInput';
import { EMPTY_REACTIONS, formatRelativeTime, isSafeUrl, REACTIONS } from '../lib/constants';
import { emitPipEvent } from '../lib/pipEvents';
import { recordLoopAction } from '../lib/retentionLoop';
import {
  castPollVote,
  deletePost,
  getUserPollVote,
  getUserPostReaction,
  submitReport,
  toggleBookmark,
  togglePostReaction,
  updatePostContent,
} from '../services/campuslyService';
import type { Post, ReactionCounts, ReactionType } from '../types/campusly';
import { Avatar } from './Avatar';
import { ImageLightbox } from './ImageLightbox';
import { MentionAutocomplete } from './MentionAutocomplete';
import { MentionText } from './MentionText';
import { PostCommentsModal } from './PostCommentsModal';
import { VerifiedBadge } from './VerifiedBadge';

interface PostCardProps {
  post: Post;
  onOpenProfile: (uid: string) => void;
  onOpenCommunity?: (communityId: string) => void;
  onDeleted?: (postId: string) => void;
  isHighlighted?: boolean;
  highlightedCommentId?: string | null;
}

export const PostCard = memo(function PostCard({
  post,
  onOpenProfile,
  onOpenCommunity,
  onDeleted,
  isHighlighted = false,
  highlightedCommentId = null,
}: PostCardProps) {
  const { profile, privateSettings, bookmarkedPostIds, optimisticToggleBookmark } = useAuth();
  const { showToast } = useToast();
  const cardRef = useRef<HTMLElement | null>(null);
  const [hasEnteredViewport, setHasEnteredViewport] = useState(isHighlighted);
  const [counts, setCounts] = useState<ReactionCounts>(post.reactionCounts || EMPTY_REACTIONS);
  const [userReaction, setUserReaction] = useState<ReactionType | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  const [pollOptions, setPollOptions] = useState(post.pollOptions || []);
  const [pollTotalVotes, setPollTotalVotes] = useState(post.pollTotalVotes || 0);
  const [votedOptionId, setVotedOptionId] = useState<string | null>(null);

  const [commentsOpen, setCommentsOpen] = useState(Boolean(highlightedCommentId));

  const [menuOpen, setMenuOpen] = useState(false);
  const [isEditingPost, setIsEditingPost] = useState(false);
  const [editContent, setEditContent] = useState(post.content);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [copiedShare, setCopiedShare] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('Spam or misleading');
  const [reportDone, setReportDone] = useState(false);
  const [submittingReport, setSubmittingReport] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [brokenImages, setBrokenImages] = useState<Set<number>>(new Set());
  const [heartBurstIdx, setHeartBurstIdx] = useState<number | null>(null);
  const [reactPopTick, setReactPopTick] = useState(0);
  const lastImageTapRef = useRef<{ idx: number; time: number }>({ idx: -1, time: 0 });
  const longPressTimerRef = useRef<number | null>(null);
  const tapTimerRef = useRef<number | null>(null);
  const burstTimerRef = useRef<number | null>(null);
  const shareTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current !== null) window.clearTimeout(longPressTimerRef.current);
      if (tapTimerRef.current !== null) window.clearTimeout(tapTimerRef.current);
      if (burstTimerRef.current !== null) window.clearTimeout(burstTimerRef.current);
      if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!menuOpen && !pickerOpen) return undefined;
    const onPointerDown = (e: PointerEvent) => {
      if (!cardRef.current?.contains(e.target as Node)) {
        setMenuOpen(false);
        setPickerOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setPickerOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen, pickerOpen]);

  const editPostMention = useMentionInput({
    value: editContent,
    onChange: setEditContent,
    initialMentions: post.mentions || [],
  });

  const isAuthor = profile?.uid === post.authorId;
  const isBookmarked = bookmarkedPostIds.has(post.id);

  useEffect(() => {
    if (highlightedCommentId) {
      setCommentsOpen(true);
    }
  }, [highlightedCommentId]);

  useEffect(() => {
    setCounts(post.reactionCounts || EMPTY_REACTIONS);
    setPollOptions(post.pollOptions || []);
    setPollTotalVotes(post.pollTotalVotes || 0);
  }, [post.reactionCounts, post.pollOptions, post.pollTotalVotes]);

  useEffect(() => {
    if (hasEnteredViewport) return;
    const node = cardRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setHasEnteredViewport(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setHasEnteredViewport(true);
          observer.disconnect();
        }
      },
      { rootMargin: '260px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasEnteredViewport]);

  useEffect(() => {
    if (!profile || !hasEnteredViewport) return;
    let active = true;
    getUserPostReaction(post.id, profile.uid).then((r) => {
      if (active) setUserReaction(r);
    });
    if (post.type === 'poll') {
      getUserPollVote(post.id, profile.uid).then((optId) => {
        if (active) setVotedOptionId(optId);
      });
    }
    return () => {
      active = false;
    };
  }, [post.id, post.type, profile, hasEnteredViewport]);

  const totalReactions = useMemo(
    () => Object.values(counts).reduce((sum, val) => sum + (val || 0), 0),
    [counts],
  );

  const activeReactionMeta = REACTIONS.find((r) => r.type === userReaction);

  const handleReact = async (type: ReactionType) => {
    if (!profile) return;
    setPickerOpen(false);
    const prevReaction = userReaction;
    const prevCounts = { ...counts };
    const nextReaction: ReactionType | null = prevReaction === type ? null : type;

    const nextCounts = { ...counts };
    if (prevReaction) {
      nextCounts[prevReaction] = Math.max(0, (nextCounts[prevReaction] || 0) - 1);
    }
    if (nextReaction) {
      nextCounts[nextReaction] = (nextCounts[nextReaction] || 0) + 1;
    }

    // Immediate optimistic update + pop animation
    setUserReaction(nextReaction);
    setCounts(nextCounts);
    if (nextReaction) {
      setReactPopTick((t) => t + 1);
      emitPipEvent({ type: 'reaction_sent' });
      recordLoopAction(profile.uid, 'react');
    }

    try {
      await togglePostReaction({
        post,
        actor: profile,
        prevReaction,
        nextReaction,
        nextCounts,
      });
    } catch {
      // Rollback on failure
      setUserReaction(prevReaction);
      setCounts(prevCounts);
    }
  };

  const handleVote = async (optionId: string) => {
    if (!profile || votedOptionId) return;
    const prevOpts = pollOptions;
    const prevTotal = pollTotalVotes;

    setVotedOptionId(optionId);
    setPollOptions((opts) =>
      opts.map((o) => (o.id === optionId ? { ...o, votes: o.votes + 1 } : o)),
    );
    setPollTotalVotes((t) => t + 1);

    try {
      await castPollVote(post.id, profile.uid, optionId);
      recordLoopAction(profile.uid, 'vote');
    } catch {
      setVotedOptionId(null);
      setPollOptions(prevOpts);
      setPollTotalVotes(prevTotal);
    }
  };

  const handleBookmark = async () => {
    if (!profile) return;
    const wasBookmarked = isBookmarked;
    optimisticToggleBookmark(post.id);
    try {
      await toggleBookmark(profile.uid, post.id, wasBookmarked);
      if (!wasBookmarked) {
        recordLoopAction(profile.uid, 'save');
      }
      showToast({
        id: `bookmark-${post.id}`,
        title: wasBookmarked ? 'Removed from saved' : 'Saved post',
        tone: wasBookmarked ? 'default' : 'success',
      });
    } catch {
      optimisticToggleBookmark(post.id);
      showToast({ title: 'Could not update saved state', tone: 'error' });
    }
  };

  const handleSaveEdit = async () => {
    if (!editContent.trim()) return;
    setActionError(null);
    try {
      await updatePostContent(post.id, {
        content: editContent,
        mentions: editPostMention.mentions,
      });
      setIsEditingPost(false);
      showToast({ title: 'Post updated', tone: 'success' });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to save post edits.');
    }
  };

  const handleDelete = async () => {
    setMenuOpen(false);
    setActionError(null);
    try {
      await deletePost(post.id);
      onDeleted?.(post.id);
      showToast({ title: 'Post deleted' });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to delete post.');
    }
  };

  const handleShare = async () => {
    const shareUrl = `${window.location.origin}/?post=${post.id}`;
    const shareText = `${post.authorDisplayName} on Campusly: ${post.content.slice(0, 120)}`;
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({
          title: `${post.authorDisplayName} on Campusly`,
          text: shareText,
          url: shareUrl,
        });
        return;
      }
      await navigator.clipboard.writeText(`${shareUrl}\n${shareText}`);
      setCopiedShare(true);
      if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
      shareTimerRef.current = window.setTimeout(() => setCopiedShare(false), 1800);
      showToast({ id: 'share-copy', title: 'Link copied to clipboard', tone: 'success' });
    } catch {
      // Ignore canceled share or clipboard failures
    }
  };

  const safePostImages = useMemo(
    () => (post.imageUrls || []).filter((u) => isSafeUrl(u)),
    [post.imageUrls],
  );

  const handleImageTap = (idx: number) => {
    const now = performance.now();
    if (lastImageTapRef.current.idx === idx && now - lastImageTapRef.current.time < 300) {
      // Double-tap to love photo!
      lastImageTapRef.current = { idx: -1, time: 0 };
      if (tapTimerRef.current !== null) {
        window.clearTimeout(tapTimerRef.current);
        tapTimerRef.current = null;
      }
      setHeartBurstIdx(idx);
      if (burstTimerRef.current !== null) window.clearTimeout(burstTimerRef.current);
      burstTimerRef.current = window.setTimeout(() => setHeartBurstIdx(null), 750);
      if (userReaction !== 'love') {
        void handleReact('love');
      }
      return;
    }
    lastImageTapRef.current = { idx, time: now };
    if (tapTimerRef.current !== null) window.clearTimeout(tapTimerRef.current);
    tapTimerRef.current = window.setTimeout(() => {
      if (lastImageTapRef.current.idx === idx && lastImageTapRef.current.time === now) {
        setLightboxIndex(idx);
      }
    }, 260);
  };

  return (
    <article
      ref={cardRef}
      id={`post-${post.id}`}
      className={`campus-card campus-feed-item rounded-[26px] p-4 sm:p-5 space-y-3.5 transition-all ${
        isHighlighted
          ? 'ring-2 ring-indigo-500/60 dark:ring-indigo-400/60 shadow-lg shadow-indigo-500/10'
          : ''
      }`}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => onOpenProfile(post.authorId)}
            className="shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <Avatar src={post.authorAvatarUrl} name={post.authorDisplayName} size="md" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => onOpenProfile(post.authorId)}
                className="text-sm font-semibold text-slate-900 dark:text-slate-100 hover:underline truncate"
              >
                {post.authorDisplayName}
              </button>
              <VerifiedBadge userId={post.authorId} size="sm" />
              <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                @{post.authorUsername}
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 flex-wrap">
              <span>{formatRelativeTime(post.createdAt)}</span>
              {post.authorCollege && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate max-w-[180px]">{post.authorCollege}</span>
                </>
              )}
              {post.communityName && post.communityId && (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => onOpenCommunity?.(post.communityId!)}
                    className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    {post.communityName}
                  </button>
                </>
              )}
              {post.isEdited && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Edited</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-label="Post options"
            className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 mt-1.5 w-44 bg-white dark:bg-[#161D2F] border border-slate-900/[0.08] dark:border-white/[0.1] rounded-2xl shadow-xl py-1.5 z-20 text-xs">
              {isAuthor && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setIsEditingPost(true);
                      setEditContent(post.content);
                      setMenuOpen(false);
                    }}
                    className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Edit post
                  </button>
                  <button
                    type="button"
                    onClick={handleDelete}
                    className="w-full px-3 py-2 text-left flex items-center gap-2 text-rose-600 dark:text-rose-400 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete post
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  setReportOpen(true);
                  setMenuOpen(false);
                }}
                className="w-full px-3 py-2 text-left flex items-center gap-2 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Flag className="w-3.5 h-3.5" />
                Report post
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Body */}
      {isEditingPost ? (
        <div className="space-y-2 relative">
          <textarea
            ref={(el) => {
              editPostMention.inputRef.current = el;
            }}
            rows={3}
            value={editContent}
            onChange={editPostMention.handleChange}
            onClick={editPostMention.handleSelectOrClick}
            onKeyUp={editPostMention.handleSelectOrClick}
            onKeyDown={(e) => {
              editPostMention.handleKeyDown(e);
            }}
            className="w-full px-3 py-2 text-[16px] sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
          />
          <MentionAutocomplete
            range={editPostMention.range}
            currentUid={profile?.uid}
            blockedIds={privateSettings?.blockedUserIds}
            selectedIndex={editPostMention.selectedIndex}
            onSelectIndexChange={editPostMention.setSelectedIndex}
            onCandidatesChange={editPostMention.setCandidates}
            onSelect={editPostMention.pickCandidate}
          />
          <div className="flex items-center gap-2 justify-end">
            <button
              type="button"
              onClick={() => setIsEditingPost(false)}
              className="min-h-[44px] sm:min-h-[34px] px-3.5 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSaveEdit}
              className="min-h-[44px] sm:min-h-[34px] px-4 py-1.5 text-xs font-semibold rounded-xl campus-btn-primary cursor-pointer"
            >
              Save
            </button>
          </div>
        </div>
      ) : (
        <p className="text-[15px] text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed break-words">
          <MentionText
            text={post.content}
            mentions={post.mentions}
            onOpenProfile={onOpenProfile}
          />
        </p>
      )}

      {actionError && (
        <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 rounded-xl px-3 py-2">
          {actionError}
        </p>
      )}

      {/* Images */}
      {safePostImages.length > 0 && (
        <div
          className={`grid gap-2 ${
            safePostImages.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
          }`}
        >
          {safePostImages.map((url, idx) => {
            const spanFull = safePostImages.length === 3 && idx === 0;
            const sizeClass =
              safePostImages.length === 1
                ? 'max-h-[420px]'
                : spanFull
                  ? 'col-span-2 aspect-[16/9]'
                  : 'aspect-[4/3]';
            return brokenImages.has(idx) ? (
              <div
                key={`${url}_${idx}`}
                className={`${sizeClass} rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-xs text-slate-500 p-4`}
              >
                Image unavailable
              </div>
            ) : (
              <button
                key={`${url}_${idx}`}
                type="button"
                onClick={() => handleImageTap(idx)}
                className={`relative group overflow-hidden rounded-2xl bg-slate-100 dark:bg-slate-800 ring-1 ring-inset ring-slate-900/[0.06] dark:ring-white/[0.08] cursor-pointer ${sizeClass}`}
              >
                <img
                  src={url}
                  alt={`Post attachment ${idx + 1}`}
                  referrerPolicy="no-referrer"
                  loading="lazy"
                  decoding="async"
                  onError={() =>
                    setBrokenImages((prev) => {
                      const next = new Set(prev);
                      next.add(idx);
                      return next;
                    })
                  }
                  className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300 ease-out"
                />
                {heartBurstIdx === idx && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/15"
                  >
                    <Heart className="w-16 h-16 text-white fill-rose-500 drop-shadow-lg animate-heart-burst" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Link Attachment */}
      {post.type === 'link' && isSafeUrl(post.linkUrl) && (
        <a
          href={post.linkUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-between gap-3 p-3.5 rounded-2xl border border-slate-900/[0.07] dark:border-white/[0.08] bg-[#F5F7FB] dark:bg-[#0C101B] hover:border-indigo-400/60 dark:hover:border-indigo-400/50 transition-colors"
        >
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#0F172A] dark:text-slate-100 truncate">
              {post.linkTitle || post.linkUrl}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{post.linkUrl}</p>
          </div>
          <ExternalLink className="w-4 h-4 text-indigo-500 shrink-0" />
        </a>
      )}

      {/* Poll */}
      {post.type === 'poll' && pollOptions.length > 0 && (
        <div className="space-y-2 pt-1">
          {pollOptions.map((opt) => {
            const pct =
              pollTotalVotes > 0 ? Math.round(((opt.votes || 0) / pollTotalVotes) * 100) : 0;
            const isChosen = votedOptionId === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={Boolean(votedOptionId)}
                onClick={() => handleVote(opt.id)}
                className={`relative w-full text-left px-4 py-2.5 rounded-2xl border overflow-hidden transition-all cursor-pointer disabled:cursor-default ${
                  isChosen
                    ? 'border-[#1A63F5]/65 dark:border-blue-400/65 bg-blue-50/35 dark:bg-blue-500/[0.08]'
                    : 'border-slate-900/[0.08] dark:border-white/[0.09] hover:border-blue-400/45 dark:hover:border-blue-400/40'
                }`}
              >
                {votedOptionId && (
                  <div
                    className={`absolute inset-y-0 left-0 transition-all duration-300 ${
                      isChosen
                        ? 'bg-gradient-to-r from-[#2575FC]/18 to-[#0EA5A4]/12 dark:from-blue-500/30 dark:to-teal-400/18'
                        : 'bg-slate-900/[0.045] dark:bg-white/[0.06]'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                )}
                <div className="relative flex items-center justify-between gap-2 text-sm">
                  <span className="font-semibold text-[#0F172A] dark:text-slate-100 flex items-center gap-1.5">
                    {isChosen && <Check className="w-4 h-4 text-[#1A63F5] dark:text-blue-400" />}
                    {opt.text}
                  </span>
                  {votedOptionId && (
                    <span className="text-xs font-mono font-semibold tabular-nums text-slate-600 dark:text-slate-300">
                      {pct}%
                    </span>
                  )}
                </div>
              </button>
            );
          })}
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {pollTotalVotes} {pollTotalVotes === 1 ? 'vote' : 'votes'}
          </p>
        </div>
      )}

      {/* Reaction Summary Strip */}
      {totalReactions > 0 && (
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 pt-1">
          <div className="flex items-center -space-x-1">
            {REACTIONS.filter((r) => (counts[r.type] || 0) > 0)
              .slice(0, 4)
              .map((r) => (
                <span key={r.type} className="text-sm" aria-hidden="true">
                  {r.emoji}
                </span>
              ))}
          </div>
          <span className="tabular-nums">
            {totalReactions} {totalReactions === 1 ? 'reaction' : 'reactions'}
          </span>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => setCommentsOpen((o) => !o)}
            className="hover:underline tabular-nums"
          >
            {post.commentsCount || 0} {(post.commentsCount || 0) === 1 ? 'comment' : 'comments'}
          </button>
        </div>
      )}

      {/* Action Bar (44px+ Mobile Touch Targets + Touch-Friendly Reaction Picker) */}
      <div className="relative flex items-center justify-between gap-1 pt-2 border-t border-slate-900/[0.06] dark:border-white/[0.07]">
        <div
          className="relative flex items-center"
          onMouseEnter={() => setPickerOpen(true)}
          onMouseLeave={() => setPickerOpen(false)}
        >
          <button
            type="button"
            onClick={() => handleReact(userReaction || 'like')}
            onTouchStart={() => {
              if (longPressTimerRef.current !== null) window.clearTimeout(longPressTimerRef.current);
              longPressTimerRef.current = window.setTimeout(() => {
                setPickerOpen(true);
              }, 320);
            }}
            onTouchMove={() => {
              if (longPressTimerRef.current !== null) {
                window.clearTimeout(longPressTimerRef.current);
                longPressTimerRef.current = null;
              }
            }}
            onTouchEnd={() => {
              if (longPressTimerRef.current !== null) {
                window.clearTimeout(longPressTimerRef.current);
                longPressTimerRef.current = null;
              }
            }}
            onTouchCancel={() => {
              if (longPressTimerRef.current !== null) {
                window.clearTimeout(longPressTimerRef.current);
                longPressTimerRef.current = null;
              }
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              setPickerOpen((o) => !o);
            }}
            className={`min-h-[44px] px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer ${
              activeReactionMeta
                ? `${activeReactionMeta.colorClass} bg-slate-900/[0.05] dark:bg-white/[0.08]`
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.06]'
            }`}
          >
            {activeReactionMeta ? (
              <span
                key={`react-${reactPopTick}`}
                className="text-base leading-none campus-react-pop"
              >
                {activeReactionMeta.emoji}
              </span>
            ) : (
              <SmilePlus className="w-4 h-4" />
            )}
            <span>{activeReactionMeta ? activeReactionMeta.label : 'React'}</span>
          </button>

          <button
            type="button"
            onClick={() => setPickerOpen((o) => !o)}
            aria-label="Choose reaction"
            className="sm:hidden min-h-[44px] min-w-[38px] -ml-1 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          >
            <span className="text-xs leading-none">▾</span>
          </button>

          {pickerOpen && (
            <div className="absolute bottom-full left-0 mb-2 flex items-center gap-1 p-1.5 rounded-2xl bg-white/95 dark:bg-[#161D2F]/95 backdrop-blur-xl border border-slate-900/10 dark:border-white/12 shadow-2xl z-30">
              {REACTIONS.map((r) => (
                <button
                  key={r.type}
                  type="button"
                  title={r.label}
                  onClick={() => handleReact(r.type)}
                  className={`w-10 h-10 rounded-xl flex items-center justify-center text-lg hover:scale-125 active:scale-95 transition-transform cursor-pointer ${
                    userReaction === r.type ? 'bg-indigo-50 dark:bg-indigo-500/20' : ''
                  }`}
                >
                  {r.emoji}
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setCommentsOpen((o) => !o)}
          className="min-h-[44px] px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.06] flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
        >
          <MessageCircle className="w-4 h-4" />
          <span className="tabular-nums">{post.commentsCount || 0}</span>
        </button>

        <button
          type="button"
          onClick={handleBookmark}
          aria-label={isBookmarked ? 'Remove bookmark' : 'Bookmark post'}
          className={`min-h-[44px] px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer ${
            isBookmarked
              ? 'text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-500/15'
              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.06]'
          }`}
        >
          <Bookmark className={`w-4 h-4 ${isBookmarked ? 'fill-current' : ''}`} />
          <span className="hidden sm:inline">{isBookmarked ? 'Saved' : 'Save'}</span>
        </button>

        <button
          type="button"
          onClick={handleShare}
          className="min-h-[44px] px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.06] flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
        >
          {copiedShare ? (
            <Check className="w-4 h-4 text-emerald-600" />
          ) : (
            <Share2 className="w-4 h-4" />
          )}
          <span className="hidden sm:inline">{copiedShare ? 'Copied' : 'Share'}</span>
        </button>
      </div>

      {/* Instagram-style Comments Prompt Link */}
      {(post.commentsCount || 0) > 0 && (
        <button
          type="button"
          onClick={() => setCommentsOpen(true)}
          className="block text-left text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer tabular-nums"
        >
          View {post.commentsCount === 1 ? '1 comment' : `all ${post.commentsCount} comments`}
        </button>
      )}

      {/* Report Dialog */}
      {reportOpen && (
        <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14] space-y-2.5">
          {reportDone ? (
            <div className="flex items-center justify-between text-xs text-emerald-700 dark:text-emerald-400">
              <span>Report submitted for review. Thank you for keeping Campusly safe.</span>
              <button type="button" onClick={() => setReportOpen(false)} className="underline">
                Close
              </button>
            </div>
          ) : (
            <>
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Report this post
              </p>
              <select
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                className="w-full min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-[16px] sm:text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131822]"
              >
                <option>Spam or misleading</option>
                <option>Harassment or hate speech</option>
                <option>Academic dishonesty / cheating</option>
                <option>Inappropriate content</option>
              </select>
              <div className="flex items-center gap-2 justify-end">
                <button
                  type="button"
                  onClick={() => setReportOpen(false)}
                  className="min-h-[44px] sm:min-h-[34px] px-3.5 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={submittingReport}
                  onClick={async () => {
                    if (!profile || submittingReport) return;
                    setSubmittingReport(true);
                    setActionError(null);
                    try {
                      await submitReport({
                        reporterId: profile.uid,
                        targetType: 'post',
                        targetId: post.id,
                        reason: reportReason,
                      });
                      setReportDone(true);
                    } catch (err) {
                      setActionError(err instanceof Error ? err.message : 'Unable to submit report.');
                    } finally {
                      setSubmittingReport(false);
                    }
                  }}
                  className="min-h-[44px] sm:min-h-[34px] px-3.5 py-1.5 text-xs font-semibold rounded-xl bg-rose-600 text-white disabled:opacity-50 cursor-pointer"
                >
                  {submittingReport ? 'Submitting...' : 'Submit report'}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* Dedicated Instagram-Style Full Comments Window */}
      {commentsOpen && (
        <PostCommentsModal
          open={commentsOpen}
          post={post}
          highlightedCommentId={highlightedCommentId}
          onClose={() => setCommentsOpen(false)}
          onOpenProfile={onOpenProfile}
        />
      )}

      {/* Portal Full-Screen Mobile & Desktop Image Viewer */}
      {lightboxIndex !== null && (
        <ImageLightbox
          images={safePostImages}
          initialIndex={lightboxIndex}
          caption={post.content}
          onClose={() => setLightboxIndex(null)}
        />
      )}
    </article>
  );
});
