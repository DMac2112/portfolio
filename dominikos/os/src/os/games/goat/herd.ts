// The animals on the desktop: one layer beside the windows and one loop, only while any are out.
// It outlives the program's window and ends when the desktop does.
import { create } from 'zustand';
import { byId } from '../../registry';
import { useOSStore } from '../../store/osStore';
import { useFreeze } from '../../freeze/freezeStore';
import { useSaver } from '../../screensaver/store';
import { isFreeFloat, prefersReducedMotion } from '../../env';
import { fullscreenElement } from '../../hooks/useFullscreen';
import { drawPet, petOutline, type Look } from './draw';
import { coatOf, PET_KINDS, SPECIES, type PetKind } from './species';
import {
  carry,
  createPet,
  drop,
  hop,
  ledgesFor,
  letGo,
  offLimits,
  petHalf,
  petHeight,
  pickUp,
  place,
  stepAll,
  type ClickEvent,
  type GoatEvent,
  type Label,
  type Mode,
  type Pet,
  type PointerState,
  type Rng,
  type Win,
  type World,
} from './engine';

/** Default goat drawing box (kept exported for callers). */
export const BOX_W = SPECIES.goat.boxW;
export const BOX_H = SPECIES.goat.boxH;
const HOLD_MS = 550;

export const petLimit = (freeFloat: boolean): number => (freeFloat ? 10 : 5);
export const maxPets = (): number => petLimit(isFreeFloat());
export const maxGoats = maxPets;

/** Choose a surprise kind, preferring kinds that are not currently out. */
export function chooseSurpriseKind(outKinds: ReadonlySet<PetKind>, rng: Rng = Math.random): PetKind {
  const missing = PET_KINDS.filter((k) => !outKinds.has(k));
  const pool = missing.length ? missing : PET_KINDS;
  return pool[Math.floor(rng() * pool.length)];
}

interface HerdState {
  count: number;
  max: number;
  lastKind: PetKind;
  /** what has just happened, in words */
  news: string;
  /** the animals did it by themselves: shown, not read out */
  ambient: boolean;
}
export const useHerd = create<HerdState>(() => ({
  count: 0,
  max: maxPets(),
  lastKind: 'goat',
  news: '',
  ambient: false,
}));

interface Body {
  pet: Pet;
  el: HTMLDivElement;
  canvas: HTMLCanvasElement;
  hit: HTMLDivElement;
  bubble: HTMLSpanElement | null;
  drawn: string;
  anim: number;
  blink: number;
}

interface Bite { span: HTMLElement; goat: number }

const bodies: Body[] = [];
const bites = new Map<string, Bite>();
let layer: HTMLDivElement | null = null;
let frame = 0;
let last = 0;
let lookedAt = 0;
let serial = 0;
let still = false;
let labels: Label[] = [];
let labelsAge = 0;
let windowsOpen = 0;
let unwatch: (() => void) | null = null;
let closeMenu: (() => void) | null = null;
let lastClick: ClickEvent | null = null;
let clickSeq = 0;
let prevLandings: Array<{ id: number; x: number; y: number }> = [];
const pointer = { x: 0, y: 0, vx: 0, vy: 0, speed: 0, at: -1e9 };
const winEls = new Map<string, HTMLElement>();

const rng = Math.random;
const wantsStill = () => document.documentElement.dataset.motion === 'reduce' || prefersReducedMotion();
const main = () => document.getElementById('os-main');

const ANIMATED_MODES = new Set<Mode>([
  'walk', 'climb', 'chew', 'held',
  'lounge', 'stalk', 'pounce', 'wash',
  'trot', 'fetch', 'wag', 'sniff', 'dig',
  'guard', 'dash', 'bath', 'crawl', 'flick',
  'fly', 'hop', 'peck', 'float', 'binky', 'burrow', 'rock',
]);

const STRIDE_MODES = new Set<Mode>(['walk', 'climb', 'trot', 'fetch', 'dash', 'crawl']);

