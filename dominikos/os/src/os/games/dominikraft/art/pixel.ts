// Shared 16x16 procedural pixel-art primitives and cohesive palette for Dominikraft.
// Every pixel is generated deterministically in code with top-left light and quiet seams.

export type RGB = readonly [number, number, number]
export type RGBA = readonly [number, number, number, number]

export const SIZE = 16
export const BYTES = SIZE * SIZE * 4

export function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v)
}

export function hashStr(s: string): number {
  let h = 2166136261 >>> 0
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h >>> 0
}

export function hash2(x: number, y: number, seed: number): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041)) >>> 0
  h = ((h ^ (h >>> 13)) * 1274126177) >>> 0
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

export function makeRng(seed: string | number): () => number {
  let s = typeof seed === 'string' ? hashStr(seed) : seed >>> 0
  if (s === 0) s = 0x6d2b79f5
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Smooth periodic value noise wrapping cleanly over [0, periodX) x [0, periodY). */
export function tileNoise(x: number, y: number, periodX: number, periodY: number, seed: number): number {
  const fx = ((x % SIZE) + SIZE) % SIZE
  const fy = ((y % SIZE) + SIZE) % SIZE
  const gx = (fx * periodX) / SIZE
  const gy = (fy * periodY) / SIZE
  const x0 = Math.floor(gx)
  const y0 = Math.floor(gy)
  const tx = gx - x0
  const ty = gy - y0
  const sx = tx * tx * (3 - 2 * tx)
  const sy = ty * ty * (3 - 2 * ty)
  const x1 = (x0 + 1) % periodX
  const y1 = (y0 + 1) % periodY
  const n00 = hash2(x0 % periodX, y0 % periodY, seed)
  const n10 = hash2(x1, y0 % periodY, seed)
  const n01 = hash2(x0 % periodX, y1, seed)
  const n11 = hash2(x1, y1, seed)
  const nx0 = n00 + (n10 - n00) * sx
  const nx1 = n01 + (n11 - n01) * sx
  return nx0 + (nx1 - nx0) * sy
}

/** Two-octave periodic soft noise on a 16x16 torus, returning [-1, 1]. */
export function tileFbm(x: number, y: number, seed: number, coarse = 4, fine = 8): number {
  const a = tileNoise(x, y, coarse, coarse, seed)
  const b = tileNoise(x, y, fine, fine, seed + 101)
  return (a * 0.65 + b * 0.35) * 2 - 1
}

export function mixRgb(a: RGB, b: RGB, t: number): RGB {
  const k = t < 0 ? 0 : t > 1 ? 1 : t
  return [
    clampByte(a[0] + (b[0] - a[0]) * k),
    clampByte(a[1] + (b[1] - a[1]) * k),
    clampByte(a[2] + (b[2] - a[2]) * k),
  ]
}

/** Hue-shifted pixel-art shading: warm highlights, gently cool shadows. */
export function shiftRgb(c: RGB, delta: number, warmShift = true): RGB {
  if (!warmShift) {
    return [clampByte(c[0] + delta), clampByte(c[1] + delta), clampByte(c[2] + delta)]
  }
  const hi = delta > 0 ? delta * 0.12 : delta * 0.08
  return [
    clampByte(c[0] + delta + hi),
    clampByte(c[1] + delta + (delta > 0 ? hi * 0.45 : 0)),
    clampByte(c[2] + delta - hi * 1.1),
  ]
}

/** Quantize a colour to the nearest entry in a small palette for crisp chunky pixel art. */
export function quantizeRgb(c: RGB, palette: readonly RGB[]): RGB {
  let best = palette[0]
  let bestD = Infinity
  for (let i = 0; i < palette.length; i++) {
    const p = palette[i]
    const dr = c[0] - p[0]
    const dg = c[1] - p[1]
    const db = c[2] - p[2]
    const d = dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11
    if (d < bestD) {
      bestD = d
      best = p
    }
  }
  return best
}

export class Canvas16 {
  readonly data = new Uint8ClampedArray(BYTES)

  clear(): this {
    this.data.fill(0)
    return this
  }

  fill(c: RGB, a = 255): this {
    for (let i = 0; i < BYTES; i += 4) {
      this.data[i] = c[0]
      this.data[i + 1] = c[1]
      this.data[i + 2] = c[2]
      this.data[i + 3] = a
    }
    return this
  }

  set(x: number, y: number, c: RGB, a = 255): this {
    const ix = Math.floor(x)
    const iy = Math.floor(y)
    if (ix < 0 || ix >= SIZE || iy < 0 || iy >= SIZE) return this
    const o = (iy * SIZE + ix) * 4
    this.data[o] = c[0]
    this.data[o + 1] = c[1]
    this.data[o + 2] = c[2]
    this.data[o + 3] = a
    return this
  }

  setRgba(x: number, y: number, c: RGBA): this {
    return this.set(x, y, [c[0], c[1], c[2]], c[3])
  }

  setWrap(x: number, y: number, c: RGB, a = 255): this {
    const ix = ((Math.floor(x) % SIZE) + SIZE) % SIZE
    const iy = ((Math.floor(y) % SIZE) + SIZE) % SIZE
    const o = (iy * SIZE + ix) * 4
    this.data[o] = c[0]
    this.data[o + 1] = c[1]
    this.data[o + 2] = c[2]
    this.data[o + 3] = a
    return this
  }

  get(x: number, y: number): RGBA {
    const ix = ((Math.floor(x) % SIZE) + SIZE) % SIZE
    const iy = ((Math.floor(y) % SIZE) + SIZE) % SIZE
    const o = (iy * SIZE + ix) * 4
    return [this.data[o], this.data[o + 1], this.data[o + 2], this.data[o + 3]]
  }

  rect(x: number, y: number, w: number, h: number, c: RGB, a = 255): this {
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) this.set(x + dx, y + dy, c, a)
    }
    return this
  }

  rectWrap(x: number, y: number, w: number, h: number, c: RGB, a = 255): this {
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) this.setWrap(x + dx, y + dy, c, a)
    }
    return this
  }

  hline(x: number, y: number, len: number, c: RGB, a = 255): this {
    for (let dx = 0; dx < len; dx++) this.set(x + dx, y, c, a)
    return this
  }

  vline(x: number, y: number, len: number, c: RGB, a = 255): this {
    for (let dy = 0; dy < len; dy++) this.set(x, y + dy, c, a)
    return this
  }

  line(x0: number, y0: number, x1: number, y1: number, c: RGB, a = 255): this {
    let ix0 = Math.round(x0)
    let iy0 = Math.round(y0)
    const ix1 = Math.round(x1)
    const iy1 = Math.round(y1)
    const dx = Math.abs(ix1 - ix0)
    const dy = -Math.abs(iy1 - iy0)
    const sx = ix0 < ix1 ? 1 : -1
    const sy = iy0 < iy1 ? 1 : -1
    let err = dx + dy
    for (;;) {
      this.set(ix0, iy0, c, a)
      if (ix0 === ix1 && iy0 === iy1) break
      const e2 = 2 * err
      if (e2 >= dy) { err += dy; ix0 += sx }
      if (e2 <= dx) { err += dx; iy0 += sy }
    }
    return this
  }

  shade(x: number, y: number, delta: number, warmShift = true): this {
    const ix = Math.floor(x)
    const iy = Math.floor(y)
    if (ix < 0 || ix >= SIZE || iy < 0 || iy >= SIZE) return this
    const o = (iy * SIZE + ix) * 4
    if (this.data[o + 3] === 0) return this
    const s = shiftRgb([this.data[o], this.data[o + 1], this.data[o + 2]], delta, warmShift)
    this.data[o] = s[0]
    this.data[o + 1] = s[1]
    this.data[o + 2] = s[2]
    return this
  }

  /** Top-left light bevel inside a rectangle (top & left brighter, bottom & right darker). */
  bevel(x: number, y: number, w: number, h: number, hi = 18, lo = -22, warmShift = true): this {
    for (let dx = 0; dx < w; dx++) {
      this.shade(x + dx, y, hi, warmShift)
      this.shade(x + dx, y + h - 1, lo, warmShift)
    }
    for (let dy = 1; dy < h - 1; dy++) {
      this.shade(x, y + dy, Math.round(hi * 0.75), warmShift)
      this.shade(x + w - 1, y + dy, Math.round(lo * 0.85), warmShift)
    }
    return this
  }

  /** Soft periodic texture noise across non-transparent pixels. */
  softNoise(seed: number, strength = 10, warmShift = true): this {
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const o = (y * SIZE + x) * 4
        if (this.data[o + 3] === 0) continue
        const n = tileFbm(x, y, seed, 4, 8) * 0.7 + (hash2(x, y, seed + 55) * 2 - 1) * 0.3
        const d = Math.round(n * strength)
        const s = shiftRgb([this.data[o], this.data[o + 1], this.data[o + 2]], d, warmShift)
        this.data[o] = s[0]
        this.data[o + 1] = s[1]
        this.data[o + 2] = s[2]
      }
    }
    return this
  }

  /** Paint an ASCII sprite map onto the 16x16 grid. '.' or ' ' are skipped. */
  blit(rows: readonly string[], legend: Record<string, RGB | RGBA | undefined>, ox = 0, oy = 0): this {
    for (let y = 0; y < rows.length; y++) {
      const row = rows[y]
      for (let x = 0; x < row.length; x++) {
        const ch = row[x]
        if (ch === '.' || ch === ' ') continue
        const col = legend[ch]
        if (!col) continue
        if (col.length === 4) {
          this.set(ox + x, oy + y, [col[0], col[1], col[2]], col[3])
        } else {
          this.set(ox + x, oy + y, col, 255)
        }
      }
    }
    return this
  }

  /** Draw a 1px dark outline around non-transparent pixels (for crisp icons). */
  outline(c: RGB, a = 255): this {
    const copy = this.data.slice()
    const opaque = (x: number, y: number) => {
      if (x < 0 || x >= SIZE || y < 0 || y >= SIZE) return false
      return copy[(y * SIZE + x) * 4 + 3] > 0
    }
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        if (opaque(x, y)) continue
        if (opaque(x - 1, y) || opaque(x + 1, y) || opaque(x, y - 1) || opaque(x, y + 1)) {
          this.set(x, y, c, a)
        }
      }
    }
    return this
  }

  /** Set alpha of every non-zero-alpha pixel to a fixed value (e.g. 170 water, 200 ice). */
  setAlpha(a: number): this {
    for (let i = 3; i < BYTES; i += 4) {
      if (this.data[i] > 0) this.data[i] = a
    }
    return this
  }

  /** Convert RGB to clean neutral greyscale (for biome-tinted tiles). */
  toGreyscale(): this {
    for (let i = 0; i < BYTES; i += 4) {
      if (this.data[i + 3] === 0) continue
      const g = clampByte(this.data[i] * 0.3 + this.data[i + 1] * 0.59 + this.data[i + 2] * 0.11)
      this.data[i] = g
      this.data[i + 1] = g
      this.data[i + 2] = g
    }
    return this
  }
}

