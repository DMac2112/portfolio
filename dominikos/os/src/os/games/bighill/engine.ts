// BIG HILL — original pure-TypeScript ski-jumping engine for DominikOS.
// ZERO DOM, ZERO React, ZERO window/document/performance references.
// Deterministic with optional 32-bit LCG seed; out-param events array; zero per-frame allocations.

export type HillId = 'k90' | 'k120' | 'k185';
export type Phase = 'gate' | 'inrun' | 'flight' | 'outrun' | 'result' | 'standings';
export type LandingResult = 'telemark' | 'twofoot' | 'fall';
export type TakeoffTiming = 'early' | 'good' | 'perfect' | 'late';

export interface HillConfig {
  readonly id: HillId;
  readonly name: string;
  readonly kPoint: number;
  readonly hs: number;
  readonly basePts: number;
  readonly ptsPerM: number;
  readonly inrunLen: number;
  readonly tableDrop: number;
  readonly maxSlopeDeg: number;
  readonly tableSpeed: number;
  readonly inrunDrag: number;
  readonly aeroScale: number;
  readonly initRecord: number;
  readonly initHolder: string;
}

export interface OpponentDef {
  readonly name: string;
  readonly skill: number;
}

export interface WindParams {
  baseWind: number;
  gustAmp: number;
  phase1: number;
  phase2: number;
}

export interface JumpResult {
  distance: number;
  rawDistance: number;
  distancePoints: number;
  judgeMarks: [number, number, number, number, number];
  stylePoints: number;
  totalPoints: number;
  landing: LandingResult;
  takeoffQuality: number;
  takeoffTiming: TakeoffTiming;
  flightTime: number;
  impactSpeed: number;
  windAvg: number;
  isNewRecord: boolean;
}

export interface Competitor {
  id: string;
  name: string;
  isPlayer: boolean;
  skill: number;
  round1: JumpResult | null;
  round2: JumpResult | null;
  totalPoints: number;
  rank: number;
}

export interface HillRecord {
  distance: number;
  holder: string;
  isPlayer: boolean;
}

export type HillRecordsMap = Record<HillId, HillRecord>;

export type BigHillEvent =
  | { type: 'gate_drop' }
  | { type: 'takeoff'; quality: number; timing: TakeoffTiming; x: number; y: number }
  | { type: 'telemark_prep' }
  | { type: 'land'; landing: LandingResult; distance: number; x: number; y: number; impactSpeed: number }
  | { type: 'result'; jump: JumpResult; round: 1 | 2; rank: number }
  | { type: 'record'; hillId: HillId; distance: number }
  | { type: 'standings'; round: 1 | 2; rank: number }
  | { type: 'round_start'; round: 2 };

export interface BigHillState {
  hillId: HillId;
  phase: Phase;
  round: 1 | 2;
  competitionOver: boolean;
  time: number;
  inrunT: number;
  flightT: number;
  outrunT: number;
  landingX: number;

  // Jumper kinematics (meters, +x downrange, +y downward, lip at (0, 0))
  x: number;
  y: number;
  vx: number;
  vy: number;
  speed: number;
  bodyAngle: number;
  leanInput: number;
  wobble: number;

  // Takeoff & landing tracking
  takeoffTriggered: boolean;
  takeoffQuality: number;
  takeoffTiming: TakeoffTiming;
  landingState: 'none' | 'telemark';
  landingPrepT: number;
  landingResult: LandingResult;
  impactSpeed: number;

  // Wind for current jump
  wind: WindParams;
  windSum: number;
  windSamples: number;

  // Last completed jump & competition table
  lastJump: JumpResult | null;
  competitors: Competitor[];
  records: HillRecordsMap;

  // Deterministic PRNG
  seed: number;
  rng: number;
  seeded: boolean;
}

// -------------------------------- Constants --------------------------------

export const SUB_DT = 1 / 120;
export const MAX_DT = 0.05;
export const GRAVITY = 9.81;
export const OUTRUN_DURATION = 1.6;

const INRUN_RAMP_SLOPE = Math.tan((35 * Math.PI) / 180);
const INRUN_TABLE_SLOPE = Math.tan((10.5 * Math.PI) / 180);
const INRUN_BLEND_START = -12;
const INRUN_BLEND_END = -5;
const INRUN_BLEND_LEN = INRUN_BLEND_END - INRUN_BLEND_START; // 7 m
const KNOLL_SLOPE = 0.24;

