import { toggleDoor } from '../building'
import { B, BLOCKS, SOLID, TALL, isDoor } from '../core/blocks'
import { index, type Vec3 } from '../core/chunk'
import { COLOURS } from '../core/families'
import { breedXp, creatureXp } from '../core/experience'
import { isVillagerTrade, swapUses, type SwapView, type VillagerTrade } from '../core/swaps'
import { MAX_VILLAGERS_PER_VILLAGE, type VillagePlan } from '../core/village'
import { hash, random } from '../core/noise'
import { airBelow, blocked, body, ladderHatch, physicsTick, type Body } from '../core/physics'
import { raycast } from '../core/ray'
import { boxes, hitBoxes } from '../core/shapes'
import { trample } from '../core/simulation'
import { onHay } from '../core/vitals'
import { precipitationAt } from '../core/weather'
import { confine, inside } from '../core/wall'
import type { World } from '../core/world'
import { findPath, findStepY, isCellSafe, type PathOptions } from './path'
import {
  CREATURE_SPECS,
  isLiveCreature,
  pickCoat,
  pickDarkKind,
  pickDayKind,
  type CreatureSpec,
  type LiveCreature,
} from './spec'
import type { CreatureHooks, CreatureView, PlayerInfo } from './types'
import type { Mount } from '../game'
import { facing, glide } from '../ride'
import { bump, roll } from '../cart'
import { ITEMS, slots, type Stack } from '../core/items'
import { FEED, GOLDEN_FOOD, HORSE_IDS, TAME_AT, foalOf, rollHorse, type SavedHorse } from '../horse'

export type { CreatureHooks, CreatureView, PlayerInfo } from './types'
export { CREATURE_SPECS, DAY_KINDS, DARK_KINDS, LIVE_KINDS } from './spec'
export type { CreatureSpec, LiveCreature } from './spec'

const DT = 1 / 20
const BABY_GROW_TICKS = 6000 // 5 minutes at 20 Hz
const PANIC_TICKS = 100 // 5 seconds
const INVULN_TICKS = 10 // 0.5 seconds
const DEATH_TICKS = 20 // 1 second tip-over
const FUSE_TICKS = 30 // 1.5 seconds
const BOW_TICKS = 40 // 2 seconds
const MAX_PASSIVE_NEAR = 12
const MAX_BREED_PASSIVE = 24
const MAX_TOTAL_PASSIVE = 48
/** Horses are rare: a roll every five seconds of daylight, at most two near a player. */
const HORSE_CHANCE = 0.02
const HORSE_NEAR = 2
const HORSE_ALL = 8
const PI = Math.PI
const TWO_PI = PI * 2

export interface SavedCreature {
  id: number
  kind: LiveCreature
  coat: string
  baby: boolean
  babyTicks: number
  tame: boolean
  sitting: boolean
  sheared: boolean
  x: number
  y: number
  z: number
  yaw: number
  hp: number
  breedCd: number
  eggTimer: number
  home?: Vec3
  door?: Vec3
  doorway?: Vec3
  villageKey?: string
  villageCenter?: { x: number; z: number }
  swapDay?: number
  swapUses?: number[]
  horse?: SavedHorse
  /** Cart: id of the animal that sits in it. */
  rider?: number
  /** Chest cart: its 27 places. */
  slots?: Stack[]
}

export interface SavedCreatures {
  v: 1
  nextId: number
  creatures: SavedCreature[]
  populatedVillages?: string[]
}

interface Entity {
  id: number
  kind: LiveCreature
  spec: CreatureSpec
  coat: string
  body: Body
  vel: Vec3
  yaw: number
  headYaw: number
  headPitch: number
  walk: number
  speed: number
  hp: number
  maxHp: number
  baby: boolean
  babyTicks: number
  tame: boolean
  sitting: boolean
  userSitting: boolean
  sheared: boolean
  hurtTicks: number
  invulnTicks: number
  playerHitTicks: number
  dying: boolean
  deathTicks: number
  fireTicks: number
  breath: number
  loaded: boolean
  burned: boolean
  fuseTicks: number
  fuseLit: boolean
  pose: number
  sky: number
  block: number
  // AI state
  panicTicks: number
  panicFrom: Vec3
  loveTicks: number
  breedCd: number
  eggTimer: number
  wanderTimer: number
  goal: Vec3 | null
  path: Vec3[]
  pathIdx: number
  attackCd: number
  bowTicks: number
  aggroTicks: number
  grazeTicks: number
  rootTicks: number
  bathTicks: number
  bathCd: number
  ramState: 'idle' | 'windup' | 'charge'
  ramTicks: number
  ramCd: number
  ramDir: Vec3
  sitFurnitureTicks: number
  voiceTimer: number
  lookYawTarget: number
  lookPitchTarget: number
  home?: Vec3
  door?: Vec3
  villageKey?: string
  villageCenter?: { x: number; z: number }
  /** Where a villager is walking to. */
  dest?: Vec3
  /** The door a villager went through and still has to shut. */
  doorway?: Vec3
  /** Ticks a villager stands still for a swap. */
  busy?: number
  /** Ticks a villager still waits for a player who came close. */
  patience?: number
  swapDay: number
  swapUses: number[]
  horse?: Required<SavedHorse>
  /** Cart: the animal that sits in it. Animal: the cart it sits in. Its mind rests meanwhile. */
  passenger?: number
  seat?: number
  /** Chest cart: its 27 places; the host owns them, an open window holds this same array. */
  slots?: Stack[]
}

/** 27 clean places from whatever was saved: an unknown item is nothing, a count is held to the stack size. */
function cleanSlots(v: unknown): Stack[] {
  const a = Array.isArray(v) ? v : []
  return slots(27).map((out, i) => {
    const s = a[i]
    const id = s && typeof s === 'object' ? (s as Stack).id : 0
    const item = typeof id === 'number' && Number.isInteger(id) && id ? ITEMS[id] : undefined
    if (!item) return out
    const n = Math.floor((s as Stack).count), w = Math.floor((s as Stack).wear)
    return n >= 1 ? { id, count: Math.min(n, item.stack), wear: w >= 0 ? w : 0 } : out
  })
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

function wrapAngle(a: number): number {
  while (a > PI) a -= TWO_PI
  while (a < -PI) a += TWO_PI
  return a
}

function turnToward(current: number, target: number, maxStep: number): number {
  const diff = wrapAngle(target - current)
  if (Math.abs(diff) <= maxStep) return wrapAngle(target)
  return wrapAngle(current + Math.sign(diff) * maxStep)
}

function yawTo(dx: number, dz: number): number {
  // World forward is (sin(yaw), 0, -cos(yaw)), matching game.ts direction()
  return Math.atan2(dx, -dz)
}

function distXZ(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.z - b.z)
}

function computeDaylight(day: number): number {
  return clamp(0.45 + Math.sin(day * TWO_PI) * 2.7, 0, 1)
}

function readLight(world: World, x: number, y: number, z: number): { sky: number; block: number } {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const iz = Math.floor(z)
  if (iy >= 128) return { sky: 15, block: 0 }
  if (iy < 0) return { sky: 0, block: 0 }
  const c = world.chunkAt(ix, iz)
  if (!c) return { sky: 15, block: 0 }
  const i = index(ix, iy, iz)
  return { sky: c.sky[i], block: c.light[i] }
}

function hasLineOfSight(world: World, a: Vec3, b: Vec3): boolean {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const dz = b.z - a.z
  const dist = Math.hypot(dx, dy, dz)
  if (dist < 1e-4) return true
  return raycast(world, a, { x: dx, y: dy, z: dz }, dist, false, true) === null
}

function pushOutOfSolid(world: World, b: Body): void {
  const r = b.width * 0.5
  const minX = Math.floor(b.x - r), maxX = Math.floor(b.x + r)
  const minY = Math.floor(b.y) - 1, maxY = Math.floor(b.y + b.height - 1e-4)
  const minZ = Math.floor(b.z - r), maxZ = Math.floor(b.z + r)
  for (let x = minX; x <= maxX; x++) {
    for (let z = minZ; z <= maxZ; z++) {
      if (!world.loaded(x, z)) continue
      for (let y = minY; y <= maxY; y++) {
        const id = world.get(x, y, z)
        if (!SOLID[id] || y < minY + 1 && !TALL[id] || ladderHatch(world,id,x,y,z)) continue
        const parts = hitBoxes(id, world.meta(x, y, z))
        for (let j = 0; j < parts.length; j += 6) {
          const x0 = x + parts[j] / 16, y0 = y + parts[j + 1] / 16, z0 = z + parts[j + 2] / 16
          const x1 = x + parts[j + 3] / 16, y1 = y + parts[j + 4] / 16, z1 = z + parts[j + 5] / 16
          if (b.x + r <= x0 + 1e-4 || b.x - r >= x1 - 1e-4 ||
              b.y + b.height <= y0 + 1e-4 || b.y >= y1 - 1e-4 ||
              b.z + r <= z0 + 1e-4 || b.z - r >= z1 - 1e-4) continue
          const pushL = (b.x + r) - x0
          const pushR = x1 - (b.x - r)
          const pushB = (b.z + r) - z0
          const pushF = z1 - (b.z - r)
          const best = Math.min(pushL, pushR, pushB, pushF)
          if (best === pushL) b.x = x0 - r - 1e-3
          else if (best === pushR) b.x = x1 + r + 1e-3
          else if (best === pushB) b.z = z0 - r - 1e-3
          else b.z = z1 + r + 1e-3
        }
      }
    }
  }
  if (world.wall) confine(world.wall,b,r)
}

/** The nearest of these boxes along a ray; the host and the friend (from its scene) run the same test. */
export function aimAt(
  list: Iterable<{ id: number; x: number; y: number; z: number; width: number; height: number }>,
  origin: Vec3, dir: Vec3, reach: number,
): { id: number; distance: number } | null {
  const len = Math.hypot(dir.x, dir.y, dir.z)
  if (!len || !Number.isFinite(len + reach) || reach <= 0) return null
  const nd = { x: dir.x / len, y: dir.y / len, z: dir.z / len }
  let bestId = -1
  let bestDist = Infinity
  for (const e of list) {
    const pad = 0.08
    const r = e.width * 0.5 + pad
    const d = rayBox(origin, nd, { x: e.x - r, y: e.y, z: e.z - r }, { x: e.x + r, y: e.y + e.height + pad, z: e.z + r }, reach)
    if (d !== null && d < bestDist) {
      bestDist = d
      bestId = e.id
    }
  }
  return bestId >= 0 ? { id: bestId, distance: bestDist } : null
}

function rayBox(origin: Vec3, dir: Vec3, min: Vec3, max: Vec3, reach: number): number | null {
  let near = -Infinity
  let far = Infinity
  const ox = [origin.x, origin.y, origin.z]
  const dx = [dir.x, dir.y, dir.z]
  const lo = [min.x, min.y, min.z]
  const hi = [max.x, max.y, max.z]
  for (let a = 0; a < 3; a++) {
    if (Math.abs(dx[a]) < 1e-8) {
      if (ox[a] < lo[a] || ox[a] > hi[a]) return null
      continue
    }
    const inv = 1 / dx[a]
    let t0 = (lo[a] - ox[a]) * inv
    let t1 = (hi[a] - ox[a]) * inv
    if (t0 > t1) {
      const tmp = t0
      t0 = t1
      t1 = tmp
    }
    if (t0 > near) near = t0
    if (t1 < far) far = t1
    if (near > far) return null
  }
  if (far < 0) return null
  const hit = near >= 0 ? near : far
  return hit <= reach ? hit : null
}

function pathOptsFor(e: Entity): PathOptions {
  return {
    height: e.body.height,
    stepUp: e.spec.stepHeight,
    maxDrop: 3,
    allowWater: e.spec.swimsByChoice,
    climbs: e.spec.climbs,
    doors: e.kind === 'villager',
    maxNodes: 200,
  }
}

function setDoorOpen(world: World, door: Vec3, open: boolean): boolean {
  const x = Math.floor(door.x)
  const y = Math.floor(door.y)
  const z = Math.floor(door.z)
  const id = world.get(x, y, z)
  if (!world.loaded(x,z) || !isDoor(id)) return !open
  const m=world.meta(x,y,z)
  return !!(m&8)===open || toggleDoor(world,{x,y,z},id,m)
}

/** Ground to stand on near y in this column, or null. */
function footing(world: World, x: number, y: number, z: number, reach: number): Vec3 | null {
  const cx = Math.floor(x)
  const cy = Math.floor(y + 0.05)
  const cz = Math.floor(z)
  for (let d = 0; d <= reach; d++) {
    for (const ty of d ? [cy + d, cy - d] : [cy]) {
      if (isCellSafe(world, cx, ty, cz, 2, false)) return { x: cx + 0.5, y: ty, z: cz + 0.5 }
    }
  }
  return null
}

const ROOF = Uint8Array.from(BLOCKS, (b) => +(b.solid && !b.key.includes('leaves')))

function underRoof(world: World, at: Vec3): boolean {
  const x = Math.floor(at.x)
  const y = Math.floor(at.y + 0.05)
  const z = Math.floor(at.z)
  for (let up = 2; up < 8; up++) {
    if (ROOF[world.get(x, y + up, z)]) return true
  }
  return false
}

/** The spot outside a house door, one step away from it. */
function doorstep(home: Vec3, door: Vec3): Vec3 {
  return { x: 2 * door.x + 1 - home.x, y: home.y, z: 2 * door.z + 1 - home.z }
}

