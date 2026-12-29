import { B, SOLID, WOODS } from './blocks'
import { Chunk, index, SEA, type Vec3 } from './chunk'
import { hash, noise, smooth } from './noise'
import { carve, veins } from './geology'
import { applyDungeons } from './dungeon'
import { applyVillages, keptClear } from './village'
import { tree } from './trees'

export const BIOMES = ['plains','forest','birch_forest','spruce_forest','desert',
  'savanna','mountains','beach','river','ocean'] as const
export type Biome = typeof BIOMES[number]

// Climate blends drive relief continuously. Only the surface material is quantised.
function sample(seed: number, x: number, z: number) {
  const land = noise(seed+1,x,z,154)
  const temp = noise(seed+2,x,z,100)
  const wet = noise(seed+3,x,z,71)
  const ridge = noise(seed+4,x,z,94)
  const river = Math.abs(noise(seed+5,x,z,83))
  const hills = noise(seed+6,x,z,30)
  const detail = noise(seed+7,x,z,8)
  const peaks = smooth((ridge-.16)*1.6)
  const warm = smooth((temp-.08)*3)
  const floor = 68 + land*5 + hills*(3+warm*5) + detail*1.6 + peaks*(33+9*hills)
  const coast = smooth((land+.52)*3.5)
  const bed = 48+6*hills+detail*2
  // Broaden the transition on high ground so a river never cuts a one-cell cliff.
  const bank = .11 + Math.max(0,floor-69)*.006
  const channel = smooth((bank+.018-river)/bank)
  const h = Math.floor(bed*(1-coast)+coast*(floor*(1-channel)+(58+detail)*channel))
  const edge = detail*.08
  const biome = h<SEA ? (coast<.72 ? 9 : 8) : h<=SEA+1 ? 7 :
    peaks>.43 ? 6 : temp+edge<-.33 ? 3 : temp+edge>.35 && wet<.1 ? 4 :
    temp+edge>.22 ? 5 : wet+edge>.42 ? 2 : wet+edge>.03 ? 1 : 0
  return h*16+biome
}
export function terrain(seed: number,x: number,z: number) {
  const s = sample(seed,x,z)
  return { height: s>>4, biome: BIOMES[s&15] }
}

const frequency = [13,95,84,86,0,9,3,0,0,0]
const flowers = [B.dandelion,B.poppy,B.cornflower]
const logs = WOODS.map(w => B[w+'_log'])
export function generateChunk(seed: number,cx: number,cz: number,version = 1): Chunk {
  const c = new Chunk(cx,cz)
  const x0 = cx*16, z0 = cz*16
  const map = new Uint16Array(400)
  const {ids,height} = c
  const {stone,bedrock,sand,sandstone,dirt,grass,water,gravel,clay} = B
  for (let k=-2;k<18;k++) for (let i=-2;i<18;i++) {
    const s = sample(seed,x0+i,z0+k)
    map[(k+2)*20+i+2] = s
    if ((i|k)>>>4) continue
    const h = s>>4, b = s&15, p = k*16+i
    const r = hash(seed,x0+i,z0+k,99)
    const top = b===6 && h>86 ? stone : b===4 || b===7 ? sand :
      b>=8 ? (r%8===0 ? clay : r&1 ? gravel : sand) : grass
    const soil = top===grass ? dirt : top
    height[p] = h+1
    for (let j=0;j<=h;j++) ids[p+(j<<8)] = j<1+r%3 ? bedrock : j===h ? top :
      j>h-4 ? soil : soil===sand && j>h-7 ? sandstone : stone
    for (let j=h+1;j<=SEA;j++) ids[p+(j<<8)] = water
  }
  carve(c,seed)
  veins(c,seed)
  if (version>=2) applyDungeons(c,seed)
  function put(x: number,y: number,z: number,id: number) {
    const i=x-x0, k=z-z0
    if ((i|k)>>>4 || y>=128) return
    const p=index(i,y,k), old=ids[p]
    if (old && !(logs.includes(id) && (old===B.snow || old===B.tall_grass ||
      old===B.fern || BLOCK_LEAF.has(old) || flowers.includes(old)))) return
    ids[p]=id
    if (SOLID[id]) height[p&255]=Math.max(height[p&255],y+1)
  }
  const clear = version>=2 ? keptClear(seed,c.cx,c.cz) : null
  for (let k=-2;k<18;k++) for (let i=-2;i<18;i++) {
    const p=(k+2)*20+i+2, s=map[p], b=s&15, y=(s>>4)+1
    const x=x0+i, z=z0+k, r=hash(seed,x,z,45)
    if (r%1000<frequency[b] && y<=87) {
      if (!clear?.(x,z)) tree(seed,x,y,z,b===3 ? 2 : b===2 ? 1 : 0,put)
      continue
    }
    if ((i|k)>>>4 || y<=SEA) continue
    if (b===3 || y>91) put(x,y,z,B.snow)
    else if (b===4 && r%53===0) {
      if (clear?.(x,z)) continue
      for (let j=0;j<1+r%3;j++) put(x,y+j,z,B.cactus)
    } else if (b===7 && y===SEA+1 && r%5===0 &&
        Math.min(map[p-1],map[p+1],map[p-20],map[p+20])<SEA*16) {
      for (let j=0;j<2+r%2;j++) put(x,y+j,z,B.sugar_cane)
    } else if (b<6 && b!==4) {
      if (r%509===0) put(x,y,z,B.pumpkin)
      else if (r%37===0) put(x,y,z,flowers[r%3])
      else if (r%5===0) put(x,y,z,b===1 ? B.fern : B.tall_grass)
    }
  }
  if (version>=2) applyVillages(c,seed)
  return c
}
const BLOCK_LEAF = new Set(WOODS.map(w => B[w+'_leaves']))

export function findSpawn(seed: number): Vec3 {
  // Probe full columns to exclude canopies, snow, cactus and steep shorelines.
  for (let ring=0;ring<=48;ring++) for (let dx=-ring;dx<=ring;dx++)
    for (let dz=-ring;dz<=ring;dz++) {
      if (Math.max(Math.abs(dx),Math.abs(dz))!==ring) continue
      const land=sample(seed,dx*16+8,dz*16+8)
      if ((land>>4)<SEA+2 || ![0,5,6].includes(land&15)) continue
      const c=generateChunk(seed,dx,dz)
      for (let i=6;i<=9;i++) for (let k=6;k<=9;k++) {
        const p=k*16+i, y=c.height[p]
        if (y<=SEA || c.ids[p+256*(y-1)]!==B.grass || c.ids[p+256*y]) continue
        const x=dx*16+i,z=dz*16+k
        let clear=true
        for (let a=-6;a<=6 && clear;a++) for (let b=-6;b<=6;b++) {
          const q=p+a+16*b,top=c.height[q]
          const id=c.ids[q+256*(top-1)]
          if (top<=SEA+1 || top>y+1 || Math.abs(top-y)>1+Math.max(Math.abs(a),Math.abs(b))*.5 ||
              BLOCK_LEAF.has(id) || logs.includes(id)) { clear=false; break }
        }
        // The initial camera looks north. Reject ridges and water across its sightline.
        for (let d=7;d<=23 && clear;d+=2) for (let a=-d>>1;a<=d/2;a+=3) {
          const h=sample(seed,x+a,z-d)>>4
          if (h<=SEA || h>y+.12*d) { clear=false; break }
        }
        if (clear) return {x:x+.5,y,z:z+.5}
      }
    }
  throw new Error('No dry spawn within search radius')
}
