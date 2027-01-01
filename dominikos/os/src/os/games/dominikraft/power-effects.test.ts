import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { B, BLOCKS } from './core/blocks'
import { Chunk, index } from './core/chunk'
import { I, ITEMS, stack, wear, type Stack } from './core/items'
import { loot, ticks } from './core/mining'
import { P, baitTicks, emberArrowSeconds, featherFactor, finsFactor, guardCut, swiftFactor, tautFactor, thriftKeeps } from './core/powers'
import { World } from './core/world'
import { body } from './core/physics'
import { damage, hazards, vitals } from './core/vitals'
import { Creatures, type SavedCreature } from './creatures'
import { cleanCommon } from './trust'
import { catchOf } from './entities'
import { neutral, type Controls } from './game'
import { solo } from './solo.test-helper'

const at = (power: number, level: number) => power * 4 + level
const with_ = (id: number, ...p: [number, number][]): Stack => stack(id, 1, 0, p.map(([a, b]) => at(a, b)))
/** Numbers in order, then the last one for ever. */
const seq = (...n: number[]) => { let i = 0; return () => n[Math.min(i++, n.length - 1)] }
const lcg = (s = 1) => () => (s = (s * 16807) % 2147483647) / 2147483647

beforeEach(() => { vi.spyOn(Math, 'random').mockReturnValue(.3) })
afterEach(() => { vi.restoreAllMocks() })

/** A stone floor (top at y 5), the player at 8.5, 5, 8.5. */
function flat(fill?: (c: Chunk) => void) {
  const g = solo({ id: 'p', seed: 9, name: 'Powers', building: false, updated: 0 }, { x: 8.5, y: 5, z: 8.5 })
  for (let cx = -1; cx <= 1; cx++) for (let cz = -1; cz <= 1; cz++) {
    const c = new Chunk(cx, cz)
    c.ids.fill(B.stone, 0, 256 * 5)
    if (cx === 0 && cz === 0) fill?.(c)
    g.world.attach(c)
  }
  const ctl = (c: Partial<Controls> = {}): Controls => ({ ...neutral(), selected: 0, yaw: 0, pitch: -1.3, ...c })
  return { g, game: g.game, ctl, tick: (c: Partial<Controls> = {}) => g.tick(ctl(c)) }
}

describe('Swift', () => {
  it('digs faster by the table, only with a tool that suits the block', () => {
    for (const k of [1, 2, 3]) {
      expect(swiftFactor(k)).toBeCloseTo(1 + .3 * k * (k + 1))
      expect(ticks(B.stone, I.iron_pickaxe, false, false, k)).toBe(Math.ceil(1.5 * 30 / (ITEMS[I.iron_pickaxe].speed * swiftFactor(k))))
    }
    expect(ticks(B.stone, I.iron_pickaxe, false, false, 3)).toBeLessThan(ticks(B.stone, I.iron_pickaxe))
    // A pickaxe does not suit dirt, so Swift does nothing there; the hand has none to give.
    expect(ticks(B.dirt, I.iron_pickaxe, false, false, 3)).toBe(ticks(B.dirt, I.iron_pickaxe))
    expect(ticks(B.stone, 0, false, false, 0)).toBe(ticks(B.stone, 0))
  })
  it('breaks a block in fewer ticks in the hand, and changes neither wear nor damage', () => {
    const run = (tool: Stack) => {
      const t = flat()
      t.g.data.bag.pack[0] = tool
      const before = () => { let n = 0; for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) if (t.game.world.get(x, 4, z) === B.stone) n++; return n }
      const start = before()
      let n = 0
      while (before() === start && n < 400) { t.tick({ mine: true }); n++ }
      return { n, tool: t.g.data.bag.pack[0] }
    }
    const plain = run(stack(I.iron_pickaxe)), swift = run(with_(I.iron_pickaxe, [P.swift, 3]))
    expect(swift.n).toBeLessThan(plain.n / 2)
    expect(swift.tool.wear).toBe(plain.tool.wear)
    expect(ITEMS[swift.tool.id].damage).toBe(ITEMS[plain.tool.id].damage)
  })
})

