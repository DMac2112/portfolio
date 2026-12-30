import { useEffect, useRef, useState } from 'react'
import type { Info } from '../game'
import type { Options } from '../session'
import { goBack, list, peopleIn, StorageNotice, write, type Listed } from '../saves'
import { openFile, FileProblem } from '../files'
import { LAND } from '../people'
import { useFirstFocus } from './Keep'
import { dates, playersLine, whyText } from './worldflow'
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
  const ref=useFirstFocus<HTMLFormElement>()
  return <form className="dk-panel" ref={ref} onSubmit={e=>{
    e.preventDefault()
    const data=new FormData(e.currentTarget)
    try { void navigator.storage?.persist?.().catch(()=>{}) } catch { /* Optional browser permission. */ }
    open({id:crypto.randomUUID(),name:String(data.get('name')).trim() || 'My world',
      seed:seedNumber(String(data.get('seed'))),building,updated:Date.now(),version:LAND})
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

type Found = Awaited<ReturnType<typeof openFile>>

export function Worlds({open,back}:WorldProps) {
  const [entries,setEntries]=useState<Listed[]>()
  const [names,setNames]=useState<Record<string,string>>({})
  const [remove,setRemove]=useState<Info>()
  const [rewind,setRewind]=useState<Listed>()
  const [failure,setFailure]=useState('')
  const [reading,setReading]=useState(false)
  const [found,setFound]=useState<{file:File;opened:Found}>()
  const input=useRef<HTMLInputElement>(null)
  const ref=useFirstFocus<HTMLDivElement>()
  const failed=(e:unknown)=>setFailure(e instanceof StorageNotice?e.message:'Couldn’t open storage. Allow site data and try again.')
  const refresh=()=>list().then(rows=>{
    setEntries(rows.sort((a,b)=>b.updated-a.updated))
    void Promise.all(rows.map(async w=>[w.id,playersLine(await peopleIn(w.id).catch(()=>[]))] as const))
      .then(all=>setNames(Object.fromEntries(all)))
  },failed)
  useEffect(()=>{ void refresh() },[])
  useEffect(()=>{ ref.current?.querySelector('button')?.focus({preventScroll:true}) },[remove,rewind,found])
  const held=useRef(found)
  held.current=found
  useEffect(()=>()=>{ held.current?.opened.cancel() },[])
  const problem=(e:unknown)=>setFailure(whyText(e instanceof FileProblem?e.why:'unknown'))
  const pick=async(file?:File)=>{
    if (!file) return
    setFailure(''); setReading(true)
    try {
      const opened=await openFile(file)
      if (opened.here) setFound({file,opened})
      else {
        const w=await opened.bring('new')
        await refresh()
        open(w)
      }
    } catch (e) { problem(e) }
    setReading(false)
  }
  const choose=async(how:'new'|'replace'|'both'|'keep')=>{
    if (!found) return
    const {file,opened}=found
    held.current=undefined
    setFound(undefined)
    if (how==='keep') { opened.cancel(); return }
    setReading(true)
    try {
      const w=await opened.bring(how)
      await refresh()
      if (how!=='both') open(w)
    } catch (e) {
      problem(e)
      // A failed bring ends that attempt; read the file again before anyone retries.
      try {
        const again=await openFile(file)
        if (again.here) setFound({file,opened:again}); else again.cancel()
      } catch { /* the message above stays */ }
    }
    setReading(false)
  }
  if (found) {
    const [here,file]=dates(found.opened.here!.updated,found.opened.info.updated)
    return <div className="dk-panel dk-ask" ref={ref} onKeyDown={e=>{
      if (e.code==='Escape') { e.stopPropagation(); void choose('keep') }
    }}>
      <h2>You already have this world.</h2>
      <p>The one in this browser is from {here}. The file is from {file}.</p>
      <button onClick={()=>{ void choose('keep') }}>Keep the one here</button>
      <button className="dk-go" onClick={()=>{ void choose('replace') }}>Use the file</button>
      <button onClick={()=>{ void choose('both') }}>Keep both</button>
    </div>
  }
  return <div className="dk-panel" ref={ref}>
    {rewind?.before ? <>
      <h2>Go back to {dates(rewind.before,rewind.before)[0]}? Everything since then is lost.</h2>
      <div className="dk-pair"><button className="dk-go" onClick={()=>{setFailure(''); setRewind(undefined)}}>Keep it as it is</button>
        <button onClick={async()=>{
          try {
            const r=await goBack(rewind.id)
            if (r==='open-elsewhere') setFailure('This world is open in another tab.')
            else { setFailure(''); setRewind(undefined); await refresh() }
          } catch (e) { failed(e) }
        }}>Go back</button></div>
    </> : remove ? <>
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
      <div className="dk-scroll">
        {!failure && !entries?.length && <p>{entries?'No saved worlds yet.':'Looking for worlds…'}</p>}
        {entries?.map(w=><div key={w.id} className="dk-world">
          <button onClick={()=>open(w)}>{w.name}
            <small>{w.building?'Building':'Survival'} · {new Date(w.updated).toLocaleDateString()}</small>
            {names[w.id] && <small>{names[w.id]}</small>}
          </button>
          <button onClick={()=>setRemove(w)} aria-label={'Delete '+w.name}>Delete</button>
          {w.before && <button onClick={()=>setRewind(w)}>Go back to before you played together</button>}
        </div>)}
      </div>
      {failure && <p role="alert">{failure}</p>}
      <div className="dk-foot">
        <input ref={input} type="file" hidden tabIndex={-1} onChange={e=>{
          const file=e.currentTarget.files?.[0]
          e.currentTarget.value=''
          void pick(file)
        }}/>
        <button disabled={reading} onClick={()=>input.current?.click()}>{reading?'Opening…':'Open a world file'}</button>
        <button onClick={back}>Back</button>
      </div>
    </>}
    {remove && failure && <p role="alert">{failure}</p>}
  </div>
}

export function Settings({options:o,change,back,muted,fullscreen,line}:{options:Options;muted:boolean;fullscreen?:boolean;line?:string;change:(o:Options)=>void;back:()=>void}) {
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
    {line && <p>{line}</p>}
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
