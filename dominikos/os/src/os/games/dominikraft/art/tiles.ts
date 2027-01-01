import { repeaters, TILES } from '../core/blocks'
import {
  BYTES,
  Canvas16,
  COLOUR_NAMES,
  PAL,
  RGB,
  SIZE,
  clampByte,
  hash2,
  hashStr,
  mixRgb,
  quantizeRgb,
  shiftRgb,
  tileFbm,
  tileNoise,
} from './pixel'

export const TILE_NAMES: readonly string[] = Object.freeze([...TILES])

const OLD_WOOL: Record<string, true> = { white: true, red: true, orange: true, yellow: true, green: true, blue: true, purple: true, black: true }

export const GREY_TILES: ReadonlySet<string> = new Set([
  'grass_top',
  'grass_side_overlay',
  'oak_leaves',
  'birch_leaves',
  'spruce_leaves',
  'tall_grass',
  'fern',
])

export const CUTOUT_TILES: ReadonlySet<string> = new Set([
  'grass_side_overlay',
  'oak_leaves',
  'birch_leaves',
  'spruce_leaves',
  'oak_sapling',
  'birch_sapling',
  'spruce_sapling',
  'glass',
  'torch',
  'spark_dust',
  'spark_dust_on',
  'rail',
  'rail_curved',
  'driving_rail',
  'driving_rail_on',
  'feeling_rail',
  'feeling_rail_on',
  'lever',
  'spark_torch',
  'spark_torch_off',
  'ladder',
  'oak_door_upper',
  'birch_door_upper',
  'spruce_door_upper',
  'oak_trapdoor',
  'birch_trapdoor',
  'spruce_trapdoor',
  'iron_bars',
  'lantern_side',
  'lantern_top',
  'flower_pot_side',
  'flower_pot_top',
  'tall_grass',
  'fern',
  'dandelion',
  'poppy',
  'cornflower',
  'red_mushroom',
  'brown_mushroom',
  'sugar_cane',
  'wheat_0',
  'wheat_1',
  'wheat_2',
  'wheat_3',
  'wheat_4',
  'wheat_5',
  'wheat_6',
  'wheat_7',
  'break_0',
  'break_1',
  'break_2',
  'break_3',
  'break_4',
  'break_5',
  'break_6',
  'break_7',
  'break_8',
  'break_9',
  'cage',
  ...[0, 1, 2, 3].flatMap(i => ['carrots', 'potatoes', 'beetroots', 'stem'].map(k => `${k}_${i}`)),
  'pumpkin_stem_ripe',
  'melon_stem_ripe',
])

export const TRANSLUCENT_TILES: ReadonlyMap<string, number> = new Map([
  ['ice', 200],
  ['water_still_0', 170],
  ['water_still_1', 170],
  ['water_still_2', 170],
  ['water_still_3', 170],
  ['water_flow_0', 170],
  ['water_flow_1', 170],
  ['water_flow_2', 170],
  ['water_flow_3', 170],
])

/** Coloured glass: real see-through colour, the frame denser than the pane. Keeps the alpha it is painted with. */
export const TINTED_TILES: ReadonlySet<string> = new Set(COLOUR_NAMES.map(c => `${c}_glass`))

export const SEAMLESS_TILES: ReadonlySet<string> = new Set([
  'stone',
  'cobblestone',
  'mossy_cobblestone',
  'dirt',
  'grass_top',
  'sand',
  'sandstone_top',
  'sandstone_bottom',
  'gravel',
  'clay',
  'bedrock',
  'obsidian',
  'coal_ore',
  'iron_ore',
  'gold_ore',
  'diamond_ore',
  'oak_planks',
  'birch_planks',
  'spruce_planks',
  'white_wool',
  'red_wool',
  'orange_wool',
  'yellow_wool',
  'green_wool',
  'blue_wool',
  'purple_wool',
  'black_wool',
  'bricks',
  'stone_bricks',
  'snow',
  'ice',
  'water_still_0',
  'water_still_1',
  'water_still_2',
  'water_still_3',
  'water_flow_0',
  'water_flow_1',
  'water_flow_2',
  'water_flow_3',
  'lava_still_0',
  'lava_still_1',
  'lava_still_2',
  'lava_still_3',
  'oak_leaves',
  'birch_leaves',
  'spruce_leaves',
])

type Painter = (c: Canvas16) => void

const STONE_RAMP: readonly RGB[] = [
  PAL.stone[0],
  mixRgb(PAL.stone[0], PAL.stone[1], 0.5),
  PAL.stone[1],
  PAL.stone[2],
  PAL.stone[3],
]

const DIRT_RAMP: readonly RGB[] = [
  PAL.dirt[0],
  PAL.dirt[1],
  mixRgb(PAL.dirt[1], PAL.dirt[2], 0.5),
  PAL.dirt[2],
  PAL.dirt[3],
]

function wrapDist(a: number, b: number): number {
  let d = a - b
  if (d > SIZE / 2) d -= SIZE
  else if (d < -SIZE / 2) d += SIZE
  return d
}

interface VoronoiSample {
  d1: number
  d2: number
  id: number
}

function torusVoronoi(x: number, y: number, cells: number, seed: number, jitter = 0.72): VoronoiSample {
  const step = SIZE / cells
  const gx = Math.floor(x / step)
  const gy = Math.floor(y / step)
  let d1 = 999
  let d2 = 999
  let id = 0
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const cx = ((gx + ox) % cells + cells) % cells
      const cy = ((gy + oy) % cells + cells) % cells
      const px = (cx + 0.5 + (hash2(cx, cy, seed) - 0.5) * jitter) * step
      const py = (cy + 0.5 + (hash2(cx, cy, seed + 37) - 0.5) * jitter) * step
      const dx = wrapDist(x, px)
      const dy = wrapDist(y, py)
      const d = Math.hypot(dx, dy)
      if (d < d1) {
        d2 = d1
        d1 = d
        id = cy * cells + cx
      } else if (d < d2) {
        d2 = d
      }
    }
  }
  return { d1, d2, id }
}

function paintStoneBase(c: Canvas16, seed = 101): void {
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const band = tileNoise(x, y, 2, 8, seed) * 0.52 + tileFbm(x, y, seed + 17, 4, 8) * 0.34
      const micro = (hash2(x, y, seed + 91) - 0.5) * 0.14
      const v = Math.max(0, Math.min(1, 0.45 + (band - 0.3) * 0.92 + micro))
      const raw = mixRgb(PAL.stone[0], PAL.stone[3], v)
      c.set(x, y, quantizeRgb(raw, STONE_RAMP))
    }
  }
  // Subtle quiet horizontal micro-ledges (top-left catch light, soft shadow below) wrapping cleanly
  const ledges: readonly [number, number, number][] = [
    [2, 3, 4], [10, 6, 4], [4, 10, 5], [12, 13, 3],
  ]
  for (let i = 0; i < ledges.length; i++) {
    const [lx, ly, len] = ledges[i]
    for (let dx = 0; dx < len; dx++) {
      c.setWrap(lx + dx, ly, PAL.stone[3])
      c.setWrap(lx + dx, ly + 1, PAL.stone[0])
    }
  }
}

function paintCobble(c: Canvas16, mossy: boolean): void {
  const mortar: RGB = [86, 89, 95]
  const mossRamp: readonly RGB[] = [[58, 108, 42], [78, 138, 52], [104, 166, 66], [130, 188, 82]]
  const seed = 313
  const cells = 3
  const gapAt = (px: number, py: number) => {
    const s = torusVoronoi((px + SIZE) % SIZE, (py + SIZE) % SIZE, cells, seed, 0.72)
    return s.d2 - s.d1
  }
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const v = torusVoronoi(x, y, cells, seed, 0.72)
      const edge = v.d2 - v.d1
      if (edge < 0.78) {
        c.set(x, y, mossy && tileFbm(x, y, 901, 4, 8) > -0.12 ? mossRamp[0] : mortar)
        continue
      }
      const tl = gapAt(x - 1, y - 1)
      const br = gapAt(x + 1, y + 1)
      const bevel = (edge - tl) * 14 - (edge - br) * 9
      const stoneShift = (hash2(v.id, 3, 77) - 0.5) * 14
      const grain = tileFbm(x, y, 409, 4, 8) * 7
      const col = quantizeRgb(shiftRgb(PAL.stone[1], bevel + stoneShift + grain), STONE_RAMP)
      if (mossy) {
        const mn = tileFbm(x, y, 901, 4, 8)
        if ((edge < 1.55 && mn > -0.12) || (edge < 2.2 && mn > 0.35)) {
          const mCol = mn > 0.25 ? mossRamp[3] : bevel > 4 ? mossRamp[2] : mossRamp[1]
          c.set(x, y, mCol)
          continue
        }
      }
      c.set(x, y, col)
    }
  }
}

function paintDirtBase(c: Canvas16, seed = 211): void {
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const n = tileFbm(x, y, seed, 4, 8)
      const fleck = hash2(x, y, seed + 53)
      let col = quantizeRgb(mixRgb(PAL.dirt[0], PAL.dirt[3], 0.52 + n * 0.42), DIRT_RAMP)
      if (fleck > 0.94) col = [146, 132, 114]
      else if (fleck < 0.05) col = [92, 64, 42]
      c.set(x, y, col)
    }
  }
}

function paintPlanks(c: Canvas16, ramp: readonly RGB[], seed: number): void {
  const seam = shiftRgb(ramp[0], -26)
  const joints = [9, 2, 13, 6]
  for (let y = 0; y < SIZE; y++) {
    const sy = (y + 1) & 15
    const row = sy >> 2
    const ly = sy & 3
    const jx = joints[row]
    for (let x = 0; x < SIZE; x++) {
      if (ly === 3 || x === jx) {
        c.set(x, y, seam)
        continue
      }
      const grain = tileNoise(x, y, 2, 16, seed + row * 19) * 0.7 + tileNoise(x, y, 4, 16, seed + 97) * 0.3
      let base = ly === 0 ? ramp[3] : ly === 1 ? ramp[2] : ramp[1]
      if (x === (jx + 1) % SIZE) base = shiftRgb(base, 12)
      else if (x === (jx + SIZE - 1) % SIZE) base = shiftRgb(base, -10)
      c.set(x, y, quantizeRgb(shiftRgb(base, (grain - 0.5) * 18), ramp))
    }
  }
}

function paintLogSide(c: Canvas16, bark: readonly RGB[], birch: boolean, seed: number): void {
  if (birch) {
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const n = tileNoise(x, y, 4, 4, seed)
        const base = n > 0.62 ? bark[2] : n < 0.3 ? bark[0] : bark[1]
        c.set(x, y, base)
      }
    }
    const streaks: readonly [number, number, number][] = [
      [1, 2, 4], [10, 3, 5], [5, 6, 3], [13, 8, 4], [2, 11, 5], [9, 13, 4],
    ]
    for (const [sx, sy, len] of streaks) {
      for (let dx = 0; dx < len; dx++) {
        c.setWrap(sx + dx, sy, bark[3])
        if (dx > 0 && dx < len - 1 && len >= 4) c.setWrap(sx + dx, sy + 1, shiftRgb(bark[3], 24))
      }
    }
    // Delicate papery grey-tan lenticels
    for (const [lx, ly] of [[7, 1], [14, 5], [1, 7], [8, 9], [12, 11], [4, 14]]) {
      c.setWrap(lx, ly, [164, 158, 148])
      c.setWrap(lx + 1, ly, [182, 178, 170])
    }
    return
  }
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const ridge = tileNoise(x, y, 8, 2, seed)
      const fissure = tileNoise(x, y, 16, 4, seed + 41)
      const val = ridge * 0.65 + fissure * 0.35
      const col = val < 0.34 ? bark[0] : val < 0.52 ? bark[1] : val < 0.72 ? bark[2] : bark[3]
      c.set(x, y, col)
    }
  }
}

function paintLogTop(c: Canvas16, bark: readonly RGB[], heart: readonly RGB[], seed: number): void {
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const border = x === 0 || x === 15 || y === 0 || y === 15
      const corner = (x <= 1 || x >= 14) && (y <= 1 || y >= 14)
      if (border || corner) {
        const bIdx = (x + y < 15 ? 2 : 0) + (hash2(x, y, seed) > 0.5 ? 1 : 0)
        c.set(x, y, bark[Math.min(bark.length - 1, bIdx)])
        continue
      }
      const dx = x - 7.5
      const dy = y - 7.5
      const r = Math.max(Math.abs(dx), Math.abs(dy)) * 0.35 + Math.hypot(dx, dy) * 0.65
      const ring = Math.sin(r * 2.1 + tileNoise(x, y, 4, 4, seed) * 0.8)
      let col = ring > 0.25 ? heart[3] : ring > -0.25 ? heart[2] : heart[1]
      if (r < 2.2) col = heart[0]
      if (x + y < 14) col = shiftRgb(col, 8)
      else if (x + y > 18) col = shiftRgb(col, -8)
      c.set(x, y, col)
    }
  }
}

function paintOre(c: Canvas16, tones: readonly [RGB, RGB, RGB, RGB], seed: number): void {
  paintStoneBase(c, seed)
  const crevice: RGB = [78, 81, 86]
  const clusters: readonly (readonly [number, number, readonly string[]])[] = [
    [1, 2, ['.32.', '2310', '.0c.']],
    [9, 1, ['.23.', '321.', '10c.']],
    [5, 6, ['.21.', '3210', '.0c.']],
    [1, 10, ['231.', '120c', '.c..']],
    [9, 10, ['.321', '2310', '.10c']],
  ]
  for (let i = 0; i < clusters.length; i++) {
    const [ox, oy, shape] = clusters[i]
    for (let dy = 0; dy < shape.length; dy++) {
      for (let dx = 0; dx < shape[dy].length; dx++) {
        const ch = shape[dy][dx]
        if (ch === '.') continue
        if (ch === 'c') {
          c.setWrap(ox + dx, oy + dy, crevice)
          continue
        }
        c.setWrap(ox + dx, oy + dy, tones[Number(ch)])
      }
    }
  }
}

function paintWool(c: Canvas16, ramp: readonly [RGB, RGB, RGB], seed: number): void {
  const hi = shiftRgb(ramp[2], 14)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const weave = ((x + y) & 1) === 0 ? 0.08 : -0.08
      const warp = ((x & 1) === 0 && (y & 2) === 0) ? 0.1 : 0
      const fluff = tileFbm(x, y, seed, 4, 8) * 0.45 + weave + warp
      const col = fluff > 0.34 ? hi : fluff > 0.08 ? ramp[2] : fluff > -0.18 ? ramp[1] : ramp[0]
      c.set(x, y, col)
    }
  }
}

