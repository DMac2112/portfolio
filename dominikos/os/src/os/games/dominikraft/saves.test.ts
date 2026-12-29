import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { B } from './core/blocks'
import { Chunk } from './core/chunk'
import { decodeChunks, encodeChunks } from './core/save'
import { World } from './core/world'
import { Game } from './game'
import { MemoryDB } from './memory-db.test-helper'
import { areasFor, list, load, write } from './saves'
import { Stream } from './stream'

const info={id:'a',name:'Home',seed:7,building:true,updated:1}
const state=new Game(info,{x:0,y:70,z:0}).snapshot()
const chunk=new Chunk(0,0)
chunk.modified=true
chunk.ids[0]=B.bricks
const bytes=encodeChunks([chunk])
const standIn={info,state,chunks:new Map([['0,0',bytes]])}
let db:MemoryDB
beforeEach(()=>{
  db=new MemoryDB()
  db.install()
  vi.stubGlobal('navigator',{})
})
afterEach(()=>{
  db.onversionchange?.()
  vi.unstubAllGlobals()
})

it('keeps the legacy record on abort, migrates on open and reads only keys on reopen',async()=>{
  db.records.set('saves:"a"',standIn)
  db.abortNext=true
  await expect(load('a')).rejects.toThrow()
  expect(db.records.size).toBe(1)
  expect(db.records.get('saves:"a"')).toEqual(standIn)
  expect((await load('a'))?.areas.keys).toEqual(new Set(['0,0']))
  expect(db.records.get('saves:"a"')).toEqual({info,state})
  const saved=await load('a')
  expect(saved?.areas.keys).toEqual(new Set(['0,0']))
  expect(await list()).toEqual([info])
  expect(db.reads.every(k=>k.startsWith('saves:'))).toBe(true)
  expect(await saved?.areas.read('0,0')).toEqual(bytes)
})

it('deletes only the selected world and its areas, atomically',async()=>{
  await write('a',standIn)
  await write('b',{...standIn,info:{...info,id:'b'}})
  db.abortNext=true
  await expect(write('a')).rejects.toThrow()
  expect(await areasFor('a').read('0,0')).toEqual(bytes)
  expect(await list()).toHaveLength(2)
  await write('a')
  expect(await load('a')).toBeUndefined()
  expect(await areasFor('a').read('0,0')).toBeUndefined()
  expect(await areasFor('b').read('0,0')).toEqual(bytes)
  expect((await list()).map(w=>w.id)).toEqual(['b'])
})

it('leaves an open world intact if another tab tries to delete it',async()=>{
  await write('a',standIn)
  vi.stubGlobal('navigator',{locks:{request:async(_name:string,_options:unknown,grant:(lock:null)=>void)=>grant(null)}})
  await expect(write('a')).rejects.toThrow('open in another tab')
  expect(await areasFor('a').read('0,0')).toEqual(bytes)
  expect(await list()).toEqual([info])
})

it('rejects a blocked upgrade, closes a late connection and releases the next one on version change',async()=>{
  db.blocked=true
  await expect(list()).rejects.toThrow()
  expect(db.close).toHaveBeenCalledOnce()
  db.blocked=false
  expect(await list()).toEqual([])
  db.onversionchange?.()
  expect(db.close).toHaveBeenCalledTimes(2)
})

it('retries aborted edits, skips clean areas and keeps newer edits through eviction',async()=>{
  const world=new World(7)
  world.attach(new Chunk(0,0))
  world.attach(new Chunk(1,0))
  const areas=areasFor('a')
  const stream=new Stream(world,[],new Map(),()=>{},()=>{},areas)
  stream.enable(false)
  const save=async()=>{
    const chunks=stream.save()
    await write('a',{info,state,chunks})
    stream.committed(chunks)
  }
  world.set(0,0,0,B.bricks)
  world.set(16,0,0,B.glass)
  db.abortNext=true
  await expect(save()).rejects.toThrow()
  expect(areas.keys.size).toBe(0)
  expect(db.records.size).toBe(0)
  await save()
  expect(areas.keys.size).toBe(2)
  db.writes=[]
  await save()
  expect(db.writes).toEqual(['saves:"a"','worlds:"a"'])
  world.set(0,0,0,B.glass)
  db.beforeCommit=async()=>{
    world.set(0,0,0,B.stone)
    stream.focus(100,100,1)
    db.beforeCommit=undefined
  }
  await save()
  expect(decodeChunks((await areas.read('0,0'))!)[0].ids[0]).toBe(B.glass)
  await save()
  expect(decodeChunks((await areas.read('0,0'))!)[0].ids[0]).toBe(B.stone)
  expect(db.writes.filter(k=>k.startsWith('chunks:'))).toEqual(['chunks:["a","0,0"]','chunks:["a","0,0"]'])
})

it.each([true,false])('never generates saved land during slow or failed reads, recovery %s',async recover=>{
  const world=new World(7)
  const generate=vi.fn()
  const port={postMessage:generate} as unknown as MessagePort
  const read=vi.fn().mockRejectedValueOnce(new Error('Read failed')).mockResolvedValue(recover?bytes:undefined)
  let report!:(name:string)=>void
  const event=new Promise<string>(resolve=>{ report=resolve })
  const stream=new Stream(world,[port],new Map(),m=>report(m.type),()=>{},{keys:new Set(['0,0']),read})
  try {
    stream.focus(0,0,0)
    await new Promise(resolve=>setTimeout(resolve,30))
    expect(world.loaded(0,0)).toBe(false)
    stream.schedule()
    expect(await event).toBe(recover?'mesh':'error')
    expect(read).toHaveBeenCalledTimes(recover?2:3)
    expect(generate).not.toHaveBeenCalled()
    expect(world.loaded(0,0)).toBe(recover)
    if (recover) expect(world.get(0,0,0)).toBe(B.bricks)
    expect(stream.save().size).toBe(0)
  } finally { stream.enable(false) }
})
