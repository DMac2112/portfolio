// CURVES — local-multiplayer and bot trail-survival arcade game for DominikOS.
// Pure simulation lives in ./engine; this component renders the persistent trail
// canvas, vector pickups, preallocated crash sparks, audio cues, and controls.
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { AppProps } from '../../types';
import { useOSStore } from '../../store/osStore';
import { ownsShortcut, useProgramVisible } from '../../hooks/useProgramVisible';
import { useGameLoop } from '../../hooks/useGameLoop';
import { canvasDpr } from '../../hooks/canvasDpr';
import { toggleGameFullscreen, useElementFullscreen } from '../../hooks/useFullscreen';
import { useSystem } from '../../context/SystemContext';
import { tone, sweep, noise } from '../../sound';
import {
  createGame,
  restartMatch,
  setTurn,
  step,
  clearStamps,
  getStampAt,
  ARENA_W,
  ARENA_H,
  SUB_DT,
  COUNTDOWN_SECONDS,
  FIRST_COUNTDOWN_SECONDS,
  humansOut,
  PICKUP_RADIUS,
  PLAYER_PALETTE,
  type BotStrength,
  type CurvesEvent,
  type CurvesState,
  type MatchConfig,
  type PickupKind,
  type PlayerSlotConfig,
  type TurnInput,
} from './engine';
import './curves.css';

const STORAGE_KEY = 'dmos.v1.curves';
const SPARK_POOL_SIZE = 48;
const MAX_POINTERS = 8;
/** Trail pixels per court unit, so lines stay sharp on dense screens and in full screen. */
const TRAIL_RES = 2;
/** How much faster a round plays once every human in it has crashed. */
const SPECTATE_STEPS = 3;
const FONT = '"Trebuchet MS", "Segoe UI", Tahoma, "DejaVu Sans", sans-serif';

const HUMAN_COUNTS = [1, 2, 3, 4] as const;
const BOT_COUNTS = [0, 1, 2, 3, 4, 5] as const;
const BOT_STRENGTHS: readonly { id: BotStrength; label: string }[] = [
  { id: 'easy', label: 'Easy' },
  { id: 'medium', label: 'Med' },
  { id: 'hard', label: 'Hard' },
];

const KEY_LABELS: readonly string[] = ['← / →', 'A / D', 'J / L', 'N / M'];
const SHORT_KEY_TAGS: readonly string[] = ['← →', 'A D', 'J L', 'N M'];

const PICKUP_COLORS: Readonly<Record<PickupKind, string>> = {
  thin: '#4ade80',
  thick: '#fb923c',
  fast: '#38bdf8',
  slow: '#c084fc',
  erase: '#f1f5f9',
  through: '#fbbf24',
};

interface CurvesRecords {
  humanWins: number;
  bestScore: number;
}

interface Spark {
  active: boolean;
  kind: 0 | 1; // 0 = burst particle, 1 = erase ring
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
}

interface PointerSlot {
  active: boolean;
  pointerId: number;
  playerIdx: number;
  turn: TurnInput;
  /** Order of the press, so the newest finger of a player steers. */
  seq: number;
}

interface KeyHeld {
  left: [boolean, boolean, boolean, boolean];
  right: [boolean, boolean, boolean, boolean];
  last: [TurnInput, TurnInput, TurnInput, TurnInput];
}

interface HudPlayer {
  id: number;
  name: string;
  color: string;
  kind: 'human' | 'bot';
  botStrength: BotStrength;
  keyBadge: string;
  score: number;
  kills: number;
  survivalTime: number;
  alive: boolean;
  fxMask: number; // bitmask: 1=thin, 2=thick, 4=fast, 8=slow, 16=through
}

interface HudSnapshot {
  phase: CurvesState['phase'];
  round: number;
  targetScore: number;
  roundWinnerId: number;
  matchWinnerId: number;
  players: HudPlayer[];
  live: string;
}

interface SetupState {
  humans: number;
  bots: number;
  strength: BotStrength;
  pickups: boolean;
}

function loadRecords(): CurvesRecords {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { humanWins: 0, bestScore: 0 };
    const parsed = JSON.parse(raw) as Partial<CurvesRecords>;
    return {
      humanWins: typeof parsed.humanWins === 'number' && parsed.humanWins >= 0 ? parsed.humanWins : 0,
      bestScore: typeof parsed.bestScore === 'number' && parsed.bestScore >= 0 ? parsed.bestScore : 0,
    };
  } catch {
    return { humanWins: 0, bestScore: 0 };
  }
}

function saveRecords(rec: CurvesRecords): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rec));
  } catch {
    /* ignore storage limits */
  }
}

function clampBots(humans: number, bots: number): number {
  const minBots = Math.max(0, 2 - humans);
  const maxBots = Math.min(5, 6 - humans);
  return Math.max(minBots, Math.min(maxBots, bots));
}

function buildMatchConfig(setup: SetupState): MatchConfig {
  const players: PlayerSlotConfig[] = [];
  for (let i = 0; i < setup.humans; i++) {
    players.push({
      name: `P${i + 1}`,
      colorIndex: i,
      kind: 'human',
    });
  }
  const bots = clampBots(setup.humans, setup.bots);
  for (let b = 0; b < bots; b++) {
    players.push({
      name: `Bot ${b + 1}`,
      colorIndex: setup.humans + b,
      kind: 'bot',
      botStrength: setup.strength,
    });
  }
  return {
    players,
    pickupsEnabled: setup.pickups,
  };
}

function effectMaskFor(
  thin: number,
  thick: number,
  fast: number,
  slow: number,
  through: number,
): number {
  return (
    (thin > 0 ? 1 : 0) |
    (thick > 0 ? 2 : 0) |
    (fast > 0 ? 4 : 0) |
    (slow > 0 ? 8 : 0) |
    (through > 0 ? 16 : 0)
  );
}

function buildHudSnapshot(s: CurvesState, live: string): HudSnapshot {
  const players: HudPlayer[] = new Array(s.players.length);
  for (let i = 0; i < s.players.length; i++) {
    const p = s.players[i];
    const keyBadge =
      p.kind === 'human'
        ? SHORT_KEY_TAGS[i] ?? ''
        : p.botStrength === 'easy'
          ? 'EASY'
          : p.botStrength === 'medium'
            ? 'MED'
            : 'HARD';
    players[i] = {
      id: p.id,
      name: p.name,
      color: PLAYER_PALETTE[p.colorIndex].hex,
      kind: p.kind,
      botStrength: p.botStrength,
      keyBadge,
      score: p.score,
      kills: p.kills,
      survivalTime: p.totalSurvivalTime,
      alive: p.alive,
      fxMask: effectMaskFor(p.thinTimer, p.thickTimer, p.fastTimer, p.slowTimer, p.throughTimer),
    };
  }
  return {
    phase: s.phase,
    round: s.round,
    targetScore: s.targetScore,
    roundWinnerId: s.roundWinnerId,
    matchWinnerId: s.matchWinnerId,
    players,
    live,
  };
}

function createSparkPool(): Spark[] {
  const pool: Spark[] = new Array(SPARK_POOL_SIZE);
  for (let i = 0; i < SPARK_POOL_SIZE; i++) {
    pool[i] = {
      active: false,
      kind: 0,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      life: 0,
      maxLife: 1,
      color: '#ffffff',
    };
  }
  return pool;
}