function say(news: string, ambient = false, lastKind?: PetKind): void {
  useHerd.setState((prev) => ({
    count: bodies.length,
    max: maxPets(),
    lastKind: lastKind ?? prev.lastKind,
    news,
    ambient,
  }));
}

function tally(): string {
  const n = bodies.length;
  const lim = maxPets();
  if (!n) return 'No animals out. The desktop is quiet.';
  return n === 1 ? `1 of ${lim} out.` : `${n} of ${lim} out.`;
}

function article(word: string): string {
  return /^[aeiou]/i.test(word) ? `an ${word}` : `a ${word}`;
}

function petLabel(kind: PetKind): string {
  return SPECIES[kind].name.toLowerCase();
}

// ---------------------------------------------------------------- the world

function windowEl(id: string): HTMLElement | null {
  let el = winEls.get(id);
  if (!el?.isConnected) {
    el = document.querySelector<HTMLElement>(`[aria-labelledby="win-${id}-title"]`) ?? undefined;
    if (el) winEls.set(id, el);
  }
  return el ?? null;
}

function readWorld(width: number, floor: number): { world: World; activeWinId: string | null } {
  const os = useOSStore.getState();
  const wins: Win[] = [];
  let game: World['game'] = null;
  const shown = os.order.filter((id) => os.windows[id]?.state !== 'minimized');
  for (const id of shown) {
    const w = os.windows[id];
    let { x, y, width: ww, height } = w.state === 'maximized' || !isFreeFloat()
      ? { x: 0, y: 0, width, height: floor }
      : w.rect;
    let moving = false;
    const el = windowEl(id);
    if (el && el.style.willChange.includes('transform')) {
      const at = /translate3d\(\s*(-?[\d.]+)px,\s*(-?[\d.]+)px/.exec(el.style.transform);
      if (at) {
        const nx = Number(at[1]);
        const ny = Number(at[2]);
        const nw = parseFloat(el.style.width) || ww;
        const nh = parseFloat(el.style.height) || height;
        moving = nx !== x || ny !== y || nw !== ww || nh !== height;
        x = nx; y = ny; ww = nw; height = nh;
      }
    }
    const win: Win = { id, left: x, top: y, right: x + ww, bottom: y + height, moving };
    wins.push(win);
    if (id === shown[shown.length - 1] && w.appId !== 'goat' && byId(w.appId)?.category === 'games') game = win;
  }
  let activeWinId: string | null = null;
  if (os.focusedId && shown.includes(os.focusedId) && os.focusedId !== game?.id) {
    activeWinId = os.focusedId;
  } else {
    for (let i = wins.length - 1; i >= 0; i--) {
      if (wins[i].id !== game?.id && !wins[i].moving) {
        activeWinId = wins[i].id;
        break;
      }
    }
  }
  return { world: { w: width, floor, wins, game, labels }, activeWinId };
}

/** Icon captions that nothing is covering. */
function readLabels(host: HTMLElement, world: World): Label[] {
  const base = host.getBoundingClientRect();
  const out: Label[] = [];
  host.querySelectorAll<HTMLElement>('.icon-grid .desk-icon span').forEach((span, i) => {
    const r = span.getBoundingClientRect();
    const l = {
      id: String(i),
      left: r.left - base.left,
      top: r.top - base.top,
      right: r.right - base.left,
      bottom: r.bottom - base.top,
    };
    const covered = world.wins.some((w) => l.right > w.left - 30 && l.left < w.right + 30
      && l.bottom + 44 > w.top && l.top < w.bottom);
    if (r.width && !covered) out.push(l);
  });
  return out;
}

// ---------------------------------------------------------------- bites

function bite(id: string, side: 1 | -1, goat: number): void {
  const span = main()?.querySelectorAll<HTMLElement>('.icon-grid .desk-icon span')[Number(id)];
  if (!span) return;
  bites.set(id, { span, goat });
  span.classList.add(side === 1 ? 'goat-bitten-right' : 'goat-bitten-left');
  say(`A goat is nibbling the label “${span.textContent}”.`, true);
}

function heal(id: string): void {
  const b = bites.get(id);
  if (!b) return;
  b.span.classList.remove('goat-bitten-right', 'goat-bitten-left');
  bites.delete(id);
  say(`“${b.span.textContent}” is whole again.`, true);
}

function healFor(goat: number): void {
  bites.forEach((b, id) => { if (b.goat === goat) heal(id); });
}

// ---------------------------------------------------------------- one animal on screen

function outline(body: Body, look: Look, screenAligned: boolean): void {
  const { pet } = body;
  const spec = SPECIES[pet.kind];
  const points = petOutline(pet.kind, pet.mode, look);
  const flip = screenAligned ? 1 : pet.dir;
  const sc = pet.scale;
  body.hit.style.clipPath = `polygon(${points
    .map(([x, y]) => `${Math.round(spec.originX + x * sc * flip)}px ${Math.round(spec.originY + y * sc)}px`)
    .join(',')})`;
}

function gazeAt(pet: Pet, now: number): number {
  if (still) return 0;
  if (pet.mode !== 'stand' && pet.mode !== 'sit' && pet.mode !== 'lounge' && pet.mode !== 'wag' && pet.mode !== 'ride') {
    return 0;
  }
  if (now - pointer.at > 6000) return 0;
  const dx = pointer.x - pet.x;
  const dy = pointer.y - (pet.y - petHeight(pet) * 0.7);
  if (Math.hypot(dx, dy) > 260) return 0;
  if (Math.abs(dx) > 30 && pet.mode !== 'ride') pet.dir = dx > 0 ? 1 : -1;
  return Math.round(Math.max(-0.45, Math.min(0.4, Math.atan2(dy, Math.max(40, Math.abs(dx))))) * 10) / 10;
}

function syncBubble(body: Body): void {
  const text = body.pet.bubble;
  if (!text) {
    if (body.bubble) {
      body.bubble.remove();
      body.bubble = null;
    }
    return;
  }
  if (!body.bubble) {
    const span = document.createElement('span');
    span.className = 'pet__bubble';
    body.el.appendChild(span);
    body.bubble = span;
  }
  if (body.bubble.textContent !== text) body.bubble.textContent = text;
}

function paint(body: Body, dt: number, now: number): void {
  const { pet } = body;
  const spec = SPECIES[pet.kind];
  const mode = pet.mode;
  const isHangMoving = mode === 'hang' && (pet.aux ?? 0) > 0;
  const stride = STRIDE_MODES.has(mode) || isHangMoving;
  const busy = !still && (ANIMATED_MODES.has(mode) || isHangMoving);
  const speed = mode === 'fetch' || mode === 'dash' ? 2.1
    : mode === 'trot' ? 1.6
      : mode === 'walk' ? 1.3 * pet.pace
        : mode === 'climb' ? 1.1
          : isHangMoving ? 0.55 * pet.pace
            : 1;
  if (!still) {
    body.anim += dt * speed;
    body.blink -= dt;
    if (body.blink < -0.14) body.blink = 2.5 + rng() * 4;
  }

  const phase = stride
    ? Math.round((body.anim % 1) * 16) / 16
    : busy
      ? Math.round(body.anim * 16) / 16
      : 0;
  const shut = mode === 'sleep' || (!still && body.blink < 0);
  const gaze = gazeAt(pet, now);
  const screenAligned = pet.kind === 'snake' && mode === 'crawl';
  const auxQ = pet.aux !== undefined ? Math.round(pet.aux * 20) / 20 : 0;
  const crawlKey = screenAligned && pet.crawl
    ? `${Math.round(pet.crawl.s)}:${pet.crawl.cw}:${Math.round(pet.x)}:${Math.round(pet.y)}`
    : '';
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const key = `${mode} ${phase} ${shut} ${gaze} ${screenAligned ? 1 : pet.dir} ${auxQ} ${crawlKey} ${dpr}`;

  if (key !== body.drawn) {
    body.drawn = key;
    const look: Look = {
      mode,
      phase,
      shut,
      gaze,
      coat: coatOf(pet.kind, pet.coat),
      aux: pet.aux,
      crawl: pet.crawl,
      dir: pet.dir,
      x: pet.x,
      y: pet.y,
    };
    const { canvas } = body;
    const cw = Math.round(spec.boxW * dpr);
    const ch = Math.round(spec.boxH * dpr);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, spec.boxW, spec.boxH);
      ctx.translate(spec.originX, spec.originY);
      if (!screenAligned) ctx.scale(pet.dir, 1);
      ctx.scale(pet.scale, pet.scale);
      drawPet(ctx, pet.kind, look);
    }
    outline(body, look, screenAligned);
  }

  syncBubble(body);

  const x = Math.round((pet.x - spec.originX) * dpr) / dpr;
  const y = Math.round((pet.y - spec.originY) * dpr) / dpr;
  const rot = pet.kind === 'goat' && mode === 'climb' ? ' rotate(-90deg)' : '';
  body.el.style.transform = `translate3d(${x}px,${y}px,0)${rot}`;
}

