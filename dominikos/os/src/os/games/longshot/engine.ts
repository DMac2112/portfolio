// Long Shot — pure deterministic dusk paper-cut hills artillery simulation.
// ZERO DOM, ZERO React, ZERO window/document/performance, ZERO per-frame allocations in step().

// -------------------------------- constants -------------------------------

export const WORLD_W = 960;
export const WORLD_H = 540;
export const FIXED_DT = 1 / 120;
export const MAX_DT = 0.05;
export const GRAVITY = 380;
export const WIND_MAX = 120;
export const MIN_GROUND_Y = 120;
export const MAX_GROUND_Y = 516;
export const MIN_ELEV_DEG = 5;
export const MAX_ELEV_DEG = 115;
export const DEFAULT_ELEV_DEG = 48;
export const MIN_POWER = 15;
export const MAX_POWER = 100;
export const DEFAULT_POWER = 64;
export const MIN_SPEED = 200;
export const MAX_SPEED = 660;
export const CANNON_RADIUS = 16;
export const MUZZLE_LEN = 22;
export const MAX_HP = 100;
export const ROUNDS_TO_WIN = 3;
export const MAX_MATCH_TIME = 600;
export const PX_PER_METER = 3;
export const MAX_TRAIL_POINTS = 96;
export const PREVIEW_POINTS = 14;
export const PREVIEW_FRACTION = 0.2;
export const MAX_AMMO_STOCK = 3;

const CANNON_PIVOT_Y = 11;
const DIRECT_HIT_RADIUS = CANNON_RADIUS + 4;
const PROJECTILE_POOL_SIZE = 4;
const TRAIL_SAMPLE_DT = 0.045;
const PREVIEW_SIM_DT = FIXED_DT;
const PREVIEW_MAX_TIME = 4.5;
const CPU_THINK_DURATION = 0.65;
const ROUND_OVER_DURATION = 2.4;
const BOUNCE_RESTITUTION = 0.62;
const EARTH_MOUND_RADIUS = 32;
/** Against the computer, the player's cannon survives the first eight shots of each side in round one. */
const SHELTERED_TURNS = 16;
const FIRST_ROUND_SAFE_HP = 40;
const CANDIDATE_ELEVS: readonly number[] = [34, 42, 50, 58, 66, 74];
const REWARD_CYCLE: readonly AmmoType[] = ['triple', 'bouncer', 'earth'];

// ---------------------------------- types ---------------------------------

export type GameMode = 'cpu' | 'pvp';
export type CpuLevel = 'easy' | 'smart' | 'good';
export type AmmoType = 'iron' | 'triple' | 'bouncer' | 'earth';
export type Phase = 'aim' | 'firing' | 'settling' | 'round_over' | 'match_over';
export type RoundReason = 'direct' | 'blast' | 'fall' | 'draw';

export interface TrailPoint {
  x: number;
  y: number;
}

export interface CannonState {
  id: 0 | 1;
  x: number;
  y: number;
  vy: number;
  falling: boolean;
  fallStartY: number;
  slope: number;
  hp: number;
  fatalReason: RoundReason | null;
  wins: number;
  elevDeg: number;
  power: number;
  ammo: AmmoType;
  stock: Record<AmmoType, number>;
  nextRewardIdx: number;
  recoil: number;
  lastTrail: TrailPoint[];
  lastTrailLen: number;
  lastElevDeg: number;
  lastPower: number;
  hasLastShot: boolean;
}

export interface Projectile {
  active: boolean;
  owner: 0 | 1;
  ammo: AmmoType;
  x: number;
  y: number;
  vx: number;
  vy: number;
  launchX: number;
  bouncesLeft: number;
  age: number;
  trailAccum: number;
  recordTrail: boolean;
}

export interface CpuMemory {
  round1MissesDone: number;
  lastAimElev: number;
  lastAimPower: number;
  lastImpactX: number;
  hasLastImpact: boolean;
  learnErrorScale: number;
  thinkTimer: number;
  plannedAmmo: AmmoType;
  plannedElev: number;
  plannedPower: number;
  planReady: boolean;
}

export interface LongShotState {
  mode: GameMode;
  cpuLevel: CpuLevel;
  phase: Phase;
  phaseTimer: number;
  round: number;
  turn: 0 | 1;
  turnNumber: number;
  matchTime: number;
  animTime: number;
  accum: number;
  wind: number;
  flagX: number;
  terrain: Float32Array;
  baseTerrain: Float32Array;
  cannons: [CannonState, CannonState];
  projectiles: Projectile[];
  preview: TrailPoint[];
  previewLen: number;
  cpu: CpuMemory;
  longestShot: number;
  roundWinner: 0 | 1 | -1;
  roundReason: RoundReason | null;
  matchWinner: 0 | 1 | -1;
  timedOut: boolean;
  hitDealtThisTurn: boolean;
  directHitThisTurn: boolean;
  seed: number;
  rng: number;
  seeded: boolean;
}

export type LongShotEvent =
  | { type: 'fire'; owner: 0 | 1; ammo: AmmoType; x: number; y: number; vx: number; vy: number }
  | { type: 'bounce'; x: number; y: number; speed: number }
  | { type: 'impact'; x: number; y: number; ammo: AmmoType; radius: number; distanceM: number }
  | { type: 'earth_build'; x: number; y: number; radius: number }
  | { type: 'damage'; target: 0 | 1; amount: number; direct: boolean; x: number; y: number; hpLeft: number }
  | { type: 'ammo_earned'; owner: 0 | 1; ammo: AmmoType }
  | { type: 'cannon_slide'; target: 0 | 1; drop: number; fallDamage: number }
  | { type: 'wind_change'; wind: number }
  | { type: 'turn_start'; turn: 0 | 1; wind: number }
  | { type: 'round_over'; round: number; winner: 0 | 1 | -1; reason: RoundReason; scores: [number, number] }
  | { type: 'match_over'; winner: 0 | 1 | -1; scores: [number, number]; longestShot: number; timedOut: boolean };

// ------------------------------- math & rng -------------------------------

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

/** Deterministic 32-bit LCG when seeded, falling back to Math.random() otherwise. */
function rand(s: LongShotState): number {
  if (!s.seeded) return Math.random();
  s.rng = (Math.imul(s.rng, 1664525) + 1013904223) >>> 0;
  return s.rng / 4294967296;
}

function powerToSpeed(power: number): number {
  return MIN_SPEED + (power / 100) * (MAX_SPEED - MIN_SPEED);
}

/** Convert internal wind px/s^2 to UI display value (-10.0..+10.0). */
export function windDisplay(wind: number): number {
  const v = Math.round((wind / 12) * 10) / 10;
  return v === 0 ? 0 : v;
}

