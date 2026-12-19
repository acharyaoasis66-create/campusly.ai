import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BarChart3,
  Check,
  Heart,
  MessageCircle,
  Plus,
  Repeat2,
  Send,
  Share2,
  Shuffle,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useAuth } from '../contexts/AuthContext';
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
import {
  buildFlipWave,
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
import {
  CampusDashGame,
  CampusFlapGame,
  NeonSnakeGame,
  StackTowerGame,
} from './flip/FlipArcadeGames';
import { ApexDriftGame, NitroRushGame } from './flip/FlipRacingGames';
import {
  BombDefuseCard,
  ChaosFortuneCard,
  ColorLieCard,
  FakeGlitchCard,
  HORROR_REEL_ASSETS,
  HorrorReelScareCard,
  MysteryDoorsCard,
  QuickTriviaCard,
  ReflexFlashCard,
  StopAtFiveCard,
  TapFrenzyCard,
  type ChaosCardCommonProps,
} from './flip/FlipChaosCards';
import { PostCommentsModal } from './PostCommentsModal';
import campusDashBackdropUrl from '../assets/images/campus_dash_backdrop_1797685939187.jpg';
import nitroBackdropUrl from '../assets/images/nitro_rush_backdrop_1797685940741.jpg';
import asphaltTexUrl from '../assets/images/street_asphalt_texture_1797685940804.jpg';

const SCARE_KIND_ASSET_INDEX: Record<string, number> = {
  scare_hallway: 0,
  scare_door: 1,
  scare_mirror: 2,
  scare_woods: 3,
  scare_attic: 4,
  scare_stairwell: 5,
  scare_window: 6,
  scare_elevator: 7,
};

interface FlipViewProps {
  onClose: () => void;
  onOpenProfile: (uid: string) => void;
  onShowToast?: (message: string) => void;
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

export function FlipView({ onClose, onOpenProfile, onShowToast }: FlipViewProps) {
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

  const [deck, setDeck] = useState<FlipCardItem[]>(() =>
    buildFlipWave([], Date.now(), 0, loadRecentFlipKeys()),
  );

  // Preload only a couple of upcoming game/horror assets lazily instead of all 11 at once
  const preloadedUrlsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const queueAsset = (src: string | undefined) => {
      if (!src || preloadedUrlsRef.current.has(src)) return;
      preloadedUrlsRef.current.add(src);
      const img = new Image();
      img.src = src;
    };
    const nearby = deck.slice(activeIndex, activeIndex + 3);
    nearby.forEach((card) => {
      if (card.kind !== 'chaos') return;
      if (card.chaosKind === 'dash') queueAsset(campusDashBackdropUrl);
      if (card.chaosKind === 'nitro_rush') {
        queueAsset(nitroBackdropUrl);
        queueAsset(asphaltTexUrl);
      }
      if (card.chaosKind === 'apex_drift') queueAsset(asphaltTexUrl);
      if (card.chaosKind.startsWith('scare_')) {
        const assetIdx = SCARE_KIND_ASSET_INDEX[card.chaosKind];
        if (assetIdx !== undefined) queueAsset(HORROR_REEL_ASSETS[assetIdx]);
      }
    });
  }, [activeIndex, deck]);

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
        setDeck(buildFlipWave(loaded, shuffleSeed, 0, loadRecentFlipKeys()));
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
      .filter((c): c is Extract<FlipCardItem, { kind: 'chaos' }> => c.kind === 'chaos')
      .map((c) => c.chaosKind);
    const appended = buildFlipWave(
      postsRef.current,
      shuffleSeed,
      nextWave,
      loadRecentFlipKeys(),
      tail,
    );
    setDeck((prev) => [...prev, ...appended]);
  }, [activeIndex, deck, loading, shuffleSeed]);

  // Track seen cards persistently across sessions so cards stay fresh
  useEffect(() => {
    const current = deck[activeIndex];
    if (!current) return;
    if (current.kind === 'chaos') {
      recordSeenFlipKey(current.chaosKind);
    } else if (current.kind === 'post') {
      recordSeenFlipKey(`post:${current.post.id}`);
    }
  }, [activeIndex, deck]);

  const spawnBurst = useCallback((emoji: FlipEmoji) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const burst: FloatingBurst = {
      id,
      emoji,
      offsetX: (Math.random() - 0.5) * 90,
      rotate: (Math.random() - 0.5) * 28,
    };
    setFloatingBursts((prev) => [...prev.slice(-14), burst]);
    window.setTimeout(() => {
      setFloatingBursts((prev) => prev.filter((b) => b.id !== id));
    }, 1150);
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
    (idx: number) => {
      const el = scrollerRef.current;
      if (!el) return;
      const clamped = Math.max(0, Math.min(deck.length - 1, idx));
      el.scrollTo({ top: clamped * el.clientHeight, behavior: 'smooth' });
    },
    [deck.length],
  );

  const handleReshuffle = () => {
    hapticTap('medium');
    const nextSeed = Date.now();
    waveIndexRef.current = 0;
    setShuffleSeed(nextSeed);
    setDeck(buildFlipWave(postsRef.current, nextSeed, 0, loadRecentFlipKeys()));
    seenIndicesRef.current = new Set([0]);
    setActiveIndex(0);
    setFlippedCount(1);
    scrollerRef.current?.scrollTo({ top: 0, behavior: 'auto' });
    onShowToast?.('Deck reshuffled — fresh chaos loaded!');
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
      if (dropOpen || commentPost || lockedByGame) return;
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowDown' || e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        scrollToIndex(activeIndex + 1);
      } else if (e.key === 'ArrowUp' || e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        scrollToIndex(activeIndex - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, dropOpen, commentPost, lockedByGame, onClose, scrollToIndex]);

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

  const handleSharePrank = async (message: string) => {
    const url = `${window.location.origin}/?route=flip`;
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Campusly Flip', text: message, url });
        return;
      }
      await navigator.clipboard.writeText(`${message}\n${url}`);
      onShowToast?.('Copied! Send it to a friend to prank them.');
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
      await handleSharePrank('Open Campusly Flip — you never know if the next swipe is a game or a jumpscare 😂');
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

  const renderChaosCard = (card: Extract<FlipCardItem, { kind: 'chaos' }>, idx: number) => {
    const common: ChaosCardCommonProps = {
      isActive: activeIndex === idx,
      salt: card.salt,
      onReward: (label, xp) => {
        recordLoopAction(uid, 'arena', { customLabel: label, bonusXp: xp });
      },
      onSharePrank: (msg) => void handleSharePrank(msg),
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

    switch (card.chaosKind) {
      case 'dash':
        return <CampusDashGame {...common} />;
      case 'nitro_rush':
        return <NitroRushGame {...common} />;
      case 'apex_drift':
        return <ApexDriftGame {...common} />;
      case 'stack':
        return <StackTowerGame {...common} />;
      case 'flap':
        return <CampusFlapGame {...common} />;
      case 'snake':
        return <NeonSnakeGame {...common} />;
      case 'scare_hallway':
        return <HorrorReelScareCard variant="hallway" {...common} />;
      case 'scare_door':
        return <HorrorReelScareCard variant="door" {...common} />;
      case 'scare_mirror':
        return <HorrorReelScareCard variant="mirror" {...common} />;
      case 'scare_woods':
        return <HorrorReelScareCard variant="woods" {...common} />;
      case 'scare_attic':
        return <HorrorReelScareCard variant="attic" {...common} />;
      case 'scare_stairwell':
        return <HorrorReelScareCard variant="stairwell" {...common} />;
      case 'scare_window':
        return <HorrorReelScareCard variant="window" {...common} />;
      case 'scare_elevator':
        return <HorrorReelScareCard variant="elevator" {...common} />;
      case 'trivia':
        return <QuickTriviaCard {...common} />;
      case 'stop5':
        return <StopAtFiveCard {...common} />;
      case 'reflex':
        return <ReflexFlashCard {...common} />;
      case 'color_lie':
        return <ColorLieCard {...common} />;
      case 'frenzy':
        return <TapFrenzyCard {...common} />;
      case 'bomb':
        return <BombDefuseCard {...common} />;
      case 'glitch':
        return <FakeGlitchCard {...common} />;
      case 'doors':
        return <MysteryDoorsCard {...common} />;
      case 'fortune':
      default:
        return <ChaosFortuneCard {...common} />;
    }
  };

  const handleFlipTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (
      typeof window === 'undefined' ||
      window.innerWidth >= 1024 ||
      lockedByGame ||
      dropOpen ||
      commentPost ||
      e.touches.length !== 1
    ) {
      swipeBackRef.current.tracking = false;
      return;
    }
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, [contenteditable="true"]')) {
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

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="Campusly Flip Roulette"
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
      onTouchCancel={handleFlipTouchEnd}
      className="fixed inset-0 z-50 bg-[#05060A] text-white flex flex-col select-none campus-gpu-layer"
    >
      {/* Top Minimal HUD */}
      <header className="absolute top-0 inset-x-0 z-30 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] px-3.5 sm:px-6 pb-3 flex items-center justify-between gap-2 bg-gradient-to-b from-black/75 via-black/30 to-transparent pointer-events-none">
        <div className="flex items-center gap-2.5 pointer-events-auto">
          <button
            type="button"
            onClick={onClose}
            aria-label="Exit Flip"
            className="min-h-[42px] min-w-[42px] rounded-full bg-black/45 backdrop-blur-md border border-white/15 flex items-center justify-center hover:bg-white/15 cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <p className="font-display text-base font-extrabold tracking-tight leading-none">
              Flip
            </p>
            <p className="text-[11px] text-white/75 mt-0.5 tabular-nums flex items-center gap-1.5">
              <Users className="w-3 h-3" />
              <span>{liveCount} live</span>
              <span aria-hidden="true">·</span>
              <span>{flippedCount} flipped</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 pointer-events-auto">
          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={muted ? 'Unmute Flip sound effects' : 'Mute Flip sound effects'}
            className="min-h-[40px] min-w-[40px] rounded-full bg-black/45 backdrop-blur-md border border-white/15 flex items-center justify-center hover:bg-white/15 cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={handleReshuffle}
            aria-label="Reshuffle deck"
            className="min-h-[40px] min-w-[40px] rounded-full bg-black/45 backdrop-blur-md border border-white/15 flex items-center justify-center hover:bg-white/15 cursor-pointer"
          >
            <Shuffle className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => handleOpenPostPrompt('')}
            className="min-h-[40px] px-3.5 rounded-full bg-white text-[#0F172A] text-xs font-extrabold inline-flex items-center gap-1 shadow-lg active:scale-95 transition-transform cursor-pointer"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>Drop</span>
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
        <div className="hidden lg:flex flex-col gap-2 fixed right-8 top-1/2 -translate-y-1/2 z-30">
          <button
            type="button"
            onClick={() => scrollToIndex(activeIndex - 1)}
            disabled={activeIndex <= 0}
            aria-label="Previous card"
            className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-25 backdrop-blur-md border border-white/15 flex items-center justify-center cursor-pointer"
          >
            <ArrowUp className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => scrollToIndex(activeIndex + 1)}
            disabled={activeIndex >= deck.length - 1}
            aria-label="Next card"
            className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-25 backdrop-blur-md border border-white/15 flex items-center justify-center cursor-pointer"
          >
            <ArrowDown className="w-5 h-5" />
          </button>
        </div>
      )}

      {/* 120Hz Vertical Snap-Scroll Roulette Deck (hard-locked while an arcade game is playing) */}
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
              <p className="text-xs font-semibold text-white/70">Loading chaos deck...</p>
            </div>
          </div>
        ) : (
          deck.map((card, idx) => {
            const theme = EDITORIAL_THEMES[card.themeIndex % EDITORIAL_THEMES.length];
            const showHeartBurst = doubleTapHeart?.cardId === card.id;
            const isChaos = card.kind === 'chaos';
            const isArcade =
              isChaos &&
              (card.chaosKind === 'dash' ||
                card.chaosKind === 'nitro_rush' ||
                card.chaosKind === 'apex_drift' ||
                card.chaosKind === 'stack' ||
                card.chaosKind === 'flap' ||
                card.chaosKind === 'snake');
            const isScare = isChaos && card.chaosKind.startsWith('scare_');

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

                <div className="relative z-10 w-full h-full lg:max-w-[460px] lg:h-[calc(100dvh-2.5rem)] lg:rounded-[32px] lg:overflow-hidden lg:border lg:border-white/15 lg:shadow-2xl flex flex-col justify-between">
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
                    className={`relative z-10 flex-1 flex flex-col ${
                      isScare
                        ? 'p-0'
                        : isArcade
                          ? 'justify-center px-3 pt-16 pb-20'
                          : isChaos
                            ? 'justify-center px-6 pt-16 pb-24'
                            : 'justify-end p-5 sm:p-7 pb-24 pr-16 sm:pr-20'
                    }`}
                  >
                    {card.kind === 'chaos' && renderChaosCard(card, idx)}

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
                          {card.post.content}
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
                                  className="relative w-full min-h-[46px] px-4 rounded-2xl bg-white/14 backdrop-blur-md border border-white/20 text-left text-sm font-semibold text-white overflow-hidden cursor-pointer disabled:cursor-default"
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
                          Drop a line into the chaos deck
                        </h2>
                        <p className="text-sm text-white/80 max-w-sm leading-relaxed">
                          Add a confession, wild question, or 2-option poll. Everyone flipping right now sees it live.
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

                  {/* Right-Side Action Rail (posts only — keeps mini-games uncluttered!) */}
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
                          className={`w-11 h-11 rounded-full backdrop-blur-md flex items-center justify-center border ${
                            likedPostIds.has(card.post.id)
                              ? 'bg-[#FF5C35] border-[#FF5C35] text-white'
                              : 'bg-black/40 border-white/15 text-white'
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
                        <span className="w-11 h-11 rounded-full bg-black/40 backdrop-blur-md border border-white/15 flex items-center justify-center">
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
                        <span className="w-11 h-11 rounded-full bg-black/40 backdrop-blur-md border border-white/15 flex items-center justify-center">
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
                        <span className="w-11 h-11 rounded-full bg-black/40 backdrop-blur-md border border-white/15 flex items-center justify-center">
                          <Share2 className="w-5 h-5" />
                        </span>
                        <span className="text-[11px] font-bold">Share</span>
                      </button>
                    </div>
                  )}

                  {/* Bottom Live Emoji Flood Bar (hidden while playing an arcade game so thumbs never slip) */}
                  {card.kind !== 'drop_cta' && !lockedByGame && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute bottom-[calc(env(safe-area-inset-bottom,0px)+1rem)] inset-x-4 z-20 flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-1 bg-black/45 backdrop-blur-md border border-white/12 rounded-full px-1.5 py-1">
                        {FLIP_EMOJIS.map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => handleEmojiBurst(card, emoji)}
                            aria-label={`React ${emoji}`}
                            className="w-9 h-9 rounded-full hover:bg-white/15 flex items-center justify-center text-lg active:scale-125 transition-transform cursor-pointer"
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>

                      {idx < deck.length - 1 && (
                        <button
                          type="button"
                          onClick={() => scrollToIndex(idx + 1)}
                          className="min-h-[42px] px-3.5 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md border border-white/15 text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                        >
                          <span>Swipe</span>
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

      {/* 5-Second Drop / Stitch Composer Modal */}
      <AnimatePresence>
        {dropOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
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
    </motion.div>
  );
}
