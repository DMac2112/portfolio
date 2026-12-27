// Snow Smash engine tests (Vitest, headless — no DOM/canvas/React).
// Covers determinism, two-beat timing, whiff rules, launch curves, snowball growth,
// every terrain feature, 5-throw series lifecycle, and a 200-round Beginner vs Skilled bot proof.
import { describe, it, expect } from 'vitest';
import {
  newGame,
  restart,
  pressAction,
  step,
  featureAt,
  round1,
  PX_PER_M,
  THROWS_PER_GAME,
  lastTryNeed,
  DROP_X,
  DROP_Y,
  DROP_GRAVITY,
  STRIKE_Y,
  BALL_START_RADIUS,
  BALL_MAX_RADIUS,
  HOLE_MIN_X,
  LANDED_WAIT_S,
  MAX_DT,
  type SnowSmashState,
  type SnowSmashEvent,
  type TerrainFeature,
} from './engine';

function makeFeature(
  id: number,
  kind: TerrainFeature['kind'],
  x: number,
  width: number,
): TerrainFeature {
  return { id, kind, x, width, triggered: false, animT: 0 };
}

function dropToY(s: SnowSmashState, targetY: number, ev: SnowSmashEvent[]): void {
  pressAction(s, ev); // ready -> dropping
  for (let i = 0; i < 600 && s.phase === 'dropping' && s.ball.y > targetY; i++) {
    step(s, 1 / 120, ev);
  }
}

function stepUntilIdle(s: SnowSmashState, ev: SnowSmashEvent[], maxSteps = 6000): number {
  let steps = 0;
  while (s.phase === 'flight' && steps < maxSteps) {
    step(s, 1 / 60, ev);
    steps++;
  }
  return steps;
}

function clearFeatures(s: SnowSmashState): void {
  s.features = [];
  s.terrainCursor = 0;
}

/* ------------------------------- determinism ------------------------------ */

describe('determinism', () => {
  it('replays byte-identically for the same seed and input sequence', () => {
    const run = (): { s: SnowSmashState; ev: SnowSmashEvent[] } => {
      const s = newGame(4242);
      const ev: SnowSmashEvent[] = [];
      dropToY(s, STRIKE_Y, ev);
      pressAction(s, ev);
      stepUntilIdle(s, ev);
      return { s, ev };
    };
    const a = run();
    const b = run();
    expect(JSON.stringify(a.s)).toBe(JSON.stringify(b.s));
    expect(a.ev).toEqual(b.ev);
  });

  it('produces distinct terrain layouts for different seeds', () => {
    const a = newGame(101);
    const b = newGame(202);
    const sigA = a.features.slice(0, 12).map((f) => `${f.kind}:${f.x}:${f.width}`);
    const sigB = b.features.slice(0, 12).map((f) => `${f.kind}:${f.x}:${f.width}`);
    expect(sigA).not.toEqual(sigB);
  });

  it('supports unseeded Math.random mode when seed is omitted', () => {
    const orig = Math.random;
    Math.random = () => 0.4;
    try {
      const s = newGame();
      expect(s.seeded).toBe(false);
      expect(s.features.length).toBeGreaterThan(10);
      expect(s.features[0].kind).toBe('bump');
    } finally {
      Math.random = orig;
    }
  });
});

/* --------------------------- drop & whiff rules --------------------------- */

