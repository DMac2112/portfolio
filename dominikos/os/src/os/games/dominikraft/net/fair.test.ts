import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Game, neutral, type Controls } from '../game'
import { Chunk } from '../core/chunk'
import { B } from '../core/blocks'
import { I, stack, type Stack } from '../core/items'
import { BOX, GRID, RESULT, type Action, type Bag } from '../core/inventory'
import { random } from '../core/noise'
import { encodeChunks, decodeChunks } from '../core/save'
import { starterVillage } from '../core/village'
import { wildlife } from '../wildlife'
import { Host } from './host'
import { Friend } from './friend'
import { Pipe } from './pipe'
import { decode, encode } from './wire'

beforeEach(()=>{ vi.spyOn(Math,'random').mockImplementation(random(717)) })
afterEach(()=>{ vi.restoreAllMocks() })

function world() {
  const g=new Game({id:'',name:'fair',seed:782,building:false,updated:0},{x:8.5,y:5,z:8.5})
  const c=new Chunk(0,0)
  c.ids.fill(B.stone,0,256*5)
  g.world.attach(c)
  g.join('a','Host')
  return g
}
function visit(g=world()) {
  // The guest has been in this world before, so both stand on the same spot.
  if (!Object.hasOwn(g.characters,'guest')) { g.join('known','Guest'); g.leave('known') }
  const line=new Pipe(0,0,9),host=new Host(g,line.fromHost,{now:line.now})
  const friend=new Friend(line.fromFriend,{now:line.now})
  line.connect(host,friend)
  friend.join('Guest')
  line.advance()
  for (const c of g.world.chunks.values()) {
    const copy=new Chunk(c.cx,c.cz)
    copy.ids.set(c.ids); copy.meta.set(c.meta)
    friend.game!.world.attach(copy)
  }
  line.advance()
  const a=g.people.get('a')!,b=host.person!
  function step(remote:Partial<Controls>={},local:Partial<Controls>=remote) {
    friend.tick({...neutral(),...remote})
    line.advance(0)
    host.tick({a:{...neutral(),...local}})
    line.advance()
    if(host.closed || friend.closed || friend.unconfirmed) throw Error('lost step')
  }
  function check() {
    expect(friend.person!.data.bag).toEqual(b.data.bag)
    expect(friend.game!.things.chests).toEqual(g.things.chests)
    expect(friend.game!.things.kilns).toEqual(g.things.kilns)
    expect(friend.view().swap).toEqual(b.view().swap)
    const c=friend.game!.world.chunks.get('0,0')!,d=g.world.chunks.get('0,0')!
    expect(Buffer.from(c.ids).equals(d.ids) && Buffer.from(c.meta).equals(d.meta)).toBe(true)
  }
  return {a,b,g,host,friend,line,step,check}
}
function possessions(b:Bag) { return [...b.pack,...b.armour,...b.grid,b.cursor] }
function count(g:Game) {
  const totals:Record<number,number>={}
  function add(s:Stack) { if(s.id) totals[s.id]=(totals[s.id]??0)+s.count }
  for(const p of g.people.values()) possessions(p.data.bag).forEach(add)
  for(const chest of Object.values(g.things.chests)) chest.forEach(add)
  for(const f of Object.values(g.things.kilns)) f.slots.forEach(add)
  // Death spills ordinary items. Only arrows fired by players can be recovered.
  for(const e of g.entities.all) if(e.kind==='item'||e.kind==='arrow'&&!e.owner) add(e.s)
  return totals
}
const use={place:true,pitch:-.5}
function station(id:number) {
  const r=visit()
  r.g.world.set(8,5,6,id)
  r.step(use)
  expect(r.b.life.open && r.a.life.open).toBe(true)
  return r
}
function trade(uses=0) {
  const r=visit()
  r.g.creatures=wildlife(r.g,2,{creatures:[{id:1,kind:'villager',coat:'farmer',x:8.5,y:5,z:6.5,swapDay:0,swapUses:[uses,0,0]}]})
  r.step()
  for(const p of [r.a,r.b]) {
    p.data.bag.pack[0]=stack(I.wheat,24)
    p.openSwap(1)
  }
  return r
}
it.each([B.chest,B.furnace])('awards one shared stack at station %i',id=>{
  const {a,b,friend,step,check,g}=station(id)
  const bag=b.data.bag,i=id===B.chest?0:2
  ;(bag.chest??bag.kiln!.slots)[i]=stack(B.glass,4)
  const action={kind:'shift',index:BOX+i} as const
  friend.action(action); a.life.action(action); step()
  expect([a,b].map(p=>p.data.bag.pack[0].count)).toEqual([4,0])
  expect(count(g)).toEqual({[B.glass]:4})
  check()
})
it('serializes the last villager offer',()=>{
  const {a,b,friend,step,check,g}=trade(5)
  friend.swap('trade',0)
  expect(a.doSwap(0)).toBe(true)
  step()
  expect(b.data.bag.pack[0].count).toBe(24)
  expect(count(g)).toEqual({[I.wheat]:44,[I.bread]:2})
  check()
})
it('executes trades behind earlier controls and at most once per step',()=>{
  const {friend,b,line,host}=trade()
  friend.tick(neutral())
  for(let i=0;i<3;i++) friend.swap('trade',0)
  line.advance()
  for(const n of [24,20,16,12]) {
    host.tick(); line.advance()
    expect(b.data.bag.pack[0].count).toBe(n)
  }
})
it.each(['sleep','distance'])('refuses a trade after %s',why=>{
  const {friend,b,step}=trade()
  if(why==='sleep') b.data.body.sleep=35
  if(why==='distance') b.player.x=1
  friend.swap('trade',0); step()
  expect(b.data.bag.pack[0].count).toBe(24)
})
it.each(['sleep','distance','removed'])('refuses a chest transfer after %s',why=>{
  const {friend,b,step}=station(B.chest)
  b.data.bag.chest![0]=stack(B.glass)
  if(why==='sleep') b.data.body.sleep=35
  if(why==='distance') b.player.x=1
  if(why==='removed') b.world.set(8,5,6,0)
  friend.action({kind:'shift',index:BOX}); step()
  expect(b.data.bag.pack[0].count).toBe(0)
})
it('takes from a chest in the floor whose middle is out of sight',()=>{
  const {g,friend,b,step}=visit()
  g.world.set(8,4,5,B.chest)
  step({place:true,pitch:-.48},{})
  expect(b.life.open).toBe(true)
  b.data.bag.chest![0]=stack(B.glass,5)
  friend.action({kind:'shift',index:BOX}); step({},{})
  expect([b.data.bag.pack[0].count,b.life.open]).toEqual([5,true])
})
it.each([2,4.4,4.7])('trades with a villager %d blocks away',d=>{
  const {g,friend,b,step}=visit()
  g.creatures=wildlife(g,2,{creatures:[{id:1,kind:'villager',coat:'farmer',x:8.5,y:5,z:8.5-d,swapDay:0,swapUses:[0,0,0]}]})
  step({},{}); b.data.bag.pack[0]=stack(I.wheat,24)
  step({place:true,pitch:-.1},{}); friend.swap('trade',0); step({},{})
  expect([b.trading,b.data.bag.pack[0].count]).toEqual([1,20])
})
it('lets whoever waits in bed get up again, and says for whom they wait',()=>{
  const {g,a,b,friend,step}=visit()
  g.world.time=16000
  for (const [p,name] of [[b,'Host'],[a,'Guest']] as const) {
    p.data.body.sleep=40
    for(let i=0;i<60;i++) step({forward:1},{forward:1})
    expect(p.data.body.sleep).toBe(20)
    const v=p===b?friend.view():a.view()
    expect([v.notice,v.status!.sleep]).toEqual([`Waiting for ${name} to sleep too. Jump to get up.`,23])
    step({jump:p===b},{jump:p===a}); step({},{})
    expect(p.data.body.sleep).toBe(0)
  }
  a.data.body.sleep=b.data.body.sleep=40
  for(let i=0;i<60;i++) step()
  expect([(.18+g.world.time/24000)%1<.5,a.data.body.sleep,b.data.body.sleep]).toEqual([true,0,0])
})
it('cannot spend a dead or sleeping player’s input on waking',()=>{
  const {b,friend,step}=visit()
  b.data.bag.pack[0]=stack(I.apple)
  b.data.body.sleep=2
  friend.action({kind:'open'}); step({drop:true},{})
  expect(b.life.open).toBe(false)
  step({drop:true},{})
  expect(b.data.bag.pack[0].count).toBe(1)
  b.hurt(100,'test')
  friend.action({kind:'open'}); step()
  expect(b.life.open).toBe(false)
})
it.each([B.bed,B.oak_door,B.dirt])('only one use of a contested cell %i',id=>{
  const {a,b,g,step,check}=visit()
  g.world.time=14000
  if(id===B.dirt) {
    a.data.bag.pack[0]=stack(B.glass)
    b.data.bag.pack[0]=stack(B.bricks)
    step({place:true,pitch:-.72})
    expect(Object.values(count(g))).toEqual([1])
    expect(g.world.get(8,5,6)).toBe(B.glass)
  } else {
    g.world.set(8,5,6,id)
    if(id===B.oak_door) g.world.set(8,6,6,id,4)
    else g.world.set(8,5,5,id,4)
    step({place:true,pitch:id===B.bed?-.58:-.25})
    if(id===B.bed) expect([a,b].filter(p=>p.data.body.sleep)).toHaveLength(1)
    else expect(g.world.meta(8,5,6)&8).toBe(8)
  }
  check()
})
it('mines once and awards one drop',()=>{
  const {g,a,b,step,check}=visit()
  g.world.set(8,5,6,B.dirt)
  for(let i=0;i<40;i++) step(i<20?{mine:true,pitch:-.5}:{})
  expect(g.world.get(8,5,6)).toBe(0)
  expect(count(g)).toEqual({[B.dirt]:1})
  expect([a,b].filter(p=>p.data.bag.pack[0].id)).toHaveLength(1)
  check()
})
it('picks up one death spill exactly once',()=>{
  const {a,b,step,check,g}=visit()
  a.data.bag.cursor=stack(I.apple,3)
  a.hurt(100,'test')
  step()
  expect(b.data.bag.pack[0].id).toBe(0)
  for(let i=0;i<11;i++) step()
  expect(b.data.bag.pack[0].count).toBe(3)
  expect(count(g)).toEqual({[I.apple]:3})
  check()
})

