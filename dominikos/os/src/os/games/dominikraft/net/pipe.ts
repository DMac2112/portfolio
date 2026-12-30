import { random } from '../core/noise'
import type { Link } from './wire'

type Endpoint=Pick<Link,'receive'|'cut'>
type Delivery={at:number;bytes:Uint8Array;toHost:boolean}

/** Fake milliseconds, one-way latency. Jitter never reorders reliable traffic. */
export class Pipe {
  private time=0
  private resume=0
  private queue:Delivery[]=[]
  private last=[0,0]
  private rng:()=>number
  private host?:Endpoint
  private friend?:Endpoint
  toHost=0
  toFriend=0
  constructor(public delay=0,public jitter=0,seed=1) { this.rng=random(seed) }
  now=()=>this.time
  connect(host:Endpoint,friend:Endpoint) { this.host=host; this.friend=friend }
  fromHost=(b:Uint8Array)=>this.push(b,false)
  fromFriend=(b:Uint8Array)=>this.push(b,true)
  private push(b:Uint8Array,toHost:boolean) {
    if (!this.host || !this.friend) return false
    const at=this.last[+toHost]=Math.max(this.time,this.last[+toHost],this.time+this.delay+(2*this.rng()-1)*this.jitter)
    this.queue.push({at,bytes:b.slice(),toHost})
    if (toHost) this.toHost+=b.length
    else this.toFriend+=b.length
    return true
  }
  pause(ms:number) { this.resume=this.time+ms }
  advance(ms=50) {
    const end=this.time+ms
    while (this.queue.length && this.resume<=end) {
      let i=0
      for (let j=1;j<this.queue.length;j++) if (this.queue[j].at<this.queue[i].at) i=j
      if (this.queue[i].at>end) break
      const [d]=this.queue.splice(i,1)
      this.time=Math.max(this.time,this.resume,d.at)
      ;(d.toHost?this.host:this.friend)?.receive(d.bytes)
    }
    this.time=end
  }
  cut() {
    this.queue=[]; this.last=[0,0]; this.resume=0
    this.host?.cut(); this.friend?.cut()
    this.host=this.friend=undefined
  }
}
