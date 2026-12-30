import { paintTile as paint } from '../art/tiles'

/** The painter's tile, or a plain grey square when a name has no picture yet: nothing may throw while drawing. */
export function paintTile(name: string): Uint8ClampedArray {
  try { return paint(name) } catch {
    const out = new Uint8ClampedArray(1024)
    for (let i = 0; i < 1024; i += 4) { out[i] = out[i + 1] = out[i + 2] = 150; out[i + 3] = 255 }
    return out
  }
}
