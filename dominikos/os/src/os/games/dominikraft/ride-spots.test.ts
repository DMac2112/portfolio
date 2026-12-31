import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { B, SOLID } from './core/blocks'
import { Chunk, index } from './core/chunk'
import { random } from './core/noise'
import type { SavedCreature } from './creatures'
import { Game, neutral, type Controls, type Info } from './game'
import { board as sit } from './ride'
import { cleanCharacter } from './trust'
import { wildlife } from './wildlife'
import { pack, unpack } from './worldfile'

beforeEach(() => { vi.spyOn(Math, 'random').mockImplementation(random(31)) })
afterEach(() => { vi.restoreAllMocks() })

const open: Info = { id: 'w', name: 'Field', seed: 782, building: false, updated: 1, open: true, version: 2 }
/** Grass at y 4 (land at y 5) over 5 by 5 chunks; a lake x 4..15, z -13..-7, three deep. */
function land() {
  const out: Chunk[] = []
  for (let cx = -2; cx <= 2; cx++) for (let cz = -2; cz <= 2; cz++) {
    const c = new Chunk(cx, cz)
    c.ids.fill(B.stone, 0, 256 * 4)
    c.ids.fill(B.grass, 256 * 4, 256 * 5)
    if (cx === 0 && cz === -1) for (let y = 2; y <= 4; y++) for (let z = 3; z <= 9; z++) for (let x = 4; x <= 15; x++) c.ids[index(x, y, z)] = B.water
    out.push(c)
  }
  return out
}
/** One lone chunk of land, for the edges of the world. */
function lone() {
  const c = new Chunk(0, 0)
  c.ids.fill(B.stone, 0, 256 * 4)
  c.ids.fill(B.grass, 256 * 4, 256 * 5)
  return [c]
}
function table(info: Info = open, chunks: Chunk[] = land(), edit: (g: Game) => void = () => {}) {
  const g = new Game({ ...info }, { x: 8.5, y: 5, z: 8.5 })
  for (const c of chunks) g.world.attach(c)
  g.creatures = wildlife(g, -2)
  g.join('a', 'Host')
  edit(g)
  return g
}
const me = (g: Game, id = 'a') => g.people.get(id)!
const run = (g: Game, c: Partial<Controls>, n = 1) => { for (let i = 0; i < n; i++) g.tick(new Map([['a', { ...neutral(), ...c }]])) }
const horses = (g: Game) => g.creatures!.save().creatures.filter(c => c.kind === 'horse')
const OWN = { spd: 100, jmp: 30, max: 20, temper: 80, saddle: true, stay: 0 }
function moor(g: Game, x: number, y: number, z: number, kind: 'horse' | 'boat' = 'horse') {
  const rec: SavedCreature = { id: 0, kind, coat: kind === 'boat' ? 'oak' : 'dun', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false,
    x, y, z, yaw: 0, hp: 20, breedCd: 0, eggTimer: 0, ...kind === 'horse' && { horse: { ...OWN } } }
  g.creatures!.moor!(rec)
  return g.creatures!.save().creatures.at(-1)!
}
/** Put the person on the mount at once, as boarding does. */
function seat(g: Game, h: SavedCreature, who = 'a') {
  const p = me(g, who)
  g.creatures!.take!(h.id)
  p.mounted({ id: h.id, kind: h.kind as 'horse' | 'boat', coat: h.coat, hp: h.hp,
    ...h.horse && { horse: { ...h.horse, tame: false, charge: 0, rode: 0 } } }, h, 0)
  expect(p.ride?.id).toBe(h.id)
  return p
}
/** Exactly one of this mount exists: in the list or under a rider. On a free spot when in the list. */
function once(g: Game, id: number) {
  const inList = g.creatures!.save().creatures.filter(c => c.id === id)
  const under = [...g.people.values()].filter(p => p.ride?.id === id).length
  expect(inList.length + under).toBe(1)
  for (const c of inList) {
    const x = Math.floor(c.x), z = Math.floor(c.z)
    expect(g.world.loaded(x, z)).toBe(true)
    expect(SOLID[g.world.get(x, Math.floor(c.y + 0.1), z)]).toBeFalsy()
    expect(SOLID[g.world.get(x, Math.floor(c.y + 1.1), z)]).toBeFalsy()
  }
  return inList[0]
}
const press = (g: Game, at: { x: number; z: number }, to: { x: number; y: number; z: number }) => {
  const p = me(g)
  Object.assign(p.player, { x: at.x, y: 5, z: at.z })
  const dx = to.x - at.x, dy = to.y - 6.62, dz = to.z - at.z
  run(g, { yaw: Math.atan2(dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)), place: true })
  run(g, {})
}

