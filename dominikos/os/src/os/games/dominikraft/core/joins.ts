import { B, BLOCKS } from './blocks'
import type { Reader } from './chunk'

// What a block is, for joining.
export const FENCE = 1, GATE = 2, PANE = 4, GLASS = 8, CUBE = 16
/** Join class of each id. */
export const CLASS = Uint8Array.from(BLOCKS, b =>
  b.shape === 'fence' ? FENCE : b.shape === 'gate' ? GATE : b.shape === 'pane' ? PANE : b.id === B.glass || b.id === B.coloured_glass ? GLASS :
  b.shape === 'cube' && b.solid && b.opaque ? CUBE : 0)
/** Which classes each joining id reaches out to. Zero means the id never joins. */
export const JOINERS = Uint8Array.from(BLOCKS, b =>
  b.shape === 'fence' ? FENCE | GATE | CUBE : b.shape === 'pane' ? PANE | GLASS | CUBE : 0)

// North, east, south, west: bit 0..3, the same order as FACING and `step` in building.ts.
const SX = [0, 1, 0, -1], SZ = [-1, 0, 1, 0]

export function joins(w: Reader, x: number, y: number, z: number, id = w.get(x, y, z)) {
  const reach = JOINERS[id]
  let bits = 0
  if (reach) for (let d = 0; d < 4; d++)
    if (CLASS[w.get(x + SX[d], y, z + SZ[d])] & reach) bits |= 1 << d
  return bits
}

interface Writer extends Reader { set(x: number, y: number, z: number, id: number, m?: number): boolean }

/** Sets the join bits of a joining block here, if they changed. */
export function rejoin(w: Writer, x: number, y: number, z: number) {
  const id = w.get(x, y, z)
  if (!JOINERS[id]) return
  const m = w.meta(x, y, z), n = (m & ~15) | joins(w, x, y, z, id)
  if (n !== m) w.set(x, y, z, id, n)
}

/** After an id changed at x,y,z: re-join it and its four side neighbours. */
export function rejoinAround(w: Writer, x: number, y: number, z: number, id: number, old: number) {
  if (JOINERS[id]) rejoin(w, x, y, z)
  if (CLASS[id] | CLASS[old])
    for (let d = 0; d < 4; d++) rejoin(w, x + SX[d], y, z + SZ[d])
}
