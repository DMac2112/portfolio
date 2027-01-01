import type { Controls, Effect, Info, View } from '../game'
import type { SwapView } from '../core/swaps'
import type { Character } from '../people'
import type { Vec3 } from '../core/chunk'
import type { WeatherState } from '../core/weather'
import type { Action, Bag } from '../core/inventory'
import type { Vitals } from '../core/vitals'
import type { ExperienceState } from '../core/experience'
import type { CreatureView } from '../creatures/types'
import type { Sprite } from '../entities'
import { decodeChunks } from '../core/save'
import { B, BLOCKS } from '../core/blocks'
import { NOTE_VOICES } from '../core/notes'
import { cellMeta } from '../core/signal'
import { I, ITEMS, wearLimit, type Stack } from '../core/items'
import { MAX_POWERS, cleanPowers } from '../core/powers'
import { MAX_OFFER_LEVEL } from '../core/learning'
import { recipes } from '../core/recipes'
import { CREATURE_SPECS, isLiveCreature } from '../creatures/spec'
import { CREATURE_NAMES } from '../art/names'
import { cleanName } from '../trust'
import { MAX_MAPS, unpack } from '../core/maps'
import { mountable } from '../ride'
import { HEALTH, JUMP, MAX_CHARGE, SPEED, TAME_AT, goodHorse } from '../horse'

export type Input = Controls & { point?: { yaw: number; pitch: number } }
export type Motion = ReturnType<import('../person').Person['motion']>
type Base = { seq: number }
export type Message = Base &
  (
    | { kind: 'hello'; name: string; build?: string }
    | { kind: 'input'; n: number; c: Input }
    | { kind: 'bag'; action: Action }
    | { kind: 'swap'; action: 'trade' | 'close'; index?: number }
    | { kind: 'swapState'; swap?: SwapView; notice?: string }
    | { kind: 'effects'; effects: Effect[] }
    | { kind: 'refused'; why: 'name' | 'version' }
    | { kind: 'removed' }
    | { kind: 'ask'; key: string }
    | { kind: 'bye' }
    | {
        kind: 'start'
        info: Info
        build?: string
        hostName?: string
        spawn: Vec3
        id: string
        character: Character
        time: number
        weather: WeatherState
      }
    | { kind: 'keys' | 'watch' | 'unwatch'; keys: string[] }
    | { kind: 'area'; key: string; data: Uint8Array }
    | { kind: 'blocks'; blocks: { x: number; y: number; z: number; id: number; meta: number }[] }
    | { kind: 'state'; ack: number; tick: number; time: number; motion?: Motion; weather?: WeatherState }
    | { kind: 'bagState'; bag: Bag; open: boolean; slots: number[]; counts: number[] }
    | { kind: 'storage'; station: string; chest?: Bag['chest']; kiln?: Bag['kiln'] }
    | { kind: 'health'; body: Vitals; xp: ExperienceState; spawn: Vec3 }
    | { kind: 'goals'; goals: string[] }
    | { kind: 'map'; n: number; x: number; z: number; data: Uint8Array }
    | {
        kind: 'scene'
        tick: number
        others: View['others']
        creatures: CreatureView[]
        sprites: (Sprite & { netId?: number; stack?: Stack; xp?: number })[]
      }
  )

/** The same rule as for a saved name; empty when nothing is left of it. */
export function name(s: string): string {
  try {
    return cleanName(s)
  } catch {
    return ''
  }
}
const fail = (): never => {
  throw new Error('Invalid wire message')
}
type Schema = { write: (w: Writer, v: any) => void; read: (r: Reader) => any }
class Writer {
  a: number[] = []
  byte(n: number) {
    this.a.push(n & 255)
  }
  bytes(b: Uint8Array) {
    for (const x of b) this.byte(x)
  }
}
class Reader {
  i = 0
  constructor(readonly b: Uint8Array) {}
  byte() {
    if (this.i >= this.b.length) return fail()
    return this.b[this.i++]
  }
  bytes(n: number) {
    if (n < 0 || this.i + n > this.b.length) return fail()
    const b = this.b.slice(this.i, this.i + n)
    this.i += n
    return b
  }
}
const int = (bytes: number, min: number, max: number, scale = 1): Schema => ({
  write(w, v) {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) return fail()
    let n = Math.round(v * scale)
    if (scale === 1 && !Number.isInteger(v)) return fail()
    if (n < 0) n += 2 ** (bytes * 8)
    for (let i = 0; i < bytes; i++) {
      w.byte(n % 256)
      n = Math.floor(n / 256)
    }
  },
  read(r) {
    let n = 0
    for (let i = 0; i < bytes; i++) n += r.byte() * 2 ** (8 * i)
    if (min < 0 && n >= 2 ** (bytes * 8 - 1)) n -= 2 ** (bytes * 8)
    n /= scale
    if (n < min || n > max) return fail()
    return n
  },
})
const u8 = int(1, 0, 255),
  u16 = int(2, 0, 65535),
  u32 = int(4, 0, 4294967295),
  i32 = int(4, -2147483648, 2147483647),
  pos = int(4, -2097152, 2097151.999, 1024),
  angle = int(4, -16384, 16384, 100000),
  small = int(2, -32, 32, 1000)
