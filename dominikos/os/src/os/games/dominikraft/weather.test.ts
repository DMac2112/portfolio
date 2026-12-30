import { describe, expect, it, vi } from 'vitest'
import { B } from './core/blocks'
import { Chunk } from './core/chunk'
import { random } from './core/noise'
import { body } from './core/physics'
import { randomTick } from './core/simulation'
import {
  CLEAR_MAX,
  CLEAR_MIN,
  initialWeather,
  precipitationAt,
  precipitationForBiome,
  RAIN_MAX,
  RAIN_MIN,
  tickWeather,
} from './core/weather'
import { World } from './core/world'
import { Creatures, type CreatureHooks, type SavedCreature } from './creatures'
import { solo } from './solo.test-helper'
import { neutral } from './game'
import { ROOF_SPAN, WeatherRenderer, type WeatherFrame } from './render/weather'

function makeHooks(): CreatureHooks {
  return { hurtPlayer: vi.fn(), drop: vi.fn(), shoot: vi.fn(), explode: vi.fn(), sound: vi.fn() }
}

function makeMockGL() {
  const draws: number[] = []
  const gl = {
    VERTEX_SHADER: 0x8b31, FRAGMENT_SHADER: 0x8b30, COMPILE_STATUS: 0x8b81, LINK_STATUS: 0x8b82,
    TEXTURE_2D: 0x0de1, TEXTURE0: 0x84c0, RGBA8: 0x8058, RGBA: 0x1908, UNSIGNED_BYTE: 0x1401,
    TEXTURE_MAG_FILTER: 0x2800, TEXTURE_MIN_FILTER: 0x2801, TEXTURE_WRAP_S: 0x2802, TEXTURE_WRAP_T: 0x2803,
    NEAREST: 0x2600, CLAMP_TO_EDGE: 0x812f, REPEAT: 0x2901, ARRAY_BUFFER: 0x8892,
    STATIC_DRAW: 0x88e4, DYNAMIC_DRAW: 0x88e8, FLOAT: 0x1406, BLEND: 0x0be2, CULL_FACE: 0x0b44,
    SRC_ALPHA: 0x0302, ONE_MINUS_SRC_ALPHA: 0x0303, TRIANGLES: 0x0004,
    createProgram: vi.fn(() => ({})), createShader: vi.fn(() => ({})),
    shaderSource: vi.fn(), compileShader: vi.fn(), attachShader: vi.fn(), deleteShader: vi.fn(),
    getShaderParameter: vi.fn(() => true), getShaderInfoLog: vi.fn(() => ''),
    linkProgram: vi.fn(), getProgramParameter: vi.fn(() => true), getProgramInfoLog: vi.fn(() => ''),
    deleteProgram: vi.fn(), getUniformLocation: vi.fn(() => ({})),
    createTexture: vi.fn(() => ({})), bindTexture: vi.fn(), texImage2D: vi.fn(), texParameteri: vi.fn(), deleteTexture: vi.fn(),
    createVertexArray: vi.fn(() => ({})), bindVertexArray: vi.fn(), deleteVertexArray: vi.fn(),
    createBuffer: vi.fn(() => ({})), bindBuffer: vi.fn(), bufferData: vi.fn(), bufferSubData: vi.fn(), deleteBuffer: vi.fn(),
    enableVertexAttribArray: vi.fn(), vertexAttribPointer: vi.fn(), vertexAttribDivisor: vi.fn(),
    useProgram: vi.fn(), uniformMatrix3fv: vi.fn(), uniform1i: vi.fn(), uniform1f: vi.fn(), uniform2f: vi.fn(), uniform3f: vi.fn(),
    activeTexture: vi.fn(), enable: vi.fn(), disable: vi.fn(), depthMask: vi.fn(), blendFunc: vi.fn(),
    drawArraysInstanced: vi.fn((_m: number, _f: number, _c: number, instances: number) => draws.push(instances)),
  }
  return { gl: gl as unknown as WebGL2RenderingContext, draws }
}

// Find a (seed, x, z) whose biome produces rain for deterministic gameplay tests
function findRainSpot(seed = 42): { x: number; z: number } {
  for (let x = 0; x < 200; x += 8) {
    for (let z = 0; z < 200; z += 8) {
      if (precipitationAt(seed, x, z, 60) === 'rain') return { x, z }
    }
  }
  return { x: 8, z: 8 }
}

