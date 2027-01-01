import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { B, BLOCKS } from './core/blocks'
import { Chunk } from './core/chunk'
import { random } from './core/noise'
import { blocked, type Body } from './core/physics'
import { drive, extend, retract } from './core/pistons'
import { decodeChunks, encodeChunks } from './core/save'
import { World } from './core/world'
import { Game, neutral, type Controls, type Info } from './game'
import { Host } from './net/host'
import { Friend } from './net/friend'
import { Pipe } from './net/pipe'
import { wildlife } from './wildlife'

beforeEach(() => { vi.spyOn(Math, 'random').mockImplementation(random(31)) })
afterEach(() => { vi.restoreAllMocks() })

function chunks(cells = [-1, 0, 1]) {
  return cells.flatMap(cx => cells.map(cz => {
    const c = new Chunk(cx, cz)
    c.ids.fill(B.stone, 0, 256 * 4)
    c.modified = true
    return c
  }))
}
const hook = (w: World) => { w.signals = { piston: (x, y, z, out) => { drive(w, x, y, z, out) } } }
function flat(list: Chunk[] = chunks()) {
  const w = new World(7), drops: number[] = []
  for (const c of list) w.attach(c)
  hook(w)
  w.dislodged = (_x, _y, _z, id) => { drops.push(id) }
  return Object.assign(w, { drops })
}
const run = (w: World, t: number) => { for (let i = 0; i < t; i++) w.tick(0) }
/** id:meta counts over a box above the floor. */
function census(w: World) {
  const out = new Map<string, number>()
  for (let x = 0; x < 24; x++) for (let y = 4; y < 14; y++) for (let z = 0; z < 20; z++) {
    const id = w.get(x, y, z)
    if (id) { const k = id + ':' + (joined(id) ? '*' : w.meta(x, y, z)); out.set(k, (out.get(k) ?? 0) + 1) }
  }
  return out
}
/** Fences and panes redraw their join bits when they move. */
const joined = (id: number) => BLOCKS[id].shape === 'fence' || BLOCKS[id].shape === 'pane'
const adjust = (m: Map<string, number>, key: string, by: number) => {
  const n = (m.get(key) ?? 0) + by
  if (n) m.set(key, n)
  else m.delete(key)
}
const FIXED = ['obsidian', 'bedrock', 'chest', 'furnace', 'dispenser', 'bed', 'cage', 'piston_head'].map(k => B[k])
const SOFT = ['cross', 'torch', 'dust', 'rail', 'lever', 'button', 'plate', 'carpet', 'layer', 'ladder', 'picture', 'lantern', 'pot', 'cake', 'door', 'repeater', 'liquid']
const isPiston = (id: number) => id === B.piston || id === B.sticky_piston
const fixed = (id: number, m: number) => FIXED.includes(id) || isPiston(id) && !!(m & 8)
const soft = (id: number) => SOFT.includes(BLOCKS[id].shape)
const metas = (id: number) => isPiston(id) ? [1, 9] : [0, 4]

describe('every block, pushed and pulled', () => {
  const w = flat()
  const clear = () => { for (let x = 4; x < 9; x++) for (let y = 3; y < 6; y++) w.set(x, y, 8, y === 3 ? B.stone : 0); w.drops.length = 0 }
  for (const b of BLOCKS.slice(1)) it(b.key, () => {
    for (const m of metas(b.id)) {
      clear()
      w.set(5, 4, 8, B.piston, 1)
      w.set(6, 4, 8, b.id, m)
      const before = census(w)
      const r = extend(w, 5, 4, 8)
      if (fixed(b.id, m)) {
        expect(r).toBeNull()
        expect(census(w)).toEqual(before)
        expect(w.drops).toEqual([])
      } else {
        expect(r).not.toBeNull()
        adjust(before, B.piston + ':1', -1); adjust(before, B.piston + ':9', 1); adjust(before, B.piston_head + ':1', 1)
        if (soft(b.id)) {
          adjust(before, b.id + ':' + m, -1)
          expect(w.drops).toEqual(b.shape === 'liquid' ? [] : [b.id])
          expect(w.get(7, 4, 8)).toBe(0)
        } else {
          expect([w.get(7, 4, 8), joined(b.id) ? m : w.meta(7, 4, 8)]).toEqual([b.id, m])
          expect(w.drops).toEqual([])
        }
        expect(census(w)).toEqual(before)
        expect(w.get(6, 4, 8)).toBe(B.piston_head)
      }
      // Pull: a sticky piston out, then the block behind its head.
      clear()
      w.set(5, 4, 8, B.sticky_piston, 1)
      expect(extend(w, 5, 4, 8)).not.toBeNull()
      w.set(7, 4, 8, b.id, m)
      const out = census(w)
      expect(retract(w, 5, 4, 8)).not.toBeNull()
      adjust(out, B.piston_head + ':9', -1); adjust(out, B.sticky_piston + ':9', -1); adjust(out, B.sticky_piston + ':1', 1)
      expect(census(w)).toEqual(out)
      if (fixed(b.id, m) || soft(b.id)) expect([w.get(7, 4, 8), w.meta(7, 4, 8), w.get(6, 4, 8)]).toEqual([b.id, m, 0])
      else expect([w.get(6, 4, 8), joined(b.id) ? m : w.meta(6, 4, 8), w.get(7, 4, 8)]).toEqual([b.id, m, 0])
      expect(w.drops).toEqual([])
    }
  })
})

