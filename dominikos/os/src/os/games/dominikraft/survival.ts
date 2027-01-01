import { B, BLOCKS, SOLID } from './core/blocks'
import type { Vec3 } from './core/chunk'
import { act, type Bag, type Action } from './core/inventory'
import { I, ITEMS, assign, slots, stack, store, take, wear, type Stack } from './core/items'
import { fire, furnace, type Furnace } from './core/furnace'
import { DUNGEON_CHEST_FLAG, dungeonChestLoot } from './core/dungeon'
import { VILLAGE_CHEST_FLAG, villageChestLoot } from './core/village'
import { deskOffers, learn, pay, shelvesAround } from './core/learning'
import { deathDropXp, furnaceXp, initialExperience, xpProgress } from './core/experience'
import { damage, defence, hazards, onHay, vitals } from './core/vitals'
import { body } from './core/physics'
import { center, type Entity } from './entities'
import type { Person } from './person'
import type { Game } from './game'

export const address=({x,y,z}:Vec3)=>[x,y,z].join(',')
export interface Survival {
  bag:Bag; body:ReturnType<typeof vitals>; xp:ReturnType<typeof initialExperience>; spawn:Vec3
  entities:Entity[]; chests:Record<string,Stack[]>; kilns:Record<string,Furnace>
}
export function status(d:Person['data'],underwater=false) {
  const b=d.body
  return {underwater,health:Math.ceil(b.health),food:b.food,air:Math.ceil(Math.max(0,b.breath)/30),
    armour:defence(d.bag.armour),hurt:b.safe,death:b.death,sleep:b.sleep,fire:b.fire>0,
    level:d.xp.level,xpProgress:xpProgress(d.xp),
    wear:d.bag.pack.slice(0,9).map(s=>s.wear),shine:d.bag.pack.slice(0,9).map(s=>!!s.powers)}
}

