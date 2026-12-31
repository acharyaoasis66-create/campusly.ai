import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export const _v1 = new THREE.Vector3();
export const _v2 = new THREE.Vector3();
export const _v3 = new THREE.Vector3();
export const _q1 = new THREE.Quaternion();
export const _m1 = new THREE.Matrix4();
export const _c1 = new THREE.Color();

let cachedIsSoftwareGl: boolean | null = null;

export function detectSoftwareWebGL(): boolean {
  if (cachedIsSoftwareGl !== null) return cachedIsSoftwareGl;
  if (typeof document === 'undefined') {
    cachedIsSoftwareGl = true;
    return true;
  }
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) {
      cachedIsSoftwareGl = true;
      return true;
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cachedIsSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    cachedIsSoftwareGl = true;
  }
  return cachedIsSoftwareGl;
}

export interface FlipThreeStageOptions {
  fov?: number;
  near?: number;
  far?: number;
  bgColor?: number;
  fogColor?: number;
  fogDensity?: number;
  skyColors?: {
    top: number;
    horizon: number;
    bottom: number;
    sunColor?: number;
    sunDir?: [number, number, number];
    cloudSpeed?: number;
    starAmount?: number;
    auroraStrength?: number;
    auroraColor?: number;
  };
  keyColor?: number;
  keyIntensity?: number;
  keyPos?: [number, number, number];
  rimColor?: number;
  rimIntensity?: number;
  hemiSkyColor?: number;
  hemiGroundColor?: number;
  hemiIntensity?: number;
  envIntensity?: number;
  shadowExtent?: number;
  exposure?: number;
  enableBloom?: boolean;
  bloomStrength?: number;
  bloomThreshold?: number;
  onContextLost?: () => void;
  onContextRestored?: () => void;
}

export interface FlipThreeStage {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  keyLight: THREE.DirectionalLight;
  rimLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  skyMaterial: THREE.ShaderMaterial | null;
  isSoftwareGl: boolean;
  maxAnisotropy: number;
  getSize: () => { width: number; height: number };
  setFovOffset: (deg: number) => void;
  startLoop: (onFrame: (dt: number, elapsed: number) => void) => void;
  stopLoop: () => void;
  dispose: () => void;
}

export function mountFlipThreeStage(
  container: HTMLElement,
  opts: FlipThreeStageOptions = {},
): FlipThreeStage {
  const isSoftwareGl = detectSoftwareWebGL();
  const bgColor = opts.bgColor ?? 0x0b101d;
  const fogColor = opts.fogColor ?? bgColor;
  const fogDensity = opts.fogDensity ?? 0.011;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(bgColor);
  if (fogDensity > 0) {
    scene.fog = new THREE.FogExp2(fogColor, fogDensity);
  }

  const baseFov = opts.fov ?? 56;
  const computeAdaptiveFov = (aspect: number) => {
    if (aspect < 0.78) {
      return Math.min(baseFov + 18, baseFov + (0.78 - aspect) * 42);
    }
    if (aspect > 1.35) {
      return Math.max(baseFov - 6, baseFov - (aspect - 1.35) * 6);
    }
    return baseFov;
  };
  const isMobileViewport =
    typeof window !== 'undefined' &&
    (window.innerWidth < 768 ||
      Boolean(window.matchMedia?.('(pointer: coarse)').matches));
  const isLowTierDevice =
    isMobileViewport &&
    typeof navigator !== 'undefined' &&
    (((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <= 4 ||
      (navigator.hardwareConcurrency ?? 8) <= 4);

  let dynamicDprCap = isLowTierDevice ? 1 : isMobileViewport ? 1.25 : 2;
  const computeDpr = () => {
    if (isSoftwareGl) return 1;
    const raw = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    return Math.min(raw, dynamicDprCap);
  };

  let cssW = Math.max(220, container.clientWidth || 320);
  let cssH = Math.max(260, container.clientHeight || 420);

  const camera = new THREE.PerspectiveCamera(
    computeAdaptiveFov(cssW / cssH),
    cssW / cssH,
    opts.near ?? 0.2,
    opts.far ?? 260,
  );

  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl && !isLowTierDevice,
    powerPreference: 'high-performance',
    alpha: false,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = opts.exposure ?? 0.92;

  let dpr = computeDpr();
  renderer.setPixelRatio(dpr);
  renderer.setSize(cssW, cssH, false);
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = isMobileViewport ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;

  const dom = renderer.domElement;
  dom.setAttribute('data-flip-three', 'true');
  dom.style.position = 'absolute';
  dom.style.inset = '0';
  dom.style.width = '100%';
  dom.style.height = '100%';
  dom.style.display = 'block';
  container.querySelectorAll('canvas[data-flip-three="true"]').forEach((stale) => {
    stale.remove();
  });
  container.insertBefore(dom, container.firstChild);

  const maxAnisotropy = Math.min(
    isMobileViewport ? 4 : 8,
    renderer.capabilities.getMaxAnisotropy() || 1,
  );

  // Calibrated Studio + Outdoor IBL environment reflections
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = envTarget.texture;
  scene.environmentIntensity = opts.envIntensity ?? 0.42;
  pmrem.dispose();

  // Grounded 3-point atmospheric lighting
  const hemiLight = new THREE.HemisphereLight(
    opts.hemiSkyColor ?? 0xbae6fd,
    opts.hemiGroundColor ?? 0x292524,
    opts.hemiIntensity ?? 0.46,
  );
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(
    opts.keyColor ?? 0xfff1db,
    opts.keyIntensity ?? 1.45,
  );
  const kp = opts.keyPos ?? [18, 26, 16];
  keyLight.position.set(kp[0], kp[1], kp[2]);
  const ext = opts.shadowExtent ?? 22;
  keyLight.castShadow = !isSoftwareGl;
  const shadowSize = isSoftwareGl
    ? 512
    : isLowTierDevice
      ? 512
      : isMobileViewport
        ? 512
        : typeof window !== 'undefined' && window.innerWidth >= 1024
          ? 2048
          : 1024;
  keyLight.shadow.mapSize.set(shadowSize, shadowSize);
  keyLight.shadow.radius = isMobileViewport ? 2 : 3.5;
  keyLight.shadow.camera.near = 1;
  keyLight.shadow.camera.far = 85;
  keyLight.shadow.camera.left = -ext;
  keyLight.shadow.camera.right = ext;
  keyLight.shadow.camera.top = ext;
  keyLight.shadow.camera.bottom = -ext;
  keyLight.shadow.bias = -0.00035;
  keyLight.shadow.normalBias = 0.022;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(
    opts.rimColor ?? 0x60a5fa,
    opts.rimIntensity ?? 0.48,
  );
  rimLight.position.set(-16, 12, -20);
  scene.add(rimLight);

  let skyMaterial: THREE.ShaderMaterial | null = null;
  if (opts.skyColors) {
    const dome = createSkyDomeMesh(
      opts.skyColors.top,
      opts.skyColors.horizon,
      opts.skyColors.bottom,
      opts.skyColors.sunColor,
      opts.skyColors.sunDir,
      {
        cloudSpeed: opts.skyColors.cloudSpeed,
        starAmount: opts.skyColors.starAmount,
        auroraStrength: opts.skyColors.auroraStrength,
        auroraColor: opts.skyColors.auroraColor,
      },
    );
    skyMaterial = dome.material as THREE.ShaderMaterial;
    scene.add(dome);
  }

  // Selective UnrealBloomPass on desktop GPUs; mobile skips multi-pass HDR bloom for locked 60fps
  let composer: EffectComposer | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  const useComposer = !isSoftwareGl && !isMobileViewport && opts.enableBloom !== false;
  if (useComposer) {
    composer = new EffectComposer(renderer);
    composer.setPixelRatio(dpr);
    composer.setSize(cssW, cssH);
    const renderPass = new RenderPass(scene, camera);
    composer.addPass(renderPass);

    bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(64, Math.floor(cssW * 0.5)), Math.max(64, Math.floor(cssH * 0.5))),
      opts.bloomStrength ?? 0.2,
      0.38,
      opts.bloomThreshold ?? 1.32,
    );
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());
  }

  const handleLost = (e: Event) => {
    e.preventDefault();
    stopLoop();
    opts.onContextLost?.();
  };
  const handleRestored = () => {
    opts.onContextRestored?.();
  };
  dom.addEventListener('webglcontextlost', handleLost);
  dom.addEventListener('webglcontextrestored', handleRestored);

  let activeGpuTimeMats: THREE.ShaderMaterial[] = [];
  let fovOffset = 0;

  const setFovOffset = (deg: number) => {
    const clamped = THREE.MathUtils.clamp(deg, -10, 22);
    if (Math.abs(clamped - fovOffset) < 0.04) return;
    fovOffset = clamped;
    const nextFov = THREE.MathUtils.clamp(computeAdaptiveFov(camera.aspect) + fovOffset, 32, 92);
    if (Math.abs(nextFov - camera.fov) >= 0.04) {
      camera.fov = nextFov;
      camera.updateProjectionMatrix();
    }
  };

  const updateSize = () => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (w > 10 && h > 10) {
      cssW = w;
      cssH = h;
      const nextAspect = w / h;
      camera.aspect = nextAspect;
      camera.fov = THREE.MathUtils.clamp(computeAdaptiveFov(nextAspect) + fovOffset, 32, 92);
      camera.updateProjectionMatrix();

      const nextDpr = computeDpr();
      if (nextDpr !== dpr) {
        dpr = nextDpr;
        renderer.setPixelRatio(dpr);
        if (composer) {
          composer.setPixelRatio(dpr);
        }
        for (let i = 0; i < activeGpuTimeMats.length; i++) {
          const mat = activeGpuTimeMats[i];
          if (mat.uniforms?.uPixelRatio) {
            mat.uniforms.uPixelRatio.value = dpr;
          }
        }
      }

      renderer.setSize(w, h, false);
      if (composer) {
        composer.setSize(w, h);
      }
      if (bloomPass) {
        bloomPass.resolution.set(Math.max(64, Math.floor(w * 0.5)), Math.max(64, Math.floor(h * 0.5)));
      }
    }
  };
  const ro =
    typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateSize) : null;
  ro?.observe(container);
  window.addEventListener('orientationchange', updateSize);

  let rafId = 0;
  let timerId = 0;
  let running = false;
  let compiled = false;

  const afterDraw = (cb: () => void) => {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      timerId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (!running) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        timerId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        timerId = window.setTimeout(cb, 80);
      }
    };
    timerId = window.setTimeout(poll, 5);
  };

  const stopLoop = () => {
    running = false;
    if (rafId) cancelAnimationFrame(rafId);
    if (timerId) clearTimeout(timerId);
    rafId = 0;
    timerId = 0;
  };

  const startLoop = (onFrame: (dt: number, elapsed: number) => void) => {
    stopLoop();
    running = true;
    const gpuTimeMats: THREE.ShaderMaterial[] = [];
    const seenMats = new Set<THREE.Material>();
    scene.traverse((obj) => {
      const m = (obj as { material?: THREE.Material | THREE.Material[] }).material;
      if (!m) return;
      const list = Array.isArray(m) ? m : [m];
      for (const item of list) {
        if (seenMats.has(item)) continue;
        seenMats.add(item);
        const sm = item as THREE.ShaderMaterial;
        if (sm.isShaderMaterial && sm.uniforms && 'uTime' in sm.uniforms) {
          if (sm.uniforms.uPixelRatio) {
            sm.uniforms.uPixelRatio.value = dpr;
          }
          gpuTimeMats.push(sm);
        }
      }
    });
    activeGpuTimeMats = gpuTimeMats;
    if (!compiled && !isSoftwareGl) {
      compiled = true;
      try {
        renderer.compile(scene, camera);
      } catch {
        // Ignore non-fatal shader prewarm errors
      }
    }
    const clock = new THREE.Clock();
    let slowFrames = 0;
    let totalFrames = 0;
    const tick = () => {
      if (!running) return;
      if (typeof document !== 'undefined' && document.hidden) {
        clock.getDelta();
        rafId = requestAnimationFrame(tick);
        return;
      }
      const rawDt = clock.getDelta();
      const dt = Math.min(0.04, Math.max(0.001, rawDt));
      const elapsed = clock.getElapsedTime();

      // Adaptive dynamic DPR step-down on mobile if sustained frame time exceeds 32ms (<31 fps)
      if (!isSoftwareGl && isMobileViewport && dynamicDprCap > 1) {
        totalFrames += 1;
        if (totalFrames > 15) {
          if (rawDt > 0.032) {
            slowFrames += 1;
          } else if (slowFrames > 0) {
            slowFrames -= 1;
          }
          if (slowFrames >= 36) {
            dynamicDprCap = 1;
            const nextDpr = computeDpr();
            if (nextDpr !== dpr) {
              dpr = nextDpr;
              renderer.setPixelRatio(dpr);
              renderer.setSize(cssW, cssH, false);
              for (let i = 0; i < activeGpuTimeMats.length; i++) {
                const mat = activeGpuTimeMats[i];
                if (mat.uniforms?.uPixelRatio) {
                  mat.uniforms.uPixelRatio.value = dpr;
                }
              }
            }
          }
        }
      }

      if (skyMaterial?.uniforms?.uTime) {
        skyMaterial.uniforms.uTime.value = elapsed;
      }
      for (let i = 0; i < gpuTimeMats.length; i++) {
        gpuTimeMats[i].uniforms.uTime.value = elapsed;
      }
      onFrame(dt, elapsed);
      if (composer) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }
      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };
    tick();
  };

  const dispose = () => {
    stopLoop();
    ro?.disconnect();
    window.removeEventListener('orientationchange', updateSize);
    dom.removeEventListener('webglcontextlost', handleLost);
    dom.removeEventListener('webglcontextrestored', handleRestored);
    if (composer) {
      composer.passes.forEach((p) => {
        if (typeof (p as { dispose?: () => void }).dispose === 'function') {
          (p as { dispose: () => void }).dispose();
        }
      });
      composer.dispose();
    }
    const disposedGeos = new Set<THREE.BufferGeometry>();
    const disposedMats = new Set<THREE.Material>();
    scene.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.geometry && !disposedGeos.has(m.geometry)) {
        disposedGeos.add(m.geometry);
        m.geometry.dispose();
      }
      const mat = m.material;
      if (Array.isArray(mat)) {
        mat.forEach((item) => {
          if (item && !disposedMats.has(item)) {
            disposedMats.add(item);
            disposeMaterialTextures(item);
          }
        });
      } else if (mat && !disposedMats.has(mat)) {
        disposedMats.add(mat);
        disposeMaterialTextures(mat);
      }
    });
    envTarget.dispose();
    scene.environment = null;
    renderer.dispose();
    if (dom.parentElement === container) {
      container.removeChild(dom);
    }
  };

  return {
    scene,
    camera,
    renderer,
    keyLight,
    rimLight,
    hemiLight,
    skyMaterial,
    isSoftwareGl,
    maxAnisotropy,
    getSize: () => ({ width: cssW, height: cssH }),
    setFovOffset,
    startLoop,
    stopLoop,
    dispose,
  };
}

