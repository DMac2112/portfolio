import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Game, neutral, type Controls } from '../game'
import { Chunk, index } from '../core/chunk'
import { random } from '../core/noise'
import { B } from '../core/blocks'
import { stack } from '../core/items'
import { decodeChunks, encodeChunks } from '../core/save'
import { Host } from './host'
import { Friend } from './friend'
import { Pipe } from './pipe'
import { encode, decode, type Packet } from './wire'
import { starterVillage } from '../core/village'
import { wildlife } from '../wildlife'

beforeEach(()=>{
  vi.spyOn(Math,'random').mockImplementation(random(31))
  vi.spyOn(Date,'now').mockReturnValue(1700000000000)
})
afterEach(()=>{ vi.restoreAllMocks() })

function floor() {
  const c=new Chunk(0,0)
  c.ids.fill(B.stone,0,256*5)
  return c
}
function table(building=true) {
  const g=new Game({id:'',name:'test',seed:782,building,updated:1700000000000},{x:8.5,y:5,z:8.5})
  g.world.attach(floor())
  g.join('a','Host')
  return g
}
/** The guest has been in this world before, so both stand on the same spot. */
function known(g:Game) {
  if (!Object.hasOwn(g.characters,'guest')) { g.join('known','Guest'); g.leave('known') }
}
function pair(delay=0,jitter=0,g=table()) {
  known(g)
  const line=new Pipe(delay,jitter,9),corrections:number[]=[]
  const host=new Host(g,line.fromHost,{now:line.now})
  const friend=new Friend(line.fromFriend,{now:line.now,onCorrection:n=>corrections.push(n)})
  line.connect(host,friend)
  friend.join('Guest')
  line.advance(1000)
  expect(friend.ready).toBe(true)
  friend.game!.world.attach(floor())
  line.advance(500)
  let steps=0
  const step=(input:Partial<Controls>={},local:Partial<Controls>={})=>{
    steps++
    friend.tick({...neutral(),...input})
    line.advance(0)
    host.tick({a:{...neutral(),...local}})
    line.advance()
  }
  function settle() {
    line.advance(600)
    for (let i=0;i<24;i++) { host.tick(); line.advance() }
    line.advance(600)
    expect([host.wrong,friend.wrong,friend.unconfirmed]).toEqual([0,0,0])
    expect(friend.closed || host.closed).toBe(false)
    const a=g.world.chunks.get('0,0')!,b=friend.game!.world.chunks.get('0,0')!
    expect(Buffer.from(a.ids).equals(b.ids) && Buffer.from(a.meta).equals(b.meta)).toBe(true)
    expect(friend.person!.data.bag).toEqual(host.person!.data.bag)
    expect(friend.person!.state.slots).toEqual(host.person!.state.slots)
    expect(friend.game!.things.chests).toEqual(g.things.chests)
    expect(friend.game!.things.entities.map(e=>e.s)).toEqual(g.things.entities.map(e=>e.s))
    expect(friend.person!.player.x).toBeCloseTo(host.person!.player.x,5)
    expect(friend.person!.player.y).toBeCloseTo(host.person!.player.y,5)
    expect(friend.person!.player.z).toBeCloseTo(host.person!.player.z,5)
  }
  return {get steps(){return steps},host,friend,line,g,step,settle,corrections}
}
const down={pitch:-1.569}
function movement(i:number):Partial<Controls> {
  const j=i%120
  return {forward:j<12?1:0,sprint:j<5,jump:j===4,yaw:Math.floor(i/120)%2?Math.PI:0,
    toggleFlight:j===26 || j===40,sneak:j>=34 && j<38}
}
it.each([[0,40],[80,40],[250,40],[80,0]])('3000 building steps at %i ms ±%i',(delay,jitter)=>{
  const {step,settle,corrections,line,g}=pair(delay,jitter)
  for(let i=0;i<3000;i++) {
    if(jitter && i%730===135)line.pause(300)
    const j=i%120
    const c=j<50?movement(i):{...down,jump:j===55,place:j===59,mine:j===83,selected:1}
    step(c,movement(i+120))
  }
  const max=Math.max(0,...corrections)
  console.log("building",JSON.stringify({delay,jitter,corrections:corrections.length,over05:corrections.filter(n=>n>.05).length,
    max,toFriend:line.toFriend/150,toHost:line.toHost/150}))
  if(!jitter)expect(max).toBeLessThan(.05)
  expect(g.world.chunks.get('0,0')!.modified).toBe(true)
  settle()
},12000)
it('counts idle traffic after the handshake',()=>{
  const {step,line}=pair()
  for(let i=0;i<30;i++)step()
  const a=line.toFriend,b=line.toHost
  for(let i=0;i<200;i++)step()
  console.log('idle B/s',(line.toFriend-a)/10,(line.toHost-b)/10)
  expect(line.toFriend-a).toBeLessThan(20000)
  expect(line.toHost-b).toBeLessThan(20000)
})
it('keeps an edit between a read and attach, and never ticks the shadow',async()=>{
  const g=table()
  g.world.set(2,5,3,B.sand)
  const {host,friend,line}=pair(0,0,g)
  const w=friend.game!.world
  w.unload(0,0)
  const request=friend.areas.read('0,0')
  line.advance(0)
  const bytes=await request
  g.world.set(2,5,3,B.bricks)
  host.tick();line.advance()
  w.attach(decodeChunks(bytes!)[0])
  expect(w.get(2,5,3)).toBe(B.bricks)
  const t=w.time
  for(let i=0;i<8;i++)friend.tick(neutral())
  expect(w.time).toBe(t)
})
it('predicts a dig and pillar, then rolls back a denied dig',()=>{
  const {friend,step,settle,host}=pair(80)
  for(let i=0;i<10;i++)step()
  step({...down,jump:true})
  for(let i=0;i<3;i++)step(down)
  step({...down,place:true})
  expect(friend.game!.world.get(8,5,8)).toBe(B.grass)
  expect(host.game.world.get(8,5,8)).toBe(0)
  for(let i=0;i<15;i++)step(down)
  host.person!.life.open=true
  step({...down,mine:true})
  expect(friend.game!.world.get(8,5,8)).toBe(0)
  settle()
  expect(friend.game!.world.get(8,5,8)).toBe(B.grass)
})
it.each([0,80,250])('shared chest, item, sleep, death and respawn at %i ms',delay=>{
  const run=pair(delay,40,table(false))
  const {host,friend,g,line,step,settle,corrections}=run
  const p=host.person!,q=g.people.get('a')!
  const at={x:8,y:5,z:6},k='8,5,6'
  g.world.set(8,5,6,B.chest)
  p.data.bag.pack[0]=stack(B.bricks,5)
  const use={pitch:-.5,place:true}
  for(let i=0;i<20;i++)step()
  step(use,use)
  for(let i=0;i<20;i++)step()
  expect(p.data.bag.chest).toBe(q.data.bag.chest)
  expect(friend.view().bag?.station).toBe(k)
  friend.action({kind:'shift',index:0})
  for(let i=0;i<20;i++)step()
  expect(g.things.chests[k][0].count).toBe(5)
  q.life.action({kind:'click',index:50,right:true})
  q.life.action({kind:'close'})
  friend.action({kind:'shift',index:50})
  friend.action({kind:'close'})
  for(let i=0;i<20;i++)step()
  expect(q.data.bag.pack[0].count+p.data.bag.pack[0].count).toBe(5)
  step({drop:true})
  for(let i=0;i<15;i++)step()
  expect(friend.game!.things.entities[0].s.id).toBe(B.bricks)
  g.drop(B.glass,2,p.player)
  for(let i=0;i<30;i++)step()
  expect([p,q].some(u=>u.data.bag.pack.some(s=>s.id===B.glass))).toBe(true)
  g.world.set(at.x,at.y,at.z,B.bed)
  g.world.time=13000
  step(use,use)
  for(let i=0;i<55;i++)step()
  expect(g.world.time).toBeGreaterThan(23000)
  p.hurt(100,'test')
  for(let i=0;i<15;i++)step()
  expect(friend.view().status?.death).toBe('test')
  friend.action({kind:'respawn'})
  line.pause(300)
  for(let i=0;i<50;i++)step()
  expect(p.data.body.health).toBe(20)
  g.creatures=wildlife(g,2,{creatures:[{id:1,kind:'cow',x:8.5,y:5,z:6.5}]})
  const hit=vi.spyOn(g.creatures,'hit')
  g.world.set(8,5,6,0)
  for(let i=0;i<20;i++)step({mine:true,pitch:-.3})
  expect(hit).toHaveBeenCalled()
  for(let i=0;run.steps<3000;i++){
    if(i%730===135)line.pause(300)
    const j=i%120
    step({forward:j<10?1:0,sprint:j<5,yaw:Math.floor(i/120)%2?Math.PI:0,jump:j===4},
      {right:j<10?1:0,yaw:Math.floor(i/120)%2?Math.PI:0,jump:j===5})
  }
  console.log("survival",JSON.stringify({delay,corrections:corrections.length,over05:corrections.filter(n=>n>.05).length,
    max:Math.max(0,...corrections),toFriend:line.toFriend/150,toHost:line.toHost/150}))
  settle()
  const stacks=[...p.data.bag.pack,...q.data.bag.pack,...Object.values(g.things.chests).flat(),...g.things.entities.map(e=>e.s)]
  const total=(id:number)=>stacks.reduce((n,s)=>n+(s.id===id?s.count:0),0)
  expect([total(B.bricks),total(B.glass)]).toEqual([5,2])
})
it('rejects duplicate controls and closes on the 21st wrong message',()=>{
  const {host,g}=pair()
  const bytes=encode({kind:'input',seq:1,n:1,c:{...neutral(),mine:true}})
  for(let i=0;i<20;i++)host.receive(bytes)
  expect(host.closed).toBe(false)
  host.receive(bytes)
  expect(host.closed).toBe(true)
  expect(g.people.size).toBe(1)
  expect(g.world.chunks.get('0,0')!.ids[index(8,4,8)]).toBe(B.stone)
})

