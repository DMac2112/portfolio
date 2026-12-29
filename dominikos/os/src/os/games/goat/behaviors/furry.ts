// Pure behavior rules for the furry desktop pets: cat, dog, and rabbit.
// All coordinates are CSS pixels; x is horizontal centre and y is feet height.
import {
  between,
  clamp,
  currentLedge,
  drop,
  landOn,
  ledgesFor,
  offLimits,
  petHalf,
  petHeight,
  petNose,
  petSpeed,
  setMode,
  stepFall,
  within,
  type GoatEvent,
  type Ledge,
  type Pet,
  type Rng,
  type StepContext,
  type World,
} from '../core';

/** Clamp x inside the screen margins for this pet's footprint. */
function clampX(x: number, pet: Pet, world: World): number {
  const half = petHalf(pet);
  const minX = Math.min(half, Math.max(0, world.w));
  const maxX = Math.max(minX, world.w - half);
  if (!Number.isFinite(x)) return minX;
  return clamp(x, minX, maxX);
}

/** True when placing the pet's feet at (x, y) would overlap the active game box. */
function boxBlocks(x: number, y: number, pet: Pet, world: World): boolean {
  const g = world.game;
  if (!g) return false;
  const h = petHeight(pet);
  const nose = petNose(pet);
  return x + nose > g.left && x - nose < g.right && y > g.top + 2 && y - h < g.bottom;
}

/** Decrement a positive cooldown stored in pet.aux. */
function tickCooldown(pet: Pet, dt: number): void {
  if (pet.aux && pet.aux > 0) pet.aux = Math.max(0, pet.aux - dt);
}

/** Verify the pet's current perch still exists when feet are lifted (e.g. mid-hop). */
function verifyPerchLedge(pet: Pet, world: World): Ledge | undefined {
  const perch = pet.perch;
  if (!perch) return undefined;
  const all = ledgesFor(world, pet);
  if (perch.id === 'floor') {
    if (boxBlocks(pet.x, world.floor, pet, world)) {
      return { id: 'floor', y: world.floor, x0: pet.x, x1: pet.x };
    }
    return all.find((l) => l.id === 'floor' && within(l, pet.x));
  }
  const win = world.wins.find((w) => w.id === perch.id);
  if (win && win.left === perch.left && win.top === perch.top) {
    return all.find((l) => l.id === perch.id && within(l, pet.x));
  }
  return undefined;
}

/** Common preamble: bail if held or invalid dt, clamp bounds, and tick awake. */
function beginStep(pet: Pet, world: World, dt: number): boolean {
  if (pet.mode === 'held' || !Number.isFinite(dt) || dt <= 0) return false;
  pet.x = clampX(pet.x, pet, world);
  pet.y = clamp(Number.isFinite(pet.y) ? pet.y : world.floor, 0, Math.max(0, world.floor));
  pet.awake += dt;
  return true;
}

/** Verify grounded perch; drops and emits a fall event if missing. */
function checkGrounded(pet: Pet, world: World, events: GoatEvent[]): Ledge | null {
  const here = currentLedge(pet, world);
  if (!here) {
    pet.aux = undefined;
    drop(pet);
    events.push({ type: 'fall', goat: pet.id });
    return null;
  }
  return here;
}

/** Walk along the current ledge, turning around cleanly at either end. */
function walkLedge(
  pet: Pet,
  here: Ledge,
  speed: number,
  dt: number,
  rng: Rng,
  turnStandMin = 0.8,
  turnStandMax = 2.0,
): boolean {
  const nx = pet.x + pet.dir * speed * dt;
  if (nx < here.x0 || nx > here.x1) {
    pet.x = clamp(nx, here.x0, here.x1);
    pet.dir = pet.dir === 1 ? -1 : 1;
    setMode(pet, 'stand', between(rng, turnStandMin, turnStandMax));
    return false;
  }
  pet.x = nx;
  return true;
}

// ------------------------------------------------------------------------ Cat

const CAT_LEAP_S = 0.48;
const CAT_POUNCE_S = 0.42;

