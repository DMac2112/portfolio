import { neutral, type Controls } from './game'
import { pointThrough } from './lens'

const SLOP=10, HOLD=250 // a finger past 10 px turns the view; held 250 ms digs
interface Finger { id:number; x0:number; y0:number; x:number; y:number; start:number; moved:boolean; holding:boolean }

export type Action = 'pause'|'inventory'|'debug'|'view'
export class Input {
  private down = new Set<string>()
  private lastW = -Infinity
  private lastJump = -Infinity
  private running = false
  private forward = 0
  private right = 0
  private pulse = neutral()
  private drag?: {id:number; x:number; y:number; moved:boolean; start:number; button:number; use:boolean}
  private controller = new AbortController()
  private captureTimer?: ReturnType<typeof setTimeout>
  private captureUntil = 0
  private captureBusy = false
  private wheelSum = 0
  private wheelLast = -Infinity
  private wheelEvent = -Infinity
  private wheelPeak = 0
  private wheelDecay = false
  private touchMode = false
  private refused = false
  private captured = false // the browser gave us the mouse once
  private touch?:Finger
  lookHint = false
  /** The held item is food or a bow: a held finger then eats or draws instead of digging. Session sets it each frame. */
  holdUse = false
  /** Field of view in degrees, set by the session each frame, so a finger can be turned into a direction. */
  fov = 70
  /** Client pixels of the finger that holds (digs, eats, draws); null when none does. */
  get finger():{x:number;y:number}|null {
    const t=this.touch
    return t && this.holding(t,performance.now()) ? {x:t.x,y:t.y} : null
  }
  private holding(t:Finger,now:number) {
    if (!t.holding && !t.moved && now-t.start>=HOLD) t.holding=true
    return t.holding
  }
  private rect() {
    const c=this.canvas as Partial<HTMLCanvasElement>
    if (typeof c.getBoundingClientRect==='function') return c.getBoundingClientRect()
    return {left:0,top:0,width:c.clientWidth??0,height:c.clientHeight??0}
  }
  private through(t:{x:number;y:number}) {
    const r=this.rect()
    return pointThrough(t.x-r.left,t.y-r.top,r.width,r.height,this.yaw,this.pitch,this.fov)
  }
  get priming() {
    const t=this.touch
    if (t) return !t.moved && !this.holding(t,performance.now())
    return !!this.drag && this.drag.button===2 && !this.drag.moved && !this.down.has('Mine')
  }
  get intent():'dig'|'place'|null {
    if (this.touch && !this.touch.moved) return this.holdUse?'place':'dig'
    if (this.down.has('Mine') || this.pulse.mine || this.priming) return 'dig'
    if (this.down.has('Place') || this.pulse.place) return 'place'
    return null
  }
  yaw = 0
  pitch = 0
  slot = 0
  invert = false
  playing = false
  locked = false