function disposeMaterialTextures(mat: THREE.Material) {
  const rec = mat as unknown as Record<string, unknown>;
  for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'bumpMap']) {
    const tex = rec[key];
    if (tex && typeof (tex as THREE.Texture).dispose === 'function') {
      (tex as THREE.Texture).dispose();
    }
  }
  mat.dispose();
}

// ============================================================================
// ATMOSPHERIC SCATTERING SKY DOME, SUN DISC, MOUNTAIN HORIZON & LIGHT BEAMS
// ============================================================================
export function createSkyDomeMesh(
  topHex: number,
  horizonHex: number,
  bottomHex: number,
  sunHex = 0xfff3d1,
  sunDir: [number, number, number] = [0.22, 0.24, -0.94],
  dynOpts: {
    cloudSpeed?: number;
    starAmount?: number;
    auroraStrength?: number;
    auroraColor?: number;
  } = {},
): THREE.Mesh {
  const geo = new THREE.SphereGeometry(180, 32, 20);
  const sDir = new THREE.Vector3(sunDir[0], sunDir[1], sunDir[2]).normalize();
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTop: { value: new THREE.Color(topHex) },
      uHorizon: { value: new THREE.Color(horizonHex) },
      uBottom: { value: new THREE.Color(bottomHex) },
      uSunCol: { value: new THREE.Color(sunHex) },
      uSunDir: { value: sDir },
      uTime: { value: 0 },
      uCloudSpeed: { value: dynOpts.cloudSpeed ?? 0.045 },
      uStarAmount: { value: dynOpts.starAmount ?? 0.0 },
      uAuroraStrength: { value: dynOpts.auroraStrength ?? 0.0 },
      uAuroraCol: { value: new THREE.Color(dynOpts.auroraColor ?? 0x38bdf8) },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uTop;
      uniform vec3 uHorizon;
      uniform vec3 uBottom;
      uniform vec3 uSunCol;
      uniform vec3 uSunDir;
      uniform float uTime;
      uniform float uCloudSpeed;
      uniform float uStarAmount;
      uniform float uAuroraStrength;
      uniform vec3 uAuroraCol;
      varying vec3 vWorldDir;

      float hash2(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x),
          mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      void main() {
        vec3 d = normalize(vWorldDir);
        float h = d.y;
        vec3 sky = h >= 0.0
          ? mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), 0.56))
          : mix(uHorizon, uBottom, pow(clamp(-h, 0.0, 1.0), 0.45));

        // Mie solar corona + crisp sun disc (controlled HDR so daylight scenes don't whiteout)
        float sunDot = max(0.0, dot(d, normalize(uSunDir)));
        float corona = pow(sunDot, 14.0) * 0.24;
        float core = smoothstep(0.9965, 0.9994, sunDot) * 0.58;
        sky += uSunCol * (corona + core);

        // Optional animated twinkling starfield for space / night / twilight skies
        if (uStarAmount > 0.01) {
          vec2 suv = floor(vec2(atan(d.z, d.x) * 42.0, asin(clamp(d.y, -1.0, 1.0)) * 42.0));
          float rnd = hash2(suv);
          float twinkle = 0.55 + 0.45 * sin(uTime * 2.8 + rnd * 62.83);
          float star = smoothstep(0.988, 0.999, rnd) * twinkle;
          sky += vec3(0.88, 0.94, 1.0) * star * uStarAmount * smoothstep(-0.2, 0.25, h);
        }

        // Optional flowing aurora / plasma energy ribbons
        if (uAuroraStrength > 0.01) {
          float wave = sin(d.x * 5.2 + uTime * 0.7) * 0.16 + cos(d.z * 3.8 - uTime * 0.45) * 0.12;
          float band = exp(-pow((d.y - 0.12 - wave) * 4.5, 2.0));
          float streak = 0.5 + 0.5 * sin(d.x * 16.0 - d.z * 11.0 + uTime * 1.4);
          float band2 = exp(-pow((d.y + 0.08 + wave * 0.7) * 5.5, 2.0));
          sky += uAuroraCol * (band * (0.45 + 0.55 * streak) + band2 * 0.42) * uAuroraStrength;
        }

        // Animated wispy volumetric cloud strata drifting overhead
        if (h > 0.02) {
          vec2 drift = vec2(uTime * uCloudSpeed, uTime * uCloudSpeed * 0.35);
          vec2 cuv = d.xz / (h + 0.22) * 1.5 + drift;
          float n = vnoise(cuv) * 0.6 + vnoise(cuv * 2.25 - drift * 0.6) * 0.4;
          float cloudMask = smoothstep(0.52, 0.84, n) * smoothstep(0.02, 0.24, h);
          vec3 cloudCol = mix(uHorizon, uSunCol, 0.38 + 0.2 * pow(sunDot, 3.0));
          sky = mix(sky, cloudCol, cloudMask * 0.38);
        }

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -10;
  return mesh;
}

/**
 * Wraps the distant horizon with jagged sculpted mountain ridges so outdoor worlds
 * look grounded in vast terrain rather than floating in a blank skybox.
 */
export function createHorizonMountainsMesh(
  colorHex = 0x292524,
  radius = 128,
  baseHeight = 16,
  seed = 1.7,
): THREE.Mesh {
  const segs = 96;
  const geo = new THREE.CylinderGeometry(radius, radius * 1.06, baseHeight * 2, segs, 4, true);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ang = Math.atan2(z, x);
    if (y > 0) {
      const ridge =
        Math.sin(ang * 5 + seed) * 0.45 +
        Math.sin(ang * 13 + seed * 2.1) * 0.28 +
        Math.cos(ang * 23 - seed) * 0.16;
      const peak = baseHeight * (0.45 + Math.abs(ridge) * 1.15);
      pos.setY(i, peak);
    } else if (y > -baseHeight + 1) {
      const mid =
        Math.sin(ang * 7 + seed) * 2.5 + Math.cos(ang * 17) * 1.4;
      pos.setY(i, y + mid);
    }
  }
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness: 0.94,
    metalness: 0.04,
    side: THREE.BackSide,
    flatShading: true,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = -2;
  return mesh;
}

export function createVolumetricBeamMesh(
  colorHex: number,
  topRadius: number,
  bottomRadius: number,
  height: number,
  opacity = 0.22,
): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(topRadius, bottomRadius, height, 18, 1, true);
  geo.translate(0, -height * 0.5, 0);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        float fresnel = abs(dot(normalize(vNormalView), normalize(vViewPos)));
        float axialFade = smoothstep(0.0, 0.92, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
        float alpha = pow(fresnel, 1.75) * axialFade * uOpacity;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 5;
  return mesh;
}

/**
 * GPU-animated atmospheric dust / pollen / ember / starlight particle field
 * driven completely in a custom GLSL ShaderMaterial vertex + fragment shader.
 */
export function createVolumetricDustSystem(
  count: number,
  spreadX: number,
  spreadY: number,
  spreadZ: number,
  colorHex = 0xe2e8f0,
): THREE.Points {
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  const sizes = new Float32Array(count);
  const speeds = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * spreadX;
    positions[i * 3 + 1] = Math.random() * spreadY;
    positions[i * 3 + 2] = (Math.random() - 0.5) * spreadZ;
    seeds[i] = Math.random() * Math.PI * 2;
    sizes[i] = 0.6 + Math.random() * 1.15;
    speeds[i] = 0.45 + Math.random() * 0.9;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
      uPixelRatio: { value: 1 },
      uSpreadY: { value: Math.max(1, spreadY) },
    },
    vertexShader: `
      attribute float aSeed;
      attribute float aSize;
      attribute float aSpeed;
      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uSpreadY;
      varying float vAlpha;
      void main() {
        vec3 p = position;
        float t = uTime * aSpeed + aSeed;
        p.x += sin(t * 0.65) * 0.65;
        p.z += cos(t * 0.52 + aSeed) * 0.65;
        p.y = mod(p.y + uTime * aSpeed * 0.35, uSpreadY);

        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        float dist = max(1.0, -mvPosition.z);
        gl_PointSize = clamp(aSize * 78.0 * uPixelRatio / dist, 1.5, 22.0);
        float edgeFade = smoothstep(0.0, uSpreadY * 0.14, p.y) * smoothstep(uSpreadY, uSpreadY * 0.85, p.y);
        float twinkle = 0.58 + 0.42 * sin(uTime * 2.2 + aSeed * 6.0);
        vAlpha = edgeFade * twinkle * 0.52;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      varying float vAlpha;
      void main() {
        vec2 c = gl_PointCoord - vec2(0.5);
        float d = length(c);
        if (d > 0.5) discard;
        float glow = smoothstep(0.5, 0.04, d);
        glow = pow(glow, 1.65);
        gl_FragColor = vec4(uColor * (0.9 + glow * 0.35), glow * vAlpha);
      }
    `,
  });
  return new THREE.Points(geo, mat);
}

/**
 * Pooled GPU shader trail emitter for tire dust, water spray mist, tire smoke, sparks, and snow roost.
 */
export interface TrailParticleEmitter {
  points: THREE.Points;
  emit: (x: number, y: number, z: number, vx: number, vy: number, vz: number, life?: number) => void;
  update: (dt: number, gravity?: number) => void;
}

export function createTrailParticleSystem(
  maxCount = 96,
  colorHex = 0xd6b48a,
  size = 0.65,
  opacity = 0.55,
): TrailParticleEmitter {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(maxCount * 3);
  const vel = new Float32Array(maxCount * 3);
  const life = new Float32Array(maxCount);
  const maxLife = new Float32Array(maxCount);
  const alphas = new Float32Array(maxCount);
  const scales = new Float32Array(maxCount);
  for (let i = 0; i < maxCount; i++) {
    pos[i * 3 + 1] = -999;
    life[i] = 0;
    maxLife[i] = 1;
    alphas[i] = 0;
    scales[i] = 1;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
  geo.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
      uBaseSize: { value: size },
      uOpacity: { value: opacity },
      uPixelRatio: { value: 1 },
    },
    vertexShader: `
      attribute float aAlpha;
      attribute float aScale;
      uniform float uBaseSize;
      uniform float uPixelRatio;
      varying float vAlpha;
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float dist = max(1.0, -mvPosition.z);
        gl_PointSize = clamp(uBaseSize * aScale * 260.0 * uPixelRatio / dist, 0.0, 68.0);
        vAlpha = aAlpha;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vAlpha;
      void main() {
        if (vAlpha <= 0.005) discard;
        vec2 c = gl_PointCoord - vec2(0.5);
        float d = length(c);
        if (d > 0.5) discard;
        float puff = smoothstep(0.5, 0.06, d);
        float core = pow(puff, 1.4);
        gl_FragColor = vec4(uColor * (0.92 + core * 0.25), core * vAlpha * uOpacity);
      }
    `,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  let cursor = 0;

  return {
    points,
    emit(x, y, z, vx, vy, vz, ttl = 0.55) {
      const i = cursor;
      cursor = (cursor + 1) % maxCount;
      pos[i * 3] = x;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = z;
      vel[i * 3] = vx;
      vel[i * 3 + 1] = vy;
      vel[i * 3 + 2] = vz;
      life[i] = ttl;
      maxLife[i] = Math.max(0.05, ttl);
      alphas[i] = 1;
      scales[i] = 0.65;
    },
    update(dt, gravity = -3.2) {
      const pAttr = geo.attributes.position as THREE.BufferAttribute;
      const aAttr = geo.attributes.aAlpha as THREE.BufferAttribute;
      const sAttr = geo.attributes.aScale as THREE.BufferAttribute;
      for (let i = 0; i < maxCount; i++) {
        if (life[i] > 0) {
          life[i] -= dt;
          vel[i * 3 + 1] += gravity * dt;
          pos[i * 3] += vel[i * 3] * dt;
          pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
          pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
          const frac = Math.max(0, life[i] / maxLife[i]);
          alphas[i] = frac * frac;
          scales[i] = 0.6 + (1 - frac) * 1.15;
          if (life[i] <= 0) {
            pos[i * 3 + 1] = -999;
            alphas[i] = 0;
          }
        }
      }
      pAttr.needsUpdate = true;
      aAttr.needsUpdate = true;
      sAttr.needsUpdate = true;
    },
  };
}

// ============================================================================
// PROCEDURAL PBR HEIGHT -> NORMAL + ROUGHNESS PIPELINE (ZERO EXTERNAL ASSETS)
// ============================================================================
export interface PbrSurfaceMaps {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

/**
 * Converts a grayscale height canvas into a Three.js tangent-space Normal Map
 * using Sobel-style finite differences (NoColorSpace, RepeatWrapping).
 */
export function heightCanvasToNormalTexture(
  heightCanvas: HTMLCanvasElement,
  strength = 2.4,
  maxAnisotropy = 4,
): THREE.CanvasTexture {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const hCtx = heightCanvas.getContext('2d')!;
  const src = hCtx.getImageData(0, 0, w, h).data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const oCtx = outCanvas.getContext('2d')!;
  const outImg = oCtx.createImageData(w, h);
  const dst = outImg.data;

  const sample = (x: number, y: number) => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return src[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dX = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dY = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const nx = -dX;
      const ny = -dY;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);

      const idx = (y * w + x) * 4;
      dst[idx] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }
  oCtx.putImageData(outImg, 0, 0);

