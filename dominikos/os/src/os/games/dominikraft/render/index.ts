import { HOLD_LIFT, playerHandPose, type CameraMode } from '../camera'
import { railHeight, CreatureRenderer, LineRenderer, buildLine, interpolateView, rodTip, HELD_ASIDE } from './creatures'
import type { CreatureView } from '../creatures/types'
import { CLOCK_FRAMES, COMPASS_FRAMES, ITEM_NAMES, clockKey, compassKey, paintItem } from '../art/icons'
import { paintFlame, paintHeart, paintOrb } from '../art/effects'
import type { Sprite } from '../entities'
import { boxes } from '../core/shapes'
import { B, BLOCKS, TILE, TILES, faceTile } from '../core/blocks'
import { key, type Vec3 } from '../core/chunk'
import type { Mesh } from '../core/mesh'
import type { Hit } from '../core/ray'
import { vertex, fragment } from './shaders'
import { buildProgram } from './program'
import { paintTile } from './tiles'
import { WeatherRenderer, type WeatherFrame } from './weather'
import { NameRenderer, signAnchor } from './names'
import { compassFace, clockFace, ICON, ORBS, FLAME, HEART, HAND0, FENCE0, extraIcons, iconFace, iconLayers, compassLayer, clockLayer } from './stacks'
import { frameFor } from './dial'
import { MapRenderer, type MapFrame } from './maps'
import { FENCE_ICONS, I, ITEMS, blockOf, LENS, itemParts, paintFenceIcon, paintHand, type Hand } from './hand'

export interface Figure { body:CreatureView; name:string; held:number }

export interface Frame {
  creatures?:CreatureView[]; previousCreatures?:CreatureView[]; mix?:number
  playerBody?:CreatureView; previousPlayerBody?:CreatureView
  /** Everybody else in the world: the body as the last two views saw it, the name above it and what is in the hand. */
  people?:Figure[]; previousPeople?:CreatureView[]
  camera?:CameraMode; cameraPos?:Vec3; cameraYaw?:number; cameraPitch?:number
  weather?:WeatherFrame
  charge?:number
  sprites?:Sprite[]
  reduced?:boolean
  eye: Vec3
  yaw: number
  pitch: number
  fov: number
  distance: number
  time: number
  day: number
  underwater: boolean
  hit: Hit | null
  target: number
  meta: number
  cracks: number
  held: number
  /** The thing in the hand carries powers. */
  shine?: boolean
  swing: number
  hand?: Hand
  /** Where the world begins: the compass in a hand points there. */
  home?: { x: number; z: number }
  /** Sky and lamp light where the player stands, 0 to 1. */
  glow?: [number, number]
  /** The map in the hand, held up in front of the eye. */
  map?: MapFrame
}

type GL = WebGL2RenderingContext
interface Batch {
  vao: WebGLVertexArrayObject
  buffer: WebGLBuffer
  count: number
  sort?: { indices: WebGLBuffer; order: Uint32Array; depth: Float32Array; data: Uint32Array; cell: string }
}
interface Section {
  x: number
  z: number
  mesh: Mesh
  distance: number
  batches: (Batch | null)[]
}
interface Chip extends Vec3 { vx: number; vy: number; vz: number; birth: number; id: number; size: number }
const LAYERS = 12 // of a flat thing, see the shader
// Things without a body of their own are flat pictures in the hand and on the ground.
const flat = (id: number) => id>=256 && !blockOf(id) || ['torch','cross','ladder','picture','door','trapdoor','fence','gate','pane','lantern','pot'].includes(BLOCKS[blockOf(id)]?.shape)
const { sin, cos, PI } = Math