/** Sample terrain height cleanly with linear interpolation and clamped x. */
export function terrainAt(s: LongShotState, x: number): number {
  if (x <= 0) return s.terrain[0];
  const maxX = WORLD_W - 1;
  if (x >= maxX) return s.terrain[maxX];
  const i = x | 0;
  const f = x - i;
  return s.terrain[i] * (1 - f) + s.terrain[i + 1] * f;
}

function slopeAt(s: LongShotState, x: number): number {
  return clamp((terrainAt(s, x + 8) - terrainAt(s, x - 8)) / 16, -0.42, 0.42);
}

/** Return world muzzle position and barrel angle in radians for a cannon. */
export function muzzlePos(c: CannonState): { x: number; y: number; rad: number } {
  const dir = c.id === 0 ? 1 : -1;
  const elevRad = (c.elevDeg * Math.PI) / 180;
  const dx = dir * Math.cos(elevRad);
  const dy = -Math.sin(elevRad);
  const rad = Math.atan2(dy, dx);
  return {
    x: c.x + dx * MUZZLE_LEN,
    y: c.y - CANNON_PIVOT_Y + dy * MUZZLE_LEN,
    rad,
  };
}

/** Convert a drag/pointer point outward from cannon into elevation and power. */
export function aimVectorToShot(
  c: CannonState,
  worldX: number,
  worldY: number,
  maxDrag = 160,
  cancelRadius = 18,
): { elevDeg: number; power: number; cancelled: boolean } {
  const dx = worldX - c.x;
  const dy = worldY - (c.y - CANNON_PIVOT_Y);
  const dist = Math.hypot(dx, dy);
  if (!Number.isFinite(dist) || dist < cancelRadius) {
    return { elevDeg: c.elevDeg, power: c.power, cancelled: true };
  }
  const dir = c.id === 0 ? 1 : -1;
  const forwardX = dir * dx;
  // A drag toward the enemy shoots along the drag, a drag back or down is a
  // slingshot and shoots the opposite way: a drag can never fire backwards.
  let elevDeg = (Math.atan2(-dy, forwardX) * 180) / Math.PI;
  if (elevDeg > 120 || elevDeg < -60) elevDeg += elevDeg > 0 ? -180 : 180;
  const span = Math.max(1, maxDrag - cancelRadius);
  const t = clamp((dist - cancelRadius) / span, 0, 1);
  return {
    elevDeg: clamp(elevDeg, MIN_ELEV_DEG, 90),
    power: clamp(MIN_POWER + t * (MAX_POWER - MIN_POWER), MIN_POWER, MAX_POWER),
    cancelled: false,
  };
}

// --------------------------- terrain & craters ----------------------------

function flattenPlateau(terrain: Float32Array, cx: number, targetY: number): void {
  const inner = 14;
  const blend = 20;
  const start = Math.max(0, Math.floor(cx - inner - blend));
  const end = Math.min(WORLD_W - 1, Math.ceil(cx + inner + blend));
  for (let x = start; x <= end; x++) {
    const d = Math.abs(x - cx);
    if (d <= inner) {
      terrain[x] = targetY;
    } else {
      const w = 1 - smoothstep((d - inner) / blend);
      terrain[x] = lerp(terrain[x], targetY, w);
    }
  }
}

function generateTerrain(s: LongShotState): { x0: number; x1: number } {
  const x0 = 125 + rand(s) * 70;
  const x1 = 765 + rand(s) * 70;
  const y0 = 320 + rand(s) * 56;
  const y1 = 320 + rand(s) * 56;
  const yBase = 344 + (rand(s) - 0.5) * 32;

  const ridgeCx = 480 + (rand(s) - 0.5) * 64;
  const ridgeW = 105 + rand(s) * 35;
  const ridgeAmp = 106 + rand(s) * 44;

  const waveA1 = (rand(s) - 0.5) * 24;
  const waveP1 = rand(s) * Math.PI * 2;
  const waveA2 = (rand(s) - 0.5) * 12;
  const waveP2 = rand(s) * Math.PI * 2;

  const terrain = s.terrain;
  for (let x = 0; x < WORLD_W; x++) {
    let base = yBase;
    if (x < ridgeCx) {
      const t = smoothstep((x - x0) / Math.max(1, ridgeCx - x0));
      base = lerp(y0, yBase, t);
    } else {
      const t = smoothstep((x - ridgeCx) / Math.max(1, x1 - ridgeCx));
      base = lerp(yBase, y1, t);
    }

    const dxRidge = (x - ridgeCx) / ridgeW;
    const ridge = ridgeAmp * Math.exp(-dxRidge * dxRidge);

    const edgeAtten = smoothstep(Math.min(x, WORLD_W - 1 - x) / 80);
    const wave =
      edgeAtten *
      (waveA1 * Math.sin(x * 0.011 + waveP1) + waveA2 * Math.sin(x * 0.025 + waveP2));

    terrain[x] = clamp(base - ridge + wave, MIN_GROUND_Y, MAX_GROUND_Y);
  }

  // Ensure central ridge crest stays cleanly in dramatic dusk silhouette range [205, 285]
  let minRidgeY = MAX_GROUND_Y;
  for (let x = 340; x <= 620; x++) {
    if (terrain[x] < minRidgeY) minRidgeY = terrain[x];
  }
  if (minRidgeY < 205 || minRidgeY > 285) {
    const targetPeak = clamp(minRidgeY, 212, 275);
    const shift = targetPeak - minRidgeY;
    for (let x = 340; x <= 620; x++) {
      const w = 1 - Math.abs(x - 480) / 145;
      if (w > 0) {
        terrain[x] = clamp(terrain[x] + shift * w, MIN_GROUND_Y, MAX_GROUND_Y);
      }
    }
  }

  const p0 = clamp(terrain[Math.round(x0)], 315, 380);
  const p1 = clamp(terrain[Math.round(x1)], 315, 380);
  flattenPlateau(terrain, x0, p0);
  flattenPlateau(terrain, x1, p1);

  s.baseTerrain.set(terrain);

  let flagX = 480;
  let flagMinY = terrain[480];
  for (let x = 440; x <= 520; x++) {
    if (terrain[x] < flagMinY) {
      flagMinY = terrain[x];
      flagX = x;
    }
  }
  s.flagX = flagX;
  return { x0, x1 };
}

