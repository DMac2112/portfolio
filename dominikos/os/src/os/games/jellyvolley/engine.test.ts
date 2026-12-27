// Jelly Volley headless engine tests (vitest — zero DOM/canvas/React).
import { describe, it, expect } from 'vitest';
import {
  WORLD_W,
  WORLD_H,
  FLOOR_Y,
  NET_X,
  NET_HALF_W,
  NET_TOP_Y,
  NET_H,
  FIXED_DT,
  MAX_DT,
  POINTS_TO_WIN,
  MAX_TOUCHES,
  SERVE_WAIT_S,
  POINT_WAIT_S,
  JELLY_R,
  JELLY_SPEED,
  JELLY_JUMP_VY,
  LEFT_MIN_X,
  LEFT_MAX_X,
  LEFT_START_X,
  RIGHT_MIN_X,
  RIGHT_MAX_X,
  RIGHT_START_X,
  SERVE_BALL_Y,
  BALL_R,
  BALL_GRAVITY,
  BALL_MIN_HIT_SPEED,
  BALL_MAX_SPEED,
  RALLY_RAMP_START,
  RALLY_STEP_MULT,
  RALLY_MAX_MULT,
  TOUCH_COOLDOWN_S,
  createGame,
  serveX,
  restartMatch,
  releaseFirstServe,
  setPlayerInput,
  step,
  jellyScale,
  eyeLookVector,
  predictBallLandingX,
  computeBotInput,
  type JellyVolleyState,
  type JellyVolleyEvent,
  type CpuBrain,
  type CpuLevel,
} from './engine';

function assertFiniteState(s: JellyVolleyState): void {
  expect(Number.isFinite(s.phaseTimer)).toBe(true);
  expect(Number.isFinite(s.animTime)).toBe(true);
  expect(Number.isFinite(s.accum)).toBe(true);
  expect(Number.isFinite(s.netRipple)).toBe(true);
  expect(Number.isFinite(s.rallySpeedMult)).toBe(true);
  expect(Number.isFinite(s.ball.x)).toBe(true);
  expect(Number.isFinite(s.ball.y)).toBe(true);
  expect(Number.isFinite(s.ball.vx)).toBe(true);
  expect(Number.isFinite(s.ball.vy)).toBe(true);
  expect(Number.isFinite(s.ball.rot)).toBe(true);
  expect(Number.isFinite(s.ball.spin)).toBe(true);
  for (let i = 0; i < 2; i++) {
    const j = s.jellies[i];
    expect(Number.isFinite(j.x)).toBe(true);
    expect(Number.isFinite(j.y)).toBe(true);
    expect(Number.isFinite(j.vx)).toBe(true);
    expect(Number.isFinite(j.vy)).toBe(true);
    expect(Number.isFinite(j.squash)).toBe(true);
    expect(Number.isFinite(j.squashVel)).toBe(true);
  }
}

function makeBrain(x: number): CpuBrain {
  return { thinkTimer: 0, targetX: x, wantJump: false, aimOffset: 0 };
}

function playBotMatch(
  level0: CpuLevel,
  level1: CpuLevel,
  seed: number,
  maxSeconds = 240,
): {
  state: JellyVolleyState;
  pointEvents: number;
  maxRallyObserved: number;
  stepsUsed: number;
} {
  const s = createGame({ mode: 'pvp', seed });
  const brain0 = makeBrain(LEFT_START_X);
  const brain1 = makeBrain(RIGHT_START_X);
  const ev: JellyVolleyEvent[] = [];
  const dt = 1 / 60;
  const maxSteps = Math.ceil(maxSeconds / dt);

  let pointEvents = 0;
  let maxRallyObserved = 0;
  let stepsUsed = 0;

  while (s.phase !== 'match_over' && stepsUsed < maxSteps) {
    const in0 = computeBotInput(s, 0, level0, brain0, dt);
    const in1 = computeBotInput(s, 1, level1, brain1, dt);
    setPlayerInput(s, 0, in0.move, in0.jump);
    setPlayerInput(s, 1, in1.move, in1.jump);
    ev.length = 0;
    step(s, dt, ev);
    stepsUsed++;

    for (let i = 0; i < ev.length; i++) {
      const e = ev[i];
      if (e.type === 'point') pointEvents++;
      if (e.type === 'touch' && e.rallyHits > maxRallyObserved) {
        maxRallyObserved = e.rallyHits;
      }
    }
    if (stepsUsed % 120 === 0) {
      assertFiniteState(s);
    }
  }

  assertFiniteState(s);
  return { state: s, pointEvents, maxRallyObserved, stepsUsed };
}

/* ------------------------ initial state & constants ----------------------- */

