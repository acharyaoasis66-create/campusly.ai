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
  createTrailParticleSystem,
  createVolumetricDustSystem,
  makeCricketLeatherBallMaps,
  mountFlipThreeStage,
} from '../three/flipThreeCore';
import {
  createCricketPlayerModel,
  createCricketStadiumModel,
} from '../three/flipThreeModels';

interface SuperOverProps extends ChaosCardCommonProps {
  game: FlipGameDef;
  isNearby?: boolean;
}

type ShotDir = -1 | 0 | 1;
type DeliveryKind = 'yorker' | 'good' | 'bouncer' | 'cutter';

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

export function SuperOverStadiumGame({
  game,
  isActive,
  isNearby = true,
  onReward,
  onNextCard,
  onGameActiveChange,
}: SuperOverProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const [statusText, setStatusText] = useState('Tap Left / Center / Right to time your shot');
  const [ballsLeft, setBallsLeft] = useState(6);
  const [wicketsLeft, setWicketsLeft] = useState(3);
  const [runId, setRunId] = useState(0);

  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef<ShellPhase>('idle');
  const shotInputRef = useRef<{ queued: boolean; dir: ShotDir }>({ queued: false, dir: 0 });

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
    (finalRuns: number, reason: string) => {
      phaseRef.current = 'over';
      setPhase('over');
      setScore(finalRuns);
      setBest(saveFlipGameBest(game.id, finalRuns));
      playFlipSfx(finalRuns >= 18 ? 'win' : 'fail');
      hapticTap(finalRuns >= 18 ? 'success' : 'medium');
      onReward(`Super Over: ${finalRuns} runs`, Math.min(95, Math.max(20, finalRuns * 3)));
      setStatusText(reason);
    },
    [game.id, onReward],
  );

  const queueShot = useCallback((dir: ShotDir) => {
    if (phaseRef.current !== 'playing') return;
    shotInputRef.current.queued = true;
    shotInputRef.current.dir = dir;
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isActive || phaseRef.current !== 'playing') return;
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        queueShot(-1);
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        queueShot(1);
      } else if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        queueShot(0);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isActive, queueShot]);

  const start = () => {
    shotInputRef.current = { queued: false, dir: 0 };
    hapticTap('medium');
    playFlipSfx('pop');
    setScore(0);
    setBallsLeft(6);
    setWicketsLeft(3);
    setStatusText('Watch the bowler run up — time the pitch marker!');
    phaseRef.current = 'playing';
    setPhase('playing');
    setRunId((n) => n + 1);
  };

  useEffect(() => {
    if (!isNearby || !mountRef.current) return undefined;

    const stage = mountFlipThreeStage(mountRef.current, {
      fov: 50,
      near: 0.25,
      far: 240,
      bgColor: 0x0d1a33,
      fogColor: 0x1b2d4d,
      fogDensity: 0.0052,
      skyColors: {
        top: 0x091636,
        horizon: 0xd97745,
        bottom: 0x0d211b,
        sunColor: 0xffe2a8,
        sunDir: [-0.45, 0.14, -0.88],
        cloudSpeed: 0.03,
        starAmount: 0.35,
      },
      keyColor: 0xfff3d1,
      keyIntensity: 1.55,
      keyPos: [-18, 28, 12],
      rimColor: 0x7dd3fc,
      rimIntensity: 0.72,
      hemiSkyColor: 0x93c5fd,
      hemiGroundColor: 0x14532d,
      hemiIntensity: 0.48,
      envIntensity: 0.35,
      shadowExtent: 26,
      exposure: 0.96,
      enableBloom: true,
      bloomThreshold: 1.25,
      bloomStrength: 0.22,
    });

    const { scene, camera, maxAnisotropy } = stage;

    // 1. Full 360° Floodlit Cricket Stadium + 9 Fielders + Umpire + Live Jumbotron
    const stadium = createCricketStadiumModel(maxAnisotropy);
    scene.add(stadium.group);

    // Atmospheric floodlight dust / night stadium haze motes
    const stadiumHaze = createVolumetricDustSystem(110, 46, 16, 46, 0xfff7d6);
    stadiumHaze.position.set(0, 7, -6);
    scene.add(stadiumHaze);

    // Comet trail for blazing sixes & fireworks particle burst
    const ballTrail = createTrailParticleSystem(72, 0xfbbf24, 0.42, 0.45);
    scene.add(ballTrail.points);
    const fireworkBurst = createTrailParticleSystem(90, 0x38bdf8, 0.65, 0.7);
    scene.add(fireworkBurst.points);

    // 2. Lifelike Cricketers: Batter (with helmet+grille+pads+willow bat), Bowler, Wicketkeeper
    const batter = createCricketPlayerModel({
      role: 'batter',
      jerseyColor: 0x1d4ed8,
      accentColor: 0xf97316,
      trouserColor: 0x1e3a8a,
      squadNumber: '18',
      skinTone: '#c68a5c',
      maxAnisotropy,
    });
    batter.group.position.set(-0.62, 0, 6.7);
    batter.group.rotation.y = Math.PI * 0.44; // authentic side-on batting guard looking down pitch (-Z)
    scene.add(batter.group);
    const batterShadow = createContactShadowPlane(1.4, 1.4);
    batterShadow.position.set(-0.62, 0.03, 6.7);
    scene.add(batterShadow);

    const bowler = createCricketPlayerModel({
      role: 'bowler',
      jerseyColor: 0xeab308,
      accentColor: 0x0f172a,
      trouserColor: 0x111827,
      squadNumber: '99',
      skinTone: '#8d5524',
      maxAnisotropy,
    });
    bowler.group.position.set(0.45, 0, -16.5);
    bowler.group.rotation.y = Math.PI; // facing batter (+Z)
    scene.add(bowler.group);

    const keeper = createCricketPlayerModel({
      role: 'wicketkeeper',
      jerseyColor: 0xeab308,
      accentColor: 0x0f172a,
      trouserColor: 0x111827,
      squadNumber: '07',
      skinTone: '#d49a6a',
      maxAnisotropy,
    });
    keeper.group.position.set(0.05, 0, 10.6);
    keeper.group.rotation.y = 0; // face batter down the pitch (-Z)
    keeper.torso.position.y = 0.72; // authentic crouching keeper stance
    scene.add(keeper.group);

    // 3. Stitched Crimson Leather Cricket Ball
    const ballMaps = makeCricketLeatherBallMaps(maxAnisotropy);
    const ballMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.115, 22, 18),
      new THREE.MeshPhysicalMaterial({
        map: ballMaps.map,
        normalMap: ballMaps.normalMap,
        normalScale: new THREE.Vector2(1.2, 1.2),
        roughnessMap: ballMaps.roughnessMap,
        roughness: 0.42,
        metalness: 0.06,
        clearcoat: 0.65,
      }),
    );
    ballMesh.castShadow = true;
    scene.add(ballMesh);

    const ballShadow = createContactShadowPlane(0.55, 0.55);
    ballShadow.position.set(0, 0.03, 0);
    scene.add(ballShadow);

    // Pitch-map bounce target ring on clay strip so players can read yorker / good / bouncer
    const pitchMarkerMat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const pitchMarker = new THREE.Mesh(
      new THREE.RingGeometry(0.28, 0.42, 28).rotateX(-Math.PI / 2),
      pitchMarkerMat,
    );
    pitchMarker.position.set(0, 0.04, 2.2);
    scene.add(pitchMarker);

    // Store initial striker stump transforms to reset cleanly after bowled animation
    const stumpHome = stadium.strikerStumps.stumps.map((s) => ({
      pos: s.position.clone(),
      rot: s.rotation.clone(),
    }));
    const bailHome = stadium.strikerStumps.bails.map((b) => ({
      pos: b.position.clone(),
      rot: b.rotation.clone(),
    }));
    let stumpVel: { v: THREE.Vector3; w: THREE.Vector3 }[] = [];

    const resetStumps = () => {
      stadium.strikerStumps.stumps.forEach((s, i) => {
        s.position.copy(stumpHome[i].pos);
        s.rotation.copy(stumpHome[i].rot);
      });
      stadium.strikerStumps.bails.forEach((b, i) => {
        b.position.copy(bailHome[i].pos);
        b.rotation.copy(bailHome[i].rot);
      });
      stumpVel = [];
    };

    const explodeStumps = () => {
      stumpVel = [
        ...stadium.strikerStumps.stumps.map((_, i) => ({
          v: new THREE.Vector3((i - 1) * 1.6 + (Math.random() - 0.5) * 0.8, 3.2 + Math.random() * 1.5, 4.5 + Math.random() * 2),
          w: new THREE.Vector3(6 + Math.random() * 6, (Math.random() - 0.5) * 6, (i - 1) * 7),
        })),
        ...stadium.strikerStumps.bails.map((_, i) => ({
          v: new THREE.Vector3((i === 0 ? -2.2 : 2.2), 5.2 + Math.random() * 1.8, 5.5 + Math.random() * 2),
          w: new THREE.Vector3(12, 8, (i === 0 ? -10 : 10)),
        })),
      ];
    };

    // Match state
    let runs = 0;
    let wickets = 0;
    let totalBalls = 0;
    const maxBallsPerOver = 6;
    let overNum = 0;
    let deliveryPhase: 'runup' | 'bowling' | 'hit' | 'bowled' | 'pause' = 'runup';
    let phaseTimer = 0;
    let bowlerZ = -16.5;

    let deliveryKind: DeliveryKind = 'good';
    let bounceZ = 2.0;
    let bounceX = 0;
    let hasBounced = false;
    let ballPos = new THREE.Vector3(0.45, 2.05, -9.8);
    let ballVel = new THREE.Vector3(0, 0, 14);
    let spinVx = 0;
    let batSwing = 0;
    let batSwingDir: ShotDir = 0;
    let shotWasSix = false;
    let shake = 0;
    let lastBanner = 'SUPER OVER LIVE';

    const updateJumbotron = (banner: string) => {
      lastBanner = banner;
      stadium.scoreboard.update({
        runs,
        wickets,
        over: Math.floor(totalBalls / 6),
        ballsInOver: totalBalls % 6,
        target: Math.max(18, (overNum + 1) * 18),
        banner,
      });
    };

    const prepareNextBall = () => {
      resetStumps();
      hasBounced = false;
      shotWasSix = false;
      bowlerZ = -16.2;
      bowler.group.position.set(0.45, 0, bowlerZ);
      deliveryPhase = 'runup';
      phaseTimer = 0;

      const kinds: DeliveryKind[] = ['good', 'yorker', 'bouncer', 'cutter'];
      deliveryKind = kinds[Math.floor(Math.random() * kinds.length)];
      bounceX = (Math.random() - 0.5) * 0.44;
      if (deliveryKind === 'yorker') {
        bounceZ = 5.4;
        pitchMarkerMat.color.setHex(0xf59e0b);
      } else if (deliveryKind === 'bouncer') {
        bounceZ = -0.8;
        pitchMarkerMat.color.setHex(0xf43f5e);
      } else if (deliveryKind === 'cutter') {
        bounceZ = 2.4;
        pitchMarkerMat.color.setHex(0x38bdf8);
      } else {
        bounceZ = 1.6;
        pitchMarkerMat.color.setHex(0x34d399);
      }
      pitchMarker.position.set(bounceX, 0.04, bounceZ);
      pitchMarker.visible = true;
      ballMesh.position.set(0.65, 1.9, bowlerZ);
      ballShadow.visible = false;
    };

    const releaseBall = () => {
      deliveryPhase = 'bowling';
      const baseSpeed = 14.5 + overNum * 1.6 + (deliveryKind === 'yorker' ? 2.4 : deliveryKind === 'cutter' ? -2.2 : 0);
      ballPos.set(0.42, 2.08, -9.8);
      const flightToBounce = (bounceZ - ballPos.z) / baseSpeed;
      const g = 14.2;
      // Solve exact vy so ball pitches right on the glowing marker
      const vy0 = (0.115 - ballPos.y + 0.5 * g * flightToBounce * flightToBounce) / Math.max(0.15, flightToBounce);
      const vx0 = (bounceX - ballPos.x) / Math.max(0.15, flightToBounce);
      spinVx = deliveryKind === 'cutter' ? (Math.random() > 0.5 ? 1.85 : -1.85) : 0;
      ballVel.set(vx0, vy0, baseSpeed);
      ballShadow.visible = true;
      playFlipSfx('paddle');
    };

    const consumeBall = (outcomeBanner: string) => {
      totalBalls += 1;
      overNum = Math.floor(totalBalls / maxBallsPerOver);
      const remaining = maxBallsPerOver - (totalBalls % maxBallsPerOver);
      setBallsLeft(totalBalls % maxBallsPerOver === 0 && wickets < 3 ? 6 : remaining);
      setWicketsLeft(Math.max(0, 3 - wickets));
      updateJumbotron(outcomeBanner);
      if (wickets >= 3) {
        finishGame(runs, `All out for ${runs} runs!`);
        return true;
      }
      if (totalBalls % maxBallsPerOver === 0) {
        setStatusText(`OVER ${overNum} COMPLETE (${runs} runs) — Pace increases!`);
        playFlipSfx('win');
      }
      return false;
    };

    // Broadcast batting camera behind striker looking straight down the 22-yard pitch
    camera.position.set(0.1, 2.75, 13.8);
    camera.lookAt(0, 1.15, -6);

    stage.startLoop((dt, elapsed) => {
      ballTrail.update(dt, -9.8);
      fireworkBurst.update(dt, -8.5);
      shake = Math.max(0, shake - dt * 2.8);

      // Idle cinematic orbit showing off the full stadium, players & floodlights
      if (phaseRef.current === 'idle') {
        const ang = Math.sin(elapsed * 0.25) * 0.58;
        camera.position.set(Math.sin(ang) * 14.5, 4.4 + Math.sin(elapsed * 0.4) * 0.5, 12.2);
        camera.lookAt(0, 2.1, -6);
        batter.torso.rotation.y = Math.sin(elapsed * 1.1) * 0.06;
        if (batter.batPivot) {
          batter.batPivot.rotation.x = -0.25 + Math.sin(elapsed * 2.2) * 0.08;
        }
        return;
      }

      if (phaseRef.current !== 'playing') return;

      // Animate flying stumps/bails if bowled
      if (stumpVel.length > 0) {
        const allPieces = [...stadium.strikerStumps.stumps, ...stadium.strikerStumps.bails];
        allPieces.forEach((p, idx) => {
          const vel = stumpVel[idx];
          if (!vel) return;
          vel.v.y -= 16 * dt;
          p.position.addScaledVector(vel.v, dt);
          p.rotation.x += vel.w.x * dt;
          p.rotation.y += vel.w.y * dt;
          p.rotation.z += vel.w.z * dt;
          if (p.position.y < 0.08) {
            p.position.y = 0.08;
            vel.v.y *= -0.35;
            vel.v.multiplyScalar(0.75);
          }
        });
      }

      // Bat swing decay animation
      if (batSwing > 0) {
        batSwing = Math.max(0, batSwing - dt * 2.8);
        const swingProg = 1 - batSwing;
        const whip = Math.sin(Math.min(1, swingProg * 2.2) * Math.PI);
        if (batter.batPivot) {
          batter.batPivot.rotation.x = THREE.MathUtils.lerp(-0.45, 1.85, whip);
          batter.batPivot.rotation.z = batSwingDir * 0.55 * whip;
        }
        batter.torso.rotation.y = batSwingDir * -0.45 * whip;
        batter.leftArm.rotation.x = -0.95 * whip;
        batter.rightArm.rotation.x = -0.95 * whip;
      } else {
        // Alert batting backlift stance waiting for delivery
        if (batter.batPivot) {
          batter.batPivot.rotation.x = THREE.MathUtils.damp(batter.batPivot.rotation.x, deliveryPhase === 'bowling' ? -0.82 : -0.32, 10, dt);
          batter.batPivot.rotation.z = THREE.MathUtils.damp(batter.batPivot.rotation.z, 0.12, 8, dt);
        }
        batter.torso.rotation.y = THREE.MathUtils.damp(batter.torso.rotation.y, 0.0, 8, dt);
        batter.leftArm.rotation.x = THREE.MathUtils.damp(batter.leftArm.rotation.x, -0.25, 8, dt);
        batter.rightArm.rotation.x = THREE.MathUtils.damp(batter.rightArm.rotation.x, -0.2, 8, dt);
      }

      // Process player swing input
      const shotQueued = shotInputRef.current.queued;
      const chosenDir = shotInputRef.current.dir;
      if (shotQueued) {
        shotInputRef.current.queued = false;
        if (deliveryPhase === 'bowling') {
          batSwing = 1.0;
          batSwingDir = chosenDir;
          const strikeDist = Math.abs(ballPos.z - 6.85);
          if (strikeDist < 2.25) {
            deliveryPhase = 'hit';
            phaseTimer = 0;
            pitchMarker.visible = false;
            const perfect = strikeDist < 0.78;
            const good = strikeDist < 1.45;
            const shotRuns = perfect ? 6 : good ? 4 : Math.random() > 0.45 ? 2 : 1;
            shotWasSix = shotRuns === 6;
            runs += shotRuns;
            setScore(runs);

            const dirX = chosenDir * 14 + (Math.random() - 0.5) * 4;
            if (shotRuns === 6) {
              const distMeters = 96 + Math.floor(Math.random() * 28);
              ballVel.set(dirX, 17.5 + Math.random() * 4.5, -34 - Math.random() * 8);
              setStatusText(`MASSIVE SIX! ${distMeters}m into the upper deck!`);
              playFlipSfx('levelup');
              hapticTap('success');
              shake = 0.65;
              // Stadium fireworks burst over the sightscreen!
              for (let f = 0; f < 34; f++) {
                fireworkBurst.emit(
                  (Math.random() - 0.5) * 18,
                  18 + Math.random() * 8,
                  -36 + (Math.random() - 0.5) * 8,
                  (Math.random() - 0.5) * 14,
                  (Math.random() - 0.2) * 10,
                  (Math.random() - 0.5) * 8,
                  0.85,
                );
              }
              if (consumeBall('MASSIVE SIX!')) return;
            } else if (shotRuns === 4) {
              ballVel.set(dirX * 1.1, 4.2 + Math.random() * 2.5, -32);
              setStatusText('CRACKING FOUR! Pierced the fielding ring!');
              playFlipSfx('coin');
              hapticTap('medium');
              shake = 0.35;
              if (consumeBall('FOUR!')) return;
            } else {
              ballVel.set(dirX * 0.7, 5.2, -16);
              setStatusText(`${shotRuns} RUN${shotRuns > 1 ? 'S' : ''} — Worked into the gap`);
              playFlipSfx('pop');
              if (consumeBall(`${shotRuns} RUN${shotRuns > 1 ? 'S' : ''}`)) return;
            }
          } else {
            // Early swing and a miss!
            playFlipSfx('pop');
            setStatusText('Swung early! Wait for the ball to reach the crease');
          }
        }
      }

      // Delivery state machine
      if (deliveryPhase === 'runup') {
        bowlerZ += 7.8 * dt;
        bowler.group.position.set(0.45, 0, bowlerZ);
        const stride = Math.sin(elapsed * 16) * 0.85;
        bowler.leftLeg.rotation.x = stride;
        bowler.rightLeg.rotation.x = -stride;
        bowler.leftArm.rotation.x = -stride * 0.9;
        bowler.rightArm.rotation.x = stride * 0.9 - 0.3;
        ballMesh.position.set(0.75, 1.35 + Math.sin(elapsed * 16) * 0.14, bowlerZ);
        if (bowlerZ >= -9.9) {
          bowler.rightArm.rotation.x = -2.9; // high-arm bowling release
          releaseBall();
        }
      } else if (deliveryPhase === 'bowling') {
        ballVel.y -= 14.2 * dt;
        ballPos.addScaledVector(ballVel, dt);
        if (!hasBounced && ballPos.y <= 0.115) {
          ballPos.y = 0.115;
          hasBounced = true;
          ballVel.y =
            deliveryKind === 'bouncer'
              ? 7.2
              : deliveryKind === 'yorker'
                ? 2.2
                : 4.9;
          ballVel.x += spinVx;
          playFlipSfx('pop');
        }
        ballMesh.position.copy(ballPos);
        ballMesh.rotation.x += dt * 22;
        ballMesh.rotation.z += spinVx * dt * 8;
        ballShadow.position.set(ballPos.x, 0.03, ballPos.z);
        ballShadow.scale.setScalar(Math.max(0.35, 1 - ballPos.y * 0.25));

        if (ballPos.z >= 8.2) {
          // Clean bowled!
          wickets += 1;
          setWicketsLeft(Math.max(0, 3 - wickets));
          explodeStumps();
          playFlipSfx('fail');
          hapticTap('medium');
          shake = 0.85;
          setStatusText(
            deliveryKind === 'yorker'
              ? 'YORKER! Castled the stumps!'
              : deliveryKind === 'bouncer'
                ? 'Beaten for pace! Wicket down!'
                : 'BOWLED! Timber!',
          );
          deliveryPhase = 'bowled';
          phaseTimer = 0;
          if (consumeBall('WICKET! BOWLED')) return;
        }
      } else if (deliveryPhase === 'hit') {
        phaseTimer += dt;
        ballVel.y -= 9.8 * dt;
        ballPos.addScaledVector(ballVel, dt);
        if (ballPos.y < 0.12) {
          ballPos.y = 0.12;
          ballVel.y *= -0.45;
          ballVel.x *= 0.82;
          ballVel.z *= 0.82;
        }
        ballMesh.position.copy(ballPos);
        ballMesh.rotation.x += dt * 18;
        if (shotWasSix || phaseTimer < 1.4) {
          ballTrail.emit(ballPos.x, ballPos.y, ballPos.z, 0, 0.4, 0, 0.36);
        }
        // Dynamic broadcast camera tracking lofted SIXes toward the stadium stands!
        const trackX = THREE.MathUtils.clamp(ballPos.x * 0.42, -9, 9);
        camera.position.x = THREE.MathUtils.damp(camera.position.x, trackX, 4.5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, 2.75 + Math.max(0, ballPos.y * 0.22), 4.5, dt);
        _v1.set(ballPos.x * 0.72, Math.max(1.2, ballPos.y * 0.72), Math.min(-4, ballPos.z * 0.65));
        camera.lookAt(_v1);

        if (phaseTimer > 1.85) {
          prepareNextBall();
        }
      } else if (deliveryPhase === 'bowled') {
        phaseTimer += dt;
        if (phaseTimer > 1.35) {
          prepareNextBall();
        }
      }

      // Smoothly return camera to batting crease view when not tracking a hit
      if (deliveryPhase !== 'hit') {
        const sx = (Math.random() - 0.5) * shake * 0.45;
        const sy = (Math.random() - 0.5) * shake * 0.35;
        camera.position.x = THREE.MathUtils.damp(camera.position.x, 0.1 + sx, 6, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, 2.75 + sy, 6, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, 13.8, 6, dt);
        _v1.set(0, 1.15, -6);
        camera.lookAt(_v1);
      }

      // Keep Jumbotron banner crisp on frame 0
      if (elapsed < 0.1) updateJumbotron(lastBanner);
    });

    prepareNextBall();
    updateJumbotron('SUPER OVER LIVE');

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
          className="relative flex-1 min-h-0 touch-none cursor-crosshair"
          onPointerDown={(e) => {
            if (phaseRef.current !== 'playing') return;
            const rect = e.currentTarget.getBoundingClientRect();
            const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
            const dir: ShotDir = nx < 0.36 ? -1 : nx > 0.64 ? 1 : 0;
            queueShot(dir);
          }}
        >
          {phase === 'playing' && (
            <div className="pointer-events-none absolute bottom-3 inset-x-0 flex flex-col items-center gap-1.5 z-10 px-3">
              <div className="flex items-center gap-3 px-3.5 py-1 rounded-full bg-[#060916]/88 border border-white/15 text-[11px] font-mono font-bold text-white">
                <span>BALLS: {ballsLeft}/6</span>
                <span className="text-white/35">|</span>
                <span className="text-emerald-300">WKTS: {wicketsLeft}/3</span>
              </div>
              <div className="flex items-center gap-2 text-[10px] font-extrabold tracking-widest uppercase text-white/60">
                <span>LEFT: COVER</span>
                <span>·</span>
                <span>CENTER: LOFT</span>
                <span>·</span>
                <span>RIGHT: PULL</span>
              </div>
            </div>
          )}
        </div>
      ) : (
        <StagePlaceholder title={game.title} accent={game.accent} />
      )}
    </FlipGameShell>
  );
}