it('stays under 25 KB/s in a generated village at night with 40 live cows',()=>{
  const seed=1837791561,v=starterVillage(seed)!
  const spawn={x:v.cx+.5,y:v.wellY+4,z:v.cz+.5}
  const g=new Game({id:'',name:'village',seed,version:2,building:true,updated:0},spawn)
  for(let x=-1;x<=1;x++)for(let z=-1;z<=1;z++)g.world.load((v.cx>>4)+x,(v.cz>>4)+z)
  g.world.time=14000
  g.join('a','Host')
  const creatures=Array.from({length:40},(_,i)=>{
    const x=v.cx+i%8-4,z=v.cz+Math.floor(i/8)-2
    return {kind:'cow',id:i+1,x:x+.5,y:g.world.height(x,z),z:z+.5}
  })
  g.creatures=wildlife(g,3,{nextId:41,creatures,populatedVillages:[v.key]})
  const line=new Pipe(80,40,9)
  const host=new Host(g,line.fromHost,{now:line.now})
  const friend=new Friend(line.fromFriend,{now:line.now})
  line.connect(host,friend);friend.join('Guest');line.advance(500)
  for(const c of g.world.chunks.values())friend.game!.world.load(c.cx,c.cz)
  const a=line.toFriend,b=line.toHost
  let peak=0
  for(let i=0;i<200;i++){
    friend.tick({...neutral(),yaw:i/100})
    host.tick({a:{...neutral(),yaw:i/100}})
    line.advance()
    peak=Math.max(peak,friend.view().creatures?.filter(c=>c.kind==='cow').length??0)
  }
  console.log('village B/s',(line.toFriend-a)/10,(line.toHost-b)/10,'cows',peak)
  expect(peak).toBe(40)
  expect(host.closed||friend.closed).toBe(false)
  expect(line.toFriend-a).toBeLessThan(250000)
  expect(line.toHost-b).toBeLessThan(20000)
})
it('fights through a clear ray only, then respects the attack cooldown',()=>{
  const {step,g,host,friend}=pair(0,0,table(false))
  g.creatures=wildlife(g,2,{creatures:[{id:1,kind:'cow',x:8.5,y:5,z:6.5}]})
  const hit=vi.spyOn(g.creatures,'hit')
  g.world.set(8,6,7,B.stone)
  step({mine:true,pitch:-.3})
  expect(hit).not.toHaveBeenCalled()
  g.world.set(8,6,7,0)
  step({mine:true,pitch:-.3})
  step({mine:true,pitch:-.3})
  expect(hit).toHaveBeenCalledTimes(1)
  expect(host.person!.motion().attack).toBe(9)
  expect(friend.view().creatures?.length).toBeGreaterThan(0)
})
it('rejects forged equipment, nonfinite aim and a slot outside the current bag',()=>{
  const {g,host}=pair(0,0,table(false))
  const p=host.person!,before=p.character(0)
  expect(()=>encode({kind:'input',seq:3,n:1,c:{...neutral(),yaw:NaN}})).toThrow()
  const bad=encode({kind:'input',seq:3,n:1,c:neutral()})
  bad.fill(255,9,13)
  bad[9]=255;bad[10]=127
  host.receive(bad)
  host.receive(encode({kind:'input',seq:3,n:1,c:{...neutral(),equip:B.bricks,place:true}}))
  host.receive(encode({kind:'bag',seq:4,action:{kind:'click',index:76}}))
  host.tick()
  expect(host.wrong).toBe(3)
  expect(p.data.bag).toEqual(before.survival!.bag)
  expect(g.world.chunks.get('0,0')!.modified).toBe(false)
})
it('limits the send window, closes on a flood and reports a clean bye either way',()=>{
  const {friend,host,line,g}=pair()
  line.pause(900)
  for(let i=0;i<1000;i++)friend.tick(neutral())
  expect(friend.unconfirmed).toBe(60)
  for(let i=0;i<1000;i++)host.receive(encode({kind:'watch',seq:i+3,keys:[]}))
  expect(host.closed).toBe(true)
  expect(g.people.size).toBe(1)
  for(const side of ['host','friend'] as const) {
    const group=pair()
    group[side].bye()
    group.line.advance()
    expect(group.host.closed && group.friend.closed).toBe(true)
    expect(group.g.people.size).toBe(1)
  }
})
it.each(['walk','jump','sprint','fly','dig','pillar','build','throw','pickup','fight','chest','sleep','death','respawn'])('cut and return during %s',kind=>{
  const creative=['fly','dig','pillar','build'].includes(kind)
  const g=table(creative),{host,friend,line,step}=pair(80,40,g)
  const p=host.person!
  if(!creative)p.data.bag.pack[0]=stack(B.glass,4)
  if(kind==='chest') {
    g.world.set(8,5,6,B.chest)
    p.life.station(B.chest,{x:8,y:5,z:6})
    p.life.action({kind:'click',index:0})
  }
  if(kind==='sleep') {g.world.time=14000;p.data.body.sleep=40}
  if(kind==='pickup')g.drop(B.glass,2,p.player)
  if(kind==='fight')p.hurt(3,'hit',{x:8,y:5,z:5})
  if(kind==='death'||kind==='respawn')p.hurt(100,'test')
  if(kind==='respawn')friend.action({kind:'respawn'})
  for(let i=0;i<6;i++)step({...down,forward:+['walk','sprint'].includes(kind),jump:(kind==='jump'||kind==='pillar')&&i===0,
    sprint:kind==='sprint',toggleFlight:kind==='fly'&&i===0,mine:kind==='dig',place:kind==='build'||kind==='pillar'&&i===4,drop:kind==='throw'&&i===0})
  const position={x:p.player.x,y:p.player.y,z:p.player.z}
  const count=()=>[...p.data.bag.pack,p.data.bag.cursor,...g.things.entities.map(e=>e.s)].reduce((n,s)=>n+s.count,0)
  const total=count()
  line.cut()
  expect(g.people.has('friend')).toBe(false)
  expect(p.life.open).toBe(false)
  const again=pair(80,40,g)
  expect(again.host.person!.state.position).toEqual(position)
  const bag=again.host.person!.data.bag
  expect([...bag.pack,bag.cursor,...g.things.entities.map(e=>e.s)].reduce((n,s)=>n+s.count,0)).toBe(total)
  expect(again.friend.person!.data.bag).toEqual(bag)
})