describe('initial state & constants', () => {
  it('exposes consistent court geometry and creates valid initial state', () => {
    expect(WORLD_W).toBe(900);
    expect(WORLD_H).toBe(500);
    expect(NET_H).toBe(FLOOR_Y - NET_TOP_Y);
    expect(LEFT_MAX_X).toBeLessThan(NET_X - NET_HALF_W);
    expect(RIGHT_MIN_X).toBeGreaterThan(NET_X + NET_HALF_W);
    expect(POINTS_TO_WIN).toBe(11);
    expect(MAX_TOUCHES).toBe(3);

    const s = createGame({ seed: 42 });
    expect(s.mode).toBe('cpu');
    expect(s.cpuLevel).toBe('medium');
    expect(s.phase).toBe('serve');
    expect(s.phaseTimer).toBe(SERVE_WAIT_S);
    expect(s.firstServe).toBe(true);
    expect(s.server).toBe(0);
    expect(s.jellies[0].x).toBe(LEFT_START_X);
    expect(s.jellies[1].x).toBe(RIGHT_START_X);
    expect(s.jellies[0].y).toBe(FLOOR_Y);
    expect(s.jellies[1].y).toBe(FLOOR_Y);
    expect(s.ball.x).toBe(serveX(0));
    expect(s.ball.y).toBe(SERVE_BALL_Y);
    expect(s.seeded).toBe(true);
    assertFiniteState(s);
  });

  it('respects custom mode, cpuLevel, and unseeded fallback', () => {
    const s = createGame({ mode: 'pvp', cpuLevel: 'hard' });
    expect(s.mode).toBe('pvp');
    expect(s.cpuLevel).toBe('hard');
    expect(s.seeded).toBe(false);
    expect(s.seed).toBe(0);
    assertFiniteState(s);
  });
});

/* ----------------------- determinism & restartMatch ----------------------- */

describe('determinism & restartMatch', () => {
  it('produces identical state and events across runs with the same seed', () => {
    const a = createGame({ mode: 'cpu', cpuLevel: 'hard', seed: 1337 });
    const b = createGame({ mode: 'cpu', cpuLevel: 'hard', seed: 1337 });
    const evA: JellyVolleyEvent[] = [];
    const evB: JellyVolleyEvent[] = [];

    for (let i = 0; i < 600; i++) {
      const move = Math.sin(i * 0.08);
      const jump = i % 95 === 0;
      setPlayerInput(a, 0, move, jump);
      setPlayerInput(b, 0, move, jump);
      step(a, 1 / 60, evA);
      step(b, 1 / 60, evB);
    }

    expect(a.ball).toEqual(b.ball);
    expect(a.jellies).toEqual(b.jellies);
    expect(a.rng).toBe(b.rng);
    expect(evA).toEqual(evB);
  });

  it('diverges between distinct seeds in CPU play', () => {
    const r1 = playBotMatch('easy', 'hard', 101);
    const r2 = playBotMatch('easy', 'hard', 202);
    const sameRng = r1.state.rng === r2.state.rng;
    const sameBest = r1.state.bestRally === r2.state.bestRally && r1.stepsUsed === r2.stepsUsed;
    expect(sameRng && sameBest).toBe(false);
  });

  it('steps cleanly without NaN when unseeded', () => {
    const s = createGame({ mode: 'cpu', cpuLevel: 'medium' });
    const ev: JellyVolleyEvent[] = [];
    for (let i = 0; i < 360; i++) {
      setPlayerInput(s, 0, Math.cos(i * 0.05), i % 80 === 0);
      step(s, 1 / 60, ev);
    }
    expect(s.seeded).toBe(false);
    assertFiniteState(s);
  });

  it('restartMatch resets scores, timers, rally stats, and replays deterministically', () => {
    const s = createGame({ mode: 'cpu', cpuLevel: 'medium', seed: 99 });
    const ev1: JellyVolleyEvent[] = [];
    for (let i = 0; i < 300; i++) {
      setPlayerInput(s, 0, 0.5, i % 60 === 0);
      step(s, 1 / 60, ev1);
    }
    s.jellies[0].score = 7;
    s.jellies[1].score = 5;
    s.bestRally = 9;

    const snapshotBall = { ...s.ball };
    restartMatch(s, { mode: 'cpu', cpuLevel: 'medium', seed: 99 });
    expect(s.phase).toBe('serve');
    expect(s.firstServe).toBe(true);
    expect(s.jellies[0].score).toBe(0);
    expect(s.jellies[1].score).toBe(0);
    expect(s.bestRally).toBe(0);
    expect(s.rallyHits).toBe(0);
    expect(s.ball.x).toBe(serveX(0));
    expect(s.ball.y).toBe(SERVE_BALL_Y);
    expect(s.animTime).toBe(0);

    const ev2: JellyVolleyEvent[] = [];
    for (let i = 0; i < 300; i++) {
      setPlayerInput(s, 0, 0.5, i % 60 === 0);
      step(s, 1 / 60, ev2);
    }
    expect(s.ball).toEqual(snapshotBall);
    expect(ev2).toEqual(ev1);
  });
});

/* ----------------------- fixed-timestep invariance ------------------------ */

describe('fixed-timestep accumulator invariance', () => {
  it('60 frames at 1/60s matches 120 frames at 1/120s bit-for-bit', () => {
    const s60 = createGame({ mode: 'pvp', seed: 777 });
    const s120 = createGame({ mode: 'pvp', seed: 777 });
    const ev60: JellyVolleyEvent[] = [];
    const ev120: JellyVolleyEvent[] = [];

    for (let f = 0; f < 120; f++) {
      const idx = Math.floor(f / 2);
      const m0 = idx < 25 ? 0.8 : -0.6;
      const j0 = idx === 18 || idx === 42;
      const m1 = idx < 30 ? -0.7 : 0.4;
      const j1 = idx === 28;

      setPlayerInput(s120, 0, m0, j0);
      setPlayerInput(s120, 1, m1, j1);
      step(s120, 1 / 120, ev120);

      if (f % 2 === 1) {
        setPlayerInput(s60, 0, m0, j0);
        setPlayerInput(s60, 1, m1, j1);
        step(s60, 1 / 60, ev60);
      }
    }

    expect(s60.ball.x).toBe(s120.ball.x);
    expect(s60.ball.y).toBe(s120.ball.y);
    expect(s60.ball.vx).toBe(s120.ball.vx);
    expect(s60.ball.vy).toBe(s120.ball.vy);
    expect(s60.jellies[0].x).toBe(s120.jellies[0].x);
    expect(s60.jellies[0].y).toBe(s120.jellies[0].y);
    expect(s60.jellies[0].squash).toBe(s120.jellies[0].squash);
    expect(s60.jellies[1].x).toBe(s120.jellies[1].x);
    expect(s60.jellies[1].y).toBe(s120.jellies[1].y);
    expect(ev60).toEqual(ev120);
  });

  it('ignores zero/negative/NaN dt and clamps large dt to MAX_DT', () => {
    const s = createGame({ mode: 'pvp', seed: 1 });
    const ev: JellyVolleyEvent[] = [];
    step(s, 0, ev);
    step(s, -0.25, ev);
    step(s, Number.NaN, ev);
    expect(s.animTime).toBe(0);

    step(s, 2.5, ev);
    expect(s.animTime).toBeCloseTo(MAX_DT, 2);
    expect(s.animTime).toBeLessThanOrEqual(MAX_DT + 1e-9);
  });
});

