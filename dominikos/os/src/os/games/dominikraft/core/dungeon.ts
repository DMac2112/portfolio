import { B, SOLID } from './blocks'
import { Chunk, index, type Vec3 } from './chunk'
import { I, slots, stack, type Stack } from './items'
import { hash, random } from './noise'
import { terrain } from './gen'
import type { World } from './world'

export const CAGE_KINDS = ['shambler', 'bone_archer', 'cave_spider'] as const
export type CageKind = (typeof CAGE_KINDS)[number]

export const DUNGEON_CHEST_FLAG = 4
export const CAGE_RANGE = 16
export const CAGE_MAX_NEAR = 6
export const CAGE_MIN_TICKS = 200 // 10 s at 20 Hz
export const CAGE_MAX_TICKS = 800 // 40 s at 20 Hz

export interface DungeonOpening {
  side: 0 | 1 | 2 | 3 // 0: -Z, 1: +X, 2: +Z, 3: -X
  offset: number // position along the wall
  width: number
  height: number
}

export interface DungeonChest {
  x: number
  y: number
  z: number
  facing: number
}

export interface DungeonSpec {
  cx: number
  cy: number
  cz: number
  x0: number
  x1: number
  z0: number
  z1: number
  y0: number
  y1: number
  minX: number
  maxX: number
  minZ: number
  maxZ: number
  kindIndex: 0 | 1 | 2
  chests: DungeonChest[]
  openings: DungeonOpening[]
}

const cellCache = new Map<string, DungeonSpec | null>()

function cacheKey(seed: number, gx: number, gz: number): string {
  return `${seed}:${gx}:${gz}`
}

function findCaveAnchor(
  seed: number,
  gx: number,
  gz: number,
  h: number,
): { x: number; y: number; z: number; side: 0 | 1 | 2 | 3 } | null {
  const minX = gx * 128 + 20
  const maxX = gx * 128 + 107
  const minZ = gz * 128 + 20
  const maxZ = gz * 128 + 107
  const ox = h & 1
  const oz = (h >> 1) & 1

  for (let attempt = 0; attempt < 2; attempt++) {
    const wx = gx * 4 + 1 + (attempt === 0 ? ox : 1 - ox)
    const wz = gz * 4 + 1 + (attempt === 0 ? oz : 1 - oz)
    const rand = random(hash(seed, wx, wz, 300))
    let x = wx * 32 + rand() * 32
    let z = wz * 32 + rand() * 32
    let y = 6 + rand() * 50
    let angle = rand() * 6.28
    let slope = rand() - 0.5
    rand() // hall

    for (let s = 0; s < 52; s++) {
      x += Math.cos(angle)
      z += Math.sin(angle)
      y += slope
      angle += (rand() - 0.5) * 0.57
      slope = slope * 0.89 + (rand() - 0.5) * 0.4
      if (s < 10) continue
      const ix = Math.round(x)
      const iy = Math.round(y)
      const iz = Math.round(z)
      if (ix < minX || ix > maxX || iz < minZ || iz > maxZ || iy < 14 || iy > 44) continue
      const surf = terrain(seed, ix, iz).height
      if (iy + 7 >= surf) continue
      // Offset room to the side of the cave tunnel so one wall naturally meets the cave.
      const perp = angle + (attempt === 0 ? Math.PI * 0.5 : -Math.PI * 0.5)
      const dx = Math.cos(perp)
      const dz = Math.sin(perp)
      const rx = Math.max(minX, Math.min(maxX, Math.round(ix + dx * 4)))
      const rz = Math.max(minZ, Math.min(maxZ, Math.round(iz + dz * 4)))
      const side: 0 | 1 | 2 | 3 =
        Math.abs(dx) >= Math.abs(dz) ? (dx > 0 ? 3 : 1) : dz > 0 ? 0 : 2
      return { x: rx, y: iy, z: rz, side }
    }
  }
  return null
}

