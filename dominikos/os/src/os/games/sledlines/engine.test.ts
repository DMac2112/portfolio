// Sled Lines headless Vitest test suite (no DOM, no React, no canvas).
// Covers 40 Hz determinism, Verlet rig & mount-break physics, boost/scenery/one-sided lines,
// spatial hash grid & 3,000-line performance, share codec round-trips/fuzzing,
// all 3 built-in showcase tracks, and a 200-round Beginner vs Skilled builder bot proof.

import { describe, it, expect } from 'vitest';
import {
  FIXED_DT,
  MAX_DT,
  MAX_UNDO,
  MAX_DECODE_LINES,
  POINT_COUNT,
  SCARF_COUNT,
  createState,
  loadTrack,
  resetToFlag,
  play,
  stop,
  setFlag,
  addLine,
  eraseAt,
  undo,
  redo,
  clearTrack,
  stepFixed,
  step,
  riderCenter,
  encodeTrack,
  decodeTrack,
  distToSegmentSq,
  type GameEvent,
  type LineKind,
  type SledState,
} from './engine';
import { TRACKS, getBuiltinTrack } from './tracks';
import { rideEnd } from './engine';

function assertFiniteRig(state: SledState): void {
  for (let i = 0; i < state.points.length; i++) {
    const p = state.points[i];
    expect(Number.isFinite(p.x)).toBe(true);
    expect(Number.isFinite(p.y)).toBe(true);
    expect(Number.isFinite(p.ox)).toBe(true);
    expect(Number.isFinite(p.oy)).toBe(true);
  }
  for (let i = 0; i < state.scarf.length; i++) {
    const n = state.scarf[i];
    expect(Number.isFinite(n.x)).toBe(true);
    expect(Number.isFinite(n.y)).toBe(true);
  }
  expect(Number.isFinite(state.speed)).toBe(true);
  expect(Number.isFinite(state.maxX)).toBe(true);
}

function nextRand(rng: number): number {
  return (rng * 1664525 + 1013904223) >>> 0;
}

function buildSlopeSegments(
  state: SledState,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  count: number,
  kind: LineKind,
): void {
  for (let i = 0; i < count; i++) {
    const t0 = i / count;
    const t1 = (i + 1) / count;
    addLine(
      state,
      x0 + (x1 - x0) * t0,
      y0 + (y1 - y0) * t0,
      x0 + (x1 - x0) * t1,
      y0 + (y1 - y0) * t1,
      kind,
      false,
      false,
    );
  }
}

/* ---------------------------- 1. Setup & Rig ---------------------------- */

describe('setup and rig invariants', () => {
  it('initializes 10 physics points, 20 sticks, 5 scarf nodes, and mounted state', () => {
    const s = createState();
    expect(s.points).toHaveLength(POINT_COUNT);
    expect(s.sticks).toHaveLength(20);
    expect(s.scarf).toHaveLength(SCARF_COUNT);
    expect(s.mounted).toBe(true);
    expect(s.sticks.filter((st) => st.isMount)).toHaveLength(6);
    expect(s.sticks.every((st) => st.active && st.rest > 0)).toBe(true);
  });

  it('resetToFlag places rider at custom flag and zeroes telemetry', () => {
    const s = createState();
    setFlag(s, 140, -60);
    play(s);
    for (let i = 0; i < 40; i++) stepFixed(s);
    expect(s.stepCount).toBe(40);
    expect(s.simTime).toBeCloseTo(1, 6);

    resetToFlag(s);
    expect(s.stepCount).toBe(0);
    expect(s.simTime).toBe(0);
    expect(s.maxX).toBe(0);
    expect(s.mounted).toBe(true);
    const c = riderCenter(s);
    expect(c.x).toBeGreaterThan(140);
    expect(c.y).toBeLessThan(-60);
  });

  it('play and stop toggle mode and emit lifecycle events', () => {
    const s = createState();
    const ev: GameEvent[] = [];
    expect(s.mode).toBe('edit');
    play(s, ev);
    expect(s.mode).toBe('play');
    expect(ev.some((e) => e.type === 'play')).toBe(true);
    stop(s, ev);
    expect(s.mode).toBe('edit');
    expect(ev.some((e) => e.type === 'stop')).toBe(true);
  });
});

/* ----------------------- 2. Fixed 40 Hz & Determinism ------------------- */

