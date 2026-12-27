// Long Shot — dusk paper-cut hills artillery. Rules in engine.ts, paint in scene.ts.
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
  ROUNDS_TO_WIN, WORLD_H, WORLD_W,
  adjustAim, aimVectorToShot, createGame, fireShot, nextRound, restartMatch,
  selectAmmo, setAim, step, windDisplay,
  type AmmoType, type CannonState, type CpuLevel, type GameMode, type LongShotEvent, type LongShotState, type Phase,
  type RoundReason,
} from './engine';
import {
  addBurst, addClods, addLabel, addPuff, addShake, clearFx, createFx, drawScene, stepFx,
  type DragGuide, type View,
} from './scene';
import './longshot.css';

const STORAGE_KEY = 'dmos.v1.longshot';
const AGAIN_DELAY_MS = 650;
/** Full power takes a drag of this share of the shorter side of the stage. */
const FULL_DRAG_SHARE = 0.45;
const MISS_MS = 2000;
const MIN_CANCEL_PX = 22;
/** On a narrow screen the outer edges of the valley are left out so the field can be bigger. */
const NARROW_WORLD_W = 840;

interface SavedStats {
  bestShot: number;
  wins: number;
}

function loadStats(): SavedStats {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as { bestShot?: unknown; wins?: unknown } | null;
    const bestShot = typeof raw?.bestShot === 'number' && Number.isFinite(raw.bestShot) && raw.bestShot > 0
      ? Math.floor(raw.bestShot)
      : 0;
    const wins = typeof raw?.wins === 'number' && Number.isFinite(raw.wins) && raw.wins > 0
      ? Math.floor(raw.wins)
      : 0;
    return { bestShot, wins };
  } catch {
    return { bestShot: 0, wins: 0 };
  }
}

function saveStats(stats: SavedStats): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stats));
  } catch {
    /* private mode or full store: stats persist for the session */
  }
}

function pushCancel(cancels: (() => void)[], cancel: () => void): void {
  if (cancels.length >= 32) cancels.shift();
  cancels.push(cancel);
}

function playSound(ev: LongShotEvent, suppressRoundOver: boolean, cancels: (() => void)[]): void {
  switch (ev.type) {
    case 'fire':
      pushCancel(cancels, sweep(0, 175, 48, 0.22, 0.12, 'triangle'));
      pushCancel(cancels, noise(0, 0.14, 0.09, 420, 'lowpass', 0.9));
      break;
    case 'bounce':
      pushCancel(cancels, sweep(0, 260, 520, 0.09, 0.065, 'triangle'));
      break;
    case 'impact':
      pushCancel(cancels, noise(0, 0.24, 0.11, 560, 'lowpass', 0.8));
      pushCancel(cancels, sweep(0, 140, 42, 0.22, 0.09, 'sine'));
      break;
    case 'earth_build':
      pushCancel(cancels, noise(0, 0.16, 0.07, 900, 'bandpass', 1.1));
      pushCancel(cancels, sweep(0, 160, 95, 0.11, 0.05, 'triangle'));
      break;
    case 'damage':
      pushCancel(cancels, tone(0, 620, 0.16, 0.07, 'triangle'));
      pushCancel(cancels, tone(0.01, 1280, 0.11, 0.04, 'square'));
      break;
    case 'ammo_earned':
      pushCancel(cancels, tone(0, 587, 0.09, 0.05, 'triangle'));
      pushCancel(cancels, tone(0.08, 880, 0.14, 0.055, 'sine'));
      break;
    case 'cannon_slide':
      pushCancel(cancels, noise(0, 0.12, 0.05, 750, 'bandpass', 1.3));
      break;
    case 'round_over':
      if (!suppressRoundOver) {
        pushCancel(cancels, tone(0, 392, 0.14, 0.055, 'triangle'));
        pushCancel(cancels, tone(0.11, 494, 0.14, 0.055, 'triangle'));
        pushCancel(cancels, tone(0.22, 587, 0.28, 0.065, 'triangle'));
      }
      break;
    case 'match_over':
      pushCancel(cancels, tone(0, 392, 0.15, 0.06, 'triangle'));
      pushCancel(cancels, tone(0.12, 494, 0.15, 0.06, 'triangle'));
      pushCancel(cancels, tone(0.24, 587, 0.34, 0.07, 'triangle'));
      break;
    default:
      break;
  }
}

interface Hud {
  mode: GameMode;
  cpuLevel: CpuLevel;
  phase: Phase;
  round: number;
  turn: 0 | 1;
  wins0: number;
  wins1: number;
  windVal: number;
  ammo: AmmoType;
  stockTriple: number;
  stockBouncer: number;
  stockEarth: number;
  elevDeg: number;
  power: number;
  roundWinner: 0 | 1 | -1;
  roundReason: RoundReason | null;
  matchWinner: 0 | 1 | -1;
  timedOut: boolean;
  longestShot: number;
}

