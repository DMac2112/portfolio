// TOWER HOP — pure-TypeScript vertical tower climber engine for DominikOS.
// ZERO DOM, ZERO React, ZERO window/document/performance references.
// Deterministic with optional 32-bit LCG seed; out-param events array; zero per-frame allocations.

// -------------------------------- constants -------------------------------

export const TOWER_W = 480;
export const VIEW_H = 640;
export const WALL_W = 36;
export const PLAY_LEFT = WALL_W;
export const PLAY_RIGHT = TOWER_W - WALL_W; // 444
export const PLAY_W = PLAY_RIGHT - PLAY_LEFT; // 408

export const FLOOR_GAP = 84;
export const FLOOR_H = 14;
export const FLOOR_MIN_W = 104;
export const FLOOR_MAX_W = 224;
export const MILESTONE_INTERVAL = 50;
export const MAX_FLOOR_STEP_GAP = 128;

export const PLAYER_HALF_W = 12;
export const PLAYER_H = 34;
export const FOOT_HALF_W = 10;

export const GRAVITY = 1520;
export const BASE_JUMP = 565;
export const JUMP_SPEED_BONUS = 295;
export const MAX_RUN = 360;
export const MAX_FALL = -1050;
export const RUN_ACCEL = 1550;
export const RUN_DECEL = 1850;
export const AIR_ACCEL = 1150;
export const AIR_DRAG = 140;

export const SPIN_JUMP_MIN_VX = 240;
export const SPIN_SPEED = 14;

export const WALL_BOUNCE_MIN_VX = 110;
export const WALL_BOUNCE_MULT = 1.08;
export const WALL_BOUNCE_MAX_VX = MAX_RUN * 1.18; // 424.8
export const WALL_BOUNCE_MIN_VY_FOR_BOOST = -180;
export const WALL_BOUNCE_MIN_BOOST_VY = 460;
export const WALL_BOUNCE_BOOST_ADD = 170;
export const WALL_BOUNCE_MAX_VY = 950;

export const COYOTE_TIME = 0.095;
export const JUMP_BUFFER_TIME = 0.115;
export const COMBO_WINDOW = 3.2;

export const SCROLL_START_FLOOR = 5;
export const SCROLL_BASE_SPEED = 50;
export const SCROLL_TIER_STEP = 28;
export const SCROLL_MAX_SPEED = 250;
export const SCROLL_TIER_INTERVAL = 30;
export const FLOOR_CULL_OFFSET = 40;
export const DEATH_OFFSET = 36;
export const START_CAM_Y = -64;

export const AUTO_JUMP_MIN_VX = 150;
export const AUTO_JUMP_EDGE_PX = 14;
export const MAX_DT = 0.05;

const FLOOR_POOL_CAP = 32;
// Tall screens show the tower above the view too, so floors are built that far ahead.
const FLOOR_LOOKAHEAD = VIEW_H + FLOOR_GAP * 6;

// --------------------------------- themes ---------------------------------

export interface TowerTheme {
  readonly index: number;
  readonly name: string;
  readonly wallColor: string;
  readonly wallTrim: string;
  readonly bgTop: string;
  readonly bgBottom: string;
  readonly floorTop: string;
  readonly floorBody: string;
  readonly milestoneTop: string;
}