function paintLeaves(c: Canvas16, style: 'oak' | 'birch' | 'spruce'): void {
  c.clear()
  // Lush connected foliage canopies (~72-82% opaque) with crafted sunlit leaf clusters & dappled sky peepholes.
  const maps: Record<'oak' | 'birch' | 'spruce', readonly string[]> = {
    oak: [
      'LM.LLMD.LLMM.LMD',
      'MMLLMMMLLMMMMMMM',
      'DM.MMDMM.MDMMDMD',
      'LMMMLDMMLLMMDLMM',
      'LLMMMDLLMMMDLLMM',
      'MDMM.LMMMM.MDM.D',
      'DLMDLLMMMMLDMLMD',
      'LMMMLMMMDMMMMMMM',
      'MMMMDM.MDMDMM.DM',
      'DMMLLMMMLDMLMLLM',
      '.MMLMMMMLMMLMMMM',
      'LLMDMDMM.MMDMDDM',
      'LMMMLMMLMLMMLLMD',
      'MMM.DMMMMMDMM.LM',
      'DMMLLMMMDLLMMLLM',
      'MDMMMD.MDMMMDMMD',
    ],
    birch: [
      'LM.LM.LLMD.LM.MD',
      'MMLLMM.MMMLLMM.M',
      '.MMLMDLLMD.MMLMD',
      'LMM.LMMMM.LMM.LM',
      'MMDLMMD.MLMMDLMM',
      '.MLMM.LLMMLM.MMD',
      'LLMMD.MMM.LLMM.L',
      'MM.LLMMDLMM.MMLL',
      'DMLLMM.LMMD.MDMM',
      'LM.MDMLMM.LLM.MD',
      'MMLMM.MMDLMM.LMM',
      '.MDMMLMM.MMLMM.D',
      'LLMM.MMD.LMM.LLM',
      'MM.LLMMLLMM.LMMD',
      'DMLMM.MDMMDLMM.M',
      '.MDMMLMM.MDM.LMD',
    ],
    spruce: [
      'LMMMDLLMMMDLLMMD',
      'MMMMDMMLMMMDDMMM',
      'DMD.MMMDMD.MMMDD',
      'LLMMMDLLMMMDLLMM',
      'MMMMMDDMMMMMDMMM',
      'MD.LMMMDM.LMMMDD',
      'LMMMMDDLLMMMMDLM',
      'MMMDDMLMMMMDDMMM',
      'D.LLMMMD.LLMMMDD',
      'LLMMMMDDLLMMMMDL',
      'MMMMDDMLMMMMDDMM',
      'MDM.LMMMDM.LMMMD',
      'LMMMMDDLLMMMMDLM',
      'MMMDDMMLMMMDDMMM',
      'D.LMMMDM.LMMMDMD',
      'LLMMMMDDLLMMMMDL',
    ],
  }
  const palette: Record<'oak' | 'birch' | 'spruce', Record<string, RGB>> = {
    oak: { L: [222, 222, 222], M: [184, 184, 184], D: [138, 138, 138] },
    birch: { L: [232, 232, 232], M: [198, 198, 198], D: [156, 156, 156] },
    spruce: { L: [198, 198, 198], M: [162, 162, 162], D: [120, 120, 120] },
  }
  c.blit(maps[style], palette[style])
  const seed = hashStr(style + '_leaves_soft')
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const o = (y * SIZE + x) * 4
      if (c.data[o + 3] === 0) continue
      const j = Math.round((hash2(x, y, seed) - 0.5) * 14)
      const g = clampByte(c.data[o] + j)
      c.data[o] = g
      c.data[o + 1] = g
      c.data[o + 2] = g
    }
  }
  c.toGreyscale()
}

function paintGrassTop(c: Canvas16): void {
  // Fine tufted grass carpet in balanced mid-bright greyscale (no blotchy camo bands).
  const ramp: readonly RGB[] = [
    [154, 154, 154],
    [174, 174, 174],
    [194, 194, 194],
    [214, 214, 214],
  ]
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const fine = hash2(x, y, 503) * 0.42
      const tuft = tileNoise(x, y, 8, 8, 521) * 0.38
      const macro = tileNoise(x, y, 4, 4, 541) * 0.20
      const v = fine + tuft + macro
      const col = v > 0.68 ? ramp[3] : v > 0.48 ? ramp[2] : v > 0.28 ? ramp[1] : ramp[0]
      c.set(x, y, col, 255)
    }
  }
  // Add a few crisp 2px vertical sunlit blade flecks wrapping cleanly
  for (let i = 0; i < 14; i++) {
    const bx = Math.floor(hash2(i, 1, 557) * SIZE)
    const by = Math.floor(hash2(i, 2, 563) * SIZE)
    c.setWrap(bx, by, ramp[3], 255)
    c.setWrap(bx, by + 1, ramp[0], 255)
  }
  c.toGreyscale()
}

const GRASS_FRINGE = [3, 4, 5, 3, 2, 4, 6, 4, 3, 5, 4, 2, 3, 5, 4, 3]

function paintGrassSideOverlay(c: Canvas16): void {
  c.clear()
  for (let x = 0; x < SIZE; x++) {
    const h = GRASS_FRINGE[x]
    for (let y = 0; y < h; y++) {
      const tip = y === h - 1
      const crown = y === 0 || (y === 1 && (x & 1) === 0)
      const col = tip ? PAL.greyTint[0] : crown ? PAL.greyTint[3] : (x + y) % 3 === 0 ? PAL.greyTint[1] : PAL.greyTint[2]
      c.set(x, y, col, 255)
    }
  }
  c.toGreyscale()
}

function paintGrassSide(c: Canvas16): void {
  paintDirtBase(c, 211)
  for (let x = 0; x < SIZE; x++) {
    const h = GRASS_FRINGE[x]
    for (let y = 0; y < h; y++) {
      c.set(x, y, y === 0 ? PAL.grass[1] : PAL.grass[0])
    }
    c.shade(x, h, -24)
    if (h + 1 < SIZE && hash2(x, h, 31) > 0.45) c.shade(x, h + 1, -12)
  }
}

function paintSnowyGrassSide(c: Canvas16): void {
  paintDirtBase(c, 211)
  const snowProfile = [4, 5, 6, 4, 3, 5, 6, 5, 4, 5, 4, 3, 4, 6, 5, 4]
  for (let x = 0; x < SIZE; x++) {
    const h = snowProfile[x]
    for (let y = 0; y < h; y++) {
      const col = y === 0 ? PAL.snow[3] : y === h - 1 ? PAL.snow[0] : y < 2 ? PAL.snow[2] : PAL.snow[1]
      c.set(x, y, col)
    }
    c.set(x, h, [142, 168, 194])
    c.shade(x, h + 1, -18)
  }
}

function paintSand(c: Canvas16): void {
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const ripple = Math.sin(((y * 2 + Math.sin((x / SIZE) * Math.PI * 2) * 1.4) / SIZE) * Math.PI * 2) * 0.14
      const soft = tileFbm(x, y, 601, 4, 8) * 0.32
      const grain = (hash2(x, y, 607) - 0.5) * 0.34
      const t = Math.max(0, Math.min(1, 0.54 + ripple + soft + grain))
      c.set(x, y, quantizeRgb(mixRgb(PAL.sand[0], PAL.sand[3], t), PAL.sand))
    }
  }
}

function paintSandstoneTop(c: Canvas16): void {
  const rimLo = shiftRgb(PAL.sand[0], -18)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const n = tileFbm(x, y, 613, 4, 8) * 0.4 + (hash2(x, y, 619) - 0.5) * 0.25
      const t = Math.max(0, Math.min(1, 0.56 + n * 0.5))
      let col = quantizeRgb(mixRgb(PAL.sand[0], PAL.sand[3], t), PAL.sand)
      // Subtle dressed stone perimeter groove that stays quiet across tile seams
      if (x === 1 || y === 1) col = PAL.sand[3]
      else if (x === 14 || y === 14) col = rimLo
      else if (x === 0 || y === 0 || x === 15 || y === 15) col = PAL.sand[1]
      c.set(x, y, col)
    }
  }
}

function paintSandstoneBottom(c: Canvas16): void {
  const dark = shiftRgb(PAL.sand[0], -22)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const v = torusVoronoi(x, y, 5, 631, 0.85)
      const n = tileFbm(x, y, 637, 4, 8) * 0.35 + (hash2(x, y, 641) - 0.5) * 0.28
      let col = n > 0.22 ? PAL.sand[2] : n > -0.1 ? PAL.sand[1] : n > -0.35 ? PAL.sand[0] : dark
      if (v.d2 - v.d1 < 0.5) col = dark
      c.set(x, y, col)
    }
  }
}

function paintSandstoneSide(c: Canvas16): void {
  paintSandstoneTop(c)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (y === 2) c.set(x, y, shiftRgb(PAL.sand[0], -22))
      else if (y >= 3 && y <= 5) {
        const glyph = (x & 3) === 1 && y === 4 ? shiftRgb(PAL.sand[0], -30)
          : (x & 3) !== 3 && y === 3 ? PAL.sand[3] : PAL.sand[1]
        c.set(x, y, glyph)
      } else if (y === 6) c.set(x, y, shiftRgb(PAL.sand[0], -20))
      else if (y > 6) {
        const strata = tileNoise(x, y, 2, 8, 647) * 0.6 + (y % 4 === 0 ? -0.18 : 0.1)
        const col = strata > 0.45 ? PAL.sand[2] : strata > 0.2 ? PAL.sand[1] : PAL.sand[0]
        c.set(x, y, col)
      }
    }
  }
}

function paintGravel(c: Canvas16): void {
  const pebbles: readonly RGB[] = [[102, 98, 95], [122, 118, 114], [144, 140, 134], [166, 162, 155]]
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const v = torusVoronoi(x, y, 5, 701, 0.85)
      if (v.d2 - v.d1 < 0.45) {
        c.set(x, y, pebbles[0])
        continue
      }
      const pIdx = Math.floor(hash2(v.id, 1, 709) * 3) + 1
      const tl = torusVoronoi((x + 15) % SIZE, (y + 15) % SIZE, 5, 701, 0.85)
      const hi = v.d2 - v.d1 > tl.d2 - tl.d1 ? 8 : -7
      c.set(x, y, quantizeRgb(shiftRgb(pebbles[pIdx], hi), pebbles))
    }
  }
}

function paintClay(c: Canvas16): void {
  const ramp: readonly RGB[] = [[126, 134, 150], [146, 154, 170], [164, 172, 188], [182, 190, 204]]
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const lump = torusVoronoi(x, y, 4, 739, 0.8)
      const edge = lump.d2 - lump.d1 < 0.55 ? -0.25 : 0
      const n = tileFbm(x, y, 733, 4, 8) * 0.65 + (hash2(x, y, 743) - 0.5) * 0.35 + edge
      const col = n > 0.3 ? ramp[3] : n > 0.02 ? ramp[2] : n > -0.26 ? ramp[1] : ramp[0]
      c.set(x, y, col)
    }
  }
}

function paintBedrock(c: Canvas16): void {
  const ramp: readonly RGB[] = [[26, 26, 30], [46, 46, 52], [68, 68, 76], [92, 92, 100]]
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const v = torusVoronoi(x, y, 4, 809, 0.9)
      const edge = v.d2 - v.d1
      if (edge < 0.7) {
        c.set(x, y, ramp[0])
        continue
      }
      const n = hash2(v.id, 7, 811) + tileNoise(x, y, 8, 8, 821) * 0.4
      c.set(x, y, n > 0.95 ? ramp[3] : n > 0.6 ? ramp[2] : ramp[1])
    }
  }
}

function paintObsidian(c: Canvas16): void {
  const ramp: readonly RGB[] = [[13, 11, 20], [24, 19, 36], [42, 30, 64], [78, 52, 114]]
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const v = torusVoronoi(x, y, 4, 853, 0.82)
      const tl = torusVoronoi((x + 15) & 15, (y + 15) & 15, 4, 853, 0.82)
      const facetEdge = v.id !== tl.id
      const f = hash2(v.id, 9, 857)
      let col = f > 0.65 ? ramp[1] : ramp[0]
      if (facetEdge && f > 0.35) col = ramp[2]
      if (facetEdge && hash2(x, y, 877) > 0.72) col = ramp[3]
      c.set(x, y, col)
    }
  }
}

function paintBricks(c: Canvas16): void {
  const mortar: RGB = [192, 186, 176]
  const brickRamp: readonly RGB[] = [[138, 60, 46], [162, 74, 56], [184, 88, 66], [202, 110, 84]]
  for (let y = 0; y < SIZE; y++) {
    const sy = (y + 1) & 15
    const band = sy >> 2
    const ly = sy & 3
    const shift = (band & 1) * 4 + 2
    for (let x = 0; x < SIZE; x++) {
      const sx = (x + shift) & 15
      const lx = sx & 7
      if (ly === 3 || lx === 7) {
        c.set(x, y, mortar)
        continue
      }
      const bId = band * 2 + (sx >> 3)
      const varCol = (hash2(bId, 5, 911) - 0.5) * 18
      let col = brickRamp[1]
      if (ly === 0 || lx === 0) col = brickRamp[2]
      if (ly === 0 && lx === 0) col = brickRamp[3]
      else if (ly === 2 || lx === 6) col = brickRamp[0]
      c.set(x, y, quantizeRgb(shiftRgb(col, varCol + tileNoise(x, y, 8, 8, 919) * 8), brickRamp))
    }
  }
}

function paintStoneBricks(c: Canvas16): void {
  const mortar: RGB = [76, 79, 85]
  for (let y = 0; y < SIZE; y++) {
    const sy = (y + 3) & 15
    const band = sy >> 3
    const ly = sy & 7
    const shift = band * 8 + 4
    for (let x = 0; x < SIZE; x++) {
      const sx = (x + shift) & 15
      if (ly === 7 || sx === 15) {
        c.set(x, y, mortar)
        continue
      }
      let base = PAL.stone[1]
      if (ly === 0 || sx === 0) base = PAL.stone[3]
      else if (ly === 6 || sx === 14) base = PAL.stone[0]
      else base = tileFbm(x, y, 937, 4, 8) > 0.1 ? PAL.stone[2] : PAL.stone[1]
      c.set(x, y, base)
    }
  }
}

function paintBookshelf(c: Canvas16): void {
  paintPlanks(c, PAL.oak, 1001)
  const shelfBg: RGB = [38, 25, 16]
  const spines: readonly [RGB, RGB][] = [
    [[156, 44, 42], [218, 186, 104]],
    [[54, 112, 58], [212, 198, 166]],
    [[50, 78, 146], [224, 194, 108]],
    [[188, 128, 42], [238, 224, 182]],
    [[122, 62, 134], [214, 196, 152]],
    [[210, 198, 174], [142, 62, 48]],
  ]
  const paintRow = (y0: number, y1: number, seed: number) => {
    c.rect(0, y0, SIZE, y1 - y0 + 1, shelfBg)
    let x = 0
    let idx = 0
    while (x < SIZE) {
      const w = (idx + seed) % 3 === 0 ? 3 : 2
      const bw = Math.min(w, SIZE - x)
      const [col, band] = spines[(idx * 5 + seed) % spines.length]
      const h = (idx + seed) % 4 === 0 ? 1 : 0
      for (let yy = y0 + h; yy <= y1; yy++) {
        for (let dx = 0; dx < bw; dx++) {
          const isBand = yy === y0 + h + 1 || yy === y1 - 1
          const base = isBand ? band : dx === 0 ? shiftRgb(col, 14) : shiftRgb(col, -10)
          c.set(x + dx, yy, yy === y0 ? shiftRgb(base, -18) : base)
        }
      }
      x += bw + (idx % 2 === 1 && x + bw + 1 < SIZE ? 1 : 0)
      idx++
    }
  }
  paintRow(2, 6, 3)
  c.hline(0, 7, SIZE, PAL.oak[2])
  c.hline(0, 8, SIZE, PAL.oak[0])
  paintRow(9, 13, 7)
}

