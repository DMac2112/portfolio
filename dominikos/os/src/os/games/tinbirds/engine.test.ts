// Tin Birds engine tests (vitest, headless — no DOM/canvas/React).
// Covers parallax math, touch drag-vs-tap, mobile hit-radius floor, tiers, static targets,
// weathervane Easter egg, reload cadence, spawn ramp, countdown ticks, and 40 whole rounds played by two bots.
import { describe, it, expect } from 'vitest';
import {
  WORLD_W, WORLD_H, VIEW_W, VIEW_H, CAM_MAX_X, CAM_START_X,
  PAN_SPEED, EDGE_PAN_ZONE, PARALLAX_FAR, PARALLAX_MID, PARALLAX_NEAR,
  FAR_SPAN_W, MID_SPAN_W, NEAR_SPAN_W, ROUND_DURATION, RAMP_TIME_SEC,
  MAX_AMMO, RELOAD_DURATION, DRAG_THRESHOLD_PX, MIN_HIT_CSS_PX, MAX_DT, setViewWidth,
  BIRD_SPECS, WINDMILL_X, WINDMILL_Y, WINDMILL_BLADE_R, WINDMILL_BLADE_PTS,
  WINDMILL_ANGULAR_SPEED, SCARECROW_X, SCARECROW_HAT_Y, SCARECROW_HAT_PTS,
  SIGN_X, SIGN_Y, SIGN_HIT_W, SIGN_HIT_H, SIGN_PTS,
  VANE_X, VANE_Y, VANE_TRIGGER_HITS, VANE_BONUS_PTS,
  ICON_BIRD_X, ICON_BIRD_Y, ICON_BIRD_PTS, POPUP_SPOTS,
  layerToScreenX, screenToLayerX, minLogicalHitRadius, shouldTouchReleaseShoot,
  edgePanVelocity, windmillBladePos, popupVisibility, accuracyPct,
  createGame, startRound, restartRound, panCamera, setCrosshair,
  startReload, shoot, step,
  type TinBirdsState, type TinBirdsEvent, type Bird,
} from './engine';

function assertFiniteState(s: TinBirdsState): void {
  expect(Number.isFinite(s.timeLeft)).toBe(true);
  expect(Number.isFinite(s.elapsed)).toBe(true);
  expect(Number.isFinite(s.animTime)).toBe(true);
  expect(Number.isFinite(s.score)).toBe(true);
  expect(Number.isFinite(s.best)).toBe(true);
  expect(Number.isFinite(s.camX)).toBe(true);
  expect(s.camX).toBeGreaterThanOrEqual(0);
  expect(s.camX).toBeLessThanOrEqual(CAM_MAX_X);
  expect(Number.isFinite(s.windmillAngle)).toBe(true);
  expect(Number.isFinite(s.hillsBlend)).toBe(true);
  for (const b of s.birds) {
    expect(Number.isFinite(b.x)).toBe(true);
    expect(Number.isFinite(b.y)).toBe(true);
    expect(Number.isFinite(b.vx)).toBe(true);
    expect(Number.isFinite(b.vy)).toBe(true);
  }
}

function makeTestBird(
  id: number,
  tier: Bird['tier'],
  x: number,
  y: number,
  dir: 1 | -1 = 1,
): Bird {
  return {
    id,
    tier,
    x,
    y,
    baseY: y,
    vx: BIRD_SPECS[tier].speed * dir,
    vy: 0,
    dir,
    bobAmp: 0,
    bobFreq: 0,
    bobPhase: 0,
    wingPhase: 0,
    keyAngle: 0,
    alive: true,
    hitT: 0,
    spinAngle: 0,
    spinVel: 0,
    popupSpot: 0,
    popupLife: 0,
    popupMaxLife: tier === 'popup' ? 3.2 : 0,
  };
}

/* ----------------------------- initial state ------------------------------ */

describe('initial state & lifecycle', () => {
  it('creates a valid ready state with 4 ambient birds and zero NaN', () => {
    const s = createGame(42);
    expect(s.phase).toBe('ready');
    expect(s.camX).toBe(CAM_START_X);
    expect(s.ammo).toBe(MAX_AMMO);
    expect(s.timeLeft).toBe(ROUND_DURATION);
    expect(s.birds.length).toBe(4);
    expect(s.birds.every((b) => b.alive)).toBe(true);
    expect(FAR_SPAN_W).toBeCloseTo(1608, 6);
    expect(MID_SPAN_W).toBeCloseTo(1996.8, 6);
    expect(NEAR_SPAN_W).toBe(WORLD_W);
    assertFiniteState(s);
  });

  it('startRound transitions ready -> play, emits start, and ignores repeat calls', () => {
    const s = createGame(77);
    const ev: TinBirdsEvent[] = [];
    startRound(s, ev);
    expect(s.phase).toBe('play');
    expect(s.birds.length).toBeGreaterThanOrEqual(4);
    expect(ev).toEqual([{ type: 'start' }]);

    startRound(s, ev);
    expect(ev.length).toBe(1);
  });

  it('restartRound enters play immediately, preserves best, and resets props/score', () => {
    const s = createGame(101);
    const ev: TinBirdsEvent[] = [];
    startRound(s, ev);
    s.birds = [makeTestBird(99, 'far', screenToLayerX(400, s.camX, PARALLAX_FAR), 100)];
    expect(shoot(s, 400, 100, ev)).toBe(true);
    expect(s.score).toBe(25);
    expect(s.best).toBe(25);

    const ev2: TinBirdsEvent[] = [];
    restartRound(s, ev2);
    expect(s.phase).toBe('play');
    expect(s.score).toBe(0);
    expect(s.best).toBe(25);
    expect(s.ammo).toBe(MAX_AMMO);
    expect(s.timeLeft).toBe(ROUND_DURATION);
    expect(s.shotsFired).toBe(0);
    expect(s.windmillBlades.every((b) => b.intact)).toBe(true);
    expect(ev2).toEqual([{ type: 'start' }]);
  });
});

