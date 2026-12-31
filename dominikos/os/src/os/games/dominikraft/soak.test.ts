// Seeded machine play with rules that must always hold. Every normal test run plays a short round.
// DOMINIKRAFT_SOAK=20 plays twenty times as long.
import { afterEach, describe, expect, it } from 'vitest'
import { B, BLOCKS } from './core/blocks'
import { destroy, place } from './building'
import { World } from './core/world'
import { Chunk } from './core/chunk'
import { DUNGEON_CHEST_FLAG, dungeonChestLoot } from './core/dungeon'
import { smelt } from './core/furnace'
import { ARM, BOX, CURSOR, GRID, planFill, RESULT, type Action, type Bag } from './core/inventory'
import { ITEMS, I, stack, type Stack } from './core/items'
import { random } from './core/noise'
import { match, recipes } from './core/recipes'
import { TRADE_OFFERS, VILLAGER_TRADES } from './core/swaps'
import { solo } from './solo.test-helper'
import { neutral } from './game'
import { address } from './survival'
import { wildlife } from './wildlife'

const SOAK = Math.max(1, Number(process.env.DOMINIKRAFT_SOAK ?? 1))
const chance = Math.random
afterEach(() => { Math.random = chance })

/** One seed for the actions and, through Math.random, for loot, scatter and blasts. */
function dice(seed: number) {
  Math.random = random(seed * 7919 + 1)
  const r = random(seed * 104729 + 5)
  return {
    chance: (p: number) => r() < p,
    int: (n: number) => Math.floor(r() * n),
    pick: <T>(list: readonly T[]) => list[Math.floor(r() * list.length)],
  }
}

function flat(radius = 1, floorY = 4, floor = B.stone, building = false, version = 1) {
  const g = solo({ id: 'soak', name: 'Soak', seed: 91, building, updated: 0, version }, { x: 8.5, y: floorY, z: 8.5 })
  for (let cx = -radius; cx <= radius; cx++) for (let cz = -radius; cz <= radius; cz++) {
    const c = new Chunk(cx, cz)
    c.ids.fill(floor, 0, floorY * 256)
    g.world.attach(c)
  }
  return g
}

const chestAt = { x: 8, y: 4, z: 5 }, kilnAt = { x: 9, y: 4, z: 5 }, tableAt = { x: 10, y: 4, z: 5 }
type Tally = Map<string, number>
const label = (s: Stack) => ITEMS[s.id].key + (s.wear ? ' worn ' + s.wear : '')
function add(n: Tally, s: Stack, times = 1) {
  if (s.id && times) n.set(label(s), (n.get(label(s)) ?? 0) + s.count * times)
}
/** Everything there is: bag, armour, crafting field, hand, chests, furnaces and the ground. */
function owned(g: ReturnType<typeof solo>) {
  const n: Tally = new Map(), { bag } = g.data, { chests, kilns } = g.game.things
  for (const s of [...bag.pack, ...bag.armour, ...bag.grid, bag.cursor]) add(n, s)
  for (const c of Object.values(chests)) for (const s of c) add(n, s)
  for (const k of Object.values(kilns)) for (const s of k.slots) add(n, s)
  for (const e of g.entities.all) if (e.kind !== 'fuse') add(n, e.s)
  // A dungeon chest nobody has opened yet.
  const { x, y, z } = chestAt
  if (g.world.meta(x, y, z) & DUNGEON_CHEST_FLAG && !(address(chestAt) in chests)) for (const s of dungeonChestLoot(g.info.seed, x, y, z)) add(n, s)
  return n
}
function change(from: Tally, to: Tally) {
  const out: string[] = []
  for (const k of new Set([...from.keys(), ...to.keys()])) {
    const d = (to.get(k) ?? 0) - (from.get(k) ?? 0)
    if (d) out.push(`${k} ${d > 0 ? '+' : ''}${d}`)
  }
  return out.sort().join(', ')
}

