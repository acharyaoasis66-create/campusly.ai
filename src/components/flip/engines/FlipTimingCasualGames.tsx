import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { playFlipSfx } from '../../../lib/flipAudio';
import { hapticTap } from '../../../lib/haptics';
import { FlipGameShell, type ShellPhase } from '../FlipGameShell';
import { getFlipGameBest, saveFlipGameBest, type FlipGameDef } from '../flipGameCatalog';
import type { ChaosCardCommonProps } from '../FlipChaosCards';

interface EngineProps extends ChaosCardCommonProps {
  game: FlipGameDef;
}

export function FlipTimingCasualGames(props: EngineProps) {
  switch (props.game.variant) {
    case 'lockpick_ring':
      return <LockpickRingGame {...props} />;
    case 'pendulum_drop':
      return <PendulumDropGame {...props} />;
    case 'rgb_matcher':
      return <RgbMatcherGame {...props} />;
    case 'blackjack_21':
      return <BlackjackGame {...props} />;
    case 'rps_mind':
      return <RpsMindGame {...props} />;
    case 'pig_dice':
      return <PigDiceGame {...props} />;
    case 'balloon_pump':
    default:
      return <BalloonPumpGame {...props} />;
  }
}

// 1. SAFE LOCKPICK RING
function LockpickRingGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [stage, setStage] = useState(1);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [angle, setAngle] = useState(0);
  const [targetStart, setTargetStart] = useState(40);
  const [targetSpan, setTargetSpan] = useState(56);
  const dirRef = useRef(1);
  const angleRef = useRef(0);
  const rafRef = useRef(0);

  const setupStage = useCallback((lvl: number) => {
    setTargetStart(Math.floor(Math.random() * 280));
    setTargetSpan(Math.max(24, 62 - lvl * 7));
    dirRef.current = lvl % 2 === 0 ? -1 : 1;
  }, []);

  const start = useCallback(() => {
    setStage(1);
    setScore(0);
    angleRef.current = 0;
    setAngle(0);
    setupStage(1);
    setPhase('playing');
    playFlipSfx('pop');
    hapticTap('medium');
  }, [setupStage]);

  useEffect(() => {
    if (phase !== 'playing' || !isActive) return undefined;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const speed = 155 + stage * 36;
      angleRef.current = (angleRef.current + dirRef.current * speed * dt + 360) % 360;
      setAngle(angleRef.current);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [phase, isActive, stage]);

  const strike = () => {
    if (phase !== 'playing') return;
    const end = targetStart + targetSpan;
    const a = angleRef.current;
    const hit = a >= targetStart && a <= end;
    if (hit) {
      const nextScore = score + 25 * stage;
      setScore(nextScore);
      playFlipSfx('stack', stage + 2);
      hapticTap('medium');
      if (stage >= 6) {
        const nb = saveFlipGameBest(game.id, nextScore);
        setBest(nb);
        setPhase('over');
        playFlipSfx('win');
        onReward('Safe Cracked!', 70);
      } else {
        const nl = stage + 1;
        setStage(nl);
        setupStage(nl);
      }
    } else {
      const nb = saveFlipGameBest(game.id, score);
      setBest(nb);
      setPhase('over');
      playFlipSfx('fail');
      hapticTap('light');
      if (score > 0) onReward(`${game.title} ${score}`, Math.min(55, 10 + Math.floor(score / 15)));
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={`Pin ${stage}/6`}
      isActive={isActive}
      onStart={start}
      onPause={() => setPhase('paused')}
      onResume={() => setPhase('playing')}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
      overTitle={stage >= 6 ? 'Vault Unlocked!' : 'Pin Slipped'}
    >
      <div className="flex-1 flex flex-col items-center justify-center gap-6 p-5">
        <div className="relative w-52 h-52 rounded-full bg-[#090E22] border border-white/20 flip-3d-board-flat flex items-center justify-center p-2">
          <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90 drop-shadow-[0_4px_10px_rgba(0,0,0,0.8)]">
            <circle cx="60" cy="60" r="46" fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="12" />
            <circle
              cx="60"
              cy="60"
              r="46"
              fill="none"
              stroke="#F59E0B"
              strokeWidth="12"
              strokeDasharray={`${(targetSpan / 360) * 289} 289`}
              strokeDashoffset={-((targetStart / 360) * 289)}
              strokeLinecap="round"
            />
          </svg>
          <div
            className="absolute inset-0 flex items-start justify-center pointer-events-none"
            style={{ transform: `rotate(${angle}deg)` }}
          >
            <div className="w-2 h-8 rounded-full bg-white shadow-[0_0_16px_#fff] mt-2" />
          </div>
          <div className="text-center">
            <p className="font-mono text-2xl font-black text-white">{stage}/6</p>
            <p className="text-[11px] text-white/60">Tap inside amber</p>
          </div>
        </div>
        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            strike();
          }}
          onClick={(e) => {
            if (e.detail === 0) strike();
          }}
          className="min-h-[54px] px-10 rounded-full bg-[#FF5C35] text-white text-sm font-black flip-3d-key flip-3d-key-accent cursor-pointer touch-none"
        >
          PICK PIN
        </button>
      </div>
    </FlipGameShell>
  );
}

