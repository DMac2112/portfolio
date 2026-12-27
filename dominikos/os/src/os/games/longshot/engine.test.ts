// Long Shot engine tests (vitest, headless — no DOM/canvas/React).
// Covers determinism, terrain geometry, wind drift, first-fifth preview, ghost trails,
// crater carving & cannon sliding, all 4 ammo types, special ammo economy,
// Round 1 CPU intentional misses, 2P mode, ten-minute timeout, and full bot-vs-bot matches.
import { describe, it, expect } from 'vitest';
import {
  WORLD_W, WORLD_H, FIXED_DT, GRAVITY, WIND_MAX,
  MIN_GROUND_Y, MAX_GROUND_Y, MIN_ELEV_DEG, MAX_ELEV_DEG, DEFAULT_ELEV_DEG,
  MIN_POWER, MAX_POWER, DEFAULT_POWER, MIN_SPEED, MAX_SPEED,
  CANNON_RADIUS, MUZZLE_LEN, MAX_HP, ROUNDS_TO_WIN, MAX_MATCH_TIME,
  PX_PER_METER, MAX_TRAIL_POINTS, PREVIEW_POINTS, PREVIEW_FRACTION, MAX_AMMO_STOCK,
  createGame, restartMatch, nextRound, setAim, adjustAim, selectAmmo, fireShot, step,
  terrainAt, windDisplay, muzzlePos, aimVectorToShot, updatePreview, solveBallisticShot,
  carveCrater, addEarthMound,
  type AmmoType, type LongShotState, type LongShotEvent, type CpuLevel,
} from './engine';

function assertFiniteState(s: LongShotState): void {
  expect(Number.isFinite(s.matchTime)).toBe(true);
  expect(Number.isFinite(s.animTime)).toBe(true);
  expect(Number.isFinite(s.wind)).toBe(true);
  expect(Math.abs(s.wind)).toBeLessThanOrEqual(WIND_MAX + 1e-6);
  expect(Number.isFinite(s.flagX)).toBe(true);
  expect(s.matchTime).toBeGreaterThanOrEqual(0);
  expect(s.matchTime).toBeLessThanOrEqual(MAX_MATCH_TIME + 1e-6);
  for (const c of s.cannons) {
    expect(Number.isFinite(c.x)).toBe(true);
    expect(Number.isFinite(c.y)).toBe(true);
    expect(Number.isFinite(c.vy)).toBe(true);
    expect(Number.isFinite(c.slope)).toBe(true);
    expect(Number.isFinite(c.hp)).toBe(true);
    expect(c.hp).toBeGreaterThanOrEqual(0);
    expect(c.hp).toBeLessThanOrEqual(MAX_HP);
  }
}

function advanceTurnUntilIdle(s: LongShotState, events: LongShotEvent[], maxSteps = 2400): void {
  let steps = 0;
  while ((s.phase === 'firing' || s.phase === 'settling') && steps < maxSteps) {
    step(s, 0.05, events);
    steps++;
  }
  expect(steps).toBeLessThan(maxSteps);
}

/* ------------------------ determinism & lifecycle ------------------------- */

describe('determinism & match reset', () => {
  it('exposes consistent world and physics constants', () => {
    expect(WORLD_W).toBe(960);
    expect(WORLD_H).toBe(540);
    expect(GRAVITY).toBe(380);
    expect(DEFAULT_ELEV_DEG).toBe(48);
    expect(DEFAULT_POWER).toBe(64);
    expect(MIN_SPEED).toBe(200);
    expect(MAX_SPEED).toBe(660);
    expect(CANNON_RADIUS).toBe(16);
  });

  it('produces identical state for identical numeric seeds', () => {
    const a = createGame({ mode: 'cpu', cpuLevel: 'smart', seed: 42 });
    const b = createGame({ mode: 'cpu', cpuLevel: 'smart', seed: 42 });
    expect(a.wind).toBe(b.wind);
    expect(a.flagX).toBe(b.flagX);
    expect(a.cannons[0].x).toBe(b.cannons[0].x);
    expect(a.cannons[1].x).toBe(b.cannons[1].x);
    expect(Array.from(a.terrain)).toEqual(Array.from(b.terrain));
    assertFiniteState(a);
  });

  it('produces distinct hills and wind for distinct seeds', () => {
    const a = createGame({ seed: 101 });
    const b = createGame({ seed: 2026 });
    const diffWind = a.wind !== b.wind;
    const diffPos = a.cannons[0].x !== b.cannons[0].x || a.terrain[480] !== b.terrain[480];
    expect(diffWind || diffPos).toBe(true);
  });

  it('supports unseeded fallback cleanly', () => {
    const s = createGame({ mode: 'pvp' });
    expect(s.seeded).toBe(false);
    expect(s.mode).toBe('pvp');
    expect(s.phase).toBe('aim');
    assertFiniteState(s);
  });

  it('restarts match cleanly in-place without stale scores or stock', () => {
    const s = createGame({ mode: 'cpu', cpuLevel: 'good', seed: 77 });
    const ev: LongShotEvent[] = [];
    s.cannons[0].wins = 2;
    s.cannons[0].stock.triple = 2;
    s.longestShot = 180;
    s.matchTime = 95;
    fireShot(s, ev);
    advanceTurnUntilIdle(s, ev);

    restartMatch(s, { mode: 'pvp', seed: 77 });
    const fresh = createGame({ mode: 'pvp', seed: 77 });
    expect(s.mode).toBe('pvp');
    expect(s.round).toBe(1);
    expect(s.turn).toBe(0);
    expect(s.matchTime).toBe(0);
    expect(s.longestShot).toBe(0);
    expect(s.cannons[0].wins).toBe(0);
    expect(s.cannons[0].stock.triple).toBe(0);
    expect(s.cannons[0].hp).toBe(MAX_HP);
    expect(Array.from(s.terrain)).toEqual(Array.from(fresh.terrain));
  });
});

/* -------------------------- terrain & geometry ---------------------------- */

