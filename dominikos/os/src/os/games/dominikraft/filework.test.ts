import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { B } from './core/blocks'
import { Chunk } from './core/chunk'
import { encodeChunks } from './core/save'
import { Game } from './game'
import { MemoryDB } from './memory-db.test-helper'
import type { Save } from './people'
import { pack } from './worldfile'

const info={id:'a',name:'Home',seed:7,building:true,updated:1}
const game=new Game(info,{x:0,y:70,z:0})
game.join('guest','Guest')
const chunk=new Chunk(0,0)
chunk.modified=true
chunk.ids[0]=B.bricks
const bytes=encodeChunks([chunk])
const played:Save={info,...game.snapshot(),chunks:new Map([['0,0',bytes]])}
let db:MemoryDB
// Fresh copies each test: the file worker below resets modules and would leave these on an old database.
let bring:typeof import('./saves').bring, list:typeof import('./saves').list, load:typeof import('./saves').load,
  whole:typeof import('./saves').whole, write:typeof import('./saves').write, StorageNotice:typeof import('./saves').StorageNotice
let FileProblem:typeof import('./files').FileProblem, giveFile:typeof import('./files').giveFile,
  makeFile:typeof import('./files').makeFile, openFile:typeof import('./files').openFile

// Runs the real file-worker in this thread; the page side cannot tell the difference.
let workers:FakeWorker[]=[]
class FakeWorker {
  onmessage?:(e:{data:unknown})=>void
  onerror?:()=>void
  onmessageerror?:()=>void
  terminated=false
  private scope?:{onmessage:(e:{data:unknown})=>void}
  private ready:Promise<void>
  constructor() {
    workers.push(this)
    this.ready=(async()=>{
      vi.resetModules()
      const scope={onmessage:undefined as never,postMessage:(data:unknown)=>{
        if (!this.terminated) queueMicrotask(()=>this.onmessage?.({data}))
      }}
      vi.stubGlobal('self',scope)
      await import('./file-worker')
      this.scope=scope
    })()
  }
  postMessage(data:unknown) { void this.ready.then(()=>this.scope!.onmessage({data})) }
  terminate() { this.terminated=true }
}

beforeEach(async()=>{
  db=new MemoryDB()
  db.install()
  workers=[]
  vi.resetModules()
  ;({bring,list,load,whole,write,StorageNotice}=await import('./saves'))
  ;({FileProblem,giveFile,makeFile,openFile}=await import('./files'))
  vi.stubGlobal('navigator',{})
  vi.stubGlobal('Worker',FakeWorker)
  await write('a',played)
})
afterEach(()=>{
  db.onversionchange?.()
  vi.unstubAllGlobals()
})

const failing=(why:string)=>expect.objectContaining({name:'FileProblem',why})

it('takes a played world out as a file and brings it back next to the original',async()=>{
  const before=structuredClone([...db.records])
  const {blob,name}=await makeFile('a')
  expect(name).toBe('Home.dominikraft')
  expect(workers.every(w=>w.terminated)).toBe(true)
  const opened=await openFile(blob)
  expect(opened.info).toMatchObject({id:'a',name:'Home',open:true})
  expect(opened.here).toMatchObject({id:'a'})
  const made=await opened.bring('both')
  expect(made.id).not.toBe('a')
  expect(made.name).toBe('Home 2')
  const copy=await load(made.id)
  const plain=<T,>(v:T):T=>JSON.parse(JSON.stringify(v))
  expect(plain(copy)).toMatchObject({world:plain(played.world),people:plain(played.people),info:{name:'Home 2',open:true}})
  expect(await copy!.areas.read('0,0')).toEqual(bytes)
  expect(await whole('a')).toEqual(played)
  expect([...db.records].filter(([k])=>k.includes('"a"'))).toEqual(before.filter(([k])=>k.includes('"a"')))
  expect((await list()).map(w=>w.name).sort()).toEqual(['Home','Home 2'])
  expect(workers.every(w=>w.terminated)).toBe(true)
})

