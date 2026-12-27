// Gym Pop — arcade ball-splitting inside a sunlit school gym. Rules in engine.ts, paint in scene.ts.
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
  BALL_SIZES, FLOOR_Y, LEVEL_COUNT, START_LIVES, WORLD_H, WORLD_W,
  createGame, releaseStart, restartGame, setPlayerInput, step,
  type GameMode, type GymPopEvent, type GymPopState, type LossReason, type Phase, type PickupKind,
} from './engine';
import {
  BALL_COLORS, addLabel, addPopBurst, addRopeSparks, clearFx, createFx, drawScene, stepFx,
  type View,
} from './scene';
import './gympop.css';

const STORAGE_KEY = 'dmos.v1.gympop';
const AGAIN_DELAY_MS = 650;
const TITLE_MS = 2600;
/** Floor kept free under the janitor's feet, in CSS pixels, for the level card. */
const CARD_ROOM = 56;

const LEVEL_TIPS: readonly string[] = [
  'Split every ball. Do not let one touch you.',
  'Two balls now. Take one at a time.',
  'A big red ball splits three times.',
  'The box stops your rope. Go around it.',
  'Two big reds. Do not split both at once.',
  'Beams block the rope. Catch balls beside them.',
  'One big ball and two quick little ones.',
  'Three balls and two beams.',
  'A big red and a blue one, between two beams.',
  'Everything at once. Good luck.',
];

interface SavedStats {
  bestScore: number;
  bestLevel: number;
}

function loadStats(): SavedStats {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as {
      bestScore?: unknown;
      bestLevel?: unknown;
    } | null;
    const bestScore = typeof raw?.bestScore === 'number' && Number.isFinite(raw.bestScore) && raw.bestScore > 0
      ? Math.floor(raw.bestScore)
      : 0;
    const bestLevel = typeof raw?.bestLevel === 'number' && Number.isFinite(raw.bestLevel) && raw.bestLevel > 0
      ? Math.min(LEVEL_COUNT, Math.floor(raw.bestLevel))
      : 0;
    return { bestScore, bestLevel };
  } catch {
    return { bestScore: 0, bestLevel: 0 };
  }
}

function saveStats(stats: SavedStats): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stats));
  } catch {
    /* private mode or full store: stats last for the session */
  }
}

const PICKUP_LABELS: Record<PickupKind, string> = {
  double: 'Twin Rope',
  shield: 'Mat Shield',
  slow: 'Whistle Slow',
};

function pushCancel(cancels: (() => void)[], cancel: () => void): void {
  cancels.push(cancel);
  if (cancels.length > 48) {
    cancels.splice(0, cancels.length - 24);
  }
}

function playSound(ev: GymPopEvent, hasVictory: boolean, cancels: (() => void)[]): void {
  switch (ev.type) {
    case 'shoot':
      pushCancel(cancels, sweep(0, 260, 720, 0.09, 0.055, 'triangle'));
      break;
    case 'rope_stop':
      pushCancel(cancels, noise(0, 0.035, 0.04, 950, 'bandpass', 1.8));
      break;
    case 'pop':
      pushCancel(cancels, sweep(0, 420 - ev.size * 55 + Math.min(200, ev.combo * 35), 140, 0.09, 0.075, 'sine'));
      pushCancel(cancels, noise(0, 0.025, 0.04, 1800, 'highpass', 1.2));
      break;
    case 'pickup_collect':
      pushCancel(cancels, tone(0, 660, 0.08, 0.055, 'triangle'));
      pushCancel(cancels, tone(0.07, 990, 0.13, 0.06, 'sine'));
      break;
    case 'shield_break':
      pushCancel(cancels, sweep(0, 320, 150, 0.14, 0.065, 'triangle'));
      break;
    case 'player_hit':
      pushCancel(cancels, sweep(0, 340, 110, 0.24, 0.08, 'sawtooth'));
      break;
    case 'level_clear':
      if (!hasVictory) {
        pushCancel(cancels, sweep(0, 1850, 2150, 0.12, 0.045, 'sine'));
        pushCancel(cancels, tone(0.12, 523.25, 0.1, 0.055, 'triangle'));
        pushCancel(cancels, tone(0.21, 659.25, 0.1, 0.055, 'triangle'));
        pushCancel(cancels, tone(0.3, 783.99, 0.22, 0.065, 'triangle'));
      }
      break;
    case 'victory':
      pushCancel(cancels, tone(0, 523.25, 0.12, 0.06, 'triangle'));
      pushCancel(cancels, tone(0.1, 659.25, 0.12, 0.06, 'triangle'));
      pushCancel(cancels, tone(0.2, 783.99, 0.12, 0.06, 'triangle'));
      pushCancel(cancels, tone(0.3, 1046.5, 0.34, 0.075, 'triangle'));
      break;
    case 'game_over':
      pushCancel(cancels, tone(0, 440, 0.16, 0.055, 'triangle'));
      pushCancel(cancels, tone(0.15, 349.23, 0.16, 0.055, 'triangle'));
      pushCancel(cancels, tone(0.3, 293.66, 0.3, 0.06, 'triangle'));
      break;
    default:
      break;
  }
}