describe('C. Weather schedule, biomes, gameplay effects, and renderer budget', () => {
  it('stays clear most of the time, rains 5-10 minutes with occasional thunder, and maps biomes', () => {
    const w = initialWeather(77)
    expect(w.active).toBe(false)
    expect(w.timer).toBeGreaterThanOrEqual(CLEAR_MIN)
    expect(w.timer).toBeLessThan(CLEAR_MAX)

    const rng = random(77)
    w.timer = 1
    tickWeather(w, rng)
    expect(w.active).toBe(true)
    expect(w.timer).toBeGreaterThanOrEqual(RAIN_MIN)
    expect(w.timer).toBeLessThan(RAIN_MAX)

    let thunders = 0
    for (let i = 0; i < 1200; i++) {
      if (tickWeather(w, rng)) thunders++
    }
    expect(w.strength).toBe(1)
    expect(thunders).toBeGreaterThan(0)

    expect(precipitationForBiome('plains', 65)).toBe('rain')
    expect(precipitationForBiome('desert', 65)).toBe('dry')
    expect(precipitationForBiome('spruce_forest', 65)).toBe('snow')
    expect(precipitationForBiome('mountains', 95)).toBe('snow')
  })

  it('keeps undead from burning, extinguishes fire on creatures and player, waters farmland, and saves', () => {
    const seed = 42
    const spot = findRainSpot(seed)
    const cx = spot.x >> 4, cz = spot.z >> 4
    const info = { id: 'w-test', seed, name: 'Rain', building: false, updated: 0 }
    const spawn = { x: spot.x + 0.5, y: 60, z: spot.z + 0.5 }
    const g = solo(info, spawn)
    const c = new Chunk(cx, cz)
    c.ids.fill(B.dirt, 0, 60 * 256)
    g.world.attach(c)

    // Turn rain on
    g.weather.active = true
    g.weather.strength = 1
    g.weather.timer = 8000

    // Exposed dry farmland gets watered; roofed farmland stays dry
    g.world.set(spot.x + 1, 59, spot.z, B.farmland, 0)
    g.world.set(spot.x + 2, 59, spot.z, B.farmland, 0)
    g.world.set(spot.x + 2, 62, spot.z, B.stone, 0)
    randomTick(g.world, spot.x + 1, 59, spot.z, () => 0, true)
    randomTick(g.world, spot.x + 2, 59, spot.z, () => 0, true)
    expect(g.world.meta(spot.x + 1, 59, spot.z)).toBe(7)
    expect(g.world.meta(spot.x + 2, 59, spot.z)).toBe(0)

    // Burning player outdoors is extinguished by rain
    g.data.body.fire = 200
    g.tick(neutral())
    expect(g.data.body.fire).toBe(0)

    // Weather state saves & restores with the world
    const copy = solo(info, spawn, structuredClone(g.game.snapshot()))
    expect(copy.weather.active).toBe(true)
    expect(copy.weather.strength).toBe(1)

    // Rain keeps shamblers & archers from burning in noon sunlight and puts out fire
    const w = new World(seed)
    const cw = new Chunk(cx, cz)
    cw.ids.fill(B.grass, 0, 60 * 256)
    w.attach(cw)
    const cr = new Creatures(seed, makeHooks(), 0, {
      v: 1,
      nextId: 5,
      creatures: [
        { id: 1, kind: 'shambler', coat: 'default', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false, x: spot.x + 0.5, y: 60, z: spot.z + 0.5, yaw: 0, hp: 20, breedCd: 0, eggTimer: 0 },
        { id: 2, kind: 'bone_archer', coat: 'default', baby: false, babyTicks: 0, tame: false, sitting: false, sheared: false, x: spot.x + 2.5, y: 60, z: spot.z + 0.5, yaw: 0, hp: 20, breedCd: 0, eggTimer: 0 },
      ],
    })
    const pb = body({ x: spot.x + 10, y: 60, z: spot.z + 10 })
    const p = { body: pb, eye: { x: pb.x, y: pb.y + 1.62, z: pb.z }, yaw: 0, held: '', sneaking: false, safe: true }
    for (let t = 0; t < 60; t++) cr.tick(w, p, 0.25, true)
    const saved = (cr.save() as { creatures: SavedCreature[] }).creatures
    expect(saved.find(e => e.id === 1)!.hp).toBe(20)
    expect(saved.find(e => e.id === 2)!.hp).toBe(20)
  })

  it('draws precipitation strips and splashes under 1 ms per frame and respects roofs', () => {
    const { gl, draws } = makeMockGL()
    const wr = new WeatherRenderer(gl)
    const roofs = new Uint8Array(ROOF_SPAN * ROOF_SPAN)
    roofs.fill(60)
    const wf: WeatherFrame = { strength: 1, kind: 'rain', flash: 0, indoors: false, originX: 8, originZ: 8, roofs }
    const eye = { x: 8.5, y: 62, z: 8.5 }
    const camMat = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1])

    wr.draw(wf, eye, camMat, 1, 1, 0.8, 1.5)
    expect(draws.length).toBe(2) // 1 strip draw + 1 splash draw

    // Completely under a high roof (roof >= eye.y + 11) => zero draws
    draws.length = 0
    roofs.fill(80)
    wr.draw(wf, eye, camMat, 1, 1, 0.8, 1.5)
    expect(draws.length).toBe(0)

    // Performance check: < 1 ms per picture
    roofs.fill(60)
    const frames = 100
    const t0 = performance.now()
    for (let i = 0; i < frames; i++) wr.draw(wf, eye, camMat, 1, 1, 0.8, i * 0.016)
    expect((performance.now() - t0) / frames).toBeLessThan(1)
    wr.dispose()
  })
})
