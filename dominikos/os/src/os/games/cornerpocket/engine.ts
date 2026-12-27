// Pure deterministic eight-ball pool physics, rules, aim preview, and computer player.
// Zero DOM, React, or audio dependencies.

export const PLAY_W = 880;
export const PLAY_H = 440;
export const BALL_R = 13;
export const DT_STEP = 1 / 240;
export const MAX_DT = 0.05;
export const MIN_POWER = 140;
export const MAX_POWER = 1380;
export const HEAD_STRING_X = 220;
export const FOOT_SPOT_X = 660;
export const FOOT_SPOT_Y = 220;
export const CORNER_OPEN = 32;
export const SIDE_OPEN = 29;
export const JAW_R = 7;
export const CORNER_POCKET_R = 25;
export const SIDE_POCKET_R = 23.5;
export const AIM_OBJECT_STUB = 78;

const SLIDE_DECEL = 420;
const ROLL_DECEL = 115;
const SPIN_Z_DECAY = 1.15;
const STOP_SPEED = 4.5;
const SLIP_EPS = 3.0;
const BALL_RESTITUTION = 0.94;
const CUSHION_RESTITUTION = 0.80;
const JAW_RESTITUTION = 0.74;
export const MAX_SHOT_SECONDS = 16;

export interface PocketDef {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly corner: boolean;
}

