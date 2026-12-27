// GRAINS — pure TypeScript falling-sand cellular automata engine for DominikOS.
// ZERO DOM, ZERO React, ZERO browser globals. Deterministic with optional 32-bit LCG seed.
// Zero per-frame heap allocations inside step() and renderToBuffer().

import {
  GRID_W,
  GRID_H,
  CELL_COUNT,
  CHUNK,
  CHUNKS_X,
  CHUNKS_Y,
  NUM_CHUNKS,
  MAX_UNDO,
  MAT,
  MAT_COUNT,
  PALETTE,
  BURN_PALETTE,
  type MaterialId,
  type GrainsEvent,
  type GrainsState,
} from './materials';
import { loadScene, type SceneId } from './scenes';

export {
  GRID_W,
  GRID_H,
  CELL_COUNT,
  CHUNK,
  CHUNKS_X,
  CHUNKS_Y,
  NUM_CHUNKS,
  MAX_UNDO,
  MAT,
  MAT_COUNT,
  MAT_INFO,
  PALETTE,
  packRgba,
  type MaterialId,
  type MaterialCategory,
  type MaterialMeta,
  type UndoSnapshot,
  type GrainsEventType,
  type GrainsEvent,
  type GrainsState,
} from './materials';
export { SCENES, loadScene, type SceneId, type SceneMeta } from './scenes';

// Precomputed 4-neighbor orthogonal offsets
const DX4 = [0, 0, -1, 1];
const DY4 = [-1, 1, 0, 0];

// ---------------------------------- RNG -----------------------------------

function randInt(state: GrainsState, bound: number): number {
  if (bound <= 0) return 0;
  if (!state.seeded) return Math.floor(Math.random() * bound);
  state.rng = (state.rng * 1664525 + 1013904223) >>> 0;
  return (state.rng >>> 16) % bound;
}

function randBit(state: GrainsState): number {
  if (!state.seeded) return Math.random() < 0.5 ? 0 : 1;
  state.rng = (state.rng * 1664525 + 1013904223) >>> 0;
  return (state.rng >>> 16) & 1;
}

function defaultAux(state: GrainsState, mat: MaterialId): number {
  if (mat === MAT.FIRE) return 24 + randInt(state, 22);
  if (mat === MAT.STEAM) return 110 + randInt(state, 70);
  return 0;
}

// ----------------------------- awake chunks -------------------------------

/** Mark chunk containing (x, y) — plus adjacent boundary/corner chunks — awake for next tick. */
export function wakeCell(state: GrainsState, x: number, y: number): void {
  if (x < 0 || x >= GRID_W || y < 0 || y >= GRID_H) return;
  const cx = x >> 4;
  const cy = y >> 4;
  const next = state.awakeNext;
  next[cy * CHUNKS_X + cx] = 1;

  const lx = x & 15;
  const ly = y & 15;
  const left = lx === 0 && cx > 0;
  const right = lx === 15 && cx + 1 < CHUNKS_X;
  const up = ly === 0 && cy > 0;
  const down = ly === 15 && cy + 1 < CHUNKS_Y;

  if (left) next[cy * CHUNKS_X + (cx - 1)] = 1;
  else if (right) next[cy * CHUNKS_X + (cx + 1)] = 1;

  if (up) next[(cy - 1) * CHUNKS_X + cx] = 1;
  else if (down) next[(cy + 1) * CHUNKS_X + cx] = 1;

  if (left && up) next[(cy - 1) * CHUNKS_X + (cx - 1)] = 1;
  else if (right && up) next[(cy - 1) * CHUNKS_X + (cx + 1)] = 1;
  else if (left && down) next[(cy + 1) * CHUNKS_X + (cx - 1)] = 1;
  else if (right && down) next[(cy + 1) * CHUNKS_X + (cx + 1)] = 1;
}

/** Wake all chunks in the grid. */
export function wakeAll(state: GrainsState): void {
  state.awakeNext.fill(1);
}

// -------------------------- lifecycle & editing ---------------------------

/** Create a fresh GRAINS simulation state (empty unless `sceneId` is specified). */
export function newGame(seed?: number, sceneId?: SceneId): GrainsState {
  const state: GrainsState = {
    mat: new Uint8Array(CELL_COUNT),
    aux: new Uint8Array(CELL_COUNT),
    shade: new Uint8Array(CELL_COUNT),
    stamp: new Uint8Array(CELL_COUNT),
    awakeCurr: new Uint8Array(NUM_CHUNKS),
    awakeNext: new Uint8Array(NUM_CHUNKS),
    pixels: new Uint32Array(CELL_COUNT),
    undoStack: [],
    tick: 0,
    awakeCount: 0,
    reactions: 0,
    seed: seed ?? 0,
    rng: (seed ?? 0) >>> 0,
    seeded: seed !== undefined,
  };
  if (sceneId !== undefined) {
    loadScene(state, sceneId);
  }
  return state;
}

/** Reset state cleanly; preserves seed config and optional scene. */
export function restart(state: GrainsState, seed?: number, sceneId?: SceneId): void {
  const useSeed = seed !== undefined ? seed : state.seeded ? state.seed : undefined;
  state.mat.fill(0);
  state.aux.fill(0);
  state.shade.fill(0);
  state.stamp.fill(0);
  state.awakeCurr.fill(0);
  state.awakeNext.fill(0);
  state.undoStack.length = 0;
  state.tick = 0;
  state.awakeCount = 0;
  state.reactions = 0;
  state.seed = useSeed ?? 0;
  state.rng = (useSeed ?? 0) >>> 0;
  state.seeded = useSeed !== undefined;
  if (sceneId !== undefined) {
    loadScene(state, sceneId);
  }
}

/** Push a snapshot of mat/aux/shade onto the bounded undo stack (max 16). */
export function pushUndo(state: GrainsState): void {
  if (state.undoStack.length >= MAX_UNDO) {
    state.undoStack.shift();
  }
  state.undoStack.push({
    mat: new Uint8Array(state.mat),
    aux: new Uint8Array(state.aux),
    shade: new Uint8Array(state.shade),
  });
}

/** Restore the most recent undo snapshot. Returns false if stack is empty. */
export function undo(state: GrainsState): boolean {
  const snap = state.undoStack.pop();
  if (!snap) return false;
  state.mat.set(snap.mat);
  state.aux.set(snap.aux);
  state.shade.set(snap.shade);
  state.stamp.fill(0);
  wakeAll(state);
  return true;
}

