// Rusty Trail — flat-enamel + dark-ink countryside painter.
// Pure Canvas 2D rendering + pooled zero-allocation FX.

import {
  BELL_COUNT,
  GATE_HEIGHT,
  GATE_WIDTH,
  HEAD_R,
  WHEELBASE_HALF,
  WHEEL_R,
  groundYAt,
  type BarnDef,
  type BikeEvent,
  type BikeState,
  type CreekDef,
  type FenceDef,
  type SkyTint,
  type TerrainProp,
  type TrackDef,
  type TreeDef,
} from './engine';

const TAU = Math.PI * 2;

const INK = '#241b16';
const CREAM = '#f5eedc';
const BARN_RED = '#9d3426';
const BARN_RED_DARK = '#7b251a';
const MOPED_RED = '#be4628';
const MOPED_RUST = '#7f2d1a';
const BRASS = '#d89f2e';
const BRASS_LIGHT = '#f7d56c';
const BRASS_DARK = '#9b6918';
const EARTH_TOP = '#7a5436';
const EARTH_SUB = '#5a3c24';
const EARTH_STONE = '#6a5d52';
const TURF = '#548636';
const TURF_LIGHT = '#78a846';
const TIMBER = '#9b693c';
const TIMBER_LIGHT = '#c48f56';
const TIMBER_DARK = '#664021';
const IRON = '#4b4e54';
const CHROME = '#c9cfd4';
const WATER_DEEP = 'rgba(46, 98, 130, 0.84)';
const WATER_TOP = '#75acc8';
const OLIVE = '#4c7b38';
const EMERALD = '#3c6835';
const CANOPY_HI = '#7aa44f';
const LEATHER = '#6b3b20';
const JACKET = '#5a633b';
const SKIN = '#e6b892';

// ------------------------------- FX Pools ----------------------------------

interface Clod {
  life: number;
  maxLife: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  vrot: number;
  shade: number;
}

interface Puff {
  life: number;
  maxLife: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
}

interface Spark {
  life: number;
  maxLife: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  gold: boolean;
}

interface Ring {
  life: number;
  maxLife: number;
  x: number;
  y: number;
  maxR: number;
  kind: 0 | 1;
}

export interface TrailFxState {
  clods: Clod[];
  puffs: Puff[];
  sparks: Spark[];
  rings: Ring[];
  clodCursor: number;
  puffCursor: number;
  sparkCursor: number;
  ringCursor: number;
  camX: number;
  camY: number;
  camInit: boolean;
  shake: number;
  shakeTime: number;
  exhaustAccum: number;
  gateFlash: number;
  rng: number;
}

const MAX_CLODS = 48;
const MAX_PUFFS = 28;
const MAX_SPARKS = 36;
const MAX_RINGS = 12;

export function createTrailFx(): TrailFxState {
  return {
    clods: Array.from({ length: MAX_CLODS }, () => ({
      life: 0, maxLife: 1, x: 0, y: 0, vx: 0, vy: 0, size: 0.08, rot: 0, vrot: 0, shade: 0,
    })),
    puffs: Array.from({ length: MAX_PUFFS }, () => ({
      life: 0, maxLife: 1, x: 0, y: 0, vx: 0, vy: 0, r: 0.12,
    })),
    sparks: Array.from({ length: MAX_SPARKS }, () => ({
      life: 0, maxLife: 1, x: 0, y: 0, vx: 0, vy: 0, size: 0.08, gold: true,
    })),
    rings: Array.from({ length: MAX_RINGS }, () => ({
      life: 0, maxLife: 1, x: 0, y: 0, maxR: 1, kind: 0,
    })),
    clodCursor: 0,
    puffCursor: 0,
    sparkCursor: 0,
    ringCursor: 0,
    camX: 0,
    camY: 0,
    camInit: false,
    shake: 0,
    shakeTime: 0,
    exhaustAccum: 0,
    gateFlash: 0,
    rng: 0x6d2b79f5,
  };
}

export function resetTrailFx(fx: TrailFxState, state: BikeState): void {
  for (let i = 0; i < MAX_CLODS; i++) fx.clods[i].life = 0;
  for (let i = 0; i < MAX_PUFFS; i++) fx.puffs[i].life = 0;
  for (let i = 0; i < MAX_SPARKS; i++) fx.sparks[i].life = 0;
  for (let i = 0; i < MAX_RINGS; i++) fx.rings[i].life = 0;
  fx.clodCursor = 0;
  fx.puffCursor = 0;
  fx.sparkCursor = 0;
  fx.ringCursor = 0;
  fx.camX = state.frame.x;
  fx.camY = state.frame.y;
  fx.camInit = true;
  fx.shake = 0;
  fx.shakeTime = 0;
  fx.exhaustAccum = 0;
  fx.gateFlash = 0;
  fx.rng = 0x6d2b79f5;
}

function nextRng(fx: TrailFxState): number {
  fx.rng = (Math.imul(fx.rng, 1664525) + 1013904223) >>> 0;
  return fx.rng / 4294967296;
}

function spawnClod(fx: TrailFxState, x: number, y: number, vx: number, vy: number, size: number): void {
  const c = fx.clods[fx.clodCursor % MAX_CLODS];
  fx.clodCursor++;
  c.maxLife = 0.45 + nextRng(fx) * 0.35;
  c.life = c.maxLife;
  c.x = x;
  c.y = y;
  c.vx = vx;
  c.vy = vy;
  c.size = size;
  c.rot = nextRng(fx) * TAU;
  c.vrot = (nextRng(fx) - 0.5) * 14;
  c.shade = nextRng(fx) > 0.45 ? 0 : 1;
}

function spawnPuff(fx: TrailFxState, x: number, y: number, vx: number, vy: number, r: number): void {
  const p = fx.puffs[fx.puffCursor % MAX_PUFFS];
  fx.puffCursor++;
  p.maxLife = 0.55 + nextRng(fx) * 0.35;
  p.life = p.maxLife;
  p.x = x;
  p.y = y;
  p.vx = vx;
  p.vy = vy;
  p.r = r;
}

function spawnSpark(fx: TrailFxState, x: number, y: number, vx: number, vy: number, gold: boolean): void {
  const s = fx.sparks[fx.sparkCursor % MAX_SPARKS];
  fx.sparkCursor++;
  s.maxLife = 0.45 + nextRng(fx) * 0.3;
  s.life = s.maxLife;
  s.x = x;
  s.y = y;
  s.vx = vx;
  s.vy = vy;
  s.size = 0.07 + nextRng(fx) * 0.06;
  s.gold = gold;
}

function spawnRing(fx: TrailFxState, x: number, y: number, maxR: number, kind: 0 | 1): void {
  const r = fx.rings[fx.ringCursor % MAX_RINGS];
  fx.ringCursor++;
  r.maxLife = kind === 0 ? 0.42 : 0.65;
  r.life = r.maxLife;
  r.x = x;
  r.y = y;
  r.maxR = maxR;
  r.kind = kind;
}

export function spawnTrailEvents(
  fx: TrailFxState,
  state: BikeState,
  events: readonly BikeEvent[],
  reducedMotion: boolean,
): void {
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (ev.type === 'bell') {
      spawnRing(fx, ev.x, ev.y, 1.35, 0);
      const count = reducedMotion ? 4 : 9;
      for (let k = 0; k < count; k++) {
        const a = (k / count) * TAU + nextRng(fx) * 0.4;
        const spd = 2.0 + nextRng(fx) * 3.2;
        spawnSpark(fx, ev.x, ev.y, Math.cos(a) * spd, Math.sin(a) * spd - 1.5, k % 3 !== 0);
      }
    } else if (ev.type === 'gate_open') {
      fx.gateFlash = 1.0;
      spawnRing(fx, state.track.gate.x, state.track.gate.y - GATE_HEIGHT * 0.55, 2.4, 1);
      const count = reducedMotion ? 5 : 12;
      for (let k = 0; k < count; k++) {
        const a = (k / count) * TAU + nextRng(fx) * 0.3;
        const spd = 1.8 + nextRng(fx) * 3.6;
        spawnSpark(
          fx,
          state.track.gate.x,
          state.track.gate.y - GATE_HEIGHT * 0.6,
          Math.cos(a) * spd,
          Math.sin(a) * spd - 1.2,
          true,
        );
      }
    } else if (ev.type === 'land') {
      if (!reducedMotion) {
        fx.shake = Math.min(0.28, Math.max(fx.shake, ev.intensity * 0.22));
      }
      const count = reducedMotion ? 2 : 5 + Math.round(ev.intensity * 4);
      for (let k = 0; k < count; k++) {
        const dir = k % 2 === 0 ? -1 : 1;
        spawnClod(
          fx,
          ev.x + (nextRng(fx) - 0.5) * 0.3,
          ev.y - 0.04,
          dir * (1.2 + nextRng(fx) * 2.8),
          -(1.5 + nextRng(fx) * 3.2),
          0.06 + nextRng(fx) * 0.06,
        );
      }
    } else if (ev.type === 'crash') {
      if (!reducedMotion) {
        fx.shake = 0.38;
      }
      spawnRing(fx, ev.x, ev.y, 1.4, 0);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * TAU + nextRng(fx) * 0.4;
        const spd = 2.0 + nextRng(fx) * 3.5;
        spawnClod(fx, ev.x, ev.y, Math.cos(a) * spd, Math.sin(a) * spd - 2.0, 0.07 + nextRng(fx) * 0.05);
      }
    }
  }
}