it('drops 10,000 malformed, doubled and out-of-order frames per kind in each direction',()=>{
  const g=table(false),p=g.people.get('a')!,{body,xp,spawn,bag}=p.data
  const c=floor();c.modified=true
  const packets:Packet[]=[
    {kind:'hello',name:'Guest'},{kind:'input',n:1,c:{...neutral(),point:{yaw:.3,pitch:-.5},mine:true}},
    {kind:'bag',action:{kind:'swap',hot:0,index:1}},{kind:'ask',key:'0,0'},{kind:'bye'},
    {kind:'watch',keys:['0,0']},{kind:'unwatch',keys:['0,0']},
    {kind:'start',id:p.id,info:g.info,spawn,character:p.character(0),time:0,weather:g.weather},
    {kind:'area',key:'0,0',data:encodeChunks([c])},{kind:'keys',keys:['0,0']},
    {kind:'blocks',blocks:[{x:1,y:5,z:1,id:B.stone,meta:0}]},
    {kind:'state',tick:0,time:0,ack:0,motion:p.motion()},
    {kind:'bagState',bag,open:true,slots:p.state.slots,counts:p.state.counts},
    {kind:'health',body,xp,spawn},{kind:'storage',station:'1,2,3'},
    {kind:'goals',goals:[]},{kind:'scene',tick:1,others:[p.other()],creatures:[],sprites:[]},
  ]
  const rng=random(0x345),now=()=>0,send=()=>{}
  const initial=structuredClone(g.snapshot())
  for (const packet of packets) {
    const good=encode({...packet,seq:1})
    expect(decode(good)?.kind).toBe(packet.kind)
    const doubled=Uint8Array.from([...good,...good])
    const late=encode({...packet,seq:3})
    const duplicate=encode({...packet,seq:0})
    for (let n=0;n<10000;n+=20) {
      // Reset before the abuse threshold so every malformed frame is evaluated.
      const server=new Host(g,send,{now}),client=new Friend(send,{now})
      for (let j=0;j<20;j++) {
        const noisy=good.slice()
        const i=Math.floor(rng()*noisy.length)
        noisy[i]^=1+Math.floor(rng()*255)
        // Random payloads may be legal. Exercise the parser on those, but
        // require definite invalidity for traffic sent to a live endpoint.
        let bad=j%5===0?good.subarray(0,i):j%5===1?doubled:j%5===2?late:j%5===3?duplicate:
          decode(noisy)?noisy.subarray(0,4):noisy
        // An incompatible handshake is an intentional refusal, not malformed traffic.
        if (bad.length>=5 && bad[0]!==good[0] && (bad[0]===0 || bad[0]===5)) bad=bad.subarray(0,1)
        if ((packet.kind==='hello'||packet.kind==='start') && bad.length>=8 &&
          (bad[1]!==good[1] || !good.slice(2,8).every((v,k)=>bad[2+k]===v))) bad=bad.subarray(0,1)
        server.receive(bad)
        client.receive(bad)
      }
      if(server.wrong!==20||client.wrong!==20)throw new Error(packet.kind)
    }
  }
  expect(g.snapshot()).toEqual(initial)
  expect(g.world.chunks.get('0,0')!.modified).toBe(false)
},15000)

