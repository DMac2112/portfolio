import { key, type Vec3 } from '../core/chunk'
import { cell, RESULT } from '../core/inventory'
import { encodeChunks } from '../core/save'
import { airBelow } from '../core/physics'
import { arrival } from './arrival'
import { pack } from '../core/maps'
import { B } from '../core/blocks'
import { recipes } from '../core/recipes'
import type { Game, Controls, Effect } from '../game'
import { bodyId, type Person } from '../person'
import type { Areas } from '../saves'
import { Link, name, type Send, type Closed, type Message, type Packet, type Input } from './wire'

type Block=Extract<Message,{kind:'blocks'}>['blocks'][number]
type Job=Extract<Message,{kind:'bag'|'swap'}>
type Command={n:number;c:Input;click:boolean}
export interface HostOptions {
  id?:string
  areas?:Areas
  edits?:Map<string,Uint8Array>
  now?:()=>number
  onClosed?:Closed
  onRefused?:(why:'name'|'version')=>void
  sight?:number
}
const buttons=['jump','mine','place'] as const
const inRange=(p:Vec3,q:Vec3,r:number)=>Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z)<=r

/** One ordered line. The caller supplies only local inputs to tick, never ticks Game twice. */
export class Host extends Link {
  person?:Person
  private step=0
  private effects:Effect[]=[]
  private ack=0
  private last=0
  private previous?:Input
  private inputs:Command[]=[]
  // When all six slots are occupied by clicks, retain just the skipped edge
  // (and its aim), never an extra movement step. Bounded by the 60-input window.
  private edges:Command[]=[]
  private actions:{after:number;job:Job}[]=[]
  private watching=new Set<string>()
  private requests=new Set<string>()
  private keys=new Set<string>()
  private notes=new Set<string>()
  private blocks=new Map<string,Block>()
  private sent=new Map<string,string>()
  private stations=new Set<string>()
  private serial=0
  // Packing an area is the dearest thing a friend can ask for: eight per step.
  private packed=0
  private unpacked:string[]=[]
  private spare=Infinity
  private watched=0
  private nextMap=0
  private maps=new Map<number,number>()
  private ids=new WeakMap<object,number>()
  constructor(readonly game:Game,send:Send,private options:HostOptions={}) {
    super(send,options.onClosed,options.now)
  }
  private changed=(x:number,y:number,z:number,id:number,meta:number)=>{
    const k=key(x>>4,z>>4)
    this.game.usedCells?.add([x,y,z].join(','))
    this.keys.add(k)
    if (this.watching.has(k)) this.blocks.set([x,y,z].join(','),{x,y,z,id,meta})
    else this.notes.add(k)
  }
  protected cleanup() {
    if (this.game.world.changed===this.changed) {
      this.game.world.changed=undefined
      this.game.usedCells=undefined
    }
    if (this.person && this.game.people.has(this.person.id)) this.game.leave(this.person.id)
    this.person=undefined
    this.inputs=[]; this.edges=[]; this.actions=[]; this.unpacked=[]; this.requests.clear()
  }
  protected accept(m:Message) {
    const p=this.person
    if (!p) {
      if (m.kind==='refused') { this.options.onRefused?.(m.why); this.finish('cut'); return true }
      if (m.kind!=='hello') return false
      const id=this.options.id??'friend',user=name(m.name),g=this.game
      if (m.build !== __GAME__) { this.refuse('version'); return true }
      if (!user || g.people.has(id) || [...g.people.values()].some(q=>q.name.toLowerCase()===user.toLowerCase())) { this.refuse('name'); return true }
      const first=[...g.people.values()][0],known=Object.hasOwn(g.characters,user.toLowerCase())
      this.person=g.join(id,user,known || !first?undefined:arrival(g,user,first),true)
      // A newly constructed body has no contacts until its first physics step.
      // Sample support before the first ack so a delayed first input starts
      // with the same acceleration on both sides.
      if (this.person.awake) this.person.player.grounded=airBelow(g.world,this.person.player)===0
      g.world.changed=this.changed
      g.usedCells=new Set()
      for (const k of this.options.areas?.keys??[]) this.keys.add(k)
      for (const k of this.options.edits?.keys()??[]) this.keys.add(k)
      for (const [k,c] of g.world.chunks) if (c.modified) this.keys.add(k)
      this.write({kind:'start',build:__GAME__,hostName:[...g.people.values()].find(q=>q!==this.person)?.name??'',info:g.info,spawn:g.spawn,id,character:this.person.character(),time:g.world.time,weather:g.weather})
      this.sendKeys(this.keys)
      this.update()
      return true
    }
    switch (m.kind) {
      case 'refused': this.options.onRefused?.(m.why); this.finish('cut'); return true
      case 'input': {
        const {n,c}=m
        if (n!==this.last+1 || n>this.ack+60 || (!p.info.building && c.equip)) return false
        const click=!!(c.equip || c.toggleFlight || c.drop || c.pick) || buttons.some(b=>c[b] && !this.previous?.[b])
        this.previous=c
        this.last=n
        this.inputs.push({n,c,click})
        if (this.inputs.length>6) {
          const old=this.inputs.shift()!
          if (old.click) this.edges.push({...old,c:{...old.c,forward:0,right:0,sprint:false}})
        }
        return true
      }
      case 'swap':
      case 'bag':
        if (m.kind==='bag' && m.action.kind==='respawn' && !p.data.body.death) return true
        if (this.actions.length>=60) return false
        this.actions.push({after:this.last,job:m})
        return true
      case 'watch':
        if (this.watching.size+m.keys.length>4096) return false
        for (const k of m.keys) this.watching.add(k)
        return true
      case 'unwatch':
        for (const k of m.keys) this.watching.delete(k)
        return true
      case 'ask':
        if (!this.keys.has(m.key) || this.requests.size>=8 || this.requests.has(m.key)) return false
        this.requests.add(m.key)
        if (this.packed<8) void this.area(m.key)
        else this.unpacked.push(m.key)
        return true
      default:return false
    }
  }
  protected versionMismatch() { this.refuse('version') }
  private refuse(why:'name'|'version') { this.farewell({kind:'refused',why}); this.options.onRefused?.(why); this.finish('cut') }
  remove() { this.farewell({kind:'removed'}); this.finish('removed') }
  effect(e:Effect) {
    if (e.to!==this.person?.id || this.effects.length>=32 || (['step','dig','break','place'].includes(e.kind) && e.source===this.person?.id)) return
    const {kind,id,volume,at,pickup}=e
    // A broken block passes its whole ray hit as the place; only the place itself travels.
    this.effects.push({kind,id,volume,at:at && {x:at.x,y:at.y,z:at.z},pickup})
  }
  private async area(k:string) {
    this.packed++
    try {
      const {world}=this.game
      const saved=world.chunks.has(k) || this.options.edits?.has(k)?undefined:await this.options.areas?.read(k)
      if (this.closed) return
      // An asynchronous disk read can race a newer in-memory edit.
      const chunk=world.chunks.get(k)
      let data=this.options.edits?.get(k)??saved
      if (chunk) {
        const modified=chunk.modified
        try { chunk.modified=true; data=encodeChunks([chunk]) }
        finally { chunk.modified=modified }
      }
      this.requests.delete(k)
      if (data) this.write({kind:'area',key:k,data})
      else this.finish('broken')
    } catch { this.finish('broken') }
  }
  private sendKeys(keys:Set<string>) {
    const list=[...keys]
    for (let i=0;i<list.length;i+=512) this.write({kind:'keys',keys:list.slice(i,i+512)})
  }
  private job(p:Person,m:Job) {
    if (!p.awake || p.data.body.sleep || p.info.building) return
    // Opening it took a clear look from 4.5 blocks at most. From then on only drifting away counts:
    // the middle of a chest in the floor is hidden although its lid is in plain sight.
    const eye=p.eye(),near=(x:number,y:number,z:number)=>inRange(eye,{x,y,z},6)
    if (m.kind==='swap') {
      if (m.action==='close') return p.closeSwap()
      const v=this.game.creatureViews().find(c=>c.id===p.trading && c.kind==='villager')
      if (!v || !near(v.x,v.y+1,v.z)) return p.closeSwap()
      p.doSwap(m.index!)
      return
    }
    if (p.trading!==null) return
    const a=m.action
    const b=p.data.bag
    if (b.station && a.kind!=='close') {
      const [x,y,z]=b.station.split(',').map(Number)
      const id=b.desk??(b.chest?(b.chest.length===9?B.dispenser:B.chest):b.kiln?B.furnace:B.crafting_table)
      if (p.world.get(x,y,z)!==id || !near(x+.5,y+.5,z+.5)) return p.life.action({kind:'close'})
    }
    if (b.cart!==undefined && a.kind!=='close') {
      const k=this.game.creatures?.chestOf?.(b.cart)
      if (!k || !near(k.x,k.y+.4,k.z)) return p.life.action({kind:'close'})
    }
    // A disconnected guest may still have excess ingredients from a full table.
    if (!b.station && b.grid.length===9 && (a.kind==='fill' || 'index' in a && a.index===RESULT)) return
    if (a.kind==='fill' && !recipes[a.recipe] ||
        a.kind==='spread' && a.indices.some(i=>i<0 || i===RESULT || !cell(b,i)) ||
        'index' in a && (a.index!==RESULT && !cell(b,a.index) || a.kind==='swap' && a.hot===undefined)) {
      this.reject(); return
    }
    p.life.action(a)
  }
  /** A hiccup on the line leaves inputs standing in the queue for good, and everything the friend
   * does comes later from then on. Let go of the extra ones: all at once while they stand still,
   * otherwise one every two seconds. One stays as a margin for a late arrival. */
  private ease(p:Person) {
    this.spare=Math.min(this.spare,this.inputs.length)
    if (++this.watched<40) return
    for (let extra=this.spare-1;extra>0;extra--) {
      const {c,click}=this.inputs[0]
      if (click || c.mine || c.place || c.jump || !p.player.grounded) return
      this.inputs.shift()
      if (c.forward || c.right) break
    }
    this.spare=Infinity; this.watched=0
  }
  tick(local:Readonly<Record<string,Controls>>|Map<string,Controls>={}, quiet=false) {
    this.flush()
    this.packed=0
    for (const k of this.unpacked.splice(0)) void this.area(k)
    const inputs=local instanceof Map?new Map(local):new Map(Object.entries(local))
    const p=this.person
    if (p) {
      p.quiet=quiet
      if (quiet || p.data.body.sleep || p.data.body.death) {
        // Acknowledge the entire inactive window. No stale edges on wake or respawn.
        const respawn=!quiet && p.data.body.death && this.actions.some(({job})=>
          job.kind==='bag' && job.action.kind==='respawn')
        if (!quiet && this.inputs.some(({c})=>c.jump)) p.getUp()
        this.inputs=[]; this.edges=[]; this.actions=[]; this.ack=this.last
        this.previous=undefined
        if (respawn) p.life.action({kind:'respawn'})
      }
      inputs.delete(p.id)
      const queue=this.edges.length?this.edges:this.inputs
      const next=queue[0]
      const due=()=>this.actions.length && this.actions[0].after<(next?.n??Infinity)
      let spent=false
      while (due() && !this.closed) {
        const {job}=this.actions[0]
        // Opening and closing a menu may surround one transaction per tick.
        const transaction=job.kind==='swap'?job.action==='trade':
          job.action.kind!=='open' && job.action.kind!=='close'
        if (transaction && spent) break
        if (transaction) spent=true
        this.actions.shift()
        this.job(p,job)
      }
      if (!due() && !this.closed && next && (p.awake || p.data.body.death)) {
        queue.shift()
        this.ack=next.n
        inputs.set(p.id,next.c)
        this.ease(p)
      }
    }
    try { this.game.tick(inputs) } catch { if (p) this.finish('broken'); else throw new Error('Host game step failed') }
    this.step++
    // Sounds and splinters are not worth the line: what the format cannot carry is dropped.
    if (this.effects.length) { try { this.write({kind:'effects',effects:this.effects}) } catch { /* dropped */ } this.effects=[] }
    // Something the format cannot carry ends the connection, never the first player's game.
    if (this.person) try { this.update() } catch { this.finish('broken') }
  }
  private delta(k:string,packet:Packet) {
    const stamp=JSON.stringify(packet)
    if (stamp!==this.sent.get(k) && this.write(packet)) this.sent.set(k,stamp)
  }
  private update() {
    const p=this.person!,g=this.game,{body,xp,spawn,bag}=p.data
    this.sendKeys(this.notes)
    this.notes.clear()
    const blocks=[...this.blocks.values()]
    for (let i=0;i<blocks.length;i+=512) this.write({kind:'blocks',blocks:blocks.slice(i,i+512)})
    this.blocks.clear()
    this.delta('bag',{kind:'bagState',bag,open:p.life.open,slots:p.state.slots,counts:p.state.counts})
    this.delta('health',{kind:'health',body,xp,spawn})
    const v=p.tradePanel()
    this.delta('swapState',{kind:'swapState',swap:v.swap,notice:v.notice?.replace(/[\x00-\x1f\x7f]/g,'').slice(0,120)})
    this.delta('goals',{kind:'goals',goals:p.milestones?.list()??[]})
    const r=this.options.sight??48
    const {chests,kilns}=g.things
    const visible=new Set<string>()
    for (const station of [...Object.keys(chests),...Object.keys(kilns)]) {
      const [x,y,z]=station.split(',').map(Number)
      if (!inRange(p.player,{x,y,z},r)) continue
      visible.add(station)
      this.delta(station,{kind:'storage',station,chest:chests[station],kiln:kilns[station]})
    }
    for (const station of this.stations) if (!visible.has(station)) {
      this.write({kind:'storage',station})
      this.sent.delete(station)
    }
    this.stations=visible
    if (!(this.step%2)) {
      const others=[...g.people.values()].filter(q=>q!==p && inRange(p.player,q.player,r)).map(q=>q.other())
      const creatures=g.creatureViews().filter(c=>inRange(p.player,c,r)).slice(0,128)
      const visibleEntities=g.entities.all.filter(({p:q})=>Math.hypot(p.player.x-q.x,p.player.y-q.y,p.player.z-q.z)<48)
      const sprites:Extract<Message,{kind:'scene'}>['sprites']=g.entities.sprites(p.player).map((s,i)=>{
        const e=visibleEntities[i]
        if (!this.ids.has(e)) this.ids.set(e,++this.serial)
        return {...s,netId:this.ids.get(e),stack:e.s,xp:e.xp}
      }).filter(s=>inRange(p.player,s,r)).slice(0,256)
      sprites.push(...g.entities.floatSprites(p.player,p.id,bodyId,f=>{
        if (!this.ids.has(f)) this.ids.set(f,++this.serial)
        return this.ids.get(f)
      }).filter(s=>inRange(p.player,s,r)))
      const stamp=JSON.stringify([others,creatures,sprites])
      if (this.sent.get('scene')!==stamp && this.write({kind:'scene',tick:this.step,others,creatures,sprites}))
        this.sent.set('scene',stamp)
    }
    // The maps in the friend's hotbar, one at a time and only after they changed.
    const held=!(this.step%10) && g.maps.size ? p.heldMaps() : undefined
    if (held) for (let i=0;i<held.length;i++) {
      const n=held[this.nextMap%held.length]
      this.nextMap=(this.nextMap+1)%held.length
      const map=g.maps.get(n)
      if (!map || this.maps.get(n)===map.version) continue
      if (this.write({kind:'map',n,x:map.ox,z:map.oz,data:pack(map.px)})) this.maps.set(n,map.version)
      break
    }
    const m=p.motion()
    // Friction can leave sub-pixel velocities for hundreds of idle ticks.
    const stamp=JSON.stringify(m,(_,v)=>typeof v==='number'?Math.round(v*1e7):v)
    const motion=this.sent.get('motion')===stamp?undefined:m
    const weather=this.step%20 && !g.weather.flash?undefined:g.weather
    if (this.write({kind:'state',tick:this.step,time:g.world.time,ack:this.ack,motion,weather}))
      this.sent.set('motion',stamp)
  }
}
