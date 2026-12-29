import { expect, it } from 'vitest'
import { B } from './blocks'
import { Chunk, index } from './chunk'
import { relight } from './light'
import { random } from './noise'
import { World } from './world'
import { randomTick } from './simulation'
import { decodeChunks, encodeChunks } from './save'

function flat(cx=0) {
  const c=new Chunk(cx,0)
  c.ids.fill(B.stone,0,256)
  return c
}
function scene() {
  const w=new World(22)
  w.attach(flat())
  return w
}
function advance(w:World,t:number) { for (let i=0;i<t;i++) w.tick(0) }

it('tracks negative coordinates, dirty queue and height at vertical limits',()=>{
  const w=scene()
  const west=w.attach(flat(-1))
  expect(w.drainChanged()).toHaveLength(2)
  expect(w.drainChanged()).toHaveLength(0)
  expect(w.set(-1,127,0,B.stone)).toBe(true)
  expect(w.height(-1,0)).toBe(128)
  expect(west.ids[index(15,127,0)]).toBe(B.stone)
  expect(w.drainChanged()).toHaveLength(2)
  expect(w.set(-1,128,0,B.stone)).toBe(false)
  w.set(-1,127,0,0)
  expect(w.height(-1,0)).toBe(1)
  expect(w.get(-1,-1,0)).toBe(B.bedrock)
})

it('matches a full sky and block flood byte-for-byte after each of 200 seeded edits',()=>{
  const w=scene(), ref=scene()
  for (const world of [w,ref]) {
    world.attach(flat(-1))
    for (const c of world.chunks.values()) c.ids.fill(B.stone,256*12,256*13)
    relight(world.chunks.values())
  }
  const rng=random(33), pool=[0,0,B.glass,B.lamp,B.water,B.stone,B.torch,B.oak_leaves,B.furnace]
  for (let n=0;n<200;n++) {
    const x=Math.floor(rng()*12)-6, y=n%3 ? 12 : 1+Math.floor(rng()*14), z=Math.floor(rng()*16)
    let id=pool[Math.floor(rng()*pool.length)]
    if (w.get(x,y,z)===id) id=id ? 0 : B.stone
    const m=id===B.furnace ? 4 : 0
    expect(w.set(x,y,z,id,m)).toBe(true)
    const target=ref.chunkAt(x,z)!, i=index(x,y,z)
    target.ids[i]=id
    target.meta[i]=m
    relight(ref.chunks.values())
    for (const [k,c] of w.chunks) {
      const expected=ref.chunks.get(k)!
      for (const field of ['sky','light','height'] as const)
        if (Buffer.compare(c[field],expected[field])) throw Error('edit '+n+' '+field+' '+k)
    }
  }
})

it('lights in both directions on link and removes stale light after unload',()=>{
  const w=scene()
  w.set(0,5,4,B.lamp)
  const west=flat(-1)
  west.ids[index(15,5,10)]=B.torch
  w.attach(west)
  expect(west.light[index(15,5,4)]).toBe(14)
  const c=w.load(0,0)
  expect(c.light[index(0,5,10)]).toBe(13)
  w.unload(-1,0)
  expect(c.light[index(0,5,10)]).toBe(9)
  w.set(0,5,4,0)
  expect(c.light.some(Boolean)).toBe(false)
})

it.each([[B.water,7,5],[B.lava,3,20]])('spreads liquid %i to its limit and dries', (id,r,t)=>{
  const w=scene()
  w.set(7,1,7,id)
  advance(w,t*(r+1))
  expect(w.get(7+r,1,7)).toBe(id)
  expect(w.meta(7+r,1,7)).toBe(r)
  expect(w.get(8+r,1,7)).toBe(0)
  w.set(7,1,7,0)
  advance(w,t*(r+3))
  expect(w.load(0,0).ids.includes(id)).toBe(false)
})

it('carries a waterfall across a seam and dries from above',()=>{
  const w=scene()
  w.attach(flat(-1))
  w.set(0,4,7,B.water)
  advance(w,25)
  expect(w.meta(0,1,7)).toBe(8)
  expect(w.get(-1,1,7)).toBe(B.water)
  w.set(0,4,7,0)
  advance(w,90)
  expect(w.get(-1,1,7)).toBe(0)
})

