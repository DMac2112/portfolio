// CURVES — pure TypeScript trail-survival arcade engine for DominikOS.
// ZERO DOM, ZERO React, ZERO window/document/performance references.
// Deterministic 60 Hz fixed-step simulation with flat typed-array collision grids,
// preallocated stamp ring buffer (zero per-frame heap allocations in step()),
// 6 toggleable pickups, and 7-raycast multi-strength bots.

// ------------------------------- constants --------------------------------

export const ARENA_W = 640;
export const ARENA_H = 480;
export const GRID_LEN = ARENA_W * ARENA_H;

export const SUB_DT = 1 / 60;
export const MAX_DT = 0.05;
export const MAX_SUBSTEPS = 4;

export const COUNTDOWN_SECONDS = 1.1;
// The first round of a match leaves time to read who you are and how to steer.
export const FIRST_COUNTDOWN_SECONDS = 2.6;
export const ROUND_OVER_SECONDS = 1.5;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;

export const BASE_SPEED = 108; // px/s
export const FAST_SPEED_MULT = 1.55;
export const SLOW_SPEED_MULT = 0.62;

export const BASE_TURN_RATE = 3.2; // rad/s
export const FAST_TURN_MULT = 1.24;
export const SLOW_TURN_MULT = 0.85;

export const BASE_RADIUS = 3.0;
export const THIN_RADIUS = 1.8;
export const THICK_RADIUS = 6.0;
export const BASE_SELF_GRACE_TICKS = 16;

export const SPAWN_WALL_MARGIN = 110; // >= 105 px from every wall
export const SPAWN_MIN_DIST = 95; // >= 90 px between any two players

export const GAP_INTERVAL_MIN = 2.3;
export const GAP_INTERVAL_MAX = 4.1;
export const GAP_DURATION = 0.26;

export const PICKUP_RADIUS = 13;
export const MAX_PICKUPS = 4;
export const PICKUP_SPAWN_MIN = 3.2;
export const PICKUP_SPAWN_MAX = 5.5;
export const PICKUP_LIFETIME = 16.0;
export const PICKUP_MARGIN = 52;

export const PICKUP_DURATIONS: Readonly<Record<PickupKind, number>> = {
  thin: 6.0,
  thick: 5.0,
  fast: 4.5,
  slow: 4.5,
  erase: 0,
  through: 6.0,
};

export const PICKUP_KINDS: readonly PickupKind[] = [
  'thin',
  'thick',
  'fast',
  'slow',
  'erase',
  'through',
];

export const BOT_RAY_ANGLES_DEG: readonly number[] = [-70, -42, -18, 0, 18, 42, 70];
const DEG_TO_RAD = Math.PI / 180;
const BOT_RAY_ANGLES_RAD: readonly number[] = BOT_RAY_ANGLES_DEG.map((d) => d * DEG_TO_RAD);

export const BOT_RANGES: Readonly<Record<BotStrength, number>> = {
  easy: 76,
  medium: 130,
  hard: 195,
};

export const BOT_MISTAKE_PROB: Readonly<Record<BotStrength, number>> = {
  easy: 0.12,
  medium: 0.04,
  hard: 0.008,
};

export const MAX_STAMPS = 512;

export interface PlayerColorSpec {
  readonly name: string;
  readonly hex: string;
  readonly light: string;
}

export const PLAYER_PALETTE: readonly PlayerColorSpec[] = [
  { name: 'Crimson', hex: '#e63946', light: '#ff7582' },
  { name: 'Azure', hex: '#2b82f6', light: '#7db4ff' },
  { name: 'Emerald', hex: '#16a34a', light: '#5ee38d' },
  { name: 'Amber', hex: '#f59e0b', light: '#fcd34d' },
  { name: 'Violet', hex: '#9333ea', light: '#c084fc' },
  { name: 'Cyan', hex: '#0891b2', light: '#67e8f9' },
];

// --------------------------------- types ----------------------------------

export type Phase = 'countdown' | 'playing' | 'round_over' | 'match_over';
export type BotStrength = 'easy' | 'medium' | 'hard';
export type PlayerKind = 'human' | 'bot';
export type TurnInput = -1 | 0 | 1;
export type PickupKind = 'thin' | 'thick' | 'fast' | 'slow' | 'erase' | 'through';

export interface PlayerSlotConfig {
  name: string;
  colorIndex: number;
  kind: PlayerKind;
  botStrength?: BotStrength;
}

export interface MatchConfig {
  players: PlayerSlotConfig[];
  pickupsEnabled: boolean;
  targetScore?: number;
}

export interface PlayerState {
  id: number; // 1..6 (grid occupancy value)
  index: number; // 0..n-1
  name: string;
  colorIndex: number;
  kind: PlayerKind;
  botStrength: BotStrength;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  angle: number;
  alive: boolean;
  score: number;
  kills: number;
  deaths: number;
  turn: TurnInput;
  gapTimer: number;
  gapRemaining: number;
  thinTimer: number;
  thickTimer: number;
  fastTimer: number;
  slowTimer: number;
  throughTimer: number;
  radius: number;
  speed: number;
  turnRate: number;
  survivalTime: number;
  totalSurvivalTime: number;
  botThinkTimer: number;
  botCommitTimer: number;
  botCommitTurn: TurnInput;
  botWanderSign: -1 | 1;
  botWanderTimer: number;
}

export interface Pickup {
  id: number;
  kind: PickupKind;
  x: number;
  y: number;
  ttl: number;
  active: boolean;
}

export interface TrailStamp {
  playerId: number;
  colorIndex: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  radius: number;
}

