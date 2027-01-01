import { ITEM_NAMES, DYE_NAMES } from '../art/icons'
import { B, BLOCKS, type Tool } from './blocks'
import { COLOUR_NAMES, FAMILIES, kind } from './families'

export interface Item {
  id:number; key:string; name:string; stack:number; tool:Tool|'sword'
  level:number; speed:number; uses:number; damage:number; food:number; saturation:number
  armour:number; slot:number; fuel:number
  /** Block this item places (0: not placeable) and which kind of it. Kind is meta bits 4-7. */
  block:number; kind:number
}
export const ITEMS:Item[]=[]
export const I:Record<string,number>={}
function register(id:number,key:string,name=key.replace(/_/g,' ').replace(/^./,c=>c.toUpperCase())) {
  I[key]=id
  ITEMS[id]={id,key,name,stack:64,tool:'hand',level:0,speed:1,uses:0,damage:1,
    food:0,saturation:0,armour:0,slot:-1,fuel:0,block:0,kind:0}
}
for (const b of BLOCKS) { register(b.id,b.key,b.name); ITEMS[b.id].block=b.id }
// The harvested grain and the planted crop have separate ids.
ITEM_NAMES.forEach((key,i)=>register(256+i,key))
// Family kinds: fixed ids from 335 (families.ts), saved in bags and chests, never derived from list lengths.
const FAMILY_ITEM:(number[]|undefined)[]=[]
for (const f of FAMILIES) {
  if (ITEMS[f.first]) throw new Error('item ids overlap the family range')
  const block=B[f.key]
  FAMILY_ITEM[block]=f.items.map((key,k)=>{
    register(f.first+k,key,f.names[k])
    Object.assign(ITEMS[f.first+k],{block,kind:k})
    return f.first+k
  })
}
// Dyes: ids 351-366, one per colour, not placeable.
DYE_NAMES.forEach((key,k)=>{
  if (ITEMS[351+k]) throw new Error('item ids overlap the dye range')
  register(351+k,key,COLOUR_NAMES[k]+' dye')
})
// Piece 2: farm, kitchen and fishing items, fixed ids from 415. Append only.
const FARM_ITEMS:[string,string?][]=[['carrot'],['potato'],['beetroot'],['beetroot_seeds'],['pumpkin_seeds'],['melon_seeds'],
  ['melon_slice'],['sugar'],['baked_potato'],['cookie'],['pumpkin_pie'],['beetroot_soup'],['vegetable_stew','Root stew'],
  ['golden_carrot'],['fishing_rod'],['silverfin','Raw silverfin'],['cooked_silverfin'],['mudgill','Raw mudgill'],['cooked_mudgill']]
FARM_ITEMS.forEach(([key,name],k)=>{
  if (ITEMS[415+k]) throw new Error('item ids overlap the farm range')
  register(415+k,key,name)
})
// Piece 3: boats, saddle, compass, clock, paper and maps, fixed ids from 434. Append only.
const TRAVEL_ITEMS:[string,string?,number?][]=[['oak_boat','Oak boat',1],['birch_boat','Birch boat',1],['spruce_boat','Spruce boat',1],
  ['saddle','Saddle',1],['compass'],['clock'],['paper'],['empty_map','Empty map'],['map','Map',1]]
TRAVEL_ITEMS.forEach(([key,name,stack],k)=>{
  if (ITEMS[434+k]) throw new Error('item ids overlap the travel range')
  register(434+k,key,name)
  if (stack) ITEMS[434+k].stack=stack
})
// Piece 4: carts, fixed ids from 447. Append only.
for (const [k,key,name] of [[0,'cart','Cart'],[1,'chest_cart','Chest cart']] as const) {
  register(447+k,key,name)
  ITEMS[447+k].stack=1
}
// Piece 5: blue stone, id 449. Append only.
register(449,'blue_stone','Blue stone')
/** Wear a stack may carry: a tool's uses, or for a map its number 0..63. */
export const wearLimit=(id:number)=>id===I.map?64:ITEMS[id]?.uses??0
/** Crop kind (meta bits 4-7 of block 105) each plantable item grows into. */
const seeds=[I.carrot,I.potato,I.beetroot_seeds,I.pumpkin_seeds,I.melon_seeds]
export const CROP_OF:Record<number,number>=Object.fromEntries(seeds.map((id,k)=>[id,k]))
/** Item that gives this block back: the kind's item for a family block, else the block's own id. */
export function itemFor(blockId:number,meta=0) {
  if (blockId===B.crops) return seeds[kind(meta)] ?? blockId
  const list=FAMILY_ITEM[blockId]
  return list ? list[kind(meta)] ?? list[0] : blockId
}
/** Meta kind bits to place for a held item (0 for ordinary items). */
export const kindOf=(item:number)=>ITEMS[item]?.kind<<4||0
const foods:Record<string,number[]> = {
  bread:[5,6],apple:[4,2.4],golden_apple:[4,9.6],pork:[3,1.8],beef:[3,1.8],
  cooked_pork:[8,12.8],cooked_beef:[8,12.8],mutton:[2,1.2],cooked_mutton:[6,9.6],
  chicken:[2,1.2],cooked_chicken:[6,7.2],rotten_meat:[4,.8],mushroom_stew:[6,7.2],
  carrot:[3,3.6],potato:[1,.6],baked_potato:[5,6],beetroot:[1,1.2],beetroot_soup:[6,7.2],melon_slice:[2,1.2],
  cookie:[2,.4],pumpkin_pie:[8,4.8],golden_carrot:[6,14.4],vegetable_stew:[10,12],silverfin:[2,.4],
  cooked_silverfin:[5,6],mudgill:[2,.4],cooked_mudgill:[6,9.6],
}
for (const [k,[food,saturation]] of Object.entries(foods)) Object.assign(ITEMS[I[k]],{food,saturation})
for (const [mat,level,speed,uses,bonus] of [
  ['wood',1,2,59,0],['stone',2,4,131,1],['iron',3,6,250,2],['gold',1,12,32,0],['diamond',4,8,1561,3],
] as const) {
  for (const [tool,base] of Object.entries({sword:4,pickaxe:2,axe:3,shovel:1.5,hoe:1}))
    Object.assign(ITEMS[I[mat+'_'+tool]],{stack:1,tool,level,speed,uses,damage:tool==='hoe'?1:base+bonus})
}
for (const [mat,mult,points] of [
  ['leather',5,[1,3,2,1]],['iron',15,[2,6,5,2]],['gold',7,[2,5,3,1]],['diamond',33,[3,8,6,3]],
] as const) {
  ;['helmet','chestplate','leggings','boots'].forEach((piece,slot)=>{
    Object.assign(ITEMS[I[mat+'_'+piece]],{slot,stack:1,armour:points[slot],uses:mult*[11,16,15,13][slot]})
  })
}
for (const [key,uses] of Object.entries({shears:238,flint_and_steel:64,bow:384}))
  Object.assign(ITEMS[I[key]],{stack:1,uses})
