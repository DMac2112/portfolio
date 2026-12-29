// Cat, dog, and rabbit canvas renderers and tight hit outlines.
// Drawn facing right, resting on y = 0, centred near x = 0, with 1.5 px brown ink.
import type { Mode } from '../core';
import { SPECIES, type CoatPalette } from '../species';
import { drawEye, INK, shape, strokeOnly, type Ctx, type HitPoly, type Look } from './shared';

function luma(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function palette(kind: 'cat' | 'dog' | 'rabbit', look: Look): CoatPalette {
  return look.coat ?? SPECIES[kind].coats[0];
}

function pawLeg(
  ctx: Ctx,
  hx: number,
  hy: number,
  fx: number,
  fy: number,
  thick: number,
  fill: string,
  bend: number,
  sockFill?: string,
): void {
  const kx = (hx + fx) / 2 + bend;
  const ky = (hy + fy) / 2;
  const trace = () => {
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(kx, ky);
    ctx.lineTo(fx, fy - 1.5);
  };
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  trace();
  ctx.strokeStyle = INK;
  ctx.lineWidth = thick + 2.8;
  ctx.stroke();
  trace();
  ctx.strokeStyle = fill;
  ctx.lineWidth = thick;
  ctx.stroke();
  shape(ctx, sockFill ?? fill, () => {
    ctx.ellipse(fx + 1.2, fy - 1.2, thick * 0.65 + 0.6, 2.1, 0, 0, Math.PI * 2);
  }, 1.1);
}

// ============================================================================
// CAT — back ~27 px, length ~36 px, brass bell collar
// ============================================================================

function catEar(ctx: Ctx, x: number, y: number, angle: number, outer: string, inner: string, scale = 1): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);
  shape(ctx, outer, () => {
    ctx.moveTo(-3.2, 1);
    ctx.lineTo(-0.5, -7.8);
    ctx.lineTo(3.4, 0.8);
    ctx.closePath();
  }, 1.3);
  shape(ctx, inner, () => {
    ctx.moveTo(-1.7, 0.2);
    ctx.lineTo(-0.3, -5.2);
    ctx.lineTo(1.8, 0.1);
    ctx.closePath();
  }, 0);
  ctx.restore();
}

function catCollar(ctx: Ctx, x: number, y: number, bell: string, sway = 0): void {
  strokeOnly(ctx, () => {
    ctx.moveTo(x - 4.5, y - 2.5);
    ctx.quadraticCurveTo(x + 0.5, y + 2, x + 5.5, y - 0.5);
  }, 2.4, '#9b332c');
  strokeOnly(ctx, () => {
    ctx.moveTo(x - 4.5, y - 2.5);
    ctx.quadraticCurveTo(x + 0.5, y + 2, x + 5.5, y - 0.5);
  }, 0.8, INK);
  const bx = x + 2.4 + sway;
  const by = y + 3.2;
  shape(ctx, bell, () => ctx.arc(bx, by, 2.4, 0, Math.PI * 2), 1.1);
  strokeOnly(ctx, () => {
    ctx.moveTo(bx - 1.1, by + 0.6);
    ctx.lineTo(bx + 1.1, by + 0.6);
  }, 0.8);
}

function catHead(
  ctx: Ctx,
  c: CoatPalette,
  look: Look,
  earBack: number,
  earFront: number,
  halfClosed = false,
  wideEyes = false,
): void {
  const lightPatch = luma(c.patch) > luma(c.coat);
  const earInner = '#f0b2ac';

  catEar(ctx, 2.6, -5.2, earBack, c.shade, earInner, 0.92);

  // Rounded feline skull with soft cheek fluff
  shape(ctx, c.coat, () => {
    ctx.moveTo(-6.5, 0);
    ctx.bezierCurveTo(-7, -7, 0.5, -8.5, 5.2, -5);
    ctx.bezierCurveTo(8, -2.5, 8.2, 2.2, 5.8, 4.8);
    ctx.bezierCurveTo(2.5, 6.8, -4.5, 6.2, -6.5, 0);
    ctx.closePath();
  });

  if (lightPatch) {
    // Cream muzzle & chin on tuxedo / marmalade
    shape(ctx, c.patch, () => {
      ctx.moveTo(1.5, 0.8);
      ctx.bezierCurveTo(4.5, -0.5, 7.6, 1, 7.2, 3.6);
      ctx.bezierCurveTo(5.6, 6, 1.5, 5.8, 0.5, 3.2);
      ctx.closePath();
    }, 0);
  } else {
    // Crown & brow patch on calico / silver
    shape(ctx, c.patch, () => {
      ctx.moveTo(-5.8, -1.8);
      ctx.bezierCurveTo(-5, -7, 1, -7.8, 4.2, -4.8);
      ctx.bezierCurveTo(2.5, -2, -1.5, -0.5, -5.8, -1.8);
      ctx.closePath();
    }, 0);
  }

  catEar(ctx, -2.2, -4.8, earFront, lightPatch ? c.coat : c.patch, earInner, 1);

  // Eyes: amber-green warm iris, half-closed lounge lids, or shut
  const ex = 2.8;
  const ey = -1.2;
  if (look.shut) {
    drawEye(ctx, ex, ey, true, 1.7);
  } else if (halfClosed) {
    shape(ctx, '#dca032', () => ctx.ellipse(ex, ey + 0.3, 1.9, 1.4, 0, 0, Math.PI), 0.9);
    strokeOnly(ctx, () => {
      ctx.moveTo(ex - 2, ey + 0.2);
      ctx.quadraticCurveTo(ex, ey - 0.5, ex + 2, ey + 0.2);
    }, 1.2);
  } else {
    const r = wideEyes ? 1.85 : 1.55;
    drawEye(ctx, ex, ey, false, r, '#dca032');
  }

  // Little pink nose
  shape(ctx, '#e98d8b', () => {
    ctx.moveTo(6.2, 0.8);
    ctx.lineTo(7.8, 0.8);
    ctx.lineTo(7, 2);
    ctx.closePath();
  }, 0.7);

  // Fine whiskers
  strokeOnly(ctx, () => {
    ctx.moveTo(3.5, 2.2);
    ctx.lineTo(-1.2, 1.4);
    ctx.moveTo(3.6, 3.2);
    ctx.lineTo(-1.2, 3.8);
    ctx.moveTo(7.2, 2.1);
    ctx.lineTo(11.4, 1.5);
    ctx.moveTo(7.1, 3.1);
    ctx.lineTo(11.2, 3.7);
  }, 0.75);
}

function catTail(
  ctx: Ctx,
  sx: number,
  sy: number,
  cx1: number,
  cy1: number,
  cx2: number,
  cy2: number,
  ex: number,
  ey: number,
  coat: string,
  tip: string,
  width = 3.2,
): void {
  const trace = () => {
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.bezierCurveTo(cx1, cy1, cx2, cy2, ex, ey);
  };
  ctx.lineCap = 'round';
  trace();
  ctx.strokeStyle = INK;
  ctx.lineWidth = width + 2.8;
  ctx.stroke();
  trace();
  ctx.strokeStyle = coat;
  ctx.lineWidth = width;
  ctx.stroke();
  shape(ctx, tip, () => ctx.arc(ex, ey, width * 0.55, 0, Math.PI * 2), 0.9);
}

