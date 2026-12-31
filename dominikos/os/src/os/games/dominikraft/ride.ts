import { B, SOLID } from './core/blocks'
import type { Reader, Vec3 } from './core/chunk'
import { blocked, body, move, type Body } from './core/physics'
import { boxes } from './core/shapes'
import type { World } from './core/world'
import type { SavedCreature } from './creatures'
import { STAY, type HorseRide } from './horse'
import type { Person } from './person'
import { CART, cartAt } from './cart'

const STEP = 1 / 20
const grid = (v: number) => Math.round(v * 1024) / 1024

/** What a rider carries on the person: the mount leaves the creature list while somebody sits on it. */
export interface Ride { id: number; kind: 'boat' | 'horse' | 'cart'; coat: string; hp: number; horse?: HorseRide }
/** Body of rider and mount together, and where the eye and the seat sit above the mount's feet. */
export const MOUNTS: Record<string, { width: number; height: number; eye: number; seat: number }> = {
  boat: { width: 1.375, height: 1.95, eye: 1.85, seat: 0.4 },
  cart: { width: 0.98, height: 1.95, eye: 1.5, seat: 0.3 },
  horse: { width: 1.2, height: 2.4, eye: 2.4, seat: 1.05 },
}
export const mountable = (kind: string) => Object.hasOwn(MOUNTS, kind)
export const RIDE_DELAY = 10

export const WATER_SPEED = 8
export const LAND_SPEED = 1
const FLOW = 0.04
const DRAFT = 0.125
const HORIZONTAL: [number, number][] = [[-1, 0], [1, 0], [0, -1], [0, 1]]

export function wet(w: Reader, b: Body) {
  const x = Math.floor(b.x), z = Math.floor(b.z)
  let y = Math.floor(b.y + 0.05)
  if (w.get(x, y, z) !== B.water) return null
  const meta = w.meta(x, y, z)
  while (y < 126 && w.get(x, y + 1, z) === B.water) y++
  return { x, y: Math.floor(b.y + 0.05), z, meta, top: y + boxes(B.water, w.meta(x, y, z))[4] / 16 }
}
/** Flowing water pushes downstream: toward a neighbour that is further from its source, or over an edge. */
function current(w: World, x: number, y: number, z: number, meta: number) {
  let fx = 0, fz = 0
  for (const [dx, dz] of HORIZONTAL) {
    if (!w.loaded(x + dx, z + dz)) continue
    const id = w.get(x + dx, y, z + dz), m = w.meta(x + dx, y, z + dz)
    if (id === B.water ? m & 8 || (m & 7) > (meta & 7) : !SOLID[id] && !SOLID[w.get(x + dx, y - 1, z + dz)]) { fx += dx; fz += dz }
  }
  const n = Math.hypot(fx, fz)
  return n ? { x: (fx / n) * FLOW, z: (fz / n) * FLOW } : { x: 0, z: 0 }
}

