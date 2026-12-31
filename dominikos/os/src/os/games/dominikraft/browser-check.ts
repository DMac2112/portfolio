// From the OS dev console:
// await (await import('/os/src/os/games/dominikraft/browser-check.ts')).checkGame()
import { blank, PAPER } from './core/maps'
import { I } from './core/items'
import { neutral, type View } from './game'
import { Pool } from './pool'
import { Renderer } from './render'
import { load, write } from './saves'
import { preview } from './session'

// Run checkHandoff() in a browser with Web Locks. Each pool owns a real worker.
export async function checkHandoff() {
  if (!navigator.locks) return 'Web Locks unavailable'
  const info={...preview,id:crypto.randomUUID(),name:'Handoff check'}
  const pools:Pool[]=[]
  const events:string[]=[]
  const wait=async(event:string)=>{
    for (let i=0;i<400;i++) {
      if (events.includes(event)) return
      if (events.some(e=>e.endsWith(':error') || e.endsWith(':failed'))) break
      await new Promise(resolve=>setTimeout(resolve,50))
    }
    throw new Error('Waiting for '+event+' after '+events.join(', '))
  }
  function open(name:string,resume:boolean,takeover=false) {
    const pool=new Pool(info,resume,2,r=>{
      if (r.type!=='mesh' && r.type!=='remove') events.push(name+':'+r.type)
    },takeover)
    pools.push(pool)
    return pool
  }
  try {
    const first=open('first',false)
    await wait('first:ready')
    first.send({type:'save'})
    await wait('first:saved')
    open('second',true)
    await wait('second:busy')
    first.send({type:'tick',controls:neutral()})
    await wait('first:view')
    const next=open('next',true,true)
    await wait('first:moved')
    await wait('next:ready')
    next.send({type:'finish'})
    await wait('next:finished')
    if ((await load(info.id))?.world.time!==1) throw new Error('Missing final tick')
    return 'passed'
  } finally {
    for (const pool of pools) pool.dispose(false)
    await write(info.id)
  }
}

export const checkSurvival=()=>checkGame(false)
export async function checkGame(building=true) {
  const canvas=document.createElement('canvas')
  canvas.style.cssText='position:fixed;left:-1000px;top:0;width:480px;height:300px'
  document.body.appendChild(canvas)
  const info={...preview,building,id:crypto.randomUUID(),name:'Browser check'}
  let pool:Pool|undefined, renderer:Renderer|undefined, timer:number|undefined
  let meshes=0
  let saved:((ok:boolean)=>void)|undefined
  try {
    const draw=renderer=new Renderer(canvas)
    const gl=canvas.getContext('webgl2')!
    function frame(view:View, held=view.slots[0], map?:import('./render/maps').MapFrame) {
      draw.draw({...view,map,yaw:0,pitch:-.25,time:1,fov:70,distance:2,held,swing:0})
      const error=gl.getError()
      if (error!==gl.NO_ERROR) throw new Error('WebGL error '+error)
    }
    function travel(view:View) {
      frame(view,I.compass)
      frame(view,I.clock)
      frame(view,I.map,{n:0,version:1,pixels:blank(),marks:[]})
      const pixel=new Uint8Array(4)
      gl.readPixels(gl.drawingBufferWidth>>1,gl.drawingBufferHeight>>1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
      if (PAPER.some((v,i)=>Math.abs(pixel[i]-v)>1)) throw new Error('Missing map paper')
    }
    const view=await new Promise<View>((resolve,reject)=>{
      timer=window.setTimeout(()=>reject(new Error('World took too long to open')),15000)
      pool=new Pool(info,false,2,r=>{
        try {
          if (r.type==='mesh') { meshes++; draw.setChunk(r.cx,r.cz,r.mesh) }
          if (r.type==='ready') { frame(r.view); pool!.send({type:'tick',controls:neutral()}) }
          if (r.type==='view') {
            if (building) resolve(r.view)
            else {
              if (r.view.status?.health!==20 || r.view.counts.some(Boolean)) throw new Error('Bad starting kit')
              frame({...r.view,slots:[I.iron_pickaxe],sprites:[{...r.view.eye,z:r.view.eye.z-2,kind:'item',id:I.apple,yaw:0,pitch:0,age:10}]})
              pool!.send({type:'bag',action:{kind:'open'}})
            }
          }
          if (r.type==='refresh') {
            if (r.view.bag) {
              if (r.view.bag.pack.length!==36 || r.view.bag.grid.length!==4) throw new Error('Bag shape')
              pool!.send({type:'bag',action:{kind:'close'}})
            } else resolve(r.view)
          }
          if (r.type==='finished') saved?.(true)
          if (r.type==='failed') saved?.(false)
          if (r.type==='error') reject(new Error('Worker failed'))
        } catch (e) { reject(e) }
      })
    })
    clearTimeout(timer)
    travel(view)
    if (meshes<9) throw new Error('Missing spawn terrain')
    const lose=gl.getExtension('WEBGL_lose_context')
    if (lose) {
      await new Promise<void>((resolve,reject)=>{
        timer=window.setTimeout(()=>reject(new Error('Context did not restore')),6000)
        canvas.addEventListener('webglcontextlost',()=>setTimeout(()=>lose.restoreContext(),50),{once:true})
        canvas.addEventListener('webglcontextrestored',()=>resolve(),{once:true})
        lose.loseContext()
      })
      clearTimeout(timer)
      travel(view)
    }
    await new Promise<void>((resolve,reject)=>{
      timer=window.setTimeout(()=>reject(new Error('Save timed out')),10000)
      saved=ok=>ok ? resolve() : reject(new Error('Save failed'))
      pool!.send({type:'finish'})
    })
    const state=await load(info.id)
    if (!building && state?.people.guest.survival?.bag.pack.length!==36) throw new Error('Missing saved bag')
    if (!building && !state?.world.creatures) throw new Error('Missing saved creatures')
    if (state?.world.time!==1) throw new Error('Missing saved tick')
    return {meshes,contextRestore:lose?'passed':'unsupported',save:'passed'}
  } finally {
    clearTimeout(timer)
    pool?.dispose(false)
    renderer?.dispose()
    canvas.remove()
    await write(info.id)
  }
}
