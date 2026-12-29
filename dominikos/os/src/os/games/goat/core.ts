// Shared types, geometry, and physics helpers for all ten Desktop Zoo kinds.
// Pure math in CSS pixels: x is the animal's horizontal centre, y is where its feet (or claws) are.
import { SPECIES, type PetKind } from './species';

export const GOAT_H = 44;
export const HALF = 16;
/** how far the goat's head reaches from the middle, whichever way it looks */
export const NOSE = 30;
/** The right end of a title bar belongs to its buttons. */
export const BUTTONS_W = 104;
export const EDGE_L = 8;
export const GRAVITY = 900;
export const MAX_FALL = 520;
/** how far below a window's side a goat can still catch hold of it */
export const REACH = 130;
/** from the goat's feet to its mouth */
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
  /** the game being played: animals keep off it */
  game: (Box & { id: string }) | null;
  labels: Label[];
}

export type Mode =
  // shared + goat
  | 'fall' | 'stand' | 'walk' | 'sit' | 'sleep' | 'climb' | 'leap' | 'chew' | 'held'
  // cat
  | 'lounge' | 'stalk' | 'pounce' | 'wash' | 'arch'
  // dog
  | 'trot' | 'fetch' | 'wag' | 'sniff' | 'dig'
  // hyrax
  | 'sun' | 'guard' | 'huddle' | 'dash'
  // capybara
  | 'bath'
  // snake
  | 'crawl' | 'flick'
  // bird
  | 'fly' | 'hop' | 'peck' | 'ride'
  // sloth
  | 'hang' | 'float'
  // rabbit
  | 'listen' | 'binky' | 'burrow'
  // tortoise
  | 'hide' | 'rock';

export interface Perch { id: string; left: number; top: number }

export interface CrawlState {
  winId: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
  /** Distance clockwise from top-left along window perimeter */
  s: number;
  /** +1 clockwise, -1 counter-clockwise */
  cw: 1 | -1;
  /** Bitmask of sides visited: 1=top, 2=right, 4=bottom, 8=left */
  visited: number;
}

export interface Goat {
  id: number;
  kind: PetKind;
  /** Size variant in [0.9, 1.1] */
  scale: number;
  /** Coat palette index */
  coat: number;
  /** Individual pace multiplier in [0.85, 1.15] */
  pace: number;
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
  /** target window, label, or spot */
  target: (Perch & { fromX: number; fromY: number; p: number }) | null;
  /** short text speech bubble, e.g. hyrax "awawa" */
  bubble?: string;
  /** snake perimeter crawl state */
  crawl?: CrawlState;
  /** host animal id (bird riding) or social partner id */
  partnerId?: number | null;
  /** last desktop click sequence handled (dog fetch) */
  seenClick?: number;
  /** extra per-mode state (e.g. jump height, rock tilt, burrow phase) */
  aux?: number;
  /** y coordinate where current fall started */
  fallY?: number;
}

export type Pet = Goat;

export type MeetKind = 'arch' | 'sniff' | 'huddle' | 'ride' | 'cozy' | 'startle';

export type GoatEvent =
  | { type: 'bite'; goat: number; label: string; side: 1 | -1 }
  | { type: 'release'; goat: number; label: string }
  | { type: 'nap'; goat: number }
  | { type: 'fall'; goat: number }
  | { type: 'land'; goat: number; x: number; y: number }
  | { type: 'awawa'; goat: number }
  | { type: 'meet'; kind: MeetKind; goat: number; other: number };

export type PetEvent = GoatEvent;

export type Rng = () => number;

export interface Ledge { id: string; y: number; x0: number; x1: number }

export interface PointerState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  speed: number;
  /** seconds since pointer last moved */
  idle: number;
  inside: boolean;
}

export interface ClickEvent {
  x: number;
  y: number;
  seq: number;
}

export interface StepContext {
  activeWinId?: string | null;
  pointer?: PointerState;
  click?: ClickEvent | null;
  peers?: readonly Pet[];
  landings?: ReadonlyArray<{ id: number; x: number; y: number }>;
}

const GROUNDED_MODES = new Set<Mode>([
  'stand', 'walk', 'sit', 'sleep',
  'lounge', 'stalk', 'wash', 'arch',
  'trot', 'fetch', 'wag', 'sniff', 'dig',
  'sun', 'guard', 'huddle', 'dash',
  'bath', 'flick', 'peck', 'listen', 'hide', 'rock',
]);

export const grounded = (m: Mode): boolean => GROUNDED_MODES.has(m);

export const within = (l: Ledge, x: number): boolean => x >= l.x0 - 0.5 && x <= l.x1 + 0.5;
export const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
export const between = (rng: Rng, a: number, b: number): number => a + rng() * (b - a);