describe('terrain generation & muzzle geometry', () => {
  it('generates central ridge in bounds with flag near crest', () => {
    for (const seed of [1, 17, 99, 512, 4040]) {
      const s = createGame({ seed });
      let minCenterY = MAX_GROUND_Y;
      for (let x = 0; x < WORLD_W; x++) {
        expect(s.terrain[x]).toBeGreaterThanOrEqual(MIN_GROUND_Y);
        expect(s.terrain[x]).toBeLessThanOrEqual(MAX_GROUND_Y);
        if (x >= 340 && x <= 620 && s.terrain[x] < minCenterY) {
          minCenterY = s.terrain[x];
        }
      }
      expect(minCenterY).toBeGreaterThanOrEqual(205);
      expect(minCenterY).toBeLessThanOrEqual(285);
      expect(s.flagX).toBeGreaterThanOrEqual(440);
      expect(s.flagX).toBeLessThanOrEqual(520);
      expect(Array.from(s.baseTerrain)).toEqual(Array.from(s.terrain));
    }
  });

  it('places cannons on flat 28px shelves in expected zones', () => {
    for (const seed of [3, 19, 88, 777]) {
      const s = createGame({ seed });
      const c0 = s.cannons[0];
      const c1 = s.cannons[1];
      expect(c0.x).toBeGreaterThanOrEqual(125);
      expect(c0.x).toBeLessThanOrEqual(195);
      expect(c0.y).toBeGreaterThanOrEqual(310);
      expect(c0.y).toBeLessThanOrEqual(385);
      expect(c0.slope).toBe(0);

      expect(c1.x).toBeGreaterThanOrEqual(765);
      expect(c1.x).toBeLessThanOrEqual(835);
      expect(c1.y).toBeGreaterThanOrEqual(310);
      expect(c1.y).toBeLessThanOrEqual(385);
      expect(c1.slope).toBe(0);

      expect(Math.abs(terrainAt(s, c0.x - 10) - terrainAt(s, c0.x + 10))).toBeLessThan(0.01);
      expect(Math.abs(terrainAt(s, c1.x - 10) - terrainAt(s, c1.x + 10))).toBeLessThan(0.01);
    }
  });

  it('clamps terrainAt cleanly outside world bounds and interpolates between cells', () => {
    const s = createGame({ seed: 12 });
    expect(terrainAt(s, -100)).toBe(s.terrain[0]);
    expect(terrainAt(s, WORLD_W + 100)).toBe(s.terrain[WORLD_W - 1]);
    const mid = terrainAt(s, 350.5);
    expect(mid).toBeCloseTo((s.terrain[350] + s.terrain[351]) * 0.5, 4);
  });

  it('computes muzzlePos symmetrically for left and right cannons', () => {
    const s = createGame({ seed: 14 });
    const c0 = s.cannons[0];
    const c1 = s.cannons[1];
    setAim(s, 45, 60);
    const m0 = muzzlePos(c0);
    expect(m0.x).toBeGreaterThan(c0.x);
    expect(m0.y).toBeLessThan(c0.y);
    expect(Math.hypot(m0.x - c0.x, m0.y - (c0.y - 11))).toBeCloseTo(MUZZLE_LEN, 4);

    s.turn = 1;
    setAim(s, 45, 60);
    const m1 = muzzlePos(c1);
    expect(m1.x).toBeLessThan(c1.x);
    expect(m1.y).toBeLessThan(c1.y);
    expect(Math.hypot(m1.x - c1.x, m1.y - (c1.y - 11))).toBeCloseTo(MUZZLE_LEN, 4);
  });
});

/* ----------------------- aiming, preview & trails ------------------------- */

describe('aiming, first-fifth preview & ghost trail', () => {
  it('clamps setAim and adjustAim within min/max elevation and power', () => {
    const s = createGame({ seed: 5 });
    setAim(s, -40, 200);
    expect(s.cannons[0].elevDeg).toBe(MIN_ELEV_DEG);
    expect(s.cannons[0].power).toBe(MAX_POWER);

    adjustAim(s, 500, -500);
    expect(s.cannons[0].elevDeg).toBe(MAX_ELEV_DEG);
    expect(s.cannons[0].power).toBe(MIN_POWER);

    setAim(s, Number.NaN, Number.POSITIVE_INFINITY);
    expect(s.cannons[0].elevDeg).toBe(MAX_ELEV_DEG);
    expect(s.cannons[0].power).toBe(MIN_POWER);
  });

  it('maps drag vector in aimVectorToShot and cancels short drags < 18px', () => {
    const s = createGame({ seed: 21 });
    const c0 = s.cannons[0];
    const cancel = aimVectorToShot(c0, c0.x + 8, c0.y - 11 + 8);
    expect(cancel.cancelled).toBe(true);

    const shot0 = aimVectorToShot(c0, c0.x + 100, c0.y - 11 - 100, 160);
    expect(shot0.cancelled).toBe(false);
    expect(shot0.elevDeg).toBeCloseTo(45, 1);
    expect(shot0.power).toBeGreaterThan(70);

    const c1 = s.cannons[1];
    const shot1 = aimVectorToShot(c1, c1.x - 100, c1.y - 11 - 100, 160);
    expect(shot1.cancelled).toBe(false);
    expect(shot1.elevDeg).toBeCloseTo(45, 1);
  });

  it('keeps dotted preview strictly within first 22% of full shot flight', () => {
    const s = createGame({ mode: 'pvp', seed: 33 });
    s.wind = 0;
    setAim(s, 50, 65);
    updatePreview(s);

    expect(s.previewLen).toBe(PREVIEW_POINTS);
    const previewLast = s.preview[s.previewLen - 1];
    const m = muzzlePos(s.cannons[0]);
    const previewSpanX = Math.abs(previewLast.x - m.x);

    const ev: LongShotEvent[] = [];
    fireShot(s, ev);
    advanceTurnUntilIdle(s, ev);
    const imp = ev.find((e) => e.type === 'impact');
    expect(imp).toBeDefined();
    if (imp && imp.type === 'impact') {
      const fullSpanX = Math.abs(imp.x - m.x);
      expect(previewSpanX).toBeLessThanOrEqual(fullSpanX * 0.22);
      expect(PREVIEW_FRACTION).toBe(0.2);
    }
  });

  it('records lastTrail per cannon and preserves it until that cannon fires again', () => {
    const s = createGame({ mode: 'pvp', seed: 44 });
    const ev: LongShotEvent[] = [];
    setAim(s, 52, 60);
    fireShot(s, ev);
    advanceTurnUntilIdle(s, ev);

    const savedLen = s.cannons[0].lastTrailLen;
    expect(savedLen).toBeGreaterThan(4);
    expect(savedLen).toBeLessThanOrEqual(MAX_TRAIL_POINTS);
    expect(s.cannons[0].hasLastShot).toBe(true);
    const firstEndX = s.cannons[0].lastTrail[savedLen - 1].x;

    // Opponent fires — Cannon 0 trail must persist intact
    expect(s.turn).toBe(1);
    setAim(s, 50, 58);
    fireShot(s, ev);
    advanceTurnUntilIdle(s, ev);
    expect(s.cannons[0].lastTrailLen).toBe(savedLen);
    expect(s.cannons[0].lastTrail[savedLen - 1].x).toBe(firstEndX);
    expect(s.cannons[1].lastTrailLen).toBeGreaterThan(4);

    // Cannon 0 fires again — replaces its own ghost trail
    setAim(s, 65, 40);
    fireShot(s, ev);
    advanceTurnUntilIdle(s, ev);
    expect(s.cannons[0].lastTrail[s.cannons[0].lastTrailLen - 1].x).not.toBe(firstEndX);
  });

  it('converts windDisplay cleanly without -0', () => {
    expect(Object.is(windDisplay(-0.01), -0)).toBe(false);
    expect(windDisplay(120)).toBe(10);
    expect(windDisplay(-60)).toBe(-5);
    expect(windDisplay(30)).toBe(2.5);
  });
});