export interface JawDef {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

export const POCKETS: readonly PocketDef[] = [
  { id: 0, x: -4, y: -4, r: CORNER_POCKET_R, corner: true },
  { id: 1, x: PLAY_W / 2, y: -7, r: SIDE_POCKET_R, corner: false },
  { id: 2, x: PLAY_W + 4, y: -4, r: CORNER_POCKET_R, corner: true },
  { id: 3, x: -4, y: PLAY_H + 4, r: CORNER_POCKET_R, corner: true },
  { id: 4, x: PLAY_W / 2, y: PLAY_H + 7, r: SIDE_POCKET_R, corner: false },
  { id: 5, x: PLAY_W + 4, y: PLAY_H + 4, r: CORNER_POCKET_R, corner: true },
];

export const JAWS: readonly JawDef[] = [
  // Top-left pocket jaws
  { x: CORNER_OPEN, y: -JAW_R, r: JAW_R },
  { x: -JAW_R, y: CORNER_OPEN, r: JAW_R },
  // Top-middle pocket jaws
  { x: PLAY_W / 2 - SIDE_OPEN, y: -JAW_R, r: JAW_R },
  { x: PLAY_W / 2 + SIDE_OPEN, y: -JAW_R, r: JAW_R },
  // Top-right pocket jaws
  { x: PLAY_W - CORNER_OPEN, y: -JAW_R, r: JAW_R },
  { x: PLAY_W + JAW_R, y: CORNER_OPEN, r: JAW_R },
  // Bottom-left pocket jaws
  { x: CORNER_OPEN, y: PLAY_H + JAW_R, r: JAW_R },
  { x: -JAW_R, y: PLAY_H - CORNER_OPEN, r: JAW_R },
  // Bottom-middle pocket jaws
  { x: PLAY_W / 2 - SIDE_OPEN, y: PLAY_H + JAW_R, r: JAW_R },
  { x: PLAY_W / 2 + SIDE_OPEN, y: PLAY_H + JAW_R, r: JAW_R },
  // Bottom-right pocket jaws
  { x: PLAY_W - CORNER_OPEN, y: PLAY_H + JAW_R, r: JAW_R },
  { x: PLAY_W + JAW_R, y: PLAY_H - CORNER_OPEN, r: JAW_R },
];

export type GameMode = 'cpu' | 'two';
export type CpuLevel = 'learns' | 'good' | 'verygood';
export type BallGroup = 'solids' | 'stripes';
export type TurnPhase = 'aim' | 'ballInHand' | 'moving' | 'cpuThink' | 'over';
export type PlayerIndex = 0 | 1;

export interface Ball {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  sx: number;
  sy: number;
  wz: number;
  nx: number;
  ny: number;
  nz: number;
  pocketed: boolean;
  pocketId: number;
  pocketAnim: number;
}

export interface AimPreview {
  valid: boolean;
  contactX: number;
  contactY: number;
  hitBallId: number | null;
  objDirX: number;
  objDirY: number;
  legalFirstHit: boolean;
}

export type PoolEvent =
  | { type: 'strike'; power: number; x: number; y: number }
  | { type: 'ball_hit'; speed: number; x: number; y: number; a: number; b: number }
  | { type: 'cushion_hit'; speed: number; x: number; y: number }
  | { type: 'pocket'; ballId: number; pocketId: number; x: number; y: number }
  | { type: 'foul'; reason: string; nextPlayer: PlayerIndex }
  | { type: 'group_assigned'; player: PlayerIndex; group: BallGroup }
  | { type: 'turn_change'; player: PlayerIndex; ballInHand: boolean }
  | { type: 'win'; winner: PlayerIndex; reason: string; longestRun: number };

export interface CpuPlan {
  angle: number;
  power: number;
  spinX: number;
  spinY: number;
  placeX?: number;
  placeY?: number;
}

export interface PoolState {
  mode: GameMode;
  cpuLevel: CpuLevel;
  phase: TurnPhase;
  turn: PlayerIndex;
  groups: [BallGroup | null, BallGroup | null];
  balls: Ball[];
  pocketOrder: number[];
  aimAngle: number;
  spinX: number;
  spinY: number;
  isBreakShot: boolean;
  shotFirstHit: number | null;
  shotPocketed: number[];
  shotCushionHit: boolean;
  runs: [number, number];
  longestRuns: [number, number];
  winner: PlayerIndex | null;
  winReason: string;
  statusText: string;
  cpuPlan: CpuPlan | null;
  cpuTimer: number;
  cpuDuration: number;
  cpuStartAngle: number;
  simAccum: number;
  shotElapsed: number;
  seed: number;
  rng: number;
}

// Rack order: apex=1, center(row2 col1)=8, back corners=2 (solid) & 9 (stripe).
const RACK_IDS: readonly number[] = [
  1,
  10, 3,
  4, 8, 11,
  12, 5, 13, 6,
  2, 14, 7, 15, 9,
];

const INITIAL_CUE_X = 218;
const INITIAL_CUE_Y = 224;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function nextRand(state: PoolState): number {
  state.rng = (Math.imul(state.rng, 1664525) + 1013904223) >>> 0;
  return state.rng / 4294967296;
}

function normalizeAngle(a: number): number {
  let out = a;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

function initialOrientation(id: number): { nx: number; ny: number; nz: number } {
  if (id === 0) return { nx: 0, ny: 0, nz: 1 };
  const theta = ((id * 1.37) % (Math.PI * 2));
  const tilt = 0.25 + ((id * 0.19) % 0.45);
  const sinT = Math.sin(tilt);
  const nx = Math.cos(theta) * sinT;
  const ny = Math.sin(theta) * sinT;
  const nz = Math.cos(tilt);
  const len = Math.hypot(nx, ny, nz) || 1;
  return { nx: nx / len, ny: ny / len, nz: nz / len };
}

function makeBall(id: number, x: number, y: number): Ball {
  const o = initialOrientation(id);
  return {
    id,
    x,
    y,
    vx: 0,
    vy: 0,
    sx: 0,
    sy: 0,
    wz: 0,
    nx: o.nx,
    ny: o.ny,
    nz: o.nz,
    pocketed: false,
    pocketId: -1,
    pocketAnim: 0,
  };
}

function populateRackBalls(balls: Ball[]): void {
  balls.length = 0;
  for (let i = 0; i < 16; i++) {
    balls.push(makeBall(i, INITIAL_CUE_X, INITIAL_CUE_Y));
  }

  const spacing = BALL_R * 2 + 0.45;
  const rowDx = spacing * Math.sqrt(3) * 0.5;
  let idx = 0;
  for (let row = 0; row < 5; row++) {
    const x = FOOT_SPOT_X + row * rowDx;
    for (let col = 0; col <= row; col++) {
      const y = FOOT_SPOT_Y + (col - row * 0.5) * spacing;
      const id = RACK_IDS[idx++];
      const b = balls[id];
      const o = initialOrientation(id);
      b.x = x;
      b.y = y;
      b.vx = 0;
      b.vy = 0;
      b.sx = 0;
      b.sy = 0;
      b.wz = 0;
      b.nx = o.nx;
      b.ny = o.ny;
      b.nz = o.nz;
      b.pocketed = false;
      b.pocketId = -1;
      b.pocketAnim = 0;
    }
  }
}

export function ballGroupOf(id: number): BallGroup | 'black' | 'cue' {
  if (id === 0) return 'cue';
  if (id === 8) return 'black';
  return id >= 1 && id <= 7 ? 'solids' : 'stripes';
}

export function remainingForGroup(state: PoolState, group: BallGroup): number {
  let count = 0;
  const start = group === 'solids' ? 1 : 9;
  const end = group === 'solids' ? 7 : 15;
  for (let id = start; id <= end; id++) {
    if (!state.balls[id].pocketed) count++;
  }
  return count;
}

export function longestRunOverall(state: PoolState): number {
  return state.longestRuns[0] >= state.longestRuns[1]
    ? state.longestRuns[0]
    : state.longestRuns[1];
}

export function createGame(opts?: {
  mode?: GameMode;
  cpuLevel?: CpuLevel;
  seed?: number;
}): PoolState {
  const seed = opts?.seed ?? 1337;
  const balls: Ball[] = [];
  const state: PoolState = {
    mode: opts?.mode ?? 'cpu',
    cpuLevel: opts?.cpuLevel ?? 'good',
    phase: 'aim',
    turn: 0,
    groups: [null, null],
    balls,
    pocketOrder: [],
    aimAngle: Math.atan2(FOOT_SPOT_Y - INITIAL_CUE_Y, FOOT_SPOT_X - INITIAL_CUE_X),
    spinX: 0,
    spinY: 0,
    isBreakShot: true,
    shotFirstHit: null,
    shotPocketed: [],
    shotCushionHit: false,
    runs: [0, 0],
    longestRuns: [0, 0],
    winner: null,
    winReason: '',
    statusText: 'Break shot — pull back to strike',
    cpuPlan: null,
    cpuTimer: 0,
    cpuDuration: 0,
    cpuStartAngle: 0,
    simAccum: 0,
    shotElapsed: 0,
    seed,
    rng: (seed >>> 0) || 1,
  };
  populateRackBalls(state.balls);
  return state;
}

export function resetRack(
  state: PoolState,
  opts?: { mode?: GameMode; cpuLevel?: CpuLevel; seed?: number },
): void {
  if (opts?.mode !== undefined) state.mode = opts.mode;
  if (opts?.cpuLevel !== undefined) state.cpuLevel = opts.cpuLevel;
  if (opts?.seed !== undefined) {
    state.seed = opts.seed;
    state.rng = (opts.seed >>> 0) || 1;
  } else {
    state.rng = (state.seed >>> 0) || 1;
  }

  populateRackBalls(state.balls);
  state.phase = 'aim';
  state.turn = 0;
  state.groups = [null, null];
  state.pocketOrder.length = 0;
  state.aimAngle = Math.atan2(FOOT_SPOT_Y - INITIAL_CUE_Y, FOOT_SPOT_X - INITIAL_CUE_X);
  state.spinX = 0;
  state.spinY = 0;
  state.isBreakShot = true;
  state.shotFirstHit = null;
  state.shotPocketed.length = 0;
  state.shotCushionHit = false;
  state.runs = [0, 0];
  state.longestRuns = [0, 0];
  state.winner = null;
  state.winReason = '';
  state.statusText = 'Break shot — pull back to strike';
  state.cpuPlan = null;
  state.cpuTimer = 0;
  state.cpuDuration = 0;
  state.cpuStartAngle = state.aimAngle;
  state.simAccum = 0;
  state.shotElapsed = 0;
}

export function setMode(state: PoolState, mode: GameMode, cpuLevel?: CpuLevel): void {
  state.mode = mode;
  if (cpuLevel !== undefined) state.cpuLevel = cpuLevel;
  if (mode === 'two' && state.phase === 'cpuThink') {
    state.phase = state.balls[0].pocketed ? 'ballInHand' : 'aim';
    state.cpuPlan = null;
    state.cpuTimer = 0;
  }
}

export function setAimAngle(state: PoolState, angle: number): void {
  if (!Number.isFinite(angle)) return;
  state.aimAngle = normalizeAngle(angle);
}

export function setSpin(state: PoolState, spinX: number, spinY: number): void {
  const sx = Number.isFinite(spinX) ? spinX : 0;
  const sy = Number.isFinite(spinY) ? spinY : 0;
  const magSq = sx * sx + sy * sy;
  if (magSq > 1) {
    const mag = Math.sqrt(magSq);
    state.spinX = sx / mag;
    state.spinY = sy / mag;
  } else {
    state.spinX = sx;
    state.spinY = sy;
  }
}

export function isValidCuePlacement(state: PoolState, x: number, y: number): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  if (
    x < BALL_R + 2 ||
    x > PLAY_W - BALL_R - 2 ||
    y < BALL_R + 2 ||
    y > PLAY_H - BALL_R - 2
  ) {
    return false;
  }

  for (let i = 0; i < POCKETS.length; i++) {
    const p = POCKETS[i];
    const minDist = p.r + BALL_R * 0.5;
    const dx = x - p.x;
    const dy = y - p.y;
    if (dx * dx + dy * dy < minDist * minDist) return false;
  }

  const minBallDist = BALL_R * 2 + 1.5;
  const minBallDistSq = minBallDist * minBallDist;
  for (let i = 1; i < state.balls.length; i++) {
    const b = state.balls[i];
    if (b.pocketed) continue;
    const dx = x - b.x;
    const dy = y - b.y;
    if (dx * dx + dy * dy < minBallDistSq) return false;
  }
  return true;
}

export function findNearestValidCueSpot(
  state: PoolState,
  x: number,
  y: number,
): { x: number; y: number } {
  const cx = clamp(Number.isFinite(x) ? x : HEAD_STRING_X, BALL_R + 2, PLAY_W - BALL_R - 2);
  const cy = clamp(Number.isFinite(y) ? y : FOOT_SPOT_Y, BALL_R + 2, PLAY_H - BALL_R - 2);
  if (isValidCuePlacement(state, cx, cy)) return { x: cx, y: cy };

  for (let r = 4; r <= 240; r += 4) {
    const steps = 16;
    for (let k = 0; k < steps; k++) {
      const a = (k / steps) * Math.PI * 2;
      const tx = cx + Math.cos(a) * r;
      const ty = cy + Math.sin(a) * r;
      if (isValidCuePlacement(state, tx, ty)) return { x: tx, y: ty };
    }
  }

  for (let gy = BALL_R + 8; gy <= PLAY_H - BALL_R - 8; gy += 12) {
    for (let gx = BALL_R + 8; gx <= PLAY_W - BALL_R - 8; gx += 12) {
      if (isValidCuePlacement(state, gx, gy)) return { x: gx, y: gy };
    }
  }

  return { x: HEAD_STRING_X, y: FOOT_SPOT_Y };
}

export function placeCueBall(state: PoolState, x: number, y: number): boolean {
  if (state.phase !== 'ballInHand') return false;
  if (!isValidCuePlacement(state, x, y)) return false;

  const cue = state.balls[0];
  cue.x = x;
  cue.y = y;
  cue.vx = 0;
  cue.vy = 0;
  cue.sx = 0;
  cue.sy = 0;
  cue.wz = 0;
  cue.pocketed = false;
  cue.pocketId = -1;
  cue.pocketAnim = 0;
  state.phase = 'aim';
  state.statusText =
    state.mode === 'two'
      ? state.turn === 0
        ? 'Player 1 to shoot'
        : 'Player 2 to shoot'
      : 'Your shot';
  return true;
}

export function strikeCue(
  state: PoolState,
  angle: number,
  power01: number,
  events: PoolEvent[],
): boolean {
  if (state.phase !== 'aim') return false;
  const cue = state.balls[0];
  if (cue.pocketed) return false;
  if (!Number.isFinite(angle) || !Number.isFinite(power01)) return false;

  const p = clamp(power01, 0, 1);
  const speed = MIN_POWER + p * (MAX_POWER - MIN_POWER);
  const normAngle = normalizeAngle(angle);
  const ca = Math.cos(normAngle);
  const sa = Math.sin(normAngle);

  cue.vx = ca * speed;
  cue.vy = sa * speed;

  const spinScale = state.spinY >= 0 ? state.spinY * 1.65 : state.spinY * 1.55;
  cue.sx = ca * speed * spinScale;
  cue.sy = sa * speed * spinScale;
  cue.wz = state.spinX * (speed / BALL_R) * 0.55;

  state.aimAngle = normAngle;
  state.phase = 'moving';
  state.shotFirstHit = null;
  state.shotPocketed.length = 0;
  state.shotCushionHit = false;
  state.shotElapsed = 0;
  state.simAccum = 0;
  state.cpuPlan = null;

  events.push({ type: 'strike', power: p, x: cue.x, y: cue.y });
  return true;
}

function isLegalHitId(state: PoolState, id: number): boolean {
  const myGroup = state.groups[state.turn];
  if (state.isBreakShot || myGroup === null) {
    return id !== 8;
  }
  if (remainingForGroup(state, myGroup) > 0) {
    return ballGroupOf(id) === myGroup;
  }
  return id === 8;
}

export function computeAimPreview(
  state: PoolState,
  angle?: number,
  out?: AimPreview,
): AimPreview {
  const res: AimPreview = out ?? {
    valid: false,
    contactX: 0,
    contactY: 0,
    hitBallId: null,
    objDirX: 0,
    objDirY: 0,
    legalFirstHit: false,
  };

  const cue = state.balls[0];
  const a = angle !== undefined && Number.isFinite(angle) ? angle : state.aimAngle;
  if (cue.pocketed || state.phase === 'over' || !Number.isFinite(a)) {
    res.valid = false;
    res.contactX = cue.x;
    res.contactY = cue.y;
    res.hitBallId = null;
    res.objDirX = 0;
    res.objDirY = 0;
    res.legalFirstHit = false;
    return res;
  }

  const dx = Math.cos(a);
  const dy = Math.sin(a);
  const r2 = BALL_R * 2;
  const r2Sq = r2 * r2;

  let bestBallT = Infinity;
  let bestBallId = -1;

  for (let i = 1; i < state.balls.length; i++) {
    const b = state.balls[i];
    if (b.pocketed) continue;
    const ox = b.x - cue.x;
    const oy = b.y - cue.y;
    const proj = ox * dx + oy * dy;
    if (proj <= 0) continue;
    const d2 = ox * ox + oy * oy - proj * proj;
    if (d2 >= r2Sq) continue;
    const t = Math.max(0, proj - Math.sqrt(r2Sq - d2));
    if (t < bestBallT) {
      bestBallT = t;
      bestBallId = b.id;
    }
  }

  let wallT = Infinity;
  if (dx > 1e-9) {
    const t = (PLAY_W - BALL_R - cue.x) / dx;
    if (t >= 0 && t < wallT) wallT = t;
  } else if (dx < -1e-9) {
    const t = (BALL_R - cue.x) / dx;
    if (t >= 0 && t < wallT) wallT = t;
  }
  if (dy > 1e-9) {
    const t = (PLAY_H - BALL_R - cue.y) / dy;
    if (t >= 0 && t < wallT) wallT = t;
  } else if (dy < -1e-9) {
    const t = (BALL_R - cue.y) / dy;
    if (t >= 0 && t < wallT) wallT = t;
  }

  if (!Number.isFinite(wallT)) wallT = 0;

  if (bestBallId !== -1 && bestBallT <= wallT) {
    const cx = cue.x + dx * bestBallT;
    const cy = cue.y + dy * bestBallT;
    const target = state.balls[bestBallId];
    const nx = target.x - cx;
    const ny = target.y - cy;
    const len = Math.hypot(nx, ny) || 1;
    res.valid = true;
    res.contactX = cx;
    res.contactY = cy;
    res.hitBallId = bestBallId;
    res.objDirX = nx / len;
    res.objDirY = ny / len;
    res.legalFirstHit = isLegalHitId(state, bestBallId);
    return res;
  }

  res.valid = true;
  res.contactX = cue.x + dx * wallT;
  res.contactY = cue.y + dy * wallT;
  res.hitBallId = null;
  res.objDirX = 0;
  res.objDirY = 0;
  res.legalFirstHit = state.isBreakShot || state.groups[state.turn] === null;
  return res;
}

function captureBallInPocket(
  state: PoolState,
  b: Ball,
  pocket: PocketDef,
  events: PoolEvent[],
): void {
  b.pocketed = true;
  b.pocketId = pocket.id;
  b.pocketAnim = 0;
  b.vx = 0;
  b.vy = 0;
  b.sx = 0;
  b.sy = 0;
  b.wz = 0;
  b.x = pocket.x;
  b.y = pocket.y;
  state.shotPocketed.push(b.id);
  if (b.id !== 0) {
    state.pocketOrder.push(b.id);
  }
  events.push({
    type: 'pocket',
    ballId: b.id,
    pocketId: pocket.id,
    x: pocket.x,
    y: pocket.y,
  });
}

function rotateBallOrientation(b: Ball, dt: number): void {
  const ox = -b.sy / BALL_R;
  const oy = b.sx / BALL_R;
  const oz = b.wz;
  if (ox === 0 && oy === 0 && oz === 0) return;

  const nx = b.nx + (oy * b.nz - oz * b.ny) * dt;
  const ny = b.ny + (oz * b.nx - ox * b.nz) * dt;
  const nz = b.nz + (ox * b.ny - oy * b.nx) * dt;
  const len = Math.hypot(nx, ny, nz);
  if (len > 1e-8) {
    b.nx = nx / len;
    b.ny = ny / len;
    b.nz = nz / len;
  } else {
    b.nx = 0;
    b.ny = 0;
    b.nz = 1;
  }
}

function applyClothFriction(b: Ball, dt: number): void {
  const slipX = b.vx - b.sx;
  const slipY = b.vy - b.sy;
  const slip = Math.hypot(slipX, slipY);

  if (slip > SLIP_EPS) {
    const tSlip = Math.min(dt, slip / (3.5 * SLIDE_DECEL));
    const ux = slipX / slip;
    const uy = slipY / slip;
    b.vx -= SLIDE_DECEL * tSlip * ux;
    b.vy -= SLIDE_DECEL * tSlip * uy;
    b.sx += 2.5 * SLIDE_DECEL * tSlip * ux;
    b.sy += 2.5 * SLIDE_DECEL * tSlip * uy;

    const dtRem = dt - tSlip;
    if (dtRem > 0) {
      b.sx = b.vx;
      b.sy = b.vy;
      const spd = Math.hypot(b.vx, b.vy);
      if (spd > 0) {
        const nextSpd = Math.max(0, spd - ROLL_DECEL * dtRem);
        const scale = nextSpd / spd;
        b.vx *= scale;
        b.vy *= scale;
        b.sx = b.vx;
        b.sy = b.vy;
      }
    }
  } else {
    b.sx = b.vx;
    b.sy = b.vy;
    const spd = Math.hypot(b.vx, b.vy);
    if (spd > 0) {
      const nextSpd = Math.max(0, spd - ROLL_DECEL * dt);
      const scale = nextSpd / spd;
      b.vx *= scale;
      b.vy *= scale;
      b.sx = b.vx;
      b.sy = b.vy;
    }
  }

  b.wz *= Math.max(0, 1 - SPIN_Z_DECAY * dt);

  const vMag = Math.hypot(b.vx, b.vy);
  const sMag = Math.hypot(b.sx, b.sy);
  if (vMag < STOP_SPEED && sMag < STOP_SPEED * 1.5) {
    b.vx = 0;
    b.vy = 0;
    b.sx = 0;
    b.sy = 0;
    b.wz = 0;
  }

  rotateBallOrientation(b, dt);
}

function solveBallCollisions(state: PoolState, events: PoolEvent[]): void {
  const balls = state.balls;
  const minD = BALL_R * 2;
  const minDSq = minD * minD;

  for (let iter = 0; iter < 2; iter++) {
    for (let i = 0; i < balls.length; i++) {
      const a = balls[i];
      if (a.pocketed) continue;
      for (let j = i + 1; j < balls.length; j++) {
        const b = balls[j];
        if (b.pocketed) continue;

        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dSq = dx * dx + dy * dy;
        if (dSq >= minDSq) continue;

        const dist = Math.sqrt(dSq);
        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;

        // Back-trace to exact first-contact normal so high-speed cut shots match the aim line
        let nx = 1;
        let ny = 0;
        const rvSq = rvx * rvx + rvy * rvy;
        if (rvSq > 1e-4 && dx * rvx + dy * rvy < 0) {
          const bCoef = dx * rvx + dy * rvy;
          const cCoef = dSq - minDSq;
          const disc = bCoef * bCoef - rvSq * cCoef;
          if (disc >= 0) {
            const tBack = (-bCoef + Math.sqrt(disc)) / rvSq;
            if (tBack > 0 && tBack <= DT_STEP * 1.5) {
              const cdx = dx - rvx * tBack;
              const cdy = dy - rvy * tBack;
              const cLen = Math.hypot(cdx, cdy);
              if (cLen > 1e-6) {
                nx = cdx / cLen;
                ny = cdy / cLen;
              }
            }
          }
        }
        if (nx === 1 && ny === 0 && dist > 1e-6) {
          nx = dx / dist;
          ny = dy / dist;
        }

        const sepNx = dist > 1e-6 ? dx / dist : nx;
        const sepNy = dist > 1e-6 ? dy / dist : ny;
        const overlap = 0.5 * (minD - dist) + 1e-4;
        a.x -= sepNx * overlap;
        a.y -= sepNy * overlap;
        b.x += sepNx * overlap;
        b.y += sepNy * overlap;

        const vn = rvx * nx + rvy * ny;
        if (vn < 0) {
          const impulse = -(1 + BALL_RESTITUTION) * vn * 0.5;
          a.vx -= impulse * nx;
          a.vy -= impulse * ny;
          b.vx += impulse * nx;
          b.vy += impulse * ny;

          const throwScale = Math.min(1, -vn / 180);
          const rawThrow = 0.025 * (a.wz - b.wz) * BALL_R * throwScale;
          const throwV = clamp(rawThrow, -18, 18);
          const tx = -ny;
          const ty = nx;
          a.vx += tx * throwV * 0.5;
          a.vy += ty * throwV * 0.5;
          b.vx -= tx * throwV * 0.5;
          b.vy -= ty * throwV * 0.5;

          if (a.id === 0 && state.shotFirstHit === null) {
            state.shotFirstHit = b.id;
          } else if (b.id === 0 && state.shotFirstHit === null) {
            state.shotFirstHit = a.id;
          }

          if (vn < -22) {
            events.push({
              type: 'ball_hit',
              speed: -vn,
              x: (a.x + b.x) * 0.5,
              y: (a.y + b.y) * 0.5,
              a: a.id,
              b: b.id,
            });
          }
        }
      }
    }
  }
}

function solveCushionsAndJaws(state: PoolState, events: PoolEvent[]): void {
  const balls = state.balls;
  const halfW = PLAY_W * 0.5;
  const jawSum = BALL_R + JAW_R;
  const jawSumSq = jawSum * jawSum;

  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    if (b.pocketed) continue;

    // Top rail segments
    const inTopRailX =
      (b.x >= CORNER_OPEN && b.x <= halfW - SIDE_OPEN) ||
      (b.x >= halfW + SIDE_OPEN && b.x <= PLAY_W - CORNER_OPEN);
    if (inTopRailX && b.y < BALL_R) {
      const impact = -b.vy;
      b.y = BALL_R;
      if (b.vy < 0) {
        b.vy = Math.abs(b.vy) * CUSHION_RESTITUTION;
        b.vx += b.wz * BALL_R * 0.28;
        b.wz *= 0.65;
        b.sy = -b.sy * 0.45;
        state.shotCushionHit = true;
        if (impact > 18) {
          events.push({ type: 'cushion_hit', speed: impact, x: b.x, y: 0 });
        }
      }
    }

    // Bottom rail segments
    if (inTopRailX && b.y > PLAY_H - BALL_R) {
      const impact = b.vy;
      b.y = PLAY_H - BALL_R;
      if (b.vy > 0) {
        b.vy = -Math.abs(b.vy) * CUSHION_RESTITUTION;
        b.vx -= b.wz * BALL_R * 0.28;
        b.wz *= 0.65;
        b.sy = -b.sy * 0.45;
        state.shotCushionHit = true;
        if (impact > 18) {
          events.push({ type: 'cushion_hit', speed: impact, x: b.x, y: PLAY_H });
        }
      }
    }

    // Left & right rail segments
    const inSideRailY = b.y >= CORNER_OPEN && b.y <= PLAY_H - CORNER_OPEN;
    if (inSideRailY && b.x < BALL_R) {
      const impact = -b.vx;
      b.x = BALL_R;
      if (b.vx < 0) {
        b.vx = Math.abs(b.vx) * CUSHION_RESTITUTION;
        b.vy -= b.wz * BALL_R * 0.28;
        b.wz *= 0.65;
        b.sx = -b.sx * 0.45;
        state.shotCushionHit = true;
        if (impact > 18) {
          events.push({ type: 'cushion_hit', speed: impact, x: 0, y: b.y });
        }
      }
    }

    if (inSideRailY && b.x > PLAY_W - BALL_R) {
      const impact = b.vx;
      b.x = PLAY_W - BALL_R;
      if (b.vx > 0) {
        b.vx = -Math.abs(b.vx) * CUSHION_RESTITUTION;
        b.vy += b.wz * BALL_R * 0.28;
        b.wz *= 0.65;
        b.sx = -b.sx * 0.45;
        state.shotCushionHit = true;
        if (impact > 18) {
          events.push({ type: 'cushion_hit', speed: impact, x: PLAY_W, y: b.y });
        }
      }
    }

    // 12 static circular jaw knuckles
    for (let j = 0; j < JAWS.length; j++) {
      const jaw = JAWS[j];
      const dx = b.x - jaw.x;
      const dy = b.y - jaw.y;
      const dSq = dx * dx + dy * dy;
      if (dSq >= jawSumSq) continue;

      const dist = Math.sqrt(dSq);
      let nx = 0;
      let ny = 1;
      if (dist > 1e-6) {
        nx = dx / dist;
        ny = dy / dist;
      }
      b.x = jaw.x + nx * (jawSum + 1e-4);
      b.y = jaw.y + ny * (jawSum + 1e-4);

      const vn = b.vx * nx + b.vy * ny;
      if (vn < 0) {
        b.vx -= (1 + JAW_RESTITUTION) * vn * nx;
        b.vy -= (1 + JAW_RESTITUTION) * vn * ny;
        b.wz *= 0.72;
        state.shotCushionHit = true;
        if (-vn > 18) {
          events.push({ type: 'cushion_hit', speed: -vn, x: jaw.x, y: jaw.y });
        }
      }
    }

    // Pocket funnel & hard containment safety
    if (b.x < 0 || b.x > PLAY_W || b.y < 0 || b.y > PLAY_H) {
      let bestPocket = POCKETS[0];
      let bestDistSq = Infinity;
      for (let pIdx = 0; pIdx < POCKETS.length; pIdx++) {
        const p = POCKETS[pIdx];
        const dx = b.x - p.x;
        const dy = b.y - p.y;
        const dSq = dx * dx + dy * dy;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestPocket = p;
        }
      }
      const captureLimit = bestPocket.r + 18;
      if (bestDistSq < captureLimit * captureLimit) {
        captureBallInPocket(state, b, bestPocket, events);
      } else {
        if (b.x < BALL_R) {
          b.x = BALL_R;
          if (b.vx < 0) b.vx = -b.vx * CUSHION_RESTITUTION;
        } else if (b.x > PLAY_W - BALL_R) {
          b.x = PLAY_W - BALL_R;
          if (b.vx > 0) b.vx = -b.vx * CUSHION_RESTITUTION;
        }
        if (b.y < BALL_R) {
          b.y = BALL_R;
          if (b.vy < 0) b.vy = -b.vy * CUSHION_RESTITUTION;
        } else if (b.y > PLAY_H - BALL_R) {
          b.y = PLAY_H - BALL_R;
          if (b.vy > 0) b.vy = -b.vy * CUSHION_RESTITUTION;
        }
      }
    }
  }
}

