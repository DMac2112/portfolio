import { expect, it } from 'vitest'
import { B } from './core/blocks'
import { Chunk, index, key, SEA } from './core/chunk'
import { findSpawn, generateChunk, terrain } from './core/gen'
import { stack } from './core/items'
import { body, move } from './core/physics'
import { villagesNear } from './core/village'
import { rampart, wallFor } from './core/wall'
import { World } from './core/world'
import { solo } from './solo.test-helper'
import { neutral } from './game'
import { Stream } from './stream'
import { wildlife } from './wildlife'

const info={id:'wall',name:'Home',seed:42,building:true,updated:1,version:2}
const spawn={x:8,y:70,z:8}
const small={x0:0,z0:0,x1:1,z1:1}

it('chooses a fixed 32-square with the fewest villages touching it for 20 starts',()=>{
  for (let seed=1;seed<=20;seed++) {
    const p=findSpawn(seed),x=Math.floor(p.x/16)-16,z=Math.floor(p.z/16)-16
    const wall=wallFor(seed,p)
    expect(wallFor(seed,p)).toEqual(wall)
    expect([wall.x1-wall.x0,wall.z1-wall.z0]).toEqual([32,32])
    expect(Math.max(Math.abs(wall.x0-x),Math.abs(wall.z0-z))).toBeLessThanOrEqual(4)
    const villages=villagesNear(seed,p.x,p.z,600)
    function cuts(a:number,b:number) {
      const l=a*16,r=l+512,t=b*16,u=t+512
      return villages.filter(v=>{
        const within=v.minX>l && v.maxX<r-1 && v.minZ>t && v.maxZ<u-1
        const beyond=v.minX>=r+6 || v.maxX<l-6 || v.minZ>=u+6 || v.maxZ<t-6
        return !within && !beyond
      }).length
    }
    const scores=[]
    for (let a=x-4;a<=x+4;a++) for (let b=z-4;b<=z+4;b++) scores.push(cuts(a,b))
    expect(cuts(wall.x0,wall.z0)).toBe(Math.min(...scores))
  }
})

it('expands old worlds once for edits, player, spawn, pets and tossed items',()=>{
  const old=solo({...info,id:'',building:false},spawn)
  expect(old.world.wall).toBeUndefined()
  old.player.x=-1600.5
  old.data.spawn={...spawn,z:-800}

  old.entities.drop(stack(B.bricks),{...spawn,x:1280})
  const saved=old.game.snapshot()
  saved.world.creatures={creatures:[{...spawn,tame:true,z:960}]} as never
  const g=solo({...info,building:false},spawn,saved,undefined,['70,-90'])
  expect(g.info.wall).toEqual({x0:-103,z0:-92,x1:83,z1:63})
  const resume=solo({...g.info},spawn,g.game.snapshot(),undefined,['82,62'])
  expect(resume.world.wall).toEqual(g.info.wall)
  expect(solo({...g.info,open:true},spawn).world.wall).toBeUndefined()
})

it('builds solid stone from bedrock through every course, with no gaps at the turns',()=>{
  const w={x0:-16,z0:-16,x1:16,z1:16},stone=[B.stone_bricks,B.cobblestone,B.mossy_cobblestone,B.lamp]
  const tops:number[]=[]
  for (let side=0;side<4;side++) for (let j=0;j<32;j++) {
    const dx=[1,0,-1,0][side],dz=[0,1,0,-1][side]
    const x=[-256,256,255,-257][side]+16*j*dx,z=[-257,-256,256,255][side]+16*j*dz
    const c=new Chunk(x>>4,z>>4)
    rampart(42,w,c)
    const at=(t:number,d:number,y:number)=>c.ids[index(x+dx*t+dz*d,y,z+dz*t-dx*d)]
    let top=0
    while (at(7,1,top+1)) top++
    tops.push(top)
    expect(top).toBeGreaterThanOrEqual(SEA+9)
    expect(top).toBeLessThanOrEqual(122)
    expect(at(8,0,top-3)).toBe(B.lamp)
    expect(stone).toContain(at(8,0,top+1))
    for (let t=0;t<16;t++) {
      if (top<Math.min(122,terrain(42,x+dx*t,z+dz*t).height+9)) throw Error('low stretch')
      for (let d=0;d<3;d++) for (let y=0;y<=top;y++)
        if (!stone.includes(at(t,d,y))) throw Error('gap at '+[side,j,t,d,y])
    }
    if (j && j%4===0) expect(stone).toContain(at(0,4,top+4))
  }
  expect(tops.every((h,i)=>Math.abs(h-tops[(i+1)%tops.length])<=6)).toBe(true)
  for (const x of [-257,256]) for (const z of [-257,256]) {
    const c=new Chunk(x>>4,z>>4)
    rampart(42,w,c)
    for (let u=0;u<5;u++) for (let v=0;v<5;v++) for (let y=0;y<=SEA+13;y++)
      if (!stone.includes(c.ids[index(x+Math.sign(x)*u,y,z+Math.sign(z)*v)])) throw Error('corner gap')
  }
})

