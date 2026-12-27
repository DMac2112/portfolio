import { describe, it, expect } from 'vitest';
import {
  BAR_COUNT,
  EQ_BANDS,
  EQ_MAX_DB,
  EQ_MIN_DB,
  EQ_PRESETS,
  EQ_PRESET_NAMES,
  MODEM_PHASES,
  PEAK_FALL_RATE,
  SKINS,
  TRACKS,
  VISUAL_MODES,
  addLocalTrack,
  analyzeTrackHarmony,
  applyEqPreset,
  clampDb,
  clampSeek,
  clampVolume,
  computeBarLevels,
  createDeckState,
  cycleRepeat,
  cycleVisualMode,
  effectiveGain,
  formatTime,
  getPlaylistItem,
  midiToFreq,
  modemPhaseAt,
  modemSpectrumAt,
  nextTrack,
  nudgeVolume,
  parseNoteMidi,
  playlistLength,
  prevTrack,
  selectTrack,
  serializePrefs,
  setEqBand,
  setPreamp,
  setSkin,
  setVolume,
  sliceDrums,
  sliceNotes,
  stepBarPeaks,
  toggleEq,
  toggleShuffle,
  type TrackSpec,
  limiterCurve,
  scheduleWindow,
  LIMIT_RANGE,
  LOOKAHEAD_SEC,
  HIDDEN_LOOKAHEAD_SEC,
} from './engine';

function sectionDensity(track: TrackSpec, sectionName: string): number {
  const sec = track.sections.find((s) => s.name === sectionName);
  if (!sec || sec.endSec <= sec.startSec) return 0;
  const dur = sec.endSec - sec.startSec;
  const notes = track.notes.filter((n) => n.section === sectionName).length;
  const drums = track.drums.filter((d) => d.section === sectionName).length;
  return (notes + drums) / dur;
}

describe('AmpDeck musical compositions (tracks.ts)', () => {
  const musicalTracks = TRACKS.filter((t) => !t.isModem);

  it('contains 6 original musical tracks plus modem_56k.mid (7 total)', () => {
    expect(TRACKS).toHaveLength(7);
    expect(musicalTracks).toHaveLength(6);
    expect(TRACKS[6].id).toBe('modem-56k');
    expect(TRACKS[6].isModem).toBe(true);
  });

  for (const track of TRACKS.slice(0, 6)) {
    it(`"${track.title}" meets duration, harmony, melody range, bass movement, fills, and drop contrast`, () => {
      expect(track.durationSec).toBeGreaterThanOrEqual(58);
      expect(track.durationSec).toBeLessThanOrEqual(92);

      const analysis = analyzeTrackHarmony(track);
      expect(analysis.distinctSections).toBeGreaterThanOrEqual(4);
      expect(track.sections.some((s) => s.name === 'intro')).toBe(true);
      expect(track.sections.some((s) => s.name === 'drop')).toBe(true);

      expect(analysis.inScaleRatio).toBeGreaterThanOrEqual(0.88);
      expect(analysis.leadRangeSemitones).toBeGreaterThanOrEqual(9);
      expect(analysis.leadMinMidi).toBeGreaterThanOrEqual(52);
      expect(analysis.leadMaxMidi).toBeLessThanOrEqual(93);
      expect(analysis.distinctBassPitches).toBeGreaterThanOrEqual(4);
      expect(analysis.drumCount).toBeGreaterThan(60);
      expect(analysis.fillCount).toBeGreaterThanOrEqual(4);

      const introDensity = sectionDensity(track, 'intro');
      const dropDensity = sectionDensity(track, 'drop');
      expect(dropDensity).toBeGreaterThan(introDensity);
    });
  }

  it('Neon Horizon features a long build-up (>= 10 bars, >= 17s) immediately before the drop', () => {
    const neon = TRACKS.find((t) => t.id === 'neon-horizon');
    expect(neon).toBeDefined();
    const buildupIdx = neon!.sections.findIndex((s) => s.name === 'buildup');
    const dropIdx = neon!.sections.findIndex((s) => s.name === 'drop');
    expect(buildupIdx).toBeGreaterThan(0);
    expect(dropIdx).toBe(buildupIdx + 1);

    const buildup = neon!.sections[buildupIdx];
    expect(buildup.bars).toBeGreaterThanOrEqual(10);
    expect(buildup.endSec - buildup.startSec).toBeGreaterThanOrEqual(17);
  });

  it('Pixel Polka uses oom-pah bass and multi-note chord stabs', () => {
    const polka = TRACKS.find((t) => t.id === 'pixel-polka')!;
    const arpNotes = polka.notes.filter((n) => n.channel === 'arp');
    const bassNotes = polka.notes.filter((n) => n.channel === 'bass');
    expect(arpNotes.length).toBeGreaterThan(60);
    expect(bassNotes.length).toBeGreaterThan(40);
  });

  it('all compiled note and drum arrays are strictly sorted by timeSec', () => {
    for (const track of musicalTracks) {
      for (let i = 1; i < track.notes.length; i++) {
        expect(track.notes[i].timeSec).toBeGreaterThanOrEqual(track.notes[i - 1].timeSec);
      }
      for (let i = 1; i < track.drums.length; i++) {
        expect(track.drums[i].timeSec).toBeGreaterThanOrEqual(track.drums[i - 1].timeSec);
      }
    }
  });
});