/** A rail can push a ball back into its neighbour: move them apart until none overlap. */
function separateBalls(state: PoolState): void {
  const balls = state.balls;
  const minD = BALL_R * 2;
  const halfW = PLAY_W * 0.5;
  for (let pass = 0; pass < 24; pass++) {
    let clean = true;
    for (let i = 0; i < balls.length; i++) {
      const a = balls[i];
      if (a.pocketed) continue;
      for (let j = i + 1; j < balls.length; j++) {
        const b = balls[j];
        if (b.pocketed) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dSq = dx * dx + dy * dy;
        if (dSq >= (minD - 0.02) * (minD - 0.02)) continue;
        clean = false;
        const dist = Math.sqrt(dSq);
        const nx = dist > 1e-6 ? dx / dist : 1;
        const ny = dist > 1e-6 ? dy / dist : 0;
        const push = 0.5 * (minD - dist) + 0.01;
        a.x -= nx * push;
        a.y -= ny * push;
        b.x += nx * push;
        b.y += ny * push;
      }
    }
    if (clean) return;
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i];
      if (b.pocketed) continue;
      if ((b.x >= CORNER_OPEN && b.x <= halfW - SIDE_OPEN) || (b.x >= halfW + SIDE_OPEN && b.x <= PLAY_W - CORNER_OPEN)) {
        b.y = clamp(b.y, BALL_R, PLAY_H - BALL_R);
      }
      if (b.y >= CORNER_OPEN && b.y <= PLAY_H - CORNER_OPEN) b.x = clamp(b.x, BALL_R, PLAY_W - BALL_R);
    }
  }
}

