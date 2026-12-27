/**
 * AmpDeck built-in synth compositions + dial-up handshake track.
 * Pure TypeScript pattern compiler: compact 16-step-per-bar notation compiled once at init
 * into time-sorted ScheduledNote[] and ScheduledDrum[] arrays. Zero DOM, zero WebAudio.
 */

export type VoiceChannel = 'lead' | 'bass' | 'arp' | 'pad';

export type DrumKind =
  | 'kick'
  | 'snare'
  | 'hat'
  | 'openhat'
  | 'clap'
  | 'tom'
  | 'crash'
  | 'rim';

export interface VoicePatch {
  readonly waveform: 'square' | 'sawtooth' | 'triangle' | 'sine';
  readonly attackSec: number;
  readonly decaySec: number;
  readonly sustainLevel: number;
  readonly releaseSec: number;
  readonly gain: number;
  readonly filterHz?: number;
  readonly filterQ?: number;
  readonly detuneCents?: number;
  readonly vibratoDepthCents?: number;
  readonly vibratoRateHz?: number;
}

export interface ScheduledNote {
  readonly timeSec: number;
  readonly durationSec: number;
  readonly midi: number;
  readonly velocity: number;
  readonly channel: VoiceChannel;
  readonly section: string;
}

export interface ScheduledDrum {
  readonly timeSec: number;
  readonly kind: DrumKind;
  readonly velocity: number;
  readonly pitchHz?: number;
  readonly section: string;
}

export interface TrackSection {
  readonly name: string;
  readonly startSec: number;
  readonly endSec: number;
  readonly bars: number;
}

export type ModemPhaseKind =
  | 'dialtone'
  | 'dtmf'
  | 'ringback'
  | 'answer'
  | 'v8bis'
  | 'v90'
  | 'connected';

export interface ModemPhase {
  readonly startSec: number;
  readonly endSec: number;
  readonly label: string;
  readonly kind: ModemPhaseKind;
  readonly freqs: readonly number[];
  readonly noise: number;
  readonly dtmfDigits?: string;
}

export interface TrackSpec {
  readonly id: string;
  readonly title: string;
  readonly artist: string;
  readonly mood: string;
  readonly bpm: number;
  readonly key: string;
  readonly scalePitchClasses: readonly number[];
  readonly durationSec: number;
  readonly isModem?: boolean;
  readonly patches: Readonly<Record<VoiceChannel, VoicePatch>>;
  readonly sections: readonly TrackSection[];
  readonly notes: readonly ScheduledNote[];
  readonly drums: readonly ScheduledDrum[];
  readonly modemPhases?: readonly ModemPhase[];
}

export interface TrackSummary {
  readonly id: string;
  readonly title: string;
  readonly mood: string;
  readonly bpm: number;
  readonly key: string;
  readonly durationSec: number;
  readonly isModem?: boolean;
  readonly isLocal?: false;
}

const NOTE_BASE: Readonly<Record<string, number>> = {
  C: 0,
  'C#': 1,
  Db: 1,
  D: 2,
  'D#': 3,
  Eb: 3,
  E: 4,
  F: 5,
  'F#': 6,
  Gb: 6,
  G: 7,
  'G#': 8,
  Ab: 8,
  A: 9,
  'A#': 10,
  Bb: 10,
  B: 11,
};

const MIDI_CACHE = new Map<string, number>();

