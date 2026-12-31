import { B, BLOCKS, FACING, OPAQUE, SOLID, WOODS, kind } from './blocks'
import { index, type Reader } from './chunk'
import { carries } from './shapes'
import { tree } from './trees'
import { precipitationAt } from './weather'
import { held, SIGNAL, tick, type Wire } from './signal'

interface Grid extends Reader, Wire {
  dislodged?:(x:number,y:number,z:number,id:number,meta:number)=>void
  seed: number
  set(x:number,y:number,z:number,id:number,meta?:number): boolean
  brightness(x:number,y:number,z:number,daylight?:boolean): number
  height(x:number,z:number): number
  loaded(x:number,z:number): boolean
}

export const DX=[-1,1,0,0,0,0], DY=[0,0,-1,1,0,0], DZ=[0,0,0,0,-1,1]
const horizontal=[0,1,4,5]
const saplings=WOODS.map(w=>B[w+'_sapling'])
const logs=WOODS.map(w=>B[w+'_log'])
const leaves=WOODS.map(w=>B[w+'_leaves'])

export function delay(id:number) {
  if (SIGNAL[id]) return 1
  if (id===B.water) return 5
  if (id===B.lava) return 20
  if (id===B.sand || id===B.gravel) return 2
  const shape=BLOCKS[id].shape
  return shape==='torch' || shape==='ladder' || shape==='picture' || shape==='lantern' || shape==='pot' || shape==='cross' || shape==='cake' || id===B.cactus || id===B.snow || id===B.carpet ? 1 : 0
}

// Liquid meta: 0 source, 1..7 (lava 1..3) distance, 8 falling column.
// Re-evaluate the best incoming path before sending flow. A cycle cannot sustain itself.
function incoming(w:Grid,x:number,y:number,z:number,id:number,max:number) {
  if (w.get(x,y+1,z)===id) return 8
  let best=max+1
  for (const d of horizontal) {
    const a=x+DX[d], b=z+DZ[d]
    if (w.get(a,y,b)!==id || !SOLID[w.get(a,y-1,b)]) continue
    best=Math.min(best,1+(w.meta(a,y,b)&7))
  }
  return best>max ? 0 : best
}

function flow(w:Grid,x:number,y:number,z:number,id:number,m:number) {
  const max=id===B.water ? 7 : 3
  if (m) {
    const best=incoming(w,x,y,z,id,max)
    if (!best) {
      w.set(x,y,z,0)
      return
    }
    if (best!==m) w.set(x,y,z,id,m=best)
  }
  const under=w.get(x,y-1,z), underMeta=w.meta(x,y-1,z)
  // Removing the floor wakes this cell but not its diagonal dependants.
  // If the feeder stays put, explicitly recheck the streams it used to supply.
  if (!SOLID[under]) for (const d of horizontal) {
    const a=x+DX[d], b=z+DZ[d]
    if (w.get(a,y,b)!==id || w.meta(a,y,b)!==(m&7)+1) continue
    const best=incoming(w,a,y,b,id,max)
    if (best!==w.meta(a,y,b)) w.set(a,y,b,best ? id : 0,best)
  }
  if (!under || BLOCKS[under].shape==='cross' || under===B.torch) {
    if (w.set(x,y-1,z,id,8) && under && id===B.water) w.dislodged?.(x,y-1,z,under,underMeta)
    return
  }
  const next=(m&7)+1
  if (!SOLID[under] || next>max) return
  for (const d of horizontal) {
    const a=x+DX[d], b=z+DZ[d], old=w.get(a,y,b), oldMeta=w.meta(a,y,b)
    if (!old || old===B.torch || BLOCKS[old].shape==='cross' ||
        old===id && (oldMeta&7)>next) {
      if (w.set(a,y,b,id,next) && old && old!==id && id===B.water) w.dislodged?.(a,y,b,old,oldMeta)
    }
  }
}

function supported(w:Grid,x:number,y:number,z:number,id:number,m:number,under:number) {
  // Torches: 0 floor, 1..4 attached to N,E,S,W. Ladder faces away from wall.
  if (id===B.ladder || id===B.wall_picture || id===B.torch && m) {
    const d=id===B.ladder || id===B.wall_picture ? FACING[m&3]^1 : FACING[(m-1)&3]
    return !w.loaded(x+DX[d],z+DZ[d]) || !!SOLID[w.get(x+DX[d],y,z+DZ[d])]
  }
  if (id===B.lantern && m&1) return carries(w.get(x,y+1,z),w.meta(x,y+1,z),2)
  if (id===B.lantern || id===B.flower_pot || id===B.carpet || id===B.cake) return carries(under,w.meta(x,y-1,z),3)
  if (id===B.cactus) return (under===B.sand || under===id) &&
    horizontal.every(d=>!SOLID[w.get(x+DX[d],y,z+DZ[d])])
  if (id===B.wheat || id===B.crops) return under===B.farmland
  const soil=under===B.dirt || under===B.grass || under===B.farmland
  if (id===B.sugar_cane) return under===id || (soil || under===B.sand) &&
    horizontal.some(d=>!w.loaded(x+DX[d],z+DZ[d]) || w.get(x+DX[d],y-1,z+DZ[d])===B.water)
  if (id===B.red_mushroom || id===B.brown_mushroom || id===B.torch || id===B.snow)
    return !!SOLID[under]
  return soil
}