// 2. PRECISION PENDULUM DROP
function PendulumDropGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [score, setScore] = useState(0);
  const [round, setRound] = useState(1);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [posX, setPosX] = useState(50);
  const [lastMsg, setLastMsg] = useState('Tap DROP when aligned with the gold center!');
  const posRef = useRef(50);
  const tRef = useRef(0);

  const start = () => {
    setScore(0);
    setRound(1);
    setLastMsg('Release right over center!');
    tRef.current = 0;
    setPhase('playing');
    playFlipSfx('pop');
  };

  useEffect(() => {
    if (phase !== 'playing' || !isActive) return undefined;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      tRef.current += dt * (2.6 + round * 0.45);
      const next = 50 + Math.sin(tRef.current) * 42;
      posRef.current = next;
      setPosX(next);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [phase, isActive, round]);

  const drop = () => {
    if (phase !== 'playing') return;
    const dist = Math.abs(posRef.current - 50);
    const pts = dist < 3.5 ? 100 : dist < 10 ? 60 : dist < 20 ? 25 : 0;
    const nextScore = score + pts;
    setScore(nextScore);
    if (pts >= 60) {
      playFlipSfx('win');
      hapticTap('medium');
      setLastMsg(pts === 100 ? 'BULLSEYE +100!' : 'Clean drop +60!');
    } else if (pts > 0) {
      playFlipSfx('pop');
      setLastMsg('Glancing hit +25');
    } else {
      playFlipSfx('fail');
      setLastMsg('Missed the pad +0');
    }
    if (round >= 5) {
      const nb = saveFlipGameBest(game.id, nextScore);
      setBest(nb);
      setPhase('over');
      onReward(`Precision Drop ${nextScore}`, Math.min(65, 15 + Math.floor(nextScore / 10)));
    } else {
      setRound((r) => r + 1);
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={`Round ${round}/5`}
      isActive={isActive}
      onStart={start}
      onPause={() => setPhase('paused')}
      onResume={() => setPhase('playing')}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div className="flex-1 flex flex-col items-center justify-between p-5">
        <p className="text-xs font-semibold text-white/80 text-center">{lastMsg}</p>
        <div className="relative w-full max-w-[300px] h-48 rounded-3xl bg-[#070B1A] border border-white/20 overflow-hidden flip-3d-board">
          <div className="absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-0.5 bg-white/15" />
          <div
            className="absolute top-6 -translate-x-1/2 w-9 h-9 rounded-xl bg-sky-400 flip-3d-key flex items-center justify-center text-sm font-black text-[#041C2C]"
            style={{ left: `${posX}%` }}
          >
            ◆
          </div>
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 w-24 h-3.5 rounded-full bg-white/15 overflow-hidden flex items-center justify-center border border-white/20">
            <div className="w-7 h-full bg-amber-400 shadow-[0_0_12px_#FACC15]" />
          </div>
        </div>
        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            drop();
          }}
          onClick={(e) => {
            if (e.detail === 0) drop();
          }}
          className="min-h-[54px] px-10 rounded-full bg-white text-[#0F172A] text-sm font-black flip-3d-key flip-3d-key-light cursor-pointer touch-none"
        >
          DROP PAYLOAD
        </button>
      </div>
    </FlipGameShell>
  );
}

