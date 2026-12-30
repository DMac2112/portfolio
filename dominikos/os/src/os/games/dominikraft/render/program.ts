/** Compiles and links one program; any failure frees it and throws. */
export function buildProgram(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const prog = gl.createProgram()!
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const sh = gl.createShader(type)!
    gl.shaderSource(sh, src)
    gl.compileShader(sh)
    gl.attachShader(prog, sh)
    gl.deleteShader(sh)
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) { const err = gl.getShaderInfoLog(sh); gl.deleteProgram(prog); throw new Error(err ?? 'Shader compile failed') }
  }
  gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { const err = gl.getProgramInfoLog(prog); gl.deleteProgram(prog); throw new Error(err ?? 'Shader link failed') }
  return prog
}