export const TOWER_THEMES: readonly TowerTheme[] = [
  {
    index: 0,
    name: 'Sandstone Keep',
    wallColor: '#6f523b',
    wallTrim: '#9b7657',
    bgTop: '#2a201b',
    bgBottom: '#433226',
    floorTop: '#d4a36a',
    floorBody: '#8a623c',
    milestoneTop: '#f0c77c',
  },
  {
    index: 1,
    name: 'Slate Clocktower',
    wallColor: '#3f4a59',
    wallTrim: '#637387',
    bgTop: '#181e28',
    bgBottom: '#293342',
    floorTop: '#9bb0c4',
    floorBody: '#526275',
    milestoneTop: '#d6c182',
  },
  {
    index: 2,
    name: 'Frost Bastion',
    wallColor: '#375469',
    wallTrim: '#668fa8',
    bgTop: '#122230',
    bgBottom: '#213a4d',
    floorTop: '#cbe9f5',
    floorBody: '#4d7c96',
    milestoneTop: '#f2f9fc',
  },
  {
    index: 3,
    name: 'Copper Foundry',
    wallColor: '#5c362c',
    wallTrim: '#8f5542',
    bgTop: '#1f1210',
    bgBottom: '#381e17',
    floorTop: '#e08b55',
    floorBody: '#7a422c',
    milestoneTop: '#f5b967',
  },
  {
    index: 4,
    name: 'Starlight Spire',
    wallColor: '#2d3154',
    wallTrim: '#586099',
    bgTop: '#0d1024',
    bgBottom: '#1c2142',
    floorTop: '#b7c2f0',
    floorBody: '#485082',
    milestoneTop: '#f2df91',
  },
];

// --------------------------------- types ----------------------------------

export type Phase = 'ready' | 'play' | 'dead';
export type ComboLabel = 'GOOD' | 'SWEET' | 'SUPER' | 'AMAZING' | 'UNSTOPPABLE';

export interface Floor {
  index: number;
  y: number;
  x: number;
  w: number;
  isMilestone: boolean;
  themeIndex: number;
}

export interface Player {
  x: number;
  y: number;
  vx: number;
  vy: number;
  onGround: boolean;
  groundFloor: number;
  facing: -1 | 1;
  coyoteTimer: number;
  spinning: boolean;
  spinAngle: number;
  spinDir: -1 | 1;
}

export interface TowerInput {
  move: -1 | 0 | 1;
  jumpHeld: boolean;
  autoJump: boolean;
}

export type TowerEvent =
  | { type: 'start' }
  | { type: 'jump'; x: number; y: number; spinning: boolean; vy: number }
  | { type: 'wallbounce'; x: number; y: number; floor: number }
  | { type: 'land'; floor: number; delta: number; isMilestone: boolean; x: number; y: number }
  | { type: 'combo'; floors: number; chain: number; bonus: number; label: ComboLabel; x: number; y: number }
  | { type: 'speedup'; tier: number; speed: number }
  | { type: 'theme'; themeIndex: number; floor: number }
  | { type: 'die'; floor: number; score: number; x: number; y: number };

export interface TowerState {
  phase: Phase;
  player: Player;
  input: TowerInput;
  jumpBufferTimer: number;
  startEmitted: boolean;
  floors: Floor[];
  floorPool: Floor[];
  highestGeneratedFloor: number;
  camY: number;
  scrollActive: boolean;
  scrollTimer: number;
  speedTier: number;
  scrollSpeed: number;
  maxFloor: number;
  lastFloor: number;
  themeIndex: number;
  comboFloors: number;
  comboChain: number;
  comboTimer: number;
  comboBonusTotal: number;
  score: number;
  best: number;
  time: number;
  deadT: number;
  seed: number;
  rng: number;
  seeded: boolean;
}

// -------------------------------- helpers ---------------------------------

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function randInt(s: TowerState, bound: number): number {
  if (bound <= 0) return 0;
  if (!s.seeded) return Math.floor(Math.random() * bound);
  s.rng = (s.rng * 1664525 + 1013904223) >>> 0;
  return (s.rng >>> 16) % bound;
}

export function themeForFloor(floor: number): number {
  return Math.floor(Math.max(0, floor) / MILESTONE_INTERVAL) % TOWER_THEMES.length;
}

export function themeDefForFloor(floor: number): TowerTheme {
  return TOWER_THEMES[themeForFloor(floor)];
}

export function computeJumpVy(vx: number): number {
  return BASE_JUMP + (Math.abs(vx) / MAX_RUN) * JUMP_SPEED_BONUS;
}

