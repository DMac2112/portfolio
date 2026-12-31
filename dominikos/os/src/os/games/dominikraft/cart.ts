// The rolling step of a cart on rails: pure, 20 Hz, our own rules. Meta contract: core/rails.ts.
// A rail cell is a path of horizontal length 1 from end 0 to end 1 (a curve is two half segments meeting in the
// middle of the cell); the cart is a point t in 0..1 on that path, so it can never leave the centre line.
import { B, SOLID } from './core/blocks'
import type { Vec3 } from './core/chunk'
import { move, type Body } from './core/physics'
import { RAIL_LIFT, isRail, railExits, railShape } from './core/rails'
import { feel } from './core/signal'
import type { World } from './core/world'

export const CART = { width: 0.98, height: 0.7 }
/** Top speed in blocks per step (8 blocks/s). */
export const MAX = 0.4
/** Pull down a slope, per step. A cart needs about 0.2 per block of rise to climb it without driving rails. */
export const SLOPE_PULL = 0.02
/** Speed kept per step: ridden, empty, and in water on top of that. */
export const KEEP_RIDDEN = 0.985, KEEP_EMPTY = 0.965, KEEP_WET = 0.8
/** Below this a cart on the flat stops dead. */
export const STOP = 0.004
/** A push or bump adds this per step while the cart is slower than PUSH_BELOW. */
export const PUSH = 0.02, PUSH_BELOW = 0.1
/** A driving rail that is on adds this per step; a still cart on it is kicked off a solid end with KICK. */
export const BOOST = 0.04, KICK = 0.06
/** A driving rail that is off keeps this much speed per step and holds the cart below HOLD. */
export const BRAKE = 0.5, HOLD = 0.02
/** Off the rails: kept horizontal speed per step on the ground, in water; and the fall as in glide. */
export const GROUND = 0.8, SWIM = 0.8

const LIFT = RAIL_LIFT / 16
// Per shape: end 0 dx,dz, end 1 dx,dz, index of the raised end (-1 none).
const TAB = new Float64Array(50)
for (let s = 0; s < 10; s++) {
  const r = railExits(s)
  TAB.set([r.exits[0][0], r.exits[0][1], r.exits[1][0], r.exits[1][1], r.up], s * 5)
}
const rise = (s: number) => { const u = TAB[s * 5 + 4]; return u < 0 ? 0 : u === 1 ? 1 : -1 }
/** Height of the path above the rail's base, at t. */
const lift = (s: number, t: number) => LIFT + (TAB[s * 5 + 4] === 1 ? t : TAB[s * 5 + 4] === 0 ? 1 - t : 0)

function put(b: Body, x: number, y: number, z: number, s: number, t: number) {
  const k = s * 5
  let u: number, v: number
  if (s < 6) { u = TAB[k] + (TAB[k + 2] - TAB[k]) * t; v = TAB[k + 1] + (TAB[k + 3] - TAB[k + 1]) * t }
  else if (t < 0.5) { u = TAB[k] * (1 - 2 * t); v = TAB[k + 1] * (1 - 2 * t) }
  else { u = TAB[k + 2] * (2 * t - 1); v = TAB[k + 3] * (2 * t - 1) }
  b.x = x + 0.5 + u * 0.5; b.z = z + 0.5 + v * 0.5
  b.y = y + lift(s, t)
}
/** Nearest t on the path to a point inside the cell (local u,v in 0..1). */
function project(s: number, u: number, v: number) {
  const k = s * 5, p = u - 0.5, q = v - 0.5
  let t: number
  if (s < 6) t = 0.5 + (p * (TAB[k + 2] - TAB[k]) + q * (TAB[k + 3] - TAB[k + 1])) * 0.5
  else {
    const a = p * TAB[k] + q * TAB[k + 1], c = p * TAB[k + 2] + q * TAB[k + 3]
    t = a > c ? 0.5 - a : 0.5 + c
  }
  return t < 0 ? 0 : t > 1 ? 1 : t
}
let TX = 0, TZ = 0
/** Direction of increasing t at t (at the middle of a curve `sgn` says which half the cart is about to use). */
function tangent(s: number, t: number, sgn: number) {
  const k = s * 5
  if (s < 6) { TX = (TAB[k + 2] - TAB[k]) * 0.5; TZ = (TAB[k + 3] - TAB[k + 1]) * 0.5 }
  else if (t < 0.5 - 1e-9 || Math.abs(t - 0.5) <= 1e-9 && sgn < 0) { TX = -TAB[k]; TZ = -TAB[k + 1] }
  else { TX = TAB[k + 2]; TZ = TAB[k + 3] }
}
const mid = (s: number, t: number) => s >= 6 && Math.abs(t - 0.5) <= 1e-9