/** Carve a circular crater into terrain, collapsing hanging columns above. */
export function carveCrater(terrain: Float32Array, cx: number, cy: number, r: number): void {
  const xStart = Math.max(0, Math.floor(cx - r));
  const xEnd = Math.min(WORLD_W - 1, Math.ceil(cx + r));
  for (let x = xStart; x <= xEnd; x++) {
    const dx = x - cx;
    const dy = Math.sqrt(Math.max(0, r * r - dx * dx));
    if (dy <= 0) continue;
    const top = cy - dy;
    const bot = cy + dy;
    if (terrain[x] < top) {
      terrain[x] = Math.min(MAX_GROUND_Y, terrain[x] + 2 * dy);
    } else if (terrain[x] < bot) {
      terrain[x] = Math.min(MAX_GROUND_Y, bot);
    }
  }
}

/** Raise a smooth semicircular earth mound of peak height r without harming cannons. */
export function addEarthMound(terrain: Float32Array, cx: number, _cy: number, r: number): void {
  const xStart = Math.max(0, Math.floor(cx - r));
  const xEnd = Math.min(WORLD_W - 1, Math.ceil(cx + r));
  for (let x = xStart; x <= xEnd; x++) {
    const dx = x - cx;
    const dy = Math.sqrt(Math.max(0, r * r - dx * dx));
    terrain[x] = Math.max(MIN_GROUND_Y, terrain[x] - dy);
  }
}

// ------------------------------- preview ----------------------------------

/** Compute strictly the first fifth (PREVIEW_FRACTION = 0.2) of predicted flight. */
export function updatePreview(s: LongShotState): void {
  const c = s.cannons[s.turn];
  const m = muzzlePos(c);
  const speed = powerToSpeed(c.power);
  const vx0 = Math.cos(m.rad) * speed;
  const vy0 = Math.sin(m.rad) * speed;

  let x = m.x;
  let y = m.y;
  let vx = vx0;
  let vy = vy0;
  let age = 0;

  while (age < PREVIEW_MAX_TIME) {
    vx += s.wind * PREVIEW_SIM_DT;
    vy += GRAVITY * PREVIEW_SIM_DT;
    x += vx * PREVIEW_SIM_DT;
    y += vy * PREVIEW_SIM_DT;
    age += PREVIEW_SIM_DT;
    if (x < 0 || x >= WORLD_W || y > WORLD_H + 60) break;
    if (y >= terrainAt(s, x)) break;
  }

  const previewT = age * PREVIEW_FRACTION;
  if (previewT <= 0.005) {
    s.previewLen = 0;
    return;
  }

  for (let i = 0; i < PREVIEW_POINTS; i++) {
    const t = ((i + 1) / PREVIEW_POINTS) * previewT;
    s.preview[i].x = m.x + vx0 * t + 0.5 * s.wind * t * t;
    s.preview[i].y = m.y + vy0 * t + 0.5 * GRAVITY * t * t;
  }
  s.previewLen = PREVIEW_POINTS;
}

// ------------------------------ ballistics --------------------------------

interface SimOutcome {
  hitX: number;
  hitY: number;
  minDist: number;
  direct: boolean;
  blockedEarly: boolean;
}

function simulateCandidate(
  s: LongShotState,
  shooterId: 0 | 1,
  elevDeg: number,
  power: number,
  targetX: number,
  targetY: number,
  out: SimOutcome,
): void {
  const c = s.cannons[shooterId];
  const dir = shooterId === 0 ? 1 : -1;
  const elevRad = (elevDeg * Math.PI) / 180;
  const dx = dir * Math.cos(elevRad);
  const dy = -Math.sin(elevRad);
  const speed = powerToSpeed(power);

  let x = c.x + dx * MUZZLE_LEN;
  let y = c.y - CANNON_PIVOT_Y + dy * MUZZLE_LEN;
  let vx = dx * speed;
  let vy = dy * speed;
  let age = 0;
  let minDist = Infinity;
  let direct = false;
  let blockedEarly = false;

  const dt = FIXED_DT;
  while (age < 5.5) {
    vx += s.wind * dt;
    vy += GRAVITY * dt;
    x += vx * dt;
    y += vy * dt;
    age += dt;

    const d = Math.hypot(x - targetX, y - targetY);
    if (d < minDist) minDist = d;
    if (d <= CANNON_RADIUS + 2) {
      direct = true;
      break;
    }
    if (x < -40 || x >= WORLD_W + 40 || y > WORLD_H + 60) {
      break;
    }
    if (x >= 0 && x < WORLD_W) {
      const gy = terrainAt(s, x);
      if (y >= gy) {
        y = gy;
        if (dir * (x - targetX) < -36) {
          blockedEarly = true;
        }
        break;
      }
    }
  }

  out.hitX = x;
  out.hitY = y;
  out.minDist = minDist;
  out.direct = direct;
  out.blockedEarly = blockedEarly;
}

const _simOut: SimOutcome = {
  hitX: 0,
  hitY: 0,
  minDist: Infinity,
  direct: false,
  blockedEarly: false,
};

/** Solve ballistic firing solution across candidate elevations using exact wind and terrain. */
export function solveBallisticShot(
  s: LongShotState,
  shooterId: 0 | 1,
  targetX: number,
  targetY: number,
): { elevDeg: number; power: number } {
  const dir = shooterId === 0 ? 1 : -1;
  let bestElev = DEFAULT_ELEV_DEG;
  let bestPower = DEFAULT_POWER;
  let bestErr = Infinity;

  for (let ci = 0; ci < CANDIDATE_ELEVS.length; ci++) {
    const elev = CANDIDATE_ELEVS[ci];
    let lo = MIN_POWER;
    let hi = MAX_POWER;
    let candBestPower = DEFAULT_POWER;
    let candBestErr = Infinity;

    for (let iter = 0; iter < 10; iter++) {
      const mid = (lo + hi) * 0.5;
      simulateCandidate(s, shooterId, elev, mid, targetX, targetY, _simOut);

      const impactErr = Math.hypot(_simOut.hitX - targetX, _simOut.hitY - targetY);
      let err = _simOut.direct ? 0 : Math.min(impactErr, _simOut.minDist * 1.05);
      if (_simOut.blockedEarly && !_simOut.direct) {
        err += 40;
      }

      if (err < candBestErr) {
        candBestErr = err;
        candBestPower = mid;
      }

      if (_simOut.direct) break;
      const signedSpan = dir * (_simOut.hitX - targetX);
      if (signedSpan < 0) {
        lo = mid;
      } else {
        hi = mid;
      }
    }

    if (candBestErr < bestErr) {
      bestErr = candBestErr;
      bestElev = elev;
      bestPower = candBestPower;
    }
  }

  return { elevDeg: bestElev, power: bestPower };
}

// -------------------------------- creation --------------------------------

function createTrailArray(): TrailPoint[] {
  const arr: TrailPoint[] = new Array(MAX_TRAIL_POINTS);
  for (let i = 0; i < MAX_TRAIL_POINTS; i++) {
    arr[i] = { x: 0, y: 0 };
  }
  return arr;
}

