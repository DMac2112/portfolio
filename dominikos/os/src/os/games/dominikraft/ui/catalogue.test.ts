import { describe, expect, it } from 'vitest'
import { B } from '../core/blocks'
import { I, ITEMS } from '../core/items'
import { recipes } from '../core/recipes'
import { blockList, findPieces } from './catalogue'

const names = () => blockList().map(t => t.name)

describe('building list and search', () => {
  it('puts the families beside their relatives', () => {
    const n = names(), at = (s: string) => n.indexOf(s)
    expect(at('Black wool')).toBeGreaterThan(at('White wool'))
    expect(at('Light grey wool')).toBe(at('Black wool') + 1)
    expect(at('Pink wool')).toBe(at('Light grey wool') + 7)
    expect(at('White carpet')).toBe(at('Pink wool') + 1)
    expect(at('White glass')).toBe(at('Iron bars') + 1)
    expect(at('White glass pane')).toBe(at('Pink glass') + 1)
    expect(at('Sunset hill picture')).toBe(at('Ladder') + 1)
  })
  it('gives every kind its own plain name', () => {
    expect(new Set(names()).size).toBe(names().length)
    for (const t of ITEMS.filter(t => t && t.id >= 335)) expect(t.name, t.key).toMatch(/^[A-Z][a-z ]+$/)
    expect(ITEMS[I.red_glass]?.name).toBe('Red glass')
    expect(ITEMS[I.red_glass]?.block).toBe(B.coloured_glass)
  })
  it('search finds the new things', () => {
    const f = (q: string, items = false) => findPieces(q, items).map(t => t.name)
    expect(f('red')).toEqual(expect.arrayContaining(['Red glass', 'Red wool', 'Red carpet', 'Red glass pane']))
    expect(f('carpet').length).toBe(16)
    expect(f('picture').length).toBe(8)
    expect(f('pink glass')).toEqual(['Pink glass', 'Pink glass pane'])
    expect(f('dye').length).toBe(16)
    expect(f('dye', true).length).toBe(16)
    expect(f('').length).toBe(blockList().length)
  })
  it('recipes name every new result', () => {
    for (const w of ['Pink dye', 'Pink wool', 'Pink glass', 'Pink glass pane', 'Pink carpet', 'Sunset hill picture'])
      expect(recipes.some(r => ITEMS[r.result.id].name === w), w).toBe(true)
  })
  it('offers boats, saddle, compass, clock, paper and empty map but not the filled map', () => {
    const items = findPieces('', true).map(t => t.name)
    expect(items).toEqual(expect.arrayContaining(['Oak boat', 'Birch boat', 'Spruce boat', 'Saddle', 'Compass', 'Clock', 'Paper', 'Empty map']))
    expect(items).not.toContain('Map')
    expect(findPieces('map', false).map(t => t.name)).toEqual(['Empty map'])
    expect(ITEMS[I.map].name).toBe('Map')
  })
  it('the recipe book lists boats, saddle, compass, clock, paper and empty map', () => {
    for (const w of ['Oak boat', 'Birch boat', 'Spruce boat', 'Saddle', 'Compass', 'Clock', 'Paper', 'Empty map'])
      expect(recipes.some(r => ITEMS[r.result.id].name === w), w).toBe(true)
    expect(recipes.some(r => r.result.id === I.map)).toBe(false)
  })
})
