// Snow Smash — pure TypeScript arctic launch-distance engine for DominikOS.
// ZERO DOM, ZERO React, ZERO window/document/performance references.
// Plain-data state + pure functions, deterministic with optional 32-bit LCG seed,
// out-param events array, and zero per-frame heap allocation in step().

// -------------------------------- constants -------------------------------

export const PX_PER_M = 10;                  // 10 px = 1.0 meter
export const THROWS_PER_GAME = 5;

export const YETI_X = 0;
export const DROP_X = 34;
export const DROP_Y = 210;
export const STRIKE_Y = 72;
export const STRIKE_MIN_Y = 14;
export const STRIKE_MAX_Y = 142;
export const STRIKE_HALF_SPAN = 58;

export const GRAVITY = 490;                  // px/s^2 downward (+y is UP)
export const DROP_GRAVITY = 560;             // px/s^2 downward during cliff drop
export const AIR_DRAG = 0.00018;             // quadratic air drag coefficient

export const BALL_START_RADIUS = 10;
export const BALL_MAX_RADIUS = 26;
export const SNOW_GROWTH_RATE = 0.0045;      // radius px gained per px rolled on snow

export const SNOW_RESTITUTION = 0.56;
export const ICE_RESTITUTION = 0.78;
export const SNOW_DECEL = 145;               // px/s^2 base rolling decel on snow
export const ICE_DECEL = 22;                 // px/s^2 sliding decel on glacier ice

export const BUMP_WIDTH = 48;
export const BUMP_HEIGHT = 18;
export const BUMP_MIN_VX = 150;

export const SEAL_WIDTH = 48;
export const SEAL_TRIGGER_DX = 38;
export const SEAL_TRIGGER_MAX_Y = 54;
export const SEAL_LAUNCH_VY = 250;

export const HOLE_WIDTH = 34;
export const HOLE_MIN_X = 450;               // never place an ice-fishing hole before 45 m
export const HOLE_MAX_VX = 360;
export const HOLE_CATCH_PAD_Y = 6;

export const MIN_FEATURE_GAP = 115;          // strictly >= 95 px clear snow between features
export const TERRAIN_START_X = 140;
export const INITIAL_TERRAIN_X = 12000;      // pre-generated up to 1200 m (0 alloc in step)

export const SETTLE_VY = 18;
export const SETTLE_VX = 6;
export const LANDED_WAIT_S = 0.85;
export const SUMMARY_TAP_GUARD_S = 0.35;

export const SUB_DT = 1 / 120;
export const MAX_DT = 0.05;

// --------------------------------- types ----------------------------------

export type Phase = 'ready' | 'dropping' | 'flight' | 'landed' | 'summary';
export type YetiAnim = 'idle' | 'ready' | 'hit' | 'whiff';
export type FeatureKind = 'ice' | 'bump' | 'seal' | 'hole';
export type SurfaceKind = 'snow' | 'ice';

export interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  rot: number;
  rolling: boolean;
  sunk: boolean;
  onIce: boolean;
  flightTime: number;
  maxHeight: number;
  bounces: number;
}

export interface TerrainFeature {
  id: number;
  kind: FeatureKind;
  x: number;       // horizontal center in px
  width: number;   // full horizontal span in px
  triggered: boolean;
  animT: number;
}

export interface SnowSmashState {
  phase: Phase;
  phaseTimer: number;
  yetiAnim: YetiAnim;
  yetiAnimT: number;
  ball: Ball;
  features: TerrainFeature[];
  terrainCursor: number;
  terrainGenX: number;
  nextFeatureId: number;
  throws: number[];
  currentDistance: number;
  totalDistance: number;
  bestThrow: number;
  bestTotal: number;
  bestFlagX: number;
  passedFlag: boolean;
  time: number;
  accum: number;
  seed: number;
  rng: number;
  seeded: boolean;
}

