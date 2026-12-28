import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { playFlipSfx } from '../../lib/flipAudio';
import { hapticTap } from '../../lib/haptics';
import type { ChaosCardCommonProps } from './FlipChaosCards';
import { FLIP_GAME_BY_ID, getFlipGameBest, saveFlipGameBest } from './flipGameCatalog';
import { FlipGameShell, type ShellPhase } from './FlipGameShell';
import {
  _v1,
  createContactShadowPlane,
  createHorizonMountainsMesh,
  createTrailParticleSystem,
  createVolumetricBeamMesh,
  createVolumetricDustSystem,
  makeNeonGridTexture,
  makePbrAsphaltMaps,
  makePbrRockMaps,
  mountFlipThreeStage,
} from './three/flipThreeCore';
import {
  createBeveledBoxGeometry,
  createCatenaryGantryModel,
  createCityBuildingChunk,
  createConcreteRoadBarrierModel,
  createCyberRunnerModel,
  createMetroTrainModel,
  createPalmTreeModel,
  createPineTreeModel,
  createRailBarricadeModel,
  createSculptedRockMesh,
  createSportsCarModel,
  createStarfighterModel,
  createStreetLampModel,
} from './three/flipThreeModels';

interface Sig3DProps extends ChaosCardCommonProps {
  isNearby?: boolean;
}

function ThreeStagePlaceholder({ accent, title }: { accent: string; title: string }) {
  return (
    <div
      className="flex-1 w-full h-full flex items-center justify-center"
      style={{
        background: `radial-gradient(circle at 50% 35%, ${accent}33, #070B19 72%)`,
      }}
    >
      <p className="text-xs font-bold tracking-widest uppercase text-white/45">{title}</p>
    </div>
  );
}

