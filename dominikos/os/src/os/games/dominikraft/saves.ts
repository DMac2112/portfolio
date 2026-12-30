import type { Info } from './game'
import type { Character, Common, Save } from './people'
import type { Survival } from './survival'
import { lockWorld } from './world-lock'

export type { Save } from './people'
type Header=Omit<Save,'chunks'>
interface Legacy {
  info:Info
  state:Omit<Character,'name'|'seen'|'survival'> & Omit<Common,'things'> & {survival?:Survival}
  chunks?:Save['chunks']
}

function header(record:Header|Legacy):Header {
  if (!('state' in record)) return record
  const {info,state}=record
  const {time,weather,creatures,survival,...fields}=state
  const guest:Character={...fields,name:'Guest',seen:info.updated}
  const world:Common={time,weather,creatures}
  if (survival) {
    const {entities=[],chests={},kilns={},...personal}=survival
    world.things={entities,chests,kilns}
    guest.survival=personal
  }
  return {info,world,people:{guest}}
}

export function peopleIn(id:string) {
  return transaction(['saves'],'readonly',tx=>{
    const req=tx.objectStore('saves').get(id)
    return ()=>req.result ? Object.entries(header(req.result).people).map(([id,{name,seen}])=>({id,name,seen})) : []
  })
}

export interface Areas {
  keys:Set<string>
  read:(key:string)=>Promise<Uint8Array | undefined>
}
export class StorageNotice extends Error {
  constructor(message:string,public code?:'open-elsewhere'|'no-room') { super(message) }
}
const OPEN_ELSEWHERE=()=>new StorageNotice('This world is open in another tab.','open-elsewhere')

let connection: Promise<IDBDatabase> | undefined
function database() {
  if (connection) return connection
  const opening = new Promise<IDBDatabase>((resolve,reject)=>{
    const req = indexedDB.open('dominikraft',2)
    req.onupgradeneeded = e => {
      if (!e.oldVersion) {
        req.result.createObjectStore('worlds')
        req.result.createObjectStore('saves')
      }
      req.result.createObjectStore('chunks')
    }
    const reset = () => { if (connection===opening) connection=undefined }
    req.onblocked = () => { reset(); reject(new StorageNotice('Close older Dominikraft tabs and try again.')) }
    req.onerror = () => { reset(); reject(req.error) }
    req.onsuccess = () => {
      const db=req.result
      if (connection!==opening) { db.close(); return }
      db.onversionchange = () => { reset(); db.close() }
      db.onclose = reset
      resolve(db)
    }
  })
  connection=opening
  return opening
}

async function transaction<T>(stores:string[],mode:IDBTransactionMode,run:(tx:IDBTransaction)=>()=>T) {
  const db=await database()
  return new Promise<T>((resolve,reject)=>{
    const tx=db.transaction(stores,mode)
    tx.onabort=()=>reject(tx.error ?? new Error('Save aborted'))
    try {
      const result=run(tx)
      tx.oncomplete=()=>resolve(result())
    } catch (error) {
      // A synchronous put failure must roll back earlier requests too.
      tx.onabort=()=>reject(error)
      tx.abort()
    }
  })
}

const BEFORE='~before'
export type Listed=Info & {before?:number}

export const list = () => transaction(['worlds'],'readonly',tx=>{
  const req=tx.objectStore('worlds').getAll()
  return ():Listed[]=>{
    const all=req.result as Info[]
    const copies=new Map(all.filter(w=>w.id.endsWith(BEFORE)).map(w=>[w.id.slice(0,-BEFORE.length),w.updated]))
    return all.filter(w=>!w.id.endsWith(BEFORE)).map(w=>copies.has(w.id) ? {...w,before:copies.get(w.id)} : w)
  }
})

const range = (id:string) => IDBKeyRange.bound([id],[id,[]])
function readArea(id:string,k:string) {
  return transaction(['chunks'],'readonly',tx=>{
    const req=tx.objectStore('chunks').get([id,k])
    return ()=>req.result as Uint8Array | undefined
  })
}

function put(tx:IDBTransaction,id:string,{info,world,people,chunks}:Save) {
  const areas=tx.objectStore('chunks')
  for (const [k,bytes] of chunks) areas.put(bytes,[id,k])
  tx.objectStore('saves').put({info,world,people},id)
  tx.objectStore('worlds').put(info,id)
}

