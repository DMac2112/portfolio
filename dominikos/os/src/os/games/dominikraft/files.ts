// What the screens call to turn a world into a file and a file into a world.
import type { FileJob, FileResult, Why } from './file-worker'

export type { Why }
export class FileProblem extends Error {
  constructor(public why: Why) {
    super(why)
    this.name = 'FileProblem'
  }
}

// One question at a time. A worker that dies answers the open question and every later one.
function start() {
  let waiting: { resolve: (r: FileResult) => void; reject: (e: FileProblem) => void } | undefined
  let gone: FileProblem | undefined
  let worker: Worker | undefined
  const stop = (problem: FileProblem) => {
    gone ??= problem
    const w = waiting
    waiting = undefined
    worker?.terminate()
    w?.reject(gone)
  }
  try {
    worker = new Worker(new URL('./file-worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<FileResult>) => {
      const w = waiting
      waiting = undefined
      if (!w) return
      if (data.type === 'failed') w.reject(new FileProblem(data.why))
      else w.resolve(data)
    }
    worker.onerror = () => stop(new FileProblem('unknown'))
    worker.onmessageerror = () => stop(new FileProblem('unknown'))
  } catch {
    gone = new FileProblem('unknown')
  }
  return {
    ask(job: FileJob) {
      return new Promise<FileResult>((resolve, reject) => {
        if (gone) return reject(gone)
        waiting = { resolve, reject }
        try {
          worker!.postMessage(job)
        } catch {
          stop(new FileProblem('unknown'))
        }
      })
    },
    end: () => stop(new FileProblem('unknown')),
  }
}

export async function makeFile(id: string): Promise<{ blob: Blob; name: string }> {
  const w = start()
  try {
    const r = await w.ask({ type: 'pack', id })
    if (r.type !== 'packed') throw new FileProblem('unknown')
    return { blob: r.blob, name: r.name }
  } finally {
    w.end()
  }
}

export async function openFile(file: Blob) {
  const w = start()
  try {
    const r = await w.ask({ type: 'unpack', file })
    if (r.type !== 'found') throw new FileProblem('unknown')
    return {
      info: r.info,
      here: r.here,
      async bring(how: 'new' | 'replace' | 'both') {
        try {
          const b = await w.ask({ type: 'bring', how })
          if (b.type !== 'brought') throw new FileProblem('unknown')
          return b.info
        } finally {
          w.end()
        }
      },
      cancel: () => w.end(),
    }
  } catch (error) {
    w.end()
    throw error
  }
}

export async function giveFile(blob: Blob, name: string): Promise<'saved' | 'shared' | 'cancelled' | 'again'> {
  const file = new File([blob], name, { type: 'application/octet-stream' })
  // A laptop with a touch screen has a downloads folder; a phone has "Save to Files".
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return 'shared'
    } catch (error) {
      const why = (error as { name?: string })?.name
      if (why === 'AbortError') return 'cancelled'
      // Packing took too long after the tap. On an iPhone's home screen there are no downloads, only a fresh tap helps.
      if (why === 'NotAllowedError' && (navigator as { standalone?: boolean }).standalone) return 'again'
    }
  }
  const link = document.createElement('a')
  const url = URL.createObjectURL(blob)
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
  return 'saved'
}
