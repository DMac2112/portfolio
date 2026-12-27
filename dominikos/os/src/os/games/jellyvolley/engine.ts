// Jelly Volley — pure deterministic fixed-timestep beach-volleyball simulation.
// ZERO DOM, ZERO React, ZERO window/document/performance, ZERO Math.random when seeded (32-bit LCG).

// -------------------------------- constants -------------------------------

export const WORLD_W = 900;
export const WORLD_H = 500;
export const FLOOR_Y = 446;

export const NET_X = 450;
export const NET_HALF_W = 6;
export const NET_TOP_Y = 342;
export const NET_H = FLOOR_Y - NET_TOP_Y; // 104

export const FIXED_DT = 1 / 120;
export const MAX_DT = 0.05;

export const POINTS_TO_WIN = 11;
export const MAX_TOUCHES = 3;

export const SERVE_WAIT_S = 0.72;
export const POINT_WAIT_S = 1.05;

export const JELLY_R = 44;
export const JELLY_SPEED = 365;
export const JELLY_ACCEL = 2600;
export const JELLY_DECEL = 2400;
export const JELLY_JUMP_VY = -595;
export const JELLY_GRAVITY = 1520;
export const SQUASH_STIFFNESS = 220;
export const SQUASH_DAMPING = 14;

export const LEFT_MIN_X = JELLY_R + 4; // 48
export const LEFT_MAX_X = NET_X - NET_HALF_W - JELLY_R - 2; // 398
export const LEFT_START_X = 225;

export const RIGHT_MIN_X = NET_X + NET_HALF_W + JELLY_R + 2; // 502
export const RIGHT_MAX_X = WORLD_W - JELLY_R - 4; // 852
export const RIGHT_START_X = 675;

export const SERVE_BALL_Y = 225;

export const BALL_R = 22;
export const BALL_GRAVITY = 720;
export const BALL_MIN_HIT_SPEED = 360;
export const BALL_BASE_HIT_SPEED = 540;
export const BALL_MAX_SPEED = 695;

export const RALLY_RAMP_START = 4;
export const RALLY_STEP_MULT = 0.032;
export const RALLY_MAX_MULT = 1.42;

export const TOUCH_COOLDOWN_S = 0.09;

// ---------------------------------- types ---------------------------------

export type GameMode = 'cpu' | 'pvp';
export type CpuLevel = 'easy' | 'medium' | 'hard';
export type Phase = 'serve' | 'play' | 'point' | 'match_over';
export type PointReason = 'floor' | 'four_touches';

export interface PlayerInput {
  move: number;
  jump: boolean;
}

export interface JellyState {
  id: 0 | 1;
  x: number;
  y: number;
  vx: number;
  vy: number;
  grounded: boolean;
  squash: number;
  squashVel: number;
  touchCooldown: number;
  happyT: number;
  surprisedT: number;
  score: number;
}

export interface BallState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  spin: number;
  lastTouchSide: -1 | 0 | 1;
}

export interface CpuBrain {
  thinkTimer: number;
  targetX: number;
  wantJump: boolean;
  aimOffset: number;
}

export interface JellyVolleyState {
  mode: GameMode;
  cpuLevel: CpuLevel;
  phase: Phase;
  phaseTimer: number;
  firstServe: boolean;
  server: 0 | 1;
  pointWinner: -1 | 0 | 1;
  pointReason: PointReason | null;
  matchWinner: -1 | 0 | 1;
  jellies: [JellyState, JellyState];
  inputs: [PlayerInput, PlayerInput];
  ball: BallState;
  sideTouches: number;
  touchSide: -1 | 0 | 1;
  rallyHits: number;
  bestRally: number;
  rallySpeedMult: number;
  netRipple: number;
  netRippleDir: number;
  animTime: number;
  accum: number;
  cpu: CpuBrain;
  seed: number;
  rng: number;
  seeded: boolean;
}

export type JellyVolleyEvent =
  | { type: 'jump'; side: 0 | 1; x: number; y: number }
  | { type: 'land'; side: 0 | 1; x: number; impactVy: number }
  | { type: 'touch'; side: 0 | 1; count: number; x: number; y: number; speed: number; rallyHits: number }
  | { type: 'net'; x: number; y: number; speed: number }
  | { type: 'wall'; x: number; y: number }
  | { type: 'serve_drop'; server: 0 | 1 }
  | { type: 'point'; winner: 0 | 1; reason: PointReason; scores: [number, number]; x: number; y: number }
  | { type: 'match_over'; winner: 0 | 1; scores: [number, number]; bestRally: number };

