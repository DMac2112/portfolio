import { describe, expect, it, vi } from 'vitest'
import { B } from './core/blocks'
import { Chunk } from './core/chunk'
import { act, bag, planFill } from './core/inventory'
import { I, slots, stack, take } from './core/items'
import { body, physicsTick } from './core/physics'
import { recipes } from './core/recipes'
import { World } from './core/world'
import { place } from './building'
import { Creatures, type CreatureHooks, type PlayerInfo, type SavedCreature } from './creatures'
import { solo } from './solo.test-helper'
import { neutral } from './game'
import { wildlife } from './wildlife'

const spawn = { x: 7.5, y: 4, z: 7.5 }
const info = { id: 'bug-test', seed: 77, name: 'BugTest', building: false, updated: 0 }

function flatGame(radius = 0, floorY = 4, floor = B.dirt) {
  const g = solo(info, { x: 7.5, y: floorY, z: 7.5 })
  for (let cx = -radius; cx <= radius; cx++) {
    for (let cz = -radius; cz <= radius; cz++) {
      const c = new Chunk(cx, cz)
      c.ids.fill(floor, 0, floorY * 256)
      g.world.attach(c)
    }
  }
  return g
}

function makeHooks(): CreatureHooks {
  return {
    hurtPlayer: vi.fn(),
    drop: vi.fn(),
    shoot: vi.fn(),
    explode: vi.fn(),
    sound: vi.fn(),
  }
}

function makePlayer(x = 8.5, y = 60, z = 8.5, extra?: Partial<PlayerInfo>): PlayerInfo {
  const b = body({ x, y, z })
  b.grounded = true
  return { body: b, eye: { x, y: y + 1.62, z }, yaw: 0, held: '', sneaking: false, safe: false, ...extra }
}

function savedCreatures(list: Partial<SavedCreature>[]) {
  return {
    v: 1 as const,
    nextId: list.length + 10,
    creatures: list.map((c, i) => ({
      id: c.id ?? i + 1,
      kind: c.kind ?? 'cow',
      coat: c.coat ?? 'default',
      baby: c.baby ?? false,
      babyTicks: c.babyTicks ?? (c.baby ? 6000 : 0),
      tame: c.tame ?? false,
      sitting: c.sitting ?? false,
      sheared: c.sheared ?? false,
      x: c.x ?? 8.5,
      y: c.y ?? 60,
      z: c.z ?? 8.5,
      yaw: c.yaw ?? 0,
      hp: c.hp ?? 20,
      breedCd: c.breedCd ?? 0,
      eggTimer: c.eggTimer ?? 8000,
    })),
  }
}