export function drawCat(ctx: Ctx, look: Look): void {
  const c = palette('cat', look);
  const { mode, phase } = look;
  const bell = c.accent ?? '#e7b93c';
  const lightPatch = luma(c.patch) > luma(c.coat);
  const sock = lightPatch ? c.patch : undefined;
  const stride = phase * Math.PI * 2;

  ctx.save();

  if (mode === 'sleep') {
    // Tight curled ball on y = 0, tail wrapped across the nose
    shape(ctx, c.coat, () => {
      ctx.moveTo(-14.5, -1.5);
      ctx.bezierCurveTo(-15.5, -13, -6, -15.5, 2, -14.5);
      ctx.bezierCurveTo(10, -14, 15, -9, 14, -2);
      ctx.bezierCurveTo(12, 0.5, -12, 0.5, -14.5, -1.5);
      ctx.closePath();
    });
    if (!lightPatch) {
      shape(ctx, c.patch, () => {
        ctx.ellipse(-4, -9.5, 5.5, 3.6, -0.2, 0, Math.PI * 2);
      }, 0);
    }
    ctx.save();
    ctx.translate(6.5, -6.8);
    ctx.rotate(0.25);
    catHead(ctx, c, { ...look, shut: true }, 0.25, -0.22);
    ctx.restore();
    catCollar(ctx, 4.2, -3.5, bell);
    catTail(ctx, -11, -3, -8, 1.5, 4, 2, 11.5, -2.2, c.coat, c.patch, 3.4);
    ctx.restore();
    return;
  }

  if (mode === 'lounge') {
    // Stretched loaf resting on title bar, tucked paws, half-closed eyes, slow swishing tail
    const swish = Math.sin(phase * 2.4) * 3.5;
    catTail(ctx, -15, -6, -22, -7 + swish * 0.4, -27, -12 + swish, -29, -18 + swish, c.coat, c.patch, 3.2);
    shape(ctx, c.coat, () => {
      ctx.moveTo(-16, -2.5);
      ctx.bezierCurveTo(-17, -13, -8, -15, 0, -14.5);
      ctx.bezierCurveTo(8, -15, 14, -12, 14, -3);
      ctx.bezierCurveTo(14, 0, -14, 0, -16, -2.5);
      ctx.closePath();
    });
    if (!lightPatch) {
      shape(ctx, c.patch, () => ctx.ellipse(-4, -9.8, 6, 3.4, -0.1, 0, Math.PI * 2), 0);
    } else {
      shape(ctx, c.patch, () => ctx.ellipse(9.5, -4, 3.5, 3.5, 0, 0, Math.PI * 2), 0);
    }
    // Tucked front paws
    shape(ctx, sock ?? c.coat, () => ctx.ellipse(12.5, -1.8, 3.8, 2, 0, 0, Math.PI * 2), 1.2);
    shape(ctx, sock ?? c.shade, () => ctx.ellipse(15.5, -1.4, 3.2, 1.8, 0, 0, Math.PI * 2), 1.2);
    catCollar(ctx, 10, -8.5, bell);
    ctx.save();
    ctx.translate(12, -14.5);
    ctx.rotate(look.gaze * 0.5);
    catHead(ctx, c, look, 0.25, -0.15, !look.shut);
    ctx.restore();
    ctx.restore();
    return;
  }

  if (mode === 'sit' || mode === 'wash') {
    const washing = mode === 'wash';
    const tailWag = Math.sin(phase * 3) * 1.4;
    // Curled tail around haunch
    catTail(ctx, -10, -4, -16, -2, -14, 0.5, -4 + tailWag, -0.8, c.coat, c.patch, 3.1);
    // Seated teardrop body
    shape(ctx, c.coat, () => {
      ctx.moveTo(-11, -3);
      ctx.bezierCurveTo(-12, -15, -4, -24, 3, -25);
      ctx.bezierCurveTo(9.5, -24, 11.5, -13, 10, -3);
      ctx.bezierCurveTo(8, 0, -9, 0, -11, -3);
      ctx.closePath();
    });
    if (!lightPatch) {
      shape(ctx, c.patch, () => ctx.ellipse(-4, -12, 4.8, 5.5, 0.2, 0, Math.PI * 2), 0);
    } else {
      shape(ctx, c.patch, () => ctx.ellipse(6.5, -15, 3.4, 6.2, 0.1, 0, Math.PI * 2), 0);
    }
    // Folded hind haunch
    shape(ctx, c.shade, () => ctx.ellipse(-5, -4.5, 5.2, 3.8, -0.2, 0, Math.PI * 2), 1.2);
    shape(ctx, sock ?? c.coat, () => ctx.ellipse(-0.5, -1.6, 3, 1.8, 0, 0, Math.PI * 2), 1.1);
    // Far front leg
    pawLeg(ctx, 7.5, -12, 9.5, 0, 2.8, c.shade, 0.4, sock);
    // Near front leg: either planted or raised to wash face
    if (washing) {
      const wipe = Math.sin(phase * 8);
      const liftY = -23 + wipe * 2.5;
      const liftX = 11.5 + Math.cos(phase * 8) * 1.4;
      pawLeg(ctx, 4.5, -14, liftX, liftY, 2.8, c.coat, -2.2, sock);
    } else {
      pawLeg(ctx, 5, -12, 6, 0, 2.9, c.coat, 0.2, sock);
    }
    catCollar(ctx, 5.5, -22, bell);
    ctx.save();
    ctx.translate(6.5, -28.5);
    ctx.rotate(washing ? 0.22 + Math.sin(phase * 8) * 0.08 : look.gaze);
    catHead(ctx, c, washing ? { ...look, shut: true } : look, 0.22, -0.18);
    ctx.restore();
    ctx.restore();
    return;
  }

  if (mode === 'held') {
    const sway = Math.sin(phase * 3.5) * 0.07;
    ctx.translate(4, -33);
    ctx.rotate(sway);
    ctx.translate(-4, 33);

    catTail(ctx, -3, -10, -8, -4, -5, 2, -2 + Math.sin(phase * 4) * 2.5, 5, c.coat, c.patch, 3);
    pawLeg(ctx, -3, -11, -5, 2.5, 2.8, c.shade, -0.5, sock);
    pawLeg(ctx, 4, -11, 5.5, 2.5, 2.8, c.coat, 0.5, sock);

    // Long soft dangling body
    shape(ctx, c.coat, () => {
      ctx.moveTo(-5.5, -24);
      ctx.bezierCurveTo(-7, -15, -6, -7, 0, -6.5);
      ctx.bezierCurveTo(6.5, -7, 7.5, -15, 6, -24);
      ctx.closePath();
    });
    if (lightPatch) {
      shape(ctx, c.patch, () => ctx.ellipse(1.5, -17, 3.4, 5.5, 0, 0, Math.PI * 2), 0);
    } else {
      shape(ctx, c.patch, () => ctx.ellipse(-2.5, -15, 3, 4.5, 0, 0, Math.PI * 2), 0);
    }
    // Front paws tucked slightly inward
    pawLeg(ctx, -1, -22, 0.5, -13, 2.6, c.shade, 0.5, sock);
    pawLeg(ctx, 4.5, -22, 6, -13, 2.6, c.coat, 1, sock);
    catCollar(ctx, 2, -24.5, bell, Math.sin(phase * 4) * 0.6);

    ctx.save();
    ctx.translate(2.5, -30);
    ctx.rotate(0.15);
    catHead(ctx, c, look, 0.2, -0.2);
    ctx.restore();
    ctx.restore();
    return;
  }

  if (mode === 'arch') {
    // High arched back, stiff straight legs, puffed bottle-brush tail
    const bx = -13;
    const by = -23;
    // Puffed jagged bottle-brush tail
    shape(ctx, c.coat, () => {
      ctx.moveTo(bx, by);
      ctx.lineTo(bx - 5, by - 5);
      ctx.lineTo(bx - 2.5, by - 8);
      ctx.lineTo(bx - 6.5, by - 12);
      ctx.lineTo(bx - 3.5, by - 16);
      ctx.lineTo(bx - 6, by - 21);
      ctx.lineTo(bx - 1.5, by - 21.5);
      ctx.lineTo(bx + 1, by - 16);
      ctx.lineTo(bx - 1, by - 11);
      ctx.lineTo(bx + 2, by - 6);
      ctx.closePath();
    }, 1.3);

    pawLeg(ctx, -10, -18, -11, 0, 2.7, c.shade, 0, sock);
    pawLeg(ctx, 6, -19, 6.5, 0, 2.7, c.shade, 0, sock);

    // Tall dramatic arch
    shape(ctx, c.coat, () => {
      ctx.moveTo(-13, -15);
      ctx.bezierCurveTo(-13, -34, -1, -37, 6, -31);
      ctx.bezierCurveTo(11, -26, 12, -16, 10, -14);
      ctx.bezierCurveTo(5, -20, -6, -21, -13, -15);
      ctx.closePath();
    });
    if (!lightPatch) {
      shape(ctx, c.patch, () => ctx.ellipse(-2, -29, 5.5, 3.8, -0.1, 0, Math.PI * 2), 0);
    }

    pawLeg(ctx, -6.5, -17, -7, 0, 2.8, c.coat, 0, sock);
    pawLeg(ctx, 9, -18, 9.5, 0, 2.8, c.coat, 0, sock);
    catCollar(ctx, 10.5, -19.5, bell);

    ctx.save();
    ctx.translate(12.5, -23);
    ctx.rotate(0.18);
    catHead(ctx, c, look, 0.72, -0.68, false, true);
    ctx.restore();
    ctx.restore();
    return;
  }

  // Shared 4-paw poses: stand, walk, stalk, pounce, fall
  const walking = mode === 'walk';
  const stalking = mode === 'stalk';
  const pouncing = mode === 'pounce';
  const falling = mode === 'fall';

  const bob = walking ? Math.abs(Math.sin(stride)) * -0.9 : 0;
  const bodyDrop = stalking ? 6.5 : falling ? -3 : 0;
  const by = -18 + bob + bodyDrop;

  ctx.save();
  if (pouncing) {
    ctx.translate(0, -16);
    ctx.rotate(-0.22);
    ctx.translate(0, 16);
  }

  // Tail
  if (stalking) {
    const twitch = Math.sin(phase * 10) * 2.5;
    catTail(ctx, -14, by - 2, -21, by + 2, -27, by + 3 + twitch * 0.5, -31, by - 1 + twitch, c.coat, c.patch);
  } else if (pouncing || falling) {
    catTail(ctx, -14, by - 3, -22, by - 7, -27, by - 12, -30, by - 17, c.coat, c.patch);
  } else {
    const sway = walking ? Math.sin(stride * 2) * 1.8 : Math.sin(phase * 2.2) * 1.2;
    catTail(ctx, -14, by - 3, -22, by - 5, -25, by - 14 + sway * 0.4, -22 + sway, by - 20, c.coat, c.patch);
  }

  // Four legs
  const legs: [number, number, number, number][] = [
    [-11, -11.5, 0, -1.6],
    [6.5, 6.5, 0, 0.8],
    [-8, -8, 0, -1.6],
    [9.5, 10, 0, 0.8],
  ];
  if (walking) {
    const offs = [0, 0.3, 0.5, 0.8];
    legs.forEach((l, i) => {
      const a = stride + offs[i] * Math.PI * 2;
      l[1] += Math.sin(a) * 3.4;
      l[2] = -Math.max(0, Math.cos(a)) * 2.8;
    });
  } else if (stalking) {
    const creep = Math.sin(stride) * 2.2;
    legs[0] = [-11, -14 + creep, 0, -3.5];
    legs[1] = [6.5, 9 - creep, 0, 3];
    legs[2] = [-8, -11 - creep, 0, -3.5];
    legs[3] = [9.5, 13 + creep, 0, 3];
  } else if (pouncing) {
    legs[0] = [-12, -20, -4, -1];
    legs[2] = [-9, -17, -2, -1];
    legs[1] = [8, 17, -4, 1];
    legs[3] = [10, 20, -2, 1];
  } else if (falling) {
    // Upright righting reflex: all 4 paws spread downward toward landing
    legs[0] = [-11, -14, -1, -1];
    legs[2] = [-8, -10, 0, -1];
    legs[1] = [7, 10, 0, 1];
    legs[3] = [10, 14, -1, 1];
  }

  pawLeg(ctx, legs[0][0], by + 3, legs[0][1], legs[0][2], 2.7, c.shade, legs[0][3], sock);
  pawLeg(ctx, legs[1][0], by + 3, legs[1][1], legs[1][2], 2.7, c.shade, legs[1][3], sock);

  // Sleek torso (~27 px back height when standing: by=-18, top=-27)
  shape(ctx, c.coat, () => {
    ctx.moveTo(-14.5, by - 1);
    ctx.bezierCurveTo(-15.5, by - 9, -7, by - 9.2, 0, by - 8.5);
    ctx.bezierCurveTo(6, by - 9, 12.5, by - 7.5, 12.5, by + 0.5);
    ctx.bezierCurveTo(12.5, by + 7.2, 5, by + 7.2, -2, by + 6.8);
    ctx.bezierCurveTo(-10, by + 7.2, -14.5, by + 5, -14.5, by - 1);
    ctx.closePath();
  });

  if (!lightPatch) {
    shape(ctx, c.patch, () => {
      ctx.moveTo(-9, by - 8.2);
      ctx.bezierCurveTo(-4, by - 9, 1, by - 8.5, 3, by - 8);
      ctx.bezierCurveTo(2.5, by - 1.5, -2.5, by + 0.5, -6.5, by - 1);
      ctx.bezierCurveTo(-9, by - 2.5, -10, by - 5.5, -9, by - 8.2);
      ctx.closePath();
    }, 0);
  } else {
    shape(ctx, c.patch, () => {
      ctx.ellipse(9.5, by + 1.5, 2.8, 4.5, 0.25, 0, Math.PI * 2);
    }, 0);
  }

  pawLeg(ctx, legs[2][0], by + 3.5, legs[2][1], legs[2][2], 2.8, c.coat, legs[2][3], sock);
  pawLeg(ctx, legs[3][0], by + 3.5, legs[3][1], legs[3][2], 2.8, c.coat, legs[3][3], sock);

  const hx = stalking ? 14.5 : 12.5;
  const hy = stalking ? by - 4 : by - 8.5;
  catCollar(ctx, hx - 3.5, hy + 5.5, bell, pouncing ? -1.5 : 0);

  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate(stalking ? 0.14 : look.gaze);
  catHead(ctx, c, look, stalking ? 0.35 : 0.2, stalking ? 0.05 : -0.18, false, falling || pouncing);
  ctx.restore();

  ctx.restore();
  ctx.restore();
}

