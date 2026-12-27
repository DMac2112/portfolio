// Rusty Trail — pure deterministic 240 Hz 4-body moped physics engine.
// ZERO DOM, ZERO React, ZERO WebAudio, ZERO Math.random, zero per-frame allocations.

import {
  TRACKS,
  type BarnDef,
  type BellDef,
  type CreekDef,
  type FenceDef,
  type GateDef,
  type PropKind,
  type SkyTint,
  type TerrainProp,
  type TrackDef,
  type TreeDef,
  type Vec2,
} from './tracks';

export { TRACKS };
export type {
  BarnDef,
  BellDef,
  CreekDef,
  FenceDef,
  GateDef,
  PropKind,
  SkyTint,
  TerrainProp,
  TrackDef,
  TreeDef,
  Vec2,
};

export const DT_STEP = 1 / 240;
export const MAX_DT = 0.05;
export const GRAVITY = 16.0;
export const WHEEL_R = 0.42;
export const HEAD_R = 0.25;
export const FRAME_R = 0.34;
export const WHEELBASE_HALF = 0.84;
export const WHEEL_LOCAL_Y = 0.52;
export const HEAD_LOCAL_Y = -0.78;
export const MAX_SUSP_TRAVEL = 0.46;
export const BELL_COLLECT_R = 0.62;
export const GATE_WIDTH = 1.6;
export const GATE_HEIGHT = 2.6;
export const BELL_COUNT = 5;

const M_FRAME = 1.0;
const I_FRAME = 0.44;
const M_WHEEL = 0.30;
const M_HEAD = 0.14;

const K_SUSP = 210.0;
const C_SUSP = 18.0;
const K_HEAD = 140.0;
const C_HEAD = 16.0;
const MAX_HEAD_STRETCH = 0.36;

const LEAN_ACCEL = 15.5;
const OMEGA_DAMP = 1.6;
const MAX_OMEGA = 8.5;
const SHIFT_RATE = 6.5;

const DRIVE_ACCEL = 32.0;
const MAX_DRIVE_SPEED = 16.8;
const BRAKE_DECEL = 36.0;
const WHEELIE_TORQUE = 5.4;
const LOW_SPEED_BOOST = 12.0;
const BOOST_CUTOFF_SPEED = 14.5;

const ACCUM_EPS = 1e-9;
const LAND_IMPACT_MIN = 4.2;

export interface RideInput {
  gas: boolean;
  brake: boolean;
  leanLeft: boolean;
  leanRight: boolean;
  turn?: boolean;
}

export type RidePhase = 'ready' | 'riding' | 'crashed' | 'finished';

export interface WheelState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  spin: number;
  omegaSpin: number;
  grounded: boolean;
  normalX: number;
  normalY: number;
  compression: number;
}

export interface FrameState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  omega: number;
}

export interface HeadState {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export interface BellState {
  x: number;
  y: number;
  collected: boolean;
}

export type BikeEvent =
  | { type: 'start' }
  | { type: 'bell'; index: number; collected: number; x: number; y: number }
  | { type: 'gate_open' }
  | { type: 'land'; intensity: number; x: number; y: number }
  | { type: 'turn'; facing: 1 | -1 }
  | { type: 'crash'; x: number; y: number }
  | { type: 'finish'; trackIndex: number; timeSec: number };

export interface BikeState {
  trackIndex: number;
  track: TrackDef;
  phase: RidePhase;
  timeSec: number;
  accumulator: number;
  facing: 1 | -1;
  riderShift: number;
  rpm: number;
  frame: FrameState;
  wheelL: WheelState;
  wheelR: WheelState;
  head: HeadState;
  bells: BellState[];
  bellsCollected: number;
  gateOpen: boolean;
  loopPhase: Uint8Array;
  prevTurnInput: boolean;
}

interface HitOut {
  hit: boolean;
  nx: number;
  ny: number;
  impact: number;
}

interface TerrainOut {
  grounded: boolean;
  nx: number;
  ny: number;
  maxImpact: number;
}

const hitScratch: HitOut = { hit: false, nx: 0, ny: -1, impact: 0 };
const terrainOutScratch: TerrainOut = { grounded: false, nx: 0, ny: -1, maxImpact: 0 };

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function findGroundSegmentIndex(ground: readonly Vec2[], x: number): number {
  const n = ground.length;
  if (n < 2) return 0;
  if (x <= ground[0].x) return 0;
  if (x >= ground[n - 1].x) return n - 2;

  let lo = 0;
  let hi = n - 2;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const ax = ground[mid].x;
    const bx = ground[mid + 1].x;
    if (x < ax) {
      hi = mid - 1;
    } else if (x > bx) {
      lo = mid + 1;
    } else {
      return mid;
    }
  }
  return clamp(lo, 0, n - 2);
}

