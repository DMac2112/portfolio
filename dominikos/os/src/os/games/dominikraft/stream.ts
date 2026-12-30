import { B } from './core/blocks'
import { Chunk, key, type Vec3 } from './core/chunk'
import { meshChunk } from './core/mesh'
import { decodeChunks, encodeChunks } from './core/save'
import type { World } from './core/world'
import type { Generated, Result } from './pool'
import type { Areas } from './saves'

export function nearby(cx:number,cz:number,r:number) {
  const tiles = []
  for (let i=-r;i<=r;i++) for (let j=-r;j<=r;j++) {
    const d = i*i+j*j
    if (d<=r*r) tiles.push({cx:cx+i,cz:cz+j,d})
  }
  return tiles.sort((a,b)=>a.d-b.d)
}

export interface Focus { x:number; z:number; radius:number; local:boolean }
export class Stream {
  private points:Focus[]=[]
  private local:ReturnType<typeof nearby>=[]
  private order: ReturnType<typeof nearby> = []
  private wanted = new Set<string>()
  private waiting = new Set<string>()
  private incoming = new Map<string,Generated | Chunk>()
  private failed = false
  private idle: MessagePort[]
  private pump = new MessageChannel()
  private pending = false
  private active = true
  private opening?:Set<string>
  private shown = new Set<string>()

  constructor(private w:World,ports:MessagePort[],readonly edits:Map<string,Uint8Array>,
              private send:(result:Result,buffers?:Transferable[])=>void,private ready:()=>void,
              readonly areas?:Areas) {
    this.idle = [...ports]
    this.pump.port1.onmessage = () => { this.pending=false; this.work() }
    for (const port of ports) port.onmessage = ({data}:MessageEvent<Generated>)=>{
      const k = key(data.cx,data.cz)
      this.waiting.delete(k)
      if (this.wanted.has(k)) this.incoming.set(k,data)
      this.idle.push(port)
      this.schedule()
    }
  }

  focus(points:readonly Focus[]) {
    if (points.length===this.points.length && points.every(({x,z,radius,local},i)=>{
      const old=this.points[i]
      return old.x===Math.floor(x/16) && old.z===Math.floor(z/16) && old.radius===radius && old.local===local
    })) return
    this.points=points.map(({x,z,radius,local})=>({x:Math.floor(x/16),z:Math.floor(z/16),radius,local}))
    const tiles=new Map<string,ReturnType<typeof nearby>[number]>()
    this.local=[]
    for (const {x,z,radius,local} of this.points) {
      const ring=nearby(x,z,radius)
      if (local) this.local=ring
      for (const tile of ring) {
        const k=key(tile.cx,tile.cz),old=tiles.get(k)
        if (!old || tile.d<old.d) tiles.set(k,tile)
      }
    }
    this.order=[...tiles.values()].sort((a,b)=>a.d-b.d)
    this.wanted=new Set(tiles.keys())
    this.w.mirror?.focus(this.wanted)
    const visible=new Set(this.local.map(t=>key(t.cx,t.cz)))
    for (const k of this.shown) if (!visible.has(k)) {
      this.shown.delete(k)
      const [cx,cz]=k.split(',').map(Number)
      this.send({type:'remove',cx,cz})
    }
    for (const k of this.incoming.keys()) if (!this.wanted.has(k)) this.incoming.delete(k)
    for (const [k,c] of this.w.chunks) if (!this.wanted.has(k)) {
      this.capture(k,c)
      this.w.unload(c.cx,c.cz)
    }
    this.schedule()
  }

