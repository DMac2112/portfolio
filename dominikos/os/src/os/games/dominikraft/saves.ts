import type { Info, Progress } from './game'

export interface Save {
  info: Info
  state: Progress
  chunks: Map<string,Uint8Array>
}

// Keep the small title-screen index separate from compressed terrain. Commit both atomically.
let connection: Promise<IDBDatabase> | undefined
function database() {
  return connection ??= new Promise<IDBDatabase>((resolve,reject)=>{
    const req = indexedDB.open('dominikraft',1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore('worlds')
      req.result.createObjectStore('saves')
    }
    req.onerror = () => reject(req.error)
    req.onsuccess = () => resolve(req.result)
  })
}

async function read<T>(store:string,id?:string) {
  const db = await database()
  return new Promise<T>((resolve,reject)=>{
    const object = db.transaction(store).objectStore(store)
    const req = id ? object.get(id) : object.getAll()
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
export const list = () => read<Info[]>('worlds')
export const load = (id:string) => read<Save|undefined>('saves',id)
export async function write(id:string,save?:Save) {
  const db = await database()
  return new Promise<void>((resolve,reject)=>{
    const tx = db.transaction(['worlds','saves'],'readwrite')
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
    const worlds = tx.objectStore('worlds'), saves = tx.objectStore('saves')
    if (save) {
      worlds.put(save.info,id)
      saves.put(save,id)
    } else {
      worlds.delete(id)
      saves.delete(id)
    }
  })
}
