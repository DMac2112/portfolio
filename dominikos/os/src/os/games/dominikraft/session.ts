import { guest, type Who } from './people'
import { createMusic } from './art/music'
import type { Action as BagAction } from './core/inventory'
import { BLOCKS } from './core/blocks'
import { play, stopAllSounds } from './art/sounds'
import { STEP, type Info, type View } from './game'
import { Input, type Action } from './input'
import { Pool, type Result } from './pool'
import { Hand } from './render/hand'
import { I, ITEMS } from './core/items'
import type { Sprite } from './entities'
import { CameraMotion, Playback, Stroke, pickupPosition } from './feel'
import { Renderer } from './render'
import type { MapFrame } from './render/maps'
import { MAP_SIZE } from './core/maps'
import { clockFrame, compassFrame, dials, wantsDial } from './render/dial'

import type { Happening, Line } from './net/line'
export type { Happening, Line } from './net/line'

type Send=(bytes:Uint8Array)=>void
type Happen=(h:Happening)=>void

export interface Options { distance:number; angle:number; sway:boolean; invert:boolean; sound:boolean; music:boolean }
export const preview:Info = {id:'',name:'',seed:2112,building:true,updated:0}
export type Event = Action|'bag'|'swap'|'dead'|'ready'|'finished'|'saved'|'failed'|'error'|'busy'|'moved'
export type Hud = Pick<View,'slots'|'counts'|'selected'|'flying'|'status'|'bag'|'swap'|'notice'|'camera'|'milestones'|'riding'> & {lookHint?:boolean; finger?:{x:number;y:number;progress:number}}

export class Session {
  readonly input: Input
  private music=createMusic()
  private renderer: Renderer
  private pool: Pool
  private view?: View
  private playback?: Playback<View>
  private cameraMotion=new CameraMotion()
  private hand=new Hand()
  private stroke=new Stroke()
  private contacts:{at:number; sound:()=>void}[]=[]
  private pickups:{at:number; item:Sprite}[]=[]
  private time = 0
  private elapsed = 0
  private swing = 0
  private autosave?: number
  private pending = 0
  private picking = false
  private lastHud = ''
  private dialed = false
  private base?:Hud
  private lastFinger = ''
  private lastDebug = 0
  private rainSound = 0
  /** The pixels of the map in the hand, as last sent by the game. */
  private mapPixels?: { n: number; version: number; px: Uint8Array }
  private frames = 0
  private reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  debug = false
  audible = false
  private serial=0
  private current?:{line:number;send:Send;happen:Happen;closing:boolean}
  static join(canvas:HTMLCanvasElement,options:Options,who:Who|string,send:Send,happen:Happen,
              event:(e:Event)=>void,hud:(h:Hud)=>void,stats:(s:string)=>void) {
    if (!__TOGETHER__) throw new Error('Not in this build')
    const visitor=typeof who==='string'?{id:'friend',name:who}:who
    const session=new Session(canvas,preview,false,options,event,hud,stats,false,visitor,undefined,true)
    return {session,line:session.bind(send,happen)}
  }
  together(send:Send,happen:Happen):Line {
    if (!__TOGETHER__ || this.visiting || this.finished || !this.info.id || this.current && !this.current.closing)
      throw new Error('Cannot open a line')
    const line=this.bind(send,happen)
    this.pool.send({type:'together',line:this.serial})
    return line
  }
  private bind(send:Send,happen:Happen):Line {
    const line=++this.serial
    const current=this.current={line,send,happen,closing:false as boolean}
    const live=()=>this.current===current && !current.closing
    const close=(type:'cut'|'bye'|'remove')=>{
      if (!live() || type==='remove' && this.visiting) return
      current.closing=true
      this.pool.send({type,line})
    }
    return {
      receive:bytes=>{ if (live()) this.pool.send({type:'receive',line,bytes}) },
      ready:ready=>{ if (live()) this.pool.send({type:'carrier',line,ready}) },
      cut:()=>close('cut'),bye:()=>close('bye'),remove:()=>close('remove'),
    }
  }

  constructor(canvas:HTMLCanvasElement,private info:Info,resume:boolean,private options:Options,
              private event:(e:Event)=>void,private hud:(h:Hud)=>void,private stats:(s:string)=>void,takeover=false,who:Who=guest,from?:string,private visiting=false) {
    this.renderer = new Renderer(canvas)
    this.input = new Input(canvas,event)
    this.input.invert = options.invert
    this.pool = new Pool(visiting?undefined:info,resume,this.radius,r=>{
      try { this.receive(r) } catch { event('error') }
    },takeover,who,from)
    if (!visiting && info.id) {
      this.autosave=window.setInterval(this.save,10000)
      window.addEventListener('pagehide',this.save)
      document.addEventListener('visibilitychange',this.visibility)
    } else if (visiting) document.addEventListener('visibilitychange',this.visibility)
  }

