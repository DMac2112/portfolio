import { Component, Suspense, lazy, useEffect, useRef, useState, type ReactNode } from 'react'
import { useGameLoop } from '../../hooks/useGameLoop'
import { cameraLabel } from './camera'
import { ITEMS } from './core/items'
import { MILESTONES } from './core/milestones'
import { Inventory, Catalogue } from './ui/Bag'
import type { Info } from './game'
import { guest, type Who } from './people'
import { list, peopleIn } from './saves'
import { preview, Session, type Event, type Hud, type Options } from './session'
import { Bar, Gauges, Glyph, XpBar } from './ui/Blocks'
import { Controls, Ring, TouchBar } from './ui/Pad'
import { useTouchMode } from './ui/holds'
import { Create, Settings, Worlds } from './ui/Menus'
import { Keep, useFirstFocus } from './ui/Keep'
import { arrival, player } from './ui/worldflow'
import { MilestoneList, MilestoneToast } from './ui/Milestones'
import { Swap } from './ui/Swap'
import { Title } from './ui/Title'
import { Player } from './ui/Player'
import { canFullscreen, enter, isFullscreen, isIPhone, onHomeScreen } from './fullscreen'
import { FullscreenButton, HomeScreenTip, PlayLink } from './ui/PhoneParts'
import { rememberTip, optionsLine, playLink, showFullscreenButton, showHomeScreenTip, showQuit, tapToPlayEntersFullscreen, tipSeen } from './ui/phone'
import type { Handle } from './ui/FirstPlayer'
import type { FriendHandle, Stage } from './ui/Friend'
import { joinHash, joinWanted } from './ui/joinHash'
import './ui/game.css'

// Play together: with the switch off this is `null` and the import() calls are dropped from the build.
const Together = __TOGETHER__ ? {
  Host: lazy(() => import('./ui/FirstPlayer').then(m => ({ default: m.TogetherHost }))),
  Button: lazy(() => import('./ui/FirstPlayer').then(m => ({ default: m.TogetherButton }))),
  Panel: lazy(() => import('./ui/FirstPlayer').then(m => ({ default: m.TogetherPanel }))),
} : null
// The friend's side, only on the play page: a link to a friend's world opens on "Join a friend".
const Friend = __TOGETHER__ && __PAGE__ ? {
  Host: lazy(() => import('./ui/Friend').then(m => ({ default: m.FriendHost }))),
  Panel: lazy(() => import('./ui/Friend').then(m => ({ default: m.FriendPanel }))),
  Overlay: lazy(() => import('./ui/Friend').then(m => ({ default: m.FriendOverlay }))),
} : null

