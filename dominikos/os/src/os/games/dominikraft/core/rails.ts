// Rails: shapes, ends and the way a new rail lays itself. Pure world logic, our own rules.
//
// Meta contract (the cart step relies on it):
//  rail          bits 0-3 shape 0-9, 10-15 read as 0
//  driving_rail  bits 0-2 shape 0-5 (6,7 read as 0), bit 3 on, bit 4 fed (it is powered itself, not by a rail)
//  feeling_rail  bits 0-2 shape 0-5 (6,7 read as 0), bit 3 on (a cart stands on it)
// Shapes: 0 north-south, 1 east-west, 2 rises toward +x, 3 toward -x, 4 toward -z, 5 toward +z,
// 6 curve +z/+x, 7 curve +z/-x, 8 curve -z/-x, 9 curve -z/+x.
import { B } from './blocks'

/** How far a rail floats above the floor of its cell, in sixteenths. Mesh and selection box both use it. */
export const RAIL_LIFT = 1
/** A driving rail passes its power along a straight line of driving rails this far. */
export const DRIVE_REACH = 8
/** A feeling rail stays on this many ticks after the last time something stood on it. */
export const FEEL_TICKS = 10

// Block ids run rail, driving rail, feeling rail.
export const isRail = (id: number) => id >= B.rail && id <= B.feeling_rail
/** Driving and feeling rails: straight or sloped only. */
export const isStraightRail = (id: number) => id > B.rail && id <= B.feeling_rail

/** Shape 0-9 of a rail whatever its meta byte says. Never throws. */
export function railShape(id: number, meta: number) {
  if (id === B.rail) { const s = meta & 15; return s > 9 ? 0 : s }
  const s = meta & 7
  return s > 5 ? 0 : s
}
/** The meta a rail may have: strange bits become the plain value. */
export function railMeta(id: number, meta: number) {
  const s = railShape(id, meta)
  if (id === B.driving_rail) return s | (meta & 24)
  return id === B.feeling_rail ? s | (meta & 8) : s
}

// Sides as 0 north (-z), 1 east (+x), 2 south (+z), 3 west (-x).
// An end is a side 0-3, plus 4 when it is the raised end of a slope.
const SIDE: readonly (readonly [number, number])[] = [[0, -1], [1, 0], [0, 1], [-1, 0]]
const opposite = (d: number) => (d + 2) & 3
const ENDS: readonly (readonly [number, number])[] = [
  [0, 2], [1, 3], [3, 5], [1, 7], [2, 4], [0, 6], [2, 1], [2, 3], [0, 3], [0, 1],
]
const find = (a: number, b: number) => ENDS.findIndex(([p, q]) => p === a && q === b || p === b && q === a)
const straight = (d: number) => d & 1
// Shape rising toward side d.
const rising = (d: number) => [4, 2, 5, 3][d]

/** The two ends of a shape as (dx,dz) pairs, and which of them (0, 1, or -1 for none) sits one block higher. */
export function railExits(shape: number) {
  const [a, b] = ENDS[shape >= 0 && shape <= 9 ? shape : 0]
  return { exits: [SIDE[a & 3], SIDE[b & 3]] as const, up: a > 3 ? 0 : b > 3 ? 1 : -1 }
}

export interface Grid {
  get(x: number, y: number, z: number): number
  meta(x: number, y: number, z: number): number
  set(x: number, y: number, z: number, id: number, m?: number): boolean
  loaded(x: number, z: number): boolean
}
const shapeAt = (w: Pick<Grid, 'get' | 'meta'>, x: number, y: number, z: number) => {
  const id = w.get(x, y, z)
  return isRail(id) ? railShape(id, w.meta(x, y, z)) : -1
}

/**
 * The rail that meets end `e` (0 or 1) of shape `s` at x,y,z: its x,y,z, its shape and which of its ends meets, or
 * undefined. With `crest` a raised end also meets a rail at its own height whose end that faces back is raised.
 */
export function meet(w: Pick<Grid, 'get' | 'meta'>, x: number, y: number, z: number, s: number, e: number, crest = false) {
  const end = ENDS[s][e], up = end >> 2, [dx, dz] = SIDE[end & 3], back = opposite(end & 3)
  for (const [dy, hi] of crest || !up ? [[up, 0], [up - 1, 4]] : [[1, 0]]) {
    const n = shapeAt(w, x + dx, y + dy, z + dz)
    const f = n < 0 ? -1 : ENDS[n].indexOf(back + hi)
    if (f >= 0) return [x + dx, y + dy, z + dz, n, f] as const
  }
}