describe('modem_56k.mid & spectrogram', () => {
  it('defines 7 contiguous phases covering 0..18s ending with Connected at 49.2 kbps', () => {
    expect(MODEM_PHASES).toHaveLength(7);
    expect(MODEM_PHASES[0].startSec).toBe(0);
    for (let i = 1; i < MODEM_PHASES.length; i++) {
      expect(MODEM_PHASES[i].startSec).toBe(MODEM_PHASES[i - 1].endSec);
      expect(MODEM_PHASES[i].endSec).toBeGreaterThan(MODEM_PHASES[i].startSec);
    }
    const last = MODEM_PHASES[MODEM_PHASES.length - 1];
    expect(last.endSec).toBe(18);
    expect(last.label).toBe('Connected at 49.2 kbps');
  });

  it('modemPhaseAt resolves boundary and out-of-range times safely', () => {
    expect(modemPhaseAt(-5).kind).toBe('dialtone');
    expect(modemPhaseAt(0).kind).toBe('dialtone');
    expect(modemPhaseAt(2.1).kind).toBe('dtmf');
    expect(modemPhaseAt(7.0).kind).toBe('answer');
    expect(modemPhaseAt(13.5).kind).toBe('v90');
    expect(modemPhaseAt(17.9).label).toBe('Connected at 49.2 kbps');
    expect(modemPhaseAt(99).label).toBe('Connected at 49.2 kbps');
    expect(modemPhaseAt(Number.NaN).kind).toBe('dialtone');
  });

  it('modemSpectrumAt writes finite [0..1] bins across the full handshake', () => {
    const bins = new Float32Array(BAR_COUNT);
    for (let t = -0.5; t <= 19.0; t += 0.4) {
      modemSpectrumAt(t, bins);
      let sum = 0;
      for (let i = 0; i < bins.length; i++) {
        expect(Number.isFinite(bins[i])).toBe(true);
        expect(bins[i]).toBeGreaterThanOrEqual(0);
        expect(bins[i]).toBeLessThanOrEqual(1);
        sum += bins[i];
      }
      expect(sum).toBeGreaterThan(0);
    }
    modemSpectrumAt(Number.NaN, bins);
    for (let i = 0; i < bins.length; i++) {
      expect(Number.isFinite(bins[i])).toBe(true);
    }
  });
});

