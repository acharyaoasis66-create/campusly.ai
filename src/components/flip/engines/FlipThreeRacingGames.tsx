import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Flame } from 'lucide-react';
import { playFlipSfx } from '../../../lib/flipAudio';
import { hapticTap } from '../../../lib/haptics';
import type { ChaosCardCommonProps } from '../FlipChaosCards';
import { getFlipGameBest, saveFlipGameBest, type FlipGameDef } from '../flipGameCatalog';
import { FlipGameShell, type ShellPhase } from '../FlipGameShell';
import {
  _v1,
  createContactShadowPlane,
  createHorizonMountainsMesh,
  createRapidsWaterMaterial,
  createTrailParticleSystem,
  createVolumetricBeamMesh,
  createVolumetricDustSystem,
  makeBulletTrackViaductMaps,
  makeCityNightGridTexture,
  makeGrandPrixTrackMaps,
  makePbrAsphaltMaps,
  makePbrRockMaps,
  makePbrSandMaps,
  makePbrSnowMaps,
  makeTurfStripeTexture,
  mountFlipThreeStage,
} from '../three/flipThreeCore';
import {
  createCanyonArchModel,
  createCatenaryGantryModel,
  createCityBuildingChunk,
  createConcreteRoadBarrierModel,
  createDragChristmasTreeModel,
  createDroneModel,
  createDuneBuggyModel,
  createGpStartGantryModel,
  createGrandstandModel,
  createKayakModel,
  createMotoModel,
  createPalmTreeModel,
  createPineTreeModel,
  createRailBarricadeModel,
  createSaguaroCactusModel,
  createSculptedRockMesh,
  createShinkansenBulletModel,
  createSportsCarModel,
  createStreetLampModel,
  createWoodBridgeArchModel,
} from '../three/flipThreeModels';

interface EngineProps extends ChaosCardCommonProps {
  game: FlipGameDef;
  isNearby?: boolean;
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

/**
 * Creates a displaced 3D ground/bank ribbon on either side of a corridor
 * (organic desert sand dunes, snowy alpine slopes, or granite canyon banks).
 */
function createDisplacedTerrainBank(
  side: -1 | 1,
  length: number,
  width: number,
  mat: THREE.Material,
  heightAmplitude: number,
  seed: number,
): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(width, length, 10, 36);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    // Distance from road edge inward toward hillside
    const distFromEdge = Math.max(0, (side > 0 ? x + width * 0.5 : width * 0.5 - x) / width);
    const slope = Math.pow(distFromEdge, 1.35) * heightAmplitude * 2.2;
    const undulation =
      Math.sin(z * 0.08 + seed) * Math.cos(x * 0.25) * heightAmplitude * 0.65 +
      Math.sin(z * 0.22 - seed * 2) * heightAmplitude * 0.3;
    pos.setY(i, Math.max(-0.25, slope + undulation * distFromEdge));
  }
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

export function FlipThreeRacingGames(props: EngineProps) {
  switch (props.game.variant) {
    case 'drag_shift':
      return <DragShift3DGame {...props} />;
    case 'pit_stop':
      return <PitStop3DGame {...props} />;
    case 'wheelie_king':
      return <Wheelie3DGame {...props} />;
    default:
      return <Corridor3DRacer {...props} />;
  }
}

// ============================================================================
// 1. DRAG STRIP SHIFT 3D — Wet Sunset Strip + Burnout Smoke + Space/Arrow Shift
// ============================================================================
function DragShift3DGame({
  game,
  isActive,
  isNearby = true,
  onReward,
  onNextCard,
  onGameActiveChange,
}: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [gear, setGear] = useState(1);
  const [rpm, setRpm] = useState(20);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [feedback, setFeedback] = useState('Press SHIFT or Space inside green zone (74%–90%)!');

  const mountRef = useRef<HTMLDivElement | null>(null);
  const rpmRef = useRef(20);
  const gearRef = useRef(1);
  const scoreRef = useRef(0);
  const boostFlashRef = useRef(0);
  const phaseRef = useRef<ShellPhase>('idle');

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    if (!isActive && phaseRef.current === 'playing') {
      phaseRef.current = 'paused';
      setPhase('paused');
    }
  }, [isActive]);

  const start = () => {
    setGear(1);
    gearRef.current = 1;
    setRpm(20);
    rpmRef.current = 20;
    setScore(0);
    scoreRef.current = 0;
    boostFlashRef.current = 0;
    setFeedback('Revving Gear 1 — hit Shift or Space on green!');
    phaseRef.current = 'playing';
    setPhase('playing');
    playFlipSfx('nitro');
  };

  useEffect(() => {
    if (!isNearby || !mountRef.current) return undefined;
    const stage = mountFlipThreeStage(mountRef.current, {
      fov: 54,
      bgColor: 0x16121b,
      fogColor: 0x2c1b18,
      fogDensity: 0.011,
      skyColors: {
        top: 0x0f172a,
        horizon: 0xd97706,
        bottom: 0x27120b,
        sunColor: 0xffe4b5,
        sunDir: [0.15, 0.14, -0.98],
      },
      keyColor: 0xffd8a8,
      keyIntensity: 1.45,
      keyPos: [14, 18, -16],
      rimColor: 0xfb923c,
      envIntensity: 0.34,
      enableBloom: true,
      bloomThreshold: 1.32,
    });
    const { scene, camera, maxAnisotropy } = stage;

    scene.add(createHorizonMountainsMesh(0x1f1924, 130, 14, 2.2));

    const roadPbr = makePbrAsphaltMaps(2, maxAnisotropy, 0.72);
    roadPbr.map.repeat.set(1, 20);
    roadPbr.normalMap.repeat.set(1, 20);
    roadPbr.roughnessMap.repeat.set(1, 20);
    const road = new THREE.Mesh(
      new THREE.PlaneGeometry(11.5, 210).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({
        map: roadPbr.map,
        normalMap: roadPbr.normalMap,
        roughnessMap: roadPbr.roughnessMap,
        roughness: 0.95,
        metalness: 0.1,
      }),
    );
    road.position.z = -85;
    road.receiveShadow = true;
    scene.add(road);

    // Drag strip concrete barriers + Christmas Tree starting gantry + spectator grandstands + lush turf apron
    const grassTex = makeTurfStripeTexture(maxAnisotropy);
    grassTex.repeat.set(3, 18);
    const grassMat = new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.9 });
    [-16, 16].forEach((gx) => {
      const g = new THREE.Mesh(new THREE.PlaneGeometry(20, 210).rotateX(-Math.PI / 2), grassMat);
      g.position.set(gx, -0.02, -85);
      g.receiveShadow = true;
      scene.add(g);
    });
    const barrierMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.72 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.65 });
    [-6.1, 6.1].forEach((bx) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.9, 210), barrierMat);
      b.position.set(bx, 0.45, -85);
      b.receiveShadow = true;
      const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.16, 210), stripeMat);
      topRail.position.set(bx, 0.88, -85);
      scene.add(b, topRail);
    });

    const xmasTree = createDragChristmasTreeModel();
    xmasTree.position.set(-2.6, 0, -4.5);
    scene.add(xmasTree);

    const arches: THREE.Group[] = [];
    for (let i = 0; i < 7; i++) {
      const ag = new THREE.Group();
      ag.position.z = -i * 24;
      const gantry = createGpStartGantryModel(12.6, 5.9, maxAnisotropy);
      if (i > 0) {
        // Keep overhead lamps/truss lighter on downstream gates
        const lL = createStreetLampModel(-1, 6.6, 0xfef3c7);
        const lR = createStreetLampModel(1, 6.6, 0xfef3c7);
        lL.position.set(-6.4, 0, 0);
        lR.position.set(6.4, 0, 0);
        ag.add(lL, lR);
      } else {
        ag.add(gantry);
      }
      if (i % 2 === 0) {
        const stand = createGrandstandModel(15, maxAnisotropy);
        stand.position.set(i % 4 === 0 ? -12.5 : 12.5, 0, -6);
        stand.rotation.y = i % 4 === 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
        ag.add(stand);
      } else {
        const palm = createPalmTreeModel(8.2, i % 2 === 0 ? 0.8 : -0.8);
        palm.position.set(i % 4 === 1 ? -9.5 : 9.5, 0, -4);
        ag.add(palm);
      }
      scene.add(ag);
      arches.push(ag);
    }

    const dragCar = createSportsCarModel({
      bodyColor: 0xdc2626,
      accentColor: 0xfacc15,
      withHeadlightBeams: true,
    });
    dragCar.group.position.set(0, 0, 1.5);
    scene.add(dragCar.group);
    scene.add(createContactShadowPlane(2.4, 4.6)).position.set(0, 0.03, 1.5);

    const smoke = createTrailParticleSystem(72, 0xe2e8f0, 0.72, 0.38);
    scene.add(smoke.points);

    camera.position.set(2.8, 2.1, 6.4);
    camera.lookAt(0, 0.8, -6);

    stage.startLoop((dt, elapsed) => {
      smoke.update(dt, 1.2);
      if (phaseRef.current === 'playing') {
        const curGear = gearRef.current;
        const speed = 18 + curGear * 11.5 + boostFlashRef.current * 24;
        roadPbr.map.offset.y -= speed * dt * 0.09;
        roadPbr.normalMap.offset.y = roadPbr.map.offset.y;
        roadPbr.roughnessMap.offset.y = roadPbr.map.offset.y;

        for (const ag of arches) {
          ag.position.z += speed * dt;
          if (ag.position.z > 14) ag.position.z -= 7 * 24;
        }
        for (const w of dragCar.wheels) w.rotation.x -= speed * dt * 0.45;
        if (boostFlashRef.current > 0) boostFlashRef.current = Math.max(0, boostFlashRef.current - dt * 1.4);
        for (const f of dragCar.exhaustCones) f.visible = boostFlashRef.current > 0.1;

        if (Math.random() < 0.7) {
          smoke.emit(-0.85, 0.25, 2.8, (Math.random() - 0.5) * 0.8, 0.5, 4.5, 0.42);
          smoke.emit(0.85, 0.25, 2.8, (Math.random() - 0.5) * 0.8, 0.5, 4.5, 0.42);
        }

        stage.setFovOffset(boostFlashRef.current * 12);

        rpmRef.current += dt * (42 + curGear * 15);
        if (rpmRef.current >= 100) {
          rpmRef.current = 28;
          setFeedback('Over-rev! Shift slightly earlier');
          playFlipSfx('fail');
        }
        setRpm(rpmRef.current);
      } else {
        stage.setFovOffset(0);
        camera.position.x = 2.6 + Math.sin(elapsed * 0.4) * 1.2;
        camera.lookAt(0, 0.8, 0);
      }
    });

    return () => stage.dispose();
  }, [isNearby]);

  const shift = useCallback(() => {
    if (phaseRef.current !== 'playing') return;
    const curGear = gearRef.current;
    const r = rpmRef.current;
    const pts = r >= 74 && r <= 90 ? 80 : r >= 60 && r <= 95 ? 40 : 10;
    const ns = scoreRef.current + pts;
    scoreRef.current = ns;
    setScore(ns);
    boostFlashRef.current = pts >= 40 ? 1.0 : 0.4;
    setFeedback(pts === 80 ? 'PERFECT SHIFT! +80' : pts === 40 ? 'Good shift +40' : 'Early shift +10');
    playFlipSfx(pts === 80 ? 'nitro' : 'pop');
    hapticTap(pts === 80 ? 'medium' : 'light');

    if (curGear >= 5) {
      setBest(saveFlipGameBest(game.id, ns));
      phaseRef.current = 'over';
      setPhase('over');
      onReward(`Drag Strip 3D: ${ns}`, Math.min(75, 15 + Math.floor(ns / 6)));
    } else {
      const nextG = curGear + 1;
      gearRef.current = nextG;
      setGear(nextG);
      rpmRef.current = 24;
    }
  }, [game.id, onReward]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isActive || phaseRef.current !== 'playing') return;
      if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W' || e.key === 'Enter') {
        e.preventDefault();
        shift();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isActive, shift]);

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={`Gear ${gear}/5 · ${feedback}`}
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
      <div
        className="relative flex-1 min-h-0 flex flex-col touch-none"
        onPointerDown={(e) => {
          if (phaseRef.current !== 'playing') return;
          if ((e.target as HTMLElement).closest('button')) return;
          shift();
        }}
      >
        {isNearby ? (
          <div ref={mountRef} className="absolute inset-0" />
        ) : (
          <StagePlaceholder title={game.title} accent={game.accent} />
        )}
        {phase === 'playing' && (
          <div className="relative z-10 mt-auto p-4 space-y-2.5 bg-gradient-to-t from-black/85 via-black/45 to-transparent">
            <div className="relative h-7 rounded-full bg-black/60 border border-white/25 overflow-hidden">
              <div className="absolute inset-y-0 left-[74%] w-[16%] bg-emerald-400/55 border-x border-emerald-300" />
              <div
                className="h-full bg-gradient-to-r from-sky-400 via-amber-400 to-rose-500"
                style={{ width: `${rpm}%` }}
              />
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="font-mono text-xs font-bold text-white/85 tabular-nums">
                G{gear} · {Math.round(rpm * 85)} RPM
              </span>
              <button
                type="button"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  shift();
                }}
                className="min-h-[48px] px-7 rounded-full bg-[#FF5C35] text-white text-sm font-black inline-flex items-center gap-1.5 shadow-xl cursor-pointer active:scale-90"
              >
                <Flame className="w-4 h-4" />
                SHIFT (Space)
              </button>
            </div>
          </div>
        )}
      </div>
    </FlipGameShell>
  );
}

