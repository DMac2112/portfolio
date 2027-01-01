import { I, ITEMS, assign, copy, same, slots, stack, store, take, transfer, type Stack } from './items'
import { match, plan, recipes, type Recipe } from './recipes'
import { smelt, type Furnace } from './furnace'
import { B } from './blocks'
import { canCarry } from './powers'
import { joinable, joined } from './anvil'
import type { Offer } from './learning'

export interface Bag {
  pack:Stack[]; armour:Stack[]; cursor:Stack; grid:Stack[]
  station?:string; cart?:number; chest?:Stack[]; kiln?:Furnace
  /** The learning table: the thing and the blue stone, the block it is, the shelves counted when it opened, the offers shown. */
  bench?:Stack[]; desk?:number; shelves?:number; offers?:Offer[]
}
export function bag(ids:number[]=[],counts:number[]=[]):Bag {
  const pack=slots(36)
  ids.forEach((id,i)=>{ if (id) pack[i]=stack(id,counts[i]||1) })
  return {pack,armour:slots(4),cursor:stack(),grid:slots(4)}
}
export type Action =
  | {kind:'open'|'close'|'respawn'}
  | {kind:'fill'; recipe:number}
  | {kind:'learn'; offer:number}
  | {kind:'spread'; indices:number[]; right:boolean}
  | {kind:'click'|'shift'|'gather'|'drop'|'swap'; index:number; right?:boolean; hot?:number}

// Stable addresses across all station layouts.
export const ARM=36, GRID=40, RESULT=49, BOX=50, CURSOR=-1
export function cell(b:Bag,i:number):Stack|undefined {
  if (i===CURSOR) return b.cursor
  if (i<ARM) return b.pack[i]
  if (i<GRID) return b.armour[i-ARM]
  if (i<RESULT) return b.grid[i-GRID]
  if (i===RESULT) return b.desk===B.anvil?joined(b.bench)?.result:match(b.grid)?.result
  return (b.chest??b.kiln?.slots??b.bench)?.[i-BOX]
}
function accepts(b:Bag,i:number,id:number) {
  if (!id) return true
  if (i>=ARM && i<GRID) return ITEMS[id].slot===i-ARM
  if (i===RESULT) return false
  if (b.bench && i>=BOX) return b.desk===B.anvil?joinable(id):i===BOX?canCarry(id):id===I.blue_stone
  if (b.kiln && i>=BOX) return i===BOX?!!smelt(id):i===BOX+1 && !!ITEMS[id].fuel
  return true
}
function destinations(b:Bag,s:Stack,i:number) {
  if (i>=ARM) return b.pack
  if (b.chest) return b.chest
  if (b.bench) {
    if (b.desk===B.anvil) { if (joinable(s.id)) return b.bench }
    else if (canCarry(s.id)) return [b.bench[0]]
    else if (s.id===I.blue_stone) return [b.bench[1]]
  }
  if (b.kiln) {
    const dst:Stack[]=[]
    if (smelt(s.id)) dst.push(b.kiln.slots[0])
    if (ITEMS[s.id].fuel) dst.push(b.kiln.slots[1])
    if (dst.length) return dst
  }
  const slot=ITEMS[s.id].slot
  if (slot>=0 && !b.armour[slot].id) return [b.armour[slot]]
  return i<9?b.pack.slice(9):b.pack.slice(0,9)
}
/** Click on the result cell. Gives the levels the anvil asks for once the inputs were used (the caller pays them), else 0. */
function craft(b:Bag,a:Extract<Action,{index:number}>,drop:(s:Stack)=>void,level:number) {
  const anvil=b.desk===B.anvil,initial=anvil?joined(b.bench):match(b.grid)
  const cost=initial&&'cost' in initial?initial.cost:0
  if (!initial || cost>level) return 0
  let done=0
  do {
    const out=copy(initial.result)
    if (a.kind==='drop') drop(out)
    else {
      const target=a.kind==='swap'?b.pack[a.hot!]:b.cursor
      if (a.kind!=='shift' && !target) break
      const into=a.kind==='shift'?b.pack:[target]
      const space=into.reduce((n,t)=>n+(!t.id || same(t,out)?ITEMS[out.id].stack-t.count:0),0)
      if (space<out.count) break
      store(out,into)
    }
    for (const t of anvil?b.bench!:b.grid) {
      const milk=t.id===I.milk_bucket
      take(t)
      if (milk) assign(t,stack(I.bucket))
    }
    done=cost
  } while (a.kind==='shift' && !anvil && initial===match(b.grid))
  return done
}

export function planFill(b:Bag,r:Recipe) {
  if (!r || b.chest || b.kiln || b.bench) return
  const size=Math.sqrt(b.grid.length)
  const result=plan(r,[...b.pack,...b.grid],size)
  if (!result) return
  const pack=result.rest.slice(0,36)
  for (const t of result.rest.slice(36)) {
    store(t,pack)
    if (t.id) return
  }
  return {pack,grid:result.grid}
}
export function act(b:Bag,a:Action,drop:(s:Stack)=>void,level=1/0):number|void {
  const hand=b.cursor
  if (a.kind==='close') {
    for (const s of [hand,...b.grid,...b.bench??[]]) {
      store(s,b.pack)
      if (s.id) drop(take(s,s.count))
    }
    b.grid=slots(4)
    delete b.bench
    delete b.desk
    delete b.shelves
    delete b.offers
    delete b.station
    delete b.cart
    delete b.chest
    delete b.kiln
    return
  }
  if (a.kind==='fill') {
    const planned=planFill(b,recipes[a.recipe])
    if (!planned) return
    b.pack=planned.pack
    b.grid=planned.grid
    return
  }
  if (a.kind==='spread') {
    const valid=[...new Set(a.indices)].filter(i=>{
      const s=cell(b,i)
      return s && s!==hand && accepts(b,i,hand.id) && (!s.id || same(s,hand) && s.count<ITEMS[s.id].stack)
    }).slice(0,hand.count)
    if (!valid.length) return
    const n=a.right?1:Math.floor(hand.count/valid.length)
    for (const i of valid) transfer(hand,cell(b,i)!,n)
    return
  }
  if (!('index' in a)) return
  const i=a.index
  if (i===RESULT) return craft(b,a,drop,level)
  const s=cell(b,i)
  if (!s) return
  if (a.kind==='drop') { if (s.id) drop(take(s,a.right?s.count:1)); return }
  if (a.kind==='shift') { if (s.id) store(s,destinations(b,s,i)); return }
  if (a.kind==='swap') {
    const t=b.pack[a.hot!]
    if (t && accepts(b,i,t.id)) {
      const old=copy(t)
      assign(t,s)
      assign(s,old)
    }
    return
  }
  if (a.kind==='gather') {
    if (!hand.id) transfer(s,hand)
    if (hand.id) for (const t of [...b.pack,...b.grid,...b.chest??[],...b.kiln?.slots??[],...b.bench??[]])
      if (t.id===hand.id) transfer(t,hand)
    return
  }
  if (!hand.id) transfer(s,hand,a.right?Math.ceil(s.count/2):s.count)
  else if (b.kiln && i===BOX+2) transfer(s,hand,a.right?1:s.count)
  else if (accepts(b,i,hand.id)) {
    if (!s.id || same(hand,s)) transfer(hand,s,a.right?1:hand.count)
    else {
      const old=copy(hand)
      assign(hand,s)
      assign(s,old)
    }
  }
}
