// BIG HILL headless engine tests (Vitest — zero DOM/Canvas/React).
// Covers determinism, C1 hill geometry & K-point calibration, in-run/takeoff, aerodynamics/wind,
// telemark landing rules, FIS 5-judge scoring, the three-hill cup, saving, and a 200-jump bot proof.
import { describe, it, expect } from 'vitest';
import {
  HILLS,
  HILL_IDS,
  RIVALS,
  CUP_HILLS,
  SUB_DT,
  MAX_DT,
  OUTRUN_DURATION,
  getHill,
  hillY,
  hillSlope,
  distanceAtX,
  xAtDistance,
  quantizeDistance,
  currentWind,
  scoreJudges,
  createCompetition,
  selectHill,
  jumpAgain,
  startCup,
  advance,
  rankCompetitors,
  parseSave,
  makeSave,
  applySave,
  flightTrim,
  telemarkLimit,
  pressAction,
  setLean,
  step,
  type BigHillEvent,
  type Competitor,
  type BigHillState,
  type HillId,
  type JumpResult,
} from './engine';

const DT = 1 / 60;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Run a single jump with a skilled controller that hits the lip, tracks alphaOpt, and telemarks. */
function runSkilledJump(
  state: BigHillState,
  events: BigHillEvent[] = [],
  opts?: { targetAlpha?: number; skipTelemark?: boolean; earlyTelemark?: boolean; missTakeoff?: boolean },
): JumpResult {
  const hill = getHill(state.hillId);
  const targetAlpha = opts?.targetAlpha ?? 0.56;

  if (state.phase === 'gate') {
    pressAction(state, events);
  }

  let guard = 0;
  while (state.phase !== 'result' && guard < 3000) {
    guard++;
    if (state.phase === 'inrun' && !opts?.missTakeoff && state.x >= -1.0 && !state.takeoffTriggered) {
      pressAction(state, events);
    }
    if (state.phase === 'flight') {
      const wind = currentWind(state);
      const vrx = Math.max(4, state.vx + wind * hill.windSense * 0.35);
      const gamma = Math.atan2(state.vy, vrx);
      const desiredAngle = gamma - targetAlpha;
      setLean(state, clamp((desiredAngle - state.bodyAngle) * 4.5, -1, 1));

      if (!opts?.skipTelemark && state.landingState === 'none' && state.flightT > 0.5) {
        if (opts?.earlyTelemark && state.flightT >= 1.8) {
          pressAction(state, events);
        } else if (!opts?.earlyTelemark && state.x > 10) {
          const groundY = hillY(hill, state.x);
          const clearance = groundY - state.y;
          const closingRate = state.vy - state.vx * hillSlope(hill, state.x);
          const ttc = clearance / Math.max(1, closingRate);
          if (ttc <= 0.34) {
            pressAction(state, events);
          }
        }
      }
    }
    step(state, DT, events);
  }

  expect(state.phase).toBe('result');
  expect(state.lastJump).not.toBeNull();
  return state.lastJump as JumpResult;
}

/** Run a single jump with a beginner controller (sloppy takeoff, drifting lean, erratic telemark). */
function runBeginnerJump(state: BigHillState, botRngSeed: number): JumpResult {
  let rng = botRngSeed >>> 0;
  const rand = (): number => {
    rng = (rng * 1664525 + 1013904223) >>> 0;
    return (rng >>> 8) / 16777216;
  };

  const earlyX = -6.5 + rand() * 3.0; // early sloppy takeoff [-6.5, -3.5]
  const missAll = rand() < 0.25;
  const earlyTelemark = rand() < 0.45;
  const skipTelemark = !earlyTelemark && rand() < 0.4;
  const leanBias = (rand() - 0.5) * 0.85;

  const events: BigHillEvent[] = [];
  if (state.phase === 'gate') pressAction(state, events);

  let guard = 0;
  while (state.phase !== 'result' && guard < 3000) {
    guard++;
    if (state.phase === 'inrun' && !missAll && !state.takeoffTriggered && state.x >= earlyX) {
      pressAction(state, events);
    }
    if (state.phase === 'flight') {
      setLean(state, clamp(leanBias + 0.45 * Math.sin(state.flightT * 3.4), -1, 1));
      if (!skipTelemark && state.landingState === 'none' && state.flightT > 0.5) {
        if (earlyTelemark && state.flightT >= 0.7) {
          pressAction(state, events);
        } else if (!earlyTelemark && state.flightT >= 2.1) {
          pressAction(state, events);
        }
      }
    }
    step(state, DT, events);
  }

  expect(state.phase).toBe('result');
  expect(state.lastJump).not.toBeNull();
  return state.lastJump as JumpResult;
}

