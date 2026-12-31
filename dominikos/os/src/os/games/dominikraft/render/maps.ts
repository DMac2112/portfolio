// The map held up in front of the player: one square picture with an arrow for each person on it.
// Its own small program and texture, made on the first map; the picture is uploaded only when the pixels changed.
import { MAP_SIZE, PALETTE } from '../core/maps'
import { buildProgram } from './program'

export interface Mark { x: number; z: number; yaw: number; you: boolean }
export interface MapFrame { n: number; version: number; pixels: Uint8Array; marks: Mark[] }

const VS = `#version 300 es
precision highp float;
uniform int mode;
uniform vec4 rect;   // left, bottom, right, top in clip space
uniform vec2 at;     // arrow middle in clip space
uniform vec2 span;   // arrow half size in clip space
uniform float turn;
out vec2 vUv;
void main() {
  int i = gl_VertexID;
  if (mode == 3) {
    // A dart: the tip, then two back corners around a notch.
    vec2 q[6] = vec2[6](vec2(0., 1.), vec2(-.7, -.9), vec2(0., -.45), vec2(0., 1.), vec2(0., -.45), vec2(.7, -.9));
    vec2 p = q[i];
    vec2 r = vec2(p.x * cos(turn) + p.y * sin(turn), -p.x * sin(turn) + p.y * cos(turn));
    gl_Position = vec4(at + r * span, 0., 1.);
    vUv = vec2(0.);
    return;
  }
  vec2 c = vec2(float((i == 1 || i == 4 || i == 5) ? 1 : 0), float((i == 2 || i == 3 || i == 5) ? 1 : 0));
  vUv = vec2(c.x, 1. - c.y);
  gl_Position = vec4(mix(rect.xy, rect.zw, c), 0., 1.);
}
`
const FS = `#version 300 es
precision mediump float;
precision highp int; // mode is shared with the vertex shader, so both must agree
uniform int mode;
uniform sampler2D picture;
uniform vec3 colour;
in vec2 vUv;
out vec4 outColour;
void main() {
  outColour = mode == 1 ? vec4(texture(picture, vUv).rgb, 1.) : vec4(colour, 1.);
}
`

type GL = WebGL2RenderingContext
export class MapRenderer {
  private program?: WebGLProgram
  private texture?: WebGLTexture
  private u: Record<string, WebGLUniformLocation | null> = {}
  private shown = { n: -1, version: -1 }
  private rgba = new Uint8Array(MAP_SIZE * MAP_SIZE * 4)
  /** How many times the picture went to the graphics card. */
  uploads = 0
  constructor(private gl: GL) {}

  private init() {
    const gl = this.gl
    this.program = buildProgram(gl, VS, FS)
    for (const name of ['mode', 'rect', 'at', 'span', 'turn', 'picture', 'colour']) this.u[name] = gl.getUniformLocation(this.program, name)
    this.texture = gl.createTexture()!
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, this.texture)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, MAP_SIZE, MAP_SIZE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    this.shown = { n: -1, version: -1 }
  }
  restore() { this.program = undefined; this.texture = undefined }
  dispose() {
    if (this.program) this.gl.deleteProgram(this.program)
    if (this.texture) this.gl.deleteTexture(this.texture)
    this.program = this.texture = undefined
  }

  private upload(f: MapFrame) {
    if (this.shown.n === f.n && this.shown.version === f.version) return
    const gl = this.gl, out = this.rgba
    for (let i = 0; i < f.pixels.length; i++) {
      const c = Math.min(63, f.pixels[i]) * 3
      out[i * 4] = PALETTE[c]; out[i * 4 + 1] = PALETTE[c + 1]; out[i * 4 + 2] = PALETTE[c + 2]; out[i * 4 + 3] = 255
    }
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, this.texture!)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, MAP_SIZE, MAP_SIZE, gl.RGBA, gl.UNSIGNED_BYTE, out)
    this.shown = { n: f.n, version: f.version }
    this.uploads++
  }

  /** Where the picture sits on the screen, in clip space: big, a little left of the middle. */
  static place(width: number, height: number): [number, number, number, number] {
    const side = Math.min(height * .62, width * .8)
    const w = 2 * side / width, h = 2 * side / height
    // An upright phone has its bar and buttons in the lower half, so the map goes above them.
    const tall = height > width
    const cx = tall ? 0 : -.14, cy = tall ? .3 : -.05
    return [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2]
  }

  draw(f: MapFrame, width: number, height: number) {
    const gl = this.gl
    if (!this.program) this.init()
    const blend = gl.isEnabled(gl.BLEND), depth = gl.isEnabled(gl.DEPTH_TEST), cull = gl.isEnabled(gl.CULL_FACE)
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE)
    this.upload(f)
    gl.useProgram(this.program!)
    const u = this.u, r = MapRenderer.place(width, height)
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, this.texture!)
    gl.uniform1i(u.picture, 2)
    gl.bindVertexArray(null)
    // A frame of dark wood, then the picture.
    const e = [3 / width * 2, 3 / height * 2]
    gl.uniform1i(u.mode, 2)
    gl.uniform3f(u.colour, .26, .17, .09)
    gl.uniform4f(u.rect, r[0] - e[0], r[1] - e[1], r[2] + e[0], r[3] + e[1])
    gl.drawArrays(gl.TRIANGLES, 0, 6)
    gl.uniform1i(u.mode, 1)
    gl.uniform4f(u.rect, r[0], r[1], r[2], r[3])
    gl.drawArrays(gl.TRIANGLES, 0, 6)
    gl.uniform1i(u.mode, 3)
    for (const m of f.marks) for (const outline of [true, false]) {
      const s = (m.you ? 7 : 6) * (outline ? 1.45 : 1)
      const [cr, cg, cb] = outline ? [0, 0, 0] : m.you ? [.95, .12, .1] : [.1, .45, 1]
      gl.uniform3f(u.colour, cr, cg, cb)
      gl.uniform2f(u.at, r[0] + (r[2] - r[0]) * m.x / MAP_SIZE, r[3] - (r[3] - r[1]) * m.z / MAP_SIZE)
      gl.uniform2f(u.span, s * 2 / width, s * 2 / height)
      gl.uniform1f(u.turn, m.yaw)
      gl.drawArrays(gl.TRIANGLES, 0, 6)
    }
    if (blend) gl.enable(gl.BLEND)
    if (depth) gl.enable(gl.DEPTH_TEST)
    if (cull) gl.enable(gl.CULL_FACE)
    gl.activeTexture(gl.TEXTURE0)
  }
}
