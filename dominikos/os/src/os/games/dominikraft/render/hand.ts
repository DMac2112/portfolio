import { boxes } from '../core/shapes'
import { Canvas16, shiftRgb, type RGB } from '../art/pixel'
import { paintSkin } from '../art/skins'
import { B, BLOCKS, FAMILY, faceTile, TILES } from '../core/blocks'
import { paintTile } from './tiles'
import { I, ITEMS } from '../core/items'

/** One box of the picture: its middle, how it is turned (columns), its size and what is painted on it. */
export type Put = (at: V, turn: M, size: V, skin: number, patch?: readonly [number, number, number]) => void
export type V = [number, number, number]
export type M = readonly number[]

const { sin, cos } = Math
/** Yaw to the left, pitch up, roll to the left, as seen by the player. */
export function turned(yaw: number, pitch: number, roll: number): M {
  const a = cos(yaw), b = sin(yaw), c = cos(pitch), d = sin(pitch), e = cos(roll), f = sin(roll)
  return [a*e+b*d*f, c*f, -b*e+a*d*f, -a*f+b*d*e, c*e, b*f+a*d*e, b*c, -d, a*c]
}
export function times(a: M, b: M): M {
  const out: number[] = []
  for (let i = 0; i < 9; i += 3) for (let j = 0; j < 3; j++)
    out.push(a[j]*b[i] + a[j+3]*b[i+1] + a[j+6]*b[i+2])
  return out
}
export const moved = (at: V, m: M, [x, y, z]: V): V => [
  at[0] + m[0]*x + m[3]*y + m[6]*z, at[1] + m[1]*x + m[4]*y + m[7]*z, at[2] + m[2]*x + m[5]*y + m[8]*z]

// Pictures of the hand, next to the blocks and things in the same stack.
export const FINGERS = 0, SKIN = 1, NAIL = 2, SLEEVE = 3, HEM = 4, HAND_TILES = 5
export function paintHand(): Uint8ClampedArray[] {
  // The figure seen from outside decides the colours: sleeve above, skin below.
  const arm = paintSkin('player', 'arm_r', 'front')
  const average = (from: number, to: number): RGB => {
    const sum = [0, 0, 0], n = (to - from)*12
    for (let y = from; y < to; y++) for (let x = 2; x < 14; x++) for (let k = 0; k < 3; k++) sum[k] += arm[(y*16+x)*4+k]
    return [sum[0]/n, sum[1]/n, sum[2]/n]
  }
  const skin = average(7, 13), shirt = average(1, 5)
  const fingers = new Canvas16().fill(skin)
  for (let y = 0; y < 16; y += 4) {
    fingers.hline(0, y, 16, shiftRgb(skin, 9))
    fingers.hline(0, y+3, 16, shiftRgb(skin, -44))
  }
  const nail = new Canvas16().fill(skin).rect(10, 2, 5, 5, shiftRgb(skin, 20)).hline(10, 7, 5, shiftRgb(skin, -22))
  const sleeve = new Canvas16().fill(shirt)
  for (const x of [3, 9, 14]) sleeve.vline(x, 0, 16, shiftRgb(shirt, -14, false))
  const hem = new Canvas16().fill(shiftRgb(shirt, -6, false)).hline(0, 3, 16, shiftRgb(shirt, -34, false)).hline(0, 11, 16, shiftRgb(shirt, -34, false))
  return [fingers, new Canvas16().fill(skin), nail, sleeve, hem].map((c, i) => c.softNoise(77+i, 5).data)
}
/** The block an item id stands for: itself below 256, the family block for a kind's item, else 0. */
export const blockOf = (id: number) => id >= 256 ? ITEMS[id]?.block ?? 0 : id
export const flat = (id: number) => id >= 256 && !blockOf(id) || ['cross', 'ladder', 'picture', 'door', 'trapdoor', 'fence', 'gate', 'pane', 'lantern', 'pot', 'dust', 'lever', 'button', 'plate', 'rail'].includes(BLOCKS[blockOf(id)]?.shape)

