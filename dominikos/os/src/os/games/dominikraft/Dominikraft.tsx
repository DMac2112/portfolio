import { Component, useEffect, useRef, useState, type ReactNode } from 'react'
import { useGameLoop } from '../../hooks/useGameLoop'
import { cameraLabel } from './camera'
import { ITEMS } from './core/items'
import { MILESTONES } from './core/milestones'
import { Inventory, Catalogue } from './ui/Bag'
import type { Info } from './game'
import type { Who } from './people'
import { preview, Session, type Event, type Hud, type Options } from './session'
import { Bar, Gauges, Glyph, XpBar } from './ui/Blocks'
import { Controls, Ring, TouchBar } from './ui/Pad'
import { useTouchMode } from './ui/holds'
import { Create, Settings, Worlds } from './ui/Menus'
import { MilestoneList, MilestoneToast } from './ui/Milestones'
import { Swap } from './ui/Swap'
import { Title } from './ui/Title'
import { Player } from './ui/Player'
import { canFullscreen } from './fullscreen'
import './ui/game.css'

type Screen='title'|'new'|'list'|'options'|'goals'|'loading'|'start'|'playing'|'pause'|'blocks'|'bag'|'swap'|'dead'|'saving'|'busy'|'moved'
class Boundary extends Component<{children:ReactNode},{bad:boolean}> {
  state={bad:false}
  static getDerivedStateFromError() { return {bad:true} }
  render() {
    return this.state.bad ? <div className="dk"><div className="dk-screen">
      <div className="dk-panel"><h2>Something went wrong.</h2>
        <button onClick={()=>this.setState({bad:false})}>Again</button></div>
    </div></div> : this.props.children
  }
}
export interface DominikraftProps {
  active:boolean // the game may run and take the keys: in front, visible, not minimized
  touch:boolean
  muted:boolean
  who:Who
  onQuit:()=>void
  alone?:boolean // the game is the whole page: the name can be changed here
}
export default function Dominikraft(props:DominikraftProps) {
  return <Boundary><Game {...props}/></Boundary>
}

