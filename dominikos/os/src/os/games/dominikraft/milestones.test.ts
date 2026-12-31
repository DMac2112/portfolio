import { describe, expect, it } from 'vitest'
import { B } from './core/blocks'
import { Chunk } from './core/chunk'
import { I, stack } from './core/items'
import { MILESTONES, MilestoneTracker } from './core/milestones'
import { solo } from './solo.test-helper'
import { neutral, type Effect } from './game'
import { wildlife } from './wildlife'

function makeGame(building = false) {
  const effects: Effect[] = []
  const info = { id: 'ms-test', seed: 19, name: 'Goals', building, updated: 0 }
  const spawn = { x: 7.5, y: 4, z: 7.5 }
  const g = solo(info, spawn, undefined, (e) => effects.push(e))
  for (let cx = -1; cx <= 2; cx++) {
    const c = new Chunk(cx, 0)
    c.ids.fill(B.dirt, 0, 4 * 256)
    g.world.attach(c)
  }
  return { g, effects, info, spawn }
}

describe('D. Survival milestones', () => {
  it('defines unique goals with valid item icons and no forbidden words', () => {
    expect(MILESTONES.length).toBeGreaterThanOrEqual(22)
    expect(new Set(MILESTONES.map((m) => m.id)).size).toBe(MILESTONES.length)
    const banned = [
      'bWluZWNyYWZ0', 'bW9qYW5n', 'Y3JlZXBlcg==', 'c3RldmU=',
      'bmV0aGVy', 'ZW5kZXI=', 'cmVkc3RvbmU=',
    ].map((s) => Buffer.from(s, 'base64').toString('utf8'))
    const re = new RegExp(`\\b(${banned.join('|')})\\b|${banned[0]}|${banned[1]}`, 'i')
    for (const m of MILESTONES) {
      expect(I[m.icon], `icon ${m.icon}`).toBeGreaterThan(0)
      expect(m.name.length).toBeGreaterThan(2)
      expect(m.line.length).toBeGreaterThan(5)
      expect(re.test(m.name + ' ' + m.line + ' ' + m.id)).toBe(false)
    }
  })

  it('has no milestones in building mode', () => {
    const { g, effects } = makeGame(true)
    expect(g.milestones).toBeUndefined()
    for (let i = 0; i < 15; i++) g.tick(neutral())
    expect(g.view().milestones).toBeUndefined()
    expect(effects.some((e) => e.kind === 'levelup')).toBe(false)
  })

  it('unlocks bag, night, sleep, ladder, capybara, bow, and fizzler goals with levelup sound and saves them', () => {
    const { g, effects, info, spawn } = makeGame(false)
    const b = g.data.bag

    // Bag & armour goals
    b.pack[0] = stack(I.oak_log, 4)
    b.pack[1] = stack(I.crafting_table, 1)
    b.pack[2] = stack(I.wood_pickaxe, 1)
    b.pack[3] = stack(I.cobblestone, 8)
    b.pack[4] = stack(I.furnace, 1)
    b.pack[5] = stack(I.iron_ingot, 3)
    b.pack[6] = stack(I.bread, 1)
    b.pack[7] = stack(I.diamond, 1)
    b.pack[8] = stack(I.diamond_pickaxe, 1)
    b.pack[9] = stack(I.obsidian, 1)
    b.pack[10] = stack(I.milk_bucket, 1)
    b.armour[1] = stack(I.iron_chestplate, 1)

    for (let i = 0; i < 10; i++) g.tick(neutral())
    for (const id of [
      'first_log', 'first_table', 'first_pickaxe', 'stone_age', 'furnace',
      'iron_ingot', 'iron_armour', 'bread', 'diamond', 'diamond_tool', 'obsidian', 'milk',
    ]) {
      expect(g.milestones!.has(id), id).toBe(true)
    }
    expect(effects.some((e) => e.kind === 'levelup')).toBe(true)

    // Sleep & surviving first night
    g.world.set(7, 4, 4, B.bed)
    g.world.time = 12000 // night (day = 0.68)
    g.tick(neutral())
    g.tick({ ...neutral(), place: true, pitch: -0.5 })
    for (let i = 0; i < 40; i++) g.tick(neutral())
    expect(g.milestones!.has('sleep')).toBe(true)
    expect(g.milestones!.has('first_night')).toBe(true)

    // Ride down a ladder of 20 blocks
    for (let y = 4; y <= 28; y++) {
      g.world.set(5, y, 5, B.stone)
      g.world.set(5, y, 6, B.ladder, 2)
    }
    g.player.x = 5.5; g.player.y = 26; g.player.z = 6.5
    g.velocity = { x: 0, y: 0, z: 0 }
    for (let i = 0; i < 160; i++) {
      g.tick(neutral())
      if (g.milestones!.has('ladder_ride')) break
    }
    expect(g.milestones!.has('ladder_ride')).toBe(true)

    // Two capybaras near player + tame dog + 20-block bow hit
    g.game.creatures = wildlife(g.game, 6, {
      v: 1,
      nextId: 10,
      creatures: [
        { id: 1, kind: 'capybara', coat: 'default', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false, x: 7.5, y: 4, z: 6.5, yaw: 0, hp: 12, breedCd: 0, eggTimer: 0 },
        { id: 2, kind: 'capybara', coat: 'default', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false, x: 8.5, y: 4, z: 6.5, yaw: 0, hp: 12, breedCd: 0, eggTimer: 0 },
        { id: 3, kind: 'dog', coat: 'golden', baby: false, babyTicks: 0, tame: true, sitting: true, sheared: false, x: 9.5, y: 4, z: 6.5, yaw: 0, hp: 20, breedCd: 0, eggTimer: 0 },
        { id: 4, kind: 'cow', coat: 'default', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false, x: 29.5, y: 4, z: 12.5, yaw: 0, hp: 10, breedCd: 0, eggTimer: 0 },
      ],
    })
    g.player.x = 7.5; g.player.y = 4; g.player.z = 7.5
    for (let i = 0; i < 10; i++) g.tick(neutral())
    expect(g.milestones!.has('capy_duo')).toBe(true)
    expect(g.milestones!.has('tame_dog')).toBe(true)

    // 20-block bow shot directly at the cow's current position (distance > 20 blocks)
    const cow = g.game.creatures!.views().find((c) => c.kind === 'cow')!
    const from = { x: cow.x - 22, y: cow.y + 0.8, z: cow.z }
    g.shoot(from, { x: 2.8, y: 0.22, z: 0 }, 0)
    for (let i = 0; i < 20; i++) g.entities.tick()
    expect(g.milestones!.has('long_shot')).toBe(true)

    // Fizzler explosion within 12 blocks that doesn't hurt the player (beyond blast radius 6)
    g.game.explode({ x: 15.5, y: 4.5, z: 7.5 }, 3, true)
    expect(g.milestones!.has('fizzler_dodge')).toBe(true)

    // Saved with the world and restored without re-firing levelup
    const copy = solo(info, spawn, structuredClone(g.game.snapshot()))
    expect(copy.milestones!.list()).toEqual(g.milestones!.list())
  })
})

