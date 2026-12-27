// Sled Lines — pure TypeScript Verlet physics engine & spatial hash grid.
// ZERO DOM, ZERO React, ZERO window/document/performance references.
// Deterministic 40 Hz fixed-step simulation with 6 constraint passes and zero per-frame allocations.

export const FIXED_DT = 1 / 40;
export const MAX_DT = 0.1;
export const MAX_STEPS_PER_CALL = 8;
export const ITERATIONS = 6;

export const GRAVITY = 0.175;
export const AIR_DRAG = 0.9994;
export const INITIAL_VX = 0.45;
export const MAX_SPEED = 20;
const MAX_SPEED_SQ = MAX_SPEED * MAX_SPEED;

export const LINE_DEPTH = 10;
export const LINE_EXT = 2.0;
export const MAX_SWEEP_DEPTH = 32;
export const BOOST_ACCEL = 0.38;
export const CELL_SIZE = 32;
const QUERY_PAD = LINE_DEPTH + LINE_EXT + 2;

export const MOUNT_BREAK_RATIO = 0.36;
export const MAX_UNDO = 60;
export const MAX_DECODE_LINES = 8000;
export const MIN_LINE_LEN = 1.5;
/** Falling this far under everything drawn: nothing can catch the sled any more. */
export const FALL_MARGIN = 200;
export const REST_SPEED = 0.6;
export const REST_STEPS = 60;

export const POINT_COUNT = 10;
export const SCARF_COUNT = 5;
export const SCARF_SEG_LEN = 4.2;

/** 0 = normal track, 1 = vermilion boost track, 2 = slate-blue scenery (no collision) */
export type LineKind = 0 | 1 | 2;
export type Mode = 'edit' | 'play';

export interface TrackLineInput {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: LineKind;
  flipped?: boolean;
}

export interface TrackLine {
  id: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: LineKind;
  flipped: boolean;
  dx: number;
  dy: number;
  nx: number;
  ny: number;
  len: number;
  invLen: number;
}

export interface PhysPoint {
  x: number;
  y: number;
  ox: number;
  oy: number;
  friction: number;
}

export interface Stick {
  a: number;
  b: number;
  rest: number;
  stiffness: number;
  active: boolean;
  isMount: boolean;
}

export interface ScarfNode {
  x: number;
  y: number;
  ox: number;
  oy: number;
}

export interface TrackSnapshot {
  lines: TrackLineInput[];
  flagX: number;
  flagY: number;
}

export interface TrackLoadInput extends TrackSnapshot {
  id?: string;
  autoPlay?: boolean;
}

export interface SpatialGrid {
  cells: Map<number, number[]>;
  seenStamp: Int32Array;
  stampId: number;
}

export type GameEvent =
  | { type: 'play'; x: number; y: number }
  | { type: 'stop'; x: number; y: number }
  | { type: 'boost'; x: number; y: number }
  | { type: 'dismount'; x: number; y: number }
  | { type: 'land'; x: number; y: number };

export interface SledState {
  mode: Mode;
  trackId: string;
  flagX: number;
  flagY: number;
  lines: TrackLine[];
  nextLineId: number;
  points: PhysPoint[];
  sticks: Stick[];
  scarf: ScarfNode[];
  mounted: boolean;
  dismountEmitted: boolean;
  boostCooldown: number;
  airborneSteps: number;
  simTime: number;
  stepCount: number;
  accumulator: number;
  distance: number;
  maxX: number;
  speed: number;
  floorY: number;
  stillSteps: number;
  grid: SpatialGrid;
  undoStack: TrackSnapshot[];
  redoStack: TrackSnapshot[];
  // Preallocated scratch buffers (zero per-frame heap allocation in step)
  contactMask: Uint8Array;
  contactBoost: Uint8Array;
  contactNx: Float64Array;
  contactNy: Float64Array;
  contactBoostDx: Float64Array;
  contactBoostDy: Float64Array;
  stepStartX: Float64Array;
  stepStartY: Float64Array;
}

// Rig local geometry: 4 sled points (0..3) + 6 rider points (4..9)
const RIG_COORDS: readonly [number, number, number][] = [
  // [x, y, friction]
  [15, 5, 0.008],   // 0: nose runner / peg
  [0, 5, 0.008],    // 1: tail runner
  [15, 0, 0.008],   // 2: nose top
  [0, 0, 0.008],    // 3: seat back
  [5, -1, 0.06],    // 4: hip
  [5, -11, 0.06],   // 5: shoulder
  [12, -5, 0.06],   // 6: hand L
  [12, -4, 0.06],   // 7: hand R
  [12, 4, 0.06],    // 8: foot
  [6, -17, 0.06],   // 9: head
];