export type CurvesEvent =
  | { type: 'round_start'; round: number }
  | { type: 'go'; round: number }
  | { type: 'gap_start'; playerId: number; x: number; y: number }
  | { type: 'gap_end'; playerId: number; x: number; y: number }
  | { type: 'pickup_spawn'; pickupId: number; kind: PickupKind; x: number; y: number }
  | { type: 'pickup_collect'; playerId: number; kind: PickupKind; x: number; y: number }
  | { type: 'erase'; playerId: number; x: number; y: number }
  | { type: 'kill'; playerId: number; killerId: number; cause: 'wall' | 'trail' | 'self'; x: number; y: number }
  | { type: 'round_over'; round: number; winnerId: number }
  | { type: 'match_over'; round: number; winnerId: number; topScore: number };

export interface CurvesState {
  phase: Phase;
  round: number;
  targetScore: number;
  pickupsEnabled: boolean;
  phaseTimer: number;
  roundTime: number;
  playTime: number;
  roundTick: number;
  accumulator: number;
  players: PlayerState[];
  aliveCount: number;
  roundWinnerId: number;
  matchWinnerId: number;
  grid: Uint8Array;
  ageGrid: Uint16Array;
  pickups: Pickup[];
  nextPickupId: number;
  pickupSpawnTimer: number;
  eraseCount: number;
  stamps: TrailStamp[];
  stampRead: number;
  stampCount: number;
  seed: number;
  rng: number;
  seeded: boolean;
}

// --------------------------- module scratch buffers ------------------------
// Single-threaded synchronous sim; reusing scratch buffers avoids GC churn in step().

const SCRATCH_RAYS = new Float32Array(BOT_RAY_ANGLES_RAD.length);
const SCRATCH_DIED = new Uint8Array(MAX_PLAYERS);
const SCRATCH_CAUSE = new Uint8Array(MAX_PLAYERS); // 0=wall, 1=trail, 2=self
const SCRATCH_KILLER = new Uint8Array(MAX_PLAYERS);

interface BotProfile {
  readonly range: number;
  readonly mistakeProb: number;
  readonly thinkInterval: number;
  readonly commitMin: number;
  readonly commitMax: number;
  readonly emergencyDist: number;
  readonly lateralCheck: boolean;
  readonly pickupWeight: number;
  readonly headAvoidDist: number;
}

const BOT_PROFILES: Readonly<Record<BotStrength, BotProfile>> = {
  easy: {
    range: BOT_RANGES.easy,
    mistakeProb: BOT_MISTAKE_PROB.easy,
    thinkInterval: 0.22,
    commitMin: 0.20,
    commitMax: 0.38,
    emergencyDist: 28,
    lateralCheck: false,
    pickupWeight: 0.12,
    headAvoidDist: 50,
  },
  medium: {
    range: BOT_RANGES.medium,
    mistakeProb: BOT_MISTAKE_PROB.medium,
    thinkInterval: 0.10,
    commitMin: 0.12,
    commitMax: 0.24,
    emergencyDist: 42,
    lateralCheck: true,
    pickupWeight: 0.28,
    headAvoidDist: 82,
  },
  hard: {
    range: BOT_RANGES.hard,
    mistakeProb: BOT_MISTAKE_PROB.hard,
    thinkInterval: 0.05,
    commitMin: 0.08,
    commitMax: 0.18,
    emergencyDist: 56,
    lateralCheck: true,
    pickupWeight: 0.42,
    headAvoidDist: 112,
  },
};

// -------------------------------- helpers ---------------------------------

function randUnit(s: CurvesState): number {
  if (!s.seeded) return Math.random();
  s.rng = (s.rng * 1664525 + 1013904223) >>> 0;
  return (s.rng >>> 16) / 65536;
}

function randRange(s: CurvesState, lo: number, hi: number): number {
  return lo + randUnit(s) * (hi - lo);
}

function randInt(s: CurvesState, bound: number): number {
  if (bound <= 0) return 0;
  return Math.floor(randUnit(s) * bound);
}

function wrapCoord(v: number, size: number): number {
  const m = v % size;
  return m < 0 ? m + size : m;
}

function wrapAngleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Target match score: max(10, 10 * (n - 1)). */
export function computeTargetScore(playerCount: number): number {
  return Math.max(10, 10 * (playerCount - 1));
}

/** Self-collision grace window in ticks, scaled proportionally for thick/slow states. */
export function selfGraceTicks(player: PlayerState): number {
  const radiusScale = player.radius / BASE_RADIUS;
  const speedScale = BASE_SPEED / Math.max(40, player.speed);
  const scale = radiusScale > 1 ? radiusScale * Math.max(1, speedScale) : Math.max(1, speedScale);
  return Math.ceil(BASE_SELF_GRACE_TICKS * scale);
}

function recomputePlayerKinematics(p: PlayerState): void {
  if (p.thinTimer > 0 && p.thickTimer <= 0) {
    p.radius = THIN_RADIUS;
  } else if (p.thickTimer > 0) {
    p.radius = THICK_RADIUS;
  } else {
    p.radius = BASE_RADIUS;
  }

  if (p.fastTimer > 0 && p.slowTimer <= 0) {
    p.speed = BASE_SPEED * FAST_SPEED_MULT;
    p.turnRate = BASE_TURN_RATE * FAST_TURN_MULT;
  } else if (p.slowTimer > 0) {
    p.speed = BASE_SPEED * SLOW_SPEED_MULT;
    p.turnRate = BASE_TURN_RATE * SLOW_TURN_MULT;
  } else {
    p.speed = BASE_SPEED;
    p.turnRate = BASE_TURN_RATE;
  }
}

