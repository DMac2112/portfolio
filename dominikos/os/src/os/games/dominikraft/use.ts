import { B, BLOCKS, POT_PLANTS, isDoor } from './core/blocks'
import { CROP_OF, I, ITEMS, assign, copy, stack, strength, take, type Stack } from './core/items'
import { P, thriftKeeps } from './core/powers'
import { FEED } from './horse'
import { board, launch, park, RIDE_DELAY } from './ride'
import { raycast, type Hit } from './core/ray'
import { randomTick } from './core/simulation'
import { byHand, clicks, otherHalf, place } from './building'
import { center } from './entities'
import type { Person } from './person'
import type { Controls, View } from './game'

const toggles=(id:number)=>byHand(id) && (isDoor(id) || BLOCKS[id]?.shape==='trapdoor' || BLOCKS[id]?.shape==='gate')
export function label(id:number) {
  if (ITEMS[id].food) return 'Eat'
  if (id===I.milk_bucket) return 'Drink'
  if (id===I.bow) return 'Shoot'
  if (ITEMS[id].slot>=0) return 'Wear'
  if (id===I.bucket || id===I.water_bucket || id===I.lava_bucket || id===I.bone_meal ||
      id===I.flint_and_steel || id===I.fishing_rod || id===I.seeds || id in CROP_OF || ITEMS[id].tool==='hoe' || id===I.shears) return 'Use'
}
export class Use {
  private last=-1
  charge=0
  private delay=0
  private cast=false
  constructor(private g:Person) {}
  hold(n:number) { this.delay=n }
  cancel() { this.last=-1; this.charge=0 }
  checkpoint() { return {useDelay:this.delay,last:this.last,charge:this.charge} }
  restore(m:ReturnType<Use['checkpoint']>) { this.delay=m.useDelay; this.last=m.last; this.charge=m.charge }
  run(c:Controls,v:View,s:Stack,target?:number,predict=false,feedback=false) {
    const g=this.g,b=g.data.bag,life=g.life,creative=g.info.building
    const a=ITEMS[s.id],h=v.hit,id=v.target
    const key=c.selected*1024+s.id
    if (this.last!==key) this.cancel()
    this.last=key
    if (this.delay) this.delay--
    if (c.place && g.ride && (clicks(id) || toggles(id))) return true
    // An empty hand, or one that holds nothing with a use of its own, climbs into a mount; sneaking builds as usual.
    if (c.place && !c.sneak && !this.delay && target!==undefined && !g.ride && !label(s.id) && s.id!==I.saddle && !Object.hasOwn(FEED,ITEMS[s.id].key) && !g.state.flying && board(g,target)) {
      this.delay=RIDE_DELAY
      this.charge=0
      return true
    }
    // A chest cart opens like a chest, from the host's own places; the friend only waits for the window.
    if (c.place && !creative && !c.sneak && !this.charge && target!==undefined && (g.game.mounts??g.creatures)?.isChest?.(target)) {
      const k=predict?undefined:g.creatures?.chestOf?.(target)
      if (!g.ride && k && !this.delay) { life.cart(target,k.slots,{x:k.x,y:k.y,z:k.z}); this.delay=4 }
      return true
    }
    // Only the geometry is speculative. Stations, tools, food and projectiles
    // have real inventory or simulation effects and must wait for the host.
    if (predict) {
      if (!c.place) { this.charge=0; return false }
      if (s.id===I.fishing_rod || s.id===I.empty_map) return true
      if (!this.delay && h && (c.sneak || creative || ![B.chest,B.dispenser,B.furnace,B.crafting_table,B.learning_table,B.anvil,B.bed].includes(id)) &&
          (c.sneak || creative || id!==B.cake || g.data.body.food<20)) {
        const control=!c.sneak && (clicks(id) || toggles(id))
        const changed=place(g.world,g.player,h,s.id,c.yaw,c.sneak,c.pitch)
        if (changed || control) this.delay=4
        if (changed && feedback && !control) g.sound({kind:'place',id:s.id})
      }
      return true
    }
    if (!c.place) {
      this.cast=false
      if (s.id===I.bow && this.charge>=3) {
        const arrow=b.pack.find(t=>t.id===I.arrow)
        if (creative || arrow) {
          const t=Math.min(1,this.charge/20),speed=t*t+2*t,d=g.aim()
          const shot=g.shoot(v.eye,{x:d.x*speed,y:d.y*speed,z:d.z*speed},0,undefined,s)
          const thrift=strength(s,P.thrift)
          if (creative || thrift && Math.random()<thriftKeeps(thrift)) shot.free=true
          else if (arrow) take(arrow)
          life.spend(s)
        }
      }
      this.charge=0
      return false
    }
    if (this.delay) return true
    if (s.id===I.empty_map) {
      if (!this.cast) { this.cast=true; g.makeMap(s); this.delay=6 }
      return true
    }
    if (s.id===I.fishing_rod) {
      // One press, one action: holding the button does not throw and pull in again.
      if (!this.cast) {
        this.cast=true
        if (!g.entities.pull(g,s)) g.entities.cast(g,s)
        this.delay=6
      }
      return true
    }
    const result=!this.charge && target!==undefined?g.creatures?.use(target,a.id?a.key:''):undefined
    if (result?.used) {
      if (result.villager) {
        g.openSwap(result.villager.entityId)
      } else if (result.gives) {
        life.replace(s,I[result.gives])
        if (result.gives==='milk_bucket') g.milestones?.onMilk()
      } else if (result.consume || s.id===I.shears) {
        life.spend(s)
        if (s.id===I.shears) g.milestones?.onShear()
      }
      this.delay=6
      return true
    }
    if (!c.sneak && h && !this.charge) {
      const pot=id===B.flower_pot ? g.world.meta(h.x,h.y,h.z) : 0
      if (id===B.flower_pot && (pot || POT_PLANTS.includes(s.id))) {
        // Same place() the friend predicts: it puts the plant in or empties the pot.
        if (place(g.world,g.player,h,s.id,c.yaw,false)) {
          if (!pot) life.spend(s)
          else if (!creative) life.give(stack(POT_PLANTS[pot-1]))
          g.sound({kind:'place',id:pot?POT_PLANTS[pot-1]:s.id})
        }
        this.delay=4
        return true
      }
      if (id===B.cake) {
        const o=g.data.body
        if (o.food<20 || creative) {
          if (place(g.world,g.player,h,0,c.yaw,false)) {
            if (!creative) life.food(2,.4)
            g.sound({kind:'eat',id:B.cake})
            g.milestones?.onCake()
          }
        }
        this.delay=4
        return true
      }
      if (id===B.wall_picture) {
        if (place(g.world,g.player,h,0,c.yaw,false)) g.sound({kind:'place',id})
        this.delay=4
        return true
      }
      if (clicks(id)) {
        if (place(g.world,g.player,h,0,c.yaw,false)) g.sound({kind:'click',id,at:center(h)})
        this.delay=4
        return true
      }
      if (toggles(id)) {
        if (place(g.world,g.player,h,0,c.yaw,false)) g.sound({kind:'door',id})
        this.delay=4
        return true
      }
      if (!creative && [B.crafting_table,B.furnace,B.chest,B.dispenser,B.learning_table,B.anvil].includes(id)) {
        life.station(id,h)
        this.delay=4
        return true
      }
      if (!creative && id===B.bed) {
        if (g.game.usedCells) {
          const other=otherHalf(g.world,h.x,h.y,h.z,id)
          g.game.usedCells.add([h.x,h.y,h.z].join(','))
          if (other) g.game.usedCells.add([other.x,other.y,other.z].join(','))
        }
        g.data.spawn={...g.state.position}
        if (v.day>=.5) g.data.body.sleep=40
        else g.notice('You can sleep at night.')
        this.delay=10
        return true
      }
    }
    if (!s.id) return true
    if (s.id===I.bow) {
      if (creative || b.pack.some(t=>t.id===I.arrow)) this.charge++
      else g.notice('You need arrows.')
      return true
    }
    if (h && !this.charge && s.id in CROP_OF && this.block(h,id,s,c)) { this.delay=4; return true }
    if (a.food || s.id===I.milk_bucket) {
      if (g.data.body.food<20 || s.id===I.golden_apple || s.id===I.milk_bucket || creative) {
        if (++this.charge%5===0) {
          const d=g.aim()
          g.sound({kind:'eat',id:s.id,at:{x:v.eye.x+d.x*.52-.5,y:v.eye.y+d.y*.52-.72,z:v.eye.z+d.z*.52-.5}})
        }
        if (this.charge>=32) { life.eat(s); this.charge=0; this.delay=4 }
      }
      return true
    }
    if (a.slot>=0 && !creative) {
      const old=b.armour[a.slot]
      b.armour[a.slot]=copy(s)
      assign(s,old)
      this.delay=6
    } else if (s.id>=I.oak_boat && s.id<=I.spruce_boat) {
      const hit=raycast(g.world,v.eye,g.reach(),creative?5:4.5,true)
      if (hit && g.world.get(hit.x,hit.y,hit.z)===B.water &&
          launch(g,{x:hit.x+.5,y:hit.y+.5,z:hit.z+.5},'boat',ITEMS[s.id].key.slice(0,-5))) {
        life.spend(s)
        g.sound({kind:'splash',id:B.water})
        this.delay=RIDE_DELAY
      }
    } else if (s.id===I.cart || s.id===I.chest_cart) {
      // Only a rail takes a cart.
      if (h && park(g,h.x,h.y,h.z,ITEMS[s.id].key as 'cart')) {
        life.spend(s)
        g.sound({kind:'place',id:B.rail})
        this.delay=RIDE_DELAY
      }
    } else if (s.id===I.bucket) {
      const hit=raycast(g.world,v.eye,g.aim(),creative?5:4.5,true)
      if (hit) {
        const {x,y,z}=hit,t=g.world.get(x,y,z)
        if ((t===B.water || t===B.lava) && !g.world.meta(x,y,z) && g.world.set(x,y,z,0)) {
          life.replace(s,t===B.water?I.water_bucket:I.lava_bucket)
          this.delay=5
        }
      }
    } else if (h && this.block(h,id,s,c)) this.delay=4
    return true
  }
  private block(h:Hit,id:number,s:Stack,c:Controls) {
    const g=this.g,w=g.world,{x,y,z}=h,life=g.life,held=s.id
    if (held===I.flint_and_steel && id===B.tnt) {
      w.set(x,y,z,0)
      g.entities.prime(center(h))
    } else if (ITEMS[held].tool==='hoe' && [B.dirt,B.grass].includes(id) && !w.get(x,y+1,z)) {
      let wet=0
      for (let i=x-4;i<=x+4;i++) for (let j=z-4;j<=z+4;j++)
        if (w.get(i,y,j)===B.water || w.get(i,y+1,j)===B.water) wet=7
      w.set(x,y,z,B.farmland,wet)
    } else if (held===I.seeds && id===B.farmland && !w.get(x,y+1,z)) {
      if (!w.set(x,y+1,z,B.wheat)) return false
    } else if (held in CROP_OF) {
      if (!place(w,g.player,h,held,c.yaw,c.sneak)) return false
    } else if (held===I.bone_meal && (id===B.wheat || id===B.crops) && (w.meta(x,y,z)&7)<7) {
      const m=w.meta(x,y,z)
      w.set(x,y,z,id,m&~7|Math.min(7,(m&7)+2+Math.floor(Math.random()*4)))
    } else if (held===I.bone_meal && ITEMS[id].key.endsWith('_sapling')) {
      randomTick(w,x,y,z,()=>0)
      if (w.get(x,y,z)===id) return false
    } else if (held===I.water_bucket || held===I.lava_bucket) {
      if (!place(w,g.player,h,held===I.water_bucket?B.water:B.lava,c.yaw,true)) return false
      life.replace(s,I.bucket)
      g.sound({kind:'splash',id})
      return true
    } else if (!place(w,g.player,h,held,c.yaw,c.sneak,c.pitch)) return false
    g.sound({kind:'place',id:held})
    life.spend(s)
    return true
  }
}
