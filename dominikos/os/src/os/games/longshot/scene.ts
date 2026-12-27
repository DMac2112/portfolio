// Long Shot — Paper-Cut Hills at Dusk. Flat layered cardstock, one ink outline, zero per-frame allocations.
import {
  MAX_HP, MUZZLE_LEN, WIND_MAX, WORLD_H, WORLD_W,
  muzzlePos, terrainAt, type AmmoType, type CannonState, type LongShotState, type Projectile,
} from './engine';

export const INK = '#241c24';

const CREAM = '#fae8c4';
const MOON_FILL = '#fae5b0';
const RED_COAT = '#c9403a';
const BLUE_COAT = '#3d73b8';
const WALNUT = '#8c5230';
const WALNUT_DARK = '#5e351e';
const BRASS = '#e0aa4b';
const IRON = '#343744';
const IRON_LIT = '#4d5263';
const GOLD_HALO = '#f6cf6b';

const TURF = '#5c734c';
const TURF_LIT = '#7d9666';
const CLAY = '#9e5642';
const CLAY_LIT = '#ba6d56';
const OCHRE = '#b5824a';
const OCHRE_LIT = '#cfa065';
const EARTH_BODY = '#2e2236';
const EARTH_DEEP = '#241a2b';

const TAU = Math.PI * 2;
const LEAF_COLORS: readonly string[] = ['#e8924f', '#d65a47', '#f0c46c'];
const PAINT_FONT = '"Trebuchet MS", "Segoe UI", Tahoma, sans-serif';

export type ClodKind = 'dirt' | 'soil' | 'spark';

/** What part of the valley is on screen, in world units. `k` is screen pixels per unit. */
export interface View {
  k: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** Drawing size-up for cannons, shots and marks on small screens. */
  boost: number;
  names: readonly [string, string];
  showArrow: boolean;
}

export interface DragGuide {
  maxDrag: number;
  cancelR: number;
  active: boolean;
  cancelled: boolean;
  /** Length of the drag so far, in world units. */
  length: number;
  moved: boolean;
  touch?: boolean;
}

// ------------------------------- effects pools ------------------------------

interface Leaf {
  x: number;
  y: number;
  vy: number;
  phase: number;
  rot: number;
  size: number;
  color: string;
}

interface Puff {
  life: number;
  maxLife: number;
  x: number;
  y: number;
  r: number;
}

interface Burst {
  life: number;
  maxLife: number;
  x: number;
  y: number;
  radius: number;
}

interface Clod {
  life: number;
  maxLife: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  size: number;
  kind: ClodKind;
}

interface Label {
  life: number;
  maxLife: number;
  x: number;
  y: number;
  text: string;
  color: string;
}

export interface Fx {
  leaves: Leaf[];
  puffs: Puff[];
  bursts: Burst[];
  clods: Clod[];
  labels: Label[];
  puffNext: number;
  burstNext: number;
  clodNext: number;
  labelNext: number;
  shakeMag: number;
  shakePhase: number;
}

/** Deterministic pseudo-random helper in [0, 1). */
function wear(i: number): number {
  const v = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
}

function seedLeaves(leaves: Leaf[]): void {
  for (let i = 0; i < leaves.length; i++) {
    const l = leaves[i];
    l.x = wear(i * 13 + 1) * WORLD_W;
    l.y = 26 + wear(i * 17 + 3) * 260;
    l.vy = 10 + wear(i * 19 + 5) * 14;
    l.phase = wear(i * 23 + 7) * TAU;
    l.rot = wear(i * 29 + 11) * TAU;
    l.size = 3.2 + wear(i * 31 + 13) * 2.2;
    l.color = LEAF_COLORS[i % LEAF_COLORS.length];
  }
}

export function createFx(): Fx {
  const leaves: Leaf[] = new Array(18);
  for (let i = 0; i < 18; i++) {
    leaves[i] = { x: 0, y: 0, vy: 12, phase: 0, rot: 0, size: 4, color: LEAF_COLORS[0] };
  }
  seedLeaves(leaves);

  const puffs: Puff[] = new Array(16);
  for (let i = 0; i < 16; i++) {
    puffs[i] = { life: 0, maxLife: 0.45, x: 0, y: 0, r: 10 };
  }

  const bursts: Burst[] = new Array(8);
  for (let i = 0; i < 8; i++) {
    bursts[i] = { life: 0, maxLife: 0.34, x: 0, y: 0, radius: 36 };
  }

  const clods: Clod[] = new Array(48);
  for (let i = 0; i < 48; i++) {
    clods[i] = { life: 0, maxLife: 0.7, x: 0, y: 0, vx: 0, vy: 0, rot: 0, size: 4, kind: 'dirt' };
  }

  const labels: Label[] = new Array(12);
  for (let i = 0; i < 12; i++) {
    labels[i] = { life: 0, maxLife: 1.0, x: 0, y: 0, text: '', color: CREAM };
  }

  return {
    leaves,
    puffs,
    bursts,
    clods,
    labels,
    puffNext: 0,
    burstNext: 0,
    clodNext: 0,
    labelNext: 0,
    shakeMag: 0,
    shakePhase: 0,
  };
}

export function clearFx(fx: Fx): void {
  for (let i = 0; i < fx.puffs.length; i++) fx.puffs[i].life = 0;
  for (let i = 0; i < fx.bursts.length; i++) fx.bursts[i].life = 0;
  for (let i = 0; i < fx.clods.length; i++) fx.clods[i].life = 0;
  for (let i = 0; i < fx.labels.length; i++) fx.labels[i].life = 0;
  fx.shakeMag = 0;
  seedLeaves(fx.leaves);
}

export function addPuff(fx: Fx, x: number, y: number, scale = 1): void {
  const p = fx.puffs[fx.puffNext % fx.puffs.length];
  fx.puffNext += 1;
  p.maxLife = 0.42;
  p.life = p.maxLife;
  p.x = x;
  p.y = y;
  p.r = 9 * scale;
}

export function addBurst(fx: Fx, x: number, y: number, radius: number): void {
  const b = fx.bursts[fx.burstNext % fx.bursts.length];
  fx.burstNext += 1;
  b.maxLife = 0.34;
  b.life = b.maxLife;
  b.x = x;
  b.y = y;
  b.radius = radius;
}

export function addClods(fx: Fx, x: number, y: number, kind: ClodKind, count: number): void {
  for (let i = 0; i < count; i++) {
    const cl = fx.clods[fx.clodNext % fx.clods.length];
    fx.clodNext += 1;
    const spread = (i / Math.max(1, count)) * Math.PI + (Math.random() - 0.5) * 0.45;
    const speed = kind === 'spark' ? 95 + Math.random() * 110 : 70 + Math.random() * 165;
    cl.maxLife = kind === 'spark' ? 0.38 : 0.72;
    cl.life = cl.maxLife;
    cl.x = x + (Math.random() - 0.5) * 8;
    cl.y = y - 2;
    cl.vx = Math.cos(spread) * speed * (i % 2 === 0 ? 1 : -1);
    cl.vy = -Math.abs(Math.sin(spread)) * speed - (kind === 'spark' ? 50 : 85);
    cl.rot = Math.random() * TAU;
    cl.size = kind === 'spark' ? 2.8 : 3 + Math.random() * 3.2;
    cl.kind = kind;
  }
}

export function addLabel(fx: Fx, x: number, y: number, text: string, color: string): void {
  const l = fx.labels[fx.labelNext % fx.labels.length];
  fx.labelNext += 1;
  l.maxLife = 1.05;
  l.life = l.maxLife;
  l.x = Math.max(54, Math.min(WORLD_W - 54, x));
  l.y = Math.max(40, Math.min(WORLD_H - 22, y));
  l.text = text;
  l.color = color;
}

export function addShake(fx: Fx, mag: number): void {
  if (mag > fx.shakeMag) fx.shakeMag = mag;
}

