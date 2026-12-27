// Gym Pop — pure deterministic arcade ball-splitting simulation.
// Zero DOM, zero React, zero window/document/performance, zero per-frame heap allocations in step().

// -------------------------------- constants -------------------------------

export const WORLD_W = 800;
export const WORLD_H = 500;
export const FLOOR_Y = 460;
export const CEIL_Y = 26;
export const WALL_PAD = 18;
export const PLAY_LEFT = WALL_PAD; // 18
export const PLAY_RIGHT = WORLD_W - WALL_PAD; // 782

export const FIXED_DT = 1 / 120;
export const MAX_DT = 0.05;
export const GRAVITY = 560;

export const PLAYER_W = 28;
export const PLAYER_H = 44;
export const PLAYER_HALF_W = 14;
export const PLAYER_SPEED = 275;
export const START_LIVES = 3;

export const ROPE_SPEED = 660;
export const ROPE_HALF_W = 6;

export const LEVEL_COUNT = 10;

export const MAX_BALLS = 32;
export const MAX_ROPES = 4;
export const MAX_PICKUPS = 6;
export const MAX_BLOCKS = 4;

const PLAYER_HIT_HALF_W = PLAYER_HALF_W - 2; // 12
const PLAYER_TOP_Y = FLOOR_Y - PLAYER_H + 6; // 422
const ROPE_SPAWN_Y = FLOOR_Y - PLAYER_H + 6; // 422
const SHOOT_COOLDOWN = 0.14;
const SHOOT_ANIM_DURATION = 0.2;
const COMBO_WINDOW = 2.4;
const PICKUP_CHANCE = 0.14;
const PICKUP_FALL_SPEED = 170;
const PICKUP_FLOOR_Y = FLOOR_Y - 12;
const PICKUP_TTL = 6.5;
const PICKUP_RADIUS = 14;
const DOUBLE_DURATION = 10.0;
const SLOW_DURATION = 4.5;
const SLOW_TIME_SCALE = 0.35;
const HIT_PAUSE_DURATION = 0.85;
const LEVEL_CLEAR_DURATION = 1.25;
const FIRST_INTRO_DURATION = 0.55;
const NEXT_INTRO_DURATION = 0.65;
const INTRO_SKIP_GRACE = 0.12;
const INVULN_RESPAWN = 1.2;
const INVULN_SHIELD = 1.4;
const INVULN_COOP = 2.0;

// ---------------------------------- types ---------------------------------

export type GameMode = '1p' | '2p';
export type BallSize = 0 | 1 | 2 | 3;
export type PickupKind = 'double' | 'shield' | 'slow';
export type Phase = 'level_intro' | 'play' | 'hit_pause' | 'level_clear' | 'game_over' | 'victory';
export type LossReason = 'hit' | 'timeout';

export interface BallSizeSpec {
  readonly radius: number;
  readonly bounceHeight: number;
  readonly speedX: number;
  readonly points: number;
}

export const BALL_SIZES: Record<BallSize, BallSizeSpec> = {
  0: { radius: 12, bounceHeight: 145, speedX: 152, points: 100 },
  1: { radius: 21, bounceHeight: 200, speedX: 138, points: 75 },
  2: { radius: 32, bounceHeight: 255, speedX: 124, points: 50 },
  3: { radius: 46, bounceHeight: 310, speedX: 110, points: 25 },
};

export interface PlayerInput {
  move: number;
  shoot: boolean;
}

export interface PlayerState {
  id: 0 | 1;
  active: boolean;
  x: number;
  vx: number;
  facing: 1 | -1;
  walkPhase: number;
  shootAnimT: number;
  lives: number;
  invulnT: number;
  shield: boolean;
  doubleT: number;
  shootHeld: boolean;
  shootCooldown: number;
  score: number;
}

export interface Ball {
  active: boolean;
  id: number;
  size: BallSize;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
}

export interface Rope {
  active: boolean;
  owner: 0 | 1;
  x: number;
  topY: number;
  botY: number;
}

export interface Pickup {
  active: boolean;
  kind: PickupKind;
  x: number;
  y: number;
  vy: number;
  ttl: number;
}