function pushStamp(
  s: CurvesState,
  playerId: number,
  colorIndex: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  radius: number,
): void {
  if (s.stampCount === MAX_STAMPS) {
    s.stampRead = (s.stampRead + 1) % MAX_STAMPS;
    s.stampCount -= 1;
  }
  const idx = (s.stampRead + s.stampCount) % MAX_STAMPS;
  const slot = s.stamps[idx];
  slot.playerId = playerId;
  slot.colorIndex = colorIndex;
  slot.x1 = x1;
  slot.y1 = y1;
  slot.x2 = x2;
  slot.y2 = y2;
  slot.radius = radius;
  s.stampCount += 1;
}

/** Clear all pending trail stamps (call after draining them onto the UI offscreen layer). */
export function clearStamps(state: CurvesState): void {
  state.stampRead = 0;
  state.stampCount = 0;
}

/** Read a pending stamp at offset 0..stampCount-1 without allocating. */
export function getStampAt(state: CurvesState, offset: number): TrailStamp {
  return state.stamps[(state.stampRead + offset) % MAX_STAMPS];
}

// --------------------------- spawning & round setup -----------------------

function placePlayersSafely(s: CurvesState): void {
  const n = s.players.length;
  const minX = SPAWN_WALL_MARGIN;
  const maxX = ARENA_W - SPAWN_WALL_MARGIN;
  const minY = SPAWN_WALL_MARGIN;
  const maxY = ARENA_H - SPAWN_WALL_MARGIN;
  const cx = ARENA_W * 0.5;
  const cy = ARENA_H * 0.5;

  for (let i = 0; i < n; i++) {
    const p = s.players[i];
    let bestX = cx;
    let bestY = cy;
    let bestMinDist = -1;

    // Best-candidate sampling guarantees wide spacing and >= SPAWN_WALL_MARGIN from walls
    for (let attempt = 0; attempt < 24; attempt++) {
      const candX = randRange(s, minX, maxX);
      const candY = randRange(s, minY, maxY);
      let minDist = 1e9;
      for (let j = 0; j < i; j++) {
        const other = s.players[j];
        const dx = candX - other.x;
        const dy = candY - other.y;
        const d = Math.hypot(dx, dy);
        if (d < minDist) minDist = d;
      }
      if (minDist >= SPAWN_MIN_DIST && minDist > bestMinDist) {
        bestMinDist = minDist;
        bestX = candX;
        bestY = candY;
      }
    }

    // Deterministic ellipse fallback if random attempts could not satisfy SPAWN_MIN_DIST
    if (bestMinDist < SPAWN_MIN_DIST) {
      const rx = (maxX - minX) * 0.45;
      const ry = (maxY - minY) * 0.45;
      const baseAngle = (i / n) * Math.PI * 2 + randRange(s, -0.1, 0.1);
      bestX = cx + Math.cos(baseAngle) * rx;
      bestY = cy + Math.sin(baseAngle) * ry;
    }

    const inward = Math.atan2(cy - bestY, cx - bestX);
    const angle = inward + randRange(s, -0.35, 0.35);

    p.x = bestX;
    p.y = bestY;
    p.prevX = bestX;
    p.prevY = bestY;
    p.angle = angle;
    p.alive = true;
    p.turn = 0;
    p.gapTimer = randRange(s, GAP_INTERVAL_MIN, GAP_INTERVAL_MAX);
    p.gapRemaining = 0;
    p.thinTimer = 0;
    p.thickTimer = 0;
    p.fastTimer = 0;
    p.slowTimer = 0;
    p.throughTimer = 0;
    p.survivalTime = 0;
    p.botThinkTimer = 0;
    p.botCommitTimer = 0;
    p.botCommitTurn = 0;
    p.botWanderSign = randUnit(s) < 0.5 ? -1 : 1;
    p.botWanderTimer = randRange(s, 0.5, 1.4);
    recomputePlayerKinematics(p);
  }
}

function resetPickups(s: CurvesState): void {
  for (let i = 0; i < s.pickups.length; i++) {
    s.pickups[i].active = false;
  }
  s.pickupSpawnTimer = randRange(s, PICKUP_SPAWN_MIN, PICKUP_SPAWN_MAX);
}

/** Start a fresh round (clears grids/pickups, places spawns, enters 1.1s countdown). */
export function startNextRound(state: CurvesState, events?: CurvesEvent[]): void {
  state.grid.fill(0);
  state.ageGrid.fill(0);
  clearStamps(state);
  resetPickups(state);

  state.phase = 'countdown';
  state.phaseTimer = state.round === 1 ? FIRST_COUNTDOWN_SECONDS : COUNTDOWN_SECONDS;
  state.roundTime = 0;
  state.playTime = 0;
  state.roundTick = 1;
  state.roundWinnerId = 0;
  state.aliveCount = state.players.length;

  placePlayersSafely(state);

  if (events) {
    events.push({ type: 'round_start', round: state.round });
  }
}

// ------------------------------ public lifecycle --------------------------