describe('a horse in awkward spots', () => {
  it('cannot be mounted under a low ceiling; getting off under one keeps a single horse', () => {
    const g = table(open, land(), g => { for (let x = 6; x <= 11; x++) for (let z = 7; z <= 9; z++) g.world.set(x, 7, z, B.stone) })
    const h = moor(g, 8.5, 5, 8.5)
    run(g, {}, 12)
    press(g, { x: 8.5, z: 11 }, { x: 8.5, y: 6, z: 8.5 })
    expect(me(g).ride).toBeUndefined()
    once(g, h.id)
    // Ridden before the ceiling came down: sneak either steps off or stays on, never loses the horse.
    for (let x = 6; x <= 11; x++) for (let z = 7; z <= 9; z++) g.world.set(x, 7, z, 0)
    const p = seat(g, h)
    for (let x = 6; x <= 11; x++) for (let z = 7; z <= 9; z++) g.world.set(x, 7, z, B.stone)
    run(g, { sneak: true }, 2)
    if (p.ride) expect(g.creatures!.save().creatures.some(c => c.id === h.id)).toBe(false)
    else expect(p.player.y).toBeGreaterThan(4.9)
    once(g, h.id)
    p.hurt(100, 'test')
    once(g, h.id)
  })
  it('gets off at a cliff edge on the safe side, never in the air', () => {
    const g = table(open, land(), g => { for (let y = 5; y <= 9; y++) for (let z = 12; z <= 15; z++) for (let x = 0; x <= 15; x++) g.world.set(x, y, z, B.stone) })
    const h = moor(g, 8.5, 10, 12.7)
    const p = seat(g, h)
    run(g, { yaw: 0, sneak: true }, 2)
    expect(p.ride).toBeUndefined()
    expect(p.player.y).toBeCloseTo(10, 1)
    expect(g.world.get(Math.floor(p.player.x), 9, Math.floor(p.player.z))).toBe(B.stone)
    once(g, h.id)
  })
  it('gets off in a one block doorway', () => {
    const g = table(open, land(), g => {
      for (let y = 5; y <= 8; y++) for (let x = 4; x <= 14; x++) if (x !== 9) { g.world.set(x, y, 6, B.stone); g.world.set(x, y, 8, B.stone) }
      for (let x = 8; x <= 10; x++) for (let z = 6; z <= 8; z++) g.world.set(x, 9, z, B.stone)
    })
    const h = moor(g, 9.5, 5, 7.5)
    const p = seat(g, h)
    run(g, { sneak: true }, 2)
    if (!p.ride) expect(p.player.width).toBe(.6)
    once(g, h.id)
    p.hurt(100, 'test')
    once(g, h.id)
  })
  it('gets off in deep water', () => {
    const g = table()
    const h = moor(g, 9.5, 4.2, -10)
    const p = seat(g, h)
    run(g, {}, 5)
    run(g, { sneak: true }, 2)
    if (!p.ride) { run(g, {}, 3); expect(p.player.water).toBe(true) }
    once(g, h.id)
    p.hurt(100, 'test')
    const back = once(g, h.id)
    expect(back.horse).toMatchObject({ saddle: true, temper: 80 })
  })
  it('gets off at the outer wall of a world that is not open, inside it', () => {
    const closed: Info = { id: 'c', name: 'Closed', seed: 782, building: false, updated: 1, version: 2, wall: { x0: -1, z0: -1, x1: 1, z1: 1 } }
    const g = table(closed, lone())
    const h = moor(g, 14.5, 5, 8.5)
    const p = seat(g, h)
    run(g, { right: 1, yaw: 0 }, 60)
    expect(p.player.x).toBeLessThan(16)
    run(g, { sneak: true }, 2)
    if (!p.ride) expect(p.player.x).toBeLessThan(16)
    once(g, h.id)
    p.hurt(100, 'test')
    once(g, h.id)
  })
  it('gets off at the edge of a chunk that is not loaded yet, onto loaded ground', () => {
    const g = table(open, lone())
    const h = moor(g, 14.6, 5, 8.5)
    const p = seat(g, h)
    run(g, { right: 1, yaw: 0 }, 60)
    expect(g.world.loaded(Math.floor(p.player.x), Math.floor(p.player.z))).toBe(true)
    run(g, { sneak: true }, 2)
    if (!p.ride) expect(g.world.loaded(Math.floor(p.player.x), Math.floor(p.player.z))).toBe(true)
    once(g, h.id)
    p.hurt(100, 'test')
    once(g, h.id)
  })
})

