import { memo, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { B, BLOCKS, TILES, faceTile } from '../core/blocks'
import { clockKey, compassKey, paintHud, paintItem } from '../art/icons'
import { I, ITEMS } from '../core/items'
import { dials } from '../render/dial'
import { paintTile } from '../render/tiles'
import { FENCE_ICONS, denser, paintFenceIcon } from '../render/hand'
import type { Hud } from '../session'

const textures=new Map<number,HTMLCanvasElement>()
function tile(id:number,f:number,meta=0) {
  const i=faceTile(id,meta,f), k=(id*256+meta)*256+i
  if (textures.has(k)) return textures.get(k)!
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=16
  const ctx=canvas.getContext('2d')!
  const image=ctx.createImageData(16,16)
  image.data.set(denser(paintTile(TILES[i])))
  const tint=BLOCKS[id].tint
  const color=tint==='leaves'?[.36,.73,.265]:tint==='water'?[.24,.57,.97]:
    tint==='grass' && (id!==B.grass || f===3)?[.55,.87,.31]:null
  if (color) for (let j=0;j<1024;j+=4) for (let m=0;m<3;m++) image.data[j+m]*=color[m]
  ctx.putImageData(image,0,0)
  textures.set(k,canvas)
  return canvas
}

export const BlockIcon=memo(function BlockIcon({id}:{id:number}) {
  const ref=useRef<HTMLCanvasElement>(null)
  // A compass or clock shows the frame for the world right now; every other picture ignores it.
  const frame=useSyncExternalStore(dials.subscribe,()=>dials.frame(id))
  useLayoutEffect(()=>{
    const c=ref.current!.getContext('2d')!
    c.resetTransform()
    c.clearRect(0,0,48,48)
    c.imageSmoothingEnabled=false
    if (!id) return
    // A family item (coloured glass) is drawn as its block of that kind.
    const item=ITEMS[id],bid=id>=256?item?.block||0:id,meta=id>=256?item?.kind<<4||0:0
    const shape=BLOCKS[bid]?.shape
    if ((id>=256 && !bid) || FENCE_ICONS.includes(id)) {
      const icon=document.createElement('canvas')
      icon.width=icon.height=16
      const ctx=icon.getContext('2d')!,image=ctx.createImageData(16,16)
      image.data.set(id>=256 && !bid?paintItem(frame>=0?(id===I.clock?clockKey(frame):compassKey(frame)):ITEMS[id].key):paintFenceIcon(id))
      ctx.putImageData(image,0,0)
      const pad=id>=256 && !bid?0:2
      c.drawImage(icon,pad,pad,48-pad*2,48-pad*2)
      return
    }
    if (['door','trapdoor','torch','cross','ladder','picture'].includes(shape)) {
      c.drawImage(tile(bid,4,meta),2,2,44,44)
      return
    }
    // Project the upper face and two visible sides of each tread.
    const prism=(depth:number,height:number,base:number)=>{
      const offset=16-depth, y=1+(16-base-height)*1.5
      const side=(face:number,shade:number,w:number)=>{
        c.drawImage(tile(bid,face,meta),0,16-base-height,w,height,0,0,w,height)
        c.fillStyle='rgba(12,21,34,'+shade+')'
        c.fillRect(0,0,w,height)
      }
      c.setTransform(1.375,.6875,-1.375,.6875,24,y)
      c.drawImage(tile(bid,3,meta),0,0,16,depth,0,0,16,depth)
      c.setTransform(1.375,.6875,0,1.5,2+1.375*offset,y+.6875*depth)
      side(4,.09,16)
      c.setTransform(1.375,-.6875,0,1.5,24+1.375*offset,y+11+.6875*depth)
      side(1,.32,depth)
    }
    prism(16,shape==='slab' || shape==='stairs' || shape==='cake'?8:shape==='desk' || shape==='anvil'?12:shape==='bed'?9:shape==='carpet'?2:16,0)
    if (shape==='stairs') prism(8,8,8)
  },[id,frame])
  return <canvas aria-hidden="true" ref={ref} width={48} height={48}/>
})

export function Bar({hud,select}:{hud:Hud;select:(i:number)=>void}) {
  return <div className="dk-bar">
    {hud.slots.map((id,i)=><button key={i} type="button" aria-pressed={i===hud.selected}
      aria-label={`Slot ${i+1}, ${id?ITEMS[id].name:'empty'}`} title={ITEMS[id]?.name} onClick={()=>select(i)}>
      {hud.status && <Glyph name={i===hud.selected?'selected_slot':'slot'}/>}
      <BlockIcon id={id}/><Wear id={id} wear={hud.status?.wear[i]??0}/><Shine on={hud.status?.shine[i]}/>{hud.counts[i]>1 && <b>{hud.counts[i]}</b>}
    </button>)}
  </div>
}

export function Wear({id,wear}:{id:number;wear:number}) {
  if (!wear || !ITEMS[id].uses) return null
  const remaining=1-wear/ITEMS[id].uses
  return <i className="dk-wear"><i style={{width:remaining*100+'%',background:'hsl('+remaining*110+' 88% 55%)'}}/></i>
}

/** A slow light band over a thing that carries powers. CSS only. */
export const Shine=({on}:{on?:boolean})=>on?<em className="dk-shine" aria-hidden="true"/>:null

export const Glyph=memo(function Glyph({name}:{name:string}) {
  const ref=useRef<HTMLCanvasElement>(null)
  useLayoutEffect(()=>{
    const c=ref.current!.getContext('2d')!,img=c.createImageData(16,16)
    img.data.set(paintHud(name))
    c.putImageData(img,0,0)
  },[name])
  return <canvas aria-hidden ref={ref} width={16} height={16}/>
})
export function Gauges({value:v}:{value:NonNullable<Hud['status']>}) {
  function row(name:string,n:number) {
    return <div aria-label={name+' '+n} key={name}>{Array.from({length:10},(_,i)=>
      <Glyph key={i} name={name+'_'+(n>=i*2+2?'full':n>i*2?'half':'empty')}/>)}</div>
  }
  return <div className="dk-gauges">
    <div>{v.armour>0 && row('armour',v.armour)}{row('heart',v.health)}</div>
    <div>{(v.underwater || v.air<10) && <div>{Array.from({length:v.air},(_,i)=><Glyph name="bubble" key={i}/>)}</div>}
      {row('food',v.food)}</div>
  </div>
}
export function XpBar({level,progress}:{level:number;progress:number}) {
  const pct=Math.max(0,Math.min(100,progress*100))
  return <div className="dk-xp" role="progressbar" aria-label="Experience" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
    <i style={{width:pct+'%'}}/>
    {level>0 && <b>{level}</b>}
  </div>
}
