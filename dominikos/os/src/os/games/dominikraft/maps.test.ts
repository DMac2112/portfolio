import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { B } from './core/blocks'
import { Chunk, index } from './core/chunk'
import { I, stack } from './core/items'
import { MAP_SIZE, MAX_MAPS, blank, pack, pixelAt, readText, unpack } from './core/maps'
import { findSpawn } from './core/gen'
import { random } from './core/noise'
import { Game, neutral, type Info } from './game'
import { Host } from './net/host'
import { Friend } from './net/friend'
import { Pipe } from './net/pipe'
import { decode, encode } from './net/wire'
import { cleanCommon } from './trust'
import { wildlife } from './wildlife'
import { pack as packFile, unpack as unpackFile } from './worldfile'

beforeEach(() => { vi.spyOn(Math, 'random').mockImplementation(random(31)) })
afterEach(() => { vi.restoreAllMocks() })

const PIXELS = MAP_SIZE * MAP_SIZE
const open: Info = { id: 'w', name: 'Lake', seed: 782, building: false, updated: 1, open: true, version: 2 }
/** Stone up to y 4, a lake x 4..15, z 3..9 (y 2..4). Land at y 5. */
function lake() {
  const c = new Chunk(0, 0)
  c.ids.fill(B.stone, 0, 256 * 5)
  for (let y = 2; y <= 4; y++) for (let z = 3; z <= 9; z++) for (let x = 4; x <= 15; x++) c.ids[index(x, y, z)] = B.water
  return c
}
function table(info: Info = open, saved?: ConstructorParameters<typeof Game>[2]) {
  const g = new Game({ ...info }, { x: 8.5, y: 5, z: 13.5 }, saved)
  g.world.attach(lake())
  g.creatures = wildlife(g, -2)
  g.join('a', 'Host')
  return g
}
const me = (g: Game) => g.people.get('a')!
const run = (g: Game, c: object = {}, n = 1) => { for (let i = 0; i < n; i++) g.tick(new Map([['a', { ...neutral(), ...c }]])) }
/** Hold an empty map in slot 0 and press use. */
function useEmpty(g: Game) {
  me(g).data.bag.pack[0] = stack(I.empty_map, 1)
  run(g, { selected: 0, place: true }, 2)
  run(g, { selected: 0 }, 8)
}
const nonzero = (px: Uint8Array) => px.reduce((n, v) => n + (v ? 1 : 0), 0)
const noise = (seed: number) => { const r = random(seed), px = new Uint8Array(PIXELS); for (let i = 0; i < PIXELS; i++) px[i] = r() < .5 ? Math.floor(r() * 64) : 7; return px }
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u))

it('packs and unpacks random and blank pixels, and refuses bad bytes', () => {
  for (const px of [noise(1), noise(2), blank(), new Uint8Array(PIXELS).fill(63)]) expect(unpack(pack(px))).toEqual(px)
  const good = pack(noise(3))
  expect(unpack(good.subarray(0, good.length - 1))).toBeUndefined()
  expect(unpack(new Uint8Array([...good, 5]))).toBeUndefined()
  expect(unpack(new Uint8Array(0))).toBeUndefined()
  expect(unpack(Uint8Array.from([191, 64]))).toBeUndefined()
  expect(unpack(Uint8Array.from([...pack(blank()).slice(0, -1), 99]))).toBeUndefined()
  expect(unpack(Uint8Array.from([...pack(blank()).slice(0, -1), 64 + 62 + 128]))).toBeUndefined()
  expect(unpack(Uint8Array.from([192, 0]))).toBeUndefined()
  expect(unpack([1, 2, 3])).toBeUndefined()
  expect(unpack('abc')).toBeUndefined()
  for (const junk of [undefined, null, 5, {}, [], '', '!!!', 'AAAA', 'a'.repeat(50000), btoa('hello'), '====', b64(Uint8Array.from([1, 2, 3]))])
    expect(readText(junk)).toEqual(blank())
})