/** Exact piecewise-linear ground elevation at any world X coordinate. */
export function groundYAt(track: TrackDef, x: number): number {
  const g = track.ground;
  const n = g.length;
  if (n === 0) return 0;
  if (n === 1 || x <= g[0].x) return g[0].y;
  if (x >= g[n - 1].x) return g[n - 1].y;

  const idx = findGroundSegmentIndex(g, x);
  const a = g[idx];
  const b = g[idx + 1];
  const span = b.x - a.x;
  if (span <= 1e-9) return a.y;
  const t = (x - a.x) / span;
  return a.y + (b.y - a.y) * t;
}

function groundNormalAt(track: TrackDef, x: number): void {
  const g = track.ground;
  const n = g.length;
  if (n < 2) {
    hitScratch.nx = 0;
    hitScratch.ny = -1;
    return;
  }
  const idx = findGroundSegmentIndex(g, x);
  const a = g[idx];
  const b = g[idx + 1];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len <= 1e-9) {
    hitScratch.nx = 0;
    hitScratch.ny = -1;
    return;
  }
  hitScratch.nx = dy / len;
  hitScratch.ny = -dx / len;
}

function resolveSegmentBody(
  body: { x: number; y: number; vx: number; vy: number },
  radius: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  isGround: boolean,
  oneWay: boolean,
  normalFlip: boolean,
  restitution: number,
): boolean {
  const abx = bx - ax;
  const aby = by - ay;
  const abLenSq = abx * abx + aby * aby;
  if (abLenSq < 1e-10) return false;

  const invLen = 1 / Math.sqrt(abLenSq);
  let nx = aby * invLen;
  let ny = -abx * invLen;
  if (normalFlip) {
    nx = -nx;
    ny = -ny;
  }

  const apx = body.x - ax;
  const apy = body.y - ay;
  const tRaw = (apx * abx + apy * aby) / abLenSq;
  const t = tRaw < 0 ? 0 : tRaw > 1 ? 1 : tRaw;
  const qx = ax + abx * t;
  const qy = ay + aby * t;

  const dx = body.x - qx;
  const dy = body.y - qy;
  const distSq = dx * dx + dy * dy;
  const side = dx * nx + dy * ny;
  const vn = body.vx * nx + body.vy * ny;

  if (oneWay) {
    if (side < -0.22 || vn > 1.2 || distSq >= radius * radius) return false;
  } else if (isGround) {
    if (side >= 0) {
      if (distSq >= radius * radius) return false;
    } else if (tRaw < -0.02 || tRaw > 1.02 || side < -2.5) {
      return false;
    }
  } else {
    if (side < -0.28 || distSq >= radius * radius) return false;
  }

  let px: number;
  let py: number;
  let pen: number;
  if (side > 1e-5 && distSq > 1e-10) {
    const dist = Math.sqrt(distSq);
    px = dx / dist;
    py = dy / dist;
    pen = radius - dist;
  } else {
    px = nx;
    py = ny;
    pen = radius - side;
  }

  if (pen <= 0) return false;

  body.x += px * pen;
  body.y += py * pen;

  const vDotP = body.vx * px + body.vy * py;
  let impact = 0;
  if (vDotP < 0) {
    impact = -vDotP;
    const bounce = impact > 1.5 ? restitution : 0;
    body.vx -= (1 + bounce) * vDotP * px;
    body.vy -= (1 + bounce) * vDotP * py;
  }

  hitScratch.hit = true;
  hitScratch.nx = px;
  hitScratch.ny = py;
  hitScratch.impact = impact;
  return true;
}

function shouldSkipLoopSegment(
  loopMode: number,
  segIndex: number,
  segCount: number,
): boolean {
  // loopMode 0: left-side entry / left-side exit -> keep right & top solid, open bottom-left arc
  // loopMode 1: right-side exit / right-side entry -> keep left & top solid, open bottom-right arc
  if (loopMode === 0 && segIndex >= segCount - 8) return true;
  if (loopMode === 1 && segIndex < 8) return true;
  return false;
}

function applyGroundFloorGuard(
  track: TrackDef,
  body: { x: number; y: number; vx: number; vy: number },
  radius: number,
): void {
  const gy = groundYAt(track, body.x);
  if (body.y > gy - radius) {
    body.y = gy - radius;
    groundNormalAt(track, body.x);
    const vn = body.vx * hitScratch.nx + body.vy * hitScratch.ny;
    if (vn < 0) {
      const impact = -vn;
      if (impact > terrainOutScratch.maxImpact) terrainOutScratch.maxImpact = impact;
      body.vx -= vn * hitScratch.nx;
      body.vy -= vn * hitScratch.ny;
    } else if (body.vy > 0) {
      if (body.vy > terrainOutScratch.maxImpact) terrainOutScratch.maxImpact = body.vy;
      body.vy = 0;
    }
    terrainOutScratch.grounded = true;
    terrainOutScratch.nx = hitScratch.nx;
    terrainOutScratch.ny = hitScratch.ny;
  }
}

