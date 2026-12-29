// The desktop zoo's rules: where animals can stand, when they fall, and what each kind does next.
// Pure math in CSS pixels: x is the animal's horizontal centre, y is where its feet (or claws) are.
import {
  EDGE_L,
  GOAT_H,
  GRAVITY,
  HALF,
  MAX_FALL,
  MOUTH_X,
  MOUTH_Y,
  NOSE,
  REACH,
  between,
  clamp,
  drop,
  landOn,
  ledges,
  offLimits,
  setMode,
  topSpans,
  within,
  type Goat,
  type GoatEvent,
  type Label,
  type Ledge,
  type Pet,
  type Rng,
  type StepContext,
  type World,
} from './core';
import { stepCat, stepDog, stepRabbit } from './behaviors/furry';
import { stepCapybara, stepHyrax, stepTortoise } from './behaviors/chill';
import { stepBird, stepSloth, stepSnake } from './behaviors/acrobats';

export {
  BUTTONS_W,
  GOAT_H,
  HALF,
  MOUTH_X,
  MOUTH_Y,
  REACH,
  bottomSpans,
  carry,
  createGoat,
  createPet,
  drop,
  grounded,
  hop,
  ledges,
  ledgesFor,
  letGo,
  offLimits,
  petHalf,
  petHeight,
  petNose,
  petSpeed,
  pickUp,
  place,
  snakePerimeterPoint,
  type Box,
  type ClickEvent,
  type CrawlState,
  type Goat,
  type GoatEvent,
  type Label,
  type Ledge,
  type MeetKind,
  type Mode,
  type Perch,
  type Pet,
  type PetEvent,
  type PointerState,
  type Rng,
  type StepContext,
  type Win,
  type World,
} from './core';

const SPEED = 20;
const CLIMB_SPEED = 26;
const REACH_SPEED = 150;
/** how high above its feet a goat will leap for an icon's label */
const LEAP_UP = 170;
const LEAP_SIDE = 90;
const LEAP_S = 0.55;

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
    setMode(goat, 'climb', 0);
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
  setMode(goat, 'leap', 0);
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

function chooseGoat(goat: Goat, world: World, rng: Rng, taken: ReadonlySet<string>, events: GoatEvent[]): void {
  const r = rng();
  const speed = SPEED * (goat.pace || 1);
  if (goat.mode === 'sleep') { goat.awake = 0; setMode(goat, 'stand', between(rng, 2, 4)); return; }
  if (goat.mode === 'sit') {
    if (goat.awake > 45 && r < 0.6) { setMode(goat, 'sleep', between(rng, 14, 30)); events.push({ type: 'nap', goat: goat.id }); }
    else setMode(goat, 'stand', between(rng, 2, 4));
    return;
  }
  if (r < (goat.mode === 'walk' ? 0.6 : 0.3) && leapFor(goat, world, taken)) return;
  if (goat.mode === 'walk') {
    if (r < 0.75) setMode(goat, 'stand', between(rng, 2, 6));
    else setMode(goat, 'sit', between(rng, 6, 14));
    return;
  }
  if (r < 0.62) {
    // now and then it is hungry and walks up to a label
    const spot = rng() < 0.4 ? labelSpot(goat, world, taken) : null;
    if (spot !== null && Math.abs(spot - goat.x) > speed / 2) {
      goat.dir = spot > goat.x ? 1 : -1;
      setMode(goat, 'walk', Math.abs(spot - goat.x) / speed);
      return;
    }
    if (rng() < 0.3) goat.dir = goat.dir === 1 ? -1 : 1;
    setMode(goat, 'walk', between(rng, 4, 11));
  } else if (r < 0.84) setMode(goat, 'sit', between(rng, 6, 14));
  else { goat.dir = goat.dir === 1 ? -1 : 1; setMode(goat, 'stand', between(rng, 2, 5)); }
}

