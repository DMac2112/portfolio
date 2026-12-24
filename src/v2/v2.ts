import gsap from 'gsap';
import Lenis from 'lenis';
import { createTrailer } from './trailer';
import { positionStrip, sizeCanvas } from './shell';

type Slide = {
  id: string; year: string; title: string; role: string; summary: string; stack: string;
  image: string | null; media?: string; accent?: string; scroll?: string;
  quote: { text: string; name: string; company: string } | null;
  link: { label: string; href: string } | null;
};

type ScrollAnchor = {
  zone: string;
  ratio: number;
  slide: number;
  pinned?: boolean;
  /** Last place inside Work while it scrolled normally, so turning a tablet there and back returns to it. */
  flow?: number;
};

const clamp01 = (value: number) => (value < 0 ? 0 : value > 1 ? 1 : value);

const root = document.documentElement;
const reducedQuery = matchMedia('(prefers-reduced-motion: reduce)');
const desktopLayoutQuery = matchMedia('(min-width: 1000px)');
const stickyQuery = matchMedia('(min-width: 1000px) and (min-height: 620px) and (prefers-reduced-motion: no-preference)');
const lenisQuery = matchMedia('(min-width: 900px) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
const coarsePointerQuery = matchMedia('(pointer: coarse)');
const finePointerQuery = matchMedia('(pointer: fine)');

let lenis: Lenis | undefined;
let lenisAwake = false;
let lenisBusyAt = 0;

// Lenis only needs frames while it glides. Left running, it makes a PC redraw 60 times a second on a page nobody touches.
function tickLenis(time: number) {
  if (!lenis) return;
  const now = time * 1000;
  // Without this, the first frame after a sleep would count the whole pause and jump straight to the target.
  if (!lenisBusyAt) lenis.time = now - 16.7;
  lenis.raf(now);
  if (!lenisBusyAt || lenis.isScrolling === 'smooth') lenisBusyAt = now;
  // On the landing nothing else moves, so the browser itself would doze off and start the first scroll a frame or two late: wait longer there.
  else if (now - lenisBusyAt > (scrollY < innerHeight ? 20000 : 400)) sleepLenis();
}

/** Tells Lenis the new page height. On its own it would forget how far a running glide still has to go. */
function resizeLenis() {
  if (!lenis) return;
  const { isScrolling, targetScroll, animatedScroll } = lenis;
  lenis.resize();
  if (isScrolling === 'smooth') Object.assign(lenis, { targetScroll: Math.min(targetScroll, lenis.limit), animatedScroll });
}

function wakeLenis() {
  if (!lenis || lenisAwake) return;
  lenisAwake = true;
  lenisBusyAt = 0;
  gsap.ticker.add(tickLenis);
}

function sleepLenis() {
  lenisAwake = false;
  gsap.ticker.remove(tickLenis);
}

function syncTabState() {
  root.classList.toggle('is-tab-hidden', document.hidden);
}
syncTabState();
document.addEventListener('visibilitychange', syncTabState);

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

const workPin = document.querySelector<HTMLElement>('.ws-pin')!;
const work = workPin.querySelector<HTMLElement>('#work')!;
const wsContent = work.querySelector<HTMLElement>('.ws-content')!;
const wsTitle = work.querySelector<HTMLElement>('.ws-title')!;
const wsTitleLine = wsTitle.querySelector<HTMLElement>('.ws-title-line')!;
const fDetails = work.querySelector<HTMLElement>('.ws-details')!;
const rail = work.querySelector<HTMLElement>('.ws-rail')!;
const thumbs = [...work.querySelectorAll<HTMLButtonElement>('.ws-thumb')];
const track = work.querySelector<HTMLElement>('.ws-track')!;
const progressBar = work.querySelector<HTMLElement>('.ws-progress')!;
const frame = work.querySelector<HTMLElement>('.ws-frame')!;
const frameImage = work.querySelector<HTMLImageElement>('.ws-image')!;
const browserPreview = work.querySelector<HTMLElement>('.ws-browser')!;
const browserDomain = work.querySelector<HTMLElement>('.ws-domain')!;
const pageViewport = work.querySelector<HTMLElement>('.ws-page')!;
const bgImages = [...work.querySelectorAll<HTMLImageElement>('.ws-bg-image')];
const trail = work.querySelector<HTMLCanvasElement>('.ws-trail')!;
const live = work.querySelector<HTMLElement>('.ws-live')!;
const slides = JSON.parse(work.querySelector<HTMLScriptElement>('#v2-slides')!.textContent!) as Slide[];
const lowerSectionEls = ['experience', 'about', 'dominikos']
  .map((id) => document.getElementById(id))
  .filter((el): el is HTMLElement => !!el);

// Move the heading above section stacking contexts once; resize never moves DOM nodes again.
const nameSlot = document.createElement('div');
nameSlot.className = 'v2-name-slot';
name.before(nameSlot);
main.append(name);
Object.assign(name.style, {
  position: 'fixed',
  margin: '0',
  zIndex: '60',
  pointerEvents: 'none',
  transformOrigin: 'top left',
});
brand.style.color = 'transparent';

// On a phone held sideways the skills ticker sits inside the menu bar, so it takes no extra row.
const getNavOffset = () =>
  innerWidth < 900 && !(innerHeight <= 500 && innerWidth >= 640) && !reducedQuery.matches ? 92 : 56;

const dockGeom = {
  originLeft: 0,
  originTop: 0,
  brandLeft: 0,
  brandTop: 0,
  nameScale: 1,
  spriteX: 0,
  spriteY: 0,
  spriteHeight: 0,
  coderLeft: 0,
  coderTop: 0,
  runnerScale: 1,
  navOffset: 56,
  workTop: 1,
  handoff: 1,
};

const workGeom = {
  isSticky: false,
  isDesktop: false,
  stickyStart: 0,
  stickyDistance: 1,
  pinTop: 0,
  pinBottom: 0,
  frameWidth: 0,
  frameHeight: 0,
  pageViewportWidth: 0,
  pageViewportHeight: 0,
  desktopTrackY: [] as number[],
  mobileTrackWidth: 1,
  mobileThumbLeft: [] as number[],
  mobileThumbWidth: [] as number[],
  lowerSections: [] as { id: string; top: number; height: number }[],
};

let railScrollLeft = 0;
let index = 0;
let autoplayFraction = 1;
let workScrollProgress = 0;
let clickTarget: number | null = null;
let passThroughWork = false;
let cancelProgrammaticGuard: (() => void) | undefined;

const scrollAnchor: ScrollAnchor = { zone: 'top', ratio: 0, slide: 0 };

function measureDock() {
  name.style.transform = 'none';
  const slotWidth = nameSlot.getBoundingClientRect().width;
  name.style.width = `${slotWidth}px`;
  const nameHeight = name.offsetHeight;
  nameSlot.style.height = `${nameHeight}px`;

  const y = scrollY;
  const slotRect = nameSlot.getBoundingClientRect();
  const originLeft = slotRect.left;
  const originTop = slotRect.top + y;
  name.style.left = `${originLeft}px`;
  name.style.top = `${originTop}px`;

  const spriteRect = avatar.getBoundingClientRect();
  const brandRect = brand.getBoundingClientRect();
  const coderRect = coder.getBoundingClientRect();
  const brandFont = parseFloat(getComputedStyle(brand).fontSize);
  const nameFont = parseFloat(getComputedStyle(name).fontSize);
  const offset = getNavOffset();
  const wTop = workPin.getBoundingClientRect().top + y;
  const targetRunnerHeight = (coderRect.height * 24) / 18;

  dockGeom.originLeft = originLeft;
  dockGeom.originTop = originTop;
  dockGeom.brandLeft = brandRect.left;
  dockGeom.brandTop = brandRect.top;
  dockGeom.nameScale = nameFont > 0 ? brandFont / nameFont : 1;
  dockGeom.spriteX = spriteRect.left;
  dockGeom.spriteY = spriteRect.top;
  dockGeom.spriteHeight = spriteRect.height;
  dockGeom.coderLeft = coderRect.left;
  dockGeom.coderTop = coderRect.bottom - targetRunnerHeight;
  dockGeom.runnerScale = spriteRect.height > 0 ? targetRunnerHeight / spriteRect.height : 1;
  dockGeom.navOffset = offset;
  dockGeom.workTop = wTop;
  dockGeom.handoff = Math.max(1, wTop - offset);
  runner.style.height = `${spriteRect.height}px`;
}

function measureWork() {
  const y = scrollY;
  // Asked fresh: while the device turns, Safari's stored query objects still answer for the old shape.
  const isDesktop = matchMedia(desktopLayoutQuery.media).matches;
  const isSticky = matchMedia(stickyQuery.media).matches && slides.length > 1;
  const pinRect = workPin.getBoundingClientRect();
  const pinTop = pinRect.top + y;
  const pinHeight = pinRect.height;
  const sectionHeight = work.offsetHeight;

  workGeom.isDesktop = isDesktop;
  workGeom.isSticky = isSticky;
  workGeom.pinTop = pinTop;
  workGeom.pinBottom = pinTop + pinHeight;
  workGeom.stickyStart = pinTop - 56;
  workGeom.stickyDistance = Math.max(1, pinHeight - sectionHeight);
  workGeom.frameWidth = frame.clientWidth;
  workGeom.frameHeight = frame.clientHeight;
  workGeom.pageViewportWidth = workGeom.frameWidth;
  workGeom.pageViewportHeight = Math.max(0, workGeom.frameHeight - 28);

  if (isDesktop) {
    const thumb0 = thumbs[0];
    const thumbH = thumb0.offsetHeight;
    const rowGap = parseFloat(getComputedStyle(wsContent).rowGap) || 8;
    const firstRowBottom = thumb0.offsetTop + thumbH - 2;
    const rowStep = thumbH + rowGap;
    workGeom.desktopTrackY = slides.map((_, i) => firstRowBottom + i * rowStep);
    track.style.left = `${thumb0.offsetLeft}px`;
    track.style.top = '0px';
    track.style.width = `${thumb0.offsetWidth}px`;
  } else {
    track.style.left = '';
    track.style.top = '';
    track.style.width = '';
    track.style.transform = '';
    const railOffset = rail.offsetLeft;
    workGeom.mobileTrackWidth = Math.max(1, track.offsetWidth);
    workGeom.mobileThumbLeft = thumbs.map((t) => t.offsetLeft - railOffset);
    workGeom.mobileThumbWidth = thumbs.map((t) => t.offsetWidth);
    railScrollLeft = rail.scrollLeft;
  }

  workGeom.lowerSections = lowerSectionEls.map((el) => {
    const rect = el.getBoundingClientRect();
    return { id: el.id, top: rect.top + y, height: Math.max(1, rect.height) };
  });
}

function measureAll() {
  measureDock();
  measureWork();
  positionStrip();
}

/** The jump in progress. Its target is a function, because the target moves when the window changes size on the way. */
let jump: { to: () => number; onDone?: () => void } | undefined;

const setScroll = (y: number) => {
  jump = undefined;
  const targetY = Math.max(0, y);
  if (lenis) lenis.scrollTo(targetY, { immediate: true, force: true });
  else window.scrollTo({ top: targetY, behavior: 'instant' });
};

/** Marks the scroll about to start as ours, until it arrives or the visitor scrolls. */
function beginProgrammaticScroll(target: number | null, passThrough: boolean) {
  // Cancelling clears both flags, so it has to come before setting them.
  cancelProgrammaticGuard?.();
  clickTarget = target;
  passThroughWork = passThrough;
  const clear = () => {
    clickTarget = null;
    passThroughWork = false;
    removeEventListener('wheel', clear);
    removeEventListener('touchstart', clear);
    cancelProgrammaticGuard = undefined;
  };
  addEventListener('wheel', clear, { passive: true, once: true });
  addEventListener('touchstart', clear, { passive: true, once: true });
  cancelProgrammaticGuard = clear;
}

let cancelArrival: (() => void) | undefined;

// Native smooth scrolling has no "finished" callback everywhere, so watch for the target, with a time limit as backstop.
function whenArrived(targetY: number, onDone: () => void) {
  const finish = () => {
    cancelArrival?.();
    onDone();
  };
  const check = () => {
    if (Math.abs(scrollY - targetY) < 2) finish();
  };
  const timer = setTimeout(finish, 1600);
  cancelArrival = () => {
    clearTimeout(timer);
    removeEventListener('scroll', check);
    cancelArrival = undefined;
  };
  addEventListener('scroll', check, { passive: true });
  check();
}

function scrollToY(to: () => number, immediate = false, onDone?: () => void) {
  cancelArrival?.();
  const targetY = Math.max(0, to());
  if (immediate || reducedQuery.matches) {
    setScroll(targetY);
    onDone?.();
    return;
  }
  const started = { to, onDone };
  jump = started;
  const finish = () => {
    if (jump === started) jump = undefined;
    onDone?.();
  };
  if (lenis) {
    wakeLenis();
    lenis.scrollTo(targetY, { onComplete: finish });
  } else {
    window.scrollTo({ top: targetY, behavior: 'smooth' });
    whenArrived(targetY, finish);
  }
}

// Pre-decode project images and full-page scroll captures so swaps never paint an empty frame.
const decodedMedia = new Map<string, HTMLImageElement>();
const pendingMedia = new Map<string, Promise<HTMLImageElement>>();
let mediaWarmed = false;
let backgroundsWarmed = false;

function decodeMedia(src: string, width?: number, height?: number, alt = ''): Promise<HTMLImageElement> {
  const ready = decodedMedia.get(src);
  if (ready) return Promise.resolve(ready);
  const existing = pendingMedia.get(src);
  if (existing) return existing;
  const img = new Image();
  img.decoding = 'async';
  if (width) img.width = width;
  if (height) img.height = height;
  if (alt) img.alt = alt;
  img.src = src;
  const promise = img
    .decode()
    .catch(() => {})
    .then(() => {
      decodedMedia.set(src, img);
      pendingMedia.delete(src);
      return img;
    });
  pendingMedia.set(src, promise);
  return promise;
}

// Phones show the capture about 360 px wide, so the 960 px file is enough there.
const captureSrc = (slide: Slide) =>
  desktopLayoutQuery.matches ? slide.scroll! : slide.scroll!.replace('-1280.', '-960.');

// The page background is the project picture under a 26 px blur, so a 160 px wide copy looks the same.
const backgroundSrc = (image: string) => image.replace(/\.webp$/, '-bg.webp');

function warmSlide(slide: Slide) {
  if (slide.image) void decodeMedia(backgroundSrc(slide.image));
  // On phones the full picture would only compete with the capture that replaces it.
  if (slide.image && (desktopLayoutQuery.matches || !slide.scroll) && slide.media !== 'os-trailer') void decodeMedia(slide.image);
  if (slide.scroll) {
    void decodeMedia(
      captureSrc(slide),
      1280,
      slide.id === 'welcom-inn' ? 4544 : 4264,
      `Full-page capture of the ${slide.title} site`
    );
  }
}

// Only the scroll-driven desktop slider needs every project ready in advance; phones load the one they tap.
function warmAllSlides() {
  if (!backgroundsWarmed) {
    backgroundsWarmed = true;
    for (const slide of slides) if (slide.image) void decodeMedia(backgroundSrc(slide.image));
  }
  if (mediaWarmed || !desktopLayoutQuery.matches) return;
  mediaWarmed = true;
  slides.forEach(warmSlide);
}

let pageAnimation: Animation | undefined;
let currentCapture: HTMLImageElement | undefined;
let frameHovered = false;
let frameVisible = false;

function syncPagePlayback() {
  if (!pageAnimation) return;
  if (frameHovered || !frameVisible || document.hidden || reducedQuery.matches) pageAnimation.pause();
  else pageAnimation.play();
}

function animatePage() {
  pageAnimation?.cancel();
  pageAnimation = undefined;
  if (!currentCapture?.complete || !currentCapture.naturalWidth || reducedQuery.matches) return;
  const renderedHeight = workGeom.pageViewportWidth * (currentCapture.naturalHeight / currentCapture.naturalWidth);
  const distance = Math.max(0, renderedHeight - workGeom.pageViewportHeight);
  if (!distance) return;
  pageAnimation = currentCapture.animate(
    [{ transform: 'translateY(0)' }, { transform: `translateY(-${distance}px)` }],
    { duration: 40000, iterations: Infinity, direction: 'alternate', easing: 'cubic-bezier(.15,0,.85,1)' }
  );
  syncPagePlayback();
}

frame.addEventListener('pointerenter', () => { frameHovered = true; syncPagePlayback(); });
frame.addEventListener('pointerleave', () => { frameHovered = false; syncPagePlayback(); });
document.addEventListener('visibilitychange', syncPagePlayback);
reducedQuery.addEventListener('change', animatePage);

let lastTrackY = -1;
let lastProgressScale = -1;
let lastProgressX = -1;

function renderProgress(fraction: number) {
  const clamped = clamp01(fraction);
  if (workGeom.isDesktop) {
    const y = workGeom.desktopTrackY[index] ?? 0;
    if (lastTrackY !== y) {
      track.style.transform = `translate3d(0, ${y}px, 0)`;
      lastTrackY = y;
    }
    if (lastProgressScale !== clamped || lastProgressX !== 0) {
      progressBar.style.transform = `scaleX(${clamped})`;
      lastProgressScale = clamped;
      lastProgressX = 0;
    }
    return;
  }
  const left = (workGeom.mobileThumbLeft[index] ?? 0) - railScrollLeft;
  const width = workGeom.mobileThumbWidth[index] ?? 0;
  const scale = (width * clamped) / workGeom.mobileTrackWidth;
  if (lastProgressX !== left || lastProgressScale !== scale) {
    progressBar.style.transform = `translate3d(${left}px, 0, 0) scaleX(${scale})`;
    lastProgressX = left;
    lastProgressScale = scale;
  }
}

let railScrollTimer = 0;
rail.addEventListener('scroll', () => {
  if (workGeom.isDesktop) return;
  railScrollLeft = rail.scrollLeft;
  rail.classList.add('is-scrolling');
  clearTimeout(railScrollTimer);
  railScrollTimer = window.setTimeout(() => rail.classList.remove('is-scrolling'), 120);
  renderProgress(autoplayFraction);
}, { passive: true });

const trailerRoot = work.querySelector<HTMLElement>('.tr')!;
const trailer = createTrailer(trailerRoot);
let userPaused = false;
const trailerToggle = trailerRoot.querySelector<HTMLButtonElement>('.tr-toggle')!;

function syncTrailer() {
  const playing = !reducedQuery.matches && !userPaused && frameVisible && !document.hidden && slides[index].media === 'os-trailer';
  if (playing) trailer.play();
  else trailer.pause();
  trailerToggle.textContent = userPaused ? 'Play preview' : 'Pause preview';
  trailerToggle.setAttribute('aria-label', trailerToggle.textContent);
}

trailerToggle.addEventListener('click', () => {
  userPaused = !userPaused;
  syncTrailer();
  // Pausing the preview also stops the projects from changing by themselves.
  syncAutoplay();
});
document.addEventListener('visibilitychange', syncTrailer);

new IntersectionObserver(([entry]) => {
  frameVisible = entry.isIntersecting;
  if (frameVisible) warmAllSlides();
  syncTrailer();
  syncPagePlayback();
}, { threshold: 0.05 }).observe(frame);

let swapToken = 0;
let bgIndex = 0;
let activeImage: HTMLImageElement | null = null;
let revealTl: gsap.core.Timeline | undefined;

function setText(selector: string, value: string) {
  work.querySelector<HTMLElement>(selector)!.textContent = value;
}

function show(selector: string, visible: boolean) {
  work.querySelector<HTMLElement>(selector)!.hidden = !visible;
}

function rollTitle(title: string) {
  wsTitle.setAttribute('aria-label', title);
  wsTitleLine.replaceChildren(
    ...[...title].map((letter) => {
      const span = document.createElement('span');
      span.className = 'ws-char';
      span.setAttribute('aria-hidden', 'true');
      span.textContent = letter === ' ' ? '\u00a0' : letter;
      return span;
    })
  );
  gsap.fromTo(
    wsTitleLine.querySelectorAll('.ws-char'),
    { yPercent: 105 },
    { yPercent: 0, duration: 0.4, stagger: 0.014, ease: 'power3.out' }
  );
}

function applyFrameMedia(slide: Slide, token: number) {
  const hasTrailer = slide.media === 'os-trailer';
  pageAnimation?.cancel();
  pageAnimation = undefined;
  currentCapture = undefined;

  if (hasTrailer) {
    trailerRoot.hidden = false;
    browserPreview.hidden = true;
    frameImage.hidden = true;
    pageViewport.replaceChildren();
    return;
  }

  if (slide.scroll) {
    browserDomain.textContent = slide.link ? new URL(slide.link.href, location.href).hostname : '';
    const height = slide.id === 'welcom-inn' ? 4544 : 4264;
    const alt = `Full-page capture of the ${slide.title} site`;
    const commitCapture = (capture: HTMLImageElement) => {
      if (token !== swapToken) return;
      currentCapture = capture;
      pageViewport.replaceChildren(capture);
      browserPreview.hidden = false;
      trailerRoot.hidden = true;
      frameImage.hidden = true;
      animatePage();
    };
    const captureFile = captureSrc(slide);
    const readyCapture = decodedMedia.get(captureFile);
    if (readyCapture) {
      commitCapture(readyCapture);
    } else {
      if (slide.image && decodedMedia.has(slide.image)) {
        frameImage.src = slide.image;
        frameImage.alt = `${slide.title} project preview`;
        frameImage.hidden = false;
        trailerRoot.hidden = true;
        browserPreview.hidden = true;
      }
      void decodeMedia(captureFile, 1280, height, alt).then(commitCapture);
    }
    return;
  }

  pageViewport.replaceChildren();
  browserPreview.hidden = true;
  trailerRoot.hidden = true;

  if (!slide.image) {
    frameImage.hidden = true;
    return;
  }

  const src = slide.image;
  const commitImage = () => {
    if (token !== swapToken) return;
    frameImage.src = src;
    frameImage.alt = `${slide.title} project preview`;
    frameImage.hidden = false;
  };
  if (decodedMedia.has(src)) commitImage();
  else void decodeMedia(src).then(commitImage);
}

function applyBackgroundMedia(slide: Slide, token: number, animate: boolean) {
  gsap.killTweensOf(bgImages);
  const incoming = bgImages[1 - bgIndex];
  const outgoing = bgImages[bgIndex];
  bgIndex = 1 - bgIndex;

  if (!slide.image) {
    incoming.hidden = true;
    if (!animate || reducedQuery.matches) {
      gsap.set(outgoing, { opacity: 0 });
      outgoing.hidden = true;
    } else {
      gsap.to(outgoing, { opacity: 0, duration: 0.4, ease: 'power3.out', onComplete: () => { outgoing.hidden = true; } });
    }
    return;
  }

  const src = backgroundSrc(slide.image);
  const commitBg = () => {
    if (token !== swapToken) return;
    incoming.src = src;
    incoming.hidden = false;
    if (!animate || reducedQuery.matches) {
      gsap.set(incoming, { opacity: 1 });
      gsap.set(outgoing, { opacity: 0 });
      outgoing.hidden = true;
    } else {
      gsap.fromTo(incoming, { opacity: 0 }, { opacity: 1, duration: 0.4, ease: 'power3.out' });
      gsap.to(outgoing, { opacity: 0, duration: 0.4, ease: 'power3.out', onComplete: () => { outgoing.hidden = true; } });
    }
  };
  if (decodedMedia.has(src)) commitBg();
  else void decodeMedia(src).then(commitBg);
}

function swapContent(slide: Slide, next: number, token: number, animate: boolean, announce: boolean) {
  setText('.ws-count', `${next + 1} of ${slides.length}`);
  if (!animate || reducedQuery.matches || workGeom.isDesktop) {
    wsTitleLine.textContent = slide.title;
    wsTitle.setAttribute('aria-label', slide.title);
  } else {
    rollTitle(slide.title);
  }
  setText('.ws-role', slide.role);
  setText('.ws-summary', slide.summary);
  setText('.ws-stack', `Built with ${slide.stack}`);

  applyFrameMedia(slide, token);
  applyBackgroundMedia(slide, token, animate);

  show('.ws-ask', !!slide.quote);
  show('.ws-quote', !!slide.quote);
  setText('.ws-quote p', slide.quote ? `“${slide.quote.text}”` : '');
  setText('.ws-quote cite', slide.quote ? `${slide.quote.name}, ${slide.quote.company}` : '');

  const link = work.querySelector<HTMLAnchorElement>('.ws-link:not([data-case])')!;
  link.dataset.project = slide.id;
  link.hidden = !slide.link;
  if (slide.link) {
    link.href = slide.link.href;
    link.textContent = slide.link.label;
    link.classList.remove('v2-start');
    link.classList.add('v2-button');
    if (slide.link.href.startsWith('/os/')) link.dataset.boot = '';
    else delete link.dataset.boot;
  }

  const caseLink = work.querySelector<HTMLAnchorElement>('.ws-link[data-case]');
  if (caseLink) caseLink.href = `/work/${slide.id}/`;

  if (activeImage) activeImage.src = slide.image ?? '';

  thumbs.forEach((thumb, i) => {
    if (i === next) thumb.setAttribute('aria-current', 'true');
    else thumb.removeAttribute('aria-current');
  });

  if (!workGeom.isDesktop) {
    const thumbLeft = workGeom.mobileThumbLeft[next] ?? 0;
    const thumbRight = thumbLeft + (workGeom.mobileThumbWidth[next] ?? 0);
    const railWidth = workGeom.mobileTrackWidth;
    if (thumbLeft < railScrollLeft) {
      rail.scrollTo({ left: thumbLeft, behavior: reducedQuery.matches || !animate ? 'instant' : 'smooth' });
    } else if (thumbRight > railScrollLeft + railWidth) {
      rail.scrollTo({ left: thumbRight - railWidth, behavior: reducedQuery.matches || !animate ? 'instant' : 'smooth' });
    }
  }

  // Scrolling and autoplay also change the project; announcing those would talk over whatever is being read.
  if (announce) live.textContent = `Slide ${next + 1} of ${slides.length}: ${slide.title}`;
}

const clearRevealProps = () => {
  gsap.set([frame, fDetails, ...thumbs], { clearProps: 'clipPath,transform,opacity' });
  gsap.set(track, { clearProps: 'opacity' });
};

function switchProject(next: number, animate = true, announce = false) {
  next = ((next % slides.length) + slides.length) % slides.length;
  if (next === index) return;
  const token = ++swapToken;
  index = next;

  if (desktopLayoutQuery.matches) {
    warmSlide(slides[(next + 1) % slides.length]);
    warmSlide(slides[(next - 1 + slides.length) % slides.length]);
  }

  // Where each project row is drawn right now, even half-way through a move.
  const slideRows = animate && workGeom.isDesktop && !reducedQuery.matches;
  const rowsBefore = slideRows ? thumbs.map((thumb) => thumb.getBoundingClientRect().top) : [];
  revealTl?.kill();
  revealTl = undefined;
  clearRevealProps();
  gsap.killTweensOf(wsTitleLine.querySelectorAll('.ws-char'));

  swapContent(slides[next], next, token, animate, announce);
  syncTrailer();

  if (animate && !reducedQuery.matches) {
    // An accordion drawn with transforms only: rows glide to their new places and the picture opens under its own title.
    const moves = slideRows ? thumbs.map((thumb, i) => rowsBefore[i] - thumb.getBoundingClientRect().top) : [];
    const lift = moves[next] ?? 0;
    const ease = 'power3.out';
    const duration = 0.42;
    revealTl = gsap
      .timeline({ onComplete: clearRevealProps, onInterrupt: clearRevealProps })
      .fromTo(frame, { clipPath: 'inset(0 0 100% 0)', y: lift }, { clipPath: 'inset(0 0 0% 0)', y: 0, duration, ease }, 0)
      .fromTo(fDetails, { opacity: 0, y: lift || 10 }, { opacity: 1, y: 0, duration, ease }, 0);
    moves.forEach((from, i) => {
      if (Math.abs(from) > 1) revealTl!.fromTo(thumbs[i], { y: from }, { y: 0, duration, ease }, 0);
    });
    if (slideRows) revealTl.fromTo(track, { opacity: 0 }, { opacity: 1, duration: 0.18, ease: 'none' }, 0.24);
  } else {
    clearRevealProps();
  }
}

// ~6% hysteresis band (+/-3% around each 1/n zone boundary) prevents boundary flicker while fast flicks jump straight to target.
function projectFromProgress(u: number, current: number, count: number): number {
  const raw = Math.min(count - 1, Math.max(0, Math.floor(u * count)));
  if (raw === current) return current;
  const h = Math.min(0.03, 0.18 / count);
  if (raw > current) {
    return u >= raw / count + h ? raw : Math.max(current, raw - 1);
  }
  return u <= (raw + 1) / count - h ? raw : Math.min(current, raw + 1);
}

function selectProject(next: number) {
  next = ((next % slides.length) + slides.length) % slides.length;
  warmAllSlides();
  if (workGeom.isSticky) {
    beginProgrammaticScroll(next, false);
    switchProject(next, true, true);
    const midpoint = (next + 0.5) / slides.length;
    const destination = () => workGeom.stickyStart + midpoint * workGeom.stickyDistance;
    renderProgress(clamp01(workScrollProgress * slides.length - index));
    scrollToY(destination, false, () => {
      if (clickTarget === next) clickTarget = null;
    });
    return;
  }
  switchProject(next, true, true);
  autoplayElapsed = 0;
  autoplayFraction = desktopLayoutQuery.matches && !reducedQuery.matches ? 0 : 1;
  renderProgress(autoplayFraction);
}

let dragged = false;
let railDown = false;
let downX = 0;
let startRailX = 0;
if (finePointerQuery.matches) {
  // Mouse only: a finger already scrolls the rail natively, and doing both makes it jitter.
  rail.addEventListener('pointerdown', (event) => {
    dragged = false;
    if (workGeom.isDesktop || event.pointerType !== 'mouse' || event.button !== 0) return;
    railDown = true;
    downX = event.clientX;
    startRailX = rail.scrollLeft;
  });
  rail.addEventListener('pointermove', (event) => {
    if (!railDown || !(event.buttons & 1)) return;
    const distance = event.clientX - downX;
    if (Math.abs(distance) > 5) dragged = true;
    if (dragged) rail.scrollLeft = startRailX - distance;
  });
  // The button may be released outside the rail, where no click follows; the delay lets a click inside it be blocked first.
  addEventListener('pointerup', () => {
    if (!railDown) return;
    railDown = false;
    setTimeout(() => { dragged = false; });
  });
  rail.addEventListener('click', (event) => {
    if (!dragged) return;
    event.preventDefault();
    event.stopPropagation();
    dragged = false;
  }, true);
}

thumbs.forEach((thumb, i) => {
  // Start loading as soon as a finger or cursor lands, before the click is confirmed.
  thumb.addEventListener('pointerdown', () => warmSlide(slides[i]), { passive: true });
  thumb.addEventListener('click', () => {
    if (!dragged) selectProject(i);
  });
});

work.addEventListener('keydown', (event) => {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  event.preventDefault();
  selectProject(index + (event.key === 'ArrowRight' ? 1 : -1));
});

// Autoplay runs only in non-sticky desktop mode while the visitor is not interacting with Work.
const autoplayDuration = 12000;
let autoplayElapsed = 0;
let autoplayLastTime = 0;
let autoplayRequest = 0;
let autoplayVisible = false;

function autoplayAllowed() {
  return (
    !workGeom.isSticky &&
    desktopLayoutQuery.matches &&
    !reducedQuery.matches &&
    !userPaused &&
    autoplayVisible &&
    !document.hidden &&
    !work.matches(':hover') &&
    !work.contains(document.activeElement)
  );
}

function autoplayTick(now: number) {
  autoplayRequest = 0;
  if (!autoplayAllowed()) return;
  autoplayElapsed += autoplayLastTime ? Math.min(now - autoplayLastTime, 100) : 0;
  autoplayLastTime = now;
  autoplayFraction = Math.min(1, autoplayElapsed / autoplayDuration);
  renderProgress(autoplayFraction);
  if (autoplayElapsed >= autoplayDuration) selectProject(index + 1);
  autoplayRequest = requestAnimationFrame(autoplayTick);
}

function syncAutoplay() {
  cancelAnimationFrame(autoplayRequest);
  autoplayRequest = 0;
  autoplayLastTime = 0;
  if (!workGeom.isSticky && (!desktopLayoutQuery.matches || reducedQuery.matches)) {
    autoplayFraction = 1;
    renderProgress(1);
  }
  if (autoplayAllowed()) autoplayRequest = requestAnimationFrame(autoplayTick);
}

work.addEventListener('pointerenter', syncAutoplay);
work.addEventListener('pointerleave', syncAutoplay);
work.addEventListener('focusin', syncAutoplay);
work.addEventListener('focusout', () => queueMicrotask(syncAutoplay));
document.addEventListener('visibilitychange', syncAutoplay);
reducedQuery.addEventListener('change', syncAutoplay);
desktopLayoutQuery.addEventListener('change', syncAutoplay);
new IntersectionObserver(([entry]) => {
  autoplayVisible = entry.isIntersecting;
  syncAutoplay();
}, { threshold: 0.5 }).observe(work);

let lastDockP = -1;
let lastDockReduced = false;
let lastDockY = -1;
let lastNavSolid: boolean | null = null;
let lastAvatarVisible: boolean | null = null;
let lastRunnerVisible: boolean | null = null;
let lastRunFrame = '';

function renderDock(y: number) {
  const clampedY = Math.max(0, y);
  if (clampedY > 0 && !mediaWarmed) warmAllSlides();
  const isReduced = reducedQuery.matches;
  const rawP = clamp01(clampedY / dockGeom.handoff);

  if (isReduced) {
    const docked = rawP >= 1;
    if (docked) {
      if (lastDockP === 1 && lastDockReduced && lastNavSolid === true) return;
      const dx = dockGeom.brandLeft - dockGeom.originLeft;
      const dy = dockGeom.brandTop - dockGeom.originTop;
      name.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${dockGeom.nameScale})`;
      name.style.color = 'var(--ink)';
    } else {
      if (lastDockP === 0 && lastDockReduced && lastDockY === clampedY && lastNavSolid === false) return;
      name.style.transform = `translate3d(0, ${-clampedY}px, 0)`;
      name.style.color = 'var(--white)';
    }
    intro.style.opacity = '1';
    if (lastAvatarVisible !== !docked) {
      avatar.style.visibility = docked ? 'hidden' : 'visible';
      name.classList.toggle('is-docking', docked);
      lastAvatarVisible = !docked;
    }
    if (lastRunnerVisible !== false) {
      runner.style.visibility = 'hidden';
      lastRunnerVisible = false;
    }
    if (lastNavSolid !== docked) {
      nav.classList.toggle('is-solid', docked);
      coder.style.opacity = docked ? '1' : '0';
      lastNavSolid = docked;
    }
    lastDockP = docked ? 1 : 0;
    lastDockReduced = true;
    lastDockY = clampedY;
    return;
  }

  const p = rawP;
  if (p === lastDockP && !lastDockReduced) return;

  const dx = (dockGeom.brandLeft - dockGeom.originLeft) * p;
  const dy = (dockGeom.brandTop - dockGeom.originTop) * p;
  const scale = 1 + (dockGeom.nameScale - 1) * p;
  name.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${scale})`;
  intro.style.opacity = String(1 - p);

  const atStart = p === 0;
  if (lastAvatarVisible !== atStart) {
    avatar.style.visibility = atStart ? 'visible' : 'hidden';
    name.classList.toggle('is-docking', !atStart);
    lastAvatarVisible = atStart;
  }

  const docked = p >= 1;
  if (lastNavSolid !== docked) {
    name.style.color = docked ? 'var(--ink)' : 'var(--white)';
    coder.style.opacity = docked ? '1' : '0';
    nav.classList.toggle('is-solid', docked);
    lastNavSolid = docked;
  }

  const inTransit = p > 0 && p < 1;
  if (lastRunnerVisible !== inTransit) {
    runner.style.visibility = inTransit ? 'visible' : 'hidden';
    lastRunnerVisible = inTransit;
  }
  if (inTransit) {
    const rx = dockGeom.spriteX + (dockGeom.coderLeft - dockGeom.spriteX) * p;
    const ry = dockGeom.spriteY + (dockGeom.coderTop - dockGeom.spriteY) * p;
    const rs = 1 + (dockGeom.runnerScale - 1) * p;
    runner.style.transform = `translate3d(${rx}px, ${ry}px, 0) scale(${rs})`;
    const frameName = `run-${(Math.floor(clampedY / 28) % 4) + 1}`;
    if (frameName !== lastRunFrame) {
      runnerSprite.dataset.frame = frameName;
      lastRunFrame = frameName;
    }
  }

  lastDockP = p;
  lastDockReduced = false;
  lastDockY = clampedY;
}

function updateWorkScroll(y: number, immediate = false) {
  if (!workGeom.isSticky) return;
  const u = clamp01((y - workGeom.stickyStart) / workGeom.stickyDistance);
  workScrollProgress = u;

  if (immediate) {
    const target = Math.min(slides.length - 1, Math.max(0, Math.floor(u * slides.length)));
    switchProject(target, false);
  } else if (clickTarget !== null) {
    const zone = Math.min(slides.length - 1, Math.max(0, Math.floor(u * slides.length)));
    if (zone === clickTarget && (clickTarget > 0 || u <= 0.02 || Math.abs(u - 0.5 / slides.length) < 0.1)) {
      clickTarget = null;
    }
  } else {
    const next = projectFromProgress(u, index, slides.length);
    if (next !== index) switchProject(next, !passThroughWork);
  }

  renderProgress(clamp01(u * slides.length - index));
}

function updateScrollAnchor(y: number) {
  const clampedY = Math.max(0, y);
  if (clampedY < dockGeom.handoff) {
    scrollAnchor.zone = 'top';
    scrollAnchor.ratio = clampedY / dockGeom.handoff;
    scrollAnchor.slide = index;
    scrollAnchor.flow = 0;
    return;
  }
  // Once pinned Work slides away, or the next section fills half the screen, the spot belongs to that section.
  const workEnd = workGeom.pinBottom - dockGeom.navOffset;
  const leavingWork = workGeom.isSticky
    ? clampedY > workGeom.stickyStart + workGeom.stickyDistance + 1
    : clampedY > Math.max(workGeom.pinTop, workEnd - innerHeight / 2);
  if (clampedY < workEnd && !leavingWork) {
    scrollAnchor.zone = 'work';
    scrollAnchor.pinned = workGeom.isSticky;
    scrollAnchor.ratio = workGeom.isSticky
      ? workScrollProgress
      : clamp01((clampedY - (workGeom.pinTop - dockGeom.navOffset)) / Math.max(1, workGeom.pinBottom - workGeom.pinTop));
    if (!workGeom.isSticky) scrollAnchor.flow = scrollAnchor.ratio;
    else if (scrollAnchor.slide !== index) scrollAnchor.flow = 0;
    scrollAnchor.slide = index;
    return;
  }
  let activeSection = workGeom.lowerSections[0];
  for (const sec of workGeom.lowerSections) {
    if (clampedY + dockGeom.navOffset >= sec.top - 2) activeSection = sec;
  }
  if (activeSection) {
    scrollAnchor.zone = activeSection.id;
    const offset = clampedY + dockGeom.navOffset - activeSection.top;
    scrollAnchor.ratio = offset / (offset < 0 ? innerHeight : activeSection.height);
    scrollAnchor.slide = index;
    scrollAnchor.flow = 0;
  }
}

let lastScrollY = -1;
// Layout width, not innerWidth: on iPhones innerWidth also changes with pinch zoom.
let lastViewportWidth = root.clientWidth;
let lastViewportHeight = root.clientHeight;
// Narrower than that on a phone held sideways, where the page stays clear of the camera.
let lastContentWidth = main.clientWidth;

function onScroll() {
  // Turning the device moves the page before the resize event; reading that with the old measurements loses the reader's place.
  if (coarsePointerQuery.matches && (root.clientWidth !== lastViewportWidth || main.clientWidth !== lastContentWidth)) return;
  const y = scrollY;
  if (y === lastScrollY) return;
  // On a computer Safari scrolls a page that became shorter before it reports the new window size: restore the place right away.
  if (root.clientWidth !== lastViewportWidth || root.clientHeight !== lastViewportHeight) {
    handleLayoutChange();
    return;
  }
  lastScrollY = y;
  renderDock(y);
  updateWorkScroll(y, false);
  updateScrollAnchor(y);
}

function syncScrollState(immediate = false) {
  lastScrollY = -1;
  lastDockP = -1;
  lastTrackY = -1;
  lastProgressScale = -1;
  lastProgressX = -1;
  const y = scrollY;
  lastScrollY = y;
  renderDock(y);
  if (workGeom.isSticky) updateWorkScroll(y, immediate);
  else renderProgress(autoplayFraction);
  updateScrollAnchor(y);
}

function syncLenis() {
  if (lenisQuery.matches) {
    if (!lenis) {
      lenis = new Lenis({
        lerp: 0.14,
        smoothWheel: true,
        syncTouch: false,
        prevent: (node) => node.tagName === 'DIALOG',
      });
      lenis.on('scroll', onScroll);
      gsap.ticker.lagSmoothing(0);
      wakeLenis();
    }
  } else if (lenis) {
    sleepLenis();
    lenis.destroy();
    lenis = undefined;
    // The window became too narrow for the glide halfway through a jump.
    if (jump) scrollToY(jump.to, true, jump.onDone);
  }
}

syncLenis();
lenisQuery.addEventListener('change', syncLenis);
addEventListener('wheel', wakeLenis, { passive: true });
addEventListener('wheel', () => (jump = undefined), { passive: true });
// A finger put down on a touch laptop holds the page still; Lenis only does that by itself with syncTouch.
addEventListener('touchstart', () => {
  if (lenis?.isScrolling === 'smooth') endGlide();
  else jump = undefined;
}, { passive: true });
// Lenis overrules everything else while it glides, so the scrollbar and the scroll keys have to end the glide first.
// Tab only scrolls when it lands on something outside the fixed menu; in Safari it often lands nowhere.
let tabbed = false;
const scrollKeys = new Set([' ', 'PageDown', 'PageUp', 'Home', 'End', 'ArrowDown', 'ArrowUp']);
function endGlide() {
  // Forget the jump even when nothing glides: a later resize would otherwise carry it on.
  jump = undefined;
  // A jump that is cut short shows the project of its target; show the one of this place instead.
  if (cancelProgrammaticGuard) {
    requestAnimationFrame(() => syncScrollState());
    cancelProgrammaticGuard();
  }
  if (lenis?.isScrolling !== 'smooth') return;
  // Not scrollTo(immediate): that ignores the next scroll event, which is the jump of the key itself.
  lenis.stop();
  lenis.start();
}
addEventListener('pointerdown', (event) => {
  // The browser reports a press on the page's scrollbar as a press on <html>.
  // The middle button starts the browser's own scrolling, and Lenis stops for it without saying so.
  if (event.target === root || event.button === 1) endGlide();
}, { passive: true });
addEventListener('keydown', (event) => {
  if (event.key === 'Tab') tabbed = true;
  else if (scrollKeys.has(event.key) && !event.defaultPrevented) endGlide();
});
addEventListener('keyup', (event) => {
  if (event.key === 'Tab') tabbed = false;
});
addEventListener('focusin', (event) => {
  if (tabbed && !(event.target as Element).closest('.v2-nav')) endGlide();
});
addEventListener('scroll', onScroll, { passive: true });

function anchorDestination(id: string, target: HTMLElement): number {
  if (id === 'top') return 0;
  if (id === 'work') return Math.max(0, dockGeom.workTop - dockGeom.navOffset);
  const cached = workGeom.lowerSections.find((s) => s.id === id);
  if (cached) return Math.max(0, cached.top - dockGeom.navOffset);
  return Math.max(0, target.getBoundingClientRect().top + scrollY - dockGeom.navOffset);
}

function navigateToAnchor(id: string, target: HTMLElement, immediate = false) {
  const to = () => anchorDestination(id, target);
  const destination = to();
  cancelProgrammaticGuard?.();
  if (id === 'work') {
    warmAllSlides();
    if (workGeom.isSticky) {
      beginProgrammaticScroll(0, false);
      switchProject(0, !immediate);
      scrollToY(to, immediate, () => {
        if (clickTarget === 0) clickTarget = null;
      });
      return;
    }
    if (scrollY > dockGeom.workTop + 4 && index !== 0) {
      switchProject(0, !immediate);
      renderProgress(autoplayFraction);
    }
  } else if (workGeom.isSticky && !immediate) {
    // Also counts jumps that start inside Work, such as the second click of a double-click.
    const workEnd = workGeom.pinBottom - dockGeom.navOffset;
    const crossesWork =
      (destination >= workEnd - 1 || destination <= workGeom.stickyStart) &&
      Math.min(scrollY, destination) < workEnd &&
      Math.max(scrollY, destination) > workGeom.stickyStart;
    if (crossesWork) {
      beginProgrammaticScroll(null, true);
      scrollToY(to, false, () => {
        passThroughWork = false;
      });
      return;
    }
  }
  scrollToY(to, immediate);
}

document.addEventListener('click', (event) => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const anchor = (event.target as Element | null)?.closest<HTMLAnchorElement>('a[href^="#"]');
  if (!anchor) return;
  const href = anchor.getAttribute('href')!;
  if (href === '#') return;
  const id = decodeURIComponent(href.slice(1));
  const target = document.getElementById(id);
  if (!target) return;
  event.preventDefault();
  navigateToAnchor(id, target, false);
  if (location.hash !== href) history.pushState(null, '', href);
});

// Back and Forward put the page where it was; a jump still running would pull it away again.
addEventListener('popstate', endGlide);
addEventListener('hashchange', () => {
  const id = decodeURIComponent(location.hash.slice(1));
  if (!id) return;
  const target = document.getElementById(id);
  if (target) navigateToAnchor(id, target, false);
});

// Firefox leaves a tabbed-to control where it is when only the fixed menu covers it, and ignores scroll-margin there.
document.addEventListener('keyup', (event) => {
  if (event.key !== 'Tab') return;
  const control = document.activeElement?.closest<HTMLElement>('main :is(a, button, input, textarea)');
  if (!control) return;
  const { top, height } = control.getBoundingClientRect();
  const clear = dockGeom.navOffset + 12;
  if (top < clear - 1 && height < innerHeight - clear) scrollBy({ top: top - clear, behavior: 'instant' });
});

function restoreScrollAnchor(saved: ScrollAnchor) {
  if (saved.zone === 'top') {
    setScroll(saved.ratio * dockGeom.handoff);
    return;
  }
  if (saved.zone === 'work') {
    switchProject(saved.slide, false);
    if (workGeom.isSticky) {
      // Still pinned: the exact place inside the project. Coming from the normal layout: the middle of the project.
      const exact = saved.pinned && projectFromProgress(saved.ratio, saved.slide, slides.length) === saved.slide;
      const targetU = exact ? saved.ratio : (saved.slide + 0.5) / slides.length;
      setScroll(workGeom.stickyStart + targetU * workGeom.stickyDistance);
    } else {
      // A ratio measured in the pinned layout counts projects, not page height, so it can't be reused here.
      const within = (saved.pinned ? (saved.flow ?? 0) : saved.ratio) * (workGeom.pinBottom - workGeom.pinTop);
      setScroll(workGeom.pinTop - dockGeom.navOffset + within);
    }
    return;
  }
  const sec = workGeom.lowerSections.find((s) => s.id === saved.zone);
  if (sec) setScroll(sec.top - dockGeom.navOffset + saved.ratio * (saved.ratio < 0 ? innerHeight : sec.height));
}

// Initial measurement, hash alignment, and flash-free first dock render.
measureAll();
const navEntry = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
if (location.hash && navEntry?.type !== 'reload' && navEntry?.type !== 'back_forward') {
  const initialId = decodeURIComponent(location.hash.slice(1));
  const initialTarget = initialId ? document.getElementById(initialId) : null;
  if (initialTarget) setScroll(anchorDestination(initialId, initialTarget));
}
nav.style.transition = 'none';
root.classList.remove('v2-pre-docked');
syncScrollState(true);
syncTrailer();
syncAutoplay();
requestAnimationFrame(() => nav.style.removeProperty('transition'));

let lastWasSticky = workGeom.isSticky;
let orientationPending = false;
let trailActive = false;
let resizeTrail = () => {};

// Printing lays the page out for paper, which looks like a much narrower window: ignore it and keep the visitor's place.
let printing = false;

// Turned and turned back without scrolling: returns to the exact spot, also where the turned page was too short to reach it.
let leftSpot: { width: number; height: number; y: number; slide: number; rest: number; restSlide: number } | undefined;

function handleLayoutChange(fromOrientation = false, force = false) {
  if (printing) return;
  const widthChanged = root.clientWidth !== lastViewportWidth;
  // On touch screens a height-only resize is normally just the browser's toolbar sliding away.
  if (!force && !fromOrientation && !orientationPending && coarsePointerQuery.matches && !widthChanged) {
    return;
  }
  // On a computer: zooming, maximising or full screen. The toolbar case above already covers a phone's height.
  const heightChanged = root.clientHeight !== lastViewportHeight;
  const sizeChanged = widthChanged || (heightChanged && !coarsePointerQuery.matches);
  const preserveSpot = fromOrientation || orientationPending || sizeChanged;
  // Autoplay can change the project without any scrolling, so take the one on screen now.
  scrollAnchor.slide = index;
  const savedAnchor = { ...scrollAnchor };
  const prevSticky = lastWasSticky;
  // Pinned Work picks its project from the scroll position; unpinned, a tap changes it without scrolling.
  const movedSince = !leftSpot || Math.abs(lastScrollY - leftSpot.rest) > 2 || (!prevSticky && index !== leftSpot.restSlide);
  // Halfway through a jump is no place to come back to.
  if (jump) leftSpot = undefined;
  else if (sizeChanged && movedSince) {
    leftSpot = {
      width: lastViewportWidth,
      height: lastViewportHeight,
      y: lastScrollY,
      slide: index,
      rest: lastScrollY,
      restSlide: index,
    };
  }

  lastViewportWidth = root.clientWidth;
  lastViewportHeight = root.clientHeight;
  lastContentWidth = main.clientWidth;
  orientationPending = false;

  // Someone can turn the wheel while dragging the window's edge: what is left of that glide goes on from the restored place.
  const glideLeft = lenis?.isScrolling === 'smooth' && !jump ? lenis.targetScroll - lenis.animatedScroll : 0;
  measureAll();
  // Lenis limits targets to the page height it last saw, so it has to know the new one before any setScroll.
  resizeLenis();
  if (trailActive) resizeTrail();

  // Pinned and unpinned Work differ in height, so a pixel position from one means another project or section in the other.
  const restore = preserveSpot || prevSticky !== workGeom.isSticky;
  const stayPinned = prevSticky && workGeom.isSticky && savedAnchor.zone === 'work';
  if (restore && jump) {
    // Going somewhere: carry on to where that place is now.
    scrollToY(jump.to, !lenis, jump.onDone);
  } else if (restore) {
    // Restoring stops a running jump without its "finished" callback, so clear what that jump had set.
    cancelArrival?.();
    cancelProgrammaticGuard?.();
    // A phone's height also differs by its toolbar, which doesn't move the page.
    const sameHeight = coarsePointerQuery.matches || leftSpot?.height === lastViewportHeight;
    if (sizeChanged && sameHeight && leftSpot?.width === lastViewportWidth) {
      if (index !== leftSpot.slide) {
        switchProject(leftSpot.slide, false);
        measureAll();
        resizeLenis();
      }
      setScroll(leftSpot.y);
    } else {
      restoreScrollAnchor(savedAnchor);
    }
    if (glideLeft && lenis) lenis.scrollTo(scrollY + glideLeft, { programmatic: false, lerp: lenis.options.lerp });
  }

  lastWasSticky = workGeom.isSticky;
  // On a jump, or still inside pinned Work, the project on screen is already the right one.
  syncScrollState(restore && !jump && !stayPinned);
  // The turn is often announced once before the width changes: that must not hide that the visitor has moved on.
  if (restore && leftSpot && (sizeChanged || !movedSince)) {
    leftSpot.rest = scrollY;
    leftSpot.restSlide = index;
  }
  animatePage();
  syncAutoplay();
}

addEventListener('resize', () => handleLayoutChange(false));
addEventListener('orientationchange', () => {
  orientationPending = true;
  handleLayoutChange(true);
  requestAnimationFrame(() => handleLayoutChange(true));
});
stickyQuery.addEventListener('change', () => handleLayoutChange(false, true));
reducedQuery.addEventListener('change', () => handleLayoutChange(false, true));

// Projects differ in text length and tablet windows can change height alone: both move everything below Work.
let layoutObserved = false;
const layoutObserver = new ResizeObserver(() => {
  if (!layoutObserved) {
    layoutObserved = true;
    return;
  }
  if (printing || root.clientWidth !== lastViewportWidth) return;
  // The camera's strip can appear before or after the window itself changes size, and no resize event reports it.
  if (main.clientWidth !== lastContentWidth) {
    handleLayoutChange(true);
    return;
  }
  const { frameWidth, frameHeight } = workGeom;
  measureAll();
  resizeLenis();
  if (trailActive) resizeTrail();
  if (frameWidth !== workGeom.frameWidth || frameHeight !== workGeom.frameHeight) animatePage();
  syncScrollState(false);
});
for (const section of [workPin, ...lowerSectionEls]) layoutObserver.observe(section);

let spotBeforePrint = 0;
let anchorBeforePrint: ScrollAnchor = { ...scrollAnchor };
const endPrinting = () => {
  if (!printing) return;
  printing = false;
  // A jump that was running when printing started never gets its "finished" callback, so clear what it had set.
  cancelArrival?.();
  cancelProgrammaticGuard?.();
  measureAll();
  resizeLenis();
  // Window resized or device turned meanwhile: the old pixel position could now be another project.
  if (root.clientWidth !== lastViewportWidth || workGeom.isSticky !== lastWasSticky) restoreScrollAnchor(anchorBeforePrint);
  else setScroll(spotBeforePrint);
  lastViewportWidth = root.clientWidth;
  lastContentWidth = main.clientWidth;
  lastWasSticky = workGeom.isSticky;
  syncScrollState(true);
  animatePage();
  syncAutoplay();
};
addEventListener('beforeprint', () => {
  if (!printing) {
    spotBeforePrint = scrollY;
    anchorBeforePrint = { ...scrollAnchor, slide: index };
  }
  printing = true;
});
// The browser reports the layout changes one frame after printing ends.
addEventListener('afterprint', () => requestAnimationFrame(() => requestAnimationFrame(endPrinting)));
// In case a browser never sends afterprint: the page can only be touched again once printing is over.
for (const type of ['pointerdown', 'wheel', 'touchstart', 'keydown']) {
  addEventListener(type, endPrinting, { capture: true, passive: true });
}

document.fonts.ready.then(() => {
  measureAll();
  resizeLenis();
  syncScrollState(false);
});

addEventListener('pageshow', (event) => {
  if (!event.persisted && scrollY === lastScrollY) return;
  nav.style.transition = 'none';
  // Back from another page: the device may have been turned meanwhile, so this restores the spot as a rotation would.
  if (event.persisted) {
    jump = undefined;
    cancelArrival?.();
    cancelProgrammaticGuard?.();
    handleLayoutChange(root.clientWidth !== lastViewportWidth, true);
    // Lenis may have been frozen in the middle of a glide; it must not carry on now.
    setScroll(scrollY);
  } else {
    syncScrollState(true);
  }
  syncTrailer();
  syncPagePlayback();
  syncAutoplay();
  requestAnimationFrame(() => nav.style.removeProperty('transition'));
});

if (!reducedQuery.matches && finePointerQuery.matches && getComputedStyle(trail).display !== 'none') {
  type Cell = { x: number; y: number; born: number };
  const points: Cell[] = [];
  const context = trail.getContext('2d')!;
  activeImage = new Image();
  // The sharp picture only shows under the cursor trail, so it waits until the first view has loaded.
  const loadTrailImage = () => {
    if (activeImage && !activeImage.src) activeImage.src = slides[index].image ?? '';
  };
  if (document.readyState === 'complete') loadTrailImage();
  else addEventListener('load', loadTrailImage, { once: true });
  let running = false;
  let trailWidth = 0;
  let trailHeight = 0;

  resizeTrail = () => {
    sizeCanvas(trail);
    trailWidth = work.clientWidth;
    trailHeight = work.clientHeight;
  };
  trailActive = true;
  resizeTrail();

  const draw = (now: number) => {
    if (document.hidden) {
      points.length = 0;
      context.clearRect(0, 0, trailWidth, trailHeight);
      running = false;
      return;
    }
    context.clearRect(0, 0, trailWidth, trailHeight);
    for (let i = points.length - 1; i >= 0; i--) {
      const cell = points[i];
      const life = 1 - (now - cell.born) / 500;
      if (life <= 0) {
        points.splice(i, 1);
        continue;
      }
      if (!activeImage?.complete || !activeImage.naturalWidth) continue;
      const scale = Math.max(trailWidth / activeImage.naturalWidth, trailHeight / activeImage.naturalHeight) * 1.12;
      const width = activeImage.naturalWidth * scale;
      const height = activeImage.naturalHeight * scale;
      const left = (trailWidth - width) / 2;
      const top = (trailHeight - height) / 2;
      context.save();
      context.beginPath();
      context.rect(cell.x, cell.y, 12, 12);
      context.clip();
      context.globalAlpha = life;
      context.drawImage(activeImage, left, top, width, height);
      context.restore();
    }
    if (points.length) requestAnimationFrame(draw);
    else running = false;
  };

  work.addEventListener('pointermove', (event) => {
    if (!slides[index].image) return;
    const rect = trail.getBoundingClientRect();
    const x = Math.floor((event.clientX - rect.left) / 12) * 12;
    const y = Math.floor((event.clientY - rect.top) / 12) * 12;
    if (points.some((point) => point.x === x && point.y === y)) return;
    points.push({ x, y, born: performance.now() });
    if (points.length > 40) points.shift();
    if (!running) {
      running = true;
      requestAnimationFrame(draw);
    }
  });
}