/* ------------------------------ determinism ------------------------------- */

describe('determinism', () => {
  it('identical seed + input sequence yields byte-identical state and events', () => {
    const run = (): { s: TinBirdsState; ev: TinBirdsEvent[] } => {
      const s = createGame(2026);
      const ev: TinBirdsEvent[] = [];
      startRound(s, ev);
      for (let i = 0; i < 300; i++) {
        const pan = i < 120 ? 1 : i < 240 ? -1 : 0;
        step(s, 1 / 60, ev, pan);
        if (i % 25 === 0) shoot(s, 320 + (i % 200), 160 + (i % 90), ev);
        if (s.ammo === 0) startReload(s, ev);
      }
      return { s, ev };
    };
    const a = run();
    const b = run();
    expect(JSON.stringify(a.s)).toBe(JSON.stringify(b.s));
    expect(a.ev).toEqual(b.ev);
  });

  it('different seeds produce different bird spawns', () => {
    const s1 = createGame(111);
    const s2 = createGame(222);
    startRound(s1, []);
    startRound(s2, []);
    for (let i = 0; i < 240; i++) {
      step(s1, 0.05, []);
      step(s2, 0.05, []);
    }
    const sig1 = s1.birds.map((b) => `${b.tier}:${b.x.toFixed(2)}:${b.y.toFixed(2)}`);
    const sig2 = s2.birds.map((b) => `${b.tier}:${b.x.toFixed(2)}:${b.y.toFixed(2)}`);
    expect(sig1).not.toEqual(sig2);
  });

  it('unseeded games draw from Math.random', () => {
    const orig = Math.random;
    let calls = 0;
    Math.random = () => { calls++; return 0.5; };
    try {
      const s = createGame();
      expect(s.seeded).toBe(false);
      expect(calls).toBeGreaterThan(0);
    } finally {
      Math.random = orig;
    }
  });
});

/* -------------------------- parallax & camera math ------------------------ */

describe('parallax & camera math', () => {
  it('round-trips layerToScreenX and screenToLayerX across all 3 layers', () => {
    const layers = [PARALLAX_FAR, PARALLAX_MID, PARALLAX_NEAR];
    const cams = [0, 250, CAM_START_X, 1100, CAM_MAX_X];
    for (const p of layers) {
      for (const camX of cams) {
        for (const sx of [0, 123.5, 480, VIEW_W]) {
          const wx = screenToLayerX(sx, camX, p);
          expect(layerToScreenX(wx, camX, p)).toBeCloseTo(sx, 8);
        }
      }
    }
  });

  it('panCamera clamps cleanly to [0, CAM_MAX_X]', () => {
    const s = createGame(1);
    panCamera(s, -5000);
    expect(s.camX).toBe(0);
    panCamera(s, 5000);
    expect(s.camX).toBe(CAM_MAX_X);
    panCamera(s, Number.NaN);
    expect(s.camX).toBe(CAM_MAX_X);
  });

  it('setCrosshair clamps to [0, VIEW_W] x [0, VIEW_H]', () => {
    const s = createGame(1);
    setCrosshair(s, -50, 999);
    expect(s.crosshairX).toBe(0);
    expect(s.crosshairY).toBe(VIEW_H);
    setCrosshair(s, 1400, -10);
    expect(s.crosshairX).toBe(VIEW_W);
    expect(s.crosshairY).toBe(0);
  });

  it('edgePanVelocity is 0 in center and ramps smoothly to +/-PAN_SPEED in outer 14%', () => {
    expect(edgePanVelocity(0.5)).toBe(0);
    expect(edgePanVelocity(EDGE_PAN_ZONE)).toBeCloseTo(0, 8);
    expect(edgePanVelocity(1 - EDGE_PAN_ZONE)).toBeCloseTo(0, 8);
    expect(edgePanVelocity(0)).toBeCloseTo(-PAN_SPEED, 8);
    expect(edgePanVelocity(1)).toBeCloseTo(PAN_SPEED, 8);
    expect(edgePanVelocity(EDGE_PAN_ZONE * 0.5)).toBeCloseTo(-PAN_SPEED * 0.5, 6);
    expect(edgePanVelocity(1 - EDGE_PAN_ZONE * 0.5)).toBeCloseTo(PAN_SPEED * 0.5, 6);
  });

  it('step pans camera at PAN_SPEED when panDir is non-zero', () => {
    const s = createGame(5);
    startRound(s, []);
    const startCam = s.camX;
    step(s, 0.05, [], 1);
    expect(s.camX).toBeCloseTo(startCam + PAN_SPEED * 0.05, 6);
  });
});

/* ------------------------- touch & mobile hitboxes ------------------------ */

