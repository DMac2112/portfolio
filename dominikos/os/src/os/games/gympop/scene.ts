// Gym Pop — sunlit school gymnasium. Flat enamel illustration, one ink outline, zero per-frame allocations.
import {
  BALL_SIZES, CEIL_Y, FLOOR_Y, MAX_BALLS, MAX_BLOCKS, MAX_PICKUPS, MAX_ROPES,
  PLAY_LEFT, PLAY_RIGHT, PLAYER_H, PLAYER_HALF_W, WALL_PAD, WORLD_H, WORLD_W,
  type Ball, type BallSize, type Block, type GymPopState, type Phase, type Pickup, type PlayerState, type Rope,
} from './engine';

export const INK = '#231e24';

export const BALL_COLORS: Record<BallSize, string> = {
  3: '#d94545',
  2: '#3878c4',
  1: '#e8a82e',
  0: '#47b36a',
};

const BALL_SHADE: Record<BallSize, string> = {
  3: '#ad2c2c',
  2: '#255694',
  1: '#bd8017',
  0: '#2d874b',
};

const BALL_RIM: Record<BallSize, string> = {
  3: '#f28888',
  2: '#7fb2ed',
  1: '#fad073',
  0: '#8be0a6',
};

const CREAM_WALL = '#f3ebd4';
const WAINSCOT = '#e7dab9';
const BEAM_WOOD = '#8a5934';
const BEAM_DARK = '#694022';
const OAK_LIGHT = '#cf9354';
const OAK_MID = '#b87c44';
const OAK_DARK = '#955d2e';
const MAT_GREEN = '#4b8a5a';
const MAT_DARK = '#3b7047';
const MAT_LIGHT = '#62a672';
const P1_BLUE = '#2e67a8';
const P1_BLUE_DARK = '#214d82';
const P1_CAP = '#24528a';
const P2_GREEN = '#3b8554';
const P2_GREEN_DARK = '#2a633d';
const P2_CAP = '#2f6e44';
const SHIRT_CREAM = '#faf1dc';
const BRASS = '#e6b647';
const BRASS_LIGHT = '#fff2b2';
const PAINT_FONT = '"Trebuchet MS", "Segoe UI", Tahoma, sans-serif';

const TAU = Math.PI * 2;
const DASH_NONE: number[] = [];
const DASH_SHIELD: number[] = [5, 4];

// ------------------------------- effects pools ------------------------------

interface PopRing {
  life: number;
  maxLife: number;
  x: number;
  y: number;
  startR: number;
  color: string;
}