it('bounds open reads and applies a change that overtakes generation',async()=>{
  const g=table()
  for(let i=1;i<=9;i++){
    const c=new Chunk(i,0)
    c.modified=true
    g.world.attach(c)
  }
  const {friend,line,host}=pair(0,0,g)
  const w=friend.game!.world
  const pending=Array.from({length:9},(_,i)=>friend.areas.read([i+1,0].join(',')))
  expect(await pending[8]).toBeUndefined()
  line.advance()
  expect((await Promise.all(pending)).filter(Boolean)).toHaveLength(8)
  const key='10,0'
  w.mirror!.focus(new Set(['0,0',key]))
  line.advance()
  g.world.attach(new Chunk(10,0))
  g.world.set(162,5,3,B.bricks)
  host.tick();line.advance()
  w.attach(new Chunk(10,0))
  expect(w.get(162,5,3)).toBe(B.bricks)
})
it('skips states during backpressure and delivers edits once the line drains',()=>{
  const g=table(),line=new Pipe()
  let blocked=false
  const host=new Host(g,b=>!blocked && line.fromHost(b),{now:line.now})
  const friend=new Friend(line.fromFriend,{now:line.now})
  line.connect(host,friend);friend.join('Guest');line.advance()
  friend.game!.world.attach(floor());line.advance()
  blocked=true
  for(let i=0;i<240;i++){
    g.world.set(2,5,3,i%2?B.glass:B.stone)
    host.tick()
    line.advance()
  }
  expect(host.queuedBytes).toBeLessThan(8192)
  blocked=false
  for(let i=0;i<45;i++){host.tick();line.advance()}
  expect(friend.closed).toBe(false)
  expect(host.queuedBytes).toBe(0)
  expect(friend.game!.world.get(2,5,3)).toBe(B.glass)
  expect(friend.wrong).toBe(0)
})
it.each([['bye','bye'],['remove','removed']] as const)('%s reaches the friend at once, however much still waits',(how,why)=>{
  const g=table(),line=new Pipe(),told=vi.fn()
  let blocked=false
  const host=new Host(g,(b,last)=>(!blocked || !!last) && line.fromHost(b),{now:line.now})
  const friend=new Friend(line.fromFriend,{now:line.now,onClosed:told})
  line.connect(host,friend);friend.join('Guest');line.advance()
  friend.game!.world.attach(floor());line.advance()
  blocked=true
  for(let i=0;i<40;i++){g.world.set(2,5,3,i%2?B.glass:B.stone);host.tick();line.advance()}
  expect(host.queuedBytes).toBeGreaterThan(0)
  host[how]();line.advance()
  expect(told.mock.calls).toEqual([[why]])
  expect(friend.wrong).toBe(0)
  expect(g.people.size).toBe(1)
})
it('keeps distinct clicks under overflow and runs only one per world step',()=>{
  const {friend,host,line}=pair()
  for(let i=0;i<20;i++)friend.tick({...neutral(),toggleFlight:i%2===0})
  line.advance()
  let edges=0
  for(let i=0;i<20;i++){
    const before=host.person!.state.flying
    host.tick();line.advance()
    if(host.person!.state.flying!==before)edges++
  }
  expect(edges).toBe(10)
  expect(friend.unconfirmed).toBe(0)
})