  /** The world on the screen: the own one, or the friend's while visiting. */
  get place() { return this.info }
  private get radius() { return this.visiting || this.info.id ? this.options.distance : Math.min(5,this.options.distance) }
  private receive(r:Result) {
    if (__TOGETHER__) {
      if (r.type==='generate') { this.info=r.info; return }
      if (r.type==='send' || r.type==='happen') {
        const c=this.current
        if (!c || c.line!==r.line) return
        if (r.type==='send') {
          try { c.send(r.bytes) } catch { this.pool.send({type:'cut',line:c.line}) }
        } else {
          if (r.h.type==='left' || r.h.type==='refused') this.current=undefined
          c.happen(r.h)
        }
        return
      }
    }
    switch (r.type) {
      case 'mesh': this.renderer.setChunk(r.cx,r.cz,r.mesh); break
      case 'remove': this.renderer.removeChunk(r.cx,r.cz); break
      case 'effect': {
        const {id,kind,at} = r.effect
        if (kind==='note') { if (this.audible && this.options.sound) play('note',String(id),r.effect.volume??.6); break }
        if (kind==='love') { if (at && !this.reduced) this.renderer.love(at); break }
        if (at) this.renderer.burst(at,id,kind==='eat' || kind==='splash')
        const now=this.time*1000
        // Hidden or paused nothing is drawn, so nothing would ever be taken off these two lists.
        if (r.effect.pickup && !this.reduced && this.pickups.length<64) this.pickups.push({at:now,item:r.effect.pickup})
        if (kind==='slash') {
          this.stroke.confirm('hit',now)
          this.swing=.001
          break
        }
        let contact=now
        if (kind==='dig' || kind==='break') contact=this.stroke.confirm('dig',now)
        if (kind==='eat' && id) this.stroke.confirm('eat',now)
        if (kind==='place' || kind==='door' || kind==='bow' && id) this.stroke.confirm('place',now)
        if (['eat','break','place','dig','door','bow'].includes(kind)) this.swing=.001
        if (this.audible && this.options.sound) {
          const material=BLOCKS[id>=256?ITEMS[id]?.block??0:id]?.sound
          const sound=()=>play(kind,material==='cloth'?'wool':material==='gravel'?'earth':material,r.effect.volume??(kind==='step'?.22:.5))
          if (contact>now && !this.reduced && this.contacts.length<64) this.contacts.push({at:contact,sound})
          else sound()
        }
        break
      }
      case 'ready':
        this.input.yaw=r.yaw
        this.input.pitch=r.pitch
        this.input.slot=r.view.selected
        this.mapPixels=undefined
        this.keepMap(r.view)
        this.view=r.view
        this.playback=new Playback(r.view)
        this.updateHud()
        if (this.info.id) { this.event(r.view.status?.death?'dead':'ready'); this.save() }
        break
      case 'refresh':
      case 'view':
        if (r.type==='view') this.pending-=r.answered??1
        if (r.view.status?.death && !this.view?.status?.death) this.event('dead')
        else if (r.view.swap && !this.view?.swap) this.event('swap')
        else if (r.view.bag && !this.view?.bag) this.event('bag')
        else if ((!r.view.bag && this.view?.bag || !r.view.swap && this.view?.swap) && !this.input.playing) this.event('pause')
        this.keepMap(r.view)
        if (r.type==='view') this.playback?.push(r.view)
        else this.playback?.replace(r.view)
        this.view=r.view
        if (this.picking && !this.pending) {
          this.input.slot=r.view.selected
          this.picking=false
        }
        this.updateHud()
        break
      case 'finished': case 'busy': case 'moved': this.finished=true; this.settle(false); this.making.forEach(d=>d(false)); this.event(r.type); break
      case 'saved': this.settle(true,r.tags); this.event(r.type); break
      case 'failed': this.settle(false,r.tags); this.making.forEach(d=>d(false)); this.event(r.type); break
      case 'error': this.settle(false); this.making.forEach(d=>d(false)); this.event(r.type); break
      case 'opened': this.making.forEach(d=>d(true)); break
    }
  }

