import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { B, SOLID } from '../core/blocks'
import { Chunk } from '../core/chunk'
import { findSpawn } from '../core/gen'
import { random } from '../core/noise'
import { raycast } from '../core/ray'
import { direction, Game, neutral } from '../game'
import type { Person } from '../person'
import { arrival } from './arrival'
import { Friend } from './friend'
import { Host } from './host'
import { Pipe } from './pipe'

beforeEach(()=>{ vi.spyOn(Math,'random').mockImplementation(random(5)) })
afterEach(()=>{ vi.restoreAllMocks() })

const at=(p:Person,x:number,y:number,z:number,yaw=0)=>{ Object.assign(p.player,{x,y,z}); p.state.yaw=yaw }
function flat(building=false,open=true) {
  const g=new Game({id:open?'':'walled',name:'t',seed:782,building,updated:0},{x:8.5,y:5,z:8.5})
  for (let cx=-1;cx<=1;cx++) for (let cz=-1;cz<=1;cz++) {
    const c=new Chunk(cx,cz); c.ids.fill(B.stone,0,256*5); g.world.attach(c)
  }
  return {g,host:g.join('a','Dom')}
}
/** How far the friend is from the first player, and whether each of the two has the other in the middle of the picture. */
function meeting(g:Game,host:Person,friend:Person) {
  const a=host.eye(),b=friend.eye(),d={x:a.x-b.x,y:a.y-b.y,z:a.z-b.z},far=Math.hypot(d.x,d.y,d.z)
  const look=direction(friend.state.yaw,friend.state.pitch),mine=direction(host.state.yaw,0)
  return {far,sees:(look.x*d.x+look.y*d.y+look.z*d.z)/far,seen:-(mine.x*d.x+mine.z*d.z)/Math.hypot(d.x,d.z),
    clear:far<.01 || !raycast(g.world,b,d,far,false,true)}
}
const enter=(g:Game,host:Person)=>g.join('f','Ann',arrival(g,'Ann',host),true)