function stepGoat(goat: Goat, world: World, dt: number, rng: Rng, taken: ReadonlySet<string>, events: GoatEvent[]): void {
  if (goat.mode === 'held') return;
  const maxX = Math.max(HALF, world.w - HALF);
  if (goat.mode !== 'climb') goat.x = clamp(goat.x, HALF, maxX);
  goat.y = Math.min(goat.y, world.floor);
  goat.awake += dt;
  const pace = goat.pace || 1;

  if (goat.mode === 'climb') {
    const at = goat.target!;
    const i = world.wins.findIndex((w) => w.id === at.id);
    const win = world.wins[i];
    if (!win || win.moving || win.left !== at.left || win.top !== at.top || goat.y > world.floor
      || !sideClear(world, i, goat.y) || !topSpans(world, i).length) {
      goat.x = clamp(goat.x - 14, HALF, maxX);
      drop(goat);
      events.push({ type: 'fall', goat: goat.id });
      return;
    }
    // first a scramble up to the window, then a slow climb
    goat.y = goat.y > at.fromY ? goat.y - REACH_SPEED * dt : goat.y - CLIMB_SPEED * pace * dt;
    if (goat.y - 22 <= win.top) {
      const [x0] = topSpans(world, i)[0];
      goat.x = x0;
      landOn(goat, { id: win.id, y: win.top, x0, x1: x0 }, world, rng, events);
      goat.dir = 1;
    }
    return;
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
      return;
    }
    if (goat.mode === 'leap') {
      at.p = Math.min(1, at.p + dt / LEAP_S);
      goat.x = clamp(at.fromX + (toX - at.fromX) * at.p, HALF, maxX);
      goat.y = Math.min(world.floor, at.fromY + (toY - at.fromY) * at.p - Math.sin(at.p * Math.PI) * 18);
      if (at.p >= 1) {
        goat.x = clamp(toX, HALF, maxX);
        goat.y = Math.min(world.floor, toY);
        setMode(goat, 'chew', between(rng, 2.2, 3.2));
        events.push({ type: 'bite', goat: goat.id, label: at.id, side: goat.dir === 1 ? -1 : 1 });
      }
    }
    return;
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
      if (best) { landOn(goat, best, world, rng, events); return; }
    }
    goat.y = to;
    return;
  }

  // standing on something: is it still there?
  const perch = goat.perch;
  const all = ledges(world);
  let here: Ledge | undefined;
  if (perch?.id === 'floor') {
    if (world.floor - goat.y > 1) { drop(goat); events.push({ type: 'fall', goat: goat.id }); return; }
    goat.y = world.floor;
    if (offLimits(goat, world)) return;
    here = all.find((l) => l.id === 'floor' && within(l, goat.x));
  } else {
    const win = perch && world.wins.find((w) => w.id === perch.id);
    if (win && win.left === perch.left && win.top === perch.top) {
      here = all.find((l) => l.id === perch.id && within(l, goat.x));
    }
  }
  if (!here) { drop(goat); events.push({ type: 'fall', goat: goat.id }); return; }

  goat.t -= dt;
  if (goat.mode === 'walk') {
    const nx = goat.x + goat.dir * SPEED * pace * dt;
    if (tryClimb(goat, nx, world, rng)) return;
    if (nx < here.x0 || nx > here.x1) {
      const win = world.wins.find((w) => w.id === here!.id);
      // off the left end of a window it may simply carry on walking
      if (goat.dir === -1 && win && here.x0 <= win.left + EDGE_L + 2.5 && win.left - HALF >= HALF && rng() < 0.45) {
        goat.x = win.left - HALF;
        drop(goat);
        goat.vx = -18;
        events.push({ type: 'fall', goat: goat.id });
        return;
      }
      goat.x = clamp(goat.x, here.x0, here.x1);
      goat.dir = goat.dir === 1 ? -1 : 1;
      setMode(goat, 'stand', between(rng, 0.8, 2.5));
      return;
    }
    goat.x = nx;
  }
  if (goat.t <= 0) chooseGoat(goat, world, rng, taken, events);
}

export function step(
  pet: Pet,
  world: World,
  dt: number,
  rng: Rng,
  taken: ReadonlySet<string> = new Set(),
  ctx: StepContext = {},
): GoatEvent[] {
  const events: GoatEvent[] = [];
  switch (pet.kind) {
    case 'goat': stepGoat(pet, world, dt, rng, taken, events); break;
    case 'cat': stepCat(pet, world, dt, rng, ctx, events); break;
    case 'dog': stepDog(pet, world, dt, rng, ctx, events); break;
    case 'rabbit': stepRabbit(pet, world, dt, rng, ctx, events); break;
    case 'capybara': stepCapybara(pet, world, dt, rng, ctx, events); break;
    case 'hyrax': stepHyrax(pet, world, dt, rng, ctx, events); break;
    case 'tortoise': stepTortoise(pet, world, dt, rng, ctx, events); break;
    case 'snake': stepSnake(pet, world, dt, rng, ctx, events); break;
    case 'bird': stepBird(pet, world, dt, rng, ctx, events); break;
    case 'sloth': stepSloth(pet, world, dt, rng, ctx, events); break;
  }
  return events;
}

/** Step a whole group of animals together so peer meetings and nearby landings propagate in one tick. */
export function stepAll(
  pets: readonly Pet[],
  world: World,
  dt: number,
  rng: Rng,
  taken: ReadonlySet<string> = new Set(),
  ctx: Omit<StepContext, 'peers' | 'landings'> = {},
  prevLandings: ReadonlyArray<{ id: number; x: number; y: number }> = [],
): { events: GoatEvent[]; landings: Array<{ id: number; x: number; y: number }> } {
  const allEvents: GoatEvent[] = [];
  const landings: Array<{ id: number; x: number; y: number }> = [...prevLandings];
  const fullCtx: StepContext = { ...ctx, peers: pets, landings };
  for (let i = 0; i < pets.length; i++) {
    const evs = step(pets[i], world, dt, rng, taken, fullCtx);
    for (let j = 0; j < evs.length; j++) {
      const e = evs[j];
      allEvents.push(e);
      if (e.type === 'land') landings.push({ id: e.goat, x: e.x, y: e.y });
    }
  }
  // Return only fresh landings from this tick for callers that persist across ticks
  return { events: allEvents, landings: landings.slice(prevLandings.length) };
}
