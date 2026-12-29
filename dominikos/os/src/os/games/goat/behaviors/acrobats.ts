// Behavior step functions for the three acrobatic desktop pets:
// Snake (perimeter window crawler), Bird (flyer, icon percher, rider), and Sloth (hanger and leaf floater).
import {
  between,
  bottomSpans,
  clamp,
  currentLedge,
  cut,
  drop,
  grounded,
  landOn,
  ledgesFor,
  offLimits,
  petHalf,
  petHeight,
  petNose,
  petSpeed,
  setMode,
  snakePerimeterPoint,
  stepFall,
  within,
  type Box,
  type CrawlState,
  type GoatEvent,
  type Ledge,
  type Pet,
  type Rng,
  type Span,
  type StepContext,
  type Win,
  type World,
} from '../core';

function clampX(x: number, half: number, world: World): number {
  const w = Math.max(0, world.w);
  const pad = Math.min(half, w / 2);
  return clamp(x, pad, Math.max(pad, w - pad));
}

function clampY(y: number, world: World, minY = 0): number {
  const floor = Math.max(0, world.floor);
  const top = Math.min(minY, floor);
  return clamp(y, top, floor);
}

function boxesOverlap(a: Box, b: Box, pad = 0): boolean {
  return a.right + pad > b.left
    && a.left - pad < b.right
    && a.bottom + pad > b.top
    && a.top - pad < b.bottom;
}

function flipDir(dir: 1 | -1): 1 | -1 {
  return dir === 1 ? -1 : 1;
}

// ---------------------------------------------------------------------------
// 1. Snake
// ---------------------------------------------------------------------------

function isCrawlableWin(win: Win, world: World): boolean {
  if (win.moving || win.id === world.game?.id) return false;
  if (win.left < 10 || win.top < 10) return false;
  if (win.right > world.w - 10 || win.bottom > world.floor - 6) return false;
  if (win.right - win.left < 80 || win.bottom - win.top < 60) return false;
  if (world.game && boxesOverlap(win, world.game, 14)) return false;
  return true;
}

function enterSnakeCrawl(
  pet: Pet,
  win: Win,
  world: World,
  s: number,
  cw: 1 | -1,
  initialMask: number,
  rng: Rng,
): void {
  const crawl: CrawlState = {
    winId: win.id,
    left: win.left,
    top: win.top,
    right: win.right,
    bottom: win.bottom,
    s,
    cw,
    visited: initialMask,
  };
  const pt = snakePerimeterPoint(crawl, crawl.s);
  crawl.visited |= pt.mask;
  pet.perch = null;
  pet.target = null;
  pet.vx = 0;
  pet.vy = 0;
  setMode(pet, 'crawl', between(rng, 18, 34));
  pet.crawl = crawl;
  pet.x = clamp(pt.x, 0, Math.max(0, world.w));
  pet.y = clampY(pt.y, world);
  if (pt.side === 0) pet.dir = cw;
  else if (pt.side === 2) pet.dir = flipDir(cw);
}

function floorClimbTarget(pet: Pet, here: Ledge, world: World, rng: Rng): { win: Win; edgeX: number; s: number; cw: 1 | -1 } | null {
  const candidates: Array<{ win: Win; edgeX: number; s: number; cw: 1 | -1 }> = [];
  for (let i = world.wins.length - 1; i >= 0; i--) {
    const win = world.wins[i];
    if (!isCrawlableWin(win, world)) continue;
    if (world.floor - win.bottom > 240) continue;
    const w = win.right - win.left;
    const h = win.bottom - win.top;
    if (within(here, win.left)) {
      candidates.push({ win, edgeX: win.left, s: 2 * w + h, cw: 1 });
    }
    if (within(here, win.right)) {
      candidates.push({ win, edgeX: win.right, s: w + h, cw: -1 });
    }
  }
  if (!candidates.length) return null;
  // Prefer a nearby edge, with occasional variety across crawlable windows
  if (rng() < 0.7) {
    let best = candidates[0];
    let bestDist = Math.abs(best.edgeX - pet.x);
    for (let i = 1; i < candidates.length; i++) {
      const d = Math.abs(candidates[i].edgeX - pet.x);
      if (d < bestDist) { best = candidates[i]; bestDist = d; }
    }
    return best;
  }
  return candidates[Math.floor(rng() * candidates.length)];
}

