import { wildlife } from './wildlife'
import { findSpawn } from './core/gen'
import type { Person } from './person'
import { Game, type Controls, type View } from './game'
import type { Job, Result } from './pool'
import { areasFor, load, write } from './saves'
import { Stream } from './stream'
import { lockWorld, type WorldLock } from './world-lock'

import type { Room } from './net/room'
import type { Happening } from './net/line'

const scope=self
const send = (result:Result,buffers:Transferable[]=[]) => scope.postMessage(result,{transfer:buffers})
let game:Game, local:Person, stream:Stream, radius:number
function focus() {
  stream.focus(Array.from(game.people.values(),p=>({x:p.player.x,z:p.player.z,radius,local:p===local})))
}
let sentMap={n:-1,version:-1,at:0}
/** Tells the view where the world begins (a compass points there) and, now and then, the pixels of the map in the hand. */
const homed=(v:View,g?:Game,fresh=false)=>{
  if (!g) return v
  v.home={x:g.spawn.x,z:g.spawn.z}
  if (fresh) sentMap={n:-1,version:-1,at:0}
  const m=v.map, now=performance.now()
  if (m && (m.n!==sentMap.n || (m.version!==sentMap.version && now-sentMap.at>400))) {
    const px=g.maps.get(m.n)?.px
    if (px) { m.pixels=px.slice(); sentMap={n:m.n,version:m.version,at:now} }
  }
  return v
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
    else if (__TOGETHER__) connection?.room?.host?.effect(effect)
  },saved?.areas.keys,people)
  local=game.join(who.id,who.name)
  if (info.id && (migrate || !saved || from || !Object.hasOwn(people,key)))
    await write(info.id,{info,...game.snapshot(),chunks:new Map()})
  if (info.id && !info.building) game.creatures=wildlife(game,radius)
  stream = new Stream(game.world,job.ports,new Map(),send,()=>{
    if (ready) return
    ready=true
    send({type:'ready',view:homed(game.view(local.id),game,true),yaw:local.state.yaw,pitch:local.state.pitch})
  },saved?.areas ?? areasFor(job.info.id))
  stream.enable(active)
  focus()
}

type End='finish'|'close'|'moved'
let ending:End | undefined
let writing=false, again=false, openers=0
let tags:number[]=[]
let admission:((ok:boolean)=>void)|undefined
let retry:ReturnType<typeof setTimeout> | undefined
const deferred:Job[]=[]

function request(kind:'save'|End) {
  if (stopped || (kind==='save' && (!ready || ending))) return
  if (kind!=='save') {
    if (__TOGETHER__ && connection) endLine('bye')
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
    const asked=openers, mine=tags, admit=admission
    admission=undefined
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
            // A friend's land still has the wall. A new start brings them back in without it.
            if (connection?.room) endLine('broken')
          } else if (!stream.removingWall) send({type:'opened'})
        }
      }
      ok=true
      done.push(...mine)
    } catch {
      ok=false
      send({type:'failed',tags:mine})
    }
    admit?.(ok)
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

// The serial belongs to this particular opening of the carrier. In particular,
// a late save or import cannot admit somebody onto a replacement line.
type Connection={
  line:number; room?:Room; writable:boolean; admitted:boolean; waiting:Uint8Array[]
  since:number; ticks:Controls[]
}
let connection:Connection|undefined
let visiting=false

function report(c:Connection,h:Happening) {
  if (connection!==c) return
  if (h.type==='left' || h.type==='refused') {
    connection=undefined
    stream?.enable(!visiting && active)
    const answered=c.room?.unanswered??c.ticks.length
    if (!visiting && answered) send({type:'view',view:homed(local.view(),game),answered})
  }
  send({type:'happen',line:c.line,h})
}
function endLine(how:'bye'|'cut'|'broken'|'remove') {
  const c=connection
  if (!c || how==='remove' && visiting) return
  if (c.room) {
    try { c.room.close(how); return } catch { how='broken' }
  }
  report(c,{type:'left',name:'',why:how==='remove'?'removed':how})
}
function release(c:Connection) {
  if (c!==connection || !c.room || !c.admitted) return
  for (const b of c.waiting.splice(0)) {
    if (c!==connection) break
    c.room.receive(b)
  }
}
function connect(line:number,name?:string) {
  if (connection) endLine('cut')
  const c:Connection={line,writable:true,admitted:visiting,waiting:[],since:performance.now(),ticks:[]}
  connection=c
  if (!visiting) {
    if (!ready || !game.info.id) return endLine('broken')
    stream.enable(true)
    admission=ok=>{
      if (connection!==c) return
      if (!ok) return endLine('broken')
      c.admitted=true
      try { release(c) } catch { endLine('broken') }
    }
    request('save')
  }
  if (__TOGETHER__) void import('./net/room').then(({Room})=>{
    if (connection!==c) return
    c.room=new Room(visiting?{
      host:false,name:name!,
      start:(g,p)=>{
        game=g; local=p
        send({type:'generate',info:g.info})
      },
    }:{host:true,game,local,areas:stream.areas!,edits:stream.edits},{
      send:(bytes,last)=>{
        if (c!==connection || !c.writable && !last) return false
        send({type:'send',line,bytes})
        return true
      },
      happen:h=>report(c,h),
      effect:effect=>send({type:'effect',effect}),
      frame:answered=>{
        if (!ready || c!==connection) return
        send({type:'view',view:homed(c.room!.view(),c.room!.friend?.game??game),answered})
        focus()
        stream.schedule()
      },
    },c.since)
    for (const tick of c.ticks.splice(0)) c.room.input(tick)
    if (!active) c.room.clear()
    c.room.start()
    release(c)
  }).catch(()=>{ if (connection===c) endLine('broken') })
}