function paintCraftingTableTop(c: Canvas16): void {
  paintPlanks(c, PAL.oak, 1021)
  const groove = shiftRgb(PAL.oak[0], -36)
  c.rect(0, 0, SIZE, 2, PAL.oak[2])
  c.rect(0, 14, SIZE, 2, PAL.oak[0])
  c.rect(0, 0, 2, SIZE, PAL.oak[2])
  c.rect(14, 0, 2, SIZE, PAL.oak[0])
  c.rect(2, 2, 12, 12, PAL.oak[2])
  for (const p of [1, 5, 9, 14]) {
    c.hline(1, p, 14, groove)
    c.vline(p, 1, 14, groove)
  }
  for (let gy = 0; gy < 3; gy++) {
    for (let gx = 0; gx < 3; gx++) {
      const rx = 2 + gx * 4
      const ry = 2 + gy * 4
      c.rect(rx, ry, 3, 3, PAL.oak[2])
      c.bevel(rx, ry, 3, 3, 18, -16)
    }
  }
}

function paintCraftingTableSide(c: Canvas16, front: boolean): void {
  paintPlanks(c, PAL.oak, 1031)
  c.rect(0, 0, SIZE, 3, PAL.oak[1])
  c.hline(0, 0, SIZE, PAL.oak[3])
  c.hline(0, 3, SIZE, shiftRgb(PAL.oak[0], -32))
  c.vline(0, 3, 13, PAL.oak[1])
  c.vline(15, 3, 13, PAL.oak[0])
  const iron = PAL.material.iron
  const wood = PAL.material.wood
  if (front) {
    c.blit([
      '................',
      '................',
      '................',
      '................',
      '....ssss........',
      '...sMMMMs.......',
      '....ssMs........',
      '......w....iii..',
      '......w....iMi..',
      '......w....iMi..',
      '......w.....w...',
      '......w.....w...',
      '......w.....w...',
      '................',
      '................',
      '................',
    ], { s: iron[0], M: iron[3], i: iron[1], w: wood[2] })
  } else {
    c.blit([
      '................',
      '................',
      '................',
      '................',
      '...ww......ss...',
      '..w..w....s..s..',
      '...ww......ss...',
      '...sM......ss...',
      '...sMs....sMMs..',
      '...sM.....s..s..',
      '...sMs....s..s..',
      '...sM.....w..w..',
      '...ss.....w..w..',
      '................',
      '................',
      '................',
    ], { s: iron[0], M: iron[3], w: wood[2] })
  }
}

function paintFurnaceTop(c: Canvas16): void {
  paintStoneBricks(c)
  c.rect(2, 2, 12, 12, PAL.stone[1])
  c.bevel(2, 2, 12, 12, 18, -20)
  c.softNoise(1103, 6)
}

function paintFurnaceSide(c: Canvas16): void {
  // Dressed masonry furnace side distinct from stone_bricks, with top rim & lower soot band.
  const mortar: RGB = [68, 70, 76]
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const band = y < 3 ? 0 : y < 8 ? 1 : y < 13 ? 2 : 3
      const seamH = y === 2 || y === 7 || y === 12 || y === 15
      const seamV = (band === 1 && (x === 5 || x === 11)) || (band === 2 && (x === 3 || x === 10))
      if (seamH || seamV) {
        c.set(x, y, mortar)
        continue
      }
      const n = tileFbm(x, y, 1117, 4, 8)
      let col = band === 0 ? PAL.stone[2] : band === 3 ? PAL.stone[0] : n > 0.12 ? PAL.stone[2] : PAL.stone[1]
      if (y === 0 || y === 3 || y === 8 || y === 13) col = shiftRgb(col, 14)
      else if (y === 1 || y === 6 || y === 11 || y === 14) col = shiftRgb(col, -10)
      c.set(x, y, col)
    }
  }
  c.rect(5, 8, 6, 4, PAL.stone[0])
  c.rect(6, 9, 4, 2, PAL.stone[1])
  c.bevel(5, 8, 6, 4, -10, 12)
}

function paintFurnaceFront(c: Canvas16, lit: boolean): void {
  paintStoneBricks(c)
  const dark: RGB = [28, 28, 32]
  const soot: RGB = [52, 52, 58]
  c.rect(3, 2, 10, 4, soot)
  c.rect(4, 3, 8, 2, dark)
  c.hline(3, 2, 10, PAL.stone[0])
  c.hline(3, 6, 10, PAL.stone[3])
  c.rect(3, 8, 10, 6, soot)
  c.rect(4, 9, 8, 5, dark)
  c.hline(4, 8, 8, PAL.stone[0])
  if (lit) {
    const coals: readonly string[] = [
      '..ooYYoo..',
      '.oYYWWYYo.',
      'ooYYWWYYoo',
      'rroYYYYorr',
      'rrrrrrrrrr',
    ]
    c.blit(coals, {
      r: [198, 58, 18],
      o: [242, 126, 28],
      Y: [252, 204, 68],
      W: [255, 246, 184],
    }, 3, 9)
    for (let x = 2; x <= 13; x++) {
      c.shade(x, 14, 24)
      c.shade(x, 15, 16)
    }
    c.set(2, 12, shiftRgb(PAL.stone[2], 24))
    c.set(13, 12, shiftRgb(PAL.stone[2], 24))
  } else {
    c.rect(5, 12, 6, 2, [40, 40, 44])
  }
}

function paintChestBase(c: Canvas16): void {
  const dark = shiftRgb(PAL.oak[0], -30)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const border = x === 0 || x === 15 || y === 0 || y === 15
      if (border) {
        c.set(x, y, x === 0 || y === 0 ? shiftRgb(PAL.oak[1], -12) : dark)
        continue
      }
      const n = tileNoise(x, y, 4, 8, 1201)
      c.set(x, y, n > 0.5 ? PAL.oak[2] : PAL.oak[1])
    }
  }
}

function paintChestTop(c: Canvas16): void {
  paintChestBase(c)
  c.rect(2, 2, 12, 12, PAL.oak[2])
  c.bevel(2, 2, 12, 12, 16, -18)
  c.hline(2, 5, 12, PAL.oak[0])
  c.hline(2, 10, 12, PAL.oak[0])
  for (const [sx, sy] of [[2, 2], [13, 2], [2, 13], [13, 13]]) {
    c.set(sx, sy, [68, 72, 78])
  }
}

function paintChestSide(c: Canvas16): void {
  paintChestBase(c)
  c.hline(1, 5, 14, shiftRgb(PAL.oak[0], -36))
  c.hline(1, 6, 14, shiftRgb(PAL.oak[1], -14))
  c.vline(3, 1, 14, [66, 68, 74])
  c.vline(12, 1, 14, [66, 68, 74])
}

function paintChestFront(c: Canvas16): void {
  paintChestSide(c)
  const g = PAL.material.gold
  c.rect(6, 4, 4, 4, g[1])
  c.rect(6, 4, 3, 2, g[3])
  c.set(6, 4, g[4])
  c.set(7, 6, [44, 32, 18])
  c.set(8, 6, [44, 32, 18])
}

function paintGlass(c: Canvas16): void {
  c.clear()
  const hi: RGB = [224, 248, 252]
  const mid: RGB = [174, 224, 232]
  const lo: RGB = [122, 178, 192]
  for (let i = 0; i < SIZE; i++) {
    c.set(i, 0, i < 12 ? hi : mid, 255)
    c.set(0, i, i < 12 ? hi : mid, 255)
    c.set(i, 15, i > 4 ? lo : mid, 255)
    c.set(15, i, i > 4 ? lo : mid, 255)
  }
  c.set(2, 2, hi, 255)
  c.set(3, 2, hi, 255)
  c.set(2, 3, hi, 255)
  c.set(5, 4, hi, 255)
  c.set(4, 5, mid, 255)
  c.set(11, 10, hi, 255)
  c.set(10, 11, mid, 255)
}

function paintTorch(c: Canvas16): void {
  c.clear()
  for (let y = 7; y < SIZE; y++) {
    c.set(7, y, y % 3 === 0 ? PAL.oak[2] : PAL.oak[1], 255)
    c.set(8, y, y % 3 === 1 ? PAL.oak[1] : PAL.oak[0], 255)
  }
  c.set(7, 3, [255, 250, 206], 255)
  c.set(7, 4, [255, 244, 156], 255)
  c.set(8, 4, [252, 206, 74], 255)
  c.set(7, 5, [254, 224, 102], 255)
  c.set(8, 5, [244, 146, 34], 255)
  c.set(7, 6, [238, 136, 32], 255)
  c.set(8, 6, [196, 78, 22], 255)
  c.set(7, 7, [154, 68, 26], 255)
  c.set(8, 7, [104, 46, 22], 255)
}

function paintLadder(c: Canvas16): void {
  c.clear()
  for (let y = 0; y < SIZE; y++) {
    c.set(2, y, PAL.oak[2], 255)
    c.set(3, y, PAL.oak[0], 255)
    c.set(12, y, PAL.oak[2], 255)
    c.set(13, y, PAL.oak[0], 255)
  }
  for (const ry of [2, 6, 10, 14]) {
    c.hline(2, ry, 12, PAL.oak[3], 255)
    c.hline(2, ry + 1, 12, PAL.oak[1], 255)
    c.set(2, ry + 1, PAL.oak[0], 255)
    c.set(12, ry + 1, PAL.oak[0], 255)
  }
}

function paintDoorUpper(c: Canvas16): void {
  c.clear()
  c.rect(0, 0, SIZE, SIZE, PAL.oak[1], 255)
  c.bevel(0, 0, SIZE, SIZE, 16, -20)
  for (const py of [3, 9]) {
    for (const px of [3, 9]) {
      c.rect(px, py, 4, 4, [0, 0, 0], 0)
      c.hline(px, py - 1, 4, PAL.oak[0], 255)
      c.vline(px - 1, py, 4, PAL.oak[0], 255)
      c.hline(px, py + 4, 4, PAL.oak[3], 255)
    }
  }
  c.rect(0, 4, 2, 3, PAL.material.iron[1], 255)
  c.set(0, 4, PAL.material.iron[3], 255)
}

function paintDoorLower(c: Canvas16): void {
  const dark = shiftRgb(PAL.oak[0], -22)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const grain = tileNoise(x, y, 8, 2, 1277) > 0.55 ? PAL.oak[2] : PAL.oak[1]
      c.set(x, y, grain)
    }
  }
  c.bevel(0, 0, SIZE, SIZE, 14, -18)
  // Two crisp recessed oak panels side-by-side
  for (const px of [2, 9]) {
    c.rect(px, 2, 5, 11, dark)
    c.rect(px + 1, 3, 3, 9, PAL.oak[2])
    c.bevel(px + 1, 3, 3, 9, 14, -16)
  }
  // Iron strap hinges on left + neat iron ring handle on right
  c.rect(0, 3, 3, 2, PAL.material.iron[1])
  c.set(0, 3, PAL.material.iron[3])
  c.rect(0, 11, 3, 2, PAL.material.iron[1])
  c.set(0, 11, PAL.material.iron[3])
  c.rect(12, 1, 2, 2, PAL.material.iron[0])
  c.set(12, 1, PAL.material.iron[4])
  c.set(13, 2, PAL.material.iron[2])
}

function paintTallGrass(c: Canvas16): void {
  c.clear()
  const g = PAL.greyTint
  c.blit([
    '................',
    '................',
    '..L........L....',
    '..M...L....M....',
    '.LM...M...LM..L.',
    '.MD..LM...MD..M.',
    '.MD..MD..LM..LM.',
    '..D..MD..MD..MD.',
    '..M..LM..MD..MD.',
    '..MD.MD..LM.LMD.',
    '..DD.MD..MD.MDD.',
    '...M.DM..MD.DM..',
    '...D.DD..DM.DD..',
    '..DD.MD..DD.DD..',
    '..DD.DD..DD.DD..',
    '..DD.DD..DD.DD..',
  ], { L: g[3], M: g[2], D: g[0] })
  c.toGreyscale()
}

function paintFern(c: Canvas16): void {
  c.clear()
  const g = PAL.greyTint
  c.blit([
    '.......LL.......',
    '......LMM.......',
    '....LL.MM.LL....',
    '....MMMDDMMM....',
    '...LL.MMDD.LL...',
    '...MMMDDDDMMM...',
    '..LL.MMDDMM.LL..',
    '..MMMMDDDDMMMM..',
    '.LL.MMDDMMDD.LL.',
    '.MMMMDDDDDDMMMM.',
    '..LL.MMDDMM.LL..',
    '..MMMMDDDDMMMM..',
    '...MM.DDDD.MM...',
    '......DDDD......',
    '......DDDD......',
    '......DDDD......',
  ], { L: g[3], M: g[2], D: g[0] })
  c.toGreyscale()
}

function paintFlower(c: Canvas16, kind: 'dandelion' | 'poppy' | 'cornflower'): void {
  c.clear()
  const stem: RGB = [62, 128, 44]
  const leaf: RGB = [88, 162, 58]
  const palette: Record<string, RGB | undefined> = {
    s: stem,
    l: leaf,
  }
  if (kind === 'dandelion') {
    palette.P = [248, 224, 72]
    palette.B = [255, 244, 134]
    palette.C = [214, 154, 34]
    c.blit([
      '................',
      '................',
      '................',
      '......BBBB......',
      '.....BPPPPB.....',
      '....BPPCCPPB....',
      '....BPPCCPPB....',
      '.....PPPPPP.....',
      '......CCCC......',
      '.......ss.......',
      '......lss.......',
      '.....llssll.....',
      '.......ss.......',
      '.......ss.......',
      '......lss.......',
      '.......ss.......',
    ], palette)
  } else if (kind === 'poppy') {
    palette.P = [208, 44, 38]
    palette.B = [238, 76, 62]
    palette.C = [42, 24, 24]
    c.blit([
      '................',
      '................',
      '.....BB..BB.....',
      '....BPPBBPPB....',
      '....PPPCCPPP....',
      '....PPPCCPPP....',
      '.....PPPPPP.....',
      '......PPPP......',
      '.......ss.......',
      '.......ss.......',
      '......lss.......',
      '......lss.l.....',
      '.......ssll.....',
      '.......ss.......',
      '.......ss.......',
      '.......ss.......',
    ], palette)
  } else {
    palette.P = [62, 108, 214]
    palette.B = [114, 158, 246]
    palette.C = [42, 62, 138]
    c.blit([
      '................',
      '................',
      '....BB....BB....',
      '...BPPB..BPPB...',
      '....PPPCCPPP....',
      '...BPPCCCCPPB...',
      '....PPPCCPPP....',
      '...BPPB..BPPB...',
      '.......ss.......',
      '......lss.......',
      '.......ssl......',
      '.......ss.......',
      '......lss.......',
      '.......ss.......',
      '.......ss.......',
      '.......ss.......',
    ], palette)
  }
}