export class Creatures {
  /** What the rest uses. Horses draw from their own, so they never change what other animals do. */
  private rng: () => number
  private readonly horseRng: () => number
  private readonly entities: Entity[] = []
  someBody(test:(b:Body)=>boolean, mountsOnly=false) {
    return this.entities.some(e=>!e.dying && (!mountsOnly || e.kind==='horse' || e.spec.role==='object') && test(e.body))
  }
  private readonly byId = new Map<number, Entity>()
  private readonly populatedVillages = new Set<string>()
  private readonly villages = new Map<string, VillagePlan>()
  private currentDayNum = 0
  private nextId = 1
  private horseId = HORSE_IDS
  private ticks = 0
  private playerMotion = new Map<string,{pos:Vec3; still:number}>()
  private currentTarget?: string
  private playerStillTicks = 0
  private lastPlayerAttackerId = 0
  private lastPlayerTargetId = 0

  constructor(
    private readonly seed: number,
    private readonly hooks: CreatureHooks,
    private readonly limit: number,
    saved?: unknown,
  ) {
    this.rng = random(seed ^ 0x4b1d9e3)
    this.horseRng = random(seed ^ 0x6a3f21d)
    if (saved) this.restore(saved)
  }

  reserveId(id: number) {
    if (id >= HORSE_IDS) this.horseId = Math.max(this.horseId, id + 1)
    else this.nextId = Math.max(this.nextId, id + 1)
  }

  private createEntity(kind: LiveCreature, pos: Vec3, opts?: Parameters<Creatures['build']>[2]): Entity {
    if (kind !== 'horse' || this.rng === this.horseRng) return this.build(kind, pos, opts)
    const keep = this.rng
    this.rng = this.horseRng
    try { return this.build(kind, pos, opts) } finally { this.rng = keep }
  }

  private build(
    kind: LiveCreature,
    pos: Vec3,
    opts?: {
      id?: number
      coat?: string
      baby?: boolean
      babyTicks?: number
      tame?: boolean
      sitting?: boolean
      sheared?: boolean
      yaw?: number
      hp?: number
      breedCd?: number
      eggTimer?: number
      home?: Vec3
      door?: Vec3
      doorway?: Vec3
      villageKey?: string
      villageCenter?: { x: number; z: number }
      swapDay?: number
      swapUses?: number[]
      horse?: Partial<SavedHorse>
      slots?: unknown
    },
  ): Entity {
    const spec = CREATURE_SPECS[kind]
    // Horses count from their own number, so the ids of the other animals stay what they would be without them.
    const id = opts?.id ?? (kind === 'horse' ? this.horseId++ : this.nextId++)
    if (opts?.id !== undefined) this.reserveId(id)
    const baby = opts?.baby ?? false
    const scale = baby ? spec.babyScale : 1
    const tame = opts?.tame ?? false
    const horse = kind === 'horse' ? rollHorse(this.rng, opts?.horse) : undefined
    if (horse && tame && horse.temper < TAME_AT) horse.temper = TAME_AT
    const maxHp = horse ? horse.max : tame && spec.tameHp ? spec.tameHp : spec.hp
    const b = body({ x: pos.x, y: pos.y, z: pos.z }, spec.width * scale, spec.height * scale)
    const coat = opts?.coat && spec.coats.includes(opts.coat) ? opts.coat : pickCoat(kind, this.rng)
    const e: Entity = {
      id,
      kind,
      spec,
      coat,
      body: b,
      vel: { x: 0, y: 0, z: 0 },
      yaw: opts?.yaw ?? (this.rng() * TWO_PI - PI),
      headYaw: 0,
      headPitch: 0,
      walk: 0,
      speed: 0,
      hp: opts?.hp !== undefined ? clamp(horse ? Math.round(opts.hp) : opts.hp, 1, maxHp) : maxHp,
      maxHp,
      baby,
      babyTicks: baby ? (opts?.babyTicks ?? BABY_GROW_TICKS) : 0,
      tame,
      sitting: opts?.sitting ?? false,
      userSitting: tame && (opts?.sitting ?? false),
      sheared: opts?.sheared ?? false,
      hurtTicks: 0,
      invulnTicks: 0,
      playerHitTicks: 0,
      dying: false,
      deathTicks: 0,
      fireTicks: 0,
      breath: 300,
      loaded: true,
      burned: false,
      fuseTicks: 0,
      fuseLit: false,
      pose: 0,
      sky: 15,
      block: 0,
      panicTicks: 0,
      panicFrom: { x: pos.x, y: pos.y, z: pos.z },
      loveTicks: 0,
      breedCd: opts?.breedCd ?? 0,
      eggTimer: opts?.eggTimer ?? (6000 + Math.floor(this.rng() * 6000)),
      wanderTimer: 20 + Math.floor(this.rng() * 80),
      goal: null,
      path: [],
      pathIdx: 0,
      attackCd: 0,
      bowTicks: 0,
      aggroTicks: 0,
      grazeTicks: 0,
      rootTicks: 0,
      bathTicks: 0,
      bathCd: 0,
      ramState: 'idle',
      ramTicks: 0,
      ramCd: 100 + Math.floor(this.rng() * 140),
      ramDir: { x: 0, y: 0, z: -1 },
      sitFurnitureTicks: 0,
      voiceTimer: 120 + Math.floor(this.rng() * 360),
      lookYawTarget: 0,
      lookPitchTarget: 0,
      home: opts?.home ? { ...opts.home } : undefined,
      door: opts?.door ? { ...opts.door } : undefined,
      doorway: opts?.doorway ? { ...opts.doorway } : undefined,
      villageKey: opts?.villageKey,
      villageCenter: opts?.villageCenter ? { ...opts.villageCenter } : undefined,
      swapDay: opts?.swapDay ?? 0,
      swapUses: swapUses(opts?.swapUses),
      horse,
    }
    if (kind === 'chest_cart') e.slots = cleanSlots(opts?.slots)
    this.entities.push(e)
    this.byId.set(e.id, e)
    return e
  }

  /** Nobody waits where the player comes back. */
  clear(at: Vec3, radius: number): void {
    for (const e of [...this.entities]) {
      if (e.spec.role === 'hostile' && Math.hypot(e.body.x - at.x, e.body.y - at.y, e.body.z - at.z) < radius) this.removeEntity(e)
    }
  }

  countNear(kind: LiveCreature, at: Vec3, radius: number): number {
    const r2 = radius * radius
    let n = 0
    for (const e of this.entities) {
      if (e.dying || e.kind !== kind) continue
      const dx = e.body.x - at.x
      const dy = e.body.y - at.y
      const dz = e.body.z - at.z
      if (dx * dx + dy * dy + dz * dz <= r2) n++
    }
    return n
  }

  spawnAt(world: World, kind: LiveCreature, at: Vec3, coat?: string): boolean {
    if (!isLiveCreature(kind) || world.wall && !inside(world.wall,Math.floor(at.x/16),Math.floor(at.z/16))) return false
    const e = this.createEntity(kind, at, { coat })
    pushOutOfSolid(world, e.body)
    const lit = readLight(world, e.body.x, e.body.y + 0.5, e.body.z)
    e.sky = lit.sky
    e.block = lit.block
    return true
  }

  private removeEntity(e: Entity): void {
    if (e.passenger) this.letOut(e)
    if (e.seat) { const c = this.byId.get(e.seat); if (c?.passenger === e.id) c.passenger = undefined }
    this.byId.delete(e.id)
    const idx = this.entities.indexOf(e)
    if (idx >= 0) this.entities.splice(idx, 1)
    if (this.lastPlayerAttackerId === e.id) this.lastPlayerAttackerId = 0
    if (this.lastPlayerTargetId === e.id) this.lastPlayerTargetId = 0
  }

  private restore(raw: unknown): void {
    if (!raw || typeof raw !== 'object') return
    const data = raw as Partial<SavedCreatures>
    if (!Array.isArray(data.creatures)) return
    if (typeof data.nextId === 'number' && Number.isFinite(data.nextId) && data.nextId > 0) {
      if (data.nextId < HORSE_IDS) this.nextId = Math.floor(data.nextId)
    }
    if (Array.isArray(data.populatedVillages)) {
      for (const k of data.populatedVillages) if (typeof k === 'string') this.populatedVillages.add(k)
    }
    for (const item of data.creatures) {
      if (!item || typeof item !== 'object' || !isLiveCreature(item.kind)) continue
      if (!Number.isFinite(item.x) || !Number.isFinite(item.y) || !Number.isFinite(item.z)) continue
      this.createEntity(item.kind, { x: item.x, y: item.y, z: item.z }, {
        id: typeof item.id === 'number' ? item.id : undefined,
        coat: typeof item.coat === 'string' ? item.coat : undefined,
        baby: Boolean(item.baby),
        babyTicks: typeof item.babyTicks === 'number' ? Math.max(0, item.babyTicks) : undefined,
        tame: Boolean(item.tame),
        sitting: Boolean(item.sitting),
        sheared: Boolean(item.sheared),
        yaw: typeof item.yaw === 'number' ? item.yaw : undefined,
        hp: typeof item.hp === 'number' ? item.hp : undefined,
        breedCd: typeof item.breedCd === 'number' ? Math.max(0, item.breedCd) : undefined,
        eggTimer: typeof item.eggTimer === 'number' ? Math.max(0, item.eggTimer) : undefined,
        home: item.home,
        door: item.door,
        doorway:
          item.doorway &&
          Number.isFinite(item.doorway.x) &&
          Number.isFinite(item.doorway.y) &&
          Number.isFinite(item.doorway.z)
            ? item.doorway
            : undefined,
        villageKey: typeof item.villageKey === 'string' ? item.villageKey : undefined,
        villageCenter: item.villageCenter,
        swapDay: typeof item.swapDay === 'number' ? item.swapDay : undefined,
        swapUses: Array.isArray(item.swapUses) ? item.swapUses : undefined,
        horse: item.horse && typeof item.horse === 'object' ? item.horse : undefined,
        slots: item.slots,
      })
    }
    // A cart keeps its animal only when both are still there.
    for (const item of data.creatures) {
      const c = item && typeof item.id === 'number' ? this.byId.get(item.id) : undefined, a = typeof item?.rider === 'number' ? this.byId.get(item.rider) : undefined
      if (c && c.kind === 'cart' && a && a !== c && this.seatable(a)) { c.passenger = a.id; a.seat = c.id }
    }
  }

  private record(e: Entity): SavedCreature {
    return {
      id: e.id,
      kind: e.kind,
      coat: e.coat,
      baby: e.baby,
      babyTicks: e.babyTicks,
      tame: e.tame,
      sitting: e.sitting,
      sheared: e.sheared,
      x: e.body.x,
      y: e.body.y,
      z: e.body.z,
      yaw: e.yaw,
      hp: e.hp,
      breedCd: e.breedCd,
      eggTimer: e.eggTimer,
      ...(e.home ? { home: e.home } : {}),
      ...(e.door ? { door: e.door } : {}),
      ...(e.doorway ? { doorway: e.doorway } : {}),
      ...(e.villageKey ? { villageKey: e.villageKey } : {}),
      ...(e.villageCenter ? { villageCenter: e.villageCenter } : {}),
      ...(e.kind === 'villager' ? { swapDay: e.swapDay, swapUses: [...e.swapUses] } : {}),
      ...(e.horse ? { horse: { ...e.horse } } : {}),
      ...(e.passenger ? { rider: e.passenger } : {}),
      ...(e.slots ? { slots: e.slots.map((s) => ({ ...s })) } : {}),
    }
  }

  save(): SavedCreatures {
    return {
      v: 1,
      nextId: this.nextId,
      populatedVillages: [...this.populatedVillages],
      creatures: this.entities.filter((e) => !e.dying).map((e) => this.record(e)),
    }
  }

  /** A chest cart that is there: its places (the same array an open window holds) and where it stands. */
  chestOf(id: number) {
    const e = this.byId.get(id)
    return e?.slots && !e.dying ? { slots: e.slots, x: e.body.x, y: e.body.y, z: e.body.z } : undefined
  }
  isChest(id: number): boolean { return !!this.chestOf(id) }

  /** Somebody may sit on this: where it is, without taking it. */
  peek(id: number): Mount | null {
    const e = this.byId.get(id)
    if (!e || e.dying || !(e.spec.role === 'object' || e.horse && !e.baby)) return null
    const h = e.horse
    return { id, kind: e.kind, coat: e.coat, x: e.body.x, y: e.body.y, z: e.body.z, yaw: e.yaw, hp: e.hp,
      ...h && { horse: { spd: h.spd, jmp: h.jmp, max: h.max, temper: h.temper, tame: e.tame, saddle: h.saddle } } }
  }
  /** A rider takes the mount out of the list, so nobody else can. */
  take(id: number): boolean {
    const e = this.byId.get(id)
    if (!e || e.dying || !(e.spec.role === 'object' || e.horse && !e.baby)) return false
    // Using a cart that carries an animal lets the animal out and does not sit the rider down.
    if (e.passenger) { this.letOut(e); return false }
    this.removeEntity(e)
    return true
  }
  /** Put a mount back where its rider left it. An id still in use gets a new one: nothing is lost. */
  moor(s: SavedCreature): boolean {
    if (!isLiveCreature(s.kind)) return false
    const e = this.createEntity(s.kind, s, { id: s.id > 0 && !this.byId.has(s.id) ? s.id : undefined, coat: s.coat, yaw: s.yaw, hp: s.hp,
      tame: s.tame, horse: s.horse, slots: s.slots })
    e.loaded = true
    // A horse that died under its rider dies where it stands, and drops what it wore.
    if (e.horse && !(s.hp > 0)) this.die(e)
    return true
  }

  private ground?: World