/** The rail the cart stands on, found by feet and centre. */
const at = { x: 0, y: 0, z: 0, id: 0, shape: 0, t: 0 }
function locate(w: World, b: Body) {
  const x = Math.floor(b.x), z = Math.floor(b.z), cy = Math.floor(b.y + 0.01)
  for (let i = 0; i < 2; i++) {
    const y = cy - i, id = w.get(x, y, z)
    if (!isRail(id)) continue
    const s = railShape(id, w.meta(x, y, z)), t = project(s, b.x - x, b.z - z)
    if (b.y > y + lift(s, t) + 0.12) continue
    at.x = x; at.y = y; at.z = z; at.id = id; at.shape = s; at.t = t
    return true
  }
  return false
}
/** True when the cart stands on a rail (and is not flying off one). */
export const onRail = (w: World, b: Body) => locate(w, b)

function outside(w: World, x: number, z: number) {
  const k = w.wall
  return !!k && (x < k.x0 * 16 || x > k.x1 * 16 || z < k.z0 * 16 || z > k.z1 * 16)
}
const shut = (w: World, x: number, z: number) => !w.canApproach(x, z) || outside(w, x + 0.5, z + 0.5)

/** The rail that carries on beyond end `end` of a rail cell. */
const J = { x: 0, y: 0, z: 0, shape: 0, k: 0 }
function join(w: World, x: number, y: number, z: number, s: number, end: number) {
  const k = s * 5, dx = TAB[k + end * 2], dz = TAB[k + end * 2 + 1], nx = x + dx, nz = z + dz
  if (shut(w, nx, nz) || !w.loaded(nx, nz)) return false
  const high = TAB[k + 4] === end
  // Beyond the raised end: the rail up there, or (a crest) one that goes down from the same height.
  for (let i = 0; i < 2; i++) {
    const ty = (high ? y + 1 : y) - i
    const id = w.get(nx, ty, nz)
    if (!isRail(id)) continue
    const ns = railShape(id, w.meta(nx, ty, nz)), nk = ns * 5
    for (let e = 0; e < 2; e++)
      if (TAB[nk + e * 2] === -dx && TAB[nk + e * 2 + 1] === -dz && (TAB[nk + 4] === e) === (i === 1)) {
        J.x = nx; J.y = ty; J.z = nz; J.shape = ns; J.k = e
        return true
      }
  }
  return false
}

/** Would the cart at t of this cell be inside a block (the cell's own column, or the next cell once it reaches over)? */
function crowded(w: World, b: Body, x: number, y: number, z: number, s: number, t: number) {
  const r = b.width / 2, by = y + lift(s, t)
  const lo = Math.floor(by + 0.001), hi = Math.floor(by + b.height - 0.001)
  for (let c = lo; c <= hi; c++) if (SOLID[w.get(x, c, z)]) return true
  for (let end = 0; end < 2; end++) {
    if (end ? t <= 1 - r + 1e-9 : t >= r - 1e-9) continue
    const nx = x + TAB[s * 5 + end * 2], nz = z + TAB[s * 5 + end * 2 + 1]
    if (shut(w, nx, nz)) return true
    let from = lo, to = hi
    if (join(w, x, y, z, s, end)) { from = J.y; to = Math.floor(J.y + LIFT + b.height - 0.001) }
    for (let c = from; c <= to; c++) if (SOLID[w.get(nx, c, nz)]) return true
  }
  return false
}