function network(data:Job) {
  const c=connection
  switch (data.type) {
    case 'join':
      if (game || visiting) return true
      visiting=true
      radius=data.distance
      connect(data.line,data.who.name)
      return true
    case 'together':
      if (!visiting) connect(data.line)
      return true
    case 'ports': {
      const room=c?.room
      if (!room?.friend || !game || stream) return true
      stream=new Stream(game.world,data.ports,new Map(),(m,b)=>{
        if (connection!==c) return
        if (m.type==='error') endLine('broken')
        else send(m,b)
      },()=>{
        if (ready || c!==connection) return
        ready=true
        send({type:'ready',view:homed(room.view(),room.friend?.game??game,true),yaw:local.state.yaw,pitch:local.state.pitch})
        room.entered()
      },room.friend.areas)
      focus()
      return true
    }
    case 'carrier':
      if (c && c.line===data.line) c.writable=data.ready
      return true
    case 'receive':
      if (!c || c.line!==data.line) return true
      if (c.room && c.admitted) c.room.receive(data.bytes)
      else if (c.waiting.length<20 && data.bytes.length<=131072) c.waiting.push(data.bytes)
      else endLine('broken')
      return true
    case 'bye': case 'cut': case 'remove':
      if (c?.line===data.line) endLine(data.type)
      return true
    case 'active':
      if (!c) break
      active=data.active
      if (!active) c.room?.clear()
      return true
    case 'tick':
      if (!c) break
      if (ready) {
        if (!c.room) c.ticks.push(data.controls) // Session allows at most three outstanding
        else {
          c.room.input(data.controls)
          if (!active) c.room.clear()
        }
      }
      return true
  }
  if (!visiting) return false
  // A visitor never falls through to start(), the lock, or the save queue.
  if (data.type==='close') {
    endLine('bye')
    stopped=true
    send({type:'closed'})
  } else if (data.type==='radius') {
    radius=data.distance
    if (stream) focus()
  } else if (ready && c?.room?.friend) {
    const room=c.room
    if (data.type==='bag') room.friend!.action(data.action)
    if (data.type==='swap') room.friend!.swap(data.action,data.index)
    if (data.type==='camera') {
      local.cycleCamera()
      send({type:'refresh',view:homed(room.view(),room.friend?.game??game,true)})
    }
  }
  return true
}

function handle(data:Job) {
  if (stopped) return
  // If the handover fails, the session still needs replies to its outstanding ticks.
  if (ending && data.type!=='close') {
    if (ending!=='close' && data.type!=='save') deferred.push(data)
    return
  }
  if (__TOGETHER__ && (connection || visiting || data.type==='join' || data.type==='together' || 'line' in data)) {
    try { if (network(data)) return } catch { endLine('broken'); return }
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
      send({type:'refresh',view:homed(game.view(local.id),game,true)})
      break
    case 'bag':
      if (!ready) return
      local.life.action(data.action)
      if (data.action.kind==='respawn') focus()
      send({type:'refresh',view:homed(game.view(local.id),game)})
      break
    case 'swap':
      if (!ready) return
      if (data.action==='close') local.closeSwap()
      else if (data.index!==undefined) local.doSwap(data.index)
      send({type:'refresh',view:homed(game.view(local.id),game)})
      break
    case 'tick':
      if (!active || !ready) return
      game.tick({[local.id]:data.controls})
      send({type:'view',view:homed(game.view(local.id),game)})
      focus()
      stream.schedule()
  }
}

scope.onmessage = ({data}:MessageEvent<Job>)=>handle(data)