/** Deterministic dungeon for an 8x8 chunk cell (128x128 blocks). */
export function dungeonForCell(seed: number, gx: number, gz: number): DungeonSpec | null {
  const key = cacheKey(seed, gx, gz)
  if (cellCache.has(key)) return cellCache.get(key)!

  const h = hash(seed, gx, gz, 501)
  const h2 = hash(seed, gx, gz, 503)
  const w = 5 + (h % 5) // 5..9
  const d = 5 + ((h >>> 4) % 5) // 5..9
  const hw = w >> 1
  const hd = d >> 1

  const anchor = findCaveAnchor(seed, gx, gz, h)
  let cx: number
  let cy: number
  let cz: number
  let primarySide: 0 | 1 | 2 | 3

  if (anchor) {
    cx = anchor.x
    cy = anchor.y
    cz = anchor.z
    primarySide = anchor.side
  } else {
    cx = gx * 128 + 20 + (h2 % 88)
    cz = gz * 128 + 20 + ((h2 >>> 8) % 88)
    const surf = terrain(seed, cx, cz).height
    const maxY = Math.min(42, surf - 9)
    if (maxY < 14) {
      if (cellCache.size > 256) cellCache.clear()
      cellCache.set(key, null)
      return null
    }
    cy = 14 + ((h2 >>> 16) % (maxY - 13))
    primarySide = ((h >>> 2) & 3) as 0 | 1 | 2 | 3
  }

  const x0 = cx - hw
  const x1 = x0 + w - 1
  const z0 = cz - hd
  const z1 = z0 + d - 1
  const y0 = cy
  const y1 = cy + 3 // 4 blocks high interior

  // 1 to 5 openings into caves
  const openingCount = 1 + ((h >>> 8) % 5)
  const openings: DungeonOpening[] = []
  const usedSlots = new Set<string>()
  const addOpening = (side: 0 | 1 | 2 | 3, slot: number, idx: number) => {
    const tag = `${side}:${slot}`
    if (usedSlots.has(tag)) return false
    usedSlots.add(tag)
    const span = side === 0 || side === 2 ? w : d
    const width = span >= 7 && (idx & 1) === 0 ? 2 : 1
    const base = side === 0 || side === 2 ? x0 : z0
    const off =
      slot === 0
        ? base + Math.max(0, Math.floor((span - width) / 2))
        : slot === 1
          ? base + 1
          : base + Math.max(1, span - 1 - width)
    openings.push({
      side,
      offset: off,
      width,
      height: 2 + ((h2 >>> (idx + 2)) & 1),
    })
    return true
  }

  addOpening(primarySide, 0, 0)
  for (let i = 1; openings.length < openingCount && i < 12; i++) {
    const side = ((primarySide + i + ((h2 >>> i) & 3)) & 3) as 0 | 1 | 2 | 3
    const slot = i < 4 ? 0 : ((i - 3) % 2) + 1
    addOpening(side, slot, i)
  }

  // 1 or 2 chests against interior walls, away from openings and center cage
  const chestCount = 1 + ((h >>> 12) & 1)
  const candidates: DungeonChest[] = [
    { x: x0, y: y0, z: cz, facing: 1 },
    { x: x1, y: y0, z: cz, facing: 3 },
    { x: cx, y: y0, z: z0, facing: 2 },
    { x: cx, y: y0, z: z1, facing: 0 },
    { x: x0, y: y0, z: z0, facing: 2 },
    { x: x1, y: y0, z: z1, facing: 0 },
  ]
  const blocksOpening = (x: number, z: number) =>
    openings.some((o) => {
      if (o.side === 0) return z === z0 && x >= o.offset && x < o.offset + o.width
      if (o.side === 2) return z === z1 && x >= o.offset && x < o.offset + o.width
      if (o.side === 3) return x === x0 && z >= o.offset && z < o.offset + o.width
      return x === x1 && z >= o.offset && z < o.offset + o.width
    })

  const chests: DungeonChest[] = []
  const startIdx = (h >>> 14) % candidates.length
  for (let i = 0; i < candidates.length && chests.length < chestCount; i++) {
    const cand = candidates[(startIdx + i) % candidates.length]
    if (cand.x === cx && cand.z === cz) continue
    if (blocksOpening(cand.x, cand.z)) continue
    if (chests.some((c) => Math.abs(c.x - cand.x) + Math.abs(c.z - cand.z) <= 1)) continue
    chests.push(cand)
  }

  const spec: DungeonSpec = {
    cx,
    cy,
    cz,
    x0,
    x1,
    z0,
    z1,
    y0,
    y1,
    minX: x0 - 4,
    maxX: x1 + 4,
    minZ: z0 - 4,
    maxZ: z1 + 4,
    kindIndex: ((h >>> 16) % 3) as 0 | 1 | 2,
    chests,
    openings,
  }
  if (cellCache.size > 256) cellCache.clear()
  cellCache.set(key, spec)
  return spec
}

