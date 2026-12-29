import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { B } from '../core/blocks'
import { Chunk } from '../core/chunk'
import { body } from '../core/physics'
import { World } from '../core/world'
import { Creatures, type CreatureHooks, type PlayerInfo, type SavedCreature } from './index'
import { findPath } from './path'

function makeFlatWorld(radius = 2, surface = B.grass, yFloor = 60): World {
  const w = new World(42)
  for (let cx = -radius; cx <= radius; cx++) {
    for (let cz = -radius; cz <= radius; cz++) {
      const c = new Chunk(cx, cz)
      c.ids.fill(B.stone, 0, 256 * (yFloor - 2))
      c.ids.fill(B.dirt, 256 * (yFloor - 2), 256 * (yFloor - 1))
      c.ids.fill(surface, 256 * (yFloor - 1), 256 * yFloor)
      w.attach(c)
    }
  }
  return w
}

function makePlayer(x = 8.5, y = 60, z = 8.5, extra?: Partial<PlayerInfo>): PlayerInfo {
  const b = body({ x, y, z })
  b.grounded = true
  return {
    body: b,
    eye: { x, y: y + 1.62, z },
    yaw: 0,
    held: '',
    sneaking: false,
    safe: false,
    ...extra,
  }
}

function makeHooks() {
  return {
    hurtPlayer: vi.fn(),
    drop: vi.fn(),
    shoot: vi.fn(),
    explode: vi.fn(),
    sound: vi.fn(),
  } satisfies CreatureHooks
}

