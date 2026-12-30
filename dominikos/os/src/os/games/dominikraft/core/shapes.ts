import { B, BLOCKS, FACING } from './blocks'

// Groups of six: minimum xyz, maximum xyz, in sixteenths. Shared immutable geometry.
export const FULL=Uint8Array.of(0,0,0,16,16,16)
const empty=new Uint8Array()
const cache:Uint8Array[]=[]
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
    case 'cross': return Uint8Array.of(2,0,2,14,id===B.wheat ? 2+2*(m&7) : 14,14)
    default: return FULL
  }
}
export function boxes(id:number,meta:number) {
  return cache[id*256+meta] ??= build(id,meta)
}
