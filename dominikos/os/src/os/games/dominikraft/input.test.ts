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
  dispatch(el,'wheel',{deltaY:50})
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

it('shows immediate intent and starts touch digging at 220ms',()=>{
  const point={pointerId:1,button:0,pointerType:'touch',clientX:200,clientY:100}
  const now=performance.now()
  dispatch(el,'pointerdown',point)
  expect(input.intent).toBe('dig')
  expect(input.priming).toBe(true)
  expect(input.sample(now+219).mine).toBe(false)
  expect(input.sample(now+221).mine).toBe(true)
  expect(input.priming).toBe(false)
  dispatch(window,'pointerup',point)
})
it('accumulates trackpad movement and throttles wheel changes',()=>{
  let now=0
  const clock=vi.spyOn(performance,'now').mockImplementation(()=>now)
  dispatch(el,'wheel',{deltaY:25}); dispatch(el,'wheel',{deltaY:25})
  expect(input.slot).toBe(1)
  dispatch(el,'wheel',{deltaY:50})
  expect(input.slot).toBe(1)
  now=71
  dispatch(el,'wheel',{deltaY:50})
  expect(input.slot).toBe(2)
  clock.mockRestore()
})

it('ignores a decaying flick and accepts individual line notches',()=>{
  let now=0
  const clock=vi.spyOn(performance,'now').mockImplementation(()=>now)
  for(let i=0;i<40;i++) { dispatch(el,'wheel',{deltaY:60*Math.exp(-i/8)}); now+=10 }
  expect(input.slot).toBe(1)
  dispatch(el,'wheel',{deltaY:1,deltaMode:1})
  dispatch(el,'wheel',{deltaY:1,deltaMode:1})
  expect(input.slot).toBe(3)
  clock.mockRestore()
})
it('falls back to drag when pointer lock is forbidden',()=>{
  input.stop()
  Object.assign(el,{requestPointerLock:()=>{throw new DOMException('restricted','SecurityError')}})
  input.play(false)
  const point={pointerId:1,button:0,pointerType:'mouse',clientX:100,clientY:100}
  dispatch(el,'pointerdown',point)
  dispatch(el,'pointermove',{...point,clientX:150})
  expect(input.yaw).toBeGreaterThan(0)
})
it('keeps asking when Chrome refuses the mouse right after Esc',async()=>{
  vi.useFakeTimers()
  let now=0, freeAt=0
  const clock=vi.spyOn(performance,'now').mockImplementation(()=>now)
  const lock=(on:boolean)=>{ Object.assign(document,{pointerLockElement:on ? el : null}); document.dispatchEvent(new Event('pointerlockchange')) }
  Object.assign(el,{requestPointerLock:()=>{
    if (now<freeAt) return Promise.reject(new DOMException('too soon','SecurityError'))
    lock(true)
    return Promise.resolve()
  }})
  input.stop(); input.play(false)
  expect(input.locked).toBe(true)
  freeAt=1250
  lock(false)
  input.stop(); input.play(false)
  for (let i=0;i<14;i++) { await vi.advanceTimersByTimeAsync(100); now+=100 }
  await vi.advanceTimersByTimeAsync(100)
  expect(input.locked).toBe(true)
  lock(false)
  clock.mockRestore(); vi.useRealTimers()
})
it('retries capture and shows a hint after two seconds',async()=>{
  vi.useFakeTimers()
  let now=0
  const clock=vi.spyOn(performance,'now').mockImplementation(()=>now)
  const request=vi.fn(()=>Promise.reject(new Error('denied')))
  Object.assign(el,{requestPointerLock:request})
  input.stop(); input.play(false)
  for(let i=0;i<21;i++) {
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
    now+=100; vi.advanceTimersByTime(100)
  }
  await Promise.resolve(); await Promise.resolve()
  expect(request.mock.calls.length).toBeGreaterThan(2)
  expect(input.lookHint).toBe(true)
  clock.mockRestore(); vi.useRealTimers()
})
it('captures after temporary refusal and falls back from raw input',async()=>{
  vi.useFakeTimers()
  let now=0
  const clock=vi.spyOn(performance,'now').mockImplementation(()=>now)
  const request=vi.fn((options?:PointerLockOptions)=>{
    if (options) return Promise.reject(new Error('raw unavailable'))
    if (now<1300) return Promise.reject(new Error('not ready'))
    Object.assign(document,{pointerLockElement:el})
    document.dispatchEvent(new Event('pointerlockchange'))
    return Promise.resolve()
  })
  Object.assign(el,{requestPointerLock:request})
  input.stop(); input.play(false)
  for(let i=0;i<16 && !input.locked;i++) {
    for(let j=0;j<5;j++) await Promise.resolve()
    now+=100; vi.advanceTimersByTime(100)
  }
  expect(input.locked).toBe(true)
  expect(input.lookHint).toBe(false)
  expect(request.mock.calls.some(call=>!call[0])).toBe(true)
  Object.assign(document,{pointerLockElement:null})
  clock.mockRestore(); vi.useRealTimers()
})
it('uses the next mouse click to retry after capture times out',async()=>{
  vi.useFakeTimers()
  let now=0
  const clock=vi.spyOn(performance,'now').mockImplementation(()=>now)
  const request=vi.fn(()=>Promise.reject(new Error('denied')))
  Object.assign(el,{requestPointerLock:request})
  input.stop(); input.play(false)
  for(let i=0;i<22;i++) {
    for(let j=0;j<5;j++) await Promise.resolve()
    now+=100; vi.advanceTimersByTime(100)
  }
  expect(input.lookHint).toBe(true)
  const calls=request.mock.calls.length
  dispatch(el,'pointerdown',{pointerId:1,button:0,pointerType:'mouse',clientX:0,clientY:0})
  expect(request.mock.calls.length).toBeGreaterThan(calls)
  expect(input.sample().mine).toBe(false)
  clock.mockRestore(); vi.useRealTimers()
})