export function stepFx(fx: Fx, dt: number, wind: number, still: boolean): void {
  if (!still) {
    for (let i = 0; i < fx.leaves.length; i++) {
      const l = fx.leaves[i];
      l.phase += dt * 2.1;
      l.rot += dt * (1.4 + (i % 3) * 0.55);
      l.x += (wind * 0.55 + Math.sin(l.phase) * 14) * dt;
      l.y += (l.vy + Math.cos(l.phase * 1.4) * 5) * dt;
      if (l.x < -16) l.x += WORLD_W + 32;
      else if (l.x > WORLD_W + 16) l.x -= WORLD_W + 32;
      if (l.y > 315) {
        l.y = -12;
        l.x = wear(i * 41 + Math.floor(l.phase * 10)) * WORLD_W;
      }
    }
    if (fx.shakeMag > 0.05) {
      fx.shakeMag = Math.max(0, fx.shakeMag - dt * 22);
      fx.shakePhase += dt * 52;
    } else {
      fx.shakeMag = 0;
    }
  } else {
    fx.shakeMag = 0;
  }

  for (let i = 0; i < fx.puffs.length; i++) {
    const p = fx.puffs[i];
    if (p.life > 0) {
      p.life = Math.max(0, p.life - dt);
      if (!still) {
        p.x += wind * 0.28 * dt;
        p.y -= 18 * dt;
      }
    }
  }
  for (let i = 0; i < fx.bursts.length; i++) {
    const b = fx.bursts[i];
    if (b.life > 0) b.life = Math.max(0, b.life - dt);
  }
  for (let i = 0; i < fx.clods.length; i++) {
    const cl = fx.clods[i];
    if (cl.life <= 0) continue;
    cl.life = Math.max(0, cl.life - dt);
    cl.vy += 420 * dt;
    cl.x += cl.vx * dt;
    cl.y += cl.vy * dt;
    cl.rot += 7 * dt;
  }
  for (let i = 0; i < fx.labels.length; i++) {
    const l = fx.labels[i];
    if (l.life > 0) {
      l.life = Math.max(0, l.life - dt);
      if (!still) {
        l.y -= 28 * dt;
      }
    }
  }
}

// --------------------------------- helpers ---------------------------------

type Ctx = CanvasRenderingContext2D;

function paint(c: Ctx, fill: string, line = 2): void {
  c.fillStyle = fill;
  c.fill();
  if (line > 0) {
    c.lineWidth = line;
    c.strokeStyle = INK;
    c.stroke();
  }
}

function disc(c: Ctx, x: number, y: number, r: number, fill: string, line = 2): void {
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  paint(c, fill, line);
}

function roundRectPath(c: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  c.beginPath();
  c.moveTo(x + rad, y);
  c.lineTo(x + w - rad, y);
  c.quadraticCurveTo(x + w, y, x + w, y + rad);
  c.lineTo(x + w, y + h - rad);
  c.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  c.lineTo(x + rad, y + h);
  c.quadraticCurveTo(x, y + h, x, y + h - rad);
  c.lineTo(x, y + rad);
  c.quadraticCurveTo(x, y, x + rad, y);
  c.closePath();
}

// ---------------------------------- sky ------------------------------------

const SKY_BANDS: readonly { y: number; fill: string; lip: string }[] = [
  { y: 0, fill: '#231f3d', lip: '' },
  { y: 102, fill: '#43325c', lip: '#564173' },
  { y: 198, fill: '#7a4868', lip: '#945b7e' },
  { y: 298, fill: '#c97468', lip: '#da8a7b' },
  { y: 392, fill: '#f2b279', lip: '#f7c898' },
];

function drawPaperCloud(c: Ctx, cx: number, cy: number, scale: number): void {
  c.save();
  c.translate(cx, cy);
  c.scale(scale, scale);

  // Lower lavender-plum cardstock layer
  c.beginPath();
  c.moveTo(-62, 16);
  c.arc(-34, 6, 18, Math.PI * 0.85, Math.PI * 1.75);
  c.arc(-2, -4, 24, Math.PI * 1.1, Math.PI * 1.9);
  c.arc(34, 6, 18, Math.PI * 1.3, Math.PI * 0.25);
  c.closePath();
  paint(c, '#b07b8f', 1.8);

  // Upper peach-tinted cardstock layer
  c.beginPath();
  c.moveTo(-54, 10);
  c.arc(-28, 1, 16, Math.PI * 0.9, Math.PI * 1.75);
  c.arc(2, -9, 21, Math.PI * 1.12, Math.PI * 1.9);
  c.arc(30, 2, 15, Math.PI * 1.3, Math.PI * 0.2);
  c.closePath();
  paint(c, '#eab4a6', 1.8);

  c.restore();
}

function drawSky(c: Ctx, s: LongShotState, still: boolean, v: View): void {
  const x0 = v.left - 12;
  const w = v.right - v.left + 24;
  const floor = v.bottom + 12;
  c.fillStyle = SKY_BANDS[0].fill;
  c.fillRect(x0, v.top - 12, w, floor - v.top + 12);
  // Higher, darker sheets of paper where the sky has room to go on
  if (v.top < -40) {
    const sheets = [
      { at: v.top * 0.34, fill: '#1f1b37', lip: '#2e2949' },
      { at: v.top * 0.7, fill: '#1a1730', lip: '#282342' },
    ];
    for (const sheet of sheets) {
      c.fillStyle = sheet.fill;
      c.beginPath();
      c.moveTo(x0, v.top - 12);
      for (let x = x0; x <= x0 + w + 24; x += 24) c.lineTo(x, sheet.at + Math.sin(x * 0.011 + sheet.at) * 9);
      c.lineTo(x0 + w + 24, v.top - 12);
      c.closePath();
      c.fill();
      c.strokeStyle = sheet.lip;
      c.lineWidth = 2.4;
      c.stroke();
    }
  }
  for (let i = 0; i < SKY_BANDS.length; i++) {
    const b = SKY_BANDS[i];
    c.fillStyle = b.fill;
    if (i === 0) continue;
    c.fillRect(x0, b.y, w, floor - b.y);
    if (b.lip) {
      c.fillStyle = b.lip;
      c.fillRect(x0, b.y, w, 2);
    }
  }

  // Subtle deterministic paper-grain flecks across sky cardstock bands
  c.fillStyle = CREAM;
  c.globalAlpha = 0.065;
  for (let i = 0; i < 64; i++) {
    const gx = wear(i * 37 + 3) * WORLD_W;
    const gy = wear(i * 53 + 9) * 390;
    const gw = i % 3 === 0 ? 3 : 1.8;
    c.fillRect(gx, gy, gw, 1.4);
  }
  c.fillStyle = INK;
  c.globalAlpha = 0.075;
  for (let i = 0; i < 40; i++) {
    const gx = wear(i * 43 + 17) * WORLD_W;
    const gy = 100 + wear(i * 61 + 21) * 310;
    c.fillRect(gx, gy, 2, 1.3);
  }
  c.globalAlpha = 1;

  // Pinned paper stars, more of them the taller the sky is
  const t = still ? 0 : s.animTime;
  const moonX = Math.max(134, v.left + 30 * v.boost);
  const moonY = 74 + Math.min(0, v.top) * 0.62;
  const starTop = Math.min(0, v.top);
  const extra = Math.min(70, Math.round((-starTop * (v.right - v.left)) / 6000));
  for (let i = 0; i < 16 + extra; i++) {
    const sx = v.left + 16 + wear(i * 11 + 2) * (v.right - v.left - 32);
    const sy = i < 16 ? 16 + wear(i * 19 + 5) * 145 : starTop + 8 + wear(i * 19 + 5) * -starTop;
    if (Math.hypot(sx - moonX, sy - moonY) < 40 * v.boost) continue;
    const pulse = still ? 0.8 : 0.55 + 0.35 * Math.sin(t * 1.9 + i * 1.7);
    c.globalAlpha = pulse;
    const r = (i % 4 === 0 ? 3.2 : 2.1) * v.boost;
    c.fillStyle = MOON_FILL;
    c.beginPath();
    c.moveTo(sx, sy - r);
    c.lineTo(sx + r * 0.45, sy);
    c.lineTo(sx, sy + r);
    c.lineTo(sx - r * 0.45, sy);
    c.closePath();
    c.fill();
  }
  c.globalAlpha = 1;

  // Crisp paper-cut crescent moon
  c.save();
  c.translate(moonX, moonY);
  c.scale(v.boost, v.boost);
  c.beginPath();
  c.arc(0, 0, 22, -Math.PI * 0.42, Math.PI * 0.56, false);
  c.arc(10, -5, 18, Math.PI * 0.58, -Math.PI * 0.46, true);
  c.closePath();
  paint(c, MOON_FILL, 1.8);
  c.restore();

  // Layered peach-lavender paper clouds
  const drift = still ? 0 : Math.sin(s.animTime * 0.08) * 14;
  drawPaperCloud(c, 310 + drift, 86, 1.05);
  drawPaperCloud(c, 735 - drift * 0.8, 112, 0.9);
  if (v.top < -110) {
    drawPaperCloud(c, v.left + (v.right - v.left) * 0.72 - drift, v.top * 0.56, 1.25);
    drawPaperCloud(c, v.left + (v.right - v.left) * 0.24 + drift * 0.6, v.top * 0.24, 0.8);
  }
}

