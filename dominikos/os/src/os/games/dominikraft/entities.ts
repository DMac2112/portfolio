import { B, BLOCKS, SOLID } from './core/blocks'
import { confine } from './core/wall'
import { body, move, type Body } from './core/physics'
import { stack, store, transfer, I, type Stack } from './core/items'
import { ORB_MAGNET_RANGE, ORB_MAX_AGE, ORB_MERGE_RANGE, ORB_PICKUP_RANGE, orbSize, splitOrbs } from './core/experience'
import type { Vec3 } from './core/chunk'
import { raycast } from './core/ray'
import type { Game } from './game'

export interface Entity {
  kind:'item'|'arrow'|'fuse'|'orb'; s:Stack; p:Body; v:Vec3; age:number; delay:number; owner:number; stuck?:Vec3; origin?:Vec3; xp?:number
}
export interface Sprite extends Vec3 { id:number; kind:Entity['kind']|'flame'; yaw:number; pitch:number; age:number }
const distance=(a:Vec3,b:Vec3)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)
export const center=({x,y,z}:Vec3)=>({x:x+.5,y:y+.5,z:z+.5})
const scatter=()=>({x:Math.random()*.22-.11,y:.2,z:Math.random()*.22-.11})
export class Entities {
  constructor(private g:Game,readonly all:Entity[]) {}
  private at(p:Vec3,width:number) {
    const b=body(p,width,width),w=this.g.world.wall
    if (w) confine(w,b,width/2)
    return b
  }
  drop(s:Stack,at:Vec3,velocity?:Vec3) {
    if (!s.id) return
    this.all.push({kind:'item',s:{...s},p:this.at(at,.24),v:velocity??scatter(),age:0,delay:velocity?40:10,owner:0})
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
    this.g.effect({kind:'fuse',id:B.tnt})
  }
  shoot(from:Vec3,v:Vec3,owner=0) {
    this.all.push({kind:'arrow',s:stack(I.arrow),p:this.at(from,.06),v,age:0,delay:8,owner,origin:{...from}})
    this.g.effect({kind:'bow',id:0})
  }
  explode(at:Vec3,power:number,byFizzler=false) {
    const g=this.g,w=g.world,p=g.player
    const dist=distance(at,{...p,y:p.y+.8})
    const hpBefore=g.data.body.health
    const impact=1-dist/(power*2)
    if (impact>0) g.hurt(Math.floor((impact*impact+impact)*7*power+1),'You were caught in a blast.',at)
    if (byFizzler && !g.info.building) g.milestones?.onFizzlerBlast(g.data.body.health<hpBefore,dist)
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
      else if (!owner && e.age>8 && distance(p,{...g.player,y:g.player.y+.8})<1.6)
        store(e.s,g.data.bag.pack)
      return
    }
    const speed=Math.hypot(v.x,v.y,v.z)
    if (!speed) return
    const d={x:v.x/speed,y:v.y/speed,z:v.z/speed}
    const hit=raycast(g.world,p,d,speed,false,true),range=hit?.distance??speed
    const target=g.creatures?.aim(p,d,range)
    if (target && target.id!==owner) {
      g.creatures?.hit(target.id,Math.ceil(speed*2),p,!owner)
      if (!owner && e.origin) {
        const dt=target.distance??0
        g.milestones?.onBowHit(distance({x:p.x+d.x*dt,y:p.y+d.y*dt,z:p.z+d.z*dt},e.origin))
      }
      e.s=stack()
      return
    }
    if (owner) {
      const a=g.player
      const t=Math.max(0,Math.min(range,(a.x-p.x)*d.x+(a.y+.9-p.y)*d.y+(a.z-p.z)*d.z))
      if (Math.hypot(a.x-p.x-d.x*t,a.z-p.z-d.z*t)<.45 && Math.abs(a.y+.9-p.y-d.y*t)<1) {
        g.hurt(Math.ceil(speed*2),'An arrow struck you.',p)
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
  tick() {
    const g=this.g,w=g.world, list=this.all
    const near={...g.player,y:g.player.y+.75}
    for (let i=list.length-1;i>=0;i--) {
      const e=list[i],{p,v,s}=e
      if (!w.loaded(Math.floor(p.x),Math.floor(p.z))) continue
      e.age++
      if (e.kind==='arrow') {
        this.arrow(e)
        if (w.wall && confine(w.wall,p,p.width/2)) v.x=v.z=0
      } else if (e.kind==='orb') {
        const alive=!g.data.body.death && !g.info.building && e.age>=e.delay && (e.xp??0)>0
        const d=alive?distance(p,near):Infinity
        if (alive && d<ORB_PICKUP_RANGE) {
          g.collectXp(e.xp!)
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
          if (t.kind==='item' && t.s.id===s.id && distance(p,t.p)<1.1 && transfer(s,t.s))
            t.age=Math.min(t.age,e.age)
        }
        if (e.age>=e.delay && s.id && !g.data.body.death && !g.info.building) {
          const d=distance(p,near)
          if (d<1.3) {
            const n=s.count, id=s.id
            store(s,g.data.bag.pack)
            if (n>s.count) g.effect({kind:'pickup',id:0,
              pickup:{kind:'item',id,x:p.x,y:p.y,z:p.z,age:e.age,yaw:0,pitch:0}})
          } else if (d<2.6) {
            v.x=(near.x-p.x)*.22; v.y=(near.y-p.y)*.22; v.z=(near.z-p.z)*.22
          }
        }
      }
      if (!e.s.id || p.y< -5 || e.age>=(e.kind==='arrow'?1200:6000)) list.splice(i,1)
    }
  }
  sprites():Sprite[] {
    const out:Sprite[]=[]
    for (const {kind,s,p,v,age,xp} of this.all) if (distance(p,this.g.player)<48)
      out.push({kind,id:kind==='orb'?orbSize(xp??1):s.id,x:p.x,y:p.y,z:p.z,age,
        yaw:Math.atan2(v.x,v.z),pitch:Math.atan2(v.y,Math.hypot(v.x,v.z))})
    return out
  }
}
