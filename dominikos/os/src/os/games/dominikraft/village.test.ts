import { describe, expect, it } from 'vitest'
import { B, SOLID } from './core/blocks'
import { nearestDungeon } from './core/dungeon'
import { smelt } from './core/furnace'
import { findSpawn, generateChunk } from './core/gen'
import { I, ITEMS, stack } from './core/items'
import { recipes } from './core/recipes'
import { MAX_SWAP_USES, TRADE_OFFERS, VILLAGER_TRADES } from './core/swaps'
import { MAX_VILLAGERS_PER_VILLAGE, starterVillage } from './core/village'
import { World } from './core/world'
import { solo } from './solo.test-helper'
import { neutral } from './game'
import { wildlife } from './wildlife'

describe('C. Villages, villagers, swaps, and performance', () => {
  it('places starter villages outside spawn with 5-9 houses from >=4 plans, well, roads, fields, lamps, and solid foundations', () => {
    const seed = 1837791561
    const sp = findSpawn(seed)
    const v = starterVillage(seed)!
    expect(v).not.toBeNull()
    const dist = Math.hypot(v.cx - sp.x, v.cz - sp.z)
    expect(dist).toBeGreaterThanOrEqual(35)
    expect(dist).toBeLessThanOrEqual(200)
    // Player does not start inside the village bounds
    expect(sp.x < v.minX || sp.x > v.maxX || sp.z < v.minZ || sp.z > v.maxZ).toBe(true)

    expect(v.houses.length).toBeGreaterThanOrEqual(5)
    expect(v.houses.length).toBeLessThanOrEqual(9)
    expect(new Set(v.houses.map((h) => h.kind)).size).toBeGreaterThanOrEqual(4)
    expect(v.fields.length).toBe(2)
    expect(v.lamps.length).toBeGreaterThanOrEqual(4)

    const w = new World(seed, generateChunk, 2)
    const cx0 = v.minX >> 4
    const cx1 = v.maxX >> 4
    const cz0 = v.minZ >> 4
    const cz1 = v.maxZ >> 4
    for (let cx = cx0; cx <= cx1; cx++) for (let cz = cz0; cz <= cz1; cz++) w.load(cx, cz)

    // Well has water
    expect(w.get(v.cx, v.wellY, v.cz)).toBe(B.water)

    // Fields have water and grown wheat
    for (const f of v.fields) {
      let wheat = 0
      let water = 0
      for (let x = f.x0; x < f.x0 + f.w; x++) {
        for (let z = f.z0; z < f.z0 + f.d; z++) {
          if (w.get(x, f.floorY, z) === B.water) water++
          if (w.get(x, f.floorY + 1, z) === B.wheat && w.meta(x, f.floorY + 1, z) >= 6) wheat++
        }
      }
      expect(water).toBeGreaterThan(0)
      expect(wheat).toBeGreaterThan(0)
    }

    // Gravel ways exist along roads
    let gravel = 0
    for (let z = v.cz - v.armN; z <= v.cz + v.armS; z++) {
      const top = w.height(v.cx, z) - 1
      if (w.get(v.cx, top, z) === B.gravel) gravel++
    }
    expect(gravel).toBeGreaterThan(10)

    // Lamp posts exist
    let lamps = 0
    for (const l of v.lamps) {
      const top = w.height(l.x, l.z) - 1
      if (w.get(l.x, top, l.z) === B.lamp) lamps++
    }
    expect(lamps).toBeGreaterThanOrEqual(2)

    // Every house has door, glass, bed, workstation, torches, clear interior, and non-floating foundation
    for (const hs of v.houses) {
      expect(w.get(hs.door.x, hs.door.y, hs.door.z)).toBe(B.oak_door)
      expect(w.get(hs.door.x, hs.door.y + 1, hs.door.z)).toBe(B.oak_door)
      let glass = 0
      let beds = 0
      let stations = 0
      let torches = 0
      for (let x = hs.x0 - 1; x <= hs.x0 + hs.w; x++) {
        for (let z = hs.z0 - 1; z <= hs.z0 + hs.d; z++) {
          for (let y = hs.floorY; y <= hs.floorY + 4; y++) {
            const id = w.get(x, y, z)
            if (id === B.glass) glass++
            else if (id === B.bed) beds++
            else if (id === B.crafting_table || id === B.furnace) stations++
            else if (id === B.torch) torches++
          }
        }
      }
      expect(glass).toBeGreaterThanOrEqual(2)
      expect(beds).toBeGreaterThanOrEqual(2)
      expect(stations).toBeGreaterThanOrEqual(1)
      expect(torches).toBeGreaterThanOrEqual(2)

      // No floating house floor: solid support under every footprint column
      for (let x = hs.x0; x < hs.x0 + hs.w; x++) {
        for (let z = hs.z0; z < hs.z0 + hs.d; z++) {
          expect(SOLID[w.get(x, hs.floorY - 1, z)]).toBe(1)
          expect(SOLID[w.get(x, hs.floorY - 2, z)]).toBe(1)
        }
      }
    }
  })

  it('loads four neighboring village chunks identically in two orders', () => {
    const seed = 42
    const v = starterVillage(seed)!
    expect(v).not.toBeNull()
    const bx = v.cx >> 4
    const bz = v.cz >> 4
    const coords: [number, number][] = [
      [bx, bz],
      [bx + 1, bz],
      [bx, bz + 1],
      [bx + 1, bz + 1],
    ]
    const wA = new World(seed, generateChunk, 2)
    for (const [cx, cz] of coords) wA.load(cx, cz)
    const wB = new World(seed, generateChunk, 2)
    for (const [cx, cz] of [...coords].reverse()) wB.load(cx, cz)
    for (const [cx, cz] of coords) {
      const a = wA.chunks.get(`${cx},${cz}`)!
      const b = wB.chunks.get(`${cx},${cz}`)!
      expect(Buffer.compare(a.ids, b.ids)).toBe(0)
      expect(Buffer.compare(a.meta, b.meta)).toBe(0)
    }
  })

  it('proves no chain of swaps (even with crafting/smelting) makes more out of less', () => {
    // Directed edges (fromId -> toId) with multiplicative gain ratio (outCount / inCount)
    const edges: { from: number; to: number; ratio: number }[] = []
    const nodes = new Set<number>()

    // All 12 villager swaps
    for (const trade of VILLAGER_TRADES) {
      const offers = TRADE_OFFERS[trade]
      expect(offers.length).toBe(trade === 'farmer' ? 6 : trade === 'shepherd' || trade === 'smith' || trade === 'librarian' ? 4 : 3)
      for (const o of offers) {
        const from = I[o.give]
        const to = I[o.get]
        expect(from, `give ${o.give}`).toBeGreaterThan(0)
        expect(to, `get ${o.get}`).toBeGreaterThan(0)
        expect(ITEMS[from]).toBeDefined()
        expect(ITEMS[to]).toBeDefined()
        edges.push({ from, to, ratio: o.getCount / o.giveCount })
        nodes.add(from)
        nodes.add(to)
      }
    }

    // Also include every single-ingredient crafting recipe and every smelting recipe
    for (const r of recipes) {
      const nonEmpty = r.cells.filter((c) => c[0] > 0)
      const uniqueIds = new Set(nonEmpty.flat())
      if (uniqueIds.size === 1) {
        const [from] = uniqueIds
        const to = r.result.id
        edges.push({ from, to, ratio: r.result.count / nonEmpty.length })
        nodes.add(from)
        nodes.add(to)
      }
    }
    for (const item of ITEMS) {
      if (!item?.id) continue
      const out = smelt(item.id)
      if (out) {
        edges.push({ from: item.id, to: out, ratio: 1 })
        nodes.add(item.id)
        nodes.add(out)
      }
    }

    // Bellman-Ford on weight = -log(ratio): a negative cycle means product(ratios) > 1 (arbitrage!)
    const nodeList = [...nodes]
    const dist = new Map<number, number>(nodeList.map((n) => [n, 0]))
    for (let i = 0; i < nodeList.length; i++) {
      for (const e of edges) {
        const w = -Math.log(e.ratio)
        const cand = dist.get(e.from)! + w
        if (cand < dist.get(e.to)! - 1e-9) {
          dist.set(e.to, cand)
          if (i === nodeList.length - 1) {
            throw new Error(`Arbitrage cycle found involving ${ITEMS[e.from].key} -> ${ITEMS[e.to].key}`)
          }
        }
      }
    }
    // Also verify no swap output ever loops back to its own input at all (strict DAG on swaps)
    const swapAdj = new Map<number, number[]>()
    for (const trade of VILLAGER_TRADES) {
      for (const o of TRADE_OFFERS[trade]) {
        const list = swapAdj.get(I[o.give]) ?? []
        list.push(I[o.get])
        swapAdj.set(I[o.give], list)
      }
    }
    for (const start of swapAdj.keys()) {
      const seen = new Set<number>()
      const stackIds = [...(swapAdj.get(start) ?? [])]
      while (stackIds.length) {
        const cur = stackIds.pop()!
        expect(cur, `swap cycle on ${ITEMS[start].key}`).not.toBe(start)
        if (seen.has(cur)) continue
        seen.add(cur)
        for (const nxt of swapAdj.get(cur) ?? []) stackIds.push(nxt)
      }
    }
  })

  it('populates <=10 villagers, runs swap limits + next-day reset, flees shamblers, and unlocks goals', () => {
    const seed = 1837791561
    const v = starterVillage(seed)!
    const info = { id: 'vil-test', name: 'Village', seed, building: false, updated: 0, version: 2 }
    const start = { x: v.cx + 0.5, y: v.wellY + 1, z: v.cz + 3.5 }
    const g = solo(info, start)
    for (let cx = (v.minX >> 4) - 1; cx <= (v.maxX >> 4) + 1; cx++) {
      for (let cz = (v.minZ >> 4) - 1; cz <= (v.maxZ >> 4) + 1; cz++) g.world.load(cx, cz)
    }
    g.game.creatures = wildlife(g.game, 6, { v: 1, nextId: 1, creatures: [] })

    // Tick so villagers populate
    for (let i = 0; i < 25; i++) g.tick(neutral())
    const villagers = g.game.creatures.views().filter((c) => c.kind === 'villager')
    expect(villagers.length).toBeGreaterThanOrEqual(5)
    expect(villagers.length).toBeLessThanOrEqual(MAX_VILLAGERS_PER_VILLAGE)
    const trades = new Set(villagers.map((c) => c.coat))
    for (const tr of VILLAGER_TRADES) expect(trades.has(tr)).toBe(true)

    // Test swaps with farmer: 6 uses then sold out, returns next day
    const farmer = villagers.find((c) => c.coat === 'farmer')!
    g.data.bag.pack[0] = stack(I.wheat, 64)
    const useRes = g.game.creatures.use(farmer.id, '')
    expect(useRes.used).toBe(true)
    expect(useRes.villager?.trade).toBe('farmer')
    g.openSwap(farmer.id)
    expect(g.milestones!.has('meet_villager')).toBe(true)

    for (let i = 0; i < MAX_SWAP_USES; i++) {
      expect(g.doSwap(0)).toBe(true)
    }
    expect(g.milestones!.has('first_swap')).toBe(true)
    // 7th attempt fails (sold out)
    expect(g.doSwap(0)).toBe(false)

    // Advance one full day -> swap comes back!
    g.world.time += 24000
    expect(g.doSwap(0)).toBe(true)
    g.closeSwap()

    // Fleeing a shambler, out in the village
    g.world.time = 1500
    const indoors = (c: { x: number; z: number }) => v.houses.some((h) => c.x > h.x0 && c.x < h.x0 + h.w && c.z > h.z0 && c.z < h.z0 + h.d)
    const outside = () => g.game.creatures!.views().find((c) => c.kind === 'villager' && !indoors(c) && Math.hypot(c.x - g.player.x, c.z - g.player.z) > 4)
    for (let i = 0; i < 1200 && !outside(); i++) g.tick(neutral())
    const runner = outside()!
    expect(runner).toBeTruthy()
    const startDist = 2
    g.game.creatures.spawn!('shambler', { x: runner.x + startDist, y: runner.y, z: runner.z })
    const shamblerX = runner.x + startDist
    for (let i = 0; i < 20; i++) g.tick(neutral())
    const after = g.game.creatures.views().find((c) => c.id === runner.id)!
    expect(Math.hypot(after.x - shamblerX, after.z - runner.z)).toBeGreaterThan(startDist + 0.5)
  })

  it('sends villagers out by day and home at dusk, shutting the doors behind them', () => {
    const seed = 1837791561
    const v = starterVillage(seed)!
    const info = { id: 'day-test', name: 'Village', seed, building: true, updated: 0, version: 2 }
    const g = solo(info, { x: v.cx + 0.5, y: v.wellY + 1, z: v.cz + 3.5 })
    for (let cx = (v.minX >> 4) - 1; cx <= (v.maxX >> 4) + 1; cx++) {
      for (let cz = (v.minZ >> 4) - 1; cz <= (v.maxZ >> 4) + 1; cz++) g.world.load(cx, cz)
    }
    g.game.creatures = wildlife(g.game, 6, { v: 1, nextId: 1, creatures: [] })
    const people = () => g.game.creatures!.views().filter((c) => c.kind === 'villager')
    const run = (ticks: number, time: number, look?: () => void) => {
      for (let i = 0; i < ticks; i++) {
        g.world.time = time + (i % 20)
        g.tick(neutral())
        if (look && i % 10 === 0) look()
      }
    }
    run(25, 1500)
    const born = new Map(people().map((c) => [c.id, { x: c.x, z: c.z }]))
    expect(born.size).toBeGreaterThanOrEqual(5)
    const furthest = new Map<number, number>()
    run(1600, 1500, () => {
      for (const c of people()) {
        const from = born.get(c.id)!
        furthest.set(c.id, Math.max(furthest.get(c.id) ?? 0, Math.hypot(c.x - from.x, c.z - from.z)))
      }
    })
    for (const d of furthest.values()) expect(d).toBeGreaterThan(5)

    run(1800, 7400)
    for (const c of people()) {
      const house = v.houses.find((h) => Math.hypot(h.home.x - c.x, h.home.z - c.z) < 0.6)
      expect(house, `${c.coat} at ${c.x.toFixed(1)}/${c.z.toFixed(1)}`).toBeTruthy()
      expect(g.world.get(house!.door.x, house!.door.y, house!.door.z)).toBe(B.oak_door)
      expect(g.world.meta(house!.door.x, house!.door.y, house!.door.z) & 8).toBe(0)
    }
  })

  it('opens a swap past tall grass, but not through a wall', () => {
    const g = solo({ id: 'tap-test', name: 'Tap', seed: 7, building: false, updated: 0, version: 2 }, { x: 0.5, y: 100, z: 4.5 })
    for (let cx = -1; cx <= 1; cx++) for (let cz = -1; cz <= 1; cz++) g.world.load(cx, cz)
    for (let x = -4; x <= 4; x++) for (let z = -4; z <= 8; z++) g.world.set(x, 99, z, B.stone)
    g.game.creatures = wildlife(g.game, 6, { v: 1, nextId: 1, creatures: [] })
    g.tick(neutral())
    g.game.creatures.spawn!('villager' as never, { x: 0.5, y: 100, z: 1.5 })
    const aimAndUse = (between: number) => {
      g.closeSwap()
      g.world.set(0, 100, 3, B.grass)
      g.world.set(0, 101, 3, between)
      for (let i = 0; i < 10; i++) g.tick(neutral())
      expect(g.view().target).toBe(between)
      g.tick({ ...neutral(), place: true })
      return g.view().swap?.trade
    }
    expect(aimAndUse(B.stone)).toBeUndefined()
    expect(aimAndUse(B.tall_grass)).toBeTruthy()
  })

  it('meets chunk generation overhead <=30% and full-village tick <8 ms, and reports seed coordinates', () => {
    // Warm up both v1 and v2
    for (let i = 0; i < 24; i++) {
      generateChunk(716, i, 0, 1)
      generateChunk(716, i, 0, 2)
    }

    // The fastest of five turns each, taken in turns: whatever else the machine does slows single turns only.
    const N = 128, best = [Infinity, Infinity]
    for (let turn = 0; turn < 10; turn++) {
      const t = performance.now()
      for (let i = 0; i < N; i++) generateChunk(1837791561, (i % 16) - 8, Math.floor(i / 16) - 4, 1 + turn % 2)
      best[turn % 2] = Math.min(best[turn % 2], (performance.now() - t) / N)
    }
    const [v1Ms, v2Ms] = best

    const overheadPct = ((v2Ms - v1Ms) / v1Ms) * 100
    console.log(`Chunk gen (N=${N}): v1=${v1Ms.toFixed(4)}ms v2=${v2Ms.toFixed(4)}ms delta=${overheadPct.toFixed(1)}%`)
    expect(v2Ms).toBeLessThanOrEqual(v1Ms * 1.3 + 0.02)

    // Full village tick benchmark
    const seed = 1837791561
    const v = starterVillage(seed)!
    const g = solo(
      { id: 'perf', name: 'Perf', seed, building: false, updated: 0, version: 2 },
      { x: v.cx + 0.5, y: v.wellY + 1, z: v.cz + 3.5 },
    )
    for (let cx = (v.minX >> 4) - 1; cx <= (v.maxX >> 4) + 1; cx++) {
      for (let cz = (v.minZ >> 4) - 1; cz <= (v.maxZ >> 4) + 1; cz++) g.world.load(cx, cz)
    }
    g.game.creatures = wildlife(g.game, 6, { v: 1, nextId: 1, creatures: [] })
    for (let i = 0; i < 30; i++) g.tick(neutral())
    const ticks = 80
    const tTick = performance.now()
    for (let i = 0; i < ticks; i++) g.tick(neutral())
    const msPerTick = (performance.now() - tTick) / ticks
    console.log(`Full village tick (${g.game.creatures.views().length} creatures): ${msPerTick.toFixed(3)}ms/tick`)
    expect(msPerTick).toBeLessThan(8)

    // Print coordinates for seeds 1837791561, 1, 7, 42
    for (const s of [1837791561, 1, 7, 42]) {
      const sp = findSpawn(s)
      const sv = starterVillage(s)
      const nd = nearestDungeon(s, sp.x, sp.z)
      expect(sv).not.toBeNull()
      expect(nd).not.toBeNull()
      console.log(
        `Seed ${s}: spawn=(${Math.round(sp.x)},${sp.y},${Math.round(sp.z)}) village=(${sv!.cx},${sv!.cz})[${sv!.biome},d=${Math.round(Math.hypot(sv!.cx - sp.x, sv!.cz - sp.z))}] dungeon=(${nd!.cx},${nd!.cy},${nd!.cz})`,
      )
    }
  })
})