// ============================================================================
// 2. F1 PIT CREW 3D — Realistic Pit Box Concrete Pad + Supercar
// ============================================================================
function PitStop3DGame({
  game,
  isActive,
  isNearby = true,
  onReward,
  onNextCard,
  onGameActiveChange,
}: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [wheelsDone, setWheelsDone] = useState<boolean[]>([false, false, false, false]);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));

  const mountRef = useRef<HTMLDivElement | null>(null);
  const startRef = useRef(0);
  const pausedAtRef = useRef(0);
  const wheelsDoneRef = useRef<boolean[]>([false, false, false, false]);
  const phaseRef = useRef<ShellPhase>('idle');
  const stagePickRef = useRef<((clientX: number, clientY: number) => void) | null>(null);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    if (!isActive && phaseRef.current === 'playing') {
      pausedAtRef.current = performance.now();
      phaseRef.current = 'paused';
      setPhase('paused');
    }
  }, [isActive]);

  const swapTire = useCallback((idx: number) => {
    if (phaseRef.current !== 'playing' || wheelsDoneRef.current[idx]) return;
    hapticTap('medium');
    playFlipSfx('paddle');
    const next = [...wheelsDoneRef.current];
    next[idx] = true;
    wheelsDoneRef.current = next;
    setWheelsDone(next);
  }, []);

  const start = () => {
    const fresh = [false, false, false, false];
    setWheelsDone(fresh);
    wheelsDoneRef.current = fresh;
    setElapsedMs(0);
    setScore(0);
    pausedAtRef.current = 0;
    startRef.current = performance.now();
    phaseRef.current = 'playing';
    setPhase('playing');
    playFlipSfx('pop');
  };

  useEffect(() => {
    if (phase !== 'playing' || !isActive) return undefined;
    let raf = 0;
    const tick = () => {
      setElapsedMs(performance.now() - startRef.current);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [phase, isActive]);

  useEffect(() => {
    if (!isNearby || !mountRef.current) return undefined;
    const stage = mountFlipThreeStage(mountRef.current, {
      fov: 46,
      bgColor: 0x0f141e,
      fogColor: 0x161f2e,
      fogDensity: 0.016,
      skyColors: { top: 0x0b1120, horizon: 0x334155, bottom: 0x090d16 },
      keyColor: 0xfffbeb,
      keyIntensity: 1.45,
      rimColor: 0xfacc15,
      envIntensity: 0.34,
      enableBloom: true,
      bloomThreshold: 1.32,
    });
    const { scene, camera, renderer, maxAnisotropy } = stage;

    const pbr = makePbrAsphaltMaps(2, maxAnisotropy, 0.35);
    pbr.map.repeat.set(3, 3);
    pbr.normalMap.repeat.set(3, 3);
    pbr.roughnessMap.repeat.set(3, 3);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 24).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({
        map: pbr.map,
        normalMap: pbr.normalMap,
        roughnessMap: pbr.roughnessMap,
        roughness: 0.95,
      }),
    );
    floor.receiveShadow = true;
    scene.add(floor);

    // Full F1 Pit Lane: garage bay facade, glowing canopy strip, tire stacks, pit wall, and crowd grandstand
    const garage = createCityBuildingChunk(18, 6.5, 4.6, 'concrete', maxAnisotropy);
    garage.position.set(0, 0, -9.2);
    scene.add(garage);
    const canopyLight = new THREE.Mesh(
      new THREE.BoxGeometry(15, 0.2, 0.8),
      new THREE.MeshBasicMaterial({ color: 0xfef08a }),
    );
    canopyLight.position.set(0, 4.8, -5.8);
    scene.add(canopyLight);
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.9 });
    const tireGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.28, 16);
    [-6.2, -5.1, 5.1, 6.2].forEach((tx) => {
      for (let ty = 0; ty < 4; ty++) {
        const tire = new THREE.Mesh(tireGeo, tireMat);
        tire.position.set(tx, 0.16 + ty * 0.28, -5.6);
        tire.castShadow = true;
        scene.add(tire);
      }
    });
    const farStand = createGrandstandModel(20, maxAnisotropy);
    farStand.position.set(0, 0, 12.5);
    farStand.rotation.y = Math.PI;
    scene.add(farStand);

    const overheadBeam = createVolumetricBeamMesh(0xfef08a, 1.4, 4.8, 7.5, 0.16);
    overheadBeam.position.set(0, 7.2, 0);
    scene.add(overheadBeam);

    const f1Car = createSportsCarModel({
      bodyColor: 0xeab308,
      accentColor: 0x38bdf8,
      withHeadlightBeams: false,
    });
    f1Car.group.position.y = 0.18;
    scene.add(f1Car.group);
    scene.add(createContactShadowPlane(2.4, 4.6));

    const markerGeo = new THREE.TorusGeometry(0.54, 0.08, 10, 24);
    const hitSphereGeo = new THREE.SphereGeometry(0.95, 10, 10);
    const hitMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const markerCoords: [number, number][] = [
      [-1.08, -1.2],
      [1.08, -1.2],
      [-1.08, 1.18],
      [1.08, 1.18],
    ];
    const hitTargets: THREE.Object3D[] = [];
    const markers = markerCoords.map(([mx, mz], idx) => {
      const m = new THREE.Mesh(
        markerGeo,
        new THREE.MeshStandardMaterial({
          color: 0xff5c35,
          emissive: 0xff5c35,
          emissiveIntensity: 0.72,
          roughness: 0.28,
          metalness: 0.35,
        }),
      );
      m.position.set(mx, 0.65, mz);
      m.rotation.y = Math.PI / 2;
      m.userData.wheelIdx = idx;
      scene.add(m);

      const hit = new THREE.Mesh(hitSphereGeo, hitMat);
      hit.position.set(mx, 0.65, mz);
      hit.userData.wheelIdx = idx;
      scene.add(hit);
      hitTargets.push(hit);
      return m;
    });

    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    stagePickRef.current = (clientX: number, clientY: number) => {
      if (phaseRef.current !== 'playing') return;
      const rect = renderer.domElement.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(hitTargets, false);
      if (hits.length > 0) {
        const wIdx = hits[0].object.userData.wheelIdx;
        if (typeof wIdx === 'number') {
          swapTire(wIdx);
        }
      }
    };

    camera.position.set(3.8, 3.3, 4.5);
    camera.lookAt(0, 0.45, 0);

    stage.startLoop((dt, elapsed) => {
      camera.position.x = Math.sin(elapsed * 0.45) * 4.4;
      camera.position.z = Math.cos(elapsed * 0.45) * 4.4;
      camera.lookAt(0, 0.45, 0);

      const done = wheelsDoneRef.current;
      markers.forEach((m, idx) => {
        const isDone = done[idx];
        const mat = m.material as THREE.MeshStandardMaterial;
        const hex = isDone ? 0x22c55e : 0xff5c35;
        mat.color.setHex(hex);
        mat.emissive.setHex(hex);
        mat.emissiveIntensity = isDone ? 0.5 : 0.72 + Math.sin(elapsed * 6 + idx) * 0.18;
        m.rotation.x += dt * (isDone ? 0.5 : 3.5);
        if (isDone) f1Car.wheels[idx].rotation.x += dt * 4;
      });
    });

    return () => {
      stagePickRef.current = null;
      stage.dispose();
    };
  }, [isNearby, swapTire]);

  const dropJack = useCallback(() => {
    if (phaseRef.current !== 'playing' || !wheelsDoneRef.current.every(Boolean)) return;
    const ms = performance.now() - startRef.current;
    const s = Math.max(10, Math.round((6000 / Math.max(800, ms)) * 100));
    setScore(s);
    setBest(saveFlipGameBest(game.id, s));
    phaseRef.current = 'over';
    setPhase('over');
    playFlipSfx(ms <= 2600 ? 'levelup' : 'win');
    hapticTap('success');
    onReward(`Pit Stop 3D ${(ms / 1000).toFixed(2)}s`, Math.min(80, Math.round(s * 0.14)));
  }, [game.id, onReward]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isActive || phaseRef.current !== 'playing') return;
      if (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4') {
        e.preventDefault();
        swapTire(Number(e.key) - 1);
      } else if ((e.key === ' ' || e.key === 'Enter') && wheelsDoneRef.current.every(Boolean)) {
        e.preventDefault();
        dropJack();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dropJack, isActive, swapTire]);

  const allDone = wheelsDone.every(Boolean);

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={phase === 'playing' ? `${(elapsedMs / 1000).toFixed(2)}s` : 'Swap 4 3D wheels fast!'}
      isActive={isActive}
      onStart={start}
      onPause={() => {
        pausedAtRef.current = performance.now();
        phaseRef.current = 'paused';
        setPhase('paused');
      }}
      onResume={() => {
        if (pausedAtRef.current > 0) {
          startRef.current += performance.now() - pausedAtRef.current;
          pausedAtRef.current = 0;
        }
        phaseRef.current = 'playing';
        setPhase('playing');
      }}
      onExit={() => {
        pausedAtRef.current = 0;
        phaseRef.current = 'idle';
        setPhase('idle');
      }}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div
        className="relative flex-1 min-h-0 flex flex-col touch-none"
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('button')) return;
          stagePickRef.current?.(e.clientX, e.clientY);
        }}
      >
        {isNearby ? (
          <div ref={mountRef} className="absolute inset-0" />
        ) : (
          <StagePlaceholder title={game.title} accent={game.accent} />
        )}
        {phase === 'playing' && (
          <div className="relative z-10 mt-auto p-4 space-y-2.5 bg-gradient-to-t from-black/85 via-black/45 to-transparent">
            <div className="grid grid-cols-4 gap-2">
              {['FL', 'FR', 'RL', 'RR'].map((lbl, idx) => (
                <button
                  key={lbl}
                  type="button"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    swapTire(idx);
                  }}
                  className={`min-h-[46px] rounded-xl font-black text-xs border cursor-pointer transition-all ${
                    wheelsDone[idx]
                      ? 'bg-emerald-500 border-emerald-300 text-white'
                      : 'bg-black/60 border-white/25 text-white'
                  }`}
                >
                  {wheelsDone[idx] ? '✓' : lbl}
                </button>
              ))}
            </div>
            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                dropJack();
              }}
              disabled={!allDone}
              className="w-full min-h-[48px] rounded-full bg-[#FF5C35] disabled:bg-white/20 text-white text-sm font-black cursor-pointer disabled:opacity-50"
            >
              {allDone ? 'DROP JACK NOW!' : 'Swap all 4 glowing tires'}
            </button>
          </div>
        )}
      </div>
    </FlipGameShell>
  );
}