it('interpolates remote bodies for 100 ms then freezes, and fades small local corrections in 150 ms',()=>{
  const {friend,host,line,g}=pair()
  const q=g.people.get('a')!,before=friend.view().others![0].body.x
  const eye=friend.view().eye.x
  q.player.x+=1
  host.person!.player.x+=.6
  host.tick(); host.tick(); line.advance(0)
  expect(friend.view().others![0].body.x).toBeCloseTo(before)
  expect(friend.view().eye.x).toBeCloseTo(eye)
  line.advance(50)
  expect(friend.view().others![0].body.x).toBeCloseTo(before+.5)
  expect(friend.view().eye.x).toBeCloseTo(eye+.2)
  line.advance(500)
  expect(friend.view().others![0].body.x).toBeCloseTo(before+1)
  expect(friend.view().eye.x).toBeCloseTo(eye+.6)
  host.person!.player.x+=3
  host.tick(); line.advance(0)
  expect(friend.view().eye.x).toBeCloseTo(eye+3.6)
})
it('closes on a thousand controls per second without running queued actions',()=>{
  const g=table(),onClosed=vi.fn()
  const host=new Host(g,()=>true,{now:()=>0,onClosed})
  host.receive(encode({kind:'hello',seq:1,name:'Guest',build:__GAME__}))
  for(let n=1;n<=1000;n++)host.receive(encode({kind:'input',seq:n+1,n,c:{...neutral(),mine:true,...down}}))
  expect(onClosed.mock.calls).toEqual([['broken']])
  expect(g.world.chunks.get('0,0')!.modified).toBe(false)
  expect(g.people.size).toBe(1)
})

