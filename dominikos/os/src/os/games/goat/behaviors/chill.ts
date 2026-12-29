// Grounded desktop behaviors for the three calmest zoo animals: capybara, hyrax, and tortoise.
import {
  EDGE_L,
  between,
  clamp,
  currentLedge,
  drop,
  grounded,
  petHalf,
  petHeight,
  petNose,
  petSpeed,
  offLimits,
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

function clampX(pet: Pet, world: World, x: number): number {
  const half = petHalf(pet);
  const lo = Math.min(half, Math.max(0, world.w / 2));
  const hi = Math.max(lo, world.w - lo);
  return clamp(x, lo, hi);
}

/** Shared step preamble: hold check, awake timer, falling, and perch verification. */
function prepareGrounded(
  pet: Pet,
  world: World,
  dt: number,
  rng: Rng,
  events: GoatEvent[],
): Ledge | null {
  if (pet.mode === 'held') return null;
  if (!Number.isFinite(dt) || dt <= 0) return null;

  pet.awake += dt;

  if (pet.mode === 'fall') {
    stepFall(pet, world, dt, rng, events);
    pet.x = clampX(pet, world, pet.x);
    pet.y = clamp(pet.y, 0, Math.max(0, world.floor));
    return null;
  }

  if (!grounded(pet.mode)) {
    pet.aux = 0;
    drop(pet);
    events.push({ type: 'fall', goat: pet.id });
    return null;
  }

  const here = currentLedge(pet, world);
  if (!here) {
    pet.aux = 0;
    drop(pet);
    events.push({ type: 'fall', goat: pet.id });
    return null;
  }

  pet.y = clamp(here.y, 0, Math.max(0, world.floor));
  pet.x = clampX(pet, world, pet.x);

  if (offLimits(pet, world)) return null;
  return here;
}

/** Step off an open left window edge down toward the floor, avoiding any running game. */
function maybeStepOffWindow(
  pet: Pet,
  here: Ledge,
  nx: number,
  world: World,
  rng: Rng,
  events: GoatEvent[],
  chance: number,
): boolean {
  if (pet.dir !== -1 || nx >= here.x0 || here.id === 'floor') return false;
  const win = world.wins.find((w) => w.id === here.id);
  const half = petHalf(pet);
  if (!win || here.x0 > win.left + EDGE_L + 4 || win.left - half < half || rng() >= chance) return false;
  const dropX = clampX(pet, world, win.left - half);
  const nose = petNose(pet);
  const h = petHeight(pet);
  const hitsGame = Boolean(
    world.game &&
      dropX + nose > world.game.left &&
      dropX - nose < world.game.right &&
      world.game.bottom > win.top - h,
  );
  if (hitsGame) return false;
  pet.x = dropX;
  drop(pet);
  pet.vx = -16;
  events.push({ type: 'fall', goat: pet.id });
  return true;
}

// ------------------------------------------------------------------- capybara

function chooseCapybara(pet: Pet, here: Ledge, rng: Rng, events: GoatEvent[]): void {
  if (pet.mode === 'sleep') {
    pet.awake = 0;
    setMode(pet, 'stand', between(rng, 2, 5));
    return;
  }

  if (pet.mode === 'bath') {
    pet.aux = 0;
    if (pet.awake > 45 && rng() < 0.55) {
      setMode(pet, 'sleep', between(rng, 12, 24));
      events.push({ type: 'nap', goat: pet.id });
      return;
    }
    setMode(pet, 'stand', between(rng, 2, 4.5));
    return;
  }

  if (pet.mode === 'sit') {
    if (pet.awake > 45 && rng() < 0.65) {
      setMode(pet, 'sleep', between(rng, 12, 24));
      events.push({ type: 'nap', goat: pet.id });
      return;
    }
    if (here.id === 'floor' && rng() < 0.4) {
      setMode(pet, 'bath', between(rng, 8, 16));
      pet.aux = 0;
      return;
    }
    setMode(pet, 'stand', between(rng, 2, 4.5));
    return;
  }

  if (pet.mode === 'walk') {
    if (here.id === 'floor' && rng() < 0.35) {
      setMode(pet, 'bath', between(rng, 8, 16));
      pet.aux = 0;
      return;
    }
    if (rng() < 0.5) setMode(pet, 'sit', between(rng, 5, 12));
    else setMode(pet, 'stand', between(rng, 2, 5));
    return;
  }

  if (pet.awake > 45 && rng() < 0.6) {
    setMode(pet, 'sleep', between(rng, 12, 24));
    events.push({ type: 'nap', goat: pet.id });
    return;
  }

  if (here.id === 'floor' && rng() < 0.4) {
    setMode(pet, 'bath', between(rng, 8, 16));
    pet.aux = 0;
    return;
  }

  const r = rng();
  if (r < 0.48) {
    if (rng() < 0.35) pet.dir = pet.dir === 1 ? -1 : 1;
    setMode(pet, 'walk', between(rng, 4, 10));
  } else if (r < 0.88) {
    setMode(pet, 'sit', between(rng, 5, 12));
  } else {
    pet.dir = pet.dir === 1 ? -1 : 1;
    setMode(pet, 'stand', between(rng, 2, 5));
  }
}

export function stepCapybara(
  pet: Pet,
  world: World,
  dt: number,
  rng: Rng,
  _ctx: StepContext,
  events: GoatEvent[],
): void {
  const here = prepareGrounded(pet, world, dt, rng, events);
  if (!here) return;

  pet.t -= dt;

  if (pet.mode === 'walk') {
    const nx = pet.x + pet.dir * petSpeed(pet) * dt;
    if (nx < here.x0 || nx > here.x1) {
      if (maybeStepOffWindow(pet, here, nx, world, rng, events, 0.45)) return;
      pet.x = clamp(pet.x, here.x0, here.x1);
      pet.dir = pet.dir === 1 ? -1 : 1;
      setMode(pet, 'stand', between(rng, 1.0, 2.5));
      return;
    }
    pet.x = nx;
  } else if (pet.mode === 'bath') {
    if (here.id !== 'floor') {
      pet.aux = 0;
      setMode(pet, 'stand', between(rng, 1.2, 2.5));
      return;
    }
    // Keep feet strictly at world.floor; aux drives sinking in and rising out.
    pet.y = world.floor;
    if (pet.t > 0.8) {
      pet.aux = clamp((pet.aux ?? 0) + dt / 0.8, 0, 1);
    } else {
      pet.aux = clamp(pet.t / 0.8, 0, 1);
    }
  }

  if (pet.t <= 0) chooseCapybara(pet, here, rng, events);
}

// ---------------------------------------------------------------------- hyrax

function nearestHyraxPeer(pet: Pet, here: Ledge, ctx: StepContext): Pet | undefined {
  let best: Pet | undefined;
  let bestDist = Infinity;
  for (const peer of ctx.peers ?? []) {
    if (
      peer.kind !== 'hyrax' ||
      peer.id === pet.id ||
      peer.perch?.id !== here.id ||
      !within(here, peer.x) ||
      Math.abs(peer.y - pet.y) > 2 ||
      !grounded(peer.mode) ||
      peer.mode === 'dash'
    ) {
      continue;
    }
    const dist = Math.abs(peer.x - pet.x);
    if (dist < bestDist) {
      bestDist = dist;
      best = peer;
    }
  }
  return best;
}

function enterGuard(pet: Pet, rng: Rng, events: GoatEvent[]): void {
  setMode(pet, 'guard', between(rng, 2.2, 4.0));
  pet.bubble = 'awawa';
  pet.aux = 6;
  events.push({ type: 'awawa', goat: pet.id });
}

function enterHuddle(pet: Pet, peer: Pet, rng: Rng, events: GoatEvent[]): void {
  if (peer.x !== pet.x) pet.dir = peer.x > pet.x ? 1 : -1;
  setMode(pet, 'huddle', between(rng, 5, 10));
  pet.partnerId = peer.id;
  events.push({ type: 'meet', kind: 'huddle', goat: pet.id, other: peer.id });
}

function chooseHyrax(
  pet: Pet,
  here: Ledge,
  rng: Rng,
  ctx: StepContext,
  events: GoatEvent[],
): void {
  if (pet.mode === 'sleep') {
    pet.awake = 0;
    setMode(pet, 'stand', between(rng, 1.5, 3.5));
    return;
  }

  if (pet.mode === 'dash') {
    if (rng() < 0.55) enterGuard(pet, rng, events);
    else setMode(pet, 'stand', between(rng, 1.2, 2.5));
    return;
  }

  if (pet.awake > 40 && rng() < 0.6) {
    setMode(pet, 'sleep', between(rng, 10, 20));
    events.push({ type: 'nap', goat: pet.id });
    return;
  }

  const peer = nearestHyraxPeer(pet, here, ctx);
  if (pet.mode !== 'huddle' && peer && Math.abs(peer.x - pet.x) <= 34 && rng() < 0.6) {
    enterHuddle(pet, peer, rng, events);
    return;
  }

  if (peer && Math.abs(peer.x - pet.x) > 34 && rng() < 0.55) {
    pet.dir = peer.x > pet.x ? 1 : -1;
    const dist = Math.abs(peer.x - pet.x);
    setMode(pet, 'walk', clamp(dist / Math.max(1, petSpeed(pet)) + 0.5, 1.0, 8.0));
    return;
  }

  const r = rng();
  if (r < 0.3) {
    if (pet.mode === 'huddle' && peer) {
      pet.dir = peer.x >= pet.x ? -1 : 1;
    } else if (rng() < 0.4) {
      pet.dir = pet.dir === 1 ? -1 : 1;
    }
    setMode(pet, 'walk', between(rng, 2.5, 6.5));
  } else if (r < 0.52) {
    setMode(pet, 'sun', between(rng, 5, 11));
  } else if (r < 0.72) {
    enterGuard(pet, rng, events);
  } else if (r < 0.88) {
    setMode(pet, 'sit', between(rng, 4, 9));
  } else {
    pet.dir = pet.dir === 1 ? -1 : 1;
    setMode(pet, 'stand', between(rng, 1.5, 3.5));
  }
}

export function stepHyrax(
  pet: Pet,
  world: World,
  dt: number,
  rng: Rng,
  ctx: StepContext,
  events: GoatEvent[],
): void {
  const here = prepareGrounded(pet, world, dt, rng, events);
  if (!here) return;

  if (pet.mode !== 'guard' && pet.aux && pet.aux > 0) {
    pet.aux = Math.max(0, pet.aux - dt);
  }

  // Fast pointer or a panicking peer triggers an immediate dash away from danger.
  if (pet.mode !== 'dash') {
    const p = ctx.pointer;
    const fastPtr = Boolean(
      p?.inside && p.speed > 320 && Math.hypot(p.x - pet.x, p.y - (pet.y - 12)) < 150,
    );
    const dashPeer = !fastPtr
      ? ctx.peers?.find(
          (q) =>
            q.kind === 'hyrax' &&
            q.id !== pet.id &&
            q.mode === 'dash' &&
            Math.hypot(q.x - pet.x, q.y - pet.y) < 180,
        )
      : undefined;

    if (fastPtr || dashPeer) {
      if (fastPtr && p) {
        pet.dir = p.x >= pet.x ? -1 : 1;
      } else if (dashPeer) {
        pet.dir = dashPeer.x >= pet.x ? -1 : 1;
      }
      setMode(pet, 'dash', between(rng, 1.0, 2.0));
      return;
    }
  }

  // Moderately close moving pointer alerts the hyrax into guard posture.
  if (
    pet.mode !== 'dash' &&
    pet.mode !== 'guard' &&
    pet.mode !== 'sleep' &&
    pet.mode !== 'huddle' &&
    (pet.aux ?? 0) <= 0
  ) {
    const p = ctx.pointer;
    if (
      p?.inside &&
      p.speed > 60 &&
      p.speed <= 320 &&
      Math.hypot(p.x - pet.x, p.y - (pet.y - 12)) < 220
    ) {
      if (p.x !== pet.x) pet.dir = p.x > pet.x ? 1 : -1;
      enterGuard(pet, rng, events);
      return;
    }
  }

  if (pet.mode === 'huddle') {
    const partner = ctx.peers?.find((q) => q.id === pet.partnerId);
    const stillNear = Boolean(
      partner &&
        partner.kind === 'hyrax' &&
        partner.perch?.id === here.id &&
        within(here, partner.x) &&
        Math.abs(partner.y - pet.y) <= 2 &&
        grounded(partner.mode) &&
        partner.mode !== 'dash' &&
        Math.abs(partner.x - pet.x) <= 44,
    );
    if (!stillNear) {
      setMode(pet, 'stand', between(rng, 0.8, 2.0));
      return;
    }
  }

  pet.t -= dt;

  if (pet.mode === 'dash') {
    const nx = pet.x + pet.dir * petSpeed(pet) * 3.4 * dt;
    if (nx < here.x0 || nx > here.x1) {
      pet.x = clamp(nx, here.x0, here.x1);
      if (here.x1 - here.x0 >= 24 && pet.t > 0.25) {
        pet.dir = pet.dir === 1 ? -1 : 1;
      } else {
        setMode(pet, 'stand', between(rng, 0.8, 1.6));
        return;
      }
    } else {
      pet.x = nx;
    }
  } else if (pet.mode === 'walk') {
    const nx = pet.x + pet.dir * petSpeed(pet) * dt;
    if (nx < here.x0 || nx > here.x1) {
      if (maybeStepOffWindow(pet, here, nx, world, rng, events, 0.45)) return;
      pet.x = clamp(pet.x, here.x0, here.x1);
      pet.dir = pet.dir === 1 ? -1 : 1;
      setMode(pet, 'stand', between(rng, 0.8, 2.0));
      return;
    }
    pet.x = nx;

    const peer = nearestHyraxPeer(pet, here, ctx);
    if (peer && Math.abs(peer.x - pet.x) <= 34 && (peer.x - pet.x) * pet.dir > 0) {
      enterHuddle(pet, peer, rng, events);
      return;
    }
  }

  if (pet.t <= 0) chooseHyrax(pet, here, rng, ctx, events);
}

// ------------------------------------------------------------------- tortoise

function chooseTortoise(pet: Pet, rng: Rng, events: GoatEvent[]): void {
  if (pet.mode === 'sleep') {
    pet.awake = 0;
    setMode(pet, 'stand', between(rng, 1.5, 3.5));
    return;
  }

  if (pet.mode === 'hide') {
    setMode(pet, 'stand', between(rng, 1.5, 3.0));
    return;
  }

  if (pet.awake > 50 && rng() < 0.6) {
    setMode(pet, 'sleep', between(rng, 14, 26));
    events.push({ type: 'nap', goat: pet.id });
    return;
  }

  const r = rng();
  if (r < 0.05) {
    setMode(pet, 'hide', between(rng, 2.5, 4.5));
  } else if (r < 0.5) {
    if (rng() < 0.3) pet.dir = pet.dir === 1 ? -1 : 1;
    setMode(pet, 'walk', between(rng, 4, 10));
  } else if (r < 0.85) {
    setMode(pet, 'sit', between(rng, 5, 11));
  } else {
    pet.dir = pet.dir === 1 ? -1 : 1;
    setMode(pet, 'stand', between(rng, 1.5, 4));
  }
}

export function stepTortoise(
  pet: Pet,
  world: World,
  dt: number,
  rng: Rng,
  ctx: StepContext,
  events: GoatEvent[],
): void {
  const here = prepareGrounded(pet, world, dt, rng, events);
  if (!here) return;

  if (pet.mode !== 'rock' && pet.mode !== 'hide' && pet.aux && pet.aux > 0) {
    pet.aux = Math.max(0, pet.aux - dt);
  }

  if (pet.mode !== 'rock' && pet.mode !== 'hide') {
    const landing = ctx.landings?.find(
      (l) => l.id !== pet.id && Math.abs(l.x - pet.x) < 120 && Math.abs(l.y - pet.y) < 35,
    );
    if (landing) {
      pet.aux = 5;
      setMode(pet, 'hide', between(rng, 2.5, 4.5));
      events.push({ type: 'meet', kind: 'startle', goat: pet.id, other: landing.id });
      return;
    }

    const p = ctx.pointer;
    if ((pet.aux ?? 0) <= 0 && p?.inside && Math.hypot(p.x - pet.x, p.y - (pet.y - 10)) < 52) {
      pet.aux = 6;
      setMode(pet, 'hide', between(rng, 2.5, 4.5));
      return;
    }
  }

  pet.t -= dt;

  if (pet.mode === 'rock') {
    const rem = Math.max(0, pet.t);
    pet.aux = Math.sin(rem * 9) * Math.min(1, rem * 0.6);
    if (pet.t <= 0) {
      pet.aux = 0;
      setMode(pet, 'stand', between(rng, 1.5, 3));
    }
    return;
  }

  if (pet.mode === 'walk') {
    const nx = pet.x + pet.dir * petSpeed(pet) * dt;
    if (nx < here.x0 || nx > here.x1) {
      const half = petHalf(pet);
      const maxX = Math.max(half, world.w - half);
      const win = world.wins.find((w) => w.id === here.id);
      if (
        pet.dir === -1 &&
        nx < here.x0 &&
        win &&
        here.id !== 'floor' &&
        here.x0 <= win.left + EDGE_L + 2.5 &&
        win.left - half >= half &&
        rng() < 0.3
      ) {
        const dropX = clampX(pet, world, win.left - half);
        const nose = petNose(pet);
        const h = petHeight(pet);
        const hitsGame = Boolean(
          world.game &&
            dropX + nose > world.game.left &&
            dropX - nose < world.game.right &&
            world.game.bottom > win.top - h,
        );
        if (!hitsGame && dropX <= maxX) {
          pet.x = dropX;
          drop(pet);
          pet.vx = -14;
          events.push({ type: 'fall', goat: pet.id });
          return;
        }
      }

      pet.x = clamp(pet.x, here.x0, here.x1);
      pet.dir = pet.dir === 1 ? -1 : 1;
      setMode(pet, 'stand', between(rng, 1.5, 3.5));
      return;
    }
    pet.x = nx;
  }

  if (pet.t <= 0) chooseTortoise(pet, rng, events);
}
