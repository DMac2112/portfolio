import { Chunk, index } from '../core/chunk'
import { meshChunk } from '../core/mesh'
import { B } from '../core/blocks'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { BOX_FACES, COAT_VARIANTS, CREATURE_MODELS, CREATURE_NAMES, paintSkin, type CreatureName } from '../art/skins'
import type { CreatureView } from '../creatures/types'
import {
  railHeight,
  buildCreatureParts,
  buildSkinAtlas,
  CreatureRenderer,
  interpolateView,
  lerpAngle,
  lidOf,
  HULLS,
} from './creatures'
import { drawPortrait, renderPortraitPixels, type PortraitCanvas } from './portrait'

function makeView(kind: CreatureName, extra?: Partial<CreatureView>): CreatureView {
  return {
    id: 1,
    kind,
    coat: 'default',
    baby: false,
    tame: false,
    sitting: false,
    sheared: false,
    x: 0,
    y: 0,
    z: -4,
    yaw: 0,
    headYaw: 0,
    headPitch: 0,
    walk: 0,
    speed: 0,
    hurt: 0,
    death: 0,
    fuse: 0,
    pose: 0,
    sky: 15,
    block: 0,
    ...extra,
  }
}

function makeMockGL() {
  let idCounter = 1
  const drawCalls: { mode: number; count: number; instances: number }[] = []
  const createdTextures: number[] = []
  const deletedTextures: number[] = []
  const deletedPrograms: number[] = []

  const gl = {
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    TEXTURE_2D: 0x0de1,
    TEXTURE0: 0x84c0,
    RGBA8: 0x8058,
    RGBA: 0x1908,
    UNSIGNED_BYTE: 0x1401,
    TEXTURE_MAG_FILTER: 0x2800,
    TEXTURE_MIN_FILTER: 0x2801,
    TEXTURE_WRAP_S: 0x2802,
    TEXTURE_WRAP_T: 0x2803,
    NEAREST: 0x2600,
    CLAMP_TO_EDGE: 0x812f,
    ARRAY_BUFFER: 0x8892,
    STATIC_DRAW: 0x88e4,
    DYNAMIC_DRAW: 0x88e8,
    FLOAT: 0x1406,
    DEPTH_TEST: 0x0b71,
    CULL_FACE: 0x0b44,
    BLEND: 0x0be2,
    SRC_ALPHA: 0x0302,
    ONE_MINUS_SRC_ALPHA: 0x0303,
    TRIANGLES: 0x0004,
    drawingBufferWidth: 800,
    drawingBufferHeight: 600,
    createProgram: vi.fn(() => ({ id: idCounter++ })),
    createShader: vi.fn(() => ({ id: idCounter++ })),
    shaderSource: vi.fn(),
    compileShader: vi.fn(),
    attachShader: vi.fn(),
    deleteShader: vi.fn(),
    getShaderParameter: vi.fn(() => true),
    getShaderInfoLog: vi.fn(() => ''),
    linkProgram: vi.fn(),
    getProgramParameter: vi.fn(() => true),
    getProgramInfoLog: vi.fn(() => ''),
    deleteProgram: vi.fn((p: { id: number }) => deletedPrograms.push(p.id)),
    getUniformLocation: vi.fn((_p: unknown, name: string) => ({ name })),
    createTexture: vi.fn(() => {
      const t = { id: idCounter++ }
      createdTextures.push(t.id)
      return t
    }),
    bindTexture: vi.fn(),
    texImage2D: vi.fn(),
    texParameteri: vi.fn(),
    deleteTexture: vi.fn((t: { id: number }) => deletedTextures.push(t.id)),
    createVertexArray: vi.fn(() => ({ id: idCounter++ })),
    bindVertexArray: vi.fn(),
    deleteVertexArray: vi.fn(),
    createBuffer: vi.fn(() => ({ id: idCounter++ })),
    bindBuffer: vi.fn(),
    bufferData: vi.fn(),
    bufferSubData: vi.fn(),
    deleteBuffer: vi.fn(),
    enableVertexAttribArray: vi.fn(),
    vertexAttribPointer: vi.fn(),
    vertexAttribDivisor: vi.fn(),
    useProgram: vi.fn(),
    uniformMatrix3fv: vi.fn(),
    uniform1i: vi.fn(),
    uniform1f: vi.fn(),
    uniform2f: vi.fn(),
    uniform3f: vi.fn(),
    activeTexture: vi.fn(),
    enable: vi.fn(),
    disable: vi.fn(),
    depthMask: vi.fn(),
    colorMask: vi.fn(),
    blendFunc: vi.fn(),
    drawArraysInstanced: vi.fn((mode: number, _first: number, count: number, instances: number) => {
      drawCalls.push({ mode, count, instances })
    }),
  }

  return {
    gl: gl as unknown as WebGL2RenderingContext,
    raw: gl,
    drawCalls,
    createdTextures,
    deletedTextures,
    deletedPrograms,
  }
}

