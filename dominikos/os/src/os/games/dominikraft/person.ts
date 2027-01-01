import { B, BLOCKS, SOLID, kind } from './core/blocks'
import { trample } from './core/simulation'
import { index, type Vec3 } from './core/chunk'
import { precipitationAt } from './core/weather'
import { MilestoneTracker } from './core/milestones'
import { cameraLabel, cycleCameraMode, resolveCamera, type CameraMode } from './camera'
import { ROOF_RADIUS, ROOF_SPAN } from './render/weather'
import { airBelow, body, canStand, move, physicsTick, type Body } from './core/physics'
import { MOUNTS, RIDE_DELAY, dismount, facing, glide, mountable, type Ride } from './ride'
import { roll } from './cart'
import { SHOCK, fallHurt, gallop, goodHorse, temper } from './horse'
import { raycast } from './core/ray'
import { confine } from './core/wall'
import { cageKind, dungeonsNear } from './core/dungeon'
import { boxes } from './core/shapes'
import { I, ITEMS, assign, itemFor, stack, store, strength, take, wear, type Stack } from './core/items'
import { P, emberBladeSeconds, finsFactor, keenDamage, shoveKnock } from './core/powers'
import { addXp, initialExperience } from './core/experience'
import { TRADE_OFFERS, countInPack, performSwap } from './core/swaps'
import { destroy } from './building'
import { ticks } from './core/mining'
import { Life, status } from './survival'
import { Use } from './use'
import { bag } from './core/inventory'
import { vitals } from './core/vitals'
import type { CreatureView } from './creatures/types'
import type { Character } from './people'
import { direction, neutral, starter, STEP, type Controls, type Effect, type Game, type View } from './game'

/** A person's body id: below every animal's, the own figure's -1 and the cages' -200 and lower, so the drawing never mixes them up. */
export function bodyId(id:string):number {
  let h=2166136261
  for (let i=0;i<id.length;i++) h=Math.imul(h^id.charCodeAt(i),16777619)
  return -1000-((h>>>0)%0x3fffffff)
}

const SPRINT = 5.61 // blocks a second
export class Person {
  readonly player:Body
  readonly state:Character
  readonly data:NonNullable<Character['survival']>
  readonly life=new Life(this)
  readonly use=new Use(this)
  readonly milestones?:MilestoneTracker
  active=false
  quiet=false
  private swing=0
  private swapTarget:number|null=null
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
  sneak = false
  private touchedWall=false
  ride?:Ride

  get info() { return this.game.info }
  get world() { return this.game.world }
  get weather() { return this.game.weather }
  get entities() { return this.game.entities }
  get creatures() { return this.game.creatures }
  /** Alive and on land that is there: only then does time pass for them. */
  get awake() { return !this.quiet && !this.data.body.death && this.world.loaded(Math.floor(this.player.x),Math.floor(this.player.z)) }