/** Find the preferred window ledge for the cat to lounge on (active window first). */
function preferredCatWindowId(world: World, ctx: StepContext): string | null {
  if (ctx.activeWinId && ctx.activeWinId !== world.game?.id) return ctx.activeWinId;
  for (let i = world.wins.length - 1; i >= 0; i--) {
    const w = world.wins[i];
    if (!w.moving && w.id !== world.game?.id) return w.id;
  }
  return null;
}

/** Pick a reachable window ledge within leap range, favouring the active window. */
function findCatLeapTarget(
  pet: Pet,
  world: World,
  ctx: StepContext,
  rng: Rng,
): { ledge: Ledge; x: number } | null {
  const prefId = preferredCatWindowId(world, ctx);
  const winLedges = ledgesFor(world, pet).filter((l) => l.id !== 'floor' && l.id !== pet.perch?.id);
  if (!winLedges.length) return null;

  const reachable = (l: Ledge): { ledge: Ledge; x: number } | null => {
    if (Math.abs(l.y - pet.y) > 240) return null;
    const x = clamp(pet.x, l.x0, l.x1);
    if (Math.abs(x - pet.x) > 220) return null;
    const pad = Math.min(14, (l.x1 - l.x0) * 0.25);
    const destX = clamp(
      x + (l.x1 - l.x0 > 28 ? between(rng, -pad, pad) : 0),
      l.x0,
      l.x1,
    );
    if (boxBlocks(destX, l.y, pet, world)) return null;
    return { ledge: l, x: destX };
  };

  if (prefId) {
    for (const l of winLedges) {
      if (l.id === prefId) {
        const hit = reachable(l);
        if (hit) return hit;
      }
    }
  }
  for (const l of winLedges) {
    const hit = reachable(l);
    if (hit) return hit;
  }
  return null;
}

/** Start a parabolic pounce toward the pointer (clamped to screen and off-game). */
function startCatPounce(pet: Pet, here: Ledge, world: World, ctx: StepContext): boolean {
  const ptr = ctx.pointer;
  const rawX = ptr?.inside ? pet.x + clamp(ptr.x - pet.x, -120, 120) : pet.x + pet.dir * 64;
  let targetX = clampX(rawX, pet, world);
  const targetY = here.y;
  if (boxBlocks(targetX, targetY, pet, world)) {
    targetX = clamp(targetX, here.x0, here.x1);
    if (boxBlocks(targetX, targetY, pet, world)) return false;
  }
  pet.dir = targetX >= pet.x ? 1 : -1;
  pet.perch = null;
  pet.target = { id: 'pounce', left: targetX, top: targetY, fromX: pet.x, fromY: pet.y, p: 0 };
  setMode(pet, 'pounce', CAT_POUNCE_S);
  return true;
}

/** Choose the cat's next grounded action. */
function chooseCat(
  pet: Pet,
  here: Ledge,
  world: World,
  rng: Rng,
  ctx: StepContext,
  events: GoatEvent[],
): void {
  if (pet.mode === 'sleep') {
    pet.awake = 0;
    setMode(pet, 'stand', between(rng, 1.5, 3));
    return;
  }
  if (pet.mode === 'arch') {
    pet.aux = between(rng, 6, 10);
    setMode(pet, 'stand', between(rng, 1.2, 2.5));
    return;
  }
  if (pet.mode === 'sit' || pet.mode === 'lounge') {
    if (pet.awake > 35 && rng() < 0.55) {
      setMode(pet, 'sleep', between(rng, 10, 20));
      events.push({ type: 'nap', goat: pet.id });
      return;
    }
    if (pet.mode === 'sit' && rng() < 0.45) {
      setMode(pet, 'wash', between(rng, 3.5, 6.5));
      return;
    }
  }

  const prefWin = preferredCatWindowId(world, ctx);
  if (prefWin && here.id === prefWin) {
    if (pet.mode !== 'lounge' && rng() < 0.72) {
      setMode(pet, 'lounge', between(rng, 6, 14));
      return;
    }
  } else if (rng() < 0.48) {
    const hopTo = findCatLeapTarget(pet, world, ctx, rng);
    if (hopTo) {
      pet.dir = hopTo.x >= pet.x ? 1 : -1;
      pet.perch = null;
      pet.target = {
        id: hopTo.ledge.id,
        left: hopTo.x,
        top: hopTo.ledge.y,
        fromX: pet.x,
        fromY: pet.y,
        p: 0,
      };
      setMode(pet, 'leap', CAT_LEAP_S);
      return;
    }
  }

  const r = rng();
  if (pet.mode === 'walk') {
    if (r < 0.45) setMode(pet, 'stand', between(rng, 1.5, 3.5));
    else if (r < 0.75) setMode(pet, 'sit', between(rng, 4, 9));
    else setMode(pet, 'wash', between(rng, 3.5, 6.5));
    return;
  }
  if (pet.mode === 'wash') {
    if (r < 0.55) setMode(pet, 'stand', between(rng, 1.5, 3));
    else setMode(pet, 'sit', between(rng, 3.5, 8));
    return;
  }
  if (r < 0.44) {
    if (rng() < 0.35) pet.dir = pet.dir === 1 ? -1 : 1;
    setMode(pet, 'walk', between(rng, 2.5, 7));
  } else if (r < 0.68) {
    setMode(pet, 'sit', between(rng, 4, 9));
  } else if (r < 0.9) {
    setMode(pet, 'wash', between(rng, 3.5, 6.5));
  } else {
    pet.dir = pet.dir === 1 ? -1 : 1;
    setMode(pet, 'stand', between(rng, 1.5, 3.2));
  }
}

