import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

function gameHash(directory:string) {
  const hash=createHash('sha256')
  function visit(dir:string) {
    for (const entry of readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)) {
      if (/\.test(?:[.-]|$)/.test(entry.name) || entry.name==='__tests__') continue
      const path=join(dir,entry.name)
      if (entry.isDirectory()) visit(path)
      else if (entry.isFile()) {
        const bytes=readFileSync(path)
        hash.update(path.slice(directory.length)+'\0'+bytes.length+'\0').update(bytes)
      }
    }
  }
  visit(directory)
  return hash.digest('hex').slice(0,16)
}

export function gameDefines(root:string) {
  const test=!!process.env.VITEST
  return {
    __TOGETHER__: JSON.stringify(test || process.env.VITE_TOGETHER==='1'),
    __GAME__: JSON.stringify(test?'test':gameHash(join(root,'src/os/games/dominikraft'))),
  }
}
