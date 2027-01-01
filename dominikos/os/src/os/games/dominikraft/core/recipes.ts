import { I, ITEMS, slots, stack, take, type Stack } from './items'
import { WOODS } from './blocks'
import { COLOURS } from './families'

export interface Recipe {
  result:Stack; width:number; height:number; cells:number[][]; loose:boolean
}
export const recipes:Recipe[]=[]
const planks=WOODS.map(w=>I[w+'_planks'])
const wool=ITEMS.filter(a=>a.key.endsWith('_wool')).map(a=>a.id)
function add(key:string,count:number,pattern:string,keys:Record<string,string|number[]>={},loose=false) {
  const rows=pattern.split('/')
  const cells=rows.join('').split('').map(c=>{
    if (c===' ') return [0]
    const v=keys[c] ?? ({p:planks,s:'stick'} as Record<string,string|number[]>)[c]
    return typeof v==='string'?[I[v]]:v
  })
  recipes.push({result:stack(I[key],count),width:rows[0].length,height:rows.length,cells,loose})
}
function mix(out:string,n:number,...inputs:string[]) {
  const rows=inputs.map((_,i)=>String(i)).join('').match(inputs.length>6?/.{1,3}/g:/.{1,2}/g)!
  add(out,n,rows.map(r=>r.padEnd(rows[0].length)).join('/'),Object.fromEntries(inputs.entries()),true)
}
for (const w of WOODS) mix(w+'_planks',4,w+'_log')
add('stick',4,'p/p')
add('crafting_table',1,'pp/pp')
add('chest',1,'ppp/p p/ppp')
add('furnace',1,'ccc/c c/ccc',{c:'cobblestone'})
add('torch',4,'c/s',{c:[I.coal,I.charcoal]})
add('ladder',3,'s s/sss/s s')
for (const [k,m] of [...WOODS.map(w=>[w,w+'_planks']),['cobblestone','cobblestone'],['stone','stone'],
    ['stone_brick','stone_bricks'],['brick','bricks'],['sandstone','sandstone']]) {
  add(k+'_slab',6,'mmm',{m})
  add(k+'_stairs',4,'m  /mm /mmm',{m})
}
for (const w of WOODS) {
  add(w+'_door',3,'pp/pp/pp',{p:w+'_planks'})
  add(w+'_trapdoor',2,'ppp/ppp',{p:w+'_planks'})
  add(w+'_fence',3,'psp/psp',{p:w+'_planks'})
  add(w+'_fence_gate',1,'sps/sps',{p:w+'_planks'})
}
const tools={sword:'m/m/s',pickaxe:'mmm/ s / s ',axe:'mm/ms/ s',shovel:'m/s/s',hoe:'mm/ s/ s'}
const armour={helmet:'mmm/m m',chestplate:'m m/mmm/mmm',leggings:'mmm/m m/m m',boots:'m m/m m'}
for (const [mat,m] of Object.entries({wood:planks,stone:'cobblestone',iron:'iron_ingot',gold:'gold_ingot',diamond:'diamond',leather:'leather'})) {
  if (mat!=='leather') for (const [k,p] of Object.entries(tools)) add(mat+'_'+k,1,p,{m})
  if (mat!=='wood' && mat!=='stone') for (const [k,p] of Object.entries(armour)) add(mat+'_'+k,1,p,{m})
}
add('bucket',1,'i i/ i ',{i:'iron_ingot'})
add('shears',1,' i/i ',{i:'iron_ingot'})
mix('flint_and_steel',1,'iron_ingot','flint')
add('bow',1,' st/s t/ st',{t:'string'})
add('arrow',4,'f/s/t',{f:'flint',t:'feather'})
add('bread',1,'www',{w:'wheat'})
add('bowl',4,'p p/ p ')
mix('mushroom_stew',1,'red_mushroom','brown_mushroom','bowl')
mix('sugar',1,'sugar_cane')
add('cookie',6,'wsw',{w:'wheat',s:'sugar'})
mix('pumpkin_pie',1,'pumpkin','sugar','egg')
mix('beetroot_soup',1,'beetroot','beetroot','beetroot','bowl')
mix('vegetable_stew',1,'carrot','potato','beetroot','brown_mushroom','bowl')
add('golden_carrot',1,' g /gcg/ g ',{g:'gold_ingot',c:'carrot'})
add('cake',1,' m /ses/www',{m:'milk_bucket',s:'sugar',e:'egg',w:'wheat'})
add('hay',1,'www/www/www',{w:'wheat'})
mix('wheat',9,'hay')
mix('melon',1,'melon_slice','melon_slice','melon_slice','melon_slice','melon_slice','melon_slice','melon_slice','melon_slice','melon_slice')
mix('melon_seeds',1,'melon_slice')
mix('pumpkin_seeds',4,'pumpkin')
add('fishing_rod',1,'  s/ st/s t',{t:'string'})
add('golden_apple',1,'ggg/gag/ggg',{g:'gold_ingot',a:'apple'})
mix('bone_meal',3,'bone')
for (const [out,n,m] of [['stone_bricks',4,'stone'],['sandstone',1,'sand'],['packed_snow',1,'snow'],['white_wool',1,'string']] as const)
  add(out,n,'mm/mm',{m})