it('settles sand and gravel and removes unsupported plants and wall torches',()=>{
  const w=scene()
  w.set(1,5,2,B.sand)
  w.set(1,6,2,B.gravel)
  w.set(3,1,4,B.stone)
  w.set(3,1,5,B.torch,1)
  w.set(5,1,5,B.dirt)
  w.set(5,2,5,B.poppy)
  advance(w,15)
  expect(w.get(1,1,2)).toBe(B.sand)
  expect(w.get(1,2,2)).toBe(B.gravel)
  expect(w.get(3,1,5)).toBe(B.torch)
  expect(w.get(5,2,5)).toBe(B.poppy)
  w.set(3,1,4,0)
  w.set(5,1,5,0)
  w.tick(0)
  expect(w.get(3,1,5)+w.get(5,2,5)).toBe(0)
})

it('grows crops and trees, checks leaf connectivity, spreads and kills grass',()=>{
  const w=scene(), tick=(x:number,y:number,z:number,r=0)=>randomTick(w,x,y,z,()=>r)
  w.set(8,1,8,B.grass)
  w.set(9,1,9,B.dirt)
  tick(8,1,8,.7)
  expect(w.get(9,1,9)).toBe(B.grass)
  w.set(8,2,8,B.stone)
  tick(8,1,8)
  expect(w.get(8,1,8)).toBe(B.dirt)
  w.set(4,1,4,B.farmland,1)
  w.set(4,2,4,B.wheat)
  for (let j=0;j<9;j++) tick(4,2,4)
  expect(w.meta(4,2,4)).toBe(7)
  w.set(9,2,9,B.birch_sapling)
  tick(9,2,9)
  expect(w.get(9,2,9)).toBe(B.birch_log)
  w.set(8,2,9,B.birch_leaves)
  tick(8,2,9)
  expect(w.get(8,2,9)).toBe(B.birch_leaves)
  w.set(3,3,3,B.oak_leaves)
  tick(3,3,3)
  expect(w.get(3,3,3)).toBe(0)
})

it('explodes nearby dirt while preserving bedrock and obsidian',()=>{
  const w=scene()
  w.set(5,2,5,B.dirt)
  w.set(5,3,5,B.obsidian)
  w.set(6,2,5,B.bedrock)
  expect(w.explode(5,2,5,3)).toBeGreaterThan(0)
  expect(w.get(5,2,5)).toBe(0)
  expect(w.get(5,3,5)).toBe(B.obsidian)
  expect(w.get(6,2,5)).toBe(B.bedrock)
})

it('round trips only modified chunks, raw and compact, rejecting bad versions and truncation',()=>{
  const w=scene()
  w.attach(flat(-1))
  w.set(-1,7,2,B.furnace,4)
  const bytes=encodeChunks(w.chunks.values())
  expect(bytes.length).toBeLessThan(64)
  const [c]=decodeChunks(bytes)
  expect(c.cx).toBe(-1)
  const target=new World(0)
  target.attach(c)
  expect(target.meta(-1,7,2)).toBe(4)
  expect(target.height(-1,2)).toBe(8)
  expect(target.brightness(-1,7,2)).toBe(13)
  expect(()=>decodeChunks(bytes.subarray(0,-1))).toThrow()
  bytes[2]++
  expect(()=>decodeChunks(bytes)).toThrow()
  c.meta.forEach((_,i)=>{ c.meta[i]=i&255 })
  const raw=decodeChunks(encodeChunks([c]))[0]
  expect(Buffer.compare(c.meta,raw.meta)).toBe(0)
  expect(Buffer.compare(c.ids,raw.ids)).toBe(0)
})

it('restarts the timer when lava replaces a pending torch',()=>{
  const w=scene()
  w.set(7,1,7,B.torch)
  w.set(7,1,7,B.lava)
  advance(w,19)
  expect(w.get(8,1,7)).toBe(0)
  w.tick(0)
  expect(w.get(8,1,7)).toBe(B.lava)
})

it('invalidates the halo beyond the last lit cell',()=>{
  const w=scene(), west=w.attach(flat(-1))
  w.drainChanged()
  w.set(13,1,7,B.torch)
  expect(w.load(0,0).light[index(0,1,7)]).toBe(1)
  expect(west.light.some(Boolean)).toBe(false)
  expect(w.drainChanged()).toContain(west)
})

it('preserves a suspended wall torch until the supporting chunk loads',()=>{
  const w=scene()
  w.set(0,1,3,B.torch,4)
  w.tick(0)
  expect(w.get(0,1,3)).toBe(B.torch)
  w.attach(flat(-1))
  w.tick(0)
  expect(w.get(0,1,3)).toBe(0)
})