export function cageKind(meta: number): CageKind {
  return CAGE_KINDS[((meta % 3) + 3) % 3]
}

function isInOpening(d: DungeonSpec, x: number, y: number, z: number): boolean {
  for (let i = 0; i < d.openings.length; i++) {
    const o = d.openings[i]
    if (y < d.y0 || y >= d.y0 + o.height) continue
    if (o.side === 0 && z === d.z0 - 1 && x >= o.offset && x < o.offset + o.width) return true
    if (o.side === 2 && z === d.z1 + 1 && x >= o.offset && x < o.offset + o.width) return true
    if (o.side === 3 && x === d.x0 - 1 && z >= o.offset && z < o.offset + o.width) return true
    if (o.side === 1 && x === d.x1 + 1 && z >= o.offset && z < o.offset + o.width) return true
  }
  return false
}

/** Stamps any dungeon intersecting chunk `c` (deterministic, order-independent). */
export function applyDungeons(c: Chunk, seed: number): void {
  const gx = Math.floor(c.cx / 8)
  const gz = Math.floor(c.cz / 8)
  const d = dungeonForCell(seed, gx, gz)
  if (!d) return

  const wx0 = c.cx * 16
  const wz0 = c.cz * 16
  if (wx0 + 15 < d.minX || wx0 > d.maxX || wz0 + 15 < d.minZ || wz0 > d.maxZ) return

  const set = (x: number, y: number, z: number, id: number, m = 0) => {
    const i = x - wx0
    const k = z - wz0
    if ((i | k) >>> 4 || y < 1 || y >= 127) return
    const p = index(i, y, k)
    c.ids[p] = id
    c.meta[p] = m
  }

  // Room shell: floor (y0-1), walls (x0-1..x1+1, z0-1..z1+1), ceiling (y1+1), air interior
  const rx0 = Math.max(wx0, d.x0 - 1)
  const rx1 = Math.min(wx0 + 15, d.x1 + 1)
  const rz0 = Math.max(wz0, d.z0 - 1)
  const rz1 = Math.min(wz0 + 15, d.z1 + 1)

  for (let x = rx0; x <= rx1; x++) {
    for (let z = rz0; z <= rz1; z++) {
      const edge = x === d.x0 - 1 || x === d.x1 + 1 || z === d.z0 - 1 || z === d.z1 + 1
      const corner = (x === d.x0 - 1 || x === d.x1 + 1) && (z === d.z0 - 1 || z === d.z1 + 1)
      // Floor
      const floorMoss = hash(seed, x, z, 511) % 5 < 3
      set(x, d.y0 - 1, z, floorMoss ? B.mossy_cobblestone : B.cobblestone)
      // Ceiling
      const ceilMoss = hash(seed, x, z, 517) % 6 === 0
      set(x, d.y1 + 1, z, ceilMoss ? B.mossy_cobblestone : B.cobblestone)

      for (let y = d.y0; y <= d.y1; y++) {
        if (!edge) {
          set(x, y, z, 0)
        } else if (!corner && isInOpening(d, x, y, z)) {
          set(x, y, z, 0)
        } else {
          const wallMoss = hash(seed, x + y * 13, z - y * 7, 523) % 4 === 0
          set(x, y, z, wallMoss ? B.mossy_cobblestone : B.cobblestone)
        }
      }
    }
  }

  // Short rugged cave spurs outward from each opening so openings always meet open cave space
  for (let i = 0; i < d.openings.length; i++) {
    const o = d.openings[i]
    const dx = o.side === 1 ? 1 : o.side === 3 ? -1 : 0
    const dz = o.side === 2 ? 1 : o.side === 0 ? -1 : 0
    const startX = o.side === 1 ? d.x1 + 2 : o.side === 3 ? d.x0 - 2 : o.offset
    const startZ = o.side === 2 ? d.z1 + 2 : o.side === 0 ? d.z0 - 2 : o.offset
    for (let step = 0; step < 3; step++) {
      for (let u = 0; u < o.width; u++) {
        const tx = startX + dx * step + (dz !== 0 ? u : 0)
        const tz = startZ + dz * step + (dx !== 0 ? u : 0)
        for (let y = d.y0; y < d.y0 + o.height; y++) {
          const li = tx - wx0
          const lk = tz - wz0
          if ((li | lk) >>> 4 || y < 11 || y >= 120) continue
          const p = index(li, y, lk)
          if (c.ids[p] !== B.water && c.ids[p] !== B.lava) {
            c.ids[p] = 0
            c.meta[p] = 0
          }
        }
      }
    }
  }

  // Center cage block
  set(d.cx, d.cy, d.cz, B.cage, d.kindIndex)

  // Chests with dungeon flag bit set
  for (const ch of d.chests) {
    set(ch.x, ch.y, ch.z, B.chest, ch.facing | DUNGEON_CHEST_FLAG)
  }
}

