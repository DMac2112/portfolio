import { B, WOODS } from './blocks'
import { hash } from './noise'

export function tree(seed: number, x: number, y: number, z: number, kind: number,
                     place: (x: number, y: number, z: number, id: number) => void) {
  const wood = WOODS[kind]
  const log = B[wood+'_log'], leaves = B[wood+'_leaves']
  const h = 4 + kind + hash(seed,x,z,85)%3
  for (let j=0;j<h;j++) place(x,y+j,z,log)
  const base = kind === 2 ? 2 : h-3
  for (let j=base;j<=h;j++) {
    const r = kind === 2 ? (j === h ? 0 : j === h-1 ? 1 : 2-(j-base)%2) : j >= h-1 ? 1 : 2
    for (let i=-r;i<=r;i++) for (let k=-r;k<=r;k++) {
      if (!i && !k && j<h) continue
      if (r && Math.abs(i*k) === r*r && (kind === 2 || j === h || hash(seed,x+i,z+k,j)&1)) continue
      place(x+i,y+j,z+k,leaves)
    }
  }
}
