import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { renderPortraitPixels } from '../render/portrait'
import { ARM, BOX, CURSOR, GRID, RESULT, cell, planFill, type Action, type Bag } from '../core/inventory'
import { I, ITEMS, type Stack } from '../core/items'
import { B } from '../core/blocks'
import { describe, words } from '../core/powers'
import { priceOf } from '../core/learning'
import { joined } from '../core/anvil'
import { recipes } from '../core/recipes'
import type { Hud } from '../session'
import { Bar, BlockIcon, Shine, Wear } from './Blocks'
import { findPieces } from './catalogue'
import './bag.css'

function Portrait({bag}:{bag:Bag}) {
  const ref=useRef<HTMLCanvasElement>(null)
  const gear=bag.armour.map(s=>s.id?ITEMS[s.id].key:'').join(',')
  useEffect(()=>{
    const canvas=ref.current!,ctx=canvas.getContext('2d')
    if (!ctx) return
    const {width:w,height:h}=canvas,image=ctx.createImageData(w,h)
    let x=0,y=0,frame=0
    const draw=()=>{
      frame=0
      image.data.set(renderPortraitPixels(w,h,{x,y},gear.split(',')))
      ctx.putImageData(image,0,0)
    }
    const look=(e:globalThis.PointerEvent)=>{
      const rect=canvas.getBoundingClientRect()
      x=(e.clientX-rect.left-rect.width/2)/160
      y=(e.clientY-rect.top-rect.height/4)/160
      if (!frame) frame=requestAnimationFrame(draw)
    }
    draw()
    document.addEventListener('pointermove',look)
    return ()=>{ document.removeEventListener('pointermove',look); cancelAnimationFrame(frame) }
  },[gear])
  return <canvas ref={ref} className="dk-portrait" width="72" height="144"/>
}

