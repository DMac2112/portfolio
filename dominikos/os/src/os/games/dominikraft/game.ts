import { B, isDoor, kind } from './core/blocks'
import { noteCode } from './core/notes'
import type { Reader, Vec3 } from './core/chunk'
import { random } from './core/noise'
import { initialWeather, tickWeather, type WeatherState } from './core/weather'
import type { CameraMode } from './camera'
import type { WeatherFrame } from './render/weather'
import type { Hit } from './core/ray'
import { extendWall, wallFor, type Wall } from './core/wall'
import type { SavedCreature, SavedCreatures } from './creatures'
import { World } from './core/world'
import { Maps } from './core/maps'
import { generateChunk } from './core/gen'
import { cageBreakXp, tickCages, type CageKind } from './core/dungeon'
import type { Body } from './core/physics'
import { destroy, intersects } from './building'
import { I, itemFor, stack, type Stack } from './core/items'
import { oreXp } from './core/experience'
import type { SwapView } from './core/swaps'
import { harvest, loot } from './core/mining'
import { center, Entities, type Sprite } from './entities'
import { spill, tickKilns, type status } from './survival'
import type { CreatureView } from './creatures/types'
import type { Bag } from './core/inventory'
import type { Character, Common, Save } from './people'
import { Person } from './person'
import { dispense } from './dispenser'
import { drive, type Moved } from './core/pistons'
import { DX, DY, DZ } from './core/simulation'
import { blocked, body } from './core/physics'
import type { HorseKind } from './horse'

/** A mount somebody may sit on: where it is and what it is. */
export interface Mount { id:number; kind:string; coat:string; x:number; y:number; z:number; yaw:number; hp:number; rolling?:Vec3; horse?:HorseKind }
/** What riding needs to know about the creatures. The host has the creatures; the friend reads its scene. */
export interface Mounts {
  aim(eye:Vec3,dir:Vec3,reach:number):{id:number;distance?:number}|null|undefined
  peek?(id:number):Mount|null|undefined
  take?(id:number):boolean
  isChest?(id:number):boolean
  /** The friend: this mount is rolling, so only the host can say where it was caught. */
  rolling?(id:number):boolean
}
export interface Creatures extends Mounts {
  someBody?(test:(body:Body)=>boolean,mountsOnly?:boolean):boolean
  moor?(saved:SavedCreature):boolean
  chestOf?(id:number):{slots:Stack[];x:number;y:number;z:number}|undefined
  /** `extra`: more knockback and seconds of burning that come with the blow. */
  hit(id:number,amount:number,from:Vec3,fromPlayer?:boolean,shooter?:string,extra?:{knock?:number;burn?:number}):void
  use(id:number,key:string):{used:boolean;consume?:boolean;gives?:string;villager?:SwapView}
  blast(at:Vec3,power:number):void
  tick(sneaking:boolean,raining?:boolean):void
  views():CreatureView[]
  clear(at:Vec3):void
  countNear?(kind:CageKind,at:Vec3,radius:number):number
  spawn?(kind:CageKind,at:Vec3):boolean
  swapView?(id:number,dayNum:number):SwapView|null
  recordSwap?(id:number,offerIndex:number,dayNum:number):SwapView|null
  save():SavedCreatures
}

