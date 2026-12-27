/**
 * AmpDeck pure TypeScript engine: state machine, sequencer slicing, EQ/playlist math,
 * log-band FFT levels, peak caps, and modem spectrogram synthesizer.
 * ZERO DOM, ZERO React, ZERO WebAudio.
 */

import {
  MODEM_PHASES,
  TRACKS,
  TRACK_SUMMARIES,
  parseNoteMidi,
  type DrumKind,
  type ModemPhase,
  type ModemPhaseKind,
  type ScheduledDrum,
  type ScheduledNote,
  type TrackSection,
  type TrackSpec,
  type TrackSummary,
  type VoiceChannel,
  type VoicePatch,
} from './tracks';

export {
  MODEM_PHASES,
  TRACKS,
  TRACK_SUMMARIES,
  parseNoteMidi,
  type DrumKind,
  type ModemPhase,
  type ModemPhaseKind,
  type ScheduledDrum,
  type ScheduledNote,
  type TrackSection,
  type TrackSpec,
  type TrackSummary,
  type VoiceChannel,
  type VoicePatch,
};

export const EQ_BANDS = [60, 170, 310, 600, 1000, 3000, 6000, 12000, 14000, 16000] as const;
export const EQ_MIN_DB = -12;
export const EQ_MAX_DB = 12;
export const PEAK_FALL_RATE = 0.6; // normalized units per second
export const BAR_COUNT = 24;

export const SKINS = ['amber', 'blue', 'beige'] as const;
export type SkinId = (typeof SKINS)[number];

export const VISUAL_MODES = ['bars', 'scope', 'tunnel'] as const;
export type VisualMode = (typeof VISUAL_MODES)[number];

export const REPEAT_MODES = ['off', 'all', 'one'] as const;
export type RepeatMode = (typeof REPEAT_MODES)[number];

export const EQ_PRESET_NAMES = ['flat', 'bass', 'club', 'warm', 'bright'] as const;
export type EqPresetName = (typeof EQ_PRESET_NAMES)[number];

export const EQ_PRESETS: Record<
  EqPresetName,
  { readonly label: string; readonly preamp: number; readonly bands: readonly number[] }
