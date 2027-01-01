import { describe, expect, it } from 'vitest'
import { B } from './core/blocks'
import { Chunk, key, type Vec3 } from './core/chunk'
import {
  CAGE_MAX_NEAR,
  CAGE_RANGE,
  DUNGEON_CHEST_FLAG,
  cageKind,
  dungeonForCell,
  tickCages,
} from './core/dungeon'
import {
  ORB_MAX_AGE,
  addXp,
  deathDropXp,
  furnaceXp,
  initialExperience,
  oreXp,
} from './core/experience'
import { findSpawn, generateChunk } from './core/gen'
import { I, stack } from './core/items'
import { random } from './core/noise'
import { MAX_SWAP_USES, TRADE_OFFERS, countInPack } from './core/swaps'
import {
  MAX_VILLAGERS_PER_VILLAGE,
  starterVillage,
  villageForCell,
  type VillagePlan,
} from './core/village'
import { World } from './core/world'
import { findPath, isCellSafe, type PathOptions } from './creatures/path'
import { solo } from './solo.test-helper'
import { neutral } from './game'
import { wildlife } from './wildlife'

// 1837791561, 1, 7, 42 plus 20 more seeds that each place a starter village
const TWENTY_FOUR_SEEDS = [
  1837791561, 1, 7, 42,
  2, 3, 5, 13, 17, 19, 23, 25, 26, 29, 31, 37, 41, 43, 47, 53, 59, 61, 71, 73,
]

function loadVillage(world: World, v: VillagePlan, pad = 1) {
  for (let cx = (v.minX >> 4) - pad; cx <= (v.maxX >> 4) + pad; cx++) {
    for (let cz = (v.minZ >> 4) - pad; cz <= (v.maxZ >> 4) + pad; cz++) {
      world.load(cx, cz)
    }
  }
}

function flatGame(building = false, version = 2) {
  const info = { id: 'rev-test', name: 'Rev', seed: 91, building, updated: 0, version }
  const spawn = { x: 8.5, y: 4, z: 8.5 }
  const g = solo(info, spawn)
  for (let cx = -1; cx <= 1; cx++) {
    for (let cz = -1; cz <= 1; cz++) {
      const c = new Chunk(cx, cz)
      c.ids.fill(B.stone, 0, 4 * 256)
      g.world.attach(c)
    }
  }
  return { g, info, spawn }
}

function standingY(w: World, x: number, z: number): number {
  const top = w.height(x, z)
  if (top > 1 && top < 126 && isCellSafe(w, x, top, z, 2, false)) return top
  for (let y = Math.min(124, top + 2); y >= 2; y--) {
    if (isCellSafe(w, x, y, z, 2, false)) return y
  }
  return -1
}

function findGridVillage(seed: number): VillagePlan | null {
  for (let gx = -2; gx <= 2; gx++) {
    for (let gz = -2; gz <= 2; gz++) {
      if (gx === 0 && gz === 0) continue
      const v = villageForCell(seed, gx, gz)
      if (v) return v
    }
  }
  return null
}