// A link: side d, kind 0 flat, 1 up, 2 down, the rail there and the turn it needs.
interface Link { d: number; kind: number; x: number; y: number; z: number; turn: number }
/** What the rail at q must become to have end `want`: -1 as it is, -2 impossible, else the new shape. */
function turnTo(w: Grid, x: number, y: number, z: number, want: number) {
  const id = w.get(x, y, z), s = railShape(id, w.meta(x, y, z)), wd = want & 3
  if (ENDS[s].includes(want)) return -1
  const held = ENDS[s].filter((_, e) => meet(w, x, y, z, s, e))
  if (held.length > 1) return -2
  if (!held.length) return want > 3 ? rising(wd) : straight(wd)
  const [keep] = held
  if (keep > 3) return -2
  if (want > 3) return keep === opposite(wd) ? rising(wd) : -2
  if (keep === opposite(wd)) return straight(wd)
  return isStraightRail(id) ? -2 : find(keep, want)
}

function link(w: Grid, x: number, y: number, z: number, d: number): Link | null {
  const [dx, dz] = SIDE[d], a = x + dx, c = z + dz
  for (const kind of [0, 1, 2]) {
    const ty = y + [0, 1, -1][kind]
    if (!w.loaded(a, c) || !isRail(w.get(a, ty, c))) continue
    const turn = turnTo(w, a, ty, c, opposite(d) + (kind > 1 ? 4 : 0))
    if (turn !== -2) return { d, kind, x: a, y: ty, z: c, turn }
  }
  return null
}

const PAIRS = [[0, 2], [1, 3], [2, 1], [2, 3], [0, 3], [0, 1]]
export interface Laid { meta: number; turns: [number, number, number, number][] }
/**
 * Shape for a new rail of this id at x,y,z, looking at the rails beside it, and the turns its neighbours
 * make to join it. The caller sets the rail first, then the turns. `facing` 0-3 north, east, south, west
 * is the shape of a rail that finds nobody.
 */
export function lay(w: Grid, x: number, y: number, z: number, id: number, facing: number): Laid {
  const links = [0, 1, 2, 3].map(d => link(w, x, y, z, d))
  const pairs = isStraightRail(id) ? PAIRS.slice(0, 2) : PAIRS
  let shape = straight(facing), chosen: Link[] = []
  const pair = pairs.find(([a, b]) => {
    const p = links[a], q = links[b]
    return p && q && (p.kind === 1 ? 1 : 0) + (q.kind === 1 ? 1 : 0) < 2 &&
      (p.kind !== 1 && q.kind !== 1 || opposite(a) === b)
  })
  if (pair) {
    chosen = [links[pair[0]]!, links[pair[1]]!]
    shape = find(chosen[0].d + (chosen[0].kind === 1 ? 4 : 0), chosen[1].d + (chosen[1].kind === 1 ? 4 : 0))
  } else {
    const one = links.find(l => l)
    if (one) {
      chosen = [one]
      shape = one.kind === 1 ? rising(one.d) : straight(one.d)
    }
  }
  const turns: Laid['turns'] = []
  for (const l of chosen) if (l.turn >= 0) {
    turns.push([l.x, l.y, l.z, (w.meta(l.x, l.y, l.z) & (w.get(l.x, l.y, l.z) === B.rail ? ~15 : ~7)) | l.turn])
  }
  return { meta: shape, turns }
}

/** From x,y,z one step along side d, the straight rail there that carries on the same line, or null. */
export function lineNext(w: Grid, x: number, y: number, z: number, d: number): [number, number, number] | null {
  const [dx, dz] = SIDE[d], back = opposite(d)
  for (const ty of [y, y + 1, y - 1]) {
    const id = w.get(x + dx, ty, z + dz)
    if (isStraightRail(id) && ENDS[railShape(id, w.meta(x + dx, ty, z + dz))].includes(back + (ty < y ? 4 : 0))) return [x + dx, ty, z + dz]
  }
  return null
}
/** The two sides a straight rail's line runs along. */
export const lineSides = (shape: number): [number, number] => [ENDS[shape][0] & 3, ENDS[shape][1] & 3]
