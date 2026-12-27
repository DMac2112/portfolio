// Gym Pop engine tests (vitest, headless — no DOM/canvas/React).
import { describe, it, expect } from 'vitest';
import {
  WORLD_W, WORLD_H, FLOOR_Y, CEIL_Y, WALL_PAD, PLAY_LEFT, PLAY_RIGHT,
  FIXED_DT, MAX_DT, GRAVITY, PLAYER_W, PLAYER_H, PLAYER_HALF_W, PLAYER_SPEED,
  START_LIVES, ROPE_SPEED, ROPE_HALF_W, LEVEL_COUNT,
  MAX_BALLS, MAX_ROPES, MAX_PICKUPS, MAX_BLOCKS,
  BALL_SIZES, LEVELS,
  createGame, restartGame, releaseStart, setPlayerInput, step,
  bounceVy, countActiveBalls, computeJanitorBot,
  type GymPopState, type GymPopEvent, type BallSize,
} from './engine';

function assertFiniteState(s: GymPopState): void {
  expect(Number.isFinite(s.timeLeft)).toBe(true);
  expect(Number.isFinite(s.slowT)).toBe(true);
  expect(Number.isFinite(s.phaseTimer)).toBe(true);
  expect(Number.isFinite(s.totalScore)).toBe(true);
  expect(Number.isFinite(s.comboT)).toBe(true);
  expect(Number.isFinite(s.animTime)).toBe(true);
  expect(Number.isFinite(s.accum)).toBe(true);

  for (const p of s.players) {
    expect(Number.isFinite(p.x)).toBe(true);
    expect(Number.isFinite(p.vx)).toBe(true);
    expect(Number.isFinite(p.walkPhase)).toBe(true);
    expect(Number.isFinite(p.invulnT)).toBe(true);
    expect(Number.isFinite(p.doubleT)).toBe(true);
    if (p.active) {
      expect(p.x).toBeGreaterThanOrEqual(PLAY_LEFT + PLAYER_HALF_W);
      expect(p.x).toBeLessThanOrEqual(PLAY_RIGHT - PLAYER_HALF_W);
    }
  }

  for (const b of s.balls) {
    if (!b.active) continue;
    const r = BALL_SIZES[b.size].radius;
    expect(Number.isFinite(b.x)).toBe(true);
    expect(Number.isFinite(b.y)).toBe(true);
    expect(Number.isFinite(b.vx)).toBe(true);
    expect(Number.isFinite(b.vy)).toBe(true);
    expect(Number.isFinite(b.rot)).toBe(true);
    expect(b.x).toBeGreaterThanOrEqual(PLAY_LEFT + r - 0.01);
    expect(b.x).toBeLessThanOrEqual(PLAY_RIGHT - r + 0.01);
    expect(b.y).toBeGreaterThanOrEqual(CEIL_Y + r - 0.01);
    expect(b.y).toBeLessThanOrEqual(FLOOR_Y - r + 0.01);
  }
}

function advanceToPlay(s: GymPopState, events: GymPopEvent[] = []): void {
  if (s.phase === 'level_intro' && s.waitingStart) {
    releaseStart(s);
    return;
  }
  for (let i = 0; i < 80 && s.phase === 'level_intro'; i++) {
    step(s, 1 / 60, events);
  }
}

function clearAllBallsExceptOne(s: GymPopState): void {
  let kept = false;
  for (let i = 0; i < MAX_BALLS; i++) {
    const b = s.balls[i];
    if (!b.active) continue;
    if (!kept) {
      kept = true;
    } else {
      b.active = false;
    }
  }
}

/* --------------------- determinism, seed & timestep ---------------------- */