// ============================================================================
// 1. CAMPUS DASH 3D — Realistic Commuter Rail Corridor + Brick/Glass Campus
// ============================================================================
export function CampusDashGame({
  isActive,
  isNearby = true,
  onReward,
  onNextCard,
  onGameActiveChange,
}: Sig3DProps) {
  const game = FLIP_GAME_BY_ID.campus_dash;
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [statusText, setStatusText] = useState('Arrow keys / WASD or Swipe · Dodge metro trains');
  const [runId, setRunId] = useState(0);

  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef<ShellPhase>('idle');
  const inputRef = useRef({ laneDelta: 0, jump: false, roll: false });
  const swipeRef = useRef<{ x: number; y: number; handled: boolean } | null>(null);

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
      playFlipSfx(finalScore >= 120 ? 'win' : 'fail');
      hapticTap(finalScore >= 120 ? 'success' : 'medium');
      onReward(`Campus Dash 3D: ${finalScore}m`, Math.min(90, Math.max(20, Math.round(finalScore * 0.25))));
      setStatusText(reason);
    },
    [game.id, onReward],
  );

  const start = () => {
    hapticTap('medium');
    playFlipSfx('pop');
    setScore(0);
    setStatusText('Dodge oncoming metro trains!');
    phaseRef.current = 'playing';
    setPhase('playing');
    setRunId((n) => n + 1);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isActive || phaseRef.current !== 'playing') return;
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        inputRef.current.laneDelta = THREE.MathUtils.clamp(inputRef.current.laneDelta - 1, -2, 2);
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        inputRef.current.laneDelta = THREE.MathUtils.clamp(inputRef.current.laneDelta + 1, -2, 2);
      } else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W' || e.key === ' ') {
        e.preventDefault();
        inputRef.current.jump = true;
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        inputRef.current.roll = true;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isActive]);

  useEffect(() => {
    if (!isNearby || !mountRef.current) return undefined;
    const stage = mountFlipThreeStage(mountRef.current, {
      fov: 60,
      bgColor: 0x162032,
      fogColor: 0x6c7c8e,
      fogDensity: 0.01,
      skyColors: {
        top: 0x1d4ed8,
        horizon: 0xfdba74,
        bottom: 0x334155,
        sunColor: 0xfff3d6,
        sunDir: [0.24, 0.22, -0.94],
      },
      keyColor: 0xffe4b5,
      keyIntensity: 1.4,
      rimColor: 0x93c5fd,
      hemiSkyColor: 0xbae6fd,
      hemiGroundColor: 0x292524,
      hemiIntensity: 0.42,
      envIntensity: 0.36,
      shadowExtent: 16,
      enableBloom: true,
      bloomThreshold: 1.34,
      bloomStrength: 0.18,
    });

    const { scene, camera, maxAnisotropy } = stage;
    const laneXs = [-2.75, 0, 2.75];

    scene.add(createHorizonMountainsMesh(0x334155, 130, 14, 1.5));

    // Crushed granite ballast gravel bed + steel parallel rails
    const ballastPbr = makePbrRockMaps('granite', maxAnisotropy);
    ballastPbr.map.repeat.set(3, 28);
    ballastPbr.normalMap.repeat.set(3, 28);
    ballastPbr.roughnessMap.repeat.set(3, 28);
    const trackMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(10.2, 190).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({
        map: ballastPbr.map,
        normalMap: ballastPbr.normalMap,
        roughnessMap: ballastPbr.roughnessMap,
        roughness: 0.94,
        metalness: 0.05,
      }),
    );
    trackMesh.position.z = -75;
    trackMesh.receiveShadow = true;
    scene.add(trackMesh);

    const railMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.88, roughness: 0.24 });
    const railGeo = new THREE.BoxGeometry(0.11, 0.14, 190);
    laneXs.forEach((lx) => {
      [-0.78, 0.78].forEach((ox) => {
        const rail = new THREE.Mesh(railGeo, railMat);
        rail.position.set(lx + ox, 0.08, -75);
        scene.add(rail);
      });
    });

    // Scrolling timber rail ties
    const tieMat = new THREE.MeshStandardMaterial({ color: 0x4a3525, roughness: 0.9 });
    const tieGeo = new THREE.BoxGeometry(2.1, 0.07, 0.28);
    const ties: THREE.Mesh[] = [];
    for (let ti = 0; ti < 18; ti++) {
      laneXs.forEach((lx) => {
        const tie = new THREE.Mesh(tieGeo, tieMat);
        tie.position.set(lx, 0.035, -ti * 6);
        scene.add(tie);
        ties.push(tie);
      });
    }

    // Concrete transit platforms flanking the tracks
    const sideMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.82 });
    const sideGeo = new THREE.BoxGeometry(12, 0.55, 190);
    const leftSide = new THREE.Mesh(sideGeo, sideMat);
    leftSide.position.set(-11.1, 0.22, -75);
    leftSide.receiveShadow = true;
    const rightSide = new THREE.Mesh(sideGeo, sideMat);
    rightSide.position.set(11.1, 0.22, -75);
    rightSide.receiveShadow = true;
    scene.add(leftSide, rightSide);

    // Tactile yellow platform safety edge strips
    const tactileMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.55 });
    const tactileGeo = new THREE.BoxGeometry(0.28, 0.04, 190);
    [-5.25, 5.25].forEach((tx) => {
      const strip = new THREE.Mesh(tactileGeo, tactileMat);
      strip.position.set(tx, 0.52, -75);
      scene.add(strip);
    });

    // Overhead steel commuter-rail catenary gantry arches + power wires
    const gantries: THREE.Group[] = [];
    for (let gi = 0; gi < 5; gi++) {
      const arch = createCatenaryGantryModel(11.4, 6.2);
      arch.position.set(0, 0, -gi * 34 - 16);
      scene.add(arch);
      gantries.push(arch);
    }
    const wireMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.8, roughness: 0.4 });
    const wireGeo = new THREE.CylinderGeometry(0.02, 0.02, 190, 4).rotateX(Math.PI / 2);
    laneXs.forEach((lx) => {
      const wire = new THREE.Mesh(wireGeo, wireMat);
      wire.position.set(lx, 5.38, -75);
      scene.add(wire);
    });

    // Realistic brick & glass campus high-rises + streetlamps + trees
    const scrollers: THREE.Group[] = [];
    for (let i = 0; i < 12; i++) {
      const z = -i * 14;
      [-1, 1].forEach((side) => {
        const g = new THREE.Group();
        g.position.set(side * 8.8, 0.45, z);
        const tint = i % 3 === 0 ? 'brick' : i % 2 === 0 ? 'glass' : 'concrete';
        const b = createCityBuildingChunk(5.0, 9 + ((i * 5 + (side > 0 ? 2 : 0)) % 7) * 1.8, 6.2, tint, maxAnisotropy);
        b.position.x = side * 2.5;
        g.add(b);
        if (i % 2 === 0) {
          const lamp = createStreetLampModel(side as -1 | 1, 5.8, 0xfef3c7);
          lamp.position.set(-side * 1.6, 0, 0);
          g.add(lamp);
        } else {
          const tree = createPineTreeModel(5.2, false);
          tree.position.set(-side * 1.8, 0, 1.5);
          g.add(tree);
        }
        scene.add(g);
        scrollers.push(g);
      });
    }

    const dust = createVolumetricDustSystem(90, 14, 7, 80, 0xfef3c7);
    dust.position.z = -35;
    scene.add(dust);

    const stepDust = createTrailParticleSystem(64, 0xd6d3d1, 0.48, 0.35);
    scene.add(stepDust.points);

    const runner = createCyberRunnerModel({ suitColor: 0x1d4ed8, accentColor: 0xf97316, maxAnisotropy });
    runner.group.position.set(0, 0, 2);
    scene.add(runner.group);
    const runnerShadow = createContactShadowPlane(1.3, 1.3);
    runnerShadow.position.set(0, 0.05, 2);
    scene.add(runnerShadow);

    interface ObsItem {
      type: 'train' | 'hurdle' | 'coin';
      lane: number;
      z: number;
      mesh: THREE.Object3D;
      active: boolean;
      length: number;
    }
    const items: ObsItem[] = [];
    const coinGeo = new THREE.TorusGeometry(0.42, 0.12, 10, 20);
    const coinMat = new THREE.MeshPhysicalMaterial({
      color: 0xfacc15,
      metalness: 0.92,
      roughness: 0.16,
      clearcoat: 1,
    });

    for (let i = 0; i < 4; i++) {
      const m = createMetroTrainModel({
        bodyColor: i % 2 === 0 ? 0xdbeafe : 0xcbd5e1,
        stripeColor: i % 2 === 0 ? 0xdc2626 : 0x2563eb,
        length: 11,
        withBeams: true,
      });
      m.visible = false;
      scene.add(m);
      items.push({ type: 'train', lane: 1, z: -120, mesh: m, active: false, length: 11 });
    }
    // Real steel chevron railway barricades & concrete Jersey dividers (grounded at y=0)
    for (let i = 0; i < 5; i++) {
      const m =
        i % 2 === 0
          ? createRailBarricadeModel(2.2, '#dc2626', '#f8fafc', maxAnisotropy)
          : createConcreteRoadBarrierModel(2.25, maxAnisotropy);
      m.position.y = 0;
      m.visible = false;
      scene.add(m);
      items.push({ type: 'hurdle', lane: 1, z: -120, mesh: m, active: false, length: 0.85 });
    }
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(coinGeo, coinMat);
      m.position.y = 1.05;
      m.visible = false;
      scene.add(m);
      items.push({ type: 'coin', lane: 1, z: -120, mesh: m, active: false, length: 0.6 });
    }

    let lane = 1;
    let playerX = 0;
    let playerY = 0;
    let vy = 0;
    let rollTimer = 0;
    let distance = 0;
    let bonusCoins = 0;
    let speed = 22;
    let spawnCooldown = 0.4;
    let hudSync = 0;
    let jumpBuffer = 0;
    let fovKick = 0;

    camera.position.set(0, 4.3, 8.6);
    camera.lookAt(0, 1.5, -10);

    stage.startLoop((dt, elapsed) => {
      stepDust.update(dt, -2.5);
      if (phaseRef.current === 'playing') {
        if (inputRef.current.laneDelta !== 0) {
          lane = THREE.MathUtils.clamp(lane + Math.sign(inputRef.current.laneDelta), 0, 2);
          inputRef.current.laneDelta -= Math.sign(inputRef.current.laneDelta);
          playFlipSfx('pop');
          hapticTap('light');
        }
        if (inputRef.current.jump) {
          jumpBuffer = 0.15;
          inputRef.current.jump = false;
        }
        if (jumpBuffer > 0) jumpBuffer = Math.max(0, jumpBuffer - dt);
        if (jumpBuffer > 0 && playerY <= 0.06) {
          vy = 13.5;
          rollTimer = 0;
          jumpBuffer = 0;
          playFlipSfx('jump');
          hapticTap('light');
        }
        if (inputRef.current.roll) {
          rollTimer = 0.62;
          if (playerY > 0.2) vy = -16;
          inputRef.current.roll = false;
          playFlipSfx('paddle');
        }

        speed = Math.min(44, 22 + distance * 0.028);
        distance += speed * dt;

        const targetX = laneXs[lane];
        playerX = THREE.MathUtils.damp(playerX, targetX, 14, dt);
        vy -= 34 * dt;
        playerY = Math.max(0, playerY + vy * dt);
        if (playerY === 0 && vy < 0) vy = 0;

        if (rollTimer > 0) {
          rollTimer -= dt;
          runner.group.scale.y = THREE.MathUtils.damp(runner.group.scale.y, 0.52, 18, dt);
        } else {
          runner.group.scale.y = THREE.MathUtils.damp(runner.group.scale.y, 1.0, 16, dt);
        }

        runner.group.position.set(playerX, playerY, 2);
        runner.group.rotation.z = THREE.MathUtils.clamp((playerX - targetX) * 0.14, -0.35, 0.35);
        runnerShadow.position.set(playerX, 0.05, 2);
        runnerShadow.scale.setScalar(Math.max(0.45, 1 - playerY * 0.16));

        const swing = Math.sin(elapsed * speed * 0.55) * (playerY > 0.1 ? 0.3 : 0.85);
        runner.leftLeg.rotation.x = swing;
        runner.rightLeg.rotation.x = -swing;
        runner.leftArm.rotation.x = -swing * 0.8;
        runner.rightArm.rotation.x = swing * 0.8;

        if (playerY <= 0.08 && Math.random() < 0.45) {
          stepDust.emit(playerX + (Math.random() - 0.5) * 0.4, 0.12, 2.3, (Math.random() - 0.5) * 0.8, 0.6, 4.5, 0.35);
        }

        const uvShift = speed * dt * 0.12;
        ballastPbr.map.offset.y -= uvShift;
        ballastPbr.normalMap.offset.y -= uvShift;
        ballastPbr.roughnessMap.offset.y -= uvShift;
        for (const t of ties) {
          t.position.z += speed * dt;
          if (t.position.z > 10) t.position.z -= 18 * 6;
        }
        for (const sg of scrollers) {
          sg.position.z += speed * dt;
          if (sg.position.z > 14) sg.position.z -= 12 * 14;
        }
        for (const ga of gantries) {
          ga.position.z += speed * dt;
          if (ga.position.z > 16) ga.position.z -= 5 * 34;
        }
        dust.position.z += speed * dt * 0.8;
        if (dust.position.z > 5) dust.position.z = -45;

        spawnCooldown -= dt;
        if (spawnCooldown <= 0) {
          spawnCooldown = Math.max(0.55, 1.25 - speed * 0.015);
          const pickLane = Math.floor(Math.random() * 3);
          if (Math.random() < 0.48) {
            const tr = items.find((it) => it.type === 'train' && !it.active);
            if (tr) {
              tr.active = true;
              tr.lane = pickLane;
              tr.z = -105;
              tr.mesh.position.set(laneXs[pickLane], 0, tr.z);
              tr.mesh.visible = true;
            }
          } else {
            const hd = items.find((it) => it.type === 'hurdle' && !it.active);
            if (hd) {
              hd.active = true;
              hd.lane = pickLane;
              hd.z = -95;
              hd.mesh.position.set(laneXs[pickLane], 0, hd.z);
              hd.mesh.visible = true;
            }
          }

          const coinLane = (pickLane + 1 + Math.floor(Math.random() * 2)) % 3;
          let placed = 0;
          for (const cn of items) {
            if (cn.type === 'coin' && !cn.active && placed < 3) {
              cn.active = true;
              cn.lane = coinLane;
              cn.z = -92 - placed * 3.4;
              cn.mesh.position.set(laneXs[coinLane], 1.1, cn.z);
              cn.mesh.visible = true;
              placed++;
            }
          }
        }

        for (const it of items) {
          if (!it.active) continue;
          const itemSpd = it.type === 'train' ? speed * 1.48 : speed;
          it.z += itemSpd * dt;
          it.mesh.position.z = it.z;
          if (it.type === 'coin') it.mesh.rotation.y += dt * 3.8;

          if (it.lane === lane || Math.abs(playerX - laneXs[it.lane]) < 1.15) {
            const halfLen = it.length * 0.5 + 0.45;
            if (Math.abs(it.z - 2) < halfLen) {
              if (it.type === 'coin') {
                it.active = false;
                it.mesh.visible = false;
                bonusCoins += 15;
                playFlipSfx('coin');
                hapticTap('light');
              } else if (it.type === 'hurdle') {
                if (playerY < 0.95 && rollTimer <= 0) {
                  finishGame(Math.round(distance + bonusCoins), 'Clipped metro barrier');
                  break;
                }
              } else if (it.type === 'train') {
                if (playerY < 2.2) {
                  finishGame(Math.round(distance + bonusCoins), 'Collided with express metro');
                  break;
                }
              }
            }
          }

          if (it.z > 14) {
            it.active = false;
            it.mesh.visible = false;
          }
        }

        camera.position.x = THREE.MathUtils.damp(camera.position.x, playerX * 0.55, 7, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, 4.3 + playerY * 0.45, 7, dt);
        fovKick = THREE.MathUtils.damp(fovKick, (speed - 22) * 0.45, 5, dt);
        stage.setFovOffset(fovKick);
        _v1.set(playerX * 0.35, 1.4 + playerY * 0.3, -12);
        camera.lookAt(_v1);

        hudSync += dt;
        if (hudSync > 0.08) {
          hudSync = 0;
          setScore(Math.round(distance + bonusCoins));
        }
      } else if (phaseRef.current === 'idle') {
        runner.group.rotation.y = Math.sin(elapsed * 0.7) * 0.25;
        camera.position.set(Math.sin(elapsed * 0.35) * 1.4, 3.5, 7.8);
        camera.lookAt(0, 1.4, -6);
      }
    });

    return () => stage.dispose();
  }, [finishGame, isNearby, runId]);

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={statusText}
      isActive={isActive}
      onStart={start}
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
            swipeRef.current = { x: e.clientX, y: e.clientY, handled: false };
          }}
          onPointerMove={(e) => {
            const st = swipeRef.current;
            if (!st || st.handled) return;
            const dx = e.clientX - st.x;
            const dy = e.clientY - st.y;
            if (Math.hypot(dx, dy) >= 22) {
              st.handled = true;
              if (Math.abs(dx) > Math.abs(dy)) {
                inputRef.current.laneDelta = dx > 0 ? 1 : -1;
              } else if (dy < 0) {
                inputRef.current.jump = true;
              } else {
                inputRef.current.roll = true;
              }
            }
          }}
          onPointerUp={(e) => {
            const st = swipeRef.current;
            swipeRef.current = null;
            if (!st || st.handled) return;
            const dx = e.clientX - st.x;
            const dy = e.clientY - st.y;
            if (Math.hypot(dx, dy) < 16) {
              const rect = e.currentTarget.getBoundingClientRect();
              const rx = (e.clientX - rect.left) / Math.max(1, rect.width);
              if (rx < 0.33) inputRef.current.laneDelta = -1;
              else if (rx > 0.67) inputRef.current.laneDelta = 1;
              else inputRef.current.jump = true;
              return;
            }
            if (Math.abs(dx) > Math.abs(dy)) {
              inputRef.current.laneDelta = dx > 0 ? 1 : -1;
            } else if (dy < 0) {
              inputRef.current.jump = true;
            } else {
              inputRef.current.roll = true;
            }
          }}
          onPointerCancel={() => {
            swipeRef.current = null;
          }}
        />
      ) : (
        <ThreeStagePlaceholder accent={game.accent} title={game.title} />
      )}
    </FlipGameShell>
  );
}