/** Create a new CURVES match state. Deterministic when seed is provided. */
export function createGame(config: MatchConfig, seed?: number): CurvesState {
  if (config.players.length < MIN_PLAYERS || config.players.length > MAX_PLAYERS) {
    throw new Error(`Expected ${MIN_PLAYERS}..${MAX_PLAYERS} players`);
  }

  const players: PlayerState[] = [];
  for (let i = 0; i < config.players.length; i++) {
    const slot = config.players[i];
    players.push({
      id: i + 1,
      index: i,
      name: slot.name,
      colorIndex: ((slot.colorIndex % PLAYER_PALETTE.length) + PLAYER_PALETTE.length) % PLAYER_PALETTE.length,
      kind: slot.kind,
      botStrength: slot.botStrength ?? 'medium',
      x: ARENA_W * 0.5,
      y: ARENA_H * 0.5,
      prevX: ARENA_W * 0.5,
      prevY: ARENA_H * 0.5,
      angle: 0,
      alive: true,
      score: 0,
      kills: 0,
      deaths: 0,
      turn: 0,
      gapTimer: 3.0,
      gapRemaining: 0,
      thinTimer: 0,
      thickTimer: 0,
      fastTimer: 0,
      slowTimer: 0,
      throughTimer: 0,
      radius: BASE_RADIUS,
      speed: BASE_SPEED,
      turnRate: BASE_TURN_RATE,
      survivalTime: 0,
      totalSurvivalTime: 0,
      botThinkTimer: 0,
      botCommitTimer: 0,
      botCommitTurn: 0,
      botWanderSign: 1,
      botWanderTimer: 1.0,
    });
  }

  const pickups: Pickup[] = [];
  for (let i = 0; i < MAX_PICKUPS; i++) {
    pickups.push({ id: 0, kind: 'thin', x: 0, y: 0, ttl: 0, active: false });
  }

  const stamps: TrailStamp[] = [];
  for (let i = 0; i < MAX_STAMPS; i++) {
    stamps.push({ playerId: 0, colorIndex: 0, x1: 0, y1: 0, x2: 0, y2: 0, radius: BASE_RADIUS });
  }

  const seeded = seed !== undefined;
  const seedVal = seed ?? 0;

  const state: CurvesState = {
    phase: 'countdown',
    round: 1,
    targetScore: config.targetScore ?? computeTargetScore(players.length),
    pickupsEnabled: config.pickupsEnabled,
    phaseTimer: FIRST_COUNTDOWN_SECONDS,
    roundTime: 0,
    playTime: 0,
    roundTick: 1,
    accumulator: 0,
    players,
    aliveCount: players.length,
    roundWinnerId: 0,
    matchWinnerId: 0,
    grid: new Uint8Array(GRID_LEN),
    ageGrid: new Uint16Array(GRID_LEN),
    pickups,
    nextPickupId: 1,
    pickupSpawnTimer: 4.0,
    eraseCount: 0,
    stamps,
    stampRead: 0,
    stampCount: 0,
    seed: seedVal,
    rng: seedVal >>> 0,
    seeded,
  };

  startNextRound(state);
  return state;
}

/** Reset match scores and start round 1 in-place without reallocating typed arrays. */
export function restartMatch(state: CurvesState, seed?: number): void {
  if (seed !== undefined) {
    state.seed = seed;
    state.rng = seed >>> 0;
    state.seeded = true;
  } else if (state.seeded) {
    state.rng = state.seed >>> 0;
  }

  state.round = 1;
  state.accumulator = 0;
  state.matchWinnerId = 0;
  state.eraseCount = 0;
  state.nextPickupId = 1;

  for (let i = 0; i < state.players.length; i++) {
    const p = state.players[i];
    p.score = 0;
    p.kills = 0;
    p.deaths = 0;
    p.totalSurvivalTime = 0;
  }

  startNextRound(state);
}

/** True when a match has human players and every one of them has crashed this round. */
export function humansOut(state: CurvesState): boolean {
  let humans = false;
  for (let i = 0; i < state.players.length; i++) {
    const p = state.players[i];
    if (p.kind !== 'human') continue;
    if (p.alive) return false;
    humans = true;
  }
  return humans;
}

/** Set steering input for a player (-1 left, 0 straight, +1 right). */
export function setTurn(state: CurvesState, playerIndex: number, turn: TurnInput): void {
  if (playerIndex < 0 || playerIndex >= state.players.length) return;
  state.players[playerIndex].turn = turn;
}

// ------------------------------- pickups ----------------------------------

/** Apply a pickup effect to the collector (and/or opponents) and emit events. */
export function applyPickupEffect(
  state: CurvesState,
  collectorIndex: number,
  kind: PickupKind,
  x: number,
  y: number,
  events: CurvesEvent[],
): void {
  const collector = state.players[collectorIndex];
  events.push({ type: 'pickup_collect', playerId: collector.id, kind, x, y });

  switch (kind) {
    case 'thin':
      collector.thinTimer = PICKUP_DURATIONS.thin;
      collector.thickTimer = 0;
      recomputePlayerKinematics(collector);
      break;
    case 'thick':
      for (let i = 0; i < state.players.length; i++) {
        if (i === collectorIndex) continue;
        const other = state.players[i];
        if (!other.alive) continue;
        other.thickTimer = PICKUP_DURATIONS.thick;
        other.thinTimer = 0;
        recomputePlayerKinematics(other);
      }
      break;
    case 'fast':
      collector.fastTimer = PICKUP_DURATIONS.fast;
      collector.slowTimer = 0;
      recomputePlayerKinematics(collector);
      break;
    case 'slow':
      for (let i = 0; i < state.players.length; i++) {
        if (i === collectorIndex) continue;
        const other = state.players[i];
        if (!other.alive) continue;
        other.slowTimer = PICKUP_DURATIONS.slow;
        other.fastTimer = 0;
        recomputePlayerKinematics(other);
      }
      break;
    case 'erase':
      state.grid.fill(0);
      state.ageGrid.fill(0);
      clearStamps(state);
      state.eraseCount += 1;
      events.push({ type: 'erase', playerId: collector.id, x, y });
      break;
    case 'through':
      collector.throughTimer = PICKUP_DURATIONS.through;
      break;
  }
}

