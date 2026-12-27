// GRAINS — tactile pixel-terrarium and falling-sand lab for DominikOS.
// Pure-canvas blit from ./engine's Uint32Array buffer via a single reusable offscreen ImageData.
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { AppProps } from '../../types';
import { useOSStore } from '../../store/osStore';
import { ownsShortcut, useProgramVisible } from '../../hooks/useProgramVisible';
import { useGameLoop } from '../../hooks/useGameLoop';
import { canvasDpr } from '../../hooks/canvasDpr';
import { toggleGameFullscreen } from '../../hooks/useFullscreen';
import { useSystem } from '../../context/SystemContext';
import { tone, sweep, noise } from '../../sound';
import {
  GRID_W,
  GRID_H,
  MAT,
  MAT_COUNT,
  MAT_INFO,
  SCENES,
  newGame,
  restart,
  step,
  renderToBuffer,
  paintStroke,
  pushUndo,
  undo,
  clear,
  type GrainsEvent,
  type GrainsEventType,
  type GrainsState,
  type MaterialId,
  type SceneId,
} from './engine';
import './grains.css';

const STORAGE_KEY = 'dmos.v1.grains';
const STEP_DT = 1 / 60;
const SFX_COOLDOWN_MS = 90;
const SHAKE_DUR_S = 0.14;
const BRUSH_SIZES = [1, 3, 6, 12, 20] as const;
type BrushSize = (typeof BRUSH_SIZES)[number];

const SCENE_LABELS: Record<SceneId, string> = {
  volcano: 'Volcano',
  alchemy: 'Alchemy',
  garden: 'Garden',
  fireice: 'Fire & Ice',
};

interface SavedPrefs {
  scene: SceneId;
  brush: BrushSize;
  mat: MaterialId;
}

const VALID_SCENES = new Set<string>(SCENES.map((s) => s.id));
const VALID_BRUSHES = new Set<number>(BRUSH_SIZES);

function loadPrefs(): SavedPrefs {
  const fallback: SavedPrefs = { scene: 'volcano', brush: 6, mat: MAT.SAND };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<SavedPrefs>;
    const scene =
      typeof parsed.scene === 'string' && VALID_SCENES.has(parsed.scene)
        ? (parsed.scene as SceneId)
        : fallback.scene;
    const brush =
      typeof parsed.brush === 'number' && VALID_BRUSHES.has(parsed.brush)
        ? (parsed.brush as BrushSize)
        : fallback.brush;
    const mat =
      typeof parsed.mat === 'number' &&
      Number.isInteger(parsed.mat) &&
      parsed.mat >= 0 &&
      parsed.mat < MAT_COUNT
        ? (parsed.mat as MaterialId)
        : fallback.mat;
    return { scene, brush, mat };
  } catch {
    return fallback;
  }
}

function savePrefs(prefs: SavedPrefs): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    /* localStorage unavailable */
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function isPourable(mat: MaterialId): boolean {
  return (
    mat !== MAT.EMPTY &&
    mat !== MAT.WALL &&
    mat !== MAT.WOOD &&
    mat !== MAT.ICE &&
    mat !== MAT.STONE &&
    mat !== MAT.PLANT
  );
}

function brushDotDiameter(size: BrushSize): number {
  switch (size) {
    case 1:
      return 3;
    case 3:
      return 5;
    case 6:
      return 7;
    case 12:
      return 9;
    case 20:
      return 11;
  }
}

function clientToGrid(
  canvas: HTMLCanvasElement,
  clientX: number,
  clientY: number,
): { gx: number; gy: number; inside: boolean } {
  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    return { gx: 0, gy: 0, inside: false };
  }
  const scale = Math.min(rect.width / GRID_W, rect.height / GRID_H);
  const drawW = GRID_W * scale;
  const drawH = GRID_H * scale;
  const ox = (rect.width - drawW) / 2;
  const oy = (rect.height - drawH) / 2;
  const gx = Math.floor((clientX - rect.left - ox) / scale);
  const gy = Math.floor((clientY - rect.top - oy) / scale);
  const inside = gx >= 0 && gx < GRID_W && gy >= 0 && gy < GRID_H;
  return { gx, gy, inside };
}

interface OffscreenBlit {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  imgData: ImageData;
  u32: Uint32Array;
}

