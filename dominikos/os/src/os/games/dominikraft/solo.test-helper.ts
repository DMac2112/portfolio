import type { Vec3 } from './core/chunk'
import { Game, type Info, type Controls, type Effect } from './game'

export function solo(info:Info,spawn:Vec3,saved?:ReturnType<Game['snapshot']>,emit?:(e:Effect)=>void,areas?:string[]) {
  const game=new Game(info,spawn,saved?.world,emit,areas,saved?.people)
  const guest=game.join('guest','Guest')
  return Object.assign(guest,{
    tick(c:Controls) {
      game.tick({guest:c})
      return game.view('guest')
    },
  })
}