function stepPhysicsTick(state: PoolState, events: PoolEvent[]): boolean {
  const balls = state.balls;

  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    if (b.pocketed) continue;

    b.x += b.vx * DT_STEP;
    b.y += b.vy * DT_STEP;
    applyClothFriction(b, DT_STEP);
  }

  // Check pocket capture first
  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    if (b.pocketed) continue;
    for (let pIdx = 0; pIdx < POCKETS.length; pIdx++) {
      const p = POCKETS[pIdx];
      const dx = b.x - p.x;
      const dy = b.y - p.y;
      if (dx * dx + dy * dy < p.r * p.r) {
        captureBallInPocket(state, b, p, events);
        break;
      }
    }
  }

  solveBallCollisions(state, events);
  solveCushionsAndJaws(state, events);
  separateBalls(state);

  // Check if any ball is still moving
  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    if (b.pocketed) continue;
    if (b.vx !== 0 || b.vy !== 0 || b.sx !== 0 || b.sy !== 0 || b.wz !== 0) {
      return true;
    }
  }
  return false;
}

function findObjectRespotPosition(
  state: PoolState,
  targetX: number,
  targetY: number,
): { x: number; y: number } {
  const minD = BALL_R * 2 + 1.5;
  const minDSq = minD * minD;
  const isClear = (x: number, y: number): boolean => {
    if (x < BALL_R + 2 || x > PLAY_W - BALL_R - 2 || y < BALL_R + 2 || y > PLAY_H - BALL_R - 2) {
      return false;
    }
    for (let i = 0; i < state.balls.length; i++) {
      const b = state.balls[i];
      if (b.pocketed) continue;
      const dx = x - b.x;
      const dy = y - b.y;
      if (dx * dx + dy * dy < minDSq) return false;
    }
    return true;
  };

  if (isClear(targetX, targetY)) return { x: targetX, y: targetY };
  for (let step = 4; step <= 260; step += 4) {
    if (isClear(targetX + step, targetY)) return { x: targetX + step, y: targetY };
    if (isClear(targetX - step, targetY)) return { x: targetX - step, y: targetY };
    if (isClear(targetX, targetY + step)) return { x: targetX, y: targetY + step };
    if (isClear(targetX, targetY - step)) return { x: targetX, y: targetY - step };
  }
  return findNearestValidCueSpot(state, targetX, targetY);
}

