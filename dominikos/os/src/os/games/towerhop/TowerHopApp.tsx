// TOWER HOP — original vertical tower climber UI, pixel art & audio for DominikOS.
// Pure deterministic simulation lives in ./engine; this component renders the tower,
// pixel hero, preallocated particles, audio cues, and keyboard/touch controls.
import {
  useCallback,
  useEffect,
  useRef,
  useState,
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
  newGame,
  restart,
  setInput,
  triggerJump,
  step,
  themeForFloor,
  comboLabelFor,
  TOWER_W,
  VIEW_H,
  WALL_W,
  PLAY_LEFT,
  PLAY_RIGHT,
  PLAY_W,
  FLOOR_GAP,
  FLOOR_H,
  COMBO_WINDOW,
  PLAYER_H,
  MAX_RUN,
  TOWER_THEMES,
  type TowerState,
  type TowerEvent,
  type Floor,
  type TowerTheme,
} from './engine';
import './towerhop.css';

const STORAGE_KEY = 'dmos.v1.towerhop';
const FONT = '"Trebuchet MS", "Segoe UI", Tahoma, "DejaVu Sans", sans-serif';
const PARTICLE_CAP = 48;
const POPUP_CAP = 12;
const DEATH_CARD_DELAY_S = 0.22;
// Longer than the card delay, so a jump pressed during the fall does not skip the score.
const RETRY_DELAY_S = 0.7;
const TOUCH_SWIPE_UP_PX = 24;

// A phone held sideways: the whole height would leave a thin tower, so the camera comes closer.
const CLOSE_MAX_H = 420;       // CSS px of canvas height
const CLOSE_TOWER_PART = 0.52; // tower width as a part of the canvas width
const CLOSE_MIN_VIEW = FLOOR_GAP * 3 + 46; // world units: the floor below the feet and three above
const CLOSE_FEET = 44;         // standing height of the feet above the bottom edge

/** Bottom edge of the closer view. It settles on the floor you stand on, so a jump does not
 *  shake it, follows a high jump or a fall, and never goes below the real bottom (the death line). */
function closeViewY(s: TowerState, units: number, view: { y: number; ground: number; t: number }): number {
  const y = s.player.y;
  const dt = Math.max(0, Math.min(0.1, s.time - view.t));
  if (s.time < view.t || s.phase === 'ready') view.y = y - CLOSE_FEET;
  view.t = s.time;
  if (s.player.onGround) {
    view.ground = y;
    view.y += (y - CLOSE_FEET - view.y) * Math.min(1, 8 * dt);
  }
  view.y = Math.max(view.y, y - (units - PLAYER_H - 24));
  const fallen = Math.min(66, Math.max(0, view.ground - y));
  view.y = Math.min(view.y, y - CLOSE_FEET - fallen);
  return Math.max(s.camY, view.y);
}

interface SavedStats {
  bestScore: number;
  bestFloor: number;
  bestCombo: number;
}

function loadSaved(): SavedStats {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { bestScore: 0, bestFloor: 0, bestCombo: 0 };
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') {
      return { bestScore: 0, bestFloor: 0, bestCombo: 0 };
    }
    const obj = parsed as Record<string, unknown>;
    const bestScore =
      typeof obj.bestScore === 'number' && Number.isFinite(obj.bestScore) && obj.bestScore > 0
        ? Math.floor(obj.bestScore)
        : 0;
    const bestFloor =
      typeof obj.bestFloor === 'number' && Number.isFinite(obj.bestFloor) && obj.bestFloor > 0
        ? Math.floor(obj.bestFloor)
        : 0;
    const bestCombo =
      typeof obj.bestCombo === 'number' && Number.isFinite(obj.bestCombo) && obj.bestCombo > 0
        ? Math.floor(obj.bestCombo)
        : 0;
    return { bestScore, bestFloor, bestCombo };
  } catch {
    return { bestScore: 0, bestFloor: 0, bestCombo: 0 };
  }
}

function saveStats(stats: SavedStats): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stats));
  } catch {
    /* stateless fallback */
  }
}

/* -------------------------- preallocated pools --------------------------- */

type ParticleKind = 'dust' | 'spark' | 'star' | 'confetti';

interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  kind: ParticleKind;
}

interface Popup {
  active: boolean;
  text: string;
  x: number;
  y: number;
  vy: number;
  color: string;
  life: number;
  maxLife: number;
}

function createParticlePool(): Particle[] {
  const pool: Particle[] = [];
  for (let i = 0; i < PARTICLE_CAP; i++) {
    pool.push({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      size: 3,
      color: '#ffffff',
      life: 0,
      maxLife: 1,
      kind: 'dust',
    });
  }
  return pool;
}

function createPopupPool(): Popup[] {
  const pool: Popup[] = [];
  for (let i = 0; i < POPUP_CAP; i++) {
    pool.push({
      active: false,
      text: '',
      x: 0,
      y: 0,
      vy: 0,
      color: '#ffffff',
      life: 0,
      maxLife: 1,
    });
  }
  return pool;
}

/* ------------------------- hero 14x18 pixel art -------------------------- */

const HERO_PAL: Record<string, string> = {
  K: '#17131d',
  P: '#f7ead6',
  R: '#d63638',
  r: '#991d24',
  S: '#f3c49d',
  s: '#d49a70',
  E: '#17131d',
  W: '#ffffff',
  C: '#eb7a2d',
  c: '#b84d18',
  T: '#2e62c7',
  t: '#1e4391',
  B: '#73492b',
  b: '#4a2d18',
};

// Every frame is strictly 14 cols x 18 rows, facing right.
const HERO_IDLE: readonly (readonly string[])[] = [
  [
    '    KPPPK     ',
    '   KRRRRRK    ',
    '  KRRRRRRRK   ',
    '  KRRRRRRRK   ',
    '  KrrrrrrrK   ',
    '  KSSSSSSSK   ',
    '  KSSSEWSSK   ',
    '  KSSSEWSSK   ',
    '  KSSSsSSSK   ',
    ' KKCCCCCCKK   ',
    'KCCKTTTTTTKK  ',
    'KcKKTTTTTtKSK ',
    'KK KTTTTTtKK  ',
    '   KTTTKKtK   ',
    '   KBBK KBBK  ',
    '   KBBK KBBK  ',
    '   KbbK KbbK  ',
    '   KKKK KKKK  ',
  ],
  [
    '              ',
    '    KPPPK     ',
    '   KRRRRRK    ',
    '  KRRRRRRRK   ',
    '  KRRRRRRRK   ',
    '  KrrrrrrrK   ',
    '  KSSSSSSSK   ',
    '  KSSSEWSSK   ',
    '  KSSSEWSSK   ',
    ' KKCCCCCCCcK  ',
    'KCCKTTTTTTKK  ',
    'KK KTTTTTtKSK ',
    '   KTTTTTtKK  ',
    '   KTTTKKtK   ',
    '   KBBK KBBK  ',
    '   KBBK KBBK  ',
    '   KbbK KbbK  ',
    '   KKKK KKKK  ',
  ],
];

const HERO_RUN: readonly (readonly string[])[] = [
  [
    '    KPPPK     ',
    '   KRRRRRK    ',
    '  KRRRRRRRK   ',
    '  KRRRRRRRK   ',
    '  KrrrrrrrK   ',
    '  KSSSSSSSK   ',
    '  KSSSEWSSK   ',
    '  KSSSEWSSK   ',
    '  KSSSsSSSK   ',
    'KCCKCCCCCCK   ',
    'KcKKTTTTTTKK  ',
    'KK KTTTTTtKSK ',
    '  KSKTTTTtKK  ',
    '  KK KTTtKK   ',
    ' KBBK   KBBK  ',
    ' KbbK   KBBK  ',
    ' KKKK   KbbK  ',
    '        KKKK  ',
  ],
  [
    '              ',
    '    KPPPK     ',
    '   KRRRRRK    ',
    '  KRRRRRRRK   ',
    '  KrrrrrrrK   ',
    '  KSSSSSSSK   ',
    '  KSSSEWSSK   ',
    '  KSSSEWSSK   ',
    '  KSSSsSSSK   ',
    ' KKCCCCCCCK   ',
    'KCCKTTTTTTK   ',
    'KK KTTTTTtK   ',
    '   KTTTtKK    ',
    '   KTTTtK     ',
    '   KBBKBBK    ',
    '   KBBKBBK    ',
    '   KbbKbbK    ',
    '   KKKKKKK    ',
  ],
  [
    '    KPPPK     ',
    '   KRRRRRK    ',
    '  KRRRRRRRK   ',
    '  KRRRRRRRK   ',
    '  KrrrrrrrK   ',
    '  KSSSSSSSK   ',
    '  KSSSEWSSK   ',
    '  KSSSEWSSK   ',
    '  KSSSsSSSK   ',
    'KKCCCCCCCCK   ',
    'KCKTTTTTTTKK  ',
    'KK KTTTTKtKSK ',
    '   KTTTTtKK   ',
    '   KKTTtKK    ',
    '  KBBK  KBBK  ',
    '  KBBK  KbbK  ',
    '  KbbK  KKKK  ',
    '  KKKK        ',
  ],
  [
    '              ',
    '    KPPPK     ',
    '   KRRRRRK    ',
    '  KRRRRRRRK   ',
    '  KrrrrrrrK   ',
    '  KSSSSSSSK   ',
    '  KSSSEWSSK   ',
    '  KSSSEWSSK   ',
    '  KSSSsSSSK   ',
    'KCCKCCCCCCK   ',
    'KK KTTTTTTK   ',
    '   KTTKSKTK   ',
    '   KTTTtKK    ',
    '   KTTTtK     ',
    '   KBBKBBK    ',
    '   KbbKBBK    ',
    '   KKKKbbK    ',
    '      KKKK    ',
  ],
];