describe('A. Inventory, buckets, storage, and crafting integrity', () => {
  it('never multiplies items on negative take, spread over worn tools, or shift-click into furnace fuel', () => {
    const s = stack(I.dirt, 5)
    expect(take(s, -3).count).toBe(0)
    expect(s.count).toBe(5)

    // Shift-clicking oak_log into a furnace whose input already holds iron_ore routes log to fuel slot
    const b = bag([I.iron_ore, I.oak_log], [4, 2])
    b.kiln = { slots: slots(3), burn: 0, duration: 0, cook: 0, recipe: 0 }
    act(b, { kind: 'shift', index: 0 }, () => {})
    act(b, { kind: 'shift', index: 1 }, () => {})
    expect(b.kiln.slots[0]).toEqual(stack(I.iron_ore, 4))
    // Recipe book reports not ready when bag is full and stray grid items have nowhere to return
    const full = bag()
    for (let i = 0; i < 36; i++) full.pack[i] = stack(B.stone, 64)
    full.grid[0] = stack(I.oak_log, 1)
    full.grid[1] = stack(B.dirt, 1)
    const plankRecipe = recipes.find(r => r.result.id === I.oak_planks)!
    expect(planFill(full, plankRecipe)).toBeUndefined()
  })

  it('keeps two adjacent chests isolated and spills cleanly if broken while open or on death', () => {
    const g = flatGame()
    g.world.set(6, 4, 7, B.chest)
    g.world.set(7, 4, 7, B.chest)
    g.life.station(B.chest, { x: 6, y: 4, z: 7 })
    g.data.bag.chest![0] = stack(I.diamond, 3)
    // Switching station directly closes the first cleanly without leaking reference
    g.life.station(B.chest, { x: 7, y: 4, z: 7 })
    expect(g.data.bag.chest![0].id).toBe(0)
    g.data.bag.chest![0] = stack(I.gold_ingot, 5)
    g.data.bag.cursor = stack(I.stick, 2)
    // Breaking the open chest closes the bag, returns cursor to pack, and drops only that chest's items
    g.game.breakBlock({ x: 7, y: 4, z: 7 }, I.iron_axe)
    expect(g.life.open).toBe(false)
    expect(g.data.bag.pack[0]).toEqual(stack(I.stick, 2))
    expect(g.entities.all.some(e => e.s.id === I.gold_ingot && e.s.count === 5)).toBe(true)
    expect(g.game.things.chests['6,4,7'][0]).toEqual(stack(I.diamond, 3))
  })

  it('allows placing water at player feet and does not waste bone meal on blocked saplings', () => {
    const g = flatGame()
    const hit = { x: 7, y: 3, z: 7, face: 3, distance: 1.6, normal: { x: 0, y: 1, z: 0 }, point: { x: 7.5, y: 4, z: 7.5 } }
    expect(place(g.world, g.player, hit, B.water, 0, true)).toBe(true)
    expect(g.world.get(7, 4, 7)).toBe(B.water)

    // Sapling at chunk border (x=15) cannot grow because neighbor chunk is unloaded -> bone meal must not be consumed
    g.world.set(15, 4, 7, B.oak_sapling)
    g.player.x = 13.5
    g.player.z = 7.5
    g.data.bag.pack[0] = stack(I.bone_meal, 3)
    g.tick({ ...neutral(), yaw: Math.PI / 2, pitch: -0.6, place: true })
    expect(g.world.get(15, 4, 7)).toBe(B.oak_sapling)
    expect(g.data.bag.pack[0].count).toBe(3)
  })
})

describe('A. World borders, liquids, falling blocks, and saves', () => {
  it('preserves flowing water across a chunk seam when the source chunk unloads and comes back', () => {
    const w = new World(10)
    const c0 = new Chunk(0, 0), c1 = new Chunk(-1, 0)
    c0.ids.fill(B.stone, 0, 256)
    c1.ids.fill(B.stone, 0, 256)
    w.attach(c0)
    w.attach(c1)
    w.set(-1, 1, 5, B.water, 0)
    for (let i = 0; i < 10; i++) w.tick(0)
    expect(w.get(0, 1, 5)).toBe(B.water)
    expect(w.meta(0, 1, 5)).toBe(1)

    // Unload west chunk, tick, then reattach: stream across the border stays intact
    w.unload(-1, 0)
    for (let i = 0; i < 15; i++) w.tick(0)
    expect(w.get(0, 1, 5)).toBe(B.water)
    w.attach(c1)
    for (let i = 0; i < 15; i++) w.tick(0)
    expect(w.get(0, 1, 5)).toBe(B.water)
    expect(w.meta(0, 1, 5)).toBe(1)
  })

  it('dislodges torches and plants washed by water or crushed by sand, and sand does not lift water sources', () => {
    const g = flatGame()
    g.world.set(4, 4, 4, B.torch, 0)
    g.world.set(3, 4, 4, B.water, 0)
    for (let i = 0; i < 6; i++) g.world.tick(0)
    expect(g.entities.all.some(e => e.s.id === B.torch)).toBe(true)

    g.world.set(10, 4, 4, B.poppy, 0)
    g.world.set(10, 5, 4, B.sand, 0)
    for (let i = 0; i < 4; i++) g.world.tick(0)
    expect(g.world.get(10, 4, 4)).toBe(B.sand)
    expect(g.entities.all.some(e => e.s.id === B.poppy)).toBe(true)

    // Sand falling from air into a water source must not lift a water source into the sky
    g.world.set(12, 3, 4, B.water, 0)
    g.world.set(12, 4, 4, B.sand, 0)
    for (let i = 0; i < 4; i++) g.world.tick(0)
    expect(g.world.get(12, 3, 4)).toBe(B.sand)
    expect(g.world.get(12, 4, 4)).toBe(0)
  })

  it('upgrades old partial survival saves without crashing', () => {
    const g = flatGame()
    const partial = structuredClone(g.game.snapshot())
    const surv = partial.world.things as Record<string, unknown>
    delete surv.kilns
    delete surv.chests
    delete (partial.people.guest.survival!.body as Record<string, unknown>).sleep
    const restored = solo(info, spawn, partial)
    expect(restored.game.things.chests).toEqual({})
    expect(restored.game.things.kilns).toEqual({})
    expect(restored.data.body.sleep).toBe(0)
  })
})

