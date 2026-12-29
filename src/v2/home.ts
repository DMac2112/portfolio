import './shell';
import type { Trailer } from './trailer';

// The page scrolls by itself, no library in between: it moves exactly as far as the fingers do.
// This file only docks the big name into the menu, runs the links that jump, and keeps the reader's place.

const root = document.documentElement;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const coarse = matchMedia('(pointer: coarse)');

const main = document.querySelector<HTMLElement>('main')!;
const landing = document.querySelector<HTMLElement>('#top')!;
const intro = landing.querySelector<HTMLElement>('.v2-intro')!;
const name = landing.querySelector<HTMLElement>('.v2-name')!;
const avatar = name.querySelector<SVGSVGElement>('.pixel-stand')!;
const nav = document.querySelector<HTMLElement>('.v2-nav')!;
const brand = nav.querySelector<HTMLElement>('.v2-brand')!;
const coder = nav.querySelector<HTMLElement>('.v2-coder')!;
const runner = document.querySelector<HTMLElement>('.v2-runner')!;
const runnerSprite = runner.querySelector<SVGSVGElement>('.pixel-run')!;
const work = document.querySelector<HTMLElement>('#work')!;

const syncTab = () => root.classList.toggle('is-tab-hidden', document.hidden);
syncTab();
document.addEventListener('visibilitychange', syncTab);

const jumpTo = (y: number, smooth = false) =>
  window.scrollTo({ top: Math.max(0, y), behavior: smooth && !reduced.matches ? 'smooth' : 'instant' });

// ---------------------------------------------------------------- the name, from the landing into the menu

// Moved out of the landing once, so it can sit above the menu.
const slot = document.createElement('div');
slot.className = 'v2-name-slot';
name.before(slot);
main.prepend(name);
Object.assign(name.style, { position: 'fixed', margin: '0', zIndex: '60', pointerEvents: 'none', transformOrigin: 'top left' });
brand.style.color = 'transparent';

type Path = { x: number; y: number; scale: number };
/** `handoff` is where the first section reaches the menu. The name is in its place a moment earlier, at `landed`. */
const dock = { handoff: 1, landed: 1, name: { x: 0, y: 0, scale: 1 } as Path, from: { x: 0, y: 0 }, runner: { x: 0, y: 0, scale: 1 } as Path };

// Where the browser can tie an animation to the scroll position it moves both on the same frame as the page.
const Timeline = 'rangeStart' in Animation.prototype
  ? (window as unknown as { ScrollTimeline?: new (options: object) => AnimationTimeline }).ScrollTimeline
  : undefined;
let tied: Animation[] = [];

function tie() {
  for (const animation of tied) animation.cancel();
  tied = [];
  if (!Timeline || reduced.matches) return;
  const timeline = new Timeline({ source: root, axis: 'block' });
  const options = { timeline, fill: 'both', rangeStart: '0px', rangeEnd: `${dock.landed}px` } as KeyframeAnimationOptions;
  const { name: to, from, runner: end } = dock;
  tied = [
    name.animate({ transform: ['translate3d(0, 0, 0) scale(1)', `translate3d(${to.x}px, ${to.y}px, 0) scale(${to.scale})`] }, options),
    intro.animate({ opacity: [1, 0] }, options),
    runner.animate({ transform: [`translate3d(${from.x}px, ${from.y}px, 0) scale(1)`, `translate3d(${end.x}px, ${end.y}px, 0) scale(${end.scale})`] }, options),
  ];
}

function measure() {
  measureSheets();
  for (const animation of tied) animation.cancel();
  tied = [];
  name.style.transform = 'none';
  const box = slot.getBoundingClientRect();
  name.style.width = `${box.width}px`;
  slot.style.height = `${name.offsetHeight}px`;
  const left = slot.getBoundingClientRect().left;
  const top = slot.getBoundingClientRect().top + scrollY;
  name.style.left = `${left}px`;
  name.style.top = `${top}px`;

  const sprite = avatar.getBoundingClientRect();
  const to = brand.getBoundingClientRect();
  const seat = coder.getBoundingClientRect();
  const height = (seat.height * 24) / 18;
  const size = (el: Element) => parseFloat(getComputedStyle(el).fontSize);
  dock.handoff = Math.max(1, place(work));
  dock.landed = Math.max(1, dock.handoff * 0.88);
  dock.name = { x: to.left - left, y: to.top - top, scale: size(brand) / size(name) };
  dock.from = { x: sprite.left, y: sprite.top };
  dock.runner = { x: seat.left, y: seat.bottom - height, scale: sprite.height > 0 ? height / sprite.height : 1 };
  runner.style.height = `${sprite.height}px`;
  tie();
  state = '';
}