describe('drop timing and whiffs', () => {
  it('ready state holds snowball perched without falling', () => {
    const s = newGame(1);
    const ev: SnowSmashEvent[] = [];
    for (let i = 0; i < 120; i++) step(s, 1 / 60, ev);
    expect(s.phase).toBe('ready');
    expect(s.ball.x).toBe(DROP_X);
    expect(s.ball.y).toBe(DROP_Y);
    expect(s.ball.vy).toBe(0);
    expect(ev.length).toBe(0);
  });

  it('pressAction in ready enters dropping and emits drop', () => {
    const s = newGame(1);
    const ev: SnowSmashEvent[] = [];
    expect(pressAction(s, ev)).toBe(true);
    expect(s.phase).toBe('dropping');
    expect(ev).toEqual([{ type: 'drop', x: DROP_X, y: DROP_Y }]);
  });

  it('ball falls from DROP_Y under DROP_GRAVITY to STRIKE_Y in ~0.70s', () => {
    const s = newGame(1);
    const ev: SnowSmashEvent[] = [];
    pressAction(s, ev);
    let t = 0;
    while (s.ball.y > STRIKE_Y && t < 2) {
      step(s, 1 / 120, ev);
      t += 1 / 120;
    }
    const expected = Math.sqrt((2 * (DROP_Y - STRIKE_Y)) / DROP_GRAVITY);
    expect(t).toBeCloseTo(expected, 1);
    expect(s.phase).toBe('dropping');
  });

  it('swinging too early (y > 142) whiffs at 0.0 m', () => {
    const s = newGame(1);
    const ev: SnowSmashEvent[] = [];
    pressAction(s, ev);
    step(s, 0.05, ev); // still high near y=209
    expect(s.ball.y).toBeGreaterThan(142);
    pressAction(s, ev);
    expect(s.phase).toBe('landed');
    expect(s.yetiAnim).toBe('whiff');
    expect(s.throws).toEqual([0]);
    expect(ev.some((e) => e.type === 'whiff')).toBe(true);
    expect(ev.some((e) => e.type === 'landed' && e.distance === 0)).toBe(true);
  });

  it('swinging too late (y < 14) whiffs at 0.0 m', () => {
    const s = newGame(1);
    const ev: SnowSmashEvent[] = [];
    dropToY(s, 13.8, ev);
    expect(s.phase).toBe('dropping');
    expect(s.ball.y).toBeLessThan(14);
    pressAction(s, ev);
    expect(s.phase).toBe('landed');
    expect(s.yetiAnim).toBe('whiff');
    expect(s.throws).toEqual([0]);
    expect(ev.some((e) => e.type === 'whiff')).toBe(true);
  });

  it('missing completely lets snowball hit ground and auto-whiff at 0.0 m', () => {
    const s = newGame(1);
    const ev: SnowSmashEvent[] = [];
    pressAction(s, ev);
    for (let i = 0; i < 180 && s.phase === 'dropping'; i++) {
      step(s, 1 / 60, ev);
    }
    expect(s.phase).toBe('landed');
    expect(s.yetiAnim).toBe('whiff');
    expect(s.throws).toEqual([0]);
    expect(ev.some((e) => e.type === 'whiff')).toBe(true);
  });
});

/* -------------------------- hit angle & speed curves ---------------------- */

