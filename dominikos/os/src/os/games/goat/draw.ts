// Drawing dispatcher for all ten Desktop Zoo animals plus the original red-scarfed goat.
// Flat warm shapes, 1.5 px brown ink outline, drawn facing right with feet on y = 0.
import type { Mode } from './core';
import { SPECIES, type CoatPalette, type PetKind } from './species';
import { INK, shape, type Ctx, type HitPoly, type Look } from './art/shared';
import { catOutline, dogOutline, drawCat, drawDog, drawRabbit, rabbitOutline } from './art/furry';
import { capybaraOutline, drawCapybara, drawHyrax, drawTortoise, hyraxOutline, tortoiseOutline } from './art/chill';
import { birdOutline, drawBird, drawSloth, drawSnake, slothOutline, snakeOutline } from './art/acrobats';

export type { HitPoly, Look } from './art/shared';

const HORN = '#d6a85a';
const HOOF = '#3b2a22';
const SCARF = '#d3342a';
const SCARF_DARK = '#9c1f1d';

/** Visual scale factors so all ten species stand in exact proportion to the 44 px goat. */
const ART_SCALE: Record<PetKind, number> = {
  goat: 1,
  capybara: 0.93,
  dog: 0.82,
  sloth: 1,
  cat: 0.78,
  rabbit: 0.78,
  hyrax: 1,
  tortoise: 1,
  bird: 0.88,
  snake: 1,
};

/** A thin jointed leg from hip to hoof. */
function leg(
  ctx: Ctx,
  hx: number,
  hy: number,
  fx: number,
  fy: number,
  far: boolean,
  bend: number,
  c: CoatPalette,
): void {
  const kx = (hx + fx) / 2 + bend;
  const ky = (hy + fy) / 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const trace = () => {
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(kx, ky);
    ctx.lineTo(fx, fy - 2.4);
  };
  trace();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 5;
  ctx.stroke();
  trace();
  ctx.strokeStyle = far ? c.shade : c.coat;
  ctx.lineWidth = 2.4;
  ctx.stroke();
  shape(ctx, HOOF, () => {
    ctx.moveTo(fx - 1.8, fy - 3);
    ctx.lineTo(fx + 1.8, fy - 3);
    ctx.lineTo(fx + 2.6, fy);
    ctx.lineTo(fx - 2.2, fy);
    ctx.closePath();
  }, 0.8);
}

function horn(ctx: Ctx, dx: number, fill: string): void {
  shape(ctx, fill, () => {
    ctx.moveTo(2 + dx, -5);
    ctx.bezierCurveTo(1 + dx, -13, -7 + dx, -15, -12 + dx, -9);
    ctx.bezierCurveTo(-7 + dx, -11, -3 + dx, -9, -2.5 + dx, -3.5);
    ctx.closePath();
  }, 1.3);
}

