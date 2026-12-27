// Procedural IDE hard-drive sound synthesizer for Disk Tidy.
// Uses the shared AudioContext from ../../sound and pre-generates a single
// deterministic white-noise AudioBuffer so zero buffers are allocated per tick.
import { ac } from '../../sound';

const NOISE_BUFFER_SEC = 0.3;
const MIN_TICK_INTERVAL_SEC = 0.04; // <= 25 ticks/sec
const TICK_DURATION_SEC = 0.008;
const TICK_PEAK_GAIN = 0.045;
const MOTOR_FUNDAMENTAL_HZ = 92;
const MOTOR_OVERTONE_HZ = 184;
const MOTOR_TOTAL_GAIN = 0.013;
const MOTOR_FADE_IN_SEC = 0.12;
const MOTOR_FADE_OUT_SEC = 0.025;

export class HddSound {
  private noiseBuffer: AudioBuffer | null = null;
  private noiseCtx: AudioContext | null = null;
  private rng = 0x51a7c0de;
  private lastTickAt = -1;
  private muted = true;

  private motorRunning = false;
  private motorCtx: AudioContext | null = null;
  private motorOsc1: OscillatorNode | null = null;
  private motorOsc2: OscillatorNode | null = null;
  private motorFundamentalTrim: GainNode | null = null;
  private motorOvertoneTrim: GainNode | null = null;
  private motorGain: GainNode | null = null;
  private motorStopTimer: number | null = null;

  private completeCancels: Array<() => void> = [];

  private nextRand(): number {
    this.rng = (Math.imul(this.rng, 1664525) + 1013904223) >>> 0;
    return this.rng / 0xffffffff;
  }