/* ------------------------------ Determinism ------------------------------ */

describe('determinism & RNG', () => {
  it('same seed and inputs replay byte-identically across a full cup', () => {
    const runFull = (seed: number): { state: BigHillState; events: BigHillEvent[] } => {
      const s = createCompetition('k120', seed);
      const ev: BigHillEvent[] = [];
      startCup(s);
      runSkilledJump(s, ev);
      advance(s, ev);
      advance(s, ev);
      runSkilledJump(s, ev);
      advance(s, ev);
      return { state: s, events: ev };
    };
    const a = runFull(7711);
    const b = runFull(7711);
    expect(JSON.stringify(a.state)).toBe(JSON.stringify(b.state));
    expect(a.events).toEqual(b.events);
  });

  it('distinct seeds generate distinct wind profiles', () => {
    const a = createCompetition('k90', 101);
    const b = createCompetition('k90', 202);
    expect(a.wind).not.toEqual(b.wind);
  });

  it('unseeded competition uses Math.random and marks seeded=false', () => {
    const orig = Math.random;
    Math.random = () => 0.5;
    try {
      const s = createCompetition('k90');
      expect(s.seeded).toBe(false);
      expect(s.wind.baseWind).toBeCloseTo(0, 6);
      expect(s.wind.gustAmp).toBeCloseTo(0.85, 6);
    } finally {
      Math.random = orig;
    }
  });
});

/* ------------------------- Hill Geometry & Distance ------------------------ */

describe('hill geometry & arc-length calibration', () => {
  it('in-run ends at (0, 0) with 10.5 deg slope and landing hill starts at tableDrop', () => {
    const expectedTableSlope = Math.tan((10.5 * Math.PI) / 180);
    for (const id of HILL_IDS) {
      const h = getHill(id);
      expect(hillY(h, 0)).toBeCloseTo(0, 9);
      expect(hillSlope(h, 0)).toBeCloseTo(expectedTableSlope, 6);
      expect(hillY(h, 1e-6)).toBeCloseTo(h.tableDrop, 4);
      expect(hillSlope(h, 1e-6)).toBeCloseTo(0.24, 4);
      expect(hillSlope(h, h.hs * 1.4)).toBe(0);
    }
  });

  it('hillY is continuous across all curve segment joins on every hill', () => {
    for (const id of HILL_IDS) {
      const h = getHill(id);
      const joins = [-12, -5, h.kPoint * 0.38, h.hs * 0.96, h.hs * 1.32];
      const eps = 1e-5;
      for (const x of joins) {
        expect(Math.abs(hillY(h, x + eps) - hillY(h, x - eps))).toBeLessThan(1e-4);
        expect(Math.abs(hillSlope(h, x + eps) - hillSlope(h, x - eps))).toBeLessThan(1e-4);
      }
    }
  });

  it('hillSlope matches numerical derivative of hillY across in-run and landing hill', () => {
    const eps = 1e-4;
    for (const id of HILL_IDS) {
      const h = getHill(id);
      for (let x = -h.inrunLen + 1; x <= -1; x += 3) {
        const num = (hillY(h, x + eps) - hillY(h, x - eps)) / (2 * eps);
        expect(hillSlope(h, x)).toBeCloseTo(num, 4);
      }
      for (let x = 1; x <= h.hs * 1.45; x += 4) {
        const num = (hillY(h, x + eps) - hillY(h, x - eps)) / (2 * eps);
        expect(hillSlope(h, x)).toBeCloseTo(num, 4);
      }
    }
  });

  it('xAtDistance(hill, kPoint) maps back to exact kPoint on all 3 hills', () => {
    for (const id of HILL_IDS) {
      const h = getHill(id);
      const xK = xAtDistance(h, h.kPoint);
      expect(xK).toBeGreaterThan(h.kPoint * 0.6);
      expect(xK).toBeLessThan(h.kPoint);
      expect(distanceAtX(h, xK)).toBeCloseTo(h.kPoint, 3);
      expect(quantizeDistance(distanceAtX(h, xK))).toBe(h.kPoint);
    }
  });

  it('distanceAtX is zero for x <= 0 and strictly increasing for x > 0', () => {
    const h = getHill('k120');
    expect(distanceAtX(h, -10)).toBe(0);
    expect(distanceAtX(h, 0)).toBe(0);
    let prev = 0;
    for (let x = 5; x <= 200; x += 5) {
      const d = distanceAtX(h, x);
      expect(d).toBeGreaterThan(prev);
      expect(xAtDistance(h, d)).toBeCloseTo(x, 2);
      prev = d;
    }
  });

  it('quantizeDistance rounds cleanly to 0.5m steps', () => {
    expect(quantizeDistance(90.24)).toBe(90.0);
    expect(quantizeDistance(90.26)).toBe(90.5);
    expect(quantizeDistance(101.74)).toBe(101.5);
    expect(quantizeDistance(101.76)).toBe(102.0);
  });
});