function makeCannon(id: 0 | 1): CannonState {
  return {
    id,
    x: id === 0 ? 160 : 800,
    y: 350,
    vy: 0,
    falling: false,
    fallStartY: 350,
    slope: 0,
    hp: MAX_HP,
    fatalReason: null,
    wins: 0,
    elevDeg: DEFAULT_ELEV_DEG,
    power: DEFAULT_POWER,
    ammo: 'iron',
    stock: { iron: Infinity, triple: 0, bouncer: 0, earth: 0 },
    nextRewardIdx: 0,
    recoil: 0,
    lastTrail: createTrailArray(),
    lastTrailLen: 0,
    lastElevDeg: DEFAULT_ELEV_DEG,
    lastPower: DEFAULT_POWER,
    hasLastShot: false,
  };
}

function resetCannonForRound(s: LongShotState, c: CannonState, x: number): void {
  c.x = x;
  c.y = terrainAt(s, x);
  c.vy = 0;
  c.falling = false;
  c.fallStartY = c.y;
  c.slope = slopeAt(s, x);
  c.hp = MAX_HP;
  c.fatalReason = null;
  c.elevDeg = DEFAULT_ELEV_DEG;
  c.power = DEFAULT_POWER;
  c.recoil = 0;
  c.lastTrailLen = 0;
  c.lastElevDeg = DEFAULT_ELEV_DEG;
  c.lastPower = DEFAULT_POWER;
  c.hasLastShot = false;
  if (c.ammo !== 'iron' && c.stock[c.ammo] <= 0) {
    c.ammo = 'iron';
  }
}

function clearProjectiles(s: LongShotState): void {
  for (let i = 0; i < s.projectiles.length; i++) {
    s.projectiles[i].active = false;
  }
}

/** Create a fresh Long Shot match state. */
export function createGame(opts?: {
  mode?: GameMode;
  cpuLevel?: CpuLevel;
  seed?: number;
}): LongShotState {
  const mode: GameMode = opts?.mode ?? 'cpu';
  const cpuLevel: CpuLevel = opts?.cpuLevel ?? 'smart';
  const seeded = opts?.seed !== undefined;
  const seed = opts?.seed ?? 0;

  const projectiles: Projectile[] = new Array(PROJECTILE_POOL_SIZE);
  for (let i = 0; i < PROJECTILE_POOL_SIZE; i++) {
    projectiles[i] = {
      active: false,
      owner: 0,
      ammo: 'iron',
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      launchX: 0,
      bouncesLeft: 0,
      age: 0,
      trailAccum: 0,
      recordTrail: false,
    };
  }

  const preview: TrailPoint[] = new Array(PREVIEW_POINTS);
  for (let i = 0; i < PREVIEW_POINTS; i++) {
    preview[i] = { x: 0, y: 0 };
  }

  const s: LongShotState = {
    mode,
    cpuLevel,
    phase: 'aim',
    phaseTimer: 0,
    round: 1,
    turn: 0,
    turnNumber: 1,
    matchTime: 0,
    animTime: 0,
    accum: 0,
    wind: 0,
    flagX: 480,
    terrain: new Float32Array(WORLD_W),
    baseTerrain: new Float32Array(WORLD_W),
    cannons: [makeCannon(0), makeCannon(1)],
    projectiles,
    preview,
    previewLen: 0,
    cpu: {
      round1MissesDone: 0,
      lastAimElev: DEFAULT_ELEV_DEG,
      lastAimPower: DEFAULT_POWER,
      lastImpactX: 0,
      hasLastImpact: false,
      learnErrorScale: 1.0,
      thinkTimer: 0,
      plannedAmmo: 'iron',
      plannedElev: DEFAULT_ELEV_DEG,
      plannedPower: DEFAULT_POWER,
      planReady: false,
    },
    longestShot: 0,
    roundWinner: -1,
    roundReason: null,
    matchWinner: -1,
    timedOut: false,
    hitDealtThisTurn: false,
    directHitThisTurn: false,
    seed,
    rng: seed >>> 0,
    seeded,
  };

  const { x0, x1 } = generateTerrain(s);
  resetCannonForRound(s, s.cannons[0], x0);
  resetCannonForRound(s, s.cannons[1], x1);
  s.wind = (rand(s) - 0.5) * 120;
  updatePreview(s);
  return s;
}

/** Reset an existing LongShotState for a fresh match without reallocating buffers. */
export function restartMatch(
  s: LongShotState,
  opts?: { mode?: GameMode; cpuLevel?: CpuLevel; seed?: number },
): void {
  if (opts?.mode !== undefined) s.mode = opts.mode;
  if (opts?.cpuLevel !== undefined) s.cpuLevel = opts.cpuLevel;

  if (opts && 'seed' in opts) {
    if (opts.seed !== undefined) {
      s.seeded = true;
      s.seed = opts.seed;
      s.rng = opts.seed >>> 0;
    } else {
      s.seeded = false;
      s.seed = 0;
      s.rng = 0;
    }
  } else if (s.seeded) {
    s.rng = s.seed >>> 0;
  }

  s.phase = 'aim';
  s.phaseTimer = 0;
  s.round = 1;
  s.turn = 0;
  s.turnNumber = 1;
  s.matchTime = 0;
  s.animTime = 0;
  s.accum = 0;
  s.longestShot = 0;
  s.roundWinner = -1;
  s.roundReason = null;
  s.matchWinner = -1;
  s.timedOut = false;
  s.hitDealtThisTurn = false;
  s.directHitThisTurn = false;
  clearProjectiles(s);

  for (let i = 0; i < 2; i++) {
    const c = s.cannons[i];
    c.wins = 0;
    c.ammo = 'iron';
    c.stock.iron = Infinity;
    c.stock.triple = 0;
    c.stock.bouncer = 0;
    c.stock.earth = 0;
    c.nextRewardIdx = 0;
  }

  s.cpu.round1MissesDone = 0;
  s.cpu.lastAimElev = DEFAULT_ELEV_DEG;
  s.cpu.lastAimPower = DEFAULT_POWER;
  s.cpu.lastImpactX = 0;
  s.cpu.hasLastImpact = false;
  s.cpu.learnErrorScale = 1.0;
  s.cpu.thinkTimer = 0;
  s.cpu.plannedAmmo = 'iron';
  s.cpu.plannedElev = DEFAULT_ELEV_DEG;
  s.cpu.plannedPower = DEFAULT_POWER;
  s.cpu.planReady = false;

  const { x0, x1 } = generateTerrain(s);
  resetCannonForRound(s, s.cannons[0], x0);
  resetCannonForRound(s, s.cannons[1], x1);
  s.wind = (rand(s) - 0.5) * 120;
  updatePreview(s);
}

