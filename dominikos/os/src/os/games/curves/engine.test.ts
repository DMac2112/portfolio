// CURVES engine tests (vitest, headless — no DOM/canvas/React).
// Covers determinism, safe spawns, countdown, wall collision & through wrap,
// trail collision & self-turn grace, gaps, all 6 pickups + toggle, scoring,
// multi-player configs, and a 200-round easy-vs-hard bot proof.
import { describe, it, expect } from 'vitest';
import {
  createGame,
  restartMatch,
  startNextRound,
  setTurn,
  step,
  clearStamps,
  getStampAt,
  selfGraceTicks,
  applyPickupEffect,
  computeTargetScore,
  castBotRay,
  ARENA_W,
  ARENA_H,
  SUB_DT,
  MAX_DT,
  COUNTDOWN_SECONDS,
  FIRST_COUNTDOWN_SECONDS,
  humansOut,
  ROUND_OVER_SECONDS,
  BASE_SPEED,
  BASE_RADIUS,
  THIN_RADIUS,
  THICK_RADIUS,
  GAP_DURATION,
  PICKUP_LIFETIME,
  BOT_RANGES,
  type MatchConfig,
  type CurvesEvent,
  type CurvesState,
  type PickupKind,
} from './engine';

function makeHumanVsBotConfig(botStrength: 'easy' | 'medium' | 'hard' = 'medium'): MatchConfig {
  return {
    pickupsEnabled: true,
    players: [
      { name: 'Player 1', colorIndex: 0, kind: 'human' },
      { name: 'Bot 1', colorIndex: 1, kind: 'bot', botStrength },
    ],
  };
}

function makeTwoHumansConfig(pickupsEnabled = false): MatchConfig {
  return {
    pickupsEnabled,
    players: [
      { name: 'Player 1', colorIndex: 0, kind: 'human' },
      { name: 'Player 2', colorIndex: 1, kind: 'human' },
    ],
  };
}

function advanceCountdown(state: CurvesState, events: CurvesEvent[] = []): void {
  const ticks = Math.ceil((FIRST_COUNTDOWN_SECONDS + 0.05) / SUB_DT);
  for (let i = 0; i < ticks && state.phase === 'countdown'; i++) {
    step(state, SUB_DT, events);
  }
}

/* ----------------------------- determinism ----------------------------- */

describe('determinism & lifecycle', () => {
  it('same seed + same inputs replays byte-identically', () => {
    const run = (): { s: CurvesState; ev: CurvesEvent[] } => {
      const s = createGame(makeHumanVsBotConfig('medium'), 4242);
      const ev: CurvesEvent[] = [];
      for (let i = 0; i < 240; i++) {
        if (i === 80) setTurn(s, 0, -1);
        if (i === 120) setTurn(s, 0, 1);
        if (i === 160) setTurn(s, 0, 0);
        step(s, SUB_DT, ev);
      }
      return { s, ev };
    };

    const a = run();
    const b = run();
    expect(a.ev).toEqual(b.ev);
    expect(a.s.players).toEqual(b.s.players);
    expect(a.s.grid).toEqual(b.s.grid);
    expect(a.s.ageGrid).toEqual(b.s.ageGrid);
  });

  it('different seeds produce different spawn layouts', () => {
    const a = createGame(makeTwoHumansConfig(), 101);
    const b = createGame(makeTwoHumansConfig(), 202);
    const samePos =
      a.players[0].x === b.players[0].x &&
      a.players[0].y === b.players[0].y &&
      a.players[1].x === b.players[1].x &&
      a.players[1].y === b.players[1].y;
    expect(samePos).toBe(false);
  });

  it('restartMatch resets scores, round, and grids without reallocating typed arrays', () => {
    const s = createGame(makeTwoHumansConfig(), 777);
    const gridRef = s.grid;
    const ageRef = s.ageGrid;
    advanceCountdown(s);
    for (let i = 0; i < 30; i++) step(s, SUB_DT, []);
    s.players[0].score = 8;
    s.round = 4;

    restartMatch(s, 777);
    expect(s.grid).toBe(gridRef);
    expect(s.ageGrid).toBe(ageRef);
    expect(s.round).toBe(1);
    expect(s.phase).toBe('countdown');
    expect(s.players[0].score).toBe(0);
    expect(s.players[1].score).toBe(0);
    expect(s.stampCount).toBe(0);
  });

  it('clamps dt to MAX_DT and ignores non-positive dt', () => {
    const a = createGame(makeTwoHumansConfig(), 11);
    const b = createGame(makeTwoHumansConfig(), 11);
    advanceCountdown(a);
    advanceCountdown(b);

    step(a, 10, []);
    step(b, MAX_DT, []);
    expect(a.players[0].x).toBeCloseTo(b.players[0].x, 9);
    expect(a.players[0].y).toBeCloseTo(b.players[0].y, 9);

    const prevX = a.players[0].x;
    step(a, 0, []);
    step(a, -0.5, []);
    expect(a.players[0].x).toBe(prevX);
  });
});

