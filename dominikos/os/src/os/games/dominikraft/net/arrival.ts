import { B, SOLID } from '../core/blocks'
import { airBelow, body } from '../core/physics'
import { raycast } from '../core/ray'
import { confine } from '../core/wall'
import { starter, type Game } from '../game'
import type { Character } from '../people'
import type { Person } from '../person'

const TURNS=[0,.6,-.6,1.2,-1.2,1.8,-1.8,2.5,-2.5,Math.PI]

/**
 * Somebody new starts a few steps in front of the first player, face to face, where the first
 * player can see them. Without room there they share the first player's place. Undefined: the world's start.
 */
export function arrival(g:Game,name:string,host:Person):Character|undefined {
  const w=g.world,p=host.player,eye=host.eye(),{flying,yaw}=host.state
  if (host.data.body.death || !w.loaded(Math.floor(p.x),Math.floor(p.z))) return
  const start=(x:number,y:number,z:number,turn:number,pitch:number,fly:boolean):Character=>({
    name,seen:0,position:{x,y,z},yaw:turn,pitch,flying:fly,selected:0,sneaking:false,
    slots:g.info.building?[...starter]:Array(9).fill(0),counts:Array(9).fill(0),
  })
  // Every cell of a standing body: nothing solid, wet or harmful.
  const free=(x:number,y:number,z:number)=>{
    for (let i=Math.floor(y);i<y+1.8;i++) {
      const id=w.get(Math.floor(x),i,Math.floor(z))
      if (SOLID[id] || id===B.water || id===B.lava || id===B.cactus) return false
    }
    return true
  }
  for (const far of [2.5,3.5,1.5]) for (const turn of TURNS) {
    const x=Math.floor(p.x+Math.sin(yaw+turn)*far)+.5,z=Math.floor(p.z-Math.cos(yaw+turn)*far)+.5
    const dx=p.x-x,dz=p.z-z,flat=Math.hypot(dx,dz)
    if (flat<1 || !w.loaded(Math.floor(x),Math.floor(z)) || w.wall && confine(w.wall,{x,y:0,z},.3)) continue
    for (const up of [1,0,2]) {
      let y=Math.floor(p.y+.01)+up,fly=false
      if (!free(x,y,z)) continue
      const drop=airBelow(w,body({x,y,z}))
      if (drop<=up+2) y-=drop
      else if (flying) { y=p.y; fly=true }
      else continue
      if (!free(x,y,z) || !fly && w.get(Math.floor(x),Math.floor(y-.01),Math.floor(z))===B.cactus) continue
      const dy=eye.y-y-1.62
      if (raycast(w,eye,{x:-dx,y:-dy,z:-dz},Math.hypot(flat,dy),false,true)) continue
      return start(x,y,z,Math.atan2(dx,-dz),Math.atan2(dy,flat),fly)
    }
  }
  if (p.height<1.8 || p.fall>3 || w.get(Math.floor(p.x),Math.floor(p.y),Math.floor(p.z))===B.lava) return
  return start(p.x,p.y,p.z,yaw,0,flying)
}