// ---------------------------------------------------------------- the loop

function readPointerState(now: number, width: number, floor: number): PointerState {
  const idle = Math.max(0, (now - pointer.at) / 1000);
  const active = idle < 0.14;
  return {
    x: pointer.x,
    y: pointer.y,
    vx: active ? pointer.vx : 0,
    vy: active ? pointer.vy : 0,
    speed: active ? pointer.speed : 0,
    idle,
    inside: idle < 6 && pointer.x >= 0 && pointer.y >= 0 && pointer.x <= width && pointer.y <= floor,
  };
}

function tick(now: number): void {
  frame = 0;
  if (!layer || !bodies.length) return;
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;

  if (!layer.isConnected) {
    const shell = document.querySelector('.desktop, .mshell');
    if (!shell) return end();
    shell.appendChild(layer);
    while (bodies.length > maxPets()) sendHome(bodies[bodies.length - 1].pet.id);
    useHerd.setState({ count: bodies.length, max: maxPets() });
  }
  frame = requestAnimationFrame(tick);

  if (still && now - lookedAt < 250 && !bodies.some((b) => b.pet.mode === 'held')) return;
  lookedAt = now;

  const saver = useSaver.getState();
  if (saver.run || saver.open || useFreeze.getState().hungId || document.visibilityState !== 'visible') return;
  const host = main();
  if (!host) return;
  const full = fullscreenElement();
  const programFull = (full && full !== document.documentElement && !full.classList.contains('os-root'))
    || !!document.querySelector('[data-pseudo-fs], .win[data-fullscreen], .mwin[data-fullscreen]');
  layer.style.visibility = programFull ? 'hidden' : '';
  if (programFull) return;

  const width = host.clientWidth;
  const floor = host.clientHeight;
  layer.style.width = `${width}px`;
  layer.style.height = `${floor}px`;
  const { world, activeWinId } = readWorld(width, floor);
  labelsAge -= dt;
  if (labelsAge <= 0 && !still) {
    labelsAge = 0.5;
    labels = readLabels(host, world);
    world.labels = labels;
  }

  const calm = wantsStill();
  if (still && !calm) bodies.forEach((b) => drop(b.pet));
  still = calm;
  const taken = new Set(bites.keys());

  if (still) {
    for (const body of bodies) {
      const { pet } = body;
      if (pet.mode !== 'held') {
        const half = petHalf(pet);
        if (pet.perch?.id !== 'floor' || pet.y !== floor || pet.x > width - half) {
          healFor(pet.id);
          place(pet, world);
        }
      }
      const hidden = pet.mode !== 'held' && offLimits(pet, world);
      body.el.style.display = hidden ? 'none' : '';
      if (!hidden) paint(body, dt, now);
    }
    return;
  }

  const ptrState = readPointerState(now, width, floor);
  const pets = bodies.map((b) => b.pet);
  const res = stepAll(pets, world, dt, rng, taken, {
    activeWinId,
    pointer: ptrState,
    click: lastClick,
  }, prevLandings);
  prevLandings = res.landings;
  for (const e of res.events) react(e);

  for (const body of bodies) {
    const { pet } = body;
    const hidden = pet.mode !== 'held' && offLimits(pet, world);
    body.el.style.display = hidden ? 'none' : '';
    if (!hidden) paint(body, dt, now);
  }
}