/** Advance a cat by dt seconds. */
export function stepCat(
  pet: Pet,
  world: World,
  dt: number,
  rng: Rng,
  ctx: StepContext,
  events: GoatEvent[],
): void {
  if (!beginStep(pet, world, dt)) return;

  if (pet.mode === 'fall') {
    stepFall(pet, world, dt, rng, events, true);
    return;
  }

  if (pet.mode === 'leap') {
    const at = pet.target;
    if (!at) {
      drop(pet);
      return;
    }
    const targetLedge = ledgesFor(world, pet).find(
      (l) => l.id === at.id && Math.abs(l.y - at.top) < 1 && within(l, at.left),
    );
    if (!targetLedge || boxBlocks(at.left, targetLedge.y, pet, world)) {
      drop(pet);
      events.push({ type: 'fall', goat: pet.id });
      return;
    }
    at.p = Math.min(1, at.p + dt / CAT_LEAP_S);
    const arc = Math.max(26, Math.abs(at.fromY - targetLedge.y) * 0.25 + 24);
    const nextX = clampX(at.fromX + (at.left - at.fromX) * at.p, pet, world);
    const nextY = clamp(at.fromY + (targetLedge.y - at.fromY) * at.p - Math.sin(at.p * Math.PI) * arc, 0, world.floor);
    pet.x = nextX;
    pet.y = nextY;
    if (at.p >= 1) {
      const win = world.wins.find((w) => w.id === targetLedge.id);
      pet.x = clampX(at.left, pet, world);
      pet.y = targetLedge.y;
      pet.vx = 0;
      pet.vy = 0;
      pet.perch = { id: targetLedge.id, left: win?.left ?? 0, top: win?.top ?? 0 };
      pet.target = null;
      events.push({ type: 'land', goat: pet.id, x: pet.x, y: pet.y });
      setMode(pet, 'lounge', between(rng, 6, 14));
    }
    return;
  }

  if (pet.mode === 'pounce') {
    const at = pet.target;
    if (!at) {
      drop(pet);
      return;
    }
    at.p = Math.min(1, at.p + dt / CAT_POUNCE_S);
    pet.x = clampX(at.fromX + (at.left - at.fromX) * at.p, pet, world);
    const baseY = at.fromY + (at.top - at.fromY) * at.p;
    pet.y = clamp(baseY - Math.sin(at.p * Math.PI) * 42, 0, world.floor);
    if (boxBlocks(pet.x, pet.y, pet, world)) {
      pet.target = null;
      drop(pet);
      return;
    }
    if (at.p >= 1) {
      pet.target = null;
      const landing = ledgesFor(world, pet).find(
        (l) => within(l, pet.x) && Math.abs(l.y - at.top) <= 4 && !boxBlocks(pet.x, l.y, pet, world),
      );
      if (landing) {
        landOn(pet, landing, world, rng, events);
      } else {
        drop(pet);
      }
    }
    return;
  }

  const here = checkGrounded(pet, world, events);
  if (!here) return;
  if (here.id === 'floor' && offLimits(pet, world)) {
    pet.vx = 0;
    return;
  }

  if (pet.mode !== 'arch') tickCooldown(pet, dt);

  // Arch at a nearby dog peer.
  if (pet.mode !== 'arch' && (pet.aux ?? 0) <= 0 && ctx.peers) {
    const dog = ctx.peers.find(
      (p) =>
        p.id !== pet.id &&
        p.kind === 'dog' &&
        p.mode !== 'held' &&
        !offLimits(p, world) &&
        Math.abs(p.x - pet.x) < 105 &&
        Math.abs(p.y - pet.y) < 42,
    );
    if (dog) {
      if (dog.x !== pet.x) pet.dir = dog.x >= pet.x ? 1 : -1;
      pet.aux = 0;
      setMode(pet, 'arch', between(rng, 2, 3.5));
      pet.partnerId = dog.id;
      events.push({ type: 'meet', kind: 'arch', goat: pet.id, other: dog.id });
      return;
    }
  }

  // Stalk a slowly moving pointer nearby.
  const ptr = ctx.pointer;
  if (
    ptr?.inside &&
    pet.mode !== 'arch' &&
    pet.mode !== 'sleep' &&
    pet.mode !== 'stalk' &&
    ptr.speed > 4 &&
    ptr.speed < 240 &&
    Math.hypot(ptr.x - pet.x, ptr.y - (pet.y - 14)) < 170
  ) {
    if (ptr.x !== pet.x) pet.dir = ptr.x >= pet.x ? 1 : -1;
    setMode(pet, 'stalk', between(rng, 1.0, 2.0));
    return;
  }

  pet.t -= dt;

  if (pet.mode === 'stalk') {
    if (ptr?.inside && Math.abs(ptr.x - pet.x) > 4) {
      pet.dir = ptr.x >= pet.x ? 1 : -1;
    }
    const nx = pet.x + pet.dir * petSpeed(pet) * 0.45 * dt;
    pet.x = clamp(nx, here.x0, here.x1);
    if (pet.t <= 0) {
      const close = ptr?.inside && Math.hypot(ptr.x - pet.x, ptr.y - (pet.y - 14)) < 190;
      if ((close || rng() < 0.75) && startCatPounce(pet, here, world, ctx)) return;
      setMode(pet, 'stand', between(rng, 1.0, 2.2));
    }
    return;
  }

  if (pet.mode === 'walk') {
    walkLedge(pet, here, petSpeed(pet), dt, rng);
  }

  if (pet.t <= 0) chooseCat(pet, here, world, rng, ctx, events);
}

