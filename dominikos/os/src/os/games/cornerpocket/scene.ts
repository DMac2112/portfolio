// Corner Pocket — youth-club green cloth table renderer, pooled zero-alloc FX, and orientation mapping.
import {
  AIM_OBJECT_STUB,
  BALL_R,
  CORNER_OPEN,
  CORNER_POCKET_R,
  FOOT_SPOT_X,
  FOOT_SPOT_Y,
  HEAD_STRING_X,
  PLAY_H,
  PLAY_W,
  POCKETS,
  SIDE_OPEN,
  SIDE_POCKET_R,
  type AimPreview,
  type Ball,
  type PoolState,
} from './engine';

export const RAIL = 42;
export const TABLE_W = PLAY_W + RAIL * 2; // 964
export const TABLE_H = PLAY_H + RAIL * 2; // 524

const TAU = Math.PI * 2;

export const BALL_COLORS: Record<number, string> = {
  1: '#e5b525', // mustard
  2: '#1f59b8', // cobalt
  3: '#c7322e', // crimson
  4: '#65368c', // plum
  5: '#df6a22', // tangerine
  6: '#1d7546', // forest
  7: '#822532', // burgundy
  8: '#1a1d22', // charcoal
  9: '#e5b525',
  10: '#1f59b8',
  11: '#c7322e',
  12: '#65368c',
  13: '#df6a22',
  14: '#1d7546',
  15: '#822532',
};

const IVORY = '#f4efe0';
const INK = '#241209';
const CLOTH_BASE = '#215c3d';
const CUSHION_SHADED = '#153f29';
const CUSHION_SHADED_HI = '#225e3f';
const CUSHION_LIT = '#1d5436';
const CUSHION_LIT_HI = '#2e7d53';
const MAHOGANY = '#5c311b';
const MAHOGANY_HI = '#784326';
const MAHOGANY_DARK = '#3d1e10';
const BRASS = '#d8a83e';
const BRASS_HI = '#f6dc8a';
const CHALK_BLUE = '#3f84bf';
const BALL_FONT = '"Trebuchet MS", "Segoe UI", Tahoma, sans-serif';

// ---------------------------- coordinate mapping ----------------------------

export function clothToCanvas(x: number, y: number, vertical: boolean): { cx: number; cy: number } {
  if (vertical) {
    return { cx: RAIL + y, cy: RAIL + (PLAY_W - x) };
  }
  return { cx: RAIL + x, cy: RAIL + y };
}

export function canvasToCloth(cx: number, cy: number, vertical: boolean): { x: number; y: number } {
  if (vertical) {
    return { x: PLAY_W - (cy - RAIL), y: cx - RAIL };
  }
  return { x: cx - RAIL, y: cy - RAIL };
}

export function clothAngleToCanvas(angle: number, vertical: boolean): number {
  return vertical ? angle - Math.PI / 2 : angle;
}

export function canvasAngleToCloth(angle: number, vertical: boolean): number {
  return vertical ? angle + Math.PI / 2 : angle;
}

// ------------------------------- pooled FX ----------------------------------

interface ChalkPuff {
  life: number;
  maxLife: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
}

interface ClackSpark {
  life: number;
  maxLife: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

interface PocketRipple {
  life: number;
  maxLife: number;
  x: number;
  y: number;
  r: number;
}

export interface Fx {
  puffs: ChalkPuff[];
  sparks: ClackSpark[];
  ripples: PocketRipple[];
  nextPuff: number;
  nextSpark: number;
  nextRipple: number;
  seed: number;
}

export function createFx(): Fx {
  return {
    puffs: Array.from({ length: 24 }, () => ({ life: 0, maxLife: 0.4, x: 0, y: 0, vx: 0, vy: 0, r: 4 })),
    sparks: Array.from({ length: 48 }, () => ({ life: 0, maxLife: 0.22, x: 0, y: 0, vx: 0, vy: 0 })),
    ripples: Array.from({ length: 12 }, () => ({ life: 0, maxLife: 0.45, x: 0, y: 0, r: 22 })),
    nextPuff: 0,
    nextSpark: 0,
    nextRipple: 0,
    seed: 0x517cc1b7,
  };
}

export function clearFx(fx: Fx): void {
  for (let i = 0; i < fx.puffs.length; i++) fx.puffs[i].life = 0;
  for (let i = 0; i < fx.sparks.length; i++) fx.sparks[i].life = 0;
  for (let i = 0; i < fx.ripples.length; i++) fx.ripples[i].life = 0;
}

function fxRand(fx: Fx): number {
  fx.seed = (Math.imul(fx.seed, 1664525) + 1013904223) >>> 0;
  return fx.seed / 4294967296;
}

export function addChalkPuff(fx: Fx, x: number, y: number): void {
  for (let i = 0; i < 6; i++) {
    const p = fx.puffs[fx.nextPuff++ % fx.puffs.length];
    const a = (i / 6) * TAU + fxRand(fx) * 0.9;
    const spd = 16 + fxRand(fx) * 28;
    p.maxLife = 0.36 + fxRand(fx) * 0.14;
    p.life = p.maxLife;
    p.x = x + Math.cos(a) * 3;
    p.y = y + Math.sin(a) * 3;
    p.vx = Math.cos(a) * spd;
    p.vy = Math.sin(a) * spd;
    p.r = 4 + fxRand(fx) * 3;
  }
}

export function addClackSpark(fx: Fx, x: number, y: number): void {
  for (let i = 0; i < 6; i++) {
    const sp = fx.sparks[fx.nextSpark++ % fx.sparks.length];
    const a = (i / 6) * TAU + fxRand(fx) * 0.7;
    const spd = 48 + fxRand(fx) * 70;
    sp.maxLife = 0.18 + fxRand(fx) * 0.08;
    sp.life = sp.maxLife;
    sp.x = x;
    sp.y = y;
    sp.vx = Math.cos(a) * spd;
    sp.vy = Math.sin(a) * spd;
  }
}

export function addPocketRipple(fx: Fx, x: number, y: number): void {
  const rp = fx.ripples[fx.nextRipple++ % fx.ripples.length];
  rp.maxLife = 0.45;
  rp.life = rp.maxLife;
  rp.x = x;
  rp.y = y;
  rp.r = 22;
}

export function stepFx(fx: Fx, dt: number): void {
  const puffs = fx.puffs;
  for (let i = 0; i < puffs.length; i++) {
    const p = puffs[i];
    if (p.life <= 0) continue;
    p.life = Math.max(0, p.life - dt);
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.92;
    p.vy *= 0.92;
  }
  const sparks = fx.sparks;
  for (let i = 0; i < sparks.length; i++) {
    const sp = sparks[i];
    if (sp.life <= 0) continue;
    sp.life = Math.max(0, sp.life - dt);
    sp.x += sp.vx * dt;
    sp.y += sp.vy * dt;
    sp.vx *= 0.88;
    sp.vy *= 0.88;
  }
  const ripples = fx.ripples;
  for (let i = 0; i < ripples.length; i++) {
    const rp = ripples[i];
    if (rp.life <= 0) continue;
    rp.life = Math.max(0, rp.life - dt);
  }
}

// --------------------------- deterministic table ----------------------------

function wear(i: number): number {
  const v = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
}

let cachedTableCanvas: HTMLCanvasElement | null = null;
const TABLE_CACHE_SCALE = 2;

function drawDiamond(c: CanvasRenderingContext2D, x: number, y: number, horizontal: boolean): void {
  const rx = horizontal ? 5.2 : 3.2;
  const ry = horizontal ? 3.2 : 5.2;
  c.beginPath();
  c.moveTo(x, y - ry);
  c.lineTo(x + rx, y);
  c.lineTo(x, y + ry);
  c.lineTo(x - rx, y);
  c.closePath();
  c.fillStyle = BRASS;
  c.fill();
  c.lineWidth = 1.1;
  c.strokeStyle = INK;
  c.stroke();

  c.beginPath();
  c.moveTo(x, y - ry + 0.8);
  c.lineTo(x + rx * 0.45, y - ry * 0.15);
  c.lineTo(x, y);
  c.closePath();
  c.fillStyle = '#f6dc8a';
  c.fill();
}

function drawCushionStrip(
  c: CanvasRenderingContext2D,
  pts: readonly number[],
  bodyFill: string,
  hiFill: string,
  jawA: string,
  jawB: string,
): void {
  c.beginPath();
  c.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) {
    c.lineTo(pts[i], pts[i + 1]);
  }
  c.closePath();
  c.fillStyle = bodyFill;
  c.fill();

