import { expect, it } from 'vitest'
import { B, BLOCKS, TILE } from './blocks'
import { Chunk, index } from './chunk'
import { meshChunk } from './mesh'
import { body, move, physicsTick } from './physics'
import { raycast } from './ray'
import { boxes, carries } from './shapes'
import { World } from './world'

const zero={x:0,y:0,z:0}
function setup() {
  const w=new World(1)
  w.attach(new Chunk(0,0))
  return w
}
const unpack=(a:number)=>[a&511,(a>>>18)&4095,(a>>>9)&511]
it('packs six outward CCW faces with correct tile, corners, light, tint, shade and overlay',()=>{
  const w=setup()
  w.set(15,127,15,B.grass)
  const {solid:a}=meshChunk(w.load(0,0))
  expect(a.length).toBe(72)
  for (let i=0;i<a.length;i+=6) {
    const f=(a[i+1]>>>8)&7, p=unpack(a[i])
    const u=unpack(a[i+2]).map((v,j)=>v-p[j]), v=unpack(a[i+4]).map((v,j)=>v-p[j])
    const j=(1+(f>>1))%3, k=(j+1)%3
    expect(u[j]*v[k]-u[k]*v[j]).toBe(f&1 ? 256 : -256)
    expect((a[i+1]>>>27)&15).toBe([6,6,5,10,8,8][f])
    expect(a[i+1]>>>31).toBe(+(f!==2 && f!==3))
    if (f===3) {
      expect(a[i+1]&255).toBe(TILE.grass_top)
      expect((a[i+1]>>>25)&3).toBe(1)
      expect((a[i+1]>>>13)&63).toBe(60)
      expect(p[1]).toBe(2048)
    }
  }
  expect(new Set([a[0],a[2],a[4],a[6],a[8],a[10]].map(v=>v>>>30)).size).toBe(4)
})

it('removes hidden border faces and clips the visible half above a slab',()=>{
  const w=setup(), c=w.load(0,0)
  w.attach(new Chunk(1,0))
  w.set(15,8,3,B.stone)
  w.set(16,8,3,B.dirt)
  expect(meshChunk(c).solid.length).toBe(60)
  w.set(16,8,3,B.stone_slab)
  const a=meshChunk(c).solid
  expect(a.length).toBe(72)
  const ys=[]
  for (let i=0;i<a.length;i+=2) if (((a[i+1]>>>8)&7)===1) ys.push(unpack(a[i])[1])
  expect(Math.min(...ys)).toBe(136)
  expect(Math.max(...ys)).toBe(144)
})

it('culls coincident liquid faces and emits positive geometry for every shape',()=>{
  const w=setup(), c=w.load(0,0)
  w.set(1,1,1,B.water)
  w.set(2,1,1,B.water)
  expect(meshChunk(c).transparent.length).toBe(120)
  w.set(1,1,1,0)
  w.set(2,1,1,0)
  for (const b of BLOCKS.slice(1)) {
    const i=index(4,4,4)
    c.ids[i]=b.id
    c.meta[i]=b.id===B.water ? 7 : 0
    const mesh=meshChunk(c)
    const a=Object.values(mesh).find(a=>a.length) as Uint32Array
    expect(a.length).toBeGreaterThan(0)
    const ys=[]
    for (let j=0;j<a.length;j+=2) ys.push(unpack(a[j])[1])
    expect(Math.max(...ys),b.key).toBeGreaterThan(Math.min(...ys))
  }
})

it('varies smooth light, occlusion and triangle split with the diagonal blocker',()=>{
  const w=setup(), c=w.load(0,0)
  w.set(5,5,5,B.stone)
  function top() {
    const a=meshChunk(c).solid
    for (let i=0;i<a.length;i+=12) if ((a[i+1]&255)===TILE.stone && ((a[i+1]>>>8)&7)===3)
      return a.slice(i,i+12)
    throw Error('missing top')
  }
  w.set(4,6,6,B.dirt)
  const a=top()
  w.set(4,6,6,0)
  w.set(6,6,6,B.dirt)
  const b=top()
  expect(a[4]>>>30).not.toBe(b[4]>>>30)
  expect((a[1]>>>11)&3).toBe(1)
  expect((a[1]>>>13)&63).toBe(45)
})

it('targets actual slab, stair, open door and torch volumes with a reach limit',()=>{
  const w=setup(), eye={x:1.5,y:2.75,z:2.5}, dir={x:2,y:0,z:0}
  w.set(3,2,2,B.oak_slab)
  w.set(5,2,2,B.stone)
  expect(raycast(w,eye,dir)).toMatchObject({x:5,face:0,distance:3.5})
  expect(raycast(w,eye,dir,3)).toBeNull()
  w.set(3,2,2,B.oak_stairs,1)
  expect(raycast(w,eye,dir)).toMatchObject({x:3,face:0,distance:2})
  w.set(3,2,2,B.oak_door)
  expect(raycast(w,eye,dir)?.x).toBe(5)
  w.set(3,2,2,B.oak_door,8)
  expect(raycast(w,eye,dir)?.distance).toBe(2.3125)
  w.set(3,2,2,B.torch)
  expect(raycast(w,eye,dir)?.x).toBe(5)
  expect(raycast(w,{...eye,y:2.3},dir)?.distance).toBe(1.9375)
})

