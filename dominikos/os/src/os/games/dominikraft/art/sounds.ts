// Procedural Web Audio sound synthesis for Dominikraft.
// Zero audio files, zero external packages — pure runtime synthesis sharing DominikOS's AudioContext.

import { ac as getDefaultAudioContext } from '../../../sound'
import { noteOf } from '../core/notes'

export const MAX_VOICES = 12

export type SoundMaterial =
  | 'stone'
  | 'wood'
  | 'earth'
  | 'sand'
  | 'grass'
  | 'glass'
  | 'wool'
  | 'metal'
  | 'snow'

export type SoundKind =
  | 'note'
  | 'step'
  | 'dig'
  | 'break'
  | 'place'
  | 'pickup'
  | 'eat'
  | 'hurt'
  | 'fall'
  | 'splash'
  | 'swim'
  | 'door'
  | 'chest'
  | 'bow'
  | 'hit'
  | 'fuse'
  | 'explosion'
  | 'levelup'
  | 'orb'
  | 'click'
  | 'rain'
  | 'thunder'
  | 'cow'
  | 'pig'
  | 'sheep'
  | 'chicken'
  | 'goat'
  | 'capybara'
  | 'cat'
  | 'dog'
  | 'shambler'
  | 'bone_archer'
  | 'cave_spider'
  | 'fizzler'
  | 'villager'

export const SOUND_MATERIALS: readonly SoundMaterial[] = [
  'stone',
  'wood',
  'earth',
  'sand',
  'grass',
  'glass',
  'wool',
  'metal',
  'snow',
] as const

export const CREATURE_VOICES: readonly string[] = [
  'cow',
  'pig',
  'sheep',
  'chicken',
  'goat',
  'capybara',
  'cat',
  'dog',
  'shambler',
  'bone_archer',
  'cave_spider',
  'fizzler',
  'villager',
] as const

export const SOUND_KINDS: readonly SoundKind[] = [
  'note',
  'step',
  'dig',
  'break',
  'place',
  'pickup',
  'eat',
  'hurt',
  'fall',
  'splash',
  'swim',
  'door',
  'chest',
  'bow',
  'hit',
  'fuse',
  'explosion',
  'levelup',
  'orb',
  'click',
  'rain',
  'thunder',
  'cow',
  'pig',
  'sheep',
  'chicken',
  'goat',
  'capybara',
  'cat',
  'dog',
  'shambler',
  'bone_archer',
  'cave_spider',
  'fizzler',
  'villager',
] as const

const MATERIAL_SET = new Set<string>(SOUND_MATERIALS)
const KIND_SET = new Set<string>(SOUND_KINDS)
const CREATURE_SET = new Set<string>(CREATURE_VOICES)

const MATERIAL_ALIASES: Record<string, SoundMaterial> = {
  gravel: 'earth',
  cloth: 'wool',
  liquid: 'grass',
}

const KIND_ALIASES: Record<string, SoundKind> = {
  pick_up: 'pickup',
  level_up: 'levelup',
}

type BlockAction = 'step' | 'dig' | 'break' | 'place'

type StoppableNode = AudioScheduledSourceNode

interface ActiveVoice {
  nodes: AudioNode[]
  gains: GainNode[]
  stoppables: StoppableNode[]
  timer: ReturnType<typeof setTimeout> | null
  cleaned: boolean
  cleanup: () => void
}

let customCtx: AudioContext | null = null
const activeVoices = new Set<ActiveVoice>()
const noiseBufferCache = new WeakMap<AudioContext, AudioBuffer>()
const creatureVariantCycle = new Map<string, number>()
let noiseOffsetSeq = 0
let orbPitchSeq = 0
const ORB_NOTES = [740, 830.6, 880, 987.8, 1108.7, 932.3, 784, 1046.5]

export function setAudioContext(ctx: AudioContext | null): void {
  customCtx = ctx
}

export function getActiveVoiceCount(): number {
  return activeVoices.size
}

export function stopAllSounds(): void {
  const snapshot = Array.from(activeVoices)
  for (const voice of snapshot) {
    voice.cleanup()
  }
  activeVoices.clear()
}

function resolveCtx(): AudioContext | null {
  const ctx = customCtx ?? getDefaultAudioContext()
  if (!ctx) return null
  if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
    try {
      const maybePromise = ctx.resume()
      if (maybePromise && typeof maybePromise.catch === 'function') {
        void maybePromise.catch(() => {})
      }
    } catch {
      /* ignore mock or gesture errors */
    }
  }
  return ctx
}

function getDeterministicNoise(ctx: AudioContext): AudioBuffer {
  const sr = typeof ctx.sampleRate === 'number' && ctx.sampleRate > 0 ? ctx.sampleRate : 44100
  const cached = noiseBufferCache.get(ctx)
  if (cached && cached.sampleRate === sr) return cached

  const length = Math.max(1, Math.floor(sr))
  const buf = ctx.createBuffer(1, length, sr)
  const data = buf.getChannelData(0)
  let seed = 0x9e3779b9
  for (let i = 0; i < length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    data[i] = (seed / 0xffffffff) * 2 - 1
  }
  noiseBufferCache.set(ctx, buf)
  return buf
}