it('gives each further copy the next free number and keeps the name within 54 characters',async()=>{
  const saved=(name:string):Save=>({...played,info:{...info,name}})
  expect((await bring(saved('Home'),'both')).name).toBe('Home 2')
  expect((await bring(saved('Home'),'both')).name).toBe('Home 3')
  const long='x'.repeat(54)
  const made=await bring(saved(long),'both')
  expect(made.name).toBe('x'.repeat(52)+' 2')
  expect((await bring(saved(long),'both')).name).toBe('x'.repeat(52)+' 3')
  expect((await bring(saved('é'.repeat(60)),'both')).name).toHaveLength(54)
})

it('reads a world that is still in the old single-record shape',async()=>{
  const {info:i,world,people}=played
  const {guest}=people
  const {name,seen,...fields}=guest
  db.records.set('saves:"old"',{info:{...i,id:'old'},state:{...fields,time:world.time,weather:world.weather,creatures:world.creatures},chunks:played.chunks})
  const old=await whole('old')
  expect(old?.info.id).toBe('old')
  expect(old?.chunks.get('0,0')).toEqual(bytes)
  expect(await whole('nothing')).toBeUndefined()
})

it('never mixes two states when a game saves at the same moment',async()=>{
  const state=(n:number):Save=>{
    const c=new Chunk(0,0)
    c.modified=true
    c.ids[0]=n
    return {...played,info:{...info,updated:n},chunks:new Map([['0,0',encodeChunks([c])]])}
  }
  const known=new Map<number,Uint8Array>([[1,bytes]])
  for (let n=2;n<8;n++) {
    known.set(n,state(n).chunks.get('0,0')!)
    known.set(n+100,state(n+100).chunks.get('0,0')!)
    const [seen]=await Promise.all([whole('a'),write('a',state(n)),write('a',state(n+100))])
    expect(seen!.chunks.get('0,0')).toEqual(known.get(seen!.info.updated))
    expect(seen!.chunks.size).toBe(1)
  }
  expect((await whole('a'))!.chunks.get('0,0')).toEqual(known.get(107))
})

it('leaves the old world complete when replacing fails in the middle',async()=>{
  const before=structuredClone([...db.records])
  const other:Save={...played,info:{...info,name:'Else'},chunks:new Map([['5,5',bytes]])}
  db.beforeCommit=async()=>{ throw new Error('disk') }
  await expect(bring(other,'replace')).rejects.toThrow()
  db.beforeCommit=undefined
  expect([...db.records]).toEqual(before)
  db.abortNext=true
  await expect(bring(other,'replace')).rejects.toThrow()
  expect([...db.records]).toEqual(before)
  expect(await whole('a')).toEqual(played)
  await bring(other,'replace')
  expect((await whole('a'))?.chunks.has('0,0')).toBe(false)
  expect((await whole('a'))?.info.name).toBe('Else')
})

it('does not overwrite with "new", and refuses to replace a world that is open in another tab',async()=>{
  await expect(bring(played,'new')).rejects.toBeInstanceOf(StorageNotice)
  const fresh:Save={...played,info:{...info,id:'b'}}
  expect((await bring(fresh,'new')).id).toBe('b')
  vi.stubGlobal('navigator',{locks:{request:(_n:string,_o:unknown,grant:(l:null)=>Promise<void>)=>grant(null)}})
  const before=structuredClone([...db.records])
  await expect(bring(played,'replace')).rejects.toMatchObject({code:'open-elsewhere',message:'This world is open in another tab.'})
  expect([...db.records]).toEqual(before)
})

it('says there is no room when the storage is full, and writes nothing',async()=>{
  const real=db.transaction.bind(db)
  db.transaction=((...args:Parameters<typeof real>)=>{
    const tx=real(...args)
    const store=tx.objectStore.bind(tx)
    tx.objectStore=(name:string)=>{
      const s=store(name)
      return name==='chunks'?{...s,put:()=>{ throw new DOMException('full','QuotaExceededError') }} as unknown as IDBObjectStore:s
    }
    return tx
  }) as typeof real
  const before=structuredClone([...db.records])
  const other={...played,info:{...info,id:'b'}}
  for (const how of ['new','replace','both'] as const)
    await expect(bring(other,how)).rejects.toMatchObject({code:'no-room',message:'There is not enough room in this browser for this world.'})
  expect([...db.records]).toEqual(before)
})

