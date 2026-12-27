// Runtime-synthesized UI tones (DOMINIKOS-PLAN §5.8): we ship ZERO sound files — short,
// original WebAudio chimes only. One shared AudioContext, created lazily on a user gesture
// (mobile autoplay policy). Callers gate on prefs.muted; sound is opt-in (§11.3).
let ctx: AudioContext | null = null;
let noiseBuf: AudioBuffer | null = null;

export function ac(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!ctx) ctx = new Ctor();
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
  return ctx;
}

function sharedNoise(a: AudioContext): AudioBuffer {
  if (noiseBuf && noiseBuf.sampleRate === a.sampleRate) return noiseBuf;
  const len = Math.max(1, Math.floor(a.sampleRate * 1.0));
  const buf = a.createBuffer(1, len, a.sampleRate);
  const data = buf.getChannelData(0);
  let seed = 0x9e3779b9;
  for (let i = 0; i < len; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    data[i] = (seed / 0xffffffff) * 2 - 1;
  }
  noiseBuf = buf;
  return buf;
}

/** Low-level synth voice — exported so in-app games (Space Pinball) share the one AudioContext.
 *  Returns a cancel function so future-scheduled cues (Dialtone's ring/busy tails) can be
 *  silenced when their window deactivates (§8.4); most callers just ignore it. */
export function tone(at: number, freq: number, dur: number, gainPeak: number, type: OscillatorType = 'sine'): () => void {
  const a = ac();
  if (!a) return () => {};
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0, a.currentTime + at);
  gain.gain.linearRampToValueAtTime(gainPeak, a.currentTime + at + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + at + dur);
  osc.connect(gain).connect(a.destination);
  osc.start(a.currentTime + at);
  osc.stop(a.currentTime + at + dur + 0.05);
  return () => {
    try {
      gain.gain.cancelScheduledValues(0);
      gain.gain.value = 0;
      osc.stop();
      gain.disconnect();
    } catch {
      /* already stopped */
    }
  };
}

/** Frequency-gliding synth voice (jump arcs, bounces, impact thuds, whistle sweeps). */
export function sweep(
  at: number,
  fromFreq: number,
  toFreq: number,
  dur: number,
  gainPeak: number,
  type: OscillatorType = 'triangle',
): () => void {
  const a = ac();
  if (!a) return () => {};
  const t0 = a.currentTime + at;
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(Math.max(20, fromFreq), t0);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, toFreq), t0 + Math.max(0.01, dur));
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(gainPeak, t0 + Math.min(0.015, dur * 0.25));
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(a.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.04);
  return () => {
    try {
      gain.gain.cancelScheduledValues(0);
      gain.gain.value = 0;
      osc.stop();
      gain.disconnect();
    } catch {
      /* already stopped */
    }
  };
}

/** Short filtered noise burst (snow landing, ski scrape, fizz, crackle, boom) using one cached buffer. */
export function noise(
  at: number,
  dur: number,
  gainPeak: number,
  filterFreq = 1200,
  filterType: BiquadFilterType = 'bandpass',
  q = 1.2,
): () => void {
  const a = ac();
  if (!a) return () => {};
  const t0 = a.currentTime + at;
  const src = a.createBufferSource();
  src.buffer = sharedNoise(a);
  src.loop = true;
  const filter = a.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.setValueAtTime(filterFreq, t0);
  filter.Q.setValueAtTime(q, t0);
  const gain = a.createGain();
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(gainPeak, t0 + Math.min(0.018, dur * 0.25));
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(filter).connect(gain).connect(a.destination);
  src.start(t0, Math.random() * 0.5);
  src.stop(t0 + dur + 0.04);
  return () => {
    try {
      gain.gain.cancelScheduledValues(0);
      gain.gain.value = 0;
      src.stop();
      gain.disconnect();
    } catch {
      /* already stopped */
    }
  };
}

export interface NoiseBed {
  set: (freq: number, gain: number) => void;
  stop: () => void;
}

/** Continuous filtered noise bed (e.g. quiet alpine wind during ski flight). Call stop() on pause/mute/unmount. */
export function createNoiseBed(initialFreq = 420, q = 1.6): NoiseBed {
  const a = ac();
  if (!a) return { set: () => {}, stop: () => {} };
  const src = a.createBufferSource();
  src.buffer = sharedNoise(a);
  src.loop = true;
  const filter = a.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = initialFreq;
  filter.Q.value = q;
  const gain = a.createGain();
  gain.gain.value = 0.0001;
  src.connect(filter).connect(gain).connect(a.destination);
  src.start();
  let stopped = false;
  return {
    set(freq: number, g: number) {
      if (stopped) return;
      const now = a.currentTime;
      filter.frequency.setTargetAtTime(Math.max(60, Math.min(8000, freq)), now, 0.05);
      gain.gain.setTargetAtTime(Math.max(0.0001, g), now, 0.06);
    },
    stop() {
      if (stopped) return;
      stopped = true;
      try {
        gain.gain.cancelScheduledValues(0);
        gain.gain.value = 0;
        src.stop();
        gain.disconnect();
      } catch {
        /* already stopped */
      }
    },
  };
}

export const sound = {
  /** warm rising logon chime (original composition — nothing sampled) */
  logon(): void {
    tone(0.0, 392, 0.5, 0.12);
    tone(0.12, 523.25, 0.55, 0.12);
    tone(0.26, 659.25, 0.7, 0.11);
    tone(0.42, 783.99, 0.9, 0.09);
  },
  /** descending shutdown motif */
  shutdown(): void {
    tone(0.0, 659.25, 0.45, 0.11);
    tone(0.14, 523.25, 0.5, 0.1);
    tone(0.3, 392, 0.8, 0.09);
  },
  /** tiny UI click */
  click(): void {
    tone(0, 1400, 0.05, 0.05, 'square');
  },
  /** soft error ding */
  ding(): void {
    tone(0, 880, 0.28, 0.09);
    tone(0.04, 587.33, 0.3, 0.07);
  },
};