add('bed',1,'www/ppp',{w:wool})
add('tnt',1,'gag/aga/gag',{a:'sand',g:'gunpowder'})
add('bookshelf',1,'ppp/lll/ppp',{l:'leather'})
add('glass_pane',16,'ggg/ggg',{g:'glass'})
add('iron_bars',16,'iii/iii',{i:'iron_ingot'})
add('lantern',1,' i /iti/ i ',{i:'iron_ingot',t:'torch'})
add('flower_pot',1,'b b/ b ',{b:'bricks'})
add('lamp',1,' g /gtg/ g ',{g:'glass',t:'torch'})
add('lit_pumpkin',1,'a/t',{a:'pumpkin',t:'torch'})
for (const w of WOODS) add(w+'_boat',1,'p p/ppp',{p:w+'_planks'})
add('saddle',1,'lll/lil',{l:'leather',i:'iron_ingot'})
add('compass',1,' i /ifi/ i ',{i:'iron_ingot',f:'flint'})
add('clock',1,' g /gcg/ g ',{g:'gold_ingot',c:'coal'})
add('paper',3,'sss',{s:'sugar_cane'})
add('empty_map',1,'ppp/pcp/ppp',{p:'paper',c:'compass'})
// Dyes: one plant or mineral each, then mixes (shapeless, 2 out).
const DYES:[string,string][]=[['red','poppy'],['yellow','dandelion'],['blue','cornflower'],['green','cactus'],
  ['black','coal'],['white','bone_meal'],['brown','brown_mushroom']]
for (const [c,src] of DYES) mix(c+'_dye',1,src)
for (const [out,a,b] of [['orange','red','yellow'],['pink','red','white'],['sky','blue','white'],['grey','black','white'],
  ['light_grey','grey','white'],['lime','green','white'],['cyan','blue','green'],['purple','red','blue'],
  ['magenta','purple','pink']] as const) mix(out+'_dye',2,a+'_dye',b+'_dye')
// White wool plus a dye gives that colour; the old shortcuts with flowers keep working.
for (const c of COLOURS) {
  add(c+'_carpet',3,'ww',{w:c+'_wool'})
  add(c+'_glass_pane',16,'ggg/ggg',{g:c+'_glass'})
  add(c+'_glass_pane',8,'ppp/pdp/ppp',{p:'glass_pane',d:c+'_dye'})
  if (c!=='white') mix(c+'_wool',1,'white_wool',c+'_dye')
  if (c!=='white') add(c+'_glass',8,'ggg/gdg/ggg',{g:'glass',d:c+'_dye'})
}
// Sticks around one wool of any colour make the first picture.
add('sunset_hill_picture',1,'sss/sws/sss',{w:COLOURS.map(c=>I[c+'_wool'])})
for (const [color,flower] of Object.entries({red:'poppy',yellow:'dandelion',blue:'cornflower',green:'cactus',black:'coal'}))
  mix(color+'_wool',1,'white_wool',flower)
