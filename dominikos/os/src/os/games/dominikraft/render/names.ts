// The name sign above another person's head: a flat plate that always faces the camera.
// The text is drawn once per name on a small 2D canvas and kept as a texture. Nothing here runs,
// and no program or texture exists, until a second person is in view.
import type { Vec3 } from '../core/chunk'

/** Closer than this a sign shows through walls and keeps growing as you step up to it. */
export const NEAR_SIGN = 8
/** Beyond this no sign at all. */
export const FAR_SIGN = 32
/** Height of the sign in blocks at NEAR_SIGN; further away it grows so it stays the same size on screen. */
export const SIGN_HEIGHT = 0.36

/** Whether a sign shows. `walled` says there is a wall between the camera and the head. */
export function signVisible(distance: number, sneaking: boolean, walled: boolean): boolean {
  if (!(distance <= FAR_SIGN)) return false
  if (distance <= NEAR_SIGN) return true
  return !sneaking && !walled
}

/** Height of the sign in blocks at this distance. */
export function signHeight(distance: number): number {
  return SIGN_HEIGHT * Math.max(1, distance / NEAR_SIGN)
}

/** The sign sits above the head: a little higher than the head standing, lower when crouched or lying. */
export function signAnchor(body: { x: number; y: number; z: number; sneaking?: boolean; pose: number }): Vec3 {
  const stand = body.sneaking ? 2.05 : 2.3
  const lying = Math.min(1, Math.max(0, body.pose))
  return { x: body.x, y: body.y + stand + (0.95 - stand) * lying, z: body.z }
}

export interface Sign { name: string; x: number; y: number; z: number; sneaking: boolean }

const FONT = '700 30px "Trebuchet MS",Verdana,sans-serif'
const PAD = 14
const PLATE_H = 52
const MAX_TEXT = 640 // wider text is squeezed to fit, never cut
const CAP = 48 // names kept as textures

interface Plate { texture: WebGLTexture; aspect: number }

const VS = `#version 300 es
precision highp float;
uniform mat3 camera;
uniform vec2 lens;
uniform vec3 rel;   // head of the person, relative to the camera
uniform vec2 size;  // plate width and height in blocks
out vec2 vUv;
void main() {
  vec2 c = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1));
  vUv = vec2(c.x, 1.0 - c.y);
  vec3 view = transpose(camera) * rel;
  view.xy += (c - 0.5) * size;
  gl_Position = vec4(view.xy * lens, -view.z - 0.08, -view.z);
}
`
const FS = `#version 300 es
precision highp float;
uniform sampler2D plate;
in vec2 vUv;
out vec4 color;
void main() {
  vec4 t = texture(plate, vUv);
  if (t.a < 0.02) discard;
  color = t;
}
`

function compile(gl: WebGL2RenderingContext): WebGLProgram {
  const prog = gl.createProgram()!
  for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]] as const) {
    const sh = gl.createShader(type)!
    gl.shaderSource(sh, src)
    gl.compileShader(sh)
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const err = gl.getShaderInfoLog(sh)
      gl.deleteShader(sh)
      gl.deleteProgram(prog)
      throw new Error(err ?? 'Name shader error')
    }
    gl.attachShader(prog, sh)
    gl.deleteShader(sh)
  }
  gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const err = gl.getProgramInfoLog(prog)
    gl.deleteProgram(prog)
    throw new Error(err ?? 'Name shader link error')
  }
  return prog
}

/** Draw a name on a canvas: white on a half see-through plate in the game's ink colour, never wider than the plate. */
export function paintPlate(name: string): HTMLCanvasElement {
  const clean = name.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').trim() || '?'
  const measure = document.createElement('canvas').getContext('2d')!
  measure.font = FONT
  const wide = Math.max(1, Math.ceil(measure.measureText(clean).width))
  const text = Math.min(wide, MAX_TEXT)
  const canvas = document.createElement('canvas')
  canvas.width = text + PAD * 2
  canvas.height = PLATE_H
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = 'rgba(25,37,60,.55)'
  const r = 12
  ctx.beginPath()
  ctx.roundRect?.(0, 0, canvas.width, canvas.height, r)
  if (!ctx.roundRect) ctx.rect(0, 0, canvas.width, canvas.height)
  ctx.fill()
  ctx.font = FONT
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'center'
  ctx.fillStyle = '#fff'
  ctx.fillText(clean, canvas.width / 2, PLATE_H / 2 + 1, text)
  return canvas
}

export class NameRenderer {
  private prog: WebGLProgram
  private u: Record<'camera' | 'lens' | 'rel' | 'size' | 'plate', WebGLUniformLocation | null>
  private plates = new Map<string, Plate>()
  private disposed = false

  constructor(private gl: WebGL2RenderingContext) {
    this.prog = compile(gl)
    const l = (n: string) => gl.getUniformLocation(this.prog, n)
    this.u = { camera: l('camera'), lens: l('lens'), rel: l('rel'), size: l('size'), plate: l('plate') }
  }

  get count(): number { return this.plates.size }

  private plate(name: string): Plate {
    const hit = this.plates.get(name)
    if (hit) {
      this.plates.delete(name)
      this.plates.set(name, hit)
      return hit
    }
    const gl = this.gl
    const canvas = paintPlate(name)
    const texture = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    const made = { texture, aspect: canvas.width / canvas.height }
    this.plates.set(name, made)
    if (this.plates.size > CAP) {
      const [oldest, old] = this.plates.entries().next().value!
      gl.deleteTexture(old.texture)
      this.plates.delete(oldest)
    }
    return made
  }

  /**
   * Signs within NEAR_SIGN are drawn over everything. Further ones are tested against the
   * depth the world left behind, so a wall in between hides them.
   * Leaves depth test on, blend off and the box program unbound for the caller to restore.
   */
  draw(signs: Sign[], eye: Vec3, camera: Float32Array, lensX: number, lensY: number): void {
    if (this.disposed || !signs.length) return
    const gl = this.gl
    const list: { s: Sign; d: number }[] = []
    for (const s of signs) {
      const d = Math.hypot(s.x - eye.x, s.y - eye.y, s.z - eye.z)
      if (signVisible(d, s.sneaking, false)) list.push({ s, d })
    }
    if (!list.length) return
    list.sort((a, b) => b.d - a.d)
    gl.useProgram(this.prog)
    gl.bindVertexArray(null)
    gl.uniformMatrix3fv(this.u.camera, false, camera)
    gl.uniform2f(this.u.lens, lensX, lensY)
    gl.uniform1i(this.u.plate, 0)
    gl.activeTexture(gl.TEXTURE0)
    gl.disable(gl.CULL_FACE)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
    gl.depthMask(false)
    for (const { s, d } of list) {
      const p = this.plate(s.name)
      const h = signHeight(d)
      gl.bindTexture(gl.TEXTURE_2D, p.texture)
      if (d <= NEAR_SIGN) gl.disable(gl.DEPTH_TEST)
      else gl.enable(gl.DEPTH_TEST)
      gl.uniform3f(this.u.rel, s.x - eye.x, s.y - eye.y, s.z - eye.z)
      gl.uniform2f(this.u.size, h * p.aspect, h)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
    gl.enable(gl.DEPTH_TEST)
    gl.depthMask(true)
    gl.disable(gl.BLEND)
    gl.enable(gl.CULL_FACE)
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    for (const p of this.plates.values()) this.gl.deleteTexture(p.texture)
    this.plates.clear()
    this.gl.deleteProgram(this.prog)
  }
}
