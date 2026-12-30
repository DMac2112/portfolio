import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { B } from './core/blocks'
import { Chunk, index } from './core/chunk'
import { I, ITEMS, stack } from './core/items'
import { precipitationAt } from './core/weather'
import { catchOf, FLOAT } from './entities'
import { neutral, type Controls, type Effect } from './game'
import { buildLine, LINE, LINE_FLOATS, rodTip } from './render/creatures'
import { solo } from './solo.test-helper'

const EAST=Math.PI/2,WEST=-Math.PI/2

/** Stone floor up to y 4, a pool of water at y 4 east of x 8, the player at x 4.5 with a rod. */
function lake(seed=19) {
  const effects:Effect[]=[]
  const g=solo({id:'f',seed,name:'Lake',building:false,updated:0},{x:4.5,y:5,z:8.5},undefined,e=>effects.push(e))
  for (let cx=-1;cx<=2;cx++) for (let cz=-1;cz<=1;cz++) {
    const c=new Chunk(cx,cz)
    c.ids.fill(B.stone,0,256*5)
    if (cx===0) for (let x=8;x<16;x++) for (let z=0;z<16;z++) c.ids[index(x,4,z)]=B.water
    if (cx===1) for (let x=0;x<16;x++) for (let z=0;z<16;z++) c.ids[index(x,4,z)]=B.water
    g.world.attach(c)
  }
  g.data.bag.pack[0]=stack(I.fishing_rod)
  const game=g.game
  const ctl=(c:Partial<Controls>={}):Controls=>({...neutral(),selected:0,yaw:EAST,pitch:-.3,...c})
  const tick=(c:Partial<Controls>={})=>g.tick(ctl(c))
  /** One press and let go, then wait out the use delay. */
  const press=(c:Partial<Controls>={})=>{ tick({...c,place:true}); for (let i=0;i<8;i++) tick(c) }
  const float=()=>game.entities.floats.get('guest')
  const drops=()=>game.entities.all.filter(e=>e.kind==='item')
  const cast=(c:Partial<Controls>={})=>{ press(c); for (let i=0;i<60 && float()?.state==='fly';i++) tick(c) }
  return {g,game,effects,tick,press,float,drops,cast,ctl}
}
beforeEach(()=>{ vi.spyOn(Math,'random').mockReturnValue(.3) })
afterEach(()=>{ vi.restoreAllMocks() })

describe('the catch table',()=>{
  const seq=(...n:number[])=>{ let i=0; return ()=>n[i++] }
  it('is 55% silverfin, 25% mudgill, 15% junk, 5% good',()=>{
    expect(catchOf(seq(0)).id).toBe(I.silverfin)
    expect(catchOf(seq(.549)).id).toBe(I.silverfin)
    expect(catchOf(seq(.55)).id).toBe(I.mudgill)
    expect(catchOf(seq(.799)).id).toBe(I.mudgill)
    const junk=[I.stick,I.bone,I.string,I.leather,I.bowl]
    expect([0,.2,.4,.6,.8].map(k=>catchOf(seq(.8,k)).id)).toEqual(junk)
    expect([0,.25,.5,.75].map(k=>catchOf(seq(.95,k)).id)[0]).toBe(I.iron_ingot)
    expect(catchOf(seq(.95,.25)).id).toBe(I.golden_apple)
    expect(catchOf(seq(.95,.75)).id).toBe(I.diamond)
    const bow=catchOf(seq(.95,.5,.5))
    expect(bow.id).toBe(I.bow)
    expect(bow.wear).toBeGreaterThan(0)
    expect(bow.wear).toBeLessThan(ITEMS[I.bow].uses)
  })
  it('keeps the shares over many throws',()=>{
    let s=1
    const r=()=>(s=(s*16807)%2147483647)/2147483647,n={fish:0,mud:0,rest:0}
    for (let i=0;i<20000;i++) { const id=catchOf(r).id; if (id===I.silverfin) n.fish++; else if (id===I.mudgill) n.mud++; else n.rest++ }
    expect(n.fish/20000).toBeCloseTo(.55,1)
    expect(n.mud/20000).toBeCloseTo(.25,1)
    expect(n.rest/20000).toBeCloseTo(.2,1)
  })
})