export function stepTrailFx(
  fx: TrailFxState,
  state: BikeState,
  dt: number,
  gasHeld: boolean,
  reducedMotion: boolean,
): void {
  const clampedDt = dt > 0 ? Math.min(dt, 0.05) : 0;

  // Smooth camera tracking
  const targetX = state.frame.x + state.frame.vx * 0.24;
  const targetY = state.frame.y + state.frame.vy * 0.08;
  if (!fx.camInit) {
    fx.camX = targetX;
    fx.camY = targetY;
    fx.camInit = true;
  } else {
    const kx = 1 - Math.exp(-8.5 * clampedDt);
    const ky = 1 - Math.exp(-6.0 * clampedDt);
    fx.camX += (targetX - fx.camX) * kx;
    fx.camY += (targetY - fx.camY) * ky;
  }

  // Shake & flash decay
  if (reducedMotion) {
    fx.shake = 0;
  } else if (fx.shake > 0) {
    fx.shakeTime += clampedDt;
    fx.shake = Math.max(0, fx.shake - clampedDt * 1.15);
  }
  if (fx.gateFlash > 0) {
    fx.gateFlash = Math.max(0, fx.gateFlash - clampedDt * 1.2);
  }

  // Exhaust smoke puffs from tailpipe when riding or gassing
  if (state.phase === 'riding' && !reducedMotion) {
    const rate = gasHeld ? 16 : 5;
    fx.exhaustAccum += clampedDt * rate;
    if (fx.exhaustAccum >= 1) {
      fx.exhaustAccum -= 1;
      const cosA = Math.cos(state.frame.angle);
      const sinA = Math.sin(state.frame.angle);
      const lx = -0.98 * state.facing;
      const ly = 0.28;
      const ex = state.frame.x + lx * cosA - ly * sinA;
      const ey = state.frame.y + lx * sinA + ly * cosA;
      const backVx = (-cosA * state.facing * (gasHeld ? 2.4 : 1.1)) + state.frame.vx * 0.25;
      const backVy = (-sinA * state.facing * (gasHeld ? 2.4 : 1.1)) - 0.8 + state.frame.vy * 0.15;
      spawnPuff(fx, ex, ey, backVx + (nextRng(fx) - 0.5) * 0.4, backVy, gasHeld ? 0.13 : 0.09);

      // Rear tire roost clods when gassing on ground
      const driven = state.facing === 1 ? state.wheelL : state.wheelR;
      if (gasHeld && driven.grounded && nextRng(fx) < 0.55) {
        spawnClod(
          fx,
          driven.x - state.facing * 0.18,
          driven.y + WHEEL_R * 0.88,
          -state.facing * (1.8 + nextRng(fx) * 2.4) + state.frame.vx * 0.2,
          -(1.1 + nextRng(fx) * 2.1),
          0.055 + nextRng(fx) * 0.04,
        );
      }
    }
  }

  // Step pools
  for (let i = 0; i < MAX_CLODS; i++) {
    const c = fx.clods[i];
    if (c.life <= 0) continue;
    c.life -= clampedDt;
    c.vy += 13.5 * clampedDt;
    c.x += c.vx * clampedDt;
    c.y += c.vy * clampedDt;
    c.rot += c.vrot * clampedDt;
  }

  for (let i = 0; i < MAX_PUFFS; i++) {
    const p = fx.puffs[i];
    if (p.life <= 0) continue;
    p.life -= clampedDt;
    p.x += p.vx * clampedDt;
    p.y += p.vy * clampedDt;
    p.vx *= 1 - 1.8 * clampedDt;
    p.vy -= 0.7 * clampedDt;
    p.r += 0.28 * clampedDt;
  }

  for (let i = 0; i < MAX_SPARKS; i++) {
    const s = fx.sparks[i];
    if (s.life <= 0) continue;
    s.life -= clampedDt;
    s.vy += 8.0 * clampedDt;
    s.x += s.vx * clampedDt;
    s.y += s.vy * clampedDt;
  }

  for (let i = 0; i < MAX_RINGS; i++) {
    const r = fx.rings[i];
    if (r.life <= 0) continue;
    r.life -= clampedDt;
  }
}

// ------------------------------- Helpers -----------------------------------

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Fixed deterministic hash in [0, 1) for surface grain & distant scenery. */
function wear(i: number): number {
  const v = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
}

function fillStroke(ctx: CanvasRenderingContext2D, fill: string, lineWidth: number): void {
  ctx.fillStyle = fill;
  ctx.fill();
  if (lineWidth > 0) {
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = INK;
    ctx.stroke();
  }
}

function drawDisc(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  fill: string,
  lineWidth: number,
): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  fillStroke(ctx, fill, lineWidth);
}

function drawBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  lineWidth: number,
): void {
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  fillStroke(ctx, fill, lineWidth);
}

function drawRoundBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string,
  lineWidth: number,
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
  fillStroke(ctx, fill, lineWidth);
}

// ------------------------------- Sky & Hills -------------------------------

interface SkyPalette {
  top: string;
  mid: string;
  horizon: string;
  sun: string;
  sunRay: string;
  cloud: string;
  hillFar: string;
  hillMid: string;
  pineFar: string;
  silo: string;
}

const PALETTES: Record<SkyTint, SkyPalette> = {
  morning: {
    top: '#79abc8',
    mid: '#accfd9',
    horizon: '#f5e1bf',
    sun: '#f7d066',
    sunRay: '#f5bc48',
    cloud: '#faf4e4',
    hillFar: '#7d9e85',
    hillMid: '#61855f',
    pineFar: '#4c6d56',
    silo: '#918778',
  },
  noon: {
    top: '#6ba8d1',
    mid: '#9ecbe0',
    horizon: '#dfebd6',
    sun: '#f9d862',
    sunRay: '#efb93c',
    cloud: '#fbf7eb',
    hillFar: '#789e78',
    hillMid: '#598253',
    pineFar: '#456a46',
    silo: '#968b7c',
  },
  dusk: {
    top: '#5d5478',
    mid: '#ab6f6c',
    horizon: '#f0b174',
    sun: '#f39c4c',
    sunRay: '#e47a3e',
    cloud: '#f2ccb0',
    hillFar: '#6b5766',
    hillMid: '#50474e',
    pineFar: '#3e3843',
    silo: '#5e4b4f',
  },
};

function drawSkyAndParallax(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  fx: TrailFxState,
  tint: SkyTint,
  nowSec: number,
  reducedMotion: boolean,
): void {
  const pal = PALETTES[tint];

  // Layered flat-enamel sky bands
  ctx.fillStyle = pal.top;
  ctx.fillRect(0, 0, w, h * 0.42);
  ctx.fillStyle = pal.mid;
  ctx.fillRect(0, h * 0.41, w, h * 0.34);
  ctx.fillStyle = pal.horizon;
  ctx.fillRect(0, h * 0.72, w, h * 0.28);

  // Sun
  const sunX = tint === 'dusk' ? w * 0.82 : w * 0.84;
  const sunY = tint === 'dusk' ? h * 0.42 : tint === 'morning' ? h * 0.24 : h * 0.18;
  const sunR = clamp(Math.min(w, h) * 0.068, 16, 30);
  const rayRot = reducedMotion ? 0 : nowSec * 0.08;

  ctx.save();
  ctx.strokeStyle = pal.sunRay;
  ctx.lineWidth = Math.max(2.5, sunR * 0.18);
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU + rayRot;
    ctx.moveTo(sunX + Math.cos(a) * (sunR * 1.25), sunY + Math.sin(a) * (sunR * 1.25));
    ctx.lineTo(sunX + Math.cos(a) * (sunR * 1.65), sunY + Math.sin(a) * (sunR * 1.65));
  }
  ctx.stroke();
  ctx.restore();
  drawDisc(ctx, sunX, sunY, sunR, pal.sun, 1.8);

  // Cut-board clouds
  const cloudOff = fx.camX * 2.4;
  const stepC = 260;
  const firstC = Math.floor(cloudOff / stepC) - 1;
  for (let i = firstC; i * stepC - cloudOff < w + stepC; i++) {
    const cx = i * stepC + 95 - cloudOff;
    const cy = h * (0.14 + wear(i * 13 + 7) * 0.18);
    const sc = clamp(h / 460, 0.65, 1.15);
    ctx.beginPath();
    ctx.moveTo(cx - 46 * sc, cy + 12 * sc);
    ctx.arc(cx - 24 * sc, cy + 2 * sc, 17 * sc, Math.PI * 0.85, Math.PI * 1.72);
    ctx.arc(cx + 2 * sc, cy - 7 * sc, 23 * sc, Math.PI * 1.12, Math.PI * 1.88);
    ctx.arc(cx + 29 * sc, cy + 2 * sc, 18 * sc, Math.PI * 1.32, Math.PI * 0.25);
    ctx.closePath();
    fillStroke(ctx, pal.cloud, 1.4);
  }

  // Far hill silhouette + tiny pine ridge & distant silo
  const farOff = fx.camX * 4.5;
  const farBase = h * 0.72 + clamp(-fx.camY * 1.4, -28, 28);
  const farStep = 220;
  const firstFar = Math.floor(farOff / farStep) - 1;

  // Distant farm silo & pines behind hill crest
  for (let i = firstFar; i * farStep - farOff < w + farStep; i++) {
    const sx = i * farStep - farOff + farStep * 0.52;
    const crestY = farBase - 26 - wear(i + 41) * 28;
    if ((i & 3) === 1) {
      drawBox(ctx, sx - 8, crestY - 26, 16, 40, pal.silo, 1.3);
      ctx.beginPath();
      ctx.arc(sx, crestY - 26, 8, Math.PI, TAU);
      ctx.closePath();
      fillStroke(ctx, pal.silo, 1.3);
    } else if ((i & 1) === 0) {
      for (let p = -1; p <= 1; p++) {
        const px = sx + p * 12;
        const ph = 18 + wear(i * 5 + p) * 10;
        ctx.beginPath();
        ctx.moveTo(px - 7, crestY + 14);
        ctx.lineTo(px, crestY - ph);
        ctx.lineTo(px + 7, crestY + 14);
        ctx.closePath();
        fillStroke(ctx, pal.pineFar, 1.1);
      }
    }
  }

  ctx.beginPath();
  ctx.moveTo(firstFar * farStep - farOff, h + 4);
  ctx.lineTo(firstFar * farStep - farOff, farBase);
  for (let i = firstFar; i * farStep - farOff < w + farStep; i++) {
    const x = i * farStep - farOff;
    const amp = 30 + wear(i + 41) * 34;
    ctx.quadraticCurveTo(x + farStep * 0.5, farBase - amp, x + farStep, farBase);
  }
  ctx.lineTo(w + farStep * 2, h + 4);
  ctx.closePath();
  fillStroke(ctx, pal.hillFar, 1.6);

  // Mid hill silhouette
  const midOff = fx.camX * 9.5;
  const midBase = h * 0.81 + clamp(-fx.camY * 2.6, -42, 42);
  const midStep = 175;
  const firstMid = Math.floor(midOff / midStep) - 1;
  ctx.beginPath();
  ctx.moveTo(firstMid * midStep - midOff, h + 4);
  ctx.lineTo(firstMid * midStep - midOff, midBase);
  for (let i = firstMid; i * midStep - midOff < w + midStep; i++) {
    const x = i * midStep - midOff;
    const amp = 22 + wear(i + 97) * 30;
    ctx.quadraticCurveTo(x + midStep * 0.5, midBase - amp, x + midStep, midBase);
  }
  ctx.lineTo(w + midStep * 2, h + 4);
  ctx.closePath();
  fillStroke(ctx, pal.hillMid, 1.8);
}