// ------------------------------ player input ------------------------------

/** Set absolute aim elevation and power during the aim phase. */
export function setAim(s: LongShotState, elevDeg: number, power: number): void {
  if (s.phase !== 'aim') return;
  const c = s.cannons[s.turn];
  if (Number.isFinite(elevDeg)) {
    c.elevDeg = clamp(elevDeg, MIN_ELEV_DEG, MAX_ELEV_DEG);
  }
  if (Number.isFinite(power)) {
    c.power = clamp(power, MIN_POWER, MAX_POWER);
  }
  updatePreview(s);
}

/** Adjust active cannon elevation and power by relative deltas. */
export function adjustAim(s: LongShotState, dElev: number, dPower: number): void {
  if (s.phase !== 'aim') return;
  const c = s.cannons[s.turn];
  const ne = c.elevDeg + (Number.isFinite(dElev) ? dElev : 0);
  const np = c.power + (Number.isFinite(dPower) ? dPower : 0);
  setAim(s, ne, np);
}

/** Select active ammo if available in stock. */
export function selectAmmo(s: LongShotState, ammo: AmmoType): boolean {
  if (s.phase !== 'aim') return false;
  const c = s.cannons[s.turn];
  if (ammo !== 'iron' && c.stock[ammo] <= 0) return false;
  c.ammo = ammo;
  return true;
}

function spawnProjectile(
  s: LongShotState,
  slotIdx: number,
  c: CannonState,
  ammo: AmmoType,
  elevDeg: number,
  power: number,
  recordTrail: boolean,
): { x: number; y: number; vx: number; vy: number } {
  const dir = c.id === 0 ? 1 : -1;
  const elevRad = (elevDeg * Math.PI) / 180;
  const dx = dir * Math.cos(elevRad);
  const dy = -Math.sin(elevRad);
  const speed = powerToSpeed(power);
  const x = c.x + dx * MUZZLE_LEN;
  const y = c.y - CANNON_PIVOT_Y + dy * MUZZLE_LEN;
  const vx = dx * speed;
  const vy = dy * speed;

  const p = s.projectiles[slotIdx];
  p.active = true;
  p.owner = c.id;
  p.ammo = ammo;
  p.x = x;
  p.y = y;
  p.vx = vx;
  p.vy = vy;
  p.launchX = c.x;
  p.bouncesLeft = ammo === 'bouncer' ? 2 : 0;
  p.age = 0;
  p.trailAccum = 0;
  p.recordTrail = recordTrail;
  return { x, y, vx, vy };
}

/** Fire the active cannon's selected ammo and transition to 'firing'. */
export function fireShot(s: LongShotState, events: LongShotEvent[]): boolean {
  if (s.phase !== 'aim') return false;
  clearProjectiles(s);

  const c = s.cannons[s.turn];
  if (c.ammo !== 'iron' && c.stock[c.ammo] <= 0) {
    c.ammo = 'iron';
  }
  const firedAmmo = c.ammo;
  if (firedAmmo !== 'iron') {
    c.stock[firedAmmo] -= 1;
    if (c.stock[firedAmmo] <= 0) {
      c.stock[firedAmmo] = 0;
      c.ammo = 'iron';
    }
  }

  s.hitDealtThisTurn = false;
  s.directHitThisTurn = false;
  c.lastTrailLen = 0;
  c.lastElevDeg = c.elevDeg;
  c.lastPower = c.power;
  c.hasLastShot = true;
  c.recoil = 1;

  if (s.mode === 'cpu' && s.turn === 1) {
    s.cpu.lastAimElev = c.elevDeg;
    s.cpu.lastAimPower = c.power;
    if (s.round === 1 && s.cpu.round1MissesDone < 2) {
      s.cpu.round1MissesDone += 1;
    }
  }

  let fireX = 0;
  let fireY = 0;
  let fireVx = 0;
  let fireVy = 0;

  if (firedAmmo === 'triple') {
    const e0 = clamp(c.elevDeg - 5, 2, 118);
    const p0 = clamp(c.power - 3, 10, 105);
    const e2 = clamp(c.elevDeg + 5, 2, 118);
    const p2 = clamp(c.power + 3, 10, 105);

    spawnProjectile(s, 0, c, firedAmmo, e0, p0, false);
    const center = spawnProjectile(s, 1, c, firedAmmo, c.elevDeg, c.power, true);
    spawnProjectile(s, 2, c, firedAmmo, e2, p2, false);
    fireX = center.x;
    fireY = center.y;
    fireVx = center.vx;
    fireVy = center.vy;
  } else {
    const main = spawnProjectile(s, 0, c, firedAmmo, c.elevDeg, c.power, true);
    fireX = main.x;
    fireY = main.y;
    fireVx = main.vx;
    fireVy = main.vy;
  }

  c.lastTrail[0].x = fireX;
  c.lastTrail[0].y = fireY;
  c.lastTrailLen = 1;

  s.phase = 'firing';
  s.previewLen = 0;
  events.push({
    type: 'fire',
    owner: c.id,
    ammo: firedAmmo,
    x: fireX,
    y: fireY,
    vx: fireVx,
    vy: fireVy,
  });
  return true;
}

// -------------------------------- CPU AI ----------------------------------