const f64: Schema = {
  write(w, v) {
    if (typeof v !== 'number' || !Number.isFinite(v)) return fail()
    const b = new Uint8Array(8)
    new DataView(b.buffer).setFloat64(0, v, true)
    w.bytes(b)
  },
  read(r) {
    const b = r.bytes(8),
      v = new DataView(b.buffer, b.byteOffset, 8).getFloat64(0, true)
    if (!Number.isFinite(v)) return fail()
    return v
  },
}
const bool: Schema = {
  write(w, v) {
    if (typeof v !== 'boolean') return fail()
    w.byte(v ? 1 : 0)
  },
  read(r) {
    const n = r.byte()
    if (n > 1) return fail()
    return !!n
  },
}
const str = (max: number): Schema => ({
  write(w, v) {
    if (typeof v !== 'string') return fail()
    const b = new TextEncoder().encode(v)
    if (b.length > max) return fail()
    u16.write(w, b.length)
    w.bytes(b)
  },
  read(r) {
    const n = u16.read(r)
    if (n > max) return fail()
    return new TextDecoder('utf-8', { fatal: true }).decode(r.bytes(n))
  },
})
const text = str(128),
  short = str(64),
  key = str(48)
const opt = (s: Schema): Schema => ({
  write(w, v) {
    bool.write(w, v !== undefined)
    if (v !== undefined) s.write(w, v)
  },
  read(r) {
    return bool.read(r) ? s.read(r) : undefined
  },
})
const list = (s: Schema, max: number): Schema => ({
  write(w, v) {
    if (!Array.isArray(v) || v.length > max) return fail()
    u16.write(w, v.length)
    for (const x of v) s.write(w, x)
  },
  read(r) {
    const n = u16.read(r)
    if (n > max) return fail()
    const items = []
    for (let i = 0; i < n; i++) items.push(s.read(r))
    return items
  },
})
const obj = (fields: Record<string, Schema>): Schema => ({
  write(w, v) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return fail()
    for (const k of Object.keys(v)) if (!(k in fields)) return fail()
    for (const [k, s] of Object.entries(fields)) s.write(w, v[k])
  },
  read(r) {
    const o: Record<string, unknown> = {}
    for (const [k, s] of Object.entries(fields)) {
      const v = s.read(r)
      if (v !== undefined) o[k] = v
    }
    return o
  },
})
const choice = (variants: Record<string, Schema>): Schema => ({
  write(w, v) {
    if (!v || typeof v !== 'object') return fail()
    const names = Object.keys(variants),
      i = names.indexOf(v.kind)
    if (i < 0) return fail()
    u8.write(w, i)
    const { kind, ...rest } = v
    variants[kind].write(w, rest)
  },
  read(r) {
    const k = Object.keys(variants)[u8.read(r)]
    if (k === undefined) return fail()
    return { kind: k, ...variants[k].read(r) }
  },
})
const ratio = int(2, 0, 1, 10000)
const vec = obj({ x: pos, y: pos, z: pos }),
  weather = obj({ active: bool, timer: u32, strength: ratio, thunderTimer: u32, flash: ratio })