// ------------------------------- Scenery -----------------------------------

function barnMatchesRoof(track: TrackDef, b: BarnDef): boolean {
  for (let i = 0; i < track.props.length; i++) {
    const prop = track.props[i];
    if (prop.kind !== 'roof' || prop.points.length < 3) continue;
    const p0 = prop.points[0];
    const pLast = prop.points[prop.points.length - 1];
    if (Math.abs(p0.x - b.x) < 1.2 && Math.abs(pLast.x - (b.x + b.w)) < 1.2 && Math.abs(p0.y - b.y) < 0.8) {
      return true;
    }
  }
  return false;
}

function drawBarn(
  ctx: CanvasRenderingContext2D,
  track: TrackDef,
  b: BarnDef,
  ink: number,
): void {
  const onRoofTrack = barnMatchesRoof(track, b);
  const wallTop = onRoofTrack ? b.y : b.y - b.h;
  const wallBottom = onRoofTrack ? b.y + b.h : b.y;
  const wallH = wallBottom - wallTop;
  const peakY = wallTop - b.roofH;
  const midX = b.x + b.w * 0.5;

  // Main timber plank wall + gable triangle
  ctx.beginPath();
  ctx.moveTo(b.x, wallBottom);
  ctx.lineTo(b.x, wallTop);
  ctx.lineTo(midX, peakY);
  ctx.lineTo(b.x + b.w, wallTop);
  ctx.lineTo(b.x + b.w, wallBottom);
  ctx.closePath();
  fillStroke(ctx, BARN_RED, ink * 1.1);

  // Vertical plank seams
  ctx.strokeStyle = BARN_RED_DARK;
  ctx.lineWidth = ink * 0.65;
  ctx.beginPath();
  const plankCount = Math.max(4, Math.round(b.w / 1.4));
  for (let i = 1; i < plankCount; i++) {
    const px = b.x + (i / plankCount) * b.w;
    const rel = Math.abs(px - midX) / (b.w * 0.5);
    const topAtX = peakY + rel * b.roofH;
    ctx.moveTo(px, topAtX + 0.15);
    ctx.lineTo(px, wallBottom);
  }
  ctx.stroke();

  // Hayloft shutter in upper gable
  const loftW = Math.min(2.0, b.w * 0.16);
  const loftH = Math.min(1.5, b.roofH * 0.45);
  const loftY = wallTop - loftH * 0.85;
  drawBox(ctx, midX - loftW * 0.5, loftY, loftW, loftH, '#2e221b', ink * 0.9);
  drawBox(ctx, midX - loftW * 0.5, loftY, loftW, loftH * 0.16, CREAM, ink * 0.7);

  // White timber X-braced double doors (for ground-standing barns)
  if (!onRoofTrack) {
    const doorW = Math.min(4.2, b.w * 0.36);
    const doorH = Math.min(3.1, wallH * 0.68);
    const dx = midX - doorW * 0.5;
    const dy = wallBottom - doorH;
    drawBox(ctx, dx, dy, doorW, doorH, BARN_RED_DARK, ink);
    ctx.strokeStyle = CREAM;
    ctx.lineWidth = ink * 1.45;
    ctx.strokeRect(dx, dy, doorW, doorH);
    ctx.beginPath();
    ctx.moveTo(midX, dy);
    ctx.lineTo(midX, wallBottom);
    // Left X brace
    ctx.moveTo(dx, dy);
    ctx.lineTo(midX, wallBottom);
    ctx.moveTo(midX, dy);
    ctx.lineTo(dx, wallBottom);
    // Right X brace
    ctx.moveTo(midX, dy);
    ctx.lineTo(dx + doorW, wallBottom);
    ctx.moveTo(dx + doorW, dy);
    ctx.lineTo(midX, wallBottom);
    ctx.stroke();
  }

  // Pitched slate/rust shingle roof (for scenic barns; rideable roofs are drawn in props pass too)
  if (!onRoofTrack) {
    const overhang = 0.65;
    ctx.beginPath();
    ctx.moveTo(b.x - overhang, wallTop + 0.32);
    ctx.lineTo(midX, peakY - 0.18);
    ctx.lineTo(b.x + b.w + overhang, wallTop + 0.32);
    ctx.lineTo(b.x + b.w + overhang * 0.75, wallTop + 0.62);
    ctx.lineTo(midX, peakY + 0.18);
    ctx.lineTo(b.x - overhang * 0.75, wallTop + 0.62);
    ctx.closePath();
    fillStroke(ctx, '#683b31', ink * 1.1);

    // Rooftop weathervane
    ctx.strokeStyle = INK;
    ctx.lineWidth = ink;
    ctx.beginPath();
    ctx.moveTo(midX, peakY - 0.18);
    ctx.lineTo(midX, peakY - 1.25);
    ctx.moveTo(midX - 0.45, peakY - 1.05);
    ctx.lineTo(midX + 0.48, peakY - 1.05);
    ctx.stroke();
    // Arrow pointer & tail fin
    ctx.beginPath();
    ctx.moveTo(midX + 0.48, peakY - 1.05);
    ctx.lineTo(midX + 0.25, peakY - 1.2);
    ctx.lineTo(midX + 0.25, peakY - 0.9);
    ctx.closePath();
    fillStroke(ctx, BRASS, ink * 0.6);
  }
}

function drawTree(
  ctx: CanvasRenderingContext2D,
  track: TrackDef,
  t: TreeDef,
  ink: number,
): void {
  const baseY = Math.max(t.y, groundYAt(track, t.x)) + 0.32;
  const trunkH = t.r * 1.48;
  const trunkW = Math.max(0.32, t.r * 0.18);
  const crownY = baseY - trunkH - t.r * 0.32;

  // Trunk & Y-branches
  ctx.beginPath();
  ctx.moveTo(t.x - trunkW * 0.65, baseY);
  ctx.lineTo(t.x - trunkW * 0.35, crownY + t.r * 0.35);
  ctx.lineTo(t.x - t.r * 0.48, crownY - t.r * 0.15);
  ctx.lineTo(t.x - t.r * 0.32, crownY - t.r * 0.24);
  ctx.lineTo(t.x, crownY + t.r * 0.12);
  ctx.lineTo(t.x + t.r * 0.36, crownY - t.r * 0.22);
  ctx.lineTo(t.x + t.r * 0.5, crownY - t.r * 0.12);
  ctx.lineTo(t.x + trunkW * 0.35, crownY + t.r * 0.35);
  ctx.lineTo(t.x + trunkW * 0.65, baseY);
  ctx.closePath();
  fillStroke(ctx, TIMBER_DARK, ink);

  // Scalloped olive/emerald leafy canopy (no fruit, no blossoms)
  const r = t.r;
  drawDisc(ctx, t.x - r * 0.48, crownY + r * 0.1, r * 0.62, EMERALD, ink);
  drawDisc(ctx, t.x + r * 0.5, crownY + r * 0.12, r * 0.6, EMERALD, ink);
  drawDisc(ctx, t.x, crownY - r * 0.38, r * 0.68, OLIVE, ink);
  drawDisc(ctx, t.x - r * 0.28, crownY - r * 0.08, r * 0.66, OLIVE, ink);
  drawDisc(ctx, t.x + r * 0.26, crownY - r * 0.04, r * 0.64, OLIVE, ink);
  // Subtle sunlit upper leaf arc
  drawDisc(ctx, t.x - r * 0.12, crownY - r * 0.44, r * 0.38, CANOPY_HI, 0);
}

