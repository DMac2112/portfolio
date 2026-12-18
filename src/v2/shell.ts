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
const brand = nav?.querySelector<HTMLElement>('.v2-brand');
const coder = nav?.querySelector<HTMLElement>('.v2-coder');
const strip = nav?.querySelector<HTMLElement>('.sk-wrap');
const stripGroup = strip?.querySelector<HTMLElement>('.sk');

function syncReducedStrip() {
  if (!strip || !stripGroup) return;
  if (reducedMotion.matches) {
    strip.classList.add('v2-sr');
    stripGroup.tabIndex = -1;
  } else {
    strip.classList.remove('v2-sr');
    stripGroup.tabIndex = 0;
  }
}

export function positionStrip() {
  if (!nav || !brand || !coder || !strip) return;
  if (innerWidth < 900 || reducedMotion.matches) {
    strip.style.removeProperty('left');
    strip.style.removeProperty('width');
    return;
  }
  const left = brand.getBoundingClientRect().right;
  const gap = coder.getBoundingClientRect().left - left;
  strip.style.left = `${left + gap * .15}px`;
  strip.style.width = `${gap * .7}px`;
}

syncReducedStrip();
reducedMotion.addEventListener('change', () => {
  syncReducedStrip();
  positionStrip();
});

if (nav && !document.querySelector('#top')) {
  nav.classList.add('is-solid');
  if (coder) coder.style.opacity = '1';
  addEventListener('resize', positionStrip);
  document.fonts.ready.then(positionStrip);
  positionStrip();
}

const dialog = document.querySelector<HTMLDialogElement>('.cw');
if (dialog) {
  document.querySelectorAll<HTMLElement>('[data-contact-open]').forEach((button) => {
    button.addEventListener('click', () => {
      dialog.showModal();
      if (!reducedMotion.matches) {
        dialog.animate(
          [
            { transform: 'scale(.96)', opacity: 0 },
            { transform: 'scale(1)', opacity: 1 },
          ],
          { duration: 160, easing: 'ease-out' }
        );
      }
    });
  });
  dialog.querySelector<HTMLButtonElement>('.cw-close')?.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.querySelector<HTMLButtonElement>('.cw-copy')?.addEventListener('click', async (event) => {
    const button = event.currentTarget as HTMLButtonElement;
    await navigator.clipboard.writeText('dominikmachowiak101@gmail.com');
    button.textContent = 'Copied';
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
    submit.disabled = true;
    try {
      const response = await fetch('https://formsubmit.co/ajax/dominikmachowiak101@gmail.com', {
        method: 'POST',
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
      form.reset();
    } catch {
      feedback.textContent = "That didn't send. Email me at dominikmachowiak101@gmail.com instead.";
    } finally {
      submit.disabled = false;
    }
  });
}

let booting = false;

function boot(href: string) {
  if (booting) return;
  booting = true;
  if (reducedMotion.matches) { location.href = href; return; }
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
  const start = performance.now();
  let drawn = 0;
  const tick = (now: number) => {
    const count = Math.min(tiles.length, Math.floor((now - start) / 700 * tiles.length));
    for (let i = drawn; i < count; i++) {
      const tile = tiles[i];
      context.fillStyle = tile.color;
      context.fillRect(tile.x, tile.y, 24, 24);
    }
    drawn = count;
    if (count < tiles.length) requestAnimationFrame(tick);
    else location.href = href;
  };
  requestAnimationFrame(tick);
}

document.addEventListener('click', (event) => {
  const link = (event.target as Element).closest<HTMLAnchorElement>('a[data-boot]');
  if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  boot(link.href);
});

addEventListener('pageshow', (event) => {
  if (!event.persisted) return;
  document.querySelectorAll('canvas[data-boot-mosaic]').forEach((canvas) => canvas.remove());
  booting = false;
});