it('preserves inside terrain and freezes outside water, sand, explosions and saves',()=>{
  const w=new World(42,generateChunk,2,small),plain=generateChunk(42,0,0,2)
  const c=w.load(0,0),outside=new Chunk(1,0)
  expect(c.ids.every((id,i)=>id===plain.ids[i] && c.meta[i]===plain.meta[i])).toBe(true)
  outside.ids[index(21,122,1)]=B.sand
  outside.ids[index(22,122,1)]=B.water
  w.attach(outside)
  const before=outside.ids.slice()
  expect(w.set(16,60,8,0)).toBe(false)
  expect(w.set(20,125,8,B.stone)).toBe(false)
  w.set(15,124,8,B.stone)
  w.set(15,125,8,B.water)
  w.set(15,125,9,B.sand)
  w.explode(18,65,8)
  for (let t=0;t<20;t++) w.tick()
  expect(w.get(14,125,8)).toBe(B.water)
  expect(w.get(15,125,9)).not.toBe(B.sand)
  expect(outside.ids.every((id,i)=>id===before[i])).toBe(true)
  expect(outside.modified).toBe(false)
  const stream=new Stream(w,[],new Map(),()=>{},()=>{})
  stream.enable(false)
  expect([...stream.save().keys()]).toEqual(['0,0'])
  stream.focus([{x:0,z:0,radius:0,local:true}])
  expect([...stream.save().keys()]).toEqual(['0,0'])
})

it('clips all sides and corners above the towers and slides along the face',()=>{
  const w=new World(42,generateChunk,2,small)
  w.attach(new Chunk(0,0))
  for (const x of [-1,0,1]) for (const z of [-1,0,1]) {
    const p=body({...spawn,y:150})
    move(w,p,{x:x*40,z:z*40,y:0})
    expect(p.x).toBeCloseTo(8+7.7*x)
    expect(p.z).toBeCloseTo(8+7.7*z)
    const next=move(w,p,{x,z,y:0})
    expect([next.x,next.z]).toEqual([0,0])
  }
  const p=body({x:.3,y:130,z:1})
  move(w,p,{x:-1,z:1,y:0})
  expect(p.z).toBe(2)
})

it('notices first contact once, blocks mining and stops flight above the wall',()=>{
  const g=solo({...info,wall:small},{x:8,y:65,z:.35})
  g.world.attach(new Chunk(0,0))
  g.world.attach(new Chunk(0,-1))
  let v=g.view()
  for (let i=0;i<3;i++) v=g.tick({...neutral(),forward:1,mine:true})
  expect(v.notice).toBe('The wall keeps this world safe in here. To go on, press Esc and keep the world as a file.')
  expect(v.cracks).toBe(0)
  expect(v.hit).toBeNull()
  g.game.breakBlock({x:8,y:65,z:-1},0)
  expect(g.entities.all).toHaveLength(0)
  g.player.y=135
  g.state.flying=true
  for (let i=0;i<50;i++) g.tick({...neutral(),forward:1,right:1})
  expect(g.player.z).toBeCloseTo(.3)
  expect(g.player.x).toBeCloseTo(15.7)
  expect(g.view().notice).toBeUndefined()
})

it('keeps mobs, arrows, orbs and thrown items inside even above the masonry',()=>{
  const g=solo({...info,wall:small,building:false},spawn)
  g.world.attach(new Chunk(0,0))
  g.world.attach(new Chunk(1,0))
  const animals=wildlife(g.game,3,{creatures:[]})
  const at={...spawn,x:15.95,y:140}
  expect(animals.spawn!('shambler',{...at,x:17})).toBe(false)
  expect(animals.spawn!('shambler',at)).toBe(true)
  animals.hit(animals.views()[0].id,1,spawn)
  animals.tick(false)
  expect(animals.views()[0].x).toBeLessThanOrEqual(15.7)
  g.entities.drop(stack(B.bricks),at,{x:1,y:0,z:0})
  g.spawnXp(3,at)
  g.shoot(at,{x:2,y:0,z:0})
  for (const e of g.entities.all) e.v.x=2
  g.entities.tick()
  expect(g.entities.all.length).toBeGreaterThanOrEqual(3)
  for (const {p} of g.entities.all) expect(p.x+p.width/2).toBeLessThanOrEqual(16)
})

it.each([true,false])('opens nearest first and restores plain editable terrain with active=%s',async active=>{
  const order:string[]=[]
  const w=new World(42,(seed,x,z,v)=>{ order.push(key(x,z)); return generateChunk(seed,x,z,v) },2,small)
  for (const x of [0,2,1]) w.load(x,0)
  order.length=0
  let done:()=>void
  const opened=new Promise<void>(resolve=>{ done=resolve })
  let bursts=0
  const stream=new Stream(w,[],new Map(),r=>{
    if (r.type==='effect' && r.effect.kind==='break') bursts++
    if (r.type==='opened') done()
  },()=>{})
  stream.enable(active)
  stream.focus([{x:8,z:8,radius:2,local:true}])
  stream.open(spawn)
  await opened
  stream.enable(false)
  expect(bursts).toBe(1)
  expect(order).toEqual(['1,0','2,0'])
  for (const x of [1,2]) {
    const c=w.load(x,0),plain=generateChunk(42,x,0,2)
    expect(c.ids.every((id,i)=>id===plain.ids[i] && c.meta[i]===plain.meta[i])).toBe(true)
    expect(c.dirty).toBe(false)
  }
  expect(w.set(16,126,8,B.bricks)).toBe(true)
  expect(stream.save().has('1,0')).toBe(true)
})
