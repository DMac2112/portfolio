// Jelly Volley — sunlit school-yard court. Flat enamel illustration, one ink outline, zero per-frame allocations.
import {
  BALL_R, FLOOR_Y, JELLY_R, NET_HALF_W, NET_TOP_Y, NET_X, WORLD_H, WORLD_W,
  eyeLookVector, jellyScale, type BallState, type JellyState, type JellyVolleyState,
} from './engine';

export const INK = '#25212b';

export const RASPBERRY_FILL = '#e8485e';
const RASPBERRY_SHADE = '#b92942';
const RASPBERRY_RIM = '#f9a2ae';

export const LIME_FILL = '#4ec45a';
const LIME_SHADE = '#2d8d3b';
const LIME_RIM = '#a9f0ae';

const COURT_TOP_Y = 424;
const COURT_BOT_Y = 474;
const VERGE_TOP_Y = 394;

const CLOUD_CREAM = '#fffdf6';
const CLOUD_SHADE = '#d6ecf8';
const CHALK = '#f8f4e8';
const PAINT_FONT = '"Trebuchet MS", "Segoe UI", Tahoma, sans-serif';

const TAU = Math.PI * 2;
const SERVE_DASH: number[] = [5, 6];
const NO_DASH: number[] = [];

const BALL_PANEL_COLORS: readonly string[] = [
  '#fff9eb',
  '#e85342',
  '#fff9eb',
  '#f2b938',
  '#fff9eb',
  '#3a86c8',
];

const LEFT_DOT_X: readonly number[] = [185, 225, 265];
const RIGHT_DOT_X: readonly number[] = [635, 675, 715];

interface CloudSpec {
  x: number;
  y: number;
  scale: number;
  speed: number;
}

const CLOUDS: readonly CloudSpec[] = [
  { x: 110, y: 62, scale: 1.0, speed: 6.5 },
  { x: 385, y: 46, scale: 0.82, speed: 4.8 },
  { x: 645, y: 74, scale: 1.08, speed: 5.6 },
  { x: 855, y: 52, scale: 0.76, speed: 4.2 },
];

// ------------------------------- effects pools ------------------------------

interface Droplet {
  life: number;
  maxLife: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  color: string;
}

interface Dust {
  life: number;
  maxLife: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  color: string;
}

interface Spark {
  life: number;
  maxLife: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
}

export interface Fx {
  droplets: Droplet[];
  dusts: Dust[];
  sparks: Spark[];
  dropletNext: number;
  dustNext: number;
  sparkNext: number;
}

export function createFx(): Fx {
  return {
    droplets: Array.from({ length: 48 }, () => ({
      life: 0, maxLife: 0.45, x: 0, y: 0, vx: 0, vy: 0, r: 4, color: RASPBERRY_FILL,
    })),
    dusts: Array.from({ length: 24 }, () => ({
      life: 0, maxLife: 0.42, x: 0, y: 0, vx: 0, vy: 0, r: 8, color: CHALK,
    })),
    sparks: Array.from({ length: 16 }, () => ({
      life: 0, maxLife: 0.28, x: 0, y: 0, vx: 0, vy: 0, rot: 0,
    })),
    dropletNext: 0,
    dustNext: 0,
    sparkNext: 0,
  };
}

export function clearFx(fx: Fx): void {
  for (let i = 0; i < fx.droplets.length; i++) fx.droplets[i].life = 0;
  for (let i = 0; i < fx.dusts.length; i++) fx.dusts[i].life = 0;
  for (let i = 0; i < fx.sparks.length; i++) fx.sparks[i].life = 0;
}

export function addDroplets(fx: Fx, x: number, y: number, color: string, count = 7): void {
  for (let i = 0; i < count; i++) {
    const d = fx.droplets[fx.dropletNext % fx.droplets.length];
    fx.dropletNext += 1;
    const angle = -Math.PI * 0.15 - (i / Math.max(1, count - 1)) * Math.PI * 0.7 + (Math.random() - 0.5) * 0.35;
    const spd = 85 + Math.random() * 145;
    d.life = 0.42;
    d.maxLife = 0.42;
    d.x = x;
    d.y = y;
    d.vx = Math.cos(angle) * spd;
    d.vy = Math.sin(angle) * spd - 45;
    d.r = 2.8 + (i % 3) * 0.95;
    d.color = i % 4 === 0 ? '#ffffff' : color;
  }
}

export function addDust(fx: Fx, x: number, y: number, count = 6, color = CHALK): void {
  for (let i = 0; i < count; i++) {
    const p = fx.dusts[fx.dustNext % fx.dusts.length];
    fx.dustNext += 1;
    const side = i % 2 === 0 ? -1 : 1;
    p.life = 0.4;
    p.maxLife = 0.4;
    p.x = x + side * (4 + Math.random() * 10);
    p.y = y - 2 - Math.random() * 4;
    p.vx = side * (32 + Math.random() * 64);
    p.vy = -18 - Math.random() * 34;
    p.r = 5.5 + Math.random() * 5;
    p.color = color;
  }
}

export function addNetSparks(fx: Fx, x: number, y: number, dir = 1): void {
  for (let i = 0; i < 6; i++) {
    const sp = fx.sparks[fx.sparkNext % fx.sparks.length];
    fx.sparkNext += 1;
    const a = ((i - 2.5) / 3) * 0.95 + (dir < 0 ? Math.PI : 0);
    const spd = 70 + (i % 3) * 45;
    sp.life = 0.28;
    sp.maxLife = 0.28;
    sp.x = x;
    sp.y = y;
    sp.vx = Math.cos(a) * spd;
    sp.vy = Math.sin(a) * spd - 20;
    sp.rot = a;
  }
}

