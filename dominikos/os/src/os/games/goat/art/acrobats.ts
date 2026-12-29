// Canvas art and hit polygons for the three acrobatic Desktop Zoo animals:
// grass snake (ground + window perimeter crawl), songbird (acorn cap), and sloth (hang + leaf float).
import { snakePerimeterPoint, type Mode } from '../core';
import { SPECIES, type CoatPalette } from '../species';
import { drawEye, INK, LINE, shape, strokeOnly, type Ctx, type HitPoly, type Look } from './shared';

type Pt = readonly [number, number];

function clamp(v: number, a: number, b: number): number {
  return Math.min(b, Math.max(a, v));
}

function bowTie(ctx: Ctx, x: number, y: number, angle: number, color: string, scale = 1): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);
  shape(ctx, color, () => {
    ctx.moveTo(0, 0);
    ctx.lineTo(-3.8, -2.5);
    ctx.quadraticCurveTo(-4.4, 0, -3.8, 2.5);
    ctx.closePath();
    ctx.moveTo(0, 0);
    ctx.lineTo(3.8, -2.5);
    ctx.quadraticCurveTo(4.4, 0, 3.8, 2.5);
    ctx.closePath();
  }, 1.1);
  shape(ctx, color, () => {
    ctx.ellipse(0, 0, 1.35, 1.5, 0, 0, Math.PI * 2);
  }, 1.0);
  ctx.restore();
}

function snakeHead(
  ctx: Ctx,
  x: number,
  y: number,
  angle: number,
  coat: CoatPalette,
  shut: boolean,
  tongue = 0,
  flipY = 1,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(1, flipY);

  // forked tongue flicking out from snout
  if (tongue > 0.12) {
    const len = 2.5 + tongue * 5.2;
    strokeOnly(ctx, () => {
      ctx.moveTo(5.2, 0.5);
      ctx.lineTo(5.2 + len * 0.65, 0.5);
      ctx.lineTo(5.2 + len, -1.1);
      ctx.moveTo(5.2 + len * 0.65, 0.5);
      ctx.lineTo(5.2 + len, 2.0);
    }, 1.0, '#c93a32');
  }

  // oval head with pale chin
  shape(ctx, coat.coat, () => {
    ctx.moveTo(-4.2, -2.8);
    ctx.bezierCurveTo(-1.2, -4.6, 5.4, -3.4, 6.2, 0.2);
    ctx.bezierCurveTo(5.8, 3.6, -1.0, 4.4, -4.2, 2.8);
    ctx.bezierCurveTo(-5.4, 1.2, -5.4, -1.2, -4.2, -2.8);
    ctx.closePath();
  });

  // warm pale jaw highlight
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-4.2, -2.8);
  ctx.bezierCurveTo(-1.2, -4.6, 5.4, -3.4, 6.2, 0.2);
  ctx.bezierCurveTo(5.8, 3.6, -1.0, 4.4, -4.2, 2.8);
  ctx.closePath();
  ctx.clip();
  shape(ctx, coat.patch, () => {
    ctx.ellipse(0.5, 3.0, 5.2, 2.1, 0, 0, Math.PI * 2);
  }, 0);
  ctx.restore();

  // re-stroke crisp head border over chin patch
  strokeOnly(ctx, () => {
    ctx.moveTo(-4.2, -2.8);
    ctx.bezierCurveTo(-1.2, -4.6, 5.4, -3.4, 6.2, 0.2);
    ctx.bezierCurveTo(5.8, 3.6, -1.0, 4.4, -4.2, 2.8);
    ctx.bezierCurveTo(-5.4, 1.2, -5.4, -1.2, -4.2, -2.8);
    ctx.closePath();
  });

  // warm amber eye and subtle nostril
  drawEye(ctx, 1.2, -1.1, shut, 1.25, '#eab23d');
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc(4.3, -0.5, 0.55, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function traceSmoothCurve(ctx: Ctx, pts: readonly Pt[], closed: boolean): void {
  if (pts.length < 2) return;
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i][0] + pts[i + 1][0]) * 0.5;
    const my = (pts[i][1] + pts[i + 1][1]) * 0.5;
    ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last[0], last[1]);
  if (closed) ctx.closePath();
}

