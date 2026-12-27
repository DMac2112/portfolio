// TOWER HOP engine tests (vitest, headless — no DOM/canvas/React).
// Verifies determinism, speed-scaled jumps, coyote time, jump buffering, wall bounce + spin,
// floor reachability, 50-floor milestones & themes, floor-5 scroll activation, 30s speedups,
// combo chaining & quadratic cash-out, mobile auto-jump, and a 200-round Beginner vs Skilled bot proof.
import { describe, it, expect } from 'vitest';
import {
  newGame,
  restart,
  setInput,
  triggerJump,
  step,
  computeJumpVy,
  themeForFloor,
  themeDefForFloor,
  comboLabelFor,
  scrollSpeedForTier,
  TOWER_W,
  VIEW_H,
  PLAY_LEFT,
  PLAY_RIGHT,
  PLAY_W,
  FLOOR_GAP,
  FLOOR_MIN_W,
  FLOOR_MAX_W,
  MILESTONE_INTERVAL,
  MAX_FLOOR_STEP_GAP,
  PLAYER_HALF_W,
  GRAVITY,
  BASE_JUMP,
  MAX_RUN,
  WALL_BOUNCE_MIN_VX,
  WALL_BOUNCE_MULT,
  WALL_BOUNCE_MAX_VX,
  WALL_BOUNCE_MIN_VY_FOR_BOOST,
  COYOTE_TIME,
  JUMP_BUFFER_TIME,
  COMBO_WINDOW,
  SCROLL_START_FLOOR,
  SCROLL_BASE_SPEED,
  SCROLL_TIER_STEP,
  SCROLL_MAX_SPEED,
  SCROLL_TIER_INTERVAL,
  FLOOR_CULL_OFFSET,
  DEATH_OFFSET,
  MAX_DT,
  TOWER_THEMES,
  type Floor,
  type TowerEvent,
  type TowerState,
} from './engine';

function findFloor(state: TowerState, index: number): Floor | undefined {
  for (let i = 0; i < state.floors.length; i++) {
    if (state.floors[i].index === index) return state.floors[i];
  }
  return undefined;
}

function stepFrames(state: TowerState, frames: number, dt = 1 / 60, events: TowerEvent[] = []): TowerEvent[] {
  for (let i = 0; i < frames; i++) {
    step(state, dt, events);
  }
  return events;
}

/* ------------------------ determinism & lifecycle ------------------------- */

describe('determinism & lifecycle', () => {
  it('same seed and inputs replay byte-identically', () => {
    const run = (): { s: TowerState; ev: TowerEvent[] } => {
      const s = newGame(4242);
      const ev: TowerEvent[] = [];
      setInput(s, { move: 1 });
      for (let i = 0; i < 360; i++) {
        if (i % 25 === 10) triggerJump(s, ev);
        if (i === 120) setInput(s, { move: -1 });
        if (i === 240) setInput(s, { move: 1 });
        step(s, 1 / 60, ev);
      }
      return { s, ev };
    };
    const a = run();
    const b = run();
    expect(JSON.stringify(a.s)).toBe(JSON.stringify(b.s));
    expect(a.ev).toEqual(b.ev);
  });

  it('different seeds generate distinct floor layouts', () => {
    const a = newGame(101);
    const b = newGame(202);
    const xsA = a.floors.map((f) => f.x);
    const xsB = b.floors.map((f) => f.x);
    expect(xsA).not.toEqual(xsB);
  });

  it('unseeded games draw floor layout via Math.random', () => {
    const orig = Math.random;
    Math.random = () => 0.25;
    try {
      const a = newGame();
      expect(a.seeded).toBe(false);
      Math.random = () => 0.75;
      const b = newGame();
      expect(a.floors[1].x).not.toBe(b.floors[1].x);
    } finally {
      Math.random = orig;
    }
  });

  it('restart preserves best score and matches fresh newGame(seed, best)', () => {
    const s = newGame(77, 500);
    s.score = 1230;
    s.best = 1230;
    s.maxFloor = 42;
    s.phase = 'dead';
    restart(s);
    expect(s.best).toBe(1230);
    expect(s.score).toBe(0);
    expect(s.maxFloor).toBe(0);
    expect(s.phase).toBe('ready');
    expect(JSON.stringify(s)).toBe(JSON.stringify(newGame(77, 1230)));
  });
});

/* ------------------- jump physics, coyote time & buffer ------------------- */