const HERO_JUMP: readonly string[] = [
  '    KPPPK KSK ',
  '   KRRRRRKKtK ',
  '  KRRRRRRRKtK ',
  '  KRRRRRRRKtK ',
  '  KrrrrrrrKK  ',
  '  KSSSSSSSK   ',
  '  KSSSEWSSK   ',
  '  KSSSEWSSK   ',
  '  KSSSsSSSK   ',
  ' KKCCCCCCKK   ',
  'KCCKTTTTTTK   ',
  'KcKKTTTTTtK   ',
  'KK KTTTtKK    ',
  '   KTTKKBBK   ',
  '   KBBKKbbK   ',
  '   KBBKKKKK   ',
  '   KbbK       ',
  '   KKKK       ',
];

const HERO_FALL: readonly string[] = [
  'KCK KPPPK     ',
  'KcKKRRRRRK    ',
  'KKKRRRRRRRK   ',
  '  KRRRRRRRK   ',
  '  KrrrrrrrK   ',
  'KKKSSSSSSSKKK ',
  'KSKSSSEWSSKSK ',
  'KtKSSSEWSSKtK ',
  'KKKSSSsSSSKKK ',
  '  KCCCCCCCK   ',
  '  KTTTTTTTK   ',
  '  KTTTTTTTtK  ',
  '   KTTTtKK    ',
  '   KBBKKBBK   ',
  '   KBBKKBBK   ',
  '   KbbKKbbK   ',
  '   KKKKKKKK   ',
  '              ',
];

const HERO_SPIN: readonly (readonly string[])[] = [
  [
    '              ',
    '              ',
    '              ',
    '   KKKKKK     ',
    '  KRRRRRRK    ',
    ' KRRRRRRRRK   ',
    ' KrrSSSSSSK   ',
    ' KrrSSSEWSK   ',
    ' KCCCCCCCCK   ',
    ' KTTTTTTTTK   ',
    ' KTtKBBKTTK   ',
    '  KKKbbKKK    ',
    '   KKKKKK     ',
    '              ',
    '              ',
    '              ',
    '              ',
    '              ',
  ],
  [
    '              ',
    '              ',
    '              ',
    '    KKKKK     ',
    '  KKTTCCrRK   ',
    ' KTTTCCSSRRK  ',
    ' KBBTCSSSRRK  ',
    ' KbbTCSSERrK  ',
    ' KBBTCSWRrK   ',
    ' KTTTCCSSRRK  ',
    '  KKTTCCrRK   ',
    '    KKKKK     ',
    '              ',
    '              ',
    '              ',
    '              ',
    '              ',
    '              ',
  ],
  [
    '              ',
    '              ',
    '              ',
    '   KKKKKK     ',
    '  KKKbbKKK    ',
    ' KTtKBBKTTK   ',
    ' KTTTTTTTTK   ',
    ' KCCCCCCCCK   ',
    ' KrrSSSEWSK   ',
    ' KrrSSSSSSK   ',
    ' KRRRRRRRRK   ',
    '  KRRRRRRK    ',
    '   KKKKKK     ',
    '              ',
    '              ',
    '              ',
    '              ',
    '              ',
  ],
  [
    '              ',
    '              ',
    '              ',
    '    KKKKK     ',
    '   KRrCCTTKK  ',
    '  KRRSSCCCTTK ',
    '  KRRSSCTBBK  ',
    '  KRrESSCTbbK ',
    '  KRrWSSCTBBK ',
    '  KRRSSCCCTTK ',
    '   KRrCCTTKK  ',
    '    KKKKK     ',
    '              ',
    '              ',
    '              ',
    '              ',
    '              ',
    '              ',
  ],
];

const PIXEL_DIGITS: Record<string, readonly string[]> = {
  '0': ['111', '101', '101', '101', '111'],
  '1': ['010', '110', '010', '010', '111'],
  '2': ['111', '001', '111', '100', '111'],
  '3': ['111', '001', '111', '001', '111'],
  '4': ['101', '101', '111', '001', '001'],
  '5': ['111', '100', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'],
  '7': ['111', '001', '010', '010', '010'],
  '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '111'],
};

const CONFETTI_COLORS = ['#ffd369', '#e86a2c', '#74c7ec', '#f38ba8', '#a6e3a1', '#ffffff'];

/* ------------------------------- SVG icons ------------------------------- */

function RestartSvg() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M13.2 8A5.2 5.2 0 1 1 11.7 4.3M13.2 2.4v2.7h-2.7"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function FullscreenSvg() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/* ----------------------------- draw helpers ------------------------------ */

function drawSpriteGrid(
  ctx: CanvasRenderingContext2D,
  grid: readonly string[],
  ox: number,
  oy: number,
  px: number,
): void {
  for (let r = 0; r < grid.length; r++) {
    const row = grid[r];
    for (let c = 0; c < row.length; c++) {
      const col = HERO_PAL[row[c]];
      if (!col) continue;
      ctx.fillStyle = col;
      ctx.fillRect(ox + c * px, oy + r * px, px + 0.35, px + 0.35);
    }
  }
}

function drawPixelDigits(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  topY: number,
  ps: number,
  fg: string,
  shadow: string,
): void {
  const dw = 3 * ps;
  const total = text.length * dw + Math.max(0, text.length - 1) * ps;
  let x = Math.round(cx - total * 0.5);
  for (let i = 0; i < text.length; i++) {
    const g = PIXEL_DIGITS[text[i]];
    if (g) {
      ctx.fillStyle = shadow;
      for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 3; c++) {
          if (g[r][c] === '1') {
            ctx.fillRect(x + c * ps + 1, topY + r * ps + 1, ps, ps);
          }
        }
      }
      ctx.fillStyle = fg;
      for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 3; c++) {
          if (g[r][c] === '1') {
            ctx.fillRect(x + c * ps, topY + r * ps, ps, ps);
          }
        }
      }
    }
    x += dw + ps;
  }
}

