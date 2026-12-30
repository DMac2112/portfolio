import { expect, it } from 'vitest'
import { B } from './core/blocks'
import { Chunk } from './core/chunk'
import { body } from './core/physics'
import type { Hit } from './core/ray'
import { World } from './core/world'
import { destroy, place } from './building'
import { solo } from './solo.test-helper'
import { neutral, type Effect } from './game'

function site(w=new World(22)) {
  const c=new Chunk(0,0)
  c.ids.fill(B.stone,0,256)
  w.attach(c)
  return w
}
const p=body({x:4.5,y:1,z:7.5})
function top(y=0,x=4,z=4):Hit {
  return {x,y,z,normal:{x:0,y:1,z:0},distance:3,face:3,point:{x:x+.5,y:y+1,z:z+.5}}
}
function south(height=.5):Hit {
  return {...top(1),face:5,normal:{x:0,y:0,z:1},point:{x:4.5,y:1+height,z:5}}
}

it('puts a block on the selected face but never over the player or outside loaded terrain',()=>{
  const w=site()
  w.set(4,1,4,B.stone)
  expect(place(w,p,south(),B.bricks,0,false)).toBe(true)
  expect(w.get(4,1,5)).toBe(B.bricks)
  expect(place(w,p,top(0,4,7),B.stone,0,false)).toBe(false)
  expect(place(w,p,top(127),B.stone,0,false)).toBe(false)
  expect(place(w,p,top(0,16),B.stone,0,false)).toBe(false)
})
it('places both door halves atomically, swings them together, and breaks from above',()=>{
  const w=site()
  w.set(4,2,4,B.stone)
  expect(place(w,p,top(),B.oak_door,0,false)).toBe(false)
  expect(w.get(4,1,4)).toBe(0)
  w.set(4,2,4,0)
  expect(place(w,p,top(),B.oak_door,0,false)).toBe(true)
  expect([w.meta(4,1,4),w.meta(4,2,4)]).toEqual([2,6])
  expect(place(w,p,top(2),0,0,false)).toBe(true)
  expect([w.meta(4,1,4),w.meta(4,2,4)]).toEqual([10,14])
  destroy(w,top(2))
  expect(w.get(4,1,4)+w.get(4,2,4)).toBe(0)
})
it('orients wall lights and ladders against the support, never the ceiling',()=>{
  for (const [id,m] of [[B.torch,1],[B.ladder,2]]) {
    const w=site()
    w.set(4,1,4,B.stone)
    expect(place(w,p,south(),id,0,false)).toBe(true)
    expect(w.meta(4,1,5)).toBe(m)
    w.tick(0)
    expect(w.get(4,1,5)).toBe(id)
    destroy(w,south())
    w.tick(0)
    expect(w.get(4,1,5)).toBe(0)
    w.set(4,2,4,B.stone)
    expect(place(w,p,{...top(2),face:2,normal:{x:0,y:-1,z:0}},id,0,false)).toBe(false)
  }
})
it('merges slabs, flips stairs on high side clicks and follows yaw',()=>{
  const w=site()
  expect(place(w,p,top(),B.oak_slab,0,false)).toBe(true)
  expect(place(w,p,top(1),B.oak_slab,0,false)).toBe(true)
  expect(w.get(4,1,4)).toBe(B.oak_planks)
  expect(place(w,p,south(.75),B.stone_stairs,-Math.PI/2,false)).toBe(true)
  expect(w.meta(4,1,5)).toBe(7)
})
it('keeps bed halves paired when placed towards the west',()=>{
  const w=site()
  expect(place(w,p,top(),B.bed,-Math.PI/2,false)).toBe(true)
  expect(w.meta(3,1,4)).toBe(7)
  destroy(w,top(1,3))
  expect(w.get(4,1,4)).toBe(0)
})

function game(building=true) {
  const effects:Effect[]=[]
  const g=solo({id:'a',name:'A',updated:0,seed:42,building},p,undefined,e=>effects.push(e))
  site(g.world)
  return {g,effects}
}
it('walks at 4.32 blocks per 20 ticks and flies only in building mode',()=>{
  for (const mode of [true,false]) {
    const {g}=game(mode)
    for (let i=0;i<10;i++) g.tick({...neutral(),forward:1}) // up to speed
    const z=g.player.z
    for (let i=0;i<20;i++) g.tick({...neutral(),forward:1})
    expect(z-g.player.z).toBeCloseTo(4.32)
    const v=g.tick({...neutral(),toggleFlight:true,jump:true})
    expect(v.flying).toBe(mode)
    expect(g.player.y).toBeCloseTo(1+(mode?10.9/20:.42))
    expect(g.world.time).toBe(31)
  }
})
it('picks the looked-at block, swings and emits debris at the mined cell',()=>{
  const {g,effects}=game()
  g.world.set(4,2,4,B.diamond_ore)
  expect(g.tick({...neutral(),pick:true}).slots[0]).toBe(B.diamond_ore)
  g.tick({...neutral(),mine:true})
  expect(effects[0]).toMatchObject({kind:'break',at:{x:4,y:2,z:4}})
  expect(g.world.get(4,2,4)).toBe(0)
})
it('survival shows cracks, collects a block, then spends it on the next face',()=>{
  const {g}=game(false)
  g.world.set(4,2,4,B.dirt)
  g.world.set(4,2,3,B.stone)
  const controls={...neutral(),mine:true}
  g.tick(neutral())
  expect(g.tick(controls).cracks).toBeCloseTo(1/15)
  for (let i=1;i<15;i++) g.tick(controls)
  expect(g.entities.all[0].s.id).toBe(B.dirt)
  g.player.z=5.6
  for (let i=0;i<35;i++) g.tick(neutral())
  g.player.z=7.5
  expect(g.state.slots[0]).toBe(B.dirt)
  expect(g.state.counts[0]).toBe(1)
  g.tick(neutral())
  g.tick({...neutral(),place:true})
  expect(g.world.get(4,2,4)).toBe(B.dirt)
  expect(g.state.slots[0]).toBe(0)
})
it('does not mine bedrock by hand in survival',()=>{
  const {g}=game(false)
  g.world.set(4,2,4,B.bedrock)
  expect(g.tick({...neutral(),mine:true}).cracks).toBe(0)
  expect(g.world.get(4,2,4)).toBe(B.bedrock)
})