const ALPHA_OPT = 0.56;
const DIST_TABLE_STEP = 0.5;

export const HILL_IDS: readonly HillId[] = ['k90', 'k120', 'k185'];

export const HILLS: Readonly<Record<HillId, HillConfig>> = {
  k90: {
    id: 'k90',
    name: 'Pine Ridge K90',
    kPoint: 90,
    hs: 100,
    basePts: 60,
    ptsPerM: 2.0,
    inrunLen: 74,
    tableDrop: 2.6,
    maxSlopeDeg: 34.5,
    tableSpeed: 21.7,
    inrunDrag: 0.0091,
    aeroScale: 0.0080,
    initRecord: 101.5,
    initHolder: 'T. Brzoza',
  },
  k120: {
    id: 'k120',
    name: 'Eagle Peak K120',
    kPoint: 120,
    hs: 134,
    basePts: 60,
    ptsPerM: 1.8,
    inrunLen: 96,
    tableDrop: 3.2,
    maxSlopeDeg: 35.5,
    tableSpeed: 23.6,
    inrunDrag: 0.0083,
    aeroScale: 0.0077,
    initRecord: 136.0,
    initHolder: 'K. Lind',
  },
  k185: {
    id: 'k185',
    name: 'Cloud Giant K185',
    kPoint: 185,
    hs: 205,
    basePts: 120,
    ptsPerM: 1.2,
    inrunLen: 122,
    tableDrop: 4.2,
    maxSlopeDeg: 36.8,
    tableSpeed: 26.4,
    inrunDrag: 0.0067,
    aeroScale: 0.0066,
    initRecord: 210.5,
    initHolder: 'H. Vogt',
  },
};

export const OPPONENTS: readonly OpponentDef[] = [
  { name: 'T. Brzoza', skill: 0.90 },
  { name: 'K. Lind', skill: 0.87 },
  { name: 'H. Vogt', skill: 0.84 },
  { name: 'J. Novak', skill: 0.79 },
  { name: 'M. Soren', skill: 0.75 },
  { name: 'L. Kemppa', skill: 0.71 },
  { name: 'D. Kral', skill: 0.66 },
  { name: 'A. Halvor', skill: 0.61 },
];

// ---------------------------- Hill Curve & Tables ----------------------------

interface HillGeometryCache {
  x1: number;
  x2: number;
  x3: number;
  sMax: number;
  y1: number;
  y2: number;
  y3: number;
  inrunYAtBlendStart: number;
  inrunYAtBlendEnd: number;
  distTable: Float64Array; // arc length s(i * 0.5) from x = 0 to xMax
  maxX: number;
}

function landingSlopeAnalytic(x: number, x1: number, x2: number, x3: number, sMax: number): number {
  if (x <= 0) return KNOLL_SLOPE;
  if (x < x1) {
    const t = x / x1;
    return KNOLL_SLOPE + (sMax - KNOLL_SLOPE) * (3 * t * t - 2 * t * t * t);
  }
  if (x < x2) return sMax;
  if (x < x3) {
    const u = (x - x2) / (x3 - x2);
    return sMax * 0.5 * (1 + Math.cos(Math.PI * u));
  }
  return 0;
}

function buildGeometryCache(hill: HillConfig): HillGeometryCache {
  const x1 = hill.kPoint * 0.38;
  const x2 = hill.hs * 0.96;
  const x3 = hill.hs * 1.32;
  const sMax = Math.tan((hill.maxSlopeDeg * Math.PI) / 180);

  const y1 = hill.tableDrop + 0.5 * (KNOLL_SLOPE + sMax) * x1;
  const y2 = y1 + sMax * (x2 - x1);
  const y3 = y2 + sMax * 0.5 * (x3 - x2);

  const inrunYAtBlendEnd = INRUN_BLEND_END * INRUN_TABLE_SLOPE;
  const inrunYAtBlendStart =
    inrunYAtBlendEnd -
    INRUN_RAMP_SLOPE * INRUN_BLEND_LEN -
    (INRUN_TABLE_SLOPE - INRUN_RAMP_SLOPE) * INRUN_BLEND_LEN * 0.5;

  const maxX = Math.ceil(x3 + 120);
  const nBins = Math.ceil(maxX / DIST_TABLE_STEP) + 1;
  const distTable = new Float64Array(nBins);
  distTable[0] = 0;

  const subSteps = 10;
  const subDx = DIST_TABLE_STEP / subSteps;
  let accum = 0;
  for (let i = 1; i < nBins; i++) {
    const xBase = (i - 1) * DIST_TABLE_STEP;
    for (let k = 0; k < subSteps; k++) {
      const xm = xBase + (k + 0.5) * subDx;
      const sl = landingSlopeAnalytic(xm, x1, x2, x3, sMax);
      accum += Math.sqrt(1 + sl * sl) * subDx;
    }
    distTable[i] = accum;
  }

  return {
    x1,
    x2,
    x3,
    sMax,
    y1,
    y2,
    y3,
    inrunYAtBlendStart,
    inrunYAtBlendEnd,
    distTable,
    maxX,
  };
}