function resolveBodyAgainstTerrain(
  state: BikeState,
  body: { x: number; y: number; vx: number; vy: number },
  radius: number,
  restitution: number,
  isWheel: boolean,
): void {
  const { track, loopPhase } = state;
  const g = track.ground;
  terrainOutScratch.grounded = false;
  terrainOutScratch.nx = 0;
  terrainOutScratch.ny = -1;
  terrainOutScratch.maxImpact = 0;

  // Check nearby main ground polyline segments
  const centerIdx = findGroundSegmentIndex(g, body.x);
  const startIdx = Math.max(0, centerIdx - 4);
  const endIdx = Math.min(g.length - 2, centerIdx + 4);
  for (let i = startIdx; i <= endIdx; i++) {
    const a = g[i];
    const b = g[i + 1];
    if (
      resolveSegmentBody(
        body,
        radius,
        a.x,
        a.y,
        b.x,
        b.y,
        true,
        false,
        false,
        restitution,
      )
    ) {
      terrainOutScratch.grounded = true;
      terrainOutScratch.nx = hitScratch.nx;
      terrainOutScratch.ny = hitScratch.ny;
      if (hitScratch.impact > terrainOutScratch.maxImpact) {
        terrainOutScratch.maxImpact = hitScratch.impact;
      }
    }
  }

  // Hard ground floor guard: guarantees zero tunneling at any speed
  applyGroundFloorGuard(track, body, radius);

  // Keep bike inside world pasture borders (soft wooden fence stop)
  if (g.length >= 2) {
    const minX = g[0].x + 2.0 + radius;
    const maxX = g[g.length - 1].x - 2.0 - radius;
    if (body.x < minX) {
      body.x = minX;
      if (body.vx < 0) body.vx = -body.vx * 0.2;
    } else if (body.x > maxX) {
      body.x = maxX;
      if (body.vx > 0) body.vx = -body.vx * 0.2;
    }
  }

  // Check solid & one-way props
  const props = track.props;
  for (let p = 0; p < props.length; p++) {
    const prop = props[p];
    const pts = prop.points;
    const segCount = pts.length - 1;
    const isLoop = prop.kind === 'loop';
    const loopMode = isLoop ? loopPhase[p] : 0;
    const oneWay = Boolean(prop.oneWay);
    const flip = Boolean(prop.normalFlip);

    for (let i = 0; i < segCount; i++) {
      if (isLoop && shouldSkipLoopSegment(loopMode, i, segCount)) continue;
      const a = pts[i];
      const b = pts[i + 1];
      if (
        resolveSegmentBody(
          body,
          radius,
          a.x,
          a.y,
          b.x,
          b.y,
          false,
          oneWay,
          flip,
          restitution,
        )
      ) {
        terrainOutScratch.grounded = true;
        terrainOutScratch.nx = hitScratch.nx;
        terrainOutScratch.ny = hitScratch.ny;
        if (hitScratch.impact > terrainOutScratch.maxImpact) {
          terrainOutScratch.maxImpact = hitScratch.impact;
        }
        if (!isWheel && prop.kind !== 'loop') {
          // Mild skidplate drag on frame belly scrape
          const tx = -hitScratch.ny;
          const ty = hitScratch.nx;
          const vt = body.vx * tx + body.vy * ty;
          body.vx -= tx * vt * 0.04;
          body.vy -= ty * vt * 0.04;
        }
      }
    }
  }

  // Re-run hard ground floor guard after props so no prop contact pushes below ground level
  applyGroundFloorGuard(track, body, radius);
}

function segmentCircleTouchesAirSide(
  cx: number,
  cy: number,
  radius: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  normalFlip: boolean,
): boolean {
  const abx = bx - ax;
  const aby = by - ay;
  const abLenSq = abx * abx + aby * aby;
  if (abLenSq < 1e-10) return false;

  const invLen = 1 / Math.sqrt(abLenSq);
  let nx = aby * invLen;
  let ny = -abx * invLen;
  if (normalFlip) {
    nx = -nx;
    ny = -ny;
  }

  const apx = cx - ax;
  const apy = cy - ay;
  const tRaw = (apx * abx + apy * aby) / abLenSq;
  const t = tRaw < 0 ? 0 : tRaw > 1 ? 1 : tRaw;
  const dx = cx - (ax + abx * t);
  const dy = cy - (ay + aby * t);
  const distSq = dx * dx + dy * dy;
  if (distSq >= radius * radius) return false;

  const side = dx * nx + dy * ny;
  return side >= -0.25;
}