describe('jump physics, coyote time & buffer', () => {
  it('computeJumpVy scales linearly from BASE_JUMP to BASE_JUMP + 295 at MAX_RUN', () => {
    expect(computeJumpVy(0)).toBe(BASE_JUMP);
    expect(computeJumpVy(MAX_RUN)).toBe(BASE_JUMP + 295);
    expect(computeJumpVy(-MAX_RUN)).toBe(BASE_JUMP + 295);
    expect(computeJumpVy(MAX_RUN * 0.5)).toBeCloseTo(BASE_JUMP + 147.5, 6);
  });

  it('standing jump clears 1 floor cleanly and stays below 2 floors without spinning', () => {
    const s = newGame(1);
    const ev: TowerEvent[] = [];
    triggerJump(s, ev);
    let peakY = 0;
    for (let i = 0; i < 60; i++) {
      step(s, 1 / 60, ev);
      if (s.player.y > peakY) peakY = s.player.y;
    }
    expect(peakY).toBeGreaterThan(FLOOR_GAP + 12);
    expect(peakY).toBeLessThan(FLOOR_GAP * 2);
    const jumpEv = ev.find((e) => e.type === 'jump');
    expect(jumpEv).toBeDefined();
    if (jumpEv && jumpEv.type === 'jump') {
      expect(jumpEv.spinning).toBe(false);
    }
  });

  it('full sprint jump clears 2+ floors and triggers spinning', () => {
    const s = newGame(1);
    const ev: TowerEvent[] = [];
    setInput(s, { move: 1 });
    stepFrames(s, 18, 1 / 60, ev); // reach MAX_RUN on wide floor 0
    expect(Math.abs(s.player.vx)).toBeGreaterThan(300);
    triggerJump(s, ev);
    expect(s.player.spinning).toBe(true);
    let peakY = 0;
    for (let i = 0; i < 60; i++) {
      step(s, 1 / 60, ev);
      if (s.player.y > peakY) peakY = s.player.y;
    }
    expect(peakY).toBeGreaterThan(FLOOR_GAP * 2 + 40);
  });

  it('coyote time allows jumping within 0.095s after walking off an edge, but expires after', () => {
    const s = newGame(1);
    s.phase = 'play';
    s.floors = [{ index: 1, y: FLOOR_GAP, x: 150, w: 120, isMilestone: false, themeIndex: 0 }];
    s.player.x = 279.8; // right edge + foot half-width = 280; steps past edge in one frame
    s.player.vx = 200;
    s.player.y = FLOOR_GAP;
    s.player.onGround = true;
    s.player.groundFloor = 1;
    setInput(s, { move: 1 });
    step(s, 1 / 60, []); // steps off edge -> onGround = false, coyoteTimer = COYOTE_TIME
    expect(s.player.onGround).toBe(false);
    expect(s.player.coyoteTimer).toBeCloseTo(COYOTE_TIME, 5);

    stepFrames(s, 4, 1 / 60); // 4/60 = 0.0667s < 0.095s
    expect(s.player.coyoteTimer).toBeGreaterThan(0);
    const ev: TowerEvent[] = [];
    triggerJump(s, ev);
    expect(s.player.vy).toBeGreaterThan(0);
    expect(s.player.coyoteTimer).toBe(0);

    // Second midair jump attempt must not double-jump
    const vyBefore = s.player.vy;
    triggerJump(s, ev);
    step(s, 1 / 60, ev);
    expect(s.player.vy).toBeLessThan(vyBefore);

    // Separate run: wait > COYOTE_TIME -> cannot jump
    const s2 = newGame(1);
    s2.phase = 'play';
    s2.floors = [];
    s2.player.y = 200;
    s2.player.onGround = false;
    s2.player.groundFloor = -1;
    s2.player.coyoteTimer = COYOTE_TIME;
    stepFrames(s2, 7, 1 / 60); // 7/60 = 0.1167s > 0.095s
    expect(s2.player.coyoteTimer).toBe(0);
    const ev2: TowerEvent[] = [];
    triggerJump(s2, ev2);
    expect(ev2.some((e) => e.type === 'jump')).toBe(false);
  });

  it('jump buffer triggers jump on landing within 0.115s, and expires if pressed too early', () => {
    // Press within 0.08s of landing -> executes buffered jump
    const s = newGame(5);
    s.phase = 'play';
    s.player.x = 240;
    s.player.y = 14;
    s.player.vy = -220;
    s.player.onGround = false;
    s.player.groundFloor = -1;
    s.player.coyoteTimer = 0;
    triggerJump(s);
    expect(s.jumpBufferTimer).toBe(JUMP_BUFFER_TIME);
    const ev: TowerEvent[] = [];
    stepFrames(s, 5, 1 / 60, ev); // 0.083s -> lands on floor 0 and auto-jumps
    expect(ev.some((e) => e.type === 'land')).toBe(true);
    expect(ev.some((e) => e.type === 'jump')).toBe(true);
    expect(s.player.vy).toBeGreaterThan(0);

    // Press 0.25s before landing -> buffer expires cleanly
    const s2 = newGame(5);
    s2.phase = 'play';
    s2.player.x = 240;
    s2.player.y = 70;
    s2.player.vy = -120;
    s2.player.onGround = false;
    s2.player.groundFloor = -1;
    s2.player.coyoteTimer = 0;
    triggerJump(s2);
    const ev2: TowerEvent[] = [];
    stepFrames(s2, 20, 1 / 60, ev2);
    expect(ev2.some((e) => e.type === 'land')).toBe(true);
    expect(ev2.some((e) => e.type === 'jump')).toBe(false);
    expect(s2.player.onGround).toBe(true);
  });

  it('clamps dt to MAX_DT to prevent frame-spike tunneling', () => {
    const a = newGame(3);
    const b = newGame(3);
    triggerJump(a);
    triggerJump(b);
    step(a, 5.0, []);
    step(b, MAX_DT, []);
    expect(a.player.y).toBeCloseTo(b.player.y, 9);
    expect(a.player.vy).toBeCloseTo(b.player.vy, 9);
  });
});