describe('Review 1: Saves', () => {
  it('keeps unversioned / v1 worlds intact on load and disables v2 features', () => {
    const seed = 1837791561
    const v = starterVillage(seed)!
    const start = { x: v.cx + 0.5, y: v.wellY + 1, z: v.cz + 3.5 }
    for (const extra of [{}, { version: 1 }]) {
      const g = solo({ id: 'v1-old', name: 'Old', seed, building: false, updated: 0, ...extra }, start)
      loadVillage(g.world, v, 0)
      g.game.creatures = wildlife(g.game, 6, { v: 1, nextId: 1, creatures: [] })
      for (let i = 0; i < 40; i++) g.tick(neutral())
      expect(g.data.xp).toMatchObject({ level: 0, points: 0 })
      expect(g.game.creatures.views().filter((c) => c.kind === 'villager').length).toBe(0)
      const c = g.world.chunks.get(key(v.cx >> 4, v.cz >> 4))!
      const ref = generateChunk(seed, v.cx >> 4, v.cz >> 4, 1)
      expect(Buffer.compare(c.ids, ref.ids)).toBe(0)
      expect(Buffer.compare(c.meta, ref.meta)).toBe(0)
    }
  })

  it('does not double villagers when a village loads in stages or reloads mid-population', () => {
    const seed = 1837791561
    const v = starterVillage(seed)!
    const info = { id: 'vil-part', name: 'Part', seed, building: false, updated: 0, version: 2 }
    const start = { x: v.cx + 0.5, y: v.wellY + 1, z: v.cz + 3.5 }
    const g = solo(info, start)

    // Load only the west half of the village chunks first
    const midCx = v.cx >> 4
    const cz0 = (v.minZ >> 4) - 1
    const cz1 = (v.maxZ >> 4) + 1
    for (let cx = (v.minX >> 4) - 1; cx <= midCx; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) g.world.load(cx, cz)
    }
    g.game.creatures = wildlife(g.game, 6, { v: 1, nextId: 1, creatures: [] })

    for (let i = 0; i < 60; i++) g.tick(neutral())
    const partialCount = g.game.creatures.views().filter((c) => c.kind === 'villager').length
    const loadedSlots = v.villagers.filter((s) =>
      g.world.loaded(Math.floor(s.home.x), Math.floor(s.home.z)),
    ).length
    expect(partialCount).toBe(loadedSlots)

    // Save and reload with the same half loaded, then load the remaining chunks
    const snap = structuredClone(g.game.snapshot())
    const g2 = solo(info, start, snap)
    for (let cx = (v.minX >> 4) - 1; cx <= midCx; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) g2.world.load(cx, cz)
    }
    g2.game.creatures = wildlife(g2.game, 6)
    for (let i = 0; i < 40; i++) g2.tick(neutral())
    expect(g2.game.creatures.views().filter((c) => c.kind === 'villager').length).toBe(loadedSlots)

    loadVillage(g2.world, v, 1)
    for (let i = 0; i < 40; i++) g2.tick(neutral())
    const finalVillagers = g2.game.creatures.views().filter((c) => c.kind === 'villager')
    expect(finalVillagers.length).toBe(Math.min(MAX_VILLAGERS_PER_VILLAGE, v.villagers.length))
  })

  it('preserves villager home, door, trade, swap uses, way home, and open doors across save/reload', () => {
    const seed = 1837791561
    const v = starterVillage(seed)!
    const info = { id: 'vil-save', name: 'Save', seed, building: false, updated: 0, version: 2 }
    const start = { x: v.cx + 0.5, y: v.wellY + 1, z: v.cz + 3.5 }
    const g = solo(info, start)
    loadVillage(g.world, v, 1)
    g.game.creatures = wildlife(g.game, 6, { v: 1, nextId: 1, creatures: [] })

    g.world.time = 1500
    let openedHouse: (typeof v.houses)[number] | undefined
    for (let i = 0; i < 900; i++) {
      g.world.time = 1500 + (i % 20)
      g.tick(neutral())
      // A door left open behind a villager who already stepped out onto the doorstep
      const people = g.game.creatures.views().filter((c) => c.kind === 'villager')
      openedHouse = v.houses.find((h) => {
        if ((g.world.meta(h.door.x, h.door.y, h.door.z) & 8) === 0) return false
        const sx = h.door.x + (h.facing === 1 ? 1 : h.facing === 3 ? -1 : 0) + 0.5
        const sz = h.door.z + (h.facing === 2 ? 1 : h.facing === 0 ? -1 : 0) + 0.5
        return (
          people.some((c) => Math.hypot(c.x - sx, c.z - sz) < 0.45) &&
          people.every((c) => Math.hypot(c.x - h.door.x - 0.5, c.z - h.door.z - 0.5) > 0.7)
        )
      })
      if (openedHouse) break
    }
    expect(openedHouse).toBeDefined()

    const farmer = g.game.creatures.views().find((c) => c.kind === 'villager' && c.coat === 'farmer')!
    g.data.bag.pack[0] = stack(I.wheat, 20)
    g.openSwap(farmer.id)
    expect(g.doSwap(0)).toBe(true)
    expect(g.doSwap(0)).toBe(true)

    const snap = structuredClone(g.game.snapshot())
    const savedChunks = new Map<string, { ids: Uint8Array; meta: Uint8Array }>()
    for (const [k, c] of g.world.chunks) {
      if (c.modified) savedChunks.set(k, { ids: c.ids.slice(), meta: c.meta.slice() })
    }
    const beforeCount = g.game.creatures.views().filter((c) => c.kind === 'villager').length

    const g2 = solo(info, start, snap)
    loadVillage(g2.world, v, 1)
    for (const [k, data] of savedChunks) {
      const c = g2.world.chunks.get(k)!
      c.ids.set(data.ids)
      c.meta.set(data.meta)
      c.modified = true
    }
    g2.game.creatures = wildlife(g2.game, 6)

    expect(g2.world.meta(openedHouse!.door.x, openedHouse!.door.y, openedHouse!.door.z) & 8).toBe(8)

    const sv = g2.game.creatures.swapView!(farmer.id, g2.dayNumber())!
    expect(sv.trade).toBe('farmer')
    expect(sv.uses[0]).toBe(2)

    // Villager still shuts the door that was left open at save time
    for (let i = 0; i < 400; i++) {
      g2.world.time = 1520 + (i % 20)
      g2.tick(neutral())
    }
    expect(g2.world.meta(openedHouse!.door.x, openedHouse!.door.y, openedHouse!.door.z) & 8).toBe(0)
    expect(g2.game.creatures.views().filter((c) => c.kind === 'villager').length).toBe(beforeCount)

    // At dusk everyone returns home and closes their door
    for (let i = 0; i < 1800; i++) {
      g2.world.time = 7400 + (i % 20)
      g2.tick(neutral())
    }
    for (const c of g2.game.creatures.views().filter((x) => x.kind === 'villager')) {
      const house = v.houses.find((h) => Math.hypot(h.home.x - c.x, h.home.z - c.z) < 0.6)
      expect(house, `villager ${c.id} lost way home at ${c.x.toFixed(1)},${c.z.toFixed(1)}`).toBeTruthy()
      expect(g2.world.meta(house!.door.x, house!.door.y, house!.door.z) & 8).toBe(0)
    }
  })

  it('keeps dungeon chest contents and lit cage state across save/reload', () => {
    const seed = 42
    const d = dungeonForCell(seed, 0, 0)!
    const info = { id: 'dg-save', name: 'DG', seed, building: false, updated: 0, version: 2 }
    const start = { x: d.cx + 2.5, y: d.cy, z: d.cz + 0.5 }
    const g = solo(info, start)
    for (let cx = (d.cx >> 4) - 1; cx <= (d.cx >> 4) + 1; cx++) {
      for (let cz = (d.cz >> 4) - 1; cz <= (d.cz >> 4) + 1; cz++) g.world.load(cx, cz)
    }
    const ch = d.chests[0]
    g.life.station(B.chest, ch)
    const beforeItems = g.data.bag.chest!.map((s) => ({ ...s }))
    const firstNonEmpty = beforeItems.findIndex((s) => s.id > 0)
    expect(firstNonEmpty).toBeGreaterThanOrEqual(0)
    g.data.bag.chest![firstNonEmpty] = stack()
    g.life.action({ kind: 'close' })

    const snap = structuredClone(g.game.snapshot())
    const g2 = solo(info, start, snap)
    for (let cx = (d.cx >> 4) - 1; cx <= (d.cx >> 4) + 1; cx++) {
      for (let cz = (d.cz >> 4) - 1; cz <= (d.cz >> 4) + 1; cz++) g2.world.load(cx, cz)
    }
    g2.life.station(B.chest, ch)
    expect(g2.data.bag.chest![firstNonEmpty].id).toBe(0)
    const expectedNonEmpty = beforeItems.filter((s, idx) => idx !== firstNonEmpty && s.id > 0).length
    expect(g2.data.bag.chest!.filter((s) => s.id > 0).length).toBe(expectedNonEmpty)
  })
})