  constructor(readonly game:Game,readonly id:string,readonly name:string,saved?:Character,readonly visitor=false) {
    const {info,spawn}=game
    this.state = saved ? {...saved,name} : {
      name,seen:0,position:{...spawn},yaw:0,pitch:0,flying:false,selected:0,
      slots:info.building ? [...starter] : Array(9).fill(0),counts:Array(9).fill(0),
    }
    this.bodyYaw = this.state.yaw
    this.player = body(this.state.position)
    const r=saved?.ride
    // A boat that is also in the world's list is not ridden twice: the one in the list stays.
    if (r && mountable(r.kind) && !game.info.building && !game.savedCreatures?.creatures?.some(c=>c?.id===r.id)) {
      const horse=r.kind==='horse' ? goodHorse(r.horse) : undefined
      if (r.kind!=='horse' || horse) this.ride={id:r.id,kind:r.kind,coat:r.coat,hp:r.hp,...horse && {horse}}
    }
    if (this.ride) Object.assign(this.player,{width:MOUNTS[this.ride.kind].width,height:MOUNTS[this.ride.kind].height})
    // Older saves lack posture. Start low until the first loaded tick checks headroom.
    this.sneak = !this.ride && (saved?.sneaking ?? !!saved)
    if (this.sneak) this.player.height = 1.5
    this.player.fall = saved?.fall ?? 0
    this.velocity.y = saved?.velocityY ?? 0
    this.state.counts??=Array(9).fill(0)
    const old=saved?.survival
    this.data={
      bag:old?.body?.death ? bag() : {...bag(this.state.slots,this.state.counts),...old?.bag},
      body:{...vitals(),...old?.body},
      xp:initialExperience(old?.xp),
      spawn:{...old?.spawn??spawn},
    }
    const wall=this.world.wall
    if (wall) {
      confine(wall,this.player,this.player.width/2)
      confine(wall,this.data.spawn,this.player.width/2)
    }
    if (!info.building) {
      this.milestones = new MilestoneTracker(this.state.milestones, () => this.effect({ kind: 'levelup', id: 0 }))
      this.state.survival=this.data
      if (visitor) {
        // Put away as much as fits. Keep excess with the returning guest.
        const b=this.data.bag
        for (const s of [b.cursor,...b.grid,...b.bench??[]]) store(s,b.pack)
        for (const s of b.bench??[]) {
          store(s,b.grid)
          if (s.id) this.entities.drop(take(s,s.count),this.player)
        }
        delete b.bench; delete b.desk; delete b.shelves; delete b.offers
        if (!b.grid.some(s=>s.id)) b.grid.length=4
        this.life.open=!!b.cursor.id || b.grid.some(s=>s.id)
        this.life.sync()
      } else this.life.action({kind:'close'})
    }
  }

