// The goat's rules: where it can stand, when it falls, what it does next. Pure, in CSS pixels.
// x is the middle of the goat, y is where its feet are.

export const GOAT_H = 44;
export const HALF = 16;
/** how far the head reaches from the middle, whichever way it looks */
const NOSE = 30;
/** The right end of a title bar belongs to its buttons. */
export const BUTTONS_W = 104;
const EDGE_L = 8;
const SPEED = 20;
const CLIMB_SPEED = 26;
const REACH_SPEED = 150;
const GRAVITY = 900;
const MAX_FALL = 520;
/** how far below a window's side a goat can still catch hold of it */
export const REACH = 130;
/** how high above its feet a goat will leap for an icon's label */
const LEAP_UP = 170;
const LEAP_SIDE = 90;
const LEAP_S = 0.55;
/** from the feet to the mouth */
export const MOUTH_X = 27;
export const MOUTH_Y = 29;

export interface Box { left: number; top: number; right: number; bottom: number }
export interface Win extends Box {
  id: string;
  /** being dragged or resized: it covers, but nothing can stand on it */
  moving?: boolean;
}
export interface Label extends Box { id: string }
export interface World {
  w: number;
  floor: number;
  /** windows on screen, the lowest first */
  wins: Win[];
  /** the game being played: goats keep off it */
  game: (Box & { id: string }) | null;
  labels: Label[];
}

export type Mode = 'fall' | 'stand' | 'walk' | 'sit' | 'sleep' | 'climb' | 'leap' | 'chew' | 'held';
export interface Perch { id: string; left: number; top: number }

export interface Goat {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  dir: 1 | -1;
  mode: Mode;
  /** seconds left in this mode */
  t: number;
  /** seconds since the last sleep */
  awake: number;
  perch: Perch | null;
  /** the window whose side it climbs, or the label it bites */
  target: (Perch & { fromX: number; fromY: number; p: number }) | null;
}

export type GoatEvent =
  | { type: 'bite'; goat: number; label: string; side: 1 | -1 }
  | { type: 'release'; goat: number; label: string }
  | { type: 'nap'; goat: number }
  | { type: 'fall'; goat: number };

export type Rng = () => number;

export const grounded = (m: Mode): boolean => m === 'stand' || m === 'walk' || m === 'sit' || m === 'sleep';

export function createGoat(id: number, x: number, y: number, dir: 1 | -1 = 1): Goat {
  return { id, x, y, vx: 0, vy: 0, dir, mode: 'fall', t: 0, awake: 0, perch: null, target: null };
}

export interface Ledge { id: string; y: number; x0: number; x1: number }

type Span = [number, number];

function cut(spans: Span[], a: number, b: number): Span[] {
  const out: Span[] = [];
  for (const [x0, x1] of spans) {
    if (b <= x0 || a >= x1) { out.push([x0, x1]); continue; }
    if (a - x0 >= 2) out.push([x0, a]);
    if (x1 - b >= 2) out.push([b, x1]);
  }
  return out;
}

/** True when a goat with its feet at y would be drawn over this box. */
const reaches = (b: Box, y: number) => b.top <= y + 2 && b.bottom > y - GOAT_H;

/** The stretches of one window's top edge a goat can stand on. */
function topSpans(world: World, i: number): Span[] {
  const win = world.wins[i];
  if (win.moving || win.id === world.game?.id) return [];
  if (win.top < GOAT_H || win.top > world.floor - 8) return [];
  const x0 = Math.max(HALF, win.left + EDGE_L + 2);
  const x1 = Math.min(world.w - HALF, win.right - BUTTONS_W - HALF);
  if (x1 - x0 < 8) return [];
  let spans: Span[] = [[x0, x1]];
  for (let j = i + 1; j < world.wins.length; j++) {
    const over = world.wins[j];
    if (reaches(over, win.top)) spans = cut(spans, over.left - HALF + 4, over.right + HALF - 4);
  }
  const g = world.game;
  if (g && reaches(g, win.top)) spans = cut(spans, g.left - NOSE, g.right + NOSE);
  return spans;
}

/** Every place to walk. The floor is the top of the taskbar. */
export function ledges(world: World): Ledge[] {
  let floor: Span[] = [[HALF, Math.max(HALF, world.w - HALF)]];
  const g = world.game;
  if (g && reaches(g, world.floor)) floor = cut(floor, g.left - NOSE, g.right + NOSE);
  const out: Ledge[] = floor.map(([x0, x1]) => ({ id: 'floor', y: world.floor, x0, x1 }));
  world.wins.forEach((win, i) => {
    for (const [x0, x1] of topSpans(world, i)) out.push({ id: win.id, y: win.top, x0, x1 });
  });
  return out;
}

