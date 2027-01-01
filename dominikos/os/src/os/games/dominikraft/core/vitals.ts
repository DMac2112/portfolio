import { B } from './blocks'
import { ITEMS, strength, wear, type Stack } from './items'
import { P, featherFactor, guardCut } from './powers'
import type { Body } from './physics'
import type { World } from './world'

export const vitals=()=>({
  health:20,food:20,saturation:5,exhaustion:0,breath:300,fire:0,safe:0,heal:0,
  hunger:0,regen:0,death:'',sleep:0,
})
export type Vitals=ReturnType<typeof vitals>
export const defence=(armour:Stack[])=>armour.reduce((n,s)=>n+ITEMS[s.id].armour,0)
export function damage(v:Vitals,armour:Stack[],amount:number,cause:string,physical=true) {
  if (v.safe || v.death || amount<=0) return false
  if (physical) {
    const loss=Math.max(1,Math.floor(amount/4))
    amount*=1-defence(armour)*.04
    let guard=0
    for (const s of armour) guard+=strength(s,P.guard)
    if (guard) amount*=1-guardCut(guard)
    for (const s of armour) wear(s,loss)
  }
  v.health=Math.max(0,v.health-amount)
  v.safe=10
  v.sleep=0
  v.exhaustion+=.1
  if (!v.health) v.death=cause
  return true
}
export function digest(v:Vitals,hurt:(amount:number,cause:string)=>void) {
  if (v.hunger>0) { v.hunger--; v.exhaustion+=.005 }
  if (v.exhaustion>=4) {
    v.exhaustion-=4
    if (v.saturation>0) v.saturation=Math.max(0,v.saturation-1)
    else v.food=Math.max(0,v.food-1)
  }
  if (v.regen && --v.regen%25===0) v.health=Math.min(20,v.health+1)
  if (v.food>=18 && v.health<20) {
    const fast=v.food===20 && v.saturation>0
    if (++v.heal>=(fast?10:80)) {
      const n=fast?Math.min(1,v.saturation/6):1
      v.health=Math.min(20,v.health+n)
      v.exhaustion+=6*n
      v.heal=0
    }
  } else if (!v.food) {
    if (++v.heal>=80) { hurt(1,'You starved.'); v.heal=0 }
  } else v.heal=0
}
/** Hay under the feet takes most of a fall. */
export const onHay=(w:World,p:Body)=>w.get(Math.floor(p.x),Math.floor(p.y-.1),Math.floor(p.z))===B.hay
/** `armour`: what is worn, for Gills (helmet) and Feather (boots). */
export function hazards(w:World,p:Body,v:Vitals,underwater:boolean,fall:number,hurt:(amount:number,cause:string)=>void,armour?:Stack[]) {
  if (v.safe) v.safe--
  if (underwater) {
    // Gills: breath goes down on one tick in every (strength+1), counted by the world clock.
    const gills=armour?strength(armour[0],P.gills):0
    if ((!gills || w.time%(gills+1)===0) && --v.breath<=-20) { hurt(2,'You drowned.'); v.breath=0 }
  } else v.breath=Math.min(300,v.breath+4)
  let lava=false, cactus=false
  for (let x=Math.floor(p.x-.31);x<=p.x+.31;x++)
    for (let z=Math.floor(p.z-.31);z<=p.z+.31;z++)
      for (let y=Math.floor(p.y-.01);y<p.y+p.height;y++) {
        const id=w.get(x,y,z)
        if (id===B.lava) lava=true
        if (id===B.cactus) cactus=true
      }
  if (p.water) v.fire=0
  if (lava) { v.fire=300; hurt(4,'You fell into lava.') }
  else if (v.fire && --v.fire%20===0) hurt(1,'You burned up.')
  if (cactus) hurt(1,'You touched a cactus.')
  if (fall>3 && !lava) hurt(Math.ceil(fall-3)*(onHay(w,p)?.2:1)*(armour?featherFactor(strength(armour[3],P.feather)):1),'You fell too far.')
  if (p.y < -10) hurt(100,'You fell out of the world.')
  if (!v.death) digest(v,hurt)
}
