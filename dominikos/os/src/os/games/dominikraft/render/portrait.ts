import { Canvas16, PAL, type RGB } from '../art/pixel'
import { BOX_FACES, paintSkin, type BoxFace } from '../art/skins'
import type { CreatureView } from '../creatures/types'
import { buildCreatureParts, type PartInstance } from './creatures'

type ArmourMaterial = 'leather' | 'iron' | 'gold' | 'diamond'
type ArmourSlot = 'helmet' | 'chestplate' | 'leggings' | 'boots'

interface ArmourSpec {
  helmet?: ArmourMaterial
  chestplate?: ArmourMaterial
  leggings?: ArmourMaterial
  boots?: ArmourMaterial
}

interface SoftBox {
  matrix: Float32Array
  textures: readonly Uint8ClampedArray[] // 6 faces: front, back, left, right, top, bottom
  hurt?: number
  flashWhite?: number
}

interface SoftCamera {
  eye: [number, number, number]
  target: [number, number, number]
  fov: number
}

const FACE_SPECS: readonly {
  n: readonly [number, number, number]
  up: readonly [number, number, number]
  face: BoxFace
}[] = [
  { n: [0, 0, 1], up: [0, 1, 0], face: 'front' },
  { n: [0, 0, -1], up: [0, 1, 0], face: 'back' },
  { n: [1, 0, 0], up: [0, 1, 0], face: 'left' },
  { n: [-1, 0, 0], up: [0, 1, 0], face: 'right' },
  { n: [0, 1, 0], up: [0, 0, -1], face: 'top' },
  { n: [0, -1, 0], up: [0, 0, 1], face: 'bottom' },
]

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

function normalizeLook(v: number): number {
  if (!Number.isFinite(v)) return 0
  if (Math.abs(v) <= 1.5) return clamp(v, -1, 1)
  return clamp(v / (Math.abs(v) + 60), -1, 1)
}

function parseArmour(armour: readonly string[]): ArmourSpec {
  const spec: ArmourSpec = {}
  const mats: readonly ArmourMaterial[] = ['leather', 'iron', 'gold', 'diamond']
  const slots: readonly ArmourSlot[] = ['helmet', 'chestplate', 'leggings', 'boots']
  for (const raw of armour) {
    if (!raw || typeof raw !== 'string') continue
    const lower = raw.toLowerCase().trim()
    const mat = mats.find((m) => lower.includes(m))
    const slot = slots.find((s) => lower.includes(s))
    if (mat && slot) spec[slot] = mat
  }
  return spec
}

const armourTexCache = new Map<string, Uint8ClampedArray>()

