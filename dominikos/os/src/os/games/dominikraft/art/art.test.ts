import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi, afterEach } from 'vitest'
import { TILES } from '../core/blocks'
import {
  TILE_NAMES,
  GREY_TILES,
  CUTOUT_TILES,
  TINTED_TILES,
  TRANSLUCENT_TILES,
  SEAMLESS_TILES,
  paintTile,
  PICTURE_NAMES,
} from './tiles'
import { COLOUR_NAMES } from './pixel'
import { ITEM_NAMES, DYE_NAMES, HUD_NAMES, paintItem, paintHud } from './icons'
import {
  BOX_FACES,
  CREATURE_NAMES,
  COAT_VARIANTS,
  getModel,
  paintSkin,
} from './skins'
import {
  MAX_VOICES,
  SOUND_KINDS,
  SOUND_MATERIALS,
  CREATURE_VOICES,
  setAudioContext,
  getActiveVoiceCount,
  stopAllSounds,
  play,
} from './sounds'
import { createMusic } from './music'

const BYTES = 16 * 16 * 4

function bufKey(buf: Uint8ClampedArray): string {
  return Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength).toString('base64')
}

function seamStats(buf: Uint8ClampedArray): {
  seamH: number
  innerH: number
  seamV: number
  innerV: number
} {
  const diff = (x1: number, y1: number, x2: number, y2: number) => {
    const a = (y1 * 16 + x1) * 4
    const b = (y2 * 16 + x2) * 4
    if (buf[a + 3] === 0 && buf[b + 3] === 0) return 0
    return (
      Math.abs(buf[a] - buf[b]) +
      Math.abs(buf[a + 1] - buf[b + 1]) +
      Math.abs(buf[a + 2] - buf[b + 2]) +
      Math.abs(buf[a + 3] - buf[b + 3])
    ) / 3
  }

  let seamH = 0
  let innerH = 0
  let seamV = 0
  let innerV = 0
  for (let y = 0; y < 16; y++) {
    seamH += diff(0, y, 15, y)
    for (let x = 0; x < 15; x++) innerH += diff(x, y, x + 1, y)
  }
  for (let x = 0; x < 16; x++) {
    seamV += diff(x, 0, x, 15)
    for (let y = 0; y < 15; y++) innerV += diff(x, y, x, y + 1)
  }
  return {
    seamH: seamH / 16,
    innerH: innerH / (16 * 15),
    seamV: seamV / 16,
    innerV: innerV / (16 * 15),
  }
}

describe('Dominikraft tiles', () => {
  it('covers every tile registered in core/blocks.ts TILES', () => {
    for (const name of TILES) {
      expect(TILE_NAMES).toContain(name)
      const buf = paintTile(name)
      expect(buf).toBeInstanceOf(Uint8ClampedArray)
      expect(buf.length).toBe(BYTES)
    }
    expect(TILE_NAMES.length).toBe(TILES.length)
  })

  it('is deterministic, immutable on return, and throws on unknown tiles', () => {
    const a = paintTile('stone')
    const b = paintTile('stone')
    expect(a).toEqual(b)
    a[0] = (a[0] + 77) & 255
    const c = paintTile('stone')
    expect(c).toEqual(b)
    expect(() => paintTile('nonexistent_tile_xyz')).toThrow()
  })

  it('enforces greyscale, cutout, translucent, and opaque alpha rules', () => {
    for (const name of TILE_NAMES) {
      const buf = paintTile(name)
      const isGrey = GREY_TILES.has(name)
      const isCutout = CUTOUT_TILES.has(name)
      const targetAlpha = TRANSLUCENT_TILES.get(name)

      let opaqueCount = 0
      let clearCount = 0
      for (let i = 0; i < BYTES; i += 4) {
        const r = buf[i]
        const g = buf[i + 1]
        const b = buf[i + 2]
        const a = buf[i + 3]
        if (a > 0) opaqueCount++
        else clearCount++

        if (isCutout) {
          expect(a === 0 || a === 255, `${name} invalid cutout alpha ${a}`).toBe(true)
        } else if (targetAlpha !== undefined) {
          expect(a, `${name} translucent alpha`).toBeGreaterThanOrEqual(targetAlpha - 15)
          expect(a, `${name} translucent alpha`).toBeLessThanOrEqual(targetAlpha + 15)
        } else if (!TINTED_TILES.has(name)) {
          expect(a, `${name} expected opaque alpha 255, got ${a}`).toBe(255)
        }

        if (isGrey && a > 0) {
          expect(r, `${name} grey R===G`).toBe(g)
          expect(g, `${name} grey G===B`).toBe(b)
        }
      }

      expect(opaqueCount, `${name} has visible pixels`).toBeGreaterThan(0)
      if (isCutout) {
        expect(clearCount, `${name} has see-through pixels`).toBeGreaterThan(0)
      }
    }
  })

  it('keeps seams quiet on all repeating tiles', () => {
    for (const name of SEAMLESS_TILES) {
      const buf = paintTile(name)
      const { seamH, innerH, seamV, innerV } = seamStats(buf)
      // Seam difference must stay in line with interior texture contrast
      expect(seamH, `${name} horizontal seam ${seamH.toFixed(1)} vs inner ${innerH.toFixed(1)}`).toBeLessThanOrEqual(
        Math.max(innerH * 1.9 + 8, 28),
      )
      expect(seamV, `${name} vertical seam ${seamV.toFixed(1)} vs inner ${innerV.toFixed(1)}`).toBeLessThanOrEqual(
        Math.max(innerV * 1.9 + 8, 28),
      )
    }
  })

  it('produces a unique image for every tile name', () => {
    const seen = new Map<string, string>()
    for (const name of TILE_NAMES) {
      const key = bufKey(paintTile(name))
      expect(seen.has(key), `duplicate tile image: ${name} === ${seen.get(key)}`).toBe(false)
      seen.set(key, name)
    }
  })
})