describe('sneak and sharing a mount', () => {
  it('sneak gets off a horse, which stands in the world once', () => {
    const g = table()
    const h = moor(g, 8.5, 5, 8.5)
    const p = seat(g, h)
    run(g, {}, 5)
    run(g, { sneak: true }, 2)
    expect(p.ride).toBeUndefined()
    expect(p.player.width).toBe(.6)
    expect(once(g, h.id).horse).toMatchObject({ saddle: true, temper: 80 })
  })
  it('nobody can sit on a horse or boat somebody already sits on', () => {
    const g = table()
    g.join('f', 'Friend')
    const f = me(g, 'f')
    const horse = moor(g, 8.5, 5, 8.5), boat = moor(g, 9.5, 4.75, -10, 'boat')
    const a = seat(g, horse)
    seat(g, boat, 'f')
    expect(sit(f, horse.id)).toBe(false)
    expect(sit(a, boat.id)).toBe(false)
    expect(sit(a, horse.id)).toBe(false)
    expect(a.ride?.id).toBe(horse.id)
    expect(f.ride?.id).toBe(boat.id)
    once(g, horse.id); once(g, boat.id)
    // Gets off: free again for the other, once.
    g.tick(new Map([['a', { ...neutral(), sneak: true }]]))
    g.tick(new Map([['a', { ...neutral(), sneak: true }]]))
    expect(a.ride).toBeUndefined()
    once(g, horse.id)
    run(g, {}, 12)
    Object.assign(f.player, { x: 8.5, y: 5, z: 8.5 })
    expect(sit(f, horse.id) && f.ride?.id).toBe(horse.id)
    once(g, horse.id)
  })
})

describe('a ride in a world file', () => {
  const asFile = async (g: Game) => {
    const save = { info: g.info, ...JSON.parse(JSON.stringify(g.snapshot())), chunks: new Map() }
    return unpack(await pack(save))
  }
  const count = (file: Awaited<ReturnType<typeof asFile>>, kind: string) =>
    (file.world.creatures?.creatures ?? []).filter(c => c.kind === kind).length +
    Object.values(file.people).filter(p => p.ride?.kind === kind).length
  for (const kind of ['boat', 'horse']) it(`keeps a ridden ${kind} exactly once through export and import`, async () => {
    const g = table()
    const m = kind === 'horse' ? moor(g, 8.5, 5, 8.5) : moor(g, 9.5, 4.2, -10, 'boat')
    seat(g, m)
    const file = await asFile(g)
    expect(count(file, kind)).toBe(1)
    expect(file.people.host.ride).toMatchObject({ id: m.id, kind })
    const k = new Game({ ...file.info }, { x: 8.5, y: 5, z: 8.5 }, file.world, undefined, [], file.people)
    for (const c of land()) k.world.attach(c)
    k.creatures = wildlife(k, -2)
    k.join('a', 'Host')
    expect(me(k).ride?.id).toBe(m.id)
    once(k, m.id)
    expect(count(await asFile(k), kind)).toBe(1)
  })
  it('keeps a horse that stands in the world exactly once too', async () => {
    const g = table()
    const m = moor(g, 8.5, 5, 8.5)
    expect(count(await asFile(g), 'horse')).toBe(1)
    expect(m.id).toBeGreaterThan(-1)
  })
})

describe('save while riding, close, reopen, die', () => {
  it('brings the horse back once, with saddle and temper', () => {
    const g = table()
    const h = moor(g, 8.5, 5, 8.5)
    seat(g, h)
    run(g, {}, 10)
    const snap = JSON.parse(JSON.stringify(g.snapshot()))
    expect(snap.world.creatures.creatures.filter((c: SavedCreature) => c.kind === 'horse')).toHaveLength(0)
    const saved = cleanCharacter(snap.people.host)
    const k = new Game({ ...open }, { x: 8.5, y: 5, z: 8.5 }, snap.world, undefined, [], { host: saved })
    for (const c of land()) k.world.attach(c)
    k.creatures = wildlife(k, -2)
    k.join('a', 'Host')
    expect(me(k).ride).toMatchObject({ id: h.id, kind: 'horse', horse: { saddle: true, temper: 80 } })
    once(k, h.id)
    me(k).hurt(100, 'test')
    expect(me(k).ride).toBeUndefined()
    const back = once(k, h.id)
    expect(horses(k)).toHaveLength(1)
    expect(back.horse).toMatchObject({ saddle: true, temper: 80 })
    expect(back.tame).toBe(false)
  })
})
