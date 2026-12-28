import { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, Check, Copy, Grid3x3, RotateCcw, Sparkles, UserPlus, Users, Zap } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { playArenaPop, playVictoryFanfare, playWrongBuzz } from '../../lib/arenaAudio';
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

interface BoltGridGameProps {
  stats: ArenaStats;
  autoJoinCode?: { room: string; nonce: number } | null;
  onAutoJoinConsumed?: () => void;
  onStatsUpdated: (next: ArenaStats) => void;
  onRunSubmitted?: (res: SubmitArenaRunResponse) => void;
}

type Mark = 'X' | 'O';
type GridMode = 'lobby' | 'waiting' | 'playing' | 'match_over';

const WIN_LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

function checkWinner(board: Array<Mark | null>): { winner: Mark | null; line: number[] } {
  for (const line of WIN_LINES) {
    const [a, b, c] = line;
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return { winner: board[a], line };
    }
  }
  return { winner: null, line: [] };
}

function makeRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 4; i += 1) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

function simulateMove(
  xQueue: number[],
  oQueue: number[],
  turn: Mark,
  cell: number,
): { nextX: number[]; nextO: number[]; board: Array<Mark | null> } {
  const nextX = [...xQueue];
  const nextO = [...oQueue];
  if (turn === 'X') {
    if (nextX.length >= 3) nextX.shift();
    nextX.push(cell);
  } else {
    if (nextO.length >= 3) nextO.shift();
    nextO.push(cell);
  }
  const board: Array<Mark | null> = Array(9).fill(null);
  for (const i of nextX) board[i] = 'X';
  for (const i of nextO) board[i] = 'O';
  return { nextX, nextO, board };
}

function pickBotMove(xQueue: number[], oQueue: number[], botMark: Mark): number {
  const humanMark: Mark = botMark === 'X' ? 'O' : 'X';
  const occupied = new Set([...xQueue, ...oQueue]);
  const empty = Array.from({ length: 9 }, (_, i) => i).filter((i) => !occupied.has(i));
  if (empty.length === 0) return 0;

  // 1. Immediate win
  for (const cell of empty) {
    const sim = simulateMove(xQueue, oQueue, botMark, cell);
    if (checkWinner(sim.board).winner === botMark) return cell;
  }
  // 2. Block human's immediate win
  for (const cell of empty) {
    const sim = simulateMove(xQueue, oQueue, humanMark, cell);
    if (checkWinner(sim.board).winner === humanMark) return cell;
  }
  // 3. Center or strategic corner preference
  if (empty.includes(4)) return 4;
  const corners = empty.filter((c) => [0, 2, 6, 8].includes(c));
  if (corners.length > 0) return corners[Math.floor(Math.random() * corners.length)];
  return empty[Math.floor(Math.random() * empty.length)];
}