/* ------------------------ spawn safety & countdown ------------------------ */

describe('spawn safety & countdown', () => {
  it('spawns stay >= 105 px from all walls across 2..6 players and 30 seeds', () => {
    for (let n = 2; n <= 6; n++) {
      const players = Array.from({ length: n }, (_, i) => ({
        name: `P${i + 1}`,
        colorIndex: i,
        kind: 'bot' as const,
        botStrength: 'medium' as const,
      }));
      for (let seed = 1; seed <= 30; seed++) {
        const s = createGame({ players, pickupsEnabled: true }, seed);
        for (const p of s.players) {
          expect(p.x).toBeGreaterThanOrEqual(105);
          expect(p.x).toBeLessThanOrEqual(ARENA_W - 105);
          expect(p.y).toBeGreaterThanOrEqual(105);
          expect(p.y).toBeLessThanOrEqual(ARENA_H - 105);
        }
      }
    }
  });

  it('spawns maintain >= 90 px separation between every pair of players', () => {
    for (let n = 2; n <= 6; n++) {
      const players = Array.from({ length: n }, (_, i) => ({
        name: `P${i + 1}`,
        colorIndex: i,
        kind: 'human' as const,
      }));
      for (let seed = 1; seed <= 25; seed++) {
        const s = createGame({ players, pickupsEnabled: false }, seed * 17);
        for (let i = 0; i < n; i++) {
          for (let j = i + 1; j < n; j++) {
            const d = Math.hypot(s.players[i].x - s.players[j].x, s.players[i].y - s.players[j].y);
            expect(d).toBeGreaterThanOrEqual(90);
          }
        }
      }
    }
  });

  it('spawns face roughly inward toward the arena center', () => {
    const cx = ARENA_W * 0.5;
    const cy = ARENA_H * 0.5;
    const s = createGame(
      {
        pickupsEnabled: false,
        players: [
          { name: 'P1', colorIndex: 0, kind: 'human' },
          { name: 'P2', colorIndex: 1, kind: 'human' },
          { name: 'P3', colorIndex: 2, kind: 'human' },
          { name: 'P4', colorIndex: 3, kind: 'human' },
        ],
      },
      909,
    );

    for (const p of s.players) {
      const dx = cx - p.x;
      const dy = cy - p.y;
      const dot = Math.cos(p.angle) * dx + Math.sin(p.angle) * dy;
      expect(dot).toBeGreaterThan(0);
    }
  });

  it('holds players stationary for the first countdown then emits go and begins moving', () => {
    const s = createGame(makeTwoHumansConfig(), 55);
    const ev: CurvesEvent[] = [];
    const startX = s.players[0].x;
    const startY = s.players[0].y;

    for (let i = 0; i < 150; i++) step(s, SUB_DT, ev); // 2.5s
    expect(s.phase).toBe('countdown');
    expect(s.players[0].x).toBe(startX);
    expect(s.players[0].y).toBe(startY);
    expect(s.stampCount).toBe(0);
    expect(ev.some((e) => e.type === 'go')).toBe(false);

    for (let i = 0; i < 10; i++) step(s, SUB_DT, ev); // ~2.67s total
    expect(s.phase).toBe('playing');
    expect(ev.filter((e) => e.type === 'go').length).toBe(1);
    expect(Math.hypot(s.players[0].x - startX, s.players[0].y - startY)).toBeGreaterThan(1);
    expect(s.stampCount).toBeGreaterThan(0);
  });
});

/* --------------------- wall collision & through wrap ---------------------- */

