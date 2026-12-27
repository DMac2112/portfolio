// "Not responding": a window hangs, and dragging it smears copies of itself over the desktop.
// Deliberate only (ending system.exe, or opening do_not_open.bat). Esc, "End Now" or twelve
// seconds put everything back; no real window is moved.
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { byId } from '../registry';
import { announce, useOSStore } from '../store/osStore';
import { useSystem } from '../context/SystemContext';
import { isFreeFloat } from '../env';
import { sound } from '../sound';
import { useFreeze } from './freezeStore';
import { CASCADE_AT, FREEZE_MS, bounce, clampDrag, extendTrail, startTrail, type Pt, type Trail } from './trail';
import { CLOSE_BOX, TITLE_H, paintStamp } from './stamp';
import './freeze.css';

const MAX_DINGS = 8;
const WIPE_MS = 300;

interface Stage { left: number; top: number; width: number; height: number }

/** The work area above the taskbar or dock: the part of the screen that "never repaints". */
function stageRect(): Stage {
  const r = document.getElementById('os-main')?.getBoundingClientRect();
  return r
    ? { left: r.left, top: r.top, width: r.width, height: r.height }
    : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
}

/** Where the hung copy starts: over the real window if it is window-sized, else in the middle. */
function frozenRect(instanceId: string, stage: Stage) {
  if (isFreeFloat()) {
    const el = document.querySelector(`[aria-labelledby="win-${instanceId}-title"]`);
    const r = el?.getBoundingClientRect();
    if (r && r.width < stage.width * 0.7 && r.height < stage.height * 0.8) {
      return { x: r.left - stage.left, y: r.top - stage.top, width: Math.round(r.width), height: Math.round(r.height) };
    }
  }
  const width = Math.round(Math.min(420, stage.width * 0.78));
  const height = Math.round(Math.min(300, stage.height * 0.45));
  return { x: Math.round((stage.width - width) / 2), y: Math.round((stage.height - height) / 3), width, height };
}

