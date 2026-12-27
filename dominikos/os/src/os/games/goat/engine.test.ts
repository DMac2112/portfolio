import { describe, expect, it } from 'vitest';
import {
  BUTTONS_W, GOAT_H, HALF, carry, createGoat, grounded, hop, leapFor, ledges, letGo, offLimits,
  pickUp, place, step, type Goat, type Rng, type Win, type World,
} from './engine';

const DT = 1 / 60;

function seeded(seed: number): Rng {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

const win = (id: string, left: number, top: number, w = 400, h = 300): Win =>
  ({ id, left, top, right: left + w, bottom: top + h });
const world = (wins: Win[] = [], extra: Partial<World> = {}): World =>
  ({ w: 1200, floor: 800, wins, game: null, labels: [], ...extra });

function run(g: Goat, w: World, seconds: number, rng = seeded(1)) {
  const out = [];
  for (let i = 0; i < seconds * 60; i++) out.push(...step(g, w, DT, rng));
  return out;
}

function onWindow(w: World, x = 300): Goat {
  const g = createGoat(1, x, w.wins[0].top - 40);
  run(g, w, 0.5);
  expect(g.perch?.id).toBe(w.wins[0].id);
  return g;
}

describe('ledges', () => {
  it('keeps off the title bar buttons', () => {
    const l = ledges(world([win('a', 100, 300)])).find((s) => s.id === 'a')!;
    expect(l.x1 + HALF).toBeLessThanOrEqual(500 - BUTTONS_W);
  });
  it('cuts out what a higher window covers', () => {
    const spans = ledges(world([win('a', 100, 300, 600), win('b', 250, 250, 100)])).filter((s) => s.id === 'a');
    expect(spans.length).toBe(2);
    expect(spans.every((s) => s.x1 < 270 || s.x0 > 330)).toBe(true);
  });
  it('has no edge at the very top of the screen', () => {
    expect(ledges(world([win('a', 0, 0, 1200, 800)])).map((s) => s.id)).toEqual(['floor']);
  });
});

describe('falling', () => {
  it('lands on the floor, never below', () => {
    const g = createGoat(1, 600, GOAT_H);
    run(g, world(), 5);
    expect(g.y).toBe(800);
  });
  it('lands on a window edge on the way', () => {
    onWindow(world([win('a', 100, 300)]));
  });
  it.each([
    ['moved', world([win('a', 140, 300)])],
    ['closed or minimised', world([])],
    ['covered', world([win('a', 100, 300), win('b', 100, 270)])],
    ['being dragged', world([{ ...win('a', 100, 300), moving: true }])],
  ])('falls when its window is %s', (_, after) => {
    const g = onWindow(world([win('a', 100, 300)]), 250);
    step(g, after, DT, seeded(1));
    expect(g.mode).toBe('fall');
  });
  it('falls past the edge onto the next one below', () => {
    const g = onWindow(world([win('a', 100, 300), win('c', 100, 700)].reverse()), 250);
    expect(g.perch?.id).toBe('c');
    const h = createGoat(2, 250, 100);
    run(h, world([win('c', 100, 650)]), 3);
    expect(h.perch?.id).toBe('c');
  });
});

describe('being picked up', () => {
  it('stays where it is held and falls when let go', () => {
    const w = world();
    const g = createGoat(1, 100, 800);
    run(g, w, 1);
    pickUp(g);
    carry(g, 700, 200, w);
    run(g, w, 2);
    expect([g.x, g.y]).toEqual([700, 200]);
    letGo(g, w);
    run(g, w, 3);
    expect(g.y).toBe(800);
  });
  it('cannot be carried off the screen or under the floor', () => {
    const w = world();
    const g = createGoat(1, 100, 800);
    pickUp(g);
    carry(g, -500, 5000, w);
    expect([g.x, g.y]).toEqual([HALF, 800]);
  });
  it('put just under an edge stays on it', () => {
    const w = world([win('a', 100, 300)]);
    const g = createGoat(1, 100, 800);
    pickUp(g);
    carry(g, 250, 308, w);
    letGo(g, w);
    run(g, w, 0.5);
    expect(g.perch?.id).toBe('a');
  });
});

describe('the game being played', () => {
  const full = { id: 'g', left: 0, top: 0, right: 1200, bottom: 800 };
  it('hides a goat under a full size game and keeps it on the floor', () => {
    const g = createGoat(1, 300, 800);
    run(g, world(), 1);
    const w = world([win('g', 0, 0, 1200, 800)], { game: full });
    run(g, w, 20);
    expect(offLimits(g, w)).toBe(true);
    expect(g.y).toBe(800);
  });
  it('is a wall on the floor', () => {
    const w = world([win('g', 500, 400, 300, 400)], { game: { id: 'g', left: 500, top: 400, right: 800, bottom: 800 } });
    const g = createGoat(1, 200, 700);
    const rng = seeded(7);
    for (let i = 0; i < 60 * 300; i++) {
      step(g, w, DT, rng);
      expect(offLimits(g, w)).toBe(false);
    }
  });
  it('leaves a goat climbing right beside it in sight', () => {
    const w = world([win('a', 494, 200, 500, 560), win('g', 500, 400, 300, 400)],
      { game: { id: 'g', left: 500, top: 400, right: 800, bottom: 800 } });
    let climbed = 0;
    for (let s = 1; s <= 30; s++) {
      const g = createGoat(1, 300, 700);
      const rng = seeded(s);
      for (let i = 0; i < 60 * 40; i++) {
        step(g, w, DT, rng);
        if (g.mode !== 'climb') continue;
        climbed++;
        expect(offLimits(g, w)).toBe(false);
      }
    }
    expect(climbed).toBeGreaterThan(0);
  });
});

describe('small tricks', () => {
  it('hops and lands where it was', () => {
    const w = world();
    const g = createGoat(1, 300, 800);
    run(g, w, 1);
    hop(g);
    expect(g.mode).toBe('fall');
    run(g, w, 1);
    expect(g.y).toBe(800);
  });
  it('gets hungry and walks up to a label by itself', () => {
    const labels = [{ id: 'notes', left: 40, right: 90, top: 690, bottom: 704 }];
    let fed = 0;
    let bites = 0;
    for (let s = 1; s <= 20; s++) {
      const g = createGoat(1, 700, 800);
      const rng = seeded(s);
      let own = 0;
      for (let i = 0; i < 60 * 180; i++) own += step(g, world([], { labels }), DT, rng).filter((e) => e.type === 'bite').length;
      bites += own;
      if (own) fed++;
    }
    expect(fed).toBeGreaterThan(10); // most of them within three minutes
    expect(bites).toBeLessThan(20 * 6); // and still a rare sight
  });
  it('leaps at a label, bites it and lets go', () => {
    const w = world([], { labels: [{ id: 'notes', left: 40, right: 90, top: 690, bottom: 704 }] });
    const g = createGoat(1, 80, 800);
    run(g, w, 0.2);
    expect(leapFor(g, w, new Set())).toBe(true);
    const events = run(g, w, 6).map((e) => e.type);
    expect(events).toContain('bite');
    expect(events).toContain('release');
  });
  it('sits still when asked to be still', () => {
    const w = world();
    const g = createGoat(1, 300, 100);
    place(g, w);
    expect([g.mode, g.y]).toEqual(['sit', 800]);
  });
});

describe('five goats for ten minutes', () => {
  it('stay on screen, above the taskbar, and on things that are there', () => {
    const rng = seeded(42);
    const pick = (a: number, b: number) => Math.round(a + rng() * (b - a));
    let w = world([win('a', 200, 300), win('b', 560, 480, 420, 320)]);
    w.labels = [{ id: 'l', left: 30, right: 80, top: 640, bottom: 660 }];
    const goats = [0, 1, 2, 3, 4].map((i) => createGoat(i, 150 + i * 220, GOAT_H));
    const seen = new Set<string>();
    for (let frame = 0; frame < 60 * 600; frame++) {
      if (frame % 400 === 399) {
        const n = pick(0, 3);
        const wins = Array.from({ length: n }, (_, i) =>
          rng() < 0.5 && w.wins[i] ? w.wins[i] : win(`w${frame}-${i}`, pick(0, 800), pick(0, 760), pick(240, 600), pick(160, 500)));
        w = { ...w, wins };
      }
      for (const g of goats) {
        step(g, w, DT, rng);
        seen.add(g.mode);
        expect(g.x).toBeGreaterThanOrEqual(0);
        expect(g.x).toBeLessThanOrEqual(w.w);
        expect(g.y).toBeLessThanOrEqual(w.floor);
        expect(g.y).toBeGreaterThanOrEqual(0);
        if (!grounded(g.mode)) continue;
        const under = ledges(w).some((l) => l.id === g.perch!.id && Math.abs(l.y - g.y) < 0.01
          && g.x >= l.x0 - 0.5 && g.x <= l.x1 + 0.5);
        if (!under) throw new Error(`goat ${g.id} stands on nothing at ${g.x},${g.y} (${g.perch?.id})`);
      }
    }
    for (const mode of ['fall', 'stand', 'walk', 'sit', 'sleep', 'climb', 'chew']) expect(seen).toContain(mode);
  });
});