function paintMushroom(c: Canvas16, red: boolean): void {
  c.clear()
  const legend: Record<string, RGB> = red
    ? {
        S: [224, 214, 194],
        s: [186, 174, 152],
        R: [204, 46, 42],
        L: [232, 76, 68],
        D: [152, 32, 30],
        W: [246, 242, 232],
      }
    : {
        S: [212, 196, 168],
        s: [174, 156, 128],
        R: [154, 106, 68],
        L: [182, 132, 88],
        D: [112, 74, 46],
        W: [182, 132, 88],
      }
  c.blit(
    red
      ? [
          '................',
          '................',
          '................',
          '......LLLL......',
          '....LLWWLLLL....',
          '...LLWRRRRWWL...',
          '...RRRRRRRRRD...',
          '..RRRWWWRRRRWD..',
          '..RRRRRRRRRDDD..',
          '...DDDDDDDDDD...',
          '......SSSS......',
          '......SSSs......',
          '......SSSs......',
          '......SSSs......',
          '......SSSs......',
          '.....SSSSss.....',
        ]
      : [
          '................',
          '................',
          '................',
          '................',
          '................',
          '.....LLLLLL.....',
          '....LLRRRRRL....',
          '...LRRRRRRRRD...',
          '...RRRRRRRRDD...',
          '....DDDDDDDD....',
          '......SSSS......',
          '.......SSs......',
          '.......SSs......',
          '.......SSs......',
          '.......SSs......',
          '......SSSs......',
        ],
    legend,
  )
}

function paintSugarCane(c: Canvas16): void {
  c.clear()
  const cane: readonly RGB[] = [[64, 124, 46], [96, 168, 62], [134, 198, 86], [166, 220, 114]]
  for (const sx of [3, 7, 11]) {
    for (let y = 1; y < SIZE; y++) {
      const node = y % 4 === 0
      c.set(sx, y, node ? cane[0] : cane[2], 255)
      c.set(sx + 1, y, node ? cane[0] : cane[1], 255)
      if (!node && y % 4 === 1) c.set(sx, y, cane[3], 255)
    }
  }
  c.set(2, 5, cane[2], 255)
  c.set(5, 9, cane[2], 255)
  c.set(10, 4, cane[2], 255)
  c.set(13, 11, cane[1], 255)
}

function paintSapling(c: Canvas16, wood: 'oak' | 'birch' | 'spruce'): void {
  c.clear()
  if (wood === 'oak') {
    c.blit([
      '................',
      '.....LLL........',
      '...LLMMML.LL....',
      '..LMMMMMMLMML...',
      '..LMMMDMMMMMD...',
      '...MMDDDMMMDD...',
      '..LMMDTDDDMDD...',
      '...MDDTTDDDD....',
      '.....DTTTD......',
      '.......TT.......',
      '......lTT.......',
      '.......TT.......',
      '.......Tt.......',
      '.......TT.......',
      '......TTtT......',
      '.....Tt..tt.....',
    ], {
      L: PAL.grass[3],
      M: PAL.grass[2],
      D: PAL.grass[0],
      l: PAL.grass[1],
      T: PAL.oakBark[2],
      t: PAL.oakBark[0],
    })
  } else if (wood === 'birch') {
    c.blit([
      '................',
      '......LLL.......',
      '....LLMMML......',
      '...LMMMMMML.L...',
      '..LMMMDMMMMMM...',
      '...MMDDWMMMMD...',
      '....DDWWDDDD....',
      '......TWDD......',
      '.......WB.......',
      '......lWT.......',
      '.......BW.......',
      '.......WT.......',
      '.......WB.......',
      '.......TW.......',
      '......WBT.......',
      '.....WT..BW.....',
    ], {
      L: [164, 214, 98],
      M: [118, 180, 72],
      D: [74, 134, 48],
      l: [132, 192, 82],
      W: PAL.birchBark[2],
      T: PAL.birchBark[0],
      B: PAL.birchBark[3],
    })
  } else {
    c.blit([
      '.......L........',
      '......LMD.......',
      '.....LM.MD......',
      '....LMMMMDD.....',
      '.....MMDD.......',
      '...LLMMMMDD.....',
      '..LMMMMMDDDD....',
      '....MMDDDD......',
      '..LLMMMMMDDD....',
      '.LMMMMMMDDDDD...',
      '...MMMDDDDD.....',
      '..LMMMMDDDDDD...',
      '......TTTT......',
      '.......Tt.......',
      '.......Tt.......',
      '......TTtT......',
    ], {
      L: [84, 152, 72],
      M: [54, 114, 52],
      D: [34, 78, 38],
      T: PAL.spruceBark[2],
      t: PAL.spruceBark[0],
    })
  }
}

function paintWheat(c: Canvas16, stage: number): void {
  c.clear()
  const green: readonly RGB[] = [[68, 128, 44], [104, 168, 62], [146, 202, 84]]
  const gold: readonly RGB[] = [[156, 118, 34], [204, 166, 54], [242, 214, 96]]
  const heights = [3, 5, 7, 9, 11, 13, 14, 15]
  const h = heights[stage]
  const cols = [2, 5, 8, 11, 13]
  for (let i = 0; i < cols.length; i++) {
    const x = cols[i]
    const stemH = Math.max(2, h - (i & 1))
    const topY = SIZE - stemH
    const bend = stage >= 6 ? (i % 2 === 0 ? 1 : -1) : 0
    for (let y = topY; y < SIZE; y++) {
      const dy = y - topY
      const ratio = dy / stemH
      const ripe = stage >= 5 || (stage === 4 && ratio < 0.4)
      const ramp = ripe ? gold : green
      const isHead = stage >= 5 && dy <= 5
      const sx = isHead && dy <= 1 ? Math.max(0, Math.min(15, x + bend)) : x
      const col = isHead ? (dy % 2 === 0 ? ramp[2] : ramp[1]) : dy < 2 ? ramp[1] : ramp[0]
      c.set(sx, y, col, 255)
      if (isHead && dy >= 1 && dy <= 4) {
        const side = (dy & 1) === 0 ? 1 : -1
        const kx = sx + side
        if (kx >= 0 && kx < SIZE) {
          c.set(kx, y, dy <= 2 ? ramp[2] : ramp[1], 255)
        }
      }
    }
  }
}

// Roots and vines of the field: stage 0-3 of fronds on 1px stalks, the root showing at the soil line from stage 2.
interface Look { x: number[]; w: number; leaf: RGB[]; root: RGB[]; rows: number[][]; stalk?: RGB }
const LOOK: Record<string, Look> = {
  carrots: { x: [3, 8, 12], w: 1, leaf: [[52, 122, 48], [84, 166, 62], [132, 206, 92]], root: [[196, 84, 18], [244, 140, 42]], rows: [[0, 0, 1], [0, 2, 3]] },
  potatoes: { x: [4, 9, 13], w: 2, leaf: [[38, 94, 52], [60, 126, 62], [98, 164, 80]], root: [[132, 98, 54], [196, 160, 98]], rows: [[0, 0, 2], [0, 3, 4]] },
  beetroots: { x: [4, 11], w: 2, leaf: [[56, 96, 50], [86, 138, 62], [128, 176, 84]], root: [[104, 20, 58], [170, 42, 98]], rows: [[0, 2, 3], [3, 5, 5]], stalk: [168, 44, 78] },
}
function paintCrop(c: Canvas16, kind: string, stage: number): void {
  const L = LOOK[kind], h = [3, 6, 9, 12][stage]
  c.clear()
  L.x.forEach((x, i) => {
    const top = SIZE - h + (i & 1) * 2
    for (let y = top; y < SIZE; y++) {
      const dy = y - top
      c.set(x, y, L.stalk && dy > 1 ? L.stalk : L.leaf[dy < 2 ? 2 : dy < 5 ? 1 : 0])
      if (stage && dy % 2 === 1 && y < 14) {
        const side = (dy >> 1 & 1) ? 1 : -1
        for (let k = 1; k <= L.w; k++) c.set(x + side * k, y - (k > 1 ? 1 : 0), L.leaf[k > 1 ? 0 : 1])
      }
    }
    if (stage > 1) L.rows[stage - 2].forEach((w, r) => {
      for (let k = 0; k < w; k++) c.set(x - (w >> 1) + k, 13 + r, L.root[k === 0 || r === 0 ? 1 : 0])
    })
  })
}
// Pumpkin and melon vine: one climbing stalk with a leaf pair every fourth row; ripe ones are woody with a bloom.
function paintVine(c: Canvas16, stage: number, bloom?: RGB): void {
  c.clear()
  const green: RGB[] = [[52, 112, 44], [86, 156, 58], [130, 198, 84]], wood: RGB = [146, 106, 52], h = bloom ? 13 : [3, 7, 11, 14][stage]
  for (let dy = 0; dy < h; dy++) {
    const y = SIZE - 1 - dy, x = 8 + ((dy >> 2) & 1)
    c.set(x, y, bloom && dy > 2 ? wood : green[dy > h - 3 ? 2 : 1])
    if ((stage || bloom) && dy % 4 === 3 && dy < h - 1) {
      const side = (dy >> 2 & 1) ? 1 : -1
      c.rect(x + side * 2 - (side < 0 ? 1 : 0), y - 1, 2, 2, green[1])
      c.set(x + side, y, green[0])
      c.set(x + side * 3 - (side < 0 ? 1 : 0), y - 1, green[2])
    }
  }
  if (bloom) c.rect(7, 1, 3, 3, bloom).set(8, 2, [255, 236, 150])
}

function paintHay(c: Canvas16, top: boolean): void {
  const straw: RGB[] = [[170, 128, 36], [204, 164, 58], [232, 198, 88], [248, 224, 126]]
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const n = hash2(top ? x >> 1 : x, top ? y : y >> 2, 91 + +top)
    c.set(x, y, straw[Math.min(3, Math.floor(n * 4))])
  }
  if (top) for (const [x, y] of [[4, 4], [11, 9], [7, 12]]) c.rect(x, y, 2, 2, straw[0])
  else for (const y of [4, 11]) c.hline(0, y, 16, [112, 72, 30]).hline(0, y + 1, 16, [146, 100, 42])
}

// The cake: sponge, jam and cream. Only the lower half of the side shows (the cake is 8/16 high).
function paintCake(c: Canvas16, part: 'side' | 'top' | 'bottom' | 'inner'): void {
  const cream: RGB = [250, 244, 232], sponge: RGB = [218, 166, 92], crumb: RGB = part === 'inner' ? [248, 222, 150] : sponge
  const jam: RGB = [184, 34, 52]
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const n = hash2(x, y, 37) * 14 - 7
    let col: RGB = part === 'bottom' ? sponge : crumb
    if (part === 'top') {
      const edge = Math.min(x, y, 15 - x, 15 - y)
      col = edge < 1 ? [236, 206, 214] : cream
    } else if (part !== 'bottom') {
      if (y === 8 || y === 9 || y < 8) col = cream
      if (y === 9 && x % 3) col = [226, 214, 198]
      if (y === 11 || y === 12) col = jam
      if (y === 15) col = shiftRgb(col, -26)
    }
    c.set(x, y, shiftRgb(col, n))
  }
  if (part === 'top') for (const [x, y] of [[4, 4], [11, 5], [7, 11], [12, 12]]) c.rect(x, y, 2, 2, jam).set(x, y, [236, 96, 104])
}

function paintPumpkinSide(c: Canvas16, face: boolean, lit: boolean): void {
  const ramp: readonly RGB[] = [[154, 68, 16], [194, 94, 24], [222, 120, 38], [240, 150, 62]]
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const rib = (x & 3) === 0
      const highlight = (x & 3) === 1
      const crown = y <= 1 || y >= 14
      let col = rib ? ramp[0] : highlight ? ramp[2] : ramp[1]
      if (highlight && !crown && y < 7) col = ramp[3]
      if (crown) col = shiftRgb(col, -12)
      c.set(x, y, col)
    }
  }
  if (!face) return
  const carve = lit ? ([255, 240, 138] as RGB) : ([40, 18, 8] as RGB)
  const glow = lit ? ([252, 166, 36] as RGB) : ([74, 34, 14] as RGB)
  const rim = lit ? ([246, 136, 34] as RGB) : ([128, 56, 14] as RGB)
  c.blit([
    '................',
    '................',
    '................',
    '...rr......rr...',
    '..rCg......gCr..',
    '..rCCg....gCCr..',
    '...CCC....CCC...',
    '.......gg.......',
    '.......CC.......',
    '..rr..r..r..rr..',
    '..gCggCggCggCg..',
    '..CCCCCCCCCCCC..',
    '...rCCCCCCCCr...',
    '................',
    '................',
    '................',
  ], { C: carve, g: glow, r: rim })
}

function paintPumpkinTop(c: Canvas16): void {
  const ramp: readonly RGB[] = [[154, 68, 16], [194, 94, 24], [222, 120, 38], [240, 150, 62]]
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const dx = x - 7.5
      const dy = y - 7.5
      const ang = Math.atan2(dy, dx)
      const groove = Math.abs(Math.sin(ang * 4))
      const col = groove < 0.22 ? ramp[0] : groove > 0.78 && dx + dy < 2 ? ramp[3] : groove > 0.65 ? ramp[2] : ramp[1]
      c.set(x, y, col)
    }
  }
  c.rect(6, 6, 4, 4, [96, 112, 42])
  c.set(7, 7, [132, 152, 58])
  c.set(6, 6, [132, 152, 58])
  c.set(9, 9, [62, 74, 28])
}

function paintMelonSide(c: Canvas16): void {
  const dark: RGB = [44, 108, 36]
  const mid: RGB = [76, 152, 52]
  const light: RGB = [134, 194, 72]
  const bright: RGB = [166, 214, 94]
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const stripe = (x + (tileNoise(x, y, 4, 8, 1301) > 0.6 ? 1 : 0)) & 3
      const col = stripe === 0 ? dark : stripe === 1 ? mid : stripe === 2 ? light : bright
      c.set(x, y, col)
    }
  }
}