it('cannot mine through a wall or past the survival reach with forged aim',()=>{
  const {step,g,host,friend}=pair(0,0,table(false))
  const w=g.world
  w.set(8,6,7,B.bedrock)
  w.set(8,6,6,B.glass)
  w.set(8,6,2,B.glass)
  const aim={...neutral(),mine:true,point:{yaw:0,pitch:0}}
  for(let i=0;i<120;i++)step(aim)
  expect(w.get(8,6,7)).toBe(B.bedrock)
  expect(w.get(8,6,6)).toBe(B.glass)
  w.set(8,6,7,0);w.set(8,6,6,0)
  for(let i=0;i<120;i++)step(aim)
  expect(w.get(8,6,2)).toBe(B.glass)
  expect(g.things.entities).toHaveLength(0)
  expect([friend.wrong,host.wrong]).toEqual([0,0])
})
it('bounds a blocked transport at 2 MiB and releases the character on overflow',()=>{
  const g=table(),onClosed=vi.fn(),c=g.world.chunks.get('0,0')!
  // Alternating ids force the raw, full-size terrain representation.
  for(let i=0;i<c.ids.length;i++)c.ids[i]=i%2?B.stone:B.glass
  c.modified=true
  const host=new Host(g,()=>false,{now:()=>0,onClosed})
  host.receive(encode({kind:'hello',seq:1,name:'Guest',build:__GAME__}))
  let peak=0
  for(let seq=2;seq<=35;seq++){
    host.receive(encode({kind:'ask',seq,key:'0,0'}))
    if (seq%8===1) host.tick()
    peak=Math.max(peak,host.queuedBytes)
  }
  expect(peak).toBeGreaterThan(1900000)
  expect(peak).toBeLessThanOrEqual(2*1024*1024)
  expect(host.queuedBytes).toBe(0)
  expect(onClosed.mock.calls).toEqual([['broken']])
  expect(g.people.size).toBe(1)
})