export function scrollSpeedForTier(tier: number): number {
  return Math.min(SCROLL_MAX_SPEED, SCROLL_BASE_SPEED + Math.max(0, tier) * SCROLL_TIER_STEP);
}

export function comboLabelFor(comboFloors: number): ComboLabel | '' {
  if (comboFloors < 4) return '';
  if (comboFloors < 8) return 'GOOD';
  if (comboFloors < 13) return 'SWEET';
  if (comboFloors < 20) return 'SUPER';
  if (comboFloors < 30) return 'AMAZING';
  return 'UNSTOPPABLE';
}

// The mean of the old and new speed gives the same jump height at every frame rate.
function fall(p: Player, dt: number): void {
  const before = p.vy;
  p.vy = Math.max(MAX_FALL, p.vy - GRAVITY * dt);
  p.y += (before + p.vy) * 0.5 * dt;
}

function findFloor(state: TowerState, index: number): Floor | null {
  for (let i = 0; i < state.floors.length; i++) {
    if (state.floors[i].index === index) return state.floors[i];
  }
  return null;
}

function acquireFloor(state: TowerState): Floor {
  const pooled = state.floorPool.pop();
  if (pooled !== undefined) return pooled;
  return { index: 0, y: 0, x: PLAY_LEFT, w: PLAY_W, isMilestone: false, themeIndex: 0 };
}

function spawnNextFloor(state: TowerState): void {
  const index = state.highestGeneratedFloor + 1;
  state.highestGeneratedFloor = index;
  const f = acquireFloor(state);
  f.index = index;
  f.y = index * FLOOR_GAP;
  f.themeIndex = themeForFloor(index);

  if (index % MILESTONE_INTERVAL === 0) {
    f.x = PLAY_LEFT;
    f.w = PLAY_W;
    f.isMilestone = true;
    state.floors.push(f);
    return;
  }

  f.isMilestone = false;
  const baseW = Math.max(FLOOR_MIN_W, 212 - Math.floor(index * 0.45));
  const jitter = randInt(state, 25) - 12;
  const w = clamp(baseW + jitter, FLOOR_MIN_W, FLOOR_MAX_W);
  f.w = w;

  const prev = state.floors.length > 0 ? state.floors[state.floors.length - 1] : null;
  const prevX = prev ? prev.x : PLAY_LEFT;
  const prevW = prev ? prev.w : PLAY_W;
  const minX = Math.max(PLAY_LEFT, prevX - w - MAX_FLOOR_STEP_GAP);
  const maxX = Math.min(PLAY_RIGHT - w, prevX + prevW + MAX_FLOOR_STEP_GAP);
  const prevCenter = prevX + prevW * 0.5;
  const minCenterShift = 56;

  const leftHi = Math.min(maxX, prevCenter - minCenterShift - w * 0.5);
  const rightLo = Math.max(minX, prevCenter + minCenterShift - w * 0.5);
  const leftCount = leftHi >= minX ? Math.floor(leftHi - minX) + 1 : 0;
  const rightCount = maxX >= rightLo ? Math.floor(maxX - rightLo) + 1 : 0;
  const totalCount = leftCount + rightCount;

  let x: number;
  if (totalCount > 0) {
    const pick = randInt(state, totalCount);
    if (pick < leftCount) {
      x = minX + pick;
    } else {
      x = rightLo + (pick - leftCount);
    }
  } else {
    const span = Math.max(0, Math.floor(maxX - minX));
    x = minX + randInt(state, span + 1);
  }

  f.x = clamp(Math.round(x), PLAY_LEFT, PLAY_RIGHT - w);
  state.floors.push(f);
}

function fillFloorsAhead(state: TowerState): void {
  const limitY = state.camY + FLOOR_LOOKAHEAD;
  while (state.highestGeneratedFloor * FLOOR_GAP < limitY) {
    spawnNextFloor(state);
  }
}