describe('determinism, seed & fixed timestep', () => {
  it('same seed produces identical state and event logs under bot play', () => {
    const s1 = createGame({ mode: '1p', seed: 123456 });
    const s2 = createGame({ mode: '1p', seed: 123456 });
    const ev1: GymPopEvent[] = [];
    const ev2: GymPopEvent[] = [];

    for (let f = 0; f < 600; f++) {
      const i1 = computeJanitorBot(s1, 0, 'skilled');
      const i2 = computeJanitorBot(s2, 0, 'skilled');
      setPlayerInput(s1, 0, i1.move, i1.shoot);
      setPlayerInput(s2, 0, i2.move, i2.shoot);
      step(s1, 1 / 60, ev1);
      step(s2, 1 / 60, ev2);
    }

    expect(ev1).toEqual(ev2);
    expect(s1.totalScore).toBe(s2.totalScore);
    expect(s1.rng).toBe(s2.rng);
    expect(s1.players[0].x).toBe(s2.players[0].x);
    expect(s1.levelIndex).toBe(s2.levelIndex);
  });

  it('different seeds remain valid and diverge on pickup RNG draws', () => {
    const s1 = createGame({ seed: 111 });
    const s2 = createGame({ seed: 999999 });
    expect(s1.seeded).toBe(true);
    expect(s2.seeded).toBe(true);
    expect(s1.seed).not.toBe(s2.seed);

    const ev1: GymPopEvent[] = [];
    const ev2: GymPopEvent[] = [];
    advanceToPlay(s1, ev1);
    advanceToPlay(s2, ev2);
    // Align a ball directly above player for immediate pop
    for (let k = 0; k < 20; k++) {
      const b1 = s1.balls[0];
      const b2 = s2.balls[0];
      b1.active = true;
      b1.size = 0;
      b1.x = 400;
      b1.y = 350;
      b1.vx = 0;
      b1.vy = 0;
      b2.active = true;
      b2.size = 0;
      b2.x = 400;
      b2.y = 350;
      b2.vx = 0;
      b2.vy = 0;
      setPlayerInput(s1, 0, 0, true);
      setPlayerInput(s2, 0, 0, true);
      for (let f = 0; f < 15; f++) {
        step(s1, 1 / 60, ev1);
        step(s2, 1 / 60, ev2);
      }
      setPlayerInput(s1, 0, 0, false);
      setPlayerInput(s2, 0, 0, false);
      step(s1, 1 / 60, ev1);
      step(s2, 1 / 60, ev2);
      s1.phase = 'play';
      s2.phase = 'play';
    }
    expect(s1.rng).not.toBe(s2.rng);
  });

  it('unseeded createGame sets seeded = false and initializes valid pools', () => {
    const s = createGame();
    expect(s.seeded).toBe(false);
    expect(s.balls.length).toBe(MAX_BALLS);
    expect(s.ropes.length).toBe(MAX_ROPES);
    expect(s.pickups.length).toBe(MAX_PICKUPS);
    expect(s.blocks.length).toBe(MAX_BLOCKS);
    expect(WORLD_W).toBe(800);
    expect(WORLD_H).toBe(500);
    expect(WALL_PAD).toBe(18);
    expect(PLAY_LEFT).toBe(18);
    expect(PLAY_RIGHT).toBe(782);
    expect(PLAYER_W).toBe(28);
    assertFiniteState(s);
  });

  it('restartGame resets progress and replays seeded sequence cleanly', () => {
    const s = createGame({ mode: '1p', seed: 777 });
    const evA: GymPopEvent[] = [];
    for (let f = 0; f < 240; f++) {
      const inp = computeJanitorBot(s, 0, 'skilled');
      setPlayerInput(s, 0, inp.move, inp.shoot);
      step(s, 1 / 60, evA);
    }

    restartGame(s, { mode: '1p', seed: 777 });
    expect(s.totalScore).toBe(0);
    expect(s.levelIndex).toBe(0);
    expect(s.players[0].lives).toBe(START_LIVES);
    expect(s.phase).toBe('level_intro');

    const evB: GymPopEvent[] = [];
    for (let f = 0; f < 240; f++) {
      const inp = computeJanitorBot(s, 0, 'skilled');
      setPlayerInput(s, 0, inp.move, inp.shoot);
      step(s, 1 / 60, evB);
    }
    expect(evB).toEqual(evA);
  });

  it('fixed-timestep invariance: 1/60s steps match 1/120s steps identically', () => {
    const s60 = createGame({ mode: '1p', seed: 55 });
    const s120 = createGame({ mode: '1p', seed: 55 });
    const ev60: GymPopEvent[] = [];
    const ev120: GymPopEvent[] = [];

    for (let f = 0; f < 120; f++) {
      const inp = computeJanitorBot(s60, 0, 'skilled');
      setPlayerInput(s60, 0, inp.move, inp.shoot);
      setPlayerInput(s120, 0, inp.move, inp.shoot);
      step(s60, 1 / 60, ev60);
      step(s120, FIXED_DT, ev120);
      step(s120, FIXED_DT, ev120);
    }

    expect(ev60).toEqual(ev120);
    expect(s60.animTime).toBe(s120.animTime);
    expect(s60.balls[0].x).toBeCloseTo(s120.balls[0].x, 10);
    expect(s60.balls[0].y).toBeCloseTo(s120.balls[0].y, 10);
    expect(s60.players[0].x).toBeCloseTo(s120.players[0].x, 10);
  });

  it('step ignores invalid/non-positive dt and clamps oversized dt to MAX_DT', () => {
    const s = createGame({ seed: 9 });
    const ev: GymPopEvent[] = [];
    step(s, 0, ev);
    step(s, -0.1, ev);
    step(s, Number.NaN, ev);
    expect(s.animTime).toBe(0);

    step(s, 10, ev);
    expect(s.animTime).toBeCloseTo(MAX_DT, 9);
  });
});

/* ------------------------ levels & spawn safety -------------------------- */

describe('all 10 levels & spawn safety', () => {
  it('defines 10 distinct named levels with positive time limits', () => {
    expect(LEVELS.length).toBe(LEVEL_COUNT);
    expect(LEVEL_COUNT).toBe(10);
    const names = new Set<string>();
    for (const lvl of LEVELS) {
      expect(lvl.name.length).toBeGreaterThan(0);
      names.add(lvl.name);
      expect(lvl.timeLimit).toBeGreaterThanOrEqual(45);
      expect(lvl.balls.length).toBeGreaterThanOrEqual(1);
    }
    expect(names.size).toBe(10);
  });

  it('gives a beginner extra time on the first two levels', () => {
    expect(LEVELS.map((l) => l.timeLimit)).toEqual([75, 65, 55, 55, 65, 60, 65, 65, 75, 80]);
  });

  it('keeps all level balls inside bounds and clear of 1P/2P player spawns', () => {
    const spawnXs = [300, 400, 500];
    const playerTop = FLOOR_Y - PLAYER_H + 6;
    for (const lvl of LEVELS) {
      for (const b of lvl.balls) {
        const r = BALL_SIZES[b.size].radius;
        expect(b.x - r).toBeGreaterThanOrEqual(PLAY_LEFT);
        expect(b.x + r).toBeLessThanOrEqual(PLAY_RIGHT);
        expect(b.y - r).toBeGreaterThanOrEqual(CEIL_Y);
        expect(b.y + r).toBeLessThan(playerTop - 100);
        for (const sx of spawnXs) {
          const overlapsX = Math.abs(b.x - sx) < r + PLAYER_HALF_W;
          const overlapsY = b.y + r >= playerTop;
          expect(overlapsX && overlapsY).toBe(false);
        }
      }
    }
  });

  it('keeps all level blocks inside playfield and above player head height', () => {
    const playerTop = FLOOR_Y - PLAYER_H;
    for (const lvl of LEVELS) {
      expect(lvl.blocks.length).toBeLessThanOrEqual(MAX_BLOCKS);
      for (const bl of lvl.blocks) {
        expect(bl.x).toBeGreaterThanOrEqual(PLAY_LEFT);
        expect(bl.x + bl.w).toBeLessThanOrEqual(PLAY_RIGHT);
        expect(bl.y).toBeGreaterThan(CEIL_Y);
        expect(bl.y + bl.h).toBeLessThan(playerTop - 60);
      }
    }
  });
});

