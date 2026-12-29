import type { Vec3 } from '../core/chunk'
import type { Precipitation } from '../core/weather'

export interface WeatherFrame {
  strength: number
  kind: Precipitation
  flash: number
  indoors: boolean
  originX: number
  originZ: number
  roofs: Uint8Array // 17x17 column heights around (originX, originZ)
}

export const ROOF_RADIUS = 8
export const ROOF_SPAN = ROOF_RADIUS * 2 + 1 // 17

const MAX_STRIPS = ROOF_SPAN * ROOF_SPAN * 2 // crossed quads per column
const MAX_SPLASHES = 64
const STRIP_FLOATS = 8 // x, z, yMin, yMax, seed, snowFlag, pad, pad
const SPLASH_FLOATS = 4 // x, y, z, phase

const { PI } = Math

function paintWeatherTexture(): Uint8Array {
  // 32x64 RGBA8: left 16px = rain drops, right 16px = snowflakes
  const w = 32, h = 64
  const data = new Uint8Array(w * h * 4)
  const put = (x: number, y: number, r: number, g: number, b: number, a: number) => {
    const i = ((y & 63) * w + (x & 31)) * 4
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = a
  }
  // Rain streaks on left half (x 0..15)
  const streaks = [[2, 4, 9], [6, 22, 11], [11, 10, 8], [14, 38, 10], [4, 46, 9], [9, 50, 8]]
  for (const [sx, sy, len] of streaks) {
    for (let j = 0; j < len; j++) {
      const a = Math.round((j === 0 || j === len - 1 ? 0.45 : 0.85) * 255)
      put(sx, sy + j, 170, 206, 245, a)
      if (j > 1 && j < len - 1) put(sx + 1, sy + j, 210, 232, 255, Math.round(a * 0.45))
    }
  }
  // Snowflakes on right half (x 16..31)
  const flakes = [[18, 6], [24, 15], [29, 28], [20, 36], [26, 48], [19, 57], [28, 8]]
  for (const [fx, fy] of flakes) {
    put(fx, fy, 245, 250, 255, 240)
    put(fx + 1, fy, 230, 242, 255, 200)
    put(fx, fy + 1, 230, 242, 255, 200)
    put(fx + 1, fy + 1, 215, 232, 250, 150)
  }
  return data
}

const STRIP_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 iRect; // x, z, yMin, yMax
layout(location=2) in vec4 iMeta; // seed, snow, crossAngle, alpha

uniform mat3 camera;
uniform vec2 lens;
uniform vec3 eye;
uniform float time;

out vec2 vUv;
out vec3 vRel;
out float vAlpha;

void main() {
  float snow = iMeta.y;
  float ang = iMeta.z;
  vec2 side = vec2(cos(ang), sin(ang)) * (aCorner.x * 0.5);
  float wy = mix(iRect.z, iRect.w, aCorner.y);
  float sway = snow * sin(time * 1.4 + iMeta.x * 6.283 + wy * 0.35) * 0.25;
  vec3 pos = vec3(iRect.x + side.x + sway, wy, iRect.y + side.y);
  vRel = pos - eye;
  float h = max(0.5, iRect.w - iRect.z);
  float speed = snow > 0.5 ? 2.4 : 15.0;
  float uBase = snow > 0.5 ? 0.5 : 0.0;
  vUv = vec2(uBase + (aCorner.x + 0.5) * 0.5, (wy / 4.0) + time * (speed / 4.0) + iMeta.x);
  vAlpha = iMeta.w * smoothstep(0.0, 1.5, h);
  vec3 view = transpose(camera) * vRel;
  gl_Position = vec4(view.xy * lens, -view.z - 0.08, -view.z);
}
`

const STRIP_FS = `#version 300 es
precision highp float;
uniform sampler2D weatherTex;
uniform float daylight, flash;
in vec2 vUv;
in vec3 vRel;
in float vAlpha;
out vec4 color;

void main() {
  vec4 t = texture(weatherTex, vec2(vUv.x, fract(vUv.y)));
  if (t.a < 0.05) discard;
  float distFade = 1.0 - smoothstep(5.0, 9.5, length(vRel.xz));
  vec3 lit = t.rgb * (0.38 + 0.62 * daylight + flash * 0.45);
  color = vec4(lit, t.a * vAlpha * distFade * 0.72);
}
`

const SPLASH_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 iSplash; // x, y, z, phase

uniform mat3 camera;
uniform vec2 lens;
uniform vec3 eye;

out vec2 vLocal;
out float vPhase;

void main() {
  vLocal = vec2(aCorner.x * 2.0, aCorner.y * 2.0 - 1.0);
  vPhase = iSplash.w;
  float r = 0.06 + vPhase * 0.16;
  vec3 rel = iSplash.xyz - eye + vec3(vLocal.x * r, 0.03 + sin(vPhase * 3.14159) * 0.08, vLocal.y * r);
  vec3 view = transpose(camera) * rel;
  gl_Position = vec4(view.xy * lens, -view.z - 0.08, -view.z);
}
`