function cullFallenFloors(state: TowerState): void {
  const cullY = state.camY - FLOOR_CULL_OFFSET;
  let cut = 0;
  while (cut < state.floors.length && state.floors[cut].y < cullY) {
    state.floorPool.push(state.floors[cut]);
    cut++;
  }
  if (cut > 0) {
    const rem = state.floors.length - cut;
    for (let i = 0; i < rem; i++) {
      state.floors[i] = state.floors[i + cut];
    }
    state.floors.length = rem;
  }
}

function cashOutCombo(state: TowerState, events: TowerEvent[]): void {
  if (state.comboFloors <= 0) return;
  const bonus = state.comboFloors >= 4 ? state.comboFloors * state.comboFloors * 10 : 0;
  const label = comboLabelFor(state.comboFloors);
  if (bonus > 0 && label !== '') {
    state.comboBonusTotal += bonus;
    state.score = state.maxFloor * 10 + state.comboBonusTotal;
    if (state.score > state.best) state.best = state.score;
    events.push({
      type: 'combo',
      floors: state.comboFloors,
      chain: state.comboChain,
      bonus,
      label,
      x: state.player.x,
      y: state.player.y,
    });
  }
  state.comboFloors = 0;
  state.comboChain = 0;
  state.comboTimer = 0;
}

function executeJump(state: TowerState, events: TowerEvent[]): void {
  const p = state.player;
  const vy = computeJumpVy(p.vx);
  p.vy = vy;
  p.onGround = false;
  p.groundFloor = -1;
  p.coyoteTimer = 0;
  state.jumpBufferTimer = 0;

  if (Math.abs(p.vx) >= SPIN_JUMP_MIN_VX) {
    p.spinning = true;
    p.spinDir = p.vx >= 0 ? 1 : -1;
  } else {
    p.spinning = false;
    p.spinAngle = 0;
  }

  events.push({
    type: 'jump',
    x: p.x,
    y: p.y,
    spinning: p.spinning,
    vy,
  });
}

function updateHorizontalVelocity(state: TowerState, dt: number): void {
  const p = state.player;
  const move = state.input.move;

  if (move !== 0) {
    p.facing = move;
  }

  if (p.onGround) {
    if (move !== 0) {
      const target = move * MAX_RUN;
      const sameDir = p.vx * move > 0;
      if (sameDir && Math.abs(p.vx) > MAX_RUN) {
        const nextMag = Math.max(MAX_RUN, Math.abs(p.vx) - RUN_DECEL * dt);
        p.vx = move * nextMag;
      } else {
        const accel = sameDir ? RUN_ACCEL : RUN_DECEL + RUN_ACCEL * 0.5;
        if (p.vx < target) {
          p.vx = Math.min(target, p.vx + accel * dt);
        } else if (p.vx > target) {
          p.vx = Math.max(target, p.vx - accel * dt);
        }
      }
    } else if (p.vx > 0) {
      p.vx = Math.max(0, p.vx - RUN_DECEL * dt);
    } else if (p.vx < 0) {
      p.vx = Math.min(0, p.vx + RUN_DECEL * dt);
    }
    return;
  }

  // Airborne horizontal control: preserves excess speed from wall bounces.
  if (move !== 0) {
    const target = move * MAX_RUN;
    if (move > 0 && p.vx < target) {
      p.vx = Math.min(target, p.vx + AIR_ACCEL * dt);
    } else if (move < 0 && p.vx > target) {
      p.vx = Math.max(target, p.vx - AIR_ACCEL * dt);
    }
  } else if (p.vx > 0) {
    p.vx = Math.max(0, p.vx - AIR_DRAG * dt);
  } else if (p.vx < 0) {
    p.vx = Math.min(0, p.vx + AIR_DRAG * dt);
  }
}