  private capture(k:string,c:Chunk) {
    if (!c.modified) return
    this.edits.set(k,encodeChunks([c]))
    c.modified=false
  }
  save() {
    for (const [k,c] of this.w.chunks) this.capture(k,c)
    return new Map(this.edits)
  }
  committed(batch:Map<string,Uint8Array>) {
    for (const [k,bytes] of batch) {
      this.areas?.keys.add(k)
      // Eviction may already have captured a newer edit during the transaction.
      if (this.edits.get(k)===bytes) this.edits.delete(k)
    }
  }
  private async restore(k:string,areas:Areas) {
    this.waiting.add(k)
    for (let attempt=0;attempt<3;attempt++) {
      try {
        const bytes=await areas.read(k)
        const chunks=bytes && decodeChunks(bytes)
        if (chunks?.length===1 && key(chunks[0].cx,chunks[0].cz)===k) {
          if (this.wanted.has(k)) this.incoming.set(k,chunks[0])
          this.waiting.delete(k)
          this.schedule()
          return
        }
      } catch { /* Retry without ever requesting this tile from a generator. */ }
      if (attempt<2) await new Promise(resolve=>setTimeout(resolve,100*(attempt+1)))
    }
    if (!this.failed) this.send({type:'error'})
    this.failed=true
  }
  get removingWall() { return !!this.opening }
  open(player:Vec3) {
    const wall=this.w.wall
    if (wall) {
      const x=Math.floor(player.x),z=Math.floor(player.z)
      for (const [a,b] of [[wall.x0*16-1,z],[wall.x1*16,z],[x,wall.z0*16-1],[x,wall.z1*16]]) {
        if (Math.hypot(a-x,b-z)>16) continue
        const y=Math.min(Math.floor(player.y+1),this.w.height(a,b)-1)
        if (y>=0 && Math.abs(y-player.y)<16)
          this.send({type:'effect',effect:{kind:'break',at:{x:a,y,z:b},id:B.stone_bricks}})
      }
    }
    this.w.wall=undefined
    this.opening=new Set(this.w.chunks.keys())
    this.schedule()
  }

  enable(active:boolean) { this.active=active; if (active) this.schedule() }
  schedule() {
    if (this.pending || !this.active && !this.opening) return
    this.pending=true
    this.pump.port2.postMessage(null)
  }

  // Yield between meshes so input, saves and ticks can run while the ring fills.
  private work() {
    if (!this.active && !this.opening || this.failed) return
    let attached = false
    // The generator ports always return plain terrain. Only already attached
    // chunks need replacing, one per pump turn, in the current focus order.
    if (this.opening) {
      for (const {cx,cz} of this.order) {
        if (!this.w.chunks.get(key(cx,cz))?.readOnly) continue
        this.w.unload(cx,cz)
        this.w.load(cx,cz)
        attached=true
        break
      }
    } else for (const {cx,cz} of this.order) {
      const k = key(cx,cz)
      if (this.w.chunks.has(k) || this.waiting.has(k)) continue
      const data = this.incoming.get(k), saved = this.edits.get(k)
      // A host edit can overtake a generator job for previously pristine land.
      if (this.w.mirror && data && !(data instanceof Chunk) && this.areas?.keys.has(k)) {
        this.incoming.delete(k)
        void this.restore(k,this.areas)
      } else if (data || saved) {
        if (attached) continue
        this.incoming.delete(k)
        const chunk=saved ? decodeChunks(saved)[0] : data instanceof Chunk ? data : Object.assign(new Chunk(cx,cz),data)
        // attach uses modified to resume block updates in restored terrain.
        this.w.attach(chunk).modified=false
        attached=true
      } else if (this.areas?.keys.has(k)) {
        if (this.waiting.size+this.incoming.size<8) void this.restore(k,this.areas)
      } else if (this.idle.length && this.incoming.size<6) {
        this.waiting.add(k)
        this.idle.pop()!.postMessage([cx,cz])
      }
    }
    for (const {cx,cz,d} of this.local) {
      const k = key(cx,cz), c = this.w.chunks.get(k)
      if (!c || !c.dirty && this.shown.has(k) || this.opening && !this.opening.has(k)) continue
      // Coalesce seam changes until adjacent columns arrive.
      if (!this.opening && d>2 && this.incomplete(cx,cz)) continue
      const mesh = meshChunk(c,(a,b)=>this.w.chunks.get(key(a,b)))
      c.dirty=false
      // After the final replacement, redraw each remaining seam once. New
      // edits from a running game must not keep the opening job alive.
      if (!attached) this.opening?.delete(k)
      this.send({type:'mesh',cx,cz,mesh},[mesh.solid.buffer,mesh.cutout.buffer,mesh.transparent.buffer])
      this.shown.add(k)
      if (d<=2 && this.local.slice(0,9).every(t=>this.shown.has(key(t.cx,t.cz)))) this.ready()
      this.schedule()
      return
    }
    if (this.opening && !attached) {
      this.opening=undefined
      this.send({type:'opened'})
      if (this.active) this.schedule()
    } else if (attached) this.schedule()
  }

  private incomplete(cx:number,cz:number) {
    for (let a=cx-1;a<=cx+1;a++) for (let b=cz-1;b<=cz+1;b++) {
      const k = key(a,b)
      if (this.wanted.has(k) && !this.w.chunks.has(k)) return true
    }
    return false
  }
}