/* ----------------------- intro, movement & 1P/2P ------------------------- */

describe('intro, movement & 1P/2P modes', () => {
  it('holds Level 1 in waitingStart until input/releaseStart and auto-starts Levels 2-10 on timer', () => {
    const s1 = createGame({ seed: 1 });
    const ev1: GymPopEvent[] = [];
    expect(s1.phase).toBe('level_intro');
    expect(s1.waitingStart).toBe(true);

    // Hold for 10 seconds with no input: Level 1 stays paused and timer never drains
    for (let f = 0; f < 600; f++) step(s1, 1 / 60, ev1);
    expect(s1.phase).toBe('level_intro');
    expect(s1.waitingStart).toBe(true);
    expect(s1.timeLeft).toBe(LEVELS[0].timeLimit);

    // Any active player input starts play immediately
    setPlayerInput(s1, 0, 1, false);
    step(s1, 1 / 60, ev1);
    expect(s1.phase).toBe('play');
    expect(s1.waitingStart).toBe(false);

    // releaseStart also releases Level 1 cleanly (e.g. canvas tap)
    const sTap = createGame({ seed: 1 });
    expect(sTap.waitingStart).toBe(true);
    releaseStart(sTap);
    expect(sTap.phase).toBe('play');
    expect(sTap.waitingStart).toBe(false);

    // Levels 2-10 do not wait and auto-start cleanly on the 0.65s timer
    for (let lvl = 1; lvl < LEVEL_COUNT; lvl++) {
      const sNext = createGame({ seed: 1, startLevel: lvl });
      const evNext: GymPopEvent[] = [];
      expect(sNext.phase).toBe('level_intro');
      expect(sNext.waitingStart).toBe(false);
      for (let f = 0; f < 45 && sNext.phase === 'level_intro'; f++) {
        step(sNext, 1 / 60, evNext);
      }
      expect(sNext.phase).toBe('play');
    }
  });

  it('clamps player movement to walls and updates facing & walkPhase', () => {
    const s = createGame({ seed: 2 });
    const ev: GymPopEvent[] = [];
    advanceToPlay(s, ev);

    setPlayerInput(s, 0, -1, false);
    for (let f = 0; f < 180; f++) step(s, 1 / 60, ev);
    expect(s.players[0].x).toBe(PLAY_LEFT + PLAYER_HALF_W);
    expect(s.players[0].facing).toBe(-1);
    expect(s.players[0].walkPhase).toBeGreaterThan(0);

    setPlayerInput(s, 0, 1, false);
    for (let f = 0; f < 300; f++) step(s, 1 / 60, ev);
    expect(s.players[0].x).toBe(PLAY_RIGHT - PLAYER_HALF_W);
    expect(s.players[0].facing).toBe(1);
    expect(PLAYER_SPEED).toBe(275);
  });

  it('spawns 2P co-op janitors at 300 and 500 with independent controls', () => {
    const s = createGame({ mode: '2p', seed: 3 });
    expect(s.players[0].active).toBe(true);
    expect(s.players[1].active).toBe(true);
    expect(s.players[0].x).toBe(300);
    expect(s.players[1].x).toBe(500);

    const ev: GymPopEvent[] = [];
    advanceToPlay(s, ev);
    setPlayerInput(s, 0, -1, true);
    setPlayerInput(s, 1, 1, false);
    for (let f = 0; f < 15; f++) step(s, 1 / 60, ev);

    expect(s.players[0].x).toBeLessThan(300);
    expect(s.players[1].x).toBeGreaterThan(500);
    expect(ev.some((e) => e.type === 'shoot' && e.owner === 0)).toBe(true);
    expect(ev.some((e) => e.type === 'shoot' && e.owner === 1)).toBe(false);
  });
});

/* -------------------- rope firing, cap, ceiling & blocks ----------------- */

