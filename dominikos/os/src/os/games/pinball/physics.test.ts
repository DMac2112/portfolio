// Pinball physics regression tests. The drain sweep guards the "ball must never get
// permanently stuck" invariant — the exact bug a wide flipper/guide layout can reintroduce.
import { describe, it, expect } from 'vitest';
import {
  createPinball, step, setFlipper, chargePlunger, releasePlunger,
  type GameEvent, type PinballState,
} from './physics';

function sim(mut: (s: PinballState) => void, seconds: number, onStep?: (s: PinballState, ev: GameEvent[]) => boolean) {
  const s = createPinball();
  s.phase = 'play';
  mut(s);
  const dt = 1 / 120;
  const ev: GameEvent[] = [];
  for (let t = 0; t < seconds; t += dt) {
    ev.length = 0;
    step(s, dt, ev);
    if (onStep && onStep(s, ev)) return { s, ended: true, t };
  }
  return { s, ended: false, t: seconds };
}

describe('drain invariant', () => {
  it('every naturally-dropped ball drains or re-seats within a few seconds (idle flippers)', () => {
    const stuck: string[] = [];
    for (let x = 24; x <= 396; x += 8) {
      for (const vx of [-120, -40, 0, 40, 120]) {
        const r = sim(
          (s) => { s.ball = { x, y: 235, vx, vy: 0, r: 9 }; },
          25,
          (s) => s.phase === 'ready' || s.phase === 'over', // drained (→ready) or last-ball drain
        );
        if (!r.ended) stuck.push(`x=${x} vx=${vx} → (${r.s.ball.x.toFixed(0)},${r.s.ball.y.toFixed(0)})`);
      }
    }
    if (stuck.length) console.log(`STUCK (${stuck.length}):\n` + stuck.join('\n'));
    expect(stuck).toEqual([]);
  });

  it('a ball idling in the launch lane is returned to the plunger, not lost', () => {
    let relaunched = false;
    const r = sim(
      (s) => { s.ball = { x: 392, y: 615, vx: 0, vy: 0, r: 9 }; },
      6,
      (_s, ev) => { if (ev.some((e) => e.type === 'relaunch')) relaunched = true; return relaunched; },
    );
    expect(relaunched).toBe(true);
    expect(r.s.phase).toBe('ready');
    expect(r.s.balls).toBe(3); // no ball lost on a lane re-seat
  });
});

describe('flippers still work', () => {
  it('a raised flipper drives a resting ball upward', () => {
    const r = sim(
      (s) => { s.ball = { x: 150, y: 640, vx: 0, vy: 40, r: 9 }; setFlipper(s, 'L', true); },
      1.2,
      (s) => s.ball.vy < -150, // flipper imparted a strong upward velocity
    );
    expect(r.ended).toBe(true);
  });
});

describe('plunger launches into play', () => {
  it('charge + release sends the ball up out of the lane', () => {
    const s = createPinball();
    chargePlunger(s);
    const ev: GameEvent[] = [];
    for (let i = 0; i < 60; i++) step(s, 1 / 120, ev); // ~0.5s charge
    releasePlunger(s, ev);
    expect(s.phase).toBe('play');
    expect(s.ball.vy).toBeLessThan(0);
  });

  // Regression guard for the 2026-07-05 playtest bug: at low charge the ball yo-yoed in the
  // launch lane forever (never touched the playfield, endless safety-net re-seats). EVERY
  // launch power must put the ball into the playfield — no lane re-seat, ever.
  it('every launch power reaches the playfield (no lane yo-yo)', () => {
    for (const power of [0, 0.15, 0.35, 0.5, 0.75, 1]) {
      const s = createPinball();
      chargePlunger(s);
      s.power = power;
      const ev: GameEvent[] = [];
      releasePlunger(s, ev);
      let entered = false;
      const dt = 1 / 120;
      for (let t = 0; t < 4 && !entered; t += dt) {
        ev.length = 0;
        step(s, dt, ev);
        expect(ev.some((e) => e.type === 'relaunch')).toBe(false); // never re-seated
        if (s.ball.x < 360) entered = true;                        // clearly in the playfield
      }
      expect(entered, `power=${power} never left the launch lane`).toBe(true);
    }
  });
});

