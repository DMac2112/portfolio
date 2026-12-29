import { generateChunk } from './core/gen'
import type { Generated } from './pool'

self.onmessage = ({data:{port,seed,version=1}}:MessageEvent<{port:MessagePort;seed:number;version?:number}>) => {
  port.onmessage = ({data:[cx,cz]}:MessageEvent<[number,number]>) => {
    const {ids,meta} = generateChunk(seed,cx,cz,version)
    port.postMessage({cx,cz,ids,meta} satisfies Generated,[ids.buffer,meta.buffer])
  }
}
