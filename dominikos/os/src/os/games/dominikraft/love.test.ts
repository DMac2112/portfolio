import { expect, it } from 'vitest'
import { Game, type Effect } from './game'
import { Chunk } from './core/chunk'
import { B } from './core/blocks'
import { Host } from './net/host'
import { Friend } from './net/friend'
import { Pipe } from './net/pipe'
import { wildlife } from './wildlife'

function sight(kind: string, food: string) {
  let host!: Host
  const g = new Game({ id: '', name: 'test', seed: 782, building: false, updated: 1700000000000 }, { x: 8.5, y: 5, z: 8.5 }, undefined, e => host.effect(e))
  const c = new Chunk(0, 0)
  c.ids.fill(B.stone, 0, 256 * 5)
  g.world.attach(c)
  g.join('a', 'Host')
  const seen: Effect[] = [], line = new Pipe()
  host = new Host(g, line.fromHost, { now: line.now })
  const friend = new Friend(line.fromFriend, { now: line.now, onEffect: e => seen.push(e) })
  line.connect(host, friend)
  friend.join('Guest')
  line.advance(300)
  g.creatures = wildlife(g, 2, { v: 1, nextId: 2, creatures: [{ id: 1, kind, coat: '', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false,
    x: 9.5, y: 5, z: 9.5, yaw: 0, hp: 10, breedCd: 0, eggTimer: 1e9 }] })
  const feed = () => { g.creatures!.use(1, food); for (let i = 0; i < 3; i++) { host.tick(); line.advance() } line.advance(300) }
  return { seen, feed }
}

it('shows hearts to the friend when the host feeds an animal into love', () => {
  const { seen, feed } = sight('pig', 'carrot')
  feed()
  const hearts = seen.filter(e => e.kind === 'love')
  expect(hearts.length).toBe(1)
  expect(hearts[0].at!.x).toBeCloseTo(9.5, 0)
})
it('shows hearts for a new pet, and nothing for a food the animal does not take', () => {
  const pet = sight('dog', 'bone')
  pet.feed()
  expect(pet.seen.some(e => e.kind === 'love')).toBe(true)
  const none = sight('pig', 'bone')
  none.feed()
  expect(none.seen.some(e => e.kind === 'love')).toBe(false)
})
