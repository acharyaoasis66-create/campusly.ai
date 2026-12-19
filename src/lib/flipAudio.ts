let muted = false;
let sharedCtx: AudioContext | null = null;

export function isFlipMuted(): boolean {
  return muted;
}

export function setFlipMuted(next: boolean): void {
  muted = next;
}

export type FlipSfxKind =
  | 'tick'
  | 'pop'
  | 'win'
  | 'boom'
  | 'boo'
  | 'glitch'
  | 'flash'
  | 'fail'
  | 'coin'
  | 'jump'
  | 'slice'
  | 'stack'
  | 'crash'
  | 'drone'
  | 'nitro'
  | 'near_miss'
  | 'drift';

function getCtx(): AudioContext | null {
  if (muted || typeof window === 'undefined') return null;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return null;
  try {
    if (!sharedCtx || sharedCtx.state === 'closed') {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      sharedCtx = new Ctx();
    }
    if (sharedCtx.state === 'suspended') {
      void sharedCtx.resume().catch(() => {});
    }
    return sharedCtx;
  } catch {
    return null;
  }
}

let activeBuildupNodes: Array<{ stop?: () => void; disconnect?: () => void }> = [];
let lastScareProfile: HorrorScareProfile | null = null;

export type HorrorScareProfile =
  | 'banshee'
  | 'demon'
  | 'static_scream'
  | 'violin_shriek'
  | 'corridor_wail';

export type HorrorBuildupProfile = 'heartbeat' | 'waterphone' | 'static' | 'drone';

const ALL_SCARE_PROFILES: HorrorScareProfile[] = [
  'banshee',
  'demon',
  'static_scream',
  'violin_shriek',
  'corridor_wail',
];

const ALL_BUILDUP_PROFILES: HorrorBuildupProfile[] = [
  'heartbeat',
  'waterphone',
  'static',
  'drone',
];

export function pickRandomScareProfile(): HorrorScareProfile {
  const candidates = ALL_SCARE_PROFILES.filter((p) => p !== lastScareProfile);
  const picked = candidates[Math.floor(Math.random() * candidates.length)] || 'banshee';
  lastScareProfile = picked;
  return picked;
}

export function stopHorrorAudio(): void {
  const nodes = activeBuildupNodes;
  activeBuildupNodes = [];
  nodes.forEach((n) => {
    try {
      n.stop?.();
    } catch {
      // Ignore already stopped
    }
    try {
      n.disconnect?.();
    } catch {
      // Ignore
    }
  });
}

function makeDistortionCurve(drive: number): Float32Array<ArrayBuffer> {
  const n = 1024;
  const buffer = new ArrayBuffer(n * 4);
  const curve = new Float32Array(buffer);
  for (let i = 0; i < n; i += 1) {
    const x = (i * 2) / n - 1;
    curve[i] = ((Math.PI + drive) * x) / (Math.PI + drive * Math.abs(x));
  }
  return curve;
}

function createHorrorBus(ctx: AudioContext, masterGainLevel = 0.88): GainNode {
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.setValueAtTime(-16, ctx.currentTime);
  comp.knee.setValueAtTime(6, ctx.currentTime);
  comp.ratio.setValueAtTime(10, ctx.currentTime);
  comp.attack.setValueAtTime(0.002, ctx.currentTime);
  comp.release.setValueAtTime(0.16, ctx.currentTime);

  const master = ctx.createGain();
  master.gain.setValueAtTime(masterGainLevel, ctx.currentTime);
  master.connect(comp);
  comp.connect(ctx.destination);

  // Concrete corridor slapback echo so screams linger in space
  const delayL = ctx.createDelay(0.6);
  delayL.delayTime.setValueAtTime(0.115, ctx.currentTime);
  const delayR = ctx.createDelay(0.6);
  delayR.delayTime.setValueAtTime(0.185, ctx.currentTime);
  const fbL = ctx.createGain();
  fbL.gain.setValueAtTime(0.32, ctx.currentTime);
  const fbR = ctx.createGain();
  fbR.gain.setValueAtTime(0.28, ctx.currentTime);
  const wetLP = ctx.createBiquadFilter();
  wetLP.type = 'lowpass';
  wetLP.frequency.setValueAtTime(3400, ctx.currentTime);
  const wet = ctx.createGain();
  wet.gain.setValueAtTime(0.34, ctx.currentTime);

  master.connect(delayL);
  master.connect(delayR);
  delayL.connect(fbL);
  fbL.connect(delayR);
  delayR.connect(fbR);
  fbR.connect(delayL);
  delayL.connect(wetLP);
  delayR.connect(wetLP);
  wetLP.connect(wet);
  wet.connect(comp);

  return master;
}

function createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

/**
 * Adds a vocal-tract scream voice using dual detuned sawtooth oscillators + breath noise
 * driven through hard soft-clipping, triple vocal formants (F1/F2/F3), and 45–80Hz AM
 * roughness modulation (the acoustic roughness band that triggers the human fear reflex).
 */
function triggerFormantScream(
  ctx: AudioContext,
  bus: AudioNode,
  startAt: number,
  duration: number,
  opts: {
    baseFreq: number;
    endFreq: number;
    peakFreq?: number;
    roughHz: number;
    f1: number;
    f2: number;
    f3: number;
    drive: number;
    gain: number;
    panStart?: number;
    panEnd?: number;
  },
): void {
  const shaper = ctx.createWaveShaper();
  shaper.curve = makeDistortionCurve(opts.drive);
  shaper.oversample = '2x';

  const voiceSum = ctx.createGain();
  voiceSum.gain.setValueAtTime(1, startAt);

  // Two slightly detuned sawtooths emulate strained human vocal cords
  [1, 1.032, 1.995].forEach((mult, idx) => {
    const osc = ctx.createOscillator();
    osc.type = idx === 2 ? 'triangle' : 'sawtooth';
    osc.frequency.setValueAtTime(opts.baseFreq * mult, startAt);
    if (opts.peakFreq) {
      osc.frequency.exponentialRampToValueAtTime(opts.peakFreq * mult, startAt + duration * 0.16);
    }
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(45, opts.endFreq * mult),
      startAt + duration,
    );

    // Erratic panic vibrato / voice-crack jitter
    const vib = ctx.createOscillator();
    const vibGain = ctx.createGain();
    vib.type = 'sine';
    vib.frequency.setValueAtTime(11 + idx * 4.5, startAt);
    vibGain.gain.setValueAtTime(opts.baseFreq * (idx === 1 ? 0.08 : 0.05), startAt);
    vib.connect(vibGain);
    vibGain.connect(osc.frequency);
    vib.start(startAt);
    vib.stop(startAt + duration + 0.04);

    const oGain = ctx.createGain();
    oGain.gain.setValueAtTime(idx === 2 ? 0.25 : 0.52, startAt);
    osc.connect(oGain);
    oGain.connect(voiceSum);
    osc.start(startAt);
    osc.stop(startAt + duration + 0.04);
  });

  // Ripped vocal-fry / air-tearing breath component
  const breath = ctx.createBufferSource();
  breath.buffer = createNoiseBuffer(ctx, duration + 0.05);
  const bGain = ctx.createGain();
  bGain.gain.setValueAtTime(0.46, startAt);
  breath.connect(bGain);
  bGain.connect(voiceSum);
  breath.start(startAt);

  voiceSum.connect(shaper);

  // Triple formant filter bank simulating a wide-open terrified human scream
  const formantMix = ctx.createGain();
  formantMix.gain.setValueAtTime(1, startAt);
  [
    { freq: opts.f1, q: 3.4, g: 0.72 },
    { freq: opts.f2, q: 4.5, g: 0.85 },
    { freq: opts.f3, q: 3.8, g: 0.52 },
  ].forEach((fm) => {
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(fm.freq, startAt);
    bp.frequency.exponentialRampToValueAtTime(fm.freq * 1.18, startAt + duration * 0.28);
    bp.frequency.exponentialRampToValueAtTime(fm.freq * 0.82, startAt + duration);
    bp.Q.setValueAtTime(fm.q, startAt);
    const fg = ctx.createGain();
    fg.gain.setValueAtTime(fm.g, startAt);
    shaper.connect(bp);
    bp.connect(fg);
    fg.connect(formantMix);
  });

  // AM Roughness node — the exact 40–85Hz modulation that makes screams sound panicked
  const roughCarrier = ctx.createGain();
  roughCarrier.gain.setValueAtTime(0.65, startAt);
  const roughLfo = ctx.createOscillator();
  const roughDepth = ctx.createGain();
  roughLfo.type = 'triangle';
  roughLfo.frequency.setValueAtTime(opts.roughHz, startAt);
  roughLfo.frequency.linearRampToValueAtTime(opts.roughHz * 1.35, startAt + duration * 0.35);
  roughLfo.frequency.linearRampToValueAtTime(opts.roughHz * 0.7, startAt + duration);
  roughDepth.gain.setValueAtTime(0.38, startAt);
  roughLfo.connect(roughDepth);
  roughDepth.connect(roughCarrier.gain);
  roughLfo.start(startAt);
  roughLfo.stop(startAt + duration + 0.04);

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.001, startAt);
  env.gain.linearRampToValueAtTime(opts.gain, startAt + 0.018);
  env.gain.setValueAtTime(opts.gain * 0.92, startAt + duration * 0.42);
  env.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);

  formantMix.connect(roughCarrier);
  roughCarrier.connect(env);

  if (typeof ctx.createStereoPanner === 'function') {
    const pan = ctx.createStereoPanner();
    pan.pan.setValueAtTime(opts.panStart ?? -0.2, startAt);
    pan.pan.linearRampToValueAtTime(opts.panEnd ?? 0.2, startAt + duration);
    env.connect(pan);
    pan.connect(bus);
  } else {
    env.connect(bus);
  }
}