// ---------------------------- internal scratch ----------------------------

// Reused synchronously inside step() to keep step() completely allocation-free.
const _landingScratch = { x: 0, time: 0 };

// --------------------------------- helpers --------------------------------

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function rand01(s: JellyVolleyState): number {
  if (!s.seeded) return Math.random();
  s.rng = (Math.imul(s.rng, 1664525) + 1013904223) >>> 0;
  return s.rng / 4294967296;
}

function makeJelly(id: 0 | 1): JellyState {
  return {
    id,
    x: id === 0 ? LEFT_START_X : RIGHT_START_X,
    y: FLOOR_Y,
    vx: 0,
    vy: 0,
    grounded: true,
    squash: 0,
    squashVel: 0,
    touchCooldown: 0,
    happyT: 0,
    surprisedT: 0,
    score: 0,
  };
}

function resetJellyForServe(j: JellyState, resetScore: boolean): void {
  j.x = j.id === 0 ? LEFT_START_X : RIGHT_START_X;
  j.y = FLOOR_Y;
  j.vx = 0;
  j.vy = 0;
  j.grounded = true;
  j.squash = 0;
  j.squashVel = 0;
  j.touchCooldown = 0;
  j.surprisedT = 0;
  if (resetScore) {
    j.happyT = 0;
    j.score = 0;
  }
}

function resetForServe(s: JellyVolleyState): void {
  s.phase = 'serve';
  s.phaseTimer = SERVE_WAIT_S;
  s.firstServe = false;
  s.pointWinner = -1;
  s.pointReason = null;
  s.sideTouches = 0;
  s.touchSide = -1;
  s.rallyHits = 0;
  s.rallySpeedMult = 1;

  resetJellyForServe(s.jellies[0], false);
  resetJellyForServe(s.jellies[1], false);

  s.ball.x = s.server === 0 ? LEFT_START_X : RIGHT_START_X;
  s.ball.y = SERVE_BALL_Y;
  s.ball.vx = 0;
  s.ball.vy = 0;
  s.ball.spin = 0;
  s.ball.lastTouchSide = -1;

  s.cpu.thinkTimer = 0;
  s.cpu.targetX = RIGHT_START_X;
  s.cpu.wantJump = false;
  s.cpu.aimOffset = 0;
}

function computeLandingScalar(s: JellyVolleyState, targetY: number): void {
  const b = s.ball;
  const g = BALL_GRAVITY * (1 + (s.rallySpeedMult - 1) * 0.45);
  const dy = b.y - targetY;
  let t = 0;

  if (b.y >= targetY && b.vy >= 0) {
    t = 0;
  } else {
    const disc = b.vy * b.vy - 2 * g * dy;
    if (disc <= 0) {
      t = Math.max(0, -b.vy / g);
    } else {
      t = Math.max(0, (-b.vy + Math.sqrt(disc)) / g);
    }
  }

  const minX = BALL_R;
  const maxX = WORLD_W - BALL_R;
  let x = b.x + b.vx * t;
  if (x < minX) {
    x = minX + (minX - x) * 0.88;
    if (x > maxX) x = maxX;
  } else if (x > maxX) {
    x = maxX - (x - maxX) * 0.88;
    if (x < minX) x = minX;
  }

  _landingScratch.x = x;
  _landingScratch.time = t;
}