// [a, b, stiffness, isMount]
const STICK_DEFS: readonly [number, number, number, boolean][] = [
  // Sled rigid frame (6)
  [0, 1, 1.0, false],
  [1, 3, 1.0, false],
  [3, 2, 1.0, false],
  [2, 0, 1.0, false],
  [0, 3, 1.0, false],
  [1, 2, 1.0, false],
  // Rider body (8)
  [4, 5, 1.0, false],
  [5, 9, 1.0, false],
  [5, 6, 0.9, false],
  [5, 7, 0.9, false],
  [4, 8, 1.0, false],
  [4, 9, 0.95, false],
  [8, 5, 0.9, false],
  [6, 7, 0.9, false],
  // Mount sticks binding rider to sled (6)
  [4, 1, 0.95, true],
  [4, 3, 0.95, true],
  [8, 0, 0.95, true],
  [6, 2, 0.95, true],
  [7, 2, 0.95, true],
  [5, 3, 0.9, true],
];

const RIG_SPAWN_Y_OFFSET = -12;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function cellKey(cx: number, cy: number): number {
  return ((cx & 0xffff) << 16) | (cy & 0xffff);
}

function createTrackLine(
  id: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  kind: LineKind,
  flipped: boolean,
): TrackLine | null {
  if (
    !Number.isFinite(x1) || !Number.isFinite(y1) ||
    !Number.isFinite(x2) || !Number.isFinite(y2)
  ) {
    return null;
  }
  const vx = x2 - x1;
  const vy = y2 - y1;
  const len = Math.hypot(vx, vy);
  if (len < MIN_LINE_LEN) return null;
  const invLen = 1 / len;
  const dx = vx * invLen;
  const dy = vy * invLen;
  const nx = flipped ? -dy : dy;
  const ny = flipped ? dx : -dx;
  return { id, x1, y1, x2, y2, kind, flipped, dx, dy, nx, ny, len, invLen };
}

function insertCell(cells: Map<number, number[]>, cx: number, cy: number, lineIdx: number): void {
  const key = cellKey(cx, cy);
  let bucket = cells.get(key);
  if (!bucket) {
    bucket = [lineIdx];
    cells.set(key, bucket);
  } else if (bucket[bucket.length - 1] !== lineIdx) {
    bucket.push(lineIdx);
  }
}

function insertLineDDA(cells: Map<number, number[]>, line: TrackLine, lineIdx: number): void {
  let cx = Math.floor(line.x1 / CELL_SIZE);
  let cy = Math.floor(line.y1 / CELL_SIZE);
  const endCx = Math.floor(line.x2 / CELL_SIZE);
  const endCy = Math.floor(line.y2 / CELL_SIZE);

  if (cx === endCx && cy === endCy) {
    insertCell(cells, cx, cy, lineIdx);
    return;
  }

  if (cx === endCx) {
    const lo = Math.min(cy, endCy);
    const hi = Math.max(cy, endCy);
    for (let y = lo; y <= hi; y++) insertCell(cells, cx, y, lineIdx);
    return;
  }

  if (cy === endCy) {
    const lo = Math.min(cx, endCx);
    const hi = Math.max(cx, endCx);
    for (let x = lo; x <= hi; x++) insertCell(cells, x, cy, lineIdx);
    return;
  }

  const vx = line.x2 - line.x1;
  const vy = line.y2 - line.y1;
  const stepX = vx > 0 ? 1 : -1;
  const stepY = vy > 0 ? 1 : -1;
  const tDeltaX = CELL_SIZE / Math.abs(vx);
  const tDeltaY = CELL_SIZE / Math.abs(vy);
  const nextGridX = (cx + (stepX > 0 ? 1 : 0)) * CELL_SIZE;
  const nextGridY = (cy + (stepY > 0 ? 1 : 0)) * CELL_SIZE;
  let tMaxX = (nextGridX - line.x1) / vx;
  let tMaxY = (nextGridY - line.y1) / vy;

  const maxSteps = Math.abs(endCx - cx) + Math.abs(endCy - cy) + 2;
  for (let s = 0; s < maxSteps; s++) {
    insertCell(cells, cx, cy, lineIdx);
    if (cx === endCx && cy === endCy) break;
    if (tMaxX < tMaxY) {
      tMaxX += tDeltaX;
      cx += stepX;
    } else {
      tMaxY += tDeltaY;
      cy += stepY;
    }
  }
}

/** Rebuild the uniform spatial hash grid for all collidable lines (kind !== 2). */
export function rebuildGrid(state: SledState): void {
  const { grid, lines } = state;
  grid.cells.clear();
  if (grid.seenStamp.length < lines.length) {
    grid.seenStamp = new Int32Array(Math.max(lines.length, grid.seenStamp.length * 2, 64));
  } else {
    grid.seenStamp.fill(0);
  }
  grid.stampId = 1;
  state.floorY = -Infinity;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.kind === 2) continue; // scenery never collides
    state.floorY = Math.max(state.floorY, line.y1, line.y2);
    insertLineDDA(grid.cells, line, i);
  }
}

