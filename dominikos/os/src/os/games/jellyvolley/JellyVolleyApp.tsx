// Jelly Volley — sunlit school-yard fruit-jelly volleyball. Rules in engine.ts, paint in scene.ts.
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
  FLOOR_Y, POINTS_TO_WIN, WORLD_H, WORLD_W,
  createGame, restartMatch, setPlayerInput, step,
  type CpuLevel, type GameMode, type JellyVolleyEvent, type JellyVolleyState, type Phase,
} from './engine';
import {
  LIME_FILL, RASPBERRY_FILL,
  addDroplets, addDust, addLabel, addNetSparks, clearFx, createFx, drawScene, stepFx,
} from './scene';
import './jellyvolley.css';

const STORAGE_KEY = 'dmos.v1.jellyvolley';
const AGAIN_DELAY_MS = 650;

interface SavedStats {
  wins: number;
  bestRally: number;
}

function loadStats(): SavedStats {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as { wins?: unknown; bestRally?: unknown } | null;
    const wins = typeof raw?.wins === 'number' && Number.isFinite(raw.wins) && raw.wins > 0
      ? Math.floor(raw.wins)
      : 0;
    const bestRally = typeof raw?.bestRally === 'number' && Number.isFinite(raw.bestRally) && raw.bestRally > 0
      ? Math.floor(raw.bestRally)
      : 0;
    return { wins, bestRally };
  } catch {
    return { wins: 0, bestRally: 0 };
  }
}

function saveStats(stats: SavedStats): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stats));
  } catch {
    /* private mode or full store: stats last for the session */
  }
}

function playSound(ev: JellyVolleyEvent, hasMatchOver: boolean): void {
  switch (ev.type) {
    case 'jump':
      sweep(0, 210, 460, 0.11, 0.06, 'sine');
      break;
    case 'land':
      sweep(0, 170, 95, 0.08, 0.045, 'triangle');
      break;
    case 'touch':
      sweep(
        0,
        240 + Math.min(180, ev.rallyHits * 14),
        420 + Math.min(220, ev.rallyHits * 18),
        0.09,
        0.075,
        'sine',
      );
      noise(0, 0.035, 0.025, 1100, 'bandpass', 1.4);
      break;
    case 'net':
      tone(0, 190, 0.09, 0.045, 'triangle');
      noise(0, 0.04, 0.03, 1400, 'bandpass', 2);
      break;
    case 'wall':
      tone(0, 280, 0.06, 0.035, 'sine');
      break;
    case 'point':
      if (ev.reason === 'four_touches') {
        sweep(0, 190, 110, 0.16, 0.055, 'sawtooth');
      }
      if (!hasMatchOver) {
        if (ev.winner === 0) {
          tone(0, 587, 0.11, 0.06, 'triangle');
          tone(0.09, 880, 0.18, 0.065, 'sine');
        } else {
          tone(0, 440, 0.12, 0.055, 'triangle');
          tone(0.1, 330, 0.2, 0.055, 'triangle');
        }
      }
      break;
    case 'match_over':
      tone(0, 523.25, 0.13, 0.06, 'triangle');
      tone(0.1, 659.25, 0.13, 0.06, 'triangle');
      tone(0.2, 783.99, 0.13, 0.06, 'triangle');
      tone(0.3, 1046.5, 0.32, 0.075, 'triangle');
      break;
    default:
      break;
  }
}

interface Hud {
  mode: GameMode;
  cpuLevel: CpuLevel;
  phase: Phase;
  server: 0 | 1;
  score0: number;
  score1: number;
  rallyHits: number;
  bestRally: number;
  matchWinner: -1 | 0 | 1;
}

function hudOf(s: JellyVolleyState): Hud {
  return {
    mode: s.mode,
    cpuLevel: s.cpuLevel,
    phase: s.phase,
    server: s.server,
    score0: s.jellies[0].score,
    score1: s.jellies[1].score,
    rallyHits: s.rallyHits,
    bestRally: s.bestRally,
    matchWinner: s.matchWinner,
  };
}