function checkHeadCrash(state: BikeState): boolean {
  const { head, track, loopPhase } = state;
  const gy = groundYAt(track, head.x);
  if (head.y >= gy - HEAD_R) return true;

  const g = track.ground;
  const centerIdx = findGroundSegmentIndex(g, head.x);
  const startIdx = Math.max(0, centerIdx - 3);
  const endIdx = Math.min(g.length - 2, centerIdx + 3);
  for (let i = startIdx; i <= endIdx; i++) {
    if (
      segmentCircleTouchesAirSide(
        head.x,
        head.y,
        HEAD_R,
        g[i].x,
        g[i].y,
        g[i + 1].x,
        g[i + 1].y,
        false,
      )
    ) {
      return true;
    }
  }

  const props = track.props;
  for (let p = 0; p < props.length; p++) {
    const prop = props[p];
    if (prop.oneWay) continue;
    const pts = prop.points;
    const segCount = pts.length - 1;
    const isLoop = prop.kind === 'loop';
    const loopMode = isLoop ? loopPhase[p] : 0;
    const flip = Boolean(prop.normalFlip);
    for (let i = 0; i < segCount; i++) {
      if (isLoop && shouldSkipLoopSegment(loopMode, i, segCount)) continue;
      if (
        segmentCircleTouchesAirSide(
          head.x,
          head.y,
          HEAD_R,
          pts[i].x,
          pts[i].y,
          pts[i + 1].x,
          pts[i + 1].y,
          flip,
        )
      ) {
        return true;
      }
    }
  }

  return false;
}

function updateLoopStates(state: BikeState): void {
  const props = state.track.props;
  const fx = state.frame.x;
  const fy = state.frame.y;
  const fvx = state.frame.vx;

  for (let p = 0; p < props.length; p++) {
    const prop = props[p];
    if (prop.kind !== 'loop' || prop.points.length < 8) continue;

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < prop.points.length; i++) {
      const pt = prop.points[i];
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
    const cx = 0.5 * (minX + maxX);
    const cy = 0.5 * (minY + maxY);
    const r = 0.5 * (maxX - minX);

    const mode = state.loopPhase[p];
    if (fx < cx - r - 1.5) {
      state.loopPhase[p] = 0;
    } else if (fx > cx + r + 1.5) {
      state.loopPhase[p] = 1;
    } else if (fy < cy - 0.5 && fy >= cy - r - 1.5) {
      if (mode === 0 && fvx < -0.5 && fx < cx + 0.5) {
        state.loopPhase[p] = 1;
      } else if (mode === 1 && fvx > 0.5 && fx > cx - 0.5) {
        state.loopPhase[p] = 0;
      }
    }
  }
}

function clampWheelJoint(
  frame: FrameState,
  wheel: WheelState,
  side: number,
  moveWheel: boolean,
): void {
  const cosA = Math.cos(frame.angle);
  const sinA = Math.sin(frame.angle);
  const lx = side * WHEELBASE_HALF;
  const ly = WHEEL_LOCAL_Y;
  const tx = frame.x + (lx * cosA - ly * sinA);
  const ty = frame.y + (lx * sinA + ly * cosA);

  const dx = wheel.x - tx;
  const dy = wheel.y - ty;
  const dist = Math.hypot(dx, dy);
  if (dist <= MAX_SUSP_TRAVEL || dist < 1e-9) return;

  const ux = dx / dist;
  const uy = dy / dist;
  const err = dist - MAX_SUSP_TRAVEL;

  if (moveWheel) {
    wheel.x -= ux * err * 0.75;
    wheel.y -= uy * err * 0.75;
    frame.x += ux * err * 0.25;
    frame.y += uy * err * 0.25;

    const vRel = (wheel.vx - frame.vx) * ux + (wheel.vy - frame.vy) * uy;
    if (vRel > 0) {
      wheel.vx -= ux * vRel * 0.75;
      wheel.vy -= uy * vRel * 0.75;
      frame.vx += ux * vRel * 0.25;
      frame.vy += uy * vRel * 0.25;
    }
  } else {
    frame.x += ux * err;
    frame.y += uy * err;
    const vRel = (wheel.vx - frame.vx) * ux + (wheel.vy - frame.vy) * uy;
    if (vRel > 0) {
      frame.vx += ux * vRel;
      frame.vy += uy * vRel;
    }
  }
}

function clampHeadJoint(state: BikeState): void {
  const { frame, head } = state;
  const cosA = Math.cos(frame.angle);
  const sinA = Math.sin(frame.angle);
  const hx = -0.14 * state.facing + state.riderShift * 0.32;
  const hy = HEAD_LOCAL_Y;
  const htx = frame.x + (hx * cosA - hy * sinA);
  const hty = frame.y + (hx * sinA + hy * cosA);

  const dx = head.x - htx;
  const dy = head.y - hty;
  const dist = Math.hypot(dx, dy);
  if (dist <= MAX_HEAD_STRETCH || dist < 1e-9) return;

  const ux = dx / dist;
  const uy = dy / dist;
  head.x = htx + ux * MAX_HEAD_STRETCH;
  head.y = hty + uy * MAX_HEAD_STRETCH;

  const vRel = (head.vx - frame.vx) * ux + (head.vy - frame.vy) * uy;
  if (vRel > 0) {
    head.vx -= ux * vRel * 0.85;
    head.vy -= uy * vRel * 0.85;
  }
}