/* --------------------------- wall bounce & spin --------------------------- */

describe('wall bounce & spin', () => {
  it('airborne hit on right wall with |vx| >= 110 rebounds, spins, boosts vy, and emits wallbounce', () => {
    const s = newGame(1);
    s.phase = 'play';
    s.player.onGround = false;
    s.player.groundFloor = -1;
    s.player.x = PLAY_RIGHT - PLAYER_HALF_W - 2;
    s.player.y = 120;
    s.player.vx = 250;
    s.player.vy = 200;
    const ev: TowerEvent[] = [];
    step(s, 1 / 60, ev);
    expect(Math.abs(s.player.vx - -250 * WALL_BOUNCE_MULT)).toBeLessThan(5);
    expect(s.player.vx).toBeLessThan(-250);
    expect(s.player.vy).toBeGreaterThan(200);
    expect(s.player.spinning).toBe(true);
    expect(ev.some((e) => e.type === 'wallbounce')).toBe(true);
  });

  it('airborne hit on left wall with vx <= -110 rebounds right and spins', () => {
    const s = newGame(1);
    s.phase = 'play';
    s.player.onGround = false;
    s.player.groundFloor = -1;
    s.player.x = PLAY_LEFT + PLAYER_HALF_W + 2;
    s.player.y = 120;
    s.player.vx = -200;
    s.player.vy = 100;
    const ev: TowerEvent[] = [];
    step(s, 1 / 60, ev);
    expect(Math.abs(s.player.vx - 200 * WALL_BOUNCE_MULT)).toBeLessThan(5);
    expect(s.player.vx).toBeGreaterThan(200);
    expect(s.player.vy).toBeGreaterThan(100);
    expect(s.player.spinning).toBe(true);
    expect(ev.some((e) => e.type === 'wallbounce')).toBe(true);
  });

  it('clamps wall-bounce speed at MAX_RUN * 1.18', () => {
    const s = newGame(1);
    s.phase = 'play';
    s.player.onGround = false;
    s.player.groundFloor = -1;
    s.player.x = PLAY_RIGHT - PLAYER_HALF_W - 1;
    s.player.y = 120;
    s.player.vx = WALL_BOUNCE_MAX_VX;
    s.player.vy = 150;
    step(s, 1 / 60, []);
    expect(Math.abs(s.player.vx)).toBeCloseTo(WALL_BOUNCE_MAX_VX, 6);
  });

  it('gives upward boost when vy > -180, and skips boost when falling faster (vy <= -180)', () => {
    const sFastFall = newGame(1);
    sFastFall.phase = 'play';
    sFastFall.player.onGround = false;
    sFastFall.player.groundFloor = -1;
    sFastFall.player.x = PLAY_RIGHT - PLAYER_HALF_W - 1;
    sFastFall.player.y = 160;
    sFastFall.player.vx = 200;
    sFastFall.player.vy = WALL_BOUNCE_MIN_VY_FOR_BOOST - 80; // -260
    const ev: TowerEvent[] = [];
    step(sFastFall, 1 / 60, ev);
    expect(sFastFall.player.vy).toBeLessThan(WALL_BOUNCE_MIN_VY_FOR_BOOST - 80); // gravity only, no boost
    expect(Math.abs(sFastFall.player.vx - -200 * WALL_BOUNCE_MULT)).toBeLessThan(5);
    expect(sFastFall.player.vx).toBeLessThan(-200);
    expect(ev.some((e) => e.type === 'wallbounce')).toBe(true);
  });

  it('does not wallbounce when |vx| < 110 or when grounded', () => {
    const sSlow = newGame(1);
    sSlow.phase = 'play';
    sSlow.player.onGround = false;
    sSlow.player.groundFloor = -1;
    sSlow.player.x = PLAY_RIGHT - PLAYER_HALF_W - 1;
    sSlow.player.y = 120;
    sSlow.player.vx = WALL_BOUNCE_MIN_VX - 15;
    sSlow.player.vy = 100;
    const ev: TowerEvent[] = [];
    step(sSlow, 1 / 60, ev);
    expect(sSlow.player.vx).toBe(0);
    expect(ev.some((e) => e.type === 'wallbounce')).toBe(false);

    const sGround = newGame(1);
    sGround.phase = 'play';
    sGround.player.x = PLAY_RIGHT - PLAYER_HALF_W - 1;
    sGround.player.vx = 300;
    step(sGround, 1 / 60, ev);
    expect(sGround.player.vx).toBe(0);
    expect(ev.some((e) => e.type === 'wallbounce')).toBe(false);
  });
});

/* ---------------- floors, reachability, milestones & themes --------------- */