/** Every field holds a possible stack of its own, and only what belongs there. */
function untidy(g: ReturnType<typeof solo>) {
  const { bag } = g.data, { chests, kilns } = g.game.things
  const cells: [string, Stack][] = [
    ...bag.pack.map((s, i): [string, Stack] => ['pack ' + i, s]), ...bag.armour.map((s, i): [string, Stack] => ['armour ' + i, s]),
    ...bag.grid.map((s, i): [string, Stack] => ['grid ' + i, s]), ['cursor', bag.cursor],
    ...Object.entries(chests).flatMap(([k, c]) => c.map((s, i): [string, Stack] => [`chest ${k} ${i}`, s])),
    ...Object.entries(kilns).flatMap(([k, f]) => f.slots.map((s, i): [string, Stack] => [`furnace ${k} ${i}`, s])),
    ...g.entities.all.map((e, i): [string, Stack] => ['ground ' + i, e.s]),
  ]
  const seen = new Set<Stack>()
  for (const [where, s] of cells) {
    const item = ITEMS[s.id]
    if (!item || seen.has(s) || !Number.isInteger(s.count) || !Number.isInteger(s.wear)) return `${where}: ${JSON.stringify(s)}`
    if (s.id ? s.count < 1 || s.count > item.stack || s.wear < 0 || s.wear > 0 && s.wear >= item.uses : s.count || s.wear) return `${where}: ${JSON.stringify(s)}`
    seen.add(s)
  }
  if (bag.pack.length !== 36 || bag.armour.length !== 4) return 'size'
  if (bag.armour.some((s, i) => s.id && ITEMS[s.id].slot !== i)) return 'armour'
  for (const f of Object.values(kilns)) {
    if (f.slots[0].id && !smelt(f.slots[0].id)) return 'furnace input'
    if (f.slots[1].id && !ITEMS[f.slots[1].id].fuel && f.slots[1].id !== I.bucket) return 'furnace fuel'
  }
  return ''
}

const materials = [...new Set(recipes.flatMap(r => r.cells.flat()))].filter(Boolean)
const smeltable = ITEMS.filter(a => a && smelt(a.id)).map(a => a.id), fuels = ITEMS.filter(a => a?.fuel).map(a => a.id)

