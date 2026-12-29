import { SOLID } from './core/blocks'
import type { Reader, Vec3 } from './core/chunk'
import { raycast } from './core/ray'

export type CameraMode = 0 | 1 | 2 // 0: own eyes, 1: behind, 2: front
export const CAMERA_DISTANCE = 4

export function cameraLabel(mode: CameraMode): string {
  return mode === 1 ? 'Behind' : mode === 2 ? 'Front' : 'Own eyes'
}

export function cycleCameraMode(mode: CameraMode = 0): CameraMode {
  return ((mode + 1) % 3) as CameraMode
}

/**
 * Computes a collision-free camera position and orientation for first/third person.
 * Casts a 5-ray frustum bundle so the camera never clips inside a solid block.
 */
export function resolveCamera(
  w: Reader,
  eye: Vec3,
  yaw: number,
  pitch: number,
  mode: CameraMode,
  maxDist = CAMERA_DISTANCE,
): { pos: Vec3; yaw: number; pitch: number; distance: number } {
  if (mode === 0) return { pos: eye, yaw, pitch, distance: 0 }

  const sinY = Math.sin(yaw), cosY = Math.cos(yaw)
  const cosP = Math.cos(pitch), sinP = Math.sin(pitch)
  // Forward look direction (matches direction(yaw, pitch))
  const fx = sinY * cosP, fy = sinP, fz = -cosY * cosP
  // Camera offset ray: behind = -forward, front = +forward
  const sign = mode === 1 ? -1 : 1
  const dx = fx * sign, dy = fy * sign, dz = fz * sign

  // Camera right and up basis for corner padding probes
  const rx = cosY, rz = sinY
  const ux = -sinY * sinP, uy = cosP, uz = cosY * sinP
  const pad = 0.16
  let dist = maxDist

  for (const [sx, sy] of [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    const ox = eye.x + (rx * sx + ux * sy) * pad
    const oy = eye.y + (uy * sy) * pad
    const oz = eye.z + (rz * sx + uz * sy) * pad
    const hit = raycast(w, { x: ox, y: oy, z: oz }, { x: dx, y: dy, z: dz }, dist, false, true)
    if (hit) dist = Math.min(dist, Math.max(0.15, hit.distance - 0.22))
  }

  // Final safety pull-in if endpoint cell itself is solid
  while (dist > 0.15) {
    const px = eye.x + dx * dist
    const py = eye.y + dy * dist
    const pz = eye.z + dz * dist
    if (!SOLID[w.get(Math.floor(px), Math.floor(py), Math.floor(pz))]) break
    dist = Math.max(0.15, dist - 0.2)
  }

  return {
    pos: { x: eye.x + dx * dist, y: eye.y + dy * dist, z: eye.z + dz * dist },
    yaw: mode === 2 ? yaw + Math.PI : yaw,
    pitch: mode === 2 ? -pitch : pitch,
    distance: dist,
  }
}

/** How far the arm sits forward while it holds something, in radians. */
export const HOLD_LIFT = 0.31

/** World-space position of the player's right hand for drawing held items in third person. */
export function playerHandPose(
  feet: Vec3,
  bodyYaw: number,
  walk: number,
  speed: number,
  swing: number,
  sneaking = false,
): { pos: Vec3; yaw: number; pitch: number } {
  const phase = walk * 2.7
  const walkSwing = Math.sin(phase) * 0.68 * Math.max(0, Math.min(1, speed))
  const hitSwing = Math.sin(Math.max(0, Math.min(1, swing)) * Math.PI)
  const armRx = -walkSwing * 0.42 - hitSwing * 1.45 - HOLD_LIFT
  // Right shoulder pivot in model pixels: [-6, 22, 0], hand sits ~10 px down along arm (-Y) and slightly forward (+Z)
  const px = -6 / 16
  const py = (22 - (sneaking ? 2.2 : 0)) / 16
  const armLen = 10 / 16
  const ly = -Math.cos(armRx) * armLen
  const lz = -Math.sin(armRx) * armLen + 2 / 16
  // Model -> world: +X -> (-cos(yaw), 0, -sin(yaw)), +Z -> (sin(yaw), 0, -cos(yaw))
  const cy = Math.cos(bodyYaw), sy = Math.sin(bodyYaw)
  return {
    pos: {
      x: feet.x - cy * px + sy * lz,
      y: feet.y + py + ly,
      z: feet.z - sy * px - cy * lz,
    },
    yaw: bodyYaw,
    pitch: armRx,
  }
}
