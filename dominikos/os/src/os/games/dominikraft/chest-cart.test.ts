import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { B } from './core/blocks'
import { Chunk } from './core/chunk'
import { BOX } from './core/inventory'
import { I, stack, type Stack } from './core/items'
import { random } from './core/noise'
import type { SavedCreature } from './creatures'
import { Game, neutral, type Controls, type Info } from './game'
import { cleanCharacter, cleanCommon } from './trust'
import { pack, unpack } from './worldfile'
import { encodeChunks } from './core/save'
import { wildlife } from './wildlife'

beforeEach(() => { vi.spyOn(Math, 'random').mockImplementation(random(31)) })
afterEach(() => { vi.restoreAllMocks() })

const open: Info = { id: 'w', name: 'Field', seed: 782, building: false, updated: 1, open: true, version: 2 }
const land = () => {
  const out: Chunk[] = []
  for (let cx = -2; cx <= 2; cx++) for (let cz = -2; cz <= 2; cz++) {
    const c = new Chunk(cx, cz)
    c.ids.fill(B.stone, 0, 256 * 4)
    c.ids.fill(B.grass, 256 * 4, 256 * 5)
    out.push(c)
  }
  return out
}
function table(common?: ReturnType<typeof cleanCommon>, people: Record<string, ReturnType<typeof cleanCharacter>> = {}) {
  const g = new Game({ ...open }, { x: 8.5, y: 5, z: 8.5 }, common, undefined, [], people)
  for (const c of land()) g.world.attach(c)
  g.creatures = wildlife(g, -2)
  g.join('a', 'Host')
  for (let x = 4; x <= 14; x++) { g.world.set(x, 5, 8, B.rail, 1) }
  return g
}
const me = (g: Game, id = 'a') => g.people.get(id)!
const run = (g: Game, c: Partial<Controls>, n = 1) => { for (let i = 0; i < n; i++) g.tick(new Map([['a', { ...neutral(), ...c }]])) }
const TOP = 5 + 1 / 16
const chests = (g: Game) => g.creatures!.save().creatures.filter(c => c.kind === 'chest_cart')
function put(g: Game, x = 8.5) {
  g.creatures!.moor!({ id: 0, kind: 'chest_cart', coat: 'default', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false,
    x, y: TOP, z: 8.5, yaw: 0, hp: 3, breedCd: 0, eggTimer: 0 })
  return chests(g).at(-1)!
}
function use(g: Game, id: number, from = { x: 8.5, z: 10.5 }) {
  const p = me(g), c = g.creatures!.save().creatures.find(c => c.id === id)!
  Object.assign(p.player, { x: from.x, y: 5, z: from.z })
  const dx = c.x - from.x, dy = c.y + 0.3 - 6.62, dz = c.z - from.z
  run(g, { yaw: Math.atan2(dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)), place: true })
  run(g, {}, 6)
}
/** Every item there is: dropped, in bags and cursors, in the chest cart places, in chests. */
function tally(g: Game) {
  const t = new Map<number, number>(), add = (s: Stack) => { if (s.id) t.set(s.id, (t.get(s.id) ?? 0) + s.count) }
  for (const e of g.entities.all) add(e.s)
  for (const p of g.people.values()) { const b = p.data.bag; [...b.pack, ...b.armour, ...b.grid, b.cursor].forEach(add) }
  for (const c of g.creatures!.save().creatures) c.slots?.forEach(add)
  return t
}
/** The live places (what a window holds), not a copy. */
const inCart = (g: Game, id: number) => g.creatures!.chestOf!(id)!.slots
const items = (s: Stack[]) => s.filter(x => x.id).map(x => [x.id, x.count])