/** The goat's head, around the middle of the skull. */
function head(ctx: Ctx, look: Look, ears: number, c: CoatPalette): void {
  const chewing = look.mode === 'chew';
  const jaw = chewing ? Math.abs(Math.sin(look.phase * 9)) * 1.8 : 0;
  horn(ctx, 4, '#b8894a');
  // beard
  shape(ctx, c.shade, () => {
    ctx.moveTo(10, 4.5 + jaw);
    ctx.quadraticCurveTo(12, 11 + jaw, 8, 16.5 + jaw);
    ctx.quadraticCurveTo(7.5, 11, 4, 5);
    ctx.closePath();
  }, 1.2);
  if (jaw) {
    shape(ctx, c.coat, () => {
      ctx.moveTo(2, 3);
      ctx.quadraticCurveTo(8, 8 + jaw, 11.5, 5 + jaw);
      ctx.lineTo(9, 3);
      ctx.closePath();
    }, 1.2);
  }
  // face: a round skull running into a long blunt muzzle
  shape(ctx, c.coat, () => {
    ctx.moveTo(-5.5, -1);
    ctx.bezierCurveTo(-5.5, -8, 3, -9, 6, -4);
    ctx.lineTo(12, 0.5);
    ctx.bezierCurveTo(14.5, 3, 12.5, 7, 9, 6);
    ctx.bezierCurveTo(2, 6, -5.5, 5, -5.5, -1);
    ctx.closePath();
  });
  // brown cheek and brow, so the face reads on pale things
  shape(ctx, c.patch, () => {
    ctx.moveTo(-4.8, -1.5);
    ctx.bezierCurveTo(-5, -7.5, 2.5, -8.5, 5, -4.2);
    ctx.bezierCurveTo(4, -1, 1, 2, -2, 3);
    ctx.bezierCurveTo(-4, 2.5, -4.8, 1, -4.8, -1.5);
    ctx.closePath();
  }, 0);
  horn(ctx, 0, HORN);
  // ear, out sideways
  ctx.save();
  ctx.translate(-3, -3);
  ctx.rotate(ears);
  shape(ctx, c.patch, () => {
    ctx.moveTo(0, -1.5);
    ctx.quadraticCurveTo(-7, -3, -11, 1.5);
    ctx.quadraticCurveTo(-5, 4.5, 0, 2);
    ctx.closePath();
  }, 1.2);
  ctx.restore();
  // eye with the flat goat pupil
  if (look.shut) {
    ctx.beginPath();
    ctx.moveTo(1, -2.2);
    ctx.quadraticCurveTo(3, -0.8, 5, -2.2);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = INK;
    ctx.stroke();
  } else {
    shape(ctx, '#ffd45c', () => ctx.ellipse(3, -2.4, 2.6, 2.3, 0, 0, Math.PI * 2), 0.9);
    ctx.fillStyle = INK;
    ctx.fillRect(1.9, -3, 2.8, 1.3);
  }
  // nostril and mouth
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.ellipse(11.3, 1.8, 0.8, 1.1, -0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(12.4, 4.2);
  ctx.quadraticCurveTo(9, 3.4, 7.5, 4.4);
  ctx.lineWidth = 0.9;
  ctx.strokeStyle = INK;
  ctx.stroke();
}

function scarf(ctx: Ctx, x: number, y: number, flap: number, hang: boolean): void {
  // the loose end
  shape(ctx, SCARF_DARK, () => {
    ctx.moveTo(x - 1, y);
    if (hang) {
      ctx.quadraticCurveTo(x + 2, y + 7, x - 1 + flap, y + 13);
      ctx.lineTo(x - 6 + flap, y + 11);
      ctx.quadraticCurveTo(x - 4, y + 6, x - 5, y + 2);
    } else {
      ctx.quadraticCurveTo(x - 6, y - 1 + flap, x - 13, y + 1 - flap);
      ctx.lineTo(x - 11, y + 6 - flap);
      ctx.quadraticCurveTo(x - 6, y + 4 + flap, x - 2, y + 4);
    }
    ctx.closePath();
  }, 1.2);
  // the turn round the neck
  shape(ctx, SCARF, () => {
    ctx.moveTo(x - 3.5, y - 4.5);
    ctx.quadraticCurveTo(x + 1, y + 1, x + 8, y + 0.5);
    ctx.quadraticCurveTo(x + 8.5, y + 3.5, x + 6, y + 5);
    ctx.quadraticCurveTo(x - 2, y + 5, x - 5.5, y - 1.5);
    ctx.closePath();
  }, 1.2);
}

export function drawGoat(ctx: Ctx, look: Look): void {
  const c = look.coat ?? SPECIES.goat.coats[0];
  const { mode, phase } = look;
  const lying = mode === 'sit' || mode === 'sleep';
  const held = mode === 'held';
  const falling = mode === 'fall' || mode === 'leap';
  const moving = mode === 'walk' || mode === 'climb';
  const stride = phase * Math.PI * 2;
  const bob = moving ? Math.abs(Math.sin(stride)) * -0.9 : 0;

  ctx.save();
  if (held) {
    // hanging by the scruff: the back end swings below
    ctx.translate(6, -24);
    ctx.rotate(-0.85 + Math.sin(phase * 4) * 0.08);
    ctx.translate(-6, 24);
  }
  const drop = lying ? 9.5 : 0;
  const by = -19 + drop + bob;

  const feet: [number, number, number, number][] = [
    [-12, -13, 0, -2.5], [7, 7.5, 0, 0.8], [-8, -8, 0, -2.5], [10, 11, 0, 0.8],
  ];
  if (moving) {
    const offs = [0, 0.25, 0.5, 0.75];
    feet.forEach((f, i) => {
      const a = stride + offs[i] * Math.PI * 2;
      f[1] += Math.sin(a) * 3.2;
      f[2] = -Math.max(0, Math.cos(a)) * 3;
    });
  } else if (falling) {
    feet[0][1] = -18; feet[2][1] = -13; feet[1][1] = 13; feet[3][1] = 17;
    feet.forEach((f) => { f[2] = -3; });
  } else if (held) {
    feet.forEach((f, i) => { f[1] = f[0] - 8 + Math.sin(phase * 6 + i * 1.7) * 2.4; f[2] = -7 + (i % 2); f[3] = 0; });
  } else if (mode === 'chew') {
    const kick = Math.sin(phase * 7) * 3;
    feet[0][1] = -13 + kick; feet[2][1] = -8 - kick; feet[1][1] = 12; feet[3][1] = 16;
    feet[1][2] = feet[3][2] = -6;
  }

  if (!lying) {
    leg(ctx, feet[0][0], by + 3, feet[0][1], feet[0][2], true, feet[0][3], c);
    leg(ctx, feet[1][0], by + 3, feet[1][1], feet[1][2], true, feet[1][3], c);
  }

  // tail, up and cheeky
  shape(ctx, c.coat, () => {
    ctx.moveTo(-14, by - 4);
    ctx.quadraticCurveTo(-20, by - 8, -18.5, by - 13);
    ctx.quadraticCurveTo(-13, by - 11, -10, by - 7);
    ctx.closePath();
  }, 1.3);

  // neck, under the body so they join without a seam
  const low = mode === 'sleep';
  const hx = low ? 15 : mode === 'chew' ? 14.5 : 12.5;
  const hy = low ? -9 : mode === 'chew' ? -31 : -33 + drop + bob;
  shape(ctx, c.coat, () => {
    ctx.moveTo(1, by - 6);
    ctx.quadraticCurveTo(6, hy + 2, hx - 4, hy - 1);
    ctx.lineTo(hx + 3, hy + 4);
    ctx.quadraticCurveTo(12, by - 1, 12, by + 3);
    ctx.closePath();
  });

  // barrel of a body
  shape(ctx, c.coat, () => {
    ctx.moveTo(-16, by - 1);
    ctx.bezierCurveTo(-17, by - 9, -8, by - 9.5, -2, by - 8);
    ctx.bezierCurveTo(4, by - 9, 14, by - 8, 13.5, by + 1);
    ctx.bezierCurveTo(13, by + 9, 4, by + 8.5, -3, by + 8);
    ctx.bezierCurveTo(-11, by + 9, -15.5, by + 6, -16, by - 1);
    ctx.closePath();
  });
  // saddle patch
  shape(ctx, c.patch, () => {
    ctx.moveTo(-9, by - 7.8);
    ctx.bezierCurveTo(-5, by - 9, 0, by - 8, 3, by - 8);
    ctx.bezierCurveTo(3, by - 1, -1, by + 1.5, -5, by - 0.5);
    ctx.bezierCurveTo(-8, by - 2, -9.5, by - 5, -9, by - 7.8);
    ctx.closePath();
  }, 0);

  if (lying) {
    for (const x of [-10, 6]) {
      shape(ctx, c.shade, () => ctx.ellipse(x, -2.8, 6, 2.8, 0, 0, Math.PI * 2), 1.2);
      shape(ctx, HOOF, () => ctx.ellipse(x + 6, -1.8, 2, 1.8, 0, 0, Math.PI * 2), 0);
    }
  } else {
    leg(ctx, feet[2][0], by + 4, feet[2][1], feet[2][2], false, feet[2][3], c);
    leg(ctx, feet[3][0], by + 4, feet[3][1], feet[3][2], false, feet[3][3], c);
  }

  const flap = moving ? Math.sin(stride * 2) * 1.2 : falling ? -5 : held ? Math.sin(phase * 5) * 2 : 0;
  if (!low) scarf(ctx, hx - 4.5, hy + 6, flap, held || lying);

  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate(low ? 0.35 : mode === 'chew' ? -0.25 : look.gaze);
  head(ctx, low ? { ...look, shut: true } : look, falling ? 0.75 : low ? -0.35 : -0.05, c);
  ctx.restore();
  if (low) scarf(ctx, 7, -12, 0, false);
  ctx.restore();
}

export function goatOutline(mode: Mode): HitPoly {
  if (mode === 'sleep') return [[-18, -18], [8, -22], [30, -14], [30, -1], [-18, -1]];
  if (mode === 'sit') return [[-18, -20], [4, -24], [12, -34], [28, -20], [14, -2], [-18, -2]];
  if (mode === 'held') return [[-14, -22], [8, -44], [30, -34], [22, -12], [2, 0], [-14, -2]];
  return [[-18, -30], [4, -28], [10, -44], [28, -30], [22, -20], [13, -11], [-16, -11]];
}

export function drawPet(ctx: Ctx, kind: PetKind, look: Look): void {
  const s = ART_SCALE[kind];
  ctx.save();
  if (s !== 1) ctx.scale(s, s);
  switch (kind) {
    case 'goat': drawGoat(ctx, look); break;
    case 'cat': drawCat(ctx, look); break;
    case 'dog': drawDog(ctx, look); break;
    case 'rabbit': drawRabbit(ctx, look); break;
    case 'capybara': drawCapybara(ctx, look); break;
    case 'hyrax': drawHyrax(ctx, look); break;
    case 'tortoise': drawTortoise(ctx, look); break;
    case 'snake': drawSnake(ctx, look); break;
    case 'bird': drawBird(ctx, look); break;
    case 'sloth': drawSloth(ctx, look); break;
  }
  ctx.restore();
}

export function petOutline(kind: PetKind, mode: Mode, look?: Look): HitPoly {
  const raw = (() => {
    switch (kind) {
      case 'goat': return goatOutline(mode);
      case 'cat': return catOutline(mode);
      case 'dog': return dogOutline(mode);
      case 'rabbit': return rabbitOutline(mode);
      case 'capybara': return capybaraOutline(mode);
      case 'hyrax': return hyraxOutline(mode);
      case 'tortoise': return tortoiseOutline(mode);
      case 'snake': return snakeOutline(mode, look);
      case 'bird': return birdOutline(mode);
      case 'sloth': return slothOutline(mode);
    }
  })();
  const s = ART_SCALE[kind];
  if (s === 1) return raw;
  return raw.map(([x, y]) => [Math.round(x * s), Math.round(y * s)] as const);
}
