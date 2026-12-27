// Tin Birds — the painted stall. Flat enamel, one ink outline, a little worn paint; every shape is code.
import {
  BIRD_SPECS, ICON_BIRD_X, ICON_BIRD_Y, PARALLAX_FAR, PARALLAX_MID, POPUP_SPOTS, SCARECROW_HAT_Y, SCARECROW_X,
  SIGN_X, SIGN_Y, VANE_X, VANE_Y, VIEW_H, WINDMILL_X, WINDMILL_Y, WINDMILL_BLADE_R,
  popupVisibility, windmillBladePos, type Bird, type TinBirdsState,
} from './engine';

export const INK = '#2a1d16';
const CREAM = '#f4e6c0';
const CARMINE = '#ae3236';
const MUSTARD = '#e0a12b';
const TEAL = '#2b6a72';
const LEAF = '#4f8446';
const WOOD = '#97633a';
const WOOD_DARK = '#6f4526';
export const PAINT_FONT = '"Cooper Black","Rockwell Extra Bold",Rockwell,"American Typewriter",Georgia,serif';

const TAU = Math.PI * 2;

// ------------------------------- effects pools ------------------------------

interface Flake { life: number; x: number; y: number; vx: number; vy: number; rot: number; color: string }
interface Label { life: number; x: number; y: number; text: string; color: string }
interface Puff { life: number; x: number; y: number }

export interface Fx { flakes: Flake[]; labels: Label[]; puffs: Puff[]; next: number }

export function createFx(): Fx {
  return {
    flakes: Array.from({ length: 48 }, () => ({ life: 0, x: 0, y: 0, vx: 0, vy: 0, rot: 0, color: INK })),
    labels: Array.from({ length: 10 }, () => ({ life: 0, x: 0, y: 0, text: '', color: INK })),
    puffs: Array.from({ length: 8 }, () => ({ life: 0, x: 0, y: 0 })),
    next: 0,
  };
}

export function clearFx(fx: Fx): void {
  for (const f of fx.flakes) f.life = 0;
  for (const l of fx.labels) l.life = 0;
  for (const p of fx.puffs) p.life = 0;
}

export function addPuff(fx: Fx, x: number, y: number): void {
  const p = fx.puffs[fx.next++ % fx.puffs.length];
  p.life = 0.3; p.x = x; p.y = y;
}

export function addLabel(fx: Fx, x: number, y: number, text: string, color: string): void {
  const l = fx.labels[fx.next++ % fx.labels.length];
  l.life = 0.9; l.x = x; l.y = Math.max(66, y); // it floats up and must stay in the picture
  l.text = text; l.color = color;
}

export function addFlakes(fx: Fx, x: number, y: number, color: string): void {
  for (let i = 0; i < 9; i++) {
    const f = fx.flakes[fx.next++ % fx.flakes.length];
    const a = (i / 9) * TAU + Math.random();
    const v = 80 + Math.random() * 120;
    f.life = 0.8; f.x = x; f.y = y; f.color = i % 3 ? color : CREAM;
    f.vx = Math.cos(a) * v; f.vy = Math.sin(a) * v - 90; f.rot = a;
  }
}