  // Angled bevel facets at each pocket jaw
  const ax = pts[2] - pts[0];
  const ay = pts[3] - pts[1];
  const al = Math.hypot(ax, ay) || 1;
  const nax = -ay / al;
  const nay = ax / al;
  const inset = 4.5;
  c.beginPath();
  c.moveTo(pts[0], pts[1]);
  c.lineTo(pts[2], pts[3]);
  c.lineTo(pts[2] + nax * inset, pts[3] + nay * inset);
  c.lineTo(pts[0] + nax * inset, pts[1] + nay * inset);
  c.closePath();
  c.fillStyle = jawA;
  c.fill();

  const bx = pts[6] - pts[4];
  const by = pts[7] - pts[5];
  const bl = Math.hypot(bx, by) || 1;
  const nbx = -by / bl;
  const nby = bx / bl;
  c.beginPath();
  c.moveTo(pts[4], pts[5]);
  c.lineTo(pts[6], pts[7]);
  c.lineTo(pts[6] + nbx * inset, pts[7] + nby * inset);
  c.lineTo(pts[4] + nbx * inset, pts[5] + nby * inset);
  c.closePath();
  c.fillStyle = jawB;
  c.fill();

  // Inner playing-edge highlight along cushion nose
  c.beginPath();
  c.moveTo(pts[2], pts[3]);
  c.lineTo(pts[4], pts[5]);
  c.lineWidth = 2;
  c.strokeStyle = hiFill;
  c.stroke();

  // Crisp outer & jaw ink edge
  c.beginPath();
  c.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) {
    c.lineTo(pts[i], pts[i + 1]);
  }
  c.closePath();
  c.lineWidth = 1.4;
  c.strokeStyle = '#123623';
  c.stroke();
}

function drawScrewHead(c: CanvasRenderingContext2D, x: number, y: number, angle: number): void {
  c.beginPath();
  c.arc(x, y, 2.3, 0, TAU);
  c.fillStyle = '#c4932c';
  c.fill();
  c.lineWidth = 1;
  c.strokeStyle = INK;
  c.stroke();

  const dx = Math.cos(angle) * 1.6;
  const dy = Math.sin(angle) * 1.6;
  c.beginPath();
  c.moveTo(x - dx, y - dy);
  c.lineTo(x + dx, y + dy);
  c.lineWidth = 0.95;
  c.strokeStyle = INK;
  c.stroke();
}

function drawBrassCornerPlate(
  c: CanvasRenderingContext2D,
  cornerX: number,
  cornerY: number,
  sx: 1 | -1,
  sy: 1 | -1,
): void {
  c.save();
  c.translate(cornerX, cornerY);
  c.scale(sx, sy);

  c.beginPath();
  c.moveTo(2, 64);
  c.lineTo(2, 19);
  c.quadraticCurveTo(2, 2, 19, 2);
  c.lineTo(64, 2);
  c.lineTo(64, 13);
  c.lineTo(26, 13);
  c.quadraticCurveTo(13, 13, 13, 26);
  c.lineTo(13, 64);
  c.closePath();
  c.fillStyle = BRASS;
  c.fill();

  // Warm upper bevel glint
  c.beginPath();
  c.moveTo(5, 58);
  c.lineTo(5, 19);
  c.quadraticCurveTo(5, 5, 19, 5);
  c.lineTo(58, 5);
  c.lineTo(58, 8.5);
  c.lineTo(20, 8.5);
  c.quadraticCurveTo(8.5, 8.5, 8.5, 20);
  c.lineTo(8.5, 58);
  c.closePath();
  c.fillStyle = BRASS_HI;
  c.fill();

  c.beginPath();
  c.moveTo(2, 64);
  c.lineTo(2, 19);
  c.quadraticCurveTo(2, 2, 19, 2);
  c.lineTo(64, 2);
  c.lineTo(64, 13);
  c.lineTo(26, 13);
  c.quadraticCurveTo(13, 13, 13, 26);
  c.lineTo(13, 64);
  c.closePath();
  c.lineWidth = 1.6;
  c.strokeStyle = INK;
  c.stroke();

  drawScrewHead(c, 55, 7.5, 0.5);
  drawScrewHead(c, 7.5, 55, -0.7);
  c.restore();
}