describe('the chest cart', () => {
  it('has 27 places, opens like a chest, takes things in and gives them back', () => {
    const g = table()
    const h = put(g)
    expect(h.slots).toHaveLength(27)
    const p = me(g)
    use(g, h.id)
    expect(p.life.open).toBe(true)
    expect(p.data.bag.chest).toHaveLength(27)
    expect(p.data.bag.cart).toBe(h.id)
    p.data.bag.cursor = stack(I.apple, 5)
    p.life.action({ kind: 'click', index: BOX + 3 })
    expect(items(inCart(g, h.id))).toEqual([[I.apple, 5]])
    p.life.action({ kind: 'click', index: BOX + 3 })
    expect(p.data.bag.cursor).toMatchObject({ id: I.apple, count: 5 })
    p.life.action({ kind: 'click', index: BOX + 9 })
    expect(items(inCart(g, h.id))).toEqual([[I.apple, 5]])
    p.life.action({ kind: 'close' })
    expect(p.data.bag.cart).toBeUndefined()
    expect(p.data.bag.chest).toBeUndefined()
    expect(g.creatures!.save().creatures.find(c => c.id === h.id)!.slots).toHaveLength(27)
  })
  it('a plain cart does not open, and a chest cart cannot be sat in', () => {
    const g = table()
    const h = put(g)
    use(g, h.id)
    expect(me(g).ride).toBeUndefined()
  })
  it('keeps its things through a save, a new game, an unloaded area and a world file', async () => {
    const g = table()
    const h = put(g)
    inCart(g, h.id)[0] = stack(I.apple, 7); inCart(g, h.id)[26] = stack(B.stone, 64)
    const want = [[I.apple, 7], [B.stone, 64]]
    // Unload and bring the area back.
    run(g, {}, 3)
    g.world.unload(0, 0)
    run(g, {}, 5)
    g.world.attach(new Chunk(0, 0))
    run(g, {}, 5)
    expect(items(inCart(g, h.id))).toEqual(want)
    const snap = JSON.parse(JSON.stringify(g.snapshot()))
    const k = table(cleanCommon(snap.world))
    expect(items(inCart(k, h.id))).toEqual(want)
    // A world file.
    const area = new Chunk(0, 0)
    area.modified = true; area.ids[0] = 1
    const save = { info: { ...open }, ...g.snapshot(), chunks: new Map([['0,0', encodeChunks([area])]]) }
    const back = await unpack(await pack(save))
    const f = table(cleanCommon(JSON.parse(JSON.stringify(back.world))))
    expect(items(inCart(f, h.id))).toEqual(want)
  })
  it('breaking it gives the cart, a chest and every stack exactly once', () => {
    const g = table()
    const h = put(g)
    inCart(g, h.id)[0] = stack(I.apple, 7); inCart(g, h.id)[5] = stack(I.iron_pickaxe, 1, 9)
    const p = me(g)
    p.data.bag.pack[0] = stack(B.stone, 3)
    use(g, h.id)
    const before = tally(g)
    // Two hits at once, while the window is open.
    g.creatures!.hit(h.id, 1, { x: 8, y: 5, z: 8 })
    for (let i = 0; i < 3; i++) { g.creatures!.hit(h.id, 1, { x: 8, y: 5, z: 8 }); g.creatures!.hit(h.id, 1, { x: 8, y: 5, z: 8 }); run(g, {}, 12) }
    expect(chests(g)).toHaveLength(0)
    expect(p.life.open).toBe(false)
    expect(p.data.bag.cart).toBeUndefined()
    const after = tally(g)
    const want = new Map(before)
    want.set(I.cart, 1); want.set(B.chest, 1)
    want.set(I.chest_cart, 0)
    expect([...after].filter(([, n]) => n).sort()).toEqual([...want].filter(([, n]) => n).sort())
    expect(g.entities.all.some(e => e.s.id === I.iron_pickaxe && e.s.wear === 9)).toBe(true)
    // A save right after has nothing of it left.
    expect(JSON.stringify(g.snapshot().world.creatures)).not.toContain('chest_cart')
  })
  it('a stale put or take after it broke does nothing, and nothing is lost or doubled', () => {
    const g = table()
    const h = put(g)
    inCart(g, h.id)[2] = stack(I.apple, 4)
    const p = me(g)
    use(g, h.id)
    const places = p.data.bag.chest!
    for (let i = 0; i < 3; i++) { g.creatures!.hit(h.id, 1, { x: 8, y: 5, z: 8 }); run(g, {}, 12) }
    const before = tally(g)
    p.life.action({ kind: 'click', index: BOX + 2 })
    p.life.action({ kind: 'shift', index: BOX + 2 })
    // Even a window that still holds the old array finds it empty.
    expect(items(places)).toEqual([])
    expect(tally(g)).toEqual(before)
  })
  it('two people open it at once and share the same places', () => {
    const g = table()
    const h = put(g)
    const q = g.join('b', 'Guest')
    const p = me(g)
    use(g, h.id)
    Object.assign(q.player, { x: 9, y: 5, z: 10 })
    q.life.cart(h.id, g.creatures!.chestOf!(h.id)!.slots, { x: 8.5, y: 5, z: 8.5 })
    p.data.bag.cursor = stack(I.apple, 5)
    p.life.action({ kind: 'click', index: BOX })
    expect(items(q.data.bag.chest!)).toEqual([[I.apple, 5]])
    q.life.action({ kind: 'click', index: BOX })
    p.life.action({ kind: 'click', index: BOX })
    expect(q.data.bag.cursor).toMatchObject({ id: I.apple, count: 5 })
    expect(p.data.bag.cursor.id).toBe(0)
    expect(items(inCart(g, h.id))).toEqual([])
  })
  it('strange saved places become harmless and never refuse the area', () => {
    const base = { id: 5, kind: 'chest_cart', coat: 'default', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false, x: 8.5, y: TOP, z: 8.5, yaw: 0, hp: 3, breedCd: 0, eggTimer: 0 }
    const bad = [
      [{ id: 99999, count: 3, wear: 0 }, { id: I.apple, count: 1e9, wear: -4 }, 'x', null, { id: 1.5, count: 2 }, { id: B.stone, count: -2, wear: 0 }, ...Array(40).fill({ id: I.apple, count: 1, wear: 0 })],
      'nonsense', 7, null, { 0: 1 },
    ]
    for (const slots of bad) {
      const common = cleanCommon({ time: 0, creatures: { v: 1, nextId: 6, creatures: [{ ...base, slots }] } })
      const s = common.creatures!.creatures[0].slots!
      expect(s).toHaveLength(27)
      for (const x of s) expect(x.id === 0 ? x.count === 0 : x.count >= 1 && x.count <= 64).toBe(true)
      const g = table(common)
      run(g, {}, 3)
      expect(chests(g)[0].slots).toHaveLength(27)
    }
    // Raw, untrusted records reach the creature list without trust: still harmless.
    const g = table({ time: 0, creatures: { v: 1, nextId: 6, creatures: [{ ...base, slots: [{ id: 99999, count: 3 }, { id: I.apple, count: 1e9 }, 5] } as unknown as SavedCreature] } })
    expect(items(chests(g)[0].slots!)).toEqual([[I.apple, 64]])
  })
  it('a world saved before it has none and still opens: no slots on a cart, empty ones on a chest cart', () => {
    const base = { coat: 'default', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false, x: 8.5, y: TOP, z: 8.5, yaw: 0, hp: 3, breedCd: 0, eggTimer: 0 }
    const g = table(cleanCommon({ time: 0, creatures: { v: 1, nextId: 7, creatures: [{ id: 5, kind: 'cart', ...base }, { id: 6, kind: 'chest_cart', ...base, x: 10.5 }] } }))
    expect(g.creatures!.save().creatures.find(c => c.kind === 'cart')!.slots).toBeUndefined()
    expect(items(chests(g)[0].slots!)).toEqual([])
  })
  it('a chest cart item on a rail places a chest cart with empty places, and so does a dispenser', () => {
    const g = table()
    const p = me(g)
    p.data.bag.pack[0] = stack(I.chest_cart, 1)
    p.state.selected = 0
    Object.assign(p.player, { x: 10.5, y: 5, z: 10.5 })
    const dx = 10.5 - 10.5, dy = 5.05 - 6.62, dz = 8.5 - 10.5
    run(g, { yaw: Math.atan2(dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)), place: true }, 3)
    expect(chests(g)).toHaveLength(1)
    expect(chests(g)[0].slots).toHaveLength(27)
    expect(p.data.bag.pack[0].id).toBe(0)
  })
})