describe('rope firing, cap, ceiling & blocks', () => {
  it('fires straight up at ROPE_SPEED and stops at ceiling', () => {
    const s = createGame({ seed: 10 });
    const ev: GymPopEvent[] = [];
    advanceToPlay(s, ev);
    // Move ball out of center line
    s.balls[0].x = 120;
    s.balls[0].vx = 0;

    setPlayerInput(s, 0, 0, true);
    step(s, 1 / 60, ev);
    expect(ev.some((e) => e.type === 'shoot')).toBe(true);
    expect(s.ropes[0].active).toBe(true);
    const yAfter1Frame = s.ropes[0].topY;
    expect(yAfter1Frame).toBeCloseTo(FLOOR_Y - PLAYER_H + 6 - ROPE_SPEED / 60, 4);

    setPlayerInput(s, 0, 0, false);
    for (let f = 0; f < 60; f++) step(s, 1 / 60, ev);
    expect(s.ropes[0].active).toBe(false);
    expect(ev.some((e) => e.type === 'rope_stop' && e.y === CEIL_Y)).toBe(true);
  });

  it('enforces single-rope cap and re-fires while held once slot opens', () => {
    const s = createGame({ seed: 11 });
    const ev: GymPopEvent[] = [];
    advanceToPlay(s, ev);
    s.balls[0].x = 120;
    s.balls[0].vx = 0;

    setPlayerInput(s, 0, 0, true);
    for (let f = 0; f < 20; f++) step(s, 1 / 60, ev);
    const shootCountEarly = ev.filter((e) => e.type === 'shoot').length;
    expect(shootCountEarly).toBe(1);

    // Wait for rope to hit ceiling while still holding shoot
    for (let f = 0; f < 40; f++) step(s, 1 / 60, ev);
    const shootCountAfterClear = ev.filter((e) => e.type === 'shoot').length;
    expect(shootCountAfterClear).toBe(2);
  });

  it('double pickup allows 2 simultaneous ropes with edge-detected taps', () => {
    const s = createGame({ seed: 12 });
    const ev: GymPopEvent[] = [];
    advanceToPlay(s, ev);
    s.balls[0].x = 120;
    s.balls[0].vx = 0;
    s.players[0].doubleT = 10;

    // Holding shoot fires only 1 rope on a single tap
    setPlayerInput(s, 0, 0, true);
    for (let f = 0; f < 15; f++) step(s, 1 / 60, ev);
    expect(s.ropes.filter((r) => r.active).length).toBe(1);

    // Release and tap again to launch 2nd simultaneous rope
    setPlayerInput(s, 0, 0, false);
    step(s, 1 / 60, ev);
    setPlayerInput(s, 0, 0.5, true);
    step(s, 1 / 60, ev);
    expect(s.ropes.filter((r) => r.active).length).toBe(2);
    expect(ROPE_HALF_W).toBe(6);
  });

  it('stops ropes against wooden blocks and protects balls above blocks', () => {
    const s = createGame({ seed: 13, startLevel: 3 }); // Level 4: Vault Box
    const ev: GymPopEvent[] = [];
    advanceToPlay(s, ev);
    clearAllBallsExceptOne(s);
    // Put ball directly above the block (x=400, y=180; block is x:335..465, y:245..265)
    s.balls[0].x = 400;
    s.balls[0].y = 180;
    s.balls[0].vx = 0;
    s.balls[0].vy = 0;

    setPlayerInput(s, 0, 0, true);
    for (let f = 0; f < 30; f++) step(s, 1 / 60, ev);

    expect(ev.some((e) => e.type === 'rope_stop')).toBe(true);
    expect(ev.some((e) => e.type === 'pop')).toBe(false);
    expect(countActiveBalls(s)).toBe(1);
  });
});

/* ---------------- ball splitting, combo, bounce & blocks ----------------- */

