import { vi } from 'vitest'

// Each transaction edits a private copy. Requests succeed before the commit can fail.
export class MemoryDB {
  records=new Map<string,unknown>()
  writes:string[]=[]
  reads:string[]=[]
  abortNext=false
  blocked=false
  beforeCommit?:()=>Promise<void>
  onversionchange?:()=>void
  close=vi.fn()
  createObjectStore=vi.fn()

  install() {
    vi.stubGlobal('IDBKeyRange',{bound:([id]:string[])=>({id})})
    vi.stubGlobal('indexedDB',{open:(_name:string,version:number)=>{
      const req={result:this} as unknown as IDBOpenDBRequest
      queueMicrotask(()=>{
        if (this.blocked) req.onblocked?.({} as IDBVersionChangeEvent)
        if (version===2) req.onupgradeneeded?.({oldVersion:1} as IDBVersionChangeEvent)
        req.onsuccess?.(new Event('success'))
      })
      return req
    }})
  }

  transaction(_stores:string[],mode:string) {
    const records=new Map(this.records)
    const requests:IDBRequest[]=[]
    function request(value:unknown) {
      const req={result:structuredClone(value)} as IDBRequest
      requests.push(req)
      return req
    }
    let aborted=false
    const tx={
      abort:()=>{ aborted=true },
      objectStore:(store:string)=>{
        const key=(k:unknown)=>store+':'+JSON.stringify(k)
        const keys=({id}:{id:string})=>[...records.keys()]
          .filter(k=>k.startsWith(store+':'))
          .map(k=>JSON.parse(k.slice(store.length+1)))
          .filter(k=>k[0]===id)
        return {
          get:(k:unknown)=>{ this.reads.push(key(k)); return request(records.get(key(k))) },
          getAll:()=>request([...records].filter(([k])=>k.startsWith(store+':')).map(([,v])=>v)),
          getAllKeys:(range:{id:string})=>request(keys(range)),
          put:(v:unknown,k:unknown)=>{
            this.writes.push(key(k))
            records.set(key(k),structuredClone(v))
          },
          delete:(k:string | {id:string})=>{
            if (typeof k==='string') records.delete(key(k))
            else for (const item of keys(k)) records.delete(key(item))
          },
        }
      },
    } as unknown as IDBTransaction
    queueMicrotask(async()=>{
      try {
        for (const req of requests) req.onsuccess?.(new Event('success'))
        if (mode==='readwrite') await this.beforeCommit?.()
      } catch { aborted=true }
      if (aborted || this.abortNext) {
        this.abortNext=false
        tx.onabort?.(new Event('abort'))
      } else {
        if (mode==='readwrite') this.records=records
        tx.oncomplete?.(new Event('complete'))
      }
    })
    return tx
  }
}