  private ensureNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseCtx === ctx) {
      return this.noiseBuffer;
    }
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * NOISE_BUFFER_SEC));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const channel = buffer.getChannelData(0);
    let seed = 0x9e3779b9;
    for (let i = 0; i < sampleCount; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      channel[i] = (seed / 0xffffffff) * 2 - 1;
    }
    this.noiseBuffer = buffer;
    this.noiseCtx = ctx;
    return buffer;
  }

  private clearMotorStopTimer(): void {
    if (this.motorStopTimer !== null) {
      window.clearTimeout(this.motorStopTimer);
      this.motorStopTimer = null;
    }
  }

  private teardownMotorNow(): void {
    this.clearMotorStopTimer();
    const osc1 = this.motorOsc1;
    const osc2 = this.motorOsc2;
    const fundamentalTrim = this.motorFundamentalTrim;
    const overtoneTrim = this.motorOvertoneTrim;
    const gain = this.motorGain;
    this.motorOsc1 = null;
    this.motorOsc2 = null;
    this.motorFundamentalTrim = null;
    this.motorOvertoneTrim = null;
    this.motorGain = null;
    this.motorCtx = null;
    this.motorRunning = false;

    for (const node of [fundamentalTrim, overtoneTrim]) {
      if (!node) continue;
      try {
        node.disconnect();
      } catch {
        /* already disconnected */
      }
    }
    if (gain) {
      try {
        gain.gain.cancelScheduledValues(0);
        gain.gain.value = 0;
        gain.disconnect();
      } catch {
        /* already disconnected */
      }
    }
    for (const osc of [osc1, osc2]) {
      if (!osc) continue;
      try {
        osc.stop();
      } catch {
        /* already stopped */
      }
      try {
        osc.disconnect();
      } catch {
        /* already disconnected */
      }
    }
  }

  playTick(seekDist: number, totalClusters: number, muted = this.muted): void {
    this.muted = muted;
    if (muted) return;

    const ctx = ac();
    if (!ctx) return;

    const now = ctx.currentTime;
    if (this.lastTickAt >= 0 && now - this.lastTickAt < MIN_TICK_INTERVAL_SEC) {
      return;
    }
    this.lastTickAt = now;

    const buffer = this.ensureNoiseBuffer(ctx);
    const ratio = totalClusters > 0 ? Math.max(0, Math.min(1, seekDist / totalClusters)) : 0;
    const micro = (this.nextRand() - 0.5) * 140;
    const centerFreq = Math.max(400, 950 + ratio * 1400 + micro);
    const offset = this.nextRand() * (NOISE_BUFFER_SEC - 0.03);

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 3.6;
    filter.frequency.value = centerFreq;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(TICK_PEAK_GAIN, now + 0.0015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + TICK_DURATION_SEC);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    src.onended = () => {
      try {
        src.disconnect();
        filter.disconnect();
        gain.disconnect();
      } catch {
        /* already cleaned up */
      }
    };

    src.start(now, offset, TICK_DURATION_SEC + 0.004);
  }

  setMotorRunning(running: boolean, muted: boolean): void {
    this.muted = muted;

    if (!running || muted) {
      if (!this.motorRunning && !this.motorGain) return;
      this.motorRunning = false;
      const ctx = this.motorCtx ?? this.noiseCtx;
      const gain = this.motorGain;
      if (!ctx || !gain) {
        this.teardownMotorNow();
        return;
      }
      const now = ctx.currentTime;
      try {
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), now);
        gain.gain.linearRampToValueAtTime(0.0001, now + MOTOR_FADE_OUT_SEC);
      } catch {
        this.teardownMotorNow();
        return;
      }
      this.clearMotorStopTimer();
      this.motorStopTimer = window.setTimeout(() => {
        if (!this.motorRunning) {
          this.teardownMotorNow();
        }
      }, 40);
      return;
    }

    const ctx = ac();
    if (!ctx) return;

    this.clearMotorStopTimer();
    if (this.motorRunning && this.motorGain) {
      const now = ctx.currentTime;
      this.motorGain.gain.cancelScheduledValues(now);
      this.motorGain.gain.setValueAtTime(Math.max(0.0001, this.motorGain.gain.value), now);
      this.motorGain.gain.linearRampToValueAtTime(MOTOR_TOTAL_GAIN, now + MOTOR_FADE_IN_SEC);
      return;
    }

    this.teardownMotorNow();
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.value = MOTOR_FUNDAMENTAL_HZ;

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.value = MOTOR_OVERTONE_HZ;

    const overtoneTrim = ctx.createGain();
    overtoneTrim.gain.value = 0.28;

    const fundamentalTrim = ctx.createGain();
    fundamentalTrim.gain.value = 0.72;

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.linearRampToValueAtTime(MOTOR_TOTAL_GAIN, now + MOTOR_FADE_IN_SEC);

    osc1.connect(fundamentalTrim);
    osc2.connect(overtoneTrim);
    fundamentalTrim.connect(masterGain);
    overtoneTrim.connect(masterGain);
    masterGain.connect(ctx.destination);

    osc1.start(now);
    osc2.start(now);

    this.motorOsc1 = osc1;
    this.motorOsc2 = osc2;
    this.motorFundamentalTrim = fundamentalTrim;
    this.motorOvertoneTrim = overtoneTrim;
    this.motorGain = masterGain;
    this.motorCtx = ctx;
    this.motorRunning = true;
  }

  playComplete(muted: boolean): void {
    this.muted = muted;
    if (muted) return;

    const ctx = ac();
    if (!ctx) return;

    const now = ctx.currentTime;
    const notes: ReadonlyArray<{ at: number; freq: number; dur: number; type: OscillatorType; peak: number }> = [
      { at: 0, freq: 523.25, dur: 0.24, type: 'sine', peak: 0.04 },
      { at: 0.085, freq: 659.25, dur: 0.36, type: 'triangle', peak: 0.055 },
    ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = note.type;
      osc.frequency.value = note.freq;

      const startAt = now + note.at;
      gain.gain.setValueAtTime(0.0001, startAt);
      gain.gain.linearRampToValueAtTime(note.peak, startAt + 0.016);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + note.dur);

      osc.connect(gain);
      gain.connect(ctx.destination);

      const cancel = () => {
        try {
          gain.gain.cancelScheduledValues(0);
          gain.gain.value = 0;
          osc.stop();
        } catch {
          /* already stopped */
        }
        try {
          osc.disconnect();
          gain.disconnect();
        } catch {
          /* already disconnected */
        }
      };

      this.completeCancels.push(cancel);
      osc.onended = () => {
        const idx = this.completeCancels.indexOf(cancel);
        if (idx >= 0) this.completeCancels.splice(idx, 1);
        try {
          osc.disconnect();
          gain.disconnect();
        } catch {
          /* already disconnected */
        }
      };

      osc.start(startAt);
      osc.stop(startAt + note.dur + 0.03);
    }
  }

  dispose(): void {
    this.teardownMotorNow();
    const pending = this.completeCancels.splice(0, this.completeCancels.length);
    for (const cancel of pending) {
      cancel();
    }
    this.noiseBuffer = null;
    this.noiseCtx = null;
    this.lastTickAt = -1;
  }
}
