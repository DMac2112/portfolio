// The goats on the desktop: one layer beside the windows and one loop, only while there are goats.
// It outlives the program's window and ends when the desktop does.
import { create } from 'zustand';
import { byId } from '../../registry';
import { useOSStore } from '../../store/osStore';
import { useFreeze } from '../../freeze/freezeStore';
import { useSaver } from '../../screensaver/store';
import { isFreeFloat, prefersReducedMotion } from '../../env';
import { fullscreenElement } from '../../hooks/useFullscreen';
import { drawGoat, type Look } from './draw';
import {
  GOAT_H, HALF, carry, createGoat, drop, hop, ledges, letGo, offLimits, pickUp,
  place, step, type Goat, type GoatEvent, type Label, type Win, type World,
} from './engine';

/** the drawing's box: the goat stands at (ORIGIN_X, ORIGIN_Y) inside it */
export const BOX_W = 68;
export const BOX_H = 62;
const ORIGIN_X = 32;
const ORIGIN_Y = 56;
const HOLD_MS = 550;

export const maxGoats = (): number => (isFreeFloat() ? 5 : 2);

interface HerdState {
  count: number;
  /** what has just happened, in words */
  news: string;
  /** the goats did it by themselves: shown, not read out */
  ambient: boolean;
}
export const useHerd = create<HerdState>(() => ({ count: 0, news: '', ambient: false }));