describe('farm and fishing pictures', () => {
  const names = ['carrot', 'potato', 'beetroot', 'beetroot_seeds', 'pumpkin_seeds', 'melon_seeds', 'melon_slice', 'sugar', 'baked_potato', 'cookie',
    'pumpkin_pie', 'beetroot_soup', 'vegetable_stew', 'golden_carrot', 'fishing_rod', 'silverfin', 'cooked_silverfin', 'mudgill', 'cooked_mudgill']
  it('paints each by key with binary alpha and no two alike', () => {
    const seen = new Set<string>()
    for (const n of names) {
      const b = paintItem(n)
      for (let i = 3; i < BYTES; i += 4) expect(b[i] === 0 || b[i] === 255, n).toBe(true)
      seen.add(bufKey(b))
    }
    expect(seen.size).toBe(names.length)
  })
  it('the cookie is a round disc with dark chips, not a lump like the potato', () => {
    const b = paintItem('cookie'), solid: number[][] = []
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (b[(y * 16 + x) * 4 + 3]) solid.push([x, y])
    const w = Math.max(...solid.map(p => p[0])) - Math.min(...solid.map(p => p[0])) + 1
    const h = Math.max(...solid.map(p => p[1])) - Math.min(...solid.map(p => p[1])) + 1
    expect(Math.abs(w - h)).toBeLessThanOrEqual(1)
    // a disc fills about pi/4 of its box; the potato does not
    expect(solid.length / (w * h)).toBeGreaterThan(.72)
    const dark = solid.filter(([x, y]) => b[(y * 16 + x) * 4] < 80).length
    expect(dark).toBeGreaterThan(10)
    expect(bufKey(b)).not.toBe(bufKey(paintItem('baked_potato')))
  })
  it('crop stages differ and keep real see-through pixels', () => {
    for (const k of ['carrots', 'potatoes', 'beetroots', 'stem']) {
      const imgs = [0, 1, 2, 3].map(i => paintTile(`${k}_${i}`))
      expect(new Set(imgs.map(bufKey)).size).toBe(4)
      for (const b of imgs) expect([...b].some((v, i) => i % 4 === 3 && v === 0)).toBe(true)
    }
  })
})