function respotBall(state: PoolState, id: number, x: number, y: number): void {
  const b = state.balls[id];
  b.pocketed = false;
  b.pocketId = -1;
  b.pocketAnim = 0;
  b.vx = 0;
  b.vy = 0;
  b.sx = 0;
  b.sy = 0;
  b.wz = 0;
  const spot = findObjectRespotPosition(state, x, y);
  b.x = spot.x;
  b.y = spot.y;

  const idx = state.pocketOrder.indexOf(id);
  if (idx !== -1) state.pocketOrder.splice(idx, 1);
}

function prepareCueBallInHandPosition(state: PoolState): void {
  const cue = state.balls[0];
  cue.pocketed = false;
  cue.pocketId = -1;
  cue.pocketAnim = 0;
  cue.vx = 0;
  cue.vy = 0;
  cue.sx = 0;
  cue.sy = 0;
  cue.wz = 0;
  const spot = findNearestValidCueSpot(state, HEAD_STRING_X, FOOT_SPOT_Y);
  cue.x = spot.x;
  cue.y = spot.y;
}

function beginCpuTurn(state: PoolState, isBallInHand: boolean): void {
  const prevPhase = state.phase;
  state.phase = isBallInHand ? 'ballInHand' : 'aim';
  state.cpuPlan = chooseComputerShot(state);
  state.phase = 'cpuThink';
  state.cpuDuration =
    state.cpuLevel === 'verygood' ? 0.95 : state.cpuLevel === 'good' ? 1.15 : 1.35;
  state.cpuTimer = state.cpuDuration;
  state.cpuStartAngle = state.aimAngle;
  state.statusText = isBallInHand ? 'Computer placing cue ball' : 'Computer aiming';
  if (prevPhase === 'over') {
    state.phase = 'over';
  }
}

