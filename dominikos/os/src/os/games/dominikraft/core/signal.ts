// Spark signals: strength 0-15. Each signal cell is looked at only when it or something near it changed.
//
// Meta, low bits (bits 4-7 kind for button and plate):
//  spark_dust   0-3 strength
//  lever        0-2 side it hangs on (0 -X,1 +X,2 below,3 above,4 -Z,5 +Z), 3 on
//  button       as lever, 3 pressed
//  plate        0 pressed
//  spark_torch  0-2 as torch (0 floor, 1-4 wall), 3 out, 4-7 seconds of rest left after flickering
//  repeater     0-1 facing it sends to, 2-3 delay-1, 4 on
//  spark_lamp   0 lit
//  doors, trapdoors, gates: bit 4 remembers the signal they last followed
//  note_block   0-4 pitch 0-24, 5 sounding
//  piston       0-2 facing (as lever), 3 out. piston_head 0-2 facing, 3 sticky
//  dispenser    0-2 facing, 3 fired
//  rails        see rails.ts: driving rails follow a powered one along their line, feeling rails give signal while on
//
// Rules (a plain block is solid, opaque, whole and none of the above):
//  A source (lever, button, plate, spark block, lit torch, repeater front) powers dust and parts beside it.
//  Dust takes the best of its sources and of linked dust minus one. It links to dust beside, one up
//  (nothing opaque above it) or one down (nothing opaque beside it), and points to what it joins.
//  A plain block is charged by a lever or button on it, a pressed plate on it, a lit torch under it,
//  a repeater facing it, or live dust on it or pointing into it. A charged block powers parts beside
//  it, and dust too unless only dust charges it. A torch goes out while the block it hangs on is charged.
import { B, BLOCKS, FACING, OPAQUE, SOLID, farmMeta, kind } from './blocks'
import { index, type Reader } from './chunk'
import { DRIVE_REACH, FEEL_TICKS, lineNext, isRail, meet, railMeta, railShape } from './rails'

export interface Hooks {
  /** Somebody (stone plate) or something (wooden plate) stands on this plate. */
  pressing?(x:number,y:number,z:number,wood:boolean):boolean
  note?(x:number,y:number,z:number,pitch:number,sound:string):void
  ignite?(x:number,y:number,z:number):void
  dispense?(x:number,y:number,z:number,face:number):void
  /** A piston moves: tick in signal.ts asks pistons.ts. */
  piston?(x:number,y:number,z:number,out:boolean):void
}
export interface Wire extends Reader {
  readonly time:number
  chunkAt(x:number,z:number):object|undefined
  set(x:number,y:number,z:number,id:number,m?:number):boolean
  loaded(x:number,z:number):boolean
  wake(x:number,y:number,z:number,wait?:number):void
  signals?:Hooks
}

const DX=[-1,1,0,0,0,0], DY=[0,0,-1,1,0,0], DZ=[0,0,0,0,-1,1]
const SIDES=[0,1,4,5]
/** Cost a single step may spend on signal cells; the rest waits for the next step, in order. */
export const SIGNAL_STEP=4096
export const BUTTON_TICKS=[20,30], PLATE_TICKS=10, TORCH_TICKS=2
/** A torch that changes this often within FLICKER_TICKS rests for TORCH_REST seconds. */
export const FLICKERS=8, FLICKER_TICKS=60, TORCH_REST=15

const doorish=(id:number)=>{ const s=BLOCKS[id].shape; return s==='door' || s==='trapdoor' || s==='gate' }
/** 1 for every block this file looks after. */
export const SIGNAL=Uint8Array.from(BLOCKS,b=>+(b.id>=B.spark_dust || b.id===B.tnt || doorish(b.id)))
/** A plain block: can be charged. */
export const PLAIN=Uint8Array.from(BLOCKS,b=>+(b.shape==='cube' && b.solid && b.opaque && !SIGNAL[b.id]))

export const attach=(m:number)=>(m&7)>5 ? 2 : m&7
export const torchSide=(m:number)=>(m&7) ? FACING[((m&7)-1)&3] : 2
export const repeaterFace=(m:number)=>FACING[m&3]
export const repeaterTicks=(m:number)=>2*(((m>>2)&3)+1)
export const facing6=(m:number)=>(m&7)>5 ? 3 : m&7
export const pitch=(m:number)=>(m&31)>24 ? 0 : m&31