describe('CreatureRenderer and skin atlas', () => {
  it('packs all creature skins and variants into a single 1024x768 atlas', () => {
    const atlas = buildSkinAtlas()
    expect(atlas.width).toBe(1024)
    expect(atlas.height).toBe(768)
    expect(atlas.pixels.length).toBe(1024 * 768 * 4)
    expect(atlas.tileCount).toBeGreaterThan(200)
    expect(atlas.tileCount).toBeLessThanOrEqual(64 * 48)
    expect(atlas.lookup.has('sheep:blue:body')).toBe(true)
    expect(atlas.lookup.has('sheep:sheared:body')).toBe(true)
    expect(atlas.lookup.has('bone_archer:bow')).toBe(true)
  })

  it('the drawing code finds every skin where the sheet has it', () => {
    const { gl, raw } = makeMockGL(), atlas = buildSkinAtlas()
    const renderer = new CreatureRenderer(gl)
    const code = raw.shaderSource.mock.calls.map(c => String(c[1])).join('\n')
    const [, cols, rows] = /atlasUv = .*\/ vec2\((\d+)\.0, (\d+)\.0\)/.exec(code)!
    expect([+cols * 16, +rows * 16]).toEqual([atlas.width, atlas.height])
    renderer.dispose()
  })

  it('interpolates creature state smoothly between ticks including shortest-arc yaw', () => {
    expect(lerpAngle(3.0, -3.0, 0.5)).toBeCloseTo(Math.PI, 2)
    const a = makeView('cow', { x: 0, y: 60, z: 0, yaw: 0.1, walk: 1, hurt: 0 })
    const b = makeView('cow', { x: 2, y: 60, z: 4, yaw: 0.5, walk: 3, hurt: 1 })
    const mid = interpolateView(b, a, 0.5)
    expect(mid.x).toBeCloseTo(1, 5)
    expect(mid.z).toBeCloseTo(2, 5)
    expect(mid.yaw).toBeCloseTo(0.3, 5)
    expect(mid.walk).toBeCloseTo(2, 5)
    expect(mid.hurt).toBeCloseTo(0.5, 5)
  })

  it('articulates walk, head, sitting, sheared, baby big-head, fizzler swell, and tame collar', () => {
    const wildDog = buildCreatureParts(makeView('dog', { tame: false }))
    const tameDog = buildCreatureParts(makeView('dog', { tame: true }))
    expect(wildDog.some((p) => p.part === 'collar')).toBe(false)
    expect(tameDog.some((p) => p.part === 'collar')).toBe(true)

    const adultCow = buildCreatureParts(makeView('cow', { baby: false }))
    const babyCow = buildCreatureParts(makeView('cow', { baby: true }))
    const adultBodyScale = Math.hypot(adultCow[4].matrix[0], adultCow[4].matrix[1], adultCow[4].matrix[2])
    const babyBodyScale = Math.hypot(babyCow[4].matrix[0], babyCow[4].matrix[1], babyCow[4].matrix[2])
    expect(babyBodyScale / adultBodyScale).toBeCloseTo(0.5, 2)
    // Baby head is bigger relative to baby body (~0.75x adult head vs 0.5x body)
    const adultHead = adultCow.find((p) => p.part === 'head')!
    const babyHead = babyCow.find((p) => p.part === 'head')!
    const headRatio =
      Math.hypot(babyHead.matrix[0], babyHead.matrix[1], babyHead.matrix[2]) /
      Math.hypot(adultHead.matrix[0], adultHead.matrix[1], adultHead.matrix[2])
    expect(headRatio).toBeGreaterThan(0.68)

    const sheared = buildCreatureParts(makeView('sheep', { coat: 'red', sheared: true }))
    expect(sheared.find((p) => p.part === 'body')?.skinKey).toBe('sheep:sheared:body')

    const calmFizz = buildCreatureParts(makeView('fizzler', { fuse: 0 }))
    const litFizz = buildCreatureParts(makeView('fizzler', { fuse: 0.85 }))
    const calmW = Math.hypot(calmFizz[4].matrix[0], calmFizz[4].matrix[1], calmFizz[4].matrix[2])
    const litW = Math.hypot(litFizz[4].matrix[0], litFizz[4].matrix[1], litFizz[4].matrix[2])
    expect(litW).toBeGreaterThan(calmW * 1.15)
  })

  it('finds a tile for every box of every coat of the boat and the horse, none sized wrong', () => {
    const atlas = buildSkinAtlas()
    for (const kind of ['boat', 'horse', 'cart', 'chest_cart'] as const) {
      for (const coat of COAT_VARIANTS[kind] ?? ['default']) {
        for (const box of CREATURE_MODELS[kind]) {
          const tiles = atlas.lookup.get(`${kind}:${coat}:${box.name}`)
          expect(tiles, `${kind}:${coat}:${box.name}`).toBeDefined()
          expect(tiles!.length).toBe(6)
          // The tile is the box face's own picture: 16x16 and equal to what the painter makes for it.
          BOX_FACES.forEach((face, i) => {
            const t = tiles![i], col = t & 63, row = t >> 6, want = paintSkin(kind, box.name, face, coat)
            for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
              const o = ((row * 16 + y) * atlas.width + col * 16 + x) * 4
              if (atlas.pixels[o] !== want[(y * 16 + x) * 4] || atlas.pixels[o + 3] !== 255) throw new Error(`${kind}:${coat}:${box.name}:${face} differs`)
            }
          })
        }
      }
    }
  })

  it('every part a boat, horse or seated player draws has a skin in the atlas', () => {
    const atlas = buildSkinAtlas()
    const views = [
      makeView('boat', { coat: 'birch' }), makeView('horse', { coat: 'dun', saddle: true, walk: 3, speed: 1 }),
      makeView('horse', { coat: 'piebald', baby: true }), makeView('player', { seated: true }), makeView('cart'), makeView('chest_cart'),
    ]
    for (const v of views) for (const p of buildCreatureParts(v)) expect(atlas.lookup.has(p.skinKey), p.skinKey).toBe(true)
  })

  it('the boat has no legs to move and the horse swings its four like the other animals', () => {
    const rot = (parts: ReturnType<typeof buildCreatureParts>, name: string) => parts.find(p => p.part === name)!.matrix[6]
    const boatStill = buildCreatureParts(makeView('boat', { coat: 'oak' })), boatRun = buildCreatureParts(makeView('boat', { coat: 'oak', walk: 2, speed: 1 }))
    expect(boatRun.map(p => Array.from(p.matrix))).toEqual(boatStill.map(p => Array.from(p.matrix)))
    const still = buildCreatureParts(makeView('horse', { coat: 'dun' })), run = buildCreatureParts(makeView('horse', { coat: 'dun', walk: 0.8, speed: 1 }))
    for (const leg of ['leg_fr', 'leg_fl', 'leg_br', 'leg_bl']) expect(rot(run, leg)).not.toBeCloseTo(rot(still, leg), 3)
    expect(rot(run, 'leg_fr')).toBeCloseTo(-rot(run, 'leg_fl'), 5)
    expect(rot(run, 'leg_fr')).toBeCloseTo(rot(run, 'leg_bl'), 5)
  })

  it('keeps the water out of a boat: a lid as high as its sides, drawn without colour', () => {
    const { gl, raw, drawCalls } = makeMockGL(), parts = buildCreatureParts(makeView('boat', { coat: 'oak' }))
    const span = (m: Float32Array) => [m[13] - m[5] / 2, m[13] + m[5] / 2]
    const floor = parts.find(p => p.part === 'floor')!.matrix, side = parts.find(p => p.part === 'side_l')!.matrix, lid = lidOf(floor.slice())
    expect(span(lid)[0]).toBeCloseTo(span(floor)[0], 5)
    expect(span(lid)[1]).toBeCloseTo(span(side)[1], 5)
    const camera = { eye: { x: 0, y: 2, z: 0 }, yaw: 0, pitch: 0, fov: 70, aspect: 1 }, day = { day: .25, distance: 8, underwater: false, time: 1 }
    const masks = () => raw.colorMask.mock.calls.map(c => (c as unknown[])[0])
    new CreatureRenderer(gl).draw([makeView('pig')], undefined, 1, camera, day)
    expect(masks()).toEqual([])
    drawCalls.length = 0
    new CreatureRenderer(gl).draw([makeView('boat', { coat: 'oak' }), makeView('boat', { id: 2, coat: 'birch', x: 3 })], undefined, 1, camera, day)
    expect(masks()).toEqual([false, true])
    expect(drawCalls[1].instances).toBe(2)
  })

  it('keeps the water out of carts: a lid as high as the tub rim, no bob, one lid per cart', () => {
    for (const kind of ['cart', 'chest_cart'] as const) {
      const parts = buildCreatureParts(makeView(kind)), run = buildCreatureParts(makeView(kind, { walk: 2, speed: 1 }))
      expect(run.map(p => Array.from(p.matrix))).toEqual(parts.map(p => Array.from(p.matrix)))
      const span = (m: Float32Array) => [m[13] - m[5] / 2, m[13] + m[5] / 2]
      const floor = parts.find(p => p.part === 'floor')!.matrix, wall = parts.find(p => p.part === 'side_l')!.matrix
      const lid = lidOf(floor.slice(), HULLS[kind])
      expect(span(lid)[0]).toBeCloseTo(span(floor)[0], 5)
      expect(span(lid)[1]).toBeCloseTo(span(wall)[1], 5)
    }
    const { gl, raw } = makeMockGL(), camera = { eye: { x: 0, y: 2, z: 0 }, yaw: 0, pitch: 0, fov: 70, aspect: 1 }, day = { day: .25, distance: 8, underwater: false, time: 1 }
    new CreatureRenderer(gl).draw([makeView('cart'), makeView('chest_cart', { id: 2, x: 3 })], undefined, 1, camera, day)
    expect(raw.colorMask.mock.calls.map(c => (c as unknown[])[0])).toEqual([false, true])
  })

  it('draws the saddle on a horse only when it wears one', () => {
    const names = (saddle: boolean) => buildCreatureParts(makeView('horse', { coat: 'dun', saddle })).map(p => p.part)
    for (const n of ['saddle', 'cantle', 'pommel', 'stirrup_r', 'stirrup_l']) {
      expect(names(false)).not.toContain(n)
      expect(names(true)).toContain(n)
    }
    expect(names(true).length).toBeGreaterThan(names(false).length)
  })

  it('a seated player sits: thighs forward, shins down, only for seated players', () => {
    const stand = buildCreatureParts(makeView('player')), sit = buildCreatureParts(makeView('player', { seated: true }))
    const part = (ps: typeof stand, n: string) => ps.find(p => p.part === n)
    expect(part(stand, 'leg_r')).toBeDefined()
    expect(part(stand, 'thigh_r')).toBeUndefined()
    expect(part(sit, 'leg_r')).toBeUndefined()
    // thigh: the box's long axis (local y) points forward (+z in the model), shin's stays down
    const m = part(sit, 'thigh_r')!.matrix, s = part(sit, 'shin_r')!.matrix
    expect(Math.abs(m[6])).toBeGreaterThan(Math.abs(m[5]) * 20 / 5)
    expect(Math.abs(s[5])).toBeGreaterThan(Math.abs(s[6]) * 20)
    // everything of the body drops to the seat, the arms stay as they are
    expect(part(sit, 'body')!.matrix[13]).toBeLessThan(part(stand, 'body')!.matrix[13])
    const armRot = (ps: typeof stand) => part(ps, 'arm_r')!.matrix[6]
    expect(armRot(sit)).toBeCloseTo(armRot(stand), 6)
    // another kind of creature ignores the flag
    const cow = buildCreatureParts(makeView('cow')), cowSeated = buildCreatureParts(makeView('cow', { seated: true }))
    expect(cowSeated.map(p => Array.from(p.matrix))).toEqual(cow.map(p => Array.from(p.matrix)))
    // sneaking or asleep players are not forced into a seat pose that hides their legs
    expect(buildCreatureParts(makeView('player', { seated: true, pose: 1 })).some(p => p.part === 'leg_r')).toBe(true)
  })

  it('draws 30 creatures in at most 3 draw calls with 1 texture, and handles restore + dispose', () => {
    const { gl, drawCalls, createdTextures, deletedTextures, deletedPrograms } = makeMockGL()
    const renderer = new CreatureRenderer(gl)
    expect(createdTextures.length).toBe(1)

    const views: CreatureView[] = []
    for (let i = 0; i < 30; i++) {
      const kind = CREATURE_NAMES[1 + (i % (CREATURE_NAMES.length - 1))]
      views.push(
        makeView(kind, {
          id: i + 1,
          x: (i % 6) * 2 - 5,
          y: 0,
          z: -5 - Math.floor(i / 6) * 2,
          walk: i * 0.6,
          speed: 0.8,
        }),
      )
    }

    renderer.draw(
      views,
      views,
      0.5,
      { eye: { x: 0, y: 2, z: 4 }, yaw: 0, pitch: -0.1, fov: 70, aspect: 4 / 3 },
      { day: 0.25, distance: 8, underwater: false, time: 1.2 },
    )

    expect(drawCalls.length).toBeGreaterThanOrEqual(1)
    expect(drawCalls.length).toBeLessThanOrEqual(3)
    expect(drawCalls[0].instances).toBeGreaterThan(150) // 30 creatures batched in 1 instanced box call
    expect(drawCalls.at(-1)!.instances).toBe(30) // 30 round shadows in 1 instanced shadow call

    // Context lost & restored
    drawCalls.length = 0
    renderer.restore(gl)
    expect(createdTextures.length).toBe(2)
    renderer.draw(
      views.slice(0, 5),
      undefined,
      1,
      { eye: { x: 0, y: 2, z: 4 }, yaw: 0, pitch: 0, fov: 70 },
      { day: 0.75, distance: 6, underwater: true },
    )
    expect(drawCalls.length).toBe(2)

    renderer.dispose()
    expect(deletedTextures.length).toBe(1)
    expect(deletedPrograms.length).toBe(2)
  })
})

