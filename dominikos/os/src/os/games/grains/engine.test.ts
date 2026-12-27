// Headless Vitest suite for GRAINS falling-sand engine & starter scenes.
// Zero DOM / React / browser dependencies.
import { describe, it, expect } from 'vitest';
import {
  GRID_W,
  GRID_H,
  CELL_COUNT,
  CHUNKS_X,
  CHUNKS_Y,
  NUM_CHUNKS,
  MAX_UNDO,
  MAT,
  MAT_COUNT,
  SCENES,
  newGame,
  restart,
  step,
  renderToBuffer,
  paintCircle,
  paintStroke,
  pushUndo,
  undo,
  clear,
  setCell,
  getCell,
  wakeCell,
  loadScene,
  countMaterial,
  countNonEmpty,
  materialDiversity,
  type GrainsEvent,
  type GrainsState,
  type MaterialId,
} from './engine';

function runTicks(state: GrainsState, ticks: number, outEvents?: GrainsEvent[]): GrainsEvent[] {
  const ev: GrainsEvent[] = outEvents ?? [];
  const scratch: GrainsEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    scratch.length = 0;
    step(state, scratch);
    for (let j = 0; j < scratch.length; j++) {
      ev.push(scratch[j]);
    }
  }
  return ev;
}

function fillBox(state: GrainsState, x0: number, y0: number, x1: number, y1: number, mat: MaterialId): void {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      setCell(state, x, y, mat);
    }
  }
}

/* ------------------------ geometry & determinism -------------------------- */

describe('grid geometry & determinism', () => {
  it('exposes exact 320x200 grid and 20x13 chunk layout', () => {
    expect(GRID_W).toBe(320);
    expect(GRID_H).toBe(200);
    expect(CELL_COUNT).toBe(64000);
    expect(CHUNKS_X).toBe(20);
    expect(CHUNKS_Y).toBe(13);
    expect(NUM_CHUNKS).toBe(260);
    const s = newGame(42);
    expect(s.mat.length).toBe(64000);
    expect(s.aux.length).toBe(64000);
    expect(s.shade.length).toBe(64000);
    expect(s.stamp.length).toBe(64000);
    expect(s.awakeCurr.length).toBe(260);
    expect(s.awakeNext.length).toBe(260);
    expect(s.pixels.length).toBe(64000);
  });

  it('replays byte-identically with the same seed across 100 steps', () => {
    const run = (seed: number): { s: GrainsState; ev: GrainsEvent[] } => {
      const s = newGame(seed, 'volcano');
      paintCircle(s, 160, 30, 5, MAT.SAND);
      const ev = runTicks(s, 100);
      renderToBuffer(s);
      return { s, ev };
    };
    const a = run(777);
    const b = run(777);
    expect(a.s.mat).toEqual(b.s.mat);
    expect(a.s.aux).toEqual(b.s.aux);
    expect(a.s.shade).toEqual(b.s.shade);
    expect(a.s.pixels).toEqual(b.s.pixels);
    expect(a.s.reactions).toBe(b.s.reactions);
    expect(a.ev).toEqual(b.ev);
  });

  it('diverges across different seeds and uses Math.random when unseeded', () => {
    const a = newGame(101, 'volcano');
    const b = newGame(202, 'volcano');
    runTicks(a, 60);
    runTicks(b, 60);
    let diffs = 0;
    for (let i = 0; i < CELL_COUNT; i++) {
      if (a.mat[i] !== b.mat[i]) diffs++;
    }
    expect(diffs).toBeGreaterThan(20);

    const unseeded = newGame();
    expect(unseeded.seeded).toBe(false);
    const orig = Math.random;
    let calls = 0;
    Math.random = () => {
      calls++;
      return 0.25;
    };
    try {
      setCell(unseeded, 50, 50, MAT.SAND);
      runTicks(unseeded, 5);
    } finally {
      Math.random = orig;
    }
    expect(calls).toBeGreaterThan(0);
  });

  it('restart resets grid and tick counters cleanly', () => {
    const s = newGame(55, 'alchemy');
    runTicks(s, 30);
    expect(s.tick).toBe(30);
    restart(s, 55, 'garden');
    expect(s.tick).toBe(0);
    expect(s.reactions).toBe(0);
    expect(countNonEmpty(s)).toBeGreaterThan(100);
  });
});

