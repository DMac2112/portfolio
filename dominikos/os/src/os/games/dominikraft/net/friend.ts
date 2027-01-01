import { Game, type View, type Effect, type Mounts } from '../game'
import type { Person } from '../person'
import type { Areas } from '../saves'
import type { Action } from '../core/inventory'
import { index, key, type Chunk, type Vec3 } from '../core/chunk'
import { body } from '../core/physics'
import { stack } from '../core/items'
import { aimAt } from '../creatures'
import { CREATURE_SPECS, isLiveCreature } from '../creatures/spec'
import { mountable } from '../ride'
import { decodeChunks } from '../core/save'
import { unpack } from '../core/maps'
import { Link, name, encode, decode, type Send, type Closed, type Message, type Input } from './wire'

type Scene=Extract<Message,{kind:'scene'}>
type Block=Extract<Message,{kind:'blocks'}>['blocks'][number]
type Motion=ReturnType<Person['motion']>
type Read=(bytes?:Uint8Array)=>void
type Pose=Vec3 & {yaw:number}
export interface FriendOptions {
  now?:()=>number
  onClosed?:Closed
  onRefused?:(why:'name'|'version')=>void
  onEffect?:(effect:Effect)=>void
  onReady?:(game:Game,areas:Areas)=>void
  onCorrection?:(distance:number)=>void
}
function blend<T extends Pose>(a:T|undefined,b:T,t:number):T {
  if (!a || t>=1) return b
  const d=b.yaw-a.yaw
  return {...b,x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z+(b.z-a.z)*t,
    yaw:a.yaw+Math.atan2(Math.sin(d),Math.cos(d))*t}
}

