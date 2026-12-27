/**
 * AmpDeck WebAudio synthesis & routing engine.
 * Signal chain:
 *   voiceBus -> preampGain -> 10 peaking EQ filters -> masterGain -> analyser -> soft limiter -> destination
 * Local <audio> element connects once via MediaElementAudioSourceNode into preampGain.
 */

import { ac } from '../../sound';
import {
  EQ_BANDS,
  clampDb,
  clampSeek,
  clampVolume,
  effectiveGain,
  limiterCurve,
  LIMIT_RANGE,
  midiToFreq,
  scheduleWindow,
  sliceDrums,
  sliceNotes,
  type ScheduledDrum,
  type ScheduledNote,
  type TrackSpec,
  type VoicePatch,
} from './engine';

export interface SynthAudioParams {
  volume: number;
  preamp: number;
  eq: readonly number[];
  eqEnabled: boolean;
  osMuted: boolean;
}

const SCHEDULER_INTERVAL_MS = 35;
const NOISE_DURATION_SEC = 1.5;
const FADE_SEC = 0.012;

const DTMF_TONES: Readonly<Record<string, readonly [number, number]>> = {
  '1': [697, 1209],
  '2': [697, 1336],
  '3': [697, 1477],
  '4': [770, 1209],
  '5': [770, 1336],
  '6': [770, 1477],
  '7': [852, 1209],
  '8': [852, 1336],
  '9': [852, 1477],
  '*': [941, 1209],
  '0': [941, 1336],
  '#': [941, 1477],
};

const DTMF_SEQUENCE = '02021228';
const V8BIS_FREQS = [980, 1180, 1650, 1850, 2400] as const;

export class AmpDeckSynth {
  public onEnded: (() => void) | null = null;

  private ctx: AudioContext | null = null;
  private voiceBus: GainNode | null = null;
  private sessionBus: GainNode | null = null;
  private preampGain: GainNode | null = null;
  private eqFilters: BiquadFilterNode[] = [];
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;
  private activeSources = new Set<AudioScheduledSourceNode>();

  private audioEl: HTMLAudioElement | null = null;
  private mediaSource: MediaElementAudioSourceNode | null = null;
  private currentLocalUrl = '';
  private trackedObjectUrls = new Set<string>();
  private pendingLocalSeekSec: number | null = null;

  private params: SynthAudioParams = {
    volume: 0.8,
    preamp: 0,
    eq: EQ_BANDS.map(() => 0),
    eqEnabled: true,
    osMuted: false,
  };

  private playing = false;
  private mode: 'synth' | 'local' = 'synth';
  private activeTrack: TrackSpec | null = null;
  private playStartAudioTime = 0;
  private playStartTrackSec = 0;
  private pausedTrackSec = 0;
  private scheduledUpToSec = 0;
  private schedulerTimer: number | null = null;
  private disposed = false;

  private readonly handleLocalEnded = (): void => {
    if (this.disposed || this.mode !== 'local') return;
    this.playing = false;
    this.pausedTrackSec = 0;
    this.updateMasterGain();
    this.onEnded?.();
  };

  private readonly handleLocalLoadedMetadata = (): void => {
    if (this.disposed || !this.audioEl) return;
    if (this.pendingLocalSeekSec !== null) {
      const target = this.pendingLocalSeekSec;
      this.pendingLocalSeekSec = null;
      try {
        this.audioEl.currentTime = Math.max(0, target);
      } catch {
        /* ignore seek before ready */
      }
    }
  };

  private ensureGraph(): AudioContext | null {
    if (this.disposed) return null;
    const context = ac();
    if (!context) return null;

    if (this.ctx === context && this.voiceBus && this.masterGain && this.analyser) {
      if (context.state === 'suspended') {
        void context.resume().catch(() => {});
      }
      return context;
    }

    this.ctx = context;

    const voiceBus = context.createGain();
    voiceBus.gain.value = 1;

    const preampGain = context.createGain();
    const filters: BiquadFilterNode[] = [];
    let prevNode: AudioNode = preampGain;

    for (let i = 0; i < EQ_BANDS.length; i++) {
      const filter = context.createBiquadFilter();
      filter.type = 'peaking';
      filter.frequency.value = EQ_BANDS[i];
      filter.Q.value = 1.4;
      filter.gain.value = this.params.eqEnabled ? clampDb(this.params.eq[i] ?? 0) : 0;
      prevNode.connect(filter);
      prevNode = filter;
      filters.push(filter);
    }

    const masterGain = context.createGain();
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.78;

    voiceBus.connect(preampGain);
    prevNode.connect(masterGain);
    masterGain.connect(analyser);
    // Ten boosted bands on a busy bar add up past full scale; round the peaks off.
    const trim = context.createGain();
    trim.gain.value = 1 / LIMIT_RANGE;
    const limiter = context.createWaveShaper();
    limiter.curve = limiterCurve();
    analyser.connect(trim);
    trim.connect(limiter);
    limiter.connect(context.destination);

    this.voiceBus = voiceBus;
    this.preampGain = preampGain;
    this.eqFilters = filters;
    this.masterGain = masterGain;
    this.analyser = analyser;

    this.noiseBuffer = this.buildNoiseBuffer(context);
    this.applyAudioParamsToNodes();

    if (context.state === 'suspended') {
      void context.resume().catch(() => {});
    }
    return context;
  }