  effect(e:Effect) { this.game.send(this.id,e) }
  sound(e:Effect) { this.game.effect(e,e.at??this.player,this.id) }
  spawnXp(amount:number,at:Vec3) { this.game.spawnXp(amount,at) }
  shoot(from:Vec3,velocity:Vec3,by=0,_shooter?:string,bow?:Stack) { return this.game.shoot(from,velocity,by,this.id,bow) }
  notice(text:string) { this.text=text; this.timer=40 }
  dayNumber() { return Math.floor(0.18 + this.world.time / 24000) }
  openSwap(entityId:number) {
    if (this.info.building || this.data.body.death) return
    if (this.life.open) this.life.action({kind:'close'})
    this.swapTarget=entityId
    this.milestones?.onMeetVillager()
  }
  get trading() { return this.swapTarget }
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
  /** The numbers of the maps in the hotbar. */
  heldMaps() {
    const out:number[]=[]
    for (const s of this.data.bag.pack.slice(0,9)) if (s.id===I.map && !out.includes(s.wear)) out.push(s.wear)
    return out
  }
  /** An empty map in the hand becomes a map of the ground around here. */
  makeMap(s:Stack) {
    if (this.info.building || s.id!==I.empty_map) return
    const n=this.game.maps.make(this.player.x,this.player.z)
    if (n<0) { this.notice('This world has all the maps it can hold.'); return }
    const made=stack(I.map,1,n)
    take(s)
    if (!s.id) assign(s,made)
    else this.life.give(made)
  }
  /** Asleep at night and still waiting: somebody else in this world is up. */
  get abed() { return this.data.body.sleep===20 && (.18+this.world.time/24000)%1>=.5 }
  getUp() { if (this.abed) this.data.body.sleep=0 }
  cycleCamera() {
    this.state.camera = cycleCameraMode(this.state.camera ?? 0)
    this.notice('View: ' + cameraLabel(this.state.camera))
  }
  private point?:{yaw:number;pitch:number}
  aim() { return direction(this.state.yaw,this.state.pitch) }
  // Where the hand reaches: through the finger when there is one, else along the look direction.
  reach() { return this.point ? direction(this.point.yaw,this.point.pitch) : this.aim() }
  private eyeHeight() { return this.ride ? MOUNTS[this.ride.kind].eye : this.sneak ? 1.27 : 1.62 }
  eye() { const {x,y,z}=this.player; return {x,y:y+this.eyeHeight(),z} }
  hurt(amount:number,cause:string,from?:Vec3) { this.life.hurt(amount,cause,from) }
  collectXp(amount:number) {
    if (this.info.building || amount<=0) return
    const {leveledUp,level}=addXp(this.data.xp,amount)
    this.effect({kind:'orb',id:0,volume:.35})
    if (leveledUp) this.effect({kind:'levelup',id:0})
    this.milestones?.onLevel(level)
  }
  character(seen=Date.now()):Character {
    this.life.sync()
    const {x,y,z}=this.player
    const saved:Character={...this.state,seen,position:{x,y,z},sneaking:this.player.height<1.8,
      fall:this.player.fall,velocityY:this.velocity.y,milestones:this.milestones?.save()}
    if (this.ride) saved.ride={...this.ride,...this.ride.horse && {horse:{...this.ride.horse}}}
    else delete saved.ride
    if (!this.info.building) {
      // The station lives in the world. Only the cursor, crafting grid and learning bench travel with the character.
      const {pack,armour,cursor,grid,bench,desk,shelves}=this.data.bag
      saved.survival={...this.data,bag:{pack,armour,cursor,grid,...bench && {bench,desk,shelves}}}
    }
    return saved
  }
  other() {
    const held=this.state.slots[this.state.selected]
    // Swing counts 5 to 0; the drawing wants 0 to 1 running forward, and rests at 0.
    const body:CreatureView={...this.playerBody(),id:bodyId(this.id),holding:held>0,swing:this.swing>0?(5-this.swing)/5:0}
    return {id:this.id,name:this.name,body,held,swing:this.swing}
  }
  private playerBody():CreatureView {
    const {x,z}=this.player,{yaw,pitch}=this.state,y=this.player.y+(this.ride?MOUNTS[this.ride.kind].seat:0)
    const ix=Math.floor(x), iy=Math.max(0,Math.min(127,Math.floor(y+1))), iz=Math.floor(z)
    const ch=this.world.chunkAt(ix,iz), ci=index(ix,iy,iz)
    let headYaw=yaw-this.bodyYaw
    while (headYaw>Math.PI) headYaw-=Math.PI*2
    while (headYaw<-Math.PI) headYaw+=Math.PI*2
    return {
      id:-1,kind:'player',coat:'default',baby:false,tame:false,sitting:false,sheared:false,
      x,y,z,yaw:this.bodyYaw,headYaw:Math.max(-1,Math.min(1,headYaw)),headPitch:pitch,
      walk:this.walkDist,speed:this.walkSpeed,hurt:this.data.body.safe/10,
      death:this.data.body.death?1:0,fuse:0,pose:this.data.body.sleep&&!this.data.body.death?1:0,
      sky:ch?ch.sky[ci]:15,block:ch?ch.light[ci]:0,sneaking:this.sneak,above:airBelow(this.world,this.player),
      ...this.ride && {seated:true},
      armour:this.info.building?[]:this.data.bag.armour.map(a=>a.id?ITEMS[a.id].key:'').filter(Boolean),
    }
  }
  get mountYaw() { return this.bodyYaw }
  /** The mount drawn under its rider, as any other creature. */
  rideView():CreatureView {
    const r=this.ride!,{x,y,z}=this.player
    const ix=Math.floor(x), iy=Math.max(0,Math.min(127,Math.floor(y+1))), iz=Math.floor(z)
    const ch=this.world.chunkAt(ix,iz), ci=index(ix,iy,iz)
    return {id:r.id,kind:r.kind,coat:r.coat,baby:false,tame:!!r.horse?.tame,sitting:false,sheared:false,x,y,z,yaw:this.bodyYaw,
      headYaw:0,headPitch:0,walk:this.walkDist,speed:this.walkSpeed,hurt:0,death:0,fuse:0,pose:0,
      sky:ch?ch.sky[ci]:15,block:ch?ch.light[ci]:0,above:0,...r.horse?.saddle && {saddle:true}}
  }
  /** Sit down on a mount at `at`: the body takes its size, the mount is part of the rider from here on. */
  mounted(r:Ride,at:Vec3,yaw:number,rolling?:Vec3) {
    this.ride=r
    Object.assign(this.player,{x:at.x,y:at.y,z:at.z,width:MOUNTS[r.kind].width,height:MOUNTS[r.kind].height,grounded:!!rolling,fall:0})
    this.state.position={x:at.x,y:at.y,z:at.z}
    this.state.flying=false
    this.sneak=false
    this.velocity=rolling ?? {x:0,y:0,z:0}
    this.walkVelocity={x:this.velocity.x,z:this.velocity.z}
    this.life.impulse={x:0,z:0}
    this.bodyYaw=yaw
    this.walkSpeed=0
    this.use.hold(RIDE_DELAY)
  }
  /** Stand up at `at`, walking size again. */
  dismounted(at:Vec3) {
    this.ride=undefined
    Object.assign(this.player,{x:at.x,y:at.y,z:at.z,width:.6,height:1.8,grounded:false,fall:0})
    this.state.position={x:at.x,y:at.y,z:at.z}
    this.velocity={x:0,y:0,z:0}
    this.walkVelocity={x:0,z:0}
    this.walkSpeed=0
    this.use.hold(RIDE_DELAY)
  }
  /** Death or leaving: the mount goes back into the world at once. False when it could not (then the person keeps it). */
  release() { return dismount(this,true) }
  // The host needs only this panel for the guest, not a second camera and scene.
  tradePanel(view:Pick<View,'swap'|'notice'>={}) {
    if (this.swapTarget!==null && this.creatures?.swapView) {
      const sv=this.creatures.swapView(this.swapTarget,this.dayNumber())
      if (sv) {
        sv.have=TRADE_OFFERS[sv.trade].map(o=>countInPack(this.data.bag.pack,I[o.give]))
        view.swap=sv
      } else this.swapTarget=null
    }
    if (this.timer) view.notice=this.text
    return view
  }
  view(full=true):View {
    const {x,y,z} = this.player
    const {yaw,pitch,slots,counts,selected,flying} = this.state
    const camera:CameraMode = this.state.camera ?? 0
    const eye = {x,y:y+this.eyeHeight(),z}
    const ray = raycast(this.world,eye,this.reach(),this.info.building ? 5 : 4.5)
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
    const view:View={others:[],grounded:this.player.grounded,sneaking:this.sneak,glow,eye,hit,target:hit ? this.world.get(hit.x,hit.y,hit.z) : 0,
      meta:hit ? this.world.meta(hit.x,hit.y,hit.z) : 0,slots,counts,selected,flying,bob:this.bob,sprint:this.sprint,cracks:this.cracks,
      day:(.18+this.world.time/24000)%1, underwater, camera, cameraDist:cam.distance, cameraUnderwater}
    if (this.ride) view.riding=true
    if (full) {
      if (!this.info.building) {
        view.status=status(this.data,underwater)
        // Waiting for somebody: the dark stays a little see-through.
        if (this.abed) view.status.sleep=23
        if (this.milestones) view.milestones=this.milestones.list()
      }
      if (this.life.open) view.bag=this.data.bag
      if (!this.info.building) {
        const held=this.data.bag.pack[selected],m=held.id===I.map?this.game.maps.get(held.wear):undefined
        if (m) view.map={n:held.wear,version:m.version,ox:m.ox,oz:m.oz}
      }
      this.tradePanel(view)
      if (this.use.charge) view.charge=this.use.charge
      if (this.entities.all.length) view.sprites=this.entities.sprites(this.player)
      if (this.entities.floats.size) view.sprites=[...view.sprites??[],...this.entities.floatSprites(this.player,this.id,bodyId)]
      if (this.creatures) view.creatures=this.game.creatureViews()
      else if (this.ride) view.creatures=[this.rideView()]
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
      if (camera) view.playerBody=this.playerBody()
      if (this.game.people.size>1) for (const other of this.game.people.values())
        if (other!==this) view.others.push(other.other())
    }
    return view
  }