describe('touch drag-vs-tap & minimum CSS hit radius', () => {
  it('shouldTouchReleaseShoot enforces DRAG_THRESHOLD_PX (10px)', () => {
    expect(shouldTouchReleaseShoot(0)).toBe(true);
    expect(shouldTouchReleaseShoot(5)).toBe(true);
    expect(shouldTouchReleaseShoot(DRAG_THRESHOLD_PX)).toBe(true);
    expect(shouldTouchReleaseShoot(10.1)).toBe(false);
    expect(shouldTouchReleaseShoot(15)).toBe(false);
    expect(shouldTouchReleaseShoot(80)).toBe(false);
  });

  it('minLogicalHitRadius guarantees >= 22 CSS px on desktop and portrait phone', () => {
    expect(minLogicalHitRadius(26, 1)).toBe(26);
    expect(minLogicalHitRadius(12, 1)).toBe(MIN_HIT_CSS_PX);
    const phoneScale = 0.38;
    const logicalR = minLogicalHitRadius(26, phoneScale);
    expect(logicalR * phoneScale).toBeGreaterThanOrEqual(MIN_HIT_CSS_PX - 1e-9);
    expect(logicalR).toBeCloseTo(MIN_HIT_CSS_PX / phoneScale, 6);
  });

  it('shoot applies mobile hit radius floor so portrait phone hits within 22 CSS px', () => {
    const s = createGame(10);
    startRound(s, []);
    const birdScreenX = 480;
    const birdY = 120;
    s.birds = [makeTestBird(1, 'far', screenToLayerX(birdScreenX, s.camX, PARALLAX_FAR), birdY)];

    // 50 logical px offset misses on desktop (hitR = 26)
    const evDesktop: TinBirdsEvent[] = [];
    shoot(s, birdScreenX + 50, birdY, evDesktop, 1);
    expect(evDesktop.some((e) => e.type === 'miss')).toBe(true);

    // Same 50 logical px offset hits on 0.38-scale phone (50 * 0.38 = 19 CSS px <= 22 CSS px)
    const evPhone: TinBirdsEvent[] = [];
    shoot(s, birdScreenX + 50, birdY, evPhone, 0.38);
    expect(evPhone.some((e) => e.type === 'hit_bird')).toBe(true);
  });
});

/* ----------------------- birds, tiers, popup, dove ------------------------ */

describe('bird tiers, scoring, depth order, pop-up & dove', () => {
  it('verifies speeds & scores for far, mid, and near tiers', () => {
    expect(BIRD_SPECS.far.speed).toBe(180);
    expect(BIRD_SPECS.mid.speed).toBe(130);
    expect(BIRD_SPECS.near.speed).toBe(90);

    const s = createGame(20);
    startRound(s, []);
    const ev: TinBirdsEvent[] = [];

    const farB = makeTestBird(1, 'far', screenToLayerX(200, s.camX, PARALLAX_FAR), 100);
    const midB = makeTestBird(2, 'mid', screenToLayerX(400, s.camX, PARALLAX_MID), 200);
    const nearB = makeTestBird(3, 'near', screenToLayerX(600, s.camX, PARALLAX_NEAR), 300);
    s.birds = [farB, midB, nearB];

    shoot(s, 200, 100, ev);
    expect(s.score).toBe(25);
    shoot(s, 400, 200, ev);
    expect(s.score).toBe(35);
    shoot(s, 600, 300, ev);
    expect(s.score).toBe(40);
    expect(s.birdsHit).toBe(3);
    expect(s.streak).toBe(3);
  });

  it('popup bird cannot be hit while hidden, awards +15 when visible, and ducks away', () => {
    const s = createGame(30);
    startRound(s, []);
    const spot = POPUP_SPOTS[1];
    s.camX = spot.x - VIEW_W / 2;
    const pop = makeTestBird(1, 'popup', spot.x, 365);
    pop.baseY = 365;
    pop.y = spot.baseY;
    pop.popupSpot = 1;
    pop.popupLife = 0.05; // visibility < 0.25
    pop.popupMaxLife = 3.0;
    s.birds = [pop];

    expect(popupVisibility(pop)).toBeLessThanOrEqual(0.25);
    const sx = layerToScreenX(spot.x, s.camX, PARALLAX_NEAR);
    const ev1: TinBirdsEvent[] = [];
    shoot(s, sx, pop.y, ev1);
    expect(pop.alive).toBe(true);
    expect(s.score).toBe(0);

    // Advance into full hold phase
    for (let i = 0; i < 20; i++) step(s, 0.05, []);
    expect(popupVisibility(pop)).toBeGreaterThan(0.9);
    const ev2: TinBirdsEvent[] = [];
    shoot(s, sx, pop.y, ev2);
    expect(pop.alive).toBe(false);
    expect(s.score).toBe(15);
    expect(ev2.some((e) => e.type === 'hit_bird' && e.tier === 'popup' && e.points === 15)).toBe(true);

    // Unshot popup ducks and despawns cleanly after popupMaxLife
    const pop2 = makeTestBird(2, 'popup', spot.x, 365);
    pop2.popupSpot = 1;
    pop2.popupMaxLife = 1.5;
    s.birds = [pop2];
    for (let i = 0; i < 35; i++) step(s, 0.05, []);
    expect(s.birds.some((b) => b.id === 2)).toBe(false);
  });

  it('hits frontmost layer first when near and far birds overlap on screen', () => {
    const s = createGame(40);
    startRound(s, []);
    const sx = 500;
    const sy = 150;
    const nearB = makeTestBird(1, 'near', screenToLayerX(sx, s.camX, PARALLAX_NEAR), sy);
    const farB = makeTestBird(2, 'far', screenToLayerX(sx, s.camX, PARALLAX_FAR), sy);
    s.birds = [farB, nearB];

    const ev: TinBirdsEvent[] = [];
    shoot(s, sx, sy, ev);
    expect(nearB.alive).toBe(false);
    expect(farB.alive).toBe(true);
    expect(s.score).toBe(5);
  });

  it('shot bird tumbles under gravity and despawns below WORLD_H + 80', () => {
    const s = createGame(41);
    startRound(s, []);
    const b = makeTestBird(1, 'mid', screenToLayerX(300, s.camX, PARALLAX_MID), 200);
    s.birds = [b];
    shoot(s, 300, 200, []);
    expect(b.alive).toBe(false);
    expect(b.vy).toBe(-120);

    for (let i = 0; i < 60; i++) step(s, 0.05, []);
    expect(s.birds.some((item) => item.id === 1)).toBe(false);
    expect(WORLD_H).toBe(540);
  });

  it('paper dove deducts 25 points, resets streak, and emits hit_dove', () => {
    const s = createGame(42);
    startRound(s, []);
    const farB = makeTestBird(1, 'far', screenToLayerX(250, s.camX, PARALLAX_FAR), 100);
    const dove = makeTestBird(2, 'dove', screenToLayerX(450, s.camX, PARALLAX_MID), 180);
    s.birds = [farB, dove];

    const ev: TinBirdsEvent[] = [];
    shoot(s, 250, 100, ev);
    expect(s.streak).toBe(1);
    expect(s.score).toBe(25);

    shoot(s, 450, 180, ev);
    expect(s.score).toBe(0);
    expect(s.streak).toBe(0);
    expect(s.dovesHit).toBe(1);
    expect(ev).toContainEqual({ type: 'hit_dove', points: -25, sx: 450, sy: 180 });
  });
});

