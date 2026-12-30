import { expect, it } from 'vitest'
import { ITEM_NAMES } from '../art/icons'
import { B, BLOCKS } from './blocks'
import { I, ITEMS, slots, stack } from './items'
import { match, plan, recipes } from './recipes'
import { act, ARM, bag, BOX, GRID, RESULT } from './inventory'
import { fire, furnace, smelt } from './furnace'

const noDrop=()=>{throw new Error('Unexpected overflow')}
it('preserves every block id and registers all icons once above byte range',()=>{
  BLOCKS.forEach(({id,key})=>expect(ITEMS[id].key).toBe(key))
  ITEM_NAMES.forEach((key,i)=>expect(I[key]).toBe(256+i))
  expect(ITEMS[I.wheat].id).not.toBe(B.wheat)
  expect(new Set(recipes.map(r=>r.result.id+':'+r.cells.map(c=>c.join('.')).join(',')+r.width)).size).toBe(recipes.length)
})
for (const [recipe,r] of recipes.entries()) it('makes '+ITEMS[r.result.id].name+' by hand and from the book',()=>{
  expect(r.result.id).toBeGreaterThan(0)
  expect(r.cells.length).toBe(r.width*r.height)
  for (const choices of r.cells) for (const id of choices) expect(ITEMS[id]).toBeDefined()
  for (const size of [2,3]) {
    const b=bag()
    b.grid=slots(size*size)
    r.cells.filter(c=>c[0]).forEach((choices,i)=>b.pack[i]=stack(choices.at(-1)!))
    if (r.width>size || r.height>size) {
      expect(plan(r,b.pack,size)).toBeUndefined()
      continue
    }
    const grid=slots(size*size)
    r.cells.forEach(([id],i)=>{
      const x=size-1-i%r.width,y=size-r.height+Math.floor(i/r.width)
      grid[x+size*y]=stack(id)
    })
    expect(match(r.loose?grid.reverse():grid)).toBe(r)
    act(b,{kind:'fill',recipe},noDrop)
    expect(match(b.grid)).toBe(r)
    act(b,{kind:'click',index:RESULT},noDrop)
    expect(b.cursor).toEqual(r.result)
    // a milk bucket in the recipe comes back as an empty bucket
    expect([...b.pack,...b.grid].filter(s=>s.id).map(s=>s.id)).toEqual(r.cells.some(c=>c.includes(I.milk_bucket))?[I.bucket]:[])
  }
})
it('rejects stray ingredients, wrong shapes and partial fills without taking anything',()=>{
  const b=bag()
  b.grid=[stack(I.oak_planks),stack(),stack(I.spruce_planks),stack()]
  expect(match(b.grid)?.result).toEqual(stack(I.stick,4))
  b.grid[1]=stack(I.dirt)
  expect(match(b.grid)).toBeUndefined()
  const before=structuredClone(b)
  act(b,{kind:'fill',recipe:recipes.findIndex(r=>r.result.id===I.crafting_table)},noDrop)
  expect(b).toEqual(before)
})
it('takes the larger half, puts one, spreads evenly, gathers and swaps with a hotbar key',()=>{
  const b=bag([B.dirt],[15])
  act(b,{kind:'click',index:0,right:true},noDrop)
  expect(b.cursor.count).toBe(8)
  act(b,{kind:'click',index:1,right:true},noDrop)
  act(b,{kind:'spread',indices:[1,1,2,3,ARM,RESULT],right:false},noDrop)
  expect(b.pack.slice(0,4).map(s=>s.count)).toEqual([7,3,2,2])
  expect(b.cursor.count).toBe(1)
  act(b,{kind:'gather',index:3},noDrop)
  expect(b.cursor.count).toBe(15)
  act(b,{kind:'click',index:10},noDrop)
  act(b,{kind:'swap',index:10,hot:8},noDrop)
  expect(b.pack[8]).toEqual(stack(B.dirt,15))
})
it('moves to armour and chests, drops one, and returns cursor and ingredients',()=>{
  const b=bag([I.iron_boots,I.oak_log],[1,3])
  act(b,{kind:'shift',index:0},noDrop)
  expect(b.armour[3].id).toBe(I.iron_boots)
  b.chest=slots(27)
  act(b,{kind:'shift',index:1},noDrop)
  act(b,{kind:'drop',index:BOX},s=>expect(s).toEqual(stack(I.oak_log)))
  act(b,{kind:'click',index:BOX},noDrop)
  act(b,{kind:'click',index:GRID,right:true},noDrop)
  act(b,{kind:'close'},noDrop)
  expect(b.pack[0]).toEqual(stack(I.oak_log,2))
  expect(b.cursor.id).toBe(0)
})
it('shift crafts full batches and never consumes ingredients for an output that cannot fit',()=>{
  const b=bag()
  b.grid[0]=stack(I.oak_log,19)
  act(b,{kind:'shift',index:RESULT},noDrop)
  expect(b.pack[0].count).toBe(64)
  expect(b.pack[1].count).toBe(12)
  b.grid[0]=stack(I.oak_log)
  b.cursor=stack(I.oak_planks,62)
  act(b,{kind:'click',index:RESULT},noDrop)
  expect(b.grid[0].count).toBe(1)
})
it('smelts eight items per coal, 200 ticks each, with protected output',()=>{
  const b=bag([I.iron_ore,I.coal],[9,1]),f=b.kiln=furnace()
  for (const index of [0,1]) act(b,{kind:'shift',index},noDrop)
  for (let i=0;i<199;i++) fire(f)
  expect(f.slots[2].id).toBe(0)
  fire(f)
  expect(f.slots[2]).toEqual(stack(I.iron_ingot))
  for (let i=0;i<1500;i++) fire(f)
  expect(f.slots[2].count).toBe(8)
  b.cursor=stack(I.stick)
  act(b,{kind:'click',index:BOX+2},noDrop)
  expect(f.slots[2].count).toBe(8)
})
it('returns a bucket, resets changed inputs, supports meats, stone, clay, sand and logs',()=>{
  const f=furnace()
  f.slots[0]=stack(I.beef)
  f.slots[1]=stack(I.lava_bucket)
  fire(f)
  expect(f.slots[1]).toEqual(stack(I.bucket))
  f.slots[0]=stack(I.sand)
  fire(f)
  expect(f.cook).toBe(1)
  expect([I.beef,I.clay,I.sand,I.birch_log,I.cobblestone].map(smelt))
    .toEqual([I.cooked_beef,I.bricks,I.glass,I.charcoal,I.stone])
})