// ============================================================================
// 2. NITRO RUSH 3D — GTA Vice-City Dusk Wet-Puddle Expressway + Palms & Skyline
// ============================================================================
export function NitroRushGame({
  isActive,
  isNearby = true,
  onReward,
  onNextCard,
  onGameActiveChange,
}: Sig3DProps) {
  const game = FLIP_GAME_BY_ID.nitro_rush;
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [statusText, setStatusText] = useState('Arrow ←/→, A/D, or Swipe · Near-miss triggers Nitro!');
  const [runId, setRunId] = useState(0);

  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef<ShellPhase>('idle');
  const ctrlRef = useRef({ laneDelta: 0 });
  const swipeRef = useRef<{ x: number; y: number; handled: boolean } | null>(null);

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
      playFlipSfx(finalScore >= 180 ? 'win' : 'fail');
      hapticTap(finalScore >= 180 ? 'success' : 'medium');
      onReward(`Nitro Rush 3D: ${finalScore}`, Math.min(95, Math.max(20, Math.round(finalScore * 0.25))));
      setStatusText(reason);
    },
    [game.id, onReward],
  );

  const start = () => {
    hapticTap('medium');
    playFlipSfx('nitro');
    setScore(0);
    setStatusText('Weave wet dusk expressway traffic at 280+ km/h!');
    phaseRef.current = 'playing';
    setPhase('playing');
    setRunId((n) => n + 1);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isActive || phaseRef.current !== 'playing') return;
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        ctrlRef.current.laneDelta = THREE.MathUtils.clamp(ctrlRef.current.laneDelta - 1, -3, 3);
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        ctrlRef.current.laneDelta = THREE.MathUtils.clamp(ctrlRef.current.laneDelta + 1, -3, 3);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isActive]);

  useEffect(() => {
    if (!isNearby || !mountRef.current) return undefined;
    const stage = mountFlipThreeStage(mountRef.current, {
      fov: 56,
      bgColor: 0x161426,
      fogColor: 0x452438,
      fogDensity: 0.0085,
      skyColors: {
        top: 0x172554,
        horizon: 0xf97316,
        bottom: 0x2e1065,
        sunColor: 0xfde68a,
        sunDir: [0.22, 0.11, -0.97],
      },
      keyColor: 0xffd2a1,
      keyIntensity: 1.5,
      rimColor: 0x38bdf8,
      envIntensity: 0.34,
      shadowExtent: 18,
      enableBloom: true,
      bloomThreshold: 1.32,
    });
    const { scene, camera, maxAnisotropy } = stage;
    const lanes = [-3.9, -1.3, 1.3, 3.9];

    scene.add(createHorizonMountainsMesh(0x1f172b, 138, 16, 2.8));

    const roadPbr = makePbrAsphaltMaps(4, maxAnisotropy, 0.8);
    roadPbr.map.repeat.set(1, 22);
    roadPbr.normalMap.repeat.set(1, 22);
    roadPbr.roughnessMap.repeat.set(1, 22);
    const roadMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(11.8, 210).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({
        map: roadPbr.map,
        normalMap: roadPbr.normalMap,
        roughnessMap: roadPbr.roughnessMap,
        roughness: 0.95,
        metalness: 0.12,
      }),
    );
    roadMesh.position.z = -85;
    roadMesh.receiveShadow = true;
    scene.add(roadMesh);

    const railMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.72, metalness: 0.35 });
    [-6.2, 6.2].forEach((rx) => {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.9, 210), railMat);
      wall.position.set(rx, 0.45, -85);
      scene.add(wall);
    });

    // Vice-City palm median + lit high-rises + sodium streetlamps
    const scrollers: THREE.Group[] = [];
    for (let i = 0; i < 12; i++) {
      const g = new THREE.Group();
      g.position.z = -i * 17;
      [-1, 1].forEach((side) => {
        const lamp = createStreetLampModel(side as -1 | 1, 6.5, 0xfde68a);
        lamp.position.set(side * 6.8, 0, 0);
        g.add(lamp);

        const palm = createPalmTreeModel(8.0, -side * 0.75);
        palm.position.set(side * 8.8, 0, -4);
        g.add(palm);

        if (i % 2 === 0) {
          const bldg = createCityBuildingChunk(
            5.8,
            15 + ((i + (side > 0 ? 3 : 0)) % 4) * 5,
            6.8,
            i % 4 === 0 ? 'concrete' : 'glass',
            maxAnisotropy,
          );
          bldg.position.set(side * 14.5, 0, 0);
          g.add(bldg);
        }
      });
      scene.add(g);
      scrollers.push(g);
    }

    const dust = createVolumetricDustSystem(100, 14, 6, 90, 0xfde68a);
    dust.position.z = -40;
    scene.add(dust);

    const spray = createTrailParticleSystem(72, 0xcbd5e1, 0.45, 0.35);
    scene.add(spray.points);

    const playerCar = createSportsCarModel({
      bodyColor: 0x0ea5e9,
      accentColor: 0x38bdf8,
      withHeadlightBeams: true,
    });
    playerCar.group.position.set(lanes[1], 0, 2.2);
    scene.add(playerCar.group);
    const carShadow = createContactShadowPlane(2.4, 4.6);
    carShadow.position.set(lanes[1], 0.03, 2.2);
    scene.add(carShadow);

    const palette = [0xb91c1c, 0xd97706, 0x334155, 0x047857, 0xe2e8f0];
    interface TrafficItem {
      kind: 'car' | 'nitro';
      lane: number;
      z: number;
      speedFactor: number;
      active: boolean;
      passed: boolean;
      car?: ReturnType<typeof createSportsCarModel>;
      mesh: THREE.Object3D;
    }
    const pool: TrafficItem[] = [];
    for (let i = 0; i < 8; i++) {
      const c = createSportsCarModel({
        bodyColor: palette[i % palette.length],
        accentColor: 0xf43f5e,
        withHeadlightBeams: false,
      });
      c.group.visible = false;
      scene.add(c.group);
      pool.push({ kind: 'car', lane: 0, z: -140, speedFactor: 0.45, active: false, passed: false, car: c, mesh: c.group });
    }
    const nitroGeo = new THREE.OctahedronGeometry(0.62, 0);
    const nitroMat = new THREE.MeshPhysicalMaterial({
      color: 0x22d3ee,
      emissive: 0x06b6d4,
      emissiveIntensity: 0.9,
      metalness: 0.3,
      roughness: 0.12,
    });
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(nitroGeo, nitroMat);
      m.position.y = 0.8;
      m.visible = false;
      scene.add(m);
      pool.push({ kind: 'nitro', lane: 0, z: -140, speedFactor: 1, active: false, passed: false, mesh: m });
    }

    let lane = 1;
    let carX = lanes[1];
    let localScore = 0;
    let speed = 34;
    let nitroTimer = 0;
    let spawnT = 0.4;
    let hudT = 0;
    let nitroFov = 0;

    camera.position.set(carX, 3.1, 8.6);
    camera.lookAt(carX, 0.9, -14);

    stage.startLoop((dt, elapsed) => {
      spray.update(dt, -2.5);
      if (phaseRef.current === 'playing') {
        if (ctrlRef.current.laneDelta !== 0) {
          const step = Math.sign(ctrlRef.current.laneDelta);
          lane = THREE.MathUtils.clamp(lane + step, 0, 3);
          ctrlRef.current.laneDelta -= step;
          playFlipSfx('pop');
          hapticTap('light');
        }
        if (nitroTimer > 0) nitroTimer -= dt;
        const boostMult = nitroTimer > 0 ? 1.48 : 1.0;
        speed = Math.min(72, (34 + localScore * 0.05) * boostMult);
        localScore += speed * dt * 0.55;

        const targetX = lanes[lane];
        const prevX = carX;
        carX = THREE.MathUtils.damp(carX, targetX, 13, dt);
        const lateralVel = (carX - prevX) / Math.max(0.001, dt);

        playerCar.group.position.set(carX, 0, 2.2);
        playerCar.group.rotation.y = THREE.MathUtils.clamp(-lateralVel * 0.028, -0.28, 0.28);
        playerCar.group.rotation.z = THREE.MathUtils.clamp(-lateralVel * 0.015, -0.15, 0.15);
        carShadow.position.set(carX, 0.03, 2.2);
        for (const w of playerCar.wheels) w.rotation.x -= speed * dt * 0.42;
        for (const f of playerCar.exhaustCones) f.visible = nitroTimer > 0;

        if (Math.random() < 0.75) {
          spray.emit(carX - 0.85, 0.15, 3.4, -0.4, 0.7, 6.5, 0.35);
          spray.emit(carX + 0.85, 0.15, 3.4, 0.4, 0.7, 6.5, 0.35);
        }

        const uvShift = speed * dt * 0.095;
        roadPbr.map.offset.y -= uvShift;
        roadPbr.normalMap.offset.y -= uvShift;
        roadPbr.roughnessMap.offset.y -= uvShift;
        for (const sg of scrollers) {
          sg.position.z += speed * dt;
          if (sg.position.z > 16) sg.position.z -= 12 * 17;
        }
        dust.position.z += speed * dt * 0.9;
        if (dust.position.z > 10) dust.position.z = -50;

        spawnT -= dt;
        if (spawnT <= 0) {
          spawnT = Math.max(0.32, 0.78 - localScore * 0.0008);
          const pickLane = Math.floor(Math.random() * 4);
          if (Math.random() < 0.22) {
            const ni = pool.find((p) => p.kind === 'nitro' && !p.active);
            if (ni) {
              ni.active = true;
              ni.passed = false;
              ni.lane = pickLane;
              ni.z = -120;
              ni.mesh.position.set(lanes[pickLane], 0.85, ni.z);
              ni.mesh.visible = true;
            }
          } else {
            const tc = pool.find((p) => p.kind === 'car' && !p.active);
            if (tc) {
              tc.active = true;
              tc.passed = false;
              tc.lane = pickLane;
              tc.z = -125;
              tc.speedFactor = 0.45 + Math.random() * 0.18;
              tc.mesh.position.set(lanes[pickLane], 0, tc.z);
              tc.mesh.visible = true;
            }
          }
        }

        for (const item of pool) {
          if (!item.active) continue;
          const relSpeed = item.kind === 'car' ? speed * (1 - item.speedFactor) : speed;
          item.z += relSpeed * dt;
          item.mesh.position.z = item.z;
          if (item.kind === 'nitro') {
            item.mesh.rotation.y += dt * 3.5;
          } else if (item.car) {
            for (const w of item.car.wheels) w.rotation.x -= speed * item.speedFactor * dt * 0.35;
          }

          const dx = Math.abs(carX - lanes[item.lane]);
          const dz = Math.abs(item.z - 2.2);
          if (item.kind === 'nitro') {
            if (dx < 1.35 && dz < 2.2) {
              item.active = false;
              item.mesh.visible = false;
              nitroTimer = 2.6;
              localScore += 30;
              playFlipSfx('nitro');
              hapticTap('medium');
              setStatusText('NITRO OVERDRIVE +30!');
            }
          } else {
            if (dx < 1.3 && dz < 3.4) {
              finishGame(Math.round(localScore), 'Highway collision!');
              break;
            }
            if (!item.passed && item.z > 4.5) {
              item.passed = true;
              if (Math.abs(carX - lanes[item.lane]) < 2.8) {
                localScore += 12;
                setStatusText('Near-miss bonus +12!');
              }
            }
          }

          if (item.z > 16) {
            item.active = false;
            item.mesh.visible = false;
          }
        }

        camera.position.x = THREE.MathUtils.damp(camera.position.x, carX * 0.65, 8, dt);
        nitroFov = THREE.MathUtils.damp(nitroFov, nitroTimer > 0 ? 15 : 0, 6, dt);
        stage.setFovOffset(nitroFov);
        _v1.set(carX * 0.5, 0.9, -15);
        camera.lookAt(_v1);

        hudT += dt;
        if (hudT > 0.08) {
          hudT = 0;
          setScore(Math.round(localScore));
        }
      } else if (phaseRef.current === 'idle') {
        playerCar.group.rotation.y = Math.sin(elapsed * 0.5) * 0.25;
        camera.position.set(Math.sin(elapsed * 0.4) * 2.2, 2.7, 7.6);
        camera.lookAt(lanes[1], 0.8, 0);
      }
    });

    return () => stage.dispose();
  }, [finishGame, isNearby, runId]);

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={statusText}
      isActive={isActive}
      onStart={start}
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
            swipeRef.current = { x: e.clientX, y: e.clientY, handled: false };
          }}
          onPointerMove={(e) => {
            const st = swipeRef.current;
            if (!st || st.handled) return;
            const dx = e.clientX - st.x;
            if (Math.abs(dx) >= 22) {
              st.handled = true;
              ctrlRef.current.laneDelta = dx > 0 ? 1 : -1;
            }
          }}
          onPointerUp={(e) => {
            const st = swipeRef.current;
            swipeRef.current = null;
            if (!st || st.handled) return;
            const dx = e.clientX - st.x;
            if (Math.abs(dx) > 18) {
              ctrlRef.current.laneDelta = dx > 0 ? 1 : -1;
            } else {
              const r = e.currentTarget.getBoundingClientRect();
              ctrlRef.current.laneDelta = e.clientX - r.left < r.width * 0.5 ? -1 : 1;
            }
          }}
          onPointerCancel={() => {
            swipeRef.current = null;
          }}
        />
      ) : (
        <ThreeStagePlaceholder accent={game.accent} title={game.title} />
      )}
    </FlipGameShell>
  );
}