function planCpuShot(s: LongShotState): void {
  const cpu = s.cannons[1];
  const opp = s.cannons[0];
  const targetX = opp.x;
  const targetY = opp.y - CANNON_PIVOT_Y;
  const solved = solveBallisticShot(s, 1, targetX, targetY);

  // Round 1 intentional-miss-twice rule: always miss P1 cleanly by > 75 px with iron
  if (s.round === 1 && (s.cpu.round1MissesDone < 2 || (sheltered(s) && opp.hp <= FIRST_ROUND_SAFE_HP))) {
    const offset = 18 + rand(s) * 7;
    const pLow = clamp(solved.power - offset, MIN_POWER, MAX_POWER);
    const pHigh = clamp(solved.power + offset, MIN_POWER, MAX_POWER);

    simulateCandidate(s, 1, solved.elevDeg, pLow, targetX, targetY, _simOut);
    const distLow = Math.abs(_simOut.hitX - targetX);
    simulateCandidate(s, 1, solved.elevDeg, pHigh, targetX, targetY, _simOut);
    const distHigh = Math.abs(_simOut.hitX - targetX);

    let chosenElev = solved.elevDeg;
    let chosenPower = distHigh >= distLow ? pHigh : pLow;
    let bestMissDist = Math.max(distLow, distHigh);

    // Guarantee safe > 80px miss even in extreme edge geometry
    if (bestMissDist < 85) {
      const altPower = solved.power > 55 ? MIN_POWER + 4 : MAX_POWER - 4;
      const altElev = solved.elevDeg > 55 ? 32 : 76;
      simulateCandidate(s, 1, altElev, altPower, targetX, targetY, _simOut);
      if (Math.abs(_simOut.hitX - targetX) > bestMissDist) {
        chosenElev = altElev;
        chosenPower = altPower;
      }
    }

    s.cpu.plannedAmmo = 'iron';
    s.cpu.plannedElev = chosenElev;
    s.cpu.plannedPower = chosenPower;
    s.cpu.thinkTimer = CPU_THINK_DURATION;
    s.cpu.planReady = true;
    return;
  }

  let elev = solved.elevDeg;
  let power = solved.power;
  let ammo: AmmoType = 'iron';

  if (s.cpuLevel === 'easy') {
    elev += (rand(s) * 2 - 1) * 13;
    power += (rand(s) * 2 - 1) * 20;
    if (rand(s) >= 0.85) {
      if (cpu.stock.triple > 0) ammo = 'triple';
      else if (cpu.stock.bouncer > 0) ammo = 'bouncer';
      else if (cpu.stock.earth > 0) ammo = 'earth';
    }
  } else if (s.cpuLevel === 'smart') {
    const scale = s.cpu.learnErrorScale;
    if (s.cpu.hasLastImpact) {
      const miss = s.cpu.lastImpactX - targetX;
      power += clamp(miss * 0.035, -4, 4);
    }
    elev += (rand(s) * 2 - 1) * 8 * scale;
    power += (rand(s) * 2 - 1) * 12 * scale;

    const craterDepth = cpu.y - s.baseTerrain[clamp(Math.round(cpu.x), 0, WORLD_W - 1)];
    if (craterDepth > 28 && cpu.stock.earth > 0 && Math.abs(cpu.x - opp.x) > 360) {
      ammo = 'earth';
    } else if (cpu.stock.triple > 0 && (opp.hp <= 50 || rand(s) < 0.55)) {
      ammo = 'triple';
    } else if (cpu.stock.bouncer > 0 && solved.elevDeg >= 58) {
      ammo = 'bouncer';
    }
  } else {
    // 'good'
    elev += (rand(s) * 2 - 1) * 1.8;
    power += (rand(s) * 2 - 1) * 2.8;

    const craterDepth = cpu.y - s.baseTerrain[clamp(Math.round(cpu.x), 0, WORLD_W - 1)];
    if (cpu.stock.bouncer > 0 && solved.elevDeg >= 58) {
      ammo = 'bouncer';
    } else if (cpu.stock.triple > 0 && (opp.hp <= 48 || solved.elevDeg < 60)) {
      ammo = 'triple';
    } else if (cpu.stock.earth > 0 && craterDepth > 28 && Math.abs(cpu.x - opp.x) > 340) {
      ammo = 'earth';
    }
  }

  if (ammo === 'earth') {
    // Wind-compensated lob onto CPU's own shelf to raise cover/elevation cleanly
    const tApprox = (2 * powerToSpeed(MIN_POWER)) / GRAVITY;
    const cosTarget = clamp((0.5 * s.wind * tApprox) / powerToSpeed(MIN_POWER), -0.42, 0.42);
    elev = clamp((Math.acos(cosTarget) * 180) / Math.PI, 65, 112);
    power = MIN_POWER;
  }

  s.cpu.plannedAmmo = ammo;
  s.cpu.plannedElev = clamp(elev, MIN_ELEV_DEG, MAX_ELEV_DEG);
  s.cpu.plannedPower = clamp(power, MIN_POWER, MAX_POWER);
  s.cpu.thinkTimer = CPU_THINK_DURATION;
  s.cpu.planReady = true;
}

// --------------------------- impacts & lifecycle --------------------------

function getAmmoBlast(ammo: AmmoType): { craterR: number; blastR: number; maxDamage: number } {
  switch (ammo) {
    case 'triple':
      return { craterR: 19, blastR: 34, maxDamage: 20 };
    case 'bouncer':
      return { craterR: 28, blastR: 46, maxDamage: 40 };
    default:
      return { craterR: 26, blastR: 44, maxDamage: 36 };
  }
}

function recordTrailPoint(c: CannonState, x: number, y: number): void {
  if (c.lastTrailLen < MAX_TRAIL_POINTS) {
    c.lastTrail[c.lastTrailLen].x = x;
    c.lastTrail[c.lastTrailLen].y = y;
    c.lastTrailLen += 1;
  }
}

function resolveProjectileImpact(
  s: LongShotState,
  p: Projectile,
  ix: number,
  iy: number,
  events: LongShotEvent[],
): void {
  p.active = false;
  const clampedX = clamp(ix, 0, WORLD_W - 1);
  const shooter = s.cannons[p.owner];
  if (p.recordTrail) {
    recordTrailPoint(shooter, clampedX, iy);
  }

  const distM = Math.round(Math.abs(clampedX - p.launchX) / PX_PER_METER);
  if (distM > s.longestShot) {
    s.longestShot = distM;
  }

  if (s.mode === 'cpu' && p.owner === 1 && p.recordTrail) {
    s.cpu.lastImpactX = clampedX;
    s.cpu.hasLastImpact = true;
    if (s.cpuLevel === 'smart' && !(s.round === 1 && s.turnNumber <= 4)) {
      s.cpu.learnErrorScale = Math.max(0.15, s.cpu.learnErrorScale * 0.62);
    }
  }

  if (p.ammo === 'earth') {
    addEarthMound(s.terrain, clampedX, iy, EARTH_MOUND_RADIUS);
    for (let i = 0; i < 2; i++) {
      const c = s.cannons[i];
      const gy = terrainAt(s, c.x);
      if (Math.abs(c.x - clampedX) <= EARTH_MOUND_RADIUS || c.y > gy) {
        c.y = gy;
        c.slope = slopeAt(s, c.x);
      }
    }
    events.push({ type: 'earth_build', x: clampedX, y: iy, radius: EARTH_MOUND_RADIUS });
    return;
  }

  const { craterR, blastR, maxDamage } = getAmmoBlast(p.ammo);
  carveCrater(s.terrain, clampedX, iy, craterR);
  events.push({
    type: 'impact',
    x: clampedX,
    y: iy,
    ammo: p.ammo,
    radius: blastR,
    distanceM: distM,
  });

  for (let i = 0; i < 2; i++) {
    const c = s.cannons[i];
    if (c.hp <= 0) continue;
    const dist = Math.hypot(c.x - clampedX, (c.y - CANNON_PIVOT_Y) - iy);
    let dmg = 0;
    let direct = false;
    if (dist <= DIRECT_HIT_RADIUS) {
      direct = true;
      dmg = maxDamage;
    } else if (dist < blastR) {
      const falloff = clamp(1 - (dist - DIRECT_HIT_RADIUS) / Math.max(1, blastR - DIRECT_HIT_RADIUS), 0, 1);
      dmg = Math.round(maxDamage * (0.25 + 0.75 * falloff) * falloff);
      if (dmg === 0 && falloff > 0.02) dmg = 1;
    }

    if (dmg > 0) {
      const prevHp = c.hp;
      c.hp = Math.max(lowestHp(s, c), c.hp - dmg);
      if (prevHp > 0 && c.hp === 0) {
        c.fatalReason = direct ? 'direct' : 'blast';
      }
      events.push({
        type: 'damage',
        target: c.id,
        amount: dmg,
        direct,
        x: c.x,
        y: c.y - CANNON_PIVOT_Y,
        hpLeft: c.hp,
      });
      if (c.id !== p.owner) {
        s.hitDealtThisTurn = true;
        if (direct) s.directHitThisTurn = true;
      }
    }
  }
}

