// Helpers for the signal proofs: a flat world, queue counting and a slow reference of the documented rules.
import { B, OPAQUE } from './core/blocks'
import { Chunk } from './core/chunk'
import { World } from './core/world'

export function flat(cx0=-1,cx1=1) {
  const w=new World(7)
  for (let cx=cx0;cx<=cx1;cx++) for (let cz=-1;cz<=1;cz++) {
    const c=new Chunk(cx,cz)
    c.ids.fill(B.stone,0,256*4)
    c.modified=true
    w.attach(c)
  }
  return w
}
export const run=(w:World,t:number)=>{ for (let i=0;i<t;i++) w.tick(0) }

/** Number of distinct cells still waiting in the time wheel (reads the world's private queue). */
export function scheduledCells(w:World) {
  const any=w as any
  let n=0
  for (let s=0;s<32;s++) for (const [c,batch] of any.wheel[s] as Map<Chunk,{data:Uint16Array,size:number}>) {
    const flags=any.pending.get(c) as Uint8Array|undefined
    if (!flags) continue
    const seen=new Set<number>()
    for (let j=0;j<batch.size;j++) {
      const i=batch.data[j]
      if (flags[i]===s+1 && !seen.has(i)) { seen.add(i); n++ }
    }
  }
  return n
}

export interface Box { x0:number; x1:number; z0:number; z1:number; y0:number; y1:number }
export const snapshot=(w:World,b:Box)=>{
  const out:number[]=[]
  for (let y=b.y0;y<=b.y1;y++) for (let z=b.z0;z<=b.z1;z++) for (let x=b.x0;x<=b.x1;x++) out.push(w.get(x,y,z),w.meta(x,y,z))
  return out.join(',')
}
/** Ticks until nothing is scheduled and two snapshots agree. Returns the ticks used, or -1 if never quiet. */
export function quiet(w:World,b:Box,max=60) {
  for (let t=1;t<=max;t++) {
    const before=snapshot(w,b)
    w.tick(0)
    if (scheduledCells(w)===0 && snapshot(w,b)===before) return t
  }
  return -1
}

// ---- slow reference ----
// Dust strength = max(source beside it or hanging on a stone beside it, linked dust - 1), recomputed from 0 until nothing changes.
const D=[[-1,0,0],[1,0,0],[0,-1,0],[0,1,0],[0,0,-1],[0,0,1]]
const SIDE=[4,1,5,0] // facing index to direction, north east south west
const k=(x:number,y:number,z:number)=>x+','+y+','+z
const attachSide=(m:number)=>(m&7)>5 ? 2 : m&7

