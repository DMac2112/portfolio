import { inside } from './core/wall'
import { Creatures as Population, type SavedCreatures } from './creatures'
import { villagesNear } from './core/village'
import type { Creatures, Game } from './game'
import { ITEMS } from './core/items'

export function wildlife(g:Game,radius:number,saved:unknown=g.state.creatures):Creatures {
  const wall=g.world.wall,old=saved as SavedCreatures | undefined
  if (wall && Array.isArray(old?.creatures))
    saved={...old,creatures:old.creatures.filter(e=>inside(wall,Math.floor(e.x/16),Math.floor(e.z/16)))}
  const animals=new Population(g.info.seed,{
    hurtPlayer:(n,from,by)=>g.hurt(n,'A '+by.replace(/_/g,' ')+' struck you.',from),
    drop:(key,count,at)=>g.drop(key,count,at),
    xp:(amount,at)=>g.spawnXp(amount,at),
    shoot:(from,velocity,by)=>g.shoot(from,velocity,by),
    explode:(at,power)=>g.explode(at,power,true),
    sound:(kind,at,volume=1)=>{
      const p=g.player, d=Math.hypot(p.x-at.x,p.y-at.y,p.z-at.z)
      if (d<24) g.effect({kind,id:0,volume:volume*(1-d/24)})
    },
  },Math.min(10,radius+2),saved)
  let fresh=!saved
  return {
    aim:(eye,dir,reach)=>animals.aim(eye,dir,reach),
    hit:(id,amount,from,fromPlayer=true)=>{
      const hit=animals.hit(id,amount,from,0.45,fromPlayer)
      if (hit && fromPlayer) g.effect({kind:'slash',id:0})
      return hit
    },
    use:(id,key)=>animals.use(id,key),
    blast:(at,power)=>animals.blast(at,power),
    save:()=>animals.save(),
    views:()=>animals.view(),
    clear:at=>animals.clear(at,24),
    countNear:(kind,at,r)=>animals.countNear(kind,at,r),
    spawn:(kind,at)=>animals.spawnAt(g.world,kind,at),
    swapView:(id,dayNum)=>animals.swapView(id,dayNum),
    recordSwap:(id,idx,dayNum)=>animals.recordSwap(id,idx,dayNum),
    tick(sneaking, raining = false) {
      const {world,player:body,state}=g
      if (fresh) {
        fresh=false
        const x=Math.floor(body.x/16),z=Math.floor(body.z/16)
        animals.herd(world,x,z)
        animals.herd(world,x,z-1)
      }
      if ((g.info.version ?? 1) >= 2 && world.time % 20 === 0) {
        for (const v of villagesNear(g.info.seed, body.x, body.z, 96)) {
          animals.populateVillage(world, v)
        }
      }
      const held=state.slots[state.selected]
      const dayNum=Math.floor((.18+world.time/24000))
      animals.tick(world,{body,eye:g.eye(),yaw:state.yaw,sneaking,
        held:held?ITEMS[held].key:'',safe:!!(g.data.body.sleep || g.data.body.death)},
        (.18+world.time/24000)%1,raining,dayNum)
    },
  }
}
