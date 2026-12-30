import { describe, expect, it } from 'vitest'
import { B } from './core/blocks'
import { Chunk } from './core/chunk'
import { Game } from './game'
import { bodyId } from './person'
import { buildCreatureParts, interpolateView } from './render/creatures'
import type { CreatureView } from './creatures/types'

function two() {
  const game=new Game({id:'g',name:'G',seed:42,building:false,updated:1},{x:8.5,y:4,z:8.5})
  const c=new Chunk(0,0)
  c.ids.fill(B.stone,0,4*256)
  game.world.attach(c)
  return {game,a:game.join('a','Anna'),b:game.join('b','Ben')}
}
const body=(extra:Partial<CreatureView>={}):CreatureView=>({
  id:-1,kind:'player',coat:'default',baby:false,tame:false,sitting:false,sheared:false,x:0,y:0,z:0,yaw:0,
  headYaw:0,headPitch:0,walk:0,speed:0,hurt:0,death:0,fuse:0,pose:0,sky:15,block:0,...extra})

describe('other people', () => {
  it('give every body an id of its own that no animal, cage or the own figure has', () => {
    const {game,a,b}=two()
    const ids=[a,b].map(p=>p.other().body.id)
    expect(new Set(ids).size).toBe(2)
    for (const id of ids) { expect(id).toBeLessThanOrEqual(-1000); expect(Number.isInteger(id)).toBe(true) }
    expect(bodyId('a')).toBe(bodyId('a'))
    const view=game.view(a.id)
    const taken=new Set([-1,...(view.creatures??[]).map(c=>c.id)])
    expect(view.others.every(o=>!taken.has(o.body.id))).toBe(true)
  })
  it('runs a swing forward from 0 towards 1 and rests at 0', () => {
    const {a}=two() as any
    const seen:number[]=[]
    for (let s=5;s>=0;s--) { a.swing=s; seen.push(a.other().body.swing) }
    expect(seen).toEqual([0,.2,.4,.6,.8,0])
    expect(seen.slice(0,5)).toEqual([...seen.slice(0,5)].sort((x,y)=>x-y))
    expect(a.other().body.holding).toBe(false)
  })
  it('carries a swing smoothly through the end instead of winding back', () => {
    const last=interpolateView(body({swing:0}),body({swing:.8}),.5)
    expect(last.swing).toBeCloseTo(.9)
    const mid=interpolateView(body({swing:.4}),body({swing:.2}),.5)
    expect(mid.swing).toBeCloseTo(.3)
  })
  it('lies a sleeper flat', () => {
    const {a}=two() as any
    expect(a.other().body.pose).toBe(0)
    a.data.body.sleep=10
    expect(a.other().body.pose).toBe(1)
    const standing=buildCreatureParts(body(),{x:0,y:0,z:0}).map(p=>p.matrix[13])
    const lying=buildCreatureParts(body({pose:1}),{x:0,y:0,z:0}).map(p=>p.matrix[13])
    expect(Math.max(...standing)).toBeGreaterThan(1)
    expect(Math.max(...lying)).toBeLessThan(.5)
  })
})