// The item table has a hole between the terrain and inventory-only IDs.
const itemId = int(2, 0, ITEMS.length - 1)
const item: Schema = {
  write(w, v) {
    if (!ITEMS[v]) fail()
    itemId.write(w, v)
  },
  read(r) {
    const id = itemId.read(r)
    if (!ITEMS[id]) fail()
    return id
  },
}
// Bit 7 of the count byte says powers follow (a length byte, then one byte each), so an ordinary stack costs nothing extra.
const HAS_POWERS = 128
const stackFields: Schema = {
  write(w, s) {
    const powers: number[] | undefined = s?.powers
    if (powers !== undefined && (!Array.isArray(powers) || !powers.length || powers.length > MAX_POWERS)) fail()
    item.write(w, s.id)
    int(1, 0, 64).write(w, s.count)
    w.a[w.a.length - 1] |= powers ? HAS_POWERS : 0
    u16.write(w, s.wear)
    if (powers) {
      u8.write(w, powers.length)
      for (const v of powers) u8.write(w, v)
    }
  },
  read(r) {
    const id = item.read(r),
      first = r.byte(),
      count = first & ~HAS_POWERS
    if (count > 64) fail()
    const out: Stack = { id, count, wear: u16.read(r) }
    if (first & HAS_POWERS) {
      const raw = [],
        n = u8.read(r)
      for (let i = 0; i < n; i++) raw.push(u8.read(r))
      const powers = cleanPowers(id, raw)
      if (powers) out.powers = powers
    }
    return out
  },
}
function checkedStack(s: Stack) {
  const item = ITEMS[s.id]
  if (!item || !!s.id !== !!s.count || s.count > item.stack || s.wear >= (wearLimit(s.id) || 1)) fail()
  return s
}
const stack: Schema = {
  write: (w, s) => stackFields.write(w, checkedStack(s)),
  read: r => checkedStack(stackFields.read(r)),
}
const stacks = (n: number) => list(stack, n)
const kiln = obj({ slots: stacks(3), burn: u32, duration: u32, cook: u32, recipe: item })
const offerPowers: Schema = {
  write: list(u8, MAX_POWERS).write,
  read(r) {
    const bytes = r.bytes(u16.read(r))
    return bytes.length <= MAX_POWERS ? Array.from(bytes) : []
  },
}
const bagFields = obj({
  pack: stacks(36),
  armour: stacks(4),
  cursor: stack,
  grid: stacks(9),
  station: opt(short),
  cart: opt(u32),
  chest: opt(stacks(54)),
  kiln: opt(kiln),
  bench: opt(stacks(2)),
  desk: opt(u16),
  shelves: opt(u8),
  offers: opt(list(obj({ level: u8, powers: offerPowers }), 3)),
})
const bag: Schema = {
  write: bagFields.write,
  read(r) {
    const b: Bag = bagFields.read(r)
    if (!b.bench) delete b.desk
    if (b.offers?.length) {
      const item = b.bench?.[0]
      // An offer's position sets its price. Never move a later one up.
      if (b.desk !== B.learning_table || !item || item.powers || b.offers.some(o => {
        const powers = cleanPowers(item.id, o.powers)
        return !o.level || o.level > MAX_OFFER_LEVEL || !powers ||
          powers.length !== o.powers.length || powers.some((v, i) => v !== o.powers[i])
      })) b.offers = []
    }
    return b
  },
}
const vitals = obj({
  health: int(2, 0, 20, 1000),
  food: int(1, 0, 20),
  saturation: int(2, 0, 20, 1000),
  exhaustion: int(4, 0, 10000, 10000),
  breath: int(2, -20, 300),
  fire: u16,
  safe: u16,
  heal: u16,
  hunger: u16,
  regen: u16,
  death: text,
  sleep: int(1, 0, 40),
})
const xp = obj({ level: u32, points: u32, seed: opt(u32) })
const mount = { id: u32, kind: short, coat: short }
const horseView = obj({ spd: int(1, SPEED[0], SPEED[1]), jmp: int(1, JUMP[0], JUMP[1]), max: int(1, HEALTH[0], HEALTH[1]),
  temper: int(1, 0, TAME_AT), hp: int(1, 0, HEALTH[1]) })
const horseRide = obj({ spd: int(1, SPEED[0], SPEED[1]), jmp: int(1, JUMP[0], JUMP[1]), max: int(1, HEALTH[0], HEALTH[1]),
  temper: int(1, 0, TAME_AT), tame: bool, saddle: bool, charge: int(1, 0, MAX_CHARGE), rode: u8 })