export default function FreezeOverlay({ instanceId }: { instanceId: string }) {
  const { prefs } = useSystem();
  const still = prefs.reducedMotion;
  const win = useOSStore((s) => s.windows[instanceId]);
  const appTitle = byId(win?.appId ?? '')?.title ?? win?.title ?? 'Program';
  const [stage] = useState(stageRect);
  const [rect] = useState(() => frozenRect(instanceId, stage));
  const [ask, setAsk] = useState(still);

  const trailRef = useRef<HTMLCanvasElement>(null);
  const hungRef = useRef<HTMLCanvasElement>(null);
  const stamp = useRef<HTMLCanvasElement | null>(null);
  const pos = useRef<Pt>({ x: rect.x, y: rect.y });
  const trail = useRef<Trail>(startTrail(pos.current));
  const grab = useRef<{ id: number; dx: number; dy: number; vx: number; t: number } | null>(null);
  const cascade = useRef(0);
  const cascaded = useRef(false);
  const dings = useRef(0);
  const leaving = useRef(false);
  const dpr = Math.min(2, window.devicePixelRatio || 1);

  const ding = useCallback(() => {
    if (prefs.muted || dings.current >= MAX_DINGS) return;
    dings.current++;
    sound.ding();
  }, [prefs.muted]);

  const drawCopy = useCallback((at: Pt) => {
    const ctx = trailRef.current?.getContext('2d');
    if (ctx && stamp.current) ctx.drawImage(stamp.current, Math.round(at.x * dpr), Math.round(at.y * dpr));
  }, [dpr]);

  const moveTo = useCallback((to: Pt) => {
    pos.current = to;
    if (hungRef.current) hungRef.current.style.transform = `translate3d(${to.x}px,${to.y}px,0)`;
    const next = extendTrail(trail.current, to);
    trail.current = next.trail;
    for (const at of next.stamps) drawCopy(at);
    if (trailRef.current) trailRef.current.dataset.stamps = String(next.trail.count);
  }, [drawCopy]);

  const recover = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    cancelAnimationFrame(cascade.current);
    announce(`${appTitle} is responding again`);
    const done = () => useFreeze.getState().recover();
    const canvas = trailRef.current;
    if (still || !canvas?.animate) return done();
    if (hungRef.current) hungRef.current.style.visibility = 'hidden';
    const wipe = canvas.animate(
      [{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(100% 0 0 0)' }],
      { duration: WIPE_MS, easing: 'linear', fill: 'forwards' },
    );
    wipe.onfinish = done;
    wipe.oncancel = done;
  }, [appTitle, still]);

  // paint the hung window once (again when its icon arrives), lay the first copy under it
  useEffect(() => {
    const canvas = trailRef.current;
    const hung = hungRef.current;
    if (!canvas || !hung) return;
    canvas.width = Math.round(stage.width * dpr);
    canvas.height = Math.round(stage.height * dpr);
    const icon = new Image();
    const paint = () => {
      stamp.current ??= document.createElement('canvas');
      paintStamp(stamp.current, { ...rect, title: `${appTitle} (Not Responding)`, icon }, dpr);
      hung.width = stamp.current.width;
      hung.height = stamp.current.height;
      hung.getContext('2d')?.drawImage(stamp.current, 0, 0);
      if (!still) drawCopy(rect);
    };
    icon.onload = paint;
    icon.src = byId(win?.appId ?? '')?.icon ?? '';
    paint();
    hung.focus();
    announce(`${appTitle} is not responding. Press Escape to end it.`);
    ding();
    // one-time setup for this freeze
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const end = window.setTimeout(recover, FREEZE_MS);
    const offer = window.setTimeout(() => setAsk(true), 4000);
    const onKey = (e: KeyboardEvent) => {
      // a window opened during the freeze keeps its own keys
      const other = e.target instanceof Element ? e.target.closest('.win') : null;
      if (other && other.getAttribute('aria-labelledby') !== `win-${instanceId}-title`) return;
      if (e.key === 'Escape') recover();
      else if (e.altKey && e.key === 'F4') setAsk(true);
      else return;
      e.preventDefault();
      e.stopPropagation(); // the desktop must not also close the focused window
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', recover);
    return () => {
      window.clearTimeout(end);
      window.clearTimeout(offer);
      cancelAnimationFrame(cascade.current);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', recover);
    };
  }, [recover]);

  // the program was closed or put away under us (log off, shut down, taskbar): nothing left to hang
  useEffect(() => {
    if (!win || win.state === 'minimized') useFreeze.getState().recover();
  }, [win]);

  const startCascade = (vx: number) => {
    cascaded.current = true;
    let ball = { ...pos.current, vx: Math.abs(vx) > 160 ? Math.max(-700, Math.min(700, vx)) : (pos.current.x > stage.width / 2 ? -320 : 320), vy: 0 };
    let last = performance.now();
    const until = last + 3200;
    const step = (now: number) => {
      const dt = Math.min(0.032, Math.max(0, (now - last) / 1000));
      last = now;
      ball = bounce(ball, dt, rect, stage);
      moveTo(ball);
      if (now < until) cascade.current = requestAnimationFrame(step);
    };
    cascade.current = requestAnimationFrame(step);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const x = e.clientX - stage.left - pos.current.x;
    const y = e.clientY - stage.top - pos.current.y;
    const onClose = y >= CLOSE_BOX.top && y <= CLOSE_BOX.top + CLOSE_BOX.size
      && x >= rect.width - CLOSE_BOX.right - CLOSE_BOX.size && x <= rect.width - CLOSE_BOX.right;
    if (onClose) {
      ding();
      setAsk(true);
      return;
    }
    // a mouse has the title bar to aim at; a finger gets the whole window
    if (e.pointerType === 'mouse' && y > TITLE_H) return ding();
    cancelAnimationFrame(cascade.current);
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
    grab.current = { id: e.pointerId, dx: x, dy: y, vx: 0, t: e.timeStamp };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const g = grab.current;
    if (!g || e.pointerId !== g.id || leaving.current || still) return;
    const to = clampDrag({ x: e.clientX - stage.left - g.dx, y: e.clientY - stage.top - g.dy }, rect, stage);
    const dt = e.timeStamp - g.t;
    if (dt > 0) g.vx = ((to.x - pos.current.x) / dt) * 1000;
    g.t = e.timeStamp;
    moveTo(to);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const g = grab.current;
    if (!g || e.pointerId !== g.id) return;
    grab.current = null;
    if (!still && !cascaded.current && !leaving.current && trail.current.count >= CASCADE_AT) startCascade(g.vx);
  };

  return createPortal(
    <div className="freeze" role="alertdialog" aria-label={`${appTitle} is not responding`} data-testid="freeze">
      <div className="freeze__stage" style={stage}>
        <canvas ref={trailRef} className="freeze__trail" aria-hidden="true" />
        <canvas
          ref={hungRef}
          className="freeze__hung"
          tabIndex={-1}
          aria-label={`${appTitle} (Not Responding)`}
          style={{ width: rect.width, height: rect.height, transform: `translate3d(${rect.x}px,${rect.y}px,0)` }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        />
        {ask && (
          <div className="sysdlg freeze__ask">
            <div className="sysdlg__titlebar"><span>End Program - {appTitle}</span></div>
            <div className="sysdlg__body">
              <svg className="sysdlg__error" viewBox="0 0 32 32" aria-hidden="true">
                <path d="M16 3 30 28H2z" fill="#ffd23f" stroke="#8a6400" strokeWidth="2" strokeLinejoin="round" />
                <path d="M16 12v8" stroke="#000" strokeWidth="3" strokeLinecap="round" />
                <circle cx="16" cy="24.5" r="1.8" fill="#000" />
              </svg>
              <div>
                <p><strong>This program is not responding.</strong></p>
                <p>Nothing you had open is lost.</p>
              </div>
            </div>
            <div className="sysdlg__buttons">
              <button type="button" autoFocus onClick={recover}>End Now</button>
              <button type="button" onClick={() => { setAsk(false); hungRef.current?.focus(); }}>Cancel</button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