  const tex = new THREE.CanvasTexture(outCanvas);
  // Data texture: leave NoColorSpace!
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Photorealistic aggregate asphalt with subtle cracks, worn wheel polish tracks,
 * and GTA 6–style wet rain puddles (mirror-smooth roughness patches + damp darkened albedo).
 */
export function makePbrAsphaltMaps(
  lanes = 4,
  maxAnisotropy = 4,
  wetness = 0.65,
): PbrSurfaceMaps {
  const S = 512;
  const albedo = document.createElement('canvas');
  albedo.width = S;
  albedo.height = S;
  const aCtx = albedo.getContext('2d')!;

  const heightC = document.createElement('canvas');
  heightC.width = S;
  heightC.height = S;
  const hCtx = heightC.getContext('2d')!;

  const roughC = document.createElement('canvas');
  roughC.width = S;
  roughC.height = S;
  const rCtx = roughC.getContext('2d')!;

  // Base coarse bitumen
  aCtx.fillStyle = '#1b1f27';
  aCtx.fillRect(0, 0, S, S);
  hCtx.fillStyle = 'rgb(128,128,128)';
  hCtx.fillRect(0, 0, S, S);
  rCtx.fillStyle = 'rgb(225,225,225)'; // rough dry asphalt (~0.88)
  rCtx.fillRect(0, 0, S, S);

  // Fine mineral aggregate gravel grain
  for (let i = 0; i < 9000; i++) {
    const x = Math.random() * S;
    const y = Math.random() * S;
    const lum = 20 + Math.floor(Math.random() * 34);
    aCtx.fillStyle = `rgb(${lum},${lum + 2},${lum + 5})`;
    aCtx.fillRect(x, y, 2, 2);

    const hv = 95 + Math.floor(Math.random() * 75);
    hCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hCtx.fillRect(x, y, 2, 2);
  }

  // Subtle asphalt seam cracks
  aCtx.strokeStyle = 'rgba(8,10,14,0.65)';
  hCtx.strokeStyle = 'rgb(30,30,30)';
  for (let c = 0; c < 6; c++) {
    let cx = Math.random() * S;
    let cy = Math.random() * S;
    aCtx.lineWidth = 1.3;
    hCtx.lineWidth = 1.8;
    aCtx.beginPath();
    hCtx.beginPath();
    aCtx.moveTo(cx, cy);
    hCtx.moveTo(cx, cy);
    for (let step = 0; step < 12; step++) {
      cx += (Math.random() - 0.5) * 34;
      cy += 18 + Math.random() * 20;
      aCtx.lineTo(cx, cy);
      hCtx.lineTo(cx, cy);
    }
    aCtx.stroke();
    hCtx.stroke();
  }

  // Subtle worn rubber tire tracks per lane
  const laneW = (S - 44) / lanes;
  for (let l = 0; l < lanes; l++) {
    const cx = 22 + (l + 0.5) * laneW;
    aCtx.fillStyle = 'rgba(10,12,18,0.22)';
    aCtx.fillRect(cx - laneW * 0.25, 0, laneW * 0.14, S);
    aCtx.fillRect(cx + laneW * 0.11, 0, laneW * 0.14, S);
    rCtx.fillStyle = 'rgb(165,165,165)';
    rCtx.fillRect(cx - laneW * 0.25, 0, laneW * 0.5, S);
  }

  // Painted highway shoulder & dashed lane markings (weathered paint!)
  aCtx.fillStyle = '#d97706';
  aCtx.fillRect(10, 0, 8, S);
  aCtx.fillRect(S - 18, 0, 8, S);
  aCtx.fillStyle = 'rgba(226,232,240,0.82)';
  for (let l = 1; l < lanes; l++) {
    const dx = 22 + l * laneW - 3;
    for (let y = 14; y < S; y += 96) {
      aCtx.fillRect(dx, y, 5, 44);
    }
  }

  // Wet rain puddles (GTA-style reflective puddles in roughnessMap + smoothed normal + darker wet albedo)
  if (wetness > 0.05) {
    const count = Math.round(5 + wetness * 7);
    for (let p = 0; p < count; p++) {
      const px = 40 + Math.random() * (S - 80);
      const py = Math.random() * S;
      const rx = 28 + Math.random() * 54;
      const ry = 42 + Math.random() * 90;

      // Mirror-smooth roughness puddle
      const rg = rCtx.createRadialGradient(px, py, 4, px, py, Math.max(rx, ry));
      rg.addColorStop(0, 'rgb(14,14,14)'); // ~0.05 roughness reflection!
      rg.addColorStop(0.65, 'rgb(42,42,42)');
      rg.addColorStop(1, 'rgba(200,200,200,0)');
      rCtx.fillStyle = rg;
      rCtx.beginPath();
      rCtx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      rCtx.fill();

      // Flatten height inside puddle for clean surface reflections
      const hg = hCtx.createRadialGradient(px, py, 4, px, py, Math.max(rx, ry));
      hg.addColorStop(0, 'rgba(128,128,128,0.85)');
      hg.addColorStop(1, 'rgba(128,128,128,0)');
      hCtx.fillStyle = hg;
      hCtx.beginPath();
      hCtx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      hCtx.fill();

      // Darken wet asphalt slightly
      const ag = aCtx.createRadialGradient(px, py, 4, px, py, Math.max(rx, ry));
      ag.addColorStop(0, 'rgba(6,8,12,0.42)');
      ag.addColorStop(1, 'rgba(6,8,12,0)');
      aCtx.fillStyle = ag;
      aCtx.beginPath();
      aCtx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      aCtx.fill();
    }
  }

  const map = new THREE.CanvasTexture(albedo);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughC);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = maxAnisotropy;

  const normalMap = heightCanvasToNormalTexture(heightC, 2.2, maxAnisotropy);
  return { map, normalMap, roughnessMap };
}

/**
 * Wind-rippled Sahara/Baja sand dunes PBR set.
 */
export function makePbrSandMaps(maxAnisotropy = 4): PbrSurfaceMaps {
  const S = 512;
  const albedo = document.createElement('canvas');
  albedo.width = S;
  albedo.height = S;
  const aCtx = albedo.getContext('2d')!;

  const heightC = document.createElement('canvas');
  heightC.width = S;
  heightC.height = S;
  const hCtx = heightC.getContext('2d')!;

  const roughC = document.createElement('canvas');
  roughC.width = S;
  roughC.height = S;
  const rCtx = roughC.getContext('2d')!;

  const aImg = aCtx.createImageData(S, S);
  const hImg = hCtx.createImageData(S, S);
  const rImg = rCtx.createImageData(S, S);

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      // Seamless periodic wind ripples + fine quartz grain
      const u = (x / S) * Math.PI * 2;
      const v = (y / S) * Math.PI * 2;
      const warp = Math.sin(u * 2 + Math.cos(v * 3)) * 0.6;
      const ripple = Math.sin(v * 14 + warp * 2.5) * 0.5 + 0.5;
      const micro = Math.sin(x * 1.9 + y * 0.7) * Math.cos(y * 1.3 - x * 0.6);
      const grain = (Math.random() - 0.5) * 0.14;
      const hVal = Math.max(0, Math.min(1, ripple * 0.62 + 0.25 + micro * 0.08 + grain * 0.5));

      const idx = (y * S + x) * 4;
      // Rich sunlit Baja ochre-gold palette without specular/exposure clipping
      aImg.data[idx] = Math.round(148 + hVal * 42 + grain * 20);
      aImg.data[idx + 1] = Math.round(102 + hVal * 32 + grain * 15);
      aImg.data[idx + 2] = Math.round(54 + hVal * 22 + grain * 12);
      aImg.data[idx + 3] = 255;

      const hv = Math.round(hVal * 255);
      hImg.data[idx] = hv;
      hImg.data[idx + 1] = hv;
      hImg.data[idx + 2] = hv;
      hImg.data[idx + 3] = 255;

      const rv = Math.round(212 + (1 - hVal) * 32);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  hCtx.putImageData(hImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Faint off-road tire tread ruts down center
  aCtx.fillStyle = 'rgba(120, 74, 34, 0.24)';
  aCtx.fillRect(156, 0, 34, S);
  aCtx.fillRect(322, 0, 34, S);

  const map = new THREE.CanvasTexture(albedo);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughC);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  const normalMap = heightCanvasToNormalTexture(heightC, 3.0, maxAnisotropy);
  return { map, normalMap, roughnessMap };
}

/**
 * Striated canyon sandstone or wet granite cliff PBR set.
 */
export function makePbrRockMaps(
  tone: 'sandstone' | 'granite' = 'sandstone',
  maxAnisotropy = 4,
): PbrSurfaceMaps {
  const S = 256;
  const albedo = document.createElement('canvas');
  albedo.width = S;
  albedo.height = S;
  const aCtx = albedo.getContext('2d')!;

  const heightC = document.createElement('canvas');
  heightC.width = S;
  heightC.height = S;
  const hCtx = heightC.getContext('2d')!;

  const roughC = document.createElement('canvas');
  roughC.width = S;
  roughC.height = S;
  const rCtx = roughC.getContext('2d')!;

  const aImg = aCtx.createImageData(S, S);
  const hImg = hCtx.createImageData(S, S);
  const rImg = rCtx.createImageData(S, S);

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = (x / S) * Math.PI * 2;
      const v = (y / S) * Math.PI * 2;
      const strata = Math.sin(v * 8 + Math.sin(u * 2) * 1.4) * 0.4 + 0.5;
      const crag = Math.sin(u * 5 + v * 3) * Math.cos(u * 9 - v * 6) * 0.35;
      const grit = (Math.random() - 0.5) * 0.2;
      const hVal = Math.max(0, Math.min(1, strata * 0.6 + crag + 0.2 + grit));
      const idx = (y * S + x) * 4;

      if (tone === 'sandstone') {
        aImg.data[idx] = Math.round(135 + hVal * 62);
        aImg.data[idx + 1] = Math.round(72 + hVal * 42);
        aImg.data[idx + 2] = Math.round(46 + hVal * 26);
      } else {
        aImg.data[idx] = Math.round(64 + hVal * 58);
        aImg.data[idx + 1] = Math.round(70 + hVal * 58);
        aImg.data[idx + 2] = Math.round(76 + hVal * 62);
      }
      aImg.data[idx + 3] = 255;

      const hv = Math.round(hVal * 255);
      hImg.data[idx] = hv;
      hImg.data[idx + 1] = hv;
      hImg.data[idx + 2] = hv;
      hImg.data[idx + 3] = 255;

      const rv = Math.round(185 + (1 - hVal) * 65);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  hCtx.putImageData(hImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(albedo);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughC);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  const normalMap = heightCanvasToNormalTexture(heightC, 3.4, maxAnisotropy);
  return { map, normalMap, roughnessMap };
}

/**
 * Groomed alpine snow & icy glaze PBR set.
 */
export function makePbrSnowMaps(maxAnisotropy = 4): PbrSurfaceMaps {
  const S = 256;
  const albedo = document.createElement('canvas');
  albedo.width = S;
  albedo.height = S;
  const aCtx = albedo.getContext('2d')!;
  const heightC = document.createElement('canvas');
  heightC.width = S;
  heightC.height = S;
  const hCtx = heightC.getContext('2d')!;
  const roughC = document.createElement('canvas');
  roughC.width = S;
  roughC.height = S;
  const rCtx = roughC.getContext('2d')!;

  const aImg = aCtx.createImageData(S, S);
  const hImg = hCtx.createImageData(S, S);
  const rImg = rCtx.createImageData(S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = (x / S) * Math.PI * 2;
      const v = (y / S) * Math.PI * 2;
      const cord = Math.sin(u * 24) * 0.12;
      const drift = Math.sin(v * 3 + Math.sin(u * 2)) * 0.35 + 0.5;
      const spk = (Math.random() - 0.5) * 0.1;
      const hVal = Math.max(0, Math.min(1, drift + cord + spk));
      const idx = (y * S + x) * 4;
      aImg.data[idx] = Math.round(148 + hVal * 44);
      aImg.data[idx + 1] = Math.round(168 + hVal * 38);
      aImg.data[idx + 2] = Math.round(190 + hVal * 32);
      aImg.data[idx + 3] = 255;

      const hv = Math.round(hVal * 255);
      hImg.data[idx] = hv;
      hImg.data[idx + 1] = hv;
      hImg.data[idx + 2] = hv;
      hImg.data[idx + 3] = 255;

      // Crisp groomed alpine texture without blinding glare
      const rv = Math.round(140 + (1 - hVal) * 95);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  hCtx.putImageData(hImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(albedo);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughC);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  const normalMap = heightCanvasToNormalTexture(heightC, 2.0, maxAnisotropy);
  return { map, normalMap, roughnessMap };
}

/**
 * Flowing turbulent water capillary normal map (`NoColorSpace`).
 */
export function makePbrWaterNormalMap(maxAnisotropy = 4): THREE.CanvasTexture {
  const S = 256;
  const heightC = document.createElement('canvas');
  heightC.width = S;
  heightC.height = S;
  const hCtx = heightC.getContext('2d')!;
  const hImg = hCtx.createImageData(S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = (x / S) * Math.PI * 2;
      const v = (y / S) * Math.PI * 2;
      const w1 = Math.sin(u * 4 + v * 6) * 0.35;
      const w2 = Math.cos(u * 7 - v * 5) * 0.28;
      const w3 = Math.sin(u * 13 + v * 11) * 0.14;
      const val = Math.max(0, Math.min(255, Math.round((0.5 + w1 + w2 + w3) * 255)));
      const idx = (y * S + x) * 4;
      hImg.data[idx] = val;
      hImg.data[idx + 1] = val;
      hImg.data[idx + 2] = val;
      hImg.data[idx + 3] = 255;
    }
  }
  hCtx.putImageData(hImg, 0, 0);
  return heightCanvasToNormalTexture(heightC, 3.2, maxAnisotropy);
}

/**
 * Architectural city building glass/concrete curtain-wall texture + lit interior windows.
 */
