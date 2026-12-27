// The only part that loads with the desktop: it watches for stillness. The dialog, the overlay
// and the savers arrive when first needed.
import { lazy, Suspense, useEffect, useRef } from 'react';
import { useSystem } from '../context/SystemContext';
import { isFreeFloat, prefersReducedMotion } from '../env';
import { getNowPlaying } from '../nowPlaying';
import { byId } from '../registry';
import { useOSStore } from '../store/osStore';
import { IdleClock, mayAutoStart, type Front } from './idle';
import { pointer, useSaver } from './store';

const loadOverlay = () => import('./Overlay');
const Overlay = lazy(loadOverlay);
const Balloon = lazy(() => loadOverlay().then((m) => ({ default: m.Balloon })));
const DisplayProperties = lazy(() => import('./DisplayProperties'));

const INPUT = ['pointermove', 'pointerdown', 'pointerup', 'pointercancel', 'keydown', 'keyup', 'wheel', 'touchstart', 'touchmove', 'scroll'];

function front(reducedMotion: boolean): Front {
  const os = useOSStore.getState();
  const w = os.focusedId ? os.windows[os.focusedId] : null;
  const app = w && w.state !== 'minimized' ? byId(w.appId) : undefined;
  const full = document.fullscreenElement
    ?? (document as Document & { webkitFullscreenElement?: Element | null }).webkitFullscreenElement;
  return {
    finePointerDesktop: isFreeFloat(),
    reducedMotion: reducedMotion || prefersReducedMotion(),
    tabHidden: document.visibilityState !== 'visible',
    dialogOpen: !!os.dialog || os.resourceAlert || useSaver.getState().open || !!document.querySelector('.start-menu, .ctx-menu'),
    partFullscreen: !!full && full !== document.documentElement && !full.classList.contains('os-root'),
    mediaPlaying: getNowPlaying().playing || Array.from(document.querySelectorAll('video, audio'))
      .some((m) => !(m as HTMLMediaElement).paused),
    frameFocused: document.activeElement?.tagName === 'IFRAME',
    writing: !!(document.activeElement as HTMLElement | null)?.closest('textarea, input:not([type="radio"], [type="checkbox"], [type="range"]), [contenteditable]')
      && !!((document.activeElement as HTMLInputElement).value ?? document.activeElement!.textContent)?.trim(),
    // any app can hold the saver off by putting data-nosaver on something while it is busy
    window: app
      ? { appId: app.id, kind: app.kind, category: app.category, marked: !!document.querySelector('[data-nosaver]') }
      : null,
  };
}

export default function ScreensaverHost() {
  const { prefs } = useSystem();
  const reduced = useRef(prefs.reducedMotion);
  reduced.current = prefs.reducedMotion;
  const open = useSaver((s) => s.open);
  const run = useSaver((s) => s.run);
  const balloon = useSaver((s) => s.balloon);

  useEffect(() => {
    const clock = new IdleClock(Date.now());
    let loading = false;
    let gone = false;
    let held = false; // a button is down: somebody is holding a window still
    const seen = (e: Event) => {
      if (e.type.startsWith('pointer')) {
        const { clientX, clientY, buttons } = e as PointerEvent;
        held = buttons > 0;
        // some browsers report a move when only the page moved under a still pointer
        if (e.type === 'pointermove' && pointer.seen && clientX === pointer.x && clientY === pointer.y) return;
        pointer.x = clientX;
        pointer.y = clientY;
        pointer.seen = true;
      }
      clock.reset(Date.now());
    };
    const back = () => {
      held = false;
      clock.reset(Date.now());
    };
    const opts = { capture: true, passive: true } as const;
    for (const type of INPUT) window.addEventListener(type, seen, opts);
    document.addEventListener('visibilitychange', back);
    window.addEventListener('focus', back);

    const ready = () => {
      const s = useSaver.getState();
      if (s.run) return false;
      if (held || !mayAutoStart(front(reduced.current))) {
        clock.reset(Date.now()); // the wait starts over once the way is clear
        return false;
      }
      return clock.due(Date.now(), s.settings.wait);
    };
    const timer = window.setInterval(() => {
      if (loading || !ready()) return;
      loading = true;
      void loadOverlay()
        .then(() => {
          if (!gone && ready()) useSaver.getState().start(useSaver.getState().settings.saver, false);
        })
        .catch(() => clock.reset(Date.now()))
        .finally(() => { loading = false; });
    }, 1000);

    return () => {
      gone = true;
      window.clearInterval(timer);
      for (const type of INPUT) window.removeEventListener(type, seen, opts);
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('focus', back);
      // logging off takes the saver and the dialog with it
      useSaver.setState({ run: null, open: false, balloon: false });
    };
  }, []);

  return (
    <Suspense fallback={null}>
      {open && <DisplayProperties />}
      {run && <Overlay key={run.n} run={run} />}
      {balloon && <Balloon />}
    </Suspense>
  );
}
