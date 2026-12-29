import { neutral, type Controls } from './game'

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
    window.addEventListener('blur',()=>{ if (this.playing) action('pause') },{signal})
    document.addEventListener('pointerlockchange',()=>{
      const hadLock = this.locked
      this.locked = document.pointerLockElement===canvas
      if (hadLock && !this.locked && this.playing) action('pause')
      if (this.locked && !this.playing) document.exitPointerLock()
    },{signal})
    document.addEventListener('mousemove',e=>{
      if (this.playing && this.locked) this.look(e.movementX,e.movementY,.0024)
    },{signal})
    canvas.addEventListener('pointerdown',e=>{
      if (!this.playing) return
      e.preventDefault()
      if (e.button===1) { this.pulse.pick=true; return }
      if (this.locked) {
        this.press(e.button===0?'Mine':'Place')
      } else if (!this.drag) {
        canvas.setPointerCapture(e.pointerId)
        this.drag={id:e.pointerId,x:e.clientX,y:e.clientY,moved:false,start:performance.now(),
          button:e.pointerType==='touch' ? 2 : e.button,use:e.pointerType!=='touch' && e.button===2}
      }
    },{signal})
    canvas.addEventListener('pointermove',e=>{
      const d = this.drag
      if (!d || e.pointerId!==d.id || this.locked || this.down.has('Mine')) return
      const x=e.clientX-d.x, y=e.clientY-d.y
      if (!d.moved && Math.hypot(x,y)<6) return
      d.moved=true
      this.look(x,y,3.2/Math.max(320,canvas.clientHeight))
      d.x=e.clientX; d.y=e.clientY
    },{signal})
    const lift = (e:PointerEvent)=>{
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
      this.slot=(this.slot+9+Math.sign(e.deltaY))%9
    },{signal,passive:false})
  }

  play(touch:boolean) {
    this.canvas.focus({preventScroll:true})
    this.playing=true
    // Drag-look remains available on touch screens and in restricted frames.
    if (!touch && !this.locked && this.canvas.requestPointerLock) {
      try { void Promise.resolve(this.canvas.requestPointerLock()).catch(()=>{}) } catch { /* drag */ }
    }
  }
  stop() {
    this.playing=false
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
    if (this.drag && !this.drag.moved && now-this.drag.start>=320) this.down.add(this.drag.use?'Place':'Mine')
    const held = (...codes:string[])=>codes.some(k=>this.down.has(k))
    const result = {...this.pulse,
      forward:this.forward + +held('KeyW','ArrowUp') - +held('KeyS','ArrowDown'),
      right:this.right + +held('KeyD','ArrowRight') - +held('KeyA','ArrowLeft'),
      jump:this.pulse.jump || held('Space'), sneak:held('ShiftLeft','ShiftRight'),
      sprint:this.running || held('ControlLeft','ControlRight'),
      mine:this.pulse.mine || held('Mine'),place:this.pulse.place || held('Place'),
      selected:this.slot,yaw:this.yaw,pitch:this.pitch,
    }
    this.pulse=neutral()
    return result
  }
}