export function petHeight(pet: Pet): number {
  return SPECIES[pet.kind].height * pet.scale;
}

export function petHalf(pet: Pet): number {
  return SPECIES[pet.kind].half * pet.scale;
}

export function petNose(pet: Pet): number {
  return SPECIES[pet.kind].nose * pet.scale;
}

export function petSpeed(pet: Pet): number {
  return SPECIES[pet.kind].speed * pet.pace;
}

export function setMode(pet: Pet, mode: Mode, t: number): void {
  pet.mode = mode;
  pet.t = t;
  if (mode !== 'guard') pet.bubble = undefined;
  if (mode !== 'crawl') pet.crawl = undefined;
  if (mode !== 'ride' && mode !== 'huddle' && mode !== 'sniff' && mode !== 'arch') pet.partnerId = null;
}

export function createGoat(id: number, x: number, y: number, dir: 1 | -1 = 1): Goat {
  return {
    id,
    kind: 'goat',
    scale: 1,
    coat: 0,
    pace: 1,
    x,
    y,
    vx: 0,
    vy: 0,
    dir,
    mode: 'fall',
    t: 0,
    awake: 0,
    perch: null,
    target: null,
    fallY: y,
  };
}

export function createPet(
  id: number,
  kind: PetKind,
  x: number,
  y: number,
  rng: Rng = Math.random,
  dir: 1 | -1 = rng() < 0.5 ? 1 : -1,
): Pet {
  const spec = SPECIES[kind];
  const scale = Math.round((0.9 + rng() * 0.2) * 100) / 100;
  const coat = Math.floor(rng() * spec.coats.length);
  const pace = Math.round((0.85 + rng() * 0.3) * 100) / 100;
  const startMode: Mode = kind === 'bird' ? 'fly' : kind === 'sloth' ? 'float' : 'fall';
  return {
    id,
    kind,
    scale,
    coat,
    pace,
    x,
    y,
    vx: 0,
    vy: 0,
    dir,
    mode: startMode,
    t: startMode === 'fly' ? 1.5 : 0,
    awake: 0,
    perch: null,
    target: null,
    fallY: y,
  };
}

export type Span = [number, number];

export function cut(spans: Span[], a: number, b: number): Span[] {
  const out: Span[] = [];
  for (const [x0, x1] of spans) {
    if (b <= x0 || a >= x1) { out.push([x0, x1]); continue; }
    if (a - x0 >= 2) out.push([x0, a]);
    if (x1 - b >= 2) out.push([b, x1]);
  }
  return out;
}

/** True when an animal of height h with its feet at y would be drawn over this box. */
export const reaches = (b: Box, y: number, h = GOAT_H): boolean => b.top <= y + 2 && b.bottom > y - h;

/** The stretches of one window's top edge an animal can stand on (never over titlebar buttons). */
export function topSpans(world: World, i: number, h = GOAT_H, half = HALF, nose = NOSE): Span[] {
  const win = world.wins[i];
  if (win.moving || win.id === world.game?.id) return [];
  if (win.top < h || win.top > world.floor - 8) return [];
  const x0 = Math.max(half, win.left + EDGE_L + 2);
  const x1 = Math.min(world.w - half, win.right - BUTTONS_W - half);
  if (x1 - x0 < 8) return [];
  let spans: Span[] = [[x0, x1]];
  for (let j = i + 1; j < world.wins.length; j++) {
    const over = world.wins[j];
    if (reaches(over, win.top, h)) spans = cut(spans, over.left - half + 4, over.right + half - 4);
  }
  const g = world.game;
  if (g && reaches(g, win.top, h)) spans = cut(spans, g.left - nose, g.right + nose);
  return spans;
}

/** Every place to walk for a goat (preserved verbatim for goat tests). */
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

/** Every place to stand/walk for a specific pet (sloth never gets window tops). */
export function ledgesFor(world: World, pet: Pet): Ledge[] {
  if (pet.kind === 'goat' && pet.scale === 1) return ledges(world);
  const h = petHeight(pet);
  const half = petHalf(pet);
  const nose = petNose(pet);
  let floor: Span[] = [[half, Math.max(half, world.w - half)]];
  const g = world.game;
  if (g && reaches(g, world.floor, h)) floor = cut(floor, g.left - nose, g.right + nose);
  const out: Ledge[] = floor.map(([x0, x1]) => ({ id: 'floor', y: world.floor, x0, x1 }));
  if (pet.kind === 'sloth') return out; // sloth never stands or walks on top of a window
  world.wins.forEach((win, i) => {
    for (const [x0, x1] of topSpans(world, i, h, half, nose)) out.push({ id: win.id, y: win.top, x0, x1 });
  });
  return out;
}