/* --------------------------- wind & ballistics ---------------------------- */

describe('wind drift & ballistic solver', () => {
  it('drifts wind slightly every turn and stays clamped inside [-WIND_MAX, WIND_MAX]', () => {
    const s = createGame({ mode: 'pvp', seed: 55 });
    const winds: number[] = [s.wind];
    const ev: LongShotEvent[] = [];
    for (let i = 0; i < 12; i++) {
      setAim(s, 45, 30);
      fireShot(s, ev);
      advanceTurnUntilIdle(s, ev);
      expect(Math.abs(s.wind)).toBeLessThanOrEqual(WIND_MAX);
      winds.push(s.wind);
    }
    const changed = winds.some((w, idx) => idx > 0 && w !== winds[idx - 1]);
    expect(changed).toBe(true);
  });

  it('deflects identical shots measurably under opposite winds', () => {
    const runWithWind = (w: number): number => {
      const s = createGame({ mode: 'pvp', seed: 10 });
      s.wind = w;
      setAim(s, 55, 62);
      const ev: LongShotEvent[] = [];
      fireShot(s, ev);
      advanceTurnUntilIdle(s, ev);
      const imp = ev.find((e) => e.type === 'impact');
      return imp && imp.type === 'impact' ? imp.x : 0;
    };
    const xHead = runWithWind(-100);
    const xTail = runWithWind(100);
    expect(xTail - xHead).toBeGreaterThan(80);
  });

  it('solveBallisticShot clears the center hill and strikes the target', () => {
    const s = createGame({ mode: 'pvp', seed: 64 });
    const target = s.cannons[1];
    const sol = solveBallisticShot(s, 0, target.x, target.y - 11);
    setAim(s, sol.elevDeg, sol.power);
    const ev: LongShotEvent[] = [];
    fireShot(s, ev);
    advanceTurnUntilIdle(s, ev);
    const dmg = ev.find((e) => e.type === 'damage' && e.target === 1);
    expect(dmg).toBeDefined();
    if (dmg && dmg.type === 'damage') {
      expect(dmg.amount).toBeGreaterThan(0);
    }
  });
});

/* ----------------------- crater carving & sliding ------------------------- */

describe('crater carving & cannon sliding', () => {
  it('carves a smooth circular crater bowl clamped to MAX_GROUND_Y', () => {
    const s = createGame({ seed: 11 });
    const cx = 480;
    const cy = s.terrain[cx];
    const beforeCenter = s.terrain[cx];
    carveCrater(s.terrain, cx, cy, 26);
    expect(s.terrain[cx]).toBeGreaterThan(beforeCenter);
    expect(s.terrain[cx]).toBeCloseTo(Math.min(MAX_GROUND_Y, cy + 26), 2);
    expect(s.terrain[cx + 12]).toBeLessThan(s.terrain[cx]);
  });

  it('slides cannon into a fresh crater, updates slope, and applies fall damage for deep drops', () => {
    const s = createGame({ mode: 'pvp', seed: 25 });
    const ev: LongShotEvent[] = [];
    const target = s.cannons[1];
    // Carve deep pit directly beneath Cannon 1 and test settling
    carveCrater(s.terrain, target.x, target.y + 8, 36);
    carveCrater(s.terrain, target.x, target.y + 22, 36);
    const startHp = target.hp;

    // Trigger settling via an off-target shot that finishes without direct hit
    setAim(s, 80, 20);
    fireShot(s, ev);
    advanceTurnUntilIdle(s, ev);

    const slideEv = ev.find((e) => e.type === 'cannon_slide' && e.target === 1);
    expect(slideEv).toBeDefined();
    if (slideEv && slideEv.type === 'cannon_slide') {
      expect(slideEv.drop).toBeGreaterThan(20);
      expect(slideEv.fallDamage).toBeGreaterThan(0);
      expect(target.hp).toBe(startHp - slideEv.fallDamage);
    }
    expect(target.falling).toBe(false);
    expect(target.y).toBeCloseTo(terrainAt(s, target.x), 3);
  });

  it('deals full maxDamage on direct hit and reduced falloff on splash hit', () => {
    const sDirect = createGame({ mode: 'pvp', seed: 71 });
    sDirect.wind = 0;
    const t0 = sDirect.cannons[1];
    const sol = solveBallisticShot(sDirect, 0, t0.x, t0.y - 11);
    setAim(sDirect, sol.elevDeg, sol.power);
    const evD: LongShotEvent[] = [];
    fireShot(sDirect, evD);
    advanceTurnUntilIdle(sDirect, evD);
    const dmgD = evD.find((e) => e.type === 'damage' && e.target === 1);
    expect(dmgD).toBeDefined();
    if (dmgD && dmgD.type === 'damage' && dmgD.direct) {
      expect(dmgD.amount).toBe(36);
    }

    const sSplash = createGame({ mode: 'pvp', seed: 71 });
    sSplash.wind = 0;
    const t1 = sSplash.cannons[1];
    // Steep lob landing 34px in front of Cannon 1: outside DIRECT_HIT_RADIUS (20), inside blastR (44)
    const splashX = t1.x - 34;
    const splashY = terrainAt(sSplash, splashX);
    const dx = splashX - muzzlePos(sSplash.cannons[0]).x;
    const dy = splashY - muzzlePos(sSplash.cannons[0]).y;
    const elev = 70;
    const rad = (elev * Math.PI) / 180;
    const cos = Math.cos(rad);
    const denom = 2 * cos * cos * (dx * Math.tan(rad) + dy);
    const vReq = Math.sqrt((GRAVITY * dx * dx) / denom);
    const pReq = ((vReq - MIN_SPEED) / (MAX_SPEED - MIN_SPEED)) * 100;
    setAim(sSplash, elev, pReq);
    const evS: LongShotEvent[] = [];
    fireShot(sSplash, evS);
    advanceTurnUntilIdle(sSplash, evS);
    const dmgS = evS.find((e) => e.type === 'damage' && e.target === 1);
    expect(dmgS).toBeDefined();
    if (dmgS && dmgS.type === 'damage') {
      expect(dmgS.direct).toBe(false);
      expect(dmgS.amount).toBeGreaterThan(0);
      expect(dmgS.amount).toBeLessThan(36);
    }
  });
});