export function makeBuildingFacadeTextures(
  tint: 'glass' | 'brick' | 'concrete' = 'glass',
  maxAnisotropy = 4,
): { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture } {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;

  const ec = document.createElement('canvas');
  ec.width = S;
  ec.height = S;
  const eCtx = ec.getContext('2d')!;

  ctx.fillStyle =
    tint === 'brick' ? '#5c3329' : tint === 'concrete' ? '#3f4552' : '#1b2738';
  ctx.fillRect(0, 0, S, S);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, S, S);

  const cols = 8;
  const rows = 12;
  const cw = S / cols;
  const rh = S / rows;

  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const wx = col * cw + 4;
      const wy = r * rh + 4;
      const ww = cw - 8;
      const wh = rh - 8;
      const lit = Math.random();
      if (lit < 0.34) {
        const warm = Math.random() < 0.72;
        const winCol = warm ? '#fde68a' : '#bae6fd';
        ctx.fillStyle = warm ? '#937b56' : '#537694';
        ctx.fillRect(wx, wy, ww, wh);
        eCtx.fillStyle = winCol;
        eCtx.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
      } else {
        ctx.fillStyle = tint === 'glass' ? '#0f1c2e' : '#161b24';
        ctx.fillRect(wx, wy, ww, wh);
      }
    }
  }

  // Horizontal concrete slab floors
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  for (let r = 0; r < rows; r++) {
    ctx.fillRect(0, r * rh, S, 3);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAnisotropy;

  const emissiveMap = new THREE.CanvasTexture(ec);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;

  return { map, emissiveMap };
}

/**
 * Animated whitewater river rapids material using Three.js PBR MeshPhysicalMaterial
 * extended via onBeforeCompile with vertex swell waves & crest whitewater foam.
 */