/** Clear the grid after automatically pushing an undo snapshot. */
export function clear(state: GrainsState): void {
  pushUndo(state);
  state.mat.fill(0);
  state.aux.fill(0);
  state.shade.fill(0);
  state.stamp.fill(0);
  state.awakeCurr.fill(0);
  state.awakeNext.fill(0);
  state.awakeCount = 0;
}

/** Directly set one grid cell and wake its chunk. */
export function setCell(
  state: GrainsState,
  x: number,
  y: number,
  mat: MaterialId,
  auxVal?: number,
): void {
  if (x < 0 || x >= GRID_W || y < 0 || y >= GRID_H) return;
  const idx = y * GRID_W + x;
  state.mat[idx] = mat;
  state.aux[idx] = auxVal !== undefined ? auxVal : defaultAux(state, mat);
  state.shade[idx] = mat === MAT.EMPTY ? 0 : randInt(state, 4);
  wakeCell(state, x, y);
}

/** Read material ID at (x, y); returns EMPTY if out of bounds. */
export function getCell(state: GrainsState, x: number, y: number): MaterialId {
  if (x < 0 || x >= GRID_W || y < 0 || y >= GRID_H) return MAT.EMPTY;
  return state.mat[y * GRID_W + x] as MaterialId;
}

/** Paint a circular brush stamp at (cx, cy). Radius <= 0 paints a single pixel. */
export function paintCircle(
  state: GrainsState,
  cx: number,
  cy: number,
  radius: number,
  mat: MaterialId,
): void {
  const ix = Math.round(cx);
  const iy = Math.round(cy);
  const r = Math.max(0, Math.floor(radius));
  const r2 = r * r;

  const minX = Math.max(0, ix - r);
  const maxX = Math.min(GRID_W - 1, ix + r);
  const minY = Math.max(0, iy - r);
  const maxY = Math.min(GRID_H - 1, iy + r);

  for (let y = minY; y <= maxY; y++) {
    const dy = y - iy;
    for (let x = minX; x <= maxX; x++) {
      const dx = x - ix;
      if (dx * dx + dy * dy > r2) continue;
      const idx = y * GRID_W + x;
      const cur = state.mat[idx];
      if (mat === MAT.EMPTY) {
        if (cur !== MAT.EMPTY) {
          state.mat[idx] = MAT.EMPTY;
          state.aux[idx] = 0;
          state.shade[idx] = 0;
          wakeCell(state, x, y);
        }
        continue;
      }
      // Protect existing WALL unless painting WALL or EMPTY
      if (cur === MAT.WALL && mat !== MAT.WALL) continue;
      // Paint into empty/gas cells, or allow WALL and FIRE brushes to place over non-wall material
      if (cur === MAT.EMPTY || cur === MAT.FIRE || cur === MAT.STEAM || mat === MAT.WALL || mat === MAT.FIRE) {
        state.mat[idx] = mat;
        state.aux[idx] = defaultAux(state, mat);
        state.shade[idx] = randInt(state, 4);
        wakeCell(state, x, y);
      }
    }
  }
}

/** Paint a continuous Bresenham stroke of circles from (x0, y0) to (x1, y1). */
export function paintStroke(
  state: GrainsState,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  mat: MaterialId,
  radius: number,
): void {
  let px = Math.round(x0);
  let py = Math.round(y0);
  const tx = Math.round(x1);
  const ty = Math.round(y1);

  const dx = Math.abs(tx - px);
  const dy = -Math.abs(ty - py);
  const sx = px < tx ? 1 : -1;
  const sy = py < ty ? 1 : -1;
  let err = dx + dy;

  for (;;) {
    paintCircle(state, px, py, radius, mat);
    if (px === tx && py === ty) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      px += sx;
    }
    if (e2 <= dx) {
      err += dx;
      py += sy;
    }
  }
}

// --------------------------- cellular helpers -----------------------------

function moveToEmpty(
  state: GrainsState,
  i1: number,
  x1: number,
  y1: number,
  i2: number,
  x2: number,
  y2: number,
  tickTag: number,
): void {
  state.mat[i2] = state.mat[i1];
  state.aux[i2] = state.aux[i1];
  state.shade[i2] = state.shade[i1];
  state.mat[i1] = MAT.EMPTY;
  state.aux[i1] = 0;
  state.shade[i1] = 0;
  state.stamp[i2] = tickTag;
  wakeCell(state, x1, y1);
  wakeCell(state, x2, y2);
}

function swapCells(
  state: GrainsState,
  i1: number,
  x1: number,
  y1: number,
  i2: number,
  x2: number,
  y2: number,
  tickTag: number,
): void {
  const m = state.mat[i1];
  const a = state.aux[i1];
  const s = state.shade[i1];
  state.mat[i1] = state.mat[i2];
  state.aux[i1] = state.aux[i2];
  state.shade[i1] = state.shade[i2];
  state.mat[i2] = m;
  state.aux[i2] = a;
  state.shade[i2] = s;
  state.stamp[i1] = tickTag;
  state.stamp[i2] = tickTag;
  wakeCell(state, x1, y1);
  wakeCell(state, x2, y2);
}

function setCellStamped(
  state: GrainsState,
  idx: number,
  x: number,
  y: number,
  mat: MaterialId,
  auxVal: number,
  shadeVal: number,
  tickTag: number,
): void {
  state.mat[idx] = mat;
  state.aux[idx] = auxVal;
  state.shade[idx] = shadeVal;
  state.stamp[idx] = tickTag;
  wakeCell(state, x, y);
}

function canPowderDisplace(targetMat: number): boolean {
  return (
    targetMat === MAT.EMPTY ||
    targetMat === MAT.WATER ||
    targetMat === MAT.OIL ||
    targetMat === MAT.ACID ||
    targetMat === MAT.FIRE ||
    targetMat === MAT.STEAM
  );
}

function canWaterDisplace(targetMat: number): boolean {
  return (
    targetMat === MAT.EMPTY ||
    targetMat === MAT.OIL ||
    targetMat === MAT.FIRE ||
    targetMat === MAT.STEAM
  );
}

function canAcidDisplace(targetMat: number): boolean {
  return (
    targetMat === MAT.EMPTY ||
    targetMat === MAT.WATER ||
    targetMat === MAT.OIL ||
    targetMat === MAT.FIRE ||
    targetMat === MAT.STEAM
  );
}