function hudOf(s: LongShotState): Hud {
  const c = s.cannons[s.turn];
  return {
    mode: s.mode,
    cpuLevel: s.cpuLevel,
    phase: s.phase,
    round: s.round,
    turn: s.turn,
    wins0: s.cannons[0].wins,
    wins1: s.cannons[1].wins,
    windVal: windDisplay(s.wind),
    ammo: c.ammo,
    stockTriple: c.stock.triple,
    stockBouncer: c.stock.bouncer,
    stockEarth: c.stock.earth,
    elevDeg: Math.round(c.elevDeg),
    power: Math.round(c.power),
    roundWinner: s.roundWinner,
    roundReason: s.roundReason,
    matchWinner: s.matchWinner,
    timedOut: s.timedOut,
    longestShot: s.longestShot,
  };
}

const ROUND_REASON_TEXT: Record<RoundReason, string> = {
  direct: 'Direct hit',
  blast: 'Crater blast',
  fall: 'Slid into crater',
  draw: 'Both cannons down',
};

export function dragReach(v: View): { max: number; cancel: number } {
  return {
    max: Math.min(v.right - v.left, v.bottom - v.top) * FULL_DRAG_SHARE,
    cancel: Math.max(18, MIN_CANCEL_PX / v.k),
  };
}

/** The shot a drag stands for: only its direction and length count, not where it started. */
export function dragToShot(c: CannonState, dx: number, dy: number, v: View) {
  const reach = dragReach(v);
  return aimVectorToShot(c, c.x + dx, c.y - 11 + dy, reach.max, reach.cancel);
}

/** The word for a shot that did no harm; dir is +1 when the enemy is to the right. */
export function missWord(landX: number, enemyX: number, dir: 1 | -1): string {
  const past = dir * (landX - enemyX);
  if (Math.abs(past) <= 70) return 'Close!';
  return past > 0 ? 'Too far' : 'Too short';
}

function isHumanAim(s: LongShotState): boolean {
  return s.phase === 'aim' && (s.mode === 'pvp' || s.turn === 0);
}

const CPU_LABELS: Record<CpuLevel, string> = {
  easy: 'easy',
  smart: 'smart',
  good: 'sharp',
};

const NEXT_CPU: Record<CpuLevel, CpuLevel> = {
  easy: 'smart',
  smart: 'good',
  good: 'easy',
};

const AMMO_LIST: readonly { id: AmmoType; label: string; keyNum: string }[] = [
  { id: 'iron', label: 'Iron', keyNum: '1' },
  { id: 'triple', label: 'Triple', keyNum: '2' },
  { id: 'bouncer', label: 'Bouncer', keyNum: '3' },
  { id: 'earth', label: 'Earth', keyNum: '4' },
];

function AmmoGlyph({ id }: { id: AmmoType }) {
  if (id === 'triple') {
    return (
      <svg className="longshot__glyph" viewBox="0 0 18 18" aria-hidden="true">
        <circle cx="5.5" cy="11.5" r="3.1" fill="#4d5263" stroke="#241c24" strokeWidth="1.4" />
        <circle cx="12.5" cy="11.5" r="3.1" fill="#4d5263" stroke="#241c24" strokeWidth="1.4" />
        <circle cx="9" cy="5.8" r="3.1" fill="#4d5263" stroke="#241c24" strokeWidth="1.4" />
      </svg>
    );
  }
  if (id === 'bouncer') {
    return (
      <svg className="longshot__glyph" viewBox="0 0 18 18" aria-hidden="true">
        <circle cx="9" cy="9" r="5.5" fill="#e0aa4b" stroke="#241c24" strokeWidth="1.5" />
        <rect x="4" y="7.4" width="10" height="3.2" fill="#c9403a" />
        <circle cx="9" cy="9" r="5.5" fill="none" stroke="#241c24" strokeWidth="1.5" />
      </svg>
    );
  }
  if (id === 'earth') {
    return (
      <svg className="longshot__glyph" viewBox="0 0 18 18" aria-hidden="true">
        <path d="M5.5 5.8 L12.5 5.8 L14.2 12 Q9 15.2 3.8 12 Z" fill="#b5824a" stroke="#241c24" strokeWidth="1.4" />
        <path d="M6.2 3.2 L11.8 3.2 L10.8 5.8 L7.2 5.8 Z" fill="#cfa065" stroke="#241c24" strokeWidth="1.3" />
      </svg>
    );
  }
  return (
    <svg className="longshot__glyph" viewBox="0 0 18 18" aria-hidden="true">
      <circle cx="9" cy="9.2" r="5.4" fill="#343744" stroke="#241c24" strokeWidth="1.5" />
      <circle cx="7.2" cy="7.4" r="1.5" fill="#fae5b0" />
    </svg>
  );
}

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  dx: number;
  dy: number;
  moved: boolean;
  cancelled: boolean;
}