/* --------------------- jelly movement, bounds & jumping ------------------- */

describe('jelly movement, bounds & jump height', () => {
  it('left jelly accelerates to JELLY_SPEED, decelerates to 0, and stays in [LEFT_MIN_X, LEFT_MAX_X]', () => {
    const s = createGame({ mode: 'pvp', seed: 1 });
    s.firstServe = false;
    const ev: JellyVolleyEvent[] = [];

    setPlayerInput(s, 0, 1, false);
    for (let i = 0; i < 20; i++) step(s, 1 / 60, ev);
    expect(s.jellies[0].vx).toBeCloseTo(JELLY_SPEED, 3);

    for (let i = 0; i < 90; i++) step(s, 1 / 60, ev);
    expect(s.jellies[0].x).toBe(LEFT_MAX_X);
    expect(s.jellies[0].vx).toBe(0);

    setPlayerInput(s, 0, -1, false);
    for (let i = 0; i < 150; i++) step(s, 1 / 60, ev);
    expect(s.jellies[0].x).toBe(LEFT_MIN_X);
    expect(s.jellies[0].vx).toBe(0);

    setPlayerInput(s, 0, 0, false);
    for (let i = 0; i < 30; i++) step(s, 1 / 60, ev);
    expect(s.jellies[0].vx).toBe(0);
  });

  it('right jelly clamps strictly to [RIGHT_MIN_X, RIGHT_MAX_X]', () => {
    const s = createGame({ mode: 'pvp', seed: 2 });
    s.firstServe = false;
    s.phaseTimer = 999; // keep the ball in the air while the jelly walks
    const ev: JellyVolleyEvent[] = [];

    setPlayerInput(s, 1, -1, false);
    for (let i = 0; i < 120; i++) step(s, 1 / 60, ev);
    expect(s.jellies[1].x).toBe(RIGHT_MIN_X);

    setPlayerInput(s, 1, 1, false);
    for (let i = 0; i < 150; i++) step(s, 1 / 60, ev);
    expect(s.jellies[1].x).toBe(RIGHT_MAX_X);
  });

  it('scales speed smoothly for analog move inputs and clamps invalid magnitudes', () => {
    const s = createGame({ mode: 'pvp', seed: 3 });
    const ev: JellyVolleyEvent[] = [];
    setPlayerInput(s, 0, 0.5, false);
    setPlayerInput(s, 1, 99, false);
    for (let i = 0; i < 40; i++) step(s, 1 / 60, ev);
    expect(s.jellies[0].vx).toBeCloseTo(JELLY_SPEED * 0.5, 3);
    expect(s.jellies[1].vx).toBeLessThanOrEqual(JELLY_SPEED + 1e-6);

    setPlayerInput(s, 0, Number.NaN, false);
    expect(s.inputs[0].move).toBe(0);
  });

  it('jumps with JELLY_JUMP_VY, dome peak clears net top, and emits jump & land', () => {
    const s = createGame({ mode: 'pvp', seed: 4 });
    const ev: JellyVolleyEvent[] = [];
    setPlayerInput(s, 0, 0, true);
    step(s, FIXED_DT, ev);

    expect(s.jellies[0].grounded).toBe(false);
    expect(s.jellies[0].vy).toBeGreaterThan(JELLY_JUMP_VY);
    expect(ev.some((e) => e.type === 'jump' && e.side === 0)).toBe(true);

    setPlayerInput(s, 0, 0, false);
    let minY = s.jellies[0].y;
    for (let i = 0; i < 140; i++) {
      step(s, FIXED_DT, ev);
      if (s.jellies[0].y < minY) minY = s.jellies[0].y;
    }

    expect(minY - JELLY_R).toBeLessThan(NET_TOP_Y);
    expect(minY).toBeLessThan(NET_TOP_Y);
    expect(s.jellies[0].grounded).toBe(true);
    expect(s.jellies[0].y).toBe(FLOOR_Y);
    expect(ev.some((e) => e.type === 'land' && e.side === 0 && e.impactVy > 400)).toBe(true);
  });

  it('prevents double-jumping while airborne', () => {
    const s = createGame({ mode: 'pvp', seed: 5 });
    const ev: JellyVolleyEvent[] = [];
    setPlayerInput(s, 0, 0, true);
    step(s, FIXED_DT, ev);
    for (let i = 0; i < 20; i++) {
      step(s, FIXED_DT, ev);
    }
    const jumpCount = ev.filter((e) => e.type === 'jump' && e.side === 0).length;
    expect(jumpCount).toBe(1);
  });
});