describe('40 Hz stepping and determinism', () => {
  it('step accumulates dt in exact FIXED_DT (1/40) chunks', () => {
    const s = createState();
    play(s);
    step(s, 0.01);
    expect(s.stepCount).toBe(0);
    step(s, 0.016); // total 0.026 >= 0.025
    expect(s.stepCount).toBe(1);
    step(s, FIXED_DT * 2);
    expect(s.stepCount).toBe(3);
  });

  it('clamps oversized frame dt to MAX_DT without spiraling or NaN', () => {
    const a = createState();
    const b = createState();
    play(a);
    play(b);
    step(a, 15);
    step(b, MAX_DT);
    expect(a.stepCount).toBe(b.stepCount);
    expect(a.points[0].y).toBeCloseTo(b.points[0].y, 9);
    assertFiniteRig(a);
  });

  it('two identical runs produce byte-identical state and event streams', () => {
    const run = (): { s: SledState; ev: GameEvent[] } => {
      const s = createState();
      buildSlopeSegments(s, -20, 0, 500, 220, 25, 0);
      addLine(s, 500, 220, 720, 250, 1);
      const ev: GameEvent[] = [];
      play(s, ev);
      for (let i = 0; i < 160; i++) stepFixed(s, ev);
      return { s, ev };
    };
    const a = run();
    const b = run();
    expect(a.ev).toEqual(b.ev);
    expect(a.s.points).toEqual(b.s.points);
    expect(a.s.scarf).toEqual(b.s.scarf);
    expect(a.s.maxX).toBe(b.s.maxX);
  });
});

/* ---------------- 3. Collisions, Friction, Boost, Scenery --------------- */

describe('line physics: normal, boost, scenery, one-sided', () => {
  it('rides smoothly down a gentle 20-degree slope while staying mounted', () => {
    const s = createState();
    buildSlopeSegments(s, -20, 0, 600, 218, 25, 0);
    play(s);
    for (let i = 0; i < 140; i++) stepFixed(s);
    assertFiniteRig(s);
    expect(s.mounted).toBe(true);
    expect(s.maxX).toBeGreaterThan(250);
  });

  it('boost lines accelerate significantly faster than normal lines', () => {
    const norm = createState();
    buildSlopeSegments(norm, -20, 0, 500, 60, 20, 0);
    play(norm);
    for (let i = 0; i < 80; i++) stepFixed(norm);

    const boost = createState();
    buildSlopeSegments(boost, -20, 0, 500, 60, 20, 1);
    const ev: GameEvent[] = [];
    play(boost, ev);
    for (let i = 0; i < 80; i++) stepFixed(boost, ev);

    expect(boost.maxX).toBeGreaterThan(norm.maxX * 1.4);
    expect(boost.speed).toBeGreaterThan(norm.speed * 1.4);
    expect(ev.some((e) => e.type === 'boost')).toBe(true);
  });

  it('scenery lines (kind = 2) are ignored during collision', () => {
    const s = createState();
    addLine(s, -100, 20, 300, 20, 2);
    expect(s.grid.cells.size).toBe(0);
    play(s);
    for (let i = 0; i < 60; i++) stepFixed(s);
    expect(riderCenter(s).y).toBeGreaterThan(150);
  });

  it('one-sided lines support from above and allow passing upward from below', () => {
    const s = createState();
    // Draw flat shelf left-to-right at y = -40 (normal points UP, -y)
    addLine(s, -50, -40, 200, -40, 0);
    play(s);
    // Give rider upward velocity from below y = -40
    for (const p of s.points) {
      p.y = -20;
      p.oy = -14; // moving upward vy = -6
    }
    for (let i = 0; i < 12; i++) stepFixed(s);
    // Should pass cleanly above y = -40 without snapping back down
    expect(riderCenter(s).y).toBeLessThan(-45);
  });

  it('bridges 30 short adjacent segments seamlessly without snagging', () => {
    const s = createState();
    buildSlopeSegments(s, -20, 0, 480, 140, 30, 0);
    play(s);
    let prevX = riderCenter(s).x;
    for (let i = 0; i < 140; i++) {
      stepFixed(s);
      const curX = riderCenter(s).x;
      expect(curX).toBeGreaterThanOrEqual(prevX - 0.1);
      prevX = curX;
    }
    expect(s.mounted).toBe(true);
    expect(s.maxX).toBeGreaterThan(300);
  });
});

/* ------------------ 4. Mount Break & Ragdoll Dismount ------------------- */

