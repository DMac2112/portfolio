import { describe, expect, it, vi } from 'vitest'
import { findSpawn } from './core/gen'
import { Game, neutral } from './game'
import { wildlife } from './wildlife'

const enabled = process.env.DOMINIKRAFT_STEP_BENCH === '1'

describe('Dominikraft step baseline', () => {
  it.skipIf(!enabled)('times 2,000 deterministic survival ticks with one and two people', () => {
    let randomState = 0x5eed1234
    vi.spyOn(Math, 'random').mockImplementation(() => {
      randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0
      return randomState / 0x100000000
    })

    for (const count of [1, 2]) {
      randomState = 0x5eed1234
      const spawn = findSpawn(0x51a7)
      const game = new Game({ id: 'step-bench', name: 'Step bench', seed: 0x51a7, version: 2, building: false, updated: 0 }, spawn)
      const cx = Math.floor(spawn.x / 16), cz = Math.floor(spawn.z / 16)
      for (let x = cx - 1; x <= cx + 1; x++) for (let z = cz - 1; z <= cz + 1; z++) game.world.load(x, z)
      game.creatures = wildlife(game, 6)
      const ids = Array.from({ length: count }, (_, i) => String(i))
      for (const id of ids) game.join(id, id)
      const controls = new Map(ids.map(id => [id, neutral()] as const))
      const sample = () => {
        const start = performance.now()
        game.tick(controls)
        for (const id of ids) game.view(id)
        return performance.now() - start
      }

      for (let i = 0; i < 100; i++) sample()
      const times = Array.from({ length: 2000 }, sample).sort((a, b) => a - b)
      const middle = times[Math.floor(times.length / 2)]
      const worst = times[times.length - 1]
      console.log(`Dominikraft baseline (${count} ${count === 1 ? 'person' : 'people'}): 2000 ticks, median ${middle.toFixed(3)} ms, worst ${worst.toFixed(3)} ms`)
      expect(times).toHaveLength(2000)
      expect(game.world.time).toBe(2100)
      for (const id of ids) expect(game.people.get(id)?.data.body.death).toBeFalsy()
    }
    vi.restoreAllMocks()
  })
})