export const STEP = 1/20
export interface Info {
  wall?:Wall; open?:boolean; copied?:number // when the last world file was made
  start?:Vec3 // where a new name begins; found once, because the search takes up to 0.2 s
  id: string; name: string; seed: number; building: boolean; updated: number; version?: number
}
export interface Controls {
  forward: number; right: number; yaw: number; pitch: number
  sprint: boolean; sneak: boolean; jump: boolean; toggleFlight: boolean
  mine: boolean; place: boolean; pick: boolean; drop: boolean
  selected: number; equip?: number
  point?: {yaw:number;pitch:number} // the direction through a finger: reach, dig, build and hit use it
}
export interface View {
  others:ReturnType<Person['other']>[]
  charge?:number; status?:ReturnType<typeof status>; bag?:Bag; swap?:SwapView; sprites?:Sprite[]; creatures?:CreatureView[]; notice?:string
  camera:CameraMode; cameraDist:number; cameraUnderwater:boolean; playerBody?:CreatureView; weather?:WeatherFrame
  milestones?:string[]
  riding?:boolean
  home?:{x:number;z:number} // where the world begins: compasses point there
  map?:{n:number;version:number;ox:number;oz:number;pixels?:Uint8Array} // the map in the selected slot; pixels only when they changed
  eye: Vec3; hit: Hit|null; target: number; meta: number; underwater: boolean; sprint: boolean; flying: boolean
  grounded:boolean; sneaking:boolean; glow:[number,number]
  day: number; cracks: number; bob: number; slots: number[]; counts: number[]; selected: number
}
export type Effect = { source?:string; to?:string; pickup?:Sprite; kind:string; volume?:number; id: number; at?: Vec3 }
export const starter = [B.grass,B.stone,B.oak_planks,B.bricks,B.glass,B.oak_stairs,B.oak_door,B.torch,B.water]
export const neutral = ():Controls => ({
  forward:0,right:0,yaw:0,pitch:0,sprint:false,sneak:false,jump:false,toggleFlight:false,
  mine:false,place:false,pick:false,drop:false,selected:0,
})
export function direction(yaw:number,pitch:number) {
  return {x:Math.sin(yaw)*Math.cos(pitch),y:Math.sin(pitch),z:-Math.cos(yaw)*Math.cos(pitch)}
}


type Inputs = Map<string,Controls> | Readonly<Record<string,Controls>>

export class Game {
  readonly world:World
  readonly people=new Map<string,Person>()
  readonly entities:Entities
  readonly things:NonNullable<Common['things']>
  readonly weather:WeatherState
  readonly maps:Maps
  readonly savedCreatures?:SavedCreatures
  creatures?:Creatures
  /** Set by a friend, which has no creatures of its own: what it saw last. */
  mounts?:Mounts
  private weatherRng:()=>number
  private cageRng:()=>number
  private cageTimers=new Map<string,number>()
  private frames?:CreatureView[]

  constructor(readonly info:Info,readonly spawn:Vec3,saved?:Common,
              private emit:(e:Effect)=>void=()=>{},areas:Iterable<string>=[],
              public characters:Save['people']={}) {
    if (info.id && info.open!==true && !info.wall) {
      info.wall=wallFor(info.seed,spawn)
      if (saved) {
        const points:Vec3[]=[]
        for (const c of Object.values(characters)) {
          points.push(c.position)
          if (c.survival?.spawn) points.push(c.survival.spawn)
        }
        for (const e of saved.things?.entities??[]) points.push(e.p)
        for (const pet of saved.creatures?.creatures??[]) if (pet?.tame) points.push(pet)
        info.wall=extendWall(info.wall,areas,points)
      }
    }
    const wall=info.id && !info.open ? info.wall : undefined
    this.world=new World(info.seed,generateChunk,info.version??1,wall)
    this.world.occupied=(at,id,m,mountsOnly)=>{
      const test=(b:Body)=>intersects(b,at,id,m)
      for (const p of this.people.values()) if ((!mountsOnly || p.ride) && !p.data.body.death && test(p.player)) return true
      return !!this.creatures?.someBody?.(test,mountsOnly)
    }
    const time=this.world.time=saved?.time??0
    this.savedCreatures=saved?.creatures
    const ridden=new Set<number>()
    for (const [key,c] of Object.entries(characters)) if (c.ride) {
      if (ridden.has(c.ride.id)) characters[key]={...c,ride:undefined}
      else ridden.add(c.ride.id)
    }
    this.maps=new Maps(saved?.maps)
    this.weather=initialWeather(info.seed,saved?.weather)
    this.weatherRng=random(info.seed ^ (time + 0x2c91))
    this.cageRng=random(info.seed ^ (time + 0x51a7))
    this.things={entities:saved?.things?.entities??[],chests:saved?.things?.chests??{},kilns:saved?.things?.kilns??{}}
    this.entities=new Entities(this,this.things.entities)
    this.world.signals={
      pressing:(x,y,z,wood)=>this.pressed(x,y,z,wood),
      ignite:(x,y,z)=>{
        if (this.world.get(x,y,z)!==B.tnt) return
        this.world.set(x,y,z,0)
        this.entities.prime(center({x,y,z}))
      },
      note:(x,y,z,pitch,sound)=>this.effect({kind:'note',id:noteCode(pitch,sound),at:center({x,y,z})}),
      dispense:(x,y,z,face)=>dispense(this,x,y,z,face),
      piston:(x,y,z,out)=>{
        const r=drive(this.world,x,y,z,out,(move,after,drop)=>this.shove(move,after,drop))
        if (!r) return
        this.shove(r)
        this.effect({kind:'door',id:B.piston,at:center({x,y,z})})
      },
    }
    if (!info.building) this.world.dislodged=(x,y,z,id,m)=>{
      for (const s of loot(id,m,0,Math.random,true)) this.entities.drop(s,center({x,y,z}))
    }
  }