describe('things', () => {
  function workshop() {
    const g = flat()
    g.world.set(chestAt.x, 4, chestAt.z, B.chest)
    g.world.set(kilnAt.x, 4, kilnAt.z, B.furnace)
    g.world.set(tableAt.x, 4, tableAt.z, B.crafting_table)
    g.game.creatures = wildlife(g.game, 0, {
      v: 1, nextId: 9, creatures: VILLAGER_TRADES.map((trade, i) => ({
        id: i + 1, kind: 'villager', coat: trade, baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false,
        x: 2.5 + i, y: 4, z: 14.5, yaw: 0, hp: 20, breedCd: 0, eggTimer: 1e9,
      })),
    })
    return g
  }

  it('are neither lost nor doubled, whatever is clicked, thrown, broken or swapped', () => {
    for (let seed = 1; seed <= 8 * SOAK; seed++) {
      const d = dice(seed), g = workshop(), { data, world } = g
      const something = () => {
        const id = d.chance(.6) ? d.pick(materials) : d.pick(ITEMS.filter(a => a && a.id)).id
        const item = ITEMS[id]
        return stack(id, 1 + d.int(d.chance(.3) ? item.stack : Math.min(item.stack, 9)), item.uses && d.chance(.5) ? d.int(item.uses) : 0)
      }
      const possible = () => {
        const first = d.int(recipes.length)
        for (let i = 0; i < 20; i++) if (planFill(data.bag, recipes[(first + i) % recipes.length])) return (first + i) % recipes.length
        return first
      }
      for (let n = 0; n < 700; n++) {
        const what = d.int(100)
        let act: Action | undefined, name = '', wanted: string | undefined = ''
        if (what < 6) {
          for (const s of data.bag.pack) if (!s.id && d.chance(.5)) Object.assign(s, something())
          for (const f of Object.values(g.game.things.kilns)) if (!f.slots[0].id && !f.slots[1].id) {
            f.slots[0] = stack(d.pick(smeltable), 1 + d.int(4))
            f.slots[1] = stack(d.pick(fuels))
          }
        }
        const before = owned(g), grid = data.bag.grid.map(s => ({ ...s })), ready = match(grid)
        if (what < 60) {
          const last = data.bag.chest ? BOX + 27 : data.bag.kiln ? BOX + 3 : BOX
          const index = ready && d.chance(.7) ? RESULT : d.pick([CURSOR, d.int(36), d.int(36), d.int(last), ARM + d.int(4), GRID + d.int(data.bag.grid.length), RESULT, BOX + d.int(27)])
          const right = d.chance(.4)
          act = d.pick<Action>([
            { kind: 'click', index, right }, { kind: 'click', index, right }, { kind: 'shift', index }, { kind: 'gather', index },
            { kind: 'drop', index, right }, { kind: 'swap', index, hot: d.int(9) }, { kind: 'fill', recipe: possible() },
            { kind: 'spread', indices: Array.from({ length: 1 + d.int(9) }, () => d.int(last)), right },
          ])
          name = JSON.stringify(act)
          g.life.action(act)
        } else if (what < 72) {
          const at = d.pick([chestAt, kilnAt, tableAt])
          name = 'station ' + at.x
          if (d.chance(.3)) g.life.action({ kind: 'open' })
          else g.life.station(world.get(at.x, at.y, at.z), at)
        } else if (what < 78) { name = 'close'; g.life.action({ kind: 'close' }) }
        else if (what < 90) {
          const steps = 1 + d.int(d.chance(.2) ? 300 : 30), c = { ...neutral(), drop: d.chance(.4), selected: d.int(9) }
          name = 'steps ' + steps + JSON.stringify(c)
          const fuelled = Object.values(g.game.things.kilns)
          const inside = fuelled.map(f => f.slots.map(s => ({ ...s })))
          for (let i = 0; i < steps; i++) g.tick(c)
          // What the furnace turned into something else.
          const fired: Tally = new Map()
          fuelled.forEach((f, i) => f.slots.forEach((s, j) => { add(fired, inside[i][j], -1); add(fired, s) }))
          for (const [k, v] of fired) if (!v) fired.delete(k)
          wanted = undefined
          const outside: Tally = new Map(owned(g))
          for (const [k, v] of fired) outside.set(k, (outside.get(k) ?? 0) - v)
          expect(change(before, outside), `seed ${seed}, ${n}: ${name}`).toBe('')
          fuelled.forEach((f, i) => {
            const made = f.slots[2].count - inside[i][2].count
            expect(inside[i][0].count - f.slots[0].count, `seed ${seed}, ${n}: smelted`).toBe(made)
          })
        } else if (what < 93) {
          const at = d.pick([chestAt, kilnAt, tableAt]), id = world.get(at.x, at.y, at.z)
          name = 'break ' + BLOCKS[id].key
          g.game.breakBlock(at, d.pick([I.diamond_pickaxe, I.diamond_axe, 0]), d.chance(.2))
          // The block itself lies on the ground too, if the tool was right.
          const rest = owned(g)
          expect(['', BLOCKS[id].key + ' +1'], `seed ${seed}, ${n}: ${name}`).toContain(change(before, rest))
          wanted = undefined
          world.set(at.x, at.y, at.z, id, id === B.chest && d.chance(.5) ? DUNGEON_CHEST_FLAG : 0)
        } else if (what < 96) {
          name = 'die'
          g.life.hurt(1e4, 'soak', undefined, false)
          expect(data.body.death || data.body.safe, name).toBeTruthy()
          if (d.chance(.5)) for (let i = 0; i < 30; i++) g.tick(neutral())
          g.life.action({ kind: 'respawn' })
        } else {
          const id = 1 + d.int(4), offer = d.int(3)
          name = `swap ${id} ${offer}`
          g.openSwap(id)
          const middle = owned(g)
          expect(change(before, middle), `seed ${seed}, ${n}: open ${name}`).toBe('')
          const done = g.doSwap(offer), o = TRADE_OFFERS[VILLAGER_TRADES[id - 1]][offer]
          const after: Tally = new Map(middle)
          if (done) { add(after, stack(I[o.give], o.giveCount), -1); add(after, stack(I[o.get], o.getCount)) }
          expect(change(after, owned(g)), `seed ${seed}, ${n}: ${name} ${done}`).toBe('')
          wanted = undefined
          if (d.chance(.7)) g.closeSwap()
        }
        if (wanted !== undefined) {
          const after = owned(g), crafted: string[] = ['']
          const recipe = act && 'index' in act && act.index === RESULT ? ready : undefined
          for (let k = 1; recipe && k <= 64; k++) {
            const t: Tally = new Map(before)
            for (const s of grid) if (s.id) add(t, stack(s.id, 1, s.wear), -k)
            add(t, recipe.result, k)
            crafted.push(change(before, t))
          }
          const got = change(before, after)
          if (!crafted.includes(got)) expect.fail(`seed ${seed}, ${n}: ${name} gave ${got}\n${JSON.stringify(brief(data.bag))}`)
        }
        const mess = untidy(g)
        if (mess) expect.fail(`seed ${seed}, ${n}: ${name} left ${mess}`)
      }
    }
  })
})