export function BoltGridGame({
  stats,
  autoJoinCode = null,
  onAutoJoinConsumed,
  onStatsUpdated,
  onRunSubmitted,
}: BoltGridGameProps) {
  const { profile } = useAuth();
  const uid = profile?.uid || `guest_${Math.random().toString(36).slice(2, 7)}`;
  const myName = profile?.displayName || 'You';

  const [mode, setMode] = useState<GridMode>('lobby');
  const [vsBot, setVsBot] = useState(false);
  const [myMark, setMyMark] = useState<Mark>('X');
  const [roomCode, setRoomCode] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [opponentName, setOpponentName] = useState('Rival');
  const [quickMatching, setQuickMatching] = useState(false);
  const [queueCount, setQueueCount] = useState(1);

  const [xQueue, setXQueue] = useState<number[]>([]);
  const [oQueue, setOQueue] = useState<number[]>([]);
  const [turn, setTurn] = useState<Mark>('X');
  const [round, setRound] = useState(1);
  const [myWins, setMyWins] = useState(0);
  const [oppWins, setOppWins] = useState(0);
  const [roundWinner, setRoundWinner] = useState<Mark | null>(null);
  const [winLine, setWinLine] = useState<number[]>([]);
  const [lastXp, setLastXp] = useState<number | null>(null);

  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const quickUnsubRef = useRef<(() => void) | null>(null);
  const botTimerRef = useRef<number | null>(null);
  const roundTimerRef = useRef<number | null>(null);
  const copiedTimerRef = useRef<number | null>(null);
  const submittedRef = useRef(false);

  const clearAll = useCallback(() => {
    if (botTimerRef.current !== null) {
      window.clearTimeout(botTimerRef.current);
      botTimerRef.current = null;
    }
    if (roundTimerRef.current !== null) {
      window.clearTimeout(roundTimerRef.current);
      roundTimerRef.current = null;
    }
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = null;
    }
    if (quickUnsubRef.current) {
      quickUnsubRef.current();
      quickUnsubRef.current = null;
    }
    if (channelRef.current) {
      void supabase.removeChannel(channelRef.current);
      channelRef.current = null;
    }
  }, []);

  useEffect(() => () => clearAll(), [clearAll]);

  const board: Array<Mark | null> = Array(9).fill(null);
  for (const idx of xQueue) board[idx] = 'X';
  for (const idx of oQueue) board[idx] = 'O';

  const applyCellMove = useCallback(
    (cell: number, moverMark: Mark, broadcast: boolean) => {
      if (roundWinner || turn !== moverMark) return;
      if (board[cell] !== null) return;

      const { nextX, nextO, board: nextBoard } = simulateMove(xQueue, oQueue, moverMark, cell);
      setXQueue(nextX);
      setOQueue(nextO);
      playArenaPop(moverMark === myMark ? 'agree' : 'cap');

      if (broadcast && !vsBot && channelRef.current) {
        void channelRef.current.send({
          type: 'broadcast',
          event: 'grid_move',
          payload: { uid, cell, mark: moverMark },
        });
      }

      const check = checkWinner(nextBoard);
      if (check.winner) {
        setRoundWinner(check.winner);
        setWinLine(check.line);
        const iWonRound = check.winner === myMark;
        const nextMyWins = myWins + (iWonRound ? 1 : 0);
        const nextOppWins = oppWins + (iWonRound ? 0 : 1);
        setMyWins(nextMyWins);
        setOppWins(nextOppWins);

        if (iWonRound) playVictoryFanfare();
        else playWrongBuzz();

        roundTimerRef.current = window.setTimeout(() => {
          if (nextMyWins >= 2 || nextOppWins >= 2 || round >= 3) {
            setMode('match_over');
            const wonMatch = nextMyWins > nextOppWins;
            if (!submittedRef.current) {
              submittedRef.current = true;
              void submitArenaRunToServer({
                uid,
                gameMode: 'bolt_grid',
                score: nextMyWins,
                won: wonMatch,
                localXpFallback: wonMatch ? 42 : 16,
                localPatch: (prev) => ({
                  boltGridWins: (prev.boltGridWins || 0) + (wonMatch ? 1 : 0),
                }),
              }).then((res) => {
                setLastXp(res.xpEarned);
                onStatsUpdated(res.stats);
                onRunSubmitted?.(res);
              });
            }
          } else {
            setRound((r) => r + 1);
            setXQueue([]);
            setOQueue([]);
            setRoundWinner(null);
            setWinLine([]);
            setTurn(round % 2 === 0 ? 'X' : 'O');
          }
        }, 1250);
      } else {
        setTurn(moverMark === 'X' ? 'O' : 'X');
      }
    },
    [
      board,
      myMark,
      myWins,
      onRunSubmitted,
      onStatsUpdated,
      oppWins,
      round,
      roundWinner,
      turn,
      uid,
      vsBot,
      xQueue,
      oQueue,
    ],
  );

  const applyCellMoveRef = useRef(applyCellMove);
  applyCellMoveRef.current = applyCellMove;

  // Smart Rival AI turn trigger
  useEffect(() => {
    if (mode !== 'playing' || !vsBot || roundWinner) return undefined;
    const botMark: Mark = myMark === 'X' ? 'O' : 'X';
    if (turn !== botMark) return undefined;

    botTimerRef.current = window.setTimeout(() => {
      const choice = pickBotMove(xQueue, oQueue, botMark);
      applyCellMove(choice, botMark, false);
    }, 520);

    return () => {
      if (botTimerRef.current !== null) {
        window.clearTimeout(botTimerRef.current);
        botTimerRef.current = null;
      }
    };
  }, [applyCellMove, mode, myMark, oQueue, roundWinner, turn, vsBot, xQueue]);

  const startBotMatch = () => {
    clearAll();
    setQuickMatching(false);
    setVsBot(true);
    setMyMark('X');
    setOpponentName('Tactician Bot');
    setXQueue([]);
    setOQueue([]);
    setTurn('X');
    setRound(1);
    setMyWins(0);
    setOppWins(0);
    setRoundWinner(null);
    setWinLine([]);
    setLastXp(null);
    submittedRef.current = false;
    setMode('playing');
  };

  const connectRoom = useCallback(
    (code: string, hostRole: boolean, knownOpponent?: string) => {
      clearAll();
      setQuickMatching(false);
      const clean = code.trim().toUpperCase();
      setRoomCode(clean);
      setVsBot(false);
      setMyMark(hostRole ? 'X' : 'O');
      setOpponentName(knownOpponent || 'Classmate');
      setXQueue([]);
      setOQueue([]);
      setTurn('X');
      setRound(1);
      setMyWins(0);
      setOppWins(0);
      setRoundWinner(null);
      setWinLine([]);
      setLastXp(null);
      submittedRef.current = false;
      setInviteOpen(false);
      setMode('waiting');

      const ch = supabase.channel(`campusly_bolt_${clean}`, {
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
        .on('broadcast', { event: 'grid_move' }, ({ payload }) => {
          if (!payload || typeof payload !== 'object') return;
          const p = payload as { uid?: string; cell?: number; mark?: Mark };
          if (p.uid !== uid && typeof p.cell === 'number' && (p.mark === 'X' || p.mark === 'O')) {
            applyCellMoveRef.current(p.cell, p.mark, false);
          }
        })
        .subscribe(async (status) => {
          if (status === 'SUBSCRIBED') {
            await ch.track({ uid, name: myName, joinedAt: Date.now() });
          }
        });
    },
    [clearAll, myName, uid],
  );

  useEffect(() => {
    if (!autoJoinCode?.room) return;
    connectRoom(autoJoinCode.room, false);
    onAutoJoinConsumed?.();
  }, [autoJoinCode?.nonce, autoJoinCode?.room, connectRoom, onAutoJoinConsumed]);

  const startQuickMatch = () => {
    clearAll();
    setQuickMatching(true);
    setQueueCount(1);
    setMode('waiting');
    quickUnsubRef.current = subscribeArenaQuickMatch({
      mode: 'bolt_grid',
      uid,
      displayName: myName,
      onWaitingCount: setQueueCount,
      onMatched: ({ roomCode: matchedCode, isHost, opponentName: opp }) => {
        connectRoom(matchedCode, isHost, opp);
      },
    });
  };

  if (mode === 'lobby') {
    return (
      <div className="campus-card rounded-[28px] p-5 sm:p-7 space-y-5">
        <div className="space-y-1.5">
          <p className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
            Zero-Draw Strategy · Best of 3
          </p>
          <h2 className="font-display text-2xl font-extrabold text-[#0F172A] dark:text-white flex items-center gap-2">
            <Grid3x3 className="w-6 h-6 text-[#FF5C35]" />
            <span>Bolt Grid 1v1</span>
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-lg">
            You can only hold 3 pieces on the board—placing your 4th piece vanishes your oldest one. Draws are impossible.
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
              <p className="text-[11px] opacity-85 truncate">Auto-pair online</p>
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
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">4-char invite</p>
            </div>
          </button>

          <button
            type="button"
            onClick={startBotMatch}
            className="min-h-[54px] px-4 py-3 rounded-2xl campus-btn-warm text-left flex items-center gap-3 cursor-pointer"
          >
            <Bot className="w-5 h-5 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold truncate">Tactician Bot</p>
              <p className="text-[11px] opacity-85 truncate">Instant solo duel</p>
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
            placeholder="Join friend room code (e.g. X9M4)"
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
          Bolt Grid Wins: {stats.boltGridWins || 0}
        </p>
      </div>
    );
  }

  if (mode === 'waiting') {
    return (
      <div className="campus-card rounded-[28px] p-5 sm:p-7 space-y-5 text-center">
        <div className="space-y-1.5">
          <p className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
            {quickMatching ? `Searching Campus Lobby (${queueCount} in queue)` : 'Room Ready · Waiting for Friend'}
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
                  className="min-h-[44px] sm:min-h-[42px] px-4 rounded-xl campus-btn-primary text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Invite Friend</span>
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
              onClick={startBotMatch}
              className="min-h-[44px] sm:min-h-[42px] px-3.5 rounded-xl campus-btn-warm text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Bot className="w-4 h-4" />
              Play Tactician Bot Now
            </button>
            <button
              type="button"
              onClick={() => {
                clearAll();
                setMode('lobby');
              }}
              className="min-h-[44px] sm:min-h-[42px] px-3.5 rounded-xl text-xs font-semibold text-slate-500 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>

        {/* Zero-Boredom Playable Waiting Widget */}
        <WaitingMiniArcade />

        <ArenaInviteModal
          open={inviteOpen}
          onClose={() => setInviteOpen(false)}
          gameMode="bolt_grid"
          gameTitle="Bolt Grid 1v1"
          roomCode={roomCode}
        />
      </div>
    );
  }

  if (mode === 'match_over') {
    const won = myWins > oppWins;
    return (
      <div className="campus-card rounded-[28px] p-6 sm:p-8 text-center space-y-5 animate-campus-fade">
        <p className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 tabular-nums">
          {won ? 'Bolt Grid Victory' : 'Match Complete'}
          {lastXp !== null ? ` · +${lastXp} XP` : ''}
        </p>
        <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0F172A] dark:text-white">
          {won ? 'You Outsmarted the Grid!' : `${opponentName} Took the Set`}
        </h2>
        <p className="font-display text-lg font-bold text-slate-600 dark:text-slate-300 tabular-nums">
          {myName} {myWins} — {oppWins} {opponentName}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => (vsBot ? startBotMatch() : connectRoom(makeRoomCode(), true))}
            className="min-h-[46px] px-5 rounded-2xl campus-btn-primary text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            Play Again
          </button>
          <button
            type="button"
            onClick={() => {
              clearAll();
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

  const isMyTurn = turn === myMark && !roundWinner;
  const xFading = xQueue.length >= 3 ? xQueue[0] : null;
  const oFading = oQueue.length >= 3 ? oQueue[0] : null;

  return (
    <div className="space-y-4">
      <div className="campus-card rounded-2xl px-3 sm:px-4 py-3 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 text-xs sm:text-sm tabular-nums">
        <span className="font-bold text-[#0F172A] dark:text-white truncate">
          {myName} ({myMark}) <span className="text-indigo-600 dark:text-indigo-400">{myWins}</span>
        </span>
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 text-center">
          R{round}/3
        </span>
        <span className="font-bold text-[#0F172A] dark:text-white truncate text-right">
          <span className="text-[#FF5C35]">{oppWins}</span> {opponentName}
        </span>
      </div>

      <div className="campus-card rounded-[28px] p-4 sm:p-6 space-y-4 max-w-md mx-auto">
        <div className="flex items-center justify-between text-xs">
          <span
            className={`font-bold ${
              roundWinner
                ? 'text-emerald-600 dark:text-emerald-400'
                : isMyTurn
                  ? 'text-indigo-600 dark:text-indigo-400'
                  : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {roundWinner
              ? roundWinner === myMark
                ? 'Round Won!'
                : `${opponentName} connected 3!`
              : isMyTurn
                ? `Your Turn (${myMark})`
                : `${opponentName} is thinking...`}
          </span>
          <span className="text-[11px] text-slate-400 inline-flex items-center gap-1">
            <Sparkles className="w-3 h-3" />
            Max 3 active marks
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
          {board.map((cellVal, idx) => {
            const isWinCell = winLine.includes(idx);
            const isNextFade =
              !roundWinner && ((turn === 'X' && xFading === idx) || (turn === 'O' && oFading === idx));
            return (
              <button
                key={idx}
                type="button"
                disabled={!isMyTurn || cellVal !== null}
                onPointerDown={(e) => {
                  if (e.pointerType === 'mouse' && e.button !== 0) return;
                  e.preventDefault();
                  hapticTap('medium');
                  applyCellMove(idx, myMark, true);
                }}
                onClick={(e) => {
                  if (e.detail !== 0) return;
                  hapticTap('medium');
                  applyCellMove(idx, myMark, true);
                }}
                className={`relative aspect-square min-h-[76px] sm:min-h-[84px] rounded-2xl border text-3xl sm:text-4xl font-display font-extrabold flex items-center justify-center transition-all active:scale-95 cursor-pointer disabled:cursor-default ${
                  isWinCell
                    ? 'bg-emerald-500/20 border-emerald-500 text-emerald-600 dark:text-emerald-300'
                    : isNextFade
                      ? 'bg-amber-500/10 border-dashed border-amber-500/70 opacity-60'
                      : 'bg-[#F5F7FC] dark:bg-[#151C2F] border-slate-900/[0.08] dark:border-white/[0.1] hover:border-indigo-500/45'
                }`}
              >
                {cellVal && (
                  <span
                    className={`animate-arena-tile-pop ${
                      cellVal === 'X'
                        ? 'text-[#1A63F5] dark:text-blue-400'
                        : 'text-[#FF5C35]'
                    }`}
                  >
                    {cellVal}
                  </span>
                )}
                {isNextFade && (
                  <span className="absolute bottom-1 text-[9px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-300">
                    Fades
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