/** True while any of the goat would be over the game being played. */
export function offLimits(goat: Goat, world: World): boolean {
  const g = world.game;
  if (!g) return false;
  // climbing, it lies along the wall: all of it left of the edge, head up
  if (goat.mode === 'climb') {
    return goat.x > g.left && goat.x - GOAT_H < g.right
      && goat.y + 18 > g.top && goat.y - NOSE < g.bottom;
  }
  return goat.x + NOSE > g.left && goat.x - NOSE < g.right
    && goat.y > g.top + 2 && goat.y - GOAT_H < g.bottom;
}

const within = (l: Ledge, x: number) => x >= l.x0 - 0.5 && x <= l.x1 + 0.5;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const between = (rng: Rng, a: number, b: number) => a + rng() * (b - a);

function set(goat: Goat, mode: Mode, t: number): void {
  goat.mode = mode;
  goat.t = t;
}

export function drop(goat: Goat, vy = 0): void {
  set(goat, 'fall', 0);
  goat.vy = vy;
  goat.perch = null;
  goat.target = null;
}

function land(goat: Goat, ledge: Ledge, world: World, rng: Rng): void {
  const win = world.wins.find((w) => w.id === ledge.id);
  goat.y = ledge.y;
  goat.vx = 0;
  goat.vy = 0;
  goat.perch = { id: ledge.id, left: win?.left ?? 0, top: win?.top ?? 0 };
  set(goat, 'stand', between(rng, 1.2, 3));
}

/** Set down at once, for a visitor who wants things still. */
export function place(goat: Goat, world: World): void {
  goat.x = clamp(goat.x, HALF, Math.max(HALF, world.w - HALF));
  goat.y = world.floor;
  goat.vx = 0;
  goat.vy = 0;
  goat.target = null;
  goat.perch = { id: 'floor', left: 0, top: 0 };
  set(goat, 'sit', 1e9);
}

/** A little jump of surprise. */
export function hop(goat: Goat): void {
  if (!grounded(goat.mode)) return;
  drop(goat, -180);
}

export function pickUp(goat: Goat): void {
  set(goat, 'held', 0);
  goat.perch = null;
  goat.target = null;
  goat.vx = 0;
  goat.vy = 0;
}

export function carry(goat: Goat, x: number, y: number, world: World): void {
  goat.x = clamp(x, HALF, Math.max(HALF, world.w - HALF));
  goat.y = clamp(y, Math.min(GOAT_H, world.floor), world.floor);
}

export function letGo(goat: Goat, world: World): void {
  // released just under an edge still counts as putting it on the edge
  const near = ledges(world).find((l) => within(l, goat.x) && l.y <= goat.y && goat.y - l.y <= 14);
  if (near) goat.y = near.y - 0.5;
  drop(goat);
}

/** Can the goat go up the left side of this window at height y? */
function sideClear(world: World, i: number, y: number): boolean {
  const x = world.wins[i].left - GOAT_H / 2;
  for (let j = i + 1; j < world.wins.length; j++) {
    const o = world.wins[j];
    if (x > o.left - 12 && x < o.right + 12 && y > o.top - 20 && y < o.bottom + 20) return false;
  }
  const g = world.game;
  return !(g && x > g.left - 24 && x < g.right + 24 && y > g.top - 24 && y < g.bottom + NOSE + 2);
}

function tryClimb(goat: Goat, nx: number, world: World, rng: Rng): boolean {
  if (goat.dir !== 1) return false;
  for (let i = world.wins.length - 1; i >= 0; i--) {
    const win = world.wins[i];
    const nose = win.left - MOUTH_X;
    if (!(goat.x < nose && nx >= nose) || rng() > 0.6) continue;
    if (win.id === goat.perch?.id || win.moving || win.left < GOAT_H + 2) continue;
    if (win.top > goat.y - 40 || win.bottom < goat.y - REACH) continue;
    if (!topSpans(world, i).some(([x0]) => x0 <= win.left + EDGE_L + 2.5)) continue;
    const y = Math.min(goat.y - 22, win.bottom - 24);
    if (!sideClear(world, i, y)) continue;
    set(goat, 'climb', 0);
    goat.perch = null;
    goat.target = { id: win.id, left: win.left, top: win.top, fromX: goat.x, fromY: y, p: 0 };
    goat.x = win.left;
    return true;
  }
  return false;
}

