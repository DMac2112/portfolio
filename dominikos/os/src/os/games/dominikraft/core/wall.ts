import { B } from './blocks'
import { index, SEA, type Chunk, type Vec3 } from './chunk'
import { terrain } from './gen'
import { hash } from './noise'
import { villagesNear, type VillagePlan } from './village'

// Half-open area bounds. The masonry is entirely on the far side.
export interface Wall { x0:number; z0:number; x1:number; z1:number }
export const WALL_SIZE=32
export function inside(w:Wall,cx:number,cz:number) {
  return cx>=w.x0 && cx<w.x1 && cz>=w.z0 && cz<w.z1
}

function touches(w:Wall,v:VillagePlan) {
  const x=w.x0*16,z=w.z0*16,X=w.x1*16,Z=w.z1*16
  // Leave one clear block on either side, including the five-deep towers.
  return v.maxX>=x-6 && v.minX<X+6 && v.maxZ>=z-6 && v.minZ<Z+6 &&
    (v.minX<=x || v.maxX>=X-1 || v.minZ<=z || v.maxZ>=Z-1)
}

export function wallFor(seed:number,spawn:Vec3):Wall {
  const x=Math.floor(spawn.x/16),z=Math.floor(spawn.z/16)
  const villages=villagesNear(seed,x*16,z*16,Math.SQRT2*(WALL_SIZE/2+4)*16+112)
  let best:Wall, cuts=Infinity
  for (let r=0;r<=4;r++) for (let i=-r;i<=r;i++) for (let j=-r;j<=r;j++) {
    if (Math.max(Math.abs(i),Math.abs(j))!==r) continue
    const x0=x+i-WALL_SIZE/2,z0=z+j-WALL_SIZE/2
    const wall={x0,z0,x1:x0+WALL_SIZE,z1:z0+WALL_SIZE}
    const n=villages.filter(v=>touches(wall,v)).length
    if (!n) return wall
    if (n<cuts) { best=wall; cuts=n }
  }
  return best!
}

export function extendWall(w:Wall,areas:Iterable<string>,points:Vec3[]) {
  const out={...w}
  function include(x:number,z:number) {
    out.x0=Math.min(out.x0,x-2); out.x1=Math.max(out.x1,x+3)
    out.z0=Math.min(out.z0,z-2); out.z1=Math.max(out.z1,z+3)
  }
  for (const k of areas) {
    const [x,z]=k.split(',').map(Number)
    include(x,z)
  }
  for (const p of points) include(Math.floor(p.x/16),Math.floor(p.z/16))
  return out
}

export function confine(w:Wall,p:Vec3,r:number) {
  const {x,z}=p
  p.x=Math.max(w.x0*16+r,Math.min(w.x1*16-r,x))
  p.z=Math.max(w.z0*16+r,Math.min(w.z1*16-r,z))
  return x!==p.x || z!==p.z
}

// Number stretches clockwise. Looking a few stretches each way gives the same
// staircase regardless of load order, even where it turns a corner.
export function rampart(seed:number,w:Wall,c:Chunk) {
  const {x0,z0,x1,z1}=w,{cx,cz}=c
  if (cx<x0-1 || cx>x1 || cz<z0-1 || cz>z1 || inside(w,cx,cz)) return
  const a=x1-x0,b=z1-z0,n=2*(a+b)
  const west=cx<x0,east=cx>=x1,north=cz<z0,south=cz>=z1
  const corner=(west || east) && (north || south)
  const start=north ? 0 : east ? a : south ? a+b : 2*a+b
  const i=corner ? (north ? west?0:a : east?a+b:2*a+b) :
    start+(north ? cx-x0 : east ? cz-z0 : south ? x1-1-cx : z1-1-cz)

  function line(j:number) {
    if (j<a) return [16*(x0+j),16*z0-1,1,0]
    if (j<a+b) return [16*x1,16*(z0+j-a),0,1]
    if (j<2*a+b) return [16*(x1-j+a+b)-1,16*z1,-1,0]
    return [16*x0-1,16*(z0+n-j)-1,0,-1]
  }
  const heights=new Map<number,number>()
  function raw(j:number) {
    j=(j%n+n)%n
    const known=heights.get(j)
    if (known!==undefined) return known
    const [x,z,dx,dz]=line(j)
    let h=SEA
    for (let t=0;t<16;t++) for (let d=-1;d<3;d++)
      h=Math.max(h,terrain(seed,x+dx*t+dz*d,z+dz*t-dx*d).height)
    const top=Math.min(122,h+9)
    heights.set(j,top)
    return top
  }
  function level(j:number) {
    let h=raw(j)
    for (let k=1;122-6*k>h;k++) h=Math.max(h,Math.max(raw(j-k),raw(j+k))-6*k)
    return h
  }
  function column(x:number,z:number,h:number,merlon:boolean,lamp=false) {
    const ground=terrain(seed,x,z).height
    const wet=ground<=SEA+1
    for (let y=0;y<=h+Number(merlon);y++) {
      const salt=hash(seed,x,z,y)%100
      const moss=(y<=ground+2 ? 18 : 3)+(wet && y<=SEA+4 ? 25 : 0)
      const p=index(x,y,z)
      c.ids[p]=lamp && y===h-3 ? B.lamp :
        salt<moss ? B.mossy_cobblestone : salt<moss+17 ? B.cobblestone : B.stone_bricks
      c.meta[p]=0
    }
  }
  const h=level(i)
  if (corner) {
    const top=Math.max(h,level(i-1))+4
    for (let u=0;u<5;u++) for (let v=0;v<5;v++)
      column(west?16*x0-1-u:16*x1+u,north?16*z0-1-v:16*z1+v,top,
        (u===0 || v===0 || u===4 || v===4) && (u+v)%2===0)
    return
  }
  const [x,z,dx,dz]=line(i)
  const offset=i-start,length=north || south?a:b
  for (let t=0;t<16;t++) {
    const left=offset>0 && offset%4===0 && t<3
    const right=offset+1<length && (offset+1)%4===0 && t>=14
    const tower=left || right
    const top=tower ? Math.max(h,level(i+(left?-1:1)))+4 : h
    for (let d=0;d<(tower?5:3);d++)
      column(x+dx*t+dz*d,z+dz*t-dx*d,top,(d===0 || tower && d===4) && t%2===0,d===0 && t===8)
  }
}