/** Smooth tapered ribbon body with cream belly rim and dorsal saddle spots. */
function snakeRibbon(
  ctx: Ctx,
  spine: readonly Pt[],
  radii: readonly number[],
  coat: CoatPalette,
): void {
  const n = spine.length;
  const top: Pt[] = [];
  const bot: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = spine[Math.max(0, i - 1)];
    const p1 = spine[Math.min(n - 1, i + 1)];
    const dx = p1[0] - p0[0];
    const dy = p1[1] - p0[1];
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const r = radii[i];
    // (nx, ny) points downward for +x spine, so upper edge subtracts normal
    top.push([spine[i][0] - nx * r, spine[i][1] - ny * r]);
    bot.push([spine[i][0] + nx * r, spine[i][1] + ny * r]);
  }

  const outlinePath = () => {
    ctx.moveTo(top[0][0], top[0][1]);
    for (let i = 1; i < n - 1; i++) {
      ctx.quadraticCurveTo(
        top[i][0],
        top[i][1],
        (top[i][0] + top[i + 1][0]) * 0.5,
        (top[i][1] + top[i + 1][1]) * 0.5,
      );
    }
    ctx.lineTo(top[n - 1][0], top[n - 1][1]);
    ctx.lineTo(bot[n - 1][0], bot[n - 1][1]);
    for (let i = n - 2; i >= 1; i--) {
      ctx.quadraticCurveTo(
        bot[i][0],
        bot[i][1],
        (bot[i][0] + bot[i - 1][0]) * 0.5,
        (bot[i][1] + bot[i - 1][1]) * 0.5,
      );
    }
    ctx.lineTo(bot[0][0], bot[0][1]);
    ctx.closePath();
  };

  ctx.save();
  ctx.beginPath();
  outlinePath();
  ctx.fillStyle = coat.coat;
  ctx.fill();
  ctx.clip();

  // cream belly rim along the lower edge
  ctx.beginPath();
  traceSmoothCurve(ctx, bot, false);
  ctx.lineWidth = 3.8;
  ctx.strokeStyle = coat.patch;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();

  // darker dorsal saddle markings along the upper curve
  for (let i = 2; i < n - 2; i += 2) {
    const p0 = spine[Math.max(0, i - 1)];
    const p1 = spine[Math.min(n - 1, i + 1)];
    const ang = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]);
    const sx = spine[i][0] * 0.35 + top[i][0] * 0.65;
    const sy = spine[i][1] * 0.35 + top[i][1] * 0.65;
    shape(ctx, coat.shade, () => {
      ctx.ellipse(sx, sy, 2.4, 1.8, ang, 0, Math.PI * 2);
    }, 0);
  }
  ctx.restore();

  strokeOnly(ctx, outlinePath, LINE);
}

interface CrawlPoint {
  px: number;
  py: number;
  nx: number;
  ny: number;
}

function crawlSpine(look: Look): CrawlPoint[] {
  const crawl = look.crawl!;
  const ox = look.x ?? 0;
  const oy = look.y ?? 0;
  const n = 13;
  const pts: CrawlPoint[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const offset = crawl.cw * (-28 + t * 56);
    const sp = snakePerimeterPoint(crawl, crawl.s + offset);
    const wave = Math.sin(look.phase * 5 - t * 8.5) * 1.1;
    const dist = 4.2 + wave;
    pts.push({
      px: sp.x + sp.nx * dist - ox,
      py: sp.y + sp.ny * dist - oy,
      nx: sp.nx,
      ny: sp.ny,
    });
  }
  return pts;
}

function drawCrawlSnake(ctx: Ctx, look: Look, coat: CoatPalette): void {
  const pts = crawlSpine(look);
  const n = pts.length;
  const radii = [0.7, 1.5, 2.3, 3.0, 3.5, 3.7, 3.7, 3.7, 3.7, 3.6, 3.4, 3.2, 3.0];

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // thick brown-ink under-stroke for seamless corners
  for (let i = 0; i < n - 1; i++) {
    const d = (radii[i] + radii[i + 1]) + LINE * 2;
    ctx.beginPath();
    ctx.moveTo(pts[i].px, pts[i].py);
    ctx.lineTo(pts[i + 1].px, pts[i + 1].py);
    ctx.lineWidth = d;
    ctx.strokeStyle = INK;
    ctx.stroke();
  }

  // warm coat fill over the ink under-stroke
  for (let i = 0; i < n - 1; i++) {
    const d = radii[i] + radii[i + 1];
    ctx.beginPath();
    ctx.moveTo(pts[i].px, pts[i].py);
    ctx.lineTo(pts[i + 1].px, pts[i + 1].py);
    ctx.lineWidth = d;
    ctx.strokeStyle = coat.coat;
    ctx.stroke();
  }

  // little dorsal spots on outward side
  for (const idx of [3, 5, 7, 9]) {
    const p = pts[idx];
    const ang = Math.atan2(pts[idx + 1].py - pts[idx - 1].py, pts[idx + 1].px - pts[idx - 1].px);
    shape(ctx, coat.shade, () => {
      ctx.ellipse(p.px + p.nx * 0.9, p.py + p.ny * 0.9, 2.0, 1.3, ang, 0, Math.PI * 2);
    }, 0);
  }

  // bow tie near segment 10
  const neckAngle = Math.atan2(pts[11].py - pts[9].py, pts[11].px - pts[9].px);
  bowTie(ctx, pts[10].px, pts[10].py, neckAngle + Math.PI * 0.5, coat.accent ?? '#c93a32', 0.95);

  // head at final segment rotated along head tangent, outward side kept upright
  const headAngle = Math.atan2(pts[12].py - pts[11].py, pts[12].px - pts[11].px);
  const hx = pts[12].px + Math.cos(headAngle) * 2.2;
  const hy = pts[12].py + Math.sin(headAngle) * 2.2;
  const cw = look.crawl?.cw ?? 1;
  snakeHead(ctx, hx, hy, headAngle, coat, look.shut, 0, cw);
}