describe('limits', () => {
  it('pushes 12 blocks and refuses 13', () => {
    const w = flat()
    w.set(4, 4, 8, B.piston, 1)
    for (let x = 5; x <= 17; x++) w.set(x, 4, 8, B.dirt)
    expect(extend(w, 4, 4, 8)).toBeNull()
    expect(w.get(5, 4, 8)).toBe(B.dirt)
    w.set(17, 4, 8, 0)
    expect(extend(w, 4, 4, 8)?.cells.length).toBe(13)
    expect(w.get(17, 4, 8)).toBe(B.dirt)
    expect(w.get(5, 4, 8)).toBe(B.piston_head)
  })
  it('does not move out of the world', () => {
    const w = flat()
    w.set(4, 127, 8, B.piston, 3)
    expect(extend(w, 4, 127, 8)).toBeNull()
    w.set(4, 126, 8, B.piston, 3)
    w.set(4, 127, 8, B.dirt)
    expect(extend(w, 4, 126, 8)).toBeNull()
  })
  it('does nothing next to an area that is not loaded or is read-only', () => {
    const w = flat(chunks([0]))
    w.set(14, 4, 8, B.piston, 1)
    w.set(15, 4, 8, B.dirt)
    const before = census(w)
    expect(extend(w, 14, 4, 8)).toBeNull()
    expect(census(w).get(B.piston + ':1')).toBe(1)
    expect(census(w)).toEqual(before)
    const ro = chunks([0]).concat(Object.assign(new Chunk(1, 0), { readOnly: true }))
    const v = flat(ro)
    v.set(14, 4, 8, B.piston, 1); v.set(15, 4, 8, B.dirt)
    expect(extend(v, 14, 4, 8)).toBeNull()
    expect(v.get(14, 4, 8)).toBe(B.piston)
  })
})

describe('heads', () => {
  it('breaking a head by hand lets the piston go in; breaking a piston takes its head', () => {
    const w = flat()
    w.set(5, 4, 8, B.piston, 1)
    extend(w, 5, 4, 8)
    w.set(6, 4, 8, 0)
    run(w, 3)
    expect(w.meta(5, 4, 8)).toBe(1)
    expect(w.drops).toEqual([])
    extend(w, 5, 4, 8)
    w.set(5, 4, 8, 0)
    run(w, 3)
    expect(w.get(6, 4, 8)).toBe(0)
  })
})