/* ---------------- squash spring, jellyScale & eyeLookVector --------------- */

describe('squash-stretch spring & helpers', () => {
  it('stretches on jump, squashes on landing, and settles smoothly back to 0', () => {
    const s = createGame({ mode: 'pvp', seed: 6 });
    s.server = 1; // keep serve ball away from left jelly while testing spring settling
    const ev: JellyVolleyEvent[] = [];
    setPlayerInput(s, 0, 0, true);
    step(s, FIXED_DT, ev);

    expect(s.jellies[0].squash).toBeLessThan(-0.1);
    const jumpScale = jellyScale(s.jellies[0]);
    expect(jumpScale.sx).toBeLessThan(1);
    expect(jumpScale.sy).toBeGreaterThan(1);

    setPlayerInput(s, 0, 0, false);
    let maxLandSquash = 0;
    for (let i = 0; i < 120; i++) {
      step(s, FIXED_DT, ev);
      if (s.jellies[0].grounded && s.jellies[0].squash > maxLandSquash) {
        maxLandSquash = s.jellies[0].squash;
      }
    }
    expect(maxLandSquash).toBeGreaterThan(0.14);

    for (let i = 0; i < 240; i++) step(s, FIXED_DT, ev);
    expect(Math.abs(s.jellies[0].squash)).toBeLessThan(0.002);
    expect(Math.abs(s.jellies[0].squashVel)).toBeLessThan(0.01);
  });

  it('triggers squash and surprisedT on ball contact', () => {
    const s = createGame({ mode: 'pvp', seed: 7 });
    s.phase = 'play';
    s.ball.x = s.jellies[0].x;
    s.ball.y = FLOOR_Y - JELLY_R - BALL_R + 4;
    s.ball.vy = 200;

    const ev: JellyVolleyEvent[] = [];
    step(s, FIXED_DT, ev);

    expect(s.jellies[0].squash).toBeGreaterThan(0.15);
    expect(s.jellies[0].surprisedT).toBeCloseTo(0.25, 4);
    expect(ev.some((e) => e.type === 'touch' && e.side === 0)).toBe(true);
  });

  it('jellyScale clamps sy cleanly at extreme squash bounds', () => {
    const s = createGame({ mode: 'pvp', seed: 8 });
    s.jellies[0].squash = 0.42;
    const wide = jellyScale(s.jellies[0]);
    expect(wide.sx).toBeCloseTo(1.42, 6);
    expect(wide.sy).toBeGreaterThanOrEqual(0.72);

    s.jellies[0].squash = -0.36;
    const tall = jellyScale(s.jellies[0]);
    expect(tall.sx).toBeCloseTo(0.64, 6);
    expect(tall.sy).toBeLessThanOrEqual(1.38);
  });

  it('eyeLookVector returns unit vectors across all quadrants and safe fallback', () => {
    const s = createGame({ mode: 'pvp', seed: 9 });
    const j = s.jellies[0];
    const eyeY = j.y - JELLY_R * 0.45;

    const q1 = eyeLookVector(j, { ...s.ball, x: j.x + 120, y: eyeY - 90 });
    expect(q1.dx).toBeGreaterThan(0);
    expect(q1.dy).toBeLessThan(0);
    expect(Math.hypot(q1.dx, q1.dy)).toBeCloseTo(1, 6);

    const q3 = eyeLookVector(j, { ...s.ball, x: j.x - 100, y: eyeY + 80 });
    expect(q3.dx).toBeLessThan(0);
    expect(q3.dy).toBeGreaterThan(0);
    expect(Math.hypot(q3.dx, q3.dy)).toBeCloseTo(1, 6);

    const zero = eyeLookVector(j, { ...s.ball, x: j.x, y: eyeY });
    expect(zero).toEqual({ dx: 0, dy: -1 });
  });
});

/* --------------------------- serve & early drop --------------------------- */

