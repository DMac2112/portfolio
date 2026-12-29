import crypto from 'node:crypto'
import { expect, it } from 'vitest'
import { generateChunk } from './core/gen'
import { starterVillage } from './core/village'

// A saved world keeps only what the player changed. The land under it is made again on every visit,
// so for worlds of version 2 it must never change. Different land needs a version 3.
const LAND: readonly { seed: number; dungeon: [number, number]; expected: string }[] = [
  { seed: 1837791561, dungeon: [-199, 81], expected: '93db33e6b3e897ac' },
  { seed: 1, dungeon: [-79, -74], expected: 'c5e92915fe35446b' },
  { seed: 7, dungeon: [-81, -67], expected: 'd800ee367232d736' },
  { seed: 42, dungeon: [29, 76], expected: '60822a923271258b' },
]

it.each(LAND)('keeps the village, dungeon and land of version 2 as saved, seed $seed', ({ seed, dungeon, expected }) => {
  const village = starterVillage(seed)!
  const hash = crypto.createHash('sha256').update(JSON.stringify([village.houses, village.villagers]))
  for (const [x, z, reach] of [[village.cx, village.cz, 2], [...dungeon, 1]]) {
    const cx = Math.floor(x / 16), cz = Math.floor(z / 16)
    for (let dx = -reach; dx <= reach; dx++) for (let dz = -reach; dz <= reach; dz++) {
      const chunk = generateChunk(seed, cx + dx, cz + dz, 2)
      hash.update(chunk.ids).update(chunk.meta)
    }
  }
  expect(hash.digest('hex').slice(0, 16)).toBe(expected)
})
