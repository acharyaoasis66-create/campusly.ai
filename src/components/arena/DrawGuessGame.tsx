import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bot,
  Check,
  Copy,
  Eraser,
  Paintbrush,
  RotateCcw,
  Send,
  Sparkles,
  UserPlus,
  Users,
  Zap,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { playArenaPop, playVictoryFanfare } from '../../lib/arenaAudio';
import { hapticTap } from '../../lib/haptics';
import { supabase } from '../../lib/supabase';
import {
  type ArenaStats,
  type SubmitArenaRunResponse,
  subscribeArenaQuickMatch,
  submitArenaRunToServer,
} from '../../services/arenaService';
import { ArenaInviteModal } from './ArenaInviteModal';
import { WaitingMiniArcade } from './WaitingMiniArcade';

interface DrawGuessGameProps {
  stats: ArenaStats;
  onStatsUpdated: (next: ArenaStats) => void;
  onRunSubmitted?: (res: SubmitArenaRunResponse) => void;
  autoJoinCode?: { room: string; nonce: number } | null;
  onAutoJoinConsumed?: () => void;
}

type DrawMode = 'lobby' | 'waiting' | 'playing' | 'match_over';

const DRAW_PROMPTS = [
  'COFFEE', 'LAPTOP', 'BACKPACK', 'SUNGLASSES', 'PIZZA', 'GUITAR',
  'ROCKET', 'HEADPHONES', 'BICYCLE', 'CAMPFIRE', 'VOLCANO', 'CAMERA',
  'UMBRELLA', 'TROPHY', 'ASTRONAUT', 'SKATEBOARD',
] as const;

const INK_COLORS = ['#0F172A', '#FF5C35', '#1A63F5', '#10B981', '#F59E0B', '#8B5CF6'];

interface PolyStroke {
  color: string;
  pts: Array<[number, number]>;
}