export default function LongShotApp({ windowId, focused }: AppProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const againRef = useRef<HTMLButtonElement>(null);

  const gameRef = useRef<LongShotState>();
  if (!gameRef.current) gameRef.current = createGame({ mode: 'cpu', cpuLevel: 'smart' });

  const fxRef = useRef(createFx());
  const eventsRef = useRef<LongShotEvent[]>([]);
  const dragRef = useRef<DragState | null>(null);
  const dragGuideRef = useRef<DragGuide>({
    active: false, cancelled: false, length: 0, moved: false, maxDrag: 0, cancelR: 18,
  });
  const viewRef = useRef<View>({
    k: 1, left: 0, right: WORLD_W, top: 0, bottom: WORLD_H, boost: 1, names: ['You', 'Computer'], showArrow: true,
  });
  const hintRef = useRef(true);
  const keysRef = useRef({ left: false, right: false, up: false, down: false });
  const backingSizeRef = useRef<{ pw: number; ph: number }>({ pw: WORLD_W, ph: WORLD_H });
  const soundCancelsRef = useRef<(() => void)[]>([]);
  const statsRef = useRef<SavedStats>(loadStats());
  const bestBeforeRef = useRef(statsRef.current.bestShot);
  const newBestRef = useRef(false);
  const overAtRef = useRef(0);

  const visible = useProgramVisible();
  const minimized = useOSStore((st) => st.windows[windowId]?.state === 'minimized');
  const { prefs, input } = useSystem();
  const touch = input === 'touch';
  const active = focused && visible && !minimized;
  const activeRef = useRef(active);
  activeRef.current = active;

  const [hud, setHud] = useState<Hud>(() => hudOf(gameRef.current!));
  const [hintDismissed, setHintDismissed] = useState(false);
  hintRef.current = !hintDismissed;
  const [live, setLive] = useState<{ text: string; seq: number }>({ text: '', seq: 0 });

  const shotRef = useRef<{ owner: 0 | 1; hit: boolean; lands: number[][] } | null>(null);
  const [miss, setMiss] = useState<{ text: string; x: number; y: number } | null>(null);
  useEffect(() => {
    if (!miss) return;
    const t = window.setTimeout(() => setMiss(null), MISS_MS);
    return () => window.clearTimeout(t);
  }, [miss]);

  const announce = useCallback((text: string) => {
    setLive((prev) => ({ text, seq: prev.seq + 1 }));
  }, []);

  const cancelAllSounds = useCallback(() => {
    const list = soundCancelsRef.current;
    for (let i = 0; i < list.length; i++) {
      list[i]();
    }
    list.length = 0;
  }, []);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const { pw, ph } = backingSizeRef.current;
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    const s = gameRef.current!;
    const dg = dragGuideRef.current;
    const curDrag = dragRef.current;
    if (curDrag && isHumanAim(s)) {
      dg.active = true;
      dg.cancelled = curDrag.cancelled;
      dg.moved = curDrag.moved;
      dg.length = Math.hypot(curDrag.dx, curDrag.dy);
      dg.maxDrag = dragReach(viewRef.current).max;
      dg.cancelR = dragReach(viewRef.current).cancel;
    } else {
      dg.active = false;
    }
    const v = viewRef.current;
    v.names = s.mode === 'cpu' ? ['You', 'Computer'] : ['Red', 'Blue'];
    v.showArrow = hintRef.current && isHumanAim(s);
    const px = canvas.width / Math.max(1, v.right - v.left);
    const py = canvas.height / Math.max(1, v.bottom - v.top);
    ctx.setTransform(px, 0, 0, py, -v.left * px, -v.top * py);
    drawScene(ctx, s, fxRef.current, prefs.reducedMotion, v, dg);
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
      if (!prefs.muted) playSound(ev, hasMatchOver, soundCancelsRef.current);

      const shot = shotRef.current;
      if (ev.type === 'fire') {
        setMiss(null);
        shotRef.current = s.mode === 'pvp' || ev.owner === 0 ? { owner: ev.owner, hit: false, lands: [] } : null;
      } else if (shot && ev.type === 'impact') {
        shot.lands.push([ev.x, ev.y]);
      } else if (shot && (ev.type === 'damage' || ev.type === 'cannon_slide') && ev.target !== shot.owner) {
        shot.hit ||= ev.type === 'damage' || ev.fallDamage > 0;
      } else if (shot && ev.type === 'earth_build') {
        shot.hit = true; // a wall is not a miss
      } else if (shot && (ev.type === 'turn_start' || ev.type === 'round_over' || ev.type === 'match_over')) {
        shotRef.current = null;
        const own = s.cannons[shot.owner];
        const enemy = s.cannons[shot.owner === 0 ? 1 : 0];
        const end = own.lastTrail[own.lastTrailLen - 1];
        const lands = shot.lands.length || !end ? shot.lands : [[end.x, end.y]];
        if (!shot.hit && ev.type === 'turn_start' && lands.length) {
          const near = (p: number[]) => Math.abs(p[0] - enemy.x);
          const [x, y] = lands.reduce((a, b) => (near(b) < near(a) ? b : a));
          const text = missWord(x, enemy.x, shot.owner === 0 ? 1 : -1);
          const v = viewRef.current;
          const pct = (value: number, lo: number, hi: number, edge: number) =>
            Math.max(edge, Math.min(100 - edge, ((value - lo) / (hi - lo)) * 100));
          setMiss({ text, x: pct(x, v.left, v.right, 12), y: pct(y - 46, v.top, v.bottom, 8) });
          announce(text);
        }
      }

      if (ev.type === 'fire') {
        addPuff(fx, ev.x, ev.y, 1.0);
      } else if (ev.type === 'bounce') {
        addClods(fx, ev.x, ev.y, 'spark', 6);
      } else if (ev.type === 'impact') {
        addPuff(fx, ev.x, ev.y, 1.45);
        addBurst(fx, ev.x, ev.y, ev.radius);
        addClods(fx, ev.x, ev.y, 'dirt', ev.ammo === 'triple' ? 8 : 14);
        addShake(fx, ev.ammo === 'triple' ? 3.5 : 6.5);
      } else if (ev.type === 'earth_build') {
        addClods(fx, ev.x, ev.y - 6, 'soil', 12);
        addLabel(fx, ev.x, ev.y - 26, 'Earth Wall', '#f2cfa0');
        addShake(fx, 2.5);
      } else if (ev.type === 'damage') {
        addLabel(fx, ev.x, ev.y - 24, `-${ev.amount}`, ev.direct ? '#ffd269' : '#ff9c8a');
        if (ev.direct) {
          addLabel(fx, ev.x, ev.y - 44, 'Direct!', '#fff1cc');
        }
        const sideName = s.mode === 'cpu'
          ? (ev.target === 0 ? 'You' : 'Computer')
          : (ev.target === 0 ? 'Red' : 'Blue');
        announce(`${sideName} took ${ev.amount} damage.`);
      } else if (ev.type === 'ammo_earned') {
        const cn = s.cannons[ev.owner];
        const tag = ev.ammo === 'triple' ? '+Triple' : ev.ammo === 'bouncer' ? '+Bouncer' : '+Earth';
        addLabel(fx, cn.x, cn.y - 52, tag, '#a7e398');
      } else if (ev.type === 'cannon_slide') {
        const cn = s.cannons[ev.target];
        addClods(fx, cn.x, cn.y, 'soil', 6);
        if (ev.fallDamage > 0) {
          addLabel(fx, cn.x, cn.y - 28, `-${ev.fallDamage}`, '#ff9c8a');
          const sideName = s.mode === 'cpu'
            ? (ev.target === 0 ? 'You' : 'Computer')
            : (ev.target === 0 ? 'Red' : 'Blue');
          announce(`${sideName} slid into crater for ${ev.fallDamage} fall damage.`);
        }
      } else if (ev.type === 'round_over') {
        const w = ev.winner;
        const reasonText = ROUND_REASON_TEXT[ev.reason];
        const msg = w === -1
          ? `Round ${ev.round} drawn. ${reasonText}.`
          : s.mode === 'cpu'
            ? (w === 0 ? `You won round ${ev.round}. ${reasonText}.` : `Computer won round ${ev.round}. ${reasonText}.`)
            : (w === 0 ? `Red won round ${ev.round}. ${reasonText}.` : `Blue won round ${ev.round}. ${reasonText}.`);
        announce(msg);
      } else if (ev.type === 'match_over') {
        overAtRef.current = performance.now();
        const prevBest = bestBeforeRef.current;
        const nextBest = Math.max(prevBest, ev.longestShot);
        newBestRef.current = ev.longestShot > prevBest;
        const wonCpu = s.mode === 'cpu' && ev.winner === 0;
        statsRef.current = {
          bestShot: nextBest,
          wins: statsRef.current.wins + (wonCpu ? 1 : 0),
        };
        saveStats(statsRef.current);
        const winnerName = ev.winner === -1
          ? 'Match drawn'
          : s.mode === 'cpu'
            ? (ev.winner === 0 ? 'You win' : 'Computer wins')
            : (ev.winner === 0 ? 'Red wins' : 'Blue wins');
        const overReason = ev.timedOut ? '10-minute clock ran out' : `First to ${ROUNDS_TO_WIN} rounds`;
        announce(`Match over. ${winnerName}. ${overReason}. Score ${ev.scores[0]} to ${ev.scores[1]}. Longest shot ${ev.longestShot} meters.`);
      }
    }

    events.length = 0;
    sync();
    draw();
  }, [announce, draw, prefs.muted, sync]);

  const resetInput = useCallback(() => {
    dragRef.current = null;
    shotRef.current = null;
    setMiss(null);
    keysRef.current.left = false;
    keysRef.current.right = false;
    keysRef.current.up = false;
    keysRef.current.down = false;
  }, []);

  const again = useCallback(() => {
    if (performance.now() - overAtRef.current < AGAIN_DELAY_MS) return;
    const s = gameRef.current!;
    bestBeforeRef.current = statsRef.current.bestShot;
    newBestRef.current = false;
    clearFx(fxRef.current);
    resetInput();
    restartMatch(s);
    sync();
    draw();
    canvasRef.current?.focus({ preventScroll: true });
  }, [draw, resetInput, sync]);

  // The canvas fills the whole stage: the sky goes on above the valley, the hill below it.
  useLayoutEffect(() => {
    const root = rootRef.current;
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!root || !stage || !canvas) return;

    let resizeRaf = 0;
    let drawRaf = 0;

    const fit = (fromObserver: boolean) => {
      const w = root.clientWidth;
      const h = root.clientHeight;
      if (!w || !h) return;
      root.toggleAttribute('data-side', h < 440 && w > h * 1.3);

      const sw = stage.clientWidth;
      const sh = stage.clientHeight;
      if (!sw || !sh) return;
      const worldW = sw / sh < WORLD_W / WORLD_H ? NARROW_WORLD_W : WORLD_W;
      const k = Math.max(0.1, Math.min(sw / worldW, sh / WORLD_H));
      const ox = (sw - WORLD_W * k) / 2;
      const oy = (sh - WORLD_H * k) * 0.6;
      const v = viewRef.current;
      v.k = k;
      v.left = -ox / k;
      v.right = (sw - ox) / k;
      v.top = -oy / k;
      v.bottom = (sh - oy) / k;
      v.boost = Math.max(1, Math.min(1.5, 0.7 / k));

      const dpr = canvasDpr(canvas);
      const pw = Math.max(1, Math.round(sw * dpr));
      const ph = Math.max(1, Math.round(sh * dpr));
      const prev = backingSizeRef.current;
      prev.pw = pw;
      prev.ph = ph;

      if (!fromObserver && activeRef.current) {
        draw();
      } else if (!activeRef.current) {
        cancelAnimationFrame(drawRaf);
        drawRaf = requestAnimationFrame(draw);
      }
    };

    fit(false);
    if (typeof ResizeObserver === 'undefined') {
      return () => {
        cancelAnimationFrame(drawRaf);
      };
    }
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => fit(true));
    });
    ro.observe(root);
    ro.observe(stage);
    return () => {
      cancelAnimationFrame(resizeRaf);
      cancelAnimationFrame(drawRaf);
      ro.disconnect();
    };
  }, [draw]);

  useEffect(() => {
    if (!active || prefs.muted) {
      cancelAllSounds();
    }
  }, [active, prefs.muted, cancelAllSounds]);

  useEffect(() => cancelAllSounds, [cancelAllSounds]);

  useGameLoop((dt) => {
    const s = gameRef.current!;
    if (!dragRef.current && isHumanAim(s)) {
      const k = keysRef.current;
      const elevInput = (k.left ? 1 : 0) - (k.right ? 1 : 0);
      const powerInput = (k.up ? 1 : 0) - (k.down ? 1 : 0);
      if (elevInput !== 0 || powerInput !== 0) {
        const dir = s.turn === 0 ? 1 : -1;
        adjustAim(s, elevInput * dir * 28 * dt, powerInput * 38 * dt);
      }
    }

    step(s, dt, eventsRef.current);
    stepFx(fxRef.current, dt, s.wind, prefs.reducedMotion);
    if (eventsRef.current.length) flush();
    else {
      sync();
      draw();
    }
  }, active);

  useEffect(() => {
    if (!active) {
      resetInput();
      return;
    }
    canvasRef.current?.focus({ preventScroll: true });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || !ownsShortcut(e, canvasRef.current)) return;
      const c = e.code;
      const isArrow = c === 'ArrowLeft' || c === 'ArrowRight' || c === 'ArrowUp' || c === 'ArrowDown';
      if (isArrow && e.target instanceof Element && e.target.closest('button, a')) return;
      const s = gameRef.current!;

      if (c === 'ArrowLeft' || c === 'KeyA') {
        e.preventDefault();
        keysRef.current.left = true;
        if (!e.repeat && isHumanAim(s)) {
          adjustAim(s, s.turn === 0 ? 1 : -1, 0);
          sync();
          draw();
        }
      } else if (c === 'ArrowRight' || c === 'KeyD') {
        e.preventDefault();
        keysRef.current.right = true;
        if (!e.repeat && isHumanAim(s)) {
          adjustAim(s, s.turn === 0 ? -1 : 1, 0);
          sync();
          draw();
        }
      } else if (c === 'ArrowUp' || c === 'KeyW') {
        e.preventDefault();
        keysRef.current.up = true;
        if (!e.repeat && isHumanAim(s)) {
          adjustAim(s, 0, 1);
          sync();
          draw();
        }
      } else if (c === 'ArrowDown' || c === 'KeyS') {
        e.preventDefault();
        keysRef.current.down = true;
        if (!e.repeat && isHumanAim(s)) {
          adjustAim(s, 0, -1);
          sync();
          draw();
        }
      } else if (c === 'Digit1' || c === 'Digit2' || c === 'Digit3' || c === 'Digit4') {
        if (!e.repeat && isHumanAim(s)) {
          e.preventDefault();
          const idx = c === 'Digit1' ? 0 : c === 'Digit2' ? 1 : c === 'Digit3' ? 2 : 3;
          if (selectAmmo(s, AMMO_LIST[idx].id)) {
            sync();
            draw();
          }
        }
      } else if (c === 'Space' || c === 'Enter') {
        e.preventDefault();
        if (e.repeat) return;
        if (s.phase === 'match_over') {
          again();
        } else if (s.phase === 'round_over') {
          nextRound(s, eventsRef.current);
          flush();
        } else if (isHumanAim(s)) {
          hintRef.current = false;
      setHintDismissed(true);
          fireShot(s, eventsRef.current);
          flush();
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const c = e.code;
      if (c === 'ArrowLeft' || c === 'KeyA') keysRef.current.left = false;
      else if (c === 'ArrowRight' || c === 'KeyD') keysRef.current.right = false;
      else if (c === 'ArrowUp' || c === 'KeyW') keysRef.current.up = false;
      else if (c === 'ArrowDown' || c === 'KeyS') keysRef.current.down = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [active, again, draw, flush, resetInput, sync]);

  useEffect(() => {
    if (hud.phase !== 'match_over' || !active) return;
    const t = window.setTimeout(() => againRef.current?.focus({ preventScroll: true }), AGAIN_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [hud.phase, active]);

  const toWorld = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const v = viewRef.current;
    return {
      wx: v.left + ((e.clientX - rect.left) / Math.max(1, rect.width)) * (v.right - v.left),
      wy: v.top + ((e.clientY - rect.top) / Math.max(1, rect.height)) * (v.bottom - v.top),
    };
  };

  const aimAt = (s: LongShotState, drag: DragState, wx: number, wy: number) => {
    drag.dx = wx - drag.startX;
    drag.dy = wy - drag.startY;
    const res = dragToShot(s.cannons[s.turn], drag.dx, drag.dy, viewRef.current);
    drag.cancelled = res.cancelled;
    drag.moved ||= !res.cancelled;
    return res;
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.focus({ preventScroll: true });
    if (!active) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (dragRef.current) return;
    const s = gameRef.current!;
    if (s.phase === 'round_over' && s.phaseTimer < 1.25) {
      nextRound(s, eventsRef.current);
      flush();
      return;
    }
    if (!isHumanAim(s)) return;

    const { wx, wy } = toWorld(e);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: wx,
      startY: wy,
      dx: 0,
      dy: 0,
      moved: false,
      cancelled: true,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    sync();
    draw();
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const cur = dragRef.current;
    if (!cur || cur.pointerId !== e.pointerId) return;
    const s = gameRef.current!;
    if (!active || !isHumanAim(s)) {
      dragRef.current = null;
      draw();
      return;
    }
    const { wx, wy } = toWorld(e);
    const res = aimAt(s, cur, wx, wy);
    if (!res.cancelled) {
      setAim(s, res.elevDeg, res.power);
    }
    sync();
    draw();
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const cur = dragRef.current;
    if (!cur || cur.pointerId !== e.pointerId) return;
    dragRef.current = null;
    if (!active) {
      draw();
      return;
    }
    const s = gameRef.current!;
    if (!isHumanAim(s)) {
      draw();
      return;
    }
    const { wx, wy } = toWorld(e);
    const res = aimAt(s, cur, wx, wy);
    if (!res.cancelled) {
      setAim(s, res.elevDeg, res.power);
      hintRef.current = false;
      setHintDismissed(true);
      fireShot(s, eventsRef.current);
      flush();
    } else {
      sync();
      draw();
    }
  };

  const dropDrag = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) {
      dragRef.current = null;
      draw();
    }
  };

  const switchMode = () => {
    const s = gameRef.current!;
    const nextMode: GameMode = s.mode === 'cpu' ? 'pvp' : 'cpu';
    clearFx(fxRef.current);
    resetInput();
    bestBeforeRef.current = statsRef.current.bestShot;
    newBestRef.current = false;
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
    bestBeforeRef.current = statsRef.current.bestShot;
    newBestRef.current = false;
    restartMatch(s, { cpuLevel: nextLevel });
    sync();
    draw();
    canvasRef.current?.focus({ preventScroll: true });
  };

  const chooseAmmo = (ammo: AmmoType) => {
    const s = gameRef.current!;
    if (!active || !isHumanAim(s)) return;
    if (selectAmmo(s, ammo)) {
      sync();
      draw();
    }
    canvasRef.current?.focus({ preventScroll: true });
  };

  const fireFromButton = () => {
    const s = gameRef.current!;
    if (!active || !isHumanAim(s)) return;
    hintRef.current = false;
      setHintDismissed(true);
    fireShot(s, eventsRef.current);
    flush();
    canvasRef.current?.focus({ preventScroll: true });
  };

  const canControl = active && hud.phase === 'aim' && (hud.mode === 'pvp' || hud.turn === 0);
  const stockOf = (id: AmmoType): number => {
    if (id === 'iron') return Infinity;
    if (id === 'triple') return hud.stockTriple;
    if (id === 'bouncer') return hud.stockBouncer;
    return hud.stockEarth;
  };

  const windDirArrow = hud.windVal < -0.05 ? '←' : hud.windVal > 0.05 ? '→' : '•';
  const windMag = Math.abs(hud.windVal).toFixed(1);
  const roundBanner = hud.roundWinner === -1
    ? `Round ${hud.round} drawn`
    : hud.mode === 'cpu'
      ? (hud.roundWinner === 0 ? 'You take the round' : 'Computer takes the round')
      : (hud.roundWinner === 0 ? 'Red takes the round' : 'Blue takes the round');

  const matchTitle = hud.matchWinner === -1
    ? 'Draw'
    : hud.mode === 'cpu'
      ? (hud.matchWinner === 0 ? 'You win' : 'Computer wins')
      : (hud.matchWinner === 0 ? 'Red wins' : 'Blue wins');

  return (
    <div ref={rootRef} className="longshot" data-active={active || undefined} data-touch={touch || undefined}>
      <header className="longshot__bar">
        <div className="longshot__modes">
          {hud.mode === 'cpu' ? (
            <>
              <button type="button" className="longshot__pill" onClick={cycleCpu}>
                Computer: {CPU_LABELS[hud.cpuLevel]}
              </button>
              <button type="button" className="longshot__pill" onClick={switchMode}>
                Two players
              </button>
            </>
          ) : (
            <button type="button" className="longshot__pill" onClick={switchMode}>
              Play the computer
            </button>
          )}
        </div>

        <div
          className="longshot__score"
          role="img"
          aria-label={`Rounds won: ${hud.mode === 'cpu' ? 'you' : 'red'} ${hud.wins0}, ${hud.mode === 'cpu' ? 'computer' : 'blue'} ${hud.wins1}. First to ${ROUNDS_TO_WIN}.`}
        >
          <span className="longshot__team">
            <i className="longshot__swatch longshot__swatch--red" />
            {hud.mode === 'cpu' ? 'You' : 'Red'}
          </span>
          <span className="longshot__pips">
            {Array.from({ length: ROUNDS_TO_WIN }, (_, i) => (
              <i key={i} className="longshot__pip longshot__pip--red" data-won={i < hud.wins0 || undefined} />
            ))}
          </span>
          <span className="longshot__vs">vs</span>
          <span className="longshot__pips">
            {Array.from({ length: ROUNDS_TO_WIN }, (_, i) => (
              <i key={i} className="longshot__pip longshot__pip--blue" data-won={i < hud.wins1 || undefined} />
            ))}
          </span>
          <span className="longshot__team">
            {hud.mode === 'cpu' ? 'Computer' : 'Blue'}
            <i className="longshot__swatch longshot__swatch--blue" />
          </span>
        </div>

        <div
          className="longshot__wind"
          aria-label={`Wind ${windMag} ${hud.windVal < -0.05 ? 'left' : hud.windVal > 0.05 ? 'right' : 'calm'}`}
        >
          <span>Wind</span>
          <span className="longshot__wind-arrow" aria-hidden="true">{windDirArrow}</span>
          <span>{windMag}</span>
        </div>
      </header>

      <div className="longshot__main">
        <div ref={stageRef} className="longshot__stage">
            <canvas
              ref={canvasRef}
              className="longshot__canvas"
              tabIndex={0}
              role="application"
              aria-label={touch
                ? 'Dusk hillside artillery valley. Drag to aim, let go to fire.'
                : 'Dusk hillside artillery valley. Drag to aim, let go to fire, or use arrow keys and Space.'}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={dropDrag}
              onLostPointerCapture={dropDrag}
            />

            {miss && (
              <div className="longshot__miss" aria-hidden="true" style={{ left: `${miss.x}%`, top: `${miss.y}%` }}>
                {miss.text}
              </div>
            )}

            {!hintDismissed && hud.phase === 'aim' && hud.turn === 0 && (
              <div className="longshot__hint" aria-hidden="true">
                <strong>{hud.mode === 'cpu' ? 'Hit the blue cannon' : 'Red shoots first'}</strong>
                <span>Drag to aim, let go to fire{touch ? '' : ', or use arrows and Space'}</span>
              </div>
            )}

            {hud.phase === 'round_over' && (
              <div className="longshot__banner">
                <strong>{roundBanner}</strong>
                {hud.roundReason && (
                  <span className="longshot__banner-reason">{ROUND_REASON_TEXT[hud.roundReason]}</span>
                )}
              </div>
            )}

            {!active && hud.phase !== 'match_over' && (
              <div className="longshot__paused">
                <strong>Paused</strong>
                <span>{touch ? 'Tap to carry on' : 'Click to carry on'}</span>
              </div>
            )}
        </div>

        <div className="longshot__tray">
          <div className="longshot__ammo-group" role="group" aria-label="Shot selection">
            {AMMO_LIST.map((item) => {
              const stock = stockOf(item.id);
              const empty = stock <= 0;
              const selected = hud.ammo === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className="longshot__ammo"
                  data-selected={selected || undefined}
                  disabled={!canControl || empty}
                  title={touch ? undefined : `${item.label} (${item.keyNum})`}
                  aria-label={`${item.label}, ${item.id === 'iron' ? 'unlimited' : `${stock} left`}`}
                  aria-pressed={selected}
                  onClick={() => chooseAmmo(item.id)}
                >
                  <AmmoGlyph id={item.id} />
                  <span className="longshot__ammo-text">
                    <span className="longshot__ammo-label">{item.label}</span>
                    <span className="longshot__ammo-count">{item.id === 'iron' ? '∞' : `×${stock}`}</span>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="longshot__controls">
            <div className="longshot__readout" data-turn={hud.turn}>
              <i className="longshot__turn-dot" aria-hidden="true" />
              <span>{hud.elevDeg}° · {hud.power}%</span>
            </div>
            <button
              type="button"
              className="longshot__fire"
              data-turn={hud.turn}
              disabled={!canControl}
              title={touch ? undefined : 'Fire (Space)'}
              onClick={fireFromButton}
            >
              Fire
            </button>
          </div>
        </div>
      </div>

      {hud.phase === 'match_over' && (
        <div className="longshot__over">
          <div className="longshot__card" role="dialog" aria-label="Match over">
            <h2>{matchTitle}</h2>
            <p className="longshot__card-reason">
              {hud.timedOut
                ? '10-minute clock ran out'
                : `${hud.roundReason ? `${ROUND_REASON_TEXT[hud.roundReason]} won the last round. ` : ''}First to ${ROUNDS_TO_WIN}.`}
            </p>
            <p className="longshot__final-score">{hud.wins0} – {hud.wins1}</p>
            <p className="longshot__stat">Longest shot: <strong>{hud.longestShot} m</strong></p>
            <p className="longshot__best">
              {newBestRef.current ? 'New best' : `Best ${statsRef.current.bestShot} m`}
            </p>
            <button ref={againRef} type="button" className="longshot__again" onClick={again}>
              Again
            </button>
          </div>
        </div>
      )}

      <div className="sr-only" aria-live="polite">
        {live.text ? (live.seq % 2 === 1 ? live.text : `${live.text}\u00A0`) : ''}
      </div>
    </div>
  );
}
