import { createMusic } from './art/music'
import type { Action as BagAction } from './core/inventory'
import { BLOCKS } from './core/blocks'
import { play, stopAllSounds } from './art/sounds'
import { STEP, type Info, type View } from './game'
import { Input, type Action } from './input'
import { Pool, type Result } from './pool'
import { Renderer } from './render'

export interface Options { distance:number; angle:number; invert:boolean; sound:boolean; music:boolean }
export const preview:Info = {id:'',name:'',seed:2112,building:true,updated:0}
export type Hud = Pick<View,'slots'|'counts'|'selected'|'flying'|'status'|'bag'|'swap'|'notice'|'camera'|'milestones'>
export type Event = Action|'bag'|'swap'|'dead'|'ready'|'finished'|'saved'|'failed'|'error'|'busy'|'moved'

export class Session {
  readonly input: Input
  private music=createMusic()
  private renderer: Renderer
  private pool: Pool
  private view?: View
  private previous?: View
  private time = 0
  private elapsed = 0
  private transition = 0
  private swing = 0
  private autosave?: number
  private pending = 0
  private picking = false
  private lastHud = ''
  private lastDebug = 0
  private rainSound = 0
  private frames = 0
  private reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  debug = false
  audible = false
  constructor(canvas:HTMLCanvasElement,private info:Info,resume:boolean,private options:Options,
              private event:(e:Event)=>void,private hud:(h:Hud)=>void,private stats:(s:string)=>void,takeover=false) {
    this.renderer = new Renderer(canvas)
    this.input = new Input(canvas,event)
    this.input.invert = options.invert
    this.pool = new Pool(info,resume,this.radius,r=>{
      try { this.receive(r) } catch { event('error') }
    },takeover)
    if (info.id) {
      this.autosave=window.setInterval(this.save,10000)
      window.addEventListener('pagehide',this.save)
      document.addEventListener('visibilitychange',this.visibility)
    }
  }

  private get radius() { return this.info.id ? this.options.distance : Math.min(5,this.options.distance) }
  private receive(r:Result) {
    switch (r.type) {
      case 'mesh': this.renderer.setChunk(r.cx,r.cz,r.mesh); break
      case 'remove': this.renderer.removeChunk(r.cx,r.cz); break
      case 'effect': {
        const {id,kind,at} = r.effect
        if (at) this.renderer.burst(at,id,kind==='eat')
        if (['eat','break','place','dig','door','bow','hit'].includes(kind)) this.swing=.001
        if (this.audible && this.options.sound) {
          const material=BLOCKS[id]?.sound
          play(kind,material==='cloth'?'wool':material==='gravel'?'earth':material,r.effect.volume??(kind==='step'?.22:.5))
        }
        break
      }
      case 'ready':
        this.input.yaw=r.yaw
        this.input.pitch=r.pitch
        this.input.slot=r.view.selected
        this.previous=this.view=r.view
        this.updateHud()
        if (this.info.id) { this.event(r.view.status?.death?'dead':'ready'); this.save() }
        break
      case 'refresh':
      case 'view':
        if (r.type==='view') this.pending--
        if (r.view.status?.death && !this.view?.status?.death) this.event('dead')
        else if (r.view.swap && !this.view?.swap) this.event('swap')
        else if (r.view.bag && !this.view?.bag) this.event('bag')
        else if ((!r.view.bag && this.view?.bag || !r.view.swap && this.view?.swap) && !this.input.playing) this.event('pause')
        this.previous=this.view
        this.view=r.view
        if (this.picking && !this.pending) {
          this.input.slot=r.view.selected
          this.picking=false
        }
        this.transition=0
        this.updateHud()
        break
      case 'finished': case 'busy': case 'moved': this.finished=true; this.event(r.type); break
      case 'failed': case 'saved': case 'error': this.event(r.type); break
    }
  }
  private updateHud() {
    if (!this.view || !this.info.id) return
    const {slots,counts,flying,status,bag,swap,notice,camera,milestones}=this.view
    const selected=this.input.slot
    const key=[...slots,...counts,selected,+flying,notice,camera,milestones?.length??0].join(',')+(status?JSON.stringify(status):'')+(bag?JSON.stringify(bag):'')+(swap?JSON.stringify(swap):'')
    if (key===this.lastHud) return
    this.lastHud=key
    this.hud({slots,counts,selected,flying,status,bag,swap,notice,camera,milestones})
  }
  command(action:BagAction) { this.pool.send({type:'bag',action}) }
  swapCommand(action:'trade'|'close',index?:number) { this.pool.send({type:'swap',action,index}) }
  toggleView() { this.pool.send({type:'camera'}) }
  musicFor(playing:boolean) {
    if (playing && this.info.id && this.options.music && this.audible) {
      if (!this.music.isPlaying()) this.music.start(.15)
    } else if (this.music.isPlaying()) this.music.stop(.25)
  }
  configure(options:Options,audible:boolean) {
    this.audible=audible
    this.input.invert=options.invert
    if (!audible || !options.sound) stopAllSounds()
    const old=this.radius
    this.options=options
    this.musicFor(this.input.playing)
    if (this.radius!==old) this.pool.send({type:'radius',distance:this.radius})
  }
  active(active:boolean) {
    this.pool.send({type:'active',active})
    if (!active) {
      this.input.stop()
      stopAllSounds()
      if (this.info.id && this.view) this.save()
    }
  }
  private finished = false
  discard() { this.finished=true }
  finish() { this.pool.send({type:'finish'}) }
  private visibility = () => { if (document.hidden) this.save() }
  save = () => this.pool.send({type:'save'})
  dispose() {
    window.clearInterval(this.autosave)
    window.removeEventListener('pagehide',this.save)
    document.removeEventListener('visibilitychange',this.visibility)
    this.music.stop(.1)
    this.input.dispose()
    this.pool.dispose(!this.finished && !!this.info.id && !!this.view)
    this.renderer.dispose()
    stopAllSounds()
  }