function writeBotInput(
  s: JellyVolleyState,
  side: 0 | 1,
  level: CpuLevel,
  brain: CpuBrain,
  dt: number,
  out: PlayerInput,
): void {
  const j = s.jellies[side];
  const minX = side === 0 ? LEFT_MIN_X : RIGHT_MIN_X;
  const maxX = side === 0 ? LEFT_MAX_X : RIGHT_MAX_X;
  const homeX = side === 0 ? LEFT_START_X : RIGHT_START_X;
  const outward = side === 0 ? -1 : 1;

  if (s.phase === 'serve' && s.firstServe && side === s.server) {
    brain.thinkTimer += dt;
    if (brain.thinkTimer >= 0.05) {
      brain.thinkTimer = 0;
      out.move = side === 0 ? 0.45 : -0.45;
      out.jump = false;
    } else {
      out.move = 0;
      out.jump = false;
    }
    return;
  }

  if (s.phase !== 'play') {
    brain.targetX = homeX;
    brain.wantJump = false;
    out.move = 0;
    out.jump = false;
    return;
  }

  const b = s.ball;
  const onMySide = side === 0 ? b.x < NET_X : b.x >= NET_X;
  const headingToMe = side === 0 ? b.vx < -35 : b.vx > 35;

  const thinkInterval = level === 'easy' ? 0.18 : level === 'medium' ? 0.08 : 0.025;
  const maxSpeedRatio = level === 'easy' ? 0.72 : level === 'medium' ? 0.90 : 1.0;
  const jitterAmp = level === 'easy' ? 42 : level === 'medium' ? 16 : 5;

  brain.thinkTimer -= dt;
  if (brain.thinkTimer <= 0) {
    brain.thinkTimer += thinkInterval;
    if (brain.thinkTimer < 0) brain.thinkTimer = thinkInterval;
    brain.aimOffset = (rand01(s) * 2 - 1) * jitterAmp;
    brain.wantJump = false;

    if (onMySide || headingToMe) {
      const targetY = FLOOR_Y - JELLY_R - BALL_R * 0.45;
      computeLandingScalar(s, targetY);
      const predX = _landingScratch.x;
      const predTime = _landingScratch.time;
      const predOnMySide = side === 0 ? predX < NET_X + 12 : predX > NET_X - 12;

      if (onMySide || predOnMySide) {
        let driveOffset = 0;
        if (level === 'medium') {
          driveOffset = outward * 18;
        } else if (level === 'hard') {
          const highTouch = s.touchSide === side && s.sideTouches >= 1;
          driveOffset = outward * (highTouch ? 28 : 22);
        }

        if (j.touchCooldown > 0 && !onMySide) {
          brain.targetX = homeX;
        } else {
          brain.targetX = clamp(predX + driveOffset + brain.aimOffset, minX, maxX);
        }

        if (level === 'easy') {
          if (
            onMySide &&
            j.grounded &&
            Math.abs(b.x - j.x) < 52 &&
            b.y > 260 &&
            b.y < 365 &&
            b.vy > 40 &&
            rand01(s) < 0.35
          ) {
            brain.wantJump = true;
          }
        } else if (level === 'medium') {
          if (
            onMySide &&
            j.grounded &&
            Math.abs(b.x - NET_X) < 165 &&
            Math.abs(b.x - j.x) < 56 &&
            b.y >= 245 &&
            b.y <= 325 &&
            b.vy > -40
          ) {
            brain.wantJump = true;
          }
        } else {
          const nearNetSpike =
            onMySide &&
            j.grounded &&
            Math.abs(b.x - NET_X) < 160 &&
            Math.abs(b.x - j.x) < 48 &&
            b.y >= 245 &&
            b.y <= 325 &&
            b.vy > -30;
          const emergencySave =
            onMySide &&
            j.grounded &&
            b.vy > 180 &&
            predTime < 0.16 &&
            Math.abs(predX - j.x) < 42 &&
            b.y < 380;
          if (nearNetSpike || emergencySave) {
            brain.wantJump = true;
          }
        }
      } else {
        const readyX = side === 0 ? 240 : 660;
        brain.targetX = clamp(readyX + brain.aimOffset * 0.5, minX, maxX);
      }
    } else {
      const readyX = level === 'easy' ? homeX : side === 0 ? 245 : 655;
      brain.targetX = clamp(readyX + brain.aimOffset * 0.4, minX, maxX);
    }
  }

  const diff = brain.targetX - j.x;
  const deadzone = level === 'hard' ? 4 : 8;
  if (Math.abs(diff) <= deadzone) {
    out.move = 0;
  } else {
    const raw = clamp(diff / 28, -1, 1);
    out.move = raw * maxSpeedRatio;
  }
  out.jump = brain.wantJump;
  if (brain.wantJump) brain.wantJump = false;
}