function createPointerPool(): PointerSlot[] {
  const pool: PointerSlot[] = new Array(MAX_POINTERS);
  for (let i = 0; i < MAX_POINTERS; i++) {
    pool[i] = { active: false, pointerId: -1, playerIdx: 0, turn: 0, seq: 0 };
  }
  return pool;
}

function spawnSpark(
  pool: Spark[],
  kind: 0 | 1,
  x: number,
  y: number,
  vx: number,
  vy: number,
  maxLife: number,
  color: string,
): void {
  let target = -1;
  let lowestLife = 2;
  for (let i = 0; i < SPARK_POOL_SIZE; i++) {
    const sp = pool[i];
    if (!sp.active) {
      target = i;
      break;
    }
    const ratio = sp.life / sp.maxLife;
    if (ratio < lowestLife) {
      lowestLife = ratio;
      target = i;
    }
  }
  if (target < 0) target = 0;
  const slot = pool[target];
  slot.active = true;
  slot.kind = kind;
  slot.x = x;
  slot.y = y;
  slot.vx = vx;
  slot.vy = vy;
  slot.life = maxLife;
  slot.maxLife = maxLife;
  slot.color = color;
}

/* ----------------------------- canvas drawing ----------------------------- */

function drawPickupGlyph(
  ctx: CanvasRenderingContext2D,
  kind: PickupKind,
  x: number,
  y: number,
  color: string,
): void {
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.75;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (kind) {
    case 'thin': {
      // Converging inward arrows toward thin center line
      ctx.beginPath();
      ctx.moveTo(x, y - 6);
      ctx.lineTo(x, y + 6);
      ctx.moveTo(x - 7, y);
      ctx.lineTo(x - 2.5, y);
      ctx.moveTo(x - 4.5, y - 2.5);
      ctx.lineTo(x - 2.2, y);
      ctx.lineTo(x - 4.5, y + 2.5);
      ctx.moveTo(x + 7, y);
      ctx.lineTo(x + 2.5, y);
      ctx.moveTo(x + 4.5, y - 2.5);
      ctx.lineTo(x + 2.2, y);
      ctx.lineTo(x + 4.5, y + 2.5);
      ctx.stroke();
      break;
    }
    case 'thick': {
      // Wide parallel bars + outward arrows
      ctx.fillRect(x - 2.2, y - 5.5, 4.4, 11);
      ctx.beginPath();
      ctx.moveTo(x - 3.5, y);
      ctx.lineTo(x - 7.5, y);
      ctx.moveTo(x - 5.5, y - 2.5);
      ctx.lineTo(x - 7.8, y);
      ctx.lineTo(x - 5.5, y + 2.5);
      ctx.moveTo(x + 3.5, y);
      ctx.lineTo(x + 7.5, y);
      ctx.moveTo(x + 5.5, y - 2.5);
      ctx.lineTo(x + 7.8, y);
      ctx.lineTo(x + 5.5, y + 2.5);
      ctx.stroke();
      break;
    }
    case 'fast': {
      // Double forward chevrons (>>)
      ctx.beginPath();
      ctx.moveTo(x - 5.5, y - 4.5);
      ctx.lineTo(x - 1, y);
      ctx.lineTo(x - 5.5, y + 4.5);
      ctx.moveTo(x + 0.5, y - 4.5);
      ctx.lineTo(x + 5, y);
      ctx.lineTo(x + 0.5, y + 4.5);
      ctx.stroke();
      break;
    }
    case 'slow': {
      // Calm wave + minus bar
      ctx.beginPath();
      ctx.moveTo(x - 6.5, y - 2);
      ctx.quadraticCurveTo(x - 3.2, y - 5.5, x, y - 2);
      ctx.quadraticCurveTo(x + 3.2, y + 1.5, x + 6.5, y - 2);
      ctx.moveTo(x - 4.5, y + 4);
      ctx.lineTo(x + 4.5, y + 4);
      ctx.stroke();
      break;
    }
    case 'erase': {
      // Crisp 4-point wipe sparkle
      ctx.beginPath();
      ctx.moveTo(x, y - 7);
      ctx.lineTo(x + 2, y - 2);
      ctx.lineTo(x + 7, y);
      ctx.lineTo(x + 2, y + 2);
      ctx.lineTo(x, y + 7);
      ctx.lineTo(x - 2, y + 2);
      ctx.lineTo(x - 7, y);
      ctx.lineTo(x - 2, y - 2);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'through': {
      // Broken dashed-wall portal + pass-through arrow
      ctx.beginPath();
      ctx.moveTo(x - 1, y - 7);
      ctx.lineTo(x - 1, y - 3);
      ctx.moveTo(x - 1, y + 3);
      ctx.lineTo(x - 1, y + 7);
      ctx.moveTo(x - 6.5, y);
      ctx.lineTo(x + 6.5, y);
      ctx.moveTo(x + 3.5, y - 3);
      ctx.lineTo(x + 6.8, y);
      ctx.lineTo(x + 3.5, y + 3);
      ctx.stroke();
      break;
    }
  }
}

function drawTouchCornerBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  label: string,
  dir: -1 | 1,
  color: string,
  pressed: boolean,
): void {
  const w = 78;
  const h = 24;
  ctx.save();
  ctx.fillStyle = pressed ? 'rgba(255, 255, 255, 0.20)' : 'rgba(15, 18, 24, 0.65)';
  ctx.strokeStyle = pressed ? color : 'rgba(148, 163, 184, 0.45)';
  ctx.lineWidth = pressed ? 1.8 : 1;
  ctx.fillRect(x, y, w, h);
  ctx.strokeRect(x, y, w, h);

  // Crisp triangle chevron
  const cx = dir < 0 ? x + 13 : x + w - 13;
  const cy = y + h * 0.5;
  ctx.fillStyle = color;
  ctx.beginPath();
  if (dir < 0) {
    ctx.moveTo(cx - 4, cy);
    ctx.lineTo(cx + 3, cy - 4.5);
    ctx.lineTo(cx + 3, cy + 4.5);
  } else {
    ctx.moveTo(cx + 4, cy);
    ctx.lineTo(cx - 3, cy - 4.5);
    ctx.lineTo(cx - 3, cy + 4.5);
  }
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#e2e8f0';
  ctx.font = `700 12px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, dir < 0 ? x + 46 : x + 32, cy + 0.5);
  ctx.restore();
}

function clampVal(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/* ------------------------------- component -------------------------------- */

export default function CurvesApp({ windowId, focused }: AppProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const fsHostRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const trailCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const trailCtxRef = useRef<CanvasRenderingContext2D | null>(null);

  const [setup, setSetup] = useState<SetupState>({
    humans: 1,
    bots: 3,
    strength: 'medium',
    pickups: true,
  });

  const gameRef = useRef<CurvesState | null>(null);
  if (!gameRef.current) {
    gameRef.current = createGame(buildMatchConfig(setup));
  }

  const sparksRef = useRef<Spark[] | null>(null);
  if (!sparksRef.current) {
    sparksRef.current = createSparkPool();
  }

  const pointersRef = useRef<PointerSlot[] | null>(null);
  if (!pointersRef.current) {
    pointersRef.current = createPointerPool();
  }

  const keysRef = useRef<KeyHeld>({
    left: [false, false, false, false],
    right: [false, false, false, false],
    last: [0, 0, 0, 0],
  });

  const eventsScratchRef = useRef<CurvesEvent[]>([]);
  const countdownPipRef = useRef<number>(0);
  const [records, setRecords] = useState<CurvesRecords>(loadRecords);

  const visible = useProgramVisible();
  const minimized = useOSStore((st) => st.windows[windowId]?.state === 'minimized');
  const { prefs, input } = useSystem();
  // A screen that has been touched counts as touch, whatever the device reports.
  const [touched, setTouched] = useState(false);
  const touchMode = input === 'touch' || touched;
  const pressSeqRef = useRef(0);
  const active = focused && visible && !minimized;
  const activeRef = useRef(active);
  activeRef.current = active;

  useLayoutEffect(() => {
    fsHostRef.current =
      (rootRef.current?.closest('.win, .mwin') as HTMLElement | null) ?? rootRef.current;
  }, []);

  const isFullscreen = useElementFullscreen(fsHostRef);

  const [hud, setHud] = useState<HudSnapshot>(() =>
    buildHudSnapshot(
      gameRef.current!,
      input === 'touch'
        ? 'Match starting. Hold the left or right side of the court to steer.'
        : 'Match starting. Steer with Left and Right arrows.',
    ),
  );
  const hudCacheRef = useRef<HudSnapshot>(hud);

  const ensureTrailCtx = useCallback((): CanvasRenderingContext2D | null => {
    if (!trailCanvasRef.current && typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = ARENA_W * TRAIL_RES;
      c.height = ARENA_H * TRAIL_RES;
      trailCanvasRef.current = c;
      trailCtxRef.current = c.getContext('2d');
      trailCtxRef.current?.setTransform(TRAIL_RES, 0, 0, TRAIL_RES, 0, 0);
    }
    return trailCtxRef.current;
  }, []);

  const clearTrailLayer = useCallback(() => {
    const tc = ensureTrailCtx();
    if (tc) tc.clearRect(0, 0, ARENA_W, ARENA_H);
  }, [ensureTrailCtx]);

  const clearSparks = useCallback(() => {
    const pool = sparksRef.current;
    if (!pool) return;
    for (let i = 0; i < SPARK_POOL_SIZE; i++) {
      pool[i].active = false;
    }
  }, []);

  const syncPlayerTurns = useCallback(() => {
    const s = gameRef.current;
    const pointers = pointersRef.current;
    if (!s || !pointers) return;
    const k = keysRef.current;

    for (let i = 0; i < s.players.length; i++) {
      if (s.players[i].kind !== 'human') continue;
      let turn: TurnInput = 0;
      let newest = 0;
      if (i < 4) {
        const l = k.left[i];
        const r = k.right[i];
        if (l && r) turn = k.last[i];
        else if (l) turn = -1;
        else if (r) turn = 1;
      }
      for (let p = 0; p < MAX_POINTERS; p++) {
        const slot = pointers[p];
        if (slot.active && slot.playerIdx === i && slot.seq > newest) {
          turn = slot.turn;
          newest = slot.seq;
        }
      }
      setTurn(s, i, turn);
    }
  }, []);

  const clearAllInputs = useCallback(() => {
    const k = keysRef.current;
    for (let i = 0; i < 4; i++) {
      k.left[i] = false;
      k.right[i] = false;
      k.last[i] = 0;
    }
    const pointers = pointersRef.current;
    if (pointers) {
      for (let i = 0; i < MAX_POINTERS; i++) {
        pointers[i].active = false;
        pointers[i].pointerId = -1;
      }
    }
    syncPlayerTurns();
  }, [syncPlayerTurns]);

  const syncHudIfChanged = useCallback((s: CurvesState, forceLive?: string) => {
    const prev = hudCacheRef.current;
    let changed =
      forceLive !== undefined ||
      prev.phase !== s.phase ||
      prev.round !== s.round ||
      prev.targetScore !== s.targetScore ||
      prev.roundWinnerId !== s.roundWinnerId ||
      prev.matchWinnerId !== s.matchWinnerId ||
      prev.players.length !== s.players.length;

    if (!changed) {
      for (let i = 0; i < s.players.length; i++) {
        const sp = s.players[i];
        const pp = prev.players[i];
        const fx = effectMaskFor(sp.thinTimer, sp.thickTimer, sp.fastTimer, sp.slowTimer, sp.throughTimer);
        if (pp.score !== sp.score || pp.alive !== sp.alive || pp.fxMask !== fx) {
          changed = true;
          break;
        }
      }
    }
    if (!changed) return;

    const next = buildHudSnapshot(s, forceLive ?? prev.live);
    hudCacheRef.current = next;
    setHud(next);
  }, []);

  const playEventAudio = useCallback(
    (e: CurvesEvent) => {
      if (prefs.muted) return;
      switch (e.type) {
        case 'round_start':
          tone(0, 440, 0.06, 0.04, 'triangle');
          break;
        case 'go':
          tone(0, 880, 0.11, 0.06, 'sine');
          break;
        case 'kill':
          noise(0, 0.14, 0.09, 900, 'lowpass', 1.0);
          sweep(0, 320, 75, 0.18, 0.08, 'sawtooth');
          break;
        case 'pickup_collect':
          if (e.kind === 'erase') {
            noise(0, 0.18, 0.05, 2400, 'highpass', 1.4);
            sweep(0, 700, 1480, 0.18, 0.05, 'sine');
          } else if (e.kind === 'thick' || e.kind === 'slow') {
            sweep(0, 340, 190, 0.16, 0.06, 'sawtooth');
            tone(0.06, 220, 0.12, 0.04, 'triangle');
          } else {
            sweep(0, 520, 960, 0.12, 0.06, 'triangle');
            tone(0.05, 1046, 0.08, 0.04, 'sine');
          }
          break;
        case 'round_over':
          tone(0, 523.25, 0.11, 0.06, 'triangle');
          tone(0.09, 659.25, 0.18, 0.07, 'triangle');
          break;
        case 'match_over':
          tone(0, 523.25, 0.28, 0.06, 'triangle');
          tone(0.08, 659.25, 0.28, 0.06, 'triangle');
          tone(0.16, 783.99, 0.34, 0.06, 'triangle');
          tone(0.24, 1046.5, 0.48, 0.07, 'sine');
          break;
        default:
          break;
      }
    },
    [prefs.muted],
  );

  const handleEvents = useCallback(
    (s: CurvesState, events: CurvesEvent[]) => {
      const pool = sparksRef.current;
      let liveMsg: string | undefined;

      for (let i = 0; i < events.length; i++) {
        const e = events[i];
        playEventAudio(e);

        switch (e.type) {
          case 'round_start':
            clearTrailLayer();
            clearSparks();
            countdownPipRef.current = 0;
            // Keys and fingers still held steer the new round from its start.
            syncPlayerTurns();
            liveMsg = `Round ${e.round} starting.`;
            break;
          case 'go':
            liveMsg = `Round ${e.round} live.`;
            break;
          case 'erase':
            clearTrailLayer();
            if (pool && !prefs.reducedMotion) {
              spawnSpark(pool, 1, e.x, e.y, 0, 0, 0.45, '#f1f5f9');
              for (let k = 0; k < 8; k++) {
                const a = (k / 8) * Math.PI * 2;
                const sp = 95;
                spawnSpark(pool, 0, e.x, e.y, Math.cos(a) * sp, Math.sin(a) * sp, 0.35, '#f1f5f9');
              }
            }
            break;
          case 'kill': {
            const p = s.players[e.playerId - 1];
            const col = p ? PLAYER_PALETTE[p.colorIndex].light : '#ffffff';
            if (pool && !prefs.reducedMotion) {
              for (let k = 0; k < 12; k++) {
                const a = (k / 12) * Math.PI * 2 + (k % 2) * 0.18;
                const sp = 55 + (k % 4) * 38;
                const c = k % 4 === 0 ? '#ffffff' : col;
                spawnSpark(pool, 0, e.x, e.y, Math.cos(a) * sp, Math.sin(a) * sp, 0.38, c);
              }
            }
            break;
          }
          case 'round_over': {
            const w = e.winnerId > 0 ? s.players[e.winnerId - 1] : undefined;
            liveMsg = w ? `Round ${e.round} won by ${w.name}.` : `Round ${e.round} ended in a draw.`;
            break;
          }
          case 'match_over': {
            const w = e.winnerId > 0 ? s.players[e.winnerId - 1] : undefined;
            let topHuman = 0;
            for (let j = 0; j < s.players.length; j++) {
              if (s.players[j].kind === 'human' && s.players[j].score > topHuman) {
                topHuman = s.players[j].score;
              }
            }
            setRecords((prev) => {
              const next: CurvesRecords = {
                humanWins: prev.humanWins + (w && w.kind === 'human' ? 1 : 0),
                bestScore: Math.max(prev.bestScore, topHuman),
              };
              saveRecords(next);
              return next;
            });
            liveMsg = w
              ? `Match over. ${w.name} wins with ${e.topScore} points.`
              : `Match over.`;
            break;
          }
          default:
            break;
        }
      }

      syncHudIfChanged(s, liveMsg);
    },
    [clearSparks, clearTrailLayer, playEventAudio, prefs.reducedMotion, syncHudIfChanged, syncPlayerTurns],
  );

  const drainStamps = useCallback(
    (s: CurvesState) => {
      if (s.stampCount <= 0) return;
      const tc = ensureTrailCtx();
      if (!tc) {
        clearStamps(s);
        return;
      }
      tc.lineCap = 'round';
      tc.lineJoin = 'round';
      for (let i = 0; i < s.stampCount; i++) {
        const st = getStampAt(s, i);
        tc.strokeStyle = PLAYER_PALETTE[st.colorIndex].hex;
        tc.lineWidth = st.radius * 2;
        tc.beginPath();
        tc.moveTo(st.x1, st.y1);
        tc.lineTo(st.x2, st.y2);
        tc.stroke();
      }
      clearStamps(s);
    },
    [ensureTrailCtx],
  );

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const s = gameRef.current;
    if (!canvas || !s) return;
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

    // On an upright screen the court stands on end. Left and right turns stay the same.
    const upright = ch > cw * 1.1;
    const viewW = upright ? ARENA_H : ARENA_W;
    const viewH = upright ? ARENA_W : ARENA_H;
    const scale = Math.min(canvas.width / viewW, canvas.height / viewH);
    const ox = (canvas.width - viewW * scale) * 0.5;
    const oy = (canvas.height - viewH * scale) * 0.5;
    // Words and hints keep a readable size when the court is drawn small.
    const k = clampVal(dpr / scale, 1, 2) * (prefs.largeText ? 1.1 : 1);
    const courtSpace = () => {
      if (upright) ctx.setTransform(0, scale, -scale, 0, ox + ARENA_H * scale, oy);
      else ctx.setTransform(scale, 0, 0, scale, ox, oy);
    };
    const viewSpace = () => ctx.setTransform(scale, 0, 0, scale, ox, oy);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#090b10';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    courtSpace();
    ctx.imageSmoothingEnabled = true;

    // 1. Dark graphite court + hairline coordinate ticks
    ctx.fillStyle = '#0f1218';
    ctx.fillRect(0, 0, ARENA_W, ARENA_H);

    ctx.strokeStyle = '#1d2330';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 80; x < ARENA_W; x += 80) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, 8);
      ctx.moveTo(x + 0.5, ARENA_H - 8);
      ctx.lineTo(x + 0.5, ARENA_H);
      for (let y = 80; y < ARENA_H; y += 80) {
        ctx.moveTo(x - 4, y + 0.5);
        ctx.lineTo(x + 4, y + 0.5);
        ctx.moveTo(x + 0.5, y - 4);
        ctx.lineTo(x + 0.5, y + 4);
      }
    }
    for (let y = 80; y < ARENA_H; y += 80) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(8, y + 0.5);
      ctx.moveTo(ARENA_W - 8, y + 0.5);
      ctx.lineTo(ARENA_W, y + 0.5);
    }
    ctx.stroke();

    // 2. Persistent offscreen trails
    const trailLayer = trailCanvasRef.current;
    if (trailLayer) {
      ctx.drawImage(trailLayer, 0, 0, ARENA_W, ARENA_H);
    }

    // 3. Pickups
    for (let i = 0; i < s.pickups.length; i++) {
      const pk = s.pickups[i];
      if (!pk.active) continue;
      if (pk.ttl < 3.0 && !prefs.reducedMotion && Math.floor(pk.ttl * 7) % 2 === 1) {
        continue;
      }
      const col = PICKUP_COLORS[pk.kind];
      const pulse = prefs.reducedMotion ? 0 : Math.sin(s.playTime * 5 + pk.id) * 0.8;
      const r = PICKUP_RADIUS + pulse;

      ctx.fillStyle = '#141923';
      ctx.beginPath();
      ctx.arc(pk.x, pk.y, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pk.x, pk.y, r, 0, Math.PI * 2);
      ctx.stroke();

      // The sign stays upright when the court stands on end
      ctx.save();
      ctx.translate(pk.x, pk.y);
      if (upright) ctx.rotate(-Math.PI / 2);
      drawPickupGlyph(ctx, pk.kind, 0, 0, col);
      ctx.restore();
    }

    // 4. Touch guide badges (1P left/right or 2P top/bottom split)
    if (touchMode) {
      let humanCount = 0;
      for (let i = 0; i < s.players.length; i++) {
        if (s.players[i].kind === 'human') humanCount++;
      }
      const pointers = pointersRef.current;
      let p1L = false;
      let p1R = false;
      let p2L = false;
      let p2R = false;
      if (pointers) {
        for (let i = 0; i < MAX_POINTERS; i++) {
          const sl = pointers[i];
          if (!sl.active) continue;
          if (sl.playerIdx === 0 && sl.turn < 0) p1L = true;
          if (sl.playerIdx === 0 && sl.turn > 0) p1R = true;
          if (sl.playerIdx === 1 && sl.turn < 0) p2L = true;
          if (sl.playerIdx === 1 && sl.turn > 0) p2R = true;
        }
      }

      viewSpace();
      const badge = (right: boolean, top: boolean, label: string, player: number, on: boolean) => {
        ctx.save();
        ctx.translate(right ? viewW - 12 - 78 * k : 12, top ? 12 : viewH - 12 - 24 * k);
        ctx.scale(k, k);
        drawTouchCornerBadge(ctx, 0, 0, label, right ? 1 : -1, PLAYER_PALETTE[player].light, on);
        ctx.restore();
      };

      if (humanCount === 1) {
        if (s.phase === 'countdown' || p1L || p1R) {
          if (s.phase === 'countdown') {
            ctx.save();
            ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
            ctx.setLineDash([6, 6]);
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(viewW * 0.5, 16);
            ctx.lineTo(viewW * 0.5, viewH - 16);
            ctx.stroke();
            ctx.restore();
          }
          badge(false, false, 'LEFT', 0, p1L);
          badge(true, false, 'RIGHT', 0, p1R);
        }
      } else if (humanCount >= 2) {
        ctx.save();
        ctx.strokeStyle = s.phase === 'countdown' ? 'rgba(148, 163, 184, 0.25)' : 'rgba(148, 163, 184, 0.09)';
        ctx.setLineDash([8, 8]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(16, viewH * 0.5);
        ctx.lineTo(viewW - 16, viewH * 0.5);
        ctx.stroke();
        ctx.restore();

        if (s.phase === 'countdown' || p1L || p1R || p2L || p2R) {
          badge(false, true, 'P2', 1, p2L);
          badge(true, true, 'P2', 1, p2R);
          badge(false, false, 'P1', 0, p1L);
          badge(true, false, 'P1', 0, p1R);
        }
      }
      courtSpace();
    }

    // 5. Players: spawn guides during countdown, or live nibs / dead marks
    let anyThrough = false;
    let botNum = 0;
    let humans = 0;
    for (let i = 0; i < s.players.length; i++) {
      if (s.players[i].kind === 'human') humans++;
    }
    for (let i = 0; i < s.players.length; i++) {
      const p = s.players[i];
      if (p.kind === 'bot') botNum++;
      if (p.alive && p.throughTimer > 0) anyThrough = true;

      const spec = PLAYER_PALETTE[p.colorIndex];
      const cos = Math.cos(p.angle);
      const sin = Math.sin(p.angle);

      if (!p.alive) {
        // Subtle crash X marker
        ctx.strokeStyle = spec.hex;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(p.x - 4, p.y - 4);
        ctx.lineTo(p.x + 4, p.y + 4);
        ctx.moveTo(p.x + 4, p.y - 4);
        ctx.lineTo(p.x - 4, p.y + 4);
        ctx.stroke();
        ctx.globalAlpha = 1;
        continue;
      }

      if (s.phase === 'countdown') {
        // Dotted lead line + directional arrow + tag
        const leadLen = 36;
        const tipX = p.x + cos * leadLen;
        const tipY = p.y + sin * leadLen;

        ctx.save();
        ctx.strokeStyle = spec.light;
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(tipX, tipY);
        ctx.stroke();
        ctx.setLineDash([]);

        // Arrowhead
        const headLen = 9;
        const ax1 = tipX - Math.cos(p.angle - 0.52) * headLen;
        const ay1 = tipY - Math.sin(p.angle - 0.52) * headLen;
        const ax2 = tipX - Math.cos(p.angle + 0.52) * headLen;
        const ay2 = tipY - Math.sin(p.angle + 0.52) * headLen;
        ctx.fillStyle = spec.light;
        ctx.beginPath();
        ctx.moveTo(tipX + cos * 3, tipY + sin * 3);
        ctx.lineTo(ax1, ay1);
        ctx.lineTo(ax2, ay2);
        ctx.closePath();
        ctx.fill();

        // Spawn nib
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = spec.hex;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius + 1.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Tag label opposite heading so it never hides the arrow, upright on screen
        const tag =
          p.kind !== 'human'
            ? `B${botNum}`
            : humans === 1
              ? 'You'
              : `${p.name}${touchMode ? '' : ` (${SHORT_KEY_TAGS[i] ?? ''})`}`;
        viewSpace();
        ctx.font = `700 ${Math.round(12 * k)}px ${FONT}`;
        const tw = Math.ceil(ctx.measureText(tag).width) + 10;
        const th = Math.round(18 * k);
        const ax = p.x - cos * (14 + 10 * k);
        const ay = p.y - sin * (14 + 10 * k);
        const lx = clampVal((upright ? ARENA_H - ay : ax) - tw * 0.5, 6, viewW - tw - 6);
        const ly = clampVal((upright ? ax : ay) - th * 0.5, 6, viewH - th - 6);

        ctx.fillStyle = 'rgba(13, 16, 22, 0.88)';
        ctx.strokeStyle = spec.hex;
        ctx.lineWidth = 1.4;
        ctx.fillRect(lx, ly, tw, th);
        ctx.strokeRect(lx, ly, tw, th);

        ctx.fillStyle = spec.light;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(tag, lx + tw * 0.5, ly + th * 0.5 + 0.5);
        ctx.restore();
        courtSpace();
      } else {
        // Active nib
        const r = Math.max(2.6, p.radius + 0.6);
        if (p.throughTimer > 0) {
          ctx.strokeStyle = '#fbbf24';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r + 3.2, 0, Math.PI * 2);
          ctx.stroke();
        }

        if (p.gapRemaining > 0) {
          ctx.save();
          ctx.strokeStyle = spec.light;
          ctx.lineWidth = 2;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.arc(p.x, p.y, r + 0.6, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();

          ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
          ctx.beginPath();
          ctx.arc(p.x, p.y, Math.max(1.4, r * 0.55), 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = spec.hex;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }

        // Tiny directional nose notch
        const nx = p.x + cos * (r + 1.5);
        const ny = p.y + sin * (r + 1.5);
        ctx.fillStyle = spec.light;
        ctx.beginPath();
        ctx.arc(nx, ny, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 6. Crash sparks & erase wipe rings
    const sparks = sparksRef.current;
    if (sparks && !prefs.reducedMotion) {
      for (let i = 0; i < SPARK_POOL_SIZE; i++) {
        const sp = sparks[i];
        if (!sp.active) continue;
        const alpha = clampVal(sp.life / sp.maxLife, 0, 1);
        ctx.globalAlpha = alpha;
        if (sp.kind === 1) {
          const progress = 1 - alpha;
          ctx.strokeStyle = sp.color;
          ctx.lineWidth = 2.5 * alpha + 0.5;
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, 14 + progress * 190, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          ctx.fillStyle = sp.color;
          ctx.fillRect(sp.x - 1.5, sp.y - 1.5, 3, 3);
        }
      }
      ctx.globalAlpha = 1;
    }

    // 7. Countdown progress pill at top center, and the first round's short rules
    if (s.phase === 'countdown') {
      const length = s.round === 1 ? FIRST_COUNTDOWN_SECONDS : COUNTDOWN_SECONDS;
      const pct = clampVal(1 - s.phaseTimer / length, 0, 1);
      const size = Math.round(12 * k);
      const rowH = Math.round(18 * k);
      const pw = Math.round(148 * k);
      const ph = Math.round(22 * k);
      const px = (viewW - pw) * 0.5;
      // Two players on one screen have badges along the top and bottom
      const edge = touchMode && humans >= 2 ? 24 + 24 * k : 12;
      // The first round's words are tall: they go into the half where your own dot is not.
      const me = s.players[0];
      const low = s.round === 1 && !!me && (upright ? me.x : me.y) < viewH * 0.5;
      const py = low ? viewH - edge - ph - 6 - (rowH * 2 + 8) : edge;
      viewSpace();
      ctx.fillStyle = 'rgba(13, 16, 22, 0.86)';
      ctx.strokeStyle = '#3a465c';
      ctx.lineWidth = 1.5;
      ctx.fillRect(px, py, pw, ph);
      ctx.strokeRect(px, py, pw, ph);

      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(px + 2, py + ph - 4.5, (pw - 4) * pct, 2.5);

      ctx.fillStyle = '#f8fafc';
      ctx.font = `700 ${size}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`ROUND ${s.round}  READY`, viewW * 0.5, py + ph * 0.45);

      if (s.round === 1) {
        const goal = humans === 1 ? 'You are red. Do not hit any line.' : 'Do not hit any line.';
        const how = touchMode
          ? humans >= 2
            ? 'Hold a side of your half to steer'
            : 'Hold left or right to steer'
          : humans >= 2
            ? 'P1 ← → · P2 A D'
            : 'Steer with ← and →';
        const textW = Math.max(ctx.measureText(goal).width, ctx.measureText(how).width);
        const hw = Math.min(viewW - 24, Math.ceil(textW) + 20);
        const hx = (viewW - hw) * 0.5;
        const hy = py + ph + 6;
        ctx.fillStyle = 'rgba(13, 16, 22, 0.88)';
        ctx.lineWidth = 1.25;
        ctx.fillRect(hx, hy, hw, rowH * 2 + 8);
        ctx.strokeRect(hx, hy, hw, rowH * 2 + 8);

        ctx.fillStyle = '#e2e8f0';
        ctx.fillText(goal, viewW * 0.5, hy + 4 + rowH * 0.5, hw - 12);
        ctx.fillText(how, viewW * 0.5, hy + 4 + rowH * 1.5, hw - 12);
      }
      courtSpace();
    }

    // 8. Court border (solid slate or gold dashed while any alive player has wall-wrap)
    ctx.save();
    if (anyThrough) {
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([12, 8]);
      ctx.lineDashOffset = prefs.reducedMotion ? 0 : -(s.playTime * 40);
      ctx.strokeRect(1.25, 1.25, ARENA_W - 2.5, ARENA_H - 2.5);
    } else {
      ctx.strokeStyle = '#3a465c';
      ctx.lineWidth = 2;
      ctx.strokeRect(1, 1, ARENA_W - 2, ARENA_H - 2);
    }
    ctx.restore();
  }, [prefs.largeText, prefs.reducedMotion, touchMode]);

  const applySetup = useCallback(
    (next: SetupState) => {
      const clamped: SetupState = {
        ...next,
        bots: clampBots(next.humans, next.bots),
      };
      setSetup(clamped);
      clearAllInputs();
      clearSparks();
      clearTrailLayer();
      countdownPipRef.current = 0;
      const fresh = createGame(buildMatchConfig(clamped));
      gameRef.current = fresh;
      if (!prefs.muted) {
        tone(0, 440, 0.05, 0.035, 'triangle');
      }
      const nextHud = buildHudSnapshot(
        fresh,
        `New match: ${clamped.humans}P vs ${clamped.bots} ${clamped.strength} bots.`,
      );
      hudCacheRef.current = nextHud;
      setHud(nextHud);
      draw();
      canvasRef.current?.focus({ preventScroll: true });
    },
    [clearAllInputs, clearSparks, clearTrailLayer, draw, prefs.muted],
  );

  const restartNow = useCallback(() => {
    const s = gameRef.current;
    if (!s) return;
    clearAllInputs();
    clearSparks();
    clearTrailLayer();
    countdownPipRef.current = 0;
    restartMatch(s);
    if (!prefs.muted) {
      tone(0, 440, 0.06, 0.04, 'triangle');
    }
    syncHudIfChanged(s, `Match restarted. Round 1.`);
    draw();
    canvasRef.current?.focus({ preventScroll: true });
  }, [clearAllInputs, clearSparks, clearTrailLayer, draw, prefs.muted, syncHudIfChanged]);

  const advanceRoundOrRestart = useCallback(() => {
    const s = gameRef.current;
    if (!s) return;
    if (s.phase === 'match_over') {
      restartNow();
      return;
    }
    if (s.phase === 'round_over') {
      const ev = eventsScratchRef.current;
      ev.length = 0;
      s.phaseTimer = 0.001;
      step(s, SUB_DT, ev);
      if (ev.length > 0) handleEvents(s, ev);
      drainStamps(s);
      draw();
    }
  }, [drainStamps, draw, handleEvents, restartNow]);

  // Clear held steering when deactivated or blurred
  useEffect(() => {
    if (!active) {
      clearAllInputs();
    }
  }, [active, clearAllInputs]);

  useEffect(() => {
    const onBlur = () => clearAllInputs();
    window.addEventListener('blur', onBlur);
    return () => window.removeEventListener('blur', onBlur);
  }, [clearAllInputs]);

  // Draw on mount & whenever stage resizes (including while paused)
  useEffect(() => {
    ensureTrailCtx();
    draw();
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      draw();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [draw, ensureTrailCtx]);

  // Keyboard controls while active
  useEffect(() => {
    if (!active) return;
    canvasRef.current?.focus({ preventScroll: true });

    const mapKey = (e: KeyboardEvent): { playerIdx: number; dir: TurnInput } | null => {
      switch (e.code) {
        case 'ArrowLeft':
          return { playerIdx: 0, dir: -1 };
        case 'ArrowRight':
          return { playerIdx: 0, dir: 1 };
        case 'KeyA':
          return { playerIdx: 1, dir: -1 };
        case 'KeyD':
          return { playerIdx: 1, dir: 1 };
        case 'KeyJ':
          return { playerIdx: 2, dir: -1 };
        case 'KeyL':
          return { playerIdx: 2, dir: 1 };
        case 'KeyN':
          return { playerIdx: 3, dir: -1 };
        case 'KeyM':
          return { playerIdx: 3, dir: 1 };
        default:
          return null;
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!ownsShortcut(e, canvasRef.current) || e.ctrlKey || e.metaKey) return;
      const s = gameRef.current;
      if (!s) return;

      if (e.code === 'Space' || e.code === 'Enter') {
        if (s.phase === 'round_over' || s.phase === 'match_over') {
          e.preventDefault();
          if (!e.repeat) advanceRoundOrRestart();
          return;
        }
        if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
          e.preventDefault();
        }
        return;
      }

      if (e.code === 'KeyR' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        if (!e.repeat) restartNow();
        return;
      }

      const mapped = mapKey(e);
      if (!mapped) return;
      if (mapped.playerIdx >= s.players.length || s.players[mapped.playerIdx].kind !== 'human') {
        return;
      }

      e.preventDefault();
      if (e.repeat) return;
      const k = keysRef.current;
      if (mapped.dir < 0) {
        k.left[mapped.playerIdx] = true;
        k.last[mapped.playerIdx] = -1;
      } else {
        k.right[mapped.playerIdx] = true;
        k.last[mapped.playerIdx] = 1;
      }
      syncPlayerTurns();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const mapped = mapKey(e);
      if (!mapped) return;
      const k = keysRef.current;
      if (mapped.dir < 0) k.left[mapped.playerIdx] = false;
      else k.right[mapped.playerIdx] = false;
      syncPlayerTurns();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [active, advanceRoundOrRestart, restartNow, syncPlayerTurns]);

  // Multi-touch & pointer steering on canvas
  const resolvePointerTarget = useCallback(
    (clientX: number, clientY: number, el: HTMLCanvasElement): { playerIdx: number; turn: TurnInput } => {
      const rect = el.getBoundingClientRect();
      const nx = rect.width > 0 ? (clientX - rect.left) / rect.width : 0.5;
      const ny = rect.height > 0 ? (clientY - rect.top) / rect.height : 0.5;
      const s = gameRef.current;
      let humanCount = 1;
      if (s) {
        humanCount = 0;
        for (let i = 0; i < s.players.length; i++) {
          if (s.players[i].kind === 'human') humanCount++;
        }
      }
      const turn: TurnInput = nx < 0.5 ? -1 : 1;
      if (humanCount >= 2) {
        return { playerIdx: ny >= 0.5 ? 0 : 1, turn };
      }
      return { playerIdx: 0, turn };
    },
    [],
  );

  const onCanvasPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      e.currentTarget.focus({ preventScroll: true });
      if (e.pointerType === 'touch') {
        setTouched(true);
      }
      if (!activeRef.current) return;

      const s = gameRef.current;
      if (s && (s.phase === 'round_over' || s.phase === 'match_over')) {
        const matchOver = s.phase === 'match_over';
        advanceRoundOrRestart();
        // The finger that skips the wait also steers the round it starts
        if (matchOver) return;
      }

      if (e.pointerType === 'mouse' && e.button !== 0) return;

      const pointers = pointersRef.current;
      if (!pointers) return;

      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* ignore synthetic pointer events */
      }

      const target = resolvePointerTarget(e.clientX, e.clientY, e.currentTarget);
      let slotIdx = -1;
      for (let i = 0; i < MAX_POINTERS; i++) {
        if (pointers[i].active && pointers[i].pointerId === e.pointerId) {
          slotIdx = i;
          break;
        }
        if (!pointers[i].active && slotIdx < 0) {
          slotIdx = i;
        }
      }
      if (slotIdx >= 0) {
        const slot = pointers[slotIdx];
        slot.active = true;
        slot.pointerId = e.pointerId;
        slot.playerIdx = target.playerIdx;
        slot.turn = target.turn;
        slot.seq = ++pressSeqRef.current;
        syncPlayerTurns();
      }
    },
    [advanceRoundOrRestart, resolvePointerTarget, syncPlayerTurns],
  );

  const onCanvasPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      const pointers = pointersRef.current;
      if (!pointers) return;
      for (let i = 0; i < MAX_POINTERS; i++) {
        const slot = pointers[i];
        if (slot.active && slot.pointerId === e.pointerId) {
          const target = resolvePointerTarget(e.clientX, e.clientY, e.currentTarget);
          // A finger keeps its player, even when it slides into the other half
          if (slot.turn !== target.turn) {
            slot.turn = target.turn;
            syncPlayerTurns();
          }
          return;
        }
      }
    },
    [resolvePointerTarget, syncPlayerTurns],
  );

  const releasePointer = useCallback(
    (pointerId: number) => {
      const pointers = pointersRef.current;
      if (!pointers) return;
      let changed = false;
      for (let i = 0; i < MAX_POINTERS; i++) {
        if (pointers[i].active && pointers[i].pointerId === pointerId) {
          pointers[i].active = false;
          pointers[i].pointerId = -1;
          changed = true;
        }
      }
      if (changed) syncPlayerTurns();
    },
    [syncPlayerTurns],
  );

  const onCanvasPointerUp = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      releasePointer(e.pointerId);
    },
    [releasePointer],
  );

  // Main 60 Hz game loop (completely stopped when !active)
  useGameLoop(
    (dt) => {
      const s = gameRef.current;
      if (!s) return;

      const ev = eventsScratchRef.current;
      ev.length = 0;

      step(s, dt, ev);
      // With every human out, the bots finish the round quickly
      for (let i = 1; i < SPECTATE_STEPS && s.phase === 'playing' && humansOut(s); i++) {
        step(s, dt, ev);
      }

      // Mid-countdown audio pip
      if (s.phase === 'countdown' && countdownPipRef.current === 0 && s.phaseTimer <= 0.55) {
        countdownPipRef.current = 1;
        if (!prefs.muted) {
          tone(0, 523.25, 0.06, 0.04, 'triangle');
        }
      }

      if (ev.length > 0) {
        handleEvents(s, ev);
      } else {
        syncHudIfChanged(s);
      }

      drainStamps(s);

      // Update spark pool in place
      const sparks = sparksRef.current;
      if (sparks) {
        if (prefs.reducedMotion) {
          for (let i = 0; i < SPARK_POOL_SIZE; i++) sparks[i].active = false;
        } else {
          for (let i = 0; i < SPARK_POOL_SIZE; i++) {
            const sp = sparks[i];
            if (!sp.active) continue;
            sp.life -= dt;
            if (sp.life <= 0) {
              sp.active = false;
              continue;
            }
            if (sp.kind === 0) {
              sp.x += sp.vx * dt;
              sp.y += sp.vy * dt;
              sp.vx *= 0.94;
              sp.vy *= 0.94;
            }
          }
        }
      }

      draw();
    },
    active,
  );

  const roundWinner =
    hud.roundWinnerId > 0 ? hud.players.find((p) => p.id === hud.roundWinnerId) : undefined;
  const matchWinner =
    hud.matchWinnerId > 0 ? hud.players.find((p) => p.id === hud.matchWinnerId) : undefined;

  const rankedPlayers =
    hud.phase === 'match_over'
      ? [...hud.players].sort((a, b) => {
          if (b.score !== a.score) return b.score - a.score;
          if (b.kills !== a.kills) return b.kills - a.kills;
          return b.survivalTime - a.survivalTime;
        })
      : [];

  return (
    <div ref={rootRef} className="curves">
      {/* Compact inline setup strip */}
      <div className="curves__bar" role="toolbar" aria-label="Match setup">
        <div className="curves__group" role="group" aria-label="Human players">
          <span className="curves__lbl">Humans</span>
          {/* The third and fourth player need their own keys */}
          {HUMAN_COUNTS.filter((h) => !touchMode || h <= 2).map((h) => (
            <button
              key={h}
              type="button"
              className="curves__btn"
              aria-pressed={setup.humans === h}
              onClick={() => applySetup({ ...setup, humans: h })}
            >
              {h}P
            </button>
          ))}
        </div>

        <span className="curves__sep" aria-hidden="true" />

        <div className="curves__group" role="group" aria-label="Bot count">
          <span className="curves__lbl">Bots</span>
          {BOT_COUNTS.map((b) => {
            const total = setup.humans + b;
            const valid = total >= 2 && total <= 6;
            return (
              <button
                key={b}
                type="button"
                className="curves__btn"
                disabled={!valid}
                aria-pressed={setup.bots === b}
                onClick={() => applySetup({ ...setup, bots: b })}
              >
                {b}
              </button>
            );
          })}
        </div>

        <span className="curves__sep" aria-hidden="true" />

        <div className="curves__group" role="group" aria-label="Bot skill">
          <span className="curves__lbl">Skill</span>
          {BOT_STRENGTHS.map((st) => (
            <button
              key={st.id}
              type="button"
              className="curves__btn"
              disabled={setup.bots === 0}
              aria-pressed={setup.strength === st.id}
              onClick={() => applySetup({ ...setup, strength: st.id })}
            >
              {st.label}
            </button>
          ))}
        </div>

        <span className="curves__sep" aria-hidden="true" />

        <button
          type="button"
          className="curves__btn"
          aria-pressed={setup.pickups}
          onClick={() => applySetup({ ...setup, pickups: !setup.pickups })}
        >
          Pick-ups: {setup.pickups ? 'On' : 'Off'}
        </button>

        <span className="curves__spacer" />

        <button
          type="button"
          className="curves__btn curves__btn--accent"
          onClick={restartNow}
          title={touchMode ? 'Start a new match' : 'Start a new match (R)'}
        >
          {touchMode ? 'New match' : 'New match (R)'}
        </button>

        <button
          type="button"
          className="curves__btn curves__btn--icon"
          aria-pressed={isFullscreen}
          aria-label={isFullscreen ? 'Exit full screen' : 'Full screen'}
          title={isFullscreen ? 'Exit full screen' : 'Full screen'}
          onClick={(e) => {
            const host =
              (e.currentTarget.closest('.win, .mwin') as HTMLElement | null) ?? rootRef.current;
            fsHostRef.current = host;
            if (host) toggleGameFullscreen(host);
            canvasRef.current?.focus({ preventScroll: true });
          }}
        >
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
            {isFullscreen ? (
              <path
                d="M5 1v4H1M9 1v4h4M5 13V9H1M9 13V9h4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="square"
              />
            ) : (
              <path
                d="M1 5V1h4M13 5V1H9M1 9v4h4M13 9v4H9"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="square"
              />
            )}
          </svg>
        </button>
      </div>

      {/* Main arena + scoreboard rail */}
      <div className="curves__body">
        <div ref={stageRef} className="curves__stage">
          <canvas
            ref={canvasRef}
            className="curves__canvas"
            tabIndex={0}
            onPointerDown={onCanvasPointerDown}
            onPointerMove={onCanvasPointerMove}
            onPointerUp={onCanvasPointerUp}
            onPointerCancel={onCanvasPointerUp}
            onLostPointerCapture={onCanvasPointerUp}
            onContextMenu={(e) => e.preventDefault()}
            aria-label={
              touchMode
                ? 'Curves court. Hold the left or right side to steer.'
                : 'Curves court. Steer P1 with the Left and Right arrows.'
            }
          />

          {!active && (
            <div className="curves__overlay curves__overlay--passive">
              <strong className="curves__pause-title">PAUSED</strong>
              <span className="curves__pause-sub">{touchMode ? 'Tap the court to resume' : 'Click window to resume'}</span>
            </div>
          )}

          {active && hud.phase === 'round_over' && (
            <div className="curves__round-banner">
              <span
                className="curves__round-title"
                style={roundWinner ? { color: roundWinner.color } : undefined}
              >
                {roundWinner ? `${roundWinner.name} takes Round ${hud.round}` : `Round ${hud.round} Draw`}
              </span>
              <span className="curves__round-hint">
                {touchMode ? 'Tap court for next round' : 'Space for next round'}
              </span>
            </div>
          )}

          {active && hud.phase === 'match_over' && (
            <div className="curves__overlay">
              <div className="curves__card">
                <div className="curves__winner-head">
                  <span className="curves__winner-kicker">MATCH COMPLETE</span>
                  <strong
                    className="curves__winner-name"
                    style={matchWinner ? { color: matchWinner.color } : undefined}
                  >
                    {matchWinner ? `${matchWinner.name} Wins` : 'Draw'}
                  </strong>
                </div>

                <div className="curves__ranks">
                  {rankedPlayers.map((p, idx) => (
                    <div key={p.id} className="curves__rank-row">
                      <span className="curves__rank-pos">#{idx + 1}</span>
                      <span className="curves__dot" style={{ background: p.color }} />
                      <span className="curves__rank-name">{p.name}</span>
                      <span className="curves__rank-score">{p.score}</span>
                    </div>
                  ))}
                </div>

                <div className="curves__best-line">
                  <span>Human Wins: <b>{records.humanWins}</b></span>
                  <span>Best Score: <b>{records.bestScore}</b></span>
                </div>

                <button type="button" className="curves__play-again" onClick={restartNow}>
                  {touchMode ? 'Play again' : 'Play again (Space)'}
                </button>
              </div>
            </div>
          )}
        </div>

        <aside className="curves__rail" aria-label="Scoreboard">
          <div className="curves__rail-head">
            <span className="curves__goal">First to {hud.targetScore}</span>
            <span className="curves__round">Rd {hud.round}</span>
          </div>

          <div className="curves__roster">
            {hud.players.map((p) => {
              const isRoundWinner = hud.phase === 'round_over' && hud.roundWinnerId === p.id;
              return (
                <div
                  key={p.id}
                  className={`curves__row${p.alive ? '' : ' curves__row--dead'}${isRoundWinner ? ' curves__row--winner' : ''}`}
                >
                  <span className="curves__dot" style={{ background: p.color }} />
                  <div className="curves__pinfo">
                    <div className="curves__pname-line">
                      <span className="curves__pname">{p.name}</span>
                      {!(touchMode && p.kind === 'human') && (
                        <span className="curves__kbadge">{p.keyBadge}</span>
                      )}
                    </div>
                    {p.fxMask !== 0 && (
                      <div className="curves__fx">
                        {(p.fxMask & 1) !== 0 && <span className="curves__pill curves__pill--thin">THIN</span>}
                        {(p.fxMask & 2) !== 0 && <span className="curves__pill curves__pill--thick">THICK</span>}
                        {(p.fxMask & 4) !== 0 && <span className="curves__pill curves__pill--fast">FAST</span>}
                        {(p.fxMask & 8) !== 0 && <span className="curves__pill curves__pill--slow">SLOW</span>}
                        {(p.fxMask & 16) !== 0 && <span className="curves__pill curves__pill--through">WALL</span>}
                      </div>
                    )}
                  </div>
                  <span className="curves__pscore">{p.score}</span>
                </div>
              );
            })}
          </div>

          <div className="curves__legend">
            <div><strong>Controls</strong></div>
            {Array.from({ length: setup.humans }, (_, i) => (
              <div key={i}>
                P{i + 1}: <strong>{KEY_LABELS[i]}</strong>
              </div>
            ))}
            <div>Space: Next / Play Again</div>
            <div>R: Restart Match</div>
          </div>
        </aside>
      </div>

      <div className="sr-only" aria-live="polite">
        {hud.live}
      </div>
    </div>
  );
}