describe('Dominikraft items and HUD', () => {
  const PLAN_BASE_ITEMS = [
    'stick', 'coal', 'charcoal', 'iron_ingot', 'gold_ingot', 'diamond', 'leather', 'feather',
    'string', 'bone', 'gunpowder', 'flint', 'wheat', 'seeds', 'bread', 'apple', 'golden_apple',
    'pork', 'cooked_pork', 'beef', 'cooked_beef', 'mutton', 'cooked_mutton', 'chicken',
    'cooked_chicken', 'rotten_meat', 'egg', 'bucket', 'water_bucket', 'lava_bucket',
    'milk_bucket', 'flint_and_steel', 'shears', 'bow', 'arrow', 'bone_meal', 'bowl',
    'mushroom_stew',
  ]
  const TOOL_MATS = ['wood', 'stone', 'iron', 'gold', 'diamond']
  const TOOL_KINDS = ['sword', 'pickaxe', 'axe', 'shovel', 'hoe']
  const ARMOUR_MATS = ['leather', 'iron', 'gold', 'diamond']
  const ARMOUR_PIECES = ['helmet', 'chestplate', 'leggings', 'boots']
  const PLAN_HUD = [
    'heart_full', 'heart_half', 'heart_empty',
    'food_full', 'food_half', 'food_empty',
    'armour_full', 'armour_half', 'armour_empty',
    'bubble', 'crosshair', 'slot', 'selected_slot',
    'pad_up', 'pad_down', 'pad_left', 'pad_right', 'pad_upleft', 'pad_upright', 'pad_sneak', 'pad_more', 'pad_jump',
  ]

  it('paints every plan item with binary alpha and unique artwork', () => {
    const expected = [
      ...PLAN_BASE_ITEMS,
      ...TOOL_MATS.flatMap(m => TOOL_KINDS.map(k => `${m}_${k}`)),
      ...ARMOUR_MATS.flatMap(m => ARMOUR_PIECES.map(p => `${m}_${p}`)),
    ]
    expect(ITEM_NAMES.length).toBe(expected.length)
    const seen = new Map<string, string>()
    for (const name of expected) {
      expect(ITEM_NAMES).toContain(name)
      const buf = paintItem(name)
      expect(buf.length).toBe(BYTES)
      expect(paintItem(name)).toEqual(buf)
      let solid = 0
      for (let i = 3; i < BYTES; i += 4) {
        expect(buf[i] === 0 || buf[i] === 255, `${name} alpha ${buf[i]}`).toBe(true)
        if (buf[i] === 255) solid++
      }
      expect(solid, `${name} non-empty`).toBeGreaterThan(8)
      const key = bufKey(buf)
      expect(seen.has(key), `duplicate item ${name} === ${seen.get(key)}`).toBe(false)
      seen.set(key, name)
    }
    expect(paintItem('wooden_pickaxe')).toEqual(paintItem('wood_pickaxe'))
    expect(() => paintItem('unknown_item_xyz')).toThrow()
  })

  it('paints every HUD icon with valid alpha and unique artwork', () => {
    const seen = new Map<string, string>()
    for (const name of PLAN_HUD) {
      expect(HUD_NAMES).toContain(name)
      const buf = paintHud(name)
      expect(buf.length).toBe(BYTES)
      let solid = 0
      for (let i = 3; i < BYTES; i += 4) {
        expect(buf[i] === 0 || buf[i] === 255, `${name} alpha ${buf[i]}`).toBe(true)
        if (buf[i] === 255) solid++
      }
      expect(solid).toBeGreaterThan(4)
      const key = bufKey(buf)
      expect(seen.has(key), `duplicate hud ${name} === ${seen.get(key)}`).toBe(false)
      seen.set(key, name)
    }
    expect(paintHud('armor_full')).toEqual(paintHud('armour_full'))
    expect(() => paintHud('unknown_hud_xyz')).toThrow()
  })
})

