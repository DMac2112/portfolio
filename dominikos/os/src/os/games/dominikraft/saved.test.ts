import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Session } from './session'

// Only the waiting part of Session: no canvas, no worker.
function fake() {
  const sent:unknown[]=[]
  const s=Object.assign(Object.create(Session.prototype),{
    tag:0,saving:new Map(),making:new Set(),pool:{send:(job:unknown)=>sent.push(job)},event:vi.fn(),
    finished:false,
  }) as unknown as Pick<Session,'saved'|'fileMade'> & {receive:(r:unknown)=>void}
  return {s,sent}
}
beforeEach(()=>{ vi.useFakeTimers() })
afterEach(()=>{ vi.useRealTimers() })

it('says true only for the save that was asked for, not an earlier one still under way',async()=>{
  const {s,sent}=fake()
  const answer=vi.fn()
  void s.saved().then(answer)
  expect(sent).toEqual([{type:'save',tag:1}])
  s.receive({type:'saved',tags:[]})
  await vi.advanceTimersByTimeAsync(10)
  expect(answer).not.toHaveBeenCalled()
  s.receive({type:'saved',tags:[1]})
  await vi.advanceTimersByTimeAsync(0)
  expect(answer).toHaveBeenCalledWith(true)
})

it('says false when that save fails, and after 15 seconds of silence',async()=>{
  const {s}=fake()
  const failed=s.saved(), silent=s.saved()
  s.receive({type:'failed',tags:[1]})
  expect(await failed).toBe(false)
  const answer=vi.fn()
  void silent.then(answer)
  await vi.advanceTimersByTimeAsync(14000)
  expect(answer).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1100)
  expect(answer).toHaveBeenCalledWith(false)
})

it('tells the game a file was made and hears back',async()=>{
  const {s,sent}=fake()
  const made=s.fileMade()
  expect(sent).toEqual([{type:'open'}])
  s.receive({type:'opened'})
  expect(await made).toBe(true)
  const lost=s.fileMade()
  s.receive({type:'failed',tags:[]})
  expect(await lost).toBe(false)
})