const isDust=(id:number)=>id===B.spark_dust
/** Dust draws a line toward these. */
function connects(id:number,m:number,d:number) {
  if (id===B.repeater) return (repeaterFace(m)>>1)===(d>>1)
  return id===B.lever || id===B.button || id===B.pressure_plate || id===B.feeling_rail || id===B.spark_torch || id===B.spark_block || isDust(id)
}

/** Dust cells linked to the dust at x,y,z, written into out as x,y,z triples. Returns the count. */
export function links(w:Reader,x:number,y:number,z:number,out:number[]) {
  let n=0
  const roof=OPAQUE[w.get(x,y+1,z)]
  for (const d of SIDES) {
    const a=x+DX[d], c=z+DZ[d], id=w.get(a,y,c)
    if (isDust(id)) { out[n++]=a; out[n++]=y; out[n++]=c; continue }
    if (!roof && OPAQUE[id] && isDust(w.get(a,y+1,c))) { out[n++]=a; out[n++]=y+1; out[n++]=c }
    else if (!OPAQUE[id] && isDust(w.get(a,y-1,c))) { out[n++]=a; out[n++]=y-1; out[n++]=c }
  }
  return n/3
}

/** Join bits of dust, north, east, south, west in bits 0-3 (as fences); bits 4-7 the same sides climbing up. */
export function dustJoins(w:Reader,x:number,y:number,z:number) {
  let bits=0
  const roof=OPAQUE[w.get(x,y+1,z)]
  for (let f=0;f<4;f++) {
    const d=FACING[f], a=x+DX[d], c=z+DZ[d], id=w.get(a,y,c)
    if (connects(id,w.meta(a,y,c),d)) bits|=1<<f
    else if (!roof && OPAQUE[id] && isDust(w.get(a,y+1,c))) bits|=17<<f
    else if (!OPAQUE[id] && isDust(w.get(a,y-1,c))) bits|=1<<f
  }
  return bits
}
/** Does dust at x,y,z point toward side d (one of SIDES)? Alone it points everywhere; one join, both ways. */
function points(w:Reader,x:number,y:number,z:number,d:number) {
  const j=dustJoins(w,x,y,z)&15, f=FACING.indexOf(d)
  if (!j) return true
  if (j&1<<f) return true
  return j===1<<((f+2)&3)
}

/** What the source at a,b,c gives its neighbour toward d, not counting dust or charged blocks. */
function sourceTo(id:number,m:number,d:number) {
  if (id===B.lever || id===B.button) return m&8 ? 15 : 0
  if (id===B.pressure_plate) return m&1 ? 15 : 0
  if (id===B.feeling_rail) return m&8 ? 15 : 0
  if (id===B.spark_block) return 15
  if (id===B.spark_torch) return m&8 || torchSide(m)===d ? 0 : 15
  if (id===B.repeater) return m&16 && repeaterFace(m)===d ? 15 : 0
  return 0
}

/** A plain block here is charged (strong: by more than dust, which is what it passes on to dust). */
export function charged(w:Reader,x:number,y:number,z:number,strong=false) {
  if (!PLAIN[w.get(x,y,z)]) return false
  for (let d=0;d<6;d++) {
    const a=x+DX[d], b=y+DY[d], c=z+DZ[d], id=w.get(a,b,c)
    if (id<B.spark_dust) continue
    const m=w.meta(a,b,c)
    if (id===B.lever || id===B.button) { if (m&8 && attach(m)===(d^1)) return true }
    else if (id===B.pressure_plate) { if (m&1 && d===3) return true }
    else if (id===B.feeling_rail) { if (m&8 && d===3) return true }
    else if (id===B.spark_torch) { if (!(m&8) && d===2) return true }
    else if (id===B.repeater) { if (m&16 && repeaterFace(m)===(d^1)) return true }
    else if (!strong && isDust(id) && m&15 && (d===3 || d!==2 && points(w,a,b,c,d^1))) return true
  }
  return false
}