  view(): CreatureView[] {
    return this.entities.filter((e) => e.loaded).map((e) => ({
      id: e.id,
      kind: e.kind,
      coat: e.coat,
      baby: e.baby,
      tame: e.tame,
      sitting: e.sitting,
      sheared: e.sheared,
      x: e.body.x,
      y: e.body.y,
      z: e.body.z,
      yaw: e.yaw,
      headYaw: e.headYaw,
      headPitch: e.headPitch,
      walk: e.walk,
      speed: e.speed,
      hurt: e.hurtTicks / INVULN_TICKS,
      death: e.dying ? clamp(e.deathTicks / DEATH_TICKS, 0, 1) : 0,
      fuse: clamp(e.fuseTicks / FUSE_TICKS, 0, 1),
      pose: clamp(e.pose, 0, 1),
      sky: e.sky,
      block: e.block,
      above: this.ground ? airBelow(this.ground, e.body) : 0,
      ...(e.seat ? { seated: true } : {}),
      ...(e.horse ? { horse: { spd: e.horse.spd, jmp: e.horse.jmp, max: e.horse.max, temper: e.horse.temper, hp: Math.max(0, Math.round(e.hp)) },
        ...(e.horse.saddle ? { saddle: true } : {}) } : {}),
    }))
  }

  aim(origin: Vec3, dir: Vec3, reach: number): { id: number; distance: number } | null {
    return aimAt(this.entities.filter((e) => !e.dying).map((e) => ({ id: e.id, ...e.body })), origin, dir, reach)
  }

  hit(id: number, damage: number, from: Vec3, knock = 0.45, fromPlayer = true): boolean {
    const e = this.byId.get(id)
    if (!e || e.dying || e.invulnTicks > 0 || damage <= 0) return false
    return this.damageEntity(e, damage, from, knock, fromPlayer)
  }

  private damageEntity(
    e: Entity,
    damage: number,
    from: Vec3,
    knock: number,
    fromPlayer: boolean,
  ): boolean {
    if (e.dying || e.invulnTicks > 0) return false
    e.hp -= damage
    e.invulnTicks = INVULN_TICKS
    e.hurtTicks = INVULN_TICKS
    if (e.fireTicks > 0) e.burned = true

    // Knockback away from source
    const dx = e.body.x - from.x
    const dz = e.body.z - from.z
    const d = Math.hypot(dx, dz) || 1
    if (knock > 0) {
      // A boat only nudges: it is heavy and slides on water.
      const k = e.spec.role === 'object' ? knock * 0.15 : knock
      e.vel.x += (dx / d) * k
      e.vel.z += (dz / d) * k
      if (e.spec.role !== 'object') e.vel.y = Math.max(e.vel.y, 0.25)
    }

    if (e.spec.role === 'passive') {
      if (e.horse) e.horse.stay = 0
      if (!e.tame) e.panicTicks = PANIC_TICKS
      e.panicFrom = { x: from.x, y: from.y, z: from.z }
      e.grazeTicks = 0
      e.rootTicks = 0
      e.bathTicks = 0
      e.ramState = 'idle'
      if (!e.userSitting) e.sitting = false
    } else if (e.kind === 'cave_spider') {
      e.aggroTicks = 400
    }

    if (fromPlayer) {
      e.playerHitTicks = 120
      if (!e.tame) this.lastPlayerTargetId = e.id
    }

    this.hooks.sound(e.spec.role === 'object' ? 'hit' : e.kind, { x: e.body.x, y: e.body.y + e.body.height * 0.5, z: e.body.z }, 0.85)

    if (e.hp <= 0 && e.spec.role === 'object') {
      this.emitDrops(e)
      this.removeEntity(e)
      return true
    }
    if (e.hp <= 0) this.die(e)
    return true
  }

  private die(e: Entity) {
    e.hp = 0
    e.dying = true
    e.deathTicks = 0
    e.fuseLit = false
    e.fuseTicks = 0
    // Dying animals are omitted from saves even during the animation.
    if (e.horse?.saddle) {
      e.horse.saddle = false
      this.hooks.drop('saddle', 1, { x: e.body.x, y: e.body.y + 0.3, z: e.body.z })
    }
  }

  blast(at: Vec3, power: number): void {
    const radius = Math.max(1, power * 2)
    for (const e of [...this.entities]) {
      if (e.dying) continue
      const dx = e.body.x - at.x
      const dy = e.body.y + e.body.height * 0.5 - at.y
      const dz = e.body.z - at.z
      const dist = Math.hypot(dx, dy, dz)
      if (dist >= radius) continue
      const factor = 1 - dist / radius
      const dmg = Math.max(1, Math.round(factor * power * 5))
      const knock = factor * 0.85
      this.damageEntity(e, dmg, at, knock, false)
    }
  }

  use(id: number, item: string): { used: boolean; consume?: boolean; gives?: string; villager?: SwapView } {
    const e = this.byId.get(id)
    if (!e || e.dying) return { used: false }
    const pos = { x: e.body.x, y: e.body.y + e.body.height * 0.5, z: e.body.z }

    if (e.kind === 'villager') {
      const sv = this.swapView(e.id, this.currentDayNum)
      if (sv) {
        this.hooks.sound('villager', pos, 0.7)
        return { used: true, villager: sv }
      }
      return { used: false }
    }

    if (e.horse) return this.useHorse(e, item, pos)

    // Dye a sheep: it takes the colour, one dye is used
    if (e.kind === 'sheep' && item.endsWith('_dye')) {
      const colour = item.slice(0, -4)
      if (!(COLOURS as readonly string[]).includes(colour) || !e.spec.coats.includes(colour) || e.coat === colour) return { used: false }
      e.coat = colour
      this.hooks.sound('sheep', pos, 0.6)
      return { used: true, consume: true }
    }

    // Shear adult unsheared sheep
    if (item === 'shears' && e.spec.shearable && !e.baby && !e.sheared) {
      e.sheared = true
      const count = 1 + Math.floor(this.rng() * 3) // 1 to 3 wool
      this.hooks.drop(`${e.coat}_wool`, count, pos)
      this.hooks.sound('sheep', pos, 0.8)
      return { used: true }
    }

    // Milk adult cow or goat
    if (item === 'bucket' && e.spec.milkable && !e.baby) {
      this.hooks.sound(e.kind, pos, 0.7)
      return { used: true, consume: true, gives: 'milk_bucket' }
    }

    // Taming wild dog or cat
    if (!e.tame && e.spec.tameItems.length > 0 && e.spec.tameItems.includes(item)) {
      e.tame = true
      if (e.spec.tameHp) {
        e.maxHp = e.spec.tameHp
        e.hp = e.maxHp
      }
      e.panicTicks = 0
      this.hooks.love?.(pos)
      this.hooks.sound(e.kind, pos, 0.85)
      return { used: true, consume: true }
    }

    // Feeding favorite food (heal tame pet, speed baby growth, or enter love mode for breeding)
    if (e.spec.foods.includes(item)) {
      if (e.baby) {
        if (e.babyTicks <= 0) return { used: false }
        e.babyTicks = Math.max(0, e.babyTicks - 600)
        this.hooks.sound('eat', pos, 0.6)
        return { used: true, consume: true }
      }
      if (e.tame && e.hp < e.maxHp) {
        e.hp = Math.min(e.maxHp, e.hp + 4)
        this.hooks.sound('eat', pos, 0.6)
        return { used: true, consume: true }
      }
      if (e.breedCd <= 0 && e.loveTicks <= 0 && !this.atBreedLimit(e.body)) {
        e.loveTicks = 600
        this.hooks.love?.(pos)
        this.hooks.sound('eat', pos, 0.6)
        return { used: true, consume: true }
      }
      return { used: false }
    }

    // Sit or stand for tame dog and cat
    if (e.tame && (e.kind === 'dog' || e.kind === 'cat')) {
      e.sitting = !e.sitting
      e.userSitting = e.sitting
      e.sitFurnitureTicks = 0
      e.goal = null
      e.path = []
      this.hooks.sound(e.kind, pos, 0.6)
      return { used: true }
    }

    return { used: false }
  }

  /** Feeding and saddling a horse. An untamed one gets used to food, a tame one wears a saddle and breeds on golden food. */
  private useHorse(e: Entity, item: string, pos: Vec3): { used: boolean; consume?: boolean } {
    const h = e.horse!, food = Object.hasOwn(FEED, item)
    if (e.baby) {
      if (!food && !GOLDEN_FOOD.includes(item) || e.babyTicks <= 0) return { used: false }
      e.babyTicks = Math.max(0, e.babyTicks - 600)
      this.hooks.sound('eat', pos, 0.6)
      return { used: true, consume: true }
    }
    if (!e.tame) {
      if (!food) return { used: false }
      h.temper = Math.min(TAME_AT, h.temper + FEED[item])
      if (h.temper >= TAME_AT) { e.tame = true; e.panicTicks = 0; this.hooks.love?.(pos) }
      this.hooks.sound('eat', pos, 0.6)
      return { used: true, consume: true }
    }
    if (item === 'saddle') {
      if (h.saddle) return { used: false }
      h.saddle = true
      this.hooks.sound('eat', pos, 0.6)
      return { used: true, consume: true }
    }
    if (GOLDEN_FOOD.includes(item)) {
      if (e.breedCd > 0 || e.loveTicks > 0 || this.atBreedLimit(e.body)) return { used: false }
      e.loveTicks = 600
      this.hooks.love?.(pos)
      this.hooks.sound('eat', pos, 0.6)
      return { used: true, consume: true }
    }
    if (food && e.hp < e.maxHp) {
      e.hp = Math.min(e.maxHp, e.hp + 4)
      this.hooks.sound('eat', pos, 0.6)
      return { used: true, consume: true }
    }
    return { used: false }
  }

  /** Open grass: nothing taller than a few blocks within four, so no woods and no roofs. Returns the ground height. */
  private openGrass(world: World, wx: number, wz: number): number | null {
    if (!world.loaded(wx, wz)) return null
    const wy = world.height(wx, wz)
    if (wy < 2 || wy >= 120 || world.get(wx, wy - 1, wz) !== B.grass) return null
    for (let dx = -4; dx <= 4; dx += 2) for (let dz = -4; dz <= 4; dz += 2) {
      if (!world.loaded(wx + dx, wz + dz)) return null
      const h = world.height(wx + dx, wz + dz)
      if (Math.abs(h - wy) > 2) return null
      const top = BLOCKS[world.get(wx + dx, h - 1, wz + dz)].key
      if (top.includes('leaves') || top.includes('log') || top === 'water' || top === 'lava') return null
    }
    return wy
  }

  private placeHorse(world: World, wx: number, wy: number, wz: number): void {
    const horse = this.createEntity('horse', { x: wx + 0.5, y: wy, z: wz + 0.5 })
    if (world.wall) confine(world.wall, horse.body, horse.body.width / 2)
    const light = readLight(world, horse.body.x, horse.body.y, horse.body.z)
    horse.sky = light.sky
    horse.block = light.block
  }

  /** A few chunks of a new world start with a horse, as with the other animals, but far fewer. */
  private horseHerd(world: World, cx: number, cz: number, exclusions: Vec3[]): void {
    const h = hash(this.seed, cx, cz, 0x686f72)
    if (h % 100 >= 6) return
    const rng = random(h ^ 0x2f9be6cb)
    for (let attempt = 0; attempt < 6; attempt++) {
      const wx = cx * 16 + 2 + Math.floor(rng() * 12), wz = cz * 16 + 2 + Math.floor(rng() * 12)
      const wy = this.openGrass(world, wx, wz)
      if (wy === null || exclusions.some((p) => Math.hypot(wx + 0.5 - p.x, wz + 0.5 - p.z) < 20)) continue
      if (readLight(world, wx, wy, wz).sky < 9 || !isCellSafe(world, wx, wy, wz, 2, false)) continue
      this.placeHorse(world, wx, wy, wz)
      return
    }
  }

  /** Now and then, in daylight on open grass a little way off, a horse turns up. */
  private maybeHorse(world: World, player: PlayerInfo, players: PlayerInfo[], daylight: number): void {
    if (this.horseRng() >= HORSE_CHANCE) return
    let near = 0, all = 0
    for (const e of this.entities) {
      if (e.kind !== 'horse' || e.dying) continue
      all++
      if (distXZ(e.body, player.body) <= 96) near++
    }
    if (near >= HORSE_NEAR || all >= HORSE_ALL) return
    for (let attempt = 0; attempt < 3; attempt++) {
      const angle = this.horseRng() * TWO_PI, dist = 24 + this.horseRng() * 24
      const wx = Math.floor(player.body.x + Math.cos(angle) * dist), wz = Math.floor(player.body.z + Math.sin(angle) * dist)
      if (players.some((p) => Math.hypot(wx + 0.5 - p.body.x, wz + 0.5 - p.body.z) < 20)) continue
      const wy = this.openGrass(world, wx, wz)
      if (wy === null) continue
      const light = readLight(world, wx, wy, wz)
      if (Math.max(light.sky * daylight, light.block) < 9 || !isCellSafe(world, wx, wy, wz, 2, false)) continue
      this.placeHorse(world, wx, wy, wz)
      return
    }
  }