describe('serve & early drop flow', () => {
  it('holds firstServe patiently without input (preventing instant 4-touch fault) and ignores deadzone', () => {
    const s = createGame({ mode: 'cpu', cpuLevel: 'hard', seed: 10 });
    const ev: JellyVolleyEvent[] = [];

    // Wait 3 full seconds with zero human input and tiny deadzone drift (<= 0.12)
    for (let i = 0; i < 180; i++) {
      setPlayerInput(s, 0, i % 2 === 0 ? 0.12 : -0.1, false);
      step(s, 1 / 60, ev);
    }

    expect(s.phase).toBe('serve');
    expect(s.firstServe).toBe(true);
    expect(s.phaseTimer).toBe(SERVE_WAIT_S);
    expect(s.ball.x).toBe(serveX(0));
    expect(s.ball.y).toBe(SERVE_BALL_Y);
    expect(ev.length).toBe(0);
    expect(s.jellies[0].score).toBe(0);
    expect(s.jellies[1].score).toBe(0);
  });

  it('drops firstServe immediately on a jump or releaseFirstServe(), never on a walk', () => {
    const sMove = createGame({ mode: 'cpu', seed: 101 });
    const evMove: JellyVolleyEvent[] = [];
    setPlayerInput(sMove, 0, 0.2, false);
    step(sMove, FIXED_DT, evMove);
    expect(sMove.phase).toBe('serve');
    expect(evMove.length).toBe(0);

    const sJump = createGame({ mode: 'pvp', seed: 102 });
    const evJump: JellyVolleyEvent[] = [];
    setPlayerInput(sJump, 0, 0, true);
    step(sJump, FIXED_DT, evJump);
    expect(sJump.phase).toBe('play');
    expect(sJump.firstServe).toBe(false);
    expect(evJump.some((e) => e.type === 'serve_drop' && e.server === 0)).toBe(true);

    const sTap = createGame({ mode: 'cpu', seed: 103 });
    const evTap: JellyVolleyEvent[] = [];
    expect(releaseFirstServe(sTap, evTap)).toBe(true);
    expect(releaseFirstServe(sTap, evTap)).toBe(false);
    expect(sTap.phase).toBe('play');
    expect(sTap.firstServe).toBe(false);
    expect(evTap).toEqual([{ type: 'serve_drop', server: 0 }]);
  });

  it('post-point serve (!firstServe) hovers while jellies move and auto-drops after SERVE_WAIT_S', () => {
    const s = createGame({ mode: 'pvp', seed: 10 });
    s.firstServe = false;
    const ev: JellyVolleyEvent[] = [];

    setPlayerInput(s, 1, 1, false);
    for (let i = 0; i < 60; i++) step(s, FIXED_DT, ev);
    expect(s.phase).toBe('serve');
    expect(s.firstServe).toBe(false);
    expect(s.ball.x).toBe(serveX(0));
    expect(s.ball.y).toBe(SERVE_BALL_Y);
    expect(s.jellies[1].x).toBeGreaterThan(RIGHT_START_X);

    for (let i = 0; i < 60; i++) step(s, FIXED_DT, ev);
    expect(s.phase).toBe('play');
    expect(ev.some((e) => e.type === 'serve_drop' && e.server === 0)).toBe(true);
    expect(s.ball.y).toBeGreaterThan(SERVE_BALL_Y);
  });

  it('post-point serve drops early when server moves after 0.15s grace, but not before 0.15s', () => {
    const s = createGame({ mode: 'pvp', seed: 11 });
    s.firstServe = false;
    const ev: JellyVolleyEvent[] = [];

    setPlayerInput(s, 0, 1, true);
    for (let i = 0; i < 12; i++) step(s, FIXED_DT, ev); // 0.10s < 0.15s
    expect(s.phase).toBe('serve');

    for (let i = 0; i < 10; i++) step(s, FIXED_DT, ev); // 0.183s >= 0.15s
    expect(s.phase).toBe('play');
    expect(ev.filter((e) => e.type === 'serve_drop').length).toBe(1);
  });

  it('post-point serve does not drop early when only the non-server moves', () => {
    const s = createGame({ mode: 'pvp', seed: 12 });
    s.firstServe = false;
    const ev: JellyVolleyEvent[] = [];
    setPlayerInput(s, 1, -1, true);
    for (let i = 0; i < 40; i++) step(s, FIXED_DT, ev); // 0.33s < SERVE_WAIT_S
    expect(s.phase).toBe('serve');
  });
});

/* ------------------- 3-touch rule & side-crossing reset ------------------- */

describe('3-touch rule & side-crossing reset', () => {
  it('allows 1st, 2nd, 3rd touches and triggers four_touches fault on 4th touch', () => {
    const s = createGame({ mode: 'pvp', seed: 13 });
    s.phase = 'play';
    s.ball.x = LEFT_START_X;
    s.ball.y = FLOOR_Y - JELLY_R - BALL_R + 3;
    s.ball.vx = 0;
    s.ball.vy = 120;

    const ev: JellyVolleyEvent[] = [];
    const isPoint = () => s.phase === 'point';
    for (let i = 0; i < 800; i++) {
      s.ball.x = s.jellies[0].x; // hold the ball over the jelly
      s.ball.vx = 0;
      step(s, FIXED_DT, ev);
      if (isPoint()) break;
    }

    const touches = ev.filter((e) => e.type === 'touch');
    expect(touches.length).toBe(3);
    expect(touches.map((t) => (t.type === 'touch' ? t.count : 0))).toEqual([1, 2, 3]);

    const pt = ev.find((e) => e.type === 'point');
    expect(pt).toBeDefined();
    if (pt && pt.type === 'point') {
      expect(pt.winner).toBe(1);
      expect(pt.reason).toBe('four_touches');
      expect(pt.scores).toEqual([0, 1]);
    }
  });

  it('respects TOUCH_COOLDOWN_S so a single contact cannot multi-count', () => {
    const s = createGame({ mode: 'pvp', seed: 14 });
    s.phase = 'play';
    s.ball.x = LEFT_START_X;
    s.ball.y = FLOOR_Y - JELLY_R - BALL_R + 4;
    s.ball.vy = 80;

    const ev: JellyVolleyEvent[] = [];
    step(s, FIXED_DT, ev);
    expect(s.jellies[0].touchCooldown).toBeGreaterThan(TOUCH_COOLDOWN_S - 0.02);

    // Force overlap again immediately while cooldown is active
    s.ball.x = LEFT_START_X;
    s.ball.y = FLOOR_Y - JELLY_R - BALL_R + 4;
    step(s, FIXED_DT, ev);

    const touches = ev.filter((e) => e.type === 'touch');
    expect(touches.length).toBe(1);
    expect(s.sideTouches).toBe(1);
  });

  it('resets sideTouches and touchSide immediately when ball crosses net onto other court', () => {
    const s = createGame({ mode: 'pvp', seed: 15 });
    s.phase = 'play';
    s.touchSide = 0;
    s.sideTouches = 3;
    s.ball.x = NET_X - 10;
    s.ball.y = 200;
    s.ball.vx = 360;
    s.ball.vy = 0;

    const ev: JellyVolleyEvent[] = [];
    for (let i = 0; i < 20; i++) {
      step(s, FIXED_DT, ev);
      if (s.ball.x > NET_X + BALL_R) break;
    }

    expect(s.ball.x).toBeGreaterThan(NET_X + BALL_R);
    expect(s.sideTouches).toBe(0);
    expect(s.touchSide).toBe(-1);
  });
});