/* ----------------------- magazine & reload contract ----------------------- */

describe('magazine, dry-fire & reload', () => {
  it('empties after 8 shots; 9th shot emits dry_fire without incrementing shotsFired', () => {
    const s = createGame(50);
    startRound(s, []);
    s.birds = [];
    const ev: TinBirdsEvent[] = [];
    for (let i = 0; i < MAX_AMMO; i++) {
      expect(shoot(s, 100, 100, ev)).toBe(true);
    }
    expect(s.ammo).toBe(0);
    expect(s.shotsFired).toBe(MAX_AMMO);

    expect(shoot(s, 100, 100, ev)).toBe(false);
    expect(s.shotsFired).toBe(MAX_AMMO);
    expect(ev[ev.length - 1]).toEqual({ type: 'dry_fire', sx: 100, sy: 100 });
  });

  it('startReload rejects when full, already reloading, or not playing', () => {
    const s = createGame(51);
    expect(startReload(s, [])).toBe(false); // ready phase
    startRound(s, []);
    expect(startReload(s, [])).toBe(false); // full ammo
    s.birds = [];
    shoot(s, 50, 50, []);
    expect(startReload(s, [])).toBe(true);
    expect(startReload(s, [])).toBe(false); // already reloading
  });

  it('blocks shots for 1.0s, emits 3 reload_click events + reload_done, and restores 8 ammo', () => {
    expect(RELOAD_DURATION).toBe(1.0);
    const s = createGame(52);
    startRound(s, []);
    s.birds = [];
    const ev: TinBirdsEvent[] = [];
    shoot(s, 50, 50, ev);
    shoot(s, 50, 50, ev);
    expect(s.ammo).toBe(6);

    expect(startReload(s, ev)).toBe(true);
    expect(s.reloading).toBe(true);
    expect(shoot(s, 50, 50, ev)).toBe(false);

    // Step 0.95s: still reloading, shots still blocked
    for (let i = 0; i < 19; i++) step(s, 0.05, ev);
    expect(s.reloading).toBe(true);
    expect(shoot(s, 50, 50, ev)).toBe(false);

    // Step final 0.05s -> 1.0s total
    step(s, 0.05, ev);
    expect(s.reloading).toBe(false);
    expect(s.ammo).toBe(MAX_AMMO);

    const clicks = ev.filter((e) => e.type === 'reload_click');
    expect(clicks).toEqual([
      { type: 'reload_click', step: 1 },
      { type: 'reload_click', step: 2 },
      { type: 'reload_click', step: 3 },
    ]);
    expect(ev.some((e) => e.type === 'reload_done')).toBe(true);
  });

  it('accuracyPct computes rounded percentage and handles 0 shots', () => {
    const s = createGame(53);
    expect(accuracyPct(s)).toBe(0);
    s.shotsFired = 3;
    s.shotsHit = 2;
    expect(accuracyPct(s)).toBe(67);
  });
});

/* ----------------------- static targets & easter egg ---------------------- */