function upload(gl: GL, mesh: Mesh) {
  return [mesh.solid, mesh.cutout, mesh.transparent].map((words, layer): Batch | null => {
    if (!words.length) return null
    const vao = gl.createVertexArray()!, buffer = gl.createBuffer()!
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, words, gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribIPointer(0, 2, gl.UNSIGNED_INT, 8, 0)
    const batch: Batch = { vao, buffer, count: words.length / 2 }
    if (layer === 2) {
      const indices = gl.createBuffer()!
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices)
      const n = words.length / 12
      batch.sort = { indices, order: Uint32Array.from({ length: n }, (_, i) => i),
        depth: new Float32Array(n), data: new Uint32Array(n * 6), cell: '' }
    }
    gl.bindVertexArray(null)
    return batch
  })
}

// Both triangulations put opposite corners in slots 0 and 4.
// Average the diagonal endpoints, then only reorder indices.
function sortFaces(gl: GL, section: Section, batch: Batch, eye: Vec3, cell: string) {
  const sort = batch.sort!
  if (sort.cell === cell) return
  const { order, depth, data } = sort
  const words = section.mesh.transparent
  for (let i = 0; i < order.length; i++) {
    const a = words[i * 12], b = words[i * 12 + 8]
    const x = ((a & 511) + (b & 511)) / 32 + section.x - eye.x
    const y = ((a >> 18 & 4095) + (b >> 18 & 4095)) / 32 - eye.y
    const z = ((a >> 9 & 511) + (b >> 9 & 511)) / 32 + section.z - eye.z
    depth[i] = x*x + y*y + z*z
  }
  order.sort((a,b) => depth[b] - depth[a])
  for (let i = 0; i < order.length; i++) {
    for (let j = 0; j < 6; j++) data[i*6+j] = order[i]*6+j
  }
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data, gl.DYNAMIC_DRAW)
  sort.cell = cell
}