const SPLASH_FS = `#version 300 es
precision highp float;
uniform float daylight, strength;
in vec2 vLocal;
in float vPhase;
out vec4 color;

void main() {
  float d = length(vLocal);
  float ring = smoothstep(0.95, 0.65, d) * smoothstep(0.25, 0.55, d);
  if (ring < 0.05) discard;
  float a = ring * (1.0 - vPhase) * strength * 0.55;
  color = vec4(vec3(0.74, 0.86, 0.98) * (0.45 + 0.55 * daylight), a);
}
`

function compile(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const prog = gl.createProgram()!
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const sh = gl.createShader(type)!
    gl.shaderSource(sh, src)
    gl.compileShader(sh)
    gl.attachShader(prog, sh)
    gl.deleteShader(sh)
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const err = gl.getShaderInfoLog(sh)
      gl.deleteProgram(prog)
      throw new Error(err ?? 'Weather shader error')
    }
  }
  gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const err = gl.getProgramInfoLog(prog)
    gl.deleteProgram(prog)
    throw new Error(err ?? 'Weather shader link error')
  }
  return prog
}

export class WeatherRenderer {
  private gl: WebGL2RenderingContext
  private stripProg!: WebGLProgram
  private splashProg!: WebGLProgram
  private tex!: WebGLTexture
  private stripVao!: WebGLVertexArrayObject
  private splashVao!: WebGLVertexArrayObject
  private quadVbo!: WebGLBuffer
  private stripVbo!: WebGLBuffer
  private splashVbo!: WebGLBuffer
  private su: Record<string, WebGLUniformLocation | null> = {}
  private pu: Record<string, WebGLUniformLocation | null> = {}
  private stripData = new Float32Array(MAX_STRIPS * STRIP_FLOATS)
  private splashData = new Float32Array(MAX_SPLASHES * SPLASH_FLOATS)
  private disposed = false

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl
    this.init(gl)
  }

  private init(gl: WebGL2RenderingContext): void {
    this.gl = gl
    this.disposed = false
    this.stripProg = compile(gl, STRIP_VS, STRIP_FS)
    for (const k of ['camera', 'lens', 'eye', 'time', 'weatherTex', 'daylight', 'flash']) {
      this.su[k] = gl.getUniformLocation(this.stripProg, k)
    }
    this.splashProg = compile(gl, SPLASH_VS, SPLASH_FS)
    for (const k of ['camera', 'lens', 'eye', 'daylight', 'strength']) {
      this.pu[k] = gl.getUniformLocation(this.splashProg, k)
    }

    this.tex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, this.tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 32, 64, 0, gl.RGBA, gl.UNSIGNED_BYTE, paintWeatherTexture())
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT)

    this.quadVbo = gl.createBuffer()!
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadVbo)
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-0.5, 0, 0.5, 0, 0.5, 1, -0.5, 0, 0.5, 1, -0.5, 1]),
      gl.STATIC_DRAW,
    )

    this.stripVao = gl.createVertexArray()!
    gl.bindVertexArray(this.stripVao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadVbo)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0)

    this.stripVbo = gl.createBuffer()!
    gl.bindBuffer(gl.ARRAY_BUFFER, this.stripVbo)
    gl.bufferData(gl.ARRAY_BUFFER, this.stripData.byteLength, gl.DYNAMIC_DRAW)
    gl.enableVertexAttribArray(1)
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, STRIP_FLOATS * 4, 0)
    gl.vertexAttribDivisor(1, 1)
    gl.enableVertexAttribArray(2)
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, STRIP_FLOATS * 4, 16)
    gl.vertexAttribDivisor(2, 1)

    this.splashVao = gl.createVertexArray()!
    gl.bindVertexArray(this.splashVao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadVbo)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0)

    this.splashVbo = gl.createBuffer()!
    gl.bindBuffer(gl.ARRAY_BUFFER, this.splashVbo)
    gl.bufferData(gl.ARRAY_BUFFER, this.splashData.byteLength, gl.DYNAMIC_DRAW)
    gl.enableVertexAttribArray(1)
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, SPLASH_FLOATS * 4, 0)
    gl.vertexAttribDivisor(1, 1)

    gl.bindVertexArray(null)
  }

  restore(gl: WebGL2RenderingContext): void {
    this.init(gl)
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    const gl = this.gl
    gl.deleteBuffer(this.quadVbo)
    gl.deleteBuffer(this.stripVbo)
    gl.deleteBuffer(this.splashVbo)
    gl.deleteVertexArray(this.stripVao)
    gl.deleteVertexArray(this.splashVao)
    gl.deleteTexture(this.tex)
    gl.deleteProgram(this.stripProg)
    gl.deleteProgram(this.splashProg)
  }

  draw(
    wf: WeatherFrame,
    eye: Vec3,
    camMat: Float32Array,
    lensX: number,
    lensY: number,
    daylight: number,
    time: number,
  ): void {
    if (this.disposed || wf.strength <= 0.01 || wf.kind === 'dry') return
    const gl = this.gl
    const snow = wf.kind === 'snow' ? 1 : 0
    const yTop = Math.min(128, eye.y + 11)
    const yBot = Math.max(0, eye.y - 8)

    let stripCount = 0
    let splashCount = 0

    for (let dz = -ROOF_RADIUS; dz <= ROOF_RADIUS; dz++) {
      for (let dx = -ROOF_RADIUS; dx <= ROOF_RADIUS; dx++) {
        const d2 = dx * dx + dz * dz
        if (d2 > ROOF_RADIUS * ROOF_RADIUS + 4) continue
        const roof = wf.roofs[(dz + ROOF_RADIUS) * ROOF_SPAN + (dx + ROOF_RADIUS)]
        const yMin = Math.max(roof, yBot)
        if (yMin >= yTop - 0.5) continue
        const wx = wf.originX + dx + 0.5
        const wz = wf.originZ + dz + 0.5
        const h = Math.abs(Math.imul(wf.originX + dx, 73856093) ^ Math.imul(wf.originZ + dz, 19349663))
        const seed = (h & 1023) / 1024

        // Crossed strip pair at each exposed column
        for (let k = 0; k < 2 && stripCount < MAX_STRIPS; k++) {
          const o = stripCount * STRIP_FLOATS
          this.stripData[o] = wx
          this.stripData[o + 1] = wz
          this.stripData[o + 2] = yMin
          this.stripData[o + 3] = yTop
          this.stripData[o + 4] = seed + k * 0.37
          this.stripData[o + 5] = snow
          this.stripData[o + 6] = k === 0 ? PI * 0.25 : PI * 0.75
          this.stripData[o + 7] = wf.strength
          stripCount++
        }

        // Small splashes on exposed surfaces near player during rain
        if (!snow && d2 <= 36 && roof >= yBot && roof <= eye.y + 4 && splashCount < MAX_SPLASHES && (h & 3) === 0) {
          const phase = (time * 3.8 + seed * 11) % 1
          const so = splashCount * SPLASH_FLOATS
          this.splashData[so] = wx + (seed - 0.5) * 0.6
          this.splashData[so + 1] = roof
          this.splashData[so + 2] = wz + (((h >> 10) & 255) / 255 - 0.5) * 0.6
          this.splashData[so + 3] = phase
          splashCount++
        }
      }
    }

    if (stripCount === 0) return

    gl.enable(gl.BLEND)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
    gl.depthMask(false)
    gl.disable(gl.CULL_FACE)

    gl.useProgram(this.stripProg)
    gl.uniformMatrix3fv(this.su.camera, false, camMat)
    gl.uniform2f(this.su.lens, lensX, lensY)
    gl.uniform3f(this.su.eye, eye.x, eye.y, eye.z)
    gl.uniform1f(this.su.time, time)
    gl.uniform1f(this.su.daylight, daylight)
    gl.uniform1f(this.su.flash, wf.flash)
    gl.uniform1i(this.su.weatherTex, 0)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.tex)

    gl.bindVertexArray(this.stripVao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.stripVbo)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.stripData.subarray(0, stripCount * STRIP_FLOATS))
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, stripCount)

    if (splashCount > 0) {
      gl.useProgram(this.splashProg)
      gl.uniformMatrix3fv(this.pu.camera, false, camMat)
      gl.uniform2f(this.pu.lens, lensX, lensY)
      gl.uniform3f(this.pu.eye, eye.x, eye.y, eye.z)
      gl.uniform1f(this.pu.daylight, daylight)
      gl.uniform1f(this.pu.strength, wf.strength)
      gl.bindVertexArray(this.splashVao)
      gl.bindBuffer(gl.ARRAY_BUFFER, this.splashVbo)
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.splashData.subarray(0, splashCount * SPLASH_FLOATS))
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, splashCount)
    }

    gl.bindVertexArray(null)
    gl.depthMask(true)
    gl.enable(gl.CULL_FACE)
  }
}
