import { useEffect, useMemo, useReducer, useRef, type PointerEvent } from 'react'
import { ITEMS } from '../core/items'
import type { Input } from '../input'
import type { Hud } from '../session'
import { BlockIcon, Glyph, Shine, Wear } from './Blocks'
import { Pad, type Cell } from './holds'
import { sideButton } from './phone'
import './touch.css'

const NAMES:Record<Cell,[string,string]>={
  ul:['Forward left','pad_upleft'],u:['Forward','pad_up'],ur:['Forward right','pad_upright'],
  l:['Left','pad_left'],m:['Sneak','pad_sneak'],r:['Right','pad_right'],d:['Back','pad_down'],
}
const ORDER:Cell[]=['ul','u','ur','l','m','r','d']

function usePad(input:Input) {
  const pad=useMemo(()=>new Pad(input),[input])
  const [,tick]=useReducer((n:number)=>n+1,0)
  useEffect(()=>{
    const off=pad.subscribe(tick)
    const drop=()=>pad.clear()
    window.addEventListener('blur',drop)
    document.addEventListener('visibilitychange',drop)
    return ()=>{ off(); window.removeEventListener('blur',drop); document.removeEventListener('visibilitychange',drop); pad.clear() }
  },[pad])
  return pad
}

/** One cross of squares on a single pointer surface, so a thumb slides from arrow to arrow without lifting. */
function Arrows({pad}:{pad:Pad}) {
  const box=useRef<HTMLDivElement>(null)
  const rect=()=>box.current!.getBoundingClientRect()
  const lift=(e:PointerEvent)=>pad.up(e.pointerId)
  return <div className="dk-cross" ref={box}
    onPointerDown={e=>{
      if (e.pointerType==='mouse' && e.button!==0) return
      e.preventDefault()
      try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* pointer already gone */ }
      pad.down(e.pointerId,e.clientX,e.clientY,rect())
    }}
    onPointerMove={e=>pad.move(e.pointerId,e.clientX,e.clientY,rect())}
    onPointerUp={lift} onPointerCancel={lift} onLostPointerCapture={lift}>
    {ORDER.map(c=><span key={c} role="button" aria-label={NAMES[c][0]} aria-pressed={pad.on(c)}
      className={'dk-pb dk-'+c} hidden={(c==='ul' || c==='ur') && !pad.corners}>
      <Glyph name={NAMES[c][1]}/></span>)}
  </div>
}

function Hold({pad,code,label,glyph,className}:{pad:Pad;code:string;label:string;glyph:string;className:string}) {
  const held=useRef(new Set<number>())
  const lift=(e:PointerEvent)=>{ held.current.delete(e.pointerId); pad.release(e.pointerId) }
  // Get off goes away under the finger: its key must not stay down.
  useEffect(()=>()=>{ for (const id of held.current) pad.release(id) },[pad])
  return <span role="button" aria-label={label} aria-pressed={pad.pressed(code)} className={'dk-pb '+className}
    onPointerDown={e=>{
      if (e.pointerType==='mouse' && e.button!==0) return
      e.preventDefault()
      try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* pointer already gone */ }
      held.current.add(e.pointerId)
      pad.press(e.pointerId,code)
    }} onPointerUp={lift} onPointerCancel={lift} onLostPointerCapture={lift}><Glyph name={glyph}/></span>
}

/** Jump bottom right. While flying it climbs, and a second button goes down. */
function Jump({pad,flying,riding}:{pad:Pad;flying:boolean;riding:boolean}) {
  const side=sideButton({riding,flying})
  return <>
    {side && <Hold pad={pad} code="ShiftLeft" label={side} glyph="pad_down" className="dk-fly"/>}
    <Hold pad={pad} code="Space" label={flying && !riding?'Fly up':'Jump'} glyph={flying && !riding?'pad_up':'pad_jump'} className="dk-jump"/>
  </>
}

/** The arrows bottom left, jump bottom right. */
export function Controls({input,flying,riding=false}:{input:Input;flying:boolean;riding?:boolean}) {
  const pad=usePad(input)
  return <><Arrows pad={pad}/><Jump pad={pad} flying={flying} riding={riding}/></>
}

const HOLD_MS=1000
/** Nine slots and a "…" for the bag. Holding a slot for a second drops that item. */
export function TouchBar({hud,select,more,drop}:{hud:Hud;select:(i:number)=>void;more:()=>void;drop:(i:number)=>void}) {
  const timer=useRef<ReturnType<typeof setTimeout>>()
  const [held,hold]=useReducer((_:number,i:number)=>i,-1)
  const stop=()=>{ clearTimeout(timer.current); hold(-1) }
  useEffect(()=>()=>clearTimeout(timer.current),[])
  return <div className="dk-bar dk-tbar">
    {hud.slots.map((id,i)=><button key={i} type="button" aria-pressed={i===hud.selected}
      aria-label={`Slot ${i+1}, ${id?ITEMS[id].name:'empty'}`} title={ITEMS[id]?.name}
      onClick={()=>select(i)}
      onPointerDown={e=>{
        if (!id || e.pointerType==='mouse') return
        hold(i)
        timer.current=setTimeout(()=>{ hold(-1); drop(i) },HOLD_MS)
      }} onPointerUp={stop} onPointerCancel={stop} onPointerLeave={stop} onContextMenu={e=>e.preventDefault()}>
      {hud.status && <Glyph name={i===hud.selected?'selected_slot':'slot'}/>}
      <BlockIcon id={id}/><Wear id={id} wear={hud.status?.wear[i]??0}/><Shine on={hud.status?.shine[i]}/>{hud.counts[i]>1 && <b>{hud.counts[i]}</b>}
      {held===i && <svg className="dk-ring dk-ring-auto" viewBox="0 0 40 40" aria-hidden>
        <circle className="dk-track" cx="20" cy="20" r="17"/><circle cx="20" cy="20" r="17" pathLength="1"/></svg>}
    </button>)}
    <button type="button" className="dk-more" aria-label="Bag" onClick={more}><Glyph name="pad_more"/></button>
  </div>
}

/** The ring that fills around the finger while it digs or builds. */
export function Ring({finger}:{finger?:{x:number;y:number;progress:number}}) {
  const ref=useRef<HTMLDivElement>(null)
  const from=ref.current?.getBoundingClientRect()
  return <div className="dk-rings" ref={ref} aria-hidden>
    {finger && finger.progress>0 && from && <svg className="dk-ring" viewBox="0 0 40 40"
      style={{left:finger.x-from.left,top:finger.y-from.top}}>
      <circle className="dk-track" cx="20" cy="20" r="17"/>
      <circle cx="20" cy="20" r="17" pathLength="1" style={{strokeDasharray:`${Math.min(1,finger.progress)} 1`}}/></svg>}
  </div>
}