function drawSleepSnake(ctx: Ctx, coat: CoatPalette): void {
  // outer base coil resting flat on y = 0
  shape(ctx, coat.coat, () => {
    ctx.moveTo(-13, -3.5);
    ctx.bezierCurveTo(-13, -8.5, 13, -8.5, 13, -3.5);
    ctx.bezierCurveTo(13, 0, -13, 0, -13, -3.5);
    ctx.closePath();
  });
  // belly rim on outer coil
  strokeOnly(ctx, () => {
    ctx.moveTo(-10, -1.6);
    ctx.quadraticCurveTo(0, -0.8, 10, -1.6);
  }, 1.8, coat.patch);
  strokeOnly(ctx, () => {
    ctx.moveTo(-13, -3.5);
    ctx.bezierCurveTo(-13, -8.5, 13, -8.5, 13, -3.5);
    ctx.bezierCurveTo(13, 0, -13, 0, -13, -3.5);
    ctx.closePath();
  });
  // cute tucked tail tip peeking on left
  shape(ctx, coat.coat, () => {
    ctx.moveTo(-11, -2.5);
    ctx.quadraticCurveTo(-15.5, -2.2, -14.8, -0.5);
    ctx.quadraticCurveTo(-12.5, 0, -10.5, -0.8);
    ctx.closePath();
  }, 1.3);

  // second inner coil stacked neatly on top
  shape(ctx, coat.coat, () => {
    ctx.ellipse(0, -8.2, 9.6, 3.8, 0, 0, Math.PI * 2);
  });
  shape(ctx, coat.shade, () => {
    ctx.ellipse(-4.5, -9.8, 2.2, 1.3, -0.2, 0, Math.PI * 2);
  }, 0);
  shape(ctx, coat.shade, () => {
    ctx.ellipse(1.5, -10.3, 2.2, 1.3, 0.1, 0, Math.PI * 2);
  }, 0);

  // bow tie visible right behind the resting head
  bowTie(ctx, -1.2, -11.2, 0.9, coat.accent ?? '#c93a32', 0.92);
  // head resting calmly on top of coil with eyes shut
  snakeHead(ctx, 4.6, -11.5, 0.12, coat, true, 0);
}

export function drawSnake(ctx: Ctx, look: Look): void {
  const coat = look.coat ?? SPECIES.snake.coats[0];
  if (look.mode === 'crawl' && look.crawl && look.x !== undefined && look.y !== undefined) {
    drawCrawlSnake(ctx, look, coat);
    return;
  }
  if (look.mode === 'sleep') {
    drawSleepSnake(ctx, coat);
    return;
  }

  const accent = coat.accent ?? '#c93a32';
  const n = 13;
  const spine: Pt[] = [];
  const radii: number[] = [];

  if (look.mode === 'held') {
    // hanging S-curve ribbon from neck down to tail
    const sway = Math.sin(look.phase * 5);
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const x = Math.sin(t * Math.PI * 2.2 + look.phase * 3.5) * (6.5 - t * 2.5) + t * 5 + sway * (1 - t) * 2;
      const y = 0 - t * 25;
      spine.push([x, y]);
      radii.push(t < 0.35 ? 0.6 + (t / 0.35) * 3.2 : 3.8 - (t - 0.35) * 0.9);
    }
    snakeRibbon(ctx, spine, radii, coat);
    const neck = spine[n - 2];
    const headPt = spine[n - 1];
    bowTie(ctx, neck[0], neck[1], 0.25, accent, 0.95);
    snakeHead(ctx, headPt[0] + 2.8, headPt[1] - 0.5, 0.15 + look.gaze * 0.4, coat, look.shut);
    return;
  }

  if (look.mode === 'fall') {
    // airborne wavy S-curve ribbon
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const x = -28 + t * 49;
      const y = -6.5 + Math.sin(t * Math.PI * 2.5 - look.phase * 9) * 5.2;
      spine.push([x, y]);
      radii.push(t < 0.3 ? 0.7 + (t / 0.3) * 3.3 : 4.0 - (t - 0.3) * 1.1);
    }
    snakeRibbon(ctx, spine, radii, coat);
    const headPt = spine[n - 1];
    bowTie(ctx, headPt[0] - 3.6, headPt[1] + 0.5, 1.35, accent, 0.95);
    snakeHead(ctx, headPt[0] + 2.4, headPt[1] - 0.4, -0.1, coat, look.shut);
    return;
  }

  // grounded poses: stand, walk, flick
  const walking = look.mode === 'walk';
  const flicking = look.mode === 'flick';
  const stride = look.phase * Math.PI * 2;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const r = t < 0.28 ? 0.65 + (t / 0.28) * 3.35 : 4.0 - Math.max(0, t - 0.65) * 2.1;
    const wave = walking
      ? Math.max(0, Math.sin(stride - t * Math.PI * 2.8)) * 3.2
      : Math.max(0, Math.sin(t * Math.PI * 2.2)) * 2.0;
    const neckLift = t > 0.72 ? ((t - 0.72) / 0.28) * (flicking ? 4.8 : 2.4) : 0;
    const x = -30 + t * 51 + (walking ? Math.sin(stride - t * 5) * 1.1 : 0);
    const y = -r - wave - neckLift;
    spine.push([x, y]);
    radii.push(r);
  }

  snakeRibbon(ctx, spine, radii, coat);
  const neck = spine[n - 1];
  const prev = spine[n - 2];
  const neckAngle = Math.atan2(neck[1] - prev[1], neck[0] - prev[0]);
  bowTie(ctx, neck[0] - 1.5, neck[1] + 0.3, neckAngle + Math.PI * 0.5, accent, 0.95);

  const headPitch = (flicking ? -0.16 : -0.04) + look.gaze * 0.5;
  const tongue = flicking ? Math.max(0, Math.sin(look.phase * 7)) : 0;
  snakeHead(ctx, neck[0] + 3.2, neck[1] - 0.8, headPitch, coat, look.shut, tongue);
}