describe('Sturdy', () => {
  it('lands a point of wear with chance 1.2/(strength+1.2)', () => {
    for (const k of [1, 2, 3]) {
      const chance = 1.2 / (k + 1.2)
      Math.random = seq(chance - .001) as () => number
      const kept = with_(I.iron_pickaxe, [P.sturdy, k]); wear(kept)
      expect(kept.wear).toBe(1)
      Math.random = seq(chance + .001) as () => number
      const spared = with_(I.iron_pickaxe, [P.sturdy, k]); wear(spared)
      expect(spared.wear).toBe(0)
    }
  })
  it('wears each point on its own and keeps the rate over many blows', () => {
    const r = lcg(7)
    Math.random = r as () => number
    for (const k of [1, 2, 3]) {
      const s = with_(I.iron_sword, [P.sturdy, k])
      for (let i = 0; i < 200; i++) wear(s, 2)
      expect(s.wear / 400).toBeCloseTo(1.2 / (k + 1.2), 1)
    }
  })
  it('does nothing else: a plain or other-powered tool wears in full, and nothing wears past breaking', () => {
    Math.random = seq(.99) as () => number
    const plain = stack(I.iron_pickaxe), other = with_(I.iron_pickaxe, [P.swift, 3])
    wear(plain, 3); wear(other, 3)
    expect([plain.wear, other.wear]).toEqual([3, 3])
    const last = with_(I.bow, [P.sturdy, 1]); Math.random = seq(0) as () => number
    last.wear = ITEMS[I.bow].uses - 1; wear(last)
    expect(last.id).toBe(0)
  })
  it('covers armour: a hit wears sturdy armour less', () => {
    const v = vitals(), worn = [with_(I.iron_chestplate, [P.sturdy, 3]), stack(I.iron_boots), stack(), stack()]
    worn[0] = with_(I.iron_chestplate, [P.sturdy, 3])
    Math.random = seq(.99) as () => number
    damage(v, worn, 6, 'x')
    expect(worn[0].wear).toBe(0)
    expect(worn[1].wear).toBe(1)
  })
})