function paintArmourFace(
  mat: ArmourMaterial,
  piece: 'helmet' | 'chestplate' | 'pauldron' | 'belt' | 'leggings' | 'boots',
  face: BoxFace,
): Uint8ClampedArray {
  const key = `${mat}:${piece}:${face}`
  const cached = armourTexCache.get(key)
  if (cached) return cached

  const ramp = PAL.material[mat] ?? PAL.material.iron
  const [dark, shadow, mid, bright, spec] = ramp
  const c = new Canvas16()

  if (piece === 'helmet') {
    if (face === 'bottom') {
      // Open neck bottom so no helmet lip pokes under the chin
      return c.data
    } else if (face === 'front') {
      // Open-face helmet rim with brow band, cheek guards & nose bridge so Dominik's face stays visible
      c.rect(0, 0, 16, 5, mid)
      c.hline(1, 1, 14, bright)
      c.hline(2, 2, 6, spec)
      c.hline(0, 4, 16, dark)
      c.rect(0, 5, 2, 7, shadow)
      c.rect(14, 5, 2, 7, shadow)
      c.rect(7, 4, 2, 3, bright)
      c.set(7, 4, spec)
    } else {
      c.fill(mid)
      c.rect(0, 0, 16, 3, bright)
      c.rect(0, 12, 16, 4, shadow)
      c.hline(0, 15, 16, dark)
      if (face === 'top') c.rect(3, 3, 10, 4, spec)
      else c.bevel(0, 0, 16, 16, 12, -16)
    }
  } else if (piece === 'chestplate') {
    c.fill(mid)
    c.bevel(0, 0, 16, 16, 14, -18)
    c.hline(0, 14, 16, dark)
    if (face === 'front') {
      // Collar notch & sculpted breastplate ridge
      c.rect(5, 0, 6, 2, [0, 0, 0], 0)
      c.rect(2, 3, 12, 5, bright)
      c.hline(3, 3, 10, spec)
      c.hline(2, 8, 12, shadow)
      c.vline(7, 4, 9, shadow)
      c.rect(6, 11, 4, 2, dark)
      c.rect(7, 11, 2, 2, spec)
    } else if (face === 'back') {
      c.rect(3, 2, 10, 8, shadow)
      c.hline(4, 3, 8, bright)
    }
  } else if (piece === 'pauldron') {
    c.rect(0, 0, 16, 8, mid)
    c.hline(0, 0, 16, bright)
    c.hline(0, 1, 12, spec)
    c.hline(0, 6, 16, shadow)
    c.hline(0, 7, 16, dark)
  } else if (piece === 'belt') {
    c.rect(0, 11, 16, 5, shadow)
    c.hline(0, 11, 16, dark)
    c.hline(0, 13, 16, mid)
    if (face === 'front') {
      c.rect(6, 11, 4, 4, dark)
      c.rect(7, 12, 2, 2, spec)
    }
  } else if (piece === 'leggings') {
    c.rect(0, 0, 16, 11, mid)
    c.hline(0, 0, 16, shadow)
    c.vline(2, 1, 9, bright)
    c.vline(13, 1, 9, shadow)
    c.hline(0, 9, 16, shadow)
    c.hline(0, 10, 16, dark)
    if (face === 'front') c.rect(4, 4, 8, 3, bright)
  } else {
    // boots (lower half of leg)
    c.rect(0, 9, 16, 7, mid)
    c.hline(0, 9, 16, bright)
    c.hline(0, 10, 16, spec)
    c.rect(0, 14, 16, 2, dark)
    if (face === 'front') c.rect(3, 11, 10, 2, bright)
  }

  armourTexCache.set(key, c.data)
  return c.data
}

function inflateMatrix(src: Float32Array, sx: number, sy: number, sz: number): Float32Array {
  const m = new Float32Array(src)
  for (let i = 0; i < 3; i++) {
    m[i] *= sx
    m[4 + i] *= sy
    m[8 + i] *= sz
  }
  return m
}

function transformPoint(m: Float32Array, x: number, y: number, z: number): [number, number, number] {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ]
}

function transformNormal(m: Float32Array, x: number, y: number, z: number): [number, number, number] {
  const nx = m[0] * x + m[4] * y + m[8] * z
  const ny = m[1] * x + m[5] * y + m[9] * z
  const nz = m[2] * x + m[6] * y + m[10] * z
  const len = Math.hypot(nx, ny, nz) || 1
  return [nx / len, ny / len, nz / len]
}

