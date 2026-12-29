// Generative ambient felt-piano music engine for Dominikraft.
// Pure Web Audio synthesis — slow, wandering modal phrases with long peaceful pauses.

import { ac as getDefaultAudioContext } from '../../../sound'

export interface MusicController {
  start(volume?: number): void
  stop(fadeSeconds?: number): void
  setVolume(volume: number): void
  isPlaying(): boolean
}

interface ModeSpec {
  name: string
  rootMidi: number
  intervals: readonly number[]
  bassMidis: readonly number[]
}

const MODES: readonly ModeSpec[] = [
  {
    name: 'C Lydian',
    rootMidi: 60,
    intervals: [0, 2, 4, 6, 7, 9, 11],
    bassMidis: [48, 43, 53, 50],
  },
  {
    name: 'A natural minor',
    rootMidi: 57,
    intervals: [0, 2, 3, 5, 7, 8, 10],
    bassMidis: [45, 41, 48, 43, 50],
  },
  {
    name: 'F major',
    rootMidi: 53,
    intervals: [0, 2, 4, 5, 7, 9, 11],
    bassMidis: [41, 48, 46, 50, 45],
  },
  {
    name: 'D Dorian',
    rootMidi: 62,
    intervals: [0, 2, 3, 5, 7, 9, 10],
    bassMidis: [50, 48, 43, 45, 53],
  },
  {
    name: 'G major',
    rootMidi: 55,
    intervals: [0, 2, 4, 5, 7, 9, 11],
    bassMidis: [43, 50, 52, 48],
  },
]

const DEFAULT_VOLUME = 0.35

function clampVolume(v: number): number {
  if (!Number.isFinite(v)) return DEFAULT_VOLUME
  return Math.min(1, Math.max(0, v))
}

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12)
}

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min)
}

function randInt(min: number, maxInclusive: number): number {
  return Math.floor(min + Math.random() * (maxInclusive - min + 1))
}

function buildScaleDegrees(mode: ModeSpec): number[] {
  const notes: number[] = []
  for (let oct = 0; oct <= 1; oct++) {
    for (const semi of mode.intervals) {
      notes.push(mode.rootMidi + oct * 12 + semi)
    }
  }
  notes.push(mode.rootMidi + 24)
  return notes
}