it.each([0,1,2.2,-2.6])('stands in front of the first player, face to face (looking %f)',yaw=>{
  const {g,host}=flat(); at(host,-3.5,5,12.5,yaw)
  const m=meeting(g,host,enter(g,host))
  expect(m.far).toBeGreaterThan(1.5); expect(m.far).toBeLessThan(3.6)
  expect(m.sees).toBeGreaterThan(.999); expect(m.seen).toBeGreaterThan(.85); expect(m.clear).toBe(true)
})
it('starts beside the first player over the line, however far they have walked, and later where they left',()=>{
  const {g,host}=flat(true); at(host,-12.5,5,-9.5,1)
  const visit=()=>{
    const line=new Pipe(),h=new Host(g,line.fromHost,{now:line.now}),f=new Friend(line.fromFriend,{now:line.now})
    line.connect(h,f); f.join('Ann'); line.advance(1000); return {h,f,line}
  }
  const one=visit(),{x,y,z}=one.f.person!.player
  expect(Math.hypot(x+12.5,z+9.5)).toBeLessThan(3.6); expect(y).toBe(5)
  expect(one.f.person!.state.yaw).toBeCloseTo(one.h.person!.state.yaw); expect(one.f.person!.data.spawn).toEqual(g.spawn)
  one.f.bye(); one.line.advance(1000); expect(g.people.size).toBe(1)
  at(host,20.5,5,20.5)
  const two=visit(); expect(two.f.person!.player).toMatchObject({x,y,z})
})
it('avoids a wall in front, water, lava and a cactus',()=>{
  const {g,host}=flat(); at(host,8.5,5,8.5)
  for (let x=0;x<16;x++) for (let y=5;y<9;y++) g.world.set(x,y,7,B.stone)
  for (let z=8;z<16;z++) for (let x=9;x<16;x++) g.world.set(x,5,z,z%3?B.lava:B.cactus)
  for (let z=9;z<16;z++) for (let x=0;x<9;x++) g.world.set(x,5,z,B.water)
  const m=enter(g,host)
  expect([m.player.y,m.player.z]).toEqual([5,8.5]); expect(m.player.x).toBeLessThan(8); expect(meeting(g,host,m).clear).toBe(true)
})
it('shares the place in a deep hole of one block, and on top of a pillar',()=>{
  const {g,host}=flat(); at(host,8.5,1,8.5)
  for (let y=1;y<5;y++) g.world.set(8,y,8,0)
  expect(enter(g,host).player).toMatchObject({x:8.5,y:1,z:8.5}); g.leave('f')
  for (let y=5;y<30;y++) g.world.set(4,y,4,B.stone)
  at(host,4.5,30,4.5); expect(arrival(g,'Bea',host)!.position).toEqual({x:4.5,y:30,z:4.5})
})
it('flies beside somebody who flies high up, and stands below somebody who flies low',()=>{
  const {g,host}=flat(true); at(host,8.5,60.3,8.5); host.state.flying=true
  const high=enter(g,host); expect(high.state.flying).toBe(true); expect(high.player.y).toBe(60.3); expect(meeting(g,host,high).sees).toBeGreaterThan(.999)
  g.leave('f'); at(host,8.5,6.4,8.5)
  const low=arrival(g,'Bea',host)!; expect(low.flying).toBe(false); expect(low.position.y).toBe(5)
})
it('stays inside the wall around the world',()=>{
  const {g,host}=flat(false,false),wall=g.world.wall!; g.world.load(wall.x0,0)
  const x=wall.x0*16+.3,z=8.5; at(host,x,g.world.height(Math.floor(x),8),z,-Math.PI/2)
  expect(arrival(g,'Ann',host)!.position.x).toBeGreaterThanOrEqual(wall.x0*16+.3)
})
it('goes to the start of the world while the first player is dead, falling or crouching under a slab',()=>{
  const {g,host}=flat(); at(host,8.5,1,8.5); for (let y=1;y<5;y++) g.world.set(8,y,8,0)
  host.player.height=1.5; expect(arrival(g,'Ann',host)).toBeUndefined()
  host.player.height=1.8; host.player.fall=12; expect(arrival(g,'Ann',host)).toBeUndefined()
  host.player.fall=0; host.hurt(100,'test'); expect(arrival(g,'Ann',host)).toBeUndefined()
})
it.each([7,1234,99001])('on real land nobody arrives in a block, in danger or out of sight (seed %i)',seed=>{
  const start=findSpawn(seed),rng=random(seed),shared={top:0,cave:0},tried={top:0,cave:0}
  for (let n=0;n<16;n++) {
    const g=new Game({id:'',name:'t',seed,version:2,building:false,updated:0},start)
    const cx=Math.floor(rng()*60)-30,cz=Math.floor(rng()*60)-30
    for (let i=-1;i<=1;i++) for (let j=-1;j<=1;j++) g.world.load(cx+i,cz+j)
    const host=g.join('a','Dom'),w=g.world
    for (let k=0;k<12;k++) {
      const x=cx*16+Math.floor(rng()*16),z=cz*16+Math.floor(rng()*16),kind=k%2?'cave' as const:'top' as const
      let y=w.height(x,z)
      if (kind==='cave') { y-=6; while (y>2 && !(SOLID[w.get(x,y-1,z)] && !w.get(x,y,z) && !w.get(x,y+1,z))) y-- }
      if (y<3 || w.get(x,y,z) || w.get(x,y+1,z) || !SOLID[w.get(x,y-1,z)]) continue
      // Off the middle, so that no line of sight runs exactly through the corner of a block.
      at(host,x+.32+rng()*.36,y,z+.32+rng()*.36,rng()*6.28-3.14)
      for (let t=0;t<9;t++) g.tick({a:{...neutral(),yaw:host.state.yaw}}) // settles on snow, paths and slabs
      const p=enter(g,host),m=meeting(g,host,p),{x:px,y:py,z:pz}=p.player,health=p.data.body.health
      tried[kind]++; if (m.far<.01) shared[kind]++; else { expect(m.sees).toBeGreaterThan(.99); expect(m.clear).toBe(true) }
      expect(m.far).toBeLessThan(6)
      for (let t=0;t<30;t++) g.tick({f:{...neutral(),yaw:p.state.yaw}})
      expect([p.player.x,p.player.z,p.data.body.health]).toEqual([px,pz,health]); expect(Math.abs(p.player.y-py)).toBeLessThan(.13)
      g.leave('f'); g.characters={}
    }
  }
  console.log(seed,JSON.stringify({tried,shared}))
  expect(tried.top).toBeGreaterThan(20); expect(shared.top/tried.top).toBeLessThan(.1)
},30000)
