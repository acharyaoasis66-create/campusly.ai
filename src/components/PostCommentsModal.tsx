import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpDown, ChevronLeft, ChevronRight, Heart, Send, X } from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { useMentionInput } from '../hooks/useMentionInput';
import { useBackButtonClose } from '../lib/backNavigation';
import { formatRelativeTime, isSafeUrl } from '../lib/constants';
import { hapticTap } from '../lib/haptics';
import { recordLoopAction } from '../lib/retentionLoop';
import {
  addComment,
  deleteComment,
  editComment,
  fetchUserCommentLikes,
  subscribeComments,
  toggleCommentLike,
} from '../services/campuslyService';
import type { CommentItem, Post } from '../types/campusly';
import { Avatar } from './Avatar';
import { CollapsibleListItem } from './CollapsibleListItem';
import { MentionAutocomplete } from './MentionAutocomplete';
import { MentionText } from './MentionText';
import { VerifiedBadge } from './VerifiedBadge';

interface PostCommentsModalProps {
  open: boolean;
  post: Post;
  highlightedCommentId?: string | null;
  onClose: () => void;
  onOpenProfile: (uid: string) => void;
}

type SortMode = 'top' | 'newest' | 'oldest';

const QUICK_EMOJIS = ['❤️', '🙌', '🔥', '👏', '😂', '😮', '🥹', '💯'];