  /** Somebody (or, for a wooden plate, something) stands in this cell. */
  private pressed(x:number,y:number,z:number,wood:boolean) {
    const inside=(b:Body)=>Math.floor(b.x)===x && Math.floor(b.z)===z && Math.floor(b.y+.01)===y
    for (const p of this.people.values()) if (!p.data.body.death && inside(p.player)) return true
    if (this.creatures?.someBody?.(inside)) return true
    if (wood) for (const e of this.entities.all) if ((e.kind==='item' || e.kind==='arrow') && inside(e.p)) return true
    return false
  }
  /** What stands in a cell a piston just filled moves one block along; nobody ends inside a block. */
  private shove({d,cells}:Moved,after?:Reader,drop?:Vec3) {
    let safe=true
    const w=this.world,e=1e-6
    const nudge=(b:Body)=>{
      const r=b.width/2
      if (!cells.some(([x,y,z])=>b.x+r>x+e && b.x-r<x+1-e && b.y+b.height>y+e && b.y<y+1-e && b.z+r>z+e && b.z-r<z+1-e)) return false
      // Pushed, else pushed and higher; failing that, up from where it stands.
      for (const s of [1,0]) for (let up=0;up<=1;up++) {
        const t={...b,x:b.x+DX[d]*s,y:b.y+DY[d]*s+up,z:b.z+DZ[d]*s}
        if (t.y<0 || t.y+t.height>128 || blocked(after ?? w,t)) continue
        const xs=[Math.floor(t.x-r+e),Math.floor(t.x+r-e)], zs=[Math.floor(t.z-r+e),Math.floor(t.z+r-e)]
        if (xs.every(x=>zs.every(z=>w.loaded(x,z)))) {
          if (after) return true
          Object.assign(b,{x:t.x,y:t.y,z:t.z,fall:0})
          return true
        }
      }
      safe=false
      return false
    }
    if (drop) nudge(body(center(drop),.24,.24))
    for (const p of this.people.values()) if (!p.data.body.death) nudge(p.player)
    this.creatures?.someBody?.(b=>{ nudge(b); return false })
    for (const t of this.entities.all) if (nudge(t.p) && !after && t.stuck) {
      delete t.stuck
      t.v={x:0,y:-.05,z:0}
    }
    return safe
  }
  /** Wakes the plate under each body that is not yet pressed. One get per body. */
  private stepOn() {
    const w=this.world
    const look=(b:Body,thing:boolean)=>{
      const x=Math.floor(b.x),y=Math.floor(b.y+.01),z=Math.floor(b.z)
      if (w.get(x,y,z)!==B.pressure_plate) return false
      const m=w.meta(x,y,z)
      if (!(m&1) && (!thing || kind(m)&1)) w.wake(x,y,z)
      return false
    }
    for (const p of this.people.values()) if (!p.data.body.death) look(p.player,false)
    this.creatures?.someBody?.(b=>look(b,false))
    for (const e of this.entities.all) if (e.kind==='item' || e.kind==='arrow') look(e.p,true)
  }

