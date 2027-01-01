import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BarChart3,
  Check,
  Gamepad2,
  Heart,
  MessageCircle,
  Plus,
  Repeat2,
  Search,
  Send,
  Share2,
  Shuffle,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useAuth } from '../contexts/AuthContext';
import { useBackButtonClose } from '../lib/backNavigation';
import { formatRelativeTime, isSafeUrl } from '../lib/constants';
import { isFlipMuted, setFlipMuted } from '../lib/flipAudio';
import { hapticTap } from '../lib/haptics';
import { emitPipEvent } from '../lib/pipEvents';
import { recordLoopAction } from '../lib/retentionLoop';
import {
  castPollVote,
  createPost,
  fetchFeedPosts,
  togglePostReaction,
} from '../services/campuslyService';
import type { FlipChallengeSeed } from '../services/flipChallengeService';
import {
  buildFlipWave,
  buildSingleGameCard,
  FLIP_EMOJIS,
  loadRecentFlipKeys,
  recordSeenFlipKey,
  subscribeFlipLive,
  type FlipCardItem,
  type FlipChannelHandle,
  type FlipEmoji,
} from '../services/flipService';
import type { Post, ReactionCounts } from '../types/campusly';
import { Avatar } from './Avatar';
import { ChristmasToggleButton } from './ChristmasTheme';
import type { ChaosCardCommonProps } from './flip/FlipChaosCards';
import { FlipChallengeProvider } from './flip/FlipChallengeContext';
import { FlipChallengeModal } from './flip/FlipChallengeModal';
import {
  FLIP_GAME_CATEGORIES,
  FLIP_GAME_CATALOG,
  getFlipGameBest,
  type FlipGameCategory,
} from './flip/flipGameCatalog';
import { FlipGameRouter } from './flip/FlipGameRouter';
import { MentionText } from './MentionText';
import { PostCommentsModal } from './PostCommentsModal';

interface FlipViewProps {
  onClose: () => void;
  onOpenProfile: (uid: string) => void;
  onShowToast?: (message: string) => void;
  initialChallenge?: FlipChallengeSeed | null;
  onInitialChallengeConsumed?: () => void;
}

const EDITORIAL_THEMES = [
  { name: 'Midnight Cobalt', bg: 'from-[#0B1739] via-[#13295F] to-[#1D3E8A]' },
  { name: 'Terracotta Dusk', bg: 'from-[#2D110A] via-[#6E2614] to-[#B84323]' },
  { name: 'Forest Library', bg: 'from-[#0A201A] via-[#123D31] to-[#1E5B49]' },
  { name: 'Obsidian Ink', bg: 'from-[#05060A] via-[#0F121D] to-[#1B2133]' },
  { name: 'Plum Afterhours', bg: 'from-[#210D28] via-[#451A53] to-[#6E2A7F]' },
  { name: 'Warm Espresso', bg: 'from-[#1F140E] via-[#432B1D] to-[#6A422B]' },
];

interface FloatingBurst {
  id: string;
  emoji: FlipEmoji;
  offsetX: number;
  rotate: number;
}

