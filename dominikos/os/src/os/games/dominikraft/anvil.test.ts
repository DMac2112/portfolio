import { describe, expect, it, vi } from 'vitest'
import { B, BLOCKS, farmMeta } from './core/blocks'
import { Chunk } from './core/chunk'
import { RESULT, cell } from './core/inventory'
import { I, ITEMS, stack, type Stack } from './core/items'
import { join } from './core/anvil'
import { P, cleanPowers } from './core/powers'
import { initialExperience } from './core/experience'
import { match } from './core/recipes'
import { cleanCharacter } from './trust'
import { encode } from './net/wire'
import { decodeChunks, encodeChunks } from './core/save'
import { solo } from './solo.test-helper'

const at = { x: 8, y: 5, z: 8 }
const sword = (wear = 0, powers?: number[]) => stack(I.iron_sword, 1, wear, powers)
const uses = ITEMS[I.iron_sword].uses
const pw = (p: number, s: number) => p * 4 + s
function room() {
  const g = solo({ id: 'p', seed: 9, name: 'Anvil', building: false, updated: 0 }, { x: 5.5, y: 5, z: 5.5 })
  for (let cx = -1; cx <= 1; cx++) for (let cz = -1; cz <= 1; cz++) {
    const c = new Chunk(cx, cz)
    c.ids.fill(B.stone, 0, 256 * 5)
    g.world.attach(c)
  }
  g.world.set(at.x, at.y, at.z, B.anvil)
  return g
}
type Room = ReturnType<typeof room>
const open = (g: Room) => { g.life.station(B.anvil, at); g.data.xp = initialExperience({ level: 20, points: 0, seed: 1 }) }
const put = (g: Room, l: Stack, r: Stack) => { g.data.bag.bench![0] = l; g.data.bag.bench![1] = r; g.life.action({ kind: 'learn', offer: 9 }) }
const count = (g: Room, id: number) => {
  const b = g.data.bag
  return [...b.pack, ...b.armour, ...b.grid, ...b.bench ?? [], b.cursor].filter(s => s.id === id).reduce((n, s) => n + s.count, 0)
}
const calm = () => vi.spyOn(Math, 'random').mockReturnValue(.99)

describe('the anvil block', () => {
  it('has its id, recipe and plain reading of strange meta', () => {
    expect(B.anvil).toBe(127)
    expect(BLOCKS).toHaveLength(128)
    const g = (s: string) => stack(s === 'i' ? I.iron_ingot : 0)
    expect(match([g('i'), g('i'), g('i'), g(''), g('i'), g(''), g('i'), g('i'), g('i')])?.result.id).toBe(B.anvil)
    for (const m of [0, 1, 2]) expect(farmMeta(B.anvil, m)).toBe(m)
    for (let m = 3; m < 256; m++) expect(farmMeta(B.anvil, m)).toBe(0)
  })
  it('opens from a world with strange meta, and from a save, without refusing', () => {
    const g = room()
    const c = new Chunk(0, 0)
    for (const [i, m] of [3, 9, 200, 255, 2].entries()) { c.ids[i] = B.anvil; c.meta[i] = m }
    c.modified = true
    const back = decodeChunks(encodeChunks([c]))[0]
    expect([...back.meta.slice(0, 5)]).toEqual([0, 0, 0, 0, 2])
    for (const m of [3, 9, 200, 255]) g.world.set(at.x, at.y, at.z, B.anvil, m)
    open(g)
    expect(g.data.bag.desk).toBe(B.anvil)
    put(g, sword(), sword())
    const clean = cleanCharacter(JSON.parse(JSON.stringify(g.game.snapshot().people.guest)))
    expect(clean.survival!.bag.desk).toBe(B.anvil)
    expect(clean.survival!.bag.bench).toHaveLength(2)
  })
})