export function snakeOutline(mode: Mode, look?: Look): HitPoly {
  if (mode === 'crawl' && look?.crawl && look.x !== undefined && look.y !== undefined) {
    const pts = crawlSpine(look);
    const cw = look.crawl.cw;
    const samples = [0, 3, 6, 9, 12];
    const outer: Pt[] = [];
    const inner: Pt[] = [];
    for (const idx of samples) {
      const p0 = pts[Math.max(0, idx - 1)];
      const p1 = pts[Math.min(pts.length - 1, idx + 1)];
      const dx = p1.px - p0.px;
      const dy = p1.py - p0.py;
      const len = Math.hypot(dx, dy) || 1;
      const ox = (dy / len) * cw;
      const oy = (-dx / len) * cw;
      outer.push([clamp(Math.round(pts[idx].px + ox * 6.5), -64, 64), clamp(Math.round(pts[idx].py + oy * 6.5), -64, 64)]);
      inner.unshift([clamp(Math.round(pts[idx].px - ox * 4.5), -64, 64), clamp(Math.round(pts[idx].py - oy * 4.5), -64, 64)]);
    }
    const h0 = pts[11];
    const h1 = pts[12];
    const hlen = Math.hypot(h1.px - h0.px, h1.py - h0.py) || 1;
    const tip: Pt = [
      clamp(Math.round(h1.px + ((h1.px - h0.px) / hlen) * 8), -64, 64),
      clamp(Math.round(h1.py + ((h1.py - h0.py) / hlen) * 8), -64, 64),
    ];
    return [...outer, tip, ...inner];
  }
  if (mode === 'sleep') {
    return [[-15, -6], [-10, -14], [4, -16], [14, -11], [14, 0], [-15, 0]];
  }
  if (mode === 'held') {
    return [[-12, -28], [15, -28], [15, -16], [6, 2], [-12, 2]];
  }
  if (mode === 'fall') {
    return [[-31, -16], [30, -16], [30, 2], [-31, 2]];
  }
  return [[-31, -9], [16, -11], [30, -13], [30, 1], [-31, 1]];
}

// ---------------------------------------------------------------- Bird (acorn cap)

function acornCap(ctx: Ctx, x: number, y: number, angle: number, color: string): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  // little stem
  strokeOnly(ctx, () => {
    ctx.moveTo(0, -3.5);
    ctx.quadraticCurveTo(0.8, -5.8, 2.0, -6.2);
  }, 1.4);
  // rounded acorn cap dome
  shape(ctx, color, () => {
    ctx.moveTo(-5.2, 0.5);
    ctx.bezierCurveTo(-5.2, -4.5, 5.2, -4.5, 5.2, 0.5);
    ctx.quadraticCurveTo(0, 1.8, -5.2, 0.5);
    ctx.closePath();
  }, 1.3);
  // subtle cross-ridge near the brim
  strokeOnly(ctx, () => {
    ctx.moveTo(-3.4, -0.6);
    ctx.quadraticCurveTo(0, 0.3, 3.4, -0.6);
  }, 0.9, INK);
  ctx.restore();
}

function birdHead(
  ctx: Ctx,
  x: number,
  y: number,
  angle: number,
  coat: CoatPalette,
  shut: boolean,
  beakOpen = 0,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  // golden beak
  shape(ctx, '#e6b13c', () => {
    ctx.moveTo(3.6, -1.6);
    ctx.lineTo(8.8, -0.4 - beakOpen * 0.6);
    ctx.lineTo(3.6, 0.4);
    ctx.closePath();
  }, 1.1);
  if (beakOpen > 0.1) {
    shape(ctx, '#d49a28', () => {
      ctx.moveTo(3.6, 0.2);
      ctx.lineTo(8.2, 0.6 + beakOpen);
      ctx.lineTo(3.6, 1.6);
      ctx.closePath();
    }, 1.0);
  }

  // round crown
  shape(ctx, coat.coat, () => {
    ctx.arc(0, 0, 5.2, 0, Math.PI * 2);
  });
  drawEye(ctx, 2.0, -0.7, shut, 1.35);
  acornCap(ctx, -0.4, -4.5, -0.18, coat.accent ?? '#8e5a32');
  ctx.restore();
}

function birdLegs(ctx: Ctx, yOffset = 0, spread = 0): void {
  for (const lx of [-2.2 - spread, 1.8 + spread]) {
    strokeOnly(ctx, () => {
      ctx.moveTo(lx, -5.5 + yOffset);
      ctx.lineTo(lx - 0.3, yOffset);
      ctx.moveTo(lx - 2.0, yOffset);
      ctx.lineTo(lx + 3.0, yOffset);
    }, 1.3);
  }
}