/** Bottom spans of a window where a sloth can hang upside down (body hangs downward from win.bottom). */
export function bottomSpans(world: World, i: number, h: number, half: number, nose: number): Span[] {
  const win = world.wins[i];
  if (win.moving || win.id === world.game?.id) return [];
  if (win.bottom < 12 || win.bottom + h + 4 > world.floor) return [];
  const x0 = Math.max(half + 4, win.left + half + 6);
  const x1 = Math.min(world.w - half - 4, win.right - half - 6);
  if (x1 - x0 < 24) return [];
  let spans: Span[] = [[x0, x1]];
  for (let j = i + 1; j < world.wins.length; j++) {
    const over = world.wins[j];
    if (over.top < win.bottom + h && over.bottom > win.bottom - 2) {
      spans = cut(spans, over.left - half, over.right + half);
    }
  }
  const g = world.game;
  if (g && g.top < win.bottom + h && g.bottom > win.bottom - 2) {
    spans = cut(spans, g.left - nose, g.right + nose);
  }
  return spans;
}

/** True while any of the animal would be over the game being played. */
export function offLimits(pet: Pet, world: World): boolean {
  const g = world.game;
  if (!g) return false;
  if (pet.kind === 'goat') {
    if (pet.mode === 'climb') {
      return pet.x > g.left && pet.x - GOAT_H < g.right
        && pet.y + 18 > g.top && pet.y - NOSE < g.bottom;
    }
    return pet.x + NOSE > g.left && pet.x - NOSE < g.right
      && pet.y > g.top + 2 && pet.y - GOAT_H < g.bottom;
  }
  const h = petHeight(pet);
  const nose = petNose(pet);
  if (pet.mode === 'hang') {
    return pet.x + nose > g.left && pet.x - nose < g.right
      && pet.y + h > g.top && pet.y < g.bottom;
  }
  if (pet.mode === 'crawl' && pet.crawl) {
    const pad = Math.max(12, h + 2);
    return pet.x + pad > g.left && pet.x - pad < g.right
      && pet.y + pad > g.top && pet.y - pad < g.bottom;
  }
  return pet.x + nose > g.left && pet.x - nose < g.right
    && pet.y > g.top + 2 && pet.y - h < g.bottom;
}

export function drop(pet: Pet, vy = 0): void {
  pet.fallY = pet.y;
  pet.vy = vy;
  pet.perch = null;
  pet.target = null;
  if (pet.kind === 'bird') {
    setMode(pet, 'fly', 1.4);
  } else if (pet.kind === 'sloth') {
    setMode(pet, 'float', 0);
  } else {
    setMode(pet, 'fall', 0);
  }
}

export function landOn(pet: Pet, ledge: Ledge, world: World, rng: Rng, events?: GoatEvent[]): void {
  const win = world.wins.find((w) => w.id === ledge.id);
  const fellDist = pet.fallY !== undefined ? ledge.y - pet.fallY : 0;
  pet.y = ledge.y;
  pet.vx = 0;
  pet.vy = 0;
  pet.perch = { id: ledge.id, left: win?.left ?? 0, top: win?.top ?? 0 };
  if (events) events.push({ type: 'land', goat: pet.id, x: pet.x, y: pet.y });
  // Tortoise lands on its shell and rocks when falling from noticeable height
  if (pet.kind === 'tortoise' && fellDist > 42) {
    pet.aux = 1;
    setMode(pet, 'rock', between(rng, 2.2, 3.6));
    return;
  }
  setMode(pet, 'stand', between(rng, 1.2, 3));
}

/** Set down at once, for a visitor who wants things still. */
export function place(pet: Pet, world: World): void {
  const half = pet.kind === 'goat' ? HALF : petHalf(pet);
  pet.x = clamp(pet.x, half, Math.max(half, world.w - half));
  pet.y = world.floor;
  pet.vx = 0;
  pet.vy = 0;
  pet.target = null;
  pet.crawl = undefined;
  pet.bubble = undefined;
  pet.partnerId = null;
  pet.perch = { id: 'floor', left: 0, top: 0 };
  setMode(pet, 'sit', 1e9);
}

/** A little jump of surprise (when a new window opens). */
export function hop(pet: Pet): void {
  // Capybara: nothing upsets it.
  if (pet.kind === 'capybara') return;
  if (pet.kind === 'sloth' && pet.mode === 'hang') return;
  if (pet.kind === 'tortoise') {
    if (grounded(pet.mode)) setMode(pet, 'hide', 2.4);
    return;
  }
  if (pet.kind === 'bird') {
    if (grounded(pet.mode) || pet.mode === 'ride') drop(pet, -140);
    return;
  }
  if (!grounded(pet.mode)) return;
  drop(pet, -180);
}

export function pickUp(pet: Pet): void {
  setMode(pet, 'held', 0);
  pet.perch = null;
  pet.target = null;
  pet.vx = 0;
  pet.vy = 0;
}