export function createMusic(getCtx: () => AudioContext | null = getDefaultAudioContext): MusicController {
  let playing = false
  let targetVolume = DEFAULT_VOLUME

  let activeCtx: AudioContext | null = null
  let masterGain: GainNode | null = null
  let noteSink: AudioNode | null = null
  let busNodes: AudioNode[] = []

  let scheduleTimer: ReturnType<typeof setTimeout> | null = null
  let stopCleanupTimer: ReturnType<typeof setTimeout> | null = null
  const activeNoteCleanups = new Set<() => void>()

  let lastModeIndex = -1
  let currentModeIndex = 0
  let currentScale: number[] = buildScaleDegrees(MODES[0])
  let degreeCursor = 4
  let motifSteps: number[] = [0, 1, 2, -1]
  let motifIdx = 0
  let phrasesRemaining = 0
  let notesRemainingInPhrase = 0
  let notesSinceBass = 0

  function clearScheduleTimer(): void {
    if (scheduleTimer !== null) {
      clearTimeout(scheduleTimer)
      scheduleTimer = null
    }
  }

  function clearStopCleanupTimer(): void {
    if (stopCleanupTimer !== null) {
      clearTimeout(stopCleanupTimer)
      stopCleanupTimer = null
    }
  }

  function teardownAudioGraph(): void {
    clearStopCleanupTimer()
    const cleanups = Array.from(activeNoteCleanups)
    for (const fn of cleanups) {
      fn()
    }
    activeNoteCleanups.clear()

    for (const node of busNodes) {
      try {
        node.disconnect()
      } catch {
        /* already disconnected */
      }
    }
    busNodes = []
    masterGain = null
    noteSink = null
    activeCtx = null
  }

  function buildAudioGraph(ctx: AudioContext): boolean {
    teardownAudioGraph()
    activeCtx = ctx

    const master = ctx.createGain()
    const now = typeof ctx.currentTime === 'number' ? ctx.currentTime : 0
    master.gain.setValueAtTime(0.0001, now)
    master.connect(ctx.destination)
    masterGain = master
    busNodes.push(master)

    if (typeof ctx.createDelay === 'function') {
      const bus = ctx.createGain()
      bus.gain.setValueAtTime(1, now)
      bus.connect(master)

      const delay = ctx.createDelay(1.0)
      delay.delayTime.setValueAtTime(0.38, now)

      const echoFilter = ctx.createBiquadFilter()
      echoFilter.type = 'lowpass'
      echoFilter.frequency.setValueAtTime(920, now)
      echoFilter.Q.setValueAtTime(0.7, now)

      const feedback = ctx.createGain()
      feedback.gain.setValueAtTime(0.24, now)

      const wet = ctx.createGain()
      wet.gain.setValueAtTime(0.16, now)

      bus.connect(delay)
      delay.connect(echoFilter)
      echoFilter.connect(feedback)
      feedback.connect(delay)
      echoFilter.connect(wet)
      wet.connect(master)

      noteSink = bus
      busNodes.push(bus, delay, echoFilter, feedback, wet)
    } else {
      noteSink = master
    }

    return true
  }

  function playFeltNote(midi: number, velocity: number, decaySec: number): void {
    const ctx = activeCtx
    const sink = noteSink
    if (!ctx || !sink || !playing) return

    const t0 = typeof ctx.currentTime === 'number' ? ctx.currentTime : 0
    const freq = midiToFreq(midi)
    const attack = randRange(0.018, 0.025)
    const dur = Math.max(1.8, decaySec)
    const stopAt = t0 + dur + 0.06

    const fundOsc = ctx.createOscillator()
    const warmOsc = ctx.createOscillator()
    const overtoneOsc = ctx.createOscillator()

    fundOsc.type = 'sine'
    fundOsc.frequency.setValueAtTime(freq, t0)

    warmOsc.type = 'triangle'
    warmOsc.frequency.setValueAtTime(freq * 1.0018, t0)

    overtoneOsc.type = 'sine'
    overtoneOsc.frequency.setValueAtTime(freq * 2, t0)

    const fundGain = ctx.createGain()
    fundGain.gain.setValueAtTime(0.68, t0)

    const warmGain = ctx.createGain()
    warmGain.gain.setValueAtTime(0.24, t0)

    const overtoneGain = ctx.createGain()
    overtoneGain.gain.setValueAtTime(0.11, t0)
    overtoneGain.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.min(1.1, dur * 0.4))

    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    const startCutoff = midi < 54 ? 1150 : 1620
    const endCutoff = midi < 54 ? 420 : 580
    filter.frequency.setValueAtTime(startCutoff, t0)
    filter.frequency.exponentialRampToValueAtTime(endCutoff, t0 + Math.min(2.4, dur * 0.7))
    filter.Q.setValueAtTime(0.7, t0)

    const envGain = ctx.createGain()
    const peak = Math.max(0.002, Math.min(0.32, velocity))
    envGain.gain.setValueAtTime(0.0001, t0)
    envGain.gain.linearRampToValueAtTime(peak, t0 + attack)
    envGain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)

    fundOsc.connect(fundGain)
    warmOsc.connect(warmGain)
    overtoneOsc.connect(overtoneGain)
    fundGain.connect(filter)
    warmGain.connect(filter)
    overtoneGain.connect(filter)
    filter.connect(envGain)
    envGain.connect(sink)

    const nodes: AudioNode[] = [
      fundOsc,
      warmOsc,
      overtoneOsc,
      fundGain,
      warmGain,
      overtoneGain,
      filter,
      envGain,
    ]
    const oscs: OscillatorNode[] = [fundOsc, warmOsc, overtoneOsc]

    let cleaned = false
    let noteTimer: ReturnType<typeof setTimeout> | null = null

    const cleanup = (): void => {
      if (cleaned) return
      cleaned = true
      activeNoteCleanups.delete(cleanup)
      if (noteTimer !== null) {
        clearTimeout(noteTimer)
        noteTimer = null
      }
      fundOsc.onended = null
      try {
        envGain.gain.cancelScheduledValues(0)
        envGain.gain.setValueAtTime(0, typeof ctx.currentTime === 'number' ? ctx.currentTime : 0)
      } catch {
        /* ignore */
      }
      for (const osc of oscs) {
        try {
          osc.stop()
        } catch {
          /* already stopped */
        }
      }
      for (const node of nodes) {
        try {
          node.disconnect()
        } catch {
          /* already disconnected */
        }
      }
    }

    activeNoteCleanups.add(cleanup)
    fundOsc.onended = () => cleanup()
    noteTimer = setTimeout(cleanup, Math.ceil((dur + 0.18) * 1000))

    for (const osc of oscs) {
      osc.start(t0)
      osc.stop(stopAt)
    }
  }

  function startNewPiece(): void {
    let nextIdx = randInt(0, MODES.length - 1)
    if (MODES.length > 1 && nextIdx === lastModeIndex) {
      nextIdx = (nextIdx + 1) % MODES.length
    }
    lastModeIndex = nextIdx
    currentModeIndex = nextIdx
    const mode = MODES[currentModeIndex]
    currentScale = buildScaleDegrees(mode)
    degreeCursor = randInt(2, 7)

    const motifChoices: number[][] = [
      [1, 1, -1, 2, -1],
      [0, 1, 2, -1],
      [-1, -1, 2, 1],
      [1, 2, -1, -2],
    ]
    motifSteps = motifChoices[randInt(0, motifChoices.length - 1)]
    motifIdx = 0
    phrasesRemaining = randInt(3, 5)
    startNextPhrase()
  }

  function startNextPhrase(): void {
    if (!playing) return
    if (phrasesRemaining <= 0) {
      const piecePauseMs = Math.round(randRange(12000, 24000))
      clearScheduleTimer()
      scheduleTimer = setTimeout(() => {
        if (!playing) return
        startNewPiece()
      }, piecePauseMs)
      return
    }
    phrasesRemaining -= 1
    notesRemainingInPhrase = randInt(4, 8)
    notesSinceBass = 99
    stepMelodyNote()
  }

  function stepMelodyNote(): void {
    if (!playing) return
    if (notesRemainingInPhrase <= 0) {
      const phrasePauseMs = Math.round(randRange(3000, 9000))
      clearScheduleTimer()
      scheduleTimer = setTimeout(() => {
        if (!playing) return
        startNextPhrase()
      }, phrasePauseMs)
      return
    }

    notesRemainingInPhrase -= 1
    const mode = MODES[currentModeIndex]

    if (notesSinceBass >= randInt(2, 4)) {
      notesSinceBass = 0
      const bassRoot = mode.bassMidis[randInt(0, mode.bassMidis.length - 1)]
      playFeltNote(bassRoot, randRange(0.11, 0.16), randRange(3.6, 4.5))
      if (Math.random() < 0.45) {
        playFeltNote(bassRoot + 7, randRange(0.06, 0.1), randRange(3.2, 4.1))
      }
    } else {
      notesSinceBass += 1
    }

    const step = motifSteps[motifIdx % motifSteps.length]
    motifIdx += 1
    const jitter = Math.random() < 0.25 ? (Math.random() < 0.5 ? -1 : 1) : 0
    degreeCursor = Math.max(0, Math.min(currentScale.length - 1, degreeCursor + step + jitter))

    if (notesRemainingInPhrase === 0) {
      const anchors = [0, 2, 4, 7]
      const nearest = anchors.reduce((best, a) =>
        Math.abs(a - degreeCursor) < Math.abs(best - degreeCursor) ? a : best,
      )
      degreeCursor = nearest
    }

    const midi = currentScale[degreeCursor]
    const vel = randRange(0.14, 0.22)
    const decay = notesRemainingInPhrase === 0 ? randRange(3.2, 4.4) : randRange(2.2, 3.4)
    playFeltNote(midi, vel, decay)

    const gapMs = Math.round(randRange(700, 2600))
    clearScheduleTimer()
    scheduleTimer = setTimeout(() => {
      stepMelodyNote()
    }, gapMs)
  }

  return {
    start(volume?: number): void {
      if (volume !== undefined) {
        targetVolume = clampVolume(volume)
      }
      if (playing) {
        if (masterGain && activeCtx) {
          const now = typeof activeCtx.currentTime === 'number' ? activeCtx.currentTime : 0
          const target = Math.max(0.0001, targetVolume)
          try {
            masterGain.gain.cancelScheduledValues(now)
            masterGain.gain.setValueAtTime(Math.max(0.0001, masterGain.gain.value), now)
          } catch {
            /* ignore */
          }
          masterGain.gain.linearRampToValueAtTime(target, now + 0.35)
        }
        return
      }

      const ctx = getCtx()
      if (!ctx) return

      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        try {
          const maybePromise = ctx.resume()
          if (maybePromise && typeof maybePromise.catch === 'function') {
            void maybePromise.catch(() => {})
          }
        } catch {
          /* ignore */
        }
      }

      buildAudioGraph(ctx)
      playing = true

      if (masterGain) {
        const now = typeof ctx.currentTime === 'number' ? ctx.currentTime : 0
        const target = Math.max(0.0001, targetVolume)
        masterGain.gain.setValueAtTime(0.0001, now)
        masterGain.gain.exponentialRampToValueAtTime(target, now + 1.5)
      }

      clearScheduleTimer()
      scheduleTimer = setTimeout(() => {
        if (!playing) return
        startNewPiece()
      }, 60)
    },

    stop(fadeSeconds = 1.2): void {
      playing = false
      clearScheduleTimer()

      const ctx = activeCtx
      const master = masterGain
      if (!ctx || !master) {
        teardownAudioGraph()
        return
      }

      const fade = Math.max(0, Number.isFinite(fadeSeconds) ? fadeSeconds : 1.2)
      if (fade <= 0.01) {
        teardownAudioGraph()
        return
      }

      const now = typeof ctx.currentTime === 'number' ? ctx.currentTime : 0
      try {
        master.gain.cancelScheduledValues(now)
        master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), now)
      } catch {
        /* ignore */
      }
      master.gain.exponentialRampToValueAtTime(0.0001, now + fade)

      clearStopCleanupTimer()
      stopCleanupTimer = setTimeout(() => {
        if (!playing) {
          teardownAudioGraph()
        }
      }, Math.ceil((fade + 0.05) * 1000))
    },

    setVolume(volume: number): void {
      targetVolume = clampVolume(volume)
      if (!playing || !masterGain || !activeCtx) return
      const now = typeof activeCtx.currentTime === 'number' ? activeCtx.currentTime : 0
      const target = Math.max(0.0001, targetVolume)
      try {
        masterGain.gain.cancelScheduledValues(now)
        masterGain.gain.setValueAtTime(Math.max(0.0001, masterGain.gain.value), now)
      } catch {
        /* ignore */
      }
      masterGain.gain.linearRampToValueAtTime(target, now + 0.2)
    },

    isPlaying(): boolean {
      return playing
    },
  }
}

const defaultMusic = createMusic()

export function startMusic(volume?: number): void {
  defaultMusic.start(volume)
}

export function stopMusic(fadeSeconds?: number): void {
  defaultMusic.stop(fadeSeconds)
}

export function setMusicVolume(volume: number): void {
  defaultMusic.setVolume(volume)
}

export function isMusicPlaying(): boolean {
  return defaultMusic.isPlaying()
}