/** Construct a fresh Friend for each ordered connection, then call join. */
export class Friend extends Link {
  // However much arrives at once, only so much work follows from it in a given time.
  private replays=this.budget(4,50)
  private refreshes=this.budget(2,50)
  private edits=this.budget(20000,1000)
  private mapsIn=this.budget(8,1000)
  private late=false
  hostName=''
  private swapView?:View['swap']
  private notice?:string
  game?:Game
  person?:Person
  readonly areas:Areas={keys:new Set(),read:k=>this.read(k)}
  private requested=new Map<string,Read>()
  private refresh=new Set<string>()
  private patches=0
  private wanted=new Set<string>()
  private waiting=new Map<string,Map<number,Block>>()
  private undo=new Map<string,Block>()
  private pending:{n:number;c:Input}[]=[]
  private motion?:Motion
  private n=0
  private ack=0
  private tickAt=-1
  private goals:string[]=[]
  private scene?:Scene
  private previous?:Scene
  private arrived=0
  private offset={x:0,y:0,z:0}
  private corrected=0
  constructor(send:Send,private options:FriendOptions={}) {
    super(send,options.onClosed,options.now)
  }
  get ready() { return !this.closed && !!this.motion }
  get unconfirmed() { return this.pending.length }
  join(user:string) { const userName=name(user); if (!userName) { this.options.onRefused?.('name'); this.finish('cut'); return } this.write({kind:'hello',name:userName,build:__GAME__}) }
  swap(action:'trade'|'close', index?:number) { return this.ready && this.write({kind:'swap',action,index}) }
  action(action:Action) { return this.ready && this.write({kind:'bag',action}) }
  protected versionMismatch() { this.write({kind:'refused',why:'version'}); this.options.onRefused?.('version'); this.finish('cut') }
  protected cleanup() {
    this.rollback()
    this.pending=[]
    for (const resolve of this.requested.values()) resolve()
    this.requested.clear()
    this.waiting.clear(); this.refresh.clear()
  }
  private read(k:string) {
    if (this.closed || !this.areas.keys.has(k) || this.requested.has(k) || this.requested.size>=8)
      return Promise.resolve(undefined)
    return new Promise<Uint8Array|undefined>(resolve=>{
      this.requested.set(k,resolve)
      this.write({kind:'ask',key:k})
    })
  }
  private forget(k:string) {
    this.patches-=this.waiting.get(k)?.size??0
    this.waiting.delete(k)
  }
  // An unwatched change may already be in flight when the stream adds this
  // tile. Refresh a loaded copy atomically, before processing subsequent edits.
  private refreshLoaded() {
    for (const k of this.refresh) {
      if (this.requested.size>=8) break
      if (this.wanted.has(k) && !this.requested.has(k) && !this.refreshes()) break
      this.refresh.delete(k)
      if (!this.wanted.has(k) || this.requested.has(k)) continue
      this.requested.set(k,bytes=>{
        const w=this.game!.world
        if (!bytes || this.closed || !w.chunks.has(k)) return
        const [c]=decodeChunks(bytes)
        this.rollback()
        w.unload(c.cx,c.cz)
        w.attach(c)
        if (this.motion) this.reconcile()
      })
      this.write({kind:'ask',key:k})
    }
  }
  private focus(keys:Set<string>) {
    const removed=[...this.wanted].filter(k=>!keys.has(k))
    const added=[...keys].filter(k=>!this.wanted.has(k))
    for (const k of removed) this.forget(k)
    this.wanted=new Set(keys)
    for (let i=0;i<removed.length;i+=512) this.write({kind:'unwatch',keys:removed.slice(i,i+512)})
    for (let i=0;i<added.length;i+=512) this.write({kind:'watch',keys:added.slice(i,i+512)})
  }
  private attach(c:Chunk) {
    c.modified=false
    const k=key(c.cx,c.cz)
    if (!this.wanted.has(k)) { this.wanted.add(k); this.write({kind:'watch',keys:[k]}) }
    // Both generator output and a resolved Areas.read can sit in Stream's
    // incoming queue while newer block edits arrive. Patch before relighting.
    for (const [i,b] of this.waiting.get(k)??[]) { c.ids[i]=b.id; c.meta[i]=b.meta }
    this.forget(k)
  }
  private change(b:Block) {
    const {x,y,z,id,meta}=b,k=key(x>>4,z>>4),w=this.game!.world
    this.areas.keys.add(k)
    if (!w.chunks.has(k)) {
      if (!this.wanted.has(k) && !this.requested.has(k)) return
      let list=this.waiting.get(k)
      if (!list) this.waiting.set(k,list=new Map())
      const i=index(x,y,z)
      if (!list.has(i) && ++this.patches>65536) { this.finish('broken'); return }
      list.set(i,b)
      return
    }
    const at=[x,y,z].join(',')
    if (this.undo.has(at)) this.undo.set(at,b)
    else w.set(x,y,z,id,meta)
  }
  protected accept(m:Message) {
    if (!this.game) {
      if (m.kind==='refused') { this.options.onRefused?.(m.why); this.finish('cut'); return true }
      if (m.kind!=='start') return false
      if (m.build!==__GAME__) { this.options.onRefused?.('version'); this.finish('cut'); return true }
      this.hostName=name(m.hostName??'')
      const g=this.game=new Game(m.info,m.spawn,{time:m.time,weather:m.weather},e=>this.options.onEffect?.(e))
      this.person=g.join(m.id,name(m.character.name),m.character,true)
      g.mounts=this.mounts()
      g.world.mirror={beforeAttach:c=>this.attach(c),focus:keys=>this.focus(keys)}
      g.world.dislodged=undefined
      return true
    }
    const p=this.person!,g=this.game
    switch (m.kind) {
      case 'removed': this.finish('removed'); return true
      case 'effects': if (this.ready) for (const effect of m.effects) this.options.onEffect?.(effect); return true
      case 'swapState': this.swapView=m.swap; this.notice=m.notice; return true
      case 'keys':
        if (this.areas.keys.size+m.keys.filter(k=>!this.areas.keys.has(k)).length>65536) return false
        for (const k of m.keys) {
          this.areas.keys.add(k)
          if (g.world.chunks.has(k)) this.refresh.add(k)
        }
        this.refreshLoaded()
        return true
      case 'area': {
        const resolve=this.requested.get(m.key)
        if (!resolve) return false
        this.forget(m.key)
        this.requested.delete(m.key)
        resolve(m.data)
        this.refreshLoaded()
        return true
      }
      case 'blocks':
        if (!this.edits(m.blocks.length)) { this.finish('broken'); return true }
        if (this.areas.keys.size>=65536 && m.blocks.some(b=>!this.areas.keys.has(key(b.x>>4,b.z>>4)))) return false
        for (const b of m.blocks) if (!this.closed) this.change(b)
        return true
      case 'bagState':
        p.data.bag=m.bag; p.life.open=m.open
        p.state.slots=m.slots; p.state.counts=m.counts
        return true
      case 'health':
        p.data.body=m.body; p.data.xp=m.xp; p.data.spawn=m.spawn
        return true
      case 'goals':this.goals=m.goals; return true
      case 'map': return this.mapsIn() && g.maps.put(m.n,m.x,m.z,unpack(m.data))
      case 'storage':
        if (!Object.hasOwn(g.things.chests,m.station) && !Object.hasOwn(g.things.kilns,m.station) &&
          Object.keys(g.things.chests).length+Object.keys(g.things.kilns).length>=4096) return false
        if (m.chest) g.things.chests[m.station]=m.chest
        else delete g.things.chests[m.station]
        if (m.kiln) g.things.kilns[m.station]=m.kiln
        else delete g.things.kilns[m.station]
        return true
      case 'scene':
        for (const q of m.others) q.name=name(q.name)
        if (this.scene && m.tick<=this.scene.tick) return false
        this.previous=this.scene
        this.scene=m
        this.arrived=this.now()
        g.things.entities.length=0
        for (const s of m.sprites) if (s.kind!=='flame' && s.kind!=='float') {
          g.things.entities.push({kind:s.kind,s:s.stack??stack(s.id),p:body({x:s.x,y:s.y,z:s.z},.24,.24),
            age:s.age,v:{x:0,y:0,z:0},owner:0,delay:0,xp:s.xp})
        }
        return true
      case 'state': {
        if (m.tick<=this.tickAt || m.ack<this.ack || m.ack>this.n || (!m.motion && !this.motion)) return false
        // The cart rolls even on a host step with no new input.
        if (m.tick===this.tickAt+1 && m.ack===this.ack && this.motion?.ride?.kind==='cart' && p.ride?.id===this.motion.ride.id)
          p.step(undefined,false,false,true)
        const first=!this.motion
        this.tickAt=m.tick
        this.ack=m.ack
        this.motion=m.motion??this.motion
        g.world.time=m.time
        if (m.weather) Object.assign(g.weather,m.weather)
        while (this.pending.length && this.pending[0].n<=m.ack) this.pending.shift()
        this.late=!this.replays()
        if (!this.late) this.reconcile()
        if (first) this.options.onReady?.(g,this.areas)
        return true
      }
      default:return false
    }
  }
  private budget(limit:number,ms:number) {
    let since=-Infinity,used=0
    return (n=1)=>{
      const t=this.now()
      if (t-since>=ms) { since=t; used=0 }
      return (used+=n)<=limit
    }
  }
  private rollback() {
    for (const b of this.undo.values()) this.game!.world.set(b.x,b.y,b.z,b.id,b.meta)
    this.undo.clear()
  }
  private predict(c:Input, audible=false) {
    const w=this.game!.world
    w.changed=(x,y,z,_id,_meta,id,meta)=>{
      const k=[x,y,z].join(',')
      if (!this.undo.has(k)) this.undo.set(k,{x,y,z,id,meta})
    }
    try { this.person!.step(c,false,false,true,audible) }
    finally { w.changed=undefined }
  }
  /** Mounts the host has in the world, as the last scene showed them: not the ones somebody sits on. */
  private free() {
    const seated=[...(this.scene?.others??[]).map(o=>o.body),...this.scene?.creatures??[]].filter(o=>o.seated)
    return (this.scene?.creatures??[]).filter(c=>isLiveCreature(c.kind) && !c.death &&
      !(mountable(c.kind) && seated.some(o=>Math.abs(o.x-c.x)<.01 && Math.abs(o.z-c.z)<.01)))
  }
  private mounts():Mounts {
    return {
      aim:(eye,dir,reach)=>aimAt(this.free().map(c=>{
        const spec=CREATURE_SPECS[c.kind as keyof typeof CREATURE_SPECS],scale=c.baby?spec.babyScale:1
        return {id:c.id,x:c.x,y:c.y,z:c.z,width:spec.width*scale,height:spec.height*scale}
      }),eye,dir,reach),
      peek:id=>{
        const c=this.free().find(c=>c.id===id && mountable(c.kind))
        if (!c || c.baby) return null
        const h=c.horse
        return {id,kind:c.kind,coat:c.coat,x:c.x,y:c.y,z:c.z,yaw:c.yaw,hp:h?.hp??CREATURE_SPECS[c.kind as keyof typeof CREATURE_SPECS].hp,
          ...h && {horse:{spd:h.spd,jmp:h.jmp,max:h.max,temper:h.temper,tame:c.tame,saddle:!!c.saddle}}}
      },
      isChest:id=>this.free().some(c=>c.id===id && c.kind==='chest_cart'),
      take:()=>true,
      rolling:id=>{
        // Scenes come only when something changes: two close, fresh ones that differ mean it is moving now.
        const a=this.previous,b=this.scene,p=a?.creatures.find(c=>c.id===id),q=b?.creatures.find(c=>c.id===id),t=b&&a?b.tick-a.tick:9
        return !!p && !!q && t<5 && this.now()-this.arrived<250 && Math.hypot(q.x-p.x,q.z-p.z)>.02*t
      },
    }
  }
  private fade() { return Math.max(0,1-(this.now()-this.corrected)/150) }
  private reconcile() {
    const p=this.person!,{x,y,z}=p.player
    this.rollback()
    p.restore(this.motion!)
    for (const a of this.pending) this.predict(a.c)
    const dx=x-p.player.x,dy=y-p.player.y,dz=z-p.player.z
    const distance=Math.hypot(dx,dy,dz)
    if (distance<1e-8) return
    this.options.onCorrection?.(distance)
    const k=this.fade(),o=this.offset
    this.offset=distance>2?{x:0,y:0,z:0}:{x:o.x*k+dx,y:o.y*k+dy,z:o.z*k+dz}
    this.corrected=this.now()
  }
  tick(c:Input, quiet=false) {
    this.flush()
    if (this.late && !this.closed) { this.late=false; this.reconcile() }
    if (this.game) this.refreshLoaded()
    if (!this.ready || quiet || this.pending.length>=60) return false
    // Use the same quantised aim and axes as the authority, even on a ray
    // grazing a block edge. Never run malformed local samples through physics.
    let sample:Message|undefined
    try { sample=decode(encode({kind:'input',seq:0,n:0,c})) } catch { return false }
    if (sample?.kind!=='input') return false
    const a={n:++this.n,c:sample.c}
    this.pending.push(a)
    this.predict(a.c,true)
    return this.write({kind:'input',...a})
  }
  view():View {
    if (!this.person) throw new Error('Waiting for host')
    const v=this.person.view(),k=this.fade(),o=this.offset
    v.swap=this.swapView; v.notice=this.notice
    v.eye.x+=o.x*k; v.eye.y+=o.y*k; v.eye.z+=o.z*k
    if (v.milestones) v.milestones=this.goals
    const a=this.previous,b=this.scene
    if (!b) return v
    const t=a?Math.max(0,Math.min(1,1+(this.now()-this.arrived-100)/((b.tick-a.tick)*50))):1
    v.others=b.others.map(q=>({...q,body:blend(a?.others.find(u=>u.id===q.id)?.body,q.body,t)}))
    const own=this.person.ride?.id
    v.creatures=[...v.creatures??[],...b.creatures.filter(c=>c.id!==own).map(c=>blend(a?.creatures.find(u=>u.id===c.id),c,t))]
    v.sprites=[...v.sprites?.filter(s=>s.kind==='flame')??[],
      ...b.sprites.map(s=>blend(a?.sprites.find(u=>u.netId===s.netId),s,t))]
    return v
  }
}
