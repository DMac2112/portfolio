import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import './disktidy.css';
import type { AppProps } from '../../types';
import { useOSStore } from '../../store/osStore';
import { useSystem } from '../../context/SystemContext';
import { useGameLoop } from '../../hooks/useGameLoop';
import { ownsShortcut, useProgramVisible } from '../../hooks/useProgramVisible';
import { canvasDpr } from '../../hooks/canvasDpr';
import {
  CLUSTER_KIND_CONTIGUOUS,
  CLUSTER_KIND_FRAGMENTED,
  CLUSTER_KIND_UNMOVABLE,
  buildVolumeReport,
  createDiskState,
  inspectCluster,
  scatterDisk,
  setSpeed,
  startAnalyse,
  startTidy,
  stepDisk,
  stopDisk,
  togglePause,
  type DiskEvent,
  type DiskPhase,
  type DiskState,
  type GridPreset,
  type SpeedMode,
} from './engine';
import { HddSound } from './hddSound';

const STORAGE_KEY = 'dmos.v1.disktidy';

interface HudSnapshot {
  phase: DiskPhase;
  resumePhase: 'analysing' | 'tidying';
  speed: SpeedMode;
  totalMoves: number;
  progressPct: number;
  fragmentedPct: number;
  initialFragmentedPct: number;
  headIndex: number;
  scanIndex: number;
  totalClusters: number;
  completedRuns: number;
  analysed: boolean;
  currentOp: string;
  readingIndex: number;
  writingIndex: number;
}

function loadCompletedRuns(): number {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as { completedRuns?: unknown };
    if (typeof parsed.completedRuns === 'number' && Number.isFinite(parsed.completedRuns)) {
      return Math.max(0, Math.floor(parsed.completedRuns));
    }
    return 0;
  } catch {
    return 0;
  }
}

function saveCompletedRuns(completedRuns: number): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ completedRuns }));
  } catch {
    /* ignore storage quota / private mode */
  }
}

function snapshotHud(state: DiskState): HudSnapshot {
  return {
    phase: state.phase,
    resumePhase: state.resumePhase,
    speed: state.speed,
    totalMoves: state.totalMoves,
    progressPct: state.progressPct,
    fragmentedPct: state.fragmentedPct,
    initialFragmentedPct: state.initialFragmentedPct,
    headIndex: state.headIndex,
    scanIndex: state.scanIndex,
    totalClusters: state.totalClusters,
    completedRuns: state.completedRuns,
    analysed: state.analysed,
    currentOp: state.currentOp,
    readingIndex: state.readingIndex,
    writingIndex: state.writingIndex,
  };
}

function formatPct(pct: number): string {
  if (Math.abs(pct) < 0.05) return '0%';
  return `${pct.toFixed(1)}%`;
}

function findCvFileId(state: DiskState): number {
  for (let i = 0; i < state.files.length; i++) {
    if (state.files[i].isCv) return state.files[i].id;
  }
  return -1;
}

/**
 * Draws the cluster map with zero per-frame heap allocations.
 */