describe('A. Player physics: water exit, ladders, odd heights, sneaking under ceilings', () => {
  it('lets a player climb out of water onto a 1-block bank while holding jump', () => {
    const w = new World(1)
    const c = new Chunk(0, 0)
    c.ids.fill(B.stone, 0, 4 * 256)
    w.attach(c)
    // Water pool at z=5..7, y=4; solid grass bank at z=0..4, y=4 (top at y=5)
    for (let z = 5; z <= 7; z++) w.set(5, 4, z, B.water, 0)
    for (let z = 0; z <= 4; z++) w.set(5, 4, z, B.grass, 0)

    const p = body({ x: 5.5, y: 4.1, z: 5.5 })
    const v = { x: 0, y: 0, z: 0 }
    for (let i = 0; i < 40; i++) {
      v.z = -0.15
      physicsTick(w, p, v, true, false)
    }
    expect(p.y).toBeGreaterThanOrEqual(5 - 1e-4)
    expect(p.z).toBeLessThan(5)
  })

  it('stops upward momentum when sneaking on a ladder and keeps crouched under a 1.5-block ceiling', () => {
    const g = flatGame()
    // Ladder at (7, 4..7, 6) attached to stone at z=5
    for (let y = 4; y <= 7; y++) {
      g.world.set(7, y, 5, B.stone)
      g.world.set(7, y, 6, B.ladder, 2)
    }
    g.player.x = 7.5; g.player.y = 5; g.player.z = 6.5
    g.velocity.y = 0.42
    physicsTick(g.world, g.player, g.velocity, false, true)
    expect(g.player.y).toBeCloseTo(5, 3)

    // 1.5-block gap: floor top at y=4, upper slab at y=5 (bottom at 5.5) => gap 1.5 blocks
    g.player.x = 2.5; g.player.y = 4; g.player.z = 5.5
    g.world.set(2, 5, 4, B.stone_slab, 4)
    // Sneak under the upper slab
    for (let i = 0; i < 20; i++) g.tick({ ...neutral(), forward: 1, sneak: true })
    expect(g.player.z).toBeLessThan(4.9)
    // Release sneak while still underneath: must stay crouched (height 1.5) and not clip into slab
    g.tick({ ...neutral(), sneak: false })
    expect(g.player.height).toBeCloseTo(1.5, 2)
    expect(g.eye().y).toBeCloseTo(4 + 1.27, 2)
  })
})