function paintMelonTop(c: Canvas16): void {
  const dark: RGB = [42, 102, 34]
  const mid: RGB = [78, 150, 52]
  const light: RGB = [126, 188, 70]
  const hi: RGB = [158, 208, 92]
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const dx = x - 7.5
      const dy = y - 7.5
      const r = Math.hypot(dx, dy)
      const ang = Math.atan2(dy, dx)
      const rib = Math.sin(ang * 8 + tileNoise(x, y, 4, 4, 1321) * 0.6)
      let col = rib < -0.55 ? dark : rib > 0.45 ? hi : rib > -0.05 ? light : mid
      if (r > 6.8 && (x === 0 || x === 15 || y === 0 || y === 15)) col = mid
      c.set(x, y, col)
    }
  }
  // Cute curled melon stem spot
  c.rect(6, 6, 4, 4, [118, 92, 48])
  c.rect(7, 7, 2, 2, [164, 134, 72])
  c.set(9, 6, [84, 64, 34])
}

function paintCactusSide(c: Canvas16): void {
  const ramp: readonly RGB[] = [[42, 94, 42], [62, 128, 56], [84, 156, 68], [112, 182, 86]]
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const rib = (x & 3) === 0
      const hi = (x & 3) === 1
      c.set(x, y, rib ? ramp[0] : hi ? ramp[3] : (x & 3) === 2 ? ramp[2] : ramp[1])
      if (!rib && ((x * 5 + y * 3) % 11 === 0)) {
        c.set(x, y, y % 2 === 0 ? [228, 224, 196] : [32, 58, 28])
      }
    }
  }
}

function paintCactusTop(c: Canvas16): void {
  const ramp: readonly RGB[] = [[38, 86, 38], [58, 122, 52], [86, 156, 68], [122, 188, 92]]
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const dx = x - 7.5
      const dy = y - 7.5
      const r = Math.hypot(dx, dy)
      const ang = Math.atan2(dy, dx)
      const flute = Math.cos(ang * 8)
      const rim = x === 0 || x === 15 || y === 0 || y === 15
      let col = rim ? ramp[0] : flute > 0.3 ? ramp[3] : flute > -0.3 ? ramp[2] : ramp[1]
      if (r < 2.4) col = [174, 196, 118]
      else if (r < 3.4) col = ramp[0]
      c.set(x, y, col)
    }
  }
  for (const [sx, sy] of [[2, 0], [7, 0], [13, 0], [0, 5], [15, 5], [0, 11], [15, 11], [3, 15], [12, 15]]) {
    c.set(sx, sy, [224, 218, 186])
  }
  c.rect(7, 7, 2, 2, [122, 138, 72])
}

function paintFarmland(c: Canvas16, wet: boolean): void {
  const ramp: readonly RGB[] = wet
    ? [[44, 28, 18], [62, 42, 28], [82, 56, 38], [104, 72, 48]]
    : [[88, 60, 40], [112, 78, 52], [134, 96, 64], [154, 112, 76]]
  for (let y = 0; y < SIZE; y++) {
    const furrow = y & 3
    for (let x = 0; x < SIZE; x++) {
      const n = (hash2(x, y, wet ? 1401 : 1409) - 0.5) * 10
      const base = furrow === 0 ? ramp[3] : furrow === 1 ? ramp[2] : furrow === 2 ? ramp[1] : ramp[0]
      c.set(x, y, quantizeRgb(shiftRgb(base, n), ramp))
    }
  }
}

function paintSnow(c: Canvas16): void {
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const n = tileFbm(x, y, 1501, 4, 8)
      const sparkle = hash2(x, y, 1511) > 0.94
      const col = sparkle ? PAL.snow[3] : n > 0.25 ? PAL.snow[2] : n > -0.2 ? PAL.snow[1] : PAL.snow[0]
      c.set(x, y, col)
    }
  }
}

function paintIce(c: Canvas16): void {
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const n = tileFbm(x, y, 1601, 4, 8)
      const crack = ((x - y + 16) & 15) === 3 || ((x - y + 16) & 15) === 11
      const glint = crack && ((x + y) % 3 !== 0)
      const col = glint ? PAL.ice[3] : n > 0.2 ? PAL.ice[2] : n > -0.25 ? PAL.ice[1] : PAL.ice[0]
      c.set(x, y, col, 200)
    }
  }
}

function paintTntSide(c: Canvas16): void {
  const red: readonly RGB[] = [[142, 34, 28], [184, 46, 38], [214, 64, 52]]
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const seam = (x & 3) === 0
      const hi = (x & 3) === 1
      let col = seam ? red[0] : hi ? red[2] : red[1]
      if (y === 0 || y === 15) col = shiftRgb(col, -16)
      c.set(x, y, col)
    }
  }
  c.rect(0, 4, SIZE, 8, [238, 234, 224])
  c.hline(0, 4, SIZE, [212, 206, 194])
  c.hline(0, 11, SIZE, [196, 190, 178])
  c.blit([
    '................',
    '................',
    '................',
    '................',
    '................',
    '..TTT.N..N.TTT..',
    '...T..NN.N..T...',
    '...T..N.NN..T...',
    '...T..N..N..T...',
    '...T..N..N..T...',
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
  ], { T: [26, 24, 24], N: [26, 24, 24] })
}

function paintTntTop(c: Canvas16, withFuse: boolean): void {
  const red: readonly RGB[] = [[132, 32, 26], [176, 44, 36], [208, 60, 48]]
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const grid = (x & 3) === 0 || (y & 3) === 0
      const hi = (x & 3) === 1 && (y & 3) === 1
      c.set(x, y, grid ? red[0] : hi ? red[2] : red[1])
    }
  }
  if (withFuse) {
    c.rect(5, 5, 6, 6, [186, 178, 162])
    c.bevel(5, 5, 6, 6, 14, -18)
    c.rect(6, 6, 4, 4, [52, 48, 44])
    c.set(7, 7, [236, 186, 86])
    c.set(8, 8, [198, 92, 32])
  }
}

function paintLamp(c: Canvas16): void {
  const frame: RGB = [62, 42, 26]
  const bronze: RGB = [118, 84, 44]
  const rivet: RGB = [42, 28, 18]
  const glow: readonly RGB[] = [[206, 146, 52], [238, 188, 78], [252, 226, 132], [255, 250, 212]]
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const border = x === 0 || x === 15 || y === 0 || y === 15
      const innerRim = (x === 1 || x === 14 || y === 1 || y === 14) && ((x + y) & 1) === 0
      const cross = (x === y || x + y === 15) && (x <= 3 || x >= 12)
      if (border) {
        c.set(x, y, x === 0 || y === 0 ? bronze : frame)
        continue
      }
      if (cross) {
        c.set(x, y, x <= 3 && y <= 3 ? shiftRgb(bronze, 20) : frame)
        continue
      }
      const dist = Math.hypot(x - 7.5, y - 7.5)
      let col = dist < 2.8 ? glow[3] : dist < 5.0 ? glow[2] : dist < 7.0 ? glow[1] : glow[0]
      if (innerRim && dist > 6.0) col = bronze
      c.set(x, y, col)
    }
  }
  for (const [rx, ry] of [[1, 1], [14, 1], [1, 14], [14, 14]]) {
    c.set(rx, ry, rivet)
  }
}

function paintBedHeadTop(c: Canvas16): void {
  const wool = PAL.wool.red
  const sheet = PAL.wool.white
  c.fill(wool[1])
  c.rect(0, 0, SIZE, 2, PAL.oak[1])
  c.hline(0, 0, SIZE, PAL.oak[2])
  c.rect(0, 2, 1, 14, PAL.oak[1])
  c.rect(15, 2, 1, 14, PAL.oak[0])
  c.rect(1, 2, 14, 8, sheet[1])
  c.rect(2, 3, 12, 6, sheet[2])
  c.bevel(2, 3, 12, 6, 12, -20)
  c.rect(1, 10, 14, 3, sheet[1])
  c.hline(1, 10, 14, sheet[2])
  c.hline(1, 12, 14, sheet[0])
  for (let y = 13; y < SIZE; y++) {
    for (let x = 1; x < 15; x++) {
      c.set(x, y, ((x + y) & 1) === 0 ? wool[2] : wool[1])
    }
  }
}

function paintBedFootTop(c: Canvas16): void {
  const wool = PAL.wool.red
  for (let y = 0; y < 14; y++) {
    for (let x = 1; x < 15; x++) {
      const weave = ((x + y) & 1) === 0
      const shade = y === 0 ? wool[2] : y > 11 ? wool[0] : weave ? wool[2] : wool[1]
      c.set(x, y, shade)
    }
  }
  c.vline(0, 0, 14, PAL.oak[1])
  c.vline(15, 0, 14, PAL.oak[0])
  c.rect(0, 14, SIZE, 2, PAL.oak[0])
  c.hline(0, 14, SIZE, PAL.oak[2])
}

function paintBedSide(c: Canvas16, head: boolean): void {
  const wool = PAL.wool.red
  const sheet = PAL.wool.white
  c.fill([34, 26, 20])
  // Subtle recessed underside plank shadow lines
  for (let y = 10; y < SIZE; y += 2) c.hline(0, y, SIZE, [44, 34, 26])
  if (head) {
    c.rect(0, 0, 5, 6, sheet[2])
    c.rect(5, 0, 3, 6, sheet[1])
    c.rect(8, 0, 8, 7, wool[1])
    c.hline(8, 0, 8, wool[2])
    c.hline(0, 6, 8, sheet[0])
    c.hline(8, 7, 8, wool[0])
    c.rect(0, 7, SIZE, 3, PAL.oak[1])
    c.hline(2, 7, SIZE - 2, PAL.oak[2])
    c.rect(0, 0, 3, SIZE, PAL.oak[1])
    c.vline(0, 0, SIZE, PAL.oak[3])
    c.vline(2, 0, SIZE, PAL.oak[0])
  } else {
    c.rect(0, 0, 13, 7, wool[1])
    c.hline(0, 0, 13, wool[2])
    c.hline(0, 7, 13, wool[0])
    c.rect(0, 7, 13, 3, PAL.oak[1])
    c.hline(0, 7, 13, PAL.oak[2])
    c.rect(13, 0, 3, SIZE, PAL.oak[1])
    c.vline(13, 0, SIZE, PAL.oak[3])
    c.vline(15, 0, SIZE, PAL.oak[0])
  }
  c.hline(0, 9, SIZE, shiftRgb(PAL.oak[0], -22))
}

function paintWaterStill(c: Canvas16, frame: number): void {
  const phase = (frame / 4) * Math.PI * 2
  const ramp: readonly RGB[] = [
    [176, 206, 232],
    [196, 222, 244],
    [216, 236, 250],
    [240, 250, 255],
  ]
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const sx = (x + frame * 2) & 15
      const sy = (y + frame) & 15
      const a = (x / SIZE) * Math.PI * 2
      const b = (y / SIZE) * Math.PI * 2
      const w = Math.sin(a * 2 + phase) * 0.4 + Math.cos(b * 2 - a + phase) * 0.35
      const caustic = torusVoronoi(sx, sy, 3, 1709, 0.75)
      const glint = caustic.d2 - caustic.d1 < 0.7 && w > -0.05
      const v = w + tileFbm(sx, sy, 1701, 4, 8) * 0.32
      const col = glint ? ramp[3] : v > 0.25 ? ramp[2] : v > -0.18 ? ramp[1] : ramp[0]
      c.set(x, y, col, 170)
    }
  }
}

function paintWaterFlow(c: Canvas16, frame: number): void {
  // Unmistakable downward-streaming current ribbons & frothy glints wrapping cleanly over 4 frames.
  const shift = frame * 4
  const ramp: readonly RGB[] = [
    [164, 196, 226],
    [188, 216, 240],
    [216, 236, 250],
    [246, 252, 255],
  ]
  const lanes = [1, 5, 9, 13]
  for (let y = 0; y < SIZE; y++) {
    const fy = (y - shift + SIZE * 2) & 15
    for (let x = 0; x < SIZE; x++) {
      const n = tileNoise(x, fy, 4, 4, 1753) * 0.4
      c.set(x, y, n > 0.22 ? ramp[1] : ramp[0], 170)
    }
  }
  for (let li = 0; li < lanes.length; li++) {
    const lx = lanes[li]
    const yStart = (li * 5 + shift) & 15
    for (let k = 0; k < 7; k++) {
      const py = (yStart + k) & 15
      c.set(lx, py, k < 2 ? ramp[3] : ramp[2], 170)
      if (k >= 1 && k <= 4) c.set((lx + 1) & 15, py, ramp[1], 170)
    }
    const yStart2 = (yStart + 9) & 15
    for (let k = 0; k < 5; k++) {
      const py = (yStart2 + k) & 15
      c.set((lx + 2) & 15, py, k === 0 ? ramp[3] : ramp[2], 170)
    }
  }
}

function paintLavaStill(c: Canvas16, frame: number): void {
  const crust: RGB = [62, 18, 12]
  const dark: RGB = [128, 34, 14]
  const orange: RGB = [228, 92, 20]
  const bright: RGB = [250, 176, 44]
  const hot: RGB = [255, 238, 124]
  const dxShift = frame * 2
  const dyShift = frame
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const sx = (x + dxShift) & 15
      const sy = (y + dyShift) & 15
      const v = torusVoronoi(sx, sy, 3, 1811, 0.85)
      const vein = v.d2 - v.d1
      const swirl = tileFbm(sx, sy, 1823, 4, 8) * 0.45
      const heat = (1.6 - Math.min(2.2, vein)) * 0.55 + swirl
      const col = heat > 0.72 ? hot : heat > 0.45 ? bright : heat > 0.12 ? orange : heat > -0.22 ? dark : crust
      c.set(x, y, col)
    }
  }
}

const CRACK_BRANCHES: readonly (readonly [number, number])[][] = [
  [[7, 7], [8, 7], [8, 8]],
  [[7, 6], [6, 5], [5, 4], [4, 3], [3, 2], [2, 1], [1, 0]],
  [[9, 8], [10, 8], [11, 9], [12, 9], [13, 10], [14, 11], [15, 12]],
  [[6, 8], [5, 9], [4, 10], [3, 11], [2, 12], [1, 13], [0, 14]],
  [[9, 6], [10, 5], [11, 4], [12, 3], [13, 2], [14, 1], [15, 0]],
  [[7, 9], [7, 10], [8, 11], [8, 12], [7, 13], [7, 14], [6, 15]],
  [[8, 6], [8, 5], [7, 4], [7, 3], [8, 2], [8, 1], [9, 0]],
  [[6, 7], [5, 7], [4, 6], [3, 6], [2, 7], [1, 7], [0, 8]],
  [[5, 5], [5, 3], [4, 2], [10, 10], [12, 11], [13, 13], [14, 14]],
  [[4, 9], [2, 10], [1, 11], [11, 5], [13, 5], [14, 6], [10, 13], [11, 15]],
]

function paintBreak(c: Canvas16, stage: number): void {
  c.clear()
  const dark: RGB = [14, 14, 18]
  const edge: RGB = [128, 130, 138]
  const activeBranches = Math.min(CRACK_BRANCHES.length, stage + 2)
  for (let b = 0; b < activeBranches; b++) {
    const pts = CRACK_BRANCHES[b]
    const reach = b === 0 ? pts.length : Math.min(pts.length, Math.max(2, stage - b + 3))
    for (let i = 0; i < reach; i++) {
      const [x, y] = pts[i]
      c.set(x, y, dark, 255)
      if (stage >= 3 && (i & 1) === 1 && x + 1 < SIZE && c.get(x + 1, y)[3] === 0) {
        c.set(x + 1, y, edge, 255)
      }
    }
  }
}

