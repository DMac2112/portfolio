import { useState, useSyncExternalStore } from 'react'
import { accountFor, GUEST, getAccounts, MAX_NAME, onUserChange, signIn, tidyName, PICTURES } from '../../../users'
import type { Who } from '../people'

const accounts=()=>getAccounts()

/** Who is playing. In DominikOS the name comes from the sign-in; on the page of its own it can be changed here. */
export function Player({who,alone}:{who:Who;alone:boolean}) {
  if (!__PAGE__ || !alone) return <p className="dk-who">Playing as {who.name}</p>
  return <Names who={who}/>
}

function Names({who}:{who:Who}) {
  const [open,setOpen]=useState(false)
  const [typed,setTyped]=useState('')
  const [full,setFull]=useState(false)
  const known=useSyncExternalStore(onUserChange,accounts)
  const pick=(id:string)=>{
    signIn(id===GUEST.id?GUEST:known.find(a=>a.id===id) ?? GUEST)
    setOpen(false)
  }
  const add=()=>{
    const user=accountFor(typed,PICTURES[0])
    if (!user) { setFull(true); return }
    signIn(user)
    setTyped('')
    setFull(false)
    setOpen(false)
  }
  return <div className="dk-who">
    <p>Playing as {who.name} <button onClick={()=>setOpen(!open)} aria-expanded={open}>Change name</button></p>
    {open && <div className="dk-names">
      {[GUEST,...known].map(a=><button key={a.id} aria-pressed={a.id===who.id} onClick={()=>pick(a.id)}>{a.name}</button>)}
      <form onSubmit={e=>{e.preventDefault();add()}}>
        <input value={typed} maxLength={MAX_NAME} placeholder="New name" aria-label="New name" autoComplete="off"
          onChange={e=>{setTyped(e.target.value);setFull(false)}}/>
        <button disabled={!tidyName(typed)}>Add</button>
      </form>
      {full && <p role="alert">This browser already has five names. Pick one above.</p>}
    </div>}
  </div>
}