describe('2D player portrait (drawPortrait)', () => {
  it('draws Dominik looking toward the mouse and overlays material-coloured armour', () => {
    const leftPx = renderPortraitPixels(80, 110, { x: -0.9, y: -0.4 }, [])
    const rightPx = renderPortraitPixels(80, 110, { x: 0.9, y: 0.4 }, [])
    const armedPx = renderPortraitPixels(
      80,
      110,
      { x: 0, y: 0 },
      ['diamond_helmet', 'iron_chestplate', 'gold_leggings', 'leather_boots'],
    )
    const bareCenterPx = renderPortraitPixels(80, 110, { x: 0, y: 0 }, [])

    const countOpaque = (buf: Uint8ClampedArray) => {
      let n = 0
      for (let i = 3; i < buf.length; i += 4) if (buf[i] === 255) n++
      return n
    }
    const diffPixels = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
      let d = 0
      for (let i = 0; i < a.length; i += 4) {
        if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 20) d++
      }
      return d
    }

    expect(countOpaque(bareCenterPx)).toBeGreaterThan(800)
    expect(diffPixels(leftPx, rightPx)).toBeGreaterThan(200)
    expect(diffPixels(bareCenterPx, armedPx)).toBeGreaterThan(400)

    // Verify drawPortrait works against a 2D canvas mock
    const putImageData = vi.fn()
    const clearRect = vi.fn()
    const mockCanvas: PortraitCanvas = {
      width: 64,
      height: 88,
      getContext: () => ({
        clearRect,
        createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) } as ImageData),
        putImageData,
      }),
    }
    drawPortrait(mockCanvas, { x: 0.3, y: -0.2 }, ['gold_helmet', 'diamond_chestplate'])
    expect(clearRect).toHaveBeenCalledWith(0, 0, 64, 88)
    expect(putImageData).toHaveBeenCalledTimes(1)
  })

  it('contains zero forbidden words in our render/ files', () => {
    const dir = path.dirname(fileURLToPath(import.meta.url))
    const banned = [
      'bWluZWNyYWZ0',
      'bW9qYW5n',
      'Y3JlZXBlcg==',
      'c3RldmU=',
      'bmV0aGVy',
      'ZW5kZXI=',
      'cmVkc3RvbmU=',
    ].map((s) => Buffer.from(s, 'base64').toString('utf8'))
    const re = new RegExp(`\\b(${banned.join('|')})\\b|${banned[0]}|${banned[1]}`, 'i')
    for (const file of ['creatures.ts', 'portrait.ts', 'creatures.test.ts']) {
      const content = fs.readFileSync(path.join(dir, file), 'utf8')
      expect(re.test(content), `forbidden word in ${file}`).toBe(false)
    }
  })
})