describe('ball splitting cascade, combo, bounce & blocks', () => {
  it('splits size 3 -> 2 -> 1 -> 0 -> gone with symmetric velocities and upward pop', () => {
    const s = createGame({ seed: 20, startLevel: 2 }); // Level 3: Big Red (1x size-3)
    const ev: GymPopEvent[] = [];
    advanceToPlay(s, ev);

    expect(countActiveBalls(s)).toBe(1);
    expect(s.balls[0].size).toBe(3);

    // Move size-3 ball straight over player
    s.balls[0].x = 400;
    s.balls[0].y = 320;
    s.balls[0].vx = 0;
    s.balls[0].vy = 0;

    setPlayerInput(s, 0, 0, true);
    for (let f = 0; f < 10; f++) step(s, 1 / 60, ev);

    expect(countActiveBalls(s)).toBe(2);
    const active2 = s.balls.filter((b) => b.active);
    expect(active2[0].size).toBe(2);
    expect(active2[1].size).toBe(2);
    expect(active2[0].vx).toBe(-BALL_SIZES[2].speedX);
    expect(active2[1].vx).toBe(BALL_SIZES[2].speedX);
    expect(active2[0].vy).toBeLessThanOrEqual(-195);
    expect(active2[1].vy).toBeLessThanOrEqual(-195);

    // Pop remaining balls size-by-size (largest first) until cleared (2 -> 4 -> 8 -> 0)
    const popEach = () => {
      let target: (typeof s.balls)[number] | null = null;
      for (const b of s.balls) {
        if (!b.active) continue;
        if (!target || b.size > target.size) target = b;
      }
      if (!target) return;
      // Keep other balls safely parked while popping target cleanly
      for (const b of s.balls) {
        if (!b.active || b === target) continue;
        b.x = 120;
        b.y = 140;
        b.vx = 0;
        b.vy = 0;
      }
      target.x = 400;
      target.y = 360;
      target.vx = 0;
      target.vy = 0;
      setPlayerInput(s, 0, 0, false);
      step(s, 1 / 60, ev);
      setPlayerInput(s, 0, 0, true);
      for (let f = 0; f < 15; f++) step(s, 1 / 60, ev);
    };
    for (let i = 0; i < 2; i++) popEach();
    expect(countActiveBalls(s)).toBe(4);
    for (let i = 0; i < 4; i++) popEach();
    expect(countActiveBalls(s)).toBe(8);
    for (let i = 0; i < 8; i++) popEach();
    expect(countActiveBalls(s)).toBe(0);
    expect(s.phase).toBe('level_clear');
  });

  it('increments combo up to 4x within 2.4s and resets after window expires', () => {
    const s = createGame({ seed: 21 });
    const ev: GymPopEvent[] = [];
    advanceToPlay(s, ev);

    // Park 6 size-0 balls away from center, then pop 5 quickly and 6th after combo window expires
    for (let i = 0; i < 6; i++) {
      const b = s.balls[i];
      b.active = true;
      b.size = 0;
      b.x = 120;
      b.y = 200;
      b.vx = 0;
      b.vy = 0;
    }
    s.players[0].invulnT = 20;

    for (let k = 0; k < 5; k++) {
      const b = s.balls[k];
      b.x = 400;
      b.y = 350;
      b.vx = 0;
      b.vy = 0;
      setPlayerInput(s, 0, 0, false);
      step(s, 1 / 60, ev);
      setPlayerInput(s, 0, 0, true);
      for (let f = 0; f < 14; f++) step(s, 1 / 60, ev);
    }

    expect(s.combo).toBe(5);
    expect(s.bestCombo).toBe(5);

    // Wait 2.5s without popping so combo window expires
    setPlayerInput(s, 0, 0, false);
    for (let f = 0; f < 150; f++) step(s, 1 / 60, ev);
    expect(s.combo).toBe(0);

    // Pop 6th ball -> combo restarts at 1
    s.balls[5].x = 400;
    s.balls[5].y = 350;
    s.balls[5].vx = 0;
    s.balls[5].vy = 0;
    setPlayerInput(s, 0, 0, true);
    for (let f = 0; f < 14; f++) step(s, 1 / 60, ev);

    const pops = ev.filter((e): e is Extract<GymPopEvent, { type: 'pop' }> => e.type === 'pop');
    expect(pops.length).toBe(6);
    expect(pops[0].combo).toBe(1);
    expect(pops[4].combo).toBe(5);
    expect(pops[4].points).toBe(BALL_SIZES[0].points * 4); // capped at 4x
    expect(pops[5].combo).toBe(1);
    expect(s.bestCombo).toBe(5);
  });

  it('rebounds each ball size to its constant specified bounceHeight', () => {
    const sizes: BallSize[] = [0, 1, 2, 3];
    for (const sz of sizes) {
      const s = createGame({ seed: 22 });
      const ev: GymPopEvent[] = [];
      advanceToPlay(s, ev);
      clearAllBallsExceptOne(s);
      s.players[0].x = 120;

      const r = BALL_SIZES[sz].radius;
      const b = s.balls[0];
      b.size = sz;
      b.x = 500;
      b.y = FLOOR_Y - r - 2;
      b.vx = 0;
      b.vy = 100;

      let minY = FLOOR_Y;
      for (let f = 0; f < 180; f++) {
        step(s, 1 / 60, ev);
        if (b.y < minY) minY = b.y;
      }

      const expectedPeakY = FLOOR_Y - r - BALL_SIZES[sz].bounceHeight;
      expect(bounceVy(sz)).toBeCloseTo(-Math.sqrt(2 * GRAVITY * BALL_SIZES[sz].bounceHeight), 8);
      expect(Math.abs(minY - expectedPeakY)).toBeLessThan(3.5);
    }
  });

  it('bounces balls cleanly off walls, ceiling, and wooden blocks without sticking', () => {
    const s = createGame({ seed: 23, startLevel: 3 }); // Vault Box
    const ev: GymPopEvent[] = [];
    advanceToPlay(s, ev);
    clearAllBallsExceptOne(s);
    s.players[0].invulnT = 20;

    const b = s.balls[0];
    b.size = 1;
    b.x = 400;
    b.y = 245 - BALL_SIZES[1].radius - 2;
    b.vx = 0;
    b.vy = 10;

    let peakUpVy = 0;
    for (let f = 0; f < 60; f++) {
      step(s, 1 / 60, ev);
      if (-b.vy > peakUpVy) peakUpVy = -b.vy;
    }
    expect(b.y).toBeLessThanOrEqual(245 - BALL_SIZES[1].radius + 0.1);
    expect(peakUpVy).toBeGreaterThanOrEqual(170);
    assertFiniteState(s);
  });
});

/* ------------------------------ pickups ---------------------------------- */