describe('hit curves', () => {
  it('sweet-spot hit near STRIKE_Y produces ~39 deg angle and max speed ~860', () => {
    const s = newGame(1);
    clearFeatures(s);
    const ev: SnowSmashEvent[] = [];
    dropToY(s, STRIKE_Y, ev);
    pressAction(s, ev);
    expect(s.phase).toBe('flight');
    const hit = ev.find((e) => e.type === 'hit');
    expect(hit).toBeDefined();
    if (hit && hit.type === 'hit') {
      expect(hit.quality).toBeGreaterThan(0.98);
      expect(hit.angleDeg).toBeGreaterThan(37);
      expect(hit.angleDeg).toBeLessThan(41);
      expect(hit.speed).toBeGreaterThan(850);
    }
  });

  it('early/high hit produces flatter skimmer angle (14..28 deg)', () => {
    const s = newGame(1);
    const ev: SnowSmashEvent[] = [];
    dropToY(s, 126, ev);
    pressAction(s, ev);
    const hit = ev.find((e) => e.type === 'hit');
    expect(hit).toBeDefined();
    if (hit && hit.type === 'hit') {
      expect(hit.angleDeg).toBeGreaterThanOrEqual(14);
      expect(hit.angleDeg).toBeLessThanOrEqual(28);
      expect(hit.speed).toBeLessThan(900);
    }
  });

  it('late/low hit produces steeper high lob (52..68 deg)', () => {
    const s = newGame(1);
    const ev: SnowSmashEvent[] = [];
    dropToY(s, 22, ev);
    pressAction(s, ev);
    const hit = ev.find((e) => e.type === 'hit');
    expect(hit).toBeDefined();
    if (hit && hit.type === 'hit') {
      expect(hit.angleDeg).toBeGreaterThanOrEqual(52);
      expect(hit.angleDeg).toBeLessThanOrEqual(68);
      expect(hit.speed).toBeLessThan(900);
    }
  });

  it('sweet-spot hit flies farther than early or late edge hits on plain snow', () => {
    const launchAt = (y: number): number => {
      const s = newGame(7);
      clearFeatures(s);
      const ev: SnowSmashEvent[] = [];
      dropToY(s, y, ev);
      pressAction(s, ev);
      stepUntilIdle(s, ev);
      return s.throws[0];
    };
    const center = launchAt(STRIKE_Y);
    const early = launchAt(130);
    const late = launchAt(20);
    expect(center).toBeGreaterThan(early * 1.4);
    expect(center).toBeGreaterThan(late * 2);
  });

  it('pressAction during flight is a no-op', () => {
    const s = newGame(1);
    const ev: SnowSmashEvent[] = [];
    dropToY(s, STRIKE_Y, ev);
    pressAction(s, ev);
    const vx = s.ball.vx;
    const vy = s.ball.vy;
    expect(pressAction(s, ev)).toBe(false);
    expect(s.ball.vx).toBe(vx);
    expect(s.ball.vy).toBe(vy);
  });
});

/* ----------------------- flight, growth & invariants ---------------------- */

describe('flight, growth, and stability', () => {
  it('clamps dt to MAX_DT so large frames cannot teleport', () => {
    const a = newGame(1);
    const b = newGame(1);
    dropToY(a, STRIKE_Y, []);
    dropToY(b, STRIKE_Y, []);
    pressAction(a, []);
    pressAction(b, []);
    step(a, 5, []);
    step(b, MAX_DT, []);
    expect(a.ball.x).toBeCloseTo(b.ball.x, 9);
    expect(a.ball.y).toBeCloseTo(b.ball.y, 9);
  });

  it('ignores non-positive or NaN dt safely', () => {
    const s = newGame(1);
    dropToY(s, STRIKE_Y, []);
    pressAction(s, []);
    const snap = JSON.stringify(s);
    step(s, 0, []);
    step(s, -0.5, []);
    step(s, Number.NaN, []);
    expect(JSON.stringify(s)).toBe(snap);
  });

  it('snowball grows while rolling on snow and is capped at BALL_MAX_RADIUS (26)', () => {
    const s = newGame(1);
    clearFeatures(s);
    const ev: SnowSmashEvent[] = [];
    dropToY(s, STRIKE_Y, ev);
    pressAction(s, ev);
    stepUntilIdle(s, ev);
    expect(s.ball.radius).toBeGreaterThan(BALL_START_RADIUS);
    expect(s.ball.radius).toBeLessThanOrEqual(BALL_MAX_RADIUS);

    // Extra huge roll still caps cleanly at BALL_MAX_RADIUS.
    const s2 = newGame(2);
    clearFeatures(s2);
    s2.phase = 'flight';
    s2.ball.x = 100;
    s2.ball.y = BALL_START_RADIUS;
    s2.ball.vx = 1800;
    s2.ball.vy = 0;
    stepUntilIdle(s2, [], 12000);
    expect(s2.ball.radius).toBe(BALL_MAX_RADIUS);
  });

  it('spin angle advances continuously as snowball rolls forward', () => {
    const s = newGame(1);
    clearFeatures(s);
    s.phase = 'flight';
    s.ball.x = 100;
    s.ball.y = BALL_START_RADIUS;
    s.ball.vx = 240;
    s.ball.vy = 0;
    const r0 = s.ball.rot;
    step(s, 0.25, []);
    expect(s.ball.rot).toBeGreaterThan(r0);
  });

  it('settles cleanly at rest and records rounded meters', () => {
    const s = newGame(1);
    clearFeatures(s);
    const ev: SnowSmashEvent[] = [];
    dropToY(s, STRIKE_Y, ev);
    pressAction(s, ev);
    stepUntilIdle(s, ev);
    expect(s.phase).toBe('landed');
    expect(s.ball.vx).toBe(0);
    expect(s.ball.vy).toBe(0);
    expect(s.throws.length).toBe(1);
    expect(s.throws[0]).toBe(round1(s.ball.x / PX_PER_M));
    expect(ev.filter((e) => e.type === 'landed').length).toBe(1);
  });
});