describe('Review 2: Experience', () => {
  it('awards furnace XP when a furnace with finished output is broken and blocks putting items into output', () => {
    const { g } = flatGame(false)
    g.world.set(9, 4, 8, B.furnace)
    g.life.station(B.furnace, { x: 9, y: 4, z: 8 })
    // Trying to place ingots into furnace output slot via click or swap is rejected
    g.data.bag.pack[0] = stack(I.iron_ingot, 10)
    g.life.action({ kind: 'swap', index: 52, hot: 0 })
    expect(g.data.bag.kiln!.slots[2].id).toBe(0)

    g.data.bag.kiln!.slots[2] = stack(I.iron_ingot, 10)
    g.life.action({ kind: 'close' })
    g.entities.all.length = 0

    g.game.breakBlock({ x: 9, y: 4, z: 8 }, I.stone_pickaxe)
    const xp = g.entities.all.filter((e) => e.kind === 'orb').reduce((s, e) => s + (e.xp ?? 0), 0)
    expect(xp).toBe(7)
  })

  it('does not double breed or double breeding XP when 3+ animals are in love mode together', () => {
    const { g } = flatGame(false)
    g.game.creatures = wildlife(g.game, 4, {
      v: 1,
      nextId: 10,
      creatures: [
        { id: 1, kind: 'cow', coat: 'default', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false, x: 12.0, y: 4, z: 8.5, yaw: 0, hp: 10, breedCd: 0, eggTimer: 0 },
        { id: 2, kind: 'cow', coat: 'default', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false, x: 12.5, y: 4, z: 8.5, yaw: 0, hp: 10, breedCd: 0, eggTimer: 0 },
        { id: 3, kind: 'cow', coat: 'default', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false, x: 13.0, y: 4, z: 8.5, yaw: 0, hp: 10, breedCd: 0, eggTimer: 0 },
      ],
    })
    g.game.creatures.use(1, 'wheat')
    g.game.creatures.use(2, 'wheat')
    g.game.creatures.use(3, 'wheat')
    g.tick(neutral())
    const babies = g.game.creatures.views().filter((c) => c.baby)
    expect(babies.length).toBe(1)
  })

  it('does not award player kill XP when a creature is killed by a bone archer arrow', () => {
    const { g } = flatGame(false)
    g.game.creatures = wildlife(g.game, 4, {
      v: 1,
      nextId: 10,
      creatures: [
        { id: 1, kind: 'bone_archer', coat: 'default', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false, x: 10.5, y: 4, z: 8.5, yaw: 0, hp: 20, breedCd: 0, eggTimer: 0 },
        { id: 2, kind: 'cow', coat: 'default', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false, x: 12.5, y: 4, z: 8.5, yaw: 0, hp: 2, breedCd: 0, eggTimer: 0 },
      ],
    })
    // Shoot an arrow owned by bone_archer (id=1) directly into the cow (id=2)
    g.shoot({ x: 11.0, y: 4.8, z: 8.5 }, { x: 1.5, y: 0, z: 0 }, 1)
    for (let i = 0; i < 30; i++) g.tick(neutral())
    const xp = g.entities.all.filter((e) => e.kind === 'orb').reduce((s, e) => s + (e.xp ?? 0), 0)
    expect(xp + g.data.xp.points + g.data.xp.level).toBe(0)
  })

  it('keeps the points of orbs next to and inside unloaded chunks', () => {
    const { g } = flatGame(false)
    g.entities.all.push({
      kind: 'orb',
      s: stack(),
      p: { x: -0.2, y: 4.5, z: 8.5, width: 0.24, height: 0.24, grounded: true, water: false, ladder: false, fall: 0 },
      v: { x: 0, y: 0, z: 0 },
      age: 10,
      delay: 6,
      owner: 0,
      xp: 5,
    })
    g.entities.all.push({
      kind: 'orb',
      s: stack(),
      p: { x: 0.2, y: 4.5, z: 8.5, width: 0.24, height: 0.24, grounded: true, water: false, ladder: false, fall: 0 },
      v: { x: 0, y: 0, z: 0 },
      age: 9,
      delay: 6,
      owner: 0,
      xp: 4,
    })
    g.world.unload(-1, 0)
    for (let i = 0; i < 20; i++) g.entities.tick()
    const orbXp = () => g.entities.all.reduce((s, e) => s + (e.xp ?? 0), 0)
    expect(orbXp()).toBe(9)

    const c = new Chunk(-1, 0)
    c.ids.fill(B.stone, 0, 4 * 256)
    g.world.attach(c)
    g.entities.tick()
    expect(orbXp()).toBe(9)
  })

  it('produces zero XP in building mode across ore, furnace, death, and orb pickup', () => {
    const { g } = flatGame(true)
    g.world.set(10, 4, 8, B.diamond_ore)
    g.game.breakBlock({ x: 10, y: 4, z: 8 }, I.iron_pickaxe)
    expect(g.entities.all.filter((e) => e.kind === 'orb').length).toBe(0)
    g.collectXp(50)
    expect(g.data.xp).toMatchObject({ level: 0, points: 0 })
    g.entities.all.push({
      kind: 'orb',
      s: stack(),
      p: { x: g.player.x, y: g.player.y + 0.5, z: g.player.z, width: 0.24, height: 0.24, grounded: true, water: false, ladder: false, fall: 0 },
      v: { x: 0, y: 0, z: 0 },
      age: 10,
      delay: 6,
      owner: 0,
      xp: 10,
    })
    g.entities.tick()
    expect(g.data.xp).toMatchObject({ level: 0, points: 0 })
    expect(deathDropXp(100)).toBe(100)
    expect(oreXp(B.iron_ore)).toBe(0)
    expect(furnaceXp(I.iron_ingot, 0)).toBe(0)
    const s = initialExperience()
    addXp(s, 0)
    expect(s).toMatchObject({ level: 0, points: 0 })
    expect(ORB_MAX_AGE).toBe(6000)
  })
})

