// SNOW SMASH — Nordic arctic storybook launch-distance UI, 2D canvas art & WebAudio.
// Pure deterministic simulation lives in ./engine; this component renders the arctic valley,
// Yeti character, terrain features, preallocated particles, audio cues, and responsive HUD.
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
import { usePageVisible } from '../../hooks/usePageVisible';
import { useGameLoop } from '../../hooks/useGameLoop';
import { canvasDpr } from '../../hooks/canvasDpr';
import { toggleGameFullscreen, useElementFullscreen } from '../../hooks/useFullscreen';
import { useSystem } from '../../context/SystemContext';
import { tone, sweep, noise } from '../../sound';
import {
  newGame,
  restart,
  pressAction,
  step,
  round1,
  PX_PER_M,
  THROWS_PER_GAME,
  YETI_X,
  DROP_X,
  DROP_Y,
  STRIKE_Y,
  STRIKE_MIN_Y,
  STRIKE_MAX_Y,
  BUMP_WIDTH,
  BUMP_HEIGHT,
  SEAL_WIDTH,
  HOLE_WIDTH,
  type SnowSmashState,
  type SnowSmashEvent,
  type TerrainFeature,
  type Phase,
  type YetiAnim,
} from './engine';
import './snowsmash.css';

const STORAGE_KEY = 'dmos.v1.snowsmash';
const FONT = '"Trebuchet MS", "Segoe UI", Tahoma, "DejaVu Sans", sans-serif';
const PARTICLE_CAP = 72;
const POPUP_CAP = 8;
const FLAKE_CAP = 38;
const CONFETTI_COLORS = ['#d93b3b', '#ffd24d', '#4eb8e6', '#5ec478', '#ffffff'];
const INK = '#264156';
const SPECK_ANGLES = [0.2, 1.55, 2.75, 4.1, 5.25];
const SPECK_DISTS = [0.46, 0.58, 0.32, 0.62, 0.5];
const SPECK_RADII = [0.13, 0.10, 0.11, 0.14, 0.09];

interface SavedStats {
  bestThrow: number;
  bestTotal: number;
}

