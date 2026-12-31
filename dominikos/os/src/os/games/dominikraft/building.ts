import { B, BLOCKS, FACING, FAMILY, OPAQUE, POT_PLANTS, SOLID, isDoor, kindMeta } from './core/blocks'
import { play } from './core/signal'
import { FAMILIES } from './core/families'
import { CROP_OF, ITEMS } from './core/items'
import { HEIGHT, type Vec3 } from './core/chunk'
import { ladderHatch, type Body } from './core/physics'
import type { Hit } from './core/ray'
import { carries, hitBoxes } from './core/shapes'
import { joins } from './core/joins'
import { lay, type Laid } from './core/rails'
import type { World } from './core/world'

export function intersects(p: Body, at: Vec3, id: number, meta: number) {
  const b = hitBoxes(id, meta), r = p.width / 2
  for (let i = 0; i < b.length; i += 6) {
    if (p.x + r > at.x + b[i]/16 && p.x - r < at.x + b[i+3]/16 &&
        p.y + p.height > at.y + b[i+1]/16 && p.y < at.y + b[i+4]/16 &&
        p.z + r > at.z + b[i+2]/16 && p.z - r < at.z + b[i+5]/16) return true
  }
  return false
}

const step = [[0,-1],[1,0],[0,1],[-1,0]]
const fullSlab = new Map(Object.entries({
  oak: 'oak_planks', birch: 'birch_planks', spruce: 'spruce_planks', cobblestone: 'cobblestone', stone: 'stone',
  stone_brick: 'stone_bricks', brick: 'bricks', sandstone: 'sandstone',
}).map(([k,v]) => [B[k+'_slab'],B[v]]))

export function otherHalf(w: World, x: number, y: number, z: number, id: number) {
  const m = w.meta(x,y,z), sign = m & 4 ? -1 : 1
  const [dx,dz] = step[m & 3]
  if (isDoor(id)) y += sign
  else { x += dx*sign; z += dz*sign }
  return w.get(x,y,z) === id && w.meta(x,y,z) === (m ^ 4) ? {x,y,z} : null
}

export function destroy(w: World, {x,y,z}: Vec3) {
  const id = w.get(x,y,z)
  if (isDoor(id) || id === B.bed) {
    const other = otherHalf(w,x,y,z,id)
    if (other) w.set(other.x,other.y,other.z,0)
  }
  if (isDoor(w.get(x,y+1,z)) && !isDoor(id)) destroy(w,{x,y:y+1,z})
  w.set(x,y,z,0)
}

/** Iron doors and trapdoors answer to signals only. */
export const byHand=(id:number)=>id!==B.iron_door && id!==B.iron_trapdoor
/** Blocks a click works, not builds on. */
export const clicks=(id:number)=>id===B.lever || id===B.button || id===B.repeater || id===B.note_block

export function toggleDoor(w:World,at:Vec3,id:number,m:number,p?:Body) {
  const {x,y,z}=at, other=otherHalf(w,x,y,z,id)
  const blocked=(cell:Vec3,next:number)=>p && intersects(p,cell,id,next) || w.occupied?.(cell,id,next)
  if (!byHand(id) || !other || blocked(at,m^8) || blocked(other,m^12)) return false
  w.set(other.x,other.y,other.z,id,m^12)
  return w.set(x,y,z,id,m^8)
}

