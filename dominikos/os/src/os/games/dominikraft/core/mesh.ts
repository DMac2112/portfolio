// meshChunk(c) → {solid, cutout, transparent}, each a Uint32Array, draw TRIANGLES CCW.
// Vertex = two unsigned words, 8-byte stride. Bit ranges inclusive, low bit first.
// A: x 0..8, z 9..17, y 18..29 (chunk-local sixteenths), corner 30..31.
// Corner 0,1,2,3 → UV (0,1),(1,1),(1,0),(0,0), texture origin top left.
// B: tile 0..7 (TILES index), face 8..10 (-X,+X,-Y,+Y,-Z,+Z: the part of the picture at that place;
// 6: the whole picture from corner to corner, 7: the piece a torch is painted on).
// B: AO 11..12 (0 clear .. 3 darkest), sky 13..18, block 19..24.
// Both light fields sum four samples, divide by 60 for 0..1. Interpolate per vertex.
// B: tint 25..26 (0 none, 1 grass, 2 leaves, 3 water), face shade 27..30 / 10.
// B: bit 31 = composite grass_side_overlay with grass tint over untinted base.
// Add chunk origin (cx*16,0,cz*16) after unpacking A. No index buffer.
import { B, BLOCKS, FACING, OPAQUE, POT_PLANTS, TILE, FAMILY, emission, faceTile } from './blocks'
import { Chunk } from './chunk'
import { boxes, FULL } from './shapes'
import { dustJoins } from './signal'
import { RAIL_LIFT, railExits, railShape } from './rails'

export interface Mesh { solid:Uint32Array; cutout:Uint32Array; transparent:Uint32Array }
class Buffer {
  data=new Uint32Array(8192)
  n=0
  quad(a:Uint32Array,b:Uint32Array,flip:boolean) {
    if (this.n+12>this.data.length) {
      const next=new Uint32Array(this.data.length*2)
      next.set(this.data)
      this.data=next
    }
    const order=flip ? flipped : normal
    for (let j=0;j<6;j++) {
      const k=order[j]
      this.data[this.n++]=a[k]
      this.data[this.n++]=b[k]
    }
  }
  finish() {
    const out=this.data.slice(0,this.n)
    this.n=0
    return out
  }
}
const normal=[0,1,2,0,2,3], flipped=[0,1,3,1,2,3]
const layers=[new Buffer(),new Buffer(),new Buffer()]
const layer=Uint8Array.from(BLOCKS,b=>b.shape==='liquid' || b.id===B.glass || b.id===B.coloured_glass || b.id===B.glass_pane || b.id===B.coloured_pane || b.id===B.ice ?
  2 : b.tint==='leaves' || b.id===B.cage || ['cross','door','trapdoor','ladder','picture','torch','fence','gate','pane','lantern','pot','dust','lever','button','plate','repeater','head','rail'].includes(b.shape) ? 1 : 0)
// Glass and panes share cell borders: no seam faces between them. 1 pane, 2 glass cube. Two glass cubes of
// different ids or kinds keep their faces: they differ in colour.
const paney=Uint8Array.from(BLOCKS,b=>b.shape==='pane' ? 1 : b.id===B.glass || b.id===B.coloured_glass ? 2 : 0)
const tint=Uint8Array.from(BLOCKS,b=>['none','grass','leaves','water'].indexOf(b.tint))