describe('joining two things', () => {
  it('adds what is left, and twelve in a hundred of the most, up to whole', () => {
    const r = join(sword(uses - 10), sword(uses - 20))!
    expect(r.result.wear).toBe(uses - 30 - Math.floor(uses * .12) < 0 ? 0 : uses - 30 - Math.floor(uses * .12))
    expect(r.cost).toBe(1)
    expect(join(sword(5), sword(5))?.result.wear).toBe(0)
    expect(join(sword(uses - 1), sword(uses - 1))!.result.wear).toBe(uses - 2 - Math.floor(uses * .12))
  })
  it('raises the same strength by one, keeps the higher otherwise', () => {
    expect(join(sword(0, [pw(P.keen, 1)]), sword(0, [pw(P.keen, 1)]))).toMatchObject({ result: { powers: [pw(P.keen, 2)] }, cost: 2 })
    expect(join(sword(0, [pw(P.keen, 3)]), sword(0, [pw(P.keen, 3)]))).toBeUndefined()
    expect(join(sword(0, [pw(P.keen, 2)]), sword(0, [pw(P.keen, 1)]))).toBeUndefined()
    expect(join(sword(0, [pw(P.keen, 1)]), sword(0, [pw(P.keen, 3)]))).toMatchObject({ result: { powers: [pw(P.keen, 3)] }, cost: 3 })
    expect(join(sword(0, [pw(P.keen, 1)]), sword(0, [pw(P.shove, 2)]))).toMatchObject({ result: { powers: [pw(P.keen, 1), pw(P.shove, 2)] }, cost: 2 })
  })
  it('drops a power the left one excludes, and keeps at most four', () => {
    const pick = stack(I.iron_pickaxe, 1, 0, [pw(P.plenty, 2)])
    expect(join(pick, stack(I.iron_pickaxe, 1, 0, [pw(P.whole, 1)]))).toBeUndefined()
    const many = join(sword(0, [pw(P.keen, 1), pw(P.shove, 1), pw(P.sturdy, 1)]), sword(0, [pw(P.ember, 2), pw(P.sturdy, 1), pw(P.keen, 1)]))!
    expect(many.result.powers).toHaveLength(4)
    expect(cleanPowers(I.iron_sword, many.result.powers)).toEqual(many.result.powers)
    expect(many.result.powers).toContain(pw(P.keen, 2))
    expect(many.result.powers).toContain(pw(P.sturdy, 2))
  })
  it('costs a level for repair plus the strengths it added, between 1 and 30', () => {
    expect(join(sword(10, [pw(P.keen, 1)]), sword(0, [pw(P.keen, 1), pw(P.shove, 2)]))!.cost).toBe(1 + 2 + 2)
    expect(join(sword(0), sword(0, [pw(P.keen, 1)]))!.cost).toBe(1)
    expect(join(sword(0), sword(0, [pw(P.keen, 3), pw(P.shove, 2), pw(P.ember, 2), pw(P.sturdy, 3)]))!.cost).toBe(10)
  })
  it('gives nothing when nothing changes, or for things of different kinds', () => {
    expect(join(sword(), sword())).toBeUndefined()
    expect(join(sword(0, [pw(P.keen, 1)]), sword())).toBeUndefined()
    expect(join(sword(5), stack(I.diamond_sword, 1, 5))).toBeUndefined()
    expect(join(stack(I.apple), stack(I.apple))).toBeUndefined()
    expect(join(stack(I.iron_sword, 2, 5), sword(5))).toBeUndefined()
    expect(join(sword(5), stack())).toBeUndefined()
  })
  it('never changes what it was given', () => {
    const l = sword(5, [pw(P.keen, 1)]), r = sword(7, [pw(P.keen, 1), pw(P.shove, 1)])
    const before = JSON.stringify([l, r])
    join(l, r)
    expect(JSON.stringify([l, r])).toBe(before)
  })
  it('keeps powers taught at the learning table', () => {
    const r = join(sword(9, [pw(P.keen, 2), pw(P.ember, 1)]), sword(3))!
    expect(r.result.powers).toEqual([pw(P.keen, 2), pw(P.ember, 1)])
    expect(r.cost).toBe(1)
  })
})