function applyAirDrag(body: { vx: number; vy: number }, dt: number): void {
  const spd = Math.hypot(body.vx, body.vy);
  if (spd <= 1e-6) return;
  const dragFactor = Math.max(0, 1 - (0.0055 * spd + 0.035) * dt);
  body.vx *= dragFactor;
  body.vy *= dragFactor;
}

function checkBellsAndGate(state: BikeState, events: BikeEvent[]): void {
  const { bells, wheelL, wheelR, frame, head } = state;
  const rWheelSq = (BELL_COLLECT_R + WHEEL_R) * (BELL_COLLECT_R + WHEEL_R);
  const rFrameSq = (BELL_COLLECT_R + FRAME_R) * (BELL_COLLECT_R + FRAME_R);
  const rHeadSq = (BELL_COLLECT_R + HEAD_R) * (BELL_COLLECT_R + HEAD_R);

  for (let i = 0; i < bells.length; i++) {
    const b = bells[i];
    if (b.collected) continue;

    const dl = (wheelL.x - b.x) * (wheelL.x - b.x) + (wheelL.y - b.y) * (wheelL.y - b.y);
    const dr = (wheelR.x - b.x) * (wheelR.x - b.x) + (wheelR.y - b.y) * (wheelR.y - b.y);
    const df = (frame.x - b.x) * (frame.x - b.x) + (frame.y - b.y) * (frame.y - b.y);
    const dh = (head.x - b.x) * (head.x - b.x) + (head.y - b.y) * (head.y - b.y);

    if (dl < rWheelSq || dr < rWheelSq || df < rFrameSq || dh < rHeadSq) {
      b.collected = true;
      state.bellsCollected += 1;
      events.push({
        type: 'bell',
        index: i,
        collected: state.bellsCollected,
        x: b.x,
        y: b.y,
      });
      if (state.bellsCollected === BELL_COUNT) {
        state.gateOpen = true;
        events.push({ type: 'gate_open' });
      }
    }
  }

  if (state.gateOpen) {
    const gx = state.track.gate.x;
    const gy = state.track.gate.y - GATE_HEIGHT * 0.45;
    const hw = GATE_WIDTH * 0.7;
    const hh = GATE_HEIGHT * 0.65;

    const inside =
      (Math.abs(frame.x - gx) < hw && Math.abs(frame.y - gy) < hh) ||
      (Math.abs(wheelL.x - gx) < hw && Math.abs(wheelL.y - gy) < hh) ||
      (Math.abs(wheelR.x - gx) < hw && Math.abs(wheelR.y - gy) < hh);

    if (inside) {
      state.phase = 'finished';
      events.push({
        type: 'finish',
        trackIndex: state.trackIndex,
        timeSec: state.timeSec,
      });
    }
  }
}

