import { B, BLOCKS, SOLID, TALL } from './blocks'
import type { Reader, Vec3 } from './chunk'
import { boxes, hitBoxes } from './shapes'

export interface Body extends Vec3 {
  width:number
  height:number
  grounded:boolean
  water:boolean
  ladder:boolean
  fall:number
}
export function body(p:Vec3,width=.6,height=1.8): Body {
  return {...p,width,height,grounded:false,water:false,ladder:false,fall:0}
}

const epsilon=1e-8
const bounds=new Float64Array(6), cell=new Int32Array(3)
export function ladderHatch(w:Reader,id:number,x:number,y:number,z:number,meta?:number) {
  return BLOCKS[id].shape==='trapdoor' && (meta ?? w.meta(x,y,z))&8 && w.get(x,y-1,z)===B.ladder
}

// Sweep all cells along one axis. Test only the two orthogonal intervals for overlap.
function sweep(w:Reader,b:Body,a:number,d:number,feet=b.y) {
  if (!d) return 0
  const r=b.width/2
  bounds[0]=b.x-r; bounds[1]=b.y; bounds[2]=b.z-r
  bounds[3]=b.x+r; bounds[4]=b.y+b.height; bounds[5]=b.z+r
  const start=bounds[d>0 ? a+3 : a]
  const u=(a+1)%3, v=(a+2)%3
  const min=Math.min(start,start+d)-epsilon
  const max=Math.floor(Math.max(start,start+d)+epsilon)
  // A tall block (fence) one cell below the lowest cell still reaches into it.
  const bottom=a===1 ? min : feet
  const low=Math.floor(bottom), firstY=Math.floor(bottom-.5)
  const firstU=u===1 ? firstY : Math.floor(bounds[u])
  const firstV=v===1 ? firstY : Math.floor(bounds[v])
  for (cell[a]=a===1 ? firstY : Math.floor(min);cell[a]<=max;cell[a]++)
    for (cell[u]=firstU;cell[u]<bounds[u+3]-epsilon;cell[u]++)
      for (cell[v]=firstV;cell[v]<bounds[v+3]-epsilon;cell[v]++) {
        const id=w.get(cell[0],cell[1],cell[2])
        if (!SOLID[id] || cell[1]<low && !TALL[id] || ladderHatch(w,id,cell[0],cell[1],cell[2])) continue
        const parts=hitBoxes(id,w.meta(cell[0],cell[1],cell[2]))
        // A step lifts the feet past a tread, never past a fence rail.
        bounds[1]=TALL[id] ? feet : b.y
        for (let j=0;j<parts.length;j+=6) {
          if (cell[u]+parts[j+u]/16>=bounds[u+3]-epsilon ||
              cell[u]+parts[j+u+3]/16<=bounds[u]+epsilon ||
              cell[v]+parts[j+v]/16>=bounds[v+3]-epsilon ||
              cell[v]+parts[j+v+3]/16<=bounds[v]+epsilon) continue
          const gap=cell[a]+parts[j+a+(d>0 ? 0 : 3)]/16-start
          if (d>0 && gap>=-epsilon) d=Math.min(d,Math.max(0,gap))
          if (d<0 && gap<=epsilon) d=Math.max(d,Math.min(0,gap))
          if (!d) return 0
        }
      }
  return d
}

function horizontal(w:Reader,b:Body,a:0|2,delta:number,canStep:boolean,sneak:boolean,lift=.6) {
  const prop=a===0 ? 'x' : 'z', start=b[prop], y=b.y
  // Clip before step-up and sneak tests. Snap to the exact face on contact
  // so repeated input can't accumulate rounding error or interrupt sliding.
  let edge:number|undefined
  if (w.wall && delta) {
    const {x0,x1,z0,z1}=w.wall,r=b.width/2
    const limit=delta<0 ? (a===0?x0:z0)*16+r : (a===0?x1:z1)*16-r
    if (delta<0 ? start+delta<=limit : start+delta>=limit) {
      edge=limit
      delta=limit-start
    }
  }
  let d=sweep(w,b,a,delta)
  if (canStep && d!==delta) {
    b.y+=sweep(w,b,1,lift)
    const high=sweep(w,b,a,delta,y)
    if (Math.abs(high)>Math.abs(d)) d=high
    else b.y=y
  }
  b[prop]+=d
  if (b.y>y) b.y+=sweep(w,b,1,y-b.y)
  if (sneak && canStep && sweep(w,b,1,-.61)===-.61) {
    // Bisect the last supported position, preserving motion along the ledge.
    let lo=0, hi=1
    for (let i=0;i<16;i++) {
      const t=(lo+hi)/2
      b[prop]=start+d*t
      if (sweep(w,b,1,-.61)===-.61) hi=t
      else lo=t
    }
    b[prop]=start+d*lo
    if (b.y>y) b.y+=sweep(w,b,1,y-b.y)
  }
  if (edge===undefined || Math.abs(b[prop]-edge)>epsilon) return false
  b[prop]=edge
  return true
}