export function drawBird(ctx: Ctx, look: Look): void {
  const coat = look.coat ?? SPECIES.bird.coats[0];
  const mode = look.mode;

  if (mode === 'sleep') {
    // tiny toes tucked under puffed ball
    strokeOnly(ctx, () => {
      ctx.moveTo(-3, 0);
      ctx.lineTo(4, 0);
    }, 1.3);
    // perky tail stub
    shape(ctx, coat.shade, () => {
      ctx.moveTo(-8, -5);
      ctx.lineTo(-14.5, -7.5);
      ctx.lineTo(-13.5, -4);
      ctx.lineTo(-8, -2.5);
      ctx.closePath();
    }, 1.3);
    // puffed round feather ball
    const ballPath = () => {
      ctx.ellipse(-0.5, -7.2, 9.5, 7.2, 0, 0, Math.PI * 2);
    };
    ctx.save();
    ctx.beginPath();
    ballPath();
    ctx.fillStyle = coat.coat;
    ctx.fill();
    ctx.clip();
    shape(ctx, coat.patch, () => {
      ctx.ellipse(5.5, -5.2, 6.2, 5.2, 0, 0, Math.PI * 2);
    }, 0);
    ctx.restore();
    strokeOnly(ctx, ballPath);
    // tucked wing
    shape(ctx, coat.shade, () => {
      ctx.ellipse(-2.2, -7.2, 5.5, 3.3, -0.1, 0, Math.PI * 2);
    }, 1.2);
    // head tucked low, eyes shut, acorn cap visible
    birdHead(ctx, 3.6, -11.2, 0.22, coat, true);
    return;
  }

  if (mode === 'fly') {
    const flap = Math.sin(look.phase * 18);
    // far wing behind body
    shape(ctx, coat.shade, () => {
      ctx.moveTo(-1, -11);
      ctx.quadraticCurveTo(-5, -13 - flap * 11, -11, -11 - flap * 13);
      ctx.quadraticCurveTo(-4, -9 - flap * 5, 2, -10);
      ctx.closePath();
    }, 1.2);

    // tucked claws under belly
    strokeOnly(ctx, () => {
      ctx.moveTo(-2, -6);
      ctx.lineTo(-4.5, -4.2);
      ctx.moveTo(0.5, -6);
      ctx.lineTo(-1.8, -4.2);
    }, 1.2);

    // streamlined tail
    shape(ctx, coat.shade, () => {
      ctx.moveTo(-8, -10.5);
      ctx.lineTo(-17.5, -13.5);
      ctx.lineTo(-16.5, -9.2);
      ctx.lineTo(-8, -8.5);
      ctx.closePath();
    }, 1.3);

    // streamlined horizontal body
    const bodyPath = () => {
      ctx.ellipse(-0.5, -10, 9.2, 5.4, -0.08, 0, Math.PI * 2);
    };
    ctx.save();
    ctx.beginPath();
    bodyPath();
    ctx.fillStyle = coat.coat;
    ctx.fill();
    ctx.clip();
    shape(ctx, coat.patch, () => {
      ctx.ellipse(4.5, -7.5, 6.2, 3.8, -0.1, 0, Math.PI * 2);
    }, 0);
    ctx.restore();
    strokeOnly(ctx, bodyPath);

    birdHead(ctx, 6.2, -12.8, look.gaze * 0.4, coat, look.shut);

    // near wing sweeping wide
    shape(ctx, coat.coat, () => {
      ctx.moveTo(-2.5, -10.5);
      ctx.quadraticCurveTo(-3, -12 - flap * 12, -10.5, -10 - flap * 14);
      ctx.quadraticCurveTo(-5, -6.5 - flap * 4, 2, -8.8);
      ctx.closePath();
    }, 1.3);
    return;
  }

  // standing, ride, hop, peck, fall, held
  const hopY = mode === 'hop' ? -clamp(look.aux ?? 0, 0, 10) : mode === 'fall' ? -5 : 0;
  const peckTilt = mode === 'peck' ? 0.36 + Math.abs(Math.sin(look.phase * 14)) * 0.38 : 0;
  const tailBob = mode === 'stand' || mode === 'ride' ? Math.sin(look.phase * 3) * 0.07 : 0;
  const flutter = mode === 'hop' || mode === 'fall' || mode === 'held' ? Math.sin(look.phase * 16) * 0.25 : 0;

  ctx.save();
  ctx.translate(0, hopY);

  if (mode === 'held') {
    birdLegs(ctx, Math.sin(look.phase * 6) * 0.8, 0.8);
  } else if (mode === 'fall') {
    birdLegs(ctx, -1.5, 1.2);
  } else {
    birdLegs(ctx, 0, 0);
  }

  ctx.save();
  ctx.translate(0, -5);
  ctx.rotate(peckTilt + (mode === 'held' ? Math.sin(look.phase * 4) * 0.08 : 0));
  ctx.translate(0, 5);

  // perky tail feathers
  ctx.save();
  ctx.translate(-7.5, -8.5);
  ctx.rotate(tailBob);
  shape(ctx, coat.shade, () => {
    ctx.moveTo(0, 0);
    ctx.lineTo(-9.5, -6.2);
    ctx.lineTo(-8.2, -2.2);
    ctx.lineTo(-0.5, 2.2);
    ctx.closePath();
  }, 1.3);
  ctx.restore();

  // plump songbird body with warm breast patch
  const bodyPath = () => {
    ctx.moveTo(-8.5, -8.5);
    ctx.bezierCurveTo(-8.5, -15.5, 3.5, -16.5, 7.5, -11.5);
    ctx.bezierCurveTo(9.5, -7.2, 6.2, -4.0, -0.5, -4.0);
    ctx.bezierCurveTo(-6.2, -4.0, -8.5, -5.8, -8.5, -8.5);
    ctx.closePath();
  };
  ctx.save();
  ctx.beginPath();
  bodyPath();
  ctx.fillStyle = coat.coat;
  ctx.fill();
  ctx.clip();
  shape(ctx, coat.patch, () => {
    ctx.ellipse(4.8, -8.2, 5.4, 5.0, 0.2, 0, Math.PI * 2);
  }, 0);
  ctx.restore();
  strokeOnly(ctx, bodyPath);

  // folded (or fluttering) wing
  ctx.save();
  ctx.translate(1.5, -10.5);
  ctx.rotate(flutter);
  shape(ctx, coat.shade, () => {
    ctx.moveTo(0.8, -1.2);
    ctx.bezierCurveTo(-3.5, -2.2, -8.2, 0.8, -7.2, 3.2);
    ctx.bezierCurveTo(-4.2, 4.2, 1.2, 2.2, 0.8, -1.2);
    ctx.closePath();
  }, 1.25);
  ctx.restore();

  const beakOpen = mode === 'peck' ? Math.max(0, Math.sin(look.phase * 14)) * 1.4 : 0;
  const headTilt = mode === 'peck' ? 0.15 : look.gaze * 0.65;
  birdHead(ctx, 4.2, -14.8, headTilt, coat, look.shut, beakOpen);

  ctx.restore();
  ctx.restore();
}