function drawGear(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  teeth: number,
  angle: number,
  color: string,
  holeColor: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.fillStyle = color;
  ctx.fillRect(-innerR, -innerR, innerR * 2, innerR * 2);
  ctx.beginPath();
  ctx.arc(0, 0, innerR, 0, Math.PI * 2);
  ctx.fill();

  const toothW = Math.max(4, Math.round((outerR * 1.4) / teeth));
  for (let i = 0; i < teeth; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI * 2) / teeth);
    ctx.fillRect(-toothW * 0.5, -outerR, toothW, outerR - innerR + 3);
    ctx.restore();
  }
  ctx.fillStyle = holeColor;
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(3, innerR * 0.36), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawBackdropBand(
  ctx: CanvasRenderingContext2D,
  theme: TowerTheme,
  topY: number,
  bandH: number,
  bandIndex: number,
  time: number,
  reducedMotion: boolean,
): void {
  // Stepped solid masonry base (zero gradients)
  ctx.fillStyle = bandIndex % 2 === 0 ? theme.bgTop : theme.bgBottom;
  ctx.fillRect(PLAY_LEFT, topY, PLAY_W, bandH + 1);

  // Recessed horizontal mortar courses
  ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
  const rowH = 24;
  for (let y = topY; y < topY + bandH; y += rowH) {
    ctx.fillRect(PLAY_LEFT, y, PLAY_W, 2);
    const stagger = ((Math.floor(y / rowH) + bandIndex) % 2) * 34;
    for (let x = PLAY_LEFT + 28 + stagger; x < PLAY_RIGHT - 12; x += 68) {
      ctx.fillRect(x, y + 2, 2, rowH - 2);
    }
  }

  // Theme-specific architectural backdrop motifs
  const midX1 = PLAY_LEFT + 92;
  const midX2 = PLAY_RIGHT - 92;
  const midY = topY + Math.floor(bandH * 0.5);

  if (theme.index === 0) {
    // Sandstone Keep: arched arrow-slits + warm flickering torches + moss tufts
    for (let i = 0; i < 2; i++) {
      const wx = i === 0 ? midX1 : midX2;
      ctx.fillStyle = '#18110d';
      ctx.fillRect(wx - 7, midY - 22, 14, 42);
      ctx.fillRect(wx - 5, midY - 26, 10, 4);
      ctx.fillStyle = '#573d2b';
      ctx.fillRect(wx - 9, midY + 20, 18, 4);

      // Torch sconce beside window
      const tx = i === 0 ? wx + 28 : wx - 28;
      ctx.fillStyle = '#3c2a1e';
      ctx.fillRect(tx - 2, midY - 2, 4, 14);
      const flick = reducedMotion ? 0 : Math.floor((time * 8 + bandIndex + i) % 3);
      ctx.fillStyle = '#b54c19';
      ctx.fillRect(tx - 4, midY - 10, 8, 8);
      ctx.fillStyle = flick === 1 ? '#ffd666' : '#f29932';
      ctx.fillRect(tx - 2, midY - 14 - (flick === 2 ? 2 : 0), 4, 8);
    }
    // Creeping moss pixel tufts along wall seams
    ctx.fillStyle = '#4f7a38';
    ctx.fillRect(PLAY_LEFT + 2, topY + 18, 8, 4);
    ctx.fillRect(PLAY_LEFT + 2, topY + 22, 4, 6);
    ctx.fillRect(PLAY_RIGHT - 10, topY + 72, 8, 4);
    ctx.fillRect(PLAY_RIGHT - 6, topY + 76, 4, 5);
  } else if (theme.index === 1) {
    // Slate Clocktower: rotating brass gear silhouettes + lancet slits
    const spin = reducedMotion ? 0.35 : time * 0.55 * (bandIndex % 2 === 0 ? 1 : -1);
    drawGear(ctx, midX1 + 12, midY - 4, 26, 18, 8, spin, '#2f3848', theme.bgBottom);
    drawGear(ctx, midX1 + 42, midY + 18, 16, 11, 6, -spin * 1.35 + 0.4, '#3d4758', theme.bgBottom);
    drawGear(ctx, midX2 - 14, midY + 2, 22, 15, 8, -spin * 0.9, '#2f3848', theme.bgBottom);

    // Tall clock-lancet slit
    ctx.fillStyle = '#11161f';
    ctx.fillRect(TOWER_W * 0.5 - 6, midY - 26, 12, 48);
    ctx.fillRect(TOWER_W * 0.5 - 4, midY - 30, 8, 4);
  } else if (theme.index === 2) {
    // Frost Bastion: frosted pointed archways + hanging icicle spires
    for (let i = 0; i < 2; i++) {
      const wx = i === 0 ? midX1 : midX2;
      ctx.fillStyle = '#0c1824';
      ctx.fillRect(wx - 9, midY - 22, 18, 42);
      ctx.fillRect(wx - 6, midY - 26, 12, 4);
      ctx.fillRect(wx - 3, midY - 29, 6, 3);
      ctx.fillStyle = '#8ccbe3';
      ctx.fillRect(wx - 11, midY + 20, 22, 4);
      // Hanging pixel icicles in arch lintel
      ctx.fillStyle = '#cbe9f5';
      ctx.fillRect(wx - 7, midY - 22, 2, 7);
      ctx.fillRect(wx - 1, midY - 26, 2, 10);
      ctx.fillRect(wx + 5, midY - 22, 2, 6);
    }
  } else if (theme.index === 3) {
    // Copper Foundry: furnace ember grates + copper pipe conduits
    ctx.fillStyle = '#472820';
    ctx.fillRect(PLAY_LEFT + 14, topY, 6, bandH);
    ctx.fillRect(PLAY_RIGHT - 20, topY, 6, bandH);
    ctx.fillStyle = '#7a422c';
    ctx.fillRect(PLAY_LEFT + 12, midY - 4, 10, 6);
    ctx.fillRect(PLAY_RIGHT - 22, midY - 4, 10, 6);

    const glow = reducedMotion ? 0 : Math.floor((time * 6 + bandIndex) % 2);
    for (let i = 0; i < 2; i++) {
      const gx = i === 0 ? midX1 : midX2;
      ctx.fillStyle = '#140b09';
      ctx.fillRect(gx - 14, midY - 12, 28, 24);
      ctx.fillStyle = glow === i ? '#f0863a' : '#c95624';
      ctx.fillRect(gx - 11, midY - 8, 22, 16);
      // Iron grate bars
      ctx.fillStyle = '#291714';
      ctx.fillRect(gx - 5, midY - 10, 3, 20);
      ctx.fillRect(gx + 2, midY - 10, 3, 20);
    }
  } else {
    // Starlight Spire: midnight arch windows with pixel stars + gilt trim
    for (let i = 0; i < 2; i++) {
      const wx = i === 0 ? midX1 : midX2;
      ctx.fillStyle = '#070917';
      ctx.fillRect(wx - 11, midY - 24, 22, 46);
      ctx.fillRect(wx - 8, midY - 29, 16, 5);
      ctx.fillRect(wx - 4, midY - 33, 8, 4);
      ctx.fillStyle = '#9ca7d9';
      ctx.fillRect(wx - 13, midY + 22, 26, 3);

      const twinkle = reducedMotion ? 0 : Math.floor((time * 4 + bandIndex + i) % 3);
      ctx.fillStyle = twinkle === 0 ? '#f7e599' : '#ffffff';
      ctx.fillRect(wx - 5, midY - 16, 2, 2);
      ctx.fillRect(wx + 4, midY - 6, 2, 2);
      ctx.fillStyle = twinkle === 1 ? '#ffffff' : '#b7c2f0';
      ctx.fillRect(wx - 2, midY + 6, 2, 2);
      ctx.fillRect(wx + 3, midY - 20, 2, 2);
    }
  }
}

function drawTowerWalls(
  ctx: CanvasRenderingContext2D,
  camY: number,
  extra: number,
): void {
  const blockH = 28;
  const worldBottom = camY;
  const worldTop = camY + VIEW_H + extra;
  const firstRow = Math.floor(worldBottom / blockH) - 1;
  const lastRow = Math.ceil(worldTop / blockH) + 1;

  for (let row = firstRow; row <= lastRow; row++) {
    const wyTop = (row + 1) * blockH;
    const sy = Math.round(VIEW_H - (wyTop - camY));
    const approxFloor = Math.max(0, Math.floor((row * blockH) / FLOOR_GAP));
    const theme = TOWER_THEMES[themeForFloor(approxFloor)];

    // Base stone fill for left & right walls
    ctx.fillStyle = theme.wallColor;
    ctx.fillRect(0, sy, WALL_W, blockH + 1);
    ctx.fillRect(PLAY_RIGHT, sy, WALL_W, blockH + 1);

    // Outer shadow & inner stone bevel
    ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
    ctx.fillRect(0, sy, 4, blockH + 1);
    ctx.fillRect(TOWER_W - 4, sy, 4, blockH + 1);

    ctx.fillStyle = theme.wallTrim;
    ctx.fillRect(WALL_W - 5, sy, 5, blockH + 1);
    ctx.fillRect(PLAY_RIGHT, sy, 5, blockH + 1);

    // Inner dark edge outline
    ctx.fillStyle = '#120f12';
    ctx.fillRect(WALL_W - 2, sy, 2, blockH + 1);
    ctx.fillRect(PLAY_RIGHT, sy, 2, blockH + 1);

    // Horizontal & staggered vertical mortar seams
    ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
    ctx.fillRect(0, sy + blockH - 2, WALL_W - 2, 2);
    ctx.fillRect(PLAY_RIGHT + 2, sy + blockH - 2, WALL_W - 2, 2);

    const seamX = row % 2 === 0 ? 18 : 11;
    ctx.fillRect(seamX, sy, 2, blockH);
    ctx.fillRect(PLAY_RIGHT + (WALL_W - seamX), sy, 2, blockH);

    // Theme-specific wall detail
    if (theme.index === 0 && (row & 3) === 1) {
      ctx.fillStyle = '#4e7c36';
      ctx.fillRect(WALL_W - 9, sy + 2, 4, 4);
      ctx.fillRect(PLAY_RIGHT + 5, sy + 14, 4, 4);
    } else if (theme.index === 1 || theme.index === 3) {
      ctx.fillStyle = theme.index === 3 ? '#f5b967' : '#9bb0c4';
      ctx.fillRect(7, sy + 6, 2, 2);
      ctx.fillRect(WALL_W - 10, sy + 18, 2, 2);
      ctx.fillRect(PLAY_RIGHT + 8, sy + 6, 2, 2);
      ctx.fillRect(TOWER_W - 9, sy + 18, 2, 2);
    } else if (theme.index === 2 && (row & 1) === 0) {
      ctx.fillStyle = '#cbe9f5';
      ctx.fillRect(WALL_W - 8, sy + 2, 3, 5);
      ctx.fillRect(PLAY_RIGHT + 5, sy + 2, 3, 5);
    } else if (theme.index === 4 && (row & 3) === 2) {
      ctx.fillStyle = '#f2df91';
      ctx.fillRect(WALL_W - 8, sy + 11, 2, 4);
      ctx.fillRect(PLAY_RIGHT + 6, sy + 11, 2, 4);
    }
  }
}

