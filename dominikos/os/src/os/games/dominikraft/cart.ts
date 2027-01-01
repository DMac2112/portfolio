// The rolling step of a cart on rails: pure, 20 Hz, our own rules. Meta contract: core/rails.ts.
// A rail cell is a path of horizontal length 1 from end 0 to end 1 (a curve is two half segments meeting in the
// middle of the cell); the cart is a point t in 0..1 on that path, so it can never leave the centre line.
import { B, SOLID } from './core/blocks'
import type { Reader, Vec3 } from './core/chunk'
import { move, type Body } from './core/physics'
import { RAIL_LIFT, isRail, meet, railExits, railShape } from './core/rails'
import { feel } from './core/signal'
import type { World } from './core/world'

export const CART = { width: 0.98, height: 0.7 }
/** Top speed in blocks per step (8 blocks/s). */
export const MAX = 0.4
// Tuning, per step, written where it is used: a slope pulls .02 (a cart needs about .2 per block of rise to climb it
// without driving rails); a ridden cart keeps .985 of its speed, an empty one .965, in water .8 more; below .004 on the
// flat it stops dead; a push or bump adds .02 while slower than .1; a driving rail that is on adds .04 and kicks a still
// cart off a solid end at .06; one that is off keeps .5 and holds the cart below .02; off the rails the ground and water
// each keep .8 of the speed.

const LIFT = RAIL_LIFT / 16
// Per shape: its two ends as (dx,dz) and which one is raised (-1 none). A rail cell is a path from end 0 through the
// middle to end 1; the two ends of a straight are opposite, so a straight is a path with a straight middle.
const SH = /* @__PURE__ */ Array.from({ length: 10 }, (_, s) => railExits(s))
const dot = (s: number, e: number, x: number, z: number) => { const [p, q] = SH[s].exits[e]; return x * p + z * q }
const rise = (s: number) => SH[s].up < 0 ? 0 : SH[s].up * 2 - 1
/** Height of the path above the rail's base, at t. */
const lift = (s: number, t: number) => LIFT + (SH[s].up < 0 ? 0 : SH[s].up ? t : 1 - t)
const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v))
const mid = (t: number) => Math.abs(t - 0.5) <= 1e-9

function put(b: Body, x: number, y: number, z: number, s: number, t: number) {
  const [dx, dz] = SH[s].exits[t < 0.5 ? 0 : 1], m = Math.abs(2 * t - 1)
  b.x = x + 0.5 + dx * m * 0.5; b.z = z + 0.5 + dz * m * 0.5
  b.y = y + lift(s, t)
}
/** Nearest t on the path to a point inside the cell (local u,v in 0..1). */
function project(s: number, u: number, v: number) {
  const p = u - 0.5, q = v - 0.5, a = dot(s, 0, p, q), c = dot(s, 1, p, q), t = a > c ? 0.5 - a : 0.5 + c
  return Math.max(0, Math.min(1, t))
}
/** Direction of increasing t at t (at the middle `sgn` says which half the cart is about to use). */
function tangent(s: number, t: number, sgn: number) {
  const [a, b] = SH[s].exits
  return t < 0.5 - 1e-9 || mid(t) && sgn < 0 ? [-a[0], -a[1]] : b
}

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

/** Is x,z (with room r to spare) outside the wall of a walled world? */
export function outside(w: Reader, x: number, z: number, r = 0) {
  const k = w.wall
  return !!k && (x < k.x0 * 16 + r || x > k.x1 * 16 - r || z < k.z0 * 16 + r || z > k.z1 * 16 - r)
}
const shut = (w: World, x: number, z: number) => !w.canApproach(x, z) || outside(w, x + 0.5, z + 0.5)

/** The rail that carries on beyond end e of a rail cell, if the cart may go there. */
function join(w: World, x: number, y: number, z: number, s: number, e: number) {
  const [dx, dz] = SH[s].exits[e]
  if (!shut(w, x + dx, z + dz) && w.loaded(x + dx, z + dz)) return meet(w, x, y, z, s, e, true)
}

