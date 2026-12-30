import crypto from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { B } from './core/blocks'
import { index } from './core/chunk'
import {
  DUNGEON_CHEST_FLAG,
  cageKind,
  dungeonChestLoot,
  dungeonForCell,
  nearestDungeon,
} from './core/dungeon'
import { findSpawn, generateChunk } from './core/gen'
import { I, ITEMS } from './core/items'
import { World } from './core/world'
import { solo } from './solo.test-helper'
import { neutral } from './game'
import { wildlife } from './wildlife'

// Recorded BEFORE any changes to world generation. Must never change for version 1 / unversioned worlds.
const BASELINE_V1_HASHES: readonly [number, number, number, string][] = [
  [1837791561, 0, 0, '7f02a51d14c0bb11'],
  [1837791561, 1, 0, 'd107bca529c84337'],
  [1837791561, -1, 0, 'e1d600f5b93c14d6'],
  [1837791561, 0, 1, '28fbabe4e99ab4c0'],
  [1837791561, 2, -3, 'd3e311ecf6461739'],
  [1837791561, -4, 5, '27e57252fd194adf'],
  [42, 0, 0, '3a02f1ef94184914'],
  [42, 1, -1, 'cebb56175da9f67d'],
  [42, -2, 3, '42e30cd9a2c5b808'],
  [1, 0, 0, '7ea52ab00e345f57'],
  [7, 0, 0, 'baba1f111fee9067'],
  [716, -5, 4, 'f5a613c4ce8dfd64'],
]

function chunkHash(seed: number, cx: number, cz: number, version?: number): string {
  const c = version === undefined ? generateChunk(seed, cx, cz) : generateChunk(seed, cx, cz, version)
  return crypto.createHash('sha256').update(c.ids).update(c.meta).digest('hex').slice(0, 16)
}