interface Hud {
  mode: GameMode;
  phase: Phase;
  waitingStart: boolean;
  lastLossReason: LossReason | null;
  levelIndex: number;
  levelName: string;
  timeSec: number;
  totalScore: number;
  lives0: number;
  lives1: number;
  active0: boolean;
  active1: boolean;
  timeBonus: number;
}

function hudOf(s: GymPopState, timeBonus: number): Hud {
  return {
    mode: s.mode,
    phase: s.phase,
    waitingStart: s.waitingStart,
    lastLossReason: s.lastLossReason,
    levelIndex: s.levelIndex,
    levelName: s.levelName,
    timeSec: Math.max(0, Math.ceil(s.timeLeft)),
    totalScore: s.totalScore,
    lives0: s.players[0].lives,
    lives1: s.players[1].lives,
    active0: s.players[0].active,
    active1: s.players[1].active,
    timeBonus,
  };
}

function computeMoveFromPad(el: HTMLElement, clientX: number): number {
  const rect = el.getBoundingClientRect();
  const rel = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
  if (Math.abs(rel) < 0.12) return 0;
  const val = rel * 1.45;
  return val < -1 ? -1 : val > 1 ? 1 : val;
}

const LIFE_SLOTS = [0, 1, 2];

export default function GymPopApp({ windowId, focused }: AppProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const deckRef = useRef<HTMLDivElement>(null);
  const leftCtrlRef = useRef<HTMLDivElement>(null);
  const rightCtrlRef = useRef<HTMLDivElement>(null);
  const movePadRef = useRef<HTMLDivElement>(null);
  const shootBtnRef = useRef<HTMLButtonElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  const gameRef = useRef<GymPopState>();
  if (!gameRef.current) gameRef.current = createGame({ mode: '1p' });

  const fxRef = useRef(createFx());
  const eventsRef = useRef<GymPopEvent[]>([]);
  const keysRef = useRef({
    a: false,
    d: false,
    w: false,
    left: false,
    right: false,
    up: false,
    space: false,
    enter: false,
  });
  const movePointersRef = useRef<Map<number, number>>(new Map());
  const shootPointersRef = useRef<Set<number>>(new Set());
  // A tap shorter than one frame still fires: each press counts for at least this long.
  const tapUntilRef = useRef<[number, number]>([0, 0]);
  const backingSizeRef = useRef<{ pw: number; ph: number }>({ pw: 0, ph: 0 });
  const sideRef = useRef(false);
  const viewRef = useRef<View>({ x0: 0, y0: 0, x1: WORLD_W, y1: WORLD_H, k: 1 });
  const fitRef = useRef<(() => void) | null>(null);
  const soundCancelsRef = useRef<(() => void)[]>([]);

  const statsRef = useRef<SavedStats>(loadStats());
  const bestScoreBeforeRef = useRef(statsRef.current.bestScore);
  const newBestScoreRef = useRef(false);
  const lastTimeBonusRef = useRef(0);
  const overAtRef = useRef(0);

  const visible = useProgramVisible();
  const minimized = useOSStore((st) => st.windows[windowId]?.state === 'minimized');
  const { prefs, input } = useSystem();
  const touch = input === 'touch';
  const active = focused && visible && !minimized;
  const activeRef = useRef(active);
  activeRef.current = active;

  const [hud, setHud] = useState<Hud>(() => hudOf(gameRef.current!, 0));
  const [side, setSide] = useState(false);
  const [live, setLive] = useState('');

  const cancelSounds = useCallback(() => {
    const list = soundCancelsRef.current;
    for (let i = 0; i < list.length; i++) list[i]();
    list.length = 0;
  }, []);

  const latestMoveValue = useCallback((): number => {
    let val = 0;
    for (const v of movePointersRef.current.values()) val = v;
    return val;
  }, []);

  const updatePadVisual = useCallback((val: number, held: boolean) => {
    const pad = movePadRef.current;
    if (!pad) return;
    pad.style.setProperty('--gp-move', val.toFixed(3));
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
    k.enter = false;
    movePointersRef.current.clear();
    shootPointersRef.current.clear();
    tapUntilRef.current = [0, 0];
    updatePadVisual(0, false);
    shootBtnRef.current?.removeAttribute('data-held');
  }, [updatePadVisual]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const { pw, ph } = backingSizeRef.current;
    if (pw > 0 && ph > 0 && (canvas.width !== pw || canvas.height !== ph)) {
      canvas.width = pw;
      canvas.height = ph;
    }
    const view = viewRef.current;
    const sx = canvas.width / (view.x1 - view.x0);
    const sy = canvas.height / (view.y1 - view.y0);
    ctx.setTransform(sx, 0, 0, sy, -view.x0 * sx, -view.y0 * sy);
    drawScene(ctx, gameRef.current!, fxRef.current, prefs.reducedMotion, view);
  }, [prefs.reducedMotion]);

  const drawRef = useRef(draw);
  drawRef.current = draw;

  const sync = useCallback(() => {
    const next = hudOf(gameRef.current!, lastTimeBonusRef.current);
    setHud((prev) => ((Object.keys(next) as (keyof Hud)[]).every((k) => prev[k] === next[k]) ? prev : next));
  }, []);

  const flush = useCallback(() => {
    const events = eventsRef.current;
    const fx = fxRef.current;
    let hasVictory = false;
    for (let i = 0; i < events.length; i++) {
      if (events[i].type === 'victory') {
        hasVictory = true;
        break;
      }
    }

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (!prefs.muted && activeRef.current) playSound(ev, hasVictory, soundCancelsRef.current);

      if (ev.type === 'rope_stop') {
        if (!prefs.reducedMotion) addRopeSparks(fx, ev.x, ev.y);
      } else if (ev.type === 'pop') {
        if (!prefs.reducedMotion) addPopBurst(fx, ev.x, ev.y, BALL_SIZES[ev.size].radius, BALL_COLORS[ev.size]);
        const label = ev.combo > 1 ? `+${ev.points} ${ev.combo}x!` : `+${ev.points}`;
        addLabel(fx, ev.x, ev.y - 12, label, '#fff6c4');
      } else if (ev.type === 'pickup_collect') {
        addLabel(fx, ev.x, ev.y - 24, PICKUP_LABELS[ev.kind], '#ffe382');
      } else if (ev.type === 'shield_break') {
        addLabel(fx, ev.x, ev.y - 18, 'Shield!', '#9be0ff');
      } else if (ev.type === 'player_hit') {
        const isCoop = gameRef.current!.mode === '2p';
        const lifeWord = ev.livesLeft === 1 ? 'life' : 'lives';
        if (ev.reason === 'timeout') {
          setLive(
            isCoop
              ? `Time's up. P${ev.player + 1} has ${ev.livesLeft} ${lifeWord} left.`
              : `Time's up. ${ev.livesLeft} ${lifeWord} left.`,
          );
        } else {
          if (isCoop) {
            addLabel(fx, ev.x, ev.y - 18, ev.player === 0 ? 'P1 Hit!' : 'P2 Hit!', '#ffd6d6');
          }
          setLive(`${isCoop ? `P${ev.player + 1} hit` : 'Hit'}. ${ev.livesLeft} ${lifeWord} left.`);
        }
      } else if (ev.type === 'level_clear') {
        lastTimeBonusRef.current = ev.timeBonus;
        statsRef.current = {
          bestScore: Math.max(statsRef.current.bestScore, ev.totalScore),
          bestLevel: Math.max(statsRef.current.bestLevel, Math.min(LEVEL_COUNT, ev.levelIndex + 2)),
        };
        saveStats(statsRef.current);
        setLive(`Level ${ev.levelIndex + 1} cleared. Time bonus ${ev.timeBonus}. Score ${ev.totalScore}.`);
      } else if (ev.type === 'game_over' || ev.type === 'victory') {
        overAtRef.current = performance.now();
        const prevBest = bestScoreBeforeRef.current;
        const levelReached = ev.type === 'victory' ? LEVEL_COUNT : ev.levelReached;
        newBestScoreRef.current = ev.totalScore > prevBest;
        statsRef.current = {
          bestScore: Math.max(prevBest, ev.totalScore),
          bestLevel: Math.max(statsRef.current.bestLevel, levelReached),
        };
        saveStats(statsRef.current);
        if (ev.type === 'victory') {
          setLive(`All ${LEVEL_COUNT} levels cleared! Final score ${ev.totalScore}.`);
        } else if (ev.reason === 'timeout') {
          setLive(`Time's up on level ${levelReached}. Final score ${ev.totalScore}.`);
        } else {
          setLive(`Out of lives on level ${levelReached}. Final score ${ev.totalScore}.`);
        }
      }
    }

    events.length = 0;
    sync();
  }, [prefs.muted, prefs.reducedMotion, sync]);

  const begin = useCallback((startLevel: number) => {
    const s = gameRef.current!;
    bestScoreBeforeRef.current = statsRef.current.bestScore;
    newBestScoreRef.current = false;
    lastTimeBonusRef.current = 0;
    clearFx(fxRef.current);
    resetInput();
    restartGame(s, { startLevel, ...(touch ? { mode: '1p' as const } : null) });
    // Nothing moves until the player does.
    s.waitingStart = true;
    sync();
    draw();
    if (!touch) canvasRef.current?.focus({ preventScroll: true });
  }, [draw, resetInput, sync, touch]);

  const again = useCallback((startLevel?: number) => {
    if (performance.now() - overAtRef.current < AGAIN_DELAY_MS) return;
    const s = gameRef.current!;
    begin(startLevel ?? (s.phase === 'game_over' ? s.levelIndex : 0));
  }, [begin]);

  // Phone touch mode strictly plays 1P.
  useEffect(() => {
    const s = gameRef.current!;
    if (touch && s.mode !== '1p') {
      clearFx(fxRef.current);
      resetInput();
      lastTimeBonusRef.current = 0;
      restartGame(s, { mode: '1p' });
      sync();
      draw();
    }
  }, [touch, resetInput, sync, draw]);

  useEffect(() => {
    if (!active || prefs.muted) cancelSounds();
  }, [active, prefs.muted, cancelSounds]);

  useEffect(() => () => cancelSounds(), [cancelSounds]);

  useEffect(() => {
    resetInput();
  }, [side, resetInput]);

  useEffect(() => {
    draw();
  }, [draw]);

  // The canvas fills the stage. The field keeps its shape inside; the hall and floor take the rest.
  useLayoutEffect(() => {
    const root = rootRef.current;
    const bar = barRef.current;
    const canvas = canvasRef.current;
    if (!root || !bar || !canvas) return;

    let resizeRaf = 0;
    let paintRaf = 0;

    const fit = () => {
      const w = root.clientWidth;
      const h = root.clientHeight;
      if (!w || !h) return;
      const short = h < 440 && w > h * 1.3;
      if (sideRef.current !== short) {
        sideRef.current = short;
        setSide(short);
      }
      root.toggleAttribute('data-side', short);

      const stage = canvas.parentElement!;
      const sw = stage.clientWidth;
      const sh = stage.clientHeight;
      if (!sw || !sh) return;
      const k = Math.max(0.1, Math.min(sw / WORLD_W, (sh - CARD_ROOM) / FLOOR_Y, sh / WORLD_H));
      const tall = sh / k;
      const under = Math.max(WORLD_H - FLOOR_Y, CARD_ROOM / k, (tall - FLOOR_Y) * 0.32);
      const y0 = -Math.max(0, tall - FLOOR_Y - under);
      const x0 = -(sw / k - WORLD_W) / 2;
      viewRef.current = { x0, y0, x1: x0 + sw / k, y1: y0 + tall, k };
      const cssW = sw;
      const cssH = sh;
      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssH}px`;

      const dpr = canvasDpr(canvas);
      const pw = Math.max(1, Math.round(cssW * dpr));
      const ph = Math.max(1, Math.round(cssH * dpr));
      backingSizeRef.current = { pw, ph };

      // Sizing the canvas clears it, so paint again even while the game loop is stopped.
      cancelAnimationFrame(paintRaf);
      paintRaf = requestAnimationFrame(() => drawRef.current());
    };

    fitRef.current = fit;
    fit();
    drawRef.current();

    if (typeof ResizeObserver === 'undefined') {
      return () => {
        fitRef.current = null;
        cancelAnimationFrame(paintRaf);
      };
    }

    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(fit);
    });
    ro.observe(root);
    if (canvas.parentElement) ro.observe(canvas.parentElement);
    return () => {
      fitRef.current = null;
      cancelAnimationFrame(resizeRaf);
      cancelAnimationFrame(paintRaf);
      ro.disconnect();
    };
  }, [touch]);

  useLayoutEffect(() => {
    fitRef.current?.();
  }, [side]);

  useGameLoop((dt) => {
    const s = gameRef.current!;
    const now = performance.now();
    const tap0 = now < tapUntilRef.current[0];
    const tap1 = now < tapUntilRef.current[1];
    if (touch) {
      const moveVal = latestMoveValue();
      const shootHeld = tap0 || shootPointersRef.current.size > 0;
      setPlayerInput(s, 0, moveVal, shootHeld);
    } else {
      const k = keysRef.current;
      if (s.mode === '1p') {
        const move = (k.d || k.right ? 1 : 0) - (k.a || k.left ? 1 : 0);
        const shoot = tap0 || tap1 || k.w || k.up || k.space;
        setPlayerInput(s, 0, move, shoot);
      } else {
        setPlayerInput(s, 0, (k.d ? 1 : 0) - (k.a ? 1 : 0), tap0 || k.w || k.space);
        setPlayerInput(s, 1, (k.right ? 1 : 0) - (k.left ? 1 : 0), tap1 || k.up || k.enter);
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
      const ended = s.phase === 'game_over' || s.phase === 'victory';
      if (!ended && !e.repeat) {
        if (c === 'Space' || c === 'KeyW') tapUntilRef.current[0] = performance.now() + 50;
        else if (c === 'ArrowUp' || (c === 'Enter' && s.mode === '2p')) tapUntilRef.current[1] = performance.now() + 50;
      }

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
        if (!ended) keysRef.current.space = true;
      } else if (c === 'Enter') {
        if (ended) {
          e.preventDefault();
          if (!e.repeat) again();
        } else if (s.mode === '2p') {
          e.preventDefault();
          keysRef.current.enter = true;
        }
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
      else if (c === 'Enter') keysRef.current.enter = false;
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

  const ended = hud.phase === 'game_over' || hud.phase === 'victory';

  useEffect(() => {
    if (!ended || !active) return;
    const t = window.setTimeout(() => cardRef.current?.focus({ preventScroll: true }), AGAIN_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [ended, active]);

  const [titleLevel, setTitleLevel] = useState<number | null>(0);
  useEffect(() => {
    setTitleLevel(hud.levelIndex);
    if (!active) return;
    const t = window.setTimeout(() => setTitleLevel(null), TITLE_MS);
    return () => window.clearTimeout(t);
  }, [hud.levelIndex, hud.mode, active]);

  const switchMode = () => {
    if (touch) return;
    const s = gameRef.current!;
    const nextMode: GameMode = s.mode === '1p' ? '2p' : '1p';
    clearFx(fxRef.current);
    resetInput();
    bestScoreBeforeRef.current = statsRef.current.bestScore;
    newBestScoreRef.current = false;
    lastTimeBonusRef.current = 0;
    restartGame(s, { mode: nextMode });
    sync();
    draw();
    canvasRef.current?.focus({ preventScroll: true });
  };

  const onMoveDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!active) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const val = computeMoveFromPad(e.currentTarget, e.clientX);
    movePointersRef.current.set(e.pointerId, val);
    updatePadVisual(latestMoveValue(), true);
  };

  const onMoveMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!active || !movePointersRef.current.has(e.pointerId)) return;
    const val = computeMoveFromPad(e.currentTarget, e.clientX);
    movePointersRef.current.set(e.pointerId, val);
    updatePadVisual(latestMoveValue(), true);
  };

  const onMoveUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!movePointersRef.current.delete(e.pointerId)) return;
    const has = movePointersRef.current.size > 0;
    updatePadVisual(has ? latestMoveValue() : 0, has);
  };

  const onShootDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!active) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    shootPointersRef.current.add(e.pointerId);
    tapUntilRef.current[0] = performance.now() + 50;
    e.currentTarget.setAttribute('data-held', '');
  };

  const onShootUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!shootPointersRef.current.delete(e.pointerId)) return;
    if (shootPointersRef.current.size === 0) {
      e.currentTarget.removeAttribute('data-held');
    }
  };

  const movePadNode = (
    <div
      ref={movePadRef}
      className="gympop__movepad"
      role="group"
      aria-label="Move left or right"
      onPointerDown={onMoveDown}
      onPointerMove={onMoveMove}
      onPointerUp={onMoveUp}
      onPointerCancel={onMoveUp}
      onLostPointerCapture={onMoveUp}
    >
      <span className="gympop__arrow gympop__arrow--left" aria-hidden="true">◀</span>
      <span className="gympop__track" aria-hidden="true">
        <span className="gympop__thumb" />
      </span>
      <span className="gympop__movehint" aria-hidden="true">Move</span>
      <span className="gympop__arrow gympop__arrow--right" aria-hidden="true">▶</span>
    </div>
  );

  const shootBtnNode = (
    <button
      ref={shootBtnRef}
      type="button"
      className="gympop__shootbtn"
      aria-label="Shoot"
      onPointerDown={onShootDown}
      onPointerUp={onShootUp}
      onPointerCancel={onShootUp}
      onLostPointerCapture={onShootUp}
    >
      Shoot
    </button>
  );

  const levelNum = hud.levelIndex + 1;
  const lowTime = hud.timeSec <= 10;

  return (
    <div ref={rootRef} className="gympop" data-active={active || undefined} data-touch={touch || undefined}>
      <header ref={barRef} className="gympop__bar">
        <div className="gympop__bar-left">
          <span className="gympop__lvl">
            <b>Level {levelNum}/{LEVEL_COUNT}</b>
            <span className="gympop__lvlname"> · {hud.levelName}</span>
          </span>
        </div>

        <div className="gympop__bar-mid">
          <span className="gympop__plate" aria-label={`Score ${hud.totalScore}`}>
            <span className="gympop__label">Score</span>
            <b className="gympop__val">{hud.totalScore}</b>
          </span>

          <span
            className="gympop__plate gympop__time"
            data-low={lowTime || undefined}
            aria-label={`Time ${hud.timeSec} seconds`}
          >
            <span className="gympop__label">Time</span>
            <b className="gympop__val">{hud.timeSec}s</b>
          </span>
        </div>

        <div className="gympop__bar-right">
          <span
            className="gympop__lives" role="img"
            aria-label={hud.mode === '2p' ? `P1 ${hud.lives0} of ${START_LIVES} lives` : `${hud.lives0} of ${START_LIVES} lives`}
          >
            {hud.mode === '2p' && <span className="gympop__tag">P1</span>}
            {LIFE_SLOTS.map((i) => (
              <i
                key={i}
                className="gympop__pip gympop__pip--p1"
                data-on={i < hud.lives0 || undefined}
                aria-hidden="true"
              />
            ))}
          </span>

          {hud.mode === '2p' && (
            <span
              className="gympop__lives" role="img"
              aria-label={`P2 ${hud.lives1} of ${START_LIVES} lives`}
            >
              <span className="gympop__tag">P2</span>
              {LIFE_SLOTS.map((i) => (
                <i
                  key={i}
                  className="gympop__pip gympop__pip--p2"
                  data-on={i < hud.lives1 || undefined}
                  aria-hidden="true"
                />
              ))}
            </span>
          )}
        </div>
      </header>

      <div className="gympop__main">
        {touch && side && (
          <div ref={leftCtrlRef} className="gympop__side-left">
            {movePadNode}
          </div>
        )}

        <div className="gympop__stage">
          <div className="gympop__field">
            <canvas
              ref={canvasRef}
              className="gympop__canvas"
              tabIndex={touch ? -1 : 0}
              role="application"
              aria-label={touch
                ? 'School gymnasium court. Use the move pad and shoot button outside the court to play.'
                : 'School gymnasium court. Move with Left and Right or A and D, and shoot ropes with Space, Up, or W.'}
              onPointerDown={() => {
                if (active) {
                  const s = gameRef.current!;
                  if (s.phase === 'level_intro' && s.waitingStart) {
                    releaseStart(s);
                    sync();
                    draw();
                  }
                }
                if (!touch) canvasRef.current?.focus({ preventScroll: true });
              }}
            />

            {active && titleLevel === hud.levelIndex && (hud.phase === 'level_intro' || hud.phase === 'play') && (
              <div className="gympop__banner" aria-hidden="true">
                <strong>Level {levelNum} · {hud.levelName}</strong>
                <span className="gympop__prompt">{LEVEL_TIPS[hud.levelIndex]}</span>
                {touch && hud.waitingStart && hud.levelIndex === 0 && (
                  <span className="gympop__turn">Turn your phone for a bigger picture</span>
                )}
              </div>
            )}

            {active && hud.waitingStart && hud.phase === 'level_intro' && titleLevel !== hud.levelIndex && (
              <div className="gympop__banner" aria-hidden="true">
                <strong>{touch ? 'Slide to move. Shoot sends the rope up.' : 'Arrow keys move. Space shoots the rope.'}</strong>
                {touch && hud.levelIndex === 0 && (
                  <span className="gympop__turn">Turn your phone for a bigger picture</span>
                )}
              </div>
            )}

            {active && hud.waitingStart && hud.levelIndex === 0 && statsRef.current.bestLevel > 1 && (
              <button
                type="button"
                className="gympop__resume"
                onClick={() => {
                  begin(statsRef.current.bestLevel - 1);
                  canvasRef.current?.focus({ preventScroll: true });
                }}
              >
                Go on at level {statsRef.current.bestLevel}
              </button>
            )}

            {active && hud.phase === 'level_clear' && (
              <div className="gympop__banner gympop__banner--clear" aria-hidden="true">
                <strong>Level Clear!</strong>
                <span>+{hud.timeBonus} Time Bonus</span>
              </div>
            )}

            {active && hud.phase === 'hit_pause' && (
              <div className="gympop__banner gympop__banner--hit" aria-hidden="true">
                <strong>{hud.lastLossReason === 'timeout' ? "Time's up!" : 'Hit by a ball!'}</strong>
              </div>
            )}

            {!active && !ended && (
              <div className="gympop__paused">
                <strong>Paused</strong>
                <span>{touch ? 'Tap to carry on' : 'Click to carry on'}</span>
              </div>
            )}
          </div>
        </div>

        {touch && side && (
          <div ref={rightCtrlRef} className="gympop__side-right">
            {shootBtnNode}
          </div>
        )}
      </div>

      {touch && !side && (
        <div ref={deckRef} className="gympop__deck">
          {movePadNode}
          {shootBtnNode}
        </div>
      )}

      {!touch && (
        <div ref={deckRef} className="gympop__keystrip">
          <span className="gympop__keys">
            {hud.mode === '1p'
              ? 'Move: arrows or A / D. Shoot: Space, Up or W'
              : 'Blue: A / D and W or Space. Green: arrows and Up or Enter'}
          </span>
          <button type="button" className="gympop__pill" onClick={switchMode}>
            {hud.mode === '1p' ? 'Two players' : 'One player'}
          </button>
        </div>
      )}

      {ended && (
        <div className="gympop__over">
          <div
            ref={cardRef}
            tabIndex={-1}
            className="gympop__card"
            role="dialog"
            aria-label={hud.phase === 'victory' ? 'You won' : 'Game over'}
          >
            <h2>{hud.phase === 'victory' ? 'All 10 cleared' : 'Out of lives'}</h2>
            <p className="gympop__reason">
              {hud.phase === 'victory'
                ? 'Every ball is back in the closet.'
                : hud.lastLossReason === 'timeout'
                  ? `Time ran out on level ${levelNum}`
                  : `A ball hit you on level ${levelNum}`}
            </p>
            <p className="gympop__final">{hud.totalScore}</p>
            <p className="gympop__best">
              {newBestScoreRef.current && hud.totalScore > 0
                ? 'New best score'
                : `Best score: ${statsRef.current.bestScore}`}
            </p>
            <div className="gympop__choices">
              <button type="button" className="gympop__again" onClick={() => again()}>
                {hud.phase === 'game_over' && hud.levelIndex > 0 ? `Try level ${levelNum} again` : 'Again'}
              </button>
              {hud.phase === 'game_over' && hud.levelIndex > 0 && (
                <button type="button" className="gympop__again gympop__again--quiet" onClick={() => again(0)}>
                  Start at level 1
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="sr-only" aria-live="polite">{live}</div>
    </div>
  );
}