describe('things', () => {
  const info: Info = { id: 'w', name: 'Field', seed: 782, building: false, updated: 1, open: true, version: 2 }
  function table() {
    const g = new Game({ ...info }, { x: 8.5, y: 4, z: 8.5 })
    for (const c of chunks()) g.world.attach(c)
    g.creatures = wildlife(g, -2)
    g.join('a', 'Host')
    return g
  }
  const saved = (kind: 'pig' | 'boat', x: number, y: number, z: number) => ({ id: 0, kind, coat: kind === 'boat' ? 'oak' : '', baby: false, babyTicks: 0,
    tame: false, sitting: false, sheared: false, x, y, z, yaw: 0, hp: 4, breedCd: 0, eggTimer: 0 })
  const bodies = (g: Game) => { const out: Body[] = []; g.creatures!.someBody!(b => { out.push({ ...b }); return false }); return out }
  const fire = (g: Game, x: number, y: number, z: number) => g.world.signals!.piston!(x, y, z, true)

  it('refuses to crush a player under a low ceiling',()=>{
    const g=table(),p=g.people.get('a')!.player
    Object.assign(p,{x:5.5,y:4,z:8.5})
    g.world.set(4,4,8,B.piston,1)
    for (let y=4;y<15;y++) {
      g.world.set(6,y,8,B.obsidian)
      if (y>=6) g.world.set(5,y,8,B.obsidian)
    }
    fire(g,4,4,8)
    expect(blocked(g.world,p)).toBe(false)
    expect(g.world.get(5,4,8)).toBe(0)
  })
  it('a stuck arrow cannot resume its old flight when shoved',()=>{
    const g=table()
    g.world.set(4,4,8,B.piston,1)
    g.world.set(6,4,8,B.stone)
    g.shoot({x:5.98,y:4.5,z:8.5},{x:2,y:0,z:0})
    const arrow=g.entities.all[0]
    arrow.stuck={x:6,y:4,z:8}
    fire(g,4,4,8)
    expect(arrow.v.x).toBe(0)
    expect(blocked(g.world,arrow.p)).toBe(false)
  })
  it('does not bury the drop from a switch in a sealed tunnel',()=>{
    const g=table()
    g.world.set(4,4,8,B.piston,1)
    g.world.set(5,4,8,B.stone)
    g.world.set(6,4,8,B.lever,2)
    g.world.set(7,4,8,B.stone)
    for (let x=5;x<=7;x++) g.world.set(x,5,8,B.stone)
    fire(g,4,4,8)
    const drops=g.entities.all.filter(e=>e.s.id===B.lever)
    expect(drops.length+Number(g.world.get(6,4,8)===B.lever)).toBe(1)
    for (const e of drops) expect(blocked(g.world,e.p)).toBe(false)
  })
  it('keeps the entire body inside the wall',()=>{
    const g=table(),p=g.people.get('a')!.player
    g.world.unload(1,0)
    g.world.wall={x0:0,x1:1,z0:0,z1:1}
    Object.assign(p,{x:14.9,y:4,z:8.5})
    g.world.set(13,4,8,B.piston,1)
    fire(g,13,4,8)
    expect(p.x+p.width/2).toBeLessThanOrEqual(16)
    expect(blocked(g.world,p)).toBe(false)
  })
  it('a person, an animal, a boat and an item are pushed and never end inside a block', () => {
    const g = table(), me = g.people.get('a')!
    for (const z of [8, 10, 12, 14]) g.world.set(4, 4, z, B.piston, 1)
    Object.assign(me.player, { x: 5.5, y: 4, z: 8.5 })
    g.creatures!.moor!(saved('pig', 5.5, 4, 10.5))
    g.creatures!.moor!(saved('boat', 5.5, 4, 12.5))
    g.drop(B.dirt, 1, { x: 5.5, y: 4.1, z: 14.5 })
    for (const z of [8, 10, 12, 14]) fire(g, 4, 4, z)
    expect(g.world.get(5, 4, 8)).toBe(B.piston_head)
    expect(me.player.x).toBeGreaterThan(6)
    expect(blocked(g.world, me.player)).toBe(false)
    const list = bodies(g)
    expect(list.length).toBe(2)
    for (const b of list) { expect(b.x).toBeGreaterThan(6); expect(blocked(g.world, b)).toBe(false) }
    const item = g.entities.all[0].p
    expect(item.x).toBeGreaterThan(6)
    expect(blocked(g.world, item)).toBe(false)
  })
  it('lifts somebody standing where a head comes up, and never leaves them inside a wall', () => {
    const g = table(), me = g.people.get('a')!
    g.world.set(8, 3, 8, B.piston, 3)
    Object.assign(me.player, { x: 8.5, y: 4, z: 8.5 })
    fire(g, 8, 3, 8)
    expect(me.player.y).toBeGreaterThanOrEqual(5 - 1e-6)
    expect(blocked(g.world, me.player)).toBe(false)
    // A pillar of obsidian ahead: pushed into it, they end up on top.
    g.world.set(4, 4, 12, B.piston, 1)
    for (let y = 4; y < 7; y++) g.world.set(7, y, 12, B.obsidian)
    Object.assign(me.player, { x: 6.5, y: 4, z: 12.5 })
    fire(g, 4, 4, 12)
    expect(g.world.get(5, 4, 12)).toBe(B.piston_head)
    expect(blocked(g.world, me.player)).toBe(false)
  })
})