  constructor(private canvas:HTMLCanvasElement,private action:(a:Action)=>void) {
    const {signal} = this.controller
    const key = (e:KeyboardEvent)=>{
      if (!this.playing) return
      e.stopImmediatePropagation()
      e.preventDefault()
      if (e.type==='keyup') this.release(e.code)
      else if (!e.repeat) this.press(e.code)
    }
    window.addEventListener('keydown',key,{signal,capture:true})
    window.addEventListener('keyup',key,{signal,capture:true})
    window.addEventListener('blur',()=>{ this.letGo(); if (this.playing) action('pause') },{signal})
    document.addEventListener('visibilitychange',()=>{ if (document.hidden || document.visibilityState==='hidden') this.letGo() },{signal})
    document.addEventListener('pointerlockchange',()=>{
      const hadLock = this.locked
      this.locked = document.pointerLockElement===canvas
      if (this.locked) { this.captured=true; this.lookHint=this.refused=false; this.drag=undefined; clearTimeout(this.captureTimer) }
      if (hadLock && !this.locked && this.playing) action('pause')
      if (this.locked && !this.playing) document.exitPointerLock()
    },{signal})
    document.addEventListener('mousemove',e=>{
      if (this.playing && this.locked) this.look(e.movementX,e.movementY,.0024)
    },{signal})
    canvas.addEventListener('pointerdown',e=>{
      if (!this.playing) return
      e.preventDefault()
      if (e.pointerType!=='touch' && !this.locked && !this.touchMode && typeof this.canvas.requestPointerLock==='function') {
        this.captureUntil=performance.now()+2000; this.capture()
        // This click only catches the mouse, unless the browser never lets go of it: then it digs and drags.
        if (!this.refused) return
      }
      if (e.pointerType==='touch') {
        // One finger on the canvas at a time; fingers on buttons are other elements.
        if (!this.touch) {
          this.touch={id:e.pointerId,x0:e.clientX,y0:e.clientY,x:e.clientX,y:e.clientY,start:performance.now(),moved:false,holding:false}
          try { canvas.setPointerCapture(e.pointerId) } catch { /* the finger is already gone */ }
        }
        return
      }
      if (e.button===1) { this.pulse.pick=true; return }
      if (this.locked) {
        this.press(e.button===0?'Mine':'Place')
      } else if (!this.drag) {
        this.drag={id:e.pointerId,x:e.clientX,y:e.clientY,moved:false,start:performance.now(),
          button:e.pointerType==='touch' ? 2 : e.button,use:e.pointerType!=='touch' && e.button===2}
        try { canvas.setPointerCapture(e.pointerId) } catch { /* the browser is still deciding about the mouse */ }
      }
    },{signal})
    canvas.addEventListener('pointermove',e=>{
      const t=this.touch
      if (e.pointerType==='touch') {
        if (!t || e.pointerId!==t.id) return
        const holding=this.holding(t,performance.now())
        if (!holding && !t.moved) {
          if (Math.hypot(e.clientX-t.x0,e.clientY-t.y0)<=SLOP) { t.x=e.clientX; t.y=e.clientY; return }
          t.moved=true
          this.look(e.clientX-t.x0,e.clientY-t.y0,3.2/Math.max(320,canvas.clientHeight))
        } else this.look(e.clientX-t.x,e.clientY-t.y,3.2/Math.max(320,canvas.clientHeight))
        t.x=e.clientX; t.y=e.clientY
        return
      }
      const d = this.drag
      if (!d || e.pointerId!==d.id || this.locked || this.down.has('Mine')) return
      const x=e.clientX-d.x, y=e.clientY-d.y
      if (!d.moved && Math.hypot(x,y)<6) return
      d.moved=true
      this.look(x,y,3.2/Math.max(320,canvas.clientHeight))
      d.x=e.clientX; d.y=e.clientY
    },{signal})
    const lift = (e:PointerEvent)=>{
      if (e.pointerType==='touch') {
        const t=this.touch
        if (t && t.id===e.pointerId) {
          if (e.type==='pointerup' && !t.moved && !this.holding(t,performance.now())) {
            this.pulse.place=true
            this.pulse.point=this.through({x:e.clientX ?? t.x,y:e.clientY ?? t.y})
          }
          this.touch=undefined
        }
        return
      }
      if (this.drag?.id===e.pointerId) {
        if (e.type==='pointerup' && !this.drag.moved && !this.down.has('Mine') && !this.down.has('Place')) {
          if (this.drag.button===0) this.pulse.mine=true
          else this.pulse.place=true
        }
        if (this.drag.use) this.release('Place')
        this.drag=undefined
        this.release('Mine')
      } else if (e.pointerType!=='touch') this.release(e.button===0?'Mine':'Place')
    }
    window.addEventListener('pointerup',lift,{signal})
    window.addEventListener('pointercancel',lift,{signal})
    canvas.addEventListener('wheel',e=>{
      if (!this.playing) return
      e.preventDefault()
      e.stopPropagation()
      const now=performance.now()
      if ((e.deltaMode ?? 0)!==0) {
        if (e.deltaY) this.slot=(this.slot+9+Math.sign(e.deltaY))%9
        return
      }
      if (now-this.wheelEvent>180) { this.wheelSum=0; this.wheelPeak=0; this.wheelDecay=false }
      this.wheelEvent=now
      const magnitude=Math.abs(e.deltaY)
      if (this.wheelPeak>=20 && magnitude<this.wheelPeak*.7) this.wheelDecay=true
      this.wheelPeak=Math.max(this.wheelPeak,magnitude)
      if (this.wheelDecay) return
      this.wheelSum+=e.deltaY
      if (Math.abs(this.wheelSum)>=50 && now-this.wheelLast>=70) {
        this.slot=(this.slot+9+Math.sign(this.wheelSum))%9
        this.wheelSum=0; this.wheelLast=now
      }
    },{signal,passive:false})
  }

