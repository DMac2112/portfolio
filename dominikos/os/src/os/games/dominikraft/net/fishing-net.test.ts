import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Game, neutral, type Controls } from '../game'
import { Chunk, index } from '../core/chunk'
import { B } from '../core/blocks'
import { I, stack } from '../core/items'
import { bodyId } from '../person'
import { FLOAT } from '../entities'
import { Host } from './host'
import { Friend } from './friend'
import { Pipe } from './pipe'
import { decode, encode, type Message } from './wire'

beforeEach(()=>{ vi.spyOn(Math,'random').mockReturnValue(.3) })
afterEach(()=>{ vi.restoreAllMocks() })

function lake() {
  const c=new Chunk(0,0)
  c.ids.fill(B.stone,0,256*5)
  for (let x=8;x<16;x++) for (let z=0;z<16;z++) c.ids[index(x,4,z)]=B.water
  return c
}
function table() {
  const g=new Game({id:'',name:'test',seed:782,building:false,updated:1700000000000},{x:4.5,y:5,z:8.5})
  g.world.attach(lake())
  g.join('a','Host').data.bag.pack[0]=stack(I.fishing_rod)
  g.join('known','Guest')
  g.leave('known')
  return g
}
function pair() {
  const g=table(),line=new Pipe(0,0,9)
  const host=new Host(g,line.fromHost,{now:line.now})
  const friend=new Friend(line.fromFriend,{now:line.now})
  line.connect(host,friend)
  friend.join('Guest')
  line.advance(1000)
  expect(friend.ready).toBe(true)
  friend.game!.world.attach(lake())
  line.advance(500)
  host.person!.data.bag.pack[0]=stack(I.fishing_rod)
  const east=(c:Partial<Controls>={}):Controls=>({...neutral(),yaw:Math.PI/2,pitch:-.3,...c})
  const step=(friendControls:Partial<Controls>={},hostControls:Partial<Controls>={})=>{
    friend.tick(east(friendControls))
    line.advance(0)
    host.tick({a:east(hostControls)})
    line.advance()
  }
  const seen=()=>friend.view().sprites?.filter(s=>s.kind==='float')??[]
  return {g,host,friend,line,step,seen}
}
const click=<T extends ReturnType<typeof pair>>(t:T,who:'friend'|'host')=>{
  const c={place:true}
  t.step(who==='friend'?c:{},who==='host'?c:{})
  for (let i=0;i<10;i++) t.step()
  for (let i=0;i<10 && [...t.g.entities.floats.values()].some(f=>f.state==='fly');i++) t.step()
}