  private buildNoiseBuffer(context: AudioContext): AudioBuffer {
    const length = Math.max(1, Math.floor(context.sampleRate * NOISE_DURATION_SEC));
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0);
    // Deterministic 32-bit LCG noise bed
    let rng = 0x6d2b79f5;
    for (let i = 0; i < length; i++) {
      rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
      data[i] = (rng / 0xffffffff) * 2 - 1;
    }
    return buffer;
  }

  private ensureSessionBus(): GainNode | null {
    const context = this.ensureGraph();
    if (!context || !this.voiceBus) return null;
    if (!this.sessionBus) {
      const bus = context.createGain();
      bus.gain.value = 1;
      bus.connect(this.voiceBus);
      this.sessionBus = bus;
    }
    return this.sessionBus;
  }

  private killSessionVoices(): void {
    const context = this.ctx;
    const bus = this.sessionBus;
    this.sessionBus = null;
    const now = context ? context.currentTime : 0;
    // A very short fade: cutting a waveform mid-swing is an audible click.
    if (bus && context) {
      try {
        bus.gain.cancelScheduledValues(now);
        bus.gain.setValueAtTime(1, now);
        bus.gain.linearRampToValueAtTime(0, now + FADE_SEC);
      } catch {
        /* ignore */
      }
      window.setTimeout(() => bus.disconnect(), 100);
    }

    for (const src of this.activeSources) {
      try {
        src.stop(now + FADE_SEC);
      } catch {
        /* already stopped */
      }
    }
    this.activeSources.clear();
  }

  private trackSource(src: AudioScheduledSourceNode, extraNodes?: AudioNode[]): void {
    this.activeSources.add(src);
    src.onended = () => {
      this.activeSources.delete(src);
      try {
        src.disconnect();
      } catch {
        /* ignore */
      }
      if (extraNodes) {
        for (let i = 0; i < extraNodes.length; i++) {
          try {
            extraNodes[i].disconnect();
          } catch {
            /* ignore */
          }
        }
      }
    };
  }

  private ensureAudioElement(context: AudioContext): HTMLAudioElement {
    if (!this.audioEl) {
      const el = document.createElement('audio');
      el.crossOrigin = 'anonymous';
      el.preload = 'auto';
      el.addEventListener('ended', this.handleLocalEnded);
      el.addEventListener('loadedmetadata', this.handleLocalLoadedMetadata);
      this.audioEl = el;
    }
    if (!this.mediaSource && this.preampGain) {
      this.mediaSource = context.createMediaElementSource(this.audioEl);
      this.mediaSource.connect(this.preampGain);
    }
    return this.audioEl;
  }

  // The last short slice must be topped up the moment the tab goes into the background.
  private readonly handleVisibility = (): void => this.scheduleTick(false);

  private clearScheduler(): void {
    document.removeEventListener('visibilitychange', this.handleVisibility);
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  private applyAudioParamsToNodes(): void {
    const context = this.ctx;
    if (!context) return;
    const now = context.currentTime;

    if (this.preampGain) {
      // The preamp is part of the equaliser, so "off" bypasses it too.
      const preampDb = this.params.eqEnabled ? clampDb(this.params.preamp) : 0;
      const preampLinear = Math.pow(10, preampDb / 20);
      this.preampGain.gain.setTargetAtTime(preampLinear, now, 0.012);
    }

    for (let i = 0; i < this.eqFilters.length; i++) {
      const targetDb = this.params.eqEnabled ? clampDb(this.params.eq[i] ?? 0) : 0;
      this.eqFilters[i].gain.setTargetAtTime(targetDb, now, 0.012);
    }

    this.updateMasterGain();
  }

  private updateMasterGain(): void {
    const context = this.ctx;
    if (!context || !this.masterGain) return;
    const now = context.currentTime;
    const target = effectiveGain(this.playing, this.params.osMuted, this.params.volume);
    const gain = this.masterGain.gain;
    const from = gain.value;
    // Drop a fade that is still queued, or it would override the new level.
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(from, now);
    if (target === 0) {
      gain.linearRampToValueAtTime(0, now + FADE_SEC);
    } else {
      gain.setTargetAtTime(target, now, FADE_SEC);
    }
  }

  public trackObjectUrl(objectUrl: string): void {
    if (objectUrl) {
      this.trackedObjectUrls.add(objectUrl);
    }
  }

  public setAudioParams(next: Partial<SynthAudioParams>): void {
    this.params = {
      volume: next.volume !== undefined ? clampVolume(next.volume) : this.params.volume,
      preamp: next.preamp !== undefined ? clampDb(next.preamp) : this.params.preamp,
      eq: next.eq !== undefined ? next.eq.map(clampDb) : this.params.eq,
      eqEnabled: next.eqEnabled !== undefined ? next.eqEnabled : this.params.eqEnabled,
      osMuted: next.osMuted !== undefined ? next.osMuted : this.params.osMuted,
    };
    this.applyAudioParamsToNodes();
  }

  public playBuiltIn(track: TrackSpec, startSec = 0): void {
    if (this.disposed) return;
    const context = this.ensureGraph();
    if (!context) return;

    this.clearScheduler();
    this.killSessionVoices();
    if (this.audioEl) {
      this.audioEl.pause();
    }

    const clampedStart = clampSeek(startSec, track.durationSec);
    if (clampedStart >= track.durationSec) {
      this.playing = false;
      this.pausedTrackSec = 0;
      this.updateMasterGain();
      this.onEnded?.();
      return;
    }

    this.mode = 'synth';
    this.activeTrack = track;
    this.playStartTrackSec = clampedStart;
    this.playStartAudioTime = context.currentTime;
    this.scheduledUpToSec = clampedStart;
    this.pausedTrackSec = clampedStart;
    this.playing = true;

    this.ensureSessionBus();
    this.updateMasterGain();

    this.scheduleTick(true);
    document.addEventListener('visibilitychange', this.handleVisibility);
    this.schedulerTimer = window.setInterval(() => {
      this.scheduleTick(false);
    }, SCHEDULER_INTERVAL_MS);
  }

  public playLocal(objectUrl: string, startSec = 0): void {
    if (this.disposed || !objectUrl) return;
    const context = this.ensureGraph();
    if (!context) return;

    this.clearScheduler();
    this.killSessionVoices();
    this.trackedObjectUrls.add(objectUrl);

    this.mode = 'local';
    this.activeTrack = null;
    this.playing = true;

    const el = this.ensureAudioElement(context);
    const seekTarget = Math.max(0, Number.isFinite(startSec) ? startSec : 0);

    if (this.currentLocalUrl !== objectUrl) {
      this.currentLocalUrl = objectUrl;
      this.pendingLocalSeekSec = seekTarget > 0 ? seekTarget : null;
      el.src = objectUrl;
      if (el.readyState >= 1 && seekTarget > 0) {
        try {
          el.currentTime = seekTarget;
          this.pendingLocalSeekSec = null;
        } catch {
          /* wait for loadedmetadata */
        }
      }
    } else {
      try {
        el.currentTime = seekTarget;
      } catch {
        this.pendingLocalSeekSec = seekTarget;
      }
    }

    this.updateMasterGain();
    void el.play().catch(() => {
      /* autoplay or decode guard */
    });
  }

  public pause(): void {
    if (this.disposed || !this.playing) return;
    this.pausedTrackSec = this.getCurrentTime();
    this.playing = false;
    this.clearScheduler();

    if (this.mode === 'synth') {
      this.killSessionVoices();
    } else if (this.audioEl) {
      this.audioEl.pause();
    }
    this.updateMasterGain();
  }

  public stop(): void {
    if (this.disposed) return;
    this.playing = false;
    this.pausedTrackSec = 0;
    this.playStartTrackSec = 0;
    this.scheduledUpToSec = 0;
    this.clearScheduler();
    this.killSessionVoices();

    if (this.audioEl) {
      this.audioEl.pause();
      try {
        this.audioEl.currentTime = 0;
      } catch {
        /* ignore */
      }
    }
    this.updateMasterGain();
  }

  public seek(sec: number): void {
    if (this.disposed) return;
    if (this.mode === 'local') {
      const el = this.audioEl;
      if (!el) return;
      const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : Math.max(0, sec);
      const target = clampSeek(sec, dur);
      this.pausedTrackSec = target;
      try {
        el.currentTime = target;
      } catch {
        this.pendingLocalSeekSec = target;
      }
      return;
    }

    const track = this.activeTrack;
    if (!track) return;
    const target = clampSeek(sec, track.durationSec);
    this.pausedTrackSec = target;

    if (this.playing && this.ctx) {
      this.killSessionVoices();
      this.ensureSessionBus();
      this.playStartTrackSec = target;
      this.playStartAudioTime = this.ctx.currentTime;
      this.scheduledUpToSec = target;
      this.scheduleTick(true);
    } else {
      this.playStartTrackSec = target;
      this.scheduledUpToSec = target;
    }
  }

  public getCurrentTime(): number {
    if (this.mode === 'local') {
      return this.audioEl ? this.audioEl.currentTime || 0 : this.pausedTrackSec;
    }
    const track = this.activeTrack;
    const dur = track ? track.durationSec : 0;
    if (this.playing && this.ctx && track) {
      const elapsed = this.ctx.currentTime - this.playStartAudioTime + this.playStartTrackSec;
      return clampSeek(elapsed, dur);
    }
    return clampSeek(this.pausedTrackSec, dur);
  }

  public isPlaying(): boolean {
    return this.playing;
  }

  public getFrequencyData(out: Uint8Array<ArrayBuffer>): void {
    if (!this.analyser || !this.playing || this.params.osMuted) {
      out.fill(0);
      return;
    }
    this.analyser.getByteFrequencyData(out);
  }

  public getTimeDomainData(out: Uint8Array<ArrayBuffer>): void {
    if (!this.analyser || !this.playing || this.params.osMuted) {
      out.fill(128);
      return;
    }
    this.analyser.getByteTimeDomainData(out);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.playing = false;
    this.clearScheduler();
    this.killSessionVoices();

    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.removeEventListener('ended', this.handleLocalEnded);
      this.audioEl.removeEventListener('loadedmetadata', this.handleLocalLoadedMetadata);
      this.audioEl.removeAttribute('src');
      this.audioEl.load();
      this.audioEl = null;
    }

    if (this.mediaSource) {
      try {
        this.mediaSource.disconnect();
      } catch {
        /* ignore */
      }
      this.mediaSource = null;
    }

    if (this.voiceBus) {
      try {
        this.voiceBus.disconnect();
      } catch {
        /* ignore */
      }
      this.voiceBus = null;
    }
    if (this.preampGain) {
      try {
        this.preampGain.disconnect();
      } catch {
        /* ignore */
      }
      this.preampGain = null;
    }
    for (let i = 0; i < this.eqFilters.length; i++) {
      try {
        this.eqFilters[i].disconnect();
      } catch {
        /* ignore */
      }
    }
    this.eqFilters = [];
    if (this.masterGain) {
      try {
        this.masterGain.disconnect();
      } catch {
        /* ignore */
      }
      this.masterGain = null;
    }
    if (this.analyser) {
      try {
        this.analyser.disconnect();
      } catch {
        /* ignore */
      }
      this.analyser = null;
    }

    for (const url of this.trackedObjectUrls) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        /* ignore */
      }
    }
    this.trackedObjectUrls.clear();
    this.onEnded = null;
    this.activeTrack = null;
    this.ctx = null;
  }

  // -------------------------------------------------------------------------
  // Lookahead scheduler
  // -------------------------------------------------------------------------

  private scheduleTick(isInitialSlice: boolean): void {
    if (this.disposed || !this.playing || this.mode !== 'synth') return;
    const context = this.ctx;
    const track = this.activeTrack;
    if (!context || !track) return;

    const elapsed = context.currentTime - this.playStartAudioTime + this.playStartTrackSec;
    if (elapsed >= track.durationSec) {
      this.playing = false;
      this.pausedTrackSec = 0;
      this.clearScheduler();
      this.killSessionVoices();
      this.updateMasterGain();
      this.onEnded?.();
      return;
    }

    const next = scheduleWindow(elapsed, this.scheduledUpToSec, track.durationSec, document.hidden);
    if (!next) return;

    const { from: fromSec, to: toSec } = next;
    this.scheduledUpToSec = toSec;

    if (track.isModem) {
      this.scheduleModemWindow(context, fromSec, toSec, isInitialSlice);
      return;
    }

    const notes = sliceNotes(track, fromSec, toSec);
    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      const when = Math.max(
        context.currentTime,
        this.playStartAudioTime + (n.timeSec - this.playStartTrackSec),
      );
      this.scheduleNote(context, n, track.patches[n.channel], when);
    }

    const drums = sliceDrums(track, fromSec, toSec);
    for (let i = 0; i < drums.length; i++) {
      const d = drums[i];
      const when = Math.max(
        context.currentTime,
        this.playStartAudioTime + (d.timeSec - this.playStartTrackSec),
      );
      this.scheduleDrum(context, d, when);
    }
  }

  private trackToAudioTime(context: AudioContext, trackSec: number): number {
    return Math.max(
      context.currentTime,
      this.playStartAudioTime + (trackSec - this.playStartTrackSec),
    );
  }

  // -------------------------------------------------------------------------
  // Melodic / Harmonic Synth Voice
  // -------------------------------------------------------------------------

  private scheduleNote(
    context: AudioContext,
    note: ScheduledNote,
    patch: VoicePatch,
    when: number,
  ): void {
    const bus = this.ensureSessionBus();
    if (!bus) return;

    const freq = midiToFreq(note.midi);
    const hasDual = (patch.detuneCents ?? 0) > 0;
    const hasVibrato = (patch.vibratoDepthCents ?? 0) > 0;

    const envGain = context.createGain();
    let voiceDest: AudioNode = envGain;
    const extraNodes: AudioNode[] = [envGain];

    if (patch.filterHz && patch.filterHz > 20) {
      const lpf = context.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.setValueAtTime(patch.filterHz, when);
      lpf.Q.setValueAtTime(patch.filterQ ?? 1.2, when);
      lpf.connect(envGain);
      voiceDest = lpf;
      extraNodes.push(lpf);
    }

    envGain.connect(bus);

    const osc1 = context.createOscillator();
    osc1.type = patch.waveform;
    osc1.frequency.setValueAtTime(freq, when);
    if (hasDual && patch.detuneCents) {
      osc1.detune.setValueAtTime(-patch.detuneCents * 0.5, when);
    }
    osc1.connect(voiceDest);

    let osc2: OscillatorNode | null = null;
    if (hasDual && patch.detuneCents) {
      osc2 = context.createOscillator();
      osc2.type = patch.waveform;
      osc2.frequency.setValueAtTime(freq, when);
      osc2.detune.setValueAtTime(patch.detuneCents * 0.5, when);
      osc2.connect(voiceDest);
    }

    let lfo: OscillatorNode | null = null;
    if (hasVibrato && patch.vibratoDepthCents) {
      lfo = context.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(patch.vibratoRateHz ?? 5.5, when);
      const lfoGain = context.createGain();
      const rampIn = Math.min(0.16, note.durationSec * 0.35);
      lfoGain.gain.setValueAtTime(0, when);
      lfoGain.gain.linearRampToValueAtTime(patch.vibratoDepthCents, when + rampIn);
      lfo.connect(lfoGain);
      lfoGain.connect(osc1.detune);
      if (osc2) {
        lfoGain.connect(osc2.detune);
      }
      extraNodes.push(lfoGain);
    }

    const peak = Math.max(0.0005, patch.gain * note.velocity * (hasDual ? 0.72 : 1));
    const sustain = Math.max(0.0002, peak * patch.sustainLevel);
    const atkSec = Math.max(0.002, patch.attackSec);
    const atkEnd = when + atkSec;
    const noteEnd = when + Math.max(0.025, note.durationSec);
    const decTau = Math.max(0.008, patch.decaySec / 3);
    const relTau = Math.max(0.006, patch.releaseSec / 3);
    const stopAt = noteEnd + Math.max(0.04, patch.releaseSec * 3.5);

    envGain.gain.setValueAtTime(0.0001, when);
    envGain.gain.linearRampToValueAtTime(peak, atkEnd);
    if (atkEnd < noteEnd) {
      envGain.gain.setTargetAtTime(sustain, atkEnd, decTau);
    }
    envGain.gain.setTargetAtTime(0.0001, noteEnd, relTau);

    this.trackSource(osc1, extraNodes);
    osc1.start(when);
    osc1.stop(stopAt);

    if (osc2) {
      this.trackSource(osc2);
      osc2.start(when);
      osc2.stop(stopAt);
    }

    if (lfo) {
      this.trackSource(lfo);
      lfo.start(when);
      lfo.stop(stopAt);
    }
  }

  // -------------------------------------------------------------------------
  // Pure WebAudio Drum Synthesizer (zero per-hit buffer allocation)
  // -------------------------------------------------------------------------

  private scheduleDrum(context: AudioContext, drum: ScheduledDrum, when: number): void {
    const bus = this.ensureSessionBus();
    if (!bus) return;
    const vel = Math.max(0.05, Math.min(1, drum.velocity));

    switch (drum.kind) {
      case 'kick': {
        const osc = context.createOscillator();
        const gain = context.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(140, when);
        osc.frequency.exponentialRampToValueAtTime(42, when + 0.12);
        gain.gain.setValueAtTime(0.001, when);
        gain.gain.linearRampToValueAtTime(0.75 * vel, when + 0.004);
        gain.gain.exponentialRampToValueAtTime(0.0008, when + 0.28);
        osc.connect(gain).connect(bus);
        this.trackSource(osc, [gain]);
        osc.start(when);
        osc.stop(when + 0.3);

        // Short attack click transient
        const clickOsc = context.createOscillator();
        const clickGain = context.createGain();
        clickOsc.type = 'triangle';
        clickOsc.frequency.setValueAtTime(880, when);
        clickOsc.frequency.exponentialRampToValueAtTime(170, when + 0.018);
        clickGain.gain.setValueAtTime(0.28 * vel, when);
        clickGain.gain.exponentialRampToValueAtTime(0.0008, when + 0.022);
        clickOsc.connect(clickGain).connect(bus);
        this.trackSource(clickOsc, [clickGain]);
        clickOsc.start(when);
        clickOsc.stop(when + 0.03);
        break;
      }

      case 'snare': {
        if (this.noiseBuffer) {
          const noise = context.createBufferSource();
          noise.buffer = this.noiseBuffer;
          const bp = context.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.setValueAtTime(1850, when);
          bp.Q.setValueAtTime(1.1, when);
          const nGain = context.createGain();
          nGain.gain.setValueAtTime(0.38 * vel, when);
          nGain.gain.exponentialRampToValueAtTime(0.0008, when + 0.16);
          noise.connect(bp).connect(nGain).connect(bus);
          this.trackSource(noise, [bp, nGain]);
          noise.start(when, 0, 0.18);
        }
        const body = context.createOscillator();
        const bGain = context.createGain();
        body.type = 'triangle';
        body.frequency.setValueAtTime(185, when);
        body.frequency.exponentialRampToValueAtTime(118, when + 0.08);
        bGain.gain.setValueAtTime(0.38 * vel, when);
        bGain.gain.exponentialRampToValueAtTime(0.0008, when + 0.11);
        body.connect(bGain).connect(bus);
        this.trackSource(body, [bGain]);
        body.start(when);
        body.stop(when + 0.12);
        break;
      }

      case 'hat': {
        if (!this.noiseBuffer) return;
        const noise = context.createBufferSource();
        noise.buffer = this.noiseBuffer;
        const hp = context.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.setValueAtTime(7000, when);
        const gain = context.createGain();
        gain.gain.setValueAtTime(0.22 * vel, when);
        gain.gain.exponentialRampToValueAtTime(0.0008, when + 0.055);
        noise.connect(hp).connect(gain).connect(bus);
        this.trackSource(noise, [hp, gain]);
        noise.start(when, 0.1, 0.07);
        break;
      }

      case 'openhat': {
        if (!this.noiseBuffer) return;
        const noise = context.createBufferSource();
        noise.buffer = this.noiseBuffer;
        const hp = context.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.setValueAtTime(6500, when);
        const gain = context.createGain();
        gain.gain.setValueAtTime(0.26 * vel, when);
        gain.gain.exponentialRampToValueAtTime(0.0008, when + 0.28);
        noise.connect(hp).connect(gain).connect(bus);
        this.trackSource(noise, [hp, gain]);
        noise.start(when, 0.2, 0.3);
        break;
      }

      case 'clap': {
        if (!this.noiseBuffer) return;
        const noise = context.createBufferSource();
        noise.buffer = this.noiseBuffer;
        const bp = context.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1400, when);
        bp.Q.setValueAtTime(1.5, when);
        const gain = context.createGain();
        const peak = 0.4 * vel;
        gain.gain.setValueAtTime(peak, when);
        gain.gain.exponentialRampToValueAtTime(0.02 * vel, when + 0.01);
        gain.gain.setValueAtTime(peak * 0.9, when + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.02 * vel, when + 0.022);
        gain.gain.setValueAtTime(peak * 0.95, when + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0008, when + 0.18);
        noise.connect(bp).connect(gain).connect(bus);
        this.trackSource(noise, [bp, gain]);
        noise.start(when, 0.35, 0.2);
        break;
      }

      case 'tom': {
        const startHz = drum.pitchHz ?? 130;
        const osc = context.createOscillator();
        const gain = context.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(startHz, when);
        osc.frequency.exponentialRampToValueAtTime(Math.max(45, startHz * 0.52), when + 0.18);
        gain.gain.setValueAtTime(0.46 * vel, when);
        gain.gain.exponentialRampToValueAtTime(0.0008, when + 0.22);
        osc.connect(gain).connect(bus);
        this.trackSource(osc, [gain]);
        osc.start(when);
        osc.stop(when + 0.24);
        break;
      }

      case 'crash': {
        if (!this.noiseBuffer) return;
        const noise = context.createBufferSource();
        noise.buffer = this.noiseBuffer;
        const hp = context.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.setValueAtTime(4500, when);
        const bp = context.createBiquadFilter();
        bp.type = 'peaking';
        bp.frequency.setValueAtTime(8200, when);
        bp.Q.setValueAtTime(2.0, when);
        bp.gain.setValueAtTime(6, when);
        const gain = context.createGain();
        gain.gain.setValueAtTime(0.3 * vel, when);
        gain.gain.exponentialRampToValueAtTime(0.0008, when + 0.78);
        noise.connect(hp).connect(bp).connect(gain).connect(bus);
        this.trackSource(noise, [hp, bp, gain]);
        noise.start(when, 0, 0.82);
        break;
      }

      case 'rim': {
        const osc = context.createOscillator();
        const gain = context.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(950, when);
        osc.frequency.exponentialRampToValueAtTime(520, when + 0.02);
        gain.gain.setValueAtTime(0.36 * vel, when);
        gain.gain.exponentialRampToValueAtTime(0.0008, when + 0.035);
        osc.connect(gain).connect(bus);
        this.trackSource(osc, [gain]);
        osc.start(when);
        osc.stop(when + 0.045);
        break;
      }
    }
  }

  // -------------------------------------------------------------------------
  // 56k Modem Handshake Synthesizer (0..18s)
  // -------------------------------------------------------------------------

  private scheduleDualTone(
    context: AudioContext,
    f1: number,
    f2: number,
    startSec: number,
    endSec: number,
    gainLevel: number,
  ): void {
    const bus = this.ensureSessionBus();
    if (!bus || endSec <= startSec) return;
    const when = this.trackToAudioTime(context, startSec);
    const dur = Math.max(0.02, endSec - startSec);
    const fade = Math.min(0.012, dur * 0.25);

    const g = context.createGain();
    g.gain.setValueAtTime(0.0005, when);
    g.gain.linearRampToValueAtTime(gainLevel, when + fade);
    g.gain.setValueAtTime(gainLevel, when + Math.max(fade, dur - fade));
    g.gain.linearRampToValueAtTime(0.0005, when + dur);
    g.connect(bus);

    const o1 = context.createOscillator();
    o1.type = 'sine';
    o1.frequency.setValueAtTime(f1, when);
    o1.connect(g);
    this.trackSource(o1, [g]);
    o1.start(when);
    o1.stop(when + dur + 0.02);

    if (f2 > 0) {
      const o2 = context.createOscillator();
      o2.type = 'sine';
      o2.frequency.setValueAtTime(f2, when);
      o2.connect(g);
      this.trackSource(o2);
      o2.start(when);
      o2.stop(when + dur + 0.02);
    }
  }

  private scheduleModemWindow(
    context: AudioContext,
    fromSec: number,
    toSec: number,
    isInitialSlice: boolean,
  ): void {
    const bus = this.ensureSessionBus();
    if (!bus) return;

    const startsInWindow = (t: number): boolean => t >= fromSec && t < toSec;
    const spansInitial = (start: number, end: number): boolean =>
      isInitialSlice && fromSec > start && fromSec < end;

    // 1) 0.0 - 1.5s: 350 + 440 Hz dial tone
    if (startsInWindow(0.0) || spansInitial(0.0, 1.48)) {
      this.scheduleDualTone(context, 350, 440, Math.max(0.0, fromSec), 1.48, 0.14);
    }

    // 2) 1.5 - 4.0s: 8 DTMF digits ('02021228'), 180 ms tone + 110 ms pause
    for (let i = 0; i < DTMF_SEQUENCE.length; i++) {
      const digitStart = 1.54 + i * 0.29;
      if (startsInWindow(digitStart)) {
        const pair = DTMF_TONES[DTMF_SEQUENCE[i]];
        if (pair) {
          this.scheduleDualTone(context, pair[0], pair[1], digitStart, digitStart + 0.18, 0.16);
        }
      }
    }

    // 3) 4.0 - 6.4s: 400 + 450 Hz pulsed ringback cadence
    const ringPulses: readonly [number, number][] = [
      [4.05, 4.82],
      [5.25, 6.02],
    ];
    for (let i = 0; i < ringPulses.length; i++) {
      const [rs, re] = ringPulses[i];
      if (startsInWindow(rs) || spansInitial(rs, re)) {
        this.scheduleDualTone(context, 400, 450, Math.max(rs, fromSec), re, 0.14);
      }
    }

    // 4) 6.4 - 9.0s: 2100 Hz ANSam carrier with 180-deg phase-reversal notches every 450 ms
    if (startsInWindow(6.4) || spansInitial(6.4, 8.98)) {
      const start = Math.max(6.4, fromSec);
      const end = 8.98;
      const when = this.trackToAudioTime(context, start);
      const dur = Math.max(0.03, end - start);

      const carrier = context.createOscillator();
      carrier.type = 'sine';
      carrier.frequency.setValueAtTime(2100, when);

      const sideband = context.createOscillator();
      sideband.type = 'sine';
      sideband.frequency.setValueAtTime(2085, when);

      const sideGain = context.createGain();
      sideGain.gain.value = 0.04;

      const env = context.createGain();
      env.gain.setValueAtTime(0.0005, when);
      env.gain.linearRampToValueAtTime(0.18, when + 0.015);

      // Brief V-notch phase-reversal dips every 450 ms starting at 6.85s
      for (let nt = 6.85; nt < 8.85; nt += 0.45) {
        if (nt >= start + 0.02 && nt <= end - 0.02) {
          const nw = this.trackToAudioTime(context, nt);
          env.gain.setValueAtTime(0.18, nw - 0.008);
          env.gain.linearRampToValueAtTime(0.012, nw);
          env.gain.linearRampToValueAtTime(0.18, nw + 0.01);
        }
      }
      env.gain.setValueAtTime(0.18, when + Math.max(0.02, dur - 0.015));
      env.gain.linearRampToValueAtTime(0.0005, when + dur);

      carrier.connect(env);
      sideband.connect(sideGain).connect(env);
      env.connect(bus);

      this.trackSource(carrier, [sideGain, env]);
      this.trackSource(sideband);
      carrier.start(when);
      carrier.stop(when + dur + 0.02);
      sideband.start(when);
      sideband.stop(when + dur + 0.02);
    }

    // 5) 9.0 - 12.4s: V.8bis / V.34 alternating FSK chirps & dual-tone warbles (~70 ms steps)
    const v8Start = 9.0;
    const v8End = 12.38;
    const stepSec = 0.07;
    const stepCount = Math.floor((v8End - v8Start) / stepSec);
    for (let s = 0; s < stepCount; s++) {
      const t = v8Start + s * stepSec;
      if (startsInWindow(t)) {
        const f1 = V8BIS_FREQS[(s * 3 + (s >> 2)) % V8BIS_FREQS.length];
        const f2 = V8BIS_FREQS[(s * 2 + 1) % V8BIS_FREQS.length];
        const level = s % 5 === 4 ? 0.17 : 0.13;
        this.scheduleDualTone(context, f1, f1 === f2 ? f2 * 0.75 : f2, t, t + stepSec * 0.94, level);
      }
    }

    // 6) 12.4 - 16.0s: V.90 line probing — "bing-bong-kshhhhh"
    for (let b = 0; b < 7; b++) {
      const bt = 12.42 + b * 0.2;
      if (startsInWindow(bt)) {
        const hi = b % 2 === 0 ? 2400 : 2100;
        const lo = b % 2 === 0 ? 1200 : 1500;
        this.scheduleDualTone(context, lo, hi, bt, bt + 0.17, 0.15);
      }
    }

    if ((startsInWindow(13.65) || spansInitial(13.65, 15.96)) && this.noiseBuffer) {
      const start = Math.max(13.65, fromSec);
      const end = 15.96;
      const when = this.trackToAudioTime(context, start);
      const dur = Math.max(0.05, end - start);

      const noise = context.createBufferSource();
      noise.buffer = this.noiseBuffer;
      noise.loop = true;

      const bp = context.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.setValueAtTime(1.1, when);
      bp.frequency.setValueAtTime(1600, when);
      bp.frequency.linearRampToValueAtTime(2200, when + dur * 0.45);
      bp.frequency.linearRampToValueAtTime(1350, when + dur);

      const lfo = context.createOscillator();
      lfo.type = 'square';
      lfo.frequency.setValueAtTime(14, when);
      const lfoGain = context.createGain();
      lfoGain.gain.value = 320;
      lfo.connect(lfoGain).connect(bp.frequency);

      const gain = context.createGain();
      gain.gain.setValueAtTime(0.001, when);
      gain.gain.linearRampToValueAtTime(0.28, when + 0.04);
      gain.gain.setValueAtTime(0.26, when + Math.max(0.05, dur - 0.14));
      gain.gain.linearRampToValueAtTime(0.0008, when + dur);

      noise.connect(bp).connect(gain).connect(bus);
      this.trackSource(noise, [bp, lfoGain, gain]);
      this.trackSource(lfo);

      noise.start(when);
      noise.stop(when + dur + 0.02);
      lfo.start(when);
      lfo.stop(when + dur + 0.02);
    }

    // 7) 16.0 - 18.0s: quiet settle + pleasant soft two-note connect chime (880 -> 1320 Hz)
    if (startsInWindow(16.38)) {
      this.scheduleDualTone(context, 880, 1760, 16.38, 16.72, 0.11);
    }
    if (startsInWindow(16.68)) {
      this.scheduleDualTone(context, 1320, 1980, 16.68, 17.65, 0.11);
    }
  }
}
