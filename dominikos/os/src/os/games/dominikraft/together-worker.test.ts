import { afterEach, expect, it, vi } from 'vitest'
import { Chunk } from './core/chunk'
import { B } from './core/blocks'
import { stack } from './core/items'
import { Game, neutral } from './game'
import { MemoryDB } from './memory-db.test-helper'
import { Pipe } from './net/pipe'
import { encode, type Link } from './net/wire'
import { random } from './core/noise'
import type { Job, Result } from './pool'

const info={id:'worker-pair',name:'Home',seed:782,building:false,updated:1,start:{x:8.5,y:5,z:8.5}}
const channels:MessagePort[]=[]
afterEach(()=>{ channels.forEach(p=>p.close()); channels.length=0; vi.restoreAllMocks(); vi.unstubAllGlobals() })

// Each imported module has its own worker global, but the simulated network carries
// the actual encoded messages emitted by those modules.
async function pair(options:{wide?:boolean;name?:string;failAdmission?:boolean;building?:boolean;otherBuild?:boolean;visitorNoStorage?:boolean}={}) {
  const worldInfo={...info,building:options.building ?? info.building}
  const db=new MemoryDB(); db.install()
  const game=new Game(worldInfo,info.start)
  game.join('host','Host')
  // The guest has been in this world before, so both stand on the same spot.
  game.join('known','Guest'); game.leave('known')
  db.records.set('saves:"worker-pair"',{info:worldInfo,...game.snapshot()})
  vi.stubGlobal('navigator',{locks:{request:async (_:string,__:unknown,grant:(lock:unknown)=>Promise<void>)=>grant({})}})
  const line=new Pipe(80,40,9), intervals=new Map<number,()=>void>(); let timer=0
  vi.spyOn(performance,'now').mockImplementation(line.now)
  vi.spyOn(globalThis,'setInterval').mockImplementation(((fn:()=>void)=>{ intervals.set(++timer,fn); return timer }) as typeof setInterval)
  vi.spyOn(globalThis,'clearInterval').mockImplementation(((id:number)=>{ intervals.delete(id) }) as typeof clearInterval)
  let altered=false
  const endpoint=async (host:boolean)=>{
    vi.resetModules()
    const messages:Result[]=[]
    const games:Game[]=[]
    const {Game:WorkerGame}=await import('./game')
    const join=WorkerGame.prototype.join
    vi.spyOn(WorkerGame.prototype,'join').mockImplementation(function(this:Game,...args:Parameters<Game['join']>) {
      if (!games.includes(this)) games.push(this)
      return join.apply(this,args)
    })
    const scope={onmessage:undefined as unknown as (e:{data:Job})=>void,postMessage:(m:Result)=>{
      messages.push(m)
      if(m.type==='send') {
        const bytes=!host && options.otherBuild && !altered
          ? (altered=true,encode({kind:'hello',seq:1,name:options.name ?? 'Guest',build:'another-build'})) : m.bytes
        ;(host?line.fromHost:line.fromFriend)(bytes)
      }
      if(m.type==='generate') scope.onmessage({data:{type:'ports',ports:generators()}})
    }}
    vi.stubGlobal('self',scope)
    await import('./worker')
    return {messages,games,send:(data:Job)=>scope.onmessage({data})}
  }
  function generators() {
    const {port1,port2}=new MessageChannel(); channels.push(port1,port2)
    port2.onmessage=({data:[cx,cz]})=>{
      const c=new Chunk(cx,cz)
      if(cx===0 && cz===0 || options.wide && Math.abs(cx)<9 && Math.abs(cz)<9)c.ids.fill(B.stone,0,256*5)
      port2.postMessage({cx,cz,ids:c.ids,meta:c.meta})
    }
    return [port1]
  }
  const host=await endpoint(true), friend=await endpoint(false)
  line.connect({receive:(bytes:Uint8Array)=>host.send({type:'receive',line:1,bytes}),cut:()=>host.send({type:'cut',line:1})} as Link,
    {receive:(bytes:Uint8Array)=>friend.send({type:'receive',line:1,bytes}),cut:()=>friend.send({type:'cut',line:1})} as Link)
  host.send({type:'start',who:{id:'host',name:'Host'},info:worldInfo,resume:true,ports:generators(),distance:options.wide?2:0,takeover:false})
  await vi.waitFor(()=>expect(host.messages.some(m=>m.type==='ready')).toBe(true))
  if (options.failAdmission) db.abortNext=true
  host.send({type:'together',line:1})
  if (options.visitorNoStorage) {
    await vi.waitFor(()=>expect(host.messages.some(m=>m.type==='saved')).toBe(true))
    vi.stubGlobal('indexedDB',{open:()=>{throw new Error('visitor storage used')}})
    vi.stubGlobal('navigator',{locks:{request:()=>{throw new Error('visitor lock used')}}})
  }
  friend.send({type:'join',who:{id:'guest',name:options.name ?? 'Guest'},distance:options.wide?2:0,line:1})
  const step=async (n=1)=>{ for(let i=0;i<n;i++) { intervals.forEach(fn=>fn()); line.advance(50); await new Promise(resolve=>setTimeout(resolve,0)) } }
  return {host,friend,line,step,db,endpoint}
}