function substep(state: BikeState, input: RideInput, events: BikeEvent[]): void {
  const dt = DT_STEP;
  const { frame, wheelL, wheelR, head } = state;

  state.timeSec += dt;

  // 1. Gravity on all 4 coupled bodies
  frame.vy += GRAVITY * dt;
  wheelL.vy += GRAVITY * dt;
  wheelR.vy += GRAVITY * dt;
  head.vy += GRAVITY * dt;

  // 2. Rider weight shift & lean torque
  const targetShift = (input.leanRight ? 1 : 0) - (input.leanLeft ? 1 : 0);
  const shiftDiff = targetShift - state.riderShift;
  const maxShiftDelta = SHIFT_RATE * dt;
  if (Math.abs(shiftDiff) <= maxShiftDelta) {
    state.riderShift = targetShift;
  } else {
    state.riderShift += (shiftDiff > 0 ? 1 : -1) * maxShiftDelta;
  }

  if (targetShift !== 0) {
    frame.omega += targetShift * LEAN_ACCEL * dt;
  } else {
    frame.omega *= 1 - OMEGA_DAMP * dt;
  }
  frame.omega = clamp(frame.omega, -MAX_OMEGA, MAX_OMEGA);

  // 3. Spring-damper suspension for both wheels and head
  const cosA = Math.cos(frame.angle);
  const sinA = Math.sin(frame.angle);

  for (let s = 0; s < 2; s++) {
    const side = s === 0 ? -1 : 1;
    const w = s === 0 ? wheelL : wheelR;
    const lx = side * WHEELBASE_HALF;
    const ly = WHEEL_LOCAL_Y;
    const rx = lx * cosA - ly * sinA;
    const ry = lx * sinA + ly * cosA;
    const tx = frame.x + rx;
    const ty = frame.y + ry;
    const tvx = frame.vx - frame.omega * ry;
    const tvy = frame.vy + frame.omega * rx;

    const fx = K_SUSP * (tx - w.x) + C_SUSP * (tvx - w.vx);
    const fy = K_SUSP * (ty - w.y) + C_SUSP * (tvy - w.vy);

    w.vx += (fx / M_WHEEL) * dt;
    w.vy += (fy / M_WHEEL) * dt;
    frame.vx -= (fx / M_FRAME) * dt;
    frame.vy -= (fy / M_FRAME) * dt;
    frame.omega -= ((rx * fy - ry * fx) / I_FRAME) * dt;

    const comp = (tx - w.x) * -sinA + (ty - w.y) * cosA;
    w.compression = clamp(comp, -MAX_SUSP_TRAVEL, MAX_SUSP_TRAVEL);
  }

  const hlx = -0.14 * state.facing + state.riderShift * 0.32;
  const hly = HEAD_LOCAL_Y;
  const hrx = hlx * cosA - hly * sinA;
  const hry = hlx * sinA + hly * cosA;
  const htx = frame.x + hrx;
  const hty = frame.y + hry;
  const htvx = frame.vx - frame.omega * hry;
  const htvy = frame.vy + frame.omega * hrx;

  const hfx = K_HEAD * (htx - head.x) + C_HEAD * (htvx - head.vx);
  const hfy = K_HEAD * (hty - head.y) + C_HEAD * (htvy - head.vy);
  head.vx += (hfx / M_HEAD) * dt;
  head.vy += (hfy / M_HEAD) * dt;
  frame.vx -= (hfx / M_FRAME) * dt * 0.5;
  frame.vy -= (hfy / M_FRAME) * dt * 0.5;
  frame.omega -= ((hrx * hfy - hry * hfx) / I_FRAME) * dt * 0.5;

  // 4. Drive, brake, rolling resistance & air drag
  const driven = state.facing === 1 ? wheelL : wheelR;
  for (let s = 0; s < 2; s++) {
    const w = s === 0 ? wheelL : wheelR;
    if (w.grounded) {
      const tx = -w.normalY * state.facing;
      const ty = w.normalX * state.facing;
      const vt = w.vx * tx + w.vy * ty;

      if (w === driven && input.gas) {
        if (vt < MAX_DRIVE_SPEED) {
          const dv = Math.min(DRIVE_ACCEL * dt, MAX_DRIVE_SPEED - vt);
          w.vx += tx * dv;
          w.vy += ty * dv;
          if (vt < BOOST_CUTOFF_SPEED) {
            const boostRatio = (BOOST_CUTOFF_SPEED - Math.max(0, vt)) / BOOST_CUTOFF_SPEED;
            const frameAccel = (LOW_SPEED_BOOST * boostRatio) / M_FRAME;
            frame.vx += tx * frameAccel * dt;
            frame.vy += ty * frameAccel * dt;
          }
        }
        if (vt < MAX_DRIVE_SPEED * 0.94) {
          frame.omega -= state.facing * WHEELIE_TORQUE * dt;
        }
        w.omegaSpin = Math.max(vt / WHEEL_R, 14) * state.facing;
      } else if (input.brake) {
        const decel = BRAKE_DECEL * dt;
        if (Math.abs(vt) <= decel) {
          w.vx -= tx * vt;
          w.vy -= ty * vt;
        } else {
          const sign = vt > 0 ? 1 : -1;
          w.vx -= tx * sign * decel;
          w.vy -= ty * sign * decel;
        }
        w.omegaSpin = 0;
      } else {
        w.vx -= tx * vt * 0.25 * dt;
        w.vy -= ty * vt * 0.25 * dt;
        w.omegaSpin = (vt / WHEEL_R) * state.facing;
      }
    } else if (w === driven && input.gas) {
      w.omegaSpin = Math.min(w.omegaSpin * state.facing + 45 * dt, 38) * state.facing;
    } else if (input.brake) {
      w.omegaSpin *= 1 - 12 * dt;
    } else {
      w.omegaSpin *= 1 - 1.5 * dt;
    }
  }

  applyAirDrag(frame, dt);
  applyAirDrag(wheelL, dt);
  applyAirDrag(wheelR, dt);
  applyAirDrag(head, dt);

  frame.omega = clamp(frame.omega, -MAX_OMEGA, MAX_OMEGA);

  // 5. Integrate positions
  frame.x += frame.vx * dt;
  frame.y += frame.vy * dt;
  frame.angle += frame.omega * dt;

  wheelL.x += wheelL.vx * dt;
  wheelL.y += wheelL.vy * dt;
  wheelL.spin += wheelL.omegaSpin * dt;

  wheelR.x += wheelR.vx * dt;
  wheelR.y += wheelR.vy * dt;
  wheelR.spin += wheelR.omegaSpin * dt;

  head.x += head.vx * dt;
  head.y += head.vy * dt;

  // Soft pre-collision suspension bounds & head stretch clamp
  clampWheelJoint(frame, wheelL, -1, true);
  clampWheelJoint(frame, wheelR, 1, true);
  clampHeadJoint(state);

  updateLoopStates(state);

  // 6. 3-iteration Terrain Collision Solver
  const wasGroundedL = wheelL.grounded;
  const wasGroundedR = wheelR.grounded;
  let impactL = 0;
  let impactR = 0;
  let groundedL = false;
  let groundedR = false;
  let nxL = 0;
  let nyL = -1;
  let nxR = 0;
  let nyR = -1;

  for (let iter = 0; iter < 3; iter++) {
    resolveBodyAgainstTerrain(state, wheelL, WHEEL_R, 0.06, true);
    if (terrainOutScratch.grounded) {
      groundedL = true;
      nxL = terrainOutScratch.nx;
      nyL = terrainOutScratch.ny;
      if (terrainOutScratch.maxImpact > impactL) impactL = terrainOutScratch.maxImpact;
    }

    resolveBodyAgainstTerrain(state, wheelR, WHEEL_R, 0.06, true);
    if (terrainOutScratch.grounded) {
      groundedR = true;
      nxR = terrainOutScratch.nx;
      nyR = terrainOutScratch.ny;
      if (terrainOutScratch.maxImpact > impactR) impactR = terrainOutScratch.maxImpact;
    }

    resolveBodyAgainstTerrain(state, frame, FRAME_R, 0.04, false);
  }

  wheelL.grounded = groundedL;
  if (groundedL) {
    wheelL.normalX = nxL;
    wheelL.normalY = nyL;
    if (!wasGroundedL && impactL > LAND_IMPACT_MIN) {
      events.push({
        type: 'land',
        intensity: clamp((impactL - LAND_IMPACT_MIN) / 10, 0.05, 1),
        x: wheelL.x,
        y: wheelL.y + WHEEL_R,
      });
    }
  }

  wheelR.grounded = groundedR;
  if (groundedR) {
    wheelR.normalX = nxR;
    wheelR.normalY = nyR;
    if (!wasGroundedR && impactR > LAND_IMPACT_MIN) {
      events.push({
        type: 'land',
        intensity: clamp((impactR - LAND_IMPACT_MIN) / 10, 0.05, 1),
        x: wheelR.x,
        y: wheelR.y + WHEEL_R,
      });
    }
  }

  // Post-collision frame-only bump stop so grounded wheels never clip back underground
  clampWheelJoint(frame, wheelL, -1, false);
  clampWheelJoint(frame, wheelR, 1, false);
  clampHeadJoint(state);

  // Smooth engine RPM for audio
  const targetRpm = input.gas
    ? clamp(0.35 + (Math.abs(driven.omegaSpin) * WHEEL_R) / 22.0, 0.25, 1.0)
    : input.brake
      ? 0.12
      : 0.18 + Math.min(0.4, bikeSpeed(state) / 30.0);
  state.rpm += (targetRpm - state.rpm) * Math.min(1, 10 * dt);

  // 7. Check head collision -> fatal crash
  if (checkHeadCrash(state)) {
    state.phase = 'crashed';
    events.push({ type: 'crash', x: head.x, y: head.y });
    return;
  }

  // 8. Check bells & finish gate
  checkBellsAndGate(state, events);
}