describe('Plenty and Whole', () => {
  const pick = (...p: [number, number][]) => with_(I.iron_pickaxe, ...p)
  it('Plenty leaves placed contents and dirt alone', () => {
    for (const id of [B.flower_pot, B.grass, B.farmland])
      expect(loot(id, 1, I.iron_pickaxe, seq(.99), false, pick([P.plenty, 3]))).toEqual(loot(id, 1, I.iron_pickaxe, seq(.99)))
  })
  it('Whole cannot earn experience repeatedly from the same ore', () => {
    const { game } = flat(), pos = { x: 8, y: 5, z: 8 }
    for (const tool of [pick([P.whole, 1]), stack(I.iron_pickaxe)]) {
      game.world.set(8, 5, 8, B.diamond_ore)
      game.breakBlock(pos, tool.id, false, undefined, tool)
      expect(game.entities.all.some(e => e.kind === 'orb')).toBe(!tool.powers)
    }
  })
  it('Plenty multiplies what an ore gives, never what a block gives as itself', () => {
    const base = loot(B.coal_ore, 0, I.iron_pickaxe, seq(.5))
    expect(base).toEqual([stack(I.coal)])
    // count x (1 + max(0, floor(r*(s+2)) - 1))
    const by = (s: number, r: number) => loot(B.coal_ore, 0, I.iron_pickaxe, seq(r), false, pick([P.plenty, s]))[0].count
    expect([by(1, 0), by(1, .9), by(3, .2), by(3, .99)]).toEqual([1, 2, 1, 4])
    expect(by(2, .74)).toBe(1 + (Math.floor(.74 * 4) - 1))
    expect(loot(B.iron_ore, 0, I.iron_pickaxe, seq(.99), false, pick([P.plenty, 3]))[0].count).toBe(1)
    expect(loot(B.oak_log, 0, I.iron_axe, seq(.99), false, with_(I.iron_axe, [P.plenty, 3]))[0].count).toBe(1)
    const gravel = loot(B.gravel, 0, I.iron_shovel, seq(.05, .99), false, with_(I.iron_shovel, [P.plenty, 3]))
    expect(gravel.map(s => [s.id, s.count])).toEqual([[I.flint, 4]])
  })
  it('Plenty leaves a block the tool cannot harvest empty, and a blast alone', () => {
    expect(loot(B.diamond_ore, 0, I.wood_pickaxe, seq(.99), false, with_(I.wood_pickaxe, [P.plenty, 3]))).toEqual([])
    expect(loot(B.coal_ore, 0, 0, seq(.99), true, pick([P.plenty, 3]))[0].count).toBe(1)
  })
  it('Whole gives the block itself where it would give something else or nothing', () => {
    const whole = pick([P.whole, 1])
    const item = (id: number, meta = 0, held = I.iron_pickaxe) => loot(id, meta, held, seq(.99), false, with_(held, [P.whole, 1])).map(s => [s.id, s.count])
    expect(loot(B.stone, 0, I.iron_pickaxe, seq(.5)).map(s => s.id)).toEqual([I.cobblestone])
    for (const id of [B.stone, B.grass, B.coal_ore, B.diamond_ore, B.glass, B.ice, B.bookshelf, B.oak_leaves])
      expect(loot(id, 0, I.iron_pickaxe, seq(.99), false, whole).map(s => [s.id, s.count]), BLOCKS[id].key).toEqual([[id, 1]])
    // A coloured glass keeps its colour.
    const red = 3 << 4
    expect(item(B.coloured_glass, red)[0][0]).not.toBe(item(B.coloured_glass, 0)[0][0])
    // Still no free ore for a tool too weak for it.
    expect(loot(B.diamond_ore, 0, I.wood_pickaxe, seq(.5), false, with_(I.wood_pickaxe, [P.whole, 1]))).toEqual([])
    // Doors, beds, crops and tall plants are left as they were.
    for (const [id, meta] of [[B.oak_door, 0], [B.bed, 0], [B.crops, 7], [B.tall_grass, 0]] as const)
      expect(loot(id, meta, I.iron_pickaxe, seq(.5), false, whole)).toEqual(loot(id, meta, I.iron_pickaxe, seq(.5)))
  })
})

