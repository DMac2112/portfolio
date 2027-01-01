import { B, BLOCKS, SOLID } from './core/blocks'
import { confine } from './core/wall'
import { body, move, type Body } from './core/physics'
import { copy, stack, store, strength, transfer, wear, I, ITEMS, type Stack } from './core/items'
import { P, baitTicks, emberArrowSeconds, tautFactor, tideBonus } from './core/powers'
import { ORB_MAGNET_RANGE, ORB_MAX_AGE, ORB_MERGE_RANGE, ORB_PICKUP_RANGE, orbSize, splitOrbs } from './core/experience'
import type { Vec3 } from './core/chunk'
import { raycast } from './core/ray'
import { boxes } from './core/shapes'
import { precipitationAt } from './core/weather'
import type { Game } from './game'
import type { Person } from './person'

export interface Entity {
  kind:'item'|'arrow'|'fuse'|'orb'; s:Stack; p:Body; v:Vec3; age:number; delay:number; owner:number; shooter?:string; stuck?:Vec3; origin?:Vec3; xp?:number
  /** An arrow from a bow with powers: damage multiplier and seconds of burning it brings. */
  taut?:number; burn?:number; free?:boolean
}
export interface Sprite extends Vec3 { id:number; kind:Entity['kind']|'flame'|'float'; yaw:number; pitch:number; age:number; of?:number }