// Reusable one-cell halo, including diagonal chunks for corner samples.
const stride=[1,324,18], offset=[-1,1,-324,324,-18,18]
const ids=new Uint8Array(324*130), meta=ids.slice(), sky=ids.slice(), light=ids.slice()
function halo(c:Chunk, lookup?:(cx:number,cz:number)=>Chunk|undefined) {
  ids.fill(0)
  ids.fill(B.bedrock,0,324)
  meta.fill(0)
  sky.fill(15)
  sky.fill(0,0,324)
  light.fill(0)
  for (let dx=-1;dx<=1;dx++) for (let dz=-1;dz<=1;dz++) {
    const x=dx>0 ? 1 : 0, z=dz>0 ? 3 : 2
    const linked=dx && dz ? c.neighbors[x]?.neighbors[z] ?? c.neighbors[z]?.neighbors[x]
      : dx ? c.neighbors[x] : dz ? c.neighbors[z] : c
    const n=linked ?? lookup?.(c.cx+dx,c.cz+dz)
    if (!n) continue
    const startX=dx<0 ? -1 : dx>0 ? 16 : 0, startZ=dz<0 ? -1 : dz>0 ? 16 : 0
    for (let y=0;y<128;y++) for (let k=startZ;k<(dz ? startZ+1 : 16);k++) {
      let p=y*256+(k&15)*16+(startX&15), q=(y+1)*324+(k+1)*18+startX+1
      for (let i=0;i<(dx ? 1 : 16);i++,p++,q++) {
        ids[q]=n.ids[p]
        meta[q]=n.meta[p]
        sky[q]=n.sky[p]
        light[q]=n.light[p]
      }
    }
  }
}
const shade=[6,6,5,10,8,8,10]
const us=[2,2,0,0,0,0], vs=[1,1,2,2,1,1]
const uSign=[1,-1,1,1,-1,1], vSign=[1,1,1,-1,1,1]
const shifts=[0,18,9]
const pos=new Uint32Array(4), attr=pos.slice(), value=pos.slice()
const pack=(x:number,y:number,z:number)=>x|(y<<18)|(z<<9)

let skin=-1 // a tile to use in place of the block's own
let fit=-1 // 6 or 7 in place of the face, see B above
// Lantern, pot and bed are painted to fill their faces.
const fits=Int8Array.from(BLOCKS,b=>b.shape==='torch' ? 7 : ['lantern','pot','bed'].includes(b.shape) ? 6 : -1)
function face(p:number,origin:number,f:number,plane:number,
              u0:number,u1:number,v0:number,v1:number) {
  const id=ids[p], axis=f>>1, u=us[f], v=vs[f]
  const outside=plane===(f&1 ? 16 : 0)
  const q=outside ? p+offset[f] : p
  // Inset faces are inside the lit cell. Adjacent buried blocks are not their corners.
  const inset=!outside && BLOCKS[id].shape!=='liquid'
  const snowy=id===B.grass && ids[p+324]===B.snow
  const overlay=id===B.grass && axis!==1 && !snowy
  const color=id===B.grass && f!==3 ? 0 : tint[id]
  const base=(skin<0 ? faceTile(id,meta[p],f,snowy) : skin) | (fit<0 ? f : fit)<<8 | color<<25 | shade[f]<<27 | (+overlay<<31)
  const source=Math.max(emission(id,meta[p]),light[p]), planeOrigin=origin+(plane<<shifts[axis])
  for (let k=0;k<4;k++) {
    const right=(k===1 || k===2)===(uSign[f]>0), high=(k>=2)===(vSign[f]>0)
    const a=inset ? q : q+(right ? stride[u] : -stride[u]), b=inset ? q : q+(high ? stride[v] : -stride[v])
    const corner=a+b-q, sides=OPAQUE[ids[a]]+OPAQUE[ids[b]], closed=sides===2
    const ao=closed ? 3 : sides+OPAQUE[ids[corner]]
    const sun=sky[q]+sky[a]+sky[b]+(closed ? sky[q] : sky[corner])
    const glow=Math.max(4*source,light[q]+light[a]+light[b]+(closed ? light[q] : light[corner]))
    value[k]=sun+glow+(3-ao)*16
    pos[k]=(planeOrigin+((right ? u1 : u0)<<shifts[u])+
      ((high ? v1 : v0)<<shifts[v])) | k<<30
    attr[k]=base | ao<<11 | sun<<13 | glow<<19
  }
  layers[layer[id]].quad(pos,attr,value[0]+value[2]>value[1]+value[3])
}

function cross(p:number,origin:number,h:number) {
  const id=ids[p]
  attr.fill(faceTile(id,meta[p],0) | 6<<8 | sky[p]<<15 | light[p]<<21 | tint[id]<<25 | 10<<27)
  for (let i=0;i<4;i++) {
    const a=pack(i&1 ? 16 : 0,0,i&2 ? 16 : 0)
    const b=pack(16,0,16)-a
    pos[0]=origin+a
    pos[1]=(origin+b) | 1<<30
    pos[2]=(origin+b+(h<<18)) | 2<<30
    pos[3]=(origin+a+(h<<18)) | 3<<30
    layers[1].quad(pos,attr,false)
  }
}