describe('blades', () => {
  /** A creature to hit: whatever the hand sends to hit() is kept. */
  function arena(sword: Stack) {
    const t = flat()
    const calls: unknown[][] = []
    t.game.creatures = { aim: () => ({ id: 1, distance: 1 }), tick() {}, views: () => [], hit: (...a: unknown[]) => { calls.push(a); return true } } as unknown as typeof t.game.creatures
    t.g.data.bag.pack[0] = sword
    t.tick({ mine: true })
    return calls[0]
  }
  it('Ember on a bow cannot burn by punching', () => {
    expect(arena(with_(I.bow, [P.ember, 2]))[5]).toBeUndefined()
  })
  it('Keen adds 0.75 a strength to the damage and nothing else', () => {
    const plain = arena(stack(I.iron_sword))
    for (const k of [1, 2, 3]) {
      const c = arena(with_(I.iron_sword, [P.keen, k]))
      expect(c[1]).toBeCloseTo((plain[1] as number) + .75 * k)
      expect(c[5]).toBeUndefined()
    }
    expect(plain[1]).toBe(ITEMS[I.iron_sword].damage)
    expect(plain[5]).toBeUndefined()
  })
  it('Shove adds 0.45 a strength of knockback, Ember burns 3 seconds a strength', () => {
    expect(arena(with_(I.iron_sword, [P.shove, 2]))[5]).toEqual({ knock: .9, burn: 0 })
    expect(arena(with_(I.iron_sword, [P.ember, 2]))[5]).toEqual({ knock: 0, burn: 6 })
    expect(arena(with_(I.iron_sword, [P.ember, 1], [P.shove, 1]))[5]).toEqual({ knock: .45, burn: 3 })
    expect(arena(with_(I.iron_sword, [P.keen, 1]))[5]).toBeUndefined()
  })
  it('a real creature is pushed further and set alight for the seconds given, and burns a point a second', () => {
    const saved = { v: 1 as const, nextId: 9, creatures: [1, 2, 3].map(id => ({ id, kind: 'cow', coat: 'default', baby: false, babyTicks: 0, tame: false,
      sitting: false, sheared: false, x: 8.5 + id * 6, y: 60, z: 8.5, yaw: 0, hp: 20, breedCd: 0, eggTimer: 8000 })) as SavedCreature[] }
    const hooks = { hurtPlayer: vi.fn(), drop: vi.fn(), shoot: vi.fn(), explode: vi.fn(), sound: vi.fn() }
    const c = new Creatures(71, hooks, 0, saved)
    const e = (id: number) => (c as unknown as { byId: Map<number, { hp: number; vel: { x: number }; fireTicks: number }> }).byId.get(id)!
    const from = (id: number) => ({ x: 8.5 + id * 6 - 3, y: 60, z: 8.5 })
    c.hit(1, 5, from(1))
    c.hit(2, 5, from(2), .45 + .45 * 2, true, 6)
    expect(e(1).vel.x).toBeCloseTo(.45); expect(e(2).vel.x).toBeCloseTo(.45 * 3)
    expect([e(1).fireTicks, e(2).fireTicks]).toEqual([0, 120])
    expect(e(1).hp).toBe(e(2).hp)
    const hp = e(2).hp
    const w = new World(42)
    for (let x = -2; x <= 3; x++) for (let z = -2; z <= 2; z++) { const ch = new Chunk(x, z); ch.ids.fill(B.stone, 0, 256 * 59); ch.ids.fill(B.grass, 256 * 59, 256 * 60); w.attach(ch) }
    const far = { body: Object.assign(body({ x: 40, y: 60, z: 40 }), { grounded: true }), eye: { x: 40, y: 61.6, z: 40 }, yaw: 0, held: '', sneaking: false, safe: false }
    for (let i = 0; i < 40; i++) c.tick(w, far, .5)
    expect(hp - e(2).hp).toBeGreaterThanOrEqual(1)
    expect(hp - e(2).hp).toBeLessThanOrEqual(3)
    expect(e(3).hp).toBe(10)
  })
})