let state = '';
let frame = '';

function render() {
  const y = Math.max(0, scrollY);
  const p = Math.min(1, y / dock.landed);
  // Zoomed in, a jump to the first section can come to rest a fraction of a pixel short of it.
  const docked = y >= dock.handoff - 1;

  if (reduced.matches) {
    const { x, y: up, scale } = dock.name;
    intro.style.opacity = ''; // left over when the visitor switches motion off further down the page
    name.style.transform = docked ? `translate3d(${x}px, ${up}px, 0) scale(${scale})` : `translate3d(0, ${-y}px, 0)`;
  } else if (!Timeline && (!docked || state !== 'docked')) {
    const { name: to, from, runner: end } = dock;
    name.style.transform = `translate3d(${to.x * p}px, ${to.y * p}px, 0) scale(${1 + (to.scale - 1) * p})`;
    runner.style.transform = `translate3d(${from.x + (end.x - from.x) * p}px, ${from.y + (end.y - from.y) * p}px, 0) scale(${1 + (end.scale - 1) * p})`;
    intro.style.opacity = String(1 - p);
  }

  const next = docked ? 'docked' : p === 0 || reduced.matches ? 'landing' : p === 1 ? 'landed' : 'between';
  if (next === 'between') {
    const run = `run-${(Math.floor(y / 28) % 4) + 1}`;
    if (run !== frame) runnerSprite.dataset.frame = frame = run;
  }
  if (next === state) return;
  state = next;
  avatar.style.visibility = next === 'landing' ? 'visible' : 'hidden';
  name.classList.toggle('is-docking', next !== 'landing');
  runner.style.visibility = next === 'between' ? 'visible' : 'hidden';
  name.style.color = docked ? 'var(--ink)' : 'var(--white)';
  name.style.zIndex = reduced.matches && !docked ? '40' : '60';
  coder.style.opacity = docked || next === 'landed' ? '1' : '0';
  nav.classList.toggle('is-solid', docked);
}

// ---------------------------------------------------------------- places on the page

/** Where the page has to be scrolled to for this element to sit under the menu. */
function place(target: HTMLElement): number {
  if (target === landing) return 0;
  return Math.max(0, target.getBoundingClientRect().top + scrollY - (parseFloat(getComputedStyle(target).scrollMarginTop) || 0));
}

const sheets = [...document.querySelectorAll<HTMLElement>('.wk-sheet')];
const pages = sheets.map((sheet) => sheet.querySelector<HTMLElement>('.wk-page'));
const list = document.querySelector<HTMLElement>('.wk-list')!;
/** Only where the old words can also fade away under the fingers. Everywhere else the projects follow each other like any page. */
const rolls = CSS.supports('animation-timeline', 'view()') && CSS.supports('timeline-scope', '--a');
/** Switches the roll on. A sheet taller than the screen is read to its end before the next one covers it, so the styles
 *  need to know how tall each is, and how far the client's page can move in its frame. */
function measureSheets() {
  const narrow = matchMedia('(max-width: 599px)').matches;
  const sizes = sheets.map((sheet, i) => {
    const page = pages[i];
    const shot = page?.querySelector<HTMLImageElement>('.wk-shot');
    const ratio = narrow || !shot ? 1300 / 780 : Number(shot.getAttribute('height')) / Number(shot.getAttribute('width'));
    return [sheet.offsetHeight, page ? Math.max(0, Math.floor(page.clientWidth * ratio - page.clientHeight)) : 0];
  });
  sizes.forEach(([height, travel], i) => {
    list.style.setProperty(`--h${i}`, `${height}px`);
    list.style.setProperty(`--r${i}`, `min(var(--rest-max), ${travel}px)`);
  });
  root.classList.toggle('v2-roll', rolls);
}

