import { B, SOLID } from './blocks'
import { Chunk, SEA, index } from './chunk'
import { terrain, type Biome } from './gen'
import { I, slots, stack, type Stack } from './items'
import { hash, random } from './noise'
import { VILLAGE_CHEST_FLAG, type VillageHouse, type VillagePlan } from './village'

interface Palette {
  post: number
  wall: number
  floor: number
  base: number
  roof: number
  roofCap: number
}

function paletteFor(biome: Biome): Palette {
  if (biome === 'desert') {
    return {
      post: B.sandstone,
      wall: B.sandstone,
      floor: B.sandstone,
      base: B.sandstone,
      roof: B.sandstone,
      roofCap: B.stone_slab,
    }
  }
  if (biome === 'savanna') {
    return {
      post: B.oak_log,
      wall: B.birch_planks,
      floor: B.oak_planks,
      base: B.cobblestone,
      roof: B.spruce_planks,
      roofCap: B.oak_slab,
    }
  }
  return {
    post: B.oak_log,
    wall: B.oak_planks,
    floor: B.oak_planks,
    base: B.cobblestone,
    roof: B.spruce_planks,
    roofCap: B.oak_slab,
  }
}

export function stampVillage(c: Chunk, seed: number, v: VillagePlan): void {
  const wx0 = c.cx * 16
  const wz0 = c.cz * 16
  const pal = paletteFor(v.biome)

  const inChunk = (x: number, z: number) => ((x - wx0) | (z - wz0)) >>> 4 === 0
  const set = (x: number, y: number, z: number, id: number, m = 0) => {
    const i = x - wx0
    const k = z - wz0
    if ((i | k) >>> 4 || y < 1 || y >= 127) return
    const p = index(i, y, k)
    c.ids[p] = id
    c.meta[p] = m
    if (SOLID[id] && y + 1 > c.height[k * 16 + i]) c.height[k * 16 + i] = y + 1
  }
  const fillDown = (x: number, fromY: number, z: number, id: number) => {
    if (!inChunk(x, z)) return
    const i = x - wx0
    const k = z - wz0
    for (let y = fromY; y >= Math.max(2, fromY - 12); y--) {
      const p = index(i, y, k)
      const cur = c.ids[p]
      if (cur && SOLID[cur] && cur !== B.oak_leaves && cur !== B.birch_leaves && cur !== B.spruce_leaves) break
      c.ids[p] = id
      c.meta[p] = 0
    }
  }
  const clearUp = (x: number, fromY: number, toY: number, z: number) => {
    if (!inChunk(x, z)) return
    const i = x - wx0
    const k = z - wz0
    for (let y = fromY; y <= Math.min(126, toY); y++) {
      const p = index(i, y, k)
      c.ids[p] = 0
      c.meta[p] = 0
    }
  }

  // 1. Gravel ways following the ground
  const layRoad = (x0: number, z0: number, x1: number, z1: number) => {
    const rx0 = Math.max(wx0, x0)
    const rx1 = Math.min(wx0 + 15, x1)
    const rz0 = Math.max(wz0, z0)
    const rz1 = Math.min(wz0 + 15, z1)
    for (let x = rx0; x <= rx1; x++) {
      for (let z = rz0; z <= rz1; z++) {
        const h = terrain(seed, x, z).height
        if (h <= SEA) continue
        set(x, h, z, B.gravel)
        fillDown(x, h - 1, z, B.dirt)
        clearUp(x, h + 1, h + 4, z)
      }
    }
  }
  layRoad(v.cx - 1, v.cz - v.armN, v.cx + 1, v.cz + v.armS)
  layRoad(v.cx - v.armW, v.cz - 1, v.cx + v.armE, v.cz + 1)

  // 2. Center well
  const wy = v.wellY
  for (let x = v.cx - 1; x <= v.cx + 2; x++) {
    for (let z = v.cz - 1; z <= v.cz + 2; z++) {
      if (!inChunk(x, z)) continue
      const inner = x >= v.cx && x <= v.cx + 1 && z >= v.cz && z <= v.cz + 1
      const corner = (x === v.cx - 1 || x === v.cx + 2) && (z === v.cz - 1 || z === v.cz + 2)
      clearUp(x, wy + 1, wy + 6, z)
      if (inner) {
        for (let y = wy - 4; y <= wy; y++) set(x, y, z, y === wy - 4 ? pal.base : B.water)
      } else {
        set(x, wy, z, pal.base)
        set(x, wy + 1, z, pal.base)
        fillDown(x, wy - 1, z, pal.base)
        if (corner) {
          set(x, wy + 2, z, pal.post)
          set(x, wy + 3, z, pal.post)
        }
      }
      set(x, wy + 4, z, pal.roofCap)
    }
  }
  set(v.cx - 1, wy + 2, v.cz, B.torch)
  set(v.cx + 2, wy + 2, v.cz + 1, B.torch)

  // 3. Two wheat fields with water
  for (const f of v.fields) {
    if (wx0 + 15 < f.x0 || wx0 > f.x0 + f.w || wz0 + 15 < f.z0 || wz0 > f.z0 + f.d) continue
    const midZ = f.z0 + (f.d >> 1)
    for (let x = f.x0; x < f.x0 + f.w; x++) {
      for (let z = f.z0; z < f.z0 + f.d; z++) {
        if (!inChunk(x, z)) continue
        const rim = x === f.x0 || x === f.x0 + f.w - 1 || z === f.z0 || z === f.z0 + f.d - 1
        clearUp(x, f.floorY + 1, f.floorY + 5, z)
        fillDown(x, f.floorY - 1, z, pal.base)
        if (rim) {
          set(x, f.floorY, z, pal.post)
        } else if (z === midZ) {
          set(x, f.floorY, z, B.water)
        } else {
          set(x, f.floorY, z, B.farmland, 7)
          set(x, f.floorY + 1, z, B.wheat, 6 + (hash(seed, x, z, 743) & 1))
        }
      }
    }
  }

  // 4. Lamp posts
  for (const l of v.lamps) {
    if (!inChunk(l.x, l.z)) continue
    const ly = Math.max(SEA + 2, terrain(seed, l.x, l.z).height)
    clearUp(l.x, ly + 1, ly + 5, l.z)
    fillDown(l.x, ly, l.z, pal.base)
    set(l.x, ly + 1, l.z, pal.post)
    set(l.x, ly + 2, l.z, pal.post)
    set(l.x, ly + 3, l.z, pal.post)
    set(l.x, ly + 4, l.z, B.lamp)
  }

  // 5. Houses
  for (const hs of v.houses) {
    if (wx0 + 15 < hs.x0 - 1 || wx0 > hs.x0 + hs.w + 1 || wz0 + 15 < hs.z0 - 1 || wz0 > hs.z0 + hs.d + 1) continue
    stampHouse(hs, pal, set, fillDown, clearUp, inChunk, v.biome)
  }
}