function nameById(id: number): string {
  const found = bodies.find((b) => b.pet.id === id);
  return found ? petLabel(found.pet.kind) : 'animal';
}

function react(e: GoatEvent): void {
  if (e.type === 'bite') bite(e.label, e.side, e.goat);
  else if (e.type === 'release') heal(e.label);
  else if (e.type === 'nap') say(`The ${nameById(e.goat)} has dozed off.`, true);
  else if (e.type === 'awawa') say('The hyrax shouted awawa.', true);
  else if (e.type === 'meet') {
    if (e.kind === 'arch') say('The cat arched its back at the dog.', true);
    else if (e.kind === 'sniff') say(`The dog sniffed the ${nameById(e.other)}.`, true);
    else if (e.kind === 'huddle') say('Two hyraxes huddled together.', true);
    else if (e.kind === 'ride') say(`The bird perched on the ${nameById(e.other)}.`, true);
    else if (e.kind === 'cozy') say('The rabbit sat down next to the capybara.', true);
    else if (e.kind === 'startle') say('The tortoise tucked into its shell.', true);
  } else if (e.type === 'fall') {
    healFor(e.goat);
  }
}

// ---------------------------------------------------------------- hands

function local(e: { clientX: number; clientY: number }): { x: number; y: number } {
  const r = main()?.getBoundingClientRect();
  return { x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) };
}