export function areasFor(id:string):Areas {
  return {keys:new Set(),read:k=>readArea(id,k)}
}

const stores=['worlds','saves','chunks']
function dropFrom(tx:IDBTransaction,id:string) {
  tx.objectStore('chunks').delete(range(id))
  tx.objectStore('saves').delete(id)
  tx.objectStore('worlds').delete(id)
}
export function load(id:string) {
  return transaction(stores,'readwrite',tx=>{
    const req=tx.objectStore('saves').get(id)
    const areas=areasFor(id)
    req.onsuccess=()=>{
      const save:Header|Legacy|undefined=req.result
      if (!save) return
      // Only this world's first open pays for splitting a legacy record.
      if ('state' in save && save.chunks) {
        put(tx,id,{...header(save),chunks:save.chunks})
        areas.keys=new Set(save.chunks.keys())
      } else {
        if ('state' in save) tx.objectStore('saves').put(header(save),id)
        const keys=tx.objectStore('chunks').getAllKeys(range(id))
        keys.onsuccess=()=>{
          for (const [,k] of keys.result as [string,string][]) areas.keys.add(k)
        }
      }
    }
    return ()=>req.result ? {...header(req.result),areas} : undefined
  })
}

export const PATIENCE=20_000
/** A browser that never answers must end as a failed save, or the world would quietly stay unsaved from then on. */
async function answered<T>(work:(hold:(tx:IDBTransaction)=>void)=>Promise<T>) {
  let tx:IDBTransaction|undefined, timer:ReturnType<typeof setTimeout>|undefined
  const silence=new Promise<never>((_,reject)=>{
    const wait=()=>{
      const since=Date.now()
      timer=setTimeout(()=>{
        if (Date.now()-since>PATIENCE*1.5) return wait() // the device was asleep, not the storage
        connection=undefined
        reject(new Error('The storage does not answer'))
        try { tx?.abort() } catch { /* it ended in this very moment */ }
      },PATIENCE)
    }
    wait()
  })
  try { return await Promise.race([work(t=>{ tx=t }),silence]) } finally { clearTimeout(timer) }
}

export async function write(id:string,save?:Save) {
  if (save) return answered(hold=>transaction(stores,'readwrite',tx=>{
    hold(tx)
    put(tx,id,save)
    return ()=>{}
  }))
  // Deleting an open world would strand its unloaded terrain in another tab.
  const lock=await lockWorld(id)
  if (!lock) throw OPEN_ELSEWHERE()
  try {
    await transaction(stores,'readwrite',tx=>{
      dropFrom(tx,id)
      dropFrom(tx,id+BEFORE)
      return ()=>{}
    })
  } finally { lock.release() }
}

/** One world as a whole, header and every area from a single read, so a save in between cannot mix two states. */
export function whole(id:string) {
  return transaction(['saves','chunks'],'readonly',tx=>{
    const req=tx.objectStore('saves').get(id)
    const chunks=new Map<string,Uint8Array>()
    req.onsuccess=()=>{
      const record:Header|Legacy|undefined=req.result
      if (!record || 'state' in record && record.chunks) return
      const areas=tx.objectStore('chunks')
      const keys=areas.getAllKeys(range(id))
      keys.onsuccess=()=>{
        for (const key of keys.result as [string,string][]) {
          const area=areas.get(key)
          area.onsuccess=()=>{ chunks.set(key[1],area.result) }
        }
      }
    }
    return ():Save | undefined=>{
      const record:Header|Legacy|undefined=req.result
      if (!record) return undefined
      return 'state' in record && record.chunks ? {...header(record),chunks:new Map(record.chunks)} : {...header(record),chunks}
    }
  })
}

function notice(error:unknown) {
  if (error instanceof StorageNotice) return error
  if ((error as {name?:string} | undefined)?.name==='QuotaExceededError')
    return new StorageNotice('There is not enough room in this browser for this world.','no-room')
  return error instanceof Error ? error : new Error('Save aborted')
}

// All or nothing: any failure inside aborts the whole transaction.
async function everything<T>(run:(tx:IDBTransaction,fail:(error:unknown)=>void)=>()=>T) {
  const db=await database()
  return new Promise<T>((resolve,reject)=>{
    const tx=db.transaction(stores,'readwrite')
    let failure:unknown
    const fail=(error:unknown)=>{
      failure??=error
      try { tx.abort() } catch { /* already finished */ }
    }
    tx.onabort=()=>reject(notice(failure ?? tx.error))
    let result=()=>undefined as T
    try { result=run(tx,fail) } catch (error) { fail(error) }
    tx.oncomplete=()=>resolve(result())
  })
}