function canOilDisplace(targetMat: number): boolean {
  return targetMat === MAT.EMPTY || targetMat === MAT.FIRE || targetMat === MAT.STEAM;
}

function isCorrodibleByAcid(m: number): boolean {
  return (
    m === MAT.SAND ||
    m === MAT.WOOD ||
    m === MAT.PLANT ||
    m === MAT.STONE ||
    m === MAT.SALT ||
    m === MAT.ICE ||
    m === MAT.SEED ||
    m === MAT.GUNPOWDER
  );
}

function tryPowderFall(
  state: GrainsState,
  idx: number,
  x: number,
  y: number,
  tickTag: number,
): boolean {
  if (y + 1 >= GRID_H) return false;
  const downIdx = idx + GRID_W;
  const downMat = state.mat[downIdx];
  if (downMat === MAT.EMPTY) {
    moveToEmpty(state, idx, x, y, downIdx, x, y + 1, tickTag);
    return true;
  }
  if (canPowderDisplace(downMat)) {
    swapCells(state, idx, x, y, downIdx, x, y + 1, tickTag);
    return true;
  }

  const firstLeft = randBit(state) === 0;
  const d1 = firstLeft ? -1 : 1;
  const d2 = -d1;

  const nx1 = x + d1;
  if (nx1 >= 0 && nx1 < GRID_W) {
    const diag1 = downIdx + d1;
    const dm1 = state.mat[diag1];
    if (dm1 === MAT.EMPTY) {
      moveToEmpty(state, idx, x, y, diag1, nx1, y + 1, tickTag);
      return true;
    }
    if (canPowderDisplace(dm1)) {
      swapCells(state, idx, x, y, diag1, nx1, y + 1, tickTag);
      return true;
    }
  }

  const nx2 = x + d2;
  if (nx2 >= 0 && nx2 < GRID_W) {
    const diag2 = downIdx + d2;
    const dm2 = state.mat[diag2];
    if (dm2 === MAT.EMPTY) {
      moveToEmpty(state, idx, x, y, diag2, nx2, y + 1, tickTag);
      return true;
    }
    if (canPowderDisplace(dm2)) {
      swapCells(state, idx, x, y, diag2, nx2, y + 1, tickTag);
      return true;
    }
  }
  return false;
}

function tryDisperseHoriz(
  state: GrainsState,
  idx: number,
  x: number,
  y: number,
  maxDist: number,
  tickTag: number,
): boolean {
  const mat = state.mat;
  const dir1 = randBit(state) === 0 ? -1 : 1;
  const dir2 = -dir1;

  let bestX = -1;
  let bestIdx = -1;
  for (let s = 1; s <= maxDist; s++) {
    const tx = x + s * dir1;
    if (tx < 0 || tx >= GRID_W) break;
    const tIdx = y * GRID_W + tx;
    if (mat[tIdx] !== MAT.EMPTY) break;
    bestX = tx;
    bestIdx = tIdx;
  }
  if (bestIdx >= 0) {
    moveToEmpty(state, idx, x, y, bestIdx, bestX, y, tickTag);
    return true;
  }

  for (let s = 1; s <= maxDist; s++) {
    const tx = x + s * dir2;
    if (tx < 0 || tx >= GRID_W) break;
    const tIdx = y * GRID_W + tx;
    if (mat[tIdx] !== MAT.EMPTY) break;
    bestX = tx;
    bestIdx = tIdx;
  }
  if (bestIdx >= 0) {
    moveToEmpty(state, idx, x, y, bestIdx, bestX, y, tickTag);
    return true;
  }

  return false;
}

function explodeAt(state: GrainsState, cx: number, cy: number, tickTag: number): void {
  const r = 6;
  const r2 = r * r;
  const minY = Math.max(0, cy - r);
  const maxY = Math.min(GRID_H - 1, cy + r);
  const minX = Math.max(0, cx - r);
  const maxX = Math.min(GRID_W - 1, cx + r);

  for (let y = minY; y <= maxY; y++) {
    const dy = y - cy;
    for (let x = minX; x <= maxX; x++) {
      const dx = x - cx;
      const dist2 = dx * dx + dy * dy;
      if (dist2 > r2) continue;
      const idx = y * GRID_W + x;
      const cur = state.mat[idx];
      if (cur === MAT.WALL) continue;
      // Inner core leaves occasional empty blast pocket; outer ring roars with fire
      if (dist2 <= 4 && randInt(state, 100) < 30) {
        setCellStamped(state, idx, x, y, MAT.EMPTY, 0, 0, tickTag);
      } else {
        setCellStamped(
          state,
          idx,
          x,
          y,
          MAT.FIRE,
          18 + randInt(state, 26),
          randInt(state, 4),
          tickTag,
        );
      }
    }
  }
}

function countIceNeighbors8(mat: Uint8Array, x: number, y: number): number {
  let count = 0;
  for (let dy = -1; dy <= 1; dy++) {
    const ny = y + dy;
    if (ny < 0 || ny >= GRID_H) continue;
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = x + dx;
      if (nx < 0 || nx >= GRID_W) continue;
      if (mat[ny * GRID_W + nx] === MAT.ICE) count++;
    }
  }
  return count;
}

function countPlantNeighbors8(mat: Uint8Array, x: number, y: number): number {
  let count = 0;
  for (let dy = -1; dy <= 1; dy++) {
    const ny = y + dy;
    if (ny < 0 || ny >= GRID_H) continue;
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = x + dx;
      if (nx < 0 || nx >= GRID_W) continue;
      if (mat[ny * GRID_W + nx] === MAT.PLANT) count++;
    }
  }
  return count;
}

// ------------------------------- main step --------------------------------

/**
 * Advance simulation by 1 tick.
 * Zero heap allocations in the cell loop; throttled/aggregated events pushed to `events`.
 */
