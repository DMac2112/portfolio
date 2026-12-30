import { wildlife } from './wildlife'
import { findSpawn } from './core/gen'
import type { Person } from './person'
import { Game } from './game'
import type { Job, Result } from './pool'
import { areasFor, load, write } from './saves'
import { Stream } from './stream'
import { lockWorld, type WorldLock } from './world-lock'

const send = (result:Result,buffers:Transferable[]=[]) => self.postMessage(result,{transfer:buffers})
let game:Game, local:Person, stream:Stream, radius:number
function focus() {
  stream.focus(Array.from(game.people.values(),p=>({x:p.player.x,z:p.player.z,radius,local:p===local})))
}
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
  const {who,from}=job,key=who.name.toLowerCase()
  info.start??=findSpawn(info.seed)
  const people=saved?.people??{}
  if (from && from!==key) {
    if (!Object.hasOwn(people,from) || Object.hasOwn(people,key)) throw new Error('Character unavailable')
    const moved={...people[from],name:who.name}
    delete people[from]
    Object.defineProperty(people,key,{value:moved,enumerable:true,configurable:true,writable:true})
  }
  game=new Game(info,info.start,saved?.world,effect=>{
    if (effect.to===who.id) send({type:'effect',effect})
  },saved?.areas.keys,people)
  local=game.join(who.id,who.name)
  if (info.id && (migrate || !saved || from || !Object.hasOwn(people,key)))
    await write(info.id,{info,...game.snapshot(),chunks:new Map()})
  if (info.id && !info.building) game.creatures=wildlife(game,radius)
  stream = new Stream(game.world,job.ports,new Map(),send,()=>{
    if (ready) return
    ready=true
    send({type:'ready',view:game.view(local.id),yaw:local.state.yaw,pitch:local.state.pitch})
  },saved?.areas ?? areasFor(job.info.id))
  stream.enable(active)
  focus()
}

type End='finish'|'close'|'moved'
let ending:End | undefined
let writing=false, again=false, openers=0
let tags:number[]=[]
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
  const done:number[]=[]
  do {
    again=false
    // Whoever asks while this write runs is covered by the next round.
    const asked=openers, mine=tags
    openers=0
    tags=[]
    try {
      if (ready && game.info.id) {
        const info={...game.info,updated:Date.now()}
        if (asked) {
          info.copied=Date.now()
          if (!game.info.open) info.open=true
        }
        const chunks=stream.save()
        await write(info.id,{info,...structuredClone(game.snapshot()),chunks})
        stream.committed(chunks)
        if (asked) {
          game.info.copied=info.copied
          if (!game.info.open) {
            game.info.open=true
            stream.open(local.player)
          } else if (!stream.removingWall) send({type:'opened'})
        }
      }
      ok=true
      done.push(...mine)
    } catch {
      ok=false
      send({type:'failed',tags:mine})
    }
  } while (again)
  writing=false
  if (!ending) { if (ok) send({type:'saved',tags:done}); return }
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
      if (!ready || !game.info.id) return
      openers++
      request('save')
      break
    case 'save':
      if (data.tag!==undefined) tags.push(data.tag)
      request('save')
      break
    case 'finish': case 'close': {
      const end=data.type
      void opening.then(()=>request(end))
      break
    }
    case 'active': active=data.active; stream?.enable(active); break
    case 'radius':
      radius=data.distance
      if (game?.creatures) game.creatures=wildlife(game,radius,game.creatures.save())
      if (stream) focus()
      break
    case 'camera':
      if (!ready) return
      local.cycleCamera()
      send({type:'refresh',view:game.view(local.id)})
      break
    case 'bag':
      if (!ready) return
      local.life.action(data.action)
      if (data.action.kind==='respawn') focus()
      send({type:'refresh',view:game.view(local.id)})
      break
    case 'swap':
      if (!ready) return
      if (data.action==='close') local.closeSwap()
      else if (data.index!==undefined) local.doSwap(data.index)
      send({type:'refresh',view:game.view(local.id)})
      break
    case 'tick':
      if (!active || !ready) return
      game.tick({[local.id]:data.controls})
      send({type:'view',view:game.view(local.id)})
      focus()
      stream.schedule()
  }
}

self.onmessage = ({data}:MessageEvent<Job>)=>handle(data)