function sheltered(s: LongShotState): boolean {
  return s.mode === 'cpu' && s.round === 1 && s.turnNumber <= SHELTERED_TURNS;
}

function lowestHp(s: LongShotState, c: CannonState): number {
  return sheltered(s) && c.id === 0 ? 1 : 0;
}

function grantSpecialAmmo(shooter: CannonState, events: LongShotEvent[]): void {
  const ammo = REWARD_CYCLE[shooter.nextRewardIdx % 3];
  shooter.nextRewardIdx = (shooter.nextRewardIdx + 1) % 3;
  if (shooter.stock[ammo] < MAX_AMMO_STOCK) {
    shooter.stock[ammo] += 1;
    events.push({ type: 'ammo_earned', owner: shooter.id, ammo });
  }
}

function finishTimedOutMatch(s: LongShotState, events: LongShotEvent[]): void {
  const c0 = s.cannons[0];
  const c1 = s.cannons[1];
  let winner: 0 | 1 | -1 = -1;
  if (c0.wins !== c1.wins) {
    winner = c0.wins > c1.wins ? 0 : 1;
  } else if (c0.hp !== c1.hp && !(s.mode === 'cpu' && s.round === 1)) {
    winner = c0.hp > c1.hp ? 0 : 1;
  }
  s.matchWinner = winner;
  s.timedOut = true;
  s.phase = 'match_over';
  s.previewLen = 0;
  events.push({
    type: 'match_over',
    winner,
    scores: [c0.wins, c1.wins],
    longestShot: s.longestShot,
    timedOut: true,
  });
}

function resolveEndOfTurn(s: LongShotState, events: LongShotEvent[]): void {
  const c0 = s.cannons[0];
  const c1 = s.cannons[1];
  const dead0 = c0.hp <= 0;
  const dead1 = c1.hp <= 0;

  if (dead0 || dead1) {
    const rw: 0 | 1 | -1 = dead0 && dead1 ? -1 : dead0 ? 1 : 0;
    const reason: RoundReason =
      rw === -1
        ? 'draw'
        : (rw === 1 ? c0.fatalReason : c1.fatalReason) ?? 'blast';
    if (rw !== -1) {
      s.cannons[rw].wins += 1;
    }
    s.roundWinner = rw;
    s.roundReason = reason;
    events.push({
      type: 'round_over',
      round: s.round,
      winner: rw,
      reason,
      scores: [c0.wins, c1.wins],
    });

    if (c0.wins >= ROUNDS_TO_WIN || c1.wins >= ROUNDS_TO_WIN) {
      s.matchWinner = c0.wins >= ROUNDS_TO_WIN ? 0 : 1;
      s.phase = 'match_over';
      s.previewLen = 0;
      events.push({
        type: 'match_over',
        winner: s.matchWinner,
        scores: [c0.wins, c1.wins],
        longestShot: s.longestShot,
        timedOut: false,
      });
    } else {
      s.phase = 'round_over';
      s.phaseTimer = ROUND_OVER_DURATION;
      s.previewLen = 0;
    }
    return;
  }

  if (s.matchTime >= MAX_MATCH_TIME) {
    finishTimedOutMatch(s, events);
    return;
  }

  s.turn = (1 - s.turn) as 0 | 1;
  s.turnNumber += 1;
  s.wind = clamp(s.wind + (rand(s) - 0.5) * 44, -WIND_MAX, WIND_MAX);
  s.cpu.planReady = false;
  s.phase = 'aim';
  updatePreview(s);

  events.push({ type: 'wind_change', wind: s.wind });
  events.push({ type: 'turn_start', turn: s.turn, wind: s.wind });
}

/** Advance from 'round_over' into the next round immediately. */
export function nextRound(s: LongShotState, events: LongShotEvent[]): void {
  if (s.phase !== 'round_over') return;
  if (s.matchTime >= MAX_MATCH_TIME) {
    finishTimedOutMatch(s, events);
    return;
  }

  s.round += 1;
  s.roundWinner = -1;
  s.roundReason = null;
  s.turn = s.round % 2 === 1 ? 0 : 1;
  s.turnNumber = 1;
  s.hitDealtThisTurn = false;
  s.directHitThisTurn = false;
  s.phaseTimer = 0;
  clearProjectiles(s);

  const { x0, x1 } = generateTerrain(s);
  resetCannonForRound(s, s.cannons[0], x0);
  resetCannonForRound(s, s.cannons[1], x1);

  s.cpu.hasLastImpact = false;
  s.cpu.learnErrorScale = 1.0;
  s.cpu.thinkTimer = 0;
  s.cpu.planReady = false;

  s.wind = (rand(s) - 0.5) * 120;
  s.phase = 'aim';
  updatePreview(s);

  events.push({ type: 'turn_start', turn: s.turn, wind: s.wind });
}

// ------------------------------- simulation -------------------------------