/* ---------------------- 4 ammo types & ammo economy ----------------------- */

describe('ammo types & earning special ammo', () => {
  it('keeps iron stock infinite and rejects selecting empty special ammo', () => {
    const s = createGame({ mode: 'pvp', seed: 8 });
    expect(s.cannons[0].stock.iron).toBe(Infinity);
    expect(selectAmmo(s, 'triple')).toBe(false);
    expect(s.cannons[0].ammo).toBe('iron');
    expect(selectAmmo(s, 'iron')).toBe(true);
  });

  it('fires 3 fanned projectiles for triple and reverts to iron when stock hits 0', () => {
    const s = createGame({ mode: 'pvp', seed: 9 });
    s.cannons[0].stock.triple = 1;
    expect(selectAmmo(s, 'triple')).toBe(true);
    setAim(s, 52, 62);
    const ev: LongShotEvent[] = [];
    fireShot(s, ev);

    const activeCount = s.projectiles.filter((p) => p.active).length;
    expect(activeCount).toBe(3);
    expect(s.cannons[0].stock.triple).toBe(0);
    expect(s.cannons[0].ammo).toBe('iron');

    advanceTurnUntilIdle(s, ev);
    const impacts = ev.filter((e) => e.type === 'impact');
    expect(impacts.length).toBeGreaterThanOrEqual(2);
  });

  it('reflects bouncer off terrain up to 2 times emitting bounce before blasting', () => {
    const s = createGame({ mode: 'pvp', seed: 13 });
    s.wind = 0;
    s.cannons[0].stock.bouncer = 1;
    selectAmmo(s, 'bouncer');
    // Aim into the near hillside so it bounces twice
    setAim(s, 28, 45);
    const ev: LongShotEvent[] = [];
    fireShot(s, ev);
    advanceTurnUntilIdle(s, ev);

    const bounces = ev.filter((e) => e.type === 'bounce');
    const impacts = ev.filter((e) => e.type === 'impact' && e.ammo === 'bouncer');
    expect(bounces.length).toBe(2);
    expect(impacts.length).toBe(1);
  });

  it('raises earth mound cleanly without damaging cannon and lifts cannon inside radius', () => {
    const s = createGame({ mode: 'pvp', seed: 15 });
    const c1 = s.cannons[1];
    const beforeY = c1.y;
    const beforeHp = c1.hp;
    addEarthMound(s.terrain, c1.x, c1.y, 32);
    expect(s.terrain[Math.round(c1.x)]).toBeCloseTo(Math.max(MIN_GROUND_Y, beforeY - 32), 1);

    // Also test firing earth projectile onto Cannon 0's own hill
    s.cannons[0].stock.earth = 1;
    selectAmmo(s, 'earth');
    setAim(s, 88, MIN_POWER);
    s.wind = 0;
    const ev: LongShotEvent[] = [];
    fireShot(s, ev);
    advanceTurnUntilIdle(s, ev);

    const buildEv = ev.find((e) => e.type === 'earth_build');
    expect(buildEv).toBeDefined();
    expect(ev.some((e) => e.type === 'damage')).toBe(false);
    expect(c1.hp).toBe(beforeHp);
    expect(s.cannons[0].hp).toBe(MAX_HP);
    expect(s.cannons[0].y).toBeCloseTo(terrainAt(s, s.cannons[0].x), 3);
  });

  it('awards special ammo in triple -> bouncer -> earth rotation up to MAX_AMMO_STOCK', () => {
    const s = createGame({ mode: 'pvp', seed: 18 });
    s.wind = 0;
    const ev: LongShotEvent[] = [];
    // Turn 1: direct hit earns 2 slots -> triple (+1) and bouncer (+1)
    const sol = solveBallisticShot(s, 0, s.cannons[1].x, s.cannons[1].y - 11);
    setAim(s, sol.elevDeg, sol.power);
    fireShot(s, ev);
    advanceTurnUntilIdle(s, ev);

    expect(s.cannons[0].stock.triple).toBe(1);
    expect(s.cannons[0].stock.bouncer).toBe(1);
    expect(s.cannons[0].stock.earth).toBe(0);
    expect(ev.filter((e) => e.type === 'ammo_earned' && e.owner === 0).length).toBe(2);

    // Cannon 1 passes turn, Cannon 0 hits again -> earth (+1)
    setAim(s, 85, 20);
    fireShot(s, ev);
    advanceTurnUntilIdle(s, ev);

    s.wind = 0;
    const sol2 = solveBallisticShot(s, 0, s.cannons[1].x, s.cannons[1].y - 11);
    setAim(s, sol2.elevDeg, sol2.power);
    fireShot(s, ev);
    advanceTurnUntilIdle(s, ev);
    expect(s.cannons[0].stock.earth).toBe(1);
    expect(s.cannons[0].stock.triple).toBeLessThanOrEqual(MAX_AMMO_STOCK);
  });

  it('does not earn special ammo from self-damage', () => {
    const s = createGame({ mode: 'pvp', seed: 22 });
    s.wind = 0;
    setAim(s, 90, MIN_POWER);
    const ev: LongShotEvent[] = [];
    fireShot(s, ev);
    advanceTurnUntilIdle(s, ev);
    expect(ev.some((e) => e.type === 'ammo_earned')).toBe(false);
    expect(s.cannons[0].stock.triple).toBe(0);
  });
});