describe('saves', () => {
  const reload = (w: World) => {
    const n = new World(7)
    for (const c of decodeChunks(encodeChunks(w.chunks.values()))) n.attach(c)
    hook(n)
    return n
  }
  it('a piston that stays out stays out, and the head with it', () => {
    const w = flat()
    w.set(5, 4, 8, B.sticky_piston, 1); w.set(5, 4, 7, B.lever, 2 | 8); w.set(5, 3, 7, B.stone)
    w.set(7, 4, 8, B.dirt)
    run(w, 5)
    expect(w.get(6, 4, 8)).toBe(B.piston_head)
    const n = reload(w)
    run(n, 5)
    expect([n.get(5, 4, 8), n.meta(5, 4, 8), n.get(6, 4, 8), n.get(7, 4, 8)]).toEqual([B.sticky_piston, 9, B.piston_head, B.dirt])
  })
  it('a powered piston that was not out extends after loading', () => {
    const w = flat()
    w.set(5, 4, 8, B.piston, 1); w.set(5, 4, 7, B.lever, 2 | 8)
    const n = reload(w)
    run(n, 5)
    expect([n.meta(5, 4, 8), n.get(6, 4, 8)]).toEqual([9, B.piston_head])
  })
  it('a piston whose power ended while away goes in after loading', () => {
    const w = flat()
    w.set(5, 4, 8, B.sticky_piston, 1); w.set(5, 4, 7, B.lever, 2 | 8)
    w.set(7, 4, 8, B.dirt)
    run(w, 5)
    w.set(5, 4, 7, B.lever, 2)
    const n = reload(w)
    run(n, 5)
    expect([n.meta(5, 4, 8), n.get(6, 4, 8), n.get(7, 4, 8)]).toEqual([1, B.dirt, 0])
  })
})

describe('a hidden door', () => {
  it('four sticky pistons close and open a 2 by 2 opening on one lever', () => {
    const w = flat()
    const at = (x: number, y: number, z: number, id: number, m = 0) => w.set(x, y, z, id, m)
    for (const [pz, back, dir] of [[6, 5, 5], [11, 12, 4]]) {
      for (const y of [4, 5]) {
        at(11, y, pz, B.sticky_piston, dir)
        at(11, y, dir === 5 ? 7 : 10, B.stone)
      }
      at(11, 4, back, B.stone); at(11, 5, back, B.spark_dust)
      at(12, 4, back, B.stone); at(12, 5, back, B.spark_dust)
      at(12, 5, pz, B.stone); at(12, 6, pz, B.spark_dust)
    }
    for (let z = 5; z <= 12; z++) { at(13, 4, z, B.stone); at(13, 5, z, B.spark_dust) }
    at(14, 4, 5, B.stone)
    const lever = (on: boolean) => at(14, 5, 5, B.lever, 2 | (on ? 8 : 0))
    const door = () => [4, 5].flatMap(y => [8, 9].map(z => w.get(11, y, z)))
    lever(false)
    run(w, 20)
    expect(door()).toEqual([0, 0, 0, 0])
    const count = census(w).get(B.stone + ':0')
    lever(true)
    run(w, 40)
    expect(door()).toEqual([B.stone, B.stone, B.stone, B.stone])
    expect(census(w).get(B.stone + ':0')).toBe(count)
    lever(false)
    run(w, 40)
    expect(door()).toEqual([0, 0, 0, 0])
    expect(census(w).get(B.stone + ':0')).toBe(count)
    expect(census(w).get(B.piston_head + ':13')).toBeUndefined()
    expect(w.get(11, 4, 7)).toBe(B.stone)
  })
})

