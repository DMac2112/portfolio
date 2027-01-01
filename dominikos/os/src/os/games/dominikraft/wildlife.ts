import { inside } from './core/wall'
import { Creatures as Population, type SavedCreatures } from './creatures'
import { villagesNear } from './core/village'
import type { Creatures, Game } from './game'
import { ITEMS } from './core/items'

export function wildlife(g:Game,radius:number,saved:unknown=g.savedCreatures):Creatures {
  const wall=g.world.wall,old=saved as SavedCreatures | undefined
  if (wall && Array.isArray(old?.creatures))
    saved={...old,creatures:old.creatures.filter(e=>inside(wall,Math.floor(e.x/16),Math.floor(e.z/16)))}
  const animals=new Population(g.info.seed,{
    hurtPlayer:(n,from,by,target)=>g.people.get(target ?? '')?.hurt(n,'A '+by.replace(/_/g,' ')+' struck you.',from),
    drop:(key,count,at,wear,powers)=>g.drop(key,count,at,wear,powers),
    xp:(amount,at)=>g.spawnXp(amount,at),
    shoot:(from,velocity,by)=>g.shoot(from,velocity,by),
    explode:(at,power)=>g.explode(at,power,true),
    love:at=>g.effect({kind:'love',id:0,at}),
    sound:(kind,at,volume=1)=>{
      for (const p of g.people.values()) {
        const d=Math.hypot(p.player.x-at.x,p.player.y-at.y,p.player.z-at.z)
        if (d<24) p.effect({kind,id:0,volume:volume*(1-d/24)})
      }
    },
  },Math.min(10,radius+2),saved)
  for (const c of Object.values(g.characters)) if (c.ride) animals.reserveId(c.ride.id)
  for (const p of g.people.values()) if (p.ride) animals.reserveId(p.ride.id)
  let fresh=!saved
  return {
    someBody:(test,mountsOnly)=>animals.someBody(test,mountsOnly),
    aim:(eye,dir,reach)=>animals.aim(eye,dir,reach),
    hit:(id,amount,from,fromPlayer=true,shooter,extra)=>{
      const hit=animals.hit(id,amount,from,0.45+(extra?.knock??0),fromPlayer,extra?.burn??0)
      if (hit && fromPlayer) g.people.get(shooter ?? '')?.effect({kind:'slash',id:0})
      return hit
    },
    use:(id,key)=>animals.use(id,key),
    peek:id=>animals.peek(id),
    take:id=>animals.take(id),
    moor:saved=>animals.moor(saved),
    chestOf:id=>animals.chestOf(id),
    isChest:id=>animals.isChest(id),
    blast:(at,power)=>animals.blast(at,power),
    save:()=>animals.save(),
    views:()=>animals.view(),
    clear:at=>animals.clear(at,24),
    countNear:(kind,at,r)=>animals.countNear(kind,at,r),
    spawn:(kind,at)=>animals.spawnAt(g.world,kind,at),
    swapView:(id,dayNum)=>animals.swapView(id,dayNum),
    recordSwap:(id,idx,dayNum)=>animals.recordSwap(id,idx,dayNum),
    tick(_sneaking, raining = false) {
      const {world}=g
      const people=[...g.people.values()]
      if (!people.length) return
      if (fresh) {
        fresh=false
        const exclusions=people.length>1 ? people.map(p=>p.player) : []
        for (const p of people) {
          const x=Math.floor(p.player.x/16),z=Math.floor(p.player.z/16)
          animals.herd(world,x,z,exclusions)
          animals.herd(world,x,z-1,exclusions)
        }
      }
      if ((g.info.version ?? 1) >= 2 && world.time % 20 === 0) {
        for (const p of people) for (const v of villagesNear(g.info.seed, p.player.x, p.player.z, 96))
          animals.populateVillage(world, v)
      }
      const players=people.map(p=>{
        const held=p.state.slots[p.state.selected]
        return {id:p.id,body:p.player,eye:p.eye(),yaw:p.state.yaw,sneaking:p.sneak,
          held:held?ITEMS[held].key:'',safe:!!(g.info.building || p.data.body.sleep || p.data.body.death)}
      })
      const dayNum=Math.floor((.18+world.time/24000))
      animals.tick(world,players,(.18+world.time/24000)%1,raining,dayNum)
    },
  }
}