function menuFor(body: Body, clientX: number, clientY: number): void {
  closeMenu?.();
  const menu = document.createElement('div');
  menu.className = 'ctx-menu';
  menu.setAttribute('role', 'menu');
  const button = document.createElement('button');
  button.type = 'button';
  button.setAttribute('role', 'menuitem');
  button.textContent = 'Send home';
  menu.appendChild(button);
  (layer?.parentElement ?? document.body).appendChild(menu);
  menu.style.left = `${Math.max(4, Math.min(clientX, window.innerWidth - menu.offsetWidth - 4))}px`;
  menu.style.top = `${Math.max(4, Math.min(clientY, window.innerHeight - menu.offsetHeight - 4))}px`;

  const away = (e: PointerEvent) => { if (!menu.contains(e.target as Node)) close(); };
  const esc = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    close();
  };
  function close(): void {
    document.removeEventListener('pointerdown', away, true);
    window.removeEventListener('keydown', esc, true);
    menu.remove();
    closeMenu = null;
  }
  button.addEventListener('click', () => { close(); sendHome(body.pet.id); });
  document.addEventListener('pointerdown', away, true);
  window.addEventListener('keydown', esc, true);
  button.focus({ preventScroll: true });
  closeMenu = close;
}

function hands(body: Body): void {
  const { hit, pet } = body;
  let grab: { id: number; x: number; y: number; lifted: boolean; timer: number } | null = null;

  const finish = (e: PointerEvent) => {
    if (!grab || e.pointerId !== grab.id) return;
    window.clearTimeout(grab.timer);
    grab = null;
    if (pet.mode !== 'held') return;
    const host = main();
    if (!host) return;
    const { world } = readWorld(host.clientWidth, host.clientHeight);
    if (still) place(pet, world);
    else letGo(pet, world);
    say(tally());
  };

  hit.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    if (grab && hit.hasPointerCapture(grab.id)) return;
    if (grab) window.clearTimeout(grab.timer);
    try { hit.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
    grab = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      lifted: false,
      timer: e.pointerType === 'mouse' ? 0 : window.setTimeout(() => {
        if (grab && !grab.lifted && hit.isConnected) menuFor(body, grab.x, grab.y);
      }, HOLD_MS),
    };
  });
  hit.addEventListener('pointermove', (e) => {
    if (!grab || e.pointerId !== grab.id) return;
    if (!grab.lifted) {
      if (Math.hypot(e.clientX - grab.x, e.clientY - grab.y) < 6) return;
      window.clearTimeout(grab.timer);
      grab.lifted = true;
      closeMenu?.();
      healFor(pet.id);
      pickUp(pet);
      say(`You picked up the ${petLabel(pet.kind)}.`);
    }
    const host = main();
    if (!host) return;
    const at = local(e);
    const liftY = Math.max(10, Math.round(petHeight(pet) * 0.68));
    carry(pet, at.x - pet.dir * 2, at.y + liftY, readWorld(host.clientWidth, host.clientHeight).world);
  });
  hit.addEventListener('pointerup', finish);
  hit.addEventListener('pointercancel', finish);
  hit.addEventListener('lostpointercapture', finish);
  hit.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (grab?.lifted) return;
    menuFor(body, e.clientX, e.clientY);
  });
}