/** Deterministic loot table for a dungeon chest. */
export function dungeonChestLoot(seed: number, x: number, y: number, z: number): Stack[] {
  const chest = slots(27)
  const rng = random(hash(seed, x, z, y ^ 577))
  const pickSlot = (): number => {
    for (let tries = 0; tries < 27; tries++) {
      const s = Math.floor(rng() * 27)
      if (!chest[s].id) return s
    }
    return chest.findIndex((s) => !s.id)
  }
  const put = (key: string, count: number) => {
    const id = I[key]
    if (!id || count <= 0) return
    const slot = pickSlot()
    if (slot >= 0) chest[slot] = stack(id, count)
  }

  const staples: readonly [string, number, number][] = [
    ['bread', 1, 3],
    ['iron_ingot', 1, 4],
    ['string', 2, 5],
    ['bucket', 1, 1],
    ['seeds', 2, 5],
    ['gunpowder', 1, 4],
  ]
  const extras: readonly [string, number, number][] = [
    ...staples,
    ['coal', 2, 6],
    ['wheat', 2, 5],
    ['bone', 1, 4],
    ['torch', 3, 6],
  ]

  // 2 guaranteed staples + 3..5 more useful rolls
  for (let i = 0; i < 2; i++) {
    const [k, lo, hi] = staples[Math.floor(rng() * staples.length)]
    put(k, lo + Math.floor(rng() * (hi - lo + 1)))
  }
  const rolls = 3 + Math.floor(rng() * 3)
  for (let i = 0; i < rolls; i++) {
    const [k, lo, hi] = extras[Math.floor(rng() * extras.length)]
    put(k, lo + Math.floor(rng() * (hi - lo + 1)))
  }
  if (rng() < 0.18) put('diamond', rng() < 0.35 ? 2 : 1)
  if (rng() < 0.14) put('golden_apple', 1)

  return chest
}

/** Find all dungeons whose center lies within `radius` blocks horizontally of (x, z). */
export function dungeonsNear(seed: number, x: number, z: number, radius: number): DungeonSpec[] {
  const gx0 = Math.floor((x - radius) / 128)
  const gx1 = Math.floor((x + radius) / 128)
  const gz0 = Math.floor((z - radius) / 128)
  const gz1 = Math.floor((z + radius) / 128)
  const out: DungeonSpec[] = []
  const r2 = radius * radius
  for (let gx = gx0; gx <= gx1; gx++) {
    for (let gz = gz0; gz <= gz1; gz++) {
      const d = dungeonForCell(seed, gx, gz)
      if (!d) continue
      const dx = d.cx + 0.5 - x
      const dz = d.cz + 0.5 - z
      if (dx * dx + dz * dz <= r2) out.push(d)
    }
  }
  return out
}