interface ActiveStroke {
  pointerId: number;
  prevX: number;
  prevY: number;
  mat: MaterialId;
}

/* ------------------------------ SVG glyphs -------------------------------- */

function PlayGlyph(): JSX.Element {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
      <polygon points="3,2 10,6 3,10" fill="currentColor" />
    </svg>
  );
}

function PauseGlyph(): JSX.Element {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
      <rect x="2.5" y="2" width="2.5" height="8" fill="currentColor" />
      <rect x="7" y="2" width="2.5" height="8" fill="currentColor" />
    </svg>
  );
}

function StepGlyph(): JSX.Element {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
      <polygon points="2,2 8,6 2,10" fill="currentColor" />
      <rect x="8.5" y="2" width="1.8" height="8" fill="currentColor" />
    </svg>
  );
}

function UndoGlyph(): JSX.Element {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
      <path
        d="M4.5 3L2 5.5L4.5 8M2.5 5.5H7.2C8.9 5.5 10 6.5 10 8C10 9.1 9.2 9.8 8 10"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ResetGlyph(): JSX.Element {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
      <path
        d="M9.5 4.2A4 4 0 1 0 10 6.5M9.8 2V4.5H7.3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ClearGlyph(): JSX.Element {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
      <path
        d="M2.5 3.5H9.5M4.5 3.5V2.2H7.5V3.5M3.5 3.5L4 9.8H8L8.5 3.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function FullscreenGlyph(): JSX.Element {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
      <path
        d="M2 4.5V2H4.5M7.5 2H10V4.5M10 7.5V10H7.5M4.5 10H2V7.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CloseGlyph(): JSX.Element {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <path
        d="M2.2 2.2L7.8 7.8M7.8 2.2L2.2 7.8"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

/* ------------------------------- component -------------------------------- */

export default function GrainsApp({ windowId, focused }: AppProps) {
  const initialRef = useRef<SavedPrefs | null>(null);
  if (!initialRef.current) initialRef.current = loadPrefs();
  const initial = initialRef.current;

  const [scene, setScene] = useState<SceneId>(initial.scene);
  const [mat, setMat] = useState<MaterialId>(initial.mat);
  const [brush, setBrush] = useState<BrushSize>(initial.brush);
  const [paused, setPaused] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const [hintDismissed, setHintDismissed] = useState(false);
  const [liveMsg, setLiveMsg] = useState(
    () => `${SCENE_LABELS[initial.scene]} scene running. Pick a material and drag to paint.`,
  );

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const offscreenRef = useRef<OffscreenBlit | null>(null);

  const gameRef = useRef<GrainsState | null>(null);
  if (!gameRef.current) {
    gameRef.current = newGame(undefined, initial.scene);
  }

  const eventsRef = useRef<GrainsEvent[]>([]);
  const accRef = useRef(0);
  const shakeRef = useRef(0);
  const strokeRef = useRef<ActiveStroke | null>(null);
  const hoverRef = useRef({ gx: -1, gy: -1, visible: false });
  const sfxAtRef = useRef<Record<GrainsEventType, number>>({
    sizzle: -1000,
    explode: -1000,
    fizz: -1000,
    ignite: -1000,
    sprout: -1000,
    dissolve: -1000,
  });

  const visible = useProgramVisible();
  const minimized = useOSStore((st) => st.windows[windowId]?.state === 'minimized');
  const { prefs, input } = useSystem();
  const touch = input === 'touch';
  const active = focused && visible && !minimized;

  const activeRef = useRef(active);
  activeRef.current = active;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const matRef = useRef(mat);
  matRef.current = mat;
  const brushRef = useRef(brush);
  brushRef.current = brush;
  const sceneRef = useRef(scene);
  sceneRef.current = scene;
  const mutedRef = useRef(prefs.muted);
  mutedRef.current = prefs.muted;
  const reducedMotionRef = useRef(prefs.reducedMotion);
  reducedMotionRef.current = prefs.reducedMotion;

  useEffect(() => {
    savePrefs({ scene, brush, mat });
  }, [scene, brush, mat]);

  const ensureOffscreen = useCallback((): OffscreenBlit | null => {
    if (offscreenRef.current) return offscreenRef.current;
    const c = document.createElement('canvas');
    c.width = GRID_W;
    c.height = GRID_H;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    const imgData = ctx.createImageData(GRID_W, GRID_H);
    const u32 = new Uint32Array(imgData.data.buffer);
    offscreenRef.current = { canvas: c, ctx, imgData, u32 };
    return offscreenRef.current;
  }, []);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const s = gameRef.current;
    if (!canvas || !s) return;
    const ctx = canvas.getContext('2d');
    const off = ensureOffscreen();
    if (!ctx || !off) return;

    const dpr = canvasDpr(canvas);
    const cw = canvas.clientWidth;
    const ch = canvas.clientHeight;
    if (cw <= 0 || ch <= 0) return;

    const targetW = Math.max(1, Math.round(cw * dpr));
    const targetH = Math.max(1, Math.round(ch * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    renderToBuffer(s, !reducedMotionRef.current);
    off.u32.set(s.pixels);
    off.ctx.putImageData(off.imgData, 0, 0);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0e1118';
    ctx.fillRect(0, 0, targetW, targetH);

    const scale = Math.min(targetW / GRID_W, targetH / GRID_H);
    const drawW = GRID_W * scale;
    const drawH = GRID_H * scale;
    let drawX = (targetW - drawW) / 2;
    let drawY = (targetH - drawH) / 2;

    if (shakeRef.current > 0 && !reducedMotionRef.current) {
      const amp = (shakeRef.current / SHAKE_DUR_S) * 2.5 * dpr;
      drawX += (Math.random() - 0.5) * amp;
      drawY += (Math.random() - 0.5) * amp;
    }

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(off.canvas, drawX, drawY, drawW, drawH);

    ctx.strokeStyle = '#2e3748';
    ctx.lineWidth = Math.max(1, dpr);
    ctx.strokeRect(
      Math.round(drawX) + 0.5,
      Math.round(drawY) + 0.5,
      Math.max(1, Math.round(drawW) - 1),
      Math.max(1, Math.round(drawH) - 1),
    );

    const hover = hoverRef.current;
    if (hover.visible && activeRef.current && hover.gx >= 0 && hover.gx < GRID_W && hover.gy >= 0 && hover.gy < GRID_H) {
      const cx = drawX + (hover.gx + 0.5) * scale;
      const cy = drawY + (hover.gy + 0.5) * scale;
      const radiusPx = (brushRef.current + 0.5) * scale;
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, radiusPx, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.lineWidth = Math.max(2, dpr * 1.6);
      ctx.stroke();
      ctx.strokeStyle = matRef.current === MAT.EMPTY ? '#ff8a8a' : '#ffffff';
      ctx.lineWidth = Math.max(1, dpr);
      ctx.stroke();
      ctx.restore();
    }
  }, [ensureOffscreen]);

  const handleEvents = useCallback((events: readonly GrainsEvent[]) => {
    const now = performance.now();
    const times = sfxAtRef.current;
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.type === 'explode' && !reducedMotionRef.current) {
        shakeRef.current = SHAKE_DUR_S;
      }
      if (mutedRef.current) continue;
      if (now - times[ev.type] < SFX_COOLDOWN_MS) continue;
      times[ev.type] = now;
      switch (ev.type) {
        case 'sizzle':
          noise(0, 0.08, 0.032, 3400, 'bandpass', 2.4);
          break;
        case 'explode':
          noise(0, 0.15, 0.085, 420, 'lowpass', 0.9);
          sweep(0, 140, 38, 0.13, 0.075, 'triangle');
          break;
        case 'fizz':
          noise(0, 0.045, 0.025, 4200, 'highpass', 1.4);
          break;
        case 'ignite':
          noise(0, 0.06, 0.028, 1800, 'bandpass', 3.0);
          break;
        case 'sprout':
          tone(0, 680, 0.055, 0.022, 'sine');
          break;
        case 'dissolve':
          sweep(0, 920, 540, 0.045, 0.018, 'sine');
          break;
      }
    }
  }, []);

  const syncUndo = useCallback(() => {
    const s = gameRef.current;
    setCanUndo(!!s && s.undoStack.length > 0);
  }, []);

  const doStepOnce = useCallback(() => {
    const s = gameRef.current;
    if (!s) return;
    if (!pausedRef.current) {
      pausedRef.current = true;
      setPaused(true);
    }
    eventsRef.current.length = 0;
    step(s, eventsRef.current);
    if (eventsRef.current.length > 0) handleEvents(eventsRef.current);
    draw();
    setLiveMsg(`Stepped to tick ${s.tick}.`);
  }, [draw, handleEvents]);

  const doUndo = useCallback(() => {
    const s = gameRef.current;
    if (!s) return;
    if (undo(s)) {
      syncUndo();
      draw();
      setLiveMsg('Undid last stroke.');
    }
  }, [draw, syncUndo]);

  const doClear = useCallback(() => {
    const s = gameRef.current;
    if (!s) return;
    clear(s);
    syncUndo();
    draw();
    setLiveMsg('Cleared canvas.');
  }, [draw, syncUndo]);

  const doLoadScene = useCallback(
    (id: SceneId) => {
      const s = gameRef.current;
      if (!s) return;
      restart(s, undefined, id);
      accRef.current = 0;
      shakeRef.current = 0;
      setScene(id);
      syncUndo();
      draw();
      setLiveMsg(`Loaded ${SCENE_LABELS[id]} scene.`);
    },
    [draw, syncUndo],
  );

  const togglePause = useCallback(() => {
    setPaused((prev) => {
      const next = !prev;
      pausedRef.current = next;
      setLiveMsg(next ? 'Simulation paused.' : 'Simulation running.');
      return next;
    });
  }, []);

  const changeBrush = useCallback((delta: number) => {
    setBrush((prev) => {
      const idx = BRUSH_SIZES.indexOf(prev);
      const nextIdx = clamp(idx + delta, 0, BRUSH_SIZES.length - 1);
      const next = BRUSH_SIZES[nextIdx];
      brushRef.current = next;
      return next;
    });
  }, []);

  // Render immediately on mount and on container resize even when paused/unfocused.
  useEffect(() => {
    draw();
    const stage = stageRef.current;
    if (!stage || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      draw();
    });
    ro.observe(stage);
    return () => ro.disconnect();
  }, [draw]);

  // Redraw when active, tool selection, or reduced-motion changes while paused.
  useEffect(() => {
    if (!active) {
      strokeRef.current = null;
      hoverRef.current.visible = false;
    }
    draw();
  }, [active, brush, mat, prefs.reducedMotion, draw]);

  // Simulation loop gated on active (focused && visible && !minimized).
  useGameLoop((dt) => {
    const s = gameRef.current;
    if (!s) return;
    const isPaused = pausedRef.current;
    const hadShake = shakeRef.current > 0;
    if (!isPaused) {
      accRef.current = Math.min(accRef.current + dt, STEP_DT * 2);
      while (accRef.current >= STEP_DT) {
        accRef.current -= STEP_DT;
        const activeStroke = strokeRef.current;
        if (activeStroke && isPourable(activeStroke.mat)) {
          paintStroke(
            s,
            activeStroke.prevX,
            activeStroke.prevY,
            activeStroke.prevX,
            activeStroke.prevY,
            activeStroke.mat,
            brushRef.current,
          );
        }
        eventsRef.current.length = 0;
        step(s, eventsRef.current);
        if (eventsRef.current.length > 0) {
          handleEvents(eventsRef.current);
        }
      }
    }
    if (hadShake) {
      shakeRef.current = Math.max(0, shakeRef.current - dt);
    }
    if (!isPaused || hadShake) {
      draw();
    }
  }, active);

  // Keyboard shortcuts while window is active.
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!ownsShortcut(e, canvasRef.current)) return;
      if (e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      const key = e.key;
      const lower = key.toLowerCase();

      if (key === ' ') {
        e.preventDefault();
        if (e.repeat) return;
        togglePause();
        return;
      }
      if (key === '.') {
        e.preventDefault();
        doStepOnce();
        return;
      }
      if (key === '[') {
        e.preventDefault();
        changeBrush(-1);
        return;
      }
      if (key === ']') {
        e.preventDefault();
        changeBrush(1);
        return;
      }
      if (lower === 'z' && !e.shiftKey) {
        e.preventDefault();
        doUndo();
        return;
      }
      if (!e.ctrlKey && !e.metaKey) {
        if (lower === 'c') {
          e.preventDefault();
          doClear();
          return;
        }
        if (lower === 'r') {
          e.preventDefault();
          doLoadScene(sceneRef.current);
          return;
        }
        if (key >= '1' && key <= '9') {
          const m = Number(key) as MaterialId;
          setMat(m);
          matRef.current = m;
          return;
        }
        if (key === '0') {
          setMat(MAT.EMPTY);
          matRef.current = MAT.EMPTY;
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, changeBrush, doClear, doLoadScene, doStepOnce, doUndo, togglePause]);

  /* --------------------------- pointer painting --------------------------- */

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      const canvas = e.currentTarget;
      const s = gameRef.current;
      // One brush at a time: a second finger or a resting palm does not take the stroke over.
      if (!s || strokeRef.current) return;
      canvas.focus({ preventScroll: true });
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        /* ignore synthetic pointer errors */
      }

      const { gx, gy, inside } = clientToGrid(canvas, e.clientX, e.clientY);
      const cx = clamp(gx, -24, GRID_W + 24);
      const cy = clamp(gy, -24, GRID_H + 24);
      hoverRef.current = { gx, gy, visible: inside };

      const paintMat: MaterialId =
        e.button === 2 || (e.buttons & 2) !== 0 ? MAT.EMPTY : matRef.current;

      pushUndo(s);
      syncUndo();
      paintStroke(s, cx, cy, cx, cy, paintMat, brushRef.current);
      strokeRef.current = { pointerId: e.pointerId, prevX: cx, prevY: cy, mat: paintMat };

      setHintDismissed((prev) => (prev ? prev : true));
      draw();
    },
    [draw, syncUndo],
  );

  const onPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      const canvas = e.currentTarget;
      const s = gameRef.current;
      if (!s) return;
      const { gx, gy, inside } = clientToGrid(canvas, e.clientX, e.clientY);
      hoverRef.current = { gx, gy, visible: inside };

      const stroke = strokeRef.current;
      if (stroke && stroke.pointerId === e.pointerId) {
        const cx = clamp(gx, -24, GRID_W + 24);
        const cy = clamp(gy, -24, GRID_H + 24);
        paintStroke(s, stroke.prevX, stroke.prevY, cx, cy, stroke.mat, brushRef.current);
        stroke.prevX = cx;
        stroke.prevY = cy;
        draw();
      } else if (pausedRef.current) {
        draw();
      }
    },
    [draw],
  );

  const endStroke = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      const stroke = strokeRef.current;
      if (!stroke || stroke.pointerId !== e.pointerId) return;
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        /* ignore */
      }
      strokeRef.current = null;
    },
    [],
  );

  const onPointerLeave = useCallback(() => {
    hoverRef.current.visible = false;
    if (pausedRef.current) draw();
  }, [draw]);

  const onContextMenu = useCallback((e: ReactMouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
  }, []);

  const activeInfo = MAT_INFO[mat] ?? MAT_INFO[0];

  return (
    <div className="grains">
      <div className="grains__bar" role="toolbar" aria-label="Simulation controls">
        <div className="grains__group">
          <button
            type="button"
            className="grains__btn"
            aria-pressed={paused}
            title={paused ? 'Resume simulation (Space)' : 'Pause simulation (Space)'}
            onClick={togglePause}
          >
            {paused ? <PlayGlyph /> : <PauseGlyph />}
            <span>{paused ? 'Play' : 'Pause'}</span>
          </button>
          <button
            type="button"
            className="grains__btn grains__btn--icon"
            title="Single step (.)"
            aria-label="Single step"
            onClick={doStepOnce}
          >
            <StepGlyph />
          </button>
          <button
            type="button"
            className="grains__btn grains__btn--icon"
            title="Undo stroke (Ctrl+Z)"
            aria-label="Undo"
            disabled={!canUndo}
            onClick={doUndo}
          >
            <UndoGlyph />
          </button>
          <button
            type="button"
            className="grains__btn grains__btn--icon"
            title="Reset current scene (R)"
            aria-label="Reset scene"
            onClick={() => doLoadScene(scene)}
          >
            <ResetGlyph />
          </button>
          <button
            type="button"
            className="grains__btn grains__btn--icon"
            title="Clear canvas (C)"
            aria-label="Clear canvas"
            onClick={doClear}
          >
            <ClearGlyph />
          </button>
        </div>

        <span className="grains__sep" aria-hidden="true" />

        <div className="grains__group" role="group" aria-label="Starter scenes">
          {SCENES.map((sc) => (
            <button
              key={sc.id}
              type="button"
              className="grains__btn"
              aria-pressed={scene === sc.id}
              title={sc.tagline}
              onClick={() => doLoadScene(sc.id)}
            >
              {SCENE_LABELS[sc.id]}
            </button>
          ))}
        </div>

        <span className="grains__sep" aria-hidden="true" />

        <div className="grains__group" role="group" aria-label="Brush radius">
          <span className="grains__active-mat" title={`${activeInfo.name}: ${activeInfo.hint}`}>
            <span
              className={`grains__chip${mat === MAT.EMPTY ? ' grains__chip--erase' : ''}`}
              style={{ backgroundColor: activeInfo.swatch }}
              aria-hidden="true"
            />
            <span>{activeInfo.name}</span>
            <span className="grains__brush-dot-wrap" aria-hidden="true">
              <span
                className="grains__brush-dot"
                style={{
                  width: `${brushDotDiameter(brush)}px`,
                  height: `${brushDotDiameter(brush)}px`,
                }}
              />
            </span>
          </span>
          {BRUSH_SIZES.map((sz) => (
            <button
              key={sz}
              type="button"
              className="grains__btn grains__btn--size"
              aria-pressed={brush === sz}
              title={`Brush radius ${sz} ([ / ])`}
              onClick={() => {
                setBrush(sz);
                brushRef.current = sz;
              }}
            >
              {sz}
            </button>
          ))}
        </div>

        <span className="grains__bar-spacer" />

        <button
          type="button"
          className="grains__btn grains__btn--icon"
          title="Toggle full screen"
          aria-label="Toggle full screen"
          onClick={(e) => {
            const host = e.currentTarget.closest('.win, .mwin') as HTMLElement | null;
            if (host) toggleGameFullscreen(host);
          }}
        >
          <FullscreenGlyph />
        </button>
      </div>

      <div className="grains__body">
        <div ref={stageRef} className="grains__stage">
          <canvas
            ref={canvasRef}
            className="grains__canvas"
            tabIndex={0}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endStroke}
            onPointerCancel={endStroke}
            onPointerLeave={onPointerLeave}
            onContextMenu={onContextMenu}
            aria-label={
              touch
                ? 'Grains falling-sand canvas. Drag to paint the chosen material.'
                : 'Grains falling-sand canvas. Drag to paint the active material; right-click to erase.'
            }
          />

          <div className="grains__toast" data-hidden={hintDismissed}>
            <span>Pick a material and paint — drag on the canvas</span>
            <button
              type="button"
              className="grains__toast-close"
              aria-label="Dismiss hint"
              onClick={() => setHintDismissed(true)}
            >
              <CloseGlyph />
            </button>
          </div>

          {!active && (
            <div className="grains__paused">
              <strong>PAUSED</strong>
              <span>{touch ? 'Tap to resume' : 'Click the window to resume'}</span>
            </div>
          )}
        </div>

        <aside className="grains__panel" aria-label="Material palette">
          <div className="grains__swatches" role="group" aria-label="Materials">
            {MAT_INFO.map((m) => (
              <button
                key={m.id}
                type="button"
                className="grains__swatch"
                aria-pressed={mat === m.id}
                title={m.hint}
                onClick={() => {
                  setMat(m.id);
                  matRef.current = m.id;
                }}
              >
                <span
                  className={`grains__chip${m.id === MAT.EMPTY ? ' grains__chip--erase' : ''}`}
                  style={{ backgroundColor: m.swatch }}
                  aria-hidden="true"
                />
                <span className="grains__swatch-name">{m.name}</span>
              </button>
            ))}
          </div>

          <div className="grains__hintbox">
            <strong>{activeInfo.name}:</strong> {activeInfo.hint}
          </div>

          <p className="grains__keys">
            Space pause · . step · [ ] size · Z undo · R reset · C clear · 1-9 mat
          </p>
        </aside>
      </div>

      <div className="sr-only" aria-live="polite">
        {liveMsg}
      </div>
    </div>
  );
}
