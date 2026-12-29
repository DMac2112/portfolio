import { describe, expect, it, vi } from 'vitest'
import { B } from './core/blocks'
import { Chunk } from './core/chunk'
import { I, stack } from './core/items'
import { World } from './core/world'
import { playerHandPose, resolveCamera } from './camera'
import { Game, neutral } from './game'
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
    const g = new Game(info, spawn)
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
    const copy = new Game(info, spawn, structuredClone(g.snapshot()))
    expect(copy.view().camera).toBe(2)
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