describe('bows', () => {
  /** Shoots an arrow from a bow and gives back what it did to the creature it met. */
  function shot(bow: Stack) {
    const t = flat()
    const calls: unknown[][] = []
    t.game.creatures = { aim: () => ({ id: 1, distance: 0 }), tick() {}, views: () => [], hit: (...a: unknown[]) => { calls.push(a); return true } } as unknown as typeof t.game.creatures
    t.game.entities.shoot({ x: 8.5, y: 7, z: 8.5 }, { x: 0, y: 0, z: 1.2 }, 0, 'guest', bow)
    for (let i = 0; i < 12; i++) t.game.entities.tick()
    return calls[0]
  }
  it('Taut makes the arrow hit harder by 30% a strength, nothing else', () => {
    const plain = shot(stack(I.bow))
    expect(plain[1]).toBe(Math.ceil(1.2 * 2))
    for (const k of [1, 2, 3]) {
      const c = shot(with_(I.bow, [P.taut, k]))
      expect(c[1]).toBeCloseTo((plain[1] as number) * tautFactor(k))
      expect(c[5]).toBeUndefined()
    }
  })
  it('Ember sets what it hits alight for 4 seconds plus 2 for each strength above the first', () => {
    expect(emberArrowSeconds(1)).toBe(4); expect(emberArrowSeconds(2)).toBe(6)
    expect(shot(with_(I.bow, [P.ember, 1]))[5]).toEqual({ burn: 4 })
    expect(shot(with_(I.bow, [P.ember, 2]))[5]).toEqual({ burn: 6 })
    expect(shot(with_(I.bow, [P.ember, 2]))[1]).toBe(shot(stack(I.bow))[1])
    expect(shot(stack(I.bow))[5]).toBeUndefined()
  })
  it('keeps only real arrow effects through a world save', () => {
    const { game } = flat()
    game.shoot({ x: 8, y: 7, z: 8 }, { x: 0, y: 0, z: 1 }, 0, 'guest', with_(I.bow, [P.taut, 3], [P.ember, 2]))
    const saved = JSON.parse(JSON.stringify(game.snapshot().world))
    saved.things.entities.push({ ...saved.things.entities[0], taut: 100, burn: 99 })
    const [real, bad] = cleanCommon(saved).things!.entities
    expect(real).toMatchObject({ taut: tautFactor(3), burn: 6 })
    expect([bad.taut, bad.burn]).toEqual([undefined, undefined])
  })
  it('only a spent arrow can be picked up after a shot into the floor', () => {
    for (const keep of [false, true]) {
      const t = flat(), pack = t.g.data.bag.pack
      pack[0] = keep ? with_(I.bow, [P.thrift, 3]) : stack(I.bow)
      pack[1] = stack(I.arrow, 10)
      for (let i = 0; i < 25; i++) t.tick({ place: true, pitch: -1.56 })
      t.tick()
      expect(pack[1].count).toBe(keep ? 10 : 9)
      for (let i = 0; i < 15; i++) t.tick()
      expect(pack[1].count).toBe(10)
    }
  })
  it('Thrift keeps the arrow with chance strength/(strength+1) and only then', () => {
    expect(thriftKeeps(3)).toBe(.75)
    const left = (bow: Stack, r: number) => {
      Math.random = () => r
      const t = flat()
      t.g.data.bag.pack[0] = bow
      t.g.data.bag.pack[1] = stack(I.arrow, 10)
      for (let i = 0; i < 25; i++) t.tick({ place: true })
      t.tick()
      return t.g.data.bag.pack[1].count
    }
    expect(left(stack(I.bow), .1)).toBe(9)
    expect(left(with_(I.bow, [P.thrift, 3]), .74)).toBe(10)
    expect(left(with_(I.bow, [P.thrift, 3]), .76)).toBe(9)
    expect(left(with_(I.bow, [P.taut, 3]), .1)).toBe(9)
  })
})

