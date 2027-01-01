import { describe, expect, it } from 'vitest'
import { paintOrb } from './art/effects'
import { B } from './core/blocks'
import { Chunk } from './core/chunk'
import {
  ORB_MAX_AGE,
  addXp,
  breedXp,
  creatureXp,
  deathDropXp,
  furnaceXp,
  initialExperience,
  orbSize,
  oreXp,
  xpForLevel,
  xpProgress,
} from './core/experience'
import { I, stack } from './core/items'
import { solo } from './solo.test-helper'
import { neutral, type Effect } from './game'
import { wildlife } from './wildlife'

function flatGame(building = false) {
  const effects: Effect[] = []
  const info = { id: 'xp-test', seed: 91, name: 'XP', building, updated: 0 }
  const spawn = { x: 8.5, y: 4, z: 8.5 }
  const g = solo(info, spawn, undefined, (e) => effects.push(e))
  for (let cx = -1; cx <= 1; cx++) {
    for (let cz = -1; cz <= 1; cz++) {
      const c = new Chunk(cx, cz)
      c.ids.fill(B.stone, 0, 4 * 256)
      g.world.attach(c)
    }
  }
  return { g, effects, info, spawn }
}

describe('A. Experience', () => {
  it('computes exact level curve, progress, and death drop cap', () => {
    expect(xpForLevel(0)).toBe(7)
    expect(xpForLevel(10)).toBe(27)
    expect(xpForLevel(15)).toBe(37)
    expect(xpForLevel(16)).toBe(42)
    expect(xpForLevel(30)).toBe(112)
    expect(xpForLevel(31)).toBe(121)

    const s = initialExperience()
    expect(xpProgress(s)).toBe(0)
    expect(addXp(s, 3).leveledUp).toBe(false)
    expect(s.level).toBe(0)
    expect(xpProgress(s)).toBeCloseTo(3 / 7)
    expect(addXp(s, 4)).toEqual({ leveledUp: true, level: 1 })
    expect(s.points).toBe(0)

    expect(deathDropXp(0)).toBe(0)
    expect(deathDropXp(5)).toBe(35)
    expect(deathDropXp(20)).toBe(100)
  })

  it('paints three distinct round glowing orb sizes and maps XP values to sizes', () => {
    expect(orbSize(1)).toBe(0)
    expect(orbSize(4)).toBe(1)
    expect(orbSize(9)).toBe(2)
    const imgs = ([0, 1, 2] as const).map((sz) => paintOrb(sz))
    const keys = imgs.map((buf) => Buffer.from(buf).toString('base64'))
    expect(new Set(keys).size).toBe(3)
    const counts = imgs.map((buf) => {
      let n = 0
      for (let i = 3; i < buf.length; i += 4) if (buf[i] > 0) n++
      return n
    })
    expect(counts[0]).toBeGreaterThan(20)
    expect(counts[1]).toBeGreaterThan(counts[0])
    expect(counts[2]).toBeGreaterThan(counts[1])
  })

  it('calculates XP for ores, furnace outputs, creatures, and breeding', () => {
    expect(oreXp(B.iron_ore)).toBe(0)
    expect(oreXp(B.gold_ore)).toBe(0)
    expect(oreXp(B.coal_ore, () => 0)).toBe(0)
    expect(oreXp(B.coal_ore, () => 0.99)).toBe(2)
    expect(oreXp(B.diamond_ore, () => 0)).toBe(3)
    expect(oreXp(B.diamond_ore, () => 0.99)).toBe(7)

    expect(furnaceXp(I.iron_ingot, 10, () => 0.5)).toBe(7)
    expect(furnaceXp(I.cooked_beef, 10, () => 0.9)).toBe(3)
    expect(furnaceXp(I.cooked_beef, 10, () => 0.1)).toBe(4)
    expect(furnaceXp(I.stone, 1, () => 0.05)).toBe(1)
    expect(furnaceXp(I.stone, 1, () => 0.95)).toBe(0)

    expect(creatureXp('passive', false, () => 0)).toBe(1)
    expect(creatureXp('passive', false, () => 0.99)).toBe(3)
    expect(creatureXp('hostile', false)).toBe(5)
    expect(creatureXp('passive', true)).toBe(0)
    expect(breedXp(() => 0)).toBe(1)
    expect(breedXp(() => 0.99)).toBe(7)
  })

  it('spawns orbs from mining ores, furnace output, player kills, and breeding', () => {
    const { g } = flatGame(false)
    // Diamond ore mined with iron pickaxe -> spawns orb
    g.world.set(10, 4, 8, B.diamond_ore)
    g.game.breakBlock({ x: 10, y: 4, z: 8 }, I.iron_pickaxe)
    expect(g.entities.all.some((e) => e.kind === 'orb' && (e.xp ?? 0) >= 3)).toBe(true)
    g.entities.all.length = 0

    // Taking 10 iron ingots out of a furnace -> spawns 7 XP
    g.world.set(9, 4, 8, B.furnace)
    g.life.station(B.furnace, { x: 9, y: 4, z: 8 })
    g.data.bag.kiln!.slots[2] = stack(I.iron_ingot, 10)
    g.life.action({ kind: 'shift', index: 52 })
    const kilnXp = g.entities.all.filter((e) => e.kind === 'orb').reduce((s, e) => s + (e.xp ?? 0), 0)
    expect(kilnXp).toBe(7)
    g.life.action({ kind: 'close' })
    g.entities.all.length = 0

    // Player-killed shambler drops 5 XP; breeding two cows drops 1..7 XP
    g.game.creatures = wildlife(g.game, 4, {
      v: 1,
      nextId: 10,
      creatures: [
        { id: 1, kind: 'shambler', coat: 'default', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false, x: 11.5, y: 4, z: 8.5, yaw: 0, hp: 4, breedCd: 0, eggTimer: 0 },
        { id: 2, kind: 'cow', coat: 'default', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false, x: 14.5, y: 4, z: 8.5, yaw: 0, hp: 10, breedCd: 0, eggTimer: 0 },
        { id: 3, kind: 'cow', coat: 'default', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false, x: 15.2, y: 4, z: 8.5, yaw: 0, hp: 10, breedCd: 0, eggTimer: 0 },
      ],
    })
    g.game.creatures.hit(1, 10, g.eye())
    g.game.creatures.use(2, 'wheat')
    g.game.creatures.use(3, 'wheat')
    const startXp = g.data.xp.level * 100 + g.data.xp.points
    for (let i = 0; i < 45; i++) g.tick(neutral())
    const totalNow =
      g.data.xp.level * 100 +
      g.data.xp.points +
      g.entities.all.filter((e) => e.kind === 'orb').reduce((s, e) => s + (e.xp ?? 0), 0)
    expect(totalNow - startXp).toBeGreaterThanOrEqual(6)
  })

  it('rolls orbs to a stop, pulls within 7 blocks, merges nearby orbs, and vanishes after 5 min', () => {
    const { g } = flatGame(false)
    // Far orb (> 7 blocks): falls, rolls, stops, does not fly to player, vanishes at 6000 ticks
    g.entities.all.push({
      kind: 'orb',
      s: stack(),
      p: { x: 20.5, y: 6, z: 8.5, width: 0.24, height: 0.24, grounded: false, water: false, ladder: false, fall: 0 },
      v: { x: 0.2, y: 0, z: 0 },
      age: 0,
      delay: 6,
      owner: 0,
      xp: 3,
    })
    for (let i = 0; i < 60; i++) g.entities.tick()
    const far = g.entities.all[0]
    expect(far).toBeDefined()
    expect(far.p.grounded).toBe(true)
    expect(Math.abs(far.v.x)).toBeLessThan(0.01)
    expect(far.p.x).toBeGreaterThan(20.5)

    // Merge two close orbs
    g.entities.all.push({
      kind: 'orb',
      s: stack(),
      p: { ...far.p, x: far.p.x + 0.5 },
      v: { x: 0, y: 0, z: 0 },
      age: 9,
      delay: 6,
      owner: 0,
      xp: 4,
    })
    g.entities.tick()
    expect(g.entities.all.length).toBe(1)
    expect(g.entities.all[0].xp).toBe(7)

    // Vanish after 5 minutes (6000 ticks)
    g.entities.all[0].age = ORB_MAX_AGE - 1
    g.entities.tick()
    expect(g.entities.all.length).toBe(0)

    // Magnet from 6 blocks away pulls orb in and levels up player
    g.entities.all.push({
      kind: 'orb',
      s: stack(),
      p: { x: g.player.x + 6, y: 4.1, z: g.player.z, width: 0.24, height: 0.24, grounded: true, water: false, ladder: false, fall: 0 },
      v: { x: 0, y: 0, z: 0 },
      age: 10,
      delay: 6,
      owner: 0,
      xp: 7,
    })
    for (let i = 0; i < 60; i++) g.entities.tick()
    expect(g.data.xp.level).toBe(1)
    expect(g.milestones!.has('first_level')).toBe(true)
  })

  it('drops capped XP on death, saves with world, starts old saves at zero, and hides in building mode', () => {
    const { g, info, spawn } = flatGame(false)
    // Reach level 10
    for (let i = 0; i < 160; i++) g.collectXp(1)
    expect(g.data.xp.level).toBeGreaterThanOrEqual(10)
    expect(g.milestones!.has('level_10')).toBe(true)

    // Save & reload preserves XP
    const snap = structuredClone(g.game.snapshot())
    const reloaded = solo(info, spawn, snap)
    expect(reloaded.data.xp).toEqual(g.data.xp)

    // Old save without xp field starts at 0
    const oldSnap = structuredClone(snap)
    delete (oldSnap.people.guest.survival as { xp?: unknown }).xp
    const migrated = solo(info, spawn, oldSnap)
    expect(migrated.data.xp).toMatchObject({ level: 0, points: 0 })

    // Death drops min(100, 7 * level) as orbs and resets bar to zero
    const beforeLevel = g.data.xp.level
    g.entities.all.length = 0
    g.hurt(100, 'Fell.')
    expect(g.data.xp).toMatchObject({ level: 0, points: 0 })
    const dropped = g.entities.all.filter((e) => e.kind === 'orb').reduce((s, e) => s + (e.xp ?? 0), 0)
    expect(dropped).toBe(Math.min(100, beforeLevel * 7))

    // Building mode has no XP status/bar
    const b = flatGame(true)
    expect(b.g.view().status).toBeUndefined()
  })
})