/** With the pointer on a client's page, the wheel or the fingers move that page to its very end before they move this one.
 *  Only while all of it that fits is on the screen: a sheet on its way in, or half covered, must not stop anybody. On touch
 *  screens a finger always moves the whole page. */
const pointer = matchMedia('(hover: hover) and (pointer: fine)');
for (const page of pages) page?.addEventListener('scroll', () => page.style.setProperty('--left', `${page.scrollHeight - page.clientHeight - page.scrollTop}px`), { passive: true });
function openPages() {
  const head = nav.offsetHeight;
  const foot = root.clientHeight;
  const tops = sheets.map((sheet) => sheet.getBoundingClientRect().top);
  const shown = pages.map((page, i) => {
    if (!page) return 0;
    const box = page.getBoundingClientRect();
    return (Math.min(box.bottom, foot, tops[i + 1] ?? foot) - Math.max(box.top, head)) / Math.min(box.height, foot - head);
  });
  pages.forEach((page, i) => {
    page?.classList.toggle('is-live', pointer.matches && shown[i] > 0.985);
    // Out of sight it goes back to its top, so nobody has to scroll through it again on the way up.
    if (page?.scrollTop && shown[i] <= 0) page.scrollTop = 0;
  });
}

const stops = [landing, ...document.querySelectorAll<HTMLElement>('#work, .wk-at, #experience, #about, #dominikos')];
let starts: number[] = [];
const measureStops = () => {
  starts = [...stops.map(place), Math.max(1, root.scrollHeight)];
};

/** The reader's place as "this far into that section", which still means the same after the window changes shape. */
let spot = { stop: 0, part: 0 };
function noteSpot(y: number) {
  let stop = 0;
  while (stop < stops.length - 1 && y >= starts[stop + 1] - 1) stop++;
  spot = { stop, part: Math.max(0, y - starts[stop]) / Math.max(1, starts[stop + 1] - starts[stop]) };
}
const spotNow = () => starts[spot.stop] + spot.part * (starts[spot.stop + 1] - starts[spot.stop]);

// ---------------------------------------------------------------- scrolling, turning, resizing

// Layout width, not innerWidth: on iPhones innerWidth also changes with pinch zoom.
let width = root.clientWidth;
let height = root.clientHeight;
let content = main.clientWidth;
let lastY = -1;
let printing = false;
/** Before the first turn or resize, and where the page came to rest after it: turning back returns to the exact line. */
let before: { width: number; height: number; y: number; rest: number } | undefined;

const sameShape = () => root.clientWidth === width && main.clientWidth === content && (coarse.matches || root.clientHeight === height);

function onScroll() {
  if (printing || scrollY === lastY) return;
  // Turning the device moves the page before the resize event; the old measurements would lose the reader's place.
  if (!sameShape()) return;
  lastY = scrollY;
  openPages();
  render();
  noteSpot(lastY);
}

function onShape() {
  // On touch screens a height-only change is just the browser's toolbar sliding away.
  if (printing || sameShape()) return;
  if (!before || Math.abs(lastY - before.rest) > 2) before = { width, height, y: lastY, rest: lastY };
  width = root.clientWidth;
  height = root.clientHeight;
  content = main.clientWidth;
  measure();
  measureStops();
  const back = before.width === width && (coarse.matches || before.height === height);
  jumpTo(back ? before.y : spotNow());
  lastY = before.rest = scrollY;
  openPages();
  render();
  if (back) noteSpot(lastY);
}

function refresh() {
  measure();
  measureStops();
  lastY = scrollY;
  openPages();
  render();
  noteSpot(lastY);
}

