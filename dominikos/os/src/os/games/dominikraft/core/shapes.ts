import { B, BLOCKS, FACING, SOLID } from './blocks'
import { attach, facing6 } from './signal'
import { RAIL_LIFT, railShape } from './rails'

// Groups of six: minimum xyz, maximum xyz, in sixteenths. Shared immutable geometry.
export const FULL=Uint8Array.of(0,0,0,16,16,16)
const empty=new Uint8Array()
const cache:Uint8Array[]=[]
const rails=[[6,9],[12,15]]
// One arm from the post toward side d (0 N, 1 E, 2 S, 3 W), w0..w1 wide.
const arm=(d:number,y0:number,y1:number,w0:number,w1:number)=>
  d===0 ? [w0,y0,0,w1,y1,6] : d===1 ? [10,y0,w0,16,y1,w1] : d===2 ? [w0,y0,10,w1,y1,16] : [0,y0,w0,6,y1,w1]
const waterHeight=[14,12,10,8,6,4,3,2]
const lavaHeight=[14,10,6,2]
function build(id:number,m:number) {
  const side=(face:number,w:number,y=0,h=16)=>{
    const a=FULL.slice(), axis=face>>1
    a[1]=y
    a[4]=h
    a[axis+(face&1 ? 0 : 3)]=face&1 ? 16-w : w
    return a
  }
  if (!id) return empty
  switch (BLOCKS[id].shape) {
    case 'slab': return Uint8Array.of(0,m&4 ? 8 : 0,0,16,m&4 ? 16 : 8,16)
    case 'stairs': {
      const a=new Uint8Array(12)
      a.set([0,m&4 ? 8 : 0,0,16,m&4 ? 16 : 8,16])
      a.set(side(FACING[m&3],8,m&4 ? 0 : 8,m&4 ? 8 : 16),6)
      return a
    }
    case 'door': return side(FACING[((m&3)+(m&8 ? 1 : 0))&3],3)
    case 'trapdoor': return m&8 ? side(FACING[m&3]^1,3) :
      Uint8Array.of(0,m&4 ? 13 : 0,0,16,m&4 ? 16 : 3,16)
    case 'fence': {
      // Post, then two rails toward each joined side (north, east, south, west).
      const a:number[]=[6,0,6,10,16,10]
      for (let d=0;d<4;d++) if (m>>d&1) for (const [y0,y1] of rails) a.push(...arm(d,y0,y1,7,9))
      return Uint8Array.from(a)
    }
    case 'pane': {
      // Thin post, an arm to each joined side. Alone: four 2px stubs, a plus. Parts do not overlap.
      const a:number[]=[7,0,7,9,16,9], n=m&15
      for (let d=0;d<4;d++) {
        const l=n>>d&1 ? 7 : n ? 0 : 2
        if (l) a.push(...(d===0 ? [7,0,7-l,9,16,7] : d===1 ? [9,0,7,9+l,16,9] : d===2 ? [7,0,9,9,16,9+l] : [7-l,0,7,7,16,9]))
      }
      return Uint8Array.from(a)
    }
    case 'lantern': return m&1 ? Uint8Array.of(5,4,5,11,13,11, 7,13,7,9,16,9) : Uint8Array.of(5,0,5,11,9,11, 6,9,6,10,11,10)
    case 'picture': return side(FACING[m&3]^1,1)
    case 'cake': return Uint8Array.of(1+2*Math.min(m,6),0,1,15,8,15)
    case 'carpet': return Uint8Array.of(0,0,0,16,1,16)
    // Desk 12 high, and the open book on it.
    case 'desk': return Uint8Array.of(0,0,0,16,12,16, 3,12,3,13,13,13)
    // Foot, narrow waist, wide flat top.
    case 'anvil': return Uint8Array.of(2,0,3,14,3,13, 5,3,5,11,8,11, 0,8,3,16,14,13)
    case 'pot': return Uint8Array.of(5,0,5,11,6,11)
    case 'gate': {
      // Facing 0,2 spans east-west, 1,3 north-south. Open leaves swing toward the facing side.
      const z=!!(m&1), a:number[]=[]
      const put=(u0:number,y0:number,v0:number,u1:number,y1:number,v1:number)=>
        a.push(...(z ? [v0,y0,u0,v1,y1,u1] : [u0,y0,v0,u1,y1,v1]))
      put(0,5,6,2,16,10)
      put(14,5,6,16,16,10)
      if (m&8) {
        const f=m&3, [v0,v1]=f===1 || f===2 ? [10,16] : [0,6]
        for (const [y0,y1] of rails) {
          put(0,y0,v0,2,y1,v1)
          put(14,y0,v0,16,y1,v1)
        }
      } else for (const [y0,y1] of rails) put(2,y0,7,14,y1,9)
      return Uint8Array.from(a)
    }
    case 'ladder': return side(FACING[m&3]^1,1)
    case 'bed': return Uint8Array.of(0,0,0,16,9,16)
    case 'farmland': return Uint8Array.of(0,0,0,16,15,16)
    case 'layer': return Uint8Array.of(0,0,0,16,2+2*(m&7),16)
    case 'liquid': {
      const h=id===B.water ? waterHeight[m&7] : lavaHeight[m&3]
      return m&8 ? FULL : Uint8Array.of(0,0,0,16,h,16)
    }
    case 'torch': {
      const a=Uint8Array.of(7,0,7,9,10,9)
      if (m) {
        const f=FACING[(m-1)&3], axis=f>>1
        a[axis]=f&1 ? 14 : 0
        a[axis+3]=a[axis]+2
        a[1]=3
        a[4]=13
      }
      return a
    }
    case 'rail': {
      // A thin mat for the pointer; a slope's box stands higher, and none of it stops a body.
      const s=railShape(id,m)
      return Uint8Array.of(0,0,0,16,s>1 && s<6 ? 12 : RAIL_LIFT+1,16)
    }
    case 'dust': return Uint8Array.of(0,0,0,16,1,16)
    case 'lever': {
      // Plate on the side it hangs on, then a stick that leans one way when on.
      const s=attach(m), a=s>>1, o=s&1 ? 13 : 0, w=a===0 ? 2 : 0, n=a===1 ? 2 : 1, t=a===1 ? 0 : 1
      const plate=[0,0,0,0,0,0], stick=[0,0,0,0,0,0]
      plate[a]=o; plate[a+3]=o+3
      plate[w]=4; plate[w+3]=12; plate[n]=5; plate[n+3]=11
      stick[a]=s&1 ? 6 : 3; stick[a+3]=stick[a]+7
      for (const k of [0,1,2]) if (k!==a) { stick[k]=7; stick[k+3]=9 }
      stick[t]=m&8 ? 8 : 3; stick[t+3]=stick[t]+5
      return Uint8Array.from([...plate,...stick])
    }
    case 'button': {
      const s=attach(m), a=s>>1, d=m&8 ? 1 : 2, w=a===0 ? 2 : 0, n=a===1 ? 2 : 1
      const b=[0,0,0,0,0,0]
      b[a]=s&1 ? 16-d : 0; b[a+3]=b[a]+d
      b[w]=5; b[w+3]=11; b[n]=6; b[n+3]=10
      return Uint8Array.from(b)
    }
    case 'plate': return Uint8Array.of(1,0,1,15,m&1 ? 1 : 2,15)
    case 'repeater': {
      // Slab and two posts along the facing; the back post slides with the delay.
      const d=FACING[m&3], x=d>>1===0, pos=d&1
      const post=(t0:number)=>{ const t=pos ? [t0,t0+2] : [14-t0,16-t0]; return x ? [t[0],2,7,t[1],6,9] : [7,2,t[0],9,6,t[1]] }
      return Uint8Array.from([0,0,0,16,2,16,...post(12),...post(2+2*((m>>2)&3))])
    }
    case 'piston': {
      if (!(m&8)) return FULL
      const f=facing6(m), a=f>>1, b=FULL.slice()
      b[a+(f&1 ? 3 : 0)]=f&1 ? 12 : 4
      return b
    }
    case 'head': {
      const f=facing6(m), a=f>>1, p=FULL.slice(), rod=FULL.slice()
      for (const k of [0,1,2]) if (k!==a) { rod[k]=6; rod[k+3]=10 }
      p[a]=f&1 ? 12 : 0; p[a+3]=f&1 ? 16 : 4
      rod[a]=f&1 ? 0 : 4; rod[a+3]=f&1 ? 12 : 16
      return Uint8Array.from([...p,...rod])
    }
    case 'cross': return Uint8Array.of(2,0,2,14,id===B.wheat ? 2+2*(m&7) : 14,14)
    default: return FULL
  }
}
export function boxes(id:number,meta:number) {
  return cache[id*256+meta] ??= build(id,meta)
}