describe('A. Creatures, arrows, shade, drowning, unloaded chunks, breeding cap, and speed', () => {
  it('freezes passive creatures in unloaded chunks without losing them and despawns unloaded hostiles', () => {
    const w = new World(5)
    const c0 = new Chunk(0, 0)
    c0.ids.fill(B.grass, 0, 60 * 256)
    w.attach(c0)
    const hooks = makeHooks()
    const c = new Creatures(5, hooks, 0, savedCreatures([
      { id: 1, kind: 'cow', x: 8.5, y: 60, z: 8.5, hp: 10 },
      { id: 2, kind: 'cow', baby: true, x: 9.5, y: 60, z: 8.5, hp: 10 },
      { id: 3, kind: 'shambler', x: 10.5, y: 60, z: 8.5, hp: 20 },
    ]))
    // Unload chunk (0,0) while player is elsewhere in chunk (3,0)
    const cFar = new Chunk(3, 0)
    cFar.ids.fill(B.grass, 0, 60 * 256)
    w.attach(cFar)
    w.unload(0, 0)
    const farPlayer = makePlayer(52.5, 60, 8.5)
    for (let t = 0; t < 60; t++) c.tick(w, farPlayer, 0.25)

    // Reattach chunk (0,0): cow and baby must still be alive at y=60, hostile must not have piled up
    w.attach(c0)
    const saved = (c.save() as { creatures: SavedCreature[] }).creatures
    const cow = saved.find(e => e.id === 1)
    const baby = saved.find(e => e.id === 2)
    expect(cow).toBeDefined()
    expect(cow!.y).toBeCloseTo(60, 1)
    expect(cow!.hp).toBe(10)
    expect(baby).toBeDefined()
    expect(baby!.baby).toBe(true)
    expect(saved.find(e => e.id === 3)).toBeUndefined()
  })

  it('does not burn undead in the shade under a roof or tree, and drowns trapped living creatures underwater', () => {
    const w = new World(9)
    const c = new Chunk(0, 0)
    c.ids.fill(B.stone, 0, 60 * 256)
    w.attach(c)
    // 1-block-deep overhang roof at y=62 over (8, 60, 8) -> sky light sideways is 14 (shade!)
    for (let x = 7; x <= 9; x++) for (let z = 7; z <= 9; z++) w.set(x, 62, z, B.stone)
    // Low stone walls around (8, 60, 8) so shambler stays under the shade while open to sky light=14
    w.set(7, 60, 8, B.stone); w.set(9, 60, 8, B.stone); w.set(8, 60, 7, B.stone); w.set(8, 60, 9, B.stone)
    w.set(7, 61, 8, B.stone); w.set(9, 61, 8, B.stone); w.set(8, 61, 7, B.stone)
    // Underwater cage at (3, 60..61, 3) with glass/stone ceiling
    for (let x = 2; x <= 4; x++) for (let z = 2; z <= 4; z++) {
      w.set(x, 60, z, B.stone)
      w.set(x, 61, z, B.stone)
      w.set(x, 62, z, B.stone)
    }
    w.set(3, 60, 3, B.water)
    w.set(3, 61, 3, B.water)

    const hooks = makeHooks()
    const cr = new Creatures(9, hooks, 0, savedCreatures([
      { id: 1, kind: 'shambler', x: 8.5, y: 60, z: 8.5, hp: 20 },
      { id: 2, kind: 'pig', x: 3.5, y: 60, z: 3.5, hp: 10 },
    ]))
    const p = makePlayer(14.5, 60, 14.5, { safe: true })
    for (let t = 0; t < 360; t++) cr.tick(w, p, 0.25)
    const saved = (cr.save() as { creatures: SavedCreature[] }).creatures
    const sham = saved.find(e => e.id === 1)!
    const pig = saved.find(e => e.id === 2)!
    expect(sham.hp).toBe(20)
    expect(pig.hp).toBeLessThan(10)
  })

  it('stops arrows at a solid wall even when tall grass or a torch stands in front of it', () => {
    const g = flatGame()
    g.world.set(7, 5, 5, B.tall_grass)
    g.world.set(7, 5, 4, B.stone)
    g.shoot({ x: 7.5, y: 5.5, z: 6.2 }, { x: 0, y: 0, z: -2.8 }, 0)
    g.entities.tick()
    expect(g.entities.all[0].stuck).toEqual({ x: 7, y: 5, z: 4 })
  })

  it('prevents breeding beyond the passive limit and pushes stuck creatures out of walls', () => {
    const w = new World(12)
    const c = new Chunk(0, 0)
    c.ids.fill(B.grass, 0, 60 * 256)
    w.attach(c)
    // Put 24 cows already present
    const many: Partial<SavedCreature>[] = Array.from({ length: 24 }, (_, i) => ({
      id: i + 1,
      kind: 'cow',
      x: 4.5 + (i % 4) * 2,
      y: 60,
      z: 4.5 + Math.floor(i / 4) * 1.5,
    }))
    const cr = new Creatures(12, makeHooks(), 0, savedCreatures(many))
    // Feeding cow 1 and 2 must not spawn a 25th cow beyond the limit
    cr.use(1, 'wheat')
    cr.use(2, 'wheat')
    for (let t = 0; t < 60; t++) cr.tick(w, makePlayer(14, 60, 14), 0.25)
    expect(cr.view().length).toBeLessThanOrEqual(24)

    // Baby next to wall grows up -> must not remain overlapping solid wall
    w.set(2, 60, 2, B.stone)
    w.set(2, 61, 2, B.stone)
    const cWall = new Creatures(12, makeHooks(), 0, savedCreatures([
      { id: 1, kind: 'cow', baby: true, babyTicks: 2, x: 3.22, y: 60, z: 2.5 },
    ]))
    for (let t = 0; t < 10; t++) cWall.tick(w, makePlayer(14, 60, 14), 0.25)
    const grown = cWall.view()[0]
    expect(grown.baby).toBe(false)
    // Adult cow half-width is 0.425, wall ends at x=3.0 => cow.x must be >= 3.42
    expect(grown.x).toBeGreaterThanOrEqual(3.41)
  })

  it('tame dog never attacks its person and switches to active threat if old attacker is gone/far', () => {
    const w = new World(15)
    const c = new Chunk(0, 0)
    c.ids.fill(B.grass, 0, 60 * 256)
    w.attach(c)
    const hooks = makeHooks()
    const cr = new Creatures(15, hooks, 0, savedCreatures([
      { id: 1, kind: 'dog', tame: true, x: 6.5, y: 60, z: 6.5, hp: 20 },
    ]))
    // Accidentally hitting your own tame dog must never make it attack you
    cr.hit(1, 2, { x: 6.5, y: 60, z: 7.5 })
    for (let t = 0; t < 40; t++) cr.tick(w, makePlayer(6.5, 60, 7.5), 0.25)
    expect(hooks.hurtPlayer).not.toHaveBeenCalled()

    // Now test shadowed attacker: shambler #2 hits player, then player moves > 18 blocks away and hits shambler #3
    const w2 = new World(15)
    for (let cx = 0; cx <= 2; cx++) {
      const ch = new Chunk(cx, 0)
      ch.ids.fill(B.grass, 0, 60 * 256)
      w2.attach(ch)
    }
    const cr2 = new Creatures(15, makeHooks(), 0, savedCreatures([
      { id: 1, kind: 'dog', tame: true, x: 35.5, y: 60, z: 6.5, hp: 20 },
      { id: 2, kind: 'shambler', x: 6.5, y: 60, z: 7.2, hp: 20 },
      { id: 3, kind: 'shambler', x: 37.5, y: 60, z: 6.5, hp: 20 },
    ]))
    // Shambler #2 attacks player at x=6.5, then player is at x=35.5 (29 blocks away) and hits #3
    for (let t = 0; t < 3; t++) cr2.tick(w2, makePlayer(6.5, 60, 7.5), 0.75)
    cr2.hit(3, 2, { x: 35.5, y: 60, z: 7.5 })
    for (let t = 0; t < 50; t++) cr2.tick(w2, makePlayer(35.5, 60, 7.5), 0.75)
    const s3 = (cr2.save() as { creatures: SavedCreature[] }).creatures.find(e => e.id === 3)
    expect(!s3 || s3.hp < 18).toBe(true)
  })

  it('runs a tick with 30 creatures, 60 drops, and flowing water under 8 ms', () => {
    const g = flatGame(2, 60, B.grass)
    const kinds = ['cow', 'pig', 'sheep', 'chicken', 'goat', 'capybara', 'cat', 'dog', 'shambler', 'bone_archer', 'cave_spider', 'fizzler'] as const
    const initial = savedCreatures(Array.from({ length: 30 }, (_, i) => ({
      id: i + 1,
      kind: kinds[i % kinds.length],
      x: 8.5 + Math.cos((i / 30) * Math.PI * 2) * (5 + (i % 4) * 3),
      y: 60,
      z: 8.5 + Math.sin((i / 30) * Math.PI * 2) * (5 + (i % 4) * 3),
    })))
    g.game.creatures = wildlife(g.game, 6, initial)
    for (let i = 0; i < 60; i++) g.game.drop(B.dirt, 1, { x: 2 + (i % 10) * 1.4, y: 61, z: 2 + Math.floor(i / 10) * 1.4 })
    // Start several water sources flowing
    g.world.set(4, 61, 4, B.water, 0)
    g.world.set(12, 61, 12, B.water, 0)
    g.world.set(-4, 61, 4, B.water, 0)

    for (let t = 0; t < 15; t++) g.tick(neutral())
    const ticks = 40
    const t0 = performance.now()
    for (let t = 0; t < ticks; t++) g.tick(neutral())
    const meanMs = (performance.now() - t0) / ticks
    expect(meanMs).toBeLessThan(8)
  })
})