/* ---------------------------- terrain features ---------------------------- */

describe('terrain features', () => {
  it('generated terrain has clean >= 95 px spacing and no holes before 450 px', () => {
    const s = newGame(99);
    for (let i = 0; i < s.features.length; i++) {
      const f = s.features[i];
      const left = f.x - f.width * 0.5;
      if (f.kind === 'hole') {
        expect(left).toBeGreaterThanOrEqual(HOLE_MIN_X);
      }
      if (i > 0) {
        const prev = s.features[i - 1];
        const prevRight = prev.x + prev.width * 0.5;
        expect(left - prevRight).toBeGreaterThanOrEqual(95);
      }
    }
    expect(featureAt(s, s.features[0].x)).toBe(s.features[0]);
  });

  it('ice patch makes snowball skid farther, emits ice_skip, and does not grow radius on ice', () => {
    const runRoll = (withIce: boolean): SnowSmashState => {
      const s = newGame(1);
      clearFeatures(s);
      if (withIce) {
        s.features = [makeFeature(1, 'ice', 3000, 6000)];
      }
      s.phase = 'flight';
      s.ball.x = 120;
      s.ball.y = BALL_START_RADIUS;
      s.ball.vx = 280;
      s.ball.vy = 0;
      return s;
    };

    const snow = runRoll(false);
    const ice = runRoll(true);
    const evIce: SnowSmashEvent[] = [];
    stepUntilIdle(snow, []);
    stepUntilIdle(ice, evIce);

    expect(ice.throws[0]).toBeGreaterThan(snow.throws[0] * 1.4);
    expect(evIce.some((e) => e.type === 'ice_skip')).toBe(true);
    expect(ice.ball.radius).toBe(BALL_START_RADIUS);
  });

  it('bump kicks a fast snowball upward and emits bump event', () => {
    const s = newGame(1);
    clearFeatures(s);
    s.features = [makeFeature(1, 'bump', 200, 48)];
    s.phase = 'flight';
    s.ball.x = 140;
    s.ball.y = BALL_START_RADIUS;
    s.ball.vx = 320;
    s.ball.vy = 0;
    const ev: SnowSmashEvent[] = [];
    for (let i = 0; i < 60 && !ev.some((e) => e.type === 'bump'); i++) {
      step(s, 1 / 60, ev);
    }
    const bumpEv = ev.find((e) => e.type === 'bump');
    expect(bumpEv).toBeDefined();
    expect(s.ball.vy).toBeGreaterThan(145);
    expect(s.features[0].triggered).toBe(true);
  });

  it('bump slows a low-speed snowball without launching it airborne', () => {
    const s = newGame(1);
    clearFeatures(s);
    s.features = [makeFeature(1, 'bump', 160, 48)];
    s.phase = 'flight';
    s.ball.x = 125;
    s.ball.y = BALL_START_RADIUS;
    s.ball.vx = 110;
    s.ball.vy = 0;
    const ev: SnowSmashEvent[] = [];
    for (let i = 0; i < 30; i++) step(s, 1 / 60, ev);
    expect(ev.some((e) => e.type === 'bump')).toBe(false);
    expect(s.features[0].triggered).toBe(true);
    expect(s.ball.vy).toBe(0);
  });

  it('friendly arctic seal boosts snowball forward once per seal and emits seal', () => {
    const s = newGame(1);
    clearFeatures(s);
    s.features = [makeFeature(1, 'seal', 250, 48)];
    s.phase = 'flight';
    s.ball.x = 190;
    s.ball.y = 20;
    s.ball.vx = 240;
    s.ball.vy = 0;
    const ev: SnowSmashEvent[] = [];
    for (let i = 0; i < 120; i++) step(s, 1 / 60, ev);
    const sealEvents = ev.filter((e) => e.type === 'seal');
    expect(sealEvents.length).toBe(1);
    if (sealEvents[0].type === 'seal') {
      expect(sealEvents[0].vx).toBeGreaterThanOrEqual(240 + 130);
      expect(sealEvents[0].vy).toBe(250);
    }
    expect(s.features[0].triggered).toBe(true);
  });

  it('ice fishing hole catches a slow low roller, emits splash, and stops cleanly', () => {
    const s = newGame(1);
    clearFeatures(s);
    s.features = [makeFeature(1, 'hole', 520, 34)];
    s.phase = 'flight';
    s.ball.x = 460;
    s.ball.y = BALL_START_RADIUS;
    s.ball.vx = 180;
    s.ball.vy = 0;
    const ev: SnowSmashEvent[] = [];
    stepUntilIdle(s, ev);
    expect(s.ball.sunk).toBe(true);
    expect(s.ball.vx).toBe(0);
    expect(s.phase).toBe('landed');
    expect(s.throws[0]).toBe(52);
    expect(ev.some((e) => e.type === 'splash' && e.x === 520)).toBe(true);
    expect(ev.some((e) => e.type === 'landed' && e.sunk)).toBe(true);
  });

  it('fast soaring shot flies cleanly over an ice fishing hole without sinking', () => {
    const s = newGame(1);
    clearFeatures(s);
    s.features = [makeFeature(1, 'hole', 520, 34)];
    s.phase = 'flight';
    s.ball.x = 460;
    s.ball.y = 85;
    s.ball.vx = 520;
    s.ball.vy = 60;
    const ev: SnowSmashEvent[] = [];
    stepUntilIdle(s, ev);
    expect(s.ball.sunk).toBe(false);
    expect(ev.some((e) => e.type === 'splash')).toBe(false);
    expect(s.throws[0]).toBeGreaterThan(60);
  });
});

