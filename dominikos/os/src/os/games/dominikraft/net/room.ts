import { neutral, STEP, type Controls, type Game, type View } from '../game'
import type { Person } from '../person'
import type { Areas } from '../saves'
import type { Happening } from './line'
import { Host } from './host'
import { Friend } from './friend'

type Role =
  | { host:true; game:Game; local:Person; areas:Areas; edits:Map<string,Uint8Array> }
  | { host:false; name:string; start:(game:Game,person:Person)=>void }
type Events = {
  send:(bytes:Uint8Array,last?:boolean)=>boolean
  happen:(h:Happening)=>void
  effect:(e:import('../game').Effect)=>void
  frame:(answered:number)=>void
}
const now=()=>performance.now()
const period=STEP*1000

/** The page samples controls independently of the simulation. Keep the latest
 * movement, but fold any intervening presses into the same, single step. */
function combine(previous:Controls|undefined,c:Controls) {
  if (!previous) return c
  const next={...c}
  for (const k of ['jump','mine','place','pick','drop','toggleFlight'] as const) next[k] ||= previous[k]
  next.equip ||= previous.equip
  if (!c.mine && !c.place && (previous.mine || previous.place)) next.point=previous.point
  return next
}

export class Room {
  readonly host?:Host
  readonly friend?:Friend
  private heard=now()
  private quiet=false
  private joined=false
  private name=''
  private refused?:'name'|'version'
  private timer:ReturnType<typeof setInterval>
  private controls?:Controls
  private samples=0
  private get peer() { return this.host??this.friend! }

  constructor(private role:Role,private events:Events,private last=now()) {
    const common={
      now,
      onRefused:(why:'name'|'version')=>{ this.refused=why },
      onClosed:(why:'bye'|'broken'|'cut'|'removed')=>{
        clearInterval(this.timer)
        if (this.refused) events.happen({type:'refused',why:this.refused})
        else events.happen({type:'left',why,name:this.name})
      },
    }
    if (role.host) {
      this.host=new Host(role.game,events.send,{...common,areas:role.areas,edits:role.edits,
        id:role.local.id==='friend'?'visitor':'friend'})
    } else {
      this.friend=new Friend(events.send,{...common,onEffect:events.effect,onReady:game=>{
        this.name=this.friend!.hostName
        role.start(game,this.friend!.person!)
      }})
    }
    this.timer=setInterval(()=>this.advance(),period)
  }

  start() {
    if (!this.role.host) this.friend!.join(this.role.name)
  }
  entered() {
    if (this.joined || this.peer.closed) return
    this.joined=true
    this.events.happen({type:'joined',name:this.name})
  }
  receive(bytes:Uint8Array) {
    this.peer.receive(bytes)
    if (this.peer.closed) return
    this.heard=now()
    this.silence(false)
    if (this.host?.person && !this.joined) {
      this.name=this.host.person.name
      this.entered()
    }
  }
  private silence(on:boolean) {
    if (on===this.quiet) return
    this.quiet=on
    if (this.peer.person) this.peer.person.quiet=on
    this.events.happen({type:'quiet',on})
  }
  close(how:'bye'|'cut'|'broken'|'remove') {
    if (how==='remove') this.host?.remove()
    else this.peer[how]()
  }
  view():View { return this.role.host?this.role.local.view():this.friend!.view() }
  input(c:Controls) {
    this.controls=combine(this.controls,c)
    this.samples++
  }
  clear() { this.controls=undefined }
  get unanswered() { return this.samples }

  private advance() {
    const t=now(),due=Math.floor((t-this.last)/period)
    if (due<=0 || this.peer.closed) return
    this.last+=due*period
    try {
      if (this.joined && t-this.heard>=3000) this.silence(true)
      for (let i=0;i<Math.min(3,due) && !this.peer.closed;i++) {
        const c=this.controls
        this.controls=undefined
        if (this.role.host) {
          this.host!.tick(c?{[this.role.local.id]:c}:{},this.quiet)
        } else {
          const s=this.friend!.person?.state
          this.friend!.tick(c??(s?{...neutral(),selected:s.selected,yaw:s.yaw,pitch:s.pitch}:neutral()),this.quiet)
        }
        if (!this.peer.closed) {
          this.events.frame(this.samples)
          this.samples=0
        }
      }
    } catch { this.close('broken') }
  }
}