/** Nearest dungeon to (x, z), searching outward up to `maxRing` cells. */
export function nearestDungeon(seed: number, x: number, z: number, maxRing = 3): DungeonSpec | null {
  const gx0 = Math.floor(x / 128)
  const gz0 = Math.floor(z / 128)
  let best: DungeonSpec | null = null
  let bestD2 = Infinity
  for (let gx = gx0 - maxRing; gx <= gx0 + maxRing; gx++) {
    for (let gz = gz0 - maxRing; gz <= gz0 + maxRing; gz++) {
      const d = dungeonForCell(seed, gx, gz)
      if (!d) continue
      const dx = d.cx + 0.5 - x
      const dz = d.cz + 0.5 - z
      const d2 = dx * dx + dz * dz
      if (d2 < bestD2) {
        bestD2 = d2
        best = d
      }
    }
  }
  return best
}

function effectiveLight(world: World, x: number, y: number, z: number, daylight: number): number {
  const c = world.chunkAt(x, z)
  if (!c || y < 0 || y >= 128) return 15
  const i = index(x, y, z)
  return Math.max(c.light[i], c.sky[i] * daylight)
}

function cageLitByTorch(world: World, cx: number, cy: number, cz: number, daylight: number): boolean {
  const offsets: readonly [number, number, number][] = [
    [0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
  ]
  for (const [dx, dy, dz] of offsets) {
    const x = cx + dx
    const y = cy + dy
    const z = cz + dz
    if (!world.loaded(x, z)) continue
    if (world.get(x, y, z) === B.torch) return true
    const c = world.chunkAt(x, z)
    if (!c || y < 0 || y >= 128) continue
    const i = index(x, y, z)
    if (c.light[i] >= 8) return true
    if (dx === 0 && dy === 0 && dz === 0 && c.sky[i] * daylight > 7) return true
  }
  return false
}

export interface CageSpawner {
  countNear(kind: CageKind, at: Vec3, radius: number): number
  spawn(kind: CageKind, at: Vec3): boolean
}

/** Tick active cages within 16 blocks of the player. */
export function tickCages(
  world: World,
  seed: number,
  player: Vec3,
  daylight: number,
  timers: Map<string, number>,
  spawner: CageSpawner,
  rng: () => number,
): void {
  const near = dungeonsNear(seed, player.x, player.z, CAGE_RANGE)
  for (const d of near) {
    const center = { x: d.cx + 0.5, y: d.cy + 0.5, z: d.cz + 0.5 }
    const dist = Math.hypot(center.x - player.x, center.y - player.y, center.z - player.z)
    if (dist >= CAGE_RANGE) continue
    if (!world.loaded(d.cx, d.cz) || world.get(d.cx, d.cy, d.cz) !== B.cage) continue
    if (cageLitByTorch(world, d.cx, d.cy, d.cz, daylight)) continue

    const key = `${d.cx},${d.cy},${d.cz}`
    const left = (timers.get(key) ?? CAGE_MIN_TICKS) - 1
    if (left > 0) {
      timers.set(key, left)
      continue
    }
    timers.set(key, CAGE_MIN_TICKS + Math.floor(rng() * (CAGE_MAX_TICKS - CAGE_MIN_TICKS + 1)))

    const kind = cageKind(world.meta(d.cx, d.cy, d.cz))
    const existing = spawner.countNear(kind, center, 12)
    if (existing >= CAGE_MAX_NEAR) continue

    const want = Math.min(1 + Math.floor(rng() * 4), CAGE_MAX_NEAR - existing)
    let spawned = 0
    for (let tries = 0; tries < 20 && spawned < want; tries++) {
      const sx = d.cx + Math.floor(rng() * 9) - 4
      const sy = d.cy + Math.floor(rng() * 3) - 1
      const sz = d.cz + Math.floor(rng() * 9) - 4
      if (sx === d.cx && sy === d.cy && sz === d.cz) continue
      if (!world.loaded(sx, sz) || sy < 2 || sy > 124) continue
      if (SOLID[world.get(sx, sy, sz)] || !SOLID[world.get(sx, sy - 1, sz)]) continue
      if (kind !== 'cave_spider' && SOLID[world.get(sx, sy + 1, sz)]) continue
      if (effectiveLight(world, sx, sy, sz, daylight) > 7) continue
      if (spawner.spawn(kind, { x: sx + 0.5, y: sy, z: sz + 0.5 })) spawned++
    }
  }
}

export function cageBreakXp(rng: () => number = Math.random): number {
  return 15 + Math.floor(rng() * 29) // 15..43 XP
}
