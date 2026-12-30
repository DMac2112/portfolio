// Procedural 16x16 glowing orb and ember sprites painted in code.

import { Canvas16, SIZE, type RGB } from './pixel'

const ORB_RADII = [3.6, 5.1, 6.6] as const

const ORB_PALETTES: readonly { core: RGB; mid: RGB; rim: RGB; glow: RGB }[] = [
  { core: [248, 255, 198], mid: [164, 242, 86], rim: [68, 188, 62], glow: [44, 152, 54] },
  { core: [255, 255, 212], mid: [184, 248, 72], rim: [76, 206, 68], glow: [46, 168, 62] },
  { core: [255, 255, 226], mid: [212, 252, 78], rim: [92, 224, 72], glow: [52, 182, 74] },
]

const orbCache: (Uint8ClampedArray | undefined)[] = [undefined, undefined, undefined]

export function paintOrb(size: 0 | 1 | 2): Uint8ClampedArray {
  const cached = orbCache[size]
  if (cached) return new Uint8ClampedArray(cached)

  const c = new Canvas16()
  const r = ORB_RADII[size]
  const pal = ORB_PALETTES[size]
  const cx = 7.5
  const cy = 7.5

  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const dx = x - cx
      const dy = y - cy
      const d = Math.hypot(dx, dy)
      if (d > r + 1.2) continue
      // Specular offset toward upper-left
      const sd = Math.hypot(dx + r * 0.28, dy + r * 0.28)
      let col: RGB
      let alpha = 255
      if (sd < r * 0.38) {
        col = pal.core
      } else if (d < r * 0.68) {
        col = pal.mid
      } else if (d <= r) {
        col = pal.rim
      } else {
        col = pal.glow
        alpha = Math.round(170 * Math.max(0, 1 - (d - r) / 1.25))
      }
      if (alpha > 8) c.set(x, y, col, alpha)
    }
  }

  orbCache[size] = new Uint8ClampedArray(c.data)
  return c.data
}

const HEART = ['.kk..kk.', 'k22kk22k', 'k2w22222k', 'k2222222k', '.k22222k.', '..k222k..', '...k2k...', '....k....']
const HEART_LEGEND = { k: [150, 24, 60], '2': [238, 54, 92], w: [255, 176, 196] } as const

/** Tiny pixel heart for animals in love and new pets. */
export function paintHeart(): Uint8ClampedArray {
  const c = new Canvas16()
  HEART.forEach((row, y) => [...row].forEach((ch, x) => {
    const col = HEART_LEGEND[ch as keyof typeof HEART_LEGEND]
    if (col) c.set(x + 4, y + 4, col as RGB)
  }))
  return c.data
}

let flameCache: Uint8ClampedArray | undefined

/** Small warm flame puff for dungeon cages. */
export function paintFlame(): Uint8ClampedArray {
  if (flameCache) return new Uint8ClampedArray(flameCache)
  const c = new Canvas16()
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const ny = (y - 3) / 11
      if (ny < 0 || ny > 1) continue
      const halfW = Math.sin(ny * Math.PI) * (ny > 0.65 ? 4.4 : 3.6)
      const dx = Math.abs(x - 7.5)
      if (dx > halfW + 0.6) continue
      let col: RGB
      let alpha = 255
      if (ny > 0.45 && ny < 0.85 && dx < halfW * 0.42) col = [255, 250, 188]
      else if (ny > 0.25 && dx < halfW * 0.72) col = [255, 192, 54]
      else if (dx <= halfW) col = [238, 102, 26]
      else {
        col = [204, 62, 18]
        alpha = 150
      }
      c.set(x, y, col, alpha)
    }
  }
  flameCache = new Uint8ClampedArray(c.data)
  return c.data
}
