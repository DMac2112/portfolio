import { useEffect, useState } from 'react'

// One unit per square. The sprout grows out of the first i.
const glyph:Record<string,number[]> = {
  D:[30,27,27,27,27,27,30], O:[14,27,27,27,27,27,14],
  M:[99,119,127,107,99,99,99], I:[3,0,3,3,3,3,3],
  N:[25,29,29,31,23,23,19], K:[27,27,30,28,30,27,27],
  R:[30,27,27,30,30,27,27], A:[14,27,27,31,27,27,27],
  F:[31,24,24,30,24,24,24], T:[63,63,12,12,12,12,12],
}
let width=0
const rows=Array<string>(7).fill('')
for (const char of 'DOMINIKRAFT') {
  const size=char==='M'?7:char==='I'?2:char==='T'?6:5
  glyph[char].forEach((bits,y)=>{
    for (let x=0;x<size;x++) if (bits & (1<<(size-1-x))) rows[y]+='M'+(width+x)+' '+y+'h1v1h-1z'
  })
  width+=size+1
}
const logo=rows.join('')
const tips=['Dig a little deeper!', 'Try a window under water!', 'Plant a forest!', 'Build above the clouds!', 'Bring a torch!']

export function Title() {
  const [line,setLine]=useState(()=>Math.floor(Math.random()*tips.length))
  useEffect(()=>{
    const interval=window.setInterval(()=>setLine(i=>(i+1)%tips.length),7200)
    return ()=>clearInterval(interval)
  },[])
  return <h1 className="dk-title">
    <svg role="img" aria-label="Dominikraft" viewBox={`-2 -3 ${width+3} 13`} shapeRendering="crispEdges">
      <g strokeLinejoin="miter">
        <path d={logo} transform="translate(0 1.45)" stroke="#19253c" strokeWidth="1.5" fill="#19253c"/>
        <path d={logo} stroke="#19253c" strokeWidth="1.5" fill="#19253c"/>
        <path d={logo} transform="translate(0 1.25)" fill="#475876"/>
        {rows.map((d,i)=><path d={d} key={i} fill={['#fff','#f8fcff','#f8fcff','#e0f2fc','#daecfb','#c7e4f6','#a2c6e7'][i]}/>)}
        <path d="M20 0v-1h-2v-2h2v1h1v-1h3v2h-2v1z" fill="#20372a"/>
        <path d="M20.5 0v-1.5h-2v-1h1.25v.5h1.5v-.5h2v1h-1.75V0z" fill="#a8df3b"/>
      </g>
    </svg>
    <span>{tips[line]}</span>
  </h1>
}
