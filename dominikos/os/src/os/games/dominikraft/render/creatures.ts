import { Canvas16, PAL, shiftRgb } from '../art/pixel'
import {
  BOX_FACES,
  COAT_VARIANTS,
  CREATURE_NAMES,
  getModel,
  paintSkin,
  type BoxFace,
  type CreatureName,
  type ModelBox,
} from '../art/skins'
import { HOLD_LIFT, playerHandPose } from '../camera'
import { SHADOW_DROP } from '../core/physics'
import { TILE } from '../core/blocks'
import { index, type Vec3 } from '../core/chunk'
import type { CreatureView } from '../creatures/types'
import { lineFragment, lineVertex } from './shaders'
import { buildProgram } from './program'
import { ARMOUR_MATERIALS, ARMOUR_PIECES, paintArmourFace, parseArmour } from './armour'

export interface CreatureCamera {
  eye: Vec3
  yaw: number
  pitch: number
  fov: number
  aspect?: number
}

type Track = (x:number,y:number,z:number)=>number|undefined
const tracks=new WeakMap<Uint32Array,Map<number,number>>()

// The first triangle has corners SW, SE, NE. Index only chunks a cart visits.
export function railHeight(a:Uint32Array,x:number,y:number,z:number) {
  let rails=tracks.get(a)
  if (!rails) {
    tracks.set(a,rails=new Map())
    for(let i=0;i<a.length;i+=12) {
      const t=a[i+1]&255
      if(t>=TILE.rail && t<=TILE.feeling_rail_on) {
        const h=Math.min(a[i]>>18&4095,a[i+4]>>18&4095)
        rails.set(index(a[i]>>4,h>>4,(a[i]>>13)-1),i)
      }
    }
  }
  const u=Math.floor(x),v=Math.floor(z)
  for(let j=Math.floor(y+.4);j>=y-1.4;j--) {
    const i=rails.get(index(u,j,v))
    if(i===undefined) continue
    const h=a[i+2]>>18&4095
    const b=(h+(1-x+u)*((a[i]>>18&4095)-h)+(1-z+v)*((a[i+4]>>18&4095)-h))/16
    if(Math.abs(b-y)<.4) return b
  }
}

// Rotate the whole model around the cart floor, including a rider looking sideways.
function lean(m:Float32Array,v:CreatureView,track:Track) {
  const seat=v.seated ? (v.kind==='player' ? .3 : .15) : 0
  const {x,z}=v,y=v.y-seat,h=track(x,y,z)
  if(h===undefined || Math.abs(h-y)>.12) return
  for(const axis of [0,2]) {
    const sample=(d:number)=>track(axis?x:x+d,h,axis?z+d:z)??h
    let r=.25, a=sample(-r), b=sample(r)
    if(a===b) continue
    // Project the quarter-block axle spacing onto the horizontal at a join.
    for(let i=0;i<5;i++) {
      r=.25/Math.hypot(1,(b-a)/(2*r))
      const left=sample(-r),right=sample(r)
      if(left===a && right===b) break
      a=left; b=right
    }
    const angle=Math.atan2(b-a,2*r),s=sin(angle),c=cos(angle)
    for(let i=0;i<12;i+=4) {
      const q=m[i+axis],t=m[i+1]
      m[i+axis]=q*c-t*s
      m[i+1]=q*s+t*c
    }
    m[12+axis]-=seat*s
    m[13]+=(a+b)/2-y+seat*(c-1)
    return
  }
}

export interface CreatureEnvironment {
  track?:Track
  day: number
  distance: number
  underwater: boolean
  time?: number
  rain?: number
  flash?: number
}

export interface PartInstance {
  part: string
  box: ModelBox
  /** Column-major 4x4 matrix from unit cube [-0.5, 0.5]^3 to world space (or local space). */
  matrix: Float32Array
  skinKey: string
  hurt: number
  flashWhite: number
  sky: number
  block: number
}

const ATLAS_COLS = 64
const ATLAS_ROWS = 48
const ATLAS_W = ATLAS_COLS * 16 // 1024
const ATLAS_H = ATLAS_ROWS * 16 // 768
const MAX_BOX_INSTANCES = 1024
const MAX_SHADOW_INSTANCES = 256
const FLOATS_PER_BOX = 28 // 16 mat4 + 4 facesA + 4 facesB/light + 4 fx
const FLOATS_PER_SHADOW = 8 // 3 pos + 1 radius + 1 alpha + 3 pad

const HEAD_PARTS = new Set([
  'head',
  'horn_r',
  'horn_l',
  'snout',
  'comb',
  'beak',
  'wattle',
  'beard',
  'ear_r',
  'ear_l',
  'mandarin',
  'mandarin_leaf',
  'hat',
])

// Oriented along local Z so when arm_r pitches -90 deg forward, the bow stands upright in the hand.
const BOW_BOX: ModelBox = {
  name: 'bow',
  x: -5.2,
  y: 9.2,
  z: -4.5,
  w: 1.4,
  h: 2.2,
  d: 9.5,
  pivot: [-4, 20, 0],
  tile: 'bone_archer:bow',
}

const { sin, cos, PI } = Math
const TWO_PI = PI * 2

// The horse's neck leans forward and its head dips by these angles; the joints sit in art/skins.ts.
const HORSE_NECK_LEAN = 0.55
const HORSE_HEAD_DIP = 0.5
const SADDLE_PARTS = new Set(['saddle', 'cantle', 'pommel', 'stirrup_r', 'stirrup_l'])
// A seated player: the thigh's underside sits on the seat, so the whole figure drops by the leg's upper half
// plus the thigh's thickness (the hip is 10 up, the thigh is 4 thick, 2 of it hangs below the hip).
export const SEAT_DROP = 8
const KNEE_UP = 3, KNEE_FORWARD = 3

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

export function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a
  while (d > PI) d -= TWO_PI
  while (d < -PI) d += TWO_PI
  return a + d * t
}

export function interpolateView(
  now: CreatureView,
  before: CreatureView | undefined,
  mix: number,
): CreatureView {
  if (!before || mix >= 1) return now
  const t = clamp(mix, 0, 1)
  if (t <= 0) return before
  return {
    ...now,
    x: lerp(before.x, now.x, t),
    y: lerp(before.y, now.y, t),
    z: lerp(before.z, now.z, t),
    yaw: lerpAngle(before.yaw, now.yaw, t),
    headYaw: lerpAngle(before.headYaw, now.headYaw, t),
    headPitch: lerp(before.headPitch, now.headPitch, t),
    walk: lerp(before.walk, now.walk, t),
    speed: lerp(before.speed, now.speed, t),
    hurt: lerp(before.hurt, now.hurt, t),
    death: lerp(before.death, now.death, t),
    fuse: lerp(before.fuse, now.fuse, t),
    pose: lerp(before.pose, now.pose, t),
    sky: lerp(before.sky, now.sky, t),
    block: lerp(before.block, now.block, t),
    above: lerp(before.above ?? 0, now.above ?? 0, t),
    ...(now.swing === undefined && before.swing === undefined ? {} : {
      // A swing that has ended (back at 0) ran on to its end, it does not wind back.
      swing: lerp(before.swing ?? 0, now.swing ? now.swing : before.swing ? 1 : 0, t),
    }),
  }
}

