import { describe, expect, it } from 'vitest';
import {
  BUTTONS_W,
  createPet,
  drop,
  grounded,
  hop,
  ledgesFor,
  letGo,
  offLimits,
  petHalf,
  pickUp,
  carry,
  place,
  step,
  stepAll,
  type Pet,
  type PointerState,
  type Rng,
  type Win,
  type World,
} from './engine';
import { PET_KINDS, SPECIES, type PetKind } from './species';
import { chooseSurpriseKind, maxPets, petLimit } from './herd';

const DT = 1 / 60;

function seeded(seed: number): Rng {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

const win = (id: string, left: number, top: number, w = 320, h = 210): Win =>
  ({ id, left, top, right: left + w, bottom: top + h });

function threeWindowWorld(): World {
  return {
    w: 1200,
    floor: 800,
    wins: [
      win('w1', 80, 180, 300, 200),
      win('w2', 430, 300, 320, 200),
      win('w3', 660, 480, 320, 210),
    ],
    game: null,
    labels: [
      { id: 'l0', left: 30, top: 650, right: 90, bottom: 668 },
      { id: 'l1', left: 420, top: 650, right: 485, bottom: 668 },
    ],
  };
}

function assertBounds(p: Pet, w: World): void {
  expect(Number.isFinite(p.x)).toBe(true);
  expect(Number.isFinite(p.y)).toBe(true);
  expect(Number.isFinite(p.vx)).toBe(true);
  expect(Number.isFinite(p.vy)).toBe(true);
  expect(p.x).toBeGreaterThanOrEqual(0);
  expect(p.x).toBeLessThanOrEqual(w.w);
  expect(p.y).toBeGreaterThanOrEqual(0);
  expect(p.y).toBeLessThanOrEqual(w.floor);
}

describe('species specs and limits', () => {
  it('defines ten kinds with the requested height order and proportions', () => {
    expect(PET_KINDS).toHaveLength(10);
    expect(SPECIES.goat.height).toBe(44);
    expect(SPECIES.capybara.height).toBe(40);
    expect(SPECIES.capybara.length).toBeGreaterThanOrEqual(55);
    expect(SPECIES.dog.height).toBe(38);
    expect(SPECIES.sloth.height).toBe(34);
    expect(SPECIES.cat.height).toBe(27);
    expect(SPECIES.rabbit.height).toBe(22);
    expect(SPECIES.hyrax.height).toBe(20);
    expect(SPECIES.tortoise.height).toBe(17);
    expect(SPECIES.bird.height).toBe(17);
    expect(SPECIES.snake.height).toBe(9);
    expect(SPECIES.snake.length).toBe(58);

    // Relative height order
    expect(SPECIES.goat.height).toBeGreaterThan(SPECIES.capybara.height);
    expect(SPECIES.capybara.height).toBeGreaterThan(SPECIES.dog.height);
    expect(SPECIES.dog.height).toBeGreaterThan(SPECIES.sloth.height);
    expect(SPECIES.sloth.height).toBeGreaterThan(SPECIES.cat.height);
    expect(SPECIES.cat.height).toBeGreaterThan(SPECIES.rabbit.height);
    expect(SPECIES.rabbit.height).toBeGreaterThan(SPECIES.hyrax.height);
    expect(SPECIES.hyrax.height).toBeGreaterThan(SPECIES.tortoise.height);
    expect(SPECIES.tortoise.height).toBe(SPECIES.bird.height);
    expect(SPECIES.bird.height).toBeGreaterThan(SPECIES.snake.height);

    // Every kind has 3 or 4 coats and a signature detail
    for (const kind of PET_KINDS) {
      expect(SPECIES[kind].coats.length).toBeGreaterThanOrEqual(3);
      expect(SPECIES[kind].coats.length).toBeLessThanOrEqual(4);
      expect(SPECIES[kind].detail.length).toBeGreaterThan(2);
    }

    // Tortoise is the slowest ground walker (sloth hangs even slower)
    const walkers: PetKind[] = ['goat', 'cat', 'dog', 'hyrax', 'capybara', 'snake', 'rabbit', 'tortoise'];
    for (const k of walkers) {
      if (k !== 'tortoise') expect(SPECIES.tortoise.speed).toBeLessThan(SPECIES[k].speed);
    }
  });

  it('gives each individual pet +-10% size, a coat, and its own pace', () => {
    const rng = seeded(17);
    const scales = new Set<number>();
    const paces = new Set<number>();
    const coats = new Set<number>();
    for (let i = 0; i < 40; i++) {
      const p = createPet(i, 'cat', 300, 100, rng);
      expect(p.scale).toBeGreaterThanOrEqual(0.9);
      expect(p.scale).toBeLessThanOrEqual(1.1);
      expect(p.pace).toBeGreaterThanOrEqual(0.85);
      expect(p.pace).toBeLessThanOrEqual(1.15);
      expect(p.coat).toBeGreaterThanOrEqual(0);
      expect(p.coat).toBeLessThan(SPECIES.cat.coats.length);
      scales.add(p.scale);
      paces.add(p.pace);
      coats.add(p.coat);
    }
    expect(scales.size).toBeGreaterThan(5);
    expect(paces.size).toBeGreaterThan(5);
    expect(coats.size).toBeGreaterThan(1);
  });

  it('enforces the 10-animal cap on desktop, 5 on phones, and prefers missing kinds for Surprise me', () => {
    expect(petLimit(true)).toBe(10);
    expect(petLimit(false)).toBe(5);
    expect(maxPets()).toBe(10);
    const rng = seeded(9);
    const out = new Set<PetKind>();
    for (let i = 0; i < 10; i++) {
      const next = chooseSurpriseKind(out, rng);
      expect(out.has(next)).toBe(false);
      out.add(next);
    }
    expect(out.size).toBe(10);
  });

  it('keeps all grounded ledges off the window buttons and lets reduced motion sit still', () => {
    const w = threeWindowWorld();
    const rng = seeded(5);
    for (const kind of PET_KINDS) {
      const p = createPet(1, kind, 300, 100, rng);
      for (const l of ledgesFor(w, p)) {
        if (l.id === 'floor') continue;
        const winBox = w.wins.find((x) => x.id === l.id)!;
        expect(l.x1 + petHalf(p)).toBeLessThanOrEqual(winBox.right - BUTTONS_W + 0.01);
      }
      place(p, w);
      expect(p.mode).toBe('sit');
      expect(p.y).toBe(w.floor);
    }

    // Running game marks animals overlapping it as offLimits
    const gameWorld: World = {
      ...w,
      game: { id: 'g', left: 200, top: 0, right: 900, bottom: 800 },
    };
    for (const kind of PET_KINDS) {
      const p = createPet(1, kind, 500, 780, rng);
      expect(offLimits(p, gameWorld)).toBe(true);
    }
  });
});

describe('sloth never walks on top of a window', () => {
  it('only hangs from window bottoms or screen top, floats on a leaf when its window goes, and never perches on top', () => {
    const rng = seeded(33);
    const w = threeWindowWorld();
    const sloth = createPet(1, 'sloth', 550, 40, rng);
    expect(sloth.mode).toBe('float');

    // Dropping right above a window's top edge must pass straight past win.top
    pickUp(sloth);
    carry(sloth, 200, w.wins[0].top - 6, w);
    letGo(sloth, w);
    expect(sloth.mode).toBe('float');

    let hung = false;
    let floated = false;
    for (let f = 0; f < 60 * 600; f++) {
      step(sloth, w, DT, rng);
      assertBounds(sloth, w);
      if (sloth.mode === 'hang') hung = true;
      if (sloth.mode === 'float') floated = true;
      if (sloth.perch && sloth.perch.id !== 'floor' && sloth.perch.id !== 'ceiling') {
        const winBox = w.wins.find((x) => x.id === sloth.perch!.id);
        expect(sloth.mode).toBe('hang');
        expect(Math.abs(sloth.y - (winBox?.bottom ?? -1))).toBeLessThan(1);
      }
    }
    expect(hung).toBe(true);
    expect(floated).toBe(true);

    // Place sloth hanging on w2's bottom, then remove w2 -> must immediately float on leaf
    sloth.x = 580;
    sloth.y = w.wins[1].bottom;
    sloth.perch = { id: 'w2', left: w.wins[1].left, top: w.wins[1].bottom };
    sloth.mode = 'hang';
    sloth.t = 20;
    const withoutW2: World = { ...w, wins: w.wins.filter((x) => x.id !== 'w2') };
    step(sloth, withoutW2, DT, rng);
    expect(sloth.mode).toBe('float');
  });
});

describe('snake gets all the way round a window', () => {
  it('crawls along all four sides of a window including corners without leaving the screen', () => {
    const rng = seeded(19);
    const w = threeWindowWorld();
    const snake = createPet(1, 'snake', 540, 240, rng);
    let maxVisited = 0;
    let completedLap = false;

    for (let f = 0; f < 60 * 300; f++) {
      step(snake, w, DT, rng);
      assertBounds(snake, w);
      if (snake.mode === 'crawl' && snake.crawl) {
        maxVisited = Math.max(maxVisited, snake.crawl.visited);
        if (snake.crawl.visited === 15) completedLap = true;
      }
    }
    expect(maxVisited).toBe(15); // bitmask 1|2|4|8 = top, right, bottom, left
    expect(completedLap).toBe(true);
  });
});

describe('capybara calm and bird/tortoise reactions', () => {
  it('nothing upsets the capybara', () => {
    const rng = seeded(11);
    const w = threeWindowWorld();
    const capy = createPet(1, 'capybara', 600, 790, rng);
    for (let i = 0; i < 60; i++) step(capy, w, DT, rng);
    expect(grounded(capy.mode)).toBe(true);
    const before = capy.mode;
    hop(capy);
    expect(capy.mode).toBe(before);
    // Fast pointer right beside it does nothing
    const fastPtr: PointerState = { x: capy.x + 10, y: capy.y - 15, vx: 600, vy: 0, speed: 600, idle: 0, inside: true };
    step(capy, w, DT, rng, new Set(), { pointer: fastPtr });
    expect(grounded(capy.mode)).toBe(true);
  });

  it('bird flies up when pointer comes near or its window moves', () => {
    const rng = seeded(12);
    const w = threeWindowWorld();
    const bird = createPet(1, 'bird', 550, 260, rng);
    // Let it land on w2
    bird.x = 560;
    bird.y = w.wins[1].top;
    bird.perch = { id: 'w2', left: w.wins[1].left, top: w.wins[1].top };
    bird.mode = 'stand';
    bird.t = 5;
    step(bird, w, DT, rng, new Set(), {
      pointer: { x: 565, y: w.wins[1].top - 10, vx: 50, vy: 0, speed: 50, idle: 0, inside: true },
    });
    expect(bird.mode).toBe('fly');

    // Window moves -> bird flies up
    bird.x = 560;
    bird.y = w.wins[1].top;
    bird.perch = { id: 'w2', left: w.wins[1].left, top: w.wins[1].top };
    bird.mode = 'stand';
    bird.t = 5;
    const moved: World = {
      ...w,
      wins: w.wins.map((x) => (x.id === 'w2' ? { ...x, left: x.left + 20, right: x.right + 20 } : x)),
    };
    step(bird, moved, DT, rng);
    expect(bird.mode).toBe('fly');
  });

  it('tortoise hides when touched or when something lands near it, and rocks when dropped', () => {
    const rng = seeded(14);
    const w = threeWindowWorld();
    const tort = createPet(1, 'tortoise', 600, 500, rng);
    drop(tort);
    for (let i = 0; i < 60 * 3; i++) step(tort, w, DT, rng);
    // Fell 300px -> landed on shell rocking
    const tort2 = createPet(2, 'tortoise', 600, 500, rng);
    let rocked = false;
    for (let i = 0; i < 60 * 3; i++) {
      step(tort2, w, DT, rng);
      if (tort2.mode === 'rock') rocked = true;
    }
    expect(rocked).toBe(true);

    // Touch with pointer -> hides in shell
    tort.mode = 'walk';
    tort.y = w.floor;
    tort.perch = { id: 'floor', left: 0, top: 0 };
    tort.t = 5;
    step(tort, w, DT, rng, new Set(), {
      pointer: { x: tort.x + 10, y: tort.y - 8, vx: 0, vy: 0, speed: 0, idle: 0, inside: true },
    });
    expect(tort.mode).toBe('hide');
  });
});

describe('every kind reaches each of its own moods within ten simulated minutes', () => {
  const expectedMoods: Record<PetKind, readonly string[]> = {
    goat: ['fall', 'stand', 'walk', 'sit', 'sleep', 'climb', 'chew'],
    cat: ['fall', 'stand', 'walk', 'sit', 'sleep', 'lounge', 'stalk', 'pounce', 'wash', 'arch'],
    dog: ['fall', 'stand', 'walk', 'sit', 'sleep', 'trot', 'fetch', 'wag', 'sniff', 'dig'],
    hyrax: ['fall', 'stand', 'walk', 'sit', 'sleep', 'sun', 'guard', 'huddle', 'dash'],
    capybara: ['fall', 'stand', 'walk', 'sit', 'sleep', 'bath'],
    snake: ['fall', 'stand', 'walk', 'sleep', 'crawl', 'flick'],
    bird: ['fly', 'stand', 'hop', 'peck', 'sleep', 'ride'],
    sloth: ['hang', 'float', 'stand', 'walk', 'sit', 'sleep'],
    rabbit: ['fall', 'stand', 'sit', 'sleep', 'hop', 'listen', 'binky', 'burrow'],
    tortoise: ['fall', 'stand', 'walk', 'sit', 'sleep', 'hide', 'rock'],
  };

  it.each(PET_KINDS)('%s reaches all its moods in 10 minutes with three windows and stays valid', (kind) => {
    const rng = seeded(100 + PET_KINDS.indexOf(kind) * 13);
    const w = threeWindowWorld();
    const startX = kind === 'goat' ? 60 : kind === 'tortoise' ? 560 : 520;
    const startY = kind === 'goat' ? 760 : kind === 'tortoise' ? 200 : 120;
    const subject = createPet(1, kind, startX, startY, rng);

    // Provide natural peers needed for social moods
    const pets: Pet[] = [subject];
    if (kind === 'cat') pets.push(createPet(2, 'dog', 540, 760, rng));
    if (kind === 'dog') pets.push(createPet(2, 'capybara', 580, 760, rng));
    if (kind === 'hyrax') pets.push(createPet(2, 'hyrax', 560, 760, rng));
    if (kind === 'bird') pets.push(createPet(2, 'capybara', 560, 760, rng));
    if (kind === 'rabbit') pets.push(createPet(2, 'capybara', 580, 760, rng));
    if (kind === 'tortoise') pets.push(createPet(2, 'cat', 560, 650, rng));

    const seen = new Set<string>([subject.mode]);
    let sawAwawa = false;
    let clickSeq = 0;
    let prevLandings: Array<{ id: number; x: number; y: number }> = [];

    for (let f = 0; f < 60 * 600; f++) {
      const sec = f / 60;
      // Gently vary pointer motion: slow creep, idle rest, fast swipe, and occasional desktop click
      const cycle = sec % 40;
      let pointer: PointerState;
      if (cycle < 10) {
        // Slow nearby pointer (cat stalk/pounce, dog trot, hyrax guard)
        const px = Math.max(40, Math.min(w.w - 40, subject.x + Math.sin(sec * 1.4) * 70));
        const py = Math.max(40, subject.y - 12);
        pointer = { x: px, y: py, vx: 65, vy: 0, speed: 65, idle: 0, inside: true };
      } else if (cycle < 18) {
        // Stopped pointer (dog sit and wag)
        const px = Math.max(40, Math.min(w.w - 40, subject.x + 40));
        pointer = { x: px, y: subject.y - 12, vx: 0, vy: 0, speed: 0, idle: 1.5, inside: true };
      } else if (cycle < 21) {
        // Fast swipe near animal (hyrax dash, bird flee, tortoise hide)
        pointer = { x: subject.x + 24, y: subject.y - 10, vx: 520, vy: 0, speed: 520, idle: 0, inside: true };
      } else {
        // Pointer away so sleep, sun, bath, burrow, crawl, etc. happen undisturbed
        pointer = { x: 1180, y: 20, vx: 0, vy: 0, speed: 0, idle: 10, inside: false };
      }

      const click = f === 60 * 25 || f === 60 * 120
        ? { x: 260 + (clickSeq % 2) * 520, y: 780, seq: ++clickSeq }
        : null;

      // Occasionally drop peer near tortoise so landing-startle triggers
      if (kind === 'tortoise' && f === 60 * 30) {
        pets[1].x = subject.x + 30;
        pets[1].y = Math.max(40, subject.y - 160);
        drop(pets[1]);
      }

      const res = stepAll(pets, w, DT, rng, new Set(), {
        activeWinId: 'w2',
        pointer,
        click,
      }, prevLandings);
      prevLandings = res.landings;

      seen.add(subject.mode);
      if (subject.mode === 'guard' && subject.bubble === 'awawa') sawAwawa = true;
      for (const p of pets) assertBounds(p, w);
      if (kind === 'sloth' && subject.perch && subject.perch.id !== 'floor' && subject.perch.id !== 'ceiling') {
        expect(subject.mode).toBe('hang');
      }
    }

    for (const m of expectedMoods[kind]) {
      expect(seen, `${kind} should reach mode "${m}" (saw: ${[...seen].join(', ')})`).toContain(m);
    }
    if (kind === 'hyrax') expect(sawAwawa).toBe(true);
  });
});

describe('meetings and performance with ten mixed animals', () => {
  it('produces cross-species meetings within two simulated minutes', () => {
    const rng = seeded(2026);
    const w = threeWindowWorld();
    const kinds: PetKind[] = [
      'cat', 'dog', 'hyrax', 'hyrax', 'capybara', 'bird', 'rabbit', 'tortoise', 'goat', 'sloth',
    ];
    const pets = kinds.map((k, i) => createPet(i + 1, k, 220 + i * 75, 720, rng));
    const meetings = new Set<string>();
    let prevLandings: Array<{ id: number; x: number; y: number }> = [];

    for (let f = 0; f < 60 * 120; f++) {
      const res = stepAll(pets, w, DT, rng, new Set(), { activeWinId: 'w2' }, prevLandings);
      prevLandings = res.landings;
      for (const e of res.events) {
        if (e.type === 'meet') meetings.add(e.kind);
      }
      for (const p of pets) assertBounds(p, w);
    }

    expect(meetings.size).toBeGreaterThanOrEqual(3);
  });

  it('steps ten animals in well under 4 ms per frame', () => {
    const rng = seeded(77);
    const w = threeWindowWorld();
    const pets = PET_KINDS.map((k, i) => createPet(i + 1, k, 120 + i * 100, 260, rng));
    let prevLandings: Array<{ id: number; x: number; y: number }> = [];
    const ptr: PointerState = { x: 600, y: 500, vx: 40, vy: 0, speed: 40, idle: 0, inside: true };

    // Warm up JIT
    for (let f = 0; f < 120; f++) {
      prevLandings = stepAll(pets, w, DT, rng, new Set(), { activeWinId: 'w2', pointer: ptr }, prevLandings).landings;
    }

    const frames = 600;
    const t0 = performance.now();
    for (let f = 0; f < frames; f++) {
      prevLandings = stepAll(pets, w, DT, rng, new Set(), { activeWinId: 'w2', pointer: ptr }, prevLandings).landings;
    }
    const avgMs = (performance.now() - t0) / frames;
    expect(avgMs).toBeLessThan(4);
  });
});