interface Chip {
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

interface Label {
  life: number;
  maxLife: number;
  x: number;
  y: number;
  text: string;
  color: string;
}

export interface Fx {
  rings: PopRing[];
  chips: Chip[];
  sparks: Spark[];
  labels: Label[];
  ringNext: number;
  chipNext: number;
  sparkNext: number;
  labelNext: number;
}

export function createFx(): Fx {
  return {
    rings: Array.from({ length: 16 }, () => ({
      life: 0, maxLife: 0.26, x: 0, y: 0, startR: 12, color: '#ffffff',
    })),
    chips: Array.from({ length: 64 }, () => ({
      life: 0, maxLife: 0.45, x: 0, y: 0, vx: 0, vy: 0, r: 4, color: '#d94545',
    })),
    sparks: Array.from({ length: 24 }, () => ({
      life: 0, maxLife: 0.26, x: 0, y: 0, vx: 0, vy: 0, rot: 0,
    })),
    labels: Array.from({ length: 12 }, () => ({
      life: 0, maxLife: 0.95, x: 0, y: 0, text: '', color: '#fff8de',
    })),
    ringNext: 0,
    chipNext: 0,
    sparkNext: 0,
    labelNext: 0,
  };
}

export function clearFx(fx: Fx): void {
  for (let i = 0; i < fx.rings.length; i++) fx.rings[i].life = 0;
  for (let i = 0; i < fx.chips.length; i++) fx.chips[i].life = 0;
  for (let i = 0; i < fx.sparks.length; i++) fx.sparks[i].life = 0;
  for (let i = 0; i < fx.labels.length; i++) fx.labels[i].life = 0;
}

export function addPopBurst(fx: Fx, x: number, y: number, radius: number, color: string): void {
  const ring = fx.rings[fx.ringNext % fx.rings.length];
  fx.ringNext += 1;
  ring.life = 0.24;
  ring.maxLife = 0.24;
  ring.x = x;
  ring.y = y;
  ring.startR = radius * 0.72;
  ring.color = color;

  const count = 9;
  for (let i = 0; i < count; i++) {
    const ch = fx.chips[fx.chipNext % fx.chips.length];
    fx.chipNext += 1;
    const a = (i / count) * TAU + (i % 2) * 0.22;
    const spd = 95 + (i % 3) * 58;
    ch.life = 0.44;
    ch.maxLife = 0.44;
    ch.x = x + Math.cos(a) * (radius * 0.35);
    ch.y = y + Math.sin(a) * (radius * 0.35);
    ch.vx = Math.cos(a) * spd;
    ch.vy = Math.sin(a) * spd - 65;
    ch.r = 3 + (i % 3) * 1.1;
    ch.color = i % 4 === 0 ? '#fff9e6' : color;
  }
}

export function addRopeSparks(fx: Fx, x: number, y: number): void {
  for (let i = 0; i < 5; i++) {
    const sp = fx.sparks[fx.sparkNext % fx.sparks.length];
    fx.sparkNext += 1;
    const a = Math.PI * 0.15 + (i / 4) * Math.PI * 0.7;
    const spd = 58 + (i % 2) * 42;
    sp.life = 0.24;
    sp.maxLife = 0.24;
    sp.x = x;
    sp.y = y;
    sp.vx = Math.cos(a) * spd * (i % 2 === 0 ? 1 : -1);
    sp.vy = Math.sin(a) * spd;
    sp.rot = a;
  }
}

export function addLabel(fx: Fx, x: number, y: number, text: string, color: string): void {
  const l = fx.labels[fx.labelNext % fx.labels.length];
  fx.labelNext += 1;
  l.life = 0.92;
  l.maxLife = 0.92;
  l.x = x;
  l.y = Math.max(58, y);
  l.text = text;
  l.color = color;
}

export function stepFx(fx: Fx, dt: number, still = false): void {
  const stepDt = still ? dt * 1.45 : dt;
  for (let i = 0; i < fx.rings.length; i++) {
    const r = fx.rings[i];
    if (r.life > 0) r.life -= stepDt;
  }
  for (let i = 0; i < fx.chips.length; i++) {
    const ch = fx.chips[i];
    if (ch.life <= 0) continue;
    ch.life -= stepDt;
    if (!still) {
      ch.vy += 490 * dt;
      ch.x += ch.vx * dt;
      ch.y += ch.vy * dt;
    }
  }
  for (let i = 0; i < fx.sparks.length; i++) {
    const sp = fx.sparks[i];
    if (sp.life <= 0) continue;
    sp.life -= stepDt;
    if (!still) {
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.vy += 280 * dt;
    }
  }
  for (let i = 0; i < fx.labels.length; i++) {
    const l = fx.labels[i];
    if (l.life <= 0) continue;
    l.life -= stepDt;
    if (!still) l.y -= 34 * dt;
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

function roundBox(c: Ctx, x: number, y: number, w: number, h: number, r: number, fill: string, line = 2): void {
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
  paint(c, fill, line);
}

/** Deterministic pseudo-random number for weathered gym surfaces. */
function wear(i: number): number {
  const v = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
}

// ------------------------------- gym backdrop ------------------------------

function drawClerestoryWindow(c: Ctx, x: number, y: number, w: number, h: number): void {
  // Subtle sunlit ray cast diagonally across the upper wall
  c.fillStyle = 'rgba(255, 248, 212, 0.22)';
  c.beginPath();
  c.moveTo(x + 2, y + h);
  c.lineTo(x + w - 2, y + h);
  c.lineTo(x + w + 96, FLOOR_Y - 30);
  c.lineTo(x + 56, FLOOR_Y - 30);
  c.closePath();
  c.fill();

  // Window casing & panes
  box(c, x, y, w, h, '#dfcfb0', 1.6);
  const pad = 4;
  box(c, x + pad, y + pad, w - pad * 2, h - pad * 2, '#c5e6f5', 1.3);

  // Diagonal highlight streak inside glass
  c.fillStyle = '#e6f6fd';
  c.beginPath();
  c.moveTo(x + pad + 4, y + h - pad);
  c.lineTo(x + pad + 20, y + h - pad);
  c.lineTo(x + pad + 38, y + pad);
  c.lineTo(x + pad + 22, y + pad);
  c.closePath();
  c.fill();

  // Vertical mullions (3 panes)
  c.strokeStyle = '#dfcfb0';
  c.lineWidth = 2.4;
  const third = (w - pad * 2) / 3;
  c.beginPath();
  c.moveTo(x + pad + third, y + pad);
  c.lineTo(x + pad + third, y + h - pad);
  c.moveTo(x + pad + third * 2, y + pad);
  c.lineTo(x + pad + third * 2, y + h - pad);
  c.stroke();
}

function drawWallBars(c: Ctx, x: number, w: number): void {
  const topY = 122;
  const botY = 430;
  const railW = 9;

  // Soft wall shadow behind frame
  c.fillStyle = 'rgba(35, 30, 36, 0.08)';
  c.fillRect(x + 5, topY + 6, w, botY - topY);

  // Horizontal wooden rungs
  for (let ry = topY + 18; ry <= botY - 22; ry += 26) {
    box(c, x + railW - 1, ry - 3, w - railW * 2 + 2, 6, OAK_LIGHT, 1.3);
    c.fillStyle = '#dfb07a';
    c.fillRect(x + railW, ry - 2, w - railW * 2, 2);
  }

  // Left & right oak upright rails + center divider
  box(c, x, topY, railW, botY - topY, OAK_MID, 1.5);
  box(c, x + w - railW, topY, railW, botY - topY, OAK_MID, 1.5);
  box(c, x + w * 0.5 - 3.5, topY + 8, 7, botY - topY - 8, OAK_MID, 1.4);

  // Curved top extension bar
  box(c, x - 3, topY - 4, w + 6, 9, OAK_DARK, 1.5);

  // Wall brackets
  for (let i = 0; i < 2; i++) {
    const bx = i === 0 ? x + 1 : x + w - 8;
    box(c, bx, topY + 34, 7, 10, '#6a727e', 1.2);
    box(c, bx, botY - 56, 7, 10, '#6a727e', 1.2);
  }
}

function drawBackboard(c: Ctx): void {
  const cx = WORLD_W * 0.5;
  const bx = cx - 72;
  const by = 114;
  const bw = 144;
  const bh = 90;

  // Wall shadow
  c.fillStyle = 'rgba(35, 30, 36, 0.08)';
  c.fillRect(bx + 5, by + 6, bw, bh);

  // Support struts up to ceiling beam
  box(c, cx - 38, CEIL_Y, 6, by - CEIL_Y + 4, '#6b7380', 1.4);
  box(c, cx + 32, CEIL_Y, 6, by - CEIL_Y + 4, '#6b7380', 1.4);

  // Cream-white board with soft muted contrast so balls pop cleanly in front
  roundBox(c, bx, by, bw, bh, 5, '#faf6ea', 1.8);
  c.strokeStyle = '#c84b3e';
  c.lineWidth = 3;
  c.strokeRect(bx + 5, by + 5, bw - 10, bh - 10);

  // Red shooter's square
  c.strokeStyle = '#d1483b';
  c.lineWidth = 2.6;
  c.strokeRect(cx - 24, by + 35, 48, 36);

  // White woven net hanging beneath hoop
  const rimY = by + 74;
  c.strokeStyle = 'rgba(255, 253, 246, 0.92)';
  c.lineWidth = 1.6;
  c.beginPath();
  for (let i = -2; i <= 2; i++) {
    c.moveTo(cx + i * 9, rimY + 2);
    c.lineTo(cx + i * 5.5, rimY + 28);
  }
  c.moveTo(cx - 18, rimY + 11);
  c.lineTo(cx + 18, rimY + 11);
  c.moveTo(cx - 14, rimY + 20);
  c.lineTo(cx + 14, rimY + 20);
  c.stroke();

  // Orange hoop bracket & rim
  box(c, cx - 7, rimY - 5, 14, 7, '#cb5222', 1.4);
  box(c, cx - 23, rimY - 1, 46, 5, '#e3672c', 1.5);
}

function drawGymMats(c: Ctx): void {
  const matY = 430;
  const matH = FLOOR_Y - matY;
  // Two sets of folding gym mats along lower wall
  for (let side = 0; side < 2; side++) {
    const startX = side === 0 ? 44 : 576;
    const panelW = 45;
    for (let p = 0; p < 4; p++) {
      const mx = startX + p * panelW;
      box(c, mx, matY, panelW, matH, p % 2 === 0 ? MAT_GREEN : MAT_DARK, 1.6);
      c.fillStyle = MAT_LIGHT;
      c.fillRect(mx + 2, matY + 2, panelW - 4, 4);
    }
  }
}

function drawPennants(c: Ctx): void {
  const startX = 192;
  const endX = 304;
  const cordY = 128;

  // Taut hanging cord & brass tacks
  c.strokeStyle = INK;
  c.lineWidth = 1.6;
  c.beginPath();
  c.moveTo(startX - 8, cordY);
  c.quadraticCurveTo((startX + endX) * 0.5, cordY + 5, endX + 8, cordY);
  c.stroke();
  disc(c, startX - 8, cordY, 2.2, BRASS, 1.1);
  disc(c, endX + 8, cordY, 2.2, BRASS, 1.1);

  for (let i = 0; i < 3; i++) {
    const px = startX + i * 38;
    const py = cordY + (i === 1 ? 3.5 : 2);
    const fill = i === 0 ? '#b83232' : i === 1 ? '#2e67a8' : '#e6b647';

    // Wall shadow
    c.fillStyle = 'rgba(35, 30, 36, 0.1)';
    c.beginPath();
    c.moveTo(px + 2, py + 3);
    c.lineTo(px + 32, py + 3);
    c.lineTo(px + 17, py + 43);
    c.closePath();
    c.fill();

    // Triangular school pennant
    c.beginPath();
    c.moveTo(px, py);
    c.lineTo(px + 30, py);
    c.lineTo(px + 15, py + 40);
    c.closePath();
    paint(c, fill, 1.5);

    // Cream header stripe
    c.fillStyle = SHIRT_CREAM;
    c.fillRect(px + 2, py + 1.5, 26, 4.5);
  }
}

function drawWallClock(c: Ctx): void {
  const cx = 552;
  const cy = 156;
  const r = 19;

  // Soft wall shadow
  c.fillStyle = 'rgba(35, 30, 36, 0.11)';
  c.beginPath();
  c.arc(cx + 3, cy + 4, r + 3, 0, TAU);
  c.fill();

  // Dark bezel & cream clock face
  disc(c, cx, cy, r, '#4b535e', 1.6);
  disc(c, cx, cy, r - 3, '#fbf6e8', 1.2);

  // Quarter-hour ticks
  c.strokeStyle = INK;
  c.lineWidth = 1.4;
  c.beginPath();
  c.moveTo(cx, cy - r + 4.5);
  c.lineTo(cx, cy - r + 7.5);
  c.moveTo(cx, cy + r - 4.5);
  c.lineTo(cx, cy + r - 7.5);
  c.moveTo(cx - r + 4.5, cy);
  c.lineTo(cx - r + 7.5, cy);
  c.moveTo(cx + r - 4.5, cy);
  c.lineTo(cx + r - 7.5, cy);
  c.stroke();

  // Hour & minute hands
  c.lineCap = 'round';
  c.lineWidth = 1.8;
  c.beginPath();
  c.moveTo(cx, cy);
  c.lineTo(cx - 5, cy - 5.5);
  c.moveTo(cx, cy);
  c.lineTo(cx + 8, cy - 3);
  c.stroke();
  c.lineCap = 'butt';
  disc(c, cx, cy, 1.8, '#b83232', 0);

  // Protective wire gym cage
  c.strokeStyle = 'rgba(72, 78, 88, 0.72)';
  c.lineWidth = 1.2;
  c.beginPath();
  c.arc(cx, cy, r + 2.5, 0, TAU);
  c.moveTo(cx - r - 2, cy);
  c.quadraticCurveTo(cx, cy - 4, cx + r + 2, cy);
  c.moveTo(cx, cy - r - 2);
  c.quadraticCurveTo(cx + 4, cy, cx, cy + r + 2);
  c.stroke();
}

function drawMopBucket(c: Ctx): void {
  const bx = 755;
  const by = FLOOR_Y;

  // Mop handle leaning neatly against right wall pillar
  c.strokeStyle = INK;
  c.lineWidth = 4.2;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(bx + 12, by - 4);
  c.lineTo(bx + 18, by - 56);
  c.stroke();
  c.strokeStyle = OAK_LIGHT;
  c.lineWidth = 2.2;
  c.stroke();
  c.lineCap = 'butt';

  // Cotton mop head resting inside bucket
  roundBox(c, bx + 4, by - 25, 11, 7, 3, '#efe6cf', 1.3);

  // Caster wheels
  disc(c, bx + 4, by - 2.5, 2.5, '#3b4048', 1.1);
  disc(c, bx + 18, by - 2.5, 2.5, '#3b4048', 1.1);

  // Yellow janitor bucket body + steel wringer rim
  c.beginPath();
  c.moveTo(bx, by - 21);
  c.lineTo(bx + 22, by - 21);
  c.lineTo(bx + 19.5, by - 4);
  c.lineTo(bx + 2.5, by - 4);
  c.closePath();
  paint(c, '#e6b647', 1.6);

  box(c, bx - 1, by - 23, 24, 4, '#8d96a3', 1.3);
  box(c, bx + 13, by - 27, 8, 5, '#727b88', 1.3);
}

function drawDustMotes(c: Ctx, animTime: number, still: boolean): void {
  const t = still ? 0 : animTime;
  c.fillStyle = 'rgba(255, 250, 224, 0.55)';
  for (let w = 0; w < 4; w++) {
    const winX = w === 0 ? 52 : w === 1 ? 224 : w === 2 ? 448 : 610;
    const winW = w === 0 || w === 3 ? 138 : 128;
    for (let m = 0; m < 4; m++) {
      const idx = w * 4 + m;
      const fracY = (wear(idx * 5 + 1) + t * (0.015 + wear(idx * 7) * 0.01)) % 1;
      const my = 102 + fracY * 255;
      const driftX = Math.sin(t * 0.9 + idx * 1.7) * 5;
      const mx = winX + 18 + wear(idx * 3 + 2) * (winW - 24) + fracY * 46 + driftX;
      const mr = 1.1 + wear(idx * 9) * 1.2;
      c.beginPath();
      c.arc(mx, my, mr, 0, TAU);
      c.fill();
    }
  }
}

function drawCeilingAndWalls(c: Ctx, animTime: number, still: boolean): void {
  // Cream upper cinderblock wall & lower warm wainscot
  c.fillStyle = CREAM_WALL;
  c.fillRect(PLAY_LEFT, CEIL_Y, PLAY_RIGHT - PLAY_LEFT, 310 - CEIL_Y);
  c.fillStyle = WAINSCOT;
  c.fillRect(PLAY_LEFT, 310, PLAY_RIGHT - PLAY_LEFT, FLOOR_Y - 310);

  // Subtle masonry tonal variation across cinderblocks
  let blockIdx = 0;
  for (let y = 26; y < FLOOR_Y; y += 26) {
    const rowShift = ((y / 26) | 0) % 2 === 0 ? 0 : 28;
    const bh = Math.min(26, FLOOR_Y - y);
    for (let x = PLAY_LEFT - 28 + rowShift; x < PLAY_RIGHT; x += 56) {
      blockIdx++;
      const wv = wear(blockIdx * 3 + 11);
      if (wv < 0.22) {
        c.fillStyle = 'rgba(176, 158, 126, 0.13)';
      } else if (wv > 0.8) {
        c.fillStyle = 'rgba(255, 252, 240, 0.18)';
      } else {
        continue;
      }
      const bx = Math.max(PLAY_LEFT, x);
      const bw = Math.min(PLAY_RIGHT, x + 56) - bx;
      if (bw > 0) c.fillRect(bx, y, bw, bh);
    }
  }

  // Subtle cinderblock courses
  c.strokeStyle = 'rgba(130, 114, 88, 0.17)';
  c.lineWidth = 1;
  c.beginPath();
  for (let y = 52; y < FLOOR_Y; y += 26) {
    c.moveTo(PLAY_LEFT, y);
    c.lineTo(PLAY_RIGHT, y);
    const offset = ((y / 26) | 0) % 2 === 0 ? 0 : 28;
    for (let x = PLAY_LEFT + 28 + offset; x < PLAY_RIGHT; x += 56) {
      c.moveTo(x, y - 26);
      c.lineTo(x, y);
    }
  }
  c.stroke();

  // Wainscot wooden dado rail
  box(c, PLAY_LEFT, 306, PLAY_RIGHT - PLAY_LEFT, 8, '#ccb992', 1.4);

  // High sunlit clerestory windows
  drawClerestoryWindow(c, 52, 42, 138, 48);
  drawClerestoryWindow(c, 224, 42, 128, 48);
  drawClerestoryWindow(c, 448, 42, 128, 48);
  drawClerestoryWindow(c, 610, 42, 138, 48);

  // School pennants & caged wall clock on upper bays
  drawPennants(c);
  drawWallClock(c);

  // Swedish Wall Bars (ribstalls) on left & right bays
  drawWallBars(c, 76, 92);
  drawWallBars(c, 632, 92);

  // Center-back basketball backboard
  drawBackboard(c);

  // Green folding gym mats resting on the floor baseboard + janitor's mop bucket
  drawGymMats(c);
  drawMopBucket(c);

  // Floating dust motes inside the clerestory sunbeams
  drawDustMotes(c, animTime, still);

  // Top timber ceiling beam (0..CEIL_Y) with iron girder plates & brass gym lamps
  box(c, 0, 0, WORLD_W, CEIL_Y, BEAM_WOOD, 2);
  c.fillStyle = '#a46f43';
  c.fillRect(0, 2, WORLD_W, 5);
  c.fillStyle = BEAM_DARK;
  c.fillRect(0, CEIL_Y - 6, WORLD_W, 4);

  for (let gx = 100; gx <= 700; gx += 150) {
    box(c, gx - 12, 3, 24, CEIL_Y - 5, '#59616e', 1.4);
    disc(c, gx - 6, 9, 1.8, '#959eab', 0);
    disc(c, gx + 6, 9, 1.8, '#959eab', 0);
    disc(c, gx - 6, CEIL_Y - 7, 1.8, '#959eab', 0);
    disc(c, gx + 6, CEIL_Y - 7, 1.8, '#959eab', 0);
  }

  // Brass gym lamps mounted along the ceiling beam
  for (let lx = 175; lx <= 625; lx += 225) {
    c.fillStyle = 'rgba(255, 240, 178, 0.16)';
    c.beginPath();
    c.moveTo(lx - 14, CEIL_Y + 6);
    c.lineTo(lx + 14, CEIL_Y + 6);
    c.lineTo(lx + 54, CEIL_Y + 115);
    c.lineTo(lx - 54, CEIL_Y + 115);
    c.closePath();
    c.fill();

    c.beginPath();
    c.moveTo(lx - 15, CEIL_Y + 6);
    c.quadraticCurveTo(lx, CEIL_Y - 2, lx + 15, CEIL_Y + 6);
    c.closePath();
    paint(c, BRASS, 1.6);
    disc(c, lx, CEIL_Y + 6, 5, '#fff6cc', 1.2);
  }

  // Left & right structural wall pillars (0..PLAY_LEFT & PLAY_RIGHT..WORLD_W)
  box(c, -2, CEIL_Y, WALL_PAD + 2, FLOOR_Y - CEIL_Y, '#c7b899', 2);
  c.fillStyle = '#b4a485';
  c.fillRect(0, CEIL_Y + 2, 7, FLOOR_Y - CEIL_Y - 4);
  box(c, PLAY_RIGHT, CEIL_Y, WALL_PAD + 2, FLOOR_Y - CEIL_Y, '#c7b899', 2);
  c.fillStyle = '#b4a485';
  c.fillRect(WORLD_W - 7, CEIL_Y + 2, 7, FLOOR_Y - CEIL_Y - 4);
}

function drawFloor(c: Ctx): void {
  const fh = WORLD_H - FLOOR_Y;
  // Honey-maple parquet floor
  box(c, -2, FLOOR_Y, WORLD_W + 4, fh + 2, '#cf9455', 2);

  // Plank rows + deterministic maple wood-grain variation
  c.fillStyle = '#bf8446';
  c.fillRect(0, FLOOR_Y + 13, WORLD_W, 13);
  c.fillStyle = '#d9a060';
  c.fillRect(0, FLOOR_Y + 26, WORLD_W, 14);

  for (let row = 0; row < 3; row++) {
    const y0 = FLOOR_Y + row * 13;
    const rh = row === 2 ? fh - 26 : 13;
    const shift = row * 38;
    let seg = 0;
    for (let x = shift - 92; x < WORLD_W; x += 92) {
      seg++;
      const wv = wear(row * 43 + seg * 7);
      if (wv < 0.35) {
        c.fillStyle = 'rgba(138, 84, 38, 0.14)';
      } else if (wv > 0.72) {
        c.fillStyle = 'rgba(246, 214, 158, 0.16)';
      } else {
        continue;
      }
      const px = Math.max(PLAY_LEFT, x);
      const pw = Math.min(PLAY_RIGHT, x + 92) - px;
      if (pw > 0) c.fillRect(px, y0, pw, rh);
    }
  }

  // Top gloss sheen strip
  c.fillStyle = 'rgba(255, 240, 200, 0.35)';
  c.fillRect(PLAY_LEFT, FLOOR_Y + 2, PLAY_RIGHT - PLAY_LEFT, 3);

  // Subtle plank seams
  c.strokeStyle = 'rgba(105, 64, 34, 0.28)';
  c.lineWidth = 1.2;
  c.beginPath();
  c.moveTo(0, FLOOR_Y + 13);
  c.lineTo(WORLD_W, FLOOR_Y + 13);
  c.moveTo(0, FLOOR_Y + 26);
  c.lineTo(WORLD_W, FLOOR_Y + 26);
  for (let row = 0; row < 3; row++) {
    const y0 = FLOOR_Y + row * 13;
    const y1 = row === 2 ? WORLD_H : y0 + 13;
    const shift = row * 38;
    for (let x = shift; x < WORLD_W; x += 92) {
      c.moveTo(x, y0);
      c.lineTo(x, y1);
    }
  }
  c.stroke();

  // Subtle maple floor sneaker scuff curves
  c.strokeStyle = 'rgba(72, 42, 20, 0.18)';
  c.lineWidth = 1.5;
  c.lineCap = 'round';
  c.beginPath();
  for (let s = 0; s < 6; s++) {
    const sx = PLAY_LEFT + 70 + wear(s * 17 + 3) * (PLAY_RIGHT - PLAY_LEFT - 140);
    const sy = FLOOR_Y + 9 + wear(s * 23 + 5) * 23;
    const len = 14 + wear(s * 11) * 14;
    const curve = (wear(s * 19) - 0.5) * 10;
    c.moveTo(sx, sy);
    c.quadraticCurveTo(sx + len * 0.5, sy + curve, sx + len, sy + 2);
  }
  c.stroke();
  c.lineCap = 'butt';

  // Painted navy-blue gym court arc & center mark
  c.strokeStyle = '#274973';
  c.lineWidth = 3;
  c.beginPath();
  c.moveTo(PLAY_LEFT + 18, FLOOR_Y + 6);
  c.lineTo(PLAY_RIGHT - 18, FLOOR_Y + 6);
  c.moveTo(WORLD_W * 0.5, FLOOR_Y + 6);
  c.lineTo(WORLD_W * 0.5, WORLD_H - 4);
  c.stroke();

  c.beginPath();
  c.ellipse(WORLD_W * 0.5, FLOOR_Y + 18, 92, 13, 0, 0, Math.PI);
  c.stroke();

  // Baseboard plinths on left/right pillars
  box(c, -2, FLOOR_Y, WALL_PAD + 2, fh + 2, '#9a8b6e', 2);
  box(c, PLAY_RIGHT, FLOOR_Y, WALL_PAD + 2, fh + 2, '#9a8b6e', 2);
}

// ------------------------------- vault blocks ------------------------------

function drawBlock(c: Ctx, bl: Block): void {
  // Subtle underside shadow on wall
  c.fillStyle = 'rgba(35, 30, 36, 0.14)';
  c.fillRect(bl.x + 4, bl.y + 5, bl.w, bl.h);

  // Oak wooden tiers
  box(c, bl.x, bl.y, bl.w, bl.h, OAK_MID, 2);
  c.fillStyle = OAK_LIGHT;
  c.fillRect(bl.x + 2, bl.y + 6, bl.w - 4, Math.max(3, bl.h - 11));
  c.fillStyle = OAK_DARK;
  c.fillRect(bl.x + 2, bl.y + bl.h - 5, bl.w - 4, 3);

  // Padded forest-green leather top strip
  const padH = Math.min(7, Math.max(5, bl.h * 0.35));
  box(c, bl.x - 1, bl.y - 1, bl.w + 2, padH, MAT_GREEN, 1.8);
  c.fillStyle = MAT_LIGHT;
  c.fillRect(bl.x + 1, bl.y, bl.w - 2, 2);

  // Tier seam line & numbered tier marks
  const tierY = bl.y + padH + (bl.h - padH) * 0.45;
  c.strokeStyle = 'rgba(84, 48, 22, 0.55)';
  c.lineWidth = 1.2;
  c.beginPath();
  c.moveTo(bl.x + 2, tierY);
  c.lineTo(bl.x + bl.w - 2, tierY);
  c.stroke();

  // Side hand-cutout slots
  const slotY = bl.y + bl.h * 0.56;
  roundBox(c, bl.x + 12, slotY - 1.5, 11, 3.6, 1.8, '#4a2c15', 1);
  roundBox(c, bl.x + bl.w - 23, slotY - 1.5, 11, 3.6, 1.8, '#4a2c15', 1);

  // Painted tier numbers near center-right
  c.fillStyle = '#5a361a';
  c.font = `800 6.5px ${PAINT_FONT}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('1', bl.x + bl.w - 30, bl.y + padH + (tierY - bl.y - padH) * 0.5 + 0.5);
  c.fillText('2', bl.x + bl.w - 30, tierY + (bl.y + bl.h - tierY) * 0.5);

  // Subtle chalk scuffs on top leather pad & oak face
  c.fillStyle = 'rgba(252, 249, 238, 0.36)';
  for (let i = 0; i < 4; i++) {
    const sx = bl.x + 16 + wear(bl.x + i * 13) * (bl.w - 34);
    const sy = i < 2 ? bl.y + 1.5 : bl.y + padH + 2 + wear(bl.y + i * 9) * 3;
    c.fillRect(sx, sy, 6 + wear(i * 5) * 7, 1.4);
  }

  // Corner iron rivets
  const midY = bl.y + bl.h * 0.65;
  disc(c, bl.x + 6, midY, 1.6, '#535b66', 0);
  disc(c, bl.x + bl.w - 6, midY, 1.6, '#535b66', 0);
}

// ---------------------------------- ropes ----------------------------------

function drawRope(c: Ctx, r: Rope): void {
  const tipH = 12;
  const shaftTop = r.topY + tipH;
  const shaftLen = r.botY - shaftTop;

  if (shaftLen > 0) {
    // Rope core with dark ink edges
    box(c, r.x - 3, shaftTop, 6, shaftLen, '#a8743e', 1.6);

    // Alternating braided hemp highlight chevrons
    c.fillStyle = '#f0d39c';
    for (let y = r.botY - 6; y > shaftTop + 2; y -= 10) {
      const alt = (((r.botY - y) / 10) | 0) % 2;
      c.fillRect(r.x - 2 + alt * 2, y - 3, 2, 5);
    }
  }

  // Pointed triangular brass grapple tip at r.topY
  c.beginPath();
  c.moveTo(r.x, r.topY - 2);
  c.lineTo(r.x + 7.5, shaftTop + 1);
  c.lineTo(r.x + 3, shaftTop + 1);
  c.lineTo(r.x - 3, shaftTop + 1);
  c.lineTo(r.x - 7.5, shaftTop + 1);
  c.closePath();
  paint(c, BRASS, 1.8);

  // Brass tip specular highlight
  c.fillStyle = BRASS_LIGHT;
  c.beginPath();
  c.moveTo(r.x - 0.5, r.topY + 2);
  c.lineTo(r.x - 3.8, shaftTop - 1);
  c.lineTo(r.x - 0.5, shaftTop - 1);
  c.closePath();
  c.fill();
}

// ----------------------------- janitor players -----------------------------

function drawJanitor(c: Ctx, p: PlayerState, phase: Phase, animTime: number, still: boolean): void {
  const overalls = p.id === 0 ? P1_BLUE : P2_GREEN;
  const overallsDark = p.id === 0 ? P1_BLUE_DARK : P2_GREEN_DARK;
  const capColor = p.id === 0 ? P1_CAP : P2_CAP;
  const celebrating = phase === 'level_clear' || phase === 'victory';
  const wincing = phase === 'hit_pause';
  const dizzy = phase === 'game_over';

  // Ground contact shadow
  c.fillStyle = 'rgba(35, 30, 36, 0.25)';
  c.beginPath();
  c.ellipse(p.x, FLOOR_Y + 2, PLAYER_HALF_W + 2, 4.5, 0, 0, TAU);
  c.fill();

  const moving = Math.abs(p.vx) > 1;
  const stride = moving && !still ? Math.sin(p.walkPhase * 2.2) : 0;
  const bob = moving && !still ? Math.abs(Math.sin(p.walkPhase * 2.2)) * 1.6 : 0;

  c.save();
  c.translate(p.x, FLOOR_Y - bob);

  // Blink gently during invulnerability (steady outline if reducedMotion)
  if (p.invulnT > 0) {
    if (still) {
      c.strokeStyle = '#fff9d6';
      c.lineWidth = 4;
      c.beginPath();
      c.ellipse(0, -PLAYER_H * 0.5, PLAYER_HALF_W + 4, PLAYER_H * 0.54, 0, 0, TAU);
      c.stroke();
    } else {
      c.globalAlpha = Math.floor(animTime * 16) % 2 === 0 ? 0.42 : 0.92;
    }
  }

  // Work boots stepping cleanly with walkPhase
  const leftFootX = -6 + stride * 4.5;
  const rightFootX = 6 - stride * 4.5;
  const leftLift = moving && !still ? Math.max(0, -stride) * 2.5 : 0;
  const rightLift = moving && !still ? Math.max(0, stride) * 2.5 : 0;

  roundBox(c, leftFootX - 5, -7 - leftLift, 10, 7, 2.5, '#382c26', 1.8);
  roundBox(c, rightFootX - 5, -7 - rightLift, 10, 7, 2.5, '#382c26', 1.8);

  // Overalls legs
  box(c, -8.5 + stride * 2, -16, 7, 10, overallsDark, 1.8);
  box(c, 1.5 - stride * 2, -16, 7, 10, overalls, 1.8);

  // Cream work shirt torso
  roundBox(c, -10.5, -30, 21, 16, 4, SHIRT_CREAM, 1.8);

  // Denim overalls bib & straps
  box(c, -8.5, -26, 17, 12, overalls, 1.8);
  box(c, -7.5, -30, 3.2, 5, overallsDark, 1.4);
  box(c, 4.3, -30, 3.2, 5, overallsDark, 1.4);

  // Brass buttons & belt buckle
  disc(c, -5.9, -24.5, 1.4, BRASS, 0);
  disc(c, 5.9, -24.5, 1.4, BRASS, 0);
  box(c, -2.5, -18, 5, 3, BRASS, 1);

  // Arms: lift upward holding rope coil when shootAnimT > 0 or celebrating
  const shooting = p.shootAnimT > 0;
  const armsUp = shooting || celebrating;
  c.lineWidth = 4.2;
  c.lineCap = 'round';
  if (armsUp) {
    const armY = celebrating ? -41 : -37;
    const armX = celebrating ? 7 : 5;
    c.strokeStyle = INK;
    c.beginPath();
    c.moveTo(-9, -26);
    c.lineTo(-armX, armY);
    c.moveTo(9, -26);
    c.lineTo(armX, armY);
    c.stroke();
    c.strokeStyle = SHIRT_CREAM;
    c.lineWidth = 2.4;
    c.stroke();
    disc(c, -armX, armY - 1, 2.8, '#f7c9a6', 1.4);
    disc(c, armX, armY - 1, 2.8, '#f7c9a6', 1.4);

    if (shooting) {
      // Braided hemp rope coil held in hand
      const coilX = p.facing * 5;
      const coilY = -39;
      roundBox(c, coilX - 4.2, coilY - 2.6, 8.4, 5.2, 2.4, '#a8743e', 1.4);
      c.strokeStyle = '#f0d39c';
      c.lineWidth = 1.2;
      c.beginPath();
      c.moveTo(coilX - 2, coilY - 1.5);
      c.lineTo(coilX - 2, coilY + 1.5);
      c.moveTo(coilX + 1.2, coilY - 1.5);
      c.lineTo(coilX + 1.2, coilY + 1.5);
      c.stroke();
    }
  } else {
    c.strokeStyle = INK;
    c.beginPath();
    c.moveTo(-10, -26);
    c.lineTo(-12, -17);
    c.moveTo(10, -26);
    c.lineTo(12, -17);
    c.stroke();
    c.strokeStyle = SHIRT_CREAM;
    c.lineWidth = 2.4;
    c.stroke();
    disc(c, -12, -16, 2.7, '#f7c9a6', 1.4);
    disc(c, 12, -16, 2.7, '#f7c9a6', 1.4);
  }
  c.lineCap = 'butt';

  // Head & rosy cheeks
  disc(c, 0, -37, 8.6, '#f7c9a6', 1.8);
  c.fillStyle = 'rgba(229, 108, 104, 0.45)';
  c.beginPath();
  c.arc(-4.5, -34.5, 2.1, 0, TAU);
  c.arc(4.5, -34.5, 2.1, 0, TAU);
  c.fill();

  // Facial expression based on game phase
  const lookX = p.facing * 0.9;
  if (wincing) {
    // Tightly pinched >< wincing eyes & tense mouth + sweat drop
    c.strokeStyle = INK;
    c.lineWidth = 1.4;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(-4.6, -38.4);
    c.lineTo(-2.1, -37.2);
    c.lineTo(-4.6, -36.0);
    c.moveTo(4.6, -38.4);
    c.lineTo(2.1, -37.2);
    c.lineTo(4.6, -36.0);
    c.moveTo(-2.6, -33.6);
    c.lineTo(-1, -34.4);
    c.lineTo(1, -33.6);
    c.lineTo(2.6, -34.4);
    c.stroke();
    c.lineCap = 'butt';
    disc(c, 7.2, -39, 1.5, '#7cc8f0', 0.8);
  } else if (dizzy) {
    // Dizzy / tired x eyes & flat mouth
    c.strokeStyle = INK;
    c.lineWidth = 1.3;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(-4.2, -38.3);
    c.lineTo(-1.8, -35.9);
    c.moveTo(-1.8, -38.3);
    c.lineTo(-4.2, -35.9);
    c.moveTo(1.8, -38.3);
    c.lineTo(4.2, -35.9);
    c.moveTo(4.2, -38.3);
    c.lineTo(1.8, -35.9);
    c.moveTo(-2.4, -33.8);
    c.quadraticCurveTo(0, -34.8, 2.4, -33.8);
    c.stroke();
    c.lineCap = 'butt';
  } else if (celebrating) {
    // Happy curved ^ ^ eyes & big grin
    c.strokeStyle = INK;
    c.lineWidth = 1.4;
    c.lineCap = 'round';
    c.beginPath();
    c.arc(-3, -36.4, 2, Math.PI * 1.1, Math.PI * 1.9);
    c.stroke();
    c.beginPath();
    c.arc(3, -36.4, 2, Math.PI * 1.1, Math.PI * 1.9);
    c.stroke();
    c.beginPath();
    c.arc(0, -34.6, 3.1, 0.08 * Math.PI, 0.92 * Math.PI);
    c.closePath();
    paint(c, '#ffffff', 1.2);
    c.lineCap = 'butt';
  } else {
    // Eyes looking upward toward the bouncing balls
    disc(c, -3.1 + lookX, -37.2, 2.1, '#ffffff', 1.1);
    disc(c, 3.1 + lookX, -37.2, 2.1, '#ffffff', 1.1);
    disc(c, -3.1 + lookX, -38.0, 1.05, INK, 0);
    disc(c, 3.1 + lookX, -38.0, 1.05, INK, 0);

    // Cheerful smile
    c.strokeStyle = INK;
    c.lineWidth = 1.4;
    c.lineCap = 'round';
    c.beginPath();
    c.arc(0, -34.5, 2.6, 0.15 * Math.PI, 0.85 * Math.PI);
    c.stroke();
    c.lineCap = 'butt';
  }

  // Billed janitor cap
  c.beginPath();
  c.arc(0, -40.5, 8.6, Math.PI, 0);
  c.closePath();
  paint(c, capColor, 1.8);
  // Visor bill facing p.facing
  const dir = p.facing;
  box(c, dir > 0 ? -4 : -11.5, -42, 15.5, 3.2, capColor, 1.6);

  // Translucent padded shield halo
  if (p.shield) {
    c.globalAlpha = 1;
    c.fillStyle = 'rgba(116, 198, 240, 0.24)';
    c.beginPath();
    c.ellipse(0, -25, 20, 27, 0, 0, TAU);
    c.fill();
    c.setLineDash(DASH_SHIELD);
    c.strokeStyle = '#6cbbe6';
    c.lineWidth = 2.2;
    c.stroke();
    c.setLineDash(DASH_NONE);
    c.strokeStyle = '#ffffff';
    c.lineWidth = 1.4;
    c.beginPath();
    c.arc(-7, -36, 9, Math.PI * 1.08, Math.PI * 1.45);
    c.stroke();
  }

  // Brass x2 badge hover when double-rope is active
  if (p.doubleT > 0) {
    c.globalAlpha = 1;
    const hoverY = -59 + (still ? 0 : Math.sin(animTime * 6) * 2);
    roundBox(c, -12, hoverY - 8, 24, 15, 5, BRASS, 1.6);
    c.fillStyle = INK;
    c.font = `800 10px ${PAINT_FONT}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('x2', 0, hoverY);
  }

  c.restore();
}

// ---------------------------------- balls ----------------------------------

function drawBall(c: Ctx, b: Ball, still: boolean): void {
  const r = BALL_SIZES[b.size].radius;
  const fill = BALL_COLORS[b.size];
  const shade = BALL_SHADE[b.size];
  const rim = BALL_RIM[b.size];

  // Floor shadow directly beneath ball
  const alt = Math.max(0, FLOOR_Y - r - b.y);
  const scale = Math.max(0.28, 1 - alt / 380);
  c.save();
  c.globalAlpha = 0.26 * scale;
  c.fillStyle = INK;
  c.beginPath();
  c.ellipse(b.x, FLOOR_Y + 2.5, r * (0.85 * scale + 0.15), Math.max(3, r * 0.22 * scale), 0, 0, TAU);
  c.fill();
  c.restore();

  // Gentle brief floor-impact squash near FLOOR_Y (!still only)
  const squash = !still && alt < 8 ? (1 - alt / 8) * 0.14 : 0;

  c.save();
  c.translate(b.x, b.y + r * squash * 0.85);
  if (squash > 0) c.scale(1 + squash, 1 - squash);

  // Molded rubber fill + crescent shade clipped to ball circle
  c.save();
  c.beginPath();
  c.arc(0, 0, r, 0, TAU);
  c.fillStyle = fill;
  c.fill();
  c.clip();

  // Lower-right shade crescent
  c.fillStyle = shade;
  c.beginPath();
  c.arc(r * 0.18, r * 0.22, r * 1.02, 0, TAU);
  c.fill();

  c.fillStyle = fill;
  c.beginPath();
  c.arc(-r * 0.14, -r * 0.18, r * 0.94, 0, TAU);
  c.fill();

  // Rotating molded rubber seam stripes, grip stippling & valve dimple
  c.save();
  c.rotate(b.rot);
  c.strokeStyle = shade;
  c.lineWidth = Math.max(1.4, r * 0.065);
  c.beginPath();
  c.arc(-r * 0.52, 0, r * 0.72, -0.95, 0.95);
  c.stroke();
  c.beginPath();
  c.arc(r * 0.52, 0, r * 0.72, Math.PI - 0.95, Math.PI + 0.95);
  c.stroke();

  // Subtle stippled playground-ball grip dots
  if (r >= 18) {
    c.fillStyle = shade;
    c.globalAlpha = 0.45;
    const dotR = Math.max(1.0, r * 0.042);
    for (let d = 0; d < 8; d++) {
      const a = (d / 8) * TAU + 0.3;
      const dist = r * (d % 2 === 0 ? 0.54 : 0.32);
      c.beginPath();
      c.arc(Math.cos(a) * dist, Math.sin(a) * dist, dotR, 0, TAU);
      c.fill();
    }
    c.globalAlpha = 1;
  }

  // Tiny inflation valve dimple
  disc(c, 0, r * 0.42, Math.max(1.5, r * 0.075), shade, 0);
  c.restore();

  // Soft upper rim & glossy specular oval
  c.fillStyle = rim;
  c.globalAlpha = 0.38;
  c.beginPath();
  c.ellipse(-r * 0.26, -r * 0.34, r * 0.52, r * 0.28, -0.55, 0, TAU);
  c.fill();
  c.globalAlpha = 0.72;
  c.fillStyle = '#ffffff';
  c.beginPath();
  c.ellipse(-r * 0.33, -r * 0.39, r * 0.28, r * 0.13, -0.55, 0, TAU);
  c.fill();
  c.restore();

  // Crisp ink outline
  c.beginPath();
  c.arc(0, 0, r, 0, TAU);
  c.lineWidth = r >= 30 ? 2.4 : 2;
  c.strokeStyle = INK;
  c.stroke();

  c.restore();
}

// --------------------------------- pickups ---------------------------------

function drawPickup(c: Ctx, pk: Pickup, animTime: number, still: boolean): void {
  if (pk.y >= FLOOR_Y - 16 && pk.ttl < 1.5 && !still && Math.floor(animTime * 10) % 2 === 0) {
    return;
  }

  c.save();
  c.translate(pk.x, pk.y);

  // Brass-framed gym tag
  roundBox(c, -13, -13, 26, 26, 6, BRASS, 2);
  roundBox(c, -10, -10, 20, 20, 4, '#faf3de', 1.2);

  if (pk.kind === 'double') {
    // Two parallel golden upward grapple arrows
    c.strokeStyle = INK;
    c.lineWidth = 2.2;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(-4, 6);
    c.lineTo(-4, -5);
    c.moveTo(-6.5, -2.5);
    c.lineTo(-4, -6);
    c.lineTo(-1.5, -2.5);
    c.moveTo(4, 6);
    c.lineTo(4, -5);
    c.moveTo(1.5, -2.5);
    c.lineTo(4, -6);
    c.lineTo(6.5, -2.5);
    c.stroke();
    c.lineCap = 'butt';
  } else if (pk.kind === 'shield') {
    // Blue-cream padded shield badge
    c.beginPath();
    c.moveTo(0, -7);
    c.lineTo(6.5, -4.5);
    c.lineTo(5.5, 2.5);
    c.quadraticCurveTo(0, 7.5, 0, 7.5);
    c.quadraticCurveTo(0, 7.5, -5.5, 2.5);
    c.lineTo(-6.5, -4.5);
    c.closePath();
    paint(c, '#58a8db', 1.6);
    c.fillStyle = '#d6f0ff';
    c.fillRect(-3, -3.5, 3, 4);
  } else {
    // Silver-brass gym whistle
    c.beginPath();
    c.moveTo(-7, -2);
    c.lineTo(0, -2);
    c.arc(2.5, 1.5, 5, -Math.PI * 0.65, Math.PI * 1.15);
    c.lineTo(-7, 2);
    c.closePath();
    paint(c, '#b7c2cf', 1.6);
    disc(c, 2.5, 1.5, 1.8, '#626d7a', 0);
  }

  c.restore();
}

// -------------------------------- slow overlay -----------------------------

function drawSlowOverlay(c: Ctx, slowT: number): void {
  if (slowT <= 0) return;

  // Frosted-blue border tint along inner gym edge
  c.save();
  c.strokeStyle = 'rgba(110, 188, 232, 0.55)';
  c.lineWidth = 8;
  c.strokeRect(PLAY_LEFT + 4, CEIL_Y + 4, PLAY_RIGHT - PLAY_LEFT - 8, FLOOR_Y - CEIL_Y - 8);

  // Small slow-clock badge at top center
  const cx = WORLD_W * 0.5;
  roundBox(c, cx - 44, CEIL_Y + 8, 88, 22, 11, '#e8f6ff', 1.8);
  disc(c, cx - 26, CEIL_Y + 19, 6, '#58a8db', 1.3);
  c.strokeStyle = INK;
  c.lineWidth = 1.4;
  c.beginPath();
  c.moveTo(cx - 26, CEIL_Y + 19);
  c.lineTo(cx - 26, CEIL_Y + 15.5);
  c.moveTo(cx - 26, CEIL_Y + 19);
  c.lineTo(cx - 23.5, CEIL_Y + 19);
  c.stroke();

  c.fillStyle = INK;
  c.font = `800 11px ${PAINT_FONT}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('SLOW ' + slowT.toFixed(1) + 's', cx + 10, CEIL_Y + 19.5);
  c.restore();
}

// ----------------------------------- fx ------------------------------------

function drawFx(c: Ctx, fx: Fx): void {
  // Expanding pop rings
  for (let i = 0; i < fx.rings.length; i++) {
    const r = fx.rings[i];
    if (r.life <= 0) continue;
    const t = 1 - r.life / r.maxLife;
    c.globalAlpha = Math.max(0, (1 - t) * 0.78);
    c.strokeStyle = r.color;
    c.lineWidth = 3 * (1 - t * 0.6);
    c.beginPath();
    c.arc(r.x, r.y, r.startR + t * 24, 0, TAU);
    c.stroke();
  }
  c.globalAlpha = 1;

  // Rubber pop confetti chips
  for (let i = 0; i < fx.chips.length; i++) {
    const ch = fx.chips[i];
    if (ch.life <= 0) continue;
    c.globalAlpha = Math.min(1, (ch.life / ch.maxLife) * 1.4);
    disc(c, ch.x, ch.y, ch.r, ch.color, 1.2);
  }
  c.globalAlpha = 1;

  // Rope clack sparks
  for (let i = 0; i < fx.sparks.length; i++) {
    const sp = fx.sparks[i];
    if (sp.life <= 0) continue;
    c.globalAlpha = Math.min(1, (sp.life / sp.maxLife) * 1.5);
    c.save();
    c.translate(sp.x, sp.y);
    c.rotate(sp.rot);
    c.strokeStyle = INK;
    c.lineWidth = 3.5;
    c.beginPath();
    c.moveTo(-3.5, 0);
    c.lineTo(4.5, 0);
    c.stroke();
    c.strokeStyle = BRASS_LIGHT;
    c.lineWidth = 1.8;
    c.beginPath();
    c.moveTo(-3, 0);
    c.lineTo(4, 0);
    c.stroke();
    c.restore();
  }
  c.globalAlpha = 1;

  // Floating ink-outlined score & pickup labels
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = `800 18px ${PAINT_FONT}`;
  for (let i = 0; i < fx.labels.length; i++) {
    const l = fx.labels[i];
    if (l.life <= 0) continue;
    const x = Math.max(64, Math.min(WORLD_W - 64, l.x));
    const y = Math.max(46, l.y);
    c.globalAlpha = Math.min(1, (l.life / l.maxLife) * 2.2);
    c.lineWidth = 4.5;
    c.strokeStyle = INK;
    c.strokeText(l.text, x, y);
    c.fillStyle = l.color;
    c.fillText(l.text, x, y);
  }
  c.globalAlpha = 1;
}

// -------------------------------- public API -------------------------------

export function drawScene(c: Ctx, s: GymPopState, fx: Fx, still: boolean): void {
  c.lineJoin = 'round';
  c.textBaseline = 'alphabetic';

  drawCeilingAndWalls(c, s.animTime, still);
  drawFloor(c);

  for (let i = 0; i < MAX_BLOCKS; i++) {
    if (s.blocks[i].active) drawBlock(c, s.blocks[i]);
  }

  for (let i = 0; i < MAX_ROPES; i++) {
    if (s.ropes[i].active) drawRope(c, s.ropes[i]);
  }

  for (let i = 0; i < MAX_PICKUPS; i++) {
    if (s.pickups[i].active) drawPickup(c, s.pickups[i], s.animTime, still);
  }

  for (let i = 0; i < 2; i++) {
    if (s.players[i].active) drawJanitor(c, s.players[i], s.phase, s.animTime, still);
  }

  for (let i = 0; i < MAX_BALLS; i++) {
    if (s.balls[i].active) drawBall(c, s.balls[i], still);
  }

  drawSlowOverlay(c, s.slowT);
  drawFx(c, fx);
}