describe('floors, reachability, milestones & themes', () => {
  it('floor 0 and every 50th floor are full-width milestone floors', () => {
    const s = newGame(9);
    s.phase = 'play';
    s.scrollActive = true;
    // Climb camera to generate up to floor 160
    const seenMilestones: number[] = [];
    for (let i = 0; i <= 160; i++) {
      s.camY = i * FLOOR_GAP - 200;
      s.player.y = i * FLOOR_GAP;
      s.player.onGround = true;
      s.player.groundFloor = -1;
      step(s, 1 / 60, []);
      const f = findFloor(s, i);
      if (f && f.isMilestone) seenMilestones.push(f.index);
      if (f && i % MILESTONE_INTERVAL === 0) {
        expect(f.isMilestone).toBe(true);
        expect(f.x).toBe(PLAY_LEFT);
        expect(f.w).toBe(PLAY_W);
      }
    }
    expect(seenMilestones).toEqual([0, 50, 100, 150]);
  });

  it('regular floors stay within [104, 224] px and narrow with altitude', () => {
    const s = newGame(15);
    s.phase = 'play';
    const lowWidths: number[] = [];
    const highWidths: number[] = [];
    for (let i = 1; i <= 260; i++) {
      s.camY = i * FLOOR_GAP - 200;
      s.player.y = i * FLOOR_GAP;
      s.player.onGround = true;
      step(s, 1 / 60, []);
      const f = findFloor(s, i);
      if (f && !f.isMilestone) {
        expect(f.w).toBeGreaterThanOrEqual(FLOOR_MIN_W);
        expect(f.w).toBeLessThanOrEqual(FLOOR_MAX_W);
        expect(f.x).toBeGreaterThanOrEqual(PLAY_LEFT);
        expect(f.x + f.w).toBeLessThanOrEqual(PLAY_RIGHT);
        if (i <= 25) lowWidths.push(f.w);
        if (i >= 220) highWidths.push(f.w);
      }
    }
    const avgLow = lowWidths.reduce((a, b) => a + b, 0) / lowWidths.length;
    const avgHigh = highWidths.reduce((a, b) => a + b, 0) / highWidths.length;
    expect(avgHigh).toBeLessThan(avgLow - 50);
  });

  it('every consecutive floor pair is reachable within MAX_FLOOR_STEP_GAP across 200 floors', () => {
    const s = newGame(33);
    s.phase = 'play';
    let prev = findFloor(s, 0)!;
    for (let i = 1; i <= 200; i++) {
      s.camY = i * FLOOR_GAP - 200;
      s.player.y = i * FLOOR_GAP;
      s.player.onGround = true;
      step(s, 1 / 60, []);
      const curr = findFloor(s, i)!;
      expect(curr).toBeDefined();
      const gap = Math.max(0, curr.x - (prev.x + prev.w), prev.x - (curr.x + curr.w));
      expect(gap).toBeLessThanOrEqual(MAX_FLOOR_STEP_GAP);
      expect(curr.y).toBe(i * FLOOR_GAP);
      prev = curr;
    }
  });

  it('themeForFloor cycles every 50 floors through 5 named tower themes', () => {
    expect(TOWER_THEMES.map((t) => t.name)).toEqual([
      'Sandstone Keep',
      'Slate Clocktower',
      'Frost Bastion',
      'Copper Foundry',
      'Starlight Spire',
    ]);
    expect(themeForFloor(0)).toBe(0);
    expect(themeForFloor(49)).toBe(0);
    expect(themeForFloor(50)).toBe(1);
    expect(themeForFloor(100)).toBe(2);
    expect(themeForFloor(150)).toBe(3);
    expect(themeForFloor(200)).toBe(4);
    expect(themeForFloor(250)).toBe(0);
    expect(themeDefForFloor(100).name).toBe('Frost Bastion');
  });

  it('landing on floor 50 emits a theme change event and updates themeIndex', () => {
    const s = newGame(1);
    s.phase = 'play';
    s.scrollActive = true;
    s.camY = 49 * FLOOR_GAP;
    s.player.y = 50 * FLOOR_GAP + 4;
    s.player.vy = -120;
    s.player.onGround = false;
    s.player.groundFloor = -1;
    step(s, 1 / 60, []); // generates floor 50 ahead of camera
    const ev: TowerEvent[] = [];
    s.player.y = 50 * FLOOR_GAP + 4;
    s.player.vy = -300;
    s.player.onGround = false;
    step(s, 1 / 60, ev);
    expect(s.themeIndex).toBe(1);
    expect(ev.some((e) => e.type === 'theme' && e.themeIndex === 1 && e.floor === 50)).toBe(true);
  });
});

/* ---------------- falling floors, scroll & speed-up tiers ----------------- */