it('refuses an incompatible build before joining the host world',()=>{
  const g=table(), refused:string[]=[],sent:Uint8Array[]=[]
  const host=new Host(g,b=>{sent.push(b)}, {onRefused:why=>refused.push(why)})
  host.receive(encode({kind:'hello',seq:1,name:'Guest',build:'incompatible'}))
  expect(refused).toEqual(['version'])
  expect(decode(sent[0])).toMatchObject({kind:'refused',why:'version'})
  expect(g.people.size).toBe(1)
})

it('freezes a quiet guest and resumes after new input',()=>{
  const {host,friend,line,g}=pair()
  const before=host.person!.player.x
  for (let i=0;i<5;i++) { host.tick({a:neutral()},true); line.advance() }
  expect(host.person!.player.x).toBe(before)
  for (let i=0;i<12;i++) { friend.tick({...neutral(),right:1}); line.advance(0); host.tick({a:neutral()},false); line.advance() }
  expect(host.person!.player.x).not.toBe(before)
  expect(g.people.size).toBe(2)
})
it('is as quick as before a few seconds after the line got stuck, walking or standing',()=>{
  for (const walking of [true,false]) {
    const {step,friend,line,corrections}=pair(40,10)
    const c=(i:number)=>walking?{forward:1,yaw:Math.floor(i/20)%2?Math.PI:0}:{}
    const waiting=(n:number)=>{ let sum=0; for(let i=0;i<n;i++) { step(c(i)); sum+=friend.unconfirmed } return sum/n }
    waiting(200)
    for(let i=0;i<3;i++) { line.pause(300); waiting(40) }
    waiting(walking?400:80)
    corrections.length=0
    expect(waiting(200)).toBeLessThan(3.2)
    expect(Math.max(0,...corrections)).toBeLessThan(.05)
  }
})
it('replays a flood of states a few times only, and still ends in the right place',()=>{
  const {friend,host,line,step}=pair()
  for(let i=0;i<30;i++) step({forward:1})
  for(let i=0;i<30;i++) friend.tick({...neutral(),forward:1})
  const replayed=vi.spyOn(friend.person!,'restore')
  const h=host as unknown as {step:number;update():void}
  for(let i=0;i<20;i++) { h.step++; h.update() }
  line.advance(0)
  expect(friend.wrong).toBe(0)
  expect(replayed.mock.calls.length).toBeLessThanOrEqual(4)
  for(let i=0;i<40;i++) { host.tick(); line.advance() }
  friend.tick(neutral()); line.advance(0); host.tick(); line.advance()
  expect(friend.unconfirmed).toBe(0)
  expect(friend.person!.player.z).toBeCloseTo(host.person!.player.z,5)
})
it('shows no effects before the world is there, and ends a line that changes blocks without end',()=>{
  const effects=vi.fn(),line=new Pipe(),g=table(),host=new Host(g,line.fromHost,{now:line.now})
  const friend=new Friend(line.fromFriend,{now:line.now,onEffect:effects}); line.connect(host,friend)
  let seq=0; const say=(m:object)=>friend.receive(encode({...m,seq:++seq} as Parameters<typeof encode>[0]))
  friend.join('Guest'); const p=g.join('b','Guest')
  say({kind:'start',build:__GAME__,hostName:'Host',info:g.info,spawn:g.spawn,id:'b',character:p.character(),time:0,weather:g.weather})
  say({kind:'effects',effects:[{kind:'pickup',id:1}]}); expect(effects).not.toHaveBeenCalled()
  say({kind:'state',tick:1,time:0,ack:0,motion:p.motion()}); say({kind:'effects',effects:[{kind:'pickup',id:1}]}); expect(effects).toHaveBeenCalledTimes(1)
  const blocks=Array.from({length:512},(_,i)=>({x:i%16,y:20+(i>>8),z:(i>>4)%16,id:B.glass,meta:0}))
  for(let i=0;i<39;i++) say({kind:'blocks',blocks}); expect(friend.closed).toBe(false)
  say({kind:'blocks',blocks}); expect(friend.closed).toBe(true)
})

