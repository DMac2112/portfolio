import { useEffect, useState } from 'react'
import type { Info } from '../game'
import type { Options } from '../session'
import { list, StorageNotice, write } from '../saves'
import { enter, isFullscreen, leave } from '../fullscreen'

export function seedNumber(seed:string) {
  if (!seed.trim()) return crypto.getRandomValues(new Int32Array(1))[0]
  if (/^-?\d+$/.test(seed.trim())) return Number(seed)|0
  let value=0
  for (const char of seed.trim()) value=Math.imul(value,31)+char.codePointAt(0)!|0
  return value
}
type WorldProps = {open:(world:Info)=>void; back:()=>void}

export function Create({open,back}:WorldProps) {
  const [building,setBuilding]=useState(false)
  return <form className="dk-panel" onSubmit={e=>{
    e.preventDefault()
    const data=new FormData(e.currentTarget)
    try { void navigator.storage?.persist?.().catch(()=>{}) } catch { /* Optional browser permission. */ }
    open({id:crypto.randomUUID(),name:String(data.get('name')).trim() || 'My world',
      seed:seedNumber(String(data.get('seed'))),building,updated:Date.now(),version:2})
  }}>
    <h2>New world</h2>
    <label>World name<input name="name" placeholder="My world" maxLength={54} autoFocus/></label>
    <label>Seed<input name="seed" placeholder="Random" maxLength={64}/></label>
    <div className="dk-pair">{['Survival','Building'].map((name,i)=>
      <button key={name} type="button" aria-pressed={building===!!i} onClick={()=>setBuilding(!!i)}>{name}</button>)}</div>
    <p>{building?'Unlimited blocks. Jump twice to fly.':'Dig, craft, eat, and find shelter before dark.'}</p>
    <div className="dk-pair"><button type="button" onClick={back}>Back</button><button className="dk-go">Create</button></div>
  </form>
}

export function Worlds({open,back}:WorldProps) {
  const [entries,setEntries]=useState<Info[]>()
  const [remove,setRemove]=useState<Info>()
  const [failure,setFailure]=useState('')
  const failed=(e:unknown)=>setFailure(e instanceof StorageNotice?e.message:'Couldn’t open storage. Allow site data and try again.')
  useEffect(()=>{ void list().then(rows=>setEntries(rows.sort((a,b)=>b.updated-a.updated)),failed) },[])
  return <div className="dk-panel">
    {remove ? <>
      <h2>Delete {remove.name}?</h2>
      <p>This will erase the world and everything you built.</p>
      <div className="dk-pair"><button onClick={()=>{setFailure(''); setRemove(undefined)}}>Keep it</button>
        <button onClick={async()=>{
          try {
            await write(remove.id)
            setFailure('')
            setEntries(entries?.filter(e=>e.id!==remove.id))
            setRemove(undefined)
          } catch (e) { failed(e) }
        }}>Delete</button></div>
    </> : <>
      <h2>Saved worlds</h2>
      {!failure && !entries?.length && <p>{entries?'No saved worlds yet.':'Looking for worlds…'}</p>}
      {entries?.map(w=><div key={w.id} className="dk-world">
        <button onClick={()=>open(w)}>{w.name}
          <small>{w.building?'Building':'Survival'} · {new Date(w.updated).toLocaleDateString()}</small>
        </button>
        <button onClick={()=>setRemove(w)} aria-label={'Delete '+w.name}>Delete</button>
      </div>)}
      <button onClick={back}>Back</button>
    </>}
    {failure && <p role="alert">{failure}</p>}
  </div>
}

export function Settings({options:o,change,back,muted,fullscreen}:{options:Options;muted:boolean;fullscreen?:boolean;change:(o:Options)=>void;back:()=>void}) {
  return <div className="dk-panel">
    <h2>Options</h2>
    <label>View distance · {o.distance} chunks
      <input type="range" min="2" max="10" value={o.distance} onChange={e=>change({...o,distance:+e.target.value})}/></label>
    <label>View angle · {o.angle}°
      <input type="range" min="50" max="100" value={o.angle} onChange={e=>change({...o,angle:+e.target.value})}/></label>
    <button aria-pressed={o.sound} onClick={()=>change({...o,sound:!o.sound})}>Sound {o.sound?'on':'off'}</button>
    <button aria-pressed={o.music} onClick={()=>change({...o,music:!o.music})}>Music {o.music?'on':'off'}</button>
    {muted && (o.sound || o.music) && <p>DominikOS is muted.</p>}
    <button aria-pressed={o.sway} onClick={()=>change({...o,sway:!o.sway})}>Walking sway {o.sway?'on':'off'}</button>
    <button aria-pressed={o.invert} onClick={()=>change({...o,invert:!o.invert})}>Invert look {o.invert?'on':'off'}</button>
    {__PAGE__ && fullscreen && <FullScreen/>}
    <button className="dk-go" onClick={back}>Done</button>
  </div>
}

function FullScreen() {
  const [on,setOn]=useState(isFullscreen)
  useEffect(()=>{
    const change=()=>setOn(isFullscreen())
    document.addEventListener('fullscreenchange',change)
    document.addEventListener('webkitfullscreenchange',change)
    return ()=>{
      document.removeEventListener('fullscreenchange',change)
      document.removeEventListener('webkitfullscreenchange',change)
    }
  },[])
  return <button aria-pressed={on} onClick={()=>{ void (on?leave():enter()) }}>Full screen {on?'on':'off'}</button>
}
