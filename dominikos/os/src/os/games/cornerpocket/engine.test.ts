import { describe, expect, it } from 'vitest';
import {
  BALL_R,
  DT_STEP,
  FOOT_SPOT_X,
  FOOT_SPOT_Y,
  HEAD_STRING_X,
  MAX_SHOT_SECONDS,
  PLAY_H,
  PLAY_W,
  ballGroupOf,
  chooseComputerShot,
  computeAimPreview,
  createGame,
  findNearestValidCueSpot,
  isValidCuePlacement,
  longestRunOverall,
  placeCueBall,
  remainingForGroup,
  resetRack,
  setAimAngle,
  setMode,
  setSpin,
  step,
  strikeCue,
  type Ball,
  type CpuLevel,
  type PoolEvent,
  type PoolState,
} from './engine';

function clearTableForCustomSetup(state: PoolState): void {
  for (let i = 1; i < state.balls.length; i++) {
    const b = state.balls[i];
    b.pocketed = true;
    b.pocketId = 0;
    b.pocketAnim = 1;
    b.vx = 0;
    b.vy = 0;
    b.sx = 0;
    b.sy = 0;
    b.wz = 0;
  }
  const cue = state.balls[0];
  cue.pocketed = false;
  cue.pocketId = -1;
  cue.pocketAnim = 0;
  cue.vx = 0;
  cue.vy = 0;
  cue.sx = 0;
  cue.sy = 0;
  cue.wz = 0;
  state.isBreakShot = false;
  state.groups = [null, null];
  state.pocketOrder.length = 0;
  state.phase = 'aim';
  state.turn = 0;
  state.runs = [0, 0];
  state.longestRuns = [0, 0];
  state.winner = null;
}

function putBall(state: PoolState, id: number, x: number, y: number): Ball {
  const b = state.balls[id];
  b.x = x;
  b.y = y;
  b.vx = 0;
  b.vy = 0;
  b.sx = 0;
  b.sy = 0;
  b.wz = 0;
  b.pocketed = false;
  b.pocketId = -1;
  b.pocketAnim = 0;
  return b;
}

function runUntilSettled(
  state: PoolState,
  dt = 1 / 60,
  events: PoolEvent[] = [],
  maxSeconds = 20,
): { elapsed: number; events: PoolEvent[] } {
  const maxSteps = Math.ceil(maxSeconds / dt);
  let steps = 0;
  while (state.phase === 'moving' && steps < maxSteps) {
    step(state, dt, events);
    steps++;
  }
  return { elapsed: steps * dt, events };
}

function checkTableInvariantsFast(state: PoolState): string | null {
  const balls = state.balls;
  const minD = BALL_R * 2 - 0.1;
  const minDSq = minD * minD;
  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    if (
      !Number.isFinite(b.x) ||
      !Number.isFinite(b.y) ||
      !Number.isFinite(b.vx) ||
      !Number.isFinite(b.vy) ||
      !Number.isFinite(b.sx) ||
      !Number.isFinite(b.sy) ||
      !Number.isFinite(b.wz) ||
      !Number.isFinite(b.nx) ||
      !Number.isFinite(b.ny) ||
      !Number.isFinite(b.nz)
    ) {
      return `NaN/Inf on ball ${b.id}`;
    }
    if (!b.pocketed) {
      if (b.x < 0 || b.x > PLAY_W || b.y < 0 || b.y > PLAY_H) {
        return `Ball ${b.id} escaped table (${b.x}, ${b.y})`;
      }
      for (let j = i + 1; j < balls.length; j++) {
        const o = balls[j];
        if (o.pocketed) continue;
        const dx = b.x - o.x;
        const dy = b.y - o.y;
        if (dx * dx + dy * dy < minDSq) {
          return `Overlap between ball ${b.id} and ${o.id}`;
        }
      }
    }
  }
  return null;
}

function assertTableInvariants(state: PoolState): void {
  for (let i = 0; i < state.balls.length; i++) {
    const b = state.balls[i];
    expect(Number.isFinite(b.x)).toBe(true);
    expect(Number.isFinite(b.y)).toBe(true);
    expect(Number.isFinite(b.vx)).toBe(true);
    expect(Number.isFinite(b.vy)).toBe(true);
    expect(Number.isFinite(b.sx)).toBe(true);
    expect(Number.isFinite(b.sy)).toBe(true);
    expect(Number.isFinite(b.wz)).toBe(true);
    expect(Number.isFinite(b.nx)).toBe(true);
    expect(Number.isFinite(b.ny)).toBe(true);
    expect(Number.isFinite(b.nz)).toBe(true);
    if (!b.pocketed) {
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x).toBeLessThanOrEqual(PLAY_W);
      expect(b.y).toBeGreaterThanOrEqual(0);
      expect(b.y).toBeLessThanOrEqual(PLAY_H);
    }
  }
}