describe('one round of fishing',()=>{
  it('throws a float that lands on the water, splashes and bobs',()=>{
    const t=lake()
    t.tick({place:true})
    expect(t.float()?.state).toBe('fly')
    for (let i=0;i<60 && t.float()?.state==='fly';i++) t.tick()
    const f=t.float()!
    expect(f.state).toBe('water')
    expect(t.game.world.get(Math.floor(f.p.x),Math.floor(f.p.y-.05),Math.floor(f.p.z))).toBe(B.water)
    expect(f.wait).toBeGreaterThanOrEqual(FLOAT.wait[0])
    expect(f.wait).toBeLessThanOrEqual(FLOAT.wait[1])
    expect(t.effects.some(e=>e.kind==='splash')).toBe(true)
    const y=f.p.y
    for (let i=0;i<10;i++) t.tick()
    expect(t.float()!.p.y).toBe(y)
    const sprite=t.g.view().sprites!.find(s=>s.kind==='float')!
    expect(sprite).toMatchObject({kind:'float',of:-1,x:f.p.x,y,z:f.p.z})
  })
  it('lies still on the ground and wears the rod when pulled in',()=>{
    const t=lake()
    t.cast({yaw:WEST})
    const f=t.float()!
    expect(f.state).toBe('ground')
    const at={...f.p}
    for (let i=0;i<200;i++) t.tick({yaw:WEST})
    expect(t.float()!.p).toEqual(at)
    expect(t.float()!.bite).toBe(0)
    t.press({yaw:WEST})
    expect(t.float()).toBeUndefined()
    expect(t.g.data.bag.pack[0].wear).toBe(1)
    expect(t.drops()).toHaveLength(0)
  })
  it('does not throw and pull in again while the button is held',()=>{
    const t=lake()
    for (let i=0;i<40;i++) t.tick({place:true})
    expect(t.float()).toBeDefined()
    t.tick()
    for (let i=0;i<10;i++) t.tick()
    t.tick({place:true})
    expect(t.float()).toBeUndefined()
  })
  it('bites after the wait: the float dips with a splash everyone near hears',()=>{
    const t=lake()
    t.cast()
    const f=t.float()!
    f.wait=3
    t.effects.length=0
    for (let i=0;i<2;i++) t.tick()
    expect(f.bite).toBe(0)
    t.tick()
    expect(f.bite).toBe(FLOAT.window)
    const bite=t.effects.filter(e=>e.kind==='splash')
    expect(bite).toHaveLength(1)
    expect(bite[0].at).toBeDefined()
    expect(t.g.view().sprites!.find(s=>s.kind==='float')!.y).toBeCloseTo(f.p.y-FLOAT.dip)
  })
  it('lands the catch in time: it flies to the player, experience, rod wears, goal',()=>{
    const t=lake()
    t.cast()
    const f=t.float()!
    f.wait=1
    for (let i=0;i<5;i++) t.tick()
    expect(f.bite).toBeGreaterThan(0)
    const at={...f.p}
    t.tick({place:true})
    expect(t.float()).toBeUndefined()
    const fish=t.drops().find(e=>e.s.id===I.silverfin)!
    expect(fish).toBeDefined()
    const toPlayer={x:t.g.player.x-at.x,z:t.g.player.z-at.z}
    expect(fish.v.x*toPlayer.x+fish.v.z*toPlayer.z).toBeGreaterThan(0)
    expect(fish.v.y).toBeGreaterThan(0)
    const orbs=t.game.entities.all.filter(e=>e.kind==='orb')
    const xp=orbs.reduce((n,e)=>n+(e.xp??0),0)
    expect(xp).toBeGreaterThanOrEqual(1)
    expect(xp).toBeLessThanOrEqual(3)
    expect(t.g.data.bag.pack[0].wear).toBe(1)
    expect(t.g.milestones!.has('bite')).toBe(true)
    for (let i=0;i<80;i++) t.tick()
    expect(t.g.data.bag.pack.some(s=>s.id===I.silverfin)).toBe(true)
  })
  it('a junk or good catch is not a fish and does not give the goal',()=>{
    const t=lake()
    t.cast()
    t.float()!.wait=1
    for (let i=0;i<5;i++) t.tick()
    ;(Math.random as unknown as ReturnType<typeof vi.fn>).mockReturnValue(.85)
    t.tick({place:true})
    expect(t.drops().some(e=>e.s.id===I.stick||e.s.id===I.bone||e.s.id===I.string||e.s.id===I.leather||e.s.id===I.bowl)).toBe(true)
    expect(t.g.milestones!.has('bite')).toBe(false)
  })
  it('too early: nothing, the float comes back',()=>{
    const t=lake()
    t.cast()
    expect(t.float()!.bite).toBe(0)
    t.press()
    expect(t.float()).toBeUndefined()
    expect(t.drops()).toHaveLength(0)
    expect(t.g.data.bag.pack[0].wear).toBe(0)
    expect(t.g.milestones!.has('bite')).toBe(false)
  })
  it('too late: the bite passes, nothing is caught, and it waits again',()=>{
    const t=lake()
    t.cast()
    const f=t.float()!
    f.wait=1
    for (let i=0;i<FLOAT.window+5;i++) t.tick()
    expect(f.bite).toBe(0)
    expect(f.wait).toBeGreaterThan(FLOAT.window)
    t.press()
    expect(t.float()).toBeUndefined()
    expect(t.drops()).toHaveLength(0)
    expect(t.g.data.bag.pack[0].wear).toBe(0)
  })
  it('wears the rod out',()=>{
    const t=lake()
    t.g.data.bag.pack[0]=stack(I.fishing_rod,1,ITEMS[I.fishing_rod].uses-1)
    t.cast()
    t.float()!.wait=1
    for (let i=0;i<5;i++) t.tick()
    t.tick({place:true})
    expect(t.g.data.bag.pack[0].id).toBe(0)
    expect(t.drops().some(e=>e.s.id===I.silverfin)).toBe(true)
  })
})

