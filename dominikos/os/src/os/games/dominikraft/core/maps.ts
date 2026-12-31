import { B, BLOCKS } from './blocks'
import type { World } from './world'

export const MAP_SIZE = 128
export const MAX_MAPS = 64
const PIXELS = MAP_SIZE * MAP_SIZE
/** A new map starts on a multiple of this, so its edges follow the chunks. */
const GRID = 16
/** How far around the walker a pixel is kept fresh, and how many columns are redone per step. */
const REACH = 24
const COLUMNS = 3

/** A map as it is stored: where it starts and its pixels, run-length packed as text. */
export interface SavedMap { n: number; x: number; z: number; p: string }
export interface MapData { ox: number; oz: number; px: Uint8Array; version: number }

// Colours of the ground seen from above. Each gets three shades, so a pixel is one byte (0 is blank paper).
const BASES: [string, number, number, number][] = [
  ['grass', 106, 156, 58], ['dirt', 134, 96, 67], ['sand', 219, 207, 142], ['stone', 122, 122, 122],
  ['shallow', 74, 108, 226], ['water', 54, 84, 196], ['deep', 36, 56, 150], ['wood', 148, 116, 66],
  ['leaves', 46, 112, 38], ['snow', 244, 249, 250], ['ice', 150, 186, 246], ['lava', 232, 104, 22],
  ['gravel', 136, 126, 126], ['clay', 158, 164, 178], ['obsidian', 32, 22, 46], ['brick', 150, 94, 80],
  ['crop', 92, 142, 52], ['cloth', 218, 218, 214], ['other', 104, 96, 88],
]
const SHADES = [.74, .9, 1.06]
export const PAPER: [number, number, number] = [226, 212, 172]
/** Palette as r,g,b triples; index 0 is the paper. */
export const PALETTE = new Uint8Array(64 * 3)
PALETTE.set(PAPER, 0)
BASES.forEach(([, r, g, b], i) => SHADES.forEach((s, k) => {
  PALETTE.set([r, g, b].map(v => Math.min(255, Math.round(v * s))), (1 + i * 3 + k) * 3)
}))
const base = (name: string) => BASES.findIndex(b => b[0] === name)

/** The colour family of every block, worked out once from its name. */
const FAMILY = Uint8Array.from(BLOCKS, b => {
  const k = b.key
  const name = k === 'water' ? 'water' : k === 'lava' ? 'lava' : /leaves/.test(k) ? 'leaves'
    : /^(grass|tall_grass|fern|.*sapling)$/.test(k) ? 'grass' : /snow/.test(k) ? 'snow' : k === 'ice' ? 'ice'
    : /sand/.test(k) ? 'sand' : k === 'gravel' ? 'gravel' : k === 'clay' ? 'clay' : /dirt|farmland/.test(k) ? 'dirt'
    : k === 'obsidian' ? 'obsidian' : /brick/.test(k) && !/stone/.test(k) ? 'brick'
    : /_log|_planks|_door|_fence|_slab|_stairs|_trapdoor|bookshelf|crafting_table|chest/.test(k) && !/cobble|stone|brick|sand/.test(k) ? 'wood'
    : /wool|carpet|bed|cake/.test(k) ? 'cloth' : /cactus|wheat|crops|sugar_cane|pumpkin|melon|hay/.test(k) ? 'crop'
    : /stone|cobble|ore|bedrock|furnace/.test(k) ? 'stone' : 'other'
  return base(name)
})
const SHALLOW = base('shallow'), MIDDLE = base('water'), DEEP = base('deep')

/** The pixel of the ground at (x,z): its colour, a little lighter or darker by the height step to the north, 0 when unloaded. */
export function pixelAt(world: World, x: number, z: number): number {
  if (!world.loaded(x, z)) return 0
  const h = world.height(x, z)
  const id = world.get(x, Math.max(0, h - 1), z)
  let family = FAMILY[id] ?? base('other')
  if (world.get(x, h, z) === B.water) {
    let depth = 1
    while (depth < 6 && world.get(x, h + depth, z) === B.water) depth++
    return 1 + (depth <= 1 ? SHALLOW : depth <= 3 ? MIDDLE : DEEP) * 3 + 1
  }
  if (world.get(x, h, z) === B.lava) family = base('lava')
  const north = world.loaded(x, z - 1) ? world.height(x, z - 1) : h
  return 1 + family * 3 + (h > north ? 2 : h < north ? 0 : 1)
}

