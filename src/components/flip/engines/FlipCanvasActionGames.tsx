import { useCallback, useEffect, useRef, useState } from 'react';
import { playFlipSfx } from '../../../lib/flipAudio';
import { getOptimalGameDpr, observeCanvasSize } from '../../../lib/flipCanvasCache';
import { hapticTap } from '../../../lib/haptics';
import type { ChaosCardCommonProps } from '../FlipChaosCards';
import { saveFlipGameBest, getFlipGameBest, type FlipGameDef } from '../flipGameCatalog';
import { FlipGameShell, type ShellPhase } from '../FlipGameShell';

interface CanvasGameProps extends ChaosCardCommonProps {
  game: FlipGameDef;
}

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}

function setupHiDpiCanvas(canvas: HTMLCanvasElement, w: number, h: number, dpr: number) {
  const pw = Math.max(1, Math.round(w * dpr));
  const ph = Math.max(1, Math.round(h * dpr));
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

// ============================================================================
// SUB-ENGINE A: PADDLE, BRICKS, PONG & AIR HOCKEY
// ============================================================================
function PaddleBrickCanvas({ game, isActive, onReward, onNextCard, onGameActiveChange }: CanvasGameProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [statusText, setStatusText] = useState('');
  const [runId, setRunId] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const phaseRef = useRef<ShellPhase>('idle');
  const pointerNormRef = useRef({ x: 0.5, y: 0.85, active: false });
  const keysRef = useRef<{ left: boolean; right: boolean }>({ left: false, right: false });

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  const finishGame = useCallback(
    (finalScore: number, label: string) => {
      phaseRef.current = 'over';
      setPhase('over');
      setScore(finalScore);
      const nextBest = saveFlipGameBest(game.id, finalScore);
      setBest(nextBest);
      playFlipSfx(finalScore >= 40 ? 'win' : 'fail');
      hapticTap(finalScore >= 40 ? 'success' : 'light');
      onReward(`${game.title}: ${label}`, Math.min(80, Math.max(15, Math.round(finalScore * 0.6))));
    },
    [game.id, game.title, onReward],
  );

  const startGame = () => {
    hapticTap('medium');
    playFlipSfx('pop');
    setScore(0);
    setStatusText(game.variant === 'air_hockey_ai' ? 'First to 5 goals' : 'Keep the ball alive');
    phaseRef.current = 'playing';
    setPhase('playing');
    setRunId((n) => n + 1);
  };

  useEffect(() => {
    if (!isActive && phaseRef.current === 'playing') {
      phaseRef.current = 'paused';
      setPhase('paused');
    }
  }, [isActive]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keysRef.current.left = true;
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keysRef.current.right = true;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keysRef.current.left = false;
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keysRef.current.right = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const sizeObs = observeCanvasSize(canvas, 260, 320);
    const dpr = getOptimalGameDpr();

    interface Brick {
      x: number;
      y: number;
      w: number;
      h: number;
      hp: number;
      color: string;
    }

    const variant = game.variant;
    const bricks: Brick[] = [];
    const buildBricks = (w: number, wave: number) => {
      bricks.length = 0;
      const cols = 7;
      const pad = 6;
      const bw = (w - pad * (cols + 1)) / cols;
      const rows = variant === 'meteor_bricks' ? 4 : 5;
      const palette = ['#FF5C35', '#F59E0B', '#22C55E', '#38BDF8', '#A855F7'];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          bricks.push({
            x: pad + c * (bw + pad),
            y: 36 + r * 22,
            w: bw,
            h: 16,
            hp: variant === 'meteor_bricks' && r === 0 && wave > 1 ? 2 : 1,
            color: palette[(r + wave) % palette.length],
          });
        }
      }
    };

    const initSize = sizeObs.getSize();
    if (variant === 'neon_breakout' || variant === 'meteor_bricks') {
      buildBricks(initSize.width, 0);
    }

    let paddleX = 0.5;
    let playerY = 0.86;
    let aiX = 0.5;
    let aiY = 0.14;
    let ballX = initSize.width * 0.5;
    let ballY = variant === 'air_hockey_ai' ? initSize.height * 0.5 : initSize.height * 0.68;
    let vx = 185 * (Math.random() > 0.5 ? 1 : -1);
    let vy = variant === 'air_hockey_ai' ? 210 : -245;
    let localScore = 0;
    let wave = 1;
    let myGoals = 0;
    let aiGoals = 0;
    let lives = variant === 'cyber_pong' ? 1 : 3;
    let targetX = initSize.width * 0.5;
    let volleyCount = 0;

    let raf = 0;
    let lastTs = performance.now();

    const loop = (now: number) => {
      const dt = Math.min(0.032, (now - lastTs) / 1000);
      lastTs = now;
      const { width: w, height: h } = sizeObs.getSize();
      const ctx = setupHiDpiCanvas(canvas, w, h, dpr);
      if (!ctx) return;

      // Subtle arena background
      ctx.fillStyle = '#070B18';
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 1;
      for (let gx = 0; gx < w; gx += 32) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }

      if (phaseRef.current === 'playing') {
        if (keysRef.current.left) paddleX = clamp(paddleX - dt * 1.15, 0.08, 0.92);
        if (keysRef.current.right) paddleX = clamp(paddleX + dt * 1.15, 0.08, 0.92);
        if (pointerNormRef.current.active) {
          paddleX = clamp(pointerNormRef.current.x, 0.08, 0.92);
          if (variant === 'air_hockey_ai') {
            playerY = clamp(pointerNormRef.current.y, 0.55, 0.92);
          }
        }

        ballX += vx * dt;
        ballY += vy * dt;

        if (variant === 'air_hockey_ai') {
          const goalW = w * 0.36;
          const goalLeft = (w - goalW) * 0.5;
          const goalRight = goalLeft + goalW;
          const puckR = 11;

          // Side wall bounces
          if (ballX < puckR) {
            ballX = puckR;
            vx = Math.abs(vx);
            playFlipSfx('paddle');
          } else if (ballX > w - puckR) {
            ballX = w - puckR;
            vx = -Math.abs(vx);
            playFlipSfx('paddle');
          }

          // Top wall / AI goal
          if (ballY < puckR) {
            if (ballX > goalLeft && ballX < goalRight) {
              myGoals += 1;
              localScore += 30;
              setScore(localScore);
              setStatusText(`You ${myGoals} - ${aiGoals} AI`);
              playFlipSfx('levelup');
              hapticTap('medium');
              if (myGoals >= 5) {
                finishGame(localScore + 50, `Victory ${myGoals}-${aiGoals}`);
              } else {
                ballX = w * 0.5;
                ballY = h * 0.45;
                vx = (Math.random() > 0.5 ? 1 : -1) * 165;
                vy = 185;
              }
            } else {
              ballY = puckR;
              vy = Math.abs(vy);
              playFlipSfx('paddle');
            }
          }

          // Bottom wall / Player goal
          if (ballY > h - puckR) {
            if (ballX > goalLeft && ballX < goalRight) {
              aiGoals += 1;
              setStatusText(`You ${myGoals} - ${aiGoals} AI`);
              playFlipSfx('fail');
              hapticTap('medium');
              if (aiGoals >= 5) {
                finishGame(localScore, `Final ${myGoals}-${aiGoals}`);
              } else {
                ballX = w * 0.5;
                ballY = h * 0.55;
                vx = (Math.random() > 0.5 ? 1 : -1) * 165;
                vy = -185;
              }
            } else {
              ballY = h - puckR;
              vy = -Math.abs(vy);
              playFlipSfx('paddle');
            }
          }

          // AI striker tracks puck when on top half
          const aiTargetX = ballY < h * 0.55 ? ballX / w : 0.5;
          aiX += clamp(aiTargetX - aiX, -dt * 0.78, dt * 0.78);
          aiX = clamp(aiX, 0.14, 0.86);

          const collideMallet = (mx: number, my: number, isPlayer: boolean) => {
            const dx = ballX - mx;
            const dy = ballY - my;
            const dist = Math.hypot(dx, dy);
            const minD = 29;
            if (dist > 0 && dist < minD) {
              const nx = dx / dist;
              const ny = dy / dist;
              ballX = mx + nx * minD;
              ballY = my + ny * minD;
              const spd = clamp(Math.hypot(vx, vy) * 1.04, 240, 440);
              vx = nx * spd;
              vy = ny * spd;
              if (isPlayer) {
                localScore += 3;
                setScore(localScore);
              }
              playFlipSfx('paddle');
              hapticTap('light');
            }
          };

          collideMallet(paddleX * w, playerY * h, true);
          collideMallet(aiX * w, aiY * h, false);
        } else {
          // Breakout / Meteor Bricks / Cyber Pong
          const pw = clamp(w * 0.28, 72, 112);
          const ph = 13;
          const px = clamp(paddleX * w - pw * 0.5, 6, w - pw - 6);
          const py = h - 34;
          const r = 8;

          if (ballX < r) {
            ballX = r;
            vx = Math.abs(vx);
            playFlipSfx('paddle');
          } else if (ballX > w - r) {
            ballX = w - r;
            vx = -Math.abs(vx);
            playFlipSfx('paddle');
          }

          if (ballY < r) {
            ballY = r;
            vy = Math.abs(vy);
            if (variant === 'cyber_pong') {
              const hitBonus = Math.abs(ballX - targetX) < 34 ? 10 : 5;
              localScore += hitBonus;
              setScore(localScore);
              setStatusText(hitBonus === 10 ? 'Bullseye Wall +10!' : 'Rally +5');
              targetX = clamp(40 + Math.random() * (w - 80), 40, w - 40);
              vx *= 1.035;
              vy *= 1.035;
              playFlipSfx(hitBonus === 10 ? 'coin' : 'paddle');
            } else {
              playFlipSfx('paddle');
            }
          }

          // Paddle hit
          if (vy > 0 && ballY + r >= py && ballY - r <= py + ph && ballX >= px - r && ballX <= px + pw + r) {
            const rel = clamp((ballX - (px + pw * 0.5)) / (pw * 0.5), -1, 1);
            const speed = clamp(Math.hypot(vx, vy) * 1.015, 255, 480);
            const angle = rel * 1.08;
            vx = Math.sin(angle) * speed;
            vy = -Math.cos(angle) * speed;
            ballY = py - r;
            volleyCount += 1;
            playFlipSfx('paddle');
            hapticTap('light');

            if (variant === 'meteor_bricks' && volleyCount % 4 === 0) {
              for (const b of bricks) {
                b.y += 14;
                if (b.y + b.h >= py - 6) {
                  finishGame(localScore, 'Bricks reached defense line');
                  break;
                }
              }
            }
          }

          // Brick hits
          if (variant === 'neon_breakout' || variant === 'meteor_bricks') {
            for (let i = bricks.length - 1; i >= 0; i--) {
              const b = bricks[i];
              if (
                ballX + r > b.x &&
                ballX - r < b.x + b.w &&
                ballY + r > b.y &&
                ballY - r < b.y + b.h
              ) {
                const overlapX = Math.min(ballX + r - b.x, b.x + b.w - (ballX - r));
                const overlapY = Math.min(ballY + r - b.y, b.y + b.h - (ballY - r));
                if (overlapX < overlapY) vx = -vx;
                else vy = -vy;

                b.hp -= 1;
                if (b.hp <= 0) {
                  bricks.splice(i, 1);
                  localScore += 10;
                  setScore(localScore);
                } else {
                  localScore += 4;
                  setScore(localScore);
                }
                playFlipSfx('coin');
                hapticTap('light');
                break;
              }
            }
            if (bricks.length === 0) {
              wave += 1;
              localScore += 40;
              setScore(localScore);
              setStatusText(`Wave ${wave}!`);
              playFlipSfx('levelup');
              buildBricks(w, wave);
              vy = -Math.abs(vy) * 1.05;
            }
          }

          // Bottom miss
          if (ballY > h + 16) {
            lives -= 1;
            if (lives <= 0) {
              finishGame(localScore, variant === 'cyber_pong' ? 'Missed return' : 'Out of balls');
            } else {
              setStatusText(`${lives} ball${lives === 1 ? '' : 's'} left`);
              playFlipSfx('fail');
              ballX = w * 0.5;
              ballY = h * 0.65;
              vx = 185 * (Math.random() > 0.5 ? 1 : -1);
              vy = -245;
            }
          }
        }
      }

      // Draw scene
      if (variant === 'air_hockey_ai') {
        const goalW = w * 0.36;
        const goalLeft = (w - goalW) * 0.5;
        ctx.strokeStyle = 'rgba(255,255,255,0.16)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, h * 0.5);
        ctx.lineTo(w, h * 0.5);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(w * 0.5, h * 0.5, 42, 0, Math.PI * 2);
        ctx.stroke();

        // Goals
        ctx.fillStyle = '#EC4899';
        ctx.fillRect(goalLeft, 0, goalW, 5);
        ctx.fillStyle = '#38BDF8';
        ctx.fillRect(goalLeft, h - 5, goalW, 5);

        // AI striker
        ctx.fillStyle = '#EC4899';
        ctx.beginPath();
        ctx.arc(aiX * w, aiY * h, 18, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0F172A';
        ctx.beginPath();
        ctx.arc(aiX * w, aiY * h, 7, 0, Math.PI * 2);
        ctx.fill();

        // Player striker
        ctx.fillStyle = '#38BDF8';
        ctx.beginPath();
        ctx.arc(paddleX * w, playerY * h, 18, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0F172A';
        ctx.beginPath();
        ctx.arc(paddleX * w, playerY * h, 7, 0, Math.PI * 2);
        ctx.fill();

        // Puck
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(ballX, ballY, 11, 0, Math.PI * 2);
        ctx.fill();
      } else {
        if (variant === 'cyber_pong') {
          ctx.fillStyle = '#22C55E';
          ctx.fillRect(targetX - 30, 0, 60, 8);
        }

        for (const b of bricks) {
          ctx.fillStyle = b.color;
          ctx.beginPath();
          ctx.roundRect(b.x, b.y, b.w, b.h, 4);
          ctx.fill();
          if (b.hp > 1) {
            ctx.strokeStyle = '#FFFFFF';
            ctx.lineWidth = 1.5;
            ctx.stroke();
          }
        }

        const pw = clamp(w * 0.28, 72, 112);
        const px = clamp(paddleX * w - pw * 0.5, 6, w - pw - 6);
        const py = h - 34;
        ctx.fillStyle = game.accent;
        ctx.beginPath();
        ctx.roundRect(px, py, pw, 13, 6);
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(ballX, ballY, 8, 0, Math.PI * 2);
        ctx.fill();

        if (lives > 1) {
          for (let l = 0; l < lives; l++) {
            ctx.fillStyle = 'rgba(255,255,255,0.45)';
            ctx.beginPath();
            ctx.arc(16 + l * 14, h - 12, 4, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      raf = requestAnimationFrame(loop);
    };

    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      sizeObs.disconnect();
    };
  }, [finishGame, game.accent, game.variant, runId]);

  const updatePointer = (clientX: number, clientY: number) => {
    const c = canvasRef.current;
    if (!c) return;
    const rect = c.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    pointerNormRef.current = {
      x: (clientX - rect.left) / rect.width,
      y: (clientY - rect.top) / rect.height,
      active: true,
    };
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={statusText}
      isActive={isActive}
      onStart={startGame}
      onPause={() => {
        phaseRef.current = 'paused';
        setPhase('paused');
      }}
      onResume={() => {
        phaseRef.current = 'playing';
        setPhase('playing');
      }}
      onExit={() => {
        phaseRef.current = 'idle';
        setPhase('idle');
      }}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div
        className="relative flex-1 min-h-0 touch-none"
        onPointerDown={(e) => updatePointer(e.clientX, e.clientY)}
        onPointerMove={(e) => {
          if (e.buttons > 0 || e.pointerType === 'touch') {
            updatePointer(e.clientX, e.clientY);
          }
        }}
        onPointerUp={() => {
          pointerNormRef.current.active = false;
        }}
      >
        <canvas ref={canvasRef} className="w-full h-full block" />
      </div>
    </FlipGameShell>
  );
}

// ============================================================================
// SUB-ENGINE B: SPACE SHOOTERS, DODGERS, CATCHER & HYPER SLICER
// ============================================================================
function SpaceDodgeSliceCanvas({ game, isActive, onReward, onNextCard, onGameActiveChange }: CanvasGameProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [statusText, setStatusText] = useState('');
  const [runId, setRunId] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const phaseRef = useRef<ShellPhase>('idle');
  const pointerRef = useRef({ x: 0.5, y: 0.8, down: false, vx: 0, prevX: 0.5, prevY: 0.8 });
  const sliceTrailRef = useRef<Array<{ x: number; y: number; t: number }>>([]);
  const keysRef = useRef<{ left: boolean; right: boolean }>({ left: false, right: false });

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  const finishGame = useCallback(
    (finalScore: number, reason: string) => {
      phaseRef.current = 'over';
      setPhase('over');
      setScore(finalScore);
      const nextBest = saveFlipGameBest(game.id, finalScore);
      setBest(nextBest);
      playFlipSfx(finalScore >= 40 ? 'win' : 'fail');
      hapticTap(finalScore >= 40 ? 'success' : 'medium');
      onReward(`${game.title}: ${reason}`, Math.min(80, Math.max(15, Math.round(finalScore * 0.6))));
    },
    [game.id, game.title, onReward],
  );

  const startGame = () => {
    hapticTap('medium');
    playFlipSfx('pop');
    setScore(0);
    setStatusText(
      game.variant === 'fruit_blade'
        ? 'Swipe orbs — skip red bombs'
        : game.variant === 'orbital_defense'
          ? 'Aim 360° turret at drones'
          : 'Drag to steer & survive',
    );
    phaseRef.current = 'playing';
    setPhase('playing');
    setRunId((n) => n + 1);
  };

  useEffect(() => {
    if (!isActive && phaseRef.current === 'playing') {
      phaseRef.current = 'paused';
      setPhase('paused');
    }
  }, [isActive]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a') keysRef.current.left = true;
      if (e.key === 'ArrowRight' || e.key === 'd') keysRef.current.right = true;
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a') keysRef.current.left = false;
      if (e.key === 'ArrowRight' || e.key === 'd') keysRef.current.right = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const sizeObs = observeCanvasSize(canvas, 260, 320);
    const dpr = getOptimalGameDpr();
    const variant = game.variant;

    interface Entity {
      x: number;
      y: number;
      vx: number;
      vy: number;
      r: number;
      hp: number;
      kind: 'good' | 'bad' | 'bonus';
      color: string;
    }
    interface Bullet {
      x: number;
      y: number;
      vx: number;
      vy: number;
    }

    const entities: Entity[] = [];
    const bullets: Bullet[] = [];
    let playerX = 0.5;
    let turretAngle = -Math.PI / 2;
    let shootTimer = 0;
    let spawnTimer = 0;
    let survivalClock = 0;
    let localScore = 0;
    let lives = 3;
    let raf = 0;
    let lastTs = performance.now();

    const loop = (now: number) => {
      const dt = Math.min(0.032, (now - lastTs) / 1000);
      lastTs = now;
      const { width: w, height: h } = sizeObs.getSize();
      const ctx = setupHiDpiCanvas(canvas, w, h, dpr);
      if (!ctx) return;

      ctx.fillStyle = '#060917';
      ctx.fillRect(0, 0, w, h);

      // Subtle starfield
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      for (let s = 0; s < 18; s++) {
        const sx = ((s * 73) % 100) * 0.01 * w;
        const sy = (((s * 41 + Math.floor(now * 0.02)) % 100) * 0.01) * h;
        ctx.fillRect(sx, sy, 2, 2);
      }

      if (phaseRef.current === 'playing') {
        survivalClock += dt;
        const difficulty = 1 + Math.min(2.2, survivalClock * 0.035);

        if (keysRef.current.left) {
          playerX = clamp(playerX - dt * 0.9, 0.08, 0.92);
          turretAngle -= dt * 3.4;
        }
        if (keysRef.current.right) {
          playerX = clamp(playerX + dt * 0.9, 0.08, 0.92);
          turretAngle += dt * 3.4;
        }
        if (pointerRef.current.down) {
          if (variant === 'orbital_defense') {
            turretAngle = Math.atan2(
              pointerRef.current.y * h - h * 0.5,
              pointerRef.current.x * w - w * 0.5,
            );
          } else {
            playerX = clamp(pointerRef.current.x, 0.08, 0.92);
          }
        }

        // Auto-shooting for shooter modes
        if (variant === 'star_blaster' || variant === 'asteroid_belt' || variant === 'orbital_defense') {
          shootTimer += dt;
          const fireRate = variant === 'orbital_defense' ? 0.19 : 0.22;
          if (shootTimer >= fireRate) {
            shootTimer = 0;
            if (variant === 'orbital_defense') {
              bullets.push({
                x: w * 0.5 + Math.cos(turretAngle) * 18,
                y: h * 0.5 + Math.sin(turretAngle) * 18,
                vx: Math.cos(turretAngle) * 440,
                vy: Math.sin(turretAngle) * 440,
              });
            } else {
              bullets.push({ x: playerX * w, y: h - 54, vx: 0, vy: -460 });
            }
          }
        }

        // Spawn entities
        spawnTimer += dt;
        const spawnInterval =
          variant === 'fruit_blade'
            ? clamp(0.95 / difficulty, 0.42, 1.0)
            : clamp(0.78 / difficulty, 0.28, 0.85);

        if (spawnTimer >= spawnInterval) {
          spawnTimer = 0;
          if (variant === 'orbital_defense') {
            const ang = Math.random() * Math.PI * 2;
            const rad = Math.max(w, h) * 0.62;
            const sx = w * 0.5 + Math.cos(ang) * rad;
            const sy = h * 0.5 + Math.sin(ang) * rad;
            const spd = (75 + Math.random() * 45) * difficulty;
            entities.push({
              x: sx,
              y: sy,
              vx: -Math.cos(ang) * spd,
              vy: -Math.sin(ang) * spd,
              r: 14,
              hp: 1,
              kind: 'bad',
              color: '#06B6D4',
            });
          } else if (variant === 'fruit_blade') {
            const isBomb = Math.random() < 0.22;
            const colors = ['#F59E0B', '#22C55E', '#38BDF8', '#EC4899'];
            entities.push({
              x: 40 + Math.random() * (w - 80),
              y: h + 18,
              vx: (Math.random() - 0.5) * 130,
              vy: -(390 + Math.random() * 110),
              r: isBomb ? 17 : 20,
              hp: 1,
              kind: isBomb ? 'bad' : 'good',
              color: isBomb ? '#EF4444' : colors[Math.floor(Math.random() * colors.length)],
            });
          } else if (variant === 'cyber_catcher') {
            const isBomb = Math.random() < 0.26;
            const isBonus = !isBomb && Math.random() < 0.18;
            entities.push({
              x: 24 + Math.random() * (w - 48),
              y: -16,
              vx: 0,
              vy: (165 + Math.random() * 90) * difficulty,
              r: isBonus ? 11 : 14,
              hp: 1,
              kind: isBomb ? 'bad' : isBonus ? 'bonus' : 'good',
              color: isBomb ? '#EF4444' : isBonus ? '#FACC15' : '#10B981',
            });
          } else if (variant === 'meteor_rain') {
            const isShield = Math.random() < 0.14;
            entities.push({
              x: 20 + Math.random() * (w - 40),
              y: -18,
              vx: (Math.random() - 0.5) * 40,
              vy: (190 + Math.random() * 115) * difficulty,
              r: isShield ? 11 : 14 + Math.random() * 8,
              hp: 1,
              kind: isShield ? 'good' : 'bad',
              color: isShield ? '#38BDF8' : '#EF4444',
            });
          } else {
            // star_blaster or asteroid_belt
            const tough = variant === 'asteroid_belt' && Math.random() < 0.35;
            entities.push({
              x: 24 + Math.random() * (w - 48),
              y: -20,
              vx: (Math.random() - 0.5) * 55,
              vy: (95 + Math.random() * 75) * difficulty,
              r: tough ? 21 : 15,
              hp: tough ? 2 : 1,
              kind: 'bad',
              color: variant === 'star_blaster' ? '#818CF8' : '#FB923C',
            });
          }
        }

        // Update bullets
        for (let i = bullets.length - 1; i >= 0; i--) {
          const b = bullets[i];
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          if (b.x < -20 || b.x > w + 20 || b.y < -20 || b.y > h + 20) {
            bullets.splice(i, 1);
          }
        }

        // Update entities & collisions
        const px = playerX * w;
        const py = variant === 'orbital_defense' ? h * 0.5 : h - 38;
        const recentTrail = sliceTrailRef.current.filter((pt) => now - pt.t < 130);
        sliceTrailRef.current = recentTrail;

        for (let i = entities.length - 1; i >= 0; i--) {
          const e = entities[i];
          e.x += e.vx * dt;
          e.y += e.vy * dt;
          if (variant === 'fruit_blade') {
            e.vy += 420 * dt;
          }

          // Bullet collision
          let killed = false;
          for (let bi = bullets.length - 1; bi >= 0; bi--) {
            const b = bullets[bi];
            if (Math.hypot(b.x - e.x, b.y - e.y) < e.r + 5) {
              bullets.splice(bi, 1);
              e.hp -= 1;
              if (e.hp <= 0) {
                entities.splice(i, 1);
                localScore += 10;
                setScore(localScore);
                playFlipSfx('coin');
                killed = true;
              }
              break;
            }
          }
          if (killed) continue;

          // Slicer blade collision
          if (variant === 'fruit_blade' && recentTrail.length > 0) {
            const hit = recentTrail.some((pt) => Math.hypot(pt.x - e.x, pt.y - e.y) <= e.r + 14);
            if (hit) {
              entities.splice(i, 1);
              if (e.kind === 'bad') {
                playFlipSfx('fail');
                finishGame(localScore, 'Sliced a red bomb!');
                break;
              } else {
                localScore += 12;
                setScore(localScore);
                playFlipSfx('coin');
                hapticTap('light');
                continue;
              }
            }
          }

          // Player / Basket / Center collision
          if (variant !== 'fruit_blade') {
            const hitRadius = variant === 'cyber_catcher' ? 30 : 20;
            if (Math.hypot(px - e.x, py - e.y) < e.r + hitRadius) {
              entities.splice(i, 1);
              if (e.kind === 'good' || e.kind === 'bonus') {
                localScore += e.kind === 'bonus' ? 25 : 10;
                setScore(localScore);
                playFlipSfx(e.kind === 'bonus' ? 'levelup' : 'coin');
                hapticTap('light');
              } else {
                lives -= 1;
                playFlipSfx('fail');
                hapticTap('medium');
                setStatusText(`${lives} shield${lives === 1 ? '' : 's'} left`);
                if (lives <= 0) {
                  finishGame(localScore, 'Shields depleted');
                  break;
                }
              }
              continue;
            }
          }

          // Escaped offscreen
          if (e.y > h + 40) {
            entities.splice(i, 1);
            if (variant === 'meteor_rain') {
              localScore += 2;
              setScore(localScore);
            } else if (variant === 'cyber_catcher' && e.kind === 'good') {
              lives -= 1;
              setStatusText(`${lives} heart${lives === 1 ? '' : 's'} left`);
              if (lives <= 0) {
                finishGame(localScore, 'Too many cores missed');
                break;
              }
            }
          }
        }
      }

      // Draw bullets
      ctx.fillStyle = '#38BDF8';
      for (const b of bullets) {
        ctx.beginPath();
        ctx.arc(b.x, b.y, 4, 0, Math.PI * 2);
        ctx.fill();
      }

      // Draw entities
      for (const e of entities) {
        ctx.fillStyle = e.color;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
        ctx.fill();
        if (e.kind === 'bad' && (variant === 'fruit_blade' || variant === 'cyber_catcher')) {
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(e.x - 5, e.y - 5);
          ctx.lineTo(e.x + 5, e.y + 5);
          ctx.moveTo(e.x + 5, e.y - 5);
          ctx.lineTo(e.x - 5, e.y + 5);
          ctx.stroke();
        }
      }

      // Draw slice trail
      if (variant === 'fruit_blade' && sliceTrailRef.current.length > 1) {
        ctx.strokeStyle = '#FACC15';
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        sliceTrailRef.current.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.stroke();
      }

      // Draw player ship/turret/basket
      if (variant === 'orbital_defense') {
        ctx.save();
        ctx.translate(w * 0.5, h * 0.5);
        ctx.rotate(turretAngle);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, -4, 24, 8);
        ctx.restore();
        ctx.fillStyle = game.accent;
        ctx.beginPath();
        ctx.arc(w * 0.5, h * 0.5, 16, 0, Math.PI * 2);
        ctx.fill();
      } else if (variant === 'cyber_catcher') {
        ctx.fillStyle = game.accent;
        ctx.beginPath();
        ctx.roundRect(playerX * w - 34, h - 42, 68, 16, 8);
        ctx.fill();
      } else if (variant !== 'fruit_blade') {
        const px = playerX * w;
        const py = h - 38;
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.moveTo(px, py - 18);
        ctx.lineTo(px + 15, py + 12);
        ctx.lineTo(px, py + 6);
        ctx.lineTo(px - 15, py + 12);
        ctx.closePath();
        ctx.fill();
      }

      // Lives pips
      for (let l = 0; l < lives; l++) {
        ctx.fillStyle = '#FF5C35';
        ctx.beginPath();
        ctx.arc(18 + l * 16, h - 14, 5, 0, Math.PI * 2);
        ctx.fill();
      }

      raf = requestAnimationFrame(loop);
    };

    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      sizeObs.disconnect();
    };
  }, [finishGame, game.accent, game.variant, runId]);

  const handlePointer = (clientX: number, clientY: number, down: boolean) => {
    const c = canvasRef.current;
    if (!c) return;
    const r = c.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    const nx = (clientX - r.left) / r.width;
    const ny = (clientY - r.top) / r.height;
    pointerRef.current.x = nx;
    pointerRef.current.y = ny;
    pointerRef.current.down = down;
    if (down && game.variant === 'fruit_blade') {
      sliceTrailRef.current.push({ x: clientX - r.left, y: clientY - r.top, t: performance.now() });
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={statusText}
      isActive={isActive}
      onStart={startGame}
      onPause={() => {
        phaseRef.current = 'paused';
        setPhase('paused');
      }}
      onResume={() => {
        phaseRef.current = 'playing';
        setPhase('playing');
      }}
      onExit={() => {
        phaseRef.current = 'idle';
        setPhase('idle');
      }}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div
        className="relative flex-1 min-h-0 touch-none"
        onPointerDown={(e) => handlePointer(e.clientX, e.clientY, true)}
        onPointerMove={(e) => {
          if (e.buttons > 0 || e.pointerType === 'touch') {
            handlePointer(e.clientX, e.clientY, true);
          }
        }}
        onPointerUp={() => {
          pointerRef.current.down = false;
        }}
      >
        <canvas ref={canvasRef} className="w-full h-full block" />
      </div>
    </FlipGameShell>
  );
}