  // Everything needed to restart movement and the two hand cooldowns at an ack.
  motion() {
    const {x,y,z,grounded,water,ladder,fall}=this.player
    const {yaw,pitch,selected,flying}=this.state
    return {x,y,z,grounded,water,ladder,fall,yaw,pitch,selected,flying,vy:this.velocity.y,
      wx:this.walkVelocity.x,wz:this.walkVelocity.z,ix:this.life.impulse.x,iz:this.life.impulse.z,
      sneak:this.sneak,sprint:this.sprint,cracks:this.cracks,cracking:this.cracking,delay:this.delay,
      attack:this.attack,bob:this.bob,swing:this.swing,stride:this.stride,bodyYaw:this.bodyYaw,
      walkDist:this.walkDist,walkSpeed:this.walkSpeed,
      ride:this.ride && {id:this.ride.id,kind:this.ride.kind,coat:this.ride.coat,...this.ride.horse && {hp:this.ride.hp,horse:{...this.ride.horse}}},
      ...this.use.checkpoint()}
  }
  restore(m:ReturnType<Person['motion']>) {
    const {x,y,z,grounded,water,ladder,fall,yaw,pitch,selected,flying}=m
    const was=this.ride,mount=m.ride && mountable(m.ride.kind) ? m.ride : undefined
    this.ride=mount && {id:mount.id,kind:mount.kind as Ride['kind'],coat:mount.coat,hp:mount.hp ?? (was?.id===mount.id ? was.hp : 4),
      ...mount.horse && {horse:{...mount.horse}}}
    const size=this.ride ? MOUNTS[this.ride.kind] : {width:.6,height:m.sneak?1.5:1.8}
    Object.assign(this.player,{x,y,z,grounded,water,ladder,fall,width:size.width,height:size.height})
    Object.assign(this.state,{position:{x,y,z},yaw,pitch,selected,flying})
    this.velocity={x:m.wx,y:m.vy,z:m.wz}
    this.walkVelocity={x:m.wx,z:m.wz}
    this.life.impulse={x:m.ix,z:m.iz}
    this.sneak=m.sneak; this.sprint=m.sprint; this.cracks=m.cracks; this.cracking=m.cracking
    this.delay=m.delay; this.attack=m.attack; this.bob=m.bob; this.swing=m.swing
    this.stride=m.stride; this.bodyYaw=m.bodyYaw; this.walkDist=m.walkDist; this.walkSpeed=m.walkSpeed
    this.use.restore(m)
  }