// ------------------------------------------------------------------------ Dog

/** Choose the dog's next grounded action. */
function chooseDog(
  pet: Pet,
  here: Ledge,
  world: World,
  rng: Rng,
  ctx: StepContext,
  events: GoatEvent[],
): void {
  if (pet.mode === 'sleep') {
    pet.awake = 0;
    setMode(pet, 'stand', between(rng, 1.5, 3));
    return;
  }
  if (pet.mode === 'sniff') {
    pet.aux = between(rng, 6, 10);
    setMode(pet, 'stand', between(rng, 1.2, 2.5));
    return;
  }
  if (pet.mode === 'wag') {
    pet.aux = between(rng, 4, 7);
    setMode(pet, 'stand', between(rng, 1.2, 2.5));
    return;
  }
  if (pet.mode === 'sit') {
    if (pet.awake > 40 && rng() < 0.6) {
      setMode(pet, 'sleep', between(rng, 10, 20));
      events.push({ type: 'nap', goat: pet.id });
      return;
    }
    setMode(pet, 'stand', between(rng, 1.5, 3));
    return;
  }
  if (pet.mode === 'walk' || pet.mode === 'dig' || pet.mode === 'trot') {
    const r = rng();
    if (r < 0.55) setMode(pet, 'stand', between(rng, 1.5, 3.5));
    else if (r < 0.85) setMode(pet, 'sit', between(rng, 4, 9));
    else setMode(pet, 'wag', between(rng, 2, 4));
    return;
  }

  const r = rng();
  if (here.id === 'floor' && r < 0.24) {
    setMode(pet, 'dig', between(rng, 2.5, 4.5));
    return;
  }
  if (r < 0.72) {
    // Periodically walk toward a peer on the same floor span so sniffs happen reliably.
    if (here.id === 'floor' && ctx.peers && rng() < 0.5) {
      const peer = ctx.peers.find(
        (p) =>
          p.id !== pet.id &&
          p.mode !== 'held' &&
          p.mode !== 'burrow' &&
          p.mode !== 'fly' &&
          Math.abs(p.y - world.floor) < 15 &&
          within(here, p.x) &&
          Math.abs(p.x - pet.x) > 30,
      );
      if (peer) {
        pet.dir = peer.x >= pet.x ? 1 : -1;
        const travel = Math.max(1.2, Math.abs(peer.x - pet.x) / petSpeed(pet));
        setMode(pet, 'walk', Math.min(travel, 8));
        return;
      }
    }
    if (rng() < 0.35) pet.dir = pet.dir === 1 ? -1 : 1;
    setMode(pet, 'walk', between(rng, 2.5, 7));
  } else if (r < 0.9) {
    setMode(pet, 'sit', between(rng, 4, 10));
  } else {
    pet.dir = pet.dir === 1 ? -1 : 1;
    setMode(pet, 'stand', between(rng, 1.2, 3));
  }
}