/** Would the cart at t of this cell be inside a block (the cell's own column, or the next cell once it reaches over)? */
function crowded(w: World, b: Body, x: number, y: number, z: number, s: number, t: number) {
  const r = b.width / 2, by = y + lift(s, t)
  const lo = Math.floor(by + 0.001), hi = Math.floor(by + b.height - 0.001)
  for (let c = lo; c <= hi; c++) if (SOLID[w.get(x, c, z)]) return true
  for (let end = 0; end < 2; end++) {
    if (end ? t <= 1 - r + 1e-9 : t >= r - 1e-9) continue
    const nx = x + SH[s].exits[end][0], nz = z + SH[s].exits[end][1], j = join(w, x, y, z, s, end)
    if (shut(w, nx, nz)) return true
    const to = j ? Math.floor(j[1] + LIFT + b.height - 0.001) : hi
    for (let c = j ? j[1] : lo; c <= to; c++) if (SOLID[w.get(nx, c, nz)]) return true
  }
  return false
}

function free(w: World, b: Body, v: Vec3) {
  if (b.grounded) { v.x *= 0.8; v.z *= 0.8 }
  if (b.water) { v.x *= 0.8; v.z *= 0.8 }
  if (Math.abs(v.x) < 0.004) v.x = 0
  if (Math.abs(v.z) < 0.004) v.z = 0
  if (!w.canApproach(Math.floor(b.x + Math.sign(v.x)), Math.floor(b.z))) v.x = 0
  if (!w.canApproach(Math.floor(b.x), Math.floor(b.z + Math.sign(v.z)))) v.z = 0
  const travel = move(w, b, v)
  if (Math.abs(travel.x - v.x) > 1e-8) v.x = 0
  if (Math.abs(travel.z - v.z) > 1e-8) v.z = 0
  if (Math.abs(travel.y - v.y) > 1e-8) v.y = 0
  v.y = b.water ? v.y * 0.8 - 0.02 : (v.y - 0.08) * 0.98
}

function onTrack(w: World, b: Body, v: Vec3, push: { x: number; z: number }, rider: boolean, lamp: boolean) {
  const { x, y, z, id, shape: s, t } = at
  const meta = w.meta(x, y, z)
  b.fall = 0; b.grounded = true
  // Velocity along the path; at the middle of a curve the half it moves along counts.
  const a = dot(s, 1, v.x, v.z), c = -dot(s, 0, v.x, v.z)
  let sv = (mid(t) ? Math.abs(a) >= Math.abs(c) : t > 0.5) ? a : c
  const wet = b.water = w.get(x, y + 1, z) === B.water
  const slope = rise(s), driven = id === B.driving_rail, dead = driven && !(meta & 8)
  if (dead) {
    sv *= 0.5
    if (Math.abs(sv) < 0.02) sv = 0
  } else sv -= 0.02 * slope
  // A hand can still move a cart that a dead driving rail holds, but only at a crawl.
  if (Math.abs(sv) < 0.1 && (push.x || push.z)) {
    // How much of the push (wish or bump) runs along the track at this spot, -1..1.
    const g1 = dot(s, 1, push.x, push.z), g0 = dot(s, 0, push.x, push.z)
    const g = mid(t) ? g1 >= g0 ? Math.max(g1, 0) : -Math.max(g0, 0) : t > 0.5 ? g1 : -g0
    sv += 0.02 * clamp(g, 1)
  }
  if (!dead) {
    if (driven) {
      if (Math.abs(sv) > 0.005) sv += Math.sign(sv) * 0.04
      else if (!slope) {
        const [[ax, az], [cx, cz]] = SH[s].exits, p = SOLID[w.get(x + ax, y, z + az)], q = SOLID[w.get(x + cx, y, z + cz)]
        if (q && !p) sv = -0.06; else if (p && !q) sv = 0.06
      }
    }
    sv *= rider ? 0.985 : 0.965
    if (wet) sv *= 0.8
    if (!slope && !driven && Math.abs(sv) < 0.004) sv = 0
  }
  sv = clamp(sv, MAX)

  advance(w, b, sv, v, lamp)
}