function triggerSubSlam(
  ctx: AudioContext,
  bus: AudioNode,
  startAt: number,
  gainLevel = 0.58,
  duration = 0.78,
): void {
  const sub = ctx.createOscillator();
  const g = ctx.createGain();
  sub.type = 'sawtooth';
  sub.frequency.setValueAtTime(148, startAt);
  sub.frequency.exponentialRampToValueAtTime(24, startAt + duration);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(340, startAt);
  lp.frequency.exponentialRampToValueAtTime(75, startAt + duration);
  g.gain.setValueAtTime(0.001, startAt);
  g.gain.linearRampToValueAtTime(gainLevel, startAt + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
  sub.connect(lp);
  lp.connect(g);
  g.connect(bus);
  sub.start(startAt);
  sub.stop(startAt + duration + 0.04);
}

export function playHorrorBuildup(profile?: HorrorBuildupProfile): void {
  const ctx = getCtx();
  if (!ctx) return;
  stopHorrorAudio();
  const chosen =
    profile || ALL_BUILDUP_PROFILES[Math.floor(Math.random() * ALL_BUILDUP_PROFILES.length)];

  try {
    const now = ctx.currentTime;
    const bus = createHorrorBus(ctx, 0.45);

    if (chosen === 'heartbeat') {
      // Accelerating heartbeat pulses building panic right before the scream hits
      const beats = [0, 0.42, 0.76, 1.05, 1.29, 1.48];
      beats.forEach((offset, i) => {
        [0, 0.12].forEach((subOff, dub) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(dub === 0 ? 78 + i * 3 : 62 + i * 2, now + offset + subOff);
          osc.frequency.exponentialRampToValueAtTime(26, now + offset + subOff + 0.14);
          gain.gain.setValueAtTime(0.001, now + offset + subOff);
          gain.gain.linearRampToValueAtTime(
            (dub === 0 ? 0.34 : 0.22) * (0.75 + i * 0.1),
            now + offset + subOff + 0.012,
          );
          gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + subOff + 0.18);
          osc.connect(gain);
          gain.connect(bus);
          osc.start(now + offset + subOff);
          osc.stop(now + offset + subOff + 0.2);
          activeBuildupNodes.push(osc);
        });
      });
    } else if (chosen === 'waterphone') {
      // Eerie metallic bowed waterphone cluster gliding upward
      [740, 784, 1046, 1480].forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const bp = ctx.createBiquadFilter();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(f, now);
        osc.frequency.exponentialRampToValueAtTime(
          f * (idx % 2 === 0 ? 1.19 : 0.91),
          now + 1.85,
        );
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(f * 1.4, now);
        bp.Q.setValueAtTime(14, now);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.11, now + 1.3);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 1.9);
        osc.connect(bp);
        bp.connect(g);
        g.connect(bus);
        osc.start(now);
        osc.stop(now + 1.95);
        activeBuildupNodes.push(osc);
      });
    } else if (chosen === 'static') {
      const staticSrc = ctx.createBufferSource();
      staticSrc.buffer = createNoiseBuffer(ctx, 2.0);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2400, now);
      bp.frequency.linearRampToValueAtTime(4200, now + 1.85);
      bp.Q.setValueAtTime(2.6, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.02, now);
      g.gain.linearRampToValueAtTime(0.24, now + 1.75);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 1.95);
      staticSrc.connect(bp);
      bp.connect(g);
      g.connect(bus);
      staticSrc.start(now);
      activeBuildupNodes.push(staticSrc);
    } else {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(58, now);
      osc.frequency.linearRampToValueAtTime(44, now + 1.8);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(160, now);
      lp.frequency.linearRampToValueAtTime(420, now + 1.6);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.24, now + 1.2);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.9);
      osc.connect(lp);
      lp.connect(gain);
      gain.connect(bus);
      osc.start(now);
      osc.stop(now + 1.95);
      activeBuildupNodes.push(osc);
    }
  } catch {
    return;
  }
}

