// Tin Birds — a 90 second fairground shooting gallery. Rules in engine.ts, paint in scene.ts.
import {
  useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent,
} from 'react';
import type { AppProps } from '../../types';
import { useOSStore } from '../../store/osStore';
import { useGameLoop } from '../../hooks/useGameLoop';
import { ownsShortcut, useProgramVisible } from '../../hooks/useProgramVisible';
import { canvasDpr } from '../../hooks/canvasDpr';
import { useSystem } from '../../context/SystemContext';
import { noise, sweep, tone } from '../../sound';
import {
  MAX_AMMO, MIN_VIEW_W, PAN_SPEED, VIEW_H, VIEW_W,
  accuracyPct, createGame, edgePanVelocity, panCamera, restartRound, setCrosshair, setViewWidth,
  shoot, shouldTouchReleaseShoot, startReload, startRound, step,
  type BirdTier, type GamePhase, type TinBirdsEvent, type TinBirdsState,
} from './engine';
import { BIRD_PAINT, addFlakes, addLabel, addPuff, clearFx, createFx, drawScene, stepFx } from './scene';
import './tinbirds.css';

const STORAGE_KEY = 'dmos.v1.tinbirds';
const AWNING_MIN = 30;
const AGAIN_DELAY_MS = 700; // a shot still on its way must not restart the round

function loadBest(): number {
  try {
    const best = (JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as { best?: unknown } | null)?.best;
    return typeof best === 'number' && Number.isFinite(best) && best > 0 ? Math.floor(best) : 0;
  } catch {
    return 0;
  }
}

function saveBest(best: number): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ best }));
  } catch {
    /* private mode or full store: the best lasts until the window closes */
  }
}

function verdict(score: number): string {
  if (score < 0) return 'The paper dove would like a word.';
  if (score < 60) return 'The birds hardly noticed. Go again.';
  if (score < 200) return 'A fair eye. The stall owner nods.';
  if (score < 450) return 'Nice shooting. Pick a prize.';
  return 'The tin birds are asking you to stop.';
}

const CLANK: Record<BirdTier, number> = { far: 1320, mid: 920, near: 610, popup: 920, dove: 0 };

function clank(freq: number): void {
  tone(0, freq, 0.22, 0.07, 'triangle');
  tone(0.005, freq * 2.41, 0.14, 0.035, 'square');
  noise(0, 0.05, 0.04, freq * 3, 'bandpass', 3);
}

function playSound(ev: TinBirdsEvent): void {
  switch (ev.type) {
    case 'shoot':
      sweep(0, 420, 90, 0.09, 0.09, 'sine');
      noise(0, 0.05, 0.06, 900, 'lowpass');
      break;
    case 'dry_fire':
      noise(0, 0.03, 0.08, 2600, 'highpass');
      break;
    case 'hit_bird':
      clank(CLANK[ev.tier]);
      break;
    case 'hit_static':
      clank(CLANK.mid);
      break;
    case 'hit_dove':
      sweep(0, 520, 180, 0.4, 0.07, 'sine');
      break;
    case 'reload_click':
      noise(0, 0.035, 0.07, 1400 + ev.step * 500, 'bandpass', 4);
      break;
    case 'reload_done':
      tone(0, 700, 0.08, 0.06, 'square');
      break;
    case 'tick':
      tone(0, 1180, 0.05, 0.025, 'sine');
      break;
    case 'easter_egg':
    case 'game_over':
      tone(0, 523, 0.14, 0.06, 'triangle');
      tone(0.11, 659, 0.14, 0.06, 'triangle');
      tone(0.22, 784, 0.3, 0.07, 'triangle');
      break;
    default:
      break;
  }
}

interface Hud {
  phase: GamePhase;
  score: number;
  best: number;
  time: number;
  ammo: number;
  reloading: boolean;
  hits: number;
  shots: number;
  accuracy: number;
}

function hudOf(s: TinBirdsState): Hud {
  return {
    phase: s.phase,
    score: s.score,
    best: s.best,
    time: Math.ceil(s.timeLeft),
    ammo: s.ammo,
    reloading: s.reloading,
    hits: s.shotsHit,
    shots: s.shotsFired,
    accuracy: accuracyPct(s),
  };
}

interface Finger { x: number; y: number; lastX: number; travel: number }

