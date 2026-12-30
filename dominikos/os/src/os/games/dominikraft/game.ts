import { B, BLOCKS, SOLID } from './core/blocks'
import { index, type Vec3 } from './core/chunk'
import { random } from './core/noise'
import { initialWeather, precipitationAt, tickWeather, type WeatherState } from './core/weather'
import { MilestoneTracker, type MilestoneState } from './core/milestones'
import { cameraLabel, cycleCameraMode, resolveCamera, type CameraMode } from './camera'
import { ROOF_RADIUS, ROOF_SPAN, type WeatherFrame } from './render/weather'
import { airBelow, body, canStand, move, physicsTick, type Body } from './core/physics'
import { raycast, type Hit } from './core/ray'
import { confine, extendWall, wallFor, type Wall } from './core/wall'
import type { SavedCreatures } from './creatures'
import { World } from './core/world'
import { generateChunk } from './core/gen'
import { cageBreakXp, cageKind, dungeonsNear, tickCages, type CageKind } from './core/dungeon'
import { boxes } from './core/shapes'
import { destroy } from './building'
import { I, ITEMS, stack, take, wear } from './core/items'
import { addXp, initialExperience, oreXp } from './core/experience'
import { TRADE_OFFERS, countInPack, performSwap, type SwapView } from './core/swaps'
import { harvest, loot, ticks } from './core/mining'
import { center, Entities, type Sprite } from './entities'
import { Life, status, survival, type Survival } from './survival'
import { Use } from './use'
import type { CreatureView } from './creatures/types'
import { bag, type Bag } from './core/inventory'
import { vitals } from './core/vitals'

export interface Creatures {
  aim(eye:Vec3,dir:Vec3,reach:number):{id:number;distance?:number}|null|undefined
  hit(id:number,amount:number,from:Vec3,fromPlayer?:boolean):void
  use(id:number,key:string):{used:boolean;consume?:boolean;gives?:string;villager?:SwapView}
  blast(at:Vec3,power:number):void
  tick(sneaking:boolean,raining?:boolean):void
  views():CreatureView[]
  clear(at:Vec3):void
  countNear?(kind:CageKind,at:Vec3,radius:number):number
  spawn?(kind:CageKind,at:Vec3):boolean
  swapView?(id:number,dayNum:number):SwapView|null
  recordSwap?(id:number,offerIndex:number,dayNum:number):SwapView|null
  save():unknown
}