/* ---------------- floor scoring, serve switch & match_over ---------------- */

describe('floor scoring, serve rotation & match_over', () => {
  it('awards point to opposite side on floor hit and switches server', () => {
    const s = createGame({ mode: 'pvp', seed: 16 });
    s.phase = 'play';
    s.server = 0;
    s.ball.x = 110;
    s.ball.y = FLOOR_Y - BALL_R - 2;
    s.ball.vy = 300;

    const ev: JellyVolleyEvent[] = [];
    for (let i = 0; i < 10; i++) step(s, FIXED_DT, ev);

    expect(s.phase).toBe('point');
    expect(s.jellies[1].score).toBe(1);
    expect(s.server).toBe(1);
    const pt = ev.find((e) => e.type === 'point');
    expect(pt).toEqual({
      type: 'point',
      winner: 1,
      reason: 'floor',
      scores: [0, 1],
      x: 110,
      y: FLOOR_Y - BALL_R,
    });
  });

  it('transitions from point celebration to serve on winner side after POINT_WAIT_S', () => {
    const s = createGame({ mode: 'pvp', seed: 17 });
    s.phase = 'play';
    s.rallyHits = 7;
    s.rallySpeedMult = 1.096;
    s.ball.x = 800;
    s.ball.y = FLOOR_Y - BALL_R;
    s.ball.vy = 100;

    const ev: JellyVolleyEvent[] = [];
    step(s, FIXED_DT, ev);
    expect(s.phase).toBe('point');
    expect(s.server).toBe(0);
    expect(s.jellies[0].score).toBe(1);

    const waitTicks = Math.ceil(POINT_WAIT_S / FIXED_DT) + 2;
    for (let i = 0; i < waitTicks; i++) step(s, FIXED_DT, ev);

    expect(s.phase).toBe('serve');
    expect(s.rallyHits).toBe(0);
    expect(s.rallySpeedMult).toBe(1);
    expect(s.sideTouches).toBe(0);
    expect(s.ball.x).toBe(serveX(0));
    expect(s.ball.y).toBe(SERVE_BALL_Y);
  });

  it('ends match cleanly at POINTS_TO_WIN and stops further scoring', () => {
    const s = createGame({ mode: 'pvp', seed: 18 });
    s.phase = 'play';
    s.jellies[0].score = POINTS_TO_WIN - 1;
    s.jellies[1].score = 6;
    s.bestRally = 8;
    s.ball.x = 800;
    s.ball.y = FLOOR_Y - BALL_R;
    s.ball.vy = 200;

    const ev: JellyVolleyEvent[] = [];
    step(s, FIXED_DT, ev);

    expect(s.phase).toBe('match_over');
    expect(s.matchWinner).toBe(0);
    expect(s.jellies[0].score).toBe(POINTS_TO_WIN);
    expect(ev.some((e) => e.type === 'match_over' && e.winner === 0 && e.bestRally === 8)).toBe(true);

    for (let i = 0; i < 180; i++) step(s, FIXED_DT, ev);
    expect(s.phase).toBe('match_over');
    expect(s.jellies[0].score).toBe(POINTS_TO_WIN);
    expect(s.jellies[1].score).toBe(6);
  });
});

/* ------------------------------ rally ramp -------------------------------- */

describe('rally speed-up', () => {
  it('stays at 1.0 up to RALLY_RAMP_START and climbs by RALLY_STEP_MULT per hit thereafter', () => {
    const s = createGame({ mode: 'pvp', seed: 19 });
    s.phase = 'play';
    const ev: JellyVolleyEvent[] = [];

    for (let hit = 1; hit <= 8; hit++) {
      const side = (hit % 2 === 1 ? 0 : 1) as 0 | 1;
      const j = s.jellies[side];
      j.touchCooldown = 0;
      s.ball.x = j.x + 10;
      s.ball.y = FLOOR_Y - JELLY_R - BALL_R + 4;
      s.ball.vx = 0;
      s.ball.vy = 100;
      step(s, FIXED_DT, ev);

      if (hit <= RALLY_RAMP_START) {
        expect(s.rallySpeedMult).toBe(1);
      } else {
        const expected = 1 + (hit - RALLY_RAMP_START) * RALLY_STEP_MULT;
        expect(s.rallySpeedMult).toBeCloseTo(expected, 6);
      }
    }
  });

  it('caps rallySpeedMult at RALLY_MAX_MULT and bounds ball speed accordingly', () => {
    const s = createGame({ mode: 'pvp', seed: 20 });
    s.phase = 'play';
    const ev: JellyVolleyEvent[] = [];

    for (let hit = 1; hit <= 30; hit++) {
      const side = (hit % 2 === 1 ? 0 : 1) as 0 | 1;
      const j = s.jellies[side];
      j.touchCooldown = 0;
      s.ball.x = j.x + 12;
      s.ball.y = FLOOR_Y - JELLY_R - BALL_R + 4;
      s.ball.vx = 0;
      s.ball.vy = 100;
      step(s, FIXED_DT, ev);
    }

    expect(s.rallySpeedMult).toBe(RALLY_MAX_MULT);
    for (const e of ev) {
      if (e.type === 'touch') {
        const mult = Math.min(
          RALLY_MAX_MULT,
          1 + Math.max(0, e.rallyHits - RALLY_RAMP_START) * RALLY_STEP_MULT,
        );
        expect(e.speed).toBeGreaterThanOrEqual(BALL_MIN_HIT_SPEED * mult - 1e-4);
        expect(e.speed).toBeLessThanOrEqual(BALL_MAX_SPEED * mult + 1e-4);
      }
    }
  });
});