function nextNoiseOffset(buf: AudioBuffer): number {
  noiseOffsetSeq = (noiseOffsetSeq + 1) & 0x7fffffff
  const dur = typeof buf.duration === 'number' && buf.duration > 0 ? buf.duration : 1
  return ((noiseOffsetSeq * 0.173) % 0.5) * Math.min(1, dur)
}

function resolveMaterial(raw?: string): SoundMaterial {
  if (!raw) return 'stone'
  const key = raw.toLowerCase()
  if (MATERIAL_SET.has(key)) return key as SoundMaterial
  return MATERIAL_ALIASES[key] ?? 'stone'
}

function resolveKind(rawKind: string, rawMaterial?: string): { kind: SoundKind; material?: string } | null {
  const lower = rawKind.toLowerCase()
  if (lower === 'voice') {
    if (!rawMaterial) return null
    const creature = rawMaterial.toLowerCase()
    if (!CREATURE_SET.has(creature)) return null
    return { kind: creature as SoundKind, material: undefined }
  }
  const mapped = KIND_ALIASES[lower] ?? lower
  if (!KIND_SET.has(mapped)) return null
  return { kind: mapped as SoundKind, material: rawMaterial }
}

function nextCreatureVariant(creature: string, materialHint?: string): 0 | 1 {
  if (materialHint === '0') return 0
  if (materialHint === '1') return 1
  const current = creatureVariantCycle.get(creature) ?? 0
  creatureVariantCycle.set(creature, current ^ 1)
  return current === 0 ? 0 : 1
}

class VoiceSynth {
  private readonly ctx: AudioContext
  private readonly t0: number
  private readonly vol: number
  private readonly voice: ActiveVoice
  private maxEnd = 0
  private primaryStoppable: StoppableNode | null = null
  private primaryEnd = -1

  constructor(ctx: AudioContext, vol: number, voice: ActiveVoice) {
    this.ctx = ctx
    this.t0 = typeof ctx.currentTime === 'number' ? ctx.currentTime : 0
    this.vol = vol
    this.voice = voice
  }

  private trackEnd(endTime: number, node: StoppableNode): void {
    if (endTime > this.maxEnd) this.maxEnd = endTime
    if (endTime >= this.primaryEnd) {
      this.primaryEnd = endTime
      this.primaryStoppable = node
    }
  }

