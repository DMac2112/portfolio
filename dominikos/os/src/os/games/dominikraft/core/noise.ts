// Integer grid hash. Independent streams use different salts, never shared RNG state.
export function hash(seed: number, x: number, z: number, salt = 0) {
  let n = seed ^ Math.imul(x, 0x9e3779b1) ^ Math.imul(z, 0x85ebca77) ^ Math.imul(salt, 0xc2b2ae3d)
  n = Math.imul(n ^ n >>> 16, 0x7feb352d)
  n = Math.imul(n ^ n >>> 15, 0x846ca68b)
  return (n ^ n >>> 16) >>> 0
}
export function random(seed: number) {
  return () => hash(seed++, 43, 7) / 4294967296
}
export function smooth(t: number) {
  t = Math.max(0, Math.min(1, t))
  return t*t*(3-2*t)
}
export function noise(seed: number, x: number, z: number, scale: number) {
  x /= scale
  z /= scale
  const i = Math.floor(x), j = Math.floor(z)
  const u = smooth(x-i), v = smooth(z-j)
  const a = hash(seed,i,j), b = hash(seed,i+1,j)
  const c = hash(seed,i,j+1), d = hash(seed,i+1,j+1)
  return ((a+(b-a)*u)*(1-v)+(c+(d-c)*u)*v) / 2147483648 - 1
}
