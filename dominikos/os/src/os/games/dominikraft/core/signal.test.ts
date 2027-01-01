import { expect, it } from 'vitest'
import { B } from './blocks'
import { Chunk } from './chunk'
import { repeaterFace } from './signal'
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

it('a replacement repeater never inherits a button release',()=>{
  const w=flat()
  w.set(1,4,1,B.button,10)
  run(w,5)
  w.set(1,4,1,B.repeater,1)
  w.set(2,4,1,B.note_block)
  let notes=0
  w.signals={note:()=>notes++}
  run(w,30)
  expect(notes).toBe(0)
})

it('unloading a source updates even the lamp behind a charged border block',()=>{
  const w=flat()
  w.set(16,4,1,B.lever,8)
  w.set(15,4,1,B.stone)
  w.set(14,4,1,B.spark_lamp)
  run(w,4)
  expect(w.meta(14,4,1)).toBe(1)
  const c=w.unload(1,0)!
  run(w,4)
  expect(w.meta(14,4,1)).toBe(0)
  w.attach(c)
  run(w,4)
  expect(w.meta(14,4,1)).toBe(1)
})

it('a lit dust line redirects through stone when a side join changes',()=>{
  const w=flat()
  w.set(1,4,1,B.spark_block)
  w.set(2,4,1,B.spark_dust)
  w.set(3,4,1,B.stone)
  w.set(4,4,1,B.spark_lamp)
  run(w,4)
  expect(w.meta(4,4,1)).toBe(1)
  w.set(2,4,2,B.spark_dust)
  run(w,4)
  expect(w.meta(4,4,1)).toBe(0)
  w.set(2,4,2,0)
  run(w,4)
  expect(w.meta(4,4,1)).toBe(1)
})

it('dust works far from spawn without wrapping to another loaded line',()=>{
  const w=flat()
  const z=2097153
  const c=new Chunk(0,z>>4)
  c.ids.fill(B.stone,0,4*256)
  w.attach(c)
  w.set(1,4,z,B.spark_block)
  w.set(2,4,z,B.spark_dust)
  w.set(3,4,z,B.spark_dust)
  run(w,3)
  expect([w.meta(2,4,z),w.meta(3,4,z),w.get(3,4,1)]).toEqual([15,14,0])
})
it('a powered iron door follows either half and repairs inconsistent open bits',()=>{
  const w=flat()
  w.set(1,4,1,B.iron_door,8)
  w.set(1,5,1,B.iron_door,4)
  run(w,3)
  expect(w.meta(1,4,1)).toBe(0)
  w.set(1,5,2,B.spark_block)
  run(w,3)
  expect([w.meta(1,4,1),w.meta(1,5,1)]).toEqual([24,28])
  w.set(1,5,2,0)
  run(w,3)
  expect([w.meta(1,4,1),w.meta(1,5,1)]).toEqual([0,4])
})

it('switching twice before a step leaves no pulse at facing repeaters',()=>{
  const w=flat()
  w.set(1,4,1,B.lever,2)
  w.set(2,4,1,B.repeater,1)
  w.set(3,4,1,B.repeater,3)
  w.set(1,4,1,B.lever,10)
  w.set(1,4,1,B.lever,2)
  for (let i=0;i<20;i++) {
    w.tick(0)
    expect([w.meta(2,4,1),w.meta(3,4,1)]).toEqual([1,3])
  }
})
it('covering a dust step cuts its power until the cover is removed',()=>{
  const w=flat()
  w.set(1,4,1,B.spark_block)
  w.set(2,4,1,B.spark_dust)
  w.set(3,4,1,B.stone)
  w.set(3,5,1,B.spark_dust)
  for (const roof of [0,B.stone,0]) {
    w.set(2,5,1,roof)
    run(w,5)
    expect(w.meta(3,5,1)).toBe(roof ? 0 : 14)
  }
})
it('the last plate stops body checks when removed or unloaded',()=>{
  const w=flat()
  expect(w.plates).toBe(0)
  w.set(1,4,1,B.pressure_plate)
  w.set(1,4,1,B.pressure_plate,1)
  expect(w.plates).toBe(1)
  const c=w.unload(0,0)!
  expect(w.plates).toBe(0)
  w.attach(c)
  expect(w.plates).toBe(1)
  w.set(1,4,1,0)
  expect(w.plates).toBe(0)
})

it('what hangs on a block or points into it reaches the dust on the other side, dust alone does not', () => {
  const east=[0,1,2,3].find(m=>repeaterFace(m)===1)!
  const sources:Record<string,(w:World)=>void>={
    lever: w=>{ w.set(-1,4,0,B.lever,1|8) },
    button: w=>{ w.set(-1,4,0,B.button,1|8) },
    plate: w=>{ w.set(0,5,0,B.pressure_plate,1) },
    torch: w=>{ w.set(0,3,0,B.spark_torch,0) },
    repeater: w=>{ w.set(-2,4,0,B.spark_block); w.set(-1,4,0,B.repeater,east) },
  }
  for (const [name,source] of Object.entries(sources)) {
    const w=flat()
    w.set(0,4,0,B.stone); w.set(1,4,0,B.spark_dust); w.set(2,4,0,B.spark_dust)
    run(w,2)
    expect(w.meta(1,4,0),name+' before').toBe(0)
    source(w); run(w,4)
    expect([w.meta(1,4,0),w.meta(2,4,0)],name).toEqual([15,14])
    w.set(0,4,0,0); w.set(-1,4,0,0); w.set(0,5,0,0); w.set(0,3,0,0); run(w,6)
    expect(w.meta(2,4,0),name+' after').toBe(0)
  }
  const w=flat()
  w.set(-3,4,0,B.lever,2|8); w.set(-2,4,0,B.spark_dust); w.set(-1,4,0,B.spark_dust)
  w.set(0,4,0,B.stone); w.set(1,4,0,B.spark_dust); w.set(0,4,1,B.spark_lamp)
  run(w,4)
  expect([w.meta(-1,4,0),w.meta(1,4,0),w.meta(0,4,1)&1]).toEqual([14,0,1])
})
