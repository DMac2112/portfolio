import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { B } from './core/blocks'
import { Chunk } from './core/chunk'
import { decodeChunks, encodeChunks } from './core/save'
import { World } from './core/world'
import { Game } from './game'
import { MemoryDB } from './memory-db.test-helper'
import { v2Fixture } from './v2-fixture'
import { areasFor, goBack, keepBefore, list, load, PATIENCE, peopleIn, whole, write } from './saves'
import { Stream } from './stream'

const info={id:'a',name:'Home',seed:7,building:true,updated:1}
const game=new Game(info,{x:0,y:70,z:0})
game.join('guest','Guest')
const snapshot=game.snapshot()
const {name,seen,...fields}=snapshot.people.guest
const state={...fields,time:0}
const chunk=new Chunk(0,0)
chunk.modified=true
chunk.ids[0]=B.bricks
const bytes=encodeChunks([chunk])
const standIn={info,...snapshot,chunks:new Map([['0,0',bytes]])}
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
  const legacy={info,state,chunks:standIn.chunks}
  db.records.set('saves:"a"',legacy)
  db.abortNext=true
  await expect(load('a')).rejects.toThrow()
  expect(db.records.size).toBe(1)
  expect(db.records.get('saves:"a"')).toEqual(legacy)
  expect((await load('a'))?.areas.keys).toEqual(new Set(['0,0']))
  expect(db.records.get('saves:"a"')).toMatchObject({info,world:{time:0},people:{guest:{name:'Guest',seen:1}}})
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
    await write('a',{info,...snapshot,chunks})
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
    stream.focus([{x:100,z:100,radius:1,local:true}])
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
    stream.focus([{x:0,z:0,radius:0,local:true}])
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

it.each([1,2])('opens v%i as Guest without losing shared or personal data',async version=>{
  const {info,state,changedChunk}=v2Fixture
  const k='1,-1',id=info.id
  db.records.set('saves:'+JSON.stringify(id),version===1?
    {info,state,chunks:new Map([[k,changedChunk]])}:{info,state})
  if (version===2) db.records.set('chunks:'+JSON.stringify([id,k]),changedChunk)
  expect(await peopleIn(id)).toEqual([{id:'guest',name:'Guest',seen:info.updated}])
  expect(db.reads).toEqual(['saves:'+JSON.stringify(id)])
  expect(db.writes).toEqual([])
  const opened=(await load(id))!
  const {time,weather,survival,...personal}=state
  const {entities,chests,kilns,...life}=survival
  expect(opened.world).toEqual({time,weather,things:{entities,chests,kilns}})
  expect(opened.people).toEqual({guest:{...personal,survival:life,name:'Guest',seen:info.updated}})
  expect(opened.areas.keys).toEqual(new Set([k]))
  expect(await opened.areas.read(k)).toEqual(changedChunk)
  const restored=new Game(opened.info,life.spawn,opened.world,undefined,opened.areas.keys,opened.people)
  const p=restored.join('local','Guest')
  expect(p.data).toEqual({...life,xp:{...life.xp,seed:expect.any(Number)}})
  expect(restored.things.chests).toEqual(chests)
  expect(p.player).toMatchObject(personal.position)
  expect(restored.world.time).toBe(time)
})

const other=new Uint8Array([9,9,9])
const saved=async()=>{
  await write('a',standIn)
  await write('b',{...standIn,info:{...info,id:'b'}})
}

it('copies a whole world under its before id and replaces an older copy',async()=>{
  await saved()
  expect(await keepBefore('a')).toBe(true)
  expect(db.records.get('saves:"a~before"')).toEqual(db.records.get('saves:"a"'))
  expect(db.records.has('worlds:"a~before"')).toBe(true)
  expect(await areasFor('a~before').read('0,0')).toEqual(bytes)
  await write('a',{...standIn,info:{...info,updated:5},chunks:new Map([['0,0',other],['1,0',other]])})
  expect(await keepBefore('a')).toBe(true)
  expect(await areasFor('a~before').read('1,0')).toEqual(other)
  await write('a',{...standIn,info:{...info,updated:6}})
  await db.records.delete('chunks:["a","1,0"]')
  expect(await keepBefore('a')).toBe(true)
  expect(await areasFor('a~before').read('1,0')).toBeUndefined()
  expect(await keepBefore('nope')).toBe(false)
})