export function canStand(w:Reader,b:Body,targetHeight:number) {
  const need=targetHeight-b.height
  return need<=0 || sweep(w,b,1,need)>=need-epsilon
}

/** True when any solid part of a block overlaps the body. */
export function blocked(w:Reader,b:Body) {
  const r=b.width/2,x0=b.x-r,x1=b.x+r,z0=b.z-r,z1=b.z+r,y1=b.y+b.height
  for (let x=Math.floor(x0);x<x1;x++)
    for (let z=Math.floor(z0);z<z1;z++)
      for (let y=Math.floor(b.y)-1;y<y1;y++) {
        const id=w.get(x,y,z)
        if (!SOLID[id] || ladderHatch(w,id,x,y,z)) continue
        const parts=hitBoxes(id,w.meta(x,y,z))
        for (let j=0;j<parts.length;j+=6)
          if (x+parts[j]/16<x1-epsilon && x+parts[j+3]/16>x0+epsilon &&
              y+parts[j+1]/16<y1-epsilon && y+parts[j+4]/16>b.y+epsilon &&
              z+parts[j+2]/16<z1-epsilon && z+parts[j+5]/16>z0+epsilon) return true
      }
  return false
}

function environment(w:Reader,b:Body) {
  b.water=b.ladder=false
  const r=b.width/2
  for (let x=Math.floor(b.x-r);x<b.x+r;x++)
    for (let z=Math.floor(b.z-r);z<b.z+r;z++)
      for (let y=Math.floor(b.y);y<b.y+b.height;y++) {
        const id=w.get(x,y,z)
        if (id===B.water && y+boxes(id,w.meta(x,y,z))[4]/16>b.y) b.water=true
        if (id===B.ladder || ladderHatch(w,id,x,y,z)) b.ladder=true
      }
}

/** The deepest drop at which something in the air still throws a shadow. */
export const SHADOW_DROP = 6

/** Blocks of air under the feet, counted up to SHADOW_DROP. */
export const airBelow = (w:Reader,b:Body) => b.grounded || b.water ? 0 : -sweep(w,b,1,-SHADOW_DROP)

/** Feet-centred position. Move by a displacement, returning actual travel and landed height. */
/** `lift` is the tallest step the body walks up. */
export function move(w:Reader,b:Body,delta:Vec3,sneak=false,lift=.6) {
  const {x,y,z}=b, dy=sweep(w,b,1,delta.y)
  b.y+=dy
  const supported=delta.y<=0 && sweep(w,b,1,-.0001)>-.0001
  const side=horizontal(w,b,0,delta.x,supported,sneak,lift)
  const end=horizontal(w,b,2,delta.z,supported,sneak,lift)
  b.grounded=sweep(w,b,1,-.0001)>-.0001
  environment(w,b)
  b.fall+=Math.max(0,y-b.y)
  if (b.water || b.ladder) b.fall=0
  const landed=b.grounded ? b.fall : 0
  if (b.grounded) b.fall=0
  return {x:b.x-x,y:b.y-y,z:b.z-z,landed,touched:side || end}
}

/** 20 Hz. Horizontal velocity comes from input, all velocities in blocks/tick. */
export function physicsTick(w:Reader,b:Body,v:Vec3,jump=false,sneak=false) {
  environment(w,b)
  const inWater=b.water
  if (b.ladder) v.y=jump ? .2 : sneak ? 0 : Math.max(v.y,-.15)
  else if (inWater) v.y=Math.min(.22,v.y+(jump ? .05 : 0))
  else if (jump && b.grounded) v.y=.42
  const travel=move(w,b,v,sneak)
  if (Math.abs(travel.y-v.y)>epsilon) v.y=0
  if (inWater && jump && (Math.abs(travel.x-v.x)>epsilon || Math.abs(travel.z-v.z)>epsilon)) v.y=.3
  else v.y=b.water ? v.y*.8-.02 : (v.y-.08)*.98
  return travel
}
