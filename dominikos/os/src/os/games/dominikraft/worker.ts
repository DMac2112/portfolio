import { wildlife } from './wildlife'
import { findSpawn } from './core/gen'
import { Game } from './game'
import type { Job, Result } from './pool'
import { areasFor, load, write } from './saves'
import { Stream } from './stream'
import { lockWorld, type WorldLock } from './world-lock'

const send = (result:Result,buffers:Transferable[]=[]) => self.postMessage(result,{transfer:buffers})
let game:Game, stream:Stream, radius:number
let active=true, ready=false, stopped=false
let lock:WorldLock | undefined
let opening:Promise<void>

async function start(job:Extract<Job,{type:'start'}>) {
  radius=job.distance
  lock=await lockWorld(job.info.id,job.takeover,()=>void opening.then(()=>request('moved')))
  if (!lock) { stopped=true; send({type:'busy'}); return }
  const saved = job.resume ? await load(job.info.id) : undefined
  if (job.resume && !saved) throw new Error('Missing world')
  // A second tab may have stale menu metadata after a handover.
  const info=saved?.info ?? job.info
  const migrate=!!saved && !info.open && !info.wall
  const spawn=migrate || !saved ? findSpawn(info.seed) : saved.state.position
  game = new Game(info,spawn,saved?.state,effect=>send({type:'effect',effect}),saved?.areas.keys)
  if (info.id && (migrate || !saved))
    await write(info.id,{info,state:game.snapshot(),chunks:new Map()})
  if (info.id && !info.building) game.creatures=wildlife(game,radius)
  stream = new Stream(game.world,job.ports,new Map(),send,()=>{
    if (ready) return
    ready=true
    send({type:'ready',view:game.view(),yaw:game.state.yaw,pitch:game.state.pitch})
  },saved?.areas ?? areasFor(job.info.id))
  stream.enable(active)
  stream.focus(game.player.x,game.player.z,radius)
}

type End='finish'|'close'|'moved'
let ending:End | undefined
let writing=false, again=false, openingWall=false
let retry:ReturnType<typeof setTimeout> | undefined
const deferred:Job[]=[]

function request(kind:'save'|End) {
  if (stopped || (kind==='save' && (!ready || ending))) return
  if (kind!=='save') {
    clearTimeout(retry)
    if (!ending || kind==='close' || (kind==='moved' && ending==='finish')) ending=kind
    stream?.enable(false)
  }
  if (writing) { again=true; return }
  void drain()
}

async function drain() {
  writing=true
  let ok=false
  do {
    again=false
    const unlock=openingWall
    try {
      if (ready && game.info.id) {
        const info={...game.info,updated:Date.now()}
        if (unlock) info.open=true
        const chunks=stream.save()
        await write(info.id,{info,state:structuredClone(game.snapshot()),chunks})
        stream.committed(chunks)
        if (unlock) {
          openingWall=false
          game.info.open=true
          stream.open(game.player)
        }
      }
      ok=true
    } catch {
      if (unlock) openingWall=false
      ok=false
      send({type:'failed'})
    }
  } while (again)
  writing=false
  if (!ending) { if (ok) send({type:'saved'}); return }
  if (!ok) {
    lock?.refuse()
    // A disposed window no longer has a timer. Keep its final batch and lock.
    if (ending==='close') retry=setTimeout(()=>request('close'),10000)
    else {
      ending=undefined
      stream.enable(active)
      for (const job of deferred.splice(0)) handle(job)
    }
    return
  }
  stopped=true
  await lock?.release()
  send({type:ending==='close'?'closed':ending==='finish'?'finished':'moved'})
}

function handle(data:Job) {
  if (stopped) return
  // If the handover fails, the session still needs replies to its outstanding ticks.
  if (ending && data.type!=='close') {
    if (ending!=='close' && data.type!=='save') deferred.push(data)
    return
  }
  switch (data.type) {
    case 'start':
      opening=start(data).catch(async()=>{
        stopped=true
        await lock?.release()
        send({type:'error'})
      })
      break
    case 'open':
      if (!ready || !game.info.id || openingWall || stream.removingWall) return
      if (game.info.open) { send({type:'opened'}); return }
      openingWall=true
      request('save')
      break
    case 'save': request(data.type); break
    case 'finish': case 'close': {
      const end=data.type
      void opening.then(()=>request(end))
      break
    }
    case 'active': active=data.active; stream?.enable(active); break
    case 'radius':
      radius=data.distance
      if (game?.creatures) game.creatures=wildlife(game,radius,game.creatures.save())
      if (stream) stream.focus(game.player.x,game.player.z,radius)
      break
    case 'camera':
      if (!ready) return
      game.cycleCamera()
      send({type:'refresh',view:game.view()})
      break
    case 'bag':
      if (!ready) return
      game.life.action(data.action)
      if (data.action.kind==='respawn') stream.focus(game.player.x,game.player.z,radius)
      send({type:'refresh',view:game.view()})
      break
    case 'swap':
      if (!ready) return
      if (data.action==='close') game.closeSwap()
      else if (data.index!==undefined) game.doSwap(data.index)
      send({type:'refresh',view:game.view()})
      break
    case 'tick':
      if (!active || !ready) return
      send({type:'view',view:game.tick(data.controls)})
      stream.focus(game.player.x,game.player.z,radius)
      stream.schedule()
  }
}

self.onmessage = ({data}:MessageEvent<Job>)=>handle(data)