export function catOutline(mode: Mode): HitPoly {
  switch (mode) {
    case 'sleep':
      return [[-15, 0], [-15, -12], [-5, -16], [9, -15], [15, -7], [14, 0]];
    case 'lounge':
      return [[-17, 0], [-17, -13], [4, -15], [12, -21], [19, -16], [19, 0]];
    case 'sit':
    case 'wash':
      return [[-12, 0], [-12, -16], [-2, -28], [4, -37], [14, -35], [14, -22], [11, 0]];
    case 'arch':
      return [[-13, 0], [-14, -22], [-5, -36], [6, -34], [19, -27], [19, -18], [11, 0]];
    case 'stalk':
      return [[-16, 0], [-15, -18], [5, -19], [22, -16], [22, -6], [15, 0]];
    case 'pounce':
      return [[-20, -4], [-15, -23], [8, -28], [22, -24], [21, -8], [12, -2]];
    case 'held':
      return [[-7, 3], [-7, -26], [-2, -37], [9, -37], [9, -24], [7, 3]];
    case 'fall':
      return [[-16, -1], [-15, -28], [10, -37], [20, -28], [16, -1]];
    default:
      return [[-15, 0], [-15, -26], [6, -28], [12, -35], [20, -29], [19, -18], [12, 0]];
  }
}

