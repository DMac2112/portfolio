import { BLOCKS, SOLID } from './blocks'
import type { Reader, Vec3 } from './chunk'
import { boxes, FULL } from './shapes'
import { DX, DY, DZ } from './simulation'

export interface Hit extends Vec3 {
  face:number
  distance:number
  normal:Vec3
  point:Vec3
}

/** Grid DDA, then intersect individual boxes. Distances are in blocks. */
export function raycast(w:Reader, origin:Vec3, dir:Vec3, reach=4.5, liquids=false, solidOnly=false):Hit|null {
  const len=Math.hypot(dir.x,dir.y,dir.z)
  if (!len || !Number.isFinite(len+reach)) return null
  const p=Float64Array.of(origin.x,origin.y,origin.z)
  const v=Float64Array.of(dir.x/len,dir.y/len,dir.z/len)
  const cell=Int32Array.from(p,Math.floor)
  const step=Int8Array.from(v,Math.sign)
  const dt=Float64Array.from(v,d=>Math.abs(1/d))
  const next=Float64Array.from(v,(d,i)=>d ? (cell[i]+ +(d>0)-p[i])/d : Infinity)
  let entry=0, entered=0
  while (entry<=reach) {
    const x=cell[0], y=cell[1], z=cell[2], id=w.get(x,y,z)
    const shape=BLOCKS[id].shape
    if (id && (solidOnly ? SOLID[id] : (liquids || shape!=='liquid'))) {
      const b=shape==='liquid' && w.get(x,y+1,z)===id ? FULL : boxes(id,w.meta(x,y,z))
      let best=Infinity, face=-1
      if (shape==='cross') {
        for (let s=-1;s<=1;s+=2) {
          const t=(s*(p[2]-z-.5)-(p[0]-x-.5))/(v[0]-s*v[2])
          const u=p[0]+v[0]*t-x, h=p[1]+v[1]*t-y
          if (t>=entry && t<best && u>=0 && u<=1 && h>=0 && h<=b[4]/16) {
            best=t
            face=entered
          }
        }
      } else for (let j=0;j<b.length;j+=6) {
        let near=-Infinity, far=Infinity, side=0, exit=0
        for (let a=0;a<3;a++) {
          const lo=cell[a]+b[j+a]/16-p[a], hi=cell[a]+b[j+a+3]/16-p[a]
          if (!step[a]) {
            if (lo>0 || hi<0) far=-Infinity
            continue
          }
          const t0=(step[a]>0 ? lo : hi)/v[a], t1=(step[a]>0 ? hi : lo)/v[a]
          if (t0>near) { near=t0; side=2*a+ +(step[a]<0) }
          if (t1<far) { far=t1; exit=2*a+ +(step[a]>0) }
        }
        const t=near<0 ? far : near
        if (far>0 && near<=far && t<best) {
          best=t
          face=near<0 ? exit : side
        }
      }
      if (best<=reach) return { x,y,z,face,distance:best,
        normal:{x:DX[face],y:DY[face],z:DZ[face]},
        point:{x:p[0]+best*v[0],y:p[1]+best*v[1],z:p[2]+best*v[2]} }
    }
    const a=next[0]<next[1] ? (next[0]<next[2] ? 0 : 2) : (next[1]<next[2] ? 1 : 2)
    entry=next[a]
    entered=2*a+ +(step[a]<0)
    cell[a]+=step[a]
    next[a]+=dt[a]
  }
  return null
}
