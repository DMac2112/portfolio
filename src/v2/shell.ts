
declare global {
  interface Window {
    /** Set by the small script in V2Layout.astro, before this one arrives. */
    v2Early?: { contact?: boolean; moved?: boolean };
  }
}
export const bootColors = ['#1740C9', '#9CC8F4', '#0E1A44', '#F2F5F9'];

export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

export function sizeCanvas(canvas: HTMLCanvasElement) {
  const rect = canvas.getBoundingClientRect();
  const dpr = devicePixelRatio || 1;
  canvas.width = Math.round(rect.width * dpr);
  canvas.height = Math.round(rect.height * dpr);
  canvas.getContext('2d')!.setTransform(dpr, 0, 0, dpr, 0, 0);
}

export function shuffle<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

const nav = document.querySelector<HTMLElement>('.v2-nav');
const coder = nav?.querySelector<HTMLElement>('.v2-coder');

/**
 * Turning a phone and turning it back returns to the same line. Browsers alone lose it near the
 * page end, where the turned page is too short to reach the spot.
 */
function keepPlaceOnTurn() {
  if (!matchMedia('(pointer: coarse)').matches) return;
  const root = document.documentElement;
  let width = root.clientWidth;
  let y = scrollY;
  let turnedAt = 0;
  /** The spot before the first turn, and where the page came to rest after the last one. */
  let left: { width: number; y: number; rest: number } | undefined;
  addEventListener('scroll', () => {
    if (root.clientWidth !== width) return;
    y = scrollY;
    // Just after a turn it is the browser that scrolls, not the visitor.
    if (left && performance.now() - turnedAt < 500) left.rest = y;
  }, { passive: true });
  addEventListener('resize', () => {
    if (root.clientWidth === width) return;
    if (!left || Math.abs(y - left.rest) > 2) left = { width, y, rest: y };
    width = root.clientWidth;
    turnedAt = performance.now();
    if (left.width === width) scrollTo({ top: left.y, behavior: 'instant' });
    y = left.rest = scrollY;
  });
}

/** On a computer: zooming the page or resizing the window keeps the line being read where it is on the screen. */
function keepLineOnZoom() {
  if (!matchMedia('(pointer: fine)').matches) return;
  const root = document.documentElement;
  let width = root.clientWidth;
  let line: Element | undefined;
  /** How far into that text or picture (0 top, 1 bottom), where on the screen that point is, and where the page came to rest after the last change. */
  let into = 0;
  let at = 0;
  let rest = -9;
  let timer = 0;
  const note = () => {
    timer = 0;
    line = undefined;
    if (scrollY < 2 || root.clientWidth !== width) return;
    let best = Infinity;
    // The text beside a long screenshot is pinned to the screen, so there the screenshot tells the place.
    for (const el of document.querySelectorAll('main :is(h1, h2, h3, p, li, dt, dd, .cs-shot):not(.cs-sticky *, .cs--full .cs-body *)')) {
      const { top, height } = el.getBoundingClientRect();
      if (!height) continue;
      const part = Math.min(1, Math.max(0, (innerHeight * 0.3 - top) / height));
      const spot = (top + part * height) / innerHeight;
      const off = Math.abs(spot - 0.3);
      if (off < best) [best, line, into, at] = [off, el, part, spot];
    }
  };
  addEventListener('scroll', () => {
    if (root.clientWidth !== width || Math.abs(scrollY - rest) <= 2) return;
    rest = -9;
    clearTimeout(timer);
    timer = window.setTimeout(note, 120);
  }, { passive: true });
  addEventListener('resize', () => {
    if (root.clientWidth === width) return;
    width = root.clientWidth;
    // Still scrolling: no line has been noted for this place yet.
    if (timer || !line) return;
    const { top, height } = line.getBoundingClientRect();
    scrollBy({ top: top + into * height - at * innerHeight, behavior: 'instant' });
    rest = scrollY;
  });
  note();
}

