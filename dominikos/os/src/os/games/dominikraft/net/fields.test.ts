import { expect, it } from 'vitest'
import { Game, type Info, type Effect } from '../game'
import { Chunk } from '../core/chunk'
import { B } from '../core/blocks'
import type { Character } from '../people'
import { Host } from './host'
import { Friend } from './friend'
import { Pipe } from './pipe'
import { decode, encode, name, type Message } from './wire'
import type { CreatureView } from '../creatures/types'

// `Required`: a new field in either type stops this file from compiling until it is sent as well.
const info:Required<Info>={id:'w',name:'World',seed:782,building:true,updated:1700000000000,version:2,
  wall:{x0:-256,z0:-256,x1:256,z1:256},open:true,copied:1700000000001,start:{x:8.5,y:5,z:8.5}}
const long='🦫'.repeat(24)

function pair(user='Friend',world:Info={...info}) {
  const g=new Game(world,{x:8.5,y:5,z:8.5}),c=new Chunk(0,0)
  c.ids.fill(B.stone,0,256*5)
  g.world.attach(c)
  g.join('a','Host')
  const line=new Pipe(),ends:string[]=[]
  const host=new Host(g,line.fromHost,{now:line.now,onClosed:why=>ends.push(why)})
  const friend=new Friend(line.fromFriend,{now:line.now})
  line.connect(host,friend)
  friend.join(user)
  line.advance(200)
  return {g,host,friend,line,ends}
}

it('sends every field of a world and a character',()=>{
  const character:Required<Omit<Character,'survival'>>={name:long,seen:1700000000000,position:{x:1,y:2,z:3},yaw:1,pitch:.5,flying:false,
    selected:3,slots:Array(9).fill(0),counts:Array(9).fill(0),sneaking:true,fall:2,velocityY:-1,camera:1,ride:{id:7,kind:'horse',coat:'dun',hp:3,horse:{spd:95,jmp:25,max:18,temper:40,tame:true,saddle:true,charge:3,rode:7}},
    milestones:{done:['a'],sawNight:true}}
  const weather={active:false,timer:9,strength:0,thunderTimer:9,flash:0}
  const start:Required<Extract<Message,{kind:'start'}>>={kind:'start',seq:1,build:__GAME__,hostName:'Host',info,spawn:{x:8.5,y:5,z:8.5},id:'friend',character,time:9,weather}
  expect(decode(encode(start))).toEqual(start)
})
it('lets someone join a world that was kept as a file, with the longest name there is',()=>{
  const {host,friend}=pair(long)
  expect(name(long)).toBe(long)
  expect(friend.ready).toBe(true)
  expect(host.person!.name).toBe(long)
  expect(friend.game!.info.copied).toBe(info.copied)
})
it('ends the connection, not the game, when something cannot be sent',()=>{
  const {g,host,ends}=pair()
  host.person!.data.xp.points=.5
  for (let i=0;i<5;i++) host.tick({})
  expect(ends).toEqual(['broken'])
  expect([...g.people.keys()]).toEqual(['a'])
})
it('ends the connection, not the game, when an answer throws',()=>{
  const {g,friend,line,ends}=pair()
  g.leave=(()=>{}) as never
  Object.defineProperty(g.people.get('friend')!.info,'building',{get() { throw Error('broken inside') }})
  friend.tick({forward:0,right:0,yaw:0,pitch:0,sprint:false,sneak:false,jump:false,toggleFlight:false,mine:false,place:false,pick:false,drop:false,selected:0,equip:B.stone})
  expect(()=>line.advance(200)).not.toThrow()
  expect(ends).toEqual(['broken'])
})


it('sends every transferable effect field',()=>{
  const effect:Required<Omit<Effect,'source'|'to'>>={kind:'pickup',id:0,volume:0.5,at:{x:1,y:2,z:3},
    pickup:{kind:'item',id:B.stone,x:1,y:2,z:3,yaw:0,pitch:0,age:1}}
  const message:Required<Extract<Message,{kind:'effects'}>>={kind:'effects',seq:1,effects:[effect]}
  expect(decode(encode(message))).toEqual(message)
})

it('round trips every trading view field and rejects invalid offers',()=>{
  const swap:Required<NonNullable<import('../game').View['swap']>>={entityId:42,trade:'farmer',uses:[0,1,6],have:[5,6,7]}
  const state:Required<Extract<Message,{kind:'swapState'}>>={kind:'swapState',seq:1,swap,notice:'Hello'}
  expect(decode(encode(state))).toEqual(state)
  expect(()=>encode({...state,swap:{...swap,uses:[0,1,7]}})).toThrow()
})

it('refuses a duplicate name without changing the host player',()=>{
  const {g,host,friend}=pair('Host')
  expect(host.closed).toBe(true)
  expect(friend.closed).toBe(true)
  expect([...g.people.keys()]).toEqual(['a'])
})

it('sends every field of a creature, a mount and a seated body',()=>{
  // `Required`: a new CreatureView field stops this file from compiling until the wire carries it.
  const view:Required<CreatureView>={id:-5,kind:'horse',coat:'dapple',baby:true,tame:true,sitting:true,sheared:true,x:1.5,y:2.25,z:3.75,
    yaw:1,headYaw:.5,headPitch:-.5,walk:3,speed:1,hurt:0,death:0,fuse:0,pose:1,sky:12,block:3,swing:1,armour:['iron_helmet'],
    sneaking:true,above:2,holding:true,mini:false,seated:true,saddle:true,horse:{spd:100,jmp:30,max:20,temper:50,hp:18}}
  const scene:Extract<Message,{kind:'scene'}>={kind:'scene',seq:1,tick:2,others:[],creatures:[view],sprites:[]}
  const back=decode(encode(scene)) as typeof scene
  expect(back.creatures[0]).toEqual(view)
  const plain={...view,seated:undefined,saddle:undefined}
  delete plain.seated; delete plain.saddle
  expect((decode(encode({...scene,creatures:[plain as CreatureView]})) as typeof scene).creatures[0]).not.toHaveProperty('seated')
})

it('sends a person riding a cart, and carts with an animal in them, as boats and horses are sent',()=>{
  const character:Character={name:'A',seen:1700000000000,position:{x:1,y:2,z:3},yaw:1,pitch:.5,flying:false,selected:3,slots:Array(9).fill(0),
    counts:Array(9).fill(0),ride:{id:7,kind:'cart',coat:'default',hp:3}}
  const start:Extract<Message,{kind:'start'}>={kind:'start',seq:1,build:__GAME__,hostName:'Host',info,spawn:{x:8.5,y:5,z:8.5},id:'friend',character,time:9,
    weather:{active:false,timer:9,strength:0,thunderTimer:9,flash:0}}
  expect(decode(encode(start))).toEqual(start)
  expect(()=>encode({...start,character:{...character,ride:{id:7,kind:'cart',coat:'default',hp:4}}})).toThrow()
  expect(()=>encode({...start,character:{...character,ride:{id:7,kind:'chest_cart' as 'cart',coat:'default',hp:3}}})).toThrow()
})