function resolveShot(state: PoolState, events: PoolEvent[]): void {
  const p = state.turn;
  const opp: PlayerIndex = p === 0 ? 1 : 0;
  const scratched = state.shotPocketed.includes(0);
  const eightPocketed = state.shotPocketed.includes(8);

  let nonCueNonEightCount = 0;
  let firstNonEightId = -1;
  for (let i = 0; i < state.shotPocketed.length; i++) {
    const id = state.shotPocketed[i];
    if (id !== 0 && id !== 8) {
      if (firstNonEightId === -1) firstNonEightId = id;
      nonCueNonEightCount++;
    }
  }

  // Break shot resolution
  if (state.isBreakShot) {
    state.isBreakShot = false;
    if (eightPocketed) {
      respotBall(state, 8, FOOT_SPOT_X, FOOT_SPOT_Y);
    }

    const noHitFoul = state.shotFirstHit === null;
    if (scratched || noHitFoul) {
      const reason = scratched ? 'Scratch on the break' : 'No ball struck on break';
      if (scratched) prepareCueBallInHandPosition(state);
      state.runs[p] = 0;
      state.turn = opp;
      events.push({ type: 'foul', reason, nextPlayer: opp });
      if (state.mode === 'cpu' && opp === 1) {
        beginCpuTurn(state, true);
      } else {
        state.phase = 'ballInHand';
        state.statusText = 'Ball in hand';
      }
      events.push({ type: 'turn_change', player: opp, ballInHand: true });
      return;
    }

    if (nonCueNonEightCount > 0) {
      state.runs[p] += nonCueNonEightCount;
      if (state.runs[p] > state.longestRuns[p]) {
        state.longestRuns[p] = state.runs[p];
      }
      if (state.mode === 'cpu' && p === 1) {
        beginCpuTurn(state, false);
      } else {
        state.phase = 'aim';
        state.statusText = 'Nice break — table is open';
      }
      return;
    }

    state.runs[p] = 0;
    state.turn = opp;
    if (state.mode === 'cpu' && opp === 1) {
      beginCpuTurn(state, false);
    } else {
      state.phase = 'aim';
      state.statusText = state.mode === 'two' ? 'Player 2 to shoot' : 'Your shot';
    }
    events.push({ type: 'turn_change', player: opp, ballInHand: false });
    return;
  }

  // Non-break shot resolution
  const myGroup = state.groups[p];
  let pottedMyGroupCount = 0;
  if (myGroup !== null) {
    for (let i = 0; i < state.shotPocketed.length; i++) {
      const id = state.shotPocketed[i];
      if (id !== 0 && id !== 8 && ballGroupOf(id) === myGroup) {
        pottedMyGroupCount++;
      }
    }
  }
  const hadGroupBallsBefore =
    myGroup !== null && (remainingForGroup(state, myGroup) > 0 || pottedMyGroupCount > 0);

  let foulReason = '';
  if (scratched) {
    foulReason = 'Cue ball scratched';
  } else if (state.shotFirstHit === null) {
    foulReason = 'No ball struck';
  } else if (myGroup === null) {
    if (state.shotFirstHit === 8) foulReason = 'Hit the 8-ball on an open table';
  } else if (hadGroupBallsBefore) {
    if (ballGroupOf(state.shotFirstHit) !== myGroup) {
      foulReason = 'Hit opponent ball first';
    }
  } else if (state.shotFirstHit !== 8) {
    foulReason = 'Must strike the 8-ball first';
  }

  const isFoul = foulReason.length > 0;

  // 8-ball pocketed on non-break shot
  if (eightPocketed) {
    const actor =
      state.mode === 'cpu'
        ? p === 0
          ? 'You'
          : 'Computer'
        : p === 0
          ? 'Player 1'
          : 'Player 2';
    if (!isFoul && myGroup !== null && !hadGroupBallsBefore) {
      state.runs[p] += 1;
      if (state.runs[p] > state.longestRuns[p]) {
        state.longestRuns[p] = state.runs[p];
      }
      state.winner = p;
      state.phase = 'over';
      state.winReason = `${actor} sank the 8-ball cleanly`;
      state.statusText =
        state.mode === 'cpu'
          ? p === 0
            ? 'You win the rack'
            : 'Computer wins the rack'
          : p === 0
            ? 'Player 1 wins'
            : 'Player 2 wins';
      events.push({
        type: 'win',
        winner: p,
        reason: state.winReason,
        longestRun: longestRunOverall(state),
      });
      return;
    }

    // Illegal 8-ball pocket -> immediate loss for shooter
    if (isFoul) {
      events.push({ type: 'foul', reason: foulReason, nextPlayer: opp });
    }
    const lossReason = scratched
      ? `${actor} scratched while sinking the 8-ball`
      : isFoul && !hadGroupBallsBefore
        ? `${actor} fouled on the 8-ball (${foulReason})`
        : `${actor} sank the 8-ball early`;
    state.runs[p] = 0;
    state.winner = opp;
    state.phase = 'over';
    state.winReason = lossReason;
    state.statusText =
      state.mode === 'cpu'
        ? opp === 0
          ? 'You win — opponent lost on the 8-ball'
          : 'Computer wins — 8-ball lost'
        : opp === 0
          ? 'Player 1 wins'
          : 'Player 2 wins';
    events.push({
      type: 'win',
      winner: opp,
      reason: lossReason,
      longestRun: longestRunOverall(state),
    });
    return;
  }

  // Standard foul (8-ball still on table)
  if (isFoul) {
    if (scratched) prepareCueBallInHandPosition(state);
    state.runs[p] = 0;
    state.turn = opp;
    events.push({ type: 'foul', reason: foulReason, nextPlayer: opp });
    if (state.mode === 'cpu' && opp === 1) {
      beginCpuTurn(state, true);
    } else {
      state.phase = 'ballInHand';
      state.statusText = 'Ball in hand';
    }
    events.push({ type: 'turn_change', player: opp, ballInHand: true });
    return;
  }

  // Legal shot: assign groups if table was open and a group ball dropped
  if (state.groups[p] === null && firstNonEightId !== -1) {
    const assigned = ballGroupOf(firstNonEightId) as BallGroup;
    const other: BallGroup = assigned === 'solids' ? 'stripes' : 'solids';
    state.groups[p] = assigned;
    state.groups[opp] = other;
    pottedMyGroupCount = 0;
    for (let i = 0; i < state.shotPocketed.length; i++) {
      const id = state.shotPocketed[i];
      if (id !== 0 && id !== 8 && ballGroupOf(id) === assigned) {
        pottedMyGroupCount++;
      }
    }
    events.push({ type: 'group_assigned', player: p, group: assigned });
  }

  if (pottedMyGroupCount > 0) {
    state.runs[p] += pottedMyGroupCount;
    if (state.runs[p] > state.longestRuns[p]) {
      state.longestRuns[p] = state.runs[p];
    }
    if (state.mode === 'cpu' && p === 1) {
      beginCpuTurn(state, false);
    } else {
      state.phase = 'aim';
      const groupLabel = state.groups[p];
      state.statusText = groupLabel ? `You are ${groupLabel}` : 'Nice shot — shoot again';
      if (state.mode === 'two') {
        state.statusText =
          p === 0 ? `Player 1 (${groupLabel ?? 'open'})` : `Player 2 (${groupLabel ?? 'open'})`;
      }
    }
    return;
  }

  // Legal shot, no own ball pocketed -> pass turn
  state.runs[p] = 0;
  state.turn = opp;
  if (state.mode === 'cpu' && opp === 1) {
    beginCpuTurn(state, false);
  } else {
    state.phase = 'aim';
    const oppGroup = state.groups[opp];
    state.statusText =
      state.mode === 'two'
        ? opp === 0
          ? `Player 1${oppGroup ? ` (${oppGroup})` : ''}`
          : `Player 2${oppGroup ? ` (${oppGroup})` : ''}`
        : oppGroup
          ? `Your shot (${oppGroup})`
          : 'Your shot';
  }
  events.push({ type: 'turn_change', player: opp, ballInHand: false });
}