> = {
  flat: { label: 'Flat', preamp: 0, bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  bass: { label: 'Bass', preamp: -2, bands: [6, 5, 4, 2, 0, 0, 0, 1, 2, 2] },
  club: { label: 'Club', preamp: -1, bands: [3, 4, 2, 0, -1, 1, 3, 4, 4, 3] },
  warm: { label: 'Warm', preamp: 0, bands: [3, 2, 1, 1, 0, -1, -2, -3, -4, -5] },
  bright: { label: 'Bright', preamp: -1, bands: [-2, -1, 0, 0, 1, 3, 4, 5, 6, 6] },
};

export interface LocalTrackEntry {
  readonly id: string;
  readonly title: string;
  readonly durationSec: number;
  readonly objectUrl: string;
  readonly isLocal: true;
}

export type PlaylistItem = TrackSummary | LocalTrackEntry;

export interface SavedDeckPrefs {
  readonly skin: SkinId;
  readonly volume: number;
  readonly preamp: number;
  readonly eq: number[];
  readonly eqEnabled: boolean;
  readonly visualMode: VisualMode;
  readonly trackIndex: number;
  readonly shuffle: boolean;
  readonly repeat: RepeatMode;
}

export interface DeckState {
  readonly trackIndex: number;
  readonly localTracks: LocalTrackEntry[];
  readonly skin: SkinId;
  readonly volume: number;
  readonly preamp: number;
  readonly eq: number[];
  readonly eqEnabled: boolean;
  readonly visualMode: VisualMode;
  readonly shuffle: boolean;
  readonly repeat: RepeatMode;
  readonly rng: number;
  readonly seeded: boolean;
  readonly history: number[];
}

export interface TrackHarmonyAnalysis {
  readonly inScaleRatio: number;
  readonly leadMinMidi: number;
  readonly leadMaxMidi: number;
  readonly leadRangeSemitones: number;
  readonly distinctBassPitches: number;
  readonly distinctSections: number;
  readonly fillCount: number;
  readonly noteCount: number;
  readonly drumCount: number;
}

const DEFAULT_SEED = 0x51a3c9e7;

/** Advance 32-bit LCG deterministically. */
function stepRng(rng: number): number {
  const next = (Math.imul(rng >>> 0, 1664525) + 1013904223) >>> 0;
  return next === 0 ? 1 : next;
}

function isOneOf<T extends string>(val: unknown, list: readonly T[]): val is T {
  return typeof val === 'string' && (list as readonly string[]).includes(val);
}

/** Convert MIDI note number to frequency in Hz (A4 = 69 = 440 Hz). */
export function midiToFreq(midi: number): number {
  if (!Number.isFinite(midi)) return 440;
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** Format elapsed or remaining seconds as MM:SS or -MM:SS. */
export function formatTime(sec: number, remaining = false, durationSec = 0): string {
  const safeSec = Number.isFinite(sec) && sec > 0 ? sec : 0;
  let displaySec: number;
  if (remaining) {
    const safeDur = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
    displaySec = Math.floor(Math.max(0, safeDur - safeSec));
  } else {
    displaySec = Math.floor(safeSec);
  }
  const mins = Math.floor(displaySec / 60);
  const secs = displaySec % 60;
  const mm = mins < 10 ? `0${mins}` : `${mins}`;
  const ss = secs < 10 ? `0${secs}` : `${secs}`;
  return remaining ? `-${mm}:${ss}` : `${mm}:${ss}`;
}

/** Clamp EQ / preamp dB value into [-12, 12]. */
export function clampDb(db: number): number {
  if (!Number.isFinite(db)) return 0;
  const clamped = Math.min(EQ_MAX_DB, Math.max(EQ_MIN_DB, db));
  return clamped === 0 ? 0 : clamped;
}

/** Clamp deck volume into [0, 1]. */
export function clampVolume(v: number): number {
  if (!Number.isFinite(v)) return 0;
  const clamped = Math.min(1, Math.max(0, v));
  return clamped === 0 ? 0 : clamped;
}

/** Clamp playback seek target into [0, durationSec]. */
export function clampSeek(timeSec: number, durationSec: number): number {
  const dur = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
  if (!Number.isFinite(timeSec) || timeSec <= 0) return 0;
  return timeSec >= dur ? dur : timeSec;
}

function lowerBoundTime<T extends { readonly timeSec: number }>(
  arr: readonly T[],
  targetSec: number,
): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (arr[mid].timeSec < targetSec) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

/** Return notes starting in half-open window [fromSec, toSec). */
export function sliceNotes(track: TrackSpec, fromSec: number, toSec: number): ScheduledNote[] {
  if (!Number.isFinite(fromSec) || !Number.isFinite(toSec) || toSec <= fromSec) {
    return [];
  }
  const out: ScheduledNote[] = [];
  const notes = track.notes;
  let i = lowerBoundTime(notes, fromSec);
  while (i < notes.length && notes[i].timeSec < toSec) {
    out.push(notes[i]);
    i++;
  }
  return out;
}

/** Return drum triggers in half-open window [fromSec, toSec). */
export function sliceDrums(track: TrackSpec, fromSec: number, toSec: number): ScheduledDrum[] {
  if (!Number.isFinite(fromSec) || !Number.isFinite(toSec) || toSec <= fromSec) {
    return [];
  }
  const out: ScheduledDrum[] = [];
  const drums = track.drums;
  let i = lowerBoundTime(drums, fromSec);
  while (i < drums.length && drums[i].timeSec < toSec) {
    out.push(drums[i]);
    i++;
  }
  return out;
}

/** Return the active 56k modem handshake phase at timeSec. */
export function modemPhaseAt(timeSec: number): ModemPhase {
  const t = Number.isFinite(timeSec) ? Math.max(0, timeSec) : 0;
  for (let i = 0; i < MODEM_PHASES.length; i++) {
    const p = MODEM_PHASES[i];
    if (t < p.endSec) {
      return p;
    }
  }
  return MODEM_PHASES[MODEM_PHASES.length - 1];
}

/**
 * Fill outBins with normalized [0..1] spectrogram magnitudes for the 56k modem handshake.
 * Zero heap allocations; safe on all inputs.
 */
export function modemSpectrumAt(timeSec: number, outBins: Float32Array): void {
  const len = outBins.length;
  if (len === 0) return;

  const t = Number.isFinite(timeSec) ? Math.max(0, Math.min(18, timeSec)) : 0;
  const phase = modemPhaseAt(t);
  const freqs = phase.freqs;
  const minHz = 120;
  const maxHz = 3800;
  const ratio = maxHz / minHz;

  // For ringback, pulse energy cleanly in 1.0s on / 1.4s off cadence
  const ringGate =
    phase.kind === 'ringback' ? (((t - phase.startSec) % 1.2) < 0.75 ? 1 : 0.15) : 1;

  for (let i = 0; i < len; i++) {
    const frac = len === 1 ? 0.5 : i / (len - 1);
    const binHz = minHz * Math.pow(ratio, frac);

    let peak = 0;
    if (phase.kind === 'dtmf' && freqs.length >= 4) {
      const digitIndex = Math.floor((t - phase.startSec) * 3.2);
      const lowF = freqs[digitIndex % 2];
      const highF = freqs[2 + (digitIndex % 3)];
      const d1 = Math.abs(binHz - lowF) / (lowF * 0.14);
      const d2 = Math.abs(binHz - highF) / (highF * 0.14);
      peak = Math.max(Math.exp(-d1 * d1), Math.exp(-d2 * d2)) * 0.92;
    } else if (phase.kind === 'v90') {
      // BroadbandQAM probing with animated carrier ripples
      const ripple = 0.5 + 0.5 * Math.sin(t * 17 + i * 0.9);
      const bandMask = binHz >= 450 && binHz <= 3400 ? 0.75 : 0.25;
      peak = bandMask * (0.45 + 0.4 * ripple);
    } else {
      for (let f = 0; f < freqs.length; f++) {
        const target = freqs[f];
        const w = phase.kind === 'v8bis' ? 0.18 : 0.12;
        const d = Math.abs(binHz - target) / (target * w);
        const contrib = Math.exp(-d * d) * (0.88 + 0.12 * Math.sin(t * 9 + f * 1.7));
        if (contrib > peak) peak = contrib;
      }
    }

    const noiseWave =
      0.5 + 0.5 * Math.sin(t * 31.7 + i * 7.13) * Math.cos(t * 19.3 - i * 3.7);
    const val = peak * ringGate + phase.noise * 0.55 * noiseWave;
    outBins[i] = val < 0 ? 0 : val > 1 ? 1 : val;
  }
}

/** Create a sanitized DeckState from optional saved preferences and optional RNG seed. */
export function createDeckState(saved?: Partial<SavedDeckPrefs>, seed?: number): DeckState {
  const skin: SkinId = saved && isOneOf(saved.skin, SKINS) ? saved.skin : 'amber';
  const visualMode: VisualMode =
    saved && isOneOf(saved.visualMode, VISUAL_MODES) ? saved.visualMode : 'bars';
  const repeat: RepeatMode =
    saved && isOneOf(saved.repeat, REPEAT_MODES) ? saved.repeat : 'off';

  const volume =
    saved && typeof saved.volume === 'number' && Number.isFinite(saved.volume)
      ? clampVolume(saved.volume)
      : 0.8;
  const preamp =
    saved && typeof saved.preamp === 'number' && Number.isFinite(saved.preamp)
      ? clampDb(saved.preamp)
      : 0;

  const eq = new Array<number>(EQ_BANDS.length);
  for (let i = 0; i < EQ_BANDS.length; i++) {
    const raw = saved && Array.isArray(saved.eq) ? saved.eq[i] : 0;
    eq[i] = typeof raw === 'number' ? clampDb(raw) : 0;
  }

  const eqEnabled = saved && typeof saved.eqEnabled === 'boolean' ? saved.eqEnabled : true;
  const shuffle = saved && typeof saved.shuffle === 'boolean' ? saved.shuffle : false;

  const maxIdx = Math.max(0, TRACKS.length - 1);
  const rawTrackIdx =
    saved && typeof saved.trackIndex === 'number' && Number.isFinite(saved.trackIndex)
      ? Math.trunc(saved.trackIndex)
      : 0;
  const trackIndex = Math.min(maxIdx, Math.max(0, rawTrackIdx));

  const seeded = seed !== undefined;
  const initRng = seed !== undefined ? (seed >>> 0) || 0x12345678 : DEFAULT_SEED;

  return {
    trackIndex,
    localTracks: [],
    skin,
    volume,
    preamp,
    eq,
    eqEnabled,
    visualMode,
    shuffle,
    repeat,
    rng: initRng,
    seeded,
    history: [trackIndex],
  };
}

/** Extract persistable preferences from DeckState. */
export function serializePrefs(state: DeckState): SavedDeckPrefs {
  const builtInCount = TRACKS.length;
  const safeTrackIndex =
    state.trackIndex >= 0 && state.trackIndex < builtInCount ? state.trackIndex : 0;
  return {
    skin: state.skin,
    volume: clampVolume(state.volume),
    preamp: clampDb(state.preamp),
    eq: state.eq.slice(0, EQ_BANDS.length).map(clampDb),
    eqEnabled: state.eqEnabled,
    visualMode: state.visualMode,
    trackIndex: safeTrackIndex,
    shuffle: state.shuffle,
    repeat: state.repeat,
  };
}

/** Total number of items in the active playlist (built-in tracks + local files). */
export function playlistLength(state: DeckState): number {
  return TRACKS.length + state.localTracks.length;
}

/** Return the playlist item at index (defaults to active state.trackIndex). */
export function getPlaylistItem(state: DeckState, index = state.trackIndex): PlaylistItem {
  const len = playlistLength(state);
  const idx = len > 0 ? Math.min(len - 1, Math.max(0, Math.trunc(index))) : 0;
  if (idx < TRACK_SUMMARIES.length) {
    return TRACK_SUMMARIES[idx];
  }
  return state.localTracks[idx - TRACK_SUMMARIES.length];
}

/** Select a playlist track by index (clamped cleanly to valid bounds). */
export function selectTrack(state: DeckState, index: number): DeckState {
  const len = playlistLength(state);
  if (len <= 0) return state;
  const safe = Number.isFinite(index) ? Math.trunc(index) : 0;
  const clamped = Math.min(len - 1, Math.max(0, safe));
  return {
    ...state,
    trackIndex: clamped,
    history: [clamped],
  };
}

/** Append a user-dropped local audio entry to the playlist. */
export function addLocalTrack(state: DeckState, entry: LocalTrackEntry): DeckState {
  const sanitized: LocalTrackEntry = {
    id: entry.id,
    title: entry.title.trim() || 'Local Track',
    durationSec:
      Number.isFinite(entry.durationSec) && entry.durationSec > 0 ? entry.durationSec : 0,
    objectUrl: entry.objectUrl,
    isLocal: true,
  };
  return {
    ...state,
    localTracks: [...state.localTracks, sanitized],
  };
}

/**
 * Advance to the next track respecting repeat ('off' | 'all' | 'one') and shuffle.
 * When autoAdvance is true and repeat is 'off', stops at end of playlist / shuffle cycle.
 */
export function nextTrack(
  state: DeckState,
  autoAdvance = false,
): { state: DeckState; shouldPlay: boolean } {
  const len = playlistLength(state);
  if (len <= 0) return { state, shouldPlay: false };

  if (autoAdvance && state.repeat === 'one') {
    return { state, shouldPlay: true };
  }

  if (state.shuffle && len > 1) {
    const nextRng = stepRng(state.rng);
    const seen = new Set(state.history);
    const unplayed: number[] = [];
    for (let i = 0; i < len; i++) {
      if (!seen.has(i)) unplayed.push(i);
    }

    if (unplayed.length === 0) {
      if (autoAdvance && state.repeat === 'off') {
        return { state: { ...state, rng: nextRng }, shouldPlay: false };
      }
      // Start fresh cycle excluding current track so it never repeats back-to-back
      const candidates: number[] = [];
      for (let i = 0; i < len; i++) {
        if (i !== state.trackIndex) candidates.push(i);
      }
      const nextIdx = candidates[nextRng % candidates.length];
      return {
        state: {
          ...state,
          trackIndex: nextIdx,
          rng: nextRng,
          history: [nextIdx],
        },
        shouldPlay: true,
      };
    }

    const nextIdx = unplayed[nextRng % unplayed.length];
    return {
      state: {
        ...state,
        trackIndex: nextIdx,
        rng: nextRng,
        history: [...state.history, nextIdx],
      },
      shouldPlay: true,
    };
  }

  // Sequential mode
  if (state.trackIndex + 1 >= len) {
    if (autoAdvance && state.repeat === 'off') {
      return { state, shouldPlay: false };
    }
    return {
      state: {
        ...state,
        trackIndex: 0,
        history: [0],
      },
      shouldPlay: true,
    };
  }

  const nextIdx = state.trackIndex + 1;
  return {
    state: {
      ...state,
      trackIndex: nextIdx,
      history: [nextIdx],
    },
    shouldPlay: true,
  };
}

/**
 * Classic deck Previous behavior: if > 3 seconds into a track, restart at 0;
 * otherwise step to the previous playlist track (wrapping cleanly).
 */
export function prevTrack(
  state: DeckState,
  currentTimeSec: number,
): { state: DeckState; seekZeroOnly: boolean } {
  if (Number.isFinite(currentTimeSec) && currentTimeSec > 3) {
    return { state, seekZeroOnly: true };
  }
  const len = playlistLength(state);
  if (len <= 0) return { state, seekZeroOnly: true };
  const prevIdx = (state.trackIndex - 1 + len) % len;
  return {
    state: {
      ...state,
      trackIndex: prevIdx,
      history: [prevIdx],
    },
    seekZeroOnly: false,
  };
}

export function toggleShuffle(state: DeckState): DeckState {
  const nextShuffle = !state.shuffle;
  return {
    ...state,
    shuffle: nextShuffle,
    history: nextShuffle ? [state.trackIndex] : [],
  };
}

export function cycleRepeat(state: DeckState): DeckState {
  const idx = REPEAT_MODES.indexOf(state.repeat);
  const nextRepeat = REPEAT_MODES[(idx + 1) % REPEAT_MODES.length];
  return {
    ...state,
    repeat: nextRepeat,
  };
}

export function setVolume(state: DeckState, volume: number): DeckState {
  if (!Number.isFinite(volume)) return state;
  return {
    ...state,
    volume: clampVolume(volume),
  };
}

export function nudgeVolume(state: DeckState, delta: number): DeckState {
  if (!Number.isFinite(delta)) return state;
  return setVolume(state, state.volume + delta);
}

export function setPreamp(state: DeckState, db: number): DeckState {
  if (!Number.isFinite(db)) return state;
  return {
    ...state,
    preamp: clampDb(db),
  };
}

export function setEqBand(state: DeckState, bandIndex: number, db: number): DeckState {
  if (
    !Number.isInteger(bandIndex) ||
    bandIndex < 0 ||
    bandIndex >= EQ_BANDS.length ||
    !Number.isFinite(db)
  ) {
    return state;
  }
  const nextEq = state.eq.slice();
  nextEq[bandIndex] = clampDb(db);
  return {
    ...state,
    eq: nextEq,
  };
}

export function applyEqPreset(state: DeckState, preset: EqPresetName): DeckState {
  const spec = EQ_PRESETS[preset];
  if (!spec) return state;
  return {
    ...state,
    preamp: clampDb(spec.preamp),
    eq: spec.bands.map(clampDb),
  };
}

export function toggleEq(state: DeckState): DeckState {
  return {
    ...state,
    eqEnabled: !state.eqEnabled,
  };
}

export function setSkin(state: DeckState, skin: SkinId): DeckState {
  if (!isOneOf(skin, SKINS)) return state;
  return {
    ...state,
    skin,
  };
}

export function cycleVisualMode(state: DeckState, dir: 1 | -1 = 1): DeckState {
  const idx = VISUAL_MODES.indexOf(state.visualMode);
  const len = VISUAL_MODES.length;
  const nextMode = VISUAL_MODES[(idx + dir + len) % len];
  return {
    ...state,
    visualMode: nextMode,
  };
}

/**
 * Map linear FFT frequency bins into logarithmically spaced equalizer bars [0..1].
 * Zero heap allocations.
 */
export function computeBarLevels(freqData: Uint8Array, outBars: Float32Array): void {
  const barCount = outBars.length;
  const binCount = freqData.length;
  if (barCount === 0) return;
  if (binCount === 0) {
    for (let i = 0; i < barCount; i++) outBars[i] = 0;
    return;
  }
  if (binCount === 1) {
    const v = freqData[0] / 255;
    for (let i = 0; i < barCount; i++) outBars[i] = v;
    return;
  }

  const minBin = 1;
  const maxBin = binCount;
  const ratio = maxBin / minBin;

  for (let i = 0; i < barCount; i++) {
    const loRaw = Math.floor(minBin * Math.pow(ratio, i / barCount));
    const hiRaw = Math.floor(minBin * Math.pow(ratio, (i + 1) / barCount));
    const lo = Math.min(binCount - 1, Math.max(0, loRaw));
    const hi = Math.min(binCount, Math.max(lo + 1, hiRaw));

    let peak = 0;
    for (let b = lo; b < hi; b++) {
      const val = freqData[b] / 255;
      if (val > peak) peak = val;
    }
    outBars[i] = peak < 0 ? 0 : peak > 1 ? 1 : peak;
  }
}

/**
 * Advance peak-hold markers: jump immediately upward to levels[i], otherwise fall at PEAK_FALL_RATE * dt.
 * In reducedMotion, peaks track levels directly without falling jitter. Zero heap allocations.
 */
export function stepBarPeaks(
  levels: ArrayLike<number>,
  peaks: Float32Array,
  dt: number,
  reducedMotion = false,
): void {
  const len = Math.min(levels.length, peaks.length);
  const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;

  for (let i = 0; i < len; i++) {
    const raw = levels[i];
    const lvl = Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 0;
    if (reducedMotion) {
      peaks[i] = lvl;
    } else {
      const fallen = Math.max(0, peaks[i] - PEAK_FALL_RATE * safeDt);
      peaks[i] = lvl >= fallen ? lvl : fallen;
    }
  }
}

/** Loudest sample the output shaper accepts before it flattens. */
export const LIMIT_RANGE = 2.5;
const LIMIT_KNEE = 0.75;

/**
 * Soft limiter for the last stage: untouched below the knee, rounded off above it and
 * never past full scale. Index 0..n-1 stands for an input of -LIMIT_RANGE..LIMIT_RANGE.
 */
export function limiterCurve(n = 4097): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(n);
  const room = 1 - LIMIT_KNEE;
  for (let i = 0; i < n; i++) {
    const x = ((i / (n - 1)) * 2 - 1) * LIMIT_RANGE;
    const a = Math.abs(x);
    const y = a <= LIMIT_KNEE ? a : LIMIT_KNEE + room * Math.tanh((a - LIMIT_KNEE) / room);
    curve[i] = Math.sign(x) * y;
  }
  return curve;
}

export const LOOKAHEAD_SEC = 0.2;
/** A hidden tab may only wake its timers once a second. */
export const HIDDEN_LOOKAHEAD_SEC = 1.6;

/**
 * The next stretch of the track to hand to the audio clock, or null when enough is queued.
 * It stays a fixed distance ahead of the playhead, and notes a stall has already passed
 * are dropped instead of all sounding at once.
 */
export function scheduleWindow(
  elapsedSec: number,
  scheduledUpToSec: number,
  durationSec: number,
  hidden: boolean,
): { from: number; to: number } | null {
  const from = Math.max(scheduledUpToSec, elapsedSec - 0.05);
  const to = Math.min(durationSec, elapsedSec + (hidden ? HIDDEN_LOOKAHEAD_SEC : LOOKAHEAD_SEC));
  return to > from ? { from, to } : null;
}

/** Master output gain multiplier — strictly 0 whenever OS is muted or deck is paused. */
export function effectiveGain(playing: boolean, osMuted: boolean, volume: number): number {
  if (osMuted || !playing) return 0;
  return clampVolume(volume);
}

/** Inspect musical structure, harmony, melody range, bass movement, and fills of a TrackSpec. */
export function analyzeTrackHarmony(track: TrackSpec): TrackHarmonyAnalysis {
  const scaleSet = new Set(track.scalePitchClasses.map((pc) => ((pc % 12) + 12) % 12));
  let inScale = 0;
  let leadMinMidi = Infinity;
  let leadMaxMidi = -Infinity;
  const bassPitches = new Set<number>();

  for (let i = 0; i < track.notes.length; i++) {
    const n = track.notes[i];
    const pc = ((n.midi % 12) + 12) % 12;
    if (scaleSet.has(pc)) inScale++;
    if (n.channel === 'lead') {
      if (n.midi < leadMinMidi) leadMinMidi = n.midi;
      if (n.midi > leadMaxMidi) leadMaxMidi = n.midi;
    } else if (n.channel === 'bass') {
      bassPitches.add(n.midi);
    }
  }

  const hasLead = Number.isFinite(leadMinMidi) && Number.isFinite(leadMaxMidi);
  const barSec = 240 / (track.bpm || 120);
  const barToms = new Set<number>();
  const barSnares = new Map<number, number>();

  for (let i = 0; i < track.drums.length; i++) {
    const d = track.drums[i];
    const barIdx = Math.floor((d.timeSec + 1e-6) / barSec);
    if (d.kind === 'tom') {
      barToms.add(barIdx);
    } else if (d.kind === 'snare') {
      barSnares.set(barIdx, (barSnares.get(barIdx) ?? 0) + 1);
    }
  }

  const fillBars = new Set<number>(barToms);
  for (const [barIdx, count] of barSnares.entries()) {
    if (count >= 4) fillBars.add(barIdx);
  }

  const sectionNames = new Set(track.sections.map((s) => s.name));

  return {
    inScaleRatio: track.notes.length > 0 ? inScale / track.notes.length : 1,
    leadMinMidi: hasLead ? leadMinMidi : 0,
    leadMaxMidi: hasLead ? leadMaxMidi : 0,
    leadRangeSemitones: hasLead ? leadMaxMidi - leadMinMidi : 0,
    distinctBassPitches: bassPitches.size,
    distinctSections: sectionNames.size,
    fillCount: fillBars.size,
    noteCount: track.notes.length,
    drumCount: track.drums.length,
  };
}