describe('Pitch, time, and clamp utilities', () => {
  it('parseNoteMidi and midiToFreq convert pitches accurately', () => {
    expect(parseNoteMidi('A4')).toBe(69);
    expect(parseNoteMidi('C4')).toBe(60);
    expect(parseNoteMidi('Eb4')).toBe(63);
    expect(parseNoteMidi('F#3')).toBe(54);
    expect(midiToFreq(69)).toBeCloseTo(440, 5);
    expect(midiToFreq(81)).toBeCloseTo(880, 5);
    expect(midiToFreq(60)).toBeCloseTo(261.625565, 4);
    expect(Number.isFinite(midiToFreq(Number.NaN))).toBe(true);
  });

  it('formatTime formats elapsed and remaining durations safely', () => {
    expect(formatTime(0)).toBe('00:00');
    expect(formatTime(68)).toBe('01:08');
    expect(formatTime(-12)).toBe('00:00');
    expect(formatTime(Number.NaN)).toBe('00:00');
    expect(formatTime(26, true, 68)).toBe('-00:42');
    expect(formatTime(68, true, 68)).toBe('-00:00');
    expect(formatTime(99, true, 68)).toBe('-00:00');
  });

  it('clampDb, clampVolume, and clampSeek enforce strict bounds', () => {
    expect(clampDb(20)).toBe(EQ_MAX_DB);
    expect(clampDb(-20)).toBe(EQ_MIN_DB);
    expect(clampDb(Number.NaN)).toBe(0);

    expect(clampVolume(1.5)).toBe(1);
    expect(clampVolume(-0.4)).toBe(0);
    expect(clampVolume(Number.POSITIVE_INFINITY)).toBe(0);

    expect(clampSeek(-5, 60)).toBe(0);
    expect(clampSeek(75, 60)).toBe(60);
    expect(clampSeek(30, 60)).toBe(30);
    expect(clampSeek(Number.NaN, 60)).toBe(0);
  });
});

describe('Sequencer slicing (sliceNotes & sliceDrums)', () => {
  it('respects half-open [fromSec, toSec) boundaries and empty/inverted windows', () => {
    const track = TRACKS[0];
    const firstNote = track.notes[0];
    const exact = sliceNotes(track, firstNote.timeSec, firstNote.timeSec + 0.0001);
    expect(exact).toContain(firstNote);

    const before = sliceNotes(track, -1, firstNote.timeSec);
    expect(before).not.toContain(firstNote);

    expect(sliceNotes(track, 5, 5)).toEqual([]);
    expect(sliceNotes(track, 10, 5)).toEqual([]);
    expect(sliceDrums(track, 10, 5)).toEqual([]);
  });

  it('covers entire track with zero drops or duplicates when stepped in 0.04s vs 0.1s chunks', () => {
    for (const track of TRACKS.slice(0, 6)) {
      for (const dt of [0.04, 0.1]) {
        const collectedNotes: number[] = [];
        const collectedDrums: number[] = [];
        let prevT = 0;
        const limit = track.durationSec + 0.2;
        while (prevT < limit) {
          const nextT = prevT + dt;
          const ns = sliceNotes(track, prevT, nextT);
          const ds = sliceDrums(track, prevT, nextT);
          for (const n of ns) collectedNotes.push(n.timeSec);
          for (const d of ds) collectedDrums.push(d.timeSec);
          prevT = nextT;
        }
        expect(collectedNotes).toHaveLength(track.notes.length);
        expect(collectedDrums).toHaveLength(track.drums.length);
      }
    }
  });
});