function segmentClearOfBalls(
  state: PoolState,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  ignoreIdA: number,
  ignoreIdB: number,
  clearance: number,
): boolean {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const segLenSq = vx * vx + vy * vy;
  if (segLenSq < 1e-6) return true;
  const cSq = clearance * clearance;

  for (let i = 1; i < state.balls.length; i++) {
    const b = state.balls[i];
    if (b.pocketed || b.id === ignoreIdA || b.id === ignoreIdB) continue;
    const t = clamp(((b.x - x1) * vx + (b.y - y1) * vy) / segLenSq, 0, 1);
    const px = x1 + vx * t;
    const py = y1 + vy * t;
    const dx = b.x - px;
    const dy = b.y - py;
    if (dx * dx + dy * dy < cSq) return false;
  }
  return true;
}

function pocketAimPoint(pocket: PocketDef): { x: number; y: number } {
  const x = clamp(pocket.x, 2, PLAY_W - 2);
  const y = clamp(pocket.y, 2, PLAY_H - 2);
  return { x, y };
}

function evaluateScratchRisk(
  cueX: number,
  cueY: number,
  ghostX: number,
  ghostY: number,
  dirX: number,
  dirY: number,
  spinY: number,
): number {
  // Post-impact cue direction leans toward tangent perpendicular to object line,
  // pulled forward or backward by follow/draw spin.
  const cx = ghostX - cueX;
  const cy = ghostY - cueY;
  const cLen = Math.hypot(cx, cy) || 1;
  const ux = cx / cLen;
  const uy = cy / cLen;

  let tx = -dirY;
  let ty = dirX;
  if (tx * ux + ty * uy < 0) {
    tx = -tx;
    ty = -ty;
  }
  const vx = tx + dirX * spinY * 0.65;
  const vy = ty + dirY * spinY * 0.65;
  const vLen = Math.hypot(vx, vy) || 1;
  const rx = vx / vLen;
  const ry = vy / vLen;

  let risk = 0;
  for (let i = 0; i < POCKETS.length; i++) {
    const p = POCKETS[i];
    const ox = p.x - ghostX;
    const oy = p.y - ghostY;
    const proj = ox * rx + oy * ry;
    if (proj <= 0 || proj > 420) continue;
    const perp = Math.abs(ox * -ry + oy * rx);
    if (perp < p.r + 8) {
      risk += (1 - perp / (p.r + 8)) * 4.5;
    }
  }
  return risk;
}

function findBestShotFromPosition(
  state: PoolState,
  cueX: number,
  cueY: number,
  targets: number[],
): {
  found: boolean;
  score: number;
  angle: number;
  power: number;
  spinX: number;
  spinY: number;
} {
  let bestScore = -Infinity;
  let bestAngle = 0;
  let bestPower = 0.55;
  let bestSpinX = 0;
  let bestSpinY = 0;
  let found = false;

  const isVeryGood = state.cpuLevel === 'verygood';
  const isGood = state.cpuLevel === 'good';

  for (let tIdx = 0; tIdx < targets.length; tIdx++) {
    const targetId = targets[tIdx];
    const tBall = state.balls[targetId];
    if (tBall.pocketed) continue;

    for (let pIdx = 0; pIdx < POCKETS.length; pIdx++) {
      const pocket = POCKETS[pIdx];
      const aimP = pocketAimPoint(pocket);
      const tpx = aimP.x - tBall.x;
      const tpy = aimP.y - tBall.y;
      const dTP = Math.hypot(tpx, tpy);
      if (dTP < 1) continue;
      const pDirX = tpx / dTP;
      const pDirY = tpy / dTP;
      // Side pockets reject shallow glancing entries off the long rail
      if (!pocket.corner && Math.abs(pDirY) < 0.52) continue;

      const gx = tBall.x - pDirX * BALL_R * 2;
      const gy = tBall.y - pDirY * BALL_R * 2;
      if (gx < BALL_R + 1 || gx > PLAY_W - BALL_R - 1 || gy < BALL_R + 1 || gy > PLAY_H - BALL_R - 1) {
        continue;
      }

      const cgx = gx - cueX;
      const cgy = gy - cueY;
      const dCG = Math.hypot(cgx, cgy);
      if (dCG < 2) continue;
      const cDirX = cgx / dCG;
      const cDirY = cgy / dCG;

      const cosCut = cDirX * pDirX + cDirY * pDirY;
      if (cosCut < 0.18) continue;

      const cuePathClear = segmentClearOfBalls(
        state,
        cueX,
        cueY,
        gx,
        gy,
        0,
        targetId,
        BALL_R * 2 + 1.2,
      );
      if (!cuePathClear) continue;

      const objPathClear = segmentClearOfBalls(
        state,
        tBall.x,
        tBall.y,
        aimP.x,
        aimP.y,
        0,
        targetId,
        BALL_R * 2 + 0.8,
      );
      if (!objPathClear) continue;

      const basePower = clamp((dCG + dTP * 1.1) / (980 * Math.max(0.42, cosCut)), 0.28, 0.84);
      const spinCandidates = isVeryGood ? [0, 0.35, -0.35] : isGood ? [0, 0.2] : [0];

      for (let sIdx = 0; sIdx < spinCandidates.length; sIdx++) {
        const sy = spinCandidates[sIdx];
        const scratchPenalty =
          state.cpuLevel === 'learns'
            ? 0
            : evaluateScratchRisk(cueX, cueY, gx, gy, pDirX, pDirY, sy);

        const pocketBonus = pocket.corner ? 0.25 : 0.05;
        const cutScore = cosCut * 5.2;
        const distPenalty = (dCG + dTP) / 360;
        const score = cutScore + pocketBonus - distPenalty - scratchPenalty;

        if (score > bestScore) {
          found = true;
          bestScore = score;
          bestAngle = Math.atan2(cDirY, cDirX);
          bestPower = basePower;
          bestSpinX = 0;
          bestSpinY = sy;
        }
      }
    }
  }

  return {
    found,
    score: bestScore,
    angle: bestAngle,
    power: bestPower,
    spinX: bestSpinX,
    spinY: bestSpinY,
  };
}