export function birdOutline(mode: Mode): HitPoly {
  if (mode === 'fly') {
    return [[-16, -22], [14, -22], [14, -2], [-16, -2]];
  }
  if (mode === 'sleep') {
    return [[-13, -18], [11, -18], [11, 1], [-13, 1]];
  }
  if (mode === 'peck') {
    return [[-13, -20], [16, -15], [16, 1], [-10, 1]];
  }
  return [[-15, -23], [14, -23], [14, 1], [-15, 1]];
}

// ---------------------------------------------------------------- Sloth (mossy sprout + float leaf)

function slothSprout(ctx: Ctx, x: number, y: number, color: string): void {
  ctx.save();
  ctx.translate(x, y);
  strokeOnly(ctx, () => {
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(0.4, -2.8, 0.2, -4.2);
  }, 1.2);
  shape(ctx, color, () => {
    ctx.moveTo(0.2, -3.5);
    ctx.quadraticCurveTo(-3.8, -7.2, -5.0, -4.0);
    ctx.quadraticCurveTo(-2.5, -2.0, 0.2, -3.5);
    ctx.closePath();
  }, 1.1);
  shape(ctx, color, () => {
    ctx.moveTo(0.2, -3.8);
    ctx.quadraticCurveTo(4.0, -7.6, 5.2, -4.2);
    ctx.quadraticCurveTo(2.6, -2.0, 0.2, -3.8);
    ctx.closePath();
  }, 1.1);
  ctx.restore();
}

function slothClaws(ctx: Ctx, x: number, y: number, dirX: number, dirY: number, color: string): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.atan2(dirY, dirX));
  for (const off of [-1.8, 0, 1.8]) {
    shape(ctx, color, () => {
      ctx.moveTo(-0.5, off - 0.8);
      ctx.quadraticCurveTo(3.2, off - 1.2, 4.4, off + 1.4);
      ctx.quadraticCurveTo(1.8, off + 0.8, -0.5, off + 0.8);
      ctx.closePath();
    }, 0.9);
  }
  ctx.restore();
}

function slothLimb(
  ctx: Ctx,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  cx: number,
  cy: number,
  fill: string,
  clawColor: string,
  width = 5.4,
): void {
  const trace = () => {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(cx, cy, x1, y1);
  };
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  trace();
  ctx.strokeStyle = INK;
  ctx.lineWidth = width + LINE * 2;
  ctx.stroke();
  trace();
  ctx.strokeStyle = fill;
  ctx.lineWidth = width;
  ctx.stroke();
  slothClaws(ctx, x1, y1, x1 - cx, y1 - cy, clawColor);
}

function slothHead(
  ctx: Ctx,
  x: number,
  y: number,
  angle: number,
  coat: CoatPalette,
  shut: boolean,
  upsideDown = false,
): void {
  ctx.save();
  ctx.translate(x, y);
  if (upsideDown) ctx.scale(1, -1);
  ctx.rotate(angle);

  // rounded shaggy skull
  shape(ctx, coat.coat, () => {
    ctx.ellipse(0, 0, 9.2, 8.2, 0, 0, Math.PI * 2);
  });

  // pale cream mask face
  shape(ctx, coat.patch, () => {
    ctx.moveTo(-2.5, -3.8);
    ctx.bezierCurveTo(1.5, -6.2, 7.8, -4.8, 8.4, 0.2);
    ctx.bezierCurveTo(8.2, 5.2, 2.2, 6.4, -2.0, 4.4);
    ctx.bezierCurveTo(-4.2, 2.4, -4.2, -1.8, -2.5, -3.8);
    ctx.closePath();
  }, 0);

  // soft dark oval eye patches
  shape(ctx, coat.shade, () => {
    ctx.ellipse(2.2, -0.4, 2.6, 1.8, 0.35, 0, Math.PI * 2);
  }, 0);
  shape(ctx, coat.shade, () => {
    ctx.ellipse(6.8, -0.6, 2.0, 1.5, -0.25, 0, Math.PI * 2);
  }, 0);

  // bright eyes (or sleepy curved lids)
  drawEye(ctx, 2.6, -0.7, shut, 1.15);
  drawEye(ctx, 6.6, -0.8, shut, 1.0);

  // button nose and calm smile
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.ellipse(5.5, 1.1, 1.2, 0.85, 0, 0, Math.PI * 2);
  ctx.fill();
  strokeOnly(ctx, () => {
    ctx.moveTo(3.3, 2.8);
    ctx.quadraticCurveTo(5.3, 4.1, 7.2, 2.6);
  }, 1.0);

  // signature mossy leaf sprout tucked into head fur
  slothSprout(ctx, -1.2, -7.8, coat.accent ?? '#5d9e44');
  ctx.restore();
}

