import { guest, type Who } from './people'
import type { Chunk } from './core/chunk'
import type { Mesh } from './core/mesh'
import type { Controls, Effect, Info, View } from './game'

export type Generated = Pick<Chunk,'cx'|'cz'|'ids'|'meta'>
export type Job = {type:'start'; who:Who; from?:string; info:Info; resume:boolean; ports:MessagePort[]; distance:number; takeover:boolean}
  | {type:'bag'; action:import('./core/inventory').Action}
  | {type:'swap'; action:'trade'|'close'; index?:number}
  | {type:'tick'; controls:Controls} | {type:'radius'; distance:number}
  | {type:'open'|'finish'|'close'|'camera'} | {type:'save'; tag?:number} | {type:'active'; active:boolean}
export type Result = {type:'mesh'; cx:number; cz:number; mesh:Mesh}
  | {type:'remove'; cx:number; cz:number}
  | {type:'ready'; view:View; yaw:number; pitch:number}
  | {type:'refresh';view:View}
  | {type:'view'; view:View} | {type:'effect'; effect:Effect}
  | {type:'saved'|'failed'; tags?:number[]}
  | {type:'opened'|'finished'|'closed'|'error'|'busy'|'moved'}

// The simulation owns its neighbours and asks generators directly over ports.
// Only finished mesh buffers cross the UI thread.
export class Pool {
  private simulation = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  private generators: Worker[] = []
  private closed = false
  constructor(info:Info,resume:boolean,distance:number,receive:(r:Result)=>void,takeover=false,who:Who=guest,from?:string) {
    const ports:MessagePort[] = []
    const fail = () => { if (!this.closed) receive({type:'error'}) }
    this.simulation.onerror = fail
    this.simulation.onmessage = ({data}:MessageEvent<Result>) => {
      if (data.type==='closed' || this.closed && (data.type==='finished' || data.type==='moved')) this.simulation.terminate()
      if (!this.closed) receive(data)
    }
    const count = Math.min(3,Math.max(1,Math.floor((navigator.hardwareConcurrency || 4)/2)-1))
    for (let i=0;i<count;i++) {
      const generator = new Worker(new URL('./generate.ts', import.meta.url), { type: 'module' })
      generator.onerror = fail
      this.generators.push(generator)
      const {port1,port2} = new MessageChannel()
      generator.postMessage({port:port1,seed:info.seed,version:info.version ?? 1},[port1])
      ports.push(port2)
    }
    this.simulation.postMessage({type:'start',who,from,info,resume,distance,ports,takeover} satisfies Job,ports)
  }
  send(job:Job) { if (!this.closed) this.simulation.postMessage(job) }
  dispose(save:boolean) {
    if (this.closed) return
    this.closed = true
    for (const g of this.generators) g.terminate()
    if (save) this.simulation.postMessage({type:'close'} satisfies Job)
    else this.simulation.terminate()
  }
}
