import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  Film,
  Globe,
  ImagePlus,
  Loader2,
  Lock,
  Pause,
  Play,
  Plus,
  Send,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useMentionInput } from '../hooks/useMentionInput';
import { useBackButtonClose } from '../lib/backNavigation';
import { formatRelativeTime, isSafeUrl } from '../lib/constants';
import { MentionAutocomplete } from './MentionAutocomplete';
import { MentionText } from './MentionText';
import { VerifiedBadge } from './VerifiedBadge';
import {
  createStory,
  deleteStory,
  fetchStoryViewers,
  fetchUserViewedStoryIds,
  reactToStory,
  recordStoryView,
  replyToStoryViaDM,
  subscribeActiveStories,
  uploadStoryMediaFile,
} from '../services/campuslyService';
import type { EphemeralPrivacy, StoryItem, StoryView } from '../types/campusly';
import { Avatar } from './Avatar';

const STORY_QUICK_EMOJIS = ['❤️', '🔥', '😂', '😮', '👏', '🙌'];
const IMAGE_STORY_DURATION_MS = 5500;

interface StoryGroup {
  authorId: string;
  authorUsername: string;
  authorDisplayName: string;
  authorAvatarUrl: string;
  stories: StoryItem[];
  hasUnviewed: boolean;
}

interface StoriesBarProps {
  onOpenProfile: (uid: string) => void;
  onOpenConversation?: (conversationId: string) => void;
  initialStoryId?: string | null;
  onInitialStoryHandled?: () => void;
}