// 3. COLOR LAB RGB MATCHER
function RgbMatcherGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [target, setTarget] = useState<[number, number, number]>([210, 85, 140]);
  const [guess, setGuess] = useState<[number, number, number]>([128, 128, 128]);
  const [round, setRound] = useState(1);

  const rollTarget = () => {
    setTarget([
      Math.floor(20 + Math.random() * 215),
      Math.floor(20 + Math.random() * 215),
      Math.floor(20 + Math.random() * 215),
    ]);
    setGuess([128, 128, 128]);
  };

  const start = () => {
    setScore(0);
    setRound(1);
    rollTarget();
    setPhase('playing');
    playFlipSfx('pop');
  };

  const accuracy = useMemo(() => {
    const d =
      Math.abs(target[0] - guess[0]) +
      Math.abs(target[1] - guess[1]) +
      Math.abs(target[2] - guess[2]);
    return Math.max(0, Math.round(100 - (d / (255 * 3)) * 100));
  }, [target, guess]);

  const lockColor = () => {
    if (phase !== 'playing') return;
    const next = score + accuracy;
    setScore(next);
    if (accuracy >= 88) {
      playFlipSfx('win');
      hapticTap('medium');
    } else {
      playFlipSfx('pop');
    }
    if (round >= 3) {
      const nb = saveFlipGameBest(game.id, next);
      setBest(nb);
      setPhase('over');
      onReward(`Color Lab ${Math.round(next / 3)}% avg`, Math.min(60, Math.round(next / 5)));
    } else {
      setRound((r) => r + 1);
      rollTarget();
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={`Swatch ${round}/3 · ${accuracy}% Match`}
      isActive={isActive}
      onStart={start}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div className="flex-1 flex flex-col justify-between p-4 gap-3">
        <div className="grid grid-cols-2 gap-3 h-28">
          <div
            className="rounded-2xl border border-white/25 flip-3d-board-flat flex items-end p-2.5"
            style={{ backgroundColor: `rgb(${target[0]},${target[1]},${target[2]})` }}
          >
            <span className="text-[11px] font-black px-2 py-0.5 rounded-md bg-black/55 text-white">
              TARGET
            </span>
          </div>
          <div
            className="rounded-2xl border border-white/25 flip-3d-board-flat flex items-end p-2.5"
            style={{ backgroundColor: `rgb(${guess[0]},${guess[1]},${guess[2]})` }}
          >
            <span className="text-[11px] font-black px-2 py-0.5 rounded-md bg-black/55 text-white">
              YOUR MIX
            </span>
          </div>
        </div>

        <div className="space-y-2.5">
          {(['Red', 'Green', 'Blue'] as const).map((label, idx) => (
            <label key={label} className="block space-y-1">
              <div className="flex justify-between text-xs font-bold text-white/80">
                <span>{label}</span>
                <span className="font-mono tabular-nums">{guess[idx]}</span>
              </div>
              <input
                type="range"
                min={0}
                max={255}
                value={guess[idx]}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setGuess((g) => {
                    const n: [number, number, number] = [...g] as [number, number, number];
                    n[idx] = v;
                    return n;
                  });
                }}
                className="w-full accent-[#FF5C35] h-6 cursor-pointer"
              />
            </label>
          ))}
        </div>

        <button
          type="button"
          onClick={lockColor}
          className="min-h-[46px] w-full rounded-full bg-white text-[#0F172A] text-sm font-black cursor-pointer flip-3d-key flip-3d-key-light"
        >
          Lock Match ({accuracy}%)
        </button>
      </div>
    </FlipGameShell>
  );
}

// 4. BLACKJACK 21
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUITS = ['♠', '♥', '♦', '♣'];
function drawCard() {
  return {
    rank: RANKS[Math.floor(Math.random() * RANKS.length)],
    suit: SUITS[Math.floor(Math.random() * SUITS.length)],
  };
}
function handValue(cards: Array<{ rank: string; suit: string }>): number {
  let sum = 0;
  let aces = 0;
  for (const c of cards) {
    if (c.rank === 'A') {
      aces += 1;
      sum += 11;
    } else if (['K', 'Q', 'J'].includes(c.rank)) {
      sum += 10;
    } else {
      sum += Number(c.rank);
    }
  }
  while (sum > 21 && aces > 0) {
    sum -= 10;
    aces -= 1;
  }
  return sum;
}

function BlackjackGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [chips, setChips] = useState(100);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [player, setPlayer] = useState<Array<{ rank: string; suit: string }>>([]);
  const [dealer, setDealer] = useState<Array<{ rank: string; suit: string }>>([]);
  const [msg, setMsg] = useState('Hit or Stand');
  const [roundDone, setRoundDone] = useState(false);

  const dealRound = (currentChips: number) => {
    const p = [drawCard(), drawCard()];
    const d = [drawCard(), drawCard()];
    setPlayer(p);
    setDealer(d);
    setRoundDone(false);
    setMsg('Hit or Stand?');
    playFlipSfx('card');
    if (handValue(p) === 21) {
      const nc = currentChips + 35;
      setChips(nc);
      setBest(saveFlipGameBest(game.id, nc));
      setRoundDone(true);
      setMsg('BLACKJACK! +35 chips');
      playFlipSfx('win');
      onReward('Blackjack 21!', 40);
    }
  };

  const start = () => {
    setChips(100);
    setPhase('playing');
    dealRound(100);
  };

  const hit = () => {
    if (phase !== 'playing' || roundDone) return;
    const next = [...player, drawCard()];
    setPlayer(next);
    playFlipSfx('card');
    hapticTap('light');
    if (handValue(next) > 21) {
      const nc = Math.max(0, chips - 20);
      setChips(nc);
      setRoundDone(true);
      setMsg('Busted over 21 (-20)');
      playFlipSfx('fail');
      if (nc <= 0) {
        setPhase('over');
      }
    }
  };

  const stand = () => {
    if (phase !== 'playing' || roundDone) return;
    const d = [...dealer];
    while (handValue(d) < 17) d.push(drawCard());
    setDealer(d);
    setRoundDone(true);
    const pv = handValue(player);
    const dv = handValue(d);
    if (dv > 21 || pv > dv) {
      const nc = chips + 25;
      setChips(nc);
      setBest(saveFlipGameBest(game.id, nc));
      setMsg(dv > 21 ? 'Dealer busts! +25 chips' : 'You beat dealer! +25 chips');
      playFlipSfx('win');
      hapticTap('medium');
      onReward('Blackjack Win', 30);
    } else if (pv === dv) {
      setMsg('Push — chips returned');
      playFlipSfx('pop');
    } else {
      const nc = Math.max(0, chips - 20);
      setChips(nc);
      setMsg('Dealer wins (-20 chips)');
      playFlipSfx('fail');
      if (nc <= 0) setPhase('over');
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={chips}
      best={best}
      statusText={msg}
      isActive={isActive}
      onStart={start}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div className="flex-1 flex flex-col justify-between p-4 gap-3 bg-gradient-to-b from-[#0A3D26]/85 via-[#0F5132]/75 to-[#062819]/90 border-t border-emerald-400/20">
        <div className="space-y-1.5">
          <p className="text-[11px] font-bold text-white/70 uppercase">
            Dealer {roundDone ? `(${handValue(dealer)})` : ''}
          </p>
          <div className="flex flex-wrap gap-2">
            {dealer.map((c, i) => {
              const hidden = !roundDone && i === 1;
              const isRed = c.suit === '♥' || c.suit === '♦';
              return (
                <div
                  key={i}
                  className={`w-14 h-20 rounded-xl flex flex-col items-center justify-center font-black ${
                    hidden
                      ? 'bg-indigo-900 border-2 border-white/30 text-white flip-3d-key'
                      : `bg-white ${isRed ? 'text-rose-600' : 'text-slate-900'} flip-3d-key flip-3d-key-light`
                  }`}
                >
                  {hidden ? '?' : (
                    <>
                      <span className="text-lg leading-none">{c.rank}</span>
                      <span className="text-sm">{c.suit}</span>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <p className="text-center text-sm font-extrabold text-amber-300">{msg}</p>

        <div className="space-y-2">
          <p className="text-[11px] font-bold text-white/70 uppercase">
            Your Hand ({handValue(player)})
          </p>
          <div className="flex flex-wrap gap-2">
            {player.map((c, i) => {
              const isRed = c.suit === '♥' || c.suit === '♦';
              return (
                <div
                  key={i}
                  className={`w-14 h-20 rounded-xl bg-white flip-3d-key flip-3d-key-light flex flex-col items-center justify-center font-black ${
                    isRed ? 'text-rose-600' : 'text-slate-900'
                  }`}
                >
                  <span className="text-lg leading-none">{c.rank}</span>
                  <span className="text-sm">{c.suit}</span>
                </div>
              );
            })}
          </div>
          <div className="flex gap-2 pt-2">
            {!roundDone ? (
              <>
                <button
                  type="button"
                  onClick={hit}
                  className="flex-1 min-h-[46px] rounded-full bg-white text-[#0F172A] text-sm font-black cursor-pointer flip-3d-key flip-3d-key-light"
                >
                  Hit
                </button>
                <button
                  type="button"
                  onClick={stand}
                  className="flex-1 min-h-[46px] rounded-full bg-[#FF5C35] text-white text-sm font-black cursor-pointer flip-3d-key flip-3d-key-accent"
                >
                  Stand
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => dealRound(chips)}
                className="w-full min-h-[46px] rounded-full bg-white text-[#0F172A] text-sm font-black cursor-pointer flip-3d-key flip-3d-key-light"
              >
                Next Hand
              </button>
            )}
          </div>
        </div>
      </div>
    </FlipGameShell>
  );
}

// 5. RPS BEST OF 5
const RPS_CHOICES = [
  { id: 'rock', emoji: '🪨', label: 'Rock', beats: 'scissors' },
  { id: 'paper', emoji: '📄', label: 'Paper', beats: 'rock' },
  { id: 'scissors', emoji: '✂️', label: 'Scissors', beats: 'paper' },
] as const;

function RpsMindGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [you, setYou] = useState(0);
  const [cpu, setCpu] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [duelText, setDuelText] = useState('First to 3 wins!');
  const [clash, setClash] = useState<{ y: string; c: string } | null>(null);

  const start = () => {
    setYou(0);
    setCpu(0);
    setClash(null);
    setDuelText('Pick your opening throw');
    setPhase('playing');
  };

  const playThrow = (id: 'rock' | 'paper' | 'scissors') => {
    if (phase !== 'playing') return;
    const cpuPick = RPS_CHOICES[Math.floor(Math.random() * 3)];
    const youPick = RPS_CHOICES.find((x) => x.id === id)!;
    setClash({ y: youPick.emoji, c: cpuPick.emoji });
    let ny = you;
    let nc = cpu;
    if (youPick.id === cpuPick.id) {
      setDuelText('Tie round!');
      playFlipSfx('pop');
    } else if (youPick.beats === cpuPick.id) {
      ny += 1;
      setYou(ny);
      setDuelText('You win the clash!');
      playFlipSfx('match');
      hapticTap('medium');
    } else {
      nc += 1;
      setCpu(nc);
      setDuelText('Bot reads you!');
      playFlipSfx('fail');
    }
    if (ny >= 3 || nc >= 3) {
      const score = ny * 50 + (ny >= 3 ? 100 : 0);
      setBest(saveFlipGameBest(game.id, score));
      setPhase('over');
      if (ny >= 3) {
        playFlipSfx('win');
        onReward('RPS Champion!', 45);
      }
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={you * 50}
      best={best}
      statusText={`You ${you} — ${cpu} Bot`}
      isActive={isActive}
      onStart={start}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
      overTitle={you >= 3 ? 'Match Won!' : 'Outread by Bot'}
    >
      <div className="flex-1 flex flex-col items-center justify-between p-5">
        <div className="text-center">
          <p className="text-3xl font-black text-white tabular-nums">
            {you} : {cpu}
          </p>
          <p className="text-xs text-white/75 mt-1">{duelText}</p>
        </div>

        <div className="flex items-center justify-center gap-6 text-6xl min-h-[84px]">
          {clash ? (
            <>
              <motion.span initial={{ scale: 0.6 }} animate={{ scale: 1 }}>{clash.y}</motion.span>
              <span className="text-lg font-black text-white/40">VS</span>
              <motion.span initial={{ scale: 0.6 }} animate={{ scale: 1 }}>{clash.c}</motion.span>
            </>
          ) : (
            <span className="text-sm text-white/50">Waiting for throw...</span>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2.5 w-full max-w-[320px] flip-3d-board p-2.5 rounded-2xl bg-black/35 border border-white/15">
          {RPS_CHOICES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => playThrow(c.id)}
              className="min-h-[68px] rounded-2xl bg-white/12 hover:bg-white/20 border border-white/25 flex flex-col items-center justify-center gap-1 cursor-pointer flip-3d-key"
            >
              <span className="text-2xl">{c.emoji}</span>
              <span className="text-[11px] font-bold text-white">{c.label}</span>
            </button>
          ))}
        </div>
      </div>
    </FlipGameShell>
  );
}

// 6. PUSH LUCK PIG DICE
function PigDiceGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [banked, setBanked] = useState(0);
  const [turnPts, setTurnPts] = useState(0);
  const [turnsLeft, setTurnsLeft] = useState(6);
  const [dieFace, setDieFace] = useState(6);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));

  const start = () => {
    setBanked(0);
    setTurnPts(0);
    setTurnsLeft(6);
    setDieFace(6);
    setPhase('playing');
  };

  const roll = () => {
    if (phase !== 'playing') return;
    const d = 1 + Math.floor(Math.random() * 6);
    setDieFace(d);
    if (d === 1) {
      playFlipSfx('fail');
      hapticTap('medium');
      setTurnPts(0);
      const nl = turnsLeft - 1;
      setTurnsLeft(nl);
      if (nl <= 0) {
        setBest(saveFlipGameBest(game.id, banked));
        setPhase('over');
        if (banked >= 25) onReward(`Pig Dice ${banked}`, Math.min(60, banked));
      }
    } else {
      playFlipSfx('pop');
      hapticTap('light');
      setTurnPts((t) => t + d);
    }
  };

  const bank = () => {
    if (phase !== 'playing' || turnPts === 0) return;
    const total = banked + turnPts;
    setBanked(total);
    setTurnPts(0);
    playFlipSfx('coin');
    hapticTap('medium');
    const nl = turnsLeft - 1;
    setTurnsLeft(nl);
    if (nl <= 0) {
      setBest(saveFlipGameBest(game.id, total));
      setPhase('over');
      onReward(`Pig Dice ${total}!`, Math.min(65, Math.max(15, total)));
    }
  };

  const dieGlyph = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'][dieFace - 1];

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={banked}
      best={best}
      statusText={`Turn pot: +${turnPts} · ${turnsLeft} turns left`}
      isActive={isActive}
      onStart={start}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div className="flex-1 flex flex-col items-center justify-between p-5 text-center">
        <div>
          <p className="text-xs font-semibold text-white/65">
            Roll 2–6 to build pot. Roll 1 and turn pot vanishes!
          </p>
          <p className="font-mono text-2xl font-black text-amber-300 mt-1">
            At Risk: +{turnPts}
          </p>
        </div>

        <motion.div
          key={`${dieFace}-${turnPts}-${turnsLeft}`}
          initial={{ scale: 0.72, rotate: -18 }}
          animate={{ scale: 1, rotate: 0 }}
          className={`w-28 h-28 rounded-3xl flip-3d-key flip-3d-key-light bg-white flex items-center justify-center text-7xl leading-none select-none ${dieFace === 1 ? 'text-rose-500' : 'text-[#0F172A]'}`}
        >
          {dieGlyph}
        </motion.div>

        <div className="flex gap-2.5 w-full max-w-[300px]">
          <button
            type="button"
            onClick={roll}
            className="flex-1 min-h-[48px] rounded-full bg-white text-[#0F172A] text-sm font-black cursor-pointer flip-3d-key flip-3d-key-light"
          >
            Roll Die
          </button>
          <button
            type="button"
            onClick={bank}
            disabled={turnPts === 0}
            className="flex-1 min-h-[48px] rounded-full bg-[#FF5C35] disabled:opacity-40 text-white text-sm font-black cursor-pointer flip-3d-key flip-3d-key-accent"
          >
            Bank +{turnPts}
          </button>
        </div>
      </div>
    </FlipGameShell>
  );
}