export function stepFx(fx: Fx, dt: number): void {
  for (const f of fx.flakes) {
    if (f.life <= 0) continue;
    f.life -= dt; f.vy += 460 * dt; f.x += f.vx * dt; f.y += f.vy * dt; f.rot += 9 * dt;
  }
  for (const l of fx.labels) if (l.life > 0) { l.life -= dt; l.y -= 38 * dt; }
  for (const p of fx.puffs) if (p.life > 0) p.life -= dt;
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

function poly(c: Ctx, pts: readonly number[], fill: string, line = 2): void {
  c.beginPath();
  c.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
  c.closePath();
  paint(c, fill, line);
}

/** Fixed pseudo-random number for worn paint, the same on every frame. */
function wear(i: number): number {
  const v = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
}

// ------------------------------- the birds ---------------------------------

const BIRD_R: Record<Bird['tier'], number> = { far: 17, mid: 25, near: 39, popup: 29, dove: 25 };
export const BIRD_PAINT: Record<Bird['tier'], string> = { far: TEAL, mid: CARMINE, near: MUSTARD, popup: LEAF, dove: '#fbf7ea' };

function windUpKey(c: Ctx, r: number, turn: number): void {
  const w = Math.max(0.18, Math.abs(Math.cos(turn)));
  c.save();
  c.translate(-r * 0.2, -r * 0.62);
  c.lineWidth = Math.max(2.5, r * 0.13);
  c.strokeStyle = INK;
  c.beginPath();
  c.moveTo(0, 0);
  c.lineTo(0, -r * 0.35);
  c.stroke();
  c.translate(0, -r * 0.55);
  c.scale(w, 1);
  for (const side of [-1, 1]) {
    c.beginPath();
    c.ellipse(side * r * 0.24, 0, r * 0.23, r * 0.2, 0, 0, TAU);
    c.ellipse(side * r * 0.24, 0, r * 0.09, r * 0.075, 0, 0, TAU, true);
    paint(c, '#f0c552', 1.4);
  }
  c.restore();
}

function tinBird(c: Ctx, b: Bird, r: number): void {
  const color = BIRD_PAINT[b.tier];
  const line = r < 20 ? 1.6 : 2.2;
  windUpKey(c, r, b.keyAngle);
  poly(c, [-r * 0.7, -r * 0.1, -r * 1.35, -r * 0.5, -r * 1.15, -r * 0.05, -r * 1.38, r * 0.3, -r * 0.6, r * 0.3], color, line);
  c.beginPath();
  c.ellipse(0, 0, r, r * 0.68, 0, 0, TAU);
  paint(c, color, line);
  c.beginPath();
  c.ellipse(r * 0.08, r * 0.24, r * 0.68, r * 0.32, 0, 0, Math.PI);
  c.closePath();
  paint(c, CREAM, 1.2);
  disc(c, r * 0.7, -r * 0.42, r * 0.44, color, line);
  poly(c, [r * 1.06, -r * 0.56, r * 1.5, -r * 0.36, r * 1.05, -r * 0.2], b.tier === 'near' ? CARMINE : MUSTARD, 1.6);
  disc(c, r * 0.82, -r * 0.5, r * 0.14, CREAM, 1.2);
  disc(c, r * 0.86, -r * 0.5, r * 0.065, INK, 0);
  // Flat tin wing on a pin
  c.save();
  c.translate(-r * 0.05, -r * 0.05);
  c.rotate(Math.sin(b.wingPhase) * 0.6 - 0.15);
  c.beginPath();
  c.moveTo(r * 0.3, -r * 0.08);
  c.quadraticCurveTo(-r * 0.2, -r * 0.5, -r * 0.82, -r * 0.3);
  c.quadraticCurveTo(-r * 0.5, r * 0.34, r * 0.22, r * 0.2);
  c.closePath();
  paint(c, b.tier === 'near' ? '#c4861c' : color, line);
  disc(c, r * 0.08, 0, Math.max(1.4, r * 0.08), CREAM, 1);
  c.restore();
  // Rivets and a chip where the paint has gone
  for (let i = 0; i < 3; i++) disc(c, -r * 0.62 + i * r * 0.5, r * 0.5 - Math.abs(i - 1) * r * 0.07, Math.max(1, r * 0.045), INK, 0);
  c.fillStyle = 'rgba(244,230,192,.75)';
  for (let i = 0; i < 4; i++) {
    c.fillRect((wear(b.id * 9 + i) - 0.6) * r, -wear(b.id * 7 + i) * r * 0.45, r * 0.11, r * 0.05);
  }
}

/** The one not to shoot: folded white paper with a green sprig and a red "no" tag. */
function paperDove(c: Ctx, b: Bird, r: number): void {
  const lift = Math.sin(b.wingPhase * 0.6) * r * 0.25;
  poly(c, [-r * 1.3, r * 0.15, -r * 0.45, -r * 0.2, r * 0.5, -r * 0.1, r * 0.2, r * 0.5, -r * 0.45, r * 0.45], '#fbf7ea', 2);
  poly(c, [-r * 0.45, -r * 0.15, -r * 0.3, -r * 1.15 + lift, r * 0.35, -r * 0.1], '#ffffff', 2);
  poly(c, [r * 0.45, -r * 0.1, r * 0.95, -r * 0.55, r * 1.45, -r * 0.3, r * 0.9, -r * 0.18, r * 0.2, r * 0.5], '#e9e3d0', 2);
  disc(c, r * 0.98, -r * 0.38, 2, INK, 0);
  c.strokeStyle = '#3d6b33';
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(r * 1.35, -r * 0.28);
  c.lineTo(r * 1.75, r * 0.1);
  c.stroke();
  for (let i = 0; i < 3; i++) disc(c, r * (1.46 + i * 0.13), -r * 0.2 + i * r * 0.19, 3, LEAF, 0);
  c.strokeStyle = INK;
  c.lineWidth = 1.2;
  c.beginPath();
  c.moveTo(-r * 0.1, r * 0.45);
  c.lineTo(-r * 0.1, r * 0.8);
  c.stroke();
  disc(c, -r * 0.1, r * 1.12, r * 0.36, CARMINE, 1.6);
  c.strokeStyle = '#fff';
  c.lineWidth = 3;
  c.beginPath();
  c.moveTo(-r * 0.27, r * 0.95);
  c.lineTo(r * 0.07, r * 1.29);
  c.moveTo(r * 0.07, r * 0.95);
  c.lineTo(-r * 0.27, r * 1.29);
  c.stroke();
}

function drawBird(c: Ctx, b: Bird, sx: number): void {
  const r = BIRD_R[b.tier];
  c.save();
  c.translate(sx, b.y);
  if (!b.alive) {
    // It drops on the end of a coiled spring
    const len = Math.min(90, b.hitT * 260);
    c.strokeStyle = INK;
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(0, -len);
    for (let i = 1; i <= 10; i++) c.lineTo(i % 2 ? 6 : -6, -len + (len * i) / 10);
    c.stroke();
    c.rotate(b.spinAngle);
  }
  if (b.dir === -1) c.scale(-1, 1);
  if (b.tier === 'dove') paperDove(c, b, r);
  else tinBird(c, b, r);
  c.restore();
}

function drawBirds(c: Ctx, s: TinBirdsState, tier: Bird['tier']): void {
  const parallax = BIRD_SPECS[tier].parallax;
  for (const b of s.birds) {
    if (b.tier !== tier) continue;
    const sx = b.x - s.camX * parallax;
    if (sx > -90 && sx < s.viewW + 90) drawBird(c, b, sx);
  }
}

// ------------------------------- the scenery -------------------------------

function sky(c: Ctx, s: TinBirdsState): void {
  c.fillStyle = '#9fcbd1';
  c.fillRect(0, 0, s.viewW, VIEW_H);
  c.fillStyle = '#bcd9d2';
  c.fillRect(0, 170, s.viewW, VIEW_H - 170);
  c.fillStyle = '#d8e5cd';
  c.fillRect(0, 232, s.viewW, VIEW_H - 232);
  // Sun with painted rays, the stall's own light
  const x = s.viewW - 92;
  c.strokeStyle = MUSTARD;
  c.lineWidth = 6;
  c.lineCap = 'round';
  c.beginPath();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    c.moveTo(x + Math.cos(a) * 36, 80 + Math.sin(a) * 36);
    c.lineTo(x + Math.cos(a) * 48, 80 + Math.sin(a) * 48);
  }
  c.stroke();
  c.lineCap = 'butt';
  disc(c, x, 80, 28, '#f3c64a');
  // Clouds cut from board
  for (let i = 0; i < 7; i++) {
    const cx = i * 270 + 90 - s.camX * PARALLAX_FAR * 0.6;
    if (cx < -90 || cx > s.viewW + 90) continue;
    const cy = 60 + wear(i) * 80;
    c.beginPath();
    c.moveTo(cx - 52, cy + 14);
    c.arc(cx - 30, cy + 2, 20, Math.PI * 0.8, Math.PI * 1.7);
    c.arc(cx, cy - 8, 27, Math.PI * 1.15, Math.PI * 1.85);
    c.arc(cx + 32, cy + 2, 21, Math.PI * 1.35, Math.PI * 0.3);
    c.closePath();
    paint(c, '#f7efd6', 1.6);
  }
}