/* -------------------------- renderer & events ----------------------------- */

describe('renderer & throttled events', () => {
  it('renderToBuffer fills unique packed RGBA colors for all 16 material IDs', () => {
    const s = newGame(12);
    const seen = new Set<number>();
    for (let m = 0; m < MAT_COUNT; m++) {
      setCell(s, 10 + m * 4, 20, m as MaterialId);
    }
    renderToBuffer(s);
    for (let m = 0; m < MAT_COUNT; m++) {
      seen.add(s.pixels[20 * GRID_W + 10 + m * 4]);
    }
    expect(seen.size).toBe(MAT_COUNT);
  });

  it('aggregates multiple reactions in a single tick into one event per type', () => {
    const s = newGame(9);
    for (let x = 40; x < 60; x++) {
      setCell(s, x, 50, MAT.LAVA);
      setCell(s, x, 51, MAT.WATER);
    }
    const ev: GrainsEvent[] = [];
    step(s, ev);
    const sizzles = ev.filter((e) => e.type === 'sizzle');
    expect(sizzles.length).toBe(1);
    expect(sizzles[0].count).toBeGreaterThan(5);
  });
});

/* -------------------------- powder & fluid physics ------------------------ */

describe('powders & fluids', () => {
  it('sand falls vertically and rests on wall floor', () => {
    const s = newGame(1);
    fillBox(s, 45, 80, 55, 82, MAT.WALL);
    setCell(s, 50, 20, MAT.SAND);
    runTicks(s, 80);
    expect(getCell(s, 50, 20)).toBe(MAT.EMPTY);
    expect(getCell(s, 50, 79)).toBe(MAT.SAND);
  });

  it('sand piles symmetrically under alternating scan + randomized diag', () => {
    const s = newGame(31415);
    fillBox(s, 100, 160, 220, 164, MAT.WALL);
    for (let t = 0; t < 300; t++) {
      setCell(s, 160, 20, MAT.SAND);
      runTicks(s, 2);
    }
    runTicks(s, 200);
    let leftCount = 0;
    let rightCount = 0;
    for (let y = 0; y < 160; y++) {
      for (let x = 100; x < 160; x++) {
        if (getCell(s, x, y) === MAT.SAND) leftCount++;
      }
      for (let x = 161; x <= 220; x++) {
        if (getCell(s, x, y) === MAT.SAND) rightCount++;
      }
    }
    const total = leftCount + rightCount;
    expect(total).toBeGreaterThan(200);
    const imbalance = Math.abs(leftCount - rightCount) / total;
    expect(imbalance).toBeLessThan(0.18);
  });

  it('sand sinks through water, oil, and acid', () => {
    for (const liquid of [MAT.WATER, MAT.OIL, MAT.ACID]) {
      const s = newGame(7);
      // U-shaped wall tank
      fillBox(s, 40, 100, 60, 102, MAT.WALL);
      fillBox(s, 40, 80, 41, 100, MAT.WALL);
      fillBox(s, 59, 80, 60, 100, MAT.WALL);
      fillBox(s, 42, 92, 58, 99, liquid);
      setCell(s, 50, 85, MAT.SAND);
      runTicks(s, 60);
      // For acid, sand may start corroding, so test sinking rapidly in first 12 ticks
      if (liquid !== MAT.ACID) {
        let sandY = -1;
        for (let y = 80; y <= 99; y++) {
          if (getCell(s, 50, y) === MAT.SAND) sandY = y;
        }
        expect(sandY).toBeGreaterThanOrEqual(96);
      } else {
        const s2 = newGame(7);
        fillBox(s2, 40, 100, 60, 102, MAT.WALL);
        fillBox(s2, 40, 80, 41, 100, MAT.WALL);
        fillBox(s2, 59, 80, 60, 100, MAT.WALL);
        fillBox(s2, 42, 90, 58, 99, MAT.ACID);
        fillBox(s2, 49, 84, 51, 86, MAT.SAND);
        runTicks(s2, 12);
        let deepSand = 0;
        for (let y = 93; y <= 99; y++) {
          for (let x = 42; x <= 58; x++) {
            if (getCell(s2, x, y) === MAT.SAND) deepSand++;
          }
        }
        expect(deepSand).toBeGreaterThan(0);
      }
    }
  });

  it('water spreads horizontally and levels out inside a basin', () => {
    const s = newGame(5);
    fillBox(s, 40, 120, 100, 122, MAT.WALL);
    fillBox(s, 40, 90, 42, 120, MAT.WALL);
    fillBox(s, 98, 90, 100, 120, MAT.WALL);
    // Tall narrow column of water on the left
    fillBox(s, 43, 95, 50, 119, MAT.WATER);
    runTicks(s, 180);
    // Water should now occupy the right side near the floor
    let rightSideWater = 0;
    for (let x = 80; x <= 97; x++) {
      if (getCell(s, x, 119) === MAT.WATER) rightSideWater++;
    }
    expect(rightSideWater).toBeGreaterThan(10);
  });

  it('oil floats above water even when placed underneath', () => {
    const s = newGame(19);
    fillBox(s, 50, 120, 70, 122, MAT.WALL);
    fillBox(s, 50, 90, 51, 120, MAT.WALL);
    fillBox(s, 69, 90, 70, 120, MAT.WALL);
    fillBox(s, 52, 112, 68, 119, MAT.OIL);
    fillBox(s, 52, 104, 68, 111, MAT.WATER);
    runTicks(s, 180);

    let oilY = 0;
    let oilN = 0;
    let waterY = 0;
    let waterN = 0;
    for (let y = 90; y < 120; y++) {
      for (let x = 52; x <= 68; x++) {
        const m = getCell(s, x, y);
        if (m === MAT.OIL) {
          oilY += y;
          oilN++;
        } else if (m === MAT.WATER) {
          waterY += y;
          waterN++;
        }
      }
    }
    expect(oilN).toBeGreaterThan(50);
    expect(waterN).toBeGreaterThan(50);
    // Smaller Y is higher on screen -> oil floats above water
    expect(oilY / oilN).toBeLessThan(waterY / waterN - 3);
  });
});

