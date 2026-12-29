// Run from the OS Vite dev console (no installed browser test runner needed):
// (await import('/src/os/games/dominikraft/core/browser-check.ts')).checkCore()
import { World } from './world'
import { B } from './blocks'
import { meshChunk } from './mesh'
import { decodeChunks, encodeChunks } from './save'
import { findSpawn } from './gen'
import { raycast } from './ray'

/** In-memory integration check for the worker / renderer handoff, safe in Node too. */
export function checkCore() {
  const seed=78, spawn=findSpawn(seed)
  const w=new World(seed), cx=spawn.x>>4, cz=spawn.z>>4
  const c=w.load(cx,cz)
  const hit=raycast(w,{...spawn,y:spawn.y+1.62},{x:0,y:-1,z:0})
  if (!hit || hit.face!==3 || hit.y!==spawn.y-1) throw Error('Spawn ray')
  w.set(hit.x,spawn.y,hit.z,B.torch)
  const mesh=meshChunk(c)
  const buffers=[mesh.solid.buffer,mesh.cutout.buffer,mesh.transparent.buffer]
  const received=structuredClone(mesh,{transfer:buffers})
  if (buffers.some(b=>b.byteLength) || !received.cutout.length) throw Error('Mesh transfer')
  const bytes=encodeChunks(w.chunks.values())
  const restored=new World(seed)
  const copy=meshChunk(restored.attach(decodeChunks(bytes)[0]))
  for (const layer of ['solid','cutout','transparent'] as const) {
    const a=received[layer], b=copy[layer]
    if (a.length!==b.length || !a.every((v,i)=>v===b[i])) throw Error('Restored '+layer+' differs')
  }
  return {spawn,saveBytes:bytes.length,triangles:(copy.solid.length+copy.cutout.length+copy.transparent.length)/6}
}