function stepJelly(
  j: JellyState,
  moveInput: number,
  jumpInput: boolean,
  dt: number,
  events: JellyVolleyEvent[],
): void {
  const minX = j.id === 0 ? LEFT_MIN_X : RIGHT_MIN_X;
  const maxX = j.id === 0 ? LEFT_MAX_X : RIGHT_MAX_X;

  const move = clamp(moveInput, -1, 1);
  const targetVx = move * JELLY_SPEED;

  if (Math.abs(move) > 0.01) {
    if (j.vx < targetVx) {
      j.vx = Math.min(targetVx, j.vx + JELLY_ACCEL * dt);
    } else if (j.vx > targetVx) {
      j.vx = Math.max(targetVx, j.vx - JELLY_ACCEL * dt);
    }
  } else {
    if (j.vx > 0) {
      j.vx = Math.max(0, j.vx - JELLY_DECEL * dt);
    } else if (j.vx < 0) {
      j.vx = Math.min(0, j.vx + JELLY_DECEL * dt);
    }
  }

  j.x += j.vx * dt;
  if (j.x <= minX) {
    j.x = minX;
    if (j.vx < 0) j.vx = 0;
  } else if (j.x >= maxX) {
    j.x = maxX;
    if (j.vx > 0) j.vx = 0;
  }

  if (jumpInput && j.grounded) {
    j.vy = JELLY_JUMP_VY;
    j.grounded = false;
    j.squash = Math.min(j.squash, -0.14);
    j.squashVel = -2.8;
    events.push({ type: 'jump', side: j.id, x: j.x, y: j.y });
  }

  if (!j.grounded) {
    j.vy += JELLY_GRAVITY * dt;
    j.y += j.vy * dt;
    if (j.y >= FLOOR_Y) {
      const impactVy = j.vy > 0 ? j.vy : 0;
      j.y = FLOOR_Y;
      j.vy = 0;
      j.grounded = true;
      j.squash = Math.min(0.4, j.squash + clamp(impactVy / 1450, 0.14, 0.34));
      j.squashVel += 1.6;
      events.push({ type: 'land', side: j.id, x: j.x, impactVy });
    }
  }
}

function stepSquashSpring(j: JellyState, dt: number): void {
  const acc = -SQUASH_STIFFNESS * j.squash - SQUASH_DAMPING * j.squashVel;
  j.squashVel += acc * dt;
  j.squash = clamp(j.squash + j.squashVel * dt, -0.36, 0.42);
}

function awardPoint(
  s: JellyVolleyState,
  winner: 0 | 1,
  reason: PointReason,
  events: JellyVolleyEvent[],
): void {
  s.jellies[winner].score += 1;
  s.server = winner;
  s.pointWinner = winner;
  s.pointReason = reason;
  s.jellies[winner].happyT = 1.0;

  const scores: [number, number] = [s.jellies[0].score, s.jellies[1].score];
  events.push({
    type: 'point',
    winner,
    reason,
    scores,
    x: s.ball.x,
    y: s.ball.y,
  });

  if (s.jellies[winner].score >= POINTS_TO_WIN) {
    s.phase = 'match_over';
    s.phaseTimer = 0;
    s.matchWinner = winner;
    events.push({
      type: 'match_over',
      winner,
      scores,
      bestRally: s.bestRally,
    });
  } else {
    s.phase = 'point';
    s.phaseTimer = POINT_WAIT_S;
  }
}

