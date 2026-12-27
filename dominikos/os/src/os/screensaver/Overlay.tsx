// The full-screen saver. While it is up, every input stops here; the first one only wakes.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { WakeGuard } from './idle';
import { SaverCanvas } from './SaverCanvas';
import { pointer, useSaver, type SaverRun } from './store';
import './screensaver.css';

const EVENTS = [
  'keydown', 'keyup', 'keypress', 'pointerdown', 'pointerup', 'pointercancel', 'pointermove', 'mousedown', 'mouseup',
  'mousemove', 'click', 'dblclick', 'auxclick', 'contextmenu', 'touchstart', 'touchmove', 'touchend', 'touchcancel', 'wheel',
];
const FADE_OUT_MS = 180;

export default function Overlay({ run }: { run: SaverRun }) {
  const ref = useRef<HTMLDivElement>(null);
  const [leaving, setLeaving] = useState(false);
  const cornerHits = useSaver((s) => s.settings.cornerHits);

  useEffect(() => {
    const prior = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const guard = new WakeGuard(performance.now(), run.preview ? 600 : 0, pointer.seen ? { ...pointer } : undefined);
    let wokeAt = 0;

    const on = (e: Event) => {
      const k = e as KeyboardEvent;
      const m = e as MouseEvent;
      const move = e.type === 'pointermove' || e.type === 'mousemove';
      const verdict = guard.feed({
        type: e.type,
        now: performance.now(),
        key: k.key,
        repeat: k.repeat,
        x: move ? m.clientX : undefined,
        y: move ? m.clientY : undefined,
      });
      if (verdict === 'pass') return;
      if (verdict === 'wake') {
        wokeAt = performance.now();
        setLeaving(true);
      }
      e.stopImmediatePropagation();
      // browser shortcuts such as reload keep working
      if (!(k.metaKey || k.ctrlKey)) e.preventDefault();
    };
    const opts = { capture: true, passive: false } as const;
    for (const type of EVENTS) window.addEventListener(type, on, opts);
    const timer = window.setInterval(() => {
      const now = performance.now();
      if (wokeAt && now - wokeAt >= FADE_OUT_MS && guard.done(now)) useSaver.getState().stop();
    }, 40);

    return () => {
      window.clearInterval(timer);
      for (const type of EVENTS) window.removeEventListener(type, on, opts);
      if (prior?.isConnected) prior.focus({ preventScroll: true });
    };
  }, [run]);

  return createPortal(
    <div
      ref={ref}
      className="ss-overlay"
      data-preview={run.preview || undefined}
      data-leaving={leaving || undefined}
      role="dialog"
      aria-modal="true"
      aria-label="Screen saver. Press any key to return."
      tabIndex={-1}
    >
      <SaverCanvas saver={run.saver} cornerHits={cornerHits} onCornerHit={useSaver.getState().cornerHit} />
    </div>,
    document.body,
  );
}

export function Balloon() {
  const dismiss = useSaver((s) => s.dismissBalloon);
  useEffect(() => {
    const t = window.setTimeout(dismiss, 9000);
    return () => window.clearTimeout(t);
  }, [dismiss]);
  return createPortal(
    <div className="ss-balloon" role="status">
      <strong>Corner</strong>
      <button type="button" aria-label="Close this message" onClick={dismiss}>✕</button>
      <p>It hit the corner. You saw it.</p>
    </div>,
    document.body,
  );
}