const character = obj({
  name: text,
  seen: f64,
  position: vec,
  yaw: angle,
  pitch: angle,
  flying: bool,
  selected: int(1, 0, 8),
  slots: list(item, 9),
  counts: list(u8, 9),
  sneaking: opt(bool),
  fall: opt(pos),
  velocityY: opt(pos),
  camera: opt(int(1, 0, 2)),
  ride: opt(obj({ ...mount, hp: int(2, 1, 1000), horse: opt(horseRide) })),
  milestones: opt(obj({ done: list(short, 256), sawNight: opt(bool) })),
  survival: opt(obj({ bag, body: vitals, xp, spawn: vec })),
})
const info = obj({
  wall: opt(obj({ x0: i32, z0: i32, x1: i32, z1: i32 })),
  open: opt(bool),
  copied: opt(f64),
  start: opt(vec),
  id: short,
  name: text,
  seed: f64,
  building: bool,
  updated: f64,
  version: opt(u32),
})
const action = choice({
  open: obj({}),
  close: obj({}),
  respawn: obj({}),
  fill: obj({ recipe: int(2, 0, recipes.length - 1) }),
  spread: obj({ indices: list(int(2, -1, 76), 128), right: bool }),
  ...Object.fromEntries(
    ['click', 'shift', 'gather', 'drop', 'swap'].map((k) => [
      k,
      obj({ index: int(2, -1, 76), right: opt(bool), hot: opt(int(1, 0, 8)) }),
    ]),
  ),
  learn: obj({ offer: int(1, 0, 2) }),
})
const axis = int(2, -1, 1, 10000)
const controls = obj({
  forward: axis,
  right: axis,
  yaw: angle,
  pitch: angle,
  sprint: bool,
  sneak: bool,
  jump: bool,
  toggleFlight: bool,
  mine: bool,
  place: bool,
  pick: bool,
  drop: bool,
  selected: int(1, 0, 8),
  equip: opt(item),
  point: opt(obj({ yaw: angle, pitch: angle })),
})
// Replaying several inputs must stay within the reconciliation tolerance.
const origin = 2097152, motionPosition = int(7, 0, 2 * origin - 1, 2 ** 30)
const coordinate: Schema = {
  write: (w, v) => motionPosition.write(w, typeof v === 'number' ? v + origin : fail()),
  read: r => motionPosition.read(r) - origin,
}
const motion = obj(
  Object.fromEntries([
    ...['x', 'y', 'z'].map((k) => [k, coordinate]),
    ...['vy', 'wx', 'wz', 'ix', 'iz'].map((k) => [k, int(5, -128, 128, 1e9)]),
    ['cracks', int(4, -128, 128, 1e7)],
    ...['fall', 'bob', 'walkDist', 'walkSpeed', 'stride'].map((k) => [k, pos]),
    ['bodyYaw', angle],
    ...['delay', 'attack', 'swing', 'useDelay'].map((k) => [k, u8]),
    ['last', i32],
    ['charge', u32],
    ...['yaw', 'pitch'].map((k) => [k, angle]),
    ['selected', int(1, 0, 8)],
    ...['grounded', 'water', 'ladder', 'sneak', 'flying', 'sprint'].map((k) => [k, bool]),
    ['cracking', short],
    ['ride', opt(obj({ ...mount, hp: opt(int(2, 0, 1000)), horse: opt(horseRide) }))],
  ]),
)
const unit = int(1, 0, 1, 255),
  radians = int(2, -3.1416, 3.1416, 10000)
const coats = (kind: string): readonly string[] =>
  isLiveCreature(kind) ? CREATURE_SPECS[kind].coats : ['default']