/* --------------------------- In-Run & Take-Off --------------------------- */

describe('in-run & take-off timing', () => {
  it('in-run accelerates monotonically and reaches ~tableSpeed at x = 0 on all 3 hills', () => {
    for (const id of HILL_IDS) {
      const s = createCompetition(id, 42);
      const h = getHill(id);
      const ev: BigHillEvent[] = [];
      pressAction(s, ev);
      expect(s.phase).toBe('inrun');
      expect(s.speed).toBe(4.0);

      let prevSpeed = s.speed;
      let speedAtLip = 0;
      let guard = 0;
      while (s.phase === 'inrun' && guard < 1000) {
        guard++;
        step(s, DT, ev);
        if (s.phase === 'inrun') {
          expect(s.speed).toBeGreaterThanOrEqual(prevSpeed);
          prevSpeed = s.speed;
          if (s.x <= 0) speedAtLip = s.speed;
        }
      }
      expect(Math.abs(speedAtLip - h.tableSpeed)).toBeLessThan(0.9);
    }
  });

  it('optimal lip press around -0.8m yields perfect takeoff quality > 0.9', () => {
    const s = createCompetition('k90', 11);
    const ev: BigHillEvent[] = [];
    pressAction(s, ev);
    while (s.phase === 'inrun' && s.x < -0.85) step(s, DT, ev);
    const ok = pressAction(s, ev);
    expect(ok).toBe(true);
    expect(s.phase).toBe('flight');
    expect(s.takeoffQuality).toBeGreaterThan(0.9);
    expect(s.takeoffTiming).toBe('perfect');
  });

  it('early press at x in [-14, -6] records early timing and shorter jump', () => {
    const sEarly = createCompetition('k90', 55);
    const ev: BigHillEvent[] = [];
    pressAction(sEarly, ev);
    while (sEarly.phase === 'inrun' && sEarly.x < -9.0) step(sEarly, DT, ev);
    expect(pressAction(sEarly, ev)).toBe(true);
    expect(sEarly.takeoffTiming).toBe('early');
    expect(sEarly.takeoffQuality).toBeGreaterThanOrEqual(0.15);
    expect(sEarly.takeoffQuality).toBeLessThanOrEqual(0.35);
    const earlyJump = runSkilledJump(sEarly);

    const sPerfect = createCompetition('k90', 55);
    const perfJump = runSkilledJump(sPerfect);
    expect(perfJump.distance).toBeGreaterThan(earlyJump.distance + 6);
  });

  it('missing takeoff auto-releases late with low quality and loses distance', () => {
    const sLate = createCompetition('k90', 88);
    const lateJump = runSkilledJump(sLate, [], { missTakeoff: true });
    expect(lateJump.takeoffTiming).toBe('late');
    expect(lateJump.takeoffQuality).toBeCloseTo(0.2, 6);

    const sPerf = createCompetition('k90', 88);
    const perfJump = runSkilledJump(sPerf);
    expect(perfJump.distance).toBeGreaterThan(lateJump.distance + 6);
  });
});

/* ------------------------- Flight Aerodynamics & Wind ---------------------- */