function drawFence(
  ctx: CanvasRenderingContext2D,
  track: TrackDef,
  f: FenceDef,
  ink: number,
): void {
  const span = f.x2 - f.x1;
  if (span <= 0.5) return;
  const step = 2.6;
  const posts = Math.max(2, Math.round(span / step) + 1);

  // Twin cross-rails between posts
  ctx.lineWidth = ink * 1.1;
  ctx.strokeStyle = INK;
  for (let rIdx = 0; rIdx < 2; rIdx++) {
    const railH = rIdx === 0 ? 0.52 : 0.96;
    ctx.beginPath();
    for (let i = 0; i < posts; i++) {
      const px = f.x1 + (i / (posts - 1)) * span;
      const py = groundYAt(track, px) - railH;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.lineWidth = 0.14;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.lineWidth = 0.085;
    ctx.strokeStyle = TIMBER_LIGHT;
    ctx.stroke();
  }

  // Split-rail vertical posts
  for (let i = 0; i < posts; i++) {
    const px = f.x1 + (i / (posts - 1)) * span;
    const py = groundYAt(track, px);
    drawBox(ctx, px - 0.075, py - 1.18, 0.15, 1.38, TIMBER, ink * 0.85);
  }
}

// ------------------------------- Terrain -----------------------------------

function drawTerrain(
  ctx: CanvasRenderingContext2D,
  track: TrackDef,
  viewLeft: number,
  viewRight: number,
  viewBottom: number,
  ink: number,
): void {
  const g = track.ground;
  if (g.length < 2) return;

  // Find slice of ground polyline overlapping [viewLeft, viewRight]
  let i0 = 0;
  while (i0 < g.length - 2 && g[i0 + 1].x < viewLeft) i0++;
  let i1 = i0 + 1;
  while (i1 < g.length - 1 && g[i1].x < viewRight) i1++;

  // 1. Rich clay-ochre earth body
  ctx.beginPath();
  ctx.moveTo(g[i0].x, viewBottom);
  for (let i = i0; i <= i1; i++) {
    ctx.lineTo(g[i].x, g[i].y);
  }
  ctx.lineTo(g[i1].x, viewBottom);
  ctx.closePath();
  ctx.fillStyle = EARTH_TOP;
  ctx.fill();

  // 2. Darker subsoil stratum following ground contour
  ctx.beginPath();
  ctx.moveTo(g[i0].x, viewBottom);
  for (let i = i0; i <= i1; i++) {
    ctx.lineTo(g[i].x, g[i].y + 1.35 + wear(i * 7) * 0.35);
  }
  ctx.lineTo(g[i1].x, viewBottom);
  ctx.closePath();
  ctx.fillStyle = EARTH_SUB;
  ctx.fill();

  // 3. Embedded smooth river stones & earth strata ticks
  const cellStart = Math.floor(viewLeft / 2.4);
  const cellEnd = Math.ceil(viewRight / 2.4);
  for (let c = cellStart; c <= cellEnd; c++) {
    const sx = c * 2.4 + wear(c * 19 + 3) * 1.8;
    if (sx < g[0].x || sx > g[g.length - 1].x) continue;
    const gy = groundYAt(track, sx);
    const depth = 0.65 + wear(c * 31 + 11) * 2.6;
    const rx = 0.14 + wear(c * 11 + 5) * 0.18;
    const ry = rx * (0.55 + wear(c * 17) * 0.25);
    ctx.beginPath();
    ctx.ellipse(sx, gy + depth, rx, ry, (wear(c * 23) - 0.5) * 0.8, 0, TAU);
    fillStroke(ctx, EARTH_STONE, ink * 0.55);
  }

  // 4. Meadow-grass turf cap + lighter top blades + dark-ink contour
  ctx.beginPath();
  for (let i = i0; i <= i1; i++) {
    if (i === i0) ctx.moveTo(g[i].x, g[i].y);
    else ctx.lineTo(g[i].x, g[i].y);
  }
  for (let i = i1; i >= i0; i--) {
    ctx.lineTo(g[i].x, g[i].y + 0.38 + wear(i * 13) * 0.12);
  }
  ctx.closePath();
  fillStroke(ctx, TURF, ink * 0.75);

  // Light meadow grass top rim & blades
  ctx.beginPath();
  for (let i = i0; i <= i1; i++) {
    if (i === i0) ctx.moveTo(g[i].x, g[i].y + 0.05);
    else ctx.lineTo(g[i].x, g[i].y + 0.05);
  }
  ctx.lineWidth = 0.13;
  ctx.strokeStyle = TURF_LIGHT;
  ctx.stroke();

  // Crisp top ink ground line
  ctx.beginPath();
  for (let i = i0; i <= i1; i++) {
    if (i === i0) ctx.moveTo(g[i].x, g[i].y);
    else ctx.lineTo(g[i].x, g[i].y);
  }
  ctx.lineWidth = ink * 1.15;
  ctx.strokeStyle = INK;
  ctx.stroke();

  // Subtle grass tufts sticking slightly above turf
  ctx.strokeStyle = TURF_LIGHT;
  ctx.lineWidth = ink * 0.7;
  ctx.beginPath();
  const tuftStart = Math.floor(Math.max(g[0].x, viewLeft) / 1.8);
  const tuftEnd = Math.ceil(Math.min(g[g.length - 1].x, viewRight) / 1.8);
  for (let c = tuftStart; c <= tuftEnd; c++) {
    const tx = c * 1.8 + wear(c * 29) * 1.1;
    if (tx <= g[0].x || tx >= g[g.length - 1].x) continue;
    const ty = groundYAt(track, tx);
    ctx.moveTo(tx - 0.07, ty);
    ctx.lineTo(tx - 0.13, ty - 0.16);
    ctx.moveTo(tx + 0.05, ty);
    ctx.lineTo(tx + 0.11, ty - 0.14);
  }
  ctx.stroke();

  // 5. Pasture border end-posts at world boundaries
  const leftStopX = g[0].x + 2.0;
  if (leftStopX >= viewLeft - 1 && leftStopX <= viewRight + 1) {
    const ly = groundYAt(track, leftStopX);
    drawBox(ctx, leftStopX - 0.16, ly - 1.75, 0.32, 1.9, TIMBER, ink);
    drawBox(ctx, leftStopX - 0.22, ly - 1.85, 0.44, 0.18, TIMBER_LIGHT, ink * 0.85);
  }
  const rightStopX = g[g.length - 1].x - 2.0;
  if (rightStopX >= viewLeft - 1 && rightStopX <= viewRight + 1) {
    const ry = groundYAt(track, rightStopX);
    drawBox(ctx, rightStopX - 0.16, ry - 1.75, 0.32, 1.9, TIMBER, ink);
    drawBox(ctx, rightStopX - 0.22, ry - 1.85, 0.44, 0.18, TIMBER_LIGHT, ink * 0.85);
  }
}

function drawCreek(
  ctx: CanvasRenderingContext2D,
  track: TrackDef,
  c: CreekDef,
  nowSec: number,
  reducedMotion: boolean,
  ink: number,
): void {
  const steps = 18;
  const span = c.x2 - c.x1;
  if (span <= 0.2) return;

  // Water body bounded cleanly by waterline c.y and riverbed groundYAt(track, x)
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const x = c.x1 + (i / steps) * span;
    const gy = groundYAt(track, x);
    const topY = Math.max(c.y, gy);
    if (i === 0) ctx.moveTo(x, topY);
    else ctx.lineTo(x, topY);
  }
  for (let i = steps; i >= 0; i--) {
    const x = c.x1 + (i / steps) * span;
    const gy = groundYAt(track, x);
    const botY = Math.max(c.y, gy + 0.08);
    ctx.lineTo(x, botY);
  }
  ctx.closePath();
  ctx.fillStyle = WATER_DEEP;
  ctx.fill();

  // Crisp surface line & animated shimmer ripples across submerged span
  const phase = reducedMotion ? 0 : nowSec * 2.1;
  ctx.strokeStyle = WATER_TOP;
  ctx.lineWidth = ink * 1.3;
  ctx.beginPath();
  let penDown = false;
  for (let i = 0; i <= 24; i++) {
    const x = c.x1 + (i / 24) * span;
    const gy = groundYAt(track, x);
    if (gy > c.y + 0.05) {
      const wave = Math.sin(x * 1.6 + phase) * 0.03;
      if (!penDown) {
        ctx.moveTo(x, c.y + wave);
        penDown = true;
      } else {
        ctx.lineTo(x, c.y + wave);
      }
    } else {
      penDown = false;
    }
  }
  ctx.stroke();

  // White foam/shimmer dashes
  ctx.strokeStyle = '#edf7fc';
  ctx.lineWidth = ink * 0.75;
  ctx.beginPath();
  for (let i = 1; i < 10; i++) {
    const rx = c.x1 + ((i * 0.11 + (reducedMotion ? 0 : (nowSec * 0.08) % 0.11)) % 0.92 + 0.04) * span;
    if (groundYAt(track, rx) > c.y + 0.25) {
      const wy = c.y + 0.06 + (i % 2) * 0.18;
      ctx.moveTo(rx - 0.45, wy);
      ctx.lineTo(rx + 0.45, wy);
    }
  }
  ctx.stroke();
}