export function step(state: GrainsState, events: GrainsEvent[]): void {
  state.tick += 1;
  const tickTag = ((state.tick - 1) % 255) + 1;
  if (tickTag === 1) {
    state.stamp.fill(0);
  }

  // Swap awakeNext -> awakeCurr, zero new awakeNext
  const prevCurr = state.awakeCurr;
  state.awakeCurr = state.awakeNext;
  state.awakeNext = prevCurr;
  state.awakeNext.fill(0);

  const awakeCurr = state.awakeCurr;
  const mat = state.mat;
  const aux = state.aux;
  const stamp = state.stamp;
  const leftToRight = (state.tick & 1) === 0;

  let chunksProcessed = 0;

  // Aggregated per-tick event counters (zero-allocation event throttling)
  let sizzleCount = 0;
  let sizzleX = 0;
  let sizzleY = 0;
  let explodeCount = 0;
  let explodeX = 0;
  let explodeY = 0;
  let fizzCount = 0;
  let fizzX = 0;
  let fizzY = 0;
  let igniteCount = 0;
  let igniteX = 0;
  let igniteY = 0;
  let sproutCount = 0;
  let sproutX = 0;
  let sproutY = 0;
  let dissolveCount = 0;
  let dissolveX = 0;
  let dissolveY = 0;

  // Bottom-to-top chunk scan
  for (let cy = CHUNKS_Y - 1; cy >= 0; cy--) {
    const yStart = cy * CHUNK;
    const yEnd = Math.min(GRID_H - 1, yStart + CHUNK - 1);
    const rowChunkOffset = cy * CHUNKS_X;

    for (let cxStep = 0; cxStep < CHUNKS_X; cxStep++) {
      const cx = leftToRight ? cxStep : CHUNKS_X - 1 - cxStep;
      if (awakeCurr[rowChunkOffset + cx] === 0) continue;
      chunksProcessed++;

      const xStart = cx * CHUNK;
      const xEnd = Math.min(GRID_W - 1, xStart + CHUNK - 1);

      for (let y = yEnd; y >= yStart; y--) {
        const rowBase = y * GRID_W;
        for (let x = leftToRight ? xStart : xEnd; leftToRight ? x <= xEnd : x >= xStart; leftToRight ? x++ : x--) {
          const idx = rowBase + x;
          const m = mat[idx];
          if (m === MAT.EMPTY || m === MAT.WALL || m === MAT.STONE) continue;
          if (stamp[idx] === tickTag) continue;
          stamp[idx] = tickTag;

          switch (m) {
            case MAT.SAND: {
              tryPowderFall(state, idx, x, y, tickTag);
              break;
            }

            case MAT.SALT: {
              let reacted = false;
              let nearReactant = false;
              for (let k = 0; k < 4; k++) {
                const nx = x + DX4[k];
                const ny = y + DY4[k];
                if (nx < 0 || nx >= GRID_W || ny < 0 || ny >= GRID_H) continue;
                const nIdx = ny * GRID_W + nx;
                const nm = mat[nIdx];
                if (nm === MAT.WATER) {
                  nearReactant = true;
                  if (randInt(state, 100) < 5) {
                    setCellStamped(state, idx, x, y, MAT.WATER, 0, randInt(state, 4), tickTag);
                    dissolveCount++;
                    dissolveX = x;
                    dissolveY = y;
                    state.reactions++;
                    reacted = true;
                    break;
                  }
                } else if (nm === MAT.ICE) {
                  nearReactant = true;
                  if (randInt(state, 100) < 5) {
                    setCellStamped(state, nIdx, nx, ny, MAT.WATER, 0, randInt(state, 4), tickTag);
                    state.reactions++;
                  }
                }
              }
              if (reacted) break;
              if (!tryPowderFall(state, idx, x, y, tickTag) && nearReactant) {
                wakeCell(state, x, y);
              }
              break;
            }

            case MAT.GUNPOWDER: {
              let detonated = false;
              for (let k = 0; k < 4; k++) {
                const nx = x + DX4[k];
                const ny = y + DY4[k];
                if (nx < 0 || nx >= GRID_W || ny < 0 || ny >= GRID_H) continue;
                const nm = mat[ny * GRID_W + nx];
                if (nm === MAT.FIRE || nm === MAT.LAVA) {
                  explodeAt(state, x, y, tickTag);
                  explodeCount++;
                  explodeX = x;
                  explodeY = y;
                  state.reactions++;
                  detonated = true;
                  break;
                }
              }
              if (!detonated) {
                tryPowderFall(state, idx, x, y, tickTag);
              }
              break;
            }

            case MAT.SEED: {
              let changed = false;
              for (let k = 0; k < 4; k++) {
                const nx = x + DX4[k];
                const ny = y + DY4[k];
                if (nx < 0 || nx >= GRID_W || ny < 0 || ny >= GRID_H) continue;
                const nIdx = ny * GRID_W + nx;
                const nm = mat[nIdx];
                if (nm === MAT.FIRE || nm === MAT.LAVA) {
                  setCellStamped(state, idx, x, y, MAT.FIRE, 20 + randInt(state, 16), randInt(state, 4), tickTag);
                  igniteCount++;
                  igniteX = x;
                  igniteY = y;
                  state.reactions++;
                  changed = true;
                  break;
                }
                if (nm === MAT.WATER) {
                  setCellStamped(state, idx, x, y, MAT.PLANT, 10 + randInt(state, 7), randInt(state, 4), tickTag);
                  setCellStamped(state, nIdx, nx, ny, MAT.EMPTY, 0, 0, tickTag);
                  sproutCount++;
                  sproutX = x;
                  sproutY = y;
                  state.reactions++;
                  changed = true;
                  break;
                }
              }
              if (!changed) {
                tryPowderFall(state, idx, x, y, tickTag);
              }
              break;
            }

            case MAT.WATER: {
              let consumed = false;
              for (let k = 0; k < 4; k++) {
                const nx = x + DX4[k];
                const ny = y + DY4[k];
                if (nx < 0 || nx >= GRID_W || ny < 0 || ny >= GRID_H) continue;
                const nIdx = ny * GRID_W + nx;
                const nm = mat[nIdx];
                if (nm === MAT.LAVA) {
                  setCellStamped(state, nIdx, nx, ny, MAT.STONE, 0, randInt(state, 4), tickTag);
                  setCellStamped(state, idx, x, y, MAT.STEAM, 105 + randInt(state, 65), randInt(state, 4), tickTag);
                  sizzleCount++;
                  sizzleX = x;
                  sizzleY = y;
                  state.reactions++;
                  consumed = true;
                  break;
                }
                if (nm === MAT.FIRE) {
                  setCellStamped(state, nIdx, nx, ny, MAT.STEAM, 90 + randInt(state, 55), randInt(state, 4), tickTag);
                  sizzleCount++;
                  sizzleX = x;
                  sizzleY = y;
                  state.reactions++;
                  if (randInt(state, 100) < 25) {
                    setCellStamped(state, idx, x, y, MAT.STEAM, 90 + randInt(state, 55), randInt(state, 4), tickTag);
                    consumed = true;
                    break;
                  }
                }
              }
              if (consumed) break;

              if (y + 1 < GRID_H) {
                const downIdx = idx + GRID_W;
                const dm = mat[downIdx];
                if (dm === MAT.EMPTY) {
                  moveToEmpty(state, idx, x, y, downIdx, x, y + 1, tickTag);
                  break;
                }
                if (canWaterDisplace(dm)) {
                  swapCells(state, idx, x, y, downIdx, x, y + 1, tickTag);
                  break;
                }
                const firstLeft = randBit(state) === 0;
                const d1 = firstLeft ? -1 : 1;
                const d2 = -d1;
                let moved = false;
                for (let attempt = 0; attempt < 2; attempt++) {
                  const d = attempt === 0 ? d1 : d2;
                  const nx = x + d;
                  if (nx >= 0 && nx < GRID_W) {
                    const diagIdx = downIdx + d;
                    const diagM = mat[diagIdx];
                    if (diagM === MAT.EMPTY) {
                      moveToEmpty(state, idx, x, y, diagIdx, nx, y + 1, tickTag);
                      moved = true;
                      break;
                    }
                    if (canWaterDisplace(diagM)) {
                      swapCells(state, idx, x, y, diagIdx, nx, y + 1, tickTag);
                      moved = true;
                      break;
                    }
                  }
                }
                if (moved) break;
              }
              tryDisperseHoriz(state, idx, x, y, 5, tickTag);
              break;
            }

            case MAT.OIL: {
              let ignited = false;
              for (let k = 0; k < 4; k++) {
                const nx = x + DX4[k];
                const ny = y + DY4[k];
                if (nx < 0 || nx >= GRID_W || ny < 0 || ny >= GRID_H) continue;
                const nm = mat[ny * GRID_W + nx];
                if (nm === MAT.FIRE || nm === MAT.LAVA) {
                  setCellStamped(state, idx, x, y, MAT.FIRE, 28 + randInt(state, 20), randInt(state, 4), tickTag);
                  igniteCount++;
                  igniteX = x;
                  igniteY = y;
                  state.reactions++;
                  ignited = true;
                  break;
                }
              }
              if (ignited) break;

              // Buoyancy under denser liquids
              if (y > 0) {
                const upIdx = idx - GRID_W;
                const um = mat[upIdx];
                if (um === MAT.WATER || um === MAT.ACID) {
                  swapCells(state, idx, x, y, upIdx, x, y - 1, tickTag);
                  break;
                }
              }

              if (y + 1 < GRID_H) {
                const downIdx = idx + GRID_W;
                const dm = mat[downIdx];
                if (dm === MAT.EMPTY) {
                  moveToEmpty(state, idx, x, y, downIdx, x, y + 1, tickTag);
                  break;
                }
                if (canOilDisplace(dm)) {
                  swapCells(state, idx, x, y, downIdx, x, y + 1, tickTag);
                  break;
                }
                const firstLeft = randBit(state) === 0;
                const d1 = firstLeft ? -1 : 1;
                const d2 = -d1;
                let moved = false;
                for (let attempt = 0; attempt < 2; attempt++) {
                  const d = attempt === 0 ? d1 : d2;
                  const nx = x + d;
                  if (nx >= 0 && nx < GRID_W) {
                    const diagIdx = downIdx + d;
                    const diagM = mat[diagIdx];
                    if (diagM === MAT.EMPTY) {
                      moveToEmpty(state, idx, x, y, diagIdx, nx, y + 1, tickTag);
                      moved = true;
                      break;
                    }
                    if (canOilDisplace(diagM)) {
                      swapCells(state, idx, x, y, diagIdx, nx, y + 1, tickTag);
                      moved = true;
                      break;
                    }
                  }
                }
                if (moved) break;
              }
              tryDisperseHoriz(state, idx, x, y, 4, tickTag);
              break;
            }

            case MAT.ACID: {
              let corroded = false;
              let nearTarget = false;
              for (let k = 0; k < 4; k++) {
                const nx = x + DX4[k];
                const ny = y + DY4[k];
                if (nx < 0 || nx >= GRID_W || ny < 0 || ny >= GRID_H) continue;
                const nIdx = ny * GRID_W + nx;
                const nm = mat[nIdx];
                if (isCorrodibleByAcid(nm)) {
                  nearTarget = true;
                  const chance = nm === MAT.STONE ? 8 : nm === MAT.WOOD || nm === MAT.PLANT ? 14 : 22;
                  if (randInt(state, 100) < chance) {
                    setCellStamped(state, nIdx, nx, ny, MAT.EMPTY, 0, 0, tickTag);
                    setCellStamped(state, idx, x, y, MAT.EMPTY, 0, 0, tickTag);
                    fizzCount++;
                    fizzX = x;
                    fizzY = y;
                    state.reactions++;
                    corroded = true;
                    break;
                  }
                }
              }
              if (corroded) break;

              let moved = false;
              if (y + 1 < GRID_H) {
                const downIdx = idx + GRID_W;
                const dm = mat[downIdx];
                if (dm === MAT.EMPTY) {
                  moveToEmpty(state, idx, x, y, downIdx, x, y + 1, tickTag);
                  moved = true;
                } else if (canAcidDisplace(dm)) {
                  swapCells(state, idx, x, y, downIdx, x, y + 1, tickTag);
                  moved = true;
                } else {
                  const firstLeft = randBit(state) === 0;
                  const d1 = firstLeft ? -1 : 1;
                  const d2 = -d1;
                  for (let attempt = 0; attempt < 2; attempt++) {
                    const d = attempt === 0 ? d1 : d2;
                    const nx = x + d;
                    if (nx >= 0 && nx < GRID_W) {
                      const diagIdx = downIdx + d;
                      const diagM = mat[diagIdx];
                      if (diagM === MAT.EMPTY) {
                        moveToEmpty(state, idx, x, y, diagIdx, nx, y + 1, tickTag);
                        moved = true;
                        break;
                      }
                      if (canAcidDisplace(diagM)) {
                        swapCells(state, idx, x, y, diagIdx, nx, y + 1, tickTag);
                        moved = true;
                        break;
                      }
                    }
                  }
                }
              }
              if (!moved) {
                moved = tryDisperseHoriz(state, idx, x, y, 4, tickTag);
              }
              if (!moved && nearTarget) {
                wakeCell(state, x, y);
              }
              break;
            }

            case MAT.LAVA: {
              let reacted = false;
              for (let k = 0; k < 4; k++) {
                const nx = x + DX4[k];
                const ny = y + DY4[k];
                if (nx < 0 || nx >= GRID_W || ny < 0 || ny >= GRID_H) continue;
                const nIdx = ny * GRID_W + nx;
                const nm = mat[nIdx];
                if (nm === MAT.WATER) {
                  setCellStamped(state, nIdx, nx, ny, MAT.STEAM, 110 + randInt(state, 60), randInt(state, 4), tickTag);
                  setCellStamped(state, idx, x, y, MAT.STONE, 0, randInt(state, 4), tickTag);
                  sizzleCount++;
                  sizzleX = x;
                  sizzleY = y;
                  state.reactions++;
                  reacted = true;
                  break;
                }
                if (nm === MAT.ICE) {
                  setCellStamped(state, nIdx, nx, ny, MAT.STEAM, 100 + randInt(state, 60), randInt(state, 4), tickTag);
                  sizzleCount++;
                  sizzleX = x;
                  sizzleY = y;
                  state.reactions++;
                  if (randInt(state, 100) < 35) {
                    setCellStamped(state, idx, x, y, MAT.STONE, 0, randInt(state, 4), tickTag);
                    reacted = true;
                    break;
                  }
                }
                if (nm === MAT.GUNPOWDER) {
                  explodeAt(state, nx, ny, tickTag);
                  explodeCount++;
                  explodeX = nx;
                  explodeY = ny;
                  state.reactions++;
                  break;
                }
                if (nm === MAT.OIL || nm === MAT.PLANT || nm === MAT.SEED) {
                  setCellStamped(state, nIdx, nx, ny, MAT.FIRE, 26 + randInt(state, 20), randInt(state, 4), tickTag);
                  igniteCount++;
                  igniteX = nx;
                  igniteY = ny;
                  state.reactions++;
                } else if (nm === MAT.WOOD && aux[nIdx] === 0 && randInt(state, 100) < 35) {
                  aux[nIdx] = 85 + randInt(state, 70);
                  wakeCell(state, nx, ny);
                  igniteCount++;
                  igniteX = nx;
                  igniteY = ny;
                  state.reactions++;
                }
              }
              if (reacted) break;

              // Viscous magma flow
              if (y + 1 < GRID_H) {
                const downIdx = idx + GRID_W;
                const dm = mat[downIdx];
                if (dm === MAT.EMPTY || dm === MAT.FIRE || dm === MAT.STEAM) {
                  if (randInt(state, 100) < 65) {
                    if (dm === MAT.EMPTY) moveToEmpty(state, idx, x, y, downIdx, x, y + 1, tickTag);
                    else swapCells(state, idx, x, y, downIdx, x, y + 1, tickTag);
                  } else {
                    wakeCell(state, x, y);
                  }
                  break;
                }
                const firstLeft = randBit(state) === 0;
                const d1 = firstLeft ? -1 : 1;
                const d2 = -d1;
                let moved = false;
                for (let attempt = 0; attempt < 2; attempt++) {
                  const d = attempt === 0 ? d1 : d2;
                  const nx = x + d;
                  if (nx >= 0 && nx < GRID_W) {
                    const diagIdx = downIdx + d;
                    if (mat[diagIdx] === MAT.EMPTY) {
                      if (randInt(state, 100) < 55) {
                        moveToEmpty(state, idx, x, y, diagIdx, nx, y + 1, tickTag);
                      } else {
                        wakeCell(state, x, y);
                      }
                      moved = true;
                      break;
                    }
                  }
                }
                if (moved) break;
              }
              if (randInt(state, 100) < 40) {
                tryDisperseHoriz(state, idx, x, y, 2, tickTag);
              } else {
                // Only keep awake if horizontal empty neighbor exists to ooze into
                if ((x > 0 && mat[idx - 1] === MAT.EMPTY) || (x + 1 < GRID_W && mat[idx + 1] === MAT.EMPTY)) {
                  wakeCell(state, x, y);
                }
              }
              break;
            }

            case MAT.PLANT: {
              let burned = false;
              let nearWater = false;
              for (let k = 0; k < 4; k++) {
                const nx = x + DX4[k];
                const ny = y + DY4[k];
                if (nx < 0 || nx >= GRID_W || ny < 0 || ny >= GRID_H) continue;
                const nIdx = ny * GRID_W + nx;
                const nm = mat[nIdx];
                if (nm === MAT.FIRE || nm === MAT.LAVA) {
                  if (nm === MAT.LAVA || randInt(state, 100) < 25) {
                    setCellStamped(state, idx, x, y, MAT.FIRE, 22 + randInt(state, 18), randInt(state, 4), tickTag);
                    igniteCount++;
                    igniteX = x;
                    igniteY = y;
                    state.reactions++;
                    burned = true;
                    break;
                  }
                } else if (nm === MAT.WATER) {
                  nearWater = true;
                  if (randInt(state, 100) < 6) {
                    setCellStamped(state, nIdx, nx, ny, MAT.PLANT, 4 + randInt(state, 5), randInt(state, 4), tickTag);
                    sproutCount++;
                    sproutX = nx;
                    sproutY = ny;
                    state.reactions++;
                  }
                }
              }
              if (burned) break;
              if (nearWater) wakeCell(state, x, y);

              // Directional shoot growth from stored growth energy
              const energy = aux[idx];
              if (energy > 0) {
                if (randInt(state, 100) < 22) {
                  const roll = randInt(state, 100);
                  let gx = x;
                  let gy = y - 1;
                  if (roll >= 60 && roll < 90) {
                    gx = x + (randBit(state) === 0 ? -1 : 1);
                    gy = y - 1;
                  } else if (roll >= 90) {
                    gx = x + (randBit(state) === 0 ? -1 : 1);
                    gy = y;
                  }
                  if (gx >= 0 && gx < GRID_W && gy >= 0 && gy < GRID_H) {
                    const gIdx = gy * GRID_W + gx;
                    if (mat[gIdx] === MAT.EMPTY && countPlantNeighbors8(mat, gx, gy) <= 2) {
                      setCellStamped(state, gIdx, gx, gy, MAT.PLANT, energy - 1, randInt(state, 4), tickTag);
                      aux[idx] = 0;
                      sproutCount++;
                      sproutX = gx;
                      sproutY = gy;
                      state.reactions++;
                    } else {
                      aux[idx] = energy - 1;
                    }
                  } else {
                    aux[idx] = 0;
                  }
                }
                if (aux[idx] > 0) {
                  wakeCell(state, x, y);
                }
              }
              break;
            }

            case MAT.WOOD: {
              const fuel = aux[idx];
              if (fuel === 0) {
                for (let k = 0; k < 4; k++) {
                  const nx = x + DX4[k];
                  const ny = y + DY4[k];
                  if (nx < 0 || nx >= GRID_W || ny < 0 || ny >= GRID_H) continue;
                  const nm = mat[ny * GRID_W + nx];
                  if ((nm === MAT.FIRE && randInt(state, 100) < 10) || (nm === MAT.LAVA && randInt(state, 100) < 35)) {
                    aux[idx] = 80 + randInt(state, 80);
                    wakeCell(state, x, y);
                    igniteCount++;
                    igniteX = x;
                    igniteY = y;
                    state.reactions++;
                    break;
                  }
                }
              } else {
                // Burning timber
                if (fuel <= 1) {
                  setCellStamped(state, idx, x, y, MAT.FIRE, 14 + randInt(state, 10), randInt(state, 4), tickTag);
                  break;
                }
                aux[idx] = fuel - 1;
                wakeCell(state, x, y);
                // Spawn flame above if empty
                if (y > 0 && mat[idx - GRID_W] === MAT.EMPTY && randInt(state, 100) < 14) {
                  setCellStamped(state, idx - GRID_W, x, y - 1, MAT.FIRE, 18 + randInt(state, 18), randInt(state, 4), tickTag);
                }
                // Spread to neighbor wood/oil/plant
                if (randInt(state, 100) < 6) {
                  const k = randInt(state, 4);
                  const nx = x + DX4[k];
                  const ny = y + DY4[k];
                  if (nx >= 0 && nx < GRID_W && ny >= 0 && ny < GRID_H) {
                    const nIdx = ny * GRID_W + nx;
                    const nm = mat[nIdx];
                    if (nm === MAT.WOOD && aux[nIdx] === 0) {
                      aux[nIdx] = 80 + randInt(state, 70);
                      wakeCell(state, nx, ny);
                      state.reactions++;
                    } else if (nm === MAT.OIL || nm === MAT.PLANT) {
                      setCellStamped(state, nIdx, nx, ny, MAT.FIRE, 24 + randInt(state, 18), randInt(state, 4), tickTag);
                      igniteCount++;
                      igniteX = nx;
                      igniteY = ny;
                      state.reactions++;
                    }
                  }
                }
              }
              break;
            }

            case MAT.ICE: {
              let melted = false;
              let nearHeat = false;
              for (let k = 0; k < 4; k++) {
                const nx = x + DX4[k];
                const ny = y + DY4[k];
                if (nx < 0 || nx >= GRID_W || ny < 0 || ny >= GRID_H) continue;
                const nIdx = ny * GRID_W + nx;
                const nm = mat[nIdx];
                if (nm === MAT.FIRE || nm === MAT.LAVA || nm === MAT.STEAM) {
                  nearHeat = true;
                  const meltChance = nm === MAT.LAVA ? 50 : nm === MAT.FIRE ? 18 : 10;
                  if (randInt(state, 100) < meltChance) {
                    setCellStamped(state, idx, x, y, MAT.WATER, 0, randInt(state, 4), tickTag);
                    if (nm === MAT.STEAM) {
                      setCellStamped(state, nIdx, nx, ny, MAT.WATER, 0, randInt(state, 4), tickTag);
                    }
                    state.reactions++;
                    melted = true;
                    break;
                  }
                } else if (nm === MAT.WATER) {
                  if (countIceNeighbors8(mat, nx, ny) >= 3) {
                    wakeCell(state, x, y);
                    if (randInt(state, 1000) < 4) {
                      setCellStamped(state, nIdx, nx, ny, MAT.ICE, 0, randInt(state, 4), tickTag);
                      state.reactions++;
                    }
                  }
                }
              }
              if (!melted && nearHeat) {
                wakeCell(state, x, y);
              }
              break;
            }

            case MAT.FIRE: {
              let life = aux[idx];
              if (life === 0) life = 26;
              life--;
              if (life <= 0) {
                setCellStamped(state, idx, x, y, MAT.EMPTY, 0, 0, tickTag);
                break;
              }
              aux[idx] = life;

              let extinguished = false;
              for (let k = 0; k < 4; k++) {
                const nx = x + DX4[k];
                const ny = y + DY4[k];
                if (nx < 0 || nx >= GRID_W || ny < 0 || ny >= GRID_H) continue;
                const nIdx = ny * GRID_W + nx;
                const nm = mat[nIdx];
                if (nm === MAT.WATER) {
                  setCellStamped(state, idx, x, y, MAT.STEAM, 90 + randInt(state, 55), randInt(state, 4), tickTag);
                  sizzleCount++;
                  sizzleX = x;
                  sizzleY = y;
                  state.reactions++;
                  extinguished = true;
                  break;
                }
                if (nm === MAT.GUNPOWDER) {
                  explodeAt(state, nx, ny, tickTag);
                  explodeCount++;
                  explodeX = nx;
                  explodeY = ny;
                  state.reactions++;
                  extinguished = true;
                  break;
                }
                if (nm === MAT.OIL) {
                  setCellStamped(state, nIdx, nx, ny, MAT.FIRE, 28 + randInt(state, 20), randInt(state, 4), tickTag);
                  igniteCount++;
                  igniteX = nx;
                  igniteY = ny;
                  state.reactions++;
                } else if (nm === MAT.WOOD && aux[nIdx] === 0 && randInt(state, 100) < 12) {
                  aux[nIdx] = 85 + randInt(state, 70);
                  wakeCell(state, nx, ny);
                  igniteCount++;
                  igniteX = nx;
                  igniteY = ny;
                  state.reactions++;
                } else if ((nm === MAT.PLANT || nm === MAT.SEED) && randInt(state, 100) < 22) {
                  setCellStamped(state, nIdx, nx, ny, MAT.FIRE, 22 + randInt(state, 16), randInt(state, 4), tickTag);
                  igniteCount++;
                  igniteX = nx;
                  igniteY = ny;
                  state.reactions++;
                } else if (nm === MAT.ICE && randInt(state, 100) < 15) {
                  setCellStamped(state, nIdx, nx, ny, MAT.WATER, 0, randInt(state, 4), tickTag);
                  state.reactions++;
                }
              }
              if (extinguished) break;

              // Rise erratically
              if (y > 0) {
                const dx = randInt(state, 3) - 1;
                const nx = x + dx;
                if (nx >= 0 && nx < GRID_W) {
                  const upIdx = (y - 1) * GRID_W + nx;
                  const um = mat[upIdx];
                  if (um === MAT.EMPTY) {
                    moveToEmpty(state, idx, x, y, upIdx, nx, y - 1, tickTag);
                    break;
                  }
                  if (um === MAT.STEAM) {
                    swapCells(state, idx, x, y, upIdx, nx, y - 1, tickTag);
                    break;
                  }
                }
                const straightUp = idx - GRID_W;
                if (mat[straightUp] === MAT.EMPTY) {
                  moveToEmpty(state, idx, x, y, straightUp, x, y - 1, tickTag);
                  break;
                }
              }
              wakeCell(state, x, y);
              break;
            }

            case MAT.STEAM: {
              // Check top border or adjacent ICE for immediate condensation
              let hitIce = false;
              for (let k = 0; k < 4; k++) {
                const nx = x + DX4[k];
                const ny = y + DY4[k];
                if (nx < 0 || nx >= GRID_W || ny < 0 || ny >= GRID_H) continue;
                if (mat[ny * GRID_W + nx] === MAT.ICE) {
                  hitIce = true;
                  break;
                }
              }
              if (y === 0 || hitIce) {
                setCellStamped(state, idx, x, y, MAT.WATER, 0, randInt(state, 4), tickTag);
                state.reactions++;
                break;
              }

              let life = aux[idx];
              if (life === 0) life = 110;
              life--;
              if (life <= 0) {
                if (randInt(state, 100) < 45) {
                  setCellStamped(state, idx, x, y, MAT.WATER, 0, randInt(state, 4), tickTag);
                  state.reactions++;
                } else {
                  setCellStamped(state, idx, x, y, MAT.EMPTY, 0, 0, tickTag);
                }
                break;
              }
              aux[idx] = life;

              const dx = randInt(state, 3) - 1;
              const nx = x + dx;
              if (nx >= 0 && nx < GRID_W) {
                const upIdx = (y - 1) * GRID_W + nx;
                if (mat[upIdx] === MAT.EMPTY) {
                  moveToEmpty(state, idx, x, y, upIdx, nx, y - 1, tickTag);
                  break;
                }
              }
              const straightUp = idx - GRID_W;
              if (mat[straightUp] === MAT.EMPTY) {
                moveToEmpty(state, idx, x, y, straightUp, x, y - 1, tickTag);
                break;
              }
              // Sideways drift under ceilings
              const side = x + (randBit(state) === 0 ? -1 : 1);
              if (side >= 0 && side < GRID_W) {
                const sideIdx = y * GRID_W + side;
                if (mat[sideIdx] === MAT.EMPTY) {
                  moveToEmpty(state, idx, x, y, sideIdx, side, y, tickTag);
                  break;
                }
              }
              wakeCell(state, x, y);
              break;
            }
          }
        }
      }
    }
  }

  state.awakeCount = chunksProcessed;

  // Emit throttled, aggregated audio/visual events
  if (sizzleCount > 0) events.push({ type: 'sizzle', count: sizzleCount, x: sizzleX, y: sizzleY });
  if (explodeCount > 0) events.push({ type: 'explode', count: explodeCount, x: explodeX, y: explodeY });
  if (fizzCount > 0) events.push({ type: 'fizz', count: fizzCount, x: fizzX, y: fizzY });
  if (igniteCount > 0) events.push({ type: 'ignite', count: igniteCount, x: igniteX, y: igniteY });
  if (sproutCount > 0) events.push({ type: 'sprout', count: sproutCount, x: sproutX, y: sproutY });
  if (dissolveCount > 0) events.push({ type: 'dissolve', count: dissolveCount, x: dissolveX, y: dissolveY });
}