describe('pickups: shield, slow & double', () => {
  it('pickups fall at 170 px/s to FLOOR_Y - 12 and expire after 6.5s ttl', () => {
    const s = createGame({ seed: 30 });
    const ev: GymPopEvent[] = [];
    advanceToPlay(s, ev);
    s.players[0].x = 120;
    s.balls[0].x = 650;

    s.pickups[0].active = true;
    s.pickups[0].kind = 'shield';
    s.pickups[0].x = 400;
    s.pickups[0].y = 200;
    s.pickups[0].vy = 170;
    s.pickups[0].ttl = 6.5;

    for (let f = 0; f < 120; f++) step(s, 1 / 60, ev); // 2s -> landed
    expect(s.pickups[0].active).toBe(true);
    expect(s.pickups[0].y).toBe(FLOOR_Y - 12);

    for (let f = 0; f < 420; f++) step(s, 1 / 60, ev); // +7s -> expired
    expect(s.pickups[0].active).toBe(false);
  });

  it('shield absorbs hit, emits shield_break, and grants invulnerability', () => {
    const s = createGame({ seed: 31 });
    const ev: GymPopEvent[] = [];
    advanceToPlay(s, ev);

    s.pickups[0].active = true;
    s.pickups[0].kind = 'shield';
    s.pickups[0].x = 400;
    s.pickups[0].y = FLOOR_Y - 12;
    s.pickups[0].vy = 0;
    s.pickups[0].ttl = 5;

    step(s, 1 / 60, ev);
    expect(s.players[0].shield).toBe(true);
    expect(ev.some((e) => e.type === 'pickup_collect' && e.kind === 'shield')).toBe(true);

    // Drop ball onto player
    s.balls[0].x = 400;
    s.balls[0].y = FLOOR_Y - 24;
    s.balls[0].vy = 150;
    step(s, 1 / 60, ev);

    expect(s.players[0].shield).toBe(false);
    expect(s.players[0].lives).toBe(START_LIVES);
    expect(s.players[0].invulnT).toBeGreaterThan(1.0);
    expect(s.balls[0].vy).toBeLessThanOrEqual(-250);
    expect(ev.some((e) => e.type === 'shield_break')).toBe(true);
  });

  it('slow pickup reduces ball speed to 35% for 4.5s', () => {
    const s = createGame({ seed: 32 });
    const ev: GymPopEvent[] = [];
    advanceToPlay(s, ev);

    const b = s.balls[0];
    b.x = 200;
    b.y = 180;
    b.vy = 0;
    const startX = b.x;
    const vx = b.vx;

    s.slowT = 4.5;
    for (let f = 0; f < 60; f++) step(s, 1 / 60, ev); // 1 second
    expect(b.x - startX).toBeCloseTo(vx * 0.35, 1);
    expect(s.slowT).toBeCloseTo(3.5, 2);
  });
});

/* ------------------- hits, lives, timeout & progression ------------------ */

describe('player hits, lives, timeout & progression', () => {
  it('1P hit enters hit_pause, reloads level with invulnerability, and ends on 0 lives', () => {
    const s = createGame({ mode: '1p', seed: 40 });
    const ev: GymPopEvent[] = [];
    advanceToPlay(s, ev);
    expect(s.lastLossReason).toBeNull();

    // First hit
    s.balls[0].x = 400;
    s.balls[0].y = FLOOR_Y - 24;
    step(s, 1 / 60, ev);
    expect(s.players[0].lives).toBe(2);
    expect(s.phase).toBe('hit_pause');
    expect(s.lastLossReason).toBe('hit');
    expect(ev.some((e) => e.type === 'player_hit' && e.reason === 'hit')).toBe(true);

    // Wait out hit_pause (0.85s) -> new attempt clears lastLossReason
    for (let f = 0; f < 60; f++) step(s, 1 / 60, ev);
    expect(s.phase).toBe('play');
    expect(s.lastLossReason).toBeNull();
    expect(s.players[0].invulnT).toBeGreaterThan(0.8);

    // Lose remaining 2 lives
    s.players[0].invulnT = 0;
    s.balls[0].x = 400;
    s.balls[0].y = FLOOR_Y - 24;
    step(s, 1 / 60, ev);
    for (let f = 0; f < 60; f++) step(s, 1 / 60, ev);

    s.players[0].invulnT = 0;
    s.balls[0].x = 400;
    s.balls[0].y = FLOOR_Y - 24;
    step(s, 1 / 60, ev);

    expect(s.players[0].lives).toBe(0);
    expect(s.phase).toBe('game_over');
    expect(s.lastLossReason).toBe('hit');
    expect(ev.some((e) => e.type === 'game_over' && e.reason === 'hit')).toBe(true);

    restartGame(s, { mode: '1p', seed: 40 });
    expect(s.lastLossReason).toBeNull();
  });

  it('2P co-op keeps live play when one janitor is hit or eliminated until both hit 0', () => {
    const s = createGame({ mode: '2p', seed: 41 });
    const ev: GymPopEvent[] = [];
    advanceToPlay(s, ev);

    s.balls[0].x = 300;
    s.balls[0].y = FLOOR_Y - 24;
    step(s, 1 / 60, ev);

    expect(s.players[0].lives).toBe(2);
    expect(s.players[1].lives).toBe(3);
    expect(s.phase).toBe('play');
    expect(s.players[0].invulnT).toBeGreaterThan(1.5);

    // Eliminate P0 completely
    for (let hit = 0; hit < 2; hit++) {
      s.players[0].invulnT = 0;
      s.balls[0].x = 300;
      s.balls[0].y = FLOOR_Y - 24;
      step(s, 1 / 60, ev);
    }
    expect(s.players[0].lives).toBe(0);
    expect(s.players[0].active).toBe(false);
    expect(s.players[1].active).toBe(true);
    expect(s.phase).toBe('play');

    // Eliminate P1 -> game_over
    for (let hit = 0; hit < 3; hit++) {
      s.players[1].invulnT = 0;
      s.balls[0].x = 500;
      s.balls[0].y = FLOOR_Y - 24;
      step(s, 1 / 60, ev);
    }
    expect(s.phase).toBe('game_over');
  });

  it('timeout costs a life, sets timeout reason, and resets level if lives remain', () => {
    const s = createGame({ mode: '1p', seed: 42 });
    const ev: GymPopEvent[] = [];
    advanceToPlay(s, ev);

    s.timeLeft = 0.01;
    step(s, 1 / 60, ev);
    expect(s.players[0].lives).toBe(2);
    expect(s.phase).toBe('hit_pause');
    expect(s.lastLossReason).toBe('timeout');
    expect(ev.some((e) => e.type === 'player_hit' && e.reason === 'timeout')).toBe(true);

    for (let f = 0; f < 60; f++) step(s, 1 / 60, ev);
    expect(s.phase).toBe('play');
    expect(s.lastLossReason).toBeNull();
    expect(s.timeLeft).toBeGreaterThan(LEVELS[0].timeLimit - 0.25);
    expect(s.timeLeft).toBeLessThanOrEqual(LEVELS[0].timeLimit);

    // Run out remaining 2 lives via timeout -> game_over with reason 'timeout'
    for (let life = 0; life < 2; life++) {
      s.timeLeft = 0.01;
      step(s, 1 / 60, ev);
      for (let f = 0; f < 60 && s.phase === 'hit_pause'; f++) step(s, 1 / 60, ev);
    }
    expect(s.phase).toBe('game_over');
    expect(s.lastLossReason).toBe('timeout');
    expect(ev.some((e) => e.type === 'game_over' && e.reason === 'timeout')).toBe(true);
  });

  it('awards time bonus on level clear and triggers victory after level 10', () => {
    const s = createGame({ mode: '1p', seed: 43, startLevel: 8 }); // Level 9
    const ev: GymPopEvent[] = [];
    advanceToPlay(s, ev);

    // Clear level 9 directly
    for (let i = 0; i < MAX_BALLS; i++) s.balls[i].active = false;
    s.balls[0].active = true;
    s.balls[0].size = 0;
    s.balls[0].x = 400;
    s.balls[0].y = 350;
    s.balls[0].vx = 0;
    s.balls[0].vy = 0;

    setPlayerInput(s, 0, 0, true);
    for (let f = 0; f < 15; f++) step(s, 1 / 60, ev);
    expect(s.phase).toBe('level_clear');
    expect(ev.some((e) => e.type === 'level_clear' && e.levelIndex === 8 && e.timeBonus > 0)).toBe(true);

    // Wait out level_clear (1.25s) + level_intro (0.65s) -> Level 10
    setPlayerInput(s, 0, 0, false);
    for (let f = 0; f < 125; f++) step(s, 1 / 60, ev);
    expect(s.levelIndex).toBe(9);
    expect(s.phase).toBe('play');

    // Clear Level 10 -> victory
    for (let i = 0; i < MAX_BALLS; i++) s.balls[i].active = false;
    s.balls[0].active = true;
    s.balls[0].size = 0;
    s.balls[0].x = 400;
    s.balls[0].y = 350;
    s.balls[0].vx = 0;
    s.balls[0].vy = 0;
    setPlayerInput(s, 0, 0, true);
    for (let f = 0; f < 15; f++) step(s, 1 / 60, ev);

    expect(s.phase).toBe('victory');
    expect(ev.some((e) => e.type === 'victory')).toBe(true);
  });
});