  private sail(c:Controls) {
    const {sin,cos}={sin:Math.sin(this.state.yaw),cos:Math.cos(this.state.yaw)}
    this.sprint=false
    const travel=glide(this.world,this.player,this.velocity,this.walkVelocity,sin*c.forward+cos*c.right,sin*c.right-cos*c.forward,true)
    return {travel,jumped:false}
  }
  /** A cart rolls on its rail: the wish is only a push, the track decides the way. The host alone lights feeling rails. */
  private rails(c:Controls,predict:boolean) {
    const f=c.forward,r=c.right,n=Math.max(1,Math.hypot(f,r)),sin=Math.sin(this.state.yaw),cos=Math.cos(this.state.yaw)
    this.sprint=false
    const t=roll(this.world,this.player,this.velocity,{x:(sin*f+cos*r)/n,z:(sin*r-cos*f)/n},true,!predict)
    this.walkVelocity.x=this.velocity.x; this.walkVelocity.z=this.velocity.z
    this.player.fall=0
    return {travel:{...t,landed:0,touched:false} as ReturnType<typeof glide>,jumped:false}
  }
  private canter(c:Controls) {
    this.sprint=false
    return {travel:gallop(this.world,this.player,this.velocity,this.walkVelocity,this.ride!.horse!,c),jumped:false}
  }
  /** Falls hurt the horse, an untamed one gets used to the rider or throws him, and one that is dead lets him down. */
  private horseTick(travel:{landed:number},predict:boolean,feedback:boolean) {
    const r=this.ride!,h=r.horse!
    r.hp-=fallHurt(travel.landed)
    travel.landed=0
    if (r.hp<=0) { this.notice('Your horse has died.'); dismount(this,true,0); return }
    const end=temper(h)
    if (end==='throw') { this.notice('The horse threw you off.'); dismount(this,true,SHOCK) }
    else if (end==='tame') {
      this.notice('The horse trusts you now.')
      this.milestones?.onTame('horse')
      if (!predict || feedback) this.sound({kind:'love',id:0,at:{x:this.player.x,y:this.player.y+1.5,z:this.player.z}})
    }
  }
  private walk(c:Controls) {
    const p = this.player, s = this.state, v = this.velocity, w = this.world, vital=this.data.body
    this.sprint = c.sprint && !this.sneak && c.forward > 0 && vital.food>=6
    let speed = s.flying ? 10.9 : this.sneak ? 1.3 : this.sprint ? SPRINT : 4.32
    if (p.water && !s.flying) {
      const fins = strength(this.data.bag.armour[3], P.fins)
      if (fins) speed *= finsFactor(fins)
    }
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
    return {travel,jumped}
  }