function chooseSnakeNext(pet: Pet, here: Ledge, world: World, rng: Rng, events: GoatEvent[]): void {
  if (pet.mode === 'sleep') {
    pet.awake = 0;
    setMode(pet, 'stand', between(rng, 1.5, 3));
    return;
  }
  if (pet.mode === 'flick') {
    pet.aux = 0;
    if (rng() < 0.65) {
      if (rng() < 0.35) pet.dir = flipDir(pet.dir);
      setMode(pet, 'walk', between(rng, 3.5, 9));
    } else {
      setMode(pet, 'stand', between(rng, 1.2, 3));
    }
    return;
  }
  if (pet.mode === 'walk') {
    const r = rng();
    if (r < 0.38) {
      pet.aux = 0;
      setMode(pet, 'flick', between(rng, 1.4, 2.6));
    } else if (pet.awake > 35 && r < 0.65) {
      setMode(pet, 'sleep', between(rng, 10, 20));
      events.push({ type: 'nap', goat: pet.id });
    } else {
      setMode(pet, 'stand', between(rng, 1.2, 3.2));
    }
    return;
  }
  // From 'stand'
  if (pet.awake > 35 && rng() < 0.55) {
    setMode(pet, 'sleep', between(rng, 10, 20));
    events.push({ type: 'nap', goat: pet.id });
    return;
  }
  if (rng() < 0.35) {
    pet.aux = 0;
    setMode(pet, 'flick', between(rng, 1.4, 2.6));
    return;
  }
  if (here.id !== 'floor') {
    const win = world.wins.find((w) => w.id === here.id);
    if (win && isCrawlableWin(win, world) && rng() < 0.45) {
      const s = clamp(pet.x - win.left, 0, win.right - win.left);
      enterSnakeCrawl(pet, win, world, s, pet.dir, 1, rng);
      return;
    }
  } else if (rng() < 0.45) {
    const target = floorClimbTarget(pet, here, world, rng);
    if (target) {
      const dist = Math.abs(target.edgeX - pet.x);
      if (dist <= 6) {
        enterSnakeCrawl(pet, target.win, world, target.s, target.cw, 0, rng);
        return;
      }
      pet.dir = target.edgeX > pet.x ? 1 : -1;
      setMode(pet, 'walk', dist / petSpeed(pet) + 0.5);
      return;
    }
  }
  if (rng() < 0.35) pet.dir = flipDir(pet.dir);
  setMode(pet, 'walk', between(rng, 3.5, 9));
}

export function stepSnake(
  pet: Pet,
  world: World,
  dt: number,
  rng: Rng,
  _ctx: StepContext,
  events: GoatEvent[],
): void {
  if (pet.mode === 'held') return;
  if (!Number.isFinite(dt) || dt <= 0) return;

  const half = petHalf(pet);
  pet.awake += dt;

  if (pet.mode === 'fall') {
    stepFall(pet, world, dt, rng, events, true);
    pet.x = clampX(pet.x, half, world);
    pet.y = clampY(pet.y, world);
    return;
  }

  if (pet.mode === 'crawl') {
    const crawl = pet.crawl;
    const win = crawl && world.wins.find((w) => w.id === crawl.winId);
    if (
      !crawl
      || !win
      || win.left !== crawl.left
      || win.top !== crawl.top
      || win.right !== crawl.right
      || win.bottom !== crawl.bottom
      || !isCrawlableWin(win, world)
    ) {
      pet.x = clampX(pet.x, half, world);
      pet.y = clampY(pet.y, world);
      drop(pet);
      events.push({ type: 'fall', goat: pet.id });
      return;
    }

    crawl.s += crawl.cw * petSpeed(pet) * 1.15 * dt;
    const pt = snakePerimeterPoint(crawl, crawl.s);
    pet.x = clamp(pt.x, 0, Math.max(0, world.w));
    pet.y = clampY(pt.y, world);
    crawl.visited |= pt.mask;
    if (pt.side === 0) pet.dir = crawl.cw;
    else if (pt.side === 2) pet.dir = flipDir(crawl.cw);

    pet.t -= dt;
    if (pet.t <= 0 && crawl.visited === 15) {
      if (pt.side === 0) {
        const ledge = ledgesFor(world, pet).find((l) => l.id === win.id && within(l, pet.x));
        if (ledge) {
          pet.x = clamp(pet.x, ledge.x0, ledge.x1);
          landOn(pet, ledge, world, rng, events);
          return;
        }
      } else if (pt.side === 2 || pt.y > win.top + 16) {
        pet.x = clampX(pt.x + pt.nx * 4, half, world);
        drop(pet);
        return;
      }
    }
    return;
  }

  pet.x = clampX(pet.x, half, world);
  pet.y = clampY(pet.y, world);

  const here = currentLedge(pet, world);
  if (!here) {
    drop(pet);
    events.push({ type: 'fall', goat: pet.id });
    return;
  }
  if (pet.perch?.id === 'floor' && offLimits(pet, world)) {
    return;
  }

  pet.t -= dt;

  if (pet.mode === 'flick') {
    pet.aux = (pet.aux ?? 0) + dt * 8;
    if (pet.t <= 0) chooseSnakeNext(pet, here, world, rng, events);
    return;
  }

  if (pet.mode === 'sleep') {
    if (pet.t <= 0) chooseSnakeNext(pet, here, world, rng, events);
    return;
  }

  if (pet.mode === 'walk') {
    const nx = pet.x + pet.dir * petSpeed(pet) * dt;

    if (here.id === 'floor') {
      // Climbing straight onto a crawlable window near the floor when passing its side
      for (let i = world.wins.length - 1; i >= 0; i--) {
        const win = world.wins[i];
        if (!isCrawlableWin(win, world) || world.floor - win.bottom > 240) continue;
        const w = win.right - win.left;
        const h = win.bottom - win.top;
        if (within(here, win.left) && ((pet.x - win.left) * (nx - win.left) <= 0 || Math.abs(nx - win.left) <= 1)) {
          if (rng() < 0.7) {
            enterSnakeCrawl(pet, win, world, 2 * w + h, 1, 8, rng);
            return;
          }
        }
        if (within(here, win.right) && ((pet.x - win.right) * (nx - win.right) <= 0 || Math.abs(nx - win.right) <= 1)) {
          if (rng() < 0.7) {
            enterSnakeCrawl(pet, win, world, w + h, -1, 2, rng);
            return;
          }
        }
      }
    }

    if (nx < here.x0 || nx > here.x1) {
      if (here.id !== 'floor') {
        const win = world.wins.find((w) => w.id === here.id);
        if (win && isCrawlableWin(win, world) && rng() < 0.85) {
          const s = clamp(pet.x - win.left, 0, win.right - win.left);
          enterSnakeCrawl(pet, win, world, s, pet.dir, 1, rng);
          return;
        }
      }
      pet.x = clamp(nx, here.x0, here.x1);
      pet.dir = flipDir(pet.dir);
      setMode(pet, 'stand', between(rng, 0.8, 2.2));
      return;
    }

    pet.x = nx;
    if (pet.t <= 0) chooseSnakeNext(pet, here, world, rng, events);
    return;
  }

  // 'stand' (or unexpected fallback)
  if (pet.mode !== 'stand') setMode(pet, 'stand', between(rng, 1, 2.5));
  if (pet.t <= 0) chooseSnakeNext(pet, here, world, rng, events);
}