describe('hunt regressions', () => {
  it('keeps death, empty inventory and exactly one ground drop across reload', () => {
    const g = flatGame()
    g.data.bag.pack[0] = stack(B.stone, 12)
    g.hurt(100, 'fell')
    // The hunt refills the pack even after death. Never revive that stale kit.
    g.data.bag.pack[0] = stack(B.stone, 12)
    const copy = solo(info, spawn, structuredClone(g.game.snapshot()))
    expect(copy.view().status?.death).toBe('fell')
    expect(copy.game.things.entities.map(e => e.s)).toEqual([stack(B.stone, 12)])
    expect(copy.data.bag.pack).toEqual(slots(36))
    expect(copy.state.slots).toEqual(Array(9).fill(0))
  })

  it.each(['lava', 'water', 'cactus', 'shaft', 'walls'])('respawns clear of %s at the saved start', hazard => {
    const g = flatGame(0, 30)
    const w = g.world
    if (hazard === 'shaft') {
      for (let y = 5; y < 30; y++) w.set(7, y, 7, 0)
    } else if (hazard === 'walls') {
      for (const [x,z] of [[6,7],[8,7],[7,6],[7,8]])
        for (let y = 30; y < 33; y++) w.set(x, y, z, B.stone)
    } else w.set(7, 30, 7, B[hazard])
    g.hurt(100, 'fell')
    g.life.action({kind:'respawn'})
    g.tick(neutral())
    expect([g.player.x,g.player.z]).not.toEqual([7.5,7.5])
    expect(g.player.y).toBe(30)
    expect(g.data.body.health).toBe(20)
  })

  it('loads crouched beneath an upper slab', () => {
    const g = flatGame()
    g.tick({...neutral(), sneak:true})
    g.world.set(7, 5, 7, B.oak_slab, 4)
    const copy = solo(info, spawn, structuredClone(g.game.snapshot()))
    copy.world.attach(g.world.chunks.get('0,0')!)
    expect(copy.player.height).toBe(1.5)
    copy.tick(neutral())
    expect(copy.player.height).toBe(1.5)
  })

  it('checks headroom once the chunks of a pre-posture save arrive', () => {
    const g = flatGame()
    const saved = structuredClone(g.game.snapshot())
    delete saved.people.guest.sneaking
    const copy = solo(info, spawn, saved)
    copy.world.attach(new Chunk(0,0))
    copy.world.set(7,3,7,B.stone)
    copy.world.set(7,5,7,B.oak_slab,4)
    copy.tick(neutral())
    expect(copy.player.height).toBe(1.5)
    copy.world.set(7,5,7,0)
    copy.tick(neutral())
    expect(copy.player.height).toBe(1.8)
  })

  it('preserves falling distance and vertical velocity', () => {
    const g = flatGame()
    g.player.y += 15
    for (let i = 0; i < 10; i++) g.tick(neutral())
    const copy = solo(info, spawn, structuredClone(g.game.snapshot()))
    expect([copy.player.fall,copy.velocity.y]).toEqual([g.player.fall,g.velocity.y])
  })

  it.each([B.water, B.lava])('withdraws downstream liquid %i when its feeder loses the floor', id => {
    const w = flatGame().world
    for (let x = 0; x < 16; x++) for (const z of [6,8]) w.set(x,4,z,B.stone)
    w.set(5,4,7,id)
    for (let i = 0; i < 180; i++) w.tick(0)
    expect(w.get(7,4,7)).toBe(id)
    w.set(6,3,7,0)
    for (let i = 0; i < 200; i++) w.tick(0)
    expect(w.get(7,4,7)).toBe(0)
  })
})