/** One 20 Hz step of a hull. `walk` is the sideways velocity that lasts from step to step, dx and dz the wish (-1 to 1). */
export function glide(w: World, b: Body, v: Vec3, walk: { x: number; z: number }, dx: number, dz: number, rider: boolean) {
  const sea = wet(w, b), moving = Math.hypot(dx, dz) > 0.001
  const speed = (sea ? WATER_SPEED : LAND_SPEED) * STEP / Math.max(1, Math.hypot(dx, dz))
  const falling = !!sea && !!(sea.meta & 8)
  const flow = sea && !falling ? current(w, sea.x, sea.y, sea.z, sea.meta) : { x: 0, z: 0 }
  const grip = sea ? (moving ? 0.1 : rider ? 0.03 : 0.1) : 0.5
  walk.x += (dx * speed + flow.x - walk.x) * grip
  walk.z += (dz * speed + flow.z - walk.z) * grip
  if (!moving && !flow.x && !flow.z) {
    if (Math.abs(walk.x) < 2e-4) walk.x = 0
    if (Math.abs(walk.z) < 2e-4) walk.z = 0
  }
  const cap = (sea ? WATER_SPEED : LAND_SPEED) * STEP + Math.hypot(flow.x, flow.z), m = Math.hypot(walk.x, walk.z)
  if (m > cap) { walk.x *= cap / m; walk.z *= cap / m }
  v.x = walk.x; v.z = walk.z
  if (!w.canApproach(Math.floor(b.x + Math.sign(v.x)), Math.floor(b.z))) v.x = 0
  if (!w.canApproach(Math.floor(b.x), Math.floor(b.z + Math.sign(v.z)))) v.z = 0
  if (!w.canApproach(Math.floor(b.x + Math.sign(v.x)), Math.floor(b.z + Math.sign(v.z)))) v.z = 0
  if (sea) {
    const want = sea.top - DRAFT - b.y
    if (falling) v.y = -0.25
    else if (Math.abs(want) < 0.001) { b.y += want; v.y = 0 }
    else v.y = Math.max(-0.25, Math.min(0.25, want * 0.3))
  }
  const travel = move(w, b, v)
  if (Math.abs(travel.y - v.y) > 1e-8) v.y = 0
  if (!sea) v.y = (v.y - 0.08) * 0.98
  return travel
}

function outside(w: Reader, x: number, z: number, r = .3) {
  const k = w.wall
  return !!k && (x < k.x0 * 16 + r || x > k.x1 * 16 - r || z < k.z0 * 16 + r || z > k.z1 * 16 - r)
}
const ORDER = [0, 1, 7, 2, 6, 3, 5, 4]
/** Nearest free place for a person to stand around a mount, looking toward `yaw` first. Land before water. */
export function spot(w: World, at: Vec3, yaw: number, half: number): Vec3 | undefined {
  const b = body({ x: 0, y: 0, z: 0 })
  for (const land of [true, false]) for (const ring of [half + 0.4, half + 1.2]) for (const k of ORDER) for (const up of land ? [1, 0] : [0]) {
    const a = yaw + (k * Math.PI) / 4
    Object.assign(b, { x: at.x + Math.sin(a) * ring, y: at.y + up, z: at.z - Math.cos(a) * ring, fall: 0, grounded: false })
    if (!w.loaded(Math.floor(b.x), Math.floor(b.z)) || outside(w, b.x, b.z) || blocked(w, b)) continue
    if (land) {
      move(w, b, { x: 0, y: -2.5, z: 0 })
      if (!b.grounded || b.y < at.y - 1.2 || b.y > at.y + 1.05) continue
      const feet = w.get(Math.floor(b.x), Math.floor(b.y), Math.floor(b.z)), floor = w.get(Math.floor(b.x), Math.floor(b.y - 0.1), Math.floor(b.z))
      if (feet === B.lava || floor === B.lava || floor === B.cactus || !SOLID[floor]) continue
    } else {
      if (w.get(Math.floor(b.x), Math.floor(b.y), Math.floor(b.z)) !== B.water) continue
    }
    if (b.y < 0 || unsafe(w, b)) continue
    return { x: b.x, y: b.y, z: b.z }
  }
}

function unsafe(w: World, b: Body) {
  const r = b.width / 2
  for (let x = Math.floor(b.x - r); x < b.x + r; x++) for (let z = Math.floor(b.z - r); z < b.z + r; z++) {
    if (!w.loaded(x, z)) return true
    for (let y = Math.floor(b.y); y < b.y + b.height; y++) if (w.get(x, y, z) === B.lava) return true
  }
  return false
}

export function record(r: Pick<Ride, 'id' | 'coat' | 'hp'> & { kind: string; horse?: HorseRide }, at: Vec3, yaw: number, stay = 0): SavedCreature {
  const h = r.horse
  return { id: r.id, kind: r.kind as SavedCreature['kind'], coat: r.coat, baby: false, babyTicks: 0, tame: !!h?.tame, sitting: false, sheared: false,
    x: grid(at.x), y: grid(at.y), z: grid(at.z), yaw, hp: r.hp, breedCd: 0, eggTimer: 0,
    ...h && { horse: { spd: h.spd, jmp: h.jmp, max: h.max, temper: h.temper, saddle: h.saddle, stay } } }
}