export class Life {
  open=false
  private respawning=false
  checkSpawn() {
    if (!this.respawning) return
    const {player:p,world:w}=this.g,x=Math.floor(p.x),z=Math.floor(p.z)
    this.respawning=false
    const safe=(a:number,y:number,b:number)=>{
      if (!w.loaded(a,b) || y<1 || y>128) return false
      const floor=w.get(a,y-1,b)
      return SOLID[floor] && floor!==B.cactus && BLOCKS[floor].shape==='cube' &&
        !w.get(a,y,b) && !w.get(a,y+1,b)
    }
    // Search near the original elevation, with a walkable way out of the column.
    const base=Math.floor(p.y)
    for (let r=0;r<=16;r++) for (const dy of [0,1,-1,2,-2]) {
      const y=base+dy
      for (let a=x-r;a<=x+r;a++) for (let b=z-r;b<=z+r;b++) {
        if (Math.max(Math.abs(a-x),Math.abs(b-z))!==r || !safe(a,y,b)) continue
        if (!safe(a+1,y,b) && !safe(a-1,y,b) && !safe(a,y,b+1) && !safe(a,y,b-1)) continue
        Object.assign(p,{x:a+.5,y,z:b+.5})
        return
      }
    }
    let y=128
    while (y>0 && !w.get(x,y-1,z)) y--
    Object.assign(p,{x:x+.5,y,z:z+.5})
  }
  impulse={x:0,z:0}
  constructor(private g:Person) {}
  sync() {
    const {state:s,data:d}=this.g
    if (this.g.info.building) return
    for (let i=0;i<9;i++) {
      s.slots[i]=d.bag.pack[i].id
      s.counts[i]=d.bag.pack[i].count
    }
  }
  station(id:number,at:Vec3) {
    if (this.open) this.action({kind:'close'})
    const d=this.g.game.things,b=this.g.data.bag,k=address(at)
    b.station=k
    if (id===B.chest || id===B.dispenser) {
      const m=this.g.world.meta(at.x,at.y,at.z),box=id===B.chest
      if (!(k in d.chests)) {
        d.chests[k]=box&&m&DUNGEON_CHEST_FLAG?dungeonChestLoot(this.g.info.seed,at.x,at.y,at.z):
          box&&m&VILLAGE_CHEST_FLAG?villageChestLoot(this.g.info.seed,at.x,at.y,at.z):slots(27)
      }
      if (box&&m&DUNGEON_CHEST_FLAG) this.g.milestones?.onDungeonChest()
      // A dispenser shows the first 9 places; they are the same stacks the chest array holds.
      b.chest=box?d.chests[k]:d.chests[k].slice(0,9)
      this.g.game.effect({kind:'chest',id},at)
    } else if (id===B.furnace) b.kiln=d.kilns[k]??=furnace()
    else if (id===B.learning_table || id===B.anvil) {
      const w=this.g.world
      b.grid=slots(4)
      b.bench=slots(2)
      b.desk=id
      b.shelves=shelvesAround((x,y,z)=>w.get(x,y,z),at.x,at.y,at.z)
      b.offers=[]
    } else b.grid=slots(9)
    this.open=true
  }
  /** Open a chest cart: the window holds the cart's own places. */
  cart(id:number,s:Stack[],at:Vec3) {
    if (this.open) this.action({kind:'close'})
    const b=this.g.data.bag
    b.cart=id; b.chest=s
    this.g.game.effect({kind:'chest',id:B.chest},at)
    this.open=true
  }
  action(a:Action) {
    const g=this.g,d=g.data
    if (a.kind==='respawn' && d.body.death) {
      d.body=vitals()
      const p={...d.spawn}
      this.respawning=true
      Object.assign(g.player,body(p))
      g.state.position=p
      g.velocity={x:0,y:0,z:0}
      this.impulse={x:0,z:0}
      g.creatures?.clear(p)
    } else if (a.kind==='learn') {
      // The host works the offers out again; nothing but the place of the offer is read from the message.
      if (this.open && learn(d.bag,d.xp,a.offer)) g.effect({kind:'pickup',id:0})
    } else if (a.kind==='open' && !d.body.death) this.open=true
    else if (this.open || a.kind==='close') {
      const kilnOut=d.bag.kiln?{...d.bag.kiln.slots[2]}:null
      const kilnRef=d.bag.kiln
      // The anvil asks its levels of the host's own count and is paid once, after the things were taken.
      const cost=act(d.bag,a,s=>a.kind==='close' && d.bag.desk?g.entities.drop(s,g.player):this.toss(s),g.info.building?1/0:d.xp.level)
      if (cost) {
        if (!g.info.building) pay(d.xp,cost)
        this.tire()
      }
      if (kilnOut && kilnOut.id && kilnRef && a.kind!=='close') {
        const after=kilnRef.slots[2]
        const rem=after.id===kilnOut.id?after.count:0
        const taken=kilnOut.count-rem
        if (taken>0) {
          const pts=furnaceXp(kilnOut.id,taken)
          if (pts>0) g.spawnXp(pts,{x:g.player.x,y:g.player.y+.5,z:g.player.z})
        }
      }
      if (a.kind==='close') this.open=false
    }
    if (d.bag.bench) d.bag.offers=deskOffers(d.bag,d.xp.seed)
    this.sync()
  }
  /** Every joining wears the anvil: now and then a crack, and after the last one it breaks, closing every window at it. */
  tire() {
    const g=this.g,[x,y,z]=g.data.bag.station!.split(',').map(Number),m=g.world.meta(x,y,z)
    if (g.world.get(x,y,z)!==B.anvil || Math.random()>.125) return
    if (m<2) g.world.set(x,y,z,B.anvil,m+1)
    else g.game.breakBlock({x,y,z},0)
  }
  toss(s:Stack) {
    const {x,y,z}=this.g.aim()
    this.g.entities.drop(s,this.g.eye(),{x:x*.31,y:y*.31+.1,z:z*.31})
  }
  give(s:Stack) {
    store(s,this.g.data.bag.pack)
    if (s.id) this.g.entities.drop(s,this.g.player)
  }
  replace(s:Stack,id:number) {
    if (this.g.info.building) return
    take(s)
    if (!s.id) assign(s,stack(id))
    else this.give(stack(id))
  }
  hurt(amount:number,cause:string,from?:Vec3,physical=true) {
    const g=this.g,{bag:b,body:v}=g.data,p=g.player
    if (g.quiet || g.info.building || !damage(v,b.armour,amount,cause,physical)) return
    g.effect({kind:'hurt',id:0})
    if (from) {
      const dx=p.x-from.x,dz=p.z-from.z,n=Math.hypot(dx,dz)||1
      this.impulse={x:dx*.42/n,z:dz*.42/n}
      g.velocity.y=.34
    }
    if (v.death) {
      for (const s of [...b.pack,...b.armour,...b.grid,...b.bench??[],b.cursor]) if (s.id)
        g.entities.drop(take(s,s.count),{x:p.x,y:p.y+.5,z:p.z})
      const dropXp=deathDropXp(g.data.xp.level)
      if (dropXp>0) g.spawnXp(dropXp,{x:p.x,y:p.y+.5,z:p.z})
      g.data.xp=initialExperience({seed:g.data.xp.seed})
      g.milestones?.onDeath()
      g.use.cancel()
      g.closeSwap()
      g.release()
      this.action({kind:'close'})
    }
  }
  tick(underwater:boolean,travel:number,fall:number,sprint:boolean,jumped:boolean) {
    const g=this.g,{body:v}=g.data,w=g.world
    v.exhaustion+=travel*(g.player.water?.01:sprint?.1:0)+(jumped?sprint?.2:.05:0)
    if (fall>3 && onHay(w,g.player)) g.milestones?.onHay(fall)
    hazards(w,g.player,v,underwater,fall,(n,c)=>this.hurt(n,c,undefined,false),g.data.bag.armour)
    if (v.sleep && (v.sleep!==20 || (.18+w.time/24000)%1<.5)) v.sleep--
  }
  eat(s:Stack) {
    const {body:v}=this.g.data,a=ITEMS[s.id]
    v.food=Math.min(20,v.food+a.food)
    v.saturation=Math.min(v.food,v.saturation+a.saturation)
    if (s.id===I.golden_apple) v.regen=100
    if (s.id===I.rotten_meat && Math.random()<.8 || s.id===I.chicken && Math.random()<.3) v.hunger=600
    if (s.id===I.milk_bucket) { v.regen=v.hunger=0; this.replace(s,I.bucket) }
    else if (s.id===I.mushroom_stew || s.id===I.beetroot_soup || s.id===I.vegetable_stew) this.replace(s,I.bowl)
    else if (!this.g.info.building) take(s)
  }
  food(n:number,saturation:number) {
    const {body:v}=this.g.data
    v.food=Math.min(20,v.food+n)
    v.saturation=Math.min(v.food,v.saturation+saturation)
  }
  spend(s:Stack,n=1) {
    if (this.g.info.building) return
    if (ITEMS[s.id].uses) wear(s,n)
    else take(s,n)
  }
}