export class Renderer {
  private animals?:CreatureRenderer
  private names?:NameRenderer
  private weather?:WeatherRenderer
  private lines?:LineRenderer
  private maps?:MapRenderer
  private gl: GL
  private shader!: WebGLProgram
  private texture!: WebGLTexture
  private u: Record<string, WebGLUniformLocation | null> = {}
  private sections = new Map<string, Section>()
  private chips: Chip[] = []
  private hearts: { x: number; y: number; z: number; birth: number }[] = []
  private time = 0
  private lost = false
  private scale = Math.min(2, window.devicePixelRatio || 1) // device pixels per CSS pixel, 2 at most
  private last = 0
  private icons!: WebGLTexture
  private extras: ReturnType<typeof extraIcons> = []
  /** Start-up painting time of both stacks, ms. */
  paintMs = 0
  private slow = 0
  private fast = 0

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false })
    if (!gl) throw new Error('This game needs a browser with WebGL 2 turned on.')
    this.gl = gl
    this.init()
    canvas.addEventListener('webglcontextlost', this.onLoss)
    canvas.addEventListener('webglcontextrestored', this.onRestore)
  }

  private onLoss = (event: Event) => {
    event.preventDefault()
    this.lost = true
  }
  private onRestore = () => {
    this.init()
    this.animals?.restore(this.gl)
    this.weather?.restore(this.gl)
    this.maps?.restore()
    this.lines=undefined
    for (const section of this.sections.values()) section.batches = upload(this.gl, section.mesh)
    this.lost = false
  }

  /** One stack of 16x16 pictures on its own texture unit; each layer is painted once. */
  private stack(unit: number, layers: number, fill: (put: (layer: number, pixels: ArrayLike<number>) => void) => void) {
    const gl = this.gl, target = gl.TEXTURE_2D_ARRAY, texture = gl.createTexture()!
    gl.activeTexture(unit)
    gl.bindTexture(target, texture)
    gl.texStorage3D(target, 5, gl.RGBA8, 16, 16, layers)
    fill((layer, pixels) => gl.texSubImage3D(target, 0, 0, 0, layer, 16, 16, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(pixels as ArrayLike<number>)))
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_LINEAR)
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.generateMipmap(target)
    return texture
  }

  private init() {
    this.extras = extraIcons()
    const gl = this.gl
    this.shader = buildProgram(gl, vertex, fragment)
    gl.useProgram(this.shader)
    for (let i = 0; i < gl.getProgramParameter(this.shader, gl.ACTIVE_UNIFORMS); i++) {
      const name = gl.getActiveUniform(this.shader, i)!.name
      this.u[name.replace('[0]', '')] = gl.getUniformLocation(this.shader, name)
    }
    const t0 = performance.now()
    this.texture = this.stack(gl.TEXTURE0, TILES.length, put => {
      TILES.forEach((name, i) => put(i, paintTile(name)))
    })
    this.icons = this.stack(gl.TEXTURE1, iconLayers(), put => {
      ITEM_NAMES.forEach((name, i) => put(i, paintItem(name)))
      for (let s = 0; s < 3; s++) put(ORBS+s, paintOrb(s as 0|1|2))
      put(FLAME, paintFlame())
      put(HEART, paintHeart())
      paintHand().forEach((pixels, i) => put(HAND0+i, pixels))
      FENCE_ICONS.forEach((id, i) => put(FENCE0+i, paintFenceIcon(id)))
      this.extras.forEach(e => put(e.layer, paintItem(e.key)))
      for (let f = 0; f < COMPASS_FRAMES; f++) put(compassLayer(f), paintItem(compassKey(f)))
      for (let f = 0; f < CLOCK_FRAMES; f++) put(clockLayer(f), paintItem(clockKey(f)))
    })
    this.paintMs = performance.now() - t0
    gl.activeTexture(gl.TEXTURE0)
    gl.uniform1i(this.u.tiles, 0)
    gl.uniform1i(this.u.icons, 1)
    gl.vertexAttribI4ui(0, 0, 0, 0, 0)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
  }

  setChunk(cx: number, cz: number, mesh: Mesh) {
    this.removeChunk(cx, cz)
    this.sections.set(key(cx, cz), { x: cx*16, z: cz*16, mesh, distance: 0,
      batches: this.lost ? [] : upload(this.gl, mesh) })
  }
  removeChunk(cx: number, cz: number) {
    const id = key(cx, cz)
    for (const batch of this.sections.get(id)?.batches ?? []) {
      if (!batch) continue
      this.gl.deleteBuffer(batch.buffer)
      if (batch.sort) this.gl.deleteBuffer(batch.sort.indices)
      this.gl.deleteVertexArray(batch.vao)
    }
    this.sections.delete(id)
  }
  dispose() {
    this.animals?.dispose()
    this.names?.dispose()
    this.weather?.dispose()
    this.lines?.dispose()
    this.maps?.dispose()
    this.canvas.removeEventListener('webglcontextlost', this.onLoss)
    this.canvas.removeEventListener('webglcontextrestored', this.onRestore)
    for (const s of this.sections.values()) this.removeChunk(s.x/16, s.z/16)
    this.gl.deleteTexture(this.texture)
    this.gl.deleteTexture(this.icons)
    this.gl.useProgram(null)
    this.gl.deleteProgram(this.shader)
    this.chips.length = 0
  }

  burst(pos: Vec3, id: number, crumbs = false) {
    const reach = crumbs ? .22 : 1, jitter = () => (Math.random() - .5)*reach
    for (let i = 0; i < (crumbs ? 6 : 13); i++) {
      this.chips.push({ x: pos.x+.5+jitter(), y: pos.y+.5+jitter(), z: pos.z+.5+jitter(),
        vx: jitter()*4, vy: (1+Math.random()*3)*(crumbs ? .35 : 1), vz: jitter()*4, birth: this.time, id, size: crumbs ? .022 : .1 })
    }
    if (this.chips.length > 78) this.chips.splice(0, this.chips.length-78)
  }

  love(at: Vec3) {
    for (let i = 0; i < 3; i++) this.hearts.push({ x: at.x+(Math.random()-.5)*.6, y: at.y+Math.random()*.3, z: at.z+(Math.random()-.5)*.6, birth: this.time+i*.18 })
    if (this.hearts.length > 12) this.hearts.splice(0, this.hearts.length-12)
  }

  private resize() {
    const now = performance.now(), ms = now - this.last
    this.last = now
    if (ms > 0 && ms < 150) {
      // Slow for two seconds: a quarter step down, never below one device pixel per CSS pixel.
      // Fast for a full minute: a quarter step back up, never above 2 or the screen's own ratio.
      const top = Math.min(2, window.devicePixelRatio || 1), floor = Math.min(1, top)
      if (ms > 20) { this.slow += ms; this.fast = 0 } else { this.slow = Math.max(0, this.slow-ms); this.fast += ms }
      if (this.slow >= 2000) { this.scale = Math.max(floor, this.scale-.25); this.slow = 0 }
      if (this.fast >= 60000) { this.scale = Math.min(top, this.scale+.25); this.fast = 0 }
    }
    const canvas = this.canvas, scale = this.scale
    const w = Math.max(1, Math.round(canvas.clientWidth*scale))
    const h = Math.max(1, Math.round(canvas.clientHeight*scale))
    if (canvas.width !== w) canvas.width = w
    if (canvas.height !== h) canvas.height = h
    this.gl.viewport(0, 0, w, h)
    return w/h
  }

  /** What the compass and clock in a hand are told: the place to point at, the time of day, and where the hand is. */
  private look = { x: 0, z: 0, yaw: 0, day: 0, home: undefined as { x: number; z: number } | undefined }

  private material(id: number, at: { x: number; z: number; yaw: number } = this.look) {
    const { gl, u } = this
    // A family item (coloured glass) is the block of its kind: same cube, the kind's tiles.
    const real = blockOf(id), block = id < 256 || real ? BLOCKS[real] : undefined, meta = id >= 256 ? (ITEMS[id]?.kind ?? 0) << 4 : 0
    const icon = FENCE_ICONS.indexOf(id)
    const iconTile = ICON+FENCE0+icon
    const f = id === I.compass || id === I.clock ? frameFor(id, at.x, at.z, at.yaw, this.look.home, this.look.day) : -1
    const dial = f < 0 ? -1 : id === I.clock ? clockFace(f) : compassFace(f)
    gl.uniform1iv(u.faces, [0,1,2,3,4,5].map(face => dial >= 0 ? dial : icon>=0 ? iconTile : block ? faceTile(real,meta,flat(id) ? 4 : face) : iconFace(id, this.extras)))
    gl.uniform1i(u.pigment, real===B.grass ? 1 : block?.tint==='leaves' || block?.tint==='grass' ? 2 : block?.tint==='water' ? 3 : 0)
  }

  private item(id:number,r:number,depth:number) {
    const {gl,u}=this
    itemParts(id,r,depth,(size,crop)=>{
      gl.uniform3fv(u.size,size)
      gl.uniform3fv(u.crop,crop)
      gl.drawArraysInstanced(gl.TRIANGLES,0,36,flat(id)?LAYERS:1)
    })
  }

  /** The thing in the hand of a body drawn in the world, turning with its arm. */
  private holding(held: number, pb: CreatureView) {
    const { gl, u } = this
    const hand = playerHandPose({ x: pb.x, y: pb.y, z: pb.z }, pb.yaw, pb.walk, pb.speed, pb.swing ?? 0, pb.sneaking)
    gl.uniform1i(u.pass, 7)
    this.material(held, pb)
    const isFlat = flat(held)
    const r = isFlat ? .62 : .3
    // A tool is held by the handle in its corner and turns with the arm; a block sits in front of the hand.
    const lift = -hand.pitch - HOLD_LIFT, way = hand.yaw + (isFlat ? HELD_ASIDE : .5)
    const out = isFlat ? cos(PI/4 + lift)*.35 : .17, up = isFlat ? sin(PI/4 + lift)*.35 : .04
    gl.uniform3f(u.origin, hand.pos.x + sin(way)*out, hand.pos.y + up, hand.pos.z - cos(way)*out)
    gl.uniform2f(u.angles, isFlat ? way - PI/2 : hand.yaw, isFlat ? lift : -hand.pitch)
    this.item(held,r,isFlat ? .04 : r)
  }

  /** A small red and white float, sitting on the water. */
  private bobber(e: Sprite) {
    const gl = this.gl, u = this.u
    gl.uniform2f(u.angles, 0, 0)
    for (const [id, up, r] of [[B.bricks, 0, .13], [B.snow, .09, .09]] as const) {
      this.material(id)
      gl.uniform3f(u.origin, e.x, e.y+up+.04*sin(this.time*3+e.x), e.z)
      this.item(id, r, r)
    }
  }

  /** The line from every held rod to its float: nothing is built or drawn when there is no float. */
  private line(frame: Frame, eye: Vec3, camMat: Float32Array, lens: number, aspect: number) {
    const gl = this.gl, mix = frame.mix ?? 1
    this.lines ??= new LineRenderer(gl)
    const data = this.lines.data
    let n = 0
    for (const e of frame.sprites!) {
      if (e.kind !== 'float') continue
      let from: Vec3 | undefined
      if (e.of === -1) {
        if (frame.held !== I.fishing_rod) continue
        if (frame.playerBody) from = rodTip(interpolateView(frame.playerBody, frame.previousPlayerBody, mix))
        else {
          const t = frame.hand?.tip(aspect, ('clientHeight' in gl.canvas ? gl.canvas.clientHeight : gl.drawingBufferHeight) || gl.drawingBufferHeight)
          if (t) {
            // The tip is on the hand's own screen position: put it a little in front of the eye on that same ray.
            const d = .9, vx = t[0]*d/(lens/aspect), vy = t[1]*d/lens, vz = -d
            from = { x: eye.x + camMat[0]*vx + camMat[3]*vy + camMat[6]*vz,
              y: eye.y + camMat[1]*vx + camMat[4]*vy + camMat[7]*vz, z: eye.z + camMat[2]*vx + camMat[5]*vy + camMat[8]*vz }
          }
        }
      } else {
        const q = frame.people?.find(p => p.body.id === e.of)
        if (q && q.held === I.fishing_rod) {
          const before = frame.previousPeople?.find(b => b.id === q.body.id)
          from = rodTip(interpolateView(q.body, before, mix))
        }
      }
      if (from) n = buildLine(data, n, from, e, eye)
    }
    if (!n) return
    this.lines.draw(n, eye, camMat, lens/aspect, lens)
    gl.useProgram(this.shader)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texture)
  }

  draw(frame: Frame) {
    if (this.lost) return
    const { gl, u } = this
    const { hit, held, day, time, underwater } = frame
    const eye = frame.cameraPos ?? frame.eye
    const yaw = frame.cameraYaw ?? frame.yaw
    const pitch = frame.cameraPitch ?? frame.pitch
    const aspect = this.resize(), lens = 1/Math.tan(frame.fov*PI/360)
    const a = day*2*PI, height = sin(a)
    const look = this.look
    look.x = frame.eye.x; look.z = frame.eye.z; look.yaw = frame.yaw; look.day = day; look.home = frame.home
    const wf = frame.weather
    const rainAmt = wf && wf.kind !== 'dry' ? wf.strength : 0
    const flashAmt = wf && wf.kind !== 'dry' ? wf.flash : 0
    const reach = underwater ? 13 : Math.max(12, (frame.distance*16-4)*(1-rainAmt*.26))
    const daylight = Math.min(1, Math.max(0, .45+height*2.7))
    const camMat = new Float32Array([
      cos(yaw), 0, sin(yaw),
      -sin(yaw)*sin(pitch), cos(pitch), cos(yaw)*sin(pitch),
      -sin(yaw)*cos(pitch), -sin(pitch), cos(yaw)*cos(pitch),
    ])
    this.time = time
    gl.uniformMatrix3fv(u.camera, false, camMat)
    gl.uniform2f(u.lens, lens/aspect, lens)
    gl.uniform3f(u.eye, eye.x, eye.y, eye.z)
    gl.uniform3f(u.sunDir, cos(a), height, 0)
    gl.uniform1f(u.daylight, daylight)
    gl.uniform1f(u.dusk, Math.max(0, 1-Math.abs(height)*3.1))
    gl.uniform1f(u.reach, reach)
    gl.uniform1f(u.rain, rainAmt)
    gl.uniform1f(u.flash, flashAmt)
    gl.uniform1f(u.time, time)
    gl.uniform1i(u.submerged, +underwater)
    gl.disable(gl.BLEND)
    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.CULL_FACE)
    gl.clear(gl.DEPTH_BUFFER_BIT)
    gl.uniform1i(u.pass, 0)
    gl.drawArrays(gl.TRIANGLES, 0, 3)

    gl.enable(gl.DEPTH_TEST)
    gl.enable(gl.CULL_FACE)
    const visible: Section[] = []
    for (const section of this.sections.values()) {
      const x = section.x+8-eye.x, z = section.z+8-eye.z
      section.distance = x*x+z*z
      if (section.distance < (reach+12)**2) visible.push(section)
    }
    visible.sort((a,b) => a.distance-b.distance)
    const cell = [eye.x, eye.y, eye.z].map(Math.floor).join(',')
    for (let layer = 0; layer < 3; layer++) {
      if (layer === 2) {
        let list = frame.playerBody ? [...(frame.creatures ?? []), frame.playerBody] : frame.creatures
        if (frame.people?.length) list = [...(list ?? []), ...frame.people.map(q => q.body)]
        if (list?.length) {
          let prevList = frame.previousPlayerBody
            ? [...(frame.previousCreatures ?? []), frame.previousPlayerBody]
            : frame.previousCreatures
          if (frame.previousPeople?.length) prevList = [...(prevList ?? []), ...frame.previousPeople]
          gl.bindVertexArray(null)
          this.animals??=new CreatureRenderer(gl)
          this.animals.draw(list,prevList,frame.mix??1,
            {eye,yaw,pitch,fov:frame.fov,aspect}, {...frame,rain:rainAmt,flash:flashAmt,track:(x,y,z)=>{
              const section=this.sections.get(key(Math.floor(x/16),Math.floor(z/16)))
              return section && railHeight(section.mesh.cutout,x,y,z)
            }})
          gl.useProgram(this.shader)
          gl.enable(gl.CULL_FACE)
        }
        visible.reverse()
        gl.enable(gl.BLEND)
        gl.depthMask(false)
        if (underwater) gl.disable(gl.CULL_FACE)
      }
      gl.uniform1i(u.pass, layer+1)
      for (const section of visible) {
        const batch = section.batches[layer]
        if (!batch) continue
        gl.bindVertexArray(batch.vao)
        gl.uniform3f(u.origin, section.x, 0, section.z)
        if (batch.sort) {
          sortFaces(gl, section, batch, eye, cell)
          gl.drawElements(gl.TRIANGLES, batch.count, gl.UNSIGNED_INT, 0)
        } else gl.drawArrays(gl.TRIANGLES, 0, batch.count)
      }
    }
    gl.bindVertexArray(null)
    if (wf && rainAmt > 0.01 && !underwater) {
      this.weather ??= new WeatherRenderer(gl)
      this.weather.draw(wf, eye, camMat, lens / aspect, lens, daylight, time)
      gl.useProgram(this.shader)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texture)
    }
    gl.enable(gl.CULL_FACE)
    if (hit) {
      gl.uniform1i(u.pass, 4)
      gl.uniform1i(u.fracture, frame.cracks > 0 ? TILE.break_0+Math.min(9, Math.floor(frame.cracks*10)) : -1)
      gl.uniform2f(u.angles, 0, 0)
      const bounds = boxes(frame.target,frame.meta)
      for (let i=0;i<bounds.length;i+=6) {
        gl.uniform3f(u.origin, hit.x+(bounds[i]+bounds[i+3])/32,
          hit.y+(bounds[i+1]+bounds[i+4])/32, hit.z+(bounds[i+2]+bounds[i+5])/32)
        gl.uniform3f(u.size, (bounds[i+3]-bounds[i])/16+.004,
          (bounds[i+4]-bounds[i+1])/16+.004, (bounds[i+5]-bounds[i+2])/16+.004)
        gl.drawArrays(gl.TRIANGLES, 0, 36)
      }
    }
    gl.depthMask(true)
    if (this.hearts.length) {
      gl.enable(gl.BLEND)
      gl.depthMask(false)
      gl.disable(gl.CULL_FACE)
      gl.uniform1i(u.pass, 8)
      gl.uniform1i(u.pigment, 0)
      gl.uniform1iv(u.faces, [ICON+HEART, 0, 0, 0, 0, 0])
      this.hearts = this.hearts.filter(h => {
        const t = time-h.birth
        if (t >= 1.3) return false
        if (t < 0) return true
        gl.uniform3f(u.origin, h.x+.07*sin(t*7+h.x*9), h.y+t*.55, h.z)
        const s = t < .15 ? t/.15 : 1
        gl.uniform3f(u.size, .26*s, 1, 1)
        gl.drawArrays(gl.TRIANGLES, 0, 6)
        return true
      })
      gl.enable(gl.CULL_FACE)
      gl.depthMask(true)
    }
    gl.uniform1i(u.pass, 5)
    this.chips = this.chips.filter(chip => {
      const t = time-chip.birth
      if (t >= .59 || t < 0) return false
      this.material(chip.id)
      gl.uniform3f(u.origin, chip.x+chip.vx*t, chip.y+chip.vy*t-10*t*t, chip.z+chip.vz*t)
      const r = chip.size*(1-t*t*2.85)
      gl.uniform3f(u.size, r, r, r)
      gl.uniform2f(u.angles, chip.vy+t*7, t*9)
      gl.drawArrays(gl.TRIANGLES, 0, 36)
      return true
    })
    if (frame.sprites?.length) {
      let hasBillboards=false
      gl.uniform1i(u.pass,7)
      for (const e of frame.sprites) {
        if (e.kind==='orb' || e.kind==='flame') { hasBillboards=true; continue }
        if (e.kind==='float') { this.bobber(e); continue }
        this.material(e.id)
        const fuse=e.kind==='fuse',arrow=e.kind==='arrow'
        const r=fuse?.95+.025*sin(e.age*1.6):arrow?.72:flat(e.id)?.37:.25
        gl.uniform3f(u.origin,e.x,e.y+(arrow?0:fuse?.47:.22+.055*sin(time*3+e.x)),e.z)
        gl.uniform2f(u.angles,arrow?PI/2-e.yaw:fuse?0:time*2+e.x,arrow?e.pitch-PI/4:0)
        this.item(e.id,r,flat(e.id)?r/16:r)
      }
      if (hasBillboards) {
        gl.enable(gl.BLEND)
        gl.depthMask(false)
        gl.disable(gl.CULL_FACE)
        gl.uniform1i(u.pass,8)
        gl.uniform1i(u.pigment,0)
        const baseLayer=ICON+ORBS
        const sizes=[.22,.3,.4]
        for (const e of frame.sprites) {
          if (e.kind==='orb') {
            const tier=e.id===2?2:e.id===1?1:0
            const phase=time*5.2+e.x*3.1+e.z*2.7
            const pulse=frame.reduced?1:1+.14*sin(phase)
            const glow=frame.reduced?1.08:1.05+.15*sin(phase)
            const bobY=frame.reduced?.14:.14+.04*sin(time*3.2+e.x)
            gl.uniform1iv(u.faces,[baseLayer+tier,0,0,0,0,0])
            gl.uniform3f(u.origin,e.x,e.y+bobY,e.z)
            gl.uniform3f(u.size,sizes[tier]*pulse,glow,1)
            gl.drawArrays(gl.TRIANGLES,0,6)
          } else if (e.kind==='flame') {
            const s=frame.reduced?.22:.2+.05*sin(time*9+e.age*2.3)
            gl.uniform1iv(u.faces,[baseLayer+3,0,0,0,0,0])
            gl.uniform3f(u.origin,e.x,e.y,e.z)
            gl.uniform3f(u.size,s,1.2,1)
            gl.drawArrays(gl.TRIANGLES,0,6)
          }
        }
        gl.enable(gl.CULL_FACE)
        gl.depthMask(true)
      }
    }
    if (frame.sprites?.some(e => e.kind==='float')) this.line(frame, eye, camMat, lens, aspect)
    if (frame.playerBody && held > 0) {
      this.holding(held, interpolateView(frame.playerBody, frame.previousPlayerBody, frame.mix ?? 1))
    }
    if (frame.people?.length) {
      const before = new Map((frame.previousPeople ?? []).map(b => [b.id, b]))
      const seen: { name: string; x: number; y: number; z: number; sneaking: boolean }[] = []
      for (const q of frame.people) {
        const pb = interpolateView(q.body, before.get(q.body.id), frame.mix ?? 1)
        const dx = pb.x-eye.x, dy = pb.y-eye.y, dz = pb.z-eye.z
        if (dx*dx+dy*dy+dz*dz > (reach+4)**2) continue
        if (q.held > 0 && pb.pose < .01 && pb.death < .01) this.holding(q.held, pb)
        const at = signAnchor(pb)
        seen.push({ name: q.name, x: at.x, y: at.y, z: at.z, sneaking: !!pb.sneaking })
      }
      if (seen.length) {
        this.names ??= new NameRenderer(gl)
        this.names.draw(seen, eye, camMat, lens/aspect, lens)
        gl.useProgram(this.shader)
        gl.activeTexture(gl.TEXTURE0)
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texture)
        gl.bindVertexArray(null)
      }
    }
    if (frame.map && !frame.camera) {
      this.maps ??= new MapRenderer(gl)
      this.maps.draw(frame.map, gl.drawingBufferWidth, gl.drawingBufferHeight)
      gl.useProgram(this.shader)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texture)
    }
    if (!frame.hand || held < 0 || frame.camera) return
    gl.clear(gl.DEPTH_BUFFER_BIT)
    gl.uniform1i(u.pass, 6)
    gl.uniform2f(u.lens, LENS/aspect, LENS)
    gl.uniform2f(u.glow, ...(frame.glow ?? [1, 0]))
    frame.hand.draw(aspect, (at, turn, size, skin, crop) => {
      gl.uniform1f(u.shine, skin < 0 && frame.shine ? 1 : 0)
      if (skin < 0) this.material(frame.hand!.held)
      else {
        gl.uniform1iv(u.faces, Array(6).fill(ICON+HAND0+skin))
        gl.uniform1i(u.pigment, 0)
      }
      gl.uniform3fv(u.origin, at)
      gl.uniformMatrix3fv(u.turn, false, turn)
      gl.uniform3fv(u.size, size)
      gl.uniform3fv(u.crop, crop ?? [0, 0, 0])
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, size[2] < .05 ? LAYERS : 1)
    }, ('clientHeight' in gl.canvas ? gl.canvas.clientHeight : gl.drawingBufferHeight) || gl.drawingBufferHeight)
  }
}
