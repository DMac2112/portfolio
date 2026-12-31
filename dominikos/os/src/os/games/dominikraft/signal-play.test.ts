import { describe, expect, it } from 'vitest'
import { B } from './core/blocks'
import { Chunk } from './core/chunk'
import { I } from './core/items'
import { match } from './core/recipes'
import { stack } from './core/items'
import { body } from './core/physics'
import { World } from './core/world'
import { place, toggleDoor } from './building'
import { solo } from './solo.test-helper'
import { neutral } from './game'

const normals = [[-1,0,0],[1,0,0],[0,-1,0],[0,1,0],[0,0,-1],[0,0,1]]
const hit = (x: number, y: number, z: number, face: number) => {
  const [nx, ny, nz] = normals[face]
  return { x, y, z, face, distance: 2, normal: { x: nx, y: ny, z: nz }, point: { x: x + .5 + nx / 2, y: y + .5 + ny / 2, z: z + .5 + nz / 2 } }
}
function site() {
  const w = new World(9)
  const c = new Chunk(0, 0)
  c.ids.fill(B.stone, 0, 4 * 256)
  w.attach(c)
  return w
}
const me = body({ x: 2.5, y: 4, z: 2.5 })
const put = (w: World, id: number, face: number, yaw = 0, pitch = 0, at: [number, number, number] = [8, 3, 8]) => {
  expect(place(w, me, hit(...at, face), id, yaw, false, pitch)).toBe(true)
  const [x, y, z] = at, n = normals[face]
  return { x: x + n[0], y: y + n[1], z: z + n[2] }
}

describe('signal blocks by hand', () => {
  it('lever and button hang on the clicked face; the torch is placed like the torch', () => {
    const w = site()
    let c = put(w, B.lever, 3)
    expect([w.get(c.x, c.y, c.z), w.meta(c.x, c.y, c.z)]).toEqual([B.lever, 2])
    w.set(9, 4, 9, B.stone)
    c = put(w, B.button, 5, 0, 0, [9, 4, 9])
    expect([w.get(c.x, c.y, c.z), w.meta(c.x, c.y, c.z)]).toEqual([B.button, 4])
    c = put(w, B.spark_torch, 3, 0, 0, [10, 3, 10])
    expect([w.get(c.x, c.y, c.z), w.meta(c.x, c.y, c.z)]).toEqual([B.spark_torch, 0])
  })
  it('dust, plate and repeater need an opaque block under them; the repeater faces where the builder looks', () => {
    const w = site()
    w.set(3, 3, 3, B.glass)
    for (const id of [B.spark_dust, B.pressure_plate, B.repeater])
      expect(place(w, me, hit(3, 3, 3, 3), id, 0, false)).toBe(false)
    const c = put(w, B.repeater, 3, Math.PI / 2, 0, [6, 3, 6])
    expect(w.meta(c.x, c.y, c.z) & 3).toBe(1)
  })
  it('pistons and the dispenser face the builder, steeply up or down included', () => {
    const w = site()
    const meta = (id: number, yaw: number, pitch: number, x: number) => {
      const c = put(w, id, 3, yaw, pitch, [x, 3, 8]); return w.meta(c.x, c.y, c.z)
    }
    expect(meta(B.piston, 0, 0, 1)).toBe(5)
    expect(meta(B.sticky_piston, Math.PI / 2, 0, 3)).toBe(0)
    expect(meta(B.dispenser, 0, -1.5, 5)).toBe(3)
    expect(meta(B.dispenser, 0, 1.5, 7)).toBe(2)
  })
  it('a lever flips on a click; iron doors and trapdoors ignore the hand', () => {
    const w = site()
    const c = put(w, B.lever, 3)
    expect(place(w, me, hit(c.x, c.y, c.z, 3), 0, 0, false)).toBe(true)
    expect(w.meta(c.x, c.y, c.z) & 8).toBe(8)
    place(w, me, hit(c.x, c.y, c.z, 3), 0, 0, false)
    expect(w.meta(c.x, c.y, c.z) & 8).toBe(0)
    const d = put(w, B.iron_door, 3, 0, 0, [12, 3, 12])
    const before = w.meta(d.x, d.y, d.z)
    place(w, me, hit(d.x, d.y, d.z, 5), 0, 0, false)
    expect(w.meta(d.x, d.y, d.z)).toBe(before)
    const t = put(w, B.iron_trapdoor, 3, 0, 0, [2, 3, 12])
    place(w, me, hit(t.x, t.y, t.z, 5), 0, 0, false)
    expect(w.meta(t.x, t.y, t.z) & 8).toBe(0)
    const o = put(w, B.oak_door, 3, 0, 0, [14, 3, 12])
    place(w, me, hit(o.x, o.y, o.z, 5), 0, 0, false)
    expect(w.meta(o.x, o.y, o.z) & 8).toBe(8)
  })
  it('a note block rises by one a click, from 24 back to 0, and sounds', () => {
    const w = site()
    const heard: number[] = []
    w.signals = { note: (_x, _y, _z, p) => { heard.push(p) } }
    const c = put(w, B.note_block, 3)
    for (let i = 1; i <= 24; i++) place(w, me, hit(c.x, c.y, c.z, 3), 0, 0, false)
    expect(w.meta(c.x, c.y, c.z) & 31).toBe(24)
    place(w, me, hit(c.x, c.y, c.z, 3), 0, 0, false)
    expect(w.meta(c.x, c.y, c.z) & 31).toBe(0)
    expect(heard.length).toBe(25)
  })
  it('spark dust can be crafted from flint and coal', () => {
    const r = match([stack(I.flint), stack(I.coal), stack(), stack()])
    expect(r?.result.id).toBe(I.spark_dust)
    expect(r?.result.count).toBe(2)
  })
})