/* ------------------------- bot matches & AI tests ------------------------ */

describe('bot AI & multi-level full matches', () => {
  it('computeJanitorBot returns idle when inactive or after game ends', () => {
    const s = createGame({ mode: '1p', seed: 50 });
    expect(computeJanitorBot(s, 1, 'skilled')).toEqual({ move: 0, shoot: false });
    s.phase = 'game_over';
    expect(computeJanitorBot(s, 0, 'skilled')).toEqual({ move: 0, shoot: false });
  });

  it('skilled 1P bot clears far more levels and scores higher than beginner across 6 seeded runs', () => {
    const seeds = [101, 202, 303, 404, 505, 606];
    let skilledTotalScore = 0;
    let beginnerTotalScore = 0;
    let skilledTotalLevels = 0;
    let beginnerTotalLevels = 0;

    for (const seed of seeds) {
      const sSkilled = createGame({ mode: '1p', seed });
      const evS: GymPopEvent[] = [];
      for (let f = 0; f < 9000; f++) {
        if (sSkilled.phase === 'game_over' || sSkilled.phase === 'victory') break;
        const inp = computeJanitorBot(sSkilled, 0, 'skilled');
        setPlayerInput(sSkilled, 0, inp.move, inp.shoot);
        step(sSkilled, 1 / 60, evS);
      }
      assertFiniteState(sSkilled);
      expect(sSkilled.levelIndex >= 1 || sSkilled.phase === 'victory').toBe(true);
      skilledTotalScore += sSkilled.totalScore;
      skilledTotalLevels += sSkilled.phase === 'victory' ? LEVEL_COUNT : sSkilled.levelIndex;

      const sBeg = createGame({ mode: '1p', seed });
      const evB: GymPopEvent[] = [];
      for (let f = 0; f < 9000; f++) {
        if (sBeg.phase === 'game_over' || sBeg.phase === 'victory') break;
        const inp = computeJanitorBot(sBeg, 0, 'beginner');
        setPlayerInput(sBeg, 0, inp.move, inp.shoot);
        step(sBeg, 1 / 60, evB);
      }
      assertFiniteState(sBeg);
      beginnerTotalScore += sBeg.totalScore;
      beginnerTotalLevels += sBeg.phase === 'victory' ? LEVEL_COUNT : sBeg.levelIndex;
    }

    expect(skilledTotalScore).toBeGreaterThan(beginnerTotalScore * 2);
    expect(skilledTotalLevels).toBeGreaterThan(beginnerTotalLevels);
  });

  it('two skilled co-op bots clear multiple levels cleanly across 4 seeded 2P matches', () => {
    const seeds = [701, 702, 703, 704];
    for (const seed of seeds) {
      const s = createGame({ mode: '2p', seed });
      const ev: GymPopEvent[] = [];
      for (let f = 0; f < 7200; f++) {
        if (s.phase === 'game_over' || s.phase === 'victory') break;
        const i0 = computeJanitorBot(s, 0, 'skilled');
        const i1 = computeJanitorBot(s, 1, 'skilled');
        setPlayerInput(s, 0, i0.move, i0.shoot);
        setPlayerInput(s, 1, i1.move, i1.shoot);
        step(s, 1 / 60, ev);
      }
      assertFiniteState(s);
      expect(s.levelIndex >= 2 || s.phase === 'victory').toBe(true);
      expect(s.totalScore).toBeGreaterThan(1500);
      expect(s.popsTotal).toBeGreaterThan(15);
    }
  });

  it('200 seeded plays across all 10 levels (1P & 2P, random inputs + bots) stay finite and unstuck', () => {
    const ev: GymPopEvent[] = [];

    for (let run = 0; run < 200; run++) {
      const startLevel = run % LEVEL_COUNT;
      const mode = run % 2 === 0 ? '1p' : '2p';
      const seed = (run + 1) * 2654435761;
      let prng = seed >>> 0;
      const rand = () => {
        prng = (Math.imul(1664525, prng) + 1013904223) >>> 0;
        return prng / 4294967296;
      };

      const s = createGame({ mode, seed, startLevel });
      const strategy = run % 3; // 0: randomized inputs, 1: beginner bot + noise, 2: skilled bot
      let mv0 = 0;
      let mv1 = 0;
      let sh0 = false;
      let sh1 = false;

      for (let f = 0; f < 720; f++) {
        if (s.phase === 'game_over' || s.phase === 'victory') break;

        if (strategy === 0) {
          if (f % 10 === 0) {
            mv0 = rand() * 2 - 1;
            mv1 = rand() * 2 - 1;
            sh0 = rand() < 0.45;
            sh1 = rand() < 0.45;
          }
          setPlayerInput(s, 0, mv0, sh0);
          if (mode === '2p') setPlayerInput(s, 1, mv1, sh1);
        } else if (strategy === 1) {
          const b0 = computeJanitorBot(s, 0, 'beginner');
          setPlayerInput(s, 0, b0.move + (rand() - 0.5) * 0.25, b0.shoot || rand() < 0.05);
          if (mode === '2p') {
            const b1 = computeJanitorBot(s, 1, 'beginner');
            setPlayerInput(s, 1, b1.move + (rand() - 0.5) * 0.25, b1.shoot || rand() < 0.05);
          }
        } else {
          const b0 = computeJanitorBot(s, 0, 'skilled');
          setPlayerInput(s, 0, b0.move, b0.shoot);
          if (mode === '2p') {
            const b1 = computeJanitorBot(s, 1, 'skilled');
            setPlayerInput(s, 1, b1.move, b1.shoot);
          }
        }

        ev.length = 0;
        step(s, 1 / 60, ev);

        if (f % 120 === 119) {
          assertFiniteState(s);
          for (let bi = 0; bi < MAX_BALLS; bi++) {
            const b = s.balls[bi];
            if (!b.active) continue;
            expect(Math.abs(b.vx)).toBeGreaterThanOrEqual(BALL_SIZES[0].speedX * 0.5);
            for (let ki = 0; ki < MAX_BLOCKS; ki++) {
              const bl = s.blocks[ki];
              if (!bl.active) continue;
              const r = BALL_SIZES[b.size].radius;
              const insideX = b.x > bl.x + 2 && b.x < bl.x + bl.w - 2;
              const insideY = b.y > bl.y + 2 && b.y < bl.y + bl.h - 2;
              expect(insideX && insideY && r > 4).toBe(false);
            }
          }
        }
      }

      assertFiniteState(s);
      const progressed =
        s.phase === 'game_over' ||
        s.phase === 'victory' ||
        s.levelIndex > startLevel ||
        s.popsTotal > 0 ||
        s.timeLeft < LEVELS[startLevel].timeLimit;
      expect(progressed).toBe(true);
    }
  });
});

