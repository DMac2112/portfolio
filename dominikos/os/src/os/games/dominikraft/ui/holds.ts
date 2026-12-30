import { useEffect, useState } from 'react'

// The logic behind the touch arrows, kept apart from React so it can be tested with made-up pointer events.
export interface Keys { press(code:string):void; release(code:string):void }
export interface Box { left:number; top:number; width:number; height:number }
export type Cell='ul'|'u'|'ur'|'l'|'m'|'r'|'d'

const CODES:Record<Cell,readonly string[]>={
  ul:['KeyW','KeyA'],u:['KeyW'],ur:['KeyW','KeyD'],l:['KeyA'],m:['ShiftLeft'],r:['KeyD'],d:['KeyS'],
}
const DOUBLE=300

/** Counts the fingers on every key: it goes down with the first one and up when the last one lets go. */
export class Holds {
  private by=new Map<string,readonly string[]>()
  private count=new Map<string,number>()
  constructor(private keys:Keys) {}
  set(id:string,codes:readonly string[]) {
    const before=this.by.get(id)??[]
    if (before.join()===codes.join()) return
    if (codes.length) this.by.set(id,codes); else this.by.delete(id)
    for (const c of codes) if (!before.includes(c)) {
      const n=(this.count.get(c)??0)+1
      this.count.set(c,n)
      if (n===1) this.keys.press(c)
    }
    for (const c of before) if (!codes.includes(c)) {
      const n=(this.count.get(c)??1)-1
      if (n>0) this.count.set(c,n)
      else { this.count.delete(c); this.keys.release(c) }
    }
  }
  clear() { for (const id of [...this.by.keys()]) this.set(id,[]) }
  held(code:string) { return (this.count.get(code)??0)>0 }
}

export class Pad {
  readonly holds:Holds
  latched=false
  private at=new Map<number,Cell|undefined>()
  private lastMiddle=-Infinity
  private listeners=new Set<()=>void>()
  constructor(keys:Keys) { this.holds=new Holds(keys) }
  subscribe(f:()=>void) { this.listeners.add(f); return ()=>{ this.listeners.delete(f) } }
  private changed() { for (const f of this.listeners) f() }
  /** Up-left and up-right only exist while a finger is on up (or already on one of them). */
  get corners() { return [...this.at.values()].some(c=>c==='u' || c==='ul' || c==='ur') }
  on(cell:Cell) { return [...this.at.values()].includes(cell) || cell==='m' && this.latched }
  cell(x:number,y:number,box:Box):Cell|undefined {
    const c=Math.floor((x-box.left)/box.width*3), r=Math.floor((y-box.top)/box.height*3)
    if (c<0 || c>2 || r<0 || r>2) return undefined
    const cell=(['ul','u','ur','l','m','r',undefined,'d',undefined] as const)[r*3+c]
    if ((cell==='ul' || cell==='ur') && !this.corners) return undefined
    return cell
  }
  down(id:number,x:number,y:number,box:Box,now=performance.now()) {
    const cell=this.cell(x,y,box)
    if (cell==='m') {
      if (this.latched) { this.latched=false; this.holds.set('latch',[]); this.lastMiddle=-Infinity }
      else if (now-this.lastMiddle<DOUBLE) { this.latched=true; this.holds.set('latch',['ShiftLeft']); this.lastMiddle=-Infinity }
      else this.lastMiddle=now
    }
    this.land(id,cell)
  }
  move(id:number,x:number,y:number,box:Box) {
    if (this.at.has(id)) this.land(id,this.cell(x,y,box))
  }
  up(id:number) {
    if (!this.at.delete(id)) return
    this.holds.set('p'+id,[])
    this.changed()
  }
  private land(id:number,cell:Cell|undefined) {
    this.at.set(id,cell)
    this.holds.set('p'+id,cell?CODES[cell]:[])
    this.changed()
  }
  /** A single key button, such as jump. */
  press(id:number,code:string) { this.holds.set('b'+id,[code]); this.changed() }
  release(id:number) { this.holds.set('b'+id,[]); this.changed() }
  pressed(code:string) { return this.holds.held(code) }
  clear() {
    this.at.clear()
    this.latched=false
    this.holds.clear()
    this.changed()
  }
}

/** The last thing the person used decides: a finger shows the touch buttons, a key or mouse shows the desktop ones. */
export function useTouchMode(system:boolean) {
  const [touch,setTouch]=useState(system)
  useEffect(()=>setTouch(system),[system])
  useEffect(()=>{
    const down=(e:PointerEvent)=>setTouch(e.pointerType==='touch' || e.pointerType==='pen')
    const key=(e:KeyboardEvent)=>{ if (!(e.target instanceof HTMLInputElement)) setTouch(false) }
    window.addEventListener('pointerdown',down,true)
    window.addEventListener('keydown',key,true)
    return ()=>{ window.removeEventListener('pointerdown',down,true); window.removeEventListener('keydown',key,true) }
  },[])
  return touch
}