describe('armour', () => {
  const kit = (...each: (Stack)[]) => [each[0] ?? stack(), each[1] ?? stack(), each[2] ?? stack(), each[3] ?? stack()]
  const lost = (worn: Stack[], physical = true, amount = 10) => {
    const v = vitals()
    damage(v, worn, amount, 'hit', physical)
    return 20 - v.health
  }
  it('Guard takes 3.5% a strength on each piece off a blow, at most 56%', () => {
    const plain = kit(stack(I.iron_helmet), stack(I.iron_chestplate), stack(I.iron_leggings), stack(I.iron_boots))
    const guarded = (k: number) => kit(with_(I.iron_helmet, [P.guard, k]), with_(I.iron_chestplate, [P.guard, k]), with_(I.iron_leggings, [P.guard, k]), with_(I.iron_boots, [P.guard, k]))
    expect(lost(guarded(3))).toBeCloseTo(lost(plain) * (1 - 12 * .035))
    expect(lost(kit(with_(I.iron_helmet, [P.guard, 2])))).toBeCloseTo(lost(kit(stack(I.iron_helmet))) * (1 - .07))
    expect(guardCut(99)).toBe(.56)
    expect(guardCut(16)).toBeCloseTo(.56)
    // The same wear as without it.
    const a = guarded(3), b = kit(stack(I.iron_helmet), stack(I.iron_chestplate), stack(I.iron_leggings), stack(I.iron_boots))
    lost(a); lost(b)
    expect(a.map(s => s.wear)).toEqual(b.map(s => s.wear))
  })
  it('Guard does not reduce starving, fire, falls or the void', () => {
    const worn = kit(with_(I.iron_helmet, [P.guard, 3]), with_(I.iron_chestplate, [P.guard, 3]))
    const bare = kit(stack(I.iron_helmet), stack(I.iron_chestplate))
    expect(lost(worn, false)).toBe(lost(bare, false))
    const v = vitals(); v.food = 0; v.saturation = 0
    const hurts: number[] = []
    const w = new World(1); const c = new Chunk(0, 0); w.attach(c)
    const p = body({ x: 8.5, y: -20, z: 8.5 })
    hazards(w, p, v, false, 0, n => hurts.push(n), worn)
    expect(hurts[0]).toBe(100)
  })
  it('Feather takes 18% a strength off a fall, and nothing off a blow or a swim', () => {
    const w = new World(1), ch = new Chunk(0, 0); ch.ids.fill(B.stone, 0, 256 * 3); w.attach(ch)
    const fall = (boots: Stack, n = 10) => {
      const out: number[] = []
      hazards(w, Object.assign(body({ x: 8.5, y: 4, z: 8.5 }), { grounded: true }), vitals(), false, n, a => out.push(a), kit(stack(), stack(), stack(), boots))
      return out[0]
    }
    const plain = fall(stack(I.iron_boots))
    expect(plain).toBe(7)
    for (const k of [1, 2, 3]) expect(fall(with_(I.iron_boots, [P.feather, k]))).toBeCloseTo(7 * featherFactor(k))
    expect(featherFactor(3)).toBeCloseTo(.46)
    expect(lost(kit(stack(), stack(), stack(), with_(I.iron_boots, [P.feather, 3])))).toBe(lost(kit(stack(), stack(), stack(), stack(I.iron_boots))))
  })
  it('Gills makes breath run out (strength+1) times slower and does nothing out of the water', () => {
    const w = new World(1), ch = new Chunk(0, 0); ch.ids.fill(B.stone, 0, 256 * 3); w.attach(ch)
    const swim = (worn: Stack | Stack[], ticks: number, wet = true) => {
      const v = vitals(), p = body({ x: 8.5, y: 5, z: 8.5 })
      if (!wet) v.breath = 100
      for (let i = 0; i < ticks; i++) { w.time = i; hazards(w, p, v, wet, 0, () => {}, Array.isArray(worn) ? worn : kit(worn)) }
      return v.breath
    }
    expect(swim(stack(I.iron_helmet), 120)).toBe(300 - 120)
    for (const k of [1, 2, 3]) expect(swim(with_(I.iron_helmet, [P.gills, k]), 120)).toBe(300 - 120 / (k + 1))
    expect(swim(with_(I.iron_helmet, [P.gills, 3]), 10, false)).toBe(140)
    // Only a helmet counts: the same power on boots slows nothing.
    expect(swim(kit(stack(I.iron_helmet), stack(), stack(), with_(I.iron_boots, [P.gills, 3])), 120)).toBe(300 - 120)
  })
})

describe('Fins', () => {
  /** A pool two blocks deep on a stone floor, or just the floor. */
  const run = (boots: Stack | undefined, wet: boolean, c: Partial<Controls>) => {
    const t = flat(ch => { if (wet) for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) { ch.ids[index(x, 5, z)] = B.water; ch.ids[index(x, 6, z)] = B.water } })
    if (boots) t.g.data.bag.armour[3] = boots
    t.game.people.get('guest')!.player.z = 1.5
    const z0 = t.game.people.get('guest')!.player.z
    for (let i = 0; i < 30; i++) t.tick({ forward: 1, pitch: 0, yaw: Math.PI, ...c })
    const p = t.game.people.get('guest')!.player
    return { d: Math.abs(p.z - z0), water: p.water }
  }
  it('moves a tenth faster a strength in water, walking, sneaking and sprinting', () => {
    for (const c of [{}, { sneak: true }, { sprint: true }]) {
      const plain = run(stack(I.iron_boots), true, c)
      expect(plain.water).toBe(true)
      for (const k of [1, 2, 3]) expect(run(with_(I.iron_boots, [P.fins, k]), true, c).d / plain.d).toBeCloseTo(finsFactor(k), 1)
    }
  })
  it('does nothing on land', () => {
    for (const c of [{}, { sprint: true }, { sneak: true }])
      expect(run(with_(I.iron_boots, [P.fins, 3]), false, c).d).toBe(run(stack(I.iron_boots), false, c).d)
  })
})