describe('drop-target bank', () => {
  it('clearing D-E-V raises the multiplier and the bank restores itself', () => {
    const s = createPinball();
    s.phase = 'play';
    const ev: GameEvent[] = [];
    // knock each target down with a rightward ball
    for (const t of s.dropTargets) {
      s.ball = { x: t.x - 20, y: (t.y1 + t.y2) / 2, vx: 260, vy: 0, r: 9 };
      for (let i = 0; i < 30 && t.up; i++) step(s, 1 / 120, ev);
      expect(t.up).toBe(false);
      s.ball.vx = 0; s.ball.vy = 0; s.ball.x = 200; s.ball.y = 400; // park it away from the bank
    }
    expect(ev.some((e) => e.type === 'bank')).toBe(true);
    expect(s.multiplier).toBe(2);
    expect(s.score).toBeGreaterThanOrEqual(300 * 3 + 2000);
    // bank pops back up after the restore delay
    for (let i = 0; i < Math.ceil(1.5 * 120); i++) step(s, 1 / 120, ev);
    expect(s.dropTargets.every((t) => t.up)).toBe(true);
  });

  it('multiplier resets on drain', () => {
    const s = createPinball();
    s.phase = 'play';
    s.multiplier = 3;
    s.ball = { x: 210, y: 690, vx: 0, vy: 400, r: 9 };
    const ev: GameEvent[] = [];
    for (let i = 0; i < 60 && s.phase === 'play'; i++) step(s, 1 / 120, ev);
    expect(s.phase).toBe('ready');
    expect(s.multiplier).toBe(1);
  });
});

describe('warp gate', () => {
  it('captures a nearby ball, then ejects it with real velocity', () => {
    const s = createPinball();
    s.phase = 'play';
    s.ball = { x: s.warp.x - 4, y: s.warp.y, vx: 30, vy: 0, r: 9 };
    const ev: GameEvent[] = [];
    let captured = false;
    let ejected = false;
    for (let i = 0; i < Math.ceil(2 * 120); i++) {
      step(s, 1 / 120, ev);
      if (ev.some((e) => e.type === 'warp')) captured = true;
      if (ev.some((e) => e.type === 'warpout')) { ejected = true; break; }
      ev.length = 0;
    }
    expect(captured).toBe(true);
    expect(ejected).toBe(true);
    expect(Math.hypot(s.ball.vx, s.ball.vy)).toBeGreaterThan(400);
  });
});

describe('fixed clock', () => {
  it('replays the same input timeline at every display rate, including 200ms stalls', () => {
    function run(frames: number[]) {
      const s = createPinball(), events: GameEvent[] = [], path: number[] = [];
      let time = 0, index = 0;
      function until(end: number) {
        while (time < end) {
          const next = Math.min(end, time + frames[index++ % frames.length]);
          step(s, next - time, events, () => {
            path.push(s.ball.x, s.ball.y, s.flippers[0].angle, s.flippers[1].angle, s.score);
          });
          time = next;
        }
      }
      chargePlunger(s);
      until(1.25);
      releasePlunger(s, events);
      until(3.017);
      setFlipper(s, 'L', true);
      until(3.134);
      setFlipper(s, 'R', true);
      until(3.201);
      setFlipper(s, 'L', false);
      setFlipper(s, 'R', false);
      until(6);
      expect(path).toHaveLength(6 * 300 * 5);
      expect(events.some(e => e.type === 'warpout')).toBe(true);
      return { path, events };
    }
    const baseline = run([1 / 60]);
    for (const fps of [30, 120, 144, 240]) expect(run([1 / fps])).toEqual(baseline);
    expect(run([0.2, 0.003, 0.021, 0.079, 0.137, 0])).toEqual(baseline);
  });

  it('keeps the ten measured 60 Hz one-frame shot vectors within 5%', () => {
    const shots = [
      ['L', 24, 638, 40, 120, 37.42, -638.68], ['L', 33, 635, -50, 260, -53.37, -906.49],
      ['L', 42, 634, 100, 200, 95.39, -1125.71], ['L', 51, 637, 10, 350, 3.72, -1139.99],
      ['L', 60, 640, -120, 170, -91.71, -1136.34], ['R', 26, 635, 60, 220, 62.62, -715.29],
      ['R', 35, 638, -80, 140, -76.28, -926.36], ['R', 44, 640, 20, 280, 23.38, -1139.76],
      ['R', 53, 634, -100, 180, -77.22, -1137.40], ['R', 61, 636, 40, 320, 32.06, -1139.55],
    ] as const;
    for (const [side, offset, y, vx, vy, oldX, oldY] of shots) {
      const s = createPinball();
      s.phase = 'play';
      Object.assign(s.ball, { x: side === 'L' ? 126 + offset : 294 - offset, y, vx, vy });
      setFlipper(s, side, true);
      step(s, 1 / 60, []);
      expect(Math.hypot(s.ball.vx - oldX, s.ball.vy - oldY)).toBeLessThan(0.05 * Math.hypot(oldX, oldY));
    }
  });

  it('repairs invalid values even on a frame shorter than one tick', () => {
    const s = createPinball();
    s.phase = 'play';
    s.ball.vx = s.previous.x = s.time = s.search.free = s.spinner.spin = NaN;
    s.flippers[0].angle = s.remainder = s.warp.holdUntil = s.power = Infinity;
    step(s, NaN, []);
    expect(JSON.stringify(s)).not.toContain('null');
    expect(s.phase).toBe('ready');
    s.phase = 'play'; s.ball.vy = 9000;
    step(s, 0, []);
    expect(s.ball.vy).toBeLessThanOrEqual(1150);
  });
});