/** A label near enough to leap at. */
function labelInReach(goat: Goat, world: World, taken: ReadonlySet<string>): { label: Label; dir: 1 | -1 } | null {
  for (const label of world.labels) {
    if (taken.has(label.id)) continue;
    const up = goat.y - label.bottom;
    if (up < MOUTH_Y - 10 || up > LEAP_UP) continue;
    // bite whichever bottom corner is on the goat's side
    const dir: 1 | -1 = goat.x < (label.left + label.right) / 2 ? 1 : -1;
    const corner = dir === 1 ? label.left : label.right;
    const x = corner - dir * MOUTH_X;
    if (x < HALF || x > world.w - HALF || Math.abs(x - goat.x) > LEAP_SIDE) continue;
    if (label.bottom + MOUTH_Y > world.floor) continue;
    return { label, dir };
  }
  return null;
}

export function leapFor(goat: Goat, world: World, taken: ReadonlySet<string>): boolean {
  const found = labelInReach(goat, world, taken);
  if (!found) return false;
  goat.dir = found.dir;
  set(goat, 'leap', 0);
  goat.perch = null;
  goat.target = { id: found.label.id, left: 0, top: 0, fromX: goat.x, fromY: goat.y, p: 0 };
  return true;
}

/** Where to stand for the nearest label within a leap of this floor. */
function labelSpot(goat: Goat, world: World, taken: ReadonlySet<string>): number | null {
  let best: number | null = null;
  for (const label of world.labels) {
    if (taken.has(label.id)) continue;
    const up = goat.y - label.bottom;
    if (up < MOUTH_Y - 10 || up > LEAP_UP || label.bottom + MOUTH_Y > world.floor) continue;
    const x = goat.x < (label.left + label.right) / 2 ? label.left - MOUTH_X : label.right + MOUTH_X;
    if (x < HALF || x > world.w - HALF) continue;
    if (best === null || Math.abs(x - goat.x) < Math.abs(best - goat.x)) best = x;
  }
  return best;
}

function choose(goat: Goat, world: World, rng: Rng, taken: ReadonlySet<string>, events: GoatEvent[]): void {
  const r = rng();
  if (goat.mode === 'sleep') { goat.awake = 0; set(goat, 'stand', between(rng, 2, 4)); return; }
  if (goat.mode === 'sit') {
    if (goat.awake > 45 && r < 0.6) { set(goat, 'sleep', between(rng, 14, 30)); events.push({ type: 'nap', goat: goat.id }); }
    else set(goat, 'stand', between(rng, 2, 4));
    return;
  }
  if (r < (goat.mode === 'walk' ? 0.6 : 0.3) && leapFor(goat, world, taken)) return;
  if (goat.mode === 'walk') {
    if (r < 0.75) set(goat, 'stand', between(rng, 2, 6));
    else set(goat, 'sit', between(rng, 6, 14));
    return;
  }
  if (r < 0.62) {
    // now and then it is hungry and walks up to a label
    const spot = rng() < 0.4 ? labelSpot(goat, world, taken) : null;
    if (spot !== null && Math.abs(spot - goat.x) > SPEED / 2) {
      goat.dir = spot > goat.x ? 1 : -1;
      set(goat, 'walk', Math.abs(spot - goat.x) / SPEED);
      return;
    }
    if (rng() < 0.3) goat.dir = goat.dir === 1 ? -1 : 1;
    set(goat, 'walk', between(rng, 4, 11));
  } else if (r < 0.84) set(goat, 'sit', between(rng, 6, 14));
  else { goat.dir = goat.dir === 1 ? -1 : 1; set(goat, 'stand', between(rng, 2, 5)); }
}