describe('rods', () => {
  const EAST = Math.PI / 2
  function lake() {
    const t = flat(c => { for (let x = 8; x < 16; x++) for (let z = 0; z < 16; z++) c.ids[index(x, 4, z)] = B.water })
    t.g.data.bag.pack[0] = stack(I.fishing_rod)
    const float = () => t.game.entities.floats.get('guest')
    const cast = (rod: Stack) => {
      t.g.data.bag.pack[0] = rod
      t.tick({ place: true, yaw: EAST, pitch: -.3 })
      for (let i = 0; i < 60 && float()?.state === 'fly'; i++) t.tick({ yaw: EAST, pitch: -.3 })
      return float()!
    }
    return { ...t, float, cast }
  }
  it('Bait makes the wait for a bite 4 seconds a strength shorter, at least 1 second', () => {
    const wait = (rod: Stack) => lake().cast(rod).wait
    const plain = wait(stack(I.fishing_rod))
    expect(plain).toBe(100 + Math.floor(.3 * 501))
    expect(wait(with_(I.fishing_rod, [P.bait, 1]))).toBe(plain - baitTicks(1))
    expect(wait(with_(I.fishing_rod, [P.bait, 2]))).toBe(plain - 160)
    expect(wait(with_(I.fishing_rod, [P.bait, 3]))).toBe(20)
    expect(wait(with_(I.fishing_rod, [P.tidegift, 3]))).toBe(plain)
  })
  it('Tidegift moves 2.5 points a strength from junk to good finds and leaves fish alone', () => {
    const kinds = (tide: number) => {
      const r = lcg(3), n = { fish: 0, mud: 0, junk: 0, good: 0 }
      const junk = [I.stick, I.bone, I.string, I.leather, I.bowl]
      for (let i = 0; i < 40000; i++) {
        const id = catchOf(r, tide).id
        if (id === I.silverfin) n.fish++; else if (id === I.mudgill) n.mud++; else if (junk.includes(id)) n.junk++; else n.good++
      }
      return Object.fromEntries(Object.entries(n).map(([k, v]) => [k, v / 40000]))
    }
    const base = kinds(0), three = kinds(3)
    expect(base.good).toBeCloseTo(.05, 2); expect(three.good).toBeCloseTo(.125, 2)
    expect(three.junk).toBeCloseTo(.075, 2)
    expect(three.fish).toBeCloseTo(base.fish, 2); expect(three.mud).toBeCloseTo(base.mud, 2)
    expect(catchOf(seq(.9, .99), 3).id).toBe(I.diamond)
    expect(catchOf(seq(.9, .99), 0).id).toBe(I.bowl)
  })
  it('the rod in the hand decides what is pulled in', () => {
    const land = (rod: Stack) => {
      const t = lake()
      const f = t.cast(rod)
      f.bite = 10
      Math.random = () => .9
      t.tick({ place: true, yaw: EAST, pitch: -.3 })
      return t.game.entities.all.find(e => e.kind === 'item')?.s.id
    }
    expect(land(stack(I.fishing_rod))).toBe(I.bowl)
    expect(land(with_(I.fishing_rod, [P.tidegift, 3]))).toBe(I.diamond)
  })
})

describe('the table of numbers', () => {
  it('keeps Sturdy on the id wear() reads', () => { expect(P.sturdy).toBe(1) })
})