  herd(world: World, cx: number, cz: number, exclusions:Vec3[] = []): void {
    this.horseHerd(world, cx, cz, exclusions)
    const center = { x: cx * 16 + 8, y: 64, z: cz * 16 + 8 }
    let localPassive = 0
    for (const e of this.entities) {
      if (e.spec.role === 'passive' && e.kind !== 'villager' && e.kind !== 'horse' && distXZ(e.body, center) <= 96) localPassive++
    }
    const totalPassive = this.entities.filter(e => e.spec.role === 'passive' && e.kind !== 'villager' && e.kind !== 'horse' && !e.dying).length
    if (localPassive >= MAX_PASSIVE_NEAR || (exclusions.length > 0 && totalPassive >= MAX_PASSIVE_NEAR)) return

    const chunkHash = hash(this.seed, cx, cz, 0x51a7)
    // Always try when localPassive is 0 so the first grass chunk near spawn gets life;
    // otherwise ~30% of grass chunks get a herd.
    if (localPassive > 0 && chunkHash % 100 >= 30) return

    const rng = random(chunkHash ^ 0x9e3779b9)
    // Try up to 6 anchor points inside the chunk
    let anchor: Vec3 | null = null
    for (let attempt = 0; attempt < 6; attempt++) {
      const wx = cx * 16 + 2 + Math.floor(rng() * 12)
      const wz = cz * 16 + 2 + Math.floor(rng() * 12)
      const wy = world.height(wx, wz)
      if (wy < 2 || wy >= 125) continue
      if (world.get(wx, wy - 1, wz) !== B.grass) continue
      const light = readLight(world, wx, wy, wz)
      if (Math.max(light.sky, light.block) < 9) continue
      if (SOLID[world.get(wx, wy, wz)] || SOLID[world.get(wx, wy + 1, wz)]) continue
      anchor = { x: wx + 0.5, y: wy, z: wz + 0.5 }
      break
    }
    if (!anchor) return

    const kind = pickDayKind(rng)
    const spec = CREATURE_SPECS[kind]
    const desired = spec.herdMin + Math.floor(rng() * (spec.herdMax - spec.herdMin + 1))
    const count = Math.min(desired, MAX_PASSIVE_NEAR - localPassive, exclusions.length ? MAX_PASSIVE_NEAR - totalPassive : desired)
    const sharedCoat = kind === 'sheep' && rng() < 0.7 ? pickCoat(kind, rng) : undefined

    for (let i = 0; i < count; i++) {
      for (let t = 0; t < 6; t++) {
        const ox = i === 0 && t === 0 ? 0 : Math.floor((rng() - 0.5) * 6)
        const oz = i === 0 && t === 0 ? 0 : Math.floor((rng() - 0.5) * 6)
        const wx = Math.floor(anchor.x) + ox
        const wz = Math.floor(anchor.z) + oz
        if (!world.loaded(wx, wz) || exclusions.some(p => Math.hypot(wx+.5-p.x,wz+.5-p.z)<20)) continue
        const wy = world.height(wx, wz)
        if (wy < 2 || wy >= 125) continue
        const floor = world.get(wx, wy - 1, wz)
        if (floor !== B.grass && floor !== B.dirt) continue
        if (!isCellSafe(world, wx, wy, wz, Math.ceil(spec.height), spec.swimsByChoice)) continue
        const coat = sharedCoat ?? pickCoat(kind, rng)
        const spawned = this.createEntity(kind, { x: wx + 0.5, y: wy, z: wz + 0.5 }, { coat })
        if (world.wall) confine(world.wall,spawned.body,spawned.body.width/2)
        const light = readLight(world, spawned.body.x, spawned.body.y, spawned.body.z)
        spawned.sky = light.sky
        spawned.block = light.block
        break
      }
    }
  }

  tick(world: World, input: PlayerInfo | PlayerInfo[], day: number, raining = false, dayNum = 0): void {
    const players = Array.isArray(input) ? input : [input]
    if (!players.length) return
    this.ticks++
    this.ground = world
    this.currentDayNum = dayNum
    const daylight = computeDaylight(day)

    for (let i=0;i<players.length;i++) {
      const p=players[i], key=p.id ?? String(i), old=this.playerMotion.get(key)
      const moved=old ? Math.hypot(p.body.x-old.pos.x,p.body.z-old.pos.z) : Infinity
      this.playerMotion.set(key,{pos:{x:p.body.x,y:p.body.y,z:p.body.z},still:moved<.06 && !p.safe ? (old?.still ?? 0)+1 : 0})
    }

    // Periodic spawn & despawn management
    if (this.ticks % 20 === 0) {
      for (const person of players) this.managePopulation(world, person, daylight, players)
    }

    // Collect reference lists once per tick for cheap capybara/cat/breeding/villager queries
    const capybaras: Entity[] = []
    const cats: Entity[] = []
    const lovers: Entity[] = []
    const shamblers: Entity[] = []
    const carts: Entity[] = []
    for (const e of this.entities) {
      if (e.dying) continue
      if (e.spec.role === 'object' && e.kind !== 'boat') carts.push(e)
      if (e.kind === 'capybara') capybaras.push(e)
      else if (e.kind === 'cat') cats.push(e)
      else if (e.kind === 'shambler') shamblers.push(e)
      if (e.loveTicks > 0 && !e.baby) lovers.push(e)
    }

    // Update each entity
    for (let i = this.entities.length - 1; i >= 0; i--) {
      const e = this.entities[i]
      if (e.spec.role === 'object') { if (e.kind === 'boat') this.tickObject(e, world); else this.tickCart(e, world, players); continue }
      if (e.seat) { this.tickSeated(e); continue }
      const living = players.filter(p => !p.safe)
      const candidates = living.length ? living : players
      const eye = {x:e.body.x,y:e.body.y+e.spec.eyeHeight,z:e.body.z}
      const visible = candidates.filter(p => hasLineOfSight(world, eye, p.eye))
      const target = (visible.length ? visible : candidates).reduce((a,b) => distXZ(e.body,a.body) <= distXZ(e.body,b.body) ? a : b)
      this.currentTarget = target.id
      this.playerStillTicks = this.playerMotion.get(target.id ?? String(players.indexOf(target)))?.still ?? 0
      const keep = this.rng
      if (e.kind === 'horse') this.rng = this.horseRng
      try { this.tickEntity(e, world, target, daylight, day, raining, capybaras, cats, lovers, shamblers) } finally { this.rng = keep }
    }
    if (carts.length) this.meetCarts(carts)
  }

  /** Two carts that overlap trade speed and never pass; the animal in a cart goes where the cart goes. */
  private meetCarts(carts: Entity[]): void {
    for (let i = 0; i < carts.length; i++) {
      const a = carts[i]
      if (!a.loaded || a.dying) continue
      for (let j = i + 1; j < carts.length; j++) {
        const b = carts[j]
        if (b.loaded && !b.dying && Math.abs(a.body.x - b.body.x) < 1 && Math.abs(a.body.z - b.body.z) < 1) bump(a.body, a.vel, b.body, b.vel)
      }
    }
    for (const c of carts) {
      const o = c.passenger ? this.byId.get(c.passenger) : undefined
      if (!o || o.dying) { if (c.passenger) this.letOut(c); continue }
      Object.assign(o.body, { x: c.body.x, y: c.body.y + 0.15, z: c.body.z })
      o.vel.x = o.vel.y = o.vel.z = 0
      o.yaw = c.yaw
      o.loaded = c.loaded
      o.sky = c.sky
      o.block = c.block
    }
  }

  private seatable(o: Entity): boolean {
    return !o.dying && !o.seat && !o.sitting && o.spec.role === 'passive' && o.kind !== 'villager' && o.kind !== 'horse'
  }