  play(touch:boolean) {
    this.canvas.focus({preventScroll:true})
    this.playing=true
    this.touchMode=touch
    this.lookHint=false
    if (!touch && !this.locked && typeof this.canvas.requestPointerLock==='function') {
      this.captureUntil=performance.now()+2000
      this.capture()
    }
  }
  private capture() {
    if (!this.playing || this.locked || this.captureBusy) return
    if (performance.now()>=this.captureUntil) { this.lookHint=!this.refused; this.refused=true; return }
    this.captureBusy=true
    const retry=()=>{
      this.captureBusy=false
      if (!this.playing || this.locked) return
      this.captureTimer=setTimeout(()=>this.capture(),100)
    }
    // A SecurityError means never, except after Esc: then Chrome only refuses for 1.25 seconds.
    const failed=(error:unknown)=>{
      if (!this.captured && error instanceof Error && error.name==='SecurityError') {
        this.captureBusy=false; this.touchMode=true; this.lookHint=false
      } else retry()
    }
    const fallback=()=>{
      try { Promise.resolve(this.canvas.requestPointerLock()).then(retry,failed) } catch (error) { failed(error) }
    }
    try {
      const request=this.canvas.requestPointerLock({unadjustedMovement:true})
      Promise.resolve(request).then(retry,(error:unknown)=>{
        if (error instanceof Error && error.name==='SecurityError') failed(error)
        else fallback()
      })
    } catch (error) {
      if (error instanceof Error && error.name==='SecurityError') failed(error)
      else fallback()
    }
  }

  /** Nothing stays held: used when the page loses focus or goes to the background. */
  private letGo() {
    this.touch=undefined
    this.drag=undefined
    this.down.clear()
    this.running=false
  }
  stop() {
    this.playing=false
    this.touch=undefined
    clearTimeout(this.captureTimer)
    this.lookHint=false
    this.down.clear()
    this.pulse=neutral()
    this.drag=undefined
    this.lastJump=this.lastW=-Infinity
    this.running=false
    this.stick(0,0)
    if (document.pointerLockElement===this.canvas) document.exitPointerLock()
  }
  dispose() { this.stop(); this.controller.abort() }
  private look(x:number,y:number,speed:number) {
    if (Math.abs(x)>500 || Math.abs(y)>500) return
    this.yaw+=x*speed
    this.pitch=Math.max(-1.569,Math.min(1.569,this.pitch+y*speed*(this.invert?1:-1)))
  }
  stick(right:number,forward:number) { this.right=right; this.forward=forward }
  equip(id:number) { this.pulse.equip=id }
  press(code:string,now=performance.now()) {
    this.down.add(code)
    switch (code) {
      case 'KeyW': this.running=now-this.lastW<300; this.lastW=now; break
      case 'Space':
        this.pulse.jump=true
        if (now-this.lastJump<300) { this.pulse.toggleFlight=true; this.lastJump=-Infinity }
        else this.lastJump=now
        break
      case 'Escape': this.action('pause'); break
      case 'KeyE': this.action('inventory'); break
      case 'KeyQ': this.pulse.drop=true; break
      case 'F3': this.action('debug'); break
      case 'F5': this.action('view'); break
      case 'Mine': this.pulse.mine=true; break
      case 'Place': this.pulse.place=true; break
      default: if (/^Digit[1-9]$/.test(code)) this.slot=Number(code[5])-1
    }
  }
  release(code:string) {
    this.down.delete(code)
    if (code==='KeyW') this.running=false
  }
  sample(now=performance.now()):Controls {
    if (this.drag && !this.drag.moved && now-this.drag.start>=220) this.down.add(this.drag.use?'Place':'Mine')
    const t=this.touch
    const fingerHolds=!!t && this.holding(t,now)
    const held = (...codes:string[])=>codes.some(k=>this.down.has(k))
    const result = {...this.pulse,
      forward:this.forward + +held('KeyW','ArrowUp') - +held('KeyS','ArrowDown'),
      right:this.right + +held('KeyD','ArrowRight') - +held('KeyA','ArrowLeft'),
      jump:this.pulse.jump || held('Space'), sneak:held('ShiftLeft','ShiftRight'),
      sprint:this.running || held('ControlLeft','ControlRight'),
      mine:this.pulse.mine || held('Mine') || fingerHolds && !this.holdUse,
      place:this.pulse.place || held('Place') || fingerHolds && this.holdUse,
      selected:this.slot,yaw:this.yaw,pitch:this.pitch,
    }
    if (fingerHolds) result.point=this.through(t)
    else if (!result.point) delete result.point
    this.pulse=neutral()
    return result
  }
}
