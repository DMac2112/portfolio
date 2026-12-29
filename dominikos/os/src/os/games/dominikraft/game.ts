import { B, BLOCKS } from './core/blocks'
import type { Vec3 } from './core/chunk'
import { body, move, physicsTick, type Body } from './core/physics'
import { raycast, type Hit } from './core/ray'
import { World } from './core/world'
import { boxes } from './core/shapes'
import { destroy, place } from './building'

export const STEP = 1/20
export interface Info {
  id: string; name: string; seed: number; building: boolean; updated: number
}
export interface Progress {
  position: Vec3; yaw: number; pitch: number; time: number; flying: boolean
  slots: number[]; counts: number[]; selected: number
}
export interface Controls {
  forward: number; right: number; yaw: number; pitch: number
  sprint: boolean; sneak: boolean; jump: boolean; toggleFlight: boolean
  mine: boolean; place: boolean; pick: boolean; drop: boolean
  selected: number; equip?: number
}
export interface View {
  eye: Vec3; hit: Hit|null; target: number; meta: number; underwater: boolean; sprint: boolean; flying: boolean
  day: number; cracks: number; bob: number; slots: number[]; counts: number[]; selected: number
}
export type Effect = { kind: 'break'|'place'|'dig'|'door'|'step'|'pickup'; id: number; at?: Vec3 }
export const starter = [B.grass,B.stone,B.oak_planks,B.bricks,B.glass,B.oak_stairs,B.oak_door,B.torch,B.water]
export const neutral = ():Controls => ({
  forward:0,right:0,yaw:0,pitch:0,sprint:false,sneak:false,jump:false,toggleFlight:false,
  mine:false,place:false,pick:false,drop:false,selected:0,
})
export function direction(yaw:number,pitch:number) {
  return {x:Math.sin(yaw)*Math.cos(pitch),y:Math.sin(pitch),z:-Math.cos(yaw)*Math.cos(pitch)}
}

export class Game {
  readonly world: World
  readonly player: Body
  readonly state: Progress
  private velocity = {x:0,y:0,z:0}
  private cracking = ''
  private cracks = 0
  private delay = 0
  private bob = 0
  private stride = 0
  private sprint = false
  private sneak = false

  constructor(readonly info:Info, spawn:Vec3, saved?:Progress, private effect:(e:Effect)=>void=()=>{}) {
    this.world = new World(info.seed)
    this.state = saved ?? {
      position:spawn,yaw:0,pitch:0,time:0,flying:false,selected:0,
      slots:info.building ? [...starter] : Array(9).fill(0),counts:Array(9).fill(0),
    }
    this.world.time = this.state.time
    this.player = body(this.state.position)
  }

  view():View {
    const {x,y,z} = this.player
    const {yaw,pitch,slots,counts,selected,flying} = this.state
    const eye = {x,y:y+(this.sneak ? 1.27 : 1.62),z}
    const hit = raycast(this.world,eye,direction(yaw,pitch),this.info.building ? 5 : 4.5)
    const a=Math.floor(x), b=Math.floor(eye.y), c=Math.floor(z)
    const underwater=this.world.get(a,b,c)===B.water &&
      (this.world.get(a,b+1,c)===B.water || eye.y-b<boxes(B.water,this.world.meta(a,b,c))[4]/16)
    return {eye,hit,target:hit ? this.world.get(hit.x,hit.y,hit.z) : 0,
      meta:hit ? this.world.meta(hit.x,hit.y,hit.z) : 0,slots,counts,selected,flying,bob:this.bob,sprint:this.sprint,cracks:this.cracks,
      day:(.18+this.world.time/24000)%1, underwater}
  }