describe('flight aerodynamics & wind', () => {
  it('optimal angle of attack flies much further than nose-dive or deep stall', () => {
    const sOpt = createCompetition('k120', 31);
    const jOpt = runSkilledJump(sOpt, [], { targetAlpha: 0.56 });

    const sDive = createCompetition('k120', 31);
    const jDive = runSkilledJump(sDive, [], { targetAlpha: -0.05 });

    const sStall = createCompetition('k120', 31);
    const jStall = runSkilledJump(sStall, [], { targetAlpha: 1.25 });

    expect(jOpt.distance).toBeGreaterThan(jDive.distance + 18);
    expect(jOpt.distance).toBeGreaterThan(jStall.distance + 15);
  });

  it('headwind extends distance compared to calm and tailwind', () => {
    const runWithWind = (baseWind: number): JumpResult => {
      const s = createCompetition('k90', 9);
      s.wind = { baseWind, gustAmp: 0, phase1: 0, phase2: 0 };
      return runSkilledJump(s);
    };
    const tail = runWithWind(-2.5);
    const calm = runWithWind(0);
    const head = runWithWind(2.5);

    expect(head.distance).toBeGreaterThan(calm.distance + 4);
    expect(calm.distance).toBeGreaterThan(tail.distance + 4);
  });

  it('currentWind varies smoothly within baseWind +/- gustAmp', () => {
    const s = createCompetition('k90', 12);
    const vals: number[] = [];
    for (let i = 0; i < 120; i++) {
      const w = currentWind(s);
      expect(Math.abs(w - s.wind.baseWind)).toBeLessThanOrEqual(s.wind.gustAmp + 1e-9);
      vals.push(w);
      step(s, 0.05, []);
    }
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    expect(max - min).toBeGreaterThan(0.2);
  });

  it('good flight durations span 3.2s to 6.5s across K90, K120, and K185', () => {
    const expected: Record<HillId, [number, number]> = {
      k90: [3.2, 4.4],
      k120: [3.9, 5.2],
      k185: [5.0, 6.5],
    };
    for (const id of HILL_IDS) {
      const s = createCompetition(id, 404);
      s.wind = { baseWind: 0, gustAmp: 0.3, phase1: 0, phase2: 0 };
      const j = runSkilledJump(s);
      const [lo, hi] = expected[id];
      expect(j.flightTime).toBeGreaterThanOrEqual(lo);
      expect(j.flightTime).toBeLessThanOrEqual(hi);
    }
  });

  it('clamps dt to MAX_DT and safely ignores non-positive or NaN inputs', () => {
    const a = createCompetition('k90', 7);
    const b = createCompetition('k90', 7);
    pressAction(a, []);
    pressAction(b, []);
    step(a, 10, []);
    step(b, MAX_DT, []);
    expect(a.x).toBeCloseTo(b.x, 9);
    expect(a.speed).toBeCloseTo(b.speed, 9);

    step(a, 0, []);
    step(a, -1, []);
    step(a, Number.NaN, []);
    setLean(a, Number.NaN);
    expect(Number.isFinite(a.x)).toBe(true);
    expect(Number.isFinite(a.leanInput)).toBe(true);
  });
});

/* ------------------------- Telemark & Landing Rules ------------------------ */

describe('telemark landing & crash rules', () => {
  it('pressing telemark in the timing window yields clean telemark landing', () => {
    const s = createCompetition('k90', 123);
    s.wind = { baseWind: 0, gustAmp: 0.2, phase1: 0, phase2: 0 };
    const j = runSkilledJump(s);
    expect(j.landing).toBe('telemark');
    expect(j.stylePoints).toBeGreaterThanOrEqual(52);
  });

  it('pressing telemark way too early yields two-footed landing with lower style', () => {
    const sClean = createCompetition('k90', 123);
    sClean.wind = { baseWind: 0, gustAmp: 0.2, phase1: 0, phase2: 0 };
    const jClean = runSkilledJump(sClean);

    const sEarly = createCompetition('k90', 123);
    sEarly.wind = { baseWind: 0, gustAmp: 0.2, phase1: 0, phase2: 0 };
    const jEarly = runSkilledJump(sEarly, [], { earlyTelemark: true });

    expect(jEarly.landing).toBe('twofoot');
    expect(jClean.stylePoints).toBeGreaterThan(jEarly.stylePoints + 4);
  });

  it('never pressing telemark before touchdown causes a fall', () => {
    const s = createCompetition('k90', 123);
    const j = runSkilledJump(s, [], { skipTelemark: true });
    expect(j.landing).toBe('fall');
  });

  it('extreme body angle at touchdown causes a fall even when telemark was pressed', () => {
    const s = createCompetition('k90', 123);
    const j = runSkilledJump(s, [], { targetAlpha: -0.25 });
    expect(j.landing).toBe('fall');
  });
});

/* -------------------------- FIS Scoring & Records -------------------------- */