/** See-through things on the dark of a slot: dense enough to show their colour. */
export function denser(pixels: Uint8ClampedArray) {
  for (let k=3;k<pixels.length;k+=4) if (pixels[k]) pixels[k]=Math.max(pixels[k],184)
  return pixels
}
// Block ids, then the item of each coloured pane kind: every kind gets its own picture.
export const FENCE_ICONS = [
  ...BLOCKS.filter(b => !FAMILY[b.id] && ['fence','gate','pane','lantern','pot'].includes(b.shape)).map(b => b.id),
  ...ITEMS.filter(a => a?.block === B.coloured_pane).map(a => a.id),
]
const rects = {
  fence: [[2,2,3,14],[11,2,3,14],[5,5,6,3],[5,10,6,3]],
  pane: [[2,0,12,16]],
  gate: [[0,3,3,13],[13,3,3,13],[3,5,10,3],[3,10,10,3],[6,5,4,8]],
}
export function paintFenceIcon(id: number): Uint8ClampedArray {
  // A coloured pane item is its block shown in the kind's tile.
  const kindMeta = id >= 256 ? ITEMS[id].kind << 4 : 0
  id = blockOf(id)
  const out = new Uint8ClampedArray(1024), src = paintTile(TILES[faceTile(id, kindMeta, 4)])
  if (id===B.glass_pane || id===B.coloured_pane) {
    // On the dark of a slot plain glass takes a pale blue.
    if (id===B.glass_pane) for (let k=0;k<src.length;k+=4) if (!src[k+3]) src.set([159,210,226,210],k)
    return denser(src)
  }
  if (id===B.lantern || id===B.flower_pot) {
    const lamp=id===B.lantern
    for (let y=0;y<16;y++) for (let x=0;x<16;x++) {
      const inset=lamp ? (y<2 ? 5 : 2) : (y<5 ? 0 : 2)
      if (x<inset || x>=16-inset) continue
      const u=5+Math.floor((x-inset)*6/(16-2*inset))
      const v=lamp ? 7+Math.floor(Math.max(0,y-2)*9/14) : 10+Math.floor(y*6/16)
      const k=(v*16+u)*4
      out.set(src.subarray(k,k+4),(y*16+x)*4)
    }
    return out
  }
  for (const [x0, y0, w, h] of rects[BLOCKS[id].shape as 'fence' | 'gate' | 'pane'])
    for (let y = y0; y < y0+h; y++) for (let x = x0; x < x0+w; x++) {
      // Darker on the right and bottom edge, so the parts read as separate boards.
      const k = (y*16+x)*4, shade = x === x0+w-1 || y === y0+h-1 ? .72 : 1
      for (let c = 0; c < 3; c++) out[k+c] = src[k+c]*shade
      out[k+3] = BLOCKS[id].shape === 'pane' ? src[k+3] : 255
    }
  return out
}
// Meta zero treads span X. Rotate their Y/Z offsets with the whole item in the shader.
export function itemParts(id:number,r:number,depth:number,put:(size:V,crop:V)=>void) {
  const shape=BLOCKS[blockOf(id)]?.shape
  if (shape!=='slab' && shape!=='stairs' && shape!=='carpet' && shape!=='cake' && shape!=='desk' && shape!=='anvil') return put([r,r,depth],[0,0,0])
  const b=boxes(blockOf(id),0)
  for (let i=0;i<b.length;i+=6) {
    const center=(a:number)=>(b[i+a]+b[i+a+3]-16)*r/32
    put([r,(b[i+4]-b[i+1])*r/16,(b[i+5]-b[i+2])*r/16],[-1/r,center(1),center(2)])
  }
}
export { B, I, ITEMS }
export type Grip = 'tool' | 'palm' | 'pinch' | 'torch' | 'bow' | 'empty'
export function gripFor(id: number): Grip {
  if (!id) return 'empty'
  if (id === B.torch || id === B.spark_torch) return 'torch'
  if (id === I.bow) return 'bow'
  if (id === I.fishing_rod) return 'tool'
  if (blockOf(id) && BLOCKS[blockOf(id)].shape !== 'cross') return 'palm'
  if (ITEMS[id]?.food || (flat(id) && ITEMS[id]?.tool === 'hand')) return 'pinch'
  return flat(id) ? 'tool' : 'palm'
}

export const LENS = 1.5
export interface Pose { x: number; y: number; z: number; yaw: number; pitch: number; roll: number; elbow?: V }
export const PX = .072
/** From the middle of a held rod to its tip, in hand space. */
export const ROD_TIP = .42
export const DIG_IMPACT_MS = 110
export type HandAction = 'dig' | 'hit' | 'place' | 'eat' | null
export interface HandMotion {
  now: number
  action: HandAction
  actionAt: number
  held: number
  walking: number
  landingAt?: number
  reducedMotion: boolean
}
export const SHAPES: Record<string, { at: V; size: V; skin: number; turn?: [number, number, number] }[]> = {
  fist: [
    { at: [.8, 0, .3], size: [2.5, 3.9, 3.4], skin: SKIN },
    ...[0, .25, .15, -.15].map((z, i) => ({ at: [-.5, 1.5-i, -.7-z] as V, size: [3.4, .95, 2.9] as V, skin: FINGERS })),
    { at: [-2.1, 1.5, .1], size: [1.2, 1.25, 3.5], skin: NAIL, turn: [.1, -.28, 0] },
  ],
}
export class Hand {
  pose: Pose = { x: .8, y: -.55, z: -1.5, yaw: .5, pitch: .1, roll: 0 }
  held = 0
  item = { size: .68, along: 4.6, tilt: 0 }
  private actionKey = ''
  private actionStart: Pose = { ...this.pose }
  private slotAt = -Infinity
  private slotFrom = 0
  private slotTo = 0