  /** The animal climbs out beside its cart, or on top of it when there is no room beside. */
  private letOut(c: Entity): void {
    const o = c.passenger ? this.byId.get(c.passenger) : undefined
    c.passenger = undefined
    if (!o) return
    o.seat = undefined
    const w = this.ground, r = (c.body.width + o.body.width) / 2 + 0.1
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      const at = body({ x: c.body.x + dx * r, y: c.body.y + 0.1, z: c.body.z + dz * r }, o.body.width, o.body.height)
      if (w && w.loaded(Math.floor(at.x), Math.floor(at.z)) && !blocked(w, at)) { Object.assign(o.body, { x: at.x, y: at.y, z: at.z }); return }
    }
    o.body.y = c.body.y + 0.75
  }

  /** An animal in a cart does not think; it only heals its knocks and goes down when it is killed. */
  private tickSeated(e: Entity): void {
    if (e.hurtTicks > 0) e.hurtTicks--
    if (e.invulnTicks > 0) e.invulnTicks--
    if (e.dying) {
      const c = this.byId.get(e.seat!)
      e.seat = undefined
      if (c) c.passenger = undefined
    }
  }

  populateVillage(world: World, v: VillagePlan): void {
    this.villages.set(v.key, v)
    if (this.populatedVillages.has(v.key)) return
    let existing = 0
    for (const e of this.entities) {
      if (!e.dying && e.kind === 'villager' && e.villageKey === v.key) existing++
    }
    const limit = Math.min(MAX_VILLAGERS_PER_VILLAGE, v.villagers.length)
    let allDone = true
    for (let i = 0; i < limit; i++) {
      const slotKey = `${v.key}#${i}`
      if (this.populatedVillages.has(slotKey)) continue
      const slot = v.villagers[i]
      if (
        this.entities.some(
          (e) =>
            !e.dying &&
            e.kind === 'villager' &&
            e.villageKey === v.key &&
            e.home &&
            Math.abs(e.home.x - slot.home.x) < 0.1 &&
            Math.abs(e.home.z - slot.home.z) < 0.1,
        )
      ) {
        this.populatedVillages.add(slotKey)
        continue
      }
      if (existing >= MAX_VILLAGERS_PER_VILLAGE) break
      const hx = Math.floor(slot.home.x)
      const hz = Math.floor(slot.home.z)
      if (!world.loaded(hx, hz)) {
        allDone = false
        continue
      }
      const e = this.createEntity('villager', slot.home, {
        coat: slot.trade,
        home: slot.home,
        door: slot.door,
        villageKey: v.key,
        villageCenter: { x: v.cx + 0.5, z: v.cz + 0.5 },
        swapDay: this.currentDayNum,
      })
      pushOutOfSolid(world, e.body)
      const lit = readLight(world, e.body.x, e.body.y + 0.5, e.body.z)
      e.sky = lit.sky
      e.block = lit.block
      this.populatedVillages.add(slotKey)
      existing++
    }
    if (allDone) {
      this.populatedVillages.add(v.key)
      for (let i = 0; i < limit; i++) this.populatedVillages.delete(`${v.key}#${i}`)
    }
  }

  swapView(id: number, dayNum: number): SwapView | null {
    const e = this.byId.get(id)
    if (!e || e.dying || !e.loaded || e.kind !== 'villager') return null
    if (dayNum > e.swapDay) {
      e.swapUses = swapUses()
      e.swapDay = dayNum
    }
    e.busy = 40
    const trade: VillagerTrade = isVillagerTrade(e.coat) ? e.coat : 'farmer'
    return { entityId: e.id, trade, uses: [...e.swapUses] }
  }

  recordSwap(id: number, offerIndex: number, dayNum: number): SwapView | null {
    const e = this.byId.get(id)
    if (!e || e.dying || e.kind !== 'villager' || offerIndex < 0 || offerIndex >= e.swapUses.length) return null
    if (dayNum > e.swapDay) {
      e.swapUses = swapUses()
      e.swapDay = dayNum
    }
    e.swapUses[offerIndex]++
    const trade: VillagerTrade = isVillagerTrade(e.coat) ? e.coat : 'farmer'
    return { entityId: e.id, trade, uses: [...e.swapUses] }
  }

  private atBreedLimit(at: Vec3): boolean {
    let near = 0
    let total = 0
    for (const e of this.entities) {
      if (e.dying || e.spec.role !== 'passive' || e.kind === 'villager') continue
      total++
      if (distXZ(e.body, at) <= 64) near++
    }
    return near >= MAX_BREED_PASSIVE || total >= MAX_TOTAL_PASSIVE
  }

  private managePopulation(world: World, player: PlayerInfo, daylight: number, players: PlayerInfo[]): void {
    let passiveNear = 0
    let hostileNear = 0
    for (let i = this.entities.length - 1; i >= 0; i--) {
      const e = this.entities[i]
      const d = Math.min(...players.map(p => distXZ(e.body, p.body)))
      if (e.spec.role === 'hostile' && !e.dying && (d > 64 || (players.length === 1 && !world.loaded(Math.floor(e.body.x),Math.floor(e.body.z))))) {
        this.removeEntity(e)
        continue
      }
      if (d <= 64) {
        if (e.spec.role === 'passive' && e.kind !== 'villager' && e.kind !== 'horse') passiveNear++
        else if (e.spec.role === 'hostile') hostileNear++
      }
    }

    // Slow daytime passive refill on grass around the player
    if (this.ticks % 100 === 0 && daylight > 0.5 && passiveNear < MAX_PASSIVE_NEAR) {
      for (let attempt = 0; attempt < 4 && passiveNear < MAX_PASSIVE_NEAR; attempt++) {
        const angle = this.rng() * TWO_PI
        const dist = 22 + this.rng() * 24
        const wx = Math.floor(player.body.x + Math.cos(angle) * dist)
        const wz = Math.floor(player.body.z + Math.sin(angle) * dist)
        if (!world.loaded(wx, wz) || players.some(p => Math.hypot(wx+.5-p.body.x,wz+.5-p.body.z)<20)) continue
        const wy = world.height(wx, wz)
        if (wy < 2 || wy >= 125 || world.get(wx, wy - 1, wz) !== B.grass) continue
        const light = readLight(world, wx, wy, wz)
        if (Math.max(light.sky * daylight, light.block) < 9) continue
        const kind = pickDayKind(this.rng)
        const spec = CREATURE_SPECS[kind]
        if (!isCellSafe(world, wx, wy, wz, Math.ceil(spec.height), spec.swimsByChoice)) continue
        const spawned = this.createEntity(kind, { x: wx + 0.5, y: wy, z: wz + 0.5 })
        if (world.wall) confine(world.wall,spawned.body,spawned.body.width/2)
        spawned.sky = light.sky
        spawned.block = light.block
        passiveNear++
        break
      }
    }

    if (this.ticks % 100 === 0 && daylight > 0.5) this.maybeHorse(world, player, players, daylight)

    // Dark / night hostile spawning: light <= 7, 20..48 blocks away, never in sight closer than 20
    if (this.limit > 0 && hostileNear < this.limit && this.ticks % 20 === 0) {
      const playerFwdX = Math.sin(player.yaw)
      const playerFwdZ = -Math.cos(player.yaw)
      for (let attempt = 0; attempt < 6 && hostileNear < this.limit; attempt++) {
        const angle = this.rng() * TWO_PI
        const dist = 20 + this.rng() * 28
        const wx = Math.floor(player.body.x + Math.cos(angle) * dist)
        const wz = Math.floor(player.body.z + Math.sin(angle) * dist)
        if (!world.loaded(wx, wz)) continue

        // Prefer surface at night, or cave air column during the day
        const surfY = world.height(wx, wz)
        let wy = surfY
        if (daylight > 0.45 && surfY > 8) {
          // Probe a dark pocket underground
          const probe = 6 + Math.floor(this.rng() * Math.max(1, surfY - 8))
          wy = -1
          for (let y = probe; y >= Math.max(2, probe - 10); y--) {
            if (SOLID[world.get(wx, y - 1, wz)] && !SOLID[world.get(wx, y, wz)] && !SOLID[world.get(wx, y + 1, wz)]) {
              wy = y
              break
            }
          }
          if (wy < 2) continue
        }

        if (wy < 2 || wy >= 125) continue
        const actualDist = Math.hypot(wx + 0.5 - player.body.x, wy - player.body.y, wz + 0.5 - player.body.z)
        if (actualDist < 20 || actualDist > 48 || players.some(p => Math.hypot(wx+.5-p.body.x,wy-p.body.y,wz+.5-p.body.z)<20)) continue

        // Avoid popping in right in front of the player at the inner boundary (20..26 blocks)
        if (actualDist < 26) {
          const toX = (wx + 0.5 - player.body.x) / actualDist
          const toZ = (wz + 0.5 - player.body.z) / actualDist
          if (toX * playerFwdX + toZ * playerFwdZ > 0.72 &&
              hasLineOfSight(world, player.eye, { x: wx + 0.5, y: wy + 1, z: wz + 0.5 })) {
            continue
          }
        }

        if (players.some(p => {
          const dx=wx+.5-p.body.x, dz=wz+.5-p.body.z
          const d=Math.hypot(dx,wy-p.body.y,dz)
          return d<26 && (dx*Math.sin(p.yaw)-dz*Math.cos(p.yaw))/d>0.72 &&
            hasLineOfSight(world,p.eye,{x:wx+.5,y:wy+1,z:wz+.5})
        })) continue
        const light = readLight(world, wx, wy, wz)
        const effLight = Math.max(light.sky * daylight, light.block)
        if (effLight > 7) continue

        const kind = pickDarkKind(this.rng)
        const spec = CREATURE_SPECS[kind]
        if (!isCellSafe(world, wx, wy, wz, Math.ceil(spec.height), false)) continue
        const spawned = this.createEntity(kind, { x: wx + 0.5, y: wy, z: wz + 0.5 })
        if (world.wall) confine(world.wall,spawned.body,spawned.body.width/2)
        spawned.sky = light.sky
        spawned.block = light.block
        hostileNear++
      }
    }
  }

  private tickEntity(
    e: Entity,
    world: World,
    player: PlayerInfo,
    daylight: number,
    day: number,
    raining: boolean,
    capybaras: Entity[],
    cats: Entity[],
    lovers: Entity[],
    shamblers: Entity[],
  ): void {
    // Freeze creatures in unloaded chunks so they never fall into the void or get lost
    if (!world.loaded(Math.floor(e.body.x), Math.floor(e.body.z))) {
      e.loaded = false
      if (e.tame && !e.sitting && (e.kind === 'dog' || e.kind === 'cat') && distXZ(e.body, player.body) > 16) {
        this.teleportNear(e, world, player.body)
        e.loaded = world.loaded(Math.floor(e.body.x), Math.floor(e.body.z))
      }
      return
    }
    e.loaded = true

    // Dying tip-over animation (1 second), then drops + puff removal
    if (e.dying) {
      e.deathTicks++
      e.hurtTicks = Math.max(0, e.hurtTicks - 1)
      e.speed *= 0.8
      if (e.deathTicks >= DEATH_TICKS) {
        this.emitDrops(e)
        this.removeEntity(e)
      }
      return
    }

    // Cooldowns & timers
    if (e.invulnTicks > 0) e.invulnTicks--
    if (e.hurtTicks > 0) e.hurtTicks--
    if (e.playerHitTicks > 0) e.playerHitTicks--
    if (e.panicTicks > 0) e.panicTicks--
    if (e.loveTicks > 0) e.loveTicks--
    if (e.breedCd > 0) e.breedCd--
    if (e.attackCd > 0) e.attackCd--
    if (e.aggroTicks > 0) e.aggroTicks--
    if (e.bathCd > 0) e.bathCd--
    if (e.ramCd > 0) e.ramCd--

    // Baby growth (5 minutes = 6000 ticks)
    if (e.baby) {
      e.babyTicks--
      if (e.babyTicks <= 0) {
        e.baby = false
        e.body.width = e.spec.width
        e.body.height = e.spec.height
        pushOutOfSolid(world, e.body)
      }
    }

    // Sample light at creature feet/torso
    const light = readLight(world, e.body.x, e.body.y + 0.4, e.body.z)
    e.sky = light.sky
    e.block = light.block
    const effLight = Math.max(light.sky * daylight, light.block)

    // Environmental hazards: lava, cactus, sunburn, fire
    this.tickEnvironment(e, world, daylight, raining)
    if (e.dying) return

    // Chicken egg laying
    if (e.spec.laysEggs && !e.baby) {
      e.eggTimer--
      if (e.eggTimer <= 0) {
        this.hooks.drop('egg', 1, { x: e.body.x, y: e.body.y + 0.3, z: e.body.z })
        this.hooks.sound('chicken', { x: e.body.x, y: e.body.y + 0.3, z: e.body.z }, 0.7)
        e.eggTimer = 6000 + Math.floor(this.rng() * 6000)
      }
    }

    // Occasional ambient voice (fizzler comes silently!)
    if (e.kind !== 'fizzler') {
      e.voiceTimer--
      if (e.voiceTimer <= 0) {
        if (distXZ(e.body, player.body) < 18) {
          this.hooks.sound(e.kind, { x: e.body.x, y: e.body.y + e.body.height * 0.6, z: e.body.z }, 0.45)
        }
        e.voiceTimer = 220 + Math.floor(this.rng() * 420)
      }
    }

    // Choose AI steering & pose
    const steer =
      e.kind === 'villager'
        ? this.thinkVillager(e, world, player, day, shamblers)
        : this.think(e, world, player, effLight, capybaras, cats, lovers)
    if (e.dying || !this.byId.has(e.id)) return // e.g., fizzler exploded

    // Apply movement through core/physics.ts
    this.moveEntity(e, world, steer.moveX, steer.moveZ, steer.speed, steer.jump, steer.highJump)

    // Smooth head tracking
    e.headYaw = turnToward(e.headYaw, clamp(e.lookYawTarget, -1.1, 1.1), 0.16)
    e.headPitch = e.headPitch + (clamp(e.lookPitchTarget, -0.8, 0.7) - e.headPitch) * 0.2
  }

  /** A boat: floats, drifts to a stop, sinks where there is no water. No mind of its own. */
  private tickObject(e: Entity, world: World): void {
    if (!world.loaded(Math.floor(e.body.x), Math.floor(e.body.z))) { e.loaded = false; return }
    e.loaded = true
    if (e.hurtTicks > 0) e.hurtTicks--
    if (e.invulnTicks > 0) e.invulnTicks--
    const lit = readLight(world, e.body.x, e.body.y + 0.4, e.body.z)
    e.sky = lit.sky
    e.block = lit.block
    const prevX = e.body.x, prevZ = e.body.z
    glide(world, e.body, e.vel, e.vel, 0, 0, false)
    e.walk += Math.hypot(e.body.x - prevX, e.body.z - prevZ)
    e.speed = clamp(Math.hypot(e.vel.x, e.vel.z) * 20 / 8, 0, 1)
    if (e.body.y < -10) this.damageEntity(e, 100, e.body, 0, false)
  }

  /** A cart on its rails: pushed by what walks into it, boarded by an animal when it is rolling, stopped where nothing is loaded. */
  private tickCart(e: Entity, world: World, players: PlayerInfo[]): void {
    const b = e.body
    if (!world.loaded(Math.floor(b.x), Math.floor(b.z))) { e.loaded = false; e.vel.x = e.vel.y = e.vel.z = 0; return }
    e.loaded = true
    if (e.hurtTicks > 0) e.hurtTicks--
    if (e.invulnTicks > 0) e.invulnTicks--
    const lit = readLight(world, b.x, b.y + 0.4, b.z)
    e.sky = lit.sky
    e.block = lit.block
    const push = { x: 0, z: 0 }
    const touch = (o: Body) => {
      const dx = b.x - o.x, dz = b.z - o.z, r = (b.width + o.width) / 2
      if (Math.abs(dx) >= r || Math.abs(dz) >= r || o.y >= b.y + b.height || o.y + o.height <= b.y) return false
      const d = Math.hypot(dx, dz) || 1
      push.x += dx / d
      push.z += dz / d
      return true
    }
    for (const p of players) touch(p.body)
    const rolling = Math.hypot(e.vel.x, e.vel.z) > 0.05
    for (const o of this.entities) {
      if (o === e || o.spec.role === 'object' || o.dying || o.seat || Math.abs(o.body.x - b.x) > 1.6 || Math.abs(o.body.z - b.z) > 1.6) continue
      if (touch(o.body) && rolling && !e.passenger && e.kind === 'cart' && this.seatable(o)) {
        e.passenger = o.id
        o.seat = e.id
        o.goal = null
        o.path = []
      }
    }
    const px = b.x, pz = b.z
    roll(world, b, e.vel, push, false)
    e.yaw = facing(e.yaw, e.vel.x, e.vel.z)
    e.walk += Math.hypot(b.x - px, b.z - pz)
    e.speed = clamp(Math.hypot(e.vel.x, e.vel.z) * 20 / 8, 0, 1)
    if (b.y < -10) this.damageEntity(e, 100, b, 0, false)
  }

  private tickEnvironment(e: Entity, world: World, daylight: number, raining: boolean): void {
    const cx = Math.floor(e.body.x)
    const cy = Math.floor(e.body.y)
    const cz = Math.floor(e.body.z)
    const feetId = world.get(cx, cy, cz)
    const belowId = world.get(cx, cy - 1, cz)

    if (feetId === B.lava || belowId === B.lava) {
      e.fireTicks = Math.max(e.fireTicks, 160)
      e.burned = true
      this.damageEntity(e, 4, { x: cx + 0.5, y: cy, z: cz + 0.5 }, 0.15, false)
    }

    if (
      feetId === B.cactus ||
      belowId === B.cactus ||
      world.get(Math.floor(e.body.x + e.body.width * 0.55), cy, cz) === B.cactus ||
      world.get(Math.floor(e.body.x - e.body.width * 0.55), cy, cz) === B.cactus ||
      world.get(cx, cy, Math.floor(e.body.z + e.body.width * 0.55)) === B.cactus ||
      world.get(cx, cy, Math.floor(e.body.z - e.body.width * 0.55)) === B.cactus
    ) {
      this.damageEntity(e, 1, { x: cx + 0.5, y: cy, z: cz + 0.5 }, 0.25, false)
    }

    // Undead burn only in direct sunlight (sky === 15 at head), never in shade or rain
    const headLight = readLight(world, e.body.x, e.body.y + e.body.height - 0.1, e.body.z)
    const wetRain = raining && precipitationAt(this.seed, cx, cz, cy) === 'rain'
    if (e.spec.burnsInSun && daylight > 0.65 && headLight.sky === 15 && !e.body.water && !wetRain) {
      e.fireTicks = Math.max(e.fireTicks, 40)
    }
    // Rain extinguishes burning creatures exposed to open sky
    if (wetRain && headLight.sky === 15 && e.fireTicks > 0) {
      e.fireTicks = 0
    }

    // Living creatures drown if trapped with their head underwater
    if (e.kind !== 'shambler' && e.kind !== 'bone_archer') {
      const eyeY = e.body.y + e.spec.eyeHeight * (e.baby ? e.spec.babyScale : 1)
      const hy = Math.floor(eyeY)
      const headId = world.get(cx, hy, cz)
      const headUnder = headId === B.water &&
        (world.get(cx, hy + 1, cz) === B.water || eyeY - hy < boxes(B.water, world.meta(cx, hy, cz))[4] / 16)
      if (headUnder) {
        if (--e.breath <= -20) {
          this.damageEntity(e, 2, e.body, 0, false)
          e.breath = 0
        }
      } else {
        e.breath = Math.min(300, e.breath + 4)
      }
    }

    if (e.body.y < -10) {
      this.damageEntity(e, 100, e.body, 0, false)
    }

    if (e.fireTicks > 0) {
      e.fireTicks--
      e.burned = true
      if (e.body.water) {
        e.fireTicks = 0
      } else if ((this.ticks + e.id) % 20 === 0) {
        this.damageEntity(e, 1, e.body, 0, false)
      }
    }
  }

  private thinkVillager(
    e: Entity,
    world: World,
    player: PlayerInfo,
    day: number,
    shamblers: Entity[],
  ): { moveX: number; moveZ: number; speed: number; jump: boolean; highJump: boolean } {
    e.pose = 0
    const dPlayer = distXZ(e.body, player.body)
    if (dPlayer < 8 && !e.dying) {
      const targetYaw = yawTo(player.eye.x - e.body.x, player.eye.z - e.body.z)
      e.lookYawTarget = wrapAngle(targetYaw - e.yaw)
      const dy = player.eye.y - (e.body.y + e.spec.eyeHeight)
      e.lookPitchTarget = Math.atan2(dy, Math.max(0.5, dPlayer))
    } else {
      e.lookYawTarget *= 0.85
      e.lookPitchTarget *= 0.85
    }

    const still = { moveX: 0, moveZ: 0, speed: 0, jump: false, highJump: false }
    const walk = (to: Vec3, speed: number) => ({ ...this.steerTo(e, world, to, speed, 0.6), highJump: false })
    this.useDoors(e, world, player)

    // 1. Run from nearby shamblers, home if that is not past them
    let threat: Entity | null = null
    let bestD = 10
    for (let i = 0; i < shamblers.length; i++) {
      const s = shamblers[i]
      const d = distXZ(e.body, s.body)
      if (d < bestD && Math.abs(e.body.y - s.body.y) < 5) {
        bestD = d
        threat = s
      }
    }
    const dHome = e.home ? distXZ(e.body, e.home) : Infinity
    const duskOrNight = day >= 0.48 && day < 0.96
    const homeFirst = threat ? dHome < 24 && dHome < distXZ(threat.body, e.home!) : duskOrNight
    if (threat && !homeFirst) {
      e.dest = undefined
      const dx = e.body.x - threat.body.x
      const dz = e.body.z - threat.body.z
      const n = Math.hypot(dx, dz) || 1
      return { moveX: dx / n, moveZ: dz / n, speed: e.spec.runSpeed, jump: false, highJump: false }
    }

    // 2. Home at dusk or when chased, and the door shut behind them
    if (homeFirst && e.home) {
      e.dest = undefined
      if (dHome <= (e.doorway ? 0.12 : 0.35)) {
        if (e.doorway && this.shut(world, e.doorway, player)) e.doorway = undefined
        return still
      }
      return walk(e.home, threat ? e.spec.runSpeed : e.spec.walkSpeed * 1.2)
    }

    // 3. Wait a few seconds for a player who comes close, and as long as a swap takes
    const patience = e.patience ?? 120
    e.patience = dPlayer > 5 ? 120 : dPlayer < 2.6 ? Math.max(0, patience - 1) : patience
    if (e.busy || (dPlayer < 2.6 && patience > 0)) {
      if (e.busy) e.busy--
      e.yaw = turnToward(e.yaw, yawTo(player.eye.x - e.body.x, player.eye.z - e.body.z), 0.15)
      return still
    }

    // 4. By day: outside, from place to place, with a rest at each
    e.wanderTimer--
    if (e.dest) {
      if (e.wanderTimer > 0 && distXZ(e.body, e.dest) > 0.4) return walk(e.dest, e.spec.walkSpeed * 0.8)
      e.dest = undefined
      e.path = []
      e.wanderTimer = 20 + Math.floor(this.rng() * 140)
    }
    if (e.wanderTimer <= 0) {
      e.dest = this.villageSpot(e, world) ?? undefined
      e.wanderTimer = e.dest ? 500 : 40
      e.path = e.dest ? findPath(world, e.body, e.dest, pathOptsFor(e)) : []
      e.pathIdx = 0
    }
    return still
  }

  /** Somewhere to go in the village: a doorstep, the well, a field, or a few steps away. */
  private villageSpot(e: Entity, world: World): Vec3 | null {
    if (e.home && e.door && underRoof(world, e.body)) {
      const step = doorstep(e.home, e.door)
      if (distXZ(e.body, step) > 0.6) return step
    }
    const v = e.villageKey ? this.villages.get(e.villageKey) : undefined
    const r = this.rng()
    const side = this.rng() < 0.5 ? -1 : 1
    if (v && v.fields.length && r < (e.coat === 'farmer' ? 0.6 : 0.1)) {
      const f = v.fields[Math.floor(this.rng() * v.fields.length)]
      const x = f.x0 + this.rng() * f.w
      return footing(world, x, f.floorY, side < 0 ? f.z0 - 1 : f.z0 + f.d, 3)
    }
    if (v && r < 0.35) return footing(world, v.cx + 0.5 + side * 3, v.wellY + 1, v.cz + (this.rng() - 0.5) * 6, 3)
    if (v && r < 0.75) {
      const h = v.houses[Math.floor(this.rng() * v.houses.length)]
      return doorstep(h.home, h.door)
    }
    const a = this.rng() * TWO_PI
    const far = 4 + this.rng() * 6
    const spot = footing(world, e.body.x + Math.cos(a) * far, e.body.y, e.body.z + Math.sin(a) * far, 2)
    const c = e.villageCenter
    if (!spot || underRoof(world, spot) || (c && Math.hypot(spot.x - c.x, spot.z - c.z) > 30)) return null
    return spot
  }

  /** Opens the door on a villager's way and shuts it once they are through. */
  private useDoors(e: Entity, world: World, player: PlayerInfo): void {
    const here = { x: Math.floor(e.body.x) + 0.5, y: Math.floor(e.body.y + 0.05), z: Math.floor(e.body.z) + 0.5 }
    for (let i = e.pathIdx - 1; i < e.path.length && i < e.pathIdx + 2; i++) {
      const at = i < e.pathIdx ? here : e.path[i]
      if (distXZ(e.body, at) < 1.7 && isDoor(world.get(Math.floor(at.x), at.y, Math.floor(at.z)))) {
        setDoorOpen(world, at, true)
        e.doorway = at
        return
      }
    }
    if (e.doorway && distXZ(e.body, e.doorway) > 1.3 && this.shut(world, e.doorway, player)) e.doorway = undefined
  }

  /** Shuts a door unless somebody stands in it. */
  private shut(world: World, at: Vec3, player: PlayerInfo): boolean {
    if (distXZ(player.body, at) < 1.1) return false
    for (const o of this.entities) {
      if (!o.dying && Math.abs(o.body.y - at.y) < 2 && distXZ(o.body, at) < 0.8) return false
    }
    return setDoorOpen(world, at, false)
  }

  private think(
    e: Entity,
    world: World,
    player: PlayerInfo,
    effLight: number,
    capybaras: Entity[],
    cats: Entity[],
    lovers: Entity[],
  ): { moveX: number; moveZ: number; speed: number; jump: boolean; highJump: boolean } {
    let moveX = 0
    let moveZ = 0
    let speed = 0
    let jump = false
    let highJump = false

    // Default pose decays toward 0 unless an active behaviour drives it
    e.pose = Math.max(0, e.pose - 0.08)

    // Default look: look at nearby player when close
    const dPlayer = distXZ(e.body, player.body)
    if (dPlayer < 8 && !e.dying) {
      const targetYaw = yawTo(player.eye.x - e.body.x, player.eye.z - e.body.z)
      e.lookYawTarget = wrapAngle(targetYaw - e.yaw)
      const dy = player.eye.y - (e.body.y + e.spec.eyeHeight * (e.baby ? e.spec.babyScale : 1))
      e.lookPitchTarget = Math.atan2(dy, Math.max(0.5, dPlayer))
    } else {
      e.lookYawTarget *= 0.85
      e.lookPitchTarget *= 0.85
    }

    // Sitting tame pet (or cat napping on chest/bed)
    if (e.sitting) {
      if (e.kind === 'cat' && !e.userSitting) {
        e.sitFurnitureTicks--
        const under = world.get(Math.floor(e.body.x), Math.floor(e.body.y - 0.1), Math.floor(e.body.z))
        const at = world.get(Math.floor(e.body.x), Math.floor(e.body.y), Math.floor(e.body.z))
        if (e.sitFurnitureTicks <= 0 || (under !== B.chest && under !== B.bed && at !== B.bed)) {
          e.sitting = false
        }
      }
      if (e.sitting) {
        e.pose = Math.min(1, e.pose + 0.15)
        return { moveX: 0, moveZ: 0, speed: 0, jump: false, highJump: false }
      }
    }

    // Hostile behaviours
    if (e.spec.role === 'hostile') {
      return this.thinkHostile(e, world, player, effLight, cats)
    }

    // --- Passive / Companion behaviours ---

    // 1. Panic when hit (5 seconds)
    if (e.panicTicks > 0) {
      const dx = e.body.x - e.panicFrom.x
      const dz = e.body.z - e.panicFrom.z
      const len = Math.hypot(dx, dz) || 1
      const wobble = Math.sin(this.ticks * 0.25 + e.id) * 0.45
      const baseAngle = Math.atan2(dz / len, dx / len) + wobble
      return {
        moveX: Math.cos(baseAngle),
        moveZ: Math.sin(baseAngle),
        speed: e.spec.runSpeed,
        jump: false,
        highJump: e.kind === 'goat' && this.rng() < 0.05,
      }
    }

    // 2. Tame dog defending owner (fights what hurts its person or what its person hit)
    if (e.kind === 'dog' && e.tame) {
      let target: Entity | undefined
      for (const tid of [this.lastPlayerAttackerId, this.lastPlayerTargetId]) {
        if (!tid) continue
        const cand = this.byId.get(tid)
        if (cand && !cand.dying && cand.id !== e.id && !cand.tame && distXZ(e.body, cand.body) < 18) {
          target = cand
          break
        }
      }
      if (target) {
        const steer = this.steerTo(e, world, target.body, e.spec.runSpeed)
        if (Math.hypot(e.body.x - target.body.x, e.body.y - target.body.y, e.body.z - target.body.z) < 1.65 && e.attackCd <= 0) {
          this.damageEntity(target, e.spec.damage, e.body, 0.4, false)
          e.attackCd = 20
        }
        return { ...steer, highJump: false }
      }
    }

    // 3. Breeding: seek a mate in love mode
    if (e.loveTicks > 0 && !e.baby) {
      let mate: Entity | null = null
      let bestD = 12
      for (const other of lovers) {
        if (other.id === e.id || other.kind !== e.kind || other.loveTicks <= 0 || other.dying) continue
        const d = Math.hypot(e.body.x - other.body.x, e.body.y - other.body.y, e.body.z - other.body.z)
        if (d < bestD) {
          bestD = d
          mate = other
        }
      }
      if (mate) {
        if (bestD < 1.8) {
          this.spawnBaby(world, e, mate)
          return { moveX: 0, moveZ: 0, speed: 0, jump: false, highJump: false }
        }
        const steer = this.steerTo(e, world, mate.body, e.spec.walkSpeed * 1.15)
        return { ...steer, highJump: false }
      }
    }

    // 4. Follow favourite food held by player
    if (player.held && e.spec.foods.includes(player.held) && dPlayer < 10) {
      if (dPlayer > 2.2) {
        const followSpeed = e.kind === 'cat' ? e.spec.walkSpeed * 0.7 : e.spec.walkSpeed * 1.15
        const steer = this.steerTo(e, world, player.body, followSpeed)
        return { ...steer, highJump: false }
      }
      e.yaw = turnToward(e.yaw, yawTo(player.body.x - e.body.x, player.body.z - e.body.z), 0.14)
      return { moveX: 0, moveZ: 0, speed: 0, jump: false, highJump: false }
    }

    // 5. Tame dog / cat following player & teleporting when far away
    if (e.tame && (e.kind === 'dog' || e.kind === 'cat')) {
      if (dPlayer > 16) {
        this.teleportNear(e, world, player.body)
        return { moveX: 0, moveZ: 0, speed: 0, jump: false, highJump: false }
      }
      if (dPlayer > 4) {
        const followSpeed = dPlayer > 8 ? e.spec.runSpeed : e.spec.walkSpeed
        const steer = this.steerTo(e, world, player.body, followSpeed)
        return { ...steer, highJump: false }
      }
    }

    // A horse got off from stands where it is
    if (e.horse && e.horse.stay > 0) {
      e.horse.stay--
      return { moveX: 0, moveZ: 0, speed: 0, jump: false, highJump: false }
    }

    // 6. Species-specific character behaviours
    if (e.kind === 'sheep') {
      if (e.grazeTicks > 0) {
        e.grazeTicks--
        e.pose = Math.sin((1 - e.grazeTicks / 40) * PI)
        e.lookPitchTarget = -0.75
        if (e.grazeTicks === 8) {
          const gx = Math.floor(e.body.x)
          const gy = Math.floor(e.body.y - 0.1)
          const gz = Math.floor(e.body.z)
          if (world.get(gx, gy, gz) === B.grass) {
            world.set(gx, gy, gz, B.dirt)
            e.sheared = false
          }
        }
        return { moveX: 0, moveZ: 0, speed: 0, jump: false, highJump: false }
      }
      const grazeChance = e.sheared ? 0.015 : 0.004
      if (
        e.body.grounded &&
        world.get(Math.floor(e.body.x), Math.floor(e.body.y - 0.1), Math.floor(e.body.z)) === B.grass &&
        this.rng() < grazeChance
      ) {
        e.grazeTicks = 40
        return { moveX: 0, moveZ: 0, speed: 0, jump: false, highJump: false }
      }
    }

    if (e.kind === 'pig') {
      if (e.rootTicks > 0) {
        e.rootTicks--
        e.pose = 0.55 + 0.45 * Math.sin(e.rootTicks * 0.65)
        e.lookPitchTarget = -0.55
        if (e.rootTicks === 20) {
          this.hooks.sound('pig', { x: e.body.x, y: e.body.y + 0.5, z: e.body.z }, 0.5)
        }
        return { moveX: 0, moveZ: 0, speed: 0, jump: false, highJump: false }
      }
      const floor = world.get(Math.floor(e.body.x), Math.floor(e.body.y - 0.1), Math.floor(e.body.z))
      if (e.body.grounded && (floor === B.grass || floor === B.dirt) && this.rng() < 0.005) {
        e.rootTicks = 36
        return { moveX: 0, moveZ: 0, speed: 0, jump: false, highJump: false }
      }
    }

    if (e.kind === 'goat' && !e.baby) {
      if (e.ramState === 'windup') {
        e.ramTicks--
        e.pose = clamp(1 - e.ramTicks / 20, 0.3, 1)
        e.lookPitchTarget = -0.45
        e.yaw = turnToward(e.yaw, yawTo(player.body.x - e.body.x, player.body.z - e.body.z), 0.25)
        if (player.safe || dPlayer > 14) {
          e.ramState = 'idle'
        } else if (e.ramTicks <= 0) {
          const dx = player.body.x - e.body.x
          const dz = player.body.z - e.body.z
          const len = Math.hypot(dx, dz) || 1
          e.ramDir = { x: dx / len, y: 0, z: dz / len }
          e.ramState = 'charge'
          e.ramTicks = 36
          this.hooks.sound('goat', { x: e.body.x, y: e.body.y + 0.8, z: e.body.z }, 0.9)
        }
        return { moveX: 0, moveZ: 0, speed: 0, jump: false, highJump: false }
      }
      if (e.ramState === 'charge') {
        e.ramTicks--
        e.pose = 1
        e.lookPitchTarget = -0.5
        if (!player.safe && Math.hypot(e.body.x - player.body.x, e.body.y - player.body.y, e.body.z - player.body.z) < 1.55) {
          // Half a heart (1 damage), funny big push!
          this.hurtTarget(1, { x: e.body.x, y: e.body.y + 0.5, z: e.body.z }, 'goat')
          this.hooks.sound('hit', { x: player.body.x, y: player.body.y + 1, z: player.body.z }, 0.9)
          e.ramState = 'idle'
          e.ramCd = 400
          return { moveX: 0, moveZ: 0, speed: 0, jump: false, highJump: false }
        }
        if (e.ramTicks <= 0 || player.safe) {
          e.ramState = 'idle'
          e.ramCd = 300
        }
        return { moveX: e.ramDir.x, moveZ: e.ramDir.z, speed: e.spec.runSpeed, jump: false, highJump: true }
      }
      // Trigger ram when player stands still in front of the goat too long
      if (!player.safe && e.ramCd <= 0 && this.playerStillTicks >= 60 && dPlayer >= 2.5 && dPlayer <= 10) {
        const toPlayerYaw = yawTo(player.body.x - e.body.x, player.body.z - e.body.z)
        if (Math.abs(wrapAngle(toPlayerYaw - e.yaw)) < 1.2) {
          e.ramState = 'windup'
          e.ramTicks = 20
          return { moveX: 0, moveZ: 0, speed: 0, jump: false, highJump: false }
        }
      }
      // Occasional playful goat hop
      if (e.body.grounded && this.rng() < 0.008) {
        highJump = true
      }
    }

    if (e.kind === 'capybara') {
      if (e.body.water) {
        e.pose = Math.min(1, e.pose + 0.18)
        e.lookPitchTarget = 0.15
        if (e.bathTicks <= 0) e.bathTicks = 180 + Math.floor(this.rng() * 180)
        e.bathTicks--
        if (e.bathTicks > 0) {
          return { moveX: 0, moveZ: 0, speed: 0, jump: false, highJump: false }
        }
        e.bathCd = 300
      } else if (e.bathCd <= 0 && (this.ticks + e.id) % 30 === 0 && !e.goal) {
        const waterSpot = this.findNearbyBlock(world, e.body, 8, (id) => id === B.water)
        if (waterSpot) e.goal = waterSpot
      }
    }

    if (e.kind === 'cat') {
      if ((this.ticks + e.id) % 40 === 0 && !e.goal) {
        const cozy = this.findNearbyBlock(world, e.body, 7, (id) => id === B.chest || id === B.bed)
        if (cozy) e.goal = { x: cozy.x, y: cozy.y + 1, z: cozy.z }
      }
      if (e.goal) {
        const bx = Math.floor(e.goal.x)
        const by = Math.floor(e.goal.y - 1)
        const bz = Math.floor(e.goal.z)
        const targetBlock = world.get(bx, by, bz)
        if ((targetBlock === B.chest || targetBlock === B.bed) && distXZ(e.body, e.goal) < 1.0) {
          e.body.x = bx + 0.5
          e.body.z = bz + 0.5
          e.body.y = by + (targetBlock === B.bed ? 0.56 : 1.0)
          e.sitting = true
          e.sitFurnitureTicks = 240 + Math.floor(this.rng() * 200)
          e.goal = null
          e.path = []
          return { moveX: 0, moveZ: 0, speed: 0, jump: false, highJump: false }
        }
      }
      // Cat sneaks softly when approaching player nearby
      if (dPlayer > 2.5 && dPlayer < 6.5 && !e.goal && this.rng() < 0.02) {
        e.goal = { x: player.body.x, y: player.body.y, z: player.body.z }
      }
    }

    // 7. Animals gather gently around calm capybaras
    if (e.kind !== 'capybara' && !e.goal && capybaras.length > 0 && e.wanderTimer <= 10) {
      let bestCapy: Entity | null = null
      let bestDist = 12
      for (const capy of capybaras) {
        const d = distXZ(e.body, capy.body)
        if (d > 2.8 && d < bestDist) {
          bestDist = d
          bestCapy = capy
        }
      }
      if (bestCapy && this.rng() < 0.45) {
        const a = this.rng() * TWO_PI
        e.goal = {
          x: bestCapy.body.x + Math.cos(a) * 2.5,
          y: bestCapy.body.y,
          z: bestCapy.body.z + Math.sin(a) * 2.5,
        }
        e.wanderTimer = 90
      }
    }

    // 8. Normal strolling / pausing
    e.wanderTimer--
    if (e.goal) {
      if (distXZ(e.body, e.goal) < 0.9 || e.wanderTimer <= 0) {
        e.goal = null
        e.path = []
        e.wanderTimer = 30 + Math.floor(this.rng() * 80)
      } else {
        const walkSpd = e.kind === 'cat' && dPlayer < 6 ? e.spec.walkSpeed * 0.65 : e.spec.walkSpeed
        const steer = this.steerTo(e, world, e.goal, walkSpd)
        moveX = steer.moveX
        moveZ = steer.moveZ
        speed = steer.speed
        jump = steer.jump
      }
    } else if (e.wanderTimer <= 0) {
      const a = this.rng() * TWO_PI
      const r = 3 + this.rng() * 6
      const tx = Math.floor(e.body.x + Math.cos(a) * r)
      const tz = Math.floor(e.body.z + Math.sin(a) * r)
      if (world.loaded(tx, tz)) {
        const ty = world.height(tx, tz)
        if (Math.abs(ty - e.body.y) <= 4 && isCellSafe(world, tx, ty, tz, Math.ceil(e.body.height), e.spec.swimsByChoice)) {
          e.goal = { x: tx + 0.5, y: ty, z: tz + 0.5 }
          e.wanderTimer = 80 + Math.floor(this.rng() * 80)
        } else {
          e.wanderTimer = 20
        }
      } else {
        e.wanderTimer = 30
      }
    }

    return { moveX, moveZ, speed, jump, highJump }
  }

  private thinkHostile(
    e: Entity,
    world: World,
    player: PlayerInfo,
    effLight: number,
    cats: Entity[],
  ): { moveX: number; moveZ: number; speed: number; jump: boolean; highJump: boolean } {
    // Fizzler flees cats!
    if (e.spec.fleeCats && cats.length > 0) {
      let nearestCat: Entity | null = null
      let bestD = 8
      for (const cat of cats) {
        const d = distXZ(e.body, cat.body)
        if (d < bestD) {
          bestD = d
          nearestCat = cat
        }
      }
      if (nearestCat) {
        e.fuseLit = false
        e.fuseTicks = Math.max(0, e.fuseTicks - 2)
        const dx = e.body.x - nearestCat.body.x
        const dz = e.body.z - nearestCat.body.z
        const len = Math.hypot(dx, dz) || 1
        return { moveX: dx / len, moveZ: dz / len, speed: e.spec.runSpeed * 1.15, jump: false, highJump: false }
      }
    }

    const dPlayer3 = Math.hypot(
      player.body.x - e.body.x,
      player.body.y - e.body.y,
      player.body.z - e.body.z,
    )
    const dPlayer = distXZ(e.body, player.body)

    // Cave spider is peaceful by day unless provoked
    const spiderPeaceful = e.kind === 'cave_spider' && effLight >= 10 && e.aggroTicks <= 0
    const canAttack = !player.safe && !spiderPeaceful && dPlayer < 22

    if (!canAttack) {
      if (e.kind === 'fizzler') {
        e.fuseLit = false
        e.fuseTicks = Math.max(0, e.fuseTicks - 1)
      }
      e.bowTicks = 0
      // Simple wander
      e.wanderTimer--
      if (e.goal) {
        if (distXZ(e.body, e.goal) < 1 || e.wanderTimer <= 0) {
          e.goal = null
          e.path = []
          e.wanderTimer = 30 + Math.floor(this.rng() * 60)
        } else {
          const steer = this.steerTo(e, world, e.goal, e.spec.walkSpeed * 0.75)
          return { ...steer, highJump: false }
        }
      } else if (e.wanderTimer <= 0) {
        const a = this.rng() * TWO_PI
        const r = 3 + this.rng() * 5
        const tx = Math.floor(e.body.x + Math.cos(a) * r)
        const tz = Math.floor(e.body.z + Math.sin(a) * r)
        if (world.loaded(tx, tz)) {
          const ty = world.height(tx, tz)
          if (Math.abs(ty - e.body.y) <= 3 && isCellSafe(world, tx, ty, tz, Math.ceil(e.body.height), false)) {
            e.goal = { x: tx + 0.5, y: ty, z: tz + 0.5 }
            e.wanderTimer = 80
          }
        }
      }
      return { moveX: 0, moveZ: 0, speed: 0, jump: false, highJump: false }
    }

    // Look directly at player
    const toYaw = yawTo(player.body.x - e.body.x, player.body.z - e.body.z)
    e.lookYawTarget = wrapAngle(toYaw - e.yaw)
    e.lookPitchTarget = Math.atan2(player.eye.y - (e.body.y + e.spec.eyeHeight), Math.max(0.5, dPlayer))

    // 1. Shambler: slow chase, arms out, 3 melee damage
    if (e.kind === 'shambler') {
      e.pose = 1
      if (dPlayer3 < 1.65 && e.attackCd <= 0) {
        this.attackPlayer(e, e.spec.damage)
        e.attackCd = 20
      }
      const steer = this.steerTo(e, world, player.body, e.spec.runSpeed)
      return { ...steer, highJump: false }
    }

    // 2. Bone archer: keeps 8..12 blocks distance, draws bow, shoots every 2 s
    if (e.kind === 'bone_archer') {
      const eyeFrom = { x: e.body.x, y: e.body.y + 1.55, z: e.body.z }
      const los = dPlayer < 18 && hasLineOfSight(world, eyeFrom, player.eye)
      if (los) {
        e.bowTicks++
        e.pose = clamp(e.bowTicks / BOW_TICKS, 0, 1)
        e.yaw = turnToward(e.yaw, toYaw, 0.2)
        if (e.bowTicks >= BOW_TICKS) {
          e.bowTicks = 0
          const dx = player.eye.x - eyeFrom.x
          const dy = player.eye.y - 0.2 - eyeFrom.y
          const dz = player.eye.z - eyeFrom.z
          const horiz = Math.hypot(dx, dz) || 1
          const dist = Math.hypot(dx, dy, dz) || 1
          const arrowSpeed = 1.6
          const vel: Vec3 = {
            x: (dx / dist) * arrowSpeed,
            y: (dy / dist) * arrowSpeed + Math.min(0.28, horiz * 0.015),
            z: (dz / dist) * arrowSpeed,
          }
          this.hooks.shoot(eyeFrom, vel, e.id)
          this.hooks.sound('bow', eyeFrom, 0.85)
        }
      } else {
        e.bowTicks = Math.max(0, e.bowTicks - 1)
        e.pose = clamp(e.bowTicks / BOW_TICKS, 0, 1)
      }

      if (dPlayer > 12 || !los) {
        const steer = this.steerTo(e, world, player.body, e.spec.runSpeed)
        return { ...steer, highJump: false }
      }
      if (dPlayer < 8) {
        const dx = e.body.x - player.body.x
        const dz = e.body.z - player.body.z
        const len = Math.hypot(dx, dz) || 1
        return { moveX: dx / len, moveZ: dz / len, speed: e.spec.walkSpeed, jump: false, highJump: false }
      }
      // Strafe subtly inside 8..12 sweet spot
      const strafeDir = ((this.ticks >> 6) + e.id) % 2 === 0 ? 1 : -1
      const dx = (player.body.x - e.body.x) / (dPlayer || 1)
      const dz = (player.body.z - e.body.z) / (dPlayer || 1)
      return { moveX: -dz * strafeDir, moveZ: dx * strafeDir, speed: e.spec.walkSpeed * 0.45, jump: false, highJump: false }
    }

    // 3. Cave spider: climbs walls, jumps/lunges, 2 damage
    if (e.kind === 'cave_spider') {
      if (dPlayer3 < 1.55 && e.attackCd <= 0) {
        this.attackPlayer(e, e.spec.damage)
        e.attackCd = 20
      }
      const steer = this.steerTo(e, world, player.body, e.spec.runSpeed)
      // Leap toward player when 2..5 blocks away
      let leap = steer.jump
      if (e.body.grounded && dPlayer >= 2.0 && dPlayer <= 5.0 && this.rng() < 0.08) {
        leap = true
        e.vel.x += steer.moveX * 0.25
        e.vel.z += steer.moveZ * 0.25
      }
      return { moveX: steer.moveX, moveZ: steer.moveZ, speed: steer.speed, jump: leap, highJump: false }
    }

    // 4. Fizzler: silent approach, hisses within 3 blocks for 1.5s, cancels past 7 blocks
    if (e.kind === 'fizzler') {
      const eyeFrom = { x: e.body.x, y: e.body.y + 1.0, z: e.body.z }
      if (!e.fuseLit) {
        if (dPlayer3 <= 3.0 && hasLineOfSight(world, eyeFrom, player.eye)) {
          e.fuseLit = true
          e.fuseTicks = 1
          this.hooks.sound('fuse', eyeFrom, 0.95)
        } else {
          e.fuseTicks = Math.max(0, e.fuseTicks - 1)
        }
      } else {
        if (dPlayer3 > 7.0) {
          e.fuseLit = false
          e.fuseTicks = Math.max(0, e.fuseTicks - 2)
        } else {
          e.fuseTicks++
          if (e.fuseTicks >= FUSE_TICKS) {
            const at = { x: e.body.x, y: e.body.y + 0.6, z: e.body.z }
            this.removeEntity(e)
            this.hooks.sound('explosion', at, 1.0)
            this.hooks.explode(at, 3)
            return { moveX: 0, moveZ: 0, speed: 0, jump: false, highJump: false }
          }
        }
      }

      if (e.fuseLit) {
        e.yaw = turnToward(e.yaw, toYaw, 0.2)
        return { moveX: 0, moveZ: 0, speed: 0, jump: false, highJump: false }
      }
      const steer = this.steerTo(e, world, player.body, e.spec.runSpeed)
      return { ...steer, highJump: false }
    }

    return { moveX: 0, moveZ: 0, speed: 0, jump: false, highJump: false }
  }

  private hurtTarget(amount:number,from:Vec3,by:Entity['kind']):void {
    if (this.currentTarget === undefined) this.hooks.hurtPlayer(amount,from,by)
    else this.hooks.hurtPlayer(amount,from,by,this.currentTarget)
  }

  private attackPlayer(attacker: Entity, amount: number): void {
    this.lastPlayerAttackerId = attacker.id
    this.hurtTarget(
      amount,
      { x: attacker.body.x, y: attacker.body.y + attacker.body.height * 0.5, z: attacker.body.z },
      attacker.kind,
    )
    this.hooks.sound('hit', { x: attacker.body.x, y: attacker.body.y + 0.8, z: attacker.body.z }, 0.85)
  }

  private steerTo(
    e: Entity,
    world: World,
    target: Vec3,
    speed: number,
    planBeyond = 1.5,
  ): { moveX: number; moveZ: number; speed: number; jump: boolean } {
    const dist = distXZ(e.body, target)
    // Run A* at most once per second (20 ticks), staggered by creature id
    if (dist > planBeyond && ((this.ticks + e.id) % 20 === 0 || e.path.length === 0 && (this.ticks + e.id) % 10 === 0)) {
      e.path = findPath(world, e.body, target, pathOptsFor(e))
      e.pathIdx = 0
    }

    let wp = target
    while (e.pathIdx < e.path.length && distXZ(e.body, e.path[e.pathIdx]) < 0.55) {
      e.pathIdx++
    }
    if (e.pathIdx < e.path.length) {
      wp = e.path[e.pathIdx]
    }

    const dx = wp.x - e.body.x
    const dz = wp.z - e.body.z
    const len = Math.hypot(dx, dz)
    if (len < 0.05) return { moveX: 0, moveZ: 0, speed: 0, jump: false }
    const needJump = wp.y > e.body.y + 0.4
    return { moveX: dx / len, moveZ: dz / len, speed, jump: needJump }
  }

  private moveEntity(
    e: Entity,
    world: World,
    moveX: number,
    moveZ: number,
    speed: number,
    wantJump: boolean,
    highJump: boolean,
  ): void {
    let dirX = moveX
    let dirZ = moveZ
    let spd = speed
    let jump = wantJump

    const cx = Math.floor(e.body.x)
    const cy = Math.floor(e.body.y + 0.05)
    const cz = Math.floor(e.body.z)

    // Check safety of next cell before stepping horizontally
    if (spd > 0 && (dirX !== 0 || dirZ !== 0)) {
      const probeDist = Math.max(0.55, e.body.width * 0.5 + 0.25)
      const nx = Math.floor(e.body.x + dirX * probeDist)
      const nz = Math.floor(e.body.z + dirZ * probeDist)
      if (!world.loaded(nx, nz)) {
        spd = 0
      } else if (nx !== cx || nz !== cz) {
        const stepY = findStepY(world, cx, cy, cz, nx, nz, pathOptsFor(e))
        if (stepY < 0) {
          // Blocked by drop > 3, lava, cactus, deep water, or tall wall
          if (e.spec.climbs && SOLID[world.get(nx, cy, nz)]) {
            // Cave spider climbs solid walls
            e.vel.y = 0.2
          } else {
            spd = 0
            e.goal = null
            e.path = []
          }
        } else if (stepY > cy) {
          jump = true
          if (stepY - cy >= 2 && e.kind === 'goat') highJump = true
        }
      }
    }

    // Apply desired horizontal velocity + decay knockback momentum
    const targetVx = dirX * spd * DT
    const targetVz = dirZ * spd * DT
    if (spd > 0) {
      e.vel.x = e.vel.x * 0.45 + targetVx * 0.55
      e.vel.z = e.vel.z * 0.45 + targetVz * 0.55
      e.yaw = turnToward(e.yaw, yawTo(dirX, dirZ), 0.22)
    } else {
      e.vel.x *= 0.65
      e.vel.z *= 0.65
      if (Math.abs(e.vel.x) < 1e-4) e.vel.x = 0
      if (Math.abs(e.vel.z) < 1e-4) e.vel.z = 0
    }

    // Do not walk into unloaded chunks
    if (!world.loaded(Math.floor(e.body.x + Math.sign(e.vel.x)), Math.floor(e.body.z))) e.vel.x = 0
    if (!world.loaded(Math.floor(e.body.x), Math.floor(e.body.z + Math.sign(e.vel.z)))) e.vel.z = 0

    // Water buoyancy & capybara chin-height bathing
    if (e.body.water) {
      if (e.kind === 'capybara') {
        const aboveWater = world.get(cx, Math.floor(e.body.y + 0.5), cz) === B.water
        jump = aboveWater
      } else {
        jump = true
      }
    }

    // Goat high jump
    if (highJump && e.body.grounded) {
      e.vel.y = 0.62
      jump = false
    }

    const prevX = e.body.x
    const prevZ = e.body.z
    pushOutOfSolid(world, e.body)
    const travel = physicsTick(world, e.body, e.vel, jump, false)

    // Spider wall climbing if horizontally obstructed while wanting to move
    if (e.spec.climbs && spd > 0 && Math.hypot(travel.x, travel.z) < spd * DT * 0.25) {
      e.vel.y = 0.2
      e.body.fall = 0
    }

    // Chicken slow fall & wing flapping
    if (e.spec.slowFall && !e.body.grounded) {
      if (e.vel.y < -0.07) e.vel.y = -0.07
      e.body.fall = 0
      e.pose = 0.5 + 0.5 * Math.sin(this.ticks * 1.15)
    }

    if (travel.landed > 0.75) trample(world, e.body, travel.landed)
    // Fall damage (from 4 blocks; cats and chickens immune, goats resistant)
    if (travel.landed >= 4 && !e.spec.slowFall && e.kind !== 'cat') {
      const threshold = e.kind === 'goat' ? 7 : 3
      const fallDmg = Math.floor((travel.landed - threshold) * (onHay(world, e.body) ? 0.2 : 1))
      if (fallDmg > 0) {
        this.damageEntity(e, fallDmg, e.body, 0, false)
      }
    }

    // Update walk cycle & speed for animation
    const moved = Math.hypot(e.body.x - prevX, e.body.z - prevZ)
    e.walk += moved
    const normSpeed = clamp(moved / Math.max(0.05, e.spec.walkSpeed * DT), 0, 1)
    e.speed = e.speed * 0.65 + normSpeed * 0.35
    if (e.speed < 0.01) e.speed = 0
  }

  private spawnBaby(world: World, a: Entity, b: Entity): void {
    a.loveTicks = 0
    b.loveTicks = 0
    if (this.atBreedLimit(a.body)) return
    a.breedCd = BABY_GROW_TICKS
    b.breedCd = BABY_GROW_TICKS
    const coat = this.rng() < 0.5 ? a.coat : b.coat
    const mx = (a.body.x + b.body.x) * 0.5
    const my = Math.max(a.body.y, b.body.y)
    const mz = (a.body.z + b.body.z) * 0.5
    const blocked = SOLID[world.get(Math.floor(mx), Math.floor(my), Math.floor(mz))]
    const pos = blocked
      ? { x: a.body.x, y: a.body.y, z: a.body.z }
      : { x: mx, y: my, z: mz }
    const child = this.createEntity(a.kind, pos, {
      coat,
      baby: true,
      babyTicks: BABY_GROW_TICKS,
      tame: a.tame || b.tame,
      ...(a.horse && b.horse ? { horse: foalOf(a.horse, b.horse, this.rng) } : {}),
    })
    pushOutOfSolid(world, child.body)
    child.sky = a.sky
    child.block = a.block
    this.hooks.xp?.(breedXp(this.rng), { x: pos.x, y: pos.y + 0.4, z: pos.z })
    this.hooks.sound(a.kind, pos, 0.75)
  }

  private teleportNear(e: Entity, world: World, target: Vec3): void {
    const tx = Math.floor(target.x)
    const tz = Math.floor(target.z)
    for (let r = 2; r <= 4; r++) {
      for (let a = 0; a < 8; a++) {
        const ang = (a / 8) * TWO_PI
        const wx = tx + Math.round(Math.cos(ang) * r)
        const wz = tz + Math.round(Math.sin(ang) * r)
        if (!world.loaded(wx, wz)) continue
        const wy = world.height(wx, wz)
        if (Math.abs(wy - target.y) <= 4 && isCellSafe(world, wx, wy, wz, Math.ceil(e.body.height), false)) {
          e.body.x = wx + 0.5
          e.body.y = wy
          e.body.z = wz + 0.5
          if (world.wall) confine(world.wall,e.body,e.body.width/2)
          e.vel.x = e.vel.y = e.vel.z = 0
          e.path = []
          return
        }
      }
    }
  }

  private findNearbyBlock(
    world: World,
    pos: Vec3,
    radius: number,
    match: (id: number) => boolean,
  ): Vec3 | null {
    const ox = Math.floor(pos.x)
    const oy = Math.floor(pos.y)
    const oz = Math.floor(pos.z)
    let best: Vec3 | null = null
    let bestD = Infinity
    for (let dx = -radius; dx <= radius; dx += 1) {
      for (let dz = -radius; dz <= radius; dz += 1) {
        const wx = ox + dx
        const wz = oz + dz
        if (!world.loaded(wx, wz)) continue
        for (let dy = -2; dy <= 2; dy++) {
          const wy = oy + dy
          if (wy < 1 || wy >= 126) continue
          if (match(world.get(wx, wy, wz))) {
            const d = dx * dx + dy * dy + dz * dz
            if (d < bestD) {
              bestD = d
              best = { x: wx + 0.5, y: wy, z: wz + 0.5 }
            }
          }
        }
      }
    }
    return best
  }

  private emitDrops(e: Entity): void {
    if (e.baby) return
    const pos = { x: e.body.x, y: e.body.y + 0.3, z: e.body.z }
    if (e.spec.role === 'object') {
      if (!e.slots) { this.hooks.drop(e.kind === 'boat' ? `${e.coat}_boat` : e.kind, 1, pos); return }
      this.hooks.drop('cart', 1, pos)
      this.hooks.drop('chest', 1, pos)
      // Emptied where it stands, so a window still holding the array finds nothing left to take.
      for (const s of e.slots) {
        if (s.id && s.count > 0) this.hooks.drop(ITEMS[s.id].key, s.count, pos, s.wear)
        s.id = 0; s.count = 0; s.wear = 0
      }
      return
    }
    if (e.playerHitTicks > 0 && e.kind !== 'villager') {
      const xp = creatureXp(e.spec.role, e.baby, this.rng)
      if (xp > 0) this.hooks.xp?.(xp, pos)
    }
    for (const rule of e.spec.drops) {
      if (rule.unshearedOnly && e.sheared) continue
      const count = rule.min + Math.floor(this.rng() * (rule.max - rule.min + 1))
      if (count <= 0) continue
      let item = rule.item
      if (rule.useCoatWool) item = `${e.coat}_wool`
      else if (e.burned && rule.cooked) item = rule.cooked
      this.hooks.drop(item, count, pos)
    }
    if (e.kind === 'shambler' && this.rng() < 0.025) this.hooks.drop(this.rng() < 0.5 ? 'carrot' : 'potato', 1, pos)
  }
}