describe('mount break and dismount physics', () => {
  it('breaks mount sticks on hard vertical wall impact and emits dismount once', () => {
    const s = createState();
    // Fast boost chute directly into a vertical wall facing left (drawn top-to-bottom? Wait:
    // drawn bottom-to-top (300, 160) -> (300, -80): dx=0, dy=-1 => nx = -1, ny = 0 facing left!)
    buildSlopeSegments(s, -20, 0, 290, 90, 14, 1);
    addLine(s, 300, 160, 300, -120, 0);
    const ev: GameEvent[] = [];
    play(s, ev);
    for (let i = 0; i < 120; i++) stepFixed(s, ev);

    expect(s.mounted).toBe(false);
    expect(s.sticks.filter((st) => st.isMount).every((st) => !st.active)).toBe(true);
    expect(ev.filter((e) => e.type === 'dismount')).toHaveLength(1);
    assertFiniteRig(s);
  });

  it('dismounts cleanly when head/shoulder hits a line while upside-down', () => {
    const s = createState();
    addLine(s, -80, 60, 250, 60, 0);
    const ev: GameEvent[] = [];
    play(s, ev);
    // Invert the sled + rider rig above the floor so head (9) strikes first
    for (const p of s.points) {
      const dy = p.y - (-10);
      p.y = -10 - dy;
      p.oy = p.y - 3; // falling downward
      p.ox = p.x - 1;
    }
    for (let i = 0; i < 50; i++) stepFixed(s, ev);
    expect(s.mounted).toBe(false);
    expect(ev.filter((e) => e.type === 'dismount')).toHaveLength(1);
  });

  it('keeps body ragdoll coherent and finite after dismount', () => {
    const s = createState();
    buildSlopeSegments(s, -20, 0, 260, 80, 12, 1);
    addLine(s, 270, 140, 270, -100, 0);
    play(s);
    for (let i = 0; i < 140; i++) stepFixed(s);
    expect(s.mounted).toBe(false);
    assertFiniteRig(s);
    // Torso length (points 4 and 5) stays coherent (~10 units)
    const torso = Math.hypot(
      s.points[5].x - s.points[4].x,
      s.points[5].y - s.points[4].y,
    );
    expect(torso).toBeGreaterThan(7);
    expect(torso).toBeLessThan(13);
  });

  it('scarf trails from shoulder and stays bounded without colliding', () => {
    const s = createState();
    buildSlopeSegments(s, -20, 0, 400, 140, 16, 0);
    play(s);
    for (let i = 0; i < 60; i++) stepFixed(s);
    expect(s.scarf[0].x).toBeCloseTo(s.points[5].x, 6);
    expect(s.scarf[0].y).toBeCloseTo(s.points[5].y, 6);
    for (let i = 1; i < SCARF_COUNT; i++) {
      const seg = Math.hypot(
        s.scarf[i].x - s.scarf[i - 1].x,
        s.scarf[i].y - s.scarf[i - 1].y,
      );
      expect(seg).toBeLessThan(7);
    }
  });
});

/* ----------------------- 5. Editing, Undo, Redo ------------------------- */