/** Advance a dog by dt seconds. */
export function stepDog(
  pet: Pet,
  world: World,
  dt: number,
  rng: Rng,
  ctx: StepContext,
  events: GoatEvent[],
): void {
  if (!beginStep(pet, world, dt)) return;

  if (pet.mode === 'fall') {
    stepFall(pet, world, dt, rng, events, true);
    return;
  }

  const here = checkGrounded(pet, world, events);
  if (!here) return;
  if (here.id === 'floor' && offLimits(pet, world)) {
    pet.vx = 0;
    return;
  }

  if (pet.mode !== 'sniff') tickCooldown(pet, dt);

  // Fetch on empty desktop click.
  if (ctx.click && ctx.click.seq !== pet.seenClick) {
    if (here.id !== 'floor') {
      pet.dir = ctx.click.x >= pet.x ? 1 : -1;
      drop(pet, -140);
      pet.vx = pet.dir * 55;
      return;
    }
    pet.seenClick = ctx.click.seq;
    const targetX = clamp(ctx.click.x, here.x0, here.x1);
    pet.dir = targetX >= pet.x ? 1 : -1;
    pet.target = { id: 'fetch', left: targetX, top: world.floor, fromX: pet.x, fromY: pet.y, p: 0 };
    setMode(pet, 'fetch', 8);
    return;
  }

  // Sniff nearby peers on roughly the same elevation.
  if (
    pet.mode !== 'sniff' &&
    pet.mode !== 'fetch' &&
    pet.mode !== 'sleep' &&
    (pet.aux ?? 0) <= 0 &&
    ctx.peers
  ) {
    const peer = ctx.peers.find(
      (p) =>
        p.id !== pet.id &&
        p.mode !== 'held' &&
        p.mode !== 'burrow' &&
        p.mode !== 'fly' &&
        !offLimits(p, world) &&
        Math.abs(p.y - pet.y) < 35 &&
        Math.abs(p.x - pet.x) < 75,
    );
    if (peer) {
      if (peer.x !== pet.x) pet.dir = peer.x >= pet.x ? 1 : -1;
      setMode(pet, 'sniff', between(rng, 2.2, 4));
      pet.partnerId = peer.id;
      events.push({ type: 'meet', kind: 'sniff', goat: pet.id, other: peer.id });
      return;
    }
  }

  // Trot after pointer on floor, or sit and wag when pointer stops.
  const ptr = ctx.pointer;
  if (
    here.id === 'floor' &&
    ptr?.inside &&
    pet.mode !== 'fetch' &&
    pet.mode !== 'sleep' &&
    pet.mode !== 'sniff'
  ) {
    if (ptr.idle < 0.8 && within(here, ptr.x) && Math.abs(ptr.x - pet.x) > 36) {
      if (ptr.x !== pet.x) pet.dir = ptr.x >= pet.x ? 1 : -1;
      if (pet.mode !== 'trot') setMode(pet, 'trot', between(rng, 1.5, 3));
    } else if (
      ptr.idle >= 0.8 &&
      ptr.idle < 5 &&
      (pet.mode === 'trot' || (pet.mode !== 'wag' && Math.abs(ptr.x - pet.x) <= 120 && (pet.aux ?? 0) <= 0))
    ) {
      if (ptr.x !== pet.x) pet.dir = ptr.x >= pet.x ? 1 : -1;
      setMode(pet, 'wag', between(rng, 2.5, 5));
      return;
    }
  }

  pet.t -= dt;

  if (pet.mode === 'fetch') {
    const targetX = clamp(pet.target ? pet.target.left : pet.x, here.x0, here.x1);
    if (Math.abs(targetX - pet.x) <= 12 || pet.t <= 0) {
      pet.target = null;
      setMode(pet, 'wag', between(rng, 3, 5));
      return;
    }
    pet.dir = targetX >= pet.x ? 1 : -1;
    const nx = pet.x + pet.dir * petSpeed(pet) * 2.1 * dt;
    if (nx <= here.x0 || nx >= here.x1) {
      pet.x = clamp(nx, here.x0, here.x1);
      pet.target = null;
      setMode(pet, 'wag', between(rng, 3, 5));
      return;
    }
    pet.x = nx;
    if (Math.abs(targetX - pet.x) <= 12) {
      pet.target = null;
      setMode(pet, 'wag', between(rng, 3, 5));
    }
    return;
  }

  if (pet.mode === 'trot') {
    if (ptr?.inside && within(here, ptr.x)) {
      if (Math.abs(ptr.x - pet.x) <= 20) {
        if (ptr.idle >= 0.8) setMode(pet, 'wag', between(rng, 2.5, 5));
        else setMode(pet, 'stand', between(rng, 0.8, 1.5));
        return;
      }
      pet.dir = ptr.x >= pet.x ? 1 : -1;
    }
    walkLedge(pet, here, petSpeed(pet) * 1.45, dt, rng);
    if (pet.t <= 0) chooseDog(pet, here, world, rng, ctx, events);
    return;
  }

  if (pet.mode === 'walk') {
    walkLedge(pet, here, petSpeed(pet), dt, rng);
  }

  if (pet.t <= 0) chooseDog(pet, here, world, rng, ctx, events);
}

