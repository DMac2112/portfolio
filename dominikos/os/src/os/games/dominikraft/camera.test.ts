import { describe, expect, it, vi } from 'vitest'
import { B } from './core/blocks'
import { Chunk } from './core/chunk'
import { I, stack } from './core/items'
import { World } from './core/world'
import { airBelow, body, move, SHADOW_DROP } from './core/physics'
import { HOLD_LIFT, playerHandPose, resolveCamera } from './camera'
import { solo } from './solo.test-helper'
import { neutral } from './game'
import { Input } from './input'
import { buildCreatureParts, buildSkinAtlas } from './render/creatures'

function flatWorld() {
  const w = new World(1)
  const c = new Chunk(0, 0)
  c.ids.fill(B.stone, 0, 4 * 256)
  w.attach(c)
  return w
}

describe('B. Third-person camera view', () => {
  it('places the camera 4 blocks behind or in front and pulls in before solid blocks', () => {
    const w = flatWorld()
    const eye = { x: 7.5, y: 5.62, z: 7.5 }

    // Open space: looking north (yaw=0, pitch=0 => forward is -Z)
    const behind = resolveCamera(w, eye, 0, 0, 1)
    expect(behind.distance).toBeCloseTo(4, 2)
    expect(behind.pos.z).toBeCloseTo(11.5, 2)
    expect(behind.yaw).toBe(0)

    const front = resolveCamera(w, eye, 0, 0, 2)
    expect(front.distance).toBeCloseTo(4, 2)
    expect(front.pos.z).toBeCloseTo(3.5, 2)
    expect(front.yaw).toBeCloseTo(Math.PI, 4)

    // Solid wall 2 blocks behind (at z=9) pulls the behind camera in front of the wall
    for (let x = 6; x <= 8; x++) for (let y = 4; y <= 7; y++) w.set(x, y, 9, B.stone)
    const clipped = resolveCamera(w, eye, 0, 0, 1)
    expect(clipped.distance).toBeLessThan(1.5)
    expect(w.get(Math.floor(clipped.pos.x), Math.floor(clipped.pos.y), Math.floor(clipped.pos.z))).toBe(0)
  })

  it('cycles views, persists with the world, and populates playerBody with walk, armour, and hurt', () => {
    const info = { id: 'cam', seed: 3, name: 'Cam', building: false, updated: 0 }
    const spawn = { x: 7.5, y: 4, z: 7.5 }
    const g = solo(info, spawn)
    const c = new Chunk(0, 0)
    c.ids.fill(B.dirt, 0, 4 * 256)
    g.world.attach(c)

    expect(g.view().camera).toBe(0)
    expect(g.view().playerBody).toBeUndefined()

    g.cycleCamera()
    expect(g.view().camera).toBe(1)
    g.data.bag.armour[0] = stack(I.diamond_helmet)
    g.data.bag.armour[1] = stack(I.iron_chestplate)
    g.hurt(4, 'Bump')
    for (let i = 0; i < 6; i++) g.tick({ ...neutral(), forward: 1, pitch: 0.25 })

    const v = g.view()
    expect(v.playerBody).toBeDefined()
    expect(v.playerBody!.kind).toBe('player')
    expect(v.playerBody!.walk).toBeGreaterThan(0.5)
    expect(v.playerBody!.speed).toBeGreaterThan(0.1)
    expect(v.playerBody!.hurt).toBeGreaterThan(0)
    expect(v.playerBody!.armour).toEqual(['diamond_helmet', 'iron_chestplate'])

    // Armour overlays and arm swing emit boxes in CreatureRenderer
    const atlas = buildSkinAtlas()
    expect(atlas.lookup.has('armour:diamond:helmet')).toBe(true)
    expect(atlas.lookup.has('armour:iron:chestplate')).toBe(true)
    const parts = buildCreatureParts({ ...v.playerBody!, swing: 0.5 })
    expect(parts.some(p => p.skinKey === 'armour:diamond:helmet')).toBe(true)
    expect(parts.some(p => p.skinKey === 'armour:iron:chestplate')).toBe(true)

    const restHand = playerHandPose(spawn, 0, 0, 0, 0)
    const swingHand = playerHandPose(spawn, 0, 0, 0, 0.5)
    expect(swingHand.pos.y).toBeGreaterThan(restHand.pos.y)

    // Persists camera choice across save & reload
    g.cycleCamera()
    expect(g.view().camera).toBe(2)
    const copy = solo(info, spawn, structuredClone(g.game.snapshot()))
    expect(copy.view().camera).toBe(2)
  })

  it('keeps the shadow of something in the air on the ground', () => {
    const w = flatWorld()
    const b = body({ x: 7.5, y: 6.5, z: 7.5 })
    expect(airBelow(w, b)).toBeCloseTo(2.5, 3)
    b.y = 40
    expect(airBelow(w, b)).toBeCloseTo(SHADOW_DROP, 3)
    b.y = 4
    move(w, b, { x: 0, y: -0.1, z: 0 })
    expect(b.grounded).toBe(true)
    expect(airBelow(w, b)).toBe(0)
  })

  it('lifts the arm of a player who holds something, and keeps the thing in that hand', () => {
    const g = solo({ id: 'arm', seed: 3, name: 'Arm', building: false, updated: 0 }, { x: 7.5, y: 4, z: 7.5 })
    g.cycleCamera()
    const base = g.view().playerBody!
    const arm = (holding: boolean) => JSON.stringify(buildCreatureParts({ ...base, holding }).filter(p => p.skinKey.includes('arm_r')))
    expect(arm(true)).not.toBe('[]')
    expect(arm(true)).not.toBe(arm(false))
    // In front of the shoulder and below it, on the player's right (+x when looking north).
    const hand = playerHandPose({ x: 0, y: 0, z: 0 }, 0, 0, 0, 0)
    expect(hand.pitch).toBeCloseTo(-HOLD_LIFT, 5)
    expect(hand.pos.x).toBeGreaterThan(0.3)
    expect(hand.pos.z).toBeLessThan(-0.2)
    expect(hand.pos.y).toBeLessThan(1)
  })

  it('maps F5 to the view action in Input', () => {
    const actions: string[] = []
    const stub = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      focus: vi.fn(),
      clientHeight: 600,
    } as unknown as HTMLCanvasElement
    const prevDoc = globalThis.document
    const prevWin = globalThis.window
    if (!prevWin) {
      ;(globalThis as unknown as Record<string, unknown>).window = { addEventListener: vi.fn(), removeEventListener: vi.fn() }
      ;(globalThis as unknown as Record<string, unknown>).document = { addEventListener: vi.fn(), removeEventListener: vi.fn(), exitPointerLock: vi.fn() }
    }
    try {
      const input = new Input(stub, a => actions.push(a))
      input.press('F5')
      expect(actions).toEqual(['view'])
      input.dispose()
    } finally {
      if (!prevWin) {
        ;(globalThis as unknown as Record<string, unknown>).window = prevWin
        ;(globalThis as unknown as Record<string, unknown>).document = prevDoc
      }
    }
  })
})