describe('editing, eraser, undo/redo, clear, flag', () => {
  it('addLine validates length and finiteness', () => {
    const s = createState();
    expect(addLine(s, 0, 0, 0.5, 0.5, 0)).toBeNull();
    expect(addLine(s, 0, 0, Number.NaN, 10, 0)).toBeNull();
    const ok = addLine(s, 0, 0, 50, 20, 1);
    expect(ok).not.toBeNull();
    expect(s.lines).toHaveLength(1);
    expect(s.grid.cells.size).toBeGreaterThan(0);
  });

  it('eraseAt removes nearby segments and updates spatial grid', () => {
    const s = createState();
    addLine(s, 0, 0, 100, 0, 0);
    addLine(s, 0, 200, 100, 200, 0);
    expect(distToSegmentSq(50, 5, 0, 0, 100, 0)).toBeCloseTo(25, 6);
    const removed = eraseAt(s, 50, 6, 12);
    expect(removed).toBe(1);
    expect(s.lines).toHaveLength(1);
    expect(s.lines[0].y1).toBe(200);
  });

  it('undo and redo restore track state and cap history at MAX_UNDO', () => {
    const s = createState();
    for (let i = 0; i < MAX_UNDO + 15; i++) {
      addLine(s, i * 20, 0, i * 20 + 18, 5, 0);
    }
    expect(s.undoStack).toHaveLength(MAX_UNDO);
    expect(s.lines).toHaveLength(MAX_UNDO + 15);

    expect(undo(s)).toBe(true);
    expect(s.lines).toHaveLength(MAX_UNDO + 14);
    expect(redo(s)).toBe(true);
    expect(s.lines).toHaveLength(MAX_UNDO + 15);

    // New edit clears redo stack
    undo(s);
    expect(s.redoStack.length).toBeGreaterThan(0);
    addLine(s, 0, 100, 30, 100, 0);
    expect(s.redoStack).toHaveLength(0);
  });

  it('clearTrack removes all lines and is undoable', () => {
    const s = createState();
    addLine(s, 0, 0, 60, 0, 0);
    addLine(s, 60, 0, 120, 20, 1);
    clearTrack(s);
    expect(s.lines).toHaveLength(0);
    expect(s.grid.cells.size).toBe(0);
    expect(undo(s)).toBe(true);
    expect(s.lines).toHaveLength(2);
  });

  it('setFlag updates spawn position and resets rider in edit mode', () => {
    const s = createState();
    setFlag(s, 320, 140);
    expect(s.flagX).toBe(320);
    expect(s.flagY).toBe(140);
    expect(riderCenter(s).x).toBeGreaterThan(320);
    expect(riderCenter(s).y).toBeGreaterThan(100);
  });
});

/* ---------------- 6. Spatial Grid & 3,000-Line Performance -------------- */

describe('spatial hash grid and 3,000-line performance', () => {
  it('indexes long diagonal lines across multiple cells via DDA', () => {
    const s = createState();
    addLine(s, -20, -10, 320, 160, 0);
    expect(s.grid.cells.size).toBeGreaterThan(8);
    play(s);
    for (let i = 0; i < 100; i++) stepFixed(s);
    expect(s.mounted).toBe(true);
    expect(s.maxX).toBeGreaterThan(120);
  });

  it('deduplicates multi-cell lines cleanly with seenStamp', () => {
    const s = createState();
    // Single long boost line spanning 6 cells
    addLine(s, -20, 5, 220, 45, 1);
    const singleRun = createState();
    buildSlopeSegments(singleRun, -20, 5, 220, 45, 12, 1);

    play(s);
    play(singleRun);
    for (let i = 0; i < 40; i++) {
      stepFixed(s);
      stepFixed(singleRun);
    }
    expect(s.maxX).toBeCloseTo(singleRun.maxX, 0);
  });

  it('simulates 3,000 lines for 200 physics steps quickly with zero NaN', () => {
    const s = createState();
    // 2,500 normal slope segments + 300 boost segments + 200 scenery lines = 3,000 lines
    buildSlopeSegments(s, -30, 0, 5000, 1800, 2500, 0);
    buildSlopeSegments(s, 5000, 1800, 6200, 2100, 300, 1);
    for (let i = 0; i < 200; i++) {
      addLine(s, i * 30, -100, i * 30 + 15, -135, 2, false, false);
    }
    expect(s.lines).toHaveLength(3000);

    play(s);
    const t0 = Date.now();
    for (let i = 0; i < 200; i++) stepFixed(s);
    const elapsedMs = Date.now() - t0;

    assertFiniteRig(s);
    expect(s.mounted).toBe(true);
    expect(s.maxX).toBeGreaterThan(500);
    expect(elapsedMs).toBeLessThan(120);
  });
});

/* -------------------------- 7. Share Codec ------------------------------ */