export function chooseComputerShot(state: PoolState): CpuPlan {
  const level = state.cpuLevel;

  // Opening break shot
  if (state.isBreakShot) {
    const jitter =
      level === 'verygood'
        ? (nextRand(state) - 0.5) * 0.015
        : level === 'good'
          ? (nextRand(state) - 0.5) * 0.04
          : (nextRand(state) - 0.5) * 0.09;
    const baseAngle = Math.atan2(
      FOOT_SPOT_Y - state.balls[0].y,
      FOOT_SPOT_X - state.balls[0].x,
    );
    return {
      angle: normalizeAngle(baseAngle + jitter),
      power: level === 'learns' ? 0.78 : 0.94,
      spinX: 0,
      spinY: level === 'verygood' ? 0.25 : 0,
    };
  }

  const myGroup = state.groups[state.turn];
  const targets: number[] = [];
  if (myGroup === null) {
    for (let id = 1; id <= 15; id++) {
      if (id !== 8 && !state.balls[id].pocketed) targets.push(id);
    }
  } else if (remainingForGroup(state, myGroup) > 0) {
    const start = myGroup === 'solids' ? 1 : 9;
    const end = myGroup === 'solids' ? 7 : 15;
    for (let id = start; id <= end; id++) {
      if (!state.balls[id].pocketed) targets.push(id);
    }
  } else if (!state.balls[8].pocketed) {
    targets.push(8);
  }

  const needPlacement = state.phase === 'ballInHand';
  let placeX: number | undefined;
  let placeY: number | undefined;
  let evalCueX = state.balls[0].x;
  let evalCueY = state.balls[0].y;

  let bestShot = {
    found: false,
    score: -Infinity,
    angle: state.aimAngle,
    power: 0.5,
    spinX: 0,
    spinY: 0,
  };

  if (needPlacement) {
    let bestPlaceScore = -Infinity;
    const distBehind = level === 'verygood' ? 76 : level === 'good' ? 95 : 130;
    const fallbackSpot = findNearestValidCueSpot(state, HEAD_STRING_X, FOOT_SPOT_Y);
    placeX = fallbackSpot.x;
    placeY = fallbackSpot.y;

    for (let tIdx = 0; tIdx < targets.length; tIdx++) {
      const targetId = targets[tIdx];
      const tBall = state.balls[targetId];
      for (let pIdx = 0; pIdx < POCKETS.length; pIdx++) {
        const aimP = pocketAimPoint(POCKETS[pIdx]);
        const tpx = aimP.x - tBall.x;
        const tpy = aimP.y - tBall.y;
        const dTP = Math.hypot(tpx, tpy);
        if (dTP < 1) continue;
        const px = tpx / dTP;
        const py = tpy / dTP;

        const candX = tBall.x - px * (BALL_R * 2 + distBehind);
        const candY = tBall.y - py * (BALL_R * 2 + distBehind);
        if (!isValidCuePlacement(state, candX, candY)) continue;

        const res = findBestShotFromPosition(state, candX, candY, targets);
        if (res.found && res.score > bestPlaceScore) {
          bestPlaceScore = res.score;
          placeX = candX;
          placeY = candY;
          bestShot = res;
        }
      }
    }

    if (!bestShot.found) {
      for (let gx = 120; gx <= 760; gx += 160) {
        for (let gy = 90; gy <= 350; gy += 130) {
          const spot = findNearestValidCueSpot(state, gx, gy);
          const res = findBestShotFromPosition(state, spot.x, spot.y, targets);
          if (res.found && res.score > bestPlaceScore) {
            bestPlaceScore = res.score;
            placeX = spot.x;
            placeY = spot.y;
            bestShot = res;
          }
        }
      }
    }

    evalCueX = placeX;
    evalCueY = placeY;
  } else {
    bestShot = findBestShotFromPosition(state, evalCueX, evalCueY, targets);
  }

  // Fallback: direct legal hit if all pocket paths are blocked
  if (!bestShot.found && targets.length > 0) {
    let bestDirectDist = Infinity;
    for (let i = 0; i < targets.length; i++) {
      const tBall = state.balls[targets[i]];
      if (
        segmentClearOfBalls(
          state,
          evalCueX,
          evalCueY,
          tBall.x,
          tBall.y,
          0,
          tBall.id,
          BALL_R * 2 + 0.5,
        )
      ) {
        const d = Math.hypot(tBall.x - evalCueX, tBall.y - evalCueY);
        if (d < bestDirectDist) {
          bestDirectDist = d;
          bestShot.found = true;
          bestShot.angle = Math.atan2(tBall.y - evalCueY, tBall.x - evalCueX);
          bestShot.power = clamp(d / 800 + 0.25, 0.32, 0.65);
          bestShot.spinX = 0;
          bestShot.spinY = 0;
        }
      }
    }
  }

  // Last-resort: aim toward first remaining target
  if (!bestShot.found && targets.length > 0) {
    const tBall = state.balls[targets[0]];
    bestShot.angle = Math.atan2(tBall.y - evalCueY, tBall.x - evalCueX);
    bestShot.power = 0.45;
  }

  const maxJitter = level === 'verygood' ? 0.0025 : level === 'good' ? 0.016 : 0.055;
  const jitter = (nextRand(state) - 0.5) * 2 * maxJitter;
  const finalAngle = normalizeAngle(bestShot.angle + jitter);

  const plan: CpuPlan = {
    angle: finalAngle,
    power: clamp(bestShot.power, 0.2, 0.96),
    spinX: bestShot.spinX,
    spinY: bestShot.spinY,
  };
  if (needPlacement && placeX !== undefined && placeY !== undefined) {
    plan.placeX = placeX;
    plan.placeY = placeY;
  }
  return plan;
}

export function step(state: PoolState, dt: number, events: PoolEvent[]): void {
  const clampedDt = Number.isFinite(dt) ? clamp(dt, 0, MAX_DT) : 0;

  // Advance pocket drop animation smoothly
  for (let i = 0; i < state.balls.length; i++) {
    const b = state.balls[i];
    if (b.pocketed && b.pocketAnim < 1) {
      b.pocketAnim = Math.min(1, b.pocketAnim + clampedDt * 4.5);
    }
  }

  if (state.phase === 'over') return;

  // Auto-enter cpuThink if CPU owns the turn in aim or ballInHand
  if (
    state.mode === 'cpu' &&
    state.turn === 1 &&
    (state.phase === 'aim' || state.phase === 'ballInHand')
  ) {
    beginCpuTurn(state, state.phase === 'ballInHand');
  }

  if (state.phase === 'cpuThink') {
    if (!state.cpuPlan) {
      state.cpuPlan = chooseComputerShot(state);
    }
    state.cpuTimer -= clampedDt;
    const progress =
      state.cpuDuration > 0 ? clamp(1 - Math.max(0, state.cpuTimer) / state.cpuDuration, 0, 1) : 1;
    const delta = normalizeAngle(state.cpuPlan.angle - state.cpuStartAngle);
    state.aimAngle = normalizeAngle(state.cpuStartAngle + delta * progress);

    if (state.cpuTimer <= 0) {
      const plan = state.cpuPlan;
      if (plan.placeX !== undefined && plan.placeY !== undefined) {
        const spot = findNearestValidCueSpot(state, plan.placeX, plan.placeY);
        state.phase = 'ballInHand';
        placeCueBall(state, spot.x, spot.y);
      } else {
        state.phase = 'aim';
      }
      setSpin(state, plan.spinX, plan.spinY);
      strikeCue(state, plan.angle, plan.power, events);
    }
    return;
  }

  if (state.phase !== 'moving') return;

  state.simAccum += clampedDt;
  const eps = 1e-12;
  while (state.simAccum + eps >= DT_STEP && state.phase === 'moving') {
    state.simAccum = Math.max(0, state.simAccum - DT_STEP);
    state.shotElapsed += DT_STEP;

    const stillMoving = stepPhysicsTick(state, events);
    if (!stillMoving || state.shotElapsed >= MAX_SHOT_SECONDS) {
      for (let i = 0; i < state.balls.length; i++) {
        const b = state.balls[i];
        b.vx = 0;
        b.vy = 0;
        b.sx = 0;
        b.sy = 0;
        b.wz = 0;
      }
      state.simAccum = 0;
      resolveShot(state, events);
      break;
    }
  }
}