const tall:Uint8Array[]=[]
// The parts on each outer face are disjoint, so their areas add up.
export function carries(id:number,m:number,face:number) {
  if (!SOLID[id] || id===B.snow && !m) return false
  const b=boxes(id,m), a=face>>1, edge=a+(face&1 ? 3 : 0)
  const side=a===0 ? 2 : 0
  let area=0
  for (let i=0;i<b.length;i+=6) {
    const gap=Math.abs(b[i+edge]-(face&1 ? 16 : 0))
    if (a===1) {
      if (gap<=2 && b[i]<8 && b[i+3]>8 && b[i+2]<8 && b[i+5]>8) return true
    } else if (!gap) area+=(b[i+4]-b[i+1])*(b[i+side+3]-b[i+side])
  }
  return area===256
}

function buildTall(id:number,m:number) {
  const shape=BLOCKS[id].shape
  if (shape==='fence') {
    const a:number[]=[6,0,6,10,24,10]
    for (let d=0;d<4;d++) if (m>>d&1) a.push(...arm(d,0,24,7,9))
    return Uint8Array.from(a)
  }
  if (shape==='rail') return empty
  if (shape==='gate') return m&8 ? empty : m&1 ? Uint8Array.of(6,0,0,10,24,16) : Uint8Array.of(0,0,6,16,24,10)
  return boxes(id,m)
}
/** What bodies bump into. Fences and closed gates stand 1.5 blocks high (values 0..24). */
export function hitBoxes(id:number,meta:number) {
  return tall[id*256+meta] ??= buildTall(id,meta)
}