describe('share codec encodeTrack / decodeTrack', () => {
  it('round-trips empty track and custom flag coordinates', () => {
    const s = createState();
    setFlag(s, -125.5, 42);
    const token = encodeTrack(s);
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    const decoded = decodeTrack(token);
    expect(decoded).not.toBeNull();
    expect(decoded!.lines).toHaveLength(0);
    expect(decoded!.flagX).toBe(-125.5);
    expect(decoded!.flagY).toBe(42);
  });

  it('round-trips mixed line kinds, flipped flag, and far jumps', () => {
    const s = createState();
    addLine(s, -40.5, 10, 80, 55.5, 0);
    addLine(s, 80, 55.5, 210, 40, 1, true);
    addLine(s, 210, 40, 230, -20, 2);
    // Far coordinate jump exceeding Int16 delta range
    addLine(s, 25000, -12000, 25120, -11950, 0);

    const token = encodeTrack(s);
    const decoded = decodeTrack(`#sled=${token}`);
    expect(decoded).not.toBeNull();
    expect(decoded!.lines).toHaveLength(4);
    expect(decoded!.lines[0]).toEqual({ x1: -40.5, y1: 10, x2: 80, y2: 55.5, kind: 0 });
    expect(decoded!.lines[1]).toEqual({ x1: 80, y1: 55.5, x2: 210, y2: 40, kind: 1, flipped: true });
    expect(decoded!.lines[2]).toEqual({ x1: 210, y1: 40, x2: 230, y2: -20, kind: 2 });
    expect(decoded!.lines[3]).toEqual({ x1: 25000, y1: -12000, x2: 25120, y2: -11950, kind: 0 });
  });

  it('round-trips a 500-line track cleanly in URL-safe base64', () => {
    const s = createState();
    buildSlopeSegments(s, 0, 0, 3000, 900, 500, 0);
    const token = encodeTrack(s);
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    const decoded = decodeTrack(token);
    expect(decoded).not.toBeNull();
    expect(decoded!.lines).toHaveLength(500);
  });

  it('returns null gracefully on corrupt, truncated, or oversized payloads', () => {
    expect(decodeTrack('')).toBeNull();
    expect(decodeTrack('#sled=corrupt!!!')).toBeNull();
    expect(decodeTrack('AAAA')).toBeNull();

    const valid = encodeTrack(TRACKS[0]);
    expect(decodeTrack(valid.slice(0, 10))).toBeNull();
    expect(decodeTrack(valid + 'AA')).toBeNull();

    // Craft header claiming > MAX_DECODE_LINES (8001 lines)
    expect(decodeTrack('UwFBHwAAAAAAAAAA')).toBeNull();
    // Corrupt magic byte by changing first char
    const wrongMagic = (valid[0] === 'A' ? 'B' : 'A') + valid.slice(1);
    expect(decodeTrack(wrongMagic)).toBeNull();
    expect(MAX_DECODE_LINES).toBe(8000);
  });
});

/* --------------------- 8. Built-in Showcase Tracks ---------------------- */

describe('built-in showcase tracks', () => {
  it('provides 3 distinct showcase tracks with valid metadata and lines', () => {
    expect(TRACKS).toHaveLength(3);
    expect(TRACKS.map((t) => t.id)).toEqual(['first-drop', 'double-loop', 'alpine-run']);
    for (const t of TRACKS) {
      expect(getBuiltinTrack(t.id)).toBe(t);
      expect(t.lines.length).toBeGreaterThan(40);
      expect(t.lines.some((l) => l.kind === 1)).toBe(true);
      expect(t.lines.some((l) => l.kind === 2)).toBe(true);
    }
  });

  it('first-drop rides smoothly to the finish without dismounting', () => {
    const s = createState(TRACKS[0]);
    play(s);
    for (let i = 0; i < 420; i++) stepFixed(s);
    assertFiniteRig(s);
    expect(s.mounted).toBe(true);
    expect(s.maxX).toBeGreaterThan(1500);
  });

  it('double-loop clears both loops smoothly without dismounting', () => {
    const s = createState(TRACKS[1]);
    play(s);
    for (let i = 0; i < 360; i++) stepFixed(s);
    assertFiniteRig(s);
    expect(s.mounted).toBe(true);
    expect(s.maxX).toBeGreaterThan(1150);
  });

  it('alpine-run clears tunnel and jumps smoothly without dismounting', () => {
    const s = createState(TRACKS[2]);
    play(s);
    for (let i = 0; i < 440; i++) stepFixed(s);
    assertFiniteRig(s);
    expect(s.mounted).toBe(true);
    expect(s.maxX).toBeGreaterThan(1500);
  });
});

/* ---------------------- 9. 200-Round Bot Proof -------------------------- */