describe('FIS scoring, 5 judges & hill records', () => {
  it('scores the flag at touchdown even after a long ski-out on a clean jump and on a fall', () => {
    const s = createCompetition('k90', 42);
    for (let go = 1; go <= 2; go++) {
      const events: BigHillEvent[] = [];
      const jump = runSkilledJump(s, events, { skipTelemark: go === 2 });
      const land = events.find((e) => e.type === 'land');
      if (!land || land.type !== 'land') throw new Error('Missing touchdown');
      expect(s.x).toBeGreaterThan(land.x);
      expect(jump.rawDistance).toBe(distanceAtX(HILLS.k90, land.x));
      expect(jump.distance).toBe(land.distance);
      jumpAgain(s);
    }
  });

  it('distance points equal basePts at kPoint and scale accurately by ptsPerM', () => {
    for (const id of HILL_IDS) {
      const h = getHill(id);
      const s = createCompetition(id, 50);
      // Place jumper directly into outrun at exact K-point x
      s.phase = 'outrun';
      s.landingX = s.x = xAtDistance(h, h.kPoint);
      s.y = hillY(h, s.x);
      s.speed = 0;
      s.landingResult = 'telemark';
      s.outrunT = OUTRUN_DURATION - 0.01;
      step(s, 0.02, []);
      expect(s.phase).toBe('result');
      expect(s.lastJump?.distance).toBe(h.kPoint);
      expect(s.lastJump?.distancePoints).toBe(h.basePts);
    }
  });

  it('5 judges drop highest and lowest and sum middle 3 in 0.5 steps', () => {
    const seq = [0.1, 0.5, 0.9, 0.5, 0.1];
    let idx = 0;
    const { marks, stylePoints } = scoreJudges(0, 95, 90, 'telemark', () => seq[idx++ % seq.length]);
    expect(marks.length).toBe(5);
    for (const m of marks) {
      expect(m).toBeGreaterThanOrEqual(0);
      expect(m).toBeLessThanOrEqual(20);
      expect((m * 2) % 1).toBe(0);
    }
    const sorted = [...marks].sort((a, b) => a - b);
    expect(stylePoints).toBeCloseTo(sorted[1] + sorted[2] + sorted[3], 6);
  });

  it('fall deducts 7.5 per judge with 4.0 floor and never sets a hill record', () => {
    const h = getHill('k90');
    const s = createCompetition('k90', 77);
    s.phase = 'outrun';
    s.landingX = s.x = xAtDistance(h, 108);
    s.y = hillY(h, s.x);
    s.speed = 0;
    s.landingResult = 'fall';
    s.wobble = 5.0;
    s.outrunT = OUTRUN_DURATION - 0.01;
    const ev: BigHillEvent[] = [];
    step(s, 0.02, ev);

    expect(s.lastJump?.isNewRecord).toBe(false);
    expect(s.records.k90.distance).toBe(HILLS.k90.initRecord);
    expect(ev.some((e) => e.type === 'record')).toBe(false);
    for (const m of s.lastJump!.judgeMarks) {
      expect(m).toBeGreaterThanOrEqual(4.0);
    }
  });

  it('clean jump past hill record updates record and persists across restarts and hill switches', () => {
    const h = getHill('k90');
    const s = createCompetition('k90', 77);
    s.phase = 'outrun';
    s.landingX = s.x = xAtDistance(h, 105.5);
    s.y = hillY(h, s.x);
    s.speed = 0;
    s.landingResult = 'telemark';
    s.outrunT = OUTRUN_DURATION - 0.01;
    const ev: BigHillEvent[] = [];
    step(s, 0.02, ev);

    expect(s.lastJump?.isNewRecord).toBe(true);
    expect(s.records.k90.distance).toBe(105.5);
    expect(s.records.k90.holder).toBe('You');
    expect(ev.some((e) => e.type === 'record' && e.distance === 105.5)).toBe(true);

    jumpAgain(s);
    expect(s.records.k90.distance).toBe(105.5);
    selectHill(s, 'k120');
    expect(s.records.k90.distance).toBe(105.5);
  });
});

/* ------------------------------- Same jump -------------------------------- */

describe('the same jump at every frame rate', () => {
  /** Presses at fixed moments of the game clock, whatever the frame length is. */
  function jumpAt(fps: number): JumpResult {
    const s = createCompetition('k120', 8);
    const ev: BigHillEvent[] = [];
    pressAction(s, ev);
    const dt = 1 / fps;
    let tick = 0;
    let shown = 0;
    while (s.phase !== 'result' && tick < 6000) {
      // Inputs land on tenths of a second, which every one of these frame rates hits exactly.
      if (tick % (fps / 10) === 0) {
        if (s.phase === 'inrun' && tick / fps >= 6.8) pressAction(s, ev);
        if (s.phase === 'flight') {
          setLean(s, shown % 3 === 0 ? 0.4 : 0);
          if (tick / fps >= 10.2) pressAction(s, ev);
          shown++;
        }
      }
      step(s, dt, ev);
      tick++;
    }
    return s.lastJump as JumpResult;
  }

  it('30, 60, 120 and 240 frames a second give one result', () => {
    const base = jumpAt(60);
    for (const fps of [30, 120, 240]) {
      const other = jumpAt(fps);
      expect(other.rawDistance).toBeCloseTo(base.rawDistance, 6);
      expect(other.totalPoints).toBe(base.totalPoints);
      expect(other.landing).toBe(base.landing);
    }
  });

  it('carries a part step over to the next frame', () => {
    const s = createCompetition('k90', 1);
    step(s, SUB_DT * 0.5, []);
    expect(s.time).toBe(0);
    step(s, SUB_DT * 0.5, []);
    expect(s.time).toBeCloseTo(SUB_DT, 9);
  });
});

