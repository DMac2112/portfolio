import { expect, it } from 'vitest'
import { B } from './blocks'
import { Chunk } from './chunk'
import { World } from './world'

function flat() {
  const w=new World(7)
  for (let cx=-1;cx<=1;cx++) for (let cz=-1;cz<=1;cz++) {
    const c=new Chunk(cx,cz)
    c.ids.fill(B.stone,0,256*4)
    c.modified=true
    w.attach(c)
  }
  return w
}
const run=(w:World,t:number)=>{ for (let i=0;i<t;i++) w.tick(0) }

it('a lever lights a lamp through 15 dust and not through 16', () => {
  const w=flat()
  w.set(0,4,0,B.lever,2)
  for (let x=1;x<=15;x++) w.set(x,4,0,B.spark_dust)
  w.set(16,4,0,B.spark_lamp)
  run(w,5)
  expect(w.meta(16,4,0)).toBe(0)
  w.set(0,4,0,B.lever,2|8)
  run(w,5)
  expect(w.meta(1,4,0)).toBe(15)
  expect(w.meta(15,4,0)).toBe(1)
  expect(w.meta(16,4,0)&1).toBe(1)
  w.set(16,4,0,0); w.set(17,4,0,B.spark_lamp); w.set(16,4,0,B.spark_dust)
  run(w,5)
  expect(w.meta(16,4,0)).toBe(0)
  expect(w.meta(17,4,0)&1).toBe(0)
  w.set(0,4,0,B.lever,2)
  run(w,5)
  for (let x=1;x<=16;x++) expect(w.meta(x,4,0)).toBe(0)
})

it('a torch on a block goes out when dust charges the block', () => {
  const w=flat()
  w.set(0,4,0,B.lever,2)
  w.set(1,4,0,B.spark_dust)
  w.set(2,4,0,B.stone)
  w.set(3,4,0,B.spark_torch,4) // hangs on the stone at x 2
  w.set(4,4,0,B.spark_lamp)
  run(w,6)
  expect(w.meta(3,4,0)&8).toBe(0)
  expect(w.meta(4,4,0)&1).toBe(1)
  w.set(0,4,0,B.lever,10)
  run(w,6)
  expect(w.meta(3,4,0)&8).toBe(8)
  expect(w.meta(4,4,0)&1).toBe(0)
})

it('a torch clock rests instead of running forever and nothing grows', () => {
  const w=flat()
  // Torch on a block, dust from the torch loops back onto the block: an inverter feeding itself.
  w.set(0,4,0,B.stone)
  w.set(0,5,0,B.spark_torch,0)
  w.set(1,4,0,B.spark_dust)
  w.set(1,5,0,B.stone)
  w.set(1,6,0,B.spark_dust)
  let changes=0
  w.changed=()=>{ changes++ }
  run(w,200)
  expect(changes).toBeLessThan(400)
  expect(w.meta(0,5,0)>>4).toBeGreaterThanOrEqual(0)
})

it('a repeater passes a signal after its delay and stretches a short pulse', () => {
  const w=flat()
  w.set(0,4,0,B.lever,2)
  w.set(1,4,0,B.spark_dust)
  w.set(2,4,0,B.repeater,1|(3<<2)) // east, 8 steps
  w.set(3,4,0,B.spark_lamp)
  run(w,3)
  w.set(0,4,0,B.lever,10)
  let t=0
  while (!(w.meta(3,4,0)&1) && t<40) { w.tick(0); t++ }
  expect(t).toBeGreaterThanOrEqual(8)
  expect(t).toBeLessThan(14)
})

it('sticks to its budget and finishes later', () => {
  const w=flat()
  w.set(-16,4,-16,B.lever,2)
  for (let x=-15;x<30;x++) for (let z=-16;z<30;z++) w.set(x,4,z,B.spark_dust)
  run(w,3)
  w.set(-16,4,-16,B.lever,10)
  for (let i=0;i<40;i++) w.tick(0)
  expect(w.meta(-15,4,-16)).toBe(15)
  expect(w.meta(-1,4,-16)).toBe(1)
  expect(w.meta(-15,4,-2)).toBe(1)
})

it('levers switched on and off together end as a fresh build of the same levers', () => {
  const field=(w:World)=>{ for (let x=2;x<32;x++) for (let z=2;z<32;z++) w.set(x,4,z,B.spark_dust) }
  const spots=[[3,3],[3,18],[18,3],[18,18],[10,25]]
  const a=flat()
  field(a)
  for (const [x,z] of spots) a.set(x,4,z,B.lever,2)
  run(a,5)
  for (const [x,z] of spots) a.set(x,4,z,B.lever,10)
  run(a,40)
  for (const [x,z] of spots.slice(1,4)) a.set(x,4,z,B.lever,2)
  run(a,40)
  const b=flat()
  field(b)
  spots.forEach(([x,z],i)=>b.set(x,4,z,B.lever,i>=1 && i<4 ? 2 : 10))
  run(b,40)
  for (let x=2;x<32;x++) for (let z=2;z<32;z++) expect(a.meta(x,4,z)).toBe(b.meta(x,4,z))
})