it('turns an empty map into a map that fills in as the player walks; 64 at most; none while building', () => {
  const g = table()
  useEmpty(g)
  const s = me(g).data.bag.pack[0]
  expect(s.id).toBe(I.map)
  expect(s.wear).toBe(0)
  expect(g.maps.size).toBe(1)
  expect(me(g).heldMaps()).toEqual([0])
  const m = g.maps.get(0)!
  const first = nonzero(m.px)
  run(g, { selected: 0 }, 40)
  run(g, { selected: 0, forward: 1 }, 30)
  expect(nonzero(m.px)).toBeGreaterThan(first)
  expect(nonzero(m.px)).toBeGreaterThan(100)
  const at = (x: number, z: number) => m.px[(z - m.oz) * MAP_SIZE + (x - m.ox)]
  const water = at(10, 6), land = at(10, 14)
  expect(water).toBeGreaterThan(0)
  expect(land).toBeGreaterThan(0)
  expect(water).not.toBe(land)
  expect(me(g).view().map).toMatchObject({ n: 0, ox: m.ox, oz: m.oz })
  // The world has 64 already: the 65th is refused with a notice.
  for (let i = 1; i < MAX_MAPS; i++) g.maps.make(0, 0)
  expect(g.maps.size).toBe(MAX_MAPS)
  const p = me(g)
  p.data.bag.pack[1] = stack(I.empty_map, 1)
  const note = vi.spyOn(p, 'notice')
  run(g, { selected: 1, place: true }, 2)
  expect(note).toHaveBeenCalled()
  expect(g.maps.size).toBe(MAX_MAPS)
  expect(p.data.bag.pack[1].id).toBe(I.empty_map)
  // A building world makes none.
  const b = table({ ...open, id: 'b', building: true })
  useEmpty(b)
  expect(b.maps.size).toBe(0)
  expect(me(b).data.bag.pack[0].id).toBe(I.empty_map)
})

it('saves and reopens a map with the same pixels and origin; old worlds get no maps key', () => {
  const g = table()
  useEmpty(g)
  run(g, { selected: 0 }, 40)
  const m = g.maps.get(0)!
  expect(nonzero(m.px)).toBeGreaterThan(0)
  const snap = JSON.parse(JSON.stringify(g.snapshot()))
  expect(snap.world.maps).toHaveLength(1)
  const h = table(open, snap.world)
  const r = h.maps.get(0)!
  expect([r.ox, r.oz]).toEqual([m.ox, m.oz])
  expect(r.px).toEqual(m.px)
  expect(JSON.parse(JSON.stringify(h.snapshot())).world.maps).toEqual(snap.world.maps)
  // Before maps: no field in, none out.
  const old = table()
  const before = JSON.parse(JSON.stringify(old.snapshot())).world
  expect('maps' in before).toBe(false)
  const again = table(open, before)
  expect(again.maps.size).toBe(0)
  expect('maps' in JSON.parse(JSON.stringify(again.snapshot())).world).toBe(false)
})

it('keeps maps in a world file, and opens junk map fields without error', async () => {
  const g = table()
  useEmpty(g)
  run(g, { selected: 0 }, 40)
  const full = { info: { ...open }, ...g.snapshot(), chunks: new Map<string, Uint8Array>() }
  const back = await unpackFile(await packFile(full))
  expect(back.world.maps).toEqual(full.world.maps)
  expect(readText(back.world.maps![0].p)).toEqual(g.maps.get(0)!.px)
  // No maps: opens as before.
  const plain = table()
  const nomaps = await unpackFile(await packFile({ info: { ...open }, ...plain.snapshot(), chunks: new Map() }))
  expect('maps' in nomaps.world).toBe(false)
  // Junk.
  const good = full.world.maps![0]
  const hostile: unknown[] = [
    'text', 5, null, { n: 0 }, [],
    [null, 3, 'x', [], { n: '0', x: 1, z: 1, p: 'AAAA' }, { n: 1.5, x: 0, z: 0, p: good.p }, { n: -1, x: 0, z: 0, p: good.p },
      { n: 64, x: 0, z: 0, p: good.p }, { n: 2, x: 0, z: 0, p: '@@@@' }, { n: 3, x: 'a', z: {}, p: 7 }],
    [good, good, { ...good, p: 'AAAA' }],
    Array.from({ length: 200 }, (_, i) => ({ n: i, x: i, z: i, p: i % 2 ? good.p : 'zzz' })),
  ]
  for (const maps of hostile) {
    const out = cleanCommon({ ...JSON.parse(JSON.stringify(g.snapshot().world)), maps })
    const list = out.maps ?? []
    expect(list.length).toBeLessThanOrEqual(MAX_MAPS)
    expect(new Set(list.map(s => s.n)).size).toBe(list.length)
    for (const s of list) expect(unpack(Uint8Array.from(atob(s.p), c => c.charCodeAt(0)))).toBeDefined()
    expect(() => new Game({ ...open }, { x: 0, y: 5, z: 0 }, out)).not.toThrow()
  }
  const dup = cleanCommon({ time: 0, maps: [good, { ...good, p: 'AAAA' }] }).maps!
  expect(dup).toHaveLength(1)
  expect(dup[0].p).toBe(good.p)
  const many = cleanCommon({ time: 0, maps: hostile[7] }).maps!
  expect(many).toHaveLength(MAX_MAPS)
  expect(readText(many[0].p)).toEqual(blank())
})