it('connects real workers and exchanges gameplay over the pipe',async()=>{
  const {host,friend,line,step,endpoint}=await pair()
  for(let i=0;i<100 && !friend.messages.some(m=>m.type==='ready');i++) await step()
  expect(friend.messages.some(m=>m.type==='ready')).toBe(true)
  expect(friend.messages).toContainEqual(expect.objectContaining({type:'happen',h:expect.objectContaining({type:'joined'})}))
  const g=host.games[0], guest=g.people.get('friend')!
  expect(guest).toBeDefined()
  g.world.set(8,5,6,B.chest)
  guest.data.bag.pack[0]=stack(B.bricks,5)
  const use={...neutral(),pitch:-.5,place:true}
  friend.send({type:'tick',controls:use}); host.send({type:'tick',controls:use})
  await step(25)
  expect(guest.data.bag.chest).toBe(g.people.get('host')!.data.bag.chest)
  expect(guest.data.bag.chest).toBeDefined()
  friend.send({type:'bag',action:{kind:'shift',index:0}})
  await step(25)
  expect(g.things.chests['8,5,6'][0].count).toBe(5)
  friend.send({type:'bag',action:{kind:'close'}})
  host.send({type:'bag',action:{kind:'close'}})
  await step(10)
  guest.hurt(100,'test')
  await step(20)
  const dead=friend.messages.filter((m):m is Extract<Result,{type:'view'}>=>m.type==='view').at(-1)
  expect(dead?.view.status?.death).toBe('test')
  friend.send({type:'bag',action:{kind:'respawn'}})
  await step(30)
  expect(guest.data.body.health).toBe(20)
  const before=friend.messages.filter(m=>m.type==='view').length
  const start={x:guest.player.x,z:guest.player.z}
  for(let i=0;i<20;i++) { friend.send({type:'tick',controls:{...neutral(),forward:1}}); host.send({type:'tick',controls:neutral()}); await step() }
  await step(10)
  expect(Math.hypot(guest.player.x-start.x,guest.player.z-start.z)).toBeGreaterThan(.1)
  expect(friend.messages.filter(m=>m.type==='view').length).toBeGreaterThan(before)
  expect(line.toHost).toBeGreaterThan(0)
  expect(line.toFriend).toBeGreaterThan(0)
  guest.data.bag.pack[0]=stack(B.bricks,5)
  line.pause(5500)
  await step(105)
  expect(host.messages).toContainEqual(expect.objectContaining({type:'happen',h:{type:'quiet',on:true}}))
  await step(10)
  expect(host.messages).toContainEqual(expect.objectContaining({type:'happen',h:{type:'quiet',on:false}}))
  line.cut()
  expect(g.people.has('friend')).toBe(false)
  expect(host.messages).toContainEqual(expect.objectContaining({type:'happen',h:expect.objectContaining({type:'left'})}))
  const returning=await endpoint(false)
  line.connect({receive:(bytes:Uint8Array)=>host.send({type:'receive',line:2,bytes}),cut:()=>host.send({type:'cut',line:2})} as Link,
    {receive:(bytes:Uint8Array)=>returning.send({type:'receive',line:2,bytes}),cut:()=>returning.send({type:'cut',line:2})} as Link)
  host.send({type:'together',line:2})
  returning.send({type:'join',who:{id:'guest',name:'Guest'},distance:0,line:2})
  for(let i=0;i<100 && !returning.messages.some(m=>m.type==='ready');i++) await step()
  expect(returning.messages.some(m=>m.type==='ready')).toBe(true)
  expect(g.people.get('friend')?.data.bag.pack[0]).toEqual(stack(B.bricks,5))
  line.cut()
})


