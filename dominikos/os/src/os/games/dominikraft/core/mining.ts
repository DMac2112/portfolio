import { B, BLOCKS, FAMILY, POT_PLANTS } from './blocks'
import { I, ITEMS, itemFor, stack } from './items'

export function harvest(id:number,held:number) {
  const b=BLOCKS[id],t=ITEMS[held]
  return !b.minLevel || b.tool===t.tool && t.level>=b.minLevel
}
export function ticks(id:number,held:number,air=false,water=false) {
  const b=BLOCKS[id],t=ITEMS[held]
  if (b.hardness<0) return Infinity
  const speed=t.tool!==b.tool?1:t.tool==='shears' && (b.key==='wool'||b.key.endsWith('_wool'))?5:t.speed
  return Math.max(1,Math.ceil(b.hardness*(harvest(id,held)?30:100)/speed*(air?5:1)*(water?5:1)))
}
export function loot(id:number,meta:number,held:number,rng=Math.random,blast=false) {
  const b=BLOCKS[id]
  if (!blast && !harvest(id,held)) return []
  if (FAMILY[id]) return b.drop?[stack(itemFor(id,meta))]:[]
  if (b.key.endsWith('_leaves')) {
    if (held===I.shears) return [stack(id)]
    const out=[]
    if (rng()<.05) out.push(stack(I[b.key.replace('leaves','sapling')]))
    if (rng()<.02) out.push(stack(I.stick,rng()<.5?1:2))
    if (id===B.oak_leaves && rng()<.005) out.push(stack(I.apple))
    return out
  }
  if (id===B.flower_pot) return [stack(id),...(POT_PLANTS[meta-1]?[stack(POT_PLANTS[meta-1])]:[])]
  if (id===B.tall_grass || id===B.fern)
    return held===I.shears?[stack(id)]:rng()<.125?[stack(I.seeds)]:[]
  if (id===B.gravel && rng()<.1) return [stack(I.flint)]
  if (id===B.wheat) return meta<7?[stack(I.seeds)]:[stack(I.wheat),stack(I.seeds,1+Math.floor(rng()*3))]
  if (id===B.snow && ITEMS[held].tool!=='shovel') return []
  return b.drop?[stack(I[b.drop])]:[]
}