export function stepFx(fx: Fx, dt: number, still = false): void {
  const stepDt = still ? dt * 1.4 : dt;
  for (let i = 0; i < fx.droplets.length; i++) {
    const d = fx.droplets[i];
    if (d.life <= 0) continue;
    d.life -= stepDt;
    if (!still) {
      d.vy += 520 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
    }
  }
  for (let i = 0; i < fx.dusts.length; i++) {
    const p = fx.dusts[i];
    if (p.life <= 0) continue;
    p.life -= stepDt;
    if (!still) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.92;
      p.vy *= 0.92;
    }
  }
  for (let i = 0; i < fx.sparks.length; i++) {
    const sp = fx.sparks[i];
    if (sp.life <= 0) continue;
    sp.life -= stepDt;
    if (!still) {
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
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

function box(c: Ctx, x: number, y: number, w: number, h: number, fill: string, line = 2): void {
  c.beginPath();
  c.rect(x, y, w, h);
  paint(c, fill, line);
}

function poly(c: Ctx, x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, fill: string, line = 2): void {
  c.beginPath();
  c.moveTo(x0, y0);
  c.lineTo(x1, y1);
  c.lineTo(x2, y2);
  c.closePath();
  paint(c, fill, line);
}

/** Deterministic pseudo-random number in [0, 1) for static school-yard wear texture. */
function wear(i: number): number {
  const v = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
}

// --------------------------------- view ------------------------------------

/** The part of the world the canvas shows, and how many CSS pixels one world unit takes. */
export interface View {
  x: number;
  y: number;
  w: number;
  h: number;
  k: number;
}

const MIN_VIEW_H = 460;

/**
 * Fills any canvas shape. The court always spans the width: tall screens get more
 * sky and more sports field, very wide ones more yard to either side.
 */
export function computeView(cssW: number, cssH: number): View {
  const aspect = Math.max(1, cssW) / Math.max(1, cssH);
  let w = WORLD_W;
  let h = WORLD_W / aspect;
  if (h < MIN_VIEW_H) {
    h = MIN_VIEW_H;
    w = MIN_VIEW_H * aspect;
  }
  const y = h > WORLD_H ? -(h - WORLD_H) * 0.6 : (WORLD_H - h) * 0.6;
  return { x: (WORLD_W - w) / 2, y, w, h, k: Math.max(1, cssW) / w };
}

/** A world font size that never drops below `px` CSS pixels on screen. */
function fontFor(view: View, world: number, px: number): number {
  return Math.round(Math.max(world, px / view.k));
}

// ------------------------------- backdrop ----------------------------------

function drawCloud(c: Ctx, x: number, y: number, scale: number): void {
  c.save();
  c.translate(x, y);
  c.scale(scale, scale);

  c.beginPath();
  c.moveTo(-46, 12);
  c.arc(-28, 2, 16, Math.PI * 0.65, Math.PI * 1.65);
  c.arc(-4, -8, 22, Math.PI * 1.05, Math.PI * 1.88);
  c.arc(24, 0, 18, Math.PI * 1.3, Math.PI * 0.25);
  c.quadraticCurveTo(44, 12, 34, 12);
  c.closePath();
  paint(c, CLOUD_CREAM, 1.8);

  // Subtle flat-bottom sky tint along base
  c.fillStyle = CLOUD_SHADE;
  c.fillRect(-38, 7.5, 74, 3.2);

  c.restore();
}

function drawSun(c: Ctx, x: number, y: number, scale: number): void {
  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
  c.fillStyle = 'rgba(253, 224, 122, 0.34)';
  c.beginPath();
  c.arc(0, 0, 46, 0, TAU);
  c.fill();
  c.strokeStyle = '#fde07a';
  c.lineWidth = 4.2;
  c.lineCap = 'round';
  c.beginPath();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    const outer = i % 2 === 0 ? 46 : 40;
    c.moveTo(Math.cos(a) * 32, Math.sin(a) * 32);
    c.lineTo(Math.cos(a) * outer, Math.sin(a) * outer);
  }
  c.stroke();
  c.lineCap = 'butt';
  disc(c, 0, 0, 26, '#fde07a', 2);
  disc(c, 0, 0, 19, '#fff3b8', 0);
  c.restore();
}

/** A paper kite on its string, for the tall sky of an upright screen. */
function drawKite(c: Ctx, x: number, y: number, sway: number): void {
  c.save();
  c.translate(x + sway * 10, y + sway * 4);
  c.rotate(0.22 + sway * 0.05);
  c.strokeStyle = 'rgba(37, 33, 43, 0.5)';
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(0, 0);
  c.quadraticCurveTo(-30, 190, -150, 330);
  c.stroke();
  c.strokeStyle = INK;
  c.beginPath();
  c.moveTo(0, 66);
  c.bezierCurveTo(34, 100, -6, 132, 30 + sway * 8, 170);
  c.stroke();
  for (let i = 0; i < 3; i++) {
    const by = 92 + i * 30;
    const bx = 14 - (i % 2) * 6;
    poly(c, bx - 13, by - 7, bx, by, bx - 13, by + 7, '#ffd452', 1.8);
    poly(c, bx + 13, by - 7, bx, by, bx + 13, by + 7, '#ffd452', 1.8);
  }
  poly(c, 0, -74, 52, -8, 0, -8, '#e8485e', 2.4);
  poly(c, 0, -74, -52, -8, 0, -8, '#ffd452', 2.4);
  poly(c, -52, -8, 0, 66, 0, -8, '#e8485e', 2.4);
  poly(c, 52, -8, 0, 66, 0, -8, '#ffd452', 2.4);
  c.restore();
}

function drawBird(c: Ctx, x: number, y: number, size: number): void {
  c.strokeStyle = INK;
  c.lineWidth = 3;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(x - size, y - size * 0.2);
  c.quadraticCurveTo(x - size * 0.45, y - size * 0.7, x, y);
  c.quadraticCurveTo(x + size * 0.45, y - size * 0.7, x + size, y - size * 0.2);
  c.stroke();
  c.lineCap = 'butt';
}

function drawSky(c: Ctx, s: JellyVolleyState, view: View, still: boolean): void {
  const left = view.x - 4;
  const wide = view.w + 8;
  c.fillStyle = '#7ec2e8';
  c.fillRect(left, view.y - 4, wide, 100 - view.y);
  c.fillStyle = '#a6d7f2';
  c.fillRect(left, 96, wide, 92);
  c.fillStyle = '#d4eefb';
  c.fillRect(left, 188, wide, 86);
  c.fillStyle = '#eef8fd';
  c.fillRect(left, 274, wide, VERGE_TOP_Y - 274);

  const above = Math.max(0, -view.y);
  const tall = above > 150;
  drawSun(c, view.x + (tall ? 130 : 98), view.y + (tall ? 190 : 72), tall ? 1.7 : 1);

  // Drifting flat-bottomed clouds
  const span = view.w + 220;
  for (let layer = 0; layer < (tall ? 2 : 1); layer++) {
    for (let i = 0; i < CLOUDS.length; i++) {
      const cl = CLOUDS[i];
      const drift = still ? 0 : s.animTime * cl.speed;
      const cx = ((cl.x + drift + 110 + layer * 370) % span) - 110 + view.x;
      const cy = layer === 0 ? view.y + cl.y : view.y * 0.5 + cl.y * 1.4 + 40;
      drawCloud(c, cx, cy, cl.scale * (tall ? 1.5 : 1));
    }
  }

  if (tall) {
    const sway = still ? 0 : Math.sin(s.animTime * 1.3);
    drawKite(c, 690, view.y + above * 0.42 + 40, sway);
    drawBird(c, 270, view.y * 0.34, 24);
    drawBird(c, 335, view.y * 0.34 - 34, 17);
  }

  // The rally count, chalked large in the sky while the ball flies.
  if (s.phase === 'play' && s.rallyHits >= 3) {
    const size = fontFor(view, 54, 26);
    c.font = `800 ${size}px ${PAINT_FONT}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineWidth = size * 0.14;
    c.strokeStyle = INK;
    const ty = tall ? view.y * 0.55 : view.y + 96;
    const text = `${s.rallyHits} hits`;
    c.strokeText(text, NET_X, ty);
    c.fillStyle = s.rallyHits >= 10 ? '#ffe678' : '#fffdf6';
    c.fillText(text, NET_X, ty);
  }
}

function drawWindow(c: Ctx, x: number, y: number, w: number, h: number): void {
  box(c, x, y, w, h, '#f7efd9', 1.6);
  const pad = 3;
  box(c, x + pad, y + pad, w - pad * 2, h - pad * 2, '#b9def0', 1.2);
  c.strokeStyle = '#eef8fd';
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(x + pad + 2, y + h - pad - 3);
  c.lineTo(x + w - pad - 3, y + pad + 2);
  c.stroke();
  // Cross mullion
  c.strokeStyle = '#f7efd9';
  c.lineWidth = 1.6;
  c.beginPath();
  c.moveTo(x + w * 0.5, y + pad);
  c.lineTo(x + w * 0.5, y + h - pad);
  c.moveTo(x + pad, y + h * 0.5);
  c.lineTo(x + w - pad, y + h * 0.5);
  c.stroke();
}

function drawChestnutTree(c: Ctx, x: number, baseY: number, scale: number, shadeShift: number): void {
  // Subtle directional ground shadow cast down-right from morning sun
  c.fillStyle = 'rgba(37, 33, 43, 0.16)';
  c.beginPath();
  c.ellipse(x + 14 * scale, baseY + 2, 26 * scale, 6 * scale, 0.08, 0, TAU);
  c.fill();

  c.save();
  c.translate(x, baseY);
  c.scale(scale, scale);

  // Trunk
  box(c, -9, -58, 18, 60, '#7c4e36', 2);
  c.fillStyle = '#5e3825';
  c.fillRect(1, -56, 6, 56);

  // Rounded leafy crown
  const darkLeaf = shadeShift ? '#447d3d' : '#4f8b46';
  const brightLeaf = shadeShift ? '#639e4e' : '#6ca956';
  disc(c, -24, -68, 28, darkLeaf, 2);
  disc(c, 24, -66, 27, darkLeaf, 2);
  disc(c, 0, -90, 34, darkLeaf, 2);

  // Inner sunlit leaf clusters (without full dark outline to stay soft & layered)
  disc(c, -18, -76, 20, brightLeaf, 0);
  disc(c, 16, -74, 19, brightLeaf, 0);
  disc(c, -2, -96, 24, brightLeaf, 0);
  disc(c, -8, -104, 10, '#85bf68', 0);

  c.restore();
}

function drawSchoolAndYard(c: Ctx, view: View): void {
  // Distant school yard lawn strip
  const left = view.x - 4;
  const wide = view.w + 8;
  box(c, left, 346, wide, 52, '#7db65e', 2);
  c.fillStyle = '#6aa34e';
  c.fillRect(left, 366, wide, 30);

  // Upright screens stand closer to the school, so it rises into the tall sky.
  const near = 1 + Math.min(0.45, Math.max(0, -view.y - 60) / 900);
  c.save();
  c.translate(NET_X, VERGE_TOP_Y);
  c.scale(near, near);
  c.translate(-NET_X, -VERGE_TOP_Y);

  // Warm red-brick school building across the back yard
  const sx = 248;
  const sw = 404;
  const wallTop = 278;
  const wallBot = 368;

  // Main wings roof + wall
  poly(c, sx - 16, wallTop + 2, sx + 22, 242, sx + sw - 22, 242, '#6e3933', 0);
  c.beginPath();
  c.moveTo(sx - 16, wallTop + 2);
  c.lineTo(sx + 22, 242);
  c.lineTo(sx + sw - 22, 242);
  c.lineTo(sx + sw + 16, wallTop + 2);
  c.closePath();
  paint(c, '#6e3933', 2);

  box(c, sx, wallTop, sw, wallBot - wallTop, '#b55b48', 2);

  // Subtle brick courses for texture
  c.fillStyle = '#9c4938';
  for (let row = 0; row < 4; row++) {
    const by = wallTop + 12 + row * 19;
    c.fillRect(sx + 12 + (row % 2) * 26, by, 18, 4);
    c.fillRect(sx + 96 + (row % 2) * 18, by, 16, 4);
    c.fillRect(sx + sw - 118 + (row % 2) * 14, by, 18, 4);
    c.fillRect(sx + sw - 38 - (row % 2) * 16, by, 16, 4);
  }

  // Wing classroom windows (2 rows x 2 each side)
  for (let col = 0; col < 2; col++) {
    const lx = sx + 24 + col * 52;
    const rx = sx + sw - 104 + col * 52;
    drawWindow(c, lx, wallTop + 14, 28, 30);
    drawWindow(c, lx, wallTop + 52, 28, 28);
    drawWindow(c, rx, wallTop + 14, 28, 30);
    drawWindow(c, rx, wallTop + 52, 28, 28);
  }

  // Central pitched gable entrance
  const gx = NET_X;
  box(c, gx - 58, 258, 116, wallBot - 258, '#bd624e', 2);
  poly(c, gx - 68, 260, gx, 212, gx + 68, 260, '#6e3933', 2);
  // Cream eave trim under gable
  c.strokeStyle = '#f5ead4';
  c.lineWidth = 3;
  c.beginPath();
  c.moveTo(gx - 62, 259);
  c.lineTo(gx, 215);
  c.lineTo(gx + 62, 259);
  c.stroke();

  // Gable clock face with tiny hands
  disc(c, gx, 246, 13, '#f7efd9', 1.8);
  c.strokeStyle = INK;
  c.lineWidth = 1.6;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(gx, 246);
  c.lineTo(gx - 5.5, 242);
  c.moveTo(gx, 246);
  c.lineTo(gx + 4.5, 238.5);
  c.stroke();
  c.lineCap = 'butt';
  disc(c, gx, 246, 1.6, INK, 0);

  // Brass school bell hanging under the gable roof eave
  c.strokeStyle = INK;
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(gx - 51, 259);
  c.lineTo(gx - 51, 265);
  c.stroke();
  c.beginPath();
  c.moveTo(gx - 57, 275);
  c.quadraticCurveTo(gx - 56, 264, gx - 51, 264);
  c.quadraticCurveTo(gx - 46, 264, gx - 45, 275);
  c.closePath();
  paint(c, '#f2b938', 1.5);
  disc(c, gx - 51, 276.5, 2, '#c4861c', 1.2);
  c.fillStyle = '#fff3b8';
  c.fillRect(gx - 53.5, 266.5, 2, 4.5);

  // Upper center windows & school entrance double doors
  drawWindow(c, gx - 34, 278, 24, 26);
  drawWindow(c, gx + 10, 278, 24, 26);
  box(c, gx - 24, 322, 48, 46, '#f5ead4', 1.8);
  box(c, gx - 19, 327, 17, 41, '#5b392e', 1.4);
  box(c, gx + 2, 327, 17, 41, '#5b392e', 1.4);
  disc(c, gx - 5, 348, 1.6, '#f2b938', 0);
  disc(c, gx + 5, 348, 1.6, '#f2b938', 0);

  // Rounded leafy chestnut trees flanking the yard
  drawChestnutTree(c, 58, 378, 1.05, 0);
  drawChestnutTree(c, 162, 372, 0.88, 1);
  drawChestnutTree(c, 738, 372, 0.9, 1);
  drawChestnutTree(c, 842, 378, 1.08, 0);
  if (view.x < -20) {
    drawChestnutTree(c, -90, 378, 0.96, 1);
    drawChestnutTree(c, 990, 378, 1, 1);
  }
  c.restore();

  // Low green-post playground wire fence behind the court
  const fenceTop = 356;
  const fenceBot = VERGE_TOP_Y;
  c.strokeStyle = 'rgba(37, 33, 43, 0.22)';
  c.lineWidth = 1.2;
  c.beginPath();
  for (let x = Math.floor(view.x / 22) * 22; x < view.x + view.w; x += 22) {
    c.moveTo(x, fenceTop + 4);
    c.lineTo(x + 22, fenceBot);
    c.moveTo(x + 22, fenceTop + 4);
    c.lineTo(x, fenceBot);
  }
  c.stroke();

  box(c, left, fenceTop, wide, 5, '#4b8647', 1.6);
  for (let x = 28 + Math.floor((view.x - 28) / 78) * 78; x < view.x + view.w; x += 78) {
    c.fillStyle = 'rgba(37, 33, 43, 0.15)';
    c.beginPath();
    c.ellipse(x + 5, fenceBot + 2, 8, 2.6, 0.1, 0, TAU);
    c.fill();
    box(c, x - 3.5, fenceTop - 3, 7, fenceBot - fenceTop + 4, '#457d42', 1.6);
  }
}

function drawYardProps(c: Ctx): void {
  // Left wooden school-yard bench tucked by the fence with a tiny sports water bottle
  const bx = 76;
  const by = 405;
  c.fillStyle = 'rgba(37, 33, 43, 0.2)';
  c.beginPath();
  c.ellipse(bx + 36, by + 2, 34, 4.5, 0.05, 0, TAU);
  c.fill();

  box(c, bx + 6, by - 19, 5, 19, '#5e3825', 1.5);
  box(c, bx + 53, by - 19, 5, 19, '#5e3825', 1.5);
  box(c, bx, by - 21, 64, 7, '#9e683f', 1.5);
  box(c, bx - 2, by - 11, 68, 6, '#b57a4c', 1.6);
  box(c, bx + 5, by - 5, 5, 7, '#6f4526', 1.5);
  box(c, bx + 54, by - 5, 5, 7, '#6f4526', 1.5);

  // Tiny sports water bottle perched on the right end of the bench
  box(c, bx + 49, by - 21, 7, 10, '#3a86c8', 1.4);
  box(c, bx + 50, by - 24, 5, 3, '#fffdf6', 1.2);
  box(c, bx + 51.5, by - 26, 2, 2, '#25212b', 0);

  // Right small galvanized chalk bucket tucked near the fence & court edge
  const cx = 774;
  const cy = 405;
  c.fillStyle = 'rgba(37, 33, 43, 0.2)';
  c.beginPath();
  c.ellipse(cx + 4, cy + 1.5, 12, 3.8, 0.08, 0, TAU);
  c.fill();

  // Two chalk sticks peeking out of the bucket
  c.save();
  c.translate(cx - 2, cy - 13);
  c.rotate(-0.22);
  box(c, -2, -5, 4, 8, '#f8f4e8', 1.2);
  c.restore();
  c.save();
  c.translate(cx + 3, cy - 13);
  c.rotate(0.18);
  box(c, -2, -6, 4, 9, '#fffdf6', 1.2);
  c.restore();

  c.beginPath();
  c.moveTo(cx - 8, cy - 13);
  c.lineTo(cx + 8, cy - 13);
  c.lineTo(cx + 6, cy);
  c.lineTo(cx - 6, cy);
  c.closePath();
  paint(c, '#b8c2cc', 1.6);
  c.fillStyle = '#8e99a6';
  c.fillRect(cx + 1, cy - 11.5, 4, 10);
  c.strokeStyle = INK;
  c.lineWidth = 1.4;
  c.beginPath();
  c.arc(cx, cy - 11, 7.5, 0.15 * Math.PI, 0.85 * Math.PI);
  c.stroke();
}

// ---------------------------------- court ----------------------------------

function drawTouchDots(c: Ctx, s: JellyVolleyState, side: 0 | 1, xs: readonly number[]): void {
  const activeSide = s.touchSide === side;
  const count = activeSide ? s.sideTouches : 0;
  const y = FLOOR_Y + 13;

  for (let i = 0; i < xs.length; i++) {
    const x = xs[i];
    const lit = i < count;
    c.save();
    c.translate(x, y);
    c.scale(1.18, 0.72);
    if (lit) {
      const hot = count >= 3;
      disc(c, 0, 0, 9.5, hot ? 'rgba(255, 168, 64, 0.45)' : 'rgba(255, 224, 108, 0.45)', 0);
      disc(c, 0, 0, 6.2, hot ? '#ffb142' : '#fff6cf', 1.6);
      disc(c, 0, 0, 2.8, hot ? '#fff6cf' : '#f2b938', 0);
    } else {
      c.beginPath();
      c.arc(0, 0, 5.5, 0, TAU);
      c.fillStyle = 'rgba(248, 244, 232, 0.28)';
      c.fill();
      c.lineWidth = 1.6;
      c.strokeStyle = 'rgba(248, 244, 232, 0.68)';
      c.stroke();
    }
    c.restore();
  }
}

function drawGrassTufts(c: Ctx, startY: number, spanY: number, count: number, seedOffset: number, dark: string, light: string): void {
  c.lineWidth = 1.8;
  c.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const gx = 18 + wear(seedOffset + i * 3) * (WORLD_W - 36);
    const gy = startY + wear(seedOffset + i * 3 + 1) * spanY;
    const h = 5 + wear(seedOffset + i * 3 + 2) * 4;
    c.strokeStyle = i % 2 === 0 ? dark : light;
    c.beginPath();
    c.moveTo(gx - 3, gy);
    c.lineTo(gx - 5, gy - h * 0.85);
    c.moveTo(gx, gy);
    c.lineTo(gx + 0.5, gy - h);
    c.moveTo(gx + 3, gy);
    c.lineTo(gx + 5, gy - h * 0.8);
    c.stroke();
  }
  c.lineCap = 'butt';
}

/** Running track, lawn, a bench and a school bag below the court. */
function drawForeground(c: Ctx, view: View): void {
  const bottom = view.y + view.h;
  if (bottom <= WORLD_H + 6) return;
  const left = view.x - 4;
  const wide = view.w + 8;
  box(c, left, WORLD_H - 8, wide, bottom - WORLD_H + 16, '#5d9a49', 0);

  const trackTop = WORLD_H + 14;
  const lane = Math.min(52, Math.max(30, (bottom - trackTop) * 0.14));
  box(c, left, trackTop, wide, lane * 3, '#b9573f', 2.4);
  c.fillStyle = CHALK;
  for (let i = 1; i < 3; i++) c.fillRect(left, trackTop + lane * i - 2, wide, 4);
  c.font = `800 ${Math.round(lane * 0.6)}px ${PAINT_FONT}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  for (let i = 0; i < 3; i++) c.fillText(String(i + 1), 56, trackTop + lane * (i + 0.5));
  c.fillRect(100, trackTop + 3, 7, lane * 3 - 6);

  const lawnTop = trackTop + lane * 3;
  const room = bottom - lawnTop;
  drawGrassTufts(c, lawnTop + 14, Math.max(1, room - 20), Math.round(room / 6), 640, '#3e6f35', '#83c466');
  if (room < 110) return;

  const base = lawnTop + Math.min(room - 22, 40 + room * 0.55);
  const size = Math.min(1.25, (room - 20) / 150);
  drawBench(c, 210, base, size);
  drawSchoolBag(c, 640, base + 8, size);
  drawCone(c, 795, base - 40 * size, size);
  for (let i = 0; i < 9; i++) {
    const fx = 40 + wear(700 + i * 2) * 820;
    const fy = lawnTop + 16 + wear(701 + i * 2) * (room - 28);
    for (let p = 0; p < 5; p++) {
      disc(c, fx + Math.cos((p / 5) * TAU) * 5, fy + Math.sin((p / 5) * TAU) * 4, 3.6, '#fffdf6', 0);
    }
    disc(c, fx, fy, 3, '#ffd452', 0);
  }
}

function groundShadow(c: Ctx, x: number, y: number, rx: number): void {
  c.fillStyle = 'rgba(37, 33, 43, 0.22)';
  c.beginPath();
  c.ellipse(x + 8, y, rx, rx * 0.13, 0, 0, TAU);
  c.fill();
}

function drawBench(c: Ctx, x: number, y: number, size: number): void {
  c.save();
  c.translate(x, y);
  c.scale(size, size);
  groundShadow(c, 0, 0, 120);
  box(c, -92, -82, 12, 82, '#3f4654', 2.4);
  box(c, 80, -82, 12, 82, '#3f4654', 2.4);
  box(c, -108, -90, 216, 20, '#b57a4c', 2.4);
  box(c, -108, -64, 216, 16, '#9e683f', 2.4);
  box(c, -114, -40, 228, 18, '#c48a5a', 2.4);
  // Water bottle left on the seat
  box(c, 56, -78, 24, 38, '#3a86c8', 2.2);
  box(c, 60, -88, 16, 10, '#fffdf6', 2);
  c.restore();
}

function drawSchoolBag(c: Ctx, x: number, y: number, size: number): void {
  c.save();
  c.translate(x, y);
  c.scale(size, size);
  groundShadow(c, 0, 0, 72);
  c.strokeStyle = INK;
  c.lineWidth = 9;
  c.beginPath();
  c.arc(0, -96, 24, Math.PI, 0);
  c.stroke();
  c.beginPath();
  c.moveTo(-60, 0);
  c.lineTo(-58, -66);
  c.quadraticCurveTo(-54, -108, 0, -108);
  c.quadraticCurveTo(54, -108, 58, -66);
  c.lineTo(60, 0);
  c.closePath();
  paint(c, '#2f6fb0', 2.6);
  box(c, -42, -48, 84, 40, '#3f86c9', 2.4);
  c.fillStyle = '#ffd452';
  c.fillRect(-42, -52, 84, 8);
  disc(c, 26, -34, 6, '#ffd452', 2);
  // A ruler poking out of the top
  c.translate(30, -100);
  c.rotate(0.3);
  box(c, -7, -38, 14, 40, '#ffe89e', 2.2);
  c.restore();
}

function drawCone(c: Ctx, x: number, y: number, size: number): void {
  c.save();
  c.translate(x, y);
  c.scale(size, size);
  groundShadow(c, 0, 0, 36);
  poly(c, -26, -6, 0, -78, 26, -6, '#f28a2e', 2.4);
  c.fillStyle = '#fffdf6';
  c.fillRect(-13, -42, 26, 10);
  box(c, -34, -8, 68, 10, '#f28a2e', 2.4);
  c.restore();
}

function drawCourt(c: Ctx, s: JellyVolleyState, view: View): void {
  const left = view.x - 4;
  const wide = view.w + 8;
  // Sunlit grass verge above the court
  box(c, left, VERGE_TOP_Y, wide, COURT_TOP_Y - VERGE_TOP_Y, '#65a44d', 2);
  c.fillStyle = '#79b85b';
  c.fillRect(left, VERGE_TOP_Y + 2, wide, 8);
  drawGrassTufts(c, VERGE_TOP_Y + 12, COURT_TOP_Y - VERGE_TOP_Y - 15, 22, 100, '#487e3d', '#82c565');

  // Terracotta sports surface + lower bevel + foreground turf border
  box(c, left, COURT_TOP_Y, wide, COURT_BOT_Y - COURT_TOP_Y, '#c96c4e', 2);
  c.fillStyle = '#d37657';
  c.fillRect(left, COURT_TOP_Y + 4, wide, 20);

  // Deterministic terracotta court grit specks
  for (let i = 0; i < 64; i++) {
    const gx = 36 + wear(200 + i * 2) * (WORLD_W - 72);
    const gy = COURT_TOP_Y + 8 + wear(201 + i * 2) * (COURT_BOT_Y - COURT_TOP_Y - 16);
    const sz = 1.5 + wear(202 + i * 2) * 1.8;
    c.fillStyle = i % 3 === 0 ? '#df8667' : '#ab5438';
    c.fillRect(gx, gy, sz, sz * 0.75);
  }

  // Subtle sneaker scuff curves across both halves
  c.strokeStyle = 'rgba(56, 30, 24, 0.16)';
  c.lineWidth = 1.6;
  c.lineCap = 'round';
  for (let i = 0; i < 8; i++) {
    const sideBase = i < 4 ? 105 : 535;
    const sx = sideBase + wear(350 + i * 3) * 240;
    const sy = COURT_TOP_Y + 14 + wear(351 + i * 3) * 26;
    const rot = (wear(352 + i * 3) - 0.5) * 1.4;
    c.beginPath();
    c.arc(sx, sy, 9 + (i % 3) * 2, rot, rot + 1.15);
    c.stroke();
  }
  c.lineCap = 'butt';

  box(c, left, COURT_BOT_Y, wide, 12, '#b55d42', 2);
  box(c, left, COURT_BOT_Y + 12, wide, WORLD_H - COURT_BOT_Y - 8, '#538d44', 2);
  drawGrassTufts(c, COURT_BOT_Y + 18, WORLD_H - COURT_BOT_Y - 22, 24, 420, '#3e6f35', '#6eb058');

  // Bold chalk-white court sidelines and center line
  c.strokeStyle = CHALK;
  c.lineWidth = 4;
  c.lineCap = 'round';
  c.beginPath();
  // Back sideline
  c.moveTo(46, COURT_TOP_Y + 6);
  c.lineTo(WORLD_W - 46, COURT_TOP_Y + 6);
  // Front sideline
  c.moveTo(26, COURT_BOT_Y - 5);
  c.lineTo(WORLD_W - 26, COURT_BOT_Y - 5);
  // Left & right sidelines
  c.moveTo(46, COURT_TOP_Y + 6);
  c.lineTo(26, COURT_BOT_Y - 5);
  c.moveTo(WORLD_W - 46, COURT_TOP_Y + 6);
  c.lineTo(WORLD_W - 26, COURT_BOT_Y - 5);
  // Center court line
  c.moveTo(NET_X, COURT_TOP_Y + 6);
  c.lineTo(NET_X, COURT_BOT_Y - 5);
  c.stroke();
  c.lineCap = 'butt';

  // Worn chalk line breaks so court markings look hand-rolled
  c.fillStyle = '#c96c4e';
  for (let i = 0; i < 14; i++) {
    const cx = 64 + wear(510 + i * 2) * (WORLD_W - 128);
    const cy = i % 2 === 0 ? COURT_TOP_Y + 4.5 : COURT_BOT_Y - 6.5;
    c.fillRect(cx, cy, 4 + wear(511 + i * 2) * 5, 3);
  }

  // 3 chalk touch dots on each half
  drawTouchDots(c, s, 0, LEFT_DOT_X);
  drawTouchDots(c, s, 1, RIGHT_DOT_X);
}

// ----------------------------------- net -----------------------------------

function drawNet(c: Ctx, s: JellyVolleyState, still: boolean): void {
  const bow = still ? 0 : s.netRipple * s.netRippleDir * Math.sin(s.animTime * 42) * 7;
  const topY = NET_TOP_Y;
  const tapeBotY = NET_TOP_Y + 11;
  const meshBotY = FLOOR_Y - 4;
  const midY = (tapeBotY + meshBotY) * 0.5;

  // Directional ground shadow
  c.fillStyle = 'rgba(37, 33, 43, 0.24)';
  c.beginPath();
  c.ellipse(NET_X + 5, FLOOR_Y + 3, 16, 5, 0.08, 0, TAU);
  c.fill();

  // Thin rear perspective post & depth rib on the far side of the net
  const topBow = bow * 0.4;
  const rearX = NET_X + 5;
  const rearTopY = topY - 10;
  const rearBotY = FLOOR_Y - 12;
  box(c, rearX - 2, rearTopY + 2, 4.5, rearBotY - rearTopY, '#2f3540', 1.4);
  c.strokeStyle = 'rgba(250, 243, 223, 0.72)';
  c.lineWidth = 2.5;
  c.beginPath();
  c.moveTo(NET_X + topBow, topY + 2);
  c.lineTo(rearX, rearTopY + 3);
  c.stroke();
  disc(c, rearX, rearTopY, 3, '#4c5464', 1.4);

  // Woven white mesh lattice bowing sideways on graze
  c.strokeStyle = 'rgba(255, 252, 242, 0.88)';
  c.lineWidth = 1.6;
  c.beginPath();
  for (let i = 1; i <= 7; i++) {
    const t = i / 8;
    const y = tapeBotY + t * (meshBotY - tapeBotY);
    const localBow = bow * Math.sin(t * Math.PI);
    c.moveTo(NET_X - NET_HALF_W + localBow, y);
    c.lineTo(NET_X + NET_HALF_W + localBow, y);
  }
  for (let xOff = -NET_HALF_W + 2; xOff <= NET_HALF_W - 2; xOff += 4) {
    c.moveTo(NET_X + xOff + bow * 0.3, tapeBotY);
    c.quadraticCurveTo(NET_X + xOff + bow, midY, NET_X + xOff, meshBotY);
  }
  c.stroke();

  // Dark-slate steel post
  box(c, NET_X - 4.5, topY + 2, 9, FLOOR_Y - topY, '#3f4654', 2);
  c.fillStyle = '#5e677a';
  c.fillRect(NET_X - 2.5, topY + 4, 2.5, FLOOR_Y - topY - 4);
  // Base collar
  box(c, NET_X - 8, FLOOR_Y - 6, 16, 8, '#2f3540', 1.8);

  // Crisp cream-white top canvas tape
  c.beginPath();
  c.moveTo(NET_X - NET_HALF_W - 1 + topBow, topY);
  c.lineTo(NET_X + NET_HALF_W + 1 + topBow, topY);
  c.lineTo(NET_X + NET_HALF_W + 1 + topBow, tapeBotY);
  c.lineTo(NET_X - NET_HALF_W - 1 + topBow, tapeBotY);
  c.closePath();
  paint(c, '#faf3df', 1.8);

  // Post top cap
  disc(c, NET_X + topBow, topY, 5, '#5e677a', 1.8);
}

// ------------------------------- fruit jellies -----------------------------

function traceJellyBody(c: Ctx): void {
  const r = JELLY_R;
  c.beginPath();
  c.moveTo(-r + 6, 0);
  c.quadraticCurveTo(-r, 0, -r, -7);
  c.bezierCurveTo(-r, -r * 0.72, -r * 0.56, -r * 1.03, 0, -r * 1.03);
  c.bezierCurveTo(r * 0.56, -r * 1.03, r, -r * 0.72, r, -7);
  c.quadraticCurveTo(r, 0, r - 6, 0);
  c.closePath();
}

function drawJelly(c: Ctx, s: JellyVolleyState, j: JellyState, still: boolean): void {
  const ball = s.ball;
  const scored = (s.phase === 'point' || s.phase === 'match_over') && s.pointWinner !== -1;
  const happy = scored && s.pointWinner === j.id;
  const sad = scored && s.pointWinner !== j.id;
  const fill = j.id === 0 ? RASPBERRY_FILL : LIME_FILL;
  const shade = j.id === 0 ? RASPBERRY_SHADE : LIME_SHADE;
  const rim = j.id === 0 ? RASPBERRY_RIM : LIME_RIM;

  // Soft contact shadow on FLOOR_Y
  const alt = Math.max(0, FLOOR_Y - j.y);
  const sc = jellyScale(j);
  const shadowScale = Math.max(0.45, 1 - alt / 260);
  c.fillStyle = `rgba(37, 33, 43, ${(0.27 * Math.max(0.32, 1 - alt / 240)).toFixed(3)})`;
  c.beginPath();
  c.ellipse(j.x, FLOOR_Y + 3, JELLY_R * sc.sx * 0.92 * shadowScale, 8 * shadowScale, 0, 0, TAU);
  c.fill();

  // Breathing at rest, leaning when it runs, hopping for joy, slumping when beaten.
  const breath = still ? 0 : Math.sin(s.animTime * 3.4 + j.id * 2) * 0.022;
  const lean = still ? 0 : (j.vx / 365) * 0.13;
  const hop = happy && !still ? Math.abs(Math.sin(s.animTime * 9)) * 16 : 0;
  const sag = sad ? 0.1 : 0;

  c.save();
  c.translate(j.x, j.y - hop);
  c.transform(1, 0, lean, 1, 0, 0);
  c.scale(sc.sx + breath + sag, sc.sy - breath - sag);

  // Body fill & jewel shading clipped cleanly to the dome
  c.save();
  traceJellyBody(c);
  c.fillStyle = fill;
  c.fill();
  c.clip();

  // Lower crescent inner shade
  c.fillStyle = shade;
  c.beginPath();
  c.ellipse(j.id === 0 ? -7 : 7, 3, JELLY_R * 1.08, 22, 0, 0, TAU);
  c.fill();

  // Pale translucent jelly rim along base
  c.fillStyle = rim;
  c.globalAlpha = 0.5;
  c.beginPath();
  c.ellipse(0, -1, JELLY_R * 0.84, 5.2, 0, 0, TAU);
  c.fill();
  c.globalAlpha = 1;

  // Two crisp curved glossy specular highlights near the top curve
  c.fillStyle = 'rgba(255, 255, 255, 0.68)';
  c.beginPath();
  c.ellipse(-15, -28, 12, 5.2, -0.52, 0, TAU);
  c.fill();
  c.beginPath();
  c.ellipse(-2, -36, 4.2, 2.5, -0.18, 0, TAU);
  c.fill();

  // Internal translucent fruit bubbles suspended in the jelly dome
  const bDir = j.id === 0 ? -1 : 1;
  c.fillStyle = 'rgba(255, 255, 255, 0.28)';
  c.beginPath();
  c.arc(bDir * 24, -14, 2.4, 0, TAU);
  c.arc(bDir * 17, -23, 1.7, 0, TAU);
  c.arc(bDir * 29, -21, 1.4, 0, TAU);
  c.fill();
  c.restore();

  // Crisp ink outline
  traceJellyBody(c);
  c.lineWidth = 2.4;
  c.strokeStyle = INK;
  c.stroke();

  // Eyes facing toward the net, pupils tracking the ball
  const dir = j.id === 0 ? 1 : -1;
  const look = eyeLookVector(j, ball);
  const pxOff = look.dx * 2.6;
  const pyOff = look.dy * 3.1;

  for (let i = 0; i < 2; i++) {
    const ex = dir * (i === 0 ? 7.5 : 22.5);
    const ey = -22;
    const rx = i === 0 ? 7.2 : 6.4;
    const ry = 8.4;

    c.beginPath();
    c.ellipse(ex, ey, rx, ry, 0, 0, TAU);
    paint(c, '#ffffff', 1.8);

    // Glossy pupil + tiny catchlight
    const px = ex + pxOff;
    const py = ey + pyOff;
    disc(c, px, py, 3.4, INK, 0);
    disc(c, px - 1.1, py - 1.3, 1.25, '#ffffff', 0);

    // Subtle expressive eyebrow when jumping or spiking
    if (!j.grounded || j.surprisedT > 0) {
      const tilt = (i === 0 ? 1 : -0.7) * dir * 1.6;
      c.strokeStyle = INK;
      c.lineWidth = 2;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(ex - 4.5, ey - 10.5 - tilt);
      c.lineTo(ex + 4.5, ey - 10.5 + tilt);
      c.stroke();
      c.lineCap = 'butt';
    }
  }

  // Expressive mouth
  const mx = dir * 15;
  const my = -9.5;
  if (sad) {
    c.strokeStyle = INK;
    c.lineWidth = 2.4;
    c.lineCap = 'round';
    c.beginPath();
    c.arc(mx, my + 4, 6, 1.2 * Math.PI, 1.8 * Math.PI);
    c.stroke();
    // Drooping brows and one fat tear
    c.beginPath();
    c.moveTo(dir * 2, -31);
    c.lineTo(dir * 11, -35);
    c.moveTo(dir * 28, -31);
    c.lineTo(dir * 19, -35);
    c.stroke();
    c.lineCap = 'butt';
    disc(c, dir * 28, -10, 4, '#bfe6ff', 1.6);
  } else if (happy) {
    c.beginPath();
    c.arc(mx, my - 1.5, 6.2, 0, Math.PI, false);
    c.closePath();
    paint(c, '#701826', 1.8);
    c.fillStyle = '#ff8a98';
    c.beginPath();
    c.ellipse(mx, my + 2, 3.2, 1.8, 0, 0, TAU);
    c.fill();
  } else if (j.surprisedT > 0 || !j.grounded) {
    c.beginPath();
    c.ellipse(mx, my, 3.4, 4.4, 0, 0, TAU);
    paint(c, '#701826', 1.8);
  } else {
    c.strokeStyle = INK;
    c.lineWidth = 2;
    c.lineCap = 'round';
    c.beginPath();
    c.arc(mx, my - 2, 5.2, 0.2 * Math.PI, 0.8 * Math.PI);
    c.stroke();
    c.lineCap = 'butt';
  }

  c.restore();
}

// -------------------------------- beach ball -------------------------------

function drawServeGuide(c: Ctx, s: JellyVolleyState, view: View, still: boolean): void {
  const pulse = still ? 0.5 : 0.5 + 0.5 * Math.sin(s.animTime * 8);
  const bx = s.ball.x;
  const by = s.ball.y;

  // Pulsing serve ring around hovering ball
  c.save();
  c.strokeStyle = `rgba(255, 248, 214, ${(0.5 + pulse * 0.35).toFixed(3)})`;
  c.lineWidth = 2;
  c.beginPath();
  c.arc(bx, by, BALL_R + 7 + pulse * 4, 0, TAU);
  c.stroke();

  // Soft vertical drop guide tick beneath the ball
  c.strokeStyle = 'rgba(255, 248, 224, 0.45)';
  c.lineWidth = 2;
  c.setLineDash(SERVE_DASH);
  c.beginPath();
  c.moveTo(bx, by + BALL_R + 12);
  c.lineTo(bx, FLOOR_Y - 12);
  c.stroke();
  c.setLineDash(NO_DASH);

  // Crisp ink-outlined serve pill above the hovering ball
  const label = s.mode === 'cpu'
    ? (s.server === 0 ? 'Your serve' : 'Its serve')
    : (s.server === 0 ? 'Berry serve' : 'Lime serve');
  const size = fontFor(view, 14, 12.5);
  c.font = `800 ${size}px ${PAINT_FONT}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const pw = Math.ceil(c.measureText(label).width) + size * 1.4;
  const ph = size * 1.7;
  const pr = ph * 0.5;
  const py = by - BALL_R - ph * 0.5 - 12;
  const halfInner = Math.max(0, pw * 0.5 - pr);

  c.beginPath();
  c.arc(bx - halfInner, py, pr, Math.PI * 0.5, Math.PI * 1.5);
  c.arc(bx + halfInner, py, pr, -Math.PI * 0.5, Math.PI * 0.5);
  c.closePath();
  paint(c, s.server === 0 ? '#ffe9ec' : '#e6fae8', 1.8);

  c.fillStyle = INK;
  c.fillText(label, bx, py + 0.5);
  c.restore();
}

function drawSpeedStreaks(c: Ctx, b: BallState): void {
  const spd = Math.hypot(b.vx, b.vy);
  if (spd < 40) return;
  const nx = -b.vx / spd;
  const ny = -b.vy / spd;
  const px = -ny;
  const py = nx;

  c.save();
  c.strokeStyle = 'rgba(255, 252, 240, 0.72)';
  c.lineWidth = 2.4;
  c.lineCap = 'round';
  for (let i = -1; i <= 1; i++) {
    const startOff = BALL_R + 5 + Math.abs(i) * 4;
    const len = 24 - Math.abs(i) * 6;
    const sx = b.x + nx * startOff + px * i * 11;
    const sy = b.y + ny * startOff + py * i * 11;
    c.beginPath();
    c.moveTo(sx, sy);
    c.lineTo(sx + nx * len, sy + ny * len);
    c.stroke();
  }
  c.restore();
}

function drawBeachBall(c: Ctx, s: JellyVolleyState, view: View, still: boolean): void {
  const b = s.ball;

  // Ground shadow directly beneath ball.x
  const alt = Math.max(0, FLOOR_Y - BALL_R - b.y);
  const scale = Math.max(0.28, 1 - alt / 380);
  c.fillStyle = `rgba(37, 33, 43, ${(0.25 * scale).toFixed(3)})`;
  c.beginPath();
  c.ellipse(b.x, FLOOR_Y + 3, BALL_R * (0.9 * scale + 0.14), 6 * (0.72 * scale + 0.28), 0, 0, TAU);
  c.fill();

  if (s.phase === 'serve') {
    drawServeGuide(c, s, view, still);
  } else if (s.phase === 'play' && s.rallySpeedMult > 1.12 && !still) {
    drawSpeedStreaks(c, b);
  }

  // Spinning 6-panel beach ball
  c.save();
  c.translate(b.x, b.y);

  c.save();
  c.rotate(b.rot);
  c.beginPath();
  c.arc(0, 0, BALL_R, 0, TAU);
  c.clip();

  const slice = TAU / 6;
  for (let i = 0; i < 6; i++) {
    const a0 = i * slice;
    const a1 = a0 + slice;
    c.beginPath();
    c.moveTo(0, 0);
    c.arc(0, 0, BALL_R + 1, a0, a1);
    c.closePath();
    c.fillStyle = BALL_PANEL_COLORS[i];
    c.fill();
    c.lineWidth = 1.4;
    c.strokeStyle = INK;
    c.stroke();
  }

  // Subtle curved meridian seams across the panels
  c.strokeStyle = 'rgba(37, 33, 43, 0.22)';
  c.lineWidth = 1.1;
  for (let i = 0; i < 6; i++) {
    const a = i * slice + slice * 0.5;
    const mx = Math.cos(a) * BALL_R;
    const my = Math.sin(a) * BALL_R;
    const cx = Math.cos(a + 0.35) * (BALL_R * 0.52);
    const cy = Math.sin(a + 0.35) * (BALL_R * 0.52);
    c.beginPath();
    c.moveTo(0, 0);
    c.quadraticCurveTo(cx, cy, mx, my);
    c.stroke();
  }

  // Cream center button
  disc(c, 0, 0, 5.2, '#fff9eb', 1.4);
  c.restore();

  // Warm terracotta bounce-light along the underside & subtle shade
  c.strokeStyle = 'rgba(222, 118, 82, 0.38)';
  c.lineWidth = 3.6;
  c.lineCap = 'round';
  c.beginPath();
  c.arc(0, 0, BALL_R - 2, 0.18 * Math.PI, 0.82 * Math.PI);
  c.stroke();
  c.lineCap = 'butt';

  c.fillStyle = 'rgba(37, 33, 43, 0.12)';
  c.beginPath();
  c.arc(0, 0, BALL_R, 0.12 * Math.PI, 0.92 * Math.PI);
  c.fill();

  c.beginPath();
  c.arc(0, 0, BALL_R, 0, TAU);
  c.lineWidth = 2.2;
  c.strokeStyle = INK;
  c.stroke();

  // Curved glossy highlight from morning sun
  c.fillStyle = 'rgba(255, 255, 255, 0.65)';
  c.beginPath();
  c.ellipse(-7, -8.5, 6.2, 2.8, -0.62, 0, TAU);
  c.fill();

  c.restore();
}

// ----------------------------------- fx ------------------------------------

function drawFx(c: Ctx, fx: Fx): void {
  // Chalk dust puffs
  for (let i = 0; i < fx.dusts.length; i++) {
    const p = fx.dusts[i];
    if (p.life <= 0) continue;
    const t = 1 - p.life / p.maxLife;
    c.globalAlpha = Math.max(0, 1 - t) * 0.72;
    disc(c, p.x, p.y, p.r * (0.7 + t * 0.7), p.color, 1.2);
  }
  c.globalAlpha = 1;

  // Fruit-jelly bounce droplets
  for (let i = 0; i < fx.droplets.length; i++) {
    const d = fx.droplets[i];
    if (d.life <= 0) continue;
    c.globalAlpha = Math.min(1, (d.life / d.maxLife) * 1.4);
    disc(c, d.x, d.y, d.r, d.color, 1.3);
  }
  c.globalAlpha = 1;

  // Net spark twangs
  for (let i = 0; i < fx.sparks.length; i++) {
    const sp = fx.sparks[i];
    if (sp.life <= 0) continue;
    c.globalAlpha = Math.min(1, (sp.life / sp.maxLife) * 1.5);
    c.save();
    c.translate(sp.x, sp.y);
    c.rotate(sp.rot);
    c.strokeStyle = INK;
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(-4, 0);
    c.lineTo(5, 0);
    c.stroke();
    c.strokeStyle = '#fff3a8';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(-3.5, 0);
    c.lineTo(4.5, 0);
    c.stroke();
    c.restore();
  }
  c.globalAlpha = 1;

}

// -------------------------------- public API -------------------------------

export function drawScene(c: Ctx, s: JellyVolleyState, fx: Fx, view: View, still: boolean): void {
  c.lineJoin = 'round';
  c.textBaseline = 'alphabetic';

  drawSky(c, s, view, still);
  drawSchoolAndYard(c, view);
  drawCourt(c, s, view);
  drawForeground(c, view);
  drawYardProps(c);
  drawNet(c, s, still);
  drawJelly(c, s, s.jellies[0], still);
  drawJelly(c, s, s.jellies[1], still);
  drawBeachBall(c, s, view, still);
  drawFx(c, fx);
}