function drawHangSloth(ctx: Ctx, look: Look, coat: CoatPalette): void {
  const moving = (look.aux ?? 0) > 0;
  const stride = moving ? look.phase * Math.PI * 2 : 0;
  const sway = moving ? Math.sin(stride) * 1.6 : 0;
  const clawCol = coat.patch;

  const legFarX = -12 + (moving ? Math.sin(stride + Math.PI) * 5.2 : 0);
  const legFarY = moving ? Math.max(0, Math.cos(stride + Math.PI)) * 2.5 : 0;
  const armFarX = 11 + (moving ? Math.sin(stride) * 5.2 : 0);
  const armFarY = moving ? Math.max(0, Math.cos(stride)) * 2.5 : 0;

  // far limbs reaching up to y = 0
  slothLimb(ctx, -9 + sway, 16, legFarX, legFarY, -13 + sway, 8, coat.shade, clawCol, 5.0);
  slothLimb(ctx, 8 + sway, 15, armFarX, armFarY, 12 + sway, 8, coat.shade, clawCol, 5.0);

  // shaggy curved hammock torso hanging below y = 0 (lowest around y = 31)
  const bodyPath = () => {
    ctx.moveTo(-13 + sway, 14);
    ctx.bezierCurveTo(-14 + sway, 26, -6 + sway, 32, 1 + sway, 31.5);
    ctx.bezierCurveTo(8 + sway, 31, 13 + sway, 25, 11 + sway, 14);
    ctx.bezierCurveTo(6 + sway, 11, -6 + sway, 11, -13 + sway, 14);
    ctx.closePath();
  };
  ctx.save();
  ctx.beginPath();
  bodyPath();
  ctx.fillStyle = coat.coat;
  ctx.fill();
  ctx.clip();
  shape(ctx, coat.shade, () => {
    ctx.ellipse(sway, 30, 14, 6.5, 0, 0, Math.PI * 2);
  }, 0);
  ctx.restore();
  strokeOnly(ctx, bodyPath);

  // upside-down smiling face facing right
  slothHead(ctx, 11.5 + sway, 19.5, 0.14 - look.gaze * 0.45, coat, look.shut, true);

  // near limbs reaching up to grip y = 0
  const legNearX = -7 + (moving ? Math.sin(stride) * 5.2 : 0);
  const legNearY = moving ? Math.max(0, Math.cos(stride)) * 2.5 : 0;
  const armNearX = 15 + (moving ? Math.sin(stride + Math.PI) * 5.2 : 0);
  const armNearY = moving ? Math.max(0, Math.cos(stride + Math.PI)) * 2.5 : 0;
  slothLimb(ctx, -6 + sway, 18, legNearX, legNearY, -9 + sway, 9, coat.coat, clawCol, 5.2);
  slothLimb(ctx, 7 + sway, 17, armNearX, armNearY, 13 + sway, 9, coat.coat, clawCol, 5.2);
}

function drawFloatSloth(ctx: Ctx, look: Look, coat: CoatPalette): void {
  const sway = Math.sin(look.phase * 4) * 0.08;
  const leafCol = coat.accent ?? '#5d9e44';
  const clawCol = coat.patch;

  ctx.save();
  ctx.translate(0, -16);
  ctx.rotate(sway);
  ctx.translate(0, 16);

  // stem held between hands
  strokeOnly(ctx, () => {
    ctx.moveTo(0, -35);
    ctx.quadraticCurveTo(0.8, -28, 0.5, -21);
  }, 2.0, '#447632');

  // big tropical green ribbed leaf canopy above (y = -50..-28)
  const leafPath = () => {
    ctx.moveTo(-25, -31);
    ctx.bezierCurveTo(-22, -48, -6, -50, 0, -49.5);
    ctx.bezierCurveTo(6, -50, 22, -48, 25, -31);
    ctx.bezierCurveTo(16, -33.5, 6, -33, 0, -33.5);
    ctx.bezierCurveTo(-6, -33, -16, -33.5, -25, -31);
    ctx.closePath();
  };
  ctx.save();
  ctx.beginPath();
  leafPath();
  ctx.fillStyle = leafCol;
  ctx.fill();
  ctx.clip();
  // darker underside shade
  shape(ctx, '#447a32', () => {
    ctx.ellipse(0, -32.5, 25, 4.5, 0, 0, Math.PI * 2);
  }, 0);
  // curved leaf ribs
  for (const dir of [-1, 1]) {
    for (const [rx, ry] of [[8, -44], [15, -41], [21, -37]]) {
      strokeOnly(ctx, () => {
        ctx.moveTo(0, -37);
        ctx.quadraticCurveTo(dir * rx * 0.55, ry + 1, dir * rx, ry);
      }, 1.1, '#396728');
    }
  }
  ctx.restore();
  strokeOnly(ctx, leafPath);

  // far arm gripping stem
  slothLimb(ctx, 5, -18, 1.5, -25.5, 8, -23, coat.shade, clawCol, 4.8);

  // dangling legs
  slothLimb(ctx, -6, -7, -6.5, -1.5, -8, -4, coat.shade, clawCol, 4.8);
  slothLimb(ctx, 4, -7, 4.5, -1.5, 6, -4, coat.coat, clawCol, 5.0);

  // round sloth body hanging happily below leaf
  shape(ctx, coat.coat, () => {
    ctx.ellipse(-1, -13, 9.2, 8.2, 0, 0, Math.PI * 2);
  });

  slothHead(ctx, 3.2, -20.5, 0.05 + look.gaze * 0.4, coat, look.shut);

  // near arm gripping stem
  slothLimb(ctx, -6, -16, -0.5, -23.5, -8, -21, coat.coat, clawCol, 5.0);

  ctx.restore();
}