describe('taking the result', () => {
  it('pays and takes both things once, whatever the clicks', () => {
    calm()
    const g = room()
    open(g)
    put(g, sword(20), sword(20, [pw(P.keen, 1)]))
    expect(cell(g.data.bag, RESULT)?.powers).toEqual([pw(P.keen, 1)])
    const level = g.data.xp.level
    g.life.action({ kind: 'click', index: RESULT })
    expect(g.data.bag.cursor).toMatchObject({ id: I.iron_sword })
    expect(g.data.bag.bench!.map(s => s.id)).toEqual([0, 0])
    expect(g.data.xp.level).toBe(level - 2)
    for (let i = 0; i < 4; i++) for (const kind of ['click', 'shift', 'drop'] as const) g.life.action({ kind, index: RESULT })
    expect(g.data.xp.level).toBe(level - 2)
    expect(count(g, I.iron_sword)).toBe(1)
    vi.restoreAllMocks()
  })
  it('works by shift, swap and drop, each once', () => {
    calm()
    for (const kind of ['shift', 'swap', 'drop'] as const) {
      const g = room()
      open(g)
      const out: Stack[] = []
      vi.spyOn(g.entities, 'drop').mockImplementation((s: Stack) => { out.push(s) })
      put(g, sword(20), sword(20))
      g.life.action({ kind, index: RESULT, hot: 3 })
      g.life.action({ kind, index: RESULT, hot: 3 })
      expect(g.data.xp.level).toBe(19)
      expect(count(g, I.iron_sword) + out.length).toBe(1)
      if (kind === 'drop') expect(out[0].id).toBe(I.iron_sword)
      else expect(g.data.bag.pack.filter(s => s.id === I.iron_sword)).toHaveLength(1)
    }
    vi.restoreAllMocks()
  })
  it('does nothing with a full bag or a full hand, and takes nothing twice later', () => {
    calm()
    const g = room()
    open(g)
    for (let i = 0; i < 36; i++) g.data.bag.pack[i] = stack(I.cobblestone, 64)
    put(g, sword(20), sword(20))
    const before = JSON.stringify([g.data.bag, g.data.xp])
    g.life.action({ kind: 'shift', index: RESULT })
    g.life.action({ kind: 'swap', index: RESULT, hot: 2 })
    expect(JSON.stringify([g.data.bag, g.data.xp])).toBe(before)
    g.data.bag.pack[0] = stack()
    g.data.bag.cursor = stack(I.apple)
    const held = JSON.stringify([g.data.bag, g.data.xp])
    g.life.action({ kind: 'click', index: RESULT })
    expect(JSON.stringify([g.data.bag, g.data.xp])).toBe(held)
    g.life.action({ kind: 'shift', index: RESULT })
    expect(g.data.bag.pack[0].id).toBe(I.iron_sword)
    expect(g.data.xp.level).toBe(19)
    vi.restoreAllMocks()
  })
  it('needs the levels, and is free when building', () => {
    calm()
    const g = room()
    open(g)
    g.data.xp = initialExperience({ level: 1, points: 0, seed: 1 })
    put(g, sword(20), sword(20, [pw(P.keen, 3)]))
    g.life.action({ kind: 'click', index: RESULT })
    expect(g.data.bag.cursor.id).toBe(0)
    expect(g.data.bag.bench![1].powers).toBeDefined()
    expect(g.data.xp.level).toBe(1)
    const b = solo({ id: 'q', seed: 9, name: 'Free', building: true, updated: 0 }, { x: 5.5, y: 5, z: 5.5 })
    b.world.attach(new Chunk(0, 0))
    b.world.set(at.x, at.y, at.z, B.anvil)
    b.life.station(B.anvil, at)
    put(b as Room, sword(20), sword(20, [pw(P.keen, 3)]))
    b.life.action({ kind: 'click', index: RESULT })
    expect(b.data.bag.cursor.id).toBe(I.iron_sword)
    vi.restoreAllMocks()
  })
  it('closing in the middle returns both things, once', () => {
    const g = room()
    open(g)
    put(g, sword(20), sword(20))
    g.life.action({ kind: 'close' })
    g.life.action({ kind: 'close' })
    g.life.action({ kind: 'click', index: RESULT })
    expect(count(g, I.iron_sword)).toBe(2)
    expect(g.data.xp.level).toBe(20)
    expect(g.data.bag.bench).toBeUndefined()
  })
  it('gives two people at the same anvil separate places', () => {
    calm()
    const g = room()
    const b = g.game.join('b', 'Other')
    open(g)
    b.life.station(B.anvil, at)
    b.data.xp = initialExperience({ level: 20, points: 0, seed: 2 })
    put(g, sword(20), sword(20))
    b.life.action({ kind: 'click', index: RESULT })
    expect(g.data.bag.bench![0].id).toBe(I.iron_sword)
    expect(b.data.xp.level).toBe(20)
    g.life.action({ kind: 'click', index: RESULT })
    expect(g.data.xp.level).toBe(19)
    expect(b.data.xp.level).toBe(20)
    vi.restoreAllMocks()
  })
  it('ignores a forged message beyond a normal click', () => {
    calm()
    const g = room()
    open(g)
    // Nothing in the places: no result, so none of these do anything.
    const empty = JSON.stringify([g.data.bag, g.data.xp])
    for (const a of [{ kind: 'click', index: RESULT }, { kind: 'shift', index: RESULT }, { kind: 'learn', offer: 0 }, { kind: 'gather', index: RESULT }] as const) g.life.action(a)
    expect(JSON.stringify([g.data.bag, g.data.xp])).toBe(empty)
    // Things the anvil does not take stay out, and a message cannot name a cost.
    g.data.bag.pack[0] = stack(I.apple)
    g.life.action({ kind: 'shift', index: 0 })
    expect(g.data.bag.bench!.map(s => s.id)).toEqual([0, 0])
    put(g, sword(20), sword(20))
    g.life.action({ kind: 'click', index: RESULT, cost: 0, right: true } as never)
    expect(g.data.xp.level).toBe(19)
    expect(() => encode({ kind: 'bag', seq: 1, action: { kind: 'click', index: RESULT, cost: 0 } as never })).toThrow()
    vi.restoreAllMocks()
  })
})