function trySpawnPickup(state: CurvesState, events: CurvesEvent[]): void {
  let slot: Pickup | null = null;
  for (let i = 0; i < state.pickups.length; i++) {
    if (!state.pickups[i].active) {
      slot = state.pickups[i];
      break;
    }
  }
  if (!slot) return;

  for (let attempt = 0; attempt < 16; attempt++) {
    const px = randRange(state, PICKUP_MARGIN, ARENA_W - PICKUP_MARGIN);
    const py = randRange(state, PICKUP_MARGIN, ARENA_H - PICKUP_MARGIN);
    const ix = Math.floor(px);
    const iy = Math.floor(py);
    if (state.grid[iy * ARENA_W + ix] !== 0) continue;

    let tooClose = false;
    for (let i = 0; i < state.players.length; i++) {
      const p = state.players[i];
      if (!p.alive) continue;
      if (Math.hypot(px - p.x, py - p.y) < 42) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    const kind = PICKUP_KINDS[randInt(state, PICKUP_KINDS.length)];
    slot.id = state.nextPickupId++;
    slot.kind = kind;
    slot.x = px;
    slot.y = py;
    slot.ttl = PICKUP_LIFETIME;
    slot.active = true;
    events.push({ type: 'pickup_spawn', pickupId: slot.id, kind, x: px, y: py });
    return;
  }
}

// ------------------------------- bot brain --------------------------------

function isBlockedAt(
  state: CurvesState,
  player: PlayerState,
  x: number,
  y: number,
  r: number,
  hasThrough: boolean,
  grace: number,
): boolean {
  let gx = x;
  let gy = y;
  if (!hasThrough) {
    if (gx < r || gx >= ARENA_W - r || gy < r || gy >= ARENA_H - r) return true;
  } else {
    gx = wrapCoord(gx, ARENA_W);
    gy = wrapCoord(gy, ARENA_H);
  }
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);
  const idx = iy * ARENA_W + ix;
  const owner = state.grid[idx];
  if (owner === 0) return false;
  if (owner === player.id) {
    const age = (state.roundTick - state.ageGrid[idx]) & 0xffff;
    return age >= grace;
  }
  return true;
}

/** Cast one bot sensor ray up to maxDist; returns distance to first obstacle or maxDist. */
export function castBotRay(
  state: CurvesState,
  player: PlayerState,
  angle: number,
  maxDist: number,
  lateralCheck: boolean,
): number {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const hasThrough = player.throughTimer > 0;
  const grace = selfGraceTicks(player) + 2;
  const r = player.radius;
  const startD = r + 3.5;
  const stepD = 3.0;
  const latOff = r * 0.85;
  const perpX = -sin * latOff;
  const perpY = cos * latOff;

  for (let d = startD; d <= maxDist; d += stepD) {
    const rx = player.x + cos * d;
    const ry = player.y + sin * d;

    if (isBlockedAt(state, player, rx, ry, r, hasThrough, grace)) {
      return d;
    }
    if (lateralCheck) {
      if (
        isBlockedAt(state, player, rx + perpX, ry + perpY, r, hasThrough, grace) ||
        isBlockedAt(state, player, rx - perpX, ry - perpY, r, hasThrough, grace)
      ) {
        return d;
      }
    }
  }
  return maxDist;
}

