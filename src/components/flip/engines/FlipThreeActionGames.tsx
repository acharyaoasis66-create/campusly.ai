import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { playFlipSfx } from '../../../lib/flipAudio';
import { hapticTap } from '../../../lib/haptics';
import type { ChaosCardCommonProps } from '../FlipChaosCards';
import { getFlipGameBest, saveFlipGameBest, type FlipGameDef } from '../flipGameCatalog';
import { FlipGameShell, type ShellPhase } from '../FlipGameShell';
import {
  _v1,
  createContactShadowPlane,
  createHorizonMountainsMesh,
  createTrailParticleSystem,
  createVolumetricBeamMesh,
  createVolumetricDustSystem,
  makeArcheryTargetTexture,
  makeBowlingLaneMaps,
  makeCedarDojoWallTexture,
  makeLunarRegolithMaps,
  makeNeonGridTexture,
  makePbrAsphaltMaps,
  makePbrPlanetMaps,
  makePbrRockMaps,
  makePbrTechPanelMaps,
  makePinballBackglassTexture,
  makeStadiumCrowdTexture,
  makeTurfStripeTexture,
  makeWoodFloorTexture,
  mountFlipThreeStage,
} from '../three/flipThreeCore';
import {
  createBeveledBoxGeometry,
  createBowlingPinModel,
  createCavernMechModel,
  createCityBuildingChunk,
  createCrystalPylonModel,
  createCyberRunnerModel,
  createEarthGlobeModel,
  createFloatingSkyIsland,
  createGravityRunnerModel,
  createHelixStrikerModel,
  createHotAirBalloonModel,
  createKnifeModel,
  createLaserBarrierModel,
  createOrbitalCapsuleModel,
  createPaperLanternModel,
  createPineTreeModel,
  createSculptedRockMesh,
  createSkyHopperBotModel,
  createSolarArrayModel,
  createSpikeHazardModel,
  createSportsCarModel,
  createStarfighterModel,
  createStreetLampModel,
  createVolumetricCloudPuff,
  createWoodenCrateModel,
} from '../three/flipThreeModels';
import { SuperOverStadiumGame } from './FlipSuperOverGame';

interface EngineProps extends ChaosCardCommonProps {
  game: FlipGameDef;
  isNearby?: boolean;
}

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}

function StagePlaceholder({ title, accent }: { title: string; accent: string }) {
  return (
    <div
      className="flex-1 w-full h-full flex items-center justify-center"
      style={{ background: `radial-gradient(circle at 50% 40%, ${accent}33, #070B19 72%)` }}
    >
      <p className="text-xs font-bold tracking-widest uppercase text-white/45">{title}</p>
    </div>
  );
}

export function FlipThreeActionGames(props: EngineProps) {
  switch (props.game.variant) {
    case 'neon_breakout':
    case 'meteor_bricks':
    case 'cyber_pong':
    case 'air_hockey_ai':
      return <PaddleBrick3DStage {...props} />;

    case 'star_blaster':
    case 'asteroid_belt':
    case 'orbital_defense':
    case 'meteor_rain':
    case 'cyber_catcher':
    case 'fruit_blade':
      return <SpaceDodgeSlice3DStage {...props} />;

    case 'gravity_flip':
    case 'jetpack_cavern':
    case 'orbit_hop':
    case 'warp_tunnel':
    case 'sky_hopper':
    case 'spiral_drop':
    case 'spike_dash':
    case 'crossy_campus':
      return <RunnerPortal3DStage {...props} />;

    case 'cricket_blitz':
      return <SuperOverStadiumGame {...props} />;

    default:
      return <SportsPhysics3DStage {...props} />;
  }
}

// ============================================================================
// SUB-ENGINE A: PADDLE, BRICKS, PONG & AIR HOCKEY 3D
// ============================================================================
function PaddleBrick3DStage({
  game,
  isActive,
  isNearby = true,
  onReward,
  onNextCard,
  onGameActiveChange,
}: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [statusText, setStatusText] = useState('');
  const [runId, setRunId] = useState(0);

  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef<ShellPhase>('idle');
  const ptrRef = useRef({ nx: 0.5, nz: 0.85, active: false });
  const keysRef = useRef({ left: false, right: false });

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    if (!isActive && phaseRef.current === 'playing') {
      phaseRef.current = 'paused';
      setPhase('paused');
    }
  }, [isActive]);

  const finishGame = useCallback(
    (finalScore: number, msg: string) => {
      phaseRef.current = 'over';
      setPhase('over');
      setScore(finalScore);
      setBest(saveFlipGameBest(game.id, finalScore));
      playFlipSfx(finalScore >= 40 ? 'win' : 'fail');
      hapticTap(finalScore >= 40 ? 'success' : 'medium');
      onReward(`${game.title}: ${msg}`, Math.min(85, Math.max(15, Math.round(finalScore * 0.6))));
    },
    [game.id, game.title, onReward],
  );

  const startGame = () => {
    ptrRef.current.active = false;
    keysRef.current = { left: false, right: false };
    hapticTap('medium');
    playFlipSfx('pop');
    setScore(0);
    setStatusText(game.variant === 'air_hockey_ai' ? 'First to 5 goals!' : 'Drag across table to steer');
    phaseRef.current = 'playing';
    setPhase('playing');
    setRunId((n) => n + 1);
  };

  useEffect(() => {
    if (!isActive) {
      keysRef.current.left = false;
      keysRef.current.right = false;
    }
  }, [isActive]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (!isActive || phaseRef.current !== 'playing') return;
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        keysRef.current.left = true;
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        keysRef.current.right = true;
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keysRef.current.left = false;
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keysRef.current.right = false;
    };
    const clearKeys = () => {
      keysRef.current.left = false;
      keysRef.current.right = false;
      ptrRef.current.active = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', clearKeys);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', clearKeys);
    };
  }, [isActive]);

  useEffect(() => {
    if (!isNearby || !mountRef.current) return undefined;
    const stage = mountFlipThreeStage(mountRef.current, {
      fov: 48,
      bgColor: 0x060916,
      fogColor: 0x0b1228,
      fogDensity: 0.015,
      skyColors: { top: 0x040711, horizon: 0x1e293b, bottom: 0x03050c },
      keyColor: 0xfff7ed,
      rimColor: 0x38bdf8,
      envIntensity: 0.34,
      enableBloom: true,
      bloomThreshold: 1.32,
      bloomStrength: 0.2,
    });
    const { scene, camera, maxAnisotropy } = stage;
    const variant = game.variant;

    const tableW = 10;
    const tableD = 15;
    const gridTex = makeNeonGridTexture(
      variant === 'air_hockey_ai' ? '#EC4899' : '#38BDF8',
      '#070B19',
      maxAnisotropy,
    );
    gridTex.repeat.set(5, 8);
    const tableFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(tableW, tableD).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: gridTex, roughness: 0.25, metalness: 0.4 }),
    );
    tableFloor.receiveShadow = true;
    scene.add(tableFloor);

    // Chrome side rails
    const railMat = new THREE.MeshPhysicalMaterial({
      color: 0x94a3b8,
      metalness: 0.85,
      roughness: 0.2,
      clearcoat: 0.8,
    });
    const railGlowMat = new THREE.MeshStandardMaterial({
      color: variant === 'air_hockey_ai' ? 0xf472b6 : 0x38bdf8,
      emissive: variant === 'air_hockey_ai' ? 0xec4899 : 0x0284c7,
      emissiveIntensity: 0.72,
      roughness: 0.25,
    });
    const postGeo = new THREE.CylinderGeometry(0.42, 0.46, 1.05, 16);
    [-tableW * 0.5 - 0.28, tableW * 0.5 + 0.28].forEach((rx) => {
      const r = new THREE.Mesh(createBeveledBoxGeometry(0.55, 0.75, tableD + 0.8, 0.08), railMat);
      r.position.set(rx, 0.35, 0);
      r.castShadow = true;
      scene.add(r);

      const led = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, tableD + 0.2), railGlowMat);
      led.position.set(rx > 0 ? rx - 0.3 : rx + 0.3, 0.52, 0);
      scene.add(led);

      [-tableD * 0.5 - 0.28, tableD * 0.5 + 0.28].forEach((rz) => {
        const post = new THREE.Mesh(postGeo, railMat);
        post.position.set(rx, 0.5, rz);
        post.castShadow = true;
        scene.add(post);
      });
    });

    if (variant !== 'air_hockey_ai') {
      const backWall = new THREE.Mesh(createBeveledBoxGeometry(tableW + 1.1, 0.75, 0.55, 0.08), railMat);
      backWall.position.set(0, 0.35, -tableD * 0.5 - 0.28);
      scene.add(backWall);
    }

    const arcadeDust = createVolumetricDustSystem(85, 16, 8, 22, variant === 'air_hockey_ai' ? 0xf9a8d4 : 0x7dd3fc);
    arcadeDust.position.y = 3.5;
    scene.add(arcadeDust);

    // Player paddle / striker
    const paddleMat = new THREE.MeshPhysicalMaterial({
      color: variant === 'air_hockey_ai' ? 0x38bdf8 : 0x22d3ee,
      metalness: 0.6,
      roughness: 0.16,
      clearcoat: 1,
    });
    const playerMesh =
      variant === 'air_hockey_ai'
        ? new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.85, 0.35, 22), paddleMat)
        : new THREE.Mesh(createBeveledBoxGeometry(2.6, 0.48, 0.65, 0.08), paddleMat);
    playerMesh.position.set(0, 0.28, 6.1);
    playerMesh.castShadow = true;
    scene.add(playerMesh);

    const aiMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.85, 0.35, 22),
      new THREE.MeshPhysicalMaterial({ color: 0xec4899, metalness: 0.6, roughness: 0.16, clearcoat: 1 }),
    );
    aiMesh.position.set(0, 0.28, -6.1);
    aiMesh.visible = variant === 'air_hockey_ai';
    scene.add(aiMesh);

    const pongTarget = new THREE.Mesh(
      createBeveledBoxGeometry(2.2, 0.55, 0.35, 0.06),
      new THREE.MeshBasicMaterial({ color: 0x22c55e }),
    );
    pongTarget.position.set(0, 0.32, -tableD * 0.5 + 0.2);
    pongTarget.visible = variant === 'cyber_pong';
    scene.add(pongTarget);

    // Ball / Puck
    const ballMesh = new THREE.Mesh(
      variant === 'air_hockey_ai'
        ? new THREE.CylinderGeometry(0.42, 0.42, 0.22, 20)
        : new THREE.SphereGeometry(0.36, 20, 18),
      new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.35,
        metalness: 0.75,
        roughness: 0.1,
      }),
    );
    ballMesh.position.set(0, 0.36, 2.5);
    ballMesh.castShadow = true;
    scene.add(ballMesh);
    const ballShadow = createContactShadowPlane(1.1, 1.1);
    ballShadow.position.set(0, 0.02, 2.5);
    scene.add(ballShadow);

    // 3D Bricks
    interface Brick3D {
      x: number;
      z: number;
      w: number;
      d: number;
      hp: number;
      mesh: THREE.Mesh;
    }
    const bricks: Brick3D[] = [];
    const shards: { mesh: THREE.Mesh; vx: number; vy: number; vz: number }[] = [];
    const brickPalette = [0xff5c35, 0xf59e0b, 0x22c55e, 0x38bdf8, 0xa855f7];

    const buildBricks = (wave: number) => {
      bricks.forEach((b) => {
        scene.remove(b.mesh);
        b.mesh.geometry.dispose();
        (b.mesh.material as THREE.Material).dispose();
      });
      bricks.length = 0;
      const cols = 6;
      const rows = variant === 'meteor_bricks' ? 4 : 5;
      const bw = 1.42;
      const bd = 0.72;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const colHex = brickPalette[(r + wave) % brickPalette.length];
          const m = new THREE.Mesh(
            createBeveledBoxGeometry(bw, 0.46, bd, 0.06),
            new THREE.MeshPhysicalMaterial({
              color: colHex,
              metalness: 0.35,
              roughness: 0.2,
              clearcoat: 0.9,
            }),
          );
          const bx = -4.0 + c * 1.6;
          const bz = -6.0 + r * 1.05;
          m.position.set(bx, 0.26, bz);
          m.castShadow = true;
          scene.add(m);
          bricks.push({ x: bx, z: bz, w: bw, d: bd, hp: 1, mesh: m });
        }
      }
    };

    if (variant === 'neon_breakout' || variant === 'meteor_bricks') buildBricks(0);

    let px = 0;
    let pz = 6.1;
    let aiX = 0;
    let bx = 0;
    let bz = variant === 'air_hockey_ai' ? 0 : 2.8;
    let vx = 5.4 * (Math.random() > 0.5 ? 1 : -1);
    let vz = variant === 'air_hockey_ai' ? 6.5 : -7.6;
    let localScore = 0;
    let wave = 1;
    let myGoals = 0;
    let aiGoals = 0;
    let lives = variant === 'cyber_pong' ? 1 : 3;
    let volley = 0;

    camera.position.set(0, 12.2, 11.4);
    camera.lookAt(0, 0, 0.4);

    stage.startLoop((dt) => {
      for (let i = shards.length - 1; i >= 0; i--) {
        const sh = shards[i];
        sh.vy -= 18 * dt;
        sh.mesh.position.x += sh.vx * dt;
        sh.mesh.position.y += sh.vy * dt;
        sh.mesh.position.z += sh.vz * dt;
        sh.mesh.rotation.x += dt * 5;
        if (sh.mesh.position.y < -3) {
          scene.remove(sh.mesh);
          sh.mesh.geometry.dispose();
          (sh.mesh.material as THREE.Material).dispose();
          shards.splice(i, 1);
        }
      }

      if (phaseRef.current === 'playing') {
        if (keysRef.current.left) px = clamp(px - 10 * dt, -3.7, 3.7);
        if (keysRef.current.right) px = clamp(px + 10 * dt, -3.7, 3.7);
        if (ptrRef.current.active) {
          px = clamp((ptrRef.current.nx - 0.5) * 9.2, -3.8, 3.8);
          if (variant === 'air_hockey_ai') {
            pz = clamp((ptrRef.current.nz - 0.5) * 14, 1.2, 6.4);
          }
        }
        playerMesh.position.set(px, 0.28, pz);

        const prevBz = bz;
        bx += vx * dt;
        bz += vz * dt;
        ballMesh.position.set(bx, 0.36, bz);
        ballShadow.position.set(bx, 0.02, bz);

        const wallLimitX = tableW * 0.5 - 0.4;
        if (bx < -wallLimitX) {
          bx = -wallLimitX;
          vx = Math.abs(vx);
          playFlipSfx('paddle');
        } else if (bx > wallLimitX) {
          bx = wallLimitX;
          vx = -Math.abs(vx);
          playFlipSfx('paddle');
        }

        if (variant === 'air_hockey_ai') {
          const goalHalf = 1.9;
          if (bz < -tableD * 0.5 + 0.35) {
            if (Math.abs(bx) < goalHalf) {
              myGoals += 1;
              localScore += 30;
              setScore(localScore);
              setStatusText(`You ${myGoals} - ${aiGoals} AI`);
              playFlipSfx('levelup');
              if (myGoals >= 5) {
                finishGame(localScore + 50, `Victory ${myGoals}-${aiGoals}`);
                return;
              }
              bx = 0;
              bz = -1.2;
              vx = (Math.random() > 0.5 ? 1 : -1) * 5;
              vz = 6.2;
            } else {
              bz = -tableD * 0.5 + 0.35;
              vz = Math.abs(vz);
            }
          }
          if (bz > tableD * 0.5 - 0.35) {
            if (Math.abs(bx) < goalHalf) {
              aiGoals += 1;
              setStatusText(`You ${myGoals} - ${aiGoals} AI`);
              playFlipSfx('fail');
              if (aiGoals >= 5) {
                finishGame(localScore, `Final ${myGoals}-${aiGoals}`);
                return;
              }
              bx = 0;
              bz = 1.2;
              vx = (Math.random() > 0.5 ? 1 : -1) * 5;
              vz = -6.2;
            } else {
              bz = tableD * 0.5 - 0.35;
              vz = -Math.abs(vz);
            }
          }
          const aiTarget = bz < 0.8 ? bx : 0;
          aiX += clamp(aiTarget - aiX, -dt * 5.2, dt * 5.2);
          aiX = clamp(aiX, -3.6, 3.6);
          aiMesh.position.set(aiX, 0.28, -6.1);

          const collideMallet = (mx: number, mz: number, isPlayer: boolean) => {
            const dx = bx - mx;
            const dz = bz - mz;
            const d = Math.hypot(dx, dz);
            if (d > 0 && d < 1.22) {
              const nx = dx / d;
              const nz = dz / d;
              bx = mx + nx * 1.24;
              bz = mz + nz * 1.24;
              const spd = clamp(Math.hypot(vx, vz) * 1.04, 7.5, 14.5);
              vx = nx * spd;
              vz = nz * spd;
              if (isPlayer) {
                localScore += 4;
                setScore(localScore);
              }
              playFlipSfx('paddle');
            }
          };
          collideMallet(px, pz, true);
          collideMallet(aiX, -6.1, false);
        } else {
          if (bz < -tableD * 0.5 + 0.4) {
            bz = -tableD * 0.5 + 0.4;
            vz = Math.abs(vz);
            if (variant === 'cyber_pong') {
              const bonus = Math.abs(bx - pongTarget.position.x) < 1.2 ? 15 : 5;
              localScore += bonus;
              setScore(localScore);
              setStatusText(bonus === 15 ? 'Bullseye Target +15!' : 'Rally +5');
              pongTarget.position.x = (Math.random() - 0.5) * 6.5;
              vx *= 1.035;
              vz *= 1.035;
              playFlipSfx(bonus === 15 ? 'coin' : 'paddle');
            } else {
              playFlipSfx('paddle');
            }
          }

          // Swept paddle rebound (prevents high-speed tunneling)
          const crossedPaddle = prevBz <= pz + 0.25 && bz >= pz - 0.55;
          if (vz > 0 && crossedPaddle && Math.abs(bx - px) <= 1.68) {
            const rel = clamp((bx - px) / 1.45, -1, 1);
            const spd = clamp(Math.hypot(vx, vz) * 1.015, 8.2, 16);
            const ang = rel * 1.05;
            vx = Math.sin(ang) * spd;
            vz = -Math.cos(ang) * spd;
            bz = pz - 0.62;
            volley += 1;
            playFlipSfx('paddle');
            hapticTap('light');
            if (variant === 'meteor_bricks' && volley % 4 === 0) {
              for (const b of bricks) {
                b.z += 0.72;
                b.mesh.position.z = b.z;
                if (b.z >= pz - 0.9) {
                  finishGame(localScore, 'Bricks reached defense line!');
                  return;
                }
              }
            }
          }

          // Brick hits
          for (let i = bricks.length - 1; i >= 0; i--) {
            const b = bricks[i];
            if (Math.abs(bx - b.x) < b.w * 0.55 + 0.32 && Math.abs(bz - b.z) < b.d * 0.55 + 0.32) {
              if (Math.abs(bx - b.x) > Math.abs(bz - b.z) * 1.2) vx = -vx;
              else vz = -vz;
              const shardMat = (b.mesh.material as THREE.Material).clone();
              scene.remove(b.mesh);
              b.mesh.geometry.dispose();
              (b.mesh.material as THREE.Material).dispose();
              bricks.splice(i, 1);
              localScore += 10;
              setScore(localScore);
              playFlipSfx('coin');
              const sh = new THREE.Mesh(
                createBeveledBoxGeometry(0.45, 0.35, 0.45, 0.04),
                shardMat,
              );
              sh.position.set(b.x, 0.4, b.z);
              scene.add(sh);
              shards.push({ mesh: sh, vx: (Math.random() - 0.5) * 6, vy: 5.5, vz: 2 });
              break;
            }
          }

          if ((variant === 'neon_breakout' || variant === 'meteor_bricks') && bricks.length === 0) {
            wave += 1;
            localScore += 40;
            setScore(localScore);
            buildBricks(wave);
            vz = -Math.abs(vz) * 1.05;
            playFlipSfx('levelup');
          }

          if (bz > tableD * 0.5 + 1.2) {
            lives -= 1;
            if (lives <= 0) {
              finishGame(localScore, 'Out of balls');
              return;
            }
            bx = 0;
            bz = 2.6;
            vx = 5.4 * (Math.random() > 0.5 ? 1 : -1);
            vz = -7.6;
            playFlipSfx('fail');
            setStatusText(`${lives} left`);
          }
        }
      }
    });

    return () => stage.dispose();
  }, [finishGame, game.variant, isNearby, runId]);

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
      {isNearby ? (
        <div
          ref={mountRef}
          className="relative flex-1 min-h-0 touch-none"
          onPointerDown={(e) => {
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // ignore
            }
            const r = e.currentTarget.getBoundingClientRect();
            ptrRef.current = {
              nx: (e.clientX - r.left) / Math.max(1, r.width),
              nz: (e.clientY - r.top) / Math.max(1, r.height),
              active: true,
            };
          }}
          onPointerMove={(e) => {
            if (ptrRef.current.active || e.buttons > 0 || e.pointerType === 'touch') {
              const r = e.currentTarget.getBoundingClientRect();
              ptrRef.current = {
                nx: (e.clientX - r.left) / Math.max(1, r.width),
                nz: (e.clientY - r.top) / Math.max(1, r.height),
                active: true,
              };
            }
          }}
          onPointerUp={() => {
            ptrRef.current.active = false;
          }}
          onPointerCancel={() => {
            ptrRef.current.active = false;
          }}
        />
      ) : (
        <StagePlaceholder title={game.title} accent={game.accent} />
      )}
    </FlipGameShell>
  );
}