/** Curated cohesive colour ramps shared across tiles, icons and creature skins. */
export const PAL = {
  // Quiet restful stone (cool-neutral midtone, low contrast)
  stone: [[104, 107, 112], [122, 125, 130], [136, 139, 143], [151, 154, 156]] as readonly RGB[],
  // Warm earthy dirt
  dirt: [[102, 71, 47], [124, 88, 59], [142, 102, 69], [159, 118, 82]] as readonly RGB[],
  // Juicy grass (for non-tinted accents like saplings, melon, cactus, grass_side peek)
  grass: [[62, 118, 46], [84, 148, 56], [108, 174, 68], [138, 198, 86]] as readonly RGB[],
  // Warm oak planks & timber
  oak: [[132, 95, 56], [158, 118, 72], [179, 139, 88], [198, 161, 108]] as readonly RGB[],
  oakBark: [[74, 54, 36], [94, 70, 46], [112, 86, 58], [128, 101, 70]] as readonly RGB[],
  // Pale birch
  birch: [[176, 158, 122], [198, 181, 143], [216, 200, 164], [231, 218, 184]] as readonly RGB[],
  birchBark: [[196, 193, 184], [216, 214, 206], [232, 230, 224], [64, 60, 56]] as readonly RGB[],
  // Deep alpine spruce
  spruce: [[86, 58, 36], [108, 75, 48], [126, 90, 58], [144, 106, 70]] as readonly RGB[],
  spruceBark: [[48, 34, 24], [64, 46, 33], [80, 59, 43], [94, 71, 52]] as readonly RGB[],
  // Sunlit beach sand
  sand: [[198, 182, 132], [216, 201, 150], [229, 216, 168], [240, 229, 186]] as readonly RGB[],
  // Crisp snow & glacial ice
  snow: [[212, 226, 238], [229, 239, 248], [242, 248, 253], [250, 253, 255]] as readonly RGB[],
  ice: [[122, 172, 226], [148, 196, 242], [178, 218, 252], [218, 240, 255]] as readonly RGB[],
  // Neutral greyscale ramp for biome-tinted grass/leaves
  greyTint: [[138, 138, 138], [166, 166, 166], [192, 192, 192], [218, 218, 218]] as readonly RGB[],
  // Wool (8 cosy woven tones)
  wool: {
    white:  [[208, 206, 200], [226, 224, 219], [240, 238, 234]],
    red:    [[146, 42, 40],   [176, 54, 50],   [202, 72, 66]],
    orange: [[188, 94, 34],   [216, 116, 46],  [234, 142, 66]],
    yellow: [[196, 162, 42],  [224, 190, 58],  [242, 214, 86]],
    green:  [[68, 114, 48],   [86, 138, 60],   [108, 162, 78]],
    blue:   [[46, 74, 142],   [60, 94, 172],   [82, 118, 198]],
    purple: [[102, 54, 138],  [126, 70, 166],  [152, 92, 192]],
    black:  [[32, 34, 40],    [44, 46, 54],    [58, 60, 70]],
    light_grey: [[150, 152, 157], [173, 175, 180], [194, 196, 201]],
    grey:    [[74, 79, 86],   [96, 101, 108],  [118, 123, 131]],
    brown:   [[90, 56, 32],   [114, 74, 42],   [140, 97, 59]],
    lime:    [[98, 168, 30],  [128, 200, 46],  [160, 226, 74]],
    cyan:    [[22, 120, 132], [32, 148, 160],  [54, 176, 186]],
    sky:     [[84, 150, 214], [114, 178, 238], [150, 204, 252]],
    magenta: [[164, 48, 156], [196, 68, 186],  [222, 98, 210]],
    pink:    [[222, 126, 158],[242, 152, 182], [254, 182, 208]],
  } as Record<string, readonly [RGB, RGB, RGB]>,
  // Tool & armour material ramps: [outline/dark, shadow, mid, bright, specular]
  material: {
    wood:    [[68, 45, 24],  [104, 72, 40],  [142, 102, 58],  [174, 132, 82],  [198, 158, 104]],
    stone:   [[58, 60, 66],  [92, 95, 102],  [126, 130, 136], [156, 160, 165], [184, 188, 192]],
    iron:    [[66, 72, 80],  [126, 134, 144],[178, 186, 194], [216, 222, 228], [244, 248, 252]],
    gold:    [[118, 76, 18], [182, 128, 30], [228, 178, 46],  [248, 214, 86],  [255, 242, 168]],
    diamond: [[22, 94, 104], [38, 156, 166], [68, 206, 212],  [126, 236, 238], [202, 252, 252]],
    leather: [[64, 38, 22],  [108, 64, 38],  [146, 90, 54],   [176, 116, 74],  [202, 144, 98]],
  } as Record<string, readonly [RGB, RGB, RGB, RGB, RGB]>,
} as const

/** The 16 dye / wool / stained-glass colours, in palette order (own list; keeps art independent of core). */
export const COLOUR_NAMES: readonly string[] = Object.freeze([
  'white', 'light_grey', 'grey', 'black', 'brown', 'red', 'orange', 'yellow',
  'lime', 'green', 'cyan', 'sky', 'blue', 'purple', 'magenta', 'pink',
])