export type SnowSmashEvent =
  | { type: 'drop'; x: number; y: number }
  | { type: 'whiff'; x: number; y: number }
  | { type: 'hit'; quality: number; angleDeg: number; speed: number }
  | { type: 'bounce'; x: number; vy: number; surface: SurfaceKind }
  | { type: 'ice_skip'; x: number; vx: number }
  | { type: 'bump'; x: number; vx: number; vy: number }
  | { type: 'seal'; x: number; vx: number; vy: number }
  | { type: 'splash'; x: number }
  | { type: 'flag_pass'; x: number }
  | { type: 'landed'; distance: number; throwIndex: number; sunk: boolean }
  | { type: 'newbest'; distance: number; x: number }
  | { type: 'summary'; totalDistance: number; bestThrow: number; bestTotal: number };

// -------------------------------- private ---------------------------------

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function nextRand(s: SnowSmashState): number {
  if (!s.seeded) return Math.random();
  s.rng = (s.rng * 1664525 + 1013904223) >>> 0;
  return (s.rng >>> 16) / 65536;
}

function randInt(s: SnowSmashState, bound: number): number {
  if (bound <= 0) return 0;
  if (!s.seeded) return Math.floor(Math.random() * bound);
  s.rng = (s.rng * 1664525 + 1013904223) >>> 0;
  return (s.rng >>> 16) % bound;
}

function makeBall(): Ball {
  return {
    x: DROP_X,
    y: DROP_Y,
    vx: 0,
    vy: 0,
    radius: BALL_START_RADIUS,
    rot: 0,
    rolling: false,
    sunk: false,
    onIce: false,
    flightTime: 0,
    maxHeight: DROP_Y,
    bounces: 0,
  };
}

function resetBallInPlace(b: Ball): void {
  b.x = DROP_X;
  b.y = DROP_Y;
  b.vx = 0;
  b.vy = 0;
  b.radius = BALL_START_RADIUS;
  b.rot = 0;
  b.rolling = false;
  b.sunk = false;
  b.onIce = false;
  b.flightTime = 0;
  b.maxHeight = DROP_Y;
  b.bounces = 0;
}

function generateTerrain(s: SnowSmashState, upToX: number): void {
  let cursor = s.terrainGenX;
  let prevKind: FeatureKind | null =
    s.features.length > 0 ? s.features[s.features.length - 1].kind : null;

  while (cursor < upToX) {
    const canHole = cursor >= HOLE_MIN_X && prevKind !== 'hole';
    const roll = nextRand(s);
    let kind: FeatureKind;
    if (!canHole) {
      if (roll < 0.38) kind = 'ice';
      else if (roll < 0.82 || prevKind === 'seal') kind = 'bump';
      else kind = 'seal';
    } else {
      if (roll < 0.35) kind = 'ice';
      else if (roll < 0.72) kind = 'bump';
      else if (roll < 0.86 && prevKind !== 'seal') kind = 'seal';
      else if (roll < 0.86) kind = 'bump';
      else kind = 'hole';
    }

    let width: number;
    if (kind === 'ice') width = 140 + randInt(s, 141);
    else if (kind === 'bump') width = BUMP_WIDTH;
    else if (kind === 'seal') width = SEAL_WIDTH;
    else width = HOLE_WIDTH;

    const cx = cursor + width * 0.5;
    s.features.push({
      id: s.nextFeatureId++,
      kind,
      x: cx,
      width,
      triggered: false,
      animT: 0,
    });

    prevKind = kind;
    const gap = MIN_FEATURE_GAP + randInt(s, 130);
    cursor = cx + width * 0.5 + gap;
  }

  s.terrainGenX = cursor;
}

function prepareNextThrow(s: SnowSmashState): void {
  s.phase = 'ready';
  s.phaseTimer = 0;
  s.yetiAnim = 'idle';
  s.yetiAnimT = 0;
  s.currentDistance = 0;
  s.passedFlag = false;
  s.accum = 0;
  resetBallInPlace(s.ball);
  // Every try has its own run of ice, bumps, seals and holes.
  s.features.length = 0;
  s.terrainCursor = 0;
  s.terrainGenX = TERRAIN_START_X;
  generateTerrain(s, INITIAL_TERRAIN_X);
}