describe('Corner Pocket eight-ball engine', () => {
  it('1. creates a valid initial 16-ball rack with 8 at center and mixed back corners', () => {
    const state = createGame({ mode: 'cpu', cpuLevel: 'good', seed: 42 });
    expect(state.balls).toHaveLength(16);
    expect(state.phase).toBe('aim');
    expect(state.isBreakShot).toBe(true);
    expect(state.turn).toBe(0);

    // Ball 1 at apex (FOOT_SPOT_X, FOOT_SPOT_Y)
    expect(state.balls[1].x).toBeCloseTo(FOOT_SPOT_X, 4);
    expect(state.balls[1].y).toBeCloseTo(FOOT_SPOT_Y, 4);

    // Ball 8 at center of rack (row 2 col 1)
    const spacing = BALL_R * 2 + 0.45;
    const expected8X = FOOT_SPOT_X + 2 * spacing * Math.sqrt(3) * 0.5;
    expect(state.balls[8].x).toBeCloseTo(expected8X, 4);
    expect(state.balls[8].y).toBeCloseTo(FOOT_SPOT_Y, 4);

    // Back corners: row 4 col 0 and row 4 col 4 have one solid and one stripe
    const backX = FOOT_SPOT_X + 4 * spacing * Math.sqrt(3) * 0.5;
    const backBalls = state.balls.filter(
      (b) => b.id !== 0 && Math.abs(b.x - backX) < 0.5,
    );
    expect(backBalls).toHaveLength(5);
    backBalls.sort((a, b) => a.y - b.y);
    const cornerGroups = [ballGroupOf(backBalls[0].id), ballGroupOf(backBalls[4].id)];
    expect(cornerGroups).toContain('solids');
    expect(cornerGroups).toContain('stripes');

    // Zero overlaps across all 16 balls
    for (let i = 0; i < state.balls.length; i++) {
      for (let j = i + 1; j < state.balls.length; j++) {
        const d = Math.hypot(
          state.balls[i].x - state.balls[j].x,
          state.balls[i].y - state.balls[j].y,
        );
        expect(d).toBeGreaterThanOrEqual(BALL_R * 2 + 0.4 - 1e-4);
      }
    }

    // Cue ball starts behind head string and pre-aimed straight at the apex ball
    expect(state.balls[0].x).toBeLessThanOrEqual(HEAD_STRING_X);
    const preview = computeAimPreview(state);
    expect(preview.valid).toBe(true);
    expect(preview.hitBallId).toBe(1);
    expect(preview.legalFirstHit).toBe(true);
  });

  it('2. resetRack restores a clean fresh rack and scores', () => {
    const state = createGame({ mode: 'two', seed: 9 });
    const events: PoolEvent[] = [];
    strikeCue(state, state.aimAngle, 0.9, events);
    runUntilSettled(state, 1 / 60, events);
    resetRack(state, { mode: 'cpu', cpuLevel: 'verygood', seed: 100 });

    expect(state.mode).toBe('cpu');
    expect(state.cpuLevel).toBe('verygood');
    expect(state.phase).toBe('aim');
    expect(state.isBreakShot).toBe(true);
    expect(state.pocketOrder).toHaveLength(0);
    expect(state.runs).toEqual([0, 0]);
    expect(state.longestRuns).toEqual([0, 0]);
    expect(state.balls.every((b) => !b.pocketed)).toBe(true);
  });

  it('3. produces byte-identical results across independent runs and dt=1/60 vs dt=1/120', () => {
    const s1 = createGame({ mode: 'two', seed: 777 });
    const s2 = createGame({ mode: 'two', seed: 777 });
    const s3 = createGame({ mode: 'two', seed: 777 });

    const e1: PoolEvent[] = [];
    const e2: PoolEvent[] = [];
    const e3: PoolEvent[] = [];

    setSpin(s1, 0.25, 0.4);
    setSpin(s2, 0.25, 0.4);
    setSpin(s3, 0.25, 0.4);

    strikeCue(s1, s1.aimAngle + 0.015, 0.92, e1);
    strikeCue(s2, s2.aimAngle + 0.015, 0.92, e2);
    strikeCue(s3, s3.aimAngle + 0.015, 0.92, e3);

    runUntilSettled(s1, 1 / 60, e1);
    runUntilSettled(s2, 1 / 60, e2);
    runUntilSettled(s3, 1 / 120, e3);

    expect(s1.balls).toEqual(s2.balls);
    expect(s1.balls).toEqual(s3.balls);
    expect(s1.pocketOrder).toEqual(s3.pocketOrder);
    expect(e1).toEqual(e2);
    expect(e1).toEqual(e3);
  });

  it('4. physics: center hit starts sliding and transitions smoothly to pure rolling', () => {
    const state = createGame({ mode: 'two', seed: 1 });
    clearTableForCustomSetup(state);
    putBall(state, 0, 120, 220);

    const events: PoolEvent[] = [];
    setSpin(state, 0, 0);
    strikeCue(state, 0, 0.45, events);

    // Immediately after strike: sliding (vx > 0, sx === 0)
    step(state, DT_STEP, events);
    const cue = state.balls[0];
    expect(cue.vx).toBeGreaterThan(500);
    expect(Math.abs(cue.vx - cue.sx)).toBeGreaterThan(300);

    // Run ~0.6 seconds: should have converged to pure rolling (vx === sx)
    for (let i = 0; i < 40; i++) {
      step(state, 1 / 60, events);
    }
    expect(cue.vx).toBeGreaterThan(50);
    expect(Math.abs(cue.vx - cue.sx)).toBeLessThan(0.5);

    // Finish rolling to clean stop
    runUntilSettled(state, 1 / 60, events);
    expect(cue.vx).toBe(0);
    expect(cue.vy).toBe(0);
    expect(cue.sx).toBe(0);
    expect(cue.sy).toBe(0);
  });

  it('5. physics: topspin follow drives forward and backspin draw pulls backward vs stun', () => {
    const runSpinShot = (spinY: number): number => {
      const s = createGame({ mode: 'two', seed: 11 });
      clearTableForCustomSetup(s);
      putBall(s, 0, 200, 220);
      putBall(s, 1, 320, 220);
      setSpin(s, 0, spinY);
      const ev: PoolEvent[] = [];
      strikeCue(s, 0, 0.52, ev);
      runUntilSettled(s, 1 / 60, ev);
      return s.balls[0].x;
    };

    const xFollow = runSpinShot(1);
    const xStun = runSpinShot(0);
    const xDraw = runSpinShot(-1);

    // Contact happens around x = 294. Follow pushes far past 294; draw pulls well behind 294.
    expect(xFollow).toBeGreaterThan(xStun + 120);
    expect(xDraw).toBeLessThan(xStun - 120);
    expect(xDraw).toBeLessThan(250);
  });

  it('6. physics: side spin (English) rebounds left vs right off perpendicular cushion', () => {
    const shootTopCushion = (spinX: number): number => {
      const s = createGame({ mode: 'two', seed: 12 });
      clearTableForCustomSetup(s);
      putBall(s, 0, 300, 140);
      setSpin(s, spinX, 0);
      const ev: PoolEvent[] = [];
      strikeCue(s, -Math.PI / 2, 0.55, ev);
      runUntilSettled(s, 1 / 60, ev);
      return s.balls[0].x;
    };

    const xRightEnglish = shootTopCushion(1);
    const xNeutral = shootTopCushion(0);
    const xLeftEnglish = shootTopCushion(-1);

    expect(Math.abs(xNeutral - 300)).toBeLessThan(1);
    expect(xRightEnglish).toBeGreaterThan(300 + 40);
    expect(xLeftEnglish).toBeLessThan(300 - 40);
  });

  it('7. physics: cushion bounce loses energy and keeps ball inside cloth bounds', () => {
    const state = createGame({ mode: 'two', seed: 13 });
    clearTableForCustomSetup(state);
    putBall(state, 0, 780, 220);

    const events: PoolEvent[] = [];
    strikeCue(state, 0, 0.5, events);
    const startSpeed = Math.hypot(state.balls[0].vx, state.balls[0].vy);

    // Step until cushion hit event occurs
    for (let i = 0; i < 60; i++) {
      step(state, 1 / 60, events);
      if (events.some((e) => e.type === 'cushion_hit')) break;
    }
    const cue = state.balls[0];
    expect(events.some((e) => e.type === 'cushion_hit')).toBe(true);
    expect(cue.vx).toBeLessThan(0);
    expect(Math.hypot(cue.vx, cue.vy)).toBeLessThan(startSpeed * 0.85);
    expect(cue.x).toBeLessThanOrEqual(PLAY_W - BALL_R + 1e-3);
  });

  it('8. physics: 3D orientation vector updates smoothly as ball rolls', () => {
    const state = createGame({ mode: 'two', seed: 14 });
    clearTableForCustomSetup(state);
    putBall(state, 0, 150, 220);
    const ev: PoolEvent[] = [];
    setSpin(state, 0, 0.6);
    strikeCue(state, 0, 0.4, ev);

    const initialNz = state.balls[0].nz;
    for (let i = 0; i < 15; i++) step(state, 1 / 60, ev);
    const b = state.balls[0];
    expect(Math.hypot(b.nx, b.ny, b.nz)).toBeCloseTo(1, 5);
    expect(b.nz).not.toBeCloseTo(initialNz, 2);
  });

  it('9. physics: high-speed break leaves zero stuck or overlapping balls', () => {
    const state = createGame({ mode: 'two', seed: 99 });
    const events: PoolEvent[] = [];
    strikeCue(state, state.aimAngle + 0.01, 1.0, events);
    runUntilSettled(state, 1 / 60, events);

    expect(state.phase).not.toBe('moving');
    assertTableInvariants(state);

    for (let i = 0; i < state.balls.length; i++) {
      if (state.balls[i].pocketed) continue;
      for (let j = i + 1; j < state.balls.length; j++) {
        if (state.balls[j].pocketed) continue;
        const d = Math.hypot(
          state.balls[i].x - state.balls[j].x,
          state.balls[i].y - state.balls[j].y,
        );
        expect(d).toBeGreaterThanOrEqual(BALL_R * 2 - 0.1);
      }
    }
  });

  it('10. STRESS TEST: 200 multi-shot plays settle cleanly in < 3s with zero escapes, NaNs, overlaps, or CPU stalls', () => {
    const t0 = performance.now();
    let rng = 20261227;
    const rand = (): number => {
      rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
      return rng / 4294967296;
    };
    const levels: CpuLevel[] = ['learns', 'good', 'verygood'];
    const events: PoolEvent[] = [];

    for (let play = 0; play < 200; play++) {
      const level = levels[play % levels.length];
      const state = createGame({ mode: 'cpu', cpuLevel: level, seed: 1000 + play });
      const kind = play % 5;

      if (kind === 1 || kind === 2) {
        // Open table or ball-in-hand arrangement
        clearTableForCustomSetup(state);
        const placed: Ball[] = [];
        const activeCount = 5 + Math.floor(rand() * 8);
        const startId = kind === 2 ? 1 : 0;
        for (let k = startId; k < activeCount; k++) {
          const id = k === 1 ? 8 : k;
          for (let tries = 0; tries < 50; tries++) {
            const x = BALL_R + 12 + rand() * (PLAY_W - (BALL_R + 12) * 2);
            const y = BALL_R + 12 + rand() * (PLAY_H - (BALL_R + 12) * 2);
            const ok = placed.every(
              (p) => Math.hypot(p.x - x, p.y - y) >= BALL_R * 2 + 2,
            );
            if (ok) {
              placed.push(putBall(state, id, x, y));
              break;
            }
          }
        }
        if (kind === 2) {
          state.balls[0].pocketed = true;
          state.phase = 'ballInHand';
          state.turn = (play % 2) as 0 | 1;
        }
      } else if (kind === 3) {
        // Snookered dense cluster around cue ball
        clearTableForCustomSetup(state);
        state.groups = ['solids', 'stripes'];
        const cx = 300 + rand() * 280;
        const cy = 140 + rand() * 160;
        putBall(state, 0, cx, cy);
        const clusterIds = [10, 11, 12, 2, 3, 8];
        for (let k = 0; k < clusterIds.length; k++) {
          const a = (k / clusterIds.length) * Math.PI * 2 + rand() * 0.25;
          const dist = BALL_R * 2 + 3 + (k % 2) * 4;
          const bx = Math.max(BALL_R + 12, Math.min(PLAY_W - BALL_R - 12, cx + Math.cos(a) * dist));
          const by = Math.max(BALL_R + 12, Math.min(PLAY_H - BALL_R - 12, cy + Math.sin(a) * dist));
          if (
            state.balls.every(
              (b) => b.pocketed || Math.hypot(b.x - bx, b.y - by) >= BALL_R * 2 + 1.5,
            )
          ) {
            putBall(state, clusterIds[k], bx, by);
          }
        }
        state.turn = (play % 2) as 0 | 1;
      } else if (kind === 4) {
        // 8-ball endgame
        clearTableForCustomSetup(state);
        state.groups = ['solids', 'stripes'];
        const placed: Ball[] = [];
        const ids = [0, 8, 10, 11];
        for (let k = 0; k < ids.length; k++) {
          for (let tries = 0; tries < 50; tries++) {
            const x = BALL_R + 18 + rand() * (PLAY_W - (BALL_R + 18) * 2);
            const y = BALL_R + 18 + rand() * (PLAY_H - (BALL_R + 18) * 2);
            if (placed.every((p) => Math.hypot(p.x - x, p.y - y) >= BALL_R * 2 + 4)) {
              placed.push(putBall(state, ids[k], x, y));
              break;
            }
          }
        }
        state.turn = (play % 2) as 0 | 1;
      }

      const maxTurns = 3;
      for (let turn = 0; turn < maxTurns && state.phase !== 'over'; turn++) {
        events.length = 0;
        if (state.turn === 1) {
          let cpuElapsed = 0;
          while (state.phase !== 'moving' && (state.phase as string) !== 'over' && cpuElapsed <= 4.0) {
            step(state, 0.05, events);
            cpuElapsed += 0.05;
          }
          expect(state.cpuDuration).toBeLessThanOrEqual(3.5);
          expect(cpuElapsed).toBeLessThanOrEqual(4.0);
        } else {
          if (state.phase === 'ballInHand') {
            const spot = findNearestValidCueSpot(
              state,
              BALL_R + 10 + rand() * (PLAY_W - (BALL_R + 10) * 2),
              BALL_R + 10 + rand() * (PLAY_H - (BALL_R + 10) * 2),
            );
            expect(placeCueBall(state, spot.x, spot.y)).toBe(true);
          }
          setSpin(state, (rand() - 0.5) * 2, (rand() - 0.5) * 2);
          const angle =
            kind === 0 && turn === 0
              ? state.aimAngle + (rand() - 0.5) * 0.2
              : (rand() - 0.5) * Math.PI * 2;
          const power = kind === 0 && turn === 0 ? 0.65 + rand() * 0.35 : 0.15 + rand() * 0.85;
          expect(strikeCue(state, angle, power, events)).toBe(true);
        }

        let simSteps = 0;
        while (state.phase === 'moving' && simSteps < 400) {
          step(state, 0.05, events);
          const err = checkTableInvariantsFast(state);
          if (err) throw new Error(`Play ${play} turn ${turn}: ${err}`);
          simSteps++;
        }

        expect(state.phase).not.toBe('moving');
        expect(state.shotElapsed).toBeLessThan(MAX_SHOT_SECONDS);
        const endErr = checkTableInvariantsFast(state);
        if (endErr) throw new Error(`Play ${play} turn ${turn} end: ${endErr}`);
      }
    }

    expect(performance.now() - t0).toBeLessThan(3000);
  });

  it('11. aim preview finds first-contact point, object direction, and stops at first ball', () => {
    const state = createGame({ mode: 'two', seed: 20 });
    clearTableForCustomSetup(state);
    putBall(state, 0, 200, 220);
    putBall(state, 2, 400, 220);
    putBall(state, 3, 550, 220);

    const preview = computeAimPreview(state, 0);
    expect(preview.valid).toBe(true);
    expect(preview.hitBallId).toBe(2);
    expect(preview.contactX).toBeCloseTo(400 - BALL_R * 2, 4);
    expect(preview.contactY).toBeCloseTo(220, 4);
    expect(preview.objDirX).toBeCloseTo(1, 4);
    expect(preview.objDirY).toBeCloseTo(0, 4);
    expect(preview.legalFirstHit).toBe(true);
  });

  it('12. aim preview hits cushion cleanly when no ball blocks the ray', () => {
    const state = createGame({ mode: 'two', seed: 21 });
    clearTableForCustomSetup(state);
    putBall(state, 0, 200, 220);
    putBall(state, 2, 500, 320);

    const preview = computeAimPreview(state, -Math.PI / 2);
    expect(preview.valid).toBe(true);
    expect(preview.hitBallId).toBeNull();
    expect(preview.contactX).toBeCloseTo(200, 4);
    expect(preview.contactY).toBeCloseTo(BALL_R, 4);
    expect(preview.objDirX).toBe(0);
    expect(preview.objDirY).toBe(0);
    expect(preview.legalFirstHit).toBe(true);
  });

  it('13. aim preview flags hitting 8-ball on open table or wrong group as illegal', () => {
    const state = createGame({ mode: 'two', seed: 22 });
    clearTableForCustomSetup(state);
    putBall(state, 0, 200, 220);
    putBall(state, 8, 350, 220);
    putBall(state, 10, 350, 120);

    expect(computeAimPreview(state, 0).legalFirstHit).toBe(false);

    state.groups = ['solids', 'stripes'];
    putBall(state, 1, 200, 120);
    const angleAtStripe = Math.atan2(120 - 220, 350 - 200);
    expect(computeAimPreview(state, angleAtStripe).legalFirstHit).toBe(false);
    expect(computeAimPreview(state, -Math.PI / 2).legalFirstHit).toBe(true);
  });

  it('14. break shot: table stays open and potting a ball keeps turn', () => {
    const state = createGame({ mode: 'two', seed: 23 });
    clearTableForCustomSetup(state);
    state.isBreakShot = true;
    putBall(state, 0, 660, 220);
    putBall(state, 1, 848, 32);
    putBall(state, 9, 440, 220);

    const angle = Math.atan2(32 - 220, 848 - 660);
    const events: PoolEvent[] = [];
    strikeCue(state, angle, 0.7, events);
    runUntilSettled(state, 1 / 60, events);

    expect(state.balls[1].pocketed).toBe(true);
    expect(state.isBreakShot).toBe(false);
    expect(state.groups).toEqual([null, null]); // still open after break!
    expect(state.turn).toBe(0); // keeps turn
    expect(state.runs[0]).toBe(1);
  });

  it('15. break shot: scratching gives opponent ball-in-hand', () => {
    const state = createGame({ mode: 'two', seed: 24 });
    clearTableForCustomSetup(state);
    state.isBreakShot = true;
    putBall(state, 0, 800, 80);
    putBall(state, 1, 848, 32); // cue follows straight into corner pocket

    const angle = Math.atan2(32 - 80, 848 - 800);
    const events: PoolEvent[] = [];
    setSpin(state, 0, 0.8);
    strikeCue(state, angle, 0.65, events);
    runUntilSettled(state, 1 / 60, events);

    expect(state.turn).toBe(1);
    expect(state.phase).toBe('ballInHand');
    expect(events.some((e) => e.type === 'foul')).toBe(true);
  });

  it('16. break shot: pocketing 8-ball on break respots it rather than ending game', () => {
    const state = createGame({ mode: 'two', seed: 25 });
    clearTableForCustomSetup(state);
    state.isBreakShot = true;
    putBall(state, 0, 760, 120);
    putBall(state, 8, 845, 35);
    putBall(state, 2, 300, 300);

    const angle = Math.atan2(35 - 120, 845 - 760);
    const events: PoolEvent[] = [];
    strikeCue(state, angle, 0.55, events);
    runUntilSettled(state, 1 / 60, events);

    expect(state.phase).not.toBe('over');
    expect(state.winner).toBeNull();
    expect(state.balls[8].pocketed).toBe(false);
    expect(state.pocketOrder).not.toContain(8);
  });

  it('17. first legal non-break pot assigns Solids vs Stripes and updates runs', () => {
    const state = createGame({ mode: 'two', seed: 26 });
    clearTableForCustomSetup(state);
    putBall(state, 0, 760, 120);
    putBall(state, 11, 848, 32); // stripe lined up with top-right corner
    putBall(state, 3, 250, 300);

    const angle = Math.atan2(32 - 120, 848 - 760);
    const events: PoolEvent[] = [];
    strikeCue(state, angle, 0.45, events);
    runUntilSettled(state, 1 / 60, events);

    expect(state.balls[11].pocketed).toBe(true);
    expect(state.groups).toEqual(['stripes', 'solids']);
    expect(state.turn).toBe(0);
    expect(state.runs[0]).toBe(1);
    expect(state.longestRuns[0]).toBe(1);
    expect(longestRunOverall(state)).toBe(1);
    expect(
      events.some(
        (e) => e.type === 'group_assigned' && e.player === 0 && e.group === 'stripes',
      ),
    ).toBe(true);
  });

  it('18. cue placement validation rejects overlaps, pockets, and out-of-bounds', () => {
    const state = createGame({ mode: 'two', seed: 27 });
    clearTableForCustomSetup(state);
    putBall(state, 2, 300, 220);
    state.phase = 'ballInHand';

    expect(isValidCuePlacement(state, 5, 220)).toBe(false);
    expect(isValidCuePlacement(state, 440, 10)).toBe(false); // inside side pocket clearance
    expect(isValidCuePlacement(state, 310, 220)).toBe(false); // overlaps ball 2
    expect(placeCueBall(state, 310, 220)).toBe(false);
    expect(state.phase).toBe('ballInHand');

    const spot = findNearestValidCueSpot(state, 305, 220);
    expect(isValidCuePlacement(state, spot.x, spot.y)).toBe(true);
    expect(placeCueBall(state, spot.x, spot.y)).toBe(true);
    expect(state.phase).toBe('aim');
  });

  it('19. foul: hitting no object ball gives opponent ball-in-hand', () => {
    const state = createGame({ mode: 'two', seed: 28 });
    clearTableForCustomSetup(state);
    putBall(state, 0, 200, 220);
    putBall(state, 2, 700, 350);

    const events: PoolEvent[] = [];
    strikeCue(state, Math.PI, 0.3, events); // shoots left into rail, hits nothing
    runUntilSettled(state, 1 / 60, events);

    expect(state.turn).toBe(1);
    expect(state.phase).toBe('ballInHand');
    expect(events.some((e) => e.type === 'foul')).toBe(true);
    expect(
      events.some((e) => e.type === 'turn_change' && e.player === 1 && e.ballInHand),
    ).toBe(true);
  });

  it('20. foul: hitting opponent ball first gives opponent ball-in-hand', () => {
    const state = createGame({ mode: 'two', seed: 29 });
    clearTableForCustomSetup(state);
    state.groups = ['solids', 'stripes'];
    putBall(state, 0, 200, 220);
    putBall(state, 1, 200, 100);
    putBall(state, 10, 340, 220); // opponent's stripe

    const events: PoolEvent[] = [];
    strikeCue(state, 0, 0.35, events);
    runUntilSettled(state, 1 / 60, events);

    expect(state.turn).toBe(1);
    expect(state.phase).toBe('ballInHand');
    expect(events.some((e) => e.type === 'foul')).toBe(true);
  });

  it('21. rule: pocketing 8-ball early when own balls remain causes immediate loss', () => {
    const state = createGame({ mode: 'two', seed: 30 });
    clearTableForCustomSetup(state);
    state.groups = ['solids', 'stripes'];
    putBall(state, 0, 760, 120);
    putBall(state, 8, 848, 32);
    putBall(state, 3, 250, 300); // solid still remaining!

    const angle = Math.atan2(32 - 120, 848 - 760);
    const events: PoolEvent[] = [];
    strikeCue(state, angle, 0.5, events);
    runUntilSettled(state, 1 / 60, events);

    expect(state.phase).toBe('over');
    expect(state.winner).toBe(1);
    expect(state.winReason).toBe('Player 1 sank the 8-ball early');
    expect(events.some((e) => e.type === 'win' && e.winner === 1)).toBe(true);
  });

  it('22. rule: pocketing 8-ball while scratching causes immediate loss', () => {
    const state = createGame({ mode: 'two', seed: 31 });
    clearTableForCustomSetup(state);
    state.groups = ['solids', 'stripes'];
    // All solids cleared, only 8-ball left, but cue follows straight into pocket
    putBall(state, 0, 790, 90);
    putBall(state, 8, 848, 32);
    setSpin(state, 0, 0.9);

    const angle = Math.atan2(32 - 90, 848 - 790);
    const events: PoolEvent[] = [];
    strikeCue(state, angle, 0.72, events);
    runUntilSettled(state, 1 / 60, events);

    expect(state.balls[8].pocketed).toBe(true);
    expect(state.phase).toBe('over');
    expect(state.winner).toBe(1);
    expect(state.winReason).toBe('Player 1 scratched while sinking the 8-ball');
  });

  it('23. rule: clearing all 7 own balls and legally pocketing 8-ball wins', () => {
    const state = createGame({ mode: 'two', seed: 32 });
    clearTableForCustomSetup(state);
    state.groups = ['solids', 'stripes'];
    putBall(state, 0, 740, 140);
    putBall(state, 8, 848, 32);
    putBall(state, 10, 260, 310);

    const angle = Math.atan2(32 - 140, 848 - 740);
    const events: PoolEvent[] = [];
    setSpin(state, 0, -0.4); // draw slightly so cue does not follow into pocket
    strikeCue(state, angle, 0.48, events);
    runUntilSettled(state, 1 / 60, events);

    expect(state.balls[8].pocketed).toBe(true);
    expect(state.phase).toBe('over');
    expect(state.winner).toBe(0);
    expect(state.winReason).toBe('Player 1 sank the 8-ball cleanly');
    expect(events.some((e) => e.type === 'win' && e.winner === 0)).toBe(true);
  });

  it('24. rule: potting last own ball keeps turn and allows shooting 8-ball next', () => {
    const state = createGame({ mode: 'two', seed: 33 });
    clearTableForCustomSetup(state);
    state.groups = ['solids', 'stripes'];
    putBall(state, 0, 740, 140);
    putBall(state, 4, 848, 32); // last solid
    putBall(state, 8, 440, 220);

    const angle = Math.atan2(32 - 140, 848 - 740);
    const events: PoolEvent[] = [];
    strikeCue(state, angle, 0.45, events);
    runUntilSettled(state, 1 / 60, events);

    expect(remainingForGroup(state, 'solids')).toBe(0);
    expect(state.turn).toBe(0);
    expect(state.phase).toBe('aim');
    expect(state.runs[0]).toBe(1);
  });

  it('25. two-player mode alternates cleanly without entering cpuThink', () => {
    const state = createGame({ mode: 'two', seed: 34 });
    clearTableForCustomSetup(state);
    putBall(state, 0, 200, 220);
    putBall(state, 2, 420, 220);

    const events: PoolEvent[] = [];
    strikeCue(state, 0, 0.25, events);
    runUntilSettled(state, 1 / 60, events);

    expect(state.turn).toBe(1);
    expect(state.phase).toBe('aim');

    // Player 1 shoots safely without potting
    const angle = Math.atan2(state.balls[2].y - state.balls[0].y, state.balls[2].x - state.balls[0].x);
    strikeCue(state, angle, 0.2, events);
    runUntilSettled(state, 1 / 60, events);

    expect(state.turn).toBe(0);
    expect(state.phase).toBe('aim');
  });

  it('26. setMode switches cleanly between cpu and two-player modes', () => {
    const state = createGame({ mode: 'cpu', cpuLevel: 'good', seed: 35 });
    state.turn = 1;
    state.phase = 'cpuThink';
    state.cpuPlan = chooseComputerShot(state);
    setMode(state, 'two');
    expect(state.mode).toBe('two');
    expect(state.phase).toBe('aim');
    expect(state.cpuPlan).toBeNull();
  });

  it('27. computer opponent (all 3 levels) completes turn in <= 2.6s from aim', () => {
    const levels: CpuLevel[] = ['learns', 'good', 'verygood'];
    for (const level of levels) {
      const state = createGame({ mode: 'cpu', cpuLevel: level, seed: 50 });
      clearTableForCustomSetup(state);
      state.groups = ['solids', 'stripes'];
      state.turn = 1;
      state.phase = 'aim';
      putBall(state, 0, 400, 220);
      putBall(state, 12, 760, 120);
      putBall(state, 8, 440, 220);

      const events: PoolEvent[] = [];
      let elapsed = 0;
      let struck = false;
      while (elapsed <= 2.6) {
        step(state, 1 / 60, events);
        elapsed += 1 / 60;
        if ((state.phase as string) === 'moving') {
          struck = true;
          break;
        }
      }
      expect(struck).toBe(true);
      expect(elapsed).toBeLessThanOrEqual(2.6);
      runUntilSettled(state, 1 / 60, events);
      assertTableInvariants(state);
    }
  });

  it('28. computer opponent (all 3 levels) handles ball-in-hand legally in <= 2.6s', () => {
    const levels: CpuLevel[] = ['learns', 'good', 'verygood'];
    for (const level of levels) {
      const state = createGame({ mode: 'cpu', cpuLevel: level, seed: 60 });
      clearTableForCustomSetup(state);
      state.groups = ['solids', 'stripes'];
      state.turn = 1;
      state.phase = 'ballInHand';
      putBall(state, 11, 700, 140);
      putBall(state, 8, 440, 220);

      const events: PoolEvent[] = [];
      let elapsed = 0;
      let struck = false;
      while (elapsed <= 2.6) {
        step(state, 1 / 60, events);
        elapsed += 1 / 60;
        if ((state.phase as string) === 'moving') {
          struck = true;
          break;
        }
      }
      expect(struck).toBe(true);
      expect(elapsed).toBeLessThanOrEqual(2.6);

      const strikeEv = events.find((e) => e.type === 'strike');
      expect(strikeEv).toBeDefined();
      if (strikeEv && strikeEv.type === 'strike') {
        expect(isValidCuePlacement(state, strikeEv.x, strikeEv.y)).toBe(true);
      }
      runUntilSettled(state, 1 / 60, events);
      assertTableInvariants(state);
    }
  });

  it('29. computer skill differentiation: verygood pots significantly more than learns', () => {
    const measureLevel = (level: CpuLevel): number => {
      let potted = 0;
      for (let trial = 0; trial < 20; trial++) {
        const state = createGame({ mode: 'cpu', cpuLevel: level, seed: 500 + trial });
        clearTableForCustomSetup(state);
        state.groups = ['solids', 'stripes'];
        state.turn = 1;
        state.phase = 'aim';

        // Medium-long cut shot into top-right pocket
        putBall(state, 0, 260, 260 - (trial % 4) * 18);
        putBall(state, 11, 740, 140);
        putBall(state, 12, 520, 340);
        putBall(state, 8, 360, 130);

        const plan = chooseComputerShot(state);
        const events: PoolEvent[] = [];
        setSpin(state, plan.spinX, plan.spinY);
        strikeCue(state, plan.angle, plan.power, events);
        runUntilSettled(state, 1 / 60, events);

        if (state.balls[11].pocketed || state.balls[12].pocketed) {
          potted++;
        }
      }
      return potted;
    };

    const veryGoodPots = measureLevel('verygood');
    const learnsPots = measureLevel('learns');
    expect(veryGoodPots).toBeGreaterThanOrEqual(16);
    expect(veryGoodPots).toBeGreaterThan(learnsPots + 4);
  });

  it('30. setSpin clamps spin vector inside unit circle', () => {
    const state = createGame({ mode: 'two', seed: 70 });
    setSpin(state, 2, 2);
    expect(Math.hypot(state.spinX, state.spinY)).toBeCloseTo(1, 5);
    setSpin(state, -0.3, 0.4);
    expect(state.spinX).toBeCloseTo(-0.3, 5);
    expect(state.spinY).toBeCloseTo(0.4, 5);
  });

  it('31. strikeCue rejects invalid phases and out-of-range/NaN inputs', () => {
    const state = createGame({ mode: 'two', seed: 71 });
    const events: PoolEvent[] = [];
    expect(strikeCue(state, Number.NaN, 0.5, events)).toBe(false);
    expect(strikeCue(state, 0, Number.POSITIVE_INFINITY, events)).toBe(false);

    state.phase = 'ballInHand';
    expect(strikeCue(state, 0, 0.5, events)).toBe(false);
    state.phase = 'over';
    expect(strikeCue(state, 0, 0.5, events)).toBe(false);
  });

  it('32. pocketAnim advances smoothly after a ball is pocketed', () => {
    const state = createGame({ mode: 'two', seed: 72 });
    clearTableForCustomSetup(state);
    putBall(state, 0, 760, 120);
    putBall(state, 2, 848, 32);

    const angle = Math.atan2(32 - 120, 848 - 760);
    const events: PoolEvent[] = [];
    strikeCue(state, angle, 0.45, events);
    runUntilSettled(state, 1 / 60, events);
    for (let i = 0; i < 30; i++) step(state, 1 / 60, events);

    expect(state.balls[2].pocketed).toBe(true);
    expect(state.balls[2].pocketAnim).toBe(1);
  });

  it('33. setAimAngle normalizes arbitrary angles to [-pi, pi]', () => {
    const state = createGame({ mode: 'two', seed: 73 });
    setAimAngle(state, Math.PI * 3.5);
    expect(state.aimAngle).toBeGreaterThanOrEqual(-Math.PI);
    expect(state.aimAngle).toBeLessThanOrEqual(Math.PI);
    expect(state.aimAngle).toBeCloseTo(-Math.PI / 2, 5);
  });

  it('34. winReason names actor and foul reason clearly in CPU mode', () => {
    const state = createGame({ mode: 'cpu', cpuLevel: 'good', seed: 74 });
    clearTableForCustomSetup(state);
    state.groups = ['solids', 'stripes'];
    state.turn = 0;
    putBall(state, 0, 740, 140);
    putBall(state, 10, 810, 70);
    putBall(state, 8, 848, 32);

    const angle = Math.atan2(70 - 140, 810 - 740);
    const events: PoolEvent[] = [];
    strikeCue(state, angle, 0.72, events);
    runUntilSettled(state, 1 / 60, events);

    if (state.balls[8].pocketed) {
      expect(state.phase).toBe('over');
      expect(state.winner).toBe(1);
      expect(state.winReason).toContain('You fouled on the 8-ball');
    }
  });
});
