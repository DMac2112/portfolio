// Decisions behind the world screens: who may walk in, how a world becomes a file, what a problem says.
import { cleanName } from '../trust'
import type { Who } from '../people'
import { guest } from '../people'

export interface Person { id:string; name:string; seen?:number }

/** The name this player goes by here: a name the game cannot accept means Guest. */
export function player(who:Who):Who {
  try { return {id:who.id,name:cleanName(who.name)} } catch { return guest }
}
export const keyOf = (who:Who) => who.id==='guest' ? 'guest' : who.name.toLowerCase()

/** 'in' has a character here, 'ask' is new but Guest has things to carry on from, 'welcome' is new and nothing is lost. */
export function arrival(people:Person[],who:Who):'in'|'ask'|'welcome' {
  const me=player(who)
  const key=keyOf(me)
  const keys=new Set(people.map(p=>p.id))
  if (keys.has(key)) return 'in'
  if (key!=='guest' && keys.has('guest')) return 'ask'
  return 'welcome'
}

export interface Kept { blob:Blob; name:string }
export interface KeepSteps {
  saved:()=>Promise<boolean>
  make:()=>Promise<Kept>
  give:(blob:Blob,name:string)=>Promise<'saved'|'shared'|'cancelled'|'again'>
  made:()=>Promise<boolean>
}
export type KeepResult =
  | {state:'done'; how:'saved'|'shared'; name:string}
  | {state:'cancelled'}
  | {state:'again'; held:Kept}
  | {state:'failed'}

/** Save, make the file, hand it over, and only then tell the game the wall may come down. */
export async function keepFile(steps:KeepSteps,held?:Kept):Promise<KeepResult> {
  try {
    let file=held
    if (!file) {
      if (!await steps.saved()) return {state:'failed'}
      file=await steps.make()
    }
    const how=await steps.give(file.blob,file.name)
    if (how==='cancelled') return {state:'cancelled'}
    if (how==='again') return {state:'again',held:file}
    if (!await steps.made()) return {state:'failed'}
    return {state:'done',how,name:file.name}
  } catch { return {state:'failed'} }
}

export const worldOf = (fileName:string) => fileName.replace(/\.dominikraft$/i,'')

const sameDay = (a:number,b:number) => new Date(a).toDateString()===new Date(b).toDateString()
/** Two dates for the same-world question; the time of day is added only when both are the same day. */
export function dates(a:number,b:number,locale?:string):[string,string] {
  const same=sameDay(a,b)
  const f=(t:number)=>same?new Date(t).toLocaleString(locale,{dateStyle:'medium',timeStyle:'short'}):new Date(t).toLocaleDateString(locale,{dateStyle:'medium'})
  return [f(a),f(b)]
}

/** "Dominik, Guest" for a world more than one person played in; at most three names. */
export function playersLine(people:Person[]):string {
  if (people.length<2) return ''
  const names=people.map(p=>p.name)
  if (names.length<=3) return names.join(', ')
  return names.slice(0,3).join(', ')+' and '+(names.length-3)+' more'
}

export function whyText(why:string):string {
  switch (why) {
    case 'not-a-world': return 'This is not a Dominikraft world.'
    case 'damaged': return 'This file is damaged.'
    case 'newer': return 'This file comes from a newer version of the game. Reload the page and try again.'
    case 'too-big': return 'This world is too big for the game.'
    case 'no-room': return 'There is not enough room in this browser for this world.'
    case 'open-elsewhere': return 'This world is open in another tab. Close it there first.'
    default: return 'That did not work. Try again.'
  }
}
