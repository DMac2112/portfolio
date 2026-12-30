import { expect, it } from 'vitest'
import { B, FACING } from './core/blocks'
import { Chunk } from './core/chunk'
import { body, physicsTick } from './core/physics'
import { DX, DY, DZ, scheduled } from './core/simulation'
import { place } from './building'
import { FENCE_ICONS, Hand, paintFenceIcon } from './render/hand'
import { solo } from './solo.test-helper'
import { wildlife } from './wildlife'

function setup() {
  const g=solo({id:'',seed:42,name:'Fit',building:true,updated:0},{x:12,y:5,z:12})
  const c=new Chunk(0,0)
  c.ids.fill(B.stone,0,256*5)
  g.world.attach(c)
  return g
}
function hit(y=5,face=3,x=8,z=8) {
  return {x,y,z,face,normal:{x:DX[face],y:DY[face],z:DZ[face]},distance:2,point:{x,y:y+.5,z}}
}

it('climbs through the open hatch, walks out and returns on every wall and hinge',()=>{
  const {world:w}=setup()
  for (const [m,d] of FACING.entries()) {
    const x=DX[d],z=DZ[d]
    for (let y=5;y<=8;y++) {
      w.set(8-x,y,8-z,B.stone)
      w.set(8,y,8,y<8?B.ladder:0,m)
    }
    for (let hinge=8;hinge<16;hinge++) {
      w.set(8,8,8,B.oak_trapdoor,hinge)
      const p=body({x:8.5-.2*x,y:5,z:8.5-.2*z},.6,1.8)
      const v={x:0,y:0,z:0}
      for (let i=0;i<21;i++) physicsTick(w,p,v,true)
      expect(p.y).toBeGreaterThan(9)
      v.x=-x*.1; v.z=-z*.1
      for (let i=0;i<9;i++) physicsTick(w,p,v)
      expect(p.grounded).toBe(true)
      v.x=-v.x; v.z=-v.z
      for (let i=0;i<9;i++) physicsTick(w,p,v)
      v.x=v.z=0
      for (let i=0;i<32;i++) physicsTick(w,p,v)
      expect(p.y).toBeCloseTo(5)
      expect(p.ladder).toBe(true)
    }
    for (let y=5;y<=8;y++) w.set(8-x,y,8-z,0)
  }
})

it('requires a complete wall including both stair parts',()=>{
  const {world:w,player:p}=setup()
  for (const id of [B.ladder,B.torch]) for (const d of FACING) {
    for (const base of [B.oak_fence,B.flower_pot,B.stone_slab,B.stone_stairs]) {
      w.set(8,5,8,base,FACING.indexOf(d)^2)
      expect(place(w,p,hit(5,d),id,0,true)).toBe(false)
    }
    w.set(8,5,8,B.stone_stairs,FACING.indexOf(d))
    expect(place(w,p,hit(5,d),id,0,true)).toBe(true)
    w.set(8+DX[d],5,8+DZ[d],0)
  }
})

it('tests contact at the centre on placement and support changes',()=>{
  const {world:w,player:p}=setup()
  for (const id of [B.lantern,B.flower_pot,B.torch]) {
    w.set(8,5,8,B.stone_slab)
    expect(place(w,p,hit(),id,0,true)).toBe(false)
    w.set(8,5,8,B.oak_fence)
    expect(place(w,p,hit(),id,0,true)).toBe(true)
    w.set(8,5,8,B.stone_slab)
    scheduled(w,8,6,8)
    expect(w.get(8,6,8)).toBe(id===B.torch?id:0)
    w.set(8,6,8,0)
  }
  w.set(8,7,8,B.snow)
  expect(place(w,p,hit(7,2),B.lantern,0,true)).toBe(false)
  w.set(8,7,8,B.stone_slab)
  expect(place(w,p,hit(7,2),B.lantern,0,true)).toBe(true)
  w.set(8,7,8,B.stone_slab,4)
  scheduled(w,8,6,8)
  expect(w.get(8,6,8)).toBe(0)
})