// ------------------------------- Props -------------------------------------

function drawRoofProp(
  ctx: CanvasRenderingContext2D,
  prop: TerrainProp,
  ink: number,
): void {
  const pts = prop.points;
  if (pts.length < 2) return;
  const thick = prop.thickness ?? 0.42;

  // Under-eave timber brackets
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (i === 0 || i === pts.length - 1) {
      const dir = i === 0 ? 1 : -1;
      ctx.beginPath();
      ctx.moveTo(p.x + dir * 0.3, p.y + thick);
      ctx.lineTo(p.x + dir * 0.3, p.y + thick + 0.55);
      ctx.lineTo(p.x + dir * 0.95, p.y + thick);
      ctx.closePath();
      fillStroke(ctx, TIMBER_DARK, ink * 0.85);
    }
  }

  // Shingle slab polygon
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(pts[i].x, pts[i].y + thick);
  ctx.closePath();
  fillStroke(ctx, '#6e372b', ink * 1.1);

  // Overlapping shingle notches along top slopes
  ctx.strokeStyle = '#914939';
  ctx.lineWidth = ink * 0.75;
  ctx.beginPath();
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = Math.max(3, Math.floor(len / 0.85));
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const sx = a.x + (b.x - a.x) * t;
      const sy = a.y + (b.y - a.y) * t;
      ctx.moveTo(sx, sy + 0.04);
      ctx.lineTo(sx, sy + thick * 0.75);
    }
  }
  ctx.stroke();

  // Oak ridge beam at peak
  if (pts.length >= 3) {
    const peak = pts[1];
    drawDisc(ctx, peak.x, peak.y + 0.14, 0.22, TIMBER_LIGHT, ink);
  }
}

function drawBridgeOrRampProp(
  ctx: CanvasRenderingContext2D,
  track: TrackDef,
  prop: TerrainProp,
  ink: number,
): void {
  const pts = prop.points;
  if (pts.length < 2) return;
  const thick = prop.thickness ?? 0.36;
  const isRamp = prop.kind === 'ramp';
  const oneWay = Boolean(prop.oneWay);

  // Vertical trestle posts grounded down to groundYAt(track, x)
  const firstX = pts[0].x;
  const lastX = pts[pts.length - 1].x;
  const span = lastX - firstX;
  const postCount = Math.max(2, Math.round(span / 4.2) + 1);
  for (let p = 0; p < postCount; p++) {
    const t = p / (postCount - 1);
    const px = firstX + span * t;
    // Interpolate prop Y at px
    let deckY = pts[0].y;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if (px >= Math.min(a.x, b.x) - 0.01 && px <= Math.max(a.x, b.x) + 0.01) {
        const sSpan = b.x - a.x;
        const st = Math.abs(sSpan) > 1e-6 ? (px - a.x) / sSpan : 0;
        deckY = a.y + (b.y - a.y) * st;
        break;
      }
    }
    const gy = groundYAt(track, px);
    if (gy > deckY + thick + 0.15) {
      drawBox(ctx, px - 0.12, deckY + thick * 0.6, 0.24, gy - deckY - thick * 0.45, TIMBER_DARK, ink * 0.85);
    }
  }

  // Plank deck
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(pts[i].x, pts[i].y + thick);
  ctx.closePath();
  fillStroke(ctx, isRamp ? '#a8713e' : TIMBER, ink * 1.1);

  // Sunlit top edge on one-way decks so players recognize pass-under bridges
  if (oneWay) {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y + 0.05);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y + 0.05);
    ctx.lineWidth = 0.09;
    ctx.strokeStyle = '#e5be7d';
    ctx.stroke();
  }

  // Plank joints + iron bolts (+ tire scuffs on ramps)
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const segs = Math.max(2, Math.floor(len / 1.1));
    for (let s = 1; s < segs; s++) {
      const f = s / segs;
      const sx = a.x + (b.x - a.x) * f;
      const sy = a.y + (b.y - a.y) * f;
      ctx.strokeStyle = TIMBER_DARK;
      ctx.lineWidth = ink * 0.65;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx, sy + thick);
      ctx.stroke();
      drawDisc(ctx, sx + 0.14, sy + thick * 0.5, 0.045, IRON, 0);
    }
    if (isRamp) {
      ctx.strokeStyle = 'rgba(36, 27, 22, 0.36)';
      ctx.lineWidth = 0.09;
      ctx.beginPath();
      ctx.moveTo(a.x + (b.x - a.x) * 0.15, a.y + (b.y - a.y) * 0.15 + 0.06);
      ctx.lineTo(a.x + (b.x - a.x) * 0.85, a.y + (b.y - a.y) * 0.85 + 0.06);
      ctx.stroke();
    }
  }
}

function drawLoopProp(
  ctx: CanvasRenderingContext2D,
  track: TrackDef,
  prop: TerrainProp,
  ink: number,
): void {
  const pts = prop.points;
  if (pts.length < 8) return;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const cx = 0.5 * (minX + maxX);
  const cy = 0.5 * (minY + maxY);
  const r = 0.5 * (maxX - minX);
  const outerR = r + 0.48;
  const innerR = r - 0.04;

  // Grounded timber A-frame buttresses on left & right flanks
  const baseLeftY = groundYAt(track, cx - outerR * 0.92);
  const baseRightY = groundYAt(track, cx + outerR * 0.92);
  ctx.strokeStyle = TIMBER_DARK;
  ctx.lineWidth = 0.24;
  ctx.beginPath();
  ctx.moveTo(cx - outerR * 0.92, baseLeftY + 0.1);
  ctx.lineTo(cx - r * 0.65, cy - r * 0.5);
  ctx.moveTo(cx + outerR * 0.92, baseRightY + 0.1);
  ctx.lineTo(cx + r * 0.65, cy - r * 0.5);
  ctx.stroke();

  // Radial exterior rib struts
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.18;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * innerR, cy + Math.sin(a) * innerR);
    ctx.lineTo(cx + Math.cos(a) * (outerR + 0.18), cy + Math.sin(a) * (outerR + 0.18));
    ctx.stroke();
    ctx.strokeStyle = TIMBER_DARK;
    ctx.lineWidth = 0.11;
    ctx.stroke();
  }

  // Barrel ring annulus (outer timber arch + inner plank rim)
  ctx.beginPath();
  ctx.arc(cx, cy, outerR, 0, TAU);
  ctx.arc(cx, cy, innerR, 0, TAU, true);
  ctx.closePath();
  fillStroke(ctx, TIMBER, ink * 1.15);

  ctx.beginPath();
  ctx.arc(cx, cy, r + 0.14, 0, TAU);
  ctx.arc(cx, cy, innerR, 0, TAU, true);
  ctx.closePath();
  fillStroke(ctx, TIMBER_LIGHT, ink * 0.85);

  // Iron bolt dots around barrel rim
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    drawDisc(ctx, cx + Math.cos(a) * (r + 0.3), cy + Math.sin(a) * (r + 0.3), 0.055, IRON, 0);
  }

  // Painted chalk chevrons inside the upper/right arc indicating counter-clockwise loop flow
  ctx.strokeStyle = CREAM;
  ctx.lineWidth = ink * 1.15;
  ctx.lineCap = 'round';
  for (let c = 0; c < 3; c++) {
    const a = -0.15 - c * 1.15;
    const mx = cx + Math.cos(a) * (r + 0.28);
    const my = cy + Math.sin(a) * (r + 0.28);
    const tx = Math.sin(a);
    const ty = -Math.cos(a);
    const nx = -Math.cos(a);
    const ny = -Math.sin(a);
    ctx.beginPath();
    ctx.moveTo(mx - tx * 0.22 + nx * 0.14, my - ty * 0.22 + ny * 0.14);
    ctx.lineTo(mx + tx * 0.14, my + ty * 0.14);
    ctx.lineTo(mx - tx * 0.22 - nx * 0.14, my - ty * 0.22 - ny * 0.14);
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
}

// ------------------------------- Gate & Bells ------------------------------