describe('boat, horse and map goals', () => {
  const tracker = (saved?: { done: string[] }) => {
    const got: string[] = []
    return { got, t: new MilestoneTracker(saved, (id) => got.push(id)) }
  }
  it('are appended after the old ones', () => {
    const ids = MILESTONES.map((m) => m.id)
    expect(ids.slice(-4)).toEqual(['sail', 'tame_horse', 'long_ride', 'make_map'])
    expect(ids[0]).toBe('first_log')
    expect(ids[ids.indexOf('soft_landing') + 1]).toBe('sail')
  })
  it('unlock from sailing, taming, riding and a map in the bag', () => {
    const { t, got } = tracker()
    for (let i = 0; i < 60; i++) t.onRide({ kind: 'boat' }, i * 0.25, 0)
    expect(got).toEqual([])
    for (let i = 0; i < 80; i++) t.onRide({ kind: 'boat' }, i * 0.25, 0)
    expect(got).toEqual(['sail'])
    t.onRide(undefined, 0, 0)
    t.onTame('horse')
    for (let i = 0; i < 400; i++) t.onRide({ kind: 'horse', horse: { saddle: false } }, i * 0.5, 0)
    expect(t.has('long_ride')).toBe(false)
    t.onRide(undefined, 0, 0)
    for (let i = 0; i < 210; i++) t.onRide({ kind: 'horse', horse: { saddle: true } }, i * 0.5, 0)
    expect(t.has('long_ride')).toBe(true)
    t.checkBag([{ id: I.map, count: 1, wear: 3 }], [])
    expect(got).toEqual(['sail', 'tame_horse', 'long_ride', 'make_map'])
  })
  it('old saved goals load unchanged', () => {
    const { t, got } = tracker({ done: ['first_log', 'soft_landing', 'nonsense'] })
    expect(t.list()).toEqual(['first_log', 'soft_landing'])
    expect(t.has('sail')).toBe(false)
    expect(got).toEqual([])
  })
})
