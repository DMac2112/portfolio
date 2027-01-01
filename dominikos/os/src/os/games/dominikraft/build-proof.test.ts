import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Game, neutral, type Controls } from './game'
import { Chunk, index } from './core/chunk'
import { random } from './core/noise'
import { B, BLOCKS, POT_PLANTS } from './core/blocks'
import { decodeChunks, encodeChunks } from './core/save'
import { FENCE_ICONS } from './render/hand'
import { blockLayers, iconLayers } from './render/stacks'
import { Host } from './net/host'
import { Friend } from './net/friend'
import { Pipe } from './net/pipe'
import { v2Fixture } from './v2-fixture'
import { fileName, pack, unpack } from './worldfile'
import { blockList } from './ui/catalogue'
import { I, ITEMS, stack } from './core/items'
import { P } from './core/powers'
import { FAMILIES } from './core/families'
import { recipes } from './core/recipes'

/** Every block added by the building set: ids after the cage. */
const NEW = BLOCKS.filter(b => b.id > B.cage && b.id < B.coloured_glass)
const KINDS = ['slab','stairs','door','trapdoor','fence','gate','pane','lantern','pot']

beforeEach(() => {
  vi.spyOn(Math, 'random').mockImplementation(random(31))
  vi.spyOn(Date, 'now').mockReturnValue(1700000000000)
})
afterEach(() => { vi.restoreAllMocks() })

it('has 25 new blocks, all of the new kinds, appended after the cage', () => {
  expect(NEW.length).toBe(25)
  expect(new Set(NEW.map(b => b.shape))).toEqual(new Set(['slab','stairs','door','trapdoor','fence','gate','pane','lantern','pot']))
  expect(NEW.every(b => KINDS.includes(b.shape))).toBe(true)
})

function floor() {
  const c = new Chunk(0, 0)
  c.ids.fill(B.stone, 0, 256 * 5)
  return c
}
/** A survival game: the friend's person holds a Swift 3 + Sturdy 3 pickaxe and wears Fins 3 + Feather 3 boots; `walk` makes it move about. */
interface Kit { held: number[]; walk?: boolean }
const at = (power: number, level: number) => power * 4 + level
function pair(make: () => Chunk = floor, y = 5, kit?: Kit) {
  const g = new Game({ id: '', name: 'test', seed: 782, building: !kit, updated: 1700000000000 }, { x: 8.5, y, z: 8.5 })
  g.world.attach(make())
  g.join('a', 'Host')
  g.join('known', 'Guest'); g.leave('known')
  const line = new Pipe(80, 0, 9), corrections: number[] = []
  const host = new Host(g, line.fromHost, { now: line.now })
  const friend = new Friend(line.fromFriend, { now: line.now, onCorrection: n => corrections.push(n) })
  line.connect(host, friend)
  friend.join('Guest')
  line.advance(1000)
  expect(friend.ready).toBe(true)
  friend.game!.world.attach(make())
  if (kit) {
    const bagOf = host.person!.data.bag
    kit.held.forEach((id, i) => {
      bagOf.pack[i] = id === I.iron_pickaxe ? stack(id, 1, 0, [at(P.swift, 3), at(P.sturdy, 3)]) : stack(id, 64)
    })
    bagOf.armour[3] = stack(I.iron_boots, 1, 0, [at(P.fins, 3), at(P.feather, 3)])
    for (let i = 0; i < 12; i++) { host.tick({ a: neutral() }); line.advance() } // the friend hears what it holds before it moves
  }
  line.advance(500)
  return { g, line, host, friend, corrections }
}

