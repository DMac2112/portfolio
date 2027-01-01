import { B } from './blocks'
import { I, assign, stack, take, type Stack } from './items'
import { POWERS, canCarry, cleanPowers, kindsOf } from './powers'
import { initialExperience, type ExperienceState } from './experience'

/** What one offer gives: a level to have, and the powers it writes on the thing. Its price follows from its place. */
export interface Offer { level:number; powers:number[] }
export const MAX_SHELVES=15, MAX_OFFER_LEVEL=30
/** Everything the learning table needs of a bag. */
export interface Desk { bench?:Stack[]; desk?:number; shelves?:number; offers?:Offer[] }

/** Bookshelves two blocks away (the ring of a 5x5 square), at the table's level and one above, with air between. */
export function shelvesAround(get:(x:number,y:number,z:number)=>number,x:number,y:number,z:number) {
  let n=0
  for (let dy=0;dy<2;dy++) for (let dx=-2;dx<=2;dx++) for (let dz=-2;dz<=2;dz++) {
    if (Math.max(Math.abs(dx),Math.abs(dz))!==2 || get(x+dx,y+dy,z+dz)!==B.bookshelf) continue
    if (!get(x+Math.trunc(dx/2),y+dy,z+Math.trunc(dz/2))) n++
  }
  return Math.min(MAX_SHELVES,n)
}

function seeded(a:number,b:number,c:number) {
  let s=(a^Math.imul(b+1,0x9e3779b1)^Math.imul(c+7,0x85ebca6b))>>>0
  return (n:number)=>{
    s=(s+0x6d2b79f5)>>>0
    let t=s
    t=Math.imul(t^t>>>15,t|1)
    t^=t+Math.imul(t^t>>>7,t|61)
    return Math.floor(((t^t>>>14)>>>0)/4294967296*(n+1))
  }
}
/** Three offers for this thing, worked out only from the person's seed, the thing and the shelves. */
export function offersFor(seed:number,id:number,shelves:number):Offer[] {
  if (!canCarry(id)) return []
  const k=Math.max(0,Math.min(MAX_SHELVES,Math.floor(shelves))),r=seeded(seed,id,k)
  const base=1+r(7)+(k>>1)+r(k)
  const levels=[Math.max(1,Math.floor(base/3)),Math.floor(base*2/3)+1,Math.max(base,k*2)].map(l=>Math.min(MAX_OFFER_LEVEL,l))
  const fits=POWERS.filter(p=>p.on&kindsOf(id))
  return levels.map(level=>{
    const grade=1+Math.floor(level/10),pick=fits[r(fits.length-1)]
    const powers=[pick.id*4+Math.min(pick.max,grade)]
    if (r(49)<level+1) {
      const rest=fits.filter(p=>p!==pick && !p.excludes.includes(pick.id))
      if (rest.length) { const p=rest[r(rest.length-1)]; powers.push(p.id*4+Math.min(p.max,grade)) }
    }
    return {level,powers:cleanPowers(id,powers)??powers}
  })
}
/** Blue stone and levels an offer costs. */
export const priceOf=(offer:number)=>offer+1

/** The thing in the bench takes offers only with no powers yet. */
export function deskOffers(b:Desk,seed:number) {
  const t=b.bench?.[0]
  return t?.id && t.count===1 && !t.powers ? offersFor(seed,t.id,b.shelves??0) : []
}
/** Take offer `n`: the host works the offers out again and reads nothing from the friend. Returns whether it happened. */
export function learn(b:Desk,xp:ExperienceState,n:number) {
  if (b.desk!==B.learning_table || b.bench?.length!==2 || !Number.isInteger(n)) return false
  const [thing,ore]=b.bench,offer=deskOffers(b,xp.seed)[n],price=priceOf(n)
  if (!offer || ore.id!==I.blue_stone || ore.powers || ore.count<price || xp.level<Math.max(offer.level,price)) return false
  assign(thing,stack(thing.id,1,thing.wear,[...offer.powers]))
  take(ore,price)
  // A new seed, so the same offers do not come back; the level spent leaves the points of the level below.
  Object.assign(xp,initialExperience({level:xp.level-price,points:xp.points,seed:(Math.imul(xp.seed,1664525)+1013904223+n)>>>0}))
  return true
}