/** Looks at a waiting cell. Returns the cost when it was a signal cell, else 0. */
export function scheduled(w:Grid,x:number,y:number,z:number) {
  const id=w.get(x,y,z), m=w.meta(x,y,z), under=w.get(x,y-1,z)
  if (SIGNAL[id]) {
    if (held(w,x,y,z,id,m)) return tick(w,x,y,z)
    if (w.set(x,y,z,0)) w.dislodged?.(x,y,z,id,m)
    return 1
  }
  if (id===B.water || id===B.lava) flow(w,x,y,z,id,m)
  else if (id===B.sand || id===B.gravel) {
    if (y>0 && !SOLID[under]) {
      const underMeta=w.meta(x,y-1,z)
      w.set(x,y,z,0,0)
      if (w.set(x,y-1,z,id,m) && under && BLOCKS[under].shape!=='liquid')
        w.dislodged?.(x,y-1,z,under,underMeta)
    }
  } else if (delay(id) && !supported(w,x,y,z,id,m,under)) {
    if (w.set(x,y,z,0)) w.dislodged?.(x,y,z,id,m)
  }
  return 0
}

const seen=new Uint8Array(4096), queue=new Uint16Array(4096)
function attached(w:Grid,x:number,y:number,z:number) {
  seen.fill(0)
  let end=1, start=0
  queue[0]=index(7,7,7)
  seen[queue[0]]=1
  while (start<end) {
    const p=queue[start++]
    for (let d=0;d<6;d++) {
      const i=(p&15)+DX[d], j=(p>>8)+DY[d], k=((p>>4)&15)+DZ[d]
      const q=index(i,j,k)
      if (seen[q]) continue
      if (!w.loaded(x+i-7,z+k-7)) return true
      const id=w.get(x+i-7,y+j-7,z+k-7)
      if (logs.includes(id)) return true
      if (seen[p]<6 && leaves.includes(id)) {
        seen[q]=seen[p]+1
        queue[end++]=q
      }
    }
  }
  return false
}

const fruitable=(b:number)=>b===B.dirt || b===B.grass || b===B.farmland
/** A ripe pumpkin or melon vine sets a fruit on one random side, if the ground there is right and none touches it. */
function vine(w:Grid,x:number,y:number,z:number,rng:()=>number) {
  const d=horizontal[Math.floor(rng()*4)], a=x+DX[d], c=z+DZ[d]
  if (!w.loaded(a,c) || w.get(a,y,c) || !fruitable(w.get(a,y-1,c))) return
  for (const e of horizontal) {
    if (!w.loaded(x+DX[e],z+DZ[e])) return
    const n=w.get(x+DX[e],y,z+DZ[e])
    if (n===B.pumpkin || n===B.melon) return
  }
  w.set(a,y,c,kind(w.meta(x,y,z))===3?B.pumpkin:B.melon,Math.floor(rng()*4))
}

/** Farmland under a body that landed after a fall (a jump counts, walking does not) turns to dirt. */
export function trample(w:Grid,p:{x:number,y:number,z:number,width:number},landed:number) {
  if (landed<=.75) return
  const r=p.width/2, y=Math.floor(p.y-.1)
  for (let x=Math.floor(p.x-r);x<=Math.floor(p.x+r-1e-6);x++)
    for (let z=Math.floor(p.z-r);z<=Math.floor(p.z+r-1e-6);z++)
      if (w.get(x,y,z)===B.farmland) w.set(x,y,z,B.dirt)
}

export function randomTick(w:Grid,x:number,y:number,z:number,rng:()=>number,raining=false) {
  const id=w.get(x,y,z), m=w.meta(x,y,z)
  if (id===B.farmland) {
    if (raining && m<7 && y+1>=w.height(x,z) && precipitationAt(w.seed,x,z,y)==='rain')
      w.set(x,y,z,B.farmland,7)
  } else if (id===B.grass) {
    if (OPAQUE[w.get(x,y+1,z)] || w.brightness(x,y+1,z)<4) w.set(x,y,z,B.dirt)
    else if (w.brightness(x,y+1,z)>=9) for (let n=0;n<4;n++) {
      const a=x+Math.floor(rng()*3)-1, b=y+Math.floor(rng()*5)-3, c=z+Math.floor(rng()*3)-1
      if (w.get(a,b,c)===B.dirt && !OPAQUE[w.get(a,b+1,c)] && w.brightness(a,b+1,c)>=4)
        w.set(a,b,c,B.grass)
    }
  } else if (id===B.wheat && m<7 && w.get(x,y-1,z)===B.farmland && w.brightness(x,y,z,true)>=9) {
    if (rng()<(w.meta(x,y-1,z) ? .65 : .25)) w.set(x,y,z,id,m+1)
  } else if (id===B.crops) {
    if (w.get(x,y-1,z)!==B.farmland) { if (w.set(x,y,z,0)) w.dislodged?.(x,y,z,id,m) }
    else if (w.brightness(x,y,z,true)<9) return
    else if ((m&7)===7) { if (kind(m)>2) vine(w,x,y,z,rng) }
    else if (rng()<(w.meta(x,y-1,z) ? .65 : .25)) w.set(x,y,z,id,m+1)
  } else if (leaves.includes(id) && !(m&1) && !attached(w,x,y,z)) {
    if (w.set(x,y,z,0)) w.dislodged?.(x,y,z,id,m)
  }
  else if (saplings.includes(id) && rng()<.3 && w.brightness(x,y,z)>=9 &&
           supported(w,x,y,z,id,m,w.get(x,y-1,z))) {
    const kind=saplings.indexOf(id)
    let room=true
    tree(w.seed,x,y,z,kind,(a,b,c)=>{
      const old=w.get(a,b,c)
      if (b>=128 || !w.loaded(a,c) || old && old!==id && !leaves.includes(old) && BLOCKS[old].shape!=='cross') room=false
    })
    if (room) tree(w.seed,x,y,z,kind,(a,b,c,t)=>w.set(a,b,c,t))
  }
}
