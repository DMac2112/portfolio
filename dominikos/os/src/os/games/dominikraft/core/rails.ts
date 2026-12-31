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

export const isRail = (id: number) => id === B.rail || id === B.driving_rail || id === B.feeling_rail
/** Driving and feeling rails: straight or sloped only. */
export const isStraightRail = (id: number) => id === B.driving_rail || id === B.feeling_rail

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
const SIDE: readonly (readonly [number, number])[] = [[0, -1], [1, 0], [0, 1], [-1, 0]]
const opposite = (d: number) => (d + 2) & 3
interface End { d: number; up: boolean }
const e = (d: number, up = false): End => ({ d, up })
const ENDS: readonly (readonly [End, End])[] = [
  [e(0), e(2)], [e(1), e(3)],
  [e(3), e(1, true)], [e(1), e(3, true)], [e(2), e(0, true)], [e(0), e(2, true)],
  [e(2), e(1)], [e(2), e(3)], [e(0), e(3)], [e(0), e(1)],
]
const find = (a: End, b: End) => ENDS.findIndex(([p, q]) =>
  p.d === a.d && p.up === a.up && q.d === b.d && q.up === b.up || p.d === b.d && p.up === b.up && q.d === a.d && q.up === a.up)
const hasEnd = (shape: number, d: number, up: boolean) => ENDS[shape].some(x => x.d === d && x.up === up)
const straight = (d: number) => d & 1
// Shape rising toward side d.
const rising = (d: number) => [4, 2, 5, 3][d]

/** The two ends of a shape as (dx,dz) pairs, and which of them (0, 1, or -1 for none) sits one block higher. */
export function railExits(shape: number): { exits: [[number, number], [number, number]]; up: -1 | 0 | 1 } {
  const [a, b] = ENDS[shape >= 0 && shape <= 9 ? shape : 0]
  return { exits: [[...SIDE[a.d]], [...SIDE[b.d]]] as [[number, number], [number, number]], up: a.up ? 0 : b.up ? 1 : -1 }
}

export interface Grid {
  get(x: number, y: number, z: number): number
  meta(x: number, y: number, z: number): number
  set(x: number, y: number, z: number, id: number, m?: number): boolean
  loaded(x: number, z: number): boolean
}
const shapeAt = (w: Grid, x: number, y: number, z: number) => {
  const id = w.get(x, y, z)
  return isRail(id) ? railShape(id, w.meta(x, y, z)) : -1
}

/** The rail beyond end `end` of the rail at x,y,z is joined back to it: it has an end that meets this one. */
function joined(w: Grid, x: number, y: number, z: number, end: End) {
  const [dx, dz] = SIDE[end.d], back = opposite(end.d)
  const tries = end.up ? [[y + 1, false]] : [[y, false], [y - 1, true]]
  return tries.some(([ty, up]) => {
    const s = shapeAt(w, x + dx, ty as number, z + dz)
    return s >= 0 && hasEnd(s, back, up as boolean)
  })
}

interface Link { d: number; kind: 'flat' | 'up' | 'down'; x: number; y: number; z: number; turn: number }
/** What the rail at q must become to have end `want`: -1 as it is, -2 impossible, else the new shape. */
function turnTo(w: Grid, x: number, y: number, z: number, want: End) {
  const id = w.get(x, y, z), s = railShape(id, w.meta(x, y, z))
  if (hasEnd(s, want.d, want.up)) return -1
  const held = ENDS[s].filter(end => joined(w, x, y, z, end))
  if (held.length > 1) return -2
  if (!held.length) return want.up ? rising(want.d) : straight(want.d)
  const [keep] = held
  if (keep.up) return -2
  if (want.up) return keep.d === opposite(want.d) ? rising(want.d) : -2
  if (keep.d === opposite(want.d)) return straight(want.d)
  return isStraightRail(id) ? -2 : find(keep, want)
}

function link(w: Grid, x: number, y: number, z: number, d: number): Link | null {
  const [dx, dz] = SIDE[d], back = opposite(d)
  const tries: [number, 'flat' | 'up' | 'down', boolean][] = [[y, 'flat', false], [y + 1, 'up', false], [y - 1, 'down', true]]
  for (const [ty, kind, up] of tries) {
    const a = x + dx, c = z + dz
    if (!w.loaded(a, c) || !isRail(w.get(a, ty, c))) continue
    const turn = turnTo(w, a, ty, c, { d: back, up })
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
    return p && q && (p.kind === 'up' ? 1 : 0) + (q.kind === 'up' ? 1 : 0) < 2 &&
      (p.kind !== 'up' && q.kind !== 'up' || opposite(a) === b)
  })
  if (pair) {
    chosen = [links[pair[0]]!, links[pair[1]]!]
    shape = find({ d: chosen[0].d, up: chosen[0].kind === 'up' }, { d: chosen[1].d, up: chosen[1].kind === 'up' })
  } else {
    const one = links.find(l => l)
    if (one) {
      chosen = [one]
      shape = one.kind === 'up' ? rising(one.d) : straight(one.d)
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
    if (isStraightRail(id) && hasEnd(railShape(id, w.meta(x + dx, ty, z + dz)), back, ty === y - 1)) return [x + dx, ty, z + dz]
  }
  return null
}
/** The two sides a straight rail's line runs along. */
export const lineSides = (shape: number): [number, number] => [ENDS[shape][0].d, ENDS[shape][1].d]