describe('Playlist, shuffle, repeat, and transport state machine', () => {
  it('selectTrack clamps out-of-range indices cleanly', () => {
    const s0 = createDeckState();
    expect(selectTrack(s0, 4).trackIndex).toBe(4);
    expect(selectTrack(s0, -3).trackIndex).toBe(0);
    expect(selectTrack(s0, 999).trackIndex).toBe(TRACKS.length - 1);
  });

  it('addLocalTrack extends playlistLength and getPlaylistItem resolves it', () => {
    let s = createDeckState();
    expect(playlistLength(s)).toBe(7);
    s = addLocalTrack(s, {
      id: 'local-1',
      title: 'custom_jam.ogg',
      durationSec: 124.5,
      objectUrl: 'blob:local-1',
      isLocal: true,
    });
    expect(playlistLength(s)).toBe(8);
    const item = getPlaylistItem(s, 7);
    expect(item.title).toBe('custom_jam.ogg');
    expect('isLocal' in item && item.isLocal).toBe(true);
  });

  it('nextTrack handles repeat off vs all vs one for manual and autoAdvance', () => {
    const lastIdx = TRACKS.length - 1;
    const base = selectTrack(createDeckState({ repeat: 'off' }), lastIdx);

    const autoStop = nextTrack(base, true);
    expect(autoStop.shouldPlay).toBe(false);
    expect(autoStop.state.trackIndex).toBe(lastIdx);

    const manualWrap = nextTrack(base, false);
    expect(manualWrap.shouldPlay).toBe(true);
    expect(manualWrap.state.trackIndex).toBe(0);

    const repeatAll = selectTrack(createDeckState({ repeat: 'all' }), lastIdx);
    const autoWrap = nextTrack(repeatAll, true);
    expect(autoWrap.shouldPlay).toBe(true);
    expect(autoWrap.state.trackIndex).toBe(0);

    const repeatOne = selectTrack(createDeckState({ repeat: 'one' }), 2);
    const autoOne = nextTrack(repeatOne, true);
    expect(autoOne.shouldPlay).toBe(true);
    expect(autoOne.state.trackIndex).toBe(2);

    const manualOne = nextTrack(repeatOne, false);
    expect(manualOne.shouldPlay).toBe(true);
    expect(manualOne.state.trackIndex).toBe(3);
  });

  it('shuffle is deterministic for a given seed and avoids immediate self-repeat', () => {
    let a = createDeckState({ shuffle: true, repeat: 'all' }, 424242);
    let b = createDeckState({ shuffle: true, repeat: 'all' }, 424242);

    const seqA: number[] = [a.trackIndex];
    const seqB: number[] = [b.trackIndex];

    for (let i = 0; i < 20; i++) {
      const prevIdx = a.trackIndex;
      const stepA = nextTrack(a, false);
      const stepB = nextTrack(b, false);
      a = stepA.state;
      b = stepB.state;
      expect(a.trackIndex).toBe(b.trackIndex);
      expect(a.trackIndex).not.toBe(prevIdx);
      seqA.push(a.trackIndex);
      seqB.push(b.trackIndex);
    }
    expect(seqA).toEqual(seqB);
  });

  it('cycleVisualMode steps forward and backward cleanly', () => {
    let s = createDeckState({ visualMode: 'bars' });
    s = cycleVisualMode(s);
    expect(s.visualMode).toBe('scope');
    s = cycleVisualMode(s, 1);
    expect(s.visualMode).toBe('tunnel');
    s = cycleVisualMode(s, 1);
    expect(s.visualMode).toBe('bars');

    s = cycleVisualMode(s, -1);
    expect(s.visualMode).toBe('tunnel');
    s = cycleVisualMode(s, -1);
    expect(s.visualMode).toBe('scope');
    s = cycleVisualMode(s, -1);
    expect(s.visualMode).toBe('bars');
  });

  it('prevTrack seeks to zero when > 3s elapsed, otherwise steps back with wrap', () => {
    const s0 = selectTrack(createDeckState(), 0);
    const seekOnly = prevTrack(s0, 3.5);
    expect(seekOnly.seekZeroOnly).toBe(true);
    expect(seekOnly.state.trackIndex).toBe(0);

    const stepBack = prevTrack(s0, 1.2);
    expect(stepBack.seekZeroOnly).toBe(false);
    expect(stepBack.state.trackIndex).toBe(TRACKS.length - 1);
  });

  it('toggleShuffle and cycleRepeat transition states cleanly', () => {
    let s = createDeckState();
    expect(s.shuffle).toBe(false);
    s = toggleShuffle(s);
    expect(s.shuffle).toBe(true);
    expect(s.history).toEqual([s.trackIndex]);

    expect(s.repeat).toBe('off');
    s = cycleRepeat(s);
    expect(s.repeat).toBe('all');
    s = cycleRepeat(s);
    expect(s.repeat).toBe('one');
    s = cycleRepeat(s);
    expect(s.repeat).toBe('off');
  });
});

