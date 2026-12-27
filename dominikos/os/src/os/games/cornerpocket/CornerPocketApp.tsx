// Corner Pocket — eight-ball pool inside DominikOS. Rules in engine.ts, paint in scene.ts.
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { AppProps } from '../../types';
import { useOSStore } from '../../store/osStore';
import { useGameLoop } from '../../hooks/useGameLoop';
import { ownsShortcut, useProgramVisible } from '../../hooks/useProgramVisible';
import { canvasDpr } from '../../hooks/canvasDpr';
import { useSystem } from '../../context/SystemContext';
import { noise, sweep, tone } from '../../sound';
import {
  BALL_R,
  PLAY_H,
  PLAY_W,
  computeAimPreview,
  createGame,
  findNearestValidCueSpot,
  isValidCuePlacement,
  longestRunOverall,
  placeCueBall,
  resetRack,
  setAimAngle,
  setMode,
  setSpin,
  step,
  strikeCue,
  type AimPreview,
  type BallGroup,
  type CpuLevel,
  type GameMode,
  type PlayerIndex,
  type PoolEvent,
  type PoolState,
  type TurnPhase,
} from './engine';
import {
  BALL_COLORS,
  TABLE_H,
  TABLE_W,
  addChalkPuff,
  addClackSpark,
  addPocketRipple,
  canvasToCloth,
  clearFx,
  createFx,
  drawScene,
  stepFx,
  type DrawSceneOpts,
  type Fx,
} from './scene';
import './cornerpocket.css';

const STORAGE_KEY = 'dmos.v1.cornerpocket';
const AGAIN_DELAY_MS = 550;
const TAU = Math.PI * 2;

interface SavedPrefs {
  wins: number;
  bestRun: number;
  mode: GameMode;
  cpuLevel: CpuLevel;
}

function loadSaved(): SavedPrefs {
  const fallback: SavedPrefs = { wins: 0, bestRun: 0, mode: 'cpu', cpuLevel: 'good' };
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<SavedPrefs> | null;
    if (!raw || typeof raw !== 'object') return fallback;
    const wins = typeof raw.wins === 'number' && Number.isFinite(raw.wins) && raw.wins >= 0
      ? Math.floor(raw.wins) : 0;
    const bestRun = typeof raw.bestRun === 'number' && Number.isFinite(raw.bestRun) && raw.bestRun >= 0
      ? Math.floor(raw.bestRun) : 0;
    const mode: GameMode = raw.mode === 'two' ? 'two' : 'cpu';
    const cpuLevel: CpuLevel =
      raw.cpuLevel === 'learns' || raw.cpuLevel === 'verygood' ? raw.cpuLevel : 'good';
    return { wins, bestRun, mode, cpuLevel };
  } catch {
    return fallback;
  }
}

function savePrefs(data: SavedPrefs): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    /* private mode or full storage */
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function normalizeAngle(a: number): number {
  let out = a;
  while (out > Math.PI) out -= TAU;
  while (out < -Math.PI) out += TAU;
  return out;
}

function isHumanTurn(s: PoolState): boolean {
  return s.mode === 'two' || s.turn === 0;
}

function inCueCorridor(s: PoolState, clothX: number, clothY: number, maxPerp: number): boolean {
  const cue = s.balls[0];
  if (cue.pocketed) return false;
  const cosA = Math.cos(s.aimAngle);
  const sinA = Math.sin(s.aimAngle);
  const vx = clothX - cue.x;
  const vy = clothY - cue.y;
  const behindProj = vx * -cosA + vy * -sinA;
  const perpDist = Math.abs(vx * -sinA + vy * cosA);
  if (vx * vx + vy * vy <= (BALL_R * 2.5) ** 2) return true;
  return behindProj > 8 && perpDist < maxPerp;
}

function pushCancel(cancels: Array<() => void>, cancel: () => void): void {
  cancels.push(cancel);
  if (cancels.length > 128) {
    cancels.splice(0, 64);
  }
}

function playSound(ev: PoolEvent, clacksPlayed: number, cancels: Array<() => void>): number {
  switch (ev.type) {
    case 'strike': {
      const g = 0.35 + ev.power * 0.65;
      pushCancel(cancels, sweep(0, 460, 140, 0.075, 0.08 * g, 'triangle'));
      pushCancel(cancels, noise(0, 0.036, 0.075 * g, 1850, 'bandpass', 2.2));
      return clacksPlayed;
    }
    case 'ball_hit': {
      if (clacksPlayed >= 10) return clacksPlayed;
      const g = Math.min(1, 0.24 + ev.speed / 720);
      pushCancel(cancels, tone(0, 2500, 0.055, 0.062 * g, 'sine'));
      pushCancel(cancels, tone(0, 4100, 0.038, 0.035 * g, 'triangle'));
      pushCancel(cancels, noise(0, 0.015, 0.038 * g, 3200, 'bandpass', 2.4));
      return clacksPlayed + 1;
    }
    case 'cushion_hit': {
      const g = Math.min(1, 0.25 + ev.speed / 600);
      pushCancel(cancels, sweep(0, 155, 72, 0.085, 0.065 * g, 'sine'));
      pushCancel(cancels, noise(0, 0.045, 0.045 * g, 380, 'lowpass', 1.1));
      return clacksPlayed;
    }
    case 'pocket':
      pushCancel(cancels, sweep(0, 190, 80, 0.09, 0.085, 'triangle'));
      pushCancel(cancels, sweep(0.075, 135, 62, 0.11, 0.07, 'triangle'));
      pushCancel(cancels, noise(0.035, 0.08, 0.045, 740, 'bandpass', 1.8));
      return clacksPlayed;
    case 'foul':
      pushCancel(cancels, tone(0, 310, 0.12, 0.065, 'sine'));
      pushCancel(cancels, tone(0.11, 210, 0.22, 0.065, 'sine'));
      return clacksPlayed;
    case 'win':
      pushCancel(cancels, tone(0, 392, 0.16, 0.06, 'triangle'));
      pushCancel(cancels, tone(0.11, 493.88, 0.18, 0.06, 'triangle'));
      pushCancel(cancels, tone(0.22, 587.33, 0.34, 0.075, 'triangle'));
      return clacksPlayed;
    default:
      return clacksPlayed;
  }
}

