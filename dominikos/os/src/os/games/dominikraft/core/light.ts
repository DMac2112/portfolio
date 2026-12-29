import { ABSORB, emission, SOLID } from './blocks'
import { Chunk, VOLUME } from './chunk'

// Recompute only the vertical beam. Sideways sky always decays at least one step.
function column(c: Chunk, p: number, reset: boolean, add?: (c: Chunk, i: number) => void) {
  let beam=15, height=0
  for (let i=p+32512;i>=0;i-=256) {
    const id=c.ids[i]
    if (!height && SOLID[id]) height=(i>>8)+1
    beam=Math.max(0,beam-ABSORB[id])
    if (reset) {
      c.sky[i]=beam
      c.light[i]=emission(id,c.meta[i])
    } else if (c.direct[i]!==beam) add!(c,i)
    c.direct[i]=beam
  }
  c.height[p]=height
}

const step = [-1,1,-16,16,-256,256]
const wrap = [15,-15,240,-240]
function edge(i: number,d: number) {
  switch (d) {
    case 0: return !(i&15)
    case 1: return (i&15)===15
    case 2: return !(i&240)
    case 3: return (i&240)===240
    default: return false
  }
}

// A halo samples across edges even when the neighbour's own light did not change.
function markHalo(c:Chunk,i:number) {
  const x=(i&15)===0 ? 0 : (i&15)===15 ? 1 : -1
  const z=(i&240)===0 ? 2 : (i&240)===240 ? 3 : -1
  if (x>=0 && c.neighbors[x]) c.neighbors[x]!.dirty=true
  if (z>=0 && c.neighbors[z]) c.neighbors[z]!.dirty=true
  if (x>=0 && z>=0) {
    const d=c.neighbors[x]?.neighbors[z] ?? c.neighbors[z]?.neighbors[x]
    if (d) d.dirty=true
  }
}

// A FIFO of packed (chunk slot, local index) pairs. The pending bit is cleared
// before relaxation so removal waves can revisit a cell until all stale light dies.
class Flood {
  private chunks: Chunk[]=[]
  private slots=new Map<Chunk,number>()
  private pending: Uint8Array[]=[]
  private queue=new Uint32Array(4096)
  private head=0
  private tail=0

  add=(c: Chunk,i: number) => {
    let slot=this.slots.get(c)
    if (slot===undefined) {
      slot=this.chunks.push(c)-1
      this.slots.set(c,slot)
      this.pending[slot] ??= new Uint8Array(VOLUME)
    }
    const flags=this.pending[slot]
    if (flags[i]) return
    flags[i]=1
    if (this.tail===this.queue.length) {
      if (this.head>this.tail/2) {
        this.queue.copyWithin(0,this.head,this.tail)
        this.tail-=this.head
        this.head=0
      } else {
        const next=new Uint32Array(this.tail*2)
        next.set(this.queue)
        this.queue=next
      }
    }
    this.queue[this.tail++]=(slot<<15)|i
  }

  run() {
    while (this.head<this.tail) {
      const code=this.queue[this.head++], slot=code>>>15, i=code&32767
      this.pending[slot][i]=0
      const c=this.chunks[slot], id=c.ids[i], loss=Math.max(1,ABSORB[id])
      let sky=c.direct[i], light=emission(id,c.meta[i])
      if (loss<15) for (let d=0;d<6;d++) {
        const across=edge(i,d), n=across ? c.neighbors[d] : c
        const j=i+(across ? wrap[d] : step[d])
        if (!n || j<0 || j>=VOLUME) continue
        sky=Math.max(sky,n.sky[j]-loss)
        light=Math.max(light,n.light[j]-loss)
      }
      if (sky===c.sky[i] && light===c.light[i]) continue
      c.sky[i]=sky
      c.light[i]=light
      c.dirty=true
      markHalo(c,i)
      for (let d=0;d<6;d++) {
        const across=edge(i,d), n=across ? c.neighbors[d] : c
        const j=i+(across ? wrap[d] : step[d])
        if (n && j>=0 && j<VOLUME && ABSORB[n.ids[j]]<15) this.add(n,j)
      }
    }
    this.head=this.tail=this.chunks.length=0
    this.slots.clear()
  }
}
const flood=new Flood()

export function updateLight(c: Chunk,i: number) {
  column(c,i&255,false,flood.add)
  flood.add(c,i)
  flood.run()
}

function seed(c: Chunk) {
  for (let i=0;i<VOLUME;i++) {
    const loss=Math.max(1,ABSORB[c.ids[i]])
    if (loss===15) continue
    for (let d=0;d<6;d++) {
      const across=edge(i,d), n=across ? c.neighbors[d] : c
      const j=i+(across ? wrap[d] : step[d])
      if (!n || j<0 || j>=VOLUME) continue
      if (n.sky[j]>c.sky[i]+loss || n.light[j]>c.light[i]+loss) {
        flood.add(c,i)
        break
      }
    }
  }
}

/** Rebuild the entire connected set, or initialise a newly linked chunk. */
export function relight(chunks: Iterable<Chunk>) {
  const all=Array.from(chunks)
  for (const c of all) {
    c.dirty=true
    for (let p=0;p<256;p++) column(c,p,true)
  }
  for (const c of all) seed(c)
  flood.run()
}
export function relightBorder(c: Chunk,d: number) {
  for (let y=0;y<128;y++) for (let t=0;t<16;t++) {
    const i=y*256+(d<2 ? t*16+d*15 : t+(d-2)*240)
    flood.add(c,i)
  }
  flood.run()
}
