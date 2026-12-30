import { B, SOLID, TALL, isDoor } from '../core/blocks'
import type { Vec3 } from '../core/chunk'
import { hitBoxes } from '../core/shapes'
import type { World } from '../core/world'

export interface PathOptions {
  height: number
  stepUp: number
  maxDrop: number
  allowWater: boolean
  climbs: boolean
  /** Closed doors count as a way through, for creatures that open them. */
  doors?: boolean
  maxNodes?: number
}

// Flat open-addressed hash table + binary min-heap for zero-GC A* searches (<= 200 expansions).
const TABLE_BITS = 10
const TABLE_SIZE = 1 << TABLE_BITS
const TABLE_MASK = TABLE_SIZE - 1
const MAX_NODES = 512

const nodeKey = new Int32Array(MAX_NODES)
const nodeX = new Int32Array(MAX_NODES)
const nodeY = new Int32Array(MAX_NODES)
const nodeZ = new Int32Array(MAX_NODES)
const nodeG = new Float32Array(MAX_NODES)
const nodeF = new Float32Array(MAX_NODES)
const nodeParent = new Int32Array(MAX_NODES)
const nodeClosed = new Uint8Array(MAX_NODES)

const tableStamp = new Int32Array(TABLE_SIZE)
const tableKey = new Int32Array(TABLE_SIZE)
const tableVal = new Int32Array(TABLE_SIZE)

const heap = new Int32Array(MAX_NODES + 1)
let searchStamp = 1

const CARD_X = [1, -1, 0, 0]
const CARD_Z = [0, 0, 1, -1]

function pack(dx: number, dy: number, dz: number): number {
  return ((dx + 32) & 63) | (((dz + 32) & 63) << 6) | (((dy + 16) & 31) << 12)
}

function hashKey(k: number): number {
  return Math.imul(k ^ (k >>> 9), 0x45d9f3b) & TABLE_MASK
}

function tableGet(k: number): number {
  let slot = hashKey(k)
  for (let i = 0; i < TABLE_SIZE; i++) {
    if (tableStamp[slot] !== searchStamp) return -1
    if (tableKey[slot] === k) return tableVal[slot]
    slot = (slot + 1) & TABLE_MASK
  }
  return -1
}

function tableSet(k: number, v: number): void {
  let slot = hashKey(k)
  for (let i = 0; i < TABLE_SIZE; i++) {
    if (tableStamp[slot] !== searchStamp || tableKey[slot] === k) {
      tableStamp[slot] = searchStamp
      tableKey[slot] = k
      tableVal[slot] = v
      return
    }
    slot = (slot + 1) & TABLE_MASK
  }
}

// A fence or a closed gate is a wall. An open gate is not.
function wall(w: World, x: number, y: number, z: number, id = w.get(x, y, z)): boolean {
  return !!SOLID[id] && !(TALL[id] && !hitBoxes(id, w.meta(x, y, z)).length)
}

function isHazard(id: number): boolean {
  return id === B.lava || id === B.cactus
}

function isDeepWater(w: World, x: number, y: number, z: number): boolean {
  if (w.get(x, y, z) !== B.water) return false
  const below = w.get(x, y - 1, z)
  return below === B.water || !SOLID[below]
}

export function isCellSafe(
  w: World,
  x: number,
  y: number,
  z: number,
  heightCells: number,
  allowWater: boolean,
  doors = false,
): boolean {
  if (y < 1 || y + heightCells >= 127 || !w.loaded(x, z)) return false
  const floor = w.get(x, y - 1, z)
  if (isHazard(floor)) return false
  if (!SOLID[floor] && !(allowWater && floor === B.water)) return false
  // Nobody stands on a fence or a closed gate.
  if (TALL[floor]) return false
  for (let dy = 0; dy < heightCells; dy++) {
    const id = w.get(x, y + dy, z)
    if ((wall(w, x, y + dy, z, id) && !(doors && isDoor(id))) || isHazard(id)) return false
    if (id === B.water && !allowWater && isDeepWater(w, x, y + dy, z)) return false
  }
  // Avoid walking right next to cactus damage on same level
  if (
    w.get(x + 1, y, z) === B.cactus ||
    w.get(x - 1, y, z) === B.cactus ||
    w.get(x, y, z + 1) === B.cactus ||
    w.get(x, y, z - 1) === B.cactus
  ) {
    return false
  }
  return true
}