/** Get off. Voluntary with nowhere to stand: stay on. Forced (death, leaving): never refused, never lost. */
/** A horse that was got off from stands where it is for `stay` ticks; one that threw its rider may go at once. */
export function dismount(p: Person, forced: boolean, stay = STAY) {
  const r = p.ride
  if (!r) return true
  const at = { x: p.player.x, y: p.player.y, z: p.player.z }
  const out = spot(p.world, at, p.state.yaw, MOUNTS[r.kind].width / 2)
  if (!out && !forced) { p.notice('No room to get off here.'); return false }
  const back = record(r, at, p.mountYaw, stay)
  if (r.horse && blocked(p.world, body(back, MOUNTS.horse.width, MOUNTS.horse.height))) Object.assign(back, at)
  if (p.creatures && !p.creatures.moor?.(back)) return false
  p.dismounted(out ?? at)
  return true
}

/** Sit on a mount somebody aimed at. Same code on the host and on the friend, which sees the mount in its scene. */
export function board(p: Person, id: number) {
  const src = p.game.mounts ?? p.creatures
  const m = src?.peek?.(id)
  if (!m || !mountable(m.kind)) return false
  if (src!.rolling?.(id)) return true
  const size = MOUNTS[m.kind]
  if (blocked(p.world, body({ x: m.x, y: m.y, z: m.z }, size.width, size.height))) {
    p.notice('No room to sit here.')
    return true
  }
  if (!src!.take?.(id)) return false
  p.mounted({ id, kind: m.kind as Ride['kind'], coat: m.coat, hp: m.hp, ...m.horse && { horse: { ...m.horse, charge: 0, rode: 0 } } }, m, m.yaw)
  return true
}

/** A boat item on the water: the boat floats where the ray met the surface, nudged off a shore it would not fit against. */
export function launch(p: Person, at: Vec3, kind: Ride['kind'], coat: string) {
  if (!p.creatures?.moor) return false
  for (const [dx, dz] of [[0, 0], [.25, 0], [-.25, 0], [0, .25], [0, -.25], [.25, .25], [-.25, .25], [.25, -.25], [-.25, -.25]]) {
    const x = Math.floor(at.x) + 0.5 + dx, z = Math.floor(at.z) + 0.5 + dz
    const sea = wet(p.world, { ...body({ x, y: at.y - 0.05, z }) })
    if (!sea || outside(p.world, x, z, MOUNTS.boat.width / 2)) continue
    const y = grid(sea.top - DRAFT)
    const hull = body({ x, y, z }, MOUNTS.boat.width, 0.55)
    if (unsafe(p.world, hull) || blocked(p.world, hull)) continue
    return p.creatures.moor(record({ id: 0, kind, coat, hp: 4 }, { x, y, z }, p.state.yaw))
  }
  return false
}

/** Which way a cart faces: along the way it rolls, turning at most a quarter and never right round when it backs up. */
export function facing(yaw: number, vx: number, vz: number) {
  if (Math.hypot(vx, vz) < 0.01) return yaw
  let d = Math.atan2(vx, -vz) - yaw
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  if (Math.abs(d) > Math.PI / 2) d -= Math.sign(d) * Math.PI
  let y = yaw + d * 0.45
  while (y > Math.PI) y -= Math.PI * 2
  while (y <= -Math.PI) y += Math.PI * 2
  return y
}

/** A cart item on a rail block: the cart stands in the middle of the cell, along the rail. Not on anything else. */
export function park(o: { world: World; creatures?: { moor?(s: SavedCreature): boolean } }, x: number, y: number, z: number, kind: 'cart' | 'chest_cart') {
  const at = cartAt(o.world, x, y, z)
  if (!at || !o.creatures?.moor || outside(o.world, at.x, at.z, CART.width / 2) || blocked(o.world, body(at, CART.width, CART.height))) return false
  return o.creatures.moor(record({ id: 0, kind, coat: 'default', hp: 4 }, at, at.yaw))
}
