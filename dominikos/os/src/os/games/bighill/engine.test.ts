// BIG HILL headless engine tests (Vitest — zero DOM/Canvas/React).
// Covers determinism, C1 hill geometry & K-point calibration, in-run/takeoff, aerodynamics/wind,
// telemark landing rules, FIS 5-judge scoring, 2-round competition, and a 200-round bot proof.
import { describe, it, expect } from 'vitest';
import {
  HILLS,
  HILL_IDS,
  OPPONENTS,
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
  restartCompetition,
  pressAction,
  setLean,
  step,
  nextRound,
  standingsFor,
  type BigHillEvent,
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
      const vrx = Math.max(4, state.vx + wind * 0.35);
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
  it('same seed and inputs replay byte-identically across a full 2-round competition', () => {
    const runFull = (seed: number): { state: BigHillState; events: BigHillEvent[] } => {
      const s = createCompetition('k120', seed);
      const ev: BigHillEvent[] = [];
      runSkilledJump(s, ev);
      nextRound(s, ev);
      nextRound(s, ev);
      runSkilledJump(s, ev);
      nextRound(s, ev);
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
      expect(s.wind.gustAmp).toBeCloseTo(0.7, 6);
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
  it('scores the flag at touchdown even after a long ski-out in both rounds', () => {
    const s = createCompetition('k90', 42);
    for (let round = 1; round <= 2; round++) {
      const events: BigHillEvent[] = [];
      const jump = runSkilledJump(s, events, { skipTelemark: round === 2 });
      const land = events.find((e) => e.type === 'land');
      if (!land || land.type !== 'land') throw new Error('Missing touchdown');
      expect(s.x).toBeGreaterThan(land.x);
      expect(jump.rawDistance).toBe(distanceAtX(HILLS.k90, land.x));
      expect(jump.distance).toBe(land.distance);
      nextRound(s, []);
      nextRound(s, []);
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

    restartCompetition(s);
    expect(s.records.k90.distance).toBe(105.5);
    selectHill(s, 'k120');
    expect(s.records.k90.distance).toBe(105.5);
  });
});

/* ------------------------- Two-Round Competition --------------------------- */

describe('two-round competition & 8 opponents', () => {
  it('completes Round 1 and Round 2 with 9 sorted competitors and final podium', () => {
    const s = createCompetition('k90', 303);
    const ev: BigHillEvent[] = [];
    expect(s.competitors.length).toBe(1 + OPPONENTS.length);

    const j1 = runSkilledJump(s, ev);
    expect(s.phase).toBe('result');
    expect(s.round).toBe(1);
    expect(nextRound(s, ev)).toBe(true);
    expect(s.phase).toBe('standings');
    expect(s.competitionOver).toBe(false);

    expect(nextRound(s, ev)).toBe(true);
    expect(s.phase).toBe('gate');
    expect(s.round).toBe(2);

    const j2 = runSkilledJump(s, ev);
    expect(s.phase).toBe('result');
    expect(nextRound(s, ev)).toBe(true);
    expect(s.phase).toBe('standings');
    expect(s.competitionOver).toBe(true);

    const table = standingsFor(s);
    expect(table.length).toBe(9);
    for (let i = 0; i < table.length; i++) {
      expect(table[i].rank).toBe(i + 1);
      expect(table[i].round1).not.toBeNull();
      expect(table[i].round2).not.toBeNull();
      const sum = Math.round((table[i].round1!.totalPoints + table[i].round2!.totalPoints) * 10) / 10;
      expect(table[i].totalPoints).toBe(sum);
      if (i > 0) {
        expect(table[i - 1].totalPoints).toBeGreaterThanOrEqual(table[i].totalPoints);
      }
    }

    const player = table.find((c) => c.isPlayer)!;
    expect(player.round1?.totalPoints).toBe(j1.totalPoints);
    expect(player.round2?.totalPoints).toBe(j2.totalPoints);
  });

  it('includes all 8 invented opponent names', () => {
    const s = createCompetition('k120', 1);
    const names = s.competitors.filter((c) => !c.isPlayer).map((c) => c.name);
    expect(names).toEqual([
      'T. Brzoza',
      'K. Lind',
      'H. Vogt',
      'J. Novak',
      'M. Soren',
      'L. Kemppa',
      'D. Kral',
      'A. Halvor',
    ]);
  });

  it('selectHill resets cleanly to Round 1 gate on the chosen hill', () => {
    const s = createCompetition('k90', 22);
    runSkilledJump(s);
    selectHill(s, 'k185');
    expect(s.hillId).toBe('k185');
    expect(s.round).toBe(1);
    expect(s.phase).toBe('gate');
    expect(s.lastJump).toBeNull();
    expect(s.competitionOver).toBe(false);
  });

  it('restartCompetition resets cleanly to Round 1 gate', () => {
    const s = createCompetition('k120', 22);
    runSkilledJump(s);
    nextRound(s, []);
    restartCompetition(s);
    expect(s.hillId).toBe('k120');
    expect(s.round).toBe(1);
    expect(s.phase).toBe('gate');
    expect(s.lastJump).toBeNull();
  });
});

/* --------------------------- 200-Round Bot Proof --------------------------- */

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

    expect(avg(distByHillSkilled.k185)).toBeGreaterThanOrEqual(175);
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