function makeSnapshot(state: SledState): TrackSnapshot {
  const lines: TrackLineInput[] = new Array(state.lines.length);
  for (let i = 0; i < state.lines.length; i++) {
    const l = state.lines[i];
    lines[i] = l.flipped
      ? { x1: l.x1, y1: l.y1, x2: l.x2, y2: l.y2, kind: l.kind, flipped: true }
      : { x1: l.x1, y1: l.y1, x2: l.x2, y2: l.y2, kind: l.kind };
  }
  return { lines, flagX: state.flagX, flagY: state.flagY };
}

/** Push current track state onto undo stack (max MAX_UNDO = 60) and clear redo stack. */
export function pushUndo(state: SledState): void {
  state.undoStack.push(makeSnapshot(state));
  if (state.undoStack.length > MAX_UNDO) {
    state.undoStack.shift();
  }
  state.redoStack.length = 0;
}

function applySnapshot(state: SledState, snap: TrackSnapshot): void {
  state.lines.length = 0;
  state.flagX = snap.flagX;
  state.flagY = snap.flagY;
  for (let i = 0; i < snap.lines.length; i++) {
    const inp = snap.lines[i];
    const line = createTrackLine(
      state.nextLineId++,
      inp.x1,
      inp.y1,
      inp.x2,
      inp.y2,
      inp.kind,
      Boolean(inp.flipped),
    );
    if (line) state.lines.push(line);
  }
  rebuildGrid(state);
}

/** Create a fresh SledState, optionally preloaded with a track. */
export function createState(track?: TrackLoadInput): SledState {
  const points: PhysPoint[] = new Array(POINT_COUNT);
  for (let i = 0; i < POINT_COUNT; i++) {
    const [rx, ry, fric] = RIG_COORDS[i];
    points[i] = { x: rx, y: ry, ox: rx - INITIAL_VX, oy: ry, friction: fric };
  }

  const sticks: Stick[] = new Array(STICK_DEFS.length);
  for (let i = 0; i < STICK_DEFS.length; i++) {
    const [a, b, stiffness, isMount] = STICK_DEFS[i];
    const pa = RIG_COORDS[a];
    const pb = RIG_COORDS[b];
    const rest = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
    sticks[i] = { a, b, rest, stiffness, active: true, isMount };
  }

  const scarf: ScarfNode[] = new Array(SCARF_COUNT);
  const sh = RIG_COORDS[5];
  for (let i = 0; i < SCARF_COUNT; i++) {
    const sx = sh[0] - i * SCARF_SEG_LEN;
    const sy = sh[1];
    scarf[i] = { x: sx, y: sy, ox: sx, oy: sy };
  }

  const state: SledState = {
    mode: 'edit',
    trackId: 'custom',
    flagX: 0,
    flagY: 0,
    lines: [],
    nextLineId: 1,
    points,
    sticks,
    scarf,
    mounted: true,
    dismountEmitted: false,
    boostCooldown: 0,
    airborneSteps: 0,
    simTime: 0,
    stepCount: 0,
    accumulator: 0,
    distance: 0,
    maxX: 0,
    speed: INITIAL_VX,
    floorY: -Infinity,
    stillSteps: 0,
    grid: {
      cells: new Map<number, number[]>(),
      seenStamp: new Int32Array(256),
      stampId: 1,
    },
    undoStack: [],
    redoStack: [],
    contactMask: new Uint8Array(POINT_COUNT),
    contactBoost: new Uint8Array(POINT_COUNT),
    contactNx: new Float64Array(POINT_COUNT),
    contactNy: new Float64Array(POINT_COUNT),
    contactBoostDx: new Float64Array(POINT_COUNT),
    contactBoostDy: new Float64Array(POINT_COUNT),
    stepStartX: new Float64Array(POINT_COUNT),
    stepStartY: new Float64Array(POINT_COUNT),
  };

  if (track) {
    loadTrack(state, track);
  } else {
    resetToFlag(state);
  }
  return state;
}

/** Reset rider rig & telemetry to the start flag without modifying track lines. */
export function resetToFlag(state: SledState): void {
  const ox = state.flagX;
  const oy = state.flagY + RIG_SPAWN_Y_OFFSET;

  for (let i = 0; i < POINT_COUNT; i++) {
    const [rx, ry, fric] = RIG_COORDS[i];
    const p = state.points[i];
    p.x = ox + rx;
    p.y = oy + ry;
    p.ox = p.x - INITIAL_VX;
    p.oy = p.y;
    p.friction = fric;
  }

  for (let i = 0; i < state.sticks.length; i++) {
    state.sticks[i].active = true;
  }

  const sh = state.points[5];
  for (let i = 0; i < SCARF_COUNT; i++) {
    const node = state.scarf[i];
    node.x = sh.x - i * SCARF_SEG_LEN;
    node.y = sh.y;
    node.ox = node.x;
    node.oy = node.y;
  }

  state.mounted = true;
  state.dismountEmitted = false;
  state.boostCooldown = 0;
  state.airborneSteps = 0;
  state.simTime = 0;
  state.stepCount = 0;
  state.accumulator = 0;
  state.distance = 0;
  state.maxX = 0;
  state.speed = INITIAL_VX;
  state.stillSteps = 0;
}