function Game({active,touch:system,muted,who,onQuit,alone=false}:DominikraftProps) {
  const touch=useTouchMode(system)
  const root=useRef<HTMLDivElement>(null)
  const canvas=useRef<HTMLCanvasElement>(null)
  const session=useRef<Session>()
  const [world,setWorld]=useState({info:preview,resume:false,takeover:false})
  const [screen,setScreen]=useState<Screen>('title')
  const [hud,setHud]=useState<Hud>()
  const [stats,setStats]=useState('')
  const [failed,setFailed]=useState(false)
  const [error,setError]=useState<'gl'|'other'>()
  const [options,setOptions]=useState<Options>(()=>{
    const initial={distance:touch?4:8,angle:70,sway:!matchMedia('(prefers-reduced-motion: reduce)').matches,invert:false,sound:true,music:true}
    try { return {...initial,...JSON.parse(localStorage.getItem('dominikraft.options')||'{}')} }
    catch { return initial }
  })
  const info=world.info
  const title=()=>{
    setHud(undefined)
    setStats('')
    setFailed(false)
    setWorld({info:preview,resume:false,takeover:false})
    setScreen('title')
  }
  const open=(info:Info,resume=false,takeover=false)=>{
    setWorld({info,resume,takeover})
    setScreen('loading')
  }
  const pause=(next:Screen='pause')=>{
    session.current?.input.stop()
    setScreen(next)
  }
  const play=()=>{
    if (!active || !session.current) return
    if (screen==='bag') session.current.command({kind:'close'})
    if (screen==='swap') session.current.swapCommand('close')
    if (screen==='dead') {
      session.current.command({kind:'respawn'})
      session.current.input.pitch=0
    }
    session.current.input.play(touch)
    setScreen('playing')
  }
  const onEvent=useRef<(e:Event)=>void>(()=>{})
  onEvent.current=e=>{
    switch (e) {
      case 'pause': pause(); break
      case 'inventory':
        if (info.building) pause('blocks')
        else session.current?.command({kind:'open'})
        break
      case 'dead': pause('dead'); break
      case 'bag': pause('bag'); break
      case 'swap': pause('swap'); break
      case 'debug':
        if (session.current) session.current.debug=!session.current.debug
        setStats('')
        break
      case 'view': session.current?.toggleView(); break
      case 'ready': setScreen('start'); break
      case 'busy': case 'moved': setFailed(false); pause(e); break
      case 'failed': setFailed(true); if (screen==='saving') setScreen(hud?.status?.death?'dead':'pause'); break
      case 'finished': title(); break
      case 'saved': setFailed(false); break
      case 'error': setError('other'); break
    }
  }

  const blocked=screen==='busy' || screen==='moved'
  useEffect(()=>{
    if (blocked) return
    const el=canvas.current!
    if (!el.getContext('webgl2',{alpha:false,antialias:false})) { setError('gl'); return }
    const game=new Session(el,world.info,world.resume,options,e=>onEvent.current(e),setHud,setStats,world.takeover,who)
    session.current=game
    return ()=>{ session.current=undefined; game.dispose() }
  },[world,blocked])
  useEffect(()=>{ session.current?.configure(options,!muted) },[world,options,muted])
  useEffect(()=>{
    session.current?.active(active)
    if (!active && screen==='playing') pause()
  },[world,active])
  useEffect(()=>{
    if (active && screen!=='playing' && !root.current?.contains(document.activeElement))
      root.current?.focus({preventScroll:true})
  },[active,screen])
  useEffect(()=>{ session.current?.musicFor(active && (screen==='playing' || screen==='bag')) },[active,screen,options,muted])
  useGameLoop(dt=>{
    try { session.current?.draw(dt) } catch { setError('other') }
  },active && !error)
  if (error==='other') throw new Error('Dominikraft stopped')
  if (error==='gl') return <div className="dk"><div className="dk-screen"><p>Turn on hardware acceleration in your browser to play Dominikraft.</p></div></div>

  const back=()=>setScreen(info.id?'pause':'title')
  const select=(i:number)=>{
    if (session.current && hud) {
      session.current.input.slot=i
      setHud({...hud,selected:i})
    }
  }
  const playing=screen==='playing'
  const keys=(e:Pick<KeyboardEvent,'code'|'repeat'|'target'|'stopPropagation'|'preventDefault'>)=>{
    e.stopPropagation()
    if (e.code==='F5') { e.preventDefault(); if (!e.repeat && active && info.id) session.current?.toggleView(); return }
    if (e.repeat || !active) return
    if (e.target instanceof HTMLInputElement && e.code!=='Escape') return
    if ((screen==='blocks' || screen==='bag' || screen==='swap') && (e.code==='KeyE' || e.code==='Escape')) play()
    else if (screen==='blocks' && /^Digit[1-9]$/.test(e.code)) select(+e.code[5]-1)
    else if (e.code==='Escape' && ['options','new','list','goals'].includes(screen)) back()
    else if (e.code==='Escape' && screen==='pause') play()
    else if (e.code==='Escape' && blocked) title()
  }
  // A button that disappears takes the focus with it, and then the desktop would close the window on Escape.
  const lost=useRef(keys)
  lost.current=keys
  useEffect(()=>{
    if (!active || playing) return
    const key=(e:KeyboardEvent)=>{ if (e.target===document.body) lost.current(e) }
    document.addEventListener('keydown',key,true)
    return ()=>document.removeEventListener('keydown',key,true)
  },[active,playing])
  const controls=touch?'Drag to look. Tap to build. Hold to dig.':'WASD to move. Left click breaks. Right click places. Esc pauses.'
  return <div className={touch?'dk dk-touchui':'dk'} ref={root} tabIndex={-1}
    onContextMenu={e=>e.preventDefault()} onKeyUp={e=>e.stopPropagation()} onKeyDown={keys}>
    <canvas className="dk-view" tabIndex={-1} aria-label="Dominikraft world" ref={canvas}/>
    {!info.building && info.id && <MilestoneToast key={info.id} done={hud?.milestones} touch={touch}/>}
    {playing && hud && session.current && <>
      {hud.status && <>
        <div className="dk-vignette" style={{opacity:Math.max(hud.status.hurt/10,hud.status.fire?.45:0)}}/>
        <div className="dk-fade" style={{opacity:1-Math.abs(20-hud.status.sleep)/20}}/>
      </>}
      {hud.status?<div className="dk-target"><Glyph name="crosshair"/></div>:<div className="dk-aim"/>}
      <div className="dk-status">{hud.lookHint && <div role="status">Click to look around with the mouse</div>}{stats}{hud.flying && '  Flying'}</div>
      <div className="dk-hot">
        {hud.notice?<span>{hud.notice}</span>:hud.slots[hud.selected]!==0 && <span>{ITEMS[hud.slots[hud.selected]].name}</span>}
        {hud.status && <Gauges value={hud.status}/>}
        {hud.status && <XpBar level={hud.status.level} progress={hud.status.xpProgress}/>}
        {touch?<TouchBar hud={hud} select={select} more={()=>onEvent.current('inventory')}
          drop={i=>{select(i);session.current?.input.press('KeyQ');session.current?.input.release('KeyQ')}}/>
          :<Bar hud={hud} select={select}/>}
      </div>
      {touch && <>
        <Controls input={session.current.input} flying={!!hud.flying}/>
        <Ring finger={hud.finger}/>
        <div className="dk-tools">
          <button onClick={()=>session.current?.toggleView()}>View</button>
          <button onClick={()=>pause()}>Pause</button>
        </div>
      </>}
    </>}
    {!playing && <div className={'dk-screen dk-'+screen}>
      {screen==='title' && <div className="dk-home">
        <Title/>
        <Player who={who} alone={alone}/>
        <nav>
          <button className="dk-go" onClick={()=>setScreen('new')}>New world</button>
          <button onClick={()=>setScreen('list')}>Saved worlds</button>
          <div className="dk-pair"><button onClick={()=>setScreen('options')}>Options</button>
            <button onClick={onQuit}>Quit</button></div>
        </nav>
      </div>}
      {screen==='new' && <Create open={open} back={back}/>}
      {screen==='list' && <Worlds open={w=>open(w,true)} back={back}/>}
      {screen==='options' && <Settings options={options} muted={muted} back={back} fullscreen={__PAGE__ && alone && canFullscreen()} change={o=>{
        setOptions(o)
        try { localStorage.setItem('dominikraft.options',JSON.stringify(o)) } catch { /* session only */ }
      }}/>}
      {screen==='goals' && <MilestoneList done={hud?.milestones ?? []} back={back}/>}
      {screen==='loading' && <p>Growing your world…</p>}
      {screen==='saving' && <p>Saving your world…</p>}
      {blocked && <div className="dk-panel">
        <h2>{screen==='busy'?'This world is open in another tab.':'This world went on in another tab.'}</h2>
        {screen==='busy' && <button className="dk-go" onClick={()=>open(info,true,true)}>Play here instead</button>}
        <button onClick={title}>Back</button>
      </div>}
      {(screen==='start' || screen==='pause') && <div className="dk-panel">
        <h2>{screen==='start'?info.name:'Paused'}</h2>
        <button className="dk-go" onClick={play}>{touch?'Tap to play':'Click to play'}</button>
        <p>{controls} {!touch && 'E opens your bag. F5 changes view.'}</p>
        <button onClick={()=>session.current?.toggleView()}>View · {cameraLabel(hud?.camera ?? 0)}</button>
        {!info.building && <button onClick={()=>setScreen('goals')}>Goals · {(hud?.milestones?.length ?? 0)}/{MILESTONES.length}</button>}
        <button onClick={()=>setScreen('options')}>Options</button>
        <button onClick={()=>{setScreen('saving'); session.current?.finish()}}>Save and quit</button>
        {failed && <button onClick={()=>{session.current?.discard(); title()}}>Leave without saving</button>}
      </div>}
      {screen==='blocks' && hud && <Catalogue hud={hud} select={select} done={play}
        equip={id=>{session.current?.input.equip(id);play()}}/>}
      {screen==='bag' && hud?.bag && <Inventory b={hud.bag} send={a=>session.current?.command(a)} done={play} touch={touch}/>}
      {screen==='swap' && hud?.swap && <Swap swap={hud.swap} onSwap={i=>session.current?.swapCommand('trade',i)} done={play}/>}
      {screen==='dead' && <div className="dk-panel">
        <h2>You died</h2><p>{hud?.status?.death}</p>
        <button className="dk-go" onClick={play}>Respawn</button>
        <button onClick={()=>{setScreen('saving');session.current?.finish()}}>Title</button>
      </div>}
    </div>}
    {failed && <div className="dk-warning" role="alert">Couldn’t save. Check your storage.</div>}
  </div>
}