describe('static targets & weathervane Easter egg', () => {
  it('windmill rotates at 0.95 rad/s and all 4 blades award 4 * 5 = 20 pts', () => {
    const s = createGame(60);
    startRound(s, []);
    s.birds = [];
    const b0 = windmillBladePos(s, 0);
    expect(b0.wx).toBeCloseTo(WINDMILL_X + WINDMILL_BLADE_R, 6);
    expect(b0.wy).toBeCloseTo(WINDMILL_Y, 6);
    step(s, 0.05, []);
    expect(s.windmillAngle).toBeCloseTo(WINDMILL_ANGULAR_SPEED * 0.05, 6);

    s.camX = 0; // windmill at wx=410 is centered on screen
    const ev: TinBirdsEvent[] = [];
    for (let i = 0; i < 4; i++) {
      const pos = windmillBladePos(s, i);
      const sx = layerToScreenX(pos.wx, s.camX, PARALLAX_FAR);
      expect(shoot(s, sx, pos.wy, ev)).toBe(true);
    }
    expect(s.score).toBe(4 * WINDMILL_BLADE_PTS);
    expect(s.windmillBlades.every((b) => !b.intact)).toBe(true);

    // Next shot at former blade position misses
    const pos0 = windmillBladePos(s, 0);
    const sx0 = layerToScreenX(pos0.wx, s.camX, PARALLAX_FAR);
    const evMiss: TinBirdsEvent[] = [];
    shoot(s, sx0, pos0.wy, evMiss);
    expect(evMiss.some((e) => e.type === 'miss')).toBe(true);
  });

  it('scarecrow hat awards +15 once and flies off', () => {
    const s = createGame(61);
    startRound(s, []);
    s.birds = [];
    s.camX = SCARECROW_X / PARALLAX_MID - VIEW_W / 2;
    const sx = layerToScreenX(SCARECROW_X, s.camX, PARALLAX_MID);
    const ev: TinBirdsEvent[] = [];
    shoot(s, sx, SCARECROW_HAT_Y, ev);
    expect(s.score).toBe(SCARECROW_HAT_PTS);
    expect(s.scarecrow.hatIntact).toBe(false);

    shoot(s, sx, SCARECROW_HAT_Y, ev);
    expect(s.score).toBe(SCARECROW_HAT_PTS);
    expect(ev[ev.length - 1].type).toBe('miss');
  });

  it('hanging sign awards +10 once and swings on every hit', () => {
    const s = createGame(62);
    startRound(s, []);
    s.birds = [];
    s.camX = CAM_MAX_X;
    const sx = layerToScreenX(SIGN_X, s.camX, PARALLAX_MID);
    expect(sx).toBeGreaterThan(0);
    expect(sx).toBeLessThan(VIEW_W);

    const ev: TinBirdsEvent[] = [];
    shoot(s, sx + SIGN_HIT_W * 0.25, SIGN_Y, ev);
    expect(s.score).toBe(SIGN_PTS);
    expect(s.sign.scored).toBe(true);
    expect(s.sign.angVel).not.toBe(0);

    // Edge outside sign misses
    shoot(s, sx, SIGN_Y + SIGN_HIT_H, ev);
    expect(ev[ev.length - 1].type).toBe('miss');

    // Second hit on sign scores 0 more points but imparts fresh swing
    const prevVel = s.sign.angVel;
    shoot(s, sx, SIGN_Y, ev);
    expect(s.score).toBe(SIGN_PTS);
    expect(s.sign.angVel).not.toBe(prevVel);
    expect(ev[ev.length - 1]).toMatchObject({ type: 'hit_static', target: 'sign', points: 0 });
  });

  it('weathervane triggers hills Easter egg on 3rd hit and awards +25', () => {
    const s = createGame(63);
    startRound(s, []);
    s.birds = [];
    s.camX = CAM_MAX_X;
    const sx = layerToScreenX(VANE_X, s.camX, PARALLAX_FAR);
    const ev: TinBirdsEvent[] = [];

    shoot(s, sx, VANE_Y, ev);
    shoot(s, sx, VANE_Y, ev);
    expect(s.vane.hits).toBe(2);
    expect(s.hillsEasterEgg).toBe(false);
    expect(s.iconBird.active).toBe(false);
    expect(s.score).toBe(0);

    shoot(s, sx, VANE_Y, ev);
    expect(s.vane.hits).toBe(VANE_TRIGGER_HITS);
    expect(s.vane.triggered).toBe(true);
    expect(s.hillsEasterEgg).toBe(true);
    expect(s.iconBird.active).toBe(true);
    expect(s.score).toBe(VANE_BONUS_PTS);
    expect(ev.some((e) => e.type === 'easter_egg')).toBe(true);

    // 4th hit still clangs/spins without re-awarding
    shoot(s, sx, VANE_Y, ev);
    expect(s.score).toBe(VANE_BONUS_PTS);
  });

  it('hillsBlend eases smoothly toward 1 after hillsEasterEgg triggers', () => {
    const s = createGame(64);
    startRound(s, []);
    s.birds = [];
    s.camX = CAM_MAX_X;
    const sx = layerToScreenX(VANE_X, s.camX, PARALLAX_FAR);
    for (let i = 0; i < 3; i++) shoot(s, sx, VANE_Y, []);
    expect(s.hillsBlend).toBe(0);
    for (let i = 0; i < 20; i++) step(s, 0.05, []);
    expect(s.hillsBlend).toBeGreaterThan(0.9);
    expect(s.hillsBlend).toBeLessThanOrEqual(1);
  });

  it('perched hills icon bird awards +50 once after Easter egg activates it', () => {
    const s = createGame(65);
    startRound(s, []);
    s.birds = [];
    s.camX = CAM_START_X;
    const iconSx = layerToScreenX(ICON_BIRD_X, s.camX, PARALLAX_FAR);
    const evMiss: TinBirdsEvent[] = [];
    shoot(s, iconSx, ICON_BIRD_Y, evMiss);
    expect(evMiss.map((e) => e.type)).toEqual(['shoot', 'miss']);

    // Trigger vane
    const vaneSx = layerToScreenX(VANE_X, s.camX, PARALLAX_FAR);
    for (let i = 0; i < 3; i++) shoot(s, vaneSx, VANE_Y, []);

    const evHit: TinBirdsEvent[] = [];
    shoot(s, iconSx, ICON_BIRD_Y, evHit);
    expect(s.score).toBe(VANE_BONUS_PTS + ICON_BIRD_PTS);
    expect(s.iconBird.hit).toBe(true);
    expect(evHit).toContainEqual({
      type: 'hit_static',
      target: 'icon_bird',
      points: ICON_BIRD_PTS,
      sx: iconSx,
      sy: ICON_BIRD_Y,
    });

    // Cannot score iconBird twice
    shoot(s, iconSx, ICON_BIRD_Y, evHit);
    expect(s.score).toBe(VANE_BONUS_PTS + ICON_BIRD_PTS);
  });
});

/* --------------------- ramp, ticks, pause, clamp, miss -------------------- */