  update(m: HandMotion) {
    const elapsed = Math.max(0, m.now - m.actionAt)
    const key = `${m.action}:${m.actionAt}`
    if (key !== this.actionKey) {
      this.actionKey = key
      this.actionStart = { ...this.pose }
    }
    if (m.held !== this.slotTo) {
      this.slotFrom = this.held
      this.slotTo = m.held
      this.slotAt = m.now
    }
    const slot = m.reducedMotion ? 1 : Math.max(0, Math.min(1, (m.now-this.slotAt)/180))
    this.held = slot < .5 ? this.slotFrom : this.slotTo
    if (slot === 1) this.slotFrom = this.slotTo
    const base: Pose = { x: .8, y: -.55, z: -1.5, yaw: .5, pitch: .1, roll: 0 }
    if (!m.reducedMotion) {
      const walk = Math.max(0, Math.min(1, m.walking))
      base.x += Math.sin(m.now*.008)*.025*walk
      base.y += Math.sin(m.now*.016)*.018*walk + Math.sin(m.now*.002)*.008*(1-walk)
      if (m.landingAt !== undefined && m.now >= m.landingAt) base.y -= .045*Math.sin(Math.PI*Math.min(1,(m.now-m.landingAt)/220))
      // A short dip hides the exchange; never move the fist completely out of view.
      base.y -= .07*Math.sin(Math.PI*slot)
      const t = elapsed
      const hit = t < DIG_IMPACT_MS ? Math.max(0, (t-55)/55) : Math.max(0, 1-(t-DIG_IMPACT_MS)/260)
      const push = Math.sin(Math.PI*Math.min(1,t/210))
      if (m.action === 'dig') {
        const wind = t < 55 ? t/55 : Math.max(0, 1-(t-55)/55)
        base.x += .07*wind - .18*hit; base.y += .09*wind + .10*hit; base.roll -= .32*hit
      }
      if (m.action === 'hit') { base.x -= .17*push; base.roll += .3*push }
      if (m.action === 'place') { base.y += .07*push; base.z -= .13*push }
      if (m.action === 'eat') { base.x -= .12*push; base.y += .12*push; base.pitch -= .2*push }
    }
    // New actions start at the last displayed pose, avoiding jumps when interrupted.
    const blend = Math.min(1, Math.max(0, elapsed/65))
    for (const k of ['x','y','z','yaw','pitch','roll'] as const)
      base[k] = this.actionStart[k] + (base[k]-this.actionStart[k])*blend
    this.pose = base
  }
  private fitCache = new Map<string, [number, number, number]>()
  /** How the fist is scaled and moved to sit in the corner of the screen. */
  private fitFor(aspect: number, height: number): [number, number, number] {
    // One fit for the entire animation, calculated from an envelope of poses.
    // This leaves the stroke free to move instead of tracking a screen edge.
    const key = `${aspect}:${height}`
    let fit = this.fitCache.get(key)
    if (!fit) {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
      const pose = this.pose, held = this.held
      for (const id of [0, B.stone, I.wood_pickaxe, I.apple, I.bow, B.torch])
        for (const dx of [-.22,.1]) for (const dy of [-.14,.20]) for (const roll of [-.35,.3]) {
          this.held = id
          this.pose = { x: .8+dx, y: -.55+dy, z: -1.5, yaw: .5, pitch: .1, roll }
          let index = 0
          this.drawRaw((at, turn, size, skin) => {
            const i = index++
            if (i >= SHAPES.fist.length && skin >= 0) return
            for (const x of [-.5,.5]) for (const y of [-.5,.5]) for (const z of [-.5,.5]) {
              const p = moved(at,turn,[x*size[0],y*size[1],z*size[2]])
              const sx = p[0]*LENS/aspect/-p[2], sy = p[1]*LENS/-p[2]
              minX=Math.min(minX,sx); maxX=Math.max(maxX,sx)
              minY=Math.min(minY,sy); maxY=Math.max(maxY,sy)
            }
          })
        }
      this.pose = pose; this.held = held
      const left = Math.min(.9,.205/aspect), right = .98
      const bottom = -1+2*57/height, top = .98
      const scale = Math.min(1,(right-left)/(maxX-minX),(top-bottom)/(maxY-minY))
      const ox = Math.max(left-scale*minX, Math.min(0,right-scale*maxX))
      const oy = Math.max(bottom-scale*minY, Math.min(0,top-scale*maxY))
      fit = [scale,ox,oy]
      this.fitCache.clear()
      this.fitCache.set(key,fit)
    }
    return fit
  }
  draw(aspect: number, put: Put, height = 900) {
    const [scale,ox,oy] = this.fitFor(aspect, height)
    const project = ([x,y,z]: V): V => [scale*x-ox*z*aspect/LENS, scale*y-oy*z/LENS, z]
    this.drawRaw((at, turn, size, skin, crop) => {
      const a = project(at), t = [...project([turn[0],turn[1],turn[2]]), ...project([turn[3],turn[4],turn[5]]), ...project([turn[6],turn[7],turn[8]])]
      put(a,t,size,skin,crop)
    })
  }
  /** Where the tip of a held rod shows on the screen, in clip space, or null when no rod is held. */
  tip(aspect: number, height = 900): [number, number] | null {
    if (this.held !== I.fishing_rod) return null
    const [scale, ox, oy] = this.fitFor(aspect, height), { x, y, z, yaw, pitch, roll } = this.pose
    const p = moved([x, y, z], turned(yaw, pitch, roll), [0, this.item.along/16*this.item.size + ROD_TIP, 0])
    return [scale*p[0]*LENS/(aspect*-p[2]) + ox, scale*p[1]*LENS/-p[2] + oy]
  }
  private drawRaw(put: Put) {
    const { x, y, z, yaw, pitch, roll } = this.pose, at: V = [x, y, z], turn = turned(yaw, pitch, roll)
    const grip = gripFor(this.held)
    for (const p of SHAPES.fist) {
      const [a, b, c] = p.at
      const finger = p.skin === FINGERS
      const pinch = grip === 'pinch' && finger
      const palm = grip === 'palm' && finger
      put(moved(at, turn, [a*PX, (b+(palm ? -.4 : 0))*PX, (c+(pinch ? .35 : 0))*PX]), p.turn ? times(turn, turned(...p.turn)) : turn, p.size.map((v,i) => v*PX*(pinch && i === 1 ? .75 : 1)) as V, p.skin,
        p.skin === FINGERS ? [.25/PX, 0, (1.5-p.at[1])*.25] : [.25/PX, 0, 0])
    }
    const wrist = moved(at, turn, [.35*PX, -.1*PX, 1.6*PX])
    const elbow = this.pose.elbow ?? [x+.55, y-.95, z+.75]
    let dx = elbow[0]-wrist[0], dy = elbow[1]-wrist[1], dz = elbow[2]-wrist[2]
    const n = Math.hypot(dx, dy, dz); dx /= n; dy /= n; dz /= n
    // The arm lies along z of its own box.
    const ux = turn[3], uy = turn[4], uz = turn[5]
    let rx = uy*dz-uz*dy, ry = uz*dx-ux*dz, rz = ux*dy-uy*dx
    const m = Math.hypot(rx, ry, rz); rx /= m; ry /= m; rz /= m
    const arm = [rx, ry, rz, dy*rz-dz*ry, dz*rx-dx*rz, dx*ry-dy*rx, dx, dy, dz]
    const along = (from: number, size: V, skin: number) =>
      put(moved(wrist, arm, [0, 0, (from+size[2]/2)*PX]), arm, size.map(v => v*PX) as V, skin, [.25/PX, 0, 0])
    along(0, [2.9, 3, 4], SKIN)
    along(3.2, [4.4, 4.5, .9], HEM)
    along(4, [4, 4.1, 4], SLEEVE)
    along(8, [4, 4.1, 4], SLEEVE)
    if (this.held) {
      const s = this.item.size
      if (grip === 'torch') {
        // Only the stick and its flame: columns 7 and 8 of the picture, from row 3 down.
        put(moved(at, turn, [0, .26, 0]), turn, [.09, .585, .09], -1, [1/(16*.045), 7/16, 3/16])
      } else if (grip === 'palm') {
        // What you build with stands upright on the fist, its picture towards you.
        if (flat(this.held)) put(moved(at, turn, [0, .33, 0]), turn, [.44, .44, .0275], -1)
        else itemParts(this.held,.36,.36,(size,crop)=>put(moved(at, turn, [0,.3,0]),turn,size,-1,crop))
      } else {
        // The handle runs from the lower left to the upper right of the picture: stand it up along the fist.
        const plane = times(turn, times([0, 0, 1, 0, 1, 0, -1, 0, 0], turned(0, 0, Math.PI/4+this.item.tilt)))
        const along = this.item.along/16*s
        const offset = grip === 'pinch' ? .14 : grip === 'bow' ? .2 : along
        put(moved(at, turn, [0, offset, 0]), plane, [s, s, s/16], -1)
      }
    }
  }
}