function reload(g:Game) {
  const {world,people}=structuredClone(g.snapshot())
  const copy=new Game(g.info,g.spawn,world,undefined,[],people)
  for(const c of g.world.chunks.values()) c.modified=true
  for(const c of decodeChunks(encodeChunks(g.world.chunks.values()))) copy.world.attach(c)
  copy.join('a','Host')
  if(world.creatures) copy.creatures=wildlife(copy,2,world.creatures)
  return copy
}
const moments=['cursor','grid','food','bow','sleep','fall','water','death','chest','trade']
it.each(moments)('restores %s across all 18 departures and returns',moment=>{
  for(const how of ['bye','cut','broken'] as const) for(const delay of [1,20,1200]) for(const save of [false,true]) {
    const {g,b,friend,line,host,step}=moment==='trade'?trade():visit()
    const bag=b.data.bag
    bag.pack[1]=stack(I.arrow,5)
    bag.armour[0]=stack(I.iron_helmet)
    if(moment==='cursor'||moment==='grid') {
      b.life.action({kind:'open'})
      for(let i=0;i<36;i++) bag.pack[i]=stack(B.stone,64)
      if(moment==='cursor') bag.cursor=stack(I.apple,3)
      else {
        g.world.set(8,5,6,B.crafting_table)
        b.life.station(B.crafting_table,{x:8,y:5,z:6})
        bag.grid[8]=stack(B.oak_log,3)
      }
    }
    if(moment==='food'||moment==='bow') {
      bag.pack[0]=stack(moment==='food'?I.apple:I.bow)
      b.data.body.food=10
      for(let i=0;i<16;i++) step({place:true},{})
      expect(b.use.charge).toBe(16)
    }
    if(moment==='sleep') { g.world.time=14000; b.data.body.sleep=35 }
    if(moment==='fall') { b.player.y=11; b.velocity.y=-.4; step() }
    if(moment==='water') { g.world.set(8,5,8,B.water); step(); expect(b.player.water).toBeTruthy() }
    if(moment==='death') b.hurt(100,'test')
    if(moment==='chest') {
      g.world.set(8,5,6,B.chest); step(use,{})
      bag.chest![0]=stack(I.apple,7)
    }
    const before=count(g),carried=possessions(bag).reduce((n,s)=>n+s.count,0)
    const {position,fall,velocityY}=b.character()
    if(how==='bye') {friend.bye(); line.advance()}
    else if(how==='cut') line.cut()
    else host.broken()
    expect(g.people.size).toBe(1)
    const next=save?reload(g):g
    for(let i=0;i<delay;i++) next.tick({})
    const back=visit(next)
    expect(count(next),[moment,how,delay,save].join('/')).toEqual(before)
    expect(possessions(back.b.data.bag).reduce((n,s)=>n+s.count,0)).toBe(carried)
    expect(back.b.character()).toMatchObject({position,fall,velocityY})
    expect(back.b.data.body).toEqual(b.data.body)
    if(moment==='grid'||moment==='cursor') expect(back.b.life.open).toBe(true)
    expect(back.b.use.charge).toBe(0)
    expect(back.friend.person!.data.bag).toEqual(back.b.data.bag)
    expect(back.friend.view().status?.death).toBe(b.data.body.death)
  }
},15000)