  tick(c:Controls) {
    const p = this.player, s = this.state, v = this.velocity, w = this.world
    s.yaw = c.yaw
    s.pitch = c.pitch
    s.selected = c.selected
    if (this.info.building && c.toggleFlight) { s.flying = !s.flying; v.y = 0 }
    this.sneak = c.sneak && !s.flying
    this.sprint = c.sprint && !c.sneak && c.forward > 0
    const speed = s.flying ? 10.9 : this.sneak ? 1.3 : this.sprint ? 5.61 : 4.32
    const scale = speed*STEP/Math.max(1,Math.hypot(c.forward,c.right))
    const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw)
    v.x = (sin*c.forward+cos*c.right)*scale
    v.z = (sin*c.right-cos*c.forward)*scale
    // Do not walk over the edge of a chunk still in transit.
    if (!w.loaded(Math.floor(p.x+Math.sign(v.x)),Math.floor(p.z))) v.x = 0
    if (!w.loaded(Math.floor(p.x),Math.floor(p.z+Math.sign(v.z)))) v.z = 0
    if (!w.loaded(Math.floor(p.x+Math.sign(v.x)),Math.floor(p.z+Math.sign(v.z)))) v.z=0
    if (s.flying) v.y = (+c.jump-+c.sneak)*speed*STEP
    const travel = s.flying ? move(w,p,v) : physicsTick(w,p,v,c.jump,this.sneak)
    if (s.flying) p.fall = 0
    const walked = Math.hypot(travel.x,travel.z)
    if (p.grounded && !s.flying && walked > .001) {
      this.bob += walked*3.6
      this.stride += walked
      if (this.stride > 1.75) {
        this.stride = 0
        this.effect({kind:'step',id:w.get(Math.floor(p.x),Math.floor(p.y-.05),Math.floor(p.z))})
      }
    } else this.bob = 0
    s.position = {x:p.x,y:p.y,z:p.z}
    const aim=this.view()
    this.interact(c,aim.hit,aim.underwater)
    w.tick()
    s.time = w.time
    return this.view()
  }

  // Survival currently keeps block drops only. Non-block items plug in here.
  private collect(id:number, pick:boolean) {
    const {slots,counts,selected} = this.state
    if (!id) return
    const same = slots.findIndex((value,i)=>value===id && (pick || counts[i]<64))
    if (pick) {
      if (same>=0) this.state.selected = same
      else if (this.info.building) slots[selected] = id
    } else {
      const i = same>=0 ? same : slots.indexOf(0)
      if (i<0) return
      slots[i] = id
      counts[i]++
    }
  }

  private interact(c:Controls,h:Hit|null,underwater:boolean) {
    const {slots,counts,selected:i} = this.state, building = this.info.building, w = this.world
    if (building && c.equip) slots[i] = c.equip
    const consume = () => { if (building || --counts[i]<=0) { slots[i]=0; counts[i]=0 } }
    if (c.drop && slots[i]) consume()
    const id = h ? w.get(h.x,h.y,h.z) : 0
    if (c.pick && id) this.collect(id,true)
    const target = h && c.mine ? [h.x,h.y,h.z,id].join(',') : ''
    if (target!==this.cracking) { this.cracks=0; this.cracking=target }
    if (this.delay>0) this.delay--
    if (!h || !id || this.delay) return
    const block = BLOCKS[id]
    if (c.place) {
      const door = id===B.oak_door && !c.sneak
      if (place(w,this.player,h,slots[i],c.yaw,c.sneak)) {
        this.effect({kind:door?'door':'place',id:door?id:slots[i]})
        if (!building && !door) consume()
        this.delay=4
      }
    } else if (c.mine && (building || block.hardness>=0)) {
      const seconds = block.hardness*(block.minLevel ? 5 : 1.5)
      const slow = (!this.player.grounded || underwater) ? 5 : 1
      this.cracks += building ? 1 : 1/Math.max(1,Math.ceil(seconds*20*slow))
      if (this.cracks>=1-1e-8) {
        destroy(w,h)
        this.effect({kind:'break',id,at:h})
        if (!building && !block.minLevel && block.drop) this.collect(B[block.drop],false)
        this.cracks=0
        this.delay=building ? 4 : 2
      } else if (w.time%5===0) this.effect({kind:'dig',id})
    }
  }
}