// The lantern and pot pictures are drawn at their true place in the cell. Each box face is
// stretched over the whole tile at its plane, so the art lands exactly on the box.
function art(p:number,origin:number,parts:Uint8Array,dy:number) {
  for (let f=0;f<6;f++) {
    const plane=parts[(f>>1)+(f&1 ? 3 : 0)]
    if (f>>1===1) face(p,origin,f,plane,0,16,0,16)
    else face(p,origin,f,plane,0,16,dy,16+dy)
  }
}
// The plant in a pot: its own tile as a small cross, 10 high above the soil at y 6.
function potted(p:number,origin:number,plant:number) {
  attr.fill(faceTile(plant,0,0) | 6<<8 | sky[p]<<15 | light[p]<<21 | tint[plant]<<25 | 10<<27)
  const low=6<<18, high=16<<18
  for (let i=0;i<4;i++) {
    const a=pack(i&1 ? 13 : 3,0,i&2 ? 13 : 3)
    const b=pack(16,0,16)-a
    pos[0]=origin+a+low
    pos[1]=(origin+b+low) | 1<<30
    pos[2]=(origin+b+high) | 2<<30
    pos[3]=(origin+a+high) | 3<<30
    layers[1].quad(pos,attr,false)
  }
}

// Subtract touching rectangles from a face. Handles both halves of a stair,
// the back of a step against a slab, and the exposed rim between liquid levels.
function clip(p:number,origin:number,f:number,plane:number,
              u0:number,u1:number,v0:number,v1:number,other:Uint8Array,start:number,touch:number) {
  const u=us[f],v=vs[f],axis=f>>1
  for (let j=start;j<other.length;j+=6) {
    if (other[j+axis+(f&1 ? 0 : 3)]!==touch) continue
    const l=Math.max(u0,other[j+u]), r=Math.min(u1,other[j+u+3])
    const b=Math.max(v0,other[j+v]), t=Math.min(v1,other[j+v+3])
    if (l>=r || b>=t) continue
    if (u0<l) clip(p,origin,f,plane,u0,l,v0,v1,other,j+6,touch)
    if (r<u1) clip(p,origin,f,plane,r,u1,v0,v1,other,j+6,touch)
    if (v0<b) clip(p,origin,f,plane,l,r,v0,b,other,j+6,touch)
    if (t<v1) clip(p,origin,f,plane,l,r,t,v1,other,j+6,touch)
    return
  }
  face(p,origin,f,plane,u0,u1,v0,v1)
}
function geometry(p:number) {
  const id=ids[p]
  if ((id===B.water || id===B.lava) && ids[p+324]===id) return FULL
  return boxes(id,meta[p])
}
// Dust: a dot, plus an arm toward each join. One join draws the line straight through.
// Arms are cut out of the plus painted in the tile, so the picture lands where it belongs.
let at=0
const around={get:(x:number,y:number,z:number)=>ids[at+x+z*18+y*324], meta:(x:number,y:number,z:number)=>meta[at+x+z*18+y*324]}
const ARMS=[[7,9,0,6],[10,16,7,9],[7,9,10,16],[0,6,7,9]]
function dust(p:number,origin:number) {
  at=p
  const j=dustJoins(around,0,0,0)
  skin=meta[p]&15 ? TILE.spark_dust_on : TILE.spark_dust
  face(p,origin,3,1,6,10,6,10)
  const flat=j&15, line=[1,2,4,8].includes(flat) ? flat|(flat<<2|flat>>2)&15 : flat
  for (let d=0;d<4;d++) {
    if (line>>d&1) { const [x0,x1,z0,z1]=ARMS[d]; face(p,origin,3,1,x0,x1,z0,z1) }
    if (j>>(4+d)&1) {
      // Up the wall of the side the dust climbs.
      const f=FACING[d]^1, plane=FACING[d]&1 ? 15 : 1
      face(p,origin,f,plane,7,9,0,16)
    }
  }
  skin=-1
}
// A rail is one flat quad just above the floor; a slope runs from the low edge to a block higher at the high edge.
// The picture runs north-south, so it turns a quarter for east-west and for each curve.
const TURNS=[0,1,1,1,0,0,0,1,2,3]
function rail(p:number,origin:number) {
  const id=ids[p], s=railShape(id,meta[p]), {exits,up}=railExits(s), turn=TURNS[s], [hx,hz]=exits[up<0 ? 0 : up]
  attr.fill(faceTile(id,meta[p],3) | 6<<8 | sky[p]<<15 | light[p]<<21 | 10<<27)
  for (let i=0;i<4;i++) {
    // Corners 0..3 of a top face run (0,16), (16,16), (16,0), (0,0) in x,z.
    const x=((i&1)^(i>>1))*16, z=(1-(i>>1))*16
    const rise=up>=0 && ((hx ? x : z)===16)===(hx+hz>0) ? 16 : 0
    pos[i]=(origin+pack(x,RAIL_LIFT+rise,z)) | ((i+turn)&3)<<30
  }
  layers[1].quad(pos,attr,false)
}
function block(p:number,origin:number) {
  const id=ids[p], shape=BLOCKS[id].shape
  if (shape==='dust') return dust(p,origin)
  if (shape==='rail') return rail(p,origin)
  const parts=shape==='cube' ? FULL : geometry(p)
  if (shape==='cross') {
    cross(p,origin,parts[4])
    return
  }
  fit=fits[id]
  const cake=id===B.cake
  if (shape==='lantern') {
    art(p,origin,parts,parts[1])
    if (meta[p]&1) {
      // The chain: a thin box in the tile of the bars.
      skin=TILE.iron_bars
      for (let f=0;f<6;f++) face(p,origin,f,parts[6+(f>>1)+(f&1 ? 3 : 0)],parts[6+us[f]],parts[9+us[f]],parts[6+vs[f]],parts[9+vs[f]])
      skin=-1
    }
    return
  }
  if (shape==='pot') {
    art(p,origin,parts,0)
    const plant=POT_PLANTS[meta[p]-1]
    if (plant) potted(p,origin,plant)
    return
  }
  for (let j=0;j<parts.length;j+=6) for (let f=0;f<6;f++) {
    const plane=parts[j+(f>>1)+(f&1 ? 3 : 0)], u=us[f], v=vs[f]
    if (cake) skin=f===0 && meta[p] ? TILE.cake_inner : -1
    else if (shape==='repeater' && j) skin=meta[p]&16 ? TILE.spark_block : TILE.piston_inner
    else if (shape==='lever') skin=j ? TILE.oak_planks : TILE.cobblestone
    else if (shape==='desk' && j) skin=f===3 ? TILE.learning_book_top : TILE.learning_book_side
    let mask:Uint8Array|undefined, touch=plane
    if (plane===(f&1 ? 16 : 0)) {
      const q=p+offset[f], n=ids[q]
      if (OPAQUE[n]) continue
      if (n && (n===id && (!FAMILY[id] || (meta[q]^meta[p])<16) || !layer[n] || paney[n] && paney[id] && (paney[n]|paney[id])&1)) {
        mask=geometry(q)
        if (mask===FULL) continue
        touch=f&1 ? 0 : 16
      }
    } else if (parts.length>6) mask=parts
    if (mask) clip(p,origin,f,plane,parts[j+u],parts[j+u+3],parts[j+v],parts[j+v+3],mask,0,touch)
    else face(p,origin,f,plane,parts[j+u],parts[j+u+3],parts[j+v],parts[j+v+3])
  }
  skin=-1
}

export function meshChunk(c:Chunk, lookup?:(cx:number,cz:number)=>Chunk|undefined):Mesh {
  halo(c,lookup)
  for (let y=0;y<128;y++) for (let z=0;z<16;z++) {
    let p=(y+1)*324+(z+1)*18+1
    for (let x=0;x<16;x++,p++) {
      if (!ids[p]) continue
      if (OPAQUE[ids[p]] && OPAQUE[ids[p-1]] && OPAQUE[ids[p+1]] && OPAQUE[ids[p-18]] &&
          OPAQUE[ids[p+18]] && OPAQUE[ids[p-324]] && OPAQUE[ids[p+324]]) continue
      block(p,pack(x*16,y*16,z*16))
    }
  }
  return {solid:layers[0].finish(), cutout:layers[1].finish(), transparent:layers[2].finish()}
}