type Send=(a:Action)=>void
export function Catalogue({hud,select,equip,done}:{hud:Hud;select:(i:number)=>void;equip:(id:number)=>void;done:()=>void}) {
  const [items,setItems]=useState(false),[query,search]=useState('')
  return <div className="dk-panel dk-picker">
    <div className="dk-pair">
      <button aria-pressed={!items} onClick={()=>setItems(false)}>Blocks</button>
      <button aria-pressed={items} onClick={()=>setItems(true)}>Items</button>
      <button onClick={done}>Done</button>
    </div>
    <input type="search" value={query} aria-label="Search" placeholder="Search" onChange={e=>search(e.target.value)}/>
    <div className="dk-grid">{findPieces(query,items).map(t=>
      <button key={t.id} title={t.name} aria-label={t.name} onClick={()=>equip(t.id)}><BlockIcon id={t.id}/></button>)}</div>
    <Bar hud={hud} select={select}/>
  </div>
}
function Book({b,send,close}:{b:Bag;send:Send;close:()=>void}) {
  const size=Math.sqrt(b.grid.length)
  const list=recipes.map((r,i)=>({r,i,ready:!!planFill(b,r)}))
    .filter(({r})=>r.width<=size && r.height<=size).sort((a,b)=>+b.ready-+a.ready)
  return <aside className="dk-book">
    <button className="dk-go" onClick={close}>Back</button>
    {list.map(({r,i,ready})=>{
      const needs=r.cells.filter(c=>c[0]).map(c=>c.length>1?c.includes(I.oak_planks)?'Planks':c.includes(I.coal)?'Coal or charcoal':'Wool':ITEMS[c[0]].name)
      const names=[...new Set(needs)].map(k=>{
        const n=needs.filter(v=>v===k).length
        return (n>1?n+' × ':'')+k
      })
      return <button key={i} disabled={!ready} onClick={()=>{send({kind:'fill',recipe:i});close()}}>
        <BlockIcon id={r.result.id}/><span>{ITEMS[r.result.id].name}{r.result.count>1?' × '+r.result.count:''}
        <small>{names.join(', ')}</small></span>
      </button>
    })}
  </aside>
}
/** The three things the learning table offers: the level, the blue stone and the first power in plain words. */
function Offers({b,level,send,away}:{b:Bag;level:number;send:Send;away:()=>void}) {
  const [thing,stone]=b.bench!,list=b.offers??[]
  const hint=!thing.id?'Put something to teach in the first place and blue stone in the second.':
    thing.powers?'It has its powers already.':!list.length?'This cannot be taught.':''
  return <div className="dk-offers">
    <small>Bookshelves {b.shelves??0}</small>
    {hint?<p>{hint}</p>:list.map((o,i)=>{
      const price=priceOf(i),need=Math.max(o.level,price)
      const ready=stone.id===I.blue_stone && stone.count>=price && level>=need
      return <button key={i} type="button" disabled={!ready} onFocus={away} onClick={()=>send({kind:'learn',offer:i})}>
        <span>Level {need} · {price} blue stone</span>
        <span>{words(o.powers[0])}{o.powers.length>1?' and '+(o.powers.length-1)+' more':''}</span>
      </button>
    })}
  </div>
}
function Contents({s}:{s:Stack}) {
  return <><BlockIcon id={s.id}/><Wear {...s}/><Shine on={!!s.powers}/>{s.count>1 && <b>{s.count}</b>}</>
}
interface Gesture { at:number; start:number; right:boolean; shift:boolean; indices:number[] }
export function Inventory({b,send,done,touch,level=0}:{b:Bag;send:Send;done:()=>void;touch:boolean;level?:number}) {
  const [book,setBook]=useState(false),[move,setMove]=useState(false)
  const [hover,setHover]=useState<number>(),[one,setOne]=useState(false)
  const ref=useRef<HTMLDivElement>(null),ghost=useRef<HTMLDivElement>(null)
  const drag=useRef<Gesture>(),last=useRef({at:-2,time:0})
  const forge=b.desk===B.anvil,desk=forge || b.desk===B.learning_table
  const names=forge?['Left','Right']:['Thing','Blue stone'],cost=forge && joined(b.bench)?.cost
  const station=forge?'Anvil':desk?'Learning table':b.chest?b.chest.length===9?'Dispenser':b.cart!==undefined?'Chest cart':'Chest':b.kiln?'Furnace':b.grid.length===9?'Crafting table':'Bag'
  const selected=hover===undefined?undefined:cell(b,hover)
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if (e.repeat || book || hover===undefined && !b.cursor.id) return
      if (hover!==undefined && /^Digit[1-9]$/.test(e.code)) send({kind:'swap',index:hover,hot:+e.code[5]-1})
      else if (e.code==='KeyQ') send({kind:'drop',index:b.cursor.id?CURSOR:hover!,right:e.ctrlKey})
      else return
      e.stopPropagation()
      e.preventDefault()
    }
    ref.current?.ownerDocument.addEventListener('keydown',key,true)
    return ()=>document.removeEventListener('keydown',key,true)
  },[hover,send,book,b.cursor.id])
  function position(e:PointerEvent) {
    const rect=ref.current!.getBoundingClientRect()
    if (ghost.current) ghost.current.classList.toggle('dk-left',e.clientX>rect.left+rect.width*.6)
    if (ghost.current) ghost.current.style.transform='translate('+(e.clientX-rect.left-18)+'px,'+(e.clientY-rect.top-18)+'px)'
    const el=document.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLElement>('[data-cell]')
    if (!el || !ref.current?.contains(el)) return
    return Number(el.dataset.cell)
  }
  function finish(e:PointerEvent) {
    const d=drag.current
    if (!d) return
    drag.current=undefined
    const index=d.at,now=performance.now(),right=d.right || touch && now-d.start>=400
    if (d.indices.length>1 && b.cursor.id) send({kind:'spread',indices:d.indices,right})
    else if (d.shift) send({kind:'shift',index})
    else if (!right && index!==RESULT && last.current.at===index && now-last.current.time<300) {
      send({kind:'gather',index})
      last.current.time=0
      return
    } else send({kind:'click',index,right})
    last.current={at:index,time:right || d.shift?0:now}
    if (touch) setHover(position(e))
  }
  function slot(i:number) {
    const s=cell(b,i)
    const empty=i>=ARM && i<GRID?['Helmet','Chestplate','Leggings','Boots'][i-ARM]:
      b.kiln && i>=BOX?['Input','Fuel','Output'][i-BOX]:b.bench && i>=BOX?names[i-BOX]:i===RESULT?'Result':'Empty'
    const title=s?.id?[ITEMS[s.id].name,...describe(s)].join('\n'):empty
    return <button key={i} className="dk-cell" data-cell={i} aria-label={title} title={title}
      onFocus={()=>setHover(i)} onClick={e=>{if (!e.detail) send({kind:'click',index:i})}}
      onPointerDown={e=>{
        if (e.button!==0 && e.button!==2) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        position(e)
        setHover(i)
        drag.current={at:i,start:performance.now(),right:e.button===2 || one,shift:e.shiftKey || move,indices:[i]}
      }}>{s?.id?<Contents s={s}/>:i>=ARM && i<GRID?<i><BlockIcon id={I['iron_'+empty.toLowerCase()]}/></i>:null}</button>
  }
  const grid=(start:number,n:number,cols:number)=><div className="dk-cells" style={{gridTemplateColumns:'repeat('+cols+',var(--cell))'}}>
    {Array.from({length:n},(_,i)=>slot(i+start))}</div>
  const f=b.kiln
  return <div ref={ref} className={'dk-satchel'+(b.chest || b.kiln?'':' dk-split')} onPointerMove={e=>{
    const i=position(e)
    if (!touch) setHover(i)
    if (drag.current && i!==undefined && !drag.current.indices.includes(i)) drag.current.indices.push(i)
  }} onPointerUp={finish} onPointerCancel={()=>{drag.current=undefined}}>
    <header><h2>{station}</h2>
      {!f && !b.chest && !desk && <button aria-pressed={book} onClick={()=>setBook(!book)}>Recipes</button>}
      <button onClick={done}>Done</button>
    </header>
    <div className="dk-bagleft">
    <section className={'dk-bench'+(desk?' dk-learn':'')}>
      {desk?<>
        <div>{slot(BOX)}<small>{names[0]}</small></div><span>+</span><div>{slot(BOX+1)}<small>{names[1]}</small></div>
        {forge && <><span>➜</span><div>{slot(RESULT)}<small className={cost && level<cost?'dk-short':''}>{cost?'Costs '+cost+' level'+(cost>1?'s':''):'Result'}</small></div></>}
      </>:b.chest?b.chest.length===9?grid(BOX,9,3):grid(BOX,27,9):f?<div className="dk-smelt">
        <div>{slot(BOX)}<div className="dk-flame"><i style={{height:100*f.burn/(f.duration||1)+'%'}}/></div>{slot(BOX+1)}</div>
        <div className="dk-progress"><i style={{width:f.cook/2+'%'}}/></div>{slot(BOX+2)}
      </div>:<>
        {b.grid.length===4 && <>{grid(ARM,4,1)}<Portrait bag={b}/></>}
        {grid(GRID,b.grid.length,Math.sqrt(b.grid.length))}<span>➜</span>{slot(RESULT)}
      </>}
    </section>
    {desk && !forge && <Offers b={b} level={level} send={send} away={()=>setHover(undefined)}/>}
    </div>
    <div className="dk-bagright">
    <div className="dk-pack">{grid(9,27,9)}</div>
    {grid(0,9,9)}
    {touch && <footer>
      <button aria-pressed={move} onClick={()=>{setMove(!move);setOne(false)}}>Move</button>
      <button aria-pressed={one} onClick={()=>{setOne(!one);setMove(false)}}>One</button>
      <button disabled={!b.cursor.id} onClick={()=>send({kind:'drop',index:CURSOR})}>Drop</button>
      <div className="dk-carry"><Contents s={b.cursor}/></div>
    </footer>}
    </div>
    {!touch && !book && <div ref={ghost} className="dk-carry dk-ghost">
      {b.cursor.id?<Contents s={b.cursor}/>:selected?.id?<span>{ITEMS[selected.id].name}{describe(selected).map(l=><small key={l}>{l}</small>)}</span>:null}
    </div>}
    {book && <Book b={b} send={send} close={()=>setBook(false)}/>}
  </div>
}