describe('wall collision & through wrap', () => {
  it('eliminates a player hitting any of the 4 walls without through', () => {
    const wallCases: Array<{ x: number; y: number; angle: number }> = [
      { x: 6, y: 240, angle: Math.PI },
      { x: ARENA_W - 6, y: 240, angle: 0 },
      { x: 320, y: 6, angle: -Math.PI / 2 },
      { x: 320, y: ARENA_H - 6, angle: Math.PI / 2 },
    ];

    for (const c of wallCases) {
      const s = createGame(makeTwoHumansConfig(), 12);
      advanceCountdown(s);
      s.grid.fill(0);
      s.players[0].x = c.x;
      s.players[0].y = c.y;
      s.players[0].angle = c.angle;
      s.players[1].x = 320;
      s.players[1].y = 240;
      s.players[1].angle = 0;

      const ev: CurvesEvent[] = [];
      for (let i = 0; i < 10 && s.players[0].alive; i++) step(s, SUB_DT, ev);
      expect(s.players[0].alive).toBe(false);
      const kill = ev.find((e) => e.type === 'kill' && e.playerId === 1);
      expect(kill).toEqual({
        type: 'kill',
        playerId: 1,
        killerId: 0,
        cause: 'wall',
        x: expect.any(Number),
        y: expect.any(Number),
      });
    }
  });

  it('through wraps across horizontal and vertical boundaries without dying or streaking stamps', () => {
    const s = createGame(makeTwoHumansConfig(true), 33);
    advanceCountdown(s);
    s.grid.fill(0);
    clearStamps(s);

    const p = s.players[0];
    p.x = ARENA_W - 4;
    p.y = ARENA_H - 4;
    p.angle = Math.PI / 4; // heading diagonally down-right across both edges
    p.gapTimer = 99;
    applyPickupEffect(s, 0, 'through', p.x, p.y, []);

    s.players[1].x = 200;
    s.players[1].y = 200;
    s.players[1].angle = 0;
    s.players[1].gapTimer = 99;

    for (let i = 0; i < 12; i++) step(s, SUB_DT, []);
    expect(p.alive).toBe(true);
    expect(p.x).toBeGreaterThanOrEqual(0);
    expect(p.x).toBeLessThan(20);
    expect(p.y).toBeGreaterThanOrEqual(0);
    expect(p.y).toBeLessThan(20);

    for (let i = 0; i < s.stampCount; i++) {
      const st = getStampAt(s, i);
      expect(Math.abs(st.x2 - st.x1)).toBeLessThan(20);
      expect(Math.abs(st.y2 - st.y1)).toBeLessThan(20);
    }
  });

  it('does not falsely kill if through expires right as player moves inward from edge', () => {
    const s = createGame(makeTwoHumansConfig(), 34);
    advanceCountdown(s);
    s.grid.fill(0);
    const p = s.players[0];
    p.x = 1.0;
    p.y = 240;
    p.angle = 0; // moving inward
    p.throughTimer = 0;
    s.players[1].x = 300;
    s.players[1].y = 240;
    s.players[1].angle = 0;

    for (let i = 0; i < 5; i++) step(s, SUB_DT, []);
    expect(p.alive).toBe(true);
    expect(p.x).toBeGreaterThan(5);
  });

  it('clearStamps resets pending stamps to zero after reading', () => {
    const s = createGame(makeTwoHumansConfig(), 71);
    advanceCountdown(s);
    step(s, SUB_DT, []);
    expect(s.stampCount).toBeGreaterThan(0);
    const first = getStampAt(s, 0);
    expect(first.radius).toBe(BASE_RADIUS);
    clearStamps(s);
    expect(s.stampCount).toBe(0);
  });
});

/* ------------------- trail collision, self-grace & gaps ------------------- */