Object.assign(ITEMS[I.shears],{tool:'shears',speed:15})
Object.assign(ITEMS[I.fishing_rod],{stack:1,uses:64})
for (const k of ['water_bucket','milk_bucket','lava_bucket','mushroom_stew','bed','beetroot_soup','vegetable_stew']) ITEMS[I[k]].stack=1
ITEMS[I.egg].stack=ITEMS[I.bucket].stack=16
for (const a of ITEMS) if (a) {
  const k=a.key
  a.fuel=k==='lava_bucket'?1000:k==='coal'||k==='charcoal'?80:
    /(_log|_planks|(oak|birch|spruce)_stairs|(oak|birch|spruce)_trapdoor|(oak|birch|spruce)_fence(_gate)?|bookshelf|crafting_table|chest|ladder)$/.test(k)?15:
    /^(oak|birch|spruce)_slab$/.test(k)?7.5:k.startsWith('wood_')||/^(oak|birch|spruce)_door$/.test(k)?10:
    /(_sapling|stick|bowl)$/.test(k)?5:k.endsWith('_wool')?5:0
}

/** `powers`: entries of power*4+strength (powers.ts). Absent means none; never an empty array. */
export interface Stack { id:number; count:number; wear:number; powers?:number[] }
export const stack=(id=0,count=id?1:0,wear=0,powers?:number[]):Stack=>
  powers?.length ? {id,count,wear,powers} : {id,count,wear}
export const slots=(n:number)=>Array.from({length:n},()=>stack())
/** Strength 1..3 of one power on a stack, 0 when it has none. Allocates nothing. */
export function strength(s:Stack,power:number) {
  if (s.powers) for (const v of s.powers) if (v>>2===power) return v&3
  return 0
}
export function samePowers(a?:readonly number[],b?:readonly number[]) {
  if (!a?.length) return !b?.length
  return a.length===b?.length && a.every(x=>b.includes(x))
}
/** Whether two stacks may merge: same thing, same wear, same powers. Every merge asks this. */
export const same=(a:Stack,b:Stack)=>a.id===b.id && a.wear===b.wear && samePowers(a.powers,b.powers)
/** Overwrite `dst` with `src`, leaving none of dst's old powers behind. */
export function assign(dst:Stack,src:Stack) {
  dst.id=src.id; dst.count=src.count; dst.wear=src.wear
  if (src.powers?.length) dst.powers=src.powers
  else delete dst.powers
  return dst
}
export const copy=(s:Stack)=>stack(s.id,s.count,s.wear,s.powers && [...s.powers])
export function take(s:Stack,n=1) {
  const part=stack(s.id,Math.max(0,Math.min(n,s.count)),s.wear,s.powers && [...s.powers])
  s.count-=part.count
  if (!s.count) assign(s,stack())
  return part
}
const STURDY=1 // the id of Sturdy in powers.ts
/** Sturdy: each point of wear lands with chance 1.2/(strength+1.2). */
export function wear(s:Stack,n=1) {
  const uses=ITEMS[s.id].uses
  if (!uses) return
  const k=strength(s,STURDY)
  if (k) {
    let kept=0
    for (let i=0;i<n;i++) if (Math.random()*(k+1.2)<1.2) kept++
    n=kept
  }
  if ((s.wear+=n)>=uses) take(s)
}
export function transfer(src:Stack,dst:Stack,n=src.count) {
  if (!src.id || dst===src || (dst.id && !same(dst,src))) return 0
  const moved=take(src,Math.min(n,ITEMS[src.id].stack-dst.count))
  if (moved.count) assign(dst,{...moved,count:dst.count+moved.count})
  return moved.count
}
export function store(src:Stack,into:Stack[]) {
  for (const filled of [true,false]) for (const s of into) {
    if (!src.id) return
    if (!!s.id===filled) transfer(src,s)
  }
}
