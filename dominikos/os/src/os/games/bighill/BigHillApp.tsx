// BIG HILL — night-time alpine ski-jumping canvas UI and broadcast HUD for DominikOS.
// Pure simulation lives in ./engine; this component renders the scene, audio, and controls.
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
import { tone, sweep, noise, createNoiseBed, type NoiseBed } from '../../sound';
import {
  createCompetition,
  selectHill,
  restartCompetition,
  setLean,
  pressAction,
  nextRound,
  step,
  getHill,
  hillY,
  hillSlope,
  xAtDistance,
  currentWind,
  standingsFor,
  HILLS,
  HILL_IDS,
  type BigHillState,
  type BigHillEvent,
  type HillId,
  type HillConfig,
  type HillRecordsMap,
  type JumpResult,
  type Competitor,
  type Phase,
  type TakeoffTiming,
  type LandingResult,
} from './engine';
import './bighill.css';

const STORAGE_KEY = 'dmos.v1.bighill';
const FONT = '"Trebuchet MS", "Segoe UI", Tahoma, "DejaVu Sans", sans-serif';

interface PersistedData {
  records?: Partial<HillRecordsMap>;
  bestTotals?: Partial<Record<HillId, number>>;
}

function loadPersisted(): PersistedData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const obj = parsed as Record<string, unknown>;
    const records: Partial<HillRecordsMap> = {};
    if (obj.records && typeof obj.records === 'object') {
      const recObj = obj.records as Record<string, unknown>;
      for (const id of HILL_IDS) {
        const r = recObj[id];
        if (r && typeof r === 'object') {
          const item = r as Record<string, unknown>;
          if (
            typeof item.distance === 'number' &&
            Number.isFinite(item.distance) &&
            item.distance > 0 &&
            typeof item.holder === 'string'
          ) {
            records[id] = {
              distance: item.distance,
              holder: item.holder,
              isPlayer: Boolean(item.isPlayer),
            };
          }
        }
      }
    }
    const bestTotals: Partial<Record<HillId, number>> = {};
    if (obj.bestTotals && typeof obj.bestTotals === 'object') {
      const btObj = obj.bestTotals as Record<string, unknown>;
      for (const id of HILL_IDS) {
        const v = btObj[id];
        if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
          bestTotals[id] = v;
        }
      }
    }
    return { records, bestTotals };
  } catch {
    return {};
  }
}

function savePersisted(records: HillRecordsMap, bestTotals: Partial<Record<HillId, number>>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ records, bestTotals }));
  } catch {
    /* private browsing or quota full */
  }
}

/* --------------------- preallocated scene & particle pools -------------------- */

function detRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s >>> 8) / 16777216;
  };
}

interface Star {
  nx: number;
  ny: number;
  r: number;
  phase: number;
}

interface Snowflake {
  nx: number;
  ny: number;
  r: number;
  vy: number;
  alpha: number;
  phase: number;
}

interface SnowParticle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  life: number;
  maxLife: number;
}

interface Spectator {
  t: number;
  h: number;
  coat: string;
  hat: string;
  scarf: string;
  phase: number;
  hasPennant: boolean;
  pennant: string;
}

interface PineSlot {
  t: number;
  scale: number;
  dark: boolean;
}

const STAR_COUNT = 55;
const SNOW_COUNT = 70;
const PARTICLE_MAX = 96;
const CROWD_COUNT = 56;
const PINE_COUNT = 44;

const COAT_PAL = ['#294366', '#8d2f34', '#265448', '#4b3b63', '#23334c', '#704926'];
const HAT_PAL = ['#f5c136', '#e24642', '#52b895', '#eef5fc', '#ef8938', '#5b9df0'];
const PENNANT_PAL = ['#f5c136', '#e24642', '#eef5fc', '#52b895'];

function createStars(): Star[] {
  const rnd = detRand(0x41b2c3);
  const out: Star[] = [];
  for (let i = 0; i < STAR_COUNT; i++) {
    out.push({
      nx: rnd(),
      ny: rnd() * 0.56,
      r: 0.65 + rnd() * 1.15,
      phase: rnd() * Math.PI * 2,
    });
  }
  return out;
}

function createSnowflakes(): Snowflake[] {
  const rnd = detRand(0x7e91a5);
  const out: Snowflake[] = [];
  for (let i = 0; i < SNOW_COUNT; i++) {
    out.push({
      nx: rnd(),
      ny: rnd(),
      r: 0.9 + rnd() * 1.7,
      vy: 0.045 + rnd() * 0.075,
      alpha: 0.32 + rnd() * 0.52,
      phase: rnd() * Math.PI * 2,
    });
  }
  return out;
}

function createParticlePool(): SnowParticle[] {
  const out: SnowParticle[] = [];
  for (let i = 0; i < PARTICLE_MAX; i++) {
    out.push({ active: false, x: 0, y: 0, vx: 0, vy: 0, r: 0.15, life: 0, maxLife: 1 });
  }
  return out;
}

function createCrowd(): Spectator[] {
  const rnd = detRand(0x9a32f1);
  const out: Spectator[] = [];
  for (let i = 0; i < CROWD_COUNT; i++) {
    out.push({
      t: (i + 0.15 + rnd() * 0.7) / CROWD_COUNT,
      h: 1.55 + rnd() * 0.3,
      coat: COAT_PAL[Math.floor(rnd() * COAT_PAL.length)],
      hat: HAT_PAL[Math.floor(rnd() * HAT_PAL.length)],
      scarf: HAT_PAL[Math.floor(rnd() * HAT_PAL.length)],
      phase: rnd() * Math.PI * 2,
      hasPennant: rnd() < 0.28,
      pennant: PENNANT_PAL[Math.floor(rnd() * PENNANT_PAL.length)],
    });
  }
  return out;
}

function createPines(): PineSlot[] {
  const rnd = detRand(0x314159);
  const out: PineSlot[] = [];
  for (let i = 0; i < PINE_COUNT; i++) {
    out.push({
      t: (i + rnd() * 0.75) / PINE_COUNT,
      scale: 0.75 + rnd() * 0.75,
      dark: rnd() < 0.5,
    });
  }
  return out;
}

// Mountain ridge normalized profiles (dx step 0..1, height 0..1)
const RIDGE_FAR = [0.22, 0.42, 0.28, 0.65, 0.48, 0.78, 0.36, 0.58, 0.31, 0.72, 0.44, 0.25];
const RIDGE_MID = [0.18, 0.35, 0.52, 0.29, 0.46, 0.62, 0.33, 0.49, 0.24, 0.55, 0.37, 0.20];

/* ------------------------------- helper utils ------------------------------- */

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function droppedJudgeIndices(marks: readonly [number, number, number, number, number]): [number, number] {
  let minIdx = 0;
  let maxIdx = 0;
  for (let i = 1; i < 5; i++) {
    if (marks[i] < marks[minIdx]) minIdx = i;
    if (marks[i] > marks[maxIdx]) maxIdx = i;
  }
  if (minIdx === maxIdx) maxIdx = 4;
  return [minIdx, maxIdx];
}

function formatTiming(t: TakeoffTiming): string {
  switch (t) {
    case 'perfect':
      return 'Perfect Takeoff';
    case 'good':
      return 'Good Takeoff';
    case 'early':
      return 'Early Takeoff';
    case 'late':
      return 'Late Takeoff';
  }
}

function formatLanding(l: LandingResult): string {
  switch (l) {
    case 'telemark':
      return 'Telemark';
    case 'twofoot':
      return 'Two-Foot';
    case 'fall':
      return 'Fall';
  }
}

function mountainUnderInrun(hill: HillConfig, x: number): number {
  return hill.tableDrop + 4.5 + x * 0.26;
}

/* --------------------------------- SVG icons -------------------------------- */