/** Load a track snapshot/preset, clearing undo/redo stacks and optionally auto-playing. */
export function loadTrack(state: SledState, track: TrackLoadInput): void {
  state.trackId = track.id ?? 'custom';
  state.undoStack.length = 0;
  state.redoStack.length = 0;
  applySnapshot(state, track);
  resetToFlag(state);
  state.mode = track.autoPlay ? 'play' : 'edit';
}

/** Enter play mode from the start flag. */
export function play(state: SledState, events?: GameEvent[]): void {
  resetToFlag(state);
  state.mode = 'play';
  if (events) {
    const c = riderCenter(state);
    events.push({ type: 'play', x: c.x, y: c.y });
  }
}

/** Stop simulation, return to edit mode and reset rider to flag. */
export function stop(state: SledState, events?: GameEvent[]): void {
  state.mode = 'edit';
  resetToFlag(state);
  if (events) {
    const c = riderCenter(state);
    events.push({ type: 'stop', x: c.x, y: c.y });
  }
}

/** Move the start flag and reset rider if in edit mode. */
export function setFlag(state: SledState, x: number, y: number, recordUndo = true): void {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  if (recordUndo) pushUndo(state);
  state.flagX = x;
  state.flagY = y;
  if (state.mode === 'edit') {
    resetToFlag(state);
  }
}

/** Add a track line. Returns the created TrackLine or null if degenerate/invalid. */
export function addLine(
  state: SledState,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  kind: LineKind = 0,
  flipped = false,
  recordUndo = true,
): TrackLine | null {
  const line = createTrackLine(state.nextLineId, x1, y1, x2, y2, kind, flipped);
  if (!line) return null;
  if (recordUndo) pushUndo(state);
  state.nextLineId++;
  state.lines.push(line);
  if (line.kind !== 2) {
    const idx = state.lines.length - 1;
    if (state.grid.seenStamp.length < state.lines.length) {
      state.grid.seenStamp = new Int32Array(Math.max(state.lines.length, state.grid.seenStamp.length * 2, 64));
    }
    insertLineDDA(state.grid.cells, line, idx);
    state.floorY = Math.max(state.floorY, line.y1, line.y2);
  }
  return line;
}

/** Squared distance from point (px, py) to finite line segment (x1, y1)-(x2, y2). */
export function distToSegmentSq(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-12) {
    const dx = px - x1;
    const dy = py - y1;
    return dx * dx + dy * dy;
  }
  const t = clamp(((px - x1) * vx + (py - y1) * vy) / lenSq, 0, 1);
  const cx = x1 + t * vx;
  const cy = y1 + t * vy;
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy;
}

/** Erase all lines within radius of world coordinate (wx, wy). Returns erased count. */
export function eraseAt(
  state: SledState,
  wx: number,
  wy: number,
  radius: number,
  recordUndo = true,
): number {
  if (!Number.isFinite(wx) || !Number.isFinite(wy) || radius <= 0) return 0;
  const rSq = radius * radius;
  let found = false;
  for (let i = 0; i < state.lines.length; i++) {
    const l = state.lines[i];
    if (distToSegmentSq(wx, wy, l.x1, l.y1, l.x2, l.y2) <= rSq) {
      found = true;
      break;
    }
  }
  if (!found) return 0;

  if (recordUndo) pushUndo(state);
  let write = 0;
  let erased = 0;
  for (let i = 0; i < state.lines.length; i++) {
    const l = state.lines[i];
    if (distToSegmentSq(wx, wy, l.x1, l.y1, l.x2, l.y2) <= rSq) {
      erased++;
    } else {
      state.lines[write++] = l;
    }
  }
  state.lines.length = write;
  rebuildGrid(state);
  return erased;
}

/** Undo last track edit. Returns true if an edit was undone. */
export function undo(state: SledState): boolean {
  const prev = state.undoStack.pop();
  if (!prev) return false;
  state.redoStack.push(makeSnapshot(state));
  applySnapshot(state, prev);
  if (state.mode === 'edit') resetToFlag(state);
  return true;
}

/** Redo previously undone track edit. Returns true if an edit was reapplied. */
export function redo(state: SledState): boolean {
  const next = state.redoStack.pop();
  if (!next) return false;
  state.undoStack.push(makeSnapshot(state));
  applySnapshot(state, next);
  if (state.mode === 'edit') resetToFlag(state);
  return true;
}

/** Clear all lines on the track. */
export function clearTrack(state: SledState, recordUndo = true): void {
  if (state.lines.length === 0) return;
  if (recordUndo) pushUndo(state);
  state.lines.length = 0;
  rebuildGrid(state);
  if (state.mode === 'edit') resetToFlag(state);
}

/** Center of the sled frame (world coordinates). */
export function riderCenter(state: SledState): { x: number; y: number } {
  const p = state.points;
  return {
    x: (p[0].x + p[1].x + p[2].x + p[3].x) * 0.25,
    y: (p[0].y + p[1].y + p[2].y + p[3].y) * 0.25,
  };
}