// ---------------------------------------------------------------------------
// 2. Bird
// ---------------------------------------------------------------------------

function pointerNearBird(pet: Pet, ctx: StepContext, radius: number): boolean {
  const ptr = ctx.pointer;
  if (!ptr?.inside) return false;
  return Math.hypot(ptr.x - pet.x, ptr.y - (pet.y - 10)) < radius;
}

function birdTakeOff(pet: Pet, world: World, ctx?: StepContext): void {
  const half = petHalf(pet);
  pet.perch = null;
  pet.target = null;
  if (ctx?.pointer?.inside) {
    pet.dir = ctx.pointer.x > pet.x ? -1 : 1;
  }
  setMode(pet, 'fly', 1.5);
  pet.y = clampY(pet.y - 6, world, Math.min(16, world.floor));
  pet.x = clampX(pet.x, half, world);
  pet.vx = pet.dir * 60;
  pet.vy = -80;
}

function labelClearForBird(
  label: { id: string; left: number; top: number; right: number; bottom: number },
  world: World,
  pet: Pet,
): boolean {
  const half = petHalf(pet);
  const nose = petNose(pet);
  const h = petHeight(pet);
  const tx = (label.left + label.right) / 2;
  if (tx < half || tx > world.w - half) return false;
  if (label.top < 16 || label.top > world.floor) return false;
  const g = world.game;
  if (g && tx + nose > g.left && tx - nose < g.right && label.top > g.top + 2 && label.top - h < g.bottom) {
    return false;
  }
  return !world.wins.some((w) =>
    tx + half > w.left && tx - half < w.right && label.top > w.top && label.top - h < w.bottom,
  );
}

function isValidRideHost(host: Pet, birdId: number, peers: readonly Pet[], world: World): boolean {
  if (host.id === birdId) return false;
  if (host.kind !== 'goat' && host.kind !== 'capybara') return false;
  if (!grounded(host.mode) || host.mode === 'sleep') return false;
  if (offLimits(host, world)) return false;
  return !peers.some((p) => p.id !== birdId && p.mode === 'ride' && p.partnerId === host.id);
}

function pickBirdTarget(pet: Pet, world: World, rng: Rng, ctx: StepContext): void {
  const half = petHalf(pet);
  const peers = ctx.peers ?? [];
  const hosts = peers.filter((p) => isValidRideHost(p, pet.id, peers, world));
  const clearLabels = world.labels.filter((l) => labelClearForBird(l, world, pet));
  const allLedges = ledgesFor(world, pet);
  const winLedges = allLedges.filter((l) => l.id !== 'floor');
  const floorLedges = allLedges.filter((l) => l.id === 'floor');

  const r = rng();
  if (hosts.length && r < 0.35) {
    const host = hosts[Math.floor(rng() * hosts.length)];
    const tx = clampX(host.x - host.dir * 3, half, world);
    const ty = clampY(host.y - petHeight(host) + 3, world, 16);
    pet.partnerId = host.id;
    pet.target = { id: `ride:${host.id}`, left: host.x, top: host.y, fromX: tx, fromY: ty, p: 0 };
    return;
  }

  if (clearLabels.length && r < 0.6) {
    const label = clearLabels[Math.floor(rng() * clearLabels.length)];
    const tx = clampX((label.left + label.right) / 2, half, world);
    const ty = clampY(label.top, world, 16);
    pet.partnerId = null;
    pet.target = { id: `label:${label.id}`, left: label.left, top: label.top, fromX: tx, fromY: ty, p: 0 };
    return;
  }

  if (winLedges.length && r < 0.9) {
    const l = winLedges[Math.floor(rng() * winLedges.length)];
    const win = world.wins.find((w) => w.id === l.id);
    const pad = l.x1 - l.x0 >= 14 ? 6 : 0;
    const tx = clampX(between(rng, l.x0 + pad, l.x1 - pad), half, world);
    pet.partnerId = null;
    pet.target = { id: l.id, left: win?.left ?? 0, top: win?.top ?? 0, fromX: tx, fromY: l.y, p: 0 };
    return;
  }

  if (hosts.length && rng() < 0.5) {
    const host = hosts[Math.floor(rng() * hosts.length)];
    const tx = clampX(host.x - host.dir * 3, half, world);
    const ty = clampY(host.y - petHeight(host) + 3, world, 16);
    pet.partnerId = host.id;
    pet.target = { id: `ride:${host.id}`, left: host.x, top: host.y, fromX: tx, fromY: ty, p: 0 };
    return;
  }

  if (clearLabels.length && rng() < 0.5) {
    const label = clearLabels[Math.floor(rng() * clearLabels.length)];
    const tx = clampX((label.left + label.right) / 2, half, world);
    const ty = clampY(label.top, world, 16);
    pet.partnerId = null;
    pet.target = { id: `label:${label.id}`, left: label.left, top: label.top, fromX: tx, fromY: ty, p: 0 };
    return;
  }

  if (winLedges.length && rng() < 0.6) {
    const l = winLedges[Math.floor(rng() * winLedges.length)];
    const win = world.wins.find((w) => w.id === l.id);
    const pad = l.x1 - l.x0 >= 14 ? 6 : 0;
    const tx = clampX(between(rng, l.x0 + pad, l.x1 - pad), half, world);
    pet.partnerId = null;
    pet.target = { id: l.id, left: win?.left ?? 0, top: win?.top ?? 0, fromX: tx, fromY: l.y, p: 0 };
    return;
  }

  if (floorLedges.length) {
    const l = floorLedges[Math.floor(rng() * floorLedges.length)];
    const pad = l.x1 - l.x0 >= 14 ? 6 : 0;
    const tx = clampX(between(rng, l.x0 + pad, l.x1 - pad), half, world);
    pet.partnerId = null;
    pet.target = { id: 'floor', left: 0, top: 0, fromX: tx, fromY: world.floor, p: 0 };
    return;
  }

  const hoverX = clampX(between(rng, half, Math.max(half, world.w - half)), half, world);
  const hoverY = clampY(Math.min(80, world.floor * 0.5), world, 16);
  pet.partnerId = null;
  pet.target = { id: 'hover', left: 0, top: 0, fromX: hoverX, fromY: hoverY, p: 0 };
}