describe('EQ, volume, skin, visual mode, and effectiveGain', () => {
  it('setVolume and nudgeVolume clamp to [0, 1] and ignore NaN', () => {
    let s = createDeckState({ volume: 0.5 });
    s = nudgeVolume(s, 0.8);
    expect(s.volume).toBe(1);
    s = nudgeVolume(s, -2);
    expect(s.volume).toBe(0);
    s = setVolume(s, 0.65);
    expect(s.volume).toBeCloseTo(0.65, 6);
    s = setVolume(s, Number.NaN);
    expect(s.volume).toBeCloseTo(0.65, 6);
  });

  it('EQ bands, preamp, presets, and toggleEq work within [-12, 12]', () => {
    let s = createDeckState();
    expect(s.eq).toHaveLength(EQ_BANDS.length);

    s = setPreamp(s, 99);
    expect(s.preamp).toBe(EQ_MAX_DB);
    s = setPreamp(s, -99);
    expect(s.preamp).toBe(EQ_MIN_DB);

    s = setEqBand(s, 0, 18);
    expect(s.eq[0]).toBe(EQ_MAX_DB);
    s = setEqBand(s, 99, 5); // out of bounds ignored
    expect(s.eq).toHaveLength(10);

    for (const presetName of EQ_PRESET_NAMES) {
      s = applyEqPreset(s, presetName);
      expect(s.preamp).toBe(EQ_PRESETS[presetName].preamp);
      for (let i = 0; i < EQ_BANDS.length; i++) {
        expect(s.eq[i]).toBe(EQ_PRESETS[presetName].bands[i]);
        expect(s.eq[i]).toBeGreaterThanOrEqual(EQ_MIN_DB);
        expect(s.eq[i]).toBeLessThanOrEqual(EQ_MAX_DB);
      }
    }

    const beforeToggle = s.eqEnabled;
    s = toggleEq(s);
    expect(s.eqEnabled).toBe(!beforeToggle);
  });

  it('setSkin and cycleVisualMode cycle valid options', () => {
    let s = createDeckState();
    for (const skin of SKINS) {
      s = setSkin(s, skin);
      expect(s.skin).toBe(skin);
    }
    expect(s.visualMode).toBe(VISUAL_MODES[0]);
    s = cycleVisualMode(s);
    expect(s.visualMode).toBe(VISUAL_MODES[1]);
    s = cycleVisualMode(s);
    expect(s.visualMode).toBe(VISUAL_MODES[2]);
    s = cycleVisualMode(s);
    expect(s.visualMode).toBe(VISUAL_MODES[0]);
  });

  it('effectiveGain is strictly 0 when osMuted is true or paused', () => {
    expect(effectiveGain(true, true, 1.0)).toBe(0);
    expect(effectiveGain(false, false, 0.9)).toBe(0);
    expect(effectiveGain(true, false, 0.75)).toBeCloseTo(0.75, 6);
    expect(effectiveGain(true, false, 5)).toBe(1);
  });
});

describe('Visualizer FFT math & peak caps', () => {
  it('computeBarLevels maps silence to 0 and loud spectrum to 1 without NaN', () => {
    const out = new Float32Array(BAR_COUNT);
    const silent = new Uint8Array(128);
    computeBarLevels(silent, out);
    for (let i = 0; i < out.length; i++) {
      expect(out[i]).toBe(0);
    }

    const loud = new Uint8Array(128).fill(255);
    computeBarLevels(loud, out);
    for (let i = 0; i < out.length; i++) {
      expect(out[i]).toBe(1);
    }

    computeBarLevels(new Uint8Array(0), out);
    for (let i = 0; i < out.length; i++) {
      expect(out[i]).toBe(0);
    }

    computeBarLevels(new Uint8Array([128]), out);
    for (let i = 0; i < out.length; i++) {
      expect(out[i]).toBeCloseTo(128 / 255, 4);
    }
  });

  it('stepBarPeaks jumps immediately up and falls at PEAK_FALL_RATE * dt', () => {
    const peaks = new Float32Array(4);
    stepBarPeaks([0.9, 0.4, 0.0, 1.0], peaks, 0.016);
    expect(peaks[0]).toBeCloseTo(0.9, 5);
    expect(peaks[1]).toBeCloseTo(0.4, 5);
    expect(peaks[2]).toBe(0);
    expect(peaks[3]).toBe(1.0);

    // Fall for 0.5 seconds => drops by 0.6 * 0.5 = 0.3
    stepBarPeaks([0, 0, 0, 0], peaks, 0.5);
    expect(peaks[0]).toBeCloseTo(0.9 - PEAK_FALL_RATE * 0.5, 5);
    expect(peaks[1]).toBeCloseTo(0.4 - PEAK_FALL_RATE * 0.5, 5);
    expect(peaks[2]).toBe(0);
    expect(peaks[3]).toBeCloseTo(1.0 - PEAK_FALL_RATE * 0.5, 5);

    // Reduced motion tracks levels directly without lingering fall
    stepBarPeaks([0.2, 0.0, 0.5, 0.1], peaks, 0.5, true);
    expect(peaks[0]).toBeCloseTo(0.2, 5);
    expect(peaks[1]).toBe(0);
    expect(peaks[2]).toBeCloseTo(0.5, 5);
    expect(peaks[3]).toBeCloseTo(0.1, 5);
  });
});