/* ----------------------- 5-throw series & persistence --------------------- */

describe('5-throw series and restart', () => {
  it('landed beat auto-advances after 0.85s or skips immediately on pressAction', () => {
    const a = newGame(1);
    const evA: SnowSmashEvent[] = [];
    dropToY(a, 160, evA);
    pressAction(a, evA); // whiff -> landed
    expect(a.phase).toBe('landed');
    const steps = Math.ceil((LANDED_WAIT_S + 0.05) / 0.05);
    for (let i = 0; i < steps; i++) step(a, 0.05, evA);
    expect(a.phase).toBe('ready');

    const b = newGame(1);
    const evB: SnowSmashEvent[] = [];
    dropToY(b, 160, evB);
    pressAction(b, evB);
    expect(b.phase).toBe('landed');
    expect(pressAction(b, evB)).toBe(true);
    expect(b.phase).toBe('ready');
  });

  it('completes 5 throws, sums totalDistance, updates bestTotal, and emits summary', () => {
    const s = newGame(11);
    clearFeatures(s);
    const ev: SnowSmashEvent[] = [];
    const targetYs = [STRIKE_Y, 95, 50, 120, 35];

    for (let i = 0; i < THROWS_PER_GAME; i++) {
      dropToY(s, targetYs[i], ev);
      pressAction(s, ev);
      stepUntilIdle(s, ev);
      if (i < THROWS_PER_GAME - 1) {
        expect(s.phase).toBe('landed');
        pressAction(s, ev);
      }
    }

    expect(s.phase).toBe('summary');
    expect(s.throws.length).toBe(5);
    const expectedSum = round1(s.throws.reduce((acc, v) => acc + v, 0));
    expect(s.totalDistance).toBe(expectedSum);
    expect(s.bestTotal).toBe(expectedSum);
    expect(ev.filter((e) => e.type === 'summary').length).toBe(1);
  });

  it('tracks bestFlagX and emits flag_pass + newbest when beating prior bestThrow', () => {
    const s = newGame(1, 150, 400);
    clearFeatures(s);
    expect(s.bestFlagX).toBe(1500);
    const ev: SnowSmashEvent[] = [];
    dropToY(s, STRIKE_Y, ev);
    pressAction(s, ev);
    stepUntilIdle(s, ev);
    expect(s.throws[0]).toBeGreaterThan(150);
    expect(s.bestThrow).toBe(s.throws[0]);
    expect(s.bestFlagX).toBe(round1(s.bestThrow * PX_PER_M));
    expect(ev.filter((e) => e.type === 'flag_pass').length).toBe(1);
    expect(ev.filter((e) => e.type === 'newbest').length).toBe(1);
  });

  it('restart resets match throws while preserving bestThrow, bestTotal, and bestFlagX', () => {
    const s = newGame(12);
    const ev: SnowSmashEvent[] = [];
    for (let i = 0; i < THROWS_PER_GAME; i++) {
      dropToY(s, STRIKE_Y, ev);
      pressAction(s, ev);
      stepUntilIdle(s, ev);
      if (i < THROWS_PER_GAME - 1) pressAction(s, ev);
    }
    const savedBest = s.bestThrow;
    const savedTotal = s.bestTotal;
    const savedFlagX = s.bestFlagX;

    restart(s);
    expect(s.phase).toBe('ready');
    expect(s.throws).toEqual([]);
    expect(s.totalDistance).toBe(0);
    expect(s.bestThrow).toBe(savedBest);
    expect(s.bestTotal).toBe(savedTotal);
    expect(s.bestFlagX).toBe(savedFlagX);
  });
});