// ----------------------------- background hills ----------------------------

function drawPineSilhouette(c: Ctx, x: number, baseY: number, h: number): void {
  const w = h * 0.36;
  c.beginPath();
  c.moveTo(x, baseY - h);
  c.lineTo(x + w, baseY);
  c.lineTo(x - w, baseY);
  c.closePath();
  paint(c, '#442e48', 1.4);

  // Folded paper half highlight
  c.beginPath();
  c.moveTo(x, baseY - h);
  c.lineTo(x, baseY);
  c.lineTo(x - w, baseY);
  c.closePath();
  c.fillStyle = '#5c4160';
  c.fill();
}

function drawWatchtowerRuin(c: Ctx, x: number, baseY: number): void {
  const w = 22;
  const h = 54;
  const left = x - w * 0.5;
  const top = baseY - h;

  // Soft cut-paper shadow behind ruin
  c.fillStyle = 'rgba(18, 10, 24, 0.25)';
  c.fillRect(left + 3, top + 3, w, h);

  // Broken crenellated watchtower silhouette
  c.beginPath();
  c.moveTo(left, baseY + 6);
  c.lineTo(left + 1.5, top + 7);
  c.lineTo(left + 6, top + 7);
  c.lineTo(left + 6, top);
  c.lineTo(left + 12, top);
  c.lineTo(left + 12, top + 9);
  c.lineTo(left + 17.5, top + 9);
  c.lineTo(left + 18, top + 3);
  c.lineTo(left + w, top + 3);
  c.lineTo(left + w, baseY + 6);
  c.closePath();
  paint(c, '#35243d', 1.7);

  // Left cardstock bevel highlight
  c.fillStyle = '#4c3556';
  c.fillRect(left + 2.5, top + 8.5, 4.5, h - 10);

  // Warm glowing amber lancet window
  const wx = x + 1.5;
  const wy = top + 16;
  c.save();
  c.globalAlpha = 0.26;
  disc(c, wx, wy + 4, 9.5, '#f5b555', 0);
  c.globalAlpha = 1;
  c.beginPath();
  c.moveTo(wx - 2.6, wy + 8);
  c.lineTo(wx - 2.6, wy + 1.5);
  c.arc(wx, wy + 1.5, 2.6, Math.PI, 0, false);
  c.lineTo(wx + 2.6, wy + 8);
  c.closePath();
  paint(c, '#ffd670', 1.3);
  c.restore();
}

function drawBackgroundHills(c: Ctx, v: View): void {
  const X0 = Math.floor(v.left / 16 - 1) * 16;
  const X1 = v.right + 16;
  const floor = v.bottom + 12;
  // Far ridge (#523956) smoothed every 16px with 4px drop shadow + pale-violet 2px paper rim (#6e4f73)
  const farBase = 342;
  c.beginPath();
  for (let x = X0; x <= X1; x += 16) {
    const y = farBase - 34 * Math.sin(x * 0.0068 + 0.7) - 18 * Math.cos(x * 0.015);
    if (x === X0) c.moveTo(x, y);
    else c.lineTo(x, y);
  }
  c.lineWidth = 8;
  c.strokeStyle = 'rgba(18, 10, 26, 0.24)';
  c.stroke();

  c.beginPath();
  c.moveTo(X0, floor);
  c.lineTo(X0, farBase);
  for (let x = X0; x <= X1; x += 16) {
    const y = farBase - 34 * Math.sin(x * 0.0068 + 0.7) - 18 * Math.cos(x * 0.015);
    c.lineTo(x, y);
  }
  c.lineTo(X1 + 16, floor);
  c.closePath();
  c.fillStyle = '#523956';
  c.fill();

  // Subtle paper-grain flecks on far ridge
  c.fillStyle = '#75577a';
  c.globalAlpha = 0.1;
  for (let i = 0; i < 36; i++) {
    const gx = wear(i * 29 + 11) * WORLD_W;
    const ridgeY = farBase - 34 * Math.sin(gx * 0.0068 + 0.7) - 18 * Math.cos(gx * 0.015);
    const gy = ridgeY + 8 + wear(i * 47 + 5) * 60;
    c.fillRect(gx, gy, 2.2, 1.4);
  }
  c.globalAlpha = 1;

  // Crisp 2px pale-violet paper rim (#6e4f73)
  c.beginPath();
  for (let x = X0; x <= X1; x += 16) {
    const y = farBase - 34 * Math.sin(x * 0.0068 + 0.7) - 18 * Math.cos(x * 0.015);
    if (x === X0) c.moveTo(x, y + 2);
    else c.lineTo(x, y + 2);
  }
  c.lineWidth = 2.2;
  c.strokeStyle = '#6e4f73';
  c.stroke();

  // Far ridge ink edge
  c.beginPath();
  for (let x = X0; x <= X1; x += 16) {
    const y = farBase - 34 * Math.sin(x * 0.0068 + 0.7) - 18 * Math.cos(x * 0.015);
    if (x === X0) c.moveTo(x, y);
    else c.lineTo(x, y);
  }
  c.lineWidth = 2;
  c.strokeStyle = INK;
  c.stroke();

  for (let i = -3; i < 15; i++) {
    const px = 48 + i * 86 + (wear(i * 3) - 0.5) * 24;
    const py = farBase - 34 * Math.sin(px * 0.0068 + 0.7) - 18 * Math.cos(px * 0.015) + 4;
    drawPineSilhouette(c, px, py, 20 + wear(i * 7) * 14);
  }

  // Watchtower ruin seated on mid ridge crest
  const midBase = 390;
  const towerX = 676;
  const towerBaseY = midBase - 30 * Math.sin(towerX * 0.0085 + 2.2) - 14 * Math.sin(towerX * 0.021);
  drawWatchtowerRuin(c, towerX, towerBaseY + 4);

  // Soft 4px cut-paper drop shadow along mid ridge overlap
  c.beginPath();
  for (let x = X0; x <= X1; x += 16) {
    const y = midBase - 30 * Math.sin(x * 0.0085 + 2.2) - 14 * Math.sin(x * 0.021);
    if (x === X0) c.moveTo(x, y);
    else c.lineTo(x, y);
  }
  c.lineWidth = 8;
  c.strokeStyle = 'rgba(18, 10, 26, 0.3)';
  c.stroke();

  // Mid ridge (#3d2c46) with crisp 2px pale-rose upper paper rim (#7c5875)
  c.beginPath();
  c.moveTo(X0, floor);
  c.lineTo(X0, midBase);
  for (let x = X0; x <= X1; x += 16) {
    const y = midBase - 30 * Math.sin(x * 0.0085 + 2.2) - 14 * Math.sin(x * 0.021);
    c.lineTo(x, y);
  }
  c.lineTo(X1 + 16, floor);
  c.closePath();
  c.fillStyle = '#3d2c46';
  c.fill();

  // Subtle paper-grain flecks on mid ridge
  c.fillStyle = '#6b4d73';
  c.globalAlpha = 0.09;
  for (let i = 0; i < 34; i++) {
    const gx = wear(i * 31 + 19) * WORLD_W;
    const ridgeY = midBase - 30 * Math.sin(gx * 0.0085 + 2.2) - 14 * Math.sin(gx * 0.021);
    const gy = ridgeY + 6 + wear(i * 59 + 13) * 44;
    c.fillRect(gx, gy, 2, 1.3);
  }
  c.globalAlpha = 1;

  // Pale-rose cardstock rim
  c.beginPath();
  for (let x = X0; x <= X1; x += 16) {
    const y = midBase - 30 * Math.sin(x * 0.0085 + 2.2) - 14 * Math.sin(x * 0.021);
    if (x === X0) c.moveTo(x, y + 2);
    else c.lineTo(x, y + 2);
  }
  c.lineWidth = 2.5;
  c.strokeStyle = '#7c5875';
  c.stroke();

  // Ink edge
  c.beginPath();
  for (let x = X0; x <= X1; x += 16) {
    const y = midBase - 30 * Math.sin(x * 0.0085 + 2.2) - 14 * Math.sin(x * 0.021);
    if (x === X0) c.moveTo(x, y);
    else c.lineTo(x, y);
  }
  c.lineWidth = 2;
  c.strokeStyle = INK;
  c.stroke();
}

