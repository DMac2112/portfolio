import { ITEMS, stack, strength, samePowers, type Stack } from './items'
import { cleanPowers } from './powers'

/** A thing the anvil takes: it wears (everything that carries powers does). */
export const joinable=(id:number)=>!!ITEMS[id]?.uses

/** Join two things of a kind: what comes out and what it costs in levels. Never changes either. */
export function join(l?:Stack,r?:Stack) {
  if (!l?.id || l.id!==r?.id || l.count+r.count!==2 || !joinable(l.id)) return
  // Wear: what is left of each, and 12 in 100 of the most, up to whole.
  const u=ITEMS[l.id].uses,wear=Math.max(0,l.wear+r.wear-u-(u*.12|0))
  // Powers: left first; the same strength goes up one, otherwise the higher stays. Entries of one power compare as numbers.
  const raw=[...l.powers??[]]
  for (const v of r.powers??[]) {
    const i=raw.findIndex(o=>o>>2===v>>2),o=raw[i]
    raw[i<0?raw.length:i]=i<0?v:o===v?Math.min(v+1,v|3):Math.max(o,v)
  }
  const powers=cleanPowers(l.id,raw)
  if (wear===l.wear && samePowers(powers,l.powers)) return
  const cost=powers?.reduce((n,v)=>n+((v&3)>strength(l,v>>2)?v&3:0),+(wear<l.wear))
  return {result:stack(l.id,1,wear,powers),cost:Math.min(30,cost||1)}
}
/** The anvil's two places. */
export const joined=(bench?:Stack[])=>join(bench?.[0],bench?.[1])
