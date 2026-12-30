import { STEP, type View } from './game'
import type { Sprite } from './entities'
import type { Vec3 } from './core/chunk'
import { DIG_IMPACT_MS, type HandAction } from './render/hand'

const smooth = (t:number) => t*t*(3-2*t)
const approach = (a:number,b:number,d:number) => a+Math.max(-d,Math.min(d,b-a))

/** Sample at the simulation cadence, 25 ms behind the expected tick delivery.
 * A packet arriving early or late never restarts the interpolation. */
export class Playback<T> {
  private queue:T[]=[]
  private phase=-STEP-.025
  constructor(public from:T) {}
  push(value:T) { this.queue.push(value) }
  replace(value:T) {
    if (this.queue.length) this.queue[this.queue.length-1]=value
    else this.from=value
  }
  advance(dt:number) {
    this.phase+=dt
    while (this.phase>=STEP && this.queue.length) {
      this.from=this.queue.shift()!
      this.phase-=STEP
    }
    // A long stall exhausts the buffer. Never extrapolate through a wall.
    this.phase=Math.min(this.phase,.025+this.queue.length*STEP)
    return {old:this.from,v:this.queue[0]??this.from,t:Math.max(0,this.phase/STEP)}
  }
}

type CameraState=Pick<View,'eye'|'sprint'|'sneaking'|'grounded'|'flying'|'bob'>
export class CameraMotion {
  private rise=0
  private crouch=0
  private sprint=0
  private last?:CameraState
  private stride=0
  walking=0
  landingAt?:number
  sample(old:CameraState,v:CameraState,t:number,dt:number,now:number,reduced:boolean,sway:boolean) {
    const mix=(a:number,b:number)=>a+(b-a)*t
    const floor=(s:CameraState)=>s.eye.y+(s.sneaking?.35:0)
    const dy=floor(v)-floor(old)
    const step=v.grounded && old.grounded && !v.flying && Math.abs(dy)<=1.01 && Math.abs(dy)>.001
    if (!this.last) this.crouch=+old.sneaking
    if (t>0 && this.last!==v) {
      if (step) this.rise+=dy
      if (v.grounded && !old.grounded && !old.flying) this.landingAt=now
      this.last=v
    }
    this.rise=approach(this.rise,0,dt*6)
    this.crouch=approach(this.crouch,+v.sneaking,dt/.2)
    this.sprint=approach(this.sprint,+v.sprint,dt/.2)
    this.walking=approach(this.walking,v.bob && v.grounded?1:0,dt*10)
    if (v.bob) this.stride=mix(old.bob,v.bob)
    const bob=sway && !reduced ? Math.sin(this.stride*2)*.018*this.walking : 0
    const y=reduced?mix(old.eye.y,v.eye.y):
      (step && t>0?floor(v):mix(floor(old),floor(v)))-this.rise-.35*smooth(this.crouch)+bob
    return {eye:{x:mix(old.eye.x,v.eye.x),y,z:mix(old.eye.z,v.eye.z)},
      zoom:reduced?1:1+.1*smooth(this.sprint)}
  }
}

/** Press prediction and worker confirmation share a stroke and one contact time. */
export class Stroke {
  action:HandAction=null
  actionAt=-Infinity
  private last:HandAction=null
  private primed=false
  press(intent:HandAction,priming:boolean,now:number,dtMs:number) {
    if (intent && (intent!==this.last || (!priming && now-this.actionAt>=250))) {
      this.action=intent
      this.actionAt=now-dtMs
    }
    if (priming) this.actionAt=Math.max(this.actionAt,now-55)
    if (this.primed && !intent) { this.action=null; this.actionAt=now }
    this.primed=priming
    this.last=intent
  }
  confirm(action:HandAction,now:number) {
    if (this.action!==action || now-this.actionAt>DIG_IMPACT_MS+20) {
      this.action=action
      this.actionAt=now
    }
    return this.actionAt+DIG_IMPACT_MS
  }
}

export function pickupPosition(item:Sprite,eye:Vec3,ageMs:number):Sprite {
  const t=smooth(Math.min(1,ageMs/120))
  return {...item,x:item.x+(eye.x-item.x)*t,y:item.y+(eye.y-.85-item.y)*t,z:item.z+(eye.z-item.z)*t}
}
