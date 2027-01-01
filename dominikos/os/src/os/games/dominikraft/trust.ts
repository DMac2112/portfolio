import { B } from './core/blocks'
import { ITEMS, wearLimit, type Stack } from './core/items'
import { MAX_POWERS, cleanPowers, tautFactor, emberArrowSeconds } from './core/powers'
import { decodeChunks } from './core/save'
import { MAX_MAPS, blank, pack, readText, type SavedMap } from './core/maps'
import { MILESTONES } from './core/milestones'
import { SIZE, VOLUME, HEIGHT } from './core/chunk'
import { initialExperience } from './core/experience'
import { CREATURE_SPECS, isLiveCreature } from './creatures/spec'
import { mountable } from './ride'
import { HEALTH, HORSE_IDS, JUMP, SPEED, STAY, TAME_AT, goodHorse } from './horse'
import type { Info } from './game'
import type { Character, Common } from './people'

// Limits keep untrusted saves bounded before they reach game simulation.
const MAX_NAME = 24
const COORD = 30_000_000,
  MAX = 1_000_000_000
const AREA_LIMIT = COORD / SIZE
function address(k: string) {
  if (!/^-?\d{1,8},\d{1,3},-?\d{1,8}$/.test(k)) return false
  const [x, y, z] = k.split(',').map(Number)
  return Math.abs(x) <= COORD && y < HEIGHT && Math.abs(z) <= COORD && [x, y, z].join(',') === k
}
function obj(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw Error('Invalid save object')
  return v as Record<string, unknown>
}
const get = (o: Record<string, unknown>, k: string): unknown => Object.getOwnPropertyDescriptor(o, k)?.value
const num = (v: unknown, min: number, max: number, fallback = 0) =>
  typeof v === 'number' && Number.isFinite(v)
    ? Math.max(min, Math.min(max, Object.is(v, -0) ? 0 : v))
    : fallback
const integer = (v: unknown, min: number, max: number, fallback = 0) => Math.floor(num(v, min, max, fallback))
const bool = (v: unknown) => v === true
const text = (v: unknown, max = 100) =>
  typeof v === 'string'
    ? Array.from(v.slice(0, max * 4).replace(/[\p{Cc}\p{Cf}]/gu, ''))
        .slice(0, max)
        .join('')
    : ''
const vec = (v: unknown) => {
  const o = obj(v)
  return {
    x: num(get(o, 'x'), -COORD, COORD),
    y: num(get(o, 'y'), -128, 512),
    z: num(get(o, 'z'), -COORD, COORD),
  }
}
function list(v: unknown, max: number): unknown[] {
  if (!Array.isArray(v)) return []
  // Avoid inherited indexes, getters and Array species supplied by the caller.
  return Array.from(
    { length: Math.min(v.length, max) },
    (_, i) => Object.getOwnPropertyDescriptor(v, i)?.value,
  )
}
const stacks = (v: unknown, n: number) => {
  const a = list(v, n)
  return Array.from({ length: n }, (_, i) => cleanStack(a[i]))
}
const present = (o: Record<string, unknown>, k: string) => get(o, k) !== undefined