export function playHorrorScare(profile?: HorrorScareProfile): HorrorScareProfile {
  const chosen = profile || pickRandomScareProfile();
  const ctx = getCtx();
  if (!ctx) return chosen;
  stopHorrorAudio();

  try {
    const now = ctx.currentTime;
    const bus = createHorrorBus(ctx, 0.9);

    if (chosen === 'banshee') {
      // Ear-splitting raw human shriek + layered panic overtone + physical slam
      triggerSubSlam(ctx, bus, now, 0.62, 0.92);
      triggerFormantScream(ctx, bus, now, 1.15, {
        baseFreq: 540,
        peakFreq: 1080,
        endFreq: 420,
        roughHz: 56,
        f1: 980,
        f2: 2650,
        f3: 3750,
        drive: 58,
        gain: 0.72,
        panStart: -0.4,
        panEnd: 0.45,
      });
      // Second frantic upper shriek offset 45ms for terrifying double-voice terror
      triggerFormantScream(ctx, bus, now + 0.045, 0.92, {
        baseFreq: 810,
        peakFreq: 1390,
        endFreq: 690,
        roughHz: 69,
        f1: 1180,
        f2: 3050,
        f3: 4100,
        drive: 70,
        gain: 0.46,
        panStart: 0.55,
        panEnd: -0.35,
      });
    } else if (chosen === 'demon') {
      // Brutal guttural throat roar shaking the chest + low demonic rasp
      triggerSubSlam(ctx, bus, now, 0.75, 1.15);
      triggerFormantScream(ctx, bus, now, 1.05, {
        baseFreq: 122,
        peakFreq: 185,
        endFreq: 64,
        roughHz: 46,
        f1: 420,
        f2: 1150,
        f3: 2350,
        drive: 110,
        gain: 0.85,
        panStart: -0.1,
        panEnd: 0.1,
      });
      triggerFormantScream(ctx, bus, now + 0.03, 0.85, {
        baseFreq: 260,
        peakFreq: 390,
        endFreq: 120,
        roughHz: 78,
        f1: 680,
        f2: 1850,
        f3: 2900,
        drive: 95,
        gain: 0.48,
        panStart: 0.35,
        panEnd: -0.35,
      });
    } else if (chosen === 'static_scream') {
      // Sudden harsh VHS burst snapping into a terrified shriek + sharp breath cut
      const burst = ctx.createBufferSource();
      burst.buffer = createNoiseBuffer(ctx, 0.24);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(1400, now);
      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0.45, now);
      bg.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      burst.connect(hp);
      hp.connect(bg);
      bg.connect(bus);
      burst.start(now);

      triggerSubSlam(ctx, bus, now, 0.6, 0.7);
      triggerFormantScream(ctx, bus, now + 0.02, 0.92, {
        baseFreq: 620,
        peakFreq: 1280,
        endFreq: 510,
        roughHz: 62,
        f1: 1050,
        f2: 2800,
        f3: 3950,
        drive: 82,
        gain: 0.68,
        panStart: -0.5,
        panEnd: 0.5,
      });
    } else if (chosen === 'violin_shriek') {
      // Classic Psycho / Insidious dissonant bowed string stabs + airy shriek
      triggerSubSlam(ctx, bus, now, 0.68, 0.95);
      const cluster = [1396.9, 1480.0, 2093.0, 2217.5];
      [0, 0.16, 0.31].forEach((offset, stab) => {
        cluster.forEach((freq) => {
          const osc = ctx.createOscillator();
          const sh = ctx.createWaveShaper();
          sh.curve = makeDistortionCurve(32);
          const bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.setValueAtTime(freq * (1 + stab * 0.06), now + offset);
          bp.Q.setValueAtTime(6.5, now + offset);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.001, now + offset);
          g.gain.linearRampToValueAtTime(stab === 0 ? 0.24 : 0.19, now + offset + 0.008);
          g.gain.exponentialRampToValueAtTime(0.0001, now + offset + (stab === 2 ? 0.75 : 0.2));
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(freq * (1 + stab * 0.06), now + offset);
          osc.connect(sh);
          sh.connect(bp);
          bp.connect(g);
          g.connect(bus);
          osc.start(now + offset);
          osc.stop(now + offset + 0.8);
        });
      });
      triggerFormantScream(ctx, bus, now + 0.06, 0.95, {
        baseFreq: 690,
        peakFreq: 1120,
        endFreq: 500,
        roughHz: 52,
        f1: 920,
        f2: 2450,
        f3: 3600,
        drive: 48,
        gain: 0.44,
      });
    } else {
      // corridor_wail: sudden distant cry whipping straight forward into a double shriek!
      triggerFormantScream(ctx, bus, now, 0.28, {
        baseFreq: 480,
        peakFreq: 760,
        endFreq: 880,
        roughHz: 48,
        f1: 860,
        f2: 2200,
        f3: 3100,
        drive: 36,
        gain: 0.34,
        panStart: -0.65,
        panEnd: 0,
      });
      triggerSubSlam(ctx, bus, now + 0.16, 0.74, 0.95);
      triggerFormantScream(ctx, bus, now + 0.16, 1.02, {
        baseFreq: 640,
        peakFreq: 1340,
        endFreq: 410,
        roughHz: 66,
        f1: 1100,
        f2: 2950,
        f3: 4050,
        drive: 86,
        gain: 0.82,
        panStart: 0.15,
        panEnd: -0.25,
      });
    }
  } catch {
    return chosen;
  }

  return chosen;
}