/* ------------------------ chemical & thermal rules ------------------------ */

describe('chemical & thermal reactions', () => {
  it('water dissolves salt and emits dissolve events', () => {
    const s = newGame(11);
    fillBox(s, 40, 100, 60, 102, MAT.WALL);
    fillBox(s, 40, 85, 41, 100, MAT.WALL);
    fillBox(s, 59, 85, 60, 100, MAT.WALL);
    fillBox(s, 42, 90, 58, 99, MAT.WATER);
    fillBox(s, 48, 88, 52, 89, MAT.SALT);
    const initialSalt = countMaterial(s, MAT.SALT);
    const ev = runTicks(s, 240);
    expect(countMaterial(s, MAT.SALT)).toBeLessThan(initialSalt);
    expect(ev.some((e) => e.type === 'dissolve')).toBe(true);
  });

  it('salt melts ice into water', () => {
    const s = newGame(13);
    fillBox(s, 50, 100, 70, 102, MAT.WALL);
    fillBox(s, 50, 80, 51, 100, MAT.WALL);
    fillBox(s, 69, 80, 70, 100, MAT.WALL);
    fillBox(s, 52, 90, 68, 99, MAT.ICE);
    fillBox(s, 55, 86, 65, 89, MAT.SALT);
    const startIce = countMaterial(s, MAT.ICE);
    runTicks(s, 220);
    expect(countMaterial(s, MAT.ICE)).toBeLessThan(startIce);
    expect(countMaterial(s, MAT.WATER)).toBeGreaterThan(0);
  });

  it('ice slowly freezes trapped water surrounded by >=3 ice cells', () => {
    const s = newGame(17);
    // 3x3 ice cup with single water cell in the middle
    fillBox(s, 50, 50, 54, 54, MAT.ICE);
    setCell(s, 52, 52, MAT.WATER);
    setCell(s, 52, 51, MAT.WATER);
    runTicks(s, 1400);
    expect(countMaterial(s, MAT.ICE)).toBeGreaterThan(23);
  });

  it('fire rapidly ignites oil and emits ignite events', () => {
    const s = newGame(23);
    fillBox(s, 40, 120, 80, 122, MAT.WALL);
    fillBox(s, 40, 105, 41, 120, MAT.WALL);
    fillBox(s, 79, 105, 80, 120, MAT.WALL);
    fillBox(s, 42, 114, 78, 119, MAT.OIL);
    const startOil = countMaterial(s, MAT.OIL);
    setCell(s, 60, 113, MAT.FIRE, 30);
    const ev = runTicks(s, 120);
    expect(countMaterial(s, MAT.OIL)).toBeLessThan(startOil * 0.4);
    expect(ev.some((e) => e.type === 'ignite')).toBe(true);
  });

  it('fire ignites wood which burns slowly and consumes fuel', () => {
    const s = newGame(29);
    fillBox(s, 50, 100, 62, 103, MAT.WOOD);
    fillBox(s, 54, 104, 58, 105, MAT.FIRE);
    const startWood = countMaterial(s, MAT.WOOD);
    const ev = runTicks(s, 260);
    expect(countMaterial(s, MAT.WOOD)).toBeLessThan(startWood);
    expect(ev.some((e) => e.type === 'ignite')).toBe(true);
  });

  it('fire ignites plant foliage', () => {
    const s = newGame(31);
    fillBox(s, 50, 90, 56, 100, MAT.PLANT);
    fillBox(s, 50, 101, 56, 102, MAT.FIRE);
    const startPlant = countMaterial(s, MAT.PLANT);
    const ev = runTicks(s, 80);
    expect(countMaterial(s, MAT.PLANT)).toBeLessThan(startPlant);
    expect(ev.some((e) => e.type === 'ignite')).toBe(true);
  });

  it('water extinguishes fire into steam and steam condenses back to water', () => {
    const s = newGame(37);
    fillBox(s, 40, 20, 70, 22, MAT.WALL); // roof so steam hits cold/top or times out
    fillBox(s, 40, 20, 42, 100, MAT.WALL);
    fillBox(s, 68, 20, 70, 100, MAT.WALL);
    fillBox(s, 43, 98, 67, 100, MAT.WALL);
    fillBox(s, 43, 88, 67, 97, MAT.WATER);
    fillBox(s, 48, 84, 62, 87, MAT.FIRE);
    const ev = runTicks(s, 20);
    expect(countMaterial(s, MAT.STEAM)).toBeGreaterThan(0);
    expect(ev.some((e) => e.type === 'sizzle')).toBe(true);

    // Steam condenses back into water when hitting top border or ICE
    const s2 = newGame(38);
    fillBox(s2, 50, 10, 60, 12, MAT.ICE);
    fillBox(s2, 52, 20, 58, 24, MAT.STEAM);
    runTicks(s2, 40);
    expect(countMaterial(s2, MAT.WATER)).toBeGreaterThan(0);
  });

  it('lava + water produces stone and steam with sizzle', () => {
    const s = newGame(41);
    fillBox(s, 40, 120, 70, 122, MAT.WALL);
    fillBox(s, 40, 95, 41, 120, MAT.WALL);
    fillBox(s, 69, 95, 70, 120, MAT.WALL);
    fillBox(s, 42, 110, 68, 119, MAT.LAVA);
    fillBox(s, 46, 100, 64, 109, MAT.WATER);
    const ev = runTicks(s, 45);
    expect(countMaterial(s, MAT.STONE)).toBeGreaterThan(5);
    expect(countMaterial(s, MAT.STEAM)).toBeGreaterThan(0);
    expect(ev.some((e) => e.type === 'sizzle')).toBe(true);
  });

  it('lava melts ice into steam and stone', () => {
    const s = newGame(43);
    fillBox(s, 50, 100, 64, 105, MAT.ICE);
    fillBox(s, 52, 92, 62, 98, MAT.LAVA);
    const startIce = countMaterial(s, MAT.ICE);
    runTicks(s, 60);
    expect(countMaterial(s, MAT.ICE)).toBeLessThan(startIce);
    expect(countMaterial(s, MAT.STEAM) + countMaterial(s, MAT.STONE)).toBeGreaterThan(0);
  });

  it('plant drinks adjacent water and grows', () => {
    const s = newGame(47);
    fillBox(s, 40, 120, 70, 122, MAT.WALL);
    fillBox(s, 40, 100, 41, 120, MAT.WALL);
    fillBox(s, 69, 100, 70, 120, MAT.WALL);
    fillBox(s, 42, 112, 68, 119, MAT.WATER);
    fillBox(s, 53, 110, 57, 111, MAT.PLANT);
    const startPlant = countMaterial(s, MAT.PLANT);
    const ev = runTicks(s, 140);
    expect(countMaterial(s, MAT.PLANT)).toBeGreaterThan(startPlant + 10);
    expect(ev.some((e) => e.type === 'sprout')).toBe(true);
  });

  it('seed + water sprouts into a climbing plant shoot', () => {
    const s = newGame(53);
    fillBox(s, 45, 130, 65, 132, MAT.WALL);
    fillBox(s, 50, 127, 60, 129, MAT.WATER);
    fillBox(s, 53, 124, 57, 125, MAT.SEED);
    const ev = runTicks(s, 120);
    expect(countMaterial(s, MAT.PLANT)).toBeGreaterThan(6);
    expect(ev.some((e) => e.type === 'sprout')).toBe(true);
    // Verify upward climb above initial seed height (y < 124)
    let tallY = 130;
    for (let y = 90; y < 124; y++) {
      for (let x = 45; x <= 65; x++) {
        if (getCell(s, x, y) === MAT.PLANT && y < tallY) tallY = y;
      }
    }
    expect(tallY).toBeLessThan(123);
  });

  it('gunpowder + fire triggers chain explosion clearing soft cells while keeping wall', () => {
    const s = newGame(59);
    // Wall chamber
    fillBox(s, 40, 120, 90, 122, MAT.WALL);
    fillBox(s, 40, 90, 42, 120, MAT.WALL);
    fillBox(s, 88, 90, 90, 120, MAT.WALL);
    const wallCountBefore = countMaterial(s, MAT.WALL);

    // Soft sand & wood next to gunpowder keg
    fillBox(s, 55, 112, 68, 119, MAT.GUNPOWDER);
    fillBox(s, 69, 115, 73, 119, MAT.SAND);
    setCell(s, 54, 116, MAT.FIRE, 30);

    const ev = runTicks(s, 30);
    expect(ev.some((e) => e.type === 'explode')).toBe(true);
    expect(countMaterial(s, MAT.WALL)).toBe(wallCountBefore);
    expect(countMaterial(s, MAT.GUNPOWDER)).toBeLessThan(20);
  });

  it('gunpowder also detonates on contact with lava', () => {
    const s = newGame(61);
    fillBox(s, 50, 110, 62, 114, MAT.WALL);
    fillBox(s, 52, 104, 60, 109, MAT.GUNPOWDER);
    setCell(s, 56, 102, MAT.LAVA);
    const ev = runTicks(s, 20);
    expect(ev.some((e) => e.type === 'explode')).toBe(true);
  });

  it('acid corrodes wood, sand, stone, and plant while wall contains acid', () => {
    const s = newGame(67);
    fillBox(s, 40, 120, 90, 123, MAT.WALL);
    fillBox(s, 40, 90, 42, 120, MAT.WALL);
    fillBox(s, 88, 90, 90, 120, MAT.WALL);
    const wallBefore = countMaterial(s, MAT.WALL);

    fillBox(s, 45, 116, 55, 119, MAT.WOOD);
    fillBox(s, 56, 116, 66, 119, MAT.STONE);
    fillBox(s, 67, 116, 77, 119, MAT.SAND);
    fillBox(s, 78, 116, 86, 119, MAT.PLANT);
    fillBox(s, 44, 104, 86, 115, MAT.ACID);

    const startTargets =
      countMaterial(s, MAT.WOOD) +
      countMaterial(s, MAT.STONE) +
      countMaterial(s, MAT.SAND) +
      countMaterial(s, MAT.PLANT);
    const ev = runTicks(s, 180);
    const endTargets =
      countMaterial(s, MAT.WOOD) +
      countMaterial(s, MAT.STONE) +
      countMaterial(s, MAT.SAND) +
      countMaterial(s, MAT.PLANT);

    expect(endTargets).toBeLessThan(startTargets * 0.5);
    expect(countMaterial(s, MAT.WALL)).toBe(wallBefore);
    expect(ev.some((e) => e.type === 'fizz')).toBe(true);
  });

  it('stone is fireproof and lava-proof', () => {
    const s = newGame(71);
    fillBox(s, 50, 100, 60, 104, MAT.STONE);
    fillBox(s, 52, 95, 58, 99, MAT.FIRE);
    fillBox(s, 52, 90, 58, 94, MAT.LAVA);
    const startStone = countMaterial(s, MAT.STONE);
    runTicks(s, 60);
    expect(countMaterial(s, MAT.STONE)).toBeGreaterThanOrEqual(startStone);
  });
});