export function createRapidsWaterMaterial(maxAnisotropy = 4) {
  const normalMap = makePbrWaterNormalMap(maxAnisotropy);
  normalMap.repeat.set(3, 18);

  const mat = new THREE.MeshPhysicalMaterial({
    color: 0x0a5e7a,
    roughness: 0.09,
    metalness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    normalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    mat.userData.shader = shader;

    shader.vertexShader =
      `uniform float uTime;\nvarying float vWaveCrest;\nvarying vec2 vRiverUv;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        vRiverUv = uv;
        float wA = sin(position.x * 1.15 + uTime * 3.8 + position.z * 0.42);
        float wB = cos(position.x * 2.1 - uTime * 5.2 + position.z * 0.65);
        float swell = (wA * 0.18 + wB * 0.11);
        transformed.y += swell;
        vWaveCrest = clamp((swell + 0.12) * 2.4, 0.0, 1.0);
        `,
      );

    shader.fragmentShader =
      `uniform float uTime;\nvarying float vWaveCrest;\nvarying vec2 vRiverUv;\n` +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        float bankDist = abs(vRiverUv.x - 0.5) * 2.0;
        float shoreFoam = smoothstep(0.74, 0.98, bankDist);
        float streak = sin(vRiverUv.x * 38.0 + sin(vRiverUv.y * 80.0 - uTime * 7.0)) * 0.5 + 0.5;
        float crestFoam = smoothstep(0.58, 0.92, vWaveCrest) * streak;
        float foam = clamp(shoreFoam * 0.72 + crestFoam * 0.85, 0.0, 1.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.91, 0.96, 1.0), foam * 0.82);
        `,
      );
  };

  return { mat, normalMap };
}

export function makeRoadSurfaceTexture(lanes = 4, maxAnisotropy = 4): THREE.CanvasTexture {
  return makePbrAsphaltMaps(lanes, maxAnisotropy, 0.55).map;
}

export function makeNeonGridTexture(
  lineHex = '#38BDF8',
  bgHex = '#070B19',
  maxAnisotropy = 4,
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 512; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  ctx.strokeStyle = lineHex;
  ctx.globalAlpha = 0.42;
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, 509, 509);
  ctx.globalAlpha = 0.18;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(256, 0);
  ctx.lineTo(256, 512);
  ctx.moveTo(0, 256);
  ctx.lineTo(512, 256);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function makeWoodFloorTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  const plankW = 32;
  for (let i = 0; i < 16; i++) {
    const shade = 152 + ((i * 19) % 34);
    ctx.fillStyle = `rgb(${shade + 38}, ${shade - 10}, ${Math.max(40, shade - 78)})`;
    ctx.fillRect(i * plankW, 0, plankW - 1, 512);
    // Subtle wood grain fibers
    ctx.fillStyle = 'rgba(70,35,12,0.12)';
    for (let g = 0; g < 18; g++) {
      ctx.fillRect(i * plankW + ((g * 7) % (plankW - 4)), (g * 29) % 480, 2, 42);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.14)';
    ctx.fillRect(i * plankW + plankW - 1, 0, 1, 512);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function makeTurfStripeTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  for (let y = 0; y < 8; y++) {
    ctx.fillStyle = y % 2 === 0 ? '#166534' : '#15803d';
    ctx.fillRect(0, y * 32, 256, 32);
  }
  for (let i = 0; i < 2400; i++) {
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.07)';
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function makeContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  g.addColorStop(0, 'rgba(0,0,0,0.72)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.3)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createContactShadowPlane(
  width: number,
  depth: number,
  tex?: THREE.CanvasTexture,
): THREE.Mesh {
  const shadowTex = tex ?? makeContactShadowTexture();
  const mat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.025;
  mesh.renderOrder = 1;
  return mesh;
}

// ============================================================================
// CACHED-CANVAS PROCEDURAL PBR + ROUGHNESS + NORMAL + EMISSIVE GENERATORS
// Each generator caches raw offscreen <canvas> bitmaps so repeated spawns are
// instantaneous, yet returns fresh THREE.CanvasTexture wrappers so stage.dispose()
// never corrupts textures used by other games.
// ============================================================================
export interface PbrEmissiveMaps extends PbrSurfaceMaps {
  emissiveMap: THREE.CanvasTexture;
}

const rawCanvasCache = new Map<string, Record<string, HTMLCanvasElement>>();

function wrapColorTex(c: HTMLCanvasElement, maxAnisotropy: number, repeat = 1): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = maxAnisotropy;
  if (repeat !== 1) t.repeat.set(repeat, repeat);
  return t;
}

function wrapDataTex(c: HTMLCanvasElement, maxAnisotropy: number, repeat = 1): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = maxAnisotropy;
  if (repeat !== 1) t.repeat.set(repeat, repeat);
  return t;
}

function buildNormalCanvas(heightCanvas: HTMLCanvasElement, strength = 2.4): HTMLCanvasElement {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const src = heightCanvas.getContext('2d')!.getImageData(0, 0, w, h).data;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const oCtx = out.getContext('2d')!;
  const img = oCtx.createImageData(w, h);
  const dst = img.data;
  const sample = (x: number, y: number) => src[(((y % h) + h) % h * w + (((x % w) + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dX = (sample(x + 1, y - 1) + 2 * sample(x + 1, y) + sample(x + 1, y + 1) - (sample(x - 1, y - 1) + 2 * sample(x - 1, y) + sample(x - 1, y + 1))) * strength;
      const dY = (sample(x - 1, y + 1) + 2 * sample(x, y + 1) + sample(x + 1, y + 1) - (sample(x - 1, y - 1) + 2 * sample(x, y - 1) + sample(x + 1, y - 1))) * strength;
      const inv = 1 / Math.hypot(-dX, -dY, 1);
      const i = (y * w + x) * 4;
      dst[i] = Math.round((-dX * inv * 0.5 + 0.5) * 255);
      dst[i + 1] = Math.round((-dY * inv * 0.5 + 0.5) * 255);
      dst[i + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      dst[i + 3] = 255;
    }
  }
  oCtx.putImageData(img, 0, 0);
  return out;
}

/**
 * Riveted aerospace / sci-fi armor plating with beveled panel seams,
 * anisotropic grain, edge-wear roughness, and glowing diagnostic emissive strips.
 */
export function makePbrTechPanelMaps(
  baseHex = '#1e293b',
  accentHex = '#38bdf8',
  maxAnisotropy = 4,
): PbrEmissiveMaps {
  const key = `tech_${baseHex}_${accentHex}`;
  let cached = rawCanvasCache.get(key);
  if (!cached) {
    const S = 256;
    const albedo = document.createElement('canvas');
    albedo.width = S;
    albedo.height = S;
    const aCtx = albedo.getContext('2d')!;

    const heightC = document.createElement('canvas');
    heightC.width = S;
    heightC.height = S;
    const hCtx = heightC.getContext('2d')!;

    const roughC = document.createElement('canvas');
    roughC.width = S;
    roughC.height = S;
    const rCtx = roughC.getContext('2d')!;

    const emissiveC = document.createElement('canvas');
    emissiveC.width = S;
    emissiveC.height = S;
    const eCtx = emissiveC.getContext('2d')!;

    aCtx.fillStyle = baseHex;
    aCtx.fillRect(0, 0, S, S);
    hCtx.fillStyle = 'rgb(180,180,180)';
    hCtx.fillRect(0, 0, S, S);
    rCtx.fillStyle = 'rgb(108,108,108)';
    rCtx.fillRect(0, 0, S, S);
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(0, 0, S, S);

    // Subtle brushed grain across panel plates
    for (let y = 0; y < S; y += 2) {
      const alpha = ((y * 17) % 10) * 0.008;
      aCtx.fillStyle = y % 4 === 0 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
      aCtx.fillRect(0, y, S, 1);
      const rv = 92 + ((y * 23) % 36);
      rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rCtx.fillRect(0, y, S, 1);
    }

    // Recessed beveled panel grid seams + chamfer highlights
    const rects: [number, number, number, number][] = [
      [4, 4, 120, 120],
      [132, 4, 120, 62],
      [132, 74, 120, 50],
      [4, 132, 82, 120],
      [94, 132, 158, 120],
    ];
    for (const [rx, ry, rw, rh] of rects) {
      aCtx.strokeStyle = 'rgba(0,0,0,0.48)';
      aCtx.lineWidth = 4;
      aCtx.strokeRect(rx, ry, rw, rh);
      aCtx.strokeStyle = 'rgba(255,255,255,0.14)';
      aCtx.lineWidth = 1.5;
      aCtx.strokeRect(rx + 2, ry + 2, rw - 4, rh - 4);

      hCtx.strokeStyle = 'rgb(42,42,42)';
      hCtx.lineWidth = 5;
      hCtx.strokeRect(rx, ry, rw, rh);

      rCtx.strokeStyle = 'rgb(210,210,210)'; // dirt/AO in seams is rougher
      rCtx.lineWidth = 5;
      rCtx.strokeRect(rx, ry, rw, rh);

      // Corner rivets
      const corners = [
        [rx + 9, ry + 9],
        [rx + rw - 9, ry + 9],
        [rx + 9, ry + rh - 9],
        [rx + rw - 9, ry + rh - 9],
      ];
      for (const [cx, cy] of corners) {
        aCtx.fillStyle = 'rgba(255,255,255,0.22)';
        aCtx.beginPath();
        aCtx.arc(cx, cy, 2.2, 0, Math.PI * 2);
        aCtx.fill();
        hCtx.fillStyle = 'rgb(245,245,245)';
        hCtx.beginPath();
        hCtx.arc(cx, cy, 2.4, 0, Math.PI * 2);
        hCtx.fill();
      }
    }

    // Crisp recessed glowing emissive circuit strips
    eCtx.fillStyle = accentHex;
    eCtx.fillRect(18, 22, 54, 4);
    eCtx.fillRect(148, 96, 84, 3);
    eCtx.fillRect(114, 224, 96, 4);
    eCtx.fillRect(20, 166, 4, 54);
    aCtx.fillStyle = accentHex;
    aCtx.fillRect(18, 22, 54, 4);
    aCtx.fillRect(148, 96, 84, 3);
    aCtx.fillRect(114, 224, 96, 4);
    aCtx.fillRect(20, 166, 4, 54);

    // Subtle edge-wear specular polish spots
    rCtx.fillStyle = 'rgba(40,40,40,0.45)';
    rCtx.fillRect(10, 10, 26, 4);
    rCtx.fillRect(140, 138, 40, 4);

    cached = {
      albedo,
      normal: buildNormalCanvas(heightC, 2.6),
      rough: roughC,
      emissive: emissiveC,
    };
    rawCanvasCache.set(key, cached);
  }
  return {
    map: wrapColorTex(cached.albedo, maxAnisotropy),
    normalMap: wrapDataTex(cached.normal, maxAnisotropy),
    roughnessMap: wrapDataTex(cached.rough, maxAnisotropy),
    emissiveMap: wrapColorTex(cached.emissive, maxAnisotropy),
  };
}

/**
 * Diagonal 2x2 carbon-fiber twill weave PBR set for splitters, wings, drones, and armor trim.
 */
export function makePbrCarbonMaps(maxAnisotropy = 4, repeat = 3): PbrSurfaceMaps {
  const key = 'carbon_twill';
  let cached = rawCanvasCache.get(key);
  if (!cached) {
    const S = 128;
    const albedo = document.createElement('canvas');
    albedo.width = S;
    albedo.height = S;
    const aCtx = albedo.getContext('2d')!;
    const heightC = document.createElement('canvas');
    heightC.width = S;
    heightC.height = S;
    const hCtx = heightC.getContext('2d')!;
    const roughC = document.createElement('canvas');
    roughC.width = S;
    roughC.height = S;
    const rCtx = roughC.getContext('2d')!;

    const cell = 8;
    for (let y = 0; y < S; y += cell) {
      for (let x = 0; x < S; x += cell) {
        const diag = ((x / cell + y / cell) % 4) < 2;
        aCtx.fillStyle = diag ? '#1b2029' : '#0f1318';
        aCtx.fillRect(x, y, cell, cell);
        aCtx.fillStyle = diag ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.22)';
        aCtx.fillRect(x, y + (diag ? 0 : 3), cell, 3);

        hCtx.fillStyle = diag ? 'rgb(205,205,205)' : 'rgb(115,115,115)';
        hCtx.fillRect(x, y, cell, cell);

        rCtx.fillStyle = diag ? 'rgb(88,88,88)' : 'rgb(164,164,164)';
        rCtx.fillRect(x, y, cell, cell);
      }
    }
    cached = { albedo, normal: buildNormalCanvas(heightC, 2.2), rough: roughC };
    rawCanvasCache.set(key, cached);
  }
  return {
    map: wrapColorTex(cached.albedo, maxAnisotropy, repeat),
    normalMap: wrapDataTex(cached.normal, maxAnisotropy, repeat),
    roughnessMap: wrapDataTex(cached.rough, maxAnisotropy, repeat),
  };
}

/**
 * Fine anisotropic brushed aluminum / titanium metal PBR set.
 */
export function makePbrBrushedMetalMaps(
  baseHex = '#cbd5e1',
  maxAnisotropy = 4,
): PbrSurfaceMaps {
  const key = `brushed_${baseHex}`;
  let cached = rawCanvasCache.get(key);
  if (!cached) {
    const S = 256;
    const albedo = document.createElement('canvas');
    albedo.width = S;
    albedo.height = S;
    const aCtx = albedo.getContext('2d')!;
    const heightC = document.createElement('canvas');
    heightC.width = S;
    heightC.height = S;
    const hCtx = heightC.getContext('2d')!;
    const roughC = document.createElement('canvas');
    roughC.width = S;
    roughC.height = S;
    const rCtx = roughC.getContext('2d')!;

    aCtx.fillStyle = baseHex;
    aCtx.fillRect(0, 0, S, S);
    hCtx.fillStyle = 'rgb(128,128,128)';
    hCtx.fillRect(0, 0, S, S);
    rCtx.fillStyle = 'rgb(74,74,74)';
    rCtx.fillRect(0, 0, S, S);

    for (let y = 0; y < S; y++) {
      const s = Math.sin(y * 1.7) * 0.5 + 0.5;
      const noise = ((y * 73) % 19) / 19;
      const lum = Math.round(108 + (s * 0.5 + noise * 0.5) * 42);
      hCtx.fillStyle = `rgb(${lum},${lum},${lum})`;
      hCtx.fillRect(0, y, S, 1);

      const rv = Math.round(52 + noise * 58);
      rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rCtx.fillRect(0, y, S, 1);

      aCtx.fillStyle = noise > 0.5 ? `rgba(255,255,255,${noise * 0.08})` : `rgba(0,0,0,${(1 - noise) * 0.07})`;
      aCtx.fillRect(0, y, S, 1);
    }
    cached = { albedo, normal: buildNormalCanvas(heightC, 1.5), rough: roughC };
    rawCanvasCache.set(key, cached);
  }
  return {
    map: wrapColorTex(cached.albedo, maxAnisotropy),
    normalMap: wrapDataTex(cached.normal, maxAnisotropy),
    roughnessMap: wrapDataTex(cached.rough, maxAnisotropy),
  };
}

/**
 * Fine automotive metallic-flake clearcoat roughness micro-map.
 */
export function makePbrCarPaintRoughnessMap(maxAnisotropy = 4): THREE.CanvasTexture {
  const key = 'car_paint_flake_rough';
  let cached = rawCanvasCache.get(key);
  if (!cached) {
    const S = 128;
    const roughC = document.createElement('canvas');
    roughC.width = S;
    roughC.height = S;
    const rCtx = roughC.getContext('2d')!;
    const img = rCtx.createImageData(S, S);
    for (let i = 0; i < S * S; i++) {
      const flake = ((i * 2654435761) >>> 24) / 255;
      const v = Math.round(28 + flake * 34); // crisp glossy flake micro-sparkle (0.11..0.24)
      img.data[i * 4] = v;
      img.data[i * 4 + 1] = v;
      img.data[i * 4 + 2] = v;
      img.data[i * 4 + 3] = 255;
    }
    rCtx.putImageData(img, 0, 0);
    cached = { rough: roughC };
    rawCanvasCache.set(key, cached);
  }
  return wrapDataTex(cached.rough, maxAnisotropy, 4);
}

/**
 * Procedural swirled planetary / gas-giant / ocean-world PBR map set
 * with continental height normal, ocean-vs-land roughness contrast, and
 * glowing aurora / city / magma vein emissive map.
 */
export function makePbrPlanetMaps(
  baseHex = '#1e3a8a',
  bandHex = '#38bdf8',
  emissiveHex = '#fde68a',
  maxAnisotropy = 4,
): PbrEmissiveMaps {
  const key = `planet_${baseHex}_${bandHex}_${emissiveHex}`;
  let cached = rawCanvasCache.get(key);
  if (!cached) {
    const S = 256;
    const albedo = document.createElement('canvas');
    albedo.width = S;
    albedo.height = S;
    const aCtx = albedo.getContext('2d')!;
    const heightC = document.createElement('canvas');
    heightC.width = S;
    heightC.height = S;
    const hCtx = heightC.getContext('2d')!;
    const roughC = document.createElement('canvas');
    roughC.width = S;
    roughC.height = S;
    const rCtx = roughC.getContext('2d')!;
    const emissiveC = document.createElement('canvas');
    emissiveC.width = S;
    emissiveC.height = S;
    const eCtx = emissiveC.getContext('2d')!;

    const cBase = new THREE.Color(baseHex);
    const cBand = new THREE.Color(bandHex);
    const cEm = new THREE.Color(emissiveHex);

    const aImg = aCtx.createImageData(S, S);
    const hImg = hCtx.createImageData(S, S);
    const rImg = rCtx.createImageData(S, S);
    const eImg = eCtx.createImageData(S, S);

    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const u = (x / S) * Math.PI * 2;
        const v = (y / S) * Math.PI;
        const swirl = Math.sin(u * 2.0 + Math.sin(v * 5.0) * 1.4) * 0.4;
        const n1 = Math.sin(v * 7.0 + swirl * 2.2) * 0.5 + 0.5;
        const n2 = Math.cos(u * 4.0 - v * 6.0) * Math.sin(u * 3.0 + v * 4.0) * 0.5 + 0.5;
        const hVal = Math.max(0, Math.min(1, n1 * 0.62 + n2 * 0.38));

        const col = cBase.clone().lerp(cBand, hVal);
        const i = (y * S + x) * 4;
        aImg.data[i] = Math.round(col.r * 255);
        aImg.data[i + 1] = Math.round(col.g * 255);
        aImg.data[i + 2] = Math.round(col.b * 255);
        aImg.data[i + 3] = 255;

        const hv = Math.round(hVal * 255);
        hImg.data[i] = hv;
        hImg.data[i + 1] = hv;
        hImg.data[i + 2] = hv;
        hImg.data[i + 3] = 255;

        // Smooth oceans / dense gas bands vs rougher land ridges
        const rv = hVal > 0.55 ? Math.round(170 + (hVal - 0.55) * 160) : Math.round(48 + hVal * 90);
        rImg.data[i] = rv;
        rImg.data[i + 1] = rv;
        rImg.data[i + 2] = rv;
        rImg.data[i + 3] = 255;

        // Subtle glowing fissures / cloud-city ridges
        const vein = hVal > 0.78 && Math.sin(u * 14.0 + v * 9.0) > 0.45 ? (hVal - 0.78) * 3.8 : 0;
        eImg.data[i] = Math.round(Math.min(1, vein) * cEm.r * 255);
        eImg.data[i + 1] = Math.round(Math.min(1, vein) * cEm.g * 255);
        eImg.data[i + 2] = Math.round(Math.min(1, vein) * cEm.b * 255);
        eImg.data[i + 3] = 255;
      }
    }
    aCtx.putImageData(aImg, 0, 0);
    hCtx.putImageData(hImg, 0, 0);
    rCtx.putImageData(rImg, 0, 0);
    eCtx.putImageData(eImg, 0, 0);

    cached = {
      albedo,
      normal: buildNormalCanvas(heightC, 2.8),
      rough: roughC,
      emissive: emissiveC,
    };
    rawCanvasCache.set(key, cached);
  }
  return {
    map: wrapColorTex(cached.albedo, maxAnisotropy),
    normalMap: wrapDataTex(cached.normal, maxAnisotropy),
    roughnessMap: wrapDataTex(cached.rough, maxAnisotropy),
    emissiveMap: wrapColorTex(cached.emissive, maxAnisotropy),
  };
}

/**
 * Weathered reflective diagonal hazard chevron board (rail/roadwork barricades).
 */
export function makeHazardChevronMaps(
  stripeColorA = '#dc2626',
  stripeColorB = '#f8fafc',
  maxAnisotropy = 4,
): PbrSurfaceMaps {
  const key = `hazard_chevron_${stripeColorA}_${stripeColorB}`;
  let cached = rawCanvasCache.get(key);
  if (!cached) {
    const W = 512;
    const H = 128;
    const albedo = document.createElement('canvas');
    albedo.width = W;
    albedo.height = H;
    const ctx = albedo.getContext('2d')!;

    ctx.fillStyle = stripeColorB;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = stripeColorA;
    const step = 64;
    for (let x = -H; x < W + H; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + step * 0.5, 0);
      ctx.lineTo(x + step * 0.5 - H * 0.65, H);
      ctx.lineTo(x - H * 0.65, H);
      ctx.closePath();
      ctx.fill();
    }

    // Subtle reflective micro-grid & weathering scuffs
    for (let i = 0; i < 160; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.08)';
      ctx.fillRect(Math.random() * W, Math.random() * H, 2 + Math.random() * 14, 1 + Math.random() * 3);
    }
    // Top/bottom metal trim edge shadows & rivets
    ctx.fillStyle = 'rgba(15,23,42,0.28)';
    ctx.fillRect(0, 0, W, 6);
    ctx.fillRect(0, H - 6, W, 6);

    const heightC = document.createElement('canvas');
    heightC.width = W;
    heightC.height = H;
    const hCtx = heightC.getContext('2d')!;
    hCtx.fillStyle = '#808080';
    hCtx.fillRect(0, 0, W, H);
    hCtx.fillStyle = '#c8c8c8';
    for (const rx of [28, W - 28, W * 0.5]) {
      for (const ry of [26, H - 26]) {
        hCtx.beginPath();
        hCtx.arc(rx, ry, 5, 0, Math.PI * 2);
        hCtx.fill();
      }
    }

    const roughC = document.createElement('canvas');
    roughC.width = W;
    roughC.height = H;
    const rCtx = roughC.getContext('2d')!;
    rCtx.fillStyle = '#525252';
    rCtx.fillRect(0, 0, W, H);
    rCtx.fillStyle = '#8c8c8c';
    for (let i = 0; i < 90; i++) {
      rCtx.fillRect(Math.random() * W, Math.random() * H, 6 + Math.random() * 20, 2 + Math.random() * 4);
    }

    cached = {
      albedo,
      normal: buildNormalCanvas(heightC, 1.8),
      rough: roughC,
    };
    rawCanvasCache.set(key, cached);
  }
  return {
    map: wrapColorTex(cached.albedo, maxAnisotropy),
    normalMap: wrapDataTex(cached.normal, maxAnisotropy),
    roughnessMap: wrapDataTex(cached.rough, maxAnisotropy),
  };
}

/**
 * Poured weathered concrete barrier PBR textures with formwork seams & road grime.
 */
export function makeConcreteJerseyMaps(maxAnisotropy = 4): PbrSurfaceMaps {
  const key = 'concrete_jersey_pbr';
  let cached = rawCanvasCache.get(key);
  if (!cached) {
    const S = 256;
    const albedo = document.createElement('canvas');
    albedo.width = S;
    albedo.height = S;
    const ctx = albedo.getContext('2d')!;
    const grad = ctx.createLinearGradient(0, 0, 0, S);
    grad.addColorStop(0, '#cbd5e1');
    grad.addColorStop(0.65, '#94a3b8');
    grad.addColorStop(1, '#57534e');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, S, S);

    const heightC = document.createElement('canvas');
    heightC.width = S;
    heightC.height = S;
    const hCtx = heightC.getContext('2d')!;
    hCtx.fillStyle = '#808080';
    hCtx.fillRect(0, 0, S, S);

    for (let i = 0; i < 1600; i++) {
      const x = Math.random() * S;
      const y = Math.random() * S;
      const sz = 1 + Math.random() * 3.5;
      const dark = Math.random() > 0.5;
      ctx.fillStyle = dark ? 'rgba(30,41,59,0.14)' : 'rgba(241,245,249,0.12)';
      ctx.fillRect(x, y, sz, sz);
      hCtx.fillStyle = dark ? '#646464' : '#9c9c9c';
      hCtx.fillRect(x, y, sz, sz);
    }
    // Vertical seam joints & tie holes
    ctx.fillStyle = 'rgba(15,23,42,0.3)';
    ctx.fillRect(S * 0.5 - 1, 0, 2, S);
    for (const [hx, hy] of [
      [S * 0.25, S * 0.45],
      [S * 0.75, S * 0.45],
    ]) {
      ctx.beginPath();
      ctx.arc(hx, hy, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    const roughC = document.createElement('canvas');
    roughC.width = S;
    roughC.height = S;
    const rCtx = roughC.getContext('2d')!;
    rCtx.fillStyle = '#d4d4d4';
    rCtx.fillRect(0, 0, S, S);
    cached = {
      albedo,
      normal: buildNormalCanvas(heightC, 1.8),
      rough: roughC,
    };
    rawCanvasCache.set(key, cached);
  }
  return {
    map: wrapColorTex(cached.albedo, maxAnisotropy),
    normalMap: wrapDataTex(cached.normal, maxAnisotropy),
    roughnessMap: wrapDataTex(cached.rough, maxAnisotropy),
  };
}

/**
 * Realistic wooden supply crate planks with diagonal bracing grain & nail heads.
 */
export function makeWoodenCrateMaps(maxAnisotropy = 4): PbrSurfaceMaps {
  const key = 'wooden_crate_pbr';
  let cached = rawCanvasCache.get(key);
  if (!cached) {
    const S = 256;
    const albedo = document.createElement('canvas');
    albedo.width = S;
    albedo.height = S;
    const ctx = albedo.getContext('2d')!;
    ctx.fillStyle = '#a16207';
    ctx.fillRect(0, 0, S, S);

    const heightC = document.createElement('canvas');
    heightC.width = S;
    heightC.height = S;
    const hCtx = heightC.getContext('2d')!;
    hCtx.fillStyle = '#707070';
    hCtx.fillRect(0, 0, S, S);

    // Horizontal planks
    const planks = 5;
    const ph = S / planks;
    for (let p = 0; p < planks; p++) {
      const y = p * ph;
      ctx.fillStyle = p % 2 === 0 ? '#92623a' : '#80522f';
      ctx.fillRect(0, y + 2, S, ph - 4);
      for (let g = 0; g < 18; g++) {
        ctx.fillStyle = g % 2 === 0 ? 'rgba(42,24,10,0.18)' : 'rgba(217,172,115,0.12)';
        ctx.fillRect(0, y + 3 + (g / 18) * (ph - 6), S, 1.5);
      }
      ctx.fillStyle = 'rgba(28,16,8,0.55)';
      ctx.fillRect(0, y, S, 2);
      hCtx.fillStyle = '#303030';
      hCtx.fillRect(0, y, S, 3);
    }
    // Outer frame + diagonal brace
    ctx.fillStyle = '#6f4221';
    ctx.fillRect(0, 0, S, 22);
    ctx.fillRect(0, S - 22, S, 22);
    ctx.fillRect(0, 0, 22, S);
    ctx.fillRect(S - 22, 0, 22, S);
    ctx.save();
    ctx.translate(S / 2, S / 2);
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-S * 0.65, -13, S * 1.3, 26);
    ctx.restore();

    hCtx.fillStyle = '#c8c8c8';
    hCtx.fillRect(0, 0, S, 22);
    hCtx.fillRect(0, S - 22, S, 22);
    hCtx.fillRect(0, 0, 22, S);
    hCtx.fillRect(S - 22, 0, 22, S);

    // Corner nails
    ctx.fillStyle = '#1e293b';
    for (const nx of [11, S - 11]) {
      for (const ny of [11, 34, S - 34, S - 11]) {
        ctx.beginPath();
        ctx.arc(nx, ny, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const roughC = document.createElement('canvas');
    roughC.width = S;
    roughC.height = S;
    const rCtx = roughC.getContext('2d')!;
    rCtx.fillStyle = '#c8c8c8';
    rCtx.fillRect(0, 0, S, S);
    cached = { albedo, normal: buildNormalCanvas(heightC, 2.2), rough: roughC };
    rawCanvasCache.set(key, cached);
  }
  return {
    map: wrapColorTex(cached.albedo, maxAnisotropy),
    normalMap: wrapDataTex(cached.normal, maxAnisotropy),
    roughnessMap: wrapDataTex(cached.rough, maxAnisotropy),
  };
}

/**
 * Expressive athletic character face albedo map (eyes, brows, nose shadow, lips, cheek warmth).
 */
export function makeCharacterFaceTexture(
  skinTone = '#d49a6a',
  browColor = '#27170d',
  eyeColor = '#1e3a8a',
  maxAnisotropy = 4,
): THREE.CanvasTexture {
  const key = `char_face_${skinTone}_${browColor}_${eyeColor}`;
  let cached = rawCanvasCache.get(key);
  if (!cached) {
    const W = 256;
    const H = 256;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d')!;

    ctx.fillStyle = skinTone;
    ctx.fillRect(0, 0, W, H);

    // Soft forehead/cheek shading for lifelike volume
    const cheekL = ctx.createRadialGradient(84, 146, 4, 84, 146, 36);
    cheekL.addColorStop(0, 'rgba(210,85,75,0.22)');
    cheekL.addColorStop(1, 'rgba(210,85,75,0)');
    ctx.fillStyle = cheekL;
    ctx.fillRect(42, 108, 84, 78);

    const cheekR = ctx.createRadialGradient(172, 146, 4, 172, 146, 36);
    cheekR.addColorStop(0, 'rgba(210,85,75,0.22)');
    cheekR.addColorStop(1, 'rgba(210,85,75,0)');
    ctx.fillStyle = cheekR;
    ctx.fillRect(130, 108, 84, 78);

    // Hairline / sideburn shade at top
    const shade = ctx.createLinearGradient(0, 0, 0, 68);
    shade.addColorStop(0, 'rgba(28,18,12,0.55)');
    shade.addColorStop(1, 'rgba(28,18,12,0)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, W, 68);

    // Expressive eyes
    const drawEye = (cx: number, cy: number) => {
      // Eyelid shadow
      ctx.fillStyle = 'rgba(72,38,22,0.26)';
      ctx.beginPath();
      ctx.ellipse(cx, cy - 3, 21, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      // Sclera
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.ellipse(cx, cy, 17, 10, 0, 0, Math.PI * 2);
      ctx.fill();
      // Iris
      ctx.fillStyle = eyeColor;
      ctx.beginPath();
      ctx.arc(cx, cy, 8.2, 0, Math.PI * 2);
      ctx.fill();
      // Pupil
      ctx.fillStyle = '#0b101d';
      ctx.beginPath();
      ctx.arc(cx, cy, 4.4, 0, Math.PI * 2);
      ctx.fill();
      // Crisp specular catchlight
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(cx + 3, cy - 2.8, 2.3, 0, Math.PI * 2);
      ctx.fill();
      // Upper lash line
      ctx.strokeStyle = '#1c120d';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.ellipse(cx, cy - 1, 18, 9.5, 0, Math.PI * 1.08, Math.PI * 1.92);
      ctx.stroke();
    };
    drawEye(96, 118);
    drawEye(160, 118);

    // Determined athletic eyebrows
    ctx.strokeStyle = browColor;
    ctx.lineWidth = 6.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(74, 96);
    ctx.quadraticCurveTo(96, 89, 115, 97);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(141, 97);
    ctx.quadraticCurveTo(160, 89, 182, 96);
    ctx.stroke();

    // Subtle nose bridge shadow
    ctx.fillStyle = 'rgba(110,60,36,0.22)';
    ctx.beginPath();
    ctx.ellipse(128, 152, 10, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Confident athletic grin/mouth
    ctx.strokeStyle = '#7f3f36';
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(106, 179);
    ctx.quadraticCurveTo(128, 189, 150, 179);
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(111, 180);
    ctx.quadraticCurveTo(128, 186, 145, 180);
    ctx.quadraticCurveTo(128, 182, 111, 180);
    ctx.fill();

    cached = { albedo: c, normal: c, rough: c };
    rawCanvasCache.set(key, cached);
  }
  const tex = wrapColorTex(cached.albedo, maxAnisotropy);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/**
 * Breathable athletic mesh jersey fabric with shoulder stripes & optional squad number.
 */
export function makeJerseyFabricMaps(
  primaryHex = '#1d4ed8',
  accentHex = '#facc15',
  numberText = '18',
  maxAnisotropy = 4,
): PbrSurfaceMaps {
  const key = `jersey_${primaryHex}_${accentHex}_${numberText}`;
  let cached = rawCanvasCache.get(key);
  if (!cached) {
    const S = 256;
    const albedo = document.createElement('canvas');
    albedo.width = S;
    albedo.height = S;
    const ctx = albedo.getContext('2d')!;
    ctx.fillStyle = primaryHex;
    ctx.fillRect(0, 0, S, S);

    // Athletic mesh micro-weave
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    for (let y = 0; y < S; y += 6) {
      for (let x = (y % 12 === 0 ? 0 : 3); x < S; x += 6) {
        ctx.fillRect(x, y, 2, 2);
      }
    }
    // Side & chest chevron accents
    ctx.fillStyle = accentHex;
    ctx.fillRect(0, 0, 18, S);
    ctx.fillRect(S - 18, 0, 18, S);
    ctx.fillRect(0, S - 24, S, 8);
    if (numberText) {
      ctx.fillStyle = '#f8fafc';
      ctx.font = '900 84px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(numberText, S / 2, S * 0.52);
    }

    const roughC = document.createElement('canvas');
    roughC.width = S;
    roughC.height = S;
    const rCtx = roughC.getContext('2d')!;
    rCtx.fillStyle = '#c2c2c2';
    rCtx.fillRect(0, 0, S, S);
    cached = { albedo, normal: buildNormalCanvas(roughC, 0.8), rough: roughC };
    rawCanvasCache.set(key, cached);
  }
  return {
    map: wrapColorTex(cached.albedo, maxAnisotropy),
    normalMap: wrapDataTex(cached.normal, maxAnisotropy),
    roughnessMap: wrapDataTex(cached.rough, maxAnisotropy),
  };
}

/**
 * Authentic 22-yard cricket clay pitch with wear marks & crisp white popping/bowling creases.
 */
export function makeCricketPitchMaps(maxAnisotropy = 4): PbrSurfaceMaps {
  const key = 'cricket_pitch_pbr';
  let cached = rawCanvasCache.get(key);
  if (!cached) {
    const W = 256;
    const H = 1024;
    const albedo = document.createElement('canvas');
    albedo.width = W;
    albedo.height = H;
    const ctx = albedo.getContext('2d')!;
    const grad = ctx.createLinearGradient(0, 0, W, 0);
    grad.addColorStop(0, '#c8b282');
    grad.addColorStop(0.2, '#dcc293');
    grad.addColorStop(0.5, '#e2cb9c');
    grad.addColorStop(0.8, '#d9bf8e');
    grad.addColorStop(1, '#c5ae7e');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    const heightC = document.createElement('canvas');
    heightC.width = W;
    heightC.height = H;
    const hCtx = heightC.getContext('2d')!;
    hCtx.fillStyle = '#808080';
    hCtx.fillRect(0, 0, W, H);

    // Rolled soil texture + grass tufts on edges + bowler footmark rough patches
    for (let i = 0; i < 2400; i++) {
      const x = Math.random() * W;
      const y = Math.random() * H;
      const isEdge = x < 24 || x > W - 24;
      ctx.fillStyle = isEdge
        ? 'rgba(65,125,52,0.22)'
        : i % 2 === 0
          ? 'rgba(130,98,55,0.14)'
          : 'rgba(248,238,210,0.14)';
      ctx.fillRect(x, y, 2 + Math.random() * 4, 2 + Math.random() * 8);
      hCtx.fillStyle = i % 2 === 0 ? '#6e6e6e' : '#949494';
      hCtx.fillRect(x, y, 3, 5);
    }
    // Good-length wear & rough scuff zones
    [H * 0.24, H * 0.76].forEach((py) => {
      const g = ctx.createRadialGradient(W / 2, py, 6, W / 2, py, 44);
      g.addColorStop(0, 'rgba(115,82,45,0.34)');
      g.addColorStop(1, 'rgba(115,82,45,0)');
      ctx.fillStyle = g;
      ctx.fillRect(W / 2 - 48, py - 48, 96, 96);
    });

    // Crisp white chalk creases at both ends
    ctx.fillStyle = '#f8fafc';
    for (const endY of [96, H - 96]) {
      const dir = endY < H / 2 ? 1 : -1;
      // Popping crease
      ctx.fillRect(10, endY + dir * 48, W - 20, 6);
      // Bowling crease
      ctx.fillRect(36, endY, W - 72, 5);
      // Return creases
      ctx.fillRect(36, endY - 12, 5, 66 * dir);
      ctx.fillRect(W - 41, endY - 12, 5, 66 * dir);
    }

    const roughC = document.createElement('canvas');
    roughC.width = W;
    roughC.height = H;
    const rCtx = roughC.getContext('2d')!;
    rCtx.fillStyle = '#dadada';
    rCtx.fillRect(0, 0, W, H);
    cached = { albedo, normal: buildNormalCanvas(heightC, 1.5), rough: roughC };
    rawCanvasCache.set(key, cached);
  }
  const map = wrapColorTex(cached.albedo, maxAnisotropy);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  return {
    map,
    normalMap: wrapDataTex(cached.normal, maxAnisotropy),
    roughnessMap: wrapDataTex(cached.rough, maxAnisotropy),
  };
}

/**
 * Radial mowed cricket stadium outfield with 30-yard fielding circle & grass texture.
 */
export function makeCricketOutfieldMaps(maxAnisotropy = 4): PbrSurfaceMaps {
  const key = 'cricket_outfield_pbr';
  let cached = rawCanvasCache.get(key);
  if (!cached) {
    const S = 1024;
    const albedo = document.createElement('canvas');
    albedo.width = S;
    albedo.height = S;
    const ctx = albedo.getContext('2d')!;
    ctx.fillStyle = '#1f6f36';
    ctx.fillRect(0, 0, S, S);

    // Classic mowed parallel pitch stripes
    const stripes = 22;
    const sw = S / stripes;
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#247f3d' : '#1b6330';
      ctx.fillRect(i * sw, 0, sw, S);
    }
    // Subtle concentric cross-mow shading
    const rad = ctx.createRadialGradient(S / 2, S / 2, S * 0.08, S / 2, S / 2, S * 0.5);
    rad.addColorStop(0, 'rgba(74,222,128,0.1)');
    rad.addColorStop(0.75, 'rgba(0,0,0,0)');
    rad.addColorStop(1, 'rgba(6,40,18,0.38)');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, S, S);

    // Subtle organic blade grain
    for (let i = 0; i < 6000; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(134,239,172,0.06)' : 'rgba(5,46,22,0.08)';
      ctx.fillRect(Math.random() * S, Math.random() * S, 2, 3);
    }

    // 30-yard fielding restriction circle (crisp white dashes)
    ctx.save();
    ctx.strokeStyle = 'rgba(248,250,252,0.82)';
    ctx.lineWidth = 4;
    ctx.setLineDash([14, 18]);
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, S * 0.23, 0, Math.PI * 2);
    ctx.stroke();
    // Boundary circle line
    ctx.setLineDash([]);
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, S * 0.435, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    const roughC = document.createElement('canvas');
    roughC.width = S;
    roughC.height = S;
    const rCtx = roughC.getContext('2d')!;
    rCtx.fillStyle = '#cfcfcf';
    rCtx.fillRect(0, 0, S, S);
    cached = { albedo, normal: buildNormalCanvas(roughC, 0.8), rough: roughC };
    rawCanvasCache.set(key, cached);
  }
  const map = wrapColorTex(cached.albedo, maxAnisotropy);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  return {
    map,
    normalMap: wrapDataTex(cached.normal, maxAnisotropy),
    roughnessMap: wrapDataTex(cached.rough, maxAnisotropy),
  };
}

/**
 * Stitched crimson leather cricket ball albedo/roughness/normal set.
 */
export function makeCricketLeatherBallMaps(maxAnisotropy = 4): PbrSurfaceMaps {
  const key = 'cricket_ball_leather';
  let cached = rawCanvasCache.get(key);
  if (!cached) {
    const W = 512;
    const H = 256;
    const albedo = document.createElement('canvas');
    albedo.width = W;
    albedo.height = H;
    const ctx = albedo.getContext('2d')!;
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#991b1b');
    grad.addColorStop(0.5, '#b91c1c');
    grad.addColorStop(1, '#7f1d1d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Subtle scuffed side leather wear
    for (let i = 0; i < 600; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(40,8,8,0.18)' : 'rgba(254,202,202,0.08)';
      ctx.fillRect(Math.random() * W, Math.random() * H * 0.45 + H * 0.52, 2 + Math.random() * 6, 1.5);
    }

    // Raised white seam stitching rows across equator
    const heightC = document.createElement('canvas');
    heightC.width = W;
    heightC.height = H;
    const hCtx = heightC.getContext('2d')!;
    hCtx.fillStyle = '#808080';
    hCtx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#450a0a';
    ctx.fillRect(0, H / 2 - 2, W, 4);
    for (let x = 0; x < W; x += 12) {
      for (const oy of [-11, -6, 6, 11]) {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(x, H / 2 + oy - 1.5, 6, 3);
        hCtx.fillStyle = '#ececec';
        hCtx.fillRect(x, H / 2 + oy - 1.5, 6, 3);
      }
    }

    const roughC = document.createElement('canvas');
    roughC.width = W;
    roughC.height = H;
    const rCtx = roughC.getContext('2d')!;
    rCtx.fillStyle = '#383838'; // shiny polished half
    rCtx.fillRect(0, 0, W, H * 0.5);
    rCtx.fillStyle = '#8a8a8a'; // slightly scuffed half
    rCtx.fillRect(0, H * 0.5, W, H * 0.5);
    cached = { albedo, normal: buildNormalCanvas(heightC, 2.4), rough: roughC };
    rawCanvasCache.set(key, cached);
  }
  return {
    map: wrapColorTex(cached.albedo, maxAnisotropy),
    normalMap: wrapDataTex(cached.normal, maxAnisotropy),
    roughnessMap: wrapDataTex(cached.rough, maxAnisotropy),
  };
}

/**
 * English willow cricket bat wood grain map.
 */
export function makeWillowWoodTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const key = 'english_willow_wood';
  let cached = rawCanvasCache.get(key);
  if (!cached) {
    const W = 256;
    const H = 256;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#edd8b0';
    ctx.fillRect(0, 0, W, H);
    for (let x = 0; x < W; x += 6) {
      ctx.fillStyle = x % 12 === 0 ? 'rgba(138,94,42,0.22)' : 'rgba(180,132,74,0.14)';
      ctx.fillRect(x, 0, 2, H);
    }
    // Red/navy pro bat brand chevron sticker area
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(W * 0.14, H * 0.25, W * 0.72, 22);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(W * 0.14, H * 0.34, W * 0.72, 16);
    cached = { albedo: c, normal: c, rough: c };
    rawCanvasCache.set(key, cached);
  }
  return wrapColorTex(cached.albedo, maxAnisotropy);
}

/**
 * High-density night-game stadium crowd canvas with team jerseys, concrete aisles & glowing camera flashes.
 */
export function makeStadiumCrowdTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const key = 'stadium_crowd_packed';
  let cached = rawCanvasCache.get(key);
  if (!cached) {
    const W = 1024;
    const H = 256;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, W, H);

    // Tiered seating rows
    const colors = ['#1d4ed8', '#38bdf8', '#facc15', '#ef4444', '#f8fafc', '#22c55e', '#f97316', '#334155', '#e2e8f0'];
    const rows = 14;
    const rh = H / rows;
    for (let r = 0; r < rows; r++) {
      // Concrete aisle step shade
      ctx.fillStyle = r % 2 === 0 ? '#111827' : '#1e293b';
      ctx.fillRect(0, r * rh, W, rh);
      for (let x = 0; x < W; x += 9) {
        // Leave vertical stairways
        if (x % 162 < 14) continue;
        if (Math.random() < 0.11) continue;
        const col = colors[(x * 7 + r * 13 + Math.floor(Math.random() * 5)) % colors.length];
        ctx.fillStyle = col;
        ctx.fillRect(x + 1, r * rh + rh * 0.36, 6.5, rh * 0.56);
        // Head dot
        ctx.fillStyle = Math.random() > 0.4 ? '#d49a6a' : '#8d5524';
        ctx.beginPath();
        ctx.arc(x + 4.2, r * rh + rh * 0.25, 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Glowing phone flash dots for live stadium energy
    ctx.fillStyle = 'rgba(255,255,235,0.85)';
    for (let i = 0; i < 42; i++) {
      ctx.beginPath();
      ctx.arc(Math.random() * W, Math.random() * H, 1.5 + Math.random() * 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
    cached = { albedo: c, normal: c, rough: c };
    rawCanvasCache.set(key, cached);
  }
  const tex = wrapColorTex(cached.albedo, maxAnisotropy);
  tex.repeat.set(5, 1);
  return tex;
}

/**
 * Crisp perimeter LED advertising board texture.
 */
export function makeAdBoardTexture(
  label: string,
  bgHex = '#0f172a',
  fgHex = '#38bdf8',
  maxAnisotropy = 4,
): THREE.CanvasTexture {
  const key = `ad_board_${label}_${bgHex}_${fgHex}`;
  let cached = rawCanvasCache.get(key);
  if (!cached) {
    const W = 512;
    const H = 64;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = fgHex;
    ctx.fillRect(0, 0, W, 4);
    ctx.fillRect(0, H - 4, W, 4);
    ctx.font = '900 30px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, W * 0.25, H * 0.52);
    ctx.fillText(label, W * 0.75, H * 0.52);
    cached = { albedo: c, normal: c, rough: c };
    rawCanvasCache.set(key, cached);
  }
  const tex = wrapColorTex(cached.albedo, maxAnisotropy);
  tex.repeat.set(8, 1);
  return tex;
}

/**
 * Create a live-updatable stadium Jumbotron canvas + texture.
 */
export function createStadiumScoreboardTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;

  const update = (data: {
    runs: number;
    wickets: number;
    over: number;
    ballsInOver: number;
    target?: number;
    banner: string;
  }) => {
    ctx.fillStyle = '#050814';
    ctx.fillRect(0, 0, 512, 256);
    // Border glow frame
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, 496, 240);

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(20, 20, 472, 48);
    ctx.fillStyle = '#facc15';
    ctx.font = '900 24px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(data.banner.toUpperCase(), 256, 52);

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 84px ui-monospace, monospace';
    ctx.fillText(`${data.runs}/${data.wickets}`, 190, 162);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '800 22px system-ui, -apple-system, sans-serif';
    ctx.fillText(`OVER ${data.over}.${data.ballsInOver}`, 395, 130);
    if (data.target) {
      ctx.fillStyle = '#34d399';
      ctx.fillText(`TGT ${data.target}`, 395, 170);
    }

    ctx.fillStyle = '#1e293b';
    ctx.fillRect(24, 198, 464, 38);
    ctx.fillStyle = '#38bdf8';
    ctx.font = '800 20px system-ui, -apple-system, sans-serif';
    ctx.fillText('CAMPUSLY SUPER OVER STADIUM · LIVE', 256, 224);
    texture.needsUpdate = true;
  };

  update({ runs: 0, wickets: 0, over: 0, ballsInOver: 0, banner: 'SUPER OVER LIVE' });
  return { texture, update };
}

/**
 * Elevated Japanese Shinkansen / Maglev Viaduct PBR surface maps:
 * architectural precast concrete deck, 3 gravel ballast rail beds,
 * concrete sleepers, brushed dual steel rails, cyan maglev induction strips,
 * and yellow tactile safety edges (replaces bare black & white road stripes!).
 */
export function makeBulletTrackViaductMaps(maxAnisotropy = 4): PbrSurfaceMaps {
  const S = 512;
  const albedo = document.createElement('canvas');
  albedo.width = S;
  albedo.height = S;
  const aCtx = albedo.getContext('2d')!;

  const heightC = document.createElement('canvas');
  heightC.width = S;
  heightC.height = S;
  const hCtx = heightC.getContext('2d')!;

  const roughC = document.createElement('canvas');
  roughC.width = S;
  roughC.height = S;
  const rCtx = roughC.getContext('2d')!;

  // Precast light-slate concrete deck base (bright enough to read cleanly at twilight!)
  aCtx.fillStyle = '#475569';
  aCtx.fillRect(0, 0, S, S);
  hCtx.fillStyle = 'rgb(120,120,120)';
  hCtx.fillRect(0, 0, S, S);
  rCtx.fillStyle = 'rgb(205,205,205)';
  rCtx.fillRect(0, 0, S, S);

  // Subtle concrete panel joints & mineral grain
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * S;
    const y = Math.random() * S;
    const lum = 60 + Math.floor(Math.random() * 38);
    aCtx.fillStyle = `rgb(${lum},${lum + 6},${lum + 14})`;
    aCtx.fillRect(x, y, 2, 2);
  }
  aCtx.strokeStyle = 'rgba(15,23,42,0.45)';
  hCtx.strokeStyle = 'rgb(70,70,70)';
  for (let y = 0; y < S; y += 128) {
    aCtx.lineWidth = 3;
    aCtx.beginPath();
    aCtx.moveTo(0, y);
    aCtx.lineTo(S, y);
    aCtx.stroke();
    hCtx.lineWidth = 4;
    hCtx.beginPath();
    hCtx.moveTo(0, y);
    hCtx.lineTo(S, y);
    hCtx.stroke();
  }

  // Side yellow tactile concrete aprons
  aCtx.fillStyle = '#f59e0b';
  aCtx.fillRect(8, 0, 14, S);
  aCtx.fillRect(S - 22, 0, 14, S);
  aCtx.fillStyle = '#1e293b';
  aCtx.fillRect(22, 0, 6, S);
  aCtx.fillRect(S - 28, 0, 6, S);

  // 3 high-speed Shinkansen/Maglev rail corridors
  const trackCount = 3;
  const usableW = S - 76;
  const laneW = usableW / trackCount;
  for (let t = 0; t < trackCount; t++) {
    const cx = 38 + (t + 0.5) * laneW;
    const bedW = laneW * 0.78;
    // Crushed warm-gray granite ballast bed
    aCtx.fillStyle = '#334155';
    aCtx.fillRect(cx - bedW * 0.5, 0, bedW, S);
    for (let g = 0; g < 1800; g++) {
      const gx = cx - bedW * 0.5 + Math.random() * bedW;
      const gy = Math.random() * S;
      const gv = 52 + Math.floor(Math.random() * 62);
      aCtx.fillStyle = `rgb(${gv},${gv + 3},${gv + 8})`;
      aCtx.fillRect(gx, gy, 3, 2);
      const hv = 100 + Math.floor(Math.random() * 85);
      hCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
      hCtx.fillRect(gx, gy, 3, 2);
    }

    // Concrete railway sleepers/ties
    for (let y = 12; y < S; y += 32) {
      aCtx.fillStyle = '#64748b';
      aCtx.fillRect(cx - bedW * 0.42, y, bedW * 0.84, 11);
      aCtx.fillStyle = 'rgba(15,23,42,0.5)';
      aCtx.fillRect(cx - bedW * 0.42, y + 11, bedW * 0.84, 3);
      hCtx.fillStyle = 'rgb(190,190,190)';
      hCtx.fillRect(cx - bedW * 0.42, y, bedW * 0.84, 11);
      rCtx.fillStyle = 'rgb(215,215,215)';
      rCtx.fillRect(cx - bedW * 0.42, y, bedW * 0.84, 11);
    }

    // Subtle glowing cyan maglev induction strip down center of each bed
    aCtx.fillStyle = '#0891b2';
    aCtx.fillRect(cx - 5, 0, 10, S);
    aCtx.fillStyle = '#67e8f9';
    aCtx.fillRect(cx - 2, 0, 4, S);
    rCtx.fillStyle = 'rgb(45,45,45)';
    rCtx.fillRect(cx - 5, 0, 10, S);

    // Twin brushed steel running rails
    const railOff = bedW * 0.27;
    [-railOff, railOff].forEach((ro) => {
      aCtx.fillStyle = '#94a3b8';
      aCtx.fillRect(cx + ro - 5, 0, 10, S);
      aCtx.fillStyle = '#e2e8f0';
      aCtx.fillRect(cx + ro - 2, 0, 4, S);
      hCtx.fillStyle = 'rgb(245,245,245)';
      hCtx.fillRect(cx + ro - 4, 0, 8, S);
      rCtx.fillStyle = 'rgb(35,35,35)'; // specular steel gleam
      rCtx.fillRect(cx + ro - 4, 0, 8, S);
    });
  }

  // Painted concrete walkways between tracks
  for (let t = 1; t < trackCount; t++) {
    const wx = 38 + t * laneW;
    aCtx.fillStyle = '#64748b';
    aCtx.fillRect(wx - 7, 0, 14, S);
    aCtx.fillStyle = '#0ea5e9';
    for (let y = 8; y < S; y += 64) {
      aCtx.fillRect(wx - 2, y, 4, 30);
    }
  }

  const map = new THREE.CanvasTexture(albedo);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughC);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = maxAnisotropy;

  const normalMap = heightCanvasToNormalTexture(heightC, 2.4, maxAnisotropy);
  return { map, normalMap, roughnessMap };
}

/**
 * Formula 1 / Grand Prix Circuit PBR asphalt with red-and-white rumble curbs,
 * dark rubberized racing groove, and subtle runoff borders.
 */
export function makeGrandPrixTrackMaps(maxAnisotropy = 4): PbrSurfaceMaps {
  const S = 512;
  const albedo = document.createElement('canvas');
  albedo.width = S;
  albedo.height = S;
  const aCtx = albedo.getContext('2d')!;

  const heightC = document.createElement('canvas');
  heightC.width = S;
  heightC.height = S;
  const hCtx = heightC.getContext('2d')!;

  const roughC = document.createElement('canvas');
  roughC.width = S;
  roughC.height = S;
  const rCtx = roughC.getContext('2d')!;

  // Warm charcoal high-grip racing tarmac
  aCtx.fillStyle = '#2d333d';
  aCtx.fillRect(0, 0, S, S);
  hCtx.fillStyle = 'rgb(128,128,128)';
  hCtx.fillRect(0, 0, S, S);
  rCtx.fillStyle = 'rgb(200,200,200)';
  rCtx.fillRect(0, 0, S, S);

  for (let i = 0; i < 9500; i++) {
    const x = Math.random() * S;
    const y = Math.random() * S;
    const lum = 36 + Math.floor(Math.random() * 34);
    aCtx.fillStyle = `rgb(${lum},${lum + 3},${lum + 7})`;
    aCtx.fillRect(x, y, 2, 2);
    const hv = 100 + Math.floor(Math.random() * 68);
    hCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hCtx.fillRect(x, y, 2, 2);
  }

  // Subtle green Astroturf apron + red/white FIA rumble curbs
  aCtx.fillStyle = '#15803d';
  aCtx.fillRect(0, 0, 14, S);
  aCtx.fillRect(S - 14, 0, 14, S);

  const curbSeg = 64;
  for (let y = 0; y < S; y += curbSeg) {
    const isRed = Math.floor(y / curbSeg) % 2 === 0;
    aCtx.fillStyle = isRed ? '#dc2626' : '#f8fafc';
    aCtx.fillRect(14, y, 24, curbSeg);
    aCtx.fillRect(S - 38, y, 24, curbSeg);
    hCtx.fillStyle = isRed ? 'rgb(195,195,195)' : 'rgb(155,155,155)';
    hCtx.fillRect(14, y, 24, curbSeg);
    hCtx.fillRect(S - 38, y, 24, curbSeg);
    rCtx.fillStyle = 'rgb(155,155,155)';
    rCtx.fillRect(14, y, 24, curbSeg);
    rCtx.fillRect(S - 38, y, 24, curbSeg);
  }

  // Crisp track edge white lines
  aCtx.fillStyle = '#f1f5f9';
  aCtx.fillRect(42, 0, 6, S);
  aCtx.fillRect(S - 48, 0, 6, S);

  // Dark rubberized sweeping racing groove down center-left & center-right
  const g1 = aCtx.createLinearGradient(120, 0, 392, 0);
  g1.addColorStop(0, 'rgba(15,18,22,0)');
  g1.addColorStop(0.28, 'rgba(15,18,22,0.34)');
  g1.addColorStop(0.5, 'rgba(15,18,22,0.12)');
  g1.addColorStop(0.72, 'rgba(15,18,22,0.34)');
  g1.addColorStop(1, 'rgba(15,18,22,0)');
  aCtx.fillStyle = g1;
  aCtx.fillRect(120, 0, 272, S);

  const gr = rCtx.createLinearGradient(120, 0, 392, 0);
  gr.addColorStop(0, 'rgba(180,180,180,0)');
  gr.addColorStop(0.3, 'rgba(110,110,110,0.85)');
  gr.addColorStop(0.7, 'rgba(110,110,110,0.85)');
  gr.addColorStop(1, 'rgba(180,180,180,0)');
  rCtx.fillStyle = gr;
  rCtx.fillRect(120, 0, 272, S);

  // Subtle painted starting grid / sector chevron hints
  aCtx.fillStyle = 'rgba(248,250,252,0.28)';
  aCtx.fillRect(S * 0.5 - 2, 0, 4, 34);
  aCtx.fillRect(S * 0.5 - 2, 256, 4, 34);

  const map = new THREE.CanvasTexture(albedo);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughC);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = maxAnisotropy;

  const normalMap = heightCanvasToNormalTexture(heightC, 1.8, maxAnisotropy);
  return { map, normalMap, roughnessMap };
}

/**
 * Glowing Tokyo/metro night street grid carpet seen far below elevated viaducts.
 */
export function makeCityNightGridTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#070b18';
  ctx.fillRect(0, 0, S, S);

  // Glowing avenues & warm/cool city blocks
  for (let i = 0; i < 8; i++) {
    const p = i * 64;
    ctx.fillStyle = i % 2 === 0 ? '#1e293b' : '#172033';
    ctx.fillRect(p, 0, 10, S);
    ctx.fillRect(0, p, S, 10);
    // Streetlight amber/cyan bead trails
    for (let k = 6; k < S; k += 18) {
      ctx.fillStyle = (i + k) % 3 === 0 ? '#38bdf8' : '#fde68a';
      ctx.globalAlpha = 0.72;
      ctx.fillRect(p + 3, k, 3, 5);
      ctx.fillRect(k, p + 3, 5, 3);
    }
    ctx.globalAlpha = 1;
  }
  // Tiny window dots inside blocks
  for (let d = 0; d < 1200; d++) {
    const x = Math.random() * S;
    const y = Math.random() * S;
    const pal = ['#fde68a', '#38bdf8', '#f472b6', '#93c5fd', '#fed7aa'];
    ctx.fillStyle = pal[d % pal.length];
    ctx.globalAlpha = 0.25 + Math.random() * 0.55;
    ctx.fillRect(x, y, 2, 2);
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Varnished maple bowling lane with planks, oil sheen, rangefinder dots, and aiming arrows.
 */
export function makeBowlingLaneMaps(maxAnisotropy = 4): PbrSurfaceMaps {
  const S = 512;
  const albedo = document.createElement('canvas');
  albedo.width = S;
  albedo.height = S;
  const aCtx = albedo.getContext('2d')!;
  const roughC = document.createElement('canvas');
  roughC.width = S;
  roughC.height = S;
  const rCtx = roughC.getContext('2d')!;
  const heightC = document.createElement('canvas');
  heightC.width = S;
  heightC.height = S;
  const hCtx = heightC.getContext('2d')!;

  const boards = 32;
  const bw = S / boards;
  for (let b = 0; b < boards; b++) {
    const hue = 33 + (b % 3) * 3;
    const lum = 54 + Math.sin(b * 2.1) * 7 + (Math.random() - 0.5) * 4;
    aCtx.fillStyle = `hsl(${hue}, 62%, ${lum}%)`;
    aCtx.fillRect(b * bw, 0, bw + 0.5, S);
    aCtx.fillStyle = 'rgba(92,45,10,0.28)';
    aCtx.fillRect(b * bw, 0, 1.2, S);
    // Glossy oiled maple lane center
    const distC = Math.abs(b / boards - 0.5) * 2;
    const rv = Math.round(35 + distC * 55);
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(b * bw, 0, bw + 0.5, S);
    hCtx.fillStyle = 'rgb(138,138,138)';
    hCtx.fillRect(b * bw + 1, 0, bw - 1, S);
    hCtx.fillStyle = 'rgb(95,95,95)';
    hCtx.fillRect(b * bw, 0, 1.5, S);
  }

  // Approach foul line & dark aiming chevron arrows
  aCtx.fillStyle = '#0f172a';
  aCtx.fillRect(0, S - 42, S, 8);
  aCtx.fillStyle = '#451a03';
  const arrowXs = [0.22, 0.31, 0.4, 0.5, 0.6, 0.69, 0.78];
  arrowXs.forEach((nx, i) => {
    const ax = nx * S;
    const ay = S - 115 - Math.abs(i - 3) * 18;
    aCtx.beginPath();
    aCtx.moveTo(ax, ay - 20);
    aCtx.lineTo(ax - 7, ay + 12);
    aCtx.lineTo(ax + 7, ay + 12);
    aCtx.closePath();
    aCtx.fill();
    // Range dots near foul line
    aCtx.beginPath();
    aCtx.arc(ax, S - 65, 4, 0, Math.PI * 2);
    aCtx.fill();
  });

  const map = new THREE.CanvasTexture(albedo);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAnisotropy;
  const roughnessMap = new THREE.CanvasTexture(roughC);
  roughnessMap.anisotropy = maxAnisotropy;
  const normalMap = heightCanvasToNormalTexture(heightC, 1.2, maxAnisotropy);
  return { map, normalMap, roughnessMap };
}

/**
 * Warm Japanese cedar plank dojo wall texture for Blade Target & tavern settings.
 */
export function makeCedarDojoWallTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  const planks = 10;
  const ph = S / planks;
  for (let p = 0; p < planks; p++) {
    const shade = 44 + ((p * 7) % 16);
    ctx.fillStyle = `rgb(${shade + 48},${shade + 12},${Math.max(12, shade - 8)})`;
    ctx.fillRect(0, p * ph, S, ph);
    // Fine horizontal wood grain streaks
    ctx.fillStyle = 'rgba(25,12,4,0.16)';
    for (let g = 0; g < 18; g++) {
      ctx.fillRect(0, p * ph + Math.random() * ph, S, 1.2);
    }
    ctx.fillStyle = 'rgba(15,8,4,0.65)';
    ctx.fillRect(0, p * ph, S, 3);
  }
  // Vertical timber posts framing dojo panels
  ctx.fillStyle = '#29170c';
  ctx.fillRect(0, 0, 26, S);
  ctx.fillRect(S - 26, 0, 26, S);
  ctx.fillRect(S * 0.5 - 8, 0, 16, S);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Authentic cratered lunar basaltic regolith PBR maps.
 */
export function makeLunarRegolithMaps(maxAnisotropy = 4): PbrSurfaceMaps {
  const S = 512;
  const albedo = document.createElement('canvas');
  albedo.width = S;
  albedo.height = S;
  const aCtx = albedo.getContext('2d')!;
  const heightC = document.createElement('canvas');
  heightC.width = S;
  heightC.height = S;
  const hCtx = heightC.getContext('2d')!;
  const roughC = document.createElement('canvas');
  roughC.width = S;
  roughC.height = S;
  const rCtx = roughC.getContext('2d')!;

  aCtx.fillStyle = '#6b7280';
  aCtx.fillRect(0, 0, S, S);
  hCtx.fillStyle = 'rgb(128,128,128)';
  hCtx.fillRect(0, 0, S, S);
  rCtx.fillStyle = 'rgb(235,235,235)';
  rCtx.fillRect(0, 0, S, S);

  for (let i = 0; i < 8000; i++) {
    const x = Math.random() * S;
    const y = Math.random() * S;
    const v = 85 + Math.floor(Math.random() * 58);
    aCtx.fillStyle = `rgb(${v},${v},${v + 3})`;
    aCtx.fillRect(x, y, 2, 2);
  }
  for (let c = 0; c < 34; c++) {
    const cx = Math.random() * S;
    const cy = Math.random() * S;
    const r = 10 + Math.random() * 34;
    const ag = aCtx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r);
    ag.addColorStop(0, 'rgba(55,60,68,0.68)');
    ag.addColorStop(0.75, 'rgba(82,88,96,0.35)');
    ag.addColorStop(0.88, 'rgba(185,192,202,0.55)');
    ag.addColorStop(1, 'rgba(107,114,128,0)');
    aCtx.fillStyle = ag;
    aCtx.beginPath();
    aCtx.arc(cx, cy, r, 0, Math.PI * 2);
    aCtx.fill();

    const hg = hCtx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r);
    hg.addColorStop(0, 'rgb(45,45,45)');
    hg.addColorStop(0.78, 'rgb(85,85,85)');
    hg.addColorStop(0.9, 'rgb(225,225,225)');
    hg.addColorStop(1, 'rgba(128,128,128,0)');
    hCtx.fillStyle = hg;
    hCtx.beginPath();
    hCtx.arc(cx, cy, r, 0, Math.PI * 2);
    hCtx.fill();
  }

  const map = new THREE.CanvasTexture(albedo);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAnisotropy;
  const roughnessMap = new THREE.CanvasTexture(roughC);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = maxAnisotropy;
  const normalMap = heightCanvasToNormalTexture(heightC, 2.8, maxAnisotropy);
  return { map, normalMap, roughnessMap };
}

/**
 * Concentric Olympic/tournament archery target face texture.
 */
export function makeArcheryTargetTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  const rings: [number, string][] = [
    [250, '#f8fafc'],
    [200, '#0f172a'],
    [150, '#0284c7'],
    [100, '#dc2626'],
    [52, '#facc15'],
  ];
  ctx.fillStyle = '#d6c3a5';
  ctx.fillRect(0, 0, S, S);
  rings.forEach(([r, col]) => {
    ctx.beginPath();
    ctx.arc(256, 256, r, 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = 3;
    ctx.stroke();
  });
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(246, 256);
  ctx.lineTo(266, 256);
  ctx.moveTo(256, 246);
  ctx.lineTo(256, 266);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Vibrant retro-futuristic pinball cabinet backbox art & scoreboard display.
 */
export function makePinballBackglassTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 512, 256);
  g.addColorStop(0, '#1e1b4b');
  g.addColorStop(0.5, '#701a75');
  g.addColorStop(1, '#0f172a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 256);

  // Diagonal neon stripes
  ctx.fillStyle = 'rgba(56,189,248,0.22)';
  for (let i = -2; i < 8; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 90, 256);
    ctx.lineTo(i * 90 + 34, 256);
    ctx.lineTo(i * 90 + 140, 0);
    ctx.lineTo(i * 90 + 106, 0);
    ctx.closePath();
    ctx.fill();
  }
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 492, 236);

  ctx.textAlign = 'center';
  ctx.font = '900 58px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = '#38bdf8';
  ctx.fillText('HYPER PINBALL', 258, 118);
  ctx.fillStyle = '#fef08a';
  ctx.fillText('HYPER PINBALL', 254, 114);

  ctx.fillStyle = '#050814';
  ctx.fillRect(106, 152, 300, 62);
  ctx.strokeStyle = '#e879f9';
  ctx.lineWidth = 4;
  ctx.strokeRect(106, 152, 300, 62);
  ctx.fillStyle = '#f472b6';
  ctx.font = '900 30px ui-monospace, monospace';
  ctx.fillText('OVERDRIVE · 999K', 256, 194);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}