function drawClusterMap(
  canvas: HTMLCanvasElement,
  state: DiskState,
  hoveredIndex: number,
  selectedIndex: number,
  reducedMotion: boolean,
): void {
  const cw = canvas.clientWidth;
  const ch = canvas.clientHeight;
  if (cw <= 0 || ch <= 0) return;

  const dpr = canvasDpr(canvas);
  const targetW = Math.max(1, Math.round(cw * dpr));
  const targetH = Math.max(1, Math.round(ch * dpr));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Background gutter
  ctx.fillStyle = '#e6e4d6';
  ctx.fillRect(0, 0, cw, ch);

  const cols = state.cols;
  const rows = state.rows;
  const total = state.totalClusters;
  const cellW = cw / cols;
  const cellH = ch / rows;
  const clusters = state.clusters;
  const kinds = state.clusterKinds;
  const cvFileId = findCvFileId(state);

  const showActive = !reducedMotion;
  const readIdx = showActive ? state.readingIndex : -1;
  const writeIdx = showActive ? state.writingIndex : -1;
  const scanIdx = showActive && state.phase === 'analysing' ? state.scanIndex : -1;

  // Pass 1: Base cell fills & crisp bevels
  for (let i = 0; i < total; i++) {
    const c = i % cols;
    const r = (i / cols) | 0;
    const x0 = Math.round(c * cellW);
    const x1 = Math.round((c + 1) * cellW);
    const y0 = Math.round(r * cellH);
    const y1 = Math.round((r + 1) * cellH);
    const rawW = x1 - x0;
    const rawH = y1 - y0;
    const w = rawW >= 4 ? rawW - 1 : Math.max(1, rawW);
    const h = rawH >= 4 ? rawH - 1 : Math.max(1, rawH);

    if (i === readIdx) {
      ctx.fillStyle = '#fff0b3';
      ctx.fillRect(x0, y0, w, h);
      if (w >= 3 && h >= 3) {
        ctx.fillStyle = '#f4b838';
        ctx.fillRect(x0 + 1, y0 + 1, w - 2, h - 2);
      }
      continue;
    }

    if (i === writeIdx) {
      ctx.fillStyle = '#d2ffca';
      ctx.fillRect(x0, y0, w, h);
      if (w >= 3 && h >= 3) {
        ctx.fillStyle = '#58c448';
        ctx.fillRect(x0 + 1, y0 + 1, w - 2, h - 2);
      }
      continue;
    }

    const kind = kinds[i];
    if (kind === CLUSTER_KIND_CONTIGUOUS) {
      ctx.fillStyle = '#2864c8';
      ctx.fillRect(x0, y0, w, h);
      if (h >= 3) {
        ctx.fillStyle = '#5890e8';
        ctx.fillRect(x0, y0, w, 1);
        ctx.fillStyle = '#194494';
        ctx.fillRect(x0, y0 + h - 1, w, 1);
      }
    } else if (kind === CLUSTER_KIND_FRAGMENTED) {
      ctx.fillStyle = '#d9483b';
      ctx.fillRect(x0, y0, w, h);
    } else if (kind === CLUSTER_KIND_UNMOVABLE) {
      ctx.fillStyle = '#3a7a5c';
      ctx.fillRect(x0, y0, w, h);
      if (w >= 3 && h >= 3) {
        const notch = w >= 5 && h >= 5 ? 2 : 1;
        ctx.fillStyle = '#9ad4b6';
        ctx.fillRect(x0 + 1, y0 + 1, notch, notch);
      }
      if (clusters[i] === cvFileId && w >= 4 && h >= 4) {
        ctx.fillStyle = '#f6cf5b';
        const dotX = x0 + Math.floor(w / 2);
        const dotY = y0 + Math.floor(h / 2);
        ctx.fillRect(dotX, dotY, w >= 7 ? 2 : 1, h >= 7 ? 2 : 1);
      }
    } else {
      // Free cluster
      ctx.fillStyle = '#dfdacf';
      ctx.fillRect(x0, y0, w, h);
      if (w >= 3 && h >= 3) {
        ctx.fillStyle = '#f6f5ee';
        ctx.fillRect(x0 + 1, y0 + 1, w - 2, h - 2);
      }
    }
  }

  // Pass 2: Batched diagonal hatch stripes for fragmented cells (single stroke call)
  ctx.beginPath();
  for (let i = 0; i < total; i++) {
    if (i === readIdx || i === writeIdx) continue;
    if (kinds[i] !== CLUSTER_KIND_FRAGMENTED) continue;
    const c = i % cols;
    const r = (i / cols) | 0;
    const x0 = Math.round(c * cellW);
    const x1 = Math.round((c + 1) * cellW);
    const y0 = Math.round(r * cellH);
    const y1 = Math.round((r + 1) * cellH);
    const rawW = x1 - x0;
    const rawH = y1 - y0;
    const w = rawW >= 4 ? rawW - 1 : Math.max(1, rawW);
    const h = rawH >= 4 ? rawH - 1 : Math.max(1, rawH);
    if (w >= 3 && h >= 3) {
      ctx.moveTo(x0 + 1, y0 + h - 1);
      ctx.lineTo(x0 + w - 1, y0 + 1);
    }
  }
  ctx.strokeStyle = '#f39c94';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Pass 3: Analyse scan bar & faint trail
  if (scanIdx >= 0) {
    const trailStart = scanIdx > 14 ? scanIdx - 14 : 0;
    for (let i = trailStart; i <= scanIdx; i++) {
      const c = i % cols;
      const r = (i / cols) | 0;
      const x0 = Math.round(c * cellW);
      const x1 = Math.round((c + 1) * cellW);
      const y0 = Math.round(r * cellH);
      const y1 = Math.round((r + 1) * cellH);
      const rawW = x1 - x0;
      const rawH = y1 - y0;
      const w = rawW >= 4 ? rawW - 1 : Math.max(1, rawW);
      const h = rawH >= 4 ? rawH - 1 : Math.max(1, rawH);

      if (i === scanIdx) {
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(x0, y0, w, h);
        if (w >= 3 && h >= 3) {
          ctx.fillStyle = '#e0f7ff';
          ctx.fillRect(x0 + 1, y0 + 1, w - 2, h - 2);
        }
      } else {
        const dist = scanIdx - i;
        ctx.fillStyle = dist <= 4 ? 'rgba(56, 189, 248, 0.48)' : 'rgba(56, 189, 248, 0.2)';
        ctx.fillRect(x0, y0, w, h);
      }
    }
  }

  // Pass 4: Selected and hovered double outline
  for (let pass = 0; pass < 2; pass++) {
    const targetIdx = pass === 0 ? selectedIndex : hoveredIndex;
    if (targetIdx < 0 || targetIdx >= total) continue;
    if (pass === 1 && hoveredIndex === selectedIndex) continue;

    const c = targetIdx % cols;
    const r = (targetIdx / cols) | 0;
    const x0 = Math.round(c * cellW);
    const x1 = Math.round((c + 1) * cellW);
    const y0 = Math.round(r * cellH);
    const y1 = Math.round((r + 1) * cellH);
    const rawW = x1 - x0;
    const rawH = y1 - y0;
    const w = rawW >= 4 ? rawW - 1 : Math.max(1, rawW);
    const h = rawH >= 4 ? rawH - 1 : Math.max(1, rawH);

    ctx.strokeStyle = '#0b2247';
    ctx.lineWidth = 2;
    ctx.strokeRect(x0 - 0.5, y0 - 0.5, w + 1, h + 1);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1;
    ctx.strokeRect(x0 + 0.5, y0 + 0.5, Math.max(1, w - 1), Math.max(1, h - 1));
  }
}