// Expressive normalized [0..1] vector stroke recipes drawn step-by-step by Sketch Bot AI
const AI_SKETCH_RECIPES: Record<string, PolyStroke[]> = {
  COFFEE: [
    // Mug body
    { color: '#0F172A', pts: [[0.34, 0.42], [0.36, 0.78], [0.62, 0.78], [0.64, 0.42], [0.34, 0.42]] },
    // Mug handle
    { color: '#0F172A', pts: [[0.64, 0.49], [0.74, 0.49], [0.76, 0.59], [0.72, 0.68], [0.63, 0.68]] },
    // Dark brew rim
    { color: '#8B5CF6', pts: [[0.37, 0.45], [0.49, 0.47], [0.61, 0.45]] },
    // Saucer
    { color: '#1A63F5', pts: [[0.26, 0.81], [0.49, 0.85], [0.72, 0.81]] },
    // Steam wisps
    { color: '#FF5C35', pts: [[0.42, 0.36], [0.39, 0.28], [0.44, 0.2], [0.41, 0.14]] },
    { color: '#FF5C35', pts: [[0.54, 0.35], [0.51, 0.26], [0.56, 0.18], [0.53, 0.12]] },
  ],
  LAPTOP: [
    // Screen frame
    { color: '#0F172A', pts: [[0.26, 0.2], [0.74, 0.2], [0.74, 0.58], [0.26, 0.58], [0.26, 0.2]] },
    // Screen glow bar
    { color: '#1A63F5', pts: [[0.31, 0.26], [0.69, 0.26], [0.69, 0.52], [0.31, 0.52], [0.31, 0.26]] },
    // Keyboard base
    { color: '#0F172A', pts: [[0.26, 0.58], [0.16, 0.8], [0.84, 0.8], [0.74, 0.58]] },
    // Key rows & trackpad
    { color: '#8B5CF6', pts: [[0.25, 0.65], [0.75, 0.65]] },
    { color: '#8B5CF6', pts: [[0.23, 0.7], [0.77, 0.7]] },
    { color: '#1A63F5', pts: [[0.42, 0.73], [0.58, 0.73], [0.59, 0.78], [0.41, 0.78], [0.42, 0.73]] },
  ],
  BACKPACK: [
    // Top carry loop
    { color: '#0F172A', pts: [[0.44, 0.2], [0.44, 0.13], [0.56, 0.13], [0.56, 0.2]] },
    // Main bag
    { color: '#1A63F5', pts: [[0.32, 0.26], [0.4, 0.2], [0.6, 0.2], [0.68, 0.26], [0.7, 0.78], [0.3, 0.78], [0.32, 0.26]] },
    // Flap zip curve
    { color: '#0F172A', pts: [[0.32, 0.42], [0.5, 0.47], [0.68, 0.42]] },
    // Front pocket
    { color: '#FF5C35', pts: [[0.36, 0.53], [0.64, 0.53], [0.64, 0.74], [0.36, 0.74], [0.36, 0.53]] },
    // Shoulder straps hints
    { color: '#0F172A', pts: [[0.31, 0.34], [0.24, 0.48], [0.25, 0.7], [0.3, 0.72]] },
    { color: '#0F172A', pts: [[0.69, 0.34], [0.76, 0.48], [0.75, 0.7], [0.7, 0.72]] },
  ],
  SUNGLASSES: [
    // Left lens
    { color: '#0F172A', pts: [[0.18, 0.42], [0.44, 0.42], [0.42, 0.64], [0.22, 0.64], [0.18, 0.42]] },
    // Bridge
    { color: '#0F172A', pts: [[0.44, 0.46], [0.5, 0.43], [0.56, 0.46]] },
    // Right lens
    { color: '#0F172A', pts: [[0.56, 0.42], [0.82, 0.42], [0.78, 0.64], [0.58, 0.64], [0.56, 0.42]] },
    // Glare reflections
    { color: '#1A63F5', pts: [[0.24, 0.47], [0.3, 0.58]] },
    { color: '#1A63F5', pts: [[0.62, 0.47], [0.68, 0.58]] },
    // Arms
    { color: '#FF5C35', pts: [[0.18, 0.43], [0.1, 0.34], [0.24, 0.3]] },
    { color: '#FF5C35', pts: [[0.82, 0.43], [0.9, 0.34], [0.76, 0.3]] },
  ],
  PIZZA: [
    // Crust arc
    { color: '#F59E0B', pts: [[0.28, 0.24], [0.5, 0.17], [0.72, 0.24], [0.7, 0.3], [0.5, 0.24], [0.3, 0.3], [0.28, 0.24]] },
    // Cheese slice triangle
    { color: '#F59E0B', pts: [[0.3, 0.3], [0.5, 0.86], [0.7, 0.3]] },
    // Pepperoni 1
    { color: '#FF5C35', pts: [[0.42, 0.39], [0.47, 0.38], [0.48, 0.44], [0.42, 0.45], [0.42, 0.39]] },
    // Pepperoni 2
    { color: '#FF5C35', pts: [[0.54, 0.43], [0.6, 0.42], [0.6, 0.48], [0.54, 0.49], [0.54, 0.43]] },
    // Pepperoni 3
    { color: '#FF5C35', pts: [[0.47, 0.57], [0.53, 0.56], [0.53, 0.63], [0.47, 0.63], [0.47, 0.57]] },
  ],
  GUITAR: [
    // Upper + lower acoustic body
    { color: '#F59E0B', pts: [[0.5, 0.42], [0.38, 0.46], [0.4, 0.58], [0.33, 0.68], [0.38, 0.84], [0.62, 0.84], [0.67, 0.68], [0.6, 0.58], [0.62, 0.46], [0.5, 0.42]] },
    // Sound hole
    { color: '#0F172A', pts: [[0.45, 0.57], [0.55, 0.57], [0.56, 0.65], [0.44, 0.65], [0.45, 0.57]] },
    // Neck + headstock
    { color: '#0F172A', pts: [[0.47, 0.43], [0.47, 0.14], [0.53, 0.14], [0.53, 0.43]] },
    { color: '#FF5C35', pts: [[0.45, 0.14], [0.44, 0.08], [0.56, 0.08], [0.55, 0.14]] },
    // Bridge
    { color: '#0F172A', pts: [[0.43, 0.74], [0.57, 0.74]] },
  ],
  ROCKET: [
    // Nose cone & fuselage
    { color: '#0F172A', pts: [[0.5, 0.1], [0.61, 0.28], [0.61, 0.68], [0.39, 0.68], [0.39, 0.28], [0.5, 0.1]] },
    // Nose stripe
    { color: '#FF5C35', pts: [[0.41, 0.28], [0.59, 0.28]] },
    // Porthole window
    { color: '#1A63F5', pts: [[0.45, 0.4], [0.55, 0.4], [0.55, 0.5], [0.45, 0.5], [0.45, 0.4]] },
    // Left & right fins
    { color: '#FF5C35', pts: [[0.39, 0.52], [0.27, 0.72], [0.39, 0.68]] },
    { color: '#FF5C35', pts: [[0.61, 0.52], [0.73, 0.72], [0.61, 0.68]] },
    // Exhaust flame
    { color: '#F59E0B', pts: [[0.42, 0.7], [0.46, 0.85], [0.5, 0.77], [0.54, 0.89], [0.58, 0.7]] },
  ],
  HEADPHONES: [
    // Arch headband
    { color: '#0F172A', pts: [[0.24, 0.54], [0.26, 0.3], [0.38, 0.18], [0.5, 0.15], [0.62, 0.18], [0.74, 0.3], [0.76, 0.54]] },
    // Top cushion
    { color: '#1A63F5', pts: [[0.36, 0.21], [0.5, 0.18], [0.64, 0.21]] },
    // Left earcup
    { color: '#FF5C35', pts: [[0.2, 0.5], [0.32, 0.5], [0.32, 0.76], [0.2, 0.76], [0.2, 0.5]] },
    // Right earcup
    { color: '#FF5C35', pts: [[0.68, 0.5], [0.8, 0.5], [0.8, 0.76], [0.68, 0.76], [0.68, 0.5]] },
    // Sound wave accent
    { color: '#8B5CF6', pts: [[0.42, 0.63], [0.46, 0.58], [0.5, 0.68], [0.54, 0.57], [0.58, 0.63]] },
  ],
  BICYCLE: [
    // Rear wheel
    { color: '#0F172A', pts: [[0.2, 0.65], [0.28, 0.52], [0.38, 0.65], [0.28, 0.78], [0.2, 0.65]] },
    // Front wheel
    { color: '#0F172A', pts: [[0.62, 0.65], [0.72, 0.52], [0.8, 0.65], [0.72, 0.78], [0.62, 0.65]] },
    // Frame triangles
    { color: '#1A63F5', pts: [[0.29, 0.65], [0.48, 0.65], [0.62, 0.44], [0.4, 0.44], [0.29, 0.65]] },
    { color: '#1A63F5', pts: [[0.4, 0.44], [0.48, 0.65]] },
    // Seat & handlebar
    { color: '#FF5C35', pts: [[0.38, 0.44], [0.37, 0.36], [0.32, 0.36], [0.42, 0.36]] },
    { color: '#0F172A', pts: [[0.72, 0.65], [0.6, 0.33], [0.67, 0.31]] },
  ],
  CAMPFIRE: [
    // Crossed logs
    { color: '#0F172A', pts: [[0.25, 0.78], [0.75, 0.66], [0.76, 0.73], [0.26, 0.85], [0.25, 0.78]] },
    { color: '#0F172A', pts: [[0.26, 0.66], [0.75, 0.79], [0.74, 0.85], [0.24, 0.72], [0.26, 0.66]] },
    // Outer orange flame
    { color: '#FF5C35', pts: [[0.36, 0.68], [0.33, 0.48], [0.43, 0.38], [0.5, 0.18], [0.59, 0.38], [0.67, 0.49], [0.63, 0.68]] },
    // Inner yellow flame
    { color: '#F59E0B', pts: [[0.43, 0.67], [0.45, 0.48], [0.5, 0.35], [0.55, 0.48], [0.57, 0.67]] },
  ],
  VOLCANO: [
    // Mountain cone
    { color: '#0F172A', pts: [[0.14, 0.82], [0.4, 0.38], [0.6, 0.38], [0.86, 0.82], [0.14, 0.82]] },
    // Lava crater & drips
    { color: '#FF5C35', pts: [[0.4, 0.38], [0.45, 0.43], [0.5, 0.39], [0.55, 0.44], [0.6, 0.38]] },
    { color: '#FF5C35', pts: [[0.46, 0.42], [0.43, 0.56], [0.47, 0.68]] },
    { color: '#FF5C35', pts: [[0.54, 0.43], [0.58, 0.58]] },
    // Eruption plume
    { color: '#F59E0B', pts: [[0.48, 0.36], [0.42, 0.22], [0.35, 0.16]] },
    { color: '#F59E0B', pts: [[0.52, 0.36], [0.58, 0.22], [0.65, 0.16]] },
  ],
  CAMERA: [
    // Camera body
    { color: '#0F172A', pts: [[0.2, 0.34], [0.8, 0.34], [0.8, 0.78], [0.2, 0.78], [0.2, 0.34]] },
    // Top bump + shutter button
    { color: '#0F172A', pts: [[0.38, 0.34], [0.42, 0.22], [0.58, 0.22], [0.62, 0.34]] },
    { color: '#FF5C35', pts: [[0.67, 0.34], [0.67, 0.28], [0.74, 0.28], [0.74, 0.34]] },
    // Outer lens ring
    { color: '#1A63F5', pts: [[0.41, 0.46], [0.59, 0.46], [0.62, 0.57], [0.58, 0.68], [0.42, 0.68], [0.38, 0.57], [0.41, 0.46]] },
    // Flash
    { color: '#F59E0B', pts: [[0.26, 0.41], [0.33, 0.41], [0.33, 0.46], [0.26, 0.46], [0.26, 0.41]] },
  ],
  UMBRELLA: [
    // Canopy arc
    { color: '#1A63F5', pts: [[0.18, 0.48], [0.28, 0.26], [0.5, 0.18], [0.72, 0.26], [0.82, 0.48]] },
    // Scalloped bottom
    { color: '#1A63F5', pts: [[0.18, 0.48], [0.34, 0.44], [0.5, 0.48], [0.66, 0.44], [0.82, 0.48]] },
    // Ribs
    { color: '#8B5CF6', pts: [[0.5, 0.18], [0.35, 0.44]] },
    { color: '#8B5CF6', pts: [[0.5, 0.18], [0.65, 0.44]] },
    // Handle shaft + hook
    { color: '#0F172A', pts: [[0.5, 0.14], [0.5, 0.78], [0.55, 0.84], [0.62, 0.8], [0.62, 0.74]] },
  ],
  TROPHY: [
    // Cup bowl
    { color: '#F59E0B', pts: [[0.34, 0.2], [0.66, 0.2], [0.61, 0.52], [0.5, 0.58], [0.39, 0.52], [0.34, 0.2]] },
    // Handles
    { color: '#F59E0B', pts: [[0.35, 0.26], [0.24, 0.28], [0.25, 0.42], [0.37, 0.45]] },
    { color: '#F59E0B', pts: [[0.65, 0.26], [0.76, 0.28], [0.75, 0.42], [0.63, 0.45]] },
    // Stem & pedestal
    { color: '#0F172A', pts: [[0.5, 0.58], [0.5, 0.72]] },
    { color: '#0F172A', pts: [[0.34, 0.72], [0.66, 0.72], [0.68, 0.84], [0.32, 0.84], [0.34, 0.72]] },
    // Star
    { color: '#FF5C35', pts: [[0.5, 0.28], [0.53, 0.39], [0.44, 0.33], [0.56, 0.33], [0.47, 0.39], [0.5, 0.28]] },
  ],
  ASTRONAUT: [
    // Helmet & visor
    { color: '#0F172A', pts: [[0.38, 0.16], [0.62, 0.16], [0.65, 0.34], [0.35, 0.34], [0.38, 0.16]] },
    { color: '#1A63F5', pts: [[0.42, 0.21], [0.58, 0.21], [0.58, 0.3], [0.42, 0.3], [0.42, 0.21]] },
    // Suit torso
    { color: '#0F172A', pts: [[0.36, 0.35], [0.64, 0.35], [0.62, 0.62], [0.38, 0.62], [0.36, 0.35]] },
    // Backpack tank + waving arms
    { color: '#FF5C35', pts: [[0.36, 0.4], [0.24, 0.29], [0.21, 0.34]] },
    { color: '#0F172A', pts: [[0.64, 0.4], [0.76, 0.52]] },
    // Boots
    { color: '#0F172A', pts: [[0.41, 0.62], [0.39, 0.82], [0.46, 0.82], [0.48, 0.64]] },
    { color: '#0F172A', pts: [[0.52, 0.64], [0.54, 0.82], [0.61, 0.82], [0.59, 0.62]] },
  ],
  SKATEBOARD: [
    // Deck
    { color: '#1A63F5', pts: [[0.14, 0.5], [0.22, 0.56], [0.78, 0.56], [0.86, 0.5]] },
    { color: '#FF5C35', pts: [[0.2, 0.59], [0.8, 0.59]] },
    // Trucks
    { color: '#0F172A', pts: [[0.3, 0.59], [0.3, 0.67]] },
    { color: '#0F172A', pts: [[0.7, 0.59], [0.7, 0.67]] },
    // Left wheel
    { color: '#F59E0B', pts: [[0.26, 0.67], [0.34, 0.67], [0.34, 0.76], [0.26, 0.76], [0.26, 0.67]] },
    // Right wheel
    { color: '#F59E0B', pts: [[0.66, 0.67], [0.74, 0.67], [0.74, 0.76], [0.66, 0.76], [0.66, 0.67]] },
  ],
};