// --------------------------- playable hill terrain -------------------------

function surfaceType(terrain: Float32Array, base: Float32Array, x: number): 0 | 1 | 2 {
  const diff = terrain[x] - base[x];
  if (diff > 1.5) return 1; // carved crater -> terracotta clay
  if (diff < -1.5) return 2; // earth mound -> ochre soil
  return 0; // intact turf -> warm sage/olive
}

function groundAt(terrain: Float32Array, x: number): number {
  return terrain[Math.max(0, Math.min(WORLD_W - 1, Math.round(x)))];
}

function crestPath(c: Ctx, ter: Float32Array, x0: number, x1: number): void {
  c.moveTo(x0, groundAt(ter, x0));
  for (let x = x0 + 2; x <= x1; x += 2) c.lineTo(x, groundAt(ter, x));
}

const LAYERS: readonly { at: number; fill: string; lip: string }[] = [
  { at: 466, fill: EARTH_DEEP, lip: '#43304a' },
  { at: 548, fill: '#33222f', lip: '#4d3341' },
  { at: 640, fill: '#231a2e', lip: '#3a2c48' },
  { at: 738, fill: '#2c1e29', lip: '#45303c' },
  { at: 840, fill: '#1d1626', lip: '#31263d' },
  { at: 950, fill: '#241a22', lip: '#3a2a33' },
  { at: 1070, fill: '#18121f', lip: '#2b2135' },
];

function drawStone(c: Ctx, x: number, y: number, i: number, scale: number): void {
  const rx = (4 + wear(i * 23 + 7) * 8) * scale;
  const ry = rx * (0.55 + wear(i * 31 + 11) * 0.25);
  c.save();
  c.translate(x, y);
  c.rotate((wear(i * 17) - 0.5) * 0.8);
  c.beginPath();
  c.ellipse(0, 0, rx, ry, 0, 0, TAU);
  paint(c, i % 3 === 0 ? '#5d475f' : i % 3 === 1 ? '#463550' : '#654552', 1.3);
  c.beginPath();
  c.ellipse(-rx * 0.12, -ry * 0.18, rx * 0.6, ry * 0.5, 0, Math.PI * 1.05, Math.PI * 1.8);
  c.strokeStyle = 'rgba(250, 232, 196, 0.2)';
  c.lineWidth = 1.4;
  c.stroke();
  c.restore();
}

