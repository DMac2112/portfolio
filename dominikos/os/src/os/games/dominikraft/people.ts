import type { CameraMode } from './camera'
import type { Vec3 } from './core/chunk'
import type { MilestoneState } from './core/milestones'
import type { SavedMap } from './core/maps'
import type { WeatherState } from './core/weather'
import type { SavedCreatures } from './creatures'
import type { Info } from './game'
import type { Ride } from './ride'
import type { Survival } from './survival'

/** What belongs to one name in one world. */
export interface Character {
  name:string // as typed; the key in `people` is the same in lower case, 'guest' for Guest
  seen:number // when it was last saved
  position:Vec3; yaw:number; pitch:number; flying:boolean
  selected:number; slots:number[]; counts:number[]
  sneaking?:boolean; fall?:number; velocityY?:number // so a crouch or a fall carries on after loading
  camera?:CameraMode; milestones?:MilestoneState
  ride?:Ride // the mount this person sits on; it is not in the creature list while ridden
  survival?:Pick<Survival,'bag'|'body'|'xp'|'spawn'>
}
/** What belongs to the world and is the same for everyone in it. */
export interface Common {
  time:number; weather?:WeatherState; creatures?:SavedCreatures
  things?:Pick<Survival,'entities'|'chests'|'kilns'>
  maps?:SavedMap[] // at most 64, by number
}
export interface Save { info:Info; world:Common; people:Record<string,Character>; chunks:Map<string,Uint8Array> }

/** The newest kind of land this build can make; a world with a higher `info.version` needs a newer build. */
export const LAND=2

export interface Who { id:string; name:string }
export const guest:Who={id:'guest',name:'Guest'}
