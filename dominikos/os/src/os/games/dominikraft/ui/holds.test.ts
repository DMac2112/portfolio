import { describe, expect, it } from 'vitest'
import { Pad, type Box } from './holds'

const box:Box={left:100,top:200,width:168,height:168}
const at=(c:number,r:number)=>[100+c*56+28,200+r*56+28] as const
const U=at(1,0),L=at(0,1),M=at(1,1),R=at(2,1),D=at(1,2),UL=at(0,0),UR=at(2,0)

function setup() {
  const log:string[]=[], down=new Set<string>()
  const pad=new Pad({press:c=>{ log.push('+'+c); down.add(c) },release:c=>{ log.push('-'+c); down.delete(c) }})
  return {pad,log,down}
}

describe('touch arrows', () => {
  it('slides from up to right without lifting', () => {
    const {pad,log,down}=setup()
    pad.down(1,...U,box)
    expect([...down]).toEqual(['KeyW'])
    pad.move(1,...UR,box)
    expect([...down].sort()).toEqual(['KeyD','KeyW'])
    pad.move(1,...R,box)
    expect([...down]).toEqual(['KeyD'])
    expect(log).toEqual(['+KeyW','+KeyD','-KeyW'])
    pad.up(1)
    expect(down.size).toBe(0)
  })
  it('only has the up diagonals while up is held', () => {
    const {pad,down}=setup()
    pad.down(1,...UL,box)
    expect(down.size).toBe(0)
    expect(pad.corners).toBe(false)
    pad.down(2,...U,box)
    expect(pad.corners).toBe(true)
    pad.move(2,...UL,box)
    expect([...down].sort()).toEqual(['KeyA','KeyW'])
  })
  it('keeps a key held while a second finger is on it and the first lifts', () => {
    const {pad,log,down}=setup()
    pad.down(1,...D,box)
    pad.down(2,...D,box)
    expect(log).toEqual(['+KeyS'])
    pad.up(1)
    expect(down.has('KeyS')).toBe(true)
    pad.up(2)
    expect(down.has('KeyS')).toBe(false)
    expect(log).toEqual(['+KeyS','-KeyS'])
  })
  it('releases when the finger leaves, is cancelled, or the page loses focus', () => {
    const {pad,down}=setup()
    pad.down(1,...L,box)
    pad.move(1,box.left-30,box.top+80,box)
    expect(down.size).toBe(0)
    pad.move(1,...L,box)
    expect(down.has('KeyA')).toBe(true)
    pad.up(1)
    pad.up(1)
    expect(down.size).toBe(0)
    pad.down(3,...U,box)
    pad.press(4,'Space')
    pad.clear()
    expect(down.size).toBe(0)
  })
  it('latches sneak on a double tap and lets go on the next tap', () => {
    const {pad,down}=setup()
    pad.down(1,...M,box,1000); pad.up(1)
    expect(down.size).toBe(0)
    pad.down(2,...M,box,1200)
    expect(pad.latched).toBe(true)
    pad.up(2)
    expect(down.has('ShiftLeft')).toBe(true)
    pad.down(3,...M,box,3000)
    expect(pad.latched).toBe(false)
    pad.up(3)
    expect(down.has('ShiftLeft')).toBe(false)
  })
  it('does not latch when the taps are slow', () => {
    const {pad,down}=setup()
    pad.down(1,...M,box,1000); pad.up(1)
    pad.down(2,...M,box,1500); pad.up(2)
    expect(down.size).toBe(0)
  })
  it('sends two Space presses for a double tap on jump', () => {
    const {pad,log}=setup()
    pad.press(1,'Space'); pad.release(1)
    pad.press(2,'Space'); pad.release(2)
    expect(log).toEqual(['+Space','-Space','+Space','-Space'])
  })
  it('shares sneak between the middle square and the fly-down button', () => {
    const {pad,down}=setup()
    pad.down(1,...M,box)
    pad.press(2,'ShiftLeft')
    pad.up(1)
    expect(down.has('ShiftLeft')).toBe(true)
    pad.release(2)
    expect(down.has('ShiftLeft')).toBe(false)
  })
})