function stepBirdFly(pet: Pet, world: World, dt: number, rng: Rng, ctx: StepContext, events: GoatEvent[]): void {
  const half = petHalf(pet);
  const nose = petNose(pet);
  const h = petHeight(pet);
  const peers = ctx.peers ?? [];

  if (!pet.target) pickBirdTarget(pet, world, rng, ctx);

  let target = pet.target!;
  let tx = target.fromX;
  let ty = target.fromY;
  let host: Pet | undefined;
  let labelMatch: { id: string; left: number; top: number; right: number; bottom: number } | undefined;
  let ledgeMatch: Ledge | undefined;

  for (let attempt = 0; attempt < 2; attempt++) {
    target = pet.target!;
    tx = target.fromX;
    ty = target.fromY;
    host = undefined;
    labelMatch = undefined;
    ledgeMatch = undefined;

    if (target.id.startsWith('ride:')) {
      const hostId = Number(target.id.slice(5));
      host = peers.find((p) => p.id === hostId);
      if (!host || !isValidRideHost(host, pet.id, peers, world)) {
        pet.target = null;
        pet.partnerId = null;
        pickBirdTarget(pet, world, rng, ctx);
        continue;
      }
      tx = clampX(host.x - host.dir * 3, half, world);
      ty = clampY(host.y - petHeight(host) + 3, world, 16);
      break;
    }

    if (target.id.startsWith('label:')) {
      const lid = target.id.slice(6);
      labelMatch = world.labels.find((l) => l.id === lid);
      if (!labelMatch || labelMatch.left !== target.left || labelMatch.top !== target.top || !labelClearForBird(labelMatch, world, pet)) {
        pet.target = null;
        pickBirdTarget(pet, world, rng, ctx);
        continue;
      }
      tx = clampX((labelMatch.left + labelMatch.right) / 2, half, world);
      ty = clampY(labelMatch.top, world, 16);
      break;
    }

    if (target.id === 'hover') break;

    if (target.id === 'floor') {
      ledgeMatch = ledgesFor(world, pet).find((l) => l.id === 'floor' && within(l, target.fromX));
    } else {
      const win = world.wins.find((w) => w.id === target.id);
      if (win && !win.moving && win.left === target.left && win.top === target.top) {
        ledgeMatch = ledgesFor(world, pet).find((l) => l.id === target.id && within(l, target.fromX));
      }
    }
    if (!ledgeMatch) {
      pet.target = null;
      pickBirdTarget(pet, world, rng, ctx);
      continue;
    }
    break;
  }

  const dx = tx - pet.x;
  const dy = ty - pet.y;
  const dist = Math.hypot(dx, dy);
  const flySpeed = 130 * pet.pace;

  if (dist <= Math.max(10, flySpeed * dt)) {
    if (target.id.startsWith('ride:') && host) {
      pet.x = tx;
      pet.y = clampY(host.y - petHeight(host) + 4, world, 16);
      pet.dir = host.dir;
      pet.vx = 0;
      pet.vy = 0;
      pet.target = null;
      pet.perch = null;
      setMode(pet, 'ride', between(rng, 5, 11));
      pet.partnerId = host.id;
      events.push({ type: 'meet', kind: 'ride', goat: pet.id, other: host.id });
      return;
    }
    if (target.id.startsWith('label:') && labelMatch) {
      pet.x = tx;
      pet.y = ty;
      pet.vx = 0;
      pet.vy = 0;
      pet.target = null;
      pet.perch = { id: target.id, left: labelMatch.left, top: labelMatch.top };
      setMode(pet, rng() < 0.5 ? 'stand' : 'peck', between(rng, 1.4, 2.8));
      events.push({ type: 'land', goat: pet.id, x: pet.x, y: pet.y });
      return;
    }
    if (ledgeMatch) {
      pet.x = clamp(tx, ledgeMatch.x0, ledgeMatch.x1);
      pet.target = null;
      landOn(pet, ledgeMatch, world, rng, events);
      return;
    }
    pet.target = null;
    return;
  }

  pet.t -= dt;
  if (pet.t < -12) {
    pet.target = null;
    pet.t = 1.5;
    return;
  }

  const blend = clamp((dist - 10) / 30, 0, 1);
  let vx = (dx / dist) * flySpeed;
  let vy = (dy / dist) * flySpeed - Math.min(40, dist * 0.12) * blend + Math.sin(pet.awake * 11 + pet.id) * 18 * blend;

  let nx = clampX(pet.x + vx * dt, half, world);
  let ny = clampY(pet.y + vy * dt, world, 16);

  // Steer around world.game so the bird never enters offLimits(pet, world)
  const g = world.game;
  if (g) {
    const wouldOverlap = nx + nose > g.left && nx - nose < g.right && ny > g.top + 2 && ny - h < g.bottom;
    const nearMargin = nx + nose + 4 > g.left && nx - nose - 4 < g.right && ny > g.top - 4 && ny - h - 4 < g.bottom;
    if (wouldOverlap || nearMargin) {
      if (pet.y <= g.top + 2 && g.top >= 16) {
        ny = clampY(Math.min(ny, g.top), world, 16);
      } else if (pet.x + nose <= g.left) {
        nx = clampX(Math.min(nx, g.left - nose), half, world);
        if (g.top >= 16) ny = clampY(pet.y - flySpeed * dt, world, 16);
      } else if (pet.x - nose >= g.right) {
        nx = clampX(Math.max(nx, g.right + nose), half, world);
        if (g.top >= 16) ny = clampY(pet.y - flySpeed * dt, world, 16);
      } else if (pet.y - h >= g.bottom) {
        ny = clampY(Math.max(ny, g.bottom + h), world, 16);
      } else {
        const gMid = (g.left + g.right) / 2;
        const pushDir = pet.x <= gMid ? -1 : 1;
        nx = clampX(pet.x + pushDir * flySpeed * dt, half, world);
        if (g.top >= 16) ny = clampY(pet.y - flySpeed * dt, world, 16);
      }
    }
  }

  if (Math.abs(dx) > 2) pet.dir = dx >= 0 ? 1 : -1;
  pet.vx = (nx - pet.x) / dt;
  pet.vy = (ny - pet.y) / dt;
  pet.x = nx;
  pet.y = ny;
}

