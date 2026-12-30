import { expect, it } from 'vitest'
import { B } from './core/blocks'
import { Chunk } from './core/chunk'
import { solo } from './solo.test-helper'
import { neutral } from './game'
import { body, physicsTick } from './core/physics'

function flat() {
  const game=solo({id:'walk',seed:1,name:'Walk',building:true,updated:0},{x:7.5,y:4,z:7.5})
  const chunk=new Chunk(0,0)
  chunk.ids.fill(B.stone,0,4*256)
  game.world.attach(chunk)
  game.tick(neutral())
  return game
}
it('accelerates smoothly and stops within two steps',()=>{
  const g=flat()
  g.tick({...neutral(),forward:1})
  expect(Math.abs(g.velocity.z)).toBeGreaterThan(.1)
  expect(Math.abs(g.velocity.z)).toBeLessThan(.216)
  g.tick({...neutral(),forward:1}); g.tick({...neutral(),forward:1})
  expect(Math.abs(g.velocity.z)).toBeGreaterThan(.2)
  g.tick(neutral()); g.tick(neutral())
  expect(Math.abs(g.velocity.z)).toBeLessThan(.003)
})
it('sneaking does not walk over an edge',()=>{
  const g=flat()
  for(let x=0;x<16;x++) for(let z=0;z<7;z++) g.world.set(x,3,z,B.air)
  for(let i=0;i<30;i++) g.tick({...neutral(),forward:1,sneak:true})
  expect(g.player.z).toBeGreaterThanOrEqual(6.699)
  expect(g.player.y).toBeCloseTo(4)
})
it('jumps a one block gap from rest',()=>{
  const g=flat()
  g.player.z=7.65
  for(let x=0;x<16;x++) g.world.set(x,3,6,B.air)
  for(let i=0;i<20;i++) g.tick({...neutral(),forward:1,jump:i===0})
  expect(g.player.z).toBeLessThan(6)
  expect(g.player.y).toBeCloseTo(4)
})

it('preserves standing jump height and distance against the original physics',()=>{
  const g=flat()
  const reference=body({x:g.player.x,y:g.player.y,z:g.player.z})
  reference.grounded=true
  const v={x:0,y:0,z:-4.32/20}
  let actualPeak=g.player.y, originalPeak=reference.y
  for(let i=0;i<12;i++) {
    g.tick({...neutral(),forward:1,jump:i===0})
    physicsTick(g.world,reference,v,i===0)
    actualPeak=Math.max(actualPeak,g.player.y); originalPeak=Math.max(originalPeak,reference.y)
  }
  expect(actualPeak).toBeCloseTo(originalPeak,5)
  expect(g.player.z).toBeCloseTo(reference.z,5)
})