export function FlipView({
  onClose,
  onOpenProfile,
  onShowToast,
  initialChallenge = null,
  onInitialChallengeConsumed,
}: FlipViewProps) {
  const { profile } = useAuth();
  const uid = profile?.uid || 'guest';
  const displayName = profile?.displayName || 'Student';

  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [shuffleSeed, setShuffleSeed] = useState(() => Date.now());
  const [muted, setMuted] = useState(() => isFlipMuted());
  const [liveCount, setLiveCount] = useState(1);
  const [activeIndex, setActiveIndex] = useState(0);
  const [lockedGameCardId, setLockedGameCardId] = useState<string | null>(null);
  const lockedByGame = lockedGameCardId !== null;
  const [flippedCount, setFlippedCount] = useState(1);
  const [likedPostIds, setLikedPostIds] = useState<Set<string>>(() => new Set());
  const [pollVotes, setPollVotes] = useState<Record<string, string>>({});
  const [floatingBursts, setFloatingBursts] = useState<FloatingBurst[]>([]);
  const [doubleTapHeart, setDoubleTapHeart] = useState<{ cardId: string; nonce: number } | null>(null);
  const [pendingLiveDrop, setPendingLiveDrop] = useState<Post | null>(null);
  const [commentPost, setCommentPost] = useState<Post | null>(null);

  // Games Library modal state
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryCategory, setLibraryCategory] = useState<FlipGameCategory>('All');
  const [libraryQuery, setLibraryQuery] = useState('');

  // 5-second Drop / Stitch composer state
  const [dropOpen, setDropOpen] = useState(false);
  const [dropText, setDropText] = useState('');
  const [dropTheme, setDropTheme] = useState(1);
  const [dropIsPoll, setDropIsPoll] = useState(false);
  const [dropOptA, setDropOptA] = useState('');
  const [dropOptB, setDropOptB] = useState('');
  const [stitchLabel, setStitchLabel] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);
  const [dropError, setDropError] = useState<string | null>(null);

  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const channelRef = useRef<FlipChannelHandle | null>(null);
  const burstTimersRef = useRef<number[]>([]);
  const seenIndicesRef = useRef<Set<number>>(new Set([0]));
  const lastTapRef = useRef<{ cardId: string; time: number }>({ cardId: '', time: 0 });
  const swipeBackRef = useRef<{
    tracking: boolean;
    locked: boolean;
    cancelled: boolean;
    startX: number;
    startY: number;
    startTime: number;
  }>({
    tracking: false,
    locked: false,
    cancelled: false,
    startX: 0,
    startY: 0,
    startTime: 0,
  });
  const [swipeBackX, setSwipeBackX] = useState(0);
  const [swipeBackDragging, setSwipeBackDragging] = useState(false);
  const waveIndexRef = useRef(0);
  const postsRef = useRef<Post[]>([]);

  const pinnedGameIdRef = useRef<string | null>(initialChallenge?.gameId ?? null);
  const activeIndexRef = useRef(0);
  useEffect(() => {
    activeIndexRef.current = activeIndex;
  }, [activeIndex]);

  const [deck, setDeck] = useState<FlipCardItem[]>(() => {
    const wave = buildFlipWave([], Date.now(), 0, loadRecentFlipKeys());
    if (initialChallenge?.gameId) {
      return [buildSingleGameCard(initialChallenge.gameId, Date.now()), ...wave];
    }
    return wave;
  });

  useEffect(() => {
    postsRef.current = posts;
  }, [posts]);

  // Load real Campusly posts once and inject fresh wave cards seamlessly
  useEffect(() => {
    let active = true;
    fetchFeedPosts({ pageSize: 30 })
      .then(({ posts: loaded }) => {
        if (!active) return;
        setPosts(loaded);
        postsRef.current = loaded;
        waveIndexRef.current = 0;
        const wave = buildFlipWave(loaded, shuffleSeed, 0, loadRecentFlipKeys());
        const pinnedId = pinnedGameIdRef.current;
        if (pinnedId) {
          setDeck([buildSingleGameCard(pinnedId, shuffleSeed), ...wave]);
        } else {
          setDeck(wave);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [shuffleSeed]);

  // Infinite non-repeating deck append as user nears the end
  useEffect(() => {
    if (loading || deck.length === 0) return;
    if (activeIndex < deck.length - 5) return;
    const nextWave = waveIndexRef.current + 1;
    waveIndexRef.current = nextWave;
    const tail = deck
      .slice(-3)
      .filter((c): c is Extract<FlipCardItem, { kind: 'game' }> => c.kind === 'game')
      .map((c) => c.gameId);
    const appended = buildFlipWave(
      postsRef.current,
      shuffleSeed,
      nextWave,
      loadRecentFlipKeys(),
      tail,
    );
    setDeck((prev) => [...prev, ...appended]);
  }, [activeIndex, deck, loading, shuffleSeed]);

  // Track seen cards persistently across sessions so games stay fresh
  useEffect(() => {
    const current = deck[activeIndex];
    if (!current) return;
    if (current.kind === 'game') {
      recordSeenFlipKey(`game:${current.gameId}`);
    } else if (current.kind === 'post') {
      recordSeenFlipKey(`post:${current.post.id}`);
    }
  }, [activeIndex, deck]);

  useEffect(() => {
    return () => {
      burstTimersRef.current.forEach((t) => window.clearTimeout(t));
      burstTimersRef.current = [];
    };
  }, []);

  useBackButtonClose(libraryOpen, () => setLibraryOpen(false));
  useBackButtonClose(dropOpen, () => {
    if (!dropping) setDropOpen(false);
  });

  const spawnBurst = useCallback((emoji: FlipEmoji) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const burst: FloatingBurst = {
      id,
      emoji,
      offsetX: (Math.random() - 0.5) * 90,
      rotate: (Math.random() - 0.5) * 28,
    };
    setFloatingBursts((prev) => [...prev.slice(-14), burst]);
    const tid = window.setTimeout(() => {
      burstTimersRef.current = burstTimersRef.current.filter((t) => t !== tid);
      setFloatingBursts((prev) => prev.filter((b) => b.id !== id));
    }, 1150);
    burstTimersRef.current.push(tid);
  }, []);

  useEffect(() => {
    const handle = subscribeFlipLive({
      uid,
      displayName,
      onPresenceCount: (c) => setLiveCount(c),
      onReactionBurst: (evt) => spawnBurst(evt.emoji),
      onNewDrop: (evt) => {
        setPosts((prev) => (prev.some((p) => p.id === evt.post.id) ? prev : [evt.post, ...prev]));
        setPendingLiveDrop(evt.post);
      },
    });
    channelRef.current = handle;
    return () => {
      handle.unsubscribe();
      channelRef.current = null;
    };
  }, [uid, displayName, spawnBurst]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const scrollToIndex = useCallback(
    (idx: number, instant = false) => {
      const el = scrollerRef.current;
      if (!el) return;
      const clamped = Math.max(0, Math.min(deck.length - 1, idx));
      el.scrollTo({ top: clamped * el.clientHeight, behavior: instant ? 'auto' : 'smooth' });
    },
    [deck.length],
  );

  const handleJumpToGame = useCallback((gameId: string) => {
    hapticTap('medium');
    setLockedGameCardId(null);
    const newCard = buildSingleGameCard(gameId, Date.now());
    let targetIdx = 0;
    setDeck((prev) => {
      const insertAt = Math.max(0, Math.min(prev.length, activeIndexRef.current + 1));
      targetIdx = insertAt;
      const copy = [...prev];
      copy.splice(insertAt, 0, newCard);
      return copy;
    });
    setLibraryOpen(false);
    requestAnimationFrame(() => {
      const el = scrollerRef.current;
      if (!el) return;
      el.scrollTo({ top: targetIdx * el.clientHeight, behavior: 'auto' });
      setActiveIndex(targetIdx);
      seenIndicesRef.current.add(targetIdx);
      setFlippedCount(seenIndicesRef.current.size);
    });
  }, []);

  // Route incoming deep-linked challenge directly to its target game card
  const handledChallengeRef = useRef<string | null>(null);
  useEffect(() => {
    if (!initialChallenge) return;
    const key = `${initialChallenge.gameId}::${initialChallenge.roomCode}`;
    if (handledChallengeRef.current === key) return;
    const isInitialMountMatch = handledChallengeRef.current === null && pinnedGameIdRef.current === initialChallenge.gameId;
    handledChallengeRef.current = key;
    pinnedGameIdRef.current = initialChallenge.gameId;

    if (isInitialMountMatch) {
      requestAnimationFrame(() => {
        scrollerRef.current?.scrollTo({ top: 0, behavior: 'auto' });
        setActiveIndex(0);
      });
    } else {
      handleJumpToGame(initialChallenge.gameId);
    }
    onShowToast?.(
      initialChallenge.challengerName
        ? `Challenge from ${initialChallenge.challengerName} · Room ${initialChallenge.roomCode}`
        : `Joined Flip duel · Room ${initialChallenge.roomCode}`,
    );
    onInitialChallengeConsumed?.();
  }, [handleJumpToGame, initialChallenge, onInitialChallengeConsumed, onShowToast]);

  const handleReshuffle = () => {
    hapticTap('medium');
    setLockedGameCardId(null);
    const nextSeed = Date.now();
    waveIndexRef.current = 0;
    setShuffleSeed(nextSeed);
    setDeck(buildFlipWave(postsRef.current, nextSeed, 0, loadRecentFlipKeys()));
    seenIndicesRef.current = new Set([0]);
    setActiveIndex(0);
    setFlippedCount(1);
    scrollerRef.current?.scrollTo({ top: 0, behavior: 'auto' });
    onShowToast?.('Deck reshuffled — fresh games loaded!');
  };

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    setFlipMuted(next);
    hapticTap('light');
  };

  const handleScroll = useCallback(() => {
    if (lockedByGame) return;
    const el = scrollerRef.current;
    if (!el || el.clientHeight === 0) return;
    const nextIdx = Math.round(el.scrollTop / el.clientHeight);
    if (nextIdx !== activeIndex && nextIdx >= 0 && nextIdx < deck.length) {
      setActiveIndex(nextIdx);
      hapticTap('light');
      if (!seenIndicesRef.current.has(nextIdx)) {
        seenIndicesRef.current.add(nextIdx);
        setFlippedCount(seenIndicesRef.current.size);
      }
    }
  }, [activeIndex, deck.length, lockedByGame]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (dropOpen) {
          if (!dropping) setDropOpen(false);
          return;
        }
        if (libraryOpen) {
          setLibraryOpen(false);
          return;
        }
        if (commentPost || lockedByGame) return;
        onClose();
        return;
      }
      if (dropOpen || commentPost || libraryOpen || lockedByGame) return;
      if (e.key === 'ArrowDown' || e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        scrollToIndex(activeIndex + 1);
      } else if (e.key === 'ArrowUp' || e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        scrollToIndex(activeIndex - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, dropOpen, dropping, commentPost, libraryOpen, lockedByGame, onClose, scrollToIndex]);

  const handleEmojiBurst = useCallback(
    (card: FlipCardItem, emoji: FlipEmoji) => {
      hapticTap('light');
      spawnBurst(emoji);
      channelRef.current?.sendReactionBurst(card.id, emoji);
      recordLoopAction(uid, 'react', { customLabel: `Sent ${emoji}` });
    },
    [spawnBurst, uid],
  );

  const handleLikePost = useCallback(
    async (post: Post) => {
      if (!profile) return;
      const alreadyLiked = likedPostIds.has(post.id);
      const nextLiked = !alreadyLiked;

      setLikedPostIds((prev) => {
        const next = new Set(prev);
        if (nextLiked) next.add(post.id);
        else next.delete(post.id);
        return next;
      });

      const nextCounts: ReactionCounts = {
        ...post.reactionCounts,
        like: Math.max(0, (post.reactionCounts?.like || 0) + (nextLiked ? 1 : -1)),
      };
      setPosts((prev) =>
        prev.map((p) => (p.id === post.id ? { ...p, reactionCounts: nextCounts } : p)),
      );

      if (nextLiked) {
        hapticTap('medium');
        spawnBurst('❤️');
        setDoubleTapHeart({ cardId: `post:${post.id}`, nonce: Date.now() });
        channelRef.current?.sendReactionBurst(`post:${post.id}`, '❤️');
        recordLoopAction(profile.uid, 'react');
        emitPipEvent({ type: 'reaction_sent' });
      }

      try {
        await togglePostReaction({
          post,
          actor: profile,
          prevReaction: alreadyLiked ? 'like' : null,
          nextReaction: nextLiked ? 'like' : null,
          nextCounts,
        });
      } catch {
        // Optimistic revert ignored silently
      }
    },
    [profile, likedPostIds, spawnBurst],
  );

  const handleCardSurfaceTap = useCallback(
    (card: FlipCardItem) => {
      if (card.kind !== 'post') return;
      const now = Date.now();
      const prev = lastTapRef.current;
      if (prev.cardId === card.id && now - prev.time < 310) {
        lastTapRef.current = { cardId: '', time: 0 };
        if (!likedPostIds.has(card.post.id)) {
          void handleLikePost(card.post);
        } else {
          spawnBurst('❤️');
          setDoubleTapHeart({ cardId: card.id, nonce: now });
        }
      } else {
        lastTapRef.current = { cardId: card.id, time: now };
      }
    },
    [likedPostIds, handleLikePost, spawnBurst],
  );

  const handlePollVote = async (post: Post, optionId: string) => {
    if (!profile || pollVotes[post.id]) return;
    hapticTap('medium');
    setPollVotes((prev) => ({ ...prev, [post.id]: optionId }));
    setPosts((prev) =>
      prev.map((p) =>
        p.id === post.id
          ? {
              ...p,
              pollTotalVotes: (p.pollTotalVotes || 0) + 1,
              pollOptions: (p.pollOptions || []).map((o) =>
                o.id === optionId ? { ...o, votes: o.votes + 1 } : o,
              ),
            }
          : p,
      ),
    );
    recordLoopAction(profile.uid, 'vote');
    try {
      await castPollVote(post.id, profile.uid, optionId);
    } catch {
      // Ignore transient error
    }
  };

  const handleOpenPostPrompt = (prompt: string, label?: string) => {
    setStitchLabel(label || null);
    setDropText(prompt);
    setDropIsPoll(false);
    setDropError(null);
    setDropOpen(true);
  };

  const handleShareArcade = async (message: string) => {
    const url = `${window.location.origin}/?route=flip`;
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Campusly Flip Arcade', text: message, url });
        return;
      }
      await navigator.clipboard.writeText(`${message}\n${url}`);
      onShowToast?.('Copied! Challenge your campus squad.');
    } catch {
      // Cancelled
    }
  };

  const handleShareCard = async (card: FlipCardItem) => {
    hapticTap('light');
    if (card.kind === 'post') {
      const url = `${window.location.origin}/?post=${card.post.id}`;
      try {
        if (navigator.share) {
          await navigator.share({
            title: 'Campusly Flip',
            text: card.post.content.slice(0, 110),
            url,
          });
          return;
        }
        await navigator.clipboard.writeText(url);
        onShowToast?.('Link copied!');
      } catch {
        // Cancelled
      }
    } else {
      await handleShareArcade(
        `Open Campusly Flip — ${FLIP_GAME_CATALOG.length} instant arcade, racing & brain games inside!`,
      );
    }
  };

  const handleSubmitDrop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !dropText.trim() || dropping) return;
    if (dropIsPoll && (!dropOptA.trim() || !dropOptB.trim())) {
      setDropError('Add both poll options or turn off the poll toggle.');
      return;
    }

    setDropping(true);
    setDropError(null);
    try {
      const created = await createPost({
        author: profile,
        feedScope: 'public',
        type: dropIsPoll ? 'poll' : 'text',
        content: dropText.trim(),
        pollOptions: dropIsPoll ? [dropOptA.trim(), dropOptB.trim()] : undefined,
      });
      setPosts((prev) => [created, ...prev]);
      channelRef.current?.sendNewDrop(created);
      recordLoopAction(profile.uid, 'post', { customLabel: 'Flip dropped!' });
      spawnBurst('🔥');
      setDropText('');
      setDropOptA('');
      setDropOptB('');
      setDropIsPoll(false);
      setStitchLabel(null);
      setDropOpen(false);
      onShowToast?.('Dropped live to Campus Flip!');
    } catch (err) {
      setDropError(err instanceof Error ? err.message : 'Unable to drop card.');
    } finally {
      setDropping(false);
    }
  };

  const filteredCatalog = useMemo(() => {
    const q = libraryQuery.trim().toLowerCase();
    return FLIP_GAME_CATALOG.filter((g) => {
      if (libraryCategory === 'Featured' && !g.featured) return false;
      if (
        libraryCategory !== 'All' &&
        libraryCategory !== 'Featured' &&
        g.category !== libraryCategory
      ) {
        return false;
      }
      if (!q) return true;
      return (
        g.title.toLowerCase().includes(q) ||
        g.tagline.toLowerCase().includes(q) ||
        g.category.toLowerCase().includes(q)
      );
    });
  }, [libraryCategory, libraryQuery]);

  const renderGameCard = (card: Extract<FlipCardItem, { kind: 'game' }>, idx: number) => {
    const common: ChaosCardCommonProps = {
      isActive: activeIndex === idx,
      isNearby:
        typeof window !== 'undefined' &&
        (window.innerWidth < 768 || Boolean(window.matchMedia?.('(pointer: coarse)').matches))
          ? activeIndex === idx
          : Math.abs(idx - activeIndex) <= 1,
      salt: card.salt,
      onReward: (label, xp) => {
        recordLoopAction(uid, 'arena', { customLabel: label, bonusXp: xp });
      },
      onSharePrank: (msg) => void handleShareArcade(msg),
      onPostPrompt: (prompt) => handleOpenPostPrompt(prompt, 'Post to Campus'),
      onNextCard: () => {
        setLockedGameCardId(null);
        scrollToIndex(idx + 1);
      },
      onGameActiveChange: (active) => {
        setLockedGameCardId((prev) => {
          if (active) return card.id;
          return prev === card.id ? null : prev;
        });
      },
    };

    return <FlipGameRouter gameId={card.gameId} {...common} />;
  };

  const handleFlipTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (
      typeof window === 'undefined' ||
      window.innerWidth >= 1024 ||
      lockedByGame ||
      dropOpen ||
      libraryOpen ||
      commentPost ||
      e.touches.length !== 1
    ) {
      swipeBackRef.current.tracking = false;
      return;
    }
    const target = e.target as HTMLElement | null;
    if (
      target?.closest(
        'input, textarea, select, [contenteditable="true"], [data-no-flip-swipe="true"]',
      )
    ) {
      swipeBackRef.current.tracking = false;
      return;
    }
    const t = e.touches[0];
    swipeBackRef.current = {
      tracking: true,
      locked: false,
      cancelled: false,
      startX: t.clientX,
      startY: t.clientY,
      startTime: performance.now(),
    };
  };

  const handleFlipTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const s = swipeBackRef.current;
    if (!s.tracking || s.cancelled || lockedByGame || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - s.startX;
    const dy = t.clientY - s.startY;
    if (!s.locked) {
      if (Math.abs(dy) > 12 && Math.abs(dy) >= Math.abs(dx)) {
        s.cancelled = true;
        return;
      }
      if (dx < -10) {
        s.cancelled = true;
        return;
      }
      if (dx > 14 && dx > Math.abs(dy) * 1.35) {
        s.locked = true;
        setSwipeBackDragging(true);
      } else {
        return;
      }
    }
    setSwipeBackX(Math.max(0, dx));
  };

  const handleFlipTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const s = swipeBackRef.current;
    if (!s.tracking) return;
    const wasLocked = s.locked;
    const endX = e.changedTouches[0]?.clientX ?? s.startX;
    const dx = Math.max(0, endX - s.startX);
    const dt = Math.max(1, performance.now() - s.startTime);
    const velocity = dx / dt;
    s.tracking = false;
    s.locked = false;
    s.cancelled = false;
    setSwipeBackDragging(false);
    if (!wasLocked) {
      setSwipeBackX(0);
      return;
    }
    const threshold = Math.min(110, window.innerWidth * 0.25);
    if (dx > threshold || (dx > 52 && velocity > 0.42)) {
      hapticTap('light');
      setSwipeBackX(0);
      onClose();
    } else {
      setSwipeBackX(0);
    }
  };

  const handleFlipTouchCancel = () => {
    swipeBackRef.current.tracking = false;
    swipeBackRef.current.locked = false;
    swipeBackRef.current.cancelled = false;
    setSwipeBackDragging(false);
    setSwipeBackX(0);
  };

  return (
    <FlipChallengeProvider
      uid={uid}
      displayName={displayName}
      avatarUrl={profile?.avatarUrl}
      initialChallenge={initialChallenge}
      onJumpToGame={handleJumpToGame}
      onShowToast={onShowToast}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label="Campusly Flip Arcade"
        initial={{ x: '100%' }}
        animate={{ x: swipeBackX }}
        exit={{ x: '100%' }}
        transition={
          swipeBackDragging
            ? { duration: 0 }
            : { type: 'spring', stiffness: 420, damping: 38, mass: 0.85 }
        }
        onTouchStart={handleFlipTouchStart}
        onTouchMove={handleFlipTouchMove}
        onTouchEnd={handleFlipTouchEnd}
        onTouchCancel={handleFlipTouchCancel}
        className="fixed inset-0 z-50 bg-[#05060A] text-white flex flex-col select-none campus-gpu-layer"
      >
      {/* Top Minimal HUD */}
      <header className="absolute top-0 inset-x-0 z-30 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] pl-[max(0.75rem,env(safe-area-inset-left,0px))] pr-[max(0.75rem,env(safe-area-inset-right,0px))] sm:px-6 pb-3 flex items-center justify-between gap-2 bg-gradient-to-b from-black/75 via-black/30 to-transparent pointer-events-none">
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 pointer-events-auto">
          <button
            type="button"
            onClick={onClose}
            aria-label="Exit Flip"
            className="min-h-[42px] min-w-[42px] rounded-full bg-[#090D1D]/85 border border-white/15 flex items-center justify-center hover:bg-white/15 shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <p className="font-display text-base font-extrabold tracking-tight leading-none truncate">
              Flip
            </p>
            <p className="text-[11px] text-white/75 mt-0.5 tabular-nums flex items-center gap-1.5 whitespace-nowrap">
              <Users className="w-3 h-3 shrink-0" />
              <span>{liveCount} live</span>
              <span aria-hidden="true" className="hidden min-[390px]:inline">·</span>
              <span className="hidden min-[390px]:inline">{flippedCount} flipped</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 pointer-events-auto">
          <ChristmasToggleButton variant="compact" className="hidden min-[380px]:inline-flex" />
          <button
            type="button"
            onClick={() => {
              hapticTap('light');
              setLibraryOpen(true);
            }}
            aria-label="Browse all Flip games"
            className="min-h-[44px] sm:min-h-[40px] px-2.5 sm:px-3 rounded-full bg-[#090D1D]/85 border border-white/20 text-white text-xs font-extrabold inline-flex items-center gap-1.5 hover:bg-white/15 cursor-pointer active:scale-95 transition-transform whitespace-nowrap shrink-0"
          >
            <Gamepad2 className="w-4 h-4 text-[#FF5C35] shrink-0" />
            <span className="tabular-nums">{FLIP_GAME_CATALOG.length}</span>
          </button>
          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={muted ? 'Unmute Flip sound effects' : 'Mute Flip sound effects'}
            className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px] rounded-full bg-[#090D1D]/85 border border-white/15 flex items-center justify-center hover:bg-white/15 cursor-pointer shrink-0"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={handleReshuffle}
            aria-label="Reshuffle deck"
            className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px] rounded-full bg-[#090D1D]/85 border border-white/15 flex items-center justify-center hover:bg-white/15 cursor-pointer shrink-0"
          >
            <Shuffle className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => handleOpenPostPrompt('')}
            className="min-h-[44px] sm:min-h-[40px] px-2.5 sm:px-3.5 rounded-full bg-white text-[#0F172A] text-xs font-extrabold inline-flex items-center gap-1 shadow-lg active:scale-95 transition-transform cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4 stroke-[2.5] shrink-0" />
            <span className="hidden min-[360px]:inline">Drop</span>
          </button>
        </div>
      </header>

      {/* Thin top deck progress bar */}
      <div className="absolute top-0 inset-x-0 z-40 h-[3px] bg-white/10 pointer-events-none">
        <div
          className="h-full bg-gradient-to-r from-[#FF5C35] to-indigo-400 transition-all duration-200"
          style={{
            width: `${deck.length > 0 ? Math.min(100, ((activeIndex + 1) / deck.length) * 100) : 0}%`,
          }}
        />
      </div>

      {/* Live Drop Alert Toast */}
      <AnimatePresence>
        {pendingLiveDrop && (
          <motion.button
            type="button"
            initial={{ opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -16 }}
            onClick={() => {
              setPendingLiveDrop(null);
              handleReshuffle();
            }}
            className="absolute top-[calc(env(safe-area-inset-top,0px)+4.5rem)] left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-full bg-[#FF5C35] text-white text-xs font-bold shadow-xl cursor-pointer whitespace-nowrap"
          >
            New spark by {pendingLiveDrop.authorDisplayName.split(' ')[0]} · Reshuffle
          </motion.button>
        )}
      </AnimatePresence>

      {/* Floating Multiplayer Emoji Flood */}
      <div
        aria-hidden="true"
        className="fixed inset-y-0 right-12 sm:right-24 w-32 z-30 pointer-events-none overflow-hidden"
      >
        <AnimatePresence>
          {floatingBursts.map((b) => (
            <motion.span
              key={b.id}
              initial={{ opacity: 0, y: '78vh', x: b.offsetX, scale: 0.65, rotate: 0 }}
              animate={{ opacity: [0, 1, 1, 0], y: '18vh', x: b.offsetX * 1.15, scale: [0.85, 1.35, 1], rotate: b.rotate }}
              exit={{ opacity: 0 }}
              transition={{ duration: 1.05, ease: [0.16, 1, 0.3, 1] }}
              className="absolute text-3xl drop-shadow-md"
              style={{ left: '50%' }}
            >
              {b.emoji}
            </motion.span>
          ))}
        </AnimatePresence>
      </div>

      {/* Desktop Arrow Navigation */}
      {!lockedByGame && (
        <div className="hidden lg:flex flex-col gap-2 fixed right-3 xl:right-8 top-1/2 -translate-y-1/2 z-30">
          <button
            type="button"
            onClick={() => scrollToIndex(activeIndex - 1)}
            disabled={activeIndex <= 0}
            aria-label="Previous card"
            className="w-11 h-11 rounded-full bg-[#090D1D]/85 hover:bg-white/20 disabled:opacity-25 border border-white/15 flex items-center justify-center cursor-pointer"
          >
            <ArrowUp className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => scrollToIndex(activeIndex + 1)}
            disabled={activeIndex >= deck.length - 1}
            aria-label="Next card"
            className="w-11 h-11 rounded-full bg-[#090D1D]/85 hover:bg-white/20 disabled:opacity-25 border border-white/15 flex items-center justify-center cursor-pointer"
          >
            <ArrowDown className="w-5 h-5" />
          </button>
        </div>
      )}

      {/* 120Hz Vertical Snap-Scroll Deck (hard-locked while playing scroll-locking games) */}
      <div
        ref={scrollerRef}
        onScroll={handleScroll}
        className={`flex-1 h-[100dvh] no-scrollbar ${
          lockedByGame
            ? 'overflow-hidden touch-none'
            : 'overflow-y-scroll snap-y snap-mandatory'
        }`}
      >
        {loading ? (
          <div className="h-[100dvh] snap-start flex items-center justify-center">
            <div className="space-y-2 text-center">
              <div className="w-10 h-10 rounded-full border-2 border-white/25 border-t-white animate-spin mx-auto" />
              <p className="text-xs font-semibold text-white/70">Loading Flip Arcade...</p>
            </div>
          </div>
        ) : (
          deck.map((card, idx) => {
            const theme = EDITORIAL_THEMES[card.themeIndex % EDITORIAL_THEMES.length];
            const showHeartBurst = doubleTapHeart?.cardId === card.id;
            const isGame = card.kind === 'game';

            return (
              <section
                key={card.id}
                onClick={() => handleCardSurfaceTap(card)}
                className="relative h-[100dvh] w-full snap-start snap-always flex items-center justify-center overflow-hidden"
              >
                <div
                  aria-hidden="true"
                  className={`absolute inset-0 bg-gradient-to-br ${theme.bg}`}
                />

                <div
                  className={`relative z-10 w-full h-full md:overflow-hidden md:border md:border-white/15 holiday-christmas-frame md:shadow-2xl flex flex-col justify-between transition-[max-width] duration-200 ${
                    isGame
                      ? 'md:max-w-[700px] lg:max-w-[920px] xl:max-w-[1100px] md:h-[min(calc(100dvh-2.25rem),840px)] md:rounded-[28px]'
                      : 'md:max-w-[500px] lg:max-w-[560px] md:h-[calc(100dvh-2.5rem)] md:rounded-[32px]'
                  }`}
                >
                  {card.kind === 'post' && card.post.imageUrls?.[0] && isSafeUrl(card.post.imageUrls[0]) && (
                    <>
                      <img
                        src={card.post.imageUrls[0]}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="absolute inset-0 w-full h-full object-cover"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-black/30" />
                    </>
                  )}

                  <AnimatePresence>
                    {showHeartBurst && (
                      <motion.div
                        key={doubleTapHeart?.nonce}
                        initial={{ scale: 0.4, opacity: 0 }}
                        animate={{ scale: [0.6, 1.35, 1.1], opacity: [0, 1, 0] }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.7 }}
                        className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none"
                      >
                        <Heart className="w-24 h-24 fill-[#FF5C35] text-[#FF5C35] drop-shadow-2xl" />
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Card Body */}
                  <div
                    className={`relative z-10 flex-1 min-h-0 flex flex-col ${
                      isGame
                        ? lockedByGame
                          ? 'justify-center px-0 sm:px-3 pt-[calc(env(safe-area-inset-top,0px)+3.75rem)] md:pt-14 pb-[max(0.5rem,env(safe-area-inset-bottom,0px))] md:pb-3'
                          : 'justify-center px-0 sm:px-3 pt-[calc(env(safe-area-inset-top,0px)+3.75rem)] md:pt-14 pb-[calc(env(safe-area-inset-bottom,0px)+4.75rem)] md:pb-[4.5rem]'
                        : 'justify-end p-5 sm:p-7 pb-[calc(env(safe-area-inset-bottom,0px)+5.5rem)] pr-16 sm:pr-20'
                    }`}
                  >
                    {card.kind === 'game' && renderGameCard(card, idx)}

                    {card.kind === 'post' && (
                      <div className="space-y-4">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenProfile(card.post.authorId);
                          }}
                          className="flex items-center gap-2.5 cursor-pointer group text-left"
                        >
                          <Avatar
                            src={card.post.authorAvatarUrl}
                            name={card.post.authorDisplayName}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-white leading-tight group-hover:underline truncate">
                              {card.post.authorDisplayName}
                            </p>
                            <p className="text-[11px] text-white/75 truncate">
                              {[card.post.authorCollege || 'Campus', formatRelativeTime(card.post.createdAt)]
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                          </div>
                        </button>

                        <p
                          className={`font-display font-bold text-white leading-[1.2] tracking-[-0.02em] ${
                            card.post.imageUrls && card.post.imageUrls.length > 0
                              ? 'text-lg sm:text-xl line-clamp-5'
                              : card.post.content.length < 95
                                ? 'text-[28px] sm:text-[34px]'
                                : 'text-xl sm:text-2xl line-clamp-8'
                          }`}
                        >
                          <MentionText
                            text={card.post.content}
                            mentions={card.post.mentions}
                            onOpenProfile={onOpenProfile}
                            variant="onDark"
                            linkifyUrls
                          />
                        </p>

                        {card.post.pollOptions && card.post.pollOptions.length > 0 && (
                          <div className="space-y-2 pt-1" onClick={(e) => e.stopPropagation()}>
                            {card.post.pollOptions.map((opt) => {
                              const picked = pollVotes[card.post.id] === opt.id;
                              const hasVoted = Boolean(pollVotes[card.post.id]);
                              const total = Math.max(1, card.post.pollTotalVotes || 0);
                              const pct = hasVoted ? Math.round((opt.votes / total) * 100) : 0;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => void handlePollVote(card.post, opt.id)}
                                  disabled={hasVoted}
                                  className="relative w-full min-h-[46px] px-4 rounded-2xl bg-black/45 border border-white/22 text-left text-sm font-semibold text-white overflow-hidden cursor-pointer disabled:cursor-default"
                                >
                                  {hasVoted && (
                                    <motion.div
                                      initial={{ width: 0 }}
                                      animate={{ width: `${pct}%` }}
                                      className={`absolute inset-y-0 left-0 ${
                                        picked ? 'bg-[#FF5C35]/70' : 'bg-white/20'
                                      }`}
                                    />
                                  )}
                                  <span className="relative z-10 flex items-center justify-between gap-2">
                                    <span className="truncate">{opt.text}</span>
                                    {hasVoted && (
                                      <span className="font-mono text-xs tabular-nums shrink-0 inline-flex items-center gap-1">
                                        {picked && <Check className="w-3.5 h-3.5" />}
                                        {pct}%
                                      </span>
                                    )}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {card.kind === 'drop_cta' && (
                      <div className="space-y-4 my-auto text-left" onClick={(e) => e.stopPropagation()}>
                        <p className="text-xs font-semibold text-amber-300">Pass the mic</p>
                        <h2 className="font-display text-[32px] sm:text-[38px] font-extrabold text-white leading-[1.08] tracking-[-0.03em]">
                          Drop a line into the Flip deck
                        </h2>
                        <p className="text-sm text-white/80 max-w-sm leading-relaxed">
                          Add a hot take, question, or 2-option poll between arcade rounds. Everyone flipping sees it live.
                        </p>
                        <button
                          type="button"
                          onClick={() => handleOpenPostPrompt('')}
                          className="min-h-[48px] px-6 rounded-full bg-white text-[#0F172A] text-sm font-extrabold inline-flex items-center gap-2 shadow-xl active:scale-95 transition-transform cursor-pointer"
                        >
                          <Plus className="w-4 h-4 stroke-[2.5]" />
                          Drop a Spark
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Right-Side Action Rail (posts only) */}
                  {card.kind === 'post' && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute right-3 bottom-24 z-20 flex flex-col items-center gap-3.5"
                    >
                      <button
                        type="button"
                        onClick={() => void handleLikePost(card.post)}
                        aria-label="Like post"
                        className="flex flex-col items-center gap-1 cursor-pointer active:scale-90 transition-transform"
                      >
                        <span
                          className={`w-11 h-11 rounded-full flex items-center justify-center border ${
                            likedPostIds.has(card.post.id)
                              ? 'bg-[#FF5C35] border-[#FF5C35] text-white'
                              : 'bg-black/60 border-white/18 text-white'
                          }`}
                        >
                          <Heart
                            className={`w-5 h-5 ${likedPostIds.has(card.post.id) ? 'fill-current' : ''}`}
                          />
                        </span>
                        <span className="text-[11px] font-bold tabular-nums">
                          {Object.values(card.post.reactionCounts || {}).reduce((a, b) => a + (b || 0), 0)}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setCommentPost(card.post)}
                        aria-label="Open comments"
                        className="flex flex-col items-center gap-1 cursor-pointer active:scale-90 transition-transform"
                      >
                        <span className="w-11 h-11 rounded-full bg-black/60 border border-white/18 flex items-center justify-center">
                          <MessageCircle className="w-5 h-5" />
                        </span>
                        <span className="text-[11px] font-bold tabular-nums">
                          {card.post.commentsCount || 0}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          handleOpenPostPrompt(
                            `Replying to @${card.post.authorUsername || card.post.authorDisplayName}: "${card.post.content.slice(0, 80)}"\n\nMy take: `,
                            `Stitching ${card.post.authorDisplayName}`,
                          )
                        }
                        aria-label="Stitch reply"
                        className="flex flex-col items-center gap-1 cursor-pointer active:scale-90 transition-transform"
                      >
                        <span className="w-11 h-11 rounded-full bg-black/60 border border-white/18 flex items-center justify-center">
                          <Repeat2 className="w-5 h-5" />
                        </span>
                        <span className="text-[11px] font-bold">Stitch</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleShareCard(card)}
                        aria-label="Share card"
                        className="flex flex-col items-center gap-1 cursor-pointer active:scale-90 transition-transform"
                      >
                        <span className="w-11 h-11 rounded-full bg-black/60 border border-white/18 flex items-center justify-center">
                          <Share2 className="w-5 h-5" />
                        </span>
                        <span className="text-[11px] font-bold">Share</span>
                      </button>
                    </div>
                  )}

                  {/* Bottom Live Emoji Flood Bar (hidden while playing an active game) */}
                  {card.kind !== 'drop_cta' && !lockedByGame && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute bottom-[calc(env(safe-area-inset-bottom,0px)+0.75rem)] sm:bottom-4 left-[max(0.75rem,env(safe-area-inset-left,0px))] right-[max(0.75rem,env(safe-area-inset-right,0px))] sm:inset-x-4 z-20 flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-0.5 sm:gap-1 bg-[#090D1D]/85 border border-white/15 rounded-full px-1 sm:px-1.5 py-1 min-w-0">
                        {FLIP_EMOJIS.map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => handleEmojiBurst(card, emoji)}
                            aria-label={`React ${emoji}`}
                            className="w-8 h-8 sm:w-9 sm:h-9 rounded-full hover:bg-white/15 flex items-center justify-center text-base sm:text-lg active:scale-125 transition-transform cursor-pointer shrink-0"
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>

                      {idx < deck.length - 1 && (
                        <button
                          type="button"
                          onClick={() => scrollToIndex(idx + 1)}
                          aria-label="Next Flip card"
                          className="min-h-[40px] sm:min-h-[42px] px-3 sm:px-3.5 rounded-full bg-[#090D1D]/85 hover:bg-white/20 border border-white/15 text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                        >
                          <span className="hidden min-[360px]:inline">Swipe</span>
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </section>
            );
          })
        )}
      </div>

      {/* 124-Game Flip Arcade Library Drawer */}
      <AnimatePresence>
        {libraryOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[75] bg-black/84 flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setLibraryOpen(false)}
          >
            <motion.div
              data-no-flip-swipe="true"
              onClick={(e) => e.stopPropagation()}
              initial={{ y: 50, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 50, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 420, damping: 34 }}
              className="w-full sm:max-w-3xl lg:max-w-4xl h-[90dvh] sm:h-[84dvh] rounded-t-[28px] sm:rounded-[28px] bg-[#0B1020] border border-white/15 holiday-christmas-frame flex flex-col overflow-hidden shadow-2xl pb-[env(safe-area-inset-bottom,0px)]"
            >
              <div className="shrink-0 p-4 sm:p-5 border-b border-white/10 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-lg font-black text-white leading-none">
                      Flip Arcade Library
                    </h2>
                    <p className="text-xs text-white/65 mt-1">
                      {FLIP_GAME_CATALOG.length} instant playable games · zero waits
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLibraryOpen(false)}
                    aria-label="Close games library"
                    className="w-10 h-10 rounded-full bg-white/12 flex items-center justify-center text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="relative">
                  <Search className="w-4 h-4 text-white/50 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={libraryQuery}
                    onChange={(e) => setLibraryQuery(e.target.value)}
                    placeholder={`Search ${FLIP_GAME_CATALOG.length} games by name or genre...`}
                    className="w-full min-h-[44px] pl-10 pr-4 rounded-2xl bg-white/8 border border-white/15 text-sm text-white placeholder:text-white/45 focus:outline-none focus:border-[#FF5C35]"
                  />
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  {FLIP_GAME_CATEGORIES.map((cat) => {
                    const active = libraryCategory === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => {
                          hapticTap('light');
                          setLibraryCategory(cat);
                        }}
                        className={`shrink-0 min-h-[36px] px-3.5 rounded-full text-xs font-extrabold cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#FF5C35] text-white'
                            : 'bg-white/8 text-white/75 hover:bg-white/14'
                        }`}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 content-start pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)]">
                {filteredCatalog.length === 0 ? (
                  <p className="col-span-full text-center text-sm text-white/60 py-10">
                    No matching games found. Try another category or keyword.
                  </p>
                ) : (
                  filteredCatalog.map((g) => {
                    const best = getFlipGameBest(g.id);
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => handleJumpToGame(g.id)}
                        className="text-left p-3.5 rounded-2xl bg-white/6 hover:bg-white/12 border border-white/12 flex flex-col justify-between gap-2 cursor-pointer active:scale-[0.98] transition-transform min-h-[86px]"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-black text-white truncate">{g.title}</p>
                            <p
                              className="text-[11px] font-bold mt-0.5"
                              style={{ color: g.accent }}
                            >
                              {g.category}
                            </p>
                          </div>
                          {best > 0 && (
                            <span className="text-[11px] font-mono font-bold text-amber-300 inline-flex items-center gap-1 shrink-0">
                              <Trophy className="w-3 h-3" />
                              {best}
                              {g.unitLabel || ''}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-white/70 line-clamp-2 leading-snug">
                          {g.tagline}
                        </p>
                      </button>
                    );
                  })
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 5-Second Drop / Stitch Composer Modal */}
      <AnimatePresence>
        {dropOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[70] bg-black/80 flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setDropOpen(false)}
          >
            <motion.form
              onSubmit={(e) => void handleSubmitDrop(e)}
              onClick={(e) => e.stopPropagation()}
              initial={{ y: 60, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 60, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 460, damping: 34 }}
              className={`w-full sm:max-w-md rounded-t-[30px] sm:rounded-[30px] bg-gradient-to-br ${EDITORIAL_THEMES[dropTheme].bg} border border-white/15 p-5 sm:p-6 space-y-4 shadow-2xl pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)]`}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-lg font-extrabold text-white">
                    {stitchLabel || 'Drop a Flip Spark'}
                  </h3>
                  <p className="text-[11px] text-white/70">
                    Lands live on Campus Flip and your real feed
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDropOpen(false)}
                  aria-label="Close composer"
                  className="w-9 h-9 rounded-full bg-white/12 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-2">
                {EDITORIAL_THEMES.map((t, i) => (
                  <button
                    key={t.name}
                    type="button"
                    onClick={() => setDropTheme(i)}
                    aria-label={t.name}
                    className={`w-7 h-7 rounded-full bg-gradient-to-br ${t.bg} border-2 cursor-pointer transition-transform ${
                      dropTheme === i ? 'border-white scale-110' : 'border-white/25'
                    }`}
                  />
                ))}
                <button
                  type="button"
                  onClick={() => setDropIsPoll((v) => !v)}
                  className={`ml-auto min-h-[32px] px-3 rounded-full text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                    dropIsPoll ? 'bg-white text-[#0F172A]' : 'bg-white/15 text-white'
                  }`}
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  Poll
                </button>
              </div>

              <textarea
                rows={4}
                maxLength={500}
                value={dropText}
                onChange={(e) => setDropText(e.target.value)}
                placeholder="Say the thing nobody in the lecture hall wants to say first..."
                className="w-full rounded-2xl bg-black/25 border border-white/15 p-3.5 text-base font-semibold text-white placeholder:text-white/45 focus:outline-none focus:border-white/45 resize-none"
                autoFocus
              />

              {dropIsPoll && (
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    maxLength={60}
                    value={dropOptA}
                    onChange={(e) => setDropOptA(e.target.value)}
                    placeholder="Option 1"
                    className="min-h-[40px] px-3 rounded-xl bg-black/25 border border-white/15 text-xs font-semibold text-white placeholder:text-white/45 focus:outline-none"
                  />
                  <input
                    type="text"
                    maxLength={60}
                    value={dropOptB}
                    onChange={(e) => setDropOptB(e.target.value)}
                    placeholder="Option 2"
                    className="min-h-[40px] px-3 rounded-xl bg-black/25 border border-white/15 text-xs font-semibold text-white placeholder:text-white/45 focus:outline-none"
                  />
                </div>
              )}

              {dropError && (
                <p className="text-xs font-medium text-rose-300">{dropError}</p>
              )}

              <button
                type="submit"
                disabled={dropping || !dropText.trim()}
                className="w-full min-h-[46px] rounded-full bg-white text-[#0F172A] text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 active:scale-[0.98] transition-transform"
              >
                <Send className="w-4 h-4" />
                {dropping ? 'Dropping live...' : 'Drop to Campus'}
              </button>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {commentPost && (
        <PostCommentsModal
          open={Boolean(commentPost)}
          post={commentPost}
          onClose={() => setCommentPost(null)}
          onOpenProfile={(targetUid) => {
            setCommentPost(null);
            onClose();
            onOpenProfile(targetUid);
          }}
        />
      )}
      <FlipChallengeModal />
      </motion.div>
    </FlipChallengeProvider>
  );
}