function buildSegmentsFromRecipe(word: string): Array<{ x0: number; y0: number; x1: number; y1: number; color: string }> {
  const strokes = AI_SKETCH_RECIPES[word] || AI_SKETCH_RECIPES.COFFEE;
  const segs: Array<{ x0: number; y0: number; x1: number; y1: number; color: string }> = [];
  for (const stroke of strokes) {
    for (let i = 0; i < stroke.pts.length - 1; i += 1) {
      const [x0, y0] = stroke.pts[i];
      const [x1, y1] = stroke.pts[i + 1];
      const dist = Math.hypot(x1 - x0, y1 - y0);
      const subSteps = Math.max(1, Math.min(6, Math.ceil(dist / 0.065)));
      for (let s = 0; s < subSteps; s += 1) {
        const t0 = s / subSteps;
        const t1 = (s + 1) / subSteps;
        segs.push({
          x0: x0 + (x1 - x0) * t0,
          y0: y0 + (y1 - y0) * t0,
          x1: x0 + (x1 - x0) * t1,
          y1: y0 + (y1 - y0) * t1,
          color: stroke.color,
        });
      }
    }
  }
  return segs;
}

function makeMaskHint(word: string, revealCount: number): string {
  return word
    .split('')
    .map((ch, idx) => (idx < revealCount || idx === word.length - 1 ? ch : '_'))
    .join(' ');
}

function makeRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 4; i += 1) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