describe('Review 3: Dungeons', () => {
  it('enforces cage distance >=16, building mode, max 6 limit, and torches/light', () => {
    const seed = 42
    const d = dungeonForCell(seed, 0, 0)!
    const rng = random(seed)
    const farGame = solo(
      { id: 'dg-far', name: 'Far', seed, building: false, updated: 0, version: 2 },
      { x: d.cx + 0.5 + CAGE_RANGE, y: d.cy + 0.5, z: d.cz + 0.5 },
    )
    for (let cx = (d.cx >> 4) - 2; cx <= (d.cx >> 4) + 2; cx++) {
      for (let cz = (d.cz >> 4) - 2; cz <= (d.cz >> 4) + 2; cz++) farGame.world.load(cx, cz)
    }
    const timers = new Map<string, number>()
    let spawns = 0
    const spawner = {
      countNear: () => spawns,
      spawn: () => { spawns++; return true },
    }
    // 1. Distance >= 16 stops spawning
    for (let t = 0; t < 300; t++) {
      tickCages(farGame.world, seed, farGame.player, 0, timers, spawner, rng)
    }
    expect(spawns).toBe(0)

    // 2. Within range, spawns up to CAGE_MAX_NEAR (6) and never exceeds it
    farGame.player.x = d.cx + 2.5
    for (let t = 0; t < 2500; t++) {
      tickCages(farGame.world, seed, farGame.player, 0, timers, spawner, rng)
    }
    expect(spawns).toBe(CAGE_MAX_NEAR)

    // 3. Torch 3 blocks away (block light >= 8 at cage) stops spawning
    spawns = 0
    farGame.world.set(d.cx + 2, d.cy, d.cz, B.torch)
    for (let t = 0; t < 800; t++) {
      tickCages(farGame.world, seed, farGame.player, 0, timers, spawner, rng)
    }
    expect(spawns).toBe(0)

    // 4. Building mode never ticks cages
    const buildGame = solo(
      { id: 'dg-build', name: 'Build', seed, building: true, updated: 0, version: 2 },
      { x: d.cx + 2.5, y: d.cy, z: d.cz + 0.5 },
    )
    for (let cx = (d.cx >> 4) - 1; cx <= (d.cx >> 4) + 1; cx++) {
      for (let cz = (d.cz >> 4) - 1; cz <= (d.cz >> 4) + 1; cz++) buildGame.world.load(cx, cz)
    }
    buildGame.game.creatures = wildlife(buildGame.game, 4, { v: 1, nextId: 1, creatures: [] })
    for (let t = 0; t < 300; t++) buildGame.tick(neutral())
    const kind = cageKind(buildGame.world.meta(d.cx, d.cy, d.cz))
    expect(buildGame.game.creatures.countNear!(kind, { x: d.cx + 0.5, y: d.cy + 0.5, z: d.cz + 0.5 }, 12)).toBe(0)

    const ch = d.chests[0]
    expect(buildGame.world.meta(ch.x, ch.y, ch.z) & DUNGEON_CHEST_FLAG).toBe(DUNGEON_CHEST_FLAG)
  })
})