describe('falling floors, scroll & speed-up tiers', () => {
  it('scroll activates only when reaching floor 5 and starts at 50 px/s', () => {
    const s = newGame(1);
    s.phase = 'play';
    expect(s.scrollActive).toBe(false);
    // Land on floor 4 -> still inactive
    const f4 = findFloor(s, 4)!;
    s.player.x = f4.x + f4.w * 0.5;
    s.player.y = f4.y + 4;
    s.player.vy = -300;
    s.player.onGround = false;
    step(s, 1 / 60, []);
    expect(s.maxFloor).toBe(4);
    expect(s.scrollActive).toBe(false);

    // Land on floor 5 -> scrollActive turns on
    const f5 = findFloor(s, SCROLL_START_FLOOR)!;
    s.player.x = f5.x + f5.w * 0.5;
    s.player.y = f5.y + 4;
    s.player.vy = -300;
    s.player.onGround = false;
    step(s, 1 / 60, []);
    expect(s.maxFloor).toBe(5);
    expect(s.scrollActive).toBe(true);
    expect(s.scrollSpeed).toBe(SCROLL_BASE_SPEED);
  });

  it('speed-up tiers increment every 30s up to 250 px/s cap and emit speedup', () => {
    expect(scrollSpeedForTier(0)).toBe(50);
    expect(scrollSpeedForTier(1)).toBe(50 + SCROLL_TIER_STEP);
    expect(scrollSpeedForTier(10)).toBe(SCROLL_MAX_SPEED);

    const s = newGame(1);
    s.phase = 'play';
    s.scrollActive = true;
    const ev: TowerEvent[] = [];
    // Advance 31 seconds of scroll while keeping player safely above camY
    for (let i = 0; i < 31 * 25; i++) {
      s.player.y = s.camY + VIEW_H * 0.5;
      s.player.vy = 0;
      s.player.onGround = true;
      s.player.groundFloor = -1;
      step(s, 0.04, ev);
    }
    expect(s.speedTier).toBe(1);
    expect(s.scrollSpeed).toBe(50 + SCROLL_TIER_STEP);
    expect(ev.filter((e) => e.type === 'speedup').length).toBe(1);
    expect(s.scrollTimer).toBeGreaterThanOrEqual(SCROLL_TIER_INTERVAL);
  });

  it('floors below camY - 40 fall away cleanly without growing active floor count', () => {
    const s = newGame(4);
    s.phase = 'play';
    s.scrollActive = true;
    for (let i = 0; i < 1200; i++) {
      s.player.y = s.camY + VIEW_H * 0.5;
      s.player.vy = 0;
      s.player.onGround = true;
      s.player.groundFloor = -1;
      step(s, 0.05, []);
      expect(s.floors.length).toBeLessThanOrEqual(16);
      for (let j = 0; j < s.floors.length; j++) {
        expect(s.floors[j].y).toBeGreaterThanOrEqual(s.camY - FLOOR_CULL_OFFSET);
      }
    }
    expect(s.floors[0].index).toBeGreaterThan(20);
  });

  it('falling below camY - 36 while scrollActive ends the run and emits die once', () => {
    const s = newGame(1);
    s.phase = 'play';
    s.scrollActive = true;
    s.camY = 300;
    s.maxFloor = 8;
    s.score = 80;
    s.player.y = 300 - DEATH_OFFSET - 5;
    s.player.vy = -100;
    s.player.onGround = false;
    const ev: TowerEvent[] = [];
    stepFrames(s, 30, 1 / 60, ev);
    expect(s.phase).toBe('dead');
    expect(ev.filter((e) => e.type === 'die').length).toBe(1);
    expect(s.deadT).toBeGreaterThan(0);
  });

  it('ready phase holds position and does not scroll or die until input occurs', () => {
    const s = newGame(1);
    const ev = stepFrames(s, 120, 1 / 60);
    expect(s.phase).toBe('ready');
    expect(s.player.y).toBe(0);
    expect(s.scrollActive).toBe(false);
    expect(ev.length).toBe(0);
  });
});

/* ---------------------------- combos & scoring ---------------------------- */