describe('two players', () => {
  const floor = () => { const c = new Chunk(0, 0); c.ids.fill(B.stone, 0, 256 * 5); return c }
  it('a friend pushed by a piston is corrected at once and then predicts without a correction', () => {
    const g = new Game({ id: '', name: 'test', seed: 782, building: true, updated: 1700000000000 }, { x: 8.5, y: 5, z: 8.5 })
    g.world.attach(floor())
    g.join('a', 'Host')
    g.join('known', 'Guest'); g.leave('known')
    const line = new Pipe(80, 0, 9), corrections: number[] = []
    const host = new Host(g, line.fromHost, { now: line.now })
    const friend = new Friend(line.fromFriend, { now: line.now, onCorrection: n => corrections.push(n) })
    line.connect(host, friend)
    friend.join('Guest')
    line.advance(1000)
    friend.game!.world.attach(floor())
    line.advance(500)
    expect(friend.ready).toBe(true)
    const step = (c: Partial<Controls> = {}) => { friend.tick({ ...neutral(), ...c }); line.advance(0); host.tick({ a: neutral() }); line.advance() }
    for (let i = 0; i < 10; i++) step()
    const guest = host.person!.player, mine = friend.person!.player
    const gx = Math.floor(guest.x), gz = Math.floor(guest.z), x0 = guest.x
    expect(gx).toBeGreaterThan(2); expect(gx).toBeLessThan(12)
    expect(corrections.length).toBe(0)
    g.world.set(gx - 1, 5, gz, B.piston, 1)
    g.world.set(gx - 1, 5, gz - 1, B.lever, 2 | 8)
    let fixedAt = -1
    for (let i = 0; i < 10 && fixedAt < 0; i++) {
      step()
      if (guest.x > x0 + .5 && Math.hypot(guest.x - mine.x, guest.y - mine.y, guest.z - mine.z) < .01) fixedAt = i
    }
    expect(fixedAt).toBeGreaterThanOrEqual(0)
    expect(corrections.length).toBeGreaterThan(0)
    expect(blocked(g.world, guest)).toBe(false)
    // The lever goes off and the piston goes in; then build-proof style random placing and mining, pistons among them.
    g.world.set(gx - 1, 5, gz - 1, B.lever, 2)
    for (let i = 0; i < 20; i++) step()
    expect(g.world.get(gx, 5, gz)).toBe(0)
    corrections.length = 0
    const rnd = random(5), held = [B.stone, B.glass, B.piston, B.sticky_piston]
    let equip = held[0], pitch = -1.2, yaw = 0
    for (let i = 0; i < 1500; i++) {
      if (i % 10 === 0) { equip = held[Math.floor(rnd() * held.length)]; pitch = -1.4 + rnd() * 1.5; yaw = Math.floor(rnd() * 8) * Math.PI / 4 }
      const r = rnd()
      step({ yaw, pitch, equip, selected: 0, place: r < .7, mine: r > .93, sneak: rnd() < .08 })
    }
    for (let i = 0; i < 24; i++) { host.tick(); line.advance() }
    expect(corrections.length).toBe(0)
  }, 30000)
})

it('a sticky pull waits for the area holding the load',()=>{
  const w=flat()
  w.set(14,4,8,B.sticky_piston,1)
  w.set(15,4,8,B.dirt)
  w.set(13,4,8,B.spark_block)
  run(w,3)
  const gone=w.unload(1,0)!
  w.set(13,4,8,0)
  run(w,4)
  w.attach(gone)
  run(w,12)
  expect([w.get(15,4,8),w.get(16,4,8)]).toEqual([B.dirt,0])
})
it('a piston never takes another piston’s head',()=>{
  const w=flat()
  w.set(4,4,8,B.sticky_piston,9)
  w.set(5,4,8,B.piston_head,5)
  w.set(5,4,7,B.piston,13)
  w.set(5,4,6,B.spark_block)
  w.set(6,4,8,B.dirt)
  run(w,4)
  expect([w.meta(4,4,8),w.get(5,4,8),w.get(6,4,8)]).toEqual([1,B.piston_head,B.dirt])
})

it.each([0,1])('water flows around a powered head from height %i', height => {
  const w = flat()
  w.set(5,4,8,B.sticky_piston,1)
  w.set(4,4,8,B.spark_block)
  run(w,5)
  expect(w.get(6,4,8)).toBe(B.piston_head)
  w.set(6,4+height,9-height,B.water)
  run(w,40)
  expect(w.get(6,4,8)).toBe(B.piston_head)
  expect(w.meta(5,4,8)).toBe(9)
  expect(w.get(7,4,8)).toBe(B.water)
  w.set(5,4,8,0)
  run(w,10)
  expect(w.get(6,4,8)).not.toBe(B.piston_head)
})