const IRON = PAL.material.iron

function paintBirchDoorLower(c: Canvas16): void {
  const r = PAL.birch
  const knot = PAL.birchBark[3]
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const g = tileNoise(x, y, 2, 8, 3301)
      c.set(x, y, g > 0.6 ? r[3] : g > 0.3 ? r[2] : r[1])
    }
  }
  c.bevel(0, 0, SIZE, SIZE, 12, -20)
  // Stacked panels split by a mid rail
  for (const [py, ph] of [[2, 5], [9, 5]] as const) {
    c.rect(3, py, 9, ph, shiftRgb(r[0], -16))
    c.rect(4, py + 1, 7, ph - 2, r[2])
    c.bevel(4, py + 1, 7, ph - 2, 10, -14)
  }
  for (const [kx, ky] of [[6, 4], [9, 11], [2, 7], [13, 13]] as const) {
    c.set(kx, ky, knot)
    c.set(kx + 1, ky, shiftRgb(knot, 22))
  }
  c.rect(0, 3, 3, 2, IRON[1])
  c.rect(0, 11, 3, 2, IRON[1])
  c.set(0, 3, IRON[3])
  c.set(0, 11, IRON[3])
  c.rect(12, 7, 2, 2, IRON[0])
  c.set(12, 7, IRON[4])
}

function paintBirchDoorUpper(c: Canvas16): void {
  const r = PAL.birch
  c.clear()
  c.rect(0, 0, SIZE, SIZE, r[2], 255)
  c.bevel(0, 0, SIZE, SIZE, 12, -20)
  // Three slim window slits split by a cross rail
  for (const px of [3, 7, 11]) {
    c.rect(px, 2, 2, 10, [0, 0, 0], 0)
    c.vline(px - 1, 2, 10, r[3], 255)
    c.vline(px + 2, 2, 10, r[0], 255)
  }
  c.hline(2, 6, 12, r[1], 255)
  c.hline(2, 7, 12, r[3], 255)
  c.set(2, 13, PAL.birchBark[3], 255)
  c.set(9, 14, PAL.birchBark[3], 255)
  c.rect(0, 4, 2, 3, IRON[1], 255)
  c.set(0, 4, IRON[3], 255)
}

function paintSpruceDoorLower(c: Canvas16): void {
  const r = PAL.spruce
  const seam = shiftRgb(r[0], -24)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const board = x >> 2
      const g = tileNoise(x, y, 16, 3, 4410 + board * 7)
      let col = g > 0.58 ? r[2] : g > 0.3 ? r[1] : r[0]
      if (x % 4 === 0) col = seam
      else if (x % 4 === 1) col = shiftRgb(col, 10)
      c.set(x, y, col)
    }
  }
  c.bevel(0, 0, SIZE, SIZE, 10, -18)
  // Two iron straps crossing the boards
  for (const sy of [3, 11]) {
    c.rect(0, sy, SIZE, 2, IRON[0])
    c.hline(0, sy, SIZE, IRON[1])
    for (const nx of [2, 7, 13]) c.set(nx, sy, IRON[4])
  }
  c.rect(12, 7, 2, 2, IRON[2])
  c.set(12, 7, IRON[4])
  c.set(13, 8, IRON[0])
}

function paintSpruceDoorUpper(c: Canvas16): void {
  const r = PAL.spruce
  c.clear()
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const g = tileNoise(x, y, 16, 3, 4455 + (x >> 2) * 5)
      let col = g > 0.55 ? r[2] : g > 0.3 ? r[1] : r[0]
      if (x % 4 === 0) col = shiftRgb(r[0], -24)
      c.set(x, y, col, 255)
    }
  }
  c.bevel(0, 0, SIZE, SIZE, 10, -18)
  // Round porthole with an iron rim
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const d = Math.hypot(x - 7.5, y - 7.5)
      if (d <= 3.3) c.set(x, y, [0, 0, 0], 0)
      else if (d <= 4.4) c.set(x, y, y + x < 15 ? IRON[2] : IRON[0], 255)
    }
  }
  c.rect(0, 11, 2, 3, IRON[1], 255)
  c.set(0, 11, IRON[3], 255)
}

type Hole = readonly [number, number, number, number]

function paintTrapdoor(c: Canvas16, r: readonly RGB[], seed: number, vertical: boolean, holes: readonly Hole[], brace: boolean): void {
  c.clear()
  const seam = shiftRgb(r[0], -26)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const k = vertical ? x : y
      const g = tileNoise(x, y, vertical ? 16 : 2, vertical ? 2 : 16, seed)
      let col = g > 0.6 ? r[3] : g > 0.3 ? r[2] : r[1]
      if (k % 5 === 4) col = seam
      c.set(x, y, col, 255)
    }
  }
  if (brace) {
    for (let i = 2; i < 14; i++) {
      c.set(i, i, r[0], 255)
      c.set(i + 1, i, shiftRgb(r[3], 8), 255)
    }
  }
  for (const [hx, hy, hw, hh] of holes) {
    c.rect(hx, hy, hw, hh, [0, 0, 0], 0)
    c.hline(hx, hy - 1, hw, seam, 255)
    c.vline(hx - 1, hy, hh, seam, 255)
    c.hline(hx, hy + hh, hw, r[3], 255)
  }
  // Frame and corner studs
  c.rect(0, 0, SIZE, 2, r[0], 255)
  c.rect(0, 14, SIZE, 2, r[0], 255)
  c.rect(0, 0, 2, SIZE, r[0], 255)
  c.rect(14, 0, 2, SIZE, r[0], 255)
  c.hline(0, 0, SIZE, r[2], 255)
  c.vline(0, 0, SIZE, r[2], 255)
  c.hline(1, 15, 15, seam, 255)
  c.vline(15, 1, 15, seam, 255)
  for (const [sx, sy] of [[1, 1], [14, 1], [1, 14], [14, 14]] as const) c.set(sx, sy, IRON[2], 255)
}

function paintIronBars(c: Canvas16): void {
  c.clear()
  for (const bx of [1, 5, 9, 13]) {
    c.vline(bx, 0, SIZE, IRON[3], 255)
    c.vline(bx + 1, 0, SIZE, IRON[0], 255)
  }
  for (const by of [3, 11]) {
    c.hline(0, by, SIZE, IRON[2], 255)
    c.hline(0, by + 1, SIZE, IRON[0], 255)
    for (const bx of [1, 5, 9, 13]) c.set(bx, by, IRON[4], 255)
  }
}

const LANTERN_GLOW: readonly RGB[] = [[255, 246, 190], [252, 214, 96], [240, 160, 44], [196, 100, 28]]

function paintLanternSide(c: Canvas16): void {
  c.clear()
  // Box art sits at x 5..10, y 7..15
  c.hline(5, 7, 6, IRON[1], 255)
  c.hline(5, 8, 6, IRON[0], 255)
  c.set(5, 7, IRON[3], 255)
  for (let y = 9; y <= 13; y++) {
    c.set(5, y, IRON[0], 255)
    c.set(10, y, IRON[0], 255)
    const t = (y - 9) / 4
    for (let x = 6; x <= 9; x++) {
      const core = x === 7 || x === 8 ? 0 : 1
      const idx = Math.min(3, Math.round(t * 2 + core))
      c.set(x, y, LANTERN_GLOW[idx], 255)
    }
  }
  c.set(7, 11, LANTERN_GLOW[0], 255)
  c.vline(8, 9, 5, IRON[0], 255)
  c.hline(5, 14, 6, IRON[1], 255)
  c.hline(5, 15, 6, IRON[0], 255)
  c.set(5, 14, IRON[3], 255)
}

function paintLanternTop(c: Canvas16): void {
  c.clear()
  // Lid at x 5..10, y 5..10 with a ring
  c.rect(5, 5, 6, 6, IRON[1], 255)
  c.hline(5, 5, 6, IRON[3], 255)
  c.vline(5, 5, 6, IRON[3], 255)
  c.hline(5, 10, 6, IRON[0], 255)
  c.vline(10, 5, 6, IRON[0], 255)
  c.rect(7, 7, 2, 2, [0, 0, 0], 0)
  c.set(7, 7, IRON[4], 255)
  c.set(8, 7, IRON[3], 255)
  c.set(7, 8, IRON[3], 255)
  c.set(8, 8, IRON[2], 255)
  c.set(7, 7, [0, 0, 0], 0)
  c.set(8, 8, [0, 0, 0], 0)
}

const CLAY: readonly RGB[] = [[122, 58, 38], [150, 76, 48], [176, 98, 62], [200, 124, 82]]

function paintFlowerPotSide(c: Canvas16): void {
  c.clear()
  // Box art sits at x 5..10, y 10..15
  for (let y = 10; y <= 15; y++) {
    for (let x = 5; x <= 10; x++) {
      let col: RGB
      if (y <= 11) col = y === 10 ? CLAY[3] : CLAY[2]
      else col = x <= 6 ? CLAY[2] : x <= 8 ? CLAY[1] : CLAY[0]
      if (y === 12) col = CLAY[0]
      if (x === 10 && y > 12) col = shiftRgb(CLAY[0], -14)
      if (y === 15) col = shiftRgb(col, -16)
      if ((x * 3 + y * 5) % 11 === 0 && y > 12) col = shiftRgb(col, 10)
      c.set(x, y, col, 255)
    }
  }
}

function paintFlowerPotTop(c: Canvas16): void {
  c.clear()
  c.rect(5, 5, 6, 6, CLAY[2], 255)
  c.hline(5, 5, 6, CLAY[3], 255)
  c.vline(5, 5, 6, CLAY[3], 255)
  c.hline(5, 10, 6, CLAY[0], 255)
  c.vline(10, 5, 6, CLAY[0], 255)
  const soil = PAL.dirt
  for (let y = 6; y <= 9; y++) {
    for (let x = 6; x <= 9; x++) {
      const h = hash2(x, y, 5150)
      c.set(x, y, h > 0.65 ? soil[1] : h > 0.25 ? soil[0] : shiftRgb(soil[0], -14), 255)
    }
  }
}

