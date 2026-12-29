import { B } from './blocks'
import { Chunk, index } from './chunk'
import { hash, random } from './noise'

// Replay the same paths in every intersecting chunk. Clip the brush, never the walk.
export function carve(c: Chunk, seed: number) {
  const x0 = c.cx*16, z0 = c.cz*16
  const lava = B.lava
  for (let gx=(x0-68)>>5;gx<=(x0+83)>>5;gx++)
    for (let gz=(z0-68)>>5;gz<=(z0+83)>>5;gz++) {
      const rand = random(hash(seed,gx,gz,300))
      let x = gx*32+rand()*32-x0, z = gz*32+rand()*32-z0
      let y = 6+rand()*50, angle = rand()*6.28, slope = rand()-.5
      const hall = Math.floor(rand()*45)+6
      for (let s=0;s<60;s++) {
        x += Math.cos(angle)
        z += Math.sin(angle)
        y += slope
        angle += (rand()-.5)*.57
        slope = slope*.89 + (rand()-.5)*.4
        const r = 1.65 + Math.sin(s*.22)*.42 + Math.max(0, 4-Math.abs(hall-s))
        if (x+r<0 || x-r>15 || z+r<0 || z-r>15) continue
        for (let i=Math.max(0,Math.ceil(x-r));i<=Math.min(15,x+r);i++)
          for (let k=Math.max(0,Math.ceil(z-r));k<=Math.min(15,z+r);k++) {
            const d = r*r-(i-x)**2-(k-z)**2
            if (d<=0) continue
            const dy = Math.sqrt(d)*.8
            const limit = Math.min(y+dy,c.height[k*16+i]-5)
            for (let j=Math.max(3,Math.ceil(y-dy));j<=limit;j++)
              c.ids[index(i,j,k)] = j<10 ? lava : 0
          }
      }
    }
}

const ores = [
  [B.coal_ore, 95, 14, 11], [B.iron_ore, 63, 11, 8],
  [B.gold_ore, 31, 3, 7], [B.diamond_ore, 15, 2, 5], [B.gravel, 68, 6, 12],
]
export function veins(c: Chunk, seed: number) {
  const stone = B.stone
  for (let dx=-1;dx<=1;dx++) for (let dz=-1;dz<=1;dz++) {
    const rand = random(hash(seed,c.cx+dx,c.cz+dz,301))
    for (const [id,max,count,len] of ores) for (let n=0;n<count;n++) {
      let x = dx*16+Math.floor(rand()*16), z = dz*16+Math.floor(rand()*16)
      let y = 3+Math.floor(rand()*(max-2))
      for (let j=0;j<len;j++) {
        const p = index(x,y,z)
        if ((x|z)>>>4 === 0 && c.ids[p] === stone) c.ids[p] = id
        const dir = Math.floor(rand()*6), step = dir&1 ? 1 : -1
        if (dir<2) x += step
        else if (dir<4) z += step
        else y = Math.max(3,Math.min(max,y+step))
      }
    }
  }
}