if (nav && !document.querySelector('#top')) {
  keepPlaceOnTurn();
  keepLineOnZoom();
  nav.classList.add('is-solid');
  if (coder) coder.style.opacity = '1';
}

const dialog = document.querySelector<HTMLDialogElement>('.cw');
if (dialog) {
  // Apps that open links in their own browser shrink the page for the keyboard. Held sideways, that moves the page behind this window.
  const keepSpot = () => {
    const spot = { y: scrollY, width: innerWidth, height: innerHeight };
    let resized = false;
    const back = () => {
      if (innerWidth === spot.width && innerHeight === spot.height) scrollTo({ top: spot.y, behavior: 'instant' });
    };
    const onResize = () => {
      resized = true;
      // The keyboard can finish closing after the window has gone.
      if (!dialog.open) requestAnimationFrame(back);
    };
    addEventListener('resize', onResize);
    dialog.addEventListener('close', () => {
      if (resized) back();
      setTimeout(() => removeEventListener('resize', onResize), 600);
    }, { once: true });
  };
  // One step of history while the window is open, so that Back closes it and leaves the page where it is.
  let pushed = false;
  let leaving = false;
  let restoration = history.scrollRestoration;
  const step = () => {
    restoration = history.scrollRestoration;
    // The page does not move under the window, so the browser must not move it on the way back.
    history.scrollRestoration = 'manual';
    history.pushState({ ...history.state, contact: true }, '');
    pushed = true;
  };
  addEventListener('popstate', () => {
    if (!pushed && !leaving) return;
    const closedHere = leaving;
    pushed = leaving = false;
    // A moment later: some browsers only move the page after this event.
    const previous = restoration;
    setTimeout(() => { if (!pushed) history.scrollRestoration = previous; });
    if (!dialog.open) return;
    if (closedHere) step(); // opened again before the step back had happened
    else dialog.close();
  });
  dialog.addEventListener('close', () => {
    if (!pushed || dialog.open) return;
    pushed = false;
    leaving = true;
    history.back();
  });
  // A link in the window leads away: coming back to this step, the browser may restore the place again.
  addEventListener('pagehide', () => { if (pushed) history.scrollRestoration = 'auto'; });
  const openContact = () => {
    if (dialog.open) return;
    if (matchMedia('(pointer: coarse)').matches) keepSpot();
    dialog.showModal();
    if (!leaving) step();
    if (!reducedMotion.matches) {
      dialog.animate(
        [
          { transform: 'scale(.96)', opacity: 0 },
          { transform: 'scale(1)', opacity: 1 },
        ],
        { duration: 160, easing: 'ease-out' }
      );
    }
  };
  document.querySelectorAll<HTMLElement>('[data-contact-open]').forEach((button) => button.addEventListener('click', openContact));
  // Pressed before this script had loaded.
  if (window.v2Early?.contact) openContact();
  dialog.querySelector<HTMLButtonElement>('.cw-close')?.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.querySelector<HTMLButtonElement>('.cw-copy')?.addEventListener('click', async (event) => {
    const button = event.currentTarget as HTMLButtonElement;
    try {
      await navigator.clipboard.writeText('contact@dominikmachowiak.com');
      button.textContent = 'Copied';
    } catch {
      // Not allowed here (some apps open links in a browser of their own): select the address instead.
      const address = dialog.querySelector('.cw-address');
      if (address) getSelection()?.selectAllChildren(address);
      button.textContent = 'Selected, now copy it';
    }
    setTimeout(() => { button.textContent = 'Copy email'; }, 2000);
  });
  dialog.querySelector<HTMLFormElement>('form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    if (!form.reportValidity()) return;
    const fields = new FormData(form);
    const feedback = dialog.querySelector<HTMLElement>('.cw-feedback')!;
    const submit = form.querySelector<HTMLButtonElement>('[type="submit"]')!;
    feedback.textContent = 'Sending...';
    const limit = AbortSignal.timeout?.(20000);
    submit.disabled = true;
    try {
      const response = await fetch('https://formsubmit.co/ajax/contact@dominikmachowiak.com', {
        method: 'POST',
        signal: limit,
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          name: fields.get('name'), email: fields.get('email'), message: fields.get('message'),
          _subject: `Portfolio message from ${fields.get('name')}`, _template: 'table', _captcha: 'false',
          _honey: fields.get('_honey') ?? ''
        })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || String(data.success) !== 'true') throw new Error(data.message ?? 'Send failed');
      feedback.textContent = "Sent. I'll reply within a couple of days.";
      // Someone may have started the next message while this one was on its way.
      const now = new FormData(form);
      if (['name', 'email', 'message'].every((key) => now.get(key) === fields.get(key))) form.reset();
    } catch {
      feedback.textContent = limit?.aborted
        ? "No answer from the mail service, so I can't tell if that sent. Email me at contact@dominikmachowiak.com to be sure."
        : "That didn't send. Email me at contact@dominikmachowiak.com instead.";
    } finally {
      submit.disabled = false;
    }
  });
}