export function DrawGuessGame({
  stats,
  onStatsUpdated,
  onRunSubmitted,
  autoJoinCode,
  onAutoJoinConsumed,
}: DrawGuessGameProps) {
  const { profile } = useAuth();
  const uid = profile?.uid || `guest_${Math.random().toString(36).slice(2, 7)}`;
  const myName = profile?.displayName || 'You';

  const [mode, setMode] = useState<DrawMode>('lobby');
  const [vsAi, setVsAi] = useState(false);
  const [isHost, setIsHost] = useState(true);
  const [roomCode, setRoomCode] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [opponentName, setOpponentName] = useState('Classmate');
  const [quickMatching, setQuickMatching] = useState(false);
  const [queueCount, setQueueCount] = useState(1);

  const [isDrawer, setIsDrawer] = useState(true);
  const [secretWord, setSecretWord] = useState('PIZZA');
  const [round, setRound] = useState(1);
  const [timeLeft, setTimeLeft] = useState(45);
  const [myScore, setMyScore] = useState(0);
  const [oppScore, setOppScore] = useState(0);
  const [brushColor, setBrushColor] = useState(INK_COLORS[0]);
  const [guessInput, setGuessInput] = useState('');
  const [feedLogs, setFeedLogs] = useState<Array<{ id: string; sender: string; text: string; hit?: boolean }>>([]);
  const [lastXp, setLastXp] = useState<number | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const guessInputRef = useRef<HTMLInputElement | null>(null);
  const drawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);
  const strokeStatsRef = useRef({
    strokeCount: 0,
    segmentsCount: 0,
    minX: 1,
    maxX: 0,
    minY: 1,
    maxY: 0,
    colors: new Set<string>(),
  });

  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const quickUnsubRef = useRef<(() => void) | null>(null);
  const timerRef = useRef<number | null>(null);
  const aiDrawTimerRef = useRef<number | null>(null);
  const aiGuessTimerRef = useRef<number | null>(null);
  const roundAdvanceTimeoutRef = useRef<number | null>(null);
  const copiedTimerRef = useRef<number | null>(null);
  const submittedRef = useRef(false);
  const consumedNonceRef = useRef<number | null>(null);

  // Refs synced with latest state to avoid stale closures inside interval callbacks
  const myScoreRef = useRef(myScore);
  myScoreRef.current = myScore;
  const oppScoreRef = useRef(oppScore);
  oppScoreRef.current = oppScore;
  const roundRef = useRef(round);
  roundRef.current = round;
  const isDrawerRef = useRef(isDrawer);
  isDrawerRef.current = isDrawer;
  const isHostRef = useRef(isHost);
  isHostRef.current = isHost;
  const secretWordRef = useRef(secretWord);
  secretWordRef.current = secretWord;
  const timeLeftRef = useRef(timeLeft);
  timeLeftRef.current = timeLeft;
  const roundResolvedRef = useRef(false);
  const usedAiWordsRef = useRef<string[]>([]);

  const resetStrokeStats = useCallback(() => {
    strokeStatsRef.current = {
      strokeCount: 0,
      segmentsCount: 0,
      minX: 1,
      maxX: 0,
      minY: 1,
      maxY: 0,
      colors: new Set<string>(),
    };
  }, []);

  const clearAiTimers = useCallback(() => {
    if (aiDrawTimerRef.current !== null) {
      window.clearInterval(aiDrawTimerRef.current);
      aiDrawTimerRef.current = null;
    }
    if (aiGuessTimerRef.current !== null) {
      window.clearInterval(aiGuessTimerRef.current);
      aiGuessTimerRef.current = null;
    }
    if (roundAdvanceTimeoutRef.current !== null) {
      window.clearTimeout(roundAdvanceTimeoutRef.current);
      roundAdvanceTimeoutRef.current = null;
    }
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = null;
    }
  }, []);

  const clearCanvasLocal = useCallback(() => {
    resetStrokeStats();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }, [resetStrokeStats]);

  const drawSegmentLocal = useCallback(
    (x0: number, y0: number, x1: number, y1: number, color: string) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.strokeStyle = color;
      ctx.lineWidth = 4.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(x0 * canvas.width, y0 * canvas.height);
      ctx.lineTo(x1 * canvas.width, y1 * canvas.height);
      ctx.stroke();
    },
    [],
  );

  const leaveAll = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    clearAiTimers();
    if (quickUnsubRef.current) {
      quickUnsubRef.current();
      quickUnsubRef.current = null;
    }
    if (channelRef.current) {
      void supabase.removeChannel(channelRef.current);
      channelRef.current = null;
    }
  }, [clearAiTimers]);

  useEffect(() => () => leaveAll(), [leaveAll]);

  useEffect(() => {
    if (mode === 'playing') {
      clearCanvasLocal();
    }
  }, [clearCanvasLocal, mode, round]);

  const finishMatch = useCallback(
    (finalMy: number, finalOpp: number) => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      clearAiTimers();
      setMode('match_over');
      const won = finalMy >= finalOpp;
      if (won) playVictoryFanfare();
      if (!submittedRef.current) {
        submittedRef.current = true;
        void submitArenaRunToServer({
          uid,
          gameMode: 'draw_guess',
          score: finalMy,
          won,
          localXpFallback: won ? 45 : 22,
          localPatch: (prev) => ({
            drawGuessWins: (prev.drawGuessWins || 0) + (won ? 1 : 0),
          }),
        }).then((res) => {
          setLastXp(res.xpEarned);
          onStatsUpdated(res.stats);
          onRunSubmitted?.(res);
        });
      }
    },
    [clearAiTimers, onRunSubmitted, onStatsUpdated, uid],
  );

  const pickNextPrompt = useCallback((exclude: string[]): string => {
    const pool = DRAW_PROMPTS.filter((p) => !exclude.includes(p));
    const source = pool.length > 0 ? pool : DRAW_PROMPTS;
    return source[Math.floor(Math.random() * source.length)];
  }, []);

  const advanceRound = useCallback(
    (nextMy: number, nextOpp: number, fromRound?: number) => {
      clearAiTimers();
      const currentRound = roundRef.current;
      if (fromRound !== undefined && fromRound !== currentRound) {
        return;
      }
      if (currentRound >= 4) {
        finishMatch(nextMy, nextOpp);
        if (!vsAi && channelRef.current) {
          void channelRef.current.send({
            type: 'broadcast',
            event: 'match_finish',
            payload: {
              uid,
              finalSenderMy: nextMy,
              finalSenderOpp: nextOpp,
            },
          });
        }
        return;
      }

      const prevWord = secretWordRef.current;
      const nextWord = pickNextPrompt(usedAiWordsRef.current);
      usedAiWordsRef.current.push(nextWord);
      const nextRoundNum = currentRound + 1;

      // Determine drawer for the upcoming round:
      // In vsAi: player draws on even rounds (2, 4) and bot draws on odd rounds (1, 3)
      // In multiplayer: Host draws on odd rounds (1, 3), Guest draws on even rounds (2, 4)
      const nextIsDrawer = vsAi
        ? (nextRoundNum % 2 === 0)
        : (isHostRef.current ? (nextRoundNum % 2 === 1) : (nextRoundNum % 2 === 0));

      roundResolvedRef.current = false;
      roundRef.current = nextRoundNum;
      isDrawerRef.current = nextIsDrawer;
      secretWordRef.current = nextWord;
      timeLeftRef.current = 45;

      setRound(nextRoundNum);
      setIsDrawer(nextIsDrawer);
      setSecretWord(nextWord);
      setTimeLeft(45);
      setGuessInput('');
      clearCanvasLocal();

      if (vsAi) {
        setFeedLogs((prev) => [
          ...prev.slice(-14),
          {
            id: `rev_${Date.now()}`,
            sender: 'Arena',
            text: `Round ${currentRound} complete! Word was "${prevWord}".`,
          },
          {
            id: `sys_${Date.now()}`,
            sender: 'Arena',
            text: nextIsDrawer
              ? `Round ${nextRoundNum}: Your turn to DRAW "${nextWord}"!`
              : `Round ${nextRoundNum}: Sketch Bot is drawing (${nextWord.length} letters)...`,
          },
        ]);
      } else {
        setFeedLogs((prev) => [
          ...prev.slice(-14),
          {
            id: `rev_${Date.now()}`,
            sender: 'Arena',
            text: `Round ${currentRound} complete! Word was "${prevWord}".`,
          },
          {
            id: `sys_${Date.now()}`,
            sender: 'Arena',
            text: nextIsDrawer
              ? `Round ${nextRoundNum}: Your turn to DRAW "${nextWord}"!`
              : `Round ${nextRoundNum}: Your turn to GUESS ${opponentName}'s sketch!`,
          },
        ]);

        if (channelRef.current) {
          void channelRef.current.send({
            type: 'broadcast',
            event: 'round_advance',
            payload: {
              uid,
              fromRound: currentRound,
              nextRound: nextRoundNum,
              nextWord,
              prevWord,
              scores: {
                senderMy: nextMy,
                senderOpp: nextOpp,
              },
            },
          });
        }
      }
    },
    [clearAiTimers, clearCanvasLocal, finishMatch, opponentName, pickNextPrompt, uid, vsAi],
  );

  // Round countdown timer (pure tick)
  useEffect(() => {
    if (mode !== 'playing') return undefined;
    timerRef.current = window.setInterval(() => {
      setTimeLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [mode]);

  // Handle round expiry outside state updater with tracked timeouts
  useEffect(() => {
    if (mode !== 'playing' || timeLeft > 0) return;
    const currentR = roundRef.current;
    if (!roundResolvedRef.current) {
      if (isDrawerRef.current || vsAi) {
        roundResolvedRef.current = true;
        if (vsAi && !isDrawerRef.current) {
          setFeedLogs((logs) => [
            ...logs.slice(-14),
            { id: `reveal_${Date.now()}`, sender: 'Sketch Bot AI', text: `Time's up! My drawing was "${secretWordRef.current}".` },
          ]);
        } else if (vsAi && isDrawerRef.current) {
          setFeedLogs((logs) => [
            ...logs.slice(-14),
            { id: `reveal_${Date.now()}`, sender: 'Sketch Bot AI', text: `Ran out of time on "${secretWordRef.current}"!` },
          ]);
        }
        if (roundAdvanceTimeoutRef.current !== null) {
          window.clearTimeout(roundAdvanceTimeoutRef.current);
        }
        roundAdvanceTimeoutRef.current = window.setTimeout(() => {
          advanceRound(myScoreRef.current, oppScoreRef.current, currentR);
        }, 600);
      } else {
        // Safety fallback: if guesser doesn't receive round_advance broadcast within 2.5s, advance
        if (roundAdvanceTimeoutRef.current !== null) {
          window.clearTimeout(roundAdvanceTimeoutRef.current);
        }
        roundAdvanceTimeoutRef.current = window.setTimeout(() => {
          if (!roundResolvedRef.current && roundRef.current === currentR) {
            roundResolvedRef.current = true;
            advanceRound(myScoreRef.current, oppScoreRef.current, currentR);
          }
        }, 2500);
      }
    }
    setTimeLeft(45);
  }, [advanceRound, mode, timeLeft, vsAi]);

  // Sketch Bot AI drawing (when vsAi && !isDrawer)
  useEffect(() => {
    if (mode !== 'playing' || !vsAi || isDrawer) return undefined;
    const segments = buildSegmentsFromRecipe(secretWord);
    let idx = 0;

    aiDrawTimerRef.current = window.setInterval(() => {
      if (roundResolvedRef.current) return;
      if (idx < segments.length) {
        const seg = segments[idx];
        drawSegmentLocal(seg.x0, seg.y0, seg.x1, seg.y1, seg.color);
        idx += 1;
      } else if (aiDrawTimerRef.current !== null) {
        window.clearInterval(aiDrawTimerRef.current);
        aiDrawTimerRef.current = null;
      }
    }, 115);

    // Progressive hints timed to elapsed round seconds
    let hint1Sent = false;
    let hint2Sent = false;
    aiGuessTimerRef.current = window.setInterval(() => {
      if (roundResolvedRef.current) return;
      const t = timeLeftRef.current;
      if (!hint1Sent && t <= 31) {
        hint1Sent = true;
        setFeedLogs((prev) => [
          ...prev.slice(-16),
          {
            id: `h1_${Date.now()}`,
            sender: 'Hint',
            text: `${makeMaskHint(secretWord, 1)} (${secretWord.length} letters)`,
          },
        ]);
      } else if (!hint2Sent && t <= 16) {
        hint2Sent = true;
        const reveal = Math.max(2, Math.floor(secretWord.length / 2));
        setFeedLogs((prev) => [
          ...prev.slice(-16),
          {
            id: `h2_${Date.now()}`,
            sender: 'Hint',
            text: makeMaskHint(secretWord, reveal),
          },
        ]);
      }
    }, 1000);

    return () => clearAiTimers();
  }, [clearAiTimers, drawSegmentLocal, isDrawer, mode, round, secretWord, vsAi]);

  // Sketch Bot AI guessing what player draws (when vsAi && isDrawer)
  useEffect(() => {
    if (mode !== 'playing' || !vsAi || !isDrawer) return undefined;
    const guessedWords = new Set<string>();

    aiGuessTimerRef.current = window.setInterval(() => {
      if (roundResolvedRef.current) return;
      const s = strokeStatsRef.current;
      if (s.strokeCount < 1 || s.segmentsCount < 6) return;

      const elapsed = 45 - timeLeftRef.current;
      const readyToSolve =
        (s.strokeCount >= 5 && s.segmentsCount >= 22 && elapsed >= 12) ||
        (s.strokeCount >= 8 && s.segmentsCount >= 36 && elapsed >= 8) ||
        (s.strokeCount >= 3 && s.segmentsCount >= 14 && elapsed >= 28);

      if (readyToSolve) {
        roundResolvedRef.current = true;
        playVictoryFanfare();
        const nextMy = myScoreRef.current + 85;
        const nextOpp = oppScoreRef.current + 65;
        myScoreRef.current = nextMy;
        oppScoreRef.current = nextOpp;
        setMyScore(nextMy);
        setOppScore(nextOpp);
        setFeedLogs((prev) => [
          ...prev.slice(-16),
          {
            id: `ai_hit_${Date.now()}`,
            sender: 'Sketch Bot AI',
            text: `Aha! It's "${secretWord}"!`,
            hit: true,
          },
        ]);
        roundAdvanceTimeoutRef.current = window.setTimeout(() => {
          advanceRound(nextMy, nextOpp, roundRef.current);
        }, 1100);
        return;
      }

      // Contextual decoy guess based on stroke bounding box aspect & ink colors
      const width = Math.max(0.05, s.maxX - s.minX);
      const height = Math.max(0.05, s.maxY - s.minY);
      const ratio = width / height;
      const hasWarm = s.colors.has('#FF5C35') || s.colors.has('#F59E0B');

      let candidates: string[] = [];
      if (ratio > 1.35) {
        candidates = ['SKATEBOARD', 'BICYCLE', 'SUNGLASSES', 'LAPTOP', 'CAMERA'];
      } else if (ratio < 0.78) {
        candidates = ['ROCKET', 'TROPHY', 'GUITAR', 'ASTRONAUT', 'VOLCANO'];
      } else if (hasWarm) {
        candidates = ['PIZZA', 'CAMPFIRE', 'VOLCANO', 'TROPHY', 'COFFEE'];
      } else {
        candidates = ['COFFEE', 'HEADPHONES', 'BACKPACK', 'UMBRELLA', 'CAMERA'];
      }

      const pool = candidates.filter((c) => c !== secretWord && !guessedWords.has(c));
      const fallback = DRAW_PROMPTS.filter((c) => c !== secretWord && !guessedWords.has(c));
      const pick = pool[0] || fallback[Math.floor(Math.random() * fallback.length)] || 'COFFEE';
      guessedWords.add(pick);

      playArenaPop('cap');
      setFeedLogs((prev) => [
        ...prev.slice(-16),
        {
          id: `ai_g_${Date.now()}`,
          sender: 'Sketch Bot AI',
          text: `Hmm... is it ${pick.toLowerCase()}?`,
        },
      ]);
    }, 3600);

    return () => {
      if (aiGuessTimerRef.current !== null) {
        window.clearInterval(aiGuessTimerRef.current);
        aiGuessTimerRef.current = null;
      }
    };
  }, [advanceRound, isDrawer, mode, round, secretWord, vsAi]);

  // Auto-focus guess input when player is guessing
  useEffect(() => {
    if (mode !== 'playing' || isDrawer || inviteOpen) return;
    guessInputRef.current?.focus({ preventScroll: true });
  }, [isDrawer, mode, round, inviteOpen]);

  const connectRoom = useCallback(
    (code: string, hostRole: boolean, knownOpponent?: string) => {
      leaveAll();
      setQuickMatching(false);
      setInviteOpen(false);
      setVsAi(false);
      const clean = code.trim().toUpperCase();
      const firstWord = DRAW_PROMPTS[clean.charCodeAt(0) % DRAW_PROMPTS.length];
      usedAiWordsRef.current = [firstWord];
      roundResolvedRef.current = false;
      setRoomCode(clean);
      setIsHost(hostRole);
      isHostRef.current = hostRole;
      setIsDrawer(hostRole);
      isDrawerRef.current = hostRole;
      setOpponentName(knownOpponent || 'Classmate');
      setSecretWord(firstWord);
      secretWordRef.current = firstWord;
      setRound(1);
      roundRef.current = 1;
      setTimeLeft(45);
      timeLeftRef.current = 45;
      setMyScore(0);
      myScoreRef.current = 0;
      setOppScore(0);
      oppScoreRef.current = 0;
      setGuessInput('');
      setFeedLogs([]);
      setLastXp(null);
      submittedRef.current = false;
      setMode('waiting');

      const ch = supabase.channel(`campusly_draw_${clean}`, {
        config: { presence: { key: uid } },
      });
      channelRef.current = ch;

      ch.on('presence', { event: 'sync' }, () => {
        const state = ch.presenceState();
        const peers = Object.entries(state)
          .filter(([k]) => k !== uid)
          .map(([, metas]) => (metas as Array<{ name?: string }>)[0]?.name || 'Classmate');
        if (peers.length > 0) {
          setOpponentName(peers[0]);
          setInviteOpen(false);
          setMode('playing');
        }
      })
        .on('broadcast', { event: 'stroke' }, ({ payload }) => {
          if (!payload || typeof payload !== 'object') return;
          const p = payload as {
            uid?: string;
            x0?: number;
            y0?: number;
            x1?: number;
            y1?: number;
            color?: string;
          };
          if (
            p.uid !== uid &&
            typeof p.x0 === 'number' &&
            typeof p.y0 === 'number' &&
            typeof p.x1 === 'number' &&
            typeof p.y1 === 'number'
          ) {
            drawSegmentLocal(p.x0, p.y0, p.x1, p.y1, p.color || '#0F172A');
          }
        })
        .on('broadcast', { event: 'clear_canvas' }, ({ payload }) => {
          if ((payload as { uid?: string })?.uid !== uid) clearCanvasLocal();
        })
        .on('broadcast', { event: 'guess_msg' }, ({ payload }) => {
          if (!payload || typeof payload !== 'object') return;
          const p = payload as { uid?: string; sender?: string; text?: string; hit?: boolean };
          if (p.uid !== uid && p.text) {
            setFeedLogs((prev) => [
              ...prev.slice(-18),
              { id: `${Date.now()}_${Math.random()}`, sender: p.sender || 'Classmate', text: p.text!, hit: p.hit },
            ]);
            if (p.hit && !roundResolvedRef.current) {
              roundResolvedRef.current = true;
              playVictoryFanfare();
              const nextOpp = oppScoreRef.current + 100;
              const nextMy = myScoreRef.current + 60;
              oppScoreRef.current = nextOpp;
              myScoreRef.current = nextMy;
              setOppScore(nextOpp);
              setMyScore(nextMy);
              const curRound = roundRef.current;
              if (isDrawerRef.current) {
                roundAdvanceTimeoutRef.current = window.setTimeout(() => {
                  advanceRound(nextMy, nextOpp, curRound);
                }, 800);
              }
            }
          }
        })
        .on('broadcast', { event: 'round_advance' }, ({ payload }) => {
          if (!payload || typeof payload !== 'object') return;
          const p = payload as {
            uid?: string;
            fromRound?: number;
            nextRound?: number;
            nextWord?: string;
            prevWord?: string;
            scores?: { senderMy?: number; senderOpp?: number };
          };
          if (p.uid !== uid && p.nextWord && typeof p.nextRound === 'number') {
            if (p.nextRound <= roundRef.current) return;
            clearAiTimers();
            roundResolvedRef.current = false;
            const nextRoundNum = p.nextRound;
            const nextIsDrawer = isHostRef.current ? (nextRoundNum % 2 === 1) : (nextRoundNum % 2 === 0);

            roundRef.current = nextRoundNum;
            isDrawerRef.current = nextIsDrawer;
            secretWordRef.current = p.nextWord;
            timeLeftRef.current = 45;

            setRound(nextRoundNum);
            setSecretWord(p.nextWord);
            setIsDrawer(nextIsDrawer);
            setTimeLeft(45);
            setGuessInput('');
            clearCanvasLocal();

            if (p.scores) {
              if (typeof p.scores.senderMy === 'number') {
                setOppScore(p.scores.senderMy);
                oppScoreRef.current = p.scores.senderMy;
              }
              if (typeof p.scores.senderOpp === 'number') {
                setMyScore(p.scores.senderOpp);
                myScoreRef.current = p.scores.senderOpp;
              }
            }

            setFeedLogs((prev) => [
              ...prev.slice(-14),
              ...(p.prevWord
                ? [
                    {
                      id: `rev_${Date.now()}`,
                      sender: 'Arena',
                      text: `Round ${nextRoundNum - 1} complete! Word was "${p.prevWord}".`,
                    },
                  ]
                : []),
              {
                id: `rstart_${Date.now()}`,
                sender: 'Arena',
                text: nextIsDrawer
                  ? `Round ${nextRoundNum}: Your turn to DRAW "${p.nextWord}"!`
                  : `Round ${nextRoundNum}: Your turn to GUESS! ${opponentName} is drawing.`,
              },
            ]);
          }
        })
        .on('broadcast', { event: 'match_finish' }, ({ payload }) => {
          if (!payload || typeof payload !== 'object') return;
          const p = payload as { uid?: string; finalSenderMy?: number; finalSenderOpp?: number };
          if (p.uid !== uid) {
            clearAiTimers();
            const finalMy = typeof p.finalSenderOpp === 'number' ? p.finalSenderOpp : myScoreRef.current;
            const finalOpp = typeof p.finalSenderMy === 'number' ? p.finalSenderMy : oppScoreRef.current;
            finishMatch(finalMy, finalOpp);
          }
        })
        .subscribe(async (status) => {
          if (status === 'SUBSCRIBED') {
            await ch.track({ uid, name: myName, joinedAt: Date.now() });
          }
        });
    },
    [advanceRound, clearAiTimers, clearCanvasLocal, drawSegmentLocal, finishMatch, leaveAll, myName, opponentName, uid],
  );

  // Auto-join from friend invite DM / notification
  useEffect(() => {
    if (!autoJoinCode || consumedNonceRef.current === autoJoinCode.nonce) return;
    consumedNonceRef.current = autoJoinCode.nonce;
    connectRoom(autoJoinCode.room, false);
    onAutoJoinConsumed?.();
  }, [autoJoinCode, connectRoom, onAutoJoinConsumed]);

  const startQuickMatch = () => {
    leaveAll();
    setQuickMatching(true);
    setQueueCount(1);
    setMode('waiting');
    quickUnsubRef.current = subscribeArenaQuickMatch({
      mode: 'draw_guess',
      uid,
      displayName: myName,
      onWaitingCount: setQueueCount,
      onMatched: ({ roomCode: matchedCode, isHost: host, opponentName: opp }) => {
        connectRoom(matchedCode, host, opp);
      },
    });
  };

  const startAiGame = () => {
    leaveAll();
    const firstWord = pickNextPrompt([]);
    usedAiWordsRef.current = [firstWord];
    roundResolvedRef.current = false;
    setQuickMatching(false);
    setInviteOpen(false);
    setVsAi(true);
    setIsHost(true);
    isHostRef.current = true;
    setIsDrawer(false); // Round 1: AI draws first so player immediately experiences Sketch Bot drawing & guessing!
    isDrawerRef.current = false;
    setOpponentName('Sketch Bot AI');
    setSecretWord(firstWord);
    secretWordRef.current = firstWord;
    setRound(1);
    roundRef.current = 1;
    setTimeLeft(45);
    timeLeftRef.current = 45;
    setMyScore(0);
    myScoreRef.current = 0;
    setOppScore(0);
    oppScoreRef.current = 0;
    setGuessInput('');
    setFeedLogs([
      {
        id: `intro_${Date.now()}`,
        sender: 'Arena',
        text: `Round 1: Watch Sketch Bot draw and guess the ${firstWord.length}-letter word!`,
      },
    ]);
    setLastXp(null);
    submittedRef.current = false;
    setMode('playing');
  };

  const getRelPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawer) return;
    drawingRef.current = true;
    const pt = getRelPoint(e);
    lastPtRef.current = pt;
    strokeStatsRef.current.strokeCount += 1;
    strokeStatsRef.current.colors.add(brushColor);
    strokeStatsRef.current.minX = Math.min(strokeStatsRef.current.minX, pt.x);
    strokeStatsRef.current.maxX = Math.max(strokeStatsRef.current.maxX, pt.x);
    strokeStatsRef.current.minY = Math.min(strokeStatsRef.current.minY, pt.y);
    strokeStatsRef.current.maxY = Math.max(strokeStatsRef.current.maxY, pt.y);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawer || !drawingRef.current || !lastPtRef.current) return;
    const nextPt = getRelPoint(e);
    const prevPt = lastPtRef.current;
    drawSegmentLocal(prevPt.x, prevPt.y, nextPt.x, nextPt.y, brushColor);
    lastPtRef.current = nextPt;

    strokeStatsRef.current.segmentsCount += 1;
    strokeStatsRef.current.minX = Math.min(strokeStatsRef.current.minX, nextPt.x);
    strokeStatsRef.current.maxX = Math.max(strokeStatsRef.current.maxX, nextPt.x);
    strokeStatsRef.current.minY = Math.min(strokeStatsRef.current.minY, nextPt.y);
    strokeStatsRef.current.maxY = Math.max(strokeStatsRef.current.maxY, nextPt.y);

    if (!vsAi && channelRef.current) {
      void channelRef.current.send({
        type: 'broadcast',
        event: 'stroke',
        payload: { uid, x0: prevPt.x, y0: prevPt.y, x1: nextPt.x, y1: nextPt.y, color: brushColor },
      });
    }
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
    lastPtRef.current = null;
  };

  const handleGuessSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isDrawer || !guessInput.trim() || roundResolvedRef.current) return;
    const raw = guessInput.trim();
    const hit = raw.toUpperCase() === secretWord.toUpperCase();
    setGuessInput('');
    hapticTap(hit ? 'medium' : 'light');

    setFeedLogs((prev) => [
      ...prev.slice(-18),
      { id: `${Date.now()}`, sender: myName, text: hit ? `Guessed "${secretWord}"!` : raw, hit },
    ]);

    if (!vsAi && channelRef.current) {
      void channelRef.current.send({
        type: 'broadcast',
        event: 'guess_msg',
        payload: { uid, sender: myName, text: hit ? `Guessed "${secretWord}"!` : raw, hit },
      });
    }

    if (hit) {
      roundResolvedRef.current = true;
      playVictoryFanfare();
      const speedBonus = Math.min(35, timeLeftRef.current);
      const nextMy = myScoreRef.current + 100 + speedBonus;
      const nextOpp = oppScoreRef.current + 55;
      myScoreRef.current = nextMy;
      oppScoreRef.current = nextOpp;
      setMyScore(nextMy);
      setOppScore(nextOpp);
      const curRound = roundRef.current;
      if (vsAi) {
        roundAdvanceTimeoutRef.current = window.setTimeout(() => {
          advanceRound(nextMy, nextOpp, curRound);
        }, 1000);
      } else {
        // Drawer advances in 800ms upon receiving guess_msg with hit.
        // Guesser sets a 2.2s safety fallback in case drawer dropped connection.
        roundAdvanceTimeoutRef.current = window.setTimeout(() => {
          if (roundRef.current === curRound) {
            advanceRound(nextMy, nextOpp, curRound);
          }
        }, 2200);
      }
    } else {
      playArenaPop('cap');
    }
  };

  if (mode === 'lobby') {
    return (
      <div className="campus-card rounded-[28px] p-5 sm:p-7 space-y-5">
        <div className="space-y-1.5">
          <p className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
            Live Collaborative Canvas · 45s Rounds
          </p>
          <h2 className="font-display text-2xl font-extrabold text-[#0F172A] dark:text-white flex items-center gap-2">
            <Paintbrush className="w-6 h-6 text-[#FF5C35]" />
            <span>Campus Draw &amp; Guess</span>
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-lg">
            Sketch fast on a touch canvas while a classmate guesses live — or challenge Sketch Bot AI, where you take turns guessing AI drawings and drawing for the bot.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <button
            type="button"
            onClick={startQuickMatch}
            className="min-h-[54px] px-4 py-3 rounded-2xl campus-btn-primary text-left flex items-center gap-3 cursor-pointer"
          >
            <Zap className="w-5 h-5 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold truncate">Quick Match</p>
              <p className="text-[11px] opacity-85 truncate">Pair with a peer</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => connectRoom(makeRoomCode(), true)}
            className="min-h-[54px] px-4 py-3 rounded-2xl border border-indigo-500/25 bg-[#EEF2FF] dark:bg-[#171C33] text-[#0F172A] dark:text-white text-left flex items-center gap-3 cursor-pointer"
          >
            <Users className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold truncate">Friend Room</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">Invite or share code</p>
            </div>
          </button>

          <button
            type="button"
            onClick={startAiGame}
            className="min-h-[54px] px-4 py-3 rounded-2xl campus-btn-warm text-left flex items-center gap-3 cursor-pointer"
          >
            <Bot className="w-5 h-5 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold truncate">Sketch Bot AI</p>
              <p className="text-[11px] opacity-85 truncate">4-round AI duel</p>
            </div>
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (joinCode.trim().length >= 4) connectRoom(joinCode, false);
          }}
          className="flex flex-col sm:flex-row gap-2.5"
        >
          <input
            type="text"
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.toUpperCase().slice(0, 6))}
            placeholder="Join friend draw room (e.g. D4R9)"
            className="flex-1 min-h-[46px] rounded-2xl border border-slate-900/10 dark:border-white/10 bg-[#F6F8FC] dark:bg-[#161D2F] px-4 text-[16px] sm:text-sm font-mono uppercase tracking-widest text-[#0F172A] dark:text-white placeholder:normal-case placeholder:tracking-normal placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/35"
          />
          <button
            type="submit"
            disabled={joinCode.trim().length < 4}
            className="min-h-[46px] px-5 rounded-2xl bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] text-xs font-bold disabled:opacity-40 cursor-pointer"
          >
            Join Room
          </button>
        </form>

        <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          Draw &amp; Guess Wins: {stats.drawGuessWins || 0}
        </p>
      </div>
    );
  }

  if (mode === 'waiting') {
    return (
      <>
        <div className="campus-card rounded-[28px] p-5 sm:p-7 space-y-5 text-center">
          <div className="space-y-1.5">
            <p className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
              {quickMatching ? `Finding Sketch Partner (${queueCount} in queue)` : 'Draw Room Ready'}
            </p>
            {!quickMatching && (
              <p className="font-display text-4xl font-extrabold font-mono tracking-[0.2em] text-[#0F172A] dark:text-white">
                {roomCode}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              {!quickMatching && (
                <>
                  <button
                    type="button"
                    onClick={() => setInviteOpen(true)}
                    className="min-h-[44px] sm:min-h-[42px] px-3.5 rounded-xl campus-btn-primary text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4" />
                    Invite Friend
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(roomCode);
                        setCopiedCode(true);
                        if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
                        copiedTimerRef.current = window.setTimeout(() => setCopiedCode(false), 1600);
                      } catch {}
                    }}
                    className="min-h-[44px] sm:min-h-[42px] px-3.5 rounded-xl border border-slate-900/12 dark:border-white/12 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedCode ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                    {copiedCode ? 'Copied' : 'Copy Code'}
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={startAiGame}
                className="min-h-[44px] sm:min-h-[42px] px-3.5 rounded-xl campus-btn-warm text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                Play Sketch Bot AI
              </button>
              <button
                type="button"
                onClick={() => {
                  leaveAll();
                  setMode('lobby');
                }}
                className="min-h-[44px] sm:min-h-[42px] px-3.5 rounded-xl text-xs font-semibold text-slate-500 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>

          <WaitingMiniArcade />
        </div>

        <ArenaInviteModal
          open={inviteOpen}
          onClose={() => setInviteOpen(false)}
          gameMode="draw_guess"
          gameTitle="Campus Draw & Guess"
          roomCode={roomCode}
        />
      </>
    );
  }

  if (mode === 'match_over') {
    const won = myScore >= oppScore;
    return (
      <div className="campus-card rounded-[28px] p-6 sm:p-8 text-center space-y-5 animate-campus-fade">
        <p className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 tabular-nums">
          {won ? 'Victory' : 'Round Complete'}
          {lastXp !== null ? ` · +${lastXp} XP` : ''}
        </p>
        <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0F172A] dark:text-white">
          {won ? 'Master Illustrator!' : `${opponentName} Took the Crown`}
        </h2>
        <p className="font-display text-lg font-bold text-slate-600 dark:text-slate-300 tabular-nums">
          {myName} {myScore} — {oppScore} {opponentName}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => (vsAi ? startAiGame() : connectRoom(makeRoomCode(), isHost))}
            className="min-h-[46px] px-5 rounded-2xl campus-btn-primary text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            Play Again
          </button>
          <button
            type="button"
            onClick={() => {
              leaveAll();
              setMode('lobby');
            }}
            className="min-h-[46px] px-4 rounded-2xl text-xs font-semibold text-slate-500 cursor-pointer"
          >
            Lobby
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      <div className="campus-card rounded-2xl px-3.5 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
        <span className="font-bold text-[#0F172A] dark:text-white truncate min-w-0 max-w-full">
          {isDrawer
            ? `Draw: ${secretWord}`
            : `Guess ${opponentName}'s sketch (${secretWord.length} letters)`}
        </span>
        <div className="flex items-center gap-2.5 ml-auto shrink-0">
          <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
            R{round}/4 · {timeLeft}s
          </span>
          <span className="font-bold text-[#FF5C35]">
            {myScore}–{oppScore}
          </span>
        </div>
      </div>

      <div className="campus-card rounded-[26px] p-3 sm:p-4 space-y-3">
        <canvas
          ref={canvasRef}
          width={640}
          height={380}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className={`w-full aspect-[4/3] sm:aspect-[16/10] rounded-2xl bg-white border border-slate-900/10 touch-none ${
            isDrawer ? 'cursor-crosshair' : 'cursor-default'
          }`}
        />

        {isDrawer ? (
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              {INK_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setBrushColor(hex)}
                  aria-label={`Color ${hex}`}
                  style={{ backgroundColor: hex }}
                  className={`w-10 h-10 sm:w-8 sm:h-8 rounded-full transition-transform cursor-pointer ${
                    brushColor === hex ? 'scale-110 ring-2 ring-offset-2 ring-indigo-500' : ''
                  }`}
                />
              ))}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  clearCanvasLocal();
                  if (!vsAi && channelRef.current) {
                    void channelRef.current.send({ type: 'broadcast', event: 'clear_canvas', payload: { uid } });
                  }
                }}
                className="min-h-[44px] sm:min-h-[38px] px-3 rounded-xl border border-slate-900/12 dark:border-white/12 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Eraser className="w-3.5 h-3.5" />
                Clear
              </button>
              {vsAi && (
                <button
                  type="button"
                  onClick={() => {
                    if (!roundResolvedRef.current) {
                      roundResolvedRef.current = true;
                      advanceRound(myScoreRef.current, oppScoreRef.current, roundRef.current);
                    }
                  }}
                  className="min-h-[44px] sm:min-h-[38px] px-3 rounded-xl border border-indigo-500/25 text-indigo-600 dark:text-indigo-400 text-xs font-bold cursor-pointer"
                >
                  Skip Prompt
                </button>
              )}
            </div>
          </div>
        ) : (
          <form onSubmit={handleGuessSubmit} className="flex gap-2">
            <input
              ref={guessInputRef}
              type="text"
              value={guessInput}
              autoFocus
              onChange={(e) => setGuessInput(e.target.value)}
              placeholder={`Type your guess (${secretWord.length} letters)...`}
              className="flex-1 min-w-0 min-h-[46px] sm:min-h-[44px] px-3.5 rounded-2xl border border-slate-900/12 dark:border-white/12 bg-[#F6F8FC] dark:bg-[#161D2F] text-[16px] sm:text-xs font-semibold text-[#0F172A] dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
            />
            <button
              type="submit"
              disabled={!guessInput.trim()}
              className="min-h-[46px] sm:min-h-[44px] px-4 rounded-2xl campus-btn-primary text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-45 cursor-pointer shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              Guess
            </button>
          </form>
        )}

        {feedLogs.length > 0 && (
          <div className="max-h-28 overflow-y-auto space-y-1 text-xs pt-1.5 border-t border-slate-900/[0.06] dark:border-white/[0.07]">
            {feedLogs.map((log) => (
              <p
                key={log.id}
                className={
                  log.hit
                    ? 'font-bold text-emerald-600 dark:text-emerald-400'
                    : log.sender === 'Hint'
                      ? 'font-mono font-bold text-indigo-600 dark:text-indigo-400'
                      : 'text-slate-600 dark:text-slate-300'
                }
              >
                <strong>{log.sender}:</strong> {log.text}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
