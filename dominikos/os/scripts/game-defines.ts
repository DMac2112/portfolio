import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin, UserConfig } from 'vite'

const together=process.env.VITE_TOGETHER==='1'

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
    __TOGETHER__: JSON.stringify(test || together),
    __GAME__: JSON.stringify(test?'test':gameHash(join(root,'src/os/games/dominikraft'))),
  }
}

type Graph={getModuleIds:()=>Iterable<string>;getModuleInfo:(id:string)=>{isEntry:boolean;importedIds:readonly string[]}|null}
/** Everything a file brings along when it is loaded. */
function reach(from:string,{getModuleInfo}:Graph) {
  const seen=new Set([from])
  for (const id of seen) for (const next of getModuleInfo(id)?.importedIds??[]) seen.add(next)
  return seen
}
/** Safari runs a worker's own file a second time as soon as another file imports from it, and that second copy takes
 * every message from then on. So what the game's worker shares with the part for two players gets a file of its own. */
function shared(id:string,graph:Graph) {
  const ids=[...graph.getModuleIds()],room=ids.find(x=>x.endsWith('/dominikraft/net/room.ts'))
  const entry=ids.find(x=>graph.getModuleInfo(x)?.isEntry)
  return room && entry && id!==entry && reach(room,graph).has(id) && reach(entry,graph).has(id)?'engine':undefined
}
const once=():Plugin=>({
  name:'dominikos:worker-runs-once',
  generateBundle(_,bundle) {
    const files=Object.values(bundle).flatMap(f=>f.type==='chunk'?[f]:[])
    const entry=files.find(f=>f.isEntry)?.fileName
    const by=files.find(f=>entry && [...f.imports,...f.dynamicImports].includes(entry))
    if (by) this.error(`${by.fileName} imports the worker's own file ${entry}: Safari would run it twice`)
  },
})
export const workers:UserConfig['worker']={
  format:'es',
  plugins:[once()],
  rollupOptions:together?{output:{manualChunks:shared}}:{},
}
