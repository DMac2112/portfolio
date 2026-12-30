import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Chunk } from './core/chunk'
import { Game, neutral } from './game'
import { MemoryDB } from './memory-db.test-helper'
import type { Job, Result } from './pool'
import { lockWorld } from './world-lock'

const info={id:'worker-test',name:'Home',seed:7,building:true,updated:1}
const game=new Game(info,{x:0,y:70,z:0})
game.join('guest','Guest')
const snapshot=game.snapshot()
let db:MemoryDB
let ports:MessagePort[]=[]

beforeEach(()=>{
  db=new MemoryDB()
  db.install()
  db.records.set('saves:"worker-test"',{info,...snapshot})
  let held:Promise<void> | undefined
  vi.stubGlobal('navigator',{locks:{
    async request(name:string,options:LockOptions,grant:(lock:unknown)=>Promise<void>) {
      expect(name).toBe('dominikraft:'+info.id)
      if (held && options.ifAvailable) return grant(null)
      if (held) await Promise.race([held,new Promise((_,reject)=>{
        options.signal?.addEventListener('abort',()=>reject(new Error('Cancelled')))
      })])
      held=grant({name})
      await held
      held=undefined
    },
  }})
})
afterEach(()=>{
  ports.forEach(p=>p.close())
  ports=[]
  vi.unstubAllGlobals()
})

async function worker(who={id:'guest',name:'Guest'},from?:string) {
  vi.resetModules()
  const events:Result['type'][]=[]
  const messages:Result[]=[]
  const listeners=new Map<string,()=>void>()
  const scope={
    onmessage:undefined as unknown as (e:{data:Job})=>void,
    postMessage:(message:Result)=>{
      const {type}=message
      messages.push(message)
      events.push(type)
      listeners.get(type)?.()
    },
  }
  vi.stubGlobal('self',scope)
  await import('./worker')
  const {port1,port2}=new MessageChannel()
  ports.push(port1,port2)
  port2.onmessage=({data:[cx,cz]})=>{
    const {ids,meta}=new Chunk(cx,cz)
    port2.postMessage({cx,cz,ids,meta})
  }
  const send=(data:Job)=>scope.onmessage({data})
  const next=(type:Result['type'])=>new Promise<void>(resolve=>listeners.set(type,resolve))
  send({type:'start',who,from,resume:true,info,ports:[port1],distance:0,takeover:false})
  return {send,next,events,messages}
}

it('reports busy before opening storage',async()=>{
  const owner=await lockWorld(info.id)
  try {
    const w=await worker()
    if (!w.events.length) await w.next('busy')
    expect(w.events).toEqual(['busy'])
    expect(db.onversionchange).toBeUndefined()
  } finally { await owner?.release() }
})

it.each(['finish','close'] as const)('coalesces requests and waits for both commits before %s',async type=>{
  const w=await worker()
  await w.next('ready')
  let commits=0
  db.beforeCommit=async()=>{
    if (++commits===1) {
      w.send({type:'tick',controls:neutral()})
      w.send({type:'save'})
      w.send({type:'save'})
      w.send({type})
    }
  }
  w.send({type:'save'})
  await w.next(type==='close'?'closed':'finished')
  expect(commits).toBe(2)
  expect(db.records.get('saves:"worker-test"')).toMatchObject({world:{time:1}})
  expect(db.writes).toHaveLength(4)
})

it('refuses a failed handover, then commits before releasing and fences off the old writer',async()=>{
  const w=await worker()
  await w.next('ready')
  w.send({type:'tick',controls:neutral()})
  db.abortNext=true
  db.beforeCommit=async()=>{
    db.beforeCommit=undefined
    w.send({type:'tick',controls:neutral()})
  }
  expect(await lockWorld(info.id,true,()=>{})).toBeUndefined()
  expect(w.events).toContain('failed')
  expect(w.events.filter(type=>type==='view')).toHaveLength(2)
  expect(w.events).not.toContain('moved')
  const owner=await lockWorld(info.id,true,()=>{})
  try {
    expect(owner).toBeDefined()
    expect(db.records.get('saves:"worker-test"')).toMatchObject({world:{time:2}})
    if (!w.events.includes('moved')) await w.next('moved')
    db.writes=[]
    w.send({type:'save'})
    w.send({type:'close'})
    await new Promise(resolve=>setTimeout(resolve,0))
    expect(db.writes).toEqual([])
  } finally { await owner?.release() }
})