it('traverses a negative seam, handles vertical directions and optional liquid targeting',()=>{
  const w=setup()
  w.attach(new Chunk(-1,0))
  w.set(-2,1,1,B.water)
  w.set(-2,0,1,B.stone)
  const eye={x:-1.5,y:3,z:1.5}, d={...zero,y:-1}
  expect(raycast(w,eye,d)?.face).toBe(3)
  expect(raycast(w,eye,d)?.y).toBe(0)
  expect(raycast(w,eye,d,5,true)?.y).toBe(1)
  expect(raycast(w,eye,zero)).toBeNull()
  expect(raycast(w,{...eye,x:1,y:.3},{...zero,x:-1})?.face).toBe(1)
})

it('sweeps without tunnelling, steps up a half block and respects headroom',()=>{
  const w=setup(), p={x:2.5,y:1,z:2.5}, b=body(p)
  w.set(2,0,2,B.stone)
  w.set(3,1,2,B.stone_slab)
  w.set(4,1,2,B.stone)
  w.set(4,2,2,B.stone)
  move(w,b,{...zero,x:1})
  expect(b.y).toBe(1.5)
  move(w,b,{...zero,x:10})
  expect(b.x).toBeCloseTo(3.7)
  const low=body(p)
  w.set(2,3,2,B.stone)
  move(w,low,{...zero,x:1})
  expect(low.x).toBeCloseTo(2.7)
})

it('holds a sneaking body on an edge and reports a fall once',()=>{
  const w=setup()
  w.set(2,0,2,B.stone)
  const b=body({x:2.5,y:7,z:2.5})
  move(w,b,{...zero,y:-2})
  expect(move(w,b,{...zero,y:-8}).landed).toBe(6)
  expect(move(w,b,{...zero,x:1},true).landed).toBe(0)
  expect(b.grounded).toBe(true)
  expect(b.x).toBeCloseTo(3.3,3)
  move(w,b,{...zero,x:1})
  expect(b.grounded).toBe(false)
})

it('climbs ladders, swims, resets falls and jumps about 1.25 blocks',()=>{
  const w=setup(), b=body({x:2.5,y:1,z:2.5}), v={...zero}
  w.set(2,0,2,B.stone)
  move(w,b,zero)
  let peak=0
  for (let i=0;i<14;i++) {
    physicsTick(w,b,v,i===0)
    peak=Math.max(peak,b.y-1)
  }
  expect(peak).toBeCloseTo(1.25,1)
  w.set(2,1,2,B.ladder)
  physicsTick(w,b,v,true)
  expect(b.ladder && v.y>0).toBe(true)
  w.set(2,1,2,B.water)
  b.fall=3
  physicsTick(w,b,v,true)
  expect(b.water && v.y>0).toBe(true)
  expect(b.fall).toBe(0)
})

it('meshes a detached worker chunk against supplied borders',()=>{
  const c=new Chunk(0,0), east=new Chunk(1,0)
  c.ids[index(15,4,3)]=B.stone
  east.ids[index(0,4,3)]=B.stone
  expect(meshChunk(c,(x,z)=>x===1 && z===0 ? east : undefined).solid.length).toBe(60)
})

it('transfers buffers and rebuilds the exact same mesh after save/load',async()=>{
  const {checkCore}=await import('./browser-check')
  expect(checkCore().triangles).toBeGreaterThan(0)
})

it('a cake is 14 wide, half a block high, and each bite takes 2/16 from the west side',()=>{
  expect([...boxes(B.cake,0)]).toEqual([1,0,1,15,8,15])
  expect([...boxes(B.cake,3)]).toEqual([7,0,1,15,8,15])
  expect([...boxes(B.cake,6)]).toEqual([13,0,1,15,8,15])
  expect(carries(B.cake,0,3)).toBe(false)
  const w=setup()
  w.set(5,9,5,B.cake)
  const fresh=meshChunk(w.load(0,0)).solid
  const faceTiles=(m:number)=>{
    w.load(0,0).meta[index(5,9,5)]=m
    const a=meshChunk(w.load(0,0)).solid, out:number[]=[]
    for (let i=1;i<a.length;i+=12) out.push(a[i]&255|((a[i]>>>8)&7)<<8)
    return out
  }
  expect(fresh.length).toBe(72)
  expect(faceTiles(0).filter(t=>(t&255)===TILE.cake_inner).length).toBe(0)
  expect(faceTiles(2).filter(t=>(t&255)===TILE.cake_inner)).toEqual([TILE.cake_inner])
})