/* ------------------------ awake chunks & editing -------------------------- */

describe('awake chunks, editing, undo & scenes', () => {
  it('settled static grid drops to awakeCount === 0 and painting wakes only local chunks', () => {
    const s = newGame(73);
    fillBox(s, 20, 100, 60, 102, MAT.WALL);
    fillBox(s, 30, 95, 50, 99, MAT.SAND);
    runTicks(s, 40);
    expect(s.awakeCount).toBe(0);

    // Paint single sand grain far away at (200, 50)
    setCell(s, 200, 50, MAT.SAND);
    step(s, []);
    expect(s.awakeCount).toBeGreaterThan(0);
    expect(s.awakeCount).toBeLessThanOrEqual(4);
  });

  it('chunk corner boundary waking lets sand fall cleanly across chunk borders', () => {
    const s = newGame(79);
    // Floor at y=25; place sand at chunk boundary corner (15, 15) -> must wake (1, 1) too
    fillBox(s, 10, 25, 22, 26, MAT.WALL);
    setCell(s, 15, 15, MAT.SAND);
    wakeCell(s, 15, 15);
    runTicks(s, 20);
    expect(getCell(s, 15, 24)).toBe(MAT.SAND);
  });

  it('paintStroke draws continuous Bresenham lines and paintCircle protects wall', () => {
    const s = newGame(83);
    paintStroke(s, 20, 20, 60, 60, MAT.WALL, 1);
    // Diagonal continuity check: every x in 20..60 should have wall near y=x
    for (let t = 20; t <= 60; t++) {
      expect(getCell(s, t, t)).toBe(MAT.WALL);
    }
    const wallCount = countMaterial(s, MAT.WALL);
    // Painting sand over wall should NOT destroy wall
    paintCircle(s, 40, 40, 4, MAT.SAND);
    expect(countMaterial(s, MAT.WALL)).toBe(wallCount);
    // Painting EMPTY erases wall
    paintCircle(s, 40, 40, 2, MAT.EMPTY);
    expect(countMaterial(s, MAT.WALL)).toBeLessThan(wallCount);
  });

  it('clear() pushes undo automatically and undo() restores state (capped at 16)', () => {
    const s = newGame(89);
    paintCircle(s, 80, 80, 6, MAT.SAND);
    const beforeClear = new Uint8Array(s.mat);
    clear(s);
    expect(countNonEmpty(s)).toBe(0);
    expect(undo(s)).toBe(true);
    expect(s.mat).toEqual(beforeClear);

    // Cap at MAX_UNDO = 16
    for (let i = 0; i < 25; i++) {
      pushUndo(s);
    }
    expect(s.undoStack.length).toBe(MAX_UNDO);
    let pops = 0;
    while (undo(s)) pops++;
    expect(pops).toBe(MAX_UNDO);
    expect(undo(s)).toBe(false);
  });

  it('all 4 starter scenes are immediately alive in ticks 1..30 with valid IDs', () => {
    expect(SCENES.length).toBe(4);
    for (const meta of SCENES) {
      const s = newGame(100, meta.id);
      const snapshot = new Uint8Array(s.mat);
      const ev = runTicks(s, 30);

      let moved = 0;
      for (let i = 0; i < CELL_COUNT; i++) {
        const m = s.mat[i];
        expect(Number.isNaN(m)).toBe(false);
        expect(m).toBeGreaterThanOrEqual(0);
        expect(m).toBeLessThan(MAT_COUNT);
        if (m !== snapshot[i]) moved++;
      }
      expect(moved).toBeGreaterThan(30);
      expect(s.reactions).toBeGreaterThan(0);
      expect(ev.length).toBeGreaterThan(0);
    }
  });
});