function nextStamp(grid: SpatialGrid): number {
  if (grid.stampId >= 0x7ffffff0) {
    grid.seenStamp.fill(0);
    grid.stampId = 1;
  } else {
    grid.stampId++;
  }
  return grid.stampId;
}

function collidePointWithLine(
  state: SledState,
  pointIdx: number,
  line: TrackLine,
): void {
  const p = state.points[pointIdx];
  const vx = p.x - p.ox;
  const vy = p.y - p.oy;
  const velDot = vx * line.nx + vy * line.ny;
  if (velDot >= 0) return;

  const dot = (p.x - line.x1) * line.nx + (p.y - line.y1) * line.ny;
  if (dot >= 0) return;

  let hit = false;
  if (dot > -LINE_DEPTH) {
    const proj = (p.x - line.x1) * line.dx + (p.y - line.y1) * line.dy;
    if (proj >= -LINE_EXT && proj <= line.len + LINE_EXT) {
      hit = true;
    }
  } else if (dot > -MAX_SWEEP_DEPTH) {
    const sx = state.stepStartX[pointIdx];
    const sy = state.stepStartY[pointIdx];
    const dPrev = (sx - line.x1) * line.nx + (sy - line.y1) * line.ny;
    if (dPrev >= -1.0) {
      const denom = dPrev - dot;
      const t = denom > 1e-9 ? clamp(dPrev / denom, 0, 1) : 0;
      const hx = sx + (p.x - sx) * t;
      const hy = sy + (p.y - sy) * t;
      const proj = (hx - line.x1) * line.dx + (hy - line.y1) * line.dy;
      if (proj >= -LINE_EXT && proj <= line.len + LINE_EXT) {
        hit = true;
      }
    }
  }

  if (!hit) return;

  // Project point onto surface along normal
  p.x -= line.nx * dot;
  p.y -= line.ny * dot;

  state.contactMask[pointIdx] = 1;
  state.contactNx[pointIdx] = line.nx;
  state.contactNy[pointIdx] = line.ny;
  if (line.kind === 1) {
    state.contactBoost[pointIdx] = 1;
    state.contactBoostDx[pointIdx] = line.dx;
    state.contactBoostDy[pointIdx] = line.dy;
  }
}