// ============================================================================
// 3. MOTO WHEELIE 3D — Sunset Coastal Highway + Smoke + Space/ArrowUp Throttle
// ============================================================================
function Wheelie3DGame({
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
  const [statusText, setStatusText] = useState('Hold Screen, Space, or W/Up to balance wheelie!');
  const [runId, setRunId] = useState(0);

  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef<ShellPhase>('idle');
  const throttleRef = useRef(false);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    if (!isActive) {
      throttleRef.current = false;
      if (phaseRef.current === 'playing') {
        phaseRef.current = 'paused';
        setPhase('paused');
      }
    }
  }, [isActive]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (!isActive || phaseRef.current !== 'playing') return;
      if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        throttleRef.current = true;
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        throttleRef.current = false;
      }
    };
    const clearThrottle = () => {
      throttleRef.current = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', clearThrottle);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', clearThrottle);
    };
  }, [isActive]);

  const finish = useCallback(
    (dist: number, reason: string) => {
      phaseRef.current = 'over';
      setPhase('over');
      setScore(dist);
      setBest(saveFlipGameBest(game.id, dist));
      playFlipSfx(dist >= 80 ? 'win' : 'fail');
      onReward(`Moto Wheelie 3D: ${dist}m`, Math.min(80, Math.max(15, Math.round(dist * 0.45))));
      setStatusText(reason);
    },
    [game.id, onReward],
  );

  const start = () => {
    throttleRef.current = false;
    setScore(0);
    setStatusText('Hold touch, Space, or W/Up to balance!');
    phaseRef.current = 'playing';
    setPhase('playing');
    setRunId((n) => n + 1);
    playFlipSfx('nitro');
  };

  useEffect(() => {
    if (!isNearby || !mountRef.current) return undefined;
    const stage = mountFlipThreeStage(mountRef.current, {
      fov: 52,
      bgColor: 0x261420,
      fogColor: 0x6b2d26,
      fogDensity: 0.01,
      skyColors: {
        top: 0x1e293b,
        horizon: 0xf97316,
        bottom: 0x2e1215,
        sunColor: 0xfde68a,
        sunDir: [-0.28, 0.16, -0.94],
      },
      keyColor: 0xffd29d,
      keyIntensity: 1.5,
      rimColor: 0xf59e0b,
      envIntensity: 0.34,
      enableBloom: true,
      bloomThreshold: 1.32,
    });
    const { scene, camera, maxAnisotropy } = stage;

    scene.add(createHorizonMountainsMesh(0x2a1a24, 130, 14, 4.1));

    const roadPbr = makePbrAsphaltMaps(2, maxAnisotropy, 0.58);
    roadPbr.map.repeat.set(1, 18);
    roadPbr.normalMap.repeat.set(1, 18);
    roadPbr.roughnessMap.repeat.set(1, 18);
    const road = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 190).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({
        map: roadPbr.map,
        normalMap: roadPbr.normalMap,
        roughnessMap: roadPbr.roughnessMap,
        roughness: 0.95,
      }),
    );
    road.position.z = -75;
    road.receiveShadow = true;
    scene.add(road);

    // Coastal sunset ocean on left + golden sand beach shoulder + steel guardrail
    const beachPbr = makePbrSandMaps(maxAnisotropy);
    beachPbr.map.repeat.set(3, 18);
    const beach = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 190).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: beachPbr.map, roughness: 0.94 }),
    );
    beach.position.set(-15.5, -0.08, -75);
    beach.receiveShadow = true;
    scene.add(beach);

    const ocean = new THREE.Mesh(
      new THREE.PlaneGeometry(90, 190).rotateX(-Math.PI / 2),
      new THREE.MeshPhysicalMaterial({
        color: 0x0c4a6e,
        emissive: 0x7c2d12,
        emissiveIntensity: 0.22,
        roughness: 0.18,
        metalness: 0.45,
        clearcoat: 0.9,
      }),
    );
    ocean.position.set(-66, -0.25, -75);
    scene.add(ocean);

    const hillMat = new THREE.MeshStandardMaterial({ color: 0x1e3a2f, roughness: 0.92 });
    const rightHill = createDisplacedTerrainBank(1, 190, 18, hillMat, 2.8, 1.9);
    rightHill.position.set(16, -0.2, -75);
    scene.add(rightHill);

    const guardrailMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.78, roughness: 0.34 });
    [-7.1, 7.1].forEach((gx) => {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.34, 190), guardrailMat);
      beam.position.set(gx, 0.65, -75);
      scene.add(beam);
    });

    const palms: THREE.Group[] = [];
    for (let i = 0; i < 10; i++) {
      const grp = new THREE.Group();
      const p = createPalmTreeModel(7.8, i % 2 === 0 ? -0.9 : 0.9);
      p.position.set(i % 2 === 0 ? -9.2 : 9.2, 0, 0);
      grp.add(p);
      if (i % 2 === 0) {
        const lamp = createStreetLampModel(1, 6.2, 0xfde68a);
        lamp.position.set(8.0, 0, -6);
        grp.add(lamp);
      }
      grp.position.z = -i * 18;
      scene.add(grp);
      palms.push(grp);
    }

    const pivot = new THREE.Group();
    pivot.position.set(0, 0, 0.92);
    const moto = createMotoModel(0xdc2626);
    moto.group.position.set(0, 0, -0.92);
    pivot.add(moto.group);
    scene.add(pivot);
    scene.add(createContactShadowPlane(1.8, 3.2));

    const smoke = createTrailParticleSystem(64, 0xe2e8f0, 0.55, 0.35);
    scene.add(smoke.points);

    let pitch = 0.25;
    let pVel = 0;
    let dist = 0;
    let hudT = 0;

    camera.position.set(4.8, 2.0, 2.8);
    camera.lookAt(0, 1.0, 0);

    stage.startLoop((dt) => {
      smoke.update(dt, 1.0);
      if (phaseRef.current === 'playing') {
        pVel += (throttleRef.current ? 3.25 : -2.65) * dt;
        pVel *= Math.pow(0.28, dt);
        pitch += pVel * dt;
        dist += (pitch > 0.14 ? 26 : 10) * dt;
        pivot.rotation.x = pitch;
        roadPbr.map.offset.y -= dt * 2.4;
        roadPbr.normalMap.offset.y = roadPbr.map.offset.y;
        roadPbr.roughnessMap.offset.y = roadPbr.map.offset.y;
        for (const p of palms) {
          p.position.z += dt * 24;
          if (p.position.z > 12) p.position.z -= 10 * 18;
        }
        moto.fWheel.rotation.x -= dt * 16;
        moto.rWheel.rotation.x -= dt * 18;

        if (throttleRef.current && Math.random() < 0.6) {
          smoke.emit(0, 0.18, 1.15, (Math.random() - 0.5) * 0.5, 0.4, 3.5, 0.38);
        }

        if (pitch > 1.25) {
          finish(Math.round(dist), 'Looped over backwards!');
          return;
        }
        if (pitch < -0.05 && dist > 12) {
          finish(Math.round(dist), 'Front wheel dropped!');
          return;
        }

        hudT += dt;
        if (hudT > 0.08) {
          hudT = 0;
          setScore(Math.round(dist));
        }
      }
    });

    return () => stage.dispose();
  }, [finish, isNearby, runId]);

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
        throttleRef.current = false;
        phaseRef.current = 'paused';
        setPhase('paused');
      }}
      onResume={() => {
        throttleRef.current = false;
        phaseRef.current = 'playing';
        setPhase('playing');
      }}
      onExit={() => {
        throttleRef.current = false;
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
            throttleRef.current = true;
            hapticTap('light');
          }}
          onPointerUp={() => {
            throttleRef.current = false;
          }}
          onPointerCancel={() => {
            throttleRef.current = false;
          }}
          onPointerLeave={() => {
            throttleRef.current = false;
          }}
        />
      ) : (
        <StagePlaceholder title={game.title} accent={game.accent} />
      )}
    </FlipGameShell>
  );
}