  osc(
    at: number,
    type: OscillatorType,
    freqStart: number,
    freqEnd: number,
    dur: number,
    gainPeak: number,
    opts?: {
      attack?: number
      filterType?: BiquadFilterType
      filterStart?: number
      filterEnd?: number
      q?: number
      midFreq?: number
      midAt?: number
    },
  ): void {
    const t = this.t0 + Math.max(0, at)
    const safeDur = Math.max(0.015, dur)
    const attack = Math.min(opts?.attack ?? 0.008, safeDur * 0.35)
    const peak = Math.max(0.0002, gainPeak * this.vol)

    const osc = this.ctx.createOscillator()
    const gain = this.ctx.createGain()
    osc.type = type

    const f0 = Math.max(20, freqStart)
    const f1 = Math.max(20, freqEnd)
    osc.frequency.setValueAtTime(f0, t)
    if (opts?.midFreq !== undefined && opts.midAt !== undefined) {
      const tMid = t + safeDur * Math.max(0.1, Math.min(0.9, opts.midAt))
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.midFreq), tMid)
    }
    if (f1 !== f0 || opts?.midFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(f1, t + safeDur)
    }

    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.linearRampToValueAtTime(peak, t + attack)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + safeDur)

    let tail: AudioNode = osc
    if (opts?.filterType) {
      const filter = this.ctx.createBiquadFilter()
      filter.type = opts.filterType
      const cf0 = Math.max(40, opts.filterStart ?? 1000)
      const cf1 = Math.max(40, opts.filterEnd ?? cf0)
      filter.frequency.setValueAtTime(cf0, t)
      if (cf1 !== cf0) filter.frequency.exponentialRampToValueAtTime(cf1, t + safeDur)
      filter.Q.setValueAtTime(opts.q ?? 1, t)
      tail.connect(filter)
      this.voice.nodes.push(filter)
      tail = filter
    }

    tail.connect(gain)
    gain.connect(this.ctx.destination)

    const stopAt = t + safeDur + 0.025
    osc.start(t)
    osc.stop(stopAt)

    this.voice.nodes.push(osc, gain)
    this.voice.gains.push(gain)
    this.voice.stoppables.push(osc)
    this.trackEnd(stopAt, osc)
  }

  oscVibrato(
    at: number,
    type: OscillatorType,
    freqStart: number,
    freqEnd: number,
    dur: number,
    gainPeak: number,
    lfoRate: number,
    lfoDepth: number,
    opts?: {
      attack?: number
      filterType?: BiquadFilterType
      filterStart?: number
      filterEnd?: number
      q?: number
      midFreq?: number
      midAt?: number
    },
  ): void {
    const t = this.t0 + Math.max(0, at)
    const safeDur = Math.max(0.03, dur)
    const attack = Math.min(opts?.attack ?? 0.02, safeDur * 0.3)
    const peak = Math.max(0.0002, gainPeak * this.vol)

    const osc = this.ctx.createOscillator()
    const lfo = this.ctx.createOscillator()
    const lfoGain = this.ctx.createGain()
    const gain = this.ctx.createGain()

    osc.type = type
    const f0 = Math.max(20, freqStart)
    const f1 = Math.max(20, freqEnd)
    osc.frequency.setValueAtTime(f0, t)
    if (opts?.midFreq !== undefined && opts.midAt !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, opts.midFreq),
        t + safeDur * Math.max(0.1, Math.min(0.9, opts.midAt)),
      )
    }
    if (f1 !== f0 || opts?.midFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(f1, t + safeDur)
    }

    lfo.type = 'sine'
    lfo.frequency.setValueAtTime(lfoRate, t)
    lfoGain.gain.setValueAtTime(lfoDepth, t)
    lfo.connect(lfoGain)
    lfoGain.connect(osc.frequency)

    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.linearRampToValueAtTime(peak, t + attack)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + safeDur)

    let tail: AudioNode = osc
    if (opts?.filterType) {
      const filter = this.ctx.createBiquadFilter()
      filter.type = opts.filterType
      const cf0 = Math.max(40, opts.filterStart ?? 800)
      const cf1 = Math.max(40, opts.filterEnd ?? cf0)
      filter.frequency.setValueAtTime(cf0, t)
      if (cf1 !== cf0) filter.frequency.exponentialRampToValueAtTime(cf1, t + safeDur)
      filter.Q.setValueAtTime(opts.q ?? 2.2, t)
      tail.connect(filter)
      this.voice.nodes.push(filter)
      tail = filter
    }

    tail.connect(gain)
    gain.connect(this.ctx.destination)

    const stopAt = t + safeDur + 0.025
    osc.start(t)
    lfo.start(t)
    osc.stop(stopAt)
    lfo.stop(stopAt)

    this.voice.nodes.push(osc, lfo, lfoGain, gain)
    this.voice.gains.push(gain)
    this.voice.stoppables.push(osc, lfo)
    this.trackEnd(stopAt, osc)
  }

  noise(
    at: number,
    dur: number,
    gainPeak: number,
    filterType: BiquadFilterType,
    freqStart: number,
    freqEnd = freqStart,
    q = 1.2,
    attackSec = 0.006,
  ): void {
    const t = this.t0 + Math.max(0, at)
    const safeDur = Math.max(0.015, dur)
    const attack = Math.min(attackSec, safeDur * 0.35)
    const peak = Math.max(0.0002, gainPeak * this.vol)

    const buf = getDeterministicNoise(this.ctx)
    const src = this.ctx.createBufferSource()
    src.buffer = buf
    src.loop = true

    const filter = this.ctx.createBiquadFilter()
    filter.type = filterType
    const cf0 = Math.max(40, freqStart)
    const cf1 = Math.max(40, freqEnd)
    filter.frequency.setValueAtTime(cf0, t)
    if (cf1 !== cf0) filter.frequency.exponentialRampToValueAtTime(cf1, t + safeDur)
    filter.Q.setValueAtTime(q, t)

    const gain = this.ctx.createGain()
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.linearRampToValueAtTime(peak, t + attack)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + safeDur)

    src.connect(filter)
    filter.connect(gain)
    gain.connect(this.ctx.destination)

    const stopAt = t + safeDur + 0.025
    src.start(t, nextNoiseOffset(buf))
    src.stop(stopAt)

    this.voice.nodes.push(src, filter, gain)
    this.voice.gains.push(gain)
    this.voice.stoppables.push(src)
    this.trackEnd(stopAt, src)
  }

  finalize(): void {
    const relDur = Math.max(0.04, this.maxEnd - this.t0)
    if (this.primaryStoppable) {
      const target = this.primaryStoppable
      target.onended = () => {
        this.voice.cleanup()
      }
    }
    this.voice.timer = setTimeout(() => {
      this.voice.cleanup()
    }, Math.ceil((relDur + 0.12) * 1000))
  }
}