function initStateForTrack(state: BikeState, trackIndex: number): void {
  const safeIndex = clamp(Math.floor(trackIndex), 0, TRACKS.length - 1);
  const track = TRACKS[safeIndex];
  const sx = track.startX;
  const wyL = groundYAt(track, sx - WHEELBASE_HALF) - WHEEL_R;
  const wyR = groundYAt(track, sx + WHEELBASE_HALF) - WHEEL_R;
  const midWheelY = 0.5 * (wyL + wyR);
  const initAngle = Math.atan2(wyR - wyL, WHEELBASE_HALF * 2);
  const frameY = midWheelY - WHEEL_LOCAL_Y + 0.0434;
  const headX = sx - 0.14;
  const headY = frameY + HEAD_LOCAL_Y + 0.016;

  state.trackIndex = safeIndex;
  state.track = track;
  state.phase = 'ready';
  state.timeSec = 0;
  state.accumulator = 0;
  state.facing = 1;
  state.riderShift = 0;
  state.rpm = 0.18;
  state.prevTurnInput = false;

  state.frame.x = sx;
  state.frame.y = frameY;
  state.frame.vx = 0;
  state.frame.vy = 0;
  state.frame.angle = initAngle;
  state.frame.omega = 0;

  state.wheelL.x = sx - WHEELBASE_HALF;
  state.wheelL.y = wyL;
  state.wheelL.vx = 0;
  state.wheelL.vy = 0;
  state.wheelL.spin = 0;
  state.wheelL.omegaSpin = 0;
  state.wheelL.grounded = true;
  state.wheelL.normalX = 0;
  state.wheelL.normalY = -1;
  state.wheelL.compression = 0.0434;

  state.wheelR.x = sx + WHEELBASE_HALF;
  state.wheelR.y = wyR;
  state.wheelR.vx = 0;
  state.wheelR.vy = 0;
  state.wheelR.spin = 0;
  state.wheelR.omegaSpin = 0;
  state.wheelR.grounded = true;
  state.wheelR.normalX = 0;
  state.wheelR.normalY = -1;
  state.wheelR.compression = 0.0434;

  state.head.x = headX;
  state.head.y = headY;
  state.head.vx = 0;
  state.head.vy = 0;

  state.bellsCollected = 0;
  state.gateOpen = false;
  for (let i = 0; i < BELL_COUNT; i++) {
    const bd = track.bells[i];
    if (state.bells[i]) {
      state.bells[i].x = bd.x;
      state.bells[i].y = bd.y;
      state.bells[i].collected = false;
    } else {
      state.bells[i] = { x: bd.x, y: bd.y, collected: false };
    }
  }

  if (state.loopPhase.length < track.props.length) {
    state.loopPhase = new Uint8Array(track.props.length);
  } else {
    state.loopPhase.fill(0);
  }
}