/** Run-length bytes: a value below 64 is one pixel; 64..191 repeats the byte after it (token-62) times. */
export function pack(px: Uint8Array): Uint8Array {
  const out: number[] = []
  for (let i = 0; i < px.length;) {
    let run = 1
    while (i + run < px.length && px[i + run] === px[i] && run < 129) run++
    if (run === 1) out.push(px[i])
    else out.push(62 + run, px[i])
    i += run
  }
  return Uint8Array.from(out)
}
/** The pixels from `pack`, or undefined when the bytes are not exactly one map. */
export function unpack(bytes: unknown): Uint8Array | undefined {
  if (!(bytes instanceof Uint8Array) || bytes.length > PIXELS * 2) return undefined
  const px = new Uint8Array(PIXELS)
  let n = 0
  for (let i = 0; i < bytes.length; i++) {
    const t = bytes[i]
    let run = 1, v = t
    if (t >= 64) {
      if (t > 191 || i + 1 >= bytes.length) return undefined
      run = t - 62
      v = bytes[++i]
    }
    if (v > 63 || n + run > PIXELS) return undefined
    px.fill(v, n, n + run)
    n += run
  }
  return n === PIXELS ? px : undefined
}
const toText = (b: Uint8Array) => {
  let s = ''
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192))
  return btoa(s)
}
const fromText = (t: unknown): Uint8Array | undefined => {
  if (typeof t !== 'string' || t.length > 44000 || !/^[A-Za-z0-9+/]*={0,2}$/.test(t)) return undefined
  try { return Uint8Array.from(atob(t), c => c.charCodeAt(0)) } catch { return undefined }
}
export const blank = () => new Uint8Array(PIXELS)
/** Pixels from stored text; a map that cannot be read is blank. */
export const readText = (t: unknown) => unpack(fromText(t)) ?? blank()

export const inside = (m: MapData, x: number, z: number) =>
  x >= m.ox && z >= m.oz && x < m.ox + MAP_SIZE && z < m.oz + MAP_SIZE

export class Maps {
  private all = new Map<number, MapData & { text?: string; at?: number }>()
  private cursor = new Uint8Array(MAX_MAPS)
  constructor(saved?: readonly SavedMap[]) {
    for (const s of saved ?? []) if (Number.isInteger(s?.n) && s.n >= 0 && s.n < MAX_MAPS)
      this.all.set(s.n, { ox: s.x, oz: s.z, px: readText(s.p), version: 1 })
  }
  get size() { return this.all.size }
  get(n: number): MapData | undefined { return this.all.get(n) }
  /** A new blank map around (x,z): its number, or -1 when the world has all 64. */
  make(x: number, z: number): number {
    if (this.all.size >= MAX_MAPS) return -1
    let n = 0
    while (this.all.has(n)) n++
    const at = (v: number) => Math.round((v - MAP_SIZE / 2) / GRID) * GRID
    this.all.set(n, { ox: at(x), oz: at(z), px: blank(), version: 1 })
    return n
  }
  /** Sets a map from outside (a friend's host). False when the number or pixels are wrong. */
  put(n: number, ox: number, oz: number, px: Uint8Array | undefined): boolean {
    if (!Number.isInteger(n) || n < 0 || n >= MAX_MAPS || !px || px.length !== PIXELS || !Number.isSafeInteger(ox) || !Number.isSafeInteger(oz)) return false
    const old = this.all.get(n)
    this.all.set(n, { ox, oz, px, version: (old?.version ?? 0) + 1 })
    return true
  }
  /** Fills in a few columns around (x,z) of map n. True when a pixel changed. */
  walk(world: World, n: number, x: number, z: number): boolean {
    const m = this.all.get(n)
    if (!m || !inside(m, x, z)) return false
    const width = 2 * REACH + 1
    let changed = false
    for (let c = 0; c < COLUMNS; c++) {
      const wx = Math.floor(x) - REACH + this.cursor[n]
      this.cursor[n] = (this.cursor[n] + 1) % width
      if (wx < m.ox || wx >= m.ox + MAP_SIZE) continue
      for (let wz = Math.max(m.oz, Math.floor(z) - REACH); wz <= Math.min(m.oz + MAP_SIZE - 1, Math.floor(z) + REACH); wz++) {
        const v = pixelAt(world, wx, wz), i = (wz - m.oz) * MAP_SIZE + (wx - m.ox)
        if (v && m.px[i] !== v) { m.px[i] = v; changed = true }
      }
    }
    if (changed) m.version++
    return changed
  }
  /** Stored form of every map, in number order. Text is made again only for a map that changed. */
  save(): SavedMap[] {
    return [...this.all].sort((a, b) => a[0] - b[0]).map(([n, m]) => {
      if (m.at !== m.version) { m.text = toText(pack(m.px)); m.at = m.version }
      return { n, x: m.ox, z: m.oz, p: m.text! }
    })
  }
}