describe('difficulty curve', () => {
  // A robot that aims well but sees the court a quarter of a second late stands in for a beginner.
  const clearRate = (level: number): number => {
    const runs = 20;
    let wins = 0;
    for (let n = 0; n < runs; n++) {
      const s = createGame({ mode: '1p', seed: n * 31 + 5, startLevel: level });
      const seen: { move: number; shoot: boolean }[] = [];
      const events: GymPopEvent[] = [];
      for (let f = 0; f < 60 * 90; f++) {
        seen.push(computeJanitorBot(s, 0, 'skilled'));
        const inp = seen.length > 15 ? seen.shift()! : { move: 0.1, shoot: false };
        events.length = 0;
        setPlayerInput(s, 0, inp.move, inp.shoot);
        step(s, 1 / 60, events);
        if (events.some((e) => e.type === 'level_clear' || e.type === 'victory')) {
          wins++;
          break;
        }
        if (s.phase === 'game_over') break;
      }
    }
    return (wins / runs) * 100;
  };

  it('lets a slow beginner through the first levels and then gets gently harder', () => {
    const rates = LEVELS.map((_, level) => clearRate(level));
    rates.slice(0, 3).forEach((r) => expect(r).toBeGreaterThanOrEqual(85));
    rates.slice(3, 6).forEach((r) => expect(r).toBeGreaterThanOrEqual(60));
    rates.slice(6).forEach((r) => expect(r).toBeGreaterThanOrEqual(40));
    for (let i = 1; i < rates.length; i++) {
      expect(rates[i]).toBeLessThanOrEqual(rates[i - 1] + 5);
      expect(rates[i]).toBeGreaterThanOrEqual(rates[i - 1] - 12);
    }
  });
});