describe('trail collision, self-turn grace & gaps', () => {
  it('crossing an enemy trail eliminates the player and credits killerId', () => {
    const s = createGame(makeTwoHumansConfig(), 19);
    advanceCountdown(s);
    s.grid.fill(0);

    // Paint an explicit vertical wall for Player 2 at x = 340, y = 200..280
    for (let y = 200; y <= 280; y++) {
      for (let x = 338; x <= 342; x++) {
        s.grid[y * ARENA_W + x] = s.players[1].id;
        s.ageGrid[y * ARENA_W + x] = 1;
      }
    }

    s.players[0].x = 315;
    s.players[0].y = 240;
    s.players[0].angle = 0;
    s.players[1].x = 150;
    s.players[1].y = 150;
    s.players[1].angle = 0;

    const ev: CurvesEvent[] = [];
    for (let i = 0; i < 30 && s.players[0].alive; i++) step(s, SUB_DT, ev);

    expect(s.players[0].alive).toBe(false);
    expect(s.players[1].kills).toBe(1);
    expect(ev.some((e) => e.type === 'kill' && e.playerId === 1 && e.killerId === 2 && e.cause === 'trail')).toBe(true);
  });

  it('turning tightly in a circle never falsely self-kills during the arc', () => {
    const s = createGame(makeTwoHumansConfig(), 21);
    advanceCountdown(s);
    s.grid.fill(0);

    s.players[0].x = 320;
    s.players[0].y = 240;
    s.players[0].angle = 0;
    s.players[0].gapTimer = 99;
    s.players[1].x = 140;
    s.players[1].y = 140;
    s.players[1].angle = 0;
    s.players[1].gapTimer = 99;

    setTurn(s, 0, -1);
    // 70 ticks ~ 214 deg tight circle — must never self-collide
    for (let i = 0; i < 70; i++) step(s, SUB_DT, []);
    expect(s.players[0].alive).toBe(true);
  });

  it('scales selfGraceTicks when thick, preventing tight-turn false self-kill while catching full 360 loop', () => {
    const s = createGame(makeTwoHumansConfig(true), 22);
    advanceCountdown(s);
    s.grid.fill(0);

    const p = s.players[0];
    const normalGrace = selfGraceTicks(p);
    applyPickupEffect(s, 1, 'thick', p.x, p.y, []);
    const thickGrace = selfGraceTicks(p);
    expect(thickGrace).toBeGreaterThanOrEqual(normalGrace * 2);

    p.x = 320;
    p.y = 240;
    p.angle = 0;
    p.gapTimer = 99;
    s.players[1].x = 140;
    s.players[1].y = 140;
    s.players[1].angle = 0;
    s.players[1].gapTimer = 99;

    setTurn(s, 0, -1);
    for (let i = 0; i < 50; i++) step(s, SUB_DT, []);
    expect(p.alive).toBe(true);

    // Completing a full >360 circle hits the old >100-tick-old origin trail
    const ev: CurvesEvent[] = [];
    for (let i = 0; i < 90 && p.alive; i++) step(s, SUB_DT, ev);
    expect(p.alive).toBe(false);
    expect(ev.some((e) => e.type === 'kill' && e.playerId === 1 && e.cause === 'self')).toBe(true);
  });

  it('gaps lift the trail for 0.26s without stamping grid', () => {
    const s = createGame(makeTwoHumansConfig(), 29);
    advanceCountdown(s);
    s.grid.fill(0);

    const p = s.players[0];
    p.x = 200;
    p.y = 240;
    p.angle = 0;
    p.gapTimer = 0.01;
    s.players[1].x = 200;
    s.players[1].y = 140;
    s.players[1].angle = 0;
    s.players[1].gapTimer = 99;

    const ev: CurvesEvent[] = [];
    step(s, SUB_DT, ev); // triggers gap_start
    expect(p.gapRemaining).toBeCloseTo(GAP_DURATION, 2);
    const gapStartX = p.x;

    // Step across the gap (~16 ticks = 0.267s)
    for (let i = 0; i < 20; i++) step(s, SUB_DT, ev);
    expect(ev.some((e) => e.type === 'gap_start' && e.playerId === 1)).toBe(true);
    expect(ev.some((e) => e.type === 'gap_end' && e.playerId === 1)).toBe(true);

    // Midpoint of gap should have zero occupancy in grid
    const midX = Math.floor(gapStartX + BASE_SPEED * GAP_DURATION * 0.5);
    expect(s.grid[240 * ARENA_W + midX]).toBe(0);
  });

  it('a player can weave safely through an opponent trail gap', () => {
    const s = createGame(makeTwoHumansConfig(), 30);
    advanceCountdown(s);
    s.grid.fill(0);

    // Stamp P2 horizontal trail with a 28px gap at x = 300..328
    for (let x = 250; x < 300; x++) {
      for (let y = 238; y <= 242; y++) s.grid[y * ARENA_W + x] = 2;
    }
    for (let x = 328; x < 380; x++) {
      for (let y = 238; y <= 242; y++) s.grid[y * ARENA_W + x] = 2;
    }

    const p1 = s.players[0];
    p1.x = 314;
    p1.y = 220;
    p1.angle = Math.PI / 2;
    p1.gapTimer = 99;
    s.players[1].x = 150;
    s.players[1].y = 150;
    s.players[1].angle = 0;

    for (let i = 0; i < 25; i++) step(s, SUB_DT, []);
    expect(p1.alive).toBe(true);
    expect(p1.y).toBeGreaterThan(255);
  });
});

/* ------------------------ all 6 pickups & toggle ------------------------- */

