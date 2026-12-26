import { positionStrip } from './shell';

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
const dock = { handoff: 1, name: { x: 0, y: 0, scale: 1 } as Path, from: { x: 0, y: 0 }, runner: { x: 0, y: 0, scale: 1 } as Path };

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
  const options = { timeline, fill: 'both', rangeStart: '0px', rangeEnd: `${dock.handoff}px` } as KeyframeAnimationOptions;
  const { name: to, from, runner: end } = dock;
  tied = [
    name.animate({ transform: ['translate3d(0, 0, 0) scale(1)', `translate3d(${to.x}px, ${to.y}px, 0) scale(${to.scale})`] }, options),
    intro.animate({ opacity: [1, 0] }, options),
    runner.animate({ transform: [`translate3d(${from.x}px, ${from.y}px, 0) scale(1)`, `translate3d(${end.x}px, ${end.y}px, 0) scale(${end.scale})`] }, options),
  ];
}

function measure() {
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
  dock.name = { x: to.left - left, y: to.top - top, scale: size(brand) / size(name) };
  dock.from = { x: sprite.left, y: sprite.top };
  dock.runner = { x: seat.left, y: seat.bottom - height, scale: sprite.height > 0 ? height / sprite.height : 1 };
  runner.style.height = `${sprite.height}px`;
  tie();
  positionStrip();
  state = '';
}

let state = '';
let frame = '';

function render() {
  const y = Math.max(0, scrollY);
  const p = Math.min(1, y / dock.handoff);
  const docked = p >= 1;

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

  const next = docked ? 'docked' : p === 0 || reduced.matches ? 'landing' : 'between';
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
  coder.style.opacity = docked ? '1' : '0';
  nav.classList.toggle('is-solid', docked);
}

// ---------------------------------------------------------------- places on the page

/** Where the page has to be scrolled to for this element to sit under the menu. */
function place(target: HTMLElement): number {
  if (target === landing) return 0;
  return Math.max(0, target.getBoundingClientRect().top + scrollY - (parseFloat(getComputedStyle(target).scrollMarginTop) || 0));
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
  render();
  if (back) noteSpot(lastY);
}

function refresh() {
  measure();
  measureStops();
  lastY = scrollY;
  render();
  noteSpot(lastY);
}

addEventListener('scroll', onScroll, { passive: true });
addEventListener('resize', onShape);
reduced.addEventListener('change', refresh);
// Text that wraps differently, or the strip beside a phone's camera, moves what is below without any resize event.
let seen = false;
new ResizeObserver(() => {
  if (!seen) seen = true;
  else if (printing) return;
  else if (sameShape()) refresh();
  else onShape();
}).observe(main);

// ---------------------------------------------------------------- links that jump

function go(target: HTMLElement, smooth = true) {
  jumpTo(place(target), smooth);
}

document.addEventListener('click', (event) => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const href = (event.target as Element | null)?.closest<HTMLAnchorElement>('a[href^="#"]')?.getAttribute('href');
  const target = href && href !== '#' ? document.getElementById(decodeURIComponent(href.slice(1))) : null;
  if (!href || !target) return;
  event.preventDefault();
  // The address first, then the move: Back then returns to the line that was being read.
  if (location.hash !== href) {
    history.replaceState({ seen: true, y: scrollY }, '');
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
  const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
  if (!target) return;
  const { seen, y } = history.state ?? {};
  if (!seen) {
    markSeen();
    go(target);
  } else if (y !== undefined && Math.abs(scrollY - place(target)) < 2) jumpTo(y);
});

// With the Tab key: whatever another project covers comes to the front, and nothing stays hidden behind the menu.
document.addEventListener('keyup', (event) => {
  if (event.key !== 'Tab') return;
  const control = document.activeElement?.closest<HTMLElement>('main :is(a, button, input, textarea, summary)');
  if (!control) return;
  const part = control.closest<HTMLElement>('.wk-open, .wk-bar');
  if (part && getComputedStyle(part).position === 'sticky') {
    const { left, top, width: w, height: h } = control.getBoundingClientRect();
    if (!control.contains(document.elementFromPoint(left + w / 2, top + h / 2))) go(document.getElementById(part.dataset.at ?? 'work')!, false);
    return;
  }
  const { top, height: h } = control.getBoundingClientRect();
  const clear = nav.offsetHeight + 12;
  if (top < clear - 1 && h < innerHeight - clear) scrollBy({ top: top - clear, behavior: 'instant' });
});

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

// ---------------------------------------------------------------- the desktop's little film

const film = document.querySelector<HTMLElement>('#dominikos .tr');
if (film) {
  let trailer: { play(): void; pause(): void } | undefined;
  let wanted = false;
  let paused = false;
  let near = false;
  const toggle = film.querySelector<HTMLButtonElement>('.tr-toggle')!;
  const sync = () => {
    if (wanted && !paused && !document.hidden && !reduced.matches) trailer?.play();
    else trailer?.pause();
    toggle.textContent = paused ? 'Play preview' : 'Pause preview';
  };
  toggle.addEventListener('click', () => {
    paused = !paused;
    sync();
  });
  document.addEventListener('visibilitychange', sync);
  reduced.addEventListener('change', sync);
  new IntersectionObserver(([entry]) => {
    wanted = entry.isIntersecting;
    sync();
  }, { threshold: 0.25 }).observe(film);
  // Its animation code is the heaviest part of the page, so it only loads on the way down to it.
  new IntersectionObserver(async ([entry], observer) => {
    if (!entry.isIntersecting || near) return;
    near = true;
    observer.disconnect();
    trailer = (await import('./trailer')).createTrailer(film);
    sync();
  }, { rootMargin: '1200px 0px' }).observe(film);
}

// The button on the Marketing Automation strip opens the same page as the big one in the section below it.
// It steps aside while that one is on the screen, so there is only one of them at a time.
const stripLink = document.querySelector<HTMLElement>('.wk-bar--ma .wk-go');
const sheetLink = document.querySelector<HTMLElement>('.wk-open--ma .wk-cta');
if (stripLink && sheetLink) {
  new IntersectionObserver((entries) => {
    stripLink.classList.toggle('is-twin', entries[entries.length - 1].intersectionRatio >= .75);
  }, { rootMargin: '-12% 0px 0px', threshold: .75 }).observe(sheetLink);
}

// ---------------------------------------------------------------- start

nav.style.transition = 'none';
measure();
measureStops();
const entry = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
if (location.hash && entry?.type !== 'reload' && entry?.type !== 'back_forward') {
  const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
  // On a slow connection the visitor may have scrolled on by now: leave them where they are.
  if (target && !window.v2Early?.moved) go(target, false);
}
markSeen();
root.classList.remove('v2-pre-docked');
lastY = scrollY;
render();
noteSpot(lastY);
requestAnimationFrame(() => nav.style.removeProperty('transition'));
document.fonts.ready.then(refresh);
addEventListener('pageshow', (event) => {
  // Back from another page: the device may have been turned meanwhile.
  if (event.persisted) sameShape() ? refresh() : onShape();
  else if (scrollY !== lastY) refresh();
});
