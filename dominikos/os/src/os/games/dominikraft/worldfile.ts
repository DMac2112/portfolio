import type { Info } from './game'
import { LAND, type Save } from './people'
import { cleanArea, cleanCharacter, cleanCommon, cleanInfo } from './trust'

export class WorldFileError extends Error {
  constructor(public code: 'not-a-world' | 'damaged' | 'newer' | 'too-big') {
    super(code)
    this.name = 'WorldFileError'
  }
}
const fail = (code: WorldFileError['code']): never => {
  throw new WorldFileError(code)
}
const MAGIC = new TextEncoder().encode('DKWORLD')
const INPUT = 64 * 1024 * 1024,
  EXPANDED = 256 * 1024 * 1024,
  JSON_LIMIT = 8 * 1024 * 1024,
  AREAS = 50_000,
  AREA_LIMIT = 65554
const encoder = new TextEncoder()
const word = (n: number) => {
  const a = new Uint8Array(4)
  new DataView(a.buffer).setUint32(0, n, true)
  return a
}
const coords = (key: string): [number, number] => {
  if (!/^-?(?:0|[1-9]\d*),-?(?:0|[1-9]\d*)$/.test(key)) return fail('damaged')
  const [x, z] = key.split(',').map(Number)
  if (
    !Number.isSafeInteger(x) ||
    !Number.isSafeInteger(z) ||
    Math.abs(x) > 1_875_000 ||
    Math.abs(z) > 1_875_000 ||
    `${x},${z}` !== key
  )
    return fail('damaged')
  return [x, z]
}

export async function pack(save: Save): Promise<Blob> {
  try {
    if (save.chunks.size > AREAS) return fail('too-big')
    const json = encoder.encode(JSON.stringify({ info: save.info, world: save.world, people: save.people }))
    if (json.length > JSON_LIMIT) return fail('too-big')
    let expanded = 8 + json.length
    const iterator = save.chunks.entries()
    let first = true
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        try {
          if (first) {
            first = false
            controller.enqueue(word(json.length))
            controller.enqueue(json)
            controller.enqueue(word(save.chunks.size))
            return
          }
          // Bundle short records, so large maps do not pay for one compression call per chunk.
          const parts: Uint8Array[] = []
          let size = 0
          while (size < 64 * 1024) {
            const item = iterator.next()
            if (item.done) break
            const [key, bytes] = item.value,
              [x, z] = coords(key)
            if (!(bytes instanceof Uint8Array) || bytes.length > AREA_LIMIT) return fail('too-big')
            expanded += 12 + bytes.length
            if (expanded > EXPANDED) return fail('too-big')
            const record = new Uint8Array(12 + bytes.length),
              view = new DataView(record.buffer)
            view.setInt32(0, x, true)
            view.setInt32(4, z, true)
            view.setUint32(8, bytes.length, true)
            record.set(bytes, 12)
            parts.push(record)
            size += record.length
          }
          if (!size) {
            controller.close()
            return
          }
          const batch = new Uint8Array(size)
          let offset = 0
          for (const p of parts) {
            batch.set(p, offset)
            offset += p.length
          }
          controller.enqueue(batch)
        } catch (e) {
          controller.error(e)
        }
      },
    })
    let compressedSize = 0
    const compressed = await new Response(
      stream
        .pipeThrough(new CompressionStream('gzip') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>)
        .pipeThrough(
          new TransformStream<Uint8Array, Uint8Array>({
            transform(chunk, controller) {
              compressedSize += chunk.length
              if (compressedSize + 8 > INPUT) throw new WorldFileError('too-big')
              controller.enqueue(chunk)
            },
          }),
        ),
    ).blob()
    if (compressed.size + 8 > INPUT) return fail('too-big')
    return new Blob([MAGIC, new Uint8Array([1]), compressed], { type: 'application/octet-stream' })
  } catch (e) {
    if (e instanceof WorldFileError) throw e
    return fail('damaged')
  }
}