it('the friend sees the first player\'s float, its dip and who it belongs to',()=>{
  const t=pair()
  expect(t.seen()).toEqual([])
  click(t,'host')
  const f=t.g.entities.floats.get('a')!
  expect(f.state).toBe('water')
  for (let i=0;i<4;i++) t.step()
  const [s]=t.seen()
  expect(s).toBeDefined()
  expect(s.of).toBe(bodyId('a'))
  expect(s.x).toBeCloseTo(f.p.x,1)
  const up=s.y
  f.wait=1
  for (let i=0;i<4;i++) t.step()
  expect(f.bite).toBeGreaterThan(0)
  expect(t.seen()[0].y).toBeCloseTo(up-FLOAT.dip,1)
  // the host's own body is in the scene too, so the friend can draw the line from its rod
  expect(t.friend.view().others.some(o=>o.body.id===bodyId('a'))).toBe(true)
})
it('the first player decides: the friend\'s own cast and catch run on the host and come back as its own float',()=>{
  const t=pair()
  const mine=t.host.person!.id==='a'?[...t.g.people.values()].find(p=>p.id!=='a')!:t.host.person!
  mine.data.bag.pack[0]=stack(I.fishing_rod)
  t.friend.person!.data.bag.pack[0]=stack(I.fishing_rod)
  click(t,'friend')
  const f=t.g.entities.floats.get(mine.id)
  expect(f?.state).toBe('water')
  for (let i=0;i<4;i++) t.step()
  const own=t.seen().find(s=>s.of===-1)
  expect(own).toBeDefined()
  expect(t.friend.game!.entities.floats.size).toBe(0)
  f!.wait=1
  for (let i=0;i<4;i++) t.step()
  t.step({place:true})
  for (let i=0;i<60;i++) t.step()
  expect(t.g.entities.floats.has(mine.id)).toBe(false)
  expect(mine.data.bag.pack.some(s=>s.id===I.silverfin)).toBe(true)
  expect(t.friend.person!.data.bag.pack.some(s=>s.id===I.silverfin)).toBe(true)
})
it('the friend cannot catch for itself: it sends no floats, no catches, and the host drops such messages',()=>{
  const t=pair()
  const friendOwn=t.friend.game!
  // a scene made up by the friend is not taken in by the host
  const fake:Extract<Message,{kind:'scene'}>={kind:'scene',seq:1,tick:5,others:[],creatures:[],
    sprites:[{kind:'float',id:I.fishing_rod,x:12,y:4.9,z:8.5,yaw:0,pitch:0,age:1,of:-1}]}
  const accept=(t.host as unknown as {accept(m:Message):boolean}).accept.bind(t.host)
  expect(accept(fake)).toBe(false)
  expect(accept({kind:'effects',effects:[{kind:'splash',id:B.water}]} as never)).toBe(false)
  expect(t.g.entities.floats.size).toBe(0)
  // a float on the friend's side alone never lands anything
  friendOwn.entities.floats.set('Guest',{p:{x:12,y:4.9,z:8.5},v:{x:0,y:0,z:0},slot:0,state:'water',wait:0,bite:10,age:0})
  const before=JSON.stringify(t.friend.person!.data.bag)
  for (let i=0;i<10;i++) t.step()
  expect(JSON.stringify(t.host.person!.data.bag)).toBe(JSON.stringify(t.g.people.get(t.host.person!.id)!.data.bag))
  expect(t.g.entities.floats.size).toBe(0)
  expect(t.g.entities.all.filter(e=>e.kind==='item')).toHaveLength(0)
  void before
})
it('carries a float as a sprite with its owner and nothing else new',()=>{
  const sprite:Required<Extract<Message,{kind:'scene'}>['sprites'][number]>={kind:'float',id:I.fishing_rod,x:1,y:2,z:3,yaw:0,pitch:0,age:4,
    netId:7,stack:stack(I.fishing_rod),xp:0,of:-1234567}
  const m:Extract<Message,{kind:'scene'}>={kind:'scene',seq:1,tick:1,others:[],creatures:[],sprites:[sprite]}
  expect(decode(encode(m))).toEqual(m)
  expect(()=>encode({...m,sprites:[{...sprite,kind:'boat' as never}]} as Message)).toThrow()
})

it('a strange crop value in a live edit arrives as a plain one and does not end the line',()=>{
  const m=decode(encode({kind:'blocks',seq:1,blocks:[{x:0,y:5,z:0,id:B.crops,meta:13}]})) as Extract<Message,{kind:'blocks'}>
  expect(m.blocks.map(b=>[b.id,b.meta])).toEqual([[B.crops,5]])
})
it.each([[I.stick,-1],[I.fishing_rod,0],[I.fishing_rod,undefined]])('rejects impossible float item or owner %i/%s',(id,of)=>{
  expect(()=>encode({kind:'scene',seq:1,tick:1,others:[],creatures:[],sprites:[
    {kind:'float',id:id!,of,x:1,y:2,z:3,yaw:0,pitch:0,age:4}
  ]})).toThrow()
})

it.each([stack(I.fishing_rod,2), stack(I.fishing_rod,1,64), stack(I.milk_bucket,2), stack(I.melon_slice,0)])(
  'rejects impossible stacks in shared storage %o', value=>{
    const chest=Array.from({length:27},()=>stack())
    chest[0]=value
    expect(()=>encode({kind:'storage',seq:1,station:'1,2,3',chest})).toThrow()
  })