function resolveJellyCollision(
  s: JellyVolleyState,
  j: JellyState,
  events: JellyVolleyEvent[],
): boolean {
  const b = s.ball;
  let nx = 0;
  let ny = -1;
  let hit = false;
  let strictlyBelowMidline = false;

  if (b.y <= j.y + 8) {
    const dx = b.x - j.x;
    const dy = b.y - j.y;
    const dist = Math.hypot(dx, dy);
    if (dist < JELLY_R + BALL_R) {
      hit = true;
      strictlyBelowMidline = dy > 0;
      if (dist < 1e-4) {
        nx = 0;
        ny = -1;
      } else {
        nx = dx / dist;
        ny = dy / dist;
      }
      b.x = j.x + nx * (JELLY_R + BALL_R + 0.5);
      b.y = j.y + ny * (JELLY_R + BALL_R + 0.5);
    }
  } else {
    const cx = clamp(b.x, j.x - JELLY_R, j.x + JELLY_R);
    const cy = j.y;
    const dx = b.x - cx;
    const dy = b.y - cy;
    const dist = Math.hypot(dx, dy);
    if (dist < BALL_R) {
      hit = true;
      strictlyBelowMidline = true;
      if (dist < 1e-4) {
        nx = 0;
        ny = 1;
      } else {
        nx = dx / dist;
        ny = dy / dist;
      }
      b.x = cx + nx * (BALL_R + 0.5);
      b.y = cy + ny * (BALL_R + 0.5);
    }
  }

  if (!hit) return false;
  if (j.touchCooldown > 0) return false;

  j.touchCooldown = TOUCH_COOLDOWN_S;

  if (s.touchSide === j.id) {
    s.sideTouches += 1;
  } else {
    s.touchSide = j.id;
    s.sideTouches = 1;
  }

  if (s.sideTouches > MAX_TOUCHES) {
    j.squash = Math.min(0.4, j.squash + 0.22);
    j.squashVel += 1.5;
    j.surprisedT = 0.25;
    const opponent = (1 - j.id) as 0 | 1;
    awardPoint(s, opponent, 'four_touches', events);
    return true;
  }

  s.rallyHits += 1;
  if (s.rallyHits > s.bestRally) s.bestRally = s.rallyHits;
  s.rallySpeedMult = Math.min(
    RALLY_MAX_MULT,
    1 + Math.max(0, s.rallyHits - RALLY_RAMP_START) * RALLY_STEP_MULT,
  );

  let launchNx = nx;
  let launchNy = ny;
  if (!strictlyBelowMidline && launchNy > -0.32) {
    launchNy = -0.32;
    const horiz = Math.sqrt(1 - launchNy * launchNy);
    launchNx = nx < 0 ? -horiz : nx > 0 ? horiz : 0;
    if (launchNx === 0) launchNy = -1;
  }

  if (s.rallyHits >= 24) {
    // Late in epic rallies, drive sharper angled shots into open court so rallies always resolve cleanly
    const over = Math.min(1, (s.rallyHits - 24) / 20);
    const opp = s.jellies[1 - j.id];
    const oppMid = j.id === 0 ? RIGHT_START_X : LEFT_START_X;
    const nudgeDir = opp.x < oppMid ? 1 : opp.x > oppMid ? -1 : (j.id === 0 ? 1 : -1);
    launchNx = clamp(launchNx + nudgeDir * (0.22 + over * 0.28), -0.94, 0.94);
    const rem = Math.sqrt(Math.max(0.08, 1 - launchNx * launchNx));
    launchNy = launchNy < 0 ? -Math.max(0.32, rem * (1 - over * 0.25)) : rem;
    const nLen = Math.hypot(launchNx, launchNy);
    launchNx /= nLen;
    launchNy /= nLen;
  }

  const lateBoost = s.rallyHits >= 24 ? 1 + Math.min(0.24, (s.rallyHits - 24) * 0.012) : 1;
  let vx = launchNx * BALL_BASE_HIT_SPEED * s.rallySpeedMult * lateBoost + j.vx * 0.42;
  let vy = launchNy * BALL_BASE_HIT_SPEED * s.rallySpeedMult * lateBoost + j.vy * 0.34;
  let speed = Math.hypot(vx, vy);
  const minSpd = BALL_MIN_HIT_SPEED * s.rallySpeedMult;
  const maxSpd = BALL_MAX_SPEED * s.rallySpeedMult * lateBoost;

  if (speed < 1e-4) {
    vx = 0;
    vy = -minSpd;
    speed = minSpd;
  } else if (speed < minSpd) {
    const scale = minSpd / speed;
    vx *= scale;
    vy *= scale;
    speed = minSpd;
  } else if (speed > maxSpd) {
    const scale = maxSpd / speed;
    vx *= scale;
    vy *= scale;
    speed = maxSpd;
  }

  b.vx = vx;
  b.vy = vy;
  b.spin = clamp((b.vx - j.vx) * 0.018, -14, 14);
  j.squash = Math.min(0.4, j.squash + 0.22);
  j.squashVel += 1.5;
  j.surprisedT = 0.25;
  b.lastTouchSide = j.id;

  events.push({
    type: 'touch',
    side: j.id,
    count: s.sideTouches,
    x: b.x,
    y: b.y,
    speed,
    rallyHits: s.rallyHits,
  });

  return false;
}