/**
 * Checks whether stepping from (x, y, z) to column (nx, nz) is safe (<= maxDrop, no lava/cactus/deep water).
 * Returns the landing Y or -1 if unsafe/blocked.
 */
export function findStepY(
  w: World,
  x: number,
  y: number,
  z: number,
  nx: number,
  nz: number,
  opts: PathOptions,
): number {
  if (!w.loaded(nx, nz)) return -1
  const h = Math.max(1, Math.ceil(opts.height))

  // Check same level first
  if (isCellSafe(w, nx, y, nz, h, opts.allowWater, opts.doors)) return y

  // Step up (1..stepUp, or climb for spiders)
  const maxUp = opts.climbs ? 3 : opts.stepUp
  for (let up = 1; up <= maxUp; up++) {
    const ty = y + up
    // Need headroom above current column to climb/jump
    let headClear = true
    for (let dy = 0; dy < up; dy++) {
      const above = w.get(x, y + h + dy, z)
      if (wall(w, x, y + h + dy, z, above) || isHazard(above)) {
        headClear = false
        break
      }
    }
    if (!headClear) break
    if (isCellSafe(w, nx, ty, nz, h, opts.allowWater, opts.doors)) return ty
  }

  // Step down (1..maxDrop, never walk off a drop > maxDrop), if the whole body fits over the edge first
  for (let dy = 0; dy < h; dy++) {
    const id = w.get(nx, y + dy, nz)
    if ((wall(w, nx, y + dy, nz, id) && !(opts.doors && isDoor(id))) || isHazard(id)) return -1
  }
  for (let down = 1; down <= opts.maxDrop; down++) {
    const ty = y - down
    // Target column must be clear from y down to ty
    const passId = w.get(nx, ty + h - 1, nz)
    if (wall(w, nx, ty + h - 1, nz, passId) || isHazard(passId)) break
    if (isCellSafe(w, nx, ty, nz, h, opts.allowWater, opts.doors)) {
      // Ensure we didn't pass through solid at original y
      if (wall(w, nx, y, nz)) break
      return ty
    }
  }
  return -1
}

/**
 * A* pathfinding over walkable integer cells.
 * Budget: at most 200 expanded cells per search (default).
 * Returns an array of block-center waypoints, or empty array if already there / unreachable.
 */