const GEOMETRY_CACHE: Record<HillId, HillGeometryCache> = {
  k90: buildGeometryCache(HILLS.k90),
  k120: buildGeometryCache(HILLS.k120),
  k185: buildGeometryCache(HILLS.k185),
};

export function getHill(hillId: HillId): HillConfig {
  return HILLS[hillId];
}

/**
 * C1-continuous analytic curve height (meters, +y downward).
 * For x <= 0: in-run ramp ending at lip (0, 0).
 * For x > 0: landing hill starting at (0, tableDrop) down to flat outrun.
 */
export function hillY(hill: HillConfig, x: number): number {
  const g = GEOMETRY_CACHE[hill.id];
  if (x <= 0) {
    if (x >= INRUN_BLEND_END) {
      return x * INRUN_TABLE_SLOPE;
    }
    if (x >= INRUN_BLEND_START) {
      const t = (x - INRUN_BLEND_START) / INRUN_BLEND_LEN;
      return (
        g.inrunYAtBlendEnd +
        INRUN_RAMP_SLOPE * (x - INRUN_BLEND_END) +
        (INRUN_TABLE_SLOPE - INRUN_RAMP_SLOPE) * INRUN_BLEND_LEN * (t * t * t - 0.5 * t * t * t * t - 0.5)
      );
    }
    return g.inrunYAtBlendStart + INRUN_RAMP_SLOPE * (x - INRUN_BLEND_START);
  }

  if (x < g.x1) {
    const t = x / g.x1;
    return (
      hill.tableDrop +
      KNOLL_SLOPE * x +
      (g.sMax - KNOLL_SLOPE) * g.x1 * (t * t * t - 0.5 * t * t * t * t)
    );
  }
  if (x < g.x2) {
    return g.y1 + g.sMax * (x - g.x1);
  }
  if (x < g.x3) {
    const outLen = g.x3 - g.x2;
    const u = (x - g.x2) / outLen;
    return g.y2 + g.sMax * 0.5 * outLen * (u + Math.sin(Math.PI * u) / Math.PI);
  }
  return g.y3;
}

/**
 * Exact analytic slope dy/dx of hillY(hill, x).
 */
export function hillSlope(hill: HillConfig, x: number): number {
  const g = GEOMETRY_CACHE[hill.id];
  if (x <= 0) {
    if (x >= INRUN_BLEND_END) return INRUN_TABLE_SLOPE;
    if (x >= INRUN_BLEND_START) {
      const t = (x - INRUN_BLEND_START) / INRUN_BLEND_LEN;
      return INRUN_RAMP_SLOPE + (INRUN_TABLE_SLOPE - INRUN_RAMP_SLOPE) * (3 * t * t - 2 * t * t * t);
    }
    return INRUN_RAMP_SLOPE;
  }
  return landingSlopeAnalytic(x, g.x1, g.x2, g.x3, g.sMax);
}

/**
 * Arc length along the landing hill from x = 0 to x (meters).
 */
export function distanceAtX(hill: HillConfig, x: number): number {
  if (x <= 0) return 0;
  const g = GEOMETRY_CACHE[hill.id];
  const tbl = g.distTable;
  const idxF = x / DIST_TABLE_STEP;
  const idx = Math.floor(idxF);
  if (idx >= tbl.length - 1) {
    const lastX = (tbl.length - 1) * DIST_TABLE_STEP;
    return tbl[tbl.length - 1] + (x - lastX);
  }
  const frac = idxF - idx;
  return tbl[idx] + (tbl[idx + 1] - tbl[idx]) * frac;
}

/**
 * Inverse lookup: horizontal x coordinate for a given landing-hill arc distance (meters).
 */