// 7. PRESSURE BALLOON PUMP
function BalloonPumpGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [banked, setBanked] = useState(0);
  const [pumps, setPumps] = useState(0);
  const [burstAt, setBurstAt] = useState(8);
  const [popped, setPopped] = useState(false);
  const [round, setRound] = useState(1);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const popTimerRef = useRef<number | null>(null);

  const clearPopTimer = useCallback(() => {
    if (popTimerRef.current !== null) {
      window.clearTimeout(popTimerRef.current);
      popTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearPopTimer, [clearPopTimer]);

  const newBalloon = () => {
    setPumps(0);
    setPopped(false);
    setBurstAt(4 + Math.floor(Math.random() * 10));
  };

  const start = () => {
    clearPopTimer();
    setBanked(0);
    setRound(1);
    newBalloon();
    setPhase('playing');
  };

  const pump = () => {
    if (phase !== 'playing' || popped) return;
    const next = pumps + 1;
    if (next >= burstAt) {
      setPopped(true);
      playFlipSfx('boom');
      hapticTap('medium');
      clearPopTimer();
      popTimerRef.current = window.setTimeout(() => {
        popTimerRef.current = null;
        if (round >= 4) {
          setBest(saveFlipGameBest(game.id, banked));
          setPhase('over');
          if (banked > 0) onReward(`Balloon ${banked} pts`, Math.min(60, 15 + Math.floor(banked / 8)));
        } else {
          setRound((r) => r + 1);
          newBalloon();
        }
      }, 650);
    } else {
      setPumps(next);
      playFlipSfx('stack', next);
      hapticTap('light');
    }
  };

  const cashOut = () => {
    if (phase !== 'playing' || pumps === 0 || popped) return;
    const earn = pumps * 15;
    const total = banked + earn;
    setBanked(total);
    playFlipSfx('coin');
    hapticTap('medium');
    if (round >= 4) {
      setBest(saveFlipGameBest(game.id, total));
      setPhase('over');
      onReward(`Pressure Pro ${total}!`, Math.min(70, 15 + Math.floor(total / 8)));
    } else {
      setRound((r) => r + 1);
      newBalloon();
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={banked}
      best={best}
      statusText={`Balloon ${round}/4 · Value +${pumps * 15}`}
      isActive={isActive}
      onStart={start}
      onExit={() => {
        clearPopTimer();
        setPhase('idle');
      }}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div className="flex-1 flex flex-col items-center justify-between p-5">
        <p className="font-mono text-lg font-black text-amber-300">
          {popped ? '💥 POPPED!' : `Pot: +${pumps * 15} pts`}
        </p>

        <motion.div
          animate={{ scale: popped ? 1.6 : 0.75 + pumps * 0.1, opacity: popped ? 0 : 1 }}
          transition={{ type: 'spring', stiffness: 420, damping: 20 }}
          className="w-28 h-32 rounded-full bg-rose-500 flip-3d-sphere border-2 border-white/35 flex items-center justify-center text-2xl font-black text-white shadow-[0_18px_36px_rgba(244,63,94,0.45)]"
        >
          +{pumps * 15}
        </motion.div>

        <div className="flex gap-2.5 w-full max-w-[300px]">
          <button
            type="button"
            onClick={pump}
            disabled={popped}
            className="flex-1 min-h-[48px] rounded-full bg-white text-[#0F172A] text-sm font-black cursor-pointer flip-3d-key flip-3d-key-light"
          >
            Pump Air
          </button>
          <button
            type="button"
            onClick={cashOut}
            disabled={pumps === 0 || popped}
            className="flex-1 min-h-[48px] rounded-full bg-emerald-500 disabled:opacity-40 text-[#052E16] text-sm font-black cursor-pointer flip-3d-key"
          >
            Bank +{pumps * 15}
          </button>
        </div>
      </div>
    </FlipGameShell>
  );
}