/* ------------------------------ Honest hills ------------------------------ */

describe('honest distances', () => {
  function inWind(hillId: HillId, wind: number): JumpResult {
    const s = createCompetition(hillId, 3);
    s.wind = { baseWind: wind, gustAmp: 0, phase1: 0, phase2: 0 };
    return runSkilledJump(s, [], { targetAlpha: 0.5 });
  }

  it('a clean calm jump lands near K and no wind throws it off the hill', () => {
    for (const id of HILL_IDS) {
      const h = getHill(id);
      expect(inWind(id, 0).distance).toBeGreaterThan(h.kPoint * 0.94);
      expect(inWind(id, 0).distance).toBeLessThan(h.hs);
      expect(inWind(id, -4).distance).toBeGreaterThan(h.kPoint * 0.82);
      expect(inWind(id, 4).distance).toBeLessThan(h.hs + 14);
    }
  });

  it('every hill record can be beaten in a good headwind', () => {
    for (const id of HILL_IDS) expect(inWind(id, 4).distance).toBeGreaterThan(HILLS[id].initRecord);
  });

  it('the telemark has to be later the further the jump carries', () => {
    const h = HILLS.k90;
    expect(telemarkLimit(h, h.kPoint - 20)).toBeCloseTo(0.72, 6);
    expect(telemarkLimit(h, h.hs)).toBeLessThan(0.42);
    expect(telemarkLimit(h, h.hs + 20)).toBeGreaterThan(0.2);
  });

  it('says why the landing was not clean', () => {
    const s = createCompetition('k90', 123);
    expect(runSkilledJump(s, [], { skipTelemark: true }).landingNote).toBe('missing');
    jumpAgain(s);
    s.wind = { baseWind: 0, gustAmp: 0, phase1: 0, phase2: 0 };
    expect(runSkilledJump(s, [], { earlyTelemark: true }).landingNote).toBe('early');
    jumpAgain(s);
    s.wind = { baseWind: 0, gustAmp: 0, phase1: 0, phase2: 0 };
    expect(runSkilledJump(s).landingNote).toBe('clean');
  });

  it('knows how far the body is from the best angle', () => {
    const s = createCompetition('k90', 1);
    s.vx = 20;
    s.vy = 0;
    s.wind = { baseWind: 0, gustAmp: 0, phase1: 0, phase2: 0 };
    s.bodyAngle = -0.56;
    expect(flightTrim(s)).toBeCloseTo(0, 6);
    s.bodyAngle = 0;
    expect(flightTrim(s)).toBeCloseTo(0.56, 6);
  });
});

/* --------------------------------- The cup -------------------------------- */

function playCup(seed: number, skip = false): BigHillState {
  const s = createCompetition('k185', seed);
  startCup(s);
  for (let stage = 0; stage < 3; stage++) {
    expect(s.hillId).toBe(CUP_HILLS[stage]);
    runSkilledJump(s, [], { skipTelemark: skip });
    const ev: BigHillEvent[] = [];
    expect(advance(s, ev)).toBe(true);
    expect(s.phase).toBe('standings');
    expect(ev[0]).toMatchObject({ type: 'standings', stage, over: stage === 2 });
    if (stage < 2) advance(s, []);
  }
  return s;
}

