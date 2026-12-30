import { expect, it } from 'vitest'
import { B } from './core/blocks'
import { Chunk } from './core/chunk'
import { BOX } from './core/inventory'
import { I, stack, type Stack } from './core/items'
import { random } from './core/noise'
import { Game, neutral, type Controls, type Effect } from './game'

const spawn={x:8.5,y:4,z:8.5}
const chest={x:8,y:4,z:6}
function setup(count:number) {
  const effects:Effect[]=[]
  const game=new Game({id:'group',name:'Group',seed:42,building:false,updated:1},spawn,undefined,e=>effects.push(e))
  const c=new Chunk(0,0)
  c.ids.fill(B.stone,0,4*256)
  game.world.attach(c)
  game.world.set(chest.x,chest.y,chest.z,B.chest)
  const people=Array.from({length:count},(_,i)=>game.join(String(i),'Player '+i))
  return {game,people,effects}
}

function stock(game:Game) {
  const counts:Record<number,number>={}
  function add(s:Stack) {
    if (s.id) counts[s.id]=(counts[s.id]??0)+s.count
  }
  for (const p of game.people.values()) {
    const {pack,armour,grid,cursor}=p.data.bag
    for (const s of [...pack,...armour,...grid,cursor]) add(s)
  }
  for (const contents of Object.values(game.things.chests)) contents.forEach(add)
  for (const kiln of Object.values(game.things.kilns)) kiln.slots.forEach(add)
  for (const e of game.entities.all) add(e.s)
  return counts
}

it.each([2,3])('conserves every item through 2,000 random steps with %i people',count=>{
  const {game,people}=setup(count)
  const dice=random(1234+count)
  for (const [i,p] of people.entries()) {
    p.data.bag.pack[0]=stack(I.diamond,20+i)
    p.data.bag.pack[1]=stack(I.gold_ingot,18+i)
    p.data.bag.pack[2]=stack(I.coal,12+i)
  }
  const initial=stock(game)
  for (let tick=0;tick<2000;tick++) {
    const controls=new Map<string,Controls>()
    for (const p of people) {
      if (p.life.open) {
        const index=Math.floor(dice()*5)+(dice()<.5?BOX:0)
        if (dice()<.18) p.life.action({kind:'close'})
        else p.life.action({kind:dice()<.5?'click':'shift',index,right:dice()<.4})
      } else if (dice()<.27) p.life.station(B.chest,chest)
      if (dice()<.1) continue
      controls.set(p.id,{...neutral(),selected:Math.floor(dice()*3),yaw:dice()*Math.PI*2,
        forward:dice()<.6?1:0,jump:dice()<.05,drop:dice()<.08})
    }
    game.tick(controls)
    expect(stock(game),String(tick)).toEqual(initial)
  }
  expect(game.world.time).toBe(2000)
  expect(people.every(p=>!p.data.body.death)).toBe(true)
})

it('shares a chest, closes every viewer on break and spills the contents once',()=>{
  const {game,people:[a,b]}=setup(2)
  a.life.station(B.chest,chest)
  b.life.station(B.chest,chest)
  a.data.bag.pack[0]=stack(I.diamond,9)
  a.life.action({kind:'shift',index:0})
  expect(game.view(b.id).bag?.chest?.[0]).toEqual(stack(I.diamond,9))
  for (const p of [b,a]) p.life.action({kind:'click',index:BOX})
  expect(b.data.bag.cursor).toEqual(stack(I.diamond,9))
  expect(a.data.bag.cursor.id).toBe(0)
  b.life.action({kind:'click',index:BOX})
  const save=game.snapshot()
  expect(save.people['player 0'].survival!.bag.chest).toBeUndefined()
  game.breakBlock(chest,I.iron_axe)
  expect([a.life.open,b.life.open]).toEqual([false,false])
  expect(game.things.chests).toEqual({})
  expect(game.entities.all.filter(e=>e.s.id===I.diamond).map(e=>e.s.count)).toEqual([9])
})