/** Fishing numbers, in ticks (20 a second) and blocks. */
export const FLOAT={wait:[100,600],rain:.75,window:20,dip:.28,speed:.85,reach:32,xp:[1,3],substeps:2}
const JUNK=[I.stick,I.bone,I.string,I.leather,I.bowl],GOOD=[I.iron_ingot,I.golden_apple,I.bow,I.diamond]
/** What the line brings up: 55% silverfin, 25% mudgill, 15% junk, 5% good. Tidegift moves 2.5 points a strength from junk to good. */
export function catchOf(r:()=>number,tide=0):Stack {
  const x=r()
  if (x<.55) return stack(I.silverfin)
  if (x<.8) return stack(I.mudgill)
  if (x<.95-tideBonus(tide)) return stack(JUNK[Math.floor(r()*JUNK.length)])
  const i=Math.floor(r()*GOOD.length)
  return GOOD[i]===I.bow ? stack(I.bow,1,Math.floor(r()*ITEMS[I.bow].uses*.75)) : stack(GOOD[i])
}
/** A float is kept per person and never saved: it is gone when the world is. */
export interface Float { p:Vec3; v:Vec3; slot:number; state:'fly'|'water'|'ground'; wait:number; bite:number; age:number; bait?:number }
const distance=(a:Vec3,b:Vec3)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
export const center=({x,y,z}:Vec3)=>({x:x+.5,y:y+.5,z:z+.5})
const scatter=()=>({x:Math.random()*.22-.11,y:.2,z:Math.random()*.22-.11})
export class Entities {
  readonly floats=new Map<string,Float>()
  constructor(private g:Game,readonly all:Entity[]) {}
  private at(p:Vec3,width:number) {
    const b=body(p,width,width),w=this.g.world.wall
    if (w) confine(w,b,width/2)
    return b
  }
  /** `for` names who it is thrown to: it flies to that person, not the nearest one. */
  drop(s:Stack,at:Vec3,velocity?:Vec3,delay=velocity?40:10,to?:string) {
    if (!s.id) return
    this.all.push({kind:'item',s:copy(s),p:this.at(at,.24),v:velocity??scatter(),age:0,delay,owner:0,shooter:to})
  }
  /** Ticks to the next bite; Bait takes 4 seconds a strength off, never below one second. */
  private wait(f:Float) {
    const w=FLOAT.wait[0]+Math.floor(Math.random()*(FLOAT.wait[1]-FLOAT.wait[0]+1))
    return f.bait?Math.max(20,w-baitTicks(f.bait)):w
  }
  cast(who:Person,rod?:Stack) {
    const d=who.reach(),e=who.eye(),v=FLOAT.speed
    this.floats.set(who.id,{p:{x:e.x+d.x*.4,y:e.y+d.y*.4,z:e.z+d.z*.4},v:{x:d.x*v,y:d.y*v+.1,z:d.z*v},
      slot:who.state.selected,state:'fly',wait:0,bite:0,age:0,bait:rod&&strength(rod,P.bait)||0})
  }
  private afloat(p:Vec3) {
    const w=this.g.world,x=Math.floor(p.x),y=Math.floor(p.y-.05),z=Math.floor(p.z)
    if (!w.loaded(x,z) || w.get(x,y,z)!==B.water || w.meta(x,y,z)&8) return false
    const above=w.get(x,y+1,z)
    if (SOLID[above] || above===B.water || above===B.lava) return false
    p.y=y+boxes(B.water,w.meta(x,y,z))[4]/16
    return true
  }
  /** The person pulls the line in: a bite in time lands the catch, a float on the ground wears the rod. */
  pull(who:Person,rod:Stack) {
    const f=this.floats.get(who.id)
    if (!f) return false
    this.floats.delete(who.id)
    const g=this.g,building=g.info.building
    if (f.bite && f.state==='water' && this.afloat(f.p) && distance(f.p,who.player)<=FLOAT.reach) {
      // Ten ticks of flight: straight across at a tenth of the way a tick, up enough to cancel the fall.
      const c=catchOf(Math.random,strength(rod,P.tidegift)),dy=who.player.y+.9-f.p.y
      this.drop(c,f.p,{x:(who.player.x-f.p.x)/10,y:dy/10+.22,z:(who.player.z-f.p.z)/10},10,who.id)
      g.spawnXp(FLOAT.xp[0]+Math.floor(Math.random()*(FLOAT.xp[1]-FLOAT.xp[0]+1)),f.p)
      g.effect({kind:'splash',id:B.water,at:{x:f.p.x-.5,y:f.p.y-.5,z:f.p.z-.5}},f.p)
      if (c.id===I.silverfin || c.id===I.mudgill) who.milestones?.onCatch()
      if (!building) wear(rod,1)
    } else if (f.state==='ground' && !building) wear(rod,1)
    return true
  }
  private floatStep(f:Float,raining:boolean) {
    const g=this.g,w=g.world,{p,v}=f
    f.age++
    if (f.state==='water') {
      if (!this.afloat(p)) { f.state='fly'; f.bite=0; v.x=v.y=v.z=0; return }
      if (f.bite) { if (!--f.bite) f.wait=this.wait(f) }
      else if ((f.wait-=raining?1/FLOAT.rain:1)<=0) {
        f.bite=FLOAT.window
        g.effect({kind:'splash',id:B.water,at:{x:p.x-.5,y:p.y-.5,z:p.z-.5}},p)
      }
    } else if (f.state==='fly') {
      const n=FLOAT.substeps
      for (let i=0;i<n && f.state==='fly';i++) {
        const x=p.x+v.x/n,y=p.y+v.y/n,z=p.z+v.z/n,fx=Math.floor(x),fz=Math.floor(z)
        if (!w.loaded(fx,fz)) return false
        const fy=Math.floor(y),id=w.get(fx,fy,fz)
        if (id===B.lava) return false
        if (id===B.water) {
          p.x=x; p.z=z; p.y=fy+.5
          if (!this.afloat(p)) return false
          f.state='water'; f.wait=this.wait(f); v.x=v.y=v.z=0
          g.effect({kind:'splash',id:B.water,at:{x:p.x-.5,y:p.y-.5,z:p.z-.5}},p)
        } else if (SOLID[id]) { f.state='ground'; v.x=v.y=v.z=0 }
        else { p.x=x; p.y=y; p.z=z }
      }
      if (f.state==='fly') { v.x*=.99; v.z*=.99; v.y-=.04 }
    }
  }
  private tickFloats() {
    const g=this.g,w=g.world,rainy=g.weather.strength>.35
    for (const [id,f] of this.floats) {
      const who=g.people.get(id),p=f.p
      const held=who && (g.info.building ? who.state.slots[who.state.selected] : who.data.bag.pack[who.state.selected]?.id)
      if (!who || who.data.body.death || who.data.body.sleep || who.state.selected!==f.slot || held!==I.fishing_rod ||
          distance(p,who.player)>FLOAT.reach || p.y<-5) { this.floats.delete(id); continue }
      if (!w.loaded(Math.floor(p.x),Math.floor(p.z))) { this.floats.delete(id); continue }
      const raining=rainy && f.state==='water' && w.height(Math.floor(p.x),Math.floor(p.z))<=p.y+1 &&
        precipitationAt(g.info.seed,p.x,p.z,p.y)==='rain'
      if (this.floatStep(f,raining)===false) this.floats.delete(id)
    }
  }
  /** Every float as a sprite: `of` is -1 for the viewer's own, else the owner's body id. */
  floatSprites(viewer:Vec3,self:string,bodyOf:(id:string)=>number,net?:(f:object)=>number|undefined):(Sprite&{netId?:number})[] {
    const out:(Sprite&{netId?:number})[]=[]
    for (const [id,f] of this.floats) if (distance(f.p,viewer)<48)
      out.push({kind:'float',id:I.fishing_rod,x:f.p.x,y:f.p.y-(f.bite?FLOAT.dip:0),z:f.p.z,yaw:0,pitch:0,age:f.age,
        of:id===self?-1:bodyOf(id),...net&&{netId:net(f)}})
    return out
  }
  orb(total:number,at:Vec3) {
    for (const value of splitOrbs(total)) {
      const v={x:(Math.random()-.5)*.26,y:.18+Math.random()*.12,z:(Math.random()-.5)*.26}
      this.all.push({kind:'orb',s:stack(),p:this.at(at,.24),v,age:0,delay:6,owner:0,xp:value})
    }
  }
  prime(at:Vec3,chain=false) {
    this.all.push({kind:'fuse',s:stack(B.tnt),p:this.at(at,.94),v:scatter(),age:0,
      delay:chain?10+Math.floor(Math.random()*20):80,owner:0})
    this.g.effect({kind:'fuse',id:B.tnt},at)
  }
  shoot(from:Vec3,v:Vec3,owner=0,shooter?:string,bow?:Stack) {
    const taut=bow&&strength(bow,P.taut),ember=bow&&strength(bow,P.ember)
    const shot:Entity={kind:'arrow',s:stack(I.arrow),p:this.at(from,.06),v,age:0,delay:8,owner,shooter,origin:{...from},
      ...taut&&{taut:tautFactor(taut)},...ember&&{burn:emberArrowSeconds(ember)}}
    this.all.push(shot)
    this.g.effect({kind:'bow',id:0},from)
    return shot
  }
  explode(at:Vec3,power:number,byFizzler=false) {
    const g=this.g,w=g.world
    for (const p of g.people.values()) {
      if (p.data.body.death) continue
      const dist=distance(at,{...p.player,y:p.player.y+.8})
      const hpBefore=p.data.body.health
      const impact=1-dist/(power*2)
      if (impact>0) p.hurt(Math.floor((impact*impact+impact)*7*power+1),'You were caught in a blast.',at)
      if (byFizzler && !g.info.building) p.milestones?.onFizzlerBlast(p.data.body.health<hpBefore,dist)
    }
    g.creatures?.blast(at,power)
    g.effect({kind:'explosion',id:B.tnt,at})
    for (let x=Math.floor(at.x-power);x<=at.x+power;x++)
      for (let y=Math.floor(at.y-power);y<=at.y+power;y++)
        for (let z=Math.floor(at.z-power);z<=at.z+power;z++) {
          const id=w.get(x,y,z),h=BLOCKS[id].hardness
          if (!id || h<0 || h>=power*2 || !w.loaded(x,z)) continue
          const a={x,y,z},c=center(a)
          if (distance(c,at)+h*.22>=power*(.8+.2*Math.random())) continue
          if (id===B.tnt) { w.set(x,y,z,0); this.prime(c,true) }
          else g.breakBlock(a,0,true)
        }
  }
  private arrow(e:Entity) {
    const {p,v,owner}=e,g=this.g
    if (e.stuck) {
      const {x,y,z}=e.stuck
      if (!SOLID[g.world.get(x,y,z)]) { delete e.stuck; v.x=v.z=0; v.y=-.05 }
      else if (!owner && !e.free && e.age>8) {
        const person=this.nearest(p)
        if (person && distance(p,{...person.player,y:person.player.y+.8})<1.6) store(e.s,person.data.bag.pack)
      }
      return
    }
    const speed=Math.hypot(v.x,v.y,v.z)
    if (!speed) return
    const d={x:v.x/speed,y:v.y/speed,z:v.z/speed}
    const hit=raycast(g.world,p,d,speed,false,true),range=hit?.distance??speed
    const target=g.creatures?.aim(p,d,range)
    if (target && target.id!==owner) {
      g.creatures?.hit(target.id,Math.ceil(speed*2)*(e.taut??1),p,!owner,e.shooter,e.burn?{burn:e.burn}:undefined)
      if (!owner && e.origin) {
        const dt=target.distance??0
        g.people.get(e.shooter ?? '')?.milestones?.onBowHit(distance({x:p.x+d.x*dt,y:p.y+d.y*dt,z:p.z+d.z*dt},e.origin))
      }
      e.s=stack()
      return
    }
    if (owner) {
      let victim: ReturnType<Entities['nearest']>, best=Infinity
      for (const person of g.people.values()) {
        if (person.data.body.death || g.info.building) continue
        const a=person.player
        const t=Math.max(0,Math.min(range,(a.x-p.x)*d.x+(a.y+.9-p.y)*d.y+(a.z-p.z)*d.z))
        if (t<best && Math.hypot(a.x-p.x-d.x*t,a.z-p.z-d.z*t)<.45 && Math.abs(a.y+.9-p.y-d.y*t)<1) {
          best=t; victim=person
        }
      }
      if (victim) {
        victim.hurt(Math.ceil(speed*2)*(e.taut??1),'An arrow struck you.',p)
        e.s=stack()
        return
      }
    }
    if (hit && SOLID[g.world.get(hit.x,hit.y,hit.z)]) {
      e.stuck={x:hit.x,y:hit.y,z:hit.z}
      Object.assign(p,hit.point)
      return
    }
    p.x+=v.x; p.y+=v.y; p.z+=v.z
    v.x*=.99; v.z*=.99; v.y=v.y*.99-.05
  }
  private nearest(at:Vec3) {
    let best: (typeof this.g.people extends Map<string,infer P> ? P : never) | undefined
    let bestDistance=Infinity
    for (const p of this.g.people.values()) {
      if (p.data.body.death || this.g.info.building) continue
      const d=distance(at,{...p.player,y:p.player.y+.75})
      if (d<bestDistance) { best=p; bestDistance=d }
    }
    return best
  }
  tick() {
    if (this.floats.size) this.tickFloats()
    const g=this.g,w=g.world, list=this.all
    for (let i=list.length-1;i>=0;i--) {
      const e=list[i],{p,v,s}=e
      if (!w.loaded(Math.floor(p.x),Math.floor(p.z))) continue
      e.age++
      const angler=e.kind==='item' && e.shooter && g.people.get(e.shooter)
      const person=angler && !angler.data.body.death && !g.info.building ? angler : this.nearest(p)
      const near=person ? {...person.player,y:person.player.y+.75} : p
      if (e.kind==='arrow') {
        this.arrow(e)
        if (w.wall && confine(w.wall,p,p.width/2)) v.x=v.z=0
      } else if (e.kind==='orb') {
        const alive=!!person && e.age>=e.delay && (e.xp??0)>0
        const d=alive?distance(p,near):Infinity
        if (alive && d<ORB_PICKUP_RANGE) {
          person!.collectXp(e.xp!)
          e.xp=0
        } else {
          if (alive && d<ORB_MAGNET_RANGE) {
            const inv=1/Math.max(.001,d), pull=.07+(1-d/ORB_MAGNET_RANGE)*.16
            v.x=v.x*.78+(near.x-p.x)*inv*pull
            v.y=v.y*.78+(near.y-p.y)*inv*pull
            v.z=v.z*.78+(near.z-p.z)*inv*pull
          } else {
            v.y=p.water?Math.min(.06,v.y+.02):v.y-.04
          }
          move(w,p,v)
          if (p.grounded && d>=ORB_MAGNET_RANGE) {
            v.y=0; v.x*=.88; v.z*=.88
            if (Math.abs(v.x)<.004) v.x=0
            if (Math.abs(v.z)<.004) v.z=0
          }
          if (e.age%10===0 && (e.xp??0)>0) {
            const range=list.length>24?2.5:ORB_MERGE_RANGE
            for (let j=0;j<i && (e.xp??0)>0;j++) {
              const t=list[j]
              if (t.kind==='orb' && (t.xp??0)>0 && distance(p,t.p)<range) {
                t.xp=(t.xp??0)+(e.xp??0)
                t.age=Math.min(t.age,e.age)
                e.xp=0
              }
            }
          }
        }
        if (!(e.xp??0) || p.y<-5 || e.age>=ORB_MAX_AGE) list.splice(i,1)
        continue
      } else {
        v.y=p.water?Math.min(.08,v.y+.02):v.y-.04
        move(w,p,v)
        if (p.grounded) { v.y=0; v.x*=.65; v.z*=.65 }
        if (e.kind==='fuse') {
          if (e.age>=e.delay) { list.splice(i,1); this.explode(p,4) }
          continue
        }
        if (e.age%10===0) for (let j=0;j<i && s.id;j++) {
          const t=list[j]
          if (t.kind==='item' && t.shooter===e.shooter && t.s.id===s.id && distance(p,t.p)<1.1 && transfer(s,t.s))
            t.age=Math.min(t.age,e.age)
        }
        if (e.age>=e.delay && s.id && person) {
          const d=distance(p,near)
          if (d<1.3) {
            const n=s.count, id=s.id
            store(s,person.data.bag.pack)
            if (n>s.count) person.effect({kind:'pickup',id:0,
              pickup:{kind:'item',id,x:p.x,y:p.y,z:p.z,age:e.age,yaw:0,pitch:0}})
          } else if (d<2.6) {
            v.x=(near.x-p.x)*.22; v.y=(near.y-p.y)*.22; v.z=(near.z-p.z)*.22
          }
        }
      }
      if (!e.s.id || p.y< -5 || e.age>=(e.kind==='arrow'?1200:6000)) list.splice(i,1)
    }
  }
  sprites(viewer:Vec3):Sprite[] {
    const out:Sprite[]=[]
    for (const {kind,s,p,v,age,xp} of this.all) if (distance(p,viewer)<48)
      out.push({kind,id:kind==='orb'?orbSize(xp??1):s.id,x:p.x,y:p.y,z:p.z,age,
        yaw:Math.atan2(v.x,v.z),pitch:Math.atan2(v.y,Math.hypot(v.x,v.z))})
    return out
  }
}