function WindArrowSvg({ dir }: { dir: 'head' | 'tail' | 'calm' }) {
  if (dir === 'calm') {
    return (
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
        <line x1="2" y1="6" x2="10" y2="6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  // Headwind blows right-to-left against jumper (<-); tailwind blows left-to-right (->)
  return dir === 'head' ? (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M10 6H2.5M5.5 3L2.2 6l3.3 3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ) : (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M2 6h7.5M6.5 3L9.8 6l-3.3 3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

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

/* ------------------------------- canvas drawing ----------------------------- */

function drawWindFlagCanvas(
  canvas: HTMLCanvasElement | null,
  wind: number,
  time: number,
  reducedMotion: boolean,
): void {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = canvasDpr(canvas);
  const cw = canvas.clientWidth || 32;
  const ch = canvas.clientHeight || 18;
  const pw = Math.round(cw * dpr);
  const ph = Math.round(ch * dpr);
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cw, ch);

  const mastX = cw * 0.5;
  ctx.strokeStyle = '#8da7cf';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(mastX, ch - 2);
  ctx.lineTo(mastX, 3);
  ctx.stroke();

  const absW = Math.abs(wind);
  const dir = wind >= 0 ? -1 : 1; // + headwind waves left; - tailwind waves right
  const reach = clamp(3 + absW * 3.4, 3, cw * 0.44);
  const droop = clamp(7 - absW * 2.1, 0.8, 7);
  const wave = reducedMotion ? 0 : Math.sin(time * (4 + absW * 2.4)) * (0.8 + absW * 0.45);

  ctx.fillStyle = wind >= 0 ? '#6ee3b5' : '#f4b362';
  ctx.beginPath();
  ctx.moveTo(mastX, 3.5);
  ctx.quadraticCurveTo(
    mastX + dir * reach * 0.55,
    4 + droop * 0.35 + wave * 0.5,
    mastX + dir * reach,
    4.5 + droop + wave,
  );
  ctx.lineTo(mastX + dir * reach, 7.5 + droop + wave);
  ctx.quadraticCurveTo(
    mastX + dir * reach * 0.5,
    8.5 + droop * 0.35 + wave * 0.4,
    mastX,
    9,
  );
  ctx.closePath();
  ctx.fill();
}

function drawAlpineRidge(
  ctx: CanvasRenderingContext2D,
  profile: readonly number[],
  w: number,
  baseY: number,
  peakH: number,
  offsetPx: number,
  color: string,
): void {
  const span = w * 1.35;
  const startX = -((offsetPx % span + span) % span) - span * 0.1;
  ctx.fillStyle = color;
  for (let rep = 0; rep < 2; rep++) {
    const ox = startX + rep * span;
    const step = span / (profile.length - 1);
    ctx.beginPath();
    ctx.moveTo(ox, baseY + 220);
    for (let i = 0; i < profile.length; i++) {
      ctx.lineTo(ox + i * step, baseY - profile[i] * peakH);
    }
    ctx.lineTo(ox + span, baseY + 220);
    ctx.closePath();
    ctx.fill();
  }
}

function drawPine(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, dark: boolean): void {
  const h = 5.4 * scale;
  const w = 2.1 * scale;
  ctx.fillStyle = '#1f1916';
  ctx.fillRect(x - 0.18 * scale, y - h * 0.22, 0.36 * scale, h * 0.28);

  ctx.fillStyle = dark ? '#0d1d34' : '#122742';
  for (let tier = 0; tier < 3; tier++) {
    const ty = y - h * (0.24 + tier * 0.24);
    const tw = w * (1 - tier * 0.22);
    const th = h * 0.38;
    ctx.beginPath();
    ctx.moveTo(x, ty - th);
    ctx.lineTo(x + tw, ty);
    ctx.lineTo(x - tw, ty);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(202, 219, 240, 0.32)';
  ctx.beginPath();
  ctx.moveTo(x, y - h * 1.1);
  ctx.lineTo(x + w * 0.26, y - h * 0.88);
  ctx.lineTo(x - w * 0.22, y - h * 0.9);
  ctx.closePath();
  ctx.fill();
}

function drawFloodlightTower(
  ctx: CanvasRenderingContext2D,
  x: number,
  baseY: number,
  height: number,
  aimRight: boolean,
  snowYAtAim: number,
  aimX: number,
): void {
  const topY = baseY - height;
  // Translucent warm floodlight cone over snow & falling snow
  const dx = aimX - x;
  const dy = snowYAtAim - topY;
  ctx.fillStyle = 'rgba(255, 232, 165, 0.08)';
  ctx.beginPath();
  ctx.moveTo(x, topY + 0.5);
  ctx.lineTo(x + dx - 14, topY + dy + 6);
  ctx.lineTo(x + dx + 16, topY + dy + 6);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(255, 232, 165, 0.05)';
  ctx.beginPath();
  ctx.moveTo(x, topY + 0.5);
  ctx.lineTo(x + dx - 7, topY + dy + 4);
  ctx.lineTo(x + dx + 8, topY + dy + 4);
  ctx.closePath();
  ctx.fill();

  // Steel lattice mast
  ctx.strokeStyle = '#334a70';
  ctx.lineWidth = 0.32;
  ctx.beginPath();
  ctx.moveTo(x - 0.55, baseY);
  ctx.lineTo(x - 0.16, topY);
  ctx.moveTo(x + 0.55, baseY);
  ctx.lineTo(x + 0.16, topY);
  const rungs = 4;
  for (let i = 1; i < rungs; i++) {
    const f = i / rungs;
    const ry = baseY - height * f;
    const rw = 0.55 - 0.38 * f;
    ctx.moveTo(x - rw, ry);
    ctx.lineTo(x + rw, ry);
  }
  ctx.stroke();

  // Crossbar & warm golden lamp heads (#ffe496)
  const dir = aimRight ? 1 : -1;
  ctx.fillStyle = '#47618d';
  ctx.fillRect(x - 1.35, topY - 0.45, 2.7, 0.5);
  ctx.fillStyle = '#ffe496';
  for (let i = -1; i <= 1; i++) {
    ctx.fillRect(x + i * 0.72 + dir * 0.1 - 0.24, topY - 0.3, 0.48, 0.52);
  }
}

function drawJudgesTower(ctx: CanvasRenderingContext2D, x: number, slopeY: number, time: number, reducedMotion: boolean): void {
  const floorY = slopeY - 4.2;
  const w = 6.2;
  const h = 4.6;
  // Timber stilts anchored into hillside
  ctx.strokeStyle = '#4a3829';
  ctx.lineWidth = 0.4;
  ctx.beginPath();
  ctx.moveTo(x - w * 0.38, floorY);
  ctx.lineTo(x - w * 0.42, slopeY + 1.5);
  ctx.moveTo(x + w * 0.38, floorY);
  ctx.lineTo(x + w * 0.42, slopeY + 1.5);
  ctx.moveTo(x - w * 0.4, floorY + 2);
  ctx.lineTo(x + w * 0.4, floorY + 0.5);
  ctx.stroke();

  // Wooden cabin body
  ctx.fillStyle = '#3d2f25';
  ctx.fillRect(x - w * 0.5, floorY - h, w, h);
  ctx.fillStyle = '#574334';
  ctx.fillRect(x - w * 0.54, floorY - 0.4, w * 1.08, 0.55);

  // Slanted alpine roof
  ctx.fillStyle = '#1b2b45';
  ctx.beginPath();
  ctx.moveTo(x - w * 0.62, floorY - h);
  ctx.lineTo(x + 0.3, floorY - h - 1.9);
  ctx.lineTo(x + w * 0.62, floorY - h);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#cadbf0';
  ctx.beginPath();
  ctx.moveTo(x - w * 0.62, floorY - h);
  ctx.lineTo(x + 0.3, floorY - h - 1.9);
  ctx.lineTo(x + w * 0.62, floorY - h);
  ctx.lineTo(x + w * 0.56, floorY - h + 0.25);
  ctx.lineTo(x + 0.3, floorY - h - 1.55);
  ctx.lineTo(x - w * 0.56, floorY - h + 0.25);
  ctx.closePath();
  ctx.fill();

  // Warm illuminated judge window panes
  ctx.fillStyle = '#ffe496';
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(x - w * 0.4 + i * 1.32, floorY - h + 1.0, 0.96, 1.55);
  }
  // Tiny antenna & red warning beacon
  ctx.strokeStyle = '#6e84aa';
  ctx.lineWidth = 0.2;
  ctx.beginPath();
  ctx.moveTo(x + 0.3, floorY - h - 1.9);
  ctx.lineTo(x + 0.3, floorY - h - 4.0);
  ctx.stroke();
  const blink = reducedMotion || Math.sin(time * 3.5) > 0;
  ctx.fillStyle = blink ? '#f04e45' : '#642020';
  ctx.beginPath();
  ctx.arc(x + 0.3, floorY - h - 4.0, 0.26, 0, Math.PI * 2);
  ctx.fill();
}

function drawSkiPair(ctx: CanvasRenderingContext2D, len: number, angleA: number, angleB: number, spreadY: number): void {
  const half = len * 0.52;
  for (let i = 0; i < 2; i++) {
    ctx.save();
    ctx.translate(0, i === 0 ? -spreadY : spreadY * 0.4);
    ctx.rotate(i === 0 ? angleA : angleB);
    ctx.fillStyle = i === 0 ? '#dfb02e' : '#f5c136';
    ctx.beginPath();
    ctx.moveTo(-half, -0.055);
    ctx.lineTo(half * 0.92, -0.055);
    ctx.quadraticCurveTo(half * 1.06, -0.08, half * 1.1, -0.2);
    ctx.lineTo(half * 1.04, -0.24);
    ctx.quadraticCurveTo(half * 0.96, -0.01, half * 0.9, 0.055);
    ctx.lineTo(-half, 0.055);
    ctx.closePath();
    ctx.fill();
    // Dark tip & binding plate
    ctx.fillStyle = '#18243b';
    ctx.fillRect(-0.22, -0.06, 0.44, 0.12);
    ctx.fillRect(half * 0.85, -0.07, 0.18, 0.13);
    ctx.restore();
  }
}

function drawScarf(ctx: CanvasRenderingContext2D, sx: number, sy: number, wind: number, speed: number, time: number, reducedMotion: boolean): void {
  const flutter = reducedMotion ? 0.15 : Math.sin(time * (8 + speed * 0.35)) * 0.22;
  const tailLen = clamp(0.45 + speed * 0.035 - wind * 0.04, 0.35, 1.3);
  ctx.strokeStyle = '#f5c136';
  ctx.lineWidth = 0.14;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.quadraticCurveTo(sx - tailLen * 0.5, sy + flutter, sx - tailLen, sy - flutter * 0.7);
  ctx.stroke();
}

function drawJumper(
  ctx: CanvasRenderingContext2D,
  state: BigHillState,
  hill: HillConfig,
  camZoom: number,
  wind: number,
  reducedMotion: boolean,
): void {
  // Keep jumper crisp and readable across K90, K120, K185 & phone widths
  const scale = clamp(14.5 / Math.max(camZoom, 4), 1.0, 2.05);

  ctx.save();
  ctx.translate(state.x, state.y);
  ctx.scale(scale, scale);

  if (state.phase === 'gate') {
    // Perched on gate bar, skis angled downward along track
    const rampAng = Math.atan(hillSlope(hill, state.x));
    ctx.save();
    ctx.translate(0.18, -0.45);
    drawSkiPair(ctx, 2.35, rampAng + 0.12, rampAng + 0.14, 0.05);
    ctx.restore();

    // Boots & legs dangling forward
    ctx.strokeStyle = '#18243b';
    ctx.lineWidth = 0.22;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-0.08, -0.82);
    ctx.lineTo(0.28, -0.68);
    ctx.lineTo(0.2, -0.25);
    ctx.stroke();

    // Red-and-navy racing suit torso
    ctx.strokeStyle = '#d93732';
    ctx.lineWidth = 0.32;
    ctx.beginPath();
    ctx.moveTo(-0.08, -0.84);
    ctx.lineTo(-0.02, -1.36);
    ctx.stroke();

    // Arms gripping gate bar
    ctx.strokeStyle = '#1c3158';
    ctx.lineWidth = 0.18;
    ctx.beginPath();
    ctx.moveTo(-0.02, -1.28);
    ctx.lineTo(0.2, -1.04);
    ctx.stroke();

    drawScarf(ctx, -0.05, -1.4, wind, 2, state.time, reducedMotion);

    // White helmet + dark goggles
    ctx.fillStyle = '#f3f7fc';
    ctx.beginPath();
    ctx.arc(0.02, -1.56, 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#141f33';
    ctx.fillRect(0.08, -1.62, 0.15, 0.11);
    ctx.restore();
    return;
  }

  if (state.phase === 'inrun') {
    const slopeAng = Math.atan(hillSlope(hill, state.x));
    ctx.rotate(slopeAng);

    drawSkiPair(ctx, 2.45, 0, 0, 0.02);

    // Aerodynamic egg crouch
    ctx.strokeStyle = '#18243b';
    ctx.lineWidth = 0.22;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0.05, -0.08);
    ctx.lineTo(0.26, -0.45);
    ctx.lineTo(-0.22, -0.62);
    ctx.stroke();

    // Torso tucked nearly parallel to skis
    ctx.strokeStyle = '#d93732';
    ctx.lineWidth = 0.32;
    ctx.beginPath();
    ctx.moveTo(-0.22, -0.62);
    ctx.lineTo(0.32, -0.74);
    ctx.stroke();

    // Tucked arms
    ctx.strokeStyle = '#1c3158';
    ctx.lineWidth = 0.17;
    ctx.beginPath();
    ctx.moveTo(0.25, -0.72);
    ctx.lineTo(-0.18, -0.52);
    ctx.stroke();

    drawScarf(ctx, 0.28, -0.75, wind, state.speed, state.time, reducedMotion);

    // White helmet + goggles
    ctx.fillStyle = '#f3f7fc';
    ctx.beginPath();
    ctx.arc(0.46, -0.78, 0.21, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#141f33';
    ctx.fillRect(0.52, -0.83, 0.15, 0.1);
    ctx.restore();
    return;
  }

  if (state.phase === 'flight') {
    // Subtle visual lean-arc indicator beside the jumper
    if (state.flightT > 0.08) {
      const vrx = Math.max(4, state.vx + wind * 0.35);
      const gamma = Math.atan2(state.vy, vrx);
      const optBody = clamp(gamma - 0.56, -0.85, 0.65);
      const arcR = 2.05;
      ctx.save();
      ctx.strokeStyle = 'rgba(202, 219, 240, 0.24)';
      ctx.lineWidth = 0.1;
      ctx.beginPath();
      ctx.arc(0, 0, arcR, -0.85, 0.65);
      ctx.stroke();

      // Optimal lift zone highlight arc
      ctx.strokeStyle = 'rgba(110, 227, 181, 0.52)';
      ctx.lineWidth = 0.16;
      ctx.beginPath();
      ctx.arc(0, 0, arcR, optBody - 0.16, optBody + 0.16);
      ctx.stroke();

      // Current body angle tick
      const tickX = Math.cos(state.bodyAngle) * arcR;
      const tickY = Math.sin(state.bodyAngle) * arcR;
      ctx.fillStyle = Math.abs(state.bodyAngle - optBody) <= 0.18 ? '#6ee3b5' : '#f5c136';
      ctx.beginPath();
      ctx.arc(tickX, tickY, 0.18, 0, Math.PI * 2);
      ctx.fill();

      // Lean direction chevron when actively leaning
      if (Math.abs(state.leanInput) > 0.12) {
        const dirAng = state.bodyAngle + (state.leanInput > 0 ? 0.26 : -0.26);
        ctx.fillStyle = '#ffe496';
        ctx.beginPath();
        ctx.arc(Math.cos(dirAng) * (arcR + 0.28), Math.sin(dirAng) * (arcR + 0.28), 0.11, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.rotate(state.bodyAngle);

    if (state.landingState === 'telemark') {
      // Skis leveled slightly for landing contact, staggered telemark crouch
      drawSkiPair(ctx, 2.45, 0.14, 0.18, 0.06);

      // Front knee bent forward, back knee dropped
      ctx.strokeStyle = '#18243b';
      ctx.lineWidth = 0.21;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0.28, -0.04);
      ctx.lineTo(0.45, -0.44);
      ctx.lineTo(0.05, -0.66);
      ctx.moveTo(-0.32, -0.02);
      ctx.lineTo(-0.18, -0.36);
      ctx.lineTo(0.05, -0.66);
      ctx.stroke();

      // Upright-ish balanced torso
      ctx.strokeStyle = '#d93732';
      ctx.lineWidth = 0.31;
      ctx.beginPath();
      ctx.moveTo(0.05, -0.66);
      ctx.lineTo(0.24, -1.2);
      ctx.stroke();

      // Arms out wide for telemark balance
      ctx.strokeStyle = '#1c3158';
      ctx.lineWidth = 0.17;
      ctx.beginPath();
      ctx.moveTo(0.2, -1.12);
      ctx.lineTo(0.68, -1.28);
      ctx.moveTo(0.2, -1.12);
      ctx.lineTo(-0.36, -1.22);
      ctx.stroke();

      drawScarf(ctx, 0.2, -1.24, wind, state.speed, state.time, reducedMotion);

      ctx.fillStyle = '#f3f7fc';
      ctx.beginPath();
      ctx.arc(0.32, -1.4, 0.21, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#141f33';
      ctx.fillRect(0.38, -1.46, 0.15, 0.1);
    } else {
      // Dramatic V-style glide: skis slightly below body, fanned visibly
      drawSkiPair(ctx, 2.55, 0.04, 0.16, 0.13);

      // Extended legs swept back
      ctx.strokeStyle = '#18243b';
      ctx.lineWidth = 0.22;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-0.16, -0.14);
      ctx.lineTo(0.18, -0.36);
      ctx.stroke();

      // Leaned-forward red racing torso
      ctx.strokeStyle = '#d93732';
      ctx.lineWidth = 0.31;
      ctx.beginPath();
      ctx.moveTo(0.18, -0.36);
      ctx.lineTo(0.84, -0.52);
      ctx.stroke();

      // Arms swept cleanly along hips
      ctx.strokeStyle = '#1c3158';
      ctx.lineWidth = 0.16;
      ctx.beginPath();
      ctx.moveTo(0.7, -0.49);
      ctx.lineTo(0.16, -0.25);
      ctx.stroke();

      drawScarf(ctx, 0.76, -0.52, wind, state.speed, state.time, reducedMotion);

      // White helmet + dark goggles
      ctx.fillStyle = '#f3f7fc';
      ctx.beginPath();
      ctx.arc(0.98, -0.56, 0.21, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#141f33';
      ctx.fillRect(1.04, -0.61, 0.14, 0.1);
    }
    ctx.restore();
    return;
  }

  // 'outrun' / 'result' / 'standings'
  const slopeAng = Math.atan(hillSlope(hill, state.x));
  ctx.rotate(slopeAng);

  if (state.landingResult === 'fall') {
    // Comical tumbling roll with splayed limbs & crossed skis
    ctx.translate(0, -0.55);
    ctx.rotate(reducedMotion ? 0.6 : state.outrunT * 10.5);
    drawSkiPair(ctx, 2.2, -0.55, 0.75, 0.15);

    ctx.strokeStyle = '#18243b';
    ctx.lineWidth = 0.21;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-0.4, 0.35);
    ctx.lineTo(0, 0);
    ctx.lineTo(0.45, 0.25);
    ctx.stroke();

    ctx.strokeStyle = '#d93732';
    ctx.lineWidth = 0.3;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0.05, -0.55);
    ctx.stroke();

    ctx.strokeStyle = '#1c3158';
    ctx.lineWidth = 0.16;
    ctx.beginPath();
    ctx.moveTo(-0.45, -0.45);
    ctx.lineTo(0.05, -0.45);
    ctx.lineTo(0.48, -0.75);
    ctx.stroke();

    ctx.fillStyle = '#f3f7fc';
    ctx.beginPath();
    ctx.arc(0.08, -0.74, 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  // Clean outrun glide — triumphant raised arms if clean telemark past K-point
  drawSkiPair(ctx, 2.45, 0, 0, 0.03);
  const farClean =
    state.landingResult === 'telemark' &&
    state.x >= xAtDistance(hill, hill.kPoint) - 1;

  ctx.strokeStyle = '#18243b';
  ctx.lineWidth = 0.22;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-0.1, -0.08);
  ctx.lineTo(0.05, -0.5);
  ctx.lineTo(-0.04, -0.82);
  ctx.stroke();

  ctx.strokeStyle = '#d93732';
  ctx.lineWidth = 0.31;
  ctx.beginPath();
  ctx.moveTo(-0.04, -0.82);
  ctx.lineTo(0.04, -1.38);
  ctx.stroke();

  ctx.strokeStyle = '#1c3158';
  ctx.lineWidth = 0.17;
  ctx.beginPath();
  if (farClean) {
    ctx.moveTo(0.02, -1.3);
    ctx.lineTo(-0.34, -1.82);
    ctx.moveTo(0.04, -1.3);
    ctx.lineTo(0.42, -1.82);
  } else {
    ctx.moveTo(0.03, -1.28);
    ctx.lineTo(0.42, -1.16);
    ctx.moveTo(0.03, -1.28);
    ctx.lineTo(-0.32, -1.14);
  }
  ctx.stroke();

  drawScarf(ctx, 0.02, -1.42, wind, state.speed, state.time, reducedMotion);

  ctx.fillStyle = '#f3f7fc';
  ctx.beginPath();
  ctx.arc(0.06, -1.58, 0.21, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#141f33';
  ctx.fillRect(0.12, -1.64, 0.15, 0.1);
  ctx.restore();
}

/* -------------------------------- component -------------------------------- */

interface HudSnapshot {
  phase: Phase;
  round: 1 | 2;
  hillId: HillId;
  competitionOver: boolean;
  windText: string;
  windDir: 'head' | 'tail' | 'calm';
  speedKmh: number;
  recordDist: number;
  recordHolder: string;
  lastJump: JumpResult | null;
  competitors: Competitor[];
  bestTotal: number;
  showFlightHint: boolean;
  liveNotice: string;
}

export default function BigHillApp({ windowId, focused }: AppProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const windFlagRef = useRef<HTMLCanvasElement>(null);

  const persistedRef = useRef<PersistedData | null>(null);
  if (!persistedRef.current) {
    persistedRef.current = loadPersisted();
  }

  const gameRef = useRef<BigHillState | null>(null);
  if (!gameRef.current) {
    gameRef.current = createCompetition('k90', undefined, persistedRef.current.records);
  }

  const bestTotalsRef = useRef<Partial<Record<HillId, number>>>(
    persistedRef.current.bestTotals ?? {},
  );

  // Reusable event buffer & zero-alloc scene pools
  const eventsRef = useRef<BigHillEvent[]>([]);
  const starsRef = useRef<Star[] | null>(null);
  if (!starsRef.current) starsRef.current = createStars();
  const snowRef = useRef<Snowflake[] | null>(null);
  if (!snowRef.current) snowRef.current = createSnowflakes();
  const particlesRef = useRef<SnowParticle[] | null>(null);
  if (!particlesRef.current) particlesRef.current = createParticlePool();
  const particleCursorRef = useRef(0);
  const crowdRef = useRef<Spectator[] | null>(null);
  if (!crowdRef.current) crowdRef.current = createCrowd();
  const pinesRef = useRef<PineSlot[] | null>(null);
  if (!pinesRef.current) pinesRef.current = createPines();
  const skyCacheRef = useRef<{ h: number; grad: CanvasGradient } | null>(null);

  // Camera & FX state
  const camRef = useRef({ x: -58, y: -34, zoom: 16, snapNext: true });
  const crowdExciteRef = useRef(0);
  const kCrossedRef = useRef(false);
  const sprayAccumRef = useRef(0);
  const lastHudTimeRef = useRef(0);
  const firstFlightHintRef = useRef(true);
  const landingSpotRef = useRef<{ x: number; y: number; distance: number } | null>(null);

  // Audio state
  const bedRef = useRef<NoiseBed | null>(null);
  const audioCancelsRef = useRef<Array<() => void>>([]);

  // Input state
  const keysRef = useRef({ left: false, right: false, up: false, down: false });
  const mouseRef = useRef({ anchorY: 0, active: false, lastY: 0 });
  const touchRef = useRef({
    pointerId: -1,
    startX: 0,
    startY: 0,
    isDrag: false,
    axis: 'none' as 'none' | 'x' | 'y',
  });

  const visible = useProgramVisible();
  const minimized = useOSStore((st) => st.windows[windowId]?.state === 'minimized');
  const { prefs, input } = useSystem();
  const touch = input === 'touch';
  const active = focused && visible && !minimized;
  const activeRef = useRef(active);
  activeRef.current = active;
  const mutedRef = useRef(prefs.muted);
  mutedRef.current = prefs.muted;

  const [hud, setHud] = useState<HudSnapshot>(() => {
    const s = gameRef.current!;
    const w = currentWind(s);
    const rec = s.records[s.hillId];
    return {
      phase: s.phase,
      round: s.round,
      hillId: s.hillId,
      competitionOver: s.competitionOver,
      windText: `${w >= 0 ? '+' : ''}${w.toFixed(1)} m/s`,
      windDir: Math.abs(w) < 0.25 ? 'calm' : w > 0 ? 'head' : 'tail',
      speedKmh: 0,
      recordDist: rec.distance,
      recordHolder: rec.holder,
      lastJump: s.lastJump,
      competitors: standingsFor(s).map((c) => ({ ...c })),
      bestTotal: bestTotalsRef.current[s.hillId] ?? 0,
      showFlightHint: firstFlightHintRef.current,
      liveNotice: 'Pine Ridge K90 ready. Drop in to start.',
    };
  });

  const stopAllAudio = useCallback(() => {
    if (bedRef.current) {
      bedRef.current.stop();
      bedRef.current = null;
    }
    const cancels = audioCancelsRef.current;
    for (let i = 0; i < cancels.length; i++) {
      cancels[i]();
    }
    cancels.length = 0;
  }, []);

  // Stop NoiseBed immediately on pause, mute, or unmount
  useEffect(() => {
    if (!active || prefs.muted) {
      stopAllAudio();
    }
  }, [active, prefs.muted, stopAllAudio]);

  useEffect(() => {
    return () => stopAllAudio();
  }, [stopAllAudio]);

  const spawnParticle = useCallback(
    (x: number, y: number, vx: number, vy: number, r: number, maxLife: number) => {
      const pool = particlesRef.current!;
      const idx = particleCursorRef.current;
      particleCursorRef.current = (idx + 1) % PARTICLE_MAX;
      const p = pool[idx];
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = vx;
      p.vy = vy;
      p.r = r;
      p.life = maxLife;
      p.maxLife = maxLife;
    },
    [],
  );

  const playEventsAudio = useCallback(
    (events: readonly BigHillEvent[], hill: HillConfig) => {
      if (mutedRef.current || !activeRef.current) return;
      const cancels = audioCancelsRef.current;
      for (let i = 0; i < events.length; i++) {
        const e = events[i];
        switch (e.type) {
          case 'gate_drop':
            cancels.push(tone(0, 290, 0.045, 0.075, 'triangle'));
            cancels.push(tone(0.02, 185, 0.055, 0.055, 'square'));
            break;
          case 'takeoff': {
            const bright = e.timing === 'perfect';
            cancels.push(
              sweep(0, bright ? 240 : 180, bright ? 540 : 370, 0.11, bright ? 0.1 : 0.075, 'triangle'),
            );
            cancels.push(
              noise(0, 0.08, bright ? 0.075 : 0.05, bright ? 1850 : 1200, 'bandpass', 1.4),
            );
            if (bright) {
              cancels.push(tone(0.02, 740, 0.12, 0.045, 'sine'));
            }
            break;
          }
          case 'telemark_prep':
            cancels.push(noise(0, 0.05, 0.04, 1500, 'bandpass', 2.0));
            cancels.push(tone(0, 320, 0.04, 0.032, 'triangle'));
            break;
          case 'land':
            if (e.landing === 'fall') {
              cancels.push(sweep(0, 140, 52, 0.24, 0.11, 'triangle'));
              cancels.push(noise(0, 0.34, 0.1, 520, 'lowpass', 0.9));
              cancels.push(noise(0.12, 0.26, 0.065, 420, 'lowpass', 1.1));
            } else {
              cancels.push(noise(0, 0.22, e.landing === 'telemark' ? 0.09 : 0.1, 680, 'lowpass', 1.1));
              cancels.push(noise(0.04, 0.28, 0.055, 1400, 'bandpass', 1.5));
              if (e.distance >= hill.kPoint) {
                cancels.push(noise(0.08, 0.95, 0.065, 860, 'bandpass', 1.1));
                cancels.push(noise(0.22, 1.05, 0.055, 1140, 'bandpass', 1.0));
                // 3-note alpine horn fanfare
                cancels.push(tone(0.12, 392.0, 0.22, 0.055, 'triangle'));
                cancels.push(tone(0.28, 493.88, 0.22, 0.055, 'triangle'));
                cancels.push(tone(0.44, 587.33, 0.42, 0.06, 'triangle'));
              }
            }
            break;
          case 'record':
            cancels.push(tone(0.62, 783.99, 0.55, 0.06, 'triangle'));
            cancels.push(tone(0.64, 587.33, 0.5, 0.04, 'sine'));
            break;
          case 'result':
          case 'standings':
          case 'round_start':
            break;
          default:
            break;
        }
      }
      if (cancels.length > 32) {
        cancels.splice(0, cancels.length - 16);
      }
    },
    [],
  );

  const syncHudSnapshot = useCallback((s: BigHillState, notice?: string) => {
    const w = currentWind(s);
    const rec = s.records[s.hillId];
    setHud((prev) => ({
      phase: s.phase,
      round: s.round,
      hillId: s.hillId,
      competitionOver: s.competitionOver,
      windText: `${w >= 0 ? '+' : ''}${w.toFixed(1)} m/s`,
      windDir: Math.abs(w) < 0.25 ? 'calm' : w > 0 ? 'head' : 'tail',
      speedKmh: s.phase === 'inrun' || s.phase === 'flight' || s.phase === 'outrun'
        ? Math.round(s.speed * 3.6)
        : 0,
      recordDist: rec.distance,
      recordHolder: rec.holder,
      lastJump: s.lastJump,
      competitors: standingsFor(s).map((c) => ({ ...c })),
      bestTotal: bestTotalsRef.current[s.hillId] ?? 0,
      showFlightHint: firstFlightHintRef.current && s.landingState === 'none',
      liveNotice: notice ?? prev.liveNotice,
    }));
  }, []);

  const processEvents = useCallback(
    (events: readonly BigHillEvent[]) => {
      if (events.length === 0) return;
      const s = gameRef.current!;
      const hill = getHill(s.hillId);
      playEventsAudio(events, hill);

      let notice: string | undefined;
      for (let i = 0; i < events.length; i++) {
        const e = events[i];
        switch (e.type) {
          case 'gate_drop':
            kCrossedRef.current = false;
            crowdExciteRef.current = 0;
            landingSpotRef.current = null;
            notice = 'Dropped in. Jump at the red lip.';
            break;
          case 'takeoff':
            mouseRef.current.anchorY = mouseRef.current.lastY;
            mouseRef.current.active = false;
            notice = `${formatTiming(e.timing)}.`;
            break;
          case 'telemark_prep':
            firstFlightHintRef.current = false;
            notice = 'Telemark landing prepared.';
            break;
          case 'land': {
            firstFlightHintRef.current = false;
            landingSpotRef.current = { x: e.x, y: e.y, distance: e.distance };
            const burst = e.landing === 'fall' ? 28 : 14;
            for (let k = 0; k < burst; k++) {
              const ang = -Math.PI * (0.15 + Math.random() * 0.7);
              const spd = (e.landing === 'fall' ? 5.5 : 3.5) + Math.random() * 5;
              spawnParticle(
                e.x,
                e.y - 0.15,
                Math.cos(ang) * spd + s.vx * 0.25,
                Math.sin(ang) * spd - 1.2,
                e.landing === 'fall' ? 0.28 + Math.random() * 0.24 : 0.18 + Math.random() * 0.16,
                0.55 + Math.random() * 0.4,
              );
            }
            if (e.landing === 'fall') {
              crowdExciteRef.current = 0;
            } else if (e.distance >= hill.kPoint) {
              crowdExciteRef.current = 1;
            }
            notice = `Landed ${e.distance.toFixed(1)} meters, ${formatLanding(e.landing)}.`;
            break;
          }
          case 'record':
            savePersisted(s.records, bestTotalsRef.current);
            notice = `New hill record: ${e.distance.toFixed(1)} meters.`;
            break;
          case 'result':
            notice = `Round ${e.round}: ${e.jump.distance.toFixed(1)} meters, ${e.jump.totalPoints.toFixed(1)} points, rank ${e.rank}.`;
            break;
          case 'standings':
            if (e.round === 2) {
              const player = s.competitors.find((c) => c.isPlayer);
              if (player) {
                const prevBest = bestTotalsRef.current[s.hillId] ?? 0;
                if (player.totalPoints > prevBest) {
                  bestTotalsRef.current[s.hillId] = player.totalPoints;
                  savePersisted(s.records, bestTotalsRef.current);
                }
              }
            }
            notice = e.round === 2 ? `Final rank ${e.rank} of 9.` : `Round 1 standings, rank ${e.rank} of 9.`;
            break;
          case 'round_start':
            kCrossedRef.current = false;
            crowdExciteRef.current = 0;
            landingSpotRef.current = null;
            camRef.current.snapNext = true;
            notice = 'Round 2 ready at the gate.';
            break;
          default:
            break;
        }
      }
      syncHudSnapshot(s, notice);
    },
    [playEventsAudio, spawnParticle, syncHudSnapshot],
  );

  const triggerPrimaryAction = useCallback(() => {
    const s = gameRef.current!;
    if (!activeRef.current) return;
    const ev = eventsRef.current;
    ev.length = 0;

    if (s.phase === 'result') {
      nextRound(s, ev);
      processEvents(ev);
      return;
    }
    if (s.phase === 'standings') {
      if (s.round === 1) {
        nextRound(s, ev);
        processEvents(ev);
      } else {
        restartCompetition(s);
        kCrossedRef.current = false;
        crowdExciteRef.current = 0;
        landingSpotRef.current = null;
        camRef.current.snapNext = true;
        syncHudSnapshot(s, `${getHill(s.hillId).name} restarted.`);
      }
      return;
    }
    if (pressAction(s, ev)) {
      processEvents(ev);
    }
  }, [processEvents, syncHudSnapshot]);

  const handleRestart = useCallback(() => {
    const s = gameRef.current!;
    stopAllAudio();
    touchRef.current.pointerId = -1;
    mouseRef.current.active = false;
    restartCompetition(s);
    kCrossedRef.current = false;
    crowdExciteRef.current = 0;
    landingSpotRef.current = null;
    camRef.current.snapNext = true;
    const pool = particlesRef.current!;
    for (let i = 0; i < PARTICLE_MAX; i++) pool[i].active = false;
    syncHudSnapshot(s, `${getHill(s.hillId).name} restarted.`);
    canvasRef.current?.focus({ preventScroll: true });
  }, [stopAllAudio, syncHudSnapshot]);

  const handleSelectHill = useCallback(
    (id: HillId) => {
      const s = gameRef.current!;
      if (s.hillId === id && s.phase === 'gate' && s.round === 1) {
        canvasRef.current?.focus({ preventScroll: true });
        return;
      }
      stopAllAudio();
      touchRef.current.pointerId = -1;
      mouseRef.current.active = false;
      selectHill(s, id);
      kCrossedRef.current = false;
      crowdExciteRef.current = 0;
      landingSpotRef.current = null;
      camRef.current.snapNext = true;
      const pool = particlesRef.current!;
      for (let i = 0; i < PARTICLE_MAX; i++) pool[i].active = false;
      syncHudSnapshot(s, `${getHill(id).name} selected. Drop in to start.`);
      canvasRef.current?.focus({ preventScroll: true });
    },
    [stopAllAudio, syncHudSnapshot],
  );

  // Keyboard listener (active window only)
  useEffect(() => {
    if (!active) {
      keysRef.current = { left: false, right: false, up: false, down: false };
      mouseRef.current.active = false;
      touchRef.current.pointerId = -1;
      setLean(gameRef.current!, 0);
      return;
    }
    canvasRef.current?.focus({ preventScroll: true });

    const syncKeyLean = () => {
      const k = keysRef.current;
      const back = k.left || k.up;
      const fwd = k.right || k.down;
      setLean(gameRef.current!, (fwd ? 1 : 0) - (back ? 1 : 0));
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!ownsShortcut(e, canvasRef.current) || e.ctrlKey || e.metaKey) return;
      if (e.code === 'Space' || e.key === ' ' || e.key === 'Enter') {
        if (!e.repeat) triggerPrimaryAction();
        e.preventDefault();
        return;
      }
      if (e.code === 'KeyR' || e.key === 'r' || e.key === 'R') {
        if (!e.repeat) handleRestart();
        e.preventDefault();
        return;
      }
      if (e.key === 'ArrowLeft') {
        keysRef.current.left = true;
        mouseRef.current.active = false;
        syncKeyLean();
        e.preventDefault();
      } else if (e.key === 'ArrowRight') {
        keysRef.current.right = true;
        mouseRef.current.active = false;
        syncKeyLean();
        e.preventDefault();
      } else if (e.key === 'ArrowUp') {
        keysRef.current.up = true;
        mouseRef.current.active = false;
        syncKeyLean();
        e.preventDefault();
      } else if (e.key === 'ArrowDown') {
        keysRef.current.down = true;
        mouseRef.current.active = false;
        syncKeyLean();
        e.preventDefault();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      let changed = false;
      if (e.key === 'ArrowLeft') {
        keysRef.current.left = false;
        changed = true;
      } else if (e.key === 'ArrowRight') {
        keysRef.current.right = false;
        changed = true;
      } else if (e.key === 'ArrowUp') {
        keysRef.current.up = false;
        changed = true;
      } else if (e.key === 'ArrowDown') {
        keysRef.current.down = false;
        changed = true;
      }
      if (changed) syncKeyLean();
    };

    const onBlur = () => {
      keysRef.current = { left: false, right: false, up: false, down: false };
      setLean(gameRef.current!, 0);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [active, triggerPrimaryAction, handleRestart]);

  // Pointer & touch handlers (14px drag threshold on touch; smooth relative Y mouse lean)
  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      e.currentTarget.focus({ preventScroll: true });
      if (!activeRef.current) return;

      if (e.pointerType === 'mouse') {
        if (e.button !== 0) return;
        mouseRef.current.lastY = e.clientY;
        mouseRef.current.anchorY = e.clientY;
        triggerPrimaryAction();
        return;
      }

      // Keep the leaning finger in control. A second finger can prepare a landing.
      if (touchRef.current.pointerId !== -1) {
        if (gameRef.current!.phase === 'flight') triggerPrimaryAction();
        return;
      }
      e.currentTarget.setPointerCapture(e.pointerId);
      // The take-off counts from the press, not from lifting the finger, and the same finger can lean right away.
      const takeOff = gameRef.current!.phase === 'inrun';
      touchRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        isDrag: takeOff,
        axis: takeOff ? 'y' : 'none',
      };
      if (takeOff) triggerPrimaryAction();
    },
    [triggerPrimaryAction],
  );

  const onPointerMove = useCallback((e: ReactPointerEvent<HTMLCanvasElement>) => {
    const s = gameRef.current!;
    if (!activeRef.current) return;

    if (e.pointerType === 'mouse') {
      mouseRef.current.lastY = e.clientY;
      if (s.phase !== 'flight') return;
      if (!mouseRef.current.active) {
        mouseRef.current.anchorY = e.clientY;
        mouseRef.current.active = true;
        return;
      }
      const ch = e.currentTarget.clientHeight || 400;
      const range = Math.max(60, ch * 0.22);
      let dy = e.clientY - mouseRef.current.anchorY;
      if (dy > range) {
        mouseRef.current.anchorY = e.clientY - range;
        dy = range;
      } else if (dy < -range) {
        mouseRef.current.anchorY = e.clientY + range;
        dy = -range;
      }
      setLean(s, clamp(dy / range, -1, 1));
      return;
    }

    const tr = touchRef.current;
    if (tr.pointerId !== e.pointerId) return;
    const dx = e.clientX - tr.startX;
    const dy = e.clientY - tr.startY;
    if (!tr.isDrag) {
      if (Math.hypot(dx, dy) < 14) return;
      tr.isDrag = true;
      tr.axis = Math.abs(dy) >= Math.abs(dx) ? 'y' : 'x';
    }
    if (s.phase === 'flight') {
      const range = 64;
      const delta = tr.axis === 'y' ? dy : dx;
      setLean(s, clamp(delta / range, -1, 1));
    }
  }, []);

  const onPointerUpOrCancel = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      if (e.pointerType === 'mouse') return;
      const tr = touchRef.current;
      if (tr.pointerId !== e.pointerId) return;
      tr.pointerId = -1;
      if (tr.isDrag) {
        setLean(gameRef.current!, 0);
      } else if (e.type === 'pointerup') {
        triggerPrimaryAction();
      }
    },
    [triggerPrimaryAction],
  );

  // Canvas scene renderer (zero per-frame allocations)
  const drawScene = useCallback(
    (s: BigHillState) => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;

      const dpr = canvasDpr(canvas);
      const cw = canvas.clientWidth;
      const ch = canvas.clientHeight;
      if (cw <= 0 || ch <= 0) return;

      const pw = Math.round(cw * dpr);
      const ph = Math.round(ch * dpr);
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }

      const hill = getHill(s.hillId);
      const wind = currentWind(s);
      const cam = camRef.current;
      const reduced = prefs.reducedMotion;

      // Sky background (#0c1830 top -> #172c52 horizon)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!skyCacheRef.current || skyCacheRef.current.h !== ch) {
        const g = ctx.createLinearGradient(0, 0, 0, ch);
        g.addColorStop(0, '#0c1830');
        g.addColorStop(1, '#172c52');
        skyCacheRef.current = { h: ch, grad: g };
      }
      ctx.fillStyle = skyCacheRef.current.grad;
      ctx.fillRect(0, 0, cw, ch);

      // Stars
      const stars = starsRef.current!;
      for (let i = 0; i < STAR_COUNT; i++) {
        const st = stars[i];
        const sx = ((st.nx * cw - cam.x * 0.45) % cw + cw) % cw;
        const sy = st.ny * ch;
        const tw = reduced ? 0.55 : 0.38 + 0.35 * Math.sin(s.time * 2.1 + st.phase);
        ctx.fillStyle = `rgba(232, 242, 255, ${tw})`;
        ctx.fillRect(sx, sy, st.r, st.r);
      }

      // Distant alpine peak silhouettes
      drawAlpineRidge(ctx, RIDGE_FAR, cw, ch * 0.78, ch * 0.28, cam.x * 0.9, '#132445');
      drawAlpineRidge(ctx, RIDGE_MID, cw, ch * 0.84, ch * 0.22, cam.x * 1.6, '#1a3159');

      // World space camera transform (meters -> CSS px)
      ctx.save();
      ctx.translate(cw * 0.5, ch * 0.5);
      ctx.scale(cam.zoom, cam.zoom);
      ctx.translate(-cam.x, -cam.y);

      const viewLeft = cam.x - (cw * 0.5) / cam.zoom - 12;
      const viewRight = cam.x + (cw * 0.5) / cam.zoom + 12;
      const viewBottom = cam.y + (ch * 0.5) / cam.zoom + 14;
      const xEnd = xAtDistance(hill, hill.hs * 1.38) + 32;

      // Dark pine silhouettes flanking upper hill behind track
      const pines = pinesRef.current!;
      const pineStart = -hill.inrunLen + 4;
      const pineSpan = xEnd - 12 - pineStart;
      for (let i = 0; i < PINE_COUNT; i++) {
        const p = pines[i];
        const px = pineStart + p.t * pineSpan;
        if (px < viewLeft || px > viewRight) continue;
        const py = px < 0 ? mountainUnderInrun(hill, px) + 0.4 : hillY(hill, px) + 0.2;
        drawPine(ctx, px, py, p.scale, p.dark);
      }

      // Mountain flank under inrun (for x < 0)
      ctx.fillStyle = '#11203b';
      ctx.beginPath();
      ctx.moveTo(-hill.inrunLen - 25, mountainUnderInrun(hill, -hill.inrunLen - 25));
      ctx.lineTo(0, mountainUnderInrun(hill, 0));
      ctx.lineTo(0, viewBottom);
      ctx.lineTo(-hill.inrunLen - 25, viewBottom);
      ctx.closePath();
      ctx.fill();

      // Wooden & steel in-run trestle/scaffold beneath ramp (x < 0)
      const bentStep = hill.id === 'k185' ? 7 : 5.5;
      ctx.strokeStyle = '#4e3b2d';
      ctx.lineWidth = 0.28;
      ctx.beginPath();
      for (let bx = -hill.inrunLen + 2; bx <= -2; bx += bentStep) {
        const topY = hillY(hill, bx);
        const botY = mountainUnderInrun(hill, bx);
        ctx.moveTo(bx, topY);
        ctx.lineTo(bx, botY);
        const nextBx = Math.min(-0.8, bx + bentStep);
        const nextTop = hillY(hill, nextBx);
        const nextBot = mountainUnderInrun(hill, nextBx);
        ctx.moveTo(bx, topY);
        ctx.lineTo(nextBx, nextBot);
        ctx.moveTo(bx, botY);
        ctx.lineTo(nextBx, nextTop);
      }
      ctx.stroke();

      // In-run deck beam
      ctx.strokeStyle = '#684f3b';
      ctx.lineWidth = 0.72;
      ctx.beginPath();
      for (let x = -hill.inrunLen; x <= 0; x += 2) {
        const y = hillY(hill, x) + 0.35;
        if (x === -hill.inrunLen) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Start gate tower & swinging start gate beam
      const gx = -hill.inrunLen;
      const gy = hillY(hill, gx);
      ctx.fillStyle = '#3c4f73';
      ctx.fillRect(gx - 2.2, gy - 4.2, 2.2, 4.4);
      ctx.fillStyle = '#e23e38';
      ctx.fillRect(gx - 1.9, gy - 3.9, 1.6, 0.7);
      // Gate bar
      ctx.strokeStyle = s.phase === 'gate' ? '#f5c136' : '#8ea6cf';
      ctx.lineWidth = 0.24;
      ctx.beginPath();
      ctx.moveTo(gx - 0.1, gy - 0.6);
      if (s.phase === 'gate') {
        ctx.lineTo(gx + 1.15, gy - 0.6);
      } else {
        ctx.lineTo(gx - 0.1, gy - 1.85);
      }
      ctx.stroke();

      // Judges' tower beside upper landing hill
      const jx = xAtDistance(hill, hill.kPoint * 0.36);
      drawJudgesTower(ctx, jx, hillY(hill, jx), s.time, reduced);

      // Landing hill snow body (#cadbf0 cool under-layer + #eef5fc bright snow slope)
      ctx.fillStyle = '#99b4d6';
      ctx.beginPath();
      ctx.moveTo(0, hill.tableDrop);
      for (let x = 2; x <= xEnd; x += 2) {
        ctx.lineTo(x, hillY(hill, x));
      }
      ctx.lineTo(xEnd, viewBottom);
      ctx.lineTo(0, viewBottom);
      ctx.closePath();
      ctx.fill();

      // Cool snow shadow under-layer (#cadbf0)
      ctx.fillStyle = '#cadbf0';
      ctx.beginPath();
      ctx.moveTo(0, hill.tableDrop);
      for (let x = 2; x <= xEnd; x += 2) {
        ctx.lineTo(x, hillY(hill, x));
      }
      ctx.lineTo(xEnd, hillY(hill, xEnd) + 4.4);
      for (let x = xEnd; x >= 0; x -= 4) {
        ctx.lineTo(x, hillY(hill, x) + 4.4);
      }
      ctx.closePath();
      ctx.fill();

      // Crisp bright floodlit snow slope (#eef5fc)
      ctx.fillStyle = '#eef5fc';
      ctx.beginPath();
      ctx.moveTo(0, hill.tableDrop);
      for (let x = 2; x <= xEnd; x += 2) {
        ctx.lineTo(x, hillY(hill, x));
      }
      ctx.lineTo(xEnd, hillY(hill, xEnd) + 1.1);
      for (let x = xEnd; x >= 0; x -= 4) {
        ctx.lineTo(x, hillY(hill, x) + 1.1);
      }
      ctx.closePath();
      ctx.fill();

      // Inrun ice track snow strip
      ctx.strokeStyle = '#eef5fc';
      ctx.lineWidth = 0.42;
      ctx.beginPath();
      for (let x = -hill.inrunLen; x <= 0; x += 2) {
        const y = hillY(hill, x);
        if (x === -hill.inrunLen) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Red take-off lip stripe at x = 0
      ctx.strokeStyle = '#e23e38';
      ctx.lineWidth = 0.45;
      ctx.beginPath();
      ctx.moveTo(-2.4, hillY(hill, -2.4));
      ctx.lineTo(0, 0);
      ctx.lineTo(0, hill.tableDrop);
      ctx.stroke();

      // Takeoff wind pennant beside lip (x = -2.5)
      {
        const wx = -2.5;
        const wy = hillY(hill, wx);
        const poleTop = wy - 2.35;
        ctx.strokeStyle = '#8da7cf';
        ctx.lineWidth = 0.14;
        ctx.beginPath();
        ctx.moveTo(wx, wy);
        ctx.lineTo(wx, poleTop);
        ctx.stroke();

        const absW = Math.abs(wind);
        const dir = wind >= 0 ? -1 : 1;
        const reach = clamp(0.45 + absW * 0.42, 0.45, 1.8);
        const droop = clamp(0.75 - absW * 0.22, 0.08, 0.75);
        const wave = reduced ? 0 : Math.sin(s.time * (4.2 + absW * 2.4)) * (0.1 + absW * 0.06);
        ctx.fillStyle = wind >= 0 ? '#6ee3b5' : '#f4b362';
        ctx.beginPath();
        ctx.moveTo(wx, poleTop + 0.05);
        ctx.quadraticCurveTo(
          wx + dir * reach * 0.55,
          poleTop + 0.12 + droop * 0.35 + wave * 0.5,
          wx + dir * reach,
          poleTop + 0.18 + droop + wave,
        );
        ctx.lineTo(wx + dir * reach, poleTop + 0.48 + droop + wave);
        ctx.quadraticCurveTo(
          wx + dir * reach * 0.5,
          poleTop + 0.52 + droop * 0.35 + wave * 0.4,
          wx,
          poleTop + 0.62,
        );
        ctx.closePath();
        ctx.fill();
      }

      // Distance markers every 10m + tiny spruce-twig ticks
      const maxMark = Math.floor((hill.hs * 1.25) / 10) * 10;
      const ls = clamp(11.5 / cam.zoom, 0.95, 1.85);
      ctx.font = `700 ${ls}px ${FONT}`;
      ctx.textAlign = 'center';
      for (let d = 20; d <= maxMark; d += 10) {
        const mx = xAtDistance(hill, d);
        if (mx < viewLeft || mx > viewRight) continue;
        const my = hillY(hill, mx);
        const sl = hillSlope(hill, mx);
        // Tiny green spruce-twig ticks
        ctx.strokeStyle = '#2d7a4b';
        ctx.lineWidth = 0.16;
        ctx.beginPath();
        ctx.moveTo(mx - 0.35, my + 0.35);
        ctx.lineTo(mx, my + 0.08);
        ctx.lineTo(mx + 0.35, my + 0.35 + sl * 0.2);
        ctx.stroke();

        if (d % 20 === 0) {
          // Green/white distance board
          ctx.fillStyle = '#21693e';
          ctx.fillRect(mx - 0.12 * ls, my - 1.45 * ls, 0.24 * ls, 1.45 * ls);
          ctx.fillStyle = '#eef5fc';
          ctx.fillRect(mx - 1.05 * ls, my - 2.4 * ls, 2.1 * ls, 1.22 * ls);
          ctx.fillStyle = '#184b2c';
          ctx.fillText(String(d), mx, my - 1.42 * ls);
        }
      }

      // Bold RED K-point line (K90 / K120 / K185)
      const kx = xAtDistance(hill, hill.kPoint);
      const ky = hillY(hill, kx);
      ctx.strokeStyle = '#df3535';
      ctx.lineWidth = 0.52;
      ctx.beginPath();
      ctx.moveTo(kx, ky);
      ctx.lineTo(kx - 1.2, ky + 3.6);
      ctx.stroke();
      ctx.fillStyle = '#df3535';
      ctx.fillRect(kx - 1.9 * ls, ky - 3.4 * ls, 3.8 * ls, 1.45 * ls);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`K${hill.kPoint}`, kx, ky - 2.3 * ls);

      // Bold BLUE HS line
      const hsx = xAtDistance(hill, hill.hs);
      const hsy = hillY(hill, hsx);
      ctx.strokeStyle = '#3b82f6';
      ctx.lineWidth = 0.5;
      ctx.beginPath();
      ctx.moveTo(hsx, hsy);
      ctx.lineTo(hsx - 1.2, hsy + 3.6);
      ctx.stroke();
      ctx.fillStyle = '#2563eb';
      ctx.fillRect(hsx - 2.25 * ls, hsy - 3.4 * ls, 4.5 * ls, 1.45 * ls);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`HS${hill.hs}`, hsx, hsy - 2.3 * ls);

      // Golden dashed HILL RECORD marker
      const rec = s.records[s.hillId];
      const rx = xAtDistance(hill, rec.distance);
      const ry = hillY(hill, rx);
      ctx.save();
      ctx.strokeStyle = '#f5c136';
      ctx.lineWidth = 0.42;
      ctx.setLineDash([0.55, 0.45]);
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 1.2, ry + 3.8);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = '#18243b';
      ctx.fillRect(rx - 2.8 * ls, ry - 5.0 * ls, 5.6 * ls, 1.45 * ls);
      ctx.strokeStyle = '#f5c136';
      ctx.lineWidth = 0.16;
      ctx.strokeRect(rx - 2.8 * ls, ry - 5.0 * ls, 5.6 * ls, 1.45 * ls);
      ctx.fillStyle = '#ffe48a';
      ctx.fillText(`REC ${rec.distance.toFixed(1)}`, rx, ry - 3.9 * ls);

      // In-world landing distance marker flag planted at touchdown spot during outrun
      const landSpot = landingSpotRef.current;
      if (landSpot && (s.phase === 'outrun' || s.phase === 'result')) {
        const lx = landSpot.x;
        const ly = landSpot.y;
        const poleH = 2.6 * ls;
        ctx.strokeStyle = '#eef5fc';
        ctx.lineWidth = 0.18 * ls;
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        ctx.lineTo(lx, ly - poleH);
        ctx.stroke();

        const tagW = 4.6 * ls;
        const tagH = 1.45 * ls;
        const tagX = lx + 0.12 * ls;
        const tagY = ly - poleH - 0.1 * ls;
        ctx.fillStyle = '#0d1a34';
        ctx.fillRect(tagX, tagY, tagW, tagH);
        ctx.strokeStyle = '#f5c136';
        ctx.lineWidth = 0.15 * ls;
        ctx.strokeRect(tagX, tagY, tagW, tagH);
        ctx.fillStyle = '#f5c136';
        ctx.fillText(`${landSpot.distance.toFixed(1)} m`, tagX + tagW * 0.5, tagY + 1.08 * ls);
      }

      ctx.textAlign = 'left';

      // Crowd fence & 56 spectators along outrun basin
      const crowdStart = xAtDistance(hill, hill.kPoint * 0.62);
      const crowdEnd = xAtDistance(hill, hill.hs * 1.28);
      const excite = crowdExciteRef.current;

      // Fence rail behind track
      ctx.strokeStyle = '#624833';
      ctx.lineWidth = 0.22;
      ctx.beginPath();
      for (let fx = crowdStart; fx <= crowdEnd; fx += 3) {
        const fy = hillY(hill, fx);
        if (fx === crowdStart) ctx.moveTo(fx, fy - 0.85);
        else ctx.lineTo(fx, fy - 0.85);
      }
      ctx.stroke();

      const crowd = crowdRef.current!;
      for (let i = 0; i < CROWD_COUNT; i++) {
        const sp = crowd[i];
        const sx = crowdStart + sp.t * (crowdEnd - crowdStart);
        if (sx < viewLeft || sx > viewRight) continue;
        const baseY = hillY(hill, sx) - 0.15;
        const hop =
          excite > 0.05 && !reduced
            ? Math.abs(Math.sin(s.time * 8.5 + sp.phase)) * 0.65 * excite
            : excite > 0.5
              ? 0.25
              : 0;
        const yFoot = baseY - hop;
        const headY = yFoot - sp.h;

        // Winter coat
        ctx.fillStyle = sp.coat;
        ctx.fillRect(sx - 0.24, headY + 0.35, 0.48, sp.h - 0.35);
        // Scarf
        ctx.fillStyle = sp.scarf;
        ctx.fillRect(sx - 0.2, headY + 0.32, 0.4, 0.14);
        // Head & colorful beanie
        ctx.fillStyle = '#e7c7b0';
        ctx.beginPath();
        ctx.arc(sx, headY + 0.16, 0.18, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = sp.hat;
        ctx.beginPath();
        ctx.arc(sx, headY + 0.1, 0.19, Math.PI, 0);
        ctx.fill();

        // Raised waving arms & pennants when jumper nears/passes K-point
        if (excite > 0.12) {
          const wave = reduced ? 0 : Math.sin(s.time * 10 + sp.phase) * 0.22 * excite;
          ctx.strokeStyle = sp.coat;
          ctx.lineWidth = 0.13;
          ctx.beginPath();
          ctx.moveTo(sx - 0.2, headY + 0.48);
          ctx.lineTo(sx - 0.42, headY - 0.15 * excite + wave);
          ctx.moveTo(sx + 0.2, headY + 0.48);
          ctx.lineTo(sx + 0.44, headY - 0.2 * excite - wave);
          ctx.stroke();

          if (sp.hasPennant) {
            const px = sx + 0.44;
            const py = headY - 0.2 * excite - wave;
            ctx.fillStyle = sp.pennant;
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(px + 0.55, py + 0.12);
            ctx.lineTo(px, py + 0.28);
            ctx.closePath();
            ctx.fill();
          }
        }
      }

      // Floodlight towers along inrun & landing slope
      const t1 = -hill.inrunLen * 0.52;
      const t2 = -8;
      const t3 = xAtDistance(hill, hill.kPoint * 0.46);
      const t4 = xAtDistance(hill, hill.kPoint * 0.94);
      const t5 = xAtDistance(hill, hill.hs * 1.15);
      drawFloodlightTower(ctx, t1, mountainUnderInrun(hill, t1) + 0.5, 28, true, hillY(hill, t1 + 14), t1 + 14);
      drawFloodlightTower(ctx, t2, mountainUnderInrun(hill, t2) + 0.5, 16, true, hillY(hill, 10), 10);
      drawFloodlightTower(ctx, t3, hillY(hill, t3), 16, true, hillY(hill, t3 + 16), t3 + 16);
      drawFloodlightTower(ctx, t4, hillY(hill, t4), 17, false, hillY(hill, t4 - 12), t4 - 12);
      drawFloodlightTower(ctx, t5, hillY(hill, t5), 16, false, hillY(hill, t5 - 14), t5 - 14);

      // Ski spray / landing snow puff particles
      const pool = particlesRef.current!;
      for (let i = 0; i < PARTICLE_MAX; i++) {
        const p = pool[i];
        if (!p.active) continue;
        const a = clamp(p.life / p.maxLife, 0, 1) * 0.85;
        ctx.fillStyle = `rgba(238, 245, 252, ${a})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Ski Jumper
      drawJumper(ctx, s, hill, cam.zoom, wind, reduced);

      ctx.restore();

      // Falling snow (screen space, 70 preallocated flakes drifting with live wind)
      const snow = snowRef.current!;
      for (let i = 0; i < SNOW_COUNT; i++) {
        const fl = snow[i];
        const x = fl.nx * cw;
        const y = fl.ny * ch;
        ctx.fillStyle = `rgba(238, 245, 252, ${fl.alpha})`;
        ctx.beginPath();
        ctx.arc(x, y, fl.r, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    [prefs.reducedMotion],
  );

  // Main fixed-step / smooth-render loop (paused completely when !active)
  useGameLoop(
    (dt) => {
      const s = gameRef.current!;
      const hill = getHill(s.hillId);
      const ev = eventsRef.current;
      ev.length = 0;

      step(s, dt, ev);
      if (ev.length > 0) {
        processEvents(ev);
      }

      const wind = currentWind(s);

      // Crowd excitement rises when jumper crosses K-point in flight
      if (s.phase === 'flight' && !kCrossedRef.current) {
        const kX = xAtDistance(hill, hill.kPoint);
        if (s.x >= kX) {
          kCrossedRef.current = true;
          crowdExciteRef.current = 0.85;
          if (!mutedRef.current && activeRef.current) {
            audioCancelsRef.current.push(noise(0, 0.85, 0.045, 920, 'bandpass', 1.2));
          }
        }
      }
      if (s.phase === 'flight' && kCrossedRef.current) {
        crowdExciteRef.current = Math.min(1, crowdExciteRef.current + dt * 1.4);
      }
      if (s.phase === 'flight' && firstFlightHintRef.current && s.flightT >= 1.3) {
        firstFlightHintRef.current = false;
        setHud((prev) => (prev.showFlightHint ? { ...prev, showFlightHint: false } : prev));
      }

      // Quiet continuous NoiseBed during inrun (track hiss) & flight (alpine wind)
      if (!mutedRef.current && activeRef.current) {
        if (s.phase === 'inrun') {
          if (!bedRef.current) bedRef.current = createNoiseBed(360, 1.8);
          const freq = 520 + s.speed * 34;
          const gain = clamp(0.008 + (s.speed / 28) * 0.025, 0.006, 0.035);
          bedRef.current.set(freq, gain);
        } else if (s.phase === 'flight') {
          if (!bedRef.current) bedRef.current = createNoiseBed(360, 1.8);
          const airSpd = Math.hypot(s.vx + wind * 0.35, s.vy);
          const freq = 230 + airSpd * 11 + clamp(wind * 18, -60, 80);
          const gain = clamp(0.011 + (airSpd / 32) * 0.022 + Math.abs(wind) * 0.002, 0.008, 0.042);
          bedRef.current.set(freq, gain);
        } else if (bedRef.current) {
          bedRef.current.stop();
          bedRef.current = null;
        }
      }

      // Spawn ski edge spray during inrun & outrun
      if (s.phase === 'inrun' && s.speed > 7) {
        sprayAccumRef.current += dt;
        if (sprayAccumRef.current >= 0.045) {
          sprayAccumRef.current = 0;
          spawnParticle(
            s.x - 0.8,
            s.y - 0.08,
            -s.speed * 0.14 - Math.random() * 1.2,
            -0.8 - Math.random() * 1.2,
            0.14 + Math.random() * 0.12,
            0.35,
          );
        }
      } else if (s.phase === 'outrun' && s.speed > 3.5) {
        sprayAccumRef.current += dt;
        if (sprayAccumRef.current >= 0.038) {
          sprayAccumRef.current = 0;
          spawnParticle(
            s.x - 0.6,
            s.y - 0.1,
            -s.speed * 0.18 + (Math.random() - 0.5) * 2,
            -1.4 - Math.random() * 1.8,
            0.18 + Math.random() * 0.18,
            0.45,
          );
        }
      }

      // Update particle pool in place
      const pool = particlesRef.current!;
      for (let i = 0; i < PARTICLE_MAX; i++) {
        const p = pool[i];
        if (!p.active) continue;
        p.vy += 6.5 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt;
        if (p.life <= 0) p.active = false;
      }

      // Update falling snow in place
      const snow = snowRef.current!;
      const snowScale = prefs.reducedMotion ? 0.08 : 1;
      const windDrift = (-wind * 0.025 - 0.015) * snowScale;
      for (let i = 0; i < SNOW_COUNT; i++) {
        const fl = snow[i];
        fl.nx += (windDrift + Math.sin(s.time * 1.3 + fl.phase) * 0.012 * snowScale) * dt;
        fl.ny += fl.vy * snowScale * dt;
        if (fl.nx < 0) fl.nx += 1;
        else if (fl.nx >= 1) fl.nx -= 1;
        if (fl.ny >= 1) {
          fl.ny -= 1;
        }
      }

      // Update camera target smoothly
      const canvas = canvasRef.current;
      const cw = canvas?.clientWidth || 640;
      const ch = canvas?.clientHeight || 420;
      let targetX = s.x + 8;
      let targetY = s.y + 4;
      let targetZoom = clamp(cw / 34, 6, 22);

      if (s.phase === 'gate') {
        targetX = s.x + 12;
        targetY = s.y + 6;
        targetZoom = clamp(Math.min(cw / 32, ch / 24), 7, 22);
      } else if (s.phase === 'inrun') {
        targetX = s.x + 11;
        targetY = s.y + 5.5;
        targetZoom = clamp(Math.min(cw / 36, ch / 26), 6.5, 19);
      } else if (s.phase === 'flight') {
        const lookAheadX = Math.max(
          s.x + 20,
          Math.min(xAtDistance(hill, hill.hs * 1.06), s.x + 38),
        );
        const groundHere = hillY(hill, Math.max(0, s.x));
        const groundAhead = hillY(hill, lookAheadX);
        const minX = s.x - 14;
        const maxX = Math.max(s.x + 36, lookAheadX + 10);
        const minY = s.y - 11;
        const maxY = Math.max(s.y + 14, groundHere + 8, groundAhead + 6);
        targetX = (minX + maxX) * 0.5;
        targetY = (minY + maxY) * 0.5;
        const zX = cw / Math.max(18, maxX - minX);
        const zY = ch / Math.max(16, maxY - minY);
        targetZoom = clamp(Math.min(zX, zY), 3.4, 15);
      } else {
        targetX = s.x + 2;
        targetY = s.y - 2.5;
        targetZoom = clamp(Math.min(cw / 38, ch / 26), 5.5, 16);
      }

      const cam = camRef.current;
      if (cam.snapNext) {
        cam.x = targetX;
        cam.y = targetY;
        cam.zoom = targetZoom;
        cam.snapNext = false;
      } else {
        const posLerp = 1 - Math.exp(-(prefs.reducedMotion ? 3.2 : 6.0) * dt);
        const zoomLerp = 1 - Math.exp(-(prefs.reducedMotion ? 2.6 : 4.2) * dt);
        cam.x += (targetX - cam.x) * posLerp;
        cam.y += (targetY - cam.y) * posLerp;
        cam.zoom += (targetZoom - cam.zoom) * zoomLerp;
      }

      drawScene(s);
      drawWindFlagCanvas(windFlagRef.current, wind, s.time, prefs.reducedMotion);

      // Throttled HUD readout refresh (wind & speed)
      if (s.time - lastHudTimeRef.current >= 0.1) {
        lastHudTimeRef.current = s.time;
        const wText = `${wind >= 0 ? '+' : ''}${wind.toFixed(1)} m/s`;
        const wDir: 'head' | 'tail' | 'calm' =
          Math.abs(wind) < 0.25 ? 'calm' : wind > 0 ? 'head' : 'tail';
        const kmh =
          s.phase === 'inrun' || s.phase === 'flight' || s.phase === 'outrun'
            ? Math.round(s.speed * 3.6)
            : 0;
        setHud((prev) =>
          prev.windText === wText && prev.windDir === wDir && prev.speedKmh === kmh
            ? prev
            : { ...prev, windText: wText, windDir: wDir, speedKmh: kmh },
        );
      }
    },
    active && hud.phase !== 'result' && hud.phase !== 'standings',
  );

  // Paint static frame when mounted, state changes, or resized while paused
  useEffect(() => {
    const repaint = () => {
      const s = gameRef.current!;
      drawScene(s);
      drawWindFlagCanvas(windFlagRef.current, currentWind(s), s.time, prefs.reducedMotion);
    };
    repaint();
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(repaint);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [drawScene, prefs.reducedMotion, hud.hillId, hud.phase]);

  const hillCfg = HILLS[hud.hillId];
  const jump = hud.lastJump;
  const dropped = jump ? droppedJudgeIndices(jump.judgeMarks) : null;
  const playerComp = hud.competitors.find((c) => c.isPlayer);

  let promptLine: string | null = null;
  if (active) {
    if (hud.phase === 'gate') {
      promptLine = touch ? 'Tap to drop in' : 'Click or press Space to drop in';
    } else if (hud.phase === 'inrun') {
      promptLine = touch ? 'Tap at the red lip to take off' : 'Click or press Space at the red lip to take off';
    } else if (hud.phase === 'flight' && hud.showFlightHint) {
      promptLine = touch ? 'Drag up or down to lean · Tap to land' : 'Lean with Arrows or Mouse · Click / Space to Telemark';
    }
  }

  return (
    <div ref={rootRef} className="bighill">
      <header className="bighill__bar">
        <div className="bighill__hills" role="group" aria-label="Select hill">
          {HILL_IDS.map((id) => (
            <button
              key={id}
              type="button"
              className="bighill__pill"
              aria-pressed={hud.hillId === id}
              onClick={(e) => {
                e.currentTarget.blur();
                handleSelectHill(id);
              }}
            >
              {id.toUpperCase()}
            </button>
          ))}
        </div>

        <div className="bighill__stat">
          <span className="bighill__stat-label">Round</span>
          <b>{hud.round}/2</b>
        </div>

        <div className="bighill__stat" title="Live wind: + headwind, - tailwind">
          <canvas ref={windFlagRef} className="bighill__wind-flag" aria-hidden="true" />
          <span className="bighill__wind-val" data-dir={hud.windDir}>
            <WindArrowSvg dir={hud.windDir} /> {hud.windText}
          </span>
        </div>

        <div className="bighill__stat" title={`Hill record held by ${hud.recordHolder}`}>
          <span className="bighill__stat-label bighill__stat-label--hide-sm">REC</span>
          <span className="bighill__rec">{hud.recordDist.toFixed(1)}m</span>
        </div>

        <span className="bighill__spacer" />

        <div className="bighill__actions">
          <button
            type="button"
            className="bighill__icon-btn"
            title="Restart competition (R)"
            aria-label="Restart competition"
            onClick={(e) => {
              e.currentTarget.blur();
              handleRestart();
            }}
          >
            <RestartSvg />
          </button>
          <button
            type="button"
            className="bighill__icon-btn"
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

      <div className="bighill__stage">
        <canvas
          ref={canvasRef}
          className="bighill__canvas"
          tabIndex={0}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUpOrCancel}
          onPointerCancel={onPointerUpOrCancel}
          onLostPointerCapture={onPointerUpOrCancel}
          aria-label={touch ? 'Big Hill. Tap to start and again at the red lip. Drag to lean. Tap before landing.' : "Big Hill ski jumping arena. Click or press Space to drop in, take off at the red lip, lean with Arrows or Mouse, and tap or press Space to Telemark before landing."}
        />

        {hud.speedKmh > 0 && (
          <div className="bighill__speed" aria-hidden="true">
            {hud.speedKmh} km/h
          </div>
        )}

        {promptLine && <div className="bighill__prompt">{promptLine}</div>}

        {!active && (
          <div className="bighill__overlay bighill__overlay--paused">
            <strong>PAUSED</strong>
            <span>{touch ? 'Tap to resume' : 'Click the window to resume'}</span>
          </div>
        )}

        {active && hud.phase === 'result' && jump && (
          <div className="bighill__overlay">
            <div className="bighill__card" role="region" aria-label="Jump scoreboard">
              <div className="bighill__card-head">
                <h2 className="bighill__card-title">
                  {hillCfg.name} · Round {hud.round}
                </h2>
                <span className="bighill__card-sub">
                  Rank {playerComp ? playerComp.rank : 1} of {hud.competitors.length}
                </span>
              </div>

              <div className="bighill__badge-row">
                {jump.isNewRecord && (
                  <span className="bighill__badge bighill__badge--record">NEW HILL RECORD</span>
                )}
                <span
                  className={`bighill__badge ${
                    jump.takeoffTiming === 'perfect' ? 'bighill__badge--good' : ''
                  }`}
                >
                  {formatTiming(jump.takeoffTiming)}
                </span>
                <span
                  className={`bighill__badge ${
                    jump.landing === 'telemark'
                      ? 'bighill__badge--good'
                      : jump.landing === 'fall'
                        ? 'bighill__badge--fall'
                        : ''
                  }`}
                >
                  {formatLanding(jump.landing)}
                </span>
              </div>

              <div className="bighill__score-grid">
                <div className="bighill__score-cell">
                  <span>Distance</span>
                  <strong>{jump.distance.toFixed(1)} m</strong>
                </div>
                <div className="bighill__score-cell">
                  <span>Dist Pts</span>
                  <strong>{jump.distancePoints.toFixed(1)}</strong>
                </div>
                <div className="bighill__score-cell">
                  <span>Style Pts</span>
                  <strong>{jump.stylePoints.toFixed(1)}</strong>
                </div>
                <div className="bighill__score-cell bighill__score-cell--total">
                  <span>Jump Total</span>
                  <strong>{jump.totalPoints.toFixed(1)}</strong>
                </div>
              </div>

              <div className="bighill__judges">
                <span className="bighill__judges-label">
                  Judges (high &amp; low dropped)
                </span>
                <div className="bighill__judge-row">
                  {jump.judgeMarks.map((mark, idx) => {
                    const isDropped = dropped ? idx === dropped[0] || idx === dropped[1] : false;
                    return (
                      <div key={idx} className="bighill__judge-box" data-dropped={isDropped}>
                        <span>J{idx + 1}</span>
                        <strong>{mark.toFixed(1)}</strong>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="bighill__card-actions">
                <button
                  type="button"
                  className="bighill__cta"
                  onClick={() => {
                    triggerPrimaryAction();
                    canvasRef.current?.focus({ preventScroll: true });
                  }}
                >
                  {touch ? 'Standings' : 'Standings (Space)'}
                </button>
              </div>
            </div>
          </div>
        )}

        {active && hud.phase === 'standings' && (
          <div className="bighill__overlay">
            <div
              className="bighill__card bighill__card--table"
              role="region"
              aria-label="Competition standings"
            >
              <div className="bighill__card-head">
                <h2 className="bighill__card-title">
                  {hillCfg.name} · {hud.competitionOver ? 'Final Standings' : 'After Round 1'}
                </h2>
                {hud.bestTotal > 0 && (
                  <span className="bighill__card-sub">Best 2-Rd: {hud.bestTotal.toFixed(1)}</span>
                )}
              </div>

              <table className="bighill__table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Jumper</th>
                    <th className="num">R1</th>
                    <th className="num">R2</th>
                    <th className="num">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {hud.competitors.map((c) => (
                    <tr key={c.id} data-player={c.isPlayer}>
                      <td>{c.rank}</td>
                      <td>{c.name}</td>
                      <td className="num">{c.round1 ? c.round1.totalPoints.toFixed(1) : '-'}</td>
                      <td className="num">{c.round2 ? c.round2.totalPoints.toFixed(1) : '-'}</td>
                      <td className="num">{c.totalPoints.toFixed(1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="bighill__card-actions">
                {!hud.competitionOver && (
                  <button
                    type="button"
                    className="bighill__cta bighill__cta--ghost"
                    onClick={handleRestart}
                  >
                    Restart
                  </button>
                )}
                <button
                  type="button"
                  className="bighill__cta"
                  onClick={() => {
                    triggerPrimaryAction();
                    canvasRef.current?.focus({ preventScroll: true });
                  }}
                >
                  {(hud.competitionOver ? 'Jump Again' : 'Round 2') + (touch ? '' : ' (Space)')}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {!touch && <footer className="bighill__keys">
        Space / Click: drop, jump, telemark · Arrows / Mouse: lean · R: restart
      </footer>}
      <div className="sr-only" aria-live="polite">
        {hud.liveNotice}
      </div>
    </div>
  );
}