describe('pickups (all 6 types + pickupsEnabled)', () => {
  it('never spawns pickups when pickupsEnabled is false', () => {
    const s = createGame(makeTwoHumansConfig(false), 88);
    advanceCountdown(s);
    const ev: CurvesEvent[] = [];
    for (let i = 0; i < 600; i++) {
      s.players[0].x = 320;
      s.players[0].y = 240;
      s.players[1].x = 200;
      s.players[1].y = 200;
      s.grid.fill(0);
      step(s, SUB_DT, ev);
    }
    expect(s.pickups.every((p) => !p.active)).toBe(true);
    expect(ev.some((e) => e.type === 'pickup_spawn')).toBe(false);
  });

  it('spawns pickups when enabled and expires uncollected pickups after ttl', () => {
    const s = createGame(makeTwoHumansConfig(true), 89);
    advanceCountdown(s);
    s.pickupSpawnTimer = 0.01;
    const ev: CurvesEvent[] = [];
    step(s, SUB_DT, ev);

    const active = s.pickups.find((p) => p.active);
    expect(active).toBeDefined();
    expect(ev.some((e) => e.type === 'pickup_spawn')).toBe(true);

    // Park players far away and advance past PICKUP_LIFETIME
    const targetId = active!.id;
    const ticks = Math.ceil((PICKUP_LIFETIME + 0.1) / SUB_DT);
    for (let i = 0; i < ticks; i++) {
      s.players[0].x = 120;
      s.players[0].y = 120;
      s.players[1].x = 520;
      s.players[1].y = 360;
      s.grid.fill(0);
      step(s, SUB_DT, []);
    }
    const stillThere = s.pickups.find((p) => p.active && p.id === targetId);
    expect(stillThere).toBeUndefined();
  });

  it('thin shrinks collector radius for 6s then reverts', () => {
    const s = createGame(makeTwoHumansConfig(true), 10);
    advanceCountdown(s);
    applyPickupEffect(s, 0, 'thin', 300, 200, []);
    expect(s.players[0].radius).toBe(THIN_RADIUS);
    expect(s.players[1].radius).toBe(BASE_RADIUS);

    for (let i = 0; i < Math.ceil(6.05 / SUB_DT); i++) {
      s.grid.fill(0);
      s.players[0].x = 200;
      s.players[0].y = 200;
      s.players[1].x = 400;
      s.players[1].y = 200;
      step(s, SUB_DT, []);
    }
    expect(s.players[0].radius).toBe(BASE_RADIUS);
  });

  it('thick enlarges all OTHER alive players for 5s then reverts', () => {
    const s = createGame(
      {
        pickupsEnabled: true,
        players: [
          { name: 'P1', colorIndex: 0, kind: 'human' },
          { name: 'P2', colorIndex: 1, kind: 'human' },
          { name: 'P3', colorIndex: 2, kind: 'human' },
        ],
      },
      10,
    );
    advanceCountdown(s);
    applyPickupEffect(s, 0, 'thick', 300, 200, []);
    expect(s.players[0].radius).toBe(BASE_RADIUS);
    expect(s.players[1].radius).toBe(THICK_RADIUS);
    expect(s.players[2].radius).toBe(THICK_RADIUS);

    for (let i = 0; i < Math.ceil(5.05 / SUB_DT); i++) {
      s.grid.fill(0);
      s.players[0].x = 180;
      s.players[0].y = 200;
      s.players[1].x = 320;
      s.players[1].y = 200;
      s.players[2].x = 460;
      s.players[2].y = 200;
      step(s, SUB_DT, []);
    }
    expect(s.players[1].radius).toBe(BASE_RADIUS);
    expect(s.players[2].radius).toBe(BASE_RADIUS);
  });

  it('fast boosts collector speed for 4.5s then reverts', () => {
    const s = createGame(makeTwoHumansConfig(true), 10);
    advanceCountdown(s);
    applyPickupEffect(s, 0, 'fast', 300, 200, []);
    expect(s.players[0].speed).toBeGreaterThan(BASE_SPEED);
    expect(s.players[1].speed).toBe(BASE_SPEED);

    for (let i = 0; i < Math.ceil(4.55 / SUB_DT); i++) {
      s.grid.fill(0);
      s.players[0].x = 200;
      s.players[0].y = 200;
      s.players[1].x = 400;
      s.players[1].y = 200;
      step(s, SUB_DT, []);
    }
    expect(s.players[0].speed).toBe(BASE_SPEED);
  });

  it('slow slows all OTHER alive players for 4.5s then reverts', () => {
    const s = createGame(makeTwoHumansConfig(true), 10);
    advanceCountdown(s);
    applyPickupEffect(s, 0, 'slow', 300, 200, []);
    expect(s.players[0].speed).toBe(BASE_SPEED);
    expect(s.players[1].speed).toBeLessThan(BASE_SPEED);

    for (let i = 0; i < Math.ceil(4.55 / SUB_DT); i++) {
      s.grid.fill(0);
      s.players[0].x = 200;
      s.players[0].y = 200;
      s.players[1].x = 400;
      s.players[1].y = 200;
      step(s, SUB_DT, []);
    }
    expect(s.players[1].speed).toBe(BASE_SPEED);
  });

  it('erase wipes grid, ageGrid, and pending stamps and emits erase event', () => {
    const s = createGame(makeTwoHumansConfig(true), 10);
    advanceCountdown(s);
    for (let i = 0; i < 15; i++) step(s, SUB_DT, []);
    expect(s.stampCount).toBeGreaterThan(0);

    const ev: CurvesEvent[] = [];
    applyPickupEffect(s, 0, 'erase', 320, 240, ev);
    expect(s.eraseCount).toBe(1);
    expect(s.stampCount).toBe(0);
    expect(s.grid.every((v) => v === 0)).toBe(true);
    expect(s.ageGrid.every((v) => v === 0)).toBe(true);
    expect(ev.some((e) => e.type === 'erase' && e.playerId === 1)).toBe(true);
  });

  it('through grants 6s wall-wrap to collector only and expires after 6s', () => {
    const s = createGame(makeTwoHumansConfig(true), 10);
    advanceCountdown(s);
    applyPickupEffect(s, 0, 'through', 300, 200, []);
    expect(s.players[0].throughTimer).toBe(6.0);
    expect(s.players[1].throughTimer).toBe(0);

    for (let i = 0; i < Math.ceil(6.05 / SUB_DT); i++) {
      s.grid.fill(0);
      s.players[0].x = 200;
      s.players[0].y = 200;
      s.players[1].x = 400;
      s.players[1].y = 200;
      step(s, SUB_DT, []);
    }
    expect(s.players[0].throughTimer).toBe(0);
  });

  it('collecting an active pickup on the arena triggers applyPickupEffect', () => {
    const s = createGame(makeTwoHumansConfig(true), 15);
    advanceCountdown(s);
    s.grid.fill(0);

    const kinds: PickupKind[] = ['thin', 'thick', 'fast', 'slow', 'erase', 'through'];
    for (const kind of kinds) {
      s.pickups[0].active = true;
      s.pickups[0].id = 99;
      s.pickups[0].kind = kind;
      s.pickups[0].x = s.players[0].x + 2;
      s.pickups[0].y = s.players[0].y;
      s.pickups[0].ttl = 10;

      const ev: CurvesEvent[] = [];
      step(s, SUB_DT, ev);
      expect(s.pickups[0].active).toBe(false);
      expect(ev.some((e) => e.type === 'pickup_collect' && e.kind === kind)).toBe(true);
      s.grid.fill(0);
    }
  });
});

