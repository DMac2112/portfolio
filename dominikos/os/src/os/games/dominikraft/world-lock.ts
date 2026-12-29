export interface WorldLock {
  release:()=>Promise<void>
  refuse:()=>void
}

// Queue behind the writer. Stealing the lock would also steal its last save.
export function lockWorld(id:string,takeover=false,onTake?:()=>void) {
  const locks=globalThis.navigator?.locks
  if (!id || !locks) return Promise.resolve<WorldLock>({release:async()=>{},refuse:()=>{}})
  return new Promise<WorldLock | undefined>((resolve,reject)=>{
    const name='dominikraft:'+id
    const channel=onTake && typeof BroadcastChannel!=='undefined' ? new BroadcastChannel(name) : undefined
    const cancel=new AbortController()
    const timeout=takeover ? setTimeout(()=>cancel.abort(),15000) : undefined
    if (channel) channel.onmessage=({data})=>{ if (data==='refused') cancel.abort() }
    const options=takeover ? {signal:cancel.signal} : {ifAvailable:true}
    const done=locks.request(name,options,lock=>{
      clearTimeout(timeout)
      if (!lock) { channel?.close(); resolve(undefined); return }
      if (channel) channel.onmessage=({data})=>{ if (data==='take') onTake?.() }
      return new Promise<void>(unlock=>resolve({
        refuse:()=>channel?.postMessage('refused'),
        release:async()=>{ channel?.close(); unlock(); await done },
      }))
    })
    done.catch(error=>{
      clearTimeout(timeout)
      channel?.close()
      if (cancel.signal.aborted) resolve(undefined)
      else reject(error)
    })
    if (takeover) channel?.postMessage('take')
  })
}