function rasterizeSoftBoxes(
  boxes: readonly SoftBox[],
  width: number,
  height: number,
  cam: SoftCamera,
  bg?: RGB,
): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(width * height * 4)
  if (bg) {
    for (let i = 0; i < pixels.length; i += 4) {
      pixels[i] = bg[0]
      pixels[i + 1] = bg[1]
      pixels[i + 2] = bg[2]
      pixels[i + 3] = 255
    }
  }
  const zbuf = new Float32Array(width * height)
  zbuf.fill(Infinity)

  // Camera basis
  let fx = cam.target[0] - cam.eye[0]
  let fy = cam.target[1] - cam.eye[1]
  let fz = cam.target[2] - cam.eye[2]
  const fl = Math.hypot(fx, fy, fz) || 1
  fx /= fl; fy /= fl; fz /= fl

  // Right = forward x worldUp(0,1,0)
  let rx = -fz
  let ry = 0
  let rz = fx
  const rl = Math.hypot(rx, rz) || 1
  rx /= rl; rz /= rl

  // Up = right x forward
  const ux = ry * fz - rz * fy
  const uy = rz * fx - rx * fz
  const uz = rx * fy - ry * fx

  const aspect = width / Math.max(1, height)
  const focalY = 1 / Math.tan((cam.fov * Math.PI) / 360)
  const focalX = focalY / aspect

  const project = (wx: number, wy: number, wz: number): [number, number, number] => {
    const dx = wx - cam.eye[0]
    const dy = wy - cam.eye[1]
    const dz = wz - cam.eye[2]
    const cx = dx * rx + dy * ry + dz * rz
    const cy = dx * ux + dy * uy + dz * uz
    const cz = dx * fx + dy * fy + dz * fz
    const inv = 1 / Math.max(0.05, cz)
    const sx = (cx * focalX * inv * 0.5 + 0.5) * width
    const sy = (0.5 - cy * focalY * inv * 0.5) * height
    return [sx, sy, cz]
  }

  for (let b = 0; b < boxes.length; b++) {
    const sb = boxes[b]
    const hurt = sb.hurt ?? 0
    const flashWhite = sb.flashWhite ?? 0
    for (let f = 0; f < 6; f++) {
      const spec = FACE_SPECS[f]
      const tex = sb.textures[f]
      const [nx, ny, nz] = spec.n
      const [vux, vuy, vuz] = spec.up
      // right = up x n
      const vrx = vuy * nz - vuz * ny
      const vry = vuz * nx - vux * nz
      const vrz = vux * ny - vuy * nx

      const wn = transformNormal(sb.matrix, nx, ny, nz)
      const shade = 0.78 + 0.22 * wn[1] - 0.12 * Math.abs(wn[0])

      // 4 corners: TL(0,0), BL(0,1), BR(1,1), TR(1,0)
      const corners: [number, number, number, number, number][] = [
        [0.5 * (nx - vrx + vux), 0.5 * (ny - vry + vuy), 0.5 * (nz - vrz + vuz), 0, 0],
        [0.5 * (nx - vrx - vux), 0.5 * (ny - vry - vuy), 0.5 * (nz - vrz - vuz), 0, 1],
        [0.5 * (nx + vrx - vux), 0.5 * (ny + vry - vuy), 0.5 * (nz + vrz - vuz), 1, 1],
        [0.5 * (nx + vrx + vux), 0.5 * (ny + vry + vuy), 0.5 * (nz + vrz + vuz), 1, 0],
      ]
      const proj = corners.map(([lx, ly, lz, u, v]) => {
        const [wx, wy, wz] = transformPoint(sb.matrix, lx, ly, lz)
        const [sx, sy, cz] = project(wx, wy, wz)
        return { sx, sy, cz, u, v }
      })

      const tris: [number, number, number][] = [
        [0, 1, 2],
        [0, 2, 3],
      ]
      for (const [i0, i1, i2] of tris) {
        const p0 = proj[i0]
        const p1 = proj[i1]
        const p2 = proj[i2]
        if (p0.cz <= 0.05 || p1.cz <= 0.05 || p2.cz <= 0.05) continue

        // Back-face cull in screen space (Y grows downward)
        const area = (p1.sx - p0.sx) * (p2.sy - p0.sy) - (p2.sx - p0.sx) * (p1.sy - p0.sy)
        if (area >= 0) continue

        const minX = Math.max(0, Math.floor(Math.min(p0.sx, p1.sx, p2.sx)))
        const maxX = Math.min(width - 1, Math.ceil(Math.max(p0.sx, p1.sx, p2.sx)))
        const minY = Math.max(0, Math.floor(Math.min(p0.sy, p1.sy, p2.sy)))
        const maxY = Math.min(height - 1, Math.ceil(Math.max(p0.sy, p1.sy, p2.sy)))
        const invArea = 1 / area

        const iz0 = 1 / p0.cz
        const iz1 = 1 / p1.cz
        const iz2 = 1 / p2.cz

        for (let py = minY; py <= maxY; py++) {
          const cy = py + 0.5
          for (let px = minX; px <= maxX; px++) {
            const cx = px + 0.5
            const w0 = ((p1.sx - cx) * (p2.sy - cy) - (p2.sx - cx) * (p1.sy - cy)) * invArea
            const w1 = ((p2.sx - cx) * (p0.sy - cy) - (p0.sx - cx) * (p2.sy - cy)) * invArea
            const w2 = 1 - w0 - w1
            if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue

            const invZ = w0 * iz0 + w1 * iz1 + w2 * iz2
            const z = 1 / invZ
            const idx = py * width + px
            if (z >= zbuf[idx]) continue

            const u = (w0 * p0.u * iz0 + w1 * p1.u * iz1 + w2 * p2.u * iz2) * z
            const v = (w0 * p0.v * iz0 + w1 * p1.v * iz1 + w2 * p2.v * iz2) * z
            const tx = clamp(Math.floor(u * 16), 0, 15)
            const ty = clamp(Math.floor(v * 16), 0, 15)
            const to = (ty * 16 + tx) * 4
            if (tex[to + 3] < 128) continue

            zbuf[idx] = z
            let cr = tex[to] * shade
            let cg = tex[to + 1] * shade
            let cb = tex[to + 2] * shade
            if (hurt > 0) {
              const h = hurt * 0.55
              cr = cr * (1 - h) + 242 * h
              cg = cg * (1 - h) + 46 * h
              cb = cb * (1 - h) + 38 * h
            }
            if (flashWhite > 0) {
              const fw = flashWhite * 0.85
              cr = cr * (1 - fw) + 255 * fw
              cg = cg * (1 - fw) + 255 * fw
              cb = cb * (1 - fw) + 255 * fw
            }
            const po = idx * 4
            pixels[po] = cr > 255 ? 255 : cr < 0 ? 0 : Math.round(cr)
            pixels[po + 1] = cg > 255 ? 255 : cg < 0 ? 0 : Math.round(cg)
            pixels[po + 2] = cb > 255 ? 255 : cb < 0 ? 0 : Math.round(cb)
            pixels[po + 3] = 255
          }
        }
      }
    }
  }

  return pixels
}