function finishThrow(
  s: SnowSmashState,
  rawMeters: number,
  sunk: boolean,
  events: SnowSmashEvent[],
): void {
  const dist = round1(Math.max(0, rawMeters));
  s.currentDistance = dist;
  s.throws.push(dist);
  s.totalDistance = round1(s.totalDistance + dist);

  const priorBest = s.bestThrow;
  let newBest = false;
  if (dist > s.bestThrow) {
    s.bestThrow = dist;
    s.bestFlagX = round1(dist * PX_PER_M);
    if (priorBest > 0) newBest = true;
  }

  events.push({
    type: 'landed',
    distance: dist,
    throwIndex: s.throws.length - 1,
    sunk,
  });

  if (newBest) {
    events.push({ type: 'newbest', distance: dist, x: s.bestFlagX });
  }

  s.accum = 0;
  if (s.throws.length >= THROWS_PER_GAME) {
    if (s.totalDistance > s.bestTotal) {
      s.bestTotal = s.totalDistance;
    }
    s.phase = 'summary';
    s.phaseTimer = 0;
    events.push({
      type: 'summary',
      totalDistance: s.totalDistance,
      bestThrow: s.bestThrow,
      bestTotal: s.bestTotal,
    });
  } else {
    s.phase = 'landed';
    s.phaseTimer = 0;
  }
}

function triggerWhiff(s: SnowSmashState, events: SnowSmashEvent[]): void {
  const b = s.ball;
  s.yetiAnim = 'whiff';
  s.yetiAnimT = 0;
  b.x = DROP_X;
  b.y = b.radius;
  b.vx = 0;
  b.vy = 0;
  b.rolling = false;
  events.push({ type: 'whiff', x: DROP_X, y: b.y });
  finishThrow(s, 0, false, events);
}

function stepDropSub(s: SnowSmashState, events: SnowSmashEvent[]): void {
  const b = s.ball;
  b.vy -= DROP_GRAVITY * SUB_DT;
  b.y += b.vy * SUB_DT;
  if (b.y <= b.radius) {
    triggerWhiff(s, events);
  }
}

