import { afterEach, expect, it, vi } from 'vitest'
import { Game, neutral } from '../game'
import { B } from '../core/blocks'
import { Chunk } from '../core/chunk'
import { Room } from './room'
import { Pipe } from './pipe'

afterEach(()=>{ vi.useRealTimers(); vi.restoreAllMocks() })

function setup() {
  const pipe=new Pipe()
  vi.useFakeTimers({toFake:['setInterval','clearInterval']})
  vi.spyOn(performance,'now').mockImplementation(pipe.now)
  const g=new Game({id:'id',open:true,seed:7,building:true,updated:1,name:'Test'},{x:8.5,y:5,z:8.5})
  const floor=()=>{
    const c=new Chunk(0,0)
    c.ids.fill(B.stone,0,256*5)
    return c
  }
  g.world.attach(floor())
  const local=g.join('a','Host'),answered:number[]=[]
  const fail=(event:{type:string})=>{ if (event.type==='left') throw Error(JSON.stringify(event)) }
  const host=new Room({host:true,game:g,local,areas:{keys:new Set(),read:async()=>undefined},edits:new Map()},
    {send:pipe.fromHost,happen:fail,effect:()=>{},frame:n=>{ answered.push(n); host.view() }})
  const visitor=new Room({host:false,name:'Bob',start:game=>{ game.world.attach(floor()); visitor.entered() }},
    {send:pipe.fromFriend,happen:fail,effect:()=>{},frame:()=>{ visitor.view() }})
  const endpoint=(r:Room)=>({receive:(b:Uint8Array)=>r.receive(b),cut:()=>r.close('cut')})
  pipe.connect(endpoint(host),endpoint(visitor))
  visitor.start()
  pipe.advance(0)
  expect(visitor.friend!.ready).toBe(true)
  function step(elapsed=50) {
    pipe.advance(elapsed)
    vi.advanceTimersByTime(50)
    pipe.advance(0)
  }
  return {host,visitor,pipe,step,g,answered}
}

it('uses elapsed time once, caps catch-up at three and carries presses through skipped samples',()=>{
  const {host,g,step,answered}=setup()
  const tick=vi.spyOn(g,'tick')
  host.input({...neutral(),mine:true,jump:true,place:true,equip:B.stone,pick:true,drop:true,toggleFlight:true})
  host.input({...neutral(),forward:1})
  step(49)
  expect(tick).not.toHaveBeenCalled()
  step(1)
  expect(tick).toHaveBeenCalledTimes(1)
  expect(tick.mock.calls[0][0]).toEqual(new Map([['a',{...neutral(),mine:true,jump:true,place:true,
    equip:B.stone,pick:true,drop:true,toggleFlight:true,forward:1}]]))
  step(250)
  step(0)
  expect(answered).toEqual([2,0,0,0])
  step(50)
  expect(tick).toHaveBeenCalledTimes(5)
})

it('measures two moving players over ten simulation seconds after warm-up',()=>{
  const {host,visitor,pipe,step}=setup()
  const move=(i:number)=>{
    host.input({...neutral(),right:1,yaw:i*.1})
    visitor.input({...neutral(),forward:1,yaw:i*.1})
    step()
  }
  for (let i=0;i<40;i++) move(i)
  const up=pipe.toHost,down=pipe.toFriend,start=process.hrtime.bigint()
  for (let i=40;i<240;i++) move(i)
  const ms=Number(process.hrtime.bigint()-start)/2e8
  expect(host.host!.person).toBeDefined()
  expect(visitor.friend!.ready).toBe(true)
  expect(pipe.toHost).toBeGreaterThan(up)
  expect(pipe.toFriend).toBeGreaterThan(down)
  console.info('Room pair, ms/step',ms.toFixed(3),'bytes/s up/down',(pipe.toHost-up)/10,(pipe.toFriend-down)/10)
})