function synthMaterialAction(s: VoiceSynth, action: BlockAction, mat: SoundMaterial): void {
  const isBreak = action === 'break'
  const isDig = action === 'dig'
  const isPlace = action === 'place'
  const gainScale = action === 'step' ? 0.55 : isDig ? 0.78 : isPlace ? 0.92 : 1.0

  switch (mat) {
    case 'stone': {
      const dur = action === 'step' ? 0.055 : isDig ? 0.095 : isPlace ? 0.09 : 0.15
      s.noise(0, dur, 0.24 * gainScale, 'bandpass', isPlace ? 1200 : 2100, 950, 1.8)
      s.osc(0, 'triangle', isPlace ? 130 : 165, 62, dur * 0.85, 0.18 * gainScale)
      if (isBreak) {
        s.noise(0.035, 0.1, 0.19, 'bandpass', 2700, 1400, 2.1)
        s.osc(0.04, 'sine', 240, 110, 0.07, 0.11)
      } else if (isDig) {
        s.noise(0.045, 0.06, 0.12, 'bandpass', 2500, 1800, 2.2)
      }
      break
    }
    case 'wood': {
      const dur = action === 'step' ? 0.065 : isDig ? 0.11 : isPlace ? 0.105 : 0.17
      s.osc(0, 'triangle', isPlace ? 185 : 230, 115, dur * 0.8, 0.22 * gainScale, {
        filterType: 'lowpass',
        filterStart: 900,
        filterEnd: 420,
      })
      s.osc(0.005, 'sine', 410, 270, dur * 0.55, 0.13 * gainScale)
      s.noise(0, dur * 0.7, 0.14 * gainScale, 'bandpass', 580, 380, 2.0)
      if (isBreak) {
        s.noise(0.04, 0.11, 0.16, 'bandpass', 950, 480, 1.7)
        s.osc(0.045, 'triangle', 310, 160, 0.09, 0.14)
      }
      break
    }
    case 'earth': {
      const dur = action === 'step' ? 0.065 : isDig ? 0.11 : isPlace ? 0.1 : 0.16
      s.noise(0, dur, 0.23 * gainScale, 'bandpass', 620, 320, 0.95)
      s.osc(0, 'sine', isPlace ? 105 : 122, 48, dur * 0.85, 0.2 * gainScale)
      if (isBreak) {
        s.noise(0.04, 0.11, 0.18, 'lowpass', 780, 290, 0.9)
      } else if (isDig) {
        s.noise(0.05, 0.065, 0.13, 'bandpass', 760, 440, 1.1)
      }
      break
    }
    case 'sand': {
      const dur = action === 'step' ? 0.07 : isDig ? 0.115 : isPlace ? 0.1 : 0.18
      s.noise(0, dur, 0.2 * gainScale, 'highpass', 2400, 3300, 0.9, 0.01)
      s.noise(0.015, dur * 0.8, 0.14 * gainScale, 'bandpass', 4100, 2800, 1.5)
      if (isPlace) s.osc(0, 'sine', 110, 62, 0.07, 0.11)
      if (isBreak) s.noise(0.05, 0.12, 0.15, 'bandpass', 3600, 2200, 1.3)
      break
    }
    case 'grass': {
      const dur = action === 'step' ? 0.07 : isDig ? 0.11 : isPlace ? 0.095 : 0.16
      s.noise(0, dur, 0.19 * gainScale, 'bandpass', 1650, 880, 0.85, 0.012)
      if (isPlace || isBreak) s.osc(0, 'sine', 120, 58, 0.08, 0.14 * gainScale)
      if (isBreak) s.noise(0.035, 0.12, 0.16, 'bandpass', 2100, 1050, 1.0)
      break
    }
    case 'glass': {
      if (isBreak) {
        s.noise(0, 0.14, 0.26, 'highpass', 3400, 5200, 1.1)
        s.osc(0, 'sine', 2400, 2180, 0.16, 0.18)
        s.osc(0.025, 'sine', 3350, 3100, 0.15, 0.15)
        s.osc(0.055, 'sine', 4420, 4100, 0.13, 0.12)
        s.osc(0.085, 'sine', 2880, 2600, 0.11, 0.1)
      } else {
        const dur = action === 'step' ? 0.065 : isDig ? 0.1 : 0.11
        s.osc(0, 'sine', isPlace ? 1680 : 2150, 1980, dur, 0.15 * gainScale)
        s.osc(0.008, 'sine', 3120, 2950, dur * 0.8, 0.09 * gainScale)
        s.noise(0, dur * 0.5, 0.11 * gainScale, 'highpass', 3200, 3800, 1.2)
      }
      break
    }
    case 'wool': {
      const dur = action === 'step' ? 0.065 : isDig ? 0.1 : isPlace ? 0.1 : 0.15
      s.noise(0, dur, 0.19 * gainScale, 'lowpass', 460, 220, 0.8, 0.012)
      s.osc(0, 'sine', 96, 52, dur * 0.85, 0.15 * gainScale)
      break
    }
    case 'metal': {
      const dur = action === 'step' ? 0.12 : isDig ? 0.16 : isPlace ? 0.18 : 0.28
      s.osc(0, 'sine', isPlace ? 440 : 520, 515, dur, 0.16 * gainScale)
      s.osc(0, 'sine', 1185, 1170, dur * 0.85, 0.12 * gainScale)
      s.osc(0, 'sine', 1890, 1860, dur * 0.65, 0.08 * gainScale)
      s.noise(0, 0.045, 0.15 * gainScale, 'highpass', 2600, 3200, 1.4)
      if (isBreak) {
        s.osc(0.04, 'triangle', 780, 740, 0.2, 0.12)
      }
      break
    }
    case 'snow': {
      const dur = action === 'step' ? 0.075 : isDig ? 0.11 : isPlace ? 0.1 : 0.16
      s.noise(0, dur, 0.19 * gainScale, 'bandpass', 1750, 3100, 2.3, 0.01)
      s.noise(0.015, dur * 0.75, 0.12 * gainScale, 'bandpass', 920, 1250, 1.4)
      if (isBreak) s.noise(0.045, 0.1, 0.14, 'bandpass', 2400, 3600, 2.0)
      break
    }
  }
}

