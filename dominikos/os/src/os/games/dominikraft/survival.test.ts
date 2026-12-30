import { expect, it } from 'vitest'
import { wildlife } from './wildlife'
import { solo } from './solo.test-helper'
import { neutral } from './game'
import { B } from './core/blocks'
import { Chunk } from './core/chunk'
import { I, ITEMS, stack, wear } from './core/items'
import { loot, ticks } from './core/mining'
import { damage, digest, vitals } from './core/vitals'
import { furnace } from './core/furnace'

const spawn={x:7.5,y:4,z:7.5}
const info={id:'w',seed:25,name:'Test',building:false,updated:0}
function setup() {
  const g=solo(info,spawn)
  const c=new Chunk(0,0)
  c.ids.fill(B.dirt,0,4*256)
  g.world.attach(c)
  return g
}
it('uses hardness, level, material and separate air and water penalties',()=>{
  expect(ticks(B.stone,0)).toBe(150)
  expect(ticks(B.stone,I.wood_pickaxe)).toBe(23)
  expect(ticks(B.stone,I.iron_pickaxe,true,true)).toBe(188)
  expect(ticks(B.stone,I.gold_pickaxe)).toBe(4)
  expect(ticks(B.bedrock,I.diamond_pickaxe)).toBe(Infinity)
  expect(loot(B.obsidian,0,I.iron_pickaxe)).toEqual([])
  expect(loot(B.diamond_ore,0,I.gold_pickaxe)).toEqual([])
  expect(loot(B.diamond_ore,0,I.iron_pickaxe)).toEqual([stack(I.diamond)])
  expect(loot(B.coal_ore,0,I.wood_pickaxe)).toEqual([stack(I.coal)])
  expect(loot(B.glass,0,0)).toEqual([])
  const tool=stack(I.wood_axe,1,58)
  wear(tool)
  expect(tool).toEqual(stack())
})
it('rolls flint, grass and foliage drops and honours shears',()=>{
  expect(loot(B.gravel,0,0,()=>.09)).toEqual([stack(I.flint)])
  expect(loot(B.tall_grass,0,0,()=>.1)).toEqual([stack(I.seeds)])
  expect(loot(B.oak_leaves,0,0,()=>0).map(t=>t.id)).toEqual([I.oak_sapling,I.stick,I.apple])
  expect(loot(B.oak_leaves,0,I.shears)).toEqual([stack(B.oak_leaves)])
})
it('uses saturation before food and heals with exhaustion',()=>{
  const v=vitals()
  v.health=17;v.exhaustion=4
  for (let n=0;n<10;n++) digest(v,()=>{})
  expect(v.health).toBeGreaterThan(17)
  expect(v.food).toBe(20)
  expect(v.saturation).toBe(4)
  expect(v.exhaustion).toBe(4)
  v.saturation=0
  digest(v,()=>{})
  expect(v.food).toBe(19)
  v.food=0;v.heal=79
  digest(v,(n,c)=>damage(v,[],n,c,false))
  expect(v.safe).toBe(10)
})
it('limits sprinting, eats for 32 ticks and wears armour from the hand',()=>{
  const g=setup(),d=g.data
  d.body.food=5
  expect(g.tick({...neutral(),forward:1,sprint:true}).sprint).toBe(false)
  d.bag.pack[0]=stack(I.bread,2)
  const use={...neutral(),place:true}
  for (let i=0;i<31;i++) g.tick(use)
  expect(d.body.food).toBe(5)
  g.tick(use)
  expect(d.body.food).toBe(10)
  expect(d.bag.pack[0].count).toBe(1)
  d.bag.pack[1]=stack(I.iron_helmet)
  for (let i=0;i<5;i++) g.tick({...use,selected:1})
  expect(d.bag.armour[0].id).toBe(I.iron_helmet)
  g.hurt(5,'Hit')
  expect(d.body.health).toBeCloseTo(15.4)
  expect(d.bag.armour[0].wear).toBe(1)
  g.hurt(20,'Hit')
  expect(d.body.health).toBeCloseTo(15.4)
})
it('merges moving stacks, expires them and throws one with delayed pickup',()=>{
  const g=setup()
  for (let i=0;i<2;i++) g.game.drop('stick',4,{x:2,y:4,z:2})
  for (const e of g.entities.all) e.v={x:0,y:0,z:0}
  for (let i=0;i<10;i++) g.entities.tick()
  expect(g.entities.all).toHaveLength(1)
  expect(g.entities.all[0].s.count).toBe(8)
  g.entities.all[0].age=5999
  g.entities.tick()
  expect(g.entities.all).toHaveLength(0)
  g.data.bag.pack[0]=stack(I.apple,2)
  g.tick({...neutral(),drop:true})
  expect(g.state.counts[0]).toBe(1)
  expect(g.entities.all[0].delay).toBe(40)
})
it('lights a four-second fuse, chains charges, spills storage, and leaves bedrock intact',()=>{
  const g=setup(),w=g.world
  g.player.z=13
  w.set(7,3,7,B.bedrock)
  w.set(8,4,7,B.tnt)
  w.set(6,4,7,B.chest)
  g.life.station(B.chest,{x:6,y:4,z:7})
  g.data.bag.chest![0]=stack(I.diamond,10)
  g.life.action({kind:'close'})
  g.entities.prime(spawn)
  g.entities.all[0].v={x:0,y:0,z:0}
  for (let i=0;i<79;i++) g.entities.tick()
  expect(w.get(8,4,7)).toBe(B.tnt)
  g.entities.tick()
  expect(w.get(8,4,7)).toBe(0)
  expect(w.get(7,3,7)).toBe(B.bedrock)
  expect(w.get(6,3,7)).toBe(0)
  expect(g.entities.all.some(e=>e.kind==='fuse' && e.delay<30)).toBe(true)
  expect(g.entities.all.some(e=>e.s.id===I.diamond && e.s.count===10)).toBe(true)
  expect(g.data.body.health).toBeLessThan(20)
})
it('persists storage, active smelting, tool wear, health and drops, returning a saved open grid',()=>{
  const g=setup(),d=g.data
  d.bag.pack[0]=stack(I.iron_axe,1,33)
  d.bag.grid[0]=stack(I.egg,2)
  d.body.health=7
  g.game.things.chests['3,4,3']=[stack(I.gold_ingot)]
  g.game.things.kilns['5,4,5']={...furnace(),burn:80}
  g.game.drop('coal',3,spawn)
  const copy=solo(info,spawn,structuredClone(g.game.snapshot()))
  expect(copy.data.bag.pack[0].wear).toBe(33)
  expect(copy.state.slots[1]).toBe(I.egg)
  expect(copy.data.body.health).toBe(7)
  expect(copy.game.things.chests).toEqual(g.game.things.chests)
  expect(copy.game.things.kilns).toEqual(g.game.things.kilns)
  expect(copy.entities.all).toEqual(g.entities.all)
})
it('upgrades old hotbars and drops items on death before respawning',()=>{
  const snapshot=structuredClone(setup().game.snapshot())
  const legacy=snapshot.people.guest
  delete legacy.survival
  legacy.slots[7]=I.iron_pickaxe
  legacy.counts[7]=1
  const g=solo(info,spawn,snapshot)
  expect(g.data.bag.pack[7].id).toBe(I.iron_pickaxe)
  g.hurt(100,'You fell.')
  expect(g.view().status?.death).toBe('You fell.')
  expect(g.entities.all[0].s.id).toBe(I.iron_pickaxe)
  g.life.action({kind:'respawn'})
  expect(g.data.body.health).toBe(20)
  expect(g.state.slots[7]).toBe(0)
  expect(ITEMS[I.iron_pickaxe].uses).toBe(250)
})
it('draws a bow, sticks an arrow into stone and recovers it',()=>{
  const g=setup()
  g.world.set(7,5,4,B.stone)
  g.data.bag.pack[0]=stack(I.bow)
  g.data.bag.pack[1]=stack(I.arrow)
  for (let i=0;i<20;i++) g.tick({...neutral(),place:true})
  expect(g.entities.all).toHaveLength(0)
  g.tick(neutral())
  expect(g.entities.all[0].stuck).toEqual({x:7,y:5,z:4})
  expect(g.state.slots[1]).toBe(0)
  expect(g.data.bag.pack[0].wear).toBe(1)
  g.player.z=5.8
  for (let i=0;i<9;i++) g.tick(neutral())
  expect(g.state.slots[1]).toBe(I.arrow)
  expect(g.entities.all).toHaveLength(0)
})
it('opens a table, crafts in the worker, then returns leftovers on close',()=>{
  const g=setup()
  g.world.set(7,5,4,B.crafting_table)
  const v=g.tick({...neutral(),place:true})
  expect(v.bag?.grid).toHaveLength(9)
  g.data.bag.pack[0]=stack(I.oak_log,2)
  g.life.action({kind:'click',index:0})
  g.life.action({kind:'click',index:40})
  g.life.action({kind:'click',index:49})
  g.life.action({kind:'close'})
  expect(g.state.slots.slice(0,2)).toEqual([I.oak_planks,I.oak_log])
  expect(g.view().bag).toBeUndefined()
})
it('uses a bucket on a source and empties it onto the next face',()=>{
  const g=setup()
  g.world.set(7,5,4,B.water)
  g.world.set(7,5,3,B.stone)
  g.data.bag.pack[0]=stack(I.bucket)
  const use={...neutral(),place:true}
  g.tick(use)
  expect(g.state.slots[0]).toBe(I.water_bucket)
  expect(g.world.get(7,5,4)).toBe(0)
  for (let i=0;i<5;i++) g.tick(neutral())
  g.tick(use)
  expect(g.state.slots[0]).toBe(I.bucket)
  expect(g.world.get(7,5,4)).toBe(B.water)
})
it('sets a bed return point and passes the night without skipping scheduled block updates',()=>{
  const g=setup()
  g.world.set(7,4,4,B.bed)
  const use={...neutral(),place:true,pitch:-.5}
  g.tick(use)
  expect(g.data.body.sleep).toBe(0)
  g.world.time=12000
  for (let i=0;i<12;i++) g.tick(neutral())
  g.tick(use)
  expect(g.data.body.sleep).toBe(40)
  for (let i=0;i<40;i++) g.tick(neutral())
  expect(g.view().day).toBeLessThan(.25)
  expect(g.data.spawn).toEqual(spawn)
})
it('applies fall damage, drowning, fire and extinguishing in water',()=>{
  const g=setup(),v=g.data.body
  g.player.y=11
  for (let i=0;i<18;i++) g.tick(neutral())
  expect(v.health).toBe(16)
  v.safe=0
  g.world.set(7,4,7,B.lava)
  g.tick(neutral())
  expect(v.fire).toBe(300)
  g.world.set(7,4,7,B.water)
  g.world.set(7,5,7,B.water)
  v.breath=-19;v.safe=0
  g.tick(neutral())
  expect(v.fire).toBe(0)
  expect(v.breath).toBe(0)
  expect(v.health).toBe(10)
})
it('tills beside water, plants, fertilises, then harvests grain and seeds',()=>{
  const g=setup(),w=g.world
  w.set(8,3,4,B.water)
  const b=g.data.bag
  b.pack[0]=stack(I.iron_hoe)
  b.pack[1]=stack(I.seeds)
  b.pack[2]=stack(I.bone_meal,4)
  const use=(selected:number)=>{
    g.tick({...neutral(),place:true,pitch:-.48,selected})
    for (let i=0;i<4;i++) g.tick(neutral())
  }
  use(0)
  expect(w.get(7,3,4)).toBe(B.farmland)
  expect(w.meta(7,3,4)).toBe(7)
  use(1)
  expect(w.get(7,4,4)).toBe(B.wheat)
  for (let i=0;i<4;i++) use(2)
  expect(w.meta(7,4,4)).toBe(7)
  g.game.breakBlock({x:7,y:4,z:4},0)
  expect(g.entities.all.map(e=>e.s.id)).toEqual([I.wheat,I.seeds])
})