/** Presses everything at random, the same way for the same seed. */
function wild(seed:number) {
  const r=random(seed)
  let c=neutral()
  return ()=>{
    if (r()<.15) c={...c,forward:[1,1,0,-1][Math.floor(r()*4)],right:[0,0,1,-1][Math.floor(r()*4)]}
    if (r()<.2) c={...c,pitch:-1.55+r()*1.9}
    if (r()<.2) c={...c,mine:!c.mine}
    return c={...c,yaw:c.yaw+(r()-.5)*.5,place:r()<.2,jump:r()<.15,sneak:r()<.08,sprint:r()<.3,toggleFlight:r()<.02,
      drop:r()<.02,selected:Math.floor(r()*9)}
  }
}
it.each([['building',true],['survival',false]])('two people playing wildly keep one and the same %s world',async(_,building)=>{
  const {host,friend,line,step}=await pair({building,wide:true})
  for(let i=0;i<100 && !friend.messages.some(m=>m.type==='ready');i++) await step()
  const g=host.games[0],mine=friend.games[0],guest=g.people.get('friend')!,seen=()=>mine.people.get('friend')!
  if (!building) for (const p of [guest,g.people.get('host')!])
    p.data.bag.pack.splice(0,6,stack(B.stone,64),stack(B.oak_planks,64),stack(B.torch,64),stack(B.oak_door,16),stack(B.crafting_table,9),stack(B.chest,9))
  const a=wild(3),b=wild(8),effects=()=>friend.messages.filter(m=>m.type==='effect').map(m=>m.effect)
  for(let i=0;i<900;i++) {
    host.send({type:'tick',controls:a()}); friend.send({type:'tick',controls:b()})
    if (i%40===0) for (const w of [host,friend]) w.send({type:'bag',action:{kind:'close'}})
    if (i===300) line.pause(300)
    await step()
  }
  for (const w of [host,friend]) { w.send({type:'bag',action:{kind:'close'}}); w.send({type:'tick',controls:neutral()}) }
  // Random walks end anywhere, and a sound carries 24 blocks: break one right beside the friend.
  const {x,y,z}=guest.player,hit={x:Math.floor(x)+1,y:Math.floor(y)+2,z:Math.floor(z),nx:0,ny:1,nz:0,distance:2}
  g.world.set(hit.x,hit.y,hit.z,B.stone); g.breakBlock(hit,0,false,'host')
  await step(60)
  const bad=[...host.messages,...friend.messages].filter(m=>m.type==='error' || m.type==='happen' && !['joined'].includes(m.h.type))
  expect(bad).toEqual([])
  // The other one's broken blocks are heard too; one's own carry the whole ray hit.
  expect(effects().some(e=>e.kind==='break' && Object.keys(e.at??{}).length===3)).toBe(true)
  let shared=0,changed=0
  for (const [k,c] of g.world.chunks) {
    const d=mine.world.chunks.get(k)
    if (!d) continue
    shared++
    if (c.modified) changed++
    for (let i=0;i<c.ids.length;i++) if (c.ids[i]!==d.ids[i] || c.meta[i]!==d.meta[i])
      throw new Error(`${k} ${i&15} ${i>>8} ${i>>4&15}: ${c.ids[i]}/${c.meta[i]} and ${d.ids[i]}/${d.meta[i]}`)
  }
  expect(shared).toBeGreaterThan(8); expect(changed).toBeGreaterThan(1)
  for (const k of ['x','y','z'] as const) expect(seen().player[k]).toBeCloseTo(guest.player[k],2)
  expect(seen().data.bag).toEqual(guest.data.bag)
  line.cut()
},60000)