let booting = false;
let bootTimer = 0;

function boot(href: string) {
  if (booting) return;
  booting = true;
  if (reducedMotion.matches) { location.href = href; return; }
  // The clock opens the desktop, not the animation, so the button works whatever happens to the tiles.
  bootTimer = window.setTimeout(() => { location.href = href; }, 700);
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:100;pointer-events:none';
  canvas.dataset.bootMosaic = '';
  document.body.append(canvas);
  sizeCanvas(canvas);
  const tiles: { x: number; y: number; color: string }[] = [];
  for (let y = 0; y < innerHeight; y += 24) for (let x = 0; x < innerWidth; x += 24) {
    tiles.push({ x, y, color: bootColors[Math.floor(Math.random() * bootColors.length)] });
  }
  shuffle(tiles);
  const context = canvas.getContext('2d')!;
  let start: number | undefined;
  let drawn = 0;
  const tick = (now: number) => {
    // The first frame sets the start: Chrome on Windows gives it a time from before the click.
    start ??= now;
    const count = Math.min(tiles.length, Math.floor((now - start) / 700 * tiles.length));
    for (let i = drawn; i < count; i++) {
      const tile = tiles[i];
      context.fillStyle = tile.color;
      context.fillRect(tile.x, tile.y, 24, 24);
    }
    drawn = count;
    if (count < tiles.length) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// Whether the homepage was left at its list of work (or below it), for the way back from a project.
const workList = document.querySelector('#work');
if (workList) {
  addEventListener('pagehide', () => {
    try { sessionStorage.setItem('v2-work', workList.getBoundingClientRect().top < innerHeight / 2 ? '1' : ''); } catch { /* storage switched off */ }
  });
}

/** Someone who came from the list gets the browser's own "back", which returns to the exact spot. Everyone else follows the link to the project in the list. */
function cameFromWork() {
  // With a #section in the address, one step back may be this same page.
  if (history.length < 2 || !document.referrer || location.hash) return false;
  const from = new URL(document.referrer);
  if (from.origin !== location.origin || from.pathname !== '/') return false;
  try { return sessionStorage.getItem('v2-work') === '1'; } catch { return false; }
}

document.addEventListener('click', (event) => {
  const link = (event.target as Element).closest<HTMLAnchorElement>('a[data-boot], a[data-back]');
  if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if ('boot' in link.dataset) {
    event.preventDefault();
    boot(link.href);
  } else if (cameFromWork()) {
    event.preventDefault();
    history.back();
  }
});

addEventListener('pageshow', (event) => {
  if (!event.persisted) return;
  clearTimeout(bootTimer);
  document.querySelectorAll('canvas[data-boot-mosaic]').forEach((canvas) => canvas.remove());
  booting = false;
});
