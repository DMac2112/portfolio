import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Input } from './input'

let input:Input, el:HTMLCanvasElement
const action=vi.fn()
function dispatch(target:EventTarget,type:string,fields:Record<string,unknown>) {
  const event=Object.assign(new Event(type,{cancelable:true}),fields)
  target.dispatchEvent(event)
  return event
}
beforeEach(()=>{
  vi.stubGlobal('window',new EventTarget())
  vi.stubGlobal('document',new EventTarget())
  el=Object.assign(new EventTarget(),{focus:vi.fn(),setPointerCapture:vi.fn(),clientHeight:500}) as unknown as HTMLCanvasElement
  input=new Input(el,action)
  input.play(true)
})
afterEach(()=>{ input.dispose(); action.mockClear(); vi.unstubAllGlobals() })

it('consumes game shortcuts before desktop handlers and releases them on pause',()=>{
  const desktop=vi.fn()
  window.addEventListener('keydown',desktop)
  for (const code of ['KeyE','F3','Escape']) expect(dispatch(window,'keydown',{code}).defaultPrevented).toBe(true)
  expect(action.mock.calls.flat()).toEqual(['inventory','debug','pause'])
  expect(desktop).not.toHaveBeenCalled()
  input.stop()
  dispatch(window,'keydown',{code:'Escape'})
  expect(desktop).toHaveBeenCalledOnce()
})
it('double W sprints until release and double jump toggles exactly once',()=>{
  input.press('KeyW',1)
  input.release('KeyW')
  input.press('KeyW',245)
  input.press('Space',300)
  input.release('Space')
  input.press('Space',450)
  expect(input.sample()).toMatchObject({forward:1,sprint:true,toggleFlight:true})
  input.release('KeyW')
  expect(input.sample()).toMatchObject({forward:0,sprint:false,toggleFlight:false})
})
it('separates taps, holds and look drags while the other thumb moves',()=>{
  const point={pointerId:1,button:0,pointerType:'touch',clientX:200,clientY:100}
  input.stick(.25,.5)
  dispatch(el,'pointerdown',point)
  dispatch(window,'pointerup',point)
  expect(input.sample()).toMatchObject({forward:.5,right:.25,mine:false,place:true})
  dispatch(el,'pointerdown',point)
  expect(input.sample(performance.now()+500)).toMatchObject({mine:true,place:false})
  dispatch(window,'pointerup',point)
  dispatch(el,'pointerdown',point)
  dispatch(el,'pointermove',{...point,clientX:250,clientY:120})
  dispatch(window,'pointerup',point)
  expect(input.sample()).toMatchObject({mine:false,place:false})
  expect(input.yaw).toBeGreaterThan(0)
  expect(input.pitch).toBeLessThan(0)
})
it('wraps nine slots, keeps quick clicks for one tick and clears on focus loss',()=>{
  input.press('Digit9')
  dispatch(el,'wheel',{deltaY:12})
  input.press('Mine')
  input.release('Mine')
  input.press('KeyQ')
  expect(input.sample()).toMatchObject({selected:0,mine:true,drop:true})
  expect(input.sample()).toMatchObject({mine:false,drop:false})
  dispatch(window,'blur',{})
  expect(action).toHaveBeenCalledWith('pause')
})
it('holds use with the right mouse button even without pointer lock',()=>{
  const point={pointerId:3,button:2,pointerType:'mouse',clientX:120,clientY:100}
  dispatch(el,'pointerdown',point)
  expect(input.sample(performance.now()+500)).toMatchObject({mine:false,place:true})
  dispatch(window,'pointerup',point)
  expect(input.sample()).toMatchObject({mine:false,place:false})
})