export function StoriesBar({
  onOpenProfile,
  onOpenConversation,
  initialStoryId,
  onInitialStoryHandled,
}: StoriesBarProps) {
  const { profile } = useAuth();
  const [stories, setStories] = useState<StoryItem[]>([]);
  const [viewedIds, setViewedIds] = useState<Set<string>>(new Set());
  const [composerOpen, setComposerOpen] = useState(false);

  // Viewer modal state
  const [activeGroupIdx, setActiveGroupIdx] = useState<number | null>(null);
  const [activeStoryIdx, setActiveStoryIdx] = useState(0);

  useEffect(() => {
    const unsub = subscribeActiveStories(setStories);
    return unsub;
  }, []);

  useEffect(() => {
    if (!profile) return;
    let mounted = true;
    void fetchUserViewedStoryIds(profile.uid).then((set) => {
      if (mounted) setViewedIds(set);
    });
    return () => {
      mounted = false;
    };
  }, [profile]);

  const storyGroups = useMemo<StoryGroup[]>(() => {
    const now = Date.now();
    const map = new Map<string, StoryGroup>();

    for (const s of stories) {
      if (s.expiresAt && new Date(s.expiresAt).getTime() <= now) continue;
      let group = map.get(s.authorId);
      if (!group) {
        group = {
          authorId: s.authorId,
          authorUsername: s.authorUsername,
          authorDisplayName: s.authorDisplayName,
          authorAvatarUrl: s.authorAvatarUrl,
          stories: [],
          hasUnviewed: false,
        };
        map.set(s.authorId, group);
      }
      group.stories.push(s);
      if (s.authorId !== profile?.uid && !viewedIds.has(s.id)) {
        group.hasUnviewed = true;
      }
    }

    const list = Array.from(map.values());
    list.sort((a, b) => {
      if (a.authorId === profile?.uid) return -1;
      if (b.authorId === profile?.uid) return 1;
      if (a.hasUnviewed !== b.hasUnviewed) return a.hasUnviewed ? -1 : 1;
      const aLatest = new Date(a.stories[a.stories.length - 1]?.createdAt || 0).getTime();
      const bLatest = new Date(b.stories[b.stories.length - 1]?.createdAt || 0).getTime();
      return bLatest - aLatest;
    });
    return list;
  }, [stories, viewedIds, profile?.uid]);

  // Support opening directly to a specific story from deep-linked push notification
  useEffect(() => {
    if (!initialStoryId || storyGroups.length === 0) return;
    for (let gIdx = 0; gIdx < storyGroups.length; gIdx++) {
      const sIdx = storyGroups[gIdx].stories.findIndex((s) => s.id === initialStoryId);
      if (sIdx !== -1) {
        setActiveGroupIdx(gIdx);
        setActiveStoryIdx(sIdx);
        onInitialStoryHandled?.();
        return;
      }
    }
  }, [initialStoryId, storyGroups, onInitialStoryHandled]);

  const myGroupIndex = storyGroups.findIndex((g) => g.authorId === profile?.uid);
  const myGroup = myGroupIndex >= 0 ? storyGroups[myGroupIndex] : null;
  const peerGroups = storyGroups.filter((g) => g.authorId !== profile?.uid);

  const openGroup = (authorId: string) => {
    const idx = storyGroups.findIndex((g) => g.authorId === authorId);
    if (idx < 0) return;
    const grp = storyGroups[idx];
    const firstUnviewed = grp.stories.findIndex((s) => !viewedIds.has(s.id));
    setActiveGroupIdx(idx);
    setActiveStoryIdx(firstUnviewed >= 0 ? firstUnviewed : 0);
  };

  if (!profile) return null;

  return (
    <>
      <section aria-label="Campus stories" className="campus-card rounded-[26px] p-4">
        <div className="flex items-start gap-3.5 overflow-x-auto no-scrollbar pb-0.5">
          {/* Current User's Story Tile + Add Button */}
          <div className="flex flex-col items-center gap-1.5 shrink-0 w-[72px]">
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  if (myGroup) openGroup(profile.uid);
                  else setComposerOpen(true);
                }}
                className={`p-[3px] rounded-full transition-transform hover:scale-[1.04] active:scale-95 cursor-pointer ${
                  myGroup
                    ? 'campus-brand-gradient shadow-sm shadow-indigo-500/25'
                    : 'border-2 border-dashed border-indigo-300 dark:border-indigo-500/40'
                }`}
              >
                <div className="p-[2.5px] rounded-full bg-white dark:bg-[#101522]">
                  <Avatar src={profile.avatarUrl} name={profile.displayName} size="lg" />
                </div>
              </button>
              <button
                type="button"
                onClick={() => setComposerOpen(true)}
                aria-label="Add a new story"
                className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full campus-btn-warm text-white ring-2 ring-white dark:ring-[#101522] flex items-center justify-center shadow-sm transition-transform active:scale-90 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 stroke-[2.75]" />
              </button>
            </div>
            <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 truncate w-full text-center">
              {myGroup ? 'Your story' : 'Add story'}
            </span>
          </div>

          {/* Classmates' Active Stories */}
          {peerGroups.map((group) => (
            <button
              key={group.authorId}
              type="button"
              onClick={() => openGroup(group.authorId)}
              className="flex flex-col items-center gap-1.5 shrink-0 w-[72px] group cursor-pointer"
            >
              <div
                className={`p-[3px] rounded-full transition-transform group-hover:scale-[1.05] active:scale-95 ${
                  group.hasUnviewed
                    ? 'campus-brand-gradient shadow-sm shadow-indigo-500/25'
                    : 'bg-slate-200 dark:bg-slate-700/80'
                }`}
              >
                <div className="p-[2.5px] rounded-full bg-white dark:bg-[#101522]">
                  <Avatar src={group.authorAvatarUrl} name={group.authorDisplayName} size="lg" />
                </div>
              </div>
              <span
                className={`text-[11px] truncate w-full text-center ${
                  group.hasUnviewed
                    ? 'font-semibold text-[#0F172A] dark:text-white'
                    : 'font-medium text-slate-500 dark:text-slate-400'
                }`}
              >
                {group.authorDisplayName.split(' ')[0]}
              </span>
            </button>
          ))}

          {peerGroups.length === 0 && !myGroup && (
            <button
              type="button"
              onClick={() => setComposerOpen(true)}
              className="flex-1 min-w-[190px] self-center px-4 py-3 rounded-2xl border border-dashed border-indigo-500/25 dark:border-indigo-400/25 bg-indigo-50/50 dark:bg-indigo-500/[0.08] text-left hover:border-indigo-500/50 transition-colors cursor-pointer"
            >
              <p className="text-xs font-bold text-[#0F172A] dark:text-white">
                Drop a 24h campus story
              </p>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                Share a photo or short clip from lectures, coffee runs, or club nights.
              </p>
            </button>
          )}
        </div>
      </section>

      {composerOpen && (
        <StoryComposerModal
          onClose={() => setComposerOpen(false)}
          onCreated={(created) => {
            setStories((prev) => (prev.some((s) => s.id === created.id) ? prev : [...prev, created]));
            setComposerOpen(false);
          }}
        />
      )}

      {activeGroupIdx !== null && storyGroups[activeGroupIdx] && (
        <StoryViewerModal
          groups={storyGroups}
          groupIdx={activeGroupIdx}
          storyIdx={activeStoryIdx}
          onChangePosition={(nextG, nextS) => {
            setActiveGroupIdx(nextG);
            setActiveStoryIdx(nextS);
          }}
          onViewed={(storyId) => {
            setViewedIds((prev) => {
              if (prev.has(storyId)) return prev;
              const next = new Set(prev);
              next.add(storyId);
              return next;
            });
          }}
          onDeleted={(storyId) => {
            setStories((prev) => prev.filter((s) => s.id !== storyId));
          }}
          onOpenProfile={(uid) => {
            setActiveGroupIdx(null);
            onOpenProfile(uid);
          }}
          onOpenConversation={onOpenConversation}
          onClose={() => setActiveGroupIdx(null)}
        />
      )}
    </>
  );
}