addEventListener('scroll', onScroll, { passive: true });
addEventListener('resize', onShape);
// Without the roll the page is shorter: the reader stays in the same section. Chrome shortens it in two steps.
reduced.addEventListener('change', () => {
  const there = spot;
  const settle = () => {
    refresh();
    spot = there;
    jumpTo(spotNow());
  };
  settle();
  setTimeout(settle, 120);
});
// Text that wraps differently, or the strip beside a phone's camera, moves what is below without any resize event.
let seen = false;
new ResizeObserver(() => {
  if (!seen) seen = true;
  else if (printing) return;
  else if (sameShape()) refresh();
  else onShape();
}).observe(main);

// ---------------------------------------------------------------- links that jump

/** An address can carry anything after its #. */
function fragment(hash: string) {
  try { return decodeURIComponent(hash.slice(1)); } catch { return ''; }
}

function go(target: HTMLElement, smooth = true) {
  jumpTo(place(target), smooth);
}

document.addEventListener('click', (event) => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const href = (event.target as Element | null)?.closest<HTMLAnchorElement>('a[href^="#"]')?.getAttribute('href');
  const target = href && href !== '#' ? document.getElementById(fragment(href)) : null;
  if (!href || !target) return;
  event.preventDefault();
  // The address first, then the move: Back then returns to the line that was being read.
  if (location.hash !== href) {
    noteSpot(scrollY);
    history.replaceState({ seen: true, y: scrollY, at: spot }, '');
    history.pushState({ seen: true }, '', href);
  }
  // The keyboard goes along, so the next Tab starts in that section and not back in the menu.
  if (!target.hasAttribute('tabindex')) {
    target.tabIndex = -1;
    target.addEventListener('blur', () => target.removeAttribute('tabindex'), { once: true });
  }
  target.focus({ preventScroll: true });
  go(target);
});
// Back and Forward lead to a place the browser remembers, and it goes there by itself. Only a newly typed address needs help,
// and Chrome, which goes back to the start of a section instead of the line that was being read in it.
const markSeen = () => history.replaceState({ ...history.state, seen: true }, '');
addEventListener('hashchange', () => {
  const target = document.getElementById(fragment(location.hash));
  const { seen, y, at } = history.state ?? {};
  if (at) {
    // Kept as "this far into that section": the page may have been zoomed or turned since.
    if (Math.abs(scrollY - y) < 2 || (target && Math.abs(scrollY - place(target)) < 2)) {
      spot = at;
      jumpTo(spotNow());
    }
  } else if (target && !seen) {
    markSeen();
    go(target);
  }
});

// With the Tab key: a sheet that another one covers comes to the front, and nothing stays hidden behind the menu.
document.addEventListener('focusin', () => requestAnimationFrame(() => {
  const control = document.activeElement?.closest<HTMLElement>('main :is(a, button, input, textarea, summary)');
  if (!control?.matches(':focus-visible')) return;
  const clear = nav.offsetHeight + 12;
  const sheet = control.closest<HTMLElement>('.wk-sheet');
  if (sheet && getComputedStyle(sheet).position === 'sticky') {
    // Where the page has to be for this control to lie open: its own sheet in place, scrolled down as far as the control needs.
    const start = place(document.getElementById(sheet.dataset.at!)!);
    const inside = control.getBoundingClientRect().bottom - sheet.getBoundingClientRect().top;
    const reach = start + Math.max(0, inside + clear - innerHeight);
    const last = start + Math.max(0, sheet.offsetHeight - (innerHeight - nav.offsetHeight));
    const next = sheets[sheets.indexOf(sheet) + 1];
    const covered = next && next.getBoundingClientRect().top < innerHeight - 1;
    if (covered || scrollY < reach - 1 || control.getBoundingClientRect().top < clear - 13) jumpTo(Math.min(reach, last));
    return;
  }
  const { top, height: h } = control.getBoundingClientRect();
  if (top < clear - 1 && h < innerHeight - clear) scrollBy({ top: top - clear, behavior: 'instant' });
}));

// ---------------------------------------------------------------- printing

