import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Crown, LogOut, Pause, Play, RotateCcw, Snowflake, Swords, Trophy, X } from 'lucide-react';
import { FLIP_DUEL_EMOJIS } from '../../services/flipChallengeService';
import { useChristmasTheme } from '../ChristmasTheme';
import { useFlipChallenge } from './FlipChallengeContext';
import type { FlipGameDef } from './flipGameCatalog';

export type ShellPhase = 'idle' | 'playing' | 'paused' | 'over';

interface FlipGameShellProps {
  game: FlipGameDef;
  phase: ShellPhase;
  score: number;
  best: number;
  statusText?: string;
  isActive: boolean;
  onStart: () => void;
  onPause?: () => void;
  onResume?: () => void;
  onExit?: () => void;
  onNextCard: () => void;
  onGameActiveChange?: (active: boolean) => void;
  overSubtitle?: string;
  overTitle?: string;
  hideHudInIdle?: boolean;
  children: ReactNode;
}

export function FlipGameShell({
  game,
  phase,
  score,
  best,
  statusText,
  isActive,
  onStart,
  onPause,
  onResume,
  onExit,
  onNextCard,
  onGameActiveChange,
  overSubtitle,
  overTitle,
  hideHudInIdle = true,
  children,
}: FlipGameShellProps) {
  const challengeCtx = useFlipChallenge();
  const { isChristmas } = useChristmasTheme();
  const activeDuel =
    challengeCtx?.challenge && challengeCtx.challenge.gameId === game.id
      ? challengeCtx.challenge
      : null;

  const onStartRef = useRef(onStart);
  onStartRef.current = onStart;
  const reportedOverRef = useRef(false);
  const lastEmojiNonceRef = useRef<number | null>(null);
  const [emojiToast, setEmojiToast] = useState<string | null>(null);
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);

  useEffect(() => {
    const activePlay = isActive && phase === 'playing' && game.locksScroll;
    onGameActiveChange?.(activePlay);
    return () => {
      if (activePlay) onGameActiveChange?.(false);
    };
  }, [isActive, phase, game.locksScroll, onGameActiveChange]);

  // Listen for opponent start / rematch trigger
  useEffect(() => {
    if (!challengeCtx) return;
    return challengeCtx.consumeRemoteStart(game.id, () => {
      reportedOverRef.current = false;
      onStartRef.current();
    });
  }, [challengeCtx, game.id]);

  // Broadcast live score updates while playing
  useEffect(() => {
    if (!activeDuel || phase !== 'playing') return;
    challengeCtx?.reportScore(game.id, score);
  }, [activeDuel, challengeCtx, game.id, phase, score]);

  // Broadcast final score once upon reaching game over
  useEffect(() => {
    if (phase !== 'over') {
      reportedOverRef.current = false;
      return;
    }
    if (!activeDuel || reportedOverRef.current) return;
    reportedOverRef.current = true;
    challengeCtx?.reportFinish(game.id, score);
  }, [activeDuel, challengeCtx, game.id, phase, score]);

  // Show incoming opponent duel emoji briefly
  useEffect(() => {
    const evt = activeDuel?.lastOpponentEmoji;
    if (!evt || evt.nonce === lastEmojiNonceRef.current) return;
    lastEmojiNonceRef.current = evt.nonce;
    setEmojiToast(evt.emoji);
    const tid = window.setTimeout(() => setEmojiToast(null), 1700);
    return () => window.clearTimeout(tid);
  }, [activeDuel?.lastOpponentEmoji]);

  const showHud = !hideHudInIdle || phase !== 'idle';
  const oppDisplayScore =
    activeDuel?.opponentFinishedScore ?? activeDuel?.opponentScore ?? activeDuel?.targetScore ?? null;
  const oppLabel = activeDuel?.opponentName || 'Friend';
  const duelStatusLabel = activeDuel
    ? activeDuel.opponentConnected
      ? 'LIVE'
      : activeDuel.targetScore !== null && activeDuel.targetScore > 0
        ? `BEAT ${activeDuel.targetScore}${game.unitLabel || ''}`
        : 'WAIT'
    : '';
  const duelOutcome =
    activeDuel && oppDisplayScore !== null && oppDisplayScore > 0
      ? score > oppDisplayScore
        ? 'win'
        : score < oppDisplayScore
          ? 'lose'
          : 'tie'
      : activeDuel && activeDuel.opponentFinishedScore !== null
        ? score > activeDuel.opponentFinishedScore
          ? 'win'
          : score < activeDuel.opponentFinishedScore
            ? 'lose'
            : 'tie'
        : null;

  return (
    <div
      data-no-flip-swipe="true"
      onClick={(e) => e.stopPropagation()}
      className="relative w-full h-full flex flex-col items-center justify-center select-none"
    >
      <div className="relative w-full h-full rounded-none sm:rounded-[26px] overflow-hidden border-y sm:border border-white/18 holiday-christmas-frame flip-volumetric-stage shadow-2xl flex flex-col">
        <div aria-hidden="true" className="absolute inset-0 flip-volumetric-rays z-0" />
        {showHud && (
          <div className="relative z-10 shrink-0 px-3 sm:px-5 pt-2.5 sm:pt-3 pb-2 flex items-center justify-between gap-2 border-b border-white/12 bg-[#060916]/85">
            <div className="min-w-0">
              <p className="font-mono text-lg sm:text-xl font-black text-white tabular-nums leading-none">
                {score}
                {game.unitLabel || ''}
              </p>
              <p
                className="text-[11px] font-bold truncate mt-0.5"
                style={{ color: game.accent }}
              >
                {statusText || game.title}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <div className="text-right">
                <p className="text-[10px] font-bold text-white/55 uppercase tracking-wider">Best</p>
                <p className="font-mono text-xs font-extrabold text-white tabular-nums">
                  {best}
                  {game.unitLabel || ''}
                </p>
              </div>
              {challengeCtx && (
                <button
                  type="button"
                  aria-label={`Challenge a friend in ${game.title}`}
                  onClick={() => challengeCtx.openChallengeModal(game, score > 0 ? score : best > 0 ? best : null)}
                  className={`relative min-w-[44px] min-h-[44px] sm:min-w-[40px] sm:min-h-[40px] rounded-xl border text-white flex items-center justify-center cursor-pointer flip-3d-key ${
                    activeDuel
                      ? 'bg-[#FF5C35]/28 border-[#FF5C35]/65'
                      : 'bg-white/12 border-white/20'
                  }`}
                >
                  <Swords className="w-4 h-4" />
                  {activeDuel?.opponentConnected && (
                    <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border border-[#060916]" />
                  )}
                </button>
              )}
              {phase === 'playing' && onPause && (
                <button
                  type="button"
                  aria-label={`Pause ${game.title}`}
                  onClick={onPause}
                  className="min-w-[44px] min-h-[44px] sm:min-w-[40px] sm:min-h-[40px] rounded-xl bg-white/12 border border-white/20 text-white flex items-center justify-center cursor-pointer flip-3d-key"
                >
                  <Pause className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Live 1v1 VS Strip */}
        {activeDuel && phase !== 'idle' && (
          <div className="relative z-10 shrink-0 px-3 sm:px-5 py-1.5 bg-[#090E22]/92 border-b border-white/12 flex items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-black tracking-wide shrink-0 ${
                  activeDuel.opponentConnected
                    ? 'bg-emerald-500/25 text-emerald-300'
                    : activeDuel.targetScore
                      ? 'bg-amber-500/25 text-amber-300'
                      : 'bg-white/12 text-white/65'
                }`}
              >
                {duelStatusLabel}
              </span>
              <span className="font-mono font-black text-white tabular-nums shrink-0">
                YOU {score}
                {game.unitLabel || ''}
              </span>
              <span className="text-white/40 font-black">VS</span>
              <span className="font-bold text-white/85 truncate max-w-[110px] sm:max-w-[160px]">
                {oppLabel}{' '}
                <span className="font-mono font-black text-amber-300 tabular-nums">
                  {oppDisplayScore !== null ? `${oppDisplayScore}${game.unitLabel || ''}` : '—'}
                </span>
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {activeDuel.opponentConnected && (
                <button
                  type="button"
                  onClick={() => setEmojiPickerOpen((v) => !v)}
                  className="min-w-[36px] min-h-[36px] sm:min-w-[32px] sm:min-h-[32px] px-2 rounded-lg bg-white/12 hover:bg-white/20 text-xs font-bold text-white cursor-pointer flex items-center justify-center"
                  aria-label="Send reaction emoji"
                >
                  🔥
                </button>
              )}
              <button
                type="button"
                aria-label="Leave duel"
                onClick={() => {
                  setEmojiPickerOpen(false);
                  challengeCtx?.leaveChallenge();
                }}
                className="min-w-[36px] min-h-[36px] sm:min-w-[28px] sm:min-h-[28px] rounded-lg bg-white/10 hover:bg-white/20 text-white/75 flex items-center justify-center cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Quick Duel Emoji Strip (flow-positioned below VS strip so wrapped mobile headers never overlap it) */}
        {activeDuel?.opponentConnected && emojiPickerOpen && phase !== 'idle' && (
          <div className="relative z-30 shrink-0 flex items-center justify-end gap-1 px-3 py-1.5 bg-[#090E22]/96 border-b border-white/15">
            {FLIP_DUEL_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => {
                  challengeCtx?.sendDuelEmoji(emoji);
                  setEmojiPickerOpen(false);
                }}
                className="min-w-[40px] min-h-[40px] rounded-full hover:bg-white/15 flex items-center justify-center text-base cursor-pointer"
              >
                {emoji}
              </button>
            ))}
          </div>
        )}

        {/* Opponent Floating Duel Emoji */}
        {emojiToast && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-24 left-1/2 -translate-x-1/2 z-30 text-5xl drop-shadow-[0_6px_16px_rgba(0,0,0,0.6)] animate-bounce"
          >
            {emojiToast}
          </div>
        )}

        <div className="relative z-[1] flex-1 min-h-0 flex flex-col">{children}</div>

        {phase === 'idle' && (
          <div
            className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2.5 sm:gap-4 p-4 sm:p-6 text-center overflow-y-auto"
            style={{
              background: isChristmas
                ? `radial-gradient(80% 55% at 50% 16%, rgba(225, 29, 72, 0.2) 0%, rgba(16, 185, 129, 0.12) 38%, rgba(5, 8, 20, 0.78) 65%, rgba(4, 6, 16, 0.92) 100%)`
                : `radial-gradient(80% 55% at 50% 18%, ${game.accent}24 0%, rgba(5, 8, 20, 0.72) 55%, rgba(4, 6, 16, 0.88) 100%)`,
            }}
          >
            {isChristmas && (
              <p className="text-[11px] font-bold tracking-wider uppercase text-amber-300 inline-flex items-center gap-1.5">
                <Snowflake className="w-3.5 h-3.5 text-emerald-300" />
                <span>Holiday Edition</span>
              </p>
            )}
            {activeDuel && (
              <div className="px-3.5 py-1.5 rounded-full bg-[#FF5C35]/20 border border-[#FF5C35]/50 text-xs font-extrabold text-amber-200 inline-flex items-center gap-1.5">
                <Swords className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {activeDuel.opponentConnected
                    ? `1v1 Live vs ${oppLabel} · Room ${activeDuel.roomCode}`
                    : activeDuel.targetScore
                      ? `Beat ${oppLabel}'s ${activeDuel.targetScore}${game.unitLabel || ''} · Room ${activeDuel.roomCode}`
                      : `Duel Room ${activeDuel.roomCode}`}
                </span>
              </div>
            )}
            <p
              className="text-xs font-bold tracking-widest uppercase"
              style={{ color: game.accent }}
            >
              {game.category}
            </p>
            <h2 className="font-display text-2xl sm:text-4xl lg:text-5xl font-black text-white leading-tight drop-shadow-[0_6px_18px_rgba(0,0,0,0.75)]">
              {game.title}
            </h2>
            <p className="text-xs sm:text-sm text-white/80 max-w-[300px] sm:max-w-[380px] leading-relaxed">
              {game.tagline}
            </p>
            {best > 0 && (
              <p className="text-[11px] font-mono font-bold text-amber-300 tabular-nums">
                Personal Best: {best}
                {game.unitLabel || ''}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={onStart}
                className="min-h-[46px] sm:min-h-[50px] px-7 sm:px-8 rounded-full bg-white text-[#0F172A] text-sm font-black inline-flex items-center gap-2 flip-3d-key flip-3d-key-light cursor-pointer whitespace-nowrap"
              >
                <Play className="w-4 h-4 fill-current shrink-0" />
                {activeDuel ? 'Play Duel' : 'Play Now'}
              </button>
              {challengeCtx && (
                <button
                  type="button"
                  onClick={() => challengeCtx.openChallengeModal(game, best > 0 ? best : null)}
                  className="min-h-[46px] sm:min-h-[50px] px-5 rounded-full bg-[#FF5C35]/24 hover:bg-[#FF5C35]/36 border border-[#FF5C35]/60 text-white text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer flip-3d-key whitespace-nowrap"
                >
                  <Swords className="w-4 h-4 shrink-0" />
                  {activeDuel ? 'Duel Lobby' : 'Challenge Friend'}
                </button>
              )}
            </div>
          </div>
        )}

        {phase === 'paused' && (
          <div className="absolute inset-0 z-20 bg-black/82 flex flex-col items-center justify-center gap-3 p-4 sm:p-6 text-center overflow-y-auto">
            <p className="text-xs font-bold text-amber-300 uppercase tracking-widest">Paused</p>
            <h3 className="font-display text-2xl sm:text-3xl font-black text-white leading-tight">
              {game.title}
            </h3>
            <p className="text-xs text-white/70 max-w-[240px]">
              Scroll unlocked — swipe to another card or resume your run.
            </p>
            <div className="flex flex-col w-full max-w-[200px] gap-2 pt-1">
              {onResume && (
                <button
                  type="button"
                  onClick={onResume}
                  className="min-h-[46px] px-6 rounded-full bg-white text-[#0F172A] text-sm font-black inline-flex items-center justify-center gap-2 cursor-pointer active:scale-95 transition-transform"
                >
                  <Play className="w-4 h-4 fill-current" />
                  Resume
                </button>
              )}
              <button
                type="button"
                onClick={onStart}
                className="min-h-[44px] px-5 rounded-full bg-white/15 border border-white/25 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restart
              </button>
              {onExit && (
                <button
                  type="button"
                  onClick={onExit}
                  className="min-h-[42px] px-5 rounded-full text-white/75 hover:text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Exit Game
                </button>
              )}
            </div>
          </div>
        )}

        {phase === 'over' && (
          <div
            className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 sm:gap-4 p-4 sm:p-6 text-center overflow-y-auto"
            style={{
              background: `radial-gradient(80% 55% at 50% 25%, ${game.accent}22 0%, rgba(5, 8, 20, 0.86) 60%, rgba(4, 6, 16, 0.94) 100%)`,
            }}
          >
            {duelOutcome === 'win' ? (
              <Crown className="w-11 h-11 text-amber-300 drop-shadow-[0_4px_14px_rgba(250,204,21,0.55)] shrink-0" />
            ) : (
              <Trophy className="w-10 h-10 text-amber-300 drop-shadow-[0_4px_12px_rgba(250,204,21,0.45)] shrink-0" />
            )}
            <div>
              {duelOutcome ? (
                <p
                  className={`text-sm font-black uppercase tracking-widest mb-1 ${
                    duelOutcome === 'win'
                      ? 'text-emerald-300'
                      : duelOutcome === 'lose'
                        ? 'text-rose-300'
                        : 'text-amber-300'
                  }`}
                >
                  {duelOutcome === 'win'
                    ? 'YOU WON!'
                    : duelOutcome === 'lose'
                      ? 'DEFEATED'
                      : 'TIE GAME'}
                </p>
              ) : (
                overTitle && (
                  <p className="text-xs font-extrabold uppercase tracking-widest text-amber-300 mb-1">
                    {overTitle}
                  </p>
                )
              )}
              <p className="font-mono text-3xl sm:text-4xl font-black text-white tabular-nums">
                {score}
                {game.unitLabel || ''}
              </p>
              <p className="text-xs text-white/75 mt-1">
                {overSubtitle || `Best: ${best}${game.unitLabel || ''}`}
              </p>
            </div>

            {activeDuel && (
              <div className="w-full max-w-[280px] rounded-2xl bg-[#0D142C]/92 border border-white/16 px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                <div className="text-left min-w-0">
                  <p className="text-[10px] font-bold text-white/55 uppercase">You</p>
                  <p className="font-mono text-base font-black text-white tabular-nums">
                    {score}
                    {game.unitLabel || ''}
                  </p>
                </div>
                <span className="font-black text-white/40 text-[11px]">VS</span>
                <div className="text-right min-w-0">
                  <p className="text-[10px] font-bold text-white/55 uppercase truncate max-w-[100px]">
                    {oppLabel}
                  </p>
                  <p className="font-mono text-base font-black text-amber-300 tabular-nums">
                    {oppDisplayScore !== null ? `${oppDisplayScore}${game.unitLabel || ''}` : '—'}
                  </p>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-center gap-2.5">
              {activeDuel?.opponentConnected && challengeCtx ? (
                <button
                  type="button"
                  onClick={() => challengeCtx.triggerRematch()}
                  className="min-h-[48px] px-6 rounded-full bg-emerald-500 hover:bg-emerald-400 text-[#05150F] text-sm font-black inline-flex items-center gap-1.5 cursor-pointer flip-3d-key"
                >
                  <RotateCcw className="w-4 h-4" />
                  {activeDuel.rematchRequestedByOpponent ? 'Accept Rematch' : 'Rematch'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onStart}
                  className="min-h-[48px] px-6 rounded-full bg-[#FF5C35] text-white text-sm font-extrabold inline-flex items-center gap-1.5 cursor-pointer flip-3d-key flip-3d-key-accent"
                >
                  <RotateCcw className="w-4 h-4" />
                  Play Again
                </button>
              )}
              {challengeCtx && (
                <button
                  type="button"
                  onClick={() => challengeCtx.openChallengeModal(game, score > 0 ? score : best > 0 ? best : null)}
                  className="min-h-[48px] px-5 rounded-full bg-white/15 border border-white/25 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer flip-3d-key"
                >
                  <Swords className="w-4 h-4" />
                  Challenge Friend
                </button>
              )}
              <button
                type="button"
                onClick={onNextCard}
                className="min-h-[48px] px-5 rounded-full bg-white/12 border border-white/20 text-white text-xs font-bold cursor-pointer flip-3d-key"
              >
                Next Game
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