export function stepBird(
  pet: Pet,
  world: World,
  dt: number,
  rng: Rng,
  ctx: StepContext,
  events: GoatEvent[],
): void {
  if (pet.mode === 'held') return;
  if (!Number.isFinite(dt) || dt <= 0) return;

  const half = petHalf(pet);
  pet.awake += dt;

  if (pet.mode === 'fall') {
    pet.target = null;
    pet.perch = null;
    setMode(pet, 'fly', 1.5);
  }

  if (pet.mode === 'fly') {
    stepBirdFly(pet, world, dt, rng, ctx, events);
    return;
  }

  if (pet.mode === 'ride') {
    if (pointerNearBird(pet, ctx, 90)) {
      birdTakeOff(pet, world, ctx);
      return;
    }
    const peers = ctx.peers ?? [];
    const host = peers.find((p) => p.id === pet.partnerId);
    pet.t -= dt;
    if (
      !host
      || host.mode === 'held'
      || !grounded(host.mode)
      || host.mode === 'sleep'
      || offLimits(host, world)
      || pet.t <= 0
    ) {
      birdTakeOff(pet, world);
      return;
    }
    pet.x = clampX(host.x - host.dir * 3, half, world);
    pet.y = clampY(host.y - petHeight(host) + 4, world, 16);
    pet.dir = host.dir;
    pet.vx = 0;
    pet.vy = 0;
    if (offLimits(pet, world)) {
      birdTakeOff(pet, world);
    }
    return;
  }

  // Perched on a window, label, or floor
  if (pointerNearBird(pet, ctx, 95)) {
    birdTakeOff(pet, world, ctx);
    return;
  }

  let here: Ledge | undefined;
  if (pet.perch?.id.startsWith('label:')) {
    const lid = pet.perch.id.slice(6);
    const label = world.labels.find((l) => l.id === lid);
    if (
      label
      && label.left === pet.perch.left
      && label.top === pet.perch.top
      && labelClearForBird(label, world, pet)
    ) {
      const x0 = clampX(label.left + 4, half, world);
      const x1 = clampX(label.right - 4, half, world);
      here = { id: pet.perch.id, y: label.top, x0: Math.min(x0, x1), x1: Math.max(x0, x1) };
      pet.y = clampY(label.top, world, 16);
    }
  } else {
    here = currentLedge(pet, world);
    if (pet.perch?.id === 'floor' && offLimits(pet, world)) {
      here = undefined;
    }
  }

  if (!here) {
    birdTakeOff(pet, world);
    return;
  }

  pet.x = clampX(clamp(pet.x, here.x0, here.x1), half, world);
  pet.y = clampY(pet.y, world);
  pet.t -= dt;

  if (pet.mode === 'hop') {
    const span = here.x1 - here.x0;
    if (span >= 2) {
      const nx = pet.x + pet.dir * petSpeed(pet) * 1.4 * dt;
      if (nx < here.x0 || nx > here.x1) {
        pet.x = clamp(nx, here.x0, here.x1);
        pet.dir = flipDir(pet.dir);
      } else {
        pet.x = nx;
      }
    }
    const phase = ((Math.max(0, pet.t) * 2.8) % 1 + 1) % 1;
    pet.aux = Math.sin(phase * Math.PI) * 10;
    if (pet.t <= 0) {
      pet.aux = 0;
      setMode(pet, rng() < 0.5 ? 'stand' : 'peck', between(rng, 1.2, 2.8));
    }
    return;
  }

  if (pet.mode === 'peck') {
    pet.aux = (pet.aux ?? 0) + dt;
    if (pet.t <= 0) {
      pet.aux = 0;
      setMode(pet, rng() < 0.45 ? 'hop' : 'stand', between(rng, 0.9, 1.8));
    }
    return;
  }

  if (pet.mode === 'sleep') {
    if (pet.t <= 0) {
      pet.awake = 0;
      setMode(pet, 'stand', between(rng, 1.5, 3));
    }
    return;
  }

  // 'stand'
  if (pet.mode !== 'stand') setMode(pet, 'stand', between(rng, 1, 2.4));
  if (pet.t <= 0) {
    const r = rng();
    if (pet.awake > 45 && r < 0.55) {
      setMode(pet, 'sleep', between(rng, 8, 16));
      events.push({ type: 'nap', goat: pet.id });
    } else if (r < 0.3) {
      birdTakeOff(pet, world);
    } else if (r < 0.58) {
      pet.aux = 0;
      setMode(pet, 'peck', between(rng, 1.5, 3.2));
    } else {
      if (rng() < 0.4) pet.dir = flipDir(pet.dir);
      pet.aux = 0;
      setMode(pet, 'hop', between(rng, 0.9, 1.8));
    }
  }
}