// ============================================================================
// DOG — back ~38 px, length ~48 px, blue neckerchief
// ============================================================================

function dogNeckerchief(ctx: Ctx, x: number, y: number, blue: string, flapOffset = 0, lift = 0): void {
  // Triangular front bib hanging down the chest
  shape(ctx, blue, () => {
    ctx.moveTo(x - 3, y);
    ctx.lineTo(x + 7.5, y + 1.5);
    ctx.lineTo(x + 5.5 + flapOffset, y + 11.5 - lift);
    ctx.lineTo(x - 1 + flapOffset * 0.5, y + 6.5 - lift * 0.5);
    ctx.closePath();
  }, 1.2);
  // Collar band & knot
  shape(ctx, blue, () => {
    ctx.moveTo(x - 6.5, y - 4);
    ctx.quadraticCurveTo(x + 1, y + 2, x + 7.5, y + 1);
    ctx.quadraticCurveTo(x + 8.5, y + 4, x + 5.5, y + 4.5);
    ctx.quadraticCurveTo(x - 1, y + 4.5, x - 8, y - 1.5);
    ctx.closePath();
  }, 1.2);
}

function dogHead(
  ctx: Ctx,
  c: CoatPalette,
  look: Look,
  earSwing: number,
  tongue = false,
  noseTwitch = 0,
): void {
  const lightPatch = luma(c.patch) > luma(c.coat);

  // Far ear peeking slightly behind brow
  ctx.save();
  ctx.translate(4, -5);
  ctx.rotate(earSwing * 0.7 - 0.1);
  shape(ctx, c.shade, () => {
    ctx.moveTo(-2, 0);
    ctx.quadraticCurveTo(4, -2, 5, 7);
    ctx.quadraticCurveTo(1, 9, -2, 4);
    ctx.closePath();
  }, 1.2);
  ctx.restore();

  // Warm friendly skull + blunt square-ish snout
  shape(ctx, c.coat, () => {
    ctx.moveTo(-7.5, -1);
    ctx.bezierCurveTo(-7.5, -9, 2, -10, 6.5, -4.5);
    ctx.lineTo(13, -3.2);
    ctx.bezierCurveTo(16, -2.5, 16, 4.2, 12.5, 5.2);
    ctx.bezierCurveTo(6.5, 6.5, -4.5, 6.5, -7.5, -1);
    ctx.closePath();
  });

  if (lightPatch) {
    // Cream muzzle & cheek on dark soot coat
    shape(ctx, c.patch, () => {
      ctx.moveTo(4.5, -2.5);
      ctx.lineTo(12.2, -2.2);
      ctx.bezierCurveTo(15, -1.5, 15, 3.6, 12, 4.5);
      ctx.bezierCurveTo(7.5, 5.2, 4, 4.2, 4.5, -2.5);
      ctx.closePath();
    }, 0);
    shape(ctx, c.patch, () => ctx.ellipse(2.5, -4.8, 1.4, 0.9, -0.2, 0, Math.PI * 2), 0);
  }

  // Happy pink tongue lolling out
  if (tongue) {
    shape(ctx, '#e87c82', () => {
      ctx.moveTo(9, 4);
      ctx.quadraticCurveTo(12, 4.5, 12.5, 9);
      ctx.quadraticCurveTo(10.5, 11.5, 8.2, 9);
      ctx.quadraticCurveTo(7.8, 6.5, 9, 4);
      ctx.closePath();
    }, 1.1);
  }

  // Smile line
  strokeOnly(ctx, () => {
    ctx.moveTo(13.2, 2.8);
    ctx.quadraticCurveTo(9.5, 4.2, 6.8, 2.8);
  }, 1);

  // Dark wet nose
  const nx = 13.6 + noseTwitch;
  shape(ctx, INK, () => ctx.ellipse(nx, -1.4, 2.3, 1.8, -0.15, 0, Math.PI * 2), 0);
  ctx.fillStyle = '#8b776b';
  ctx.beginPath();
  ctx.ellipse(nx - 0.5, -2, 0.8, 0.45, -0.2, 0, Math.PI * 2);
  ctx.fill();

  // Warm eye
  drawEye(ctx, 4.2, -2.6, look.shut, 1.75);

  // Floppy near ear
  ctx.save();
  ctx.translate(-3.2, -4.2);
  ctx.rotate(earSwing);
  shape(ctx, lightPatch ? c.shade : c.patch, () => {
    ctx.moveTo(-2, -1);
    ctx.bezierCurveTo(-6.5, 1, -7.5, 10, -2.5, 12.5);
    ctx.bezierCurveTo(1.5, 12.5, 3, 5, 1, -0.5);
    ctx.closePath();
  }, 1.3);
  ctx.restore();
}

function dogTail(
  ctx: Ctx,
  sx: number,
  sy: number,
  angle: number,
  coat: string,
  tip: string,
  len = 14,
): void {
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(angle);
  const trace = () => {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-len * 0.65, -len * 0.4, -len, -len * 0.9);
  };
  ctx.lineCap = 'round';
  trace();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 6.2;
  ctx.stroke();
  trace();
  ctx.strokeStyle = coat;
  ctx.lineWidth = 3.4;
  ctx.stroke();
  shape(ctx, tip, () => ctx.arc(-len, -len * 0.9, 1.8, 0, Math.PI * 2), 0.9);
  ctx.restore();
}

