import { useEffect, useRef, useState } from 'react'
import { giveFile, makeFile } from '../files'
import { keepFile, worldOf, type Kept, type KeepResult } from './worldflow'

export function useFirstFocus<T extends HTMLElement>() {
  const ref=useRef<T>(null)
  useEffect(()=>{ ref.current?.querySelector('button')?.focus({preventScroll:true}) },[])
  return ref
}

interface Props {
  id:string
  down:boolean // the wall is already down
  copied?:number
  saved:()=>Promise<boolean>
  made:()=>Promise<boolean>
  done:(at:number)=>void
  back:()=>void
  play:()=>void
}
export function Keep({id,down,copied,saved,made,done,back,play}:Props) {
  const ref=useFirstFocus<HTMLDivElement>()
  const [busy,setBusy]=useState(false)
  const [held,setHeld]=useState<Kept>()
  const [failed,setFailed]=useState(false)
  const [result,setResult]=useState<Extract<KeepResult,{state:'done'}>>()
  const [again]=useState(down) // `down` turns true while this panel is still open
  const title=again?'Save a new copy of the file':'Keep this world as a file'
  const go=async()=>{
    setBusy(true); setFailed(false)
    const r=await keepFile({saved,make:()=>makeFile(id),give:giveFile,made},held)
    setBusy(false)
    if (r.state==='done') { setHeld(undefined); setResult(r); done(Date.now()) }
    else if (r.state==='again') setHeld(r.held)
    else if (r.state==='failed') { setHeld(undefined); setFailed(true) }
  }
  useEffect(()=>{ if (result) ref.current?.querySelector('button')?.focus({preventScroll:true}) },[result])
  if (result) return <div className="dk-panel dk-ask" ref={ref}>
    <h2>{again?'Your new copy is saved.':'The wall is down.'}</h2>
    <p>Your file is {worldOf(result.name)}.dominikraft, {result.how==='shared'?'where you put it':'in your downloads'}.</p>
    <button className="dk-go" onClick={play}>Keep playing</button>
  </div>
  return <div className="dk-panel dk-ask" ref={ref}>
    <h2>{title}</h2>
    <p>The file holds the whole world and everyone’s things. With it you can open this world on any device, even if this browser forgets it.</p>
    {!again && <p>Once you have it, the wall comes down and the land goes on for ever.</p>}
    {again && copied && <p>Your last copy is from {new Date(copied).toLocaleDateString()}.</p>}
    <button className="dk-go" disabled={busy} onClick={()=>{ void go() }}>
      {busy?'Saving…':held?'Tap again to save the file':'Save the file'}</button>
    {failed && <p role="alert">The file could not be made. Try again.</p>}
    <button onClick={back}>Back</button>
  </div>
}