  draw(dt:number) {
    const v=this.view, old=this.previous, input=this.input
    if (!v || !old) return
    const title=!this.info.id
    if ((title && !this.reduced) || input.playing || v.bag || v.swap) this.time+=dt
    if (input.playing || v.bag || v.swap) {
      this.elapsed+=dt
      while (this.elapsed>=STEP) {
        this.elapsed-=STEP
        if (this.pending>=3 || this.picking) continue
        const controls=input.sample()
        this.picking=controls.pick
        if (((controls.place && !v.charge) || controls.mine) && !this.swing) this.swing=.001
        this.pool.send({type:'tick',controls})
        this.pending++
      }
    }
    this.transition=Math.min(1,this.transition+dt/STEP)
    const mix=(a:number,b:number)=>a+(b-a)*this.transition
    const eye={x:mix(old.eye.x,v.eye.x),y:mix(old.eye.y,v.eye.y)+(title ? 10 : 0),z:mix(old.eye.z,v.eye.z)}
    if (this.swing>0) this.swing+=dt*4.5
    if (this.swing>=1) this.swing=0
    const mode=title?0:v.camera
    const yaw=title ? .7+this.time*.032 : input.yaw
    const pitch=title ? -.31 : input.pitch+(this.reduced?0:Math.sin((v.status?.hurt??0)*Math.PI/10)*.065)
    let cameraPos=eye, cameraYaw=yaw, cameraPitch=pitch, tight=false
    if (mode) {
      const dist=old.camera===v.camera?mix(old.cameraDist,v.cameraDist):v.cameraDist
      const sign=mode===1?-1:1
      tight=dist<.9 // a wall right behind: no looking into the own head
      const cosP=Math.cos(pitch), fx=Math.sin(yaw)*cosP, fy=Math.sin(pitch), fz=-Math.cos(yaw)*cosP
      cameraPos={x:eye.x+fx*sign*dist,y:eye.y+fy*sign*dist,z:eye.z+fz*sign*dist}
      if (mode===2) { cameraYaw=yaw+Math.PI; cameraPitch=-pitch }
    }
    const holding=v.slots[input.slot]>0
    const playerBody=!title && !tight && v.playerBody?{...v.playerBody,swing:this.swing,holding}:undefined
    const previousPlayerBody=!title && old.playerBody?{...old.playerBody,swing:this.swing,holding}:undefined
    const weather=!title && v.weather ? {...v.weather, flash: this.reduced ? 0 : v.weather.flash} : undefined
    if (weather && weather.kind==='rain' && weather.strength>.05 && (input.playing || v.bag) && this.audible && this.options.sound) {
      this.rainSound-=dt
      if (this.rainSound<=0) {
        play('rain', weather.indoors ? 'indoors' : 'outdoors', weather.strength * (weather.indoors ? .16 : .38))
        this.rainSound=.82
      }
    } else this.rainSound=0
    this.renderer.draw({
      eye,yaw,pitch,camera:mode,cameraPos,cameraYaw,cameraPitch,playerBody,previousPlayerBody,weather,
      creatures:v.creatures,previousCreatures:old.creatures,mix:this.transition,
      sprites:v.sprites,reduced:this.reduced,charge:this.reduced?0:v.charge,
      fov:title ? 68 : this.options.angle*(v.sprint?1.1:1),distance:this.radius,
      time:this.time,day:title ? .115 : v.day,underwater:!title && (mode?v.cameraUnderwater:v.underwater),
      hit:title ? null : v.hit,target:v.target,meta:v.meta,cracks:v.cracks,
      held:title ? -1 : v.slots[input.slot],swing:this.swing,bob:mix(old.bob,v.bob),
    })
    if (this.debug) {
      this.frames++
      this.lastDebug+=dt
      if (this.lastDebug>=.4) {
        this.stats(Math.round(this.frames/this.lastDebug)+' fps   '+[eye.x,eye.y,eye.z].map(a=>a.toFixed(1)).join('  ')+
          '   '+Math.floor(v.day*24+6)%24+' h   Seed '+this.info.seed)
        this.frames=this.lastDebug=0
      }
    }
  }
}