describe('every way a float comes in by itself',()=>{
  function bobbing() { const t=lake(); t.cast(); expect(t.float()?.state).toBe('water'); return t }
  it('the held item changes',()=>{
    const t=bobbing()
    t.g.data.bag.pack[0]=stack(I.stick)
    t.tick()
    expect(t.float()).toBeUndefined()
  })
  it('the slot changes',()=>{
    const t=bobbing()
    t.tick({selected:1})
    expect(t.float()).toBeUndefined()
    t.tick({selected:0})
    expect(t.float()).toBeUndefined()
  })
  it('the player is more than 32 blocks away',()=>{
    const t=bobbing()
    t.float()!.p.x=t.g.player.x+FLOAT.reach-1
    t.tick()
    expect(t.float()).toBeDefined()
    t.float()!.p.x=t.g.player.x+FLOAT.reach+2
    t.tick()
    expect(t.float()).toBeUndefined()
  })
  it('the player falls asleep',()=>{
    const t=bobbing()
    t.g.data.body.sleep=40
    t.tick()
    expect(t.float()).toBeUndefined()
  })
  it('the player dies',()=>{
    const t=bobbing()
    t.g.data.body.death='You were caught out.'
    t.game.entities.tick()
    expect(t.float()).toBeUndefined()
  })
  it('the player leaves',()=>{
    const t=bobbing()
    t.game.leave('guest')
    expect(t.game.entities.floats.size).toBe(0)
  })
  it('none of them lands a catch or wears the rod',()=>{
    const t=bobbing()
    t.float()!.bite=10
    t.tick({selected:1})
    expect(t.float()).toBeUndefined()
    expect(t.drops()).toHaveLength(0)
    expect(t.g.data.bag.pack[0].wear).toBe(0)
  })
})

describe('rain',()=>{
  /** A seed whose weather at the lake is rain, not snow or dry. */
  function wet() {
    for (let seed=1;seed<400;seed++) {
      const t=lake(seed)
      t.cast()
      const p=t.float()!.p
      if (precipitationAt(seed,p.x,p.z,p.y)==='rain') return seed
    }
    throw Error('no rainy seed')
  }
  function ticksToBite(raining:boolean,seed:number) {
    const t=lake(seed)
    t.cast()
    const f=t.float()!
    f.wait=300
    let n=0
    while (!f.bite && n<1000) {
      Object.assign(t.game.weather,{active:raining,strength:raining?1:0,timer:1e6})
      t.tick(); n++
    }
    return n
  }
  it('brings the bite sooner',()=>{
    const seed=wet()
    const dry=ticksToBite(false,seed),rain=ticksToBite(true,seed)
    expect(dry).toBe(300)
    expect(rain).toBeLessThanOrEqual(Math.ceil(300*FLOAT.rain)+1)
    expect(rain).toBeGreaterThanOrEqual(Math.floor(300*FLOAT.rain)-1)
  })
})