function brief(b: Bag) {
  return { grid: b.grid.filter(s => s.id).map(label), cursor: b.cursor.id && label(b.cursor), station: b.station }
}

it('matches freshly computed heights and both light fields across a chunk seam', () => {
  const d = dice(7), w = flat(0).world
  w.attach(new Chunk(1,0))
  for (let i=0; i<500*SOAK; i++) {
    const x=10+d.int(12), y=2+d.int(9), z=d.int(16)
    if (d.chance(.4)) destroy(w,{x,y,z})
    else w.set(x,y,z,d.pick([B.stone,B.glass,B.lamp,B.water,B.lit_pumpkin]))
    if (i%50===49) w.tick(0)
  }
  const fresh = new World(w.seed)
  for (const c of w.chunks.values()) {
    const copy = new Chunk(c.cx,c.cz)
    copy.ids.set(c.ids)
    copy.meta.set(c.meta)
    fresh.attach(copy)
  }
  for (const [key,c] of w.chunks) {
    const copy = fresh.chunks.get(key)!
    for (const field of ['height','sky','light'] as const)
      expect(c[field].findIndex((value,i)=>value!==copy[field][i]), key+' '+field).toBe(-1)
  }
})

it('removes both halves when digging either end of beds and doors', () => {
  const g=flat(1), w=g.world, d=dice(14)
  const directions=[[0,-1],[1,0],[0,1],[-1,0]]
  for (let i=0; i<150*SOAK; i++) {
    const x=12+d.int(8), z=d.int(16), facing=d.int(4)
    const id=d.pick([B.bed,B.oak_door]), [dx,dz]=directions[facing]
    const hit={x,y:3,z,face:3,distance:1,normal:{x:0,y:1,z:0},point:{x,y:4,z}}
    expect(place(w,g.player,hit,id,facing*Math.PI/2,false)).toBe(true)
    const a={x,y:4,z}, b=id===B.bed ? {x:x+dx,y:4,z:z+dz} : {x,y:5,z}
    expect(w.get(b.x,b.y,b.z)).toBe(id)
    destroy(w,d.pick([a,b]))
    expect(w.get(x,4,z)).toBe(0)
    expect(w.get(b.x,b.y,b.z)).toBe(0)
  }
})

it('crafts every recipe with exactly its ingredients', () => {
  const g=flat(0)
  g.life.station(B.crafting_table,tableAt)
  const bag=g.data.bag
  for (const [recipe,r] of recipes.entries()) {
    let i=0
    for (const cell of r.cells) if (cell[0]) bag.pack[i++]=stack(cell[0])
    g.life.action({kind:'fill',recipe})
    g.life.action({kind:'shift',index:RESULT})
    expect([...bag.pack,...bag.grid].filter(s=>s.id).sort((a,b)=>b.id-a.id), ITEMS[r.result.id].key).toEqual(r.cells.some(c=>c.includes(I.milk_bucket))?[stack(I.bucket),r.result]:[r.result])
    bag.pack.forEach(s=>Object.assign(s,stack()))
    bag.grid.forEach(s=>Object.assign(s,stack()))
  }
})

it('edits both height limits in distant positive and negative chunks', () => {
  const w=solo({ id: 'soak', name: 'Soak', seed: 91, building: false, updated: 0, open: true }, { x: 8.5, y: 4, z: 8.5 }).world // no wall
  for (const x of [-100000,100000]) {
    const z=-x
    w.load(x>>4,z>>4)
    for (const y of [0,127]) {
      w.set(x,y,z,B.lamp)
      w.tick()
      expect(w.get(x,y,z)).toBe(B.lamp)
      destroy(w,{x,y,z})
      expect(w.get(x,y,z)).toBe(0)
    }
    expect(w.set(x,-1,z,B.stone)).toBe(false)
    expect(w.set(x,128,z,B.stone)).toBe(false)
  }
})

it('bounds wildlife across twenty accelerated day/night cycles', () => {
  dice(91)
  const g=flat(2,4,B.grass), animals=wildlife(g.game,2)
  let peak=0
  // Sample every 60 game ticks, including both daytime and nighttime spawn windows.
  for (let t=0; t<20*24000*SOAK; t+=60) {
    g.world.time=t
    animals.tick(false)
    // Horses come on top of the bound: they draw from their own dice and change nothing for the rest.
    if (t%1200===0) peak=Math.max(peak,animals.views().filter(v=>v.kind!=='horse').length)
  }
  expect(peak).toBeGreaterThan(0)
  expect(peak).toBeLessThanOrEqual(12+4)
})
