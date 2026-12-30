import { expect, it } from 'vitest'
import { Game, type Info } from '../game'
import { Chunk } from '../core/chunk'
import { B } from '../core/blocks'
import type { Character } from '../people'
import { Host } from './host'
import { Friend } from './friend'
import { Pipe } from './pipe'
import { decode, encode, name, type Message } from './wire'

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
    selected:3,slots:Array(9).fill(0),counts:Array(9).fill(0),sneaking:true,fall:2,velocityY:-1,camera:1,
    milestones:{done:['a'],sawNight:true}}
  const weather={active:false,timer:9,strength:0,thunderTimer:9,flash:0}
  const start:Message={kind:'start',seq:1,info,spawn:{x:8.5,y:5,z:8.5},id:'friend',character,time:9,weather}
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