// ============================================================================
// Story Composer Modal (Image + Video Upload, Caption, Privacy)
// ============================================================================
function StoryComposerModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (story: StoryItem) => void;
}) {
  const { profile } = useAuth();
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [mediaType, setMediaType] = useState<'image' | 'video'>('image');
  const [caption, setCaption] = useState('');
  const [privacy, setPrivacy] = useState<EphemeralPrivacy>(
    profile?.isPrivate ? 'followers' : 'everyone',
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const previewUrlRef = useRef('');
  previewUrlRef.current = previewUrl;
  const captionMention = useMentionInput({
    value: caption,
    onChange: setCaption,
  });

  useBackButtonClose(true, onClose);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKeyDown);
      if (previewUrlRef.current.startsWith('blob:')) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, [onClose]);

  const handleSelectFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    e.target.value = '';
    if (!picked) return;
    setError(null);
    if (!picked.type.startsWith('image/') && !picked.type.startsWith('video/')) {
      setError('Choose a photo (JPG/PNG/WebP) or short video (MP4/WebM/MOV).');
      return;
    }
    const isVid = picked.type.startsWith('video/');
    if (picked.size > (isVid ? 25 : 20) * 1024 * 1024) {
      setError(isVid ? 'Videos must be under 25 MB.' : 'Images must be under 20 MB.');
      return;
    }
    if (previewUrl.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
    setFile(picked);
    setMediaType(isVid ? 'video' : 'image');
    setPreviewUrl(URL.createObjectURL(picked));
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !file || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const uploaded = await uploadStoryMediaFile(profile.uid, file);
      const created = await createStory({
        author: profile,
        mediaUrl: uploaded.url,
        mediaType: uploaded.mediaType,
        caption,
        privacy,
        mentions: captionMention.mentions,
      });
      captionMention.resetMentions();
      onCreated(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to publish story.');
    } finally {
      setSubmitting(false);
    }
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Create a story"
      onClick={onClose}
      className="fixed inset-0 z-[95] h-[100dvh] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
    >
      <form
        onSubmit={handlePublish}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md bg-white dark:bg-[#121722] border border-slate-900/10 dark:border-white/12 rounded-t-[28px] sm:rounded-3xl shadow-2xl p-5 pb-sheet-safe sm:pb-5 space-y-4 max-h-[92dvh] overflow-y-auto overscroll-contain-sheet animate-sheet-up"
      >
        <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto -mt-1" />
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-[#121417] dark:text-white">
              Add to your story
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Visible for 24 hours · Photo or video
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close story composer"
            className="min-h-[44px] min-w-[44px] sm:min-h-[38px] sm:min-w-[38px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Media Drop / Preview Area */}
        {previewUrl ? (
          <div className="relative rounded-2xl overflow-hidden bg-black aspect-[9/12] max-h-[360px] mx-auto w-full flex items-center justify-center">
            {mediaType === 'video' ? (
              <video
                src={previewUrl}
                controls
                playsInline
                muted
                className="w-full h-full object-contain"
              />
            ) : (
              <img src={previewUrl} alt="Story preview" className="w-full h-full object-contain" />
            )}
            <button
              type="button"
              onClick={() => {
                if (previewUrl.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
                setFile(null);
                setPreviewUrl('');
              }}
              className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-black/70 text-white text-xs font-semibold hover:bg-black cursor-pointer"
            >
              Change
            </button>
          </div>
        ) : (
          <label className="flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-slate-900/15 dark:border-white/15 bg-[#F7F6F2] dark:bg-[#0D111A] hover:border-[#F9632B]/60 p-8 text-center transition-colors cursor-pointer">
            <div className="flex items-center gap-2 text-[#F9632B]">
              <ImagePlus className="w-6 h-6" />
              <Film className="w-6 h-6" />
            </div>
            <div>
              <p className="text-sm font-semibold text-[#121417] dark:text-white">
                Select photo or video
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                JPG, PNG, WebP (up to 8 MB) or MP4, WebM, MOV (up to 25 MB)
              </p>
            </div>
            <input
              type="file"
              accept="image/*,video/*"
              onChange={handleSelectFile}
              className="hidden"
            />
          </label>
        )}

        {/* Caption with @mention autocomplete & link support */}
        <div className="relative">
          <MentionAutocomplete
            range={captionMention.range}
            currentUid={profile?.uid}
            placement="top"
            selectedIndex={captionMention.selectedIndex}
            onSelectIndexChange={captionMention.setSelectedIndex}
            onCandidatesChange={captionMention.setCandidates}
            onSelect={captionMention.pickCandidate}
          />
          <input
            ref={captionMention.inputRef as React.RefObject<HTMLInputElement | null>}
            type="text"
            maxLength={220}
            value={caption}
            onChange={captionMention.handleChange}
            onClick={captionMention.handleSelectOrClick}
            onKeyUp={captionMention.handleSelectOrClick}
            onKeyDown={captionMention.handleKeyDown}
            onBlur={captionMention.closeMenu}
            placeholder="Caption, @mention someone, or paste a link..."
            className="w-full min-h-[44px] px-3.5 py-2 text-[16px] sm:text-sm rounded-xl border border-slate-900/12 dark:border-white/12 bg-[#F7F6F2] dark:bg-[#0D111A] text-[#121417] dark:text-white focus:outline-none focus:border-[#2553FF]"
          />
        </div>

        {/* Privacy Selector */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPrivacy('everyone')}
            className={`flex-1 min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              privacy === 'everyone'
                ? 'border-[#2553FF] bg-[#EEF2FF] dark:bg-[#1A2542] text-[#2553FF] dark:text-[#6E92FF]'
                : 'border-slate-900/10 dark:border-white/10 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>Campus public</span>
          </button>
          <button
            type="button"
            onClick={() => setPrivacy('followers')}
            className={`flex-1 min-h-[44px] sm:min-h-[40px] px-3 py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              privacy === 'followers'
                ? 'border-[#2553FF] bg-[#EEF2FF] dark:bg-[#1A2542] text-[#2553FF] dark:text-[#6E92FF]'
                : 'border-slate-900/10 dark:border-white/10 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Followers only</span>
          </button>
        </div>

        {error && (
          <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 rounded-xl px-3 py-2">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={!file || submitting}
          className="w-full min-h-[46px] rounded-xl bg-[#F9632B] hover:bg-[#e5551f] disabled:opacity-45 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          {submitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Uploading story...</span>
            </>
          ) : (
            <span>Share story (24h)</span>
          )}
        </button>
      </form>
    </div>,
    document.body,
  );
}

// ============================================================================
// Full-Screen Immersive Story Viewer (Mobile + Desktop)
// ============================================================================
function StoryViewerModal({
  groups,
  groupIdx,
  storyIdx,
  onChangePosition,
  onViewed,
  onDeleted,
  onOpenProfile,
  onOpenConversation,
  onClose,
}: {
  groups: StoryGroup[];
  groupIdx: number;
  storyIdx: number;
  onChangePosition: (nextGroupIdx: number, nextStoryIdx: number) => void;
  onViewed: (storyId: string) => void;
  onDeleted: (storyId: string) => void;
  onOpenProfile: (uid: string) => void;
  onOpenConversation?: (convId: string) => void;
  onClose: () => void;
}) {
  const { profile } = useAuth();
  const group = groups[groupIdx];
  const story = group?.stories[storyIdx];
  const isOwner = story?.authorId === profile?.uid;

  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [progress, setProgress] = useState(0);
  const [replyText, setReplyText] = useState('');
  const [replySending, setReplySending] = useState(false);
  const [feedbackToast, setFeedbackToast] = useState<string | null>(null);
  const [viewersOpen, setViewersOpen] = useState(false);
  const [viewers, setViewers] = useState<StoryView[]>([]);
  const [loadingViewers, setLoadingViewers] = useState(false);
  const [swipeY, setSwipeY] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const holdPausedRef = useRef(false);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const swipeYRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);
  const replyNavTimerRef = useRef<number | null>(null);
  const advancedStoryIdRef = useRef<string | null>(null);

  useBackButtonClose(true, () => {
    if (viewersOpen) setViewersOpen(false);
    else onClose();
  });

  useEffect(() => {
    return () => {
      if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (replyNavTimerRef.current) window.clearTimeout(replyNavTimerRef.current);
    };
  }, []);

  const goNext = useCallback(() => {
    if (!group) return;
    if (storyIdx < group.stories.length - 1) {
      onChangePosition(groupIdx, storyIdx + 1);
    } else if (groupIdx < groups.length - 1) {
      onChangePosition(groupIdx + 1, 0);
    } else {
      onClose();
    }
  }, [group, groupIdx, groups.length, storyIdx, onChangePosition, onClose]);

  const goPrev = useCallback(() => {
    if (storyIdx > 0) {
      onChangePosition(groupIdx, storyIdx - 1);
    } else if (groupIdx > 0) {
      const prevGrp = groups[groupIdx - 1];
      onChangePosition(groupIdx - 1, Math.max(0, prevGrp.stories.length - 1));
    } else {
      setProgress(0);
    }
  }, [groupIdx, groups, storyIdx, onChangePosition]);

  // Lock background scroll
  useEffect(() => {
    const prevBody = document.body.style.overflow;
    const prevHtml = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevBody;
      document.documentElement.style.overflow = prevHtml;
    };
  }, []);

  // Record unique view when opening a story
  useEffect(() => {
    if (!story || !profile) return;
    advancedStoryIdRef.current = null;
    setProgress(0);
    setViewersOpen(false);
    onViewed(story.id);
    if (story.authorId !== profile.uid) {
      void recordStoryView(story.id, profile).catch(() => {});
    }
  }, [story?.id, story?.authorId, profile, onViewed]);

  // Auto-advance timer for image stories (pure state tick; transition handled in effect below)
  useEffect(() => {
    if (!story || story.mediaType === 'video' || paused || viewersOpen) return;
    const stepMs = 50;
    const increment = (stepMs / IMAGE_STORY_DURATION_MS) * 100;
    const timer = window.setInterval(() => {
      setProgress((prev) => (prev >= 100 ? 100 : Math.min(100, prev + increment)));
    }, stepMs);
    return () => window.clearInterval(timer);
  }, [story, paused, viewersOpen]);

  useEffect(() => {
    if (!story || story.mediaType === 'video' || paused || viewersOpen) return;
    if (progress >= 100 && advancedStoryIdRef.current !== story.id) {
      advancedStoryIdRef.current = story.id;
      setProgress(0);
      goNext();
    }
  }, [progress, story, paused, viewersOpen, goNext]);

  // Sync video play/pause
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (paused || viewersOpen) {
      v.pause();
    } else {
      void v.play().catch(() => {});
    }
  }, [paused, viewersOpen, story?.id]);

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (viewersOpen) setViewersOpen(false);
        else onClose();
        return;
      }
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.key === 'ArrowRight') goNext();
      else if (e.key === 'ArrowLeft') goPrev();
      else if (e.key === ' ') {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, viewersOpen, goNext, goPrev]);

  const showTempToast = (msg: string) => {
    setFeedbackToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setFeedbackToast((prev) => (prev === msg ? null : prev));
    }, 2000);
  };

  const handleOpenViewers = async () => {
    if (!story) return;
    setViewersOpen(true);
    setLoadingViewers(true);
    try {
      const list = await fetchStoryViewers(story.id);
      setViewers(list.filter((v) => v.viewerId !== story.authorId));
    } catch {
      setViewers([]);
    } finally {
      setLoadingViewers(false);
    }
  };

  const handleReact = async (emoji: string) => {
    if (!story || !profile) return;
    showTempToast(`Sent ${emoji}`);
    try {
      await reactToStory(story, profile, emoji);
    } catch {
      showTempToast('Could not send reaction');
    }
  };

  const handleReplySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!story || !profile || !replyText.trim() || replySending) return;
    setReplySending(true);
    try {
      const convId = await replyToStoryViaDM(story, profile, replyText);
      setReplyText('');
      showTempToast('Reply sent via DM');
      if (onOpenConversation) {
        if (replyNavTimerRef.current) window.clearTimeout(replyNavTimerRef.current);
        replyNavTimerRef.current = window.setTimeout(() => {
          replyNavTimerRef.current = null;
          onClose();
          onOpenConversation(convId);
        }, 650);
      }
    } catch (err) {
      showTempToast(err instanceof Error ? err.message : 'Unable to send reply');
    } finally {
      setReplySending(false);
    }
  };

  const handleDeleteCurrent = async () => {
    if (!story) return;
    try {
      await deleteStory(story.id);
      onDeleted(story.id);
      if (group.stories.length <= 1) {
        onClose();
      } else {
        onChangePosition(groupIdx, Math.max(0, storyIdx - 1));
      }
    } catch {
      showTempToast('Unable to delete story');
    }
  };

  if (!group || !story || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${group.authorDisplayName}'s story`}
      className="fixed inset-0 z-[100] h-[100dvh] w-full bg-[#0A0D13]/96 backdrop-blur-md flex items-center justify-center select-none"
      onClick={onClose}
    >
      {/* Desktop Prev Group / Story Chevron */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          goPrev();
        }}
        aria-label="Previous story"
        className="hidden md:flex absolute left-6 z-20 w-11 h-11 rounded-full bg-white/12 hover:bg-white/24 text-white items-center justify-center transition-colors cursor-pointer"
      >
        <ChevronLeft className="w-6 h-6" />
      </button>

      {/* Centered Portrait Story Card (Full-Screen on Mobile, 9:16 Stage on Desktop) */}
      <div
        onClick={(e) => e.stopPropagation()}
        onTouchStart={(e) => {
          const t = e.touches[0];
          swipeStartRef.current = { x: t.clientX, y: t.clientY };
          swipeYRef.current = 0;
          holdPausedRef.current = false;
          if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current);
          holdTimerRef.current = window.setTimeout(() => {
            holdPausedRef.current = true;
            setPaused(true);
          }, 220);
        }}
        onTouchMove={(e) => {
          if (!swipeStartRef.current) return;
          const dy = e.touches[0].clientY - swipeStartRef.current.y;
          if (dy > 14) {
            if (holdTimerRef.current) {
              window.clearTimeout(holdTimerRef.current);
              holdTimerRef.current = null;
            }
            swipeYRef.current = dy;
            setSwipeY(dy);
          }
        }}
        onTouchEnd={() => {
          if (holdTimerRef.current) {
            window.clearTimeout(holdTimerRef.current);
            holdTimerRef.current = null;
          }
          if (holdPausedRef.current) {
            holdPausedRef.current = false;
            setPaused(false);
          }
          const finalSwipeY = swipeYRef.current;
          swipeYRef.current = 0;
          swipeStartRef.current = null;
          if (finalSwipeY > 110) {
            onClose();
            return;
          }
          setSwipeY(0);
        }}
        onTouchCancel={() => {
          if (holdTimerRef.current) {
            window.clearTimeout(holdTimerRef.current);
            holdTimerRef.current = null;
          }
          if (holdPausedRef.current) {
            holdPausedRef.current = false;
            setPaused(false);
          }
          swipeYRef.current = 0;
          swipeStartRef.current = null;
          setSwipeY(0);
        }}
        style={{
          transform: swipeY > 0 ? `translateY(${swipeY}px) scale(${Math.max(0.9, 1 - swipeY / 900)})` : undefined,
        }}
        className="relative w-full h-[100dvh] md:h-[min(88dvh,780px)] md:w-[min(92vw,430px)] md:rounded-3xl overflow-hidden bg-black flex flex-col justify-between shadow-2xl transition-transform duration-150"
      >
        {/* Background Media */}
        <div className="absolute inset-0 bg-black flex items-center justify-center">
          {story.mediaType === 'video' && isSafeUrl(story.mediaUrl) ? (
            <video
              ref={videoRef}
              key={story.id}
              src={story.mediaUrl}
              autoPlay
              playsInline
              muted={muted}
              onTimeUpdate={(e) => {
                const v = e.currentTarget;
                if (v.duration > 0) setProgress((v.currentTime / v.duration) * 100);
              }}
              onEnded={goNext}
              className="w-full h-full object-contain"
            />
          ) : isSafeUrl(story.mediaUrl) ? (
            <img
              key={story.id}
              src={story.mediaUrl}
              alt={story.caption || `${group.authorDisplayName}'s story`}
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain"
            />
          ) : null}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-black/75 via-black/30 to-transparent" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-black/85 via-black/40 to-transparent" />
        </div>

        {/* Tap Left / Tap Right Invisible Navigation Zones */}
        <div className="absolute inset-y-24 inset-x-0 z-10 grid grid-cols-3">
          <button
            type="button"
            aria-label="Previous slide"
            onClick={goPrev}
            className="h-full w-full cursor-pointer focus:outline-none"
          />
          <button
            type="button"
            aria-label={paused ? 'Resume story' : 'Pause story'}
            onClick={() => setPaused((p) => !p)}
            className="h-full w-full cursor-pointer focus:outline-none"
          />
          <button
            type="button"
            aria-label="Next slide"
            onClick={goNext}
            className="h-full w-full cursor-pointer focus:outline-none"
          />
        </div>

        {/* Top Progress Bars + Creator Header */}
        <header
          className="relative z-20 px-3.5 space-y-2.5 text-white"
          style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top, 0px))' }}
        >
          <div className="flex items-center gap-1">
            {group.stories.map((s, idx) => (
              <div key={s.id} className="h-[3px] flex-1 rounded-full bg-white/30 overflow-hidden">
                <div
                  className="h-full bg-white rounded-full transition-[width] duration-75 linear"
                  style={{
                    width:
                      idx < storyIdx ? '100%' : idx === storyIdx ? `${Math.min(100, progress)}%` : '0%',
                  }}
                />
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => onOpenProfile(group.authorId)}
              className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
            >
              <Avatar src={group.authorAvatarUrl} name={group.authorDisplayName} size="sm" />
              <div className="min-w-0">
                <p className="text-xs font-bold truncate drop-shadow-xs flex items-center gap-1">
                  <span className="truncate">{group.authorDisplayName}</span>
                  <VerifiedBadge userId={group.authorId} size="xs" />
                </p>
                <p className="text-[11px] text-white/75 flex items-center gap-1.5">
                  <span>{formatRelativeTime(story.createdAt)}</span>
                  {story.privacy === 'followers' && (
                    <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-white/15">
                      <Lock className="w-2.5 h-2.5" />
                      Followers
                    </span>
                  )}
                </p>
              </div>
            </button>

            <div className="flex items-center gap-1 shrink-0">
              {story.mediaType === 'video' && (
                <button
                  type="button"
                  onClick={() => setMuted((m) => !m)}
                  aria-label={muted ? 'Unmute video' : 'Mute video'}
                  className="w-9 h-9 rounded-full bg-black/35 hover:bg-black/55 flex items-center justify-center cursor-pointer"
                >
                  {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
              )}
              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                aria-label={paused ? 'Resume' : 'Pause'}
                className="w-9 h-9 rounded-full bg-black/35 hover:bg-black/55 flex items-center justify-center cursor-pointer"
              >
                {paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
              </button>
              {isOwner && (
                <button
                  type="button"
                  onClick={handleDeleteCurrent}
                  aria-label="Delete story"
                  className="w-9 h-9 rounded-full bg-black/35 hover:bg-rose-600/80 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close story viewer"
                className="w-9 h-9 rounded-full bg-black/35 hover:bg-black/55 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
        </header>

        {/* Feedback Toast */}
        {feedbackToast && (
          <div className="relative z-30 self-center px-3.5 py-1.5 rounded-full bg-black/80 text-white text-xs font-semibold animate-campus-fade">
            {feedbackToast}
          </div>
        )}

        {/* Bottom Caption + Reactions / DM Reply OR Owner Viewers Bar */}
        <footer
          className="relative z-20 px-3.5 space-y-2.5 text-white"
          style={{ paddingBottom: 'max(0.9rem, env(safe-area-inset-bottom, 0px))' }}
        >
          {story.caption && (
            <p className="text-sm leading-snug text-white/95 drop-shadow-sm text-center px-2 pointer-events-auto">
              <MentionText
                text={story.caption}
                onOpenProfile={onOpenProfile}
                variant="onDark"
                linkifyUrls
              />
            </p>
          )}

          {isOwner ? (
            <div className="flex items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={handleOpenViewers}
                className="min-h-[42px] px-3.5 py-2 rounded-2xl bg-white/14 hover:bg-white/24 backdrop-blur-md text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <Eye className="w-4 h-4" />
                <span className="tabular-nums">
                  {story.viewsCount} {story.viewsCount === 1 ? 'viewer' : 'viewers'}
                </span>
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-center gap-1.5">
                {STORY_QUICK_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => handleReact(emoji)}
                    className="w-9 h-9 rounded-full bg-white/12 hover:bg-white/25 hover:scale-115 active:scale-95 text-base flex items-center justify-center transition-transform cursor-pointer"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
              <form onSubmit={handleReplySubmit} className="flex items-center gap-2">
                <input
                  type="text"
                  value={replyText}
                  onFocus={() => setPaused(true)}
                  onBlur={() => setPaused(false)}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder={`Reply to ${group.authorDisplayName.split(' ')[0]}...`}
                  className="flex-1 min-h-[42px] px-4 py-2 rounded-full bg-white/14 border border-white/25 text-white placeholder:text-white/65 text-[16px] sm:text-xs focus:outline-none focus:bg-white/20"
                />
                <button
                  type="submit"
                  disabled={!replyText.trim() || replySending}
                  aria-label="Send story reply"
                  className="min-h-[42px] min-w-[42px] rounded-full bg-[#F9632B] hover:bg-[#e5551f] disabled:opacity-45 text-white flex items-center justify-center cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          )}
        </footer>

        {/* Story Viewers Drawer (Owner Only) */}
        {viewersOpen && (
          <div
            onClick={() => setViewersOpen(false)}
            className="absolute inset-0 z-30 bg-black/60 flex items-end"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-h-[65%] bg-white dark:bg-[#121722] text-[#121417] dark:text-white rounded-t-[28px] p-4 pb-sheet-safe flex flex-col gap-3 animate-sheet-up overscroll-contain-sheet"
            >
              <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto -mt-1 shrink-0" />
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold">
                  Story viewers ({viewers.length})
                </h3>
                <button
                  type="button"
                  onClick={() => setViewersOpen(false)}
                  aria-label="Close viewers drawer"
                  className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto space-y-2">
                {loadingViewers ? (
                  <p className="text-xs text-slate-500 py-4 text-center">Loading viewers...</p>
                ) : viewers.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    No classmate views yet.
                  </p>
                ) : (
                  viewers.map((v) => (
                    <button
                      key={v.viewerId}
                      type="button"
                      onClick={() => onOpenProfile(v.viewerId)}
                      className="w-full flex items-center justify-between gap-3 p-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/60 text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar src={v.viewerAvatarUrl} name={v.viewerName} size="sm" />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold truncate">{v.viewerName}</p>
                          <p className="text-[11px] text-slate-500 truncate">@{v.viewerUsername}</p>
                        </div>
                      </div>
                      <span className="text-[11px] text-slate-400 shrink-0">
                        {formatRelativeTime(v.viewedAt)}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Desktop Next Group / Story Chevron */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          goNext();
        }}
        aria-label="Next story"
        className="hidden md:flex absolute right-6 z-20 w-11 h-11 rounded-full bg-white/12 hover:bg-white/24 text-white items-center justify-center transition-colors cursor-pointer"
      >
        <ChevronRight className="w-6 h-6" />
      </button>
    </div>,
    document.body,
  );
}