it('names each cause through the page side',async()=>{
  await expect(makeFile('nope')).rejects.toEqual(failing('missing'))
  await expect(openFile(new Blob(['hello there, this is not a world']))).rejects.toEqual(failing('not-a-world'))
  const blob=await pack(played)
  await expect(openFile(blob.slice(0,blob.size-20))).rejects.toEqual(failing('damaged'))
  await expect(openFile(await pack({...played,info:{...info,version:3}}))).rejects.toEqual(failing('newer'))
  await expect(openFile({size:70*1024*1024} as Blob)).rejects.toEqual(failing('too-big'))
  const second=await openFile(blob)
  await expect(second.bring('new')).rejects.toEqual(failing('unknown'))
  expect(workers.every(w=>w.terminated)).toBe(true)
  const third=await openFile(blob)
  vi.stubGlobal('navigator',{locks:{request:(_n:string,_o:unknown,grant:(l:null)=>Promise<void>)=>grant(null)}})
  await expect(third.bring('replace')).rejects.toEqual(failing('open-elsewhere'))
  expect(workers.every(w=>w.terminated)).toBe(true)
})

it('ends the worker when the person cancels, and a later bring says unknown',async()=>{
  const opened=await openFile(await pack(played))
  opened.cancel()
  expect(workers.every(w=>w.terminated)).toBe(true)
  await expect(opened.bring('both')).rejects.toEqual(failing('unknown'))
})

it('turns a worker that dies into FileProblem unknown instead of waiting forever',async()=>{
  class Dying extends FakeWorker {
    postMessage() { queueMicrotask(()=>this.onerror?.()) }
  }
  vi.stubGlobal('Worker',Dying)
  await expect(makeFile('a')).rejects.toBeInstanceOf(FileProblem)
  await expect(makeFile('a')).rejects.toEqual(failing('unknown'))
  class Odd extends FakeWorker { postMessage() { queueMicrotask(()=>this.onmessageerror?.()) } }
  vi.stubGlobal('Worker',Odd)
  await expect(openFile(new Blob([]))).rejects.toEqual(failing('unknown'))
  vi.stubGlobal('Worker',class { constructor() { throw new Error('no workers') } })
  await expect(makeFile('a')).rejects.toEqual(failing('unknown'))
})

it('hands a file over by download, or by the share sheet on a touch device',async()=>{
  const link={click:vi.fn(),href:'',download:''}
  vi.stubGlobal('document',{createElement:()=>link})
  vi.stubGlobal('URL',{createObjectURL:()=>'blob:x',revokeObjectURL:vi.fn()})
  vi.stubGlobal('matchMedia',()=>({matches:false}))
  vi.useFakeTimers()
  const blob=new Blob(['x'])
  expect(await giveFile(blob,'Home.dominikraft')).toBe('saved')
  expect(link).toMatchObject({download:'Home.dominikraft',href:'blob:x'})
  expect(link.click).toHaveBeenCalledOnce()
  expect(URL.revokeObjectURL).not.toHaveBeenCalled()
  vi.advanceTimersByTime(60000)
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:x')
  const share=vi.fn().mockResolvedValue(undefined), phone={canShare:()=>true,share}
  vi.stubGlobal('navigator',phone) // a laptop that could share still gets a download
  expect(await giveFile(blob,'Home.dominikraft')).toBe('saved')
  vi.stubGlobal('matchMedia',(q:string)=>({matches:q==='(pointer: coarse)'}))
  expect(await giveFile(blob,'Home.dominikraft')).toBe('shared')
  share.mockRejectedValue(Object.assign(new Error('closed'),{name:'AbortError'}))
  expect(await giveFile(blob,'Home.dominikraft')).toBe('cancelled')
  share.mockRejectedValue(Object.assign(new Error('late'),{name:'NotAllowedError'}))
  expect(await giveFile(blob,'Home.dominikraft')).toBe('saved')
  vi.stubGlobal('navigator',{...phone,standalone:true})
  expect(await giveFile(blob,'Home.dominikraft')).toBe('again')
  vi.stubGlobal('navigator',{canShare:()=>false,share})
  expect(await giveFile(blob,'Home.dominikraft')).toBe('saved')
  vi.useRealTimers()
})