describe('Persistence round-trip & sanitization', () => {
  it('serializePrefs -> createDeckState preserves valid state and sanitizes corrupt prefs', () => {
    let s = createDeckState({
      skin: 'blue',
      volume: 0.42,
      preamp: -3,
      eq: [1, 2, 3, -4, 0, 5, -6, 7, 8, -9],
      eqEnabled: false,
      visualMode: 'tunnel',
      trackIndex: 3,
      shuffle: true,
      repeat: 'all',
    });
    const saved = serializePrefs(s);
    const restored = createDeckState(saved);
    expect(serializePrefs(restored)).toEqual(saved);

    const corrupt = createDeckState({
      skin: 'invalid' as never,
      volume: Number.NaN,
      preamp: 999,
      eq: [Number.NaN, -50, 50],
      visualMode: 'weird' as never,
      trackIndex: -42,
      repeat: 'forever' as never,
    });
    expect(corrupt.skin).toBe('amber');
    expect(corrupt.volume).toBeGreaterThanOrEqual(0);
    expect(corrupt.volume).toBeLessThanOrEqual(1);
    expect(corrupt.preamp).toBe(EQ_MAX_DB);
    expect(corrupt.eq).toHaveLength(EQ_BANDS.length);
    expect(corrupt.eq[0]).toBe(0);
    expect(corrupt.eq[1]).toBe(EQ_MIN_DB);
    expect(corrupt.eq[2]).toBe(EQ_MAX_DB);
    expect(corrupt.visualMode).toBe('bars');
    expect(corrupt.trackIndex).toBe(0);
    expect(corrupt.repeat).toBe('off');
  });
});