// ============================================================================
// SUB-ENGINE B: SPACE SHOOTERS, DODGERS, CATCHER & HYPER SLICER 3D
// ============================================================================
function SpaceDodgeSlice3DStage({
  game,
  isActive,
  isNearby = true,
  onReward,
  onNextCard,
  onGameActiveChange,
}: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [statusText, setStatusText] = useState('');
  const [runId, setRunId] = useState(0);

  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef<ShellPhase>('idle');
  const ctrlRef = useRef({
    nx: 0.5,
    ny: 0.5,
    down: false,
    sliceNdcX: 0,
    sliceNdcY: 0,
    prevSliceNdcX: 0,
    prevSliceNdcY: 0,
    slicing: false,
  });

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    if (!isActive && phaseRef.current === 'playing') {
      phaseRef.current = 'paused';
      setPhase('paused');
    }
  }, [isActive]);

  const finishGame = useCallback(
    (finalScore: number, reason: string) => {
      phaseRef.current = 'over';
      setPhase('over');
      setScore(finalScore);
      setBest(saveFlipGameBest(game.id, finalScore));
      playFlipSfx(finalScore >= 40 ? 'win' : 'fail');
      hapticTap(finalScore >= 40 ? 'success' : 'medium');
      onReward(`${game.title}: ${reason}`, Math.min(85, Math.max(15, Math.round(finalScore * 0.6))));
    },
    [game.id, game.title, onReward],
  );

  const spaceKeysRef = useRef({ left: false, right: false });

  useEffect(() => {
    if (!isActive) {
      spaceKeysRef.current.left = false;
      spaceKeysRef.current.right = false;
    }
  }, [isActive]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (!isActive || phaseRef.current !== 'playing') return;
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        spaceKeysRef.current.left = true;
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        spaceKeysRef.current.right = true;
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') spaceKeysRef.current.left = false;
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') spaceKeysRef.current.right = false;
    };
    const clearSpaceKeys = () => {
      spaceKeysRef.current.left = false;
      spaceKeysRef.current.right = false;
      ctrlRef.current.down = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', clearSpaceKeys);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', clearSpaceKeys);
    };
  }, [isActive]);

  const startGame = () => {
    ctrlRef.current = {
      nx: 0.5,
      ny: 0.5,
      down: false,
      sliceNdcX: 0,
      sliceNdcY: 0,
      prevSliceNdcX: 0,
      prevSliceNdcY: 0,
      slicing: false,
    };
    spaceKeysRef.current = { left: false, right: false };
    hapticTap('medium');
    playFlipSfx('pop');
    setScore(0);
    setStatusText(
      game.variant === 'fruit_blade'
        ? 'Swipe mid-air 3D orbs · Skip red mines'
        : game.variant === 'orbital_defense'
          ? 'Aim 360° plasma turret (Drag or ←/→)'
          : 'Pilot in 3D space (Drag or ←/→ / A/D)',
    );
    phaseRef.current = 'playing';
    setPhase('playing');
    setRunId((n) => n + 1);
  };

  useEffect(() => {
    if (!isNearby || !mountRef.current) return undefined;
    const stage = mountFlipThreeStage(mountRef.current, {
      fov: 54,
      bgColor: 0x050814,
      fogColor: 0x0a1026,
      fogDensity: 0.014,
      skyColors: { top: 0x03050d, horizon: 0x1e1b4b, bottom: 0x040711 },
      keyColor: 0xfef3c7,
      rimColor: 0x38bdf8,
      envIntensity: 0.34,
      enableBloom: true,
      bloomThreshold: 1.32,
      bloomStrength: 0.2,
    });
    const { scene, camera, maxAnisotropy } = stage;
    const variant = game.variant;

    const dust = createVolumetricDustSystem(130, 18, 14, 30, 0x93c5fd);
    scene.add(dust);

    const sparks = createTrailParticleSystem(72, 0x38bdf8, 0.36, 0.45);
    scene.add(sparks.points);

    const planetMaps = makePbrPlanetMaps(
      variant === 'fruit_blade' ? '#1e3a8a' : '#312e81',
      '#38bdf8',
      '#60a5fa',
      maxAnisotropy,
    );
    const backdropPlanet = new THREE.Mesh(
      new THREE.SphereGeometry(5.6, 26, 24),
      new THREE.MeshStandardMaterial({
        map: planetMaps.map,
        normalMap: planetMaps.normalMap,
        roughnessMap: planetMaps.roughnessMap,
        emissiveMap: planetMaps.emissiveMap,
        emissive: new THREE.Color('#60a5fa'),
        emissiveIntensity: 0.35,
        roughness: 0.85,
        metalness: 0.08,
      }),
    );
    backdropPlanet.position.set(-7.2, 5.5, -22);
    scene.add(backdropPlanet);
    const planetHalo = new THREE.Mesh(
      new THREE.TorusGeometry(7.2, 0.14, 8, 42).rotateX(Math.PI * 0.42),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.35 }),
    );
    planetHalo.position.copy(backdropPlanet.position);
    scene.add(planetHalo);

    const floorTex = makeNeonGridTexture('#6366F1', '#060A18', maxAnisotropy);
    floorTex.repeat.set(6, 8);
    if (variant !== 'fruit_blade') {
      const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(22, 32).rotateX(-Math.PI / 2),
        new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.45, metalness: 0.3 }),
      );
      floor.position.set(0, -0.4, -4);
      floor.receiveShadow = true;
      scene.add(floor);
    }

    // Player Hero 3D Model
    let hero: THREE.Group;
    let turretPivot: THREE.Group | null = null;
    if (variant === 'orbital_defense') {
      hero = new THREE.Group();
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(1.1, 1.4, 0.7, 16),
        new THREE.MeshPhysicalMaterial({ color: 0x0ea5e9, metalness: 0.75, roughness: 0.2 }),
      );
      turretPivot = new THREE.Group();
      turretPivot.position.y = 0.5;
      const barrel = new THREE.Mesh(
        createBeveledBoxGeometry(0.32, 0.28, 1.6, 0.05),
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.9, roughness: 0.15 }),
      );
      barrel.position.z = -0.65;
      const beam = createVolumetricBeamMesh(0x06b6d4, 0.08, 1.2, 6, 0.18);
      beam.rotation.x = Math.PI / 2;
      beam.position.z = -1.4;
      turretPivot.add(barrel, beam);
      hero.add(base, turretPivot);
    } else if (variant === 'meteor_rain') {
      hero = createCyberRunnerModel({ suitColor: 0xef4444, accentColor: 0xfacc15 }).group;
      hero.position.set(0, -0.3, 4.5);
    } else if (variant === 'cyber_catcher') {
      hero = new THREE.Group();
      const tray = new THREE.Mesh(
        createBeveledBoxGeometry(2.6, 0.45, 1.2, 0.1),
        new THREE.MeshPhysicalMaterial({ color: 0x10b981, metalness: 0.5, roughness: 0.18, clearcoat: 1 }),
      );
      const rim = new THREE.Mesh(
        createBeveledBoxGeometry(2.8, 0.16, 1.32, 0.04),
        new THREE.MeshStandardMaterial({
          color: 0x34d399,
          emissive: 0x10b981,
          emissiveIntensity: 0.55,
          roughness: 0.25,
        }),
      );
      rim.position.y = 0.22;
      hero.add(tray, rim);
      hero.position.set(0, 0, 5.2);
    } else if (variant === 'fruit_blade') {
      hero = new THREE.Group();
      hero.visible = false;
    } else {
      hero = createStarfighterModel(variant === 'star_blaster' ? 0x6366f1 : 0xfb923c, 0x38bdf8);
      hero.position.set(0, 0.2, 5.2);
    }
    scene.add(hero);

    interface Entity3D {
      x: number;
      y: number;
      z: number;
      vx: number;
      vy: number;
      vz: number;
      kind: 'good' | 'bad' | 'bonus';
      mesh: THREE.Mesh;
    }
    const entities: Entity3D[] = [];
    const bullets: THREE.Mesh[] = [];
    const bulletGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.75, 8);
    bulletGeo.rotateX(Math.PI / 2);
    const bulletMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });

    const rockGeo = new THREE.IcosahedronGeometry(0.75, 0);
    const gemGeo = new THREE.OctahedronGeometry(0.68, 0);
    const bombGeo = new THREE.DodecahedronGeometry(0.68, 0);

    let px = 0;
    let turretAng = 0;
    let shootT = 0;
    let spawnT = 0;
    let localScore = 0;
    let lives = 3;
    let clock = 0;

    if (variant === 'orbital_defense') {
      camera.position.set(0, 14, 7.5);
      camera.lookAt(0, 0, 0);
    } else if (variant === 'fruit_blade') {
      camera.position.set(0, 1.5, 12.5);
      camera.lookAt(0, 1.5, 0);
    } else {
      camera.position.set(0, 6.2, 11.8);
      camera.lookAt(0, 0.4, -2);
    }

    const disposeEntityMesh = (mesh: THREE.Mesh) => {
      scene.remove(mesh);
      if (!mesh.userData.sharedGeo && mesh.geometry) {
        mesh.geometry.dispose();
      }
      if (mesh.material) {
        if (Array.isArray(mesh.material)) {
          mesh.material.forEach((m) => m.dispose());
        } else {
          mesh.material.dispose();
        }
      }
    };

    stage.startLoop((dt) => {
      sparks.update(dt, 0);
      backdropPlanet.rotation.y += dt * 0.06;
      if (phaseRef.current === 'playing') {
        clock += dt;
        const diff = 1 + Math.min(2, clock * 0.035);

        const keyDir = (spaceKeysRef.current.right ? 1 : 0) - (spaceKeysRef.current.left ? 1 : 0);
        if (keyDir !== 0) {
          if (variant === 'orbital_defense' && turretPivot) {
            turretAng += keyDir * dt * 3.2;
            turretPivot.rotation.y = -turretAng;
          } else if (variant !== 'fruit_blade') {
            const prevPx = px;
            px = clamp(px + keyDir * 9.5 * dt, -4.6, 4.6);
            hero.position.x = px;
            hero.rotation.z = THREE.MathUtils.clamp((prevPx - px) * 1.4, -0.45, 0.45);
          }
        } else if (ctrlRef.current.down) {
          if (variant === 'orbital_defense' && turretPivot) {
            turretAng = Math.atan2(ctrlRef.current.nx - 0.5, -(ctrlRef.current.ny - 0.5));
            turretPivot.rotation.y = -turretAng;
          } else if (variant !== 'fruit_blade') {
            const targetX = (ctrlRef.current.nx - 0.5) * 9.5;
            const prevPx = px;
            px = THREE.MathUtils.damp(px, targetX, 14, dt);
            hero.position.x = px;
            hero.rotation.z = THREE.MathUtils.clamp((prevPx - px) * 1.4, -0.45, 0.45);
          }
        } else if (variant !== 'fruit_blade') {
          hero.rotation.z = THREE.MathUtils.damp(hero.rotation.z, 0, 10, dt);
        }

        if (variant === 'star_blaster' || variant === 'asteroid_belt' || variant === 'orbital_defense') {
          shootT += dt;
          if (shootT >= 0.2) {
            shootT = 0;
            const bm = new THREE.Mesh(bulletGeo, bulletMat);
            if (variant === 'orbital_defense') {
              bm.position.set(Math.sin(turretAng) * 1.1, 0.5, -Math.cos(turretAng) * 1.1);
              bm.rotation.y = -turretAng;
              (bm as unknown as { vx: number; vz: number }).vx = Math.sin(turretAng) * 20;
              (bm as unknown as { vx: number; vz: number }).vz = -Math.cos(turretAng) * 20;
            } else {
              bm.position.set(px, 0.25, 4.1);
              (bm as unknown as { vx: number; vz: number }).vx = 0;
              (bm as unknown as { vx: number; vz: number }).vz = -22;
            }
            scene.add(bm);
            bullets.push(bm);
          }
        }

        spawnT += dt;
        if (spawnT >= clamp(0.85 / diff, 0.34, 0.9)) {
          spawnT = 0;
          if (variant === 'fruit_blade') {
            const isBomb = Math.random() < 0.22;
            const col = isBomb ? 0xef4444 : [0xf59e0b, 0x22c55e, 0x38bdf8, 0xec4899][Math.floor(Math.random() * 4)];
            const m = new THREE.Mesh(
              isBomb ? bombGeo : gemGeo,
              new THREE.MeshPhysicalMaterial({ color: col, metalness: 0.35, roughness: 0.16, clearcoat: 1 }),
            );
            m.userData.sharedGeo = true;
            const sx = (Math.random() - 0.5) * 6.5;
            m.position.set(sx, -4.5, (Math.random() - 0.5) * 1.5);
            scene.add(m);
            entities.push({
              x: sx,
              y: -4.5,
              z: m.position.z,
              vx: -sx * 0.35 + (Math.random() - 0.5) * 1.5,
              vy: 12.2 + Math.random() * 2.8,
              vz: 0,
              kind: isBomb ? 'bad' : 'good',
              mesh: m,
            });
          } else if (variant === 'orbital_defense') {
            const ang = Math.random() * Math.PI * 2;
            const m = new THREE.Mesh(
              rockGeo,
              new THREE.MeshPhysicalMaterial({ color: 0xf43f5e, roughness: 0.35, metalness: 0.4 }),
            );
            m.userData.sharedGeo = true;
            const sx = Math.cos(ang) * 11;
            const sz = Math.sin(ang) * 11;
            m.position.set(sx, 0.5, sz);
            scene.add(m);
            entities.push({
              x: sx,
              y: 0.5,
              z: sz,
              vx: -Math.cos(ang) * (2.6 + diff * 0.8),
              vy: 0,
              vz: -Math.sin(ang) * (2.6 + diff * 0.8),
              kind: 'bad',
              mesh: m,
            });
          } else {
            const isGood = (variant === 'cyber_catcher' || variant === 'meteor_rain') && Math.random() < (variant === 'cyber_catcher' ? 0.72 : 0.18);
            const m = isGood
              ? new THREE.Mesh(
                  gemGeo,
                  new THREE.MeshPhysicalMaterial({ color: 0x22c55e, metalness: 0.45, roughness: 0.2, clearcoat: 0.8 }),
                )
              : createSculptedRockMesh(0.76, variant === 'star_blaster' ? 'granite' : 'sandstone', clock * 3, maxAnisotropy);
            if (isGood) m.userData.sharedGeo = true;
            const sx = (Math.random() - 0.5) * 8.6;
            const sy = variant === 'meteor_rain' ? 12 : 0.4;
            const sz = variant === 'meteor_rain' ? 4.5 : -13;
            m.position.set(sx, sy, sz);
            m.castShadow = true;
            scene.add(m);
            entities.push({
              x: sx,
              y: sy,
              z: sz,
              vx: 0,
              vy: variant === 'meteor_rain' ? -(7.5 + diff * 1.4) : 0,
              vz: variant === 'meteor_rain' ? 0 : 6.2 + diff * 1.4,
              kind: isGood ? 'good' : 'bad',
              mesh: m,
            });
          }
        }

        for (let i = bullets.length - 1; i >= 0; i--) {
          const b = bullets[i] as THREE.Mesh & { vx: number; vz: number };
          b.position.x += b.vx * dt;
          b.position.z += b.vz * dt;
          if (Math.hypot(b.position.x, b.position.z) > 22) {
            scene.remove(b);
            bullets.splice(i, 1);
          }
        }

        for (let i = entities.length - 1; i >= 0; i--) {
          const e = entities[i];
          e.x += e.vx * dt;
          e.y += e.vy * dt;
          e.z += e.vz * dt;
          if (variant === 'fruit_blade') e.vy -= 12.5 * dt;
          e.mesh.position.set(e.x, e.y, e.z);
          e.mesh.rotation.x += dt * 2.5;
          e.mesh.rotation.y += dt * 2.8;

          // Bullet hits
          let destroyed = false;
          for (let bi = bullets.length - 1; bi >= 0; bi--) {
            const b = bullets[bi];
            if (Math.hypot(b.position.x - e.x, b.position.z - e.z) < 0.95) {
              scene.remove(b);
              bullets.splice(bi, 1);
              for (let k = 0; k < 5; k++) {
                sparks.emit(e.x, e.y, e.z, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 6, 0.35);
              }
              disposeEntityMesh(e.mesh);
              entities.splice(i, 1);
              localScore += 10;
              setScore(localScore);
              playFlipSfx('coin');
              destroyed = true;
              break;
            }
          }
          if (destroyed) continue;

          // Fruit blade swept segment slash test in NDC so fast swipes never skip targets
          if (variant === 'fruit_blade' && ctrlRef.current.slicing) {
            _v1.set(e.x, e.y, e.z).project(camera);
            const ax = ctrlRef.current.prevSliceNdcX;
            const ay = ctrlRef.current.prevSliceNdcY;
            const bxN = ctrlRef.current.sliceNdcX;
            const byN = ctrlRef.current.sliceNdcY;
            const abx = bxN - ax;
            const aby = byN - ay;
            const lenSq = abx * abx + aby * aby;
            const tSeg = lenSq > 1e-6 ? clamp(((_v1.x - ax) * abx + (_v1.y - ay) * aby) / lenSq, 0, 1) : 0;
            const closestX = ax + abx * tSeg;
            const closestY = ay + aby * tSeg;
            if (Math.hypot(_v1.x - closestX, _v1.y - closestY) < 0.25) {
              for (let k = 0; k < 6; k++) {
                sparks.emit(e.x, e.y, e.z, (Math.random() - 0.5) * 7, (Math.random() - 0.2) * 5, (Math.random() - 0.5) * 4, 0.4);
              }
              disposeEntityMesh(e.mesh);
              entities.splice(i, 1);
              if (e.kind === 'bad') {
                finishGame(localScore, 'Sliced a spiked mine!');
                return;
              }
              localScore += 12;
              setScore(localScore);
              playFlipSfx('coin');
              hapticTap('light');
              continue;
            }
          }

          // Hero collision
          if (variant !== 'fruit_blade') {
            const distToHero =
              variant === 'orbital_defense'
                ? Math.hypot(e.x, e.z)
                : variant === 'meteor_rain'
                  ? Math.hypot(e.x - hero.position.x, e.y - 0.5)
                  : Math.hypot(e.x - hero.position.x, e.z - hero.position.z);
            if (distToHero < (variant === 'cyber_catcher' ? 1.5 : 1.15)) {
              disposeEntityMesh(e.mesh);
              entities.splice(i, 1);
              if (e.kind === 'good') {
                localScore += 12;
                setScore(localScore);
                playFlipSfx('coin');
                hapticTap('light');
              } else {
                lives -= 1;
                playFlipSfx('fail');
                hapticTap('medium');
                setStatusText(`${lives} shield${lives === 1 ? '' : 's'} left`);
                if (lives <= 0) {
                  finishGame(localScore, 'Hull shields lost!');
                  return;
                }
              }
              continue;
            }
          }

          if (e.y < -6.5 || e.z > 10) {
            disposeEntityMesh(e.mesh);
            entities.splice(i, 1);
            if (variant === 'meteor_rain') {
              localScore += 2;
              setScore(localScore);
            }
          }
        }
      }
      ctrlRef.current.slicing = false;
      ctrlRef.current.prevSliceNdcX = ctrlRef.current.sliceNdcX;
      ctrlRef.current.prevSliceNdcY = ctrlRef.current.sliceNdcY;
    });

    return () => stage.dispose();
  }, [finishGame, game.variant, isNearby, runId]);

  const handlePointer = (clientX: number, clientY: number, down: boolean, isStart = false) => {
    const el = mountRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const nx = (clientX - r.left) / Math.max(1, r.width);
    const ny = (clientY - r.top) / Math.max(1, r.height);
    const ndcX = nx * 2 - 1;
    const ndcY = -(ny * 2 - 1);
    ctrlRef.current.nx = nx;
    ctrlRef.current.ny = ny;
    ctrlRef.current.down = down;
    if (down) {
      if (isStart || !ctrlRef.current.slicing) {
        ctrlRef.current.prevSliceNdcX = isStart ? ndcX : ctrlRef.current.sliceNdcX;
        ctrlRef.current.prevSliceNdcY = isStart ? ndcY : ctrlRef.current.sliceNdcY;
      }
      ctrlRef.current.slicing = true;
      ctrlRef.current.sliceNdcX = ndcX;
      ctrlRef.current.sliceNdcY = ndcY;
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
      {isNearby ? (
        <div
          ref={mountRef}
          className="relative flex-1 min-h-0 touch-none"
          onPointerDown={(e) => {
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // ignore
            }
            handlePointer(e.clientX, e.clientY, true, true);
          }}
          onPointerMove={(e) => {
            if (ctrlRef.current.down || e.buttons > 0 || e.pointerType === 'touch') {
              handlePointer(e.clientX, e.clientY, true, false);
            }
          }}
          onPointerUp={() => {
            ctrlRef.current.down = false;
            ctrlRef.current.slicing = false;
          }}
          onPointerCancel={() => {
            ctrlRef.current.down = false;
            ctrlRef.current.slicing = false;
          }}
        />
      ) : (
        <StagePlaceholder title={game.title} accent={game.accent} />
      )}
    </FlipGameShell>
  );
}