// ---------------------------------------------------------------- coming and going

function onPointerMove(e: PointerEvent): void {
  const now = performance.now();
  const at = local(e);
  const dt = Math.max(0.004, Math.min(0.2, (now - pointer.at) / 1000));
  if (now - pointer.at < 250) {
    const vx = (at.x - pointer.x) / dt;
    const vy = (at.y - pointer.y) / dt;
    pointer.vx = pointer.vx * 0.4 + vx * 0.6;
    pointer.vy = pointer.vy * 0.4 + vy * 0.6;
    pointer.speed = Math.hypot(pointer.vx, pointer.vy);
  } else {
    pointer.vx = 0;
    pointer.vy = 0;
    pointer.speed = 0;
  }
  pointer.x = at.x;
  pointer.y = at.y;
  pointer.at = now;
}

function onDesktopDown(e: PointerEvent): void {
  if (e.button !== 0) return;
  const target = e.target as Element | null;
  const host = main();
  if (!target || !host || !host.contains(target)) return;
  // Only clicks on the empty desktop count (not windows, icons, menus, or animals)
  if (target.closest('.win, .mwin, .desk-icon, .goat, .ctx-menu, .sysdlg, button, a, input')) return;
  const at = local(e);
  lastClick = { x: at.x, y: at.y, seq: ++clickSeq };
}

function begin(): boolean {
  const shell = document.querySelector('.desktop, .mshell');
  if (!shell) return false;
  layer = document.createElement('div');
  layer.className = 'goat-layer';
  layer.setAttribute('aria-hidden', 'true');
  shell.appendChild(layer);
  window.addEventListener('pointermove', onPointerMove, { capture: true, passive: true });
  window.addEventListener('pointerdown', onDesktopDown, { passive: true });
  windowsOpen = useOSStore.getState().order.length;
  unwatch = useOSStore.subscribe((s) => {
    if (s.order.length > windowsOpen && !still) bodies.forEach((b) => hop(b.pet));
    windowsOpen = s.order.length;
    labelsAge = 0;
  });
  return true;
}

function end(): void {
  if (frame) cancelAnimationFrame(frame);
  frame = 0;
  closeMenu?.();
  [...bites.keys()].forEach(heal);
  bodies.length = 0;
  winEls.clear();
  labels = [];
  prevLandings = [];
  lastClick = null;
  layer?.remove();
  layer = null;
  unwatch?.();
  unwatch = null;
  window.removeEventListener('pointermove', onPointerMove, { capture: true });
  window.removeEventListener('pointerdown', onDesktopDown);
  useHerd.setState((prev) => ({
    count: 0,
    max: maxPets(),
    lastKind: prev.lastKind,
    news: '',
    ambient: false,
  }));
}

/** A place to drop in from: usually above an edge, so there is something to land on. */
function entry(world: World, pet: Pet): number {
  const edges = ledgesFor(world, pet).filter((l) => l.id !== 'floor' && l.x1 - l.x0 > 40);
  const edge = edges.length && rng() < 0.75 ? edges[Math.floor(rng() * edges.length)] : null;
  if (edge) return edge.x0 + 16 + rng() * (edge.x1 - edge.x0 - 32);
  return world.w * (0.2 + rng() * 0.65);
}

