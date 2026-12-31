import { rejoinAround } from './joins'
import { ABSORB, B, BLOCKS, emission, SOLID } from './blocks'
import { Chunk, index, key, VOLUME, type Vec3, type Reader } from './chunk'
import { generateChunk } from './gen'
import { relight, relightBorder, updateLight } from './light'
import { inside, rampart, type Wall } from './wall'
import { random } from './noise'
import { delay, DX, DY, DZ, scheduled, randomTick } from './simulation'
import { clearTimers, changedAt, SIGNAL, SIGNAL_STEP, type Hooks } from './signal'

const sideX=[-1,1,0,0], sideZ=[0,0,-1,1]
class Batch {
  data=new Uint16Array(32)
  size=0
  push(i:number) {
    if (this.size===this.data.length) {
      const next=new Uint16Array(this.size*2)
      next.set(this.data)
      this.data=next
    }
    this.data[this.size++]=i
  }
}

export class World implements Reader {
  readonly chunks=new Map<string,Chunk>()
  occupied?:(at:Vec3,id:number,m:number,mountsOnly?:boolean)=>boolean
  dislodged?:(x:number,y:number,z:number,id:number,meta:number)=>void
  // A mirror receives edits but never schedules liquid, gravity or growth.
  mirror?:{beforeAttach:(c:Chunk)=>void; focus:(keys:Set<string>)=>void}
  changed?:(x:number,y:number,z:number,id:number,meta:number,old:number,oldMeta:number)=>void
  time=0
  signals?:Hooks
  private parts=new Map<Chunk,Set<number>>()
  plates=0
  private track(c:Chunk,i:number,id:number,old=0) {
    if (id===B.pressure_plate) this.plates++
    if (old===B.pressure_plate) this.plates--
    let set=this.parts.get(c)
    if (SIGNAL[id]) {
      if (!set) this.parts.set(c,set=new Set())
      set.add(i)
    } else if (set?.delete(i) && !set.size) this.parts.delete(c)
  }
  // Dust can redirect through a solid block up to three cells from the seam.
  private wakeBorder(cx:number,cz:number) {
    if (!this.parts.size) return
    for (let dx=-1;dx<=1;dx++) for (let dz=-1;dz<=1;dz++) {
      if (!dx && !dz) continue
      const n=this.chunks.get(key(cx+dx,cz+dz)), parts=n && this.parts.get(n)
      if (!n || !parts) continue
      for (const i of parts) {
        const x=dx*16+(i&15), z=dz*16+((i>>4)&15)
        if (x>=-3 && x<=18 && z>=-3 && z<=18) this.schedule(n,i)
      }
    }
  }
  private rng:()=>number
  private pending=new WeakMap<Chunk,Uint8Array>()
  private wheel=Array.from({length:32},()=>new Map<Chunk,Batch>())
  constructor(readonly seed:number, private generate=generateChunk, readonly version=1, public wall?:Wall) {
    this.rng=random(seed)
  }

  load(cx:number,cz:number) {
    return this.chunks.get(key(cx,cz)) ?? this.attach(this.generate(this.seed,cx,cz,this.version))
  }

