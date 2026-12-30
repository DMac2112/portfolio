import { describe, expect, it, vi } from 'vitest'
import { arrival, dates, keepFile, playersLine, whyText, worldOf, type KeepSteps } from './worldflow'

const dom={id:'dominik',name:'Dominik'}
describe('arrival',()=>{
  it('goes straight in with a character',()=>expect(arrival([{id:'dominik',name:'Dominik'}],dom)).toBe('in'))
  it('asks when only Guest has played',()=>expect(arrival([{id:'guest',name:'Guest'}],dom)).toBe('ask'))
  it('welcomes when nobody has',()=>expect(arrival([{id:'ann',name:'Ann'}],dom)).toBe('welcome'))
  it('lets Guest in with Guest',()=>expect(arrival([{id:'guest',name:'Guest'}],{id:'guest',name:'Guest'})).toBe('in'))
  it('plays an unusable name as Guest',()=>{
    expect(arrival([{id:'guest',name:'Guest'}],{id:'x',name:'  '})).toBe('in')
    expect(arrival([],{id:'x',name:'  '})).toBe('welcome')
  })
})
const blob=new Blob(['x'])
function steps(over:Partial<KeepSteps>={}) {
  const s={
    saved:vi.fn(async()=>true), make:vi.fn(async()=>({blob,name:'W.dominikraft'})),
    give:vi.fn(async():Promise<'saved'>=>'saved'), made:vi.fn(async()=>true),...over,
  }
  return s as typeof s & KeepSteps
}
describe('keepFile',()=>{
  it('succeeds after saved',async()=>{
    const s=steps()
    expect(await keepFile(s)).toEqual({state:'done',how:'saved',name:'W.dominikraft'})
    expect(s.made).toHaveBeenCalledOnce()
  })
  it('succeeds after shared',async()=>{
    expect(await keepFile(steps({give:async()=>'shared'}))).toMatchObject({state:'done',how:'shared'})
  })
  it('cancelled leaves the wall',async()=>{
    const s=steps({give:async()=>'cancelled'})
    expect(await keepFile(s)).toEqual({state:'cancelled'})
    expect(s.made).not.toHaveBeenCalled()
  })
  it('again keeps the file and the second tap only gives',async()=>{
    const s=steps({give:vi.fn().mockResolvedValueOnce('again').mockResolvedValueOnce('saved')})
    const first=await keepFile(s)
    expect(first.state).toBe('again')
    if (first.state!=='again') return
    expect(s.made).not.toHaveBeenCalled()
    expect(await keepFile(s,first.held)).toMatchObject({state:'done'})
    expect(s.saved).toHaveBeenCalledOnce()
    expect(s.make).toHaveBeenCalledOnce()
    expect(s.give).toHaveBeenCalledTimes(2)
  })
  it('fails when saving says false',async()=>{
    const s=steps({saved:async()=>false})
    expect(await keepFile(s)).toEqual({state:'failed'})
    expect(s.make).not.toHaveBeenCalled()
  })
  it('fails when each step throws',async()=>{
    const boom=async()=>{ throw new Error('x') }
    expect(await keepFile(steps({saved:boom}))).toEqual({state:'failed'})
    expect(await keepFile(steps({make:boom}))).toEqual({state:'failed'})
    const g=steps({give:boom})
    expect(await keepFile(g)).toEqual({state:'failed'})
    expect(g.made).not.toHaveBeenCalled()
    expect(await keepFile(steps({made:boom}))).toEqual({state:'failed'})
  })
  it('fails when the game does not confirm',async()=>{
    expect(await keepFile(steps({made:async()=>false}))).toEqual({state:'failed'})
  })
})
describe('texts',()=>{
  it('adds time of day only on the same day',()=>{
    const a=new Date(2026,0,5,9,5).getTime(), b=new Date(2026,0,5,18,30).getTime(), c=new Date(2026,0,9,9,5).getTime()
    const same=dates(a,b,'en-GB')
    expect(same[0]).toMatch(/09:05/); expect(same[1]).toMatch(/18:30/)
    expect(dates(a,c,'en-GB')[0]).not.toMatch(/:/)
  })
  it('lists players',()=>{
    const p=(n:string)=>({id:n,name:n})
    expect(playersLine([p('A')])).toBe('')
    expect(playersLine([p('Dominik'),p('Guest')])).toBe('Dominik, Guest')
    expect(playersLine([p('A'),p('B'),p('C')])).toBe('A, B, C')
    expect(playersLine([p('A'),p('B'),p('C'),p('D'),p('E')])).toBe('A, B, C and 2 more')
  })
  it('names problems',()=>{
    expect(whyText('damaged')).toBe('This file is damaged.')
    expect(whyText('newer')).toMatch(/newer version/)
    expect(whyText('missing')).toBe('That did not work. Try again.')
    expect(whyText('no-room')).toMatch(/enough room/)
  })
  it('strips the extension',()=>expect(worldOf('My world.dominikraft')).toBe('My world'))
})
