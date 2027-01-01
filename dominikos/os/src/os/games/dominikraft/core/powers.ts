import { ITEMS, samePowers, strength, type Stack } from './items'

// Powers a thing can carry. Ids are saved: append only, never reorder.
/** What a thing is, as a bit set, so a power can name every kind it fits. */
const TOOL=1, BLADE=2, BOW=4, ROD=8, ARMOUR=16, HELMET=32, BOOTS=64
const TOOLS=new Set(['pickaxe','axe','shovel','hoe','shears'])

export interface Power { id:number; key:string; name:string; text:string; on:number; max:number; excludes:number[] }
const row=(id:number,key:string,name:string,text:string,on:number,max:number,excludes:number[]=[]):Power=>
  ({id,key,name,text,on,max,excludes})
export const POWERS:Power[]=[
  row(0,'swift','Swift','digs faster',TOOL,3),
  row(1,'sturdy','Sturdy','wears slower',TOOL|BLADE|BOW|ROD|ARMOUR,3),
  row(2,'plenty','Plenty','more finds from ore',TOOL,3,[3]),
  row(3,'whole','Whole','takes the block as it is',TOOL,1,[2]),
  row(4,'keen','Keen','more damage',BLADE,3),
  row(5,'ember','Ember','sets on fire',BLADE|BOW,2),
  row(6,'shove','Shove','pushes further',BLADE,2),
  row(7,'taut','Taut','stronger shots',BOW,3),
  row(8,'thrift','Thrift','seldom uses an arrow',BOW,3),
  row(9,'guard','Guard','less damage',ARMOUR,3),
  row(10,'feather','Feather','softer landing',BOOTS,3),
  row(11,'gills','Gills','longer breath',HELMET,3),
  row(12,'fins','Fins','faster under water',BOOTS,3),
  row(13,'bait','Bait','bites sooner',ROD,3),
  row(14,'tidegift','Tidegift','better finds',ROD,3),
]
export const P=Object.fromEntries(POWERS.map(p=>[p.key,p.id])) as Record<string,number>
export const MAX_POWERS=4

/** The kinds an item is, 0 for a thing that cannot carry anything. */
export function kindsOf(id:number) {
  const it=ITEMS[id]
  if (!it) return 0
  if (it.slot>=0) return ARMOUR|(it.slot===0?HELMET:0)|(it.slot===3?BOOTS:0)
  if (it.tool==='sword') return BLADE
  if (TOOLS.has(it.tool)) return TOOL
  return it.key==='bow'?BOW:it.key==='fishing_rod'?ROD:0
}
export const canCarry=(id:number)=>kindsOf(id)!==0
const NONE:readonly number[]=[]
export const powersOf=(s:Stack):readonly number[]=>s.powers??NONE
export { samePowers, strength }

/** What each power does, as numbers for a strength k. Every place that applies a power reads it from here. */
export const swiftFactor=(k:number)=>1+.3*k*(k+1)
export const guardCut=(k:number)=>Math.min(.56,.035*k)
export const tautFactor=(k:number)=>1+.3*k
export const thriftKeeps=(k:number)=>k/(k+1)
export const featherFactor=(k:number)=>1-.18*k
export const finsFactor=(k:number)=>1+k/10
export const keenDamage=(k:number)=>.75*k
export const shoveKnock=(k:number)=>.45*k
export const emberBladeSeconds=(k:number)=>3*k
export const emberArrowSeconds=(k:number)=>4+2*(k-1)
export const baitTicks=(k:number)=>k*80
export const tideBonus=(k:number)=>.025*k

/**
 * Cuts anything impossible from a saved or received list and keeps the rest: unknown powers, powers this thing cannot carry,
 * strength 0 (over the most becomes the most), repeats, a power that excludes one already kept, more than four.
 * Never throws. Nothing left gives undefined, so an empty array is never kept.
 */
export function cleanPowers(id:number,raw:unknown):number[]|undefined {
  if (!Array.isArray(raw)) return
  const kinds=kindsOf(id),out:number[]=[]
  for (let i=0;i<raw.length && i<MAX_POWERS*4 && out.length<MAX_POWERS;i++) {
    const v=raw[i]
    if (typeof v!=='number' || !Number.isInteger(v) || v<0 || v>=POWERS.length*4) continue
    const p=POWERS[v>>2],level=v&3
    if (!p || !level || !(p.on&kinds)) continue
    if (out.some(o=>o>>2===p.id || p.excludes.includes(o>>2))) continue
    out.push(p.id*4+Math.min(level,p.max))
  }
  return out.length?out:undefined
}
/** Plain words for one entry: "Swift 2: digs faster". */
export const words=(v:number)=>{
  const p=POWERS[v>>2]
  return p?`${p.name} ${v&3}: ${p.text}`:''
}
/** One line per power of a stack. */
export const describe=(s:Stack):string[]=>s.powers?.map(words).filter(Boolean)??[]