// ============================================================================
// SUB-ENGINE C: RUNNERS, HELIX SPIRAL, WARP TUNNEL & CROSSY CAMPUS 3D
// ============================================================================
function RunnerPortal3DStage({
  game,
  isActive,
  isNearby = true,
  onReward,
  onNextCard,
  onGameActiveChange,
}: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [statusText, setStatusText] = useState('');
  const [runId, setRunId] = useState(0);

  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef<ShellPhase>('idle');
  const actRef = useRef({ tapped: false, holding: false, left: false, right: false, ptrX: 0.5, ptrActive: false });

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    if (!isActive && phaseRef.current === 'playing') {
      phaseRef.current = 'paused';
      setPhase('paused');
    }
  }, [isActive]);

  const finishGame = useCallback(
    (finalScore: number, reason: string) => {
      phaseRef.current = 'over';
      setPhase('over');
      setScore(finalScore);
      setBest(saveFlipGameBest(game.id, finalScore));
      playFlipSfx(finalScore >= 30 ? 'win' : 'fail');
      hapticTap(finalScore >= 30 ? 'success' : 'medium');
      onReward(`${game.title}: ${reason}`, Math.min(85, Math.max(15, Math.round(finalScore * 0.7))));
    },
    [game.id, game.title, onReward],
  );

  useEffect(() => {
    if (!isActive) {
      actRef.current.left = false;
      actRef.current.right = false;
      actRef.current.holding = false;
    }
  }, [isActive]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (!isActive || phaseRef.current !== 'playing') return;
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        actRef.current.left = true;
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        actRef.current.right = true;
      } else if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        actRef.current.tapped = true;
        actRef.current.holding = true;
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') actRef.current.left = false;
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') actRef.current.right = false;
      if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') actRef.current.holding = false;
    };
    const clearAct = () => {
      actRef.current.left = false;
      actRef.current.right = false;
      actRef.current.holding = false;
      actRef.current.ptrActive = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', clearAct);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', clearAct);
    };
  }, [isActive]);

  const startGame = () => {
    actRef.current = { tapped: false, holding: false, left: false, right: false, ptrX: 0.5, ptrActive: false };
    hapticTap('medium');
    playFlipSfx('pop');
    setScore(0);
    setStatusText(game.tagline);
    phaseRef.current = 'playing';
    setPhase('playing');
    setRunId((n) => n + 1);
  };

  useEffect(() => {
    if (!isNearby || !mountRef.current) return undefined;
    const variant = game.variant;

    // Tailored dynamic atmospheric sky dome + lighting per game (zero washed-out whites)
    const stageConfig = (() => {
      switch (variant) {
        case 'sky_hopper':
          return {
            fov: 52,
            bgColor: 0x0c4a6e,
            fogColor: 0x38bdf8,
            fogDensity: 0.011,
            exposure: 0.88,
            envIntensity: 0.36,
            hemiSkyColor: 0xbae6fd,
            hemiGroundColor: 0x475569,
            hemiIntensity: 0.48,
            keyColor: 0xfff3c4,
            keyIntensity: 1.4,
            rimColor: 0xfde68a,
            rimIntensity: 0.46,
            skyColors: {
              top: 0x0c4a6e,
              horizon: 0x7dd3fc,
              bottom: 0xfef3c7,
              sunColor: 0xfff3c4,
              sunDir: [0.35, 0.36, -0.86] as [number, number, number],
              cloudSpeed: 0.075,
              starAmount: 0.0,
              auroraStrength: 0.0,
            },
          };
        case 'gravity_flip':
          return {
            fov: 52,
            bgColor: 0x050919,
            fogColor: 0x0f1b3d,
            fogDensity: 0.016,
            exposure: 0.9,
            envIntensity: 0.32,
            keyColor: 0xe0f2fe,
            keyIntensity: 1.38,
            rimColor: 0x38bdf8,
            rimIntensity: 0.65,
            skyColors: {
              top: 0x040717,
              horizon: 0x172554,
              bottom: 0x0a051d,
              sunColor: 0x38bdf8,
              sunDir: [0.1, 0.16, -0.98] as [number, number, number],
              cloudSpeed: 0.025,
              starAmount: 0.42,
              auroraStrength: 0.72,
              auroraColor: 0x38bdf8,
            },
          };
        case 'jetpack_cavern':
          return {
            fov: 54,
            bgColor: 0x0f0b14,
            fogColor: 0x2b160c,
            fogDensity: 0.02,
            exposure: 0.9,
            keyColor: 0xfdba74,
            keyIntensity: 1.35,
            rimColor: 0x22d3ee,
            rimIntensity: 0.6,
            skyColors: {
              top: 0x0b1724,
              horizon: 0x451a03,
              bottom: 0x1c0a04,
              sunColor: 0xfb923c,
              sunDir: [0.22, 0.08, -0.96] as [number, number, number],
              cloudSpeed: 0.03,
              auroraStrength: 0.45,
              auroraColor: 0xfb923c,
            },
          };
        case 'spike_dash':
          return {
            fov: 54,
            bgColor: 0x180a2e,
            fogColor: 0x4c1d4f,
            fogDensity: 0.014,
            exposure: 0.9,
            keyColor: 0xfed7aa,
            keyIntensity: 1.35,
            rimColor: 0xf43f5e,
            rimIntensity: 0.6,
            skyColors: {
              top: 0x140b2e,
              horizon: 0x9d174d,
              bottom: 0x12061e,
              sunColor: 0xfb923c,
              sunDir: [0.28, 0.12, -0.95] as [number, number, number],
              cloudSpeed: 0.04,
              starAmount: 0.35,
              auroraStrength: 0.38,
              auroraColor: 0xf43f5e,
            },
          };
        case 'orbit_hop':
          return {
            fov: 54,
            bgColor: 0x020510,
            fogColor: 0x070d24,
            fogDensity: 0.009,
            exposure: 0.92,
            keyColor: 0xe0f2fe,
            keyIntensity: 1.45,
            rimColor: 0x38bdf8,
            rimIntensity: 0.62,
            skyColors: {
              top: 0x02040a,
              horizon: 0x0c142e,
              bottom: 0x02040a,
              sunColor: 0x7dd3fc,
              sunDir: [-0.45, 0.32, -0.83] as [number, number, number],
              cloudSpeed: 0.012,
              starAmount: 1.0,
              auroraStrength: 0.52,
              auroraColor: 0x38bdf8,
            },
          };
        case 'spiral_drop':
          return {
            fov: 52,
            bgColor: 0x0f172a,
            fogColor: 0x2b1b29,
            fogDensity: 0.015,
            exposure: 0.9,
            keyColor: 0xfef3c7,
            keyIntensity: 1.42,
            rimColor: 0xfbbf24,
            rimIntensity: 0.55,
            skyColors: {
              top: 0x0f172a,
              horizon: 0x7c2d12,
              bottom: 0x0b1120,
              sunColor: 0xfde68a,
              sunDir: [0.3, 0.28, -0.91] as [number, number, number],
              cloudSpeed: 0.05,
              starAmount: 0.2,
              auroraStrength: 0.22,
              auroraColor: 0xfbbf24,
            },
          };
        case 'crossy_campus':
          return {
            fov: 52,
            bgColor: 0x1e293b,
            fogColor: 0x475569,
            fogDensity: 0.012,
            exposure: 0.88,
            hemiSkyColor: 0xfde68a,
            hemiGroundColor: 0x1e293b,
            hemiIntensity: 0.46,
            keyColor: 0xffedd5,
            keyIntensity: 1.45,
            rimColor: 0x38bdf8,
            rimIntensity: 0.42,
            skyColors: {
              top: 0x1e3a5f,
              horizon: 0x9a3412,
              bottom: 0x1f2937,
              sunColor: 0xfde68a,
              sunDir: [-0.25, 0.22, -0.94] as [number, number, number],
              cloudSpeed: 0.045,
            },
          };
        default: // warp_tunnel
          return {
            fov: 58,
            bgColor: 0x050716,
            fogColor: 0x1e1b4b,
            fogDensity: 0.016,
            exposure: 0.92,
            keyColor: 0xe0e7ff,
            keyIntensity: 1.4,
            rimColor: 0xc084fc,
            rimIntensity: 0.68,
            skyColors: {
              top: 0x040512,
              horizon: 0x312e81,
              bottom: 0x040512,
              sunColor: 0xc084fc,
              sunDir: [0, 0.05, -1] as [number, number, number],
              cloudSpeed: 0.06,
              starAmount: 0.92,
              auroraStrength: 0.68,
              auroraColor: 0xc084fc,
            },
          };
      }
    })();

    const stage = mountFlipThreeStage(mountRef.current, stageConfig);
    const { scene, camera, maxAnisotropy, skyMaterial } = stage;

    let localScore = 0;
    let clock = 0;
    let ry = 0;
    let rvy = 0;
    let gravDir = 1;
    let camShake = 0;
    let flipAngle = 0;
    let squash = 1;

    // -----------------------------------------------------------------------
    // SHARED PER-VARIANT ARRAYS (No stray cars outside crossy_campus!)
    // -----------------------------------------------------------------------
    const tunnelRings: { mesh: THREE.Group; z: number; gapAng: number; scored: boolean }[] = [];
    const helixPivot = new THREE.Group();
    const helixDiscs: { group: THREE.Group; y: number; gapAng: number; cleared: boolean }[] = [];
    const helixRingsBg: THREE.Mesh[] = [];
    const planets = [
      { x: 0, y: -3.2, r: 0.92, orbitR: 2.1, col: 0x38bdf8, ringCol: 0x7dd3fc },
      { x: 2.1, y: 0.6, r: 0.86, orbitR: 1.9, col: 0xf472b6, ringCol: 0xfbbf24 },
      { x: -1.8, y: 4.4, r: 0.88, orbitR: 1.95, col: 0x34d399, ringCol: 0xa78bfa },
    ];
    const planetMeshes: THREE.Group[] = [];
    const aimDots: THREE.Mesh[] = [];
    let planetIdx = 0;
    let orbitAng = 0;
    let podFlying = false;
    let podX = 0;
    let podY = -1;
    let podVx = 0;
    let podVy = 0;

    // Sky hopper pads + dynamic parallax props
    interface HopPad {
      group: THREE.Group;
      kind: 'normal' | 'boost' | 'moving';
      moveDir: number;
      moveSpeed: number;
      pulse: number;
    }
    const hopPads: HopPad[] = [];
    const skyClouds: { g: THREE.Group; drift: number }[] = [];
    const skyIslands: { g: THREE.Group; drift: number }[] = [];
    const skyBalloons: { g: THREE.Group; baseX: number; phase: number; speed: number }[] = [];
    let hopX = 0;
    let hopY = -1.6;
    let hopVy = 11.2;

    // Gravity flipper / Jetpack cavern / Spike dash parallax props
    const corridorArches: THREE.Group[] = [];
    const cavernPillars: { mesh: THREE.Mesh; speed: number; isTop: boolean }[] = [];
    const polarityMats: THREE.MeshStandardMaterial[] = [];
    const dustSystem = createVolumetricDustSystem(
      variant === 'warp_tunnel' ? 140 : 95,
      20,
      14,
      variant === 'warp_tunnel' ? 38 : 16,
      variant === 'sky_hopper' ? 0xfef3c7 : variant === 'jetpack_cavern' ? 0xfb923c : variant === 'spike_dash' ? 0xf43f5e : 0x7dd3fc,
    );
    const trail =
      variant === 'gravity_flip' || variant === 'jetpack_cavern' || variant === 'sky_hopper'
        ? createTrailParticleSystem(
            48,
            variant === 'jetpack_cavern' ? 0xfb923c : variant === 'sky_hopper' ? 0xbae6fd : 0x38bdf8,
            0.34,
            0.52,
          )
        : null;
    if (trail) scene.add(trail.points);

    // Crossy Campus traffic cars — STRICTLY ONLY spawned for crossy_campus!
    let crossCol = 0;
    let crossRow = 0;
    let crossRunner: THREE.Group | null = null;
    const lanes: { row: number; dir: number; speed: number; carX: number; mesh: THREE.Group }[] = [];

    // Active obstacles (uses bespoke 3D models)
    const obsList: { x: number; y: number; w: number; h: number; scored: boolean; obj: THREE.Object3D }[] = [];

    // Hero rig references per game
    let skyBot: ReturnType<typeof createSkyHopperBotModel> | null = null;
    let gravBot: ReturnType<typeof createGravityRunnerModel> | null = null;
    let orbitCap: ReturnType<typeof createOrbitalCapsuleModel> | null = null;
    let cavernMech: ReturnType<typeof createCavernMechModel> | null = null;
    let spikeCore: THREE.Mesh | null = null;
    let heroObj: THREE.Object3D;

    // Color helpers for dynamic sky/polarity transitions
    const colA = new THREE.Color();
    const colB = new THREE.Color();
    const colCyan = new THREE.Color(0x38bdf8);
    const colPink = new THREE.Color(0xf43f5e);
    const skyDayTop = new THREE.Color(0x0c4a6e);
    const skyDayHor = new THREE.Color(0x7dd3fc);
    const skySetTop = new THREE.Color(0x312e81);
    const skySetHor = new THREE.Color(0xfb923c);
    const skyAstroTop = new THREE.Color(0x040717);
    const skyAstroHor = new THREE.Color(0x6366f1);

    if (variant === 'warp_tunnel') {
      scene.add(dustSystem);
      camera.position.set(0, 0, 8.2);
      camera.lookAt(0, 0, -28);
      heroObj = createStarfighterModel(0xe2e8f0, 0xc084fc);
      heroObj.scale.setScalar(0.55);
      scene.add(heroObj);

      const warpTech = makePbrTechPanelMaps('#312e81', '#c084fc', maxAnisotropy);
      const ringMainGeo = new THREE.TorusGeometry(3.2, 0.28, 16, 48, Math.PI * 1.45);
      const ringTrimGeo = new THREE.TorusGeometry(3.52, 0.08, 12, 48, Math.PI * 1.45);
      const ringMat = new THREE.MeshPhysicalMaterial({
        map: warpTech.map,
        normalMap: warpTech.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: warpTech.roughnessMap,
        emissiveMap: warpTech.emissiveMap,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 1.4,
        metalness: 0.72,
        roughness: 0.72,
        clearcoat: 0.9,
      });
      const trimMat = new THREE.MeshStandardMaterial({ color: 0xc084fc, emissive: 0xa855f7, emissiveIntensity: 1.55 });
      for (let i = 0; i < 7; i++) {
        const rg = new THREE.Group();
        const rMain = new THREE.Mesh(ringMainGeo, ringMat);
        rMain.castShadow = true;
        rMain.receiveShadow = true;
        rg.add(rMain, new THREE.Mesh(ringTrimGeo, trimMat));
        // End-cap emitter nodes showing the safe gap clearly
        [0, Math.PI * 1.45].forEach((ang) => {
          const cap = new THREE.Mesh(
            new THREE.SphereGeometry(0.24, 18, 14),
            new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0ea5e9, emissiveIntensity: 1.7 }),
          );
          cap.position.set(Math.cos(ang) * 3.2, Math.sin(ang) * 3.2, 0);
          rg.add(cap);
        });
        const z = -12 - i * 8;
        const ga = i * 1.1;
        rg.position.z = z;
        rg.rotation.z = ga;
        scene.add(rg);
        tunnelRings.push({ mesh: rg, z, gapAng: ga, scored: false });
      }
    } else if (variant === 'spiral_drop') {
      scene.add(dustSystem);
      scene.add(helixPivot);
      heroObj = createHelixStrikerModel(0xfbbf24);
      heroObj.position.set(0, 5.2, 1.65);
      scene.add(heroObj);

      // Machined central tower column with PBR tech armor & illuminated floor rings
      const towerTech = makePbrTechPanelMaps('#1e293b', '#fbbf24', maxAnisotropy);
      towerTech.map.repeat.set(2, 6);
      towerTech.normalMap.repeat.set(2, 6);
      towerTech.roughnessMap.repeat.set(2, 6);
      towerTech.emissiveMap.repeat.set(2, 6);
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.66, 0.66, 26, 36),
        new THREE.MeshStandardMaterial({
          map: towerTech.map,
          normalMap: towerTech.normalMap,
          normalScale: new THREE.Vector2(0.85, 0.85),
          roughnessMap: towerTech.roughnessMap,
          emissiveMap: towerTech.emissiveMap,
          emissive: new THREE.Color(0xffffff),
          emissiveIntensity: 1.0,
          metalness: 0.85,
          roughness: 0.72,
        }),
      );
      pole.castShadow = true;
      pole.receiveShadow = true;
      helixPivot.add(pole);
      const collarMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, emissive: 0xd97706, emissiveIntensity: 1.15 });
      for (let c = -6; c <= 6; c += 2) {
        const colRing = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.04, 12, 36), collarMat);
        colRing.rotation.x = Math.PI / 2;
        colRing.position.y = c;
        helixPivot.add(colRing);
      }

      // Distant parallax atrium rings
      const bgRingGeo = new THREE.TorusGeometry(7.2, 0.14, 12, 56);
      const bgRingMat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.45,
        metalness: 0.65,
        roughness: 0.35,
      });
      for (let b = 0; b < 5; b++) {
        const br = new THREE.Mesh(bgRingGeo, bgRingMat);
        br.rotation.x = Math.PI / 2;
        br.position.y = -6 + b * 4.2;
        scene.add(br);
        helixRingsBg.push(br);
      }

      // Sculpted bevel-lipped helix wedge slabs with PBR panel textures
      const slabTech = makePbrTechPanelMaps('#334155', '#f59e0b', maxAnisotropy);
      const segGeo = new THREE.CylinderGeometry(2.65, 2.55, 0.34, 42, 1, false, 0, Math.PI * 1.42);
      const rimGeo = new THREE.TorusGeometry(2.64, 0.075, 14, 42, Math.PI * 1.42);
      const segMat = new THREE.MeshPhysicalMaterial({
        map: slabTech.map,
        normalMap: slabTech.normalMap,
        normalScale: new THREE.Vector2(0.75, 0.75),
        roughnessMap: slabTech.roughnessMap,
        emissiveMap: slabTech.emissiveMap,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.85,
        metalness: 0.62,
        roughness: 0.72,
        clearcoat: 0.85,
      });
      const rimMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, emissive: 0xd97706, emissiveIntensity: 1.35, roughness: 0.18 });
      for (let i = 0; i < 6; i++) {
        const dg = new THREE.Group();
        const sm = new THREE.Mesh(segGeo, segMat);
        sm.castShadow = true;
        sm.receiveShadow = true;
        const rm = new THREE.Mesh(rimGeo, rimMat);
        rm.rotation.x = Math.PI / 2;
        rm.position.y = 0.16;
        dg.add(sm, rm);
        const y = 3 - i * 2.4;
        dg.position.y = y;
        const ga = i * 1.3;
        dg.rotation.y = ga;
        helixPivot.add(dg);
        helixDiscs.push({ group: dg, y, gapAng: ga, cleared: false });
      }
      camera.position.set(0, 7.2, 9.1);
      camera.lookAt(0, 1.8, 0);
    } else if (variant === 'orbit_hop') {
      scene.add(dustSystem);
      orbitCap = createOrbitalCapsuleModel();
      heroObj = orbitCap.group;
      scene.add(heroObj);

      planets.forEach((p) => {
        const pg = new THREE.Group();
        const pColHex = `#${p.col.toString(16).padStart(6, '0')}`;
        const rColHex = `#${p.ringCol.toString(16).padStart(6, '0')}`;
        const planetMaps = makePbrPlanetMaps(pColHex, rColHex, '#fef3c7', maxAnisotropy);
        const pm = new THREE.Mesh(
          new THREE.SphereGeometry(p.r, 36, 28),
          new THREE.MeshPhysicalMaterial({
            map: planetMaps.map,
            normalMap: planetMaps.normalMap,
            normalScale: new THREE.Vector2(1.05, 1.05),
            roughnessMap: planetMaps.roughnessMap,
            emissiveMap: planetMaps.emissiveMap,
            emissive: new THREE.Color(0xffffff),
            emissiveIntensity: 0.95,
            roughness: 0.85,
            metalness: 0.18,
            clearcoat: 0.55,
          }),
        );
        pm.castShadow = true;
        pm.receiveShadow = true;
        // Atmospheric Fresnel-like halo shell
        const halo = new THREE.Mesh(
          new THREE.SphereGeometry(p.r * 1.16, 28, 22),
          new THREE.MeshBasicMaterial({ color: p.col, transparent: true, opacity: 0.2, side: THREE.BackSide }),
        );
        // Metallic orbital capture track
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(p.orbitR, 0.045, 12, 64),
          new THREE.MeshStandardMaterial({ color: p.ringCol, emissive: p.ringCol, emissiveIntensity: 0.9, transparent: true, opacity: 0.78 }),
        );
        // Optional tilted planetary ring for rich sci-fi silhouette
        const disc = new THREE.Mesh(
          new THREE.RingGeometry(p.r * 1.24, p.r * 1.56, 48),
          new THREE.MeshBasicMaterial({ color: p.ringCol, transparent: true, opacity: 0.36, side: THREE.DoubleSide }),
        );
        disc.rotation.x = Math.PI * 0.42;
        pg.add(pm, halo, ring, disc);
        pg.position.set(p.x, p.y, 0);
        scene.add(pg);
        planetMeshes.push(pg);
      });

      // Trajectory preview dots when orbiting a planet
      const dotGeo = new THREE.SphereGeometry(0.09, 8, 8);
      const dotMat = new THREE.MeshBasicMaterial({ color: 0xfde68a, transparent: true, opacity: 0.75 });
      for (let i = 0; i < 4; i++) {
        const dm = new THREE.Mesh(dotGeo, dotMat);
        scene.add(dm);
        aimDots.push(dm);
      }
      camera.position.set(0, 1, 13.8);
      camera.lookAt(0, 1, 0);
    } else if (variant === 'sky_hopper') {
      scene.add(dustSystem);
      skyBot = createSkyHopperBotModel();
      skyBot.group.scale.setScalar(0.86);
      heroObj = skyBot.group;
      scene.add(heroObj);

      // Rich dynamic sky parallax layers: floating islands, fluffy cloud banks, hot-air balloons
      for (let i = 0; i < 9; i++) {
        const cl = createVolumetricCloudPuff(0.75 + Math.random() * 0.85, 0xffffff, 0xbae6fd);
        cl.position.set((Math.random() - 0.5) * 18, -6 + i * 2.4, -7 - Math.random() * 9);
        scene.add(cl);
        skyClouds.push({ g: cl, drift: (Math.random() > 0.5 ? 1 : -1) * (0.28 + Math.random() * 0.45) });
      }
      const island1 = createFloatingSkyIsland(0.95);
      island1.position.set(-6.4, -1.2, -11);
      scene.add(island1);
      skyIslands.push({ g: island1, drift: 0.14 });
      const island2 = createFloatingSkyIsland(0.78);
      island2.position.set(6.8, 3.8, -13);
      scene.add(island2);
      skyIslands.push({ g: island2, drift: -0.11 });

      const bal1 = createHotAirBalloonModel(0xf43f5e, 0xfde68a);
      bal1.scale.setScalar(0.72);
      bal1.position.set(-4.6, 2.8, -10.5);
      scene.add(bal1);
      skyBalloons.push({ g: bal1, baseX: -4.6, phase: 0, speed: 0.7 });
      const bal2 = createHotAirBalloonModel(0x8b5cf6, 0x7dd3fc);
      bal2.scale.setScalar(0.55);
      bal2.position.set(5.2, -0.5, -13.5);
      scene.add(bal2);
      skyBalloons.push({ g: bal2, baseX: 5.2, phase: 2.1, speed: 0.55 });

      // Sculpted multi-part spring/cloud jump pads with PBR plating & emissive accents
      const buildPad = (kind: 'normal' | 'boost' | 'moving') => {
        const pg = new THREE.Group();
        const topHex = kind === 'boost' ? '#fde68a' : kind === 'moving' ? '#bae6fd' : '#f1f5f9';
        const rimColor = kind === 'boost' ? 0xf97316 : kind === 'moving' ? 0x0284c7 : 0x10b981;
        const rimHex = `#${rimColor.toString(16).padStart(6, '0')}`;
        const padMaps = makePbrTechPanelMaps(topHex, rimHex, maxAnisotropy);
        const deck = new THREE.Mesh(
          createBeveledBoxGeometry(2.15, 0.28, 1.15, 0.08),
          new THREE.MeshPhysicalMaterial({
            map: padMaps.map,
            normalMap: padMaps.normalMap,
            normalScale: new THREE.Vector2(0.55, 0.55),
            roughnessMap: padMaps.roughnessMap,
            emissiveMap: padMaps.emissiveMap,
            emissive: new THREE.Color(0xffffff),
            emissiveIntensity: kind === 'boost' ? 1.25 : 0.7,
            roughness: 0.72,
            metalness: 0.28,
            clearcoat: 0.9,
          }),
        );
        deck.castShadow = true;
        deck.receiveShadow = true;
        pg.add(deck);
        const trim = new THREE.Mesh(
          createBeveledBoxGeometry(2.26, 0.12, 1.24, 0.04),
          new THREE.MeshStandardMaterial({
            color: rimColor,
            emissive: rimColor,
            emissiveIntensity: kind === 'boost' ? 1.35 : 0.75,
            roughness: 0.24,
          }),
        );
        trim.position.y = -0.09;
        pg.add(trim);
        const thruster = new THREE.Mesh(
          new THREE.CylinderGeometry(0.45, 0.24, 0.16, 12),
          new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.85, roughness: 0.28 }),
        );
        thruster.position.y = -0.22;
        pg.add(thruster);
        const glow = new THREE.Mesh(
          new THREE.ConeGeometry(0.32, 0.46, 10),
          new THREE.MeshBasicMaterial({ color: rimColor, transparent: true, opacity: 0.55 }),
        );
        glow.rotation.x = Math.PI;
        glow.position.y = -0.5;
        pg.add(glow);
        return pg;
      };

      for (let i = 0; i < 8; i++) {
        const kind: 'normal' | 'boost' | 'moving' =
          i === 0 ? 'normal' : i % 5 === 0 ? 'boost' : i % 3 === 0 ? 'moving' : 'normal';
        const pg = buildPad(kind);
        // Wide safe starter pad directly beneath hero on frame 1
        const px = i === 0 ? 0 : (Math.random() - 0.5) * 6.2;
        const py = i === 0 ? -3.1 : -3.1 + i * 1.85;
        pg.position.set(px, py, 0);
        if (i === 0) pg.scale.set(1.45, 1, 1.15);
        scene.add(pg);
        hopPads.push({
          group: pg,
          kind,
          moveDir: Math.random() > 0.5 ? 1 : -1,
          moveSpeed: 1.4 + Math.random() * 1.1,
          pulse: 0,
        });
      }
      hopX = 0;
      hopY = -2.1;
      hopVy = 11.4;
      heroObj.position.set(hopX, hopY, 0);
      camera.position.set(0, 1.4, 12.6);
      camera.lookAt(0, 1.0, 0);
    } else if (variant === 'crossy_campus') {
      scene.add(createHorizonMountainsMesh(0x1f2937, 120, 12, 2.1));
      const roadPbr = makePbrAsphaltMaps(4, maxAnisotropy, 0.55);
      roadPbr.map.repeat.set(2, 4);
      roadPbr.normalMap.repeat.set(2, 4);
      roadPbr.roughnessMap.repeat.set(2, 4);
      const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(18, 30).rotateX(-Math.PI / 2),
        new THREE.MeshStandardMaterial({
          map: roadPbr.map,
          normalMap: roadPbr.normalMap,
          roughnessMap: roadPbr.roughnessMap,
          roughness: 0.94,
        }),
      );
      floor.receiveShadow = true;
      scene.add(floor);
      // Alternating grass shoulder strips & street lamps for golden-hour campus feel
      const turfTex = makeTurfStripeTexture(maxAnisotropy);
      turfTex.repeat.set(1, 6);
      [-10.5, 10.5].forEach((gx) => {
        const grass = new THREE.Mesh(
          new THREE.PlaneGeometry(5, 30).rotateX(-Math.PI / 2),
          new THREE.MeshStandardMaterial({ map: turfTex, roughness: 0.9 }),
        );
        grass.position.set(gx, 0.02, 0);
        scene.add(grass);
      });
      [-8.2, 8.2].forEach((tx, idx) => {
        for (let tz = -10; tz <= 8; tz += 6) {
          const tree = createPineTreeModel(5.2, false);
          tree.position.set(tx, 0, tz);
          scene.add(tree);
        }
        const hall = createCityBuildingChunk(5.5, 11.5, 14, idx === 0 ? 'brick' : 'concrete', maxAnisotropy);
        hall.position.set(tx * 1.48, 0, -4);
        scene.add(hall);
        const lamp = createStreetLampModel(idx === 0 ? -1 : 1, 5.4, 0xfde68a);
        lamp.position.set(tx * 0.9, 0, -2);
        scene.add(lamp);
      });
      // Painted campus zebra crosswalk strip
      const xwalkMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.72 });
      for (let zx = -6; zx <= 6; zx += 2) {
        const stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 2.2).rotateX(-Math.PI / 2), xwalkMat);
        stripe.position.set(zx, 0.03, 5.6);
        scene.add(stripe);
      }
      // Traffic sports cars ONLY belong here in crossy_campus!
      for (let i = 0; i < 7; i++) {
        const dir = i % 2 === 0 ? 1 : -1;
        const carA = createSportsCarModel({
          bodyColor: i % 3 === 0 ? 0xff5c35 : i % 3 === 1 ? 0x38bdf8 : 0xfacc15,
          withHeadlightBeams: true,
        });
        carA.group.scale.setScalar(0.55);
        carA.group.rotation.y = dir > 0 ? -Math.PI / 2 : Math.PI / 2;
        scene.add(carA.group);
        lanes.push({ row: i + 1, dir, speed: 3.4 + (i % 3) * 1.4, carX: -4 + i * 1.6, mesh: carA.group });
      }
      crossRunner = createCyberRunnerModel({ suitColor: 0x16a34a, accentColor: 0xfacc15, maxAnisotropy }).group;
      crossRunner.scale.setScalar(0.68);
      scene.add(crossRunner);
      heroObj = crossRunner;
      camera.position.set(0, 9.5, 8.8);
      camera.lookAt(0, 0, -1.5);
    } else if (variant === 'gravity_flip') {
      scene.add(dustSystem);
      gravBot = createGravityRunnerModel();
      heroObj = gravBot.group;
      ry = -3.45;
      heroObj.position.set(-2.6, ry, 0);
      scene.add(heroObj);

      // Solid machined magnetic top & bottom rails with PBR tech armor + polarity glow strips
      const railTech = makePbrTechPanelMaps('#1e293b', '#38bdf8', maxAnisotropy);
      railTech.map.repeat.set(8, 2);
      railTech.normalMap.repeat.set(8, 2);
      railTech.roughnessMap.repeat.set(8, 2);
      railTech.emissiveMap.repeat.set(8, 2);
      const railBodyMat = new THREE.MeshStandardMaterial({
        map: railTech.map,
        normalMap: railTech.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: railTech.roughnessMap,
        emissiveMap: railTech.emissiveMap,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.9,
        metalness: 0.82,
        roughness: 0.72,
      });
      const stripMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0ea5e9,
        emissiveIntensity: 1.55,
        roughness: 0.18,
      });
      polarityMats.push(stripMat);

      const deckTex = makeNeonGridTexture('#38BDF8', '#071124', maxAnisotropy);
      deckTex.repeat.set(9, 2);
      const deckMat = new THREE.MeshStandardMaterial({ map: deckTex, roughness: 0.38, metalness: 0.55 });
      [-4.25, 4.25].forEach((dy) => {
        const rail = new THREE.Mesh(createBeveledBoxGeometry(28, 0.42, 4.8, 0.06), railBodyMat);
        rail.position.y = dy;
        rail.castShadow = true;
        rail.receiveShadow = true;
        scene.add(rail);
        const strip = new THREE.Mesh(new THREE.BoxGeometry(28, 0.08, 4.9), stripMat);
        strip.position.y = dy - Math.sign(dy) * 0.22;
        scene.add(strip);
        const surface = new THREE.Mesh(new THREE.PlaneGeometry(28, 4.6), deckMat);
        surface.rotation.x = dy < 0 ? -Math.PI / 2 : Math.PI / 2;
        surface.position.y = dy - Math.sign(dy) * 0.23;
        scene.add(surface);
      });

      // Scrolling megastructure reactor arches behind the play plane for parallax depth
      const archMetal = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.84, roughness: 0.36 });
      const archGlow = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0284c7,
        emissiveIntensity: 0.72,
      });
      polarityMats.push(archGlow);
      for (let i = 0; i < 6; i++) {
        const ag = new THREE.Group();
        const topBeam = new THREE.Mesh(createBeveledBoxGeometry(0.6, 0.5, 1.4, 0.05), archMetal);
        topBeam.position.y = 4.6;
        const botBeam = new THREE.Mesh(createBeveledBoxGeometry(0.6, 0.5, 1.4, 0.05), archMetal);
        botBeam.position.y = -4.6;
        const pillar = new THREE.Mesh(createBeveledBoxGeometry(0.55, 9.6, 0.55, 0.05), archMetal);
        pillar.position.z = -3.8;
        const ring = new THREE.Mesh(new THREE.TorusGeometry(3.2, 0.06, 6, 6), archGlow);
        ring.position.z = -6.5;
        ag.add(topBeam, botBeam, pillar, ring);
        ag.position.x = -12 + i * 5.2;
        scene.add(ag);
        corridorArches.push(ag);
      }

      camera.position.set(0, 0.25, 12.6);
      camera.lookAt(0.4, 0, 0);
    } else if (variant === 'jetpack_cavern') {
      scene.add(dustSystem);
      cavernMech = createCavernMechModel();
      heroObj = cavernMech.group;
      heroObj.position.set(-2.6, 0, 0);
      scene.add(heroObj);

      // Scrolling sculpted basalt stalactites & stalagmites framing floor & ceiling
      const rockPbr = makePbrRockMaps('granite', maxAnisotropy);
      rockPbr.map.repeat.set(2, 2);
      const rockMat = new THREE.MeshStandardMaterial({
        map: rockPbr.map,
        normalMap: rockPbr.normalMap,
        roughnessMap: rockPbr.roughnessMap,
        color: 0x475569,
        roughness: 0.92,
      });
      for (let i = 0; i < 14; i++) {
        const isTop = i % 2 === 0;
        const h = 1.6 + Math.random() * 1.4;
        const m = new THREE.Mesh(new THREE.ConeGeometry(1.1 + Math.random() * 0.6, h, 6), rockMat);
        if (isTop) m.rotation.x = Math.PI;
        m.position.set(-11 + i * 1.9, isTop ? 4.8 - h * 0.35 : -4.8 + h * 0.35, -1.6 - Math.random() * 2.5);
        scene.add(m);
        cavernPillars.push({ mesh: m, speed: 5.5 + (i % 3) * 0.8, isTop });
      }
      camera.position.set(0, 0.3, 12.6);
      camera.lookAt(0.4, 0, 0);
    } else {
      // spike_dash: Sunset synthwave canyon + scrolling mountains + bespoke beveled energy cube
      scene.add(dustSystem);
      scene.add(createHorizonMountainsMesh(0x311432, 95, 11, 3.2));
      const trackTex = makeNeonGridTexture('#F43F5E', '#11061D', maxAnisotropy);
      trackTex.repeat.set(10, 2);
      const track = new THREE.Mesh(
        new THREE.PlaneGeometry(30, 5.2).rotateX(-Math.PI / 2),
        new THREE.MeshStandardMaterial({ map: trackTex, roughness: 0.42, metalness: 0.5 }),
      );
      track.position.y = -4.2;
      scene.add(track);
      const railEdgeMat = new THREE.MeshStandardMaterial({ color: 0xf43f5e, emissive: 0xf43f5e, emissiveIntensity: 1.2 });
      const rail = new THREE.Mesh(new THREE.BoxGeometry(30, 0.14, 0.18), railEdgeMat);
      rail.position.set(0, -4.15, 2.55);
      scene.add(rail);

      const cubeGroup = new THREE.Group();
      const outer = new THREE.Mesh(
        createBeveledBoxGeometry(0.84, 0.84, 0.84, 0.14),
        new THREE.MeshPhysicalMaterial({ color: 0x0f172a, metalness: 0.78, roughness: 0.16, clearcoat: 1 }),
      );
      const edgeSrc = new THREE.BoxGeometry(0.86, 0.86, 0.86);
      const frame = new THREE.LineSegments(
        new THREE.EdgesGeometry(edgeSrc),
        new THREE.LineBasicMaterial({ color: 0x38bdf8 }),
      );
      edgeSrc.dispose();
      spikeCore = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.32, 0),
        new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0ea5e9, emissiveIntensity: 1.4 }),
      );
      cubeGroup.add(outer, frame, spikeCore);
      heroObj = cubeGroup;
      ry = -3.6;
      heroObj.position.set(-2.6, ry, 0);
      scene.add(heroObj);
      camera.position.set(0, 0.2, 12.4);
      camera.lookAt(0.5, -0.4, 0);
    }

    let runnerAng = Math.PI * 0.5;
    let spawnT = 0;
    let spikeJumpBuffer = 0;

    stage.startLoop((dt, elapsed) => {
      const tapped = actRef.current.tapped;
      actRef.current.tapped = false;

      // Always keep background world alive (even on title card!)
      if (variant === 'sky_hopper') {
        for (const cl of skyClouds) {
          cl.g.position.x += cl.drift * dt;
          if (cl.g.position.x > 11) cl.g.position.x = -11;
          if (cl.g.position.x < -11) cl.g.position.x = 11;
        }
        for (const b of skyBalloons) {
          b.g.position.x = b.baseX + Math.sin(elapsed * 0.35 + b.phase) * 0.9;
          b.g.position.y += Math.sin(elapsed * b.speed + b.phase) * dt * 0.35;
        }
        for (const isl of skyIslands) {
          isl.g.position.y += Math.sin(elapsed * 0.6 + isl.drift * 8) * dt * 0.22;
        }
        // Smooth altitude sky color shift (azure morning -> sunset peach -> high-altitude aurora)
        if (skyMaterial?.uniforms) {
          const altT = clamp(localScore / 180, 0, 1);
          if (altT < 0.5) {
            const k = altT * 2;
            colA.copy(skyDayTop).lerp(skySetTop, k);
            colB.copy(skyDayHor).lerp(skySetHor, k);
            skyMaterial.uniforms.uStarAmount.value = 0;
            skyMaterial.uniforms.uAuroraStrength.value = 0;
          } else {
            const k = (altT - 0.5) * 2;
            colA.copy(skySetTop).lerp(skyAstroTop, k);
            colB.copy(skySetHor).lerp(skyAstroHor, k);
            skyMaterial.uniforms.uStarAmount.value = k * 0.85;
            skyMaterial.uniforms.uAuroraStrength.value = k * 0.55;
          }
          skyMaterial.uniforms.uTop.value.copy(colA);
          skyMaterial.uniforms.uHorizon.value.copy(colB);
        }
      } else if (variant === 'gravity_flip') {
        const scrollSpd = phaseRef.current === 'playing' ? 6.5 + clock * 0.14 : 2.6;
        for (const ag of corridorArches) {
          ag.position.x -= scrollSpd * dt;
          if (ag.position.x < -14) ag.position.x += 6 * 5.2;
        }
        if (gravBot) {
          gravBot.outerRing.rotation.z += dt * (gravDir > 0 ? 4.2 : -4.2);
          gravBot.innerRing.rotation.y += dt * 5.8;
          gravBot.exhaust.scale.set(1, 0.85 + Math.sin(elapsed * 28) * 0.25, 1);
        }
        const targetCol = gravDir > 0 ? colCyan : colPink;
        for (const pm of polarityMats) {
          pm.color.lerp(targetCol, Math.min(1, dt * 8));
          pm.emissive.lerp(targetCol, Math.min(1, dt * 8));
        }
        if (skyMaterial?.uniforms?.uAuroraCol) {
          skyMaterial.uniforms.uAuroraCol.value.lerp(targetCol, Math.min(1, dt * 5));
        }
        if (gravBot) {
          gravBot.coreMat.color.lerp(targetCol, Math.min(1, dt * 8));
          gravBot.coreMat.emissive.lerp(targetCol, Math.min(1, dt * 8));
        }
      } else if (variant === 'jetpack_cavern') {
        const sp = phaseRef.current === 'playing' ? 1 : 0.35;
        for (const p of cavernPillars) {
          p.mesh.position.x -= p.speed * sp * dt;
          if (p.mesh.position.x < -13) p.mesh.position.x += 14 * 1.9;
        }
        if (cavernMech) {
          const boost = actRef.current.holding && phaseRef.current === 'playing' ? 1.45 : 0.65;
          const flick = boost + Math.sin(elapsed * 36) * 0.18;
          cavernMech.flameLeft.scale.set(1, flick, 1);
          cavernMech.flameRight.scale.set(1, flick, 1);
        }
      } else if (variant === 'spiral_drop') {
        for (const br of helixRingsBg) {
          br.position.y += dt * 1.1;
          if (br.position.y > 10) br.position.y -= 5 * 4.2;
        }
      } else if (variant === 'orbit_hop' && orbitCap) {
        orbitCap.flame.scale.set(1, 0.75 + Math.sin(elapsed * 26) * 0.2, 1);
      } else if (variant === 'spike_dash' && spikeCore) {
        spikeCore.rotation.y += dt * 2.5;
        spikeCore.rotation.x += dt * 1.6;
      }

      if (trail) {
        if (phaseRef.current === 'playing' && (variant === 'gravity_flip' || variant === 'jetpack_cavern' || variant === 'sky_hopper')) {
          trail.emit(
            heroObj.position.x + (variant === 'sky_hopper' ? 0 : -0.65),
            heroObj.position.y + (variant === 'sky_hopper' ? -0.52 : 0),
            0,
            variant === 'sky_hopper' ? (Math.random() - 0.5) * 1.4 : -3.5,
            variant === 'sky_hopper' ? -2.2 : (Math.random() - 0.5) * 1.2,
            (Math.random() - 0.5) * 0.5,
            1,
          );
        }
        trail.update(dt);
      }

      if (phaseRef.current === 'playing') {
        clock += dt;

        if (variant === 'warp_tunnel') {
          if (actRef.current.left) runnerAng -= dt * 3.8;
          if (actRef.current.right) runnerAng += dt * 3.8;
          if (actRef.current.ptrActive) runnerAng = (actRef.current.ptrX - 0.5) * Math.PI * 2 + Math.PI * 0.5;
          heroObj.position.set(Math.cos(runnerAng) * 2.45, Math.sin(runnerAng) * 2.45, 2.5);
          heroObj.rotation.z = runnerAng - Math.PI * 0.5;
          for (const tr of tunnelRings) {
            tr.z += (13 + clock * 0.3) * dt;
            tr.mesh.position.z = tr.z;
            if (!tr.scored && tr.z > 2.2) {
              tr.scored = true;
              const openCenter = tr.gapAng + Math.PI * 1.725;
              const diff = Math.abs(Math.atan2(Math.sin(runnerAng - openCenter), Math.cos(runnerAng - openCenter)));
              if (diff > 0.85) {
                finishGame(localScore, 'Clipped warp ring!');
                return;
              }
              localScore += 10;
              setScore(localScore);
              playFlipSfx('coin');
            }
            if (tr.z > 8) {
              tr.z -= 7 * 8;
              tr.gapAng = Math.random() * Math.PI * 2;
              tr.mesh.rotation.z = tr.gapAng;
              tr.scored = false;
            }
          }
        } else if (variant === 'spiral_drop') {
          if (actRef.current.left) helixPivot.rotation.y -= dt * 3.8;
          if (actRef.current.right) helixPivot.rotation.y += dt * 3.8;
          if (actRef.current.ptrActive) {
            helixPivot.rotation.y = (actRef.current.ptrX - 0.5) * Math.PI * 2.5;
          }
          rvy -= 18 * dt;
          heroObj.position.y += rvy * dt;
          squash = THREE.MathUtils.damp(squash, 1, 12, dt);
          heroObj.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
          for (const hd of helixDiscs) {
            if (rvy < 0 && Math.abs(heroObj.position.y - (hd.y + 0.42)) < 0.36) {
              const ballLocalAng = ((Math.PI * 0.5 - helixPivot.rotation.y - hd.gapAng) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
              const inGap = ballLocalAng > Math.PI * 1.42;
              if (inGap) {
                if (!hd.cleared) {
                  hd.cleared = true;
                  localScore += 10;
                  setScore(localScore);
                  playFlipSfx('coin');
                }
              } else {
                rvy = 7.4;
                squash = 0.72;
                playFlipSfx('paddle');
              }
            }
            if (heroObj.position.y < 1.5 && rvy < 0) {
              hd.y -= rvy * dt;
              hd.group.position.y = hd.y;
              if (hd.y > 4.5) {
                hd.y -= 6 * 2.4;
                hd.gapAng = Math.random() * Math.PI * 2;
                hd.group.rotation.y = hd.gapAng;
                hd.cleared = false;
              }
            }
          }
          if (heroObj.position.y < 1.5) heroObj.position.y = 1.5;
        } else if (variant === 'orbit_hop') {
          if (!podFlying) {
            orbitAng += dt * 3.1;
            const p = planets[planetIdx];
            podX = p.x + Math.cos(orbitAng) * p.orbitR;
            podY = p.y + Math.sin(orbitAng) * p.orbitR;
            heroObj.rotation.z = orbitAng;
            aimDots.forEach((dm, idx) => {
              dm.visible = true;
              const dDist = 0.75 + idx * 0.65;
              dm.position.set(podX + Math.cos(orbitAng) * dDist, podY + Math.sin(orbitAng) * dDist, 0);
            });
            if (tapped) {
              podFlying = true;
              podVx = Math.cos(orbitAng) * 9.5;
              podVy = Math.sin(orbitAng) * 9.5;
              playFlipSfx('jump');
            }
          } else {
            aimDots.forEach((dm) => { dm.visible = false; });
            podX += podVx * dt;
            podY += podVy * dt;
            heroObj.rotation.z = Math.atan2(podVy, podVx);
            const nextIdx = (planetIdx + 1) % planets.length;
            const tgt = planets[nextIdx];
            if (Math.hypot(podX - tgt.x, podY - tgt.y) <= tgt.orbitR + 0.45) {
              podFlying = false;
              planetIdx = nextIdx;
              orbitAng = Math.atan2(podY - tgt.y, podX - tgt.x);
              localScore += 15;
              setScore(localScore);
              playFlipSfx('coin');
              planets.forEach((pl, idx) => {
                pl.y -= 3.8;
                if (pl.y < -5.5) {
                  pl.y += 11.4;
                  pl.x = (Math.random() - 0.5) * 4.5;
                }
                planetMeshes[idx].position.set(pl.x, pl.y, 0);
              });
            } else if (Math.abs(podX) > 7 || Math.abs(podY) > 7.5) {
              finishGame(localScore, 'Lost in deep space!');
              return;
            }
          }
          heroObj.position.set(podX, podY, 0);
        } else if (variant === 'sky_hopper') {
          const prevX = hopX;
          if (actRef.current.left) hopX -= 7.4 * dt;
          if (actRef.current.right) hopX += 7.4 * dt;
          if (actRef.current.ptrActive) hopX = THREE.MathUtils.damp(hopX, (actRef.current.ptrX - 0.5) * 7.8, 12, dt);
          if (hopX < -4.4) hopX = 4.4;
          if (hopX > 4.4) hopX = -4.4;
          const dx = hopX - prevX;
          heroObj.rotation.z = THREE.MathUtils.damp(heroObj.rotation.z, clamp(-dx * 1.4, -0.45, 0.45), 10, dt);

          hopVy -= 18 * dt;
          hopY += hopVy * dt;

          // Update moving cyan glider pads & bounce pulse animations
          for (const p of hopPads) {
            if (p.kind === 'moving') {
              p.group.position.x += p.moveDir * p.moveSpeed * dt;
              if (p.group.position.x > 3.4) p.moveDir = -1;
              if (p.group.position.x < -3.4) p.moveDir = 1;
            }
            if (p.pulse > 0) {
              p.pulse = Math.max(0, p.pulse - dt * 5);
              p.group.position.z = 0;
              p.group.scale.y = 1 - p.pulse * 0.25;
            } else {
              p.group.scale.y = THREE.MathUtils.damp(p.group.scale.y, 1, 12, dt);
            }
          }

          if (hopVy < 0) {
            for (const p of hopPads) {
              const halfW = p.group.scale.x > 1.2 ? 1.7 : 1.22;
              if (Math.abs(hopY - (p.group.position.y + 0.62)) < 0.42 && Math.abs(hopX - p.group.position.x) < halfW) {
                hopVy = p.kind === 'boost' ? 15.8 : 11.6;
                squash = p.kind === 'boost' ? 1.38 : 1.22;
                p.pulse = 1;
                playFlipSfx(p.kind === 'boost' ? 'coin' : 'jump');
                hapticTap(p.kind === 'boost' ? 'medium' : 'light');
                break;
              }
            }
          }
          if (hopY > 1.2) {
            const dy = hopY - 1.2;
            hopY = 1.2;
            localScore += Math.round(dy * 6);
            setScore(localScore);
            for (const p of hopPads) {
              p.group.position.y -= dy;
              if (p.group.position.y < -5.2) {
                p.group.position.y += 8 * 1.85;
                p.group.position.x = (Math.random() - 0.5) * 6.2;
                p.group.scale.x = 1;
              }
            }
            for (const cl of skyClouds) {
              cl.g.position.y -= dy * 0.35;
              if (cl.g.position.y < -8) cl.g.position.y += 21.6;
            }
            for (const isl of skyIslands) {
              isl.g.position.y -= dy * 0.14;
              if (isl.g.position.y < -8) isl.g.position.y += 18;
            }
          }
          if (hopY < -5.8) {
            finishGame(localScore, 'Fell from sky pads!');
            return;
          }
          squash = THREE.MathUtils.damp(squash, 1, 9, dt);
          heroObj.position.set(hopX, hopY, 0);
          heroObj.scale.set(0.86 / Math.sqrt(squash), 0.86 * squash, 0.86 / Math.sqrt(squash));
          if (skyBot) {
            const thrust = clamp((hopVy + 6) / 14, 0.35, 1.85);
            skyBot.flameLeft.scale.set(1, thrust, 1);
            skyBot.flameRight.scale.set(1, thrust, 1);
            skyBot.leftLeg.rotation.x = clamp(-hopVy * 0.035, -0.35, 0.35);
            skyBot.rightLeg.rotation.x = clamp(hopVy * 0.025, -0.25, 0.25);
          }
        } else if (variant === 'crossy_campus' && crossRunner) {
          if (tapped) {
            crossRow += 1;
            localScore += 10;
            setScore(localScore);
            playFlipSfx('jump');
          }
          if (actRef.current.left) {
            crossCol = clamp(crossCol - 1, -3, 3);
            actRef.current.left = false;
          }
          if (actRef.current.right) {
            crossCol = clamp(crossCol + 1, -3, 3);
            actRef.current.right = false;
          }
          crossRunner.position.set(crossCol * 1.35, 0, 4.5);
          for (const ln of lanes) {
            ln.carX += ln.dir * ln.speed * dt;
            if (ln.carX > 7.5) ln.carX = -7.5;
            if (ln.carX < -7.5) ln.carX = 7.5;
            const rz = 4.5 - (ln.row - crossRow) * 1.9;
            ln.mesh.position.set(ln.carX, 0, rz);
            if (Math.abs(rz - 4.5) < 0.8 && Math.abs(ln.carX - crossCol * 1.35) < 1.35) {
              finishGame(localScore, 'Tagged by campus traffic!');
              return;
            }
            if (ln.row - crossRow < -1) ln.row += lanes.length;
          }
        } else {
          // gravity_flip, jetpack_cavern, spike_dash
          if (variant === 'gravity_flip') {
            if (tapped) {
              gravDir *= -1;
              camShake = 0.25;
              playFlipSfx('jump');
              hapticTap('light');
            }
            rvy -= gravDir * 38 * dt;
            ry = clamp(ry + rvy * dt, -3.45, 3.45);
            if (Math.abs(ry) === 3.45) rvy = 0;
            flipAngle = THREE.MathUtils.damp(flipAngle, gravDir > 0 ? 0 : Math.PI, 14, dt);
            heroObj.rotation.x = flipAngle;
            heroObj.rotation.z = clamp(rvy * 0.025, -0.28, 0.28);
            camShake = Math.max(0, camShake - dt * 1.6);
            camera.position.y = 0.25 + (Math.random() - 0.5) * camShake * 0.4;
            camera.rotation.z = THREE.MathUtils.damp(camera.rotation.z, gravDir > 0 ? -0.02 : 0.02, 8, dt);
          } else if (variant === 'jetpack_cavern') {
            rvy += (actRef.current.holding ? 26 : -22) * dt;
            rvy = clamp(rvy, -8, 8);
            ry += rvy * dt;
            heroObj.rotation.z = clamp(rvy * 0.04, -0.35, 0.35);
            if (Math.abs(ry) > 4.2) {
              finishGame(localScore, 'Hit cavern wall!');
              return;
            }
          } else {
            if (tapped) spikeJumpBuffer = 0.14;
            if (spikeJumpBuffer > 0) spikeJumpBuffer = Math.max(0, spikeJumpBuffer - dt);
            if (spikeJumpBuffer > 0 && ry <= -3.45) {
              spikeJumpBuffer = 0;
              rvy = 13.5;
              playFlipSfx('jump');
              hapticTap('light');
            }
            rvy -= 34 * dt;
            ry = Math.max(-3.6, ry + rvy * dt);
            if (ry <= -3.6) rvy = 0;
            heroObj.rotation.z -= dt * (ry > -3.55 ? 6.5 : 3.2);
          }
          heroObj.position.set(-2.6, ry, 0);

          spawnT += dt;
          if (spawnT > 1.05) {
            spawnT = 0;
            const h = variant === 'jetpack_cavern' ? 2.5 : variant === 'spike_dash' ? 1.35 : 2.9;
            const isTopGate = Math.random() > 0.5;
            const y =
              variant === 'spike_dash'
                ? -3.5
                : variant === 'gravity_flip'
                  ? isTopGate
                    ? 2.55
                    : -2.55
                  : (Math.random() - 0.5) * 4.4;
            const om: THREE.Object3D =
              variant === 'spike_dash'
                ? createSpikeHazardModel(h, 0xf43f5e)
                : variant === 'gravity_flip'
                  ? createLaserBarrierModel(h, gravDir > 0 ? 0xf43f5e : 0x38bdf8)
                  : createCrystalPylonModel(h, Math.random() > 0.5 ? 0x22d3ee : 0xfb923c);
            om.position.set(8.8, y, 0);
            scene.add(om);
            obsList.push({ x: 8.8, y, w: 0.9, h, scored: false, obj: om });
          }

          for (let i = obsList.length - 1; i >= 0; i--) {
            const o = obsList[i];
            o.x -= (7.2 + clock * 0.14) * dt;
            o.obj.position.x = o.x;
            if (!o.scored && o.x < -3.0) {
              o.scored = true;
              localScore += 10;
              setScore(localScore);
              playFlipSfx('coin');
            }
            if (Math.abs(o.x - -2.6) < 0.72 && Math.abs(ry - o.y) < o.h * 0.5 + 0.35) {
              finishGame(localScore, 'Crashed into obstacle!');
              return;
            }
            if (o.x < -9.5) {
              scene.remove(o.obj);
              o.obj.traverse((child) => {
                const mesh = child as THREE.Mesh;
                if (mesh.geometry) mesh.geometry.dispose();
                const mat = mesh.material;
                if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
                else if (mat) mat.dispose();
              });
              obsList.splice(i, 1);
            }
          }
        }
      }
    });

    return () => stage.dispose();
  }, [finishGame, game.tagline, game.variant, isNearby, runId]);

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
      <div className="relative flex-1 min-h-0 flex flex-col">
        {isNearby ? (
          <div
            ref={mountRef}
            className="relative flex-1 min-h-0 touch-none"
            onPointerDown={(e) => {
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // ignore
              }
              const r = e.currentTarget.getBoundingClientRect();
              actRef.current.tapped = true;
              actRef.current.holding = true;
              actRef.current.ptrActive = true;
              actRef.current.ptrX = (e.clientX - r.left) / Math.max(1, r.width);
            }}
            onPointerMove={(e) => {
              if (actRef.current.ptrActive || e.buttons > 0 || e.pointerType === 'touch') {
                const r = e.currentTarget.getBoundingClientRect();
                actRef.current.ptrX = (e.clientX - r.left) / Math.max(1, r.width);
              }
            }}
            onPointerUp={() => {
              actRef.current.holding = false;
              actRef.current.ptrActive = false;
            }}
            onPointerCancel={() => {
              actRef.current.holding = false;
              actRef.current.ptrActive = false;
            }}
          />
        ) : (
          <StagePlaceholder title={game.title} accent={game.accent} />
        )}
        {phase === 'playing' && showLR && (
          <div className="shrink-0 grid grid-cols-2 gap-2 p-2.5 bg-black/55 border-t border-white/10">
            <button
              type="button"
              onPointerDown={(e) => {
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {
                  // ignore
                }
                actRef.current.left = true;
              }}
              onPointerUp={() => { actRef.current.left = false; }}
              onPointerCancel={() => { actRef.current.left = false; }}
              onPointerLeave={() => { actRef.current.left = false; }}
              className="min-h-[46px] rounded-xl bg-white/15 text-white font-black text-sm active:bg-white/30"
            >
              ◀ Left
            </button>
            <button
              type="button"
              onPointerDown={(e) => {
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {
                  // ignore
                }
                actRef.current.right = true;
              }}
              onPointerUp={() => { actRef.current.right = false; }}
              onPointerCancel={() => { actRef.current.right = false; }}
              onPointerLeave={() => { actRef.current.right = false; }}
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
// SUB-ENGINE D: SPORTS & PRECISION PHYSICS 3D (10 GAMES)
// ============================================================================
function SportsPhysics3DStage({
  game,
  isActive,
  isNearby = true,
  onReward,
  onNextCard,
  onGameActiveChange,
}: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [statusText, setStatusText] = useState('');
  const [runId, setRunId] = useState(0);

  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef<ShellPhase>('idle');
  const ctrlRef = useRef({
    left: false,
    right: false,
    up: false,
    tapped: false,
    released: false,
    dx: 0,
    dy: 0,
    startX: 0,
    startY: 0,
    aimNx: 0.5,
  });

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    if (!isActive && phaseRef.current === 'playing') {
      phaseRef.current = 'paused';
      setPhase('paused');
    }
  }, [isActive]);

  const finishGame = useCallback(
    (finalScore: number, summary: string) => {
      phaseRef.current = 'over';
      setPhase('over');
      setScore(finalScore);
      setBest(saveFlipGameBest(game.id, finalScore));
      playFlipSfx(finalScore >= 30 ? 'win' : 'fail');
      hapticTap(finalScore >= 30 ? 'success' : 'medium');
      onReward(`${game.title}: ${summary}`, Math.min(85, Math.max(15, Math.round(finalScore * 0.6))));
    },
    [game.id, game.title, onReward],
  );

  useEffect(() => {
    if (!isActive) {
      ctrlRef.current.left = false;
      ctrlRef.current.right = false;
      ctrlRef.current.up = false;
    }
  }, [isActive]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (!isActive || phaseRef.current !== 'playing') return;
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        ctrlRef.current.left = true;
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        ctrlRef.current.right = true;
      } else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W' || e.key === ' ') {
        e.preventDefault();
        ctrlRef.current.up = true;
        ctrlRef.current.tapped = true;
        ctrlRef.current.dx = (Math.random() - 0.5) * 40;
        ctrlRef.current.dy = -140;
        ctrlRef.current.released = true;
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') ctrlRef.current.left = false;
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') ctrlRef.current.right = false;
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W' || e.key === ' ') ctrlRef.current.up = false;
    };
    const clearCtrl = () => {
      ctrlRef.current.left = false;
      ctrlRef.current.right = false;
      ctrlRef.current.up = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', clearCtrl);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', clearCtrl);
    };
  }, [isActive]);

  const startGame = () => {
    ctrlRef.current = {
      left: false,
      right: false,
      up: false,
      tapped: false,
      released: false,
      dx: 0,
      dy: 0,
      startX: 0,
      startY: 0,
      aimNx: 0.5,
    };
    hapticTap('medium');
    playFlipSfx('pop');
    setScore(0);
    setStatusText(game.tagline);
    phaseRef.current = 'playing';
    setPhase('playing');
    setRunId((n) => n + 1);
  };

  useEffect(() => {
    if (!isNearby || !mountRef.current) return undefined;
    const v = game.variant;
    const isField = v === 'penalty_pro' || v === 'cricket_blitz' || v === 'mini_putt' || v === 'archery_wind';
    const isWood = v === 'alley_bowling' || v === 'hoop_swish';
    const isSpace = v === 'lunar_lander';
    const stage = mountFlipThreeStage(mountRef.current, {
      fov: 52,
      bgColor: isSpace ? 0x020510 : isField ? 0x133020 : v === 'blade_target' ? 0x1c120b : 0x0b111e,
      fogColor: isSpace ? 0x060b1c : isField ? 0x456b58 : v === 'blade_target' ? 0x2c1b10 : 0x1e293b,
      fogDensity: isSpace ? 0.0052 : 0.0085,
      skyColors: isSpace
        ? { top: 0x010208, horizon: 0x0c142e, bottom: 0x03050c, sunColor: 0xffffff, sunDir: [-0.4, 0.35, -0.85], starAmount: 1.0 }
        : isField
          ? { top: 0x1e40af, horizon: 0x93b8d4, bottom: 0x14532d, sunColor: 0xfffbeb, sunDir: [0.3, 0.35, -0.88] }
          : { top: 0x090f1d, horizon: 0x334155, bottom: 0x070a12, sunColor: 0xfef3c7, sunDir: [-0.25, 0.2, -0.94] },
      keyColor: v === 'blade_target' ? 0xffd29d : 0xfffbeb,
      keyIntensity: isField || isWood ? 1.38 : 1.52,
      hemiIntensity: isField || isWood ? 0.45 : isSpace ? 0.32 : 0.46,
      envIntensity: isField || isWood ? 0.32 : 0.36,
      rimColor: isSpace ? 0x38bdf8 : 0xfacc15,
      exposure: isField ? 0.9 : 0.94,
      enableBloom: true,
      bloomThreshold: isField || isWood ? 1.34 : 1.28,
      bloomStrength: isField || isWood ? 0.18 : 0.22,
    });
    const { scene, camera, maxAnisotropy } = stage;

    if (isField) {
      scene.add(createHorizonMountainsMesh(0x1e3a2f, 128, 13, 1.8));
    } else if (isSpace) {
      scene.add(createHorizonMountainsMesh(0x334155, 118, 18, 4.4));
    }

    const lunarPbr = isSpace ? makeLunarRegolithMaps(maxAnisotropy) : null;
    const lanePbr = v === 'alley_bowling' ? makeBowlingLaneMaps(maxAnisotropy) : null;
    const floorTex =
      lanePbr
        ? lanePbr.map
        : v === 'hoop_swish'
          ? makeWoodFloorTexture(maxAnisotropy)
          : isField
            ? makeTurfStripeTexture(maxAnisotropy)
            : lunarPbr
              ? lunarPbr.map
              : makeNeonGridTexture('#60A5FA', '#090D1D', maxAnisotropy);
    if (lanePbr) {
      floorTex.repeat.set(1, 1);
    } else if (lunarPbr) {
      floorTex.repeat.set(6, 6);
      lunarPbr.normalMap.repeat.set(6, 6);
      lunarPbr.roughnessMap.repeat.set(6, 6);
    } else {
      floorTex.repeat.set(3, 6);
    }
    const floorMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(v === 'alley_bowling' ? 4.4 : isSpace ? 120 : 28, v === 'alley_bowling' ? 22 : isSpace ? 120 : 38).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({
        map: floorTex,
        normalMap: lunarPbr ? lunarPbr.normalMap : lanePbr ? lanePbr.normalMap : undefined,
        roughnessMap: lunarPbr ? lunarPbr.roughnessMap : lanePbr ? lanePbr.roughnessMap : undefined,
        roughness: v === 'alley_bowling' ? 0.22 : isField ? 0.85 : isSpace ? 0.94 : 0.72,
        metalness: v === 'alley_bowling' ? 0.14 : 0.08,
      }),
    );
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    const sportsDust = createVolumetricDustSystem(
      75,
      16,
      8,
      24,
      isField ? 0xdcfce7 : v === 'lunar_lander' ? 0xcbd5e1 : 0x93c5fd,
    );
    sportsDust.position.y = 3.2;
    scene.add(sportsDust);

    let localScore = 0;
    let lives = 3;
    let round = 1;
    let clock = 0;

    // Ball / projectile shared
    const ballMesh = new THREE.Mesh(
      new THREE.SphereGeometry(v === 'alley_bowling' ? 0.38 : 0.32, 20, 18),
      new THREE.MeshPhysicalMaterial({
        color: v === 'hoop_swish' ? 0xf97316 : v === 'cricket_blitz' ? 0xef4444 : 0xffffff,
        roughness: 0.2,
        metalness: v === 'pinball_surge' ? 0.95 : 0.1,
        clearcoat: 0.9,
      }),
    );
    ballMesh.castShadow = true;
    scene.add(ballMesh);
    let ballLive = false;
    let bx = 0;
    let by = 0.4;
    let bz = 5;
    let bvx = 0;
    let bvy = 0;
    let bvz = 0;

    // Target / Hoop / Keeper / Lunar Lander / Knife Disc
    const targetGroup = new THREE.Group();
    scene.add(targetGroup);
    let targetX = 0;
    let targetDir = 1;

    // Bowling Lathe Pins
    const pins: { x: number; z: number; down: boolean; fall: number; mesh: THREE.Group }[] = [];
    // Blade Target Disc + Forged 3D Knives
    const wheelGroup = new THREE.Group();
    const stuckAngles = [0.6, 2.6];
    let stuckKnifeObjs: THREE.Object3D[] = [];
    let knivesLeft = 6;
    let throwingZ = -99;
    const throwingKnife = createKnifeModel();
    // Lunar lander
    const lander = createStarfighterModel(0x94a3b8, 0xf59e0b);
    let landerPlume: THREE.Mesh | null = null;
    let lx = 0;
    let ly = 5.5;
    let lvx = 0;
    let lvy = 0;
    let fuel = 100;
    // Cannon blocks (realistic iron-banded timber supply crates)
    const crates: { x: number; y: number; hit: boolean; mesh: THREE.Object3D }[] = [];
    // Pinball flipper hinge groups
    let leftFlipperPivot: THREE.Group | null = null;
    let rightFlipperPivot: THREE.Group | null = null;

    if (v === 'alley_bowling') {
      camera.position.set(0, 2.8, 10.2);
      camera.lookAt(0, 0.5, -5);
      // Full retro-modern neon bowling alley: gutters, glowing lane trims, pinsetter canopy, side walls, and adjacent lanes
      const gutterMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.55, metalness: 0.4 });
      const neonTrimL = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
      const neonTrimR = new THREE.MeshBasicMaterial({ color: 0xf472b6 });
      [-2.55, 2.55].forEach((gx, idx) => {
        const gutter = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.18, 22), gutterMat);
        gutter.position.set(gx, -0.06, 0);
        const rail = new THREE.Mesh(
          createBeveledBoxGeometry(0.32, 0.34, 22, 0.04),
          new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4, metalness: 0.55 }),
        );
        rail.position.set(gx + (idx === 0 ? -0.45 : 0.45), 0.16, 0);
        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 22), idx === 0 ? neonTrimL : neonTrimR);
        strip.position.set(gx + (idx === 0 ? -0.3 : 0.3), 0.34, 0);
        scene.add(gutter, rail, strip);
      });
      // Pinsetter back hood, glowing strike LED marquee, and wood-slat alley side walls
      const hoodMat = new THREE.MeshStandardMaterial({ color: 0x1e1b4b, roughness: 0.38, metalness: 0.65 });
      const pinHood = new THREE.Mesh(createBeveledBoxGeometry(9.6, 2.2, 2.2, 0.08), hoodMat);
      pinHood.position.set(0, 3.2, -8.8);
      const backPit = new THREE.Mesh(
        new THREE.PlaneGeometry(10, 4.2),
        new THREE.MeshStandardMaterial({ color: 0x050814, roughness: 0.9 }),
      );
      backPit.position.set(0, 1.5, -9.8);
      const neonArch = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.16, 0.16), neonTrimL);
      neonArch.position.set(0, 2.1, -7.65);
      const dojoWallTex = makeCedarDojoWallTexture(maxAnisotropy);
      dojoWallTex.repeat.set(3, 1);
      const sideWallMat = new THREE.MeshStandardMaterial({ map: dojoWallTex, roughness: 0.78 });
      [-5.6, 5.6].forEach((wx) => {
        const w = new THREE.Mesh(new THREE.PlaneGeometry(24, 6.2).rotateY(wx < 0 ? Math.PI * 0.5 : -Math.PI * 0.5), sideWallMat);
        w.position.set(wx, 2.8, -1);
        scene.add(w);
      });
      scene.add(pinHood, backPit, neonArch);
      // Warm alley floor surround
      const loungeFloor = new THREE.Mesh(
        new THREE.PlaneGeometry(14, 24).rotateX(-Math.PI / 2),
        new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.85 }),
      );
      loungeFloor.position.set(0, -0.15, 0);
      scene.add(loungeFloor);

      for (let idx = 0; idx < 10; idx++) {
        const row = idx < 1 ? 0 : idx < 3 ? 1 : idx < 6 ? 2 : 3;
        const off = idx - (row === 0 ? 0 : row === 1 ? 1 : row === 2 ? 3 : 6);
        const pm = createBowlingPinModel();
        const px = (off - row * 0.5) * 0.68;
        const pz = -5.5 - row * 0.72;
        pm.position.set(px, 0, pz);
        scene.add(pm);
        pins.push({ x: px, z: pz, down: false, fall: 0, mesh: pm });
      }
      ballMesh.position.set(0, 0.38, 6.2);
    } else if (v === 'blade_target') {
      floorMesh.visible = false;
      camera.position.set(0, 0, 10.8);
      camera.lookAt(0, 0.6, 0);
      // Warm Japanese Cedar Dojo backdrop wall with timber beams & glowing paper lanterns
      const cedarTex = makeCedarDojoWallTexture(maxAnisotropy);
      cedarTex.repeat.set(2, 1);
      const dojoWall = new THREE.Mesh(
        new THREE.PlaneGeometry(24, 16),
        new THREE.MeshStandardMaterial({ map: cedarTex, roughness: 0.82 }),
      );
      dojoWall.position.set(0, 1.0, -3.2);
      const beamMat = new THREE.MeshStandardMaterial({ color: 0x29170c, roughness: 0.78 });
      const topBeam = new THREE.Mesh(createBeveledBoxGeometry(22, 0.65, 0.65, 0.04), beamMat);
      topBeam.position.set(0, 5.2, -2.5);
      const shelf = new THREE.Mesh(createBeveledBoxGeometry(22, 0.5, 2.2, 0.05), beamMat);
      shelf.position.set(0, -4.6, -1.8);
      [-5.2, 5.2].forEach((lx, i) => {
        const lan = createPaperLanternModel(i === 0 ? 0xf43f5e : 0xf59e0b);
        lan.position.set(lx, 3.6, -2.1);
        scene.add(lan);
      });
      scene.add(dojoWall, topBeam, shelf);

      wheelGroup.position.set(0, 1.8, 0);
      const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(1.55, 1.55, 0.6, 28).rotateX(Math.PI / 2),
        new THREE.MeshPhysicalMaterial({ color: 0xb45309, roughness: 0.45, clearcoat: 0.4 }),
      );
      const ringBand = new THREE.Mesh(
        new THREE.TorusGeometry(1.52, 0.06, 8, 32),
        new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.88, roughness: 0.3 }),
      );
      ringBand.position.z = 0.25;
      wheelGroup.add(disc, ringBand);
      stuckAngles.forEach((sa) => {
        const k = createKnifeModel();
        k.position.set(Math.cos(sa) * 1.65, Math.sin(sa) * 1.65, 0);
        k.rotation.z = sa - Math.PI / 2;
        wheelGroup.add(k);
        stuckKnifeObjs.push(k);
      });
      scene.add(wheelGroup);
      throwingKnife.position.set(0, -3.2, 0);
      scene.add(throwingKnife);
      ballMesh.visible = false;
    } else if (v === 'lunar_lander') {
      camera.position.set(0, 3.6, 12.2);
      camera.lookAt(0, 2.5, 0);
      // Glowing Earth rising in the starry lunar sky + solar arrays + Artemis outpost beacons
      const earth = createEarthGlobeModel(6.2);
      earth.position.set(-14, 15, -42);
      scene.add(earth);
      const solarL = createSolarArrayModel(0.95);
      solarL.position.set(-7.2, 0, -4.5);
      const solarR = createSolarArrayModel(0.85);
      solarR.position.set(7.5, 0, -6.2);
      scene.add(solarL, solarR);

      lander.scale.setScalar(0.62);
      lander.position.set(0, ly, 0);
      landerPlume = new THREE.Mesh(
        new THREE.ConeGeometry(0.42, 1.45, 12).rotateX(Math.PI),
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.85,
        }),
      );
      landerPlume.position.set(0, -1.15, 0);
      landerPlume.visible = false;
      lander.add(landerPlume);
      scene.add(lander);
      const pad = new THREE.Mesh(
        createBeveledBoxGeometry(2.6, 0.25, 2.6, 0.06),
        new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.3 }),
      );
      pad.position.set(0, 0.12, 0);
      scene.add(pad);
      const beaconGeo = new THREE.SphereGeometry(0.14, 10, 10);
      const beaconMat = new THREE.MeshStandardMaterial({
        color: 0x4ade80,
        emissive: 0x22c55e,
        emissiveIntensity: 0.9,
      });
      [
        [-1.18, -1.18],
        [1.18, -1.18],
        [-1.18, 1.18],
        [1.18, 1.18],
      ].forEach(([bxp, bzp]) => {
        const b = new THREE.Mesh(beaconGeo, beaconMat);
        b.position.set(bxp, 0.32, bzp);
        scene.add(b);
      });
      [
        [-4.2, 0.65, -2.5, 1.3],
        [4.5, 0.8, -1.8, 1.5],
        [-3.2, 0.5, 2.2, 0.9],
        [3.6, 0.55, 2.4, 1.1],
        [-11.5, 1.2, -12, 2.6],
        [10.8, 1.4, -14, 2.8],
      ].forEach(([rx, ry, rz, rs], idx) => {
        const rock = createSculptedRockMesh(rs, 'granite', idx + 3, maxAnisotropy);
        rock.position.set(rx, ry, rz);
        scene.add(rock);
      });
      const beam = createVolumetricBeamMesh(0x22c55e, 0.2, 1.4, 5, 0.2);
      beam.position.set(0, 5, 0);
      scene.add(beam);
      ballMesh.visible = false;
    } else if (v === 'hoop_swish') {
      camera.position.set(0, 2.9, 8.8);
      camera.lookAt(0, 2.4, -3);
      const board = new THREE.Mesh(
        createBeveledBoxGeometry(2.6, 1.7, 0.14, 0.04),
        new THREE.MeshPhysicalMaterial({ color: 0xe2e8f0, roughness: 0.1, clearcoat: 1 }),
      );
      board.position.set(0, 3.4, -5.8);
      const sqMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
      const sqTop = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.06, 0.04), sqMat);
      sqTop.position.set(0, 3.56, -5.71);
      const sqBot = sqTop.clone();
      sqBot.position.y = 2.96;
      const sqL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.66, 0.04), sqMat);
      sqL.position.set(-0.45, 3.26, -5.71);
      const sqR = sqL.clone();
      sqR.position.x = 0.45;
      const rim = new THREE.Mesh(
        new THREE.TorusGeometry(0.62, 0.06, 10, 24).rotateX(Math.PI / 2),
        new THREE.MeshStandardMaterial({ color: 0xff5c35, metalness: 0.6, roughness: 0.25 }),
      );
      rim.position.set(0, 2.95, -5.15);
      const net = new THREE.Mesh(
        new THREE.CylinderGeometry(0.58, 0.34, 0.72, 12, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0xf8fafc,
          wireframe: true,
          transparent: true,
          opacity: 0.68,
        }),
      );
      net.position.set(0, 2.58, -5.15);
      // Arena crowd stand behind backboard + steel stanchion pole + painted court key
      const crowdTex = makeStadiumCrowdTexture(maxAnisotropy);
      const arenaWall = new THREE.Mesh(
        new THREE.PlaneGeometry(24, 9.5),
        new THREE.MeshStandardMaterial({ map: crowdTex, roughness: 0.85 }),
      );
      arenaWall.position.set(0, 4.7, -9.8);
      scene.add(arenaWall);
      const keyPaint = new THREE.Mesh(
        new THREE.RingGeometry(1.15, 1.24, 28).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0xef4444 }),
      );
      keyPaint.position.set(0, 0.02, -3.2);
      scene.add(keyPaint);
      const stanchion = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.2, 3.6, 12),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.72, roughness: 0.34 }),
      );
      stanchion.position.set(0, 1.8, -6.5);
      const arm = new THREE.Mesh(
        createBeveledBoxGeometry(0.24, 0.24, 0.85, 0.03),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.72, roughness: 0.34 }),
      );
      arm.position.set(0, 3.4, -6.1);
      targetGroup.add(board, sqTop, sqBot, sqL, sqR, rim, net, stanchion, arm);
      ballMesh.position.set(0, 1.0, 4.2);
    } else if (v === 'penalty_pro') {
      camera.position.set(0, 2.4, 9.6);
      camera.lookAt(0, 1.2, -4);
      // Stadium backdrop stand + glowing LED advertising wall + floodlight masts + penalty box markings
      const crowdTex = makeStadiumCrowdTexture(maxAnisotropy);
      const standMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(24, 22, 9.5, 42, 1, true, Math.PI * 0.65, Math.PI * 0.7),
        new THREE.MeshStandardMaterial({ map: crowdTex, side: THREE.BackSide, roughness: 0.86 }),
      );
      standMesh.position.set(0, 4.8, 0);
      scene.add(standMesh);
      const lineMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.85 });
      const goalLine = new THREE.Mesh(new THREE.PlaneGeometry(14, 0.14).rotateX(-Math.PI / 2), lineMat);
      goalLine.position.set(0, 0.02, -6.0);
      const penSpot = new THREE.Mesh(new THREE.CircleGeometry(0.2, 16).rotateX(-Math.PI / 2), lineMat);
      penSpot.position.set(0, 0.025, 4.5);
      const boxFront = new THREE.Mesh(new THREE.PlaneGeometry(11.6, 0.14).rotateX(-Math.PI / 2), lineMat);
      boxFront.position.set(0, 0.02, -0.5);
      scene.add(goalLine, penSpot, boxFront);
      [-10, 10].forEach((tx) => {
        const pole = new THREE.Mesh(
          new THREE.CylinderGeometry(0.18, 0.28, 12, 8),
          new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.82, roughness: 0.3 }),
        );
        pole.position.set(tx, 6, -12);
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.0, 0.3), new THREE.MeshBasicMaterial({ color: 0xfff8dc }));
        lamp.position.set(tx, 12, -11.7);
        lamp.lookAt(0, 0, -4);
        scene.add(pole, lamp);
      });
      const postMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25, metalness: 0.6 });
      [-3.1, 3.1].forEach((px) => {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 2.4, 10), postMat);
        p.position.set(px, 1.2, -6);
        scene.add(p);
      });
      const cross = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 6.4, 10).rotateZ(Math.PI / 2), postMat);
      cross.position.set(0, 2.4, -6);
      scene.add(cross);
      const netMat = new THREE.MeshBasicMaterial({
        color: 0xe2e8f0,
        wireframe: true,
        transparent: true,
        opacity: 0.38,
        side: THREE.DoubleSide,
      });
      const backNet = new THREE.Mesh(new THREE.PlaneGeometry(6.2, 2.4, 14, 6), netMat);
      backNet.position.set(0, 1.2, -7.2);
      const topNet = new THREE.Mesh(new THREE.PlaneGeometry(6.2, 1.2, 14, 4).rotateX(Math.PI / 2), netMat);
      topNet.position.set(0, 2.4, -6.6);
      const sideNetGeo = new THREE.PlaneGeometry(1.2, 2.4, 4, 6).rotateY(Math.PI / 2);
      const leftNet = new THREE.Mesh(sideNetGeo, netMat);
      leftNet.position.set(-3.1, 1.2, -6.6);
      const rightNet = new THREE.Mesh(sideNetGeo, netMat);
      rightNet.position.set(3.1, 1.2, -6.6);
      scene.add(backNet, topNet, leftNet, rightNet);
      const keeper = createCyberRunnerModel({ suitColor: 0xfacc15, accentColor: 0xef4444, maxAnisotropy }).group;
      keeper.position.set(0, 0, -5.5);
      keeper.rotation.y = Math.PI; // face penalty taker (+Z)
      targetGroup.add(keeper);
      ballMesh.position.set(0, 0.35, 4.5);
    } else if (v === 'pinball_surge') {
      camera.position.set(0, 11.2, 8.2);
      camera.lookAt(0, 0, 0.5);
      // Full arcade pinball cabinet: brushed chrome side rails, illuminated backbox marquee, slingshots & targets
      const railMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.9, roughness: 0.22 });
      const glowRail = new THREE.MeshBasicMaterial({ color: 0xe879f9 });
      [-5.3, 5.3].forEach((rx) => {
        const sideRail = new THREE.Mesh(createBeveledBoxGeometry(0.45, 0.95, 14.5, 0.06), railMat);
        sideRail.position.set(rx, 0.45, -0.5);
        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 14), glowRail);
        strip.position.set(rx - Math.sign(rx) * 0.24, 0.65, -0.5);
        scene.add(sideRail, strip);
      });
      const backboxTex = makePinballBackglassTexture(maxAnisotropy);
      const backboxFrame = new THREE.Mesh(
        createBeveledBoxGeometry(11.4, 5.6, 0.9, 0.1),
        new THREE.MeshStandardMaterial({ color: 0x1e1b4b, metalness: 0.65, roughness: 0.35 }),
      );
      backboxFrame.position.set(0, 2.8, -7.8);
      const backglass = new THREE.Mesh(
        new THREE.PlaneGeometry(10.6, 4.9),
        new THREE.MeshBasicMaterial({ map: backboxTex }),
      );
      backglass.position.set(0, 2.8, -7.32);
      scene.add(backboxFrame, backglass);

      [
        [-1.8, -2.5],
        [1.8, -2.5],
        [0, -0.5],
      ].forEach(([bxp, bzp]) => {
        const bmp = new THREE.Mesh(
          new THREE.CylinderGeometry(0.7, 0.8, 0.5, 20),
          new THREE.MeshPhysicalMaterial({ color: 0xe879f9, emissive: 0xa21caf, emissiveIntensity: 0.45, clearcoat: 1 }),
        );
        bmp.position.set(bxp, 0.28, bzp);
        const cap = new THREE.Mesh(
          new THREE.TorusGeometry(0.74, 0.06, 8, 24).rotateX(Math.PI / 2),
          new THREE.MeshBasicMaterial({ color: 0x38bdf8 }),
        );
        cap.position.set(bxp, 0.48, bzp);
        scene.add(bmp, cap);
      });
      const guideMat = new THREE.MeshPhysicalMaterial({ color: 0x64748b, metalness: 0.72, roughness: 0.26 });
      const guideGeo = createBeveledBoxGeometry(2.3, 0.42, 0.32, 0.05);
      const leftGuide = new THREE.Mesh(guideGeo, guideMat);
      leftGuide.position.set(-3.6, 0.22, 4.7);
      leftGuide.rotation.y = -0.34;
      const rightGuide = new THREE.Mesh(guideGeo, guideMat);
      rightGuide.position.set(3.6, 0.22, 4.7);
      rightGuide.rotation.y = 0.34;
      scene.add(leftGuide, rightGuide);

      const fGeo = createBeveledBoxGeometry(2.1, 0.38, 0.4, 0.06);
      const fMat = new THREE.MeshPhysicalMaterial({ color: 0x38bdf8, metalness: 0.6, roughness: 0.2 });
      leftFlipperPivot = new THREE.Group();
      leftFlipperPivot.position.set(-2.6, 0.24, 5.2);
      const leftBlade = new THREE.Mesh(fGeo, fMat);
      leftBlade.position.set(1.0, 0, 0);
      leftFlipperPivot.add(leftBlade);

      rightFlipperPivot = new THREE.Group();
      rightFlipperPivot.position.set(2.6, 0.24, 5.2);
      const rightBlade = new THREE.Mesh(fGeo, fMat);
      rightBlade.position.set(-1.0, 0, 0);
      rightFlipperPivot.add(rightBlade);

      scene.add(leftFlipperPivot, rightFlipperPivot);
      bx = 0;
      bz = -4.5;
      bvx = 3.6;
      bvz = 3.2;
      ballLive = true;
    } else if (v === 'cannon_blast') {
      camera.position.set(0, 3.6, 12.2);
      camera.lookAt(0, 1.5, 0);
      const cannonGroup = new THREE.Group();
      cannonGroup.position.set(-4.0, 0.55, 0);
      const ironMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.85, roughness: 0.3 });
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 1.85, 16).rotateZ(-Math.PI * 0.32), ironMat);
      barrel.position.set(0.32, 0.34, 0);
      barrel.castShadow = true;
      const wheelMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.72 });
      const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.16, 16).rotateX(Math.PI / 2);
      const wL = new THREE.Mesh(wheelGeo, wheelMat);
      wL.position.set(0, -0.14, 0.46);
      const wR = wL.clone();
      wR.position.z = -0.46;
      const axle = new THREE.Mesh(createBeveledBoxGeometry(0.95, 0.35, 0.82, 0.05), wheelMat);
      axle.position.set(0, -0.05, 0);
      cannonGroup.add(barrel, axle, wL, wR);
      scene.add(cannonGroup);

      // Medieval stone fort battlement pedestal behind supply crates + pine trees
      const wallMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.9 });
      const plinth = new THREE.Mesh(createBeveledBoxGeometry(3.4, 0.35, 2.2, 0.05), wallMat);
      plinth.position.set(3.12, 0.17, 0);
      plinth.receiveShadow = true;
      scene.add(plinth);
      const backFort = new THREE.Mesh(createBeveledBoxGeometry(5.5, 2.8, 1.2, 0.08), wallMat);
      backFort.position.set(5.2, 1.4, -3.2);
      scene.add(backFort);
      [-6.5, 7.2].forEach((tx) => {
        const pine = createPineTreeModel(5.0, false);
        pine.position.set(tx, 0, -4.5);
        scene.add(pine);
      });

      for (let i = 0; i < 6; i++) {
        const cm = createWoodenCrateModel(0.92, maxAnisotropy);
        const cx = 2.6 + (i % 2) * 1.05;
        const cy = 0.78 + Math.floor(i / 2) * 0.94;
        cm.position.set(cx, cy, 0);
        scene.add(cm);
        crates.push({ x: cx, y: cy, hit: false, mesh: cm });
      }
      ballMesh.position.set(-3.6, 0.6, 0);
    } else if (v === 'cricket_blitz') {
      camera.position.set(0, 2.3, 9.2);
      camera.lookAt(0, 0.65, -3.5);
      const pitchStrip = new THREE.Mesh(
        new THREE.PlaneGeometry(2.6, 16).rotateX(-Math.PI / 2),
        new THREE.MeshStandardMaterial({
          color: 0xd6b98c,
          roughness: 0.92,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        }),
      );
      pitchStrip.position.set(0, 0.015, -1.5);
      pitchStrip.receiveShadow = true;
      scene.add(pitchStrip);
      // 3D cricket stumps & bails + glowing sweet-spot strike crease
      const stumpMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.3, metalness: 0.2 });
      [-0.24, 0, 0.24].forEach((sx) => {
        const st = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.05, 8), stumpMat);
        st.position.set(sx, 0.52, 5.2);
        scene.add(st);
      });
      const bail = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.04, 0.05), stumpMat);
      bail.position.set(0, 1.06, 5.2);
      scene.add(bail);
      const sweetRing = new THREE.Mesh(
        new THREE.RingGeometry(0.55, 0.72, 24).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8 }),
      );
      sweetRing.position.set(0, 0.04, 4.2);
      scene.add(sweetRing);
      bx = 0;
      by = 0.7;
      bz = -8;
      bvz = 11.5;
    } else if (v === 'mini_putt') {
      camera.position.set(0, 6.2, 9.2);
      camera.lookAt(0, 0.6, -2);
      // Full miniature golf green: wooden fairway rails, sand bunker, cup, flagstick & waving red pennant, pine backdrop
      const woodRailMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.8 });
      [-3.8, 3.8].forEach((wx) => {
        const rail = new THREE.Mesh(createBeveledBoxGeometry(0.35, 0.42, 13.5, 0.05), woodRailMat);
        rail.position.set(wx, 0.21, -0.6);
        scene.add(rail);
      });
      const backRail = new THREE.Mesh(createBeveledBoxGeometry(8, 0.42, 0.35, 0.05), woodRailMat);
      backRail.position.set(0, 0.21, -7.2);
      scene.add(backRail);
      const bunker = new THREE.Mesh(
        new THREE.CircleGeometry(1.6, 20).rotateX(-Math.PI / 2),
        new THREE.MeshStandardMaterial({ color: 0xe8d2a6, roughness: 0.96 }),
      );
      bunker.position.set(-2.2, 0.025, -2.5);
      scene.add(bunker);
      [-5.6, 5.8].forEach((tx) => {
        const pine = createPineTreeModel(5.6, false);
        pine.position.set(tx, 0, -6.5);
        scene.add(pine);
      });
      const cup = new THREE.Mesh(
        new THREE.RingGeometry(0.45, 0.72, 24).rotateX(-Math.PI / 2),
        new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.25 }),
      );
      cup.position.set(0, 0.04, -5.2);
      const flagPole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.035, 0.035, 3.4, 8),
        new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.4, roughness: 0.3 }),
      );
      flagPole.position.set(0, 1.7, -5.2);
      const pennant = new THREE.Mesh(
        new THREE.BoxGeometry(1.05, 0.62, 0.04),
        new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.6 }),
      );
      pennant.position.set(0.54, 3.02, -5.2);
      targetGroup.add(cup, flagPole, pennant);
      ballMesh.position.set(0, 0.34, 4.5);
    } else {
      // archery_wind: tournament archery range with painted concentric target face, timber easel, and forest edge
      camera.position.set(0, 3.2, 9.8);
      camera.lookAt(0, 1.8, -5.2);
      const archTex = makeArcheryTargetTexture(maxAnisotropy);
      const bale = new THREE.Mesh(
        new THREE.CylinderGeometry(1.2, 1.2, 0.48, 28).rotateX(Math.PI / 2),
        new THREE.MeshStandardMaterial({ color: 0xd9b372, roughness: 0.94 }),
      );
      bale.position.set(0, 2.2, -5.2);
      const face = new THREE.Mesh(
        new THREE.CircleGeometry(1.12, 28),
        new THREE.MeshStandardMaterial({ map: archTex, roughness: 0.72 }),
      );
      face.position.set(0, 2.2, -4.94);
      const legMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.85 });
      [-0.75, 0.75].forEach((lx) => {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.8, 0.14), legMat);
        leg.position.set(lx, 1.2, -5.4);
        leg.rotation.z = lx > 0 ? 0.14 : -0.14;
        targetGroup.add(leg);
      });
      targetGroup.add(bale, face);
      [-7.5, -4.5, 4.5, 7.5].forEach((tx, idx) => {
        const pine = createPineTreeModel(5.2 + (idx % 2) * 1.4, false);
        pine.position.set(tx, 0, -9.5 - (idx % 2) * 2.5);
        scene.add(pine);
      });
      ballMesh.position.set(0, 1.2, 4.5);
    }

    stage.startLoop((dt) => {
      const tapped = ctrlRef.current.tapped;
      ctrlRef.current.tapped = false;
      const released = ctrlRef.current.released;
      ctrlRef.current.released = false;

      if (phaseRef.current === 'playing') {
        clock += dt;

        if (v === 'blade_target') {
          wheelGroup.rotation.z += dt * (2.1 + round * 0.32);
          if (tapped && throwingZ < -50) {
            throwingZ = -3.2;
            playFlipSfx('jump');
          }
          if (throwingZ > -50) {
            throwingZ += 18 * dt;
            throwingKnife.position.y = throwingZ;
            if (throwingZ >= 0.25) {
              const hitAng = ((-Math.PI * 0.5 - wheelGroup.rotation.z) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
              const clash = stuckAngles.some((sa) => Math.abs(Math.atan2(Math.sin(sa - hitAng), Math.cos(sa - hitAng))) < 0.28);
              throwingZ = -99;
              throwingKnife.position.y = -3.2;
              if (clash) {
                finishGame(localScore, 'Blades collided!');
                return;
              }
              stuckAngles.push(hitAng);
              const k = createKnifeModel();
              k.position.set(Math.cos(hitAng) * 1.65, Math.sin(hitAng) * 1.65, 0);
              k.rotation.z = hitAng - Math.PI / 2;
              wheelGroup.add(k);
              stuckKnifeObjs.push(k);
              knivesLeft -= 1;
              localScore += 15;
              setScore(localScore);
              playFlipSfx('coin');
              if (knivesLeft <= 0) {
                round += 1;
                knivesLeft = Math.min(9, 5 + round);
                localScore += 30;
                setScore(localScore);
                stuckKnifeObjs.forEach((ok) => {
                  wheelGroup.remove(ok);
                  ok.traverse((obj) => {
                    const mesh = obj as THREE.Mesh;
                    if (mesh.isMesh) {
                      mesh.geometry?.dispose();
                      if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose());
                      else mesh.material?.dispose();
                    }
                  });
                });
                stuckKnifeObjs = [];
                stuckAngles.length = 0;
                [0.6, 2.6].forEach((sa) => {
                  stuckAngles.push(sa);
                  const sk = createKnifeModel();
                  sk.position.set(Math.cos(sa) * 1.65, Math.sin(sa) * 1.65, 0);
                  sk.rotation.z = sa - Math.PI / 2;
                  wheelGroup.add(sk);
                  stuckKnifeObjs.push(sk);
                });
                playFlipSfx('levelup');
                setStatusText(`Target ${round} — Faster spin!`);
              }
            }
          }
        } else if (v === 'lunar_lander') {
          lvy -= 3.2 * dt;
          const thrusting = fuel > 0 && (ctrlRef.current.up || ctrlRef.current.left || ctrlRef.current.right);
          if (ctrlRef.current.up && fuel > 0) {
            lvy += 7.5 * dt;
            fuel = Math.max(0, fuel - 18 * dt);
          }
          if (ctrlRef.current.left && fuel > 0) {
            lvx -= 4.2 * dt;
            fuel = Math.max(0, fuel - 8 * dt);
          }
          if (ctrlRef.current.right && fuel > 0) {
            lvx += 4.2 * dt;
            fuel = Math.max(0, fuel - 8 * dt);
          }
          if (landerPlume) {
            landerPlume.visible = thrusting;
            if (thrusting) {
              landerPlume.scale.set(1, 0.78 + Math.random() * 0.48, 1);
            }
          }
          lx = clamp(lx + lvx * dt, -5.5, 5.5);
          ly += lvy * dt;
          lander.position.set(lx, ly, 0);
          lander.rotation.z = -lvx * 0.08;
          if (ly <= 0.45) {
            if (Math.abs(lx) < 1.35 && Math.abs(lvy) < 3.4) {
              localScore += 50 + Math.round(fuel * 0.4);
              setScore(localScore);
              playFlipSfx('levelup');
              ly = 5.5;
              lx = (Math.random() - 0.5) * 4;
              lvx = 0;
              lvy = 0;
              fuel = 100;
              setStatusText(`Touchdown! Stage ${++round}`);
            } else {
              finishGame(localScore, Math.abs(lx) >= 1.35 ? 'Missed landing pad!' : 'Too fast on impact!');
              return;
            }
          }
        } else if (v === 'pinball_surge') {
          bvz += 12 * dt;
          bx += bvx * dt;
          bz += bvz * dt;
          if (Math.abs(bx) > 4.2) {
            bx = Math.sign(bx) * 4.2;
            bvx = -bvx * 0.92;
            playFlipSfx('paddle');
          }
          if (bz < -6.2) {
            bz = -6.2;
            bvz = Math.abs(bvz);
          }
          [
            [-1.8, -2.5],
            [1.8, -2.5],
            [0, -0.5],
          ].forEach(([bxp, bzp]) => {
            const dx = bx - bxp;
            const dz = bz - bzp;
            const d = Math.hypot(dx, dz);
            if (d > 0 && d < 1.1) {
              bvx = (dx / d) * 10;
              bvz = (dz / d) * 10;
              localScore += 15;
              setScore(localScore);
              playFlipSfx('coin');
            }
          });
          if (leftFlipperPivot) {
            leftFlipperPivot.rotation.y = THREE.MathUtils.damp(
              leftFlipperPivot.rotation.y,
              ctrlRef.current.left ? 0.52 : -0.28,
              22,
              dt,
            );
          }
          if (rightFlipperPivot) {
            rightFlipperPivot.rotation.y = THREE.MathUtils.damp(
              rightFlipperPivot.rotation.y,
              ctrlRef.current.right ? -0.52 : 0.28,
              22,
              dt,
            );
          }
          if (bz > 4.55 && bz < 5.6 && bvz > 0) {
            if ((bx < 0 && ctrlRef.current.left) || (bx >= 0 && ctrlRef.current.right)) {
              bvz = -14.5;
              bvx += (Math.random() - 0.5) * 4;
              playFlipSfx('jump');
            }
          }
          if (bz > 7.5) {
            lives -= 1;
            playFlipSfx('fail');
            if (lives <= 0) {
              finishGame(localScore, 'Out of silverballs!');
              return;
            }
            bx = 0;
            bz = -4.5;
            bvx = 3.5;
            bvz = 3;
          }
          ballMesh.position.set(bx, 0.32, bz);
        } else if (v === 'cricket_blitz') {
          bz += bvz * dt;
          ballMesh.position.set(bx, by, bz);
          if (tapped) {
            if (Math.abs(bz - 4.2) < 1.25) {
              localScore += 6;
              setScore(localScore);
              setStatusText('SIX! Smashed over long-on!');
              playFlipSfx('levelup');
              bz = -8.5;
              bvz = 11.5 + Math.random() * 4.5;
            } else if (Math.abs(bz - 4.2) < 2.2) {
              localScore += 4;
              setScore(localScore);
              setStatusText('FOUR! Pierced cover!');
              playFlipSfx('coin');
              bz = -8.5;
              bvz = 11 + Math.random() * 4.0;
            } else {
              lives -= 1;
              playFlipSfx('fail');
              setStatusText(`Missed timing! ${lives} wicket${lives === 1 ? '' : 's'} left`);
              bz = -8.5;
              if (lives <= 0) {
                finishGame(localScore, 'Wickets lost!');
                return;
              }
            }
          }
          if (bz > 6.4) {
            lives -= 1;
            playFlipSfx('fail');
            setStatusText(`Bowled! ${lives} wicket${lives === 1 ? '' : 's'} left`);
            bz = -8.5;
            if (lives <= 0) {
              finishGame(localScore, 'Bowled!');
              return;
            }
          }
        } else {
          // Hoop swish, penalty pro, alley bowling, mini putt, archery, cannon
          if (v === 'hoop_swish' || v === 'penalty_pro' || v === 'archery_wind') {
            targetX += targetDir * (v === 'penalty_pro' ? 4.4 : 2.6) * dt;
            if (Math.abs(targetX) > 3.2) targetDir *= -1;
            targetGroup.position.x = targetX;
          }

          if (!ballLive && released) {
            ballLive = true;
            const quickTap = Math.hypot(ctrlRef.current.dx, ctrlRef.current.dy) < 16;
            const aimDx = quickTap ? (ctrlRef.current.aimNx - 0.5) * 160 : ctrlRef.current.dx;
            const aimDy = quickTap ? -120 : ctrlRef.current.dy;
            if (v === 'cannon_blast') {
              bx = -3.6;
              by = 0.6;
              bz = 0;
              bvx = clamp(Math.abs(aimDx) * 0.055 + 8.5, 7.5, 13.5);
              bvy = 7.6;
              bvz = 0;
            } else {
              bx = 0;
              by = v === 'hoop_swish' ? 1.1 : 0.36;
              bz = v === 'alley_bowling' ? 6.2 : 4.5;
              bvx = clamp(aimDx * 0.035, -6, 6);
              bvy = v === 'hoop_swish' ? 9.8 : v === 'archery_wind' ? 4.5 : 0;
              bvz = -clamp(Math.abs(aimDy) * 0.075 + 9, 9, 16);
            }
            playFlipSfx('jump');
          }

          if (v === 'alley_bowling') {
            for (const p of pins) {
              if (p.down && p.fall < 1) {
                p.fall = Math.min(1, p.fall + dt * 5.2);
                p.mesh.rotation.x = -1.42 * p.fall;
                p.mesh.rotation.z = (p.x >= 0 ? 1 : -1) * 0.25 * p.fall;
              }
            }
          }
          if (ballLive) {
            if (v === 'hoop_swish' || v === 'cannon_blast' || v === 'archery_wind') bvy -= 14 * dt;
            if (v === 'archery_wind') bvx += Math.sin(clock * 1.6) * 2.5 * dt;
            bx += bvx * dt;
            by += bvy * dt;
            bz += bvz * dt;
            ballMesh.position.set(bx, Math.max(0.32, by), bz);

            const resetBallToStart = () => {
              bvx = 0;
              bvy = 0;
              bvz = 0;
              ballMesh.position.set(
                v === 'cannon_blast' ? -3.6 : 0,
                v === 'hoop_swish' ? 1.0 : 0.36,
                v === 'alley_bowling' ? 6.2 : v === 'cannon_blast' ? 0 : 4.5,
              );
            };

            if (v === 'alley_bowling') {
              for (const p of pins) {
                if (!p.down && Math.hypot(bx - p.x, bz - p.z) < 0.65) {
                  p.down = true;
                  localScore += 10;
                  setScore(localScore);
                  playFlipSfx('coin');
                }
              }
            } else if (v === 'cannon_blast') {
              for (const cr of crates) {
                if (!cr.hit && Math.hypot(bx - cr.x, by - cr.y) < 0.85) {
                  cr.hit = true;
                  cr.mesh.visible = false;
                  localScore += 20;
                  setScore(localScore);
                  playFlipSfx('coin');
                }
              }
            } else if (v === 'penalty_pro' && bz < -5.4) {
              ballLive = false;
              resetBallToStart();
              if (Math.abs(bx - targetX) < 1.15) {
                lives -= 1;
                playFlipSfx('fail');
                setStatusText(`Saved by 3D Keeper! (${lives} left)`);
                if (lives <= 0) {
                  finishGame(localScore, 'Penalty round ended');
                  return;
                }
              } else if (Math.abs(bx) < 3.0) {
                localScore += 25;
                setScore(localScore);
                playFlipSfx('levelup');
                setStatusText('GOAL! Top bins +25');
              } else {
                lives -= 1;
                playFlipSfx('fail');
                setStatusText(`Wide! (${lives} left)`);
                if (lives <= 0) {
                  finishGame(localScore, 'Penalty round ended');
                  return;
                }
              }
            } else if (v !== 'penalty_pro' && bz < -4.6 && bz > -6.0 && Math.abs(bx - targetX) < 1.15) {
              const heightMatch =
                v === 'hoop_swish'
                  ? by >= 1.8 && by <= 4.1
                  : v === 'archery_wind'
                    ? by >= 0.9 && by <= 3.5
                    : by <= 1.2;
              if (heightMatch) {
                ballLive = false;
                resetBallToStart();
                localScore += 25;
                setScore(localScore);
                playFlipSfx('levelup');
                setStatusText('CLEAN HIT +25!');
              }
            }

            if (bz < -9.5 || by < -1 || bx > 8 || bx < -8) {
              ballLive = false;
              resetBallToStart();
              if (v === 'alley_bowling' && pins.every((p) => p.down)) {
                localScore += 30;
                setScore(localScore);
                pins.forEach((p) => {
                  p.down = false;
                  p.fall = 0;
                  p.mesh.rotation.x = 0;
                  p.mesh.rotation.z = 0;
                });
              }
              if (v === 'cannon_blast' && crates.every((c) => c.hit)) {
                localScore += 30;
                setScore(localScore);
                crates.forEach((c) => {
                  c.hit = false;
                  c.mesh.visible = true;
                });
              }
            }
          }
        }
      }
    });

    return () => stage.dispose();
  }, [finishGame, game.tagline, game.variant, isNearby, runId]);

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
      <div className="relative flex-1 min-h-0 flex flex-col">
        {isNearby ? (
          <div
            ref={mountRef}
            className="relative flex-1 min-h-0 touch-none"
            onPointerDown={(e) => {
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // ignore
              }
              const r = e.currentTarget.getBoundingClientRect();
              ctrlRef.current.tapped = true;
              ctrlRef.current.startX = e.clientX;
              ctrlRef.current.startY = e.clientY;
              ctrlRef.current.aimNx = (e.clientX - r.left) / Math.max(1, r.width);
            }}
            onPointerUp={(e) => {
              ctrlRef.current.dx = e.clientX - ctrlRef.current.startX;
              ctrlRef.current.dy = e.clientY - ctrlRef.current.startY;
              ctrlRef.current.released = true;
            }}
            onPointerCancel={() => {
              ctrlRef.current.released = false;
              ctrlRef.current.tapped = false;
            }}
          />
        ) : (
          <StagePlaceholder title={game.title} accent={game.accent} />
        )}
        {phase === 'playing' && isThrustMode && (
          <div className="shrink-0 grid grid-cols-3 gap-2 p-2.5 bg-black/55 border-t border-white/10">
            <button
              type="button"
              onPointerDown={(e) => {
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {
                  // ignore
                }
                ctrlRef.current.left = true;
              }}
              onPointerUp={() => { ctrlRef.current.left = false; }}
              onPointerCancel={() => { ctrlRef.current.left = false; }}
              onPointerLeave={() => { ctrlRef.current.left = false; }}
              className="min-h-[46px] rounded-xl bg-white/15 text-white font-black text-xs active:bg-white/30"
            >
              {game.variant === 'pinball_surge' ? '◀ Left Flip' : '◀ Left'}
            </button>
            {game.variant === 'lunar_lander' ? (
              <button
                type="button"
                onPointerDown={(e) => {
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {
                    // ignore
                  }
                  ctrlRef.current.up = true;
                }}
                onPointerUp={() => { ctrlRef.current.up = false; }}
                onPointerCancel={() => { ctrlRef.current.up = false; }}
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
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {
                  // ignore
                }
                ctrlRef.current.right = true;
              }}
              onPointerUp={() => { ctrlRef.current.right = false; }}
              onPointerCancel={() => { ctrlRef.current.right = false; }}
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