describe('spawn ramp, countdown ticks, pause & safety clamps', () => {
  it('spawns strictly more birds in second half (45..90s) than first half (0..45s)', () => {
    const halfSteps = Math.round(RAMP_TIME_SEC / 0.05);
    for (const seed of [1, 42, 777, 9999]) {
      const s = createGame(seed);
      startRound(s, []);
      const startId = s.nextBirdId;
      let maxBirds = 0;

      // First 45s (900 * 0.05)
      for (let i = 0; i < halfSteps; i++) {
        step(s, 0.05, []);
        maxBirds = Math.max(maxBirds, s.birds.length);
      }
      const midId = s.nextBirdId;
      const firstHalfSpawns = midId - startId;

      // Second 45s
      for (let i = 0; i < halfSteps; i++) {
        step(s, 0.05, []);
        maxBirds = Math.max(maxBirds, s.birds.length);
      }
      const secondHalfSpawns = s.nextBirdId - midId;

      expect(s.elapsed).toBeCloseTo(ROUND_DURATION, 5);
      expect(secondHalfSpawns).toBeGreaterThan(firstHalfSpawns);
      expect(maxBirds).toBeLessThanOrEqual(12);
    }
  });

  it('emits tick once per second for 10..1 and emits game_over once at timeLeft=0', () => {
    const s = createGame(70);
    startRound(s, []);
    const ev: TinBirdsEvent[] = [];
    for (let i = 0; i < 2000; i++) {
      step(s, 0.05, ev);
    }
    const ticks = ev.filter((e): e is Extract<TinBirdsEvent, { type: 'tick' }> => e.type === 'tick');
    expect(ticks.map((t) => t.secondsLeft)).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);

    const overs = ev.filter((e) => e.type === 'game_over');
    expect(overs.length).toBe(1);
    expect(s.phase).toBe('over');
    expect(s.timeLeft).toBe(0);
  });

  it('ready and over phases never modify score or timeLeft', () => {
    const s = createGame(71);
    for (let i = 0; i < 100; i++) step(s, 0.05, []);
    expect(s.phase).toBe('ready');
    expect(s.timeLeft).toBe(ROUND_DURATION);
    expect(s.score).toBe(0);
    expect(s.animTime).toBeCloseTo(5.0, 6);

    startRound(s, []);
    s.timeLeft = 0.05;
    step(s, 0.05, []);
    expect(s.phase).toBe('over');
    const scoreAtEnd = s.score;
    for (let i = 0; i < 40; i++) step(s, 0.05, []);
    expect(s.score).toBe(scoreAtEnd);
    expect(s.timeLeft).toBe(0);
  });

  it('clamps huge dt spikes to MAX_DT and freezes timer when not stepped', () => {
    const s = createGame(72);
    startRound(s, []);
    step(s, 10.0, []);
    expect(s.elapsed).toBeCloseTo(MAX_DT, 8);
    expect(s.timeLeft).toBeCloseTo(ROUND_DURATION - MAX_DT, 8);
  });

  it('miss resets streak while preserving bestStreak', () => {
    const s = createGame(73);
    startRound(s, []);
    s.birds = [
      makeTestBird(1, 'far', screenToLayerX(200, s.camX, PARALLAX_FAR), 100),
      makeTestBird(2, 'far', screenToLayerX(350, s.camX, PARALLAX_FAR), 100),
    ];
    shoot(s, 200, 100, []);
    shoot(s, 350, 100, []);
    expect(s.streak).toBe(2);
    expect(s.bestStreak).toBe(2);

    shoot(s, 50, 50, []);
    expect(s.streak).toBe(0);
    expect(s.bestStreak).toBe(2);
  });
});

/* ---------------- whole rounds, beginner and skilled bot -------------- */

function makeBotRng(seed: number): () => number {
  let rng = seed >>> 0;
  return () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return rng / 4294967296;
  };
}

function runBeginnerBotRound(roundSeed: number): { state: TinBirdsState; endedEarly: boolean } {
  const s = createGame(roundSeed);
  const ev: TinBirdsEvent[] = [];
  const botRand = makeBotRng(roundSeed ^ 0x51a7);
  startRound(s, ev);

  let actionCooldown = 0.6;
  let panDir = 1;
  let panSwitchTimer = 6.0;
  let endedEarly = false;

  for (let tick = 0; tick < 1800; tick++) {
    const dt = 0.05;
    // Slow aimless panning mostly near center
    panSwitchTimer -= dt;
    if (panSwitchTimer <= 0) {
      panDir = -panDir;
      panSwitchTimer = 5.0 + botRand() * 4.0;
    }
    const slowPan = (s.camX < 320 && panDir < 0) || (s.camX > 1120 && panDir > 0) ? -panDir * 0.4 : panDir * 0.4;

    step(s, dt, ev, slowPan);
    assertFiniteState(s);

    if (s.phase === 'over' && tick < 1799) {
      endedEarly = true;
      break;
    }

    actionCooldown -= dt;
    if (actionCooldown <= 0 && s.phase === 'play') {
      if (s.reloading) {
        actionCooldown = 0.15;
        continue;
      }
      // Beginner only reloads after hearing dry fire on empty
      if (s.ammo <= 0) {
        shoot(s, s.crosshairX, s.crosshairY, ev);
        startReload(s, ev);
        actionCooldown = 0.35;
        continue;
      }

      // Look for visible near, mid, or occasional dove targets
      let chosen: Bird | null = null;
      const allowDoveMistake = botRand() < 0.08;
      for (const b of s.birds) {
        if (!b.alive) continue;
        if (b.tier !== 'near' && b.tier !== 'mid' && !(allowDoveMistake && b.tier === 'dove')) continue;
        const sx = layerToScreenX(b.x, s.camX, BIRD_SPECS[b.tier].parallax);
        if (sx >= 50 && sx <= VIEW_W - 50) {
          chosen = b;
          if (allowDoveMistake && b.tier === 'dove') break;
        }
      }

      if (chosen) {
        const sx = layerToScreenX(chosen.x, s.camX, BIRD_SPECS[chosen.tier].parallax);
        // Mediocre aim: ~50% hit rate via jitter offset
        const missJitter = botRand() < 0.50 ? (botRand() < 0.5 ? -48 : 48) : (botRand() - 0.5) * 18;
        const aimX = Math.max(10, Math.min(VIEW_W - 10, sx + missJitter));
        const aimY = Math.max(10, Math.min(VIEW_H - 10, chosen.y + (botRand() - 0.5) * 16));
        setCrosshair(s, aimX, aimY);
        shoot(s, aimX, aimY, ev);
        actionCooldown = 0.90 + botRand() * 0.25;
      } else {
        actionCooldown = 0.25;
      }
    }
  }

  return { state: s, endedEarly };
}