function stampHouse(
  hs: VillageHouse,
  pal: Palette,
  set: (x: number, y: number, z: number, id: number, m?: number) => void,
  fillDown: (x: number, fromY: number, z: number, id: number) => void,
  clearUp: (x: number, fromY: number, toY: number, z: number) => void,
  inChunk: (x: number, z: number) => boolean,
  biome: Biome,
): void {
  const { x0, z0, w, d, floorY, facing, door } = hs
  const wallH = hs.kind === 'library' ? 4 : 3
  const roofTop = floorY + wallH + (biome === 'desert' ? 1 : 2)

  for (let x = x0; x < x0 + w; x++) {
    for (let z = z0; z < z0 + d; z++) {
      if (!inChunk(x, z)) continue
      clearUp(x, floorY, roofTop + 3, z)
      set(x, floorY - 1, z, hs.kind === 'smithy' ? pal.base : pal.floor)
      fillDown(x, floorY - 2, z, pal.base)

      const edgeX = x === x0 || x === x0 + w - 1
      const edgeZ = z === z0 || z === z0 + d - 1
      const corner = edgeX && edgeZ
      const wall = edgeX || edgeZ

      if (wall) {
        for (let y = 0; y < wallH; y++) {
          const isWin =
            y === 1 &&
            !corner &&
            (x !== door.x || z !== door.z) &&
            ((edgeZ && x === x0 + (w >> 1)) || (edgeX && z === z0 + (d >> 1)))
          const id = corner ? pal.post : isWin ? B.glass : hs.kind === 'smithy' && y === 0 ? pal.base : pal.wall
          set(x, floorY + y, z, id)
        }
      }

      if (biome === 'desert') {
        set(x, floorY + wallH, z, pal.roof)
        if (wall && ((x + z) & 1) === 0) set(x, floorY + wallH + 1, z, pal.roofCap)
      } else {
        const inset = Math.min(x - x0, x0 + w - 1 - x, z - z0, z0 + d - 1 - z)
        set(x, floorY + wallH, z, pal.roof)
        if (inset >= 1) set(x, floorY + wallH + 1, z, pal.roof)
        if (hs.kind === 'terrace' && inset >= 2) set(x, floorY + wallH + 2, z, pal.roofCap)
      }
    }
  }

  const outX = door.x + (facing === 1 ? 1 : facing === 3 ? -1 : 0)
  const outZ = door.z + (facing === 2 ? 1 : facing === 0 ? -1 : 0)
  clearUp(outX, floorY, floorY + 3, outZ)
  set(outX, floorY - 1, outZ, pal.base)
  fillDown(outX, floorY - 2, outZ, pal.base)

  set(door.x, floorY, door.z, B.oak_door, facing)
  set(door.x, floorY + 1, door.z, B.oak_door, facing | 4)

  const sideX = facing === 0 || facing === 2 ? 1 : 0
  const sideZ = facing === 1 || facing === 3 ? 1 : 0
  const torchMeta = facing === 0 ? 3 : facing === 1 ? 4 : facing === 2 ? 1 : 2
  set(outX + sideX, floorY + 1, outZ + sideZ, B.torch, torchMeta)
  if (hs.kind === 'terrace') {
    const wool = [B.red_wool, B.yellow_wool, B.blue_wool][(x0 + z0) & 3] ?? B.red_wool
    for (let u = -1; u <= 1; u++) set(outX + sideX * u, floorY + 2, outZ + sideZ * u, wool)
  }

  const ix0 = x0 + 1
  const ix1 = x0 + w - 2
  const iz0 = z0 + 1
  const iz1 = z0 + d - 2
  const backX = facing === 1 ? ix0 : ix1
  const backZ = facing === 2 ? iz0 : iz1

  if (facing === 0 || facing === 2) {
    set(ix1, floorY, backZ, B.bed, 3)
    set(ix1 - 1, floorY, backZ, B.bed, 3 | 4)
  } else {
    set(backX, floorY, iz1, B.bed, 0)
    set(backX, floorY, iz1 - 1, B.bed, 0 | 4)
  }

  const wx = facing === 0 || facing === 2 ? ix0 : backX
  const wz = facing === 0 || facing === 2 ? backZ : iz0
  const workBlock = hs.kind === 'smithy' || hs.kind === 'terrace' ? B.furnace : B.crafting_table
  set(wx, floorY, wz, workBlock, (facing + 2) & 3)
  set(wx, floorY + 1, wz, B.torch, 0)

  if (hs.kind === 'smithy') {
    const sx = facing === 0 || facing === 2 ? ix0 : facing === 1 ? ix0 + 1 : ix1 - 1
    const sz = facing === 0 ? iz1 - 1 : facing === 2 ? iz0 + 1 : iz0
    set(sx, floorY, sz, B.furnace, (facing + 2) & 3)
  }

  if (hs.kind === 'library') {
    if (facing === 0 || facing === 2) {
      for (let x = ix0; x <= ix1; x++) set(x, floorY + 2, backZ, B.bookshelf)
    } else {
      for (let z = iz0; z <= iz1; z++) set(backX, floorY + 2, z, B.bookshelf)
    }
  }

  if (hs.chest) {
    set(hs.chest.x, hs.chest.y, hs.chest.z, B.chest, hs.chest.facing | VILLAGE_CHEST_FLAG)
  }
}