describe('a pressure plate', () => {
  it('lights a lamp beside it while somebody stands on it, and lets go after', () => {
    const g = solo({ id: 'sp', seed: 5, name: 'Plate', building: false, updated: 0 }, { x: 8.5, y: 4, z: 8.5 })
    const c = new Chunk(0, 0)
    c.ids.fill(B.stone, 0, 4 * 256)
    g.world.attach(c)
    g.world.set(8, 4, 8, B.pressure_plate, 0)
    g.world.set(9, 4, 8, B.spark_lamp, 0)
    for (let i = 0; i < 5; i++) g.tick(neutral())
    expect(g.world.get(9, 4, 8)).toBe(B.spark_lamp)
    expect(g.world.meta(9, 4, 8) & 1).toBe(1)
    g.player.x = 12.5
    for (let i = 0; i < 40; i++) g.tick(neutral())
    expect(g.world.meta(8, 4, 8) & 1).toBe(0)
    expect(g.world.meta(9, 4, 8) & 1).toBe(0)
  })
})

it('a rider cannot switch a lever on host or prediction',()=>{
  const p=solo({id:'ride',name:'Field',seed:5,building:false,updated:0},{x:8.5,y:4,z:8.5})
  p.world.attach(new Chunk(0,0))
  p.world.set(8,4,7,B.lever,2)
  p.ride={id:1,kind:'boat',coat:'oak',hp:4}
  const view={...p.view(),hit:hit(8,4,7,5),target:B.lever}
  for (const predict of [true,false]) {
    p.use.run({...neutral(),place:true},view,stack(),undefined,predict)
    expect(p.world.meta(8,4,7)).toBe(2)
  }
})
it('the shared door toggle cannot open iron doors',()=>{
  const w=site()
  const at=put(w,B.iron_door,3)
  expect(toggleDoor(w,at,B.iron_door,w.meta(at.x,at.y,at.z))).toBe(false)
})

it('an already pressed button leaves the same use delay on both peers',()=>{
  const p=solo({id:'held',name:'Field',seed:5,building:false,updated:0},{x:8.5,y:4,z:8.5})
  p.world.attach(new Chunk(0,0))
  p.world.set(8,4,7,B.button,10)
  const view={...p.view(),hit:hit(8,4,7,5),target:B.button}
  const press=(predict:boolean)=>{
    p.use.hold(0)
    p.use.run({...neutral(),place:true},view,stack(),undefined,predict)
    return p.use.checkpoint().useDelay
  }
  expect(press(true)).toBe(press(false))
})

it('prediction changes pitch without replaying the host note',()=>{
  const heard:string[]=[]
  const p=solo({id:'note',name:'Field',seed:5,building:false,updated:0},{x:8.5,y:4,z:8.5},undefined,e=>heard.push(e.kind))
  p.world.attach(new Chunk(0,0))
  p.world.mirror={beforeAttach:()=>{},focus:()=>{}}
  p.world.set(8,4,7,B.note_block)
  const view={...p.view(),hit:hit(8,4,7,5),target:B.note_block}
  p.use.run({...neutral(),place:true},view,stack(),undefined,true,true)
  expect(p.world.meta(8,4,7)).toBe(1)
  expect(heard).toEqual([])
})