function resolveNetCollision(
  s: JellyVolleyState,
  events: JellyVolleyEvent[],
  emitEvents: boolean,
): void {
  const b = s.ball;
  const cx = NET_X;
  const cy = clamp(b.y, NET_TOP_Y, FLOOR_Y);
  const dx = b.x - cx;
  const dy = b.y - cy;
  const dist = Math.hypot(dx, dy);
  const minDist = BALL_R + NET_HALF_W;

  if (dist >= minDist) return;

  let nx = 0;
  let ny = -1;
  if (dist >= 1e-4) {
    nx = dx / dist;
    ny = dy / dist;
  }

  b.x = cx + nx * (minDist + 0.5);
  b.y = cy + ny * (minDist + 0.5);

  const vn = b.vx * nx + b.vy * ny;
  if (vn < 0) {
    b.vx -= (1 + 0.78) * vn * nx;
    b.vy -= (1 + 0.78) * vn * ny;
  }

  if (cy <= NET_TOP_Y + 1 && Math.abs(b.vx) < 28) {
    b.vx += b.lastTouchSide === 0 ? 48 : -48;
  }

  if (emitEvents) {
    s.netRipple = 1;
    s.netRippleDir = b.vx >= 0 ? 1 : -1;
    const speed = Math.hypot(b.vx, b.vy);
    events.push({ type: 'net', x: cx, y: cy, speed });
  }
}

function resolveWallAndCeiling(
  s: JellyVolleyState,
  events: JellyVolleyEvent[],
  emitEvents: boolean,
): void {
  const b = s.ball;
  if (b.x < BALL_R) {
    b.x = BALL_R;
    if (b.vx < 0) {
      b.vx = -b.vx * 0.88;
      if (emitEvents) events.push({ type: 'wall', x: b.x, y: b.y });
    }
  } else if (b.x > WORLD_W - BALL_R) {
    b.x = WORLD_W - BALL_R;
    if (b.vx > 0) {
      b.vx = -b.vx * 0.88;
      if (emitEvents) events.push({ type: 'wall', x: b.x, y: b.y });
    }
  }

  if (b.y < BALL_R + 6) {
    b.y = BALL_R + 6;
    if (b.vy < 0) {
      b.vy = -b.vy * 0.72;
    }
  }
}