// ------------------------------------------------------------------------ Rabbit

const RABBIT_HOP_S = 0.34;
const RABBIT_BINKY_S = 0.55;
const RABBIT_BURROW_S = 2.8;

/** Pick a clear floor coordinate at least 120px away from the rabbit's current x. */
function findBurrowSpot(pet: Pet, world: World, rng: Rng): number | null {
  const floorLedges = ledgesFor(world, pet).filter((l) => l.id === 'floor');
  const candidates: number[] = [];
  for (const l of floorLedges) {
    if (l.x1 - l.x0 < 8) continue;
    for (let k = 0; k < 4; k++) {
      const x = between(rng, l.x0, l.x1);
      if (Math.abs(x - pet.x) >= 120 && !boxBlocks(x, world.floor, pet, world)) {
        candidates.push(x);
      }
    }
    for (const edgeX of [l.x0, l.x1]) {
      if (Math.abs(edgeX - pet.x) >= 120 && !boxBlocks(edgeX, world.floor, pet, world)) {
        candidates.push(edgeX);
      }
    }
  }
  if (!candidates.length) return null;
  return candidates[Math.floor(rng() * candidates.length)];
}

/** Find a non-held, off-game capybara standing on the floor. */
function floorCapybara(world: World, ctx: StepContext): Pet | undefined {
  return ctx.peers?.find(
    (p) =>
      p.kind === 'capybara' &&
      p.mode !== 'held' &&
      Math.abs(p.y - world.floor) < 12 &&
      !offLimits(p, world),
  );
}

/** If next to a floor capybara, sit cozily beside it and emit a meet event. */
function maybeCozyCapybara(
  pet: Pet,
  here: Ledge,
  world: World,
  rng: Rng,
  ctx: StepContext,
  events: GoatEvent[],
): boolean {
  if (here.id !== 'floor') return false;
  const capy = floorCapybara(world, ctx);
  if (!capy || Math.abs(pet.x - capy.x) >= 42) return false;
  if (capy.x !== pet.x) pet.dir = capy.x >= pet.x ? 1 : -1;
  pet.aux = 0;
  setMode(pet, 'sit', between(rng, 4, 8));
  events.push({ type: 'meet', kind: 'cozy', goat: pet.id, other: capy.id });
  return true;
}