function proof(seed:number, held:number[], mine:number, make: () => Chunk = floor, y = 5, kit?: Kit) {
  const { g, line, host, friend, corrections } = pair(make, y, kit)
  const rnd = random(seed)
  const pick = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)]
  let equip = held[0], pitch = -1.2, yaw = 0
  const seen = new Set<number>()
  let swam = 0
  for (let i = 0; i < 2000; i++) {
    if (i % 10 === 0) {
      equip = pick(held)
      pitch = -1.4 + rnd() * 1.5
      yaw = Math.floor(rnd() * 8) * Math.PI / 4
    }
    const r = rnd()
    const c: Partial<Controls> = { yaw, pitch, equip, selected: 0, place: r < .7, mine: r > mine, sneak: rnd() < .08 }
    if (kit) Object.assign(c, { equip: 0, selected: kit.held.indexOf(equip) })
    if (kit?.walk) Object.assign(c, { place: false, mine: false, forward: rnd() < .6 ? 1 : 0, sprint: rnd() < .3, jump: rnd() < .1 })
    friend.tick({ ...neutral(), ...c })
    line.advance(0)
    host.tick({ a: neutral() })
    line.advance()
    if (host.person!.player.water) swam++
    if (i % 3 === 0) for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) for (let y = 5; y < 9; y++) seen.add(g.world.get(x, y, z))
  }
  for (let i = 0; i < 24; i++) { host.tick(); line.advance() }
  line.advance(1200)
  const kinds = new Set([...seen].map(id => BLOCKS[id]?.shape))
  const glass = new Set<number>(), wool = new Set<number>()
  const hostChunk = g.world.chunks.get('0,0')!
  for (let k = 0; k < hostChunk.ids.length; k++) {
    if (hostChunk.ids[k] === B.coloured_glass) glass.add(hostChunk.meta[k] >> 4)
    if (hostChunk.ids[k] === B.wool) wool.add(hostChunk.meta[k] >> 4)
  }
  console.log('proof steps corrections', corrections.length, 'max', Math.max(0, ...corrections), 'kinds seen', [...kinds].join(','))
  // Walking leaves rounding of about 1e-7 between the friend's sums and the host's, and no more.
  if (kit?.walk) expect(Math.max(0, ...corrections)).toBeLessThan(1e-5)
  else expect(corrections.length).toBe(0)
  expect([host.wrong, friend.wrong, friend.unconfirmed]).toEqual([0, 0, 0])
  const a = g.world.chunks.get('0,0')!, b = friend.game!.world.chunks.get('0,0')!
  expect(Buffer.from(a.ids).equals(b.ids) && Buffer.from(a.meta).equals(b.meta)).toBe(true)
  return Object.assign(seen, { glass, wool, swam, shapes: kinds.size })
}

it.each([7, 5150, 31337])('the friend predicts 2000 random steps (seed %i) with the new blocks without a correction', seed => {
  // New blocks, plants for the pots, and some plain blocks to build against.
  const seen = proof(seed, [...NEW.map(b => b.id), ...POT_PLANTS, B.stone, B.oak_planks, B.glass], .985)
  expect(seen.size).toBeGreaterThan(4)
  expect(seen.shapes).toBeGreaterThan(4)
}, 60000)
it.each([7, 5150, 31337])('the friend places and breaks every kind of coloured glass (seed %i) without a correction', seed => {
  const kinds = FAMILIES[0].items.map(k => I[k])
  const seen = proof(seed, [...kinds, B.stone, B.glass], .93)
  // Every kind appears in the world, and two kinds sit side by side without merging.
  for (const k of kinds) expect(ITEMS[k].kind).toBe(kinds.indexOf(k))
  expect(seen.has(B.coloured_glass)).toBe(true)
  expect(seen.glass.size).toBeGreaterThan(5)
}, 60000)
it.each([7, 5150, 31337])('the friend places and breaks every kind of new wool (seed %i) without a correction', seed => {
  const kinds = FAMILIES[1].items.map(k => I[k])
  const seen = proof(seed, [...kinds, B.stone, B.white_wool], .93)
  expect(seen.has(B.wool)).toBe(true)
  expect(seen.wool.size).toBeGreaterThan(3)
}, 60000)
it.each([7, 5150, 31337])('the friend places and breaks carpets and coloured panes (seed %i) without a correction', seed => {
  const kinds = [...FAMILIES[2].items, ...FAMILIES[3].items].map(k => I[k])
  const seen = proof(seed, [...kinds, B.stone, B.glass_pane], .93)
  expect(seen.has(B.carpet) || seen.has(B.coloured_pane)).toBe(true)
}, 60000)
it.each([7, 5150, 31337])('the friend hangs, cycles and breaks wall pictures (seed %i) without a correction', seed => {
  const kinds = FAMILIES[4].items.map(k => I[k])
  const seen = proof(seed, [...kinds, ...Array(12).fill(B.stone), 0], .93)
  expect(seen.has(B.wall_picture)).toBe(true)
}, 60000)

/** A floor whose top layer is farmland (alternating dry and wet), with a few raised blocks for cake to stand on. */
function field() {
  const c = floor()
  for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) { c.ids[index(x, 4, z)] = B.farmland; c.meta[index(x, 4, z)] = x & 1 ? 7 : 0 }
  return c
}
const SEEDS = [I.carrot, I.potato, I.beetroot_seeds, I.pumpkin_seeds, I.melon_seeds]
it.each([7, 5150, 31337])('the friend plants every crop on farmland, eats cake and lands on hay (seed %i) without a correction', seed => {
  const seen = proof(seed, [...SEEDS, I.bone_meal, B.cake, B.hay, B.stone, B.dirt], .93, field, 4.9375)
  expect(seen.has(B.crops)).toBe(true)
}, 60000)

it('opens a world saved before the new blocks with the same blocks', () => {
  const [chunk] = decodeChunks(v2Fixture.changedChunk)
  const ids = [...new Set(chunk.ids)]
  console.log('fixture ids', ids.join(','))
  expect(Math.max(...ids)).toBeLessThanOrEqual(B.cage)
  const again = decodeChunks(encodeChunks([chunk]))[0]
  expect(Buffer.from(again.ids).equals(chunk.ids) && Buffer.from(again.meta).equals(chunk.meta)).toBe(true)
  // Old ids keep their names: nothing was inserted before the cage.
  expect(BLOCKS[B.cage].key).toBe('cage')
  expect(BLOCKS[B.cage + 1].key).toBe('birch_slab')
  expect(B.coloured_glass - 1 - B.cage).toBe(25)
})