describe('contact and recovery', () => {
  it('keeps the ball above a flipper sweeping up through it during a stall', () => {
    const s = createPinball();
    s.phase = 'play';
    Object.assign(s.ball, { x: 180, y: 645, vy: 280 });
    setFlipper(s, 'L', true);
    step(s, 0.2, [], () => {
      const f = s.flippers[0], b = s.ball;
      expect((b.y - f.py) * Math.cos(f.angle) - (b.x - f.px) * Math.sin(f.angle)).toBeLessThan(-16.49);
    });
    expect(s.ball.vy).toBeLessThan(0);
  });

  it('holds a cradle indefinitely and rolls clear on release on either side', () => {
    for (const side of ['L', 'R'] as const) {
      const s = createPinball(), ev: GameEvent[] = [];
      setFlipper(s, side, true);
      step(s, 0.1, ev);
      s.phase = 'play';
      Object.assign(s.ball, { x: side === 'L' ? 160 : 260, y: 598 });
      for (let i = 0; i < 120; i++) step(s, 0.2, ev);
      expect(s.phase).toBe('play');
      setFlipper(s, side, false);
      for (let i = 0; i < 10; i++) step(s, 0.2, ev);
      expect(s.balls).toBe(2);
      expect(ev.some(e => e.type === 'relaunch')).toBe(false);
    }
  });

  it('recovers local chatter and wide loops even while an unrelated flipper is held', () => {
    for (const amplitude of [8, 60]) {
      const s = createPinball(), ev: GameEvent[] = [];
      s.phase = 'play';
      setFlipper(s, 'R', true);
      for (let i = 0; i < 6500 && s.phase === 'play'; i++) {
        const a = i / 40;
        Object.assign(s.ball, { x: 210 + amplitude * Math.sin(a), y: 490 + amplitude * Math.cos(a),
          vx: 7.5 * amplitude * Math.cos(a), vy: -7.5 * amplitude * Math.sin(a) });
        step(s, 1 / 300, ev);
      }
      expect(s.time).toBeLessThan(amplitude === 8 ? 2.1 : 20.1);
      expect(s.balls).toBe(3);
      expect(ev.filter(e => e.type === 'relaunch')).toHaveLength(1);
    }
  });

  it('waits to restore the bank until the ball clears its face', () => {
    const s = createPinball();
    s.phase = 'play';
    s.dropTargets.forEach(t => { t.up = false; });
    s.bankRestoreAt = 0.001;
    Object.assign(s.ball, { x: 344, y: 308, vx: -160 });
    step(s, 0.02, []);
    expect(s.dropTargets.every(t => !t.up)).toBe(true);
    step(s, 0.1, []);
    expect(s.dropTargets.every(t => t.up)).toBe(true);
  });

  it('ejects exactly once even if the gate deadline has already passed', () => {
    const s = createPinball(), ev: GameEvent[] = [];
    s.phase = 'play';
    s.warp.holdUntil = 0.001;
    s.warp.cooldownUntil = 4;
    step(s, 0.2, ev);
    expect(ev.filter(e => e.type === 'warpout')).toHaveLength(1);
    expect(s.warp.holdUntil).toBe(0);
  });
});