function stepFixed(s: JellyVolleyState, dt: number, events: JellyVolleyEvent[]): void {
  s.animTime += dt;
  if (s.netRipple > 0) {
    s.netRipple = Math.max(0, s.netRipple - dt * 3.8);
  }

  for (let i = 0; i < 2; i++) {
    const j = s.jellies[i];
    if (j.touchCooldown > 0) j.touchCooldown = Math.max(0, j.touchCooldown - dt);
    if (j.happyT > 0) j.happyT = Math.max(0, j.happyT - dt);
    if (j.surprisedT > 0) j.surprisedT = Math.max(0, j.surprisedT - dt);
  }

  if (s.mode === 'cpu' && (s.phase === 'serve' || s.phase === 'play')) {
    writeBotInput(s, 1, s.cpuLevel, s.cpu, dt, s.inputs[1]);
  }

  if (s.phase === 'match_over') {
    stepJelly(s.jellies[0], 0, false, dt, events);
    stepJelly(s.jellies[1], 0, false, dt, events);
    stepSquashSpring(s.jellies[0], dt);
    stepSquashSpring(s.jellies[1], dt);
    return;
  }

  if (s.phase === 'point') {
    stepJelly(s.jellies[0], 0, false, dt, events);
    stepJelly(s.jellies[1], 0, false, dt, events);
    stepSquashSpring(s.jellies[0], dt);
    stepSquashSpring(s.jellies[1], dt);

    s.ball.vy += BALL_GRAVITY * dt;
    s.ball.x += s.ball.vx * dt;
    s.ball.y += s.ball.vy * dt;
    s.ball.rot += s.ball.spin * dt;

    resolveNetCollision(s, events, false);
    resolveWallAndCeiling(s, events, false);

    if (s.ball.y + BALL_R >= FLOOR_Y) {
      s.ball.y = FLOOR_Y - BALL_R;
      if (s.ball.vy > 0) {
        s.ball.vy = Math.abs(s.ball.vy) > 45 ? -s.ball.vy * 0.48 : 0;
      }
      s.ball.vx *= 0.85;
      s.ball.spin *= 0.82;
    }

    s.phaseTimer -= dt;
    if (s.phaseTimer <= 0) {
      resetForServe(s);
    }
    return;
  }

  // 'serve' or 'play': active jelly controls
  stepJelly(s.jellies[0], s.inputs[0].move, s.inputs[0].jump, dt, events);
  stepJelly(s.jellies[1], s.inputs[1].move, s.inputs[1].jump, dt, events);
  stepSquashSpring(s.jellies[0], dt);
  stepSquashSpring(s.jellies[1], dt);

  if (s.phase === 'serve') {
    s.ball.x = s.server === 0 ? LEFT_START_X : RIGHT_START_X;
    s.ball.y = SERVE_BALL_Y;
    s.ball.vx = 0;
    s.ball.vy = 0;

    if (s.firstServe) {
      s.phaseTimer = SERVE_WAIT_S;
      const inp0 = s.inputs[0];
      const inp1 = s.inputs[1];
      const p0Active = Math.abs(inp0.move) > 0.12 || inp0.jump;
      const p1Active =
        (s.mode === 'pvp' || s.server === 1) &&
        (Math.abs(inp1.move) > 0.12 || inp1.jump);
      if (p0Active || p1Active) {
        s.firstServe = false;
        s.phase = 'play';
        s.phaseTimer = 0;
        events.push({ type: 'serve_drop', server: s.server });
      }
      return;
    }

    s.phaseTimer -= dt;
    const serverInp = s.inputs[s.server];
    const serveElapsed = SERVE_WAIT_S - s.phaseTimer;
    const earlyDrop = serveElapsed >= 0.15 && (Math.abs(serverInp.move) > 0.15 || serverInp.jump);
    if (s.phaseTimer <= 0 || earlyDrop) {
      s.phase = 'play';
      s.phaseTimer = 0;
      s.ball.vx = 0;
      s.ball.vy = 0;
      events.push({ type: 'serve_drop', server: s.server });
    }
    return;
  }

  // 'play' phase ball integration & collisions
  const rallyGravity = BALL_GRAVITY * (1 + (s.rallySpeedMult - 1) * 0.45);
  s.ball.vy += rallyGravity * dt;
  s.ball.x += s.ball.vx * dt;
  s.ball.y += s.ball.vy * dt;
  s.ball.rot += s.ball.spin * dt;

  if (resolveJellyCollision(s, s.jellies[0], events)) {
    if (s.ball.y + BALL_R >= FLOOR_Y) s.ball.y = FLOOR_Y - BALL_R;
    return;
  }
  if (resolveJellyCollision(s, s.jellies[1], events)) {
    if (s.ball.y + BALL_R >= FLOOR_Y) s.ball.y = FLOOR_Y - BALL_R;
    return;
  }

  resolveNetCollision(s, events, true);
  resolveWallAndCeiling(s, events, true);

  if (s.touchSide !== -1) {
    if (
      (s.touchSide === 0 && s.ball.x > NET_X + BALL_R) ||
      (s.touchSide === 1 && s.ball.x < NET_X - BALL_R)
    ) {
      s.sideTouches = 0;
      s.touchSide = -1;
    }
  }

  if (s.ball.y + BALL_R >= FLOOR_Y) {
    s.ball.y = FLOOR_Y - BALL_R;
    if (s.ball.vy > 0) s.ball.vy = -s.ball.vy * 0.48;
    s.ball.vx *= 0.82;
    const winner: 0 | 1 = s.ball.x < NET_X ? 1 : 0;
    awardPoint(s, winner, 'floor', events);
  }
}

// ------------------------------- public API -------------------------------

export function createGame(opts?: {
  mode?: GameMode;
  cpuLevel?: CpuLevel;
  seed?: number;
}): JellyVolleyState {
  const mode: GameMode = opts?.mode ?? 'cpu';
  const cpuLevel: CpuLevel = opts?.cpuLevel ?? 'medium';
  const seeded = opts?.seed !== undefined;
  const seed = seeded ? (opts!.seed! >>> 0) : 0;

  return {
    mode,
    cpuLevel,
    phase: 'serve',
    phaseTimer: SERVE_WAIT_S,
    firstServe: true,
    server: 0,
    pointWinner: -1,
    pointReason: null,
    matchWinner: -1,
    jellies: [makeJelly(0), makeJelly(1)],
    inputs: [
      { move: 0, jump: false },
      { move: 0, jump: false },
    ],
    ball: {
      x: LEFT_START_X,
      y: SERVE_BALL_Y,
      vx: 0,
      vy: 0,
      rot: 0,
      spin: 0,
      lastTouchSide: -1,
    },
    sideTouches: 0,
    touchSide: -1,
    rallyHits: 0,
    bestRally: 0,
    rallySpeedMult: 1,
    netRipple: 0,
    netRippleDir: 1,
    animTime: 0,
    accum: 0,
    cpu: {
      thinkTimer: 0,
      targetX: RIGHT_START_X,
      wantJump: false,
      aimOffset: 0,
    },
    seed,
    rng: seed,
    seeded,
  };
}