interface Hud {
  mode: GameMode;
  cpuLevel: CpuLevel;
  phase: TurnPhase;
  turn: PlayerIndex;
  group0: BallGroup | null;
  group1: BallGroup | null;
  statusText: string;
  winner: PlayerIndex | null;
  winReason: string;
  longestRun: number;
  pocketKey: string;
  spinX: number;
  spinY: number;
}

function hudOf(s: PoolState): Hud {
  return {
    mode: s.mode,
    cpuLevel: s.cpuLevel,
    phase: s.phase,
    turn: s.turn,
    group0: s.groups[0],
    group1: s.groups[1],
    statusText: s.statusText,
    winner: s.winner,
    winReason: s.winReason,
    longestRun: longestRunOverall(s),
    pocketKey: s.pocketOrder.join(','),
    spinX: s.spinX,
    spinY: s.spinY,
  };
}

function groupLabel(g: BallGroup | null): string {
  if (g === 'solids') return 'Solids';
  if (g === 'stripes') return 'Stripes';
  return 'Open';
}

/** What to do right now, in the words of this kind of screen. */
function statusLine(h: Hud, touch: boolean): string {
  const human = h.mode === 'two' || h.turn === 0;
  const who = h.mode === 'two' ? `Player ${h.turn + 1}: ` : '';
  if (h.phase === 'moving') return 'Balls rolling';
  if (human && h.phase === 'ballInHand') return `${who}place the white ball`.replace(/^p/, 'P');
  if (human && h.phase === 'aim' && h.statusText.startsWith('Break')) {
    return touch ? 'Drag to aim, then pull' : 'Move to aim, drag the cue back';
  }
  return h.statusText;
}

function winnerHeadline(mode: GameMode, winner: PlayerIndex | null): string {
  if (winner === null) return 'Rack over';
  if (mode === 'cpu') return winner === 0 ? 'You won' : 'Computer won';
  return winner === 0 ? 'Player 1 won' : 'Player 2 won';
}