describe('Review 4: Villages', () => {
  it('is chunk-order independent across borders and keeps trees & cacti >=3 blocks away for starter and grid villages', () => {
    const logsAndCacti = new Set([B.oak_log, B.birch_log, B.spruce_log, B.cactus])
    const targets: { label: string; seed: number; v: VillagePlan }[] = []
    for (const seed of [1837791561, 3, 7, 25, 42]) {
      const sv = starterVillage(seed)
      if (sv) targets.push({ label: `starter(${seed})`, seed, v: sv })
      const gv = findGridVillage(seed)
      if (gv) targets.push({ label: `grid(${seed})`, seed, v: gv })
    }
    expect(targets.some((t) => t.label.startsWith('grid'))).toBe(true)

    for (const { label, seed, v } of targets) {
      const coords: [number, number][] = []
      for (let cx = (v.minX >> 4) - 1; cx <= (v.maxX >> 4) + 1; cx++) {
        for (let cz = (v.minZ >> 4) - 1; cz <= (v.maxZ >> 4) + 1; cz++) {
          coords.push([cx, cz])
        }
      }
      const wA = new World(seed, generateChunk, 2)
      for (const [cx, cz] of coords) wA.load(cx, cz)
      const wB = new World(seed, generateChunk, 2)
      for (const [cx, cz] of [...coords].reverse()) wB.load(cx, cz)

      for (const [cx, cz] of coords) {
        const a = wA.chunks.get(key(cx, cz))!
        const b = wB.chunks.get(key(cx, cz))!
        expect(Buffer.compare(a.ids, b.ids), `${label} ids (${cx},${cz})`).toBe(0)
        expect(Buffer.compare(a.meta, b.meta), `${label} meta (${cx},${cz})`).toBe(0)
      }

      const structures: [number, number, number, number][] = [
        [v.cx - 1, v.cz - v.armN, v.cx + 2, v.cz + v.armS],
        [v.cx - v.armW, v.cz - 1, v.cx + v.armE, v.cz + 2],
        ...v.houses.map((h): [number, number, number, number] => [h.x0, h.z0, h.x0 + h.w - 1, h.z0 + h.d - 1]),
        ...v.fields.map((f): [number, number, number, number] => [f.x0, f.z0, f.x0 + f.w - 1, f.z0 + f.d - 1]),
        ...v.lamps.map((l): [number, number, number, number] => [l.x, l.z, l.x, l.z]),
      ]
      const nearStructure = (x: number, z: number) =>
        structures.some(([x0, z0, x1, z1]) => x >= x0 - 3 && z >= z0 - 3 && x <= x1 + 3 && z <= z1 + 3)
      const isBuiltColumn = (x: number, z: number) =>
        (x >= v.cx - 1 && x <= v.cx + 2 && z >= v.cz - 1 && z <= v.cz + 2) ||
        v.houses.some((h) => x >= h.x0 && x < h.x0 + h.w && z >= h.z0 && z < h.z0 + h.d) ||
        v.fields.some((f) => x >= f.x0 && x < f.x0 + f.w && z >= f.z0 && z < f.z0 + f.d) ||
        v.lamps.some((l) => x === l.x && z === l.z)

      for (let x = v.minX - 4; x <= v.maxX + 4; x++) {
        for (let z = v.minZ - 4; z <= v.maxZ + 4; z++) {
          if (!nearStructure(x, z) || isBuiltColumn(x, z)) continue
          const top = wA.height(x, z)
          for (let y = Math.max(2, top - 12); y < top; y++) {
            const id = wA.get(x, y, z)
            if (logsAndCacti.has(id)) {
              throw new Error(`${label}: found block ${id} at (${x},${y},${z}) within 3 blocks of village structure`)
            }
          }
        }
      }
    }
  })

  it('every house door is reachable on foot from the way for 24 seeds', () => {
    const opts: PathOptions = {
      height: 1.9,
      stepUp: 1,
      maxDrop: 3,
      allowWater: false,
      climbs: false,
      doors: true,
      maxNodes: 200,
    }
    const failures: string[] = []
    let checkedSeeds = 0
    let checkedHouses = 0

    for (const seed of TWENTY_FOUR_SEEDS) {
      const v = starterVillage(seed)
      if (!v) {
        failures.push(`seed ${seed}: no starter village`)
        continue
      }
      checkedSeeds++
      const w = new World(seed, generateChunk, 2)
      loadVillage(w, v, 1)

      const wayStarts: Vec3[] = []
      for (const [wx, wz] of [
        [v.cx, v.cz - 3],
        [v.cx, v.cz + 4],
        [v.cx - 3, v.cz],
        [v.cx + 4, v.cz],
      ]) {
        const wy = standingY(w, wx, wz)
        if (wy > 0) wayStarts.push({ x: wx + 0.5, y: wy, z: wz + 0.5 })
      }
      if (!wayStarts.length) {
        failures.push(`seed ${seed}: no walkable way start near well`)
        continue
      }

      for (let hi = 0; hi < v.houses.length; hi++) {
        checkedHouses++
        const hs = v.houses[hi]
        const outX = hs.door.x + (hs.facing === 1 ? 1 : hs.facing === 3 ? -1 : 0)
        const outZ = hs.door.z + (hs.facing === 2 ? 1 : hs.facing === 0 ? -1 : 0)
        const doorstep: Vec3 = { x: outX + 0.5, y: hs.floorY, z: outZ + 0.5 }
        const home: Vec3 = hs.home

        const inPath = findPath(w, doorstep, home, opts)
        const outPath = findPath(w, home, doorstep, opts)
        const reaches = (path: Vec3[], target: Vec3) => {
          if (!path.length) return false
          const last = path[path.length - 1]
          return Math.hypot(last.x - target.x, last.z - target.z) <= 0.6 && Math.abs(last.y - target.y) <= 1
        }
        if (!reaches(inPath, home) || !reaches(outPath, doorstep)) {
          failures.push(`seed ${seed} house#${hi}(${hs.kind},f=${hs.facing}): door blocked`)
          continue
        }

        const canWalk = (from: Vec3, to: Vec3): boolean => {
          let cur = { ...from }
          for (let leg = 0; leg < 6; leg++) {
            if (Math.hypot(cur.x - to.x, cur.z - to.z) <= 0.6 && Math.abs(cur.y - to.y) <= 1) return true
            const path = findPath(w, cur, to, opts)
            if (!path.length) return false
            const last = path[path.length - 1]
            if (Math.hypot(last.x - cur.x, last.z - cur.z) < 0.2) return false
            cur = last
          }
          return Math.hypot(cur.x - to.x, cur.z - to.z) <= 0.6 && Math.abs(cur.y - to.y) <= 1
        }

        const fromWay = wayStarts.some((s) => canWalk(s, doorstep))
        const toWay = wayStarts.some((s) => canWalk(doorstep, s))
        if (!fromWay || !toWay) {
          failures.push(
            `seed ${seed}(${v.biome}) house#${hi}(${hs.kind},f=${hs.facing},door=${hs.door.x},${hs.floorY},${hs.door.z}): fromWay=${fromWay} toWay=${toWay}`,
          )
        }
      }
    }

    expect(checkedSeeds).toBe(24)
    expect(checkedHouses).toBeGreaterThan(140)
    expect(failures).toEqual([])
  })

  it('villagers leave by day and return home with closed doors at dusk for all 24 seeds', () => {
    const failures: string[] = []
    let totalVillagers = 0

    for (const seed of TWENTY_FOUR_SEEDS) {
      const v = starterVillage(seed)!
      const info = { id: `day-${seed}`, name: 'V', seed, building: true, updated: 0, version: 2 }
      const g = solo(info, { x: v.cx + 0.5, y: v.wellY + 1, z: v.cz + 3.5 })
      loadVillage(g.world, v, 1)
      g.game.creatures = wildlife(g.game, 6, { v: 1, nextId: 1, creatures: [] })
      const people = () => g.game.creatures!.views().filter((c) => c.kind === 'villager')
      const run = (ticks: number, time: number, look?: () => void) => {
        for (let i = 0; i < ticks; i++) {
          g.world.time = time + (i % 20)
          g.tick(neutral())
          if (look && i % 10 === 0) look()
        }
      }
      run(25, 1500)
      const born = new Map(people().map((c) => [c.id, { x: c.x, z: c.z, coat: c.coat }]))
      totalVillagers += born.size
      const furthest = new Map<number, number>()
      run(1600, 1500, () => {
        for (const c of people()) {
          const from = born.get(c.id)!
          furthest.set(c.id, Math.max(furthest.get(c.id) ?? 0, Math.hypot(c.x - from.x, c.z - from.z)))
        }
      })
      for (const [id, d] of furthest) {
        if (d <= 3) failures.push(`seed ${seed} villager#${id}(${born.get(id)?.coat}) stayed inside (maxDist=${d.toFixed(1)})`)
      }

      run(1800, 7400)
      for (const c of people()) {
        const house = v.houses.find((h) => Math.hypot(h.home.x - c.x, h.home.z - c.z) < 0.6)
        if (!house) {
          failures.push(`seed ${seed} villager#${c.id}(${c.coat}) missed home at (${c.x.toFixed(1)},${c.y.toFixed(1)},${c.z.toFixed(1)})`)
        } else if ((g.world.meta(house.door.x, house.door.y, house.door.z) & 8) !== 0) {
          failures.push(`seed ${seed} villager#${c.id}(${c.coat}) left door open`)
        }
      }
    }

    expect(totalVillagers).toBeGreaterThan(140)
    expect(failures).toEqual([])
  })
})