const LONGEST=54
function another(name:string,taken:Set<string>) {
  for (let n=2;;n++) {
    const tail=' '+n
    const base=Array.from(name).slice(0,LONGEST-tail.length).join('').trimEnd()
    if (!taken.has((base+tail).toLowerCase())) return base+tail
  }
}

/** Puts a world from a file into the browser, all of it or nothing. */
export async function bring(save:Save,how:'new'|'replace'|'both'):Promise<Info> {
  if (how==='replace') {
    const lock=await lockWorld(save.info.id)
    if (!lock) throw OPEN_ELSEWHERE()
    try {
      return await everything((tx)=>{
        tx.objectStore('chunks').delete(range(save.info.id))
        put(tx,save.info.id,save)
        return ()=>save.info
      })
    } finally { await lock.release() }
  }
  return everything((tx,fail)=>{
    let info=save.info
    const names=tx.objectStore('worlds')
    if (how==='new') {
      const here=names.get(info.id)
      here.onsuccess=()=>{
        if (here.result) fail(new StorageNotice('A world with this id is already in this browser.'))
        else try { put(tx,info.id,save) } catch (error) { fail(error) }
      }
    } else {
      const all=names.getAll()
      all.onsuccess=()=>{
        const taken=new Set((all.result as Info[]).map(w=>w.name.toLowerCase()))
        info={...save.info,id:crypto.randomUUID(),name:another(save.info.name,taken)}
        try { put(tx,info.id,{...save,info}) } catch (error) { fail(error) }
      }
    }
    return ()=>info
  })
}

/** Copies every stored part of one world to another id inside this transaction. */
function copyWorld(tx:IDBTransaction,from:string,to:string,fail:(error:unknown)=>void,done:(found:boolean)=>void) {
  const saves=tx.objectStore('saves')
  const areas=tx.objectStore('chunks')
  const here=saves.get(from)
  here.onsuccess=()=>{
    try {
      const record=here.result as {info:Info} | undefined
      if (!record) return done(false)
      done(true)
      // Whatever an older copy at the target had is replaced, not mixed.
      dropFrom(tx,to)
      saves.put(record,to)
      tx.objectStore('worlds').put({...record.info,id:to},to)
      const keys=areas.getAllKeys(range(from))
      keys.onsuccess=()=>{
        for (const key of keys.result as [string,string][]) {
          const area=areas.get(key)
          area.onsuccess=()=>{ try { areas.put(area.result,[to,key[1]]) } catch (error) { fail(error) } }
        }
      }
    } catch (error) { fail(error) }
  }
}

/** Keeps a full copy of the saved world as it is now, replacing an older copy. False when there is no such world. */
export function keepBefore(id:string):Promise<boolean> {
  return everything((tx,fail)=>{
    let found=false
    copyWorld(tx,id,id+BEFORE,fail,f=>{ found=f })
    return ()=>found
  })
}

/** Puts the copy back as the world and removes the copy, only while no tab has the world open. */
export async function goBack(id:string):Promise<'done'|'open-elsewhere'|'none'> {
  const lock=await lockWorld(id)
  if (!lock) return 'open-elsewhere'
  try {
    return await everything((tx,fail)=>{
      let result:'done'|'none'='none'
      const from=id+BEFORE
      const saves=tx.objectStore('saves')
      const here=saves.get(from)
      here.onsuccess=()=>{
        try {
          const record=here.result as {info:Info} | undefined
          if (!record) return
          result='done'
          const areas=tx.objectStore('chunks')
          const keys=areas.getAllKeys(range(from))
          dropFrom(tx,id)
          saves.put(record,id)
          tx.objectStore('worlds').put(record.info,id)
          keys.onsuccess=()=>{
            for (const key of keys.result as [string,string][]) {
              const area=areas.get(key)
              area.onsuccess=()=>{ try { areas.put(area.result,[id,key[1]]) } catch (error) { fail(error) } }
            }
            // The copy goes only after its areas were read.
            dropFrom(tx,from)
          }
        } catch (error) { fail(error) }
      }
      return ()=>result
    })
  } finally { await lock.release() }
}
