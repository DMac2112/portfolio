import { I, ITEMS, assign, slots, stack, take, transfer } from './items'

const outputs:Record<string,string>={
  iron_ore:'iron_ingot',gold_ore:'gold_ingot',coal_ore:'coal',diamond_ore:'diamond',
  sand:'glass',cobblestone:'stone',clay:'bricks',oak_log:'charcoal',birch_log:'charcoal',spruce_log:'charcoal',
  pork:'cooked_pork',beef:'cooked_beef',chicken:'cooked_chicken',mutton:'cooked_mutton',
  potato:'baked_potato',silverfin:'cooked_silverfin',mudgill:'cooked_mudgill',
}
export const smelt=(id:number)=>I[outputs[ITEMS[id].key]] || 0
export const furnace=()=>({slots:slots(3),burn:0,duration:0,cook:0,recipe:0})
export type Furnace=ReturnType<typeof furnace>
export function fire(f:Furnace) {
  const [input,fuel,out]=f.slots, id=smelt(input.id)
  if (f.burn) f.burn--
  if (f.recipe!==input.id) { f.recipe=input.id; f.cook=0 }
  if (!id || out.id && out.id!==id || out.count>=ITEMS[id].stack) { f.cook=0; return }
  if (!f.burn && ITEMS[fuel.id].fuel) {
    f.burn=f.duration=20*ITEMS[fuel.id].fuel
    if (take(fuel).id===I.lava_bucket) assign(fuel,stack(I.bucket))
  }
  if (!f.burn) f.cook=Math.max(0,f.cook-2)
  else if (++f.cook===200) { take(input); transfer(stack(id),out); f.cook=0 }
}