  join(id:string,name:string,saved?:Character,visitor=false) {
    const key=name.toLowerCase()
    if (this.people.has(id)) throw new Error('Already joined')
    for (const p of this.people.values()) if (p.name.toLowerCase()===key) throw new Error('Name in use')
    const person=new Person(this,id,name,saved??(Object.hasOwn(this.characters,key)?this.characters[key]:undefined),visitor)
    this.people.set(id,person)
    return person
  }
  leave(id:string) {
    const p=this.require(id)
    if (p.visitor) p.life.open=false // character() saves private stacks and omits shared stations
    else p.life.action({kind:'close'})
    p.release()
    this.people.delete(id)
    this.entities.floats.delete(id)
    const character=p.character()
    this.characters={...this.characters,[p.name.toLowerCase()]:character}
    return character
  }
  private require(id:string) {
    const p=this.people.get(id)
    if (!p) throw new Error('Unknown person')
    return p
  }
  view(id:string) { return this.require(id).view() }
  send(id:string,e:Effect) { this.emit({...e,to:id}) }
  effect(e:Effect,at=e.at,source?:string) {
    for (const p of this.people.values()) {
      const b=p.player
      if (!at || Math.hypot(b.x-at.x,b.y-at.y,b.z-at.z)<24) this.send(p.id,source && this.people.size>1?{...e,source}:e)
    }
  }
  snapshot():Pick<Save,'world'|'people'> {
    const people=Object.assign(Object.create(null) as Save['people'],this.characters)
    const seen=Date.now()
    for (const p of this.people.values()) people[p.name.toLowerCase()]=p.character(seen)
    const world:Common={time:this.world.time,weather:this.weather,creatures:this.creatures?.save()??this.savedCreatures}
    if (!this.info.building) world.things=this.things
    if (this.maps.size) world.maps=this.maps.save()
    return {world,people}
  }
  creatureViews() {
    if (this.frames) return this.frames
    const views=[...this.creatures?.views()??[]]
    for (const p of this.people.values()) if (p.ride) views.push(p.rideView())
    return this.frames=views
  }

  drop(item:string|number,count:number,at:Vec3,wear=0,powers?:number[]) {
    this.entities.drop(stack(typeof item==='string'?I[item]:item,count,wear,powers),at)
  }
  spawnXp(amount:number,at:Vec3) {
    if (!this.info.building && amount>0) this.entities.orb(amount,at)
  }
  shoot(from:Vec3,velocity:Vec3,by=0,shooter?:string,bow?:Stack) { return this.entities.shoot(from,velocity,by,shooter,bow) }
  explode(at:Vec3,power=4,byFizzler=false) { this.entities.explode(at,power,byFizzler) }
  breakBlock(at:Vec3,held:number,blast=false,source?:string,tool?:Stack) {
    const w=this.world,{x,y,z}=at,id=w.get(x,y,z),m=w.meta(x,y,z)
    if (!w.loaded(x,z)) return
    if (id===B.chest || id===B.dispenser || id===B.furnace || id===B.crafting_table || id===B.learning_table || id===B.anvil) spill(this,at)
    if (!this.info.building) {
      const drops=loot(id,m,held,Math.random,blast,tool)
      for (const t of drops) this.entities.drop(t,center(at))
      if (!blast && harvest(id,held)) {
        const pts=id===B.cage?cageBreakXp():drops[0]?.id===id?0:oreXp(id)
        if (pts>0) this.spawnXp(pts,center(at))
      }
      const above=w.get(x,y+1,z)
      if (isDoor(above) && !isDoor(id)) this.drop(above,1,center(at))
    }
    destroy(w,at)
    if (!blast) this.effect({kind:'break',id:itemFor(id,m),at},at,source)
  }

