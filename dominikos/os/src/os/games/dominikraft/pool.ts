import { guest, type Who } from './people'
import type { Chunk } from './core/chunk'
import type { Mesh } from './core/mesh'
import type { Controls, Effect, Info, View } from './game'

import type { Happening } from './net/line'

export type Generated = Pick<Chunk,'cx'|'cz'|'ids'|'meta'>
export type Job = {type:'start'; who:Who; from?:string; info:Info; resume:boolean; ports:MessagePort[]; distance:number; takeover:boolean}
  | {type:'join';who:Who;distance:number;line:number}
  | {type:'together'|'cut'|'bye'|'remove';line:number}
  | {type:'receive';line:number;bytes:Uint8Array}
  | {type:'carrier';line:number;ready:boolean}
  | {type:'ports';ports:MessagePort[]}
  | {type:'bag'; action:import('./core/inventory').Action}
  | {type:'swap'; action:'trade'|'close'; index?:number}
  | {type:'tick'; controls:Controls} | {type:'radius'; distance:number}
  | {type:'open'|'finish'|'close'|'camera'} | {type:'save'; tag?:number} | {type:'active'; active:boolean}
export type Result = {type:'mesh'; cx:number; cz:number; mesh:Mesh}
  | {type:'generate';info:Info}
  | {type:'send';line:number;bytes:Uint8Array}
  | {type:'happen';line:number;h:Happening}
  | {type:'remove'; cx:number; cz:number}
  | {type:'ready'; view:View; yaw:number; pitch:number}
  | {type:'refresh';view:View}
  | {type:'view'; view:View; answered?:number} | {type:'effect'; effect:Effect}
  | {type:'saved'|'failed'; tags?:number[]}
  | {type:'opened'|'finished'|'closed'|'error'|'busy'|'moved'}

// The simulation owns its neighbours and asks generators directly over ports.
// Only finished mesh buffers cross the UI thread.
export class Pool {
  private simulation = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  private generators: Worker[] = []
  private closed = false
  constructor(info:Info|undefined,resume:boolean,distance:number,receive:(r:Result)=>void,takeover=false,who:Who=guest,from?:string) {
    const fail = () => { if (!this.closed) receive({type:'error'}) }
    this.simulation.onerror = fail
    this.simulation.onmessage = ({data}:MessageEvent<Result>) => {
      if (data.type==='closed' || this.closed && (data.type==='finished' || data.type==='moved')) this.simulation.terminate()
      if (__TOGETHER__ && !this.closed && data.type==='generate') {
        const ports=this.generate(data.info,fail)
        this.simulation.postMessage({type:'ports',ports} satisfies Job,ports)
      }
      if (!this.closed || __TOGETHER__ && data.type==='send') receive(data)
    }
    if (info) {
      const ports=this.generate(info,fail)
      this.simulation.postMessage({type:'start',who,from,info,resume,distance,ports,takeover} satisfies Job,ports)
    } else if (__TOGETHER__) this.send({type:'join',who,distance,line:1})
  }
  private generate(info:Info,fail:()=>void) {
    const ports:MessagePort[] = []
    const count = Math.min(3,Math.max(1,Math.floor((navigator.hardwareConcurrency || 4)/2)-1))
    for (let i=0;i<count;i++) {
      const generator = new Worker(new URL('./generate.ts', import.meta.url), { type: 'module' })
      generator.onerror = fail
      this.generators.push(generator)
      const {port1,port2} = new MessageChannel()
      generator.postMessage({port:port1,seed:info.seed,version:info.version ?? 1},[port1])
      ports.push(port2)
    }
    return ports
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