export const STEP = 1/20
export interface Info {
  wall?:Wall; open?:boolean
  id: string; name: string; seed: number; building: boolean; updated: number; version?: number
}
export interface Progress {
  survival?:Survival; creatures?:unknown; camera?:CameraMode; weather?:WeatherState; milestones?:MilestoneState
  sneaking?:boolean; fall?:number; velocityY?:number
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
  charge?:number; status?:ReturnType<typeof status>; bag?:Bag; swap?:SwapView; sprites?:Sprite[]; creatures?:CreatureView[]; notice?:string
  camera:CameraMode; cameraDist:number; cameraUnderwater:boolean; playerBody?:CreatureView; weather?:WeatherFrame
  milestones?:string[]
  eye: Vec3; hit: Hit|null; target: number; meta: number; underwater: boolean; sprint: boolean; flying: boolean
  grounded:boolean; sneaking:boolean; glow:[number,number]
  day: number; cracks: number; bob: number; slots: number[]; counts: number[]; selected: number
}
export type Effect = { pickup?:Sprite; kind:string; volume?:number; id: number; at?: Vec3 }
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
  readonly life=new Life(this)
  readonly use=new Use(this)
  readonly data:Survival
  readonly entities:Entities
  readonly weather:WeatherState
  readonly milestones?:MilestoneTracker
  private weatherRng:()=>number
  private cageRng:()=>number
  private cageTimers=new Map<string,number>()
  private swapTarget:number|null=null
  creatures?:Creatures
  private text=''
  private timer=0
  private attack=0
  velocity = {x:0,y:0,z:0}
  private walkVelocity = {x:0,z:0}
  private cracking = ''
  private cracks = 0
  private delay = 0
  private bob = 0
  private stride = 0
  private walkDist = 0
  private walkSpeed = 0
  private bodyYaw = 0
  private sprint = false
  private sneak = false
  private touchedWall=false

  constructor(readonly info:Info, spawn:Vec3, saved?:Progress, readonly effect:(e:Effect)=>void=()=>{},
              areas:Iterable<string>=[]) {
    if (info.id && info.open!==true && !info.wall) {
      info.wall=wallFor(info.seed,spawn)
      if (saved) {
        const points=[saved.position]
        if (saved.survival?.spawn) points.push(saved.survival.spawn)
        for (const e of saved.survival?.entities??[]) points.push(e.p)
        const pets=(saved.creatures as SavedCreatures | undefined)?.creatures
        if (Array.isArray(pets)) for (const pet of pets) if (pet?.tame) points.push(pet)
        info.wall=extendWall(info.wall,areas,points)
      }
    }
    const wall=info.id && !info.open ? info.wall : undefined
    this.world = new World(info.seed, generateChunk, info.version ?? 1,wall)
    this.state = saved ?? {
      position:spawn,yaw:0,pitch:0,time:0,flying:false,selected:0,
      slots:info.building ? [...starter] : Array(9).fill(0),counts:Array(9).fill(0),
    }
    this.world.time = this.state.time
    this.weather = initialWeather(info.seed, this.state.weather)
    this.state.weather = this.weather
    this.weatherRng = random(info.seed ^ (this.state.time + 0x2c91))
    this.cageRng = random(info.seed ^ (this.state.time + 0x51a7))
    this.bodyYaw = this.state.yaw
    this.player = body(this.state.position)
    // Older saves lack posture. Start low until the first loaded tick checks headroom.
    this.sneak = saved?.sneaking ?? !!saved
    if (this.sneak) this.player.height = 1.5
    this.player.fall = saved?.fall ?? 0
    this.velocity.y = saved?.velocityY ?? 0
    this.state.counts??=Array(9).fill(0)
    const base=survival(this.state,spawn)
    const old=this.state.survival
    this.data=old ? {
      ...base,...old,
      bag:old.body?.death ? bag() : {...bag(this.state.slots,this.state.counts),...old.bag},
      body:{...vitals(),...old.body},
      xp:initialExperience(old.xp),
      spawn:old.spawn??base.spawn,
      entities:old.entities??base.entities,
      chests:old.chests??base.chests,
      kilns:old.kilns??base.kilns,
    } : base
    if (wall) {
      confine(wall,this.player,this.player.width/2)
      confine(wall,this.data.spawn,this.player.width/2)
    }
    this.entities=new Entities(this,this.data.entities)
    if (!info.building) {
      this.milestones = new MilestoneTracker(this.state.milestones, () => this.effect({ kind: 'levelup', id: 0 }))
      this.world.dislodged=(x,y,z,id,m)=>{
        for (const s of loot(id,m,0)) this.entities.drop(s,center({x,y,z}))
      }
      this.state.survival=this.data
      this.life.action({kind:'close'})
    }
  }

  notice(text:string) { this.text=text; this.timer=40 }
  dayNumber() { return Math.floor(0.18 + this.world.time / 24000) }
  openSwap(entityId:number) {
    if (this.info.building || this.data.body.death) return
    if (this.life.open) this.life.action({kind:'close'})
    this.swapTarget=entityId
    this.milestones?.onMeetVillager()
  }
  closeSwap() { this.swapTarget=null }
  doSwap(index:number):boolean {
    if (this.swapTarget===null || !this.creatures?.swapView || !this.creatures?.recordSwap) return false
    const dayNum=this.dayNumber()
    const sv=this.creatures.swapView(this.swapTarget,dayNum)
    if (!sv) { this.swapTarget=null; return false }
    const offer=TRADE_OFFERS[sv.trade][index]
    if (!offer) return false
    const ok=performSwap(this.data.bag.pack,offer,sv.uses[index]??0,s=>this.life.toss(s))
    if (!ok) return false
    this.creatures.recordSwap(this.swapTarget,index,dayNum)
    this.life.sync()
    this.effect({kind:'pickup',id:0})
    this.milestones?.onSwap()
    return true
  }
  cycleCamera() {
    this.state.camera = cycleCameraMode(this.state.camera ?? 0)
    this.notice('View: ' + cameraLabel(this.state.camera))
  }
  aim() { return direction(this.state.yaw,this.state.pitch) }
  eye() { const {x,y,z}=this.player; return {x,y:y+(this.sneak?1.27:1.62),z} }
  hurt(amount:number,cause:string,from?:Vec3) { this.life.hurt(amount,cause,from) }
  drop(item:string|number,count:number,at:Vec3) {
    this.entities.drop(stack(typeof item==='string'?I[item]:item,count),at)
  }
  spawnXp(amount:number,at:Vec3) {
    if (!this.info.building && amount>0) this.entities.orb(amount,at)
  }
  collectXp(amount:number) {
    if (this.info.building || amount<=0) return
    const {leveledUp,level}=addXp(this.data.xp,amount)
    this.effect({kind:'orb',id:0,volume:.35})
    if (leveledUp) this.effect({kind:'levelup',id:0})
    this.milestones?.onLevel(level)
  }
  shoot(from:Vec3,velocity:Vec3,by=0) { this.entities.shoot(from,velocity,by) }
  explode(at:Vec3,power=4,byFizzler=false) { this.entities.explode(at,power,byFizzler) }
  snapshot() {
    this.state.sneaking = this.player.height < 1.8
    this.state.fall = this.player.fall
    this.state.velocityY = this.velocity.y
    if (this.creatures) this.state.creatures=this.creatures.save()
    if (this.milestones) this.state.milestones=this.milestones.save()
    return this.state
  }
  view(full=true):View {
    const {x,y,z} = this.player
    const {yaw,pitch,slots,counts,selected,flying} = this.state
    const camera:CameraMode = this.state.camera ?? 0
    const eye = {x,y:y+(this.sneak ? 1.27 : 1.62),z}
    const ray = raycast(this.world,eye,direction(yaw,pitch),this.info.building ? 5 : 4.5)
    const hit=ray && this.world.loaded(ray.x,ray.z) ? ray : null
    const isSubmerged=(pt:Vec3)=>{
      const a=Math.floor(pt.x), b=Math.floor(pt.y), c=Math.floor(pt.z)
      return this.world.get(a,b,c)===B.water &&
        (this.world.get(a,b+1,c)===B.water || pt.y-b<boxes(B.water,this.world.meta(a,b,c))[4]/16)
    }
    const underwater=isSubmerged(eye)
    const cam=resolveCamera(this.world,eye,yaw,pitch,camera)
    const cameraUnderwater=camera?isSubmerged(cam.pos):underwater
    const hx=Math.floor(x), hy=Math.max(0,Math.min(127,Math.floor(eye.y))), hz=Math.floor(z)
    const headChunk=this.world.chunkAt(hx,hz), headIndex=index(hx,hy,hz)
    const glow:[number,number]=[headChunk ? headChunk.sky[headIndex]/15 : 1,headChunk ? headChunk.light[headIndex]/15 : 0]
    const view:View={grounded:this.player.grounded,sneaking:this.sneak,glow,eye,hit,target:hit ? this.world.get(hit.x,hit.y,hit.z) : 0,
      meta:hit ? this.world.meta(hit.x,hit.y,hit.z) : 0,slots,counts,selected,flying,bob:this.bob,sprint:this.sprint,cracks:this.cracks,
      day:(.18+this.world.time/24000)%1, underwater, camera, cameraDist:cam.distance, cameraUnderwater}
    if (full) {
      if (!this.info.building) {
        view.status=status(this.data,underwater)
        if (this.milestones) view.milestones=this.milestones.list()
      }
      if (this.life.open) view.bag=this.data.bag
      if (this.swapTarget!==null && this.creatures?.swapView) {
        const sv=this.creatures.swapView(this.swapTarget,this.dayNumber())
        if (sv) {
          sv.have=TRADE_OFFERS[sv.trade].map(o=>countInPack(this.data.bag.pack,I[o.give]))
          view.swap=sv
        } else this.swapTarget=null
      }
      if (this.timer) view.notice=this.text
      if (this.use.charge) view.charge=this.use.charge
      if (this.entities.all.length) view.sprites=this.entities.sprites()
      if (this.creatures) view.creatures=this.creatures.views()
      if ((this.info.version ?? 1) >= 2) {
        const nearCages = dungeonsNear(this.info.seed, x, z, 24)
        for (let idx = 0; idx < nearCages.length; idx++) {
          const d = nearCages[idx]
          if (!this.world.loaded(d.cx, d.cz) || this.world.get(d.cx, d.cy, d.cz) !== B.cage) continue
          const kind = cageKind(this.world.meta(d.cx, d.cy, d.cz))
          const t = this.world.time
          view.creatures = view.creatures ? [...view.creatures] : []
          view.creatures.push({
            id: -200 - idx, kind, coat: 'default', baby: false, tame: false, sitting: false, sheared: false,
            x: d.cx + 0.5, y: d.cy + 0.16, z: d.cz + 0.5, yaw: (t * 0.14) % (Math.PI * 2),
            headYaw: 0, headPitch: 0, walk: t * 0.08, speed: 0.35, hurt: 0, death: 0, fuse: 0, pose: 0,
            sky: 15, block: 15, mini: true,
          })
          view.sprites = view.sprites ? [...view.sprites] : []
          for (let f = 0; f < 2; f++) {
            const a = t * 0.17 + f * Math.PI + idx
            const lift = ((t * 0.04 + f * 0.5) % 1) * 0.72
            view.sprites.push({
              kind: 'flame', id: 0, age: t + f * 7, yaw: 0, pitch: 0,
              x: d.cx + 0.5 + Math.cos(a) * 0.28,
              y: d.cy + 0.22 + lift,
              z: d.cz + 0.5 + Math.sin(a) * 0.28,
            })
          }
        }
      }
      if (this.weather.strength > 0.01) {
        const ox = Math.floor(x), oz = Math.floor(z)
        const kind = precipitationAt(this.info.seed, ox, oz, Math.floor(y))
        const roofs = new Uint8Array(ROOF_SPAN * ROOF_SPAN)
        for (let dz = -ROOF_RADIUS; dz <= ROOF_RADIUS; dz++)
          for (let dx = -ROOF_RADIUS; dx <= ROOF_RADIUS; dx++)
            roofs[(dz + ROOF_RADIUS) * ROOF_SPAN + (dx + ROOF_RADIUS)] = this.world.height(ox + dx, oz + dz)
        const indoors = this.world.height(ox, oz) > y + this.player.height
        view.weather = { strength: this.weather.strength, kind, flash: this.weather.flash, indoors, originX: ox, originZ: oz, roofs }
      }
      if (camera) {
        const ix=Math.floor(x), iy=Math.max(0,Math.min(127,Math.floor(y+1))), iz=Math.floor(z)
        const ch=this.world.chunkAt(ix,iz), ci=index(ix,iy,iz)
        let headYaw=yaw-this.bodyYaw
        while (headYaw>Math.PI) headYaw-=Math.PI*2
        while (headYaw<-Math.PI) headYaw+=Math.PI*2
        view.playerBody={
          id:-1,kind:'player',coat:'default',baby:false,tame:false,sitting:false,sheared:false,
          x,y,z,yaw:this.bodyYaw,headYaw:Math.max(-1,Math.min(1,headYaw)),headPitch:pitch,
          walk:this.walkDist,speed:this.walkSpeed,hurt:this.data.body.safe/10,
          death:this.data.body.death?1:0,fuse:0,pose:0,
          sky:ch?ch.sky[ci]:15,block:ch?ch.light[ci]:0,sneaking:this.sneak,above:airBelow(this.world,this.player),
          armour:this.info.building?[]:this.data.bag.armour.map(a=>a.id?ITEMS[a.id].key:'').filter(Boolean),
        }
      }
    }
    return view
  }

  tick(c:Controls) {
    const p = this.player, s = this.state, v = this.velocity, w = this.world
    const vital=this.data.body
    if (vital.death || !w.loaded(Math.floor(p.x),Math.floor(p.z))) return this.view()
    this.life.checkSpawn()
    if (this.life.open || this.swapTarget!==null || vital.sleep) c={...neutral(),selected:s.selected,yaw:s.yaw,pitch:s.pitch}
    if (this.timer) this.timer--
    s.yaw = c.yaw
    s.pitch = c.pitch
    s.selected = c.selected
    if (this.info.building && c.toggleFlight) { s.flying = !s.flying; v.y = 0 }
    const wantSneak = c.sneak && !s.flying
    if (wantSneak) {
      p.height = 1.5
      this.sneak = true
    } else if (p.height < 1.8) {
      if (canStand(w, p, 1.8)) { p.height = 1.8; this.sneak = false }
      else this.sneak = true
    } else this.sneak = false
    this.sprint = c.sprint && !this.sneak && c.forward > 0 && vital.food>=6
    const speed = s.flying ? 10.9 : this.sneak ? 1.3 : this.sprint ? 5.61 : 4.32
    const scale = speed*STEP/Math.max(1,Math.hypot(c.forward,c.right))
    const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw)
    const targetX=(sin*c.forward+cos*c.right)*scale
    const targetZ=(sin*c.right-cos*c.forward)*scale
    const moving=Math.hypot(c.forward,c.right)>.001
    const blend=s.flying ? .45 : p.grounded && c.jump ? 1 : !p.grounded ? .18 : moving ? .59 : .9
    const walk=this.walkVelocity
    walk.x += (targetX-walk.x)*blend
    walk.z += (targetZ-walk.z)*blend
    const cap=speed*STEP, magnitude=Math.hypot(walk.x,walk.z)
    if (magnitude>cap) { walk.x*=cap/magnitude; walk.z*=cap/magnitude }
    v.x=walk.x; v.z=walk.z
    const push=this.life.impulse
    v.x+=push.x; v.z+=push.z
    push.x*=.57; push.z*=.57
    // Do not walk over the edge of a chunk still in transit.
    if (!w.canApproach(Math.floor(p.x+Math.sign(v.x)),Math.floor(p.z))) v.x = 0
    if (!w.canApproach(Math.floor(p.x),Math.floor(p.z+Math.sign(v.z)))) v.z = 0
    if (!w.canApproach(Math.floor(p.x+Math.sign(v.x)),Math.floor(p.z+Math.sign(v.z)))) v.z=0
    if (s.flying) v.y = (+c.jump-+c.sneak)*speed*STEP
    const jumped=p.grounded && c.jump
    const travel = s.flying ? move(w,p,v) : physicsTick(w,p,v,c.jump,this.sneak)
    if (travel.touched && !this.touchedWall) {
      this.touchedWall=true
      this.notice('This wall keeps your world safe in this browser.')
    }
    if (s.flying) p.fall = 0
    const walked = Math.hypot(travel.x,travel.z)
    this.walkDist += walked
    const normSpd = Math.min(1, walked / (4.32 * STEP))
    this.walkSpeed = this.walkSpeed * .65 + normSpd * .35
    if (this.walkSpeed < .01) this.walkSpeed = 0
    let dyaw = s.yaw - this.bodyYaw
    while (dyaw > Math.PI) dyaw -= Math.PI * 2
    while (dyaw < -Math.PI) dyaw += Math.PI * 2
    if (walked > .001) this.bodyYaw += dyaw * .45
    else if (Math.abs(dyaw) > .85) this.bodyYaw += dyaw - Math.sign(dyaw) * .85
    if (p.grounded && !s.flying && walked > .001) {
      this.bob += walked*3.6
      this.stride += walked
      if (this.stride > 1.75) {
        this.stride = 0
        this.effect({kind:'step',id:w.get(Math.floor(p.x),Math.floor(p.y-.05),Math.floor(p.z))})
      }
    } else this.bob = 0
    s.position = {x:p.x,y:p.y,z:p.z}
    const view=this.view(false)
    const thunder = tickWeather(this.weather, this.weatherRng)
    const raining = this.weather.strength > 0.35
    const px = Math.floor(p.x), pz = Math.floor(p.z)
    const localPrecip = this.weather.strength > 0.01 ? precipitationAt(this.info.seed, px, pz, Math.floor(p.y)) : 'dry'
    const outdoors = p.y + p.height >= w.height(px, pz)
    if (thunder && localPrecip !== 'dry') this.effect({ kind: 'thunder', id: 0, volume: outdoors ? 0.85 : 0.4 })
    if (!this.info.building) this.life.tick(view.underwater,walked,travel.landed,this.sprint,jumped)
    if (!this.info.building && raining && localPrecip === 'rain' && outdoors && vital.fire > 0) vital.fire = 0
    if (!this.life.open && this.swapTarget===null && !vital.sleep && !vital.death) this.interact(c,view)
    else this.use.cancel()
    if (this.entities.all.length) this.entities.tick()
    this.creatures?.tick(this.sneak, raining)
    if (!this.info.building && (this.info.version ?? 1) >= 2 && this.creatures?.countNear && this.creatures?.spawn) {
      const daylight = Math.max(0, Math.min(1, 0.45 + Math.sin(((.18 + w.time / 24000) % 1) * Math.PI * 2) * 2.7))
      tickCages(w, this.info.seed, p, daylight, this.cageTimers,
        { countNear: this.creatures.countNear, spawn: this.creatures.spawn }, this.cageRng)
    }
    this.life.sync()
    w.tick(3, raining)
    s.time=w.time
    const out = this.view()
    if (this.milestones) {
      this.milestones.checkTick(out.day, p, this.data.bag.pack, this.data.bag.armour, out.creatures)
      out.milestones = this.milestones.list()
    }
    return out
  }

  breakBlock(at:Vec3,held:number,blast=false) {
    const w=this.world,{x,y,z}=at,id=w.get(x,y,z),m=w.meta(x,y,z)
    if (!w.loaded(x,z)) return
    if (id===B.chest || id===B.furnace || id===B.crafting_table) this.life.spill(at)
    if (!this.info.building) {
      for (const t of loot(id,m,held,Math.random,blast)) this.entities.drop(t,center(at))
      if (!blast && harvest(id,held)) {
        const pts=id===B.cage?cageBreakXp():oreXp(id)
        if (pts>0) this.spawnXp(pts,center(at))
      }
      if (w.get(x,y+1,z)===B.oak_door && id!==B.oak_door) this.drop(B.oak_door,1,center(at))
    }
    destroy(w,at)
    if (!blast) this.effect({kind:'break',id,at})
  }

  private interact(c:Controls,v:View) {
    const {slots,selected:i}=this.state,building=this.info.building,h=v.hit,id=v.target
    if (building && c.equip) slots[i]=c.equip
    const s=building?stack(slots[i]):this.data.bag.pack[i]
    if (c.drop && s.id) {
      if (building) slots[i]=0
      else this.life.toss(take(s))
    }
    if (c.pick && id) {
      const j=slots.indexOf(id)
      if (j>=0) this.state.selected=j
      else if (building) slots[i]=id
    }
    if (this.attack) this.attack--
    // Only solid blocks shield a creature: a torch or tall grass in front of it does not swallow the tap.
    const reach=building?5:4.5
    const shield=h && !SOLID[id] ? raycast(this.world,v.eye,this.aim(),reach,false,true) : h
    const target=(c.mine || c.place)?this.creatures?.aim(v.eye,this.aim(),shield?.distance??reach):null
    if (this.use.run(c,v,s,target?.id)) { this.cracks=0; return }
    if (target && c.mine) {
      if (!this.attack) {
        this.creatures?.hit(target.id,ITEMS[s.id].damage,v.eye)
        if (!building) {
          const tool=ITEMS[s.id].tool
          if (tool!=='hand') wear(s,tool==='sword'?1:2)
          this.data.body.exhaustion+=.1
        }
        this.attack=10
      }
      this.cracks=0
      return
    }
    const key=h && c.mine?[h.x,h.y,h.z,id,s.id].join(','):''
    if (key!==this.cracking) { this.cracks=0; this.cracking=key }
    if (this.delay) this.delay--
    if (!h || !id || this.delay || !c.mine) return
    this.cracks+=building?1:1/ticks(id,s.id,!this.player.grounded,v.underwater)
    if (this.cracks>=1-1e-8) {
      this.breakBlock(h,s.id)
      if (!building) {
        this.data.body.exhaustion+=.005
        const tool=ITEMS[s.id].tool
        if (tool!=='hand' && (BLOCKS[id].hardness>0 || tool==='shears')) wear(s,tool==='sword'?2:1)
      }
      this.cracks=0
      this.delay=building?4:2
    } else if (this.world.time%5===0) this.effect({kind:'dig',id})
  }
}
