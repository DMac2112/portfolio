import { B, BLOCKS, FAMILY, POT_PLANTS, kind } from './blocks'
import { I, ITEMS, itemFor, stack, strength, type Stack } from './items'
import { P, swiftFactor } from './powers'

export function harvest(id:number,held:number) {
  const b=BLOCKS[id],t=ITEMS[held]
  return !b.minLevel || b.tool===t.tool && t.level>=b.minLevel
}
/** `swift` is the strength of Swift on the tool in hand; it only counts when the tool suits the block. */
export function ticks(id:number,held:number,air=false,water=false,swift=0) {
  const b=BLOCKS[id],t=ITEMS[held]
  if (b.hardness<0) return Infinity
  let speed=t.tool!==b.tool?1:t.tool==='shears' && (b.key==='wool'||b.key.endsWith('_wool'))?5:t.speed
  if (swift && t.tool===b.tool) speed*=swiftFactor(swift)
  return Math.max(1,Math.ceil(b.hardness*(harvest(id,held)?30:100)/speed*(air?5:1)*(water?5:1)))
}
/** Blocks Whole gives back as themselves: the ones that otherwise drop something else or nothing. */
const wholeKey=(key:string)=>WHOLE.has(key) || key.endsWith('_ore') || key.endsWith('_leaves')
const WHOLE=new Set(['stone','grass','farmland','glass','glass_pane','coloured_glass','coloured_pane','ice','bookshelf'])
/** `tool` is the stack in hand when it can carry powers: Whole and Plenty. */
export function loot(id:number,meta:number,held:number,rng=Math.random,blast=false,tool?:Stack) {
  const out=drops(id,meta,held,rng,blast)
  if (!tool?.powers || blast || !harvest(id,held)) return out
  if (strength(tool,P.whole) && wholeKey(BLOCKS[id].key)) return [stack(itemFor(id,meta))]
  const plenty=strength(tool,P.plenty)
  if (plenty && (id===B.gravel || BLOCKS[id].key.endsWith('_ore')))
    for (const s of out) if (s.id!==id) s.count*=1+Math.max(0,Math.floor(rng()*(plenty+2))-1)
  return out
}
function drops(id:number,meta:number,held:number,rng:()=>number,blast:boolean):Stack[] {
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
  if (id===B.tall_grass || id===B.fern) {
    if (held===I.shears) return [stack(id)]
    if (rng()<.125) return [stack(I.seeds)]
    return rng()<.02?[stack([I.carrot,I.potato,I.beetroot][Math.floor(rng()*3)])]:[]
  }
  if (id===B.crops) {
    const k=kind(meta),g=meta&7
    if (k===1 || k===0 || k>4) return g<7?[stack(k===1?I.potato:I.carrot)]:[stack(k===1?I.potato:I.carrot,2+Math.floor(rng()*3))]
    if (k===2) return g<7?[stack(I.beetroot_seeds)]:[stack(I.beetroot),stack(I.beetroot_seeds,1+Math.floor(rng()*3))]
    return [stack(k===3?I.pumpkin_seeds:I.melon_seeds)]
  }
  if (id===B.melon) return [stack(I.melon_slice,3+Math.floor(rng()*5))]
  if (id===B.gravel && rng()<.1) return [stack(I.flint)]
  if (id===B.wheat) return meta<7?[stack(I.seeds)]:[stack(I.wheat),stack(I.seeds,1+Math.floor(rng()*3))]
  if (id===B.snow && ITEMS[held].tool!=='shovel') return []
  return b.drop?[stack(I[b.drop])]:[]
}
