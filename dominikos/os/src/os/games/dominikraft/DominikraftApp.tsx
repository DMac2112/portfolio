import { Component, useEffect, useRef, useState, type ReactNode } from 'react'
import { useSystem } from '../../context/SystemContext'
import { useGameLoop } from '../../hooks/useGameLoop'
import { useProgramVisible } from '../../hooks/useProgramVisible'
import { useOSStore } from '../../store/osStore'
import type { AppProps } from '../../types'
import { BLOCKS } from './core/blocks'
import type { Info } from './game'
import { preview, Session, type Event, type Hud, type Options } from './session'
import { Bar, BlockIcon, Touch } from './ui/Blocks'
import { Create, Settings, Worlds } from './ui/Menus'
import { Title } from './ui/Title'
import './ui/game.css'

type Screen='title'|'new'|'list'|'options'|'loading'|'start'|'playing'|'pause'|'blocks'|'saving'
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
export default function DominikraftApp(props:AppProps) {
  return <Boundary><WindowGame {...props}/></Boundary>
}

function WindowGame({focused,windowId,close}:AppProps) {
  const {input,prefs}=useSystem()
  const touch=input==='touch'
  const visible=useProgramVisible()
  const minimized=useOSStore(s=>s.windows[windowId]?.state==='minimized')
  const active=focused && visible && !minimized
  const root=useRef<HTMLDivElement>(null)
  const canvas=useRef<HTMLCanvasElement>(null)
  const session=useRef<Session>()
  const [world,setWorld]=useState({info:preview,resume:false})
  const [screen,setScreen]=useState<Screen>('title')
  const [hud,setHud]=useState<Hud>()
  const [stats,setStats]=useState('')
  const [failed,setFailed]=useState(false)
  const [error,setError]=useState<'gl'|'other'>()
  const [options,setOptions]=useState<Options>(()=>{
    const initial={distance:touch?4:8,angle:70,invert:false,sound:true}
    try { return {...initial,...JSON.parse(localStorage.getItem('dominikraft.options')||'{}')} }
    catch { return initial }
  })
  const info=world.info
  const title=()=>{
    setHud(undefined)
    setStats('')
    setFailed(false)
    setWorld({info:preview,resume:false})
    setScreen('title')
  }
  const open=(info:Info,resume=false)=>{
    setWorld({info,resume})
    setScreen('loading')
  }
  const pause=(next:Screen='pause')=>{
    session.current?.input.stop()
    setScreen(next)
  }
  const play=()=>{
    if (!active || !session.current) return
    session.current.input.play(touch)
    setScreen('playing')
  }
  const onEvent=useRef<(e:Event)=>void>(()=>{})
  onEvent.current=e=>{
    switch (e) {
      case 'pause': pause(); break
      case 'inventory': if (info.building) pause('blocks'); break
      case 'debug':
        if (session.current) session.current.debug=!session.current.debug
        setStats('')
        break
      case 'ready': setScreen('start'); break
      case 'failed': setFailed(true); if (screen==='saving') setScreen('pause'); break
      case 'finished': title(); break
      case 'saved': setFailed(false); break
      case 'error': setError('other'); break
    }
  }

  useEffect(()=>{
    const el=canvas.current!
    if (!el.getContext('webgl2',{alpha:false,antialias:false})) { setError('gl'); return }
    const game=new Session(el,world.info,world.resume,options,e=>onEvent.current(e),setHud,setStats)
    session.current=game
    return ()=>{ session.current=undefined; game.dispose() }
  },[world])
  useEffect(()=>{ session.current?.configure(options,!prefs.muted) },[world,options,prefs.muted])
  useEffect(()=>{
    session.current?.active(active)
    if (!active && screen==='playing') pause()
  },[world,active])
  useEffect(()=>{
    if (active && screen!=='playing' && !root.current?.contains(document.activeElement))
      root.current?.focus({preventScroll:true})
  },[active,screen])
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
  const controls=touch?'Drag to look. Tap to place. Hold to break.':'WASD to move. Left click breaks. Right click places. Esc pauses.'
  return <div className="dk" ref={root} tabIndex={-1}
    onContextMenu={e=>e.preventDefault()} onKeyUp={e=>e.stopPropagation()} onKeyDown={e=>{
      e.stopPropagation()
      if (e.repeat || !active) return
      if (screen==='blocks' && (e.code==='KeyE' || e.code==='Escape')) play()
      else if (screen==='blocks' && /^Digit[1-9]$/.test(e.code)) select(+e.code[5]-1)
      else if (e.code==='Escape' && ['options','new','list'].includes(screen)) back()
      else if (e.code==='Escape' && screen==='pause') play()
    }}>
    <canvas className="dk-view" tabIndex={-1} aria-label="Dominikraft world" ref={canvas}/>
    {playing && hud && session.current && <>
      <div className="dk-aim"/>
      <div className="dk-status">{stats}{hud.flying && '  Flying'}</div>
      <div className="dk-hot">
        {hud.slots[hud.selected]!==0 && <span>{BLOCKS[hud.slots[hud.selected]].name}</span>}
        <Bar hud={hud} select={select}/>
      </div>
      {touch && <>
        <Touch input={session.current.input}/>
        <div className="dk-tools">
          {info.building && <button onClick={()=>pause('blocks')}>Blocks</button>}
          <button onClick={()=>pause()}>Pause</button>
        </div>
      </>}
    </>}
    {!playing && <div className={'dk-screen dk-'+screen}>
      {screen==='title' && <div className="dk-home">
        <Title/>
        <nav>
          <button className="dk-go" onClick={()=>setScreen('new')}>New world</button>
          <button onClick={()=>setScreen('list')}>Saved worlds</button>
          <div className="dk-pair"><button onClick={()=>setScreen('options')}>Options</button>
            <button onClick={close}>Quit</button></div>
        </nav>
      </div>}
      {screen==='new' && <Create open={open} back={back}/>}
      {screen==='list' && <Worlds open={w=>open(w,true)} back={back}/>}
      {screen==='options' && <Settings options={options} muted={prefs.muted} back={back} change={o=>{
        setOptions(o)
        try { localStorage.setItem('dominikraft.options',JSON.stringify(o)) } catch { /* session only */ }
      }}/>}
      {screen==='loading' && <p>Growing your world…</p>}
      {screen==='saving' && <p>Saving your world…</p>}
      {(screen==='start' || screen==='pause') && <div className="dk-panel">
        <h2>{screen==='start'?info.name:'Paused'}</h2>
        <button className="dk-go" onClick={play}>{touch?'Tap to play':'Click to play'}</button>
        <p>{controls} {info.building && !touch && 'E opens blocks.'}</p>
        <button onClick={()=>setScreen('options')}>Options</button>
        <button onClick={()=>{setScreen('saving'); session.current?.finish()}}>Save and quit</button>
        {failed && <button onClick={()=>{session.current?.discard(); title()}}>Leave without saving</button>}
      </div>}
      {screen==='blocks' && hud && <div className="dk-panel dk-picker">
        <div className="dk-pair"><h2>Blocks</h2><button onClick={play}>Done</button></div>
        <div className="dk-grid">{BLOCKS.slice(1).map(b=>
          <button key={b.id} title={b.name} aria-label={b.name} onClick={()=>{
            session.current?.input.equip(b.id)
            play()
          }}><BlockIcon id={b.id}/></button>)}</div>
        <Bar hud={hud} select={select}/>
      </div>}
    </div>}
    {failed && <div className="dk-warning" role="alert">Couldn’t save. Check your storage.</div>}
  </div>
}