mix('orange_wool',1,'white_wool','poppy','dandelion')
mix('purple_wool',1,'white_wool','poppy','cornflower')
// Signals: our own recipes. Dust comes from things every world has.
mix('spark_dust',2,'flint','coal')
add('spark_block',1,'ddd/ddd/ddd',{d:'spark_dust'})
mix('spark_dust',9,'spark_block')
add('lever',1,'s/c',{c:'cobblestone'})
add('stone_button',1,'s',{s:'stone'})
add('wood_button',1,'p')
add('stone_plate',1,'ss',{s:'stone'})
add('wood_plate',1,'pp')
add('spark_torch',1,'d/s',{d:'spark_dust'})
add('repeater',1,'tdt/sss',{t:'spark_torch',d:'spark_dust',s:'stone'})
add('spark_lamp',1,' d /dld/ d ',{d:'spark_dust',l:'lamp'})
add('iron_door',3,'ii/ii/ii',{i:'iron_ingot'})
add('iron_trapdoor',1,'ii/ii',{i:'iron_ingot'})
add('note_block',1,'ppp/pdp/ppp',{d:'spark_dust'})
add('piston',1,'ppp/cic/cdc',{c:'cobblestone',i:'iron_ingot',d:'spark_dust'})
// Sugar makes it cling.
mix('sticky_piston',1,'sugar','piston')
add('dispenser',1,'ccc/cbc/cdc',{c:'cobblestone',b:'bow',d:'spark_dust'})
// Rails: iron down both sides round a stick; gold and dust to drive; iron, a plate and dust to feel.
add('rail',12,'i i/isi/i i',{i:'iron_ingot'})
add('cart',1,'i i/iri',{i:'iron_ingot',r:'rail'})
mix('chest_cart',1,'cart','chest')
add('driving_rail',8,'g g/gsg/gdg',{g:'gold_ingot',d:'spark_dust'})
add('feeling_rail',4,'i i/ipi/idi',{i:'iron_ingot',p:'stone_plate',d:'spark_dust'})
// Piece 5: blue dye round a cobblestone makes two blue stones; the learning table wants a bookshelf.
add('blue_stone',2,'dcd',{d:'blue_dye',c:'cobblestone'})
add('anvil',1,'iii/ i /iii',{i:'iron_ingot'})
add('learning_table',1,'ppp/dkd/ccc',{p:'paper',d:'diamond',k:'bookshelf',c:'cobblestone'})

function fits(r:Recipe,grid:Stack[],size:number) {
  if (r.width>size || r.height>size) return false
  if (r.loose) {
    const ids=grid.map(s=>s.id).filter(Boolean)
    for (const choices of r.cells) if (choices[0]) {
      const i=ids.findIndex(id=>choices.includes(id))
      if (i<0) return false
      ids.splice(i,1)
    }
    return !ids.length
  }
  for (let y=0;y<=size-r.height;y++) for (let x=0;x<=size-r.width;x++)
    for (const mirror of [false,true]) if (grid.every(({id},i)=>{
      const a=i%size-x,b=Math.floor(i/size)-y
      if (a<0 || a>=r.width || b<0 || b>=r.height) return !id
      return r.cells[b*r.width+(mirror?r.width-1-a:a)].includes(id)
    })) return true
  return false
}
export const match=(grid:Stack[])=>recipes.find(r=>fits(r,grid,Math.sqrt(grid.length)))
export function plan(r:Recipe,bag:Stack[],size:number) {
  if (r.width>size || r.height>size) return
  const grid=slots(size*size), rest=bag.map(s=>({...s}))
  for (const [i,choices] of r.cells.entries()) if (choices[0]) {
    const s=rest.find(t=>!t.powers && choices.includes(t.id))
    if (!s) return
    grid[Math.floor(i/r.width)*size+i%r.width]=take(s)
  }
  return {grid,rest}
}