it('refuses a name already in use',async()=>{
  const {friend,step}=await pair({name:'Host'})
  for(let i=0;i<100 && !friend.messages.some(m=>m.type==='happen' && m.h.type==='refused');i++) await step()
  expect(friend.messages).toContainEqual(expect.objectContaining({type:'happen',h:{type:'refused',why:'name'}}))
  expect(friend.messages.some(m=>m.type==='ready')).toBe(false)
})

it('does not admit a friend if the host cannot save',async()=>{
  const {host,friend,step}=await pair({failAdmission:true})
  for(let i=0;i<100 && !host.messages.some(m=>m.type==='happen' && m.h.type==='left');i++) await step()
  expect(host.messages).toContainEqual(expect.objectContaining({type:'happen',h:expect.objectContaining({type:'left',why:'broken'})}))
  expect(friend.messages.some(m=>m.type==='ready')).toBe(false)
})


it('refuses a friend using another build',async()=>{
  const {friend,step}=await pair({otherBuild:true})
  for(let i=0;i<100 && !friend.messages.some(m=>m.type==='happen' && m.h.type==='refused');i++) await step()
  expect(friend.messages).toContainEqual(expect.objectContaining({type:'happen',h:{type:'refused',why:'version'}}))
  expect(friend.messages.some(m=>m.type==='ready')).toBe(false)
})


it('joins and plays as a friend when storage and locks throw',async()=>{
  const {friend,step,db}=await pair({visitorNoStorage:true})
  const writes=db.writes.length
  for(let i=0;i<100 && !friend.messages.some(m=>m.type==='ready');i++) await step()
  expect(friend.messages.some(m=>m.type==='ready')).toBe(true)
  friend.send({type:'tick',controls:neutral()})
  friend.send({type:'bag',action:{kind:'close'}})
  friend.send({type:'save'})
  await step(20)
  expect(db.writes).toHaveLength(writes)
  expect(friend.messages.some(m=>m.type==='failed' || m.type==='error')).toBe(false)
})

it('continues solo using the same tick and bag jobs after disconnect',async()=>{
  const {host,friend,line,step}=await pair()
  for(let i=0;i<100 && !friend.messages.some(m=>m.type==='ready');i++) await step()
  expect(friend.messages.some(m=>m.type==='ready')).toBe(true)
  line.cut()
  const views=host.messages.filter(m=>m.type==='view').length
  host.send({type:'tick',controls:neutral()})
  host.send({type:'bag',action:{kind:'close'}})
  expect(host.messages.filter(m=>m.type==='view').length).toBeGreaterThan(views)
})

it('builds and digs through real worker inputs',async()=>{
  const {host,friend,step}=await pair({building:true})
  for(let i=0;i<100 && !friend.messages.some(m=>m.type==='ready');i++) await step()
  expect(friend.messages.some(m=>m.type==='ready')).toBe(true)
  const g=host.games[0]
  const send=async (controls:Partial<ReturnType<typeof neutral>>,n=1)=>{
    friend.send({type:'tick',controls:{...neutral(),...controls}})
    await step(n)
  }
  await step(20)
  await send({pitch:-1.569,jump:true},3)
  await send({pitch:-1.569,place:true},15)
  expect(g.world.get(8,5,8)).toBe(B.grass)
  await send({pitch:-1.569,mine:true},20)
  expect(g.world.get(8,5,8)).toBe(0)
})
