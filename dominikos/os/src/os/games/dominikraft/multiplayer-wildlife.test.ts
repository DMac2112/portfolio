import { describe, expect, it, vi } from 'vitest'
import { Game } from './game'
import { Chunk } from './core/chunk'
import { B } from './core/blocks'
import { stack } from './core/items'

function setup() {
  const game=new Game({id:'',name:'test',seed:42,building:false,updated:0,open:true},{x:2,y:4,z:2})
  const chunk=new Chunk(0,0)
  chunk.ids.fill(B.stone,0,4*256)
  game.world.attach(chunk)
  const a=game.join('a','Alice'), b=game.join('b','Bob')
  Object.assign(a.player,{x:2,y:4,z:2})
  Object.assign(b.player,{x:10,y:4,z:2})
  return {game,a,b}
}

describe('shared wildlife and entities',()=>{
  it('gives an item to the nearest living person',()=>{
    const {game,a,b}=setup()
    game.entities.drop(stack(B.stone,2),{x:10,y:4.7,z:2})
    game.entities.all[0].delay=0
    game.entities.tick()
    expect(b.data.bag.pack.some(s=>s.id===B.stone && s.count===2)).toBe(true)
    expect(a.data.bag.pack.some(s=>s.id===B.stone)).toBe(false)
  })
  it('damages everyone within an explosion',()=>{
    const {game,a,b}=setup()
    Object.assign(b.player,{x:3,y:4,z:2})
    const ah=a.data.body.health,bh=b.data.body.health
    game.entities.explode({x:2,y:4,z:2},2)
    expect(a.data.body.health).toBeLessThan(ah)
    expect(b.data.body.health).toBeLessThan(bh)
  })
  it('filters sprites for each viewer',()=>{
    const {game}=setup()
    game.entities.drop(stack(B.stone),{x:10,y:4,z:2})
    expect(game.entities.sprites({x:10,y:4,z:2})).toHaveLength(1)
    expect(game.entities.sprites({x:100,y:4,z:2})).toHaveLength(0)
  })
  it('never damages players with player-fired arrows',()=>{
    const {game,a,b}=setup()
    Object.assign(b.player,{x:3,y:4,z:2})
    const hurt=vi.spyOn(b,'hurt')
    game.entities.shoot({x:2,y:4.9,z:2},{x:1.5,y:0,z:0},0,a.id)
    game.entities.tick()
    expect(hurt).not.toHaveBeenCalled()
  })
})

import { Creatures as Population, type PlayerInfo } from './creatures'
import { body } from './core/physics'
import { World } from './core/world'

function populationWorld() {
  const world=new World(42)
  for (let cx=-1;cx<=1;cx++) for (let cz=-1;cz<=1;cz++) {
    const chunk=new Chunk(cx,cz)
    chunk.ids.fill(B.stone,0,4*256)
    world.attach(chunk)
  }
  return world
}
function target(id:string,x:number,z:number):PlayerInfo {
  return {id,body:body({x,y:4,z}),eye:{x,y:5.62,z},yaw:0,held:'',sneaking:false,safe:false}
}
function population() {
  return new Population(42,{hurtPlayer:vi.fn(),drop:vi.fn(),shoot:vi.fn(),explode:vi.fn(),sound:vi.fn()},0)
}

describe('shared creature targeting',()=>{
  it('chooses a visible player over a closer player behind a wall',()=>{
    const world=populationWorld(), animals=population()
    expect(animals.spawnAt(world,'shambler',{x:8.5,y:4,z:8.5})).toBe(true)
    world.set(9,4,8,B.stone); world.set(9,5,8,B.stone); world.set(9,6,8,B.stone)
    const hidden=target('hidden',10.5,8.5), visible=target('visible',8.5,13.5)
    const spy=vi.spyOn(animals as unknown as {tickEntity:(...args:unknown[])=>void},'tickEntity')
    animals.tick(world,[hidden,visible],.5)
    expect(spy.mock.calls[0][2]).toBe(visible)
  })
  it('keeps a hostile close to any player and removes it when far from everyone',()=>{
    const world=populationWorld(), animals=population()
    expect(animals.spawnAt(world,'shambler',{x:8.5,y:4,z:8.5})).toBe(true)
    const near=target('near',8.5,8.5), far=target('far',100,100)
    for (let i=0;i<20;i++) animals.tick(world,[far,near],.5)
    expect(animals.view()).toHaveLength(1)
    Object.assign(near.body,{x:100,z:100})
    for (let i=0;i<20;i++) animals.tick(world,[far,near],.5)
    expect(animals.view()).toHaveLength(0)
  })
})
