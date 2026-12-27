// SLED LINES — drafting-paper sled physics sketchbook for DominikOS.
// Pure-canvas 2D rendering over ./engine with frustum culling, batched strokes by line kind,
// zero per-frame allocations in step/draw, touch pinch-zoom/pan, and URL hash sharing.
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
  createState,
  loadTrack,
  resetToFlag,
  play,
  stop,
  addLine,
  eraseAt,
  undo,
  redo,
  clearTrack,
  step,
  stepFixed,
  rideEnd,
  riderCenter,
  encodeTrack,
  decodeTrack,
  type GameEvent,
  type LineKind,
  type Mode,
  type SledState,
  type TrackSnapshot,
} from './engine';
import { TRACKS, getBuiltinTrack } from './tracks';
import './sledlines.css';

const STORAGE_KEY = 'dmos.v1.sledlines';
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 3.0;
const MIN_SEG_WORLD = 12;
const FINAL_SEG_WORLD = 3.5;
const ERASE_PX_RADIUS = 14;
const DRAW_SFX_MS = 75;
// The first ride opens already rolling, so the boost and the jump come within two seconds.
const HEAD_START_STEPS = 56;
// A second finger this soon means a pinch, so the line the first one started is taken back.
const PINCH_GRACE_MS = 250;
const MAX_FX = 28;

type Tool = 'draw' | 'boost' | 'scenery' | 'erase' | 'pan';

interface SavedPayload {
  code: string;
}

interface FxParticle {
  active: boolean;
  kind: 0 | 1; // 0 = dust puff, 1 = impact star
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  rot: number;
  vrot: number;
  size: number;
}

interface CameraState {
  x: number;
  y: number;
  zoom: number;
  targetX: number;
  targetY: number;
  hasTarget: boolean;
  shake: number;
}

interface TouchPt {
  id: number;
  x: number;
  y: number;
}

interface GestureState {
  kind: 'none' | 'draw' | 'erase' | 'pan' | 'pinch';
  pointerId: number;
  toolKind: LineKind;
  undoPushed: boolean;
  anchorX: number;
  anchorY: number;
  currX: number;
  currY: number;
  startedAt: number;
  panStartCssX: number;
  panStartCssY: number;
  panStartCamX: number;
  panStartCamY: number;
  pinchDist0: number;
  pinchZoom0: number;
  pinchWorldX: number;
  pinchWorldY: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function toolLineKind(tool: Tool): LineKind {
  if (tool === 'boost') return 1;
  if (tool === 'scenery') return 2;
  return 0;
}

function loadSavedSnapshot(): TrackSnapshot | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedPayload>;
    if (typeof parsed.code !== 'string') return null;
    return decodeTrack(parsed.code);
  } catch {
    return null;
  }
}

function saveSnapshot(state: SledState): boolean {
  try {
    const code = encodeTrack(state);
    const payload: SavedPayload = { code };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

function readHashSnapshot(): TrackSnapshot | null {
  try {
    const hash = window.location.hash;
    if (!hash || !hash.startsWith('#sled=')) return null;
    return decodeTrack(hash);
  } catch {
    return null;
  }
}

function createInitialGame(): { state: SledState; trackChoice: string } {
  const shared = readHashSnapshot();
  if (shared) {
    return {
      state: createState({ ...shared, id: 'shared', autoPlay: true }),
      trackChoice: 'shared',
    };
  }
  const first = TRACKS[0];
  const state = createState({ ...first, id: first.id, autoPlay: true });
  for (let i = 0; i < HEAD_START_STEPS; i++) stepFixed(state);
  return { state, trackChoice: first.id };
}

function createFxPool(): FxParticle[] {
  const pool: FxParticle[] = new Array(MAX_FX);
  for (let i = 0; i < MAX_FX; i++) {
    pool[i] = {
      active: false,
      kind: 0,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      life: 0,
      maxLife: 1,
      rot: 0,
      vrot: 0,
      size: 2,
    };
  }
  return pool;
}

function spawnFx(
  pool: FxParticle[],
  kind: 0 | 1,
  x: number,
  y: number,
  vx: number,
  vy: number,
  maxLife: number,
  size: number,
  rot: number,
  vrot: number,
): void {
  for (let i = 0; i < pool.length; i++) {
    const p = pool[i];
    if (!p.active) {
      p.active = true;
      p.kind = kind;
      p.x = x;
      p.y = y;
      p.vx = vx;
      p.vy = vy;
      p.life = maxLife;
      p.maxLife = maxLife;
      p.size = size;
      p.rot = rot;
      p.vrot = vrot;
      return;
    }
  }
}

/* ------------------------------ SVG glyphs -------------------------------- */

function PlayGlyph() {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
      <polygon points="3,2 10,6 3,10" fill="currentColor" />
    </svg>
  );
}

function StopGlyph() {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
      <rect x="2.5" y="2.5" width="7" height="7" fill="currentColor" />
    </svg>
  );
}

function FlagGlyph() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M3 10.5V1.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <polygon points="3.5,2 10,4.3 3.5,6.6" fill="#d9402a" />
    </svg>
  );
}

function TrackGlyph() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M2 9.5C4.5 9.5 6.5 3.5 10 2.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function BoostGlyph() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M1.8 8.5L9.5 3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M6.4 2.8L9.8 3.3L8.8 6.6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SceneryGlyph() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M2 9L5.2 3.2L8.2 9M6.8 6.8L8.8 4L10.5 9" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="2 1.4" />
    </svg>
  );
}

function EraserGlyph() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M5.5 2.5L9.8 6.8L6.6 10H3.2L1.8 8.6L5.5 2.5Z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M3.6 6.2L7.2 9.6" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

function PanGlyph() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M6 1.5V10.5M1.5 6H10.5M6 1.5L4.5 3M6 1.5L7.5 3M6 10.5L4.5 9M6 10.5L7.5 9M1.5 6L3 4.5M1.5 6L3 7.5M10.5 6L9 4.5M10.5 6L9 7.5" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function UndoGlyph() {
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