/** Power the cell at a,b,c sends toward d, counting dust and charged blocks: what parts react to. */
function feeds(w:Reader,a:number,b:number,c:number,d:number) {
  const id=w.get(a,b,c)
  if (PLAIN[id]) return charged(w,a,b,c) ? 15 : 0
  if (id<B.spark_dust) return 0
  const m=w.meta(a,b,c)
  if (isDust(id)) return d===2 || d!==3 && points(w,a,b,c,d) ? m&15 : 0
  return sourceTo(id,m,d)
}

/** Some neighbour of x,y,z powers it (skip: a side that does not count). */
export function powered(w:Reader,x:number,y:number,z:number,skip=-1) {
  for (let d=0;d<6;d++)
    if (d!==skip && feeds(w,x+DX[d],y+DY[d],z+DZ[d],d^1)) return true
  return false
}
function doorPowered(w:Reader,x:number,y:number,z:number,id:number,m:number) {
  if (powered(w,x,y,z)) return true
  if (BLOCKS[id].shape!=='door') return false
  const o=m&4 ? y-1 : y+1
  return w.get(x,o,z)===id && powered(w,x,o,z)
}

/** Strength dust here would take from its sources alone. */
function input(w:Reader,x:number,y:number,z:number) {
  let best=0
  for (let d=0;d<6;d++) {
    const a=x+DX[d], b=y+DY[d], c=z+DZ[d], id=w.get(a,b,c)
    if (id>=B.spark_dust) best=Math.max(best,sourceTo(id,w.meta(a,b,c),d^1))
    else if (charged(w,a,b,c,true)) return 15
  }
  return best
}
const scratch:number[]=[]
/** Strength dust here should have, judged by its neighbours as they are now. */
function wanted(w:Reader,x:number,y:number,z:number) {
  let best=input(w,x,y,z)
  const n=links(w,x,y,z,scratch)
  for (let i=0;i<n;i++) best=Math.max(best,(w.meta(scratch[i*3],scratch[i*3+1],scratch[i*3+2])&15)-1)
  return best
}

// Like light: a drop first clears every cell that leaned on the old value, then the cells still fed
// (sources and stronger neighbours) flood back in. A rise only floods. Nothing outside is trusted
// beyond its own strength, so several changes at once settle in turn.
const value=new Map<number,number>()
const QX:number[]=[], QY:number[]=[], QZ:number[]=[], QV:number[]=[]
const SX:number[]=[], SY:number[]=[], SZ:number[]=[]
function solve(w:Wire,x:number,y:number,z:number,want:number) {
  // Clear and refill each reach at most 15 steps. Pack offsets, not world coordinates.
  const cell=(a:number,b:number,c:number)=>((a-x+64)*128+c-z+64)*128+b
  const strength=(a:number,b:number,c:number)=>value.get(cell(a,b,c)) ?? w.meta(a,b,c)&15
  value.clear()
  let seeds=0, cost=0
  const seed=(a:number,b:number,c:number)=>{ SX[seeds]=a; SY[seeds]=b; SZ[seeds++]=c }
  const old=w.meta(x,y,z)&15
  if (want<old) {
    let n=1
    QX[0]=x; QY[0]=y; QZ[0]=z; QV[0]=old
    value.set(cell(x,y,z),0)
    for (let i=0;i<n;i++) {
      const k=links(w,QX[i],QY[i],QZ[i],scratch)
      cost+=k+1
      for (let j=0;j<k;j++) {
        const a=scratch[j*3], b=scratch[j*3+1], c=scratch[j*3+2]
        if (!w.loaded(a,c)) continue
        const u=strength(a,b,c)
        if (!u) continue
        if (u<QV[i]) { value.set(cell(a,b,c),0); QX[n]=a; QY[n]=b; QZ[n]=c; QV[n++]=u }
        else seed(a,b,c)
      }
    }
    for (let i=0;i<n;i++) {
      const s=input(w,QX[i],QY[i],QZ[i])
      if (s) { value.set(cell(QX[i],QY[i],QZ[i]),s); seed(QX[i],QY[i],QZ[i]) }
    }
  } else {
    value.set(cell(x,y,z),want)
    seed(x,y,z)
  }
  for (let i=0;i<seeds;i++) {
    const v=strength(SX[i],SY[i],SZ[i])-1
    if (v<=0) continue
    const k=links(w,SX[i],SY[i],SZ[i],scratch)
    cost+=k+1
    for (let j=0;j<k;j++) {
      const a=scratch[j*3], b=scratch[j*3+1], c=scratch[j*3+2]
      if (w.loaded(a,c) && strength(a,b,c)<v) { value.set(cell(a,b,c),v); seed(a,b,c) }
    }
  }
  for (const [key,v] of value) {
    const b=key&127, zz=z+((key>>7)&127)-64, xx=x+(key>>14)-64
    if ((w.meta(xx,b,zz)&15)!==v) w.set(xx,b,zz,B.spark_dust,v)
  }
  return cost
}