function runSkilledBotRound(roundSeed: number): { state: TinBirdsState; endedEarly: boolean } {
  const s = createGame(roundSeed);
  const ev: TinBirdsEvent[] = [];
  const botRand = makeBotRng(roundSeed ^ 0x9e37);
  startRound(s, ev);

  let shotCooldown = 0.2;
  let endedEarly = false;

  for (let tick = 0; tick < 1800; tick++) {
    const dt = 0.05;

    // Pick best target across world and compute smart pan direction
    let bestTarget: { sx: number; sy: number; priority: number; worldGoalCam: number } | null = null;

    const consider = (sx: number, sy: number, priority: number, goalCamX: number): void => {
      if (!bestTarget || priority > bestTarget.priority) {
        bestTarget = { sx, sy, priority, worldGoalCam: goalCamX };
      }
    };

    // 1. Perched icon bird (+50)
    if (s.iconBird.active && !s.iconBird.hit) {
      const sx = layerToScreenX(ICON_BIRD_X, s.camX, PARALLAX_FAR);
      consider(sx, ICON_BIRD_Y, 120, ICON_BIRD_X - VIEW_W * 0.5);
    }

    // 2. Weathervane until Easter egg triggered (3 hits -> +25 + unlocks iconBird +50)
    if (!s.vane.triggered) {
      const sx = layerToScreenX(VANE_X, s.camX, PARALLAX_FAR);
      consider(sx, VANE_Y, 105, Math.min(CAM_MAX_X, VANE_X - VIEW_W * 0.5));
    }

    // 3. Far birds (+25)
    for (const b of s.birds) {
      if (!b.alive) continue;
      if (b.tier === 'far') {
        const sx = layerToScreenX(b.x, s.camX, PARALLAX_FAR);
        const onScreen = sx >= 55 && sx <= VIEW_W - 55;
        consider(sx, b.y, onScreen ? 95 : 55, b.x - VIEW_W * 0.5);
      } else if (b.tier === 'popup' && popupVisibility(b) > 0.35) {
        const sx = layerToScreenX(b.x, s.camX, PARALLAX_NEAR);
        const onScreen = sx >= 55 && sx <= VIEW_W - 55;
        consider(sx, b.y, onScreen ? 82 : 45, b.x - VIEW_W * 0.5);
      } else if (b.tier === 'mid') {
        const sx = layerToScreenX(b.x, s.camX, PARALLAX_MID);
        if (sx >= 55 && sx <= VIEW_W - 55) consider(sx, b.y, 65, s.camX);
      } else if (b.tier === 'near') {
        const sx = layerToScreenX(b.x, s.camX, PARALLAX_NEAR);
        if (sx >= 55 && sx <= VIEW_W - 55) consider(sx, b.y, 40, s.camX);
      }
    }

    // 4. Static targets when unscored
    if (s.scarecrow.hatIntact) {
      const sx = layerToScreenX(SCARECROW_X, s.camX, PARALLAX_MID);
      consider(sx, SCARECROW_HAT_Y, sx >= 60 && sx <= VIEW_W - 60 ? 85 : 50, SCARECROW_X - VIEW_W * 0.5);
    }
    if (!s.sign.scored) {
      const sx = layerToScreenX(SIGN_X, s.camX, PARALLAX_MID);
      consider(sx, SIGN_Y, sx >= 60 && sx <= VIEW_W - 60 ? 78 : 48, CAM_MAX_X);
    }
    for (let i = 0; i < s.windmillBlades.length; i++) {
      if (!s.windmillBlades[i].intact) continue;
      const pos = windmillBladePos(s, i);
      const sx = layerToScreenX(pos.wx, s.camX, PARALLAX_FAR);
      consider(sx, pos.wy, sx >= 60 && sx <= VIEW_W - 60 ? 72 : 38, 0);
      break;
    }

    let panDir = 0;
    if (bestTarget !== null) {
      const target = bestTarget as { sx: number; sy: number; priority: number; worldGoalCam: number };
      if (target.sx < 70) panDir = -1;
      else if (target.sx > VIEW_W - 70) panDir = 1;
      else if (Math.abs(target.worldGoalCam - s.camX) > 40 && (target.sx < 140 || target.sx > VIEW_W - 140)) {
        panDir = target.worldGoalCam > s.camX ? 1 : -1;
      }
    }

    step(s, dt, ev, panDir);
    assertFiniteState(s);

    if (s.phase === 'over' && tick < 1799) {
      endedEarly = true;
      break;
    }

    shotCooldown -= dt;
    if (shotCooldown <= 0 && s.phase === 'play' && !s.reloading) {
      if (s.ammo <= 0) {
        startReload(s, ev);
        shotCooldown = 0.1;
        continue;
      }

      // Re-evaluate visible target after step, avoiding any dove occlusion
      let aim: { sx: number; sy: number; priority: number } | null = null;
      const isDoveNear = (sx: number, sy: number): boolean => {
        for (const d of s.birds) {
          if (!d.alive || d.tier !== 'dove') continue;
          const dsx = layerToScreenX(d.x, s.camX, PARALLAX_MID);
          const dx = sx - dsx;
          const dy = sy - d.y;
          if (dx * dx + dy * dy <= 38 * 38) return true;
        }
        return false;
      };
      const pickVisible = (sx: number, sy: number, priority: number): void => {
        if (sx < 24 || sx > VIEW_W - 24) return;
        if (isDoveNear(sx, sy)) return;
        if (!aim || priority > aim.priority) aim = { sx, sy, priority };
      };

      if (s.iconBird.active && !s.iconBird.hit) {
        pickVisible(layerToScreenX(ICON_BIRD_X, s.camX, PARALLAX_FAR), ICON_BIRD_Y, 120);
      }
      if (!s.vane.triggered) {
        pickVisible(layerToScreenX(VANE_X, s.camX, PARALLAX_FAR), VANE_Y, 105);
      }
      for (const b of s.birds) {
        if (!b.alive || b.tier === 'dove') continue;
        if (b.tier === 'popup' && popupVisibility(b) <= 0.35) continue;
        const spec = BIRD_SPECS[b.tier];
        const sx = layerToScreenX(b.x, s.camX, spec.parallax);
        const prio = b.tier === 'far' ? 95 : b.tier === 'popup' ? 82 : b.tier === 'mid' ? 65 : 40;
        pickVisible(sx, b.y, prio);
      }
      if (s.scarecrow.hatIntact) {
        pickVisible(layerToScreenX(SCARECROW_X, s.camX, PARALLAX_MID), SCARECROW_HAT_Y, 85);
      }
      if (!s.sign.scored) {
        pickVisible(layerToScreenX(SIGN_X, s.camX, PARALLAX_MID), SIGN_Y, 78);
      }
      for (let i = 0; i < s.windmillBlades.length; i++) {
        if (!s.windmillBlades[i].intact) continue;
        const pos = windmillBladePos(s, i);
        pickVisible(layerToScreenX(pos.wx, s.camX, PARALLAX_FAR), pos.wy, 72);
        break;
      }

      if (aim !== null) {
        const chosen = aim as { sx: number; sy: number; priority: number };
        // Skilled aim: tight ±5px jitter
        const aimX = Math.max(8, Math.min(VIEW_W - 8, chosen.sx + (botRand() - 0.5) * 10));
        const aimY = Math.max(8, Math.min(VIEW_H - 8, chosen.sy + (botRand() - 0.5) * 10));
        setCrosshair(s, aimX, aimY);
        shoot(s, aimX, aimY, ev);
        shotCooldown = 0.35;
      } else if (s.ammo <= 2) {
        startReload(s, ev);
        shotCooldown = 0.1;
      } else {
        shotCooldown = 0.1;
      }
    }
  }

  return { state: s, endedEarly };
}