function advance(w: World, b: Body, sv: number, v?: Vec3, lamp = false) {
  let { x, y, z, id, shape: s, t } = at
  let left = sv
  for (let guard = 0; left !== 0 && guard < 4; guard++) {
    const goal = t + left
    const end = left < 0 && goal <= 1e-9 ? 0 : left > 0 && goal >= 1 - 1e-9 ? 1 : -1, to = end < 0 ? goal : end
    if (crowded(w, b, x, y, z, s, to)) {
      let lo = t, hi = to
      for (let i = 0; i < 10; i++) { const m = (lo + hi) / 2; if (crowded(w, b, x, y, z, s, m)) hi = m; else lo = m }
      t = lo; sv = 0
      break
    }
    if (end < 0) { t = goal; break }
    const rem = Math.max(1e-9, Math.abs(goal - end)), j = join(w, x, y, z, s, end)
    if (j) {
      [x, y, z, s, t] = j
      id = w.get(x, y, z)
      left = (t === 0 ? 1 : -1) * rem
      sv = Math.sign(left) * Math.abs(sv)
      continue
    }
    // The last rail ends here: the cart stops at its end and never leaves the track by itself.
    // A hair inside the cell, so rounding a saved position can never put it over the edge.
    t = end ? 0.99 : 0.01; sv = 0
    break
  }
  put(b, x, y, z, s, t)
  if (lamp && id === B.feeling_rail) feel(w, x, y, z, true)
  if (!v) return
  const [tx, tz] = tangent(s, t, sv)
  v.x = tx * sv + 0; v.z = tz * sv + 0; v.y = rise(s) * sv + 0
}

/** Where a cart stands in the middle of the rail at x,y,z and the way it faces; undefined when that is not a rail. */
export function cartAt(w: World, x: number, y: number, z: number) {
  const id = w.get(x, y, z)
  if (!isRail(id)) return undefined
  const s = railShape(id, w.meta(x, y, z)), p = { x: 0, y: 0, z: 0 } as Body
  put(p, x, y, z, s, 0.5)
  const [tx, tz] = tangent(s, 0.5, 1)
  return { x: p.x, y: p.y, z: p.z, yaw: Math.atan2(tx, -tz) }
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
export function bump(a: Body, av: Vec3, b: Body, bv: Vec3, w?: World) {
  let dx = b.x - a.x, dz = b.z - a.z
  const reach = (a.width + b.width) / 2, d = Math.hypot(dx, dz)
  if (Math.abs(a.y - b.y) >= Math.max(a.height, b.height) || d >= reach) return
  if (d < 1e-6) { dx = 1; dz = 0 } else { dx /= d; dz /= d }
  const half = (reach - d) / 2
  function shift(o: Body, amount: number) {
    const x = o.x, z = o.z
    if (w && locate(w, o)) {
      const { shape: s, t } = at
      const p = dot(s, 0, dx, dz) * amount, q = dot(s, 1, dx, dz) * amount
      advance(w, o, mid(t) ? q >= p ? Math.max(0, q) : -Math.max(0, p) : t > .5 ? q : -p)
    } else if (w) move(w, o, { x: dx * amount, y: 0, z: dz * amount })
    else { o.x += dx * amount; o.z += dz * amount }
    return (o.x - x) * dx + (o.z - z) * dz
  }
  const first = shift(a, -half)
  const rest = 2 * half + first
  const gap = rest - shift(b, rest)
  if (gap > 1e-6) shift(a, -gap)
  const va = av.x * dx + av.z * dz, vb = bv.x * dx + bv.z * dz
  if (va <= vb) return
  const e = 0.5, na = ((1 - e) * va + (1 + e) * vb) / 2, nb = ((1 + e) * va + (1 - e) * vb) / 2
  av.x += (na - va) * dx; av.z += (na - va) * dz
  bv.x += (nb - vb) * dx; bv.z += (nb - vb) * dz
}