/** Advance simulation by exactly one fixed 40 Hz physics step. Zero allocations. */
export function stepFixed(state: SledState, events?: GameEvent[]): void {
  if (state.mode !== 'play') return;

  if (state.boostCooldown > 0) state.boostCooldown--;

  const points = state.points;
  const sticks = state.sticks;
  const grid = state.grid;
  const lines = state.lines;

  // 1. Verlet integration
  for (let i = 0; i < POINT_COUNT; i++) {
    const p = points[i];
    let vx = (p.x - p.ox) * AIR_DRAG;
    let vy = (p.y - p.oy) * AIR_DRAG + GRAVITY;
    const spdSq = vx * vx + vy * vy;
    if (spdSq > MAX_SPEED_SQ) {
      const scale = MAX_SPEED / Math.sqrt(spdSq);
      vx *= scale;
      vy *= scale;
    }
    p.ox = p.x;
    p.oy = p.y;
    state.stepStartX[i] = p.x;
    state.stepStartY[i] = p.y;
    p.x += vx;
    p.y += vy;
    state.contactMask[i] = 0;
    state.contactBoost[i] = 0;
  }

  // 2. Iterative stick relaxation + spatial hash collision
  const hasGrid = grid.cells.size > 0;
  for (let iter = 0; iter < ITERATIONS; iter++) {
    for (let s = 0; s < sticks.length; s++) {
      const st = sticks[s];
      if (!st.active) continue;
      const pa = points[st.a];
      const pb = points[st.b];
      const dx = pb.x - pa.x;
      const dy = pb.y - pa.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < 1e-9) continue;
      const diff = ((st.rest - dist) / dist) * 0.5 * st.stiffness;
      const ox = dx * diff;
      const oy = dy * diff;
      pa.x -= ox;
      pa.y -= oy;
      pb.x += ox;
      pb.y += oy;
    }

    if (hasGrid) {
      for (let i = 0; i < POINT_COUNT; i++) {
        const p = points[i];
        const sx = state.stepStartX[i];
        const sy = state.stepStartY[i];
        const minX = (p.x < sx ? p.x : sx) - QUERY_PAD;
        const maxX = (p.x > sx ? p.x : sx) + QUERY_PAD;
        const minY = (p.y < sy ? p.y : sy) - QUERY_PAD;
        const maxY = (p.y > sy ? p.y : sy) + QUERY_PAD;
        const minCx = Math.floor(minX / CELL_SIZE);
        const maxCx = Math.floor(maxX / CELL_SIZE);
        const minCy = Math.floor(minY / CELL_SIZE);
        const maxCy = Math.floor(maxY / CELL_SIZE);
        const stamp = nextStamp(grid);

        for (let cy = minCy; cy <= maxCy; cy++) {
          for (let cx = minCx; cx <= maxCx; cx++) {
            const bucket = grid.cells.get(cellKey(cx, cy));
            if (!bucket) continue;
            for (let k = 0; k < bucket.length; k++) {
              const lineIdx = bucket[k];
              if (grid.seenStamp[lineIdx] === stamp) continue;
              grid.seenStamp[lineIdx] = stamp;
              collidePointWithLine(state, i, lines[lineIdx]);
            }
          }
        }
      }
    }
  }

  // 3. Apply surface friction / boost once per step
  let anyContact = false;
  let anyBoost = false;
  for (let i = 0; i < POINT_COUNT; i++) {
    if (state.contactMask[i] === 0) continue;
    anyContact = true;
    const p = points[i];
    const vx = p.x - p.ox;
    const vy = p.y - p.oy;
    if (state.contactBoost[i] !== 0) {
      anyBoost = true;
      const bvx = vx + state.contactBoostDx[i] * BOOST_ACCEL;
      const bvy = vy + state.contactBoostDy[i] * BOOST_ACCEL;
      p.ox = p.x - bvx;
      p.oy = p.y - bvy;
    } else {
      const nx = state.contactNx[i];
      const ny = state.contactNy[i];
      const tx = -ny;
      const ty = nx;
      const vt = vx * tx + vy * ty;
      const vn = vx * nx + vy * ny;
      const vtFric = vt * (1 - p.friction);
      const nvx = vtFric * tx + vn * nx;
      const nvy = vtFric * ty + vn * ny;
      p.ox = p.x - nvx;
      p.oy = p.y - nvy;
    }
  }

  // 4. Mount break check (after constraints settle)
  if (state.mounted) {
    let shouldDismount = false;
    for (let s = 0; s < sticks.length; s++) {
      const st = sticks[s];
      if (!st.active || !st.isMount) continue;
      const pa = points[st.a];
      const pb = points[st.b];
      const dist = Math.hypot(pb.x - pa.x, pb.y - pa.y);
      if (Math.abs(dist - st.rest) / st.rest > MOUNT_BREAK_RATIO) {
        shouldDismount = true;
        break;
      }
    }

    if (!shouldDismount) {
      let ux = points[3].x - points[1].x;
      let uy = points[3].y - points[1].y;
      const uLen = Math.hypot(ux, uy) || 1;
      ux /= uLen;
      uy /= uLen;

      if (state.contactMask[9] !== 0) {
        const dotUp = ux * state.contactNx[9] + uy * state.contactNy[9];
        if (dotUp < 0.25) shouldDismount = true;
      }
      if (!shouldDismount && state.contactMask[5] !== 0) {
        const dotUp = ux * state.contactNx[5] + uy * state.contactNy[5];
        if (dotUp < 0.25) shouldDismount = true;
      }
    }

    if (shouldDismount) {
      state.mounted = false;
      for (let s = 0; s < sticks.length; s++) {
        if (sticks[s].isMount) sticks[s].active = false;
      }
      if (!state.dismountEmitted) {
        state.dismountEmitted = true;
        if (events) {
          events.push({ type: 'dismount', x: points[4].x, y: points[4].y });
        }
      }
    }
  }

  // 5. Audio/FX events
  if (anyBoost && state.boostCooldown <= 0) {
    state.boostCooldown = 10;
    if (events) events.push({ type: 'boost', x: points[0].x, y: points[0].y });
  }
  if (anyContact) {
    if (state.airborneSteps >= 12 && events) {
      events.push({ type: 'land', x: points[1].x, y: points[1].y });
    }
    state.airborneSteps = 0;
  } else {
    state.airborneSteps++;
  }

  // 6. Cosmetic scarf Verlet chain anchored at shoulder (point 5)
  const scarf = state.scarf;
  const sh = points[5];
  scarf[0].x = sh.x;
  scarf[0].y = sh.y;
  scarf[0].ox = sh.x;
  scarf[0].oy = sh.y;

  const flutterT = state.stepCount * FIXED_DT * 14;
  for (let i = 1; i < SCARF_COUNT; i++) {
    const n = scarf[i];
    const vx = (n.x - n.ox) * 0.88;
    const vy = (n.y - n.oy) * 0.88 + 0.06 + Math.sin(flutterT + i * 1.4) * 0.09;
    n.ox = n.x;
    n.oy = n.y;
    n.x += vx;
    n.y += vy;
  }
  for (let iter = 0; iter < 3; iter++) {
    scarf[0].x = sh.x;
    scarf[0].y = sh.y;
    for (let i = 1; i < SCARF_COUNT; i++) {
      const a = scarf[i - 1];
      const b = scarf[i];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 1e-6) continue;
      const diff = (SCARF_SEG_LEN - dist) / dist;
      if (i === 1) {
        b.x += dx * diff;
        b.y += dy * diff;
      } else {
        a.x -= dx * diff * 0.35;
        a.y -= dy * diff * 0.35;
        b.x += dx * diff * 0.65;
        b.y += dy * diff * 0.65;
      }
    }
  }

  // 7. Telemetry
  state.stepCount++;
  state.simTime = state.stepCount * FIXED_DT;
  const cx = (points[0].x + points[1].x + points[2].x + points[3].x) * 0.25;
  const relX = cx - state.flagX;
  state.distance = relX > 0 ? relX : 0;
  if (relX > state.maxX) state.maxX = relX;
  state.speed = Math.hypot(points[0].x - points[0].ox, points[0].y - points[0].oy);
  state.stillSteps = state.stepCount > 80 && state.speed < REST_SPEED ? state.stillSteps + 1 : 0;
}