function stepFixed(s: LongShotState, events: LongShotEvent[]): void {
  const dt = FIXED_DT;
  s.animTime += dt;

  for (let i = 0; i < 2; i++) {
    const c = s.cannons[i];
    if (c.recoil > 0) {
      c.recoil = Math.max(0, c.recoil - dt * 4.5);
    }
  }

  if (s.phase === 'match_over') return;

  if (s.phase === 'round_over') {
    s.phaseTimer -= dt;
    if (s.phaseTimer <= 0) {
      nextRound(s, events);
    }
    return;
  }

  s.matchTime = Math.min(MAX_MATCH_TIME, s.matchTime + dt);

  if (s.phase === 'aim') {
    if (s.matchTime >= MAX_MATCH_TIME) {
      finishTimedOutMatch(s, events);
      return;
    }

    if (s.mode === 'cpu' && s.turn === 1) {
      if (!s.cpu.planReady) {
        planCpuShot(s);
      }
      const c1 = s.cannons[1];
      s.cpu.thinkTimer -= dt;
      const alpha = clamp(dt * 7.5, 0, 1);
      c1.elevDeg = lerp(c1.elevDeg, s.cpu.plannedElev, alpha);
      c1.power = lerp(c1.power, s.cpu.plannedPower, alpha);

      if (s.cpu.thinkTimer <= 0) {
        c1.elevDeg = s.cpu.plannedElev;
        c1.power = s.cpu.plannedPower;
        selectAmmo(s, s.cpu.plannedAmmo);
        s.cpu.planReady = false;
        fireShot(s, events);
      }
    }
    return;
  }

  if (s.phase === 'firing') {
    let anyActive = false;

    for (let i = 0; i < s.projectiles.length; i++) {
      const p = s.projectiles[i];
      if (!p.active) continue;

      p.vx += s.wind * dt;
      p.vy += GRAVITY * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.age += dt;

      if (p.recordTrail) {
        p.trailAccum += dt;
        if (p.trailAccum >= TRAIL_SAMPLE_DT) {
          p.trailAccum -= TRAIL_SAMPLE_DT;
          recordTrailPoint(s.cannons[p.owner], p.x, p.y);
        }
      }

      if (p.x < -60 || p.x >= WORLD_W + 60 || p.y > WORLD_H + 60 || p.age > 12) {
        if (s.mode === 'cpu' && p.owner === 1 && p.recordTrail) {
          s.cpu.lastImpactX = clamp(p.x, 0, WORLD_W - 1);
          s.cpu.hasLastImpact = true;
          if (s.cpuLevel === 'smart' && !(s.round === 1 && s.turnNumber <= 4)) {
            s.cpu.learnErrorScale = Math.max(0.15, s.cpu.learnErrorScale * 0.62);
          }
        }
        p.active = false;
        continue;
      }

      // Check cannon collision first (skip owner during initial launch clearance)
      let hitCannon = false;
      for (let ci = 0; ci < 2; ci++) {
        const c = s.cannons[ci];
        if (c.hp <= 0) continue;
        if (ci === p.owner && p.age < 0.15) continue;
        const dist = Math.hypot(p.x - c.x, p.y - (c.y - CANNON_PIVOT_Y));
        if (dist <= DIRECT_HIT_RADIUS) {
          resolveProjectileImpact(s, p, p.x, p.y, events);
          hitCannon = true;
          break;
        }
      }
      if (hitCannon) continue;

      // Check terrain collision inside world horizontal bounds
      if (p.x >= 0 && p.x < WORLD_W) {
        const gy = terrainAt(s, p.x);
        if (p.y >= gy) {
          if (p.ammo === 'bouncer' && p.bouncesLeft > 0) {
            const slope = (terrainAt(s, p.x + 4) - terrainAt(s, p.x - 4)) / 8;
            const nLen = Math.hypot(slope, 1);
            const nx = slope / nLen;
            const ny = -1 / nLen;
            const dot = p.vx * nx + p.vy * ny;
            if (dot < 0) {
              p.vx = (p.vx - 2 * dot * nx) * BOUNCE_RESTITUTION;
              p.vy = (p.vy - 2 * dot * ny) * BOUNCE_RESTITUTION;
            } else {
              p.vy = -Math.max(40, Math.abs(p.vy) * BOUNCE_RESTITUTION);
            }
            p.y = gy - 2;
            p.bouncesLeft -= 1;
            events.push({
              type: 'bounce',
              x: p.x,
              y: p.y,
              speed: Math.hypot(p.vx, p.vy),
            });
          } else {
            resolveProjectileImpact(s, p, p.x, gy, events);
          }
        }
      }

      if (p.active) anyActive = true;
    }

    if (!anyActive) {
      if (s.hitDealtThisTurn) {
        const shooter = s.cannons[s.turn];
        grantSpecialAmmo(shooter, events);
        if (s.directHitThisTurn) {
          grantSpecialAmmo(shooter, events);
        }
      }

      let anyFalling = false;
      for (let i = 0; i < 2; i++) {
        const c = s.cannons[i];
        const gy = terrainAt(s, c.x);
        c.slope = slopeAt(s, c.x);
        if (gy > c.y + 0.5) {
          c.falling = true;
          c.fallStartY = c.y;
          c.vy = 0;
          anyFalling = true;
        } else if (gy < c.y) {
          c.y = gy;
        }
      }

      if (anyFalling) {
        s.phase = 'settling';
      } else {
        resolveEndOfTurn(s, events);
      }
    }
    return;
  }

  if (s.phase === 'settling') {
    let anyFalling = false;
    for (let i = 0; i < 2; i++) {
      const c = s.cannons[i];
      if (!c.falling) continue;

      c.vy += GRAVITY * dt;
      c.y += c.vy * dt;
      const sl = slopeAt(s, c.x);
      c.x = clamp(c.x + clamp(sl * 35, -30, 30) * dt, 32, WORLD_W - 32);
      const gy = terrainAt(s, c.x);

      if (c.y >= gy) {
        c.y = gy;
        c.falling = false;
        c.vy = 0;
        c.slope = slopeAt(s, c.x);
        const drop = Math.max(0, c.y - c.fallStartY);
        const fallDamage = drop > 20 ? Math.min(12, Math.floor((drop - 20) * 0.25)) : 0;
        if (fallDamage > 0) {
          const prevHp = c.hp;
          c.hp = Math.max(lowestHp(s, c), c.hp - fallDamage);
          if (prevHp > 0 && c.hp === 0) {
            c.fatalReason = 'fall';
          }
        }
        events.push({ type: 'cannon_slide', target: c.id, drop, fallDamage });
      } else {
        anyFalling = true;
      }
    }

    if (!anyFalling) {
      resolveEndOfTurn(s, events);
    }
  }
}

/** Advance simulation by dt seconds using a fixed 120 Hz timestep and zero heap allocations. */
export function step(s: LongShotState, dt: number, events: LongShotEvent[]): void {
  if (!Number.isFinite(dt) || dt <= 0) return;
  const clampedDt = dt > MAX_DT ? MAX_DT : dt;
  s.accum += clampedDt;
  while (s.accum >= FIXED_DT - 1e-9) {
    s.accum -= FIXED_DT;
    if (s.accum < 0) s.accum = 0;
    stepFixed(s, events);
  }
}