function handleWalls(state: TowerState, events: TowerEvent[]): void {
  const p = state.player;
  const minX = PLAY_LEFT + PLAYER_HALF_W;
  const maxX = PLAY_RIGHT - PLAYER_HALF_W;

  if (p.x <= minX) {
    p.x = minX;
    if (p.vx < 0) {
      if (!p.onGround && Math.abs(p.vx) >= WALL_BOUNCE_MIN_VX) {
        p.vx = clamp(-p.vx * WALL_BOUNCE_MULT, -WALL_BOUNCE_MAX_VX, WALL_BOUNCE_MAX_VX);
        if (p.vy > WALL_BOUNCE_MIN_VY_FOR_BOOST) {
          p.vy = Math.min(WALL_BOUNCE_MAX_VY, Math.max(WALL_BOUNCE_MIN_BOOST_VY, p.vy + WALL_BOUNCE_BOOST_ADD));
        }
        p.spinning = true;
        p.spinDir = 1;
        p.facing = 1;
        events.push({ type: 'wallbounce', x: PLAY_LEFT, y: p.y, floor: state.lastFloor });
      } else {
        p.vx = 0;
      }
    }
  } else if (p.x >= maxX) {
    p.x = maxX;
    if (p.vx > 0) {
      if (!p.onGround && Math.abs(p.vx) >= WALL_BOUNCE_MIN_VX) {
        p.vx = clamp(-p.vx * WALL_BOUNCE_MULT, -WALL_BOUNCE_MAX_VX, WALL_BOUNCE_MAX_VX);
        if (p.vy > WALL_BOUNCE_MIN_VY_FOR_BOOST) {
          p.vy = Math.min(WALL_BOUNCE_MAX_VY, Math.max(WALL_BOUNCE_MIN_BOOST_VY, p.vy + WALL_BOUNCE_BOOST_ADD));
        }
        p.spinning = true;
        p.spinDir = -1;
        p.facing = -1;
        events.push({ type: 'wallbounce', x: PLAY_RIGHT, y: p.y, floor: state.lastFloor });
      } else {
        p.vx = 0;
      }
    }
  }
}

function handleLanding(state: TowerState, f: Floor, events: TowerEvent[]): void {
  const p = state.player;
  p.y = f.y;
  p.vy = 0;
  p.onGround = true;
  p.groundFloor = f.index;
  p.coyoteTimer = COYOTE_TIME;
  p.spinning = false;
  p.spinAngle = 0;

  const delta = f.index - state.lastFloor;
  if (delta >= 2) {
    state.comboFloors += delta;
    state.comboChain += 1;
    state.comboTimer = COMBO_WINDOW;
  } else {
    cashOutCombo(state, events);
  }

  state.lastFloor = f.index;
  if (f.index > state.maxFloor) {
    state.maxFloor = f.index;
    if (!state.scrollActive && state.maxFloor >= SCROLL_START_FLOOR) {
      state.scrollActive = true;
      state.scrollSpeed = scrollSpeedForTier(state.speedTier);
    }
  }

  const nextTheme = themeForFloor(f.index);
  if (nextTheme !== state.themeIndex) {
    state.themeIndex = nextTheme;
    events.push({ type: 'theme', themeIndex: nextTheme, floor: f.index });
  }

  state.score = state.maxFloor * 10 + state.comboBonusTotal;
  if (state.score > state.best) state.best = state.score;

  events.push({
    type: 'land',
    floor: f.index,
    delta,
    isMilestone: f.isMilestone,
    x: p.x,
    y: p.y,
  });
}

function checkAutoJump(state: TowerState): void {
  const input = state.input;
  const p = state.player;
  if (!input.autoJump || !p.onGround || input.move === 0 || state.jumpBufferTimer > 0) return;

  if (Math.abs(p.vx) >= AUTO_JUMP_MIN_VX) {
    state.jumpBufferTimer = JUMP_BUFFER_TIME;
    return;
  }

  const floor = findFloor(state, p.groundFloor);
  if (floor === null) return;

  if (input.move > 0 && floor.x + floor.w - p.x <= AUTO_JUMP_EDGE_PX) {
    state.jumpBufferTimer = JUMP_BUFFER_TIME;
  } else if (input.move < 0 && p.x - floor.x <= AUTO_JUMP_EDGE_PX) {
    state.jumpBufferTimer = JUMP_BUFFER_TIME;
  }
}