it('hides copies from the list and shows their date',async()=>{
  await saved()
  await keepBefore('a')
  await write('a',{...standIn,info:{...info,updated:9}})
  const rows=await list()
  expect(rows.map(w=>w.id).sort()).toEqual(['a','b'])
  expect(rows.find(w=>w.id==='a')).toEqual({...info,updated:9,before:1})
  expect(rows.find(w=>w.id==='b')).toEqual({...info,id:'b'})
})

it('deleting the world deletes its copy and leaves others',async()=>{
  await saved()
  await keepBefore('a')
  await keepBefore('b')
  await write('a')
  expect([...db.records.keys()].filter(k=>k.includes('"a'))).toEqual([])
  expect(await areasFor('b~before').read('0,0')).toEqual(bytes)
})

it('leaves the copy out of the world file data',async()=>{
  await saved()
  await keepBefore('a')
  const all=await whole('a')
  expect(all?.info.id).toBe('a')
  expect([...all!.chunks.keys()]).toEqual(['0,0'])
})

it('goes back exactly and removes the copy',async()=>{
  await saved()
  await keepBefore('a')
  const mine=()=>Object.fromEntries([...db.records].filter(([k])=>k.includes('"a"')||k.includes('["a",')))
  const before=structuredClone(mine())
  await write('a',{...standIn,info:{...info,updated:8},chunks:new Map([['5,5',other]])})
  expect(await goBack('a')).toBe('done')
  expect(mine()).toEqual(before)
  expect([...db.records.keys()].some(k=>k.includes('~before'))).toBe(false)
  expect(await areasFor('a').read('5,5')).toBeUndefined()
  expect(await goBack('a')).toBe('none')
})

it('refuses to go back while the world is open elsewhere',async()=>{
  await saved()
  await keepBefore('a')
  await write('a',{...standIn,info:{...info,updated:8}})
  vi.stubGlobal('navigator',{locks:{request:async(_name:string,_options:unknown,grant:(lock:null)=>void)=>grant(null)}})
  expect(await goBack('a')).toBe('open-elsewhere')
  expect(db.records.has('saves:"a~before"')).toBe(true)
  expect((await list()).find(w=>w.id==='a')?.updated).toBe(8)
})

it('leaves the original and the old copy untouched when copying or going back fails',async()=>{
  await saved()
  await keepBefore('a')
  await write('a',{...standIn,info:{...info,updated:8}})
  const all=new Map(db.records)
  db.abortNext=true
  await expect(keepBefore('a')).rejects.toThrow()
  expect(db.records).toEqual(all)
  db.abortNext=true
  await expect(goBack('a')).rejects.toThrow()
  expect(db.records).toEqual(all)
})

describe('a storage that does not answer',()=>{
  beforeEach(()=>{ vi.useFakeTimers() })
  afterEach(()=>{ vi.useRealTimers() })
  const outcome=(p:Promise<unknown>)=>{ const seen={is:'waiting'}; p.then(()=>{ seen.is='saved' },()=>{ seen.is='failed' }); return seen }

  it('fails the save after a while and starts the next one on a new connection',async()=>{
    const open=vi.spyOn(indexedDB,'open')
    await write('a',standIn); expect(open).toHaveBeenCalledTimes(1)
    db.beforeCommit=()=>new Promise(()=>{})
    const save=outcome(write('a',{...standIn,info:{...info,updated:2}}))
    await vi.advanceTimersByTimeAsync(PATIENCE-1); expect(save.is).toBe('waiting')
    await vi.advanceTimersByTimeAsync(1); expect(save.is).toBe('failed')
    db.beforeCommit=undefined
    await write('a',{...standIn,info:{...info,updated:3}})
    expect(open).toHaveBeenCalledTimes(2); expect((await list())[0].updated).toBe(3); expect(vi.getTimerCount()).toBe(0)
  })
  it('gives a device that slept through the wait another chance',async()=>{
    let commit=()=>{}
    db.beforeCommit=()=>new Promise(done=>{ commit=done })
    const save=outcome(write('a',standIn)); await vi.advanceTimersByTimeAsync(1000)
    vi.setSystemTime(Date.now()+600_000); await vi.advanceTimersByTimeAsync(PATIENCE); expect(save.is).toBe('waiting')
    commit(); await vi.advanceTimersByTimeAsync(1); expect(save.is).toBe('saved'); expect(vi.getTimerCount()).toBe(0)
  })
})