/** Of a few such places, the one furthest from the animals already out. */
function freshEntry(world: World, pet: Pet): number {
  const room = (x: number) => Math.min(1e6, ...bodies.map((b) => Math.abs(b.pet.x - x)));
  return Array.from({ length: 6 }, () => entry(world, pet)).reduce((a, b) => (room(b) > room(a) ? b : a));
}

export function pickSurpriseKind(): PetKind {
  return chooseSurpriseKind(new Set(bodies.map((b) => b.pet.kind)), rng);
}

export function addPet(kind?: PetKind): PetKind | null {
  if (bodies.length >= maxPets()) return null;
  if (!layer && !begin()) return null;
  const host = main();
  if (!host || !layer) return null;
  const { world } = readWorld(host.clientWidth, host.clientHeight);
  const chosen = kind ?? pickSurpriseKind();
  const spec = SPECIES[chosen];

  const el = document.createElement('div');
  el.className = 'goat';
  el.style.width = `${spec.boxW}px`;
  el.style.height = `${spec.boxH}px`;
  el.style.transformOrigin = `${spec.originX}px ${spec.originY}px`;
  const canvas = document.createElement('canvas');
  canvas.style.width = `${spec.boxW}px`;
  canvas.style.height = `${spec.boxH}px`;
  const hit = document.createElement('div');
  hit.className = 'goat__hit';
  el.append(canvas, hit);
  layer.appendChild(el);

  still = wantsStill();
  const tempPet = createPet(++serial, chosen, world.w * 0.5, Math.min(spec.height, world.floor), rng);
  let x = still
    ? Math.max(spec.half, world.w * 0.88 - bodies.length * 58)
    : freshEntry(world, tempPet);
  let y = Math.min(petHeight(tempPet), world.floor);

  if (!still && chosen === 'bird') {
    const fromLeft = rng() < 0.5;
    x = fromLeft ? spec.half : Math.max(spec.half, world.w - spec.half);
    y = Math.min(Math.max(24, world.floor * (0.12 + rng() * 0.2)), world.floor);
    tempPet.dir = fromLeft ? 1 : -1;
  } else if (!still && chosen === 'sloth') {
    y = 22;
  }

  tempPet.x = x;
  tempPet.y = y;
  tempPet.fallY = y;

  if (still) {
    place(tempPet, world);
  } else if (chosen !== 'bird' && chosen !== 'sloth') {
    drop(tempPet);
  }

  const body: Body = {
    pet: tempPet,
    el,
    canvas,
    hit,
    bubble: null,
    drawn: '',
    anim: rng(),
    blink: 2 + rng() * 3,
  };
  bodies.push(body);
  hands(body);
  paint(body, 0, performance.now());

  const label = petLabel(chosen);
  const verb = chosen === 'bird' ? 'flies in' : chosen === 'sloth' ? 'drifts in on a leaf' : 'drops in';
  const msg = bodies.length === 1
    ? `${article(label).replace(/^a/, 'A')} ${verb}. You can pick it up.`
    : `${article(label).replace(/^a/, 'A')} ${verb}. ${tally()}`;
  say(msg, false, chosen);

  if (!frame) {
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }
  return chosen;
}

export function addSurprise(): PetKind | null {
  return addPet();
}

export function addGoat(): void {
  addPet('goat');
}

export function sendHome(id: number): void {
  const i = bodies.findIndex((b) => b.pet.id === id);
  if (i < 0) return;
  const label = petLabel(bodies[i].pet.kind);
  healFor(id);
  bodies[i].el.remove();
  bodies.splice(i, 1);
  if (!bodies.length) end();
  say(`The ${label} went home. ${tally()}`);
}

export function sendAllHome(): void {
  if (!bodies.length) return;
  end();
  say('All the animals have gone home.');
}