export function xAtDistance(hill: HillConfig, distance: number): number {
  if (distance <= 0) return 0;
  const g = GEOMETRY_CACHE[hill.id];
  const tbl = g.distTable;
  const lastIdx = tbl.length - 1;
  if (distance >= tbl[lastIdx]) {
    return lastIdx * DIST_TABLE_STEP + (distance - tbl[lastIdx]);
  }
  let lo = 0;
  let hi = lastIdx;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    if (tbl[mid] <= distance) lo = mid;
    else hi = mid;
  }
  const span = tbl[hi] - tbl[lo];
  const frac = span > 0 ? (distance - tbl[lo]) / span : 0;
  return (lo + frac) * DIST_TABLE_STEP;
}

export function quantizeDistance(meters: number): number {
  return Math.round(meters * 2) / 2;
}

// --------------------------------- Helpers ---------------------------------

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function nextRand(state: BigHillState): number {
  if (!state.seeded) return Math.random();
  state.rng = (state.rng * 1664525 + 1013904223) >>> 0;
  return (state.rng >>> 8) / 16777216;
}

function createWindParams(state: BigHillState): WindParams {
  const baseWind = -3.2 + nextRand(state) * 6.4;
  const gustAmp = 0.3 + nextRand(state) * 0.8;
  const phase1 = nextRand(state) * Math.PI * 2;
  const phase2 = nextRand(state) * Math.PI * 2;
  return { baseWind, gustAmp, phase1, phase2 };
}

/**
 * Current instantaneous wind speed in m/s (+ headwind, - tailwind).
 */
export function currentWind(state: BigHillState): number {
  const w = state.wind;
  const t = state.time;
  return (
    w.baseWind +
    w.gustAmp * (0.65 * Math.sin(t * 1.35 + w.phase1) + 0.35 * Math.sin(t * 2.85 + w.phase2))
  );
}

function defaultRecords(): HillRecordsMap {
  return {
    k90: { distance: HILLS.k90.initRecord, holder: HILLS.k90.initHolder, isPlayer: false },
    k120: { distance: HILLS.k120.initRecord, holder: HILLS.k120.initHolder, isPlayer: false },
    k185: { distance: HILLS.k185.initRecord, holder: HILLS.k185.initHolder, isPlayer: false },
  };
}

function mergeRecords(partial?: Partial<HillRecordsMap>): HillRecordsMap {
  const base = defaultRecords();
  if (!partial) return base;
  for (const id of HILL_IDS) {
    const rec = partial[id];
    if (rec && Number.isFinite(rec.distance) && rec.distance > 0 && typeof rec.holder === 'string') {
      base[id] = { distance: rec.distance, holder: rec.holder, isPlayer: Boolean(rec.isPlayer) };
    }
  }
  return base;
}

function createCompetitors(): Competitor[] {
  const list: Competitor[] = [
    { id: 'player', name: 'You', isPlayer: true, skill: 1, round1: null, round2: null, totalPoints: 0, rank: 1 },
  ];
  for (let i = 0; i < OPPONENTS.length; i++) {
    const o = OPPONENTS[i];
    list.push({
      id: `opp_${i}`,
      name: o.name,
      isPlayer: false,
      skill: o.skill,
      round1: null,
      round2: null,
      totalPoints: 0,
      rank: i + 2,
    });
  }
  return list;
}

const SCRATCH_MARKS: number[] = [0, 0, 0, 0, 0];

/**
 * Compute 5 judge marks (0..20 in 0.5 steps) and sum of middle 3 after dropping high & low.
 */