let printY = 0;
const endPrinting = () => {
  if (!printing) return;
  printing = false;
  if (!sameShape()) return onShape();
  measure();
  measureStops();
  jumpTo(printY);
  lastY = scrollY;
  render();
};
addEventListener('beforeprint', () => {
  if (!printing) printY = scrollY;
  printing = true;
});
addEventListener('afterprint', () => requestAnimationFrame(() => requestAnimationFrame(endPrinting)));
// In case a browser never sends afterprint: the page can only be touched again once printing is over.
for (const type of ['pointerdown', 'wheel', 'touchstart', 'keydown']) addEventListener(type, endPrinting, { capture: true, passive: true });

// ---------------------------------------------------------------- the desktop, its window and its film

const tour = document.querySelector<HTMLElement>('.fin-win');
if (tour) {
  const desktop = tour.closest<HTMLElement>('.fin-desktop')!;
  const icon = desktop.querySelector<HTMLElement>('.fin-tour')!;
  const tip = desktop.querySelector<HTMLElement>('.fin-tip')!;
  const bar = tour.querySelector<HTMLElement>('.fin-titlebar')!;
  const large = tour.querySelector<HTMLButtonElement>('.fin-max')!;
  const task = document.querySelector<HTMLButtonElement>('.fin-task')!;
  const icons = desktop.querySelector<HTMLElement>('.fin-icons')!;
  const film = tour.querySelector<HTMLElement>('.tr')!;
  const toggle = tour.querySelector<HTMLButtonElement>('.fin-pause')!;
  let trailer: Trailer | undefined;
  let loading: Promise<void> | undefined;
  let paused = reduced.matches;
  let inView = false;
  let greeting = 0;

  const sync = () => {
    if (!tour.hidden && inView && !paused && !document.hidden) trailer?.play();
    else trailer?.pause();
    toggle.textContent = paused ? 'Play preview' : 'Pause preview';
    task.setAttribute('aria-pressed', String(!tour.hidden));
    // The Tab key does not go where the window hides everything.
    icons.inert = !tour.hidden && tour.classList.contains('is-max');
  };
  // Its animation code is the heaviest part of the page, so it only comes when somebody reaches for it. Without a connection
  // the film keeps its first picture, and the next try loads it again.
  const load = () => loading ??= import('./trailer')
    .then(({ createTrailer }) => {
      trailer = createTrailer(film, paused);
      // Hidden until there is a film to pause.
      toggle.hidden = !trailer;
    })
    .catch(() => { loading = undefined; })
    .then(sync);

  const open = () => {
    clearTimeout(greeting);
    greeter.disconnect();
    tip.hidden = true;
    const fresh = task.hidden;
    if (fresh) {
      tour.style.removeProperty('--dx');
      tour.style.removeProperty('--dy');
      if (!paused) trailer?.restart();
    }
    tour.hidden = task.hidden = false;
    tour.focus({ preventScroll: true });
    // Asked for while the desktop is only halfway up the screen: it comes into view.
    tour.scrollIntoView({ block: 'nearest', behavior: reduced.matches ? 'auto' : 'smooth' });
    void load();
    sync();
  };
  /** Closed for good, or put away in the taskbar. */
  const close = (away = false) => {
    tour.hidden = true;
    task.hidden = !away;
    sync();
    (away ? task : icon).focus({ preventScroll: true });
  };
  // The balloon comes up once, when the desktop is really being looked at, and never after the window was open.
  const greeter = new IntersectionObserver((entries) => {
    clearTimeout(greeting);
    if (entries.at(-1)!.intersectionRatio < 0.6) return;
    greeting = window.setTimeout(() => {
      tip.hidden = false;
      greeter.disconnect();
    }, 700);
  }, { threshold: 0.6 });
  icon.addEventListener('click', (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    open();
  });
  tip.querySelector('.fin-tip-go')!.addEventListener('click', open);
  // Somebody on the keyboard is never in a balloon that is still fading in.
  tip.addEventListener('focusin', () => tip.getAnimations().forEach((a) => a.finish()));
  tip.querySelector('.fin-tip-close')!.addEventListener('click', () => {
    tip.hidden = true;
    icon.focus({ preventScroll: true });
  });
  for (const way of [icon, tip]) for (const type of ['pointerenter', 'focusin']) way.addEventListener(type, load, { once: true });
  tour.querySelector('.fin-close')!.addEventListener('click', () => close());
  tour.querySelector('.fin-min')!.addEventListener('click', () => close(true));
  task.addEventListener('click', () => tour.hidden ? open() : close(true));
  const resize = () => {
    large.setAttribute('aria-label', tour.classList.toggle('is-max') ? 'Restore' : 'Maximise');
    sync();
  };
  large.addEventListener('click', resize);
  // Turned upright, a phone has no large window, and nothing to make it small again.
  matchMedia('(min-width: 600px)').addEventListener('change', ({ matches }) => { if (!matches && tour.classList.contains('is-max')) resize(); });
  tour.addEventListener('keydown', (event) => { if (event.key === 'Escape') close(); });

  // Its title bar moves it, as far as the desktop goes, and a double click makes it large.
  bar.addEventListener('dblclick', (event) => { if (!(event.target as Element).closest('button') && getComputedStyle(large).display !== 'none') resize(); });
  // Safari would select the names on the desktop along the way.
  bar.addEventListener('mousedown', (event) => { if (!(event.target as Element).closest('button')) event.preventDefault(); });
  bar.addEventListener('pointerdown', (event) => {
    if (event.button || event.pointerType === 'touch' || (event.target as Element).closest('button') || tour.classList.contains('is-max')) return;
    const box = tour.getBoundingClientRect(), room = desktop.getBoundingClientRect();
    const [x, y] = ['--dx', '--dy'].map((name) => parseFloat(tour.style.getPropertyValue(name)) || 0);
    const between = (value: number, low: number, high: number) => Math.min(Math.max(value, low), Math.max(low, high));
    const move = (to: PointerEvent) => {
      // The button was let go outside the browser.
      if (!to.buttons) return drop();
      tour.style.setProperty('--dx', `${x + between(to.clientX - event.clientX, room.left - box.left, room.right - box.right)}px`);
      tour.style.setProperty('--dy', `${y + between(to.clientY - event.clientY, room.top - box.top, room.bottom - box.bottom)}px`);
    };
    const drop = () => {
      bar.removeEventListener('pointermove', move);
      bar.removeEventListener('lostpointercapture', drop);
    };
    bar.setPointerCapture(event.pointerId);
    bar.addEventListener('pointermove', move);
    bar.addEventListener('lostpointercapture', drop);
  });

  toggle.addEventListener('click', () => {
    paused = !paused;
    sync();
  });
  document.addEventListener('visibilitychange', sync);
  reduced.addEventListener('change', () => {
    if (reduced.matches) paused = true;
    sync();
  });
  new IntersectionObserver((entries) => {
    inView = entries.at(-1)!.intersectionRatio >= 0.25;
    sync();
  }, { threshold: 0.25 }).observe(film);
  // Another size of desktop, for example after turning a tablet: the window goes back to the middle.
  new ResizeObserver(() => {
    tour.style.removeProperty('--dx');
    tour.style.removeProperty('--dy');
  }).observe(desktop);
  greeter.observe(desktop);
}

// ---------------------------------------------------------------- start

nav.style.transition = 'none';
// The roll makes the page longer. Whoever scrolled on before this code arrived stays in the same section.
const ahead = window.v2Early?.moved && scrollY > 0;
if (ahead) {
  measureStops();
  noteSpot(scrollY);
}
measure();
measureStops();
if (ahead) jumpTo(spotNow());
const entry = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
if (location.hash && entry?.type !== 'reload' && entry?.type !== 'back_forward') {
  const target = document.getElementById(fragment(location.hash));
  // On a slow connection the visitor may have scrolled on by now: leave them where they are.
  if (target && !window.v2Early?.moved) go(target, false);
}
markSeen();
root.classList.remove('v2-pre-docked');
lastY = scrollY;
openPages();
render();
noteSpot(lastY);
requestAnimationFrame(() => nav.style.removeProperty('transition'));
document.fonts.ready.then(refresh);
addEventListener('pageshow', (event) => {
  // Back from another page: the device may have been turned meanwhile.
  if (event.persisted) sameShape() ? refresh() : onShape();
  else if (scrollY !== lastY) refresh();
});