const CPU_LABELS: Record<CpuLevel, string> = {
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
};

const NEXT_CPU: Record<CpuLevel, CpuLevel> = {
  easy: 'medium',
  medium: 'hard',
  hard: 'easy',
};

function computeMoveFromPad(el: HTMLElement, clientX: number): number {
  const rect = el.getBoundingClientRect();
  const rel = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
  if (Math.abs(rel) < 0.12) return 0;
  const val = rel * 1.45;
  return val < -1 ? -1 : val > 1 ? 1 : val;
}

export default function JellyVolleyApp({ windowId, focused }: AppProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const deckRef = useRef<HTMLDivElement>(null);
  const leftCtrlRef = useRef<HTMLDivElement>(null);
  const rightCtrlRef = useRef<HTMLDivElement>(null);
  const movePadRef = useRef<HTMLDivElement>(null);
  const jumpBtnRef = useRef<HTMLButtonElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const againRef = useRef<HTMLButtonElement>(null);

  const gameRef = useRef<JellyVolleyState>();
  if (!gameRef.current) gameRef.current = createGame({ mode: 'cpu', cpuLevel: 'medium' });

  const fxRef = useRef(createFx());
  const eventsRef = useRef<JellyVolleyEvent[]>([]);
  const keysRef = useRef({
    a: false,
    d: false,
    w: false,
    left: false,
    right: false,
    up: false,
    space: false,
  });
  const movePointerRef = useRef<{ pointerId: number; value: number } | null>(null);
  const jumpPointerRef = useRef<number | null>(null);

  const statsRef = useRef<SavedStats>(loadStats());
  const bestRallyBeforeRef = useRef(statsRef.current.bestRally);
  const newBestRallyRef = useRef(false);
  const overAtRef = useRef(0);

  const visible = useProgramVisible();
  const minimized = useOSStore((st) => st.windows[windowId]?.state === 'minimized');
  const { prefs, input } = useSystem();
  const touch = input === 'touch';
  const active = focused && visible && !minimized;

  const [hud, setHud] = useState<Hud>(() => hudOf(gameRef.current!));
  const [side, setSide] = useState(false);
  const [live, setLive] = useState('');

  const updatePadVisual = useCallback((val: number, held: boolean) => {
    const pad = movePadRef.current;
    if (!pad) return;
    pad.style.setProperty('--jv-move', val.toFixed(3));
    pad.toggleAttribute('data-held', held);
    if (val < -0.15) pad.setAttribute('data-dir', 'left');
    else if (val > 0.15) pad.setAttribute('data-dir', 'right');
    else pad.removeAttribute('data-dir');
  }, []);

  const resetInput = useCallback(() => {
    const k = keysRef.current;
    k.a = false;
    k.d = false;
    k.w = false;
    k.left = false;
    k.right = false;
    k.up = false;
    k.space = false;
    movePointerRef.current = null;
    jumpPointerRef.current = null;
    updatePadVisual(0, false);
    jumpBtnRef.current?.removeAttribute('data-held');
  }, [updatePadVisual]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.setTransform(canvas.width / WORLD_W, 0, 0, canvas.height / WORLD_H, 0, 0);
    drawScene(ctx, gameRef.current!, fxRef.current, prefs.reducedMotion);
  }, [prefs.reducedMotion]);

  const sync = useCallback(() => {
    const next = hudOf(gameRef.current!);
    setHud((prev) => ((Object.keys(next) as (keyof Hud)[]).every((k) => prev[k] === next[k]) ? prev : next));
  }, []);

  const flush = useCallback(() => {
    const events = eventsRef.current;
    const s = gameRef.current!;
    const fx = fxRef.current;
    let hasMatchOver = false;
    for (let i = 0; i < events.length; i++) {
      if (events[i].type === 'match_over') {
        hasMatchOver = true;
        break;
      }
    }

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (!prefs.muted) playSound(ev, hasMatchOver);

      if (ev.type === 'land') {
        const col = ev.side === 0 ? RASPBERRY_FILL : LIME_FILL;
        addDroplets(fx, ev.x, FLOOR_Y - 4, col, 5);
        addDust(fx, ev.x, FLOOR_Y, 4);
      } else if (ev.type === 'touch') {
        const col = ev.side === 0 ? RASPBERRY_FILL : LIME_FILL;
        addDroplets(fx, ev.x, ev.y, col, 7);
        if (ev.rallyHits >= 6 && ev.rallyHits % 6 === 0) {
          addLabel(fx, WORLD_W * 0.5, 114, 'Nice Rally!', '#ffe678');
        }
      } else if (ev.type === 'net') {
        addNetSparks(fx, ev.x, ev.y, s.netRippleDir);
      } else if (ev.type === 'point') {
        if (ev.reason === 'floor') {
          addDust(fx, ev.x, FLOOR_Y, 9);
        } else {
          addLabel(fx, ev.x, Math.max(96, ev.y - 26), '4 Touches!', '#ff9c8a');
        }
        addLabel(fx, ev.winner === 0 ? 225 : 675, 176, '+1', ev.winner === 0 ? '#ffd4db' : '#cbffd1');
        const leftName = s.mode === 'cpu' ? 'You' : 'Berry';
        const rightName = s.mode === 'cpu' ? 'Computer' : 'Lime';
        const scorer = ev.winner === 0 ? leftName : rightName;
        setLive(`${scorer} scored. ${ev.scores[0]} to ${ev.scores[1]}.`);
      } else if (ev.type === 'match_over') {
        overAtRef.current = performance.now();
        const prevBest = bestRallyBeforeRef.current;
        newBestRallyRef.current = ev.bestRally > prevBest;
        const wonCpu = s.mode === 'cpu' && ev.winner === 0;
        statsRef.current = {
          wins: statsRef.current.wins + (wonCpu ? 1 : 0),
          bestRally: Math.max(prevBest, ev.bestRally),
        };
        saveStats(statsRef.current);
        setLive(`Match over. Score ${ev.scores[0]} to ${ev.scores[1]}. Longest rally ${ev.bestRally} hits.`);
      }
    }

    events.length = 0;
    sync();
  }, [prefs.muted, sync]);

  const again = useCallback(() => {
    if (performance.now() - overAtRef.current < AGAIN_DELAY_MS) return;
    const s = gameRef.current!;
    bestRallyBeforeRef.current = statsRef.current.bestRally;
    newBestRallyRef.current = false;
    clearFx(fxRef.current);
    resetInput();
    restartMatch(s, touch ? { mode: 'cpu' } : undefined);
    sync();
    draw();
    canvasRef.current?.focus({ preventScroll: true });
  }, [draw, resetInput, sync, touch]);

  // Phone touch mode strictly plays vs CPU.
  useEffect(() => {
    const s = gameRef.current!;
    if (touch && s.mode !== 'cpu') {
      clearFx(fxRef.current);
      resetInput();
      restartMatch(s, { mode: 'cpu' });
      sync();
      draw();
    }
  }, [touch, resetInput, sync, draw]);

  // Fit 900:500 court cleanly across 320x568, 390x844, 844x390 and desktop windows.
  useLayoutEffect(() => {
    const root = rootRef.current;
    const bar = barRef.current;
    const canvas = canvasRef.current;
    if (!root || !bar || !canvas) return;

    const fit = () => {
      const w = root.clientWidth;
      const h = root.clientHeight;
      if (!w || !h) return;
      const short = h < 440 && w > h * 1.3;
      setSide(short);
      root.toggleAttribute('data-side', short);

      const barH = bar.offsetHeight;
      const leftW = short && touch ? (leftCtrlRef.current?.offsetWidth ?? 116) : 0;
      const rightW = short && touch ? (rightCtrlRef.current?.offsetWidth ?? 104) : 0;
      const deckH = !short ? (deckRef.current?.offsetHeight ?? 0) : 0;

      const roomW = Math.max(120, w - leftW - rightW);
      const roomH = Math.max(90, h - barH - deckH);
      const scale = Math.max(0.1, Math.min(roomW / WORLD_W, roomH / WORLD_H));
      const cssW = Math.floor(WORLD_W * scale);
      const cssH = Math.floor(WORLD_H * scale);
      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssH}px`;

      const dpr = canvasDpr(canvas);
      const pw = Math.max(1, Math.round(cssW * dpr));
      const ph = Math.max(1, Math.round(cssH * dpr));
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
      draw();
    };

    fit();
    if (typeof ResizeObserver === 'undefined') return;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(fit);
    });
    ro.observe(root);
    ro.observe(bar);
    if (deckRef.current) ro.observe(deckRef.current);
    if (leftCtrlRef.current) ro.observe(leftCtrlRef.current);
    if (rightCtrlRef.current) ro.observe(rightCtrlRef.current);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [draw, side, touch]);

  useGameLoop((dt) => {
    const s = gameRef.current!;
    if (touch) {
      const moveVal = movePointerRef.current?.value ?? 0;
      const jumpHeld = jumpPointerRef.current !== null;
      setPlayerInput(s, 0, moveVal, jumpHeld);
    } else {
      const k = keysRef.current;
      if (s.mode === 'cpu') {
        const move = (k.d || k.right ? 1 : 0) - (k.a || k.left ? 1 : 0);
        const jump = k.w || k.up || k.space;
        setPlayerInput(s, 0, move, jump);
      } else {
        setPlayerInput(s, 0, (k.d ? 1 : 0) - (k.a ? 1 : 0), k.w);
        setPlayerInput(s, 1, (k.right ? 1 : 0) - (k.left ? 1 : 0), k.up);
      }
    }

    step(s, dt, eventsRef.current);
    stepFx(fxRef.current, dt, prefs.reducedMotion);
    if (eventsRef.current.length) flush();
    else sync();
    draw();
  }, active);

  useEffect(() => {
    if (!active) {
      resetInput();
      return;
    }
    if (!touch) {
      canvasRef.current?.focus({ preventScroll: true });
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || !ownsShortcut(e, canvasRef.current)) return;
      const s = gameRef.current!;
      const c = e.code;

      if (c === 'ArrowLeft') {
        e.preventDefault();
        keysRef.current.left = true;
      } else if (c === 'ArrowRight') {
        e.preventDefault();
        keysRef.current.right = true;
      } else if (c === 'ArrowUp') {
        e.preventDefault();
        keysRef.current.up = true;
      } else if (c === 'KeyA') {
        keysRef.current.a = true;
      } else if (c === 'KeyD') {
        keysRef.current.d = true;
      } else if (c === 'KeyW') {
        keysRef.current.w = true;
      } else if (c === 'Space') {
        e.preventDefault();
        if (s.phase === 'match_over') {
          if (!e.repeat) again();
        } else {
          keysRef.current.space = true;
        }
      } else if (c === 'Enter' && s.phase === 'match_over' && !e.repeat) {
        e.preventDefault();
        again();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const c = e.code;
      if (c === 'ArrowLeft') keysRef.current.left = false;
      else if (c === 'ArrowRight') keysRef.current.right = false;
      else if (c === 'ArrowUp') keysRef.current.up = false;
      else if (c === 'KeyA') keysRef.current.a = false;
      else if (c === 'KeyD') keysRef.current.d = false;
      else if (c === 'KeyW') keysRef.current.w = false;
      else if (c === 'Space') keysRef.current.space = false;
    };

    const onBlur = () => resetInput();

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [active, again, resetInput, touch]);

  useEffect(() => {
    if (hud.phase !== 'match_over' || !active) return;
    const t = window.setTimeout(() => againRef.current?.focus({ preventScroll: true }), AGAIN_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [hud.phase, active]);

  const switchMode = () => {
    if (touch) return;
    const s = gameRef.current!;
    const nextMode: GameMode = s.mode === 'cpu' ? 'pvp' : 'cpu';
    clearFx(fxRef.current);
    resetInput();
    bestRallyBeforeRef.current = statsRef.current.bestRally;
    newBestRallyRef.current = false;
    restartMatch(s, { mode: nextMode });
    sync();
    draw();
    canvasRef.current?.focus({ preventScroll: true });
  };

  const cycleCpu = () => {
    const s = gameRef.current!;
    const nextLevel = NEXT_CPU[s.cpuLevel];
    clearFx(fxRef.current);
    resetInput();
    bestRallyBeforeRef.current = statsRef.current.bestRally;
    newBestRallyRef.current = false;
    restartMatch(s, { cpuLevel: nextLevel });
    sync();
    draw();
    if (!touch) canvasRef.current?.focus({ preventScroll: true });
  };

  const onMoveDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!active) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const val = computeMoveFromPad(e.currentTarget, e.clientX);
    movePointerRef.current = { pointerId: e.pointerId, value: val };
    updatePadVisual(val, true);
  };

  const onMoveMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!active || movePointerRef.current?.pointerId !== e.pointerId) return;
    const val = computeMoveFromPad(e.currentTarget, e.clientX);
    movePointerRef.current.value = val;
    updatePadVisual(val, true);
  };

  const onMoveUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (movePointerRef.current?.pointerId !== e.pointerId) return;
    movePointerRef.current = null;
    updatePadVisual(0, false);
  };

  const onJumpDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!active) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    jumpPointerRef.current = e.pointerId;
    e.currentTarget.setAttribute('data-held', '');
  };

  const onJumpUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (jumpPointerRef.current !== e.pointerId) return;
    jumpPointerRef.current = null;
    e.currentTarget.removeAttribute('data-held');
  };

  const leftName = hud.mode === 'cpu' ? 'You' : 'Berry';
  const rightName = hud.mode === 'cpu' ? 'CPU' : 'Lime';
  const winnerHeadline = hud.mode === 'cpu'
    ? (hud.matchWinner === 0 ? 'You win' : 'Computer wins')
    : (hud.matchWinner === 0 ? 'Berry wins' : 'Lime wins');

  const movePadNode = (
    <div
      ref={movePadRef}
      className="jellyvolley__movepad"
      role="group"
      aria-label="Move left or right"
      onPointerDown={onMoveDown}
      onPointerMove={onMoveMove}
      onPointerUp={onMoveUp}
      onPointerCancel={onMoveUp}
      onLostPointerCapture={onMoveUp}
    >
      <span className="jellyvolley__arrow jellyvolley__arrow--left" aria-hidden="true">◀</span>
      <span className="jellyvolley__track" aria-hidden="true">
        <span className="jellyvolley__thumb" />
      </span>
      <span className="jellyvolley__arrow jellyvolley__arrow--right" aria-hidden="true">▶</span>
    </div>
  );

  const jumpBtnNode = (
    <button
      ref={jumpBtnRef}
      type="button"
      className="jellyvolley__jumpbtn"
      aria-label="Jump"
      onPointerDown={onJumpDown}
      onPointerUp={onJumpUp}
      onPointerCancel={onJumpUp}
      onLostPointerCapture={onJumpUp}
    >
      Jump
    </button>
  );

  return (
    <div ref={rootRef} className="jellyvolley" data-active={active || undefined}>
      <header ref={barRef} className="jellyvolley__bar">
        <div className="jellyvolley__bar-left">
          {!touch && (
            <button
              type="button"
              className="jellyvolley__pill"
              onClick={switchMode}
              title="Switch between 1 Player and 2 Player"
              aria-label={hud.mode === 'cpu' ? 'One player mode. Switch to two players' : 'Two player mode. Switch to one player'}
            >
              {hud.mode === 'cpu' ? '1P' : '2P'}
            </button>
          )}
          {hud.mode === 'cpu' && (
            <button
              type="button"
              className="jellyvolley__pill"
              onClick={cycleCpu}
              title={touch ? undefined : 'Change computer skill'}
              aria-label={`Computer level ${CPU_LABELS[hud.cpuLevel]}`}
            >
              {CPU_LABELS[hud.cpuLevel]}
            </button>
          )}
        </div>

        <div
          className="jellyvolley__board"
          aria-label={`Score: ${leftName} ${hud.score0}, ${rightName} ${hud.score1} of ${POINTS_TO_WIN}`}
        >
          <span className="jellyvolley__side jellyvolley__side--left">
            <i className="jellyvolley__dot jellyvolley__dot--berry" aria-hidden="true" />
            <span className="jellyvolley__name">{leftName}</span>
            <i
              className="jellyvolley__serve"
              data-on={hud.server === 0 || undefined}
              title={hud.server === 0 ? 'Serving' : undefined}
              aria-hidden="true"
            />
            <b className="jellyvolley__pts">{hud.score0}</b>
          </span>

          <span className="jellyvolley__sep" aria-hidden="true">–</span>

          <span className="jellyvolley__side jellyvolley__side--right">
            <b className="jellyvolley__pts">{hud.score1}</b>
            <i
              className="jellyvolley__serve"
              data-on={hud.server === 1 || undefined}
              title={hud.server === 1 ? 'Serving' : undefined}
              aria-hidden="true"
            />
            <span className="jellyvolley__name">{rightName}</span>
            <i className="jellyvolley__dot jellyvolley__dot--lime" aria-hidden="true" />
          </span>
        </div>

        <div className="jellyvolley__bar-right">
          <span className="jellyvolley__rally" aria-label={`Rally ${hud.rallyHits} hits`}>
            {hud.rallyHits > 0 ? `Rally ${hud.rallyHits}` : `First to ${POINTS_TO_WIN}`}
          </span>
        </div>
      </header>

      <div className="jellyvolley__main">
        {touch && side && (
          <div ref={leftCtrlRef} className="jellyvolley__side-left">
            {movePadNode}
          </div>
        )}

        <div className="jellyvolley__stage">
          <div className="jellyvolley__field">
            <canvas
              ref={canvasRef}
              className="jellyvolley__canvas"
              tabIndex={touch ? -1 : 0}
              role="application"
              aria-label={touch
                ? 'Sunlit school-yard court. Use the move pad and jump button outside the court to play.'
                : 'Sunlit school-yard court. Move with Left and Right or A and D, and jump with Up, W, or Space.'}
              onPointerDown={() => {
                if (!touch) canvasRef.current?.focus({ preventScroll: true });
              }}
            />

            {!active && hud.phase !== 'match_over' && (
              <div className="jellyvolley__paused">
                <strong>Paused</strong>
                <span>{touch ? 'Tap to carry on' : 'Click to carry on'}</span>
              </div>
            )}
          </div>
        </div>

        {touch && side && (
          <div ref={rightCtrlRef} className="jellyvolley__side-right">
            {jumpBtnNode}
          </div>
        )}
      </div>

      {touch && !side && (
        <div ref={deckRef} className="jellyvolley__deck">
          {movePadNode}
          {jumpBtnNode}
        </div>
      )}

      {!touch && !side && (
        <div ref={deckRef} className="jellyvolley__keystrip">
          {hud.mode === 'cpu'
            ? 'Move: Arrows or A / D · Jump: Up, W or Space'
            : 'Berry: A / D + W · Lime: Arrows + Up'}
        </div>
      )}

      {hud.phase === 'match_over' && (
        <div className="jellyvolley__over">
          <div className="jellyvolley__card" role="dialog" aria-label="Match over">
            <h2>{winnerHeadline}</h2>
            <p className="jellyvolley__final">{hud.score0} – {hud.score1}</p>
            <p className="jellyvolley__stat">
              Longest rally: <strong>{hud.bestRally} {hud.bestRally === 1 ? 'hit' : 'hits'}</strong>
            </p>
            {hud.bestRally > 0 && (
              <p className="jellyvolley__best">
                {newBestRallyRef.current ? 'New best rally' : `Best rally: ${statsRef.current.bestRally}`}
              </p>
            )}
            <button ref={againRef} type="button" className="jellyvolley__again" onClick={again}>
              Again
            </button>
          </div>
        </div>
      )}

      <div className="sr-only" aria-live="polite">{live}</div>
    </div>
  );
}