function synthCreature(s: VoiceSynth, kind: SoundKind, variant: 0 | 1): void {
  switch (kind) {
    case 'cow':
      if (variant === 0) {
        s.oscVibrato(0, 'sawtooth', 128, 112, 0.56, 0.24, 4.5, 4, {
          attack: 0.05,
          filterType: 'bandpass',
          filterStart: 340,
          filterEnd: 290,
          q: 2.3,
        })
        s.osc(0.01, 'triangle', 128, 112, 0.54, 0.12)
      } else {
        s.oscVibrato(0, 'sawtooth', 152, 138, 0.48, 0.23, 5.2, 5, {
          attack: 0.04,
          midFreq: 186,
          midAt: 0.42,
          filterType: 'bandpass',
          filterStart: 420,
          filterEnd: 350,
          q: 2.1,
        })
      }
      break
    case 'pig':
      if (variant === 0) {
        s.osc(0, 'sawtooth', 195, 168, 0.22, 0.22, {
          attack: 0.015,
          midFreq: 265,
          midAt: 0.45,
          filterType: 'bandpass',
          filterStart: 680,
          filterEnd: 540,
          q: 3.1,
        })
        s.noise(0.01, 0.12, 0.09, 'bandpass', 950, 700, 1.8)
      } else {
        s.osc(0, 'sawtooth', 175, 225, 0.1, 0.2, {
          filterType: 'bandpass',
          filterStart: 620,
          filterEnd: 780,
          q: 3.0,
        })
        s.osc(0.13, 'sawtooth', 165, 138, 0.12, 0.2, {
          filterType: 'bandpass',
          filterStart: 600,
          filterEnd: 480,
          q: 2.8,
        })
        s.noise(0.13, 0.09, 0.08, 'bandpass', 850, 620, 1.6)
      }
      break
    case 'sheep':
      if (variant === 0) {
        s.oscVibrato(0, 'sawtooth', 285, 258, 0.45, 0.22, 13, 18, {
          attack: 0.02,
          filterType: 'bandpass',
          filterStart: 960,
          filterEnd: 780,
          q: 2.6,
        })
      } else {
        s.oscVibrato(0, 'sawtooth', 340, 308, 0.28, 0.21, 15, 16, {
          attack: 0.015,
          filterType: 'bandpass',
          filterStart: 1120,
          filterEnd: 940,
          q: 2.7,
        })
      }
      break
    case 'chicken':
      if (variant === 0) {
        s.osc(0, 'triangle', 520, 410, 0.09, 0.22, {
          midFreq: 740,
          midAt: 0.35,
          filterType: 'bandpass',
          filterStart: 1400,
          filterEnd: 1100,
          q: 2.0,
        })
      } else {
        s.osc(0, 'triangle', 480, 680, 0.075, 0.2, {
          filterType: 'bandpass',
          filterStart: 1350,
          filterEnd: 1550,
          q: 2.0,
        })
        s.osc(0.105, 'triangle', 560, 450, 0.1, 0.21, {
          midFreq: 810,
          midAt: 0.35,
          filterType: 'bandpass',
          filterStart: 1500,
          filterEnd: 1150,
          q: 2.0,
        })
      }
      break
    case 'goat':
      if (variant === 0) {
        s.oscVibrato(0, 'sawtooth', 330, 302, 0.41, 0.22, 22, 26, {
          attack: 0.015,
          filterType: 'bandpass',
          filterStart: 1260,
          filterEnd: 1080,
          q: 3.4,
        })
      } else {
        s.oscVibrato(0, 'sawtooth', 420, 356, 0.3, 0.21, 20, 22, {
          attack: 0.012,
          midFreq: 468,
          midAt: 0.35,
          filterType: 'bandpass',
          filterStart: 1400,
          filterEnd: 1120,
          q: 3.2,
        })
      }
      break
    case 'capybara':
      if (variant === 0) {
        s.osc(0, 'sine', 520, 620, 0.11, 0.18, { midFreq: 760, midAt: 0.5 })
        s.oscVibrato(0.06, 'triangle', 145, 128, 0.22, 0.14, 18, 8, {
          filterType: 'lowpass',
          filterStart: 420,
          filterEnd: 280,
        })
      } else {
        s.osc(0, 'sine', 640, 510, 0.14, 0.17)
        s.osc(0.03, 'triangle', 170, 130, 0.22, 0.14, {
          filterType: 'lowpass',
          filterStart: 380,
          filterEnd: 240,
        })
      }
      break
    case 'cat':
      if (variant === 0) {
        s.oscVibrato(0, 'triangle', 540, 490, 0.43, 0.22, 5.5, 9, {
          attack: 0.03,
          midFreq: 790,
          midAt: 0.38,
          filterType: 'bandpass',
          filterStart: 1100,
          filterEnd: 940,
          q: 1.8,
        })
        s.osc(0.01, 'sine', 540, 490, 0.4, 0.12, { midFreq: 790, midAt: 0.38 })
      } else {
        s.oscVibrato(0, 'triangle', 460, 780, 0.17, 0.21, 24, 18, {
          attack: 0.015,
          filterType: 'bandpass',
          filterStart: 1150,
          filterEnd: 1500,
          q: 1.9,
        })
      }
      break
    case 'dog':
      if (variant === 0) {
        s.osc(0, 'sawtooth', 340, 162, 0.13, 0.26, {
          attack: 0.006,
          filterType: 'lowpass',
          filterStart: 1300,
          filterEnd: 480,
        })
        s.noise(0, 0.08, 0.12, 'bandpass', 950, 450, 1.4)
      } else {
        s.osc(0, 'sawtooth', 430, 235, 0.09, 0.23, {
          filterType: 'lowpass',
          filterStart: 1500,
          filterEnd: 620,
        })
        s.osc(0.135, 'sawtooth', 470, 265, 0.095, 0.24, {
          filterType: 'lowpass',
          filterStart: 1600,
          filterEnd: 650,
        })
      }
      break
    case 'shambler':
      if (variant === 0) {
        s.oscVibrato(0, 'sawtooth', 105, 72, 0.6, 0.24, 6, 6, {
          attack: 0.06,
          filterType: 'bandpass',
          filterStart: 320,
          filterEnd: 210,
          q: 2.2,
        })
        s.noise(0.02, 0.48, 0.1, 'lowpass', 420, 240, 1.0, 0.05)
      } else {
        s.osc(0, 'sawtooth', 88, 60, 0.54, 0.22, {
          attack: 0.05,
          filterType: 'bandpass',
          filterStart: 280,
          filterEnd: 190,
          q: 2.5,
        })
        s.osc(0.01, 'sawtooth', 93, 63, 0.5, 0.16, {
          attack: 0.05,
          filterType: 'lowpass',
          filterStart: 340,
          filterEnd: 200,
        })
        s.noise(0.03, 0.42, 0.11, 'bandpass', 520, 260, 1.4, 0.04)
      }
      break
    case 'bone_archer':
      if (variant === 0) {
        s.noise(0, 0.04, 0.22, 'bandpass', 1650, 1400, 4.5, 0.002)
        s.noise(0.055, 0.04, 0.2, 'bandpass', 2150, 1850, 4.5, 0.002)
        s.noise(0.115, 0.045, 0.18, 'bandpass', 1850, 1550, 4.2, 0.002)
        s.osc(0, 'triangle', 920, 620, 0.03, 0.12)
        s.osc(0.055, 'triangle', 1120, 740, 0.03, 0.11)
      } else {
        s.noise(0, 0.045, 0.22, 'bandpass', 1450, 1200, 4.0, 0.002)
        s.osc(0, 'sine', 2550, 2100, 0.035, 0.1)
        s.noise(0.08, 0.05, 0.21, 'bandpass', 1950, 1650, 4.2, 0.002)
        s.osc(0.08, 'sine', 3050, 2500, 0.035, 0.1)
      }
      break
    case 'cave_spider':
      if (variant === 0) {
        for (let i = 0; i < 4; i++) {
          s.noise(i * 0.052, 0.035, 0.17, 'bandpass', 3300 + i * 320, 2700, 3.4, 0.002)
        }
        s.noise(0.02, 0.2, 0.1, 'highpass', 3800, 4400, 1.2)
      } else {
        s.noise(0, 0.2, 0.2, 'highpass', 3600, 4600, 1.3, 0.008)
        s.osc(0.01, 'sawtooth', 2600, 1350, 0.16, 0.11, {
          filterType: 'bandpass',
          filterStart: 3200,
          filterEnd: 1800,
          q: 2.5,
        })
      }
      break
    case 'fizzler':
      if (variant === 0) {
        s.noise(0, 0.48, 0.24, 'highpass', 1600, 5200, 1.4, 0.02)
        s.osc(0.04, 'sawtooth', 420, 980, 0.42, 0.09, {
          filterType: 'bandpass',
          filterStart: 1200,
          filterEnd: 3200,
          q: 2.5,
        })
      } else {
        s.osc(0, 'triangle', 260, 180, 0.09, 0.18)
        s.osc(0.075, 'triangle', 240, 165, 0.085, 0.16)
        s.noise(0.03, 0.38, 0.22, 'bandpass', 2400, 4200, 1.8, 0.015)
      }
      break
    case 'villager':
      if (variant === 0) {
        s.osc(0, 'triangle', 290, 345, 0.14, 0.16, {
          filterType: 'bandpass',
          filterStart: 680,
          filterEnd: 860,
          q: 2.0,
        })
        s.osc(0.12, 'sine', 350, 392, 0.13, 0.12)
      } else {
        s.osc(0, 'triangle', 330, 275, 0.16, 0.15, {
          filterType: 'bandpass',
          filterStart: 720,
          filterEnd: 580,
          q: 2.0,
        })
      }
      break
    default:
      break
  }
}