// ---------------------------------------------------------------------------
// 3. Sloth
// ---------------------------------------------------------------------------

function ceilingSpans(world: World, h: number, half: number, nose: number): Span[] {
  if (world.floor < h + 4) return [];
  const x0 = Math.min(half, world.w / 2);
  const x1 = Math.max(x0, world.w - x0);
  if (x1 - x0 < 16) return [];
  let spans: Span[] = [[x0, x1]];
  const g = world.game;
  if (g && g.top < h + 2) {
    spans = cut(spans, g.left - nose, g.right + nose);
  }
  return spans;
}

function columnClearOfGame(x: number, topY: number, bottomY: number, nose: number, world: World): boolean {
  const g = world.game;
  if (!g) return true;
  if (x + nose <= g.left || x - nose >= g.right) return true;
  return bottomY <= g.top + 2 || topY >= g.bottom;
}

function pickSlothClimbTarget(
  pet: Pet,
  here: Ledge,
  world: World,
  rng: Rng,
): { id: string; left: number; top: number; x: number } | null {
  const h = petHeight(pet);
  const half = petHalf(pet);
  const nose = petNose(pet);
  const winOptions: Array<{ id: string; left: number; top: number; x: number }> = [];
  const ceilOptions: Array<{ id: string; left: number; top: number; x: number }> = [];

  for (let i = world.wins.length - 1; i >= 0; i--) {
    const win = world.wins[i];
    const spans = bottomSpans(world, i, h, half, nose);
    for (const [x0, x1] of spans) {
      const a = Math.max(x0, here.x0);
      const b = Math.min(x1, here.x1);
      if (b - a < 4) continue;
      const cx = clamp(pet.x, a, b);
      if (columnClearOfGame(cx, win.bottom - h, world.floor, nose, world)) {
        winOptions.push({ id: win.id, left: win.left, top: win.bottom, x: cx });
      } else {
        const mid = (a + b) / 2;
        if (columnClearOfGame(mid, win.bottom - h, world.floor, nose, world)) {
          winOptions.push({ id: win.id, left: win.left, top: win.bottom, x: mid });
        }
      }
    }
  }

  for (const [x0, x1] of ceilingSpans(world, h, half, nose)) {
    const a = Math.max(x0, here.x0);
    const b = Math.min(x1, here.x1);
    if (b - a < 4) continue;
    const candidates = [clamp(pet.x, a, b), a + 4 <= b ? a + 4 : a, b - 4 >= a ? b - 4 : b];
    for (const cx of candidates) {
      if (columnClearOfGame(cx, 0, world.floor, nose, world)) {
        ceilOptions.push({ id: 'ceiling', left: 0, top: 0, x: cx });
        break;
      }
    }
  }

  if (!winOptions.length && !ceilOptions.length) return null;
  if (ceilOptions.length && (!winOptions.length || rng() < 0.38)) {
    return ceilOptions[Math.floor(rng() * ceilOptions.length)];
  }
  return winOptions[Math.floor(rng() * winOptions.length)];
}

function dropSlothToFloat(pet: Pet, emitFall: boolean, events: GoatEvent[]): void {
  drop(pet);
  pet.aux = 0;
  if (emitFall) events.push({ type: 'fall', goat: pet.id });
}