/* ----------------------- scoring & round/match flow ----------------------- */

describe('scoring & round/match flow', () => {
  it('computeTargetScore follows max(10, 10 * (n - 1))', () => {
    expect(computeTargetScore(2)).toBe(10);
    expect(computeTargetScore(3)).toBe(20);
    expect(computeTargetScore(4)).toBe(30);
    expect(computeTargetScore(5)).toBe(40);
    expect(computeTargetScore(6)).toBe(50);
  });

  it('each elimination immediately awards +1 to every OTHER alive player', () => {
    const s = createGame(
      {
        pickupsEnabled: false,
        players: [
          { name: 'P1', colorIndex: 0, kind: 'human' },
          { name: 'P2', colorIndex: 1, kind: 'human' },
          { name: 'P3', colorIndex: 2, kind: 'human' },
          { name: 'P4', colorIndex: 3, kind: 'human' },
        ],
      },
      44,
    );
    expect(s.targetScore).toBe(30);
    advanceCountdown(s);
    s.grid.fill(0);

    // Park P2, P3, P4 safely near center; steer P1 into left wall
    s.players[1].x = 260; s.players[1].y = 200; s.players[1].angle = 0;
    s.players[2].x = 260; s.players[2].y = 250; s.players[2].angle = 0;
    s.players[3].x = 260; s.players[3].y = 300; s.players[3].angle = 0;
    s.players[0].x = 5; s.players[0].y = 240; s.players[0].angle = Math.PI;

    for (let i = 0; i < 6 && s.players[0].alive; i++) step(s, SUB_DT, []);
    expect(s.players[0].alive).toBe(false);
    expect(s.players[0].score).toBe(0);
    expect(s.players[1].score).toBe(1);
    expect(s.players[2].score).toBe(1);
    expect(s.players[3].score).toBe(1);

    // Now drive P2 into wall
    s.players[1].x = 5; s.players[1].y = 200; s.players[1].angle = Math.PI;
    for (let i = 0; i < 6 && s.players[1].alive; i++) step(s, SUB_DT, []);
    expect(s.players[1].alive).toBe(false);
    expect(s.players[2].score).toBe(2);
    expect(s.players[3].score).toBe(2);

    // Now drive P3 into wall -> P4 wins round with 3 points
    s.players[2].x = 5; s.players[2].y = 250; s.players[2].angle = Math.PI;
    for (let i = 0; i < 6 && s.players[2].alive; i++) step(s, SUB_DT, []);
    expect(s.players[3].score).toBe(3);
    expect(s.phase).toBe('round_over');
    expect(s.roundWinnerId).toBe(4);
  });

  it('round_over lasts 1.5s then advances to round 2 when below targetScore', () => {
    const s = createGame(makeTwoHumansConfig(), 50);
    advanceCountdown(s);
    s.grid.fill(0);
    s.players[0].x = 5; s.players[0].y = 240; s.players[0].angle = Math.PI;
    s.players[1].x = 320; s.players[1].y = 240; s.players[1].angle = 0;

    for (let i = 0; i < 6 && s.phase === 'playing'; i++) step(s, SUB_DT, []);
    expect(s.phase).toBe('round_over');

    // Step 1.4s -> still round_over
    for (let i = 0; i < Math.floor(1.4 / SUB_DT); i++) step(s, SUB_DT, []);
    expect(s.phase).toBe('round_over');

    // Step past 1.5s -> round 2 countdown
    const ev: CurvesEvent[] = [];
    for (let i = 0; i < 12; i++) step(s, SUB_DT, ev);
    expect(s.phase).toBe('countdown');
    expect(s.round).toBe(2);
    expect(ev.some((e) => e.type === 'round_start' && e.round === 2)).toBe(true);
    expect(s.grid.every((v) => v === 0)).toBe(true);
  });

  it('match_over triggers when top scorer >= targetScore after round_over', () => {
    const s = createGame(makeTwoHumansConfig(), 51);
    advanceCountdown(s);
    s.grid.fill(0);
    s.players[1].score = s.targetScore - 1;

    s.players[0].x = 5; s.players[0].y = 240; s.players[0].angle = Math.PI;
    s.players[1].x = 320; s.players[1].y = 240; s.players[1].angle = 0;

    for (let i = 0; i < 6 && s.phase === 'playing'; i++) step(s, SUB_DT, []);
    expect(s.players[1].score).toBe(s.targetScore);
    expect(s.phase).toBe('round_over');

    const ev: CurvesEvent[] = [];
    for (let i = 0; i < Math.ceil((ROUND_OVER_SECONDS + 0.1) / SUB_DT); i++) step(s, SUB_DT, ev);
    expect(s.phase).toBe('match_over');
    expect(s.matchWinnerId).toBe(2);
    expect(ev.some((e) => e.type === 'match_over' && e.winnerId === 2 && e.topScore === s.targetScore)).toBe(true);

    // Subsequent step() calls do not advance roundTime
    const rt = s.roundTime;
    step(s, SUB_DT, ev);
    expect(s.roundTime).toBe(rt);
  });
});

