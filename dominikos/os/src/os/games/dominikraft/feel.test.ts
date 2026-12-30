import { expect, it } from 'vitest'
import { CameraMotion, Playback, Stroke, pickupPosition } from './feel'
import { Hand, DIG_IMPACT_MS } from './render/hand'

it.each([60,120,144])('keeps constant velocity at %i Hz with 20 ms late replies',hz=>{
  const playback=new Playback(0)
  let next=1
  for (let frame=1;frame<=hz*2;frame++) {
    const time=frame/hz
    while (time>=next*.05+(next%2?.02:0)) playback.push(next++)
    const {old,v,t}=playback.advance(1/hz)
    expect(old+(v-old)*t).toBeCloseTo(Math.max(0,(time-.075)/.05),7)
  }
})
const still={grounded:true,flying:false,sprint:false,sneaking:false,bob:0,eye:{x:0,y:2,z:0}}
it('glides over a slab and eases into sprint and sneak',()=>{
  const cam=new CameraMotion()
  const slab={...still,eye:{...still.eye,y:2.5},sprint:true}
  const frame=(i:number)=>cam.sample(i<=5?still:slab,slab,Math.min(1,i/5),.01,i*10,false,true)
  expect(frame(1).eye.y).toBeCloseTo(2.06)
  for (let i=2;i<=9;i++) frame(i)
  expect(frame(10)).toMatchObject({eye:slab.eye,zoom:1.05})
  for (let i=11;i<=19;i++) frame(i)
  expect(frame(20).zoom).toBeCloseTo(1.1)
  const sneak={...still,sneaking:true,eye:{...still.eye,y:1.65}}
  const c=new CameraMotion()
  expect(c.sample(still,sneak,1,.1,100,false,true).eye.y).toBeCloseTo(1.825)
  expect(c.sample(sneak,sneak,1,.1,200,false,true).eye.y).toBeCloseTo(1.65)
})
it('suppresses sway with the switch or reduced motion and detects landing once',()=>{
  const walk={...still,bob:1,sprint:true}
  const cam=new CameraMotion()
  expect(cam.sample({...still,grounded:false},walk,1,.1,100,false,true).eye.y).toBeGreaterThan(2)
  expect(cam.sample(walk,walk,1,.1,200,false,false).eye.y).toBe(2)
  expect(cam.sample(walk,walk,1,.1,300,true,true)).toEqual({eye:still.eye,zoom:1})
  expect(cam.landingAt).toBe(100)
})
it('predicts a dig before the first tick and confirms sound on the impact frame',()=>{
  const stroke=new Stroke(), hand=new Hand()
  const draw=(now:number)=>hand.update({now,held:0,walking:0,reducedMotion:false,action:stroke.action,actionAt:stroke.actionAt})
  draw(0)
  const rest=hand.pose.x
  stroke.press('dig',false,7,7)
  draw(7)
  expect(hand.pose.x).toBeGreaterThan(rest)
  const sound=stroke.confirm('dig',50)
  expect(sound).toBe(DIG_IMPACT_MS)
  draw(sound)
  const hit=hand.pose.x
  draw(sound+20)
  expect(hand.pose.x).toBeGreaterThan(hit)
  stroke.press('dig',true,500,7)
  stroke.press('dig',true,700,7)
  expect(700-stroke.actionAt).toBe(55)
  stroke.press(null,false,701,1)
  expect(stroke.action).toBeNull()
})
it('moves a collected item to the player in 120 ms',()=>{
  const item={kind:'item' as const,id:1,x:1,y:0,z:-1,pitch:0,yaw:0,age:10}
  expect(pickupPosition(item,still.eye,0)).toEqual(item)
  expect(pickupPosition(item,still.eye,60).x).toBe(.5)
  expect(pickupPosition(item,still.eye,120)).toMatchObject({x:0,y:1.15,z:0})
})