type Screen='title'|'new'|'list'|'options'|'goals'|'loading'|'start'|'playing'|'pause'|'blocks'|'bag'|'swap'|'dead'|'saving'|'busy'|'moved'|'arrive'|'keep'|'together'|'join'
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
  onQuit?:()=>void // none: nowhere to go back to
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
  const [world,setWorld]=useState<{info:Info;resume:boolean;takeover:boolean;who?:Who;from?:string}>({info:preview,resume:false,takeover:false})
  const [joinOn,setJoinOn]=useState(()=>{
    if (!Friend || !alone) return false
    try { return joinWanted(location.hash,sessionStorage) } catch { return joinWanted(location.hash,undefined) }
  })
  const [joinKey,setJoinKey]=useState(0)
  const [fh,setFh]=useState<FriendHandle|null>(null)
  const [visiting,setVisiting]=useState(false)
  const friendTitle=useRef('')
  const [screen,setScreen]=useState<Screen>(joinOn?'join':'title')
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
  const [ask,setAsk]=useState<{info:Info;takeover:boolean;me:Who}>()
  const [welcome,setWelcome]=useState('')
  const [together,setTogether]=useState<Handle|null>(null)
  const [tip,setTip]=useState(false)
  useEffect(()=>{
    const facts={page:__PAGE__,iPhone:isIPhone(),homeScreen:onHomeScreen(),seenTip:tipSeen()}
    if (!showHomeScreenTip({...facts,hasWorlds:false})) return
    let gone=false
    list().then(w=>{ if (!gone && w.length===0) setTip(true) },()=>{})
    return ()=>{ gone=true }
  },[])
  const [made,setMade]=useState<{id:string;at:number}>()
  const arriving=useRef(0)
  const down=info.open===true || made?.id===info.id
  const copied=made?.id===info.id?made.at:info.copied
  const title=()=>{
    setHud(undefined)
    setStats('')
    setFailed(false)
    setWelcome('')
    setVisiting(false)
    setWorld({info:preview,resume:false,takeover:false})
    setScreen('title')
  }
  // Leaving a friend's game, or the join page: the key is forgotten and the title comes back.
  const leaveJoin=()=>{
    fh?.friend.stop()
    setJoinOn(false); setFh(null)
    title()
  }
  const optionsNow=useRef(options)
  optionsNow.current=options
  const stage:Stage={
    canvas:()=>canvas.current, options:()=>optionsNow.current, event:e=>onEvent.current(e), hud:h=>setHud(h), stats:t=>setStats(t),
    begin:()=>{ const old=session.current; session.current=undefined; old?.dispose(); setVisiting(true) },
    attach:s=>{ session.current=s },
  }
  const launch=(info:Info,resume:boolean,takeover:boolean,me:Who,from?:string,greet='')=>{
    setWelcome(greet)
    setWorld({info,resume,takeover,who:me,from})
    setScreen('loading')
  }
  // Nobody gets a fresh character without being asked while Guest has one here.
  const open=(info:Info,resume=false,takeover=false)=>{
    const me=player(who)
    setScreen('loading')
    if (!resume || !info.id) { launch(info,resume,takeover,me); return }
    const turn=++arriving.current
    // Unknown who is here: play as Guest, who never takes anyone's place.
    void peopleIn(info.id).then(people=>people,()=>undefined).then(people=>{
      if (turn!==arriving.current) return
      if (!people) { launch(info,resume,takeover,guest); return }
      const how=arrival(people,who)
      if (how==='ask') { setAsk({info,takeover,me}); setScreen('arrive') }
      else launch(info,resume,takeover,me,undefined,how==='welcome'?'Welcome, '+me.name+'.':'')
    })
  }
  const pause=(next:Screen='pause')=>{
    session.current?.input.stop()
    setScreen(next)
  }
  const joinBack=()=>{
    const p=fh?.state.panel
    if (p==='looking' || p==='getting') fh?.friend.cancel(); else leaveJoin()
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
    const game=new Session(el,world.info,world.resume,options,e=>onEvent.current(e),setHud,setStats,world.takeover,world.who??guest,world.from)
    session.current=game
    // A visit swaps the title's picture for the friend's; whichever is current is the one to close.
    return ()=>{ const now=session.current; session.current=undefined; now?.dispose() }
  },[world,blocked])
  const fstate=fh?.state
  useEffect(()=>{
    if (!fstate) return
    if (fstate.panel==='start') { friendTitle.current=fstate.title; setScreen('start') }
    else if (fstate.panel==='form' || fstate.panel==='looking' || fstate.panel==='problem' || fstate.panel==='getting') {
      if (visiting && fstate.panel!=='getting') title()
      setScreen('join')
    } else if (fstate.panel==='gone' || fstate.panel==='quiet') session.current?.input.stop()
  },[fstate]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(()=>{
    if (!Friend || !alone) return
    const again=()=>{
      if (!joinHash(location.hash)) return
      if (visiting) title()
      setScreen('join'); setJoinOn(true); setJoinKey(k=>k+1)
    }
    window.addEventListener('hashchange',again)
    return ()=>window.removeEventListener('hashchange',again)
  },[alone,visiting]) // eslint-disable-line react-hooks/exhaustive-deps
  const showing=screen==='playing'
  useEffect(()=>{
    if (!welcome || !showing) return
    const t=setTimeout(()=>setWelcome(''),5000)
    return ()=>clearTimeout(t)
  },[welcome,showing])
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

  const back=()=>{
    if (screen==='arrive') { arriving.current++; setScreen('list'); return }
    setScreen(info.id?'pause':'title')
  }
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
    if (tip && screen==='title' && e.code==='Escape') { rememberTip(); setTip(false); return }
    if (e.target instanceof HTMLInputElement && e.code!=='Escape') return
    if ((screen==='blocks' || screen==='bag' || screen==='swap') && (e.code==='KeyE' || e.code==='Escape')) play()
    else if (screen==='blocks' && /^Digit[1-9]$/.test(e.code)) select(+e.code[5]-1)
    else if (e.code==='Escape' && ['options','new','list','goals','arrive','keep','together'].includes(screen)) back()
    else if (e.code==='Escape' && screen==='join') joinBack()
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
        {hud.notice?<span className="dk-notice">{touch?hud.notice.replace('press Esc','tap Pause'):hud.notice}</span>:fstate?.panel==='quiet'?<span className="dk-notice">{fstate.text}</span>:welcome?<span className="dk-notice">{welcome}</span>:hud.slots[hud.selected]!==0 && <span>{ITEMS[hud.slots[hud.selected]].name}</span>}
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
          {showFullscreenButton({page:__PAGE__,touch,canFullscreen:canFullscreen(),fullscreen:isFullscreen()}) && <FullscreenButton/>}
          <button onClick={()=>session.current?.toggleView()}>View</button>
          <button onClick={()=>pause()}>Pause</button>
        </div>
      </>}
    </>}
    {Together && info.id && <Suspense fallback={null}><Together.Host key={world.info.id+':'+(world.from??'')} worldId={info.id}
      session={()=>session.current} touch={touch} toast={setWelcome} onHandle={setTogether}/></Suspense>}
    {Friend && joinOn && <Suspense fallback={null}><Friend.Host key={joinKey} stage={stage} onHandle={setFh}/></Suspense>}
    {Friend && fh && <Suspense fallback={null}><Friend.Overlay handle={fh} leave={leaveJoin}/></Suspense>}
    {!playing && <div className={'dk-screen dk-'+screen}>
      {screen==='title' && tip && <HomeScreenTip onDone={()=>setTip(false)}/>}
      {screen==='title' && !tip && <div className="dk-home">
        <Title/>
        <Player who={who} alone={alone}/>
        <nav>
          <button className="dk-go" onClick={()=>setScreen('new')}>New world</button>
          <button onClick={()=>setScreen('list')}>Saved worlds</button>
          {playLink({page:__PAGE__,touch}) && <PlayLink/>}
          {onQuit && showQuit({page:__PAGE__,homeScreen:onHomeScreen()})
            ?<div className="dk-pair"><button onClick={()=>setScreen('options')}>Options</button>
              <button onClick={onQuit}>Quit</button></div>
            :<button onClick={()=>setScreen('options')}>Options</button>}
        </nav>
      </div>}
      {screen==='new' && <Create open={open} back={back}/>}
      {screen==='list' && <Worlds open={w=>open(w,true)} back={back}/>}
      {screen==='options' && <Settings options={options} muted={muted} back={back} fullscreen={__PAGE__ && alone && canFullscreen()} line={optionsLine({page:__PAGE__,iPhone:isIPhone(),homeScreen:onHomeScreen()})} change={o=>{
        setOptions(o)
        try { localStorage.setItem('dominikraft.options',JSON.stringify(o)) } catch { /* session only */ }
      }}/>}
      {screen==='goals' && <MilestoneList done={hud?.milestones ?? []} back={back}/>}
      {screen==='arrive' && ask && <Arrive name={ask.me.name}
        guest={()=>launch(ask.info,true,ask.takeover,ask.me,'guest')}
        fresh={()=>launch(ask.info,true,ask.takeover,ask.me,undefined,'Welcome, '+ask.me.name+'.')}
        back={back}/>}
      {screen==='keep' && info.id && <Keep id={info.id} down={down} copied={copied} back={()=>setScreen('pause')} play={play}
        saved={()=>session.current?.saved() ?? Promise.resolve(false)}
        made={()=>session.current?.fileMade() ?? Promise.resolve(false)}
        done={at=>setMade({id:info.id,at})}/>}
      {Together && screen==='together' && together && <Suspense fallback={null}>
        <Together.Panel handle={together} touch={touch} back={()=>setScreen('pause')} play={play}/></Suspense>}
      {Friend && screen==='join' && fh && <Suspense fallback={null}>
        <Friend.Panel handle={fh} who={who} touch={touch} back={leaveJoin}/></Suspense>}
      {screen==='loading' && <p>Growing your world…</p>}
      {screen==='saving' && <p>Saving your world…</p>}
      {blocked && <div className="dk-panel">
        <h2>{screen==='busy'?'This world is open in another tab.':'This world went on in another tab.'}</h2>
        {screen==='busy' && <button className="dk-go" onClick={()=>open(info,true,true)}>Play here instead</button>}
        <button onClick={title}>Back</button>
      </div>}
      {(screen==='start' || screen==='pause') && <div className="dk-panel">
        <h2>{screen==='start'?(visiting?friendTitle.current:info.name):'Paused'}</h2>
        <button className="dk-go" onClick={()=>{
          if (tapToPlayEntersFullscreen({page:__PAGE__,touch,canFullscreen:canFullscreen()}) && !isFullscreen()) void enter()
          play()
        }}>{touch?'Tap to play':'Click to play'}</button>
        <p>{controls} {!touch && 'E opens your bag. F5 changes view.'}</p>
        <button onClick={()=>session.current?.toggleView()}>View · {cameraLabel(hud?.camera ?? 0)}</button>
        {!info.building && <button onClick={()=>setScreen('goals')}>Goals · {(hud?.milestones?.length ?? 0)}/{MILESTONES.length}</button>}
        <button onClick={()=>setScreen('options')}>Options</button>
        {Together && info.id && together && <Suspense fallback={null}>
          <Together.Button handle={together} open={()=>setScreen('together')}/></Suspense>}
        {info.id && (down?<>
          <button onClick={()=>setScreen('keep')}>Save a new copy of the file</button>
          {copied && <small className="dk-note">Your last copy is from {new Date(copied).toLocaleDateString()}.</small>}
        </>:<button onClick={()=>setScreen('keep')}>Keep this world as a file</button>)}
        {!visiting && <button onClick={()=>{setScreen('saving'); session.current?.finish()}}>Save and quit</button>}
        {visiting && <button data-dk="leave" onClick={leaveJoin}>Leave</button>}
        {failed && <button onClick={()=>{session.current?.discard(); title()}}>Leave without saving</button>}
      </div>}
      {screen==='blocks' && hud && <Catalogue hud={hud} select={select} done={play}
        equip={id=>{session.current?.input.equip(id);play()}}/>}
      {screen==='bag' && hud?.bag && <Inventory b={hud.bag} send={a=>session.current?.command(a)} done={play} touch={touch}/>}
      {screen==='swap' && hud?.swap && <Swap swap={hud.swap} onSwap={i=>session.current?.swapCommand('trade',i)} done={play}/>}
      {screen==='dead' && <div className="dk-panel">
        <h2>You died</h2><p>{hud?.status?.death}</p>
        <button className="dk-go" onClick={play}>Respawn</button>
        {visiting?<button onClick={leaveJoin}>Leave</button>
          :<button onClick={()=>{setScreen('saving');session.current?.finish()}}>Title</button>}
      </div>}
    </div>}
    {failed && <div className="dk-warning" role="alert">Couldn’t save. Check your storage.</div>}
  </div>
}

function Arrive({name,guest,fresh,back}:{name:string;guest:()=>void;fresh:()=>void;back:()=>void}) {
  const ref=useFirstFocus<HTMLDivElement>()
  return <div className="dk-panel" ref={ref}>
    <h2>{name} is new here.</h2>
    <p>Guest has played in this world. Carry on with Guest’s things and place, or start fresh?</p>
    <button className="dk-go" onClick={guest}>Carry on from Guest</button>
    <button onClick={fresh}>Start fresh</button>
    <button onClick={back}>Back</button>
  </div>
}
