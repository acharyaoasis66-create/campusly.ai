// Lightweight Web Audio API sound effects for Campus Arena (no external audio assets needed)

const MUTE_STORAGE_KEY = 'campusly_arena_muted_v1';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (isArenaMuted()) return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;

  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function isArenaMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setArenaMuted(muted: boolean): void {
  try {
    localStorage.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0');
  } catch {
    // Ignore storage quota issues
  }
}

function playTone(
  freq: number,
  durationSec: number,
  options?: {
    type?: OscillatorType;
    gain?: number;
    delaySec?: number;
    slideToFreq?: number;
  },
) {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + (options?.delaySec ?? 0);
  const osc = ctx.createOscillator();
  const gainNode = ctx.createGain();
  const peakGain = options?.gain ?? 0.08;

  osc.type = options?.type ?? 'sine';
  osc.frequency.setValueAtTime(freq, now);
  if (options?.slideToFreq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, options.slideToFreq), now + durationSec);
  }

  gainNode.gain.setValueAtTime(0.0001, now);
  gainNode.gain.linearRampToValueAtTime(peakGain, now + 0.012);
  gainNode.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gainNode);
  gainNode.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

export function playArenaPop(pitch: 'agree' | 'cap' | 'neutral' = 'neutral') {
  if (pitch === 'agree') {
    playTone(520, 0.085, { type: 'triangle', gain: 0.075, slideToFreq: 760 });
    return;
  }
  if (pitch === 'cap') {
    playTone(340, 0.09, { type: 'triangle', gain: 0.075, slideToFreq: 210 });
    return;
  }
  playTone(460, 0.07, { type: 'sine', gain: 0.06, slideToFreq: 560 });
}

// Pentatonic chord progression scaled by merged tile power (2..2048)
const PENTATONIC_HZ = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];

export function playMergeChord(tileValue: number) {
  const power = Math.max(1, Math.min(11, Math.round(Math.log2(Math.max(2, tileValue)))));
  const baseHz = PENTATONIC_HZ[(power - 1) % PENTATONIC_HZ.length];
  playTone(baseHz, 0.13, { type: 'triangle', gain: 0.07 });
  if (tileValue >= 64) {
    playTone(baseHz * 1.5, 0.14, { type: 'sine', gain: 0.045, delaySec: 0.03 });
  }
}

export function playStreakLevelUp(streak: number) {
  const boost = Math.min(8, Math.max(0, streak)) * 32;
  playTone(440 + boost, 0.09, { type: 'triangle', gain: 0.075 });
  playTone(587 + boost, 0.12, { type: 'sine', gain: 0.07, delaySec: 0.055 });
}

export function playWrongBuzz() {
  playTone(170, 0.14, { type: 'sawtooth', gain: 0.05, slideToFreq: 115 });
}

export function playDuelFlash() {
  playTone(880, 0.09, { type: 'sine', gain: 0.09, slideToFreq: 1175 });
}

export function playVictoryFanfare() {
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((hz, i) => {
    playTone(hz, i === notes.length - 1 ? 0.34 : 0.14, {
      type: 'triangle',
      gain: 0.08,
      delaySec: i * 0.085,
    });
  });
}