it('replaces thin snow on direct and adjacent clicks including both bed cells',()=>{
  for (const id of [B.stone,B.oak_door,B.bed,B.water,B.lava,B.torch]) for (const h of [hit(),hit(5,1,7)]) {
    const {world:w,player:p}=setup()
    w.set(8,5,8,B.snow)
    w.set(8,5,7,B.snow)
    w.set(7,5,8,B.stone)
    expect(place(w,p,h,id,0,true)).toBe(true)
    expect(w.get(8,5,8)).toBe(id)
    if (id===B.bed) expect(w.get(8,5,7)).toBe(id)
  }
})
it('builds snow in eighths and starts a fresh layer above a full cell',()=>{
  const {world:w,player:p}=setup()
  w.set(8,5,8,B.snow)
  for (let i=1;i<=8;i++) {
    expect(place(w,p,hit(),B.snow,0,true)).toBe(true)
    expect(w.meta(8,5,8)).toBe(Math.min(7,i))
  }
  expect(w.get(8,6,8)).toBe(B.snow)
})

it('draws half-height treads in the hand',()=>{
  const hand=new Hand()
  for (const id of [B.stone_slab,B.stone_stairs]) {
    hand.held=id
    const parts:number[][]=[]
    hand.draw(1.6,(_,__,size,skin)=>{ if(skin<0) parts.push(size) })
    expect(parts).toEqual(id===B.stone_slab?[[.36,.18,.36]]:[[.36,.18,.36],[.36,.18,.18]])
  }
})
it('gives small items full-size icons and glass a continuous frame',()=>{
  for (const id of [B.glass_pane,B.lantern,B.flower_pot]) {
    expect(FENCE_ICONS).toContain(id)
    const a=paintFenceIcon(id).filter((_,i)=>i%4===3)
    expect(a.filter(v=>v>=128).length).toBeGreaterThan(110)
    if (id===B.glass_pane) for (let n=0;n<16;n++)
      for (const i of [n,240+n,n*16,n*16+15]) expect(a[i]).toBe(255)
  }
})

it('cannot swing a gate, hatch or either door half onto another person or animal',()=>{
  for (const animal of [false,true]) for (const id of [B.oak_fence_gate,B.oak_trapdoor,B.oak_door]) {
    const {world:w,player:p,game}=setup()
    const pos={x:8.5,y:5,z:id===B.oak_door?8.15:8.5}
    if (animal) {
      game.creatures=wildlife(game,3)
      expect(game.creatures.spawn?.('shambler',pos)).toBe(true)
    } else Object.assign(game.join('b','Other').player,pos)
    w.set(8,5,8,id,8)
    if (id===B.oak_door) w.set(8,6,8,id,12)
    expect(place(w,p,hit(id===B.oak_door?6:5),0,0,false)).toBe(false)
    expect(w.meta(8,5,8)).toBe(8)
  }
})

it('steps onto a slab beside a post without stepping on the post',()=>{
  const {world:w}=setup()
  w.set(7,5,8,B.stone)
  w.set(8,5,8,B.stone_slab,4)
  w.set(8,6,8,B.stone_slab)
  w.set(8,5,9,B.oak_fence)
  const p=body({x:7.6,y:6,z:8.8})
  for (let i=0;i<5;i++) physicsTick(w,p,{x:.18,y:0,z:0})
  expect(p.x).toBeCloseTo(8.5)
  expect(p.y).toBeCloseTo(6.5)
})

it('can open the hatch from the ladder even against its hinge',()=>{
  const {world:w}=setup()
  w.set(8,5,8,B.ladder)
  w.set(8,6,8,B.oak_trapdoor,4)
  const p=body({x:8.5,y:5,z:8.7})
  expect(place(w,p,hit(6,2),0,0,false)).toBe(true)
  p.y=5.5
  expect(place(w,p,hit(6,2),0,0,false)).toBe(false)
})