/* ------------------------ 200-round bot proof ----------------------------- */

describe('200-round bot proof (Beginner vs Skilled)', () => {
  interface BotStats {
    avgThrow: number;
    avgTotal: number;
    whiffs: number;
    minSolidFlightTime: number;
    maxFlightSteps: number;
    anyNaN: boolean;
  }

  function simulate200Matches(jitterAmplitudeS: number): BotStats {
    const optimalDropTime = Math.sqrt((2 * (DROP_Y - STRIKE_Y)) / DROP_GRAVITY);
    let rng = 0x13579bdf >>> 0;
    const randSigned = (): number => {
      rng = (rng * 1664525 + 1013904223) >>> 0;
      return ((rng >>> 16) / 65536) * 2 - 1;
    };

    let throwSum = 0;
    let throwCount = 0;
    let totalSum = 0;
    let whiffs = 0;
    let minSolidFlightTime = Infinity;
    let maxFlightSteps = 0;
    let anyNaN = false;
    const ev: SnowSmashEvent[] = [];

    for (let round = 0; round < 200; round++) {
      const s = newGame(1000 + round);

      for (let t = 0; t < THROWS_PER_GAME; t++) {
        ev.length = 0;
        pressAction(s, ev); // ready -> dropping
        const targetTime = Math.max(0.05, optimalDropTime + randSigned() * jitterAmplitudeS);
        let elapsed = 0;
        while (s.phase === 'dropping' && elapsed < targetTime) {
          step(s, 1 / 120, ev);
          elapsed += 1 / 120;
        }
        if (s.phase === 'dropping') {
          pressAction(s, ev);
        }

        const hitEv = ev.find((e) => e.type === 'hit');
        const steps = stepUntilIdle(s, ev, 9000);
        if (steps > maxFlightSteps) maxFlightSteps = steps;

        if (
          Number.isNaN(s.ball.x) ||
          Number.isNaN(s.ball.y) ||
          Number.isNaN(s.ball.vx) ||
          Number.isNaN(s.ball.vy) ||
          Number.isNaN(s.ball.radius) ||
          Number.isNaN(s.totalDistance) ||
          Number.isNaN(s.bestThrow)
        ) {
          anyNaN = true;
        }

        if (ev.some((e) => e.type === 'whiff')) {
          whiffs++;
        } else if (hitEv && hitEv.type === 'hit' && hitEv.quality >= 0.75) {
          if (s.ball.flightTime < minSolidFlightTime) {
            minSolidFlightTime = s.ball.flightTime;
          }
        }

        if (t < THROWS_PER_GAME - 1 && s.phase === 'landed') {
          pressAction(s, ev);
        }
      }

      if (s.phase !== 'summary') anyNaN = true;
      for (const d of s.throws) {
        throwSum += d;
        throwCount++;
      }
      totalSum += s.totalDistance;
    }

    return {
      avgThrow: throwSum / throwCount,
      avgTotal: totalSum / 200,
      whiffs,
      minSolidFlightTime,
      maxFlightSteps,
      anyNaN,
    };
  }

  it('skilled bot dramatically outperforms beginner bot over 200 seeded 5-throw series', () => {
    const beginner = simulate200Matches(0.17);
    const skilled = simulate200Matches(0.025);

    expect(beginner.anyNaN).toBe(false);
    expect(skilled.anyNaN).toBe(false);
    expect(beginner.maxFlightSteps).toBeLessThan(9000);
    expect(skilled.maxFlightSteps).toBeLessThan(9000);
    expect(skilled.whiffs).toBe(0);
    expect(beginner.whiffs).toBeGreaterThan(50);
    expect(skilled.avgThrow).toBeGreaterThan(beginner.avgThrow * 1.35);
    expect(skilled.avgThrow - beginner.avgThrow).toBeGreaterThan(80);
    expect(skilled.avgTotal).toBeGreaterThan(beginner.avgTotal * 1.35);
  });

  it('solid hits remain in motion for at least 2.0s before settling across 200 series', () => {
    const skilled = simulate200Matches(0.025);
    expect(skilled.minSolidFlightTime).toBeGreaterThanOrEqual(2.0);
  });
});