function synthSound(s: VoiceSynth, kind: SoundKind, rawMaterial?: string): void {
  switch (kind) {
    case 'step':
    case 'dig':
    case 'break':
    case 'place':
      synthMaterialAction(s, kind, resolveMaterial(rawMaterial))
      break
    case 'pickup':
      s.osc(0, 'sine', 587.33, 880, 0.075, 0.18)
      s.osc(0.055, 'sine', 880, 1318.5, 0.095, 0.2)
      break
    case 'eat':
      s.noise(0, 0.07, 0.2, 'bandpass', 1350, 900, 1.5)
      s.osc(0, 'triangle', 170, 95, 0.055, 0.14)
      s.noise(0.105, 0.075, 0.22, 'bandpass', 1600, 1050, 1.6)
      s.osc(0.105, 'triangle', 160, 88, 0.055, 0.14)
      s.noise(0.215, 0.07, 0.18, 'bandpass', 1250, 820, 1.4)
      break
    case 'hurt':
      s.osc(0, 'triangle', 155, 48, 0.14, 0.32)
      s.noise(0, 0.09, 0.22, 'bandpass', 950, 260, 1.2)
      break
    case 'fall':
      s.osc(0, 'sine', 122, 36, 0.22, 0.35)
      s.noise(0, 0.13, 0.24, 'bandpass', 1400, 480, 1.3)
      break
    case 'splash':
      s.noise(0, 0.34, 0.24, 'bandpass', 1250, 420, 0.9, 0.01)
      s.osc(0.01, 'sine', 320, 680, 0.09, 0.14)
      s.osc(0.06, 'sine', 480, 920, 0.095, 0.13)
      s.osc(0.13, 'sine', 260, 540, 0.11, 0.11)
      break
    case 'swim':
      s.noise(0, 0.22, 0.16, 'lowpass', 650, 260, 0.9, 0.025)
      s.osc(0.05, 'sine', 220, 340, 0.08, 0.07)
      break
    case 'door':
      s.osc(0, 'sawtooth', 190, 215, 0.14, 0.16, {
        midFreq: 258,
        midAt: 0.45,
        filterType: 'bandpass',
        filterStart: 520,
        filterEnd: 620,
        q: 2.8,
      })
      s.noise(0.11, 0.05, 0.18, 'bandpass', 1200, 680, 2.0)
      s.osc(0.11, 'triangle', 260, 120, 0.05, 0.16)
      break
    case 'chest':
      s.osc(0, 'sawtooth', 135, 185, 0.16, 0.17, {
        filterType: 'bandpass',
        filterStart: 420,
        filterEnd: 520,
        q: 2.5,
      })
      s.osc(0, 'triangle', 140, 90, 0.12, 0.15)
      s.osc(0.14, 'sine', 880, 840, 0.06, 0.13)
      s.osc(0.14, 'sine', 1420, 1360, 0.05, 0.1)
      break
    case 'bow':
      s.oscVibrato(0, 'triangle', 280, 135, 0.15, 0.22, 26, 20)
      s.noise(0.015, 0.13, 0.16, 'bandpass', 2400, 900, 1.3)
      break
    case 'hit':
      s.noise(0, 0.06, 0.24, 'bandpass', 1800, 600, 1.2)
      s.osc(0, 'triangle', 175, 65, 0.09, 0.24)
      break
    case 'fuse':
      s.noise(0, 0.6, 0.22, 'highpass', 2800, 4400, 1.2, 0.02)
      s.noise(0.06, 0.22, 0.14, 'bandpass', 3600, 2400, 3.0)
      s.noise(0.3, 0.24, 0.15, 'bandpass', 4200, 2800, 3.2)
      break
    case 'explosion':
      s.osc(0, 'sine', 110, 24, 0.65, 0.42)
      s.osc(0, 'triangle', 140, 32, 0.45, 0.24)
      s.noise(0, 0.75, 0.36, 'lowpass', 960, 120, 0.85, 0.005)
      s.noise(0.04, 0.48, 0.22, 'bandpass', 2400, 780, 1.1)
      break
    case 'levelup': {
      const notes = [523.25, 659.25, 783.99, 1046.5]
      for (let i = 0; i < notes.length; i++) {
        const freq = notes[i]
        const at = i * 0.085
        const dur = i === notes.length - 1 ? 0.45 : 0.22
        s.osc(at, 'sine', freq, freq, dur, 0.17)
        s.osc(at, 'triangle', freq * 2, freq * 2, dur * 0.7, 0.05)
      }
      break
    }
    case 'orb': {
      const f = ORB_NOTES[orbPitchSeq++ % ORB_NOTES.length] * (0.97 + ((orbPitchSeq * 37) % 13) * 0.005)
      s.osc(0, 'sine', f, f * 1.04, 0.13, 0.14)
      s.osc(0.012, 'triangle', f * 1.5, f * 1.52, 0.09, 0.045)
      break
    }
    case 'note': {
      // Material carries the note code: voice * 32 + pitch.
      const { voice, pitch } = noteOf(Number(rawMaterial) || 0)
      const f = (voice === 'bass' ? 110 : voice === 'drum' ? 70 : 262) * 2 ** (pitch / 12)
      if (voice === 'drum') { s.osc(0, 'sine', f * 2, f, 0.14, 0.3); break }
      if (voice === 'snare') { s.noise(0, 0.12, 0.2, 'bandpass', 2400, 1800, 1.4, 0.002); s.osc(0, 'triangle', f, f, 0.06, 0.1); break }
      if (voice === 'click') { s.osc(0, 'square', f * 2, f * 2, 0.03, 0.12); break }
      s.osc(0, voice === 'bell' ? 'sine' : 'triangle', f, f, voice === 'bell' ? 0.5 : 0.25, 0.22)
      if (voice === 'bell') s.osc(0, 'sine', f * 2.76, f * 2.76, 0.2, 0.06)
      break
    }
    case 'click':
      s.osc(0, 'sine', 1100, 650, 0.032, 0.16)
      s.noise(0, 0.022, 0.1, 'bandpass', 2200, 1800, 2.0, 0.002)
      break
    case 'rain': {
      const indoors = rawMaterial === 'indoors'
      s.noise(0, 1.05, indoors ? 0.14 : 0.24, 'lowpass', indoors ? 520 : 1950, indoors ? 440 : 1750, 0.7, 0.18)
      if (!indoors) {
        s.noise(0.08, 0.9, 0.09, 'bandpass', 3600, 3200, 1.2, 0.2)
      }
      break
    }
    case 'thunder':
      s.osc(0, 'sine', 74, 26, 1.55, 0.34, { attack: 0.04 })
      s.osc(0.14, 'triangle', 92, 32, 1.35, 0.2, { attack: 0.06, filterType: 'lowpass', filterStart: 220, filterEnd: 95 })
      s.noise(0, 1.75, 0.34, 'lowpass', 620, 110, 0.85, 0.03)
      s.noise(0.22, 0.95, 0.22, 'bandpass', 920, 260, 1.1, 0.06)
      break
    default:
      if (CREATURE_SET.has(kind)) {
        synthCreature(s, kind, nextCreatureVariant(kind, rawMaterial))
      }
      break
  }
}