export function drawDog(ctx: Ctx, look: Look): void {
  const c = palette('dog', look);
  const { mode, phase } = look;
  const blue = c.accent ?? '#2f6ea8';
  const lightPatch = luma(c.patch) > luma(c.coat);
  const sock = lightPatch ? c.patch : undefined;
  const stride = phase * Math.PI * 2;

  ctx.save();

  if (mode === 'sleep') {
    // Lying flat on y = 0, chin resting on front paws
    dogTail(ctx, -19, -4, -0.85, c.coat, lightPatch ? c.patch : c.coat, 11);
    shape(ctx, c.coat, () => {
      ctx.moveTo(-20, -2.5);
      ctx.bezierCurveTo(-21, -13, -10, -15, 0, -14);
      ctx.bezierCurveTo(10, -15, 16, -11, 16, -2.5);
      ctx.bezierCurveTo(16, 0, -19, 0, -20, -2.5);
      ctx.closePath();
    });
    if (!lightPatch) {
      shape(ctx, c.patch, () => ctx.ellipse(-7, -9.5, 6.5, 3.8, -0.1, 0, Math.PI * 2), 0);
    }
    shape(ctx, sock ?? c.shade, () => ctx.ellipse(17, -1.8, 5, 2, 0, 0, Math.PI * 2), 1.2);
    shape(ctx, sock ?? c.coat, () => ctx.ellipse(20, -1.5, 5, 2, 0, 0, Math.PI * 2), 1.2);
    dogNeckerchief(ctx, 11.5, -8.5, blue, 2, 4);
    ctx.save();
    ctx.translate(15, -7);
    ctx.rotate(0.08);
    dogHead(ctx, c, { ...look, shut: true }, -0.15);
    ctx.restore();
    ctx.restore();
    return;
  }

  if (mode === 'sit' || mode === 'wag') {
    const wagging = mode === 'wag';
    const wagAngle = wagging ? Math.sin(phase * 15) * 0.45 : Math.sin(phase * 3) * 0.12;
    dogTail(ctx, -13, -5, -0.4 + wagAngle, c.coat, lightPatch ? c.patch : c.coat, 13);

    // Motion arc hints during fast wag
    if (wagging) {
      strokeOnly(ctx, () => {
        ctx.moveTo(-26, -14);
        ctx.quadraticCurveTo(-28, -20, -24, -24);
      }, 1, 'rgba(59,42,34,0.35)');
    }

    // Sloped seated barrel body
    shape(ctx, c.coat, () => {
      ctx.moveTo(-13, -3.5);
      ctx.bezierCurveTo(-15, -15, -5, -28, 3, -33);
      ctx.bezierCurveTo(10, -34, 14, -23, 12, -10);
      ctx.bezierCurveTo(10, -1, -9, 0, -13, -3.5);
      ctx.closePath();
    });
    if (!lightPatch) {
      shape(ctx, c.patch, () => ctx.ellipse(-4, -15, 5, 6.5, 0.45, 0, Math.PI * 2), 0);
    } else {
      shape(ctx, c.patch, () => ctx.ellipse(8.5, -19, 3.6, 7.5, 0.15, 0, Math.PI * 2), 0);
    }

    // Folded hind haunch & front legs planted
    shape(ctx, c.shade, () => ctx.ellipse(-6, -5, 6.5, 4.4, -0.2, 0, Math.PI * 2), 1.3);
    shape(ctx, sock ?? c.coat, () => ctx.ellipse(0, -1.7, 3.5, 2, 0, 0, Math.PI * 2), 1.1);
    pawLeg(ctx, 8.5, -18, 10.5, 0, 3.5, c.shade, 0.4, sock);
    pawLeg(ctx, 5.5, -18, 6.5, 0, 3.6, c.coat, 0.2, sock);
    dogNeckerchief(ctx, 6.5, -31, blue);

    ctx.save();
    ctx.translate(10, -38.5);
    ctx.rotate(look.gaze);
    dogHead(ctx, c, look, wagging ? -0.15 + Math.sin(phase * 15) * 0.08 : 0.05, wagging);
    ctx.restore();
    ctx.restore();
    return;
  }

  if (mode === 'held') {
    const sway = Math.sin(phase * 3.5) * 0.07;
    ctx.translate(4, -34);
    ctx.rotate(-0.45 + sway);
    ctx.translate(-4, 34);

    dogTail(ctx, -15, -24, 0.35 + Math.sin(phase * 5) * 0.15, c.coat, lightPatch ? c.patch : c.coat, 12);
    pawLeg(ctx, -11, -18, -14, -4, 3.4, c.shade, -0.5, sock);
    pawLeg(ctx, 6, -20, 4, -5, 3.4, c.shade, 0.5, sock);

    shape(ctx, c.coat, () => {
      ctx.moveTo(-16, -24);
      ctx.bezierCurveTo(-17, -33, -7, -35, 1, -34);
      ctx.bezierCurveTo(9, -35, 14, -31, 13, -23);
      ctx.bezierCurveTo(12, -16, 4, -15, -4, -16);
      ctx.bezierCurveTo(-12, -16, -16, -18, -16, -24);
      ctx.closePath();
    });
    if (!lightPatch) {
      shape(ctx, c.patch, () => ctx.ellipse(-5, -28, 6, 4.5, 0, 0, Math.PI * 2), 0);
    }

    pawLeg(ctx, -8, -17, -11, -3, 3.5, c.coat, -0.5, sock);
    pawLeg(ctx, 9, -19, 7, -4, 3.5, c.coat, 0.5, sock);
    dogNeckerchief(ctx, 9.5, -31, blue, 1, -2);

    ctx.save();
    ctx.translate(14, -37);
    ctx.rotate(0.45);
    dogHead(ctx, c, look, 0.55);
    ctx.restore();
    ctx.restore();
    return;
  }

  if (mode === 'dig') {
    // Front dropped low, rear raised high, scrabbling paws + 3 flying dirt puffs
    dogTail(ctx, -14, -27, Math.sin(phase * 10) * 0.25, c.coat, lightPatch ? c.patch : c.coat, 13);
    pawLeg(ctx, -13, -20, -14, 0, 3.5, c.shade, -1.5, sock);

    // Slanted body: rear high (-28), shoulders low (-14)
    shape(ctx, c.coat, () => {
      ctx.moveTo(-16, -24);
      ctx.bezierCurveTo(-15, -34, -5, -32, 3, -24);
      ctx.bezierCurveTo(10, -18, 12, -13, 10, -8);
      ctx.bezierCurveTo(5, -6, -4, -11, -12, -16);
      ctx.bezierCurveTo(-16, -18, -17, -21, -16, -24);
      ctx.closePath();
    });
    if (!lightPatch) {
      shape(ctx, c.patch, () => ctx.ellipse(-6, -26, 6, 4, 0.45, 0, Math.PI * 2), 0);
    }

    pawLeg(ctx, -9, -19, -10, 0, 3.6, c.coat, -1.5, sock);

    // Fast scrabbling front paws
    const scrab1 = Math.sin(phase * 22);
    const scrab2 = Math.sin(phase * 22 + Math.PI);
    pawLeg(ctx, 7, -11, 13 + scrab1 * 3.5, -1 - Math.max(0, scrab1) * 3, 3.3, c.shade, 2, sock);
    pawLeg(ctx, 5, -10, 11 + scrab2 * 3.5, -0.5 - Math.max(0, scrab2) * 3, 3.4, c.coat, 2, sock);

    // Three flying dirt puffs kicking backward from the paws
    for (let i = 0; i < 3; i++) {
      const t = ((phase * 3.2 + i * 0.33) % 1);
      const px = 7 - t * 18;
      const py = -2 - Math.sin(t * Math.PI) * (7 + i * 2);
      const pr = (1.6 + i * 0.45) * (1 - t * 0.35);
      shape(ctx, i % 2 === 0 ? '#8c633e' : '#b88b5e', () => {
        ctx.arc(px, py, pr, 0, Math.PI * 2);
      }, 0.8);
    }

    dogNeckerchief(ctx, 10, -14, blue, -2, 3);
    ctx.save();
    ctx.translate(15, -17);
    ctx.rotate(0.55);
    dogHead(ctx, c, look, 0.25);
    ctx.restore();
    ctx.restore();
    return;
  }

  // Stand, walk, trot, fetch, sniff, fall
  const walking = mode === 'walk';
  const trotting = mode === 'trot';
  const fetching = mode === 'fetch';
  const sniffing = mode === 'sniff';
  const falling = mode === 'fall';

  const bounce = trotting
    ? Math.abs(Math.sin(stride * 2)) * -2.2
    : fetching
      ? Math.sin(stride * 2) * -2.4
      : walking
        ? Math.abs(Math.sin(stride)) * -1
        : 0;
  const by = -25 + bounce + (sniffing ? 4 : 0);

  ctx.save();
  if (fetching) {
    ctx.translate(0, -18);
    ctx.rotate(0.08);
    ctx.translate(0, 18);
  }

  const tailWag = trotting || fetching ? Math.sin(phase * 14) * 0.28 : Math.sin(phase * 4) * 0.14;
  dogTail(
    ctx,
    -18,
    by - 6,
    (fetching ? 0.55 : falling ? 0.3 : 0) + tailWag,
    c.coat,
    lightPatch ? c.patch : c.coat,
    13,
  );

  const legs: [number, number, number, number][] = [
    [-14, -14.5, 0, -2],
    [8, 8.5, 0, 1.2],
    [-10, -10.5, 0, -2],
    [11.5, 12, 0, 1.2],
  ];
  if (walking || trotting) {
    const amp = trotting ? 5.2 : 3.6;
    const lift = trotting ? 4.5 : 2.8;
    const offs = trotting ? [0, 0.5, 0.5, 0] : [0, 0.28, 0.5, 0.78];
    legs.forEach((l, i) => {
      const a = stride + offs[i] * Math.PI * 2;
      l[1] += Math.sin(a) * amp;
      l[2] = -Math.max(0, Math.cos(a)) * lift;
    });
  } else if (fetching) {
    const gallop = Math.sin(stride * 1.4);
    legs[0] = [-14, -22 + gallop * 4, -4, -3];
    legs[2] = [-10, -17 + gallop * 3, -3, -3];
    legs[1] = [9, 18 - gallop * 4, -4, 3];
    legs[3] = [12, 22 - gallop * 3, -3, 3];
  } else if (falling) {
    legs[0] = [-14, -20, -3, -1];
    legs[2] = [-10, -15, -2, -1];
    legs[1] = [8, 15, -2, 1];
    legs[3] = [12, 20, -3, 1];
  } else if (sniffing) {
    legs[0] = [-14, -15, 0, -2];
    legs[2] = [-10, -11, 0, -2];
    legs[1] = [8, 11, 0, 2];
    legs[3] = [11.5, 14.5, 0, 2];
  }

  pawLeg(ctx, legs[0][0], by + 4, legs[0][1], legs[0][2], 3.4, c.shade, legs[0][3], sock);
  pawLeg(ctx, legs[1][0], by + 4, legs[1][1], legs[1][2], 3.4, c.shade, legs[1][3], sock);

  // Sturdy barrel torso (back height ~36-38 px when standing: by=-25, top=-37)
  shape(ctx, c.coat, () => {
    ctx.moveTo(-19, by - 2);
    ctx.bezierCurveTo(-20, by - 11.5, -8, by - 12, 0, by - 11);
    ctx.bezierCurveTo(7, by - 12.5, 15.5, by - 11, 15, by - 0.5);
    ctx.bezierCurveTo(14.5, by + 9.5, 5, by + 10.5, -2, by + 9);
    ctx.bezierCurveTo(-12, by + 8.5, -18.5, by + 5.5, -19, by - 2);
    ctx.closePath();
  });

  if (!lightPatch) {
    shape(ctx, c.patch, () => {
      ctx.moveTo(-11, by - 10.8);
      ctx.bezierCurveTo(-5, by - 12, 1, by - 11, 3.5, by - 10.5);
      ctx.bezierCurveTo(3, by - 2, -3, by + 0.5, -8, by - 1.5);
      ctx.bezierCurveTo(-11, by - 3.5, -12, by - 7.5, -11, by - 10.8);
      ctx.closePath();
    }, 0);
  } else {
    shape(ctx, c.patch, () => ctx.ellipse(11, by + 1.5, 3.4, 6, 0.25, 0, Math.PI * 2), 0);
  }

  pawLeg(ctx, legs[2][0], by + 4.5, legs[2][1], legs[2][2], 3.5, c.coat, legs[2][3], sock);
  pawLeg(ctx, legs[3][0], by + 4.5, legs[3][1], legs[3][2], 3.5, c.coat, legs[3][3], sock);

  const hx = sniffing ? 20 : fetching ? 16.5 : 14.5;
  const hy = sniffing ? -11.5 : by - 13.5;
  const flap = fetching ? -4.5 : trotting ? Math.sin(stride * 2) * 1.6 : 0;
  dogNeckerchief(ctx, sniffing ? 14 : hx - 4, sniffing ? -17 : hy + 7.5, blue, flap);

  const earSwing = fetching
    ? 0.78
    : falling
      ? 0.65
      : trotting
        ? Math.sin(stride * 2) * 0.25 + 0.15
        : walking
          ? Math.sin(stride * 2) * 0.1
          : sniffing
            ? -0.25
            : 0;
  const noseTwitch = sniffing ? Math.sin(phase * 18) * 0.85 : 0;

  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate(sniffing ? 0.52 : fetching ? 0.08 : look.gaze);
  dogHead(ctx, c, look, earSwing, fetching, noseTwitch);
  ctx.restore();

  ctx.restore();
  ctx.restore();
}