function drawGate(
  ctx: CanvasRenderingContext2D,
  state: BikeState,
  fx: TrailFxState,
  nowSec: number,
  reducedMotion: boolean,
  ink: number,
): void {
  const gx = state.track.gate.x;
  const gy = state.track.gate.y;
  const halfW = GATE_WIDTH * 0.5;
  const topY = gy - GATE_HEIGHT;

  // Two stout timber posts + top crossbeam
  drawBox(ctx, gx - halfW - 0.18, topY - 0.14, 0.24, GATE_HEIGHT + 0.24, TIMBER, ink);
  drawBox(ctx, gx + halfW - 0.06, topY - 0.14, 0.24, GATE_HEIGHT + 0.24, TIMBER, ink);
  drawBox(ctx, gx - halfW - 0.28, topY - 0.34, GATE_WIDTH + 0.56, 0.26, TIMBER_LIGHT, ink);

  // Hanging brass farm lantern
  const lanX = gx + halfW + 0.06;
  const lanY = topY + 0.26;
  if (state.gateOpen) {
    const pulse = reducedMotion ? 1 : 0.92 + 0.12 * Math.sin(nowSec * 4.5);
    const glowR = (0.75 + fx.gateFlash * 0.45) * pulse;
    ctx.save();
    ctx.globalAlpha = 0.28 + fx.gateFlash * 0.25;
    drawDisc(ctx, lanX, lanY, glowR, '#ffe788', 0);
    ctx.globalAlpha = 1;
    ctx.restore();
  }
  drawBox(ctx, lanX - 0.11, lanY - 0.14, 0.22, 0.28, state.gateOpen ? '#ffe878' : '#7a756c', ink * 0.9);
  drawBox(ctx, lanX - 0.14, lanY - 0.2, 0.28, 0.08, BRASS_DARK, ink * 0.7);

  if (!state.gateOpen) {
    // Closed wooden crossbar slats + iron padlock + N/5 plaque
    drawBox(ctx, gx - halfW + 0.04, gy - 1.55, GATE_WIDTH - 0.08, 0.2, TIMBER_LIGHT, ink);
    drawBox(ctx, gx - halfW + 0.04, gy - 0.85, GATE_WIDTH - 0.08, 0.2, TIMBER_LIGHT, ink);

    // Iron padlock in center
    drawBox(ctx, gx - 0.16, gy - 1.24, 0.32, 0.28, IRON, ink * 0.85);
    ctx.beginPath();
    ctx.arc(gx, gy - 1.24, 0.11, Math.PI, TAU);
    ctx.lineWidth = ink * 1.1;
    ctx.strokeStyle = IRON;
    ctx.stroke();

    // Crisp N/5 counter plaque on crossbeam (scaled down from 11px for sharp browser rasterization)
    drawBox(ctx, gx - 0.44, topY - 0.78, 0.88, 0.4, CREAM, ink);
    ctx.save();
    ctx.translate(gx, topY - 0.57);
    ctx.scale(0.025, 0.025);
    ctx.fillStyle = INK;
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${state.bellsCollected}/${BELL_COUNT}`, 0, 0);
    ctx.restore();
  } else {
    // Swung-open slat hints on left post + green-cream OPEN pennant
    drawBox(ctx, gx - halfW - 0.3, gy - 1.65, 0.24, 0.85, TIMBER_LIGHT, ink * 0.85);
    ctx.beginPath();
    ctx.moveTo(gx - 0.55, topY - 0.76);
    ctx.lineTo(gx + 0.62, topY - 0.76);
    ctx.lineTo(gx + 0.48, topY - 0.58);
    ctx.lineTo(gx + 0.62, topY - 0.4);
    ctx.lineTo(gx - 0.55, topY - 0.4);
    ctx.closePath();
    fillStroke(ctx, '#4d8a41', ink);
    ctx.save();
    ctx.translate(gx - 0.02, topY - 0.57);
    ctx.scale(0.024, 0.024);
    ctx.fillStyle = CREAM;
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('OPEN', 0, 0);
    ctx.restore();
  }
}

function drawBrassBell(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  index: number,
  nowSec: number,
  reducedMotion: boolean,
  ink: number,
): void {
  const sway = reducedMotion ? 0 : Math.sin(nowSec * 2.6 + index * 1.35) * 0.14;
  const pulse = reducedMotion ? 1 : 0.9 + 0.12 * Math.sin(nowSec * 3.4 + index);

  ctx.save();
  ctx.translate(x, y);

  // Soft warm golden halo behind the bell
  ctx.globalAlpha = 0.22 * pulse;
  drawDisc(ctx, 0, 0, 0.54 * pulse, '#ffe588', 0);
  ctx.globalAlpha = 1;

  ctx.rotate(sway);

  // Faint hanging twine + top brass ring
  ctx.strokeStyle = TIMBER_LIGHT;
  ctx.lineWidth = ink * 0.65;
  ctx.beginPath();
  ctx.moveTo(0, -0.34);
  ctx.lineTo(0, -0.56);
  ctx.stroke();
  drawDisc(ctx, 0, -0.28, 0.075, BRASS, ink * 0.8);

  // Clapper ball peeking underneath
  drawDisc(ctx, 0, 0.24, 0.085, BRASS_DARK, ink * 0.85);

  // Flared antique brass bell body
  ctx.beginPath();
  ctx.moveTo(-0.18, -0.22);
  ctx.quadraticCurveTo(0, -0.32, 0.18, -0.22);
  ctx.bezierCurveTo(0.24, -0.02, 0.28, 0.1, 0.36, 0.2);
  ctx.quadraticCurveTo(0, 0.27, -0.36, 0.2);
  ctx.bezierCurveTo(-0.28, 0.1, -0.24, -0.02, -0.18, -0.22);
  ctx.closePath();
  fillStroke(ctx, BRASS, ink);

  // Specular brass highlight on left curve
  ctx.strokeStyle = BRASS_LIGHT;
  ctx.lineWidth = 0.065;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-0.13, -0.14);
  ctx.quadraticCurveTo(-0.18, 0.02, -0.24, 0.13);
  ctx.stroke();
  ctx.lineCap = 'butt';

  ctx.restore();
}

// ------------------------------- Moped & Rider -----------------------------

function drawWheel(
  ctx: CanvasRenderingContext2D,
  wx: number,
  wy: number,
  spin: number,
  ink: number,
): void {
  ctx.save();
  ctx.translate(wx, wy);
  ctx.rotate(spin);

  // Outer rubber tire with tread lugs
  const tireR = WHEEL_R;
  drawDisc(ctx, 0, 0, tireR, '#211c18', ink * 0.9);
  ctx.fillStyle = '#332c27';
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU;
    ctx.save();
    ctx.rotate(a);
    ctx.fillRect(tireR - 0.075, -0.04, 0.085, 0.08);
    ctx.restore();
  }

  // Steel rim
  drawDisc(ctx, 0, 0, tireR * 0.68, '#a6acb3', ink * 0.85);
  drawDisc(ctx, 0, 0, tireR * 0.56, 'rgba(36, 27, 22, 0.12)', ink * 0.65);

  // 8 wire spokes
  ctx.strokeStyle = '#d6dce0';
  ctx.lineWidth = ink * 0.55;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * tireR * 0.56, Math.sin(a) * tireR * 0.56);
  }
  ctx.stroke();

  // Brass axle hub + center nut
  drawDisc(ctx, 0, 0, 0.11, BRASS, ink * 0.75);
  drawDisc(ctx, 0, 0, 0.045, IRON, 0);

  ctx.restore();
}

function drawCoilSpring(
  ctx: CanvasRenderingContext2D,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  coils: number,
  width: number,
  ink: number,
): void {
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return;
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy * width;
  const py = ux * width;

  // Inner damper rod
  ctx.strokeStyle = IRON;
  ctx.lineWidth = 0.065;
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.stroke();

  // Coiled spring zig-zag
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  const steps = coils * 2;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const side = (i & 1) === 1 ? 1 : -1;
    ctx.lineTo(ax + dx * t + px * side, ay + dy * t + py * side);
  }
  ctx.lineTo(bx, by);
  ctx.lineWidth = ink * 1.15;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.lineWidth = ink * 0.65;
  ctx.strokeStyle = CHROME;
  ctx.stroke();
}

function drawMopedAndRider(
  ctx: CanvasRenderingContext2D,
  state: BikeState,
  nowSec: number,
  reducedMotion: boolean,
  ink: number,
): void {
  const { frame, wheelL, wheelR, head, facing, riderShift } = state;
  const cosA = Math.cos(frame.angle);
  const sinA = Math.sin(frame.angle);

  // World positions for live suspension mounts & rider joints
  const rearWheel = facing === 1 ? wheelL : wheelR;
  const frontWheel = facing === 1 ? wheelR : wheelL;

  const rearMountLx = -0.58 * facing;
  const rearMountLy = 0.06;
  const rearMountX = frame.x + rearMountLx * cosA - rearMountLy * sinA;
  const rearMountY = frame.y + rearMountLx * sinA + rearMountLy * cosA;

  const forkCrownLx = 0.56 * facing;
  const forkCrownLy = -0.24;
  const forkCrownX = frame.x + forkCrownLx * cosA - forkCrownLy * sinA;
  const forkCrownY = frame.y + forkCrownLx * sinA + forkCrownLy * cosA;

  const hipLx = -0.26 * facing + riderShift * 0.14;
  const hipLy = -0.28;
  const hipX = frame.x + hipLx * cosA - hipLy * sinA;
  const hipY = frame.y + hipLx * sinA + hipLy * cosA;

  const pegLx = -0.06 * facing;
  const pegLy = 0.28;
  const pegX = frame.x + pegLx * cosA - pegLy * sinA;
  const pegY = frame.y + pegLx * sinA + pegLy * cosA;

  const gripLx = 0.36 * facing;
  const gripLy = -0.54;
  const gripX = frame.x + gripLx * cosA - gripLy * sinA;
  const gripY = frame.y + gripLx * sinA + gripLy * cosA;

  // 1. Rear swingarm & live suspension springs/forks behind wheels
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.11;
  ctx.beginPath();
  ctx.moveTo(frame.x - 0.18 * facing * cosA, frame.y - 0.18 * facing * sinA);
  ctx.lineTo(rearWheel.x, rearWheel.y);
  ctx.stroke();
  ctx.strokeStyle = MOPED_RUST;
  ctx.lineWidth = 0.065;
  ctx.stroke();

  drawCoilSpring(ctx, rearMountX, rearMountY, rearWheel.x, rearWheel.y, 4, 0.065, ink);
  drawCoilSpring(ctx, forkCrownX, forkCrownY, frontWheel.x, frontWheel.y, 3, 0.055, ink);

  // 2. Spoked wheels
  drawWheel(ctx, wheelL.x, wheelL.y, wheelL.spin, ink);
  drawWheel(ctx, wheelR.x, wheelR.y, wheelR.spin, ink);

  // 3. Vintage rusty-red farm moped chassis in frame-local coordinates
  ctx.save();
  ctx.translate(frame.x, frame.y);
  ctx.rotate(frame.angle);
  ctx.scale(facing, 1);

  // Rear & front mudguards
  ctx.strokeStyle = MOPED_RED;
  ctx.lineWidth = 0.11;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(-WHEELBASE_HALF, 0.44, WHEEL_R + 0.09, Math.PI * 1.08, Math.PI * 1.72);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(WHEELBASE_HALF, 0.44, WHEEL_R + 0.09, Math.PI * 1.28, Math.PI * 1.88);
  ctx.stroke();
  ctx.lineCap = 'butt';

  // Sweeping chrome exhaust pipe & silencer
  ctx.beginPath();
  ctx.moveTo(0.12, 0.24);
  ctx.lineTo(-0.35, 0.34);
  ctx.lineTo(-0.98, 0.28);
  ctx.lineTo(-0.98, 0.17);
  ctx.lineTo(-0.35, 0.24);
  ctx.lineTo(0.08, 0.14);
  ctx.closePath();
  fillStroke(ctx, CHROME, ink * 0.85);
  drawBox(ctx, -1.02, 0.16, 0.09, 0.13, BRASS_DARK, ink * 0.7);

  // Finned grey 2-stroke engine block
  drawBox(ctx, -0.18, 0.04, 0.34, 0.28, '#6e7378', ink * 0.9);
  ctx.strokeStyle = '#9aa0a6';
  ctx.lineWidth = ink * 0.6;
  ctx.beginPath();
  for (let f = 0; f < 3; f++) {
    ctx.moveTo(-0.14, 0.09 + f * 0.065);
    ctx.lineTo(0.12, 0.09 + f * 0.065);
  }
  ctx.stroke();

  // Main tubular frame backbone
  ctx.beginPath();
  ctx.moveTo(-0.56, 0.02);
  ctx.lineTo(0.42, -0.18);
  ctx.lineTo(0.58, -0.26);
  ctx.lineTo(0.54, -0.08);
  ctx.lineTo(0.04, 0.12);
  ctx.lineTo(-0.54, 0.12);
  ctx.closePath();
  fillStroke(ctx, MOPED_RED, ink);

  // Curved rusty-red fuel tank with cream stripe & rust speckles
  ctx.beginPath();
  ctx.moveTo(0.02, -0.14);
  ctx.quadraticCurveTo(0.24, -0.34, 0.48, -0.24);
  ctx.lineTo(0.44, -0.08);
  ctx.lineTo(0.02, -0.06);
  ctx.closePath();
  fillStroke(ctx, MOPED_RED, ink);

  ctx.strokeStyle = CREAM;
  ctx.lineWidth = 0.045;
  ctx.beginPath();
  ctx.moveTo(0.06, -0.15);
  ctx.quadraticCurveTo(0.24, -0.24, 0.43, -0.17);
  ctx.stroke();

  // Rust speckles on tank
  ctx.fillStyle = MOPED_RUST;
  ctx.fillRect(0.12, -0.16, 0.05, 0.035);
  ctx.fillRect(0.31, -0.14, 0.06, 0.035);

  // Stitched dark-brown leather saddle
  ctx.beginPath();
  ctx.moveTo(-0.52, -0.14);
  ctx.quadraticCurveTo(-0.28, -0.28, -0.04, -0.18);
  ctx.lineTo(-0.08, -0.07);
  ctx.lineTo(-0.48, -0.06);
  ctx.closePath();
  fillStroke(ctx, '#4f2c19', ink);

  // Handlebars + rubber grip + brass headlamp
  ctx.strokeStyle = CHROME;
  ctx.lineWidth = 0.065;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0.54, -0.24);
  ctx.lineTo(0.48, -0.48);
  ctx.lineTo(0.36, -0.54);
  ctx.stroke();
  ctx.lineCap = 'butt';
  drawDisc(ctx, 0.36, -0.54, 0.055, '#221d1a', ink * 0.7);

  // Brass headlamp
  drawDisc(ctx, 0.65, -0.26, 0.11, BRASS, ink * 0.85);
  ctx.beginPath();
  ctx.arc(0.71, -0.26, 0.075, -Math.PI * 0.45, Math.PI * 0.45);
  ctx.closePath();
  fillStroke(ctx, '#fff3c4', ink * 0.6);

  ctx.restore();

  // 4. Rider in world coordinates connecting saddle, pegs, handlebars, and live physics head
  const kneeX = 0.5 * (hipX + pegX) + 0.2 * facing;
  const kneeY = 0.5 * (hipY + pegY) - 0.1;

  // Leg & leather boot
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.22;
  ctx.beginPath();
  ctx.moveTo(hipX, hipY);
  ctx.lineTo(kneeX, kneeY);
  ctx.lineTo(pegX, pegY);
  ctx.stroke();
  ctx.strokeStyle = '#474f3b';
  ctx.lineWidth = 0.15;
  ctx.stroke();

  // Boot
  drawBox(ctx, facing === 1 ? pegX - 0.06 : pegX - 0.14, pegY - 0.04, 0.2, 0.11, '#362317', ink * 0.85);

  // Shoulder positioned just below head along torso direction
  const neckDx = head.x - hipX;
  const neckDy = head.y - hipY;
  const neckLen = Math.max(0.2, Math.hypot(neckDx, neckDy));
  const shX = head.x - (neckDx / neckLen) * 0.27;
  const shY = head.y - (neckDy / neckLen) * 0.27;

  // Trailing cream-red scarf fluttering opposite velocity
  const flutter = reducedMotion ? 0 : Math.sin(nowSec * 12) * 0.05;
  const scarfDirX = clamp(-frame.vx * 0.055 - facing * 0.35, -0.65, 0.65);
  const scarfDirY = clamp(-frame.vy * 0.04 + 0.05 + flutter, -0.35, 0.35);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.12;
  ctx.beginPath();
  ctx.moveTo(shX, shY - 0.02);
  ctx.quadraticCurveTo(
    shX + scarfDirX * 0.6,
    shY + scarfDirY * 0.5 - 0.08,
    shX + scarfDirX,
    shY + scarfDirY,
  );
  ctx.stroke();
  ctx.strokeStyle = '#d9573b';
  ctx.lineWidth = 0.075;
  ctx.stroke();

  // Worn olive-brown farm jacket torso
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.28;
  ctx.beginPath();
  ctx.moveTo(hipX, hipY);
  ctx.lineTo(shX, shY);
  ctx.stroke();
  ctx.strokeStyle = JACKET;
  ctx.lineWidth = 0.21;
  ctx.stroke();

  // Arm & leather glove gripping handlebars
  const elbowX = 0.5 * (shX + gripX) - 0.08 * facing;
  const elbowY = 0.5 * (shY + gripY) + 0.1;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.17;
  ctx.beginPath();
  ctx.moveTo(shX, shY);
  ctx.lineTo(elbowX, elbowY);
  ctx.lineTo(gripX, gripY);
  ctx.stroke();
  ctx.strokeStyle = JACKET;
  ctx.lineWidth = 0.11;
  ctx.stroke();
  drawDisc(ctx, gripX, gripY, 0.065, LEATHER, ink * 0.75);

  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';

  // Stitched brown leather aviator helmet + brass goggles at exact physics (head.x, head.y)
  ctx.save();
  ctx.translate(head.x, head.y);
  ctx.rotate(frame.angle + riderShift * 0.1 * facing);
  ctx.scale(facing, 1);

  // Face peeking forward
  drawDisc(ctx, 0.06, 0.03, HEAD_R * 0.74, SKIN, ink * 0.7);
  // Leather helmet shell
  ctx.beginPath();
  ctx.arc(0, 0, HEAD_R, Math.PI * 0.65, Math.PI * 1.98);
  ctx.quadraticCurveTo(0.06, -0.02, -0.06, 0.16);
  ctx.lineTo(-0.14, HEAD_R * 0.78);
  ctx.closePath();
  fillStroke(ctx, LEATHER, ink);

  // Helmet stitch seam & goggle strap
  ctx.strokeStyle = '#9e623d';
  ctx.lineWidth = ink * 0.55;
  ctx.beginPath();
  ctx.arc(-0.02, 0, HEAD_R * 0.68, Math.PI * 0.9, Math.PI * 1.78);
  ctx.stroke();

  ctx.strokeStyle = '#332016';
  ctx.lineWidth = 0.055;
  ctx.beginPath();
  ctx.moveTo(-HEAD_R * 0.9, -0.04);
  ctx.lineTo(0.14, -0.05);
  ctx.stroke();

  // Brass-rimmed aviator goggles
  drawDisc(ctx, 0.14, -0.04, 0.088, BRASS, ink * 0.75);
  drawDisc(ctx, 0.15, -0.04, 0.055, '#b8dae3', 0);

  ctx.restore();
}

// ------------------------------- FX Draw -----------------------------------

function drawFx(ctx: CanvasRenderingContext2D, fx: TrailFxState, ink: number): void {
  // Shock rings
  for (let i = 0; i < MAX_RINGS; i++) {
    const r = fx.rings[i];
    if (r.life <= 0) continue;
    const t = 1 - r.life / r.maxLife;
    ctx.save();
    ctx.globalAlpha = (1 - t) * 0.75;
    ctx.strokeStyle = r.kind === 1 ? '#8be06e' : BRASS_LIGHT;
    ctx.lineWidth = (0.09 * (1 - t)) + 0.02;
    ctx.beginPath();
    ctx.arc(r.x, r.y, 0.3 + t * r.maxR, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  // Exhaust smoke puffs
  for (let i = 0; i < MAX_PUFFS; i++) {
    const p = fx.puffs[i];
    if (p.life <= 0) continue;
    const alpha = (p.life / p.maxLife) * 0.45;
    ctx.save();
    ctx.globalAlpha = alpha;
    drawDisc(ctx, p.x, p.y, p.r, '#d7e3ea', ink * 0.35);
    ctx.restore();
  }

  // Dirt clods
  for (let i = 0; i < MAX_CLODS; i++) {
    const c = fx.clods[i];
    if (c.life <= 0) continue;
    ctx.save();
    ctx.globalAlpha = Math.min(1, (c.life / c.maxLife) * 1.4);
    ctx.translate(c.x, c.y);
    ctx.rotate(c.rot);
    drawBox(
      ctx,
      -c.size * 0.5,
      -c.size * 0.4,
      c.size,
      c.size * 0.8,
      c.shade === 0 ? EARTH_TOP : EARTH_SUB,
      ink * 0.45,
    );
    ctx.restore();
  }

  // Golden bell sparks
  for (let i = 0; i < MAX_SPARKS; i++) {
    const s = fx.sparks[i];
    if (s.life <= 0) continue;
    ctx.save();
    ctx.globalAlpha = Math.min(1, (s.life / s.maxLife) * 1.5);
    drawDisc(ctx, s.x, s.y, s.size, s.gold ? BRASS_LIGHT : CREAM, ink * 0.45);
    ctx.restore();
  }
}

// ------------------------- Off-Screen Target Pill --------------------------

function drawOffscreenTarget(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  state: BikeState,
  fx: TrailFxState,
  pxPerMeter: number,
): void {
  let targetX = state.track.gate.x;
  let targetY = state.track.gate.y - GATE_HEIGHT * 0.55;
  let isGate = state.gateOpen;

  if (!isGate) {
    let bestDist = Infinity;
    for (let i = 0; i < state.bells.length; i++) {
      const b = state.bells[i];
      if (b.collected) continue;
      const d = Math.abs(b.x - state.frame.x);
      if (d < bestDist) {
        bestDist = d;
        targetX = b.x;
        targetY = b.y;
      }
    }
    if (bestDist === Infinity) return;
  }

  const sx = w * 0.5 + (targetX - fx.camX) * pxPerMeter;
  const sy = h * 0.5 + (targetY - fx.camY + 0.55) * pxPerMeter;
  if (sx >= 18 && sx <= w - 18) return;

  const isRight = sx > w * 0.5;
  const px = isRight ? w - 34 : 34;
  const py = clamp(sy, 54, Math.max(54, h - 122));
  const distM = Math.max(1, Math.round(Math.abs(targetX - state.frame.x)));

  ctx.save();
  ctx.translate(px, py);

  // Brass pill badge
  const bw = 46;
  const bh = 26;
  drawRoundBox(ctx, -bw * 0.5, -bh * 0.5, bw, bh, 13, isGate ? '#e3f0d3' : CREAM, 2);

  // Direction chevron
  const dir = isRight ? 1 : -1;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(dir * 10, -4.5);
  ctx.lineTo(dir * 15, 0);
  ctx.lineTo(dir * 10, 4.5);
  ctx.stroke();

  // Mini bell or gate dot + distance
  drawDisc(ctx, -dir * 12, 0, 5, isGate ? '#4d8a41' : BRASS, 1.4);
  ctx.fillStyle = INK;
  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${distM}m`, -dir * 0.5, 0.5);

  ctx.restore();
}

