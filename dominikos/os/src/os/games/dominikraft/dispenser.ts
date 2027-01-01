import { B, BLOCKS, SOLID } from './core/blocks'
import { I, ITEMS, assign, stack, store, take, wear } from './core/items'
import { DX, DY, DZ, randomTick } from './core/simulation'
import { launch, park } from './ride'
import { center } from './entities'
import { address } from './survival'
import type { Game } from './game'

/** The dispenser keeps 9 of the 27 places a chest has; the rest stay empty. */
export const DISPENSER=9
const free=(id:number)=>!id || BLOCKS[id]?.shape==='cross'

/** One firing: pick a full place at random and act on the cell in front. */
export function dispense(g:Game,x:number,y:number,z:number,face:number) {
  const w=g.world,places=g.things.chests[address({x,y,z})]?.slice(0,DISPENSER)??[]
  const full=places.filter(s=>s.id && s.count>0)
  const here=center({x,y,z})
  if (!full.length) return void g.effect({kind:'click',id:B.dispenser,at:here})
  const s=full[Math.floor(Math.random()*full.length)]
  const f={x:x+DX[face],y:y+DY[face],z:z+DZ[face]},c=center(f),t=w.get(f.x,f.y,f.z),m=w.meta(f.x,f.y,f.z)
  if (f.y<0 || f.y>=128 || !w.loaded(f.x,f.z)) return
  const dir={x:DX[face],y:DY[face],z:DZ[face]}
  const out=(a:number)=>({x:dir.x*a+(Math.random()-.5)*.04,y:dir.y*a+.04,z:dir.z*a+(Math.random()-.5)*.04})
  const toss=()=>g.entities.drop(take(s),{x:c.x-dir.x*.3,y:c.y-dir.y*.3,z:c.z-dir.z*.3},out(.22))
  /** The place now holds `to` in the stead of one of what it held. */
  const turn=(to:number)=>{
    if (s.count===1) return void assign(s,stack(to))
    take(s)
    const rest=stack(to)
    store(rest,places)
    if (rest.id) g.entities.drop(rest,c)
  }
  const id=s.id
  if (SOLID[t] && !(id===I.flint_and_steel && t===B.tnt)) return
  if (id===I.arrow) {
    take(s)
    g.shoot({x:c.x-dir.x*.45,y:c.y-dir.y*.45,z:c.z-dir.z*.45},{x:dir.x*2.2,y:dir.y*2.2+.02,z:dir.z*2.2})
  } else if (id===I.water_bucket || id===I.lava_bucket) {
    if (free(t) || (t===B.water || t===B.lava) && m) {
      if (w.set(f.x,f.y,f.z,id===I.water_bucket?B.water:B.lava,0)) {
        turn(I.bucket)
        g.effect({kind:'splash',id:id===I.water_bucket?B.water:B.lava,at:c})
      }
    } else toss()
  } else if (id===I.bucket) {
    if ((t===B.water || t===B.lava) && !m && w.set(f.x,f.y,f.z,0)) {
      turn(t===B.water?I.water_bucket:I.lava_bucket)
      g.effect({kind:'splash',id:t,at:c})
    } else toss()
  } else if (id===I.bone_meal) {
    if ((t===B.wheat || t===B.crops) && (m&7)<7) {
      w.set(f.x,f.y,f.z,t,m&~7|Math.min(7,(m&7)+2+Math.floor(Math.random()*4)))
      take(s)
    } else if (ITEMS[t].key.endsWith('_sapling')) {
      randomTick(w,f.x,f.y,f.z,()=>0)
      take(s)
    } else g.effect({kind:'click',id:B.dispenser,at:here})
  } else if (id===I.flint_and_steel) {
    if (t===B.tnt) {
      w.set(f.x,f.y,f.z,0)
      g.entities.prime(c)
      wear(s)
    } else g.effect({kind:'click',id:B.dispenser,at:here})
  } else if (id===B.tnt && !SOLID[t]) {
    take(s)
    g.entities.prime(c)
  } else if (id>=I.oak_boat && id<=I.spruce_boat && t===B.water) {
    const p=[...g.people.values()][0]
    if (p && launch(p,c,'boat',ITEMS[id].key.slice(0,-5))) { take(s); g.effect({kind:'splash',id:B.water,at:c}) }
    else toss()
  } else if ((id===I.cart || id===I.chest_cart) && park(g,f.x,f.y,f.z,ITEMS[id].key as 'cart')) {
    take(s)
    g.effect({kind:'click',id:B.rail,at:c})
  } else toss()
}