export function restartMatch(
  s: JellyVolleyState,
  opts?: { mode?: GameMode; cpuLevel?: CpuLevel; seed?: number },
): void {
  if (opts?.mode !== undefined) s.mode = opts.mode;
  if (opts?.cpuLevel !== undefined) s.cpuLevel = opts.cpuLevel;

  if (opts && 'seed' in opts) {
    if (opts.seed !== undefined) {
      s.seeded = true;
      s.seed = opts.seed >>> 0;
      s.rng = s.seed;
    } else {
      s.seeded = false;
      s.seed = 0;
      s.rng = 0;
    }
  } else if (s.seeded) {
    s.rng = s.seed;
  }

  s.phase = 'serve';
  s.phaseTimer = SERVE_WAIT_S;
  s.firstServe = true;
  s.server = 0;
  s.pointWinner = -1;
  s.pointReason = null;
  s.matchWinner = -1;

  resetJellyForServe(s.jellies[0], true);
  resetJellyForServe(s.jellies[1], true);

  s.inputs[0].move = 0;
  s.inputs[0].jump = false;
  s.inputs[1].move = 0;
  s.inputs[1].jump = false;

  s.ball.x = LEFT_START_X;
  s.ball.y = SERVE_BALL_Y;
  s.ball.vx = 0;
  s.ball.vy = 0;
  s.ball.rot = 0;
  s.ball.spin = 0;
  s.ball.lastTouchSide = -1;

  s.sideTouches = 0;
  s.touchSide = -1;
  s.rallyHits = 0;
  s.bestRally = 0;
  s.rallySpeedMult = 1;
  s.netRipple = 0;
  s.netRippleDir = 1;
  s.animTime = 0;
  s.accum = 0;

  s.cpu.thinkTimer = 0;
  s.cpu.targetX = RIGHT_START_X;
  s.cpu.wantJump = false;
  s.cpu.aimOffset = 0;
}

export function releaseFirstServe(
  s: JellyVolleyState,
  events: JellyVolleyEvent[],
): boolean {
  if (s.phase !== 'serve' || !s.firstServe) return false;
  s.firstServe = false;
  s.phase = 'play';
  s.phaseTimer = 0;
  s.ball.vx = 0;
  s.ball.vy = 0;
  events.push({ type: 'serve_drop', server: s.server });
  return true;
}

export function setPlayerInput(
  s: JellyVolleyState,
  side: 0 | 1,
  move: number,
  jump: boolean,
): void {
  const inp = s.inputs[side];
  inp.move = Number.isFinite(move) ? clamp(move, -1, 1) : 0;
  inp.jump = Boolean(jump);
}

export function step(
  s: JellyVolleyState,
  dt: number,
  events: JellyVolleyEvent[],
): void {
  const clampedDt = Number.isFinite(dt) ? clamp(dt, 0, MAX_DT) : 0;
  if (clampedDt <= 0) return;

  s.accum += clampedDt;
  while (s.accum >= FIXED_DT - 1e-12) {
    s.accum = Math.max(0, s.accum - FIXED_DT);
    stepFixed(s, FIXED_DT, events);
  }
}

export function jellyScale(j: JellyState): { sx: number; sy: number } {
  const sx = 1 + j.squash;
  const sy = clamp(1 / (1 + j.squash * 0.82), 0.72, 1.38);
  return { sx, sy };
}

export function eyeLookVector(
  j: JellyState,
  ball: BallState,
): { dx: number; dy: number } {
  const eyeX = j.x;
  const eyeY = j.y - JELLY_R * 0.45;
  const dx = ball.x - eyeX;
  const dy = ball.y - eyeY;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-4) return { dx: 0, dy: -1 };
  return { dx: dx / dist, dy: dy / dist };
}

export function predictBallLandingX(
  s: JellyVolleyState,
  targetY: number,
): { x: number; time: number } {
  computeLandingScalar(s, targetY);
  return { x: _landingScratch.x, time: _landingScratch.time };
}

export function computeBotInput(
  s: JellyVolleyState,
  side: 0 | 1,
  level: CpuLevel,
  brain: CpuBrain,
  dt: number,
): PlayerInput {
  const out: PlayerInput = { move: 0, jump: false };
  writeBotInput(s, side, level, brain, dt, out);
  return out;
}