// ------------------------------- Main Scene --------------------------------

export function drawRustyTrailScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  state: BikeState,
  fx: TrailFxState,
  nowSec: number,
  reducedMotion: boolean,
): void {
  if (w <= 0 || h <= 0) return;
  const { track } = state;

  ctx.lineJoin = 'round';
  ctx.lineCap = 'butt';

  // 1. Sky & parallax countryside hills
  drawSkyAndParallax(ctx, w, h, fx, track.skyTint, nowSec, reducedMotion);

  // 2. World transform
  const pxPerMeter = clamp(Math.min(w / 16.5, h / 10.0), 18, 48);
  const ink = clamp(1.85 / pxPerMeter, 0.038, 0.095);
  const shakeX = reducedMotion || fx.shake <= 0 ? 0 : Math.sin(fx.shakeTime * 54) * fx.shake * pxPerMeter * 0.35;
  const shakeY = reducedMotion || fx.shake <= 0 ? 0 : Math.cos(fx.shakeTime * 67) * fx.shake * pxPerMeter * 0.35;

  const camOffsetY = 0.55;
  const viewHalfW = (w * 0.5) / pxPerMeter + 4;
  const viewLeft = fx.camX - viewHalfW;
  const viewRight = fx.camX + viewHalfW;
  const viewBottom = fx.camY - camOffsetY + (h * 0.5) / pxPerMeter + 4;

  ctx.save();
  ctx.translate(w * 0.5 + shakeX, h * 0.5 + shakeY);
  ctx.scale(pxPerMeter, pxPerMeter);
  ctx.translate(-fx.camX, -fx.camY + camOffsetY);

  // Barns
  for (let i = 0; i < track.barns.length; i++) {
    const b = track.barns[i];
    if (b.x + b.w < viewLeft - 2 || b.x > viewRight + 2) continue;
    drawBarn(ctx, track, b, ink);
  }

  // Trees
  for (let i = 0; i < track.trees.length; i++) {
    const t = track.trees[i];
    if (t.x + t.r * 1.5 < viewLeft || t.x - t.r * 1.5 > viewRight) continue;
    drawTree(ctx, track, t, ink);
  }

  // Split-rail fences
  for (let i = 0; i < track.fences.length; i++) {
    const f = track.fences[i];
    if (f.x2 < viewLeft || f.x1 > viewRight) continue;
    drawFence(ctx, track, f, ink);
  }

  // Earth cross-section + turf cap
  drawTerrain(ctx, track, viewLeft, viewRight, viewBottom, ink);

  // Creeks nested cleanly in riverbeds
  for (let i = 0; i < track.creeks.length; i++) {
    const c = track.creeks[i];
    if (c.x2 < viewLeft || c.x1 > viewRight) continue;
    drawCreek(ctx, track, c, nowSec, reducedMotion, ink);
  }

  // Rideable terrain props
  for (let i = 0; i < track.props.length; i++) {
    const prop = track.props[i];
    const pts = prop.points;
    if (pts.length < 2) continue;
    let pMin = Infinity;
    let pMax = -Infinity;
    for (let j = 0; j < pts.length; j++) {
      if (pts[j].x < pMin) pMin = pts[j].x;
      if (pts[j].x > pMax) pMax = pts[j].x;
    }
    if (pMax < viewLeft - 2 || pMin > viewRight + 2) continue;
    if (prop.kind === 'roof') drawRoofProp(ctx, prop, ink);
    else if (prop.kind === 'loop') drawLoopProp(ctx, track, prop, ink);
    else drawBridgeOrRampProp(ctx, track, prop, ink);
  }

  // Wooden pasture gate
  if (track.gate.x >= viewLeft - 3 && track.gate.x <= viewRight + 3) {
    drawGate(ctx, state, fx, nowSec, reducedMotion, ink);
  }

  // Five lost brass bells
  for (let i = 0; i < state.bells.length; i++) {
    const b = state.bells[i];
    if (b.collected) continue;
    if (b.x < viewLeft - 1 || b.x > viewRight + 1) continue;
    drawBrassBell(ctx, b.x, b.y, i, nowSec, reducedMotion, ink);
  }

  // Moped & rider
  drawMopedAndRider(ctx, state, nowSec, reducedMotion, ink);

  // Pooled FX particles
  drawFx(ctx, fx, ink);

  ctx.restore();

  // 3. Off-screen target indicator
  if (state.phase === 'ready' || state.phase === 'riding') {
    drawOffscreenTarget(ctx, w, h, state, fx, pxPerMeter);
  }
}