export function villageChestLoot(seed: number, x: number, y: number, z: number): Stack[] {
  const chest = slots(27)
  const rng = random(hash(seed, x, z, y ^ 787))
  const pickSlot = () => {
    for (let t = 0; t < 27; t++) {
      const s = Math.floor(rng() * 27)
      if (!chest[s].id) return s
    }
    return chest.findIndex((s) => !s.id)
  }
  const put = (key: string, count: number) => {
    const id = I[key]
    if (!id || count <= 0) return
    const s = pickSlot()
    if (s >= 0) chest[s] = stack(id, count)
  }
  const pool: readonly [string, number, number][] = [
    ['bread', 1, 4],
    ['apple', 1, 3],
    ['wheat', 2, 6],
    ['seeds', 2, 5],
    ['oak_planks', 4, 10],
    ['coal', 2, 5],
    ['iron_ingot', 1, 3],
    ['torch', 2, 6],
    ['white_wool', 1, 3],
  ]
  const rolls = 4 + Math.floor(rng() * 3)
  for (let i = 0; i < rolls; i++) {
    const [k, lo, hi] = pool[Math.floor(rng() * pool.length)]
    put(k, lo + Math.floor(rng() * (hi - lo + 1)))
  }
  if (rng() < 0.25) put('stone_pickaxe', 1)
  return chest
}