export function drawSloth(ctx: Ctx, look: Look): void {
  const coat = look.coat ?? SPECIES.sloth.coats[0];
  const mode = look.mode;
  const clawCol = coat.patch;

  if (mode === 'hang') {
    drawHangSloth(ctx, look, coat);
    return;
  }
  if (mode === 'float') {
    drawFloatSloth(ctx, look, coat);
    return;
  }

  if (mode === 'walk') {
    // very slow low belly-crawl pulling forward with long arms
    const stride = look.phase * Math.PI * 2;
    const armFar = Math.sin(stride + Math.PI) * 5.0;
    const armNear = Math.sin(stride) * 5.0;
    const legOff = Math.sin(stride) * 3.0;

    slothLimb(ctx, 5, -11, 16 + armFar, -1, 13, -8, coat.shade, clawCol, 4.8);
    slothLimb(ctx, -10, -7, -17 - legOff, -1, -15, -3, coat.shade, clawCol, 4.8);

    shape(ctx, coat.coat, () => {
      ctx.ellipse(-2, -8.5, 13, 7.2, 0.05, 0, Math.PI * 2);
    });
    slothHead(ctx, 10, -13.2, 0.08 + look.gaze * 0.4, coat, look.shut);

    slothLimb(ctx, -6, -6, -12 + legOff, -1, -11, -2.5, coat.coat, clawCol, 5.0);
    slothLimb(ctx, 4, -10, 14 + armNear, -1, 11, -6, coat.coat, clawCol, 5.0);
    return;
  }

  if (mode === 'sleep') {
    // curled snoozing sloth ball on y = 0
    shape(ctx, coat.coat, () => {
      ctx.ellipse(-1, -10, 13, 9.5, 0, 0, Math.PI * 2);
    });
    shape(ctx, coat.shade, () => {
      ctx.ellipse(-6, -9, 6.5, 6.5, 0, 0, Math.PI * 2);
    }, 0);
    slothHead(ctx, 4.5, -11.5, 0.28, coat, true);
    slothLimb(ctx, -5, -10, 6, -2.5, -2, -2, coat.coat, clawCol, 5.0);
    return;
  }

  if (mode === 'climb') {
    const reach = Math.sin(look.phase * Math.PI * 2);
    slothLimb(ctx, 5, -21, 9, -31 + reach * 3.5, 9, -27, coat.shade, clawCol, 4.8);
    slothLimb(ctx, -5, -8, -8, -1.5 - reach * 2, -8, -4, coat.shade, clawCol, 4.8);
    shape(ctx, coat.coat, () => {
      ctx.ellipse(-1, -14, 9.5, 10.5, -0.08, 0, Math.PI * 2);
    });
    slothHead(ctx, 3, -24.5, -0.18, coat, look.shut);
    slothLimb(ctx, -3, -7, 3, -1 + reach * 2, 1, -3, coat.coat, clawCol, 5.0);
    slothLimb(ctx, -2, -19, 6, -32 - reach * 3.5, 2, -28, coat.coat, clawCol, 5.0);
    return;
  }

  if (mode === 'held' || mode === 'fall') {
    const dangle = Math.sin(look.phase * 5) * 2.2;
    const spread = mode === 'fall' ? 6 : 0;
    slothLimb(ctx, 6, -20, 12 + spread, -10 - spread + dangle, 11, -16, coat.shade, clawCol, 4.8);
    slothLimb(ctx, -6, -9, -9 - spread, -1 + dangle, -9, -5, coat.shade, clawCol, 4.8);
    shape(ctx, coat.coat, () => {
      ctx.ellipse(-1, -15, 9.5, 10, 0, 0, Math.PI * 2);
    });
    slothHead(ctx, 2.5, -25.5, mode === 'fall' ? -0.15 : 0.05 + dangle * 0.03, coat, look.shut);
    slothLimb(ctx, 2, -8, 6 + spread, -1 - dangle, 5, -4, coat.coat, clawCol, 5.0);
    slothLimb(ctx, -6, -19, -12 - spread, -9 - spread - dangle, -10, -14, coat.coat, clawCol, 5.0);
    return;
  }

  // seated teddy-bear sloth for 'sit' and 'stand'
  slothLimb(ctx, 5, -18, 9, -2, 10, -10, coat.shade, clawCol, 4.8);
  slothLimb(ctx, -7, -6, -13, -1.2, -12, -3, coat.shade, clawCol, 4.8);

  shape(ctx, coat.coat, () => {
    ctx.ellipse(-2, -12, 10.5, 11.2, 0.06, 0, Math.PI * 2);
  });
  shape(ctx, coat.shade, () => {
    ctx.ellipse(-6.5, -11, 5.2, 8.2, 0.1, 0, Math.PI * 2);
  }, 0);

  slothHead(ctx, 2.5, -24.5, look.gaze * 0.55, coat, look.shut);

  // front leg and arm resting warmly
  slothLimb(ctx, -2, -5, 6, -1.2, 2, -2, coat.coat, clawCol, 5.0);
  slothLimb(ctx, -5, -16, 4, -3, -4, -8, coat.coat, clawCol, 5.0);
}

export function slothOutline(mode: Mode): HitPoly {
  if (mode === 'hang') {
    return [[-18, 0], [18, 0], [21, 18], [14, 33], [-15, 33], [-19, 16]];
  }
  if (mode === 'float') {
    return [[-26, -44], [0, -48], [26, -44], [24, -28], [14, -22], [14, 0], [-14, 0], [-14, -22], [-24, -28]];
  }
  if (mode === 'walk') {
    return [[-20, -18], [18, -22], [22, 0], [-20, 0]];
  }
  if (mode === 'sleep') {
    return [[-16, -21], [15, -21], [15, 0], [-16, 0]];
  }
  return [[-16, -33], [14, -35], [16, 0], [-16, 0]];
}