describe('200-round beginner vs skilled builder bot proof', () => {
  function runBotTrack(
    seed: number,
    skilled: boolean,
  ): { maxX: number; mounted: boolean; dismountStep: number } {
    const s = createState();
    let rng = (seed * 2654435761 + (skilled ? 17 : 91)) >>> 0;
    const rand01 = (): number => {
      rng = nextRand(rng);
      return (rng >>> 16) / 65536;
    };

    if (!skilled) {
      // Beginner bot: jagged uneven segments with sudden wall spikes & bad seams
      let x = -20;
      let y = 2;
      addLine(s, x, y, 50, 12, 0, false, false);
      x = 50;
      y = 12;
      for (let i = 0; i < 24; i++) {
        const dx = 24 + rand01() * 36;
        // Mix steep drops with sudden jagged upward wall steps that break the sled
        const isSpike = i >= 2 && rand01() < 0.35;
        const dy = isSpike ? -(18 + rand01() * 42) : (rand01() - 0.18) * 44;
        const nx = x + dx;
        const ny = y + dy;
        addLine(s, x, y, nx, ny, 0, false, false);
        x = nx;
        y = ny;
      }
    } else {
      // Skilled bot: smooth downward parametric curve with boost kickers & gentle waves
      let x = -25;
      let y = 2;
      const waveAmp = 14 + rand01() * 14;
      const dropRate = 0.30 + rand01() * 0.12;
      const boostStart = 18 + Math.floor(rand01() * 10);
      for (let i = 0; i < 65; i++) {
        const dx = 32;
        const nx = x + dx;
        const u = (i + 1) / 65;
        const ny = 2 + u * 65 * dx * dropRate + Math.sin(u * Math.PI * 3) * waveAmp;
        const kind: LineKind = i >= boostStart && i < boostStart + 8 ? 1 : 0;
        addLine(s, x, y, nx, ny, kind, false, false);
        x = nx;
        y = ny;
      }
    }

    play(s);
    let dismountStep = -1;
    for (let stepIdx = 0; stepIdx < 320; stepIdx++) {
      stepFixed(s);
      if (!s.mounted && dismountStep < 0) {
        dismountStep = stepIdx;
      }
    }
    assertFiniteRig(s);
    return { maxX: s.maxX, mounted: s.mounted, dismountStep };
  }

  it('skilled builder travels far farther and stays mounted far longer over 200 seeds', () => {
    let begDistSum = 0;
    let sklDistSum = 0;
    let begMounted = 0;
    let sklMounted = 0;

    for (let seed = 1; seed <= 200; seed++) {
      const beg = runBotTrack(seed, false);
      const skl = runBotTrack(seed, true);

      begDistSum += beg.maxX;
      sklDistSum += skl.maxX;
      if (beg.mounted) begMounted++;
      if (skl.mounted) sklMounted++;

      // Nobody gets stuck frozen at the flag
      expect(beg.maxX).toBeGreaterThan(30);
      expect(skl.maxX).toBeGreaterThan(800);
      // Skilled smooth tracks never suffer premature <2s crashes
      expect(skl.mounted).toBe(true);
    }

    const begMean = begDistSum / 200;
    const sklMean = sklDistSum / 200;
    expect(sklMean).toBeGreaterThan(begMean * 2.5);
    expect(sklMounted).toBeGreaterThan(begMounted);
  });

  it('loadTrack cleanly resets simulation state when switching between bot and built-in tracks', () => {
    const s = createState(TRACKS[0]);
    play(s);
    for (let i = 0; i < 60; i++) stepFixed(s);
    expect(s.maxX).toBeGreaterThan(100);

    loadTrack(s, { ...TRACKS[1], id: TRACKS[1].id, autoPlay: false });
    expect(s.mode).toBe('edit');
    expect(s.stepCount).toBe(0);
    expect(s.maxX).toBe(0);
    expect(s.trackId).toBe('double-loop');
  });
});

describe('end of a ride', () => {
  const run = (s: ReturnType<typeof createState>, seconds: number) => {
    for (let i = 0; i < seconds * 40; i++) stepFixed(s);
  };

  it('says the sled left the track once it falls under everything, until a line is drawn below', () => {
    const s = createState();
    addLine(s, -40, 10, 40, 10);
    play(s);
    expect(rideEnd(s)).toBeNull();
    run(s, 10);
    expect(rideEnd(s)).toBe('off');
    addLine(s, -100, s.points[1].y + 50, 100, s.points[1].y + 50);
    expect(rideEnd(s)).not.toBe('off');
  });

  it('also ends on an empty sheet', () => {
    const s = createState();
    play(s);
    run(s, 5);
    expect(rideEnd(s)).toBe('off');
  });

  it('calls every built-in ride over when the sled has come to a stop', () => {
    for (const t of TRACKS) {
      const s = createState({ ...t, autoPlay: true });
      run(s, 4);
      expect(rideEnd(s)).toBeNull();
      run(s, 56);
      expect(rideEnd(s)).toBe('rest');
    }
  });
});