export function playFlipSfx(kind: FlipSfxKind, pitchBoost = 0): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;

    if (kind === 'tick') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(920, now);
      gain.gain.setValueAtTime(0.03, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.05);
    } else if (kind === 'pop') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(980, now + 0.08);
      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.12);
    } else if (kind === 'coin') {
      [987.77, 1318.51].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + i * 0.055);
        gain.gain.setValueAtTime(0.06, now + i * 0.055);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.055 + 0.16);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.055);
        osc.stop(now + i * 0.055 + 0.17);
      });
    } else if (kind === 'jump') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(580, now + 0.11);
      gain.gain.setValueAtTime(0.065, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.14);
    } else if (kind === 'stack') {
      const base = 320 * Math.pow(1.06, Math.min(18, pitchBoost));
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(base, now);
      osc.frequency.exponentialRampToValueAtTime(base * 1.18, now + 0.09);
      gain.gain.setValueAtTime(0.075, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.15);
    } else if (kind === 'slice') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(310, now);
      osc.frequency.exponentialRampToValueAtTime(140, now + 0.11);
      gain.gain.setValueAtTime(0.04, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.13);
    } else if (kind === 'flash') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(760, now);
      osc.frequency.exponentialRampToValueAtTime(1180, now + 0.09);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.17);
    } else if (kind === 'win') {
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + i * 0.055);
        gain.gain.setValueAtTime(0.065, now + i * 0.055);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.055 + 0.22);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.055);
        osc.stop(now + i * 0.055 + 0.24);
      });
    } else if (kind === 'fail') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(95, now + 0.28);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.32);
    } else if (kind === 'crash') {
      const sub = ctx.createOscillator();
      const sGain = ctx.createGain();
      sub.type = 'sawtooth';
      sub.frequency.setValueAtTime(140, now);
      sub.frequency.exponentialRampToValueAtTime(36, now + 0.32);
      sGain.gain.setValueAtTime(0.14, now);
      sGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);
      sub.connect(sGain);
      sGain.connect(ctx.destination);
      sub.start(now);
      sub.stop(now + 0.36);

      const noise = ctx.createBufferSource();
      noise.buffer = createNoiseBuffer(ctx, 0.22);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1400, now);
      filter.frequency.exponentialRampToValueAtTime(240, now + 0.22);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.12, now);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(ctx.destination);
      noise.start(now);
    } else if (kind === 'drone') {
      playHorrorBuildup();
      return;
    } else if (kind === 'boo') {
      playHorrorScare();
      return;
    } else if (kind === 'boom') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(115, now);
      osc.frequency.exponentialRampToValueAtTime(28, now + 0.45);
      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.48);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.5);
    } else if (kind === 'glitch') {
      [0, 0.06, 0.12].forEach((offset, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(i % 2 === 0 ? 180 : 620, now + offset);
        gain.gain.setValueAtTime(0.055, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.05);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + 0.055);
      });
    } else if (kind === 'nitro') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(110, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.42);
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(600, now);
      filter.frequency.exponentialRampToValueAtTime(2200, now + 0.45);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.56);

      const whoosh = ctx.createBufferSource();
      whoosh.buffer = createNoiseBuffer(ctx, 0.5);
      const wFilter = ctx.createBiquadFilter();
      wFilter.type = 'bandpass';
      wFilter.frequency.setValueAtTime(800, now);
      wFilter.frequency.exponentialRampToValueAtTime(3400, now + 0.45);
      const wGain = ctx.createGain();
      wGain.gain.setValueAtTime(0.08, now);
      wGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);
      whoosh.connect(wFilter);
      wFilter.connect(wGain);
      wGain.connect(ctx.destination);
      whoosh.start(now);
    } else if (kind === 'near_miss') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.exponentialRampToValueAtTime(260, now + 0.16);
      gain.gain.setValueAtTime(0.075, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.17);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.18);
    } else if (kind === 'drift') {
      const screech = ctx.createBufferSource();
      screech.buffer = createNoiseBuffer(ctx, 0.28);
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.setValueAtTime(2600, now);
      band.Q.setValueAtTime(5.5, now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.045, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
      screech.connect(band);
      band.connect(gain);
      gain.connect(ctx.destination);
      screech.start(now);
    }
  } catch {
    return;
  }
}