describe('chest cart regressions', () => {
  it('closes for the local player when out of reach', () => {
    const g = table(), h = put(g), p = me(g)
    use(g, h.id)
    expect(p.life.open).toBe(true)
    p.player.x += 8
    run(g, {})
    expect(p.life.open).toBe(false)
  })
  it('cannot open a moving chest while riding', () => {
    const g = table(), h = put(g), p = me(g)
    p.mounted({ id: 42, kind: 'cart', coat: 'default', hp: 3 }, { x: 8.5, y: TOP, z: 10.5 }, 0)
    run(g, {}, 12)
    use(g, h.id)
    expect(p.life.open).toBe(false)
  })
  it('raw chest stacks cannot carry illegal wear to a friend', () => {
    const g = table(), h = put(g)
    h.slots![0] = stack(I.apple, 1, 99999)
    const k = table({ time: 0, creatures: { v: 1, nextId: 6, creatures: [h] } })
    expect(chests(k)[0].slots![0].wear).toBe(0)
  })
})

it('a blast breaks both open carts once and preserves the cursor through reload', () => {
  const g = table(), a = put(g), b = put(g, 10.5), p = me(g)
  inCart(g, a.id)[0] = stack(I.apple, 7)
  inCart(g, b.id)[0] = stack(I.bread, 4)
  use(g, a.id)
  p.life.action({ kind: 'click', index: BOX })
  expect(p.data.bag.cursor.count).toBe(7)
  const snap = JSON.parse(JSON.stringify(g.snapshot()))
  const k = table(cleanCommon(snap.world), { host: cleanCharacter(snap.people.host) })
  expect(tally(k)).toEqual(tally(g))
  g.explode({ x: 9.5, y: 5.5, z: 8.5 }, 3)
  run(g, {})
  expect(chests(g)).toHaveLength(0)
  expect(p.life.open).toBe(false)
  for (const [id, n] of [[I.apple, 7], [I.bread, 4], [I.cart, 2], [I.chest, 2]]) expect(tally(g).get(id)).toBe(n)
})