function updateBot(state: CurvesState, p: PlayerState, dt: number): void {
  const prof = BOT_PROFILES[p.botStrength];

  p.botThinkTimer -= dt;
  p.botCommitTimer -= dt;
  p.botWanderTimer -= dt;

  if (p.botWanderTimer <= 0) {
    p.botWanderSign = randUnit(state) < 0.5 ? -1 : 1;
    p.botWanderTimer = randRange(state, 0.5, 1.3);
  }

  // Cast rays at thinkInterval so emergencies override open-space commits promptly
  if (p.botThinkTimer > 0 && p.botCommitTimer > 0) {
    p.turn = p.botCommitTurn;
    return;
  }

  const rayCount = BOT_RAY_ANGLES_RAD.length; // 7
  for (let i = 0; i < rayCount; i++) {
    SCRATCH_RAYS[i] = castBotRay(
      state,
      p,
      p.angle + BOT_RAY_ANGLES_RAD[i],
      prof.range,
      prof.lateralCheck,
    );
  }

  // Account for nearby enemy heads so bots avoid early head-on collisions
  let enemyAvoidTurn: TurnInput = 0;
  let nearestEnemyD = prof.headAvoidDist;
  for (let i = 0; i < state.players.length; i++) {
    const other = state.players[i];
    if (other.id === p.id || !other.alive) continue;
    const dx = other.x - p.x;
    const dy = other.y - p.y;
    const d = Math.hypot(dx, dy);
    if (d < nearestEnemyD) {
      const rel = wrapAngleDiff(Math.atan2(dy, dx), p.angle);
      if (Math.abs(rel) < Math.PI * 0.55) {
        nearestEnemyD = d;
        enemyAvoidTurn = rel >= 0 ? -1 : 1;
      }
    }
  }

  // Forward clearance (rays -18, 0, +18 deg -> indices 2, 3, 4)
  const frontMin = Math.min(SCRATCH_RAYS[2], SCRATCH_RAYS[3], SCRATCH_RAYS[4]);
  const leftScore = SCRATCH_RAYS[0] * 0.7 + SCRATCH_RAYS[1] * 1.1 + SCRATCH_RAYS[2] * 1.2;
  const rightScore = SCRATCH_RAYS[6] * 0.7 + SCRATCH_RAYS[5] * 1.1 + SCRATCH_RAYS[4] * 1.2;
  const centerClear = SCRATCH_RAYS[3];

  // Emergency override when obstacle is close ahead
  if (frontMin < prof.emergencyDist) {
    let steer: TurnInput;
    if (enemyAvoidTurn !== 0 && nearestEnemyD < prof.emergencyDist) {
      steer = enemyAvoidTurn;
    } else if (Math.abs(leftScore - rightScore) < 6) {
      steer = p.botWanderSign;
    } else {
      steer = leftScore > rightScore ? -1 : 1;
    }
    p.botCommitTurn = steer;
    p.turn = steer;
    p.botThinkTimer = prof.thinkInterval;
    p.botCommitTimer = prof.commitMin * 0.75;
    return;
  }

  if (p.botCommitTimer > 0) {
    p.botThinkTimer = prof.thinkInterval;
    p.turn = p.botCommitTurn;
    return;
  }

  p.botThinkTimer = prof.thinkInterval;

  // Seeded mistake roll (only on normal decision ticks)
  if (randUnit(state) < prof.mistakeProb) {
    const r = randInt(state, 3);
    const badTurn: TurnInput = r === 0 ? -1 : r === 1 ? 0 : 1;
    p.botCommitTurn = badTurn;
    p.botCommitTimer = randRange(state, 0.12, 0.22);
    p.turn = badTurn;
    return;
  }

  // Steer proactively away from approaching obstacles or enemy heads
  let chosen: TurnInput = 0;
  if (enemyAvoidTurn !== 0) {
    chosen = enemyAvoidTurn;
  } else if (centerClear < prof.range * 0.78 || frontMin < prof.range * 0.65) {
    if (leftScore > rightScore + 8) {
      chosen = -1;
    } else if (rightScore > leftScore + 8) {
      chosen = 1;
    } else {
      chosen = p.botWanderSign;
    }
  } else if (state.pickupsEnabled && frontMin > prof.range * 0.72) {
    // Gentle pickup attraction when safely in open space
    let bestPickupScore = 0;
    let pickupTurn: TurnInput = 0;
    for (let i = 0; i < state.pickups.length; i++) {
      const pk = state.pickups[i];
      if (!pk.active) continue;
      const dx = pk.x - p.x;
      const dy = pk.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d > prof.range * 1.15 || d < 8) continue;
      const rel = wrapAngleDiff(Math.atan2(dy, dx), p.angle);
      if (Math.abs(rel) > 1.35) continue;
      const score = (1 - d / (prof.range * 1.2)) * prof.pickupWeight;
      if (score > bestPickupScore) {
        bestPickupScore = score;
        pickupTurn = rel > 0.14 ? 1 : rel < -0.14 ? -1 : 0;
      }
    }
    if (pickupTurn !== 0) {
      chosen = pickupTurn;
    } else if (randUnit(state) < 0.22) {
      // Gentle open-space wander so trajectories curve organically
      chosen = p.botWanderSign;
    }
  } else if (randUnit(state) < 0.20) {
    chosen = p.botWanderSign;
  }

  p.botCommitTurn = chosen;
  p.botCommitTimer = randRange(state, prof.commitMin, prof.commitMax);
  p.turn = chosen;
}

// --------------------------- collision & stamping -------------------------

function checkPlayerCollision(
  state: CurvesState,
  p: PlayerState,
  px: number,
  py: number,
  nx: number,
  ny: number,
  hasThrough: boolean,
): 0 | 1 | 2 | 3 {
  // Returns: 0 = clear, 1 = wall, 2 = trail (killer in SCRATCH_KILLER), 3 = self
  const r = p.radius;
  if (!hasThrough) {
    const hitLeft = nx < r && (px >= r || nx <= px);
    const hitRight = nx >= ARENA_W - r && (px < ARENA_W - r || nx >= px);
    const hitTop = ny < r && (py >= r || ny <= py);
    const hitBot = ny >= ARENA_H - r && (py < ARENA_H - r || ny >= py);
    if (hitLeft || hitRight || hitTop || hitBot) {
      return 1;
    }
  }

  const colR = Math.max(1.2, r - 0.35);
  const colRSq = colR * colR;
  const grace = selfGraceTicks(p);
  const dist = Math.hypot(nx - px, ny - py);
  const samples = dist > 1.4 ? 2 : 1;

  let selfHit = false;
  let enemyHitId = 0;

  for (let s = 1; s <= samples; s++) {
    const t = s / samples;
    const cx = px + (nx - px) * t;
    const cy = py + (ny - py) * t;
    const minX = Math.floor(cx - colR);
    const maxX = Math.ceil(cx + colR);
    const minY = Math.floor(cy - colR);
    const maxY = Math.ceil(cy + colR);

    for (let iy = minY; iy <= maxY; iy++) {
      let wy = iy;
      if (hasThrough) {
        wy = wrapCoord(iy, ARENA_H);
      } else if (iy < 0 || iy >= ARENA_H) {
        continue;
      }
      const dy = iy - cy;
      const rowOff = wy * ARENA_W;

      for (let ix = minX; ix <= maxX; ix++) {
        const dx = ix - cx;
        if (dx * dx + dy * dy > colRSq) continue;

        let wx = ix;
        if (hasThrough) {
          wx = wrapCoord(ix, ARENA_W);
        } else if (ix < 0 || ix >= ARENA_W) {
          continue;
        }

        const idx = rowOff + wx;
        const owner = state.grid[idx];
        if (owner === 0) continue;

        if (owner === p.id) {
          const age = (state.roundTick - state.ageGrid[idx]) & 0xffff;
          if (age >= grace) {
            selfHit = true;
          }
        } else {
          enemyHitId = owner;
        }
      }
    }
  }

  if (enemyHitId !== 0) {
    SCRATCH_KILLER[p.index] = enemyHitId;
    return 2;
  }
  if (selfHit) {
    SCRATCH_KILLER[p.index] = p.id;
    return 3;
  }
  return 0;
}

