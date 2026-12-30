// Its own worker, so neither the page nor the game worker carries the file code.
import type { Info } from './game'
import type { Save } from './people'
import { bring, list, StorageNotice, whole } from './saves'
import { fileName, pack, unpack, WorldFileError } from './worldfile'

export type Why = WorldFileError['code'] | 'open-elsewhere' | 'no-room' | 'missing' | 'unknown'
export type FileJob =
  | { type: 'pack'; id: string }
  | { type: 'unpack'; file: Blob }
  | { type: 'bring'; how: 'new' | 'replace' | 'both' }
export type FileResult =
  | { type: 'packed'; blob: Blob; name: string }
  | { type: 'found'; info: Info; here?: Info }
  | { type: 'brought'; info: Info }
  | { type: 'failed'; why: Why }

class Missing extends Error {}
function why(error: unknown): Why {
  if (error instanceof WorldFileError) return error.code
  if (error instanceof StorageNotice) return error.code ?? 'unknown'
  if (error instanceof Missing) return 'missing'
  return 'unknown'
}

let held: Save | undefined
async function run(job: FileJob): Promise<FileResult> {
  switch (job.type) {
    case 'pack': {
      const save = await whole(job.id)
      if (!save) throw new Missing()
      const info = { ...save.info, open: true }
      return { type: 'packed', blob: await pack({ ...save, info }), name: fileName(info) }
    }
    case 'unpack': {
      held = undefined
      const save = await unpack(job.file)
      held = save
      const here = (await list()).find((w) => w.id === save.info.id)
      return { type: 'found', info: save.info, here }
    }
    case 'bring': {
      if (!held) throw new Error('Nothing to bring')
      const info = await bring(held, job.how)
      held = undefined
      return { type: 'brought', info }
    }
  }
}

self.onmessage = ({ data }: MessageEvent<FileJob>) => {
  run(data).then(
    (result) => self.postMessage(result),
    (error) => self.postMessage({ type: 'failed', why: why(error) } satisfies FileResult),
  )
}