function stepFlightSub(s: SnowSmashState, events: SnowSmashEvent[]): void {
  const b = s.ball;
  b.flightTime += SUB_DT;

  if (b.x + 1500 > s.terrainGenX) {
    generateTerrain(s, b.x + 3000);
  }

  // Advance terrain cursor past features fully behind the ball's interaction reach.
  const features = s.features;
  while (s.terrainCursor < features.length) {
    const f = features[s.terrainCursor];
    if (f.x + f.width * 0.5 + SEAL_TRIGGER_DX < b.x) {
      s.terrainCursor++;
    } else {
      break;
    }
  }

  // Integrate airborne forces if above ground.
  const airborne = b.y > b.radius + 1;
  if (airborne) {
    const speed = Math.hypot(b.vx, b.vy);
    const drag = AIR_DRAG * speed;
    b.vx = Math.max(0, b.vx - drag * b.vx * SUB_DT);
    b.vy -= (GRAVITY + drag * b.vy) * SUB_DT;
  }

  const prevX = b.x;
  b.x += b.vx * SUB_DT;
  b.y += b.vy * SUB_DT;
  if (b.y > b.maxHeight) b.maxHeight = b.y;

  const dx = Math.max(0, b.x - prevX);
  s.currentDistance = round1(Math.max(0, b.x / PX_PER_M));

  if (s.bestFlagX > 0 && !s.passedFlag && b.x > s.bestFlagX) {
    s.passedFlag = true;
    events.push({ type: 'flag_pass', x: s.bestFlagX });
  }

  // Check nearby terrain features without allocating.
  let onIce = false;
  for (let i = s.terrainCursor; i < features.length; i++) {
    const f = features[i];
    const halfW = f.width * 0.5;
    if (f.x - halfW - SEAL_TRIGGER_DX > b.x) break;

    if (f.kind === 'ice') {
      if (b.x >= f.x - halfW && b.x <= f.x + halfW) {
        onIce = true;
      }
    } else if (f.kind === 'seal') {
      if (!f.triggered && Math.abs(b.x - f.x) <= SEAL_TRIGGER_DX && b.y < SEAL_TRIGGER_MAX_Y) {
        f.triggered = true;
        f.animT = 0.001;
        b.vx = Math.max(b.vx * 1.12, b.vx + 135);
        b.vy = SEAL_LAUNCH_VY;
        b.y = Math.max(b.y, b.radius + 4);
        b.rolling = false;
        b.onIce = false;
        events.push({ type: 'seal', x: f.x, vx: b.vx, vy: b.vy });
        return;
      }
    } else if (f.kind === 'hole') {
      if (
        !f.triggered &&
        Math.abs(b.x - f.x) <= halfW &&
        b.y <= b.radius + HOLE_CATCH_PAD_Y &&
        b.vx < HOLE_MAX_VX
      ) {
        f.triggered = true;
        f.animT = 0.001;
        b.sunk = true;
        b.x = f.x;
        b.y = -4;
        b.vx = 0;
        b.vy = 0;
        b.rolling = false;
        events.push({ type: 'splash', x: f.x });
        finishThrow(s, f.x / PX_PER_M, true, events);
        return;
      }
    } else if (f.kind === 'bump') {
      if (
        !f.triggered &&
        Math.abs(b.x - f.x) <= halfW &&
        b.y <= b.radius + BUMP_HEIGHT
      ) {
        f.triggered = true;
        f.animT = 0.001;
        if (b.vx > BUMP_MIN_VX) {
          b.vy = Math.max(b.vy, 145 + b.vx * 0.28);
          b.y = Math.max(b.y, b.radius + 2);
          b.rolling = false;
          events.push({ type: 'bump', x: f.x, vx: b.vx, vy: b.vy });
          return;
        } else {
          b.vx = Math.max(0, b.vx * 0.72);
        }
      }
    }
  }

  const wasOnIce = b.onIce;
  b.onIce = onIce && b.y <= b.radius + 1;

  // Ground impact / bounce.
  if (b.y <= b.radius) {
    b.y = b.radius;
    if (b.vy < 0) {
      const impactVy = -b.vy;
      const bounceThreshold = onIce ? 28 : 36;
      if (impactVy >= bounceThreshold) {
        const rest = onIce ? ICE_RESTITUTION : SNOW_RESTITUTION;
        b.vy = impactVy * rest;
        b.vx *= onIce ? 0.99 : 0.94;
        b.bounces += 1;
        b.rolling = false;
        if (onIce) {
          events.push({ type: 'ice_skip', x: b.x, vx: b.vx });
        } else {
          events.push({ type: 'bounce', x: b.x, vy: b.vy, surface: 'snow' });
        }
      } else {
        b.vy = 0;
        b.rolling = true;
        if (onIce && !wasOnIce) {
          events.push({ type: 'ice_skip', x: b.x, vx: b.vx });
        }
      }
    } else if (Math.abs(b.vy) < SETTLE_VY) {
      b.vy = 0;
      b.rolling = true;
      if (onIce && !wasOnIce) {
        events.push({ type: 'ice_skip', x: b.x, vx: b.vx });
      }
    }
  } else if (b.y <= b.radius + 1 && Math.abs(b.vy) < SETTLE_VY) {
    b.rolling = true;
    if (onIce && !wasOnIce) {
      events.push({ type: 'ice_skip', x: b.x, vx: b.vx });
    }
  } else {
    b.rolling = false;
  }

  // Ground rolling growth, spin, and friction.
  if (b.y <= b.radius + 1) {
    if (onIce) {
      b.vx = Math.max(0, b.vx - ICE_DECEL * SUB_DT);
      b.rot += (dx / b.radius) * 0.45;
    } else {
      if (dx > 0) {
        b.radius = Math.min(BALL_MAX_RADIUS, b.radius + dx * SNOW_GROWTH_RATE);
        if (b.y < b.radius) b.y = b.radius;
      }
      const sizeRatio =
        (b.radius - BALL_START_RADIUS) / (BALL_MAX_RADIUS - BALL_START_RADIUS);
      const decel = SNOW_DECEL * (1 - 0.25 * sizeRatio);
      b.vx = Math.max(0, b.vx - decel * SUB_DT);
      b.rot += dx / b.radius;
    }
  } else {
    // Gentle spin while flying through the air.
    b.rot += (b.vx / Math.max(b.radius, 1)) * 0.2 * SUB_DT;
  }

  // Settle check once on ground and slowed to rest.
  if (b.y <= b.radius + 0.5 && Math.abs(b.vy) < SETTLE_VY && b.vx < SETTLE_VX) {
    b.y = b.radius;
    b.vy = 0;
    b.vx = 0;
    b.rolling = false;
    finishThrow(s, b.x / PX_PER_M, false, events);
  }
}