export class Reference {
  dust=new Map<string,number>()
  private cells:number[][]=[]
  private linked=new Map<string,number[][]>()
  private joined=new Map<string,number>()
  constructor(private w:World,private box:Box) {
    for (let y=box.y0;y<=box.y1;y++) for (let z=box.z0;z<=box.z1;z++) for (let x=box.x0;x<=box.x1;x++)
      if (w.get(x,y,z)===B.spark_dust) this.cells.push([x,y,z])
  }
  private id(x:number,y:number,z:number) { return this.w.get(x,y,z) }
  private isDust(x:number,y:number,z:number) { return this.id(x,y,z)===B.spark_dust }
  private on(x:number,y:number,z:number) { return (this.w.meta(x,y,z)&8)!==0 }
  private links(x:number,y:number,z:number) {
    const key=k(x,y,z), have=this.linked.get(key)
    if (have) return have
    const out:number[][]=[]
    const roof=OPAQUE[this.id(x,y+1,z)]
    for (const d of [0,1,4,5]) {
      const a=x+D[d][0], c=z+D[d][2], id=this.id(a,y,c)
      if (id===B.spark_dust) out.push([a,y,c])
      else if (OPAQUE[id]) { if (!roof && this.isDust(a,y+1,c)) out.push([a,y+1,c]) }
      else if (this.isDust(a,y-1,c)) out.push([a,y-1,c])
    }
    this.linked.set(key,out)
    return out
  }
  /** Join bits north, east, south, west. Lines to levers, spark blocks and dust, and up or down to dust. */
  private joins(x:number,y:number,z:number) {
    const key=k(x,y,z), have=this.joined.get(key)
    if (have!==undefined) return have
    let bits=0
    const roof=OPAQUE[this.id(x,y+1,z)]
    for (let f=0;f<4;f++) {
      const d=SIDE[f], a=x+D[d][0], c=z+D[d][2], id=this.id(a,y,c)
      if (id===B.lever || id===B.button || id===B.pressure_plate || id===B.spark_block || id===B.spark_dust) bits|=1<<f
      else if (OPAQUE[id]) { if (!roof && this.isDust(a,y+1,c)) bits|=1<<f }
      else if (this.isDust(a,y-1,c)) bits|=1<<f
    }
    this.joined.set(key,bits)
    return bits
  }
  private points(x:number,y:number,z:number,d:number) {
    const j=this.joins(x,y,z), f=SIDE.indexOf(d)
    if (j===0) return true
    if (j&(1<<f)) return true
    return j===1<<((f+2)&3)
  }
  private fromSources(x:number,y:number,z:number) {
    let best=0
    for (const [dx,dy,dz] of D) {
      const a=x+dx, b=y+dy, c=z+dz, id=this.id(a,b,c)
      if ((id===B.lever || id===B.button) && this.on(a,b,c)) best=15
      if (id===B.spark_block) best=15
      // A lever or button that hangs on this stone reaches the dust through it.
      if (id===B.stone) for (let d=0;d<6;d++) {
        const e=a+D[d][0], f=b+D[d][1], g=c+D[d][2], on=this.id(e,f,g)
        if ((on===B.lever || on===B.button) && this.on(e,f,g) && attachSide(this.w.meta(e,f,g))===(d^1)) best=15
      }
    }
    return best
  }
  private charged(x:number,y:number,z:number) {
    if (this.id(x,y,z)!==B.stone) return false
    for (let d=0;d<6;d++) {
      const a=x+D[d][0], b=y+D[d][1], c=z+D[d][2], id=this.id(a,b,c)
      if ((id===B.lever || id===B.button) && this.on(a,b,c) && attachSide(this.w.meta(a,b,c))===(d^1)) return true
      if (id===B.spark_dust && (this.dust.get(k(a,b,c)) ?? 0)>0) {
        if (d===3) return true
        if (d!==2 && this.points(a,b,c,d^1)) return true
      }
    }
    return false
  }
  settle() {
    this.dust.clear()
    for (const [x,y,z] of this.cells) this.dust.set(k(x,y,z),0)
    for (let changed=true;changed;) {
      changed=false
      for (const [x,y,z] of this.cells) {
        let best=this.fromSources(x,y,z)
        for (const [a,b,c] of this.links(x,y,z)) best=Math.max(best,this.dust.get(k(a,b,c))!-1)
        if (best!==this.dust.get(k(x,y,z))) { this.dust.set(k(x,y,z),best); changed=true }
      }
    }
  }
  /** Is something powering the part at x,y,z? */
  power(x:number,y:number,z:number) {
    for (let d=0;d<6;d++) {
      const a=x+D[d][0], b=y+D[d][1], c=z+D[d][2], id=this.id(a,b,c), to=d^1
      if (id===B.stone) { if (this.charged(a,b,c)) return true }
      else if (id===B.spark_dust) {
        const s=this.dust.get(k(a,b,c)) ?? 0
        if (s>0 && (to===2 || to!==3 && this.points(a,b,c,to))) return true
      } else if (id===B.lever || id===B.button) { if (this.on(a,b,c)) return true }
      else if (id===B.spark_block) return true
    }
    return false
  }
  /** Compare the world with the settled state. Returns the first difference, or ''. */
  compare() {
    const w=this.w, b=this.box
    for (let y=b.y0;y<=b.y1;y++) for (let z=b.z0;z<=b.z1;z++) for (let x=b.x0;x<=b.x1;x++) {
      const id=w.get(x,y,z), m=w.meta(x,y,z)
      if (id===B.spark_dust) {
        if ((m&15)!==this.dust.get(k(x,y,z))) return `dust ${x},${y},${z} is ${m&15}, should be ${this.dust.get(k(x,y,z))}`
      } else if (id===B.spark_lamp) {
        if ((m&1)!==+this.power(x,y,z)) return `lamp ${x},${y},${z} is ${m&1}, should be ${+this.power(x,y,z)}`
      } else if (id===B.iron_trapdoor) {
        if (!!(m&16)!==this.power(x,y,z)) return `trapdoor ${x},${y},${z} bit is ${m&16}, should be ${+this.power(x,y,z)}`
      } else if (id===B.oak_door) {
        const lower=!(m&4), a=lower ? y : y-1
        const on=this.power(x,a,z) || this.id(x,a+1,z)===id && this.power(x,a+1,z)
        if (!!(m&16)!==on) return `door ${x},${y},${z} bit is ${m&16}, should be ${+on}`
      }
    }
    return ''
  }
}