// ============================================================================
// 3. APEX DRIFT 3D — Mountain Touge Circuit + Tire Drift Smoke Plumes
// ============================================================================
export function ApexDriftGame({
  isActive,
  isNearby = true,
  onReward,
  onNextCard,
  onGameActiveChange,
}: Sig3DProps) {
  const game = FLIP_GAME_BY_ID.apex_drift;
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [statusText, setStatusText] = useState('Hold Left / Right or A / D to carve canyon drifts');
  const [runId, setRunId] = useState(0);

  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef<ShellPhase>('idle');
  const steerRef = useRef({ left: false, right: false });

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    if (!isActive) {
      steerRef.current.left = false;
      steerRef.current.right = false;
      if (phaseRef.current === 'playing') {
        phaseRef.current = 'paused';
        setPhase('paused');
      }
    }
  }, [isActive]);

  const finishGame = useCallback(
    (finalScore: number, reason: string) => {
      phaseRef.current = 'over';
      setPhase('over');
      setScore(finalScore);
      setBest(saveFlipGameBest(game.id, finalScore));
      playFlipSfx(finalScore >= 140 ? 'win' : 'fail');
      hapticTap(finalScore >= 140 ? 'success' : 'medium');
      onReward(`Apex Drift 3D: ${finalScore}`, Math.min(90, Math.max(20, Math.round(finalScore * 0.25))));
      setStatusText(reason);
    },
    [game.id, onReward],
  );

  const start = () => {
    steerRef.current.left = false;
    steerRef.current.right = false;
    hapticTap('medium');
    playFlipSfx('nitro');
    setScore(0);
    setStatusText('Carve the mountain pass apexes!');
    phaseRef.current = 'playing';
    setPhase('playing');
    setRunId((n) => n + 1);
  };

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (!isActive || phaseRef.current !== 'playing') return;
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        steerRef.current.left = true;
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        steerRef.current.right = true;
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') steerRef.current.left = false;
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') steerRef.current.right = false;
    };
    const clearSteer = () => {
      steerRef.current.left = false;
      steerRef.current.right = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', clearSteer);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', clearSteer);
    };
  }, [isActive]);

  useEffect(() => {
    if (!isNearby || !mountRef.current) return undefined;
    const stage = mountFlipThreeStage(mountRef.current, {
      fov: 60,
      bgColor: 0x1a1724,
      fogColor: 0x543844,
      fogDensity: 0.009,
      skyColors: {
        top: 0x1e293b,
        horizon: 0xfb923c,
        bottom: 0x2e1a24,
        sunColor: 0xfef3c7,
        sunDir: [-0.26, 0.16, -0.95],
      },
      keyColor: 0xffe4b5,
      keyIntensity: 1.48,
      rimColor: 0xf59e0b,
      envIntensity: 0.34,
      enableBloom: true,
      bloomThreshold: 1.32,
    });
    const { scene, camera, maxAnisotropy } = stage;

    scene.add(createHorizonMountainsMesh(0x28212b, 132, 16, 3.3));

    const roadPbr = makePbrAsphaltMaps(2, maxAnisotropy, 0.45);
    roadPbr.map.repeat.set(1, 2);
    roadPbr.normalMap.repeat.set(1, 2);
    roadPbr.roughnessMap.repeat.set(1, 2);

    const segCount = 26;
    const segLen = 5.5;
    const segments: { group: THREE.Group; z: number }[] = [];
    const segMat = new THREE.MeshStandardMaterial({
      map: roadPbr.map,
      normalMap: roadPbr.normalMap,
      roughnessMap: roadPbr.roughnessMap,
      roughness: 0.95,
      metalness: 0.08,
    });
    const curbRed = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.65 });
    const curbWhite = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.65 });

    for (let i = 0; i < segCount; i++) {
      const g = new THREE.Group();
      const slab = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.2, segLen + 0.1), segMat);
      slab.receiveShadow = true;
      g.add(slab);

      const cMat = i % 2 === 0 ? curbRed : curbWhite;
      const cl = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.28, segLen + 0.1), cMat);
      cl.position.set(-5.4, 0.05, 0);
      const cr = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.28, segLen + 0.1), cMat);
      cr.position.set(5.4, 0.05, 0);
      g.add(cl, cr);

      if (i % 2 === 0) {
        const rockL = createSculptedRockMesh(2.2, 'granite', i, maxAnisotropy);
        rockL.position.set(-8.6, 1.4, 0);
        const pineR = createPineTreeModel(6.2, false);
        pineR.position.set(8.6, 0, 0);
        g.add(rockL, pineR);
      }

      const z = -i * segLen;
      g.position.set(0, -0.1, z);
      scene.add(g);
      segments.push({ group: g, z });
    }

    const driftCar = createSportsCarModel({
      bodyColor: 0xeab308,
      accentColor: 0xf97316,
      withHeadlightBeams: true,
    });
    driftCar.group.position.set(0, 0, 0);
    scene.add(driftCar.group);
    const shadow = createContactShadowPlane(2.4, 4.6);
    scene.add(shadow);

    const tireSmoke = createTrailParticleSystem(90, 0xe2e8f0, 0.85, 0.44);
    scene.add(tireSmoke.points);
    const apexDust = createVolumetricDustSystem(85, 16, 6, 75, 0xfed7aa);
    apexDust.position.z = -30;
    scene.add(apexDust);

    let trackPhase = 0;
    let carX = 0;
    let carVx = 0;
    let speed = 28;
    let localScore = 0;
    let hudT = 0;
    let driftFov = 0;

    const curveAt = (distPhase: number) =>
      Math.sin(distPhase * 0.032) * 8.5 + Math.sin(distPhase * 0.014) * 5.2;

    camera.position.set(0, 3.6, 8.2);
    camera.lookAt(0, 1, -14);

    stage.startLoop((dt, elapsed) => {
      tireSmoke.update(dt, 1.1);
      if (phaseRef.current === 'playing') {
        speed = Math.min(54, 28 + localScore * 0.04);
        trackPhase += speed * dt;

        const steerInput = (steerRef.current.right ? 1 : 0) - (steerRef.current.left ? 1 : 0);
        carVx += steerInput * 36 * dt;
        carVx *= Math.pow(0.08, dt);
        carX += carVx * dt;

        const playerRoadCenter = curveAt(trackPhase);
        const offset = carX - playerRoadCenter;
        if (Math.abs(offset) > 5.3) {
          finishGame(Math.round(localScore), 'Drifted off canyon apex!');
          return;
        }

        const drifting = Math.abs(carVx) > 3.6;
        localScore += speed * dt * (drifting ? 0.95 : 0.45);

        driftCar.group.position.set(carX, 0, 0);
        const driftYaw = -carVx * 0.055;
        driftCar.group.rotation.y = THREE.MathUtils.damp(driftCar.group.rotation.y, driftYaw, 10, dt);
        shadow.position.set(carX, 0.03, 0);
        for (const w of driftCar.wheels) w.rotation.x -= speed * dt * 0.4;
        for (const f of driftCar.exhaustCones) f.visible = drifting;

        if (drifting) {
          tireSmoke.emit(carX - 0.85, 0.22, 1.3, (Math.random() - 0.5) * 1.4, 0.7, 3.2, 0.52);
          tireSmoke.emit(carX + 0.85, 0.22, 1.3, (Math.random() - 0.5) * 1.4, 0.7, 3.2, 0.52);
        }

        for (const seg of segments) {
          seg.z += speed * dt;
          if (seg.z > 8) seg.z -= segCount * segLen;
          const worldDist = trackPhase - seg.z;
          const cx = curveAt(worldDist);
          seg.group.position.x = cx;
          seg.group.position.z = seg.z;
          const nextCx = curveAt(worldDist + 1.5);
          seg.group.rotation.y = Math.atan2(cx - nextCx, 1.5);
        }

        camera.position.x = THREE.MathUtils.damp(camera.position.x, carX - steerInput * 0.8, 7, dt);
        driftFov = THREE.MathUtils.damp(driftFov, drifting ? 8 : 0, 5, dt);
        stage.setFovOffset(driftFov);
        _v1.set(curveAt(trackPhase + 14), 0.9, -14);
        camera.lookAt(_v1);

        hudT += dt;
        if (hudT > 0.08) {
          hudT = 0;
          setScore(Math.round(localScore));
        }
      } else if (phaseRef.current === 'idle') {
        driftCar.group.rotation.y = Math.sin(elapsed * 0.6) * 0.35;
      }
    });

    return () => stage.dispose();
  }, [finishGame, isNearby, runId]);

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={statusText}
      isActive={isActive}
      onStart={start}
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
        <div className="relative flex-1 min-h-0 touch-none flex flex-col">
          <div ref={mountRef} className="absolute inset-0" />
          {phase === 'playing' && (
            <div className="absolute inset-x-3 bottom-3 z-10 grid grid-cols-2 gap-2.5 pointer-events-auto">
              <button
                type="button"
                onPointerDown={(e) => {
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {
                    // ignore
                  }
                  steerRef.current.left = true;
                }}
                onPointerUp={() => { steerRef.current.left = false; }}
                onPointerCancel={() => { steerRef.current.left = false; }}
                onPointerLeave={() => { steerRef.current.left = false; }}
                className="min-h-[50px] rounded-2xl bg-black/55 border border-white/25 text-white font-black text-sm active:bg-white/25"
              >
                ◀ Drift Left
              </button>
              <button
                type="button"
                onPointerDown={(e) => {
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {
                    // ignore
                  }
                  steerRef.current.right = true;
                }}
                onPointerUp={() => { steerRef.current.right = false; }}
                onPointerCancel={() => { steerRef.current.right = false; }}
                onPointerLeave={() => { steerRef.current.right = false; }}
                className="min-h-[50px] rounded-2xl bg-black/55 border border-white/25 text-white font-black text-sm active:bg-white/25"
              >
                Drift Right ▶
              </button>
            </div>
          )}
        </div>
      ) : (
        <ThreeStagePlaceholder accent={game.accent} title={game.title} />
      )}
    </FlipGameShell>
  );
}