export function play(kind: string, material?: string, volume = 1): boolean {
  if (!Number.isFinite(volume) || volume <= 0) return false
  const resolved = resolveKind(kind, material)
  if (!resolved) return false
  const ctx = resolveCtx()
  if (!ctx) return false

  const clampedVol = Math.min(1, Math.max(0, volume))

  while (activeVoices.size >= MAX_VOICES) {
    const oldest = activeVoices.values().next().value
    if (!oldest) break
    oldest.cleanup()
  }

  const voice: ActiveVoice = {
    nodes: [],
    gains: [],
    stoppables: [],
    timer: null,
    cleaned: false,
    cleanup: () => {
      if (voice.cleaned) return
      voice.cleaned = true
      activeVoices.delete(voice)
      if (voice.timer !== null) {
        clearTimeout(voice.timer)
        voice.timer = null
      }
      const now = typeof ctx.currentTime === 'number' ? ctx.currentTime : 0
      for (const g of voice.gains) {
        try {
          g.gain.cancelScheduledValues(0)
          g.gain.setValueAtTime(0, now)
        } catch {
          /* ignore */
        }
      }
      for (const st of voice.stoppables) {
        st.onended = null
        try {
          st.stop()
        } catch {
          /* already stopped */
        }
      }
      for (const node of voice.nodes) {
        try {
          node.disconnect()
        } catch {
          /* already disconnected */
        }
      }
      voice.nodes.length = 0
      voice.gains.length = 0
      voice.stoppables.length = 0
    },
  }

  activeVoices.add(voice)
  const synth = new VoiceSynth(ctx, clampedVol, voice)
  synthSound(synth, resolved.kind, resolved.material)
  synth.finalize()
  return true
}
