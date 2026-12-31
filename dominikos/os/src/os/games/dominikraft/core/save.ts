import { BLOCKS } from './blocks'
import { cellMeta } from './signal'
import { Chunk, key, VOLUME } from './chunk'

// DK, version, reserved, count. Per chunk: signed cx/cz, payload length (0 = raw).
// RLE packets store id/meta and count-1 in one byte or two (high bit continues).
export function encodeChunks(chunks:Iterable<Chunk>): Uint8Array {
  const list=Array.from(chunks).filter(c=>c.modified)
  let out=new Uint8Array(1024), pos=8
  out.set([68,75,1,0])
  new DataView(out.buffer).setUint32(4,list.length,true)
  for (const c of list) {
    if (out.length<pos+10+2*VOLUME+4) {
      const next=new Uint8Array(Math.max(out.length*2,pos+14+2*VOLUME))
      next.set(out)
      out=next
    }
    const view=new DataView(out.buffer), start=pos+10
    view.setInt32(pos,c.cx,true)
    view.setInt32(pos+4,c.cz,true)
    pos=start
    for (let i=0;i<VOLUME && pos-start<65536;) {
      const id=c.ids[i], m=c.meta[i], first=i++
      while (i<VOLUME && c.ids[i]===id && c.meta[i]===m) i++
      out[pos++]=id
      out[pos++]=m
      const n=i-first-1
      if (n>=128) {
        out[pos++]=(n&127)|128
        out[pos++]=n>>7
      } else out[pos++]=n
    }
    if (pos-start>=65536) {
      out.set(c.ids,start)
      out.set(c.meta,start+VOLUME)
      pos=start+65536
    }
    view.setUint16(start-2,pos-start,true)
  }
  return out.slice(0,pos)
}

export function decodeChunks(data:Uint8Array):Chunk[] {
  const view=new DataView(data.buffer,data.byteOffset,data.length)
  function check(ok:boolean) { if (!ok) throw new Error('Invalid chunk save') }
  check(data.length>=8 && data[0]===68 && data[1]===75 && data[2]===1 && data[3]===0)
  const count=view.getUint32(4,true), list:Chunk[]=[], seen=new Set<string>()
  let pos=8
  for (let n=0;n<count;n++) {
    check(pos+10<=data.length)
    const cx=view.getInt32(pos,true), cz=view.getInt32(pos+4,true)
    const len=view.getUint16(pos+8,true)
    pos+=10
    const end=pos+(len || 65536), k=key(cx,cz)
    check(end<=data.length && !seen.has(k))
    seen.add(k)
    const c=new Chunk(cx,cz)
    if (!len) {
      c.ids.set(data.subarray(pos,pos+VOLUME))
      c.meta.set(data.subarray(pos+VOLUME,end))
      for (let i=0;i<VOLUME;i++) {
        check(c.ids[i]<BLOCKS.length)
        c.meta[i]=cellMeta(c.ids[i],c.meta[i])
      }
      pos=end
    } else {
      let i=0
      while (pos<end) {
        const id=data[pos++], m=data[pos++], lo=data[pos++]
        const next=i+1+(lo&127)+(lo&128 ? data[pos++]*128 : 0)
        check(pos<=end && id<BLOCKS.length && next<=VOLUME)
        c.ids.fill(id,i,next)
        c.meta.fill(cellMeta(id,m),i,next)
        i=next
      }
      check(i===VOLUME)
    }
    c.modified=true
    list.push(c)
  }
  check(pos===data.length)
  return list // World.attach restores height and both light fields
}