const PAINTERS: Record<string, Painter> = {
  stone: c => paintStoneBase(c, 101),
  cobblestone: c => paintCobble(c, false),
  mossy_cobblestone: c => paintCobble(c, true),
  dirt: c => paintDirtBase(c, 211),
  grass_side: paintGrassSide,
  grass_top: paintGrassTop,
  grass_side_overlay: paintGrassSideOverlay,
  snowy_grass_side: paintSnowyGrassSide,
  sand: paintSand,
  sandstone_side: paintSandstoneSide,
  sandstone_top: paintSandstoneTop,
  sandstone_bottom: paintSandstoneBottom,
  gravel: paintGravel,
  clay: paintClay,
  bedrock: paintBedrock,
  obsidian: paintObsidian,
  coal_ore: c => paintOre(c, [[24, 24, 28], [40, 40, 46], [58, 58, 66], [76, 76, 84]], 301),
  iron_ore: c => paintOre(c, [[122, 92, 74], [176, 138, 114], [216, 182, 158], [242, 224, 206]], 307),
  gold_ore: c => paintOre(c, [[146, 98, 22], [214, 158, 38], [244, 204, 72], [255, 242, 158]], 311),
  diamond_ore: c => paintOre(c, [[24, 102, 116], [48, 186, 198], [108, 232, 236], [204, 252, 252]], 317),

  oak_log_side: c => paintLogSide(c, PAL.oakBark, false, 401),
  oak_log_top: c => paintLogTop(c, PAL.oakBark, PAL.oak, 409),
  oak_leaves: c => paintLeaves(c, 'oak'),
  oak_planks: c => paintPlanks(c, PAL.oak, 419),
  oak_sapling: c => paintSapling(c, 'oak'),

  birch_log_side: c => paintLogSide(c, PAL.birchBark, true, 431),
  birch_log_top: c => paintLogTop(c, PAL.birchBark, PAL.birch, 439),
  birch_leaves: c => paintLeaves(c, 'birch'),
  birch_planks: c => paintPlanks(c, PAL.birch, 449),
  birch_sapling: c => paintSapling(c, 'birch'),

  spruce_log_side: c => paintLogSide(c, PAL.spruceBark, false, 461),
  spruce_log_top: c => paintLogTop(c, PAL.spruceBark, PAL.spruce, 467),
  spruce_leaves: c => paintLeaves(c, 'spruce'),
  spruce_planks: c => paintPlanks(c, PAL.spruce, 479),
  spruce_sapling: c => paintSapling(c, 'spruce'),

  glass: paintGlass,
  white_wool: c => paintWool(c, PAL.wool.white, 501),
  red_wool: c => paintWool(c, PAL.wool.red, 503),
  orange_wool: c => paintWool(c, PAL.wool.orange, 509),
  yellow_wool: c => paintWool(c, PAL.wool.yellow, 521),
  green_wool: c => paintWool(c, PAL.wool.green, 523),
  blue_wool: c => paintWool(c, PAL.wool.blue, 541),
  purple_wool: c => paintWool(c, PAL.wool.purple, 547),
  black_wool: c => paintWool(c, PAL.wool.black, 557),

  bricks: paintBricks,
  stone_bricks: paintStoneBricks,
  bookshelf: paintBookshelf,

  crafting_table_side: c => paintCraftingTableSide(c, false),
  crafting_table_top: paintCraftingTableTop,
  crafting_table_front: c => paintCraftingTableSide(c, true),

  furnace_side: paintFurnaceSide,
  furnace_top: paintFurnaceTop,
  furnace_front: c => paintFurnaceFront(c, false),
  furnace_front_lit: c => paintFurnaceFront(c, true),

  chest_side: paintChestSide,
  chest_top: paintChestTop,
  chest_front: paintChestFront,

  torch: paintTorch,
  ladder: paintLadder,
  oak_door_lower: paintDoorLower,
  oak_door_upper: paintDoorUpper,
  birch_door_lower: paintBirchDoorLower,
  birch_door_upper: paintBirchDoorUpper,
  spruce_door_lower: paintSpruceDoorLower,
  spruce_door_upper: paintSpruceDoorUpper,
  oak_trapdoor: (c) => paintTrapdoor(c, PAL.oak, 5201, false, [[4, 4, 3, 3], [9, 4, 3, 3], [4, 9, 3, 3], [9, 9, 3, 3]], false),
  birch_trapdoor: (c) => paintTrapdoor(c, PAL.birch, 5202, true, [[4, 6, 2, 4], [7, 6, 2, 4], [10, 6, 2, 4]], false),
  spruce_trapdoor: (c) => paintTrapdoor(c, PAL.spruce, 5203, true, [[5, 3, 2, 2], [9, 6, 2, 2], [5, 10, 2, 2]], true),
  iron_bars: paintIronBars,
  lantern_side: paintLanternSide,
  lantern_top: paintLanternTop,
  flower_pot_side: paintFlowerPotSide,
  flower_pot_top: paintFlowerPotTop,

  tall_grass: paintTallGrass,
  fern: paintFern,
  dandelion: c => paintFlower(c, 'dandelion'),
  poppy: c => paintFlower(c, 'poppy'),
  cornflower: c => paintFlower(c, 'cornflower'),
  red_mushroom: c => paintMushroom(c, true),
  brown_mushroom: c => paintMushroom(c, false),

  cactus_side: paintCactusSide,
  cactus_top: paintCactusTop,
  sugar_cane: paintSugarCane,

  pumpkin_side: c => paintPumpkinSide(c, false, false),
  pumpkin_top: paintPumpkinTop,
  pumpkin_face: c => paintPumpkinSide(c, true, false),
  pumpkin_face_lit: c => paintPumpkinSide(c, true, true),

  melon_side: paintMelonSide,
  melon_top: paintMelonTop,

  farmland_dry: c => paintFarmland(c, false),
  farmland_wet: c => paintFarmland(c, true),

  ...Object.fromEntries(Object.keys(LOOK).flatMap(k => [0, 1, 2, 3].map(i => [`${k}_${i}`, (c: Canvas16) => paintCrop(c, k, i)]))),
  ...Object.fromEntries([0, 1, 2, 3].map(i => [`stem_${i}`, (c: Canvas16) => paintVine(c, i)])),
  pumpkin_stem_ripe: c => paintVine(c, 3, [240, 140, 36]),
  melon_stem_ripe: c => paintVine(c, 3, [236, 120, 140]),
  hay_side: c => paintHay(c, false),
  hay_top: c => paintHay(c, true),
  cake_side: c => paintCake(c, 'side'),
  cake_top: c => paintCake(c, 'top'),
  cake_bottom: c => paintCake(c, 'bottom'),
  cake_inner: c => paintCake(c, 'inner'),

  wheat_0: c => paintWheat(c, 0),
  wheat_1: c => paintWheat(c, 1),
  wheat_2: c => paintWheat(c, 2),
  wheat_3: c => paintWheat(c, 3),
  wheat_4: c => paintWheat(c, 4),
  wheat_5: c => paintWheat(c, 5),
  wheat_6: c => paintWheat(c, 6),
  wheat_7: c => paintWheat(c, 7),

  snow: paintSnow,
  ice: paintIce,
  tnt_side: paintTntSide,
  tnt_top: c => paintTntTop(c, true),
  tnt_bottom: c => paintTntTop(c, false),
  lamp: paintLamp,

  bed_foot_side: c => paintBedSide(c, false),
  bed_foot_top: paintBedFootTop,
  bed_head_top: paintBedHeadTop,
  bed_head_side: c => paintBedSide(c, true),

  water_still_0: c => paintWaterStill(c, 0),
  water_still_1: c => paintWaterStill(c, 1),
  water_still_2: c => paintWaterStill(c, 2),
  water_still_3: c => paintWaterStill(c, 3),

  water_flow_0: c => paintWaterFlow(c, 0),
  water_flow_1: c => paintWaterFlow(c, 1),
  water_flow_2: c => paintWaterFlow(c, 2),
  water_flow_3: c => paintWaterFlow(c, 3),

  lava_still_0: c => paintLavaStill(c, 0),
  lava_still_1: c => paintLavaStill(c, 1),
  lava_still_2: c => paintLavaStill(c, 2),
  lava_still_3: c => paintLavaStill(c, 3),

  break_0: c => paintBreak(c, 0),
  break_1: c => paintBreak(c, 1),
  break_2: c => paintBreak(c, 2),
  break_3: c => paintBreak(c, 3),
  break_4: c => paintBreak(c, 4),
  break_5: c => paintBreak(c, 5),
  break_6: c => paintBreak(c, 6),
  break_7: c => paintBreak(c, 7),
  break_8: c => paintBreak(c, 8),
  break_9: c => paintBreak(c, 9),
  cage: c => {
    // Dark forged wrought-iron cage with riveted corner frame, crisp open bars, and warm inner glints
    const dark: RGB = [34, 42, 54]
    const mid: RGB = [58, 70, 88]
    const hi: RGB = [98, 114, 134]
    const rivet: RGB = [152, 166, 182]
    const ember: RGB = [208, 112, 42]
    // Outer frame (2px rim)
    for (let i = 0; i < SIZE; i++) {
      for (const t of [0, 1, 14, 15]) {
        const rim = t === 0 || t === 15 ? dark : mid
        c.set(i, t, rim)
        c.set(t, i, rim)
      }
    }
    // Top-left specular edges on frame
    for (let i = 1; i < 15; i++) {
      c.set(i, 1, hi)
      c.set(1, i, hi)
    }
    // Corner rivets with faint ember glint on inner corners
    for (const [rx, ry] of [[1, 1], [14, 1], [1, 14], [14, 14]]) c.set(rx, ry, rivet)
    for (const [ex, ey] of [[2, 2], [13, 2], [2, 13], [13, 13]]) c.set(ex, ey, ember)
    // Vertical forged bars & central cross-band leaving open see-through slots
    for (const bx of [5, 10]) {
      for (let y = 2; y < 14; y++) {
        c.set(bx, y, y % 3 === 0 ? hi : mid)
        c.set(bx + 1, y, dark)
      }
    }
    for (let x = 2; x < 14; x++) {
      c.set(x, 7, hi)
      c.set(x, 8, dark)
    }
  },
}

// ---------------------------------------------------------------------------
// Stained glass (one per colour), wool for the 8 newer colours, and framed pictures.
// ---------------------------------------------------------------------------

function paintStainedGlass(c: Canvas16, colour: string): void {
  const [lo, mid, hi] = PAL.wool[colour]
  const pane = 112, frame = 214, glint = 176
  c.fill(mid, pane)
  for (let i = 0; i < SIZE; i++) {
    c.set(i, 0, i < 12 ? hi : mid, frame)
    c.set(0, i, i < 12 ? hi : mid, frame)
    c.set(i, 15, i > 4 ? lo : mid, frame)
    c.set(15, i, i > 4 ? lo : mid, frame)
  }
  // The same reflections as on clear glass.
  const light = mixRgb(hi, [255, 255, 255], 0.45)
  for (const [x, y] of [[2, 2], [3, 2], [2, 3], [5, 4], [11, 10]]) c.set(x, y, light, glint)
  for (const [x, y] of [[4, 5], [10, 11]]) c.set(x, y, hi, glint)
}

export const PICTURE_NAMES: readonly string[] = Object.freeze([
  'sunset_hill', 'ship', 'fruit_bowl', 'night_sky', 'goat', 'mountain', 'flower', 'rain_window',
])

type PictureDef = { rows: readonly string[]; legend: Record<string, RGB> }

// 12x12 scenes inside a 2px wooden frame.
const PICTURES: Record<string, PictureDef> = {
  sunset_hill: {
    legend: {
      a: [92, 82, 150], b: [210, 112, 140], c: [240, 150, 80], s: [255, 226, 130],
      d: [60, 112, 56], e: [86, 150, 66], f: [38, 78, 48],
    },
    rows: [
      'aaaaaaaaaaaa',
      'aaaaaaaaaaaa',
      'bbbbbbbbbbbb',
      'bbbbbsssbbbb',
      'ccccssssscce',
      'cccdssssdeee',
      'ddddddddeeee',
      'deeeeeeeeeee',
      'eeeeeefeeeee',
      'eedeeeffeeee',
      'ddddddddeddd',
      'ffffffffffff',
    ],
  },
  ship: {
    legend: {
      k: [150, 202, 238], w: [248, 244, 232], g: [206, 200, 184], m: [88, 60, 38],
      h: [128, 78, 44], d: [86, 52, 32], s: [40, 102, 170], t: [64, 140, 204], r: [210, 60, 56],
    },
    rows: [
      'kkkkkkkkkkkk',
      'kkkkkmrkkkkk',
      'kkkkmwwkkkkk',
      'kkkkmwwwwkkk',
      'kkkkmwwwwwkk',
      'kkkkmgggggkk',
      'kkkkmkkkkkkk',
      'kkhhhhhhhhhk',
      'ksdhhhhhhdsk',
      'ssdddddddsss',
      'sttsstsstsst',
      'ssssssssssss',
    ],
  },
  fruit_bowl: {
    legend: {
      g: [86, 134, 126], R: [238, 96, 82], r: [188, 44, 44], o: [244, 160, 52], O: [204, 108, 30],
      y: [248, 220, 84], e: [124, 190, 72], E: [70, 130, 50], b: [140, 86, 48], B: [92, 56, 32], t: [176, 120, 70],
    },
    rows: [
      'gggggggggggg',
      'gggggggEgggg',
      'ggggggeeEggg',
      'gRrgggeeeyyg',
      'rRrrgooeeyyy',
      'rrrroooOeeyy',
      'gbbrrooObbby',
      'gtbbbbbbbbbg',
      'gBtttttttBBg',
      'gBBBBBBBBBgg',
      'ggBBBBBBBBgg',
      'tttttttttttt',
    ],
  },
  night_sky: {
    legend: {
      a: [16, 22, 58], b: [26, 36, 84], c: [42, 56, 112], m: [250, 244, 204], n: [214, 206, 160],
      w: [255, 255, 255], y: [255, 230, 120], h: [12, 14, 34],
    },
    rows: [
      'aaaaaywaaaaa',
      'aaaaaaaaaaww',
      'abaaammaaaaa',
      'aaaaammnaaya',
      'aaaaammaaaaa',
      'abbaaanaaaab',
      'aawabbbaabbb',
      'aaaabbcbbbcc',
      'bbbbcchbbcch',
      'bchhhhhhhhhh',
      'hhhhhhhhhhhh',
      'hhhhhhhhhhhh',
    ],
  },
  goat: {
    legend: {
      k: [150, 206, 240], e: [96, 170, 66], E: [64, 126, 50], w: [244, 240, 228], g: [192, 186, 172],
      d: [60, 52, 48], h: [220, 196, 120], p: [232, 150, 156],
    },
    rows: [
      'kkkkkkkkkkkk',
      'kkkkkkkkkkkk',
      'kkkkkhkhkkkk',
      'kkkkkhhhhkkk',
      'kkkkkwwwwkkk',
      'kwwwwwwdwdkk',
      'kwwwwwwwpkkk',
      'kgwwwwwwwdkk',
      'eewwwwwwweee',
      'eeewgeewgeee',
      'eEeedeEedEee',
      'EeEEeEEeEEeE',
    ],
  },
  mountain: {
    legend: {
      k: [140, 196, 238], c: [236, 242, 250], w: [255, 255, 255], l: [168, 174, 188], m: [118, 124, 142],
      d: [84, 90, 110], e: [76, 134, 70], E: [48, 98, 54],
    },
    rows: [
      'kkkkkkkkkkkk',
      'kkkkkwwkkkkk',
      'kkkkcwwckkkk',
      'kkkcwwwlckkk',
      'kkklcwlllkkk',
      'kklllllmmlkk',
      'kllllmlmmmmk',
      'lllmmllmmmdm',
      'mmmmmmdmmddd',
      'eeEeEmmmeEee',
      'eEEeeEeeEeEE',
      'EEEEEEEEEEEE',
    ],
  },
  flower: {
    legend: {
      g: [236, 228, 196], r: [214, 56, 80], R: [240, 98, 112], y: [250, 206, 60], Y: [200, 140, 30],
      s: [64, 138, 62], S: [40, 100, 50], t: [190, 176, 138],
    },
    rows: [
      'ggggrrrrgggg',
      'gggrRrrRrggg',
      'ggrRrrrrRrgg',
      'ggrrYyyYrrgg',
      'ggRrYyyYrrgg',
      'ggrRrYYrrRgg',
      'gggrrrrrrggg',
      'ggggggsggggg',
      'gggSsssgggss',
      'ggggssgSgsgg',
      'ggggggsggggg',
      'tttttttttttt',
    ],
  },
  rain_window: {
    legend: {
      a: [78, 90, 110], b: [104, 118, 138], r: [190, 208, 228], w: [244, 250, 255], f: [226, 220, 204],
    },
    rows: [
      'ffffffffffff',
      'faabrfaabrbf',
      'faabrfabrbaf',
      'fabrafbrbaaf',
      'fbrabfrbaabf',
      'ffffffffffff',
      'fabarfaabrbf',
      'faabrfwabrbf',
      'fabrafabrabf',
      'fbraafbrbaaf',
      'fabbwfabbabf',
      'ffffffffffff',
    ],
  },
}

function paintPicture(c: Canvas16, name: string): void {
  const def = PICTURES[name]
  const frameHi: RGB = PAL.oak[3]
  const frameMid: RGB = PAL.oak[2]
  const frameLo: RGB = PAL.oak[0]
  const edge: RGB = PAL.oakBark[0]
  c.fill(frameMid)
  for (let i = 0; i < SIZE; i++) {
    c.set(i, 0, edge)
    c.set(0, i, edge)
    c.set(i, 15, edge)
    c.set(15, i, edge)
  }
  for (let i = 1; i < 15; i++) {
    c.set(i, 1, frameHi)
    c.set(1, i, frameHi)
    c.set(i, 14, frameLo)
    c.set(14, i, frameLo)
  }
  c.set(14, 1, frameMid)
  c.set(1, 14, frameMid)
  for (let y = 0; y < 12; y++) {
    const row = def.rows[y]
    for (let x = 0; x < 12; x++) {
      const col = def.legend[row[x]] ?? [255, 0, 255]
      c.set(2 + x, 2 + y, col)
    }
  }
  // Inner shadow from the frame, top-left light.
  for (let i = 0; i < 12; i++) {
    c.shade(2 + i, 2, -22)
    c.shade(2, 2 + i, -14)
  }
}

// Spark blocks, doors and pistons. Own ember palette: dull red when off, coppery orange when on.
const EMBER = [[[70, 26, 26], [104, 40, 34], [132, 56, 40]], [[206, 84, 34], [244, 134, 52], [255, 200, 120]]] as readonly (readonly RGB[])[]
const EMBCOPPER: RGB = [168, 98, 56]
const IRONGREY: readonly RGB[] = [[150, 153, 160], [178, 181, 188], [203, 206, 212]]
const SPARKDARK: RGB = [36, 38, 44]