export default function CornerPocketApp({ windowId, focused }: AppProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const spinWrapRef = useRef<HTMLDivElement>(null);
  const againRef = useRef<HTMLButtonElement>(null);

  const savedRef = useRef<SavedPrefs>();
  if (!savedRef.current) savedRef.current = loadSaved();

  const gameRef = useRef<PoolState>();
  if (!gameRef.current) {
    gameRef.current = createGame({
      mode: savedRef.current.mode,
      cpuLevel: savedRef.current.cpuLevel,
      seed: 1337,
    });
  }

  const fxRef = useRef<Fx>(createFx());
  const eventsRef = useRef<PoolEvent[]>([]);
  const previewRef = useRef<AimPreview>({
    valid: false,
    contactX: 0,
    contactY: 0,
    hitBallId: null,
    objDirX: 0,
    objDirY: 0,
    legalFirstHit: false,
  });
  const handPosRef = useRef<{ x: number; y: number; valid: boolean }>({
    x: 220,
    y: 220,
    valid: true,
  });
  const drawOptsRef = useRef<DrawSceneOpts>({
    vertical: false,
    preview: previewRef.current,
    pullPower: 0,
    showCue: false,
    handPos: null,
    reducedMotion: false,
  });

  const keysRef = useRef({ left: false, right: false, up: false, down: false, shift: false });
  const spaceChargeRef = useRef<{ charging: boolean; dir: 1 | -1; power: number }>({
    charging: false,
    dir: 1,
    power: 0,
  });
  const canvasDragRef = useRef<{
    active: boolean;
    pointerId: number;
    isMouse: boolean;
    mode: 'none' | 'aim' | 'pull' | 'hand';
    startClothX: number;
    startClothY: number;
    lastAngle: number;
    travel: number;
    pullPower: number;
  }>({
    active: false,
    pointerId: -1,
    isMouse: false,
    mode: 'none',
    startClothX: 0,
    startClothY: 0,
    lastAngle: 0,
    travel: 0,
    pullPower: 0,
  });
  const sliderDragRef = useRef<{
    active: boolean;
    pointerId: number;
    startClient: number;
    power: number;
  }>({
    active: false,
    pointerId: -1,
    startClient: 0,
    power: 0,
  });
  const spinDragRef = useRef<{ active: boolean; pointerId: number }>({ active: false, pointerId: -1 });
  const pullKeyPowerRef = useRef(0);
  const verticalRef = useRef(false);
  const sideRef = useRef(false);
  const sizeDirtyRef = useRef(true);
  const lastSizeRef = useRef({ cssW: 0, cssH: 0, dpr: 0 });
  const soundCancelsRef = useRef<Array<() => void>>([]);
  const lastLiveBaseRef = useRef('');
  const liveFlipRef = useRef(false);
  const overAtRef = useRef(0);
  const rackCountRef = useRef(1);

  const visible = useProgramVisible();
  const minimized = useOSStore((st) => st.windows[windowId]?.state === 'minimized');
  const { prefs, input } = useSystem();
  const touch = input === 'touch';
  const active = focused && visible && !minimized;
  const activeRef = useRef(active);
  activeRef.current = active;

  const [hud, setHud] = useState<Hud>(() => hudOf(gameRef.current!));
  const [bestRun, setBestRun] = useState<number>(() => savedRef.current!.bestRun);
  const [side, setSide] = useState(false);
  const [pullUi, setPullUi] = useState(0);
  const [spinOpen, setSpinOpen] = useState(false);
  const [live, setLive] = useState('');

  const announceLive = useCallback((msg: string) => {
    if (!msg) return;
    if (msg === lastLiveBaseRef.current) {
      liveFlipRef.current = !liveFlipRef.current;
    } else {
      lastLiveBaseRef.current = msg;
      liveFlipRef.current = false;
    }
    setLive(liveFlipRef.current ? `${msg}\u200b` : msg);
  }, []);

  const cancelSounds = useCallback(() => {
    const arr = soundCancelsRef.current;
    for (let i = 0; i < arr.length; i++) {
      arr[i]();
    }
    arr.length = 0;
  }, []);

  useEffect(() => {
    if (!active || prefs.muted) {
      cancelSounds();
    }
  }, [active, prefs.muted, cancelSounds]);

  useEffect(() => cancelSounds, [cancelSounds]);

  const syncHud = useCallback(() => {
    const next = hudOf(gameRef.current!);
    setHud((prev) =>
      (Object.keys(next) as (keyof Hud)[]).every((k) => prev[k] === next[k]) ? prev : next,
    );
  }, []);

  const currentPullPower = useCallback((): number => {
    const s = gameRef.current!;
    if (s.phase === 'cpuThink') {
      const p = s.cpuDuration > 0 ? clamp(1 - Math.max(0, s.cpuTimer) / s.cpuDuration, 0, 1) : 1;
      const target = s.cpuPlan?.power ?? 0.55;
      if (p < 0.55) return 0;
      if (p < 0.92) return ((p - 0.55) / 0.37) * target;
      return target * (1 - (p - 0.92) / 0.08);
    }
    if (spaceChargeRef.current.charging) return spaceChargeRef.current.power;
    if (sliderDragRef.current.active) return sliderDragRef.current.power;
    if (pullKeyPowerRef.current > 0) return pullKeyPowerRef.current;
    if (canvasDragRef.current.active && canvasDragRef.current.mode === 'pull') {
      return canvasDragRef.current.pullPower;
    }
    return 0;
  }, []);

  const syncCanvasSize = useCallback(() => {
    const root = rootRef.current;
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!root || !stage || !canvas) return;

    const dpr = canvasDpr(canvas);
    if (!sizeDirtyRef.current && canvas.width > 0 && lastSizeRef.current.dpr === dpr) {
      return;
    }

    const rw = root.clientWidth;
    const rh = root.clientHeight;
    if (!rw || !rh) return;

    const nextVert = rh > rw * 1.04;
    const nextSide = !nextVert && rh < 450 && rw > rh * 1.3;

    if (verticalRef.current !== nextVert) {
      verticalRef.current = nextVert;
    }
    if (sideRef.current !== nextSide) {
      sideRef.current = nextSide;
      setSide(nextSide);
    }
    root.toggleAttribute('data-side', nextSide);
    root.toggleAttribute('data-vertical', nextVert);

    const roomW = Math.max(80, stage.clientWidth - 8);
    const roomH = Math.max(80, stage.clientHeight - 8);
    const logW = nextVert ? TABLE_H : TABLE_W;
    const logH = nextVert ? TABLE_W : TABLE_H;
    const scale = Math.max(0.1, Math.min(roomW / logW, roomH / logH));
    const cssW = Math.floor(logW * scale);
    const cssH = Math.floor(logH * scale);

    if (lastSizeRef.current.cssW !== cssW || lastSizeRef.current.cssH !== cssH) {
      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssH}px`;
      lastSizeRef.current.cssW = cssW;
      lastSizeRef.current.cssH = cssH;
    }

    const pw = Math.max(1, Math.round(cssW * dpr));
    const ph = Math.max(1, Math.round(cssH * dpr));
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    lastSizeRef.current.dpr = dpr;
    sizeDirtyRef.current = false;
  }, []);

  const draw = useCallback(() => {
    syncCanvasSize();
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const s = gameRef.current!;
    const vert = verticalRef.current;
    const logW = vert ? TABLE_H : TABLE_W;
    const k = canvas.width / logW;
    ctx.setTransform(k, 0, 0, k, 0, 0);

    const cue = s.balls[0];
    const showCue =
      !cue.pocketed &&
      ((s.phase === 'aim' && isHumanTurn(s)) || s.phase === 'cpuThink');

    computeAimPreview(s, s.aimAngle, previewRef.current);

    const opts = drawOptsRef.current;
    opts.vertical = vert;
    opts.preview = previewRef.current;
    opts.pullPower = currentPullPower();
    opts.showCue = showCue;
    opts.handPos =
      s.phase === 'ballInHand' && isHumanTurn(s) ? handPosRef.current : null;
    opts.reducedMotion = prefs.reducedMotion;

    drawScene(ctx, s, fxRef.current, opts);
  }, [currentPullPower, prefs.reducedMotion, syncCanvasSize]);

  const flushEvents = useCallback(() => {
    const events = eventsRef.current;
    if (events.length === 0) {
      syncHud();
      return;
    }
    const s = gameRef.current!;
    const fx = fxRef.current;
    let clacks = 0;
    let foulMsg = '';
    let turnMsg = '';
    let groupMsg = '';
    let winMsg = '';

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (!prefs.muted) clacks = playSound(ev, clacks, soundCancelsRef.current);

      if (ev.type === 'strike') {
        addChalkPuff(fx, ev.x, ev.y);
      } else if (ev.type === 'ball_hit') {
        addClackSpark(fx, ev.x, ev.y);
      } else if (ev.type === 'pocket') {
        addPocketRipple(fx, ev.x, ev.y);
      } else if (ev.type === 'foul') {
        foulMsg = ev.reason;
      } else if (ev.type === 'group_assigned') {
        groupMsg =
          ev.player === 0
            ? `You are ${ev.group}`
            : `${s.mode === 'cpu' ? 'Computer' : 'Player 2'} is ${ev.group}`;
      } else if (ev.type === 'turn_change') {
        const who =
          s.mode === 'cpu'
            ? ev.player === 0
              ? 'Your turn'
              : 'Computer turn'
            : ev.player === 0
              ? 'Player 1 turn'
              : 'Player 2 turn';
        turnMsg = ev.ballInHand ? `${who}, ball in hand` : who;
      } else if (ev.type === 'win') {
        overAtRef.current = performance.now();
        const prev = savedRef.current!;
        const nextBest = Math.max(prev.bestRun, ev.longestRun);
        const nextWins = prev.wins + (s.mode === 'two' || ev.winner === 0 ? 1 : 0);
        savedRef.current = { ...prev, wins: nextWins, bestRun: nextBest };
        savePrefs(savedRef.current);
        setBestRun(nextBest);
        winMsg = `${winnerHeadline(s.mode, ev.winner)}. ${ev.reason}`;
      }
    }

    if (winMsg) {
      announceLive(winMsg);
    } else if (foulMsg && turnMsg) {
      announceLive(`${foulMsg}. ${turnMsg}`);
    } else if (foulMsg) {
      announceLive(foulMsg);
    } else if (groupMsg) {
      announceLive(groupMsg);
    } else if (turnMsg) {
      announceLive(turnMsg);
    }

    events.length = 0;
    syncHud();
  }, [announceLive, prefs.muted, syncHud]);

  const resetInputs = useCallback(() => {
    keysRef.current.left = false;
    keysRef.current.right = false;
    keysRef.current.up = false;
    keysRef.current.down = false;
    keysRef.current.shift = false;
    spaceChargeRef.current.charging = false;
    spaceChargeRef.current.power = 0;
    canvasDragRef.current.active = false;
    canvasDragRef.current.mode = 'none';
    canvasDragRef.current.pullPower = 0;
    sliderDragRef.current.active = false;
    sliderDragRef.current.power = 0;
    pullKeyPowerRef.current = 0;
    spinDragRef.current.active = false;
    canvasRef.current?.removeAttribute('data-cue-grab');
    setPullUi(0);
  }, []);

  const syncHandSpotToCue = useCallback(() => {
    const s = gameRef.current!;
    const spot = findNearestValidCueSpot(s, s.balls[0].x, s.balls[0].y);
    handPosRef.current.x = spot.x;
    handPosRef.current.y = spot.y;
    handPosRef.current.valid = isValidCuePlacement(s, spot.x, spot.y);
  }, []);

  const startNewRack = useCallback(() => {
    const s = gameRef.current!;
    rackCountRef.current += 1;
    clearFx(fxRef.current);
    resetInputs();
    setSpinOpen(false);
    resetRack(s, { seed: 1337 + rackCountRef.current * 97 });
    syncHandSpotToCue();
    syncHud();
    draw();
    announceLive('New rack ready');
    canvasRef.current?.focus({ preventScroll: true });
  }, [announceLive, draw, resetInputs, syncHandSpotToCue, syncHud]);

  const handleAgain = useCallback(() => {
    if (performance.now() - overAtRef.current < AGAIN_DELAY_MS) return;
    startNewRack();
  }, [startNewRack]);

  const handleModeChange = useCallback((value: string) => {
    const s = gameRef.current!;
    let nextMode: GameMode = 'cpu';
    let nextLevel: CpuLevel = s.cpuLevel;
    if (value === 'two') {
      nextMode = 'two';
    } else if (value === 'cpu:learns') {
      nextMode = 'cpu';
      nextLevel = 'learns';
    } else if (value === 'cpu:verygood') {
      nextMode = 'cpu';
      nextLevel = 'verygood';
    } else {
      nextMode = 'cpu';
      nextLevel = 'good';
    }
    setMode(s, nextMode, nextLevel);
    if (s.phase === 'ballInHand') syncHandSpotToCue();
    savedRef.current = { ...savedRef.current!, mode: nextMode, cpuLevel: nextLevel };
    savePrefs(savedRef.current);
    syncHud();
    draw();
    canvasRef.current?.focus({ preventScroll: true });
  }, [draw, syncHud]);

  // Responsive layout + frame-loop DPR canvas sizing
  useLayoutEffect(() => {
    const root = rootRef.current;
    const stage = stageRef.current;
    if (!root || !stage) return;

    sizeDirtyRef.current = true;
    draw();

    if (typeof ResizeObserver === 'undefined') return;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      sizeDirtyRef.current = true;
      if (!activeRef.current && !raf) {
        raf = requestAnimationFrame(() => {
          raf = 0;
          draw();
        });
      }
    });
    ro.observe(root);
    ro.observe(stage);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [draw]);

  // Main 60Hz loop driving fixed 240Hz physics + FX + smooth keyboard/charge input
  useGameLoop((dt) => {
    const s = gameRef.current!;
    const k = keysRef.current;

    if (isHumanTurn(s)) {
      if (s.phase === 'aim') {
        const turnDir = (k.right ? 1 : 0) - (k.left ? 1 : 0);
        if (turnDir !== 0) {
          const speed = k.shift ? 0.35 : 1.4;
          setAimAngle(s, s.aimAngle + turnDir * speed * dt);
        }
        if (spaceChargeRef.current.charging) {
          const sc = spaceChargeRef.current;
          sc.power += sc.dir * 1.15 * dt;
          if (sc.power >= 1) {
            sc.power = 1;
            sc.dir = -1;
          } else if (sc.power <= 0) {
            sc.power = 0;
            sc.dir = 1;
          }
        }
      } else if (s.phase === 'ballInHand') {
        const mx = (k.right ? 1 : 0) - (k.left ? 1 : 0);
        const my = (k.down ? 1 : 0) - (k.up ? 1 : 0);
        if (mx !== 0 || my !== 0) {
          const speed = (k.shift ? 95 : 260) * dt;
          // Screen-aligned movement mapped to cloth coordinates
          const clothDx = verticalRef.current ? -my : mx;
          const clothDy = verticalRef.current ? mx : my;
          const nextX = clamp(handPosRef.current.x + clothDx * speed, BALL_R + 2, PLAY_W - BALL_R - 2);
          const nextY = clamp(handPosRef.current.y + clothDy * speed, BALL_R + 2, PLAY_H - BALL_R - 2);
          const spot = findNearestValidCueSpot(s, nextX, nextY);
          handPosRef.current.x = spot.x;
          handPosRef.current.y = spot.y;
          handPosRef.current.valid = isValidCuePlacement(s, spot.x, spot.y);
        }
      }
    }

    const prevPhase = s.phase;
    step(s, dt, eventsRef.current);
    if (prevPhase !== 'ballInHand' && s.phase === 'ballInHand' && isHumanTurn(s)) {
      syncHandSpotToCue();
    }
    stepFx(fxRef.current, dt);

    const p = currentPullPower();
    setPullUi((prev) => (Math.abs(prev - p) > 0.015 || (p === 0 && prev !== 0) ? p : prev));

    flushEvents();
    draw();
  }, active);

  // Close spin popover on outside pointerdown
  useEffect(() => {
    if (!spinOpen) return;
    const onDown = (e: PointerEvent) => {
      if (spinWrapRef.current && !spinWrapRef.current.contains(e.target as Node)) {
        setSpinOpen(false);
      }
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [spinOpen]);

  // Keyboard controls (desktop)
  useEffect(() => {
    if (!active) {
      resetInputs();
      return;
    }

    const onCaptureKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        if (e.target instanceof Element && e.target.closest('select, input')) return;
        if (spaceChargeRef.current.charging) {
          e.preventDefault();
          e.stopImmediatePropagation();
          spaceChargeRef.current.charging = false;
          spaceChargeRef.current.power = 0;
          setPullUi(0);
          draw();
          return;
        }
        if (spinOpen) {
          e.preventDefault();
          e.stopImmediatePropagation();
          setSpinOpen(false);
        }
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || !ownsShortcut(e, canvasRef.current)) return;
      const s = gameRef.current!;

      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        keysRef.current.shift = true;
      } else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        if (e.target instanceof Element && e.target.closest('button, select, [role="slider"]')) {
          return;
        }
        e.preventDefault();
        if (e.code === 'ArrowLeft') keysRef.current.left = true;
        else keysRef.current.right = true;
      } else if (e.code === 'ArrowUp' || e.code === 'ArrowDown') {
        if (e.target instanceof Element && e.target.closest('button, select, [role="slider"]')) {
          return;
        }
        if ((s.phase === 'aim' || s.phase === 'ballInHand') && isHumanTurn(s)) {
          e.preventDefault();
          if (s.phase === 'ballInHand') {
            if (e.code === 'ArrowUp') keysRef.current.up = true;
            else keysRef.current.down = true;
          }
        }
      } else if (e.code === 'Space' || e.code === 'Enter') {
        if (e.target instanceof Element && e.target.closest('button, select, [role="slider"]')) {
          return;
        }
        if (e.repeat) {
          e.preventDefault();
          return;
        }
        if (s.phase === 'over') {
          e.preventDefault();
          handleAgain();
          return;
        }
        if (!isHumanTurn(s)) return;
        if (s.phase === 'ballInHand') {
          e.preventDefault();
          placeCueBall(s, handPosRef.current.x, handPosRef.current.y);
          flushEvents();
          draw();
        } else if (s.phase === 'aim' && e.code === 'Space') {
          e.preventDefault();
          spaceChargeRef.current.charging = true;
          spaceChargeRef.current.dir = 1;
          spaceChargeRef.current.power = 0.04;
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') keysRef.current.shift = false;
      else if (e.code === 'ArrowLeft') keysRef.current.left = false;
      else if (e.code === 'ArrowRight') keysRef.current.right = false;
      else if (e.code === 'ArrowUp') keysRef.current.up = false;
      else if (e.code === 'ArrowDown') keysRef.current.down = false;
      else if (e.code === 'Space' && spaceChargeRef.current.charging) {
        e.preventDefault();
        const power = spaceChargeRef.current.power;
        spaceChargeRef.current.charging = false;
        spaceChargeRef.current.power = 0;
        setPullUi(0);
        const s = gameRef.current!;
        if (s.phase === 'aim' && isHumanTurn(s) && power >= 0.04) {
          strikeCue(s, s.aimAngle, power, eventsRef.current);
          flushEvents();
        }
        draw();
      }
    };

    window.addEventListener('keydown', onCaptureKeyDown, true);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onCaptureKeyDown, true);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [active, draw, flushEvents, handleAgain, resetInputs, spinOpen]);

  useEffect(() => {
    if (hud.phase !== 'over' || !active) return;
    const t = window.setTimeout(() => againRef.current?.focus({ preventScroll: true }), AGAIN_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [hud.phase, active]);

  // Pointer mapping helper
  const pointerToCloth = (e: ReactPointerEvent<HTMLCanvasElement>, yOffsetPx = 0) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const vert = verticalRef.current;
    const logW = vert ? TABLE_H : TABLE_W;
    const logH = vert ? TABLE_W : TABLE_H;
    const cx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * logW;
    const cy = ((e.clientY + yOffsetPx - rect.top) / Math.max(1, rect.height)) * logH;
    return canvasToCloth(cx, cy, vert);
  };

  // Canvas pointer handlers
  const onCanvasDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (canvasDragRef.current.active) return;
    e.currentTarget.focus({ preventScroll: true });
    if (!active) return;
    const s = gameRef.current!;
    if (!isHumanTurn(s)) {
      e.currentTarget.removeAttribute('data-cue-grab');
      return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const handOffset = s.phase === 'ballInHand' && e.pointerType !== 'mouse' ? -44 : 0;
    const cloth = pointerToCloth(e, handOffset);
    const drag = canvasDragRef.current;
    drag.active = true;
    drag.pointerId = e.pointerId;
    drag.isMouse = e.pointerType === 'mouse';
    drag.startClothX = cloth.x;
    drag.startClothY = cloth.y;
    drag.travel = 0;
    drag.pullPower = 0;

    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      /* ignore unsupported capture */
    }

    if (s.phase === 'ballInHand') {
      drag.mode = 'hand';
      const spot = findNearestValidCueSpot(s, cloth.x, cloth.y);
      handPosRef.current.x = spot.x;
      handPosRef.current.y = spot.y;
      handPosRef.current.valid = isValidCuePlacement(s, spot.x, spot.y);
      draw();
      return;
    }

    if (s.phase !== 'aim') {
      drag.active = false;
      drag.mode = 'none';
      return;
    }

    const cue = s.balls[0];
    if (!drag.isMouse) {
      // Touch: if finger starts behind cue ball along the cue shaft, charge pull directly
      if (inCueCorridor(s, cloth.x, cloth.y, 44)) {
        drag.mode = 'pull';
      } else {
        drag.mode = 'aim';
        drag.lastAngle = Math.atan2(cloth.y - cue.y, cloth.x - cue.x);
      }
    } else if (inCueCorridor(s, cloth.x, cloth.y, 42)) {
      drag.mode = 'pull';
      drag.lastAngle = s.aimAngle;
      e.currentTarget.toggleAttribute('data-cue-grab', !touch);
    } else {
      drag.mode = 'aim';
      drag.lastAngle = s.aimAngle;
    }
    draw();
  };

  const onCanvasMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!active) return;
    const s = gameRef.current!;
    if (!isHumanTurn(s)) {
      e.currentTarget.removeAttribute('data-cue-grab');
      return;
    }

    const drag = canvasDragRef.current;
    const handOffset = s.phase === 'ballInHand' && e.pointerType !== 'mouse' ? -44 : 0;
    const cloth = pointerToCloth(e, handOffset);

    // Hovering mouse without button held
    if (!drag.active) {
      if (e.pointerType !== 'mouse') return;
      if (s.phase === 'ballInHand') {
        e.currentTarget.removeAttribute('data-cue-grab');
        const spot = findNearestValidCueSpot(s, cloth.x, cloth.y);
        handPosRef.current.x = spot.x;
        handPosRef.current.y = spot.y;
        handPosRef.current.valid = isValidCuePlacement(s, spot.x, spot.y);
        draw();
      } else if (s.phase === 'aim') {
        const overCue = inCueCorridor(s, cloth.x, cloth.y, 38);
        e.currentTarget.toggleAttribute('data-cue-grab', overCue && !touch);
        if (!overCue) {
          const cue = s.balls[0];
          const dx = cloth.x - cue.x;
          const dy = cloth.y - cue.y;
          if (dx * dx + dy * dy > 9) {
            setAimAngle(s, Math.atan2(dy, dx));
            draw();
          }
        }
      } else {
        e.currentTarget.removeAttribute('data-cue-grab');
      }
      return;
    }

    if (drag.pointerId !== e.pointerId) return;
    const moveDist = Math.hypot(cloth.x - drag.startClothX, cloth.y - drag.startClothY);
    drag.travel = Math.max(drag.travel, moveDist);

    if (drag.mode === 'hand' && s.phase === 'ballInHand') {
      const spot = findNearestValidCueSpot(s, cloth.x, cloth.y);
      handPosRef.current.x = spot.x;
      handPosRef.current.y = spot.y;
      handPosRef.current.valid = isValidCuePlacement(s, spot.x, spot.y);
      draw();
      return;
    }

    if (s.phase !== 'aim') return;
    const cue = s.balls[0];
    const cosA = Math.cos(s.aimAngle);
    const sinA = Math.sin(s.aimAngle);
    const dx = cloth.x - drag.startClothX;
    const dy = cloth.y - drag.startClothY;
    const proj = dx * -cosA + dy * -sinA;

    if (drag.isMouse) {
      if (drag.mode === 'pull') {
        drag.pullPower = clamp((proj - 10) / 130, 0, 1);
        setPullUi(drag.pullPower);
        e.currentTarget.toggleAttribute('data-cue-grab', !touch);
      } else {
        const adx = cloth.x - cue.x;
        const ady = cloth.y - cue.y;
        if (adx * adx + ady * ady > 9) {
          setAimAngle(s, Math.atan2(ady, adx));
        }
      }
      draw();
      return;
    }

    // Touch drag
    if (drag.mode === 'pull') {
      drag.pullPower = clamp((proj - 10) / 120, 0, 1);
      setPullUi(drag.pullPower);
    } else if (drag.mode === 'aim') {
      const adx = cloth.x - cue.x;
      const ady = cloth.y - cue.y;
      if (adx * adx + ady * ady > 144) {
        const ang = Math.atan2(ady, adx);
        const dAng = normalizeAngle(ang - drag.lastAngle);
        setAimAngle(s, s.aimAngle + dAng * 0.5);
        drag.lastAngle = ang;
      }
    }
    draw();
  };

  const finishCanvasDrag = (e: ReactPointerEvent<HTMLCanvasElement>, commit: boolean) => {
    const drag = canvasDragRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId) return;
    const mode = drag.mode;
    const power = drag.pullPower;
    const travel = drag.travel;
    const isMouse = drag.isMouse;
    drag.active = false;
    drag.mode = 'none';
    drag.pullPower = 0;
    setPullUi(0);

    if (!commit || !active) {
      draw();
      return;
    }

    const s = gameRef.current!;
    if (!isHumanTurn(s)) {
      e.currentTarget.removeAttribute('data-cue-grab');
      return;
    }

    if (mode === 'hand' && s.phase === 'ballInHand') {
      const handOffset = e.pointerType !== 'mouse' ? -44 : 0;
      const cloth = pointerToCloth(e, handOffset);
      const spot = findNearestValidCueSpot(s, cloth.x, cloth.y);
      handPosRef.current.x = spot.x;
      handPosRef.current.y = spot.y;
      handPosRef.current.valid = isValidCuePlacement(s, spot.x, spot.y);
      placeCueBall(s, spot.x, spot.y);
      flushEvents();
      draw();
      return;
    }

    if (s.phase === 'aim') {
      if (mode === 'pull') {
        if (power >= 0.04) {
          strikeCue(s, s.aimAngle, power, eventsRef.current);
          flushEvents();
          e.currentTarget.removeAttribute('data-cue-grab');
        }
      } else if (!isMouse && travel < 8) {
        const cloth = pointerToCloth(e);
        const cue = s.balls[0];
        const dx = cloth.x - cue.x;
        const dy = cloth.y - cue.y;
        if (dx * dx + dy * dy > 256) {
          setAimAngle(s, Math.atan2(dy, dx));
        }
      }
      draw();
    }
  };

  // Cue Pull Bar pointer handlers (works cleanly for one-thumb phone & mouse alike)
  const canPull = active && isHumanTurn(gameRef.current!) && hud.phase === 'aim';

  const onPullDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!canPull || sliderDragRef.current.active) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      /* ignore unsupported capture */
    }
    pullKeyPowerRef.current = 0;
    sliderDragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startClient: sideRef.current ? e.clientY : e.clientX,
      power: 0,
    };
    setPullUi(0);
    draw();
  };

  const onPullMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const sl = sliderDragRef.current;
    if (!sl.active || sl.pointerId !== e.pointerId) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const span = Math.max(44, Math.min(110, (sideRef.current ? rect.height : rect.width) * 0.75));
    const delta = (sideRef.current ? e.clientY : e.clientX) - sl.startClient;
    sl.power = clamp(delta / span, 0, 1);
    setPullUi(sl.power);
    draw();
  };

  const finishPull = (e: ReactPointerEvent<HTMLDivElement>, commit: boolean) => {
    const sl = sliderDragRef.current;
    if (!sl.active || sl.pointerId !== e.pointerId) return;
    const power = sl.power;
    sl.active = false;
    sl.power = 0;
    setPullUi(0);
    const s = gameRef.current!;
    if (commit && active && isHumanTurn(s) && s.phase === 'aim' && power >= 0.04) {
      strikeCue(s, s.aimAngle, power, eventsRef.current);
      flushEvents();
    }
    draw();
  };

  const onPullKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!canPull) return;
    const s = gameRef.current!;
    if (e.code === 'ArrowRight' || e.code === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      const next = clamp(pullKeyPowerRef.current + 0.05, 0, 1);
      pullKeyPowerRef.current = next;
      setPullUi(next);
      draw();
    } else if (e.code === 'ArrowLeft' || e.code === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      const next = clamp(pullKeyPowerRef.current - 0.05, 0, 1);
      pullKeyPowerRef.current = next;
      setPullUi(next);
      draw();
    } else if (e.code === 'Enter' || e.code === 'Space') {
      e.preventDefault();
      e.stopPropagation();
      const power = pullKeyPowerRef.current;
      if (power >= 0.04) {
        pullKeyPowerRef.current = 0;
        setPullUi(0);
        strikeCue(s, s.aimAngle, power, eventsRef.current);
        flushEvents();
      }
      draw();
    }
  };

  // Spin picker pointer handlers
  const applySpinFromPointer = (e: ReactPointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const r = rect.width * 0.5;
    const nx = ((e.clientX - rect.left) - r) / Math.max(1, r * 0.84);
    const ny = -((e.clientY - rect.top) - r) / Math.max(1, r * 0.84);
    setSpin(gameRef.current!, nx, ny);
    syncHud();
  };

  const onSpinDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (spinDragRef.current.active) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      /* ignore unsupported capture */
    }
    spinDragRef.current = { active: true, pointerId: e.pointerId };
    applySpinFromPointer(e);
  };

  const onSpinMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!spinDragRef.current.active || spinDragRef.current.pointerId !== e.pointerId) return;
    applySpinFromPointer(e);
  };

  const onSpinUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (spinDragRef.current.pointerId === e.pointerId) {
      spinDragRef.current.active = false;
    }
  };

  const modeValue = hud.mode === 'two' ? 'two' : `cpu:${hud.cpuLevel}`;
  const pocketIds = gameRef.current!.pocketOrder;
  const showPlaceButton = !touch && hud.phase === 'ballInHand' && (hud.mode === 'two' || hud.turn === 0);
  const knobTravelPx = touch ? 40 : 30;

  return (
    <div
      ref={rootRef}
      className="cornerpocket"
      data-active={active || undefined}
      data-touch={touch || undefined}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="cp__main">
        <header className="cp__top">
          <div className="cp__players">
            <div className="cp__player" data-turn={hud.turn === 0 || undefined}>
              <span>{hud.mode === 'two' ? 'Player 1' : 'You'}</span>
              <span className="cp__group">
                <i className="cp__dot" data-group={hud.group0 ?? 'open'} aria-hidden="true" />
                {groupLabel(hud.group0)}
              </span>
            </div>

            <div className="cp__player" data-turn={hud.turn === 1 || undefined}>
              <span>{hud.mode === 'two' ? 'Player 2' : 'Computer'}</span>
              <span className="cp__group">
                <i className="cp__dot" data-group={hud.group1 ?? 'open'} aria-hidden="true" />
                {groupLabel(hud.group1)}
              </span>
            </div>
          </div>

          <div className="cp__status-wrap">
            <span className="cp__status">{statusLine(hud, touch)}</span>
            {showPlaceButton && (
              <button
                type="button"
                className="cp__place"
                onClick={() => {
                  const s = gameRef.current!;
                  if (placeCueBall(s, handPosRef.current.x, handPosRef.current.y)) {
                    flushEvents();
                    draw();
                  }
                  canvasRef.current?.focus({ preventScroll: true });
                }}
              >
                Place
              </button>
            )}
          </div>

          <div className="cp__controls">
            <select
              className="cp__select"
              aria-label="Opponent and skill"
              value={modeValue}
              onChange={(e) => handleModeChange(e.target.value)}
            >
              <option value="cpu:learns">Computer: easy</option>
              <option value="cpu:good">Computer: good</option>
              <option value="cpu:verygood">Computer: very good</option>
              <option value="two">2 players</option>
            </select>
            <button type="button" className="cp__btn" onClick={startNewRack}>
              New
            </button>
          </div>
        </header>

        <div ref={stageRef} className="cp__stage">
          <div className="cp__field">
            <canvas
              ref={canvasRef}
              className="cp__canvas"
              tabIndex={0}
              role="application"
              aria-label={
                touch
                  ? 'Pool table. Drag on the cloth to aim, then pull the cue slider back and release to strike.'
                  : 'Pool table. Move pointer to aim, drag back or hold Space to strike, Arrow keys adjust aim.'
              }
              onPointerDown={onCanvasDown}
              onPointerMove={onCanvasMove}
              onPointerUp={(e) => finishCanvasDrag(e, true)}
              onPointerCancel={(e) => finishCanvasDrag(e, false)}
              onLostPointerCapture={(e) => finishCanvasDrag(e, false)}
              onPointerLeave={(e) => e.currentTarget.removeAttribute('data-cue-grab')}
            />
            {!active && hud.phase !== 'over' && (
              <div className="cp__paused">
                <strong>Paused</strong>
                <span>{touch ? 'Tap to carry on' : 'Click to carry on'}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      <footer className="cp__tray">
        <div className="cp__pockets" aria-label={`Pocketed balls: ${pocketIds.length}`}>
          {pocketIds.length === 0 ? (
            <span className="cp__pockets-empty">Pocketed</span>
          ) : (
            pocketIds.map((id) => {
              const stripe = id >= 9;
              const color = BALL_COLORS[id] ?? '#1a1d22';
              return (
                <span
                  key={id}
                  className="cp__mini-ball"
                  data-stripe={stripe || undefined}
                  style={stripe ? undefined : { background: color }}
                  aria-label={`Ball ${id}`}
                >
                  {stripe && <span className="cp__mini-band" style={{ background: color }} />}
                  <span className="cp__mini-num">{id}</span>
                </span>
              );
            })
          )}
        </div>

        <div
          className="cp__pull"
          data-far={pullUi >= 0.5 || undefined}
          tabIndex={0}
          role="slider"
          aria-label="Pull cue back to strike"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(pullUi * 100)}
          aria-disabled={!canPull}
          data-disabled={!canPull || undefined}
          onPointerDown={onPullDown}
          onPointerMove={onPullMove}
          onPointerUp={(e) => finishPull(e, true)}
          onPointerCancel={(e) => finishPull(e, false)}
          onLostPointerCapture={(e) => finishPull(e, false)}
          onKeyDown={onPullKeyDown}
          onBlur={() => {
            if (pullKeyPowerRef.current > 0) {
              pullKeyPowerRef.current = 0;
              setPullUi(0);
              draw();
            }
          }}
        >
          <div
            className="cp__pull-fill"
            style={side ? { height: `${pullUi * 100}%` } : { width: `${pullUi * 100}%` }}
          />
          <span className="cp__pull-label">
            {pullUi >= 0.04 ? `${Math.round(pullUi * 100)}%` : side ? 'Pull ↓' : 'Pull →'}
          </span>
          <div
            className="cp__pull-knob"
            style={
              side
                ? { top: `calc(4px + ${pullUi} * (100% - ${knobTravelPx}px))` }
                : { left: `calc(4px + ${pullUi} * (100% - ${knobTravelPx}px))` }
            }
          />
        </div>

        {!touch && (
          <span className="cp__hint">Arrows aim · Hold Space to shoot</span>
        )}

        <div ref={spinWrapRef} className="cp__spin-wrap">
          <button
            type="button"
            className="cp__spin-btn"
            aria-label="Cue spin"
            aria-expanded={spinOpen}
            title={touch ? undefined : 'Cue spin'}
            onClick={() => setSpinOpen((v) => !v)}
          >
            <span
              className="cp__spin-dot"
              style={{
                left: `${50 + hud.spinX * 32}%`,
                top: `${50 - hud.spinY * 32}%`,
              }}
            />
          </button>

          {spinOpen && (
            <div className="cp__spin-pop" role="dialog" aria-label="Cue spin picker">
              <span className="cp__spin-tag">Top</span>
              <div
                className="cp__spin-pad"
                onPointerDown={onSpinDown}
                onPointerMove={onSpinMove}
                onPointerUp={onSpinUp}
                onPointerCancel={onSpinUp}
                onLostPointerCapture={onSpinUp}
              >
                <span className="cp__spin-cross" />
                <span
                  className="cp__spin-marker"
                  style={{
                    left: `${50 + hud.spinX * 42}%`,
                    top: `${50 - hud.spinY * 42}%`,
                  }}
                />
              </div>
              <span className="cp__spin-tag">Back</span>
              <button
                type="button"
                className="cp__spin-reset"
                onClick={() => {
                  setSpin(gameRef.current!, 0, 0);
                  syncHud();
                }}
              >
                Reset
              </button>
            </div>
          )}
        </div>
      </footer>

      {hud.phase === 'over' && (
        <div className="cp__over">
          <div className="cp__card" role="dialog" aria-label="Rack over">
            <h2>{winnerHeadline(hud.mode, hud.winner)}</h2>
            <p>{hud.winReason}</p>
            <p className="cp__card-runs">Longest run: {hud.longestRun}</p>
            <p>Best run: {bestRun}</p>
            <button ref={againRef} type="button" className="cp__again" onClick={handleAgain}>
              Again
            </button>
          </div>
        </div>
      )}

      <div className="sr-only" aria-live="polite">{live}</div>
    </div>
  );
}