it('seeds a herd on lit grass and keeps its identity across a save and radius change',()=>{
  const g=solo(info,spawn),c=new Chunk(0,0)
  c.ids.fill(B.grass,0,4*256)
  g.world.attach(c)
  g.game.creatures=wildlife(g.game,4)
  const herd=g.tick(neutral()).creatures!
  expect(herd.length).toBeGreaterThan(0)
  const copy=solo(info,spawn,structuredClone(g.game.snapshot()))
  copy.game.creatures=wildlife(copy.game,8)
  expect(copy.view().creatures!.map(a=>[a.id,a.kind])).toEqual(herd.map(a=>[a.id,a.kind]))
})

it('recovers a mid-craft autosave with a full bag, spilling only the excess at the player',()=>{
  const g=setup(),b=g.data.bag
  for (let i=0;i<36;i++) b.pack[i]=stack(B.dirt,64)
  b.cursor=stack(I.diamond,2)
  b.grid[1]=stack(I.stick)
  const copy=solo(info,spawn,structuredClone(g.game.snapshot()))
  expect(copy.entities.all.map(e=>e.s)).toEqual([stack(I.diamond,2),stack(I.stick)])
  expect(copy.entities.all[0].p.x).toBe(spawn.x)
  expect(copy.data.bag.pack.every(s=>s.id===B.dirt && s.count===64)).toBe(true)
  expect(copy.data.bag.cursor.id).toBe(0)
})