it('files out and in again with every new block at every meta', async () => {
  const info = { id: 'proof', name: 'Proof', seed: 5, building: true, updated: 1 }
  const g = new Game(info, { x: 0, y: 70, z: 0 })
  g.join('guest', 'Guest')
  const c = new Chunk(0, 0)
  c.modified = true
  let n = 0
  for (const b of NEW) for (let m = 0; m < 16; m++, n++) {
    const at = index(n % 16, 20 + Math.floor(n / 256), Math.floor(n / 16) % 16)
    c.ids[at] = b.id
    c.meta[at] = m
  }
  expect(n).toBe(400)
  const save = { info, ...g.snapshot(), chunks: new Map([['0,0', encodeChunks([c])]]) }
  const file = await pack(save)
  expect(fileName(info)).toBeTruthy()
  const back = await unpack(file)
  const d = decodeChunks(back.chunks.get('0,0')!)[0]
  expect(Buffer.from(d.ids).equals(c.ids)).toBe(true)
  expect(Buffer.from(d.meta).equals(c.meta)).toBe(true)
})

it('keeps both picture stacks inside the 256 layers', () => {
  console.log('layers', { blocks: blockLayers(), icons: iconLayers(), fence: FENCE_ICONS.length })
  expect(blockLayers()).toBeLessThanOrEqual(256)
  expect(iconLayers()).toBeLessThanOrEqual(256)
})

it('lists every block once in the building list, new ones beside their material, with plain names', () => {
  const list = blockList()
  expect(new Set(list.map(t => t.id)).size).toBe(list.length)
  expect(list.some(t => t.id === B.crops)).toBe(false)
  expect(list.length).toBe(BLOCKS.length - 2 + 15 + 7 + 15 + 15 + 7 + 1) // signals: button and plate have 2 kinds, the piston head is never listed; coloured glass 16 kinds, new wool 8, coloured panes 16, carpets 16, pictures 8, one block id each
  const at = (k: string) => list.findIndex(t => t.key === k)
  expect(at('birch_slab')).toBe(at('birch_planks') + 1)
  expect(at('oak_fence_gate')).toBeGreaterThan(at('oak_planks'))
  expect(at('oak_fence_gate')).toBeLessThan(at('oak_planks') + 10)
  expect(at('hay')).toBe(at('wheat') + 1)
  expect(at('cake')).toBe(at('wheat') + 2)
  expect(at('iron_bars')).toBeGreaterThan(at('glass'))
  expect(at('lantern')).toBeGreaterThan(at('torch'))
  for (const [k, n] of [['birch_slab','Birch slab'],['stone_brick_stairs','Stone brick stairs'],
    ['oak_fence_gate','Oak fence gate'],['glass_pane','Glass pane'],['flower_pot','Flower pot']])
    expect(ITEMS[I[k]].name).toBe(n)
})
it('has a recipe for every new block', () => {
  for (const b of NEW) expect(recipes.some(r => r.result.id === b.id), b.key).toBe(true)
})

it('the friend predicts 2000 random steps with signal parts',()=>{
  const seen=proof(5150,[B.lever,I.stone_button,I.wood_plate,B.repeater,B.spark_dust,B.spark_block,
    B.spark_torch,B.spark_lamp,B.iron_door,B.iron_trapdoor,B.note_block,B.dispenser,B.stone],.96)
  expect([...seen].filter(id=>id>=B.spark_dust).length).toBeGreaterThan(5)
},60000)

/** A floor with a pool two blocks deep, so Fins has water to work in. */
function pool() {
  const c = floor()
  for (let z = 3; z < 13; z++) for (let x = 3; x < 13; x++) { c.ids[index(x, 5, z)] = B.water; c.ids[index(x, 6, z)] = B.water }
  return c
}
const KIT = [I.iron_pickaxe, B.stone, B.oak_planks, B.glass, B.dirt]
it.each([7, 5150, 31337])('the friend digs and builds with a Swift 3 + Sturdy 3 pickaxe in hand and Fins 3 + Feather 3 boots worn (seed %i) without a correction', seed => {
  const seen = proof(seed, KIT, .93, floor, 5, { held: KIT })
  expect(seen.size).toBeGreaterThan(2)
}, 60000)
it.each([5150, 31337, 20])('the friend swims and walks in a pool with Fins 3 and predicts what the host does (seed %i)', seed => {
  const seen = proof(seed, KIT, .93, pool, 5, { held: KIT, walk: true })
  expect(seen.swam).toBeGreaterThan(500)
}, 60000)