/** Create a new deterministic ride state on the given track index. */
export function createRide(trackIndex = 0): BikeState {
  const safeIndex = clamp(Math.floor(trackIndex), 0, TRACKS.length - 1);
  const track = TRACKS[safeIndex];
  const state: BikeState = {
    trackIndex: safeIndex,
    track,
    phase: 'ready',
    timeSec: 0,
    accumulator: 0,
    facing: 1,
    riderShift: 0,
    rpm: 0.18,
    frame: { x: 0, y: 0, vx: 0, vy: 0, angle: 0, omega: 0 },
    wheelL: {
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      spin: 0,
      omegaSpin: 0,
      grounded: true,
      normalX: 0,
      normalY: -1,
      compression: 0,
    },
    wheelR: {
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      spin: 0,
      omegaSpin: 0,
      grounded: true,
      normalX: 0,
      normalY: -1,
      compression: 0,
    },
    head: { x: 0, y: 0, vx: 0, vy: 0 },
    bells: [],
    bellsCollected: 0,
    gateOpen: false,
    loopPhase: new Uint8Array(Math.max(track.props.length, 4)),
    prevTurnInput: false,
  };
  initStateForTrack(state, safeIndex);
  return state;
}

/** Instantly reset the ride cleanly on the current or specified track. */
export function restartRide(state: BikeState, trackIndex = state.trackIndex): void {
  initStateForTrack(state, trackIndex);
}

/** Seamlessly reverse facing direction without teleporting either wheel. */
export function turnBike(state: BikeState, events: BikeEvent[]): void {
  if (state.phase === 'crashed' || state.phase === 'finished') return;
  state.facing = state.facing === 1 ? -1 : 1;
  events.push({ type: 'turn', facing: state.facing });
}

function isRideEnded(state: BikeState): boolean {
  return state.phase === 'crashed' || state.phase === 'finished';
}

/** Advance physics deterministically using fixed 240 Hz sub-steps. */
export function stepRide(
  state: BikeState,
  dt: number,
  input: RideInput,
  events: BikeEvent[],
): void {
  if (isRideEnded(state)) return;

  const turnNow = Boolean(input.turn);
  if (turnNow && !state.prevTurnInput) {
    turnBike(state, events);
  }
  state.prevTurnInput = turnNow;

  if (state.phase === 'ready') {
    if (!input.gas && !input.brake && !input.leanLeft && !input.leanRight) {
      return;
    }
    state.phase = 'riding';
    events.push({ type: 'start' });
  }

  const clampedDt = dt > 0 ? Math.min(dt, MAX_DT) : 0;
  if (clampedDt <= 0) return;

  state.accumulator += clampedDt;
  while (state.accumulator >= DT_STEP - ACCUM_EPS) {
    state.accumulator -= DT_STEP;
    if (state.accumulator < 0) state.accumulator = 0;
    substep(state, input, events);
    if (isRideEnded(state)) {
      state.accumulator = 0;
      break;
    }
  }
}

/** Current chassis speed in meters per second. */
export function bikeSpeed(state: BikeState): number {
  return Math.hypot(state.frame.vx, state.frame.vy);
}

/** Format ride elapsed seconds as MM:SS.cc (e.g. 00:24.83). */
export function formatRideTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '00:00.00';
  const totalCs = Math.floor(sec * 100 + 1e-6);
  const cs = totalCs % 100;
  const totalSec = Math.floor(totalCs / 100);
  const s = totalSec % 60;
  const m = Math.floor(totalSec / 60);
  return (
    String(m).padStart(2, '0') +
    ':' +
    String(s).padStart(2, '0') +
    '.' +
    String(cs).padStart(2, '0')
  );
}
