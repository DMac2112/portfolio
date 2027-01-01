// The contract between the creatures and the rest of the game. The simulation runs in the world's
// worker, the drawing on the screen's side, so everything the screen needs travels in CreatureView.
import type { CreatureName } from '../art/names'
import type { Vec3 } from '../core/chunk'
import type { Body } from '../core/physics'

export interface CreatureView {
  id:number; kind:CreatureName; coat:string
  baby:boolean; tame:boolean; sitting:boolean; sheared:boolean
  x:number; y:number; z:number   // feet
  yaw:number                     // body, radians, counted like the player's
  headYaw:number; headPitch:number // relative to the body
  walk:number                    // blocks walked so far, drives the legs
  speed:number                   // 0 to 1, how far the legs swing
  hurt:number                    // 0 to 1, red flash
  death:number                   // 0 to 1, tipping over
  fuse:number                    // 0 to 1, a fizzler about to blow up
  pose:number                    // 0 to 1: sheep grazing, wings, a drawn bow, bathing
  sky:number; block:number       // light at its place, 0 to 15
  swing?:number                  // 0 to 1, player arm swing in third person
  armour?:string[]               // equipped armour item keys for player model
  sneaking?:boolean              // player crouched stance
  above?:number                  // blocks of air under the feet, so the shadow stays on the ground
  holding?:boolean               // something in the hand: the arm sits a little forward
  mini?:boolean                  // miniature turning creature inside a dungeon cage
  seated?:boolean                // player riding: the figure sits
  saddle?:boolean                // horse wears a saddle
  horse?:{ spd:number; jmp:number; max:number; temper:number; hp:number } // what a rider needs to know of it
}

export interface PlayerInfo {
  id?:string; body:Body; eye:Vec3; yaw:number
  held:string                    // key of the item in the hand, '' for none
  sneaking:boolean
  safe:boolean                   // building mode, dead or asleep: nobody attacks
}

export interface CreatureHooks {
  hurtPlayer(amount:number,from:Vec3,by:CreatureName,target?:string):void
  drop(item:string,count:number,at:Vec3,wear?:number,powers?:number[]):void
  xp?(amount:number,at:Vec3):void
  shoot(from:Vec3,velocity:Vec3,by:number):void
  explode(at:Vec3,power:number):void
  sound(kind:string,at:Vec3,volume?:number):void
  love?(at:Vec3):void
}