export function dogOutline(mode: Mode): HitPoly {
  switch (mode) {
    case 'sleep':
      return [[-21, 0], [-21, -13], [-4, -15], [17, -14], [25, -5], [25, 0]];
    case 'sit':
    case 'wag':
      return [[-15, 0], [-14, -22], [1, -38], [6, -48], [22, -44], [22, -33], [14, 0]];
    case 'sniff':
      return [[-18, 0], [-19, -31], [7, -32], [28, -14], [26, -2], [16, 0]];
    case 'dig':
      return [[-16, 0], [-17, -34], [-1, -33], [21, -21], [22, -6], [14, 0]];
    case 'fetch':
      return [[-25, -3], [-21, -37], [10, -45], [29, -38], [25, -8], [16, 0]];
    case 'held':
      return [[-14, -2], [-15, -35], [12, -45], [20, -28], [8, -2]];
    default:
      return [[-20, 0], [-20, -37], [6, -39], [11, -48], [27, -43], [26, -30], [15, 0]];
  }
}

// ============================================================================
// RABBIT — back ~22 px, length ~26 px, sage green neck bow
// ============================================================================

function rabbitBow(ctx: Ctx, x: number, y: number, sage: string): void {
  // Left & right ribbon loops
  shape(ctx, sage, () => {
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(x - 5.5, y - 3.5, x - 5.5, y + 3.5, x, y);
    ctx.closePath();
  }, 1.1);
  shape(ctx, sage, () => {
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(x + 5.5, y - 3.5, x + 5.5, y + 3.5, x, y);
    ctx.closePath();
  }, 1.1);
  // Short ribbon tails
  strokeOnly(ctx, () => {
    ctx.moveTo(x - 0.5, y + 1);
    ctx.lineTo(x - 2.6, y + 4.4);
    ctx.moveTo(x + 0.5, y + 1);
    ctx.lineTo(x + 2.6, y + 4.4);
  }, 1.4, sage);
  // Center knot
  shape(ctx, sage, () => ctx.arc(x, y, 1.5, 0, Math.PI * 2), 1);
}

function rabbitEar(
  ctx: Ctx,
  x: number,
  y: number,
  angle: number,
  outer: string,
  inner: string,
  len = 16,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  shape(ctx, outer, () => {
    ctx.moveTo(-2.4, 0);
    ctx.bezierCurveTo(-3.4, -len * 0.55, -2.5, -len, 0, -len);
    ctx.bezierCurveTo(2.5, -len, 3.2, -len * 0.55, 2.2, 0);
    ctx.closePath();
  }, 1.3);
  shape(ctx, inner, () => {
    ctx.moveTo(-1, -1.5);
    ctx.bezierCurveTo(-1.4, -len * 0.55, -1, -len * 0.84, 0, -len * 0.84);
    ctx.bezierCurveTo(1, -len * 0.84, 1.4, -len * 0.55, 1, -1.5);
    ctx.closePath();
  }, 0);
  ctx.restore();
}