// ============================================================================
// SUB-ENGINE C: RUNNERS, TUNNELS, ORBITERS & HOPPERS
// ============================================================================
function RunnerPortalCanvas({ game, isActive, onReward, onNextCard, onGameActiveChange }: CanvasGameProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [statusText, setStatusText] = useState('');
  const [runId, setRunId] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const phaseRef = useRef<ShellPhase>('idle');
  const actionRef = useRef({
    holding: false,
    tapped: false,
    left: false,
    right: false,
    pointerX: 0.5,
    pointerActive: false,
  });

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  const finishGame = useCallback(
    (finalScore: number, reason: string) => {
      phaseRef.current = 'over';
      setPhase('over');
      setScore(finalScore);
      const nextBest = saveFlipGameBest(game.id, finalScore);
      setBest(nextBest);
      playFlipSfx(finalScore >= 30 ? 'win' : 'fail');
      hapticTap(finalScore >= 30 ? 'success' : 'medium');
      onReward(`${game.title}: ${reason}`, Math.min(80, Math.max(15, Math.round(finalScore * 0.7))));
    },
    [game.id, game.title, onReward],
  );

  const startGame = () => {
    hapticTap('medium');
    playFlipSfx('pop');
    setScore(0);
    setStatusText(game.tagline);
    phaseRef.current = 'playing';
    setPhase('playing');
    setRunId((n) => n + 1);
  };

  useEffect(() => {
    if (!isActive && phaseRef.current === 'playing') {
      phaseRef.current = 'paused';
      setPhase('paused');
    }
  }, [isActive]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'w') {
        actionRef.current.holding = true;
        actionRef.current.tapped = true;
      }
      if (e.key === 'ArrowLeft' || e.key === 'a') actionRef.current.left = true;
      if (e.key === 'ArrowRight' || e.key === 'd') actionRef.current.right = true;
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'w') actionRef.current.holding = false;
      if (e.key === 'ArrowLeft' || e.key === 'a') actionRef.current.left = false;
      if (e.key === 'ArrowRight' || e.key === 'd') actionRef.current.right = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const sizeObs = observeCanvasSize(canvas, 260, 320);
    const dpr = getOptimalGameDpr();
    const variant = game.variant;
    const sz = sizeObs.getSize();

    // Shared variant state
    let localScore = 0;
    let clock = 0;

    // Runner/Cavern/Spike state
    let ry = sz.height * 0.5;
    let rvy = 0;
    let gravDir = 1;
    interface Obstacle {
      x: number;
      y: number;
      w: number;
      h: number;
      scored: boolean;
    }
    const obstacles: Obstacle[] = [];
    let spawnT = 0;

    // Orbit Hop state
    let planetIdx = 0;
    let orbitAng = 0;
    let podFlying = false;
    let podX = sz.width * 0.5;
    let podY = sz.height * 0.72;
    let podVx = 0;
    let podVy = 0;
    const planets = [
      { x: sz.width * 0.5, y: sz.height * 0.76, r: 24, orbitR: 50 },
      { x: sz.width * 0.5 + (Math.random() - 0.5) * 90, y: sz.height * 0.45, r: 22, orbitR: 46 },
      { x: sz.width * 0.5 + (Math.random() - 0.5) * 90, y: sz.height * 0.18, r: 22, orbitR: 46 },
    ];

    // Warp Tunnel / Spiral Drop state
    let ringPlayerAng = Math.PI * 0.5;
    interface RingWave {
      radius: number;
      gapAng: number;
      gapSize: number;
      passed: boolean;
    }
    const rings: RingWave[] = [];
    let spiralAngle = 0;
    let spiralBallY = sz.height * 0.25;
    let spiralBallVy = 0;
    const spiralLayers = Array.from({ length: 5 }, (_, idx) => ({
      y: sz.height * (0.48 + idx * 0.18),
      gapStart: idx * 1.4,
      gapWidth: 1.35,
      cleared: false,
    }));

    // Sky Hopper state
    let hopX = sz.width * 0.5;
    let hopY = sz.height * 0.75;
    let hopVy = -320;
    const hopPads = Array.from({ length: 8 }, (_, idx) => ({
      x: 35 + Math.random() * (sz.width - 105),
      y: sz.height - 45 - idx * 52,
      w: 68,
    }));

    // Crossy Campus state
    let crossCol = 3;
    let crossRow = 0;
    const lanes = Array.from({ length: 7 }, (_, i) => ({
      row: i + 1,
      dir: i % 2 === 0 ? 1 : -1,
      speed: 75 + (i % 3) * 35,
      cars: [0.1, 0.55].map((p) => p * sz.width),
    }));

    let raf = 0;
    let lastTs = performance.now();

    const loop = (now: number) => {
      const dt = Math.min(0.032, (now - lastTs) / 1000);
      lastTs = now;
      const { width: w, height: h } = sizeObs.getSize();
      const ctx = setupHiDpiCanvas(canvas, w, h, dpr);
      if (!ctx) return;

      ctx.fillStyle = '#070B19';
      ctx.fillRect(0, 0, w, h);

      const tapped = actionRef.current.tapped;
      actionRef.current.tapped = false;

      if (phaseRef.current === 'playing') {
        clock += dt;

        if (variant === 'gravity_flip') {
          const floorY = h - 38;
          const ceilY = 38;
          if (tapped) {
            gravDir *= -1;
            playFlipSfx('jump');
            hapticTap('light');
          }
          rvy += gravDir * 1450 * dt;
          ry = clamp(ry + rvy * dt, ceilY, floorY);
          if (ry === ceilY || ry === floorY) rvy = 0;

          spawnT += dt;
          if (spawnT > 1.05) {
            spawnT = 0;
            const topSide = Math.random() > 0.5;
            obstacles.push({
              x: w + 24,
              y: topSide ? 24 : h - 108,
              w: 22,
              h: 84,
              scored: false,
            });
          }

          for (let i = obstacles.length - 1; i >= 0; i--) {
            const o = obstacles[i];
            o.x -= (210 + clock * 4) * dt;
            if (!o.scored && o.x + o.w < 58) {
              o.scored = true;
              localScore += 10;
              setScore(localScore);
              playFlipSfx('coin');
            }
            if (58 + 12 > o.x && 58 - 12 < o.x + o.w && ry + 12 > o.y && ry - 12 < o.y + o.h) {
              finishGame(localScore, 'Hit laser gate');
              break;
            }
            if (o.x < -40) obstacles.splice(i, 1);
          }
        } else if (variant === 'jetpack_cavern') {
          rvy += (actionRef.current.holding ? -980 : 760) * dt;
          rvy = clamp(rvy, -310, 310);
          ry += rvy * dt;
          if (ry < 26 || ry > h - 26) {
            finishGame(localScore, 'Crashed into crystal wall');
          }
          spawnT += dt;
          if (spawnT > 1.15) {
            spawnT = 0;
            const gapH = 112;
            const gapY = 55 + Math.random() * (h - gapH - 110);
            obstacles.push({ x: w + 20, y: 0, w: 30, h: gapY, scored: false });
            obstacles.push({ x: w + 20, y: gapY + gapH, w: 30, h: h - (gapY + gapH), scored: true });
          }
          for (let i = obstacles.length - 1; i >= 0; i--) {
            const o = obstacles[i];
            o.x -= (190 + clock * 3) * dt;
            if (!o.scored && o.x + o.w < 58) {
              o.scored = true;
              localScore += 10;
              setScore(localScore);
              playFlipSfx('coin');
            }
            if (58 + 11 > o.x && 58 - 11 < o.x + o.w && ry + 11 > o.y && ry - 11 < o.y + o.h) {
              finishGame(localScore, 'Clipped crystal pillar');
              break;
            }
            if (o.x < -40) obstacles.splice(i, 1);
          }
        } else if (variant === 'spike_dash') {
          const groundY = h - 54;
          if (ry === 0) ry = groundY;
          if (tapped && ry >= groundY - 2) {
            rvy = -440;
            playFlipSfx('jump');
            hapticTap('light');
          }
          rvy += 1250 * dt;
          ry = Math.min(groundY, ry + rvy * dt);
          if (ry >= groundY) rvy = 0;

          spawnT += dt;
          if (spawnT > 1.18) {
            spawnT = 0;
            const tall = Math.random() > 0.65 ? 36 : 26;
            obstacles.push({ x: w + 20, y: groundY - tall, w: 24, h: tall, scored: false });
          }
          for (let i = obstacles.length - 1; i >= 0; i--) {
            const o = obstacles[i];
            o.x -= (240 + clock * 5) * dt;
            if (!o.scored && o.x + o.w < 60) {
              o.scored = true;
              localScore += 10;
              setScore(localScore);
              playFlipSfx('coin');
            }
            if (60 + 10 > o.x + 4 && 60 - 10 < o.x + o.w - 4 && ry > o.y + 4) {
              finishGame(localScore, 'Hit spike hazard');
              break;
            }
            if (o.x < -40) obstacles.splice(i, 1);
          }
        } else if (variant === 'orbit_hop') {
          if (!podFlying) {
            orbitAng += dt * 3.1;
            const p = planets[planetIdx % planets.length];
            podX = p.x + Math.cos(orbitAng) * p.orbitR;
            podY = p.y + Math.sin(orbitAng) * p.orbitR;
            if (tapped) {
              podFlying = true;
              podVx = Math.cos(orbitAng) * 320;
              podVy = Math.sin(orbitAng) * 320;
              playFlipSfx('jump');
            }
          } else {
            podX += podVx * dt;
            podY += podVy * dt;
            const nextIdx = (planetIdx + 1) % planets.length;
            const target = planets[nextIdx];
            if (Math.hypot(podX - target.x, podY - target.y) <= target.orbitR + 14) {
              podFlying = false;
              planetIdx = nextIdx;
              orbitAng = Math.atan2(podY - target.y, podX - target.x);
              localScore += 15;
              setScore(localScore);
              playFlipSfx('coin');
              hapticTap('medium');
              // Shift planets down and spawn a fresh top planet
              for (const pl of planets) pl.y += h * 0.28;
              const topP = planets.reduce((a, b) => (a.y < b.y ? a : b));
              if (topP.y > h * 0.35) {
                const bottomP = planets.reduce((a, b) => (a.y > b.y ? a : b));
                bottomP.x = 65 + Math.random() * (w - 130);
                bottomP.y = topP.y - h * 0.3;
              }
            } else if (podX < -20 || podX > w + 20 || podY < -20 || podY > h + 20) {
              finishGame(localScore, 'Drifted into deep space');
            }
          }
        } else if (variant === 'warp_tunnel') {
          if (actionRef.current.left) ringPlayerAng -= dt * 3.6;
          if (actionRef.current.right) ringPlayerAng += dt * 3.6;
          if (actionRef.current.pointerActive) {
            ringPlayerAng = (actionRef.current.pointerX - 0.5) * Math.PI * 2 + Math.PI * 0.5;
          }
          spawnT += dt;
          if (spawnT > 1.05) {
            spawnT = 0;
            rings.push({
              radius: Math.max(w, h) * 0.55,
              gapAng: Math.random() * Math.PI * 2,
              gapSize: 1.15,
              passed: false,
            });
          }
          const orbitR = 52;
          for (let i = rings.length - 1; i >= 0; i--) {
            const rg = rings[i];
            rg.radius -= (110 + clock * 3) * dt;
            if (!rg.passed && Math.abs(rg.radius - orbitR) < 8) {
              const diff = Math.abs(Math.atan2(Math.sin(ringPlayerAng - rg.gapAng), Math.cos(ringPlayerAng - rg.gapAng)));
              if (diff > rg.gapSize * 0.55) {
                finishGame(localScore, 'Clipped warp barrier');
                break;
              }
              rg.passed = true;
              localScore += 10;
              setScore(localScore);
              playFlipSfx('coin');
            }
            if (rg.radius < 12) rings.splice(i, 1);
          }
        } else if (variant === 'spiral_drop') {
          if (actionRef.current.left) spiralAngle -= dt * 3.6;
          if (actionRef.current.right) spiralAngle += dt * 3.6;
          if (actionRef.current.pointerActive) {
            spiralAngle = (actionRef.current.pointerX - 0.5) * Math.PI * 2.2;
          }
          spiralBallVy += 680 * dt;
          spiralBallY += spiralBallVy * dt;
          for (const layer of spiralLayers) {
            if (Math.abs(spiralBallY - layer.y) < 10 && spiralBallVy > 0) {
              const ang = ((spiralAngle + layer.gapStart) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
              const inGap = ang < layer.gapWidth || ang > Math.PI * 2 - 0.3;
              if (inGap) {
                if (!layer.cleared) {
                  layer.cleared = true;
                  localScore += 10;
                  setScore(localScore);
                  playFlipSfx('coin');
                }
              } else {
                spiralBallVy = -265;
                playFlipSfx('paddle');
                hapticTap('light');
              }
            }
            if (spiralBallY > h * 0.45 && spiralBallVy > 0) {
              layer.y -= spiralBallVy * dt * 0.7;
              if (layer.y < 30) {
                layer.y = h - 18;
                layer.gapStart = Math.random() * Math.PI * 2;
                layer.cleared = false;
              }
            }
          }
          if (spiralBallY > h * 0.65) spiralBallY = h * 0.45;
        } else if (variant === 'sky_hopper') {
          if (actionRef.current.left) hopX -= 220 * dt;
          if (actionRef.current.right) hopX += 220 * dt;
          if (actionRef.current.pointerActive) {
            hopX += clamp(actionRef.current.pointerX * w - hopX, -320 * dt, 320 * dt);
          }
          if (hopX < 0) hopX = w;
          if (hopX > w) hopX = 0;

          hopVy += 690 * dt;
          hopY += hopVy * dt;

          if (hopVy > 0) {
            for (const p of hopPads) {
              if (hopY + 12 >= p.y && hopY + 12 <= p.y + 14 && hopX >= p.x - 10 && hopX <= p.x + p.w + 10) {
                hopVy = -375;
                playFlipSfx('jump');
                hapticTap('light');
                break;
              }
            }
          }
          if (hopY < h * 0.38) {
            const shift = h * 0.38 - hopY;
            hopY = h * 0.38;
            localScore += Math.round(shift * 0.2);
            setScore(localScore);
            for (const p of hopPads) {
              p.y += shift;
              if (p.y > h) {
                p.y = -12;
                p.x = 20 + Math.random() * (w - p.w - 40);
              }
            }
          }
          if (hopY > h + 20) {
            finishGame(localScore, 'Fell off sky pads');
          }
        } else if (variant === 'crossy_campus') {
          const cols = 7;
          const cw = w / cols;
          if (tapped) {
            crossRow += 1;
            localScore += 10;
            setScore(localScore);
            playFlipSfx('jump');
            hapticTap('light');
          }
          if (actionRef.current.left) {
            crossCol = clamp(crossCol - 1, 0, cols - 1);
            actionRef.current.left = false;
          }
          if (actionRef.current.right) {
            crossCol = clamp(crossCol + 1, 0, cols - 1);
            actionRef.current.right = false;
          }
          const playerScreenX = (crossCol + 0.5) * cw;
          const playerScreenY = h - 46;
          for (const lane of lanes) {
            for (let ci = 0; ci < lane.cars.length; ci++) {
              lane.cars[ci] += lane.dir * lane.speed * dt;
              if (lane.cars[ci] > w + 50) lane.cars[ci] = -50;
              if (lane.cars[ci] < -50) lane.cars[ci] = w + 50;
              const relRow = lane.row - crossRow;
              const ly = h - 46 - relRow * 48;
              if (Math.abs(ly - playerScreenY) < 20 && Math.abs(lane.cars[ci] - playerScreenX) < 30) {
                finishGame(localScore, 'Tagged by campus shuttle');
                break;
              }
            }
            if (lane.row - crossRow < -1) {
              lane.row += lanes.length;
              lane.speed = 80 + Math.random() * 85;
            }
          }
        }
      }

      // Render by variant
      if (variant === 'gravity_flip' || variant === 'jetpack_cavern' || variant === 'spike_dash') {
        if (variant === 'gravity_flip' || variant === 'spike_dash') {
          ctx.fillStyle = 'rgba(255,255,255,0.14)';
          ctx.fillRect(0, h - 24, w, 24);
          if (variant === 'gravity_flip') ctx.fillRect(0, 0, w, 24);
        }
        ctx.fillStyle = '#F43F5E';
        for (const o of obstacles) {
          if (variant === 'spike_dash') {
            ctx.beginPath();
            ctx.moveTo(o.x, o.y + o.h);
            ctx.lineTo(o.x + o.w * 0.5, o.y);
            ctx.lineTo(o.x + o.w, o.y + o.h);
            ctx.closePath();
            ctx.fill();
          } else {
            ctx.beginPath();
            ctx.roundRect(o.x, o.y, o.w, o.h, 5);
            ctx.fill();
          }
        }
        ctx.fillStyle = game.accent;
        ctx.beginPath();
        ctx.arc(58, ry, 13, 0, Math.PI * 2);
        ctx.fill();
      } else if (variant === 'orbit_hop') {
        for (const p of planets) {
          ctx.strokeStyle = 'rgba(255,255,255,0.18)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.orbitR, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = '#38BDF8';
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#FACC15';
        ctx.beginPath();
        ctx.arc(podX, podY, 9, 0, Math.PI * 2);
        ctx.fill();
      } else if (variant === 'warp_tunnel') {
        const cx = w * 0.5;
        const cy = h * 0.5;
        ctx.strokeStyle = 'rgba(255,255,255,0.18)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy, 52, 0, Math.PI * 2);
        ctx.stroke();
        for (const rg of rings) {
          ctx.strokeStyle = rg.passed ? '#22C55E' : '#C084FC';
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.arc(cx, cy, Math.max(4, rg.radius), rg.gapAng + rg.gapSize * 0.5, rg.gapAng - rg.gapSize * 0.5 + Math.PI * 2);
          ctx.stroke();
        }
        ctx.fillStyle = '#FACC15';
        ctx.beginPath();
        ctx.arc(cx + Math.cos(ringPlayerAng) * 52, cy + Math.sin(ringPlayerAng) * 52, 9, 0, Math.PI * 2);
        ctx.fill();
      } else if (variant === 'spiral_drop') {
        for (const layer of spiralLayers) {
          ctx.fillStyle = '#334155';
          ctx.fillRect(24, layer.y, w - 48, 10);
          const ang = ((spiralAngle + layer.gapStart) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
          const gapPx = 24 + (ang / (Math.PI * 2)) * (w - 96);
          ctx.fillStyle = '#22C55E';
          ctx.fillRect(gapPx, layer.y - 1, 56, 12);
        }
        ctx.fillStyle = '#FBBF24';
        ctx.beginPath();
        ctx.arc(w * 0.5, spiralBallY, 11, 0, Math.PI * 2);
        ctx.fill();
      } else if (variant === 'sky_hopper') {
        ctx.fillStyle = '#4ADE80';
        for (const p of hopPads) {
          ctx.beginPath();
          ctx.roundRect(p.x, p.y, p.w, 10, 5);
          ctx.fill();
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(hopX, hopY, 12, 0, Math.PI * 2);
        ctx.fill();
      } else if (variant === 'crossy_campus') {
        for (const lane of lanes) {
          const ly = h - 46 - (lane.row - crossRow) * 48;
          if (ly < -30 || ly > h + 30) continue;
          ctx.fillStyle = 'rgba(255,255,255,0.08)';
          ctx.fillRect(0, ly - 16, w, 32);
          ctx.fillStyle = '#F97316';
          for (const cx of lane.cars) {
            ctx.beginPath();
            ctx.roundRect(cx - 22, ly - 11, 44, 22, 6);
            ctx.fill();
          }
        }
        const cols = 7;
        const playerScreenX = (crossCol + 0.5) * (w / cols);
        ctx.fillStyle = '#22C55E';
        ctx.beginPath();
        ctx.arc(playerScreenX, h - 46, 13, 0, Math.PI * 2);
        ctx.fill();
      }

      raf = requestAnimationFrame(loop);
    };

    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      sizeObs.disconnect();
    };
  }, [finishGame, game.tagline, game.variant, runId]);

  const showLR =
    game.variant === 'warp_tunnel' ||
    game.variant === 'spiral_drop' ||
    game.variant === 'sky_hopper' ||
    game.variant === 'crossy_campus';

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={statusText}
      isActive={isActive}
      onStart={startGame}
      onPause={() => {
        phaseRef.current = 'paused';
        setPhase('paused');
      }}
      onResume={() => {
        phaseRef.current = 'playing';
        setPhase('playing');
      }}
      onExit={() => {
        phaseRef.current = 'idle';
        setPhase('idle');
      }}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div
        className="relative flex-1 min-h-0 flex flex-col touch-none"
        onPointerDown={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          actionRef.current.holding = true;
          actionRef.current.tapped = true;
          actionRef.current.pointerActive = true;
          actionRef.current.pointerX = (e.clientX - r.left) / Math.max(1, r.width);
        }}
        onPointerMove={(e) => {
          if (e.buttons > 0 || e.pointerType === 'touch') {
            const r = e.currentTarget.getBoundingClientRect();
            actionRef.current.pointerX = (e.clientX - r.left) / Math.max(1, r.width);
          }
        }}
        onPointerUp={() => {
          actionRef.current.holding = false;
          actionRef.current.pointerActive = false;
        }}
      >
        <canvas ref={canvasRef} className="w-full flex-1 min-h-0 block" />
        {phase === 'playing' && showLR && (
          <div className="shrink-0 grid grid-cols-2 gap-2 p-2.5 bg-black/45 border-t border-white/10">
            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                actionRef.current.left = true;
              }}
              onPointerUp={() => {
                actionRef.current.left = false;
              }}
              onPointerLeave={() => {
                actionRef.current.left = false;
              }}
              className="min-h-[46px] rounded-xl bg-white/15 text-white font-black text-sm active:bg-white/30"
            >
              ◀ Left
            </button>
            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                actionRef.current.right = true;
              }}
              onPointerUp={() => {
                actionRef.current.right = false;
              }}
              onPointerLeave={() => {
                actionRef.current.right = false;
              }}
              className="min-h-[46px] rounded-xl bg-white/15 text-white font-black text-sm active:bg-white/30"
            >
              Right ▶
            </button>
          </div>
        )}
      </div>
    </FlipGameShell>
  );
}