describe('combos & scoring', () => {
  it('landing delta >= 2 starts and extends combo chain with 3.2s window', () => {
    const s = newGame(1);
    s.phase = 'play';
    // Land on floor 2 (delta = +2)
    const f2 = findFloor(s, 2)!;
    s.player.x = f2.x + f2.w * 0.5;
    s.player.y = f2.y + 4;
    s.player.vy = -300;
    s.player.onGround = false;
    step(s, 1 / 60, []);
    expect(s.comboFloors).toBe(2);
    expect(s.comboChain).toBe(1);
    expect(s.comboTimer).toBeCloseTo(COMBO_WINDOW, 5);

    // Land on floor 5 (delta = +3) -> comboFloors = 5, comboChain = 2
    const f5 = findFloor(s, 5)!;
    s.player.x = f5.x + f5.w * 0.5;
    s.player.y = f5.y + 4;
    s.player.vy = -300;
    s.player.onGround = false;
    step(s, 1 / 60, []);
    expect(s.comboFloors).toBe(5);
    expect(s.comboChain).toBe(2);
    expect(s.comboTimer).toBeCloseTo(COMBO_WINDOW, 5);
  });

  it('landing +1 cashes out combo >= 4 quadratically (floors^2 * 10)', () => {
    const s = newGame(1);
    s.phase = 'play';
    s.lastFloor = 5;
    s.maxFloor = 5;
    s.comboFloors = 5;
    s.comboChain = 2;
    s.comboTimer = 2.0;

    const f6 = findFloor(s, 6)!;
    s.player.x = f6.x + f6.w * 0.5;
    s.player.y = f6.y + 4;
    s.player.vy = -300;
    s.player.onGround = false;
    const ev: TowerEvent[] = [];
    step(s, 1 / 60, ev);

    expect(s.comboFloors).toBe(0);
    expect(s.comboBonusTotal).toBe(250); // 5 * 5 * 10
    expect(s.score).toBe(6 * 10 + 250);
    const comboEv = ev.find((e) => e.type === 'combo');
    expect(comboEv).toBeDefined();
    if (comboEv && comboEv.type === 'combo') {
      expect(comboEv.bonus).toBe(250);
      expect(comboEv.label).toBe('GOOD');
    }
  });

  it('comboTimer expiration cashes out active combo after 3.2s', () => {
    const s = newGame(1);
    s.phase = 'play';
    s.maxFloor = 4;
    s.lastFloor = 4;
    s.comboFloors = 8;
    s.comboChain = 3;
    s.comboTimer = 0.05;
    const ev: TowerEvent[] = [];
    stepFrames(s, 5, 1 / 60, ev); // 0.083s > 0.05s
    expect(s.comboFloors).toBe(0);
    expect(s.comboBonusTotal).toBe(640); // 8 * 8 * 10
    expect(s.score).toBe(4 * 10 + 640);
    const comboEv = ev.find((e) => e.type === 'combo');
    expect(comboEv).toBeDefined();
    if (comboEv && comboEv.type === 'combo') {
      expect(comboEv.label).toBe('SWEET');
    }
  });

  it('combos smaller than 4 floors award 0 bonus on cash-out', () => {
    const s = newGame(1);
    s.phase = 'play';
    s.lastFloor = 2;
    s.maxFloor = 2;
    s.comboFloors = 3;
    s.comboChain = 1;
    s.comboTimer = 0.02;
    const ev: TowerEvent[] = [];
    stepFrames(s, 3, 1 / 60, ev);
    expect(s.comboFloors).toBe(0);
    expect(s.comboBonusTotal).toBe(0);
    expect(ev.some((e) => e.type === 'combo')).toBe(false);
  });

  it('maps all five combo labels across progressive thresholds', () => {
    expect(comboLabelFor(3)).toBe('');
    expect(comboLabelFor(4)).toBe('GOOD');
    expect(comboLabelFor(8)).toBe('SWEET');
    expect(comboLabelFor(13)).toBe('SUPER');
    expect(comboLabelFor(20)).toBe('AMAZING');
    expect(comboLabelFor(30)).toBe('UNSTOPPABLE');
  });
});

/* ------------------------ tilt-free mobile auto-jump ---------------------- */

describe('tilt-free mobile auto-jump', () => {
  it('autoJump triggers jump once |vx| >= 150 while grounded and moving', () => {
    const s = newGame(1);
    setInput(s, { move: 1, autoJump: true });
    const ev = stepFrames(s, 25, 1 / 60);
    expect(ev.some((e) => e.type === 'jump')).toBe(true);
    expect(s.player.y).toBeGreaterThan(0);
  });

  it('autoJump triggers jump within 14px of platform edge even at low speed', () => {
    const s = newGame(1);
    s.phase = 'play';
    s.floors = [{ index: 1, y: FLOOR_GAP, x: 140, w: 120, isMilestone: false, themeIndex: 0 }];
    s.player.x = 250; // 10px from right edge (260) <= 14px
    s.player.y = FLOOR_GAP;
    s.player.vx = 20;
    s.player.onGround = true;
    s.player.groundFloor = 1;
    setInput(s, { move: 1, autoJump: true });
    const ev: TowerEvent[] = [];
    step(s, 1 / 60, ev);
    expect(ev.some((e) => e.type === 'jump')).toBe(true);
    expect(s.player.vy).toBeGreaterThan(0);
  });

  it('with autoJump disabled, running never jumps automatically', () => {
    const s = newGame(1);
    setInput(s, { move: 1, autoJump: false });
    const ev = stepFrames(s, 30, 1 / 60);
    expect(ev.some((e) => e.type === 'jump')).toBe(false);
    expect(s.player.onGround).toBe(true);
  });
});

/* --------------------------- 200-round bot proof -------------------------- */

interface BotRunSummary {
  maxFloor: number;
  score: number;
  survivalTime: number;
  wallBounces: number;
  comboEvents: number;
}

function assertValidState(s: TowerState): void {
  if (
    Number.isNaN(s.player.x) ||
    Number.isNaN(s.player.y) ||
    Number.isNaN(s.player.vx) ||
    Number.isNaN(s.player.vy) ||
    Number.isNaN(s.camY) ||
    Number.isNaN(s.score)
  ) {
    throw new Error('NaN detected in simulation state');
  }
}