function savedOf(list: Partial<SavedCreature>[]): { v: 1; nextId: number; creatures: SavedCreature[] } {
  return {
    v: 1,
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

describe('A* pathfinding and hazard avoidance', () => {
  it('routes around lava, cactus, and deep drops (>3 blocks) within 200 cells', () => {
    const w = makeFlatWorld(1, B.grass, 60)
    // Put a lava + cactus wall across z=8 from x=5..10, leaving a gap at x=11
    for (let x = 5; x <= 10; x++) {
      w.set(x, 59, 8, B.lava)
    }
    w.set(4, 60, 8, B.cactus)
    // Dig a 5-block drop pit at x=12, z=8
    for (let y = 55; y <= 59; y++) w.set(12, y, 8, B.air)

    const p = findPath(
      w,
      { x: 8.5, y: 60, z: 6.5 },
      { x: 8.5, y: 60, z: 10.5 },
      { height: 1.4, stepUp: 1, maxDrop: 3, allowWater: false, climbs: false, maxNodes: 200 },
    )
    expect(p.length).toBeGreaterThan(2)
    for (const step of p) {
      const ix = Math.floor(step.x)
      const iy = Math.floor(step.y)
      const iz = Math.floor(step.z)
      expect(w.get(ix, iy - 1, iz)).not.toBe(B.lava)
      expect(w.get(ix, iy, iz)).not.toBe(B.cactus)
      expect(iy).toBeGreaterThanOrEqual(57)
    }
  })

  it('steps up 1 block for normal creatures and 2 blocks for goats', () => {
    const w = makeFlatWorld(1, B.grass, 60)
    for (let x = 2; x <= 14; x++) {
      w.set(x, 60, 9, B.stone)
      w.set(x, 61, 10, B.stone)
      w.set(x, 60, 10, B.stone)
    }
    const cowPath = findPath(
      w,
      { x: 8.5, y: 60, z: 7.5 },
      { x: 8.5, y: 62, z: 10.5 },
      { height: 1.4, stepUp: 1, maxDrop: 3, allowWater: false, climbs: false },
    )
    expect(cowPath.some((pt) => pt.y === 61)).toBe(true)

    // 2-block cliff at z=9: goat can climb it directly
    for (let x = 2; x <= 14; x++) w.set(x, 61, 9, B.stone)
    const goatPath = findPath(
      w,
      { x: 8.5, y: 60, z: 7.5 },
      { x: 8.5, y: 62, z: 9.5 },
      { height: 1.35, stepUp: 2, maxDrop: 3, allowWater: false, climbs: false },
    )
    expect(goatPath.some((pt) => pt.y === 62)).toBe(true)
  })
})

describe('Creatures spawning, herds, and determinism', () => {
  it('spawns deterministic herds of 2 to 4 on grass in light and respects passive cap', () => {
    const w = makeFlatWorld(2, B.grass, 60)
    const a = new Creatures(1234, makeHooks(), 10)
    const b = new Creatures(1234, makeHooks(), 10)
    a.herd(w, 0, 0)
    b.herd(w, 0, 0)

    const va = a.view()
    const vb = b.view()
    expect(va.length).toBeGreaterThanOrEqual(2)
    expect(va.length).toBeLessThanOrEqual(4)
    expect(va).toEqual(vb)

    for (let cx = -2; cx <= 2; cx++) {
      for (let cz = -2; cz <= 2; cz++) a.herd(w, cx, cz)
    }
    expect(a.view().length).toBeLessThanOrEqual(12)
  })

  it('spawns hostiles in the dark 20 to 48 blocks away, respects limit, and despawns when far', () => {
    const w = makeFlatWorld(4, B.stone, 60)
    const hooks = makeHooks()
    const c = new Creatures(99, hooks, 4)
    const player = makePlayer(0.5, 60, 0.5)
    // Midnight: day = 0.75 => daylight = 0
    for (let t = 0; t < 240; t++) c.tick(w, player, 0.75)

    const hostiles = c.view()
    expect(hostiles.length).toBeGreaterThan(0)
    expect(hostiles.length).toBeLessThanOrEqual(4)
    for (const h of hostiles) {
      const d = Math.hypot(h.x - player.body.x, h.y - player.body.y, h.z - player.body.z)
      expect(d).toBeGreaterThanOrEqual(18) // moved slightly since spawning >= 20
      expect(d).toBeLessThanOrEqual(52)
    }

    // Move player far away (> 64 blocks) and tick to despawn
    const farPlayer = makePlayer(100, 60, 100)
    for (let t = 0; t < 40; t++) c.tick(w, farPlayer, 0.75)
    expect(c.view().length).toBe(0)
  })
})

describe('Day creature character, feeding, breeding, and interactions', () => {
  it('follows favourite food and breeds a baby that grows up in 5 minutes (6000 ticks)', () => {
    const w = makeFlatWorld(1, B.grass, 60)
    const hooks = makeHooks()
    const c = new Creatures(
      7,
      hooks,
      0,
      savedOf([
        { id: 1, kind: 'cow', x: 6.5, y: 60, z: 8.5 },
        { id: 2, kind: 'cow', x: 8.5, y: 60, z: 8.5 },
      ]),
    )

    // Hold wheat at z=14 -> cows move toward player
    const pWheat = makePlayer(7.5, 60, 14.5, { held: 'wheat' })
    const startZ = c.view()[0].z
    for (let t = 0; t < 30; t++) c.tick(w, pWheat, 0.25)
    expect(c.view()[0].z).toBeGreaterThan(startZ + 0.5)

    // Feed both cows wheat -> baby spawns
    expect(c.use(1, 'wheat')).toEqual({ used: true, consume: true })
    expect(c.use(2, 'wheat')).toEqual({ used: true, consume: true })
    for (let t = 0; t < 60; t++) c.tick(w, makePlayer(20, 60, 20), 0.25)

    const baby = c.view().find((v) => v.baby)
    expect(baby).toBeDefined()
    expect(baby?.kind).toBe('cow')

    // Fast-forward growth via save/restore near 5 minutes (6000 ticks)
    const snap = c.save() as { v: 1; nextId: number; creatures: SavedCreature[] }
    const savedBaby = snap.creatures.find((s) => s.baby)!
    expect(savedBaby.babyTicks).toBeGreaterThan(5900)
    expect(savedBaby.babyTicks).toBeLessThanOrEqual(6000)
    savedBaby.babyTicks = 5
    const c2 = new Creatures(7, hooks, 0, snap)
    for (let t = 0; t < 6; t++) c2.tick(w, makePlayer(20, 60, 20), 0.25)
    expect(c2.view().find((v) => v.id === savedBaby.id)?.baby).toBe(false)
  })

  it('shears sheep for 1-3 coloured wool, regrows wool on graze, and milks cows/goats', () => {
    const w = makeFlatWorld(1, B.grass, 60)
    const hooks = makeHooks()
    const c = new Creatures(
      11,
      hooks,
      0,
      savedOf([
        { id: 1, kind: 'sheep', coat: 'blue', x: 8.5, y: 60, z: 8.5 },
        { id: 2, kind: 'cow', x: 5.5, y: 60, z: 8.5 },
        { id: 3, kind: 'goat', coat: 'white', x: 11.5, y: 60, z: 8.5 },
      ]),
    )

    expect(c.use(1, 'shears')).toEqual({ used: true })
    expect(c.view().find((v) => v.id === 1)?.sheared).toBe(true)
    expect(hooks.drop).toHaveBeenCalledWith('blue_wool', expect.any(Number), expect.any(Object))
    const woolCount = hooks.drop.mock.calls[0][1]
    expect(woolCount).toBeGreaterThanOrEqual(1)
    expect(woolCount).toBeLessThanOrEqual(3)

    // Milking cow & goat
    expect(c.use(2, 'bucket')).toEqual({ used: true, consume: true, gives: 'milk_bucket' })
    expect(c.use(3, 'bucket')).toEqual({ used: true, consume: true, gives: 'milk_bucket' })

    // Tick long enough for sheared sheep on grass to graze and regrow wool
    const far = makePlayer(25, 60, 25)
    for (let t = 0; t < 500; t++) {
      c.tick(w, far, 0.25)
      if (!c.view().find((v) => v.id === 1)?.sheared) break
    }
    expect(c.view().find((v) => v.id === 1)?.sheared).toBe(false)
  })

  it('chickens fall slowly while flapping and lay eggs; capybaras bathe in water', () => {
    const w = makeFlatWorld(1, B.grass, 60)
    // Make a 3x3 water pool for the capybara
    for (let x = 10; x <= 12; x++) {
      for (let z = 10; z <= 12; z++) w.set(x, 59, z, B.water)
    }
    const hooks = makeHooks()
    const c = new Creatures(
      21,
      hooks,
      0,
      savedOf([
        { id: 1, kind: 'chicken', x: 4.5, y: 68, z: 4.5, eggTimer: 10 },
        { id: 2, kind: 'capybara', x: 11.5, y: 59.5, z: 11.5 },
      ]),
    )
    const p = makePlayer(22, 60, 22)
    let flapped = false
    for (let t = 0; t < 15; t++) {
      c.tick(w, p, 0.25)
      const ch = c.view().find((v) => v.id === 1)!
      if (ch.pose > 0.2) flapped = true
    }
    const chAfter = c.view().find((v) => v.id === 1)!
    expect(flapped).toBe(true)
    expect(chAfter.y).toBeGreaterThan(64) // fell slowly, not normal gravity
    expect(hooks.drop).toHaveBeenCalledWith('egg', 1, expect.any(Object))

    const capy = c.view().find((v) => v.id === 2)!
    expect(capy.pose).toBeGreaterThan(0.5) // bathing in water
  })

  it('goat rams a player standing still in front of it for half a heart', () => {
    const w = makeFlatWorld(1, B.grass, 60)
    const hooks = makeHooks()
    // Goat at z=4 facing south (+Z => yaw = Math.PI) toward player at z=9
    const c = new Creatures(
      31,
      hooks,
      0,
      savedOf([{ id: 1, kind: 'goat', x: 8.5, y: 60, z: 4.5, yaw: Math.PI }]),
    )
    const stillPlayer = makePlayer(8.5, 60, 9.0)
    for (let t = 0; t < 260; t++) {
      c.tick(w, stillPlayer, 0.25)
      if (hooks.hurtPlayer.mock.calls.length > 0) break
    }
    expect(hooks.hurtPlayer).toHaveBeenCalledWith(1, expect.any(Object), 'goat')
  })

  it('cat sits on chests/beds and drives fizzlers away; tame dog sits, teleports, and defends owner', () => {
    const w = makeFlatWorld(1, B.grass, 60)
    w.set(6, 60, 6, B.chest)
    const hooks = makeHooks()
    const c = new Creatures(
      41,
      hooks,
      0,
      savedOf([
        { id: 1, kind: 'cat', coat: 'tabby', x: 6.5, y: 60, z: 7.4 },
        { id: 2, kind: 'fizzler', x: 8.5, y: 60, z: 7.4 },
        { id: 3, kind: 'dog', coat: 'golden', x: 2.5, y: 60, z: 2.5 },
        { id: 4, kind: 'shambler', x: 3.5, y: 60, z: 3.2, hp: 20 },
      ]),
    )

    // Tame dog with bone, toggle sit/stand
    expect(c.use(3, 'bone')).toEqual({ used: true, consume: true })
    expect(c.view().find((v) => v.id === 3)?.tame).toBe(true)
    expect(c.use(3, '')).toEqual({ used: true })
    expect(c.view().find((v) => v.id === 3)?.sitting).toBe(true)
    expect(c.use(3, '')).toEqual({ used: true })
    expect(c.view().find((v) => v.id === 3)?.sitting).toBe(false)

    // Tick at night: fizzler flees cat, shambler hurts player, dog fights shambler!
    const player = makePlayer(3.5, 60, 4.2)
    const fizzStartX = c.view().find((v) => v.id === 2)!.x
    for (let t = 0; t < 80; t++) c.tick(w, player, 0.75)

    const fizzNow = c.view().find((v) => v.id === 2)!
    expect(fizzNow.x).toBeGreaterThan(fizzStartX + 1.5) // fled away from cat
    expect(fizzNow.fuse).toBe(0)

    const shamblerNow = c.view().find((v) => v.id === 4)
    expect(!shamblerNow || shamblerNow.hurt > 0 || (c.save() as { creatures: SavedCreature[] }).creatures.find((s) => s.id === 4)!.hp < 20).toBe(true)

    // Cat eventually hops onto nearby chest and sits
    for (let t = 0; t < 100; t++) {
      c.tick(w, makePlayer(14, 60, 14), 0.25)
      if (c.view().find((v) => v.id === 1)?.sitting) break
    }
    expect(c.view().find((v) => v.id === 1)?.sitting).toBe(true)

    // Dog teleports when player moves > 16 blocks away
    const farP = makePlayer(25, 60, 25)
    c.tick(w, farP, 0.25)
    const dogPos = c.view().find((v) => v.id === 3)!
    expect(Math.hypot(dogPos.x - farP.body.x, dogPos.z - farP.body.z)).toBeLessThan(8)
  })
})

describe('Hostile creatures, combat, drops, and save/load', () => {
  it('bone archer shoots every 2s, undead burn in sun, cave spider is peaceful by day', () => {
    const w = makeFlatWorld(1, B.grass, 60)
    const hooks = makeHooks()
    const c = new Creatures(
      51,
      hooks,
      0,
      savedOf([
        { id: 1, kind: 'bone_archer', x: 8.5, y: 60, z: 14.5 },
        { id: 2, kind: 'cave_spider', x: 8.5, y: 60, z: 5.5 },
      ]),
    )
    const player = makePlayer(8.5, 60, 4.5)

    // Night: bone archer shoots after 40 ticks (2s)
    for (let t = 0; t < 45; t++) c.tick(w, player, 0.75)
    expect(hooks.shoot).toHaveBeenCalledTimes(1)

    // Noon: cave spider stops attacking when peaceful by day, shambler burns in sun
    hooks.hurtPlayer.mockClear()
    const spiderOnly = new Creatures(
      52,
      hooks,
      0,
      savedOf([
        { id: 1, kind: 'cave_spider', x: 8.5, y: 60, z: 5.3 },
        { id: 2, kind: 'shambler', x: -12.5, y: 60, z: -12.5, hp: 20 },
      ]),
    )
    for (let t = 0; t < 60; t++) spiderOnly.tick(w, makePlayer(8.5, 60, 4.5), 0.25)
    expect(hooks.hurtPlayer).not.toHaveBeenCalled()
    const shamHp = (spiderOnly.save() as { creatures: SavedCreature[] }).creatures.find((s) => s.id === 2)!.hp
    expect(shamHp).toBeLessThan(20) // burned in sun
  })

  it('fizzler hisses within 3 blocks, stops past 7 blocks, and explodes after 1.5s', () => {
    const w = makeFlatWorld(1, B.grass, 60)
    const hooks = makeHooks()
    const c = new Creatures(
      61,
      hooks,
      0,
      savedOf([{ id: 1, kind: 'fizzler', x: 8.5, y: 60, z: 8.5 }]),
    )

    // Within 3 blocks for 15 ticks -> fuse starts hissing
    const close = makePlayer(8.5, 60, 10.5)
    for (let t = 0; t < 15; t++) c.tick(w, close, 0.75)
    expect(c.view()[0].fuse).toBeGreaterThan(0.3)
    expect(hooks.sound).toHaveBeenCalledWith('fuse', expect.any(Object), expect.any(Number))

    // Back off past 7 blocks -> defuses
    const far = makePlayer(8.5, 60, 18.0)
    for (let t = 0; t < 20; t++) c.tick(w, far, 0.75)
    expect(c.view()[0].fuse).toBe(0)
    expect(hooks.explode).not.toHaveBeenCalled()

    // Return close for 35 ticks -> explodes with power 3
    for (let t = 0; t < 35; t++) c.tick(w, close, 0.75)
    expect(hooks.explode).toHaveBeenCalledWith(expect.any(Object), 3)
    expect(c.view().length).toBe(0)
  })

  it('supports aim, hit invulnerability, knockback, cooked meat when burned, blast, and save/restore', () => {
    const w = makeFlatWorld(1, B.grass, 60)
    const hooks = makeHooks()
    const c = new Creatures(
      71,
      hooks,
      0,
      savedOf([
        { id: 1, kind: 'cow', x: 8.5, y: 60, z: 5.5, hp: 10 },
        { id: 2, kind: 'pig', x: 3.5, y: 60, z: 3.5, hp: 10 },
      ]),
    )

    // Aim ray from (8.5, 60.8, 8.5) looking north (0, 0, -1) hits cow at z=5.5
    const aimed = c.aim({ x: 8.5, y: 60.8, z: 8.5 }, { x: 0, y: 0, z: -1 }, 4.5)
    expect(aimed?.id).toBe(1)
    expect(aimed!.distance).toBeLessThan(3.5)

    // Hit + 0.5s invulnerability
    expect(c.hit(1, 5, { x: 8.5, y: 60, z: 8.5 })).toBe(true)
    expect(c.hit(1, 5, { x: 8.5, y: 60, z: 8.5 })).toBe(false) // invulnerable
    const p = makePlayer(20, 60, 20)
    for (let t = 0; t < 10; t++) c.tick(w, p, 0.25)

    // Put lava at pig's feet so it catches fire and dies burned -> drops cooked_pork
    const pigNow = c.view().find((v) => v.id === 2)!
    w.set(Math.floor(pigNow.x), Math.floor(pigNow.y), Math.floor(pigNow.z), B.lava)
    for (let t = 0; t < 190; t++) c.tick(w, p, 0.25)
    expect(hooks.drop.mock.calls.some((call) => call[0] === 'cooked_pork')).toBe(true)

    // Kill cow via blast -> tips over for 1s (20 ticks) then drops leather & beef
    const cowPos = c.view().find((v) => v.id === 1)!
    c.blast({ x: cowPos.x, y: cowPos.y, z: cowPos.z }, 3)
    expect(c.view().find((v) => v.id === 1)?.death).toBe(0)
    for (let t = 0; t < 10; t++) c.tick(w, p, 0.25)
    expect(c.view().find((v) => v.id === 1)?.death).toBeGreaterThan(0.4)
    for (let t = 0; t < 15; t++) c.tick(w, p, 0.25)
    expect(c.view().find((v) => v.id === 1)).toBeUndefined()
    expect(hooks.drop.mock.calls.some((call) => call[0] === 'beef')).toBe(true)
    expect(hooks.drop.mock.calls.some((call) => call[0] === 'leather')).toBe(true)

    // Save/restore round-trip
    const cOrig = new Creatures(81, hooks, 5, savedOf([{ id: 7, kind: 'sheep', coat: 'red', sheared: true, x: 6.5, y: 60, z: 6.5 }]))
    const restored = new Creatures(81, hooks, 5, JSON.parse(JSON.stringify(cOrig.save())))
    expect(restored.view()).toEqual(cOrig.view())
  })
})

describe('Performance and naming hygiene', () => {
  it('simulates 30 creatures well under 1 ms/tick on average (measured with a wide limit)', () => {
    const w = makeFlatWorld(2, B.grass, 60)
    const kinds = ['cow', 'pig', 'sheep', 'chicken', 'goat', 'capybara', 'cat', 'dog', 'shambler', 'bone_archer', 'cave_spider', 'fizzler'] as const
    const initial: Partial<SavedCreature>[] = []
    for (let i = 0; i < 30; i++) {
      const ang = (i / 30) * Math.PI * 2
      const r = 6 + (i % 5) * 3
      initial.push({
        id: i + 1,
        kind: kinds[i % kinds.length],
        x: 8.5 + Math.cos(ang) * r,
        y: 60,
        z: 8.5 + Math.sin(ang) * r,
      })
    }
    const c = new Creatures(999, makeHooks(), 20, savedOf(initial))
    const p = makePlayer(8.5, 60, 8.5)

    // Warmup
    for (let t = 0; t < 20; t++) c.tick(w, p, 0.75)

    const ticks = 200
    const t0 = performance.now()
    for (let t = 0; t < ticks; t++) c.tick(w, p, 0.75)
    const avgMs = (performance.now() - t0) / ticks
    // Wide CI-safe assertion while verifying fast simulation (< 1ms target on normal hardware)
    expect(avgMs).toBeLessThan(5)
  })

  it('contains zero forbidden words in creatures/ files', () => {
    const dir = path.dirname(fileURLToPath(import.meta.url))
    const banned = [
      'bWluZWNyYWZ0',
      'bW9qYW5n',
      'Y3JlZXBlcg==',
      'c3RldmU=',
      'bmV0aGVy',
      'ZW5kZXI=',
      'cmVkc3RvbmU=',
    ].map((s) => Buffer.from(s, 'base64').toString('utf8'))
    const re = new RegExp(`\\b(${banned.join('|')})\\b|${banned[0]}|${banned[1]}`, 'i')
    for (const file of fs.readdirSync(dir)) {
      if (!file.endsWith('.ts')) continue
      const content = fs.readFileSync(path.join(dir, file), 'utf8')
      expect(re.test(content), `forbidden word in ${file}`).toBe(false)
      expect(re.test(file), `forbidden word in filename ${file}`).toBe(false)
    }
  })
})