function free(w: World, b: Body, v: Vec3) {
  if (b.grounded) { v.x *= GROUND; v.z *= GROUND }
  if (b.water) { v.x *= SWIM; v.z *= SWIM }
  if (Math.abs(v.x) < STOP) v.x = 0
  if (Math.abs(v.z) < STOP) v.z = 0
  if (!w.canApproach(Math.floor(b.x + Math.sign(v.x)), Math.floor(b.z))) v.x = 0
  if (!w.canApproach(Math.floor(b.x), Math.floor(b.z + Math.sign(v.z)))) v.z = 0
  const travel = move(w, b, v)
  if (Math.abs(travel.x - v.x) > 1e-8) v.x = 0
  if (Math.abs(travel.z - v.z) > 1e-8) v.z = 0
  if (Math.abs(travel.y - v.y) > 1e-8) v.y = 0
  v.y = b.water ? v.y * 0.8 - 0.02 : (v.y - 0.08) * 0.98
}

function onTrack(w: World, b: Body, v: Vec3, push: { x: number; z: number }, rider: boolean, lamp: boolean) {
  let { x, y, z, id, shape: s, t } = at
  const meta = w.meta(x, y, z)
  b.fall = 0; b.grounded = true
  // Velocity along the path.
  let sv: number
  if (mid(s, t)) {
    const k = s * 5, a = v.x * TAB[k + 2] + v.z * TAB[k + 3], c = -(v.x * TAB[k] + v.z * TAB[k + 1])
    sv = Math.abs(a) >= Math.abs(c) ? a : c
  } else { tangent(s, t, 1); sv = v.x * TX + v.z * TZ }
  const wet = w.get(x, y + 1, z) === B.water
  b.water = wet

  // How much of the push (wish or bump) runs along the track at this spot, -1..1.
  const pushed = () => {
    let g: number
    if (mid(s, t)) {
      const k = s * 5, g1 = push.x * TAB[k + 2] + push.z * TAB[k + 3], g0 = push.x * TAB[k] + push.z * TAB[k + 1]
      g = g1 >= g0 ? Math.max(g1, 0) : -Math.max(g0, 0)
    } else { tangent(s, t, sv); g = push.x * TX + push.z * TZ }
    return Math.max(-1, Math.min(1, g))
  }
  if (id === B.driving_rail && !(meta & 8)) {
    sv *= BRAKE
    if (Math.abs(sv) < HOLD) sv = 0
    // A hand can still move a cart that a dead driving rail holds, but only at a crawl.
    if (Math.abs(sv) < PUSH_BELOW && (push.x || push.z)) sv += PUSH * pushed()
  } else {
    const slope = rise(s)
    sv -= SLOPE_PULL * slope
    if (Math.abs(sv) < PUSH_BELOW && (push.x || push.z)) sv += PUSH * pushed()
    let driven = false
    if (id === B.driving_rail && meta & 8) {
      driven = true
      if (Math.abs(sv) > 0.005) sv += Math.sign(sv) * BOOST
      else if (!slope) {
        const k = s * 5, a = SOLID[w.get(x + TAB[k], y, z + TAB[k + 1])], c = SOLID[w.get(x + TAB[k + 2], y, z + TAB[k + 3])]
        if (c && !a) sv = -KICK; else if (a && !c) sv = KICK
      }
    }
    sv *= rider ? KEEP_RIDDEN : KEEP_EMPTY
    if (wet) sv *= KEEP_WET
    if (!slope && !driven && Math.abs(sv) < STOP) sv = 0
  }
  sv = Math.max(-MAX, Math.min(MAX, sv))

  let left = sv
  for (let guard = 0; left !== 0 && guard < 4; guard++) {
    const goal = t + left
    const end = goal < 0 ? 0 : goal > 1 ? 1 : -1, to = end < 0 ? goal : end
    if (crowded(w, b, x, y, z, s, to)) {
      let lo = t, hi = to
      for (let i = 0; i < 10; i++) { const m = (lo + hi) / 2; if (crowded(w, b, x, y, z, s, m)) hi = m; else lo = m }
      t = lo; sv = 0; left = 0
      break
    }
    if (end < 0) { t = goal; left = 0; break }
    const rem = Math.abs(goal - end)
    t = end
    if (join(w, x, y, z, s, end)) {
      x = J.x; y = J.y; z = J.z; s = J.shape; t = J.k
      id = w.get(x, y, z)
      left = (J.k === 0 ? 1 : -1) * rem
      sv = Math.sign(left) * Math.abs(sv)
      continue
    }
    // The last rail ends here: the cart stops at its end and never leaves the track by itself.
    // A hair inside the cell, so rounding a saved position can never put it over the edge.
    t = end ? 0.99 : 0.01; sv = 0; left = 0
    break
  }
  put(b, x, y, z, s, t)
  if (lamp && id === B.feeling_rail) feel(w, x, y, z, true)
  if (mid(s, t)) tangent(s, t, sv); else tangent(s, t, 1)
  v.x = TX * sv + 0; v.z = TZ * sv + 0; v.y = rise(s) * sv + 0
}