it('runs one kiln while people come and go',()=>{
  const {game,people:[a,b]}=setup(3)
  const at={x:5,y:4,z:8}
  game.world.set(5,4,8,B.furnace)
  a.life.station(B.furnace,at)
  b.life.station(B.furnace,at)
  const kiln=b.data.bag.kiln!
  kiln.slots[0]=stack(I.iron_ore,2)
  kiln.slots[1]=stack(I.coal)
  for (let i=0;i<100;i++) game.tick({})
  game.leave(a.id)
  b.life.action({kind:'close'})
  for (let i=0;i<99;i++) game.tick({})
  expect(kiln.cook).toBe(199)
  game.tick({})
  expect(kiln.slots[2]).toEqual(stack(I.iron_ingot))
  expect(kiln.slots[0].count).toBe(1)
})

it('waits for all living sleepers, including a late arrival, then skips once',()=>{
  const {game,people:[a,b,c]}=setup(3)
  game.world.time=12000
  c.hurt(100,'Gone')
  a.data.body.sleep=40
  for (let i=0;i<60;i++) game.tick({})
  expect(game.world.time).toBe(12060)
  expect(a.data.body.sleep).toBeGreaterThan(0)
  b.data.body.sleep=40
  for (let i=0;i<19;i++) game.tick({})
  expect(game.world.time).toBe(12079)
  game.tick({})
  expect(game.view(a.id).day).toBeLessThan(.25)
  const morning=game.world.time
  for (let i=0;i<20;i++) game.tick({})
  expect(game.world.time).toBe(morning+20)
  expect([a.data.body.sleep,b.data.body.sleep]).toEqual([0,0])
})

it('keeps names independent of connection ids and preserves absent characters',()=>{
  const {game,people:[a,b]}=setup(2)
  a.data.bag.pack[2]=stack(I.diamond,7)
  a.data.spawn={x:3,y:4,z:7}
  a.collectXp(19)
  a.cycleCamera()
  game.tick({[a.id]:{...neutral(),selected:2,yaw:1.2,sneak:true}})
  const saved=structuredClone(game.leave(a.id))
  const c=game.join('other','Someone')
  expect(c.data.bag.pack.every(s=>!s.id)).toBe(true)
  expect(c.state.position).toEqual(spawn)
  expect(game.snapshot().people['player 0']).toEqual(saved)
  const back=game.join('new',a.name,saved)
  expect(back.character(saved.seen)).toEqual(saved)
  expect([...game.people.keys()]).toEqual([b.id,c.id,back.id])
  expect(game.view(b.id).others.map(o=>o.id)).toEqual([c.id,back.id])
  expect(game.view(c.id).others[1]).toMatchObject({name:a.name,held:I.diamond,body:{kind:'player',sneaking:true}})
  expect(()=>game.join('duplicate',a.name.toUpperCase())).toThrow()
})

it('preserves aim, hot slot and horizontal position without input while hazards and gravity continue',()=>{
  const {game,people:[a,b,c]}=setup(3)
  game.tick({[a.id]:{...neutral(),yaw:.75,pitch:.1,selected:4,forward:1}})
  const {x,z}=a.player
  a.player.y=10
  b.data.body.fire=21
  Object.assign(c.player,{x:2.5,z:2.5})
  for (const y of [4,5,6]) game.world.set(2,y,2,B.water)
  c.data.body.breath=-19
  game.tick({})
  expect(a.state).toMatchObject({yaw:.75,pitch:.1,selected:4})
  expect(a.player).toMatchObject({x,z})
  expect(a.player.y).toBeLessThan(10)
  expect(b.data.body.health).toBeLessThan(20)
  expect(c.data.body.health).toBeLessThan(20)
})

it('sends nearby sounds and private progression to the intended listeners',()=>{
  const {game,people:[a,b,c],effects}=setup(3)
  c.player.x=90
  game.effect({kind:'break',at:chest,id:B.chest})
  b.collectXp(7)
  a.hurt(1,'Ouch')
  const listeners=(kind:string)=>effects.filter(e=>e.kind===kind).map(e=>e.to)
  expect(listeners('break')).toEqual([a.id,b.id])
  expect(listeners('hurt')).toEqual([a.id])
  expect(new Set(listeners('levelup'))).toEqual(new Set([b.id])) // the level and the goal for it
})