/* ------------------- multi-player configs & bot proof ------------------- */

describe('multi-player configs & 200-round bot proof', () => {
  it('supports 1 human vs 5 bots and 4 local humans with independent setTurn', () => {
    const s1v5 = createGame(
      {
        pickupsEnabled: true,
        players: [
          { name: 'You', colorIndex: 0, kind: 'human' },
          { name: 'B1', colorIndex: 1, kind: 'bot', botStrength: 'easy' },
          { name: 'B2', colorIndex: 2, kind: 'bot', botStrength: 'medium' },
          { name: 'B3', colorIndex: 3, kind: 'bot', botStrength: 'hard' },
          { name: 'B4', colorIndex: 4, kind: 'bot', botStrength: 'medium' },
          { name: 'B5', colorIndex: 5, kind: 'bot', botStrength: 'hard' },
        ],
      },
      123,
    );
    expect(s1v5.players.length).toBe(6);
    expect(s1v5.targetScore).toBe(50);
    advanceCountdown(s1v5);
    setTurn(s1v5, 0, -1);
    const a0 = s1v5.players[0].angle;
    step(s1v5, SUB_DT, []);
    expect(s1v5.players[0].angle).toBeLessThan(a0);

    const s4h = createGame(
      {
        pickupsEnabled: false,
        players: [
          { name: 'P1', colorIndex: 0, kind: 'human' },
          { name: 'P2', colorIndex: 1, kind: 'human' },
          { name: 'P3', colorIndex: 2, kind: 'human' },
          { name: 'P4', colorIndex: 3, kind: 'human' },
        ],
      },
      456,
    );
    advanceCountdown(s4h);
    const angles = s4h.players.map((p) => p.angle);
    setTurn(s4h, 0, -1);
    setTurn(s4h, 1, 1);
    setTurn(s4h, 2, 0);
    setTurn(s4h, 3, -1);
    step(s4h, SUB_DT, []);
    expect(s4h.players[0].angle).toBeLessThan(angles[0]);
    expect(s4h.players[1].angle).toBeGreaterThan(angles[1]);
    expect(s4h.players[2].angle).toBe(angles[2]);
    expect(s4h.players[3].angle).toBeLessThan(angles[3]);
  });

  it('bot raycast stops at walls normally and wraps cleanly with through active', () => {
    const s = createGame(makeHumanVsBotConfig('hard'), 60);
    advanceCountdown(s);
    s.grid.fill(0);
    const bot = s.players[1];
    bot.x = ARENA_W - 25;
    bot.y = 240;
    bot.angle = 0;
    bot.throughTimer = 0;

    const dNormal = castBotRay(s, bot, 0, BOT_RANGES.hard, false);
    expect(dNormal).toBeLessThan(30);

    bot.throughTimer = 4.0;
    const dThrough = castBotRay(s, bot, 0, BOT_RANGES.hard, false);
    expect(dThrough).toBe(BOT_RANGES.hard);
  });

  it('200-round bot proof: hard bots decisively beat easy bots with zero NaN, zero stuck rounds, and roundTime >= 2.0s', () => {
    const ROUNDS = 200;
    const MAX_TICKS_PER_ROUND = 3600; // 60s cap

    let easyPoints = 0;
    let hardPoints = 0;
    let easySurvival = 0;
    let hardSurvival = 0;
    let easyWins = 0;
    let hardWins = 0;

    const ev: CurvesEvent[] = [];

    for (let r = 0; r < ROUNDS; r++) {
      const s = createGame(
        {
          pickupsEnabled: true,
          targetScore: 999,
          players: [
            { name: 'Easy A', colorIndex: 0, kind: 'bot', botStrength: 'easy' },
            { name: 'Easy B', colorIndex: 1, kind: 'bot', botStrength: 'easy' },
            { name: 'Hard A', colorIndex: 2, kind: 'bot', botStrength: 'hard' },
            { name: 'Hard B', colorIndex: 3, kind: 'bot', botStrength: 'hard' },
          ],
        },
        5000 + r,
      );

      let ticks = 0;
      while (s.phase !== 'round_over' && ticks < MAX_TICKS_PER_ROUND) {
        ev.length = 0;
        step(s, SUB_DT, ev);
        ticks += 1;
      }

      // Nobody gets stuck
      expect(s.phase).toBe('round_over');
      // Safe spawns + 1.1s countdown guarantee round never ends in < 2.0s
      expect(s.roundTime).toBeGreaterThanOrEqual(2.0);

      for (const p of s.players) {
        expect(Number.isFinite(p.x)).toBe(true);
        expect(Number.isFinite(p.y)).toBe(true);
        expect(Number.isFinite(p.angle)).toBe(true);
        expect(Number.isFinite(p.speed)).toBe(true);
        expect(Number.isFinite(p.survivalTime)).toBe(true);
      }

      easyPoints += s.players[0].score + s.players[1].score;
      hardPoints += s.players[2].score + s.players[3].score;
      easySurvival += s.players[0].survivalTime + s.players[1].survivalTime;
      hardSurvival += s.players[2].survivalTime + s.players[3].survivalTime;

      if (s.roundWinnerId === 1 || s.roundWinnerId === 2) easyWins += 1;
      if (s.roundWinnerId === 3 || s.roundWinnerId === 4) hardWins += 1;

      // Also verify startNextRound works cleanly
      if (r === 0) {
        startNextRound(s, ev);
        expect(s.phase).toBe('countdown');
      }
    }

    expect(hardPoints).toBeGreaterThan(easyPoints * 1.4);
    expect(hardSurvival).toBeGreaterThan(easySurvival * 1.2);
    expect(hardWins).toBeGreaterThan(easyWins * 2);
  });
});

describe('a match that stays fair', () => {
  const two = () =>
    createGame(
      {
        players: [
          { name: 'P1', colorIndex: 0, kind: 'human' },
          { name: 'Bot 1', colorIndex: 1, kind: 'bot' },
        ],
        pickupsEnabled: false,
      },
      3,
    );

  it('plays another round when the leaders are level at the target', () => {
    const s = two();
    s.players[0].score = s.targetScore;
    s.players[1].score = s.targetScore;
    s.phase = 'round_over';
    s.phaseTimer = 0.001;
    step(s, SUB_DT, []);
    expect(s.phase).toBe('countdown');
    expect(s.round).toBe(2);
  });

  it('gives only the first round the long countdown', () => {
    const s = two();
    expect(s.phaseTimer).toBe(FIRST_COUNTDOWN_SECONDS);
    s.phase = 'round_over';
    s.phaseTimer = 0.001;
    step(s, SUB_DT, []);
    expect(s.phaseTimer).toBe(COUNTDOWN_SECONDS);
  });

  it('knows when no human is left in the round', () => {
    const s = two();
    expect(humansOut(s)).toBe(false);
    s.players[0].alive = false;
    expect(humansOut(s)).toBe(true);
  });
});