describe('every try is its own run', () => {
  const layout = (s: ReturnType<typeof newGame>) =>
    s.features.slice(0, 12).map((f) => `${f.kind}:${Math.round(f.x)}`).join(',');

  it('lays new ice, bumps, seals and holes for each of the five tries, the same for the same seed', () => {
    const run = () => {
      const s = newGame(41);
      const seen: string[] = [];
      for (let t = 0; t < THROWS_PER_GAME; t++) {
        seen.push(layout(s));
        pressAction(s, []);
        pressAction(s, []);
        for (let i = 0; i < 9000 && s.phase === 'flight'; i++) step(s, 1 / 60, []);
        if (s.phase === 'landed') pressAction(s, []);
      }
      return seen;
    };
    const first = run();
    expect(new Set(first).size).toBe(THROWS_PER_GAME);
    expect(run()).toEqual(first);
  });

  it('says on the last try how far a new best run is', () => {
    expect(lastTryNeed(4, 900, 1200)).toBe(300.1);
    expect(lastTryNeed(4, 1300, 1200)).toBeLessThanOrEqual(0);
    expect(lastTryNeed(3, 900, 1200)).toBeNull();
    expect(lastTryNeed(4, 900, 0)).toBeNull();
    expect(lastTryNeed(4, 0, 1654)).toBeNull();
  });
});