/**
 * Software-renders any CreatureView to an RGBA buffer.
 * Used for offline inspection sheets and headless tests.
 */
export function renderCreaturePixels(
  view: CreatureView,
  width: number,
  height: number,
  cam?: Partial<SoftCamera>,
  bg?: RGB,
): Uint8ClampedArray {
  const parts = buildCreatureParts(view, { x: 0, y: 0, z: 0 }, 0.35)
  const softBoxes: SoftBox[] = parts.map((p: PartInstance) => ({
    matrix: p.matrix,
    textures: BOX_FACES.map((face) => {
      if (p.skinKey === 'sheep:sheared:body') {
        const c = new Canvas16()
        c.fill([234, 206, 178])
        c.bevel(0, 0, 16, 16, 8, -12)
        return c.data
      }
      if (p.skinKey === 'bone_archer:bow') {
        const c = new Canvas16()
        c.fill(PAL.oak[1])
        c.bevel(0, 0, 16, 16, 10, -14)
        return c.data
      }
      return paintSkin(view.kind, p.part, face, view.coat)
    }),
    hurt: p.hurt,
    flashWhite: p.flashWhite,
  }))
  const camera: SoftCamera = {
    eye: cam?.eye ?? [1.75, 1.35, 2.15],
    target: cam?.target ?? [0, 0.65, 0],
    fov: cam?.fov ?? 40,
  }
  return rasterizeSoftBoxes(softBoxes, width, height, camera, bg)
}

/**
 * Software-renders Dominik's portrait (with optional armour overlay) into RGBA pixels.
 */