export function carry(pet: Pet, x: number, y: number, world: World): void {
  const half = pet.kind === 'goat' ? HALF : petHalf(pet);
  const h = pet.kind === 'goat' ? GOAT_H : petHeight(pet);
  pet.x = clamp(x, half, Math.max(half, world.w - half));
  pet.y = clamp(y, Math.min(h, world.floor), world.floor);
}

export function letGo(pet: Pet, world: World): void {
  if (pet.kind === 'sloth') {
    // Check if released right near screen top or a window bottom edge -> grab and hang!
    if (pet.y <= 46) {
      pet.y = 0;
      pet.perch = { id: 'ceiling', left: 0, top: 0 };
      setMode(pet, 'hang', 12);
      return;
    }
    const h = petHeight(pet);
    const half = petHalf(pet);
    const nose = petNose(pet);
    for (let i = world.wins.length - 1; i >= 0; i--) {
      const win = world.wins[i];
      if (Math.abs(pet.y - win.bottom) <= 22) {
        const spans = bottomSpans(world, i, h, half, nose);
        const hit = spans.find(([x0, x1]) => pet.x >= x0 && pet.x <= x1);
        if (hit) {
          pet.y = win.bottom;
          pet.perch = { id: win.id, left: win.left, top: win.bottom };
          setMode(pet, 'hang', 12);
          return;
        }
      }
    }
    drop(pet);
    return;
  }
  // Released just under an edge still counts as putting it on the edge
  const near = ledgesFor(world, pet).find((l) => within(l, pet.x) && l.y <= pet.y && pet.y - l.y <= 14);
  if (near) pet.y = near.y - 0.5;
  drop(pet);
}

/** Verify a grounded pet's perch is still intact; returns the ledge or undefined. */
export function currentLedge(pet: Pet, world: World): Ledge | undefined {
  const perch = pet.perch;
  const all = ledgesFor(world, pet);
  if (perch?.id === 'floor') {
    if (world.floor - pet.y > 1) return undefined;
    pet.y = world.floor;
    if (offLimits(pet, world)) return { id: 'floor', y: world.floor, x0: pet.x, x1: pet.x };
    return all.find((l) => l.id === 'floor' && within(l, pet.x));
  }
  const win = perch && world.wins.find((w) => w.id === perch.id);
  if (win && win.left === perch.left && win.top === perch.top) {
    return all.find((l) => l.id === perch.id && within(l, pet.x));
  }
  return undefined;
}

/** Standard gravity step for non-bird, non-sloth falling animals. */
export function stepFall(
  pet: Pet,
  world: World,
  dt: number,
  rng: Rng,
  events: GoatEvent[],
  allowWindows = true,
): void {
  const half = pet.kind === 'goat' ? HALF : petHalf(pet);
  const maxX = Math.max(half, world.w - half);
  pet.vy = Math.min(MAX_FALL, pet.vy + GRAVITY * dt);
  const from = pet.y;
  const to = from + pet.vy * dt;
  pet.x = clamp(pet.x + pet.vx * dt, half, maxX);
  if (pet.vy > 0) {
    let best: Ledge | null = null;
    if (allowWindows) {
      for (const l of ledgesFor(world, pet)) {
        if (l.id !== 'floor' && within(l, pet.x) && l.y >= from - 0.01 && l.y <= to && (!best || l.y < best.y)) {
          best = l;
        }
      }
    }
    if (!best && to >= world.floor) best = { id: 'floor', y: world.floor, x0: pet.x, x1: pet.x };
    if (best) {
      landOn(pet, best, world, rng, events);
      return;
    }
  }
  pet.y = Math.min(to, world.floor);
}

/** Point + outward normal + side index (0=top, 1=right, 2=bottom, 3=left) along a window perimeter. */
export function snakePerimeterPoint(
  rect: { left: number; top: number; right: number; bottom: number },
  rawS: number,
): { x: number; y: number; nx: number; ny: number; side: 0 | 1 | 2 | 3; mask: number } {
  const w = Math.max(1, rect.right - rect.left);
  const h = Math.max(1, rect.bottom - rect.top);
  const p = 2 * (w + h);
  const s = ((rawS % p) + p) % p;
  if (s < w) return { x: rect.left + s, y: rect.top, nx: 0, ny: -1, side: 0, mask: 1 };
  if (s < w + h) return { x: rect.right, y: rect.top + (s - w), nx: 1, ny: 0, side: 1, mask: 2 };
  if (s < 2 * w + h) return { x: rect.right - (s - w - h), y: rect.bottom, nx: 0, ny: 1, side: 2, mask: 4 };
  return { x: rect.left, y: rect.bottom - (s - 2 * w - h), nx: -1, ny: 0, side: 3, mask: 8 };
}