/** Why the ride is over: fallen off everything, thrown off the sled, or come to a stop. */
export function rideEnd(state: SledState): 'off' | 'crash' | 'rest' | null {
  if (state.mode !== 'play') return null;
  const tail = state.points[1];
  const floor = state.floorY === -Infinity ? state.flagY : state.floorY;
  if (tail.y > floor + FALL_MARGIN && tail.y > tail.oy) return 'off';
  if (!state.mounted) return 'crash';
  return state.stillSteps >= REST_STEPS ? 'rest' : null;
}

/** Advance simulation by variable frame dt using fixed 40 Hz accumulator. */
export function step(state: SledState, dt: number, events?: GameEvent[]): void {
  if (state.mode !== 'play') return;
  if (!Number.isFinite(dt) || dt <= 0) return;
  const clamped = dt > MAX_DT ? MAX_DT : dt;
  state.accumulator += clamped;
  let steps = 0;
  while (state.accumulator >= FIXED_DT && steps < MAX_STEPS_PER_CALL) {
    state.accumulator -= FIXED_DT;
    stepFixed(state, events);
    steps++;
  }
}

// --------------------------- URL-safe Share Codec ---------------------------

const CODEC_MAGIC = 0x53; // 'S'
const CODEC_VERSION = 0x01;
const HEADER_BYTES = 12;

const B64_URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const B64_REV = new Int8Array(128).fill(-1);
for (let i = 0; i < B64_URL.length; i++) {
  B64_REV[B64_URL.charCodeAt(i)] = i;
}

function encodeBase64Url(bytes: Uint8Array): string {
  const len = bytes.length;
  let out = '';
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const has1 = i + 1 < len;
    const has2 = i + 2 < len;
    const b1 = has1 ? bytes[i + 1] : 0;
    const b2 = has2 ? bytes[i + 2] : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += B64_URL[(triple >>> 18) & 63];
    out += B64_URL[(triple >>> 12) & 63];
    if (has1) out += B64_URL[(triple >>> 6) & 63];
    if (has2) out += B64_URL[triple & 63];
  }
  return out;
}

function decodeBase64Url(str: string): Uint8Array | null {
  let clean = str.trim();
  if (clean.startsWith('#sled=')) clean = clean.slice(6);
  else if (clean.startsWith('sled=')) clean = clean.slice(5);
  while (clean.endsWith('=')) clean = clean.slice(0, -1);

  const len = clean.length;
  if (len === 0 || len % 4 === 1) return null;

  const byteLen = (len * 3) >> 2;
  const out = new Uint8Array(byteLen);
  let outIdx = 0;

  for (let i = 0; i < len; i += 4) {
    const c0 = clean.charCodeAt(i);
    const c1 = clean.charCodeAt(i + 1);
    if (c0 >= 128 || c1 >= 128) return null;
    const v0 = B64_REV[c0];
    const v1 = B64_REV[c1];
    if (v0 < 0 || v1 < 0) return null;

    const has2 = i + 2 < len;
    const has3 = i + 3 < len;
    let v2 = 0;
    let v3 = 0;
    if (has2) {
      const c2 = clean.charCodeAt(i + 2);
      if (c2 >= 128 || (v2 = B64_REV[c2]) < 0) return null;
    }
    if (has3) {
      const c3 = clean.charCodeAt(i + 3);
      if (c3 >= 128 || (v3 = B64_REV[c3]) < 0) return null;
    }

    const triple = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    out[outIdx++] = (triple >>> 16) & 0xff;
    if (has2 && outIdx < byteLen) out[outIdx++] = (triple >>> 8) & 0xff;
    if (has3 && outIdx < byteLen) out[outIdx++] = triple & 0xff;
  }

  return out;
}

function fitsInt16(n: number): boolean {
  return n >= -32768 && n <= 32767;
}