/** Parse note string like "C5", "Eb4", "F#3" into MIDI note number. */
export function parseNoteMidi(token: string): number {
  const cached = MIDI_CACHE.get(token);
  if (cached !== undefined) return cached;
  const match = /^([A-G][#b]?)(-?\d)$/.exec(token);
  if (!match) {
    throw new Error(`Invalid note token: "${token}"`);
  }
  const pc = NOTE_BASE[match[1]];
  if (pc === undefined) {
    throw new Error(`Unknown pitch class in "${token}"`);
  }
  const octave = Number(match[2]);
  const midi = (octave + 1) * 12 + pc;
  MIDI_CACHE.set(token, midi);
  return midi;
}

interface DrumBarSpec {
  readonly k?: string; // kick: 'x'=full, 'o'=soft
  readonly s?: string; // snare: 'x'=full, 'g'=ghost, 'r'=roll
  readonly h?: string; // hat: 'x'=closed, 'O'=open
  readonly c?: string; // clap: 'x'=full
  readonly t?: string; // tom: 'l'=low 95Hz, 'm'=mid 135Hz, 'h'=high 185Hz
  readonly x?: string; // crash: 'x'=crash
  readonly r?: string; // rim: 'x'=rimshot
}

interface BarSpec {
  readonly lead?: string;
  readonly bass?: string;
  readonly arp?: string;
  readonly pad?: readonly string[];
  readonly drums?: DrumBarSpec;
}

interface SectionSpec {
  readonly name: string;
  readonly velocity?: number;
  readonly bars: readonly BarSpec[];
}

interface MutableNote {
  timeSec: number;
  durationSec: number;
  midi: number;
  velocity: number;
  channel: VoiceChannel;
  section: string;
}

const STEPS_PER_BAR = 16;

function compactDrumGrid(pattern: string): string {
  return pattern.replace(/\s+/g, '');
}

/** Generate a 16-step pattern string from a chord array and step-index template (-1 = rest). */
function arpSeq(chord: readonly string[], template: readonly number[]): string {
  const out: string[] = [];
  for (let i = 0; i < STEPS_PER_BAR; i++) {
    const idx = template[i] ?? -1;
    if (idx < 0) {
      out.push('-');
    } else {
      out.push(chord[idx % chord.length]);
    }
  }
  return out.join(' ');
}

/** Build 16-step stabs where '+' joins simultaneous notes on a step, e.g. "- - - - B3+D4+G4 ...". */
function polkaStabs(chord: readonly string[], steps: readonly number[] = [4, 12]): string {
  const joined = chord.join('+');
  const stepSet = new Set(steps);
  const out: string[] = [];
  for (let i = 0; i < STEPS_PER_BAR; i++) {
    out.push(stepSet.has(i) ? joined : '-');
  }
  return out.join(' ');
}

/** Compile declarative sections into sorted ScheduledNote[] and ScheduledDrum[]. */
function compileTrack(
  meta: Omit<TrackSpec, 'durationSec' | 'sections' | 'notes' | 'drums'>,
  sectionSpecs: readonly SectionSpec[],
): TrackSpec {
  const stepSec = 60 / meta.bpm / 4;
  const barSec = stepSec * STEPS_PER_BAR;
  const notes: ScheduledNote[] = [];
  const drums: ScheduledDrum[] = [];
  const sections: TrackSection[] = [];

  const activeSingle: Record<'lead' | 'bass' | 'arp', MutableNote | null> = {
    lead: null,
    bass: null,
    arp: null,
  };
  let activeChordArp: MutableNote[] = [];

  const closeActive = (ch: 'lead' | 'bass' | 'arp', atSec: number, gateRatio = 0.92): void => {
    if (ch === 'arp' && activeChordArp.length > 0) {
      for (const n of activeChordArp) {
        const raw = atSec - n.timeSec;
        n.durationSec = Math.max(stepSec * 0.45, raw * gateRatio);
        notes.push(n);
      }
      activeChordArp = [];
    }
    const cur = activeSingle[ch];
    if (cur) {
      const raw = atSec - cur.timeSec;
      cur.durationSec = Math.max(stepSec * 0.45, raw * gateRatio);
      notes.push(cur);
      activeSingle[ch] = null;
    }
  };

  let barCursor = 0;

  for (const sec of sectionSpecs) {
    const secStart = barCursor * barSec;
    const secVel = sec.velocity ?? 0.85;

    for (const bar of sec.bars) {
      const barStartSec = barCursor * barSec;

      // Mono/chord-token channels: lead, bass, arp
      const channels: readonly ('lead' | 'bass' | 'arp')[] = ['lead', 'bass', 'arp'];
      for (const ch of channels) {
        const pattern = bar[ch];
        if (!pattern) {
          closeActive(ch, barStartSec, 0.95);
          continue;
        }
        const tokens = pattern.trim().split(/\s+/);
        for (let step = 0; step < STEPS_PER_BAR; step++) {
          const tok = tokens[step] ?? '-';
          const t = barStartSec + step * stepSec;
          if (tok === '~') {
            continue;
          }
          closeActive(ch, t, ch === 'arp' ? 0.84 : 0.92);
          if (tok === '-') {
            continue;
          }
          const vel =
            ch === 'lead'
              ? Math.min(1, secVel * (step % 4 === 0 ? 1.0 : 0.9))
              : ch === 'bass'
                ? Math.min(1, secVel * (step % 4 === 0 ? 0.98 : 0.86))
                : Math.min(1, secVel * 0.72);

          if (tok.includes('+')) {
            const parts = tok.split('+');
            for (const p of parts) {
              activeChordArp.push({
                timeSec: t,
                durationSec: stepSec * 0.84,
                midi: parseNoteMidi(p),
                velocity: vel,
                channel: ch,
                section: sec.name,
              });
            }
          } else {
            activeSingle[ch] = {
              timeSec: t,
              durationSec: stepSec * 0.92,
              midi: parseNoteMidi(tok),
              velocity: vel,
              channel: ch,
              section: sec.name,
            };
          }
        }
      }

      // Polyphonic sustained pad chords (held across the full bar)
      if (bar.pad && bar.pad.length > 0) {
        const padVel = Math.min(1, secVel * 0.62);
        for (const pTok of bar.pad) {
          notes.push({
            timeSec: barStartSec,
            durationSec: barSec * 0.97,
            midi: parseNoteMidi(pTok),
            velocity: padVel,
            channel: 'pad',
            section: sec.name,
          });
        }
      }

      // Drums
      if (bar.drums) {
        const d = bar.drums;
        const layers: readonly [keyof DrumBarSpec, string | undefined][] = [
          ['k', d.k],
          ['s', d.s],
          ['h', d.h],
          ['c', d.c],
          ['t', d.t],
          ['x', d.x],
          ['r', d.r],
        ];
        for (const [layer, raw] of layers) {
          if (!raw) continue;
          const grid = compactDrumGrid(raw);
          for (let step = 0; step < STEPS_PER_BAR && step < grid.length; step++) {
            const ch = grid[step];
            if (ch === '.' || ch === '-') continue;
            const t = barStartSec + step * stepSec;
            if (layer === 'k') {
              drums.push({
                timeSec: t,
                kind: 'kick',
                velocity: ch === 'o' ? 0.62 : 0.96,
                section: sec.name,
              });
            } else if (layer === 's') {
              drums.push({
                timeSec: t,
                kind: 'snare',
                velocity: ch === 'g' ? 0.42 : ch === 'r' ? 0.78 : 0.9,
                section: sec.name,
              });
            } else if (layer === 'h') {
              drums.push({
                timeSec: t,
                kind: ch === 'O' ? 'openhat' : 'hat',
                velocity: ch === 'O' ? 0.68 : step % 2 === 0 ? 0.52 : 0.36,
                section: sec.name,
              });
            } else if (layer === 'c') {
              drums.push({
                timeSec: t,
                kind: 'clap',
                velocity: 0.85,
                section: sec.name,
              });
            } else if (layer === 't') {
              const pitchHz = ch === 'h' ? 190 : ch === 'm' ? 140 : 96;
              drums.push({
                timeSec: t,
                kind: 'tom',
                velocity: 0.86,
                pitchHz,
                section: sec.name,
              });
            } else if (layer === 'x') {
              drums.push({
                timeSec: t,
                kind: 'crash',
                velocity: 0.88,
                section: sec.name,
              });
            } else if (layer === 'r') {
              drums.push({
                timeSec: t,
                kind: 'rim',
                velocity: ch === 'g' ? 0.36 : 0.68,
                section: sec.name,
              });
            }
          }
        }
      }

      barCursor++;
    }

    const secEnd = barCursor * barSec;
    sections.push({
      name: sec.name,
      startSec: secStart,
      endSec: secEnd,
      bars: sec.bars.length,
    });
  }

  const totalSec = barCursor * barSec;
  closeActive('lead', totalSec, 0.96);
  closeActive('bass', totalSec, 0.96);
  closeActive('arp', totalSec, 0.92);

  notes.sort((a, b) => a.timeSec - b.timeSec || a.midi - b.midi);
  drums.sort((a, b) => a.timeSec - b.timeSec);

  return {
    ...meta,
    durationSec: totalSec,
    sections,
    notes,
    drums,
  };
}

// ---------------------------------------------------------------------------
// Shared drum pattern building blocks
// ---------------------------------------------------------------------------

const CHIP_GROOVE: DrumBarSpec = {
  k: 'x..o..x.o.x.....',
  s: '....x.......x...',
  h: 'x.x.x.x.x.x.x.O.',
};

const CHIP_FILL: DrumBarSpec = {
  k: 'x..o..x.........',
  s: '....x.....x.x...',
  h: 'x.x.x.x.........',
  t: '..........hhmmll',
};

const TRANCE_GROOVE: DrumBarSpec = {
  k: 'x...x...x...x...',
  h: '..O...O...O...O.',
  c: '....x.......x...',
};

const TRANCE_FILL: DrumBarSpec = {
  k: 'x...x...x.......',
  h: '..O...O.........',
  c: '....x.....x.x...',
  s: '..........rrrrrr',
};

const LOFI_GROOVE: DrumBarSpec = {
  k: 'x......o..x.....',
  h: 'x.x.x.x.x.x.x.O.',
  r: '....x.......x..g',
};

const LOFI_FILL: DrumBarSpec = {
  k: 'x......o........',
  h: 'x.x.x.x.x.......',
  r: '....x...........',
  t: '..........h.m.ll',
};

const ARCADE_GROOVE: DrumBarSpec = {
  k: 'x...o...x..ox...',
  s: '....x.......x...',
  h: 'x.x.x.x.x.x.x.x.',
};

const ARCADE_FILL: DrumBarSpec = {
  k: 'x...o...x.......',
  s: '....x.....xx....',
  h: 'x.x.x.x.........',
  t: '............hhml',
};

const POLKA_GROOVE: DrumBarSpec = {
  k: 'x.......x.......',
  s: '....x.......x...',
  h: '..x...x...x...x.',
};

const POLKA_FILL: DrumBarSpec = {
  k: 'x.......x.......',
  s: '....x.....x.x...',
  h: '..x...x.........',
  t: '............hmml',
};

const SUMMER_GROOVE: DrumBarSpec = {
  k: 'x.....o.x..o....',
  c: '....x.......x...',
  h: 'x.x.x.O.x.x.x.O.',
};

const SUMMER_FILL: DrumBarSpec = {
  k: 'x.....o.x.......',
  c: '....x.....x.....',
  h: 'x.x.x.O.........',
  t: '...........hhmml',
};

// ---------------------------------------------------------------------------
// 1. Silicon Breeze — 136 BPM, C minor, Keygen / Tracker Chiptune (36 bars ~63.5s)
// ---------------------------------------------------------------------------
const SB_ARP_UP = [0, 1, 2, 1, 0, 1, 2, 3, 2, 1, 0, 1, 2, 3, 2, 1];
const SB_ARP_BOUNCE = [0, 2, 1, 2, 0, 2, 3, 2, 0, 1, 2, 1, 3, 2, 1, 0];

const SB_CM = ['C4', 'Eb4', 'G4', 'C5'];
const SB_AB = ['Ab3', 'C4', 'Eb4', 'Ab4'];
const SB_FM = ['F3', 'Ab3', 'C4', 'F4'];
const SB_G7 = ['G3', 'B3', 'D4', 'F4'];
const SB_EB = ['Eb4', 'G4', 'Bb4', 'Eb5'];
const SB_BB = ['Bb3', 'D4', 'F4', 'Bb4'];

const SB_BASS = {
  Cm: 'C2 C3 C2 C3 Eb2 C3 G2 C3 C2 C3 C2 C3 G2 Eb2 D2 C2',
  Ab: 'Ab1 Ab2 Ab1 Ab2 C2 Ab2 Eb2 Ab2 Ab1 Ab2 Ab1 Ab2 Eb2 C2 Bb1 Ab1',
  Fm: 'F1 F2 F1 F2 Ab1 F2 C2 F2 F1 F2 F1 F2 C2 Ab1 G1 F1',
  G7: 'G1 G2 G1 G2 B1 G2 D2 G2 G1 G2 B1 D2 F2 D2 B1 G1',
  Eb: 'Eb2 Eb3 Eb2 Eb3 G2 Eb3 Bb2 Eb3 Eb2 Eb3 Eb2 Eb3 Bb2 G2 F2 Eb2',
  Bb: 'Bb1 Bb2 Bb1 Bb2 D2 Bb2 F2 Bb2 Bb1 Bb2 Bb1 Bb2 F2 D2 C2 Bb1',
};

const SILICON_BREEZE: TrackSpec = compileTrack(
  {
    id: 'silicon-breeze',
    title: 'Silicon Breeze',
    artist: 'AmpDeck Tracker Unit',
    mood: 'Tracker',
    bpm: 136,
    key: 'C minor',
    scalePitchClasses: [0, 2, 3, 5, 7, 8, 10, 11],
    patches: {
      lead: {
        waveform: 'square',
        attackSec: 0.004,
        decaySec: 0.14,
        sustainLevel: 0.55,
        releaseSec: 0.07,
        gain: 0.24,
        filterHz: 4600,
      },
      bass: {
        waveform: 'sawtooth',
        attackSec: 0.003,
        decaySec: 0.1,
        sustainLevel: 0.65,
        releaseSec: 0.05,
        gain: 0.3,
        filterHz: 1150,
      },
      arp: {
        waveform: 'square',
        attackSec: 0.002,
        decaySec: 0.07,
        sustainLevel: 0.2,
        releaseSec: 0.04,
        gain: 0.13,
        filterHz: 3400,
      },
      pad: {
        waveform: 'triangle',
        attackSec: 0.04,
        decaySec: 0.18,
        sustainLevel: 0.68,
        releaseSec: 0.22,
        gain: 0.14,
        filterHz: 1900,
      },
    },
  },
  [
    {
      name: 'intro',
      velocity: 0.72,
      bars: [
        {
          arp: arpSeq(SB_CM, SB_ARP_UP),
          pad: ['C4', 'G4'],
          drums: { h: '..x...x...x...x.' },
        },
        {
          arp: arpSeq(SB_AB, SB_ARP_UP),
          pad: ['Ab3', 'Eb4'],
          drums: { h: '..x...x...x...x.' },
        },
        {
          arp: arpSeq(SB_FM, SB_ARP_UP),
          bass: 'F1 - - - F2 - - - F1 - - - C2 - - -',
          pad: ['F3', 'C4'],
          drums: { k: 'x.......x.......', h: 'x.x.x.x.x.x.x.x.' },
        },
        {
          arp: arpSeq(SB_G7, SB_ARP_UP),
          bass: 'G1 - - - G2 - - - B1 - D2 - F2 - - -',
          pad: ['G3', 'D4'],
          drums: { k: 'x.......x.......', s: '....x.......x...', t: '............hhml' },
        },
      ],
    },
    {
      name: 'themeA',
      velocity: 0.86,
      bars: [
        // Call phrase 1 (bars 1-2): lands on D5 (2nd degree)
        {
          lead: 'G5 ~ - G5 Eb5 - F5 - G5 ~ - Bb5 G5 - - -',
          bass: SB_BASS.Cm,
          arp: arpSeq(SB_CM, SB_ARP_UP),
          pad: ['C4', 'Eb4', 'G4'],
          drums: { ...CHIP_GROOVE, x: 'x...............' },
        },
        {
          lead: 'Ab5 ~ - G5 F5 - Eb5 - D5 ~ ~ - - - - -',
          bass: SB_BASS.Ab,
          arp: arpSeq(SB_AB, SB_ARP_UP),
          pad: ['Ab3', 'C4', 'Eb4'],
          drums: CHIP_GROOVE,
        },
        // Answer phrase 1 (bars 3-4): resolves to C5
        {
          lead: 'F5 ~ - F5 Eb5 - D5 - Eb5 ~ - F5 G5 - - -',
          bass: SB_BASS.Fm,
          arp: arpSeq(SB_FM, SB_ARP_UP),
          pad: ['F3', 'Ab3', 'C4'],
          drums: CHIP_GROOVE,
        },
        {
          lead: 'D5 ~ - B4 D5 - F5 - Eb5 - D5 - C5 ~ - -',
          bass: SB_BASS.G7,
          arp: arpSeq(SB_G7, SB_ARP_UP),
          pad: ['G3', 'B3', 'D4'],
          drums: CHIP_FILL,
        },
        // Call phrase 2 (bars 5-6): reaches C6
        {
          lead: 'G5 ~ - C6 Bb5 - G5 - Eb5 ~ - G5 Bb5 - - -',
          bass: SB_BASS.Cm,
          arp: arpSeq(SB_CM, SB_ARP_BOUNCE),
          pad: ['C4', 'Eb4', 'G4'],
          drums: CHIP_GROOVE,
        },
        {
          lead: 'C6 ~ - Bb5 Ab5 - G5 - F5 ~ - Eb5 D5 - - -',
          bass: SB_BASS.Ab,
          arp: arpSeq(SB_AB, SB_ARP_BOUNCE),
          pad: ['Ab3', 'C4', 'Eb4'],
          drums: CHIP_GROOVE,
        },
        // Answer phrase 2 (bars 7-8)
        {
          lead: 'Ab5 ~ - G5 F5 - Eb5 - D5 ~ - Eb5 F5 - G5 -',
          bass: SB_BASS.Fm,
          arp: arpSeq(SB_FM, SB_ARP_BOUNCE),
          pad: ['F3', 'Ab3', 'C4'],
          drums: CHIP_GROOVE,
        },
        {
          lead: 'G5 ~ - F5 D5 - B4 - C5 ~ ~ ~ - - - -',
          bass: SB_BASS.G7,
          arp: arpSeq(SB_G7, SB_ARP_BOUNCE),
          pad: ['G3', 'B3', 'F4'],
          drums: CHIP_FILL,
        },
      ],
    },
    {
      name: 'themeB',
      velocity: 0.89,
      bars: [
        // Bright Eb major lift (Eb -> Bb -> Cm -> G7)
        {
          lead: 'Bb5 ~ - G5 Eb5 - G5 - Bb5 ~ - Eb6 D6 - - -',
          bass: SB_BASS.Eb,
          arp: arpSeq(SB_EB, SB_ARP_UP),
          pad: ['Eb4', 'G4', 'Bb4'],
          drums: { ...CHIP_GROOVE, x: 'x...............' },
        },
        {
          lead: 'F5 ~ - Bb5 A5 - Bb5 - D6 ~ - C6 Bb5 - - -',
          bass: SB_BASS.Bb,
          arp: arpSeq(SB_BB, SB_ARP_UP),
          pad: ['Bb3', 'D4', 'F4'],
          drums: CHIP_GROOVE,
        },
        {
          lead: 'G5 ~ - Eb5 C5 - Eb5 - G5 ~ - C6 Bb5 - G5 -',
          bass: SB_BASS.Cm,
          arp: arpSeq(SB_CM, SB_ARP_UP),
          pad: ['C4', 'Eb4', 'G4'],
          drums: CHIP_GROOVE,
        },
        {
          lead: 'F5 ~ - G5 D5 - B4 - G4 ~ - B4 D5 - G5 -',
          bass: SB_BASS.G7,
          arp: arpSeq(SB_G7, SB_ARP_UP),
          pad: ['G3', 'B3', 'D4'],
          drums: CHIP_FILL,
        },
        // Repeat with expressive turnaround back to buildup
        {
          lead: 'Eb5 ~ - G5 Bb5 - Eb6 - D6 ~ - C6 Bb5 - G5 -',
          bass: SB_BASS.Eb,
          arp: arpSeq(SB_EB, SB_ARP_BOUNCE),
          pad: ['Eb4', 'G4', 'Bb4'],
          drums: CHIP_GROOVE,
        },
        {
          lead: 'F5 ~ - D5 Bb4 - D5 - F5 ~ - Bb5 A5 - F5 -',
          bass: SB_BASS.Bb,
          arp: arpSeq(SB_BB, SB_ARP_BOUNCE),
          pad: ['Bb3', 'D4', 'F4'],
          drums: CHIP_GROOVE,
        },
        {
          lead: 'Eb5 ~ - G5 C6 - Bb5 - Ab5 ~ - G5 F5 - Eb5 -',
          bass: SB_BASS.Cm,
          arp: arpSeq(SB_CM, SB_ARP_BOUNCE),
          pad: ['C4', 'Eb4', 'G4'],
          drums: CHIP_GROOVE,
        },
        {
          lead: 'D5 ~ - Eb5 F5 - G5 - B5 ~ ~ - G5 - - -',
          bass: SB_BASS.G7,
          arp: arpSeq(SB_G7, SB_ARP_BOUNCE),
          pad: ['G3', 'B3', 'F4'],
          drums: CHIP_FILL,
        },
      ],
    },
    {
      name: 'buildup',
      velocity: 0.84,
      bars: [
        {
          arp: arpSeq(SB_FM, SB_ARP_UP),
          pad: ['F4', 'Ab4', 'C5'],
          drums: { s: 'x...x...x...x...', h: '..x...x...x...x.' },
        },
        {
          arp: arpSeq(SB_CM, SB_ARP_UP),
          pad: ['C4', 'Eb4', 'G4'],
          drums: { s: 'x...x...x...x...', h: 'x.x.x.x.x.x.x.x.' },
        },
        {
          lead: 'G5 - - - Ab5 - - - Bb5 - - - C6 - - -',
          arp: arpSeq(SB_AB, SB_ARP_BOUNCE),
          pad: ['Ab3', 'Eb4', 'Ab4'],
          drums: { s: 'x.x.x.x.x.x.x.x.', h: 'x.x.x.x.x.x.x.x.' },
        },
        {
          lead: 'D6 - - - B5 - - - G5 - B5 - D6 - - -',
          arp: arpSeq(SB_G7, SB_ARP_BOUNCE),
          pad: ['G3', 'D4', 'G4'],
          drums: { s: 'rrrrrrrrrrrrrrrr', t: '............hhml' },
        },
      ],
    },
    {
      name: 'drop',
      velocity: 0.98,
      bars: [
        {
          lead: 'C6 ~ - G5 Eb5 - G5 - C6 ~ - D6 Eb6 - C6 -',
          bass: SB_BASS.Cm,
          arp: arpSeq(SB_CM, SB_ARP_BOUNCE),
          pad: ['Eb4', 'G4', 'C5'],
          drums: { ...CHIP_GROOVE, x: 'x...............', c: '....x.......x...' },
        },
        {
          lead: 'Ab5 ~ - Eb5 C5 - Eb5 - Ab5 ~ - Bb5 C6 - Ab5 -',
          bass: SB_BASS.Ab,
          arp: arpSeq(SB_AB, SB_ARP_BOUNCE),
          pad: ['C4', 'Eb4', 'Ab4'],
          drums: { ...CHIP_GROOVE, c: '....x.......x...' },
        },
        {
          lead: 'F5 ~ - C6 Bb5 - Ab5 - G5 ~ - F5 Eb5 - D5 -',
          bass: SB_BASS.Fm,
          arp: arpSeq(SB_FM, SB_ARP_BOUNCE),
          pad: ['Ab3', 'C4', 'F4'],
          drums: { ...CHIP_GROOVE, c: '....x.......x...' },
        },
        {
          lead: 'G5 ~ - B5 D6 - B5 - G5 ~ - F5 D5 - B4 -',
          bass: SB_BASS.G7,
          arp: arpSeq(SB_G7, SB_ARP_BOUNCE),
          pad: ['B3', 'D4', 'G4'],
          drums: CHIP_FILL,
        },
        {
          lead: 'C6 ~ - Eb6 D6 - C6 - Bb5 ~ - G5 Eb5 - G5 -',
          bass: SB_BASS.Cm,
          arp: arpSeq(SB_CM, SB_ARP_UP),
          pad: ['Eb4', 'G4', 'C5'],
          drums: { ...CHIP_GROOVE, x: 'x...............', c: '....x.......x...' },
        },
        {
          lead: 'Ab5 ~ - C6 Bb5 - Ab5 - G5 ~ - Eb5 C5 - Eb5 -',
          bass: SB_BASS.Ab,
          arp: arpSeq(SB_AB, SB_ARP_UP),
          pad: ['C4', 'Eb4', 'Ab4'],
          drums: { ...CHIP_GROOVE, c: '....x.......x...' },
        },
        {
          lead: 'F5 ~ - Ab5 C6 - Eb6 - D6 ~ - C6 B5 - G5 -',
          bass: SB_BASS.Fm,
          arp: arpSeq(SB_FM, SB_ARP_UP),
          pad: ['Ab3', 'C4', 'F4'],
          drums: { ...CHIP_GROOVE, c: '....x.......x...' },
        },
        {
          lead: 'D6 ~ - B5 G5 - D5 - C5 ~ ~ ~ - - - -',
          bass: SB_BASS.G7,
          arp: arpSeq(SB_G7, SB_ARP_UP),
          pad: ['G3', 'B3', 'D4'],
          drums: CHIP_FILL,
        },
      ],
    },
    {
      name: 'outro',
      velocity: 0.72,
      bars: [
        {
          lead: 'Ab5 ~ - G5 F5 - Eb5 - D5 ~ - - - - - -',
          bass: SB_BASS.Fm,
          arp: arpSeq(SB_FM, SB_ARP_UP),
          pad: ['F3', 'Ab3', 'C4'],
          drums: CHIP_GROOVE,
        },
        {
          lead: 'G5 ~ - F5 D5 - B4 - G4 ~ - - - - - -',
          bass: SB_BASS.G7,
          arp: arpSeq(SB_G7, SB_ARP_UP),
          pad: ['G3', 'B3', 'D4'],
          drums: { k: 'x.......x.......', s: '....x.......x...', h: 'x.x.x.x.' },
        },
        {
          lead: 'Eb5 ~ - F5 G5 - Bb5 - C6 ~ ~ ~ - - - -',
          bass: 'C2 - - - C3 - - - G2 - - - Eb2 - - -',
          arp: arpSeq(SB_CM, SB_ARP_UP),
          pad: ['C4', 'Eb4', 'G4'],
          drums: { h: 'x...x...x.......', x: 'x...............' },
        },
        {
          lead: 'C5 ~ ~ ~ ~ ~ ~ ~ - - - - - - - -',
          bass: 'C2 ~ ~ ~ ~ ~ ~ ~ - - - - - - - -',
          pad: ['C4', 'Eb4', 'G4'],
          drums: { x: 'x...............' },
        },
      ],
    },
  ],
);

// ---------------------------------------------------------------------------
// 2. Neon Horizon — 138 BPM, A minor, Uplifting Trance (42 bars ~73.0s)
//    Features a dedicated 12-bar build-up (~20.87 s) into a 12-bar euphoric drop
// ---------------------------------------------------------------------------
const TR_AM = ['A4', 'C5', 'E5', 'A5'];
const TR_F = ['F4', 'A4', 'C5', 'F5'];
const TR_C = ['C4', 'E4', 'G4', 'C5'];
const TR_G = ['G4', 'B4', 'D5', 'G5'];
const TR_DM = ['D4', 'F4', 'A4', 'D5'];
const TR_E7 = ['E4', 'G#4', 'B4', 'D5'];

const TR_ARP_ROLL = [0, 1, 2, 1, 2, 3, 2, 1, 0, 1, 2, 1, 2, 3, 2, 0];
const TR_ARP_CLIMB = [0, 1, 2, 3, 0, 1, 2, 3, 1, 2, 3, 2, 0, 1, 2, 3];

function tranceBass(root: string, oct: string): string {
  return `- ${root} ${oct} - - ${root} ${oct} - - ${root} ${oct} - - ${root} ${oct} -`;
}

const NEON_HORIZON: TrackSpec = compileTrack(
  {
    id: 'neon-horizon',
    title: 'Neon Horizon',
    artist: 'AmpDeck Trance Works',
    mood: 'Trance',
    bpm: 138,
    key: 'A minor',
    scalePitchClasses: [9, 11, 0, 2, 4, 5, 7, 8],
    patches: {
      lead: {
        waveform: 'sawtooth',
        attackSec: 0.01,
        decaySec: 0.16,
        sustainLevel: 0.72,
        releaseSec: 0.18,
        gain: 0.25,
        detuneCents: 10,
        filterHz: 4200,
      },
      bass: {
        waveform: 'sawtooth',
        attackSec: 0.004,
        decaySec: 0.09,
        sustainLevel: 0.5,
        releaseSec: 0.05,
        gain: 0.31,
        filterHz: 960,
      },
      arp: {
        waveform: 'triangle',
        attackSec: 0.003,
        decaySec: 0.09,
        sustainLevel: 0.18,
        releaseSec: 0.06,
        gain: 0.16,
        filterHz: 3300,
      },
      pad: {
        waveform: 'sawtooth',
        attackSec: 0.16,
        decaySec: 0.28,
        sustainLevel: 0.78,
        releaseSec: 0.36,
        gain: 0.14,
        detuneCents: 12,
        filterHz: 1500,
      },
    },
  },
  [
    {
      name: 'intro',
      velocity: 0.72,
      bars: [
        {
          bass: tranceBass('A1', 'A2'),
          pad: ['A3', 'E4'],
          drums: { h: '..O...O...O...O.' },
        },
        {
          bass: tranceBass('F1', 'F2'),
          pad: ['F3', 'C4'],
          drums: { h: '..O...O...O...O.' },
        },
        {
          bass: tranceBass('C2', 'C3'),
          pad: ['C4', 'G4'],
          drums: { k: 'x...x...x...x...', h: '..O...O...O...O.' },
        },
        {
          bass: tranceBass('G1', 'G2'),
          pad: ['G3', 'D4'],
          drums: { k: 'x...x...x...x...', h: '..O...O...O...O.', t: '............hmml' },
        },
      ],
    },
    {
      name: 'themeA',
      velocity: 0.85,
      bars: [
        {
          lead: 'E5 ~ - C5 ~ - A4 - E5 ~ - C5 ~ - A4 -',
          bass: tranceBass('A1', 'A2'),
          arp: arpSeq(TR_AM, TR_ARP_ROLL),
          pad: ['A3', 'C4', 'E4'],
          drums: { ...TRANCE_GROOVE, x: 'x...............' },
        },
        {
          lead: 'F5 ~ - C5 ~ - A4 - F5 ~ - C5 ~ - A4 -',
          bass: tranceBass('F1', 'F2'),
          arp: arpSeq(TR_F, TR_ARP_ROLL),
          pad: ['F3', 'A3', 'C4'],
          drums: TRANCE_GROOVE,
        },
        {
          lead: 'E5 ~ - G5 ~ - E5 - C5 ~ - E5 ~ - G5 -',
          bass: tranceBass('C2', 'C3'),
          arp: arpSeq(TR_C, TR_ARP_ROLL),
          pad: ['C4', 'E4', 'G4'],
          drums: TRANCE_GROOVE,
        },
        {
          lead: 'D5 ~ - B4 ~ - G4 - D5 ~ - B4 ~ - - -',
          bass: tranceBass('G1', 'G2'),
          arp: arpSeq(TR_G, TR_ARP_ROLL),
          pad: ['G3', 'B3', 'D4'],
          drums: TRANCE_FILL,
        },
        {
          lead: 'A5 ~ - E5 ~ - C5 - E5 ~ - A5 ~ - G5 -',
          bass: tranceBass('A1', 'A2'),
          arp: arpSeq(TR_AM, TR_ARP_ROLL),
          pad: ['A3', 'C4', 'E4'],
          drums: TRANCE_GROOVE,
        },
        {
          lead: 'F5 ~ - C5 ~ - A4 - F5 ~ - G5 ~ - A5 -',
          bass: tranceBass('F1', 'F2'),
          arp: arpSeq(TR_F, TR_ARP_ROLL),
          pad: ['F3', 'A3', 'C4'],
          drums: TRANCE_GROOVE,
        },
        {
          lead: 'G5 ~ - E5 ~ - C5 - D5 ~ - B4 ~ - G4 -',
          bass: tranceBass('C2', 'C3'),
          arp: arpSeq(TR_C, TR_ARP_ROLL),
          pad: ['C4', 'E4', 'G4'],
          drums: TRANCE_GROOVE,
        },
        {
          lead: 'B4 ~ - D5 ~ - G5 - A5 ~ ~ ~ - - - -',
          bass: tranceBass('G1', 'G2'),
          arp: arpSeq(TR_G, TR_ARP_ROLL),
          pad: ['G3', 'B3', 'D4'],
          drums: TRANCE_FILL,
        },
      ],
    },
    // Long 12-bar build-up (~20.87 seconds) — kick drops out, shimmering pad + climbing arp + accelerating snare
    {
      name: 'buildup',
      velocity: 0.78,
      bars: [
        // Bars 1-4: emotional breakdown (Dm -> Am -> E7 -> Am)
        {
          lead: 'D5 ~ ~ ~ ~ - F5 - E5 ~ ~ ~ - - - -',
          arp: arpSeq(['D4', 'F4', 'A4', 'D5'], [0, -1, 1, -1, 2, -1, 3, -1, 2, -1, 1, -1, 0, -1, 2, -1]),
          pad: ['D4', 'F4', 'A4'],
        },
        {
          lead: 'C5 ~ ~ ~ ~ - E5 - A4 ~ ~ ~ - - - -',
          arp: arpSeq(['A3', 'C4', 'E4', 'A4'], [0, -1, 1, -1, 2, -1, 3, -1, 2, -1, 1, -1, 0, -1, 2, -1]),
          pad: ['A3', 'C4', 'E4'],
        },
        {
          lead: 'B4 ~ ~ ~ G#4 - B4 - E5 ~ ~ ~ - - - -',
          arp: arpSeq(TR_E7, [0, -1, 1, -1, 2, -1, 3, -1, 2, -1, 1, -1, 0, -1, 2, -1]),
          pad: ['E3', 'G#3', 'B3', 'D4'],
        },
        {
          lead: 'C5 ~ ~ ~ E5 - C5 - A4 ~ ~ ~ - - - -',
          arp: arpSeq(TR_AM, [0, -1, 1, -1, 2, -1, 3, -1, 2, -1, 1, -1, 0, -1, 2, -1]),
          pad: ['A3', 'C4', 'E4'],
        },
        // Bars 5-8: arp climbs + quarter-note snare pulse starts (Dm -> F -> G -> E7)
        {
          lead: 'F5 ~ - A5 ~ - D6 - A5 ~ ~ ~ - - - -',
          arp: arpSeq(TR_DM, TR_ARP_CLIMB),
          pad: ['D4', 'A4', 'D5'],
          drums: { s: 'x...x...x...x...', h: '..x...x...x...x.' },
        },
        {
          lead: 'C5 ~ - F5 ~ - A5 - C6 ~ ~ ~ - - - -',
          arp: arpSeq(TR_F, TR_ARP_CLIMB),
          pad: ['F4', 'C5', 'F5'],
          drums: { s: 'x...x...x...x...', h: '..x...x...x...x.' },
        },
        {
          lead: 'B5 ~ - G5 ~ - D5 - G5 ~ ~ ~ - - - -',
          arp: arpSeq(TR_G, TR_ARP_CLIMB),
          pad: ['G4', 'B4', 'D5'],
          drums: { s: 'x...x...x...x...', h: 'x.x.x.x.x.x.x.x.' },
        },
        {
          lead: 'G#5 ~ - E5 ~ - B4 - E5 ~ ~ ~ - - - -',
          arp: arpSeq(TR_E7, TR_ARP_CLIMB),
          pad: ['E4', 'G#4', 'B4'],
          drums: { s: 'x...x...x.x.x.x.', t: '............hmml' },
        },
        // Bars 9-12: intense 8th -> 16th snare roll into huge drop! (Am -> F -> G -> E7)
        {
          lead: 'A5 ~ - C6 ~ - E6 - C6 ~ ~ ~ - - - -',
          arp: arpSeq(['A4', 'C5', 'E5', 'A5'], TR_ARP_CLIMB),
          pad: ['A4', 'E5', 'A5'],
          drums: { s: 'x.x.x.x.x.x.x.x.', h: 'x.x.x.x.x.x.x.x.' },
        },
        {
          lead: 'F5 ~ - A5 ~ - C6 - A5 ~ ~ ~ - - - -',
          arp: arpSeq(['F4', 'A4', 'C5', 'F5'], TR_ARP_CLIMB),
          pad: ['F4', 'C5', 'F5'],
          drums: { s: 'x.x.x.x.x.x.x.x.', h: 'x.x.x.x.x.x.x.x.' },
        },
        {
          lead: 'G5 ~ - B5 ~ - D6 - B5 ~ ~ ~ - - - -',
          arp: arpSeq(['G4', 'B4', 'D5', 'G5'], TR_ARP_CLIMB),
          pad: ['G4', 'D5', 'G5'],
          drums: { s: 'rrrrrrrrrrrrrrrr', c: 'x...x...x...x...' },
        },
        {
          lead: 'E5 - G#5 - B5 - E6 - - - - - - - - -',
          arp: arpSeq(TR_E7, TR_ARP_CLIMB),
          pad: ['E4', 'G#4', 'B4', 'E5'],
          drums: { s: 'rrrrrrrrrrrr....', t: '........hhml....' },
        },
      ],
    },
    // 12-bar euphoric Drop
    {
      name: 'drop',
      velocity: 0.98,
      bars: [
        {
          lead: 'A5 ~ - G5 E5 - C5 - D5 ~ - E5 ~ ~ - -',
          bass: tranceBass('A1', 'A2'),
          arp: arpSeq(TR_AM, TR_ARP_CLIMB),
          pad: ['A4', 'C5', 'E5'],
          drums: { ...TRANCE_GROOVE, x: 'x...............' },
        },
        {
          lead: 'F5 ~ - E5 C5 - A4 - C5 ~ - D5 ~ ~ - -',
          bass: tranceBass('F1', 'F2'),
          arp: arpSeq(TR_F, TR_ARP_CLIMB),
          pad: ['F4', 'A4', 'C5'],
          drums: TRANCE_GROOVE,
        },
        {
          lead: 'E5 ~ - G5 C6 - B5 - G5 ~ - E5 ~ ~ - -',
          bass: tranceBass('C2', 'C3'),
          arp: arpSeq(TR_C, TR_ARP_CLIMB),
          pad: ['C4', 'E4', 'G4'],
          drums: TRANCE_GROOVE,
        },
        {
          lead: 'D5 ~ - B4 G4 - B4 - D5 ~ - E5 ~ ~ - -',
          bass: tranceBass('G1', 'G2'),
          arp: arpSeq(TR_G, TR_ARP_CLIMB),
          pad: ['G4', 'B4', 'D5'],
          drums: TRANCE_FILL,
        },
        {
          lead: 'A5 ~ - B5 C6 - E6 - D6 ~ - C6 B5 - A5 -',
          bass: tranceBass('A1', 'A2'),
          arp: arpSeq(TR_AM, TR_ARP_ROLL),
          pad: ['A4', 'C5', 'E5'],
          drums: { ...TRANCE_GROOVE, x: 'x...............' },
        },
        {
          lead: 'F5 ~ - G5 A5 - C6 - A5 ~ - F5 ~ ~ - -',
          bass: tranceBass('F1', 'F2'),
          arp: arpSeq(TR_F, TR_ARP_ROLL),
          pad: ['F4', 'A4', 'C5'],
          drums: TRANCE_GROOVE,
        },
        {
          lead: 'G5 ~ - A5 G5 - E5 - C5 ~ - E5 G5 - C6 -',
          bass: tranceBass('C2', 'C3'),
          arp: arpSeq(TR_C, TR_ARP_ROLL),
          pad: ['C4', 'E4', 'G4'],
          drums: TRANCE_GROOVE,
        },
        {
          lead: 'B5 ~ - G5 D5 - G5 - B5 ~ - G5 ~ ~ - -',
          bass: tranceBass('G1', 'G2'),
          arp: arpSeq(TR_G, TR_ARP_ROLL),
          pad: ['G4', 'B4', 'D5'],
          drums: TRANCE_FILL,
        },
        // Final 4-bar peak chorus (Am -> F -> G -> Am)
        {
          lead: 'E6 ~ - C6 A5 - E5 - A5 ~ - C6 E6 - C6 -',
          bass: tranceBass('A1', 'A2'),
          arp: arpSeq(TR_AM, TR_ARP_CLIMB),
          pad: ['A4', 'E5', 'A5'],
          drums: { ...TRANCE_GROOVE, x: 'x...............' },
        },
        {
          lead: 'F6 ~ - C6 A5 - F5 - C6 ~ - A5 ~ ~ - -',
          bass: tranceBass('F1', 'F2'),
          arp: arpSeq(TR_F, TR_ARP_CLIMB),
          pad: ['F4', 'C5', 'F5'],
          drums: TRANCE_GROOVE,
        },
        {
          lead: 'D6 ~ - B5 G5 - D5 - G5 ~ - B5 D6 - B5 -',
          bass: tranceBass('G1', 'G2'),
          arp: arpSeq(TR_G, TR_ARP_CLIMB),
          pad: ['G4', 'D5', 'G5'],
          drums: TRANCE_GROOVE,
        },
        {
          lead: 'A5 ~ ~ ~ - - - - - - - - - - - -',
          bass: tranceBass('A1', 'A2'),
          arp: arpSeq(TR_AM, TR_ARP_CLIMB),
          pad: ['A4', 'C5', 'E5'],
          drums: TRANCE_FILL,
        },
      ],
    },
    {
      name: 'outro',
      velocity: 0.72,
      bars: [
        {
          lead: 'E5 ~ - C5 ~ - A4 - E5 ~ - C5 ~ - A4 -',
          bass: tranceBass('A1', 'A2'),
          pad: ['A3', 'C4', 'E4'],
          drums: TRANCE_GROOVE,
        },
        {
          lead: 'F5 ~ - C5 ~ - A4 - F5 ~ - C5 ~ - A4 -',
          bass: tranceBass('F1', 'F2'),
          pad: ['F3', 'A3', 'C4'],
          drums: TRANCE_GROOVE,
        },
        {
          bass: tranceBass('C2', 'C3'),
          pad: ['C4', 'E4', 'G4'],
          drums: { k: 'x...x...x...x...', h: '..O...O...O...O.' },
        },
        {
          bass: tranceBass('G1', 'G2'),
          pad: ['G3', 'B3', 'D4'],
          drums: { k: 'x...x...x...x...', h: '..O...O.' },
        },
        {
          lead: 'A4 ~ ~ ~ ~ ~ ~ ~ - - - - - - - -',
          pad: ['A3', 'E4', 'A4'],
          drums: { x: 'x...............' },
        },
        {
          pad: ['A3', 'E4'],
        },
      ],
    },
  ],
);

// ---------------------------------------------------------------------------
// 3. Rain on CRT — 84 BPM, D Dorian, 2 AM Chill Synth (26 bars ~74.3s)
// ---------------------------------------------------------------------------
const RAIN_ARP_TPL = [0, -1, 1, -1, 2, -1, 3, -1, 2, -1, 1, -1, 3, -1, 2, -1];
const RAIN_DM9 = ['D4', 'F4', 'A4', 'E5'];
const RAIN_G13 = ['G3', 'B3', 'E4', 'F4'];
const RAIN_CMAJ7 = ['C4', 'E4', 'G4', 'B4'];
const RAIN_AM7 = ['A3', 'C4', 'E4', 'G4'];
const RAIN_BBMAJ7 = ['Bb3', 'D4', 'F4', 'A4'];
const RAIN_A7 = ['A3', 'C#4', 'E4', 'G4'];

const RAIN_ON_CRT: TrackSpec = compileTrack(
  {
    id: 'rain-on-crt',
    title: 'Rain on CRT',
    artist: 'AmpDeck Late Night',
    mood: 'Night',
    bpm: 84,
    key: 'D Dorian',
    scalePitchClasses: [2, 4, 5, 7, 9, 11, 0, 1],
    patches: {
      lead: {
        waveform: 'sine',
        attackSec: 0.014,
        decaySec: 0.25,
        sustainLevel: 0.55,
        releaseSec: 0.3,
        gain: 0.29,
      },
      bass: {
        waveform: 'triangle',
        attackSec: 0.012,
        decaySec: 0.2,
        sustainLevel: 0.72,
        releaseSec: 0.16,
        gain: 0.34,
        filterHz: 620,
      },
      arp: {
        waveform: 'triangle',
        attackSec: 0.008,
        decaySec: 0.18,
        sustainLevel: 0.2,
        releaseSec: 0.2,
        gain: 0.12,
        filterHz: 2200,
      },
      pad: {
        waveform: 'sine',
        attackSec: 0.24,
        decaySec: 0.35,
        sustainLevel: 0.76,
        releaseSec: 0.45,
        gain: 0.14,
      },
    },
  },
  [
    {
      name: 'intro',
      velocity: 0.68,
      bars: [
        {
          arp: arpSeq(RAIN_DM9, RAIN_ARP_TPL),
          pad: ['D4', 'F4', 'A4', 'C5'],
        },
        {
          arp: arpSeq(RAIN_G13, RAIN_ARP_TPL),
          pad: ['G3', 'B3', 'E4', 'F4'],
        },
        {
          arp: arpSeq(RAIN_CMAJ7, RAIN_ARP_TPL),
          bass: 'C2 ~ ~ - - - G2 - C3 ~ ~ - - - - -',
          pad: ['C4', 'E4', 'G4', 'B4'],
          drums: { h: 'x.x.x.x.x.x.x.x.' },
        },
        {
          arp: arpSeq(RAIN_AM7, RAIN_ARP_TPL),
          bass: 'A1 ~ ~ - - - E2 - A2 ~ ~ - - - - -',
          pad: ['A3', 'C4', 'E4', 'G4'],
          drums: { h: 'x.x.x.x.x.x.x...', t: '............h.ml' },
        },
      ],
    },
    {
      name: 'themeA',
      velocity: 0.82,
      bars: [
        {
          lead: 'A4 ~ ~ F4 E4 ~ D4 ~ - - F4 ~ A4 ~ - -',
          bass: 'D2 ~ ~ - - - A2 - D3 ~ - C3 A2 ~ - -',
          pad: ['D4', 'F4', 'A4', 'E5'],
          drums: LOFI_GROOVE,
        },
        {
          lead: 'G4 ~ ~ B4 A4 ~ G4 ~ E4 ~ ~ - - - - -',
          bass: 'G2 ~ ~ - - - D3 - G2 ~ - F2 D2 ~ - -',
          pad: ['G3', 'B3', 'E4', 'F4'],
          drums: LOFI_GROOVE,
        },
        {
          lead: 'E4 ~ ~ G4 B4 ~ D5 ~ C5 ~ ~ B4 A4 ~ G4 ~',
          bass: 'C2 ~ ~ - - - G2 - C3 ~ - B2 G2 ~ - -',
          pad: ['C4', 'E4', 'G4', 'B4'],
          drums: LOFI_GROOVE,
        },
        {
          lead: 'E4 ~ ~ G4 A4 ~ E4 ~ - - - - - - - -',
          bass: 'A1 ~ ~ - - - E2 - A2 ~ - G2 E2 ~ - -',
          pad: ['A3', 'C4', 'E4', 'G4'],
          drums: LOFI_FILL,
        },
        {
          lead: 'D5 ~ ~ C5 A4 ~ F4 ~ A4 ~ ~ C5 E5 ~ - -',
          bass: 'D2 ~ ~ - - - A2 - D3 ~ - C3 A2 ~ - -',
          pad: ['D4', 'F4', 'A4', 'E5'],
          drums: LOFI_GROOVE,
        },
        {
          lead: 'D5 ~ ~ B4 G4 ~ E4 ~ G4 ~ ~ B4 D5 ~ - -',
          bass: 'G2 ~ ~ - - - D3 - G2 ~ - F2 D2 ~ - -',
          pad: ['G3', 'B3', 'E4', 'F4'],
          drums: LOFI_GROOVE,
        },
        {
          lead: 'C5 ~ ~ B4 G4 ~ E4 ~ G4 ~ ~ A4 B4 ~ - -',
          bass: 'C2 ~ ~ - - - G2 - C3 ~ - B2 G2 ~ - -',
          pad: ['C4', 'E4', 'G4', 'B4'],
          drums: LOFI_GROOVE,
        },
        {
          lead: 'A4 ~ ~ G4 E4 ~ D4 ~ - - - - - - - -',
          bass: 'A1 ~ ~ - - - E2 - A2 ~ - G2 E2 ~ - -',
          pad: ['A3', 'C4', 'E4', 'G4'],
          drums: LOFI_FILL,
        },
      ],
    },
    {
      name: 'bridge',
      velocity: 0.78,
      bars: [
        {
          lead: 'F4 ~ ~ A4 D5 ~ C5 ~ Bb4 ~ ~ A4 F4 ~ - -',
          bass: 'Bb1 ~ ~ - - - F2 - Bb2 ~ - A2 F2 ~ - -',
          arp: arpSeq(RAIN_BBMAJ7, RAIN_ARP_TPL),
          pad: ['Bb3', 'D4', 'F4', 'A4'],
          drums: { ...LOFI_GROOVE, k: 'x.......x.......' },
        },
        {
          lead: 'E4 ~ ~ G4 C#5 ~ B4 ~ A4 ~ ~ - - - - -',
          bass: 'A1 ~ ~ - - - E2 - A2 ~ - G2 E2 ~ - -',
          arp: arpSeq(RAIN_A7, RAIN_ARP_TPL),
          pad: ['A3', 'C#4', 'E4', 'G4'],
          drums: LOFI_GROOVE,
        },
        {
          lead: 'F4 ~ ~ A4 D5 ~ E5 ~ F5 ~ ~ E5 D5 ~ C5 ~',
          bass: 'D2 ~ ~ - - - A2 - D3 ~ - C3 A2 ~ - -',
          arp: arpSeq(RAIN_DM9, RAIN_ARP_TPL),
          pad: ['D4', 'F4', 'A4', 'E5'],
          drums: LOFI_GROOVE,
        },
        {
          lead: 'B4 ~ ~ G4 E4 ~ D4 ~ G4 ~ ~ - - - - -',
          bass: 'G2 ~ ~ - - - D3 - G2 ~ - A2 B2 ~ - -',
          arp: arpSeq(RAIN_G13, RAIN_ARP_TPL),
          pad: ['G3', 'B3', 'E4', 'F4'],
          drums: LOFI_FILL,
        },
      ],
    },
    {
      name: 'drop',
      velocity: 0.9,
      bars: [
        {
          lead: 'A4 ~ ~ F4 E4 ~ D4 ~ F4 ~ ~ A4 D5 ~ E5 ~',
          bass: 'D2 - D3 - A2 - D2 - D3 - C3 - A2 - F2 -',
          arp: arpSeq(RAIN_DM9, RAIN_ARP_TPL),
          pad: ['D4', 'F4', 'A4', 'E5'],
          drums: { ...LOFI_GROOVE, s: '....x.......x...', x: 'x...............' },
        },
        {
          lead: 'D5 ~ ~ B4 G4 ~ E4 ~ G4 ~ ~ B4 D5 ~ B4 ~',
          bass: 'G2 - G3 - D3 - G2 - G3 - F3 - D3 - B2 -',
          arp: arpSeq(RAIN_G13, RAIN_ARP_TPL),
          pad: ['G3', 'B3', 'E4', 'F4'],
          drums: { ...LOFI_GROOVE, s: '....x.......x...' },
        },
        {
          lead: 'C5 ~ ~ G4 E4 ~ G4 ~ B4 ~ ~ D5 C5 ~ B4 ~',
          bass: 'C2 - C3 - G2 - C2 - C3 - B2 - G2 - E2 -',
          arp: arpSeq(RAIN_CMAJ7, RAIN_ARP_TPL),
          pad: ['C4', 'E4', 'G4', 'B4'],
          drums: { ...LOFI_GROOVE, s: '....x.......x...' },
        },
        {
          lead: 'A4 ~ ~ G4 E4 ~ C4 ~ E4 ~ ~ G4 A4 ~ - -',
          bass: 'A1 - A2 - E2 - A1 - A2 - G2 - E2 - C2 -',
          arp: arpSeq(RAIN_AM7, RAIN_ARP_TPL),
          pad: ['A3', 'C4', 'E4', 'G4'],
          drums: { ...LOFI_FILL, s: '....x.....g.x...' },
        },
        {
          lead: 'F4 ~ ~ A4 D5 ~ C5 ~ A4 ~ ~ F4 E4 ~ D4 ~',
          bass: 'D2 - D3 - A2 - D2 - D3 - C3 - A2 - F2 -',
          arp: arpSeq(RAIN_DM9, RAIN_ARP_TPL),
          pad: ['D4', 'F4', 'A4', 'E5'],
          drums: { ...LOFI_GROOVE, s: '....x.......x...' },
        },
        {
          lead: 'E4 ~ ~ G4 B4 ~ A4 ~ G4 ~ ~ E4 D4 ~ - -',
          bass: 'G2 - G3 - D3 - G2 - A2 - B2 - G2 - D2 -',
          arp: arpSeq(RAIN_G13, RAIN_ARP_TPL),
          pad: ['G3', 'B3', 'E4', 'F4'],
          drums: LOFI_FILL,
        },
      ],
    },
    {
      name: 'outro',
      velocity: 0.68,
      bars: [
        {
          lead: 'A4 ~ ~ F4 E4 ~ D4 ~ - - - - - - - -',
          bass: 'D2 ~ ~ - - - A2 - D3 ~ ~ - - - - -',
          arp: arpSeq(RAIN_DM9, RAIN_ARP_TPL),
          pad: ['D4', 'F4', 'A4', 'C5'],
          drums: { h: 'x.x.x.x.x.x.x.x.', r: '....x.......x...' },
        },
        {
          lead: 'G4 ~ ~ B4 A4 ~ G4 ~ - - - - - - - -',
          bass: 'G2 ~ ~ - - - D3 - G2 ~ ~ - - - - -',
          arp: arpSeq(RAIN_G13, RAIN_ARP_TPL),
          pad: ['G3', 'B3', 'E4', 'F4'],
          drums: { h: 'x.x.x.x.x.......' },
        },
        {
          lead: 'F4 ~ ~ E4 D4 ~ - - - - - - - - - -',
          bass: 'D2 ~ ~ ~ ~ ~ ~ ~ - - - - - - - -',
          pad: ['D4', 'F4', 'A4', 'E5'],
        },
        {
          pad: ['D4', 'A4'],
        },
      ],
    },
  ],
);

// ---------------------------------------------------------------------------
// 4. Turbo Coin — 160 BPM, E major, 16-bit Arcade Racing/Action (40 bars = 60.0s)
// ---------------------------------------------------------------------------
const TC_ARP = [0, 1, 2, 3, 2, 1, 0, 2, 1, 2, 3, 2, 1, 0, 2, 3];
const TC_E = ['E4', 'G#4', 'B4', 'E5'];
const TC_B = ['B3', 'D#4', 'F#4', 'B4'];
const TC_CSM = ['C#4', 'E4', 'G#4', 'C#5'];
const TC_A = ['A3', 'C#4', 'E4', 'A4'];
const TC_FSM = ['F#3', 'A3', 'C#4', 'F#4'];
const TC_GS = ['G#3', 'B3', 'D#4', 'G#4'];

function driveBass8(n1: string, n2: string): string {
  return `${n1} - ${n2} - ${n1} - ${n2} - ${n1} - ${n2} - ${n1} - ${n2} -`;
}

const TURBO_COIN: TrackSpec = compileTrack(
  {
    id: 'turbo-coin',
    title: 'Turbo Coin',
    artist: 'AmpDeck Arcade Cabinet',
    mood: 'Arcade',
    bpm: 160,
    key: 'E major',
    scalePitchClasses: [4, 6, 8, 9, 11, 1, 3, 7],
    patches: {
      lead: {
        waveform: 'square',
        attackSec: 0.003,
        decaySec: 0.1,
        sustainLevel: 0.65,
        releaseSec: 0.06,
        gain: 0.23,
        filterHz: 4800,
      },
      bass: {
        waveform: 'sawtooth',
        attackSec: 0.003,
        decaySec: 0.08,
        sustainLevel: 0.6,
        releaseSec: 0.05,
        gain: 0.3,
        filterHz: 1300,
      },
      arp: {
        waveform: 'square',
        attackSec: 0.002,
        decaySec: 0.05,
        sustainLevel: 0.18,
        releaseSec: 0.03,
        gain: 0.13,
      },
      pad: {
        waveform: 'sawtooth',
        attackSec: 0.03,
        decaySec: 0.14,
        sustainLevel: 0.62,
        releaseSec: 0.14,
        gain: 0.12,
        filterHz: 2200,
      },
    },
  },
  [
    {
      name: 'intro',
      velocity: 0.84,
      bars: [
        {
          lead: 'E5 ~ - - B4 ~ - - E5 ~ - - - - - -',
          bass: 'E2 - - - E2 - - - E2 - - - - - - -',
          pad: ['E4', 'G#4', 'B4'],
          drums: { k: 'x.......x.......', c: 'x.......x.......' },
        },
        {
          lead: 'F#5 ~ - - B4 ~ - - F#5 ~ - - - - - -',
          bass: 'B1 - - - B1 - - - B1 - - - - - - -',
          pad: ['B3', 'D#4', 'F#4'],
          drums: { k: 'x.......x.......', c: 'x.......x.......' },
        },
        {
          lead: 'G#5 ~ - - B5 ~ - - E6 ~ ~ ~ - - - -',
          bass: driveBass8('E2', 'B2'),
          pad: ['E4', 'G#4', 'B4'],
          drums: { k: 'x...x...x...x...', x: '........x.......' },
        },
        {
          lead: 'B5 - G#5 - F#5 - D#5 - B4 - - - - - - -',
          bass: driveBass8('B1', 'F#2'),
          pad: ['B3', 'D#4', 'F#4'],
          drums: ARCADE_FILL,
        },
      ],
    },
    {
      name: 'themeA',
      velocity: 0.9,
      bars: [
        {
          lead: 'E5 - B5 - G#5 ~ E5 - F#5 - G#5 - B5 ~ - -',
          bass: driveBass8('E2', 'E3'),
          arp: arpSeq(TC_E, TC_ARP),
          pad: ['E4', 'G#4', 'B4'],
          drums: { ...ARCADE_GROOVE, x: 'x...............' },
        },
        {
          lead: 'F#5 - B5 - D#5 ~ B4 - C#5 - D#5 - F#5 ~ - -',
          bass: driveBass8('B1', 'B2'),
          arp: arpSeq(TC_B, TC_ARP),
          pad: ['B3', 'D#4', 'F#4'],
          drums: ARCADE_GROOVE,
        },
        {
          lead: 'G#5 - C#6 - G#5 ~ E5 - C#5 - E5 - G#5 ~ - -',
          bass: driveBass8('C#2', 'C#3'),
          arp: arpSeq(TC_CSM, TC_ARP),
          pad: ['C#4', 'E4', 'G#4'],
          drums: ARCADE_GROOVE,
        },
        {
          lead: 'A5 ~ G#5 - F#5 ~ E5 - D#5 ~ B4 - - - - -',
          bass: driveBass8('A1', 'A2'),
          arp: arpSeq(TC_A, TC_ARP),
          pad: ['A3', 'C#4', 'E4'],
          drums: ARCADE_FILL,
        },
        {
          lead: 'E5 - G#5 - B5 ~ E6 - D#6 - B5 - G#5 ~ - -',
          bass: driveBass8('E2', 'E3'),
          arp: arpSeq(TC_E, TC_ARP),
          pad: ['E4', 'G#4', 'B4'],
          drums: ARCADE_GROOVE,
        },
        {
          lead: 'F#5 - A5 - B5 ~ D#6 - B5 - F#5 - D#5 ~ - -',
          bass: driveBass8('B1', 'B2'),
          arp: arpSeq(TC_B, TC_ARP),
          pad: ['B3', 'D#4', 'F#4'],
          drums: ARCADE_GROOVE,
        },
        {
          lead: 'E5 - G#5 - C#6 ~ B5 - A5 - G#5 - F#5 ~ - -',
          bass: driveBass8('C#2', 'C#3'),
          arp: arpSeq(TC_CSM, TC_ARP),
          pad: ['C#4', 'E4', 'G#4'],
          drums: ARCADE_GROOVE,
        },
        {
          lead: 'G#5 ~ F#5 - E5 ~ ~ ~ - - - - - - - -',
          bass: driveBass8('A1', 'B1'),
          arp: arpSeq(TC_A, TC_ARP),
          pad: ['A3', 'C#4', 'E4'],
          drums: ARCADE_FILL,
        },
      ],
    },
    {
      name: 'stageB',
      velocity: 0.88,
      bars: [
        // Urgent minor twist: F#m -> B -> G#m -> C#m
        {
          lead: 'F#5 - A5 - C#6 ~ A5 - F#5 ~ - - - - - -',
          bass: driveBass8('F#2', 'F#3'),
          arp: arpSeq(TC_FSM, TC_ARP),
          pad: ['F#3', 'A3', 'C#4'],
          drums: ARCADE_GROOVE,
        },
        {
          lead: 'D#5 - F#5 - B5 ~ A5 - F#5 ~ - - - - - -',
          bass: driveBass8('B1', 'B2'),
          arp: arpSeq(TC_B, TC_ARP),
          pad: ['B3', 'D#4', 'F#4'],
          drums: ARCADE_GROOVE,
        },
        {
          lead: 'G#5 - B5 - D#6 ~ B5 - G#5 ~ - - - - - -',
          bass: driveBass8('G#1', 'G#2'),
          arp: arpSeq(TC_GS, TC_ARP),
          pad: ['G#3', 'B3', 'D#4'],
          drums: ARCADE_GROOVE,
        },
        {
          lead: 'C#6 - B5 - G#5 ~ E5 - C#5 ~ - - - - - -',
          bass: driveBass8('C#2', 'C#3'),
          arp: arpSeq(TC_CSM, TC_ARP),
          pad: ['C#4', 'E4', 'G#4'],
          drums: ARCADE_FILL,
        },
        {
          lead: 'A5 - F#5 - C#5 ~ F#5 - A5 - C#6 - F#6 ~ - -',
          bass: driveBass8('F#2', 'F#3'),
          arp: arpSeq(TC_FSM, TC_ARP),
          pad: ['F#3', 'A3', 'C#4'],
          drums: ARCADE_GROOVE,
        },
        {
          lead: 'D#6 - B5 - F#5 ~ B5 - D#6 ~ - - - - - -',
          bass: driveBass8('B1', 'B2'),
          arp: arpSeq(TC_B, TC_ARP),
          pad: ['B3', 'D#4', 'F#4'],
          drums: ARCADE_GROOVE,
        },
        {
          lead: 'B5 - G#5 - D#5 ~ G#5 - B5 - D#6 - B5 ~ - -',
          bass: driveBass8('G#1', 'G#2'),
          arp: arpSeq(TC_GS, TC_ARP),
          pad: ['G#3', 'B3', 'D#4'],
          drums: ARCADE_GROOVE,
        },
        {
          lead: 'C#6 ~ B5 - G#5 ~ F#5 - E5 ~ - - - - - -',
          bass: driveBass8('C#2', 'C#3'),
          arp: arpSeq(TC_CSM, TC_ARP),
          pad: ['C#4', 'E4', 'G#4'],
          drums: ARCADE_FILL,
        },
      ],
    },
    {
      name: 'buildup',
      velocity: 0.86,
      bars: [
        {
          lead: 'A5 - E5 - C#5 - E5 - A5 - E5 - C#5 - E5 -',
          arp: arpSeq(TC_A, TC_ARP),
          pad: ['A3', 'C#4', 'E4'],
          drums: { s: 'x...x...x...x...', h: 'x.x.x.x.x.x.x.x.' },
        },
        {
          lead: 'B5 - F#5 - D#5 - F#5 - B5 - F#5 - D#5 - F#5 -',
          arp: arpSeq(TC_B, TC_ARP),
          pad: ['B3', 'D#4', 'F#4'],
          drums: { s: 'x...x...x...x...', h: 'x.x.x.x.x.x.x.x.' },
        },
        {
          lead: 'C#6 - G#5 - E5 - G#5 - C#6 - G#5 - E5 - G#5 -',
          arp: arpSeq(TC_CSM, TC_ARP),
          pad: ['C#4', 'E4', 'G#4'],
          drums: { s: 'x.x.x.x.x.x.x.x.', h: 'x.x.x.x.x.x.x.x.' },
        },
        {
          lead: 'B5 - D#6 - F#6 - B5 - D#6 - F#6 - B5 - - -',
          arp: arpSeq(TC_B, TC_ARP),
          pad: ['B3', 'D#4', 'F#4'],
          drums: { s: 'rrrrrrrrrrrrrrrr', t: '............hhml' },
        },
      ],
    },
    {
      name: 'drop',
      velocity: 0.99,
      bars: [
        {
          lead: 'E6 ~ - B5 G#5 - B5 - E6 ~ - F#6 G#6 - E6 -',
          bass: driveBass8('E2', 'E3'),
          arp: arpSeq(TC_E, TC_ARP),
          pad: ['E4', 'G#4', 'B4'],
          drums: { ...ARCADE_GROOVE, x: 'x...............', c: '....x.......x...' },
        },
        {
          lead: 'D#6 ~ - B5 F#5 - B5 - D#6 ~ - E6 F#6 - D#6 -',
          bass: driveBass8('B1', 'B2'),
          arp: arpSeq(TC_B, TC_ARP),
          pad: ['B3', 'D#4', 'F#4'],
          drums: { ...ARCADE_GROOVE, c: '....x.......x...' },
        },
        {
          lead: 'C#6 ~ - G#5 E5 - G#5 - C#6 ~ - D#6 E6 - C#6 -',
          bass: driveBass8('C#2', 'C#3'),
          arp: arpSeq(TC_CSM, TC_ARP),
          pad: ['C#4', 'E4', 'G#4'],
          drums: { ...ARCADE_GROOVE, c: '....x.......x...' },
        },
        {
          lead: 'A5 ~ B5 - C#6 ~ B5 - A5 ~ F#5 - D#5 ~ - -',
          bass: driveBass8('A1', 'B1'),
          arp: arpSeq(TC_A, TC_ARP),
          pad: ['A3', 'C#4', 'E4'],
          drums: ARCADE_FILL,
        },
        {
          lead: 'E6 ~ - G#6 F#6 - E6 - B5 ~ - E6 G#6 - E6 -',
          bass: driveBass8('E2', 'E3'),
          arp: arpSeq(TC_E, TC_ARP),
          pad: ['E4', 'G#4', 'B4'],
          drums: { ...ARCADE_GROOVE, x: 'x...............', c: '....x.......x...' },
        },
        {
          lead: 'D#6 ~ - F#6 E6 - D#6 - B5 ~ - D#6 F#6 - D#6 -',
          bass: driveBass8('B1', 'B2'),
          arp: arpSeq(TC_B, TC_ARP),
          pad: ['B3', 'D#4', 'F#4'],
          drums: { ...ARCADE_GROOVE, c: '....x.......x...' },
        },
        {
          lead: 'C#6 ~ - E6 D#6 - C#6 - G#5 ~ - C#6 E6 - C#6 -',
          bass: driveBass8('C#2', 'C#3'),
          arp: arpSeq(TC_CSM, TC_ARP),
          pad: ['C#4', 'E4', 'G#4'],
          drums: { ...ARCADE_GROOVE, c: '....x.......x...' },
        },
        {
          lead: 'A5 ~ C#6 - E6 ~ D#6 - B5 ~ - - - - - -',
          bass: driveBass8('A1', 'B1'),
          arp: arpSeq(TC_A, TC_ARP),
          pad: ['A3', 'C#4', 'E4'],
          drums: ARCADE_FILL,
        },
        // Final 4-bar lap push
        {
          lead: 'G#5 - B5 - E6 ~ B5 - G#5 - B5 - E6 ~ - -',
          bass: driveBass8('E2', 'E3'),
          arp: arpSeq(TC_E, TC_ARP),
          pad: ['E4', 'G#4', 'B4'],
          drums: { ...ARCADE_GROOVE, x: 'x...............', c: '....x.......x...' },
        },
        {
          lead: 'F#5 - B5 - D#6 ~ B5 - F#5 - B5 - D#6 ~ - -',
          bass: driveBass8('B1', 'B2'),
          arp: arpSeq(TC_B, TC_ARP),
          pad: ['B3', 'D#4', 'F#4'],
          drums: { ...ARCADE_GROOVE, c: '....x.......x...' },
        },
        {
          lead: 'E5 - G#5 - C#6 ~ G#5 - A5 - C#6 - E6 ~ - -',
          bass: driveBass8('C#2', 'A1'),
          arp: arpSeq(TC_CSM, TC_ARP),
          pad: ['C#4', 'E4', 'G#4'],
          drums: { ...ARCADE_GROOVE, c: '....x.......x...' },
        },
        {
          lead: 'E6 ~ - - B5 ~ - - G#5 ~ - - E5 ~ - -',
          bass: driveBass8('B1', 'E2'),
          arp: arpSeq(TC_E, TC_ARP),
          pad: ['E4', 'G#4', 'B4'],
          drums: ARCADE_FILL,
        },
      ],
    },
    {
      name: 'outro',
      velocity: 0.8,
      bars: [
        {
          lead: 'A5 ~ - - C#6 ~ - - A5 ~ - - E5 ~ - -',
          bass: driveBass8('A1', 'A2'),
          pad: ['A3', 'C#4', 'E4'],
          drums: ARCADE_GROOVE,
        },
        {
          lead: 'B5 ~ - - D#6 ~ - - F#6 ~ - - B5 ~ - -',
          bass: driveBass8('B1', 'B2'),
          pad: ['B3', 'D#4', 'F#4'],
          drums: ARCADE_FILL,
        },
        {
          lead: 'E5 - G#5 - B5 - E6 - - - - - - - - -',
          bass: 'E2 - G#2 - B2 - E3 - - - - - - - - -',
          pad: ['E4', 'G#4', 'B4'],
          drums: { k: 'x.......x.......', x: 'x.......x.......' },
        },
        {
          lead: 'E6 ~ ~ ~ - - - - - - - - - - - -',
          pad: ['E4', 'B4'],
          drums: { x: 'x...............' },
        },
      ],
    },
  ],
);

// ---------------------------------------------------------------------------
// 5. Pixel Polka — 128 BPM, G major, Playful Folk Synth (34 bars ~63.75s)
// ---------------------------------------------------------------------------
const PK_G_STAB = polkaStabs(['G3', 'B3', 'D4']);
const PK_D7_STAB = polkaStabs(['F#3', 'A3', 'C4', 'D4']);
const PK_C_STAB = polkaStabs(['G3', 'C4', 'E4']);

const PK_BASS_G = 'G2 ~ - - - - - - D3 ~ - - - - - -';
const PK_BASS_D7 = 'D2 ~ - - - - - - A2 ~ - - - - - -';
const PK_BASS_C = 'C3 ~ - - - - - - G2 ~ - - - - - -';

const PIXEL_POLKA: TrackSpec = compileTrack(
  {
    id: 'pixel-polka',
    title: 'Pixel Polka',
    artist: 'AmpDeck Folk Synth',
    mood: 'Folk Synth',
    bpm: 128,
    key: 'G major',
    scalePitchClasses: [7, 9, 11, 0, 2, 4, 6, 1],
    patches: {
      lead: {
        waveform: 'square',
        attackSec: 0.006,
        decaySec: 0.1,
        sustainLevel: 0.6,
        releaseSec: 0.06,
        gain: 0.23,
        filterHz: 3300,
      },
      bass: {
        waveform: 'triangle',
        attackSec: 0.008,
        decaySec: 0.14,
        sustainLevel: 0.55,
        releaseSec: 0.08,
        gain: 0.35,
        filterHz: 780,
      },
      arp: {
        waveform: 'sawtooth',
        attackSec: 0.005,
        decaySec: 0.09,
        sustainLevel: 0.28,
        releaseSec: 0.05,
        gain: 0.14,
        filterHz: 2400,
      },
      pad: {
        waveform: 'triangle',
        attackSec: 0.03,
        decaySec: 0.14,
        sustainLevel: 0.65,
        releaseSec: 0.14,
        gain: 0.13,
        filterHz: 2100,
      },
    },
  },
  [
    {
      name: 'intro',
      velocity: 0.78,
      bars: [
        {
          bass: PK_BASS_G,
          arp: PK_G_STAB,
          pad: ['G3', 'B3', 'D4'],
          drums: { k: 'x.......x.......', h: '..x...x...x...x.' },
        },
        {
          lead: '- - - - - - - - D5 - C#5 - D5 - F#5 -',
          bass: PK_BASS_D7,
          arp: PK_D7_STAB,
          pad: ['D4', 'F#4', 'A4'],
          drums: POLKA_FILL,
        },
      ],
    },
    {
      name: 'verseA',
      velocity: 0.87,
      bars: [
        {
          lead: 'G5 - D5 - B4 - G4 - D5 E5 D5 C#5 D5 - B4 -',
          bass: PK_BASS_G,
          arp: PK_G_STAB,
          pad: ['G4', 'B4'],
          drums: { ...POLKA_GROOVE, x: 'x...............' },
        },
        {
          lead: 'A4 - F#4 - D4 - F#4 - A4 - C5 - B4 - A4 -',
          bass: PK_BASS_D7,
          arp: PK_D7_STAB,
          pad: ['F#4', 'A4', 'C5'],
          drums: POLKA_GROOVE,
        },
        {
          lead: 'C5 - A4 - F#4 - A4 - D5 - C5 - B4 - A4 -',
          bass: PK_BASS_D7,
          arp: PK_D7_STAB,
          pad: ['F#4', 'A4', 'C5'],
          drums: POLKA_GROOVE,
        },
        {
          lead: 'G4 - B4 - D5 - G5 - D5 - B4 - G4 - - -',
          bass: PK_BASS_G,
          arp: PK_G_STAB,
          pad: ['G4', 'B4', 'D5'],
          drums: POLKA_FILL,
        },
        {
          lead: 'G5 - D5 - B4 - G4 - B4 C5 B4 A4 B4 - D5 -',
          bass: PK_BASS_G,
          arp: PK_G_STAB,
          pad: ['G4', 'B4'],
          drums: POLKA_GROOVE,
        },
        {
          lead: 'C5 - A4 - F#4 - D4 - F#4 - A4 - D5 - C5 -',
          bass: PK_BASS_D7,
          arp: PK_D7_STAB,
          pad: ['F#4', 'A4', 'C5'],
          drums: POLKA_GROOVE,
        },
        {
          lead: 'B4 - D5 - C5 - A4 - F#4 - A4 - D5 - F#5 -',
          bass: PK_BASS_D7,
          arp: PK_D7_STAB,
          pad: ['F#4', 'A4', 'C5'],
          drums: POLKA_GROOVE,
        },
        {
          lead: 'G5 ~ - - D5 ~ - - G4 ~ - - - - - -',
          bass: PK_BASS_G,
          arp: PK_G_STAB,
          pad: ['G4', 'B4', 'D5'],
          drums: POLKA_FILL,
        },
      ],
    },
    {
      name: 'trioB',
      velocity: 0.85,
      bars: [
        // Warm C major trio with singing 3rd harmony on pad
        {
          lead: 'E5 ~ - C5 G4 - C5 - E5 ~ - G5 E5 - C5 -',
          bass: PK_BASS_C,
          arp: PK_C_STAB,
          pad: ['C4', 'G4'],
          drums: POLKA_GROOVE,
        },
        {
          lead: 'D5 ~ - B4 G4 - B4 - D5 ~ - G5 D5 - B4 -',
          bass: PK_BASS_G,
          arp: PK_G_STAB,
          pad: ['B3', 'G4'],
          drums: POLKA_GROOVE,
        },
        {
          lead: 'C5 ~ - A4 F#4 - A4 - D5 ~ - C5 B4 - A4 -',
          bass: PK_BASS_D7,
          arp: PK_D7_STAB,
          pad: ['A3', 'F#4'],
          drums: POLKA_GROOVE,
        },
        {
          lead: 'B4 ~ - G4 D4 - G4 - B4 ~ - D5 G5 - - -',
          bass: PK_BASS_G,
          arp: PK_G_STAB,
          pad: ['G3', 'D4', 'B4'],
          drums: POLKA_FILL,
        },
        {
          lead: 'E5 - G5 - C5 - E5 - G5 ~ - E5 C5 - E5 -',
          bass: PK_BASS_C,
          arp: PK_C_STAB,
          pad: ['C4', 'E4', 'G4'],
          drums: POLKA_GROOVE,
        },
        {
          lead: 'D5 - G5 - B4 - D5 - G5 ~ - D5 B4 - G4 -',
          bass: PK_BASS_G,
          arp: PK_G_STAB,
          pad: ['G3', 'B3', 'D4'],
          drums: POLKA_GROOVE,
        },
        {
          lead: 'A4 - C5 - D5 - F#5 - A5 ~ - F#5 D5 - C5 -',
          bass: PK_BASS_D7,
          arp: PK_D7_STAB,
          pad: ['D4', 'F#4', 'C5'],
          drums: POLKA_GROOVE,
        },
        {
          lead: 'B4 ~ - D5 G5 - - - - - - - - - - -',
          bass: PK_BASS_G,
          arp: PK_G_STAB,
          pad: ['G3', 'B3', 'D4'],
          drums: POLKA_FILL,
        },
      ],
    },
    {
      name: 'buildup',
      velocity: 0.84,
      bars: [
        {
          lead: 'D5 - - - F#5 - - - A5 - - - C5 - - -',
          bass: PK_BASS_D7,
          arp: PK_D7_STAB,
          pad: ['D4', 'F#4', 'C5'],
          drums: { s: 'x...x...x...x...', h: '..x...x...x...x.' },
        },
        {
          lead: 'B4 - - - D5 - - - G5 - - - B5 - - -',
          bass: PK_BASS_G,
          arp: PK_G_STAB,
          pad: ['G4', 'B4', 'D5'],
          drums: { s: 'x...x...x...x...', h: 'x.x.x.x.x.x.x.x.' },
        },
        {
          lead: 'A4 - C5 - D5 - F#5 - A5 - F#5 - D5 - A4 -',
          bass: PK_BASS_D7,
          arp: PK_D7_STAB,
          pad: ['D4', 'F#4', 'A4'],
          drums: { s: 'x.x.x.x.x.x.x.x.', h: 'x.x.x.x.x.x.x.x.' },
        },
        {
          lead: 'D5 - F#5 - A5 - D6 - - - - - - - - -',
          bass: PK_BASS_D7,
          arp: PK_D7_STAB,
          pad: ['F#4', 'A4', 'C5'],
          drums: { s: 'rrrrrrrrrrrrrrrr', t: '............hhml' },
        },
      ],
    },
    {
      name: 'drop',
      velocity: 0.96,
      bars: [
        {
          lead: 'G5 - D5 - B4 - G4 - D5 E5 D5 C#5 D5 - G5 -',
          bass: PK_BASS_G,
          arp: PK_G_STAB,
          pad: ['B4', 'D5', 'G5'],
          drums: { ...POLKA_GROOVE, x: 'x...............', c: '....x.......x...' },
        },
        {
          lead: 'F#5 - D5 - A4 - F#4 - A4 B4 C5 D5 E5 - F#5 -',
          bass: PK_BASS_D7,
          arp: PK_D7_STAB,
          pad: ['A4', 'C5', 'F#5'],
          drums: { ...POLKA_GROOVE, c: '....x.......x...' },
        },
        {
          lead: 'G5 - E5 - C5 - G4 - E5 - C5 - E5 - G5 -',
          bass: PK_BASS_C,
          arp: PK_C_STAB,
          pad: ['C4', 'E4', 'G4'],
          drums: { ...POLKA_GROOVE, c: '....x.......x...' },
        },
        {
          lead: 'D5 - B4 - G4 - B4 - D5 - G5 - - - - -',
          bass: PK_BASS_G,
          arp: PK_G_STAB,
          pad: ['G4', 'B4', 'D5'],
          drums: POLKA_FILL,
        },
        {
          lead: 'G5 - B5 - D5 - G5 - B5 A5 G5 F#5 G5 - D5 -',
          bass: PK_BASS_G,
          arp: PK_G_STAB,
          pad: ['G4', 'B4', 'D5'],
          drums: { ...POLKA_GROOVE, x: 'x...............', c: '....x.......x...' },
        },
        {
          lead: 'F#5 - A5 - D5 - F#5 - A5 G5 F#5 E5 D5 - C5 -',
          bass: PK_BASS_D7,
          arp: PK_D7_STAB,
          pad: ['F#4', 'A4', 'C5'],
          drums: { ...POLKA_GROOVE, c: '....x.......x...' },
        },
        {
          lead: 'E5 - G5 - C5 - E5 - G5 F#5 E5 D5 C5 - A4 -',
          bass: PK_BASS_C,
          arp: PK_C_STAB,
          pad: ['C4', 'E4', 'G4'],
          drums: { ...POLKA_GROOVE, c: '....x.......x...' },
        },
        {
          lead: 'B4 - D5 - G5 - B5 - G5 ~ ~ - - - - -',
          bass: PK_BASS_G,
          arp: PK_G_STAB,
          pad: ['G4', 'B4', 'D5'],
          drums: POLKA_FILL,
        },
      ],
    },
    {
      name: 'outro',
      velocity: 0.82,
      bars: [
        {
          lead: 'E5 ~ - C5 G4 - C5 - E5 ~ - G5 E5 - C5 -',
          bass: PK_BASS_C,
          arp: PK_C_STAB,
          pad: ['C4', 'E4', 'G4'],
          drums: POLKA_GROOVE,
        },
        {
          lead: 'D5 ~ - B4 G4 - B4 - D5 ~ - G5 D5 - B4 -',
          bass: PK_BASS_G,
          arp: PK_G_STAB,
          pad: ['G3', 'B3', 'D4'],
          drums: POLKA_FILL,
        },
        {
          lead: 'A4 - C5 - D5 - F#5 - A5 ~ - F#5 D5 - C5 -',
          bass: PK_BASS_D7,
          arp: PK_D7_STAB,
          pad: ['D4', 'F#4', 'C5'],
          drums: { k: 'x.......x.......', s: '....x.......x...' },
        },
        {
          lead: 'D5 - - - G5 - - - - - - - - - - -',
          bass: 'D2 - - - G2 - - - - - - - - - - -',
          arp: '- - - - G3+B3+D4 - - - - - - - - - - -',
          pad: ['G4', 'B4', 'D5'],
          drums: { k: 'x...x...', c: '....x...', x: '....x...' },
        },
      ],
    },
  ],
);

// ---------------------------------------------------------------------------
// 6. July Afternoon — 116 BPM, F major, Breezy Summer Synth-Pop (34 bars ~70.3s)
// ---------------------------------------------------------------------------
const JA_ARP_TPL = [0, 1, 2, -1, 1, 2, 3, -1, 2, 1, 0, -1, 1, 2, 3, -1];
const JA_F = ['F4', 'A4', 'C5', 'F5'];
const JA_DM = ['D4', 'F4', 'A4', 'D5'];
const JA_BB = ['Bb3', 'D4', 'F4', 'Bb4'];
const JA_C = ['C4', 'E4', 'G4', 'C5'];
const JA_GM = ['G3', 'Bb3', 'D4', 'G4'];
const JA_AM = ['A3', 'C4', 'E4', 'A4'];

const JA_BASS = {
  F: 'F2 - - F2 C3 - F2 - F2 - - A2 C3 - A2 -',
  Dm: 'D2 - - D2 A2 - D2 - D2 - - F2 A2 - F2 -',
  Bb: 'Bb1 - - Bb1 F2 - Bb1 - Bb1 - - D2 F2 - D2 -',
  C: 'C2 - - C2 G2 - C2 - C2 - - E2 G2 - E2 -',
  Gm: 'G1 - - G1 D2 - G1 - G1 - - Bb1 D2 - Bb1 -',
  Am: 'A1 - - A1 E2 - A1 - A1 - - C2 E2 - C2 -',
};

const JULY_AFTERNOON: TrackSpec = compileTrack(
  {
    id: 'july-afternoon',
    title: 'July Afternoon',
    artist: 'AmpDeck Summer',
    mood: 'Summer',
    bpm: 116,
    key: 'F major',
    scalePitchClasses: [5, 7, 9, 10, 0, 2, 4],
    patches: {
      lead: {
        waveform: 'triangle',
        attackSec: 0.004,
        decaySec: 0.18,
        sustainLevel: 0.48,
        releaseSec: 0.14,
        gain: 0.28,
      },
      bass: {
        waveform: 'sawtooth',
        attackSec: 0.005,
        decaySec: 0.11,
        sustainLevel: 0.56,
        releaseSec: 0.06,
        gain: 0.3,
        filterHz: 1050,
      },
      arp: {
        waveform: 'sine',
        attackSec: 0.004,
        decaySec: 0.14,
        sustainLevel: 0.2,
        releaseSec: 0.1,
        gain: 0.15,
      },
      pad: {
        waveform: 'triangle',
        attackSec: 0.11,
        decaySec: 0.24,
        sustainLevel: 0.72,
        releaseSec: 0.28,
        gain: 0.13,
        filterHz: 1900,
      },
    },
  },
  [
    {
      name: 'intro',
      velocity: 0.74,
      bars: [
        {
          arp: arpSeq(JA_F, JA_ARP_TPL),
          pad: ['F4', 'A4', 'C5'],
        },
        {
          arp: arpSeq(JA_DM, JA_ARP_TPL),
          pad: ['D4', 'F4', 'A4'],
        },
        {
          arp: arpSeq(JA_BB, JA_ARP_TPL),
          bass: JA_BASS.Bb,
          pad: ['Bb3', 'D4', 'F4'],
          drums: { h: 'x.x.x.O.x.x.x.O.' },
        },
        {
          arp: arpSeq(JA_C, JA_ARP_TPL),
          bass: JA_BASS.C,
          pad: ['C4', 'E4', 'G4'],
          drums: { h: 'x.x.x.O.x.......', t: '............hmml' },
        },
      ],
    },
    {
      name: 'verseA',
      velocity: 0.84,
      bars: [
        {
          lead: 'A4 ~ C5 F5 ~ E5 D5 C5 - - A4 ~ C5 - - -',
          bass: JA_BASS.F,
          arp: arpSeq(JA_F, JA_ARP_TPL),
          pad: ['F4', 'A4', 'C5'],
          drums: { ...SUMMER_GROOVE, x: 'x...............' },
        },
        {
          lead: 'D5 ~ A4 F4 ~ ~ - - - - A4 ~ D5 C5 A4 -',
          bass: JA_BASS.Dm,
          arp: arpSeq(JA_DM, JA_ARP_TPL),
          pad: ['D4', 'F4', 'A4'],
          drums: SUMMER_GROOVE,
        },
        {
          lead: 'Bb4 ~ D5 F5 ~ E5 D5 C5 - - D5 ~ Bb4 - - -',
          bass: JA_BASS.Bb,
          arp: arpSeq(JA_BB, JA_ARP_TPL),
          pad: ['Bb3', 'D4', 'F4'],
          drums: SUMMER_GROOVE,
        },
        {
          lead: 'G4 ~ A4 Bb4 C5 ~ ~ - - - - - - - - -',
          bass: JA_BASS.C,
          arp: arpSeq(JA_C, JA_ARP_TPL),
          pad: ['C4', 'E4', 'G4'],
          drums: SUMMER_FILL,
        },
        {
          lead: 'A4 ~ C5 F5 ~ G5 A5 F5 - - C5 ~ A4 - - -',
          bass: JA_BASS.F,
          arp: arpSeq(JA_F, JA_ARP_TPL),
          pad: ['F4', 'A4', 'C5'],
          drums: SUMMER_GROOVE,
        },
        {
          lead: 'D5 ~ F5 A5 ~ G5 F5 D5 - - A4 ~ F4 - - -',
          bass: JA_BASS.Dm,
          arp: arpSeq(JA_DM, JA_ARP_TPL),
          pad: ['D4', 'F4', 'A4'],
          drums: SUMMER_GROOVE,
        },
        {
          lead: 'Bb4 ~ D5 F5 ~ D5 Bb4 G4 - - A4 ~ Bb4 ~ C5 -',
          bass: JA_BASS.Bb,
          arp: arpSeq(JA_BB, JA_ARP_TPL),
          pad: ['Bb3', 'D4', 'F4'],
          drums: SUMMER_GROOVE,
        },
        {
          lead: 'G4 ~ A4 G4 F4 ~ ~ - - - - - - - - -',
          bass: 'C2 - - C2 G2 - - - F2 ~ ~ - - - - -',
          arp: arpSeq(JA_C, JA_ARP_TPL),
          pad: ['C4', 'E4', 'G4'],
          drums: SUMMER_FILL,
        },
      ],
    },
    {
      name: 'prechorus',
      velocity: 0.86,
      bars: [
        {
          lead: 'G4 ~ A4 Bb4 ~ C5 D5 - - - - - - - - -',
          bass: JA_BASS.Gm,
          arp: arpSeq(JA_GM, JA_ARP_TPL),
          pad: ['G3', 'Bb3', 'D4'],
          drums: { ...SUMMER_GROOVE, s: '....x.......x...' },
        },
        {
          lead: 'A4 ~ Bb4 C5 ~ D5 E5 - - - - - - - - -',
          bass: JA_BASS.Am,
          arp: arpSeq(JA_AM, JA_ARP_TPL),
          pad: ['A3', 'C4', 'E4'],
          drums: { ...SUMMER_GROOVE, s: '....x.......x...' },
        },
        {
          lead: 'Bb4 ~ C5 D5 ~ F5 D5 Bb4 - - - - - - - -',
          bass: JA_BASS.Bb,
          arp: arpSeq(JA_BB, JA_ARP_TPL),
          pad: ['Bb3', 'D4', 'F4'],
          drums: { ...SUMMER_GROOVE, s: 'x...x...x...x...' },
        },
        {
          lead: 'E5 ~ D5 C5 ~ G4 A4 Bb4 C5 ~ ~ - - - - -',
          bass: JA_BASS.C,
          arp: arpSeq(JA_C, JA_ARP_TPL),
          pad: ['C4', 'E4', 'G4'],
          drums: SUMMER_FILL,
        },
      ],
    },
    {
      name: 'drop',
      velocity: 0.96,
      bars: [
        {
          lead: 'F5 ~ D5 Bb4 ~ D5 F5 G5 ~ - - - - - - -',
          bass: JA_BASS.Bb,
          arp: arpSeq(JA_BB, JA_ARP_TPL),
          pad: ['Bb3', 'D4', 'F4'],
          drums: { ...SUMMER_GROOVE, x: 'x...............', s: '....x.......x...' },
        },
        {
          lead: 'E5 ~ C5 G4 ~ C5 E5 F5 ~ - - - - - - -',
          bass: JA_BASS.C,
          arp: arpSeq(JA_C, JA_ARP_TPL),
          pad: ['C4', 'E4', 'G4'],
          drums: { ...SUMMER_GROOVE, s: '....x.......x...' },
        },
        {
          lead: 'E5 ~ C5 A4 ~ C5 E5 G5 ~ - - - - - - -',
          bass: JA_BASS.Am,
          arp: arpSeq(JA_AM, JA_ARP_TPL),
          pad: ['A3', 'C4', 'E4'],
          drums: { ...SUMMER_GROOVE, s: '....x.......x...' },
        },
        {
          lead: 'F5 ~ D5 A4 ~ F4 A4 D5 ~ - - - - - - -',
          bass: JA_BASS.Dm,
          arp: arpSeq(JA_DM, JA_ARP_TPL),
          pad: ['D4', 'F4', 'A4'],
          drums: SUMMER_FILL,
        },
        {
          lead: 'Bb4 ~ D5 F5 ~ G5 A5 Bb5 ~ - A5 ~ G5 ~ - -',
          bass: JA_BASS.Gm,
          arp: arpSeq(JA_GM, JA_ARP_TPL),
          pad: ['G3', 'Bb3', 'D4'],
          drums: { ...SUMMER_GROOVE, s: '....x.......x...' },
        },
        {
          lead: 'G5 ~ E5 C5 ~ E5 G5 A5 ~ - G5 ~ E5 ~ - -',
          bass: JA_BASS.C,
          arp: arpSeq(JA_C, JA_ARP_TPL),
          pad: ['C4', 'E4', 'G4'],
          drums: { ...SUMMER_GROOVE, s: '....x.......x...' },
        },
        {
          lead: 'F5 ~ C5 A4 ~ C5 F5 A5 ~ - - - - - - -',
          bass: JA_BASS.F,
          arp: arpSeq(JA_F, JA_ARP_TPL),
          pad: ['F4', 'A4', 'C5'],
          drums: { ...SUMMER_GROOVE, x: 'x...............', s: '....x.......x...' },
        },
        {
          lead: 'C6 ~ A5 F5 ~ C5 A4 F4 ~ - - - - - - -',
          bass: JA_BASS.F,
          arp: arpSeq(JA_F, JA_ARP_TPL),
          pad: ['F4', 'A4', 'C5'],
          drums: SUMMER_FILL,
        },
        // Extended golden chorus repeat
        {
          lead: 'Bb5 ~ F5 D5 ~ F5 Bb5 A5 ~ - - - - - - -',
          bass: JA_BASS.Bb,
          arp: arpSeq(JA_BB, JA_ARP_TPL),
          pad: ['Bb3', 'D4', 'F4'],
          drums: { ...SUMMER_GROOVE, x: 'x...............', s: '....x.......x...' },
        },
        {
          lead: 'G5 ~ E5 C5 ~ E5 G5 F5 ~ - - - - - - -',
          bass: JA_BASS.C,
          arp: arpSeq(JA_C, JA_ARP_TPL),
          pad: ['C4', 'E4', 'G4'],
          drums: { ...SUMMER_GROOVE, s: '....x.......x...' },
        },
        {
          lead: 'A5 ~ F5 D5 ~ A4 D5 F5 E5 ~ C5 ~ G4 ~ C5 -',
          bass: 'D2 - - D2 A2 - D2 - C2 - - C2 G2 - C2 -',
          arp: arpSeq(JA_DM, JA_ARP_TPL),
          pad: ['D4', 'F4', 'A4'],
          drums: { ...SUMMER_GROOVE, s: '....x.......x...' },
        },
        {
          lead: 'F5 ~ ~ ~ - - - - - - - - - - - -',
          bass: JA_BASS.F,
          arp: arpSeq(JA_F, JA_ARP_TPL),
          pad: ['F4', 'A4', 'C5'],
          drums: SUMMER_FILL,
        },
      ],
    },
    {
      name: 'outro',
      velocity: 0.72,
      bars: [
        {
          lead: 'F5 ~ D5 Bb4 ~ D5 F5 - - - - - - - - -',
          bass: JA_BASS.Bb,
          arp: arpSeq(JA_BB, JA_ARP_TPL),
          pad: ['Bb3', 'D4', 'F4'],
          drums: SUMMER_GROOVE,
        },
        {
          lead: 'E5 ~ C5 G4 ~ C5 E5 - - - - - - - - -',
          bass: JA_BASS.C,
          arp: arpSeq(JA_C, JA_ARP_TPL),
          pad: ['C4', 'E4', 'G4'],
          drums: SUMMER_GROOVE,
        },
        {
          lead: 'A4 ~ C5 F5 ~ E5 D5 C5 - - - - - - - -',
          bass: JA_BASS.F,
          arp: arpSeq(JA_F, JA_ARP_TPL),
          pad: ['F4', 'A4', 'C5'],
          drums: { k: 'x.....o.x.......', h: 'x.x.x.O.x.x.x.O.' },
        },
        {
          lead: 'D5 ~ A4 F4 ~ ~ - - - - - - - - - -',
          bass: JA_BASS.Dm,
          arp: arpSeq(JA_DM, JA_ARP_TPL),
          pad: ['D4', 'F4', 'A4'],
          drums: { h: 'x.x.x.O.x.......' },
        },
        {
          lead: 'Bb4 ~ D5 F5 ~ - - - - - - - - - - -',
          bass: 'Bb1 ~ ~ ~ ~ ~ ~ ~ - - - - - - - -',
          pad: ['Bb3', 'D4', 'F4'],
        },
        {
          lead: 'F5 ~ ~ ~ - - - - - - - - - - - -',
          bass: 'F2 ~ ~ ~ - - - - - - - - - - - -',
          pad: ['F4', 'A4', 'C5'],
        },
      ],
    },
  ],
);

// ---------------------------------------------------------------------------
// 7. modem_56k.mid — 120 BPM, 18.0 s, Dial-up Handshake Surprise Track
// ---------------------------------------------------------------------------
export const MODEM_PHASES: readonly ModemPhase[] = [
  {
    startSec: 0.0,
    endSec: 1.5,
    label: 'Off hook — dial tone',
    kind: 'dialtone',
    freqs: [350, 440],
    noise: 0.02,
  },
  {
    startSec: 1.5,
    endSec: 4.0,
    label: 'Dialing 0-20-21-22...',
    kind: 'dtmf',
    freqs: [697, 1209, 770, 1336, 941],
    noise: 0.02,
    dtmfDigits: '02021228',
  },
  {
    startSec: 4.0,
    endSec: 6.4,
    label: 'Ringing remote host...',
    kind: 'ringback',
    freqs: [400, 450],
    noise: 0.02,
  },
  {
    startSec: 6.4,
    endSec: 9.0,
    label: 'ANSam carrier (2100 Hz)',
    kind: 'answer',
    freqs: [2100, 2085, 2115],
    noise: 0.04,
  },
  {
    startSec: 9.0,
    endSec: 12.4,
    label: 'V.8bis / V.34 negotiation',
    kind: 'v8bis',
    freqs: [980, 1180, 1650, 1850, 2400],
    noise: 0.15,
  },
  {
    startSec: 12.4,
    endSec: 16.0,
    label: 'V.90 line probing',
    kind: 'v90',
    freqs: [1200, 1800, 2400, 3000],
    noise: 0.65,
  },
  {
    startSec: 16.0,
    endSec: 18.0,
    label: 'Connected at 49.2 kbps',
    kind: 'connected',
    freqs: [880, 1320],
    noise: 0.01,
  },
];

const MODEM_56K: TrackSpec = {
  id: 'modem-56k',
  title: 'modem_56k.mid',
  artist: 'AmpDeck 56K Modem',
  mood: 'Dial-Up',
  bpm: 120,
  key: 'G.711',
  scalePitchClasses: [0, 2, 4, 5, 7, 9, 11],
  durationSec: 18.0,
  isModem: true,
  patches: {
    lead: { waveform: 'sine', attackSec: 0.005, decaySec: 0.05, sustainLevel: 1, releaseSec: 0.02, gain: 0.2 },
    bass: { waveform: 'sine', attackSec: 0.005, decaySec: 0.05, sustainLevel: 1, releaseSec: 0.02, gain: 0.2 },
    arp: { waveform: 'square', attackSec: 0.005, decaySec: 0.05, sustainLevel: 1, releaseSec: 0.02, gain: 0.15 },
    pad: { waveform: 'sine', attackSec: 0.005, decaySec: 0.05, sustainLevel: 1, releaseSec: 0.02, gain: 0.1 },
  },
  sections: [
    {
      name: 'handshake',
      startSec: 0,
      endSec: 18,
      bars: 9,
    },
  ],
  notes: [],
  drums: [],
  modemPhases: MODEM_PHASES,
};

export const TRACKS: readonly TrackSpec[] = [
  SILICON_BREEZE,
  NEON_HORIZON,
  RAIN_ON_CRT,
  TURBO_COIN,
  PIXEL_POLKA,
  JULY_AFTERNOON,
  MODEM_56K,
];

export const TRACK_SUMMARIES: readonly TrackSummary[] = TRACKS.map((t) => ({
  id: t.id,
  title: t.title,
  mood: t.mood,
  bpm: t.bpm,
  key: t.key,
  durationSec: t.durationSec,
  ...(t.isModem ? { isModem: true } : {}),
}));