function hills(c: Ctx, off: number, viewW: number, base: number, amp: number, step: number, fill: string): void {
  const first = Math.floor(off / step) - 1;
  c.beginPath();
  c.moveTo(first * step - off, VIEW_H);
  c.lineTo(first * step - off, base);
  for (let i = first; i * step - off < viewW + step; i++) {
    const x = i * step - off;
    c.quadraticCurveTo(x + step / 2, base - amp * (0.5 + wear(i + base)), x + step, base);
  }
  c.lineTo(viewW + step * 2, VIEW_H);
  c.closePath();
  paint(c, fill, 2);
}

function paddle(c: Ctx, x: number, y: number, angle: number): void {
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  box(c, -WINDMILL_BLADE_R + 6, -2.5, 34, 5, WOOD_DARK, 1);
  box(c, -16, -13, 36, 26, CREAM, 2);
  box(c, -16, -13, 12, 26, CARMINE, 1.4);
  c.restore();
}

function farLayer(c: Ctx, s: TinBirdsState): void {
  const off = s.camX * PARALLAX_FAR;
  hills(c, off, s.viewW, 312, 62, 260, '#93b48c');

  if (s.hillsBlend > 0) {
    // The desktop's own green hill rises behind the gallery, with one icon left on it
    const x = ICON_BIRD_X - off;
    c.globalAlpha = s.hillsBlend;
    c.beginPath();
    c.moveTo(x - 330, 350);
    c.bezierCurveTo(x - 180, 235, x - 40, 228, x + 90, 268);
    c.bezierCurveTo(x + 190, 300, x + 260, 300, x + 340, 350);
    c.closePath();
    paint(c, '#6cbb3c', 2);
    poly(c, [x - 24, 262, x - 8, 262, x - 3, 268, x + 24, 268, x + 24, 296, x - 24, 296], '#f2cd5c', 2);
    c.fillStyle = INK;
    c.font = `13px ${PAINT_FONT}`;
    c.textAlign = 'center';
    c.fillText('Birds', x, 312);
    c.globalAlpha = 1;
  }

  const mx = WINDMILL_X - off;
  if (mx > -130 && mx < s.viewW + 130) {
    poly(c, [mx - 17, WINDMILL_Y, mx + 17, WINDMILL_Y, mx + 33, 380, mx - 33, 380], CREAM);
    box(c, mx - 8, 288, 16, 22, TEAL, 1.6);
    poly(c, [mx - 22, WINDMILL_Y + 2, mx, WINDMILL_Y - 24, mx + 22, WINDMILL_Y + 2], CARMINE);
  }

  const vx = VANE_X - off;
  if (vx > -110 && vx < s.viewW + 110) {
    box(c, vx - 46, 270, 92, 100, '#b9573f');
    poly(c, [vx - 58, 274, vx, 232, vx + 58, 274], WOOD_DARK);
    box(c, vx - 13, 288, 26, 36, CREAM, 1.6);
    c.strokeStyle = INK;
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(vx, 234);
    c.lineTo(vx, VANE_Y - 6);
    c.stroke();
    // A tin cockerel-shaped arrow that spins when struck
    c.save();
    c.translate(vx, VANE_Y - 6);
    c.scale(Math.cos(s.vane.spinAngle) || 0.05, 1);
    poly(c, [-28, -2, -18, -11, -14, -3, 8, -3, 8, -12, 30, 0, 8, 12, 8, 3, -14, 3, -18, 11, -28, 2, -22, 0], MUSTARD, 1.8);
    c.restore();
    disc(c, vx, VANE_Y - 6, 3.5, CARMINE, 1.4);
  }
}