export function scoreJudges(
  wobble: number,
  distance: number,
  kPoint: number,
  landing: LandingResult,
  randFn: () => number,
): { marks: [number, number, number, number, number]; stylePoints: number } {
  const wobbleDed = Math.min(2.5, wobble * 1.15);
  const shortThresh = kPoint * 0.78;
  const shortDed =
    distance < shortThresh ? 1.5 * clamp((shortThresh - distance) / (kPoint * 0.25), 0, 1) : 0;
  const landingDed = landing === 'telemark' ? 0 : landing === 'twofoot' ? 2.5 : 7.5;
  const rawBase = 19.5 - wobbleDed - shortDed - landingDed;
  const minFloor = landing === 'fall' ? 4.0 : 0;

  const marks: [number, number, number, number, number] = [0, 0, 0, 0, 0];
  for (let i = 0; i < 5; i++) {
    const r = randFn();
    const jitter = r < 0.333 ? -0.5 : r > 0.666 ? 0.5 : 0;
    const m = clamp(quantizeDistance(rawBase + jitter), minFloor, 20);
    marks[i] = m;
    SCRATCH_MARKS[i] = m;
  }

  // Insertion sort on 5-element scratch array (zero allocation)
  for (let i = 1; i < 5; i++) {
    const key = SCRATCH_MARKS[i];
    let j = i - 1;
    while (j >= 0 && SCRATCH_MARKS[j] > key) {
      SCRATCH_MARKS[j + 1] = SCRATCH_MARKS[j];
      j--;
    }
    SCRATCH_MARKS[j + 1] = key;
  }

  const stylePoints = round1(SCRATCH_MARKS[1] + SCRATCH_MARKS[2] + SCRATCH_MARKS[3]);
  return { marks, stylePoints };
}

function computeDistancePoints(hill: HillConfig, distance: number): number {
  return Math.max(0, round1(hill.basePts + (distance - hill.kPoint) * hill.ptsPerM));
}

function simulateOpponentJump(state: BigHillState, hill: HillConfig, skill: number): JumpResult {
  const span = hill.hs - hill.kPoint;
  const noise = nextRand(state) + nextRand(state) - 1; // [-1, 1] triangular
  const wind = -2.0 + nextRand(state) * 4.0;
  const target = hill.kPoint + (skill - 0.78) * span * 2.8 + noise * span * 0.7 + wind * span * 0.22;
  const rawDistance = clamp(target, hill.kPoint * 0.62, hill.initRecord - 0.5);
  const distance = quantizeDistance(rawDistance);

  const fallProb = 0.02 + (1 - skill) * 0.05;
  const rLand = nextRand(state);
  const landing: LandingResult =
    rLand < fallProb ? 'fall' : rLand < fallProb + 0.14 * (1.2 - skill) ? 'twofoot' : 'telemark';

  const wobble = (1 - skill) * 1.4 + nextRand(state) * 0.6;
  const { marks, stylePoints } = scoreJudges(wobble, distance, hill.kPoint, landing, () =>
    nextRand(state),
  );
  const distancePoints = computeDistancePoints(hill, distance);
  const totalPoints = round1(distancePoints + stylePoints);

  return {
    distance,
    rawDistance,
    distancePoints,
    judgeMarks: marks,
    stylePoints,
    totalPoints,
    landing,
    takeoffQuality: clamp(skill + (nextRand(state) - 0.5) * 0.16, 0.4, 1),
    takeoffTiming: skill > 0.82 ? 'perfect' : 'good',
    flightTime: round1(3.2 + (distance / 185) * 2.6),
    impactSpeed: landing === 'fall' ? 10.2 : 6.5,
    windAvg: round1(wind),
    isNewRecord: false,
  };
}

