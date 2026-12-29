import { memo, useLayoutEffect, useRef, type PointerEvent } from 'react'
import { B, BLOCKS, TILES, faceTile } from '../core/blocks'
import { paintHud, paintItem } from '../art/icons'
import { ITEMS } from '../core/items'
import { paintTile } from '../render/tiles'
import type { Input } from '../input'
import type { Hud } from '../session'

const textures=new Map<number,HTMLCanvasElement>()
function tile(id:number,f:number) {
  const i=faceTile(id,0,f), k=id*256+i
  if (textures.has(k)) return textures.get(k)!
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=16
  const ctx=canvas.getContext('2d')!
  const image=ctx.createImageData(16,16)
  image.data.set(paintTile(TILES[i]))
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
  useLayoutEffect(()=>{
    const c=ref.current!.getContext('2d')!
    c.resetTransform()
    c.clearRect(0,0,48,48)
    c.imageSmoothingEnabled=false
    if (!id) return
    if (id>=256) {
      const icon=document.createElement('canvas')
      icon.width=icon.height=16
      const ctx=icon.getContext('2d')!,image=ctx.createImageData(16,16)
      image.data.set(paintItem(ITEMS[id].key))
      ctx.putImageData(image,0,0)
      c.drawImage(icon,0,0,48,48)
      return
    }
    const shape=BLOCKS[id].shape
    if (['door','torch','cross','ladder'].includes(shape)) {
      c.drawImage(tile(id,4),2,2,44,44)
      return
    }
    // Project the upper face and two visible sides of each tread.
    const prism=(depth:number,height:number,base:number)=>{
      const offset=16-depth, y=1+(16-base-height)*1.5
      const side=(face:number,shade:number,w:number)=>{
        c.drawImage(tile(id,face),0,16-base-height,w,height,0,0,w,height)
        c.fillStyle='rgba(12,21,34,'+shade+')'
        c.fillRect(0,0,w,height)
      }
      c.setTransform(1.375,.6875,-1.375,.6875,24,y)
      c.drawImage(tile(id,3),0,0,16,depth,0,0,16,depth)
      c.setTransform(1.375,.6875,0,1.5,2+1.375*offset,y+.6875*depth)
      side(4,.09,16)
      c.setTransform(1.375,-.6875,0,1.5,24+1.375*offset,y+11+.6875*depth)
      side(1,.32,depth)
    }
    prism(16,shape==='slab' || shape==='stairs'?8:shape==='bed'?9:16,0)
    if (shape==='stairs') prism(8,8,8)
  },[id])
  return <canvas aria-hidden="true" ref={ref} width={48} height={48}/>
})

export function Bar({hud,select}:{hud:Hud;select:(i:number)=>void}) {
  return <div className="dk-bar">
    {hud.slots.map((id,i)=><button key={i} type="button" aria-pressed={i===hud.selected}
      aria-label={`Slot ${i+1}, ${id?ITEMS[id].name:'empty'}`} title={ITEMS[id]?.name} onClick={()=>select(i)}>
      {hud.status && <Glyph name={i===hud.selected?'selected_slot':'slot'}/>}
      <BlockIcon id={id}/><Wear id={id} wear={hud.status?.wear[i]??0}/>{hud.counts[i]>1 && <b>{hud.counts[i]}</b>}
    </button>)}
  </div>
}

export function Touch({input,use}:{input:Input;use?:string}) {
  const stick=useRef<number>()
  const move=(e:PointerEvent<HTMLButtonElement>)=>{
    if (stick.current!==e.pointerId) return
    const el=e.currentTarget, r=el.getBoundingClientRect()
    const dx=e.clientX-r.left-r.width/2, dy=e.clientY-r.top-r.height/2
    const m=Math.max(r.width*.32,Math.hypot(dx,dy))
    el.style.setProperty('--x',dx/m*28+'px')
    el.style.setProperty('--y',dy/m*28+'px')
    input.stick(dx/m,-dy/m)
  }
  return <>
    <button className="dk-stick" aria-label="Move" onPointerDown={e=>{
      stick.current=e.pointerId
      e.currentTarget.setPointerCapture(e.pointerId)
      move(e)
    }} onPointerMove={move} onLostPointerCapture={e=>{
      stick.current=undefined
      e.currentTarget.style.cssText=''
      input.stick(0,0)
    }}/>
    <div className="dk-touch">{(use?['Place','Space','ShiftLeft']:['Space','ShiftLeft']).map(code=>
      <button key={code} onPointerDown={e=>{
        e.currentTarget.setPointerCapture(e.pointerId)
        input.press(code)
      }} onLostPointerCapture={()=>input.release(code)}>{code==='Place'?use:code==='Space'?'Jump':'Sneak'}</button>)}</div>
  </>
}

export function Wear({id,wear}:{id:number;wear:number}) {
  if (!wear || !ITEMS[id].uses) return null
  const remaining=1-wear/ITEMS[id].uses
  return <i className="dk-wear"><i style={{width:remaining*100+'%',background:'hsl('+remaining*110+' 88% 55%)'}}/></i>
}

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