/** Start a burst of 2 to 5 hops along the current ledge. */
function startRabbitHop(pet: Pet, here: Ledge, world: World, rng: Rng, ctx: StepContext): void {
  const hops = 2 + Math.floor(rng() * 4);
  if (here.id === 'floor' && rng() < 0.5) {
    const capy = floorCapybara(world, ctx);
    if (capy && within(here, capy.x) && Math.abs(capy.x - pet.x) > 24) {
      pet.dir = capy.x >= pet.x ? 1 : -1;
    }
  }
  pet.aux = 0;
  pet.target = { id: here.id, left: hops, top: here.y, fromX: pet.x, fromY: pet.y, p: 0 };
  setMode(pet, 'hop', hops * RABBIT_HOP_S);
}

/** Choose the rabbit's next grounded action. */
function chooseRabbit(
  pet: Pet,
  here: Ledge,
  world: World,
  rng: Rng,
  ctx: StepContext,
  events: GoatEvent[],
): void {
  if (pet.mode === 'sleep') {
    pet.awake = 0;
    setMode(pet, 'stand', between(rng, 1.2, 2.5));
    return;
  }
  if (pet.mode === 'sit') {
    if (pet.awake > 38 && rng() < 0.55) {
      setMode(pet, 'sleep', between(rng, 10, 20));
      events.push({ type: 'nap', goat: pet.id });
      return;
    }
    setMode(pet, 'stand', between(rng, 1.0, 2.5));
    return;
  }
  if (pet.mode === 'listen' || pet.mode === 'walk') {
    if (rng() < 0.55) setMode(pet, 'stand', between(rng, 1.0, 2.2));
    else setMode(pet, 'sit', between(rng, 3, 7));
    return;
  }

  if (maybeCozyCapybara(pet, here, world, rng, ctx, events)) return;

  const r = rng();
  if (here.id === 'floor' && r < 0.16) {
    const dest = findBurrowSpot(pet, world, rng);
    if (dest !== null) {
      pet.aux = 0;
      pet.target = { id: 'burrow', left: dest, top: world.floor, fromX: pet.x, fromY: world.floor, p: 0 };
      setMode(pet, 'burrow', RABBIT_BURROW_S);
      return;
    }
  }
  if (r < 0.34) {
    pet.aux = 0;
    pet.target = { id: here.id, left: pet.x, top: here.y, fromX: pet.x, fromY: pet.y, p: 0 };
    setMode(pet, 'binky', RABBIT_BINKY_S);
    return;
  }
  if (r < 0.68) {
    if (rng() < 0.35) pet.dir = pet.dir === 1 ? -1 : 1;
    startRabbitHop(pet, here, world, rng, ctx);
    return;
  }
  if (r < 0.82) {
    setMode(pet, 'listen', between(rng, 2.2, 4.5));
  } else if (r < 0.92) {
    if (rng() < 0.35) pet.dir = pet.dir === 1 ? -1 : 1;
    setMode(pet, 'walk', between(rng, 1.0, 2.4));
  } else {
    setMode(pet, 'sit', between(rng, 3.5, 8));
  }
}