function sizes(peer:Host|Friend) {
  return Object.fromEntries(Object.entries(peer).flatMap(([k,v])=>v instanceof Map || v instanceof Set?[[k,v.size]]:[]))
}
it('keeps bounded peer maps and step times through 6000 village ticks',()=>{
  const seed=1837791561,v=starterVillage(seed)!
  const g=new Game({id:'',name:'village',seed,version:2,building:true,updated:0},{x:v.cx+.5,y:v.wellY+4,z:v.cz+.5})
  for(let x=-1;x<=1;x++) for(let z=-1;z<=1;z++) g.world.load((v.cx>>4)+x,(v.cz>>4)+z)
  g.world.time=13000
  g.join('a','Host')
  const creatures=Array.from({length:40},(_,i)=>{
    const x=v.cx+i%8-4,z=v.cz+Math.floor(i/8)-2
    return {kind:'cow',id:i+1,x:x+.5,y:g.world.height(x,z),z:z+.5}
  })
  g.creatures=wildlife(g,3,{nextId:41,creatures,populatedVillages:[v.key]})
  const {host,friend,line}=visit(g)
  const maps=()=>[sizes(host),{...sizes(friend),areas:friend.areas.keys.size}]
  const steps:number[]=[]
  let sum=0,base=maps()
  for(let i=-500;i<6000;i++) {
    const input={...neutral(),yaw:i*.15,forward:1,jump:i%20===0,sprint:true}
    friend.tick(input); line.advance(0)
    const local={a:{...input,yaw:-input.yaw}}
    const start=performance.now()
    host.tick(local)
    const elapsed=performance.now()-start
    if(i>=0) {steps.push(elapsed); sum+=elapsed}
    line.advance()
    if(i===1999) base=maps()
    if(i%100===0) {
      expect(g.creatureViews().filter(c=>c.kind==='cow')).toHaveLength(40)
      expect((.18+g.world.time/24000)%1).toBeGreaterThanOrEqual(.5)
    }
  }
  steps.sort((a,b)=>a-b)
  console.log('village ms',steps[5999],steps[5940],sum/6000,'maps',JSON.stringify([base,maps()]))
  expect(host.closed||friend.closed||friend.unconfirmed).toBeFalsy()
  expect(g.creatureViews().filter(c=>c.kind==='cow')).toHaveLength(40)
  expect(maps()).toEqual(base)
  // A single long step is the computer doing something else. A slow game shows in the slowest hundredth.
  expect(sum/6000).toBeLessThan(2)
  expect(steps[5940]).toBeLessThan(8)
},25000)

