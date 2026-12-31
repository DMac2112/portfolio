// Pistons: pure world logic. Behaviour after the genre's public rules, no code from elsewhere.
import { B, BLOCKS } from './blocks'
import { DX, DY, DZ } from './simulation'
import { inside } from './wall'
import { facing6 } from './signal'
import type { Reader, Vec3 } from './chunk'
import type { World } from './world'

export const PUSH_LIMIT=12
/** Shapes that break (and drop) when a piston runs into them. */
const SOFT=new Set(['cross','torch','dust','rail','lever','button','plate','carpet','layer','ladder','picture','lantern',
  'pot','cake','door','repeater','liquid'])
const HARD=new Set([B.obsidian,B.bedrock,B.chest,B.furnace,B.dispenser,B.bed,B.cage,B.piston_head])
const isPiston=(id:number)=>id===B.piston || id===B.sticky_piston
const soft=(id:number)=>!id || SOFT.has(BLOCKS[id].shape)
const fixed=(id:number,m:number)=>HARD.has(id) || isPiston(id) && !!(m&8)
const usable=(w:World,x:number,y:number,z:number)=>y>=0 && y<128 && w.loaded(x,z)

/** What moved: the direction (0-5, as facing) and the cells that now hold a moved block or the head. */
export interface Moved { d:number; cells:number[][] }

type Check=(move:Moved,after:Reader,drop?:Vec3)=>boolean
type Edit=[number,number,number,number,number]

function preview(w:World,edits:Edit[]):Reader {
  const find=(x:number,y:number,z:number)=>edits.find(([a,b,c])=>a===x && b===y && c===z)
  return {
    get:(x,y,z)=>find(x,y,z)?.[3] ?? w.get(x,y,z),
    meta:(x,y,z)=>find(x,y,z)?.[4] ?? w.meta(x,y,z),
  }
}

export function extend(w:World,x:number,y:number,z:number,check?:Check):Moved|null {
  const id=w.get(x,y,z), m=w.meta(x,y,z)
  if (!isPiston(id) || m&8) return null
  const d=facing6(m), at=(k:number)=>[x+DX[d]*k,y+DY[d]*k,z+DZ[d]*k]
  let n=0
  for (;;n++) {
    const [a,b,c]=at(n+1)
    if (!usable(w,a,b,c)) return null
    const i=w.get(a,b,c)
    if (soft(i)) break
    if (n===PUSH_LIMIT || fixed(i,w.meta(a,b,c))) return null
  }
  const [ex,ey,ez]=at(n+1), end=w.get(ex,ey,ez), em=w.meta(ex,ey,ez)
  const move={d,cells:Array.from({length:n+1},(_,k)=>at(k+1))}
  const edits:Edit[]=[]
  if (BLOCKS[end].shape==='door') {
    const o=em&4 ? ey-1 : ey+1
    if (w.get(ex,o,ez)===end) edits.push([ex,o,ez,0,0])
  }
  for (let k=n;k>0;k--) {
    const [a,b,c]=at(k), [e,f,g]=at(k+1)
    edits.push([e,f,g,w.get(a,b,c),w.meta(a,b,c)])
  }
  const [hx,hy,hz]=at(1)
  edits.push([hx,hy,hz,B.piston_head,d|(id===B.sticky_piston ? 8 : 0)],[x,y,z,id,m|8])
  const drop=end && BLOCKS[end].shape!=='liquid' && w.dislodged ? {x:ex,y:ey,z:ez} : undefined
  if (check && !check(move,preview(w,edits),drop)) return null
  if (drop) w.dislodged?.(ex,ey,ez,end,em)
  for (const edit of edits) w.set(...edit)
  return move
}

export function retract(w:World,x:number,y:number,z:number,check?:Check):Moved|null {
  const id=w.get(x,y,z), m=w.meta(x,y,z)
  if (!isPiston(id) || !(m&8)) return null
  const d=facing6(m), at=(k:number)=>[x+DX[d]*k,y+DY[d]*k,z+DZ[d]*k]
  const [hx,hy,hz]=at(1)
  if (!usable(w,hx,hy,hz) || w.get(hx,hy,hz)!==B.piston_head || facing6(w.meta(hx,hy,hz))!==d) return null
  const [a,b,c]=at(2), i=w.get(a,b,c), meta=w.meta(a,b,c)
  if (id===B.sticky_piston && b>=0 && b<128 && !w.chunkAt(a,c) && (!w.wall || inside(w.wall,a>>4,c>>4))) return null
  const pull=id===B.sticky_piston && usable(w,a,b,c) && !soft(i) && !fixed(i,meta)
  const move={d:d^1,cells:pull ? [[hx,hy,hz]] : []}
  const edits:Edit[]=[[hx,hy,hz,pull ? i : 0,pull ? meta : 0],[x,y,z,id,m&~8]]
  if (pull) edits.push([a,b,c,0,0])
  if (check && !check(move,preview(w,edits))) return null
  for (const edit of edits) w.set(...edit)
  return move
}

/** The piston hook of a world: moves, and tries again a little later when nothing may move. */
export function drive(w:World,x:number,y:number,z:number,out:boolean,check?:Check) {
  const r=out ? extend(w,x,y,z,check) : retract(w,x,y,z,check)
  if (!r) w.wake(x,y,z,10)
  return r
}