/* ------------------- net, walls, ceiling & prediction --------------------- */

describe('net, wall, ceiling & landing prediction', () => {
  it('reflects off net side, sets netRipple, and decays ripple cleanly', () => {
    const s = createGame({ mode: 'pvp', seed: 21 });
    s.phase = 'play';
    s.ball.x = NET_X - BALL_R - NET_HALF_W + 2;
    s.ball.y = NET_TOP_Y + 40;
    s.ball.vx = 300;
    s.ball.vy = 0;

    const ev: JellyVolleyEvent[] = [];
    step(s, FIXED_DT, ev);

    expect(s.ball.vx).toBeLessThan(0);
    expect(s.netRipple).toBeGreaterThan(0.9);
    expect(ev.some((e) => e.type === 'net')).toBe(true);

    const rippleStart = s.netRipple;
    for (let i = 0; i < 30; i++) step(s, FIXED_DT, ev);
    expect(s.netRipple).toBeLessThan(rippleStart);
  });

  it('prevents ball from balancing on top of the net with anti-balance nudge', () => {
    const s = createGame({ mode: 'pvp', seed: 22 });
    s.phase = 'play';
    s.ball.x = NET_X;
    s.ball.y = NET_TOP_Y - BALL_R - NET_HALF_W + 2;
    s.ball.vx = 0;
    s.ball.vy = 180;
    s.ball.lastTouchSide = 0;

    const ev: JellyVolleyEvent[] = [];
    step(s, FIXED_DT, ev);
    expect(Math.abs(s.ball.vx)).toBeGreaterThanOrEqual(28);

    for (let i = 0; i < 90; i++) step(s, FIXED_DT, ev);
    expect(Math.abs(s.ball.x - NET_X)).toBeGreaterThan(BALL_R);
  });

  it('keeps ball inside walls & ceiling and predictBallLandingX matches actual landing', () => {
    const s = createGame({ mode: 'pvp', seed: 23 });
    s.phase = 'play';
    s.jellies[0].x = LEFT_MAX_X;
    s.ball.x = 120;
    s.ball.y = 220;
    s.ball.vx = -380;
    s.ball.vy = -150;

    const targetY = 390;
    const pred = predictBallLandingX(s, targetY);
    expect(pred.time).toBeGreaterThan(0);
    expect(pred.x).toBeGreaterThanOrEqual(BALL_R);
    expect(pred.x).toBeLessThanOrEqual(WORLD_W - BALL_R);

    const ev: JellyVolleyEvent[] = [];
    const totalTicks = Math.round(pred.time / FIXED_DT);
    for (let i = 0; i < totalTicks; i++) {
      step(s, FIXED_DT, ev);
      expect(s.ball.x).toBeGreaterThanOrEqual(BALL_R - 1e-6);
      expect(s.ball.x).toBeLessThanOrEqual(WORLD_W - BALL_R + 1e-6);
      expect(s.ball.y).toBeGreaterThanOrEqual(BALL_R + 6 - 1e-6);
    }

    expect(Math.abs(s.ball.y - targetY)).toBeLessThan(6);
    expect(Math.abs(s.ball.x - pred.x)).toBeLessThan(12);
    expect(ev.some((e) => e.type === 'wall')).toBe(true);
    expect(BALL_GRAVITY).toBe(720);
    expect(WORLD_H).toBe(500);

    // Ceiling bounce check
    s.ball.x = 300;
    s.ball.y = BALL_R + 10;
    s.ball.vx = 0;
    s.ball.vy = -420;
    for (let i = 0; i < 6; i++) {
      step(s, FIXED_DT, ev);
      expect(s.ball.y).toBeGreaterThanOrEqual(BALL_R + 6 - 1e-6);
    }
    expect(s.ball.vy).toBeGreaterThan(0);
  });

  it('handles airborne jelly flat-bottom collision without NaN or sticking', () => {
    const s = createGame({ mode: 'pvp', seed: 24 });
    s.phase = 'play';
    s.jellies[0].x = 225;
    s.jellies[0].y = 335;
    s.jellies[0].vy = 0;
    s.jellies[0].grounded = false;
    s.ball.x = 225;
    s.ball.y = 352; // > j.y + 8
    s.ball.vx = 0;
    s.ball.vy = -220;

    const ev: JellyVolleyEvent[] = [];
    step(s, FIXED_DT, ev);

    expect(s.ball.y).toBeGreaterThanOrEqual(s.jellies[0].y + BALL_R);
    expect(s.ball.vy).toBeGreaterThan(0);
    expect(ev.some((e) => e.type === 'touch' && e.side === 0)).toBe(true);
    assertFiniteState(s);
  });
});

/* --------------------- whole bot-vs-bot matches to 11 --------------------- */