// Column-major 4x4 matrix helpers (zero allocations on hot path when writing into target)
function mulMat4(a: Float32Array, b: Float32Array, out: Float32Array): void {
  for (let col = 0; col < 4; col++) {
    const b0 = b[col * 4]
    const b1 = b[col * 4 + 1]
    const b2 = b[col * 4 + 2]
    const b3 = b[col * 4 + 3]
    out[col * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3
    out[col * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3
    out[col * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3
    out[col * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3
  }
}

function makePartLocalMatrix(
  box: ModelBox,
  rx: number,
  ry: number,
  rz: number,
  sx: number,
  sy: number,
  sz: number,
  ox: number,
  oy: number,
  oz: number,
  pivotScale: number,
  out: Float32Array,
): void {
  // Center relative to pivot, scaled by pivotScale (for baby big heads)
  const px = box.pivot[0]
  const py = box.pivot[1]
  const pz = box.pivot[2]
  const dx = (box.x + box.w * 0.5 - px) * pivotScale
  const dy = (box.y + box.h * 0.5 - py) * pivotScale
  const dz = (box.z + box.d * 0.5 - pz) * pivotScale
  const bw = box.w * sx * pivotScale
  const bh = box.h * sy * pivotScale
  const bd = box.d * sz * pivotScale

  // Rotation R = Ry(ry) * Rx(rx) * Rz(rz)
  // Note: Ry turns +Z toward -X (matching positive headYaw turning creature's right)
  const cx = cos(rx), sxr = sin(rx)
  const cy = cos(ry), syr = sin(ry)
  const cz = cos(rz), szr = sin(rz)

  // Rx(rx) * Rz(rz):
  // [ cz, -sz, 0 ] -> apply Rx:
  // row0: [ cz,       -sz,        0  ]
  // row1: [ cx*sz,     cx*cz,    -sx ]
  // row2: [ sx*sz,     sx*cz,     cx ]
  const a00 = cz, a01 = -szr, a02 = 0
  const a10 = cx * szr, a11 = cx * cz, a12 = -sxr
  const a20 = sxr * szr, a21 = sxr * cz, a22 = cx

  // Ry(ry) on left: x' = x*cy - z*sy, y' = y, z' = x*sy + z*cy
  const r00 = cy * a00 - syr * a20
  const r01 = cy * a01 - syr * a21
  const r02 = cy * a02 - syr * a22
  const r10 = a10
  const r11 = a11
  const r12 = a12
  const r20 = syr * a00 + cy * a20
  const r21 = syr * a01 + cy * a21
  const r22 = syr * a02 + cy * a22

  // Column-major matrix M = T(pivot + offset) * R * T(d) * S(bw, bh, bd)
  out[0] = r00 * bw
  out[1] = r10 * bw
  out[2] = r20 * bw
  out[3] = 0

  out[4] = r01 * bh
  out[5] = r11 * bh
  out[6] = r21 * bh
  out[7] = 0

  out[8] = r02 * bd
  out[9] = r12 * bd
  out[10] = r22 * bd
  out[11] = 0

  out[12] = px + ox + r00 * dx + r01 * dy + r02 * dz
  out[13] = py + oy + r10 * dx + r11 * dy + r12 * dz
  out[14] = pz + oz + r20 * dx + r21 * dy + r22 * dz
  out[15] = 1
}

const LYING_LIFT = 0.2 // blocks, so the thickness of the body rests on the bed

/** 0 to 1 of `pose` into the angle a sleeping person lies at: onto the back, face up. */
export function lyingAngle(pose: number): number {
  const t = clamp(pose, 0, 1)
  return -(1 - (1 - t) * (1 - t)) * (PI * 0.5)
}

function makeCreatureWorldMatrix(
  view: CreatureView,
  originX: number,
  originY: number,
  originZ: number,
  out: Float32Array,
): void {
  const baseScale = (view.mini ? 0.34 : view.baby ? 0.5 : 1) / 16
  let sx = baseScale
  let sy = baseScale
  let sz = baseScale

  // Fizzler swells and pulses as its fuse burns
  if (view.kind === 'fizzler' && view.fuse > 0) {
    const pulse = sin(view.fuse * 26) * 0.06 * view.fuse
    const swell = 1 + view.fuse * 0.34 + pulse
    const squash = 1 - view.fuse * 0.1 + pulse * 0.5
    sx *= swell
    sz *= swell
    sy *= squash
  }

  // Death tip-over around Z (smooth ease-out to 90 degrees onto side)
  const d = clamp(view.death, 0, 1)
  const tip = (1 - (1 - d) * (1 - d)) * (PI * 0.5)
  const ct = cos(tip)
  const st = sin(tip)

  // World yaw matrix maps model +Z -> (sin(yaw), 0, -cos(yaw)), model +X -> (-cos(yaw), 0, -sin(yaw))
  const cy = cos(view.yaw)
  const syw = sin(view.yaw)

  // Combine Y-yaw * Z-tip * S(sx, sy, sz)
  // After Z-tip * S:
  // col0 = (ct*sx, st*sx, 0)
  // col1 = (-st*sy, ct*sy, 0)
  // col2 = (0, 0, sz)
  const c0x = ct * sx, c0y = st * sx
  const c1x = -st * sy, c1y = ct * sy

  // Asleep: a person tips onto the back, around the sideways axis, and the feet stay put.
  const lay = view.kind === 'player' ? lyingAngle(view.pose) : 0
  const cl = cos(lay)
  const sl = sin(lay)
  // Local columns after the tilt: y turns forward, z turns down.
  const c0y2 = c0y * cl
  const c0z2 = c0y * sl
  const c1y2 = c1y * cl
  const c1z2 = c1y * sl
  const c2y2 = -sz * sl
  const c2z2 = sz * cl

  out[0] = -cy * c0x + syw * c0z2
  out[1] = c0y2
  out[2] = -syw * c0x - cy * c0z2
  out[3] = 0

  out[4] = -cy * c1x + syw * c1z2
  out[5] = c1y2
  out[6] = -syw * c1x - cy * c1z2
  out[7] = 0

  out[8] = syw * c2z2
  out[9] = c2y2
  out[10] = -cy * c2z2
  out[11] = 0

  // Slight lift when tipped so body rests on ground instead of clipping halfway down
  out[12] = originX
  out[13] = originY + d * 0.16 + (lay ? LYING_LIFT * -sin(lay) : 0)
  out[14] = originZ
  out[15] = 1
}

const tmpWorld = new Float32Array(16)
const tmpPart = new Float32Array(16)

/**
 * Computes articulated 3D box transforms for a single creature view.
 * Shared by both the WebGL2 renderer and 2D software renderers (portrait & preview sheets).
 */
export function buildCreatureParts(
  view: CreatureView,
  relOrigin: Vec3 = { x: view.x, y: view.y, z: view.z },
  time = 0,
  track?:Track,
): PartInstance[] {
  const kind = view.kind
  const baseBoxes = getModel(kind)
  const boxes = kind === 'bone_archer' ? [...baseBoxes, BOW_BOX] : baseBoxes
  const coat = view.coat || COAT_VARIANTS[kind]?.[0] || 'default'

  const walk = view.walk
  const asleep = kind === 'player' && view.pose > 0.01
  const seated = kind === 'player' && !!view.seated && !asleep
  const spd = asleep ? 0 : clamp(view.speed, 0, 1)
  const phase = walk * 2.7
  const swing = sin(phase) * 0.68 * spd
  const sitting = view.sitting && (kind === 'dog' || kind === 'cat')
  const grazing = kind === 'sheep' && view.pose > 0.01
  const rooting = kind === 'pig' && view.pose > 0.01
  const ramming = kind === 'goat' && view.pose > 0.01
  const bathing = kind === 'capybara' && view.pose > 0.01

  let flashWhite = 0
  if (kind === 'fizzler' && view.fuse > 0) {
    const wave = sin(view.fuse * (14 + view.fuse * 28))
    flashWhite = wave > 0 ? clamp(0.45 + view.fuse * 0.55, 0, 1) : 0
  }

  makeCreatureWorldMatrix(view, relOrigin.x, relOrigin.y, relOrigin.z, tmpWorld)
  if (track && (view.seated || kind==='cart' || kind==='chest_cart')) lean(tmpWorld,view,track)
  const out: PartInstance[] = []

  for (let i = 0; i < boxes.length; i++) {
    const box = boxes[i]
    const name = box.name

    // Hide dog collar until tamed
    if (kind === 'dog' && name === 'collar' && !view.tame) continue
    if (kind === 'horse' && SADDLE_PARTS.has(name) && !view.saddle) continue
    // Seated: thighs and shins stand in for the straight legs
    if (kind === 'player' && (name === 'leg_r' || name === 'leg_l' ? seated : !seated && (name.startsWith('thigh_') || name.startsWith('shin_')))) continue

    let rx = 0
    let ry = 0
    let rz = 0
    let sx = 1
    let sy = 1
    let sz = 1
    let ox = 0
    let oy = 0
    let oz = 0
    let pivotScale = 1

    const isHead = HEAD_PARTS.has(name)
    if (isHead) {
      ry = view.headYaw
      rx = -view.headPitch
      if (view.baby) pivotScale = 1.5
    }

    // Subtle body bob while walking
    const bobY = !sitting && !bathing && !HULLS[kind] ? Math.abs(cos(phase)) * 0.45 * spd : 0

    // Sitting pose for dog & cat (chest upright, haunches lowered onto ground, tail resting low)
    if (sitting) {
      if (name === 'body') {
        rx = -0.52
        oy = -2.0
        oz = -1.2
      } else if (name === 'leg_br' || name === 'leg_bl') {
        rx = -1.42
        oy = -4.2
        oz = 0.8
      } else if (name === 'leg_fr' || name === 'leg_fl') {
        rx = -0.1
        oy = 0
        oz = 0.2
      } else if (name === 'tail') {
        rx = -0.25
        ry = sin(time * 3.5 + view.id) * (view.tame ? 0.35 : 0.12)
        oy = -5.6
        oz = -0.2
      } else if (isHead || name === 'collar') {
        oy = 0.4
        oz = -0.2
      }
    } else if (bathing) {
      // Capybara lounging calmly in water up to its chin
      oy = -2.5
      if (name.startsWith('leg_')) {
        rx = 0.45
        oy = -1.5
      } else if (isHead) {
        oy = -1.4
        rx -= 0.14
      }
    } else {
      oy += bobY

      // Quadruped diagonal gait
      if (name === 'leg_fr' || name === 'leg_bl') {
        rx = swing
      } else if (name === 'leg_fl' || name === 'leg_br') {
        rx = -swing
      } else if (name === 'leg_r') {
        rx = swing * 1.05
      } else if (name === 'leg_l') {
        rx = -swing * 1.05
      }

      // Spider 8 legs: fanned outward and tilted downward with alternating tetrapod scuttle
      if (kind === 'cave_spider' && name.startsWith('leg_')) {
        const isRight = name[4] === 'r'
        const idx = Number(name[5]) || 0 // 0 (front) .. 3 (back)
        const fan = [0.58, 0.2, -0.2, -0.58][idx] ?? 0
        const alt = (idx + (isRight ? 0 : 1)) % 2 === 0 ? 1 : -1
        const stride = sin(phase * 1.5) * 0.36 * spd * alt
        const lift = Math.max(0, cos(phase * 1.5) * alt) * 0.22 * spd
        ry = (isRight ? -fan : fan) + stride
        rz = isRight ? 0.42 - lift : -0.42 + lift
      }

      // Biped arms
      if (kind === 'player') {
        if (view.sneaking && !asleep) {
          if (name === 'body') { rx = 0.35; oy -= 1.8 }
          else if (isHead) oy -= 2.4
          else if (name === 'arm_r' || name === 'arm_l') oy -= 1.8
        }
        const hitSwing = view.swing && !asleep ? sin(clamp(view.swing, 0, 1) * PI) : 0
        if (name === 'arm_r') {
          rx = (view.holding && !asleep ? -swing * 0.42 - HOLD_LIFT : -swing * 0.85) - hitSwing * 1.45
          ry = -hitSwing * 0.32
        } else if (name === 'arm_l') {
          rx = swing * 0.85
        }
      } else if (kind === 'villager') {
        if (name === 'arm_r') rx = -swing * 0.72
        else if (name === 'arm_l') rx = swing * 0.72
      } else if (kind === 'shambler') {
        const sway = sin(time * 2.4 + view.id) * 0.08
        if (name === 'arm_r') {
          rx = -1.42 + sway + swing * 0.15
          rz = -0.08
        } else if (name === 'arm_l') {
          rx = -1.42 - sway - swing * 0.15
          rz = 0.08
        }
      } else if (kind === 'bone_archer') {
        const draw = view.pose
        if (name === 'arm_r' || name === 'bow') {
          rx = -1.25 - draw * 0.25 - view.headPitch * 0.65
          ry = view.headYaw * 0.5 - 0.12
        } else if (name === 'arm_l') {
          rx = -0.9 - draw * 0.58 - view.headPitch * 0.65
          ry = view.headYaw * 0.5 + 0.38
        }
      }

      // Chicken wings
      if (kind === 'chicken') {
        const flap = view.pose * 1.15 + spd * 0.16 * Math.abs(sin(phase))
        if (name === 'wing_r') rz = -0.08 - flap
        else if (name === 'wing_l') rz = 0.08 + flap
      }

      // Tail wagging / swaying
      if (name === 'tail') {
        const wagFreq = kind === 'dog' && view.tame ? 9.5 : 3.2
        const wagAmp = kind === 'dog' ? (view.tame ? 0.45 : 0.22) : 0.28
        rx = kind === 'dog' ? (view.tame ? 0.68 : 0.35) : 0.52 + sin(walk * 1.4) * 0.12
        ry = sin(time * wagFreq + walk * 2.0 + view.id) * wagAmp
      }

      // Goat scarf tail flutter
      if (kind === 'goat' && name === 'scarf_tail') {
        rx = 0.15 + spd * 0.38 + sin(phase * 2) * 0.12
      }
    }

    if (seated) {
      oy -= SEAT_DROP
      if (name.startsWith('thigh_')) rx = -PI / 2
      else if (name.startsWith('shin_')) { oy += KNEE_UP; oz += KNEE_FORWARD }
    }
    if (kind === 'horse') {
      if (name === 'neck' || name === 'mane') rx = HORSE_NECK_LEAN
      else if (isHead) rx += HORSE_HEAD_DIP
      else if (name === 'tail') rx = 0.2 + spd * 0.2
    }

    // Tame dog red-and-gold collar sits proudly around the neck
    if (kind === 'dog' && name === 'collar') {
      sx = 1.09
      sy = 1.25
      sz = 1.25
      oy -= 0.4
    }

    // Species special poses
    if (grazing && isHead) {
      oy -= view.pose * 3.8
      oz += view.pose * 1.1
      rx += view.pose * 0.68 + sin(time * 10 + view.id) * 0.1 * view.pose
    }
    if (rooting && isHead) {
      oy -= view.pose * 2.2
      rx += view.pose * 0.52
    }
    if (ramming && isHead) {
      oy -= view.pose * 1.6
      rx += view.pose * 0.58
    }

    // Sheared sheep has a trimmer wool-less body
    let skinKey = `${kind}:${coat}:${name}`
    if (kind === 'sheep' && view.sheared && name === 'body') {
      sx = 0.84
      sy = 0.84
      sz = 0.92
      skinKey = 'sheep:sheared:body'
    } else if (name === 'bow') {
      skinKey = 'bone_archer:bow'
    }

    makePartLocalMatrix(box, rx, ry, rz, sx, sy, sz, ox, oy, oz, pivotScale, tmpPart)
    const mat = new Float32Array(16)
    mulMat4(tmpWorld, tmpPart, mat)
    out.push({
      part: name,
      box,
      matrix: mat,
      skinKey,
      hurt: view.hurt,
      flashWhite,
      sky: view.sky,
      block: view.block,
    })

    if (kind === 'player' && view.armour?.length) {
      const eq = parseArmour(view.armour)
      const addLayer = (piece: string, matName: string, isx: number, isy: number, isz: number) => {
        const lm = new Float32Array(mat)
        for (let k = 0; k < 3; k++) {
          lm[k] *= isx
          lm[4 + k] *= isy
          lm[8 + k] *= isz
        }
        out.push({
          part: name,
          box,
          matrix: lm,
          skinKey: `armour:${matName}:${piece}`,
          hurt: view.hurt,
          flashWhite,
          sky: view.sky,
          block: view.block,
        })
      }
      if (name === 'head' && eq.helmet) addLayer('helmet', eq.helmet, 1.12, 1.12, 1.12)
      if (name === 'body' && eq.chestplate) addLayer('chestplate', eq.chestplate, 1.14, 1.06, 1.24)
      if ((name === 'arm_l' || name === 'arm_r') && eq.chestplate) addLayer('pauldron', eq.chestplate, 1.16, 1.04, 1.18)
      if (name === 'body' && eq.leggings) addLayer('belt', eq.leggings, 1.1, 1.04, 1.18)
      if ((name === 'leg_l' || name === 'leg_r') && eq.leggings) addLayer('leggings', eq.leggings, 1.12, 1.04, 1.14)
      if ((name === 'leg_l' || name === 'leg_r') && eq.boots) addLayer('boots', eq.boots, 1.18, 1.05, 1.2)
    }
  }

  return out
}

// ---------------------------------------------------------------------------
// Single 2D Skin Atlas Builder (1024x768 = 64x48 tiles of 16x16)
// ---------------------------------------------------------------------------

function hashTileBytes(data: Uint8ClampedArray): number {
  let h = 2166136261 >>> 0
  for (let i = 0; i < data.length; i += 4) {
    h ^= data[i] | (data[i + 1] << 8) | (data[i + 2] << 16)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h >>> 0
}

function paintShearedSheepBody(face: BoxFace): Uint8ClampedArray {
  const c = new Canvas16()
  const skin = [234, 206, 178] as const
  const shade = shiftRgb(skin, -16)
  c.fill(skin)
  c.softNoise(face.charCodeAt(0) * 97 + 13, 8)
  c.bevel(0, 0, 16, 16, 8, -12)
  if (face === 'bottom') c.rect(3, 3, 10, 10, shade)
  return c.data
}

function paintBowBox(face: BoxFace): Uint8ClampedArray {
  const c = new Canvas16()
  c.fill(PAL.oak[1])
  c.rect(0, 0, 16, 4, PAL.oak[2])
  c.rect(0, 11, 16, 5, PAL.oakBark[0])
  if (face === 'left' || face === 'right') {
    c.hline(1, 13, 14, [232, 228, 218])
  }
  c.bevel(0, 0, 16, 16, 10, -14)
  return c.data
}

export interface SkinAtlasData {
  width: number
  height: number
  pixels: Uint8Array
  tileCount: number
  /** Maps "kind:coat:part" -> 6 tile indices [front, back, left, right, top, bottom] */
  lookup: Map<string, [number, number, number, number, number, number]>
}

let cachedAtlas: SkinAtlasData | null = null

export function buildSkinAtlas(): SkinAtlasData {
  if (cachedAtlas) return cachedAtlas

  const pixels = new Uint8Array(ATLAS_W * ATLAS_H * 4)
  const lookup = new Map<string, [number, number, number, number, number, number]>()
  const dedupe = new Map<string, number>()
  let nextSlot = 0

  const addTile = (rgba: Uint8ClampedArray): number => {
    const h = hashTileBytes(rgba)
    const sig = `${h}:${rgba[0]},${rgba[64]},${rgba[512]},${rgba[960]}`
    const existing = dedupe.get(sig)
    if (existing !== undefined) {
      // Confirm exact match on collision
      const col = existing & (ATLAS_COLS - 1)
      const row = existing >> 6
      let same = true
      for (let y = 0; y < 16 && same; y++) {
        const dstOff = ((row * 16 + y) * ATLAS_W + col * 16) * 4
        const srcOff = y * 64
        for (let k = 0; k < 64; k++) {
          if (pixels[dstOff + k] !== rgba[srcOff + k]) {
            same = false
            break
          }
        }
      }
      if (same) return existing
    }

    const slot = nextSlot++
    if (slot >= ATLAS_COLS * ATLAS_ROWS) {
      throw new Error(`Creature skin atlas overflow (${slot})`)
    }
    const col = slot & (ATLAS_COLS - 1)
    const row = slot >> 6
    for (let y = 0; y < 16; y++) {
      const dstOff = ((row * 16 + y) * ATLAS_W + col * 16) * 4
      const srcOff = y * 64
      pixels.set(rgba.subarray(srcOff, srcOff + 64), dstOff)
    }
    if (existing === undefined) dedupe.set(sig, slot)
    return slot
  }

  for (const kind of CREATURE_NAMES) {
    const variants = COAT_VARIANTS[kind] ?? ['default']
    const model = getModel(kind)
    for (const coat of variants) {
      for (const part of model) {
        const indices: number[] = []
        for (const face of BOX_FACES) {
          indices.push(addTile(paintSkin(kind, part.name, face, coat)))
        }
        lookup.set(
          `${kind}:${coat}:${part.name}`,
          indices as [number, number, number, number, number, number],
        )
      }
    }
  }

  // Extra sheared sheep body & bone archer bow
  lookup.set(
    'sheep:sheared:body',
    BOX_FACES.map((f) => addTile(paintShearedSheepBody(f))) as [number, number, number, number, number, number],
  )
  lookup.set(
    'bone_archer:bow',
    BOX_FACES.map((f) => addTile(paintBowBox(f))) as [number, number, number, number, number, number],
  )
  for (const mat of ARMOUR_MATERIALS) {
    for (const piece of ARMOUR_PIECES) {
      lookup.set(
        `armour:${mat}:${piece}`,
        BOX_FACES.map((f) => addTile(paintArmourFace(mat, piece, f))) as [number, number, number, number, number, number],
      )
    }
  }

  cachedAtlas = { width: ATLAS_W, height: ATLAS_H, pixels, tileCount: nextSlot, lookup }
  return cachedAtlas
}

// ---------------------------------------------------------------------------
// Unit Cube Geometry (6 faces * 6 vertices = 36 verts, CCW outward)
// Face order matches BOX_FACES: 0=front(+Z), 1=back(-Z), 2=left(+X), 3=right(-X), 4=top(+Y), 5=bottom(-Y)
// ---------------------------------------------------------------------------

function buildUnitCubeVerts(): Float32Array {
  // Per vertex: pos(3), normal(3), uv(2), faceId(1) = 9 floats
  const specs: { n: [number, number, number]; up: [number, number, number]; face: number }[] = [
    { n: [0, 0, 1], up: [0, 1, 0], face: 0 }, // front (+Z)
    { n: [0, 0, -1], up: [0, 1, 0], face: 1 }, // back (-Z)
    { n: [1, 0, 0], up: [0, 1, 0], face: 2 }, // left (+X)
    { n: [-1, 0, 0], up: [0, 1, 0], face: 3 }, // right (-X)
    { n: [0, 1, 0], up: [0, 0, -1], face: 4 }, // top (+Y)
    { n: [0, -1, 0], up: [0, 0, 1], face: 5 }, // bottom (-Y)
  ]
  const out = new Float32Array(36 * 9)
  let o = 0
  const tris = [0, 1, 2, 0, 2, 3]
  for (const s of specs) {
    const [nx, ny, nz] = s.n
    const [ux, uy, uz] = s.up
    // right = up x n
    const rx = uy * nz - uz * ny
    const ry = uz * nx - ux * nz
    const rz = ux * ny - uy * nx
    const corners: [number, number, number, number, number][] = [
      [0.5 * (nx - rx + ux), 0.5 * (ny - ry + uy), 0.5 * (nz - rz + uz), 0, 0], // top-left
      [0.5 * (nx - rx - ux), 0.5 * (ny - ry - uy), 0.5 * (nz - rz - uz), 0, 1], // bottom-left
      [0.5 * (nx + rx - ux), 0.5 * (ny + ry - uy), 0.5 * (nz + rz - uz), 1, 1], // bottom-right
      [0.5 * (nx + rx + ux), 0.5 * (ny + ry + uy), 0.5 * (nz + rz + uz), 1, 0], // top-right
    ]
    for (const ci of tris) {
      const c = corners[ci]
      out[o++] = c[0]
      out[o++] = c[1]
      out[o++] = c[2]
      out[o++] = nx
      out[o++] = ny
      out[o++] = nz
      out[o++] = c[3]
      out[o++] = c[4]
      out[o++] = s.face
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// WebGL2 Shaders (matching render/shaders.ts camera, projection, light & fog)
// ---------------------------------------------------------------------------

const CREATURE_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNorm;
layout(location=2) in vec2 aUv;
layout(location=3) in float aFace;
layout(location=4) in vec4 iCol0;
layout(location=5) in vec4 iCol1;
layout(location=6) in vec4 iCol2;
layout(location=7) in vec4 iCol3;
layout(location=8) in vec4 iFacesA;
layout(location=9) in vec4 iFacesB;
layout(location=10) in vec4 iFx;

uniform mat3 camera;
uniform vec2 lens;
uniform float daylight, dusk, rain, flash;

out vec3 vRel;
out vec2 vUv;
out vec3 vLight;
out vec2 vFx;
flat out int vTile;

void main() {
  mat4 model = mat4(iCol0, iCol1, iCol2, iCol3);
  vec4 rel4 = model * vec4(aPos, 1.0);
  vRel = rel4.xyz;
  vUv = aUv;

  vec3 wn = normalize(mat3(model) * aNorm);
  float shade = 0.78 + 0.22 * wn.y - 0.12 * abs(wn.x);
  float sky = iFacesB.z;
  float torch = iFacesB.w;
  vec3 sun = mix(vec3(0.34, 0.41, 0.60), vec3(1.0, 0.99, 0.96), daylight);
  sun += dusk * vec3(0.20, 0.025, -0.09);
  sun *= 1.0 - rain * 0.38;
  sun += vec3(0.32, 0.36, 0.46) * flash;
  vLight = shade * max(vec3(0.065, 0.065, 0.09) + sun * sky * sky * 0.95, vec3(1.23, 0.86, 0.49) * torch * torch);

  int fi = int(aFace + 0.5);
  float tf = fi == 0 ? iFacesA.x : fi == 1 ? iFacesA.y : fi == 2 ? iFacesA.z : fi == 3 ? iFacesA.w : fi == 4 ? iFacesB.x : iFacesB.y;
  vTile = int(tf + 0.5);
  vFx = iFx.xy;

  vec3 view = transpose(camera) * vRel;
  gl_Position = vec4(view.xy * lens, -view.z - 0.08, -view.z);
}
`

const CREATURE_FS = `#version 300 es
precision highp float;
uniform sampler2D skinAtlas;
uniform vec3 sunDir;
uniform float daylight, dusk, reach, rain, flash;
uniform bool submerged;

in vec3 vRel;
in vec2 vUv;
in vec3 vLight;
in vec2 vFx;
flat in int vTile;
out vec4 color;

vec3 skyColor(vec3 ray) {
  if (submerged) return vec3(0.035, 0.21, 0.41) * (0.55 + 0.45 * daylight);
  vec3 horizon = mix(vec3(0.095, 0.13, 0.245), vec3(0.76, 0.88, 0.98), daylight);
  float glow = dusk * (1.0 - rain) * (0.36 + 0.64 * abs(dot(ray, sunDir)));
  horizon = mix(horizon, vec3(1.0, 0.565, 0.344), glow);
  vec3 zenith = mix(vec3(0.022, 0.035, 0.115), vec3(0.18, 0.48, 0.86), daylight);
  float h = smoothstep(-0.075, 0.79, ray.y);
  vec3 base = mix(horizon, zenith, mix(h, floor(h * 16.0) / 16.0, dusk * 0.56));
  vec3 storm = mix(mix(vec3(0.06, 0.07, 0.11), vec3(0.34, 0.38, 0.44), daylight),
                   mix(vec3(0.03, 0.035, 0.06), vec3(0.20, 0.24, 0.30), daylight), h);
  return mix(base, storm, rain * 0.85) + vec3(0.42, 0.46, 0.55) * flash;
}

void main() {
  int col = vTile & 63;
  int row = vTile >> 6;
  vec2 clamped = clamp(vUv, vec2(0.002), vec2(0.998));
  vec2 atlasUv = (vec2(float(col), float(row)) + clamped) / vec2(${ATLAS_COLS}.0, ${ATLAS_ROWS}.0);
  vec4 texel = texture(skinAtlas, atlasUv);
  if (texel.a < 0.5) discard;
  vec3 lit = texel.rgb * vLight;
  lit = mix(lit, vec3(0.95, 0.18, 0.15), vFx.x * 0.55);
  lit = mix(lit, vec3(1.0, 1.0, 1.0), vFx.y * 0.85);
  float fog = smoothstep(reach * (submerged ? 0.06 : 0.53), reach, length(vRel));
  color = vec4(mix(lit, skyColor(normalize(vRel)), fog), 1.0);
}
`

const SHADOW_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 iPosRad;
layout(location=2) in vec4 iAlpha;

uniform mat3 camera;
uniform vec2 lens;

out vec2 vLocal;
out vec3 vRel;
out float vAlpha;

void main() {
  vLocal = aCorner;
  vAlpha = iAlpha.x;
  vRel = iPosRad.xyz + vec3(aCorner.x * iPosRad.w, 0.0, aCorner.y * iPosRad.w);
  vec3 view = transpose(camera) * vRel;
  gl_Position = vec4(view.xy * lens, -view.z - 0.08, -view.z);
}
`

const SHADOW_FS = `#version 300 es
precision highp float;
uniform float reach;
uniform bool submerged;

in vec2 vLocal;
in vec3 vRel;
in float vAlpha;
out vec4 color;

void main() {
  float r2 = dot(vLocal, vLocal);
  if (r2 >= 1.0) discard;
  float soft = smoothstep(1.0, 0.12, r2);
  float fog = smoothstep(reach * (submerged ? 0.06 : 0.53), reach, length(vRel));
  color = vec4(0.04, 0.05, 0.08, soft * vAlpha * (1.0 - fog));
}
`

function shadowRadiusFor(kind: CreatureName, baby: boolean): number {
  const base: Record<CreatureName, number> = {
    player: 0.45,
    cow: 0.65,
    pig: 0.55,
    sheep: 0.62,
    chicken: 0.34,
    goat: 0.55,
    capybara: 0.6,
    cat: 0.4,
    dog: 0.46,
    shambler: 0.46,
    bone_archer: 0.42,
    cave_spider: 0.72,
    fizzler: 0.48,
    villager: 0.45,
    boat: 0.8,
    cart: 0.62,
    chest_cart: 0.62,
    horse: 0.72,
  }
  return (base[kind] ?? 0.5) * (baby ? 0.55 : 1)
}

/** The boat's floor made as tall as its sides: the floor is 2 of 6 pixels, the box grows upwards only. */
const HULL = 3
/** Hulls that keep water out, with how many floor heights the lid grows to (the tub's floor is 2 of 10 units from its wheels up). */
export const HULLS: Partial<Record<CreatureName, number>> = { boat: HULL, cart: 4, chest_cart: 4 }
export function lidOf(floor: Float32Array, hull = HULL): Float32Array {
  for (let k = 4; k < 7; k++) {
    floor[k + 8] += floor[k] * (hull - 1) / 2
    floor[k] *= hull
  }
  return floor
}

export class CreatureRenderer {
  private gl: WebGL2RenderingContext
  private boxProg!: WebGLProgram
  private shadowProg!: WebGLProgram
  private atlasTex!: WebGLTexture
  private boxVao!: WebGLVertexArrayObject
  private cubeVbo!: WebGLBuffer
  private boxInstVbo!: WebGLBuffer
  private shadowVao!: WebGLVertexArrayObject
  private quadVbo!: WebGLBuffer
  private shadowInstVbo!: WebGLBuffer
  private boxUniforms: Record<string, WebGLUniformLocation | null> = {}
  private shadowUniforms: Record<string, WebGLUniformLocation | null> = {}
  private atlas: SkinAtlasData
  private boxData = new Float32Array(MAX_BOX_INSTANCES * FLOATS_PER_BOX)
  private shadowData = new Float32Array(MAX_SHADOW_INSTANCES * FLOATS_PER_SHADOW)
  private prevMap = new Map<number, CreatureView>()
  private disposed = false

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl
    this.atlas = buildSkinAtlas()
    this.init(gl)
  }

  private init(gl: WebGL2RenderingContext): void {
    this.gl = gl
    this.disposed = false

    // 1. Programs & uniforms
    this.boxProg = buildProgram(gl, CREATURE_VS, CREATURE_FS)
    for (const name of ['camera', 'lens', 'sunDir', 'daylight', 'dusk', 'reach', 'rain', 'flash', 'submerged', 'skinAtlas']) {
      this.boxUniforms[name] = gl.getUniformLocation(this.boxProg, name)
    }
    this.shadowProg = buildProgram(gl, SHADOW_VS, SHADOW_FS)
    for (const name of ['camera', 'lens', 'reach', 'submerged']) {
      this.shadowUniforms[name] = gl.getUniformLocation(this.shadowProg, name)
    }

    // 2. Single skin atlas texture (1024x768 RGBA8, crisp NEAREST pixel look)
    this.atlasTex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex)
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      this.atlas.width,
      this.atlas.height,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      this.atlas.pixels,
    )
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.bindTexture(gl.TEXTURE_2D, null)

    // 3. Instanced box VAO
    this.boxVao = gl.createVertexArray()!
    gl.bindVertexArray(this.boxVao)
    this.cubeVbo = gl.createBuffer()!
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cubeVbo)
    gl.bufferData(gl.ARRAY_BUFFER, buildUnitCubeVerts(), gl.STATIC_DRAW)
    const vStride = 9 * 4
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, vStride, 0)
    gl.enableVertexAttribArray(1)
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, vStride, 12)
    gl.enableVertexAttribArray(2)
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, vStride, 24)
    gl.enableVertexAttribArray(3)
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, vStride, 32)

    this.boxInstVbo = gl.createBuffer()!
    gl.bindBuffer(gl.ARRAY_BUFFER, this.boxInstVbo)
    gl.bufferData(gl.ARRAY_BUFFER, this.boxData.byteLength, gl.DYNAMIC_DRAW)
    const iStride = FLOATS_PER_BOX * 4
    for (let k = 0; k < 7; k++) {
      const loc = 4 + k
      gl.enableVertexAttribArray(loc)
      gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, iStride, k * 16)
      gl.vertexAttribDivisor(loc, 1)
    }

    // 4. Instanced shadow quad VAO
    this.shadowVao = gl.createVertexArray()!
    gl.bindVertexArray(this.shadowVao)
    this.quadVbo = gl.createBuffer()!
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadVbo)
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]),
      gl.STATIC_DRAW,
    )
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0)

    this.shadowInstVbo = gl.createBuffer()!
    gl.bindBuffer(gl.ARRAY_BUFFER, this.shadowInstVbo)
    gl.bufferData(gl.ARRAY_BUFFER, this.shadowData.byteLength, gl.DYNAMIC_DRAW)
    const sStride = FLOATS_PER_SHADOW * 4
    gl.enableVertexAttribArray(1)
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, sStride, 0)
    gl.vertexAttribDivisor(1, 1)
    gl.enableVertexAttribArray(2)
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, sStride, 16)
    gl.vertexAttribDivisor(2, 1)

    gl.bindVertexArray(null)
  }

  restore(gl: WebGL2RenderingContext): void {
    this.init(gl)
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    const gl = this.gl
    gl.deleteBuffer(this.cubeVbo)
    gl.deleteBuffer(this.boxInstVbo)
    gl.deleteVertexArray(this.boxVao)
    gl.deleteBuffer(this.quadVbo)
    gl.deleteBuffer(this.shadowInstVbo)
    gl.deleteVertexArray(this.shadowVao)
    gl.deleteTexture(this.atlasTex)
    gl.deleteProgram(this.boxProg)
    gl.deleteProgram(this.shadowProg)
  }

  draw(
    now: CreatureView[],
    before: CreatureView[] | undefined,
    mix: number,
    camera: CreatureCamera,
    environment: CreatureEnvironment,
  ): void {
    if (this.disposed || now.length === 0) return
    const gl = this.gl

    this.prevMap.clear()
    if (before) {
      for (let i = 0; i < before.length; i++) {
        this.prevMap.set(before[i].id, before[i])
      }
    }

    const { eye, yaw, pitch, fov } = camera
    const aspect =
      camera.aspect ??
      (gl.drawingBufferWidth && gl.drawingBufferHeight
        ? gl.drawingBufferWidth / gl.drawingBufferHeight
        : 1)
    const lens = 1 / Math.tan((fov * PI) / 360)
    const a = environment.day * TWO_PI
    const height = sin(a)
    const daylight = clamp(0.45 + height * 2.7, 0, 1)
    const dusk = Math.max(0, 1 - Math.abs(height) * 3.1)
    const reach = environment.underwater ? 13 : Math.max(12, environment.distance * 16 - 4)
    const time = environment.time ?? environment.day * 1200

    const camMat = new Float32Array([
      cos(yaw), 0, sin(yaw),
      -sin(yaw) * sin(pitch), cos(pitch), cos(yaw) * sin(pitch),
      -sin(yaw) * cos(pitch), -sin(pitch), cos(yaw) * cos(pitch),
    ])

    let boxCount = 0
    let shadowCount = 0
    const lids: Float32Array[] = []
    const maxDistSq = (reach + 4) * (reach + 4)

    for (let i = 0; i < now.length; i++) {
      const raw = now[i]
      const view = interpolateView(raw, this.prevMap.get(raw.id), mix)
      const relX = view.x - eye.x
      const relY = view.y - eye.y
      const relZ = view.z - eye.z
      if (relX * relX + relY * relY + relZ * relZ > maxDistSq) continue

      const track = !raw.seated || now.some(c => c.kind === 'cart' &&
        Math.abs(c.x-raw.x)<.01 && Math.abs(c.z-raw.z)<.01) ? environment.track : undefined
      const parts = buildCreatureParts(view, { x: relX, y: relY, z: relZ }, time, track)
      for (let p = 0; p < parts.length; p++) {
        if (boxCount >= MAX_BOX_INSTANCES) break
        const part = parts[p]
        const faces =
          this.atlas.lookup.get(part.skinKey) ??
          this.atlas.lookup.get(`${view.kind}:${COAT_VARIANTS[view.kind]?.[0] ?? 'default'}:${part.part}`)
        if (!faces) continue

        const o = boxCount * FLOATS_PER_BOX
        this.boxData.set(part.matrix, o)
        this.boxData[o + 16] = faces[0]
        this.boxData[o + 17] = faces[1]
        this.boxData[o + 18] = faces[2]
        this.boxData[o + 19] = faces[3]
        this.boxData[o + 20] = faces[4]
        this.boxData[o + 21] = faces[5]
        this.boxData[o + 22] = clamp(part.sky / 15, 0, 1)
        this.boxData[o + 23] = clamp(part.block / 15, 0, 1)
        this.boxData[o + 24] = part.hurt
        this.boxData[o + 25] = part.flashWhite
        this.boxData[o + 26] = 1
        this.boxData[o + 27] = 0
        if (HULLS[view.kind] && part.part === 'floor') lids.push(lidOf(this.boxData.slice(o, o + FLOATS_PER_BOX), HULLS[view.kind]))
        boxCount++
      }

      const above = view.above ?? 0
      if (!view.mini && shadowCount < MAX_SHADOW_INSTANCES && above < SHADOW_DROP) {
        const so = shadowCount * FLOATS_PER_SHADOW
        const alpha = 0.34 * (1 - above / SHADOW_DROP) * (1 - view.death * 0.85) * (0.45 + 0.55 * clamp(Math.max(view.sky * daylight, view.block) / 15, 0, 1))
        this.shadowData[so] = relX
        this.shadowData[so + 1] = relY - above + 0.02
        this.shadowData[so + 2] = relZ
        this.shadowData[so + 3] = shadowRadiusFor(view.kind, view.baby)
        this.shadowData[so + 4] = alpha
        this.shadowData[so + 5] = 0
        this.shadowData[so + 6] = 0
        this.shadowData[so + 7] = 0
        shadowCount++
      }
    }

    if (boxCount === 0) return

    // Pass 1: All creature boxes in a single instanced draw call
    gl.useProgram(this.boxProg)
    gl.uniformMatrix3fv(this.boxUniforms.camera, false, camMat)
    gl.uniform2f(this.boxUniforms.lens, lens / aspect, lens)
    gl.uniform3f(this.boxUniforms.sunDir, cos(a), height, 0)
    gl.uniform1f(this.boxUniforms.daylight, daylight)
    gl.uniform1f(this.boxUniforms.dusk, dusk)
    gl.uniform1f(this.boxUniforms.reach, reach)
    gl.uniform1f(this.boxUniforms.rain, environment.rain ?? 0)
    gl.uniform1f(this.boxUniforms.flash, environment.flash ?? 0)
    gl.uniform1i(this.boxUniforms.submerged, +environment.underwater)
    gl.uniform1i(this.boxUniforms.skinAtlas, 0)

    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex)
    gl.enable(gl.DEPTH_TEST)
    gl.depthMask(true)
    gl.enable(gl.CULL_FACE)
    gl.disable(gl.BLEND)

    gl.bindVertexArray(this.boxVao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.boxInstVbo)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.boxData.subarray(0, boxCount * FLOATS_PER_BOX))
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, boxCount)

    // Water is drawn later: a lid on each hull that only writes depth keeps it out of the boat.
    if (lids.length) {
      for (let i = 0; i < lids.length; i++) this.boxData.set(lids[i], i * FLOATS_PER_BOX)
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.boxData.subarray(0, lids.length * FLOATS_PER_BOX))
      gl.colorMask(false, false, false, false)
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, lids.length)
      gl.colorMask(true, true, true, true)
    }

    // Pass 2: Soft round ground shadows in a single instanced draw call
    if (shadowCount > 0) {
      gl.useProgram(this.shadowProg)
      gl.uniformMatrix3fv(this.shadowUniforms.camera, false, camMat)
      gl.uniform2f(this.shadowUniforms.lens, lens / aspect, lens)
      gl.uniform1f(this.shadowUniforms.reach, reach)
      gl.uniform1i(this.shadowUniforms.submerged, +environment.underwater)

      gl.enable(gl.BLEND)
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
      gl.depthMask(false)
      gl.disable(gl.CULL_FACE)

      gl.bindVertexArray(this.shadowVao)
      gl.bindBuffer(gl.ARRAY_BUFFER, this.shadowInstVbo)
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.shadowData.subarray(0, shadowCount * FLOATS_PER_SHADOW))
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, shadowCount)

      gl.depthMask(true)
      gl.disable(gl.BLEND)
      gl.enable(gl.CULL_FACE)
    }

    gl.bindVertexArray(null)
  }
}