function drawStaticTable(c: CanvasRenderingContext2D): void {
  c.save();
  c.lineJoin = 'round';
  c.lineCap = 'round';

  // 1. Outer worn mahogany wooden frame
  c.fillStyle = MAHOGANY_DARK;
  c.beginPath();
  c.roundRect(0, 0, TABLE_W, TABLE_H, 20);
  c.fill();

  c.fillStyle = MAHOGANY;
  c.beginPath();
  c.roundRect(3, 3, TABLE_W - 6, TABLE_H - 6, 17);
  c.fill();

  // Beveled top wooden highlight plank
  c.fillStyle = MAHOGANY_HI;
  c.beginPath();
  c.roundRect(7, 7, TABLE_W - 14, TABLE_H - 14, 14);
  c.fill();

  c.fillStyle = MAHOGANY;
  c.beginPath();
  c.roundRect(12, 12, TABLE_W - 24, TABLE_H - 24, 10);
  c.fill();

  // Subtle deterministic wood grain lines & rail scuffs
  c.strokeStyle = 'rgba(36, 18, 9, 0.28)';
  c.lineWidth = 1.2;
  c.beginPath();
  for (let i = 0; i < 42; i++) {
    const gy = 8 + wear(i * 3 + 1) * 26;
    const gx = 36 + wear(i * 5 + 2) * (TABLE_W - 140);
    const gl = 32 + wear(i * 7 + 3) * 68;
    const bottom = i % 2 === 1;
    const y = bottom ? TABLE_H - gy : gy;
    c.moveTo(gx, y);
    c.lineTo(gx + gl, y + (wear(i) - 0.5) * 2);
  }
  for (let i = 0; i < 20; i++) {
    const gx = 8 + wear(i * 11 + 4) * 26;
    const gy = 38 + wear(i * 13 + 5) * (TABLE_H - 120);
    const gl = 28 + wear(i * 17 + 6) * 56;
    const right = i % 2 === 1;
    const x = right ? TABLE_W - gx : gx;
    c.moveTo(x, gy);
    c.lineTo(x + (wear(i + 9) - 0.5) * 2, gy + gl);
  }
  c.stroke();

  // Subtle pale scuff dings on the wood rail
  c.fillStyle = 'rgba(220, 175, 130, 0.16)';
  for (let i = 0; i < 18; i++) {
    const onLong = i < 12;
    const sx = onLong
      ? 60 + wear(i * 19 + 1) * (TABLE_W - 120)
      : (i % 2 === 0 ? 14 : TABLE_W - 24) + wear(i * 23) * 10;
    const sy = onLong
      ? (i % 2 === 0 ? 12 : TABLE_H - 22) + wear(i * 29) * 10
      : 60 + wear(i * 31) * (TABLE_H - 120);
    c.fillRect(sx, sy, 4 + wear(i * 3) * 5, 1.8);
  }

  // Brass corner miter trim accents
  c.strokeStyle = 'rgba(36, 18, 9, 0.45)';
  c.lineWidth = 1.6;
  c.beginPath();
  c.moveTo(14, 4); c.lineTo(40, 32);
  c.moveTo(TABLE_W - 14, 4); c.lineTo(TABLE_W - 40, 32);
  c.moveTo(14, TABLE_H - 4); c.lineTo(40, TABLE_H - 32);
  c.moveTo(TABLE_W - 14, TABLE_H - 4); c.lineTo(TABLE_W - 40, TABLE_H - 32);
  c.stroke();

  // Warm overhead pool-lamp reflection along the top & bottom mahogany rail bevels
  c.fillStyle = 'rgba(255, 226, 158, 0.11)';
  c.beginPath();
  c.ellipse(TABLE_W * 0.5, 16, 260, 10, 0, 0, TAU);
  c.fill();
  c.fillStyle = 'rgba(255, 232, 175, 0.08)';
  c.beginPath();
  c.ellipse(TABLE_W * 0.5, 14, 150, 6, 0, 0, TAU);
  c.fill();
  c.fillStyle = 'rgba(255, 224, 156, 0.06)';
  c.beginPath();
  c.ellipse(TABLE_W * 0.5, TABLE_H - 16, 220, 9, 0, 0, TAU);
  c.fill();

  // 4 ink-outlined brass corner plates with slotted screw heads
  drawBrassCornerPlate(c, 0, 0, 1, 1);
  drawBrassCornerPlate(c, TABLE_W, 0, -1, 1);
  drawBrassCornerPlate(c, 0, TABLE_H, 1, -1);
  drawBrassCornerPlate(c, TABLE_W, TABLE_H, -1, -1);

  // Small brass club nameplate on the top mahogany rail
  c.save();
  c.translate(RAIL + PLAY_W * 0.3125, 14);
  c.fillStyle = 'rgba(20, 9, 4, 0.35)';
  c.beginPath();
  c.roundRect(-27, -6, 56, 14, 3);
  c.fill();
  c.fillStyle = BRASS;
  c.beginPath();
  c.roundRect(-28, -7, 56, 14, 3);
  c.fill();
  c.fillStyle = BRASS_HI;
  c.fillRect(-25, -5, 50, 3);
  c.lineWidth = 1.4;
  c.strokeStyle = INK;
  c.beginPath();
  c.roundRect(-28, -7, 56, 14, 3);
  c.stroke();
  c.fillStyle = INK;
  c.beginPath();
  c.arc(-23, 0, 1.3, 0, TAU);
  c.arc(23, 0, 1.3, 0, TAU);
  c.fill();
  c.fillRect(-15, -1.2, 30, 2.4);
  c.restore();

  // Outer crisp frame ink outline
  c.strokeStyle = INK;
  c.lineWidth = 2.5;
  c.beginPath();
  c.roundRect(1.25, 1.25, TABLE_W - 2.5, TABLE_H - 2.5, 19);
  c.stroke();

  // 2. Translate into cloth origin (RAIL, RAIL)
  c.save();
  c.translate(RAIL, RAIL);

  // Cloth bed base (includes rail cushion recess under the rail lip)
  const BED_PAD = 15;
  c.fillStyle = CLOTH_BASE;
  c.fillRect(-BED_PAD, -BED_PAD, PLAY_W + BED_PAD * 2, PLAY_H + BED_PAD * 2);

  // Subtle deterministic cloth mottling & baize nap wear
  for (let i = 0; i < 65; i++) {
    const mx = wear(i * 7 + 10) * PLAY_W;
    const my = wear(i * 11 + 20) * PLAY_H;
    const mr = 14 + wear(i * 13 + 30) * 34;
    c.beginPath();
    c.ellipse(mx, my, mr, mr * 0.68, wear(i) * Math.PI, 0, TAU);
    c.fillStyle = i % 2 === 0 ? 'rgba(26, 74, 48, 0.28)' : 'rgba(42, 108, 72, 0.2)';
    c.fill();
  }

  // Faint worn break lane between head string and foot spot
  c.beginPath();
  c.ellipse((HEAD_STRING_X + FOOT_SPOT_X) * 0.5, FOOT_SPOT_Y, 210, 26, 0, 0, TAU);
  c.fillStyle = 'rgba(232, 236, 218, 0.055)';
  c.fill();

  // Faint worn pale break-line (HEAD_STRING_X = 220) & baulk D arc behind it
  c.strokeStyle = 'rgba(232, 236, 218, 0.22)';
  c.lineWidth = 1.6;
  c.beginPath();
  c.moveTo(HEAD_STRING_X, 4);
  c.lineTo(HEAD_STRING_X, PLAY_H - 4);
  c.stroke();

  c.strokeStyle = 'rgba(232, 236, 218, 0.19)';
  c.lineWidth = 1.5;
  c.beginPath();
  c.arc(HEAD_STRING_X, FOOT_SPOT_Y, 68, Math.PI * 0.5, Math.PI * 1.5);
  c.stroke();

  // Subtle worn chalk rack-triangle outline around FOOT_SPOT_X
  const rackSpacing = BALL_R * 2 + 0.45;
  const rackRowDx = rackSpacing * Math.sqrt(3) * 0.5;
  const apexX = FOOT_SPOT_X - BALL_R - 4;
  const baseX = FOOT_SPOT_X + 4 * rackRowDx + BALL_R + 4;
  const halfBaseY = 2 * rackSpacing + BALL_R + 5;
  c.strokeStyle = 'rgba(232, 236, 218, 0.16)';
  c.lineWidth = 1.4;
  c.beginPath();
  c.moveTo(apexX, FOOT_SPOT_Y);
  c.lineTo(baseX, FOOT_SPOT_Y - halfBaseY);
  c.lineTo(baseX, FOOT_SPOT_Y + halfBaseY);
  c.closePath();
  c.stroke();

  // Small baulk spot dot & crisp foot-spot sticker ring
  c.fillStyle = 'rgba(232, 236, 218, 0.34)';
  c.beginPath();
  c.arc(HEAD_STRING_X, FOOT_SPOT_Y, 3.2, 0, TAU);
  c.fill();

  c.beginPath();
  c.arc(FOOT_SPOT_X, FOOT_SPOT_Y, 4.6, 0, TAU);
  c.fillStyle = '#18241d';
  c.fill();
  c.lineWidth = 1.1;
  c.strokeStyle = 'rgba(244, 239, 224, 0.72)';
  c.stroke();
  c.beginPath();
  c.arc(FOOT_SPOT_X, FOOT_SPOT_Y, 1.7, 0, TAU);
  c.fillStyle = 'rgba(244, 239, 224, 0.8)';
  c.fill();

  // Faint powdery blue-white chalk marks near break line, foot spot, and bridge rails
  for (let i = 0; i < 20; i++) {
    const bridgeSpot = i >= 16;
    const nearFoot = i >= 8 && i < 16;
    const cx = bridgeSpot
      ? 230 + (i - 16) * 88
      : (nearFoot ? FOOT_SPOT_X : HEAD_STRING_X) + (wear(i * 17 + 5) - 0.5) * 90;
    const cy = bridgeSpot
      ? (i % 2 === 0 ? 34 : PLAY_H - 34) + (wear(i * 19) - 0.5) * 14
      : FOOT_SPOT_Y + (wear(i * 23 + 9) - 0.5) * (nearFoot ? 130 : 210);
    const rx = 4 + wear(i * 31) * 9;
    const ry = 2.5 + wear(i * 37) * 5;
    c.beginPath();
    c.ellipse(cx, cy, rx, ry, wear(i * 41) * Math.PI, 0, TAU);
    c.fillStyle = 'rgba(176, 218, 244, 0.085)';
    c.fill();
  }
  for (let i = 0; i < 24; i++) {
    const nearFoot = i >= 12;
    const sx = (nearFoot ? FOOT_SPOT_X : HEAD_STRING_X) + (wear(i * 43) - 0.5) * 140;
    const sy = FOOT_SPOT_Y + (wear(i * 47) - 0.5) * 260;
    c.fillStyle = 'rgba(215, 238, 250, 0.14)';
    c.fillRect(sx, sy, 2, 1.5);
  }

  // Single mitered perimeter rail shadow ring (zero overlapping corners) + shaded corner vignette
  c.fillStyle = 'rgba(6, 18, 10, 0.32)';
  c.beginPath();
  c.rect(-BED_PAD, -BED_PAD, PLAY_W + BED_PAD * 2, PLAY_H + BED_PAD * 2);
  c.rect(10, 10, PLAY_W - 20, PLAY_H - 20);
  c.fill('evenodd');

  c.fillStyle = 'rgba(6, 18, 10, 0.13)';
  c.beginPath();
  c.rect(10, 10, PLAY_W - 20, PLAY_H - 20);
  c.rect(22, 22, PLAY_W - 44, PLAY_H - 44);
  c.fill('evenodd');

  c.fillStyle = 'rgba(6, 18, 10, 0.14)';
  for (const [kx, ky] of [[0, 0], [PLAY_W, 0], [0, PLAY_H], [PLAY_W, PLAY_H]] as const) {
    c.beginPath();
    c.ellipse(kx, ky, 150, 95, 0, 0, TAU);
    c.fill();
  }

  // Warm light from the lamp over the table, fading out with no edge
  const cx = PLAY_W * 0.5;
  const cy = PLAY_H * 0.5;
  c.save();
  c.translate(cx, cy);
  c.scale(1, 0.55);
  const lamp = c.createRadialGradient(0, 0, 0, 0, 0, 420);
  lamp.addColorStop(0, 'rgba(255, 238, 170, 0.22)');
  lamp.addColorStop(0.55, 'rgba(250, 230, 155, 0.12)');
  lamp.addColorStop(1, 'rgba(248, 228, 152, 0)');
  c.fillStyle = lamp;
  c.fillRect(-PLAY_W * 0.5, -PLAY_H / 1.1, PLAY_W, (PLAY_H * 2) / 1.1);
  c.restore();

  // Directional cushion shading & beveled pocket jaws framing the 6 pocket openings
  const halfW = PLAY_W * 0.5;
  // Top-left cushion (shaded)
  drawCushionStrip(
    c,
    [
      CORNER_OPEN - 13, -BED_PAD,
      CORNER_OPEN, 0,
      halfW - SIDE_OPEN, 0,
      halfW - SIDE_OPEN + 7, -BED_PAD,
    ],
    CUSHION_SHADED,
    CUSHION_SHADED_HI,
    '#296a47',
    '#102d1d',
  );
  // Top-right cushion (shaded)
  drawCushionStrip(
    c,
    [
      halfW + SIDE_OPEN - 7, -BED_PAD,
      halfW + SIDE_OPEN, 0,
      PLAY_W - CORNER_OPEN, 0,
      PLAY_W - CORNER_OPEN + 13, -BED_PAD,
    ],
    CUSHION_SHADED,
    CUSHION_SHADED_HI,
    '#296a47',
    '#102d1d',
  );
  // Bottom-left cushion (lit)
  drawCushionStrip(
    c,
    [
      CORNER_OPEN - 13, PLAY_H + BED_PAD,
      CORNER_OPEN, PLAY_H,
      halfW - SIDE_OPEN, PLAY_H,
      halfW - SIDE_OPEN + 7, PLAY_H + BED_PAD,
    ],
    CUSHION_LIT,
    CUSHION_LIT_HI,
    '#123421',
    '#34895c',
  );
  // Bottom-right cushion (lit)
  drawCushionStrip(
    c,
    [
      halfW + SIDE_OPEN - 7, PLAY_H + BED_PAD,
      halfW + SIDE_OPEN, PLAY_H,
      PLAY_W - CORNER_OPEN, PLAY_H,
      PLAY_W - CORNER_OPEN + 13, PLAY_H + BED_PAD,
    ],
    CUSHION_LIT,
    CUSHION_LIT_HI,
    '#123421',
    '#34895c',
  );
  // Left cushion (shaded)
  drawCushionStrip(
    c,
    [
      -BED_PAD, CORNER_OPEN - 13,
      0, CORNER_OPEN,
      0, PLAY_H - CORNER_OPEN,
      -BED_PAD, PLAY_H - CORNER_OPEN + 13,
    ],
    CUSHION_SHADED,
    CUSHION_SHADED_HI,
    '#102d1d',
    '#296a47',
  );
  // Right cushion (lit)
  drawCushionStrip(
    c,
    [
      PLAY_W + BED_PAD, CORNER_OPEN - 13,
      PLAY_W, CORNER_OPEN,
      PLAY_W, PLAY_H - CORNER_OPEN,
      PLAY_W + BED_PAD, PLAY_H - CORNER_OPEN + 13,
    ],
    CUSHION_LIT,
    CUSHION_LIT_HI,
    '#34895c',
    '#123421',
  );

  // Crisp inner rail lip edge (mahogany inner molding)
  c.strokeStyle = INK;
  c.lineWidth = 2;
  c.strokeRect(-BED_PAD, -BED_PAD, PLAY_W + BED_PAD * 2, PLAY_H + BED_PAD * 2);

  // Stitched leather pocket collars & deep dark holes
  for (let i = 0; i < POCKETS.length; i++) {
    const p = POCKETS[i];
    const holeR = p.corner ? CORNER_POCKET_R : SIDE_POCKET_R;
    const collarR = holeR + 9;

    // Outer leather collar backing
    c.beginPath();
    c.arc(p.x, p.y, collarR, 0, TAU);
    c.fillStyle = '#331c12';
    c.fill();
    c.lineWidth = 2.2;
    c.strokeStyle = INK;
    c.stroke();

    // Inner stitched leather ring
    c.save();
    c.beginPath();
    c.arc(p.x, p.y, collarR - 4, 0, TAU);
    c.setLineDash([4, 4]);
    c.lineWidth = 1.3;
    c.strokeStyle = '#9a7150';
    c.stroke();
    c.restore();

    // Deep dark pocket hole
    c.beginPath();
    c.arc(p.x, p.y, holeR, 0, TAU);
    c.fillStyle = '#0d0907';
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = '#1d120c';
    c.stroke();

    // Subtle pocket rim depth crescent
    c.beginPath();
    c.arc(p.x, p.y, holeR - 2.5, 0.25, Math.PI - 0.25);
    c.lineWidth = 2.2;
    c.strokeStyle = 'rgba(255, 220, 180, 0.08)';
    c.stroke();
  }

  // 18 inlaid brass diamond rail sights (6 top, 6 bottom, 3 left, 3 right)
  const longMarks = [1 / 8, 2 / 8, 3 / 8, 5 / 8, 6 / 8, 7 / 8];
  for (let i = 0; i < longMarks.length; i++) {
    const dx = PLAY_W * longMarks[i];
    drawDiamond(c, dx, -28, true);
    drawDiamond(c, dx, PLAY_H + 28, true);
  }
  const shortMarks = [0.25, 0.5, 0.75];
  for (let i = 0; i < shortMarks.length; i++) {
    const dy = PLAY_H * shortMarks[i];
    drawDiamond(c, -28, dy, false);
    drawDiamond(c, PLAY_W + 28, dy, false);
  }

  // Small blue chalk cube resting on the top-right wooden rail with powdery chalk halo
  c.save();
  c.translate(715, -28);
  c.beginPath();
  c.ellipse(0, 1, 17, 13, -0.15, 0, TAU);
  c.fillStyle = 'rgba(78, 150, 212, 0.22)';
  c.fill();
  c.beginPath();
  c.ellipse(0, 1, 12, 9, -0.15, 0, TAU);
  c.fillStyle = 'rgba(130, 194, 242, 0.22)';
  c.fill();
  c.fillStyle = 'rgba(165, 216, 250, 0.42)';
  c.fillRect(-13, -5, 2, 1.8);
  c.fillRect(11, 5, 2.2, 1.6);
  c.fillRect(-8, 10, 1.8, 1.6);
  c.fillRect(9, -10, 1.8, 1.8);
  c.rotate(-0.18);
  // Shadow
  c.fillStyle = 'rgba(20, 9, 4, 0.45)';
  c.fillRect(-7, -6, 17, 17);
  // Blue paper wrap & chalk cube
  c.fillStyle = '#245d91';
  c.strokeStyle = INK;
  c.lineWidth = 1.6;
  c.beginPath();
  c.rect(-8, -8, 16, 16);
  c.fill();
  c.stroke();
  // Top chalk face & circular cue scoop
  c.fillStyle = '#4e96d4';
  c.fillRect(-6, -6, 12, 12);
  c.beginPath();
  c.arc(0, 0, 4.2, 0, TAU);
  c.fillStyle = '#2e6da6';
  c.fill();
  c.restore();

  c.restore(); // cloth origin
  c.restore(); // outer save
}