describe('three-hill cup against five jumpers', () => {
  it('runs hill by hill with a table after each, and ends with a winner', () => {
    const s = playCup(303);
    const table = s.cup!.competitors;
    expect(table.length).toBe(1 + RIVALS.length);
    expect(RIVALS.length).toBe(5);
    expect(s.cup!.over).toBe(true);
    expect(table[0].rank).toBe(1);
    for (let i = 0; i < table.length; i++) {
      const sum = table[i].jumps.reduce((a, j) => a + j!.totalPoints, 0);
      expect(table[i].totalPoints).toBeCloseTo(sum, 6);
      if (i > 0) expect(table[i - 1].totalPoints).toBeGreaterThanOrEqual(table[i].totalPoints);
    }
    const you = table.find((c) => c.isPlayer)!;
    expect(s.cupBest).toBe(you.totalPoints);
    expect(s.cupWins).toBe(you.rank === 1 ? 1 : 0);
    expect(advance(s, [])).toBe(true);
    expect(s.cup).toBeNull();
    expect(s.hillId).toBe('k90');
    expect(s.phase).toBe('gate');
  });

  it('a clean jumper can win it and a falling one cannot', () => {
    const clean = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => playCup(n * 91));
    expect(clean.filter((s) => s.cupWins === 1).length).toBeGreaterThanOrEqual(3);
    const fallen = [1, 2, 3, 4].map((n) => playCup(n * 91, true));
    expect(fallen.every((s) => s.cupWins === 0)).toBe(true);
  });

  it('computer jumpers stay between sensible distances, better ones further on average', () => {
    const totals = new Map<string, number>();
    for (let seed = 1; seed <= 60; seed++) {
      const s = createCompetition('k90', seed * 13);
      startCup(s);
      for (let stage = 0; stage < 3; stage++) {
        const h = getHill(s.hillId);
        s.phase = 'outrun';
        s.landingX = s.x = xAtDistance(h, h.kPoint);
        s.y = hillY(h, s.x);
        s.speed = 0;
        s.outrunT = OUTRUN_DURATION - 0.001;
        step(s, 0.02, []);
        for (const c of s.cup!.competitors) {
          if (c.isPlayer) continue;
          const d = c.jumps[stage]!.distance;
          expect(d).toBeGreaterThanOrEqual(h.kPoint * 0.75);
          expect(d).toBeLessThanOrEqual(h.hs + 1);
          totals.set(c.name, (totals.get(c.name) ?? 0) + d);
        }
        advance(s, []);
        advance(s, []);
      }
    }
    expect(totals.get(RIVALS[0].name)!).toBeGreaterThan(totals.get(RIVALS[4].name)!);
  });

  it('equal points share a place, the player listed first', () => {
    const jump = (totalPoints: number) => ({ totalPoints }) as JumpResult;
    const who = (name: string, pts: number, isPlayer = false): Competitor => ({
      id: name, name, isPlayer, skill: 1, jumps: [jump(pts), null, null], totalPoints: 0, rank: 0,
    });
    const list = [who('A', 90), who('B', 100), who('You', 100, true), who('C', 80)];
    rankCompetitors(list);
    expect(list.map((c) => [c.name, c.rank])).toEqual([['You', 1], ['B', 1], ['A', 3], ['C', 4]]);
  });

  it('leaving the cup drops it, the same seed plays the same cup', () => {
    const a = playCup(55);
    const b = playCup(55);
    expect(a.cup).toEqual(b.cup);
    startCup(a);
    expect(a.cup!.stage).toBe(0);
    selectHill(a, 'k120');
    expect(a.cup).toBeNull();
    expect(a.hillId).toBe('k120');
  });
});

/* --------------------------------- Saving --------------------------------- */

describe('what stays on this computer', () => {
  it('keeps your records, best jumps and cups through a save', () => {
    const s = createCompetition('k90', 1);
    s.records.k90 = { distance: 104, holder: 'You', isPlayer: true };
    s.bests.k90 = 104;
    s.cupBest = 401.5;
    s.cupWins = 2;
    const t = createCompetition('k90', 2);
    applySave(t, parseSave(makeSave(s)));
    expect(t.records.k90).toEqual({ distance: 104, holder: 'You', isPlayer: true });
    expect(t.records.k120.distance).toBe(HILLS.k120.initRecord);
    expect(t.bests).toEqual({ k90: 104 });
    expect([t.cupBest, t.cupWins]).toEqual([401.5, 2]);
  });

  it('leaves out anything broken or further than the hill allows', () => {
    for (const raw of [null, '', '{', 'null', '7', '"x"']) {
      expect(parseSave(raw)).toEqual({ records: {}, bests: {}, cupBest: 0, cupWins: 0 });
    }
    const save = parseSave(JSON.stringify({
      records: { k90: { distance: 260, holder: 'You', isPlayer: true }, k120: { distance: 'far' } },
      bests: { k185: -4 },
      cupWins: 'many',
    }));
    expect(save).toEqual({ records: {}, bests: {}, cupBest: 0, cupWins: 0 });
  });
});

/* --------------------------- 200-Jump Bot Proof --------------------------- */