/** Where a cart stands in the middle of the rail at x,y,z and the way it faces; undefined when that is not a rail. */
export function cartAt(w: World, x: number, y: number, z: number) {
  const id = w.get(x, y, z)
  if (!isRail(id)) return undefined
  const s = railShape(id, w.meta(x, y, z)), p = { x: 0, y: 0, z: 0 } as Body
  put(p, x, y, z, s, 0.5)
  tangent(s, 0.5, 1)
  return { x: p.x, y: p.y, z: p.z, yaw: Math.atan2(TX, -TZ) }
}

/** One 20 Hz step of a cart. `push` is a wish in world x,z (-1..1) from a rider or a bump.
 *  `lamp` false (a friend's prediction) leaves feeling rails alone: only the host's world sets them. Returns the travel. */
export function roll(w: World, b: Body, v: Vec3, push: { x: number; z: number }, rider: boolean, lamp = true): Vec3 {
  const x = b.x, y = b.y, z = b.z
  // Climbing a slope is not flying: a grounded cart keeps its rail whatever its upward speed along it.
  if ((v.y <= 0.15 || b.grounded) && locate(w, b)) onTrack(w, b, v, push, rider, lamp)
  else free(w, b, v)
  return { x: b.x - x, y: b.y - y, z: b.z - z }
}

/** Two carts that overlap: push them apart along their offset and trade speed (half is lost), so they never pass. */
export function bump(a: Body, av: Vec3, b: Body, bv: Vec3) {
  let dx = b.x - a.x, dz = b.z - a.z
  const reach = (a.width + b.width) / 2
  if (Math.abs(a.y - b.y) >= Math.max(a.height, b.height)) return
  let d = Math.hypot(dx, dz)
  if (d >= reach) return
  if (d < 1e-6) { dx = 1; dz = 0; d = 1 } else { dx /= d; dz /= d }
  const half = (reach - Math.hypot(b.x - a.x, b.z - a.z)) / 2
  a.x -= dx * half; a.z -= dz * half; b.x += dx * half; b.z += dz * half
  const va = av.x * dx + av.z * dz, vb = bv.x * dx + bv.z * dz
  if (va <= vb) return
  const e = 0.5, na = ((1 - e) * va + (1 + e) * vb) / 2, nb = ((1 + e) * va + (1 - e) * vb) / 2
  av.x += (na - va) * dx; av.z += (na - va) * dz
  bv.x += (nb - vb) * dx; bv.z += (nb - vb) * dz
}