interface Body {
  goat: Goat;
  el: HTMLDivElement;
  canvas: HTMLCanvasElement;
  hit: HTMLDivElement;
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
const pointer = { x: 0, y: 0, at: -1e9 };
const winEls = new Map<string, HTMLElement>();

const rng = Math.random;
const wantsStill = () => document.documentElement.dataset.motion === 'reduce' || prefersReducedMotion();
const main = () => document.getElementById('os-main');

function say(news: string, ambient = false): void {
  useHerd.setState({ count: bodies.length, news, ambient });
}

function tally(): string {
  const n = bodies.length;
  if (!n) return 'No goats out. The desktop is quiet.';
  return n === 1 ? 'One goat is on the desktop.' : `${n} goats are on the desktop.`;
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

function readWorld(width: number, floor: number): World {
  const os = useOSStore.getState();
  const wins: Win[] = [];
  let game: World['game'] = null;
  const shown = os.order.filter((id) => os.windows[id].state !== 'minimized');
  for (const id of shown) {
    const w = os.windows[id];
    let { x, y, width: ww, height } = w.state === 'maximized' || !isFreeFloat()
      ? { x: 0, y: 0, width, height: floor }
      : w.rect;
    let moving = false;
    // a window being dragged is only written to the store on drop, so look at where it is now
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
  return { w: width, floor, wins, game, labels };
}

/** Icon captions that nothing is covering. */
function readLabels(host: HTMLElement, world: World): Label[] {
  const base = host.getBoundingClientRect();
  const out: Label[] = [];
  host.querySelectorAll<HTMLElement>('.icon-grid .desk-icon span').forEach((span, i) => {
    const r = span.getBoundingClientRect();
    const l = { id: String(i), left: r.left - base.left, top: r.top - base.top, right: r.right - base.left, bottom: r.bottom - base.top };
    const covered = world.wins.some((w) => l.right > w.left - 30 && l.left < w.right + 30
      && l.bottom + GOAT_H > w.top && l.top < w.bottom);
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

// ---------------------------------------------------------------- one goat on screen

function outline(body: Body): void {
  const { mode, dir } = body.goat;
  // only the body and the head take the pointer; legs and air do not
  const points = mode === 'sleep' ? [[-18, -18], [8, -22], [30, -14], [30, -1], [-18, -1]]
    : mode === 'sit' ? [[-18, -20], [4, -24], [12, -34], [28, -20], [14, -2], [-18, -2]]
      : mode === 'held' ? [[-14, -22], [8, -44], [30, -34], [22, -12], [2, 0], [-14, -2]]
        : [[-18, -30], [4, -28], [10, -44], [28, -30], [22, -20], [13, -11], [-16, -11]];
  body.hit.style.clipPath = `polygon(${points
    .map(([x, y]) => `${ORIGIN_X + (dir === 1 ? x : -x)}px ${ORIGIN_Y + y}px`).join(',')})`;
}

function gazeAt(goat: Goat): number {
  if (still || (goat.mode !== 'stand' && goat.mode !== 'sit') || performance.now() - pointer.at > 6000) return 0;
  const dx = pointer.x - goat.x;
  const dy = pointer.y - (goat.y - 32);
  if (Math.hypot(dx, dy) > 260) return 0;
  if (Math.abs(dx) > 30) goat.dir = dx > 0 ? 1 : -1;
  return Math.round(Math.max(-0.45, Math.min(0.4, Math.atan2(dy, Math.max(40, Math.abs(dx))))) * 10) / 10;
}

function paint(body: Body, dt: number): void {
  const { goat } = body;
  const speed = goat.mode === 'walk' ? 1.3 : goat.mode === 'climb' ? 1.1 : 1;
  body.anim += dt * speed;
  if (!still) body.blink -= dt;
  if (body.blink < -0.14) body.blink = 2.5 + rng() * 4;
  const moving = goat.mode === 'walk' || goat.mode === 'climb';
  const busy = moving || goat.mode === 'chew' || goat.mode === 'held';
  const look: Look = {
    mode: goat.mode,
    phase: moving ? Math.round((body.anim % 1) * 16) / 16 : busy ? Math.round(body.anim * 20) / 20 : 0,
    shut: goat.mode === 'sleep' || body.blink < 0,
    gaze: gazeAt(goat),
  };
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const key = `${look.mode} ${look.phase} ${look.shut} ${look.gaze} ${goat.dir} ${dpr}`;
  if (key !== body.drawn) {
    body.drawn = key;
    const { canvas } = body;
    if (canvas.width !== Math.round(BOX_W * dpr)) {
      canvas.width = Math.round(BOX_W * dpr);
      canvas.height = Math.round(BOX_H * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, BOX_W, BOX_H);
      ctx.translate(ORIGIN_X, ORIGIN_Y);
      ctx.scale(goat.dir, 1);
      drawGoat(ctx, look);
    }
    outline(body);
  }
  const x = Math.round((goat.x - ORIGIN_X) * dpr) / dpr;
  const y = Math.round((goat.y - ORIGIN_Y) * dpr) / dpr;
  // on the side of a window it stands on the wall, head up
  body.el.style.transform = goat.mode === 'climb'
    ? `translate3d(${x}px,${y}px,0) rotate(-90deg)`
    : `translate3d(${x}px,${y}px,0)`;
}

// ---------------------------------------------------------------- the loop

function tick(now: number): void {
  frame = 0;
  if (!layer || !bodies.length) return;
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;

  if (!layer.isConnected) {
    // the other shell took over (the screen changed shape), or the desktop is gone
    const shell = document.querySelector('.desktop, .mshell');
    if (!shell) return end();
    shell.appendChild(layer);
    while (bodies.length > maxGoats()) sendHome(bodies[bodies.length - 1].goat.id);
  }
  frame = requestAnimationFrame(tick);
  // sitting still, a look four times a second is enough
  if (still && now - lookedAt < 250 && !bodies.some((b) => b.goat.mode === 'held')) return;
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
  const world = readWorld(width, floor);
  labelsAge -= dt;
  if (labelsAge <= 0 && !still) {
    labelsAge = 0.5;
    labels = readLabels(host, world);
    world.labels = labels;
  }

  const calm = wantsStill();
  if (still && !calm) bodies.forEach((b) => drop(b.goat));
  still = calm;
  const taken = new Set(bites.keys());
  for (const body of bodies) {
    const { goat } = body;
    if (goat.mode !== 'held') {
      if (still) {
        if (goat.perch?.id !== 'floor' || goat.y !== floor || goat.x > width - HALF) {
          healFor(goat.id);
          place(goat, world);
        }
      } else {
        for (const e of step(goat, world, dt, rng, taken)) react(e);
      }
    }
    const hidden = goat.mode !== 'held' && offLimits(goat, world);
    body.el.style.display = hidden ? 'none' : '';
    if (!hidden) paint(body, dt);
  }
}

function react(e: GoatEvent): void {
  if (e.type === 'bite') bite(e.label, e.side, e.goat);
  else if (e.type === 'release') heal(e.label);
  else if (e.type === 'nap') say('A goat has dozed off.', true);
  else healFor(e.goat);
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
  button.addEventListener('click', () => { close(); sendHome(body.goat.id); });
  document.addEventListener('pointerdown', away, true);
  window.addEventListener('keydown', esc, true);
  button.focus({ preventScroll: true });
  closeMenu = close;
}

function hands(body: Body): void {
  const { hit, goat } = body;
  let grab: { id: number; x: number; y: number; lifted: boolean; timer: number } | null = null;

  const finish = (e: PointerEvent) => {
    if (!grab || e.pointerId !== grab.id) return;
    window.clearTimeout(grab.timer);
    grab = null;
    if (goat.mode !== 'held') return;
    const host = main();
    if (!host) return;
    const world = readWorld(host.clientWidth, host.clientHeight);
    if (still) place(goat, world);
    else letGo(goat, world);
    say(tally());
  };

  hit.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    if (grab && hit.hasPointerCapture(grab.id)) return; // a second finger on the same goat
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
      healFor(goat.id);
      pickUp(goat);
      say('A goat has been picked up.');
    }
    const host = main();
    if (!host) return;
    const at = local(e);
    // the pointer holds it by the scruff
    carry(goat, at.x - goat.dir * 2, at.y + 30, readWorld(host.clientWidth, host.clientHeight));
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

function onPointer(e: PointerEvent): void {
  const at = local(e);
  pointer.x = at.x;
  pointer.y = at.y;
  pointer.at = performance.now();
}

function begin(): boolean {
  const shell = document.querySelector('.desktop, .mshell');
  if (!shell) return false;
  layer = document.createElement('div');
  layer.className = 'goat-layer';
  layer.setAttribute('aria-hidden', 'true');
  shell.appendChild(layer);
  window.addEventListener('pointermove', onPointer, { capture: true, passive: true });
  windowsOpen = useOSStore.getState().order.length;
  unwatch = useOSStore.subscribe((s) => {
    // something new on the screen: everybody jumps
    if (s.order.length > windowsOpen && !still) bodies.forEach((b) => hop(b.goat));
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
  layer?.remove();
  layer = null;
  unwatch?.();
  unwatch = null;
  window.removeEventListener('pointermove', onPointer, { capture: true });
  useHerd.setState({ count: 0, news: '', ambient: false });
}

/** A place to drop in from: usually above an edge, so there is something to land on. */
function entry(world: World): number {
  const edges = ledges(world).filter((l) => l.id !== 'floor' && l.x1 - l.x0 > 40);
  const edge = edges.length && rng() < 0.75 ? edges[Math.floor(rng() * edges.length)] : null;
  if (edge) return edge.x0 + 16 + rng() * (edge.x1 - edge.x0 - 32);
  return world.w * (0.3 + rng() * 0.6);
}

/** Of a few such places, the one furthest from the goats already out. */
function freshEntry(world: World): number {
  const room = (x: number) => Math.min(1e6, ...bodies.map((b) => Math.abs(b.goat.x - x)));
  return Array.from({ length: 6 }, () => entry(world)).reduce((a, b) => (room(b) > room(a) ? b : a));
}

export function addGoat(): void {
  if (bodies.length >= maxGoats()) return;
  if (!layer && !begin()) return;
  const host = main();
  if (!host || !layer) return;
  const world = readWorld(host.clientWidth, host.clientHeight);

  const el = document.createElement('div');
  el.className = 'goat';
  const canvas = document.createElement('canvas');
  const hit = document.createElement('div');
  hit.className = 'goat__hit';
  el.append(canvas, hit);
  layer.appendChild(el);

  still = wantsStill();
  // goats that are to sit still take their places in a row
  const x = still ? world.w * 0.8 - bodies.length * 66 : freshEntry(world);
  const goat = createGoat(++serial, x, Math.min(GOAT_H, world.floor), rng() < 0.5 ? 1 : -1);
  if (still) place(goat, world);
  else drop(goat);
  const body: Body = { goat, el, canvas, hit, drawn: '', anim: rng(), blink: 2 + rng() * 3 };
  bodies.push(body);
  hands(body);
  paint(body, 0);
  say(bodies.length === 1 ? 'A goat drops in. You can pick it up.' : `Another one drops in. ${tally()}`);
  if (!frame) {
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }
}

export function sendHome(id: number): void {
  const i = bodies.findIndex((b) => b.goat.id === id);
  if (i < 0) return;
  healFor(id);
  bodies[i].el.remove();
  bodies.splice(i, 1);
  if (!bodies.length) end();
  say(`A goat went home. ${tally()}`);
}

export function sendAllHome(): void {
  if (!bodies.length) return;
  end();
  say('The goats have gone home.');
}