function windmillBlades(c: Ctx, s: TinBirdsState): void {
  const off = s.camX * PARALLAX_FAR;
  const mx = WINDMILL_X - off;
  for (let i = 0; i < s.windmillBlades.length; i++) {
    const blade = s.windmillBlades[i];
    if (blade.intact) {
      const p = windmillBladePos(s, i);
      paddle(c, p.wx - off, p.wy, s.windmillAngle + i * (Math.PI / 2));
    } else if (blade.fallY < VIEW_H + 60) {
      paddle(c, blade.fallX - off, blade.fallY, blade.fallRot);
    }
  }
  disc(c, mx, WINDMILL_Y, 8, MUSTARD);
}

function midLayer(c: Ctx, s: TinBirdsState): void {
  const off = s.camX * PARALLAX_MID;
  hills(c, off, s.viewW, 372, 46, 210, '#73a052');
  for (let i = 0; i < 12; i++) {
    const wx = 70 + i * 178;
    if (Math.abs(wx - SCARECROW_X) < 90 || Math.abs(wx - SIGN_X) < 120) continue;
    const x = wx - off;
    if (x < -40 || x > s.viewW + 40) continue;
    const r = 18 + wear(i) * 9;
    box(c, x - 4, 350, 8, 40, WOOD_DARK, 1.4);
    disc(c, x, 346 - r * 0.4, r, i % 3 ? LEAF : '#3f6f4c');
    disc(c, x - r * 0.35, 340 - r * 0.6, r * 0.22, '#86b366', 0);
  }

  const sx = SIGN_X - off;
  if (sx > -90 && sx < s.viewW + 90) {
    box(c, sx - 60, 146, 8, 250, WOOD);
    box(c, sx - 62, 150, 116, 9, WOOD);
    c.save();
    c.translate(sx, 159);
    c.rotate(s.sign.angle * 0.35);
    c.strokeStyle = INK;
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(-28, 0);
    c.lineTo(-28, 16);
    c.moveTo(28, 0);
    c.lineTo(28, 16);
    c.stroke();
    box(c, -42, SIGN_Y - 159 - 19, 84, 38, CARMINE);
    box(c, -37, SIGN_Y - 159 - 14, 74, 28, CARMINE, 1);
    c.fillStyle = CREAM;
    c.font = `14px ${PAINT_FONT}`;
    c.textAlign = 'center';
    c.fillText('Lemonade', 0, SIGN_Y - 154);
    c.restore();
  }

  const x = SCARECROW_X - off;
  if (x > -90 && x < s.viewW + 200) {
    c.save();
    c.translate(x, 396);
    c.rotate(Math.sin(s.animTime * 18) * s.scarecrow.wobble * 0.08);
    box(c, -4, -70, 8, 74, WOOD_DARK, 1.4);
    box(c, -44, -70, 88, 8, WOOD_DARK, 1.4);
    poly(c, [-40, -74, 40, -74, 36, -56, 18, -58, 22, -22, -22, -22, -18, -58, -36, -56], TEAL);
    box(c, -12, -48, 13, 13, MUSTARD, 1.2);
    disc(c, 0, -88, 17, '#d9b778');
    disc(c, -6, -92, 2.4, INK, 0);
    disc(c, 6, -92, 2.4, INK, 0);
    c.strokeStyle = INK;
    c.lineWidth = 1.6;
    c.beginPath();
    c.arc(0, -86, 7, 0.2 * Math.PI, 0.8 * Math.PI);
    c.stroke();
    c.restore();
  }
  const hat = s.scarecrow;
  if (hat.hatIntact ? x > -90 && x < s.viewW + 90 : hat.hatY < VIEW_H + 60) {
    c.save();
    c.translate((hat.hatIntact ? SCARECROW_X : hat.hatX) - off, hat.hatIntact ? SCARECROW_HAT_Y : hat.hatY);
    c.rotate(hat.hatIntact ? -0.08 : hat.hatRot);
    box(c, -15, -14, 30, 22, INK, 1.5);
    box(c, -15, 0, 30, 7, CARMINE, 1);
    box(c, -26, 7, 52, 6, INK, 1.5);
    c.restore();
  }
}