/* ------------------------ CPU AI & Round 1 rule --------------------------- */

describe('CPU AI levels & Round 1 intentional misses', () => {
  it('always misses P1 twice on purpose in Round 1 with iron ammo across 10 seeds', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const s = createGame({ mode: 'cpu', cpuLevel: 'good', seed });
      const ev: LongShotEvent[] = [];

      for (let shot = 0; shot < 2; shot++) {
        // P1 fires harmlessly backward to hand turn to CPU
        expect(s.turn).toBe(0);
        setAim(s, 115, 18);
        fireShot(s, ev);
        advanceTurnUntilIdle(s, ev);
        expect(s.turn).toBe(1);

        // Step CPU think timer until it fires & resolves
        const p1HpBefore = s.cannons[0].hp;
        let guard = 0;
        while (s.turn === 1 && s.phase !== 'round_over' && s.phase !== 'match_over' && guard < 2400) {
          step(s, 0.05, ev);
          guard++;
        }
        expect(s.cannons[0].hp).toBe(p1HpBefore);
      }

      expect(s.cpu.round1MissesDone).toBe(2);
      const cpuFires = ev.filter((e) => e.type === 'fire' && e.owner === 1);
      expect(cpuFires.length).toBe(2);
      for (const f of cpuFires) {
        if (f.type === 'fire') expect(f.ammo).toBe('iron');
      }
      const p1Dmg = ev.filter((e) => e.type === 'damage' && e.target === 0);
      expect(p1Dmg.length).toBe(0);
    }
  });

  it('shrinks smart CPU learnErrorScale by *0.62 on observed non-intentional shots', () => {
    const s = createGame({ mode: 'cpu', cpuLevel: 'smart', seed: 31 });
    const ev: LongShotEvent[] = [];
    // Advance into Round 2 cleanly
    s.cannons[1].hp = 0;
    fireShot(s, ev);
    advanceTurnUntilIdle(s, ev);
    if (s.phase === 'round_over') nextRound(s, ev);

    expect(s.round).toBe(2);
    expect(s.turn).toBe(1);
    expect(s.cpu.learnErrorScale).toBe(1.0);

    // Let CPU take shot 1 in Round 2
    let guard = 0;
    while (s.turn === 1 && s.phase !== 'round_over' && s.phase !== 'match_over' && guard < 2400) {
      step(s, 0.05, ev);
      guard++;
    }
    expect(s.cpu.learnErrorScale).toBeCloseTo(0.62, 4);

    // P1 passes turn, CPU takes shot 2 in Round 2
    if (s.phase === 'aim' && s.turn === 0) {
      setAim(s, 88, 22);
      fireShot(s, ev);
      advanceTurnUntilIdle(s, ev);
    }
    if (s.phase === 'aim' && s.turn === 1) {
      const done = () => s.phase === 'round_over' || s.phase === 'match_over';
      guard = 0;
      while (s.turn === 1 && !done() && guard < 2400) {
        step(s, 0.05, ev);
        guard++;
      }
      expect(s.cpu.learnErrorScale).toBeCloseTo(0.62 * 0.62, 4);
    }
  });

  it('animates CPU barrel during 0.65s thinkTimer and fires automatically', () => {
    const s = createGame({ mode: 'cpu', cpuLevel: 'good', seed: 40 });
    const ev: LongShotEvent[] = [];
    setAim(s, 85, 25);
    fireShot(s, ev);
    advanceTurnUntilIdle(s, ev);

    expect(s.turn).toBe(1);
    const startElev = s.cannons[1].elevDeg;
    for (let i = 0; i < 5; i++) step(s, 0.05, ev);
    expect(s.phase).toBe('aim');
    expect(s.cannons[1].elevDeg).not.toBe(startElev);

    for (let i = 0; i < 10; i++) step(s, 0.05, ev);
    expect(s.phase).toBe('firing');
    expect(ev.some((e) => e.type === 'fire' && e.owner === 1)).toBe(true);
  });
});

/* ----------------------- 2P mode, timeout & draws ------------------------- */

describe('pass-and-play, ten-minute timeout & draw rounds', () => {
  it('alternates turns and round starters in 2P mode and completes first-to-3', () => {
    const s = createGame({ mode: 'pvp', seed: 52 });
    const ev: LongShotEvent[] = [];

    for (let r = 1; r <= ROUNDS_TO_WIN; r++) {
      expect(s.round).toBe(r);
      expect(s.turn).toBe(r % 2 === 1 ? 0 : 1);
      if (s.turn === 1) {
        // P2 yields turn cleanly
        setAim(s, 88, 22);
        fireShot(s, ev);
        advanceTurnUntilIdle(s, ev);
      }
      // P1 KOs P2 over multiple direct shots
      let safety = 0;
      while (s.phase === 'aim' && safety < 12) {
        if (s.turn === 0) {
          const sol = solveBallisticShot(s, 0, s.cannons[1].x, s.cannons[1].y - 11);
          setAim(s, sol.elevDeg, sol.power);
        } else {
          setAim(s, 88, 22);
        }
        fireShot(s, ev);
        advanceTurnUntilIdle(s, ev);
        safety++;
      }
      if (s.phase === 'round_over') {
        nextRound(s, ev);
      }
    }

    expect(s.phase).toBe('match_over');
    expect(s.matchWinner).toBe(0);
    expect(s.cannons[0].wins).toBe(ROUNDS_TO_WIN);
    const mo = ev.find((e) => e.type === 'match_over');
    expect(mo).toBeDefined();
    if (mo && mo.type === 'match_over') {
      expect(mo.timedOut).toBe(false);
    }
  });

  it('enforces MAX_MATCH_TIME timeout cleanly with tie-breakers', () => {
    const s = createGame({ mode: 'pvp', seed: 60 });
    const ev: LongShotEvent[] = [];
    s.cannons[0].wins = 1;
    s.cannons[1].wins = 1;
    s.cannons[1].hp = 64;
    s.matchTime = MAX_MATCH_TIME - 0.1;

    step(s, 0.05, ev);
    step(s, 0.05, ev);
    step(s, 0.05, ev);

    expect(s.phase).toBe('match_over');
    expect(s.matchWinner).toBe(0);
    const mo = ev.find((e) => e.type === 'match_over');
    expect(mo).toBeDefined();
    if (mo && mo.type === 'match_over') {
      expect(mo.timedOut).toBe(true);
      expect(mo.winner).toBe(0);
    }
  });

  it('handles simultaneous double-KO as a draw round without awarding wins', () => {
    const s = createGame({ mode: 'pvp', seed: 66 });
    const ev: LongShotEvent[] = [];
    s.cannons[0].hp = 0;
    s.cannons[1].hp = 0;
    s.phase = 'firing';
    // Step once to let firing complete with 0 active projectiles
    step(s, FIXED_DT, ev);

    expect(s.phase).toBe('round_over');
    expect(s.roundWinner).toBe(-1);
    expect(s.cannons[0].wins).toBe(0);
    expect(s.cannons[1].wins).toBe(0);
  });
});