describe('200-round bot proof across all 3 hills', () => {
  it('skilled bot decisively beats beginner bot across 200 seeded rounds and reaches K-point range', () => {
    const ROUNDS = 200;
    const distByHillSkilled: Record<HillId, number[]> = { k90: [], k120: [], k185: [] };
    const distByHillBeginner: Record<HillId, number[]> = { k90: [], k120: [], k185: [] };

    let skilledPtsSum = 0;
    let beginnerPtsSum = 0;
    let skilledDistSum = 0;
    let beginnerDistSum = 0;

    for (let i = 0; i < ROUNDS; i++) {
      const hillId = HILL_IDS[i % HILL_IDS.length];
      const seed = 5000 + i * 37;

      const sSkilled = createCompetition(hillId, seed);
      const jSkilled = runSkilledJump(sSkilled);

      const sBeg = createCompetition(hillId, seed);
      const jBeg = runBeginnerJump(sBeg, seed + 999);

      // Invariants: no NaN/Infinity, valid flight duration for skilled jump
      expect(Number.isFinite(jSkilled.distance)).toBe(true);
      expect(Number.isFinite(jSkilled.totalPoints)).toBe(true);
      expect(Number.isFinite(jBeg.distance)).toBe(true);
      expect(Number.isFinite(jBeg.totalPoints)).toBe(true);
      expect(jSkilled.flightTime).toBeGreaterThanOrEqual(2.0);
      expect(jBeg.flightTime).toBeGreaterThan(1.0);

      skilledPtsSum += jSkilled.totalPoints;
      beginnerPtsSum += jBeg.totalPoints;
      skilledDistSum += jSkilled.distance;
      beginnerDistSum += jBeg.distance;

      distByHillSkilled[hillId].push(jSkilled.distance);
      distByHillBeginner[hillId].push(jBeg.distance);
    }

    const avg = (arr: number[]): number => arr.reduce((a, b) => a + b, 0) / arr.length;

    const skilledAvgPts = skilledPtsSum / ROUNDS;
    const beginnerAvgPts = beginnerPtsSum / ROUNDS;
    const skilledAvgDist = skilledDistSum / ROUNDS;
    const beginnerAvgDist = beginnerDistSum / ROUNDS;

    expect(skilledAvgPts).toBeGreaterThan(beginnerAvgPts + 25);
    expect(skilledAvgDist).toBeGreaterThan(beginnerAvgDist + 14);

    // Skilled bot averages near/past K-point on all 3 hills; beginner lands substantially shorter
    expect(avg(distByHillSkilled.k90)).toBeGreaterThanOrEqual(86);
    expect(avg(distByHillSkilled.k90)).toBeLessThanOrEqual(106);
    expect(avg(distByHillBeginner.k90)).toBeLessThan(82);

    expect(avg(distByHillSkilled.k120)).toBeGreaterThanOrEqual(114);
    expect(avg(distByHillSkilled.k120)).toBeLessThanOrEqual(140);
    expect(avg(distByHillBeginner.k120)).toBeLessThan(108);

    expect(avg(distByHillSkilled.k185)).toBeGreaterThanOrEqual(165);
    expect(avg(distByHillSkilled.k185)).toBeLessThanOrEqual(215);
    expect(avg(distByHillBeginner.k185)).toBeLessThan(168);
  });

  it('zero NaN/Infinity and zero stuck states across all intermediate steps of 60 varied runs', () => {
    for (let i = 0; i < 60; i++) {
      const hillId = HILL_IDS[i % HILL_IDS.length];
      const s = createCompetition(hillId, 9000 + i);
      pressAction(s, []);
      let steps = 0;
      while (s.phase !== 'result' && steps < 3000) {
        steps++;
        if (s.phase === 'inrun' && i % 3 !== 0 && s.x >= -1.2 && !s.takeoffTriggered) {
          pressAction(s, []);
        }
        if (s.phase === 'flight') {
          setLean(s, Math.sin(steps * 0.05 + i));
          if (i % 4 !== 0 && s.flightT > 2.5) pressAction(s, []);
        }
        step(s, DT, []);
        expect(Number.isFinite(s.x)).toBe(true);
        expect(Number.isFinite(s.y)).toBe(true);
        expect(Number.isFinite(s.vx)).toBe(true);
        expect(Number.isFinite(s.vy)).toBe(true);
        expect(Number.isFinite(s.bodyAngle)).toBe(true);
        expect(Number.isFinite(currentWind(s))).toBe(true);
      }
      expect(s.phase).toBe('result');
    }
  });
});