function paintSparkDust(c: Canvas16, on: number): void {
  // A plus with a dot: the mesh cuts out the arms it needs.
  const r = EMBER[on]
  c.clear()
  for (let i = 0; i < SIZE; i++) for (const k of [7, 8]) {
    const col = r[(i * 5 + k) % 7 < 2 ? 2 : 1]
    c.set(k, i, col)
    c.set(i, k, col)
  }
  c.rect(6, 6, 4, 4, r[1]).rect(7, 7, 2, 2, r[2])
  for (const [x, y] of [[6, 6], [9, 6], [6, 9], [9, 9]]) c.set(x, y, r[0], 0)
}
function paintLever(c: Canvas16): void {
  c.clear()
  c.rect(3, 12, 10, 4, PAL.stone[0]).rect(4, 12, 8, 3, PAL.stone[2]).bevel(3, 12, 10, 4)
  c.line(6, 12, 10, 4, PAL.oak[1]).line(7, 12, 11, 4, PAL.oak[0])
  c.rect(10, 1, 3, 3, EMBER[1][0]).set(10, 1, EMBER[1][2])
}
function paintSparkTorch(c: Canvas16, on: number): void {
  c.clear()
  for (let y = 7; y < SIZE; y++) {
    c.set(7, y, y % 3 ? [112, 66, 44] : EMBCOPPER)
    c.set(8, y, [84, 48, 34])
  }
  const h = on ? [[255, 238, 196], EMBER[1][2], EMBER[1][1], EMBER[1][0]] : [[104, 82, 78], [88, 58, 54], [72, 44, 42], [58, 36, 36]]
  for (const [x, y, i] of [[7, 3, 0], [7, 4, 1], [8, 4, 2], [7, 5, 2], [8, 5, 3], [7, 6, 3], [8, 6, 3]]) c.set(x, y, h[i] as RGB)
}
function paintSparkBlock(c: Canvas16): void {
  const [d, m] = EMBER[0], [hot, glow] = EMBER[1]
  c.fill(d).softNoise(931, 6).rect(1, 1, 14, 14, m).rect(2, 2, 12, 12, d)
  c.hline(2, 8, 12, EMBCOPPER).vline(8, 2, 12, EMBCOPPER).rect(6, 6, 4, 4, hot).rect(7, 7, 2, 2, glow)
  for (const [x, y] of [[3, 3], [12, 3], [3, 12], [12, 12]]) c.set(x, y, EMBCOPPER)
  c.bevel(0, 0, 16, 16)
}
function paintSmoothStone(c: Canvas16): void {
  c.fill(PAL.stone[2]).softNoise(707, 4).bevel(0, 0, 16, 16, 10, -14)
}
function paintRepeater(c: Canvas16, m: number): void {
  const on=m>>4
  paintSmoothStone(c)
  c.rect(6, 1, 4, 14, PAL.stone[0]).bevel(6, 1, 4, 14, -8, 10)
  const a = EMBER[on][on ? 1 : 2]
  for (let i = 0; i < 4; i++) c.hline(7 - i, 3 + i, 2 + 2 * i, a)
  c.rect(7, 8, 2, 4, a)
  for (let i=0;i<=((m>>2)&3);i++) c.rect(1+i*4,11,2,2,EMBER[on][0])
  const pixels=new Uint32Array(c.data.buffer)
  for(let n=m&3;n;n--) {
    const src=pixels.slice()
    for(let i=0;i<256;i++) pixels[i]=src[(15-i%16)*16+(i>>4)]
  }
}
function paintSparkLamp(c: Canvas16, on: number): void {
  const frame: RGB = [92, 58, 42], pane: RGB[] = on ? [[255, 214, 120], [255, 240, 190]] : [[78, 38, 36], [96, 48, 44]]
  c.fill(frame).softNoise(941, 4)
  for (const [x, y] of [[2, 2], [9, 2], [2, 9], [9, 9]]) c.rect(x, y, 5, 5, pane[0]).rect(x + 1, y + 1, 3, 3, pane[1])
  c.bevel(0, 0, 16, 16, 12, -18)
}
function paintIron(c: Canvas16, seed: number): void {
  c.fill(IRONGREY[1]).softNoise(seed, 5).bevel(0, 0, 16, 16, 16, -22).bevel(2, 2, 12, 12, -10, 12)
}
function paintIronDoor(c: Canvas16, upper: boolean): void {
  paintIron(c, 951 + +upper)
  if (upper) c.rect(4, 3, 8, 4, SPARKDARK).bevel(4, 3, 8, 4, -14, 14).hline(4, 5, 8, IRONGREY[0])
  else c.rect(11, 6, 2, 3, SPARKDARK).hline(11, 6, 2, EMBCOPPER)
  for (const y of upper ? [10] : [3, 12]) c.rect(0, y, 2, 3, SPARKDARK)
  for (const [x, y] of upper ? [[12, 11], [4, 11]] : [[4, 4], [4, 11]]) c.set(x, y, IRONGREY[2])
}
function paintIronTrapdoor(c: Canvas16): void {
  paintIron(c, 953)
  c.hline(2, 8, 12, IRONGREY[0]).vline(8, 2, 12, IRONGREY[0]).rect(6, 6, 4, 4, SPARKDARK).bevel(6, 6, 4, 4, -12, 14)
  for (const [x, y] of [[3, 3], [12, 3], [3, 12], [12, 12]]) c.set(x, y, IRONGREY[2])
}
function paintNoteBlock(c: Canvas16): void {
  paintPlanks(c, PAL.oak, 961)
  c.rect(3, 3, 10, 10, PAL.oakBark[1]).bevel(3, 3, 10, 10, -14, 16)
  const n: RGB = [238, 206, 140]
  c.rect(5, 9, 3, 2, n).vline(7, 4, 6, n).set(8, 4, n).set(9, 5, n).set(8, 5, EMBCOPPER)
}
function paintPistonSide(c: Canvas16): void {
  paintStoneBase(c, 811)
  c.hline(0, 4, 16, PAL.stone[0]).hline(0, 11, 16, PAL.stone[0])
  for (const x of [3, 12]) c.set(x, 8, PAL.stone[3])
}
function paintPistonBottom(c: Canvas16): void {
  paintStoneBase(c, 812)
  c.rect(5, 5, 6, 6, PAL.stone[0]).rect(6, 6, 4, 4, PAL.stone[1]).bevel(0, 0, 16, 16)
}
function paintPistonTop(c: Canvas16, sticky: boolean): void {
  paintPlanks(c, PAL.oak, 813)
  c.bevel(0, 0, 16, 16, 16, -24)
  c.rect(3, 3, 10, 10, sticky ? [92, 150, 70] : PAL.oak[1]).bevel(3, 3, 10, 10, -12, 14)
  if (sticky) c.rect(5, 5, 3, 2, [150, 204, 112]).rect(9, 9, 2, 2, [64, 112, 52])
  for (const [x, y] of [[1, 1], [14, 1], [1, 14], [14, 14]]) c.set(x, y, PAL.oakBark[0])
}
function paintPistonInner(c: Canvas16): void {
  c.fill([46, 48, 54]).softNoise(814, 5).rect(2, 2, 12, 12, [34, 36, 40]).bevel(2, 2, 12, 12, -10, 14).bevel(0, 0, 16, 16, -8, 12)
}
function paintDispenser(c: Canvas16, vertical: boolean): void {
  paintStoneBase(c, 815)
  c.bevel(0, 0, 16, 16)
  if (vertical) {
    c.rect(5, 3, 6, 10, SPARKDARK).rect(3, 5, 10, 6, SPARKDARK).rect(5, 5, 6, 6, [14, 14, 18]).bevel(3, 3, 10, 10, -6, 10)
  } else {
    c.rect(3, 5, 10, 6, SPARKDARK).rect(4, 7, 8, 3, [14, 14, 18]).hline(3, 5, 10, PAL.stone[0]).hline(3, 11, 10, PAL.stone[3])
  }
  for (const [x, y] of [[2, 2], [13, 2], [2, 13], [13, 13]]) c.set(x, y, vertical ? PAL.stone[3] : EMBCOPPER)
}
// Rails: two bars on sleepers, the straight picture running north-south and the curve joining south and east.
// A small plate between the bars marks the feeling rail: grey when idle, warm when on.
const rail = (bar: RGB, curved = false, plate?: RGB) => (c: Canvas16): void => {
  const wood = PAL.oak[1]
  if (curved) {
    // The bars are arcs 6 and 12 away from the south-east corner; the sleepers fan out from it.
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const dx = x - 15.5, dy = y - 15.5, d = Math.hypot(dx, dy)
      if ((d + 1.1) % 6 < 2.2 && d < 14) c.set(x, y, bar)
      else if (d < 14.5 && Math.atan2(dy, dx) * 2.55 % 1 > -.3) c.set(x, y, wood)
    }
    return
  }
  for (const y of [1, 5, 9, 13]) c.rect(2, y, 12, 2, wood)
  for (const x of [4, 10]) c.rect(x, 0, 2, SIZE, bar)
  if (plate) c.rect(6, 5, 4, 6, plate)
}
Object.assign(PAINTERS, {
  rail: rail(IRON[2]),
  rail_curved: rail(IRON[2], true),
  driving_rail: rail(PAL.material.gold[2]),
  driving_rail_on: rail(PAL.material.gold[3]),
  feeling_rail: rail(IRON[2], false, PAL.stone[1]),
  feeling_rail_on: rail(IRON[2], false, EMBER[1][1]),
  spark_dust: (c: Canvas16) => paintSparkDust(c, 0),
  spark_dust_on: (c: Canvas16) => paintSparkDust(c, 1),
  lever: paintLever,
  spark_torch: (c: Canvas16) => paintSparkTorch(c, 1),
  spark_torch_off: (c: Canvas16) => paintSparkTorch(c, 0),
  spark_block: paintSparkBlock,
  smooth_stone: paintSmoothStone,

  spark_lamp: (c: Canvas16) => paintSparkLamp(c, 0),
  spark_lamp_lit: (c: Canvas16) => paintSparkLamp(c, 1),
  iron_door_lower: (c: Canvas16) => paintIronDoor(c, false),
  iron_door_upper: (c: Canvas16) => paintIronDoor(c, true),
  iron_trapdoor: paintIronTrapdoor,
  note_block: paintNoteBlock,
  piston_side: paintPistonSide,
  piston_bottom: paintPistonBottom,
  piston_top: (c: Canvas16) => paintPistonTop(c, false),
  piston_top_sticky: (c: Canvas16) => paintPistonTop(c, true),
  piston_inner: paintPistonInner,
  dispenser_front: (c: Canvas16) => paintDispenser(c, false),
  dispenser_front_vertical: (c: Canvas16) => paintDispenser(c, true),
})

for (const col of COLOUR_NAMES) {
  PAINTERS[`${col}_glass`] = c => paintStainedGlass(c, col)
  if (!(col in OLD_WOOL)) PAINTERS[`${col}_wool`] = c => paintWool(c, PAL.wool[col] as readonly [RGB, RGB, RGB], 600 + (hashStr(col) % 97))
}
for (const p of PICTURE_NAMES) PAINTERS[`picture_${p}`] = c => paintPicture(c, p)

const CACHE = new Map<string, Uint8ClampedArray>()

function enforceContract(name: string, data: Uint8ClampedArray): void {
  const translucentAlpha = TRANSLUCENT_TILES.get(name)
  const isGrey = GREY_TILES.has(name)
  const isCutout = CUTOUT_TILES.has(name)
  if (TINTED_TILES.has(name)) return
  for (let i = 0; i < BYTES; i += 4) {
    const a = data[i + 3]
    if (translucentAlpha !== undefined) {
      data[i + 3] = translucentAlpha
    } else if (isCutout) {
      data[i + 3] = a >= 128 ? 255 : 0
    } else {
      data[i + 3] = 255
    }
    if (isGrey && data[i + 3] > 0) {
      const g = clampByte(data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11)
      data[i] = g
      data[i + 1] = g
      data[i + 2] = g
    }
  }
}

export function paintTile(name: string): Uint8ClampedArray {
  let buf = CACHE.get(name)
  if (!buf) {
    const painter = PAINTERS[name]
    if (!painter) {
      throw new Error(`Unknown tile: ${name}`)
    }
    const c = new Canvas16()
    painter(c)
    enforceContract(name, c.data)
    buf = c.data
    CACHE.set(name, buf)
  }
  return buf.slice()
}

// The learning table: a low oak desk, a blue leather top, and an open book with lines of writing.
const DESK_BLUE: RGB[] = [[34, 50, 92], [48, 70, 124], [66, 94, 156]]
Object.assign(PAINTERS, {
  learning_table_side: (c: Canvas16) => {
    paintPlanks(c, PAL.oak, 613)
    c.rect(0, 4, 16, 2, PAL.oak[3]).hline(0, 6, 16, shiftRgb(PAL.oak[0], -30))
    c.rect(3, 8, 10, 6, PAL.oak[0]).rect(4, 9, 8, 4, PAL.oak[1]).rect(7, 10, 2, 2, [214, 182, 96])
  },
  learning_table_top: (c: Canvas16) => {
    paintPlanks(c, PAL.oak, 617)
    for (let y = 2; y < 14; y++) for (let x = 2; x < 14; x++) c.set(x, y, shiftRgb(DESK_BLUE[1], (hash2(x, y, 5) - .5) * 12))
    c.rect(2, 2, 12, 1, DESK_BLUE[2]).rect(2, 13, 12, 1, DESK_BLUE[0])
  },
  // The book is 10 by 10 on the desk, from x and z 3 to 12: two pages round a spine.
  learning_book_top: (c: Canvas16) => {
    c.fill(DESK_BLUE[1])
    c.rect(3, 3, 10, 10, [92, 52, 32]).rect(4, 4, 4, 8, [240, 230, 198]).rect(8, 4, 4, 8, [232, 220, 184])
    c.vline(8, 3, 10, [92, 52, 32])
    for (const y of [5, 7, 9]) c.hline(5, y, 2, [120, 100, 80]).hline(9, y, 2, [120, 100, 80])
    c.hline(5, 10, 2, [70, 110, 190]).set(10, 5, [70, 110, 190])
  },
  learning_book_side: (c: Canvas16) => {
    c.fill([238, 228, 194])
    for (let y = 0; y < SIZE; y += 2) c.hline(0, y, 16, [214, 200, 160])
    c.rect(0, 0, 16, 2, [92, 52, 32]).rect(0, 14, 16, 2, [92, 52, 32])
  },
})

repeaters.forEach((tile,m)=>{ PAINTERS[TILES[tile]]=c=>paintRepeater(c,m) })

PAINTERS.anvil = c => {
  c.fill([60,66,76]).softNoise(71,9).bevel(0,0,16,16,25,-25)
  for(const x of [2,12]) c.rect(x,4,2,2,SPARKDARK).set(x,4,IRONGREY[0])
}
;['anvil_top','anvil_chip','anvil_crack'].forEach((name,stage)=>{
  PAINTERS[name]=c=>{
    c.fill([113,120,132]).softNoise(72,10).bevel(0,3,16,10,38,-28)
    for(const i of [4,7,9]) c.hline(i,11-i%5,3,IRONGREY[0])
    if(stage) c.rect(3,3,3,2,SPARKDARK).rect(4,5,1,1,SPARKDARK).rect(10,11,2,2,SPARKDARK)
    if(stage===2) [4,5,6,6,8,7,9,10].forEach((x,i)=>c.hline(x,i+4,3,SPARKDARK))
  }
})