/* ----------------------- whole bot-vs-bot matches ------------------------- */

function botRand(state: { rng: number }): number {
  state.rng = (Math.imul(state.rng, 1664525) + 1013904223) >>> 0;
  return state.rng / 4294967296;
}

function drivePlayerBotShot(s: LongShotState, level: CpuLevel, botRng: { rng: number }): void {
  const me = s.cannons[0];
  const opp = s.cannons[1];
  const sol = solveBallisticShot(s, 0, opp.x, opp.y - 11);
  let elev = sol.elevDeg;
  let power = sol.power;
  if (level === 'easy') {
    elev += (botRand(botRng) * 2 - 1) * 13;
    power += (botRand(botRng) * 2 - 1) * 20;
    selectAmmo(s, 'iron');
  } else if (level === 'smart') {
    elev += (botRand(botRng) * 2 - 1) * 5;
    power += (botRand(botRng) * 2 - 1) * 7.5;
    if (me.stock.triple > 0) selectAmmo(s, 'triple');
    else selectAmmo(s, 'iron');
  } else {
    elev += (botRand(botRng) * 2 - 1) * 1.8;
    power += (botRand(botRng) * 2 - 1) * 2.8;
    if (me.stock.bouncer > 0 && sol.elevDeg >= 58) selectAmmo(s, 'bouncer');
    else if (me.stock.triple > 0) selectAmmo(s, 'triple');
    else selectAmmo(s, 'iron');
  }
  setAim(s, elev, power);
}

describe('whole bot-vs-bot first-to-3 matches', () => {
  it('proves good engine CPU decisively defeats easy bot across 10 full seeded matches', () => {
    let cpuWins = 0;
    let totalCpuRounds = 0;
    let totalEasyRounds = 0;

    for (let i = 0; i < 10; i++) {
      const seed = 1000 + i * 37;
      const s = createGame({ mode: 'cpu', cpuLevel: 'good', seed });
      const botRng = { rng: (seed * 97 + 13) >>> 0 };
      const ev: LongShotEvent[] = [];

      let guard = 0;
      while (s.phase !== 'match_over' && guard < 12000) {
        if (s.phase === 'aim' && s.turn === 0) {
          drivePlayerBotShot(s, 'easy', botRng);
          fireShot(s, ev);
        }
        step(s, 0.05, ev);
        guard++;
      }

      expect(s.phase).toBe('match_over');
      expect(s.matchTime).toBeLessThanOrEqual(MAX_MATCH_TIME);
      expect(s.longestShot).toBeGreaterThan(50);
      expect(s.longestShot * PX_PER_METER).toBeLessThan(WORLD_W + 120);
      assertFiniteState(s);

      totalEasyRounds += s.cannons[0].wins;
      totalCpuRounds += s.cannons[1].wins;
      if (s.matchWinner === 1) cpuWins++;
    }

    expect(cpuWins).toBeGreaterThanOrEqual(8);
    expect(totalCpuRounds).toBeGreaterThan(totalEasyRounds * 2);
  });

  it('proves smart engine CPU defeats easy bot across 8 seeded matches and improves accuracy', () => {
    let smartWins = 0;
    let totalSmartRounds = 0;
    let totalEasyRounds = 0;

    for (let i = 0; i < 8; i++) {
      const seed = 2000 + i * 53;
      const s = createGame({ mode: 'cpu', cpuLevel: 'smart', seed });
      const botRng = { rng: (seed * 131 + 7) >>> 0 };
      const ev: LongShotEvent[] = [];

      let observedShrink = false;
      let guard = 0;
      while (s.phase !== 'match_over' && guard < 12000) {
        if (s.phase === 'aim' && s.turn === 0) {
          drivePlayerBotShot(s, 'easy', botRng);
          fireShot(s, ev);
        }
        step(s, 0.05, ev);
        if (s.cpu.learnErrorScale < 0.99) observedShrink = true;
        guard++;
      }

      expect(s.phase).toBe('match_over');
      expect(s.matchTime).toBeLessThanOrEqual(MAX_MATCH_TIME);
      expect(s.longestShot).toBeGreaterThan(50);
      expect(observedShrink).toBe(true);
      assertFiniteState(s);

      totalEasyRounds += s.cannons[0].wins;
      totalSmartRounds += s.cannons[1].wins;
      if (s.matchWinner === 1) smartWins++;
    }

    expect(smartWins).toBeGreaterThanOrEqual(6);
    expect(totalSmartRounds).toBeGreaterThan(totalEasyRounds);
  });
});

/* ------------- physics parity, round reasons & 200-play proof ------------- */

