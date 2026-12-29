import { Chunk, SEA, type Vec3 } from './chunk'
import { findSpawn, terrain, type Biome } from './gen'
import { hash } from './noise'
import { VILLAGER_TRADES, type VillagerTrade } from './swaps'
import { stampVillage, villageChestLoot } from './villageBuild'

export { villageChestLoot }

export const VILLAGE_CHEST_FLAG = 8
export const MAX_VILLAGERS_PER_VILLAGE = 10

const VILLAGE_BIOMES = new Set<Biome>(['plains', 'savanna', 'desert'])

export type HouseKind = 'cottage' | 'longhouse' | 'smithy' | 'library' | 'terrace'

export interface VillageHouse {
  kind: HouseKind
  x0: number
  z0: number
  w: number
  d: number
  floorY: number
  facing: 0 | 1 | 2 | 3 // 0: door on -Z, 1: +X, 2: +Z, 3: -X
  door: Vec3
  home: Vec3
  chest?: { x: number; y: number; z: number; facing: number }
}

export interface VillageField {
  x0: number
  z0: number
  w: number
  d: number
  floorY: number
}

export interface VillageVillagerSlot {
  trade: VillagerTrade
  home: Vec3
  door: Vec3
}

export interface VillagePlan {
  key: string
  cx: number
  cz: number
  biome: Biome
  wellY: number
  armN: number
  armS: number
  armE: number
  armW: number
  houses: VillageHouse[]
  fields: VillageField[]
  lamps: { x: number; z: number }[]
  villagers: VillageVillagerSlot[]
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

const HOUSE_SIZES: Record<HouseKind, [number, number]> = {
  cottage: [5, 5],
  longhouse: [7, 5],
  smithy: [7, 6],
  library: [6, 6],
  terrace: [5, 6],
}

const HOUSE_KINDS: readonly HouseKind[] = ['cottage', 'longhouse', 'smithy', 'library', 'terrace']

function evaluateSite(seed: number, x: number, z: number, maxSlope: number): { biome: Biome; slope: number; h: number } | null {
  const center = terrain(seed, x, z)
  if (!VILLAGE_BIOMES.has(center.biome) || center.height <= SEA + 1) return null
  let minH = center.height
  let maxH = center.height
  let bad = 0
  for (let dx = -18; dx <= 18; dx += 9) {
    for (let dz = -18; dz <= 18; dz += 9) {
      if (dx === 0 && dz === 0) continue
      const t = terrain(seed, x + dx, z + dz)
      if (t.height <= SEA + 1) return null
      if (!VILLAGE_BIOMES.has(t.biome)) bad++
      if (t.height < minH) minH = t.height
      if (t.height > maxH) maxH = t.height
    }
  }
  if (bad > 10 || maxH - minH > maxSlope) return null
  return { biome: center.biome, slope: maxH - minH, h: center.height }
}

function buildPlan(seed: number, cx: number, cz: number, biome: Biome): VillagePlan {
  const h = hash(seed, cx, cz, 701)
  const wellY = Math.max(SEA + 2, terrain(seed, cx, cz).height)
  const armN = 20 + (h % 6)
  const armS = 20 + ((h >>> 4) % 6)
  const armE = 20 + ((h >>> 8) % 6)
  const armW = 20 + ((h >>> 12) % 6)

  const used: { x0: number; z0: number; x1: number; z1: number }[] = [
    { x0: cx - 3, z0: cz - 3, x1: cx + 4, z1: cz + 4 },
    { x0: cx - 1, z0: cz - armN, x1: cx + 1, z1: cz + armS },
    { x0: cx - armW, z0: cz - 1, x1: cx + armE, z1: cz + 1 },
  ]
  const overlaps = (x0: number, z0: number, x1: number, z1: number, pad = 1) =>
    used.some((u) => !(x1 + pad < u.x0 || x0 - pad > u.x1 || z1 + pad < u.z0 || z0 - pad > u.z1))

  const fields: VillageField[] = []
  const fieldSlots: [number, number][] = [
    [cx + 4, cz - 10],
    [cx - 11, cz + 4],
    [cx + 4, cz + 4],
    [cx - 11, cz - 10],
  ]
  const fStart = (h >>> 16) % 4
  for (let i = 0; i < 4 && fields.length < 2; i++) {
    const [fx, fz] = fieldSlots[(fStart + i) % 4]
    if (overlaps(fx, fz, fx + 6, fz + 4, 1)) continue
    const fy = Math.max(SEA + 2, terrain(seed, fx + 3, fz + 2).height)
    fields.push({ x0: fx, z0: fz, w: 7, d: 5, floorY: fy })
    used.push({ x0: fx, z0: fz, x1: fx + 6, z1: fz + 4 })
  }

  const targetHouses = 5 + ((h >>> 18) % 5) // 5..9
  const houses: VillageHouse[] = []
  const slotsDef: [number, number, 0 | 1 | 2 | 3][] = [
    [cx + 12, cz + 3, 0],
    [cx - 17, cz - 9, 2],
    [cx + 3, cz - 18, 3],
    [cx - 10, cz + 12, 1],
    [cx - 18, cz + 3, 0],
    [cx + 12, cz - 9, 2],
    [cx + 3, cz + 12, 3],
    [cx - 10, cz - 18, 1],
    [cx + 20, cz + 3, 0],
    [cx - 25, cz - 9, 2],
    [cx + 3, cz - 26, 3],
    [cx - 10, cz + 20, 1],
    [cx - 25, cz + 3, 0],
    [cx + 20, cz - 9, 2],
    [cx + 3, cz + 20, 3],
    [cx - 10, cz - 26, 1],
  ]

  for (let i = 0; i < slotsDef.length && houses.length < targetHouses; i++) {
    const idx = houses.length
    const kind =
      idx < 4
        ? HOUSE_KINDS[(idx + ((h >>> 2) % HOUSE_KINDS.length)) % HOUSE_KINDS.length]
        : HOUSE_KINDS[hash(seed, cx + i, cz - i, 709) % HOUSE_KINDS.length]
    const [bw, bd] = HOUSE_SIZES[kind]
    const [sx, sz, facing] = slotsDef[i]
    const w = facing === 1 || facing === 3 ? bd : bw
    const d = facing === 1 || facing === 3 ? bw : bd
    const x0 = facing === 1 ? cx - 3 - w : facing === 3 ? cx + 3 : sx
    const z0 = facing === 2 ? cz - 3 - d : facing === 0 ? cz + 3 : sz
    if (overlaps(x0, z0, x0 + w - 1, z0 + d - 1, 1)) continue

    const doorX = facing === 1 ? x0 + w - 1 : facing === 3 ? x0 : x0 + (w >> 1)
    const doorZ = facing === 0 ? z0 : facing === 2 ? z0 + d - 1 : z0 + (d >> 1)
    const outX = doorX + (facing === 1 ? 1 : facing === 3 ? -1 : 0)
    const outZ = doorZ + (facing === 2 ? 1 : facing === 0 ? -1 : 0)
    const inX = doorX - (facing === 1 ? 1 : facing === 3 ? -1 : 0)
    const inZ = doorZ - (facing === 2 ? 1 : facing === 0 ? -1 : 0)
    const floorY = Math.max(SEA + 2, terrain(seed, outX, outZ).height + 1)

    const ix0 = x0 + 1
    const ix1 = x0 + w - 2
    const iz0 = z0 + 1
    const iz1 = z0 + d - 2
    const hasChest = kind === 'smithy' || kind === 'longhouse' || (kind === 'library' && (hash(seed, x0, z0, 719) & 1) === 0)
    const chestX = facing === 0 || facing === 2 ? ix0 : facing === 1 ? ix1 : ix0
    const chestZ = facing === 0 ? iz0 : facing === 2 ? iz1 : iz0
    const chest = hasChest ? { x: chestX, y: floorY, z: chestZ, facing: (facing + 2) & 3 } : undefined

    houses.push({
      kind,
      x0,
      z0,
      w,
      d,
      floorY,
      facing,
      door: { x: doorX, y: floorY, z: doorZ },
      home: { x: inX + 0.5, y: floorY, z: inZ + 0.5 },
      chest,
    })
    used.push({ x0, z0, x1: x0 + w - 1, z1: z0 + d - 1 })
  }

  const lamps = [
    { x: cx + 2, z: cz - 10 },
    { x: cx - 2, z: cz + 10 },
    { x: cx + 10, z: cz + 2 },
    { x: cx - 10, z: cz - 2 },
  ]

  const villagers: VillageVillagerSlot[] = []
  const vCount = Math.min(MAX_VILLAGERS_PER_VILLAGE, houses.length)
  for (let i = 0; i < vCount; i++) {
    const hs = houses[i]
    const trade: VillagerTrade =
      hs.kind === 'smithy'
        ? 'smith'
        : hs.kind === 'library'
          ? 'librarian'
          : VILLAGER_TRADES[i % VILLAGER_TRADES.length]
    villagers.push({ trade, home: hs.home, door: hs.door })
  }
  if (villagers.length >= 4) {
    for (let t = 0; t < VILLAGER_TRADES.length; t++) {
      const tr = VILLAGER_TRADES[t]
      if (!villagers.some((v) => v.trade === tr)) {
        const swapIdx = villagers.findIndex((v) => villagers.filter((o) => o.trade === v.trade).length > 1)
        if (swapIdx >= 0) villagers[swapIdx].trade = tr
      }
    }
  }

  let minX = cx - armW - 2
  let maxX = cx + armE + 2
  let minZ = cz - armN - 2
  let maxZ = cz + armS + 2
  for (const hs of houses) {
    if (hs.x0 - 2 < minX) minX = hs.x0 - 2
    if (hs.x0 + hs.w + 2 > maxX) maxX = hs.x0 + hs.w + 2
    if (hs.z0 - 2 < minZ) minZ = hs.z0 - 2
    if (hs.z0 + hs.d + 2 > maxZ) maxZ = hs.z0 + hs.d + 2
  }

  return {
    key: `${seed}:${cx}:${cz}`,
    cx,
    cz,
    biome,
    wellY,
    armN,
    armS,
    armE,
    armW,
    houses,
    fields,
    lamps,
    villagers,
    minX,
    maxX,
    minZ,
    maxZ,
  }
}

const starterCache = new Map<number, VillagePlan | null>()
const cellCache = new Map<string, VillagePlan | null>()

/** Guaranteed village 40..80 blocks from spawn when land allows (best within 200 blocks, else null). */
export function starterVillage(seed: number): VillagePlan | null {
  if (starterCache.has(seed)) return starterCache.get(seed)!

  const sp = findSpawn(seed)
  const sx = Math.round(sp.x)
  const sz = Math.round(sp.z)

  let best: { x: number; z: number; biome: Biome; score: number } | null = null

  for (const r of [54, 64, 74]) {
    for (let a = 0; a < 16; a++) {
      const ang = (a / 16) * Math.PI * 2
      const x = Math.round(sx + Math.sin(ang) * r)
      const z = Math.round(sz - Math.cos(ang) * r)
      const site = evaluateSite(seed, x, z, 10)
      if (!site) continue
      const northBonus = z < sz ? -1.5 : 0
      const score = site.slope * 2 + Math.abs(r - 60) * 0.08 + northBonus
      if (!best || score < best.score) best = { x, z, biome: site.biome, score }
    }
  }

  if (!best) {
    for (let r = 84; r <= 196; r += 14) {
      for (let a = 0; a < 24; a++) {
        const ang = (a / 24) * Math.PI * 2
        const x = Math.round(sx + Math.sin(ang) * r)
        const z = Math.round(sz - Math.cos(ang) * r)
        const site = evaluateSite(seed, x, z, 11)
        if (!site) continue
        const score = r * 0.25 + site.slope * 2.5
        if (!best || score < best.score) best = { x, z, biome: site.biome, score }
      }
      if (best && r >= 126) break
    }
  }

  const plan = best ? buildPlan(seed, best.x, best.z, best.biome) : null
  if (starterCache.size > 16) starterCache.clear()
  starterCache.set(seed, plan)
  return plan
}

/** Deterministic grid village for a 24x24 chunk cell (384x384 blocks). */
export function villageForCell(seed: number, gx: number, gz: number): VillagePlan | null {
  const key = `${seed}:${gx}:${gz}`
  if (cellCache.has(key)) return cellCache.get(key)!

  const starter = starterVillage(seed)
  let plan: VillagePlan | null = null
  for (let attempt = 0; attempt < 6; attempt++) {
    const h = hash(seed, gx * 17 + attempt, gz * 31 - attempt, 733)
    const cx = gx * 384 + 56 + (h % 272)
    const cz = gz * 384 + 56 + ((h >>> 10) % 272)
    if (starter && Math.hypot(cx - starter.cx, cz - starter.cz) < 115) continue
    const site = evaluateSite(seed, cx, cz, 10)
    if (site) {
      plan = buildPlan(seed, cx, cz, site.biome)
      break
    }
  }

  if (cellCache.size > 256) cellCache.clear()
  cellCache.set(key, plan)
  return plan
}

/** Returns any villages whose bounds overlap chunk (cx, cz). */
export function villagesForChunk(seed: number, cx: number, cz: number): VillagePlan[] {
  const wx0 = cx * 16
  const wz0 = cz * 16
  const out: VillagePlan[] = []
  const hit = (v: VillagePlan | null) => {
    if (!v) return
    if (wx0 + 15 < v.minX || wx0 > v.maxX || wz0 + 15 < v.minZ || wz0 > v.maxZ) return
    out.push(v)
  }
  hit(starterVillage(seed))
  hit(villageForCell(seed, Math.floor(cx / 24), Math.floor(cz / 24)))
  return out
}

/** Villages within `radius` blocks of (x, z), for villager spawning and AI. */
export function villagesNear(seed: number, x: number, z: number, radius: number): VillagePlan[] {
  const out: VillagePlan[] = []
  const seen = new Set<string>()
  const check = (v: VillagePlan | null) => {
    if (!v || seen.has(v.key)) return
    if (Math.hypot(v.cx - x, v.cz - z) <= radius) {
      seen.add(v.key)
      out.push(v)
    }
  }
  check(starterVillage(seed))
  const gx0 = Math.floor((x - radius) / 384)
  const gx1 = Math.floor((x + radius) / 384)
  const gz0 = Math.floor((z - radius) / 384)
  const gz1 = Math.floor((z + radius) / 384)
  for (let gx = gx0; gx <= gx1; gx++) {
    for (let gz = gz0; gz <= gz1; gz++) check(villageForCell(seed, gx, gz))
  }
  return out
}

/** Trees and cacti stay this far from anything a village has built, so doors are free and houses can be seen. */
const PLANT_GAP = 3

/** Tells where nothing tall may grow in and around chunk (cx, cz), or null when no village is near. */
export function keptClear(seed: number, cx: number, cz: number): ((x: number, z: number) => boolean) | null {
  const list = villagesNear(seed, cx * 16 + 8, cz * 16 + 8, 112)
  if (!list.length) return null
  const boxes: [number, number, number, number][] = []
  const box = (x0: number, z0: number, x1: number, z1: number) =>
    boxes.push([x0 - PLANT_GAP, z0 - PLANT_GAP, x1 + PLANT_GAP, z1 + PLANT_GAP])
  for (const v of list) {
    box(v.cx - 1, v.cz - v.armN, v.cx + 2, v.cz + v.armS)
    box(v.cx - v.armW, v.cz - 1, v.cx + v.armE, v.cz + 2)
    for (const h of v.houses) box(h.x0, h.z0, h.x0 + h.w - 1, h.z0 + h.d - 1)
    for (const f of v.fields) box(f.x0, f.z0, f.x0 + f.w - 1, f.z0 + f.d - 1)
    for (const l of v.lamps) box(l.x, l.z, l.x, l.z)
  }
  return (x, z) => boxes.some((b) => x >= b[0] && z >= b[1] && x <= b[2] && z <= b[3])
}

/** Stamps any village intersecting chunk `c` (v2 worlds only, deterministic & order-independent). */
export function applyVillages(c: Chunk, seed: number): void {
  const list = villagesForChunk(seed, c.cx, c.cz)
  for (let i = 0; i < list.length; i++) stampVillage(c, seed, list[i])
}