function DriveSvg(): JSX.Element {
  return (
    <svg className="disktidy__drive-icon" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 12L6 5h12l3 7v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6z" fill="#c9ccd1" stroke="#474d57" strokeWidth="1.2" />
      <path d="M6 5h12l2.6 6.2H3.4L6 5z" fill="#e6e8ec" />
      <rect x="4" y="13" width="16" height="5" rx="0.5" fill="#7d8490" stroke="#3b4048" strokeWidth="0.9" />
      <rect x="5.5" y="14.5" width="9" height="2" fill="#434852" />
      <circle cx="17.5" cy="15.5" r="1.2" fill="#4ade4a" stroke="#1d5b1d" strokeWidth="0.6" />
    </svg>
  );
}

function LegendSwatch({ kind }: { kind: 'contiguous' | 'fragmented' | 'unmovable' | 'reading' | 'writing' | 'free' }): JSX.Element {
  return (
    <svg className="disktidy__swatch" width="12" height="12" viewBox="0 0 12 12" shapeRendering="crispEdges" aria-hidden="true">
      {kind === 'contiguous' && (
        <>
          <rect x="0" y="0" width="12" height="12" fill="#2864c8" />
          <rect x="0" y="0" width="12" height="2" fill="#5890e8" />
          <rect x="0" y="10" width="12" height="2" fill="#194494" />
        </>
      )}
      {kind === 'fragmented' && (
        <>
          <rect x="0" y="0" width="12" height="12" fill="#d9483b" />
          <path d="M1 11L11 1" stroke="#f39c94" strokeWidth="1.5" />
        </>
      )}
      {kind === 'unmovable' && (
        <>
          <rect x="0" y="0" width="12" height="12" fill="#3a7a5c" />
          <rect x="2" y="2" width="3" height="3" fill="#9ad4b6" />
        </>
      )}
      {kind === 'reading' && (
        <>
          <rect x="0" y="0" width="12" height="12" fill="#fff0b3" />
          <rect x="2" y="2" width="8" height="8" fill="#f4b838" />
        </>
      )}
      {kind === 'writing' && (
        <>
          <rect x="0" y="0" width="12" height="12" fill="#d2ffca" />
          <rect x="2" y="2" width="8" height="8" fill="#58c448" />
        </>
      )}
      {kind === 'free' && (
        <>
          <rect x="0" y="0" width="12" height="12" fill="#dfdacf" />
          <rect x="1" y="1" width="10" height="10" fill="#f6f5ee" />
        </>
      )}
    </svg>
  );
}