  step(c:Controls|undefined,thunder:boolean,raining:boolean,predict=false,feedback=false) {
    const p = this.player, s = this.state, v = this.velocity, w = this.world
    const vital=this.data.body
    if (!this.awake) return
    if (!predict) {
      this.life.checkSpawn()
      if (c?.jump) this.getUp()
      const up=this.abed && [...this.game.people.values()].find(p=>!p.data.body.sleep && !p.data.body.death)
      if (up) { this.text=`Waiting for ${up.name} to sleep too. Jump to get up.`; this.timer=2 }
    }
    if (this.swing) this.swing--
    if (!c) this.walkVelocity.x=this.walkVelocity.z=0
    if (!c || this.life.open || this.swapTarget!==null || vital.sleep) c={...neutral(),selected:s.selected,yaw:s.yaw,pitch:s.pitch}
    if (this.timer) this.timer--
    this.point = c.point
    s.yaw = c.yaw
    s.pitch = c.pitch
    s.selected = c.selected
    if (this.ride && c.sneak) dismount(this,false)
    if (this.info.building && c.toggleFlight && !this.ride) { s.flying = !s.flying; v.y = 0 }
    const wantSneak = c.sneak && !s.flying
    if (this.ride) this.sneak = false
    else if (wantSneak) {
      p.height = 1.5
      this.sneak = true
    } else if (p.height < 1.8) {
      if (canStand(w, p, 1.8)) { p.height = 1.8; this.sneak = false }
      else this.sneak = true
    } else this.sneak = false
    const {travel,jumped}=this.ride ? this.ride.horse ? this.canter(c) : this.ride.kind==='cart' ? this.rails(c,predict) : this.sail(c) : this.walk(c)
    if (this.ride?.horse) this.horseTick(travel,predict,feedback)
    if (travel.touched && !this.touchedWall) {
      this.touchedWall=true
      this.notice('The wall keeps this world safe in here. To go on, press Esc and keep the world as a file.')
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
    if (this.ride?.kind==='cart') this.bodyYaw = facing(this.bodyYaw, v.x, v.z)
    else if (walked > .001) this.bodyYaw += dyaw * .45
    else if (Math.abs(dyaw) > .85) this.bodyYaw += dyaw - Math.sign(dyaw) * .85
    if (p.grounded && !s.flying && !this.ride && walked > .001) {
      this.bob += walked*3.6
      this.stride += walked
      if (this.stride > 1.75) {
        this.stride = 0
        if (!predict || feedback) this.sound({kind:'step',id:w.get(Math.floor(p.x),Math.floor(p.y-.05),Math.floor(p.z))})
      }
    } else this.bob = 0
    s.position = {x:p.x,y:p.y,z:p.z}
    const view=this.view(false)
    if (predict) {
      if (!this.life.open && !vital.sleep && !vital.death) this.interact(c,view,true,feedback)
      else this.use.cancel()
      return true
    }
    const px = Math.floor(p.x), pz = Math.floor(p.z)
    const localPrecip = this.weather.strength > 0.01 ? precipitationAt(this.info.seed, px, pz, Math.floor(p.y)) : 'dry'
    const outdoors = p.y + p.height >= w.height(px, pz)
    if (thunder && localPrecip !== 'dry') this.effect({ kind: 'thunder', id: 0, volume: outdoors ? 0.85 : 0.4 })
    if (!this.info.building) {
      if (!s.flying && !this.ride) trample(w,p,travel.landed)
      this.life.tick(view.underwater,this.ride?0:walked,travel.landed,this.sprint,jumped)
    }
    if (!this.info.building && raining && localPrecip === 'rain' && outdoors && vital.fire > 0) vital.fire = 0
    if (!this.life.open && this.swapTarget===null && !vital.sleep && !vital.death) this.interact(c,view)
    else this.use.cancel()
    return true
  }

  private interact(c:Controls,v:View,predict=false,feedback=false) {
    const {slots,selected:i}=this.state,building=this.info.building,h=v.hit,id=v.target
    if (c.mine || c.place) this.swing=5
    if (!predict && building && c.equip) slots[i]=c.equip
    const s=building?stack(c.equip||slots[i]):this.data.bag.pack[i]
    if (!predict && c.drop && s.id) {
      if (building) slots[i]=0
      else this.life.toss(take(s))
    }
    if (!predict && c.pick && id) {
      const item=itemFor(id,this.world.meta(h!.x,h!.y,h!.z)),j=slots.indexOf(item)
      if (j>=0) this.state.selected=j
      else if (building) slots[i]=item
    }
    if (this.attack) this.attack--
    // Only solid blocks shield a creature: a torch or tall grass in front of it does not swallow the tap.
    const reach=building?5:4.5
    const shield=h && !SOLID[id] ? raycast(this.world,v.eye,this.reach(),reach,false,true) : h
    const target=(c.mine || c.place)?(this.game.mounts??this.creatures)?.aim(v.eye,this.reach(),shield?.distance??reach):null
    if (!predict && h && c.place && this.game.usedCells?.has([h.x,h.y,h.z].join(','))) return
    if (this.use.run(c,v,s,target?.id,predict,feedback)) { this.cracks=0; return }
    if (target && this.creatures && (c.mine || c.point && c.place)) {
      if (!this.attack) {
        const keen=strength(s,P.keen),shove=strength(s,P.shove),ember=ITEMS[s.id].tool==='sword'?strength(s,P.ember):0
        this.creatures?.hit(target.id,ITEMS[s.id].damage+keenDamage(keen),v.eye,true,this.id,
          shove||ember?{knock:shoveKnock(shove),burn:ember&&emberBladeSeconds(ember)}:undefined)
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
    this.cracks+=building?1:1/ticks(id,s.id,!this.player.grounded,v.underwater,strength(s,P.swift))
    if (this.cracks>=1-1e-8) {
      if (predict) {
        const item=itemFor(id,this.world.meta(h.x,h.y,h.z))
        destroy(this.world,h)
        if (feedback) this.sound({kind:'break',id:item,at:h})
      }
      else {
        const m=this.world.meta(h.x,h.y,h.z)
        this.game.breakBlock(h,s.id,false,this.id,s)
        if (id===B.crops && (m&7)===7 && kind(m)<3) this.milestones?.onHarvest()
      }
      if (!building && !predict) {
        this.data.body.exhaustion+=.005
        const tool=ITEMS[s.id].tool
        if (tool!=='hand' && (BLOCKS[id].hardness>0 || tool==='shears')) wear(s,tool==='sword'?2:1)
      }
      this.cracks=0
      this.delay=building?4:2
    } else if ((!predict || feedback) && this.world.time%5===0) this.sound({kind:'dig',id:itemFor(id,this.world.meta(h!.x,h!.y,h!.z))})
  }
}
