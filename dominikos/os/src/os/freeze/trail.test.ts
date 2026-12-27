import { beforeEach, describe, expect, it } from 'vitest';
import { useOSStore } from '../store/osStore';
import { useFreeze } from './freezeStore';
import { CASCADE_AT, STAMP_CAP, STAMP_SPACING, bounce, clampDrag, extendTrail, startTrail } from './trail';

describe('stamp spacing', () => {
  it('uses a spacing between 8 and 12 px', () => {
    expect(STAMP_SPACING).toBeGreaterThanOrEqual(8);
    expect(STAMP_SPACING).toBeLessThanOrEqual(12);
  });

  it('leaves nothing behind for a twitch shorter than one step', () => {
    const out = extendTrail(startTrail({ x: 0, y: 0 }), { x: STAMP_SPACING - 1, y: 0 });
    expect(out.stamps).toEqual([]);
  });

  it('fills a fast flick with evenly spaced copies', () => {
    const out = extendTrail(startTrail({ x: 0, y: 0 }), { x: 300, y: 400 });
    expect(out.stamps).toHaveLength(Math.floor(500 / STAMP_SPACING));
    let prev = { x: 0, y: 0 };
    for (const s of out.stamps) {
      expect(Math.hypot(s.x - prev.x, s.y - prev.y)).toBeCloseTo(STAMP_SPACING, 6);
      prev = s;
    }
  });

  it('adds up many tiny moves to the same trail as one long one', () => {
    let trail = startTrail({ x: 0, y: 0 });
    for (let x = 1; x <= 200; x++) trail = extendTrail(trail, { x, y: 0 }).trail;
    expect(trail.count).toBe(200 / STAMP_SPACING);
  });

  it('stops at the cap, which still allows thousands of pixels', () => {
    const out = extendTrail(startTrail({ x: 0, y: 0 }), { x: 1e6, y: 0 });
    expect(out.stamps).toHaveLength(STAMP_CAP);
    expect(extendTrail(out.trail, { x: 0, y: 0 }).stamps).toEqual([]);
    expect(STAMP_CAP * STAMP_SPACING).toBeGreaterThanOrEqual(5000);
    expect(CASCADE_AT).toBeLessThan(STAMP_CAP);
  });
});

describe('dragging and bouncing', () => {
  const size = { width: 400, height: 300 };
  const area = { width: 1000, height: 700 };

  it('keeps a grabbable strip on screen', () => {
    expect(clampDrag({ x: -900, y: -50 }, size, area)).toEqual({ x: -340, y: 0 });
    expect(clampDrag({ x: 5000, y: 5000 }, size, area)).toEqual({ x: 940, y: 670 });
  });

  it('never falls through the floor or past the side walls', () => {
    let ball = { x: 100, y: 0, vx: 600, vy: 0 };
    for (let i = 0; i < 600; i++) {
      ball = bounce(ball, 1 / 60, size, area);
      expect(ball.y).toBeLessThanOrEqual(area.height - size.height);
      expect(ball.x).toBeGreaterThanOrEqual(0);
      expect(ball.x).toBeLessThanOrEqual(area.width - size.width);
    }
  });
});

describe('recovery', () => {
  beforeEach(() => {
    useOSStore.getState().closeAll();
    useFreeze.getState().recover();
  });

  it('leaves every window exactly where it was', () => {
    const os = useOSStore.getState();
    const a = os.open('notepad')!;
    const b = os.open('experience')!;
    useOSStore.getState().move(a, 111, 37);
    const before = JSON.stringify(useOSStore.getState().windows);
    const order = [...useOSStore.getState().order];
    useFreeze.getState().hang(b);
    expect(useFreeze.getState().hungId).toBe(b);
    useFreeze.getState().recover();
    expect(useFreeze.getState().hungId).toBeNull();
    expect(JSON.stringify(useOSStore.getState().windows)).toBe(before);
    expect(useOSStore.getState().order).toEqual(order);
  });

  it('hangs one window at a time', () => {
    useFreeze.getState().hang('one');
    useFreeze.getState().hang('two');
    expect(useFreeze.getState().hungId).toBe('one');
  });
});
