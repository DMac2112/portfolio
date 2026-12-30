import { describe, expect, it } from 'vitest'
import { Hand, LENS, SHAPES, moved, gripFor, I, B, type HandAction, type Put } from './hand'

const input = (now: number, action: HandAction = null, actionAt = -Infinity, held = 0, reducedMotion = false) =>
  ({ now, action, actionAt, held, walking: 1, reducedMotion })

describe('first person hand', () => {
  it('keeps projected fist and item above the bar and clear of the crosshair at each size and motion', () => {
    for (const [width, height] of [[390,844],[844,390],[768,1024],[1440,900],[1849,1025],[480,300]])
      for (const action of [null,'dig','hit','place','eat'] as HandAction[])
        for (const held of [0,B.stone,I.wood_pickaxe,I.wood_sword,B.torch,I.apple,I.bow]) {
          const hand = new Hand()
          for (let t = 0; t <= 400; t += 10) {
            hand.update(input(t, action, 0, held))
            const boxes: Parameters<Put>[] = []
            hand.draw(width/height, (...box) => boxes.push(box), height)
            boxes.forEach(([at, turn, size, skin], i) => {
              if (i >= SHAPES.fist.length && skin >= 0) return
              for (const x of [-.5,.5]) for (const y of [-.5,.5]) for (const z of [-.5,.5]) {
                const p = moved(at,turn,[x*size[0],y*size[1],z*size[2]])
                const px = p[0]*LENS/(width/height)/-p[2], py = p[1]*LENS/-p[2]
                expect(px).toBeGreaterThanOrEqual(-1.001)
                expect(px).toBeLessThanOrEqual(1.001)
                expect(px * width/height).toBeGreaterThanOrEqual(.199)
                expect(py).toBeLessThanOrEqual(1.001)
                expect(py).toBeGreaterThanOrEqual(-1+2*57/height-.001)
              }
            })
          }
        }
  })
  it('chooses a grip for each kind of held item', () => {
    expect([0, B.stone, I.wood_pickaxe, I.wood_sword, B.torch, I.apple, I.bow].map(gripFor))
      .toEqual(['empty','palm','tool','tool','torch','pinch','bow'])
  })
  it('starts on the next frame and stays continuous when interrupted', () => {
    const hand = new Hand()
    hand.update(input(0))
    const original = {...hand.pose}
    hand.update(input(7,'dig',0))
    expect(hand.pose.y).not.toBe(original.y)
    const prior = {...hand.pose}
    hand.update(input(7,'hit',7))
    expect(hand.pose).toEqual(prior)
  })
  it('keeps a fixed item scale during a stroke and shows the lower handle', () => {
    const hand = new Hand()
    hand.update(input(0, null, -Infinity, I.wood_pickaxe, true))
    const boxes: Parameters<Put>[] = []
    hand.draw(1440/900, (...box) => boxes.push(box), 900)
    const item = boxes.find(box => box[3] < 0)!
    expect(item[2][0]).toBe(.68)
    const extent = (box: Parameters<Put>) => {
      const [at,turn,size] = box
      return [-.5,.5].flatMap(x => [-.5,.5].flatMap(y => [-.5,.5].map(z => {
        const p = moved(at,turn,[x*size[0],y*size[1],z*size[2]])
        return p[1]*LENS/-p[2]
      })))
    }
    expect(Math.min(...extent(item))).toBeLessThan(Math.max(...extent(boxes[0])))
    const size = item[1].slice()
    hand.update(input(55, 'dig', 0, I.wood_pickaxe))
    const next: Parameters<Put>[] = []
    hand.draw(1440/900, (...box) => next.push(box), 900)
    const other = next.find(box => box[3] < 0)!
    const determinant = (m: readonly number[]) => m[0]*(m[4]*m[8]-m[5]*m[7])-m[3]*(m[1]*m[8]-m[2]*m[7])+m[6]*(m[1]*m[5]-m[2]*m[4])
    expect(determinant(other[1])).toBeCloseTo(determinant(size), 8)
    expect(determinant(size)).toBeGreaterThan(.9)
  })
  it('starts the landing dip continuously', () => {
    const a = new Hand(), b = new Hand()
    a.update(input(100)); b.update({...input(100), landingAt:100})
    expect(b.pose.y).toBeCloseTo(a.pose.y, 8)
    b.update({...input(110), landingAt:100})
    a.update(input(110))
    expect(b.pose.y).toBeLessThan(a.pose.y)
  })
  it('swaps within 180 ms, immediately with reduced motion', () => {
    const hand = new Hand()
    hand.update(input(0,null,-Infinity,1))
    hand.update(input(180,null,-Infinity,1))
    expect(hand.held).toBe(1)
    hand.update(input(181,null,-Infinity,256,true))
    expect(hand.held).toBe(256)
  })
})