describe('Dominikraft creature models and skins', () => {
  it('defines chunky box models for player and all creatures with signature parts', () => {
    expect(CREATURE_NAMES.length).toBe(14)
    for (const c of CREATURE_NAMES) {
      const boxes = getModel(c)
      expect(boxes.length).toBeGreaterThanOrEqual(4)
      for (const b of boxes) {
        expect(b.w).toBeGreaterThan(0)
        expect(b.h).toBeGreaterThan(0)
        expect(b.d).toBeGreaterThan(0)
        expect(b.pivot.length).toBe(3)
        expect(b.tile).toContain(c)
      }
    }
    expect(getModel('goat').some(b => b.name.includes('scarf'))).toBe(true)
    expect(getModel('capybara').some(b => b.name.includes('mandarin'))).toBe(true)
    expect(getModel('fizzler').some(b => b.name.includes('fuse'))).toBe(true)
  })

  it('paints distinct opaque faces for every creature and coat variant', () => {
    const frontFaces = new Set<string>()
    for (const c of CREATURE_NAMES) {
      const boxes = getModel(c)
      const facePart = boxes.find(b => b.name === 'head') ?? boxes[0]
      const front = paintSkin(c, facePart.name, 'front')
      expect(front.length).toBe(BYTES)
      frontFaces.add(bufKey(front))

      for (const b of boxes) {
        for (const face of BOX_FACES) {
          const buf = paintSkin(c, b.name, face)
          expect(buf.length).toBe(BYTES)
          for (let i = 3; i < BYTES; i += 4) {
            expect(buf[i]).toBe(255)
          }
        }
      }
    }
    expect(frontFaces.size).toBe(CREATURE_NAMES.length)

    for (const c of ['sheep', 'cat', 'dog', 'goat', 'chicken', 'villager'] as const) {
      const variants = COAT_VARIANTS[c] ?? []
      expect(variants.length).toBeGreaterThanOrEqual(4)
      const bodyKeys = new Set<string>()
      for (const v of variants) {
        const a = paintSkin(c, 'body', 'front', v)
        const b = paintSkin(`${c}:${v}`, 'body', 'front')
        expect(a).toEqual(b)
        bodyKeys.add(bufKey(a))
      }
      expect(bodyKeys.size, `${c} variants distinct`).toBe(variants.length)
    }
  })
})

interface MockNode {
  connected: boolean
  stopped?: boolean
  onended: (() => void) | null
  connect: (dest: unknown) => unknown
  disconnect: () => void
  start?: () => void
  stop?: () => void
}

function makeMockAudioContext() {
  const nodes: MockNode[] = []
  let now = 1.0
  const makeParam = () => ({
    value: 0,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  })
  const makeNode = (stoppable = false) => {
    const n: MockNode & Record<string, unknown> = {
      connected: false,
      stopped: false,
      onended: null,
      connect(dest: unknown) {
        this.connected = true
        return dest
      },
      disconnect() {
        this.connected = false
      },
    }
    if (stoppable) {
      n.start = vi.fn()
      n.stop = vi.fn(() => {
        n.stopped = true
        if (n.onended) {
          const cb = n.onended
          n.onended = null
          cb()
        }
      })
    }
    nodes.push(n)
    return n
  }
  const ctx = {
    get currentTime() {
      return now
    },
    advance(dt: number) {
      now += dt
    },
    sampleRate: 44100,
    state: 'running',
    destination: { kind: 'dest' },
    resume: vi.fn(() => Promise.resolve()),
    createGain: () => Object.assign(makeNode(false), { gain: makeParam() }),
    createBiquadFilter: () =>
      Object.assign(makeNode(false), { type: 'lowpass', frequency: makeParam(), Q: makeParam() }),
    createDelay: () => Object.assign(makeNode(false), { delayTime: makeParam() }),
    createOscillator: () =>
      Object.assign(makeNode(true), { type: 'sine', frequency: makeParam(), detune: makeParam() }),
    createBuffer: (_ch: number, len: number, sr: number) => {
      const data = new Float32Array(len)
      return { sampleRate: sr, length: len, getChannelData: () => data }
    },
    createBufferSource: () => Object.assign(makeNode(true), { buffer: null, loop: false }),
    nodes,
  }
  return ctx
}

describe('Dominikraft sounds and music', () => {
  afterEach(() => {
    stopAllSounds()
    setAudioContext(null)
    vi.useRealTimers()
  })

  it('plays all kinds, materials, and two creature voice variants while capping at 12 voices without leaks', () => {
    const mock = makeMockAudioContext()
    setAudioContext(mock as unknown as AudioContext)

    for (const mat of SOUND_MATERIALS) {
      expect(play('step', mat, 0.8)).toBe(true)
      expect(play('dig', mat, 0.8)).toBe(true)
      expect(play('break', mat, 0.8)).toBe(true)
      expect(play('place', mat, 0.8)).toBe(true)
    }
    for (const kind of SOUND_KINDS) {
      expect(play(kind, undefined, 0.7)).toBe(true)
      expect(getActiveVoiceCount()).toBeLessThanOrEqual(MAX_VOICES)
    }
    for (const c of CREATURE_VOICES) {
      expect(play(c, '0', 0.8)).toBe(true)
      expect(play(c, '1', 0.8)).toBe(true)
      expect(getActiveVoiceCount()).toBeLessThanOrEqual(MAX_VOICES)
    }

    stopAllSounds()
    expect(getActiveVoiceCount()).toBe(0)
    expect(mock.nodes.every(n => !n.connected)).toBe(true)
  })

  it('runs generative music with start/stop fades and disconnects cleanly', () => {
    vi.useFakeTimers()
    const mock = makeMockAudioContext()
    const music = createMusic(() => mock as unknown as AudioContext)
    expect(music.isPlaying()).toBe(false)
    music.start(0.35)
    expect(music.isPlaying()).toBe(true)
    vi.advanceTimersByTime(6000)
    expect(mock.nodes.length).toBeGreaterThan(2)
    music.setVolume(0.2)
    music.stop(0.2)
    expect(music.isPlaying()).toBe(false)
    vi.advanceTimersByTime(1000)
    expect(mock.nodes.every(n => !n.connected)).toBe(true)
  })
})