export function stepSloth(
  pet: Pet,
  world: World,
  dt: number,
  rng: Rng,
  _ctx: StepContext,
  events: GoatEvent[],
): void {
  if (pet.mode === 'held') return;
  if (!Number.isFinite(dt) || dt <= 0) return;

  const h = petHeight(pet);
  const half = petHalf(pet);
  const nose = petNose(pet);
  pet.awake += dt;

  if (pet.mode === 'fall') {
    pet.fallY = pet.y;
    pet.perch = null;
    pet.target = null;
    setMode(pet, 'float', 0);
  }

  if (pet.mode === 'float') {
    if (pet.fallY === undefined) pet.fallY = pet.y;
    const sway = Math.sin(pet.awake * 2.2 + pet.id) * 24;
    let nx = clampX(pet.x + sway * dt, half, world);
    const ny = clampY(pet.y + 34 * dt, world, 0);

    // Keep clear of world.game while floating down
    const g = world.game;
    if (g && ny + 60 > g.top && ny - h - 12 < g.bottom) {
      if (nx + nose > g.left && nx - nose < g.right) {
        const leftGoal = g.left - nose - 2;
        const rightGoal = g.right + nose + 2;
        const canLeft = leftGoal >= half;
        const canRight = rightGoal <= world.w - half;
        const stepOut = 120 * dt;
        if (canLeft && (!canRight || Math.abs(pet.x - leftGoal) <= Math.abs(pet.x - rightGoal))) {
          nx = clampX(Math.max(leftGoal, pet.x - stepOut), half, world);
        } else if (canRight) {
          nx = clampX(Math.min(rightGoal, pet.x + stepOut), half, world);
        }
      }
    }

    pet.x = nx;
    pet.y = ny;
    pet.vx = sway;
    pet.vy = 34;

    // Catch a window's bottom edge on the way down (never its top)
    if (pet.y - pet.fallY >= 30) {
      for (let i = world.wins.length - 1; i >= 0; i--) {
        const win = world.wins[i];
        if (Math.abs(pet.y - win.bottom) <= 8) {
          const spans = bottomSpans(world, i, h, half, nose);
          if (spans.some(([x0, x1]) => pet.x >= x0 && pet.x <= x1) && rng() < 0.04) {
            pet.y = clampY(win.bottom, world, 0);
            pet.vx = 0;
            pet.vy = 0;
            pet.perch = { id: win.id, left: win.left, top: win.bottom };
            pet.target = null;
            pet.aux = rng() < 0.6 ? 1 : 0;
            setMode(pet, 'hang', between(rng, 14, 28));
            return;
          }
        }
      }
    }

    if (pet.y >= world.floor) {
      const floorLedges = ledgesFor(world, pet);
      let chosen = floorLedges.find((l) => within(l, pet.x));
      if (!chosen && floorLedges.length) {
        chosen = floorLedges.reduce((best, l) => {
          const cx = clamp(pet.x, l.x0, l.x1);
          const bx = clamp(pet.x, best.x0, best.x1);
          return Math.abs(cx - pet.x) < Math.abs(bx - pet.x) ? l : best;
        });
        pet.x = clampX(clamp(pet.x, chosen.x0, chosen.x1), half, world);
      }
      if (chosen) {
        landOn(pet, chosen, world, rng, events);
      } else {
        pet.y = world.floor;
        pet.vx = 0;
        pet.vy = 0;
        pet.perch = { id: 'floor', left: 0, top: 0 };
        setMode(pet, 'stand', between(rng, 1.2, 3));
      }
    }
    return;
  }

  if (pet.mode === 'hang') {
    const perch = pet.perch;
    let span: Span | undefined;
    if (perch?.id === 'ceiling') {
      const spans = ceilingSpans(world, h, half, nose);
      span = spans.find(([x0, x1]) => pet.x >= x0 - 0.5 && pet.x <= x1 + 0.5);
    } else if (perch) {
      const winIdx = world.wins.findIndex((w) => w.id === perch.id);
      const win = world.wins[winIdx];
      if (win && !win.moving && win.left === perch.left && win.bottom === perch.top) {
        const spans = bottomSpans(world, winIdx, h, half, nose);
        span = spans.find(([x0, x1]) => pet.x >= x0 - 0.5 && pet.x <= x1 + 0.5);
      }
    }

    if (!perch || !span || offLimits(pet, world)) {
      pet.x = clampX(pet.x, half, world);
      pet.y = clampY(pet.y, world);
      dropSlothToFloat(pet, true, events);
      return;
    }

    pet.y = clampY(perch.top, world);
    pet.vx = 0;
    pet.vy = 0;

    if (pet.aux !== 0 && pet.aux !== 1) pet.aux = 0;
    if (rng() < 0.45 * dt) {
      pet.aux = pet.aux === 1 ? 0 : 1;
      if (pet.aux === 1 && rng() < 0.35) pet.dir = flipDir(pet.dir);
    }

    if (pet.aux === 1) {
      const nx = pet.x + pet.dir * petSpeed(pet) * dt;
      if (nx < span[0] || nx > span[1]) {
        pet.x = clampX(clamp(nx, span[0], span[1]), half, world);
        pet.dir = flipDir(pet.dir);
        pet.aux = 0;
      } else {
        pet.x = clampX(nx, half, world);
      }
    }

    pet.t -= dt;
    if (pet.t <= 0) {
      if (rng() < 0.55) {
        dropSlothToFloat(pet, false, events);
      } else {
        pet.t = between(rng, 10, 22);
      }
    }
    return;
  }

  if (pet.mode === 'climb') {
    const target = pet.target;
    let valid = false;
    if (target) {
      if (target.id === 'ceiling') {
        const spans = ceilingSpans(world, h, half, nose);
        valid = spans.some(([x0, x1]) => pet.x >= x0 - 0.5 && pet.x <= x1 + 0.5)
          && !offLimits(pet, world)
          && columnClearOfGame(pet.x, 0, pet.y, nose, world);
      } else {
        const winIdx = world.wins.findIndex((w) => w.id === target.id);
        const win = world.wins[winIdx];
        if (win && !win.moving && win.left === target.left && win.bottom === target.top) {
          const spans = bottomSpans(world, winIdx, h, half, nose);
          valid = spans.some(([x0, x1]) => pet.x >= x0 - 0.5 && pet.x <= x1 + 0.5)
            && !offLimits(pet, world)
            && columnClearOfGame(pet.x, win.bottom - h, pet.y, nose, world);
        }
      }
    }

    pet.t -= dt;
    if (!target || !valid || pet.t <= 0) {
      pet.x = clampX(pet.x, half, world);
      pet.y = clampY(pet.y, world);
      dropSlothToFloat(pet, true, events);
      return;
    }

    pet.x = clampX(pet.x, half, world);
    pet.y = clampY(Math.max(target.top, pet.y - 22 * pet.pace * dt), world);
    if (pet.y <= target.top) {
      pet.y = clampY(target.top, world);
      pet.perch = { id: target.id, left: target.left, top: target.top };
      pet.target = null;
      pet.aux = rng() < 0.6 ? 1 : 0;
      setMode(pet, 'hang', between(rng, 14, 28));
    }
    return;
  }

  // On the floor ('stand', 'walk', 'sit', 'sleep'): sloth never stands/walks on window tops
  pet.x = clampX(pet.x, half, world);
  pet.y = clampY(pet.y, world);
  if (pet.perch && pet.perch.id !== 'floor') {
    dropSlothToFloat(pet, true, events);
    return;
  }

  const here = currentLedge(pet, world);
  if (!here || here.id !== 'floor') {
    dropSlothToFloat(pet, true, events);
    return;
  }
  if (offLimits(pet, world)) return;

  pet.t -= dt;

  if (pet.mode === 'sleep') {
    if (pet.t <= 0) {
      pet.awake = 0;
      setMode(pet, 'stand', between(rng, 1.5, 3.5));
    }
    return;
  }

  if (pet.mode === 'sit') {
    if (pet.t <= 0) {
      if (pet.awake > 45 && rng() < 0.6) {
        setMode(pet, 'sleep', between(rng, 14, 28));
        events.push({ type: 'nap', goat: pet.id });
      } else {
        setMode(pet, 'stand', between(rng, 1.5, 3.5));
      }
    }
    return;
  }

  if (pet.mode === 'walk') {
    const nx = pet.x + pet.dir * petSpeed(pet) * dt;
    const climbGoal = pet.target;
    if (climbGoal && ((pet.x - climbGoal.fromX) * (nx - climbGoal.fromX) <= 0 || Math.abs(nx - climbGoal.fromX) <= 2)) {
      const tx = clampX(climbGoal.fromX, half, world);
      const climbTop = climbGoal.id === 'ceiling' ? 0 : climbGoal.top - h;
      if (within(here, tx) && columnClearOfGame(tx, climbTop, world.floor, nose, world)) {
        pet.x = tx;
        pet.perch = null;
        setMode(pet, 'climb', 45);
        pet.target = climbGoal;
        return;
      }
      pet.target = null;
    }

    if (nx < here.x0 || nx > here.x1) {
      pet.x = clampX(clamp(nx, here.x0, here.x1), half, world);
      pet.dir = flipDir(pet.dir);
      pet.target = null;
      setMode(pet, 'stand', between(rng, 1.2, 3));
      return;
    }

    pet.x = nx;
    if (pet.t <= 0) {
      pet.target = null;
      setMode(pet, rng() < 0.45 ? 'sit' : 'stand', between(rng, 2, 7));
    }
    return;
  }

  // 'stand'
  if (pet.mode !== 'stand') setMode(pet, 'stand', between(rng, 1.5, 3));
  if (pet.t <= 0) {
    if (pet.awake > 45 && rng() < 0.55) {
      setMode(pet, 'sleep', between(rng, 14, 28));
      events.push({ type: 'nap', goat: pet.id });
      return;
    }

    if (pet.awake > 5 && rng() < 0.45) {
      const climb = pickSlothClimbTarget(pet, here, world, rng);
      if (climb) {
        if (Math.abs(climb.x - pet.x) <= 6) {
          pet.x = clampX(climb.x, half, world);
          pet.perch = null;
          setMode(pet, 'climb', 45);
          pet.target = { id: climb.id, left: climb.left, top: climb.top, fromX: pet.x, fromY: pet.y, p: 0 };
          return;
        }
        pet.dir = climb.x > pet.x ? 1 : -1;
        setMode(pet, 'walk', Math.abs(climb.x - pet.x) / petSpeed(pet) + 1);
        pet.target = { id: climb.id, left: climb.left, top: climb.top, fromX: climb.x, fromY: pet.y, p: 0 };
        return;
      }
    }

    if (rng() < 0.35) {
      setMode(pet, 'sit', between(rng, 6, 14));
      return;
    }

    if (rng() < 0.35) pet.dir = flipDir(pet.dir);
    setMode(pet, 'walk', between(rng, 4, 10));
  }
}