describe('whole bot-vs-bot matches to 11', () => {
  it('hard bot decisively beats easy bot across 10 full seeded matches', () => {
    let hardWins = 0;
    let totalRallies = 0;

    for (let m = 0; m < 10; m++) {
      const hardOnLeft = m % 2 === 0;
      const level0: CpuLevel = hardOnLeft ? 'hard' : 'easy';
      const level1: CpuLevel = hardOnLeft ? 'easy' : 'hard';
      const res = playBotMatch(level0, level1, 5000 + m * 37);

      expect(res.state.phase).toBe('match_over');
      expect(res.state.matchWinner).not.toBe(-1);
      expect(res.pointEvents).toBeGreaterThanOrEqual(POINTS_TO_WIN);
      totalRallies += res.maxRallyObserved;

      const hardSide = hardOnLeft ? 0 : 1;
      if (res.state.matchWinner === hardSide) hardWins++;
    }

    expect(hardWins).toBeGreaterThanOrEqual(8);
    expect(totalRallies / 10).toBeGreaterThanOrEqual(3);
  });

  it('medium bot beats easy bot across 6 full seeded matches with multi-hit rallies', () => {
    let medWins = 0;
    let bestRallySeen = 0;

    for (let m = 0; m < 6; m++) {
      const medOnLeft = m % 2 === 0;
      const level0: CpuLevel = medOnLeft ? 'medium' : 'easy';
      const level1: CpuLevel = medOnLeft ? 'easy' : 'medium';
      const res = playBotMatch(level0, level1, 9000 + m * 53);

      expect(res.state.phase).toBe('match_over');
      expect(res.state.matchWinner).not.toBe(-1);
      if (res.maxRallyObserved > bestRallySeen) bestRallySeen = res.maxRallyObserved;

      const medSide = medOnLeft ? 0 : 1;
      if (res.state.matchWinner === medSide) medWins++;
    }

    expect(medWins).toBeGreaterThanOrEqual(4);
    expect(bestRallySeen).toBeGreaterThanOrEqual(3);
  });
});

/* ----------------------- 200-random-plays proof --------------------------- */

describe('200-random-plays proof', () => {
  it('completes 200 mixed seeded plays cleanly with zero NaN, zero stuck balls, and zero endless rallies', () => {
    const dt = 1 / 60;
    const maxPlaySteps = 60 * 45; // 45s hard ceiling per single point
    const ev: JellyVolleyEvent[] = [];

    for (let p = 0; p < 200; p++) {
      const bucket = p % 4;
      const seed = 70000 + p * 17;
      let rng = (seed ^ 0x9e3779b9) >>> 0;
      const nextRand = () => {
        rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
        return rng / 4294967296;
      };

      const isHumanMix = bucket === 3;
      const cpuLevels: readonly CpuLevel[] = ['easy', 'medium', 'hard'];
      const s = createGame({
        mode: isHumanMix ? 'cpu' : 'pvp',
        cpuLevel: cpuLevels[p % 3],
        seed,
      });

      if (((p >> 2) & 1) === 1) {
        s.server = 1;
        s.ball.x = RIGHT_START_X;
      }
      if (p % 5 === 0) {
        s.firstServe = false;
      }

      const level0: CpuLevel = bucket === 0 ? 'hard' : bucket === 1 ? 'medium' : 'hard';
      const level1: CpuLevel = bucket === 0 ? 'hard' : bucket === 1 ? 'medium' : 'easy';
      const brain0 = makeBrain(LEFT_START_X);
      const brain1 = makeBrain(RIGHT_START_X);

      let scored = false;
      let steps = 0;
      let stuckSteps = 0;
      let prevBallX = s.ball.x;
      let prevBallY = s.ball.y;
      let humanHoldTicks = 0;
      let humanMove = 0;

      while (!scored && steps < maxPlaySteps) {
        if (isHumanMix) {
          if (humanHoldTicks <= 0) {
            humanHoldTicks = 4 + Math.floor(nextRand() * 14);
            humanMove = nextRand() * 2 - 1;
          }
          humanHoldTicks--;
          const humanJump = nextRand() < 0.08;
          setPlayerInput(s, 0, humanMove, humanJump);
        } else {
          const in0 = computeBotInput(s, 0, level0, brain0, dt);
          const in1 = computeBotInput(s, 1, level1, brain1, dt);
          setPlayerInput(s, 0, in0.move, in0.jump);
          setPlayerInput(s, 1, in1.move, in1.jump);
        }

        ev.length = 0;
        step(s, dt, ev);
        steps++;

        if (s.phase === 'play') {
          const disp = Math.hypot(s.ball.x - prevBallX, s.ball.y - prevBallY);
          const speed = Math.hypot(s.ball.vx, s.ball.vy);
          const nearNetOrCorner =
            Math.abs(s.ball.x - NET_X) < BALL_R + NET_HALF_W + 4 ||
            s.ball.x < BALL_R + 4 ||
            s.ball.x > WORLD_W - BALL_R - 4;
          if (nearNetOrCorner && disp < 0.25 && speed < 20) {
            stuckSteps++;
          } else {
            stuckSteps = 0;
          }
          expect(stuckSteps).toBeLessThan(30);
        }
        prevBallX = s.ball.x;
        prevBallY = s.ball.y;

        for (let i = 0; i < ev.length; i++) {
          if (ev[i].type === 'point') {
            scored = true;
          }
        }
      }

      assertFiniteState(s);
      expect(scored).toBe(true);
      expect(s.rallyHits).toBeLessThan(120);
    }
  });
});