export default function DiskTidyApp({ windowId, focused }: AppProps): JSX.Element {
  const { prefs, device, input } = useSystem();
  const visible = useProgramVisible();
  const minimized = useOSStore((st) => st.windows[windowId]?.state === 'minimized');
  const active = focused && visible && !minimized;

  const preset: GridPreset = device === 'phone' ? 'phone' : 'desktop';

  const diskRef = useRef<DiskState | null>(null);
  if (!diskRef.current) {
    diskRef.current = createDiskState({
      preset,
      completedRuns: loadCompletedRuns(),
    });
  }

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const soundRef = useRef<HddSound | null>(null);
  const eventsRef = useRef<DiskEvent[]>([]);
  const hoveredRef = useRef<number>(-1);
  const selectedRef = useRef<number>(-1);
  const mutedRef = useRef<boolean>(prefs.muted);
  const reducedMotionRef = useRef<boolean>(prefs.reducedMotion);

  mutedRef.current = prefs.muted;
  reducedMotionRef.current = prefs.reducedMotion;

  const [hud, setHud] = useState<HudSnapshot>(() => snapshotHud(diskRef.current!));
  const [hoveredIndex, setHoveredIndex] = useState<number>(-1);
  const [selectedIndex, setSelectedIndex] = useState<number>(-1);
  const [cvOpenedNotice, setCvOpenedNotice] = useState<boolean>(false);
  const [showCompleteBanner, setShowCompleteBanner] = useState<boolean>(false);
  const [showReport, setShowReport] = useState<boolean>(false);

  const repaint = useCallback(() => {
    const canvas = canvasRef.current;
    const disk = diskRef.current;
    if (!canvas || !disk) return;
    drawClusterMap(canvas, disk, hoveredRef.current, selectedRef.current, reducedMotionRef.current);
  }, []);

  const syncHud = useCallback(() => {
    if (!diskRef.current) return;
    setHud(snapshotHud(diskRef.current));
  }, []);

  // Initialize and dispose procedural HDD sound synthesizer
  useEffect(() => {
    const sfx = new HddSound();
    soundRef.current = sfx;
    return () => {
      sfx.dispose();
      soundRef.current = null;
    };
  }, []);

  // Adapt grid preset if device mode crosses phone/desktop while idle
  useEffect(() => {
    const disk = diskRef.current;
    if (!disk || disk.preset === preset) return;
    // A turned phone must not throw away a result or a half-tidied disk.
    if (disk.phase === 'idle' && disk.totalMoves === 0) {
      diskRef.current = createDiskState({
        preset,
        completedRuns: disk.completedRuns,
      });
      hoveredRef.current = -1;
      selectedRef.current = -1;
      setHoveredIndex(-1);
      setSelectedIndex(-1);
      setCvOpenedNotice(false);
      setShowCompleteBanner(false);
      syncHud();
      repaint();
    }
  }, [preset, repaint, syncHud]);

  // Motor hum runs ONLY when window is active, unmuted, and analysing/tidying
  const motorRunning = active && (hud.phase === 'analysing' || hud.phase === 'tidying');
  useEffect(() => {
    soundRef.current?.setMotorRunning(motorRunning, prefs.muted);
  }, [motorRunning, prefs.muted]);

  // Repaint on mount, window resize, and state changes
  useEffect(() => {
    repaint();
  }, [repaint, hud, hoveredIndex, selectedIndex, prefs.reducedMotion]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    let frame = 0;
    // One frame later: painting changes the size again, which Safari reports as a loop.
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => repaint());
    });
    ro.observe(canvas);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
    };
  }, [repaint]);

  const openCvWindow = useCallback(() => {
    useOSStore.getState().open('resume');
    setCvOpenedNotice(true);
  }, []);

  const handleAnalyse = useCallback(() => {
    const disk = diskRef.current;
    if (!disk) return;
    if (disk.phase === 'analysing' || disk.phase === 'tidying') return;
    setShowCompleteBanner(false);
    setCvOpenedNotice(false);
    startAnalyse(disk);
    syncHud();
    repaint();
  }, [repaint, syncHud]);

  const handleTidy = useCallback(() => {
    const disk = diskRef.current;
    if (!disk) return;
    if (disk.phase === 'paused') {
      togglePause(disk);
      syncHud();
      repaint();
      return;
    }
    if (disk.phase === 'analysing' || disk.phase === 'tidying') return;
    // Nothing left to move (also after analysing a finished disk): scatter it first.
    if (disk.phase === 'done' || disk.scanCursor >= disk.totalClusters) {
      setShowCompleteBanner(false);
      scatterDisk(disk);
      startTidy(disk);
      syncHud();
      repaint();
      return;
    }
    setShowCompleteBanner(false);
    startTidy(disk);
    syncHud();
    repaint();
  }, [repaint, syncHud]);

  const handlePause = useCallback(() => {
    const disk = diskRef.current;
    if (!disk) return;
    if (disk.phase !== 'analysing' && disk.phase !== 'tidying' && disk.phase !== 'paused') return;
    togglePause(disk);
    syncHud();
    repaint();
  }, [repaint, syncHud]);

  const handleStop = useCallback(() => {
    const disk = diskRef.current;
    if (!disk) return;
    if (disk.phase !== 'analysing' && disk.phase !== 'tidying' && disk.phase !== 'paused') return;
    stopDisk(disk);
    syncHud();
    repaint();
  }, [repaint, syncHud]);

  const handleSpeed = useCallback(
    (next: SpeedMode) => {
      const disk = diskRef.current;
      if (!disk) return;
      setSpeed(disk, next);
      syncHud();
    },
    [syncHud],
  );

  const handleScatter = useCallback(() => {
    const disk = diskRef.current;
    if (!disk) return;
    setShowCompleteBanner(false);
    setCvOpenedNotice(false);
    hoveredRef.current = -1;
    selectedRef.current = -1;
    setHoveredIndex(-1);
    setSelectedIndex(-1);
    scatterDisk(disk);
    syncHud();
    repaint();
  }, [repaint, syncHud]);

  const handleScatterAndTidy = useCallback(() => {
    const disk = diskRef.current;
    if (!disk) return;
    setShowCompleteBanner(false);
    setShowReport(false);
    setCvOpenedNotice(false);
    hoveredRef.current = -1;
    selectedRef.current = -1;
    setHoveredIndex(-1);
    setSelectedIndex(-1);
    scatterDisk(disk);
    startTidy(disk);
    syncHud();
    repaint();
  }, [repaint, syncHud]);

  const hudAccumRef = useRef(0);

  // Simulation tick — only scheduled when active (focused && visible && !minimized)
  const tick = useCallback(
    (dt: number) => {
      const disk = diskRef.current;
      if (!disk) return;
      if (disk.phase !== 'analysing' && disk.phase !== 'tidying') return;

      const events = eventsRef.current;
      events.length = 0;

      const prevPhase = disk.phase;
      const prevScanIndex = disk.scanIndex;
      stepDisk(disk, dt, events, { reducedMotion: reducedMotionRef.current });

      const sfx = soundRef.current;
      const muted = mutedRef.current;
      let completed = false;

      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        if (ev.type === 'move') {
          sfx?.playTick(ev.seekDist, disk.totalClusters, muted);
        } else if (ev.type === 'complete') {
          completed = true;
        }
      }

      if (completed) {
        saveCompletedRuns(disk.completedRuns);
        sfx?.setMotorRunning(false, true);
        sfx?.playComplete(muted);
        setShowCompleteBanner(true);
      }

      // The map is painted as it changes; the numbers around it ten times a second.
      hudAccumRef.current += dt;
      const phaseChanged = disk.phase !== prevPhase;
      if (events.length > 0 || phaseChanged || disk.scanIndex !== prevScanIndex) {
        repaint();
        if (phaseChanged || hudAccumRef.current >= 0.1) {
          hudAccumRef.current = 0;
          syncHud();
        }
      }
    },
    [repaint, syncHud],
  );

  useGameLoop(tick, active);

  // Keyboard shortcuts when window is active
  useEffect(() => {
    if (!active) return;

    const onKeyDown = (e: KeyboardEvent): void => {
      if (!ownsShortcut(e, canvasRef.current)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement
      ) {
        return;
      }

      if (e.key === 'Escape') {
        if (showReport) {
          e.preventDefault();
          e.stopImmediatePropagation();
          setShowReport(false);
          return;
        }
        if (showCompleteBanner) {
          e.preventDefault();
          e.stopImmediatePropagation();
          setShowCompleteBanner(false);
          return;
        }
        return;
      }

      if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        setShowReport((prev) => !prev);
        return;
      }

      if (showReport) return;

      if (e.key === 'Enter') {
        if (target instanceof HTMLButtonElement || target instanceof HTMLAnchorElement) return;
        e.preventDefault();
        handleTidy();
      } else if (e.key === ' ') {
        if (target instanceof HTMLButtonElement || target instanceof HTMLAnchorElement) return;
        e.preventDefault();
        handlePause();
      } else if (e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        handleAnalyse();
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        handleStop();
      } else if (e.key === '1') {
        e.preventDefault();
        handleSpeed(1);
      } else if (e.key === '4') {
        e.preventDefault();
        handleSpeed(4);
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    active,
    handleAnalyse,
    handlePause,
    handleSpeed,
    handleStop,
    handleTidy,
    showCompleteBanner,
    showReport,
  ]);

  const clusterAtPointer = useCallback((clientX: number, clientY: number): number => {
    const canvas = canvasRef.current;
    const disk = diskRef.current;
    if (!canvas || !disk) return -1;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return -1;
    const col = Math.floor(((clientX - rect.left) / rect.width) * disk.cols);
    const row = Math.floor(((clientY - rect.top) / rect.height) * disk.rows);
    if (col < 0 || col >= disk.cols || row < 0 || row >= disk.rows) return -1;
    return row * disk.cols + col;
  }, []);

  const handleCanvasPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      if (e.pointerType === 'touch') return;
      const idx = clusterAtPointer(e.clientX, e.clientY);
      if (idx !== hoveredRef.current) {
        hoveredRef.current = idx;
        setHoveredIndex(idx);
      }
    },
    [clusterAtPointer],
  );

  const handleCanvasPointerLeave = useCallback(() => {
    if (hoveredRef.current !== -1) {
      hoveredRef.current = -1;
      setHoveredIndex(-1);
    }
  }, []);

  const handleCanvasPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      const idx = clusterAtPointer(e.clientX, e.clientY);
      if (idx < 0) return;
      selectedRef.current = idx;
      setSelectedIndex(idx);
      const disk = diskRef.current;
      const info = disk ? inspectCluster(disk, idx) : null;
      if (!info?.file?.isCv) {
        setCvOpenedNotice(false);
      }
    },
    [clusterAtPointer],
  );

  const handleCanvasClick = useCallback(
    (e: ReactMouseEvent<HTMLCanvasElement>) => {
      const idx = clusterAtPointer(e.clientX, e.clientY);
      if (idx < 0) return;
      selectedRef.current = idx;
      setSelectedIndex(idx);
      const disk = diskRef.current;
      const info = disk ? inspectCluster(disk, idx) : null;
      if (info?.file?.isCv) {
        openCvWindow();
      } else {
        setCvOpenedNotice(false);
      }
    },
    [clusterAtPointer, openCvWindow],
  );

  const disk = diskRef.current;
  const activeInspectIdx = hoveredIndex >= 0 ? hoveredIndex : selectedIndex;
  const inspection = activeInspectIdx >= 0 ? inspectCluster(disk, activeInspectIdx) : null;

  let inspectorLine =
    input === 'touch'
      ? 'Tap any cluster block to inspect its file and fragmentation.'
      : 'Hover or click any cluster block to inspect its file and fragmentation.';
  if (inspection) {
    const clusterCode = `#${String(inspection.index).padStart(4, '0')}`;
    if (inspection.file) {
      const fragText = inspection.file.unmovable
        ? 'Locked'
        : `${inspection.fragments} ${inspection.fragments === 1 ? 'fragment' : 'fragments'}`;
      let ioSuffix = '';
      if (inspection.isReading) ioSuffix = ' · Reading';
      else if (inspection.isWriting) ioSuffix = ' · Writing';
      inspectorLine = `${clusterCode} · ${inspection.file.path} · ${inspection.file.blocks} blocks · ${fragText}${ioSuffix}`;
    } else {
      inspectorLine = `${clusterCode} · Free space · Unallocated`;
    }
  }

  const isRunning = hud.phase === 'analysing' || hud.phase === 'tidying';
  const isPaused = hud.phase === 'paused';
  const canPause = isRunning || isPaused;
  const canStop = isRunning || isPaused;
  const tidyLabel = isPaused ? 'Resume' : 'Tidy';

  let ledClass = 'disktidy__led';
  if (isRunning) {
    if (prefs.reducedMotion) {
      ledClass += ' disktidy__led--steady';
    } else if (hud.phase === 'analysing') {
      ledClass += ' disktidy__led--scan';
    } else if (hud.writingIndex >= 0 && hud.totalMoves % 2 === 1) {
      ledClass += ' disktidy__led--write';
    } else {
      ledClass += ' disktidy__led--read';
    }
  }

  const isAnalysingProgress =
    hud.phase === 'analysing' || (hud.phase === 'paused' && hud.resumePhase === 'analysing');
  const displayProgressPct = isAnalysingProgress
    ? Math.min(100, Math.max(0, Math.round(((hud.scanIndex + 1) / Math.max(1, hud.totalClusters)) * 100)))
    : hud.progressPct;

  const headPct =
    prefs.reducedMotion && hud.phase !== 'analysing' && hud.phase !== 'done'
      ? 0
      : Math.max(0, Math.min(100, (hud.headIndex / Math.max(1, hud.totalClusters - 1)) * 100));

  const report = showReport ? buildVolumeReport(disk) : null;

  return (
    <div className="disktidy" data-phase={hud.phase}>
      {/* Volume header */}
      <header className="disktidy__header">
        <div className="disktidy__vol">
          <DriveSvg />
          <div className="disktidy__vol-meta">
            <h2 className="disktidy__vol-title">Local Disk (C:)</h2>
            <span className="disktidy__vol-cap">{hud.totalClusters.toLocaleString()} clusters</span>
          </div>
        </div>

        <div className="disktidy__stats">
          <div className="disktidy__led-wrap" title="Drive Activity">
            <span className={ledClass} aria-hidden="true" />
            <span>ACT</span>
          </div>
          <span
            className={`disktidy__badge ${
              hud.fragmentedPct > 0 ? 'disktidy__badge--frag' : 'disktidy__badge--clean'
            }`}
          >
            Fragmented: {formatPct(hud.fragmentedPct)}
          </span>
          <span className="disktidy__badge">Runs: {hud.completedRuns}</span>
        </div>
      </header>

      {/* Idle helper line */}
      {hud.phase === 'idle' && (
        <div className="disktidy__helper">
          {input === 'touch'
            ? 'Tap Tidy to sort Drive C:, or tap any block to inspect it.'
            : 'Click Tidy to sort Drive C:, or click any block to inspect it.'}
        </div>
      )}

      {/* Action toolbar */}
      <div className="disktidy__toolbar" role="toolbar" aria-label="Disk Tidy actions">
        <button
          type="button"
          className="disktidy__btn"
          onClick={handleAnalyse}
          disabled={isRunning}
        >
          Analyse
        </button>

        <button
          type="button"
          className="disktidy__btn disktidy__btn--primary"
          onClick={handleTidy}
          disabled={isRunning}
        >
          {tidyLabel}
        </button>

        <button
          type="button"
          className={`disktidy__btn${isPaused ? ' disktidy__btn--pressed' : ''}`}
          onClick={handlePause}
          disabled={!canPause}
          aria-pressed={isPaused}
        >
          {isPaused ? 'Paused' : 'Pause'}
        </button>

        <button
          type="button"
          className="disktidy__btn"
          onClick={handleStop}
          disabled={!canStop}
        >
          Stop
        </button>

        <span className="disktidy__sep" aria-hidden="true" />

        <div className="disktidy__seg" role="group" aria-label="Speed">
          <button
            type="button"
            className="disktidy__seg-btn"
            aria-pressed={hud.speed === 1}
            onClick={() => handleSpeed(1)}
          >
            1×
          </button>
          <button
            type="button"
            className="disktidy__seg-btn"
            aria-pressed={hud.speed === 4}
            onClick={() => handleSpeed(4)}
          >
            4×
          </button>
        </div>

        <span className="disktidy__spacer" />

        <button
          type="button"
          className="disktidy__btn"
          onClick={() => setShowReport(true)}
        >
          View Report
        </button>

        <button
          type="button"
          className="disktidy__btn"
          onClick={handleScatter}
        >
          Scatter C:
        </button>
      </div>

      {/* Actuator Seek Rail + Sunken Cluster Map */}
      <section className="disktidy__map-section" aria-label="Cluster map">
        <div className="disktidy__rail" aria-hidden="true">
          <div className="disktidy__rail-track">
            <div className="disktidy__rail-head" style={{ left: `${headPct}%` }} />
          </div>
        </div>
        <div className="disktidy__canvas-frame">
          <canvas
            ref={canvasRef}
            className="disktidy__canvas"
            aria-label="Drive C cluster map"
            onPointerMove={handleCanvasPointerMove}
            onPointerLeave={handleCanvasPointerLeave}
            onPointerDown={handleCanvasPointerDown}
            onClick={handleCanvasClick}
          />
        </div>
      </section>

      {/* Progress Strip + Current Operation */}
      <div className="disktidy__progress-row">
        <div
          className="disktidy__progress-track"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={displayProgressPct}
          aria-label="Tidy progress"
        >
          <div
            className="disktidy__progress-fill"
            style={{ width: `${displayProgressPct}%` }}
          />
        </div>
        <span className="disktidy__progress-pct">{displayProgressPct}%</span>
        <span className="disktidy__op-text" title={hud.currentOp}>
          {hud.currentOp}
        </span>
      </div>

      {/* Legend */}
      <div className="disktidy__legend" aria-label="Cluster legend">
        <span className="disktidy__legend-item">
          <LegendSwatch kind="contiguous" />
          Contiguous
        </span>
        <span className="disktidy__legend-item">
          <LegendSwatch kind="fragmented" />
          Fragmented
        </span>
        <span className="disktidy__legend-item">
          <LegendSwatch kind="unmovable" />
          Unmovable
        </span>
        <span className="disktidy__legend-item">
          <LegendSwatch kind="reading" />
          Reading
        </span>
        <span className="disktidy__legend-item">
          <LegendSwatch kind="writing" />
          Writing
        </span>
        <span className="disktidy__legend-item">
          <LegendSwatch kind="free" />
          Free
        </span>
      </div>

      {/* Cluster Inspector Bar */}
      <div className="disktidy__inspector" aria-live="polite">
        <span className="disktidy__inspector-text" title={inspectorLine}>
          {inspectorLine}
        </span>
        <div className="disktidy__inspector-actions">
          {cvOpenedNotice && (
            <span className="disktidy__inspector-notice">Opened CV.pdf</span>
          )}
          {inspection?.file?.isCv && (
            <button
              type="button"
              className="disktidy__cv-btn"
              onClick={openCvWindow}
            >
              Open CV.pdf
            </button>
          )}
        </div>
      </div>

      {/* Keyboard shortcut bar (desktop) */}
      <div className="disktidy__keys" aria-hidden="true">
        Enter Tidy · Space Pause · A Analyse · S Stop · 1/4 Speed · R Report
      </div>

      {/* Completion Banner Overlay */}
      {showCompleteBanner && !showReport && (
        <div className="disktidy__overlay" role="dialog" aria-modal="true" aria-labelledby="dt-complete-title">
          <div className="disktidy__dialog">
            <div className="disktidy__dialog-titlebar">
              <span id="dt-complete-title">Disk Tidy</span>
              <button
                type="button"
                className="disktidy__dialog-close"
                aria-label="Close completion dialog"
                onClick={() => setShowCompleteBanner(false)}
              >
                ×
              </button>
            </div>
            <div className="disktidy__dialog-body">
              <h3 className="disktidy__dialog-heading">Tidy Complete</h3>
              <p className="disktidy__dialog-summary">
                Drive C: fragmentation reduced from {formatPct(hud.initialFragmentedPct)} to{' '}
                {formatPct(hud.fragmentedPct)} in {hud.totalMoves} moves.
              </p>
            </div>
            <div className="disktidy__dialog-actions">
              <button
                type="button"
                className="disktidy__btn"
                onClick={() => {
                  setShowCompleteBanner(false);
                  setShowReport(true);
                }}
              >
                View Report
              </button>
              <button
                type="button"
                className="disktidy__btn disktidy__btn--primary"
                onClick={handleScatterAndTidy}
              >
                Scatter &amp; Tidy Again
              </button>
              <button
                type="button"
                className="disktidy__btn"
                autoFocus
                onClick={() => setShowCompleteBanner(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Volume Report Modal */}
      {showReport && report && (
        <div className="disktidy__overlay" role="dialog" aria-modal="true" aria-labelledby="dt-report-title">
          <div className="disktidy__dialog disktidy__dialog--report">
            <div className="disktidy__dialog-titlebar">
              <span id="dt-report-title">Volume Report — Local Disk (C:)</span>
              <button
                type="button"
                className="disktidy__dialog-close"
                aria-label="Close volume report"
                onClick={() => setShowReport(false)}
              >
                ×
              </button>
            </div>
            <div className="disktidy__dialog-body">
              <div className="disktidy__report-grid">
                <span className="disktidy__report-k">Volume</span>
                <span className="disktidy__report-v">{report.volumeLabel}</span>

                <span className="disktidy__report-k">Cluster map</span>
                <span className="disktidy__report-v">
                  {report.totalClusters.toLocaleString()} clusters ({report.usedClusters.toLocaleString()} used,{' '}
                  {report.freeClusters.toLocaleString()} free)
                </span>

                <span className="disktidy__report-k">Fragmentation</span>
                <span className="disktidy__report-v">
                  {formatPct(report.initialFragmentedPct)} → {formatPct(report.finalFragmentedPct)}
                </span>

                <span className="disktidy__report-k">Files tidied</span>
                <span className="disktidy__report-v">
                  {report.filesDefragged} of {report.fileCount}
                </span>

                <span className="disktidy__report-k">Largest contiguous free space</span>
                <span className="disktidy__report-v">
                  {report.largestFreeRun.toLocaleString()} clusters
                </span>

                <span className="disktidy__report-k">Completed tidies</span>
                <span className="disktidy__report-v">{report.completedRuns}</span>
              </div>

              <div>
                <div className="disktidy__report-k" style={{ marginBottom: '4px' }}>
                  Locked / Unmovable files
                </div>
                <ul className="disktidy__locked-list">
                  {report.unmovableFiles.map((filePath) => {
                    const isCv = filePath.includes('CV.pdf');
                    return (
                      <li key={filePath} className="disktidy__locked-item">
                        <span>{filePath}</span>
                        {isCv && (
                          <button
                            type="button"
                            className="disktidy__cv-btn"
                            onClick={openCvWindow}
                          >
                            Open
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
            <div className="disktidy__dialog-actions">
              <button
                type="button"
                className="disktidy__btn disktidy__btn--primary"
                autoFocus
                onClick={() => setShowReport(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