function getTableCache(): HTMLCanvasElement | null {
  if (cachedTableCanvas) return cachedTableCanvas;
  if (typeof document === 'undefined') return null;
  const off = document.createElement('canvas');
  off.width = TABLE_W * TABLE_CACHE_SCALE;
  off.height = TABLE_H * TABLE_CACHE_SCALE;
  const octx = off.getContext('2d');
  if (!octx) return null;
  octx.setTransform(TABLE_CACHE_SCALE, 0, 0, TABLE_CACHE_SCALE, 0, 0);
  drawStaticTable(octx);
  cachedTableCanvas = off;
  return cachedTableCanvas;
}

// ------------------------------- balls & cue --------------------------------

function drawBall(c: CanvasRenderingContext2D, b: Ball, vertical: boolean): void {
  const dropScale = b.pocketed ? Math.max(0, 1 - b.pocketAnim) : 1;
  if (dropScale <= 0.02) return;

  const r = BALL_R * dropScale;
  const alpha = b.pocketed ? Math.max(0, 1 - b.pocketAnim * 0.85) : 1;

  c.save();
  if (alpha < 1) c.globalAlpha = alpha;

  // Contact shadow offset slightly away from table center (overhead lamp)
  if (!b.pocketed) {
    const offX = Math.max(-3.6, Math.min(3.6, (b.x - PLAY_W * 0.5) * 0.011)) + (vertical ? -1.8 : 1.4);
    const offY = Math.max(-3.6, Math.min(3.6, (b.y - PLAY_H * 0.5) * 0.011)) + (vertical ? 1.4 : 1.8);
    c.beginPath();
    c.arc(b.x + offX, b.y + offY, r * 1.03, 0, TAU);
    c.fillStyle = 'rgba(8, 22, 13, 0.42)';
    c.fill();
  }

  c.translate(b.x, b.y);

  const isCue = b.id === 0;
  const isStripe = b.id >= 9 && b.id <= 15;
  const baseFill = isCue || isStripe ? IVORY : (BALL_COLORS[b.id] ?? IVORY);

  // Base enamel sphere
  c.beginPath();
  c.arc(0, 0, r, 0, TAU);
  c.fillStyle = baseFill;
  c.fill();

  // Stripe band for 9-15 rotated subtly by (nx, ny, nz)
  if (isStripe) {
    c.save();
    c.beginPath();
    c.arc(0, 0, r - 0.3, 0, TAU);
    c.clip();
    const tilt = Math.hypot(b.nx, b.ny);
    const bandAngle = tilt > 0.02 ? Math.atan2(b.ny, b.nx) + Math.PI / 2 : 0;
    const shift = b.nx * Math.cos(bandAngle + Math.PI / 2) + b.ny * Math.sin(bandAngle + Math.PI / 2);
    c.rotate(bandAngle);
    c.fillStyle = BALL_COLORS[b.id] ?? '#c7322e';
    c.fillRect(-r * 1.3, shift * r * 0.52 - r * 0.58, r * 2.6, r * 1.16);
    c.restore();
  }

  // Subtle rim shading crescent + green baize bounce-light crescent along lower edge
  c.save();
  c.beginPath();
  c.arc(0, 0, r, 0, TAU);
  c.clip();
  c.beginPath();
  c.arc(vertical ? r * 0.25 : -r * 0.25, vertical ? -r * 0.25 : -r * 0.25, r * 1.05, 0, TAU, true);
  c.arc(0, 0, r * 1.35, 0, TAU, false);
  c.fillStyle = 'rgba(12, 16, 18, 0.24)';
  c.fill();

  const bx = vertical ? r * 0.24 : -r * 0.14;
  const by = vertical ? r * 0.14 : -r * 0.24;
  c.beginPath();
  c.arc(bx, by, r * 0.94, 0, TAU, true);
  c.arc(0, 0, r * 1.25, 0, TAU, false);
  c.fillStyle = 'rgba(54, 146, 92, 0.3)';
  c.fill();
  c.restore();

  // Number medallion or crimson cue training dot
  if (isCue) {
    if (b.nz > -0.15) {
      const dx = b.nx * r * 0.62;
      const dy = b.ny * r * 0.62;
      const dotR = Math.max(1.4, r * 0.19 * (0.65 + 0.35 * Math.max(0, b.nz)));
      c.beginPath();
      c.arc(dx, dy, dotR, 0, TAU);
      c.fillStyle = 'rgba(199, 50, 46, 0.85)';
      c.fill();
    }
  } else if (b.nz > -0.15) {
    const mx = b.nx * r * 0.48;
    const my = b.ny * r * 0.48;
    const medR = r * 0.48 * (0.8 + 0.2 * Math.max(0, b.nz));

    c.beginPath();
    c.arc(mx, my, medR, 0, TAU);
    c.fillStyle = '#faf3df';
    c.fill();
    c.lineWidth = 1.05;
    c.strokeStyle = INK;
    c.stroke();

    c.save();
    c.translate(mx, my);
    if (vertical) c.rotate(Math.PI / 2);
    c.fillStyle = '#191817';
    c.font = `700 ${Math.max(8, Math.round(r * 0.74))}px ${BALL_FONT}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(String(b.id), 0, 0.5);
    c.restore();
  }

  // Warm overhead lamp highlight dot (screen top-left)
  const specX = vertical ? r * 0.34 : -r * 0.32;
  const specY = vertical ? -r * 0.32 : -r * 0.34;
  c.beginPath();
  c.arc(specX, specY, Math.max(1.6, r * 0.22), 0, TAU);
  c.fillStyle = 'rgba(255, 250, 224, 0.84)';
  c.fill();

  // Crisp outer enamel edge
  c.beginPath();
  c.arc(0, 0, r, 0, TAU);
  c.lineWidth = 1.25;
  c.strokeStyle = '#151917';
  c.stroke();

  c.restore();
}

function drawAimPreview(c: CanvasRenderingContext2D, state: PoolState, preview: AimPreview): void {
  if (!preview.valid) return;
  const cue = state.balls[0];
  if (cue.pocketed) return;

  const lineColor = preview.legalFirstHit ? 'rgba(247, 240, 220, 0.86)' : 'rgba(232, 98, 84, 0.9)';

  // On a small table the lines are drawn thicker, so they stay readable
  const t = c.getTransform();
  const u = Math.max(1, (window.devicePixelRatio || 1) / Math.max(0.01, Math.hypot(t.a, t.b)));

  // Dotted aim line from cue center to contact center
  c.save();
  c.beginPath();
  c.setLineDash([5 * u, 6 * u]);
  c.moveTo(cue.x, cue.y);
  c.lineTo(preview.contactX, preview.contactY);
  c.lineWidth = 1.6 * u;
  c.strokeStyle = lineColor;
  c.stroke();
  c.restore();

  // Ghost cue circle at contact point
  c.beginPath();
  c.arc(preview.contactX, preview.contactY, BALL_R, 0, TAU);
  c.lineWidth = 1.6 * u;
  c.strokeStyle = lineColor;
  c.stroke();

  // Single straight initial object-ball direction stub (NO second-bounce lines)
  if (preview.hitBallId !== null) {
    const target = state.balls[preview.hitBallId];
    if (target && !target.pocketed) {
      const ex = target.x + preview.objDirX * AIM_OBJECT_STUB;
      const ey = target.y + preview.objDirY * AIM_OBJECT_STUB;
      c.beginPath();
      c.moveTo(target.x, target.y);
      c.lineTo(ex, ey);
      c.lineWidth = 2 * u;
      c.strokeStyle = lineColor;
      c.stroke();

      c.beginPath();
      c.arc(ex, ey, 2.6 * u, 0, TAU);
      c.fillStyle = lineColor;
      c.fill();
    }
  }
}

function drawHandPreview(
  c: CanvasRenderingContext2D,
  handPos: { x: number; y: number; valid: boolean },
): void {
  c.save();
  c.globalAlpha = 0.72;
  c.beginPath();
  c.arc(handPos.x, handPos.y, BALL_R, 0, TAU);
  c.fillStyle = IVORY;
  c.fill();
  c.globalAlpha = 1;

  c.setLineDash([4, 3]);
  c.beginPath();
  c.arc(handPos.x, handPos.y, BALL_R + 4, 0, TAU);
  c.lineWidth = 2;
  c.strokeStyle = handPos.valid ? '#f7f0dc' : '#e2554c';
  c.stroke();
  c.restore();
}

function drawPoolCue(
  c: CanvasRenderingContext2D,
  cue: Ball,
  aimAngle: number,
  pullPower: number,
): void {
  if (cue.pocketed) return;
  const pullBack = 12 + pullPower * 74;

  c.save();
  c.translate(cue.x, cue.y);
  c.rotate(aimAngle);

  // Graduated tick notches alongside pull-back path when charging
  if (pullPower > 0.02) {
    c.save();
    for (let i = 1; i <= 5; i++) {
      const tx = -(14 + (i / 5) * 74);
      const activeTick = pullPower >= i / 5 - 0.04;
      c.strokeStyle = activeTick ? 'rgba(246, 209, 102, 0.9)' : 'rgba(247, 240, 220, 0.35)';
      c.lineWidth = activeTick ? 2.2 : 1.4;
      c.beginPath();
      c.moveTo(tx, -12);
      c.lineTo(tx, -7);
      c.moveTo(tx, 7);
      c.lineTo(tx, 12);
      c.stroke();
    }
    c.restore();
  }

  // Cue shadow underneath on cloth/rails
  c.save();
  c.translate(-pullBack + 3, 5);
  c.beginPath();
  c.moveTo(0, -2.2);
  c.lineTo(-320, -5.6);
  c.lineTo(-320, 5.6);
  c.lineTo(0, 2.2);
  c.closePath();
  c.fillStyle = 'rgba(8, 16, 10, 0.34)';
  c.fill();
  c.restore();

  c.translate(-pullBack, 0);

  // Warm subtle glow along shaft when pulling back
  if (pullPower > 0.04) {
    c.strokeStyle = `rgba(245, 206, 102, ${(0.14 + pullPower * 0.28).toFixed(3)})`;
    c.lineWidth = 10;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(-4, 0);
    c.lineTo(-170, 0);
    c.stroke();
  }

  // Blue chalked leather tip
  c.beginPath();
  c.rect(-4, -2.1, 4, 4.2);
  c.fillStyle = CHALK_BLUE;
  c.fill();

  // Ivory ferrule
  c.beginPath();
  c.rect(-14, -2.25, 10, 4.5);
  c.fillStyle = '#f2ead4';
  c.fill();

  // Tapered maple shaft
  c.beginPath();
  c.moveTo(-14, -2.25);
  c.lineTo(-190, -3.9);
  c.lineTo(-190, 3.9);
  c.lineTo(-14, 2.25);
  c.closePath();
  c.fillStyle = '#e4c388';
  c.fill();

  // Top shaft highlight
  c.beginPath();
  c.moveTo(-14, -1.2);
  c.lineTo(-190, -2.4);
  c.lineTo(-190, -1.0);
  c.lineTo(-14, -0.4);
  c.closePath();
  c.fillStyle = '#f2d9a8';
  c.fill();

  // Brass joint collar ring
  c.beginPath();
  c.rect(-196, -4.1, 6, 8.2);
  c.fillStyle = BRASS;
  c.fill();

  // 4-point walnut splice prongs extending from joint into maple shaft
  c.fillStyle = '#4d2817';
  c.beginPath();
  c.moveTo(-190, -3.9);
  c.lineTo(-142, -2.75);
  c.lineTo(-190, -1.9);
  c.closePath();
  c.moveTo(-190, -1.9);
  c.lineTo(-152, -0.95);
  c.lineTo(-190, 0);
  c.closePath();
  c.moveTo(-190, 0);
  c.lineTo(-152, 0.95);
  c.lineTo(-190, 1.9);
  c.closePath();
  c.moveTo(-190, 1.9);
  c.lineTo(-142, 2.75);
  c.lineTo(-190, 3.9);
  c.closePath();
  c.fill();
  c.lineWidth = 0.8;
  c.strokeStyle = INK;
  c.stroke();

  // Dark walnut butt
  c.beginPath();
  c.moveTo(-196, -4.1);
  c.lineTo(-322, -5.6);
  c.lineTo(-322, 5.6);
  c.lineTo(-196, 4.1);
  c.closePath();
  c.fillStyle = '#4d2817';
  c.fill();

  // Dark linen grip wrap band on lower butt
  c.beginPath();
  c.moveTo(-222, -4.4);
  c.lineTo(-298, -5.3);
  c.lineTo(-298, 5.3);
  c.lineTo(-222, 4.4);
  c.closePath();
  c.fillStyle = '#241914';
  c.fill();
  c.strokeStyle = 'rgba(244, 235, 211, 0.18)';
  c.lineWidth = 0.9;
  c.beginPath();
  for (let gx = -226; gx >= -294; gx -= 4.5) {
    c.moveTo(gx, -4.2);
    c.lineTo(gx - 2, 4.2);
  }
  c.stroke();

  // Walnut sheen strip (outside grip)
  c.beginPath();
  c.moveTo(-196, -2.5);
  c.lineTo(-222, -2.8);
  c.lineTo(-222, -1.2);
  c.lineTo(-196, -1.1);
  c.closePath();
  c.fillStyle = '#6c3a23';
  c.fill();

  // Rubber bumper
  c.beginPath();
  c.rect(-326, -5.5, 4, 11);
  c.fillStyle = '#1b1715';
  c.fill();

  // Crisp ink rings at tip, ferrule, joint, and grip collars
  c.strokeStyle = INK;
  c.lineWidth = 1.2;
  c.beginPath();
  c.moveTo(-4, -2.1); c.lineTo(-4, 2.1);
  c.moveTo(-14, -2.25); c.lineTo(-14, 2.25);
  c.moveTo(-190, -3.9); c.lineTo(-190, 3.9);
  c.moveTo(-196, -4.1); c.lineTo(-196, 4.1);
  c.moveTo(-222, -4.4); c.lineTo(-222, 4.4);
  c.moveTo(-298, -5.3); c.lineTo(-298, 5.3);
  c.stroke();

  // Crisp ink outline around cue body
  c.beginPath();
  c.moveTo(0, -2.1);
  c.lineTo(-190, -3.9);
  c.lineTo(-326, -5.5);
  c.lineTo(-326, 5.5);
  c.lineTo(-190, 3.9);
  c.lineTo(0, 2.1);
  c.closePath();
  c.lineWidth = 1.3;
  c.strokeStyle = INK;
  c.stroke();

  c.restore();
}

function drawFxLayer(c: CanvasRenderingContext2D, fx: Fx): void {
  const ripples = fx.ripples;
  for (let i = 0; i < ripples.length; i++) {
    const rp = ripples[i];
    if (rp.life <= 0) continue;
    const k = 1 - rp.life / rp.maxLife;
    c.beginPath();
    c.arc(rp.x, rp.y, rp.r + k * 14, 0, TAU);
    c.lineWidth = 2.4 * (1 - k);
    c.strokeStyle = `rgba(18, 12, 9, ${(0.72 * (1 - k)).toFixed(3)})`;
    c.stroke();
  }

  const puffs = fx.puffs;
  for (let i = 0; i < puffs.length; i++) {
    const p = puffs[i];
    if (p.life <= 0) continue;
    const k = 1 - p.life / p.maxLife;
    c.beginPath();
    c.arc(p.x, p.y, p.r + k * 10, 0, TAU);
    c.fillStyle = `rgba(218, 240, 252, ${(0.52 * (1 - k)).toFixed(3)})`;
    c.fill();
  }

  const sparks = fx.sparks;
  for (let i = 0; i < sparks.length; i++) {
    const sp = sparks[i];
    if (sp.life <= 0) continue;
    const k = sp.life / sp.maxLife;
    c.beginPath();
    c.moveTo(sp.x, sp.y);
    c.lineTo(sp.x - sp.vx * 0.035, sp.y - sp.vy * 0.035);
    c.lineWidth = 2 * k;
    c.strokeStyle = `rgba(255, 248, 214, ${(0.88 * k).toFixed(3)})`;
    c.stroke();
  }
}

// ------------------------------- drawScene ----------------------------------

export interface DrawSceneOpts {
  vertical: boolean;
  preview: AimPreview;
  pullPower: number;
  showCue: boolean;
  handPos: { x: number; y: number; valid: boolean } | null;
  reducedMotion: boolean;
}

export function drawScene(
  ctx: CanvasRenderingContext2D,
  state: PoolState,
  fx: Fx,
  opts: DrawSceneOpts,
): void {
  const { vertical, preview, pullPower, showCue, handPos, reducedMotion } = opts;
  const logW = vertical ? TABLE_H : TABLE_W;
  const logH = vertical ? TABLE_W : TABLE_H;

  ctx.save();
  ctx.clearRect(0, 0, logW, logH);

  if (vertical) {
    ctx.translate(0, TABLE_W);
    ctx.rotate(-Math.PI / 2);
  }

  // Static painted table (cached offscreen for 60fps & zero per-frame allocations)
  const cache = getTableCache();
  if (cache) {
    ctx.drawImage(cache, 0, 0, TABLE_W, TABLE_H);
  } else {
    drawStaticTable(ctx);
  }

  // Cloth origin
  ctx.save();
  ctx.translate(RAIL, RAIL);

  // Aim preview underneath balls (except ghost ball draws cleanly over cloth)
  if (showCue) {
    drawAimPreview(ctx, state, preview);
  }

  // Dropping balls clipped inside pocket wells so they fall visibly beneath leather collars
  const balls = state.balls;
  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    if (!b.pocketed) continue;
    const p = b.pocketId >= 0 ? POCKETS[b.pocketId] : undefined;
    if (p) {
      const holeR = p.corner ? CORNER_POCKET_R : SIDE_POCKET_R;
      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x, p.y, holeR, 0, TAU);
      ctx.clip();
      drawBall(ctx, b, vertical);
      ctx.restore();

      ctx.beginPath();
      ctx.arc(p.x, p.y, holeR, 0, TAU);
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#1d120c';
      ctx.stroke();
    } else {
      drawBall(ctx, b, vertical);
    }
  }
  for (let i = 1; i < balls.length; i++) {
    const b = balls[i];
    if (!b.pocketed) drawBall(ctx, b, vertical);
  }

  // Ball-in-hand placement preview or live cue ball
  if (handPos !== null) {
    drawHandPreview(ctx, handPos);
  } else if (!balls[0].pocketed) {
    drawBall(ctx, balls[0], vertical);
  }

  // Pooled FX layer (unless reducedMotion suppresses particles — ripples still stay subtle)
  if (!reducedMotion) {
    drawFxLayer(ctx, fx);
  }

  // Wooden pool cue over the table
  if (showCue && handPos === null) {
    drawPoolCue(ctx, balls[0], state.aimAngle, pullPower);
  }

  ctx.restore();
  ctx.restore();
}