function stampSegment(
  state: CurvesState,
  p: PlayerState,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  hasThrough: boolean,
): void {
  const r = p.radius;
  const rSq = r * r;
  const dist = Math.hypot(x2 - x1, y2 - y1);
  const steps = Math.max(1, Math.ceil(dist));
  const tick16 = state.roundTick & 0xffff;

  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const cx = x1 + (x2 - x1) * t;
    const cy = y1 + (y2 - y1) * t;
    const minX = Math.floor(cx - r);
    const maxX = Math.ceil(cx + r);
    const minY = Math.floor(cy - r);
    const maxY = Math.ceil(cy + r);

    for (let iy = minY; iy <= maxY; iy++) {
      let wy = iy;
      if (hasThrough) {
        wy = wrapCoord(iy, ARENA_H);
      } else if (iy < 0 || iy >= ARENA_H) {
        continue;
      }
      const dy = iy - cy;
      const rowOff = wy * ARENA_W;

      for (let ix = minX; ix <= maxX; ix++) {
        const dx = ix - cx;
        if (dx * dx + dy * dy > rSq) continue;

        let wx = ix;
        if (hasThrough) {
          wx = wrapCoord(ix, ARENA_W);
        } else if (ix < 0 || ix >= ARENA_W) {
          continue;
        }

        const idx = rowOff + wx;
        if (state.grid[idx] !== p.id) {
          state.grid[idx] = p.id;
          state.ageGrid[idx] = tick16;
        }
      }
    }
  }
}

// ------------------------------ substep sim -------------------------------

