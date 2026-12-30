import { B, BLOCKS, FACING, POT_PLANTS, SOLID, isDoor } from './core/blocks'
import { HEIGHT, type Vec3 } from './core/chunk'
import type { Body } from './core/physics'
import type { Hit } from './core/ray'
import { hitBoxes } from './core/shapes'
import { joins } from './core/joins'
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

export function place(w: World, p: Body, hit: Hit, id: number, yaw: number, sneak: boolean) {
  let {x,y,z} = hit
  const target = w.get(x,y,z), current = w.meta(x,y,z)
  if (!sneak && BLOCKS[target]?.shape === 'trapdoor') {
    if (intersects(p,hit,target,current^8)) return false
    return w.set(x,y,z,target,current^8)
  }
  if (!sneak && BLOCKS[target]?.shape === 'gate') {
    // Opening swings the leaves away from whoever opens it.
    let next = current ^ 8
    if (!(current & 8)) {
      const east = current & 1, off = east ? p.x - (x+.5) : p.z - (z+.5)
      next = (current & ~3) | (east ? (off < 0 ? 1 : 3) : (off < 0 ? 2 : 0)) | 8
    }
    if (intersects(p,hit,target,next)) return false
    return w.set(x,y,z,target,next)
  }
  if (!sneak && target === B.flower_pot) {
    // A filled pot gives its plant back. An empty one takes the plant in the hand. Else the click places as usual.
    const plant = POT_PLANTS.indexOf(id)
    if (current) return w.set(x,y,z,target,0)
    if (plant >= 0) return w.set(x,y,z,target,plant+1)
  }
  if (!sneak && isDoor(target)) {
    const other = otherHalf(w,x,y,z,target)
    if (!other || intersects(p,hit,target,current^8) || intersects(p,other,target,current^12)) return false
    w.set(other.x,other.y,other.z,target,current^12)
    return w.set(x,y,z,target,current^8)
  }
  if (!id || !BLOCKS[id]) return false
  const {face,normal:n} = hit
  const shape = BLOCKS[id].shape
  const up = face === 2 || (!n.y && hit.point.y-y > .5)
  const merge = shape === 'slab' && target === id && face === (current & 4 ? 2 : 3)
  if (!merge && target !== B.tall_grass && target !== B.fern) {
    x += n.x; y += n.y; z += n.z
  }
  const facing = Math.round(yaw*2/Math.PI) & 3
  const free = (a:number,b:number,c:number) => {
    if (!w.loaded(a,c) || b<0 || b>=HEIGHT) return false
    const old = w.get(a,b,c)
    return !old || old === B.tall_grass || old === B.fern || BLOCKS[old].shape === 'liquid'
  }
  let meta = 0
  let second: Vec3 | undefined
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
      if (!SOLID[target] || face === 2 || (shape === 'ladder' && n.y)) return false
      meta = n.y ? 0 : shape === 'torch' ? FACING.indexOf(face^1)+1 : FACING.indexOf(face)
    } else if (shape === 'lantern') {
      // Top face: stands. Bottom face: hangs. Side face: stands if it can, else hangs.
      const below = !!SOLID[w.get(x,y-1,z)], above = !!SOLID[w.get(x,y+1,z)]
      const hang = n.y > 0 ? false : n.y < 0 ? true : !below
      if (!(hang ? above : below)) return false
      meta = +hang
    } else if (shape === 'pot') {
      if (!SOLID[w.get(x,y-1,z)]) return false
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
  if (SOLID[id] && (intersects(p,{x,y,z},id,meta) || (second && intersects(p,second,id,meta|4)))) return false
  if (second) w.set(second.x,second.y,second.z,id,meta|4)
  return w.set(x,y,z,id,meta)
}