describe('the line',()=>{
  it('is built from the rod tip to the float in one small buffer, nothing for no float',()=>{
    const out=new Float32Array(LINE_FLOATS)
    expect(LINE_FLOATS).toBe(LINE.maxLines*LINE.segments*18)
    const end=buildLine(out,0,{x:0,y:2,z:0},{x:10,y:1,z:0},{x:0,y:2,z:5})
    expect(end).toBe(LINE.segments*18)
    expect(Array.from(out.slice(0,3))[0]).toBeCloseTo(0,1)
    // last vertex is at the float, a half width to the side
    expect(out[end-3]).toBeCloseTo(10,1)
    for (let i=0;i<end;i+=3) expect(Math.abs(out[i+1]-1.5)).toBeLessThan(1.1)
    // ribbon width is the constant
    expect(Math.hypot(out[0]-out[3],out[1]-out[4],out[2]-out[5])).toBeCloseTo(LINE.width,3)
    const full=buildLine(out,out.length-10,{x:0,y:0,z:0},{x:1,y:0,z:0},{x:0,y:0,z:5})
    expect(full).toBe(out.length-10)
  })
  it('has a rod tip for a body, and sprites only while a float exists',()=>{
    const t=lake()
    expect(t.g.view().sprites?.some(s=>s.kind==='float')).toBeFalsy()
    const body={...t.g.other().body,x:5,y:5,z:5}
    const tip=rodTip(body)
    expect(Math.hypot(tip.x-5,tip.z-5)).toBeGreaterThan(.2)
    expect(tip.y).toBeGreaterThan(5)
    expect(t.game.entities.floatSprites(t.g.player,'guest',()=>0)).toEqual([])
    t.cast()
    expect(t.game.entities.floatSprites(t.g.player,'guest',()=>0)).toHaveLength(1)
    expect(t.game.entities.floatSprites({x:500,y:5,z:5},'guest',()=>0)).toEqual([])
    expect(t.game.entities.floatSprites(t.g.player,'other',()=>-1234)[0].of).toBe(-1234)
  })
})

it.each(['drained','covered','unloaded','lava'])('cannot reel a bite from a %s pool', change=>{
  const t=lake()
  t.cast()
  const f=t.float()!, x=Math.floor(f.p.x), z=Math.floor(f.p.z)
  f.bite=10
  if (change==='unloaded') t.g.world.unload(x>>4,z>>4)
  else if (change==='covered') t.g.world.set(x,5,z,B.stone)
  else t.g.world.set(x,4,z,change==='lava'?B.lava:0)
  t.game.entities.pull(t.g,t.g.data.bag.pack[0])
  expect(t.drops()).toHaveLength(0)
  expect(t.g.data.bag.pack[0].wear).toBe(0)
})

it('clears a bite when its water drains and the float falls',()=>{
  const t=lake()
  t.cast()
  const f=t.float()!
  f.bite=10
  t.g.world.set(Math.floor(f.p.x),4,Math.floor(f.p.z),0)
  t.game.entities.tick()
  expect(f.bite).toBe(0)
})

it.each(['lava','waterfall','unloaded'])('ends the cast on entering %s', hazard=>{
  const t=lake()
  t.game.entities.cast(t.g)
  const f=t.float()!
  Object.assign(f.p,{x:10.5,y:5.1,z:8.5})
  Object.assign(f.v,{x:0,y:-.4,z:0})
  if (hazard==='unloaded') t.g.world.unload(0,0)
  else if (hazard==='lava') t.g.world.set(10,4,8,B.lava)
  else {
    t.g.world.set(10,4,8,B.water,8)
    t.g.world.set(10,5,8,B.water,8)
  }
  t.game.entities.tick()
  expect(t.float()).toBeUndefined()
})

it('keeps simultaneous catches separate until both anglers can collect them',()=>{
  const t=lake(), other=t.game.join('other','Other')
  for (const p of [t.g,other]) {
    t.game.entities.drop(stack(I.silverfin),{x:4.5,y:5.7,z:8.5},{x:0,y:0,z:0},10,p.id)
    const drops=t.drops()
    drops[drops.length-1].age=9
  }
  t.game.entities.tick()
  for (const p of [t.g,other]) expect(p.data.bag.pack.find(s=>s.id===I.silverfin)?.count).toBe(1)
})

it('a dead angler cannot collect an incoming catch',()=>{
  const t=lake()
  t.g.data.body.death='You fell.'
  t.game.entities.drop(stack(I.silverfin),t.g.player,undefined,0,t.g.id)
  t.game.entities.tick()
  expect(t.drops()).toHaveLength(1)
})