function stepSub(state: CurvesState, dt: number, events: CurvesEvent[]): void {
  if (state.phase === 'match_over') return;

  state.roundTime += dt;

  if (state.phase === 'countdown') {
    state.phaseTimer -= dt;
    if (state.phaseTimer <= 0) {
      state.phase = 'playing';
      state.phaseTimer = 0;
      events.push({ type: 'go', round: state.round });
    }
    return;
  }

  if (state.phase === 'round_over') {
    state.phaseTimer -= dt;
    if (state.phaseTimer <= 0) {
      let topScore = -1;
      let topId = 0;
      let tied = false;
      for (let i = 0; i < state.players.length; i++) {
        const p = state.players[i];
        if (p.score > topScore) {
          topScore = p.score;
          topId = p.id;
          tied = false;
        } else if (p.score === topScore) {
          tied = true;
        }
      }
      // A shared lead plays on until one player is ahead.
      if (topScore >= state.targetScore && !tied) {
        state.phase = 'match_over';
        state.phaseTimer = 0;
        state.matchWinnerId = topId;
        events.push({
          type: 'match_over',
          round: state.round,
          winnerId: topId,
          topScore,
        });
      } else {
        state.round += 1;
        startNextRound(state, events);
      }
    }
    return;
  }

  // ---------- phase === 'playing' ----------
  state.playTime += dt;
  state.roundTick = (state.roundTick + 1) & 0xffff;
  if (state.roundTick === 0) state.roundTick = 1;

  // 1. Update pickup timers & spawn pickups
  if (state.pickupsEnabled) {
    for (let i = 0; i < state.pickups.length; i++) {
      const pk = state.pickups[i];
      if (!pk.active) continue;
      pk.ttl -= dt;
      if (pk.ttl <= 0) pk.active = false;
    }
    state.pickupSpawnTimer -= dt;
    if (state.pickupSpawnTimer <= 0) {
      state.pickupSpawnTimer = randRange(state, PICKUP_SPAWN_MIN, PICKUP_SPAWN_MAX);
      trySpawnPickup(state, events);
    }
  }

  // 2. Update player effect timers, gap timers, bots, and movement
  let diedCount = 0;
  for (let i = 0; i < state.players.length; i++) {
    const p = state.players[i];
    if (!p.alive) continue;

    p.survivalTime += dt;
    p.totalSurvivalTime += dt;

    // Effect timers
    let dirtyKinematics = false;
    if (p.thinTimer > 0) {
      p.thinTimer = Math.max(0, p.thinTimer - dt);
      if (p.thinTimer === 0) dirtyKinematics = true;
    }
    if (p.thickTimer > 0) {
      p.thickTimer = Math.max(0, p.thickTimer - dt);
      if (p.thickTimer === 0) dirtyKinematics = true;
    }
    if (p.fastTimer > 0) {
      p.fastTimer = Math.max(0, p.fastTimer - dt);
      if (p.fastTimer === 0) dirtyKinematics = true;
    }
    if (p.slowTimer > 0) {
      p.slowTimer = Math.max(0, p.slowTimer - dt);
      if (p.slowTimer === 0) dirtyKinematics = true;
    }
    if (p.throughTimer > 0) {
      p.throughTimer = Math.max(0, p.throughTimer - dt);
    }
    if (dirtyKinematics) {
      recomputePlayerKinematics(p);
    }

    // Gap cadence
    if (p.gapRemaining > 0) {
      p.gapRemaining -= dt;
      if (p.gapRemaining <= 0) {
        p.gapRemaining = 0;
        p.gapTimer = randRange(state, GAP_INTERVAL_MIN, GAP_INTERVAL_MAX);
        events.push({ type: 'gap_end', playerId: p.id, x: p.x, y: p.y });
      }
    } else {
      p.gapTimer -= dt;
      if (p.gapTimer <= 0) {
        p.gapRemaining = GAP_DURATION;
        events.push({ type: 'gap_start', playerId: p.id, x: p.x, y: p.y });
      }
    }

    // Bot steering
    if (p.kind === 'bot') {
      updateBot(state, p, dt);
    }

    // Integrate steering & position
    p.angle += p.turn * p.turnRate * dt;
    const dx = Math.cos(p.angle) * p.speed * dt;
    const dy = Math.sin(p.angle) * p.speed * dt;
    const rawX = p.x + dx;
    const rawY = p.y + dy;
    const hasThrough = p.throughTimer > 0;
    const nx = hasThrough ? wrapCoord(rawX, ARENA_W) : rawX;
    const ny = hasThrough ? wrapCoord(rawY, ARENA_H) : rawY;

    // Collision check along (p.x, p.y) -> (rawX, rawY)
    const hit = checkPlayerCollision(state, p, p.x, p.y, rawX, rawY, hasThrough);
    if (hit !== 0) {
      SCRATCH_DIED[diedCount] = i;
      SCRATCH_CAUSE[diedCount] = hit;
      diedCount += 1;
      p.prevX = p.x;
      p.prevY = p.y;
      p.x = nx;
      p.y = ny;
      continue;
    }

    // Safe move: stamp trail if not in gap
    p.prevX = p.x;
    p.prevY = p.y;
    p.x = nx;
    p.y = ny;

    if (p.gapRemaining <= 0) {
      stampSegment(state, p, p.prevX, p.prevY, rawX, rawY, hasThrough);
      const wrapped =
        hasThrough && (Math.abs(nx - p.prevX) > ARENA_W * 0.5 || Math.abs(ny - p.prevY) > ARENA_H * 0.5);
      if (wrapped) {
        pushStamp(state, p.id, p.colorIndex, p.prevX, p.prevY, p.prevX + dx, p.prevY + dy, p.radius);
        pushStamp(state, p.id, p.colorIndex, nx - dx, ny - dy, nx, ny, p.radius);
      } else {
        pushStamp(state, p.id, p.colorIndex, p.prevX, p.prevY, nx, ny, p.radius);
      }
    }
  }

  // 3. Process simultaneous deaths & immediate survival scoring
  if (diedCount > 0) {
    for (let k = 0; k < diedCount; k++) {
      const idx = SCRATCH_DIED[k];
      const deadP = state.players[idx];
      deadP.alive = false;
      deadP.deaths += 1;
      state.aliveCount -= 1;
    }

    for (let k = 0; k < diedCount; k++) {
      const idx = SCRATCH_DIED[k];
      const deadP = state.players[idx];
      const hitType = SCRATCH_CAUSE[k];
      const cause: 'wall' | 'trail' | 'self' =
        hitType === 1 ? 'wall' : hitType === 2 ? 'trail' : 'self';
      const killerId = hitType === 2 ? SCRATCH_KILLER[idx] : hitType === 3 ? deadP.id : 0;

      if (killerId !== 0 && killerId !== deadP.id) {
        state.players[killerId - 1].kills += 1;
      }

      // Each elimination gives +1 immediately to every OTHER currently alive player
      for (let j = 0; j < state.players.length; j++) {
        const survivor = state.players[j];
        if (survivor.alive) {
          survivor.score += 1;
        }
      }

      events.push({
        type: 'kill',
        playerId: deadP.id,
        killerId,
        cause,
        x: deadP.x,
        y: deadP.y,
      });
    }

    if (state.aliveCount <= 1) {
      let survivorId = 0;
      for (let j = 0; j < state.players.length; j++) {
        if (state.players[j].alive) {
          survivorId = state.players[j].id;
          break;
        }
      }
      state.phase = 'round_over';
      state.phaseTimer = ROUND_OVER_SECONDS;
      state.roundWinnerId = survivorId;
      events.push({ type: 'round_over', round: state.round, winnerId: survivorId });
      return;
    }
  }

  // 4. Pickup collection for alive players
  if (state.pickupsEnabled) {
    for (let i = 0; i < state.pickups.length; i++) {
      const pk = state.pickups[i];
      if (!pk.active) continue;
      for (let j = 0; j < state.players.length; j++) {
        const p = state.players[j];
        if (!p.alive) continue;
        const hitR = p.radius + PICKUP_RADIUS;
        const dx = p.x - pk.x;
        const dy = p.y - pk.y;
        if (dx * dx + dy * dy <= hitR * hitR) {
          pk.active = false;
          applyPickupEffect(state, j, pk.kind, pk.x, pk.y, events);
          break;
        }
      }
    }
  }
}

/** Advance simulation by dt seconds (clamped to MAX_DT, fixed 60 Hz substeps). */
export function step(state: CurvesState, dt: number, events: CurvesEvent[]): void {
  if (!(dt > 0)) return;
  const clamped = dt > MAX_DT ? MAX_DT : dt;
  state.accumulator += clamped;

  let substeps = 0;
  while (state.accumulator >= SUB_DT - 1e-9 && substeps < MAX_SUBSTEPS) {
    state.accumulator = Math.max(0, state.accumulator - SUB_DT);
    stepSub(state, SUB_DT, events);
    substeps += 1;
  }
}