it('persists a legacy boundary before ready and keeps the saved one on a stale menu resume',async()=>{
  const legacy={...info,wall:undefined}
  db.records.set('saves:"worker-test"',{info:legacy,...snapshot})
  db.records.set('chunks:["worker-test","-75,0"]',new Uint8Array())
  const w=await worker()
  await w.next('ready')
  expect(db.records.get('saves:"worker-test"')).toMatchObject({info:{wall:{x0:-77}}})
  w.send({type:'close'})
  await w.next('closed')
  const next=await worker()
  await next.next('ready')
  next.send({type:'close'})
  await next.next('closed')
  expect(db.records.get('saves:"worker-test"')).toMatchObject({info:{wall:{x0:-77}}})
})

it('only reports opened after a successful write, even while paused',async()=>{
  const w=await worker()
  await w.next('ready')
  w.send({type:'active',active:false})
  db.abortNext=true
  w.send({type:'open'})
  await w.next('failed')
  expect(w.events).not.toContain('opened')
  expect(db.records.get('saves:"worker-test"')).not.toMatchObject({info:{open:true}})
  w.send({type:'open'})
  await w.next('opened')
  expect(db.records.get('saves:"worker-test"')).toMatchObject({info:{open:true}})
  w.send({type:'close'})
  await w.next('closed')
})

const record=()=>db.records.get('saves:"worker-test"') as {info:{open?:boolean;copied?:number}}

it('stamps copied and takes the wall down, also when a file is made twice',async()=>{
  const w=await worker()
  await w.next('ready')
  w.send({type:'open'})
  await w.next('opened')
  const first=record().info.copied
  expect(first).toBeGreaterThan(0)
  expect(record().info.open).toBe(true)
  await new Promise(resolve=>setTimeout(resolve,5))
  w.events.length=0
  w.send({type:'open'})
  await w.next('opened')
  expect(record().info.copied).toBeGreaterThan(first!)
  expect(record().info.open).toBe(true)
  expect(w.events.filter(type=>type==='opened')).toHaveLength(1)
  w.send({type:'close'})
  await w.next('closed')
  expect(record().info.copied).toBeGreaterThan(first!)
})

it('stamps copied when a file is made while an ordinary save is under way',async()=>{
  const w=await worker()
  await w.next('ready')
  let commits=0
  db.beforeCommit=async()=>{ if (++commits===1) w.send({type:'open'}) }
  w.send({type:'save'})
  await w.next('opened')
  expect(commits).toBe(2)
  expect(record().info).toMatchObject({open:true,copied:expect.any(Number)})
})

it('keeps the wall and the old copied mark when the save for a file fails',async()=>{
  const w=await worker()
  await w.next('ready')
  w.send({type:'open'})
  await w.next('opened')
  const first=record().info.copied
  w.events.length=0
  db.abortNext=true
  w.send({type:'open'})
  await w.next('failed')
  expect(w.events).not.toContain('opened')
  expect(record().info.copied).toBe(first)
  w.send({type:'close'})
  await w.next('closed')
  expect(record().info.copied).toBe(first)
})

it('does not mark a world as copied when the first file save fails',async()=>{
  const w=await worker()
  await w.next('ready')
  db.abortNext=true
  w.send({type:'open'})
  await w.next('failed')
  expect(record().info.copied).toBeUndefined()
  expect(record().info.open).not.toBe(true)
  w.send({type:'save'})
  w.send({type:'close'})
  await w.next('closed')
  expect(record().info.copied).toBeUndefined()
  expect(record().info.open).not.toBe(true)
})

it('answers a numbered save only after a write that started after it was asked for',async()=>{
  const w=await worker()
  await w.next('ready')
  let commits=0
  db.beforeCommit=async()=>{ if (++commits===1) w.send({type:'save',tag:7}) }
  w.send({type:'save',tag:6})
  await w.next('saved')
  expect(commits).toBe(2)
  expect(w.messages.filter(m=>m.type==='saved')).toEqual([{type:'saved',tags:[6,7]}])
  db.beforeCommit=undefined
  db.abortNext=true
  w.send({type:'save',tag:8})
  await w.next('failed')
  expect(w.messages.filter(m=>m.type==='failed')).toEqual([{type:'failed',tags:[8]}])
})