/** Wakes what may depend on the output at x,y,z: its neighbours and theirs behind plain blocks. */
export function stir(w:Wire,x:number,y:number,z:number) {
  for (let d=0;d<6;d++) {
    const a=x+DX[d], b=y+DY[d], c=z+DZ[d]
    w.wake(a,b,c)
    if (PLAIN[w.get(a,b,c)]) for (let e=0;e<6;e++) if (e!==(d^1)) w.wake(a+DX[e],b+DY[e],c+DZ[e])
  }
}

/** After the block at x,y,z changed (World.set): wake what its change may reach. */
export function changedAt(w:Wire,x:number,y:number,z:number,id:number,old:number) {
  if (id!==old && SIGNAL[old]) {
    forget(w,x,y,z)
    flicks.get(owner(w,x,z))?.delete(index(x,y,z))
  }
  if (SIGNAL[id] | SIGNAL[old] | PLAIN[id] | PLAIN[old]) stir(w,x,y,z)
  if (id===B.driving_rail || old===B.driving_rail) wakeLine(w,x,y,z)
  // The joins of dust nearby may differ now, and with them what it points into.
  if (id!==old) for (const d of SIDES) for (let e=-1;e<=1;e++)
    if (isDust(w.get(x+DX[d],y+e,z+DZ[d]))) stir(w,x+DX[d],y+e,z+DZ[d])
}
/** Wakes the driving rails on the lines through x,y,z, as far as power can travel. */
function wakeLine(w:Wire,x:number,y:number,z:number) {
  for (let d=0;d<4;d++) {
    let at:[number,number,number]|null=[x,y,z]
    for (let i=0;i<DRIVE_REACH && (at=lineNext(w,...at,d));i++) w.wake(...at)
  }
}
/** Meta a saved or sent cell may have: a byte nobody knows becomes the plain one. */
export const cellMeta=(id:number,m:number)=>signalMeta(id,farmMeta(id,m))

// Due times of waiting cells: a button let go, a repeater or torch about to change. Kept per world, not
// saved: after loading every signal cell is looked at again and starts its wait afresh.
const owner=(w:Wire,x:number,z:number)=>w.chunkAt(x,z) ?? w
const timers=new WeakMap<object,Map<number,number>>()
const flicks=new WeakMap<object,Map<number,number[]>>()
export function clearTimers(area:object) {
  timers.delete(area)
  flicks.delete(area)
}
function due(w:Wire,x:number,y:number,z:number,wait:number) {
  let t=timers.get(owner(w,x,z))
  if (!t) timers.set(owner(w,x,z),t=new Map())
  const key=index(x,y,z), at=t.get(key)
  if (at===undefined) { t.set(key,w.time+wait); w.wake(x,y,z,Math.min(wait,31)); return false }
  if (w.time>=at) { t.delete(key); return true }
  w.wake(x,y,z,Math.min(at-w.time,31))
  return false
}
const waiting=(w:Wire,x:number,y:number,z:number)=>!!timers.get(owner(w,x,z))?.has(index(x,y,z))
function forget(w:Wire,x:number,y:number,z:number) { timers.get(owner(w,x,z))?.delete(index(x,y,z)) }