/* ----------------------- performance & 200-trial bot ---------------------- */

describe('performance & 200-trial chemist vs dropper bot', () => {
  it('simulates and renders 200 steps of volcano scene at 320x200 rapidly', () => {
    const s = newGame(42, 'volcano');
    const ev: GrainsEvent[] = [];
    const t0 = Date.now();
    for (let i = 0; i < 200; i++) {
      ev.length = 0;
      step(s, ev);
      renderToBuffer(s);
    }
    const elapsedMs = Date.now() - t0;
    expect(elapsedMs).toBeLessThan(2000);
    expect(s.tick).toBe(200);
  });

  it('200-trial bot proof: chemist outperforms single-material dropper on reactions & diversity', () => {
    const TRIALS = 200;
    let dropperReactions = 0;
    let dropperDiversity = 0;
    let chemistReactions = 0;
    let chemistDiversity = 0;

    for (let trial = 0; trial < TRIALS; trial++) {
      const seed = 1000 + trial;

      // Bot A: Passive single-material dropper (drops SAND in an empty bowl)
      const dropper = newGame(seed);
      paintStroke(dropper, 80, 170, 240, 170, MAT.WALL, 2);
      for (let t = 0; t < 40; t++) {
        if (t % 4 === 0) {
          paintCircle(dropper, 120 + (t * 3) % 80, 40, 3, MAT.SAND);
        }
        step(dropper, []);
      }
      dropperReactions += dropper.reactions;
      dropperDiversity += materialDiversity(dropper);

      // Bot B: Chemist combining reactants (lava+water, fire+oil/gunpowder, seed+water, acid+wood)
      const chemist = newGame(seed);
      paintStroke(chemist, 60, 170, 260, 170, MAT.WALL, 2);
      // Workbench chambers
      paintCircle(chemist, 90, 155, 5, MAT.WATER);
      paintCircle(chemist, 92, 138, 4, MAT.LAVA);
      paintCircle(chemist, 140, 160, 5, MAT.OIL);
      paintCircle(chemist, 145, 156, 3, MAT.GUNPOWDER);
      paintCircle(chemist, 143, 154, 2, MAT.FIRE);
      paintCircle(chemist, 190, 160, 5, MAT.WATER);
      paintCircle(chemist, 190, 150, 3, MAT.SEED);
      paintCircle(chemist, 235, 162, 4, MAT.WOOD);
      paintCircle(chemist, 235, 152, 4, MAT.ACID);

      for (let t = 0; t < 40; t++) {
        if (t === 15) {
          paintCircle(chemist, 90, 148, 3, MAT.WATER);
          paintCircle(chemist, 142, 156, 2, MAT.FIRE);
        }
        step(chemist, []);
      }

      // Invariants: zero invalid IDs, zero NaN fields
      expect(Number.isNaN(chemist.reactions)).toBe(false);
      expect(Number.isNaN(chemist.awakeCount)).toBe(false);
      for (let i = 0; i < CELL_COUNT; i += 37) {
        expect(chemist.mat[i]).toBeGreaterThanOrEqual(0);
        expect(chemist.mat[i]).toBeLessThan(MAT_COUNT);
      }

      chemistReactions += chemist.reactions;
      chemistDiversity += materialDiversity(chemist);
    }

    const avgDropperReact = dropperReactions / TRIALS;
    const avgChemistReact = chemistReactions / TRIALS;
    const avgDropperDiv = dropperDiversity / TRIALS;
    const avgChemistDiv = chemistDiversity / TRIALS;

    expect(avgDropperReact).toBe(0);
    expect(avgChemistReact).toBeGreaterThan(25);
    expect(avgChemistDiv).toBeGreaterThan(avgDropperDiv * 3);
  });

  it('loadScene switches cleanly between all scenes without leaking prior state', () => {
    const s = newGame(5, 'volcano');
    const volcanoLava = countMaterial(s, MAT.LAVA);
    expect(volcanoLava).toBeGreaterThan(100);
    loadScene(s, 'garden');
    expect(countMaterial(s, MAT.LAVA)).toBe(0);
    expect(countMaterial(s, MAT.SEED)).toBeGreaterThan(20);
  });
});