  // A later click must not target a block just placed or toggled by another player.
  usedCells?:Set<string>
  tick(controls:Inputs) {
    this.usedCells?.clear()
    const w=this.world
    // With nobody alive the world waits, so what they dropped does not vanish behind the death screen.
    if (![...this.people.values()].some(p=>p.awake)) return
    const thunder=tickWeather(this.weather,this.weatherRng),raining=this.weather.strength>.35
    for (const p of this.people.values()) {
      const c=controls instanceof Map?controls.get(p.id):Object.hasOwn(controls,p.id)?controls[p.id]:undefined
      p.active=!!p.step(c,thunder,raining)
    }
    if (!this.info.building) {
      this.sleep()
      tickKilns(this)
      if (this.maps.size) for (const p of this.people.values()) if (p.awake) for (const n of p.heldMaps()) this.maps.walk(w,n,p.player.x,p.player.z)
    }
    if (this.entities.all.length || this.entities.floats.size) this.entities.tick()
    this.creatures?.tick(false,raining)
    for (const p of this.people.values()) {
      const {cart:id,desk,station}=p.data.bag
      if (desk && station) {
        const [x,y,z]=station.split(',').map(Number),eye=p.eye()
        if (w.get(x,y,z)!==desk || Math.hypot(eye.x-x-.5,eye.y-y-.5,eye.z-z-.5)>6) p.life.action({kind:'close'})
      }
      if (id===undefined) continue
      const k=this.creatures?.chestOf?.(id),eye=p.eye()
      if (!k || !w.loaded(Math.floor(k.x),Math.floor(k.z)) || Math.hypot(eye.x-k.x,eye.y-k.y-.4,eye.z-k.z)>6) p.life.action({kind:'close'})
    }
    this.frames=undefined
    if (!this.info.building && (this.info.version??1)>=2 && this.creatures?.countNear && this.creatures.spawn) {
      const daylight=Math.max(0,Math.min(1,.45+Math.sin(((.18+w.time/24000)%1)*Math.PI*2)*2.7))
      const spawner={countNear:this.creatures.countNear,spawn:this.creatures.spawn}
      const timers=this.people.size>1?new SharedTimers(this.cageTimers):this.cageTimers
      for (const p of this.people.values()) if (!p.data.body.death)
        tickCages(w,this.info.seed,p.player,daylight,timers,spawner,this.cageRng)
    }
    if (w.plates) this.stepOn()
    w.tick(3,raining)
    for (const p of this.people.values()) {
      p.life.sync()
      if (p.active && p.milestones) {
        const {pack,armour}=p.data.bag
        p.milestones.checkTick((.18+w.time/24000)%1,p.player,pack,armour,this.creatureViews())
        p.milestones.onRide(p.ride,p.player.x,p.player.z)
      }
    }
  }

  private sleep() {
    let ready=false
    for (const p of this.people.values()) {
      const v=p.data.body
      if (v.death) continue
      if (!v.sleep || v.sleep>20) return
      if (v.sleep===20) ready=true
    }
    if (!ready || (.18+this.world.time/24000)%1<.5) return
    // Keep the scheduling wheel in phase across the night.
    this.world.time+=Math.floor((24000-this.world.time%24000)/32)*32
    for (const p of this.people.values()) if (!p.data.body.death) {
      p.data.body.sleep=20
      p.milestones?.onSleep()
    }
  }
}

// Overlapping activation ranges must advance a cage only once per world step.
class SharedTimers extends Map<string,number> {
  constructor(private timers:Map<string,number>) { super() }
  override get(key:string) { return this.has(key)?Infinity:this.timers.get(key) }
  override set(key:string,value:number) {
    if (!this.has(key)) this.timers.set(key,value)
    return super.set(key,value)
  }
}