export interface Block {
  active: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LevelSpec {
  readonly name: string;
  readonly timeLimit: number;
  /** How fast the balls move; 1 is full speed. Their paths stay the same. */
  readonly pace: number;
  readonly balls: readonly {
    readonly size: BallSize;
    readonly x: number;
    readonly y: number;
    readonly dir: 1 | -1;
  }[];
  readonly blocks: readonly {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
  }[];
}

export interface GymPopState {
  mode: GameMode;
  phase: Phase;
  phaseTimer: number;
  waitingStart: boolean;
  lastLossReason: LossReason | null;
  levelIndex: number;
  levelName: string;
  timeLeft: number;
  slowT: number;
  players: [PlayerState, PlayerState];
  inputs: [PlayerInput, PlayerInput];
  balls: Ball[];
  ropes: Rope[];
  pickups: Pickup[];
  blocks: Block[];
  nextBallId: number;
  totalScore: number;
  popsTotal: number;
  bestCombo: number;
  combo: number;
  comboT: number;
  animTime: number;
  accum: number;
  seed: number;
  rng: number;
  seeded: boolean;
}

export type GymPopEvent =
  | { type: 'shoot'; owner: 0 | 1; x: number; y: number }
  | { type: 'rope_stop'; x: number; y: number }
  | { type: 'pop'; owner: 0 | 1; size: BallSize; x: number; y: number; points: number; combo: number }
  | { type: 'pickup_spawn'; kind: PickupKind; x: number; y: number }
  | { type: 'pickup_collect'; owner: 0 | 1; kind: PickupKind; x: number; y: number }
  | { type: 'shield_break'; player: 0 | 1; x: number; y: number }
  | { type: 'player_hit'; player: 0 | 1; x: number; y: number; livesLeft: number; reason: LossReason }
  | { type: 'level_clear'; levelIndex: number; timeBonus: number; totalScore: number }
  | { type: 'game_over'; totalScore: number; levelReached: number; reason: LossReason }
  | { type: 'victory'; totalScore: number };

// --------------------------------- levels ---------------------------------

export const LEVELS: readonly LevelSpec[] = [
  {
    name: 'Warm-Up',
    timeLimit: 45,
    pace: 1,
    balls: [{ size: 2, x: 210, y: 150, dir: 1 }],
    blocks: [],
  },
  {
    name: 'Double Bounce',
    timeLimit: 50,
    pace: 0.9,
    balls: [
      { size: 2, x: 130, y: 145, dir: 1 },
      { size: 2, x: 670, y: 145, dir: -1 },
    ],
    blocks: [],
  },
  {
    name: 'Big Red',
    timeLimit: 55,
    pace: 1,
    balls: [{ size: 3, x: 180, y: 120, dir: 1 }],
    blocks: [],
  },
  {
    name: 'Vault Box',
    timeLimit: 55,
    pace: 1,
    balls: [
      { size: 2, x: 190, y: 140, dir: 1 },
      { size: 2, x: 610, y: 140, dir: -1 },
    ],
    blocks: [{ x: 335, y: 245, w: 130, h: 20 }],
  },
  {
    name: 'Twin Reds',
    timeLimit: 65,
    pace: 0.65,
    balls: [
      { size: 3, x: 165, y: 158, dir: 1 },
      { size: 3, x: 635, y: 158, dir: -1 },
    ],
    blocks: [],
  },
  {
    name: 'Balance Beams',
    timeLimit: 60,
    pace: 0.9,
    balls: [
      { size: 2, x: 175, y: 150, dir: 1 },
      { size: 2, x: 625, y: 150, dir: -1 },
      { size: 1, x: 340, y: 130, dir: -1 },
      { size: 1, x: 460, y: 130, dir: 1 },
    ],
    blocks: [
      { x: 140, y: 255, w: 110, h: 18 },
      { x: 550, y: 255, w: 110, h: 18 },
    ],
  },
  {
    name: 'Split Cascade',
    timeLimit: 65,
    pace: 1,
    balls: [
      { size: 3, x: 210, y: 155, dir: 1 },
      { size: 1, x: 570, y: 165, dir: -1 },
      { size: 1, x: 640, y: 190, dir: -1 },
    ],
    blocks: [{ x: 345, y: 280, w: 110, h: 20 }],
  },
  {
    name: 'Dodgeball Rush',
    timeLimit: 65,
    pace: 0.9,
    balls: [
      { size: 2, x: 210, y: 165, dir: 1 },
      { size: 2, x: 340, y: 120, dir: 1 },
      { size: 2, x: 590, y: 165, dir: -1 },
    ],
    blocks: [
      { x: 200, y: 235, w: 96, h: 18 },
      { x: 504, y: 285, w: 96, h: 18 },
    ],
  },
  {
    name: 'The Gauntlet',
    timeLimit: 75,
    pace: 0.95,
    balls: [
      { size: 3, x: 615, y: 135, dir: -1 },
      { size: 2, x: 380, y: 105, dir: -1 },
    ],
    blocks: [
      { x: 185, y: 245, w: 100, h: 18 },
      { x: 515, y: 245, w: 100, h: 18 },
    ],
  },
  {
    name: 'Closet Burst',
    timeLimit: 80,
    pace: 1,
    balls: [
      { size: 3, x: 625, y: 130, dir: -1 },
      { size: 2, x: 300, y: 105, dir: 1 },
      { size: 2, x: 500, y: 105, dir: -1 },
    ],
    blocks: [{ x: 330, y: 215, w: 140, h: 20 }],
  },
];

// --------------------------------- helpers --------------------------------

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function nextRand(s: GymPopState): number {
  if (!s.seeded) return Math.random();
  s.rng = (Math.imul(1664525, s.rng) + 1013904223) >>> 0;
  return s.rng / 4294967296;
}

const BOUNCE_VYS: readonly [number, number, number, number] = [
  -Math.sqrt(2 * GRAVITY * BALL_SIZES[0].bounceHeight),
  -Math.sqrt(2 * GRAVITY * BALL_SIZES[1].bounceHeight),
  -Math.sqrt(2 * GRAVITY * BALL_SIZES[2].bounceHeight),
  -Math.sqrt(2 * GRAVITY * BALL_SIZES[3].bounceHeight),
];

export function bounceVy(size: BallSize): number {
  return BOUNCE_VYS[size];
}

export function countActiveBalls(s: GymPopState): number {
  let count = 0;
  for (let i = 0; i < MAX_BALLS; i++) {
    if (s.balls[i].active) count++;
  }
  return count;
}

function activeRopesFor(s: GymPopState, owner: 0 | 1): number {
  let count = 0;
  for (let i = 0; i < MAX_ROPES; i++) {
    const r = s.ropes[i];
    if (r.active && r.owner === owner) count++;
  }
  return count;
}

function spawnBall(
  s: GymPopState,
  size: BallSize,
  x: number,
  y: number,
  vx: number,
  vy: number,
): void {
  for (let i = 0; i < MAX_BALLS; i++) {
    const b = s.balls[i];
    if (!b.active) {
      b.active = true;
      b.id = s.nextBallId++;
      b.size = size;
      b.x = x;
      b.y = y;
      b.vx = vx;
      b.vy = vy;
      b.rot = 0;
      return;
    }
  }
}

function spawnRope(s: GymPopState, owner: 0 | 1, x: number): boolean {
  for (let i = 0; i < MAX_ROPES; i++) {
    const r = s.ropes[i];
    if (!r.active) {
      r.active = true;
      r.owner = owner;
      r.x = x;
      r.topY = ROPE_SPAWN_Y;
      r.botY = FLOOR_Y;
      return true;
    }
  }
  return false;
}

const PICKUP_KINDS: readonly [PickupKind, PickupKind, PickupKind] = ['double', 'shield', 'slow'];

function spawnPickup(s: GymPopState, kind: PickupKind, x: number, y: number): boolean {
  for (let i = 0; i < MAX_PICKUPS; i++) {
    const pk = s.pickups[i];
    if (!pk.active) {
      pk.active = true;
      pk.kind = kind;
      pk.x = clamp(x, PLAY_LEFT + PICKUP_RADIUS, PLAY_RIGHT - PICKUP_RADIUS);
      pk.y = clamp(y, CEIL_Y + PICKUP_RADIUS, PICKUP_FLOOR_Y);
      pk.vy = PICKUP_FALL_SPEED;
      pk.ttl = PICKUP_TTL;
      return true;
    }
  }
  return false;
}

function clearRopesAndPickups(s: GymPopState): void {
  for (let i = 0; i < MAX_ROPES; i++) s.ropes[i].active = false;
  for (let i = 0; i < MAX_PICKUPS; i++) s.pickups[i].active = false;
}

function spawnXForPlayer(mode: GameMode, id: 0 | 1): number {
  if (mode === '1p') return 400;
  return id === 0 ? 300 : 500;
}

function resetPlayersForLevel(s: GymPopState, invulnT: number): void {
  for (let i = 0; i < 2; i++) {
    const p = s.players[i];
    if (!p.active) continue;
    p.x = spawnXForPlayer(s.mode, p.id);
    p.vx = 0;
    p.facing = i === 0 ? 1 : -1;
    p.walkPhase = 0;
    p.shootAnimT = 0;
    p.invulnT = invulnT;
    p.shootHeld = false;
    p.shootCooldown = 0;
  }
}

function loadLevel(s: GymPopState, index: number): void {
  const clamped = Math.max(0, Math.min(LEVEL_COUNT - 1, index | 0));
  const spec = LEVELS[clamped];
  s.levelIndex = clamped;
  s.levelName = spec.name;
  s.timeLeft = spec.timeLimit;
  s.lastLossReason = null;
  s.slowT = 0;
  s.combo = 0;
  s.comboT = 0;

  clearRopesAndPickups(s);
  for (let i = 0; i < MAX_BALLS; i++) s.balls[i].active = false;
  for (let i = 0; i < MAX_BLOCKS; i++) s.blocks[i].active = false;

  for (let i = 0; i < spec.balls.length && i < MAX_BALLS; i++) {
    const bs = spec.balls[i];
    spawnBall(s, bs.size, bs.x, bs.y, bs.dir * BALL_SIZES[bs.size].speedX, 0);
  }

  for (let i = 0; i < spec.blocks.length && i < MAX_BLOCKS; i++) {
    const bl = spec.blocks[i];
    const slot = s.blocks[i];
    slot.active = true;
    slot.x = bl.x;
    slot.y = bl.y;
    slot.w = bl.w;
    slot.h = bl.h;
  }
}

function makeEmptyPlayer(id: 0 | 1): PlayerState {
  return {
    id,
    active: false,
    x: 400,
    vx: 0,
    facing: 1,
    walkPhase: 0,
    shootAnimT: 0,
    lives: 0,
    invulnT: 0,
    shield: false,
    doubleT: 0,
    shootHeld: false,
    shootCooldown: 0,
    score: 0,
  };
}

// ------------------------------- public api -------------------------------

export function createGame(opts?: {
  mode?: GameMode;
  seed?: number;
  startLevel?: number;
}): GymPopState {
  const balls: Ball[] = new Array<Ball>(MAX_BALLS);
  for (let i = 0; i < MAX_BALLS; i++) {
    balls[i] = { active: false, id: 0, size: 0, x: 0, y: 0, vx: 0, vy: 0, rot: 0 };
  }

  const ropes: Rope[] = new Array<Rope>(MAX_ROPES);
  for (let i = 0; i < MAX_ROPES; i++) {
    ropes[i] = { active: false, owner: 0, x: 0, topY: 0, botY: 0 };
  }

  const pickups: Pickup[] = new Array<Pickup>(MAX_PICKUPS);
  for (let i = 0; i < MAX_PICKUPS; i++) {
    pickups[i] = { active: false, kind: 'double', x: 0, y: 0, vy: 0, ttl: 0 };
  }

  const blocks: Block[] = new Array<Block>(MAX_BLOCKS);
  for (let i = 0; i < MAX_BLOCKS; i++) {
    blocks[i] = { active: false, x: 0, y: 0, w: 0, h: 0 };
  }

  const s: GymPopState = {
    mode: opts?.mode ?? '1p',
    phase: 'level_intro',
    phaseTimer: FIRST_INTRO_DURATION,
    waitingStart: true,
    lastLossReason: null,
    levelIndex: 0,
    levelName: LEVELS[0].name,
    timeLeft: LEVELS[0].timeLimit,
    slowT: 0,
    players: [makeEmptyPlayer(0), makeEmptyPlayer(1)],
    inputs: [
      { move: 0, shoot: false },
      { move: 0, shoot: false },
    ],
    balls,
    ropes,
    pickups,
    blocks,
    nextBallId: 1,
    totalScore: 0,
    popsTotal: 0,
    bestCombo: 0,
    combo: 0,
    comboT: 0,
    animTime: 0,
    accum: 0,
    seed: 0,
    rng: 0,
    seeded: false,
  };

  restartGame(s, opts);
  return s;
}

export function restartGame(
  s: GymPopState,
  opts?: { mode?: GameMode; seed?: number; startLevel?: number },
): void {
  const mode = opts?.mode ?? s.mode;
  s.mode = mode;

  if (opts !== undefined && 'seed' in opts) {
    if (opts.seed !== undefined) {
      s.seed = opts.seed >>> 0;
      s.rng = s.seed;
      s.seeded = true;
    } else {
      s.seed = 0;
      s.rng = 0;
      s.seeded = false;
    }
  } else if (s.seeded) {
    s.rng = s.seed;
  }

  s.nextBallId = 1;
  s.totalScore = 0;
  s.popsTotal = 0;
  s.bestCombo = 0;
  s.combo = 0;
  s.comboT = 0;
  s.slowT = 0;
  s.animTime = 0;
  s.accum = 0;

  for (let i = 0; i < 2; i++) {
    const p = s.players[i];
    const active = i === 0 || mode === '2p';
    p.active = active;
    p.x = spawnXForPlayer(mode, p.id);
    p.vx = 0;
    p.facing = i === 0 ? 1 : -1;
    p.walkPhase = 0;
    p.shootAnimT = 0;
    p.lives = active ? START_LIVES : 0;
    p.invulnT = 0;
    p.shield = false;
    p.doubleT = 0;
    p.shootHeld = false;
    p.shootCooldown = 0;
    p.score = 0;
    s.inputs[i].move = 0;
    s.inputs[i].shoot = false;
  }

  const startLevel = opts?.startLevel ?? 0;
  loadLevel(s, startLevel);
  s.lastLossReason = null;
  s.phase = 'level_intro';
  s.waitingStart = s.levelIndex === 0;
  s.phaseTimer = s.waitingStart ? FIRST_INTRO_DURATION : NEXT_INTRO_DURATION;
}

export function releaseStart(s: GymPopState): void {
  if (s.phase === 'level_intro' && s.waitingStart) {
    s.waitingStart = false;
    s.phase = 'play';
    s.phaseTimer = 0;
  }
}

export function setPlayerInput(
  s: GymPopState,
  side: 0 | 1,
  move: number,
  shoot: boolean,
): void {
  const inp = s.inputs[side];
  inp.move = Number.isFinite(move) ? clamp(move, -1, 1) : 0;
  inp.shoot = Boolean(shoot);
}

// ------------------------------ fixed step --------------------------------

function stepPlayers(s: GymPopState, dt: number, events: GymPopEvent[]): void {
  for (let i = 0; i < 2; i++) {
    const p = s.players[i];
    if (!p.active) continue;

    if (p.invulnT > 0) p.invulnT = Math.max(0, p.invulnT - dt);
    if (p.doubleT > 0) p.doubleT = Math.max(0, p.doubleT - dt);
    if (p.shootAnimT > 0) p.shootAnimT = Math.max(0, p.shootAnimT - dt);
    if (p.shootCooldown > 0) p.shootCooldown = Math.max(0, p.shootCooldown - dt);

    const inp = s.inputs[i];
    const move = Math.abs(inp.move) < 0.01 ? 0 : inp.move;
    p.vx = move * PLAYER_SPEED;
    p.x = clamp(p.x + p.vx * dt, PLAY_LEFT + PLAYER_HALF_W, PLAY_RIGHT - PLAYER_HALF_W);

    if (move > 0) p.facing = 1;
    else if (move < 0) p.facing = -1;

    if (Math.abs(p.vx) > 1) {
      p.walkPhase += Math.abs(p.vx) * dt * 0.08;
    }

    if (inp.shoot) {
      const openRopes = activeRopesFor(s, p.id);
      const maxRopes = p.doubleT > 0 ? 2 : 1;
      const canFire = (!p.shootHeld || openRopes === 0) && openRopes < maxRopes && p.shootCooldown <= 0;
      if (canFire && spawnRope(s, p.id, p.x)) {
        p.shootAnimT = SHOOT_ANIM_DURATION;
        p.shootCooldown = SHOOT_COOLDOWN;
        events.push({ type: 'shoot', owner: p.id, x: p.x, y: ROPE_SPAWN_Y });
      }
      p.shootHeld = true;
    } else {
      p.shootHeld = false;
    }
  }
}

function stepRopes(s: GymPopState, dt: number, events: GymPopEvent[]): void {
  for (let ri = 0; ri < MAX_ROPES; ri++) {
    const r = s.ropes[ri];
    if (!r.active) continue;

    r.topY -= ROPE_SPEED * dt;

    let blocked = false;
    for (let bi = 0; bi < MAX_BLOCKS; bi++) {
      const bl = s.blocks[bi];
      if (!bl.active) continue;
      if (
        r.x >= bl.x - 3 &&
        r.x <= bl.x + bl.w + 3 &&
        r.topY <= bl.y + bl.h &&
        r.botY >= bl.y
      ) {
        r.active = false;
        events.push({ type: 'rope_stop', x: r.x, y: Math.max(r.topY, bl.y + bl.h) });
        blocked = true;
        break;
      }
    }
    if (blocked) continue;

    if (r.topY <= CEIL_Y) {
      r.topY = CEIL_Y;
      r.active = false;
      events.push({ type: 'rope_stop', x: r.x, y: CEIL_Y });
      continue;
    }

    for (let i = 0; i < MAX_BALLS; i++) {
      const b = s.balls[i];
      if (!b.active) continue;

      const rad = BALL_SIZES[b.size].radius;
      const cy = clamp(b.y, r.topY, r.botY);
      const dx = b.x - r.x;
      const dy = b.y - cy;
      const hitDist = rad + ROPE_HALF_W;

      if (dx * dx + dy * dy <= hitDist * hitDist) {
        r.active = false;
        b.active = false;

        s.combo = s.comboT > 0 ? s.combo + 1 : 1;
        s.comboT = COMBO_WINDOW;
        if (s.combo > s.bestCombo) s.bestCombo = s.combo;

        const pts = BALL_SIZES[b.size].points * Math.min(4, s.combo);
        s.players[r.owner].score += pts;
        s.totalScore += pts;
        s.popsTotal += 1;

        events.push({
          type: 'pop',
          owner: r.owner,
          size: b.size,
          x: b.x,
          y: b.y,
          points: pts,
          combo: s.combo,
        });

        if (b.size > 0) {
          const newSize = (b.size - 1) as BallSize;
          const newSpec = BALL_SIZES[newSize];
          const splitVy = -Math.max(200, Math.abs(bounceVy(newSize)) * 0.62);
          const leftX = clamp(b.x - 6, PLAY_LEFT + newSpec.radius, PLAY_RIGHT - newSpec.radius);
          const rightX = clamp(b.x + 6, PLAY_LEFT + newSpec.radius, PLAY_RIGHT - newSpec.radius);
          const splitY = clamp(b.y, CEIL_Y + newSpec.radius, FLOOR_Y - newSpec.radius);
          spawnBall(s, newSize, leftX, splitY, -newSpec.speedX, splitVy);
          spawnBall(s, newSize, rightX, splitY, newSpec.speedX, splitVy);
        }

        if (nextRand(s) < PICKUP_CHANCE) {
          const kindIdx = Math.floor(nextRand(s) * 3);
          const kind = PICKUP_KINDS[kindIdx > 2 ? 2 : kindIdx];
          if (spawnPickup(s, kind, b.x, b.y)) {
            events.push({ type: 'pickup_spawn', kind, x: b.x, y: b.y });
          }
        }
        break;
      }
    }
  }
}

function ballTimeScale(s: GymPopState): number {
  return LEVELS[s.levelIndex].pace * (s.slowT > 0 ? SLOW_TIME_SCALE : 1);
}

function stepBalls(s: GymPopState, dt: number): void {
  const timeScale = ballTimeScale(s);
  const effDt = dt * timeScale;

  for (let i = 0; i < MAX_BALLS; i++) {
    const b = s.balls[i];
    if (!b.active) continue;

    const r = BALL_SIZES[b.size].radius;
    b.vy += GRAVITY * effDt;
    b.x += b.vx * effDt;
    b.y += b.vy * effDt;
    b.rot += (b.vx / Math.max(10, r)) * effDt;

    if (b.x - r < PLAY_LEFT) {
      b.x = PLAY_LEFT + r;
      b.vx = Math.abs(b.vx);
    } else if (b.x + r > PLAY_RIGHT) {
      b.x = PLAY_RIGHT - r;
      b.vx = -Math.abs(b.vx);
    }

    if (b.y - r < CEIL_Y) {
      b.y = CEIL_Y + r;
      b.vy = Math.abs(b.vy) * 0.6;
    }

    if (b.y + r > FLOOR_Y) {
      b.y = FLOOR_Y - r;
      b.vy = bounceVy(b.size);
    }

    for (let bi = 0; bi < MAX_BLOCKS; bi++) {
      const bl = s.blocks[bi];
      if (!bl.active) continue;

      const closestX = clamp(b.x, bl.x, bl.x + bl.w);
      const closestY = clamp(b.y, bl.y, bl.y + bl.h);
      const dx = b.x - closestX;
      const dy = b.y - closestY;

      if (dx * dx + dy * dy >= r * r) continue;

      if (dx === 0 && dy === 0) {
        const overlapLeft = b.x + r - bl.x;
        const overlapRight = bl.x + bl.w - (b.x - r);
        const overlapTop = b.y + r - bl.y;
        const overlapBot = bl.y + bl.h - (b.y - r);
        const minOverlap = Math.min(overlapLeft, overlapRight, overlapTop, overlapBot);

        if (minOverlap === overlapTop) {
          b.y = bl.y - r;
          b.vy = -Math.max(180, Math.abs(b.vy));
        } else if (minOverlap === overlapBot) {
          b.y = bl.y + bl.h + r;
          b.vy = Math.abs(b.vy);
        } else if (minOverlap === overlapLeft) {
          b.x = bl.x - r;
          b.vx = -Math.abs(b.vx);
        } else {
          b.x = bl.x + bl.w + r;
          b.vx = Math.abs(b.vx);
        }
      } else if (Math.abs(dy) >= Math.abs(dx)) {
        if (dy < 0) {
          b.y = bl.y - r;
          b.vy = -Math.max(180, Math.abs(b.vy));
        } else {
          b.y = bl.y + bl.h + r;
          b.vy = Math.abs(b.vy);
        }
      } else if (dx < 0) {
        b.x = bl.x - r;
        b.vx = -Math.abs(b.vx);
      } else {
        b.x = bl.x + bl.w + r;
        b.vx = Math.abs(b.vx);
      }

      if (b.x - r < PLAY_LEFT) {
        b.x = PLAY_LEFT + r;
        b.vx = Math.abs(b.vx);
      } else if (b.x + r > PLAY_RIGHT) {
        b.x = PLAY_RIGHT - r;
        b.vx = -Math.abs(b.vx);
      }
    }
  }
}

function stepPickups(s: GymPopState, dt: number, events: GymPopEvent[]): void {
  for (let i = 0; i < MAX_PICKUPS; i++) {
    const pk = s.pickups[i];
    if (!pk.active) continue;

    if (pk.y < PICKUP_FLOOR_Y) {
      pk.y += pk.vy * dt;
      if (pk.y >= PICKUP_FLOOR_Y) {
        pk.y = PICKUP_FLOOR_Y;
        pk.vy = 0;
      }
    } else {
      pk.ttl -= dt;
      if (pk.ttl <= 0) {
        pk.active = false;
        continue;
      }
    }

    for (let pi = 0; pi < 2; pi++) {
      const p = s.players[pi];
      if (!p.active) continue;

      const cx = clamp(pk.x, p.x - PLAYER_HALF_W, p.x + PLAYER_HALF_W);
      const cy = clamp(pk.y, FLOOR_Y - PLAYER_H, FLOOR_Y);
      const dx = pk.x - cx;
      const dy = pk.y - cy;

      if (dx * dx + dy * dy <= PICKUP_RADIUS * PICKUP_RADIUS) {
        pk.active = false;
        if (pk.kind === 'double') p.doubleT = DOUBLE_DURATION;
        else if (pk.kind === 'shield') p.shield = true;
        else s.slowT = SLOW_DURATION;

        events.push({
          type: 'pickup_collect',
          owner: p.id,
          kind: pk.kind,
          x: pk.x,
          y: pk.y,
        });
        break;
      }
    }
  }
}

function checkPlayerHits(s: GymPopState, events: GymPopEvent[]): boolean {
  for (let pi = 0; pi < 2; pi++) {
    const p = s.players[pi];
    if (!p.active || p.invulnT > 0) continue;

    const pLeft = p.x - PLAYER_HIT_HALF_W;
    const pRight = p.x + PLAYER_HIT_HALF_W;

    for (let i = 0; i < MAX_BALLS; i++) {
      const b = s.balls[i];
      if (!b.active) continue;

      const r = BALL_SIZES[b.size].radius;
      const cx = clamp(b.x, pLeft, pRight);
      const cy = clamp(b.y, PLAYER_TOP_Y, FLOOR_Y);
      const dx = b.x - cx;
      const dy = b.y - cy;

      if (dx * dx + dy * dy > r * r) continue;

      if (p.shield) {
        p.shield = false;
        p.invulnT = INVULN_SHIELD;
        b.vy = -Math.max(260, Math.abs(b.vy));
        events.push({ type: 'shield_break', player: p.id, x: p.x, y: PLAYER_TOP_Y + 14 });
        break;
      }

      p.lives = Math.max(0, p.lives - 1);
      s.lastLossReason = 'hit';
      events.push({
        type: 'player_hit',
        player: p.id,
        x: p.x,
        y: PLAYER_TOP_Y + 14,
        livesLeft: p.lives,
        reason: 'hit',
      });

      if (s.mode === '1p') {
        if (p.lives <= 0) {
          s.phase = 'game_over';
          events.push({
            type: 'game_over',
            totalScore: s.totalScore,
            levelReached: s.levelIndex + 1,
            reason: 'hit',
          });
        } else {
          s.phase = 'hit_pause';
          s.phaseTimer = HIT_PAUSE_DURATION;
        }
        return true;
      }

      if (p.lives > 0) {
        p.invulnT = INVULN_COOP;
      } else {
        p.active = false;
        if (s.players[0].lives <= 0 && s.players[1].lives <= 0) {
          s.phase = 'game_over';
          events.push({
            type: 'game_over',
            totalScore: s.totalScore,
            levelReached: s.levelIndex + 1,
            reason: 'hit',
          });
          return true;
        }
      }
      break;
    }
  }
  return false;
}

function handleTimeout(s: GymPopState, events: GymPopEvent[]): void {
  s.lastLossReason = 'timeout';
  for (let i = 0; i < 2; i++) {
    const p = s.players[i];
    if (!p.active) continue;
    p.lives = Math.max(0, p.lives - 1);
    events.push({
      type: 'player_hit',
      player: p.id,
      x: p.x,
      y: PLAYER_TOP_Y + 14,
      livesLeft: p.lives,
      reason: 'timeout',
    });
    if (p.lives <= 0 && s.mode === '2p') {
      p.active = false;
    }
  }

  if (s.players[0].lives <= 0 && s.players[1].lives <= 0) {
    s.phase = 'game_over';
    events.push({
      type: 'game_over',
      totalScore: s.totalScore,
      levelReached: s.levelIndex + 1,
      reason: 'timeout',
    });
  } else {
    s.phase = 'hit_pause';
    s.phaseTimer = HIT_PAUSE_DURATION;
  }
}

function stepFixed(s: GymPopState, dt: number, events: GymPopEvent[]): void {
  s.animTime += FIXED_DT;
  if (s.phase === 'game_over' || s.phase === 'victory') return;

  if (s.phase === 'level_intro') {
    if (s.waitingStart) {
      let startNow = false;
      for (let i = 0; i < 2; i++) {
        if (!s.players[i].active) continue;
        const inp = s.inputs[i];
        if (Math.abs(inp.move) > 0.01 || inp.shoot) {
          startNow = true;
          break;
        }
      }
      if (startNow) {
        s.waitingStart = false;
        s.phase = 'play';
        s.phaseTimer = 0;
      } else {
        return;
      }
    } else {
      s.phaseTimer -= dt;
      const introDur = s.levelIndex === 0 ? FIRST_INTRO_DURATION : NEXT_INTRO_DURATION;
      const elapsed = introDur - s.phaseTimer;
      let skipIntro = false;
      if (elapsed >= INTRO_SKIP_GRACE) {
        for (let i = 0; i < 2; i++) {
          if (!s.players[i].active) continue;
          const inp = s.inputs[i];
          if (Math.abs(inp.move) > 0.01 || inp.shoot) {
            skipIntro = true;
            break;
          }
        }
      }
      if (s.phaseTimer <= 0 || skipIntro) {
        s.phase = 'play';
        s.phaseTimer = 0;
      } else {
        return;
      }
    }
  }

  if (s.phase === 'hit_pause') {
    s.phaseTimer -= dt;
    if (s.phaseTimer <= 0) {
      loadLevel(s, s.levelIndex);
      resetPlayersForLevel(s, INVULN_RESPAWN);
      s.phase = 'play';
      s.phaseTimer = 0;
    }
    return;
  }

  if (s.phase === 'level_clear') {
    s.phaseTimer -= dt;
    if (s.phaseTimer <= 0) {
      loadLevel(s, s.levelIndex + 1);
      resetPlayersForLevel(s, 0);
      s.waitingStart = false;
      s.phase = 'level_intro';
      s.phaseTimer = NEXT_INTRO_DURATION;
    }
    return;
  }

  // phase === 'play'
  if (s.slowT > 0) s.slowT = Math.max(0, s.slowT - dt);
  if (s.comboT > 0) {
    s.comboT = Math.max(0, s.comboT - dt);
    if (s.comboT === 0) s.combo = 0;
  }
  s.timeLeft = Math.max(0, s.timeLeft - dt);

  stepPlayers(s, dt, events);
  stepRopes(s, dt, events);
  stepBalls(s, dt);
  stepPickups(s, dt, events);

  if (checkPlayerHits(s, events)) return;

  if (countActiveBalls(s) === 0) {
    const timeBonus = Math.ceil(s.timeLeft) * 10;
    s.totalScore += timeBonus;
    events.push({
      type: 'level_clear',
      levelIndex: s.levelIndex,
      timeBonus,
      totalScore: s.totalScore,
    });

    if (s.levelIndex + 1 >= LEVEL_COUNT) {
      s.phase = 'victory';
      events.push({ type: 'victory', totalScore: s.totalScore });
    } else {
      s.phase = 'level_clear';
      s.phaseTimer = LEVEL_CLEAR_DURATION;
    }
    return;
  }

  if (s.timeLeft <= 0) {
    handleTimeout(s, events);
  }
}

export function step(s: GymPopState, dt: number, events: GymPopEvent[]): void {
  if (!Number.isFinite(dt) || dt <= 0) return;
  const clampedDt = dt > MAX_DT ? MAX_DT : dt;
  s.accum += clampedDt;

  while (s.accum >= FIXED_DT) {
    s.accum -= FIXED_DT;
    stepFixed(s, FIXED_DT, events);
  }
}

// --------------------------------- bot AI ---------------------------------

function ceilingAtX(s: GymPopState, x: number): number {
  let stopY = CEIL_Y;
  for (let i = 0; i < MAX_BLOCKS; i++) {
    const bl = s.blocks[i];
    if (!bl.active) continue;
    if (x >= bl.x - 4 && x <= bl.x + bl.w + 4) {
      const bot = bl.y + bl.h;
      if (bot > stopY) stopY = bot;
    }
  }
  return stopY;
}

function predictBallX(b: Ball, r: number, t: number, timeScale: number): number {
  let x = b.x + b.vx * timeScale * t;
  const lo = PLAY_LEFT + r;
  const hi = PLAY_RIGHT - r;
  if (x < lo) x = lo + (lo - x);
  else if (x > hi) x = hi - (x - hi);
  return clamp(x, lo, hi);
}

function dangerAtX(s: GymPopState, testX: number, timeScale: number): number {
  let worst = 0;
  for (let i = 0; i < MAX_BALLS; i++) {
    const b = s.balls[i];
    if (!b.active) continue;
    const r = BALL_SIZES[b.size].radius;
    const safeDist = r + PLAYER_HALF_W + 14;

    // Immediate proximity in lower half
    if (b.y + r >= FLOOR_Y - 150) {
      const d0 = Math.abs(b.x - testX);
      if (d0 < safeDist) {
        const threat = (safeDist - d0) * (b.y + r >= FLOOR_Y - 75 ? 4.0 : 2.0);
        if (threat > worst) worst = threat;
      }
    }

    // Short lookahead (0.12s, 0.24s, 0.36s, 0.48s)
    for (let stepIdx = 1; stepIdx <= 4; stepIdx++) {
      const t = stepIdx * 0.12;
      const dtEff = t * timeScale;
      const py = b.y + b.vy * dtEff + 0.5 * GRAVITY * dtEff * dtEff;
      if (py + r < PLAYER_TOP_Y - 20) continue;
      if (py - r > FLOOR_Y + 20) continue;
      const px = predictBallX(b, r, t, timeScale);
      const d = Math.abs(px - testX);
      if (d < safeDist) {
        const threat = (safeDist - d) * (2.0 / stepIdx);
        if (threat > worst) worst = threat;
      }
    }
  }
  return worst;
}

export function computeJanitorBot(
  s: GymPopState,
  playerIdx: 0 | 1,
  skill: 'beginner' | 'skilled',
): PlayerInput {
  const p = s.players[playerIdx];
  if (!p.active || (s.phase !== 'play' && s.phase !== 'level_intro')) {
    return { move: 0, shoot: false };
  }
  if (s.phase === 'level_intro' && s.waitingStart) {
    return { move: playerIdx === 0 ? 0.1 : -0.1, shoot: false };
  }

  if (skill === 'beginner') {
    let nearestX = p.x;
    let nearestDist = 1e9;
    for (let i = 0; i < MAX_BALLS; i++) {
      const b = s.balls[i];
      if (!b.active) continue;
      const d = Math.abs(b.x - p.x);
      if (d < nearestDist) {
        nearestDist = d;
        nearestX = b.x;
      }
    }
    const dx = nearestX - p.x;
    const move = Math.abs(dx) > 16 ? (dx > 0 ? 0.55 : -0.55) : 0;
    const cycle = s.animTime % 1.25;
    const shoot = cycle < 0.06 && !p.shootHeld;
    return { move, shoot };
  }

  // 'skilled' janitor
  const timeScale = ballTimeScale(s);
  const openRopes = activeRopesFor(s, p.id);
  const maxRopes = p.doubleT > 0 ? 2 : 1;
  const hasRopeSlot = openRopes < maxRopes && p.shootCooldown <= 0;

  // Check if shooting right here hits a ball cleanly
  let canHitHere = false;
  if (hasRopeSlot) {
    const stopY = ceilingAtX(s, p.x);
    for (let i = 0; i < MAX_BALLS; i++) {
      const b = s.balls[i];
      if (!b.active) continue;
      const r = BALL_SIZES[b.size].radius;
      if (b.y - r < stopY - 4) continue;
      const tHit = Math.max(0, (ROPE_SPAWN_Y - b.y) / ROPE_SPEED);
      const bx = predictBallX(b, r, tHit, timeScale);
      if (Math.abs(bx - p.x) <= r + ROPE_HALF_W - 1) {
        canHitHere = true;
        break;
      }
    }
  }

  // Choose best target ball (prefer clear ceiling line, lower balls, and side split in 2P)
  let bestTargetX = p.x;
  let bestScore = 1e9;
  const otherIdx: 0 | 1 = playerIdx === 0 ? 1 : 0;
  for (let i = 0; i < MAX_BALLS; i++) {
    const b = s.balls[i];
    if (!b.active) continue;
    const r = BALL_SIZES[b.size].radius;
    const leadX = predictBallX(b, r, 0.14, timeScale);
    const stopY = ceilingAtX(s, leadX);
    const blockedPenalty = b.y < stopY ? 260 : 0;
    const coopPenalty =
      s.mode === '2p' && s.players[otherIdx].active
        ? playerIdx === 0
          ? b.x > 460 ? 110 : 0
          : b.x < 340 ? 110 : 0
        : 0;
    const dist = Math.abs(leadX - p.x);
    const heightBias = (FLOOR_Y - b.y) * 0.28;
    const score = dist + heightBias + blockedPenalty + coopPenalty + b.size * 18;
    if (score < bestScore) {
      bestScore = score;
      bestTargetX = leadX;
    }
  }

  // Check if a safe pickup is close on the floor
  for (let i = 0; i < MAX_PICKUPS; i++) {
    const pk = s.pickups[i];
    if (!pk.active) continue;
    if (pk.y >= PICKUP_FLOOR_Y - 30 && Math.abs(pk.x - p.x) < 130) {
      if (dangerAtX(s, pk.x, timeScale) === 0) {
        bestTargetX = pk.x;
        break;
      }
    }
  }

  // Evaluate immediate danger at current position and left/right escape options
  const minX = PLAY_LEFT + PLAYER_HALF_W;
  const maxX = PLAY_RIGHT - PLAYER_HALF_W;
  const curDanger = dangerAtX(s, p.x, timeScale);

  let move = 0;
  if (curDanger > 0) {
    let safestX = p.x;
    let lowestCost = 1e9;
    for (let offset = -120; offset <= 120; offset += 24) {
      const candX = clamp(p.x + offset, minX, maxX);
      const d = dangerAtX(s, candX, timeScale);
      const cornerPenalty = candX < minX + 26 || candX > maxX - 26 ? 12 : 0;
      const cost = d * 10 + Math.abs(candX - bestTargetX) * 0.04 + cornerPenalty;
      if (cost < lowestCost) {
        lowestCost = cost;
        safestX = candX;
      }
    }
    const dx = safestX - p.x;
    move = Math.abs(dx) > 4 ? (dx > 0 ? 1 : -1) : 0;
  } else {
    const dx = bestTargetX - p.x;
    if (Math.abs(dx) > 8) {
      const stepDir = dx > 0 ? 1 : -1;
      const probeNear = clamp(p.x + stepDir * 24, minX, maxX);
      const probeFar = clamp(p.x + stepDir * 44, minX, maxX);
      if (dangerAtX(s, probeNear, timeScale) === 0 && dangerAtX(s, probeFar, timeScale) === 0) {
        move = stepDir;
      }
    }
  }

  // Respect shootHeld edge-detection if we want to trigger a 2nd simultaneous rope
  const shoot = canHitHere && (!p.shootHeld || openRopes === 0);
  return { move, shoot };
}