describe('the anvil wears and breaks', () => {
  const use = (g: Room) => { put(g, sword(20), sword(20)); g.life.action({ kind: 'click', index: RESULT }); g.data.bag.cursor = stack() }
  it('cracks now and then', () => {
    const g = room()
    open(g)
    vi.spyOn(Math, 'random').mockReturnValue(.99)
    use(g)
    expect(g.world.meta(at.x, at.y, at.z)).toBe(0)
    vi.spyOn(Math, 'random').mockReturnValue(0)
    use(g)
    expect(g.world.meta(at.x, at.y, at.z)).toBe(1)
    use(g)
    expect(g.world.meta(at.x, at.y, at.z)).toBe(2)
    expect(g.world.get(at.x, at.y, at.z)).toBe(B.anvil)
    vi.restoreAllMocks()
  })
  it('breaks after the last crack and closes every window, returning the things', () => {
    const g = room()
    const b = g.game.join('b', 'Other')
    g.world.set(at.x, at.y, at.z, B.anvil, 2)
    open(g)
    b.life.station(B.anvil, at)
    b.data.bag.bench![0] = sword(1)
    vi.spyOn(Math, 'random').mockReturnValue(0)
    use(g)
    expect(g.world.get(at.x, at.y, at.z)).toBe(0)
    expect(g.data.bag.bench).toBeUndefined()
    expect(b.data.bag.bench).toBeUndefined()
    expect(g.life.open).toBe(false)
    expect(b.life.open).toBe(false)
    expect(count(b as never, I.iron_sword)).toBe(1)
    expect(count(g, I.iron_sword)).toBe(1) // the joined one, put away
    vi.restoreAllMocks()
  })
})

for (const desk of [B.anvil,B.learning_table]) {
  it.each(['close','walk','death','reload','friend','friend full grid','break','blast'])('full bag at '+desk+' preserves both inputs once on %s', event => {
    const g=room(), game=g.game
    g.world.set(at.x,at.y,at.z,desk)
    let p=event.startsWith('friend')?game.join('v','Visitor',undefined,true):g
    p.data.bag.pack=p.data.bag.pack.map(()=>stack(B.stone,64))
    p.life.station(desk,at)
    if(event==='friend full grid') p.data.bag.grid=p.data.bag.grid.map(()=>stack(B.stone,64))
    const inputs=[sword(7),desk===B.anvil?sword(13):stack(I.blue_stone,6)]
    p.data.bag.bench=inputs.map(s=>({...s}))
    if (event==='close') p.life.action({kind:'close'})
    if (event==='walk') { p.player.x=20; game.tick({}) }
    if (event==='death') p.hurt(100,'fall')
    if (event==='reload') p=solo(game.info,g.player,JSON.parse(JSON.stringify(game.snapshot())))
    if (event.startsWith('friend')) {
      game.leave('v')
      p=game.join('v','Visitor',undefined,true)
    }
    if (event==='break') game.breakBlock(at,0)
    if (event==='blast') { p.data.body.safe=10; game.explode({x:8.5,y:5.5,z:8.5}) }
    const b=p.data.bag
    expect(b.bench).toBeUndefined()
    if(event==='close'||event==='friend full grid') {
      const dropped=p.entities.all.filter(e=>inputs.some(s=>s.id===e.s.id))
      expect(dropped).toHaveLength(2)
      for(const e of dropped) expect(e.p.y).toBe(p.player.y)
    }
    const check=()=>{
      const all=[...b.pack,...b.grid,b.cursor,...p.entities.all.map(e=>e.s)]
      for (const s of inputs) expect(all.filter(t=>t.id===s.id && t.wear===s.wear).reduce((n,t)=>n+t.count,0)).toBe(s.count)
    }
    check()
    p.life.action({kind:'close'})
    check()
  })
}
