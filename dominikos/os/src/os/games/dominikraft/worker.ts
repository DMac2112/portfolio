import { wildlife } from './wildlife'
import { findSpawn } from './core/gen'
import { Game } from './game'
import type { Job, Result } from './pool'
import { load, write } from './saves'
import { Stream } from './stream'

const send = (result:Result,buffers:Transferable[]=[]) => self.postMessage(result,{transfer:buffers})
let game:Game, stream:Stream, radius:number
let active=true, ready=false, closing=false

async function start(job:Extract<Job,{type:'start'}>) {
  radius=job.distance
  const saved = job.resume ? await load(job.info.id) : undefined
  if (job.resume && !saved) throw new Error('Missing world')
  if (closing) return
  game = new Game(job.info,saved?.state.position ?? findSpawn(job.info.seed),saved?.state,
    effect=>send({type:'effect',effect}))
  if (job.info.id && !job.info.building) game.creatures=wildlife(game,radius)
  stream = new Stream(game.world,job.ports,saved?.chunks ?? new Map(),send,()=>{
    if (ready) return
    ready=true
    send({type:'ready',view:game.view(),yaw:game.state.yaw,pitch:game.state.pitch})
  })
  stream.enable(active)
  stream.focus(game.player.x,game.player.z,radius)
}

async function save(request:'save'|'finish'|'close') {
  const close=request==='close'
  if (close) { closing=true; stream?.enable(false) }
  try {
    if (ready && game.info.id) {
      const info = {...game.info,updated:Date.now()}
      await write(info.id,{info,state:game.snapshot(),chunks:stream.save()})
      send({type:request==='finish' ? 'finished' : 'saved'})
    }
  } catch { send({type:'failed'}) }
  if (close) send({type:'closed'})
}

self.onmessage = ({data}:MessageEvent<Job>)=>{
  switch (data.type) {
    case 'start': void start(data).catch(()=>send({type:'error'})); break
    case 'save': case 'finish': case 'close': void save(data.type); break
    case 'active': active=data.active; stream?.enable(active); break
    case 'radius':
      radius=data.distance
      if (game?.creatures) game.creatures=wildlife(game,radius,game.creatures.save())
      if (stream) stream.focus(game.player.x,game.player.z,radius)
      break
    case 'camera':
      if (!ready || closing) return
      game.cycleCamera()
      send({type:'refresh',view:game.view()})
      break
    case 'bag':
      if (!ready || closing) return
      game.life.action(data.action)
      if (data.action.kind==='respawn') stream.focus(game.player.x,game.player.z,radius)
      send({type:'refresh',view:game.view()})
      break
    case 'swap':
      if (!ready || closing) return
      if (data.action==='close') game.closeSwap()
      else if (data.index!==undefined) game.doSwap(data.index)
      send({type:'refresh',view:game.view()})
      break
    case 'tick':
      if (!active || !ready || closing) return
      send({type:'view',view:game.tick(data.controls)})
      stream.focus(game.player.x,game.player.z,radius)
      stream.schedule()
  }
}