it.each([1949,9833])('balances every tick of a shared survival run (seed %i)',seed=>{
  const rng=random(seed),pick=(n:number)=>Math.floor(rng()*n)
  const {a,b,g,friend,step,check}=visit()
  const chest={x:7,y:5,z:6},oven={x:9,y:5,z:6},table={x:8,y:5,z:6}
  for(const [x,id] of [[7,B.chest],[8,B.crafting_table],[9,B.furnace]]) g.world.set(x,5,6,id)
  for(const p of [a,b]) {
    const bag=p.data.bag
    bag.pack[0]=stack(B.oak_log,32)
    bag.pack[1]=stack(I.apple,12)
    bag.pack[2]=stack(I.wheat,24)
    bag.pack[3]=stack(B.dirt,36)
    bag.pack[4]=stack(B.sand,6)
    bag.pack[5]=stack(I.coal,2)
    p.data.body.food=10
    p.life.station(B.furnace,oven)
  }
  const expected=count(g),log:string[]=[]
  function change(id:number,n:number) {
    expected[id]=(expected[id]??0)+n
    if(!expected[id]) delete expected[id]
  }
  const f=a.data.bag.kiln!
  function tick(label:string,remote:Partial<Controls>={},local:Partial<Controls>=remote) {
    log.push(label+' '+JSON.stringify([remote,local]))
    if(log.length>20) log.shift()
    const before=g.world.get(8,5,6)
    if(f.slots[0].id && f.burn<=1 && f.slots[1].id) change(I.coal,-1)
    if(f.cook===199 && f.burn>1) {change(B.sand,-1);change(B.glass,1)}
    try {
      step(remote,local)
      const after=g.world.get(8,5,6)
      if(before===B.dirt && !after) change(B.dirt,1)
      if(!before && after===B.dirt) change(B.dirt,-1)
      expect(count(g)).toEqual(expected)
    } catch(e) { throw Error(label+' '+before+' '+g.world.get(8,5,6)+' '+String(e)+' '+JSON.stringify([count(g),expected])+' seed '+seed+'\n'+log.join('\n'),{cause:e}) }
  }
  function both(left:Action,right:Action=left) {
    a.life.action(left); friend.action(right)
    tick(JSON.stringify([left,right]))
  }
  const shift=(index:number):Action=>({kind:'shift',index})
  const click=(index:number):Action=>({kind:'click',index})
  const close:Action={kind:'close'}
  both(shift(4)); both(shift(5))
  for(let i=0;i<420;i++) both(pick(7)?shift(BOX+2):click(BOX+2),pick(7)?shift(BOX+2):click(BOX+2))
  both(close)
  for(const p of [a,b]) p.life.station(B.crafting_table,table)
  for(let i=0;i<8;i++) {
    both(click(0))
    const left=pick(9),right=pick(9)
    both({kind:'click',index:GRID+left,right:true},{kind:'click',index:GRID+right,right:true})
    both(click(0))
    change(B.oak_log,-2); change(B.oak_planks,8)
    both(shift(RESULT))
  }
  both(close)
  for(let i=0;i<32;i++) {
    if(i===31) change(I.apple,-2)
    tick('eat',{place:true,selected:1,pitch:1})
  }
  g.creatures=wildlife(g,2,{creatures:[{id:1,kind:'villager',coat:'farmer',x:10.5,y:5,z:8.5}]})
  tick('meet farmer')
  for(const p of [a,b]) p.openSwap(1)
  for(let i=0;i<3;i++) {
    change(I.wheat,-8); change(I.bread,4)
    a.doSwap(0); friend.swap('trade',0); tick('trade')
  }
  a.closeSwap(); friend.swap('close'); tick('leave farmer'); g.creatures=undefined
  for(let i=0;i<5;i++) tick('cooldown')
  g.world.set(8,5,6,0)
  for(let i=0;i<20;i++) {
    const place={pitch:-.72,place:true,selected:3}
    tick('place',place,pick(2)?place:{})
    expect(g.world.get(8,5,6)).toBe(B.dirt)
    for(let j=0;j<20;j++) tick('dig',{pitch:-.5,mine:true,selected:3})
  }
  for(const p of [a,b]) p.life.station(B.chest,chest)
  function action():Action {
    const index=pick(2)?pick(12):BOX+pick(10)
    switch(pick(8)) {
      case 0:return {kind:'drop',index}
      case 1:return {kind:'spread',indices:[index,pick(12),BOX+pick(8)],right:!!pick(2)}
      case 2:return {kind:'swap',index,hot:pick(9)}
      case 3:return {kind:'gather',index}
      case 4:return shift(index)
      default:return {kind:'click',index,right:!!pick(2)}
    }
  }
  for(let i=0;i<1300;i++) both(action(),action())
  both(close)
  for(let i=0;i<80;i++) tick('throw',{drop:!!pick(2),selected:pick(9),pitch:-1.5},{drop:!!pick(2),selected:pick(9),pitch:-1.5})
  for(let i=0;i<60;i++) tick('collect')
  g.world.time=14000
  g.world.set(8,5,6,B.bed); g.world.set(8,5,5,B.bed,4)
  tick('host sleeps',{}, {...use,pitch:-.58})
  tick('guest sleeps',{...use,pitch:-.58},{})
  for(let i=0;i<45;i++) tick('night')
  expect(g.world.time).toBeGreaterThan(23000)
  b.hurt(100,'test')
  for(let i=0;i<25;i++) tick('death spill')
  friend.action({kind:'respawn'}); tick('respawn')
  expect(g.world.get(8,5,6)).toBe(B.bed)
  expect(b.data.body.health).toBe(20)
  expect(f.slots[0].count).toBe(0)
  check()
},15000)