describe('Dominikraft naming hygiene', () => {
  it('contains zero forbidden franchise words across art/', () => {
    const dir = path.dirname(fileURLToPath(import.meta.url))
    // Encoded in base64 so the banned words do not appear in this test either.
    const banned = [
      'bWluZWNyYWZ0',
      'bW9qYW5n',
      'Y3JlZXBlcg==',
      'c3RldmU=',
      'bmV0aGVy',
      'ZW5kZXI=',
      'cmVkc3RvbmU=',
    ].map(s => Buffer.from(s, 'base64').toString('utf8'))
    const re = new RegExp(`\\b(${banned.join('|')})\\b|${banned[0]}|${banned[1]}`, 'i')

    for (const file of fs.readdirSync(dir)) {
      if (!file.endsWith('.ts')) continue
      const content = fs.readFileSync(path.join(dir, file), 'utf8')
      expect(re.test(content), `forbidden token found in ${file}`).toBe(false)
      expect(re.test(file), `forbidden token found in filename ${file}`).toBe(false)
    }
  })
})

describe('colour, glass, picture and dye art', () => {
  const names = [
    ...COLOUR_NAMES.map(c => `${c}_glass`),
    ...COLOUR_NAMES.map(c => `${c}_wool`),
    ...PICTURE_NAMES.map(p => `picture_${p}`),
  ]
  it('paints every new tile at 1024 bytes with the right alpha contract', () => {
    for (const n of names) {
      const b = paintTile(n)
      expect(b.length, n).toBe(1024)
      if (n.endsWith('_glass')) {
        // Tinted all over: you look through every part, and the frame is denser than the pane.
        expect(TINTED_TILES.has(n), n).toBe(true)
        const pane = b[(8 * 16 + 8) * 4 + 3], frame = b[3]
        expect(pane, n).toBeGreaterThan(80)
        expect(pane, n).toBeLessThan(150)
        expect(frame, n).toBeGreaterThan(pane + 60)
        for (let i = 3; i < 1024; i += 4) expect(b[i] >= pane && b[i] < 255, n).toBe(true)
      } else for (let i = 3; i < 1024; i += 4) expect(b[i], n).toBe(255)
    }
  })
  it('keeps the 16 wools distinct', () => {
    const seen = new Set<string>()
    for (const c of COLOUR_NAMES) seen.add(Array.from(paintTile(`${c}_wool`).slice(0, 4)).join())
    const avg = COLOUR_NAMES.map(c => {
      const b = paintTile(`${c}_wool`)
      let r = 0, g = 0, bl = 0
      for (let i = 0; i < 1024; i += 4) { r += b[i]; g += b[i + 1]; bl += b[i + 2] }
      return [r / 256, g / 256, bl / 256]
    })
    for (let i = 0; i < 16; i++) for (let j = i + 1; j < 16; j++) {
      const d = Math.hypot(avg[i][0] - avg[j][0], avg[i][1] - avg[j][1], avg[i][2] - avg[j][2])
      expect(d, `${COLOUR_NAMES[i]} vs ${COLOUR_NAMES[j]}`).toBeGreaterThan(25)
    }
  })
  it('paints 16 dye icons', () => {
    expect(DYE_NAMES.length).toBe(16)
    for (const n of DYE_NAMES) expect(paintItem(n).length, n).toBe(1024)
    expect(ITEM_NAMES.some(n => n.endsWith('_dye'))).toBe(false)
  })
})