/** Can this signal block stay here? (its support is there, or the side is not loaded) */
export function held(w:Wire,x:number,y:number,z:number,id:number,m:number) {
  const on=(d:number)=>!w.loaded(x+DX[d],z+DZ[d]) || !!SOLID[w.get(x+DX[d],y+DY[d],z+DZ[d])]
  if (id===B.lever || id===B.button) return on(attach(m))
  if (id===B.spark_torch) return on(torchSide(m))
  if (id===B.spark_dust || id===B.pressure_plate || id===B.repeater || isRail(id)) return on(2) && OPAQUE[w.get(x,y-1,z)]===1
  return true
}

/** Looks at one signal cell. Returns what it cost. */
export function tick(w:Wire,x:number,y:number,z:number) {
  const id=w.get(x,y,z), m=w.meta(x,y,z)
  if (id===B.spark_dust) {
    const want=wanted(w,x,y,z)
    return want===(m&15) ? 1 : solve(w,x,y,z,want)
  }
  if (id===B.button) {
    if (m&8 && due(w,x,y,z,BUTTON_TICKS[kind(m)&1])) w.set(x,y,z,id,m&~8)
  } else if (id===B.pressure_plate) {
    const on=!!w.signals?.pressing?.(x,y,z,(kind(m)&1)===1)
    if (on) {
      forget(w,x,y,z)
      due(w,x,y,z,PLATE_TICKS)
      if (!(m&1)) w.set(x,y,z,id,m|1)
    } else if (m&1 && due(w,x,y,z,PLATE_TICKS)) w.set(x,y,z,id,m&~1)
  } else if (id===B.driving_rail) return drive(w,x,y,z,m)
  else if (id===B.feeling_rail) {
    if (m&8 && due(w,x,y,z,FEEL_TICKS)) w.set(x,y,z,id,m&~8)
  } else if (id===B.spark_torch) torch(w,x,y,z,m)
  else if (id===B.repeater) {
    const want=feeds(w,x-DX[repeaterFace(m)],y,z-DZ[repeaterFace(m)],repeaterFace(m))>0
    // A waiting change always happens, so a pulse shorter than the delay still comes out whole.
    if ((want!==!!(m&16) || waiting(w,x,y,z)) && due(w,x,y,z,repeaterTicks(m))) w.set(x,y,z,id,m^16)
  } else if (id===B.spark_lamp) {
    const on=powered(w,x,y,z)
    if (on!==!!(m&1)) w.set(x,y,z,id,on ? 1 : 0)
  } else if (doorish(id)) {
    const on=doorPowered(w,x,y,z,id,m)
    if (on!==!!(m&16) || (id===B.iron_door || id===B.iron_trapdoor) && on!==!!(m&8)) {
      const next=on ? m|24 : m&~24
      w.set(x,y,z,id,next)
      if (BLOCKS[id].shape==='door') {
        const o=m&4 ? y-1 : y+1
        if (w.get(x,o,z)===id) w.set(x,o,z,id,(w.meta(x,o,z)&~24)|(next&24))
      }
    }
  } else if (id===B.note_block) {
    const on=powered(w,x,y,z)
    if (on!==!!(m&32)) {
      w.set(x,y,z,id,on ? m|32 : m&~32)
      if (on) play(w,x,y,z)
    }
  } else if (id===B.tnt) {
    if (powered(w,x,y,z)) w.signals?.ignite?.(x,y,z)
  } else if (id===B.piston || id===B.sticky_piston) {
    const f=facing6(m)
    // A head broken by hand lets the piston go back in.
    const a=x+DX[f], b=y+DY[f], c=z+DZ[f]
    if (m&8 && w.loaded(a,c) && (w.get(a,b,c)!==B.piston_head || facing6(w.meta(a,b,c))!==f)) {
      w.set(x,y,z,id,m&~8)
      return 1
    }
    const on=powered(w,x,y,z,f)
    if (on!==!!(m&8)) w.signals?.piston?.(x,y,z,on)
  } else if (id===B.piston_head) {
    // A head without its extended piston behind it goes.
    const f=facing6(m), a=x-DX[f], b=y-DY[f], c=z-DZ[f], q=w.get(a,b,c), n=w.meta(a,b,c)
    if (w.loaded(a,c) && !((q===B.piston || q===B.sticky_piston) && n&8 && facing6(n)===f)) w.set(x,y,z,0)
  } else if (id===B.dispenser) {
    const on=powered(w,x,y,z)
    if (on!==!!(m&8)) {
      w.set(x,y,z,id,m^8)
      if (on) w.signals?.dispense?.(x,y,z,facing6(m))
    }
  }
  return 1
}