// ============================================================================
// 4-10. CORRIDOR & BIOME 3D RACERS (DUNE BUGGY, RAPIDS KAYAK, SLALOM, GP, ICE, DRONE, BULLET)
// ============================================================================
function Corridor3DRacer({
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
  const [statusText, setStatusText] = useState(game.tagline);
  const [runId, setRunId] = useState(0);

  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef<ShellPhase>('idle');
  const steerRef = useRef({
    left: false,
    right: false,
    boost: false,
    ptrX: 0.5,
    ptrActive: false,
  });

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    if (!isActive) {
      steerRef.current.left = false;
      steerRef.current.right = false;
      steerRef.current.boost = false;
      if (phaseRef.current === 'playing') {
        phaseRef.current = 'paused';
        setPhase('paused');
      }
    }
  }, [isActive]);

  // Full Keyboard Support (ArrowLeft/ArrowRight/A/D + Space/W/ArrowUp jump/surge!)
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (!isActive || phaseRef.current !== 'playing') return;
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        steerRef.current.left = true;
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        steerRef.current.right = true;
      } else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W' || e.key === ' ') {
        e.preventDefault();
        steerRef.current.boost = true;
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        steerRef.current.left = false;
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        steerRef.current.right = false;
      } else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W' || e.key === ' ') {
        steerRef.current.boost = false;
      }
    };
    const clearSteer = () => {
      steerRef.current.left = false;
      steerRef.current.right = false;
      steerRef.current.boost = false;
      steerRef.current.ptrActive = false;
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

  const finish = useCallback(
    (s: number, msg: string) => {
      phaseRef.current = 'over';
      setPhase('over');
      setScore(s);
      setBest(saveFlipGameBest(game.id, s));
      playFlipSfx(s >= 80 ? 'win' : 'fail');
      onReward(`${game.title}: ${s}`, Math.min(80, Math.max(15, Math.round(s * 0.45))));
      setStatusText(msg);
    },
    [game.id, game.title, onReward],
  );

  const start = () => {
    steerRef.current.left = false;
    steerRef.current.right = false;
    steerRef.current.boost = false;
    hapticTap('medium');
    playFlipSfx('nitro');
    setScore(0);
    setStatusText(
      game.variant === 'dune_jump'
        ? 'Steer ←/→ or A/D · Space/↑ to jump dunes!'
        : game.variant === 'rapids_kayak'
          ? 'Paddle ←/→ or A/D · Space/↑ for rapids surge!'
          : 'Steer ←/→ or A/D · Drag on mobile',
    );
    phaseRef.current = 'playing';
    setPhase('playing');
    setRunId((n) => n + 1);
  };

  useEffect(() => {
    if (!isNearby || !mountRef.current) return undefined;
    const v = game.variant;
    const isDesert = v === 'dune_jump';
    const isKayak = v === 'rapids_kayak';
    const isSnow = v === 'turbo_slalom' || v === 'ice_drifter';
    const isCanyonDrone = v === 'drone_canyon';
    const isBullet = v === 'bullet_track';
    const isGrandPrix = v === 'circuit_time';

    const stageCfg = isDesert
      ? {
          bgColor: 0x331c0d,
          fogColor: 0x92400e,
          fogDensity: 0.007,
          skyColors: {
            top: 0x1e3a5f,
            horizon: 0xd97706,
            bottom: 0x78350f,
            sunColor: 0xffedd5,
            sunDir: [0.18, 0.16, -0.97] as [number, number, number],
          },
          keyColor: 0xffe4b5,
          keyIntensity: 1.45,
          rimColor: 0xfb923c,
          hemiSkyColor: 0xfde68a,
          hemiGroundColor: 0x78350f,
          hemiIntensity: 0.42,
          envIntensity: 0.28,
          exposure: 0.9,
          enableBloom: true,
          bloomThreshold: 1.35,
          bloomStrength: 0.16,
        }
      : isKayak
        ? {
            bgColor: 0x0c2432,
            fogColor: 0x3b667a,
            fogDensity: 0.0085,
            skyColors: {
              top: 0x1d4e73,
              horizon: 0x93c5db,
              bottom: 0x1b3f4d,
              sunColor: 0xfffbeb,
              sunDir: [-0.24, 0.34, -0.9] as [number, number, number],
            },
            keyColor: 0xfff7ed,
            keyIntensity: 1.45,
            rimColor: 0x38bdf8,
            hemiSkyColor: 0xbae6fd,
            hemiGroundColor: 0x1c2a24,
            hemiIntensity: 0.42,
            envIntensity: 0.32,
            exposure: 0.9,
            enableBloom: true,
            bloomThreshold: 1.35,
            bloomStrength: 0.16,
          }
        : isSnow
          ? {
              bgColor: 0x172b42,
              fogColor: 0x6485a3,
              fogDensity: 0.0085,
              skyColors: {
                top: 0x0c4a6e,
                horizon: 0x93b8d6,
                bottom: 0x475569,
                sunColor: 0xfef3c7,
                sunDir: [0.3, 0.36, -0.88] as [number, number, number],
              },
              keyColor: 0xf8fafc,
              keyIntensity: 1.25,
              rimColor: 0x60a5fa,
              hemiSkyColor: 0xbae6fd,
              hemiGroundColor: 0x334155,
              hemiIntensity: 0.34,
              envIntensity: 0.24,
              exposure: 0.86,
              enableBloom: true,
              bloomThreshold: 1.38,
              bloomStrength: 0.15,
            }
          : isCanyonDrone
            ? {
                bgColor: 0x2b1610,
                fogColor: 0x7c3d22,
                fogDensity: 0.009,
                skyColors: {
                  top: 0x172554,
                  horizon: 0xea580c,
                  bottom: 0x431407,
                  sunColor: 0xffedd5,
                  sunDir: [0.16, 0.18, -0.96] as [number, number, number],
                },
                keyColor: 0xfed7aa,
                keyIntensity: 1.45,
                rimColor: 0xf97316,
                hemiSkyColor: 0xfdba74,
                hemiGroundColor: 0x451a03,
                hemiIntensity: 0.4,
                envIntensity: 0.28,
                exposure: 0.9,
                enableBloom: true,
                bloomThreshold: 1.34,
                bloomStrength: 0.18,
              }
            : isBullet
              ? {
                  bgColor: 0x09162e,
                  fogColor: 0x162b4d,
                  fogDensity: 0.0048,
                  skyColors: {
                    top: 0x061026,
                    horizon: 0x3b82f6,
                    bottom: 0x0c1933,
                    sunColor: 0x7dd3fc,
                    sunDir: [0.26, 0.14, -0.95] as [number, number, number],
                    starAmount: 0.65,
                    auroraStrength: 0.35,
                    auroraColor: 0x22d3ee,
                  },
                  keyColor: 0xe0f2fe,
                  keyIntensity: 1.55,
                  rimColor: 0x22d3ee,
                  hemiSkyColor: 0x7dd3fc,
                  hemiGroundColor: 0x1e293b,
                  hemiIntensity: 0.52,
                  envIntensity: 0.38,
                  exposure: 0.96,
                  enableBloom: true,
                  bloomThreshold: 1.24,
                  bloomStrength: 0.24,
                }
              : {
                  bgColor: 0x102136,
                  fogColor: 0x3b6380,
                  fogDensity: 0.0062,
                  skyColors: {
                    top: 0x0c4a6e,
                    horizon: 0xd97706,
                    bottom: 0x134e4a,
                    sunColor: 0xffedd5,
                    sunDir: [0.28, 0.22, -0.93] as [number, number, number],
                  },
                  keyColor: 0xfff3d1,
                  keyIntensity: 1.55,
                  rimColor: 0xef4444,
                  hemiSkyColor: 0xbae6fd,
                  hemiGroundColor: 0x14532d,
                  hemiIntensity: 0.5,
                  envIntensity: 0.36,
                  exposure: 0.94,
                  enableBloom: true,
                  bloomThreshold: 1.32,
                };

    const stage = mountFlipThreeStage(mountRef.current, {
      fov: isBullet ? 60 : 58,
      ...stageCfg,
    });
    const { scene, camera, maxAnisotropy } = stage;

    // Distant sculpted horizon mountain silhouettes
    scene.add(
      createHorizonMountainsMesh(
        isDesert || isCanyonDrone ? 0x6c2f1a : isSnow ? 0x475569 : isKayak ? 0x263f3c : 0x1e293b,
        135,
        18,
        v.length,
      ),
    );

    // -----------------------------------------------------------------------
    // 1. REALISTIC PBR GROUND / ANIMATED WHITEWATER RIVER SURFACE
    // -----------------------------------------------------------------------
    let scrollTexA: THREE.CanvasTexture | null = null;
    let scrollTexB: THREE.CanvasTexture | null = null;
    let scrollTexC: THREE.CanvasTexture | null = null;
    let waterMat: THREE.MeshPhysicalMaterial | null = null;
    let groundGeo: THREE.PlaneGeometry | null = null;

    if (isKayak) {
      const rapids = createRapidsWaterMaterial(maxAnisotropy);
      waterMat = rapids.mat;
      scrollTexA = rapids.normalMap;
      const riverGeo = new THREE.PlaneGeometry(15.5, 200, 22, 64);
      riverGeo.rotateX(-Math.PI / 2);
      const river = new THREE.Mesh(riverGeo, waterMat);
      river.position.z = -80;
      river.receiveShadow = true;
      scene.add(river);
    } else if (isDesert) {
      const sandPbr = makePbrSandMaps(maxAnisotropy);
      sandPbr.map.repeat.set(3, 24);
      sandPbr.normalMap.repeat.set(3, 24);
      sandPbr.roughnessMap.repeat.set(3, 24);
      scrollTexA = sandPbr.map;
      scrollTexB = sandPbr.normalMap;
      scrollTexC = sandPbr.roughnessMap;

      groundGeo = new THREE.PlaneGeometry(18, 200, 18, 56);
      groundGeo.rotateX(-Math.PI / 2);
      const sandGround = new THREE.Mesh(
        groundGeo,
        new THREE.MeshStandardMaterial({
          map: sandPbr.map,
          normalMap: sandPbr.normalMap,
          roughnessMap: sandPbr.roughnessMap,
          roughness: 0.96,
          metalness: 0.02,
        }),
      );
      sandGround.position.z = -80;
      sandGround.receiveShadow = true;
      scene.add(sandGround);
    } else if (isSnow) {
      const snowPbr = makePbrSnowMaps(maxAnisotropy);
      snowPbr.map.repeat.set(3, 22);
      snowPbr.normalMap.repeat.set(3, 22);
      snowPbr.roughnessMap.repeat.set(3, 22);
      scrollTexA = snowPbr.map;
      scrollTexB = snowPbr.normalMap;
      scrollTexC = snowPbr.roughnessMap;

      const snowGround = new THREE.Mesh(
        new THREE.PlaneGeometry(17, 200).rotateX(-Math.PI / 2),
        new THREE.MeshStandardMaterial({
          map: snowPbr.map,
          normalMap: snowPbr.normalMap,
          roughnessMap: snowPbr.roughnessMap,
          roughness: v === 'ice_drifter' ? 0.25 : 0.72,
          metalness: v === 'ice_drifter' ? 0.15 : 0.04,
        }),
      );
      snowGround.position.z = -80;
      snowGround.receiveShadow = true;
      scene.add(snowGround);
    } else if (isBullet) {
      // Dedicated Elevated Shinkansen / Maglev Viaduct with concrete ballast, steel rails, and cyan induction strips
      const viaductPbr = makeBulletTrackViaductMaps(maxAnisotropy);
      viaductPbr.map.repeat.set(1, 14);
      viaductPbr.normalMap.repeat.set(1, 14);
      viaductPbr.roughnessMap.repeat.set(1, 14);
      scrollTexA = viaductPbr.map;
      scrollTexB = viaductPbr.normalMap;
      scrollTexC = viaductPbr.roughnessMap;

      const deck = new THREE.Mesh(
        new THREE.PlaneGeometry(14.6, 210).rotateX(-Math.PI / 2),
        new THREE.MeshStandardMaterial({
          map: viaductPbr.map,
          normalMap: viaductPbr.normalMap,
          normalScale: new THREE.Vector2(1.15, 1.15),
          roughnessMap: viaductPbr.roughnessMap,
          roughness: 0.78,
          metalness: 0.25,
        }),
      );
      deck.position.z = -82;
      deck.receiveShadow = true;
      scene.add(deck);

      // Thick viaduct girder soffit + elevated glowing night city street carpet far below
      const parapetMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.72, metalness: 0.22 });
      const ledStripMat = new THREE.MeshStandardMaterial({
        color: 0x22d3ee,
        emissive: 0x06b6d4,
        emissiveIntensity: 1.25,
        roughness: 0.2,
      });
      [-7.45, 7.45].forEach((px) => {
        const wall = new THREE.Mesh(new THREE.BoxGeometry(0.58, 1.05, 210), parapetMat);
        wall.position.set(px, 0.45, -82);
        const railGlow = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 210), ledStripMat);
        railGlow.position.set(px - Math.sign(px) * 0.28, 0.92, -82);
        scene.add(wall, railGlow);
      });

      const cityGridTex = makeCityNightGridTexture(maxAnisotropy);
      cityGridTex.repeat.set(8, 12);
      const cityFloor = new THREE.Mesh(
        new THREE.PlaneGeometry(220, 260).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ map: cityGridTex }),
      );
      cityFloor.position.set(0, -18, -90);
      scene.add(cityFloor);

      // Overhead catenary steel power wires spanning length of viaduct
      const wireMat = new THREE.MeshBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0.45 });
      [-4.2, 0, 4.2].forEach((wx) => {
        const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 210, 6).rotateX(Math.PI / 2), wireMat);
        wire.position.set(wx, 5.75, -82);
        scene.add(wire);
      });
    } else if (isGrandPrix) {
      // Dedicated FIA Formula 1 Circuit with red/white apex curbs & green infield turf
      const gpPbr = makeGrandPrixTrackMaps(maxAnisotropy);
      gpPbr.map.repeat.set(1, 14);
      gpPbr.normalMap.repeat.set(1, 14);
      gpPbr.roughnessMap.repeat.set(1, 14);
      scrollTexA = gpPbr.map;
      scrollTexB = gpPbr.normalMap;
      scrollTexC = gpPbr.roughnessMap;

      const road = new THREE.Mesh(
        new THREE.PlaneGeometry(15.6, 210).rotateX(-Math.PI / 2),
        new THREE.MeshStandardMaterial({
          map: gpPbr.map,
          normalMap: gpPbr.normalMap,
          roughnessMap: gpPbr.roughnessMap,
          roughness: 0.9,
          metalness: 0.06,
        }),
      );
      road.position.z = -82;
      road.receiveShadow = true;
      scene.add(road);

      const turfTex = makeTurfStripeTexture(maxAnisotropy);
      turfTex.repeat.set(5, 18);
      const turfMat = new THREE.MeshStandardMaterial({ map: turfTex, roughness: 0.92 });
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(180, 240).rotateX(-Math.PI / 2), turfMat);
      ground.position.set(0, -0.05, -85);
      ground.receiveShadow = true;
      scene.add(ground);

      // FIA steel safety barrier walls along runoff edge
      const fenceMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.6, roughness: 0.45 });
      [-8.6, 8.6].forEach((fx) => {
        const barrier = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.85, 210), fenceMat);
        barrier.position.set(fx, 0.42, -82);
        scene.add(barrier);
      });
    } else {
      const roadPbr = makePbrAsphaltMaps(3, maxAnisotropy, 0.7);
      roadPbr.map.repeat.set(1, 18);
      roadPbr.normalMap.repeat.set(1, 18);
      roadPbr.roughnessMap.repeat.set(1, 18);
      scrollTexA = roadPbr.map;
      scrollTexB = roadPbr.normalMap;
      scrollTexC = roadPbr.roughnessMap;

      const road = new THREE.Mesh(
        new THREE.PlaneGeometry(15.5, 200).rotateX(-Math.PI / 2),
        new THREE.MeshStandardMaterial({
          map: roadPbr.map,
          normalMap: roadPbr.normalMap,
          roughnessMap: roadPbr.roughnessMap,
          roughness: 0.95,
          metalness: 0.08,
        }),
      );
      road.position.z = -80;
      road.receiveShadow = true;
      scene.add(road);
    }

    // -----------------------------------------------------------------------
    // 2. ORGANIC SCULPTED TERRAIN BANKS & BIOME SCENERY (NO GRAY CUBES!)
    // -----------------------------------------------------------------------
    const bankPbr =
      isDesert || isCanyonDrone
        ? makePbrRockMaps('sandstone', maxAnisotropy)
        : isSnow
          ? makePbrSnowMaps(maxAnisotropy)
          : makePbrRockMaps('granite', maxAnisotropy);
    bankPbr.map.repeat.set(2, 16);
    bankPbr.normalMap.repeat.set(2, 16);
    const bankMat = new THREE.MeshStandardMaterial({
      map: bankPbr.map,
      normalMap: bankPbr.normalMap,
      roughnessMap: bankPbr.roughnessMap,
      roughness: 0.9,
      metalness: 0.04,
      flatShading: isKayak || isCanyonDrone,
    });

    // Only add rugged terrain banks on natural wilderness biomes — never sink city skyscrapers in rock!
    if (!isBullet && !isGrandPrix) {
      const leftBank = createDisplacedTerrainBank(-1, 210, 14, bankMat, isKayak || isCanyonDrone ? 3.8 : 2.6, 1.3);
      leftBank.position.set(-14.2, -0.3, -80);
      const rightBank = createDisplacedTerrainBank(1, 210, 14, bankMat, isKayak || isCanyonDrone ? 3.8 : 2.6, 3.7);
      rightBank.position.set(14.2, -0.3, -80);
      scene.add(leftBank, rightBank);
    }

    // Scrolling high-detail biome props & landmark arches
    const sideProps: THREE.Object3D[] = [];
    for (let i = 0; i < 16; i++) {
      const z = -i * 12;
      if (isBullet && i % 2 === 0) {
        const gantry = createCatenaryGantryModel(15.2, 6.2);
        gantry.position.set(0, 0, z);
        scene.add(gantry);
        sideProps.push(gantry);
      } else if (isGrandPrix && i % 4 === 0) {
        const gpGantry = createGpStartGantryModel(16.8, 6.8, maxAnisotropy);
        gpGantry.position.set(0, 0, z);
        scene.add(gpGantry);
        sideProps.push(gpGantry);
      } else if (isCanyonDrone && i % 4 === 0) {
        const arch = createCanyonArchModel(18, 9.2, maxAnisotropy);
        arch.position.set(0, -0.2, z);
        scene.add(arch);
        sideProps.push(arch);
      } else if (isKayak && i % 5 === 0) {
        const bridge = createWoodBridgeArchModel(19, 5.4);
        bridge.position.set(0, 0, z);
        scene.add(bridge);
        sideProps.push(bridge);
      }

      [-1, 1].forEach((side) => {
        let prop: THREE.Object3D;
        if (isDesert) {
          if (i % 3 === 0) {
            prop = createSculptedRockMesh(2.2 + (i % 3) * 0.6, 'sandstone', i + side, maxAnisotropy);
            prop.position.set(side * 10.6, 0.9, z);
          } else {
            prop = createSaguaroCactusModel(1.1 + (i % 2) * 0.35);
            prop.position.set(side * (9.2 + (i % 3)), 0.1, z);
          }
        } else if (isKayak || isSnow) {
          if (i % 4 === 0) {
            prop = createSculptedRockMesh(2.0, 'granite', i + side * 2, maxAnisotropy);
            prop.position.set(side * 9.5, 0.7, z);
          } else {
            prop = createPineTreeModel(6.2 + (i % 3) * 1.1, isSnow);
            prop.position.set(side * (9.8 + (i % 3) * 0.8), 0.1, z);
          }
        } else if (isCanyonDrone) {
          prop = createSculptedRockMesh(2.8, 'sandstone', i * 2 + side, maxAnisotropy);
          prop.position.set(side * 10.2, 1.5, z);
        } else if (isBullet) {
          // Tokyo twilight skyline skyscrapers rising from the glowing city floor below (y = -18)
          const grp = new THREE.Group();
          const h = 28 + ((i * 7 + (side > 0 ? 5 : 2)) % 6) * 8;
          const b = createCityBuildingChunk(
            8.5 + (i % 3) * 2.4,
            h,
            8.5,
            i % 3 === 0 ? 'glass' : i % 3 === 1 ? 'concrete' : 'brick',
            maxAnisotropy,
          );
          b.position.set(side * (16 + (i % 2) * 8), -18, 0);
          const lamp = createStreetLampModel(side as -1 | 1, 5.2, 0x38bdf8);
          lamp.position.set(side * 7.8, 0, 0);
          grp.add(b, lamp);
          grp.position.set(0, 0, z);
          prop = grp;
        } else {
          // Grand Prix circuit: covered spectator grandstands, palms, and track floodlight masts
          if (i % 3 === 0) {
            const stand = createGrandstandModel(11.5, maxAnisotropy);
            stand.position.set(side * 14.5, 0, z);
            stand.rotation.y = side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
            prop = stand;
          } else if (i % 2 === 0) {
            prop = createStreetLampModel(side as -1 | 1, 7.2, 0xfff3d1);
            prop.position.set(side * 9.6, 0, z);
          } else {
            prop = createPineTreeModel(6.4 + (i % 2) * 1.4, false);
            prop.position.set(side * 11.8, 0, z);
          }
        }
        scene.add(prop);
        sideProps.push(prop);
      });
    }

    const dust = createVolumetricDustSystem(
      90,
      14,
      6,
      70,
      isDesert ? 0xfed7aa : isKayak ? 0xe0f2fe : 0xcbd5e1,
    );
    dust.position.z = -30;
    scene.add(dust);

    // Real-time wake spray / sand dust / snow roost particle emitter
    const trail = createTrailParticleSystem(
      96,
      isDesert ? 0xd99b52 : isKayak ? 0xf0f9ff : isSnow ? 0xe2e8f0 : 0x94a3b8,
      isKayak ? 0.55 : 0.75,
      isDesert ? 0.55 : 0.45,
    );
    scene.add(trail.points);

    // -----------------------------------------------------------------------
    // 3. PLAYER HERO VEHICLE (Baja Buggy for dune_jump, Athlete Kayak, etc.)
    // -----------------------------------------------------------------------
    let droneObj: ReturnType<typeof createDroneModel> | null = null;
    let kayakObj: ReturnType<typeof createKayakModel> | null = null;
    let buggyObj: ReturnType<typeof createDuneBuggyModel> | null = null;
    let carObj: ReturnType<typeof createSportsCarModel> | null = null;
    let bulletObj: ReturnType<typeof createShinkansenBulletModel> | null = null;
    let playerGroup: THREE.Group;

    if (isBullet) {
      bulletObj = createShinkansenBulletModel(0x22d3ee);
      playerGroup = bulletObj.group;
      playerGroup.position.set(0, 0, 2);
    } else if (isCanyonDrone) {
      droneObj = createDroneModel(0xf59e0b);
      playerGroup = droneObj.group;
      playerGroup.position.set(0, 2.2, 2);
    } else if (isKayak) {
      kayakObj = createKayakModel(0xea580c);
      playerGroup = kayakObj.group;
      playerGroup.position.set(0, 0.05, 2);
    } else if (isDesert) {
      buggyObj = createDuneBuggyModel({ panelColor: 0xea580c, cageColor: 0x1e293b });
      playerGroup = buggyObj.group;
      playerGroup.position.set(0, 0, 2);
    } else {
      const col = v === 'ice_drifter' ? 0x0284c7 : 0xdc2626;
      carObj = createSportsCarModel({ bodyColor: col, accentColor: 0xfacc15, withHeadlightBeams: true });
      playerGroup = carObj.group;
      playerGroup.position.set(0, 0, 2);
    }
    scene.add(playerGroup);
    const shadow = createContactShadowPlane(2.3, isBullet ? 5.2 : 3.8);
    shadow.position.set(0, 0.03, 2);
    scene.add(shadow);

    // -----------------------------------------------------------------------
    // 4. REALISTIC HAZARDS / SLALOM POLES / DESERT SAND RAMPS
    // -----------------------------------------------------------------------
    interface GateObs {
      x: number;
      y: number;
      z: number;
      kind: 'gate' | 'hazard' | 'ramp';
      scored: boolean;
      mesh: THREE.Object3D;
    }
    const items: GateObs[] = [];
    const ringGeo = new THREE.TorusGeometry(1.55, 0.13, 10, 24);
    const ringMat = new THREE.MeshStandardMaterial({
      color: isSnow ? 0xef4444 : 0xf59e0b,
      emissive: isSnow ? 0x991b1b : 0x78350f,
      emissiveIntensity: 0.35,
      metalness: 0.45,
      roughness: 0.25,
    });
    const isGateMode = v === 'turbo_slalom' || v === 'drone_canyon';
    const isRoadBarrierMode = !isGateMode && !isDesert && !isKayak && !isSnow;
    const rampChevronMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.45,
      roughness: 0.35,
    });
    const foamGeo = new THREE.RingGeometry(0.95, 1.48, 22);
    foamGeo.rotateX(-Math.PI / 2);
    const foamMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    });
    const wedgeShape = new THREE.Shape();
    wedgeShape.moveTo(-1.8, 0);
    wedgeShape.lineTo(1.8, 0);
    wedgeShape.lineTo(1.8, 1.05);
    wedgeShape.closePath();
    const wedgeGeo = new THREE.ExtrudeGeometry(wedgeShape, {
      depth: 3.1,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.06,
      bevelSegments: 2,
    });
    wedgeGeo.translate(0, -0.35, -1.55);
    wedgeGeo.rotateY(Math.PI / 2);

    let prevGateX = 0;
    for (let i = 0; i < 8; i++) {
      let mesh: THREE.Object3D;
      let kind: 'gate' | 'hazard' | 'ramp' = isGateMode ? 'gate' : 'hazard';
      if (isGateMode) {
        mesh = new THREE.Mesh(ringGeo, ringMat);
      } else if (isDesert && i % 3 === 1) {
        kind = 'ramp';
        const rampGroup = new THREE.Group();
        const wedge = new THREE.Mesh(wedgeGeo, bankMat);
        wedge.castShadow = true;
        wedge.receiveShadow = true;
        const slopeAngle = Math.atan2(1.05, 3.6);
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.05, 0.32), rampChevronMat);
        stripe.position.set(0, 0.07, 0.7);
        stripe.rotation.x = -slopeAngle;
        const stripe2 = stripe.clone();
        stripe2.position.set(0, 0.42, -0.5);
        rampGroup.add(wedge, stripe, stripe2);
        mesh = rampGroup;
      } else if (isDesert) {
        mesh = createSculptedRockMesh(1.05, 'sandstone', i * 3, maxAnisotropy);
      } else if (isKayak) {
        const rockGroup = new THREE.Group();
        const rock = createSculptedRockMesh(1.1, 'granite', i * 5, maxAnisotropy);
        const foam = new THREE.Mesh(foamGeo, foamMat);
        foam.position.y = -0.62;
        rockGroup.add(rock, foam);
        mesh = rockGroup;
      } else if (isSnow) {
        mesh = createSculptedRockMesh(1.0, 'granite', i * 7, maxAnisotropy);
      } else {
        // Real chevron A-frame steel rail barricade & poured-concrete Jersey divider (bottom pivot y = 0)
        mesh =
          i % 2 === 0
            ? createRailBarricadeModel(2.2, '#dc2626', '#f8fafc', maxAnisotropy)
            : createConcreteRoadBarrierModel(2.25, maxAnisotropy);
      }

      const x = isGateMode
        ? THREE.MathUtils.clamp(prevGateX + (Math.random() - 0.5) * 6.0, -4.0, 4.0)
        : (Math.random() - 0.5) * 8.4;
      if (isGateMode) prevGateX = x;
      const y = isGateMode
        ? v === 'drone_canyon'
          ? 2.2
          : 1.45
        : kind === 'ramp'
          ? 0.2
          : isRoadBarrierMode
            ? 0
            : 0.72;
      const z = -24 - i * 16;
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      scene.add(mesh);
      items.push({ x, y, z, kind, scored: false, mesh });
    }

    let px = 0;
    let pvx = 0;
    let py = v === 'drone_canyon' ? 2.2 : 0;
    let pvy = 0;
    let distTravel = 0;
    let localScore = 0;
    let speed = 24;
    let surgeTimer = 0;
    let hudT = 0;

    camera.position.set(0, v === 'drone_canyon' ? 4.0 : 3.1, 8.2);
    camera.lookAt(0, 1.1, -12);

    const terrainYAt = (x: number, zDist: number) =>
      isDesert ? Math.sin(zDist * 0.08) * 0.48 + Math.cos(x * 0.45 + zDist * 0.03) * 0.22 : 0;

    stage.startLoop((dt, elapsed) => {
      trail.update(dt, isKayak ? -4.8 : -2.6);
      if (waterMat?.userData.shader) {
        waterMat.userData.shader.uniforms.uTime.value = elapsed;
      }

      if (droneObj) {
        for (const r of droneObj.rotors) r.rotation.z += dt * 18;
      }
      if (kayakObj) {
        const strokeSpd = steerRef.current.boost ? 12 : 7;
        kayakObj.paddle.rotation.z = Math.sin(elapsed * strokeSpd) * 0.28;
        kayakObj.paddle.rotation.x = Math.cos(elapsed * strokeSpd) * 0.16;
      }

      if (phaseRef.current === 'playing') {
        if (steerRef.current.boost && surgeTimer <= 0) {
          if (isDesert && py <= terrainYAt(px, distTravel) + 0.18) {
            pvy = 11.2;
            surgeTimer = 0.6;
            playFlipSfx('jump');
            hapticTap('light');
          } else if (isKayak) {
            surgeTimer = 0.9;
            playFlipSfx('paddle');
            hapticTap('light');
          }
        }
        if (surgeTimer > 0) surgeTimer -= dt;

        const surgeBonus = isKayak && surgeTimer > 0 ? 11 : 0;
        speed = Math.min(50, 24 + localScore * 0.04) + surgeBonus;
        distTravel += speed * dt;
        localScore += speed * dt * 0.55;

        const dir = (steerRef.current.right ? 1 : 0) - (steerRef.current.left ? 1 : 0);
        if (steerRef.current.ptrActive) {
          const targetX = (steerRef.current.ptrX - 0.5) * 10.6;
          pvx = (targetX - px) * 8.0;
        } else {
          pvx += dir * 34 * dt;
          pvx *= Math.pow(v === 'ice_drifter' ? 0.34 : 0.08, dt);
        }
        px = THREE.MathUtils.clamp(px + pvx * dt, -5.2, 5.2);

        // Rolling sand terrain displacement + dune airtime physics
        if (isDesert && groundGeo) {
          const gPos = groundGeo.attributes.position as THREE.BufferAttribute;
          for (let i = 0; i < gPos.count; i++) {
            const gx = gPos.getX(i);
            const gz = gPos.getZ(i);
            gPos.setY(i, terrainYAt(gx, distTravel - gz));
          }
          gPos.needsUpdate = true;
          groundGeo.computeVertexNormals();

          const floorY = terrainYAt(px, distTravel);
          pvy -= 24 * dt;
          py += pvy * dt;
          if (py <= floorY) {
            py = floorY;
            if (pvy < -4) {
              for (let k = 0; k < 5; k++) {
                trail.emit(px + (Math.random() - 0.5) * 1.4, floorY + 0.15, 2.3, (Math.random() - 0.5) * 3, 1.8, 4, 0.45);
              }
            }
            pvy = 0;
          }
        } else if (isKayak) {
          py = Math.sin(elapsed * 5.2 + px * 0.6) * 0.1 + 0.05;
        }

        playerGroup.position.set(
          px,
          py + (v === 'drone_canyon' ? Math.sin(elapsed * 4) * 0.14 : 0),
          2,
        );
        playerGroup.rotation.z = THREE.MathUtils.clamp(-pvx * 0.045, -0.36, 0.36);
        playerGroup.rotation.y = THREE.MathUtils.clamp(-pvx * 0.025, -0.25, 0.25);
        if (isDesert) {
          playerGroup.rotation.x = THREE.MathUtils.clamp(pvy * 0.035, -0.28, 0.34);
        } else if (isKayak) {
          playerGroup.rotation.x = Math.cos(elapsed * 4.5) * 0.06;
        }
        shadow.position.set(px, terrainYAt(px, distTravel) + 0.03, 2);

        const activeWheels = buggyObj?.wheels ?? carObj?.wheels;
        if (activeWheels) {
          for (const w of activeWheels) w.rotation.x -= speed * dt * 0.42;
        }
        if (bulletObj) {
          for (const t of bulletObj.thrusters) {
            t.scale.setScalar(0.88 + Math.sin(elapsed * 28) * 0.14);
          }
          if (Math.random() < 0.75) {
            trail.emit(px + (Math.random() - 0.5) * 0.8, 0.35, 4.4, (Math.random() - 0.5) * 0.8, 0.35, 8.0, 0.32);
          }
        }

        // Emit tire dust / kayak river spray / snow roost
        if (isDesert && py <= terrainYAt(px, distTravel) + 0.15) {
          trail.emit(px - 0.95, py + 0.2, 3.1, -0.7 + (Math.random() - 0.5), 0.8 + Math.random(), 5.5, 0.48);
          trail.emit(px + 0.95, py + 0.2, 3.1, 0.7 + (Math.random() - 0.5), 0.8 + Math.random(), 5.5, 0.48);
        } else if (isKayak && Math.random() < 0.85) {
          trail.emit(px + (Math.random() > 0.5 ? -0.45 : 0.45), 0.18, 2.8, (Math.random() - 0.5) * 2.2, 1.4 + Math.random(), 5.2, 0.38);
        } else if (isSnow && Math.random() < 0.7) {
          trail.emit(px + (Math.random() - 0.5) * 1.3, 0.18, 3.1, (Math.random() - 0.5) * 1.8, 0.9, 5.2, 0.42);
        }

        // Scroll ground/river textures cleanly
        const uvShift = speed * dt * 0.095;
        if (scrollTexA) scrollTexA.offset.y -= uvShift;
        if (scrollTexB) scrollTexB.offset.y -= uvShift;
        if (scrollTexC) scrollTexC.offset.y -= uvShift;

        for (const sp of sideProps) {
          sp.position.z += speed * dt;
          if (sp.position.z > 14) sp.position.z -= 16 * 12;
        }

        for (const it of items) {
          it.z += speed * dt;
          const groundBase =
            it.kind === 'ramp'
              ? terrainYAt(it.x, distTravel - it.z) + 0.2
              : it.kind === 'hazard' && isRoadBarrierMode
                ? 0
                : it.kind === 'hazard' && !isGateMode
                  ? terrainYAt(it.x, distTravel - it.z) + 0.7
                  : it.y;
          it.mesh.position.set(it.x, groundBase, it.z);

          const hitHalf = Math.max(1.55, speed * dt * 0.65);
          if (!it.scored && Math.abs(it.z - 2) < hitHalf) {
            if (it.kind === 'gate') {
              it.scored = true;
              if (Math.abs(px - it.x) < 1.9) {
                localScore += 20;
                playFlipSfx('coin');
                hapticTap('light');
                setStatusText('Clean Gate +20!');
              } else {
                finish(Math.round(localScore), 'Missed canyon checkpoint!');
                return;
              }
            } else if (it.kind === 'ramp') {
              if (Math.abs(px - it.x) < 1.95) {
                it.scored = true;
                pvy = 13.5;
                localScore += 25;
                playFlipSfx('jump');
                hapticTap('medium');
                setStatusText('BIG AIR DUNE JUMP +25!');
              }
            } else {
              if (Math.abs(px - it.x) < 1.55 && py < terrainYAt(px, distTravel) + 1.05) {
                finish(Math.round(localScore), 'Collision on track!');
                return;
              }
            }
          }
          if (it.z > 12) {
            it.z -= 8 * 16;
            it.x = isGateMode
              ? THREE.MathUtils.clamp(prevGateX + (Math.random() - 0.5) * 6.5, -4.0, 4.0)
              : (Math.random() - 0.5) * 8.4;
            if (isGateMode) prevGateX = it.x;
            it.scored = false;
          }
        }

        camera.position.x = THREE.MathUtils.damp(camera.position.x, px * 0.55, 7, dt);
        camera.position.y = THREE.MathUtils.damp(
          camera.position.y,
          (v === 'drone_canyon' ? 4.0 : 3.1) + py * 0.45,
          6,
          dt,
        );
        _v1.set(px * 0.4, 1.05 + py * 0.25, -12);
        camera.lookAt(_v1);

        hudT += dt;
        if (hudT > 0.08) {
          hudT = 0;
          setScore(Math.round(localScore));
        }
      } else if (phaseRef.current === 'idle') {
        playerGroup.rotation.y = Math.sin(elapsed * 0.6) * 0.22;
        camera.position.set(Math.sin(elapsed * 0.4) * 1.8, 3.0, 7.8);
        camera.lookAt(0, 1.0, 0);
      }
    });

    return () => stage.dispose();
  }, [finish, game.variant, isNearby, runId]);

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
        steerRef.current.left = false;
        steerRef.current.right = false;
        steerRef.current.boost = false;
        steerRef.current.ptrActive = false;
        phaseRef.current = 'paused';
        setPhase('paused');
      }}
      onResume={() => {
        phaseRef.current = 'playing';
        setPhase('playing');
      }}
      onExit={() => {
        steerRef.current.left = false;
        steerRef.current.right = false;
        steerRef.current.boost = false;
        steerRef.current.ptrActive = false;
        phaseRef.current = 'idle';
        setPhase('idle');
      }}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      {isNearby ? (
        <div
          className="relative flex-1 min-h-0 touch-none flex flex-col"
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest('button')) return;
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // ignore
            }
            const r = e.currentTarget.getBoundingClientRect();
            steerRef.current.ptrActive = true;
            steerRef.current.ptrX = (e.clientX - r.left) / Math.max(1, r.width);
          }}
          onPointerMove={(e) => {
            if (steerRef.current.ptrActive || e.buttons > 0 || e.pointerType === 'touch') {
              const r = e.currentTarget.getBoundingClientRect();
              steerRef.current.ptrX = (e.clientX - r.left) / Math.max(1, r.width);
            }
          }}
          onPointerUp={() => {
            steerRef.current.ptrActive = false;
          }}
          onPointerCancel={() => {
            steerRef.current.ptrActive = false;
          }}
        >
          <div ref={mountRef} className="absolute inset-0 pointer-events-none" />
          {phase === 'playing' && (
            <div className="absolute inset-x-3 bottom-3 z-10 flex items-center justify-between gap-2 pointer-events-none">
              <div className="flex gap-2 pointer-events-auto">
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    steerRef.current.left = true;
                  }}
                  onPointerUp={() => {
                    steerRef.current.left = false;
                  }}
                  onPointerCancel={() => {
                    steerRef.current.left = false;
                  }}
                  onPointerLeave={() => {
                    steerRef.current.left = false;
                  }}
                  className="min-h-[44px] min-w-[54px] rounded-xl bg-black/55 border border-white/25 text-white font-black text-sm active:bg-white/25"
                >
                  ◀
                </button>
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    steerRef.current.right = true;
                  }}
                  onPointerUp={() => {
                    steerRef.current.right = false;
                  }}
                  onPointerCancel={() => {
                    steerRef.current.right = false;
                  }}
                  onPointerLeave={() => {
                    steerRef.current.right = false;
                  }}
                  className="min-h-[44px] min-w-[54px] rounded-xl bg-black/55 border border-white/25 text-white font-black text-sm active:bg-white/25"
                >
                  ▶
                </button>
              </div>
              {(game.variant === 'dune_jump' || game.variant === 'rapids_kayak') && (
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    steerRef.current.boost = true;
                  }}
                  onPointerUp={() => {
                    steerRef.current.boost = false;
                  }}
                  onPointerCancel={() => {
                    steerRef.current.boost = false;
                  }}
                  onPointerLeave={() => {
                    steerRef.current.boost = false;
                  }}
                  className="pointer-events-auto min-h-[44px] px-4 rounded-xl bg-[#FF5C35] border border-white/25 text-white font-black text-xs active:scale-95"
                >
                  {game.variant === 'dune_jump' ? '▲ JUMP' : '⚡ SURGE'}
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        <StagePlaceholder title={game.title} accent={game.accent} />
      )}
    </FlipGameShell>
  );
}