function updateStandings(state: BigHillState): void {
  for (let i = 0; i < state.competitors.length; i++) {
    const c = state.competitors[i];
    const p1 = c.round1 ? c.round1.totalPoints : 0;
    const p2 = c.round2 ? c.round2.totalPoints : 0;
    c.totalPoints = round1(p1 + p2);
  }
  state.competitors.sort((a, b) => {
    if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
    if (a.isPlayer !== b.isPlayer) return a.isPlayer ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  for (let i = 0; i < state.competitors.length; i++) {
    state.competitors[i].rank = i + 1;
  }
}

function playerRank(state: BigHillState): number {
  for (let i = 0; i < state.competitors.length; i++) {
    if (state.competitors[i].isPlayer) return state.competitors[i].rank;
  }
  return 1;
}

function resetJumpFields(state: BigHillState): void {
  const hill = HILLS[state.hillId];
  const startX = -hill.inrunLen;
  state.phase = 'gate';
  state.inrunT = 0;
  state.flightT = 0;
  state.outrunT = 0;
  state.landingX = 0;
  state.x = startX;
  state.y = hillY(hill, startX);
  state.vx = 0;
  state.vy = 0;
  state.speed = 4.0;
  state.bodyAngle = -0.18;
  state.leanInput = 0;
  state.wobble = 0;
  state.takeoffTriggered = false;
  state.takeoffQuality = 0.2;
  state.takeoffTiming = 'late';
  state.landingState = 'none';
  state.landingPrepT = 0;
  state.landingResult = 'telemark';
  state.impactSpeed = 0;
  state.wind = createWindParams(state);
  state.windSum = 0;
  state.windSamples = 0;
}

// ------------------------------- Public API --------------------------------

export function createCompetition(
  hillId: HillId = 'k90',
  seed?: number,
  records?: Partial<HillRecordsMap>,
): BigHillState {
  const seeded = seed !== undefined;
  const normSeed = (seed ?? 0) >>> 0;
  const state: BigHillState = {
    hillId,
    phase: 'gate',
    round: 1,
    competitionOver: false,
    time: 0,
    inrunT: 0,
    flightT: 0,
    outrunT: 0,
    landingX: 0,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    speed: 4.0,
    bodyAngle: -0.18,
    leanInput: 0,
    wobble: 0,
    takeoffTriggered: false,
    takeoffQuality: 0.2,
    takeoffTiming: 'late',
    landingState: 'none',
    landingPrepT: 0,
    landingResult: 'telemark',
    impactSpeed: 0,
    wind: { baseWind: 0, gustAmp: 0.5, phase1: 0, phase2: 0 },
    windSum: 0,
    windSamples: 0,
    lastJump: null,
    competitors: createCompetitors(),
    records: mergeRecords(records),
    seed: normSeed,
    rng: normSeed,
    seeded,
  };
  resetJumpFields(state);
  return state;
}

export function selectHill(state: BigHillState, hillId: HillId): void {
  state.hillId = hillId;
  restartCompetition(state);
}

export function restartCompetition(state: BigHillState, seed?: number): void {
  const useSeed = seed !== undefined ? seed : state.seeded ? state.seed : undefined;
  const preservedRecords = state.records;
  const fresh = createCompetition(state.hillId, useSeed, preservedRecords);
  Object.assign(state, fresh);
}

export function setLean(state: BigHillState, value: number): void {
  if (!Number.isFinite(value)) return;
  state.leanInput = clamp(value, -1, 1);
}

function launchToFlight(state: BigHillState, hill: HillConfig, events: BigHillEvent[]): void {
  const slope = hillSlope(hill, Math.min(0, state.x));
  const tableAngle = Math.atan(slope);
  const q = state.takeoffQuality;
  const pop = 0.4 + 2.6 * q;

  state.phase = 'flight';
  state.flightT = 0;
  state.vx = state.speed * Math.cos(tableAngle) * (0.94 + 0.06 * q);
  state.vy = state.speed * Math.sin(tableAngle) - pop;
  state.bodyAngle = -0.18 + (1 - q) * 0.14;
  state.landingState = 'none';
  state.landingPrepT = 0;
  state.wobble = 0;

  events.push({
    type: 'takeoff',
    quality: q,
    timing: state.takeoffTiming,
    x: state.x,
    y: state.y,
  });
}

export function pressAction(state: BigHillState, events: BigHillEvent[]): boolean {
  const hill = HILLS[state.hillId];

  if (state.phase === 'gate') {
    state.phase = 'inrun';
    state.inrunT = 0;
    state.speed = 4.0;
    state.x = -hill.inrunLen;
    state.y = hillY(hill, state.x);
    events.push({ type: 'gate_drop' });
    return true;
  }

  if (state.phase === 'inrun') {
    if (state.takeoffTriggered || state.x < -14 || state.x > 1.0) return false;
    state.takeoffTriggered = true;

    if (state.x < -6) {
      state.takeoffQuality = clamp(0.35 - (-6 - state.x) * 0.025, 0.15, 0.35);
      state.takeoffTiming = 'early';
      return true;
    }

    const q = clamp(1 - Math.abs(state.x - -0.8) / 5.5, 0.15, 1.0);
    state.takeoffQuality = q;
    state.takeoffTiming = q >= 0.85 ? 'perfect' : state.x < -2.4 ? 'early' : 'good';

    if (state.x >= -4.5) {
      launchToFlight(state, hill, events);
    }
    return true;
  }

  if (state.phase === 'flight') {
    if (state.flightT > 0.45 && state.landingState === 'none') {
      state.landingState = 'telemark';
      state.landingPrepT = 0;
      events.push({ type: 'telemark_prep' });
      return true;
    }
    return false;
  }

  return false;
}

export function nextRound(state: BigHillState, events: BigHillEvent[]): boolean {
  if (state.phase === 'result') {
    state.phase = 'standings';
    if (state.round === 2) {
      state.competitionOver = true;
    }
    events.push({ type: 'standings', round: state.round, rank: playerRank(state) });
    return true;
  }
  if (state.phase === 'standings' && state.round === 1) {
    state.round = 2;
    resetJumpFields(state);
    events.push({ type: 'round_start', round: 2 });
    return true;
  }
  return false;
}

export function standingsFor(state: BigHillState): Competitor[] {
  return state.competitors;
}

function finalizeJumpResult(state: BigHillState, events: BigHillEvent[]): void {
  const hill = HILLS[state.hillId];
  const rawDistance = distanceAtX(hill, state.landingX);
  const distance = quantizeDistance(rawDistance);
  const distancePoints = computeDistancePoints(hill, distance);
  const { marks, stylePoints } = scoreJudges(
    state.wobble,
    distance,
    hill.kPoint,
    state.landingResult,
    () => nextRand(state),
  );
  const totalPoints = round1(distancePoints + stylePoints);
  const windAvg = state.windSamples > 0 ? round1(state.windSum / state.windSamples) : round1(currentWind(state));

  let isNewRecord = false;
  const rec = state.records[state.hillId];
  if (state.landingResult !== 'fall' && distance > rec.distance) {
    rec.distance = distance;
    rec.holder = 'You';
    rec.isPlayer = true;
    isNewRecord = true;
  }

  const jump: JumpResult = {
    distance,
    rawDistance,
    distancePoints,
    judgeMarks: marks,
    stylePoints,
    totalPoints,
    landing: state.landingResult,
    takeoffQuality: state.takeoffQuality,
    takeoffTiming: state.takeoffTiming,
    flightTime: round1(state.flightT),
    impactSpeed: round1(state.impactSpeed),
    windAvg,
    isNewRecord,
  };
  state.lastJump = jump;

  // Store player jump and simulate opponents for this round
  for (let i = 0; i < state.competitors.length; i++) {
    const c = state.competitors[i];
    if (c.isPlayer) {
      if (state.round === 1) c.round1 = jump;
      else c.round2 = jump;
    } else {
      const oppJump = simulateOpponentJump(state, hill, c.skill);
      if (state.round === 1) c.round1 = oppJump;
      else c.round2 = oppJump;
    }
  }

  updateStandings(state);
  state.phase = 'result';
  events.push({ type: 'result', jump, round: state.round, rank: playerRank(state) });
  if (isNewRecord) {
    events.push({ type: 'record', hillId: state.hillId, distance });
  }
}

function stepSub(state: BigHillState, h: number, events: BigHillEvent[]): void {
  state.time += h;
  const hill = HILLS[state.hillId];

  if (state.phase === 'gate' || state.phase === 'result' || state.phase === 'standings') {
    return;
  }

  if (state.phase === 'inrun') {
    state.inrunT += h;
    const slope = state.x >= INRUN_BLEND_END ? INRUN_TABLE_SLOPE : hillSlope(hill, state.x);
    const theta = Math.atan(slope);
    const tBlend =
      state.x >= INRUN_BLEND_END
        ? 1
        : state.x > INRUN_BLEND_START
          ? (state.x - INRUN_BLEND_START) / INRUN_BLEND_LEN
          : 0;
    const smooth = 3 * tBlend * tBlend - 2 * tBlend * tBlend * tBlend;
    const dragScale = 1.0 - 0.76 * smooth;
    const accel =
      GRAVITY * Math.sin(theta) -
      0.015 * GRAVITY * Math.cos(theta) -
      hill.inrunDrag * dragScale * state.speed * state.speed;
    state.speed = Math.max(2.0, state.speed + accel * h);
    state.x += state.speed * Math.cos(theta) * h;
    state.y =
      state.x >= INRUN_BLEND_END ? state.x * INRUN_TABLE_SLOPE : hillY(hill, state.x);

    if (state.takeoffTriggered && state.x >= -4.0) {
      launchToFlight(state, hill, events);
      return;
    }

    if (!state.takeoffTriggered && state.x >= 0.4) {
      state.takeoffTriggered = true;
      state.takeoffQuality = 0.2;
      state.takeoffTiming = 'late';
      launchToFlight(state, hill, events);
    }
    return;
  }

  if (state.phase === 'flight') {
    state.flightT += h;
    const wind = currentWind(state);
    state.windSum += wind;
    state.windSamples += 1;

    const vrx = Math.max(4.0, state.vx + wind * 0.35);
    const vry = state.vy;
    const vr = Math.hypot(vrx, vry);
    const gamma = Math.atan2(vry, vrx);

    const preAlpha = gamma - state.bodyAngle;
    const stallTorque = preAlpha > 0.75 ? -0.1 : preAlpha < 0.25 ? 0.1 : 0;
    const aeroTorque = -wind * 0.065 + stallTorque;
    state.bodyAngle = clamp(state.bodyAngle + (state.leanInput * 1.95 + aeroTorque) * h, -0.85, 0.65);

    const alpha = gamma - state.bodyAngle;
    const alphaDiff = (alpha - ALPHA_OPT) / 0.34;
    let cL = 0.64 * Math.exp(-(alphaDiff * alphaDiff));
    if (alpha > 1.15) cL -= 0.25;
    if (alpha < 0) cL -= 0.35 * Math.min(1, -alpha / 0.3);

    const cD = 0.22 + 0.55 * Math.pow(Math.max(0, alpha - 0.15), 2);

    let liftScale = 1.0 + clamp(wind * 0.065, -0.20, 0.20);
    if (state.landingState === 'telemark') {
      state.landingPrepT += h;
      liftScale *= 0.65;
    }

    const vr2 = vr * vr;
    const aLift = hill.aeroScale * cL * vr2 * liftScale;
    const aDrag = hill.aeroScale * cD * vr2;

    const ux = vrx / vr;
    const uy = vry / vr;
    // Perpendicular upward-forward unit normal in +y-down coordinates is (uy, -ux)
    const ax = aLift * uy - aDrag * ux;
    const ay = GRAVITY - aLift * ux - aDrag * uy;

    state.vx += ax * h;
    state.vy += ay * h;
    state.x += state.vx * h;
    state.y += state.vy * h;
    state.speed = Math.hypot(state.vx, state.vy);

    state.wobble +=
      Math.abs(state.leanInput) * h * 0.4 + Math.max(0, Math.abs(alpha - ALPHA_OPT) - 0.35) * h * 1.2;

    if (state.x > 0) {
      const groundY = hillY(hill, state.x);
      if (state.y >= groundY) {
        state.y = groundY;
        const slope = hillSlope(hill, state.x);
        const slopeAngle = Math.atan(slope);
        const vImpact = Math.abs(
          state.vy * Math.cos(slopeAngle) - state.vx * Math.sin(slopeAngle),
        );
        state.impactSpeed = vImpact;

        const telemarkWindow =
          state.landingState === 'telemark' &&
          state.landingPrepT >= 0.06 &&
          state.landingPrepT <= 0.72;

        const fall =
          state.landingState === 'none' ||
          vImpact > 10.4 ||
          state.bodyAngle < -0.72 ||
          state.bodyAngle > 0.52;

        let landing: LandingResult;
        if (fall) landing = 'fall';
        else if (telemarkWindow && vImpact <= 8.6) landing = 'telemark';
        else landing = 'twofoot';

        state.landingResult = landing;
        state.landingX = state.x;
        state.phase = 'outrun';
        state.outrunT = 0;
        state.speed = Math.max(8, state.speed * (fall ? 0.45 : 0.82));

        const dist = quantizeDistance(distanceAtX(hill, state.x));
        events.push({
          type: 'land',
          landing,
          distance: dist,
          x: state.x,
          y: state.y,
          impactSpeed: vImpact,
        });
      }
    }
    return;
  }

  if (state.phase === 'outrun') {
    state.outrunT += h;
    const slope = hillSlope(hill, state.x);
    const slopeAngle = Math.atan(slope);
    const decel = state.landingResult === 'fall' ? 16 : 11;
    state.speed = Math.max(0, state.speed - decel * h);
    state.x += state.speed * Math.cos(slopeAngle) * h;
    state.y = hillY(hill, state.x);

    if (state.outrunT >= OUTRUN_DURATION) {
      finalizeJumpResult(state, events);
    }
  }
}

export function step(state: BigHillState, dt: number, events: BigHillEvent[]): void {
  if (!Number.isFinite(dt) || dt <= 0) return;
  const clamped = Math.min(dt, MAX_DT);
  const steps = Math.max(1, Math.ceil(clamped / SUB_DT));
  const h = clamped / steps;
  for (let i = 0; i < steps; i++) {
    stepSub(state, h, events);
  }
}