export function renderPortraitPixels(
  width: number,
  height: number,
  look: { x: number; y: number },
  armour: readonly string[],
): Uint8ClampedArray {
  const nx = normalizeLook(look.x)
  const ny = normalizeLook(look.y)
  const eq = parseArmour(armour)

  // yaw = PI faces the viewer (+Z); slight 3/4 turn plus mouse tracking
  const bodyYaw = Math.PI - 0.16 - nx * 0.24
  const headYaw = -nx * 0.62
  const headPitch = -ny * 0.44

  const view: CreatureView = {
    id: 0,
    kind: 'player',
    coat: 'default',
    baby: false,
    tame: false,
    sitting: false,
    sheared: false,
    x: 0,
    y: 0,
    z: 0,
    yaw: bodyYaw,
    headYaw,
    headPitch,
    walk: 0.2,
    speed: 0.12,
    hurt: 0,
    death: 0,
    fuse: 0,
    pose: 0,
    sky: 15,
    block: 0,
  }

  const parts = buildCreatureParts(view, { x: 0, y: 0, z: 0 }, 0)
  const softBoxes: SoftBox[] = []

  for (const p of parts) {
    softBoxes.push({
      matrix: p.matrix,
      textures: BOX_FACES.map((face) => paintSkin('player', p.part, face)),
    })

    if (p.part === 'head' && eq.helmet) {
      softBoxes.push({
        matrix: inflateMatrix(p.matrix, 1.12, 1.12, 1.12),
        textures: BOX_FACES.map((face) => paintArmourFace(eq.helmet!, 'helmet', face)),
      })
    }
    if (p.part === 'body' && eq.chestplate) {
      softBoxes.push({
        matrix: inflateMatrix(p.matrix, 1.14, 1.06, 1.24),
        textures: BOX_FACES.map((face) => paintArmourFace(eq.chestplate!, 'chestplate', face)),
      })
    }
    if ((p.part === 'arm_l' || p.part === 'arm_r') && eq.chestplate) {
      softBoxes.push({
        matrix: inflateMatrix(p.matrix, 1.16, 1.04, 1.18),
        textures: BOX_FACES.map((face) => paintArmourFace(eq.chestplate!, 'pauldron', face)),
      })
    }
    if (p.part === 'body' && eq.leggings) {
      softBoxes.push({
        matrix: inflateMatrix(p.matrix, 1.1, 1.04, 1.18),
        textures: BOX_FACES.map((face) => paintArmourFace(eq.leggings!, 'belt', face)),
      })
    }
    if ((p.part === 'leg_l' || p.part === 'leg_r') && eq.leggings) {
      softBoxes.push({
        matrix: inflateMatrix(p.matrix, 1.12, 1.04, 1.14),
        textures: BOX_FACES.map((face) => paintArmourFace(eq.leggings!, 'leggings', face)),
      })
    }
    if ((p.part === 'leg_l' || p.part === 'leg_r') && eq.boots) {
      softBoxes.push({
        matrix: inflateMatrix(p.matrix, 1.18, 1.05, 1.2),
        textures: BOX_FACES.map((face) => paintArmourFace(eq.boots!, 'boots', face)),
      })
    }
  }

  return rasterizeSoftBoxes(softBoxes, width, height, {
    eye: [0, 1.08, 3.05],
    target: [0, 0.94, 0],
    fov: 38,
  })
}

export interface PortraitCanvas {
  width: number
  height: number
  getContext(type: '2d'): {
    clearRect(x: number, y: number, w: number, h: number): void
    createImageData?: (w: number, h: number) => ImageData
    putImageData?: (data: ImageData, dx: number, dy: number) => void
    fillStyle?: string
    fillRect?: (x: number, y: number, w: number, h: number) => void
  } | null
}

/**
 * Draws the player (Dominik) onto a plain 2D canvas looking towards the mouse,
 * with equipped armour pieces painted in the colour of their material.
 */
export function drawPortrait(
  canvas: PortraitCanvas,
  look: { x: number; y: number },
  armour: string[],
): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const w = Math.max(1, Math.floor(canvas.width || 120))
  const h = Math.max(1, Math.floor(canvas.height || 160))
  ctx.clearRect(0, 0, w, h)

  const pixels = renderPortraitPixels(w, h, look, armour)
  if (ctx.createImageData && ctx.putImageData) {
    const img = ctx.createImageData(w, h)
    img.data.set(pixels)
    ctx.putImageData(img, 0, 0)
  } else if (ctx.fillRect) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4
        if (pixels[o + 3] < 128) continue
        ctx.fillStyle = `rgb(${pixels[o]},${pixels[o + 1]},${pixels[o + 2]})`
        ctx.fillRect(x, y, 1, 1)
      }
    }
  }
}