/** Fence, hay bales that hide the pop-up birds, grass. */
function nearLayer(c: Ctx, s: TinBirdsState): void {
  const off = s.camX;
  for (let i = Math.floor(off / 46); i * 46 - off < s.viewW; i++) {
    const x = i * 46 - off;
    poly(c, [x + 6, 498, x + 6, 430, x + 17, 417, x + 28, 430, x + 28, 498], i % 7 === 3 ? MUSTARD : CREAM);
  }
  box(c, -4, 447, s.viewW + 8, 9, WOOD);
  for (let i = 0; i < POPUP_SPOTS.length; i++) {
    const x = POPUP_SPOTS[i].x - off;
    if (x < -80 || x > s.viewW + 80) continue;
    box(c, x - 56, 394, 112, 96, '#d8ad45', 2.4);
    c.strokeStyle = 'rgba(42,29,22,.45)';
    c.lineWidth = 1.4;
    c.beginPath();
    for (let k = 0; k < 26; k++) {
      const hx = x - 50 + wear(i * 40 + k) * 92;
      const hy = 401 + wear(i * 90 + k) * 78;
      c.moveTo(hx, hy);
      c.lineTo(hx + 9, hy + (wear(k) - 0.5) * 6);
    }
    c.stroke();
    box(c, x - 34, 394, 7, 96, WOOD_DARK, 1);
    box(c, x + 27, 394, 7, 96, WOOD_DARK, 1);
  }
  hills(c, off, s.viewW, 494, 16, 74, '#4a7838');
}

/** The wooden front of the stall, fixed to the frame. */
function stallFront(c: Ctx, viewW: number): void {
  box(c, -4, 506, viewW + 8, 14, '#b57c48');
  box(c, -4, 520, viewW + 8, 24, WOOD);
  c.fillStyle = WOOD_DARK;
  for (let x = 44; x < viewW; x += 96) c.fillRect(x, 521, 3, 19);
  c.fillStyle = 'rgba(244,230,192,.5)';
  for (let i = 0; i < 40; i++) c.fillRect(wear(i) * viewW, 508 + wear(i + 50) * 28, 3 + wear(i + 9) * 9, 1.6);
}