// ------------------------------ public API --------------------------------

/** Create a fresh Snow Smash match in 'ready' phase. */
export function newGame(
  seed?: number,
  bestThrow?: number,
  bestTotal?: number,
): SnowSmashState {
  const safeBestThrow = bestThrow && bestThrow > 0 ? round1(bestThrow) : 0;
  const safeBestTotal = bestTotal && bestTotal > 0 ? round1(bestTotal) : 0;

  const state: SnowSmashState = {
    phase: 'ready',
    phaseTimer: 0,
    yetiAnim: 'idle',
    yetiAnimT: 0,
    ball: makeBall(),
    features: [],
    terrainCursor: 0,
    terrainGenX: TERRAIN_START_X,
    nextFeatureId: 1,
    throws: [],
    currentDistance: 0,
    totalDistance: 0,
    bestThrow: safeBestThrow,
    bestTotal: safeBestTotal,
    bestFlagX: round1(safeBestThrow * PX_PER_M),
    passedFlag: false,
    time: 0,
    accum: 0,
    seed: seed ?? 0,
    rng: (seed ?? 0) >>> 0,
    seeded: seed !== undefined,
  };

  generateTerrain(state, INITIAL_TERRAIN_X);
  return state;
}

/** The longest last try worth naming as a target. */
export const LAST_TRY_REACH = 600;

/**
 * On the last try with a best run to beat: the metres still needed to beat it.
 * 0 or less means it is already beaten. Null on any other try, or when no
 * single swing could make up the gap.
 */
export function lastTryNeed(throwsDone: number, total: number, bestTotal: number): number | null {
  if (throwsDone !== THROWS_PER_GAME - 1 || bestTotal <= 0) return null;
  const need = round1(bestTotal - total + 0.1);
  return need > LAST_TRY_REACH ? null : need;
}

/** Reset for a new 5-throw match while preserving bestThrow and bestTotal. */
export function restart(state: SnowSmashState, seed?: number): void {
  const useSeed = seed !== undefined ? seed : state.seeded ? state.seed : undefined;
  const fresh = newGame(useSeed, state.bestThrow, state.bestTotal);
  state.phase = fresh.phase;
  state.phaseTimer = fresh.phaseTimer;
  state.yetiAnim = fresh.yetiAnim;
  state.yetiAnimT = fresh.yetiAnimT;
  state.ball = fresh.ball;
  state.features = fresh.features;
  state.terrainCursor = fresh.terrainCursor;
  state.terrainGenX = fresh.terrainGenX;
  state.nextFeatureId = fresh.nextFeatureId;
  state.throws = fresh.throws;
  state.currentDistance = fresh.currentDistance;
  state.totalDistance = fresh.totalDistance;
  state.bestThrow = fresh.bestThrow;
  state.bestTotal = fresh.bestTotal;
  state.bestFlagX = fresh.bestFlagX;
  state.passedFlag = fresh.passedFlag;
  state.time = fresh.time;
  state.accum = fresh.accum;
  state.seed = fresh.seed;
  state.rng = fresh.rng;
  state.seeded = fresh.seeded;
}