// ============================================================================
// 4. STACK TOWER 3D — Architectural Rooftop Plaza + Precision Machined Slabs
// ============================================================================
export function StackTowerGame({
  isActive,
  isNearby = true,
  onReward,
  onNextCard,
  onGameActiveChange,
}: Sig3DProps) {
  const game = FLIP_GAME_BY_ID.stack_tower;
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [statusText, setStatusText] = useState('Tap or Space when slabs align!');
  const [runId, setRunId] = useState(0);

  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef<ShellPhase>('idle');
  const dropTapRef = useRef(false);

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
      playFlipSfx(finalScore >= 12 ? 'win' : 'fail');
      hapticTap(finalScore >= 12 ? 'success' : 'medium');
      onReward(`Stack Tower 3D: ${finalScore} tiers`, Math.min(85, Math.max(15, finalScore * 4)));
      setStatusText(reason);
    },
    [game.id, onReward],
  );

  const start = () => {
    hapticTap('medium');
    playFlipSfx('pop');
    setScore(0);
    setStatusText('Drop machined 3D slabs on dead-center streaks!');
    phaseRef.current = 'playing';
    setPhase('playing');
    setRunId((n) => n + 1);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isActive || phaseRef.current !== 'playing') return;
      if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowDown') {
        e.preventDefault();
        dropTapRef.current = true;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isActive]);

  useEffect(() => {
    if (!isNearby || !mountRef.current) return undefined;
    const stage = mountFlipThreeStage(mountRef.current, {
      fov: 44,
      bgColor: 0x161b26,
      fogColor: 0x3b3d54,
      fogDensity: 0.014,
      skyColors: {
        top: 0x0f172a,
        horizon: 0xfb923c,
        bottom: 0x1e293b,
        sunColor: 0xfef3c7,
        sunDir: [0.32, 0.25, -0.9],
      },
      keyColor: 0xfff7ed,
      keyIntensity: 1.4,
      rimColor: 0xf59e0b,
      envIntensity: 0.38,
      enableBloom: true,
      bloomThreshold: 1.34,
      bloomStrength: 0.18,
    });
    const { scene, camera, maxAnisotropy } = stage;

    scene.add(createHorizonMountainsMesh(0x282d3d, 130, 14, 1.9));

    const plazaPbr = makePbrRockMaps('granite', maxAnisotropy);
    plazaPbr.map.repeat.set(6, 6);
    plazaPbr.normalMap.repeat.set(6, 6);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({
        map: plazaPbr.map,
        normalMap: plazaPbr.normalMap,
        roughness: 0.72,
        metalness: 0.12,
      }),
    );
    floor.position.y = -0.35;
    floor.receiveShadow = true;
    scene.add(floor);

    const slabH = 0.56;
    const makeSlabMat = (tier: number) =>
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color().setHSL(((tier * 0.045) % 1 + 0.06) % 1, 0.52, 0.48),
        roughness: 0.26,
        metalness: 0.35,
        clearcoat: 0.75,
      });

    const baseMesh = new THREE.Mesh(createBeveledBoxGeometry(3.2, slabH, 3.2, 0.06), makeSlabMat(0));
    baseMesh.castShadow = true;
    baseMesh.receiveShadow = true;
    scene.add(baseMesh);

    interface SlabState {
      x: number;
      z: number;
      w: number;
      d: number;
    }
    const stack: SlabState[] = [{ x: 0, z: 0, w: 3.2, d: 3.2 }];
    const fallingPieces: { mesh: THREE.Mesh; vx: number; vy: number; vz: number; rot: number }[] = [];

    let tier = 1;
    let axis: 'x' | 'z' = 'x';
    let curW = 3.2;
    let curD = 3.2;
    let curX = -4.2;
    let curZ = 0;
    let dir = 1;
    let activeMesh = new THREE.Mesh(createBeveledBoxGeometry(curW, slabH, curD, 0.06), makeSlabMat(1));
    activeMesh.position.set(curX, tier * slabH, curZ);
    activeMesh.castShadow = true;
    scene.add(activeMesh);

    const stackDust = createVolumetricDustSystem(75, 14, 14, 14, 0xfef3c7);
    scene.add(stackDust);
    const pulseRingMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const pulseRing = new THREE.Mesh(
      new THREE.RingGeometry(1.5, 2.05, 32).rotateX(-Math.PI / 2),
      pulseRingMat,
    );
    scene.add(pulseRing);
    let ringLife = 0;

    camera.position.set(6.5, 6.2, 6.5);
    camera.lookAt(0, 0.8, 0);

    stage.startLoop((dt) => {
      if (ringLife > 0) {
        ringLife = Math.max(0, ringLife - dt * 2.2);
        pulseRing.scale.setScalar(1 + (1 - ringLife) * 1.15);
        pulseRingMat.opacity = ringLife * 0.85;
      }
      for (let i = fallingPieces.length - 1; i >= 0; i--) {
        const fp = fallingPieces[i];
        fp.vy -= 18 * dt;
        fp.mesh.position.x += fp.vx * dt;
        fp.mesh.position.y += fp.vy * dt;
        fp.mesh.position.z += fp.vz * dt;
        fp.mesh.rotation.x += fp.rot * dt;
        if (fp.mesh.position.y < -8) {
          scene.remove(fp.mesh);
          fp.mesh.geometry.dispose();
          (fp.mesh.material as THREE.Material).dispose();
          fallingPieces.splice(i, 1);
        }
      }

      if (phaseRef.current === 'playing') {
        const moveSpd = Math.min(7.8, 3.6 + tier * 0.14);
        if (axis === 'x') {
          curX += dir * moveSpd * dt;
          if (curX > 4.2) dir = -1;
          else if (curX < -4.2) dir = 1;
        } else {
          curZ += dir * moveSpd * dt;
          if (curZ > 4.2) dir = -1;
          else if (curZ < -4.2) dir = 1;
        }
        activeMesh.position.set(curX, tier * slabH, curZ);

        if (dropTapRef.current) {
          dropTapRef.current = false;
          const prev = stack[stack.length - 1];
          const delta = axis === 'x' ? curX - prev.x : curZ - prev.z;
          const size = axis === 'x' ? curW : curD;

          if (Math.abs(delta) >= size) {
            finishGame(tier - 1, 'Overhung completely!');
            return;
          }

          const perfect = Math.abs(delta) < 0.16;
          const nextSize = perfect ? size : size - Math.abs(delta);
          const nextPos = perfect
            ? axis === 'x'
              ? prev.x
              : prev.z
            : (axis === 'x' ? prev.x : prev.z) + delta * 0.5;

          scene.remove(activeMesh);
          activeMesh.geometry.dispose();
          (activeMesh.material as THREE.Material).dispose();

          const placedW = axis === 'x' ? nextSize : curW;
          const placedD = axis === 'z' ? nextSize : curD;
          const placedX = axis === 'x' ? nextPos : prev.x;
          const placedZ = axis === 'z' ? nextPos : prev.z;

          const placedMesh = new THREE.Mesh(
            createBeveledBoxGeometry(placedW, slabH, placedD, 0.06),
            makeSlabMat(tier),
          );
          placedMesh.position.set(placedX, tier * slabH, placedZ);
          placedMesh.castShadow = true;
          placedMesh.receiveShadow = true;
          scene.add(placedMesh);
          if (perfect) {
            pulseRing.position.set(placedX, tier * slabH + slabH * 0.52, placedZ);
            pulseRing.scale.setScalar(0.95);
            ringLife = 1.0;
          }

          if (!perfect) {
            const cutSize = Math.abs(delta);
            const cutMesh = new THREE.Mesh(
              createBeveledBoxGeometry(
                axis === 'x' ? cutSize : curW,
                slabH,
                axis === 'z' ? cutSize : curD,
                0.05,
              ),
              makeSlabMat(tier),
            );
            const sign = Math.sign(delta);
            cutMesh.position.set(
              axis === 'x' ? placedX + sign * (nextSize * 0.5 + cutSize * 0.5) : placedX,
              tier * slabH,
              axis === 'z' ? placedZ + sign * (nextSize * 0.5 + cutSize * 0.5) : placedZ,
            );
            scene.add(cutMesh);
            fallingPieces.push({
              mesh: cutMesh,
              vx: axis === 'x' ? sign * 2.2 : 0,
              vy: 0,
              vz: axis === 'z' ? sign * 2.2 : 0,
              rot: sign * 2.8,
            });
          }

          stack.push({ x: placedX, z: placedZ, w: placedW, d: placedD });
          curW = placedW;
          curD = placedD;
          setScore(tier);
          setStatusText(perfect ? `PERFECT! Streak tier ${tier}` : `Tier ${tier}`);
          playFlipSfx(perfect ? 'levelup' : 'pop');
          hapticTap(perfect ? 'medium' : 'light');

          tier += 1;
          axis = tier % 2 === 1 ? 'x' : 'z';
          curX = axis === 'x' ? -4.1 : placedX;
          curZ = axis === 'z' ? -4.1 : placedZ;
          dir = 1;
          activeMesh = new THREE.Mesh(
            createBeveledBoxGeometry(curW, slabH, curD, 0.06),
            makeSlabMat(tier),
          );
          activeMesh.position.set(curX, tier * slabH, curZ);
          activeMesh.castShadow = true;
          scene.add(activeMesh);
        }
      }

      const targetCamY = 5.4 + tier * slabH;
      camera.position.y = THREE.MathUtils.damp(camera.position.y, targetCamY, 6, dt);
      _v1.set(0, tier * slabH - 0.5, 0);
      camera.lookAt(_v1);
    });

    return () => stage.dispose();
  }, [finishGame, isNearby, runId]);

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={statusText}
      isActive={isActive}
      onStart={start}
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
          onPointerDown={() => {
            if (phaseRef.current === 'playing') dropTapRef.current = true;
          }}
        />
      ) : (
        <ThreeStagePlaceholder accent={game.accent} title={game.title} />
      )}
    </FlipGameShell>
  );
}