function drawFloorPlatform(
  ctx: CanvasRenderingContext2D,
  f: Floor,
  camY: number,
  extra: number,
): void {
  const sy = Math.round(VIEW_H - (f.y - camY));
  if (sy < -40 - extra || sy > VIEW_H + 40) return;

  const theme = TOWER_THEMES[f.themeIndex];
  const x = Math.round(f.x);
  const w = Math.round(f.w);

  if (f.isMilestone) {
    // Full-width grand milestone bridge + carved center plaque
    ctx.fillStyle = theme.floorBody;
    ctx.fillRect(x, sy, w, FLOOR_H + 4);
    ctx.fillStyle = theme.milestoneTop;
    ctx.fillRect(x, sy, w, 5);
    ctx.fillStyle = '#17131d';
    ctx.fillRect(x, sy + FLOOR_H + 3, w, 2);

    // Corbels at wall junctions
    ctx.fillStyle = theme.wallTrim;
    ctx.fillRect(x, sy + 5, 16, FLOOR_H + 4);
    ctx.fillRect(x + w - 16, sy + 5, 16, FLOOR_H + 4);

    // Carved center plaque
    const label = `FLOOR ${f.index}`;
    const plaqueW = Math.max(94, label.length * 9 + 20);
    const plaqueX = Math.round(TOWER_W * 0.5 - plaqueW * 0.5);
    const plaqueY = sy - 7;
    ctx.fillStyle = '#17131d';
    ctx.fillRect(plaqueX - 2, plaqueY - 2, plaqueW + 4, 22);
    ctx.fillStyle = theme.wallColor;
    ctx.fillRect(plaqueX, plaqueY, plaqueW, 18);
    ctx.fillStyle = theme.milestoneTop;
    ctx.fillRect(plaqueX, plaqueY, plaqueW, 2);
    ctx.fillRect(plaqueX, plaqueY + 16, plaqueW, 2);

    ctx.font = `bold 12px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#14100f';
    ctx.fillText(label, TOWER_W * 0.5 + 1, plaqueY + 10);
    ctx.fillStyle = '#fff5dc';
    ctx.fillText(label, TOWER_W * 0.5, plaqueY + 9);
    return;
  }

  // Regular ledge per architectural theme
  ctx.fillStyle = theme.floorBody;
  ctx.fillRect(x, sy + 4, w, FLOOR_H - 4);
  ctx.fillStyle = theme.floorTop;
  ctx.fillRect(x, sy, w, 5);
  ctx.fillStyle = '#17131d';
  ctx.fillRect(x, sy, w, 1);
  ctx.fillRect(x, sy + FLOOR_H - 1, w, 2);
  ctx.fillRect(x, sy, 2, FLOOR_H);
  ctx.fillRect(x + w - 2, sy, 2, FLOOR_H);

  if (theme.index === 0) {
    // Timber plank seams + iron end brackets + occasional moss tuft
    ctx.fillStyle = '#5c3c21';
    for (let px = x + 28; px < x + w - 12; px += 28) {
      ctx.fillRect(px, sy + 1, 2, 4);
    }
    ctx.fillStyle = '#2d313b';
    ctx.fillRect(x + 4, sy + 5, 6, FLOOR_H - 4);
    ctx.fillRect(x + w - 10, sy + 5, 6, FLOOR_H - 4);
    if ((f.index & 1) === 1) {
      ctx.fillStyle = '#55873a';
      ctx.fillRect(x + 12, sy + 1, 8, 3);
      ctx.fillRect(x + 14, sy + 4, 4, 3);
    }
  } else if (theme.index === 1) {
    // Slate Clocktower: riveted iron girder
    ctx.fillStyle = '#2b3442';
    ctx.fillRect(x + 4, sy + 5, w - 8, 2);
    ctx.fillStyle = '#d6c182';
    for (let rx = x + 8; rx < x + w - 6; rx += 18) {
      ctx.fillRect(rx, sy + 8, 2, 2);
    }
  } else if (theme.index === 2) {
    // Frost Bastion: snow lip + hanging pixel icicles
    ctx.fillStyle = '#f2f9fc';
    ctx.fillRect(x + 2, sy + 1, w - 4, 4);
    ctx.fillRect(x + 8, sy + 5, 8, 2);
    ctx.fillRect(x + w - 22, sy + 5, 10, 2);
    ctx.fillStyle = '#9cd9ee';
    const icicleStep = 24;
    for (let ix = x + 10 + (f.index % 3) * 4; ix < x + w - 10; ix += icicleStep) {
      const len = 5 + ((ix + f.index) % 5);
      ctx.fillRect(ix, sy + FLOOR_H, 3, len);
      ctx.fillStyle = '#e4f6fc';
      ctx.fillRect(ix + 1, sy + FLOOR_H, 1, Math.max(2, len - 2));
      ctx.fillStyle = '#9cd9ee';
    }
  } else if (theme.index === 3) {
    // Copper Foundry: bronze grate slots + warm ember underside
    ctx.fillStyle = '#2b1612';
    for (let gx = x + 10; gx < x + w - 12; gx += 14) {
      ctx.fillRect(gx, sy + 6, 6, 5);
    }
    ctx.fillStyle = '#f5b967';
    ctx.fillRect(x + 4, sy + 2, 3, 2);
    ctx.fillRect(x + w - 7, sy + 2, 3, 2);
  } else {
    // Starlight Spire: gilt top trim + indigo marble blocks
    ctx.fillStyle = theme.milestoneTop;
    ctx.fillRect(x + 2, sy + 1, w - 4, 2);
    ctx.fillStyle = '#2c3159';
    for (let mx = x + 20; mx < x + w - 12; mx += 22) {
      ctx.fillRect(mx, sy + 6, 2, FLOOR_H - 7);
    }
  }

  // Every 10th floor carries a crisp carved floor number in its ledge face
  if (f.index > 0 && f.index % 10 === 0) {
    const numStr = String(f.index);
    const badgeW = numStr.length * 8 + 10;
    const badgeX = Math.round(x + w * 0.5 - badgeW * 0.5);
    ctx.fillStyle = '#17131d';
    ctx.fillRect(badgeX, sy + 2, badgeW, 11);
    ctx.fillStyle = theme.wallColor;
    ctx.fillRect(badgeX + 1, sy + 3, badgeW - 2, 9);
    drawPixelDigits(ctx, numStr, x + w * 0.5, sy + 4, 1.5, '#fff5dc', '#17131d');
  }
}

/* ------------------------------- component ------------------------------- */

interface HudSnapshot {
  phase: TowerState['phase'];
  showCard: boolean;
  floor: number;
  score: number;
  bestScore: number;
  bestFloor: number;
  bestCombo: number;
  runBestCombo: number;
  newBest: boolean;
  themeName: string;
  scrollActive: boolean;
  speedTier: number;
  hurryPulse: boolean;
  autoJump: boolean;
  showTouchGuide: boolean;
  live: string;
}

interface TouchTrack {
  id: number;
  move: -1 | 1;
  /** Where the next upward swipe is measured from. */
  startY: number;
  /** Highest point since the last swipe. */
  peakY: number;
  swipedUp: boolean;
}

export default function TowerHopApp({ windowId, focused }: AppProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const savedRef = useRef<SavedStats>(loadSaved());
  const gameRef = useRef<TowerState>();
  if (!gameRef.current) {
    gameRef.current = newGame(undefined, savedRef.current.bestScore);
  }

  const eventsRef = useRef<TowerEvent[]>([]);
  const particlesRef = useRef<Particle[]>(createParticlePool());
  const popupsRef = useRef<Popup[]>(createPopupPool());

  const fxRef = useRef({
    squashX: 1,
    squashY: 1,
    shake: 0,
    spinTrailTimer: 0,
    hurryPulseTimer: 0,
    runBestCombo: 0,
    prevBestScore: savedRef.current.bestScore,
    cardShown: false,
  });

  const keysRef = useRef({ left: false, right: false, jump: false });
  // Every finger on the tower, oldest first. The newest one steers.
  const touchesRef = useRef<TouchTrack[]>([]);
  const autoJumpOverrideRef = useRef<boolean | null>(null);
  const visible = useProgramVisible();
  const minimized = useOSStore((st) => st.windows[windowId]?.state === 'minimized');
  const { prefs, input } = useSystem();
  const touch = input === 'touch';
  const isTouchRef = useRef(touch);
  isTouchRef.current = touch;
  const active = focused && visible && !minimized;
  const activeRef = useRef(active);
  activeRef.current = active;

  const [hud, setHud] = useState<HudSnapshot>(() => ({
    phase: 'ready',
    showCard: false,
    floor: 0,
    score: 0,
    bestScore: savedRef.current.bestScore,
    bestFloor: savedRef.current.bestFloor,
    bestCombo: savedRef.current.bestCombo,
    runBestCombo: 0,
    newBest: false,
    themeName: TOWER_THEMES[0].name,
    scrollActive: false,
    speedTier: 0,
    hurryPulse: false,
    autoJump: touch,
    showTouchGuide: touch,
    live: touch
      ? 'Tower Hop ready. Hold a side to run, swipe up to jump.'
      : 'Tower Hop ready. Arrows run, Space jumps.',
  }));

  // Auto-jump starts on for fingers, unless the player has chosen.
  useEffect(() => {
    setInput(gameRef.current!, { autoJump: autoJumpOverrideRef.current ?? touch });
  }, [touch]);

  /* ------------------------- pool emitters (zero alloc) ------------------ */

  const spawnParticle = useCallback(
    (
      x: number,
      y: number,
      vx: number,
      vy: number,
      size: number,
      color: string,
      maxLife: number,
      kind: ParticleKind,
    ) => {
      const pool = particlesRef.current;
      let slot = pool[0];
      let lowestLife = Infinity;
      for (let i = 0; i < pool.length; i++) {
        if (!pool[i].active) {
          slot = pool[i];
          break;
        }
        if (pool[i].life < lowestLife) {
          lowestLife = pool[i].life;
          slot = pool[i];
        }
      }
      slot.active = true;
      slot.x = x;
      slot.y = y;
      slot.vx = vx;
      slot.vy = vy;
      slot.size = size;
      slot.color = color;
      slot.life = maxLife;
      slot.maxLife = maxLife;
      slot.kind = kind;
    },
    [],
  );

  const spawnPopup = useCallback(
    (text: string, x: number, y: number, color: string, maxLife = 0.95) => {
      const pool = popupsRef.current;
      let slot = pool[0];
      let lowestLife = Infinity;
      for (let i = 0; i < pool.length; i++) {
        if (!pool[i].active) {
          slot = pool[i];
          break;
        }
        if (pool[i].life < lowestLife) {
          lowestLife = pool[i].life;
          slot = pool[i];
        }
      }
      slot.active = true;
      slot.text = text;
      slot.x = Math.max(PLAY_LEFT + 62, Math.min(PLAY_RIGHT - 62, x));
      slot.y = y;
      slot.vy = 48;
      slot.color = color;
      slot.life = maxLife;
      slot.maxLife = maxLife;
    },
    [],
  );

  const persistIfBetter = useCallback((s: TowerState) => {
    const saved = savedRef.current;
    const fx = fxRef.current;
    let changed = false;
    if (s.score > saved.bestScore) {
      saved.bestScore = s.score;
      changed = true;
    }
    if (s.maxFloor > saved.bestFloor) {
      saved.bestFloor = s.maxFloor;
      changed = true;
    }
    if (fx.runBestCombo > saved.bestCombo) {
      saved.bestCombo = fx.runBestCombo;
      changed = true;
    }
    if (changed) saveStats(saved);
  }, []);

  /* ---------------------------- audio cues ------------------------------- */

  const playSfx = useCallback(
    (ev: TowerEvent, s: TowerState) => {
      if (prefs.muted) return;
      switch (ev.type) {
        case 'jump': {
          const fromF = ev.spinning ? 340 : 250;
          const toF = ev.spinning ? 780 : 540;
          sweep(0, fromF, toF, 0.11, 0.08, 'triangle');
          if (ev.spinning) {
            tone(0.03, 980, 0.08, 0.04, 'sine');
          }
          break;
        }
        case 'wallbounce':
          sweep(0, 190, 520, 0.13, 0.085, 'square');
          tone(0, 140, 0.07, 0.06, 'triangle');
          break;
        case 'land':
          noise(0, 0.055, 0.055, 420, 'lowpass', 1.1);
          if (ev.delta >= 2) {
            const pitch = Math.min(1320, 440 * Math.pow(1.09, Math.min(14, s.comboChain)));
            tone(0, pitch, 0.1, 0.055, 'triangle');
          }
          break;
        case 'combo':
          tone(0, 523.25, 0.14, 0.07, 'triangle');
          tone(0.055, 659.25, 0.16, 0.07, 'triangle');
          tone(0.11, 783.99, 0.24, 0.08, 'sine');
          break;
        case 'speedup':
          tone(0, 620, 0.1, 0.07, 'sawtooth');
          tone(0.11, 880, 0.16, 0.07, 'sawtooth');
          break;
        case 'theme':
          tone(0, 392.0, 0.15, 0.07, 'triangle');
          tone(0.085, 493.88, 0.15, 0.07, 'triangle');
          tone(0.17, 587.33, 0.17, 0.07, 'triangle');
          tone(0.26, 783.99, 0.32, 0.08, 'sine');
          break;
        case 'die':
          sweep(0, 520, 120, 0.38, 0.08, 'triangle');
          noise(0, 0.16, 0.05, 340, 'lowpass', 0.9);
          break;
        default:
          break;
      }
    },
    [prefs.muted],
  );

  /* -------------------------- event handler ------------------------------ */

  const handleEvents = useCallback(
    (events: TowerEvent[], s: TowerState) => {
      if (events.length === 0) return;
      const fx = fxRef.current;

      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        playSfx(ev, s);

        switch (ev.type) {
          case 'jump': {
            if (!prefs.reducedMotion) {
              fx.squashX = 0.84;
              fx.squashY = 1.18;
            }
            if (ev.spinning) {
              for (let k = 0; k < 3; k++) {
                spawnParticle(
                  ev.x + (k - 1) * 7,
                  ev.y + 8,
                  (k - 1) * 45,
                  -20 - k * 15,
                  4,
                  '#ffd369',
                  0.35,
                  'star',
                );
              }
            }
            break;
          }
          case 'wallbounce': {
            if (!prefs.reducedMotion) {
              fx.shake = Math.max(fx.shake, 0.18);
            }
            const dir = ev.x <= PLAY_LEFT + 4 ? 1 : -1;
            const wallCol = TOWER_THEMES[s.themeIndex].wallTrim;
            for (let k = 0; k < 8; k++) {
              const spd = 60 + ((k * 37) % 140);
              const vy = 40 + ((k * 53) % 180) - 40;
              spawnParticle(ev.x, ev.y + 14, dir * spd, vy, 3, wallCol, 0.36, 'spark');
            }
            spawnPopup('WALL BOUNCE', ev.x + dir * 48, ev.y + 34, '#ffd369', 0.72);
            break;
          }
          case 'land': {
            if (!prefs.reducedMotion) {
              fx.squashX = 1.22;
              fx.squashY = 0.8;
            }
            if (s.comboFloors > fx.runBestCombo) {
              fx.runBestCombo = s.comboFloors;
            }
            const dustCol = TOWER_THEMES[s.themeIndex].floorTop;
            for (let k = 0; k < 6; k++) {
              const side = k % 2 === 0 ? -1 : 1;
              spawnParticle(
                ev.x + side * (4 + k * 2),
                ev.y + 2,
                side * (35 + k * 16),
                20 + k * 8,
                3,
                dustCol,
                0.28,
                'dust',
              );
            }
            if (ev.isMilestone && ev.floor > 0) {
              spawnPopup(`FLOOR ${ev.floor}`, TOWER_W * 0.5, ev.y + 42, '#fff5dc', 1.1);
            }
            break;
          }
          case 'combo': {
            if (ev.floors > fx.runBestCombo) {
              fx.runBestCombo = ev.floors;
            }
            persistIfBetter(s);
            for (let k = 0; k < 12; k++) {
              const ang = (k * Math.PI * 2) / 12;
              const spd = 70 + (k % 3) * 45;
              spawnParticle(
                ev.x,
                ev.y + 18,
                Math.cos(ang) * spd,
                Math.sin(ang) * spd + 40,
                4,
                k % 2 === 0 ? '#ffd369' : '#ffffff',
                0.55,
                'star',
              );
            }
            spawnPopup(`+${ev.bonus} ${ev.label}`, ev.x, ev.y + 44, '#ffd369', 1.05);
            break;
          }
          case 'speedup': {
            if (!prefs.reducedMotion) {
              fx.shake = Math.max(fx.shake, 0.22);
            }
            fx.hurryPulseTimer = 2.0;
            spawnPopup('HURRY UP', TOWER_W * 0.5, viewTopRef.current, '#ff9c59', 1.15);
            break;
          }
          case 'theme': {
            const nextTheme = TOWER_THEMES[ev.themeIndex];
            for (let k = 0; k < 20; k++) {
              const ang = (k * Math.PI * 2) / 20;
              const spd = 80 + (k % 4) * 50;
              spawnParticle(
                TOWER_W * 0.5,
                s.player.y + 24,
                Math.cos(ang) * spd,
                Math.sin(ang) * spd + 90,
                4,
                CONFETTI_COLORS[k % CONFETTI_COLORS.length],
                0.85,
                'confetti',
              );
            }
            spawnPopup(
              `FLOOR ${ev.floor} - ${nextTheme.name.toUpperCase()}`,
              TOWER_W * 0.5,
              s.player.y + 62,
              nextTheme.milestoneTop,
              1.4,
            );
            break;
          }
          case 'die': {
            persistIfBetter(s);
            break;
          }
          default:
            break;
        }
      }
    },
    [playSfx, prefs.reducedMotion, spawnParticle, spawnPopup, persistIfBetter],
  );

  /* ------------------------- sync HUD snapshot --------------------------- */

  const syncHudFromState = useCallback((s: TowerState) => {
    const fx = fxRef.current;
    const saved = savedRef.current;
    const bestScore = Math.max(saved.bestScore, s.best);
    const bestFloor = Math.max(saved.bestFloor, s.maxFloor);
    const bestCombo = Math.max(saved.bestCombo, fx.runBestCombo);
    const themeName = TOWER_THEMES[s.themeIndex].name;
    const hurryPulse = fx.hurryPulseTimer > 0;
    const showTouchGuide = isTouchRef.current && s.maxFloor < 1 && s.phase !== 'dead';

    const showCard = s.phase === 'dead' && fx.cardShown;
    const newBest = s.phase === 'dead' && s.score > 0 && s.score >= bestScore && s.score > fx.prevBestScore;

    setHud((prev) => {
      if (
        prev.phase === s.phase &&
        prev.showCard === showCard &&
        prev.floor === s.maxFloor &&
        prev.score === s.score &&
        prev.bestScore === bestScore &&
        prev.bestFloor === bestFloor &&
        prev.bestCombo === bestCombo &&
        prev.runBestCombo === fx.runBestCombo &&
        prev.newBest === newBest &&
        prev.themeName === themeName &&
        prev.scrollActive === s.scrollActive &&
        prev.speedTier === s.speedTier &&
        prev.hurryPulse === hurryPulse &&
        prev.autoJump === s.input.autoJump &&
        prev.showTouchGuide === showTouchGuide
      ) {
        return prev;
      }

      let live = prev.live;
      if (s.phase === 'dead' && prev.phase !== 'dead') {
        live = `Game over on floor ${s.maxFloor}. Score ${s.score}, best ${bestScore}. ${
          isTouchRef.current ? 'Tap Climb again to retry.' : 'Press Space, Enter, or R to retry.'
        }`;
      } else if (s.phase === 'play' && prev.phase === 'ready') {
        live = 'Climb started.';
      } else if (s.speedTier > prev.speedTier) {
        live = `Hurry up. Speed tier ${s.speedTier + 1}.`;
      } else if (themeName !== prev.themeName) {
        live = `Reached ${themeName} on floor ${s.maxFloor}.`;
      }

      return {
        phase: s.phase,
        showCard,
        floor: s.maxFloor,
        score: s.score,
        bestScore,
        bestFloor,
        bestCombo,
        runBestCombo: fx.runBestCombo,
        newBest,
        themeName,
        scrollActive: s.scrollActive,
        speedTier: s.speedTier,
        hurryPulse,
        autoJump: s.input.autoJump,
        showTouchGuide,
        live,
      };
    });
  }, []);

  /* --------------------------- restart & actions ------------------------- */

  const resetInputs = useCallback(() => {
    keysRef.current.left = false;
    keysRef.current.right = false;
    keysRef.current.jump = false;
    touchesRef.current.length = 0;
    const s = gameRef.current;
    if (s) setInput(s, { move: 0, jumpHeld: false });
  }, []);

  const handleRestart = useCallback(() => {
    const s = gameRef.current!;
    persistIfBetter(s);
    const fx = fxRef.current;
    fx.prevBestScore = Math.max(savedRef.current.bestScore, s.best);
    restart(s);
    fx.squashX = 1;
    fx.squashY = 1;
    fx.shake = 0;
    fx.spinTrailTimer = 0;
    fx.hurryPulseTimer = 0;
    fx.runBestCombo = 0;
    fx.cardShown = false;

    const particles = particlesRef.current;
    for (let i = 0; i < particles.length; i++) particles[i].active = false;
    const popups = popupsRef.current;
    for (let i = 0; i < popups.length; i++) popups[i].active = false;

    const keepAuto = autoJumpOverrideRef.current ?? isTouchRef.current;
    setInput(s, { move: 0, jumpHeld: false, autoJump: keepAuto });
    keysRef.current.left = false;
    keysRef.current.right = false;
    keysRef.current.jump = false;
    touchesRef.current.length = 0;

    syncHudFromState(s);
    canvasRef.current?.focus({ preventScroll: true });
  }, [persistIfBetter, syncHudFromState]);

  const toggleAutoJump = useCallback(() => {
    const s = gameRef.current!;
    const next = !s.input.autoJump;
    autoJumpOverrideRef.current = next;
    setInput(s, { autoJump: next });
    syncHudFromState(s);
    canvasRef.current?.focus({ preventScroll: true });
  }, [syncHudFromState]);

  /* ---------------------------- keyboard --------------------------------- */

  useEffect(() => {
    if (!active) {
      resetInputs();
      persistIfBetter(gameRef.current!);
      return;
    }
    canvasRef.current?.focus({ preventScroll: true });

    const syncMoveFromKeys = () => {
      const s = gameRef.current!;
      const move: -1 | 0 | 1 =
        keysRef.current.left === keysRef.current.right ? 0 : keysRef.current.left ? -1 : 1;
      setInput(s, { move });
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!ownsShortcut(e, canvasRef.current)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const s = gameRef.current!;

      if (e.code === 'KeyR') {
        if (!e.repeat) {
          e.preventDefault();
          handleRestart();
        }
        return;
      }

      if (s.phase === 'dead') {
        if (
          !e.repeat &&
          (e.code === 'Space' || e.code === 'Enter') &&
          s.deadT >= RETRY_DELAY_S
        ) {
          e.preventDefault();
          handleRestart();
        }
        return;
      }

      if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        e.preventDefault();
        keysRef.current.left = true;
        syncMoveFromKeys();
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        e.preventDefault();
        keysRef.current.right = true;
        syncMoveFromKeys();
      } else if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        if (
          e.code === 'Space' &&
          (e.target as HTMLElement | null)?.tagName === 'BUTTON'
        ) {
          return;
        }
        e.preventDefault();
        if (!e.repeat) {
          keysRef.current.jump = true;
          const ev = eventsRef.current;
          ev.length = 0;
          setInput(s, { jumpHeld: true });
          triggerJump(s, ev);
          handleEvents(ev, s);
          syncHudFromState(s);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const s = gameRef.current!;
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        keysRef.current.left = false;
        syncMoveFromKeys();
      } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        keysRef.current.right = false;
        syncMoveFromKeys();
      } else if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        keysRef.current.jump = false;
        setInput(s, { jumpHeld: false });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', resetInputs);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', resetInputs);
    };
  }, [active, handleRestart, handleEvents, persistIfBetter, resetInputs, syncHudFromState]);

  // Closing the window in the middle of a climb keeps the best.
  useEffect(() => () => persistIfBetter(gameRef.current!), [persistIfBetter]);

  /* --------------------------- pointer / touch --------------------------- */

  const moveFromClientX = useCallback((clientX: number, canvas: HTMLCanvasElement): -1 | 1 => {
    const rect = canvas.getBoundingClientRect();
    const mid = rect.left + rect.width * 0.5;
    return clientX < mid ? -1 : 1;
  }, []);

  const jumpNow = useCallback(
    (s: TowerState) => {
      const ev = eventsRef.current;
      ev.length = 0;
      triggerJump(s, ev);
      handleEvents(ev, s);
      syncHudFromState(s);
    },
    [handleEvents, syncHudFromState],
  );

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      e.currentTarget.focus({ preventScroll: true });
      if (!activeRef.current) return;
      const s = gameRef.current!;

      if (s.phase === 'dead') {
        if (s.deadT >= RETRY_DELAY_S) {
          handleRestart();
        }
        return;
      }

      // A button released outside the canvas must still stop the run.
      if (e.pointerType === 'touch' || e.button === 0) {
        e.currentTarget.setPointerCapture(e.pointerId);
      }

      if (e.pointerType === 'touch') {
        const move = moveFromClientX(e.clientX, e.currentTarget);
        touchesRef.current.push({
          id: e.pointerId,
          move,
          startY: e.clientY,
          peakY: e.clientY,
          swipedUp: false,
        });
        const wantAuto = autoJumpOverrideRef.current !== null ? autoJumpOverrideRef.current : true;
        setInput(s, { move, autoJump: wantAuto });
        syncHudFromState(s);
      } else if (e.button === 0) {
        setInput(s, { move: moveFromClientX(e.clientX, e.currentTarget) });
        jumpNow(s);
      }
    },
    [handleRestart, jumpNow, moveFromClientX, syncHudFromState],
  );

  const onPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      if (!activeRef.current) return;
      const touches = touchesRef.current;
      const track = touches.find((t) => t.id === e.pointerId);
      if (!track) return;
      const s = gameRef.current!;
      if (s.phase === 'dead') return;

      track.move = moveFromClientX(e.clientX, e.currentTarget);
      setInput(s, { move: touches[touches.length - 1].move });

      if (!track.swipedUp) {
        if (e.clientY - track.startY < -TOUCH_SWIPE_UP_PX) {
          track.swipedUp = true;
          track.peakY = e.clientY;
          jumpNow(s);
        }
      } else if (e.clientY < track.peakY) {
        track.peakY = e.clientY;
      } else if (e.clientY - track.peakY > 12) {
        // The finger came back down a little, so the next swipe up counts again
        track.swipedUp = false;
        track.startY = e.clientY;
      }
    },
    [jumpNow, moveFromClientX],
  );

  const onPointerUpOrCancel = useCallback((e: ReactPointerEvent<HTMLCanvasElement>) => {
    const s = gameRef.current!;
    const touches = touchesRef.current;
    if (e.pointerType === 'touch') {
      const i = touches.findIndex((t) => t.id === e.pointerId);
      if (i < 0) return;
      touches.splice(i, 1);
    }
    if (touches.length > 0) {
      setInput(s, { move: touches[touches.length - 1].move });
    } else if (!keysRef.current.left && !keysRef.current.right) {
      setInput(s, { move: 0 });
    }
  }, []);

  /* ----------------------------- render scene ---------------------------- */

  const viewRef = useRef({ y: 0, ground: 0, t: 0 });
  const viewTopRef = useRef(0);

  const drawScene = useCallback(
    (s: TowerState) => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;

      const dpr = canvasDpr(canvas);
      const cw = canvas.clientWidth;
      const ch = canvas.clientHeight;
      const targetW = Math.max(1, Math.round(cw * dpr));
      const targetH = Math.max(1, Math.round(ch * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const fit = Math.min(canvas.width / TOWER_W, canvas.height / VIEW_H);
      const close = ch <= CLOSE_MAX_H && TOWER_W * fit < canvas.width * 0.5;
      const scale = close
        ? Math.max(fit, Math.min((canvas.width * CLOSE_TOWER_PART) / TOWER_W, canvas.height / CLOSE_MIN_VIEW))
        : fit;
      const camY = close ? closeViewY(s, canvas.height / scale, viewRef.current) : s.camY;
      viewTopRef.current = camY + (close ? canvas.height / scale : VIEW_H) * 0.72;
      let ox = (canvas.width - TOWER_W * scale) * 0.5;
      // The bottom edge is where the fall ends; spare height shows more tower above.
      let oy = canvas.height - VIEW_H * scale;
      const extra = oy / scale;
      // Canvas words stay readable when the whole tower is drawn small.
      const cssScale = scale / dpr;
      const textScale = Math.max(1, Math.min(1.8, 0.9 / cssScale));

      const fx = fxRef.current;
      if (fx.shake > 0 && !prefs.reducedMotion) {
        const mag = fx.shake * 14 * scale;
        ox += Math.sin(s.time * 75) * mag;
        oy += Math.cos(s.time * 63) * mag;
      }

      const activeTheme = TOWER_THEMES[s.themeIndex];
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = activeTheme.bgTop;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.setTransform(scale, 0, 0, scale, ox, oy);
      ctx.imageSmoothingEnabled = false;

      // 1. Parallax tower interior bands (switch theme smoothly every 50 floors)
      const bandH = 160;
      const parallaxY = camY * 0.45;
      const firstBand = Math.floor(parallaxY / bandH) - 1;
      const lastBand = Math.ceil((parallaxY + VIEW_H + extra) / bandH) + 1;
      for (let b = firstBand; b <= lastBand; b++) {
        const worldBandY = (b + 1) * bandH;
        const topY = Math.round(VIEW_H - (worldBandY - parallaxY));
        const approxFloor = Math.max(0, Math.floor((b * bandH) / (FLOOR_GAP * 0.45)));
        const bandTheme = TOWER_THEMES[themeForFloor(approxFloor)];
        drawBackdropBand(ctx, bandTheme, topY, bandH, b, s.time, prefs.reducedMotion);
      }

      // 2. Side walls
      drawTowerWalls(ctx, camY, extra);

      // 3. Ledges & milestone bridges
      for (let i = 0; i < s.floors.length; i++) {
        drawFloorPlatform(ctx, s.floors[i], camY, extra);
      }

      // 4. Hero sprite (14x18 pixel grid, px = 2 -> 28x36)
      const p = s.player;
      const footScreenX = Math.round(p.x);
      const footScreenY = Math.round(VIEW_H - (p.y - camY));
      const px = 2;
      const spriteW = 14 * px;
      const spriteH = 18 * px;

      let grid: readonly string[];
      if (p.spinning) {
        const norm = ((Math.abs(p.spinAngle) % (Math.PI * 2)) / (Math.PI * 2)) * 4;
        const idx = Math.floor(norm) % 4;
        grid = HERO_SPIN[idx];
      } else if (!p.onGround) {
        grid = p.vy >= 0 ? HERO_JUMP : HERO_FALL;
      } else if (Math.abs(p.vx) > 22) {
        const speedNorm = Math.min(1, Math.abs(p.vx) / MAX_RUN);
        const runFrame = Math.floor(s.time * (8 + speedNorm * 8)) % 4;
        grid = HERO_RUN[runFrame];
      } else {
        const idleFrame = !prefs.reducedMotion && Math.floor(s.time * 2.4) % 2 === 1 ? 1 : 0;
        grid = HERO_IDLE[idleFrame];
      }

      ctx.save();
      ctx.translate(footScreenX, footScreenY);
      const sx = (prefs.reducedMotion ? 1 : fx.squashX) * p.facing;
      const sy = prefs.reducedMotion ? 1 : fx.squashY;
      ctx.scale(sx, sy);
      drawSpriteGrid(ctx, grid, -spriteW * 0.5, -spriteH, px);
      ctx.restore();

      // 5. Preallocated particles
      const particles = particlesRef.current;
      for (let i = 0; i < particles.length; i++) {
        const pt = particles[i];
        if (!pt.active) continue;
        const psx = Math.round(pt.x);
        const psy = Math.round(VIEW_H - (pt.y - camY));
        if (psy < -20 - extra || psy > VIEW_H + 20) continue;
        const alpha = Math.max(0, pt.life / pt.maxLife);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = pt.color;
        if (pt.kind === 'star') {
          const hs = pt.size;
          ctx.fillRect(psx - hs, psy - 1, hs * 2 + 1, 2);
          ctx.fillRect(psx - 1, psy - hs, 2, hs * 2 + 1);
        } else {
          ctx.fillRect(psx - pt.size * 0.5, psy - pt.size * 0.5, pt.size, pt.size);
        }
      }
      ctx.globalAlpha = 1;

      // 6. Floating pixel popups
      const popups = popupsRef.current;
      ctx.font = `bold ${Math.round(13 * textScale)}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < popups.length; i++) {
        const pop = popups[i];
        if (!pop.active) continue;
        const pxX = Math.round(pop.x);
        const pxY = Math.round(VIEW_H - (pop.y - camY));
        const alpha = Math.min(1, (pop.life / pop.maxLife) * 1.4);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = '#120f12';
        ctx.fillText(pop.text, pxX + 1, pxY + 1);
        ctx.fillStyle = pop.color;
        ctx.fillText(pop.text, pxX, pxY);
      }
      ctx.globalAlpha = 1;

      // 7. Vertical Combo Meter beside left tower wall
      if (s.comboFloors > 0 && s.phase === 'play') {
        const ratio = Math.max(0, Math.min(1, s.comboTimer / COMBO_WINDOW));
        const meterX = PLAY_LEFT + 10;
        const meterY = 58 - extra;
        const meterW = 10;
        const meterH = 128;

        ctx.fillStyle = 'rgba(14, 11, 10, 0.78)';
        ctx.fillRect(meterX - 2, meterY - 2, meterW + 4, meterH + 4);
        ctx.fillStyle = '#3b2d23';
        ctx.fillRect(meterX, meterY, meterW, meterH);

        const fillH = Math.round(meterH * ratio);
        const lowPulse =
          !prefs.reducedMotion && ratio < 0.35 && Math.floor(s.time * 12) % 2 === 0;
        ctx.fillStyle = lowPulse ? '#ffffff' : ratio < 0.35 ? '#f06e3e' : '#ffd369';
        ctx.fillRect(meterX, meterY + (meterH - fillH), meterW, fillH);

        ctx.fillStyle = '#17131d';
        ctx.fillRect(meterX, meterY - 2, meterW, 2);
        ctx.fillRect(meterX, meterY + meterH, meterW, 2);

        const label = comboLabelFor(s.comboFloors);
        const comboText = label ? `${s.comboFloors}x ${label}` : `${s.comboFloors}x`;
        ctx.font = `bold ${Math.round(12 * textScale)}px ${FONT}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillStyle = '#120f12';
        ctx.fillText(comboText, meterX + meterW + 7, meterY + 1);
        ctx.fillStyle = '#ffd369';
        ctx.fillText(comboText, meterX + meterW + 6, meterY);
      }

      // 8. First-frame ready prompt right above the hero (no menu wall)
      if (s.phase === 'ready') {
        const promptY = Math.max(120 - Math.min(0, extra), footScreenY - 78);
        const lines = [
          'Climb as high as you can',
          touch ? 'Hold a side · Swipe up to jump' : 'Arrows run · Space jumps',
        ];
        const size = Math.round((prefs.largeText ? 14 : 12) * Math.max(1, Math.min(2, 1 / cssScale)));
        const lineH = Math.round(size * 1.35);
        const maxTextW = PLAY_W - 32;
        ctx.font = `bold ${size}px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const textW = Math.max(ctx.measureText(lines[0]).width, ctx.measureText(lines[1]).width);
        const boxW = Math.min(maxTextW, Math.ceil(textW)) + 20;
        const boxH = lineH * 2 + 12;
        const boxY = promptY - boxH + 14;
        ctx.fillStyle = 'rgba(18, 14, 12, 0.82)';
        ctx.fillRect(TOWER_W * 0.5 - boxW * 0.5, boxY, boxW, boxH);
        ctx.strokeStyle = activeTheme.milestoneTop;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(TOWER_W * 0.5 - boxW * 0.5, boxY, boxW, boxH);
        ctx.fillStyle = '#fff5dc';
        ctx.fillText(lines[0], TOWER_W * 0.5, boxY + 6 + lineH * 0.5, maxTextW);
        ctx.fillText(lines[1], TOWER_W * 0.5, boxY + 6 + lineH * 1.5, maxTextW);
      }
    },
    [touch, prefs.largeText, prefs.reducedMotion],
  );

  /* ----------------------------- game loop ------------------------------- */

  useGameLoop(
    (dt) => {
      const s = gameRef.current!;
      const ev = eventsRef.current;
      ev.length = 0;

      step(s, dt, ev);
      handleEvents(ev, s);

      const fx = fxRef.current;
      const relax = 1 - Math.exp(-16 * dt);
      fx.squashX += (1 - fx.squashX) * relax;
      fx.squashY += (1 - fx.squashY) * relax;
      if (fx.shake > 0) fx.shake = Math.max(0, fx.shake - dt);
      if (fx.hurryPulseTimer > 0) fx.hurryPulseTimer = Math.max(0, fx.hurryPulseTimer - dt);

      if (s.phase === 'play' && s.player.spinning && !prefs.reducedMotion) {
        fx.spinTrailTimer -= dt;
        if (fx.spinTrailTimer <= 0) {
          fx.spinTrailTimer = 0.065;
          spawnParticle(
            s.player.x,
            s.player.y + 16,
            -s.player.vx * 0.15,
            -25,
            3,
            '#fff0a8',
            0.24,
            'star',
          );
        }
      }

      if (s.phase === 'dead' && !fx.cardShown && s.deadT >= DEATH_CARD_DELAY_S) {
        fx.cardShown = true;
      }

      const particles = particlesRef.current;
      for (let i = 0; i < particles.length; i++) {
        const pt = particles[i];
        if (!pt.active) continue;
        pt.life -= dt;
        if (pt.life <= 0) {
          pt.active = false;
          continue;
        }
        pt.vy -= (pt.kind === 'dust' ? 120 : 280) * dt;
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
      }

      const popups = popupsRef.current;
      for (let i = 0; i < popups.length; i++) {
        const pop = popups[i];
        if (!pop.active) continue;
        pop.life -= dt;
        if (pop.life <= 0) {
          pop.active = false;
          continue;
        }
        pop.y += pop.vy * dt;
        pop.vy *= 1 - Math.min(1, 2.2 * dt);
      }

      drawScene(s);
      syncHudFromState(s);
    },
    active,
  );

  // Repaint on mount, theme/motion changes, and canvas resize even while paused
  useEffect(() => {
    const repaint = () => {
      drawScene(gameRef.current!);
    };
    repaint();
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(repaint);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [drawScene]);

  return (
    <div ref={rootRef} className="towerhop">
      <header className="towerhop__bar">
        <div className="towerhop__stats">
          <div className="towerhop__stat">
            <span className="towerhop__stat-label">FLOOR</span>
            <b>{hud.floor}</b>
          </div>
          <div className="towerhop__stat">
            <span className="towerhop__stat-label">SCORE</span>
            <b>{hud.score}</b>
          </div>
          <div className="towerhop__stat towerhop__stat--best">
            <span className="towerhop__stat-label">BEST</span>
            <b>{hud.bestScore}</b>
          </div>
        </div>

        <span className="towerhop__spacer" />

        <div className="towerhop__actions">
          <button
            type="button"
            className="towerhop__pill"
            aria-pressed={hud.autoJump}
            title="Toggle automatic jump when running fast or reaching ledge edges"
            onClick={(e) => {
              e.currentTarget.blur();
              toggleAutoJump();
            }}
          >
            Auto-jump
          </button>
          <button
            type="button"
            className="towerhop__icon-btn"
            title={touch ? 'Restart' : 'Restart (R)'}
            aria-label="Restart run"
            onClick={(e) => {
              e.currentTarget.blur();
              handleRestart();
            }}
          >
            <RestartSvg />
          </button>
          <button
            type="button"
            className="towerhop__icon-btn"
            title="Full screen"
            aria-label="Toggle full screen"
            onClick={(e) => {
              e.currentTarget.blur();
              const host =
                (e.currentTarget.closest('.win, .mwin') as HTMLElement | null) ?? rootRef.current;
              if (host) toggleGameFullscreen(host);
              canvasRef.current?.focus({ preventScroll: true });
            }}
          >
            <FullscreenSvg />
          </button>
        </div>
      </header>

      <div className="towerhop__stage">
        {/* Over the tower, so the top bar never grows a row in the middle of a climb */}
        {hud.scrollActive && (
          <div
            className={`towerhop__hurry${hud.hurryPulse ? ' towerhop__hurry--pulse' : ''}`}
            title="Camera scroll speed tier"
          >
            HURRY x{hud.speedTier + 1}
          </div>
        )}
        <canvas
          ref={canvasRef}
          className="towerhop__canvas"
          tabIndex={0}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUpOrCancel}
          onPointerCancel={onPointerUpOrCancel}
          onContextMenu={(e) => e.preventDefault()}
          aria-label={
            touch
              ? 'Tower Hop vertical climber. Hold the left or right side to run and swipe up to jump.'
              : 'Tower Hop vertical climber. Use Left and Right arrows to run, Space or Up to jump, and R to restart.'
          }
        />

        {active && hud.showTouchGuide && (
          <div className="towerhop__touch-guide" aria-hidden="true">
            <span className="towerhop__touch-badge">&lt; LEFT</span>
            <span className="towerhop__touch-badge">RIGHT &gt;</span>
          </div>
        )}

        {!active && (
          <div className="towerhop__overlay towerhop__overlay--paused">
            <strong>PAUSED</strong>
            <span>{touch ? 'Tap the tower to resume' : 'Click the window to resume'}</span>
          </div>
        )}

        {active && hud.showCard && (
          <div
            className="towerhop__overlay"
            onPointerDown={(e) => {
              const s = gameRef.current!;
              if (e.target === e.currentTarget && s.deadT >= RETRY_DELAY_S) handleRestart();
            }}
          >
            <div className="towerhop__card" role="region" aria-label="Run summary">
              <div className="towerhop__card-head">
                <h2 className="towerhop__card-title">TOWER FALL</h2>
                {hud.newBest ? (
                  <span className="towerhop__new-best">NEW BEST</span>
                ) : (
                  <span className="towerhop__theme-tag">{hud.themeName}</span>
                )}
              </div>

              <div className="towerhop__score-grid">
                <div className="towerhop__score-cell">
                  <span>Floor Reached</span>
                  <b>{hud.floor}</b>
                </div>
                <div className="towerhop__score-cell towerhop__score-cell--accent">
                  <span>Score</span>
                  <b>{hud.score}</b>
                </div>
                <div className="towerhop__score-cell">
                  <span>Best Score</span>
                  <b>{hud.bestScore}</b>
                </div>
                <div className="towerhop__score-cell">
                  <span>Best Combo</span>
                  <b>
                    {hud.runBestCombo > 0 ? `${hud.runBestCombo}x` : '0x'}
                    {hud.bestCombo > hud.runBestCombo ? ` (${hud.bestCombo}x)` : ''}
                  </b>
                </div>
              </div>

              <button type="button" className="towerhop__cta" onClick={handleRestart}>
                {touch ? 'Climb again' : 'Climb again (Space)'}
              </button>
            </div>
          </div>
        )}
      </div>

      <footer className="towerhop__keys">
        Arrows / A-D: run · Space / W / Up: jump · Bounce walls at speed · R: restart
      </footer>
      <div className="sr-only" aria-live="polite">
        {hud.live}
      </div>
    </div>
  );
}