export default function TinBirdsApp({ windowId, focused }: AppProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const counterRef = useRef<HTMLDivElement>(null);
  const againRef = useRef<HTMLButtonElement>(null);

  const gameRef = useRef<TinBirdsState>();
  if (!gameRef.current) gameRef.current = createGame(undefined, loadBest());
  const fxRef = useRef(createFx());
  const eventsRef = useRef<TinBirdsEvent[]>([]);
  const fingersRef = useRef(new Map<number, Finger>());
  const keysRef = useRef({ left: false, right: false });
  const edgeRef = useRef(0); // edge pan from the mouse, -1..1
  const aimRef = useRef(false); // crosshair shown for mouse and keys, not for fingers
  const overAtRef = useRef(0);
  const newBestRef = useRef(false);
  const bestBeforeRef = useRef(gameRef.current.best);

  const visible = useProgramVisible();
  const minimized = useOSStore((st) => st.windows[windowId]?.state === 'minimized');
  const { prefs, input } = useSystem();
  const touch = input === 'touch';
  const active = focused && visible && !minimized;

  const [hud, setHud] = useState<Hud>(() => hudOf(gameRef.current!));
  const [dry, setDry] = useState(0);
  const [live, setLive] = useState('');
  const [side, setSide] = useState(false); // short and wide: the counter moves to the side

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const s = gameRef.current!;
    const k = canvas.height / VIEW_H;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    drawScene(ctx, s, fxRef.current, prefs.reducedMotion, aimRef.current && s.phase !== 'over');
  }, [prefs.reducedMotion]);

  const sync = useCallback(() => {
    const next = hudOf(gameRef.current!);
    setHud((prev) => ((Object.keys(next) as (keyof Hud)[]).every((k) => prev[k] === next[k]) ? prev : next));
  }, []);

  /** Turn what the engine reports into paint, sound and saved data. */
  const flush = useCallback(() => {
    const events = eventsRef.current;
    const s = gameRef.current!;
    const fx = fxRef.current;
    for (const ev of events) {
      if (!prefs.muted) playSound(ev);
      if (ev.type === 'shoot') addPuff(fx, ev.sx, ev.sy);
      else if (ev.type === 'hit_bird') {
        addLabel(fx, ev.sx, ev.sy - 24, `+${ev.points}`, '#ffe08a');
        addFlakes(fx, ev.sx, ev.sy, BIRD_PAINT[ev.tier]);
      } else if (ev.type === 'hit_dove') {
        addLabel(fx, ev.sx, ev.sy - 24, `${ev.points}`, '#ff9c8a');
        addFlakes(fx, ev.sx, ev.sy, BIRD_PAINT.dove);
      } else if (ev.type === 'hit_static') {
        addLabel(fx, ev.sx, ev.sy - 24, ev.points ? `+${ev.points}` : 'clink', '#ffe08a');
      } else if (ev.type === 'dry_fire') {
        addLabel(fx, ev.sx, ev.sy - 20, 'Empty', '#fff6da');
        setDry((n) => n + 1);
        setLive('Out of corks. Reload.');
      } else if (ev.type === 'start') {
        setLive('Round started. 90 seconds.');
      } else if (ev.type === 'game_over') {
        overAtRef.current = performance.now();
        newBestRef.current = ev.best > bestBeforeRef.current;
        saveBest(ev.best);
        setLive(`Time is up. Score ${ev.score}, best ${ev.best}. ${s.shotsHit} of ${s.shotsFired} shots hit.`);
      }
    }
    events.length = 0;
    sync();
  }, [prefs.muted, sync]);

  const resetInput = useCallback(() => {
    fingersRef.current.clear();
    keysRef.current.left = false;
    keysRef.current.right = false;
    edgeRef.current = 0;
  }, []);

  const reload = useCallback(() => {
    startReload(gameRef.current!, eventsRef.current);
    flush();
  }, [flush]);

  const fire = useCallback((sx: number, sy: number) => {
    const s = gameRef.current!;
    const canvas = canvasRef.current;
    const scale = canvas ? canvas.getBoundingClientRect().width / s.viewW : 1;
    if (s.phase === 'ready') startRound(s, eventsRef.current);
    setCrosshair(s, sx, sy);
    shoot(s, sx, sy, eventsRef.current, scale);
    flush();
  }, [flush]);

  const again = useCallback(() => {
    if (performance.now() - overAtRef.current < AGAIN_DELAY_MS) return;
    const s = gameRef.current!;
    bestBeforeRef.current = s.best;
    clearFx(fxRef.current);
    resetInput();
    restartRound(s, eventsRef.current);
    flush();
    canvasRef.current?.focus({ preventScroll: true });
  }, [flush, resetInput]);

  // Fit the field: the height is fixed at 540 units, a narrow screen shows a narrower slice.
  useLayoutEffect(() => {
    const root = rootRef.current;
    const canvas = canvasRef.current;
    const counter = counterRef.current;
    if (!root || !canvas || !counter) return;
    const fit = () => {
      const w = root.clientWidth;
      const h = root.clientHeight;
      if (!w || !h) return;
      const short = h < 440 && w > h * 1.3;
      setSide(short);
      root.toggleAttribute('data-side', short);
      const roomW = short ? w - counter.offsetWidth : w;
      const roomH = short ? h : h - counter.offsetHeight - AWNING_MIN;
      const scale = Math.max(0.1, Math.min(roomH / VIEW_H, roomW / MIN_VIEW_W));
      const viewW = Math.min(VIEW_W, Math.floor(roomW / scale));
      setViewWidth(gameRef.current!, viewW);
      const cssW = Math.floor(gameRef.current!.viewW * scale);
      const cssH = Math.floor(VIEW_H * scale);
      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssH}px`;
      const dpr = canvasDpr(canvas);
      const pw = Math.round(cssW * dpr);
      const ph = Math.round(cssH * dpr);
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
      draw();
    };
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    let raf = 0;
    const ro = new ResizeObserver(() => { // next frame: fitting changes what is being observed
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(fit);
    });
    ro.observe(root);
    ro.observe(counter);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [draw, side]);

  useGameLoop((dt) => {
    const s = gameRef.current!;
    const keys = keysRef.current;
    const keyPan = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    step(s, dt, eventsRef.current, keyPan || edgeRef.current);
    stepFx(fxRef.current, dt);
    if (eventsRef.current.length) flush();
    else sync();
    draw();
  }, active);

  useEffect(() => {
    if (!active) {
      resetInput();
      return;
    }
    canvasRef.current?.focus({ preventScroll: true });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || !ownsShortcut(e, canvasRef.current)) return;
      const s = gameRef.current!;
      if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        e.preventDefault();
        aimRef.current = true;
        keysRef.current[e.code === 'ArrowLeft' ? 'left' : 'right'] = true;
      } else if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        if (e.repeat) return;
        if (s.phase === 'over') again();
        else if (s.phase === 'ready') {
          aimRef.current = true;
          startRound(s, eventsRef.current);
          flush();
        } else if (e.code === 'Space') reload();
        else {
          aimRef.current = true;
          fire(s.crosshairX, s.crosshairY);
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'ArrowLeft') keysRef.current.left = false;
      if (e.code === 'ArrowRight') keysRef.current.right = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [active, again, fire, flush, reload, resetInput]);

  useEffect(() => {
    if (hud.phase !== 'over' || !active) return;
    const t = window.setTimeout(() => againRef.current?.focus({ preventScroll: true }), AGAIN_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [hud.phase, active]);

  const point = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const s = gameRef.current!;
    return {
      sx: ((e.clientX - rect.left) / rect.width) * s.viewW,
      sy: ((e.clientY - rect.top) / rect.height) * VIEW_H,
      scale: rect.width / s.viewW,
    };
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.focus({ preventScroll: true });
    if (!active) return;
    if (e.pointerType === 'mouse') {
      aimRef.current = true;
      if (e.button === 2) reload();
      else if (e.button === 0) {
        const p = point(e);
        fire(p.sx, p.sy);
      }
      return;
    }
    aimRef.current = false;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    fingersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY, lastX: e.clientX, travel: 0 });
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!active) return;
    const p = point(e);
    if (e.pointerType === 'mouse') {
      aimRef.current = true;
      setCrosshair(gameRef.current!, p.sx, p.sy);
      edgeRef.current = edgePanVelocity(p.sx / gameRef.current!.viewW) / PAN_SPEED;
      return;
    }
    const f = fingersRef.current.get(e.pointerId);
    if (!f) return;
    f.travel = Math.max(f.travel, Math.hypot(e.clientX - f.x, e.clientY - f.y));
    if (!shouldTouchReleaseShoot(f.travel)) panCamera(gameRef.current!, -(e.clientX - f.lastX) / p.scale);
    f.lastX = e.clientX;
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const f = fingersRef.current.get(e.pointerId);
    if (!f) return;
    fingersRef.current.delete(e.pointerId);
    if (!active || !shouldTouchReleaseShoot(f.travel)) return;
    const p = point(e);
    if (gameRef.current!.phase !== 'over') fire(p.sx, p.sy);
  };

  const dropFinger = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    fingersRef.current.delete(e.pointerId);
  };

  const empty = hud.phase === 'play' && hud.ammo === 0 && !hud.reloading;
  const canReload = hud.phase === 'play' && !hud.reloading && hud.ammo < MAX_AMMO;

  return (
    <div ref={rootRef} className="tinbirds" data-active={active || undefined} onContextMenu={(e) => e.preventDefault()}>
      <div className="tinbirds__awning" aria-hidden="true">
        <span className="tinbirds__name">Tin Birds</span>
        <span className="tinbirds__bulbs" />
      </div>

      <div className="tinbirds__stage">
        <div className="tinbirds__field">
          <canvas
            ref={canvasRef}
            className="tinbirds__canvas"
            tabIndex={0}
            role="application"
            aria-label={touch
              ? 'Shooting gallery. Tap a tin bird to shoot it, drag to look left and right. Spare the white paper dove.'
              : 'Shooting gallery. Click a tin bird to shoot it, or aim and press Enter. Arrow keys look around, Space reloads. Spare the white paper dove.'}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={dropFinger}
            onLostPointerCapture={dropFinger}
            onPointerLeave={() => { edgeRef.current = 0; }}
          />
          {hud.phase === 'ready' && (
            <div className="tinbirds__board">
              <p>Shoot the tin birds. Spare the white paper dove.</p>
              <p className="tinbirds__go">{touch ? 'Tap a bird to start' : 'Click a bird to start'}</p>
            </div>
          )}
          {!active && hud.phase !== 'over' && (
            <div className="tinbirds__paused">
              <strong>Paused</strong>
              <span>{touch ? 'Tap to carry on' : 'Click to carry on'}</span>
            </div>
          )}
        </div>
      </div>

      <div ref={counterRef} className="tinbirds__counter">
        <div className="tinbirds__plate">
          <span>Score</span>
          <b>{hud.score}</b>
        </div>
        <div className="tinbirds__corks" role="img" aria-label={`${hud.ammo} of ${MAX_AMMO} corks left`} data-loading={hud.reloading || undefined}>
          {Array.from({ length: MAX_AMMO }, (_, i) => (
            <i key={i} data-spent={i >= hud.ammo || undefined} />
          ))}
        </div>
        <div className="tinbirds__plate" data-hurry={(hud.phase === 'play' && hud.time <= 10) || undefined}>
          <span>Time</span>
          <b>{hud.time}</b>
        </div>
        <button
          key={dry}
          type="button"
          className="tinbirds__reload"
          data-empty={empty || undefined}
          aria-disabled={!canReload}
          title={touch ? undefined : 'Reload (Space or right click)'}
          onClick={() => {
            if (active && canReload) reload();
            canvasRef.current?.focus({ preventScroll: true });
          }}
        >
          {hud.reloading ? 'Loading' : 'Reload'}
        </button>
      </div>

      {hud.phase === 'over' && (
        <div className="tinbirds__over">
          <div className="tinbirds__card" role="dialog" aria-label="Round over">
            <h2>Time’s up</h2>
            <p className="tinbirds__score">{hud.score}</p>
            <p>{newBestRef.current ? 'A new best score' : `Best ${hud.best}`}</p>
            <p>{hud.hits} of {hud.shots} shots hit ({hud.accuracy}%)</p>
            <p className="tinbirds__verdict">{verdict(hud.score)}</p>
            <button ref={againRef} type="button" className="tinbirds__again" onClick={again}>Again</button>
          </div>
        </div>
      )}

      <div className="sr-only" aria-live="polite">{live}</div>
    </div>
  );
}