export function findPath(
  w: World,
  from: Vec3,
  to: Vec3,
  opts: PathOptions,
): Vec3[] {
  const sx = Math.floor(from.x)
  const sy = Math.floor(from.y + 0.05)
  const sz = Math.floor(from.z)
  const gx = Math.floor(to.x)
  const gy = Math.floor(to.y + 0.05)
  const gz = Math.floor(to.z)

  if (sx === gx && Math.abs(sy - gy) <= 1 && sz === gz) return []
  if (Math.abs(gx - sx) > 28 || Math.abs(gz - sz) > 28) {
    // Clamp distant goals into the local search window so we still make progress toward target
    const dx = gx - sx
    const dz = gz - sz
    const scale = 24 / Math.max(Math.abs(dx), Math.abs(dz))
    return findPath(
      w,
      from,
      { x: sx + Math.round(dx * scale) + 0.5, y: to.y, z: sz + Math.round(dz * scale) + 0.5 },
      opts,
    )
  }

  const maxExpand = Math.min(opts.maxNodes ?? 200, 200)
  searchStamp++
  if (searchStamp >= 0x7ffffff0) {
    tableStamp.fill(0)
    searchStamp = 1
  }

  let count = 0
  let heapSize = 0

  const pushHeap = (idx: number) => {
    let i = ++heapSize
    const f = nodeF[idx]
    while (i > 1) {
      const p = i >> 1
      if (nodeF[heap[p]] <= f) break
      heap[i] = heap[p]
      i = p
    }
    heap[i] = idx
  }

  const popHeap = (): number => {
    const top = heap[1]
    const last = heap[heapSize--]
    if (heapSize > 0) {
      const f = nodeF[last]
      let i = 1
      for (;;) {
        let c = i << 1
        if (c > heapSize) break
        if (c + 1 <= heapSize && nodeF[heap[c + 1]] < nodeF[heap[c]]) c++
        if (f <= nodeF[heap[c]]) break
        heap[i] = heap[c]
        i = c
      }
      heap[i] = last
    }
    return top
  }

  const heur = (x: number, y: number, z: number) =>
    Math.abs(x - gx) + Math.abs(z - gz) + Math.abs(y - gy) * 1.2

  const startKey = pack(0, 0, 0)
  nodeKey[0] = startKey
  nodeX[0] = sx
  nodeY[0] = sy
  nodeZ[0] = sz
  nodeG[0] = 0
  nodeF[0] = heur(sx, sy, sz)
  nodeParent[0] = -1
  nodeClosed[0] = 0
  count = 1
  tableSet(startKey, 0)
  pushHeap(0)

  let bestNode = 0
  let bestH = nodeF[0]
  let expanded = 0

  while (heapSize > 0 && expanded < maxExpand) {
    const cur = popHeap()
    if (nodeClosed[cur]) continue
    nodeClosed[cur] = 1
    expanded++

    const cx = nodeX[cur]
    const cy = nodeY[cur]
    const cz = nodeZ[cur]
    const ch = heur(cx, cy, cz)
    if (ch < bestH) {
      bestH = ch
      bestNode = cur
    }
    if (cx === gx && cz === gz && Math.abs(cy - gy) <= 1) {
      bestNode = cur
      break
    }

    const curG = nodeG[cur]
    for (let d = 0; d < 4; d++) {
      const nx = cx + CARD_X[d]
      const nz = cz + CARD_Z[d]
      const rdx = nx - sx
      const rdz = nz - sz
      if (rdx < -30 || rdx > 30 || rdz < -30 || rdz > 30) continue

      const ny = findStepY(w, cx, cy, cz, nx, nz, opts)
      if (ny < 0) continue
      const rdy = ny - sy
      if (rdy < -14 || rdy > 14) continue

      const k = pack(rdx, rdy, rdz)
      let stepCost = 1
      if (ny > cy) stepCost += 0.4 * (ny - cy)
      else if (ny < cy) stepCost += 0.25 * (cy - ny)
      if (!opts.allowWater && w.get(nx, ny, nz) === B.water) stepCost += 4.5

      const ng = curG + stepCost
      const existing = tableGet(k)
      if (existing >= 0) {
        if (nodeClosed[existing] || ng >= nodeG[existing]) continue
        nodeG[existing] = ng
        nodeF[existing] = ng + heur(nx, ny, nz)
        nodeParent[existing] = cur
        pushHeap(existing)
      } else if (count < MAX_NODES - 1) {
        const idx = count++
        nodeKey[idx] = k
        nodeX[idx] = nx
        nodeY[idx] = ny
        nodeZ[idx] = nz
        nodeG[idx] = ng
        nodeF[idx] = ng + heur(nx, ny, nz)
        nodeParent[idx] = cur
        nodeClosed[idx] = 0
        tableSet(k, idx)
        pushHeap(idx)
      }
    }
  }

  if (bestNode === 0) return []
  const rev: Vec3[] = []
  let cur = bestNode
  while (cur > 0) {
    rev.push({ x: nodeX[cur] + 0.5, y: nodeY[cur], z: nodeZ[cur] + 0.5 })
    cur = nodeParent[cur]
  }
  rev.reverse()
  return rev
}