/** Single-button primary action: drop snowball, swing paddle, skip landed beat, or replay summary. */
export function pressAction(state: SnowSmashState, events: SnowSmashEvent[]): boolean {
  if (state.phase === 'ready') {
    state.phase = 'dropping';
    state.phaseTimer = 0;
    state.yetiAnim = 'ready';
    state.yetiAnimT = 0;
    state.accum = 0;
    resetBallInPlace(state.ball);
    events.push({ type: 'drop', x: DROP_X, y: DROP_Y });
    return true;
  }

  if (state.phase === 'dropping') {
    const b = state.ball;
    if (b.y < STRIKE_MIN_Y || b.y > STRIKE_MAX_Y) {
      triggerWhiff(state, events);
      return true;
    }

    const u = clamp((b.y - STRIKE_Y) / STRIKE_HALF_SPAN, -1, 1);
    const absU = Math.abs(u);
    const quality = Math.max(0.12, 1 - absU * 0.45 - absU * absU * 0.43);
    const angleDeg = clamp(39 - u * 24, 14, 68);
    const speed = 280 + 580 * quality;
    const rad = (angleDeg * Math.PI) / 180;

    b.vx = speed * Math.cos(rad);
    b.vy = speed * Math.sin(rad);
    b.rolling = false;
    b.flightTime = 0;
    b.maxHeight = b.y;
    b.bounces = 0;

    state.phase = 'flight';
    state.phaseTimer = 0;
    state.yetiAnim = 'hit';
    state.yetiAnimT = 0;
    state.accum = 0;
    events.push({ type: 'hit', quality, angleDeg, speed });
    return true;
  }

  if (state.phase === 'landed') {
    prepareNextThrow(state);
    return true;
  }

  if (state.phase === 'summary') {
    if (state.phaseTimer >= SUMMARY_TAP_GUARD_S) {
      restart(state);
      return true;
    }
    return false;
  }

  return false;
}

/** Advance simulation by dt seconds (clamped to MAX_DT). Zero per-frame heap allocation. */
export function step(
  state: SnowSmashState,
  dt: number,
  events: SnowSmashEvent[],
): void {
  if (!(dt > 0)) return;
  const clampedDt = dt > MAX_DT ? MAX_DT : dt;

  state.time += clampedDt;
  state.phaseTimer += clampedDt;
  state.yetiAnimT += clampedDt;

  // Advance feature animation timers (seal claps, splash ripples) without allocating.
  const features = state.features;
  for (let i = 0; i < features.length; i++) {
    const f = features[i];
    if (f.animT > 0) f.animT += clampedDt;
  }

  if (state.phase === 'ready' || state.phase === 'summary') {
    return;
  }

  if (state.phase === 'landed') {
    if (state.phaseTimer >= LANDED_WAIT_S) {
      prepareNextThrow(state);
    }
    return;
  }

  state.accum += clampedDt;
  while (state.accum >= SUB_DT) {
    state.accum -= SUB_DT;
    if (state.phase === 'dropping') {
      stepDropSub(state, events);
      if (state.phase !== 'dropping') break;
    } else if (state.phase === 'flight') {
      stepFlightSub(state, events);
      if (state.phase !== 'flight') break;
    } else {
      break;
    }
  }
}

/** Return the terrain feature currently under or affecting x, if any (for tests/UI). */
export function featureAt(
  state: SnowSmashState,
  x: number,
): TerrainFeature | null {
  for (let i = 0; i < state.features.length; i++) {
    const f = state.features[i];
    const half = f.width * 0.5;
    if (x >= f.x - half && x <= f.x + half) return f;
  }
  return null;
}
