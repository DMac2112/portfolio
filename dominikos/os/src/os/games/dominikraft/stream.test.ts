import { expect, it } from 'vitest'
import { B, TILES } from './core/blocks'
import { Chunk, key } from './core/chunk'
import { encodeChunks } from './core/save'
import { World } from './core/world'
import { nearby, Stream } from './stream'
import { paintTile } from './render/tiles'
import { fragment, vertex } from './render/shaders'
import { seedNumber } from './ui/Menus'

it('orders the circular view from nearest to farthest, including negative chunks',()=>{
  const ring=nearby(-1,-3,4)
  expect(ring).toHaveLength(49)
  expect(ring[0]).toEqual({cx:-1,cz:-3,d:0})
  expect(ring.every((tile,i)=>!i || tile.d>=ring[i-1].d)).toBe(true)
})
it('transfers buffers, replaces generated terrain with saved chunks and keeps distant edits',async()=>{
  const w=new World(7)
  const center=new Chunk(0,0)
  center.modified=true
  center.ids[0]=B.bricks
  const edits=new Map([[key(0,0),encodeChunks([center])]])
  const {port1,port2}=new MessageChannel()
  const requested:string[]=[]
  port2.onmessage=({data:[cx,cz]})=>{
    requested.push(key(cx,cz))
    const {ids,meta}=new Chunk(cx,cz)
    ids[0]=B.stone
    port2.postMessage({cx,cz,ids,meta},[ids.buffer,meta.buffer])
  }
  let resolve!:()=>void
  const ready=new Promise<void>(r=>{resolve=r})
  const meshSizes:number[]=[]
  const stream=new Stream(w,[port1],edits,(msg,buffers)=>{
    if (msg.type!=='mesh') return
    const copy=structuredClone(msg,{transfer:buffers})
    meshSizes.push(copy.mesh.solid.length)
    expect(msg.mesh.solid.byteLength).toBe(0)
  },resolve)
  try {
    stream.focus([{x:0,z:0,radius:2,local:true}])
    await ready
    expect(requested).not.toContain('0,0')
    expect(w.get(0,0,0)).toBe(B.bricks)
    expect(meshSizes.every(n=>n>0)).toBe(true)
    w.set(0,0,0,B.glass)
    stream.focus([{x:-160,z:0,radius:2,local:true}])
    expect(w.loaded(0,0)).toBe(false)
    expect(stream.save().get('0,0')).not.toEqual(encodeChunks([center]))
  } finally { stream.enable(false); port1.close(); port2.close() }
})
it('keeps shader substitutions valid and the painter aligned to every layer',()=>{
  expect(TILES.length).toBeLessThanOrEqual(256)
  for (const name of TILES) expect(paintTile(name)).toHaveLength(1024)
  expect(vertex+fragment).not.toContain('undefined')
  expect(fragment).toContain('flat in int tile')
})
it('keeps numeric seeds and hashes names reproducibly',()=>{
  expect(seedNumber('-2112')).toBe(-2112)
  expect(seedNumber('island')).toBe(seedNumber(' island '))
  expect(seedNumber('island')).not.toBe(seedNumber('grove'))
})