describe('World version compatibility and B. Dungeons', () => {
  it('keeps unversioned (v1) chunks byte-for-byte identical across all 12 baseline hashes', () => {
    for (const [seed, cx, cz, expected] of BASELINE_V1_HASHES) {
      expect(chunkHash(seed, cx, cz), `seed=${seed} (${cx},${cz})`).toBe(expected)
      expect(chunkHash(seed, cx, cz, 1)).toBe(expected)
    }
  })

  it('places deterministic underground dungeons in v2 worlds with cobble, openings, chests, and cage', () => {
    const seed = 1837791561
    const d = dungeonForCell(seed, 0, 0)!
    expect(d).not.toBeNull()
    const w = d.x1 - d.x0 + 1
    const depth = d.z1 - d.z0 + 1
    expect(w).toBeGreaterThanOrEqual(5)
    expect(w).toBeLessThanOrEqual(9)
    expect(depth).toBeGreaterThanOrEqual(5)
    expect(depth).toBeLessThanOrEqual(9)
    expect(d.y1 - d.y0 + 1).toBe(4)
    expect(d.openings.length).toBeGreaterThanOrEqual(1)
    expect(d.openings.length).toBeLessThanOrEqual(5)
    expect(d.chests.length).toBeGreaterThanOrEqual(1)
    expect(d.chests.length).toBeLessThanOrEqual(2)

    const world = new World(seed, generateChunk, 2)
    const cx0 = (d.minX >> 4)
    const cx1 = (d.maxX >> 4)
    const cz0 = (d.minZ >> 4)
    const cz1 = (d.maxZ >> 4)
    for (let cx = cx0; cx <= cx1; cx++) for (let cz = cz0; cz <= cz1; cz++) world.load(cx, cz)

    expect(world.get(d.cx, d.cy, d.cz)).toBe(B.cage)
    expect(['shambler', 'bone_archer', 'cave_spider']).toContain(cageKind(world.meta(d.cx, d.cy, d.cz)))

    let cobble = 0
    let mossy = 0
    for (let x = d.x0 - 1; x <= d.x1 + 1; x++) {
      for (let z = d.z0 - 1; z <= d.z1 + 1; z++) {
        const floor = world.get(x, d.y0 - 1, z)
        if (floor === B.cobblestone) cobble++
        if (floor === B.mossy_cobblestone) mossy++
      }
    }
    expect(cobble).toBeGreaterThan(0)
    expect(mossy).toBeGreaterThan(0)

    for (const ch of d.chests) {
      expect(world.get(ch.x, ch.y, ch.z)).toBe(B.chest)
      expect(world.meta(ch.x, ch.y, ch.z) & DUNGEON_CHEST_FLAG).toBe(DUNGEON_CHEST_FLAG)
    }

    // Loot table contains useful items and occasionally diamond / golden apple across chests
    const foundKeys = new Set<string>()
    for (let i = 0; i < 60; i++) {
      const chest = dungeonChestLoot(seed, i * 7, 20, i * 11)
      for (const s of chest) if (s.id) foundKeys.add(ITEMS[s.id].key)
    }
    for (const k of ['bread', 'iron_ingot', 'string', 'bucket', 'seeds', 'gunpowder', 'diamond', 'golden_apple']) {
      expect(foundKeys.has(k), `missing loot ${k}`).toBe(true)
    }
  })

  it('produces identical neighboring chunks regardless of load order', () => {
    const seed = 42
    const d = dungeonForCell(seed, 0, 0)!
    const bx = d.cx >> 4
    const bz = d.cz >> 4
    const coords: [number, number][] = [
      [bx, bz],
      [bx + 1, bz],
      [bx, bz + 1],
      [bx + 1, bz + 1],
    ]
    const wA = new World(seed, generateChunk, 2)
    for (const [cx, cz] of coords) wA.load(cx, cz)
    const wB = new World(seed, generateChunk, 2)
    for (const [cx, cz] of [...coords].reverse()) wB.load(cx, cz)

    for (const [cx, cz] of coords) {
      const a = wA.chunks.get(`${cx},${cz}`)!
      const b = wB.chunks.get(`${cx},${cz}`)!
      expect(Buffer.compare(a.ids, b.ids)).toBe(0)
      expect(Buffer.compare(a.meta, b.meta)).toBe(0)
    }
  })

  it('spawns creatures in the dark, stops with torches, gives XP when broken, and unlocks dungeon chest goal', () => {
    const seed = 42
    const d = dungeonForCell(seed, 0, 0)!
    const info = { id: 'dg-test', name: 'DG', seed, building: false, updated: 0, version: 2 }
    const start = { x: d.cx + 2.5, y: d.cy, z: d.cz + 0.5 }
    const g = solo(info, start)
    const bcx = d.cx >> 4
    const bcz = d.cz >> 4
    for (let cx = bcx - 1; cx <= bcx + 1; cx++) for (let cz = bcz - 1; cz <= bcz + 1; cz++) g.world.load(cx, cz)
    g.game.creatures = wildlife(g.game, 4, { v: 1, nextId: 1, creatures: [] })

    // View shows mini turning creature and flames while cage is intact
    const v = g.view()
    expect(v.creatures?.some((c) => c.mini)).toBe(true)
    expect(v.sprites?.some((s) => s.kind === 'flame')).toBe(true)

    // Opening dungeon chest unlocks goal and fills loot
    const ch = d.chests[0]
    g.life.station(B.chest, ch)
    expect(g.milestones!.has('dungeon_chest')).toBe(true)
    expect(g.data.bag.chest!.some((s) => s.id > 0)).toBe(true)
    g.life.action({ kind: 'close' })

    // In the dark within 16 blocks, cage spawns its creature kind (never > 6 near)
    const kind = cageKind(g.world.meta(d.cx, d.cy, d.cz))
    for (let t = 0; t < 240; t++) g.tick(neutral())
    const countDark = g.game.creatures.countNear!(kind, { x: d.cx + 0.5, y: d.cy + 0.5, z: d.cz + 0.5 }, 12)
    expect(countDark).toBeGreaterThan(0)
    expect(countDark).toBeLessThanOrEqual(6)

    // Placing a torch on top of the cage stops further spawning
    g.game.creatures = wildlife(g.game, 4, { v: 1, nextId: 50, creatures: [] })
    g.world.set(d.cx, d.cy + 1, d.cz, B.torch)
    for (let t = 0; t < 250; t++) g.tick(neutral())
    const countLit = g.game.creatures.countNear!(kind, { x: d.cx + 0.5, y: d.cy + 0.5, z: d.cz + 0.5 }, 12)
    expect(countLit).toBe(0)

    // Breaking cage with pickaxe gives XP, not itself
    g.entities.all.length = 0
    g.game.breakBlock({ x: d.cx, y: d.cy, z: d.cz }, I.stone_pickaxe)
    expect(g.world.get(d.cx, d.cy, d.cz)).toBe(0)
    expect(g.entities.all.some((e) => e.kind === 'item' && e.s.id === B.cage)).toBe(false)
    const xp = g.entities.all.filter((e) => e.kind === 'orb').reduce((s, e) => s + (e.xp ?? 0), 0)
    expect(xp).toBeGreaterThanOrEqual(15)
    expect(index(d.cx, d.cy, d.cz)).toBeGreaterThanOrEqual(0)
  })

  it('finds nearest dungeons for standard seeds', () => {
    for (const s of [1837791561, 1, 7, 42]) {
      const sp = findSpawn(s)
      const near = nearestDungeon(s, sp.x, sp.z)
      expect(near).not.toBeNull()
    }
  })
})
