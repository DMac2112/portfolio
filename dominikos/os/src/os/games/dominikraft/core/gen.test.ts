import { expect, it } from 'vitest'
import { B, BLOCKS, TILES, TILE, faceTile, WOODS } from './blocks'
import { index, SEA } from './chunk'
import { BIOMES, terrain, generateChunk, findSpawn } from './gen'
import { meshChunk } from './mesh'
import { relight } from './light'

it('assigns stable byte ids, valid tiles and contiguous animation frames',()=>{
  expect(new Set(TILES).size).toBe(TILES.length)
  expect(TILES.length).toBeLessThan(257)
  for (const [id,b] of BLOCKS.entries()) {
    expect(B[b.key]).toBe(id)
    expect(b.tiles.length).toBe(6)
    expect(b.tiles.every(t=>!!TILES[t])).toBe(true)
  }
  for (const [stem,count] of [['lava_still',4],['water_still',4],['water_flow',4],['break',10],['wheat',8]] as const)
    for (let i=0;i<count;i++) expect(TILE[stem+'_'+i]).toBe(TILE[stem+'_0']+i)
  expect(faceTile(B.furnace,5,1)).toBe(TILE.furnace_front_lit)
  expect(faceTile(B.oak_door,4,0)).toBe(TILE.oak_door_upper)
  expect(faceTile(B.grass,0,1,true)).toBe(TILE.snowy_grass_side)
  expect(faceTile(B.wheat,7,3)).toBe(TILE.wheat_7)
})

it('produces all climates and varies terrain smoothly',()=>{
  const seen=new Set<string>()
  let max=0
  for (let x=-500;x<500;x+=9) for (let z=-500;z<500;z+=13) {
    const t=terrain(412,x,z)
    seen.add(t.biome)
    max=Math.max(max,Math.abs(t.height-terrain(412,x+1,z).height))
  }
  expect(seen).toEqual(new Set(BIOMES))
  expect(max).toBeLessThan(16)
})

it('replays adjacent chunks identically in either order, with depth-limited ores and tunnels',()=>{
  const a=generateChunk(33,-1,0), b=generateChunk(33,0,0)
  expect(Buffer.compare(b.ids,generateChunk(33,0,0).ids)).toBe(0)
  expect(Buffer.compare(a.ids,generateChunk(33,-1,0).ids)).toBe(0)
  expect(Buffer.compare(a.ids,generateChunk(34,-1,0).ids)).not.toBe(0)
  const depths=new Map([[B.coal_ore,95],[B.iron_ore,63],[B.gold_ore,31],[B.diamond_ore,15],[B.lava,9]])
  const found=new Set<number>()
  let caves=0, trees=0, ore=0
  for (let x=-6;x<6;x++) {
    const c=generateChunk(4,x,0), n=generateChunk(4,x+1,0)
    for (let i=0;i<c.ids.length;i++) {
      const id=c.ids[i], limit=depths.get(id)
      if (limit!==undefined) {
        found.add(id)
        if ((i>>8)>limit) throw Error('depth')
      }
      if ((i&15)!==15 || n.ids[i-15]!==id) continue
      if (limit && id!==B.lava) ore++
      if (!id && (i>>8)<40) caves++
      if (WOODS.some(w=>id===B[w+'_leaves'])) trees++
    }
  }
  expect(found.size).toBe(depths.size)
  expect(Math.min(ore,trees,caves)).toBeGreaterThan(0)
})

it('places feet on dry grass with clear headroom',()=>{
  for (const seed of [0,1,7,33,1762,-424,0x7fffffff]) {
    const {x,y,z}=findSpawn(seed)
    const c=generateChunk(seed,x>>4,z>>4)
    const i=index(Math.floor(x),y,Math.floor(z))
    expect(y).toBeGreaterThan(SEA)
    expect(c.ids[i-256]).toBe(B.grass)
    expect(c.ids[i]+c.ids[i+256]).toBe(0)
    for (let a=-6;a<=6;a++) for (let b=-6;b<=6;b++) {
      const col=index(Math.floor(x)+a,0,Math.floor(z)+b)
      expect(c.height[col]).toBeGreaterThan(SEA+1)
      expect(BLOCKS[c.ids[col+(c.height[col]-1)*256]].key).not.toMatch(/_leaves|_log/)
    }
    for (let d=1;d<=20;d++)
      expect(terrain(seed,Math.floor(x),Math.floor(z)-d).height).toBeLessThan(y+4)
  }
})

it('measures warm generation and standalone meshes including buffer copies',()=>{
  for (let i=0;i<5;i++) meshChunk(generateChunk(5,i,0))
  const n=48, t=performance.now()
  const chunks=Array.from({length:n},(_,i)=>generateChunk(716,(i%8)*5-20,Math.floor(i/8)*6-18))
  const gen=(performance.now()-t)/n
  relight(chunks)
  const start=performance.now()
  for (const c of chunks) meshChunk(c)
  const mesh=(performance.now()-start)/n
  console.log('48 chunks, mean ms: gen',gen.toFixed(3),'mesh',mesh.toFixed(3))
  expect(gen).toBeLessThan(12)
  expect(mesh).toBeLessThan(8)
})