  attach(c:Chunk) {
    const {cx,cz}=c
    if (this.chunks.has(key(cx,cz))) throw new Error('Chunk already loaded')
    if (this.wall && !inside(this.wall,cx,cz)) {
      c.readOnly=true
      rampart(this.seed,this.wall,c)
    }
    this.mirror?.beforeAttach(c)
    this.chunks.set(key(cx,cz),c)
    for (let d=0;d<4;d++) {
      const n=c.neighbors[d]=this.chunks.get(key(cx+sideX[d],cz+sideZ[d]))
      if (n) n.neighbors[d^1]=c
    }
    relight([c])
    c.neighbors.forEach((n,d)=>{
      if (n) relightBorder(n,d^1)
    })
    this.invalidate(cx,cz)
    if (c.readOnly || this.mirror) return c
    // Resume suspended updates, including liquid fronts on either side of a seam.
    for (let i=0;i<VOLUME;i++) {
      const id=c.ids[i]
      if (!id) continue
      if (SIGNAL[id]) this.track(c,i,id)
      if (id===B.water || id===B.lava) {
        // A buried source cannot flow. Avoid scheduling whole oceans at startup.
        if (!c.meta[i] && (i&15)>0 && (i&15)<15 && (i&240)>0 && (i&240)<240 &&
            c.ids[i-1]===id && c.ids[i+1]===id && c.ids[i-16]===id &&
            c.ids[i+16]===id && c.ids[i-256]===id) continue
        this.schedule(c,i)
      } else if (c.modified || SIGNAL[id] || id===B.sand || id===B.gravel) this.schedule(c,i)
    }
    c.neighbors.forEach((n,d)=>{
      if (!n || n.readOnly) return
      for (let y=0;y<128;y++) for (let t=0;t<16;t++)
        this.schedule(n,256*y+(d<2 ? t*16+(1-d)*15 : t+(3-d)*240))
    })
    this.wakeBorder(cx,cz)
    return c
  }
  unload(cx:number,cz:number) {
    const c=this.chunks.get(key(cx,cz))
    if (!c) return
    this.chunks.delete(key(cx,cz))
    if (this.last===c) this.last=undefined
    for (const bucket of this.wheel) bucket.delete(c)
    this.pending.delete(c)
    clearTimers(c)
    const parts=this.parts.get(c)
    if (parts) for (const i of parts) if (c.ids[i]===B.pressure_plate) this.plates--
    this.parts.delete(c)
    this.wakeBorder(cx,cz)
    c.neighbors.forEach((n,d)=>{ if (n) n.neighbors[d^1]=undefined })
    c.neighbors.forEach((n,d)=>{ if (n) relightBorder(n,d^1) })
    c.neighbors.fill(undefined)
    this.invalidate(cx,cz)
    return c
  }

  private invalidate(cx:number,cz:number) {
    for (let x=cx-1;x<=cx+1;x++) for (let z=cz-1;z<=cz+1;z++) {
      const n=this.chunks.get(key(x,z))
      if (n) n.dirty=true
    }
  }
  drainChanged() {
    const out:Chunk[]=[]
    for (const c of this.chunks.values()) if (c.dirty) {
      c.dirty=false
      out.push(c)
    }
    return out
  }

  private last?:Chunk
  chunkAt(x:number,z:number) {
    const cx=x>>4, cz=z>>4
    if (this.last?.cx===cx && this.last.cz===cz) return this.last
    return this.last=this.chunks.get(key(cx,cz))
  }
  // Simulation, spawning and placement see only playable chunks. Rendering
  // and collision still read the entire linked terrain through get/chunkAt.
  loaded(x:number,z:number) { return this.chunkAt(x,z)?.readOnly===false }
  // Physics clips at the boundary even when the scenery is still in transit.
  canApproach(x:number,z:number) {
    return this.loaded(x,z) || !!this.wall && !inside(this.wall,x>>4,z>>4)
  }
  get(x:number,y:number,z:number) {
    return y<0 ? B.bedrock : y>=128 ? 0 : this.chunkAt(x,z)?.ids[index(x,y,z)] ?? 0
  }
  meta(x:number,y:number,z:number) { return this.chunkAt(x,z)?.meta[index(x,y,z)] ?? 0 }
  height(x:number,z:number) { return this.chunkAt(x,z)?.height[index(x,0,z)] ?? 0 }
  brightness(x:number,y:number,z:number,daylight=false) {
    const c=this.chunkAt(x,z), i=index(x,y,z)
    const sun=daylight ? Math.max(0,Math.min(1,.45+Math.sin(((.18+this.time/24000)%1)*Math.PI*2)*2.7)) : 1
    return y>=128 ? 15 : y<0 || !c ? 0 : Math.max(c.sky[i]*sun,c.light[i])
  }