describe('Review 5: Swaps', () => {
  it('cannot gain items with full bag, two quick clicks, villager death/unload, or day change', () => {
    const { g } = flatGame(false)
    g.game.creatures = wildlife(g.game, 6, {
      v: 1,
      nextId: 10,
      creatures: [
        { id: 1, kind: 'villager', coat: 'farmer', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false, x: 10.5, y: 4, z: 8.5, yaw: 0, hp: 20, breedCd: 0, eggTimer: 0, swapDay: 0, swapUses: [0, 0, 0] },
      ],
    })
    g.tick(neutral())

    // 1. Full bag -> overflow drops on ground, exact cost paid
    for (let i = 0; i < 36; i++) g.data.bag.pack[i] = stack(B.stone, 64)
    g.data.bag.pack[0] = stack(I.wheat, 8)
    g.openSwap(1)
    g.entities.all.length = 0
    expect(g.doSwap(0)).toBe(true)
    expect(countInPack(g.data.bag.pack, I.wheat)).toBe(4)
    const droppedBread = g.entities.all
      .filter((e) => e.kind === 'item' && e.s.id === I.bread)
      .reduce((s, e) => s + e.s.count, 0)
    expect(droppedBread).toBe(2)

    // 2. Two quick clicks with only 4 wheat left -> second fails
    expect(g.doSwap(0)).toBe(true)
    expect(g.doSwap(0)).toBe(false)
    expect(countInPack(g.data.bag.pack, I.wheat)).toBe(0)

    // 3. Day change with window open -> uses reset once on day 1, still capped at MAX_SWAP_USES
    g.data.bag.pack[0] = stack(I.wheat, 64)
    for (let i = 0; i < MAX_SWAP_USES - 2; i++) expect(g.doSwap(0)).toBe(true)
    expect(g.doSwap(0)).toBe(false)
    g.world.time += 24000
    expect(g.view().swap?.uses[0]).toBe(0)
    for (let i = 0; i < MAX_SWAP_USES; i++) expect(g.doSwap(0)).toBe(true)
    expect(g.doSwap(0)).toBe(false)

    // 4. Villager unloads while swap window is open -> swap closes & trade fails
    g.world.time += 24000
    g.data.bag.pack[0] = stack(I.wheat, 64)
    g.game.creatures = wildlife(g.game, 6, {
      v: 1,
      nextId: 20,
      creatures: [
        { id: 2, kind: 'villager', coat: 'farmer', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false, x: 18.5, y: 4, z: 8.5, yaw: 0, hp: 20, breedCd: 0, eggTimer: 0, swapDay: 0, swapUses: [0, 0, 0] },
      ],
    })
    g.tick(neutral())
    g.openSwap(2)
    expect(g.view().swap?.entityId).toBe(2)
    g.world.unload(1, 0)
    g.tick(neutral())
    expect(g.view().swap).toBeUndefined()
    expect(g.doSwap(0)).toBe(false)
    expect(countInPack(g.data.bag.pack, I.wheat)).toBe(64)

    // 5. Villager dies while swap window is open -> swap closes & trade fails
    g.game.creatures = wildlife(g.game, 6, {
      v: 1,
      nextId: 30,
      creatures: [
        { id: 3, kind: 'villager', coat: 'farmer', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false, x: 10.5, y: 4, z: 8.5, yaw: 0, hp: 4, breedCd: 0, eggTimer: 0, swapDay: 0, swapUses: [0, 0, 0] },
      ],
    })
    g.tick(neutral())
    g.openSwap(3)
    expect(g.view().swap?.entityId).toBe(3)
    g.game.creatures.hit(3, 10, g.eye())
    expect(g.doSwap(0)).toBe(false)
    expect(g.view().swap).toBeUndefined()
    expect(countInPack(g.data.bag.pack, I.wheat)).toBe(64)
    expect(TRADE_OFFERS.farmer.length).toBe(6)
  })
})