// ------------------------------ public API --------------------------------

export function newGame(seed?: number, best?: number): TowerState {
  const floorPool: Floor[] = [];
  for (let i = 0; i < FLOOR_POOL_CAP; i++) {
    floorPool.push({ index: 0, y: 0, x: PLAY_LEFT, w: PLAY_W, isMilestone: false, themeIndex: 0 });
  }

  const state: TowerState = {
    phase: 'ready',
    player: {
      x: TOWER_W * 0.5,
      y: 0,
      vx: 0,
      vy: 0,
      onGround: true,
      groundFloor: 0,
      facing: 1,
      coyoteTimer: COYOTE_TIME,
      spinning: false,
      spinAngle: 0,
      spinDir: 1,
    },
    input: {
      move: 0,
      jumpHeld: false,
      autoJump: false,
    },
    jumpBufferTimer: 0,
    startEmitted: false,
    floors: [],
    floorPool,
    highestGeneratedFloor: -1,
    camY: START_CAM_Y,
    scrollActive: false,
    scrollTimer: 0,
    speedTier: 0,
    scrollSpeed: 0,
    maxFloor: 0,
    lastFloor: 0,
    themeIndex: 0,
    comboFloors: 0,
    comboChain: 0,
    comboTimer: 0,
    comboBonusTotal: 0,
    score: 0,
    best: best ?? 0,
    time: 0,
    deadT: 0,
    seed: seed ?? 0,
    rng: (seed ?? 0) >>> 0,
    seeded: seed !== undefined,
  };

  fillFloorsAhead(state);
  return state;
}

export function restart(state: TowerState, seed?: number): void {
  const useSeed = seed !== undefined ? seed : state.seeded ? state.seed : undefined;
  Object.assign(state, newGame(useSeed, state.best));
}

export function setInput(state: TowerState, input: Partial<TowerInput>): void {
  if (input.move !== undefined) {
    state.input.move = input.move;
  }
  if (input.jumpHeld !== undefined) {
    if (input.jumpHeld && !state.input.jumpHeld && state.phase !== 'dead') {
      state.jumpBufferTimer = JUMP_BUFFER_TIME;
      if (state.phase === 'ready') state.phase = 'play';
    }
    state.input.jumpHeld = input.jumpHeld;
  }
  if (input.autoJump !== undefined) {
    state.input.autoJump = input.autoJump;
  }
  if (state.phase === 'ready' && state.input.move !== 0) {
    state.phase = 'play';
  }
}

export function triggerJump(state: TowerState, events?: TowerEvent[]): boolean {
  if (state.phase === 'dead') return false;
  if (state.phase === 'ready') {
    state.phase = 'play';
  }
  state.jumpBufferTimer = JUMP_BUFFER_TIME;

  if (events !== undefined) {
    if (!state.startEmitted) {
      state.startEmitted = true;
      events.push({ type: 'start' });
    }
    if (state.player.onGround || state.player.coyoteTimer > 0) {
      executeJump(state, events);
    }
  }
  return true;
}