describe('200-session randomized user-bot stress test', () => {
  it('survives 200 seeded sessions x 120 random actions with zero NaN, valid bounds, and mute invariant', () => {
    for (let session = 1; session <= 200; session++) {
      let rng = (session * 2654435761) >>> 0 || 1;
      const nextRand = (): number => {
        rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
        return rng;
      };

      let state = createDeckState(undefined, rng);
      let playing = false;
      let osMuted = false;
      let timeSec = 0;

      for (let step = 0; step < 120; step++) {
        const action = nextRand() % 16;
        const len = playlistLength(state);
        const curItem = getPlaylistItem(state);
        const curDur = curItem.durationSec;

        switch (action) {
          case 0:
            playing = !playing;
            break;
          case 1:
            osMuted = !osMuted;
            break;
          case 2:
            timeSec = clampSeek((nextRand() % 120) - 10, curDur);
            break;
          case 3: {
            const res = nextTrack(state, (nextRand() & 1) === 1);
            state = res.state;
            playing = res.shouldPlay;
            timeSec = 0;
            break;
          }
          case 4: {
            const res = prevTrack(state, (nextRand() % 100) / 10);
            state = res.state;
            timeSec = 0;
            break;
          }
          case 5:
            state = selectTrack(state, (nextRand() % (len + 4)) - 2);
            timeSec = 0;
            break;
          case 6:
            state = toggleShuffle(state);
            break;
          case 7:
            state = cycleRepeat(state);
            break;
          case 8:
            state = setVolume(state, ((nextRand() % 140) - 20) / 100);
            break;
          case 9:
            state = nudgeVolume(state, ((nextRand() % 41) - 20) / 100);
            break;
          case 10:
            state = setPreamp(state, (nextRand() % 40) - 20);
            break;
          case 11:
            state = setEqBand(state, nextRand() % EQ_BANDS.length, (nextRand() % 40) - 20);
            break;
          case 12:
            state = applyEqPreset(state, EQ_PRESET_NAMES[nextRand() % EQ_PRESET_NAMES.length]);
            break;
          case 13:
            state = toggleEq(state);
            break;
          case 14:
            state = setSkin(state, SKINS[nextRand() % SKINS.length]);
            break;
          case 15:
            state = cycleVisualMode(state);
            if (state.localTracks.length < 3) {
              state = addLocalTrack(state, {
                id: `bot-${session}-${step}`,
                title: `BotTrack_${step}.mp3`,
                durationSec: 45,
                objectUrl: `blob:bot-${session}-${step}`,
                isLocal: true,
              });
            }
            break;
        }

        // Invariants checked after EVERY single action
        const newLen = playlistLength(state);
        expect(state.trackIndex).toBeGreaterThanOrEqual(0);
        expect(state.trackIndex).toBeLessThan(newLen);
        expect(Number.isFinite(state.volume)).toBe(true);
        expect(state.volume).toBeGreaterThanOrEqual(0);
        expect(state.volume).toBeLessThanOrEqual(1);
        expect(Number.isFinite(state.preamp)).toBe(true);
        expect(state.preamp).toBeGreaterThanOrEqual(EQ_MIN_DB);
        expect(state.preamp).toBeLessThanOrEqual(EQ_MAX_DB);
        expect(state.eq).toHaveLength(EQ_BANDS.length);
        for (let b = 0; b < state.eq.length; b++) {
          expect(Number.isFinite(state.eq[b])).toBe(true);
          expect(state.eq[b]).toBeGreaterThanOrEqual(EQ_MIN_DB);
          expect(state.eq[b]).toBeLessThanOrEqual(EQ_MAX_DB);
        }
        expect(Number.isFinite(timeSec)).toBe(true);

        const gain = effectiveGain(playing, osMuted, state.volume);
        expect(Number.isFinite(gain)).toBe(true);
        if (osMuted) {
          expect(gain).toBe(0);
        }
      }
    }
  });
});

describe('AmpDeck output and scheduling', () => {
  it('leaves quiet samples alone and never passes full scale', () => {
    const n = 4097;
    const curve = limiterCurve(n);
    const at = (x: number) => curve[Math.round(((x / LIMIT_RANGE + 1) / 2) * (n - 1))];
    expect(at(0)).toBe(0);
    expect(at(0.5)).toBeCloseTo(0.5, 2);
    expect(at(-0.5)).toBeCloseTo(-0.5, 2);
    for (let i = 0; i < n; i++) expect(Math.abs(curve[i])).toBeLessThanOrEqual(1);
    for (let i = 1; i < n; i++) expect(curve[i]).toBeGreaterThanOrEqual(curve[i - 1]);
  });

  it('queues only a short way ahead, however often it is asked', () => {
    let upTo = 0;
    for (let t = 0; t < 10; t += 0.035) {
      upTo = scheduleWindow(t, upTo, 60, false)?.to ?? upTo;
      expect(upTo - t).toBeLessThanOrEqual(LOOKAHEAD_SEC + 1e-9);
    }
  });

  it('drops what a stall skipped instead of playing it all at once', () => {
    expect(scheduleWindow(12, 5, 60, false)).toEqual({ from: 11.95, to: 12 + LOOKAHEAD_SEC });
    expect(scheduleWindow(12, 12.2, 60, true)?.to).toBeCloseTo(12 + HIDDEN_LOOKAHEAD_SEC);
    expect(scheduleWindow(59.99, 60, 60, false)).toBeNull();
  });
});