// The fishing line: a ribbon of small flat quads from the rod tip to the float.
export const LINE = { segments: 8, width: .014, sag: .05, maxLines: 8 }
/** A held tool points a little outwards, or it would be an edge from straight behind. */
export const HELD_ASIDE = .7
/** The tip of a rod in the hand of a body drawn in the world, the same way `holding` places it. */
export function rodTip(pb: CreatureView): Vec3 {
  const hand = playerHandPose({ x: pb.x, y: pb.y, z: pb.z }, pb.yaw, pb.walk, pb.speed, pb.swing ?? 0, pb.sneaking)
  const lift = -hand.pitch - HOLD_LIFT, way = hand.yaw + HELD_ASIDE, reach = .35 + .62*.62, a = Math.PI/4 + lift
  return { x: hand.pos.x + Math.sin(way)*Math.cos(a)*reach, y: hand.pos.y + Math.sin(a)*reach, z: hand.pos.z - Math.cos(way)*Math.cos(a)*reach }
}
export const LINE_FLOATS = LINE.maxLines*LINE.segments*6*3
/** Writes the ribbon from `a` to `b` into `out` from `at` on, turned to face `eye`; returns the next free place. No allocation. */
export function buildLine(out: Float32Array, at: number, a: Vec3, b: Vec3, eye: Vec3): number {
  const n = LINE.segments, dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, drop = LINE.sag*Math.hypot(dx, dy, dz)
  if (at + n*18 > out.length) return at
  let px = a.x, py = a.y, pz = a.z
  for (let i = 1; i <= n; i++) {
    const t = i/n, qx = a.x + dx*t, qy = a.y + dy*t - 4*drop*t*(1 - t), qz = a.z + dz*t
    // Side of the ribbon: across the segment and the line of sight.
    const sx = qx - px, sy = qy - py, sz = qz - pz, vx = eye.x - px, vy = eye.y - py, vz = eye.z - pz
    let cx = sy*vz - sz*vy, cy = sz*vx - sx*vz, cz = sx*vy - sy*vx
    const k = LINE.width/2/(Math.hypot(cx, cy, cz) || 1)
    cx *= k; cy *= k; cz *= k
    const quad = [px - cx, py - cy, pz - cz, px + cx, py + cy, pz + cz, qx + cx, qy + cy, qz + cz, qx - cx, qy - cy, qz - cz]
    for (const v of [0, 1, 2, 0, 2, 3]) { out[at++] = quad[v*3]; out[at++] = quad[v*3+1]; out[at++] = quad[v*3+2] }
    px = qx; py = qy; pz = qz
  }
  return at
}
export class LineRenderer {
  private prog: WebGLProgram
  private vao: WebGLVertexArrayObject
  private buffer: WebGLBuffer
  private u: Record<'camera' | 'lens' | 'eye', WebGLUniformLocation | null>
  readonly data = new Float32Array(LINE_FLOATS)