// ============================================================================
// 5. CAMPUS FLAP 3D — Downtown Dusk Skyscraper Flight (Space/Up + Tap)
// ============================================================================
export function CampusFlapGame({
  isActive,
  isNearby = true,
  onReward,
  onNextCard,
  onGameActiveChange,
}: Sig3DProps) {
  const game = FLIP_GAME_BY_ID.campus_flap;
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [statusText, setStatusText] = useState('Tap or press Space / Up to fly between towers');
  const [runId, setRunId] = useState(0);

  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef<ShellPhase>('idle');
  const flapRef = useRef(false);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    if (!isActive && phaseRef.current === 'playing') {
      phaseRef.current = 'paused';
      setPhase('paused');
    }
  }, [isActive]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isActive || phaseRef.current !== 'playing') return;
      if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        flapRef.current = true;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isActive]);

  const finishGame = useCallback(
    (finalScore: number, reason: string) => {
      phaseRef.current = 'over';
      setPhase('over');
      setScore(finalScore);
      setBest(saveFlipGameBest(game.id, finalScore));
      playFlipSfx(finalScore >= 12 ? 'win' : 'fail');
      hapticTap(finalScore >= 12 ? 'success' : 'medium');
      onReward(`Campus Flap 3D: ${finalScore}`, Math.min(85, Math.max(15, finalScore * 5)));
      setStatusText(reason);
    },
    [game.id, onReward],
  );

  const start = () => {
    hapticTap('medium');
    playFlipSfx('pop');
    setScore(0);
    setStatusText('Thread the downtown skyline towers!');
    phaseRef.current = 'playing';
    setPhase('playing');
    setRunId((n) => n + 1);
  };

  useEffect(() => {
    if (!isNearby || !mountRef.current) return undefined;
    const stage = mountFlipThreeStage(mountRef.current, {
      fov: 58,
      bgColor: 0x162236,
      fogColor: 0x5c4755,
      fogDensity: 0.011,
      skyColors: {
        top: 0x0f172a,
        horizon: 0xf97316,
        bottom: 0x1e293b,
        sunColor: 0xfef3c7,
        sunDir: [0.35, 0.22, -0.91],
      },
      keyColor: 0xffedd5,
      keyIntensity: 1.4,
      rimColor: 0x38bdf8,
      envIntensity: 0.38,
      enableBloom: true,
      bloomThreshold: 1.34,
      bloomStrength: 0.18,
    });
    const { scene, camera, maxAnisotropy } = stage;

    scene.add(createHorizonMountainsMesh(0x1f2937, 130, 15, 2.7));

    const glider = createStarfighterModel(0xea580c, 0xfacc15);
    glider.rotation.y = -Math.PI / 2;
    glider.scale.setScalar(0.75);
    glider.position.set(-2.4, 0, 0);
    scene.add(glider);

    const jetTrail = createTrailParticleSystem(64, 0xfdba74, 0.48, 0.36);
    scene.add(jetTrail.points);

    const dust = createVolumetricDustSystem(85, 16, 12, 30, 0xfef3c7);
    scene.add(dust);

    // Urban harbor avenue below skyline towers so world feels grounded
    const cityFloorTex = makePbrAsphaltMaps(2, maxAnisotropy, 0.55);
    cityFloorTex.map.repeat.set(8, 2);
    cityFloorTex.normalMap.repeat.set(8, 2);
    const cityFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(80, 32).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({
        map: cityFloorTex.map,
        normalMap: cityFloorTex.normalMap,
        roughness: 0.72,
        metalness: 0.14,
      }),
    );
    cityFloor.position.set(0, -7.8, -2);
    cityFloor.receiveShadow = true;
    scene.add(cityFloor);

    interface GatePair {
      group: THREE.Group;
      x: number;
      gapY: number;
      scored: boolean;
    }
    const gates: GatePair[] = [];
    for (let i = 0; i < 6; i++) {
      const gg = new THREE.Group();
      const top = createCityBuildingChunk(2.3, 14, 2.3, i % 2 === 0 ? 'glass' : 'concrete', maxAnisotropy);
      top.rotation.z = Math.PI;
      top.position.y = 16.4;
      const bot = createCityBuildingChunk(2.3, 14, 2.3, i % 2 === 0 ? 'glass' : 'concrete', maxAnisotropy);
      bot.position.y = -16.4;
      gg.add(top, bot);
      const x = 10 + i * 8.2;
      const gapY = (Math.random() - 0.5) * 4.8;
      gg.position.set(x, gapY, 0);
      scene.add(gg);
      gates.push({ group: gg, x, gapY, scored: false });
    }

    let gy = 0;
    let gvy = 0;
    let localScore = 0;

    camera.position.set(-1.2, 0.4, 13.5);
    camera.lookAt(1.5, 0, 0);

    stage.startLoop((dt, elapsed) => {
      jetTrail.update(dt, -0.35);
      if (phaseRef.current === 'playing') {
        if (flapRef.current) {
          flapRef.current = false;
          gvy = 9.6;
          playFlipSfx('jump');
          hapticTap('light');
          for (let k = 0; k < 4; k++) {
            jetTrail.emit(-3.0, gy - 0.1, 0, -4.5 + (Math.random() - 0.5) * 1.5, -1.6 + Math.random() * 1.2, (Math.random() - 0.5) * 0.4, 0.35);
          }
        }
        gvy -= 26 * dt;
        gy += gvy * dt;
        glider.position.y = gy;
        glider.rotation.z = THREE.MathUtils.clamp(gvy * 0.06, -0.55, 0.55);
        if (Math.random() < 0.65) {
          jetTrail.emit(-3.1, gy, 0, -5.5, (Math.random() - 0.5) * 0.8, 0, 0.28);
        }

        if (gy > 7.2 || gy < -7.2) {
          finishGame(localScore, 'Lost altitude!');
          return;
        }

        const flySpd = 6.2 + Math.min(3.5, localScore * 0.12);
        cityFloorTex.map.offset.x += flySpd * dt * 0.08;
        cityFloorTex.normalMap.offset.x = cityFloorTex.map.offset.x;
        for (const gt of gates) {
          gt.x -= flySpd * dt;
          gt.group.position.x = gt.x;

          if (!gt.scored && gt.x < -2.4) {
            gt.scored = true;
            localScore += 1;
            setScore(localScore);
            playFlipSfx('coin');
          }

          if (Math.abs(gt.x - -2.4) < 1.65 && Math.abs(gy - gt.gapY) > 1.9) {
            finishGame(localScore, 'Clipped skyline tower!');
            return;
          }

          if (gt.x < -14) {
            gt.x += 6 * 8.2;
            gt.gapY = (Math.random() - 0.5) * 5.2;
            gt.group.position.y = gt.gapY;
            gt.scored = false;
          }
        }
      } else if (phaseRef.current === 'idle') {
        glider.position.y = Math.sin(elapsed * 2.4) * 0.45;
        glider.rotation.z = Math.cos(elapsed * 2.4) * 0.12;
      }
    });

    return () => stage.dispose();
  }, [finishGame, isNearby, runId]);

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={statusText}
      isActive={isActive}
      onStart={start}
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
          onPointerDown={() => {
            if (phaseRef.current === 'playing') flapRef.current = true;
          }}
        />
      ) : (
        <ThreeStagePlaceholder accent={game.accent} title={game.title} />
      )}
    </FlipGameShell>
  );
}

