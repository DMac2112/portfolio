import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Input } from './input'
import { pointThrough } from './lens'
import { raycast } from './core/ray'
import { B } from './core/blocks'
import { Chunk } from './core/chunk'
import { solo } from './solo.test-helper'
import { neutral, direction } from './game'

let input:Input, el:HTMLCanvasElement, now=0
const action=vi.fn()
function dispatch(target:EventTarget,type:string,fields:Record<string,unknown>) {
  const event=Object.assign(new Event(type,{cancelable:true}),fields)
  target.dispatchEvent(event)
  return event
}
const finger=(id:number,x:number,y:number)=>({pointerId:id,button:0,pointerType:'touch',clientX:x,clientY:y})
beforeEach(()=>{
  now=1000
  vi.spyOn(performance,'now').mockImplementation(()=>now)
  vi.stubGlobal('window',new EventTarget())
  vi.stubGlobal('document',new EventTarget())
  el=Object.assign(new EventTarget(),{focus:vi.fn(),setPointerCapture:vi.fn(),clientHeight:500,
    getBoundingClientRect:()=>({left:0,top:0,width:800,height:500})}) as unknown as HTMLCanvasElement
  input=new Input(el,action)
  input.play(true)
})
afterEach(()=>{ input.dispose(); action.mockClear(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

it('walks, turns the view and digs with a second finger at once',()=>{
  input.press('KeyW')
  input.press('Digit3')
  dispatch(el,'pointerdown',finger(1,600,250))
  dispatch(el,'pointerdown',finger(2,100,100)) // a second finger on the canvas does not take over
  now+=300
  expect(input.finger).toEqual({x:600,y:250})
  dispatch(el,'pointermove',finger(1,640,250))
  const c=input.sample(now)
  expect(c).toMatchObject({forward:1,mine:true,place:false,selected:2})
  expect(c.point).toBeDefined()
  expect(input.yaw).toBeGreaterThan(0) // the digging finger kept turning the view
  expect(input.finger).toEqual({x:640,y:250})
  dispatch(window,'pointerup',finger(1,640,250))
  expect(input.finger).toBeNull()
  expect(input.sample(now)).toMatchObject({forward:1,mine:false,place:false})
})
it('tap, drag and hold at the borders',()=>{
  const run=(dist:number,ms:number)=>{
    now=1000
    dispatch(el,'pointerdown',finger(1,300,200))
    now+=ms
    dispatch(el,'pointermove',finger(1,300+dist,200))
    const during=input.sample(now)
    dispatch(window,'pointerup',finger(1,300+dist,200))
    return {during,after:input.sample(now),yaw:input.yaw}
  }
  let r=run(9,249)
  expect(r.during).toMatchObject({mine:false,place:false}); expect(r.after.place).toBe(true); expect(r.after.point).toBeDefined()
  expect(r.yaw).toBe(0)
  input.yaw=0
  r=run(11,249)
  expect(r.after).toMatchObject({mine:false,place:false}); expect(r.yaw).toBeGreaterThan(0)
  input.yaw=0
  r=run(0,251)
  expect(r.during).toMatchObject({mine:true,place:false}); expect(r.after).toMatchObject({mine:false,place:false})
  r=run(9,251) // small wobble while held is still a hold
  expect(r.during.mine).toBe(true)
})
it('eats and draws instead of digging when the held item says so',()=>{
  input.holdUse=true
  dispatch(el,'pointerdown',finger(1,300,200))
  now+=300
  expect(input.sample(now)).toMatchObject({mine:false,place:true})
  expect(input.intent).toBe('place')
  dispatch(window,'pointerup',finger(1,300,200))
})
it('lets go when lifted outside, cancelled, blurred or hidden',()=>{
  for (const end of [
    ()=>dispatch(window,'pointerup',finger(1,-50,900)),
    ()=>dispatch(window,'pointercancel',finger(1,300,200)),
    ()=>dispatch(window,'blur',{}),
    ()=>{ vi.stubGlobal('document',Object.assign(new EventTarget(),{hidden:true})); },
  ]) {
    dispatch(el,'pointerdown',finger(1,300,200))
    now+=400
    expect(input.sample(now).mine).toBe(true)
    end()
    if (end.toString().includes('hidden')) { input.dispose(); input=new Input(el,action); input.play(true); continue }
    expect(input.finger).toBeNull()
    expect(input.sample(now)).toMatchObject({mine:false,place:false})
  }
  // a cancelled finger never counts as a tap
  dispatch(el,'pointerdown',finger(1,300,200))
  dispatch(window,'pointercancel',finger(1,300,200))
  expect(input.sample(now).place).toBe(false)
})
it('hidden page releases the held finger and keys',()=>{
  const doc=document as unknown as EventTarget&{hidden:boolean}
  input.press('KeyW')
  dispatch(el,'pointerdown',finger(1,300,200))
  now+=400
  doc.hidden=true
  dispatch(doc,'visibilitychange',{})
  expect(input.finger).toBeNull()
  expect(input.sample(now)).toMatchObject({forward:0,mine:false})
})
it('a double tap on Space still toggles flight',()=>{
  input.press('Space',100); input.release('Space'); input.press('Space',250)
  expect(input.sample(now).toggleFlight).toBe(true)
})
it('pointThrough is the exact inverse of the renderer projection',()=>{
  const yaw=.7,pitch=-.3,fov=70,w=800,h=500,aspect=w/h,lens=1/Math.tan(fov*Math.PI/360)
  const {sin,cos}=Math
  const m=[cos(yaw),0,sin(yaw),-sin(yaw)*sin(pitch),cos(pitch),cos(yaw)*sin(pitch),-sin(yaw)*cos(pitch),-sin(pitch),cos(yaw)*cos(pitch)]
  const project=(r:number[])=>{ // transpose(camera)*r, then clip.xy=view.xy*lens, w=-view.z
    const v=[0,1,2].map(i=>m[i*3]*r[0]+m[i*3+1]*r[1]+m[i*3+2]*r[2])
    return {x:(v[0]*lens/aspect/-v[2]*.5+.5)*w,y:(.5-v[1]*lens/-v[2]*.5)*h}
  }
  const world={get:(x:number,y:number,z:number)=>x===4&&y===9&&z===-6?B.stone:0,loaded:()=>true,meta:()=>0} as never
  const eye={x:.5,y:.5,z:.5}
  for (const [bx,by,bz] of [[4,9,-6]]) {
    const p=project([bx+.5-eye.x,by+.5-eye.y,bz+.5-eye.z])
    for (const [px,py] of [[p.x,p.y],[p.x-8,p.y-5]]) {
      const d=pointThrough(px,py,w,h,yaw,pitch,fov)
      const hit=raycast(world,eye,direction(d.yaw,d.pitch),40)
      expect(hit && [hit.x,hit.y,hit.z]).toEqual([bx,by,bz])
    }
  }
  // the corners map to the corners
  for (const [cx,cy] of [[0,0],[w,0],[0,h],[w,h]]) {
    const d=pointThrough(cx,cy,w,h,yaw,pitch,fov)
    const dir=direction(d.yaw,d.pitch)
    const p=project([dir.x,dir.y,dir.z])
    expect(p.x).toBeCloseTo(cx,3); expect(p.y).toBeCloseTo(cy,3)
  }
})
it('digs the block under the finger, not under the cross',()=>{
  const g=solo({id:'f',seed:1,name:'F',building:true,updated:0},{x:7.5,y:4,z:7.5})
  const chunk=new Chunk(0,0)
  chunk.ids.fill(B.stone,0,4*256)
  g.world.attach(chunk)
  g.tick(neutral())
  g.world.set(7,5,5,B.stone); g.world.set(9,5,5,B.stone)
  const eye=g.eye()
  const yaw=Math.atan2(9.5-eye.x,-(5.5-eye.z)),pitch=0
  g.tick({...neutral(),mine:true,point:{yaw,pitch}})
  expect(g.world.get(9,5,5)).toBe(0)
  expect(g.world.get(7,5,5)).toBe(B.stone)
  for (let i=0;i<6;i++) g.tick({...neutral(),mine:true})
  expect(g.world.get(7,5,5)).toBe(0)
})