export function spill(g:Game,at:Vec3) {
  const d=g.things,k=address(at)
  for (const p of g.people.values()) if (p.data.bag.station===k) p.life.action({kind:'close'})
  if (!(k in d.chests) && g.world.get(at.x,at.y,at.z)===B.chest) {
    const m=g.world.meta(at.x,at.y,at.z)
    if (m&DUNGEON_CHEST_FLAG) d.chests[k]=dungeonChestLoot(g.info.seed,at.x,at.y,at.z)
    else if (m&VILLAGE_CHEST_FLAG) d.chests[k]=villageChestLoot(g.info.seed,at.x,at.y,at.z)
  }
  const out=d.kilns[k]?.slots[2]
  if (out?.id && out.count>0) {
    const pts=furnaceXp(out.id,out.count)
    if (pts>0) g.spawnXp(pts,center(at))
  }
  for (const t of d.chests[k]??d.kilns[k]?.slots??[]) g.entities.drop(t,center(at))
  delete d.chests[k]
  delete d.kilns[k]
}

export function tickKilns({world:w,things:{kilns}}:Game) {
  for (const [k,f] of Object.entries(kilns)) {
    if (!f.burn && !f.slots[0].id && !f.cook) continue
    const [x,y,z]=k.split(',').map(Number)
    if (!w.loaded(x,z)) continue
    fire(f)
    const m=w.meta(x,y,z)
    if (!!(m&4)!==!!f.burn && w.get(x,y,z)===B.furnace) w.set(x,y,z,B.furnace,m^4)
  }
}