  private keepMap(v:View) {
    const m=v.map
    if (m?.pixels) this.mapPixels={n:m.n,version:m.version,px:m.pixels}
  }
  /** The map in the hand with an arrow for each person on it, or nothing while the pixels are not here yet. */
  private mapFrame(v:View,eye:{x:number;z:number},yaw:number):MapFrame|undefined {
    const m=v.map, p=this.mapPixels
    if (!m || !p || p.n!==m.n) return undefined
    const marks:MapFrame['marks']=[]
    const mark=(x:number,z:number,turn:number,you:boolean)=>{
      const mx=x-m.ox, mz=z-m.oz
      if (mx>=0 && mz>=0 && mx<MAP_SIZE && mz<MAP_SIZE) marks.push({x:mx,z:mz,yaw:turn,you})
    }
    for (const q of v.others) mark(q.body.x,q.body.z,q.body.yaw,false)
    mark(eye.x,eye.z,yaw,true)
    return {n:p.n,version:p.version,pixels:p.px,marks}
  }
  private updateHud() {
    if (!this.view || !this.info.id) return
    this.dialed=wantsDial(this.view)
    const {slots,counts,flying,status,bag,swap,notice,camera,milestones,riding}=this.view
    const selected=this.input.slot, lookHint=this.input.lookHint
    const key=[...slots,...counts,selected,+lookHint,+flying,+!!riding,notice,camera,milestones?.length??0].join(',')+(status?JSON.stringify(status):'')+(bag?JSON.stringify(bag):'')+(swap?JSON.stringify(swap):'')
    if (key===this.lastHud) return
    this.lastHud=key
    this.base={lookHint,slots,counts,selected,flying,riding,status,bag,swap,notice,camera,milestones}
    this.hud(this.base)
    this.lastFinger=''
  }
  // The holding finger moves and its ring fills every frame, so it is pushed by itself, only when it changed visibly.
  private fingerHud(latest:View,held:number) {
    const f=this.input.finger
    let key='',finger:Hud['finger']
    if (f) {
      const progress=Math.max(0,Math.min(1,held===I.bow?(latest.charge??0)/20:this.input.holdUse?(latest.charge??0)/32:latest.cracks))
      finger={x:f.x,y:f.y,progress}
      key=Math.round(f.x)+','+Math.round(f.y)+','+Math.round(progress*50)
    }
    if (key===this.lastFinger || !this.base) return
    this.lastFinger=key
    this.hud({...this.base,finger})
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
  finish() { if (!this.visiting) this.pool.send({type:'finish'}) }
  private visibility = () => {
    if (!document.hidden) return
    this.save()
    if (this.input.playing) this.event('pause')
  }
  save = () => { if (!this.visiting) this.pool.send({type:'save'}) }
  private tag=0
  private saving=new Map<number,(ok:boolean)=>void>()
  private making=new Set<(ok:boolean)=>void>()
  private settle(ok:boolean,tags?:number[]) {
    for (const tag of tags ?? [...this.saving.keys()]) this.saving.get(tag)?.(ok)
  }
  private wait(add:(done:(ok:boolean)=>void)=>()=>void,send:()=>void) {
    return new Promise<boolean>(resolve=>{
      let drop=()=>{}
      const timer=setTimeout(()=>done(false),15000)
      const done=(ok:boolean)=>{ clearTimeout(timer); drop(); resolve(ok) }
      drop=add(done)
      send()
    })
  }
  /** Saves now; true only when this very save reached the disk, false after 15 s. */
  saved() {
    if (this.visiting) return Promise.resolve(false)
    const tag=++this.tag
    return this.wait(done=>{ this.saving.set(tag,done); return ()=>{ this.saving.delete(tag) } },()=>this.pool.send({type:'save',tag}))
  }
  /** Tells the game a file has been made: it saves that, then takes the wall down. */
  fileMade() {
    if (this.visiting) return Promise.resolve(false)
    return this.wait(done=>{ this.making.add(done); return ()=>{ this.making.delete(done) } },()=>this.pool.send({type:'open'}))
  }
  dispose() {
    this.settle(false)
    this.making.forEach(d=>d(false))
    window.clearInterval(this.autosave)
    window.removeEventListener('pagehide',this.save)
    document.removeEventListener('visibilitychange',this.visibility)
    this.music.stop(.1)
    this.input.dispose()
    this.pool.dispose(this.visiting || !this.finished && !!this.info.id && !!this.view)
    this.renderer.dispose()
    stopAllSounds()
  }

  draw(dt:number) {
    const latest=this.view, input=this.input
    if (!latest || !this.playback) return
    const title=!this.info.id
    if ((title && !this.reduced) || input.playing || latest.bag || latest.swap) this.time+=dt
    if ((!this.current || input.playing && !document.hidden) && (input.playing || latest.bag || latest.swap)) {
      const held=latest.slots[input.slot]
      input.holdUse=!!(ITEMS[held]?.food || held===I.milk_bucket || held===I.bow || held===I.fishing_rod)
      const intent=input.intent
      const eating=intent==='place' && (ITEMS[held]?.food || held===I.milk_bucket)
      this.stroke.press(eating?'eat':intent,input.priming,this.time*1000,dt*1000)
      this.elapsed+=dt
      while (this.elapsed>=STEP) {
        this.elapsed-=STEP
        if (this.pending>=3 || this.picking) continue
        const controls=input.sample()
        this.picking=controls.pick
        if (((controls.place && !latest.charge) || controls.mine) && !this.swing) this.swing=.001
        this.pool.send({type:'tick',controls})
        this.pending++
      }
    }
    const now=this.time*1000
    while (this.contacts.length && this.contacts[0].at<=now) {
      const {sound}=this.contacts.shift()!
      if (input.playing && this.audible && this.options.sound) sound()
    }
    const {old,v,t}=this.playback.advance(dt)
    const mix=(a:number,b:number)=>a+(b-a)*t
    const motion=this.cameraMotion
    const {eye,zoom}=motion.sample(old,v,t,dt,now,this.reduced,this.options.sway)
    if (title) eye.y+=10
    if (this.dialed && !title) {
      const home=v.home
      dials.update(now,home?compassFrame(eye.x,eye.z,input.yaw,home):0,clockFrame(v.day))
    } else dials.clear()
    input.fov=title ? 68 : this.options.angle*zoom
    if (!title && input.playing) this.fingerHud(latest,latest.slots[input.slot])
    const held=title?-1:latest.slots[input.slot]
    if (!title) this.hand.update({now,held,action:this.stroke.action,actionAt:this.stroke.actionAt,
      walking:motion.walking,landingAt:motion.landingAt,reducedMotion:this.reduced})
    let sprites=latest.sprites
    if (this.pickups.length) {
      this.pickups=this.pickups.filter(p=>now-p.at<120)
      sprites=[...(sprites??[]),...this.pickups.map(p=>pickupPosition(p.item,eye,now-p.at))]
    }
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
    const holding=held>0
    const playerBody=!title && !tight && v.playerBody?{...v.playerBody,swing:this.swing,holding}:undefined
    const previousPlayerBody=!title && old.playerBody?{...old.playerBody,swing:this.swing,holding}:undefined
    const people=!title && v.others.length ? v.others.map(q=>({
      body:{...q.body,swing:q.body.swing,holding:q.held>0},name:q.name,held:q.held})) : undefined
    const previousPeople=people ? old.others.map(q=>q.body) : undefined
    const weather=!title && v.weather ? {...v.weather, flash: this.reduced ? 0 : v.weather.flash} : undefined
    if (weather && weather.kind==='rain' && weather.strength>.05 && (input.playing || v.bag) && this.audible && this.options.sound) {
      this.rainSound-=dt
      if (this.rainSound<=0) {
        play('rain', weather.indoors ? 'indoors' : 'outdoors', weather.strength * (weather.indoors ? .16 : .38))
        this.rainSound=.82
      }
    } else this.rainSound=0
    const map=title?undefined:this.mapFrame(v,eye,yaw)
    this.renderer.draw({
      eye,yaw,pitch,camera:mode,cameraPos,cameraYaw,cameraPitch,playerBody,previousPlayerBody,people,previousPeople,weather,
      creatures:v.creatures,previousCreatures:old.creatures,mix:t,
      sprites,reduced:this.reduced,charge:this.reduced?0:v.charge,
      fov:title ? 68 : this.options.angle*zoom,distance:this.radius,
      time:this.time,day:title ? .115 : v.day,underwater:!title && (mode?v.cameraUnderwater:v.underwater),
      hit:title ? null : v.hit,target:v.target,meta:v.meta,cracks:v.cracks,
      held,shine:!title && !!latest.status?.shine[input.slot],hand:this.hand,home:v.home,map,glow:[mix(old.glow[0],v.glow[0]),mix(old.glow[1],v.glow[1])],swing:this.swing,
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