function pair() {
  const g = table()
  g.join('known', 'Guest'); g.leave('known')
  const line = new Pipe(80, 0, 9)
  const host = new Host(g, line.fromHost, { now: line.now })
  const friend = new Friend(line.fromFriend, { now: line.now })
  line.connect(host, friend)
  friend.join('Guest')
  line.advance(1000)
  expect(friend.ready).toBe(true)
  friend.game!.world.attach(lake())
  line.advance(500)
  return { g, host, friend, line }
}

it('sends the friend the map in its hotbar, and wire refuses a map with bad data', () => {
  const { g, host, friend, line } = pair()
  const n = g.maps.make(8, 8)
  g.maps.put(n, 0, 0, noise(5))
  const guest = host.person!
  guest.data.bag.pack[0] = stack(I.map, 1, n)
  for (let i = 0; i < 60; i++) { friend.tick(neutral()); line.advance(0); host.tick({ a: neutral() }); line.advance() }
  line.advance(500)
  const got = friend.game!.maps.get(n)
  expect(got).toBeDefined()
  expect(got!.px).toEqual(g.maps.get(n)!.px)
  expect([got!.ox, got!.oz]).toEqual([0, 0])
  expect(friend.view().map).toMatchObject({ n, ox: 0, oz: 0 })
  // Wire.
  const msg = { kind: 'map' as const, seq: 1, n: 3, x: 16, z: -32, data: pack(noise(6)) }
  expect(decode(encode(msg))).toEqual(msg)
  for (const bad of [{ ...msg, data: new Uint8Array([1, 2, 3]) }, { ...msg, data: new Uint8Array(0) }, { ...msg, data: Uint8Array.from([...pack(noise(6)), 1]) }, { ...msg, x: 2147483647 }, { ...msg, n: 64 }, { ...msg, n: -1 }])
    expect(() => decode(encode(bad))).toThrow()
})

it('keeps a full map of real terrain small when saved', () => {
  const seed = 7717, spawn = findSpawn(seed)
  const g = new Game({ id: 'big', name: 'Big', seed, building: false, updated: 1, version: 2 }, spawn)
  const n = g.maps.make(spawn.x, spawn.z)
  const m = g.maps.get(n)!
  for (let cx = m.ox >> 4; cx < (m.ox + MAP_SIZE) >> 4; cx++) for (let cz = m.oz >> 4; cz < (m.oz + MAP_SIZE) >> 4; cz++) g.world.load(cx, cz)
  const px = new Uint8Array(PIXELS)
  for (let z = 0; z < MAP_SIZE; z++) for (let x = 0; x < MAP_SIZE; x++) px[z * MAP_SIZE + x] = pixelAt(g.world, m.ox + x, m.oz + z)
  expect(g.maps.put(n, m.ox, m.oz, px)).toBe(true)
  expect(nonzero(px)).toBe(PIXELS)
  const kinds = new Set(px).size
  const text = JSON.stringify(g.snapshot().world.maps)
  console.log('map saved size', text.length, 'chars,', kinds, 'distinct pixel values')
  expect(kinds).toBeGreaterThan(2)
  expect(text.length).toBeLessThan(40000)
})

it('fills every column with seven maps in the hotbar', () => {
  const g = table()
  for (let i = 0; i < 7; i++) me(g).data.bag.pack[i] = stack(I.map, 1, g.maps.make(8, 8))
  run(g, {}, 50)
  for (let i = 0; i < 7; i++) expect(nonzero(g.maps.get(i)!.px)).toBe(256)
})

it('sends the second map even while the first keeps changing', () => {
  const { g, host, friend, line } = pair()
  for (let i = 0; i < 2; i++) host.person!.data.bag.pack[i] = stack(I.map, 1, g.maps.make(8, 8))
  for (let i = 0; i < 40; i++) {
    g.maps.get(0)!.version++
    friend.tick(neutral()); line.advance(0); host.tick({ a: neutral() }); line.advance()
  }
  line.advance(500)
  expect(friend.game!.maps.get(1)).toBeDefined()
})
