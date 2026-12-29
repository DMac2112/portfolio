import { generateChunk } from './core/gen'
import type { Generated } from './pool'

self.onmessage = ({data:{port,seed}}:MessageEvent<{port:MessagePort;seed:number}>) => {
  port.onmessage = ({data:[cx,cz]}:MessageEvent<[number,number]>) => {
    const {ids,meta} = generateChunk(seed,cx,cz)
    port.postMessage({cx,cz,ids,meta} satisfies Generated,[ids.buffer,meta.buffer])
  }
}