/** Encode a track (or SledState) into a compact URL-safe base64 binary string. */
export function encodeTrack(source: SledState | TrackSnapshot): string {
  const lines = source.lines;
  const count = Math.min(lines.length, MAX_DECODE_LINES);

  // First pass: calculate exact byte length (9 bytes per delta line, 17 for far jump)
  let totalBytes = HEADER_BYTES;
  let prevX = Math.round(source.flagX * 2);
  let prevY = Math.round(source.flagY * 2);

  for (let i = 0; i < count; i++) {
    const l = lines[i];
    const qx1 = Math.round(l.x1 * 2);
    const qy1 = Math.round(l.y1 * 2);
    const qx2 = Math.round(l.x2 * 2);
    const qy2 = Math.round(l.y2 * 2);
    const dx1 = qx1 - prevX;
    const dy1 = qy1 - prevY;
    const dx2 = qx2 - qx1;
    const dy2 = qy2 - qy1;
    const far = !fitsInt16(dx1) || !fitsInt16(dy1) || !fitsInt16(dx2) || !fitsInt16(dy2);
    totalBytes += far ? 17 : 9;
    prevX = qx2;
    prevY = qy2;
  }

  const buf = new Uint8Array(totalBytes);
  const view = new DataView(buf.buffer);
  view.setUint8(0, CODEC_MAGIC);
  view.setUint8(1, CODEC_VERSION);
  view.setUint16(2, count, true);
  const flagQx = Math.round(source.flagX * 2);
  const flagQy = Math.round(source.flagY * 2);
  view.setInt32(4, flagQx, true);
  view.setInt32(8, flagQy, true);

  let off = HEADER_BYTES;
  prevX = flagQx;
  prevY = flagQy;

  for (let i = 0; i < count; i++) {
    const l = lines[i];
    const qx1 = Math.round(l.x1 * 2);
    const qy1 = Math.round(l.y1 * 2);
    const qx2 = Math.round(l.x2 * 2);
    const qy2 = Math.round(l.y2 * 2);
    const dx1 = qx1 - prevX;
    const dy1 = qy1 - prevY;
    const dx2 = qx2 - qx1;
    const dy2 = qy2 - qy1;
    const far = !fitsInt16(dx1) || !fitsInt16(dy1) || !fitsInt16(dx2) || !fitsInt16(dy2);
    const flags = (l.kind & 0x03) | (l.flipped ? 0x04 : 0) | (far ? 0x08 : 0);
    view.setUint8(off, flags);
    off += 1;

    if (far) {
      view.setInt32(off, qx1, true);
      view.setInt32(off + 4, qy1, true);
      view.setInt32(off + 8, qx2, true);
      view.setInt32(off + 12, qy2, true);
      off += 16;
    } else {
      view.setInt16(off, dx1, true);
      view.setInt16(off + 2, dy1, true);
      view.setInt16(off + 4, dx2, true);
      view.setInt16(off + 6, dy2, true);
      off += 8;
    }

    prevX = qx2;
    prevY = qy2;
  }

  return encodeBase64Url(buf);
}

/** Decode a URL-safe base64 track payload, returning null on any corrupt/out-of-bounds input. */
export function decodeTrack(encoded: string): TrackSnapshot | null {
  if (typeof encoded !== 'string') return null;
  const bytes = decodeBase64Url(encoded);
  if (!bytes || bytes.length < HEADER_BYTES) return null;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint8(0) !== CODEC_MAGIC || view.getUint8(1) !== CODEC_VERSION) {
    return null;
  }

  const count = view.getUint16(2, true);
  if (count > MAX_DECODE_LINES) return null;

  const flagQx = view.getInt32(4, true);
  const flagQy = view.getInt32(8, true);
  let off = HEADER_BYTES;
  let prevX = flagQx;
  let prevY = flagQy;

  const lines: TrackLineInput[] = new Array(count);
  for (let i = 0; i < count; i++) {
    if (off + 1 > bytes.length) return null;
    const flags = view.getUint8(off);
    off += 1;
    const kindRaw = flags & 0x03;
    if (kindRaw > 2) return null;
    if ((flags & 0xf0) !== 0) return null;

    const kind = kindRaw as LineKind;
    const flipped = (flags & 0x04) !== 0;
    const far = (flags & 0x08) !== 0;

    let qx1: number;
    let qy1: number;
    let qx2: number;
    let qy2: number;

    if (far) {
      if (off + 16 > bytes.length) return null;
      qx1 = view.getInt32(off, true);
      qy1 = view.getInt32(off + 4, true);
      qx2 = view.getInt32(off + 8, true);
      qy2 = view.getInt32(off + 12, true);
      off += 16;
    } else {
      if (off + 8 > bytes.length) return null;
      qx1 = prevX + view.getInt16(off, true);
      qy1 = prevY + view.getInt16(off + 2, true);
      qx2 = qx1 + view.getInt16(off + 4, true);
      qy2 = qy1 + view.getInt16(off + 6, true);
      off += 8;
    }

    lines[i] = flipped
      ? { x1: qx1 * 0.5, y1: qy1 * 0.5, x2: qx2 * 0.5, y2: qy2 * 0.5, kind, flipped: true }
      : { x1: qx1 * 0.5, y1: qy1 * 0.5, x2: qx2 * 0.5, y2: qy2 * 0.5, kind };
    prevX = qx2;
    prevY = qy2;
  }

  if (off !== bytes.length) return null;

  return {
    lines,
    flagX: flagQx * 0.5,
    flagY: flagQy * 0.5,
  };
}