function curtains(c: Ctx, viewW: number, time: number): void {
  for (const side of [0, 1]) {
    c.save();
    if (side) {
      c.translate(viewW, 0);
      c.scale(-1, 1);
    }
    const sway = Math.sin(time * 1.3 + side * 2) * 3;
    c.beginPath();
    c.moveTo(-4, -4);
    c.lineTo(34, -4);
    c.quadraticCurveTo(14 + sway, 150, 9, 300);
    c.quadraticCurveTo(30 + sway * 1.6, 420, 24 + sway, 508);
    c.lineTo(-4, 508);
    c.closePath();
    paint(c, CARMINE, 2.2);
    c.strokeStyle = 'rgba(42,29,22,.45)';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(12, 0);
    c.quadraticCurveTo(2 + sway, 170, 4, 300);
    c.quadraticCurveTo(12 + sway, 420, 10 + sway * 0.5, 505);
    c.stroke();
    box(c, -4, 292, 17, 14, MUSTARD);
    c.restore();
  }
}

function crosshair(c: Ctx, x: number, y: number): void {
  c.lineCap = 'round';
  for (const [w, color] of [[6, INK], [2.5, '#fff6da']] as const) {
    c.lineWidth = w;
    c.strokeStyle = color;
    c.beginPath();
    c.arc(x, y, 15, 0, TAU);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      c.moveTo(x + Math.cos(a) * 10, y + Math.sin(a) * 10);
      c.lineTo(x + Math.cos(a) * 23, y + Math.sin(a) * 23);
    }
    c.stroke();
  }
  c.lineCap = 'butt';
  disc(c, x, y, 2.2, CARMINE, 0);
}

export function drawScene(c: Ctx, s: TinBirdsState, fx: Fx, still: boolean, aim: boolean): void {
  c.lineJoin = 'round';
  c.textBaseline = 'alphabetic';
  sky(c, s);
  farLayer(c, s);
  drawBirds(c, s, 'far');
  windmillBlades(c, s);
  if (s.iconBird.active && s.iconBird.flyY > -100) {
    const fly = s.iconBird.hit;
    c.save();
    c.globalAlpha = s.hillsBlend;
    c.translate((fly ? s.iconBird.flyX : ICON_BIRD_X) - s.camX * PARALLAX_FAR, fly ? s.iconBird.flyY : ICON_BIRD_Y + 6);
    if (fly) c.rotate(s.animTime * 9);
    tinBird(c, {
      id: 3, tier: 'popup', wingPhase: fly ? s.animTime * 20 : 0.4, keyAngle: s.animTime * 2,
    } as Bird, 19);
    c.restore();
  }
  midLayer(c, s);
  drawBirds(c, s, 'mid');
  drawBirds(c, s, 'dove');
  for (const b of s.birds) {
    if (b.tier === 'popup' && (popupVisibility(b) > 0 || !b.alive)) drawBird(c, b, b.x - s.camX);
  }
  nearLayer(c, s);
  drawBirds(c, s, 'near');
  stallFront(c, s.viewW);
  curtains(c, s.viewW, still ? 0 : s.animTime);

  for (const p of fx.puffs) {
    if (p.life <= 0) continue;
    const k = 1 - p.life / 0.3;
    c.globalAlpha = 1 - k;
    disc(c, p.x, p.y, 6 + k * 18, '#fff6da', 1.5);
    c.globalAlpha = 1;
    disc(c, p.x, p.y, 4, '#8b5a2b', 1.4);
  }
  for (const f of fx.flakes) {
    if (f.life <= 0) continue;
    c.save();
    c.translate(f.x, f.y);
    c.rotate(f.rot);
    poly(c, [-7, 0, 0, -3, 7, 0, 0, 3], f.color, 1.2);
    c.restore();
  }
  c.textAlign = 'center';
  c.font = `30px ${PAINT_FONT}`;
  for (const l of fx.labels) {
    if (l.life <= 0) continue;
    const x = Math.max(40, Math.min(s.viewW - 40, l.x));
    c.globalAlpha = Math.min(1, l.life * 3);
    c.lineWidth = 6;
    c.strokeStyle = INK;
    c.strokeText(l.text, x, l.y);
    c.fillStyle = l.color;
    c.fillText(l.text, x, l.y);
    c.globalAlpha = 1;
  }
  if (aim) crosshair(c, s.crosshairX, s.crosshairY);
}