/** A driving rail is on while it, or a driving rail up to DRIVE_REACH away along its line, is powered itself. */
function drive(w:Wire,x:number,y:number,z:number,m:number) {
  let cost=1
  const fed=powered(w,x,y,z)
  let on=fed
  for (let end=0;end<2 && !on;end++) {
    let a=x,b=y,c=z,s=railShape(B.driving_rail,m),e=end
    for (let i=0;i<DRIVE_REACH;i++) {
      const j=meet(w,a,b,c,s,e,true)
      if (!j || w.get(j[0],j[1],j[2])!==B.driving_rail) break
      ;[a,b,c,s,e]=j
      e=1-e
      cost++
      if (powered(w,a,b,c)) { on=true; break }
    }
  }
  const next=(m&7)|(on ? 8 : 0)|(fed ? 16 : 0)
  if (next!==m) w.set(x,y,z,B.driving_rail,next)
  return cost
}
/** Something stands on this feeling rail now (or has just left): on now, off FEEL_TICKS after the last time. */
export function feel(w:Wire,x:number,y:number,z:number,present:boolean) {
  if (w.get(x,y,z)!==B.feeling_rail) return
  const m=w.meta(x,y,z)
  if (!present) return
  forget(w,x,y,z)
  due(w,x,y,z,FEEL_TICKS)
  if (!(m&8)) w.set(x,y,z,B.feeling_rail,m|8)
}

function torch(w:Wire,x:number,y:number,z:number,m:number) {
  const rest=m>>4
  if (rest) {
    if (due(w,x,y,z,20)) w.set(x,y,z,B.spark_torch,(rest-1)<<4|(m&15))
    return
  }
  const side=torchSide(m)
  const lit=!charged(w,x+DX[side],y+DY[side],z+DZ[side])
  if (lit===!(m&8)) { forget(w,x,y,z); return }
  if (!due(w,x,y,z,TORCH_TICKS)) return
  let f=flicks.get(owner(w,x,z))
  if (!f) flicks.set(owner(w,x,z),f=new Map())
  const key=index(x,y,z), times=(f.get(key) ?? []).filter(t=>w.time-t<FLICKER_TICKS)
  times.push(w.time)
  f.set(key,times)
  if (times.length>FLICKERS) {
    f.delete(key)
    w.set(x,y,z,B.spark_torch,TORCH_REST<<4|8|(m&7))
  } else w.set(x,y,z,B.spark_torch,lit ? m&7 : m&7|8)
}

const SOUNDS:Record<string,string>={wood:'bass',stone:'drum',sand:'snare',gravel:'snare',glass:'click',cloth:'soft'}
export function play(w:Wire,x:number,y:number,z:number) {
  if (w.get(x,y+1,z)) return
  w.signals?.note?.(x,y,z,pitch(w.meta(x,y,z)),SOUNDS[BLOCKS[w.get(x,y-1,z)].sound] ?? 'bell')
}

/** A meta byte nobody knows becomes the plain one. */
export function signalMeta(id:number,m:number) {
  if (id===B.spark_dust) return m&15
  if (id===B.lever) return attach(m)|(m&8)
  if (id===B.button) return (kind(m)>1 ? 0 : m&0xf0)|attach(m)|(m&8)
  if (id===B.pressure_plate) return (kind(m)>1 ? 0 : m&0xf0)|(m&1)
  if (id===B.spark_block) return 0
  if (isRail(id)) return railMeta(id,m)
  if (id===B.iron_door || id===B.iron_trapdoor) return m&31
  if (id===B.spark_torch) return (m&7)>4 ? 0 : m&8 ? m : m&7
  if (id===B.repeater) return m&31
  if (id===B.spark_lamp) return m&1
  if (id===B.note_block) return pitch(m)|(m&32)
  if (id===B.piston || id===B.sticky_piston || id===B.dispenser) return facing6(m)|(m&8)
  if (id===B.piston_head) return facing6(m)|(m&8)
  return m
}