/** Advance a rabbit by dt seconds. */
export function stepRabbit(
  pet: Pet,
  world: World,
  dt: number,
  rng: Rng,
  ctx: StepContext,
  events: GoatEvent[],
): void {
  if (!beginStep(pet, world, dt)) return;

  if (pet.mode === 'fall') {
    stepFall(pet, world, dt, rng, events, true);
    return;
  }

  if (pet.mode === 'burrow') {
    const at = pet.target;
    if (!at) {
      pet.aux = 0;
      drop(pet);
      return;
    }
    pet.t -= dt;
    const elapsed = clamp(RABBIT_BURROW_S - pet.t, 0, RABBIT_BURROW_S);
    pet.y = world.floor;
    if (elapsed < 0.9) {
      pet.aux = (elapsed / 0.9) * 0.33;
    } else if (elapsed < 1.9) {
      pet.aux = 0.33 + ((elapsed - 0.9) / 1.0) * 0.33;
      // Relocate while hidden underground, ensuring destination stays clear of game boxes.
      let dest = clampX(at.left, pet, world);
      const validDest =
        ledgesFor(world, pet).some((l) => l.id === 'floor' && within(l, dest)) &&
        !boxBlocks(dest, world.floor, pet, world);
      if (!validDest) {
        const alt = findBurrowSpot(pet, world, rng);
        if (alt !== null) {
          dest = alt;
        } else {
          const fallback = ledgesFor(world, pet).find((l) => l.id === 'floor' && l.x1 - l.x0 >= 2);
          dest = fallback ? clamp(at.fromX, fallback.x0, fallback.x1) : clampX(at.fromX, pet, world);
        }
        at.left = dest;
      }
      pet.x = dest;
    } else {
      pet.aux = 0.66 + ((elapsed - 1.9) / 0.9) * 0.34;
      pet.x = clampX(at.left, pet, world);
    }

    if (pet.t <= 0) {
      pet.x = clampX(at.left, pet, world);
      pet.y = world.floor;
      pet.perch = { id: 'floor', left: 0, top: 0 };
      pet.aux = 0;
      pet.target = null;
      setMode(pet, 'stand', between(rng, 1.2, 2.5));
    }
    return;
  }

  if (pet.mode === 'hop') {
    const here = verifyPerchLedge(pet, world);
    const at = pet.target;
    if (!here || !at) {
      pet.aux = undefined;
      drop(pet);
      events.push({ type: 'fall', goat: pet.id });
      return;
    }
    if (here.id === 'floor' && offLimits(pet, world)) {
      pet.y = here.y;
      pet.aux = 0;
      pet.target = null;
      setMode(pet, 'stand', 1);
      return;
    }

    const nx = pet.x + pet.dir * petSpeed(pet) * 1.15 * dt;
    if (nx < here.x0 || nx > here.x1 || boxBlocks(nx, here.y, pet, world)) {
      if (pet.dir === -1 && nx < here.x0 && here.id !== 'floor') {
        const win = world.wins.find((w) => w.id === here.id);
        const half = petHalf(pet);
        if (win && here.x0 <= win.left + 12 && win.left - half >= half && !boxBlocks(win.left - half, here.y, pet, world) && rng() < 0.4) {
          pet.x = win.left - half;
          pet.aux = 0;
          drop(pet, -70);
          pet.vx = -22;
          events.push({ type: 'fall', goat: pet.id });
          return;
        }
      }
      pet.x = clamp(nx, here.x0, here.x1);
      pet.dir = pet.dir === 1 ? -1 : 1;
    } else {
      pet.x = nx;
    }

    at.p += dt / RABBIT_HOP_S;
    while (at.p >= 1) {
      at.p -= 1;
      at.left -= 1;
      if (at.left <= 0) {
        pet.y = here.y;
        pet.aux = 0;
        pet.target = null;
        if (!maybeCozyCapybara(pet, here, world, rng, ctx, events)) {
          setMode(pet, 'stand', between(rng, 0.8, 2.2));
        }
        return;
      }
    }
    pet.aux = at.p;
    pet.y = clamp(here.y - Math.sin(at.p * Math.PI) * 18, 0, world.floor);
    return;
  }

  if (pet.mode === 'binky') {
    const here = verifyPerchLedge(pet, world);
    if (!here) {
      pet.aux = undefined;
      drop(pet);
      events.push({ type: 'fall', goat: pet.id });
      return;
    }
    const p = clamp((pet.aux ?? 0) + dt / RABBIT_BINKY_S, 0, 1);
    pet.aux = p;
    pet.y = clamp(here.y - Math.sin(p * Math.PI) * 34, 0, world.floor);
    if (p >= 1) {
      pet.y = here.y;
      pet.aux = 0;
      pet.target = null;
      setMode(pet, 'stand', between(rng, 1.0, 2.4));
    }
    return;
  }

  const here = checkGrounded(pet, world, events);
  if (!here) return;
  if (here.id === 'floor' && offLimits(pet, world)) {
    pet.vx = 0;
    return;
  }

  pet.t -= dt;
  if (pet.mode === 'walk') {
    walkLedge(pet, here, petSpeed(pet) * 0.55, dt, rng);
  }
  if (pet.t <= 0) chooseRabbit(pet, here, world, rng, ctx, events);
}