export function step(goat: Goat, world: World, dt: number, rng: Rng, taken: ReadonlySet<string> = new Set()): GoatEvent[] {
  const events: GoatEvent[] = [];
  if (goat.mode === 'held') return events;
  const maxX = Math.max(HALF, world.w - HALF);
  if (goat.mode !== 'climb') goat.x = clamp(goat.x, HALF, maxX);
  goat.y = Math.min(goat.y, world.floor);
  goat.awake += dt;

  if (goat.mode === 'climb') {
    const at = goat.target!;
    const i = world.wins.findIndex((w) => w.id === at.id);
    const win = world.wins[i];
    if (!win || win.moving || win.left !== at.left || win.top !== at.top || goat.y > world.floor
      || !sideClear(world, i, goat.y) || !topSpans(world, i).length) {
      goat.x = clamp(goat.x - 14, HALF, maxX);
      drop(goat);
      events.push({ type: 'fall', goat: goat.id });
      return events;
    }
    // first a scramble up to the window, then a slow climb
    goat.y = goat.y > at.fromY ? goat.y - REACH_SPEED * dt : goat.y - CLIMB_SPEED * dt;
    if (goat.y - 22 <= win.top) {
      const [x0] = topSpans(world, i)[0];
      goat.x = x0;
      land(goat, { id: win.id, y: win.top, x0, x1: x0 }, world, rng);
      goat.dir = 1;
    }
    return events;
  }

  if (goat.mode === 'leap' || goat.mode === 'chew') {
    const at = goat.target!;
    const label = world.labels.find((l) => l.id === at.id);
    const toX = label ? (goat.dir === 1 ? label.left : label.right) - goat.dir * MOUTH_X : 0;
    const toY = label ? label.bottom + MOUTH_Y - 6 : 0;
    const gone = !label || toY > world.floor + 0.5
      || (goat.mode === 'chew' && (Math.abs(goat.x - toX) > 1 || Math.abs(goat.y - toY) > 1));
    if (gone || (goat.mode === 'chew' && (goat.t -= dt) <= 0)) {
      if (goat.mode === 'chew') events.push({ type: 'release', goat: goat.id, label: at.id });
      drop(goat);
      return events;
    }
    if (goat.mode === 'leap') {
      at.p = Math.min(1, at.p + dt / LEAP_S);
      goat.x = clamp(at.fromX + (toX - at.fromX) * at.p, HALF, maxX);
      goat.y = Math.min(world.floor, at.fromY + (toY - at.fromY) * at.p - Math.sin(at.p * Math.PI) * 18);
      if (at.p >= 1) {
        goat.x = clamp(toX, HALF, maxX);
        goat.y = Math.min(world.floor, toY);
        set(goat, 'chew', between(rng, 2.2, 3.2));
        events.push({ type: 'bite', goat: goat.id, label: at.id, side: goat.dir === 1 ? -1 : 1 });
      }
    }
    return events;
  }

  if (goat.mode === 'fall') {
    goat.vy = Math.min(MAX_FALL, goat.vy + GRAVITY * dt);
    const from = goat.y;
    const to = from + goat.vy * dt;
    goat.x = clamp(goat.x + goat.vx * dt, HALF, maxX);
    if (goat.vy > 0) {
      let best: Ledge | null = null;
      for (const l of ledges(world)) {
        if (l.id !== 'floor' && within(l, goat.x) && l.y >= from - 0.01 && l.y <= to && (!best || l.y < best.y)) best = l;
      }
      // the floor catches everything, game window or not
      if (!best && to >= world.floor) best = { id: 'floor', y: world.floor, x0: goat.x, x1: goat.x };
      if (best) { land(goat, best, world, rng); return events; }
    }
    goat.y = to;
    return events;
  }

  // standing on something: is it still there?
  const perch = goat.perch;
  const all = ledges(world);
  let here: Ledge | undefined;
  if (perch?.id === 'floor') {
    if (world.floor - goat.y > 1) { drop(goat); events.push({ type: 'fall', goat: goat.id }); return events; }
    goat.y = world.floor;
    if (offLimits(goat, world)) return events;
    here = all.find((l) => l.id === 'floor' && within(l, goat.x));
  } else {
    const win = perch && world.wins.find((w) => w.id === perch.id);
    if (win && win.left === perch.left && win.top === perch.top) {
      here = all.find((l) => l.id === perch.id && within(l, goat.x));
    }
  }
  if (!here) { drop(goat); events.push({ type: 'fall', goat: goat.id }); return events; }

  goat.t -= dt;
  if (goat.mode === 'walk') {
    const nx = goat.x + goat.dir * SPEED * dt;
    if (tryClimb(goat, nx, world, rng)) return events;
    if (nx < here.x0 || nx > here.x1) {
      const win = world.wins.find((w) => w.id === here!.id);
      // off the left end of a window it may simply carry on walking
      if (goat.dir === -1 && win && here.x0 <= win.left + EDGE_L + 2.5 && win.left - HALF >= HALF && rng() < 0.45) {
        goat.x = win.left - HALF;
        drop(goat);
        goat.vx = -18;
        events.push({ type: 'fall', goat: goat.id });
        return events;
      }
      goat.x = clamp(goat.x, here.x0, here.x1);
      goat.dir = goat.dir === 1 ? -1 : 1;
      set(goat, 'stand', between(rng, 0.8, 2.5));
      return events;
    }
    goat.x = nx;
  }
  if (goat.t <= 0) choose(goat, world, rng, taken, events);
  return events;
}