  constructor(private gl: WebGL2RenderingContext) {
    const prog = this.prog = buildProgram(gl, lineVertex, lineFragment)
    const l = (n: string) => gl.getUniformLocation(prog, n)
    this.u = { camera: l('camera'), lens: l('lens'), eye: l('eye') }
    this.vao = gl.createVertexArray()!
    this.buffer = gl.createBuffer()!
    gl.bindVertexArray(this.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer)
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0)
    gl.bindVertexArray(null)
  }
  /** Draws the first `floats` numbers of `data`. The caller restores its own program and state. */
  draw(floats: number, eye: Vec3, camera: Float32Array, lensX: number, lensY: number) {
    const gl = this.gl
    gl.useProgram(this.prog)
    gl.uniformMatrix3fv(this.u.camera, false, camera)
    gl.uniform2f(this.u.lens, lensX, lensY)
    gl.uniform3f(this.u.eye, eye.x, eye.y, eye.z)
    gl.bindVertexArray(this.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, floats)
    gl.disable(gl.CULL_FACE)
    gl.drawArrays(gl.TRIANGLES, 0, floats/3)
    gl.enable(gl.CULL_FACE)
    gl.bindVertexArray(null)
  }
  dispose() {
    this.gl.deleteBuffer(this.buffer)
    this.gl.deleteVertexArray(this.vao)
    this.gl.deleteProgram(this.prog)
  }
}