// ============================================================================
// SUB-ENGINE D: SPORTS & PRECISION PHYSICS (10 GAMES)
// ============================================================================
function SportsPhysicsCanvas({ game, isActive, onReward, onNextCard, onGameActiveChange }: CanvasGameProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [statusText, setStatusText] = useState('');
  const [runId, setRunId] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const phaseRef = useRef<ShellPhase>('idle');
  const ctrlRef = useRef({
    left: false,
    right: false,
    up: false,
    tapped: false,
    aimX: 0.5,
    aimY: 0.5,
    dragStartX: 0,
    dragStartY: 0,
    dragging: false,
    released: false,
    releaseDx: 0,
    releaseDy: 0,
  });

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  const finishGame = useCallback(
    (finalScore: number, summary: string) => {
      phaseRef.current = 'over';
      setPhase('over');
      setScore(finalScore);
      const nextBest = saveFlipGameBest(game.id, finalScore);
      setBest(nextBest);
      playFlipSfx(finalScore >= 40 ? 'win' : 'fail');
      hapticTap(finalScore >= 40 ? 'success' : 'medium');
      onReward(`${game.title}: ${summary}`, Math.min(80, Math.max(15, Math.round(finalScore * 0.6))));
    },
    [game.id, game.title, onReward],
  );

  const startGame = () => {
    hapticTap('medium');
    playFlipSfx('pop');
    setScore(0);
    setStatusText(game.tagline);
    phaseRef.current = 'playing';
    setPhase('playing');
    setRunId((n) => n + 1);
  };

  useEffect(() => {
    if (!isActive && phaseRef.current === 'playing') {
      phaseRef.current = 'paused';
      setPhase('paused');
    }
  }, [isActive]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const sizeObs = observeCanvasSize(canvas, 260, 320);
    const dpr = getOptimalGameDpr();
    const variant = game.variant;
    const sz = sizeObs.getSize();

    let localScore = 0;
    let round = 1;
    let lives = 3;
    let clock = 0;

    // Lunar lander
    let shipX = sz.width * 0.5;
    let shipY = 44;
    let shipVx = 20;
    let shipVy = 0;
    let fuel = 100;
    let padX = sz.width * 0.5;

    // Ball / Projectile shared
    let bx = sz.width * 0.5;
    let by = sz.height * 0.78;
    let bvx = 0;
    let bvy = 0;
    let ballLive = false;
    let targetX = sz.width * 0.5;
    let targetY = sz.height * 0.24;
    let targetDir = 1;

    // Blade target
    let wheelAng = 0;
    const stuckAngles: number[] = [0.6, 2.5];
    let knivesLeft = 6;
    let throwingKnifeY = -1;

    // Pinball
    let leftFlipper = false;
    let rightFlipper = false;

    // Cricket
    let bowlY = 70;
    let bowlSpeed = 280;
    let swingCooldown = 0;

    // Mini putt / Bowling pins
    const pins = Array.from({ length: 10 }, (_, idx) => {
      const row = idx < 1 ? 0 : idx < 3 ? 1 : idx < 6 ? 2 : 3;
      const offsetInRow = idx - (row === 0 ? 0 : row === 1 ? 1 : row === 2 ? 3 : 6);
      return {
        x: sz.width * 0.5 + (offsetInRow - row * 0.5) * 24,
        y: 85 - row * 18,
        down: false,
      };
    });

    // Cannon blocks
    const blocks = Array.from({ length: 6 }, (_, i) => ({
      x: sz.width * 0.62 + (i % 2) * 34,
      y: sz.height - 54 - Math.floor(i / 2) * 28,
      hit: false,
    }));

    let raf = 0;
    let lastTs = performance.now();

    const loop = (now: number) => {
      const dt = Math.min(0.032, (now - lastTs) / 1000);
      lastTs = now;
      const { width: w, height: h } = sizeObs.getSize();
      const ctx = setupHiDpiCanvas(canvas, w, h, dpr);
      if (!ctx) return;

      ctx.fillStyle = '#070C1A';
      ctx.fillRect(0, 0, w, h);

      const tapped = ctrlRef.current.tapped;
      ctrlRef.current.tapped = false;
      const released = ctrlRef.current.released;
      ctrlRef.current.released = false;

      if (phaseRef.current === 'playing') {
        clock += dt;

        if (variant === 'lunar_lander') {
          shipVy += 86 * dt;
          if (ctrlRef.current.up && fuel > 0) {
            shipVy -= 195 * dt;
            fuel = Math.max(0, fuel - 18 * dt);
          }
          if (ctrlRef.current.left && fuel > 0) {
            shipVx -= 120 * dt;
            fuel = Math.max(0, fuel - 8 * dt);
          }
          if (ctrlRef.current.right && fuel > 0) {
            shipVx += 120 * dt;
            fuel = Math.max(0, fuel - 8 * dt);
          }
          shipX = clamp(shipX + shipVx * dt, 18, w - 18);
          shipY += shipVy * dt;
          const groundY = h - 32;
          if (shipY >= groundY - 12) {
            const onPad = Math.abs(shipX - padX) < 38;
            const soft = shipVy < 95 && Math.abs(shipVx) < 75;
            if (onPad && soft) {
              localScore += 45 + Math.round(fuel * 0.5);
              setScore(localScore);
              playFlipSfx('levelup');
              hapticTap('success');
              round += 1;
              setStatusText(`Touchdown! Stage ${round}`);
              shipX = w * 0.5;
              shipY = 42;
              shipVx = (Math.random() - 0.5) * 40;
              shipVy = 0;
              fuel = 100;
              padX = 65 + Math.random() * (w - 130);
            } else {
              finishGame(localScore, onPad ? 'Landed too hard!' : 'Missed landing pad');
            }
          }
        } else if (variant === 'blade_target') {
          wheelAng += dt * (2.2 + round * 0.28);
          const cx = w * 0.5;
          const cy = h * 0.34;
          const discR = 54;
          if (tapped && throwingKnifeY < 0) {
            throwingKnifeY = h - 65;
            playFlipSfx('jump');
          }
          if (throwingKnifeY >= 0) {
            throwingKnifeY -= 780 * dt;
            if (throwingKnifeY <= cy + discR) {
              const hitAng = ((Math.PI * 0.5 - wheelAng) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
              const clash = stuckAngles.some((sa) => {
                const diff = Math.abs(Math.atan2(Math.sin(sa - hitAng), Math.cos(sa - hitAng)));
                return diff < 0.27;
              });
              throwingKnifeY = -1;
              if (clash) {
                playFlipSfx('fail');
                finishGame(localScore, 'Blade collided!');
              } else {
                stuckAngles.push(hitAng);
                knivesLeft -= 1;
                localScore += 15;
                setScore(localScore);
                playFlipSfx('coin');
                hapticTap('light');
                if (knivesLeft <= 0) {
                  round += 1;
                  knivesLeft = Math.min(9, 5 + round);
                  stuckAngles.length = 0;
                  stuckAngles.push(0.5);
                  localScore += 30;
                  setScore(localScore);
                  setStatusText(`Target ${round} — faster spin!`);
                  playFlipSfx('levelup');
                }
              }
            }
          }
        } else if (variant === 'hoop_swish' || variant === 'penalty_pro' || variant === 'mini_putt' || variant === 'alley_bowling' || variant === 'cannon_blast' || variant === 'archery_wind') {
          if (variant === 'hoop_swish' || variant === 'penalty_pro' || variant === 'archery_wind') {
            targetX += targetDir * (variant === 'penalty_pro' ? 175 : 95) * dt;
            if (targetX < 55 || targetX > w - 55) targetDir *= -1;
          }

          if (!ballLive && (released || (tapped && variant === 'archery_wind'))) {
            ballLive = true;
            bx = variant === 'cannon_blast' ? 38 : w * 0.5;
            by = variant === 'cannon_blast' ? h - 48 : h - 55;
            if (variant === 'cannon_blast') {
              const power = clamp(Math.hypot(ctrlRef.current.releaseDx, ctrlRef.current.releaseDy) * 3.2, 260, 560);
              const ang = -0.68;
              bvx = Math.cos(ang) * power;
              bvy = Math.sin(ang) * power;
            } else {
              const dx = released ? ctrlRef.current.releaseDx : (ctrlRef.current.aimX - 0.5) * 260;
              const dy = released ? ctrlRef.current.releaseDy : -440;
              bvx = clamp(dx * 2.1, -240, 240);
              bvy = clamp(dy < -70 ? dy * 2.4 : -430, -640, -240);
            }
            playFlipSfx('jump');
          }

          if (ballLive) {
            if (variant === 'hoop_swish' || variant === 'cannon_blast') bvy += 520 * dt;
            if (variant === 'archery_wind') bvx += Math.sin(clock * 1.4) * 90 * dt;
            bx += bvx * dt;
            by += bvy * dt;

            if (variant === 'mini_putt') {
              if (bx < 22 || bx > w - 22) bvx = -bvx;
              if (by < 22) bvy = -bvy;
              bvx *= 0.992;
              bvy *= 0.992;
            }

            if (variant === 'alley_bowling') {
              for (const p of pins) {
                if (!p.down && Math.hypot(bx - p.x, by - p.y) < 18) {
                  p.down = true;
                  localScore += 10;
                  setScore(localScore);
                  playFlipSfx('coin');
                }
              }
            } else if (variant === 'cannon_blast') {
              for (const blk of blocks) {
                if (!blk.hit && bx + 10 > blk.x && bx - 10 < blk.x + 26 && by + 10 > blk.y && by - 10 < blk.y + 22) {
                  blk.hit = true;
                  localScore += 20;
                  setScore(localScore);
                  playFlipSfx('coin');
                }
              }
            } else if (Math.hypot(bx - targetX, by - targetY) < (variant === 'penalty_pro' ? 30 : 28)) {
              ballLive = false;
              if (variant === 'penalty_pro') {
                // TargetX is the goalkeeper diving!
                lives -= 1;
                playFlipSfx('fail');
                setStatusText('Saved by keeper!');
                if (lives <= 0) finishGame(localScore, 'Penalty round complete');
              } else {
                localScore += 25;
                setScore(localScore);
                playFlipSfx('levelup');
                hapticTap('success');
                setStatusText('Clean hit +25!');
                if (variant === 'mini_putt') targetX = 50 + Math.random() * (w - 100);
              }
            } else if (variant === 'penalty_pro' && by < 65) {
              ballLive = false;
              if (bx > w * 0.2 && bx < w * 0.8) {
                localScore += 25;
                setScore(localScore);
                playFlipSfx('levelup');
                setStatusText('GOAL! +25');
              } else {
                lives -= 1;
                playFlipSfx('fail');
                if (lives <= 0) finishGame(localScore, 'Penalty round complete');
              }
            }

            if (by < -25 || by > h + 25 || bx < -25 || bx > w + 25 || (variant === 'mini_putt' && Math.hypot(bvx, bvy) < 18)) {
              ballLive = false;
              if (variant === 'alley_bowling' && pins.every((p) => p.down)) {
                localScore += 30;
                setScore(localScore);
                pins.forEach((p) => { p.down = false; });
              }
              if (variant === 'cannon_blast' && blocks.every((b) => b.hit)) {
                localScore += 30;
                setScore(localScore);
                blocks.forEach((b) => { b.hit = false; });
              }
              if (variant === 'hoop_swish' || variant === 'archery_wind') {
                lives -= 1;
                if (lives <= 0) finishGame(localScore, 'Round finished');
              }
            }
          }
        } else if (variant === 'pinball_surge') {
          leftFlipper = ctrlRef.current.left;
          rightFlipper = ctrlRef.current.right;
          if (!ballLive) {
            ballLive = true;
            bx = w * 0.5;
            by = 85;
            bvx = (Math.random() - 0.5) * 200;
            bvy = 110;
          }
          bvy += 460 * dt;
          bx += bvx * dt;
          by += bvy * dt;
          if (bx < 16 || bx > w - 16) {
            bx = clamp(bx, 16, w - 16);
            bvx = -bvx * 0.92;
            playFlipSfx('paddle');
          }
          if (by < 16) {
            by = 16;
            bvy = Math.abs(bvy);
          }
          // 3 Bumpers
          const bumpers = [
            { x: w * 0.3, y: h * 0.32, r: 22 },
            { x: w * 0.7, y: h * 0.32, r: 22 },
            { x: w * 0.5, y: h * 0.48, r: 24 },
          ];
          for (const bmp of bumpers) {
            const dx = bx - bmp.x;
            const dy = by - bmp.y;
            const d = Math.hypot(dx, dy);
            if (d > 0 && d < bmp.r + 10) {
              const nx = dx / d;
              const ny = dy / d;
              bx = bmp.x + nx * (bmp.r + 11);
              by = bmp.y + ny * (bmp.r + 11);
              bvx = nx * 320;
              bvy = ny * 320;
              localScore += 15;
              setScore(localScore);
              playFlipSfx('coin');
              hapticTap('light');
            }
          }
          // Flippers
          const flipY = h - 55;
          if (by > flipY - 12 && by < flipY + 18 && bvy > 0) {
            if (bx < w * 0.48 && leftFlipper) {
              bvy = -440;
              bvx = 140;
              playFlipSfx('jump');
            } else if (bx > w * 0.52 && rightFlipper) {
              bvy = -440;
              bvx = -140;
              playFlipSfx('jump');
            }
          }
          if (by > h + 15) {
            ballLive = false;
            lives -= 1;
            playFlipSfx('fail');
            if (lives <= 0) finishGame(localScore, 'Out of pinballs');
          }
        } else if (variant === 'cricket_blitz') {
          bowlY += bowlSpeed * dt;
          if (swingCooldown > 0) swingCooldown -= dt;
          if (tapped && swingCooldown <= 0) {
            swingCooldown = 0.25;
            const creaseY = h - 76;
            const dist = Math.abs(bowlY - creaseY);
            if (dist < 22) {
              localScore += 6;
              setScore(localScore);
              setStatusText('SIX! Clean timed slog!');
              playFlipSfx('levelup');
              hapticTap('success');
              bowlY = 55;
              bowlSpeed = 290 + Math.random() * 140;
            } else if (dist < 46) {
              localScore += 4;
              setScore(localScore);
              setStatusText('FOUR! Crisp boundary!');
              playFlipSfx('coin');
              bowlY = 55;
              bowlSpeed = 290 + Math.random() * 140;
            } else {
              lives -= 1;
              setStatusText('Clean bowled / missed!');
              playFlipSfx('fail');
              bowlY = 55;
              if (lives <= 0) finishGame(localScore, 'Innings over');
            }
          }
          if (bowlY > h + 10) {
            lives -= 1;
            bowlY = 55;
            playFlipSfx('fail');
            if (lives <= 0) finishGame(localScore, 'Out of wickets');
          }
        }
      }

      // Render sports physics scene
      if (variant === 'lunar_lander') {
        ctx.fillStyle = '#334155';
        ctx.fillRect(0, h - 22, w, 22);
        ctx.fillStyle = '#22C55E';
        ctx.fillRect(padX - 38, h - 24, 76, 6);
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.moveTo(shipX, shipY - 12);
        ctx.lineTo(shipX + 12, shipY + 10);
        ctx.lineTo(shipX - 12, shipY + 10);
        ctx.closePath();
        ctx.fill();
        if (ctrlRef.current.up && fuel > 0) {
          ctx.fillStyle = '#F59E0B';
          ctx.beginPath();
          ctx.arc(shipX, shipY + 14, 6, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#94A3B8';
        ctx.font = 'bold 12px monospace';
        ctx.fillText(`FUEL ${Math.round(fuel)}%`, 12, 22);
      } else if (variant === 'blade_target') {
        const cx = w * 0.5;
        const cy = h * 0.34;
        stuckAngles.forEach((sa) => {
          const ang = sa + wheelAng;
          ctx.strokeStyle = '#E2E8F0';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(ang) * 44, cy + Math.sin(ang) * 44);
          ctx.lineTo(cx + Math.cos(ang) * 78, cy + Math.sin(ang) * 78);
          ctx.stroke();
        });
        ctx.fillStyle = '#B45309';
        ctx.beginPath();
        ctx.arc(cx, cy, 52, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#F59E0B';
        ctx.lineWidth = 4;
        ctx.stroke();

        const ky = throwingKnifeY >= 0 ? throwingKnifeY : h - 64;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(cx - 3, ky - 22, 6, 30);
        ctx.fillStyle = '#F43F5E';
        ctx.font = 'bold 12px monospace';
        ctx.fillText(`KNIVES ${knivesLeft}`, 14, 22);
      } else if (variant === 'pinball_surge') {
        const bumpers = [
          { x: w * 0.3, y: h * 0.32, r: 22 },
          { x: w * 0.7, y: h * 0.32, r: 22 },
          { x: w * 0.5, y: h * 0.48, r: 24 },
        ];
        bumpers.forEach((b) => {
          ctx.fillStyle = '#E879F9';
          ctx.beginPath();
          ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
          ctx.fill();
        });
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = 8;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(w * 0.2, h - 55);
        ctx.lineTo(w * 0.45, h - (leftFlipper ? 72 : 45));
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(w * 0.8, h - 55);
        ctx.lineTo(w * 0.55, h - (rightFlipper ? 72 : 45));
        ctx.stroke();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(bx, by, 9, 0, Math.PI * 2);
        ctx.fill();
      } else if (variant === 'cricket_blitz') {
        ctx.fillStyle = '#14532D';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#D97706';
        ctx.fillRect(w * 0.32, 30, w * 0.36, h - 60);
        const creaseY = h - 76;
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(w * 0.3, creaseY);
        ctx.lineTo(w * 0.7, creaseY);
        ctx.stroke();
        ctx.fillStyle = 'rgba(52, 211, 153, 0.3)';
        ctx.fillRect(w * 0.32, creaseY - 22, w * 0.36, 44);
        ctx.fillStyle = '#EF4444';
        ctx.beginPath();
        ctx.arc(w * 0.5, bowlY, 10, 0, Math.PI * 2);
        ctx.fill();
      } else {
        if (variant === 'alley_bowling') {
          pins.forEach((p) => {
            if (p.down) return;
            ctx.fillStyle = '#FFFFFF';
            ctx.beginPath();
            ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
            ctx.fill();
          });
        } else if (variant === 'cannon_blast') {
          blocks.forEach((b) => {
            if (b.hit) return;
            ctx.fillStyle = '#F97316';
            ctx.fillRect(b.x, b.y, 26, 22);
          });
          ctx.fillStyle = '#94A3B8';
          ctx.beginPath();
          ctx.arc(38, h - 48, 14, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.strokeStyle = game.accent;
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.arc(targetX, targetY, 22, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(ballLive ? bx : variant === 'cannon_blast' ? 38 : w * 0.5, ballLive ? by : h - 55, 11, 0, Math.PI * 2);
        ctx.fill();
      }

      raf = requestAnimationFrame(loop);
    };

    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      sizeObs.disconnect();
    };
  }, [finishGame, game.accent, game.tagline, game.variant, runId]);

  const isThrustMode = game.variant === 'lunar_lander' || game.variant === 'pinball_surge';

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={statusText}
      isActive={isActive}
      onStart={startGame}
      onPause={() => {
        phaseRef.current = 'paused';
        setPhase('paused');
      }}
      onResume={() => {
        phaseRef.current = 'playing';
        setPhase('playing');
      }}
      onExit={() => {
        phaseRef.current = 'idle';
        setPhase('idle');
      }}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div
        className="relative flex-1 min-h-0 flex flex-col touch-none"
        onPointerDown={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          ctrlRef.current.tapped = true;
          ctrlRef.current.dragging = true;
          ctrlRef.current.dragStartX = e.clientX;
          ctrlRef.current.dragStartY = e.clientY;
          ctrlRef.current.aimX = (e.clientX - r.left) / Math.max(1, r.width);
          ctrlRef.current.aimY = (e.clientY - r.top) / Math.max(1, r.height);
        }}
        onPointerUp={(e) => {
          if (ctrlRef.current.dragging) {
            ctrlRef.current.dragging = false;
            ctrlRef.current.releaseDx = e.clientX - ctrlRef.current.dragStartX;
            ctrlRef.current.releaseDy = e.clientY - ctrlRef.current.dragStartY;
            ctrlRef.current.released = true;
          }
        }}
      >
        <canvas ref={canvasRef} className="w-full flex-1 min-h-0 block" />
        {phase === 'playing' && isThrustMode && (
          <div className="shrink-0 grid grid-cols-3 gap-2 p-2.5 bg-black/45 border-t border-white/10">
            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                ctrlRef.current.left = true;
              }}
              onPointerUp={() => { ctrlRef.current.left = false; }}
              onPointerLeave={() => { ctrlRef.current.left = false; }}
              className="min-h-[46px] rounded-xl bg-white/15 text-white font-black text-xs active:bg-white/30"
            >
              {game.variant === 'pinball_surge' ? '◀ Left Flip' : '◀ Left'}
            </button>
            {game.variant === 'lunar_lander' ? (
              <button
                type="button"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  ctrlRef.current.up = true;
                }}
                onPointerUp={() => { ctrlRef.current.up = false; }}
                onPointerLeave={() => { ctrlRef.current.up = false; }}
                className="min-h-[46px] rounded-xl bg-[#FF5C35] text-white font-black text-xs active:opacity-80"
              >
                ▲ Thrust
              </button>
            ) : (
              <div className="flex items-center justify-center text-[11px] font-bold text-white/60">
                Flippers
              </div>
            )}
            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                ctrlRef.current.right = true;
              }}
              onPointerUp={() => { ctrlRef.current.right = false; }}
              onPointerLeave={() => { ctrlRef.current.right = false; }}
              className="min-h-[46px] rounded-xl bg-white/15 text-white font-black text-xs active:bg-white/30"
            >
              {game.variant === 'pinball_surge' ? 'Right Flip ▶' : 'Right ▶'}
            </button>
          </div>
        )}
      </div>
    </FlipGameShell>
  );
}

// ============================================================================
// MAIN ROUTER FOR ALL 28 CANVAS ACTION & SPORTS GAMES
// ============================================================================
export function FlipCanvasActionGames(props: CanvasGameProps) {
  switch (props.game.variant) {
    case 'neon_breakout':
    case 'meteor_bricks':
    case 'cyber_pong':
    case 'air_hockey_ai':
      return <PaddleBrickCanvas {...props} />;

    case 'star_blaster':
    case 'asteroid_belt':
    case 'orbital_defense':
    case 'meteor_rain':
    case 'cyber_catcher':
    case 'fruit_blade':
      return <SpaceDodgeSliceCanvas {...props} />;

    case 'gravity_flip':
    case 'jetpack_cavern':
    case 'orbit_hop':
    case 'warp_tunnel':
    case 'sky_hopper':
    case 'spiral_drop':
    case 'spike_dash':
    case 'crossy_campus':
      return <RunnerPortalCanvas {...props} />;

    default:
      return <SportsPhysicsCanvas {...props} />;
  }
}