function rabbitHead(
  ctx: Ctx,
  c: CoatPalette,
  look: Look,
  earBack: number,
  earFront: number,
  earLen = 15.5,
): void {
  const lightPatch = luma(c.patch) > luma(c.coat) + 0.08;
  const innerEar = lightPatch ? '#ebb2ad' : c.patch;

  rabbitEar(ctx, 1, -4.5, earBack, c.shade, innerEar, earLen);

  // Plump rounded bun cheek & short nose
  shape(ctx, c.coat, () => {
    ctx.moveTo(-6, 0);
    ctx.bezierCurveTo(-6.5, -6.5, 0.5, -7.5, 5, -4.2);
    ctx.bezierCurveTo(7.8, -2, 8.2, 2.2, 5.5, 4.5);
    ctx.bezierCurveTo(2, 6, -5, 5.5, -6, 0);
    ctx.closePath();
  });

  if (lightPatch) {
    // Dutch-style blaze on muzzle/chin
    shape(ctx, c.patch, () => {
      ctx.moveTo(2.5, -0.5);
      ctx.bezierCurveTo(5.8, -1.2, 7.6, 1.2, 6.2, 3.8);
      ctx.bezierCurveTo(3.8, 5.2, 1.2, 4.5, 1.2, 1.8);
      ctx.closePath();
    }, 0);
  }

  rabbitEar(ctx, -2.5, -4.2, earFront, c.coat, innerEar, earLen);

  drawEye(ctx, 2.2, -1.5, look.shut, 1.5);

  // Cute pink nose
  shape(ctx, '#eb9294', () => ctx.ellipse(6.8, 0.3, 1.3, 1, 0, 0, Math.PI * 2), 0.7);
}

function cottonTail(ctx: Ctx, x: number, y: number, fill: string, r = 4): void {
  shape(ctx, fill, () => {
    ctx.arc(x, y, r, 0, Math.PI * 2);
  }, 1.3);
}

function earthMound(ctx: Ctx, wiggle = 0): void {
  shape(ctx, '#8b623d', () => {
    ctx.moveTo(-17, 0);
    ctx.bezierCurveTo(-13, -8, -4, -9.5 + wiggle, 0, -9 + wiggle);
    ctx.bezierCurveTo(5, -9.5 + wiggle, 13, -8, 17, 0);
    ctx.closePath();
  }, 1.4);
  shape(ctx, '#6b492c', () => ctx.ellipse(-6, -3, 2.2, 1.2, 0.2, 0, Math.PI * 2), 0);
  shape(ctx, '#6b492c', () => ctx.ellipse(6.5, -2.5, 2.5, 1.3, -0.2, 0, Math.PI * 2), 0);
}