function steerAirTowardFloor(s: TowerState, target: Floor): -1 | 0 | 1 {
  const margin = Math.min(24, target.w * 0.25);
  const leftSafe = target.x + margin;
  const rightSafe = target.x + target.w - margin;
  const xPred = s.player.x + s.player.vx * 0.14;
  if (xPred < leftSafe) return 1;
  if (xPred > rightSafe) return -1;
  if (s.player.vx > 60) return -1;
  if (s.player.vx < -60) return 1;
  return 0;
}

function runBeginnerBot(seed: number): BotRunSummary {
  const s = newGame(seed);
  const ev: TowerEvent[] = [];
  let settleFrames = 0;
  let wallBounces = 0;
  let comboEvents = 0;

  triggerJump(s, ev);

  const maxSteps = 5400; // 90s cap
  for (let frame = 0; frame < maxSteps && s.phase !== 'dead'; frame++) {
    const p = s.player;
    if (p.onGround) {
      settleFrames++;
      const gf = findFloor(s, p.groundFloor);
      const next = findFloor(s, p.groundFloor + 1);
      if (settleFrames < 26) {
        setInput(s, { move: 0 });
      } else if (next && gf) {
        const dx = next.x + next.w * 0.5 - p.x;
        if ((dx > 0 && gf.x + gf.w - p.x <= 18) || (dx < 0 && p.x - gf.x <= 18)) {
          setInput(s, { move: 0 });
          triggerJump(s, ev);
        } else if (Math.abs(p.vx) >= 85) {
          setInput(s, { move: 0 });
        } else if (Math.abs(dx) > 55) {
          setInput(s, { move: dx > 0 ? 1 : -1 });
        } else {
          setInput(s, { move: 0 });
          triggerJump(s, ev);
        }
      } else {
        setInput(s, { move: 0 });
        triggerJump(s, ev);
      }
    } else {
      settleFrames = 0;
      const upTarget = findFloor(s, s.lastFloor + 1);
      let target = upTarget;
      if (!target || (p.vy < 0 && p.y < target.y)) {
        let bestCatch: Floor | undefined;
        for (let i = 0; i < s.floors.length; i++) {
          const f = s.floors[i];
          if (f.y <= p.y + 4 && (!bestCatch || f.y > bestCatch.y)) bestCatch = f;
        }
        target = bestCatch ?? upTarget;
      }
      if (target) {
        const center = target.x + target.w * 0.5;
        const dx = center - p.x;
        setInput(s, { move: dx > 22 ? 1 : dx < -22 ? -1 : 0 });
      }
    }

    const prevEvLen = ev.length;
    step(s, 1 / 60, ev);
    for (let i = prevEvLen; i < ev.length; i++) {
      if (ev[i].type === 'wallbounce') wallBounces++;
      else if (ev[i].type === 'combo') comboEvents++;
    }
    assertValidState(s);
  }

  return {
    maxFloor: s.maxFloor,
    score: s.score,
    survivalTime: s.time,
    wallBounces,
    comboEvents,
  };
}