it('rests both axles on the mesh, including each end of a climb',()=>{
  for(const [m,x,z] of [[2,1,0],[3,-1,0],[4,0,-1],[5,0,1]]) {
    const c=new Chunk(0,0)
    for(const n of [-1,0,1]) {
      const i=index(5+n*x,n===1?6:5,5+n*z)
      c.ids[i]=B.rail
      c.meta[i]=n?Math.abs(x):m
    }
    const a=meshChunk(c).cutout
    const path=(t:number)=>5+1/16+Math.min(1,Math.max(0,t+.5))
    const height=(p:number,y:number,q:number)=>railHeight(a,p,y,q)
    for(const sign of [-1,1]) for(const t of [-1,-.5,-.4,0,.4,.5,1]) {
      const pos={x:5.5+x*t,y:path(t),z:5.5+z*t}
      const yaw=Math.atan2(sign*x,-sign*z)
      for(const kind of ['cart','chest_cart'] as const) {
        const parts=buildCreatureParts(makeView(kind,{...pos,yaw}),pos,0,height)
        for(const {part,matrix:r} of parts) if(part.startsWith('wheel')) {
          const s=(r[12]-.5*r[4]-5.5)*x+(r[14]-.5*r[6]-5.5)*z
          expect(r[13]-.5*r[5]).toBeCloseTo(path(s),2)
        }
      }
      for(const kind of ['player','cow'] as const) {
        const v=makeView(kind,{...pos,y:pos.y+(kind==='cow' ? .15 : .3),seated:true,yaw:0})
        const r=buildCreatureParts(v,v,0,height).find(p=>p.part==='head')!.matrix
        if(!t) {
          expect((r[4]*x+r[6]*z)/r[5]).toBeCloseTo(-1)
          const flat=buildCreatureParts(v).find(p=>p.part==='head')!.matrix
          const forward=(flat[12]-pos.x)*x+(flat[14]-pos.z)*z
          expect(r[13]-pos.y).toBeCloseTo((forward+flat[13]-pos.y)/Math.SQRT2)
        }
      }
      const air={...pos,y:pos.y+2}
      expect(buildCreatureParts(makeView('cart',{...air,yaw}),air,0,height)[0].matrix[9]).toBe(0)
    }
  }
})