it('does not execute a burst of inventory drops in one step',()=>{
  const {friend,b,line,host}=visit()
  b.data.bag.pack[0]=stack(B.glass,4)
  friend.action({kind:'open'})
  for(let i=0;i<4;i++) friend.action({kind:'drop',index:0})
  friend.action({kind:'close'})
  line.advance()
  for(let i=3;i>=0;i--) {
    host.tick(); line.advance()
    expect(b.data.bag.pack[0].count).toBe(i)
  }
  expect(b.life.open).toBe(false)
})
it('shares a loose item and a recoverable arrow without a second pickup',()=>{
  const {g,a,b,friend,step,check}=visit()
  g.drop(I.apple,1,a.player)
  g.shoot({x:8.5,y:5,z:8.5},{x:0,y:-1,z:0},0,b.id)
  const before=count(g)
  expect(before).toEqual({[I.apple]:1,[I.arrow]:1})
  for(let i=0;i<16;i++) {step(); expect(count(g)).toEqual(before)}
  for(const id of [I.apple,I.arrow])
    expect([a,b].filter(p=>p.data.bag.pack.some(s=>s.id===id))).toHaveLength(1)
  expect(friend.game!.things.entities).toHaveLength(0)
  check()
})

it('discards queued sleep inputs and menu jobs before waking',()=>{
  const {b,friend,line,host}=visit()
  b.data.bag.pack[0]=stack(I.apple,5)
  b.data.body.sleep=1
  for(let i=0;i<3;i++) {
    friend.tick({...neutral(),drop:true})
    friend.action({kind:'open'})
    friend.action({kind:'drop',index:0})
    friend.action({kind:'close'})
  }
  line.advance()
  for(let i=0;i<6;i++) {host.tick(); line.advance()}
  expect(friend.unconfirmed).toBe(0)
  expect(b.data.bag.pack[0].count).toBe(5)
})
it('answers eight areas per step however often one is asked for',()=>{
  const g=world(),sent:string[]=[],line=new Pipe()
  const host=new Host(g,b=>{ sent.push(decode(b)?.kind??'?') },{now:line.now})
  let seq=1
  host.receive(encode({kind:'hello',seq,name:'Guest',build:__GAME__}))
  g.world.set(3,5,3,B.dirt)
  const areas=()=>sent.splice(0).filter(k=>k==='area').length
  areas()
  for(let i=0;i<8;i++) host.receive(encode({kind:'ask',seq:++seq,key:'0,0'}))
  expect(areas()).toBe(8)
  host.receive(encode({kind:'ask',seq:++seq,key:'0,0'})); expect(areas()).toBe(0)
  host.receive(encode({kind:'ask',seq:++seq,key:'0,0'})); expect(host.wrong).toBe(1)
  host.tick(); expect(areas()).toBe(1)
})

it('the friend can take from a nearby dispenser',()=>{
  const {friend,b,step,check}=station(B.dispenser)
  Object.assign(b.data.bag.chest![0],stack(B.glass,5))
  friend.action({kind:'shift',index:BOX})
  step()
  expect([b.data.bag.pack[0].count,b.life.open]).toEqual([5,true])
  check()
})

it('unknown signal fields become plain in a packet without losing its other cells',()=>{
  const blocks=[B.iron_door,B.iron_trapdoor,B.spark_block,B.spark_torch,B.note_block].map((id,x)=>({id,x,y:5,z:2,meta:[224,224,255,16,24][x]}))
  expect(decode(encode({kind:'blocks',seq:1,blocks}))).toMatchObject({blocks:[0,0,0,0,24].map(meta=>({meta}))})
  expect(decode(encode({kind:'effects',seq:2,effects:[{kind:'note',id:65535}]}))).toMatchObject({effects:[{kind:'note',id:0}]})
})