// ------------------------------ renderer ----------------------------------

/**
 * Render `state` into `state.pixels` (little-endian 0xAABBGGRR) in place.
 * Zero heap allocations.
 */
export function renderToBuffer(state: GrainsState, shimmerEnabled = true): void {
  const mat = state.mat;
  const aux = state.aux;
  const shade = state.shade;
  const pixels = state.pixels;
  const shimmer = shimmerEnabled ? state.tick >> 2 : 0;

  for (let i = 0; i < CELL_COUNT; i++) {
    const m = mat[i];
    if (m === MAT.EMPTY) {
      // Subtle lab backdrop texture
      pixels[i] = PALETTE[i & 3];
      continue;
    }

    let s = shade[i] & 3;
    if (m === MAT.FIRE) {
      const a = aux[i];
      s = a > 30 ? 3 : a > 18 ? 2 : a > 8 ? 1 : 0;
    } else if (m === MAT.WOOD && aux[i] > 0) {
      pixels[i] = BURN_PALETTE[(s + shimmer) & 3];
      continue;
    } else if (m === MAT.WATER || m === MAT.LAVA || m === MAT.ACID) {
      s = (s + shimmer + (i & 3)) & 3;
    }

    pixels[i] = PALETTE[(m << 2) + s];
  }
}

// ------------------------------ telemetry ---------------------------------

/** Count total cells matching `mat`. */
export function countMaterial(state: GrainsState, mat: MaterialId): number {
  let n = 0;
  const arr = state.mat;
  for (let i = 0; i < CELL_COUNT; i++) {
    if (arr[i] === mat) n++;
  }
  return n;
}

/** Count all non-EMPTY cells. */
export function countNonEmpty(state: GrainsState): number {
  let n = 0;
  const arr = state.mat;
  for (let i = 0; i < CELL_COUNT; i++) {
    if (arr[i] !== MAT.EMPTY) n++;
  }
  return n;
}

/** Count distinct active (non-EMPTY) material types currently present in the grid. */
export function materialDiversity(state: GrainsState): number {
  let mask = 0;
  const arr = state.mat;
  for (let i = 0; i < CELL_COUNT; i++) {
    const m = arr[i];
    if (m !== MAT.EMPTY) {
      mask |= 1 << m;
    }
  }
  let count = 0;
  for (let m = 1; m < MAT_COUNT; m++) {
    if ((mask & (1 << m)) !== 0) count++;
  }
  return count;
}