export function PostCommentsModal({
  open,
  post,
  highlightedCommentId = null,
  onClose,
  onOpenProfile,
}: PostCommentsModalProps) {
  const { profile, privateSettings } = useAuth();
  const { showToast } = useToast();
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [sortMode, setSortMode] = useState<SortMode>('top');
  const [commentInput, setCommentInput] = useState('');
  const [replyTo, setReplyTo] = useState<CommentItem | null>(null);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentText, setEditingCommentText] = useState('');
  const [likedCommentIds, setLikedCommentIds] = useState<Set<string>>(new Set());
  const [actionError, setActionError] = useState<string | null>(null);
  const [mediaIdx, setMediaIdx] = useState(0);

  const commentLikeLocksRef = useRef<Set<string>>(new Set());
  const listRef = useRef<HTMLDivElement | null>(null);
  const commentMention = useMentionInput({ value: commentInput, onChange: setCommentInput });

  useBackButtonClose(open, onClose);

  const safeImages = useMemo(
    () => (post.imageUrls || []).filter((u) => isSafeUrl(u)),
    [post.imageUrls],
  );

  useEffect(() => {
    if (!open) return;
    setMediaIdx(0);
    setLoading(true);
    const unsub = subscribeComments(post.id, (items) => {
      setComments(items);
      setLoading(false);
    });
    return unsub;
  }, [open, post.id]);

  useEffect(() => {
    if (!open || !profile || comments.length === 0) return;
    let active = true;
    const ids = comments.map((c) => c.id);
    void fetchUserCommentLikes(ids, profile.uid).then((likedSet) => {
      if (active) setLikedCommentIds(likedSet);
    });
    return () => {
      active = false;
    };
  }, [open, comments, profile]);

  useEffect(() => {
    if (!open || !highlightedCommentId) return;
    const t = window.setTimeout(() => {
      const el = document.getElementById(`modal-comment-${highlightedCommentId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 160);
    return () => window.clearTimeout(t);
  }, [open, highlightedCommentId, comments]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const { topComments, repliesByRoot } = useMemo(() => {
    const byId = new Map<string, CommentItem>();
    for (const c of comments) byId.set(c.id, c);

    // Resolve ultimate root ancestor so replies at depth 1 AND depth 2 all stay nested under their thread
    const findRootId = (item: CommentItem): string => {
      let cur: CommentItem | undefined = item;
      const visited = new Set<string>();
      while (cur?.parentId && byId.has(cur.parentId) && !visited.has(cur.id)) {
        visited.add(cur.id);
        cur = byId.get(cur.parentId);
      }
      return cur ? cur.id : item.id;
    };

    const roots = comments.filter((c) => !c.parentId || !byId.has(c.parentId));
    const sortedRoots = [...roots].sort((a, b) => {
      if (sortMode === 'top') {
        const diff = (b.likesCount || 0) - (a.likesCount || 0);
        if (diff !== 0) return diff;
        return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
      }
      if (sortMode === 'newest') {
        return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      }
      return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    });

    const grouped: Record<string, Array<{ item: CommentItem; replyingToUsername?: string }>> = {};
    for (const c of comments) {
      if (!c.parentId || !byId.has(c.parentId)) continue;
      const rootId = findRootId(c);
      if (rootId === c.id) continue;
      const parent = byId.get(c.parentId);
      grouped[rootId] = grouped[rootId] || [];
      grouped[rootId].push({
        item: c,
        replyingToUsername:
          parent && parent.id !== rootId ? parent.authorUsername : undefined,
      });
    }

    for (const key of Object.keys(grouped)) {
      grouped[key].sort((a, b) =>
        String(a.item.createdAt || '').localeCompare(String(b.item.createdAt || '')),
      );
    }

    return { topComments: sortedRoots, repliesByRoot: grouped };
  }, [comments, sortMode]);

  if (!open) return null;

  const handleToggleCommentLike = async (comment: CommentItem) => {
    if (!profile) return;
    if (commentLikeLocksRef.current.has(comment.id)) return;
    commentLikeLocksRef.current.add(comment.id);
    hapticTap('light');

    const wasLiked = likedCommentIds.has(comment.id);
    const prevCount = comment.likesCount || 0;
    const optimisticCount = Math.max(0, prevCount + (wasLiked ? -1 : 1));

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

    hapticTap('medium');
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
      recordLoopAction(profile.uid, 'comment');
      window.setTimeout(() => {
        if (!targetParent && listRef.current) {
          listRef.current.scrollTo({
            top: sortMode === 'newest' ? 0 : listRef.current.scrollHeight,
            behavior: 'smooth',
          });
        }
      }, 100);
    } catch (err) {
      setComments((prev) => prev.filter((c) => c.id !== tempId));
      setCommentInput(text);
      setActionError(err instanceof Error ? err.message : 'Unable to post comment.');
    }
  };

  const hasMediaSplit = safeImages.length > 0;
  const totalCount = Math.max(comments.length, post.commentsCount || 0);

  const cycleSort = () => {
    hapticTap('light');
    setSortMode((prev) => (prev === 'top' ? 'newest' : prev === 'newest' ? 'oldest' : 'top'));
  };

  return createPortal(
    <div
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Comments on ${post.authorDisplayName}'s post`}
      className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-sm flex items-end md:items-center justify-center md:p-5"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full ${
          hasMediaSplit ? 'md:max-w-5xl md:grid md:grid-cols-12' : 'md:max-w-xl flex flex-col'
        } h-[88dvh] md:h-[min(86vh,720px)] rounded-t-[28px] md:rounded-[28px] overflow-hidden bg-white dark:bg-[#101624] border border-slate-900/12 dark:border-white/12 shadow-2xl animate-sheet-up md:animate-none md:campus-modal-enter`}
      >
        {/* Left Media Stage (Instagram-style split window on tablet/desktop when post has photos) */}
        {hasMediaSplit && (
          <div className="hidden md:flex md:col-span-6 lg:col-span-7 bg-[#090C14] relative items-center justify-center overflow-hidden border-r border-white/10">
            <img
              src={safeImages[mediaIdx] || safeImages[0]}
              alt={`Attachment ${mediaIdx + 1}`}
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain max-h-full"
            />
            {safeImages.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => setMediaIdx((i) => (i - 1 + safeImages.length) % safeImages.length)}
                  aria-label="Previous image"
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center backdrop-blur-md cursor-pointer"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => setMediaIdx((i) => (i + 1) % safeImages.length)}
                  aria-label="Next image"
                  className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center backdrop-blur-md cursor-pointer"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
                <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/50 backdrop-blur-md">
                  {safeImages.map((_, i) => (
                    <span
                      key={i}
                      className={`w-1.5 h-1.5 rounded-full transition-all ${
                        i === mediaIdx ? 'bg-white w-3.5' : 'bg-white/45'
                      }`}
                    />
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {/* Right / Full Comments Panel */}
        <div
          className={`${
            hasMediaSplit ? 'md:col-span-6 lg:col-span-5' : 'flex-1'
          } flex flex-col h-full min-h-0`}
        >
          {/* Mobile Sheet Drag Handle */}
          <div className="md:hidden pt-2.5 pb-1 shrink-0">
            <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto" />
          </div>

          {/* Dedicated Window Header */}
          <div className="px-4 sm:px-5 py-3 border-b border-slate-900/[0.07] dark:border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
            <div className="min-w-0">
              <h2 className="font-display text-base font-extrabold text-[#0F172A] dark:text-white flex items-center gap-2">
                <span>Comments</span>
                <span className="text-xs font-mono font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                  {totalCount}
                </span>
              </h2>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={cycleSort}
                className="min-h-[44px] sm:min-h-[38px] px-3 sm:px-2.5 rounded-xl bg-slate-100 dark:bg-white/[0.06] hover:bg-slate-200/80 dark:hover:bg-white/[0.12] text-[11px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowUpDown className="w-3.5 h-3.5" />
                <span>{sortMode === 'top' ? 'Top' : sortMode === 'newest' ? 'Newest' : 'Oldest'}</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close comments"
                className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-white/[0.08] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Scrollable Post Caption + All Comments Thread */}
          <div
            ref={listRef}
            className="flex-1 overflow-y-auto overscroll-contain-sheet px-4 sm:px-5 py-3.5 space-y-4 min-h-0"
          >
            {/* Original Post Context Strip (just like Instagram's pinned top caption) */}
            <div className="flex items-start gap-3 pb-3.5 border-b border-slate-900/[0.06] dark:border-white/[0.07]">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenProfile(post.authorId);
                }}
                className="shrink-0 cursor-pointer"
              >
                <Avatar src={post.authorAvatarUrl} name={post.authorDisplayName} size="sm" />
              </button>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-1.5 flex-wrap text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenProfile(post.authorId);
                    }}
                    className="font-bold text-[#0F172A] dark:text-white hover:underline cursor-pointer"
                  >
                    {post.authorDisplayName}
                  </button>
                  <VerifiedBadge userId={post.authorId} size="xs" />
                  <span className="text-slate-400">@{post.authorUsername}</span>
                  <span className="text-slate-400" aria-hidden="true">·</span>
                  <span className="text-slate-400">{formatRelativeTime(post.createdAt)}</span>
                </div>
                {post.content && (
                  <p className="text-[13.5px] text-slate-700 dark:text-slate-200 leading-relaxed break-words whitespace-pre-wrap">
                    <MentionText
                      text={post.content}
                      mentions={post.mentions}
                      onOpenProfile={(uid) => {
                        onClose();
                        onOpenProfile(uid);
                      }}
                    />
                  </p>
                )}
              </div>
            </div>

            {actionError && (
              <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 rounded-xl px-3 py-2">
                {actionError}
              </p>
            )}

            {loading ? (
              <div className="space-y-3 py-2" aria-busy="true">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="flex items-start gap-2.5">
                    <div className="w-8 h-8 rounded-full campus-skeleton shrink-0" />
                    <div className="flex-1 space-y-1.5">
                      <div className="h-3 w-28 rounded campus-skeleton" />
                      <div className="h-3 w-[82%] rounded campus-skeleton" />
                    </div>
                  </div>
                ))}
              </div>
            ) : topComments.length === 0 ? (
              <div className="py-12 text-center space-y-1.5">
                <p className="font-display text-base font-bold text-[#0F172A] dark:text-white">
                  No comments yet
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Start the campus conversation below.
                </p>
              </div>
            ) : (
              <div className="space-y-4 pb-2">
                <AnimatePresence initial={false}>
                  {topComments.map((c) => {
                    const nested = repliesByRoot[c.id] || [];
                    return (
                      <CollapsibleListItem key={c.id} className="space-y-2.5">
                        <ModalCommentRow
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
                            const trimmed = editingCommentText.trim();
                            if (!trimmed) return;
                            try {
                              setActionError(null);
                              await editComment(post.id, id, trimmed);
                              setEditingCommentId(null);
                              showToast({ title: 'Comment updated', tone: 'success' });
                            } catch (err) {
                              setActionError(err instanceof Error ? err.message : 'Unable to update comment.');
                            }
                          }}
                          onCancelEdit={() => setEditingCommentId(null)}
                          onDeleteComment={async (id) => {
                            try {
                              setActionError(null);
                              await deleteComment(post.id, id);
                              showToast({ title: 'Comment deleted' });
                            } catch (err) {
                              setActionError(err instanceof Error ? err.message : 'Unable to delete comment.');
                            }
                          }}
                          onReply={() => {
                            setReplyTo(c);
                            window.setTimeout(() => commentMention.inputRef.current?.focus(), 30);
                          }}
                          onOpenProfile={(uid) => {
                            onClose();
                            onOpenProfile(uid);
                          }}
                        />

                        {nested.length > 0 && (
                          <div className="pl-9 sm:pl-10 space-y-2.5 border-l border-slate-200 dark:border-white/10 ml-3.5">
                            <AnimatePresence initial={false}>
                              {nested.map(({ item: r, replyingToUsername }) => (
                                <CollapsibleListItem key={r.id}>
                                  <ModalCommentRow
                                    comment={r}
                                    replyingToUsername={replyingToUsername}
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
                                      const trimmed = editingCommentText.trim();
                                      if (!trimmed) return;
                                      try {
                                        setActionError(null);
                                        await editComment(post.id, id, trimmed);
                                        setEditingCommentId(null);
                                        showToast({ title: 'Comment updated', tone: 'success' });
                                      } catch (err) {
                                        setActionError(err instanceof Error ? err.message : 'Unable to update comment.');
                                      }
                                    }}
                                    onCancelEdit={() => setEditingCommentId(null)}
                                    onDeleteComment={async (id) => {
                                      try {
                                        setActionError(null);
                                        await deleteComment(post.id, id);
                                        showToast({ title: 'Comment deleted' });
                                      } catch (err) {
                                        setActionError(err instanceof Error ? err.message : 'Unable to delete comment.');
                                      }
                                    }}
                                    onReply={() => {
                                      setReplyTo(r);
                                      window.setTimeout(() => commentMention.inputRef.current?.focus(), 30);
                                    }}
                                    onOpenProfile={(uid) => {
                                      onClose();
                                      onOpenProfile(uid);
                                    }}
                                  />
                                </CollapsibleListItem>
                              ))}
                            </AnimatePresence>
                          </div>
                        )}
                      </CollapsibleListItem>
                    );
                  })}
                </AnimatePresence>
              </div>
            )}
          </div>

          {/* Sticky Thumb-Zone Composer with Instagram Quick Emoji Strip */}
          <div className="shrink-0 border-t border-slate-900/[0.08] dark:border-white/[0.09] bg-white/95 dark:bg-[#101624]/95 backdrop-blur-md px-3.5 sm:px-4 pt-2 pb-[calc(env(safe-area-inset-bottom,0px)+0.8rem)] space-y-2">
            {/* Quick Emoji Reaction Bar */}
            <div className="flex items-center justify-between gap-1 overflow-x-auto no-scrollbar">
              {QUICK_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    hapticTap('light');
                    setCommentInput((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${emoji}`);
                    commentMention.inputRef.current?.focus();
                  }}
                  className="min-w-[36px] min-h-[34px] rounded-xl hover:bg-slate-100 dark:hover:bg-white/[0.08] active:scale-125 transition-transform text-lg flex items-center justify-center cursor-pointer"
                >
                  {emoji}
                </button>
              ))}
            </div>

            {replyTo && (
              <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 text-xs">
                <span className="text-indigo-700 dark:text-indigo-300 font-medium truncate">
                  Replying to <strong>@{replyTo.authorUsername}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setReplyTo(null)}
                  className="text-slate-500 hover:text-slate-800 dark:hover:text-white font-semibold cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}

            <form onSubmit={handleSubmitComment} className="flex items-center gap-2 relative">
              <Avatar src={profile?.avatarUrl} name={profile?.displayName || 'Me'} size="xs" />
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
                      ? `Reply to @${replyTo.authorUsername}...`
                      : `Add a comment for ${post.authorDisplayName}...`
                  }
                  className="w-full min-h-[44px] sm:min-h-[42px] px-3.5 py-2 text-[16px] sm:text-xs rounded-2xl border border-slate-200 dark:border-white/12 bg-slate-50 dark:bg-[#0B0E14] text-[#0F172A] dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/35"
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
              <button
                type="submit"
                disabled={!commentInput.trim()}
                aria-label="Post comment"
                className="min-h-[44px] sm:min-h-[42px] min-w-[44px] px-3.5 rounded-2xl campus-btn-primary text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-45 cursor-pointer shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Post</span>
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function ModalCommentRow({
  comment,
  replyingToUsername,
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
  onDeleteComment,
  onReply,
  onOpenProfile,
}: {
  comment: CommentItem;
  replyingToUsername?: string;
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
  onDeleteComment: (id: string) => Promise<void>;
  onReply: () => void;
  onOpenProfile: (uid: string) => void;
}) {
  const isOwner = currentUid === comment.authorId;
  const isEditing = editingId === comment.id;

  return (
    <div
      id={`modal-comment-${comment.id}`}
      className={`flex items-start gap-2.5 rounded-2xl p-2 -mx-2 transition-colors ${
        isHighlighted ? 'bg-indigo-50 dark:bg-indigo-500/15 ring-1 ring-indigo-500/35' : ''
      }`}
    >
      <button type="button" onClick={() => onOpenProfile(comment.authorId)} className="shrink-0 cursor-pointer">
        <Avatar src={comment.authorAvatarUrl} name={comment.authorDisplayName} size="xs" />
      </button>

      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={() => onOpenProfile(comment.authorId)}
              className="font-bold text-[#0F172A] dark:text-white hover:underline truncate cursor-pointer"
            >
              {comment.authorDisplayName}
            </button>
            <VerifiedBadge userId={comment.authorId} size="xs" />
            <span className="text-[11px] text-slate-400 shrink-0">
              {formatRelativeTime(comment.createdAt)}
            </span>
          </div>
        </div>

        {isEditing ? (
          <div className="mt-1.5 flex items-center gap-1.5">
            <input
              value={editingText}
              onChange={(e) => onChangeEditText(e.target.value)}
              className="flex-1 min-h-[40px] sm:min-h-0 px-2.5 py-1.5 text-[16px] sm:text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131822]"
            />
            <button
              type="button"
              disabled={!editingText.trim()}
              onClick={() => void onSaveEdit(comment.id)}
              className="min-h-[40px] sm:min-h-0 px-3 sm:px-2.5 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-semibold disabled:opacity-45 cursor-pointer"
            >
              Save
            </button>
            <button
              type="button"
              onClick={onCancelEdit}
              className="min-h-[40px] sm:min-h-0 px-2.5 sm:px-2 py-1.5 text-xs text-slate-500 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        ) : (
          <p className="text-[13.5px] text-slate-800 dark:text-slate-200 mt-0.5 break-words leading-snug">
            {replyingToUsername && (
              <span className="font-semibold text-indigo-600 dark:text-indigo-400 mr-1">
                @{replyingToUsername}
              </span>
            )}
            <MentionText
              text={comment.content}
              mentions={comment.mentions}
              onOpenProfile={onOpenProfile}
            />
          </p>
        )}

        <div className="flex items-center gap-1.5 sm:gap-3.5 mt-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
          <button type="button" onClick={onReply} className="min-h-[36px] sm:min-h-0 px-1.5 sm:px-0 inline-flex items-center hover:text-[#0F172A] dark:hover:text-white cursor-pointer">
            Reply
          </button>
          {isOwner && !isEditing && (
            <>
              <button
                type="button"
                onClick={() => onStartEdit(comment)}
                className="min-h-[36px] sm:min-h-0 px-1.5 sm:px-0 inline-flex items-center hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
              >
                Edit
              </button>
              <button
                type="button"
                onClick={() => void onDeleteComment(comment.id)}
                className="min-h-[36px] sm:min-h-0 px-1.5 sm:px-0 inline-flex items-center hover:text-rose-600 cursor-pointer"
              >
                Delete
              </button>
            </>
          )}
        </div>
      </div>

      {/* Right-aligned Instagram Heart Column */}
      <button
        type="button"
        onClick={onToggleLike}
        aria-pressed={isLiked}
        aria-label={isLiked ? 'Unlike comment' : 'Like comment'}
        className={`min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] flex flex-col items-center justify-center gap-0.5 shrink-0 rounded-xl transition-transform active:scale-90 cursor-pointer ${
          isLiked ? 'text-[#FF5C35]' : 'text-slate-400 hover:text-[#FF5C35]'
        }`}
      >
        <Heart className={`w-3.5 h-3.5 ${isLiked ? 'fill-current' : ''}`} />
        {(comment.likesCount || 0) > 0 && (
          <span className="text-[10px] font-bold tabular-nums">{comment.likesCount}</span>
        )}
      </button>
    </div>
  );
}