/** Old things the hill has swallowed: a shell fossil, a lost cannonball, a broken wheel. */
function drawCurios(c: Ctx, v: View): void {
  const span = v.right - v.left;
  const deep = v.bottom - 452;
  const k = v.boost;

  c.save();
  c.translate(v.left + span * 0.3, 452 + deep * 0.56);
  c.scale(k, k);
  disc(c, 0, 0, 15, '#b89488', 1.6);
  c.beginPath();
  for (let a = 0; a < TAU * 2.4; a += 0.3) {
    const r = 1 + a * 0.85;
    if (a === 0) c.moveTo(r, 0);
    else c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  c.strokeStyle = '#4a3342';
  c.lineWidth = 1.8;
  c.stroke();
  c.restore();

  if (deep < 160) return;
  c.save();
  c.translate(v.left + span * 0.68, 452 + deep * 0.34);
  c.scale(k, k);
  disc(c, 0, 0, 11, IRON, 1.8);
  disc(c, -3.5, -3.5, 2.6, '#7b8095', 0);
  c.restore();

  c.save();
  c.translate(v.left + span * 0.66, 452 + deep * 0.78);
  c.scale(k, k);
  c.rotate(-0.35);
  c.strokeStyle = '#8c6248';
  c.lineWidth = 4.5;
  c.beginPath();
  c.arc(0, 0, 24, Math.PI * 0.95, Math.PI * 2.55);
  c.stroke();
  for (let a = 0; a < 5; a++) {
    const ang = Math.PI * (1.05 + a * 0.33);
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(Math.cos(ang) * 22, Math.sin(ang) * 22);
    c.stroke();
  }
  disc(c, 0, 0, 5, '#6d4a37', 1.6);
  c.restore();
}

function drawPlayableTerrain(c: Ctx, s: LongShotState, v: View): void {
  const ter = s.terrain;
  const base = s.baseTerrain;
  const x0 = Math.floor(v.left / 2 - 6) * 2;
  const x1 = Math.ceil(v.right / 2 + 6) * 2;
  const floor = v.bottom + 12;

  // Soft drop shadow along the crest
  c.beginPath();
  crestPath(c, ter, x0, x1);
  c.lineWidth = 9;
  c.strokeStyle = 'rgba(16, 9, 22, 0.34)';
  c.stroke();

  // Main dusk-plum earth body
  c.save();
  c.beginPath();
  crestPath(c, ter, x0, x1);
  c.lineTo(x1, floor);
  c.lineTo(x0, floor);
  c.closePath();
  c.fillStyle = EARTH_BODY;
  c.fill();
  c.clip();

  // Diagonal paper-cut strata
  c.fillStyle = '#362740';
  for (let sx = -408; sx < x1 + 240; sx += 76) {
    c.beginPath();
    c.moveTo(sx, 220);
    c.lineTo(sx + 34, 220);
    c.lineTo(sx - 120, 550);
    c.lineTo(sx - 154, 550);
    c.closePath();
    c.fill();
  }

  // Layers of paper going down into the hill
  for (let i = 0; i < LAYERS.length; i++) {
    const layer = LAYERS[i];
    if (layer.at - 16 > floor) break;
    c.beginPath();
    for (let x = x0; x <= x1 + 16; x += 16) {
      const y = layer.at + Math.sin(x * 0.014 + i * 2.1) * 13 + Math.sin(x * 0.041 + i) * 4;
      const under = i === 0 ? Math.max(groundAt(ter, x) + 44, y) : y;
      if (x === x0) c.moveTo(x, under);
      else c.lineTo(x, under);
    }
    c.strokeStyle = layer.lip;
    c.lineWidth = 5;
    c.stroke();
    c.lineTo(x1 + 16, floor);
    c.lineTo(x0, floor);
    c.closePath();
    c.fillStyle = layer.fill;
    c.fill();
  }

  // Paper grain
  c.fillStyle = '#b89488';
  c.globalAlpha = 0.07;
  for (let i = 0; i < 160; i++) {
    const gx = x0 + wear(i * 41 + 7) * (x1 - x0);
    const gy = 250 + wear(i * 67 + 13) * (floor - 256);
    c.fillRect(gx, gy, 2.2, 1.4);
  }
  c.globalAlpha = 1;

  // Roots under intact turf, a few of them long
  c.strokeStyle = '#6a4f55';
  for (let rx = -402; rx < x1; rx += 28) {
    if (rx < x0 || surfaceType(ter, base, Math.max(0, Math.min(WORLD_W - 1, rx))) !== 0) continue;
    if (wear(rx * 0.53) < 0.42) continue;
    const ry = groundAt(ter, rx) + 10;
    const long = wear(rx * 0.77) > 0.8;
    const len = (7 + wear(rx * 0.91) * 9) * (long ? 4.2 : 1);
    const fork = (wear(rx * 1.13) - 0.5) * (long ? 26 : 6);
    c.lineWidth = long ? 2.2 : 1.2;
    c.beginPath();
    c.moveTo(rx, ry);
    c.quadraticCurveTo(rx - fork * 0.3, ry + len * 0.6, rx + fork * 0.4, ry + len);
    c.moveTo(rx - fork * 0.05, ry + len * 0.45);
    c.lineTo(rx + fork + (fork >= 0 ? 3.5 : -3.5), ry + len * 0.8);
    c.stroke();
  }

  // Buried stones, all the way down
  const cols = Math.ceil((x1 - x0) / 118);
  for (let row = 0, y = 392; y < floor; row++, y += 66) {
    for (let col = 0; col < cols; col++) {
      const i = row * 31 + col + 3;
      if (wear(i * 57) < 0.3) continue;
      const px = x0 + (col + (row % 2) * 0.5 + wear(i * 73) * 0.7) * 118;
      const py = y + wear(i * 89 + 19) * 52;
      if (py < groundAt(ter, px) + 30) continue;
      drawStone(c, px, py, i, wear(i * 13) > 0.85 ? 1.9 : 1);
    }
  }
  drawCurios(c, v);

  c.restore();

  // Contiguous surface ribbons by type (0 = turf, 1 = clay crater, 2 = ochre mound)
  const kindAt = (px: number) => surfaceType(ter, base, Math.max(0, Math.min(WORLD_W - 1, px)));
  let x = x0;
  while (x < x1) {
    const kind = kindAt(x);
    let end = x;
    while (end + 2 < x1 && kindAt(end + 2) === kind) end += 2;
    const xEnd = Math.min(x1, end + 2);
    const depth = kind === 0 ? 9 : 11;

    c.beginPath();
    crestPath(c, ter, x, xEnd);
    for (let px = xEnd; px >= x; px -= 2) c.lineTo(px, groundAt(ter, px) + depth);
    c.closePath();
    c.fillStyle = kind === 0 ? TURF : kind === 1 ? CLAY : OCHRE;
    c.fill();

    c.beginPath();
    c.moveTo(x, groundAt(ter, x) + 1.6);
    for (let px = x + 2; px <= xEnd; px += 2) c.lineTo(px, groundAt(ter, px) + 1.6);
    c.lineWidth = 2.2;
    c.strokeStyle = kind === 0 ? TURF_LIT : kind === 1 ? CLAY_LIT : OCHRE_LIT;
    c.stroke();

    x = end + 2;
  }

  // Tiny paper-cut grass blades along intact slopes
  c.fillStyle = TURF_LIT;
  c.strokeStyle = INK;
  c.lineWidth = 1.2;
  for (let gx = -398; gx < x1; gx += 26) {
    if (gx < x0 || kindAt(gx) !== 0) continue;
    if (wear(gx * 0.37) < 0.32) continue;
    const gy = groundAt(ter, gx);
    const lean = ((groundAt(ter, gx + 4) - groundAt(ter, gx - 4)) / 8) * 3;
    c.beginPath();
    c.moveTo(gx - 2.5, gy + 1);
    c.lineTo(gx + lean, gy - 6.5);
    c.lineTo(gx + 2.5, gy + 1);
    c.closePath();
    c.fill();
    c.stroke();
  }

  // Single dark ink outline across the whole crest
  c.beginPath();
  crestPath(c, ter, x0, x1);
  c.lineWidth = 2.2;
  c.strokeStyle = INK;
  c.stroke();
}

// --------------------------- wind flag & leaves ----------------------------

function drawWindFlag(c: Ctx, s: LongShotState, still: boolean): void {
  const fx = s.flagX;
  const fy = terrainAt(s, fx);
  const mastH = 44;
  const topY = fy - mastH;

  // Slender timber mast
  c.beginPath();
  c.rect(fx - 2, topY, 4, mastH + 3);
  paint(c, WALNUT, 1.6);

  // Wind pennant
  const norm = Math.min(1, Math.abs(s.wind) / WIND_MAX);
  const dir = s.wind >= 0 ? 1 : -1;
  const reach = 10 + norm * 24;
  const droop = (1 - norm) * 10;
  const ripple = still ? 0 : Math.sin(s.animTime * (5 + norm * 8)) * (1.2 + norm * 2.8);

  c.beginPath();
  c.moveTo(fx + dir * 2, topY + 4);
  c.quadraticCurveTo(
    fx + dir * (reach * 0.55),
    topY + 4 + droop * 0.45 + ripple,
    fx + dir * reach,
    topY + 8 + droop + ripple * 1.1,
  );
  c.lineTo(fx + dir * 2, topY + 17 + droop * 0.25);
  c.closePath();
  paint(c, '#d94f3d', 1.7);

  // Brass ball finial
  disc(c, fx, topY, 3.6, BRASS, 1.5);
}

function drawLeaves(c: Ctx, fx: Fx): void {
  for (let i = 0; i < fx.leaves.length; i++) {
    const l = fx.leaves[i];
    c.save();
    c.translate(l.x, l.y);
    c.rotate(l.rot);
    c.beginPath();
    c.moveTo(-l.size, 0);
    c.quadraticCurveTo(0, -l.size * 0.72, l.size, 0);
    c.quadraticCurveTo(0, l.size * 0.72, -l.size, 0);
    c.closePath();
    paint(c, l.color, 1.1);
    c.restore();
  }
}

// --------------------------- shelf props (crates & bags) -----------------

function findOriginalShelfX(base: Float32Array, minX: number, maxX: number): number {
  let bestX = (minX + maxX) * 0.5;
  let bestDiff = Infinity;
  for (let x = minX; x <= maxX; x++) {
    const d = Math.abs(base[x + 6] - base[x - 6]) + Math.abs(base[x + 2] - base[x - 2]);
    if (d < bestDiff) {
      bestDiff = d;
      bestX = x;
    }
  }
  return bestX;
}

function drawSandbag(c: Ctx, x: number, y: number, fill: string): void {
  c.beginPath();
  c.moveTo(x - 6.5, y);
  c.quadraticCurveTo(x - 7, y - 5.5, x, y - 5.5);
  c.quadraticCurveTo(x + 7, y - 5.5, x + 6.5, y);
  c.closePath();
  paint(c, fill, 1.3);
}

function drawShelfCluster(c: Ctx, s: LongShotState, cx: number, side: 0 | 1): void {
  const dir = side === 0 ? -1 : 1;
  const crateX = Math.max(20, Math.min(WORLD_W - 20, cx + dir * 32));
  const crateY = terrainAt(s, crateX);
  const bagX = Math.max(16, Math.min(WORLD_W - 16, crateX + dir * 13));
  const bagY = terrainAt(s, bagX);

  // Small stacked sandbags
  drawSandbag(c, bagX - dir * 3, bagY + 1, '#b09368');
  drawSandbag(c, bagX + dir * 4, bagY + 1, '#c9ae82');
  drawSandbag(c, bagX + dir * 0.5, bagY - 3.8, '#d4bc92');

  // Timber ammo crate
  c.save();
  c.translate(crateX, crateY + 1);
  c.beginPath();
  c.rect(-7, -10, 14, 10);
  paint(c, WALNUT, 1.5);
  c.strokeStyle = WALNUT_DARK;
  c.lineWidth = 1.4;
  c.beginPath();
  c.moveTo(-6, -9);
  c.lineTo(6, -1);
  c.moveTo(6, -9);
  c.lineTo(-6, -1);
  c.stroke();
  c.fillStyle = BRASS;
  c.fillRect(-2, -10, 4, 2);
  c.restore();
}

function drawShelfProps(c: Ctx, s: LongShotState): void {
  const x0 = findOriginalShelfX(s.baseTerrain, 125, 195);
  const x1 = findOriginalShelfX(s.baseTerrain, 765, 835);
  drawShelfCluster(c, s, x0, 0);
  drawShelfCluster(c, s, x1, 1);
}

// -------------------------------- cannons ----------------------------------

function drawCannon(c: Ctx, s: LongShotState, cn: CannonState, activeTurn: boolean, still: boolean, v: View): void {
  c.save();
  c.translate(cn.x, cn.y);
  c.scale(v.boost, v.boost);
  c.translate(-cn.x, -cn.y);
  drawCannonBody(c, s, cn, activeTurn, still);
  c.restore();

  // Health bar: 8 screen pixels plus a dark edge on every screen size
  const barW = Math.max(40 * v.boost, 52 / v.k);
  const barH = 8 / v.k;
  const barY = cn.y + 8 * v.boost;
  if (cn.hp > 0) {
    const bx = Math.max(v.left + 2 / v.k, Math.min(v.right - barW - 2 / v.k, cn.x - barW / 2));
    c.beginPath();
    c.rect(bx - 1 / v.k, barY - 1 / v.k, barW + 2 / v.k, barH + 2 / v.k);
    paint(c, CREAM, 2 / v.k);
    c.fillStyle = cn.id === 0 ? RED_COAT : BLUE_COAT;
    c.fillRect(bx, barY, barW * Math.max(0.04, Math.min(1, cn.hp / MAX_HP)), barH);
  }

  // Who is who, in text that stays readable on any screen
  const px = Math.max(14, 12.5 / v.k);
  const y = Math.min(v.bottom - px / 2, barY + barH + px * 0.75);
  c.font = `700 ${px}px ${PAINT_FONT}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const half = c.measureText(v.names[cn.id]).width / 2 + 6;
  const x = Math.max(v.left + half, Math.min(v.right - half, cn.x));
  c.lineWidth = px * 0.3;
  c.strokeStyle = INK;
  c.strokeText(v.names[cn.id], x, y);
  c.fillStyle = CREAM;
  c.fillText(v.names[cn.id], x, y);
}

function drawCannonBody(c: Ctx, s: LongShotState, cn: CannonState, activeTurn: boolean, still: boolean): void {
  const coat = cn.id === 0 ? RED_COAT : BLUE_COAT;
  const defeated = cn.hp <= 0;
  const m = muzzlePos(cn);
  const kick = still ? 0 : cn.recoil * 7;

  // Turn halo/chevron above active cannon during 'aim'
  if (activeTurn && s.phase === 'aim' && !defeated) {
    const bob = still ? 0 : Math.sin(s.animTime * 4.5) * 3.5;
    const hy = cn.y - 42 + bob;
    c.beginPath();
    c.moveTo(cn.x, hy + 8);
    c.lineTo(cn.x - 7, hy - 2);
    c.lineTo(cn.x + 7, hy - 2);
    c.closePath();
    paint(c, GOLD_HALO, 1.8);
  }

  // Barrel pivoted at (cn.x, cn.y - 11) in exact world aiming angle
  c.save();
  c.translate(cn.x, cn.y - 11);
  c.rotate(m.rad + (defeated ? (cn.id === 0 ? 0.25 : -0.25) : 0));
  c.translate(-kick, 0);

  // Breech knob
  disc(c, -9, 0, 4.2, IRON, 1.8);

  // Tapered cast-iron barrel (total reach MUZZLE_LEN = 22)
  c.beginPath();
  c.moveTo(-7, -6.2);
  c.lineTo(MUZZLE_LEN - 2, -4.2);
  c.lineTo(MUZZLE_LEN - 2, 4.2);
  c.lineTo(-7, 6.2);
  c.closePath();
  paint(c, defeated ? '#26232b' : IRON, 2);

  // Upper iron specular stripe
  c.fillStyle = defeated ? '#332f38' : IRON_LIT;
  c.fillRect(-5, -4, MUZZLE_LEN - 2, 2.2);

  // Brass barrel band
  c.beginPath();
  c.rect(5, -5.5, 4.5, 11);
  paint(c, BRASS, 1.5);

  // Muzzle collar
  c.beginPath();
  c.rect(MUZZLE_LEN - 3, -5.2, 4, 10.4);
  paint(c, IRON_LIT, 1.6);

  // Tiny coiled cotton smoke ring when firing
  if (!still && cn.recoil > 0.25 && !defeated) {
    const k = 1 - cn.recoil;
    c.globalAlpha = cn.recoil * 0.85;
    c.strokeStyle = CREAM;
    c.lineWidth = 2.4;
    c.beginPath();
    c.ellipse(MUZZLE_LEN + 6 + k * 14, 0, 2.5 + k * 2, 4.5 + k * 5, 0, 0, TAU);
    c.stroke();
    c.globalAlpha = 1;
  }

  c.restore();

  // Gentle smoke curl & small white surrender pennant on defeated cannon
  if (defeated) {
    const sway = still ? 0 : Math.sin(s.animTime * 2.4 + cn.id * 2) * 3;
    const windDrift = still ? 0 : Math.max(-10, Math.min(10, s.wind * 0.08));
    c.save();
    c.globalAlpha = 0.56;
    disc(c, cn.x + windDrift * 0.35 + sway * 0.35, cn.y - 24, 5.2, '#d8cad6', 1.2);
    c.globalAlpha = 0.4;
    disc(c, cn.x + windDrift * 0.7 + sway * 0.7, cn.y - 34, 6.4, '#e3d6df', 1.2);
    c.globalAlpha = 0.25;
    disc(c, cn.x + windDrift + sway, cn.y - 44, 4.8, '#efe4ec', 1);
    c.restore();

    // Small white surrender pennant
    const pDir = cn.id === 0 ? -1 : 1;
    const px = cn.x + pDir * 10;
    const py = cn.y - 10;
    const ripple = still ? 0 : Math.sin(s.animTime * 4.2) * 1.4;
    c.save();
    c.beginPath();
    c.moveTo(px, py);
    c.lineTo(px + pDir * 3, py - 24);
    c.lineWidth = 2;
    c.strokeStyle = WALNUT_DARK;
    c.stroke();

    c.beginPath();
    c.moveTo(px + pDir * 3, py - 23);
    c.quadraticCurveTo(px + pDir * 11, py - 21 + ripple, px + pDir * 18, py - 18 + ripple);
    c.lineTo(px + pDir * 3, py - 14);
    c.closePath();
    paint(c, '#f7f1e3', 1.4);
    c.restore();
  }

  // Walnut carriage & spoked timber wheel seated on terrain slope
  c.save();
  c.translate(cn.x, cn.y);
  c.rotate(cn.slope + (defeated ? (cn.id === 0 ? -0.14 : 0.14) : 0));

  const dir = cn.id === 0 ? 1 : -1;

  // Walnut carriage trail resting behind wheel
  c.beginPath();
  c.moveTo(-dir * 17, -1);
  c.lineTo(-dir * 17, -5.5);
  c.lineTo(dir * 5, -13);
  c.lineTo(dir * 8, -7);
  c.lineTo(-dir * 8, -1);
  c.closePath();
  paint(c, WALNUT, 1.9);

  // Cheek emblem plate (crimson or cobalt)
  c.beginPath();
  c.moveTo(-dir * 6, -12.5);
  c.lineTo(dir * 5, -12.5);
  c.lineTo(dir * 6, -7.5);
  c.lineTo(-dir * 7, -7.5);
  c.closePath();
  paint(c, coat, 1.5);

  // Brass trunnion bolt securing barrel pivot
  disc(c, 0, -11, 3.1, BRASS, 1.4);
  disc(c, 0, -11, 1.1, INK, 0);

  // Spoked timber wheel with iron rim (r = 10.6 outer iron tire)
  const wx = 0;
  const wy = -10;
  disc(c, wx, wy, 10.6, IRON, 1.8);
  disc(c, wx, wy, 8.6, WALNUT, 1.3);
  disc(c, wx, wy, 6.2, WALNUT_DARK, 1.2);

  c.strokeStyle = WALNUT;
  c.lineWidth = 1.9;
  c.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    c.moveTo(wx, wy);
    c.lineTo(wx + Math.cos(a) * 6.2, wy + Math.sin(a) * 6.2);
  }
  c.stroke();

  // Iron rim rivets
  c.fillStyle = IRON_LIT;
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 + 0.25;
    c.beginPath();
    c.arc(wx + Math.cos(a) * 9.6, wy + Math.sin(a) * 9.6, 0.9, 0, TAU);
    c.fill();
  }

  // Brass hub
  disc(c, wx, wy, 3.2, BRASS, 1.4);

  c.restore();
}

// --------------------------- trails & drag guide ---------------------------

function drawAimGuides(c: Ctx, s: LongShotState, v: View, drag?: DragGuide): void {
  if (s.phase !== 'aim') return;
  const cn = s.cannons[s.turn];
  const k = v.boost;

  // The last shot of this cannon, with a cross where it came down
  if (cn.hasLastShot && cn.lastTrailLen > 1) {
    c.save();
    c.strokeStyle = 'rgba(250, 234, 198, 0.72)';
    c.lineWidth = 2.4 * k;
    c.setLineDash([2, 8 * k]);
    c.beginPath();
    c.moveTo(cn.lastTrail[0].x, cn.lastTrail[0].y);
    for (let i = 1; i < cn.lastTrailLen; i++) c.lineTo(cn.lastTrail[i].x, cn.lastTrail[i].y);
    c.stroke();
    c.setLineDash([]);

    const end = cn.lastTrail[cn.lastTrailLen - 1];
    const ex = Math.max(v.left + 10 * k, Math.min(v.right - 10 * k, end.x));
    const r = 7 * k;
    for (const [color, width] of [[INK, 5 * k], [GOLD_HALO, 2.6 * k]] as const) {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.beginPath();
      c.moveTo(ex - r, end.y - r);
      c.lineTo(ex + r, end.y + r);
      c.moveTo(ex + r, end.y - r);
      c.lineTo(ex - r, end.y + r);
      c.stroke();
    }
    c.restore();
  }

  // First-fifth dotted preview
  for (let i = 0; i < s.previewLen; i++) {
    const pt = s.preview[i];
    const t = i / Math.max(1, s.previewLen - 1);
    c.globalAlpha = 0.95 - t * 0.5;
    disc(c, pt.x, pt.y, (3.2 - t * 1.6) * k, '#fff1cc', 1.2);
  }
  c.globalAlpha = 1;

  // Before the first shot: an arrow that shows the drag
  if (v.showArrow && !drag?.active) {
    const dir = cn.id === 0 ? 1 : -1;
    const sx = cn.x + dir * 26 * k;
    const sy = cn.y - 30 * k;
    const ex = cn.x + dir * 100 * k;
    const ey = cn.y - 96 * k;
    c.save();
    for (const [color, width] of [[INK, 6 * k], [GOLD_HALO, 3 * k]] as const) {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.beginPath();
      c.moveTo(sx, sy);
      c.quadraticCurveTo(cn.x + dir * 46 * k, cn.y - 80 * k, ex, ey);
      c.moveTo(ex - dir * 16 * k, ey - 3 * k);
      c.lineTo(ex, ey);
      c.lineTo(ex - dir * 7 * k, ey + 14 * k);
      c.stroke();
    }
    c.restore();
  }

  // Live drag ring and read-out while dragging
  if (drag?.active) {
    const px = cn.x;
    const py = cn.y - 11;
    // The line shows where the shot really goes, however the drag was made
    const rad = (cn.elevDeg * Math.PI) / 180;
    const angle = cn.id === 0 ? -rad : rad - Math.PI;
    const dist = drag.length;
    const clampedDist = Math.min(drag.maxDrag, dist);
    const cancelR = drag.cancelR;

    c.save();
    c.setLineDash([4, 4]);
    c.strokeStyle = drag.cancelled ? '#ff8b78' : 'rgba(250, 234, 198, 0.6)';
    c.lineWidth = 1.6 * k;
    c.beginPath();
    c.arc(px, py, cancelR, 0, TAU);
    c.stroke();
    c.setLineDash([]);

    c.strokeStyle = 'rgba(250, 234, 198, 0.24)';
    c.lineWidth = 1.2 * k;
    c.beginPath();
    c.arc(px, py, drag.maxDrag, 0, TAU);
    c.stroke();

    if (!drag.cancelled && dist > cancelR) {
      const tx = px + Math.cos(angle) * clampedDist;
      const ty = py + Math.sin(angle) * clampedDist;
      c.strokeStyle = 'rgba(246, 207, 107, 0.85)';
      c.lineWidth = 2 * k;
      c.beginPath();
      c.moveTo(px + Math.cos(angle) * cancelR, py + Math.sin(angle) * cancelR);
      c.lineTo(tx, ty);
      c.stroke();
      disc(c, tx, ty, 4.5 * k, GOLD_HALO, 1.5);

      // Power next to the end of the line, in screen pixels
      const pct = `${Math.round(cn.power)}%`;
      const u = 1 / v.k;
      const lx = Math.max(v.left + 30 * u, Math.min(v.right - 30 * u, tx + Math.cos(angle) * 30 * u));
      const ly = Math.max(v.top + 60 * u, Math.min(v.bottom - 16 * u, ty + Math.sin(angle) * 22 * u));
      c.font = `700 ${15 * u}px ${PAINT_FONT}`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.lineWidth = 4 * u;
      c.strokeStyle = INK;
      c.strokeText(pct, lx, ly);
      c.fillStyle = CREAM;
      c.fillText(pct, lx, ly);
    }

    // Read-out pinned at the top of the sky, drawn in screen pixels
    const text = drag.cancelled
      ? (drag.moved ? 'Let go to cancel' : 'Drag to aim, let go to fire')
      : `${Math.round(cn.elevDeg)}° · ${Math.round(cn.power)}% · Let go to fire`;
    c.translate((v.left + v.right) / 2, v.top);
    c.scale(1 / v.k, 1 / v.k);
    c.font = `700 14px ${PAINT_FONT}`;
    const w = c.measureText(text).width + 28;
    roundRectPath(c, -w / 2, 10, w, 32, 8);
    paint(c, drag.cancelled && drag.moved ? '#422832' : CREAM, 2);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = drag.cancelled && drag.moved ? '#ffd0c7' : INK;
    c.fillText(text, 0, 26.5);
    c.restore();
  }
}

// ------------------------------- projectiles -------------------------------

function drawProjectile(c: Ctx, p: Projectile, animTime: number, still: boolean): void {
  // Tiny 3-dot wake behind active projectile
  const speed = Math.hypot(p.vx, p.vy);
  if (speed > 1) {
    const bx = -p.vx / speed;
    const by = -p.vy / speed;
    c.save();
    for (let i = 0; i < 3; i++) {
      const dist = 9 + i * 7;
      const rad = 2.3 - i * 0.55;
      c.globalAlpha = 0.72 - i * 0.22;
      disc(c, p.x + bx * dist, p.y + by * dist, rad, MOON_FILL, 0);
    }
    c.restore();
  }

  c.save();
  c.translate(p.x, p.y);

  const ammo: AmmoType = p.ammo;
  if (ammo === 'earth') {
    const tilt = still ? 0 : Math.sin(p.age * 7) * 0.25;
    c.rotate(tilt);
    // Burlap soil sack
    c.beginPath();
    c.moveTo(-4, -5);
    c.lineTo(4, -5);
    c.quadraticCurveTo(7.5, 0, 6, 5.5);
    c.quadraticCurveTo(0, 7.5, -6, 5.5);
    c.quadraticCurveTo(-7.5, 0, -4, -5);
    c.closePath();
    paint(c, OCHRE, 1.7);
    // Tied neck
    c.beginPath();
    c.moveTo(-3.5, -5);
    c.lineTo(-5, -8.5);
    c.lineTo(5, -8.5);
    c.lineTo(3.5, -5);
    c.closePath();
    paint(c, OCHRE_LIT, 1.5);
    c.strokeStyle = WALNUT_DARK;
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(-3.5, -5);
    c.lineTo(3.5, -5);
    c.stroke();
  } else if (ammo === 'bouncer') {
    const spin = still ? 0 : animTime * 11;
    c.rotate(spin);
    disc(c, 0, 0, 5.6, BRASS, 1.7);
    c.fillStyle = RED_COAT;
    c.fillRect(-5, -1.6, 10, 3.2);
    disc(c, 0, 0, 5.6, 'rgba(0,0,0,0)', 1.7);
  } else if (ammo === 'triple') {
    disc(c, 0, 0, 4.2, '#444857', 1.6);
    disc(c, -1.3, -1.3, 1.3, MOON_FILL, 0);
  } else {
    disc(c, 0, 0, 5.3, IRON, 1.7);
    disc(c, -1.6, -1.6, 1.6, MOON_FILL, 0);
  }

  c.restore();
}

// ----------------------------------- FX ------------------------------------

function drawFx(c: Ctx, fx: Fx, still: boolean, v: View): void {
  // Paper-cut blast bursts (skipped under reduced motion)
  if (!still) {
    for (let i = 0; i < fx.bursts.length; i++) {
      const b = fx.bursts[i];
      if (b.life <= 0) continue;
      const k = 1 - b.life / b.maxLife;
      const rOuter = b.radius * (0.45 + k * 0.65);
      const rInner = rOuter * 0.48;
      c.save();
      c.translate(b.x, b.y);
      c.globalAlpha = 1 - k * 0.9;
      c.beginPath();
      for (let j = 0; j < 14; j++) {
        const a = (j / 14) * TAU;
        const rad = j % 2 === 0 ? rOuter : rInner;
        const px = Math.cos(a) * rad;
        const py = Math.sin(a) * rad;
        if (j === 0) c.moveTo(px, py);
        else c.lineTo(px, py);
      }
      c.closePath();
      paint(c, k < 0.45 ? '#fae5b0' : '#e8874a', 1.8);
      c.restore();
    }
    c.globalAlpha = 1;
  }

  // Multi-lobed cotton smoke puffs
  for (let i = 0; i < fx.puffs.length; i++) {
    const p = fx.puffs[i];
    if (p.life <= 0) continue;
    const k = 1 - p.life / p.maxLife;
    const r = p.r * (0.65 + k * 1.15);
    c.globalAlpha = (1 - k) * 0.85;
    c.beginPath();
    c.arc(p.x - r * 0.45, p.y + r * 0.12, r * 0.68, Math.PI * 0.45, Math.PI * 1.65);
    c.arc(p.x, p.y - r * 0.25, r * 0.82, Math.PI * 1.05, Math.PI * 1.95);
    c.arc(p.x + r * 0.48, p.y + r * 0.1, r * 0.65, Math.PI * 1.35, Math.PI * 0.55);
    c.closePath();
    paint(c, CREAM, 1.4);
  }
  c.globalAlpha = 1;

  // Terracotta dirt clods, ochre soil clumps, bounce sparks (skipped under reduced motion)
  if (!still) {
    for (let i = 0; i < fx.clods.length; i++) {
      const cl = fx.clods[i];
      if (cl.life <= 0) continue;
      c.save();
      c.translate(cl.x, cl.y);
      c.rotate(cl.rot);
      c.globalAlpha = Math.min(1, (cl.life / cl.maxLife) * 1.6);
      const s = cl.size;
      c.beginPath();
      c.moveTo(-s, -s * 0.6);
      c.lineTo(s * 0.8, -s);
      c.lineTo(s, s * 0.7);
      c.lineTo(-s * 0.7, s);
      c.closePath();
      const fill = cl.kind === 'spark' ? GOLD_HALO : cl.kind === 'soil' ? OCHRE_LIT : CLAY_LIT;
      paint(c, fill, 1.1);
      c.restore();
    }
    c.globalAlpha = 1;
  }

  // Floating ink-outlined labels
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const labelPx = Math.max(18, 15 / v.k);
  c.font = `800 ${labelPx}px ${PAINT_FONT}`;
  for (let i = 0; i < fx.labels.length; i++) {
    const l = fx.labels[i];
    if (l.life <= 0) continue;
    c.globalAlpha = Math.min(1, (l.life / l.maxLife) * 2.4);
    const half = c.measureText(l.text).width / 2 + 4;
    const lx = Math.max(v.left + half, Math.min(v.right - half, l.x));
    const ly = v.boost > 1 ? l.y - (v.boost - 1) * 40 : l.y;
    c.lineWidth = labelPx * 0.25;
    c.strokeStyle = INK;
    c.strokeText(l.text, lx, ly);
    c.fillStyle = l.color;
    c.fillText(l.text, lx, ly);
  }
  c.globalAlpha = 1;
}

// ---------------------------------- scene ----------------------------------

export function drawScene(
  c: Ctx,
  s: LongShotState,
  fx: Fx,
  still: boolean,
  v: View,
  drag?: DragGuide,
): void {
  c.save();
  c.lineJoin = 'round';
  c.lineCap = 'round';
  c.textBaseline = 'alphabetic';

  if (!still && fx.shakeMag > 0.05) {
    const sx = Math.sin(fx.shakePhase) * fx.shakeMag;
    const sy = Math.cos(fx.shakePhase * 1.3) * fx.shakeMag * 0.7;
    c.translate(sx, sy);
  }

  drawSky(c, s, still, v);
  drawBackgroundHills(c, v);
  drawLeaves(c, fx);
  drawPlayableTerrain(c, s, v);
  drawShelfProps(c, s);
  drawWindFlag(c, s, still);
  drawCannon(c, s, s.cannons[0], s.turn === 0, still, v);
  drawCannon(c, s, s.cannons[1], s.turn === 1, still, v);
  drawAimGuides(c, s, v, drag);

  for (let i = 0; i < s.projectiles.length; i++) {
    const p = s.projectiles[i];
    if (!p.active) continue;
    c.save();
    c.translate(p.x, p.y);
    c.scale(v.boost, v.boost);
    c.translate(-p.x, -p.y);
    drawProjectile(c, p, s.animTime, still);
    c.restore();
    // A shot above the picture keeps a marker at the top edge
    if (p.y < v.top) {
      c.beginPath();
      c.moveTo(p.x, v.top + 3);
      c.lineTo(p.x - 9 * v.boost, v.top + 3 + 13 * v.boost);
      c.lineTo(p.x + 9 * v.boost, v.top + 3 + 13 * v.boost);
      c.closePath();
      paint(c, GOLD_HALO, 1.8);
    }
  }

  drawFx(c, fx, still, v);
  c.restore();
}
