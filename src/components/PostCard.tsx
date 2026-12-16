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
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useMentionInput } from '../hooks/useMentionInput';
import { EMPTY_REACTIONS, formatRelativeTime, isSafeUrl, REACTIONS } from '../lib/constants';
import { emitPipEvent } from '../lib/pipEvents';
import {
  addComment,
  castPollVote,
  deleteComment,
  deletePost,
  editComment,
  fetchUserCommentLikes,
  getUserPollVote,
  getUserPostReaction,
  submitReport,
  subscribeComments,
  toggleBookmark,
  toggleCommentLike,
  togglePostReaction,
  updatePostContent,
} from '../services/campuslyService';
import type { CommentItem, Post, ReactionCounts, ReactionType } from '../types/campusly';
import { Avatar } from './Avatar';
import { ImageLightbox } from './ImageLightbox';
import { MentionAutocomplete } from './MentionAutocomplete';
import { MentionText } from './MentionText';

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
  const cardRef = useRef<HTMLElement | null>(null);
  const [hasEnteredViewport, setHasEnteredViewport] = useState(isHighlighted);
  const [counts, setCounts] = useState<ReactionCounts>(post.reactionCounts || EMPTY_REACTIONS);
  const [userReaction, setUserReaction] = useState<ReactionType | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  const [pollOptions, setPollOptions] = useState(post.pollOptions || []);
  const [pollTotalVotes, setPollTotalVotes] = useState(post.pollTotalVotes || 0);
  const [votedOptionId, setVotedOptionId] = useState<string | null>(null);

  const [commentsOpen, setCommentsOpen] = useState(Boolean(highlightedCommentId));
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [commentInput, setCommentInput] = useState('');
  const [replyTo, setReplyTo] = useState<CommentItem | null>(null);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentText, setEditingCommentText] = useState('');

  const [menuOpen, setMenuOpen] = useState(false);
  const [isEditingPost, setIsEditingPost] = useState(false);
  const [editContent, setEditContent] = useState(post.content);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [copiedShare, setCopiedShare] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('Spam or misleading');
  const [reportDone, setReportDone] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [brokenImages, setBrokenImages] = useState<Set<number>>(new Set());
  const [heartBurstIdx, setHeartBurstIdx] = useState<number | null>(null);
  const [reactPopTick, setReactPopTick] = useState(0);
  const [likedCommentIds, setLikedCommentIds] = useState<Set<string>>(new Set());
  const commentLikeLocksRef = useRef<Set<string>>(new Set());
  const lastImageTapRef = useRef<{ idx: number; time: number }>({ idx: -1, time: 0 });
  const longPressTimerRef = useRef<number | null>(null);

  const commentMention = useMentionInput({ value: commentInput, onChange: setCommentInput });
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
    if (!highlightedCommentId || !commentsOpen) return;
    const el = document.getElementById(`comment-${highlightedCommentId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [highlightedCommentId, commentsOpen, comments]);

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

  useEffect(() => {
    if (!commentsOpen) return;
    return subscribeComments(post.id, setComments);
  }, [commentsOpen, post.id]);

  // Fetch which comments the signed-in student has liked (backed by DB unique constraint)
  useEffect(() => {
    if (!commentsOpen || !profile || comments.length === 0) return;
    let active = true;
    const ids = comments.map((c) => c.id);
    void fetchUserCommentLikes(ids, profile.uid).then((likedSet) => {
      if (active) setLikedCommentIds(likedSet);
    });
    return () => {
      active = false;
    };
  }, [commentsOpen, comments, profile]);

  const handleToggleCommentLike = async (comment: CommentItem) => {
    if (!profile) return;
    // Prevent duplicate concurrent toggles while request is in flight
    if (commentLikeLocksRef.current.has(comment.id)) return;
    commentLikeLocksRef.current.add(comment.id);

    const wasLiked = likedCommentIds.has(comment.id);
    const prevCount = comment.likesCount || 0;
    const optimisticCount = Math.max(0, prevCount + (wasLiked ? -1 : 1));

    // Optimistic UI update
    setLikedCommentIds((prev) => {
      const next = new Set(prev);
      if (wasLiked) next.delete(comment.id);
      else next.add(comment.id);
      return next;
    });
    setComments((prev) =>
      prev.map((c) => (c.id === comment.id ? { ...c, likesCount: optimisticCount } : c)),
    );

    try {
      const result = await toggleCommentLike(comment.id);
      // Reconcile with authoritative DB result
      setLikedCommentIds((prev) => {
        const next = new Set(prev);
        if (result.liked) next.add(comment.id);
        else next.delete(comment.id);
        return next;
      });
      setComments((prev) =>
        prev.map((c) => (c.id === comment.id ? { ...c, likesCount: result.likesCount } : c)),
      );
    } catch (err) {
      // Rollback optimistic change on failure
      setLikedCommentIds((prev) => {
        const next = new Set(prev);
        if (wasLiked) next.add(comment.id);
        else next.delete(comment.id);
        return next;
      });
      setComments((prev) =>
        prev.map((c) => (c.id === comment.id ? { ...c, likesCount: prevCount } : c)),
      );
      setActionError(err instanceof Error ? err.message : 'Unable to update comment like.');
    } finally {
      commentLikeLocksRef.current.delete(comment.id);
    }
  };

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
    } catch {
      optimisticToggleBookmark(post.id);
    }
  };

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !commentInput.trim()) return;
    const text = commentInput.trim();
    const targetParent = replyTo;
    const pickedMentions = [...commentMention.mentions];
    const tempId = `temp_${Date.now()}`;
    const optimisticComment: CommentItem = {
      id: tempId,
      authorId: profile.uid,
      authorUsername: profile.username,
      authorDisplayName: profile.displayName,
      authorAvatarUrl: profile.avatarUrl || '',
      parentId: targetParent ? targetParent.id : null,
      depth: targetParent ? Math.min(2, targetParent.depth + 1) : 0,
      content: text,
      mentions: pickedMentions,
      likesCount: 0,
      isEdited: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    setActionError(null);
    setCommentInput('');
    commentMention.resetMentions();
    setReplyTo(null);
    setComments((prev) => [...prev, optimisticComment]);

    try {
      await addComment({
        post,
        actor: profile,
        content: text,
        parentId: targetParent ? targetParent.id : null,
        parentAuthorId: targetParent ? targetParent.authorId : null,
        depth: targetParent ? Math.min(2, targetParent.depth + 1) : 0,
        mentions: pickedMentions,
      });
    } catch (err) {
      setComments((prev) => prev.filter((c) => c.id !== tempId));
      setCommentInput(text);
      setActionError(err instanceof Error ? err.message : 'Unable to post comment.');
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
      setTimeout(() => setCopiedShare(false), 1800);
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
      setHeartBurstIdx(idx);
      window.setTimeout(() => setHeartBurstIdx(null), 750);
      if (userReaction !== 'love') {
        void handleReact('love');
      }
      return;
    }
    lastImageTapRef.current = { idx, time: now };
    window.setTimeout(() => {
      if (lastImageTapRef.current.idx === idx && lastImageTapRef.current.time === now) {
        setLightboxIndex(idx);
      }
    }, 260);
  };

  // Group nested comments cleanly
  const topComments = comments.filter((c) => !c.parentId);
  const repliesByParent = comments.reduce<Record<string, CommentItem[]>>((acc, c) => {
    if (c.parentId) {
      acc[c.parentId] = acc[c.parentId] || [];
      acc[c.parentId].push(c);
    }
    return acc;
  }, {});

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
            className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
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
            className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14]"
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
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSaveEdit}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg campus-btn-primary cursor-pointer"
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
              longPressTimerRef.current = window.setTimeout(() => {
                setPickerOpen(true);
              }, 320);
            }}
            onTouchEnd={() => {
              if (longPressTimerRef.current) {
                window.clearTimeout(longPressTimerRef.current);
                longPressTimerRef.current = null;
              }
            }}
            onTouchCancel={() => {
              if (longPressTimerRef.current) {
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
            className="sm:hidden min-h-[44px] min-w-[32px] -ml-1 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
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

      {/* Comments Section */}
      {commentsOpen && (
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <form onSubmit={handleSubmitComment} className="flex items-center gap-2">
            <Avatar src={profile?.avatarUrl} name={profile?.displayName || 'Me'} size="xs" />
            <div className="flex-1 flex items-center gap-2 relative">
              <div className="flex-1 relative min-w-0">
                <input
                  ref={(el) => {
                    commentMention.inputRef.current = el;
                  }}
                  type="text"
                  value={commentInput}
                  onChange={commentMention.handleChange}
                  onClick={commentMention.handleSelectOrClick}
                  onKeyUp={commentMention.handleSelectOrClick}
                  onKeyDown={(e) => {
                    commentMention.handleKeyDown(e);
                  }}
                  placeholder={
                    replyTo
                      ? `Replying to @${replyTo.authorUsername}... (type @ to mention)`
                      : 'Write a comment... (type @ to mention)'
                  }
                  className="w-full min-h-[38px] px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14] focus:outline-none focus:border-[#2553FF]"
                />
                <MentionAutocomplete
                  range={commentMention.range}
                  currentUid={profile?.uid}
                  blockedIds={privateSettings?.blockedUserIds}
                  placement="top"
                  selectedIndex={commentMention.selectedIndex}
                  onSelectIndexChange={commentMention.setSelectedIndex}
                  onCandidatesChange={commentMention.setCandidates}
                  onSelect={commentMention.pickCandidate}
                />
              </div>
              {replyTo && (
                <button
                  type="button"
                  onClick={() => setReplyTo(null)}
                  className="text-xs text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                disabled={!commentInput.trim()}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl campus-btn-primary text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                Reply
              </button>
            </div>
          </form>

          {comments.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-1">
              No comments yet. Start the discussion!
            </p>
          ) : (
            <div className="space-y-2.5">
              {topComments.map((c) => {
                const nested = repliesByParent[c.id] || [];
                return (
                  <div key={c.id} className="space-y-2">
                    <CommentRow
                      comment={c}
                      postId={post.id}
                      currentUid={profile?.uid}
                      isHighlighted={highlightedCommentId === c.id}
                      isLiked={likedCommentIds.has(c.id)}
                      onToggleLike={() => handleToggleCommentLike(c)}
                      editingId={editingCommentId}
                      editingText={editingCommentText}
                      onStartEdit={(item) => {
                        setEditingCommentId(item.id);
                        setEditingCommentText(item.content);
                      }}
                      onChangeEditText={setEditingCommentText}
                      onSaveEdit={async (id) => {
                        await editComment(post.id, id, editingCommentText);
                        setEditingCommentId(null);
                      }}
                      onCancelEdit={() => setEditingCommentId(null)}
                      onReply={() => setReplyTo(c)}
                      onOpenProfile={onOpenProfile}
                    />
                    {nested.length > 0 && (
                      <div className="pl-7 sm:pl-9 space-y-2 border-l border-slate-200 dark:border-slate-800 ml-3">
                        {nested.map((r) => (
                          <CommentRow
                            key={r.id}
                            comment={r}
                            postId={post.id}
                            currentUid={profile?.uid}
                            isHighlighted={highlightedCommentId === r.id}
                            isLiked={likedCommentIds.has(r.id)}
                            onToggleLike={() => handleToggleCommentLike(r)}
                            editingId={editingCommentId}
                            editingText={editingCommentText}
                            onStartEdit={(item) => {
                              setEditingCommentId(item.id);
                              setEditingCommentText(item.content);
                            }}
                            onChangeEditText={setEditingCommentText}
                            onSaveEdit={async (id) => {
                              await editComment(post.id, id, editingCommentText);
                              setEditingCommentId(null);
                            }}
                            onCancelEdit={() => setEditingCommentId(null)}
                            onReply={r.depth < 2 ? () => setReplyTo(r) : undefined}
                            onOpenProfile={onOpenProfile}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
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
                className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131822]"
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
                  className="px-3 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (!profile) return;
                    await submitReport({
                      reporterId: profile.uid,
                      targetType: 'post',
                      targetId: post.id,
                      reason: reportReason,
                    });
                    setReportDone(true);
                  }}
                  className="px-3 py-1 text-xs font-semibold rounded-lg bg-rose-600 text-white"
                >
                  Submit report
                </button>
              </div>
            </>
          )}
        </div>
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

function CommentRow({
  comment,
  postId,
  currentUid,
  isHighlighted,
  isLiked,
  onToggleLike,
  editingId,
  editingText,
  onStartEdit,
  onChangeEditText,
  onSaveEdit,
  onCancelEdit,
  onReply,
  onOpenProfile,
}: {
  comment: CommentItem;
  postId: string;
  currentUid?: string;
  isHighlighted?: boolean;
  isLiked: boolean;
  onToggleLike: () => void;
  editingId: string | null;
  editingText: string;
  onStartEdit: (c: CommentItem) => void;
  onChangeEditText: (t: string) => void;
  onSaveEdit: (id: string) => Promise<void>;
  onCancelEdit: () => void;
  onReply?: () => void;
  onOpenProfile: (uid: string) => void;
}) {
  const isOwner = currentUid === comment.authorId;
  const isEditing = editingId === comment.id;

  return (
    <div id={`comment-${comment.id}`} className="flex items-start gap-2.5 text-xs">
      <button type="button" onClick={() => onOpenProfile(comment.authorId)} className="shrink-0">
        <Avatar src={comment.authorAvatarUrl} name={comment.authorDisplayName} size="xs" />
      </button>
      <div className="flex-1 min-w-0">
        <div
          className={`rounded-xl px-3 py-2 transition-colors ${
            isHighlighted
              ? 'bg-[#EEF2FF] dark:bg-[#1B2746] ring-1 ring-[#2553FF]/45'
              : 'bg-slate-50 dark:bg-[#0B0E14]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => onOpenProfile(comment.authorId)}
              className="font-semibold text-slate-900 dark:text-slate-100 hover:underline truncate"
            >
              {comment.authorDisplayName}
            </button>
            <span className="text-[11px] text-slate-400 shrink-0">
              {formatRelativeTime(comment.createdAt)}
            </span>
          </div>
          {isEditing ? (
            <div className="mt-1.5 flex items-center gap-1.5">
              <input
                value={editingText}
                onChange={(e) => onChangeEditText(e.target.value)}
                className="flex-1 px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131822]"
              />
              <button
                type="button"
                onClick={() => onSaveEdit(comment.id)}
                className="px-2 py-1 rounded bg-blue-700 text-white cursor-pointer"
              >
                Save
              </button>
              <button type="button" onClick={onCancelEdit} className="px-2 py-1 text-slate-500 cursor-pointer">
                Cancel
              </button>
            </div>
          ) : (
            <p className="text-slate-700 dark:text-slate-300 mt-0.5 break-words">
              <MentionText
                text={comment.content}
                mentions={comment.mentions}
                onOpenProfile={onOpenProfile}
              />
            </p>
          )}
        </div>

        <div className="flex items-center gap-3 mt-1 px-1 text-[11px] text-slate-500">
          <button
            type="button"
            onClick={onToggleLike}
            aria-pressed={isLiked}
            aria-label={isLiked ? 'Unlike comment' : 'Like comment'}
            className={`flex items-center gap-1 font-semibold transition-colors cursor-pointer ${
              isLiked
                ? 'text-[#F9632B] dark:text-[#FF7847]'
                : 'hover:text-[#F9632B] dark:hover:text-[#FF7847]'
            }`}
          >
            <Heart className={`w-3.5 h-3.5 ${isLiked ? 'fill-current' : ''}`} />
            <span className="tabular-nums">{comment.likesCount || 0}</span>
          </button>
          {onReply && (
            <button type="button" onClick={onReply} className="hover:text-blue-600 cursor-pointer">
              Reply
            </button>
          )}
          {isOwner && !isEditing && (
            <>
              <button
                type="button"
                onClick={() => onStartEdit(comment)}
                className="hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                Edit
              </button>
              <button
                type="button"
                onClick={() => deleteComment(postId, comment.id)}
                className="hover:text-rose-600 cursor-pointer"
              >
                Delete
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