export function step(state: TowerState, dt: number, events: TowerEvent[]): void {
  dt = Math.min(Math.max(0, dt), MAX_DT);
  state.time += dt;

  if (state.phase === 'ready') {
    if (state.input.move !== 0 || state.input.jumpHeld || state.jumpBufferTimer > 0) {
      state.phase = 'play';
    } else {
      return;
    }
  }

  if (state.phase === 'dead') {
    state.deadT += dt;
    if (state.player.y > state.camY - VIEW_H * 0.4) {
      fall(state.player, dt);
    }
    return;
  }

  // ---------- phase === 'play' ----------
  if (!state.startEmitted) {
    state.startEmitted = true;
    events.push({ type: 'start' });
  }

  // 1. Combo window tick
  if (state.comboFloors > 0) {
    state.comboTimer -= dt;
    if (state.comboTimer <= 0) {
      cashOutCombo(state, events);
    }
  }

  // 2. Auto-jump & jump buffer check before motion
  checkAutoJump(state);
  if (state.jumpBufferTimer > 0 && (state.player.onGround || state.player.coyoteTimer > 0)) {
    executeJump(state, events);
  }

  if (state.jumpBufferTimer > 0) {
    state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - dt);
  }
  if (!state.player.onGround && state.player.coyoteTimer > 0) {
    state.player.coyoteTimer = Math.max(0, state.player.coyoteTimer - dt);
  }

  // 3. Horizontal movement & wall bounce
  updateHorizontalVelocity(state, dt);
  state.player.x += state.player.vx * dt;
  handleWalls(state, events);

  // 4. Verify ground footing after horizontal step
  if (state.player.onGround) {
    const gf = findFloor(state, state.player.groundFloor);
    if (
      gf === null ||
      state.player.x + FOOT_HALF_W < gf.x ||
      state.player.x - FOOT_HALF_W > gf.x + gf.w
    ) {
      state.player.onGround = false;
      state.player.groundFloor = -1;
      state.player.coyoteTimer = COYOTE_TIME;
    }
  }

  // 5. Vertical integration & floor landing
  if (!state.player.onGround) {
    const prevY = state.player.y;
    fall(state.player, dt);

    if (state.player.spinning) {
      state.player.spinAngle += state.player.spinDir * SPIN_SPEED * dt;
    }

    if (state.player.vy <= 0) {
      let landedFloor: Floor | null = null;
      for (let i = 0; i < state.floors.length; i++) {
        const f = state.floors[i];
        if (
          prevY >= f.y - 2 &&
          state.player.y <= f.y &&
          state.player.x + FOOT_HALF_W >= f.x &&
          state.player.x - FOOT_HALF_W <= f.x + f.w
        ) {
          if (landedFloor === null || f.y > landedFloor.y) {
            landedFloor = f;
          }
        }
      }
      if (landedFloor !== null) {
        handleLanding(state, landedFloor, events);
        if (state.jumpBufferTimer > 0) {
          executeJump(state, events);
        }
      }
    }
  }

  // 6. Camera scroll, speed-up tiers, floor spawn & cull
  if (state.scrollActive) {
    state.scrollTimer += dt;
    const nextTier = Math.floor(state.scrollTimer / SCROLL_TIER_INTERVAL);
    if (nextTier > state.speedTier) {
      state.speedTier = nextTier;
      state.scrollSpeed = scrollSpeedForTier(state.speedTier);
      events.push({ type: 'speedup', tier: state.speedTier, speed: state.scrollSpeed });
    } else {
      state.scrollSpeed = scrollSpeedForTier(state.speedTier);
    }

    state.camY += state.scrollSpeed * dt;
    const followTarget = state.player.y - VIEW_H * 0.44;
    if (followTarget > state.camY) {
      state.camY += (followTarget - state.camY) * Math.min(1, 8 * dt);
    }
    const hardMinCam = state.player.y - VIEW_H * 0.78;
    if (hardMinCam > state.camY) {
      state.camY = hardMinCam;
    }

    cullFallenFloors(state);
  } else {
    state.scrollSpeed = 0;
    const followTarget = Math.max(START_CAM_Y, state.player.y - VIEW_H * 0.48);
    state.camY += (followTarget - state.camY) * Math.min(1, 8 * dt);
  }

  fillFloorsAhead(state);

  // 7. Death check below camera bottom threshold
  if (state.scrollActive && state.player.y < state.camY - DEATH_OFFSET) {
    cashOutCombo(state, events);
    state.phase = 'dead';
    state.deadT = 0;
    events.push({
      type: 'die',
      floor: state.maxFloor,
      score: state.score,
      x: state.player.x,
      y: state.player.y,
    });
  }
}