  /** Integer coordinates. Simulation never generates terrain beyond the loaded area. */
  set(x:number,y:number,z:number,id:number,m=0) {
    const c=this.chunkAt(x,z), i=index(x,y,z)
    if (!c || c.readOnly || y<0 || y>=128 || !BLOCKS[id] || c.ids[i]===id && c.meta[i]===m) return false
    const oldId=c.ids[i], oldMeta=c.meta[i]
    // A replacement must wait for its own delay even if a faster block was pending.
    if (id!==oldId) {
      const flags=this.pending.get(c)
      if (flags) flags[i]=0
    }
    c.ids[i]=id
    c.meta[i]=m
    c.dirty=true
    if (!this.mirror) c.modified=true
    this.changed?.(x,y,z,id,m,oldId,oldMeta)
    if (ABSORB[oldId]!==ABSORB[id] || emission(oldId,oldMeta)!==emission(id,m) || SOLID[oldId]!==SOLID[id])
      updateLight(c,i)
    if (!(x&15) || (x&15)===15 || !(z&15) || (z&15)===15) this.invalidate(c.cx,c.cz)
    if (id!==oldId) rejoinAround(this,x,y,z,id,oldId)
    if (this.mirror) return true
    this.schedule(c,i)
    for (let d=0;d<6;d++) {
      const a=x+DX[d], b=y+DY[d], t=z+DZ[d], n=this.chunkAt(a,t)
      if (n && !n.readOnly && b>=0 && b<128) this.schedule(n,index(a,b,t))
    }
    if (id!==oldId && (SIGNAL[id] || SIGNAL[oldId])) this.track(c,i,id,oldId)
    if (this.parts.size || SIGNAL[oldId]) changedAt(this,x,y,z,id,oldId)
    return true
  }

  /** Looks at a signal cell again after `wait` steps (at most 31). Other cells are left alone. */
  wake(x:number,y:number,z:number,wait=1) {
    const c=this.chunkAt(x,z)
    if (!c || c.readOnly || this.mirror || y<0 || y>=128) return
    const i=index(x,y,z)
    if (SIGNAL[c.ids[i]]) this.schedule(c,i,Math.max(1,Math.min(31,wait)))
  }

  private schedule(c:Chunk,i:number,wait=delay(c.ids[i])) {
    if (!wait) return
    let flags=this.pending.get(c)
    if (!flags) this.pending.set(c,flags=new Uint8Array(VOLUME))
    const slot=(this.time+wait)&31
    if (flags[i] && ((flags[i]-1-this.time)&31)<=wait) return
    flags[i]=slot+1
    const bucket=this.wheel[slot]
    let batch=bucket.get(c)
    if (!batch) bucket.set(c,batch=new Batch())
    batch.push(i)
  }
  tick(randomPerSection=3, raining=false) {
    const slot=++this.time&31, bucket=this.wheel[slot], later=(slot+1)&31
    let spent=0
    for (const [c,batch] of bucket) {
      const flags=this.pending.get(c)!
      for (let j=0;j<batch.size;j++) {
        const i=batch.data[j]
        if (flags[i]!==slot+1) continue
        if (spent>=SIGNAL_STEP && SIGNAL[c.ids[i]]) {
          flags[i]=later+1
          let next=this.wheel[later].get(c)
          if (!next) this.wheel[later].set(c,next=new Batch())
          next.push(i)
          continue
        }
        flags[i]=0
        spent+=scheduled(this,c.cx*16+(i&15),i>>8,c.cz*16+((i>>4)&15))
      }
    }
    bucket.clear()
    for (const c of this.chunks.values()) if (!c.readOnly) for (let s=0;s<8;s++)
      for (let n=0;n<randomPerSection;n++) {
        const i=s*4096+Math.floor(this.rng()*4096)
        if (c.ids[i]) randomTick(this,c.cx*16+(i&15),i>>8,c.cz*16+((i>>4)&15),this.rng,raining)
      }
  }

  explode(x:number,y:number,z:number,radius=4) {
    let count=0
    for (let a=Math.floor(x-radius);a<=x+radius;a++)
      for (let b=Math.floor(y-radius);b<=y+radius;b++)
        for (let t=Math.floor(z-radius);t<=z+radius;t++) {
          const id=this.get(a,b,t), h=BLOCKS[id].hardness
          if (!id || h<0 || h>=radius*2) continue
          const d=Math.hypot(a+.5-x,b+.5-y,t+.5-z)
          if (d+h*.22<radius*(.8+.2*this.rng()) && this.set(a,b,t,0)) count++
        }
    return count
  }
}