function loadSaved(): SavedStats {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { bestThrow: 0, bestTotal: 0 };
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') {
      return { bestThrow: 0, bestTotal: 0 };
    }
    const obj = parsed as Record<string, unknown>;
    const bestThrow =
      typeof obj.bestThrow === 'number' && Number.isFinite(obj.bestThrow) && obj.bestThrow > 0
        ? round1(obj.bestThrow)
        : 0;
    const bestTotal =
      typeof obj.bestTotal === 'number' && Number.isFinite(obj.bestTotal) && obj.bestTotal > 0
        ? round1(obj.bestTotal)
        : 0;
    return { bestThrow, bestTotal };
  } catch {
    return { bestThrow: 0, bestTotal: 0 };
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

type ParticleKind = 'snow' | 'ice' | 'water' | 'confetti' | 'spark';

interface Particle {
  active: boolean;
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  vrot: number;
  color: string;
  life: number;
  maxLife: number;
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

interface Flake {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  alpha: number;
}

function createParticlePool(): Particle[] {
  const pool: Particle[] = [];
  for (let i = 0; i < PARTICLE_CAP; i++) {
    pool.push({
      active: false,
      kind: 'snow',
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      size: 3,
      rot: 0,
      vrot: 0,
      color: '#ffffff',
      life: 0,
      maxLife: 1,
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
      color: '#162c3d',
      life: 0,
      maxLife: 1,
    });
  }
  return pool;
}

function createFlakePool(): Flake[] {
  const pool: Flake[] = [];
  let rng = 0x51a7c0de;
  const next = () => {
    rng = (rng * 1664525 + 1013904223) >>> 0;
    return (rng >>> 16) / 65536;
  };
  for (let i = 0; i < FLAKE_CAP; i++) {
    pool.push({
      x: next(),
      y: next(),
      r: 1.4 + next() * 2.2,
      vx: -0.015 + next() * 0.03,
      vy: 0.035 + next() * 0.055,
      alpha: 0.35 + next() * 0.45,
    });
  }
  return pool;
}

/* ------------------------------- SVG icons ------------------------------- */

function RestartSvg() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true">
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

function FullscreenSvg({ active }: { active: boolean }) {
  return active ? (
    <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M5.5 2.5V5.5H2.5M10.5 2.5V5.5H13.5M13.5 10.5H10.5V13.5M2.5 10.5H5.5V13.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ) : (
    <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true">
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

/* ----------------------------- canvas helpers ---------------------------- */

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawSkyAndParallax(
  ctx: CanvasRenderingContext2D,
  viewW: number,
  viewH: number,
  groundScreenY: number,
  camX: number,
  zoom: number,
  time: number,
  flakes: readonly Flake[],
  reducedMotion: boolean,
): void {
  // 1. Layered pale-arctic sky bands (solid stepped bands, zero gradients)
  const skyH = Math.max(1, groundScreenY);
  const b1 = Math.ceil(skyH * 0.30);
  const b2 = Math.ceil(skyH * 0.56);
  const b3 = Math.ceil(skyH * 0.80);

  ctx.fillStyle = '#8cc4e4';
  ctx.fillRect(0, 0, viewW, b1 + 1);
  ctx.fillStyle = '#a6d3ed';
  ctx.fillRect(0, b1, viewW, b2 - b1 + 1);
  ctx.fillStyle = '#bfe0f3';
  ctx.fillRect(0, b2, viewW, b3 - b2 + 1);
  ctx.fillStyle = '#e5f4fc';
  ctx.fillRect(0, b3, viewW, viewH - b3);

  // Pale arctic sun disc
  const sunX = viewW * 0.82;
  const sunY = Math.max(36, groundScreenY * 0.23);
  const sunR = Math.max(18, Math.min(34, viewH * 0.08));
  ctx.fillStyle = 'rgba(255, 245, 200, 0.48)';
  ctx.beginPath();
  ctx.arc(sunX, sunY, sunR * 1.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff8dc';
  ctx.beginPath();
  ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
  ctx.fill();

  // Soft flat-bottomed storybook clouds
  const cloudScroll = camX * zoom * 0.04;
  const cloudSpan = viewW + 280;
  for (let i = 0; i < 4; i++) {
    const rawX = i * (cloudSpan * 0.27) - cloudScroll + (reducedMotion ? 0 : time * 4);
    const cx = ((rawX % cloudSpan) + cloudSpan) % cloudSpan - 120;
    const cy = Math.max(28, groundScreenY * (0.16 + (i % 2) * 0.14));
    const s = 0.85 + (i % 3) * 0.2;

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 18 * s, 0, Math.PI * 2);
    ctx.arc(cx + 18 * s, cy - 5 * s, 21 * s, 0, Math.PI * 2);
    ctx.arc(cx + 38 * s, cy + 1 * s, 15 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(cx - 12 * s, cy + 2 * s, 62 * s, 14 * s);
    ctx.fillStyle = '#d8eef9';
    ctx.fillRect(cx - 10 * s, cy + 12 * s, 58 * s, 4 * s);
  }

  // 2. Distant snow-capped peaks (parallax 0.11)
  const peakPeriod = 300;
  const peakScroll = camX * zoom * 0.11;
  const firstPeak = Math.floor((peakScroll - peakPeriod) / peakPeriod);
  const lastPeak = Math.ceil((peakScroll + viewW + peakPeriod) / peakPeriod);
  const peakScale = Math.max(0.65, Math.min(1.25, skyH / 260));

  for (let idx = firstPeak; idx <= lastPeak; idx++) {
    const px = idx * peakPeriod - peakScroll;
    const hVar = 72 + (((idx * 73) & 3) * 16);
    const peakH = hVar * peakScale;
    const midX = px + peakPeriod * 0.48;
    const topY = groundScreenY - peakH;

    // Main peak silhouette
    ctx.fillStyle = '#a0c7de';
    ctx.beginPath();
    ctx.moveTo(px - 20, groundScreenY);
    ctx.lineTo(midX, topY);
    ctx.lineTo(px + peakPeriod + 20, groundScreenY);
    ctx.closePath();
    ctx.fill();

    // Sunlit left snow facet
    ctx.fillStyle = '#d4ebf8';
    ctx.beginPath();
    ctx.moveTo(px - 20, groundScreenY);
    ctx.lineTo(midX, topY);
    ctx.lineTo(midX + 18, groundScreenY);
    ctx.closePath();
    ctx.fill();

    // Snow cap highlight at summit
    ctx.fillStyle = '#f2fafe';
    ctx.beginPath();
    ctx.moveTo(midX, topY);
    ctx.lineTo(midX - 28 * peakScale, topY + 26 * peakScale);
    ctx.lineTo(midX - 6 * peakScale, topY + 20 * peakScale);
    ctx.lineTo(midX + 24 * peakScale, topY + 28 * peakScale);
    ctx.closePath();
    ctx.fill();
  }

  // 3. Rolling pale-blue glacier ridges (parallax 0.23)
  const ridgePeriod = 240;
  const ridgeScroll = camX * zoom * 0.23;
  const firstRidge = Math.floor((ridgeScroll - ridgePeriod) / ridgePeriod);
  const lastRidge = Math.ceil((ridgeScroll + viewW + ridgePeriod) / ridgePeriod);

  for (let idx = firstRidge; idx <= lastRidge; idx++) {
    const rx = idx * ridgePeriod - ridgeScroll;
    const ridgeH = (36 + ((idx & 1) * 14)) * peakScale;
    ctx.fillStyle = '#b9def2';
    ctx.beginPath();
    ctx.moveTo(rx - 20, groundScreenY);
    ctx.quadraticCurveTo(rx + ridgePeriod * 0.5, groundScreenY - ridgeH * 1.4, rx + ridgePeriod + 20, groundScreenY);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#e3f4fc';
    ctx.beginPath();
    ctx.moveTo(rx + 25, groundScreenY - ridgeH * 0.48);
    ctx.quadraticCurveTo(rx + ridgePeriod * 0.5, groundScreenY - ridgeH * 1.4, rx + ridgePeriod - 25, groundScreenY - ridgeH * 0.48);
    ctx.quadraticCurveTo(rx + ridgePeriod * 0.5, groundScreenY - ridgeH * 1.15, rx + 25, groundScreenY - ridgeH * 0.48);
    ctx.fill();
  }

  // 4. Distant snow-dusted evergreen pines (parallax 0.38)
  const treePeriod = 76;
  const treeScroll = camX * zoom * 0.38;
  const firstTree = Math.floor((treeScroll - treePeriod) / treePeriod);
  const lastTree = Math.ceil((treeScroll + viewW + treePeriod) / treePeriod);
  const treeBaseY = groundScreenY + 1;

  for (let idx = firstTree; idx <= lastTree; idx++) {
    if ((idx & 3) === 2) continue; // natural clusters with clearings
    const tx = idx * treePeriod - treeScroll + ((idx & 1) * 11);
    const th = (24 + ((idx * 17) % 16)) * Math.max(0.7, Math.min(1.15, zoom));
    const tw = th * 0.46;

    // Trunk
    ctx.fillStyle = '#4e3a2d';
    ctx.fillRect(tx - tw * 0.14, treeBaseY - th * 0.22, tw * 0.28, th * 0.22);

    // 3 spruce tiers
    for (let t = 0; t < 3; t++) {
      const tierBottom = treeBaseY - th * (0.16 + t * 0.23);
      const tierTop = treeBaseY - th * (0.50 + t * 0.24);
      const tierW = tw * (1 - t * 0.2);

      ctx.fillStyle = '#2d5c50';
      ctx.beginPath();
      ctx.moveTo(tx, tierTop);
      ctx.lineTo(tx - tierW, tierBottom);
      ctx.lineTo(tx + tierW, tierBottom);
      ctx.closePath();
      ctx.fill();

      // Snow dusting on upper edge
      ctx.fillStyle = '#edf7fc';
      ctx.beginPath();
      ctx.moveTo(tx, tierTop);
      ctx.lineTo(tx - tierW * 0.52, tierTop + (tierBottom - tierTop) * 0.45);
      ctx.lineTo(tx, tierTop + (tierBottom - tierTop) * 0.32);
      ctx.lineTo(tx + tierW * 0.52, tierTop + (tierBottom - tierTop) * 0.45);
      ctx.closePath();
      ctx.fill();
    }
  }

  // 5. Ambient snowflakes (frozen still when reducedMotion)
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < flakes.length; i++) {
    const fl = flakes[i];
    ctx.globalAlpha = fl.alpha;
    ctx.beginPath();
    ctx.arc(fl.x * viewW, fl.y * groundScreenY, fl.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawGroundAndSigns(
  ctx: CanvasRenderingContext2D,
  viewW: number,
  viewH: number,
  groundScreenY: number,
  camX: number,
  zoom: number,
): void {
  // Base snowpack below groundScreenY
  ctx.fillStyle = '#e8f6fd';
  ctx.fillRect(0, groundScreenY, viewW, viewH - groundScreenY);

  // Cool arctic snow shadow layer
  const midOff = Math.max(8, 16 * zoom);
  ctx.fillStyle = '#cce5f3';
  ctx.fillRect(0, groundScreenY + midOff, viewW, viewH - groundScreenY - midOff);

  const deepOff = Math.max(22, 34 * zoom);
  ctx.fillStyle = '#b4d6ea';
  ctx.fillRect(0, groundScreenY + deepOff, viewW, Math.max(0, viewH - groundScreenY - deepOff));

  // Crisp sunlit snow crust lip along horizon
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, groundScreenY - 1, viewW, Math.max(2.5, 4 * zoom));
  ctx.fillStyle = '#7ea7c2';
  ctx.fillRect(0, groundScreenY - 1, viewW, Math.max(1, 1.5 * zoom));

  // Distance signs every 50m (500 px)
  const leftWorldX = camX - 60 / zoom;
  const rightWorldX = camX + (viewW + 60) / zoom;
  const firstSignX = Math.max(500, Math.floor(leftWorldX / 500) * 500);

  for (let wx = firstSignX; wx <= rightWorldX; wx += 500) {
    const sx = (wx - camX) * zoom;
    const sy = groundScreenY;

    // Tiny snow mound around post base
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(sx, sy + 1, 12 * zoom, 4 * zoom, 0, Math.PI, 0);
    ctx.fill();

    // Timber post
    const postW = 5 * zoom;
    const postH = 40 * zoom;
    ctx.fillStyle = '#7d4e2d';
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(1, 1.3 * zoom);
    ctx.fillRect(sx - postW * 0.5, sy - postH, postW, postH);
    ctx.strokeRect(sx - postW * 0.5, sy - postH, postW, postH);

    // Cream signboard
    const boardW = 46 * zoom;
    const boardH = 22 * zoom;
    const bx = sx - boardW * 0.5;
    const by = sy - postH - boardH * 0.55;
    ctx.fillStyle = '#fffaf0';
    roundRectPath(ctx, bx, by, boardW, boardH, 4 * zoom);
    ctx.fill();
    ctx.stroke();

    // Red timber roof cap
    ctx.fillStyle = '#d9483b';
    roundRectPath(ctx, bx - 2 * zoom, by - 4 * zoom, boardW + 4 * zoom, 6 * zoom, 2 * zoom);
    ctx.fill();
    ctx.stroke();

    // Crisp distance numeral
    const fontSize = Math.max(9, Math.round(11.5 * zoom));
    ctx.font = `bold ${fontSize}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#183247';
    ctx.fillText(`${Math.round(wx / PX_PER_M)}m`, sx, by + boardH * 0.56);
  }
}

function drawCliffAndStrikeZone(
  ctx: CanvasRenderingContext2D,
  groundScreenY: number,
  camX: number,
  zoom: number,
  phase: Phase,
  ballY: number,
  time: number,
  reducedMotion: boolean,
): void {
  const cliffRightX = (46 - camX) * zoom;
  if (cliffRightX < -40) return;

  const cliffLeftX = (-140 - camX) * zoom;
  const ledgeTopY = groundScreenY - (DROP_Y - 10) * zoom;

  // Main rocky glacial bluff
  ctx.fillStyle = '#5a7890';
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(1.2, 1.8 * zoom);
  ctx.beginPath();
  ctx.moveTo(cliffLeftX, groundScreenY + 2);
  ctx.lineTo(cliffLeftX, ledgeTopY);
  ctx.lineTo(cliffRightX - 4 * zoom, ledgeTopY);
  ctx.lineTo(cliffRightX, ledgeTopY + 34 * zoom);
  ctx.lineTo(cliffRightX - 6 * zoom, ledgeTopY + 95 * zoom);
  ctx.lineTo(cliffRightX + 4 * zoom, groundScreenY + 2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Craggy rock facet shadows & highlights
  ctx.fillStyle = '#445e73';
  ctx.beginPath();
  ctx.moveTo(cliffRightX - 18 * zoom, ledgeTopY + 14 * zoom);
  ctx.lineTo(cliffRightX - 4 * zoom, ledgeTopY + 34 * zoom);
  ctx.lineTo(cliffRightX - 12 * zoom, ledgeTopY + 94 * zoom);
  ctx.lineTo(cliffRightX - 28 * zoom, ledgeTopY + 60 * zoom);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#7899b3';
  ctx.beginPath();
  ctx.moveTo(cliffLeftX + 18 * zoom, ledgeTopY + 20 * zoom);
  ctx.lineTo(cliffRightX - 22 * zoom, ledgeTopY + 18 * zoom);
  ctx.lineTo(cliffRightX - 30 * zoom, ledgeTopY + 86 * zoom);
  ctx.lineTo(cliffLeftX + 14 * zoom, ledgeTopY + 80 * zoom);
  ctx.closePath();
  ctx.fill();

  // Thick overhanging snow cornice at top of cliff
  const corniceTop = ledgeTopY - 12 * zoom;
  const corniceOverhang = cliffRightX + 8 * zoom;
  ctx.fillStyle = '#cde6f5';
  ctx.beginPath();
  ctx.moveTo(cliffLeftX, corniceTop + 8 * zoom);
  ctx.lineTo(corniceOverhang, corniceTop + 8 * zoom);
  ctx.quadraticCurveTo(corniceOverhang + 6 * zoom, corniceTop + 18 * zoom, cliffRightX - 6 * zoom, ledgeTopY + 8 * zoom);
  ctx.quadraticCurveTo(cliffRightX - 22 * zoom, ledgeTopY + 14 * zoom, cliffRightX - 34 * zoom, ledgeTopY + 5 * zoom);
  ctx.lineTo(cliffLeftX, ledgeTopY + 6 * zoom);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(cliffLeftX, corniceTop);
  ctx.lineTo(corniceOverhang - 4 * zoom, corniceTop);
  ctx.quadraticCurveTo(corniceOverhang + 5 * zoom, corniceTop + 2 * zoom, corniceOverhang, corniceTop + 11 * zoom);
  ctx.lineTo(cliffLeftX, corniceTop + 11 * zoom);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Subtle snow pocket at perch (DROP_X, DROP_Y)
  const perchX = (DROP_X - camX) * zoom;
  ctx.fillStyle = '#bde0f3';
  ctx.beginPath();
  ctx.ellipse(perchX, corniceTop + 1 * zoom, 10 * zoom, 2.5 * zoom, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle strike-zone bracket on the cliff edge during 'dropping'
  if (phase === 'dropping') {
    const bx = cliffRightX + 6 * zoom;
    const minSy = groundScreenY - STRIKE_MIN_Y * zoom;
    const maxSy = groundScreenY - STRIKE_MAX_Y * zoom;
    const sweetSy = groundScreenY - STRIKE_Y * zoom;
    const inZone = ballY >= STRIKE_MIN_Y && ballY <= STRIKE_MAX_Y;
    const nearSweet = Math.abs(ballY - STRIKE_Y) <= 22;

    const pulse = !reducedMotion && inZone ? 0.78 + 0.22 * Math.sin(time * 18) : 1;
    ctx.save();
    ctx.globalAlpha = pulse;
    ctx.strokeStyle = nearSweet ? '#ffb703' : inZone ? '#ffd24d' : 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = Math.max(2, 2.6 * zoom);
    ctx.lineCap = 'round';

    // Bracket C-shape beside drop path
    ctx.beginPath();
    ctx.moveTo(bx - 7 * zoom, maxSy);
    ctx.lineTo(bx, maxSy);
    ctx.lineTo(bx, minSy);
    ctx.lineTo(bx - 7 * zoom, minSy);
    ctx.stroke();

    // Sweet-spot diamond marker at STRIKE_Y
    const ds = 5 * zoom;
    ctx.fillStyle = nearSweet ? '#ff5c39' : '#ffd24d';
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(1, 1.3 * zoom);
    ctx.beginPath();
    ctx.moveTo(bx + ds * 1.4, sweetSy);
    ctx.lineTo(bx + ds * 0.2, sweetSy - ds);
    ctx.lineTo(bx - ds, sweetSy);
    ctx.lineTo(bx + ds * 0.2, sweetSy + ds);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Subtle horizontal dotted cue across drop X at STRIKE_Y
    ctx.strokeStyle = nearSweet ? 'rgba(255, 92, 57, 0.55)' : 'rgba(255, 210, 77, 0.45)';
    ctx.lineWidth = Math.max(1, 1.5 * zoom);
    ctx.setLineDash([4 * zoom, 4 * zoom]);
    ctx.beginPath();
    ctx.moveTo((DROP_X - 18 - camX) * zoom, sweetSy);
    ctx.lineTo(bx - ds, sweetSy);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }
}

function drawFeatures(
  ctx: CanvasRenderingContext2D,
  features: readonly TerrainFeature[],
  viewW: number,
  groundScreenY: number,
  camX: number,
  zoom: number,
  time: number,
  reducedMotion: boolean,
): void {
  const leftWorldX = camX - 90 / zoom;
  const rightWorldX = camX + (viewW + 90) / zoom;

  for (let i = 0; i < features.length; i++) {
    const f = features[i];
    if (f.x + f.width * 0.5 < leftWorldX) continue;
    if (f.x - f.width * 0.5 > rightWorldX) break;

    const sx = (f.x - camX) * zoom;
    const sw = f.width * zoom;

    if (f.kind === 'ice') {
      // Gleaming turquoise ice slab flush in snow
      const ix = sx - sw * 0.5;
      const iy = groundScreenY - 1 * zoom;
      const ih = 11 * zoom;

      ctx.fillStyle = '#73d3e8';
      roundRectPath(ctx, ix, iy, sw, ih, 4 * zoom);
      ctx.fill();

      ctx.fillStyle = '#b9f1fc';
      ctx.fillRect(ix + 3 * zoom, iy + 1 * zoom, sw - 6 * zoom, 3 * zoom);

      // Diagonal specular shine bars
      ctx.save();
      roundRectPath(ctx, ix, iy, sw, ih, 4 * zoom);
      ctx.clip();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
      const stepX = 36 * zoom;
      for (let rx = ix + 14 * zoom; rx < ix + sw; rx += stepX) {
        ctx.beginPath();
        ctx.moveTo(rx, iy);
        ctx.lineTo(rx + 9 * zoom, iy);
        ctx.lineTo(rx + 2 * zoom, iy + ih);
        ctx.lineTo(rx - 7 * zoom, iy + ih);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      ctx.strokeStyle = '#36879e';
      ctx.lineWidth = Math.max(1, 1.4 * zoom);
      roundRectPath(ctx, ix, iy, sw, ih, 4 * zoom);
      ctx.stroke();
    } else if (f.kind === 'bump') {
      // Rounded drifted snow mogul
      const bw = BUMP_WIDTH * zoom;
      const squish = f.triggered && f.animT < 0.22 && !reducedMotion
        ? 1 - Math.sin((f.animT / 0.22) * Math.PI) * 0.28
        : 1;
      const bh = BUMP_HEIGHT * zoom * squish;

      // Shadow trough at base
      ctx.fillStyle = '#b4d6eb';
      ctx.beginPath();
      ctx.ellipse(sx + 2 * zoom, groundScreenY + 2 * zoom, bw * 0.52, 4 * zoom, 0, 0, Math.PI * 2);
      ctx.fill();

      // Mogul body
      ctx.fillStyle = '#eaf6fd';
      ctx.beginPath();
      ctx.moveTo(sx - bw * 0.5, groundScreenY + 1 * zoom);
      ctx.quadraticCurveTo(sx, groundScreenY - bh * 1.9, sx + bw * 0.5, groundScreenY + 1 * zoom);
      ctx.closePath();
      ctx.fill();

      // Sunlit crest
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(sx - bw * 0.36, groundScreenY - bh * 0.32);
      ctx.quadraticCurveTo(sx - bw * 0.05, groundScreenY - bh * 1.68, sx + bw * 0.28, groundScreenY - bh * 0.42);
      ctx.quadraticCurveTo(sx, groundScreenY - bh * 1.2, sx - bw * 0.36, groundScreenY - bh * 0.32);
      ctx.fill();

      ctx.strokeStyle = '#5f8ba8';
      ctx.lineWidth = Math.max(1, 1.4 * zoom);
      ctx.beginPath();
      ctx.moveTo(sx - bw * 0.5, groundScreenY + 1 * zoom);
      ctx.quadraticCurveTo(sx, groundScreenY - bh * 1.9, sx + bw * 0.5, groundScreenY + 1 * zoom);
      ctx.stroke();
    } else if (f.kind === 'seal') {
      drawSeal(ctx, sx, groundScreenY, zoom, f, time, reducedMotion);
    } else if (f.kind === 'hole') {
      drawHole(ctx, sx, groundScreenY, zoom, f, time, reducedMotion);
    }
  }
}

function drawSeal(
  ctx: CanvasRenderingContext2D,
  sx: number,
  groundScreenY: number,
  zoom: number,
  f: TerrainFeature,
  time: number,
  reducedMotion: boolean,
): void {
  const scale = zoom * (SEAL_WIDTH / 48);
  const sy = groundScreenY;

  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(scale, scale);

  // Soft snow contact shadow
  ctx.fillStyle = '#b4d6eb';
  ctx.beginPath();
  ctx.ellipse(0, 1, 23, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.6;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (!f.triggered) {
    // Lounging plump friendly seal facing left toward incoming snowball
    const bob = reducedMotion ? 0 : Math.sin(time * 2.6 + f.id) * 1.2;

    // Tail fin on right
    ctx.fillStyle = '#7e93a3';
    ctx.beginPath();
    ctx.moveTo(16, -5);
    ctx.quadraticCurveTo(27, -14, 29, -8);
    ctx.quadraticCurveTo(25, -3, 27, 0);
    ctx.quadraticCurveTo(21, 0, 16, -3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Plump body
    ctx.fillStyle = '#97abb9';
    ctx.beginPath();
    ctx.ellipse(2, -9 + bob * 0.4, 19, 10.5, -0.05, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Pale belly highlight
    ctx.fillStyle = '#cbd9e3';
    ctx.beginPath();
    ctx.ellipse(0, -5 + bob * 0.4, 13, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Spots
    ctx.fillStyle = '#6f8494';
    ctx.beginPath();
    ctx.arc(8, -12 + bob * 0.4, 2.2, 0, Math.PI * 2);
    ctx.arc(13, -8 + bob * 0.4, 1.6, 0, Math.PI * 2);
    ctx.arc(3, -14 + bob * 0.4, 1.5, 0, Math.PI * 2);
    ctx.fill();

    // Side flipper
    ctx.fillStyle = '#8297a7';
    ctx.beginPath();
    ctx.ellipse(-2, -3 + bob * 0.5, 6.5, 3, 0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Head lifted cheerfully on left
    const hx = -13;
    const hy = -16 + bob;
    ctx.fillStyle = '#9eb2c0';
    ctx.beginPath();
    ctx.arc(hx, hy, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Glossy eyes & cute nose
    ctx.fillStyle = '#182936';
    ctx.beginPath();
    ctx.arc(hx - 3.5, hy - 1.5, 1.8, 0, Math.PI * 2);
    ctx.arc(hx + 2.2, hy - 1.8, 1.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(hx - 4, hy - 2.1, 0.65, 0, Math.PI * 2);
    ctx.arc(hx + 1.7, hy - 2.4, 0.6, 0, Math.PI * 2);
    ctx.fill();

    // Nose & smile
    ctx.fillStyle = '#243645';
    ctx.beginPath();
    ctx.ellipse(hx - 6.8, hy + 1, 2.2, 1.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Whiskers
    ctx.strokeStyle = '#334d61';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(hx - 8, hy + 1.5);
    ctx.lineTo(hx - 14, hy + 0.5);
    ctx.moveTo(hx - 8, hy + 3);
    ctx.lineTo(hx - 13.5, hy + 4.2);
    ctx.stroke();
  } else {
    // Celebratory upright seal clapping flippers!
    const bounce = reducedMotion
      ? 0
      : Math.abs(Math.sin(f.animT * 10)) * 9 * Math.exp(-f.animT * 1.4);
    const clap = reducedMotion ? 0 : Math.sin(f.animT * 22) * 5;

    ctx.translate(0, -bounce);

    // Tail base on ground
    ctx.fillStyle = '#7e93a3';
    ctx.beginPath();
    ctx.ellipse(-7, -2, 8, 3.2, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Upright torso
    ctx.fillStyle = '#97abb9';
    ctx.beginPath();
    ctx.ellipse(1, -15, 11.5, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Pale belly
    ctx.fillStyle = '#cbd9e3';
    ctx.beginPath();
    ctx.ellipse(1, -13, 7, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    // Clapping flippers
    ctx.fillStyle = '#8297a7';
    ctx.beginPath();
    ctx.ellipse(-8 + Math.abs(clap) * 0.6, -18, 6.5, 3.2, -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(10 - Math.abs(clap) * 0.6, -18, 6.5, 3.2, 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Happy head
    ctx.fillStyle = '#9eb2c0';
    ctx.beginPath();
    ctx.arc(1, -30, 8.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Cheerful curved eyes + grin
    ctx.strokeStyle = '#182936';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(-2.5, -31.5, 1.9, Math.PI, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(4.5, -31.5, 1.9, Math.PI, 0);
    ctx.stroke();

    ctx.fillStyle = '#243645';
    ctx.beginPath();
    ctx.ellipse(1, -28.5, 2.2, 1.4, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#243645';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(1, -26.5, 3.2, 0.15, Math.PI - 0.15);
    ctx.stroke();

    // Sparkle rays while celebrating
    if (f.animT < 1.1) {
      ctx.strokeStyle = '#ffd24d';
      ctx.lineWidth = 1.8;
      const spread = 13 + Math.min(8, f.animT * 10);
      for (let k = -1; k <= 1; k++) {
        const ang = -Math.PI * 0.5 + k * 0.65;
        ctx.beginPath();
        ctx.moveTo(1 + Math.cos(ang) * spread, -30 + Math.sin(ang) * spread);
        ctx.lineTo(1 + Math.cos(ang) * (spread + 5), -30 + Math.sin(ang) * (spread + 5));
        ctx.stroke();
      }
    }
  }

  ctx.restore();
}

function drawHole(
  ctx: CanvasRenderingContext2D,
  sx: number,
  groundScreenY: number,
  zoom: number,
  f: TerrainFeature,
  time: number,
  reducedMotion: boolean,
): void {
  const hw = (HOLE_WIDTH * 0.5) * zoom;
  const hh = 6.5 * zoom;
  const hy = groundScreenY + 3 * zoom;

  // Raised ice collar rim
  ctx.fillStyle = '#c4edf9';
  ctx.strokeStyle = '#3a86a1';
  ctx.lineWidth = Math.max(1, 1.4 * zoom);
  ctx.beginPath();
  ctx.ellipse(sx, hy, hw + 4 * zoom, hh + 3 * zoom, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Dark arctic water oval
  ctx.fillStyle = '#143d59';
  ctx.beginPath();
  ctx.ellipse(sx, hy, hw, hh, 0, 0, Math.PI * 2);
  ctx.fill();

  // Inner surface sheen ring
  ctx.strokeStyle = '#246691';
  ctx.lineWidth = Math.max(1, 1.2 * zoom);
  ctx.beginPath();
  ctx.ellipse(sx, hy, hw * 0.82, hh * 0.72, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Expanding ripples when splashed
  if (f.triggered && f.animT < 1.3) {
    const p1 = (f.animT * 1.4) % 1;
    ctx.strokeStyle = `rgba(210, 245, 255, ${(1 - p1) * 0.85})`;
    ctx.lineWidth = Math.max(1, 1.5 * zoom);
    ctx.beginPath();
    ctx.ellipse(sx, hy, hw * (0.25 + p1 * 0.72), hh * (0.25 + p1 * 0.72), 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Tiny wooden ice-fishing rod & red-and-white bobber beside the hole
  const rodBaseX = sx + hw + 13 * zoom;
  const rodBaseY = groundScreenY + 1 * zoom;
  const rodTipX = sx + hw * 0.35;
  const rodTipY = groundScreenY - 22 * zoom;

  // Snow stand mound
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.ellipse(rodBaseX, rodBaseY + 1 * zoom, 7 * zoom, 3 * zoom, 0, Math.PI, 0);
  ctx.fill();

  // Timber rod
  ctx.strokeStyle = '#7d4c29';
  ctx.lineWidth = Math.max(1.5, 2.4 * zoom);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(rodBaseX, rodBaseY);
  ctx.lineTo(rodTipX, rodTipY);
  ctx.stroke();

  // Fishing line down into water
  const bobDip = f.triggered
    ? (reducedMotion ? 0 : Math.sin(f.animT * 20) * 3 * Math.exp(-f.animT * 1.5))
    : (reducedMotion ? 0 : Math.sin(time * 3 + f.id) * 1.2);
  const bobX = rodTipX;
  const bobY = hy + bobDip * zoom;

  ctx.strokeStyle = '#2d4c63';
  ctx.lineWidth = Math.max(0.8, 1 * zoom);
  ctx.beginPath();
  ctx.moveTo(rodTipX, rodTipY);
  ctx.lineTo(bobX, bobY);
  ctx.stroke();

  // Red-and-white bobber
  const br = 3.2 * zoom;
  ctx.fillStyle = '#e0483a';
  ctx.beginPath();
  ctx.arc(bobX, bobY, br, Math.PI, 0);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(bobX, bobY, br, 0, Math.PI);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(0.8, 1 * zoom);
  ctx.beginPath();
  ctx.arc(bobX, bobY, br, 0, Math.PI * 2);
  ctx.stroke();
}

function drawBestFlag(
  ctx: CanvasRenderingContext2D,
  bestFlagX: number,
  bestThrow: number,
  viewW: number,
  groundScreenY: number,
  camX: number,
  zoom: number,
  time: number,
  passedFlag: boolean,
  reducedMotion: boolean,
): void {
  if (bestFlagX <= 0) return;
  const sx = (bestFlagX - camX) * zoom;
  if (sx < -80 || sx > viewW + 80) return;

  const sy = groundScreenY;
  const poleH = 68 * zoom;

  // Snow mound
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.ellipse(sx, sy + 1, 11 * zoom, 3.8 * zoom, 0, Math.PI, 0);
  ctx.fill();

  // Pole
  ctx.strokeStyle = '#5c4028';
  ctx.lineWidth = Math.max(1.5, 2.5 * zoom);
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(sx, sy - poleH);
  ctx.stroke();

  // Gold finial
  ctx.fillStyle = '#ffd24d';
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(1, 1.1 * zoom);
  ctx.beginPath();
  ctx.arc(sx, sy - poleH, 3 * zoom, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Crimson pennant waving gently
  const wave = reducedMotion ? 0 : Math.sin(time * (passedFlag ? 10 : 4.5)) * 3.5 * zoom;
  const flagTop = sy - poleH + 3 * zoom;
  const flagLen = 34 * zoom;
  const flagH = 16 * zoom;

  ctx.fillStyle = '#d93b3b';
  ctx.beginPath();
  ctx.moveTo(sx, flagTop);
  ctx.quadraticCurveTo(sx + flagLen * 0.5, flagTop + wave, sx + flagLen, flagTop + flagH * 0.5 + wave * 0.7);
  ctx.quadraticCurveTo(sx + flagLen * 0.5, flagTop + flagH + wave * 0.4, sx, flagTop + flagH);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Crisp label tag
  const label = `BEST ${bestThrow.toFixed(1)}m`;
  const fontSize = Math.max(10, Math.round(11 * zoom));
  ctx.font = `bold ${fontSize}px ${FONT}`;
  const tw = ctx.measureText(label).width;
  const padX = 6 * zoom;
  const boxW = tw + padX * 2;
  const boxH = 18 * zoom;
  const bx = sx - boxW * 0.5;
  const by = sy - poleH - boxH - 7 * zoom;

  ctx.fillStyle = passedFlag ? '#ffd24d' : '#1b344a';
  roundRectPath(ctx, bx, by, boxW, boxH, 4 * zoom);
  ctx.fill();
  ctx.strokeStyle = passedFlag ? '#996800' : '#ffffff';
  ctx.lineWidth = Math.max(1, 1.3 * zoom);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = passedFlag ? '#1b2b3a' : '#fff8ec';
  ctx.fillText(label, sx, by + boxH * 0.53);
}

function drawYeti(
  ctx: CanvasRenderingContext2D,
  groundScreenY: number,
  camX: number,
  zoom: number,
  yetiAnim: YetiAnim,
  yetiAnimT: number,
  ballY: number,
  time: number,
  swingSwoopT: number,
  swingQuality: number,
  reducedMotion: boolean,
): void {
  const sx = (YETI_X - camX) * zoom;
  if (sx < -140 * zoom) return;

  ctx.save();
  ctx.translate(sx, groundScreenY);
  ctx.scale(zoom, zoom);

  // Ground contact shadow
  ctx.fillStyle = '#b4d6eb';
  ctx.beginPath();
  ctx.ellipse(0, 2, 26, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  const breathe = reducedMotion ? 0 : Math.sin(time * 2.6) * 1.4;
  let bodyTilt = 0;
  let bodyDrop = 0;
  let paddleAngle = -0.65;
  let paddleOffsetX = -14;
  let paddleOffsetY = -44;

  if (yetiAnim === 'idle') {
    bodyDrop = breathe * 0.5;
    bodyTilt = -0.03;
    paddleAngle = -0.78 + breathe * 0.02;
    paddleOffsetX = -13;
    paddleOffsetY = -43;
  } else if (yetiAnim === 'ready') {
    bodyDrop = 5;
    bodyTilt = -0.18;
    paddleAngle = -2.25; // drawn back behind shoulder ready to swing
    paddleOffsetX = -19;
    paddleOffsetY = -36;
  } else if (yetiAnim === 'hit') {
    const settle = Math.min(1, yetiAnimT / 0.28);
    bodyDrop = 3 * (1 - settle);
    bodyTilt = 0.24 * (1 - settle * 0.35);
    paddleAngle = 0.85 - settle * 0.25;
    paddleOffsetX = 18;
    paddleOffsetY = -40;
  } else if (yetiAnim === 'whiff') {
    const droop = Math.min(1, yetiAnimT / 0.25);
    bodyDrop = 4 * droop;
    bodyTilt = 0.06;
    paddleAngle = 1.9; // dipped down into snow
    paddleOffsetX = 15;
    paddleOffsetY = -20;
  }

  // Painted motion swoop arc behind follow-through swing
  if (yetiAnim === 'hit' && swingSwoopT > 0) {
    const alpha = Math.min(1, swingSwoopT / 0.28);
    ctx.save();
    ctx.globalAlpha = alpha * (0.55 + swingQuality * 0.4);
    ctx.strokeStyle = swingQuality >= 0.72 ? '#fff4b8' : '#ffffff';
    ctx.lineWidth = 6 + swingQuality * 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(8, -42, 46, -2.05, 0.42);
    ctx.stroke();
    ctx.strokeStyle = '#9ce2ff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(8, -42, 52, -1.75, 0.28);
    ctx.stroke();
    ctx.restore();
  }

  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.1;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Sturdy winter boots planted in snow
  ctx.fillStyle = '#2a455c';
  ctx.beginPath();
  ctx.ellipse(-11, -3, 9.5, 5.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(11, -3, 9.5, 5.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Legs
  ctx.fillStyle = '#d7ebf7';
  ctx.beginPath();
  ctx.ellipse(-10, -13, 8, 9, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(10, -13, 8, 9, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Upper body group (tilts & bobs)
  ctx.save();
  ctx.translate(0, -18 + bodyDrop);
  ctx.rotate(bodyTilt);

  // Back arm + wooden snow-paddle (drawn behind torso when coiled)
  const drawPaddleAndArm = () => {
    ctx.save();
    ctx.translate(paddleOffsetX, paddleOffsetY + 18);
    ctx.rotate(paddleAngle);

    // Banded wooden snow-paddle
    ctx.fillStyle = '#8a4e24';
    roundRectPath(ctx, -3, -12, 6, 20, 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#be733b';
    roundRectPath(ctx, -7.5, -48, 15, 38, 6);
    ctx.fill();
    ctx.stroke();

    // Wood grain & highlight stripe
    ctx.fillStyle = '#e6a868';
    ctx.fillRect(-4.5, -44, 3, 29);
    ctx.fillStyle = '#75411c';
    ctx.fillRect(-6.5, -34, 13, 2.5);
    ctx.fillRect(-6.5, -20, 13, 2.5);

    // Dark mitten gripping handle
    ctx.fillStyle = '#2a455c';
    ctx.beginPath();
    ctx.arc(0, -4, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  };

  if (yetiAnim === 'ready') drawPaddleAndArm();

  // Shaggy tufted fur torso silhouette
  ctx.fillStyle = '#f2f9fd';
  ctx.beginPath();
  ctx.moveTo(-23, -4);
  ctx.lineTo(-27, -14);
  ctx.lineTo(-22, -18);
  ctx.lineTo(-25, -27);
  ctx.quadraticCurveTo(-18, -38, 0, -39);
  ctx.quadraticCurveTo(18, -38, 25, -27);
  ctx.lineTo(22, -18);
  ctx.lineTo(27, -13);
  ctx.lineTo(23, -4);
  ctx.quadraticCurveTo(14, 7, 0, 7);
  ctx.quadraticCurveTo(-14, 7, -23, -4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Slate-blue belly oval
  ctx.fillStyle = '#b9d8ec';
  ctx.beginPath();
  ctx.ellipse(2, -11, 14, 13, 0, 0, Math.PI * 2);
  ctx.fill();

  // Shaggy head & cheek tufts
  ctx.fillStyle = '#f2f9fd';
  ctx.beginPath();
  ctx.arc(0, -41, 19, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Cute top fur tuft
  ctx.beginPath();
  ctx.moveTo(-7, -57);
  ctx.lineTo(-3, -64);
  ctx.lineTo(2, -59);
  ctx.lineTo(7, -63);
  ctx.lineTo(9, -56);
  ctx.fill();
  ctx.stroke();

  // Friendly slate-blue snout/face mask
  ctx.fillStyle = '#8db2cc';
  ctx.beginPath();
  ctx.ellipse(2, -39, 13.5, 10.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Rosy cheeks
  ctx.fillStyle = '#f2a2a2';
  ctx.beginPath();
  ctx.ellipse(-7, -36, 3.3, 2, 0, 0, Math.PI * 2);
  ctx.ellipse(11, -36, 3.3, 2, 0, 0, Math.PI * 2);
  ctx.fill();

  // Bright expressive eyes (glance up toward perched or falling snowball)
  const readyLookY = Math.max(-1.8, Math.min(1.4, (45 - ballY) * 0.018));
  const lookUpY = yetiAnim === 'idle' ? -1.4 : yetiAnim === 'ready' ? readyLookY : 0;
  const lookRightX = yetiAnim === 'idle' || yetiAnim === 'ready' ? 1.2 : 0.8;
  const eyeLx = -2.5;
  const eyeRx = 7.5;
  const eyeY = -43;

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(eyeLx, eyeY, 3.7, 0, Math.PI * 2);
  ctx.arc(eyeRx, eyeY, yetiAnim === 'whiff' ? 4.3 : 3.7, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.fillStyle = '#182b3a';
  ctx.beginPath();
  ctx.arc(eyeLx + lookRightX, eyeY + lookUpY, 1.9, 0, Math.PI * 2);
  ctx.arc(eyeRx + lookRightX, eyeY + lookUpY, yetiAnim === 'whiff' ? 1.4 : 1.9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(eyeLx + lookRightX - 0.6, eyeY + lookUpY - 0.7, 0.7, 0, Math.PI * 2);
  ctx.arc(eyeRx + lookRightX - 0.6, eyeY + lookUpY - 0.7, 0.7, 0, Math.PI * 2);
  ctx.fill();

  // Mouth expression
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.7;
  if (yetiAnim === 'hit') {
    // Joyful big grin!
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(2.5, -35, 6.2, 0.05, Math.PI - 0.05);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (yetiAnim === 'whiff') {
    // Funny puzzled wavy mouth
    ctx.beginPath();
    ctx.moveTo(-2, -33);
    ctx.quadraticCurveTo(2.5, -36, 7, -33);
    ctx.stroke();
  } else {
    // Cheerful smile
    ctx.beginPath();
    ctx.arc(2.5, -35.5, 4.2, 0.2, Math.PI - 0.2);
    ctx.stroke();
  }

  // Front shrug mitten for 'whiff', or free balancing arm
  if (yetiAnim === 'whiff') {
    ctx.fillStyle = '#2a455c';
    ctx.beginPath();
    ctx.arc(-25, -24, 5.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Clean vector '?' above head (no emoji)
    ctx.strokeStyle = '#d9483b';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(20, -68, 4.5, Math.PI * 0.9, Math.PI * 0.25);
    ctx.lineTo(20, -60);
    ctx.stroke();
    ctx.fillStyle = '#d9483b';
    ctx.beginPath();
    ctx.arc(20, -56, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }

  if (yetiAnim !== 'ready') drawPaddleAndArm();

  ctx.restore();
  ctx.restore();
}

function drawSnowball(
  ctx: CanvasRenderingContext2D,
  ball: SnowSmashState['ball'],
  groundScreenY: number,
  camX: number,
  zoom: number,
  phase: Phase,
  time: number,
  squashX: number,
  squashY: number,
  reducedMotion: boolean,
): void {
  if (ball.sunk) return;

  const sx = (ball.x - camX) * zoom;
  const perchWobble =
    phase === 'ready' && !reducedMotion ? Math.sin(time * 3.1) * 0.8 : 0;
  const sy = groundScreenY - (ball.y + perchWobble) * zoom;
  const r = ball.radius * zoom;

  // Ground contact shadow when near snow
  if (ball.y < 230) {
    const heightRatio = Math.max(0.15, 1 - ball.y / 230);
    ctx.fillStyle = `rgba(82, 132, 166, ${0.32 * heightRatio})`;
    ctx.beginPath();
    ctx.ellipse(sx, groundScreenY + 1.5 * zoom, r * (0.45 + 0.55 * heightRatio), Math.max(1.5, 3.5 * zoom * heightRatio), 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.save();
  ctx.translate(sx, sy);

  if (!reducedMotion) {
    if (squashX !== 1 || squashY !== 1) {
      ctx.scale(squashX, squashY);
    } else if (phase === 'flight' && !ball.rolling) {
      const spd = Math.hypot(ball.vx, ball.vy);
      if (spd > 180) {
        const ang = Math.atan2(-ball.vy, ball.vx);
        const stretch = 1 + Math.min(0.12, (spd - 180) * 0.00018);
        ctx.rotate(ang);
        ctx.scale(stretch, 1 / stretch);
        ctx.rotate(-ang);
      }
    }
  }

  // Main snow sphere
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();

  // Pale-blue lower crescent shading
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = '#c4e3f5';
  ctx.beginPath();
  ctx.arc(-r * 0.25, -r * 0.25, r * 1.12, 0, Math.PI * 2);
  ctx.rect(-r * 1.5, -r * 1.5, r * 3, r * 3);
  ctx.fill('evenodd');

  // Rotating pebble / dimple specks driven by ball.rot
  ctx.rotate(ball.rot);
  ctx.fillStyle = '#92bdd6';
  for (let i = 0; i < 5; i++) {
    const a = SPECK_ANGLES[i];
    const d = SPECK_DISTS[i] * r;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * d, Math.sin(a) * d, Math.max(1, SPECK_RADII[i] * r), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Crisp cartoon outline
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(1.2, 1.8 * zoom);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();

  ctx.restore();
}

function drawParticlesAndPopups(
  ctx: CanvasRenderingContext2D,
  particles: readonly Particle[],
  popups: readonly Popup[],
  groundScreenY: number,
  camX: number,
  zoom: number,
): void {
  for (let i = 0; i < particles.length; i++) {
    const pt = particles[i];
    if (!pt.active) continue;
    const sx = (pt.x - camX) * zoom;
    const sy = groundScreenY - pt.y * zoom;
    const alpha = Math.max(0, pt.life / pt.maxLife);
    const sz = pt.size * zoom;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = pt.color;

    if (pt.kind === 'ice') {
      ctx.translate(sx, sy);
      ctx.rotate(pt.rot);
      ctx.beginPath();
      ctx.moveTo(0, -sz);
      ctx.lineTo(sz * 0.7, 0);
      ctx.lineTo(0, sz);
      ctx.lineTo(-sz * 0.7, 0);
      ctx.closePath();
      ctx.fill();
    } else if (pt.kind === 'confetti') {
      ctx.translate(sx, sy);
      ctx.rotate(pt.rot);
      ctx.fillRect(-sz, -sz * 0.5, sz * 2, sz);
    } else if (pt.kind === 'spark') {
      ctx.fillRect(sx - sz, sy - sz * 0.25, sz * 2, sz * 0.5);
      ctx.fillRect(sx - sz * 0.25, sy - sz, sz * 0.5, sz * 2);
    } else {
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(1.2, sz), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Crisp comic callout popups
  const popFontSize = Math.max(12, Math.round(13.5 * Math.min(1.2, Math.max(0.9, zoom))));
  ctx.font = `bold ${popFontSize}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < popups.length; i++) {
    const pop = popups[i];
    if (!pop.active) continue;
    const sx = (pop.x - camX) * zoom;
    const sy = groundScreenY - pop.y * zoom;
    const alpha = Math.min(1, (pop.life / pop.maxLife) * 1.5);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = '#ffffff';
    ctx.strokeText(pop.text, sx, sy);
    ctx.fillStyle = pop.color;
    ctx.fillText(pop.text, sx, sy);
    ctx.restore();
  }
}

function drawAltitudeBadge(
  ctx: CanvasRenderingContext2D,
  ball: SnowSmashState['ball'],
  viewW: number,
  groundScreenY: number,
  camX: number,
  zoom: number,
): void {
  const ballTopScreenY = groundScreenY - (ball.y + ball.radius) * zoom;
  if (ballTopScreenY >= 6) return;

  const ballSx = (ball.x - camX) * zoom;
  const clampedX = Math.max(46, Math.min(viewW - 46, ballSx));
  const altM = Math.max(1, Math.round(ball.y / PX_PER_M));
  const text = `${altM}m`;

  ctx.save();
  ctx.font = `bold 12px ${FONT}`;
  const tw = ctx.measureText(text).width;
  const boxW = tw + 24;
  const boxH = 22;
  const bx = clampedX - boxW * 0.5;
  const by = 8;

  ctx.fillStyle = '#18344a';
  roundRectPath(ctx, bx, by, boxW, boxH, 11);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Upward triangle arrow (no emoji)
  ctx.fillStyle = '#ffd24d';
  ctx.beginPath();
  ctx.moveTo(bx + 11, by + 6);
  ctx.lineTo(bx + 6.5, by + 15);
  ctx.lineTo(bx + 15.5, by + 15);
  ctx.closePath();
  ctx.fill();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(text, bx + 19, by + boxH * 0.53);
  ctx.restore();
}

/* ------------------------------- component ------------------------------- */

interface HudSnapshot {
  phase: Phase;
  throwIndex: number;
  throws: readonly number[];
  sunkMask: number;
  currentDistance: number;
  totalDistance: number;
  bestThrow: number;
  bestTotal: number;
  lastSunk: boolean;
  lastNewBest: boolean;
  summaryNewBest: boolean;
  live: string;
}

export default function SnowSmashApp({ windowId, focused }: AppProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const fsTargetRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const savedRef = useRef<SavedStats>(loadSaved());
  const gameRef = useRef<SnowSmashState>();
  if (!gameRef.current) {
    gameRef.current = newGame(undefined, savedRef.current.bestThrow, savedRef.current.bestTotal);
  }

  const eventsRef = useRef<SnowSmashEvent[]>([]);
  const particlesRef = useRef<Particle[]>(createParticlePool());
  const popupsRef = useRef<Popup[]>(createPopupPool());
  const flakesRef = useRef<Flake[]>(createFlakePool());

  const fxRef = useRef({
    camX: -58,
    zoom: 0.85,
    camInit: false,
    shake: 0,
    ballSquashX: 1,
    ballSquashY: 1,
    swingSwoopT: 0,
    swingQuality: 0,
    rollDustT: 0,
    sunkMask: 0,
    lastSunk: false,
    lastNewBest: false,
    summaryNewBest: false,
    prevBestTotal: savedRef.current.bestTotal,
  });

  const isCoarseRef = useRef(
    typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches,
  );

  // Assign fullscreen target to enclosing window element before tracking fullscreen state
  useLayoutEffect(() => {
    const root = rootRef.current;
    fsTargetRef.current =
      (root?.closest('.win, .mwin') as HTMLElement | null) ?? root;
  }, []);
  const isFullscreen = useElementFullscreen(fsTargetRef);

  const visible = usePageVisible();
  const minimized = useOSStore((st) => st.windows[windowId]?.state === 'minimized');
  const { prefs, input } = useSystem();
  const isTouch = input === 'touch' || isCoarseRef.current;
  const active = focused && visible && !minimized;
  const activeRef = useRef(active);
  activeRef.current = active;

  const [hud, setHud] = useState<HudSnapshot>(() => ({
    phase: 'ready',
    throwIndex: 0,
    throws: [],
    sunkMask: 0,
    currentDistance: 0,
    totalDistance: 0,
    bestThrow: savedRef.current.bestThrow,
    bestTotal: savedRef.current.bestTotal,
    lastSunk: false,
    lastNewBest: false,
    summaryNewBest: false,
    live: 'Snow Smash ready. Click or press Space to drop the snowball.',
  }));

  /* ------------------------- pool emitters (zero alloc) ------------------ */

  const spawnParticle = useCallback(
    (
      kind: ParticleKind,
      x: number,
      y: number,
      vx: number,
      vy: number,
      size: number,
      color: string,
      maxLife: number,
      vrot = 0,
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
      slot.kind = kind;
      slot.x = x;
      slot.y = y;
      slot.vx = vx;
      slot.vy = vy;
      slot.size = size;
      slot.rot = 0;
      slot.vrot = vrot;
      slot.color = color;
      slot.life = maxLife;
      slot.maxLife = maxLife;
    },
    [],
  );

  const spawnPopup = useCallback(
    (text: string, x: number, y: number, color: string, maxLife = 0.85) => {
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
      slot.x = x;
      slot.y = y;
      slot.vy = 42;
      slot.color = color;
      slot.life = maxLife;
      slot.maxLife = maxLife;
    },
    [],
  );

  const persistIfBetter = useCallback((s: SnowSmashState) => {
    const saved = savedRef.current;
    let changed = false;
    if (s.bestThrow > saved.bestThrow) {
      saved.bestThrow = s.bestThrow;
      changed = true;
    }
    if (s.bestTotal > saved.bestTotal) {
      saved.bestTotal = s.bestTotal;
      changed = true;
    }
    if (changed) saveStats(saved);
  }, []);

  /* ---------------------------- audio cues ------------------------------- */

  const playSfx = useCallback(
    (ev: SnowSmashEvent) => {
      if (prefs.muted) return;
      switch (ev.type) {
        case 'drop':
          sweep(0, 540, 310, 0.09, 0.055, 'sine');
          break;
        case 'hit':
          noise(0, 0.06, 0.055 + ev.quality * 0.05, 1100 + ev.quality * 750, 'bandpass', 1.4);
          tone(0, 145 + ev.quality * 95, 0.09, 0.065 + ev.quality * 0.05, 'triangle');
          if (ev.quality >= 0.72) {
            sweep(0.02, 340, 660 + ev.quality * 240, 0.14, 0.06, 'sine');
          }
          break;
        case 'whiff':
          sweep(0, 340, 110, 0.24, 0.065, 'triangle');
          noise(0.08, 0.09, 0.04, 380, 'lowpass', 1.0);
          break;
        case 'bounce':
          noise(0, 0.065, Math.min(0.065, 0.025 + ev.vy * 0.00014), 520, 'lowpass', 1.0);
          sweep(0, 185, 105, 0.07, 0.038, 'sine');
          break;
        case 'ice_skip':
          tone(0, 980, 0.09, 0.042, 'sine');
          tone(0.03, 1340, 0.11, 0.038, 'triangle');
          noise(0, 0.05, 0.03, 2800, 'highpass', 1.2);
          break;
        case 'bump':
          sweep(0, 220, 480, 0.12, 0.065, 'triangle');
          noise(0, 0.06, 0.04, 720, 'bandpass', 1.1);
          break;
        case 'seal':
          sweep(0, 360, 720, 0.14, 0.075, 'triangle');
          tone(0.07, 880, 0.12, 0.05, 'sine');
          tone(0.14, 1046.5, 0.14, 0.045, 'sine');
          break;
        case 'splash':
          noise(0, 0.18, 0.075, 900, 'bandpass', 0.9);
          sweep(0, 480, 140, 0.18, 0.065, 'sine');
          tone(0.11, 620, 0.07, 0.038, 'sine');
          break;
        case 'flag_pass':
          tone(0, 659.25, 0.12, 0.06, 'triangle');
          tone(0.08, 880, 0.18, 0.065, 'sine');
          break;
        case 'newbest':
          tone(0, 523.25, 0.14, 0.065, 'triangle');
          tone(0.09, 659.25, 0.14, 0.065, 'triangle');
          tone(0.18, 1046.5, 0.28, 0.075, 'sine');
          break;
        case 'summary':
          tone(0, 440, 0.14, 0.055, 'triangle');
          tone(0.1, 554.37, 0.14, 0.055, 'triangle');
          tone(0.2, 659.25, 0.26, 0.065, 'sine');
          break;
        default:
          break;
      }
    },
    [prefs.muted],
  );

  /* -------------------------- event handler ------------------------------ */

  const handleEvents = useCallback(
    (events: SnowSmashEvent[], s: SnowSmashState) => {
      if (events.length === 0) return;
      const fx = fxRef.current;

      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        playSfx(ev);

        switch (ev.type) {
          case 'drop':
            fx.lastSunk = false;
            fx.lastNewBest = false;
            break;
          case 'hit': {
            fx.swingSwoopT = 0.28;
            fx.swingQuality = ev.quality;
            if (!prefs.reducedMotion) {
              fx.shake = Math.max(fx.shake, 0.12 + ev.quality * 0.16);
              fx.ballSquashX = 1.24;
              fx.ballSquashY = 0.80;
            }
            const count = ev.quality >= 0.72 ? 12 : 7;
            for (let k = 0; k < count; k++) {
              const spd = 70 + ((k * 43) % 160);
              const vy = 40 + ((k * 61) % 170);
              spawnParticle(
                ev.quality >= 0.72 && k % 3 === 0 ? 'spark' : 'snow',
                DROP_X + 6,
                s.ball.y,
                spd,
                vy,
                k % 3 === 0 ? 4 : 3,
                ev.quality >= 0.72 && k % 3 === 0 ? '#ffd24d' : '#ffffff',
                0.48,
              );
            }
            if (ev.quality >= 0.85) {
              spawnPopup('Sweet Spot', DROP_X + 55, s.ball.y + 32, '#d44336', 0.85);
            }
            break;
          }
          case 'whiff':
            for (let k = 0; k < 8; k++) {
              const dir = k % 2 === 0 ? -1 : 1;
              spawnParticle(
                'snow',
                ev.x + dir * (6 + k * 2),
                4,
                dir * (35 + k * 14),
                35 + k * 12,
                3.5,
                '#ffffff',
                0.45,
              );
            }
            spawnPopup('Whiff', ev.x + 12, 54, '#294961', 0.75);
            break;
          case 'bounce': {
            if (!prefs.reducedMotion) {
              fx.ballSquashX = 1.2;
              fx.ballSquashY = 0.82;
            }
            for (let k = 0; k < 6; k++) {
              const side = k % 2 === 0 ? -1 : 1;
              spawnParticle(
                'snow',
                ev.x + side * 4,
                2,
                side * (30 + k * 16) + s.ball.vx * 0.15,
                30 + k * 14,
                3,
                '#ffffff',
                0.38,
              );
            }
            break;
          }
          case 'ice_skip': {
            for (let k = 0; k < 8; k++) {
              spawnParticle(
                'ice',
                ev.x,
                4,
                s.ball.vx * 0.25 + (k - 3) * 28,
                55 + (k % 4) * 28,
                4,
                k % 2 === 0 ? '#b9f1fc' : '#ffffff',
                0.42,
                (k % 2 === 0 ? 1 : -1) * 7,
              );
            }
            break;
          }
          case 'bump': {
            if (!prefs.reducedMotion) {
              fx.shake = Math.max(fx.shake, 0.14);
            }
            for (let k = 0; k < 9; k++) {
              spawnParticle(
                'snow',
                ev.x + (k - 4) * 4,
                14,
                (k - 4) * 32 + ev.vx * 0.15,
                75 + (k % 3) * 35,
                3.5,
                '#ffffff',
                0.45,
              );
            }
            spawnPopup('Snow Bump', ev.x, 48, '#1f638a', 0.72);
            break;
          }
          case 'seal': {
            if (!prefs.reducedMotion) {
              fx.shake = Math.max(fx.shake, 0.2);
              fx.ballSquashX = 0.84;
              fx.ballSquashY = 1.2;
            }
            for (let k = 0; k < 12; k++) {
              const ang = (k * Math.PI * 2) / 12;
              const spd = 75 + (k % 3) * 40;
              spawnParticle(
                k % 2 === 0 ? 'spark' : 'snow',
                ev.x,
                26,
                Math.cos(ang) * spd,
                Math.sin(ang) * spd + 65,
                4,
                k % 2 === 0 ? '#ffd24d' : '#ffffff',
                0.55,
              );
            }
            spawnPopup('Seal Boost', ev.x, 62, '#d44336', 0.85);
            break;
          }
          case 'splash': {
            if (!prefs.reducedMotion) {
              fx.shake = Math.max(fx.shake, 0.16);
            }
            for (let k = 0; k < 16; k++) {
              const spread = (k - 7.5) * 18;
              spawnParticle(
                'water',
                ev.x + (k % 3 - 1) * 4,
                4,
                spread,
                110 + (k % 5) * 45,
                k % 3 === 0 ? 4 : 3,
                k % 2 === 0 ? '#4db8e8' : '#e6f8ff',
                0.62,
              );
            }
            spawnPopup('Splash', ev.x, 54, '#144c70', 0.85);
            break;
          }
          case 'flag_pass': {
            for (let k = 0; k < 16; k++) {
              spawnParticle(
                'confetti',
                ev.x,
                62,
                (k - 7.5) * 26,
                85 + (k % 4) * 35,
                3.5,
                CONFETTI_COLORS[k % CONFETTI_COLORS.length],
                0.95,
                (k % 2 === 0 ? 1 : -1) * 9,
              );
            }
            spawnPopup('Past Best', ev.x, 96, '#d44336', 0.9);
            break;
          }
          case 'landed': {
            fx.lastSunk = ev.sunk;
            if (ev.sunk) {
              fx.sunkMask |= 1 << ev.throwIndex;
            }
            persistIfBetter(s);
            break;
          }
          case 'newbest': {
            fx.lastNewBest = true;
            for (let k = 0; k < 18; k++) {
              spawnParticle(
                'confetti',
                ev.x,
                48,
                (k - 8.5) * 26,
                100 + (k % 5) * 36,
                3.8,
                CONFETTI_COLORS[k % CONFETTI_COLORS.length],
                1.05,
                (k % 2 === 0 ? 1 : -1) * 10,
              );
            }
            spawnPopup('New Best', ev.x, 82, '#d44336', 1.0);
            break;
          }
          case 'summary': {
            fx.summaryNewBest =
              ev.totalDistance > 0 && ev.totalDistance > fx.prevBestTotal;
            persistIfBetter(s);
            break;
          }
          default:
            break;
        }
      }
    },
    [persistIfBetter, playSfx, spawnParticle, spawnPopup],
  );

  /* ------------------------- sync HUD snapshot --------------------------- */

  const syncHudFromState = useCallback((s: SnowSmashState) => {
    const fx = fxRef.current;
    const saved = savedRef.current;
    const bestThrow = Math.max(saved.bestThrow, s.bestThrow);
    const bestTotal = Math.max(saved.bestTotal, s.bestTotal);
    const throwIndex = Math.min(THROWS_PER_GAME - 1, s.throws.length);

    setHud((prev) => {
      const throwsChanged =
        prev.throws.length !== s.throws.length ||
        (s.throws.length === 0 && prev.throws.length > 0);
      if (
        !throwsChanged &&
        prev.phase === s.phase &&
        prev.throwIndex === throwIndex &&
        prev.sunkMask === fx.sunkMask &&
        prev.currentDistance === s.currentDistance &&
        prev.totalDistance === s.totalDistance &&
        prev.bestThrow === bestThrow &&
        prev.bestTotal === bestTotal &&
        prev.lastSunk === fx.lastSunk &&
        prev.lastNewBest === fx.lastNewBest &&
        prev.summaryNewBest === fx.summaryNewBest
      ) {
        return prev;
      }

      let live = prev.live;
      if (s.phase === 'landed' && prev.phase !== 'landed') {
        const last = s.throws[s.throws.length - 1] ?? 0;
        live = fx.lastSunk
          ? `Splash at ${last.toFixed(1)} meters.`
          : last <= 0
            ? 'Whiff, 0.0 meters.'
            : `Throw ${s.throws.length}: ${last.toFixed(1)} meters.${fx.lastNewBest ? ' New best throw.' : ''}`;
      } else if (s.phase === 'summary' && prev.phase !== 'summary') {
        live = `Series complete. Total ${s.totalDistance.toFixed(1)} meters. Best throw ${bestThrow.toFixed(1)} meters. Press Space or R to play again.`;
      }

      return {
        phase: s.phase,
        throwIndex,
        throws: throwsChanged ? s.throws.slice() : prev.throws,
        sunkMask: fx.sunkMask,
        currentDistance: s.currentDistance,
        totalDistance: s.totalDistance,
        bestThrow,
        bestTotal,
        lastSunk: fx.lastSunk,
        lastNewBest: fx.lastNewBest,
        summaryNewBest: fx.summaryNewBest,
        live,
      };
    });
  }, []);

  /* --------------------------- restart & actions ------------------------- */

  const handleRestart = useCallback(() => {
    const s = gameRef.current!;
    persistIfBetter(s);
    const fx = fxRef.current;
    fx.prevBestTotal = Math.max(savedRef.current.bestTotal, s.bestTotal);
    restart(s);
    fx.camInit = false;
    fx.shake = 0;
    fx.ballSquashX = 1;
    fx.ballSquashY = 1;
    fx.swingSwoopT = 0;
    fx.rollDustT = 0;
    fx.sunkMask = 0;
    fx.lastSunk = false;
    fx.lastNewBest = false;
    fx.summaryNewBest = false;

    const particles = particlesRef.current;
    for (let i = 0; i < particles.length; i++) particles[i].active = false;
    const popups = popupsRef.current;
    for (let i = 0; i < popups.length; i++) popups[i].active = false;

    syncHudFromState(s);
    canvasRef.current?.focus({ preventScroll: true });
  }, [persistIfBetter, syncHudFromState]);

  const triggerPrimary = useCallback(() => {
    const s = gameRef.current!;
    const ev = eventsRef.current;
    ev.length = 0;
    const wasSummary = s.phase === 'summary';
    const acted = pressAction(s, ev);
    if (acted && wasSummary) {
      const fx = fxRef.current;
      fx.prevBestTotal = Math.max(savedRef.current.bestTotal, s.bestTotal);
      fx.camInit = false;
      fx.shake = 0;
      fx.ballSquashX = 1;
      fx.ballSquashY = 1;
      fx.swingSwoopT = 0;
      fx.rollDustT = 0;
      fx.sunkMask = 0;
      fx.lastSunk = false;
      fx.lastNewBest = false;
      fx.summaryNewBest = false;
      const particles = particlesRef.current;
      for (let i = 0; i < particles.length; i++) particles[i].active = false;
      const popups = popupsRef.current;
      for (let i = 0; i < popups.length; i++) popups[i].active = false;
    }
    handleEvents(ev, s);
    syncHudFromState(s);
  }, [handleEvents, syncHudFromState]);

  /* ---------------------------- keyboard --------------------------------- */

  useEffect(() => {
    if (!active) return;
    canvasRef.current?.focus({ preventScroll: true });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === 'KeyR') {
        if (!e.repeat) {
          e.preventDefault();
          handleRestart();
        }
        return;
      }

      if (e.code === 'Space' || e.code === 'Enter') {
        if ((e.target as HTMLElement | null)?.tagName === 'BUTTON') {
          return;
        }
        e.preventDefault();
        if (!e.repeat) {
          triggerPrimary();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [active, handleRestart, triggerPrimary]);

  /* --------------------------- pointer / touch --------------------------- */

  const onCanvasPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      e.currentTarget.focus({ preventScroll: true });
      if (!activeRef.current) return;
      if (e.pointerType !== 'touch' && e.button !== 0) return;
      triggerPrimary();
    },
    [triggerPrimary],
  );

  /* ----------------------------- render scene ---------------------------- */

  const drawScene = useCallback(
    (s: SnowSmashState, dt: number) => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;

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

      const viewW = cw;
      const viewH = ch;
      const groundScreenY = viewH - Math.max(38, Math.min(72, viewH * 0.14));

      // Smart Camera targets
      const minWorldW = Math.min(810, Math.max(540, viewW * 1.25));
      const readyZoom = Math.max(0.32, Math.min((groundScreenY - 24) / 290, viewW / minWorldW));
      const flightBaseZoom = Math.max(0.32, Math.min((groundScreenY - 24) / 275, readyZoom * 1.08));

      let targetZoom = readyZoom;
      let targetCamX = -58;

      if (s.phase === 'flight') {
        const availH = Math.max(80, groundScreenY - 36);
        const neededH = Math.max(250, s.ball.y + s.ball.radius + 52);
        const heightZoom = availH / neededH;
        const minFlightZoom = Math.max(0.28, flightBaseZoom * 0.42);
        targetZoom = Math.max(minFlightZoom, Math.min(flightBaseZoom, heightZoom));

        const lead = Math.min(260, Math.max(30, s.ball.vx * 0.25));
        targetCamX = Math.max(-58, s.ball.x + lead * 0.45 - (viewW * 0.34) / targetZoom);
      } else if (s.phase === 'landed') {
        targetZoom = Math.min(flightBaseZoom * 1.04, readyZoom * 1.12);
        targetCamX = Math.max(-58, s.ball.x - (viewW * 0.42) / targetZoom);
      }

      const fx = fxRef.current;
      if (!fx.camInit || (s.phase === 'ready' && Math.abs(fx.camX - targetCamX) > 280)) {
        fx.camX = targetCamX;
        fx.zoom = targetZoom;
        fx.camInit = true;
      } else if (dt > 0) {
        const camFollow = 1 - Math.exp(-8.5 * dt);
        const zoomFollow = 1 - Math.exp(-6 * dt);
        fx.camX += (targetCamX - fx.camX) * camFollow;
        fx.zoom += (targetZoom - fx.zoom) * zoomFollow;
      }

      let camX = fx.camX;
      let camGroundY = groundScreenY;
      if (fx.shake > 0 && !prefs.reducedMotion) {
        const mag = fx.shake * 10;
        camX += (Math.sin(s.time * 72) * mag) / Math.max(0.3, fx.zoom);
        camGroundY += Math.cos(s.time * 61) * mag;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      drawSkyAndParallax(
        ctx,
        viewW,
        viewH,
        camGroundY,
        camX,
        fx.zoom,
        s.time,
        flakesRef.current,
        prefs.reducedMotion,
      );

      drawGroundAndSigns(ctx, viewW, viewH, camGroundY, camX, fx.zoom);

      drawCliffAndStrikeZone(
        ctx,
        camGroundY,
        camX,
        fx.zoom,
        s.phase,
        s.ball.y,
        s.time,
        prefs.reducedMotion,
      );

      drawFeatures(
        ctx,
        s.features,
        viewW,
        camGroundY,
        camX,
        fx.zoom,
        s.time,
        prefs.reducedMotion,
      );

      drawBestFlag(
        ctx,
        s.bestFlagX,
        s.bestThrow,
        viewW,
        camGroundY,
        camX,
        fx.zoom,
        s.time,
        s.passedFlag,
        prefs.reducedMotion,
      );

      drawYeti(
        ctx,
        camGroundY,
        camX,
        fx.zoom,
        s.yetiAnim,
        s.yetiAnimT,
        s.ball.y,
        s.time,
        fx.swingSwoopT,
        fx.swingQuality,
        prefs.reducedMotion,
      );

      drawSnowball(
        ctx,
        s.ball,
        camGroundY,
        camX,
        fx.zoom,
        s.phase,
        s.time,
        fx.ballSquashX,
        fx.ballSquashY,
        prefs.reducedMotion,
      );

      drawParticlesAndPopups(
        ctx,
        particlesRef.current,
        popupsRef.current,
        camGroundY,
        camX,
        fx.zoom,
      );

      if (s.phase === 'flight') {
        drawAltitudeBadge(ctx, s.ball, viewW, camGroundY, camX, fx.zoom);
      }
    },
    [prefs.reducedMotion],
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
      const relax = 1 - Math.exp(-15 * dt);
      fx.ballSquashX += (1 - fx.ballSquashX) * relax;
      fx.ballSquashY += (1 - fx.ballSquashY) * relax;
      if (fx.shake > 0) fx.shake = Math.max(0, fx.shake - dt);
      if (fx.swingSwoopT > 0) fx.swingSwoopT = Math.max(0, fx.swingSwoopT - dt);

      if (
        s.phase === 'flight' &&
        s.ball.rolling &&
        !s.ball.onIce &&
        s.ball.vx > 45 &&
        !prefs.reducedMotion
      ) {
        fx.rollDustT += dt;
        if (fx.rollDustT >= 0.065) {
          fx.rollDustT -= 0.065;
          spawnParticle(
            'snow',
            s.ball.x - s.ball.radius * 0.7,
            2.5,
            -s.ball.vx * 0.15 - 18,
            42 + s.ball.radius * 1.4,
            3.2,
            '#ffffff',
            0.36,
          );
        }
      } else {
        fx.rollDustT = 0;
      }

      // Ambient snow drift (frozen when reducedMotion)
      if (!prefs.reducedMotion) {
        const flakes = flakesRef.current;
        for (let i = 0; i < flakes.length; i++) {
          const fl = flakes[i];
          fl.x += (fl.vx + Math.sin(s.time * 1.3 + i) * 0.008) * dt;
          fl.y += fl.vy * dt;
          if (fl.y > 1) fl.y -= 1;
          if (fl.x < 0) fl.x += 1;
          else if (fl.x > 1) fl.x -= 1;
        }
      }

      // Preallocated particles
      const particles = particlesRef.current;
      for (let i = 0; i < particles.length; i++) {
        const pt = particles[i];
        if (!pt.active) continue;
        pt.life -= dt;
        if (pt.life <= 0) {
          pt.active = false;
          continue;
        }
        const grav = pt.kind === 'confetti' ? 140 : 420;
        pt.vy -= grav * dt;
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.rot += pt.vrot * dt;
      }

      // Preallocated popups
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
        pop.vy *= 1 - Math.min(1, 2.5 * dt);
      }

      drawScene(s, dt);
      syncHudFromState(s);
    },
    active,
  );

  // Repaint on mount, motion/pref changes, and canvas resize even while paused
  useEffect(() => {
    const repaint = () => {
      drawScene(gameRef.current!, 0);
    };
    repaint();
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(repaint);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [drawScene]);

  // Compute best throw index in current series for summary highlight
  let seriesBestIdx = -1;
  let seriesBestVal = 0;
  for (let i = 0; i < hud.throws.length; i++) {
    if (hud.throws[i] > seriesBestVal) {
      seriesBestVal = hud.throws[i];
      seriesBestIdx = i;
    }
  }

  const lastThrowDist = hud.throws.length > 0 ? hud.throws[hud.throws.length - 1] : 0;

  return (
    <div ref={rootRef} className="snowsmash">
      <header className="snowsmash__bar">
        <div className="snowsmash__slots" aria-label="Five throw slots">
          {Array.from({ length: THROWS_PER_GAME }, (_, i) => {
            const done = i < hud.throws.length;
            const isActive =
              !done &&
              i === hud.throwIndex &&
              hud.phase !== 'summary' &&
              hud.phase !== 'landed';
            const sunk = Boolean(hud.sunkMask & (1 << i));
            const cls = [
              'snowsmash__slot',
              isActive ? 'snowsmash__slot--active' : '',
              done ? 'snowsmash__slot--done' : '',
              done && sunk ? 'snowsmash__slot--sunk' : '',
            ]
              .filter(Boolean)
              .join(' ');
            const val = done ? hud.throws[i].toFixed(1) : String(i + 1);
            return (
              <span
                key={i}
                className={cls}
                title={done ? `Throw ${i + 1}: ${hud.throws[i].toFixed(1)} m` : `Throw ${i + 1}`}
              >
                {val}
              </span>
            );
          })}
        </div>

        <div className="snowsmash__stats">
          <div className="snowsmash__stat">
            <span className="snowsmash__stat-label">Dist</span>
            <b>{hud.currentDistance.toFixed(1)}m</b>
          </div>
          <div className="snowsmash__stat">
            <span className="snowsmash__stat-label">Total</span>
            <b>{hud.totalDistance.toFixed(1)}m</b>
          </div>
          <div className="snowsmash__stat">
            <span className="snowsmash__stat-label">Best</span>
            <b>{hud.bestThrow.toFixed(1)}m</b>
          </div>
        </div>

        <span className="snowsmash__spacer" />

        <div className="snowsmash__actions">
          <button
            type="button"
            className="snowsmash__btn"
            title="Restart series (R)"
            aria-label="Restart series"
            onClick={(e) => {
              e.currentTarget.blur();
              handleRestart();
            }}
          >
            <RestartSvg />
            <span className={isTouch ? undefined : 'snowsmash__btn-word'}>Restart</span>
            {!isTouch && <span>(R)</span>}
          </button>
          <button
            type="button"
            className="snowsmash__icon-btn"
            title={isFullscreen ? 'Exit full screen' : 'Full screen'}
            aria-label={isFullscreen ? 'Exit full screen' : 'Toggle full screen'}
            aria-pressed={isFullscreen}
            onClick={(e) => {
              e.currentTarget.blur();
              const host =
                (e.currentTarget.closest('.win, .mwin') as HTMLElement | null) ?? rootRef.current;
              fsTargetRef.current = host;
              if (host) toggleGameFullscreen(host);
              canvasRef.current?.focus({ preventScroll: true });
            }}
          >
            <FullscreenSvg active={isFullscreen} />
          </button>
        </div>
      </header>

      <div className="snowsmash__stage">
        <canvas
          ref={canvasRef}
          className="snowsmash__canvas"
          tabIndex={0}
          onPointerDown={onCanvasPointerDown}
          aria-label="Snow Smash arctic launch game. Click or press Space to drop the snowball, then click or press Space to hit it."
        />

        {active && hud.phase === 'ready' && (
          <div className="snowsmash__prompt" aria-hidden="true">
            {isTouch ? 'Tap to drop' : 'Click or Space to drop'}
          </div>
        )}

        {active && hud.phase === 'dropping' && (
          <div className="snowsmash__prompt" aria-hidden="true">
            {isTouch ? 'Tap to hit' : 'Click or Space to hit'}
          </div>
        )}

        {active && hud.phase === 'landed' && (
          <div className="snowsmash__prompt snowsmash__prompt--landed" aria-hidden="true">
            <span className="snowsmash__prompt-main">
              {hud.lastSunk
                ? `Splash · ${lastThrowDist.toFixed(1)} m`
                : lastThrowDist <= 0
                  ? 'Whiff · 0.0 m'
                  : `${lastThrowDist.toFixed(1)} m`}
              {hud.lastNewBest && <span className="snowsmash__badge">New Best</span>}
            </span>
            <span className="snowsmash__prompt-sub">
              {isTouch ? 'Tap for next' : 'Click or Space for next'}
            </span>
          </div>
        )}

        {!active && (
          <div className="snowsmash__overlay snowsmash__overlay--paused">
            <strong>PAUSED</strong>
            <span>Click the window to resume</span>
          </div>
        )}

        {active && hud.phase === 'summary' && (
          <div
            className="snowsmash__overlay"
            onPointerDown={(e) => {
              if (e.target === e.currentTarget) triggerPrimary();
            }}
          >
            <div className="snowsmash__card" role="region" aria-label="Series scorecard">
              <div className="snowsmash__card-head">
                <h2 className="snowsmash__card-title">Series Complete</h2>
                {hud.summaryNewBest && <span className="snowsmash__badge">New Best</span>}
              </div>

              <div className="snowsmash__throws-list">
                {Array.from({ length: THROWS_PER_GAME }, (_, i) => {
                  const val = hud.throws[i] ?? 0;
                  const isPeak = i === seriesBestIdx && seriesBestVal > 0;
                  return (
                    <div
                      key={i}
                      className={`snowsmash__throw-cell${isPeak ? ' snowsmash__throw-cell--peak' : ''}`}
                    >
                      <span>#{i + 1}</span>
                      <b>{val.toFixed(1)}m</b>
                    </div>
                  );
                })}
              </div>

              <div className="snowsmash__totals">
                <div className="snowsmash__total-cell snowsmash__total-cell--accent">
                  <span>Total</span>
                  <b>{hud.totalDistance.toFixed(1)}m</b>
                </div>
                <div className="snowsmash__total-cell">
                  <span>Best Throw</span>
                  <b>{hud.bestThrow.toFixed(1)}m</b>
                </div>
                <div className="snowsmash__total-cell">
                  <span>Best Series</span>
                  <b>{hud.bestTotal.toFixed(1)}m</b>
                </div>
              </div>

              <button type="button" className="snowsmash__cta" onClick={handleRestart}>
                {isTouch ? 'Play Again' : 'Play Again (Space)'}
              </button>
            </div>
          </div>
        )}
      </div>

      <footer className="snowsmash__keys">
        Click / Space: Drop &amp; Hit · R: Restart
      </footer>
      <div className="sr-only" aria-live="polite">
        {hud.live}
      </div>
    </div>
  );
}