function RedoGlyph() {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
      <path
        d="M7.5 3L10 5.5L7.5 8M9.5 5.5H4.8C3.1 5.5 2 6.5 2 8C2 9.1 2.8 9.8 4 10"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ClearGlyph() {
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

function ShareGlyph() {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
      <circle cx="9" cy="2.8" r="1.5" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <circle cx="3" cy="6" r="1.5" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <circle cx="9" cy="9.2" r="1.5" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <path d="M4.3 5.3L7.7 3.5M4.3 6.7L7.7 8.5" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

function FullscreenGlyph() {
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

function CloseGlyph() {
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

export default function SledLinesApp({ windowId, focused }: AppProps) {
  const initRef = useRef<{ state: SledState; trackChoice: string } | null>(null);
  if (!initRef.current) {
    initRef.current = createInitialGame();
  }

  const gameRef = useRef<SledState>(initRef.current.state);
  const startCenter = riderCenter(initRef.current.state);

  const camRef = useRef<CameraState>({
    x: startCenter.x + 80,
    y: startCenter.y + 30,
    zoom: 1.0,
    targetX: startCenter.x + 80,
    targetY: startCenter.y + 30,
    hasTarget: false,
    shake: 0,
  });

  const fxRef = useRef<FxParticle[]>(createFxPool());
  const eventsRef = useRef<GameEvent[]>([]);
  const animTimeRef = useRef(0);
  const hudSyncAccRef = useRef(0);
  const lastDrawSfxRef = useRef(-1000);
  const lastHashRef = useRef('');
  const shareTimerRef = useRef<number | null>(null);

  const touchesRef = useRef<TouchPt[]>([]);
  const gestureRef = useRef<GestureState>({
    kind: 'none',
    pointerId: -1,
    toolKind: 0,
    undoPushed: false,
    anchorX: 0,
    anchorY: 0,
    currX: 0,
    currY: 0,
    startedAt: 0,
    panStartCssX: 0,
    panStartCssY: 0,
    panStartCamX: 0,
    panStartCamY: 0,
    pinchDist0: 1,
    pinchZoom0: 1,
    pinchWorldX: 0,
    pinchWorldY: 0,
  });
  const hoverRef = useRef({ wx: 0, wy: 0, visible: false });
  const spaceHeldRef = useRef(false);
  const spaceDraggedRef = useRef(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const [mode, setMode] = useState<Mode>(() => gameRef.current.mode);
  const [tool, setTool] = useState<Tool>('draw');
  const [trackChoice, setTrackChoice] = useState<string>(initRef.current.trackChoice);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [lineCount, setLineCount] = useState(() => gameRef.current.lines.length);
  const [hasSaved, setHasSaved] = useState(() => loadSavedSnapshot() !== null);
  const [zoomPct, setZoomPct] = useState(100);
  const [panningCursor, setPanningCursor] = useState(false);
  const [hintDismissed, setHintDismissed] = useState(false);
  const [shareNote, setShareNote] = useState('');
  const [hud, setHud] = useState(() => ({
    speed: 0,
    dist: 0,
    mounted: true,
    end: null as ReturnType<typeof rideEnd>,
  }));
  const [liveMsg, setLiveMsg] = useState(
    'First Drop loaded and gliding. Drag to draw track or press Space to toggle play and stop.',
  );

  const visible = useProgramVisible();
  const minimized = useOSStore((st) => st.windows[windowId]?.state === 'minimized');
  const { prefs, input } = useSystem();
  const touch = input === 'touch';
  const active = focused && visible && !minimized;

  const activeRef = useRef(active);
  activeRef.current = active;
  const toolRef = useRef(tool);
  toolRef.current = tool;
  const mutedRef = useRef(prefs.muted);
  mutedRef.current = prefs.muted;
  const reducedMotionRef = useRef(prefs.reducedMotion);
  reducedMotionRef.current = prefs.reducedMotion;
  const hasBoostRef = useRef(gameRef.current.lines.some((l) => l.kind === 1));

  const syncHistoryState = useCallback(() => {
    const s = gameRef.current;
    let hasBoost = false;
    for (let i = 0; i < s.lines.length; i++) {
      if (s.lines[i].kind === 1) {
        hasBoost = true;
        break;
      }
    }
    hasBoostRef.current = hasBoost;
    setCanUndo(s.undoStack.length > 0);
    setCanRedo(s.redoStack.length > 0);
    setLineCount(s.lines.length);
  }, []);

  // Say it once when a ride ends without a fall from the sled (that one is announced already).
  useEffect(() => {
    if (hud.end === 'off') setLiveMsg('The sled left the track. Restart from the flag.');
    if (hud.end === 'rest') setLiveMsg('Ride over. Restart from the flag.');
  }, [hud.end]);

  const syncZoomState = useCallback(() => {
    const pct = Math.round(camRef.current.zoom * 100);
    setZoomPct((prev) => (prev === pct ? prev : pct));
  }, []);

  const syncHudState = useCallback((force = false) => {
    const s = gameRef.current;
    const speedVal = Math.round(s.speed * 4);
    const distVal = Math.round(s.distance * 0.1);
    const mountedVal = s.mounted;
    const endVal = rideEnd(s);
    setHud((prev) => {
      if (
        !force &&
        prev.speed === speedVal &&
        prev.dist === distVal &&
        prev.mounted === mountedVal &&
        prev.end === endVal
      ) {
        return prev;
      }
      return { speed: speedVal, dist: distVal, mounted: mountedVal, end: endVal };
    });
  }, []);

  const clearFx = useCallback(() => {
    const pool = fxRef.current;
    for (let i = 0; i < pool.length; i++) {
      pool[i].active = false;
    }
    camRef.current.shake = 0;
  }, []);

  const playSfx = useCallback((kind: 'draw' | 'erase') => {
    if (mutedRef.current) return;
    const now = performance.now();
    if (now - lastDrawSfxRef.current < DRAW_SFX_MS) return;
    lastDrawSfxRef.current = now;
    if (kind === 'draw') {
      noise(0, 0.024, 0.014, 2200, 'bandpass', 2.6);
    } else {
      tone(0, 320, 0.024, 0.014, 'triangle');
    }
  }, []);

  const handleEngineEvents = useCallback(
    (events: readonly GameEvent[]) => {
      const pool = fxRef.current;
      const reduced = reducedMotionRef.current;
      const muted = mutedRef.current;
      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        switch (ev.type) {
          case 'play':
            if (!muted) {
              noise(0, 0.09, 0.04, 950, 'bandpass', 1.4);
              sweep(0, 260, 420, 0.08, 0.025, 'triangle');
            }
            break;
          case 'boost':
            if (!muted) {
              sweep(0, 440, 880, 0.14, 0.04, 'triangle');
              sweep(0.03, 660, 1180, 0.14, 0.025, 'sine');
            }
            if (!reduced) {
              for (let k = 0; k < 4; k++) {
                const a = Math.PI + (k - 1.5) * 0.45;
                const sp = 24 + k * 8;
                spawnFx(
                  pool,
                  1,
                  ev.x,
                  ev.y,
                  Math.cos(a) * sp,
                  Math.sin(a) * sp - 8,
                  0.28,
                  2.6,
                  k * 0.8,
                  7,
                );
              }
            }
            break;
          case 'land':
            if (!muted) {
              noise(0, 0.075, 0.045, 380, 'lowpass', 0.9);
            }
            if (!reduced) {
              for (let k = 0; k < 5; k++) {
                const vx = (k - 2) * 18;
                const vy = -14 - Math.abs(k - 2) * 6;
                spawnFx(pool, 0, ev.x, ev.y, vx, vy, 0.35, 2.5, 0, 0);
              }
            }
            break;
          case 'dismount':
            if (!muted) {
              noise(0, 0.14, 0.065, 320, 'lowpass', 0.8);
              sweep(0.02, 740, 210, 0.24, 0.04, 'sine');
            }
            if (!reduced) {
              camRef.current.shake = 0.28;
              for (let k = 0; k < 10; k++) {
                const ang = (k / 10) * Math.PI * 2;
                const sp = 24 + (k % 3) * 16;
                spawnFx(
                  pool,
                  0,
                  ev.x,
                  ev.y,
                  Math.cos(ang) * sp,
                  Math.sin(ang) * sp - 14,
                  0.48,
                  3.4,
                  0,
                  0,
                );
              }
              for (let k = 0; k < 6; k++) {
                const ang = (k / 6) * Math.PI * 2 + 0.3;
                const sp = 42 + (k % 2) * 20;
                spawnFx(
                  pool,
                  1,
                  ev.x,
                  ev.y,
                  Math.cos(ang) * sp,
                  Math.sin(ang) * sp - 28,
                  0.55,
                  3.6,
                  k,
                  k % 2 === 0 ? 9 : -9,
                );
              }
            }
            syncHudState(true);
            setLiveMsg('Rider dismounted. Restart from the flag or stop.');
            break;
          case 'stop':
            break;
        }
      }
    },
    [syncHudState],
  );

  /* ----------------------------- canvas drawing ----------------------------- */

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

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

    const s = gameRef.current;
    const cam = camRef.current;
    const reduced = reducedMotionRef.current;
    const animT = animTimeRef.current;

    // 1. Warm cream drafting-paper background
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#f7f4ec';
    ctx.fillRect(0, 0, targetW, targetH);

    let shakeX = 0;
    let shakeY = 0;
    if (cam.shake > 0 && !reduced) {
      const mag = (cam.shake / 0.28) * 5 * dpr;
      shakeX = Math.sin(cam.shake * 79) * mag;
      shakeY = Math.cos(cam.shake * 103) * mag;
    }

    const scale = cam.zoom * dpr;
    const offsetX = targetW * 0.5 - cam.x * scale + shakeX;
    const offsetY = targetH * 0.5 - cam.y * scale + shakeY;
    ctx.setTransform(scale, 0, 0, scale, offsetX, offsetY);

    const invScale = 1 / scale;
    const viewMinX = -offsetX * invScale - 24;
    const viewMaxX = (targetW - offsetX) * invScale + 24;
    const viewMinY = -offsetY * invScale - 24;
    const viewMaxY = (targetH - offsetY) * invScale + 24;

    // 2. Blueprint drafting grid scaled smoothly with zoom
    let minorStep = 32;
    while (minorStep * cam.zoom < 16) minorStep *= 2;
    while (minorStep * cam.zoom > 48 && minorStep > 8) minorStep *= 0.5;
    const majorStep = minorStep * 4;

    const gx0 = Math.floor(viewMinX / minorStep) * minorStep;
    const gy0 = Math.floor(viewMinY / minorStep) * minorStep;

    ctx.strokeStyle = '#e5ebf2';
    ctx.lineWidth = 1 / cam.zoom;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    for (let x = gx0; x <= viewMaxX; x += minorStep) {
      if (Math.abs(x % majorStep) < 0.01) continue;
      ctx.moveTo(x, viewMinY);
      ctx.lineTo(x, viewMaxY);
    }
    for (let y = gy0; y <= viewMaxY; y += minorStep) {
      if (Math.abs(y % majorStep) < 0.01) continue;
      ctx.moveTo(viewMinX, y);
      ctx.lineTo(viewMaxX, y);
    }
    ctx.stroke();

    const mx0 = Math.floor(viewMinX / majorStep) * majorStep;
    const my0 = Math.floor(viewMinY / majorStep) * majorStep;
    ctx.strokeStyle = '#d4dfeb';
    ctx.lineWidth = 1.25 / cam.zoom;
    ctx.beginPath();
    for (let x = mx0; x <= viewMaxX; x += majorStep) {
      ctx.moveTo(x, viewMinY);
      ctx.lineTo(x, viewMaxY);
    }
    for (let y = my0; y <= viewMaxY; y += majorStep) {
      ctx.moveTo(viewMinX, y);
      ctx.lineTo(viewMaxX, y);
    }
    ctx.stroke();

    const lines = s.lines;
    const lineLen = lines.length;

    // 3. Scenery lines (kind = 2) — muted slate-blue ink behind track lines
    ctx.strokeStyle = '#6d8aa6';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    for (let i = 0; i < lineLen; i++) {
      const l = lines[i];
      if (l.kind !== 2) continue;
      const minX = l.x1 < l.x2 ? l.x1 : l.x2;
      const maxX = l.x1 > l.x2 ? l.x1 : l.x2;
      if (maxX < viewMinX || minX > viewMaxX) continue;
      const minY = l.y1 < l.y2 ? l.y1 : l.y2;
      const maxY = l.y1 > l.y2 ? l.y1 : l.y2;
      if (maxY < viewMinY || minY > viewMaxY) continue;
      ctx.moveTo(l.x1, l.y1);
      ctx.lineTo(l.x2, l.y2);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // 4. Normal track lines (kind = 0) — underside shadow/ticks + crisp charcoal ink
    ctx.strokeStyle = 'rgba(27, 36, 48, 0.24)';
    ctx.lineWidth = 1.5;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    const showNormalTicks = cam.zoom >= 0.45;
    for (let i = 0; i < lineLen; i++) {
      const l = lines[i];
      if (l.kind !== 0) continue;
      const minX = l.x1 < l.x2 ? l.x1 : l.x2;
      const maxX = l.x1 > l.x2 ? l.x1 : l.x2;
      if (maxX < viewMinX || minX > viewMaxX) continue;
      const minY = l.y1 < l.y2 ? l.y1 : l.y2;
      const maxY = l.y1 > l.y2 ? l.y1 : l.y2;
      if (maxY < viewMinY || minY > viewMaxY) continue;
      const ox = -l.nx * 2.2;
      const oy = -l.ny * 2.2;
      ctx.moveTo(l.x1 + ox, l.y1 + oy);
      ctx.lineTo(l.x2 + ox, l.y2 + oy);
      if (showNormalTicks && l.len >= 9) {
        const mx = (l.x1 + l.x2) * 0.5;
        const my = (l.y1 + l.y2) * 0.5;
        ctx.moveTo(mx, my);
        ctx.lineTo(mx - l.nx * 4.4, my - l.ny * 4.4);
      }
    }
    ctx.stroke();

    ctx.strokeStyle = '#1b2430';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < lineLen; i++) {
      const l = lines[i];
      if (l.kind !== 0) continue;
      const minX = l.x1 < l.x2 ? l.x1 : l.x2;
      const maxX = l.x1 > l.x2 ? l.x1 : l.x2;
      if (maxX < viewMinX || minX > viewMaxX) continue;
      const minY = l.y1 < l.y2 ? l.y1 : l.y2;
      const maxY = l.y1 > l.y2 ? l.y1 : l.y2;
      if (maxY < viewMinY || minY > viewMaxY) continue;
      ctx.moveTo(l.x1, l.y1);
      ctx.lineTo(l.x2, l.y2);
    }
    ctx.stroke();

    // 5. Boost lines (kind = 1) — underside backing + vermilion ink + directional chevrons
    ctx.strokeStyle = 'rgba(217, 64, 42, 0.28)';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    for (let i = 0; i < lineLen; i++) {
      const l = lines[i];
      if (l.kind !== 1) continue;
      const minX = l.x1 < l.x2 ? l.x1 : l.x2;
      const maxX = l.x1 > l.x2 ? l.x1 : l.x2;
      if (maxX < viewMinX || minX > viewMaxX) continue;
      const minY = l.y1 < l.y2 ? l.y1 : l.y2;
      const maxY = l.y1 > l.y2 ? l.y1 : l.y2;
      if (maxY < viewMinY || minY > viewMaxY) continue;
      const ox = -l.nx * 2.4;
      const oy = -l.ny * 2.4;
      ctx.moveTo(l.x1 + ox, l.y1 + oy);
      ctx.lineTo(l.x2 + ox, l.y2 + oy);
    }
    ctx.stroke();

    ctx.strokeStyle = '#d9402a';
    ctx.lineWidth = 3.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < lineLen; i++) {
      const l = lines[i];
      if (l.kind !== 1) continue;
      const minX = l.x1 < l.x2 ? l.x1 : l.x2;
      const maxX = l.x1 > l.x2 ? l.x1 : l.x2;
      if (maxX < viewMinX || minX > viewMaxX) continue;
      const minY = l.y1 < l.y2 ? l.y1 : l.y2;
      const maxY = l.y1 > l.y2 ? l.y1 : l.y2;
      if (maxY < viewMinY || minY > viewMaxY) continue;
      ctx.moveTo(l.x1, l.y1);
      ctx.lineTo(l.x2, l.y2);
    }
    ctx.stroke();

    if (cam.zoom >= 0.35) {
      const chevronStep = 22;
      const chevronPhase = reduced ? 11 : (animT * 28) % chevronStep;
      ctx.strokeStyle = '#d9402a';
      ctx.lineWidth = 1.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let i = 0; i < lineLen; i++) {
        const l = lines[i];
        if (l.kind !== 1 || l.len < 8) continue;
        const minX = l.x1 < l.x2 ? l.x1 : l.x2;
        const maxX = l.x1 > l.x2 ? l.x1 : l.x2;
        if (maxX < viewMinX || minX > viewMaxX) continue;
        const minY = l.y1 < l.y2 ? l.y1 : l.y2;
        const maxY = l.y1 > l.y2 ? l.y1 : l.y2;
        if (maxY < viewMinY || minY > viewMaxY) continue;

        const liftX = l.nx * 5.2;
        const liftY = l.ny * 5.2;
        const startD = l.len < chevronStep ? l.len * 0.5 : chevronPhase;
        for (let d = startD; d <= l.len - 2; d += chevronStep) {
          if (d < 3) continue;
          const tipX = l.x1 + l.dx * d + liftX;
          const tipY = l.y1 + l.dy * d + liftY;
          const backX = tipX - l.dx * 3.8;
          const backY = tipY - l.dy * 3.8;
          ctx.moveTo(backX + l.nx * 2.5, backY + l.ny * 2.5);
          ctx.lineTo(tipX, tipY);
          ctx.lineTo(backX - l.nx * 2.5, backY - l.ny * 2.5);
        }
      }
      ctx.stroke();
    }

    // 6. Start flag
    const fx = s.flagX;
    const fy = s.flagY;
    ctx.strokeStyle = '#1b2430';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(fx - 5, fy);
    ctx.lineTo(fx + 5, fy);
    ctx.moveTo(fx, fy);
    ctx.lineTo(fx, fy - 30);
    ctx.stroke();

    ctx.fillStyle = '#d9402a';
    ctx.strokeStyle = '#8c2214';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(fx + 0.5, fy - 30);
    ctx.lineTo(fx + 16, fy - 24);
    ctx.lineTo(fx + 0.5, fy - 18);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 7. Wooden sled + rider + fluttering crimson scarf
    const pts = s.points;
    const p0 = pts[0]; // nose runner
    const p1 = pts[1]; // tail runner
    const p2 = pts[2]; // nose top
    const p3 = pts[3]; // seat back
    const p4 = pts[4]; // hip
    const p5 = pts[5]; // shoulder
    const p6 = pts[6]; // hand L
    const p7 = pts[7]; // hand R
    const p8 = pts[8]; // foot
    const p9 = pts[9]; // head

    const rx = p0.x - p1.x;
    const ry = p0.y - p1.y;
    const rLen = Math.hypot(rx, ry) || 1;
    const fwdX = rx / rLen;
    const fwdY = ry / rLen;

    const ux = p3.x - p1.x;
    const uy = p3.y - p1.y;
    const uLen = Math.hypot(ux, uy) || 1;
    const upX = ux / uLen;
    const upY = uy / uLen;

    // Sled runner & upturned nose curl
    const tailX = p1.x - fwdX * 2.2;
    const tailY = p1.y - fwdY * 2.2;
    const curlX = p2.x - fwdX * 2.4 + upX * 2.0;
    const curlY = p2.y - fwdY * 2.4 + upY * 2.0;
    const seatBackX = p3.x - fwdX * 1.4;
    const seatBackY = p3.y - fwdY * 1.4;

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Sled struts
    ctx.strokeStyle = '#573114';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(p1.x + rx * 0.25, p1.y + ry * 0.25);
    ctx.lineTo(p3.x + (p2.x - p3.x) * 0.25, p3.y + (p2.y - p3.y) * 0.25);
    ctx.moveTo(p1.x + rx * 0.72, p1.y + ry * 0.72);
    ctx.lineTo(p3.x + (p2.x - p3.x) * 0.72, p3.y + (p2.y - p3.y) * 0.72);
    ctx.stroke();

    // Runner outline then warm cedar core
    ctx.strokeStyle = '#573114';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(tailX, tailY);
    ctx.lineTo(p0.x - fwdX * 1.5, p0.y - fwdY * 1.5);
    ctx.quadraticCurveTo(p0.x + fwdX * 2.2, p0.y + fwdY * 2.2, p2.x + fwdX * 0.5, p2.y + fwdY * 0.5);
    ctx.quadraticCurveTo(p2.x + upX * 2.5, p2.y + upY * 2.5, curlX, curlY);
    ctx.moveTo(seatBackX, seatBackY);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();

    ctx.strokeStyle = '#8c5226';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(tailX, tailY);
    ctx.lineTo(p0.x - fwdX * 1.5, p0.y - fwdY * 1.5);
    ctx.quadraticCurveTo(p0.x + fwdX * 2.2, p0.y + fwdY * 2.2, p2.x + fwdX * 0.5, p2.y + fwdY * 0.5);
    ctx.quadraticCurveTo(p2.x + upX * 2.5, p2.y + upY * 2.5, curlX, curlY);
    ctx.moveTo(seatBackX, seatBackY);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();

    // Far arm (shoulder -> hand R)
    ctx.strokeStyle = '#1b2430';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(p5.x, p5.y);
    ctx.lineTo(p7.x, p7.y);
    ctx.stroke();

    // Fluttering crimson scarf through scarf[0..4]
    const scarf = s.scarf;
    ctx.strokeStyle = '#992617';
    ctx.lineWidth = 3.6;
    ctx.beginPath();
    ctx.moveTo(scarf[0].x, scarf[0].y);
    for (let i = 1; i < scarf.length - 1; i++) {
      const mx = (scarf[i].x + scarf[i + 1].x) * 0.5;
      const my = (scarf[i].y + scarf[i + 1].y) * 0.5;
      ctx.quadraticCurveTo(scarf[i].x, scarf[i].y, mx, my);
    }
    ctx.lineTo(scarf[scarf.length - 1].x, scarf[scarf.length - 1].y);
    ctx.stroke();

    ctx.strokeStyle = '#d9402a';
    ctx.lineWidth = 2.3;
    ctx.beginPath();
    ctx.moveTo(scarf[0].x, scarf[0].y);
    for (let i = 1; i < scarf.length - 1; i++) {
      const mx = (scarf[i].x + scarf[i + 1].x) * 0.5;
      const my = (scarf[i].y + scarf[i + 1].y) * 0.5;
      ctx.quadraticCurveTo(scarf[i].x, scarf[i].y, mx, my);
    }
    ctx.lineTo(scarf[scarf.length - 1].x, scarf[scarf.length - 1].y);
    ctx.stroke();

    // Rider leg (hip -> bent knee -> foot)
    const kneeX = (p4.x + p8.x) * 0.5 + fwdX * 2.8 + upX * 1.8;
    const kneeY = (p4.y + p8.y) * 0.5 + fwdY * 2.8 + upY * 1.8;
    ctx.strokeStyle = '#243447';
    ctx.lineWidth = 3.0;
    ctx.beginPath();
    ctx.moveTo(p4.x, p4.y);
    ctx.lineTo(kneeX, kneeY);
    ctx.lineTo(p8.x, p8.y);
    ctx.stroke();

    // Boot
    ctx.fillStyle = '#1b2430';
    ctx.beginPath();
    ctx.arc(p8.x, p8.y, 1.8, 0, Math.PI * 2);
    ctx.fill();

    // Rider torso (hip -> shoulder)
    ctx.strokeStyle = '#1b2430';
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(p4.x, p4.y);
    ctx.lineTo(p5.x, p5.y);
    ctx.stroke();

    // Near arm (shoulder -> hand L)
    ctx.strokeStyle = '#2c3e55';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(p5.x, p5.y);
    ctx.lineTo(p6.x, p6.y);
    ctx.stroke();

    ctx.fillStyle = '#d9402a';
    ctx.beginPath();
    ctx.arc(p6.x, p6.y, 1.5, 0, Math.PI * 2);
    ctx.fill();

    // Head + knit winter cap + pom-pom
    const hdx = p9.x - p5.x;
    const hdy = p9.y - p5.y;
    const hLen = Math.hypot(hdx, hdy) || 1;
    const hux = hdx / hLen;
    const huy = hdy / hLen;
    const hatAngle = Math.atan2(huy, hux);

    ctx.fillStyle = '#f5dcc4';
    ctx.strokeStyle = '#1b2430';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(p9.x, p9.y, 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Knit cap dome aligned to neck->head vector
    ctx.fillStyle = '#2b5b8c';
    ctx.beginPath();
    ctx.arc(p9.x + hux * 0.6, p9.y + huy * 0.6, 3.7, hatAngle - Math.PI * 0.52, hatAngle + Math.PI * 0.52);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Cap crimson trim + cream pom-pom
    ctx.strokeStyle = '#d9402a';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(p9.x - huy * 3.5, p9.y + hux * 3.5);
    ctx.lineTo(p9.x + huy * 3.5, p9.y - hux * 3.5);
    ctx.stroke();

    ctx.fillStyle = '#f7f4ec';
    ctx.strokeStyle = '#1b2430';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.arc(p9.x + hux * 4.7, p9.y + huy * 4.7, 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 8. Impact dust puffs & stars
    const pool = fxRef.current;
    for (let i = 0; i < pool.length; i++) {
      const fp = pool[i];
      if (!fp.active) continue;
      const alpha = clamp(fp.life / fp.maxLife, 0, 1);
      if (fp.kind === 0) {
        ctx.fillStyle = `rgba(148, 163, 184, ${alpha * 0.55})`;
        ctx.beginPath();
        ctx.arc(fp.x, fp.y, fp.size * (1.4 - alpha * 0.5), 0, Math.PI * 2);
        ctx.fill();
      } else {
        const rOuter = fp.size;
        const rInner = fp.size * 0.42;
        ctx.fillStyle = `rgba(217, 64, 42, ${alpha})`;
        ctx.beginPath();
        for (let v = 0; v < 8; v++) {
          const r = v % 2 === 0 ? rOuter : rInner;
          const a = fp.rot + (v * Math.PI) / 4;
          const sx = fp.x + Math.cos(a) * r;
          const sy = fp.y + Math.sin(a) * r;
          if (v === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.closePath();
        ctx.fill();
      }
    }

    // 9. Live rubber-band preview while drawing
    const g = gestureRef.current;
    if (g.kind === 'draw') {
      ctx.strokeStyle =
        g.toolKind === 1 ? '#d9402a' : g.toolKind === 2 ? '#6d8aa6' : '#1b2430';
      ctx.lineWidth = g.toolKind === 2 ? 2 : 3;
      ctx.lineCap = 'round';
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(g.anchorX, g.anchorY);
      ctx.lineTo(g.currX, g.currY);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath();
      ctx.arc(g.anchorX, g.anchorY, 2.5 / cam.zoom, 0, Math.PI * 2);
      ctx.fill();
    }

    // 10. Eraser circle cursor
    const hover = hoverRef.current;
    if (
      hover.visible &&
      activeRef.current &&
      toolRef.current === 'erase' &&
      !spaceHeldRef.current &&
      g.kind !== 'pan' &&
      g.kind !== 'pinch'
    ) {
      const eraseR = clamp(ERASE_PX_RADIUS / cam.zoom, 6, 48);
      ctx.strokeStyle = 'rgba(247, 244, 236, 0.9)';
      ctx.lineWidth = 2.6 / cam.zoom;
      ctx.beginPath();
      ctx.arc(hover.wx, hover.wy, eraseR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#d9402a';
      ctx.lineWidth = 1.4 / cam.zoom;
      ctx.setLineDash([4 / cam.zoom, 3 / cam.zoom]);
      ctx.beginPath();
      ctx.arc(hover.wx, hover.wy, eraseR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }, []);

  /* --------------------------- actions & controls --------------------------- */

  const snapCamToFlag = useCallback((smooth: boolean) => {
    const c = riderCenter(gameRef.current);
    const cam = camRef.current;
    if (smooth && !reducedMotionRef.current) {
      cam.targetX = c.x + 70;
      cam.targetY = c.y + 25;
      cam.hasTarget = true;
    } else {
      cam.x = c.x + 70;
      cam.y = c.y + 25;
      cam.hasTarget = false;
    }
  }, []);

  const togglePlayStop = useCallback(() => {
    const s = gameRef.current;
    eventsRef.current.length = 0;
    if (s.mode === 'play') {
      stop(s, eventsRef.current);
      clearFx();
      // Never leave an empty sheet behind: bring the view home when the flag is out of sight.
      const canvas = canvasRef.current;
      const cam = camRef.current;
      if (
        canvas &&
        (Math.abs(s.flagX - cam.x) * cam.zoom > canvas.clientWidth / 2 ||
          Math.abs(s.flagY - cam.y) * cam.zoom > canvas.clientHeight / 2)
      ) {
        snapCamToFlag(true);
      }
      setMode('edit');
      syncHudState(true);
      setLiveMsg('Stopped at start flag.');
    } else {
      clearFx();
      play(s, eventsRef.current);
      camRef.current.hasTarget = false;
      setMode('play');
      syncHudState(true);
      setLiveMsg('Playing from start flag.');
    }
    if (eventsRef.current.length > 0) handleEngineEvents(eventsRef.current);
    draw();
  }, [clearFx, draw, handleEngineEvents, snapCamToFlag, syncHudState]);

  const doBackToFlag = useCallback(() => {
    const s = gameRef.current;
    clearFx();
    resetToFlag(s);
    snapCamToFlag(s.mode === 'edit');
    syncHudState(true);
    draw();
    setLiveMsg('Rider returned to start flag.');
  }, [clearFx, draw, snapCamToFlag, syncHudState]);

  const doUndo = useCallback(() => {
    const s = gameRef.current;
    if (undo(s)) {
      syncHistoryState();
      syncHudState(true);
      draw();
      setLiveMsg('Undid last edit.');
    }
  }, [draw, syncHistoryState, syncHudState]);

  const doRedo = useCallback(() => {
    const s = gameRef.current;
    if (redo(s)) {
      syncHistoryState();
      syncHudState(true);
      draw();
      setLiveMsg('Redid edit.');
    }
  }, [draw, syncHistoryState, syncHudState]);

  const doClear = useCallback(() => {
    const s = gameRef.current;
    if (s.lines.length === 0) return;
    clearTrack(s, true);
    setTrackChoice('custom');
    syncHistoryState();
    syncHudState(true);
    draw();
    setLiveMsg('Cleared all track lines.');
  }, [draw, syncHistoryState, syncHudState]);

  const doLoadPreset = useCallback(
    (id: string) => {
      const preset = getBuiltinTrack(id);
      if (!preset) return;
      clearFx();
      loadTrack(gameRef.current, { ...preset, id: preset.id, autoPlay: true });
      setTrackChoice(preset.id);
      setMode('play');
      snapCamToFlag(false);
      syncHistoryState();
      syncHudState(true);
      draw();
      setLiveMsg(`Loaded ${preset.name} and playing.`);
    },
    [clearFx, draw, snapCamToFlag, syncHistoryState, syncHudState],
  );

  const doSave = useCallback(() => {
    if (saveSnapshot(gameRef.current)) {
      setHasSaved(true);
      setShareNote('Saved');
      if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
      shareTimerRef.current = window.setTimeout(() => setShareNote(''), 1800);
      setLiveMsg('Track saved locally.');
    } else {
      setShareNote('Could not save');
      if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
      shareTimerRef.current = window.setTimeout(() => setShareNote(''), 2400);
      setLiveMsg('Could not save the track in this browser.');
    }
  }, []);

  const doLoadSaved = useCallback(() => {
    const saved = loadSavedSnapshot();
    if (!saved) return;
    clearFx();
    loadTrack(gameRef.current, { ...saved, id: 'saved', autoPlay: true });
    setTrackChoice('saved');
    setMode('play');
    snapCamToFlag(false);
    syncHistoryState();
    syncHudState(true);
    draw();
    setLiveMsg('Loaded saved track.');
  }, [clearFx, draw, snapCamToFlag, syncHistoryState, syncHudState]);

  const doShare = useCallback(() => {
    const code = encodeTrack(gameRef.current);
    const nextHash = `#sled=${code}`;
    lastHashRef.current = nextHash;
    try {
      window.location.hash = nextHash;
    } catch {
      /* ignore read-only location errors */
    }
    const finishFeedback = (msg: string) => {
      setShareNote(msg);
      if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
      shareTimerRef.current = window.setTimeout(() => setShareNote(''), 2400);
      setLiveMsg(msg);
    };

    const clip = navigator.clipboard;
    if (clip && typeof clip.writeText === 'function') {
      clip
        .writeText(window.location.href)
        .then(() => finishFeedback('Link copied'))
        .catch(() => finishFeedback('Link is in the address bar'));
    } else {
      finishFeedback('Link is in the address bar');
    }
  }, []);

  const zoomAt = useCallback(
    (factor: number, anchorCssX?: number, anchorCssY?: number) => {
      const canvas = canvasRef.current;
      const cam = camRef.current;
      const cw = canvas ? canvas.clientWidth : 0;
      const ch = canvas ? canvas.clientHeight : 0;
      const ax = anchorCssX ?? cw * 0.5;
      const ay = anchorCssY ?? ch * 0.5;
      const nextZoom = clamp(cam.zoom * factor, MIN_ZOOM, MAX_ZOOM);
      if (Math.abs(nextZoom - cam.zoom) < 1e-4) return;
      if (cw > 0 && ch > 0) {
        const wx = cam.x + (ax - cw * 0.5) / cam.zoom;
        const wy = cam.y + (ay - ch * 0.5) / cam.zoom;
        cam.x = wx - (ax - cw * 0.5) / nextZoom;
        cam.y = wy - (ay - ch * 0.5) / nextZoom;
      }
      cam.zoom = nextZoom;
      cam.hasTarget = false;
      syncZoomState();
      draw();
    },
    [draw, syncZoomState],
  );

  const resetZoom = useCallback(() => {
    const cam = camRef.current;
    cam.zoom = 1.0;
    syncZoomState();
    draw();
  }, [draw, syncZoomState]);

  const selectTool = useCallback((nextTool: Tool) => {
    setTool(nextTool);
    toolRef.current = nextTool;
    setHintDismissed(true);
    draw();
  }, [draw]);

  const blurMouseClick = useCallback((e: ReactMouseEvent<HTMLButtonElement>) => {
    if (e.detail > 0) {
      canvasRef.current?.focus({ preventScroll: true });
    }
  }, []);

  /* ------------------------------- effects -------------------------------- */

  // Draw immediately on mount and on resize, even while paused/unfocused.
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

  useEffect(() => {
    if (!active) {
      spaceHeldRef.current = false;
      spaceDraggedRef.current = false;
      setPanningCursor(false);
      gestureRef.current.kind = 'none';
      touchesRef.current.length = 0;
      hoverRef.current.visible = false;
    }
    draw();
  }, [active, prefs.reducedMotion, prefs.largeText, draw]);

  // Listen for external #sled= hash changes (e.g. pasting a shared link).
  useEffect(() => {
    const onHashChange = () => {
      const hash = window.location.hash;
      if (hash === lastHashRef.current) return;
      const decoded = readHashSnapshot();
      if (!decoded) return;
      clearFx();
      loadTrack(gameRef.current, { ...decoded, id: 'shared', autoPlay: true });
      setTrackChoice('shared');
      setMode('play');
      snapCamToFlag(false);
      syncHistoryState();
      syncHudState(true);
      draw();
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [clearFx, draw, snapCamToFlag, syncHistoryState, syncHudState]);

  // Clean up share feedback timer on unmount.
  useEffect(() => {
    return () => {
      if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
    };
  }, []);

  // Native non-passive wheel listener for cursor-centered zoom.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (!activeRef.current) return;
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const delta = clamp(-e.deltaY, -180, 180);
      const factor = Math.pow(1.0018, delta);
      zoomAt(factor, mx, my);
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  // Keyboard shortcuts gated on active window.
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!ownsShortcut(e, canvasRef.current)) return;
      if (e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      const lower = e.key.toLowerCase();

      if (mod && lower === 'z') {
        e.preventDefault();
        if (e.shiftKey) doRedo();
        else doUndo();
        return;
      }
      if (mod && lower === 'y') {
        e.preventDefault();
        doRedo();
        return;
      }
      if (mod) return;

      if (e.key === ' ') {
        if (target && target.tagName === 'BUTTON') return;
        e.preventDefault();
        if (!e.repeat) {
          spaceHeldRef.current = true;
          spaceDraggedRef.current = false;
          setPanningCursor(true);
        }
        return;
      }

      if (e.repeat) return;

      switch (lower) {
        case '1':
          e.preventDefault();
          selectTool('draw');
          break;
        case '2':
          e.preventDefault();
          selectTool('boost');
          break;
        case '3':
          e.preventDefault();
          selectTool('scenery');
          break;
        case '4':
        case 'e':
          e.preventDefault();
          selectTool('erase');
          break;
        case '5':
        case 'h':
          e.preventDefault();
          selectTool('pan');
          break;
        case 'r':
          e.preventDefault();
          doBackToFlag();
          break;
        case 'z':
          e.preventDefault();
          doUndo();
          break;
        case 'y':
          e.preventDefault();
          doRedo();
          break;
        case '=':
        case '+':
          e.preventDefault();
          zoomAt(1.2);
          break;
        case '-':
        case '_':
          e.preventDefault();
          zoomAt(1 / 1.2);
          break;
        default:
          break;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === ' ') {
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.tagName === 'BUTTON')
        ) {
          return;
        }
        e.preventDefault();
        const wasSpace = spaceHeldRef.current;
        const dragged = spaceDraggedRef.current;
        spaceHeldRef.current = false;
        spaceDraggedRef.current = false;
        setPanningCursor(false);
        if (wasSpace && !dragged) {
          togglePlayStop();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [active, doBackToFlag, doRedo, doUndo, selectTool, togglePlayStop, zoomAt]);

  /* ------------------------------ game loop ------------------------------- */

  useGameLoop((dt) => {
    const s = gameRef.current;
    const cam = camRef.current;
    const reduced = reducedMotionRef.current;
    animTimeRef.current += dt;

    let needsDraw = false;

    if (s.mode === 'play') {
      eventsRef.current.length = 0;
      // Off the track the sled and the view stay put, so the track does not scroll away.
      const gone = rideEnd(s) === 'off';
      if (!gone) step(s, dt, eventsRef.current);
      if (eventsRef.current.length > 0) {
        handleEngineEvents(eventsRef.current);
      }

      const gKind = gestureRef.current.kind;
      if (!gone && gKind !== 'pan' && gKind !== 'pinch') {
        const c = riderCenter(s);
        const p0 = s.points[0];
        const lookX = reduced ? 0 : clamp((p0.x - p0.ox) * 14, -110, 150);
        const lookY = reduced ? 0 : clamp((p0.y - p0.oy) * 10, -70, 90);
        const alpha = reduced ? 1 : 1 - Math.exp(-8 * dt);
        cam.x += (c.x + lookX - cam.x) * alpha;
        cam.y += (c.y + lookY - cam.y) * alpha;
      }

      hudSyncAccRef.current += dt;
      if (hudSyncAccRef.current >= 0.1) {
        hudSyncAccRef.current = 0;
        syncHudState(false);
      }
      needsDraw = !gone;
    } else if (cam.hasTarget) {
      const alpha = reduced ? 1 : 1 - Math.exp(-12 * dt);
      cam.x += (cam.targetX - cam.x) * alpha;
      cam.y += (cam.targetY - cam.y) * alpha;
      if (Math.hypot(cam.targetX - cam.x, cam.targetY - cam.y) < 0.5) {
        cam.x = cam.targetX;
        cam.y = cam.targetY;
        cam.hasTarget = false;
      }
      needsDraw = true;
    }

    // Boost chevron animation in edit mode (only when boost lines exist and motion is full)
    if (s.mode === 'edit' && !reduced && hasBoostRef.current) {
      needsDraw = true;
    }

    // Update FX particle pool in place (zero allocations)
    const pool = fxRef.current;
    for (let i = 0; i < pool.length; i++) {
      const fp = pool[i];
      if (!fp.active) continue;
      fp.life -= dt;
      if (fp.life <= 0) {
        fp.active = false;
        needsDraw = true;
        continue;
      }
      fp.vy += (fp.kind === 1 ? 140 : -12) * dt;
      fp.x += fp.vx * dt;
      fp.y += fp.vy * dt;
      fp.rot += fp.vrot * dt;
      needsDraw = true;
    }

    if (cam.shake > 0) {
      cam.shake = Math.max(0, cam.shake - dt);
      needsDraw = true;
    }

    if (needsDraw) draw();
  }, active);

  /* -------------------------- pointer & touch input ------------------------- */

  const cssToWorld = useCallback((canvas: HTMLCanvasElement, clientX: number, clientY: number) => {
    const rect = canvas.getBoundingClientRect();
    const cssX = clientX - rect.left;
    const cssY = clientY - rect.top;
    const cam = camRef.current;
    const wx = cam.x + (cssX - rect.width * 0.5) / cam.zoom;
    const wy = cam.y + (cssY - rect.height * 0.5) / cam.zoom;
    return { cssX, cssY, wx, wy, cw: rect.width, ch: rect.height };
  }, []);

  const eraseAlong = useCallback(
    (ax: number, ay: number, bx: number, by: number, g: GestureState) => {
      const s = gameRef.current;
      const eraseR = clamp(ERASE_PX_RADIUS / camRef.current.zoom, 6, 48);
      const dx = bx - ax;
      const dy = by - ay;
      const dist = Math.hypot(dx, dy);
      const steps = Math.max(1, Math.ceil(dist / (eraseR * 0.6)));
      let totalErased = 0;
      for (let i = 0; i <= steps; i++) {
        const t = steps === 0 ? 1 : i / steps;
        const n = eraseAt(s, ax + dx * t, ay + dy * t, eraseR, !g.undoPushed);
        if (n > 0) {
          g.undoPushed = true;
          totalErased += n;
        }
      }
      if (totalErased > 0) {
        setTrackChoice((prev) => (prev === 'custom' ? prev : 'custom'));
        syncHistoryState();
        playSfx('erase');
      }
    },
    [playSfx, syncHistoryState],
  );

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      const canvas = e.currentTarget;
      canvas.focus({ preventScroll: true });
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        /* ignore synthetic pointer errors */
      }

      const pt = cssToWorld(canvas, e.clientX, e.clientY);
      hoverRef.current = { wx: pt.wx, wy: pt.wy, visible: true };
      setHintDismissed(true);

      const g = gestureRef.current;

      // Track multi-touch pointers for two-finger pinch-zoom & pan
      if (e.pointerType === 'touch') {
        const touches = touchesRef.current;
        let found = false;
        for (let i = 0; i < touches.length; i++) {
          if (touches[i].id === e.pointerId) {
            touches[i].x = pt.cssX;
            touches[i].y = pt.cssY;
            found = true;
            break;
          }
        }
        if (!found && touches.length < 2) {
          touches.push({ id: e.pointerId, x: pt.cssX, y: pt.cssY });
        }

        if (touches.length === 2) {
          // Cancel any single-finger preview cleanly when 2nd finger lands
          if (
            (g.kind === 'draw' || g.kind === 'erase') &&
            g.undoPushed &&
            e.timeStamp - g.startedAt < PINCH_GRACE_MS &&
            undo(gameRef.current)
          ) {
            gameRef.current.redoStack.length = 0;
            syncHistoryState();
          }
          g.kind = 'pinch';
          const t0 = touches[0];
          const t1 = touches[1];
          const mx = (t0.x + t1.x) * 0.5;
          const my = (t0.y + t1.y) * 0.5;
          const dist = Math.max(8, Math.hypot(t1.x - t0.x, t1.y - t0.y));
          const cam = camRef.current;
          cam.hasTarget = false;
          g.pinchDist0 = dist;
          g.pinchZoom0 = cam.zoom;
          g.pinchWorldX = cam.x + (mx - pt.cw * 0.5) / cam.zoom;
          g.pinchWorldY = cam.y + (my - pt.ch * 0.5) / cam.zoom;
          setPanningCursor(true);
          draw();
          return;
        }
        if (g.kind === 'pinch') return;
      }

      const wantsPan =
        e.button === 1 ||
        e.button === 2 ||
        (e.buttons & 2) !== 0 ||
        (e.buttons & 4) !== 0 ||
        spaceHeldRef.current ||
        toolRef.current === 'pan';

      if (wantsPan) {
        if (spaceHeldRef.current) spaceDraggedRef.current = true;
        camRef.current.hasTarget = false;
        g.kind = 'pan';
        g.pointerId = e.pointerId;
        g.panStartCssX = pt.cssX;
        g.panStartCssY = pt.cssY;
        g.panStartCamX = camRef.current.x;
        g.panStartCamY = camRef.current.y;
        setPanningCursor(true);
        return;
      }

      if (e.button !== 0) return;
      g.startedAt = e.timeStamp;

      if (toolRef.current === 'erase') {
        g.kind = 'erase';
        g.pointerId = e.pointerId;
        g.undoPushed = false;
        g.currX = pt.wx;
        g.currY = pt.wy;
        eraseAlong(pt.wx, pt.wy, pt.wx, pt.wy, g);
        draw();
        return;
      }

      // Drawing tools (Track, Boost, Scenery) work both in edit mode AND live during play
      g.kind = 'draw';
      g.pointerId = e.pointerId;
      g.toolKind = toolLineKind(toolRef.current);
      g.undoPushed = false;
      g.anchorX = pt.wx;
      g.anchorY = pt.wy;
      g.currX = pt.wx;
      g.currY = pt.wy;
      draw();
    },
    [cssToWorld, draw, eraseAlong, syncHistoryState],
  );

  const onPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      const canvas = e.currentTarget;
      const pt = cssToWorld(canvas, e.clientX, e.clientY);
      hoverRef.current = { wx: pt.wx, wy: pt.wy, visible: e.pointerType !== 'touch' };

      const g = gestureRef.current;

      if (e.pointerType === 'touch') {
        const touches = touchesRef.current;
        for (let i = 0; i < touches.length; i++) {
          if (touches[i].id === e.pointerId) {
            touches[i].x = pt.cssX;
            touches[i].y = pt.cssY;
            break;
          }
        }
        if (g.kind === 'pinch' && touches.length >= 2) {
          const t0 = touches[0];
          const t1 = touches[1];
          const mx = (t0.x + t1.x) * 0.5;
          const my = (t0.y + t1.y) * 0.5;
          const dist = Math.max(8, Math.hypot(t1.x - t0.x, t1.y - t0.y));
          const cam = camRef.current;
          const nextZoom = clamp(g.pinchZoom0 * (dist / g.pinchDist0), MIN_ZOOM, MAX_ZOOM);
          cam.zoom = nextZoom;
          cam.x = g.pinchWorldX - (mx - pt.cw * 0.5) / nextZoom;
          cam.y = g.pinchWorldY - (my - pt.ch * 0.5) / nextZoom;
          syncZoomState();
          draw();
          return;
        }
      }

      if (g.kind === 'none' || g.pointerId !== e.pointerId) {
        if (gameRef.current.mode === 'edit' && toolRef.current === 'erase') {
          draw();
        }
        return;
      }

      if (g.kind === 'pan') {
        const cam = camRef.current;
        cam.x = g.panStartCamX - (pt.cssX - g.panStartCssX) / cam.zoom;
        cam.y = g.panStartCamY - (pt.cssY - g.panStartCssY) / cam.zoom;
        draw();
        return;
      }

      if (g.kind === 'erase') {
        eraseAlong(g.currX, g.currY, pt.wx, pt.wy, g);
        g.currX = pt.wx;
        g.currY = pt.wy;
        draw();
        return;
      }

      if (g.kind === 'draw') {
        g.currX = pt.wx;
        g.currY = pt.wy;
        const dist = Math.hypot(pt.wx - g.anchorX, pt.wy - g.anchorY);
        if (dist >= MIN_SEG_WORLD) {
          const added = addLine(
            gameRef.current,
            g.anchorX,
            g.anchorY,
            pt.wx,
            pt.wy,
            g.toolKind,
            false,
            !g.undoPushed,
          );
          if (added) {
            g.undoPushed = true;
            g.anchorX = pt.wx;
            g.anchorY = pt.wy;
            setTrackChoice((prev) => (prev === 'custom' ? prev : 'custom'));
            syncHistoryState();
            playSfx('draw');
          }
        }
        draw();
      }
    },
    [cssToWorld, draw, eraseAlong, playSfx, syncHistoryState, syncZoomState],
  );

  const endGesture = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        /* ignore */
      }

      const g = gestureRef.current;

      if (e.pointerType === 'touch') {
        const touches = touchesRef.current;
        for (let i = touches.length - 1; i >= 0; i--) {
          if (touches[i].id === e.pointerId) {
            touches.splice(i, 1);
          }
        }
        if (g.kind === 'pinch') {
          if (touches.length === 0) {
            g.kind = 'none';
            g.pointerId = -1;
            setPanningCursor(spaceHeldRef.current);
          }
          return;
        }
      }

      if (g.pointerId !== e.pointerId) return;

      if (g.kind === 'draw' && e.type !== 'pointercancel') {
        const pt = cssToWorld(e.currentTarget, e.clientX, e.clientY);
        const dist = Math.hypot(pt.wx - g.anchorX, pt.wy - g.anchorY);
        if (dist >= FINAL_SEG_WORLD) {
          const added = addLine(
            gameRef.current,
            g.anchorX,
            g.anchorY,
            pt.wx,
            pt.wy,
            g.toolKind,
            false,
            !g.undoPushed,
          );
          if (added) {
            g.undoPushed = true;
            setTrackChoice((prev) => (prev === 'custom' ? prev : 'custom'));
            syncHistoryState();
            playSfx('draw');
          }
        }
      }

      g.kind = 'none';
      g.pointerId = -1;
      setPanningCursor(spaceHeldRef.current);
      draw();
    },
    [cssToWorld, draw, playSfx, syncHistoryState],
  );

  const onPointerLeave = useCallback(() => {
    hoverRef.current.visible = false;
    if (gameRef.current.mode === 'edit') draw();
  }, [draw]);

  const onContextMenu = useCallback((e: ReactMouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
  }, []);

  /* --------------------------------- JSX ---------------------------------- */

  const isPlaying = mode === 'play';

  return (
    <div className="sled">
      <div className="sled__bar" role="toolbar" aria-label="Sled Lines tools and playback">
        <div className="sled__group">
          <button
            type="button"
            className="sled__btn sled__btn--play"
            aria-pressed={isPlaying}
            title={isPlaying ? 'Stop and reset to flag (Space)' : 'Play from flag (Space)'}
            onClick={(e) => {
              blurMouseClick(e);
              togglePlayStop();
            }}
          >
            {isPlaying ? <StopGlyph /> : <PlayGlyph />}
            <span className="sled__btn-label">{isPlaying ? 'Stop' : 'Play'}</span>
          </button>
          <button
            type="button"
            className="sled__btn"
            title="Return rider to start flag (R)"
            onClick={(e) => {
              blurMouseClick(e);
              doBackToFlag();
            }}
          >
            <FlagGlyph />
            <span className="sled__btn-label">Flag</span>
          </button>
        </div>

        <span className="sled__sep" aria-hidden="true" />

        <div className="sled__group" role="group" aria-label="Drawing tools">
          <button
            type="button"
            className="sled__btn"
            aria-pressed={tool === 'draw'}
            title="Normal track ink (1)"
            onClick={(e) => {
              blurMouseClick(e);
              selectTool('draw');
            }}
          >
            <TrackGlyph />
            <span className="sled__btn-label">Track</span>
          </button>
          <button
            type="button"
            className="sled__btn sled__btn--boost"
            aria-pressed={tool === 'boost'}
            title="Boost track ink (2)"
            onClick={(e) => {
              blurMouseClick(e);
              selectTool('boost');
            }}
          >
            <BoostGlyph />
            <span className="sled__btn-label">Boost</span>
          </button>
          <button
            type="button"
            className="sled__btn sled__btn--scenery"
            aria-pressed={tool === 'scenery'}
            title="Scenery ink (3)"
            onClick={(e) => {
              blurMouseClick(e);
              selectTool('scenery');
            }}
          >
            <SceneryGlyph />
            <span className="sled__btn-label">Scenery</span>
          </button>
          <button
            type="button"
            className="sled__btn"
            aria-pressed={tool === 'erase'}
            title="Eraser (4 or E)"
            onClick={(e) => {
              blurMouseClick(e);
              selectTool('erase');
            }}
          >
            <EraserGlyph />
            <span className="sled__btn-label">Erase</span>
          </button>
          <button
            type="button"
            className="sled__btn"
            aria-pressed={tool === 'pan'}
            title="Pan canvas (5, H, or Space+drag)"
            onClick={(e) => {
              blurMouseClick(e);
              selectTool('pan');
            }}
          >
            <PanGlyph />
            <span className="sled__btn-label">Pan</span>
          </button>
        </div>

        <span className="sled__sep" aria-hidden="true" />

        <div className="sled__group" role="group" aria-label="Edit history">
          <button
            type="button"
            className="sled__btn sled__btn--icon"
            title="Undo (Ctrl+Z or Z)"
            aria-label="Undo"
            disabled={!canUndo}
            onClick={(e) => {
              blurMouseClick(e);
              doUndo();
            }}
          >
            <UndoGlyph />
          </button>
          <button
            type="button"
            className="sled__btn sled__btn--icon"
            title="Redo (Ctrl+Y or Y)"
            aria-label="Redo"
            disabled={!canRedo}
            onClick={(e) => {
              blurMouseClick(e);
              doRedo();
            }}
          >
            <RedoGlyph />
          </button>
          <button
            type="button"
            className="sled__btn sled__btn--icon"
            title="Clear all lines"
            aria-label="Clear track"
            disabled={lineCount === 0}
            onClick={(e) => {
              blurMouseClick(e);
              doClear();
            }}
          >
            <ClearGlyph />
          </button>
        </div>

        <span className="sled__sep" aria-hidden="true" />

        <div className="sled__group" role="group" aria-label="Zoom">
          <button
            type="button"
            className="sled__btn sled__btn--icon"
            title="Zoom out (-)"
            aria-label="Zoom out"
            onClick={(e) => {
              blurMouseClick(e);
              zoomAt(1 / 1.2);
            }}
          >
            -
          </button>
          <button
            type="button"
            className="sled__btn sled__btn--zoom"
            title="Reset zoom to 100%"
            onClick={(e) => {
              blurMouseClick(e);
              resetZoom();
            }}
          >
            {zoomPct}%
          </button>
          <button
            type="button"
            className="sled__btn sled__btn--icon"
            title="Zoom in (+)"
            aria-label="Zoom in"
            onClick={(e) => {
              blurMouseClick(e);
              zoomAt(1.2);
            }}
          >
            +
          </button>
        </div>

        <span className="sled__sep" aria-hidden="true" />

        <div className="sled__group" role="group" aria-label="Tracks and sharing">
          <select
            className="sled__select"
            aria-label="Select track"
            value={trackChoice}
            onChange={(e) => {
              const val = e.target.value;
              if (val === 'saved') doLoadSaved();
              else doLoadPreset(val);
              canvasRef.current?.focus({ preventScroll: true });
            }}
          >
            {TRACKS.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
            {(hasSaved || trackChoice === 'saved') && (
              <option value="saved">Saved Track</option>
            )}
            {trackChoice === 'shared' && (
              <option value="shared" disabled>
                Shared Link
              </option>
            )}
            {trackChoice === 'custom' && (
              <option value="custom" disabled>
                Custom Sketch
              </option>
            )}
          </select>

          <button
            type="button"
            className="sled__btn"
            title="Save track to browser storage"
            onClick={(e) => {
              blurMouseClick(e);
              doSave();
            }}
          >
            Save
          </button>
          <button
            type="button"
            className="sled__btn"
            title="Load saved track"
            disabled={!hasSaved}
            onClick={(e) => {
              blurMouseClick(e);
              doLoadSaved();
            }}
          >
            Load
          </button>
          <button
            type="button"
            className="sled__btn"
            title="Copy shareable track link"
            onClick={(e) => {
              blurMouseClick(e);
              doShare();
            }}
          >
            <ShareGlyph />
            <span className="sled__btn-label">Share</span>
          </button>
          {shareNote && <span className="sled__share-note">{shareNote}</span>}
        </div>

        <span className="sled__bar-spacer" />

        <button
          type="button"
          className="sled__btn sled__btn--icon"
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

      <div ref={stageRef} className="sled__stage">
        <canvas
          ref={canvasRef}
          className="sled__canvas"
          tabIndex={0}
          data-tool={tool}
          data-panning={panningCursor}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endGesture}
          onPointerCancel={endGesture}
          onPointerLeave={onPointerLeave}
          onContextMenu={onContextMenu}
          aria-label={
            touch
              ? 'Sled Lines drafting canvas. Drag to draw track, two fingers to move and zoom.'
              : 'Sled Lines drafting canvas. Drag to draw track, right-drag or Space-drag to pan, scroll or pinch to zoom.'
          }
        />

        <div className="sled__hud">
          <span className="sled__hud-mode" data-mode={mode}>
            {isPlaying ? 'Play' : 'Edit'}
          </span>
          <span>Speed {hud.speed}</span>
          <span>Dist {hud.dist}m</span>
          <span>Lines {lineCount}</span>
          {isPlaying && (hud.end || !hud.mounted) && (
            <>
              <span className="sled__hud-dismount">
                {!hud.mounted ? 'Dismounted' : hud.end === 'off' ? 'Off the track' : 'Ride over'}
              </span>
              <button
                type="button"
                className="sled__hud-restart"
                title="Restart from start flag (R)"
                onClick={(e) => {
                  blurMouseClick(e);
                  doBackToFlag();
                }}
              >
                {touch ? 'Restart' : 'Restart (R)'}
              </button>
            </>
          )}
        </div>

        <div className="sled__hint" data-hidden={hintDismissed}>
          <span>{touch ? 'Drag to draw your own track · Two fingers move and zoom' : 'Drag to draw your own track · Space Play/Stop'}</span>
          <button
            type="button"
            className="sled__hint-close"
            aria-label="Dismiss hint"
            onClick={() => setHintDismissed(true)}
          >
            <CloseGlyph />
          </button>
        </div>

        {!active && (
          <div className="sled__paused">
            <strong>PAUSED</strong>
            <span>{touch ? 'Tap to resume' : 'Click the window to resume'}</span>
          </div>
        )}
      </div>

      <div className="sled__keys">
        1 Track · 2 Boost · 3 Scenery · 4/E Erase · 5/H Pan · Space Play/Stop · R Flag · Ctrl+Z/Y Undo/Redo · Wheel/Pinch Zoom
      </div>

      <div className="sr-only" aria-live="polite">
        {liveMsg}
      </div>
    </div>
  );
}