describe('whole rounds, beginner and skilled bot', () => {
  it('every round ends after 90 seconds, and aim pays off', () => {
    const ROUNDS = 40;
    let beginnerTotal = 0;
    let skilledTotal = 0;

    for (let r = 0; r < ROUNDS; r++) {
      const seed = 10000 + r * 37;
      const beg = runBeginnerBotRound(seed);
      expect(beg.endedEarly).toBe(false);
      expect(beg.state.phase).toBe('over');
      expect(beg.state.timeLeft).toBe(0);
      expect(beg.state.elapsed).toBeCloseTo(ROUND_DURATION, 4);
      expect(beg.state.birds.length).toBeLessThan(25);
      beginnerTotal += beg.state.score;

      const skl = runSkilledBotRound(seed);
      expect(skl.endedEarly).toBe(false);
      expect(skl.state.phase).toBe('over');
      expect(skl.state.timeLeft).toBe(0);
      expect(skl.state.elapsed).toBeCloseTo(ROUND_DURATION, 4);
      expect(skl.state.birds.length).toBeLessThan(25);
      expect(skl.state.dovesHit).toBeLessThanOrEqual(2);
      skilledTotal += skl.state.score;
    }

    const beginnerMean = beginnerTotal / ROUNDS;
    const skilledMean = skilledTotal / ROUNDS;

    expect(beginnerMean).toBeGreaterThan(60);
    expect(beginnerMean).toBeLessThan(400);
    expect(skilledMean).toBeGreaterThanOrEqual(550);
    expect(skilledMean).toBeGreaterThanOrEqual(beginnerMean * 2.5);
  });
});

/* --------------------------- narrow view, first aim ------------------------ */

describe('narrow view and a friendly start', () => {
  it('shows a narrower slice around the same middle and pans to the end of the field', () => {
    const s = createGame(5);
    const middle = s.camX + s.viewW / 2;
    setViewWidth(s, 400);
    expect(s.viewW).toBe(400);
    expect(s.camX + 200).toBeCloseTo(middle, 6);
    startRound(s, []);
    panCamera(s, 1e6);
    expect(s.camX).toBe(WORLD_W - 400);
    restartRound(s, []);
    expect(s.viewW).toBe(400);
  });

  it('starts every round with a big bird in the picture', () => {
    for (const width of [400, 960]) {
      for (let seed = 1; seed <= 40; seed++) {
        const s = createGame(seed);
        setViewWidth(s, width);
        for (let i = 0; i < 200; i++) step(s, 0.05, []);
        startRound(s, []);
        expect(s.birds.some((b) => b.alive && b.tier === 'near' && b.x > s.camX && b.x < s.camX + s.viewW)).toBe(true);
      }
    }
  });

  it('keeps birds in the picture through a whole round without piling them up', () => {
    for (const width of [400, 960]) {
      const s = createGame(9);
      setViewWidth(s, width);
      startRound(s, []);
      let emptyFrames = 0;
      let most = 0;
      for (let i = 0; i < 1800; i++) {
        step(s, 0.05, []);
        most = Math.max(most, s.birds.length);
        const seen = s.birds.some((b) => {
          const sx = b.x - s.camX * BIRD_SPECS[b.tier].parallax;
          return b.alive && sx > 0 && sx < s.viewW;
        });
        if (!seen) emptyFrames++;
      }
      expect(emptyFrames).toBeLessThan(40);
      expect(most).toBeLessThan(25);
    }
  });
});