export function place(w: World, p: Body, hit: Hit, id: number, yaw: number, sneak: boolean, pitch = 0) {
  let {x,y,z} = hit
  const target = w.get(x,y,z), current = w.meta(x,y,z)
  const kind=BLOCKS[target]?.shape
  if (!sneak && clicks(target)) {
    if (target===B.lever) return w.set(x,y,z,target,current^8)
    if (target===B.button) return !(current&8) && w.set(x,y,z,target,current|8)
    if (target===B.repeater) return w.set(x,y,z,target,(current&~12)|((((current>>2)&3)+1)&3)<<2)
    const at=(current&31)>=24 ? 0 : (current&31)+1
    if (!w.set(x,y,z,target,at|(current&32))) return false
    if (!w.mirror) play(w,x,y,z)
    return true
  }
  if (!sneak && (kind==='trapdoor' && byHand(target) || kind==='gate')) {
    // Opening swings the gate away from whoever opens it.
    let next = current ^ 8
    if (kind==='gate' && !(current & 8)) {
      const east = current & 1, off = east ? p.x - (x+.5) : p.z - (z+.5)
      next = (current & ~3) | (east ? (off < 0 ? 1 : 3) : (off < 0 ? 2 : 0)) | 8
    }
    if (!ladderHatch(w,target,x,y,z,next) &&
        (intersects(p,hit,target,next) || w.occupied?.(hit,target,next))) return false
    return w.set(x,y,z,target,next)
  }
  if (!sneak && target === B.wall_picture) {
    // Use turns the picture to the next kind, whatever is in the hand.
    const next = ((current >> 4) + 1) % FAMILIES[4].items.length
    return w.set(x,y,z,target,(current & 15) | next << 4)
  }
  if (!sneak && target === B.flower_pot) {
    // A filled pot gives its plant back. An empty one takes the plant in the hand. Else the click places as usual.
    const plant = POT_PLANTS.indexOf(id)
    if (current) return w.set(x,y,z,target,0)
    if (plant >= 0) return w.set(x,y,z,target,plant+1)
  }
  if (!sneak && target === B.cake) {
    // One slice a use; the seventh takes the cake away.
    return w.set(x,y,z,current >= 6 ? 0 : target,current + 1)
  }
  if (id in CROP_OF) {
    // A seed or root goes on farmland with air above; anywhere else it is eaten or thrown, not placed.
    return target === B.farmland && !w.get(x,y+1,z) && w.set(x,y+1,z,B.crops,kindMeta(CROP_OF[id]))
  }
  if (!sneak && isDoor(target) && byHand(target)) return toggleDoor(w,hit,target,current,p)
  // A held family item (coloured glass) places its block with the kind in meta bits 4-7.
  let kindBits=0
  if (id>=256) {
    const held=ITEMS[id]
    if (!held?.block) return false
    kindBits=held.kind<<4
    id=held.block
  }
  if (!id || id===B.crops || !BLOCKS[id]) return false
  const {face,normal:n} = hit
  const shape = BLOCKS[id].shape
  const up = face === 2 || (!n.y && hit.point.y-y > .5)
  const merge = shape === 'slab' && target === id && face === (current & 4 ? 2 : 3)
  const soft = (b:number,m:number) => b===B.tall_grass || b===B.fern || b===B.snow && !m
  const layer = id===B.snow && target===id && current<7
  if (!merge && !layer && !soft(target,current)) {
    x += n.x; y += n.y; z += n.z
  }
  const occupied=(cell:Vec3,m:number)=>intersects(p,cell,id,m) || w.occupied?.(cell,id,m,true)
  if (id===B.snow && w.get(x,y,z)===id && w.meta(x,y,z)<7) {
    const next=w.meta(x,y,z)+1
    return !occupied({x,y,z},next) && w.set(x,y,z,id,next)
  }
  const facing = Math.round(yaw*2/Math.PI) & 3
  const free = (a:number,b:number,c:number) => {
    if (!w.loaded(a,c) || b<0 || b>=HEIGHT) return false
    const old = w.get(a,b,c)
    return !old || soft(old,w.meta(a,b,c)) || BLOCKS[old].shape === 'liquid'
  }
  const rests = (dy:number) => carries(w.get(x,y+dy,z),w.meta(x,y+dy,z),dy>0 ? 2 : 3)
  let meta = 0
  let second: Vec3 | undefined
  let laid: Laid | undefined
  if (shape === 'slab' && w.get(x,y,z) === id && (merge || !!(w.meta(x,y,z)&4) !== up)) {
    id = fullSlab.get(id)!
  } else {
    if (!free(x,y,z)) return false
    if (shape === 'door' || shape === 'bed') {
      const [dx,dz] = step[facing]
      second = shape === 'door' ? {x,y:y+1,z} : {x:x+dx,y,z:z+dz}
      if (!free(second.x,second.y,second.z) || !SOLID[w.get(x,y-1,z)] ||
          (shape === 'bed' && !SOLID[w.get(second.x,y-1,second.z)])) return false
      meta = shape === 'door' ? facing^2 : facing
    } else if (shape === 'torch' || shape === 'ladder') {
      if (n.y ? face===2 || shape==='ladder' || !rests(-1) : !carries(target,current,face)) return false
      meta = n.y ? 0 : shape === 'torch' ? FACING.indexOf(face^1)+1 : FACING.indexOf(face)
    } else if (shape === 'lever' || shape === 'button') {
      // Hangs on the face clicked: meta holds the side its support is on.
      if (!carries(w.get(x-n.x,y-n.y,z-n.z),w.meta(x-n.x,y-n.y,z-n.z),face)) return false
      meta = face^1
    } else if (shape === 'rail') {
      if (OPAQUE[w.get(x,y-1,z)] !== 1) return false
      meta = (laid = lay(w,x,y,z,id,facing)).meta
    } else if (id === B.spark_dust || shape === 'plate' || shape === 'repeater') {
      if (OPAQUE[w.get(x,y-1,z)] !== 1) return false
      if (shape === 'repeater') meta = facing
    } else if (shape === 'piston' || id === B.dispenser) {
      // The front faces the builder: up or down when the builder looks steeply that way.
      const look = Math.sin(pitch)
      meta = look > .8 ? 2 : look < -.8 ? 3 : FACING[facing]^1
    } else if (shape === 'head') {
      return false
    } else if (shape === 'picture') {
      // Hung on a full side face only, never on top or bottom.
      if (n.y || !carries(target,current,face)) return false
      meta = FACING.indexOf(face)
    } else if (shape === 'lantern') {
      // Top face: stands. Bottom face: hangs. Side face: stands if it can, else hangs.
      const hang = n.y > 0 ? false : n.y < 0 ? true : !rests(-1)
      if (!rests(hang ? 1 : -1)) return false
      meta = +hang
    } else if (shape === 'pot' || shape === 'carpet' || shape === 'cake') {
      if (!rests(-1) || shape === 'cake' && n.y <= 0 && !soft(target,current)) return false
    } else if (shape === 'fence' || shape === 'pane') {
      meta = joins(w,x,y,z,id)
    } else if (shape === 'gate') {
      meta = facing
    } else if (shape === 'trapdoor') {
      meta = (n.y ? facing^2 : FACING.indexOf(face)) | (up ? 4 : 0)
    } else if (shape === 'slab' || shape === 'stairs') {
      // The lower tread faces the builder. The raised half is farther away.
      meta = (shape === 'stairs' ? facing : 0) | (up ? 4 : 0)
    } else if (BLOCKS[id].key.endsWith('_log')) meta = n.y ? 0 : n.x ? 1 : 2
    else if ([B.pumpkin,B.lit_pumpkin,B.furnace,B.chest,B.crafting_table].includes(id)) meta = facing^2
  }
  if (FAMILY[id]) meta=(meta&15)|kindBits
  if (SOLID[id] && (occupied({x,y,z},meta) || (second && occupied(second,meta|4)))) return false
  if (second) w.set(second.x,second.y,second.z,id,meta|4)
  if (!w.set(x,y,z,id,meta)) return false
  // The neighbours turn after the rail is down, so every step runs on the one place path.
  for (const [a,b,c,m] of laid?.turns ?? []) w.set(a,b,c,w.get(a,b,c),m)
  return true
}