describe('timestep parity, round/timeout reasons & 200-play proof', () => {
  it('maintains identical state stepping at 60 Hz (1/60) vs 120 Hz (1/120)', () => {
    const s60 = createGame({ mode: 'cpu', cpuLevel: 'smart', seed: 1337 });
    const s120 = createGame({ mode: 'cpu', cpuLevel: 'smart', seed: 1337 });
    const ev60: LongShotEvent[] = [];
    const ev120: LongShotEvent[] = [];

    s60.cannons[0].stock.bouncer = 1;
    s120.cannons[0].stock.bouncer = 1;
    selectAmmo(s60, 'bouncer');
    selectAmmo(s120, 'bouncer');
    setAim(s60, 52, 68);
    setAim(s120, 52, 68);

    fireShot(s60, ev60);
    fireShot(s120, ev120);

    // Step 240 frames at 60 Hz (4.0s) vs 480 frames at 120 Hz (4.0s)
    for (let i = 0; i < 240; i++) {
      step(s60, 1 / 60, ev60);
      step(s120, FIXED_DT, ev120);
      step(s120, FIXED_DT, ev120);
    }

    expect(s60.phase).toBe(s120.phase);
    expect(s60.turn).toBe(s120.turn);
    expect(s60.turnNumber).toBe(s120.turnNumber);
    expect(s60.matchTime).toBe(s120.matchTime);
    expect(s60.animTime).toBe(s120.animTime);
    expect(s60.wind).toBe(s120.wind);
    expect(s60.longestShot).toBe(s120.longestShot);
    expect(s60.cannons[0].x).toBe(s120.cannons[0].x);
    expect(s60.cannons[0].y).toBe(s120.cannons[0].y);
    expect(s60.cannons[0].hp).toBe(s120.cannons[0].hp);
    expect(s60.cannons[0].lastTrailLen).toBe(s120.cannons[0].lastTrailLen);
    expect(s60.cannons[1].x).toBe(s120.cannons[1].x);
    expect(s60.cannons[1].y).toBe(s120.cannons[1].y);
    expect(s60.cannons[1].hp).toBe(s120.cannons[1].hp);
    expect(s60.cannons[1].elevDeg).toBe(s120.cannons[1].elevDeg);
    expect(s60.cannons[1].power).toBe(s120.cannons[1].power);
    expect(Array.from(s60.terrain)).toEqual(Array.from(s120.terrain));
    expect(ev60).toEqual(ev120);
  });

  it('respects custom cancelRadius in aimVectorToShot', () => {
    const s = createGame({ seed: 19 });
    const c = s.cannons[0];
    const px = c.x + 21;
    const py = c.y - 11;
    expect(aimVectorToShot(c, px, py, 160, 18).cancelled).toBe(false);
    expect(aimVectorToShot(c, px, py, 160, 24).cancelled).toBe(true);
  });

  it('tracks roundReason for direct, blast, fall, and draw plus timedOut flag', () => {
    // 1. Direct hit KO
    {
      const s = createGame({ mode: 'pvp', seed: 71 });
      s.wind = 0;
      s.cannons[1].hp = 30;
      const sol = solveBallisticShot(s, 0, s.cannons[1].x, s.cannons[1].y - 11);
      setAim(s, sol.elevDeg, sol.power);
      const ev: LongShotEvent[] = [];
      fireShot(s, ev);
      advanceTurnUntilIdle(s, ev);

      expect(s.phase).toBe('round_over');
      expect(s.roundWinner).toBe(0);
      expect(s.roundReason).toBe('direct');
      expect(s.timedOut).toBe(false);
      const ro = ev.find((e) => e.type === 'round_over');
      expect(ro).toBeDefined();
      if (ro && ro.type === 'round_over') {
        expect(ro.reason).toBe('direct');
      }
      nextRound(s, ev);
      expect(s.roundReason).toBeNull();
    }

    // 2. Crater blast splash KO
    {
      const s = createGame({ mode: 'pvp', seed: 71 });
      s.wind = 0;
      s.cannons[1].hp = 5;
      const splashX = s.cannons[1].x - 34;
      const splashY = terrainAt(s, splashX);
      setAim(s, 70, 50);
      const m = muzzlePos(s.cannons[0]);
      const dx = splashX - m.x;
      const dy = splashY - m.y;
      const elev = 70;
      const rad = (elev * Math.PI) / 180;
      const cos = Math.cos(rad);
      const denom = 2 * cos * cos * (dx * Math.tan(rad) + dy);
      const vReq = Math.sqrt((GRAVITY * dx * dx) / denom);
      const pReq = ((vReq - MIN_SPEED) / (MAX_SPEED - MIN_SPEED)) * 100;
      setAim(s, elev, pReq);
      const ev: LongShotEvent[] = [];
      fireShot(s, ev);
      advanceTurnUntilIdle(s, ev);

      expect(s.phase).toBe('round_over');
      expect(s.roundWinner).toBe(0);
      expect(s.roundReason).toBe('blast');
      const ro = ev.find((e) => e.type === 'round_over');
      if (ro && ro.type === 'round_over') {
        expect(ro.reason).toBe('blast');
      }
    }

    // 3. Fall damage KO from cannon_slide
    {
      const s = createGame({ mode: 'pvp', seed: 25 });
      const target = s.cannons[1];
      target.hp = 4;
      carveCrater(s.terrain, target.x, target.y + 8, 36);
      carveCrater(s.terrain, target.x, target.y + 22, 36);
      setAim(s, 80, 20);
      const ev: LongShotEvent[] = [];
      fireShot(s, ev);
      advanceTurnUntilIdle(s, ev);

      expect(s.phase).toBe('round_over');
      expect(s.roundWinner).toBe(0);
      expect(s.roundReason).toBe('fall');
      const ro = ev.find((e) => e.type === 'round_over');
      if (ro && ro.type === 'round_over') {
        expect(ro.reason).toBe('fall');
      }
    }

    // 4. Double-KO draw via splash
    {
      const s = createGame({ mode: 'pvp', seed: 71 });
      s.wind = 0;
      s.cannons[0].hp = 5;
      s.cannons[1].hp = 10;
      s.cannons[1].x = s.cannons[0].x + 30;
      s.cannons[1].y = terrainAt(s, s.cannons[1].x);
      setAim(s, 86, MIN_POWER);
      const ev: LongShotEvent[] = [];
      fireShot(s, ev);
      advanceTurnUntilIdle(s, ev);

      expect(s.phase).toBe('round_over');
      expect(s.roundWinner).toBe(-1);
      expect(s.roundReason).toBe('draw');
      const ro = ev.find((e) => e.type === 'round_over');
      if (ro && ro.type === 'round_over') {
        expect(ro.reason).toBe('draw');
      }
    }

    // 5. Timeout flag set and reset on restartMatch
    {
      const s = createGame({ mode: 'pvp', seed: 60 });
      s.matchTime = MAX_MATCH_TIME - 0.05;
      const ev: LongShotEvent[] = [];
      step(s, 0.05, ev);
      step(s, 0.05, ev);
      expect(s.phase).toBe('match_over');
      expect(s.timedOut).toBe(true);

      restartMatch(s, { seed: 60 });
      expect(s.timedOut).toBe(false);
      expect(s.roundReason).toBeNull();
    }
  });

  it('completes 200 seeded random plays across modes, CPU levels, and all 4 ammo types cleanly', () => {
    const levels: readonly CpuLevel[] = ['easy', 'smart', 'good'];
    const ammos: readonly AmmoType[] = ['iron', 'triple', 'bouncer', 'earth'];
    const firedCounts: Record<AmmoType, number> = { iron: 0, triple: 0, bouncer: 0, earth: 0 };
    const ev: LongShotEvent[] = [];
    let timeoutCount = 0;

    for (let i = 0; i < 200; i++) {
      const seed = 5000 + i * 17;
      const mode = i % 4 === 0 ? 'pvp' : 'cpu';
      const cpuLevel = levels[i % levels.length];
      const s = createGame({ mode, cpuLevel, seed });
      const playRng = { rng: (seed * 2654435761) >>> 0 };

      // Pre-seed occasional special ammo so all 4 types fire frequently under random play
      if (i % 3 === 0) {
        s.cannons[0].stock.triple = 1;
        s.cannons[0].stock.bouncer = 1;
        s.cannons[0].stock.earth = 1;
      }

      let totalSteps = 0;
      let firingSteps = 0;
      let settlingSteps = 0;

      while (s.phase !== 'match_over' && totalSteps < 16000) {
        if (s.phase === 'aim' && (s.mode === 'pvp' || s.turn === 0)) {
          const shooter = s.cannons[s.turn];
          const chosenAmmo = ammos[Math.floor(botRand(playRng) * ammos.length)];
          if (chosenAmmo === 'iron' || shooter.stock[chosenAmmo] > 0) {
            selectAmmo(s, chosenAmmo);
          } else if (shooter.stock.triple > 0) {
            selectAmmo(s, 'triple');
          } else if (shooter.stock.bouncer > 0) {
            selectAmmo(s, 'bouncer');
          } else if (shooter.stock.earth > 0) {
            selectAmmo(s, 'earth');
          } else {
            selectAmmo(s, 'iron');
          }

          // Mix pure random valid shots with aimed jittered shots
          let elev = MIN_ELEV_DEG + botRand(playRng) * (MAX_ELEV_DEG - MIN_ELEV_DEG);
          let power = MIN_POWER + botRand(playRng) * (MAX_POWER - MIN_POWER);
          if (i % 5 !== 0 && botRand(playRng) < 0.55) {
            const target = s.cannons[1 - s.turn];
            const sol = solveBallisticShot(s, s.turn, target.x, target.y - 11);
            elev = sol.elevDeg + (botRand(playRng) * 2 - 1) * 14;
            power = sol.power + (botRand(playRng) * 2 - 1) * 18;
          }
          setAim(s, elev, power);
          fireShot(s, ev);
        }

        const prevPhase = s.phase;
        step(s, 0.05, ev);
        totalSteps++;

        if (s.phase === 'firing' && prevPhase === 'firing') {
          firingSteps++;
          expect(firingSteps).toBeLessThan(320);
        } else {
          firingSteps = 0;
        }

        if (s.phase === 'settling' && prevPhase === 'settling') {
          settlingSteps++;
          expect(settlingSteps).toBeLessThan(240);
        } else {
          settlingSteps = 0;
        }

        for (let ei = 0; ei < ev.length; ei++) {
          const item = ev[ei];
          if (item.type === 'fire') {
            firedCounts[item.ammo]++;
          }
        }
        ev.length = 0;

        // Fast finite check without allocating expect wrappers on every step
        if (
          !Number.isFinite(s.matchTime) ||
          !Number.isFinite(s.wind) ||
          !Number.isFinite(s.cannons[0].x) ||
          !Number.isFinite(s.cannons[0].y) ||
          !Number.isFinite(s.cannons[1].x) ||
          !Number.isFinite(s.cannons[1].y)
        ) {
          throw new Error(`Non-finite state in play ${i}`);
        }
      }

      expect(s.phase).toBe('match_over');
      expect(s.matchTime).toBeLessThanOrEqual(MAX_MATCH_TIME + 1e-6);
      assertFiniteState(s);
      if (s.timedOut) timeoutCount++;
    }

    expect(firedCounts.iron).toBeGreaterThan(0);
    expect(firedCounts.triple).toBeGreaterThan(0);
    expect(firedCounts.bouncer).toBeGreaterThan(0);
    expect(firedCounts.earth).toBeGreaterThan(0);
    expect(timeoutCount).toBeGreaterThanOrEqual(0);
  });
});

describe('first round against the computer', () => {
  it('leaves the player standing for eight shots, then lets the computer win the round', () => {
    const s = createGame({ mode: 'cpu', seed: 5 });
    s.cpuLevel = 'good';
    const ev: LongShotEvent[] = [];
    for (let turn = 0; turn < 60 && s.phase !== 'match_over' && s.round === 1; turn++) {
      if (s.phase === 'aim' && s.turn === 0) {
        setAim(s, 100, 30);
        fireShot(s, ev);
      }
      for (let i = 0; i < 2000 && !(s.phase === 'aim' && s.turn === 0) && (s.phase as string) !== 'match_over'; i++) {
        step(s, 0.05, ev);
        if (s.phase === 'round_over') break;
      }
      if (s.turnNumber <= 16) expect(s.cannons[0].hp).toBeGreaterThan(0);
      if (s.phase === 'round_over') break;
    }
    expect(s.turnNumber).toBeGreaterThan(16);
    expect(s.cannons[1].wins).toBe(1);
  });
});