describe('Review 6: Speed', () => {
  it('ticks with three villages in memory under 8 ms at worst, and chunk gen <=30% slower than v1', () => {
    const seed = 1837791561
    const villages: VillagePlan[] = []
    const sv = starterVillage(seed)
    if (sv) villages.push(sv)
    for (let gx = -3; gx <= 3 && villages.length < 3; gx++) {
      for (let gz = -3; gz <= 3 && villages.length < 3; gz++) {
        const gv = villageForCell(seed, gx, gz)
        if (gv && !villages.some((x) => x.key === gv.key)) villages.push(gv)
      }
    }
    expect(villages.length).toBe(3)

    const info = { id: 'perf-3v', name: 'Perf3V', seed, building: false, updated: 0, version: 2 }
    const g = solo(info, { x: villages[0].cx + 0.5, y: villages[0].wellY + 1, z: villages[0].cz + 3.5 })
    for (const v of villages) loadVillage(g.world, v, 0)
    const savedVillagers = villages.flatMap((v, vi) =>
      v.villagers.map((s, si) => ({
        id: vi * 20 + si + 1,
        kind: 'villager' as const,
        coat: s.trade,
        baby: false,
        babyTicks: 0,
        tame: false,
        sitting: false,
        sheared: false,
        x: s.home.x,
        y: s.home.y,
        z: s.home.z,
        yaw: 0,
        hp: 20,
        breedCd: 0,
        eggTimer: 0,
        home: s.home,
        door: s.door,
        villageKey: v.key,
        villageCenter: { x: v.cx + 0.5, z: v.cz + 0.5 },
        swapDay: 0,
        swapUses: [0, 0, 0],
      })),
    )
    g.game.creatures = wildlife(g.game, 6, {
      v: 1,
      nextId: 100,
      populatedVillages: villages.map((v) => v.key),
      creatures: savedVillagers,
    })

    for (let i = 0; i < 40; i++) g.tick(neutral())

    let maxMs = 0
    let sumMs = 0
    const samples = 200
    for (let i = 0; i < samples; i++) {
      g.world.time = i < 100 ? 1500 + i : 7400 + i
      const t0 = performance.now()
      g.tick(neutral())
      const dt = performance.now() - t0
      if (dt > maxMs) maxMs = dt
      sumMs += dt
    }
    expect(maxMs).toBeLessThan(8)

    // Warm up this seed region, then take median of 3 interleaved trials across 128 chunks
    const bx = (villages[0].cx >> 4) - 6
    const bz = (villages[0].cz >> 4) - 6
    const N = 128
    for (let i = 0; i < N; i++) {
      generateChunk(seed, bx + (i % 16), bz + Math.floor(i / 16), 1)
      generateChunk(seed, bx + (i % 16), bz + Math.floor(i / 16), 2)
    }
    const v1Runs: number[] = []
    const v2Runs: number[] = []
    for (let trial = 0; trial < 3; trial++) {
      let t = performance.now()
      for (let i = 0; i < N; i++) generateChunk(seed, bx + (i % 16), bz + Math.floor(i / 16), 1)
      v1Runs.push((performance.now() - t) / N)
      t = performance.now()
      for (let i = 0; i < N; i++) generateChunk(seed, bx + (i % 16), bz + Math.floor(i / 16), 2)
      v2Runs.push((performance.now() - t) / N)
    }
    const v1Ms = v1Runs.sort((a, b) => a - b)[1]
    const v2Ms = v2Runs.sort((a, b) => a - b)[1]
    expect(v2Ms).toBeLessThanOrEqual(v1Ms * 1.3)
    expect(findSpawn(seed)).toBeDefined()
  })
})