/** What a sign-in name of DominikOS may be (users.ts), without marks nobody can see. In lower case it is the key. */
export function cleanName(v: unknown): string {
  const name = Array.from(
    text(v, 128)
      .replace(/[\p{Cs}\p{Co}\p{Zl}\p{Zp}]/gu, '')
      .replace(/\s+/g, ' ')
      .trim(),
  )
    .slice(0, MAX_NAME)
    .join('')
    .trim()
  if (!name) throw Error('Invalid name')
  return name
}
export function cleanStack(v: unknown): Stack {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { id: 0, count: 0, wear: 0 }
  const o = obj(v),
    id = get(o, 'id')
  if (typeof id !== 'number' || !Number.isInteger(id)) return { id: 0, count: 0, wear: 0 }
  const item = ITEMS[id]
  if (!id || !item) return { id: 0, count: 0, wear: 0 }
  const out: Stack = {
    id,
    count: integer(get(o, 'count'), 1, item.stack, 1),
    wear: integer(get(o, 'wear'), 0, Math.max(0, wearLimit(id) - 1)),
  }
  const powers = cleanPowers(id, list(get(o, 'powers'), MAX_POWERS * 4))
  return powers ? { ...out, powers } : out
}
// Stream stores exactly one modified chunk per map key. Bound the raw
// payload before decodeChunks allocates the chunk's light and block arrays.
export function cleanArea(v: unknown, x?: number, z?: number): Uint8Array {
  if (!(v instanceof Uint8Array) || v.byteLength > 18 + 2 * VOLUME || v.byteLength < 18)
    throw Error('Invalid area')
  const copy = new Uint8Array(v)
  const view = new DataView(copy.buffer)
  const cx = view.getInt32(8, true),
    cz = view.getInt32(12, true)
  if (
    view.getUint32(4, true) !== 1 ||
    Math.abs(cx) > AREA_LIMIT ||
    Math.abs(cz) > AREA_LIMIT ||
    (x !== undefined && x !== cx) ||
    (z !== undefined && z !== cz)
  )
    throw Error('Invalid area')
  decodeChunks(copy)
  return copy
}
export function cleanInfo(v: unknown): Info {
  const o = obj(v),
    id = text(get(o, 'id'), 128),
    name = text(get(o, 'name'), 100).trim()
  if (!id || !name) throw Error('Invalid world info')
  const out: Info = {
    id,
    name,
    seed: integer(get(o, 'seed'), -2147483648, 2147483647),
    building: bool(get(o, 'building')),
    updated: num(get(o, 'updated'), 0, MAX * 10000),
  }
  if (present(o, 'version')) out.version = integer(get(o, 'version'), 0, 1000)
  if (present(o, 'open')) out.open = bool(get(o, 'open'))
  if (present(o, 'copied')) out.copied = num(get(o, 'copied'), 0, MAX * 10000)
  if (present(o, 'start')) out.start = vec(get(o, 'start'))
  if (present(o, 'wall')) {
    const w = obj(get(o, 'wall'))
    const bounds = ['x0', 'z0', 'x1', 'z1'].map((k) => {
      const n = get(w, k)
      if (typeof n !== 'number' || !Number.isInteger(n) || Math.abs(n) > AREA_LIMIT)
        throw Error('Invalid wall')
      return n || 0
    })
    const [x0, z0, x1, z1] = bounds
    if (x0 >= x1 || z0 >= z1) throw Error('Invalid wall')
    out.wall = { x0, z0, x1, z1 }
  }
  return out
}
function kiln(v: unknown) {
  const o = obj(v)
  return {
    slots: stacks(get(o, 'slots'), 3),
    burn: integer(get(o, 'burn'), 0, 20000),
    duration: integer(get(o, 'duration'), 0, 20000),
    cook: integer(get(o, 'cook'), 0, 199),
    recipe: cleanStack({ id: get(o, 'recipe'), count: 1 }).id,
  }
}
function bag(v: unknown) {
  const o = obj(v),
    out: NonNullable<Character['survival']>['bag'] = {
      pack: stacks(get(o, 'pack'), 36),
      armour: stacks(get(o, 'armour'), 4),
      cursor: cleanStack(get(o, 'cursor')),
      grid: stacks(
        get(o, 'grid'),
        Array.isArray(get(o, 'grid')) && (get(o, 'grid') as unknown[]).length > 4 ? 9 : 4,
      ),
    }
  const station = get(o, 'station')
  if (typeof station === 'string' && address(station)) out.station = station
  if (present(o, 'chest')) out.chest = stacks(get(o, 'chest'), Array.isArray(get(o, 'chest')) && (get(o, 'chest') as unknown[]).length === 9 ? 9 : 27)
  if (present(o, 'kiln')) out.kiln = kiln(get(o, 'kiln'))
  // The learning table's two places. Offers are never kept: the host works them out again.
  if (present(o, 'bench') && [B.learning_table, B.anvil].includes(get(o, 'desk') as number)) {
    out.bench = stacks(get(o, 'bench'), 2)
    out.desk = get(o, 'desk') as number
    out.shelves = present(o, 'shelves') ? integer(get(o, 'shelves'), 0, 15) : 0
  }
  return out
}
export function cleanCharacter(v: unknown): Character {
  const o = obj(v),
    ids = list(get(o, 'slots'), 9),
    counts = list(get(o, 'counts'), 9)
  const slots = Array.from({ length: 9 }, (_, i) => {
    const id = ids[i]
    return typeof id === 'number' && Number.isInteger(id) && ITEMS[id] ? id || 0 : 0
  })
  // Creative hotbar selections have an ID but no inventory count.
  const creative = !present(o, 'survival')
  const out: Character = {
    name: cleanName(get(o, 'name')),
    seen: num(get(o, 'seen'), 0, MAX * 10000),
    position: vec(get(o, 'position')),
    yaw: num(get(o, 'yaw'), -MAX, MAX),
    pitch: num(get(o, 'pitch'), -Math.PI / 2, Math.PI / 2),
    flying: bool(get(o, 'flying')),
    selected: integer(get(o, 'selected'), 0, 8),
    slots,
    counts: slots.map((id, i) =>
      id && !(creative && counts[i] === 0) ? integer(counts[i], 1, ITEMS[id].stack, 1) : 0,
    ),
  }
  if (present(o, 'sneaking')) out.sneaking = bool(get(o, 'sneaking'))
  if (present(o, 'fall')) out.fall = num(get(o, 'fall'), 0, MAX)
  if (present(o, 'velocityY')) out.velocityY = num(get(o, 'velocityY'), -100, 100)
  if (present(o, 'camera')) out.camera = integer(get(o, 'camera'), 0, 2) as 0 | 1 | 2
  if (present(o, 'ride')) {
    // A mount that is not right is not an error: the person simply walks.
    try {
      const r = obj(get(o, 'ride')),
        kind = get(r, 'kind'),
        id = get(r, 'id'),
        hp = get(r, 'hp')
      if (
        typeof kind === 'string' && isLiveCreature(kind) && mountable(kind) &&
        typeof id === 'number' && Number.isInteger(id) && id >= 1 && id < MAX &&
        typeof hp === 'number' && Number.isFinite(hp)
      ) {
        const coat = text(get(r, 'coat'), 64),
          coats = CREATURE_SPECS[kind].coats
        const horse = kind === 'horse' ? goodHorse(get(r, 'horse')) : undefined
        if (kind === 'horse' && !horse) throw Error('Invalid horse')
        out.ride = { id, kind: kind as 'boat', coat: coats.includes(coat) ? coat : coats[0], hp: integer(hp, 1, horse?.max ?? CREATURE_SPECS[kind].hp), ...horse && { horse } }
      }
    } catch { /* walks */ }
  }
  if (present(o, 'milestones')) {
    const m = obj(get(o, 'milestones')),
      known = new Set(MILESTONES.map((x) => x.id))
    out.milestones = {
      done: list(get(m, 'done'), MILESTONES.length).filter(
        (x): x is string => typeof x === 'string' && known.has(x),
      ),
    }
    if (present(m, 'sawNight')) out.milestones.sawNight = bool(get(m, 'sawNight'))
  }
  if (present(o, 'survival')) {
    const s = obj(get(o, 'survival')),
      b = obj(get(s, 'body')),
      x = obj(get(s, 'xp'))
    out.survival = {
      bag: bag(get(s, 'bag')),
      spawn: vec(get(s, 'spawn')),
      xp: initialExperience({
        level: integer(get(x, 'level'), 0, 10000),
        points: integer(get(x, 'points'), 0, MAX),
        seed: present(x, 'seed') ? integer(get(x, 'seed'), 0, 4294967295) : undefined,
      }),
      body: {
        health: num(get(b, 'health'), 0, 20, 20),
        food: num(get(b, 'food'), 0, 20, 20),
        saturation: num(get(b, 'saturation'), 0, 20),
        exhaustion: num(get(b, 'exhaustion'), 0, 40),
        breath: integer(get(b, 'breath'), -19, 300),
        fire: integer(get(b, 'fire'), 0, 300),
        safe: integer(get(b, 'safe'), 0, 10),
        heal: integer(get(b, 'heal'), 0, 80),
        hunger: integer(get(b, 'hunger'), 0, 600),
        regen: integer(get(b, 'regen'), 0, 100),
        death: text(get(b, 'death'), 100),
        sleep: integer(get(b, 'sleep'), 0, 40),
      },
    }
  }
  return out
}
function dictionary<T>(v: unknown, convert: (v: unknown) => T): Record<string, T> {
  const out: Record<string, T> = Object.create(null),
    o = obj(v)
  for (const k of Object.keys(o).slice(0, 4096)) if (address(k)) out[k] = convert(get(o, k))
  return out
}
// Physics sweeps through each block along a velocity vector.
function velocity(v: unknown) {
  const o = obj(v)
  return { x: num(get(o, 'x'), -16, 16), y: num(get(o, 'y'), -16, 16), z: num(get(o, 'z'), -16, 16) }
}
// A map that cannot be read is blank, never an error; numbers outside 0..63 are dropped.
const BLANK = btoa(String.fromCharCode(...pack(blank())))
function cleanMaps(v: unknown): SavedMap[] {
  const seen = new Set<number>(),
    out: SavedMap[] = []
  for (const item of list(v, MAX_MAPS * 2)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const o = item as Record<string, unknown>,
      n = get(o, 'n')
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n >= MAX_MAPS || seen.has(n)) continue
    seen.add(n)
    const p = get(o, 'p'),
      ok = typeof p === 'string' && readText(p).some(Boolean)
    out.push({
      n,
      x: integer(get(o, 'x'), -COORD, COORD),
      z: integer(get(o, 'z'), -COORD, COORD),
      p: ok ? p : BLANK,
    })
  }
  return out.sort((a, b) => a.n - b.n)
}
export function cleanCommon(v: unknown): Common {
  const o = obj(v),
    out: Common = { time: num(get(o, 'time'), 0, MAX) }
  if (present(o, 'weather')) {
    const w = obj(get(o, 'weather'))
    out.weather = {
      active: bool(get(w, 'active')),
      timer: num(get(w, 'timer'), 0, MAX),
      strength: num(get(w, 'strength'), 0, 1),
      thunderTimer: num(get(w, 'thunderTimer'), 0, MAX),
      flash: num(get(w, 'flash'), 0, 1),
    }
  }
  if (present(o, 'maps')) out.maps = cleanMaps(get(o, 'maps'))
  if (present(o, 'things')) {
    const t = obj(get(o, 'things'))
    const entities = list(get(t, 'entities'), 4096).map((v) => {
      const e = obj(v),
        p = obj(get(e, 'p')),
        kind = get(e, 'kind')
      if (kind !== 'item' && kind !== 'arrow' && kind !== 'fuse' && kind !== 'orb')
        throw Error('Invalid entity')
      const result: NonNullable<Common['things']>['entities'][number] = {
        kind,
        s: cleanStack(get(e, 's')),
        p: {
          ...vec(p),
          width: num(get(p, 'width'), 0, 10, 0.6),
          height: num(get(p, 'height'), 0, 10, 1.8),
          grounded: bool(get(p, 'grounded')),
          water: bool(get(p, 'water')),
          ladder: bool(get(p, 'ladder')),
          fall: num(get(p, 'fall'), 0, MAX),
        },
        v: velocity(get(e, 'v')),
        age: num(get(e, 'age'), 0, MAX),
        delay: num(get(e, 'delay'), 0, MAX),
        owner: integer(get(e, 'owner'), -1, MAX),
      }
      if (kind === 'arrow' && !result.owner) {
        const taut = get(e, 'taut'), burn = get(e, 'burn')
        if (typeof taut === 'number' && [1, 2, 3].some(k => tautFactor(k) === taut)) result.taut = taut
        if (burn === emberArrowSeconds(1) || burn === emberArrowSeconds(2)) result.burn = burn
        if (bool(get(e, 'free'))) result.free = true
      }
      if (present(e, 'shooter')) result.shooter = text(get(e, 'shooter'), 128)
      if (present(e, 'stuck')) result.stuck = vec(get(e, 'stuck'))
      if (present(e, 'origin')) result.origin = vec(get(e, 'origin'))
      if (present(e, 'xp')) result.xp = integer(get(e, 'xp'), 0, MAX)
      return result
    })
    out.things = {
      entities,
      chests: dictionary(get(t, 'chests'), (v) => stacks(v, 27)),
      kilns: dictionary(get(t, 'kilns'), kiln),
    }
  }
  if (present(o, 'creatures')) {
    const c = obj(get(o, 'creatures'))
    const ids = new Set<number>()
    let nextId = integer(get(c, 'nextId'), 1, MAX, 1)
    if (nextId >= HORSE_IDS) nextId = 1
    const creatures = list(get(c, 'creatures'), 4096).map((v) => {
      const s = obj(v),
        kind = get(s, 'kind')
      if (typeof kind !== 'string' || !isLiveCreature(kind)) throw Error('Invalid creature')
      const id = get(s, 'id')
      if (typeof id !== 'number' || !Number.isInteger(id) || id < 1 || id >= MAX || ids.has(id))
        throw Error('Invalid creature ID')
      ids.add(id)
      if (id < HORSE_IDS) nextId = Math.max(nextId, id + 1)
      const coat = text(get(s, 'coat'), 64),
        coats = CREATURE_SPECS[kind].coats
      const a: NonNullable<Common['creatures']>['creatures'][number] = {
        id,
        kind,
        coat: coats.includes(coat) ? coat : coats[0],
        baby: bool(get(s, 'baby')),
        babyTicks: integer(get(s, 'babyTicks'), 0, MAX),
        tame: bool(get(s, 'tame')),
        sitting: bool(get(s, 'sitting')),
        sheared: bool(get(s, 'sheared')),
        x: num(get(s, 'x'), -COORD, COORD),
        y: num(get(s, 'y'), -128, 512),
        z: num(get(s, 'z'), -COORD, COORD),
        yaw: num(get(s, 'yaw'), -MAX, MAX),
        hp: num(get(s, 'hp'), 0, MAX),
        breedCd: num(get(s, 'breedCd'), 0, MAX),
        eggTimer: num(get(s, 'eggTimer'), 0, MAX),
      }
      if (kind === 'horse' && present(s, 'horse')) {
        // Out of range values are put back inside, so a horse is never lost to a bad number.
        const h = obj(get(s, 'horse'))
        a.horse = {
          spd: integer(get(h, 'spd'), SPEED[0], SPEED[1], SPEED[0]),
          jmp: integer(get(h, 'jmp'), JUMP[0], JUMP[1], JUMP[0]),
          max: integer(get(h, 'max'), HEALTH[0], HEALTH[1], HEALTH[0]),
          temper: integer(get(h, 'temper'), 0, TAME_AT),
          saddle: bool(get(h, 'saddle')),
          stay: integer(get(h, 'stay'), 0, STAY),
        }
      }
      // A passenger that is not right is no error: the cart is simply empty.
      const rider = get(s, 'rider')
      if (kind === 'cart' && typeof rider === 'number' && Number.isInteger(rider) && rider > 0 && rider < MAX && rider !== id) a.rider = rider
      if (kind === 'chest_cart') a.slots = stacks(get(s, 'slots'), 27)
      if (present(s, 'home')) a.home = vec(get(s, 'home'))
      if (present(s, 'door')) a.door = vec(get(s, 'door'))
      if (present(s, 'doorway')) a.doorway = vec(get(s, 'doorway'))
      if (present(s, 'villageKey')) a.villageKey = text(get(s, 'villageKey'), 80)
      if (present(s, 'villageCenter')) {
        const p = obj(get(s, 'villageCenter'))
        a.villageCenter = { x: num(get(p, 'x'), -COORD, COORD), z: num(get(p, 'z'), -COORD, COORD) }
      }
      if (present(s, 'swapDay')) a.swapDay = integer(get(s, 'swapDay'), 0, MAX)
      if (present(s, 'swapUses')) a.swapUses = list(get(s, 'swapUses'), 100).map((x) => integer(x, 0, MAX))
      return a
    })
    out.creatures = { v: 1, nextId, creatures }
    if (present(c, 'populatedVillages'))
      out.creatures.populatedVillages = list(get(c, 'populatedVillages'), 4096).map((x) => text(x, 80))
  }
  return out
}