// JSON.parse accepts duplicate members. Scan the grammar first so no member can silently overwrite another.
function uniqueJSON(text: string): unknown {
  let i = 0
  const ws = () => {
    while (/[\x20\t\r\n]/.test(text[i] || '\0')) i++
  }
  const string = (): string => {
    const start = i++
    while (i < text.length) {
      if (text[i] === '"') {
        i++
        return JSON.parse(text.slice(start, i))
      }
      if (text[i++] === '\\') i++
    }
    throw Error('string')
  }
  const value = (depth: number): void => {
    if (depth > 100) throw Error('depth')
    ws()
    const c = text[i]
    if (c === '"') {
      string()
      return
    }
    if (c === '{' || c === '[') {
      i++
      ws()
      const object = c === '{',
        end = object ? '}' : ']',
        keys = new Set<string>()
      if (text[i] === end) {
        i++
        return
      }
      while (true) {
        if (object) {
          if (text[i] !== '"') throw Error('key')
          const k = string()
          if (keys.has(k)) throw Error('duplicate')
          keys.add(k)
          ws()
          if (text[i++] !== ':') throw Error('colon')
        }
        value(depth + 1)
        ws()
        if (text[i] === end) {
          i++
          return
        }
        if (text[i++] !== ',') throw Error('comma')
        ws()
      }
    }
    const token = /(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/y
    token.lastIndex = i
    const m = token.exec(text)
    if (!m) throw Error('value')
    i += m[0].length
  }
  value(0)
  ws()
  if (i !== text.length) throw Error('trailing')
  return JSON.parse(text)
}

export async function unpack(file: Blob): Promise<Save> {
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  try {
    if (file.size > INPUT) return fail('too-big')
    if (file.size < 8) return fail('not-a-world')
    const head = new Uint8Array(await file.slice(0, 8).arrayBuffer())
    if (!MAGIC.every((v, i) => head[i] === v)) return fail('not-a-world')
    if (head[7] > 1) return fail('newer')
    if (head[7] !== 1) return fail('damaged')
    reader = file.slice(8).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
    let pending: Uint8Array = new Uint8Array(0),
      offset = 0,
      total = 0
    const take = async (n: number): Promise<Uint8Array> => {
      if (n > EXPANDED - (total - (pending.length - offset))) return fail('too-big')
      const out = new Uint8Array(n)
      let written = 0
      while (written < n) {
        if (offset === pending.length) {
          const next = await reader!.read()
          if (next.done) return fail('damaged')
          pending = next.value
          offset = 0
          total += pending.length
          if (total > EXPANDED) return fail('too-big')
        }
        const count = Math.min(n - written, pending.length - offset)
        out.set(pending.subarray(offset, offset + count), written)
        written += count
        offset += count
      }
      return out
    }
    const number = async () => new DataView((await take(4)).buffer).getUint32(0, true)
    const len = await number()
    if (len > JSON_LIMIT) return fail('too-big')
    const header = uniqueJSON(new TextDecoder('utf-8', { fatal: true }).decode(await take(len))) as Record<
      string,
      unknown
    >
    if (!header || typeof header !== 'object' || Array.isArray(header)) return fail('damaged')
    const info = cleanInfo(header.info),
      world = cleanCommon(header.world),
      people: Save['people'] = Object.create(null)
    if ((info.version ?? 1) > LAND) return fail('newer')
    if (!header.people || typeof header.people !== 'object' || Array.isArray(header.people))
      return fail('damaged')
    if (Object.keys(header.people).length > 4096) return fail('too-big')
    for (const [key, value] of Object.entries(header.people)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue
      const person = cleanCharacter(value),
        id = person.name.toLowerCase()
      if (id === '__proto__' || id === 'constructor' || id === 'prototype') continue
      if (Object.hasOwn(people, id)) return fail('damaged')
      people[id] = person
    }
    const count = await number()
    if (count > AREAS) return fail('too-big')
    const chunks: Save['chunks'] = new Map()
    for (let i = 0; i < count; i++) {
      const raw = await take(12),
        v = new DataView(raw.buffer),
        x = v.getInt32(0, true),
        z = v.getInt32(4, true),
        size = v.getUint32(8, true),
        key = `${x},${z}`
      coords(key)
      if (chunks.has(key)) return fail('damaged')
      if (size > AREA_LIMIT) return fail('too-big')
      chunks.set(key, cleanArea(await take(size), x, z))
    }
    if (offset !== pending.length || !(await reader.read()).done) return fail('damaged')
    return { info, world, people, chunks }
  } catch (e) {
    if (e instanceof WorldFileError) throw e
    return fail('damaged')
  } finally {
    if (reader) {
      void reader.cancel().catch(() => {})
      reader.releaseLock()
    }
  }
}

export function fileName(info: Info): string {
  const name = Array.from(info.name.replace(/[\p{Cc}\p{Cf}<>:"/\\|?*]/gu, '').trim())
    .slice(0, 60)
    .join('')
    .replace(/[. ]+$/g, '')
  return `${!name || /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(name) ? 'My world' : name}.dominikraft`
}