const creature: Schema = {
  write(w, v) {
    if (!v || typeof v !== 'object') return fail()
    const allowed = [
      'id',
      'kind',
      'coat',
      'baby',
      'tame',
      'sitting',
      'sheared',
      'x',
      'y',
      'z',
      'yaw',
      'headYaw',
      'headPitch',
      'walk',
      'speed',
      'hurt',
      'death',
      'fuse',
      'pose',
      'sky',
      'block',
      'swing',
      'armour',
      'sneaking',
      'above',
      'holding',
      'mini',
      'seated',
      'saddle',
      'horse',
    ]
    if (Object.keys(v).some((k) => !allowed.includes(k))) return fail()
    i32.write(w, v.id)
    const kind = CREATURE_NAMES.indexOf(v.kind)
    if (kind < 0) return fail()
    u8.write(w, kind)
    u8.write(w, coats(v.kind).indexOf(v.coat))
    let flags = 0
    for (const [i, k] of ['baby', 'tame', 'sitting', 'sheared'].entries()) {
      if (typeof v[k] !== 'boolean') return fail()
      if (v[k]) flags |= 1 << i
    }
    for (const [i, k] of ['sneaking', 'holding', 'mini'].entries()) {
      if (v[k] !== undefined && typeof v[k] !== 'boolean') return fail()
      if (v[k] !== undefined) flags |= 1 << (4 + i)
      if (v[k]) flags |= 1 << (7 + i)
    }
    for (const [i, k] of ['seated', 'saddle'].entries()) {
      if (v[k] !== undefined && typeof v[k] !== 'boolean') return fail()
      if (v[k]) flags |= 1 << (13 + i)
    }
    if (v.swing !== undefined) flags |= 1 << 10
    if (v.armour !== undefined) flags |= 1 << 11
    if (v.above !== undefined) flags |= 1 << 12
    if (v.horse !== undefined) {
      if (v.kind !== 'horse') return fail()
      flags |= 1 << 15
    }
    u16.write(w, flags)
    for (const k of ['x', 'y', 'z']) pos.write(w, v[k])
    for (const k of ['yaw', 'headYaw', 'headPitch']) {
      if (typeof v[k] !== 'number' || !Number.isFinite(v[k])) return fail()
      radians.write(w, ((((v[k] + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI)
    }
    pos.write(w, v.walk)
    for (const k of ['speed', 'hurt', 'death', 'fuse', 'pose']) unit.write(w, v[k])
    int(1, 0, 15).write(w, v.sky)
    int(1, 0, 15).write(w, v.block)
    if (v.swing !== undefined) unit.write(w, v.swing)
    if (v.armour !== undefined) list(short, 4).write(w, v.armour)
    if (v.above !== undefined) pos.write(w, v.above)
    if (v.horse !== undefined) horseView.write(w, v.horse)
  },
  read(r) {
    const id = i32.read(r),
      kind = CREATURE_NAMES[u8.read(r)],
      coat = coats(kind)[u8.read(r)]
    if (!kind || !coat) return fail()
    const flags = u16.read(r)
    const v: Record<string, unknown> = { id, kind, coat }
    for (const [i, k] of ['baby', 'tame', 'sitting', 'sheared'].entries()) v[k] = !!(flags & (1 << i))
    for (const [i, k] of ['sneaking', 'holding', 'mini'].entries()) {
      if (flags & (1 << (4 + i))) v[k] = !!(flags & (1 << (7 + i)))
      else if (flags & (1 << (7 + i))) return fail()
    }
    if (flags & (1 << 13)) v.seated = true
    if (flags & (1 << 14)) v.saddle = true
    for (const k of ['x', 'y', 'z']) v[k] = pos.read(r)
    for (const k of ['yaw', 'headYaw', 'headPitch']) v[k] = radians.read(r)
    v.walk = pos.read(r)
    for (const k of ['speed', 'hurt', 'death', 'fuse', 'pose']) v[k] = unit.read(r)
    v.sky = int(1, 0, 15).read(r)
    v.block = int(1, 0, 15).read(r)
    if (flags & (1 << 10)) v.swing = unit.read(r)
    if (flags & (1 << 11)) v.armour = list(short, 4).read(r)
    if (flags & (1 << 12)) v.above = pos.read(r)
    if (flags & (1 << 15)) {
      if (kind !== 'horse') return fail()
      v.horse = horseView.read(r)
    }
    return v
  },
}

const sprite = obj({
  id: i32,
  kind: short,
  x: pos,
  y: pos,
  z: pos,
  yaw: angle,
  pitch: angle,
  age: u32,
  netId: opt(u32),
  stack: opt(stack),
  xp: opt(u32),
  of: opt(i32),
})
const other = obj({ id: short, name: text, body: creature, held: item, swing: small })
const block = obj({ x: i32, y: int(2, 0, 127), z: i32, id: int(2, 0, BLOCKS.length - 1), meta: u8 })
const bytes: Schema = {
  write(w, v) {
    if (!(v instanceof Uint8Array) || v.length > 65554) return fail()
    u32.write(w, v.length)
    w.bytes(v)
  },
  read(r) {
    const n = u32.read(r)
    if (n > 65554) return fail()
    return r.bytes(n)
  },
}
const keys = list(key, 512)
const schemas: Record<string, Schema> = {
  hello: obj({ name: text, build: opt(short) }),
  input: obj({ n: u32, c: controls }),
  bag: obj({ action }),
  ask: obj({ key }),
  bye: obj({}),
  start: obj({ info, spawn: vec, id: short, character, time: u32, weather, build: opt(short), hostName: opt(text) }),
  keys: obj({ keys }),
  watch: obj({ keys }),
  unwatch: obj({ keys }),
  area: obj({ key, data: bytes }),
  blocks: obj({ blocks: list(block, 512) }),
  state: obj({ ack: u32, tick: u32, time: u32, motion: opt(motion), weather: opt(weather) }),
  bagState: obj({ bag, open: bool, slots: list(item, 9), counts: list(u8, 9) }),
  storage: obj({ station: short, chest: opt(stacks(54)), kiln: opt(kiln) }),
  health: obj({ body: vitals, xp, spawn: vec }),
  goals: obj({ goals: list(short, 256) }),
  swap: obj({action: short, index: opt(int(1,0,5))}),
  swapState: obj({swap: opt(obj({entityId:u32,trade:short,uses:list(u8,6),have:opt(list(u16,6))})), notice:opt(str(480))}),
  effects: obj({effects:list(obj({kind:short,id:u16,volume:opt(ratio),at:opt(vec),pickup:opt(sprite)}),32)}),
  refused: obj({why:short}),
  removed: obj({}),
  scene: obj({
    tick: u32,
    others: list(other, 128),
    creatures: list(creature, 128),
    sprites: list(sprite, 256),
  }),
  // Appended last: the number of every kind above stays as it was.
  map: obj({ n: int(1, 0, MAX_MAPS - 1), x: i32, z: i32, data: bytes }),
}
function canonical(s: string, n: number) {
  const parts = s.split(',')
  return (
    parts.length === n &&
    parts.every(
      (p) =>
        /^(0|-?[1-9]\d*)$/.test(p) &&
        Number.isSafeInteger(Number(p)) &&
        Number(p) >= -2147483648 &&
        Number(p) <= 2147483647,
    )
  )
}
function validBag(b: Bag) {
  if (b.cart !== undefined && (!b.cart || b.cart >= 1e9 || b.chest?.length !== 27 || b.station !== undefined || b.kiln)) delete b.cart
  return (
    b.pack.length === 36 &&
    b.armour.length === 4 &&
    [4, 9].includes(b.grid.length) &&
    (!b.station || canonical(b.station, 3)) &&
    (!b.chest || b.chest.length === 27 || b.chest.length === 9) &&
    (!b.kiln || b.kiln.slots.length === 3) &&
    (!b.bench || (b.bench.length === 2 && (b.desk === B.learning_table || b.desk === B.anvil)))
  )
}
const goodMount = (r?: { id: number; kind: string; coat: string; hp?: number; horse?: unknown }) =>
  !r || (mountable(r.kind) && r.id >= 1 && r.id < 1e9 && isLiveCreature(r.kind) && CREATURE_SPECS[r.kind].coats.includes(r.coat) &&
    (r.kind === 'horse' ? r.hp !== undefined && r.hp > 0 && r.hp <= (goodHorse(r.horse)?.max ?? 0)
      : r.horse === undefined && (r.hp === undefined || r.hp > 0 && r.hp <= CREATURE_SPECS[r.kind].hp)))
function validate(m: Message) {
  switch (m.kind) {
    case 'blocks':
      for (const b of m.blocks) b.meta=cellMeta(b.id,b.meta)
      break
    case 'swap':
      if ((m.action !== 'trade' && m.action !== 'close') || (m.action === 'trade' && m.index === undefined) || (m.action === 'close' && m.index !== undefined)) fail()
      break
    case 'swapState':
      if (m.notice && (m.notice.length > 120 || /[\x00-\x1f\x7f]/.test(m.notice))) fail()
      if (m.swap && (!['farmer','smith','librarian','shepherd'].includes(m.swap.trade) || m.swap.uses.length < 3 || m.swap.uses.length > 6 || m.swap.uses.some(n=>n>6) || (m.swap.have && (m.swap.have.length < 3 || m.swap.have.length > 6)))) fail()
      break
    case 'effects':
      for (const e of m.effects) if (e.kind==='note' && ((e.id>>5)>=NOTE_VOICES.length || (e.id&31)>24)) e.id=0
      if (m.effects.some(e => (e.pickup && (e.pickup.kind !== 'item' || !ITEMS[e.pickup.id])) || !['step','dig','break','place','pickup','eat','hurt','fall','splash','swim','door','chest','bow','hit','fuse','explosion','levelup','orb','click','rain','thunder','slash','cow','pig','sheep','chicken','goat','capybara','cat','dog','shambler','bone_archer','cave_spider','fizzler','villager','love','note'].includes(e.kind))) fail()
      break
    case 'map':
      if (Math.abs(m.x) > 30_000_000 || Math.abs(m.z) > 30_000_000 || !unpack(m.data)) fail()
      break
    case 'refused':
      if (m.why !== 'name' && m.why !== 'version') fail()
      break
    case 'ask':
      if (!canonical(m.key, 2)) fail()
      break
    case 'keys':
    case 'watch':
    case 'unwatch':
      if (m.keys.some((k) => !canonical(k, 2))) fail()
      break
    case 'storage':
      if (
        !canonical(m.station, 3) ||
        (m.chest && m.chest.length !== 27) ||
        (m.kiln && m.kiln.slots.length !== 3)
      )
        fail()
      break
    case 'bagState':
      if (!validBag(m.bag) || m.slots.length !== 9 || m.counts.length !== 9) fail()
      break
    case 'bag':
      if (m.action.kind === 'swap' && m.action.hot === undefined) fail()
      break
    case 'hello':
      if (!m.name || name(m.name) !== m.name) fail()
      break
    case 'start': {
      const c = m.character,
        w = m.info.wall
      if (
        !m.id ||
        !name(c.name) ||
        (m.info.id && !m.info.open && !w) ||
        c.slots.length !== 9 ||
        c.counts.length !== 9 ||
        (c.survival && !validBag(c.survival.bag)) ||
        Math.abs(c.pitch) > 1.571 ||
        !goodMount(c.ride) ||
        !Number.isSafeInteger(m.info.seed) ||
        Math.abs(m.info.seed) > 4294967295 ||
        (w && (w.x0 >= w.x1 || w.z0 >= w.z1))
      )
        fail()
      break
    }
    case 'input':
      if (
        Math.abs(m.c.pitch) > 1.571 ||
        (m.c.point && Math.abs(m.c.point.pitch) > 1.571) ||
        (m.c.equip && !ITEMS[m.c.equip])
      )
        fail()
      break
    case 'state':
      if (
        m.motion &&
        (m.motion.delay > 4 ||
          m.motion.attack > 10 ||
          m.motion.swing > 5 ||
          m.motion.useDelay > 10 ||
          Math.abs(m.motion.pitch) > 1.571 ||
          !goodMount(m.motion.ride) ||
          m.motion.cracks < 0 ||
          m.motion.cracks > 1 ||
          m.motion.fall < 0)
      )
        fail()
      break
    case 'scene':
      if (
        m.creatures.some(c => c.horse && c.horse.hp > c.horse.max) ||
        m.others.some((o) => !name(o.name) || o.body.kind !== 'player') ||
        m.sprites.some((s) => !['item', 'arrow', 'fuse', 'orb', 'flame', 'float'].includes(s.kind) || !ITEMS[s.id] ||
          (s.kind==='float' ? s.id!==I.fishing_rod || s.of===undefined || (s.of!==-1 && s.of>-1000) : s.of!==undefined))
      )
        fail()
      break
    case 'area': {
      const b = m.data
      // Preflight count before the save decoder allocates even a single Chunk.
      if (
        b.length < 18 ||
        b.length > 65554 ||
        new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(4, true) !== 1
      )
        fail()
      const [c] = decodeChunks(b)
      if (!c || [c.cx, c.cz].join(',') !== m.key) fail()
    }
  }
}
const kinds = Object.keys(schemas)
const FORMAT = 3
export function encode(m: Message): Uint8Array {
  validate(m)
  const w = new Writer(),
    i = kinds.indexOf(m.kind)
  if (i < 0) fail()
  w.byte(i)
  if (m.kind === 'hello' || m.kind === 'start') { w.byte(FORMAT); short.write(w, m.build ?? __GAME__) }
  u32.write(w, m.seq)
  const { kind, seq, ...rest } = m
  schemas[kind].write(w, rest)
  return Uint8Array.from(w.a)
}
export function decode(data: Uint8Array): Message | undefined {
  try {
    if (!(data instanceof Uint8Array) || data.length > 131072) return undefined
    const r = new Reader(data),
      kind = kinds[r.byte()]
    if (!kind || ((kind === 'hello' || kind === 'start') && r.byte() !== FORMAT)) return undefined
    if (kind === 'hello' || kind === 'start') short.read(r)
    const seq = u32.read(r),
      m = { kind, seq, ...schemas[kind].read(r) } as Message
    if (r.i !== data.length) return undefined
    validate(m)
    return m
  } catch {
    return undefined
  }
}

// An ordered transport can return false when it would have to buffer the
// packet. Retry on the next step. Never leave a gap in the sequence numbers.
// The last message of a line is never held back.
export type Send = (bytes: Uint8Array, last?: boolean) => void | boolean
export type Closed = (reason: 'broken' | 'bye' | 'cut' | 'removed') => void
type Unsequenced<T> = T extends Message ? Omit<T, 'seq'> : never
export type Packet = Unsequenced<Message>
export abstract class Link {
  private incoming = 0
  private outgoing = 0
  private times: number[] = []
  private queue: Uint8Array[] = []
  private credit = 32
  private refilled = 0
  queuedBytes = 0
  wrong = 0
  closed = false
  constructor(
    private send: Send,
    private onClosed: Closed = () => {},
    protected now: () => number = Date.now,
  ) {}
  protected abstract accept(m: Message): boolean
  protected abstract cleanup(): void
  protected versionMismatch() { this.finish('broken') }
  protected reject() {
    if (++this.wrong > 20) this.finish('broken')
    return false
  }
  receive(bytes: Uint8Array) {
    if (this.closed) return
    const t = this.now()
    while (this.times.length && t - this.times[0] >= 1000) this.times.shift()
    if (this.times.length >= 200) {
      this.finish('broken')
      return
    }
    this.times.push(t)
    // Reject replays before touching nested objects or decompressing terrain.
    if (!(bytes instanceof Uint8Array) || bytes.length < 5) {
      this.reject()
      return
    }
    const kind = kinds[bytes[0]]
    let offset = 1
    if (kind === 'hello' || kind === 'start') {
      if (bytes[1] !== FORMAT) { this.versionMismatch(); return }
      if (bytes.length < 4) { this.reject(); return }
      const length = bytes[2] + bytes[3]*256
      if (length > 64 || bytes.length < 4+length+4) { this.reject(); return }
      const prefix = new TextEncoder().encode(__GAME__)
      if (length !== prefix.length || prefix.some((b,i)=>bytes[4+i]!==b)) { this.versionMismatch(); return }
      offset = 4+length
    }
    if (
      !kind ||
      bytes.length < offset + 4 ||
      new DataView(bytes.buffer, bytes.byteOffset, bytes.length).getUint32(offset, true) !== this.incoming + 1
    ) {
      this.reject()
      return
    }
    const m = decode(bytes)
    if (!m || m.seq !== this.incoming + 1) {
      this.reject()
      return
    }
    this.incoming++
    // Whatever goes wrong with a message ends the connection, never the game around it.
    try {
      if (m.kind === 'bye') this.finish('bye')
      else if (!this.accept(m)) this.reject()
    } catch {
      this.finish('broken')
    }
  }
  // A stalled transport may resume with hundreds of reliable edits. Allow a
  // burst of 32 plus 120 frames/s, leaving room below the receiver's limit
  // even when a 300 ms pause bunches deliveries together.
  private transmit(bytes: Uint8Array) {
    const t = this.now()
    this.credit = Math.min(32, this.credit + Math.max(0, t - this.refilled) * 0.12)
    this.refilled = t
    if (this.credit < 1 || this.send(bytes) === false) return false
    this.credit--
    return true
  }
  protected flush() {
    while (!this.closed && this.queue.length) {
      const first = this.queue[0],
        length = first.length
      if (!this.transmit(first)) break
      this.queue.shift()
      this.queuedBytes -= length
    }
  }
  protected write(packet: Packet) {
    if (this.closed) return false
    if (this.queue.length && (packet.kind === 'scene' || packet.kind === 'state' || packet.kind === 'effects')) return false
    const bytes = encode({ ...packet, seq: this.outgoing + 1 })
    this.outgoing++
    if (packet.kind === 'effects' && !this.queue.length) {
      if (!this.transmit(bytes)) { this.outgoing--; return false }
      return true
    }
    if (this.queue.length || !this.transmit(bytes)) {
      if (this.queuedBytes + bytes.length > 2 * 1024 * 1024) {
        this.finish('broken')
        return false
      }
      this.queue.push(bytes)
      this.queuedBytes += bytes.length
    }
    return true
  }
  /** The last word. Whatever still waits is of no use any more, so this takes its place and goes out at once. */
  protected farewell(packet: Packet) {
    if (this.closed) return
    this.outgoing -= this.queue.length
    this.queue = []
    this.queuedBytes = 0
    this.send(encode({ ...packet, seq: this.outgoing + 1 }), true)
  }
  bye() {
    this.farewell({ kind: 'bye' })
    this.finish('bye')
  }
  broken() { this.finish('broken') }
  cut() {
    this.finish('cut')
  }
  protected finish(reason: Parameters<Closed>[0]) {
    if (this.closed) return
    this.closed = true
    this.queue = []
    this.queuedBytes = 0
    this.cleanup()
    this.onClosed(reason)
  }
}