// ============================================================================
// 6. NEON SNAKE 3D — Brushed Slate Arena + Sculpted Energy Cores
// ============================================================================
export function NeonSnakeGame({
  isActive,
  isNearby = true,
  onReward,
  onNextCard,
  onGameActiveChange,
}: Sig3DProps) {
  const game = FLIP_GAME_BY_ID.neon_snake;
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [statusText, setStatusText] = useState('Arrow keys / WASD or Swipe to steer');
  const [runId, setRunId] = useState(0);

  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef<ShellPhase>('idle');
  const dirQueueRef = useRef<{ dx: number; dz: number }[]>([]);
  const swipeRef = useRef<{ x: number; y: number; handled: boolean } | null>(null);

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
      playFlipSfx(finalScore >= 80 ? 'win' : 'fail');
      hapticTap(finalScore >= 80 ? 'success' : 'medium');
      onReward(`Neon Snake 3D: ${finalScore}`, Math.min(85, Math.max(15, Math.round(finalScore * 0.5))));
      setStatusText(reason);
    },
    [game.id, onReward],
  );

  const start = () => {
    hapticTap('medium');
    playFlipSfx('pop');
    dirQueueRef.current = [];
    setScore(0);
    setStatusText('Collect glowing energy cores!');
    phaseRef.current = 'playing';
    setPhase('playing');
    setRunId((n) => n + 1);
  };

  const lastDirRef = useRef({ dx: 1, dz: 0 });
  const queueDir = (dx: number, dz: number) => {
    const q = dirQueueRef.current;
    if (q.length >= 2) return;
    const prev = q.length > 0 ? q[q.length - 1] : lastDirRef.current;
    if ((dx === -prev.dx && dz === -prev.dz) || (dx === prev.dx && dz === prev.dz)) return;
    q.push({ dx, dz });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isActive || phaseRef.current !== 'playing') return;
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        queueDir(0, -1);
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        queueDir(0, 1);
      } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        queueDir(-1, 0);
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        queueDir(1, 0);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isActive]);

  useEffect(() => {
    if (!isNearby || !mountRef.current) return undefined;
    const stage = mountFlipThreeStage(mountRef.current, {
      fov: 50,
      bgColor: 0x090d16,
      fogColor: 0x131b2e,
      fogDensity: 0.012,
      skyColors: { top: 0x050814, horizon: 0x1e293b, bottom: 0x03050c },
      keyColor: 0xe0f2fe,
      rimColor: 0x22d3ee,
      enableBloom: true,
    });
    const { scene, camera, maxAnisotropy } = stage;
    const gridN = 13;
    const half = (gridN - 1) * 0.5;

    const floorTex = makeNeonGridTexture('#38BDF8', '#0D1322', maxAnisotropy);
    floorTex.repeat.set(gridN, gridN);
    const board = new THREE.Mesh(
      new THREE.PlaneGeometry(gridN, gridN).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.45, metalness: 0.35 }),
    );
    board.receiveShadow = true;
    scene.add(board);

    const wallMat = new THREE.MeshPhysicalMaterial({ color: 0x334155, metalness: 0.75, roughness: 0.25 });
    [
      [0, -half - 0.65, gridN + 1.4, 0.4],
      [0, half + 0.65, gridN + 1.4, 0.4],
      [-half - 0.65, 0, 0.4, gridN + 1.4],
      [half + 0.65, 0, 0.4, gridN + 1.4],
    ].forEach(([wx, wz, ww, wd]) => {
      const m = new THREE.Mesh(createBeveledBoxGeometry(ww, 0.65, wd, 0.06), wallMat);
      m.position.set(wx, 0.32, wz);
      scene.add(m);
    });

    const headGeo = createBeveledBoxGeometry(0.84, 0.74, 0.84, 0.16);
    const headMat = new THREE.MeshPhysicalMaterial({
      color: 0x0284c7,
      metalness: 0.4,
      roughness: 0.18,
      clearcoat: 1,
    });
    const segGeo = createBeveledBoxGeometry(0.74, 0.6, 0.74, 0.14);
    const segMat = new THREE.MeshPhysicalMaterial({
      color: 0x0ea5e9,
      metalness: 0.35,
      roughness: 0.25,
    });

    const snake = [
      { x: 0, z: 0 },
      { x: -1, z: 0 },
      { x: -2, z: 0 },
    ];
    const eyeGeo = new THREE.SphereGeometry(0.11, 10, 10);
    const eyeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xe0f2fe,
      emissiveIntensity: 0.9,
      roughness: 0.15,
    });
    const segMeshes: THREE.Mesh[] = snake.map((pt, i) => {
      const m = new THREE.Mesh(i === 0 ? headGeo : segGeo, i === 0 ? headMat : segMat);
      m.position.set(pt.x, i === 0 ? 0.42 : 0.34, pt.z);
      m.castShadow = true;
      if (i === 0) {
        const el = new THREE.Mesh(eyeGeo, eyeMat);
        el.position.set(0.22, 0.14, -0.2);
        const er = new THREE.Mesh(eyeGeo, eyeMat);
        er.position.set(0.22, 0.14, 0.2);
        m.add(el, er);
      }
      scene.add(m);
      return m;
    });
    const snakeDust = createVolumetricDustSystem(65, 16, 8, 16, 0x38bdf8);
    scene.add(snakeDust);

    const foodMesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.42, 0),
      new THREE.MeshPhysicalMaterial({
        color: 0xfacc15,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.75,
        metalness: 0.4,
        roughness: 0.12,
      }),
    );
    foodMesh.position.set(3, 0.48, 2);
    scene.add(foodMesh);
    const foodBeam = createVolumetricBeamMesh(0xfacc15, 0.15, 0.6, 2.4, 0.22);
    foodBeam.position.set(3, 2.4, 2);
    scene.add(foodBeam);

    let food = { x: 3, z: 2 };
    let dir = { dx: 1, dz: 0 };
    lastDirRef.current = dir;
    let stepTimer = 0;
    let localScore = 0;

    camera.position.set(0, 12.5, 9.8);
    camera.lookAt(0, 0, 0.5);

    stage.startLoop((dt, elapsed) => {
      foodMesh.rotation.y += dt * 3;
      foodMesh.position.y = 0.48 + Math.sin(elapsed * 4) * 0.08;

      if (phaseRef.current === 'playing') {
        stepTimer += dt;
        const interval = Math.max(0.11, 0.22 - localScore * 0.0005);
        if (stepTimer >= interval) {
          stepTimer -= interval;
          const nextQ = dirQueueRef.current.shift();
          if (nextQ && !(nextQ.dx === -dir.dx && nextQ.dz === -dir.dz)) {
            dir = nextQ;
          }
          lastDirRef.current = dir;
          const nx = snake[0].x + dir.dx;
          const nz = snake[0].z + dir.dz;

          if (Math.abs(nx) > half || Math.abs(nz) > half || snake.some((s) => s.x === nx && s.z === nz)) {
            finishGame(localScore, 'Crashed into arena wall or tail!');
            return;
          }

          snake.unshift({ x: nx, z: nz });
          if (nx === food.x && nz === food.z) {
            localScore += 10;
            setScore(localScore);
            playFlipSfx('coin');
            hapticTap('light');
            const newM = new THREE.Mesh(segGeo, segMat);
            newM.castShadow = true;
            newM.position.set(snake[snake.length - 1].x, 0.34, snake[snake.length - 1].z);
            scene.add(newM);
            segMeshes.push(newM);
            let tries = 0;
            do {
              food = {
                x: Math.floor(Math.random() * gridN) - half,
                z: Math.floor(Math.random() * gridN) - half,
              };
              tries++;
            } while (tries < 200 && snake.some((s) => s.x === food.x && s.z === food.z));
            foodMesh.position.set(food.x, 0.48, food.z);
            foodBeam.position.set(food.x, 2.4, food.z);
          } else {
            snake.pop();
          }
        }

        // Smooth visual glide toward target grid cell + head facing
        snake.forEach((pt, idx) => {
          const sm = segMeshes[idx];
          if (!sm) return;
          sm.position.x = THREE.MathUtils.damp(sm.position.x, pt.x, 22, dt);
          sm.position.z = THREE.MathUtils.damp(sm.position.z, pt.z, 22, dt);
          sm.position.y = idx === 0 ? 0.42 : 0.34;
          if (idx === 0) {
            sm.rotation.y = Math.atan2(-dir.dz, dir.dx);
          }
        });
      }
    });

    return () => stage.dispose();
  }, [finishGame, isNearby, runId]);

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={statusText}
      isActive={isActive}
      onStart={start}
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
            swipeRef.current = { x: e.clientX, y: e.clientY, handled: false };
          }}
          onPointerMove={(e) => {
            const st = swipeRef.current;
            if (!st || st.handled) return;
            const dx = e.clientX - st.x;
            const dy = e.clientY - st.y;
            if (Math.hypot(dx, dy) >= 20) {
              st.handled = true;
              if (Math.abs(dx) > Math.abs(dy)) queueDir(dx > 0 ? 1 : -1, 0);
              else queueDir(0, dy > 0 ? 1 : -1);
            }
          }}
          onPointerUp={(e) => {
            const st = swipeRef.current;
            swipeRef.current = null;
            if (!st || st.handled) return;
            const dx = e.clientX - st.x;
            const dy = e.clientY - st.y;
            if (Math.hypot(dx, dy) < 15) return;
            if (Math.abs(dx) > Math.abs(dy)) queueDir(dx > 0 ? 1 : -1, 0);
            else queueDir(0, dy > 0 ? 1 : -1);
          }}
          onPointerCancel={() => {
            swipeRef.current = null;
          }}
        />
      ) : (
        <ThreeStagePlaceholder accent={game.accent} title={game.title} />
      )}
    </FlipGameShell>
  );
}