function runSkilledBot(seed: number): BotRunSummary {
  const s = newGame(seed);
  const ev: TowerEvent[] = [];
  let runDir: -1 | 1 = 1;
  let wallBounces = 0;
  let comboEvents = 0;

  setInput(s, { move: 1 });

  const maxSteps = 5400; // 90s cap
  for (let frame = 0; frame < maxSteps && s.phase !== 'dead'; frame++) {
    const p = s.player;
    if (p.onGround) {
      const gf = findFloor(s, p.groundFloor);
      const t2 = findFloor(s, p.groundFloor + 2);
      if (gf) {
        const runRight = gf.x + gf.w - p.x;
        const runLeft = p.x - gf.x;
        const urgent = s.scrollActive && p.y < s.camY + 180;

        if (Math.abs(p.vx) >= (urgent ? 150 : 245)) {
          triggerJump(s, ev);
        } else if (
          (p.vx >= 0 && runRight <= 20 && runDir > 0) ||
          (p.vx <= 0 && runLeft <= 20 && runDir < 0)
        ) {
          triggerJump(s, ev);
        } else {
          if (Math.abs(p.vx) >= 90) {
            if (p.vx > 0) runDir = runRight >= 24 ? 1 : -1;
            else runDir = runLeft >= 24 ? -1 : 1;
          } else if (t2 && runRight >= 50 && runLeft >= 50) {
            runDir = t2.x + t2.w * 0.5 >= p.x ? 1 : -1;
          } else {
            runDir = runRight >= runLeft ? 1 : -1;
          }
          setInput(s, { move: runDir });
        }
      }
    } else {
      const peakY = p.vy > 0 ? p.y + (p.vy * p.vy) / (2 * GRAVITY) : p.y;
      const t3 = findFloor(s, s.lastFloor + 3);
      const t2 = findFloor(s, s.lastFloor + 2);
      const t1 = findFloor(s, s.lastFloor + 1);

      const reachable = (f: Floor | undefined, marginY: number, maxDx: number): boolean => {
        if (!f) return false;
        if (peakY < f.y + marginY) return false;
        if (p.vy <= 0 && p.y < f.y) return false;
        const dxEdge = p.x < f.x ? f.x - p.x : p.x > f.x + f.w ? p.x - (f.x + f.w) : 0;
        return dxEdge <= maxDx;
      };

      let target: Floor | undefined;
      if (p.vy > 0 && reachable(t3, 12, 90)) {
        target = t3;
      } else if (p.vy > 0 && reachable(t2, 10, 125)) {
        target = t2;
      } else if (reachable(t1, 6, 155)) {
        target = t1;
      } else {
        for (let i = 0; i < s.floors.length; i++) {
          const f = s.floors[i];
          if (f.y <= p.y + 4) {
            const dxEdge = p.x < f.x ? f.x - p.x : p.x > f.x + f.w ? p.x - (f.x + f.w) : 0;
            const maxReach = 90 + (p.y - f.y) * 0.6;
            if (dxEdge <= maxReach) {
              if (!target || f.y > target.y) target = f;
            }
          }
        }
        if (!target) {
          for (let i = 0; i < s.floors.length; i++) {
            const f = s.floors[i];
            if (f.y <= p.y + 4 && (!target || f.y > target.y)) target = f;
          }
        }
      }

      if (target) {
        const targetCenter = target.x + target.w * 0.5;
        if (p.vy > 120 && p.vx > 180 && PLAY_RIGHT - p.x < 90 && targetCenter < p.x) {
          setInput(s, { move: 1 });
        } else if (p.vy > 120 && p.vx < -180 && p.x - PLAY_LEFT < 90 && targetCenter > p.x) {
          setInput(s, { move: -1 });
        } else {
          setInput(s, { move: steerAirTowardFloor(s, target) });
        }
      }
    }

    const prevEvLen = ev.length;
    step(s, 1 / 60, ev);
    for (let i = prevEvLen; i < ev.length; i++) {
      if (ev[i].type === 'wallbounce') wallBounces++;
      else if (ev[i].type === 'combo') comboEvents++;
    }
    assertValidState(s);
  }

  return {
    maxFloor: s.maxFloor,
    score: s.score,
    survivalTime: s.time,
    wallBounces,
    comboEvents,
  };
}

describe('200-round bot proof', () => {
  it('skilled sprint-combo bot climbs dramatically higher and scores far more than beginner bot across 200 seeds', () => {
    const ROUNDS = 200;
    let begFloorSum = 0;
    let begScoreSum = 0;
    let sklFloorSum = 0;
    let sklScoreSum = 0;
    let sklWallBounces = 0;
    let sklCombos = 0;
    let sklWinCount = 0;
    let minSurvival = Infinity;

    for (let seed = 1; seed <= ROUNDS; seed++) {
      const beg = runBeginnerBot(seed);
      const skl = runSkilledBot(seed);

      begFloorSum += beg.maxFloor;
      begScoreSum += beg.score;
      sklFloorSum += skl.maxFloor;
      sklScoreSum += skl.score;
      sklWallBounces += skl.wallBounces;
      sklCombos += skl.comboEvents;
      if (skl.maxFloor > beg.maxFloor && skl.score > beg.score) {
        sklWinCount++;
      }

      minSurvival = Math.min(minSurvival, beg.survivalTime, skl.survivalTime);
    }

    const begAvgFloor = begFloorSum / ROUNDS;
    const begAvgScore = begScoreSum / ROUNDS;
    const sklAvgFloor = sklFloorSum / ROUNDS;
    const sklAvgScore = sklScoreSum / ROUNDS;

    expect(minSurvival).toBeGreaterThanOrEqual(2.0);
    expect(sklWinCount).toBeGreaterThanOrEqual(170);
    expect(begAvgFloor).toBeGreaterThanOrEqual(10);
    expect(sklAvgFloor).toBeGreaterThan(begAvgFloor * 2.0);
    expect(sklAvgScore).toBeGreaterThan(begAvgScore * 3.0);
    expect(sklWallBounces).toBeGreaterThan(0);
    expect(sklCombos).toBeGreaterThan(0);
  });
});

/* -------------------------- sanity geometry check ------------------------- */

describe('world geometry invariants', () => {
  it('matches specified tower dimensions and constants', () => {
    expect(TOWER_W).toBe(480);
    expect(VIEW_H).toBe(640);
    expect(PLAY_LEFT).toBe(36);
    expect(PLAY_RIGHT).toBe(444);
    expect(PLAY_W).toBe(408);
    expect(FLOOR_GAP).toBe(84);
  });
});

describe('jump height', () => {
  it('is the same at 30 and at 120 frames a second', () => {
    const apex = (hz: number) => {
      const s = newGame(7);
      const events: TowerEvent[] = [];
      triggerJump(s, events);
      let top = 0;
      for (let i = 0; i < hz; i++) {
        step(s, 1 / hz, events);
        top = Math.max(top, s.player.y);
      }
      return top;
    };
    expect(Math.abs(apex(30) - apex(120))).toBeLessThan(1);
    expect(apex(30)).toBeGreaterThan(FLOOR_GAP);
  });
});