export function drawRabbit(ctx: Ctx, look: Look): void {
  const c = palette('rabbit', look);
  const { mode, phase } = look;
  const sage = c.accent ?? '#628d57';
  const lightPatch = luma(c.patch) > luma(c.coat) + 0.08;
  const tailFill = lightPatch ? c.patch : c.coat;
  const chestFill = lightPatch ? c.patch : c.coat;

  ctx.save();

  if (mode === 'burrow') {
    const p = look.aux ?? 0.15;
    if (p < 0.33) {
      // Phase 1: head-down digging into earth mound, rear + cotton tail up, flying dirt
      const scrab = Math.sin(phase * 18);
      ctx.save();
      ctx.translate(-2, -11);
      ctx.rotate(0.75);
      cottonTail(ctx, -10, -4, tailFill, 4.2);
      shape(ctx, c.coat, () => ctx.ellipse(0, 0, 10, 8, 0, 0, Math.PI * 2));
      ctx.restore();
      // Hind feet braced on ground
      shape(ctx, chestFill, () => ctx.ellipse(-10, -2.2, 5.2, 2.4, -0.2, 0, Math.PI * 2), 1.3);
      // Flying dirt clods kicking up behind
      for (let i = 0; i < 3; i++) {
        const t = (phase * 3 + i * 0.33) % 1;
        const dx = -3 - t * 14;
        const dy = -4 - Math.sin(t * Math.PI) * (9 + i * 2) + scrab * 0.5;
        shape(ctx, i % 2 === 0 ? '#7b5533' : '#a87d52', () => {
          ctx.arc(dx, dy, 1.8 - t * 0.5, 0, Math.PI * 2);
        }, 0.8);
      }
      earthMound(ctx, scrab * 0.5);
    } else if (p < 0.67) {
      // Phase 2: tucked underground inside earth mound
      earthMound(ctx, Math.sin(phase * 10) * 0.6);
    } else {
      // Phase 3: head & tall ears popping out of the earth mound
      const pop = Math.min(1, (p - 0.67) / 0.18);
      const hy = -5 - pop * 11;
      ctx.save();
      ctx.translate(1, hy);
      ctx.rotate(look.gaze * 0.6);
      rabbitHead(ctx, c, look, 0.1, -0.14, 15.5);
      ctx.restore();
      rabbitBow(ctx, 3, hy + 5.5, sage);
      earthMound(ctx);
      // Little front paws resting on rim of mound
      shape(ctx, chestFill, () => ctx.ellipse(-4, -7.5, 2.6, 1.8, 0, 0, Math.PI * 2), 1.2);
      shape(ctx, chestFill, () => ctx.ellipse(5, -7.5, 2.6, 1.8, 0, 0, Math.PI * 2), 1.2);
    }
    ctx.restore();
    return;
  }

  if (mode === 'sleep') {
    // Soft flat bun loaf, ears laid back along spine, eyes shut
    cottonTail(ctx, -12, -5.5, tailFill, 3.6);
    shape(ctx, c.coat, () => {
      ctx.moveTo(-12, -2);
      ctx.bezierCurveTo(-13, -12, -4, -14.5, 3, -13.5);
      ctx.bezierCurveTo(10, -13, 13, -7, 11.5, -2);
      ctx.bezierCurveTo(10, 0, -10, 0, -12, -2);
      ctx.closePath();
    });
    if (lightPatch) {
      shape(ctx, c.patch, () => ctx.ellipse(6.5, -5.5, 3.5, 4.5, 0.2, 0, Math.PI * 2), 0);
    }
    rabbitBow(ctx, 7.5, -4, sage);
    ctx.save();
    ctx.translate(7.5, -8.5);
    ctx.rotate(0.15);
    rabbitHead(ctx, c, { ...look, shut: true }, -1.35, -1.5, 14);
    ctx.restore();
    ctx.restore();
    return;
  }

  if (mode === 'listen') {
    // Standing tall upright on hind legs, tiny front paws tucked, tall ears straight up
    cottonTail(ctx, -7, -6.5, tailFill, 3.8);
    shape(ctx, c.coat, () => {
      ctx.moveTo(-7, -3);
      ctx.bezierCurveTo(-8.5, -14, -5.5, -24, 0.5, -28);
      ctx.bezierCurveTo(6.5, -27, 8, -15, 6.5, -3);
      ctx.bezierCurveTo(5, 0, -5.5, 0, -7, -3);
      ctx.closePath();
    });
    if (lightPatch) {
      shape(ctx, c.patch, () => ctx.ellipse(3.8, -16, 3.2, 7.5, 0.05, 0, Math.PI * 2), 0);
    }
    // Big hind foot flat on y = 0
    shape(ctx, chestFill, () => ctx.ellipse(1.5, -2, 6.5, 2.3, 0, 0, Math.PI * 2), 1.3);
    // Tiny front paws tucked against chest
    shape(ctx, chestFill, () => ctx.ellipse(6.5, -18, 2.4, 1.7, 0.2, 0, Math.PI * 2), 1.1);
    rabbitBow(ctx, 5, -23.5, sage);
    ctx.save();
    ctx.translate(3.5, -29);
    ctx.rotate(look.gaze * 0.7);
    rabbitHead(ctx, c, look, 0.06, -0.06, 15.5);
    ctx.restore();
    ctx.restore();
    return;
  }

  if (mode === 'held') {
    const sway = Math.sin(phase * 3.5) * 0.07;
    ctx.translate(1, -29);
    ctx.rotate(sway);
    ctx.translate(-1, 29);

    cottonTail(ctx, -7, -11, tailFill, 3.8);
    // Dangling big hind feet
    shape(ctx, chestFill, () => ctx.ellipse(-3, 1.5, 2.6, 4.8, 0.15, 0, Math.PI * 2), 1.2);
    shape(ctx, chestFill, () => ctx.ellipse(3.5, 1.8, 2.6, 4.8, -0.1, 0, Math.PI * 2), 1.2);

    shape(ctx, c.coat, () => {
      ctx.moveTo(-7.5, -18);
      ctx.bezierCurveTo(-9.5, -9, -7, -1, 0, -1);
      ctx.bezierCurveTo(7.5, -1, 9, -9, 6.5, -18);
      ctx.bezierCurveTo(5, -23, -5, -23, -7.5, -18);
      ctx.closePath();
    });
    if (lightPatch) {
      shape(ctx, c.patch, () => ctx.ellipse(1.5, -12, 4, 6.5, 0, 0, Math.PI * 2), 0);
    }
    shape(ctx, chestFill, () => ctx.ellipse(-2.5, -16, 2.2, 1.6, 0.3, 0, Math.PI * 2), 1.1);
    shape(ctx, chestFill, () => ctx.ellipse(4.5, -16, 2.2, 1.6, -0.3, 0, Math.PI * 2), 1.1);
    rabbitBow(ctx, 2, -21, sage);

    ctx.save();
    ctx.translate(1.5, -27);
    ctx.rotate(0.15);
    rabbitHead(ctx, c, look, -0.5, -0.8, 15);
    ctx.restore();
    ctx.restore();
    return;
  }

  // Stand, sit, walk, hop, binky, fall
  const hopping = mode === 'walk' || mode === 'hop';
  const binky = mode === 'binky';
  const falling = mode === 'fall';

  let lift = 0;
  let tilt = 0;
  if (hopping) {
    const p = look.aux !== undefined ? look.aux : (phase % 1);
    const arc = Math.sin(Math.min(1, Math.max(0, p)) * Math.PI);
    // When aux is driven by the engine, pet.y already carries the vertical hop arc.
    lift = look.aux !== undefined ? 0 : arc * 7;
    tilt = -arc * 0.28;
  } else if (binky) {
    const b = look.aux !== undefined ? look.aux : (phase % 1);
    const arc = Math.sin(Math.min(1, Math.max(0, b)) * Math.PI);
    lift = look.aux !== undefined ? 0 : 2 + arc * 7;
    tilt = Math.sin(b * Math.PI * 2) * 0.45;
  }

  ctx.save();
  ctx.translate(0, -lift);
  ctx.translate(0, -11);
  ctx.rotate(tilt);
  ctx.translate(0, 11);

  cottonTail(ctx, -11.5, -8.5, tailFill, 4.1);

  // Far hind foot
  if (binky) {
    const kick = Math.sin(phase * 14) * 3;
    shape(ctx, c.shade, () => ctx.ellipse(-10, -2 + kick * 0.4, 5.5, 2.4, -0.55, 0, Math.PI * 2), 1.2);
  } else if (lift > 2 || falling) {
    shape(ctx, c.shade, () => ctx.ellipse(-9, -1, 5.5, 2.3, -0.45, 0, Math.PI * 2), 1.2);
  }

  // Plump pear-shaped bun body (back height ~21-22 px)
  shape(ctx, c.coat, () => {
    ctx.moveTo(-11, -5);
    ctx.bezierCurveTo(-12.5, -16.5, -4, -22, 3, -20.5);
    ctx.bezierCurveTo(9.5, -19, 10.5, -10, 8.5, -4);
    ctx.bezierCurveTo(6.5, 0, -8.5, 0, -11, -5);
    ctx.closePath();
  });

  if (lightPatch) {
    shape(ctx, c.patch, () => ctx.ellipse(5.8, -11, 3.6, 5.8, 0.15, 0, Math.PI * 2), 0);
  }

  // Near hind foot
  if (binky) {
    const kick = Math.sin(phase * 14) * 3.5;
    shape(ctx, chestFill, () => ctx.ellipse(-6, -1 - kick * 0.4, 5.8, 2.5, -0.35, 0, Math.PI * 2), 1.3);
  } else if (lift > 2 || falling) {
    shape(ctx, chestFill, () => ctx.ellipse(-5.5, -0.5, 6, 2.4, -0.35, 0, Math.PI * 2), 1.3);
  } else {
    shape(ctx, chestFill, () => ctx.ellipse(-3, -2.1, 6.2, 2.3, 0, 0, Math.PI * 2), 1.3);
  }

  // Front paws
  const frontY = lift > 2 || binky || falling ? -3.5 : -1.8;
  const frontX = lift > 2 || binky ? 9.5 : 7;
  shape(ctx, c.shade, () => ctx.ellipse(frontX + 1.8, frontY - 0.3, 2.6, 1.8, lift > 2 ? 0.35 : 0, 0, Math.PI * 2), 1.1);
  shape(ctx, chestFill, () => ctx.ellipse(frontX, frontY, 2.7, 1.8, lift > 2 ? 0.35 : 0, 0, Math.PI * 2), 1.2);

  rabbitBow(ctx, 7.5, -13.5, sage);

  const earSweep = binky ? -0.65 : lift > 2 ? -0.45 : falling ? -0.55 : mode === 'sit' ? -0.25 : -0.15;
  ctx.save();
  ctx.translate(6.5, -20.5);
  ctx.rotate(look.gaze);
  rabbitHead(ctx, c, look, earSweep + 0.2, earSweep - 0.05, 15.5);
  ctx.restore();

  ctx.restore();
  ctx.restore();
}

export function rabbitOutline(mode: Mode): HitPoly {
  switch (mode) {
    case 'sleep':
      return [[-13, 0], [-13, -12], [0, -15], [13, -11], [13, 0]];
    case 'listen':
      return [[-8, 0], [-8, -28], [-2, -48], [6, -48], [10, -28], [8, 0]];
    case 'burrow':
      return [[-17, 0], [-14, -15], [-4, -29], [8, -29], [16, -9], [17, 0]];
    case 'binky':
      return [[-15, -4], [-14, -29], [2, -44], [14, -36], [14, -8], [6, -3]];
    case 'held':
      return [[-8, 4], [-8, -24], [-3, -38], [8, -36], [8, -22], [7, 4]];
    default:
      return [[-13, 0], [-13, -21], [-2, -39], [7, -40], [14, -23], [12, 0]];
  }
}
