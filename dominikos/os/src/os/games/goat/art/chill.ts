// Chill desktop zoo animals: capybara, hyrax, and tortoise.
// All three face right with feet/bottom resting on y = 0, centred near x = 0.
import type { Mode } from '../core';
import { SPECIES } from '../species';
import { drawEye, INK, shape, strokeOnly, type Ctx, type HitPoly, type Look } from './shared';

// ---------------------------------------------------------------------------
// Capybara (~40 px back height, ~58 px long, mandarin on head)
// ---------------------------------------------------------------------------

function capyLeg(
  ctx: Ctx,
  hx: number,
  hy: number,
  fx: number,
  fy: number,
  fill: string,
  paw: string,
): void {
  const mx = (hx + fx) / 2;
  const my = (hy + fy) / 2;
  shape(ctx, fill, () => {
    ctx.moveTo(hx - 3.2, hy);
    ctx.quadraticCurveTo(mx - 3, my, fx - 2.6, fy - 2);
    ctx.lineTo(fx - 2.8, fy);
    ctx.lineTo(fx + 3, fy);
    ctx.lineTo(fx + 2.6, fy - 2.2);
    ctx.quadraticCurveTo(mx + 3, my, hx + 3.2, hy);
    ctx.closePath();
  }, 1.4);
  shape(ctx, paw, () => {
    ctx.moveTo(fx - 2.4, fy - 1.5);
    ctx.lineTo(fx + 2.8, fy - 1.5);
    ctx.lineTo(fx + 2.8, fy);
    ctx.lineTo(fx - 2.4, fy);
    ctx.closePath();
  }, 0.8);
}

function drawMandarin(ctx: Ctx, x: number, y: number, colour: string): void {
  // Small green leaf beside the stem
  shape(ctx, '#5d9e44', () => {
    ctx.moveTo(x + 0.5, y - 4.2);
    ctx.quadraticCurveTo(x + 5, y - 8.5, x + 7.2, y - 4.8);
    ctx.quadraticCurveTo(x + 3.5, y - 2.5, x + 0.5, y - 4.2);
    ctx.closePath();
  }, 1.1);
  // Mandarin fruit
  shape(ctx, colour, () => {
    ctx.ellipse(x, y, 5.4, 4.4, 0, 0, Math.PI * 2);
  }, 1.3);
  // Warm highlight and tiny stem dimple
  ctx.fillStyle = '#ffd588';
  ctx.beginPath();
  ctx.ellipse(x - 1.8, y - 1.5, 1.5, 0.9, -0.4, 0, Math.PI * 2);
  ctx.fill();
  strokeOnly(ctx, () => {
    ctx.moveTo(x - 0.5, y - 4);
    ctx.lineTo(x + 0.5, y - 4.4);
  }, 1.1);
}

function drawCapyHead(
  ctx: Ctx,
  coat: string,
  shade: string,
  patch: string,
  accent: string,
  shut: boolean,
  deadpan: boolean,
): void {
  // Far ear peeking slightly behind the crown
  shape(ctx, shade, () => {
    ctx.ellipse(1.5, -6.5, 2.7, 3.3, -0.45, 0, Math.PI * 2);
  }, 1.3);

  // Blocky brick-shaped capybara head with flat top crown and blunt snout
  shape(ctx, coat, () => {
    ctx.moveTo(-7, 2);
    ctx.bezierCurveTo(-7, -6.5, -1, -8.5, 4, -8.5);
    ctx.lineTo(13.5, -8.2);
    ctx.quadraticCurveTo(19, -7.8, 20.5, -2.5);
    ctx.lineTo(21.5, 3);
    ctx.quadraticCurveTo(21.5, 7, 17, 7.2);
    ctx.lineTo(2, 7.5);
    ctx.quadraticCurveTo(-5, 7.5, -7, 2);
    ctx.closePath();
  });

  // Dark blunt snout patch
  shape(ctx, patch, () => {
    ctx.moveTo(15.5, -4);
    ctx.quadraticCurveTo(20.5, -3.5, 21.3, 2.6);
    ctx.quadraticCurveTo(21.3, 6.6, 17, 6.9);
    ctx.quadraticCurveTo(13.5, 6.2, 13.8, 1);
    ctx.quadraticCurveTo(14, -3, 15.5, -4);
    ctx.closePath();
  }, 0);

  // Re-stroke front snout edge cleanly over the patch
  strokeOnly(ctx, () => {
    ctx.moveTo(14.5, -8);
    ctx.quadraticCurveTo(19.2, -7.6, 20.5, -2.5);
    ctx.lineTo(21.5, 3);
    ctx.quadraticCurveTo(21.5, 7, 17, 7.2);
    ctx.lineTo(12.5, 7.3);
  });

  // Near small rounded ear pinned slightly back
  shape(ctx, coat, () => {
    ctx.ellipse(-1.8, -5.8, 3, 3.6, -0.5, 0, Math.PI * 2);
  }, 1.3);
  shape(ctx, shade, () => {
    ctx.ellipse(-1.5, -5.5, 1.5, 2, -0.5, 0, Math.PI * 2);
  }, 0);

  // Eye: peacefully shut, or calm stoic half-lidded gaze
  const ex = 7.2;
  const ey = -3.4;
  if (shut) {
    strokeOnly(ctx, () => {
      ctx.moveTo(ex - 2.3, ey + 0.4);
      ctx.quadraticCurveTo(ex, ey + 1.9, ex + 2.3, ey + 0.3);
    }, 1.2);
  } else {
    ctx.fillStyle = '#fff9ee';
    ctx.beginPath();
    ctx.ellipse(ex, ey + 0.5, 2.2, 1.6, 0, 0, Math.PI);
    ctx.fill();
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(ex + 0.3, ey + 0.6, 1.1, 0, Math.PI * 2);
    ctx.fill();
    // Heavy flat stoic eyelid, lowered even further when held
    const lidY = deadpan ? ey + 0.25 : ey - 0.1;
    strokeOnly(ctx, () => {
      ctx.moveTo(ex - 2.5, lidY);
      ctx.lineTo(ex + 2.5, lidY + (deadpan ? 0.1 : -0.15));
    }, 1.4);
  }

  // Nostril and calm mouth line
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.ellipse(19.2, -0.8, 0.9, 1.2, -0.35, 0, Math.PI * 2);
  ctx.fill();
  strokeOnly(ctx, () => {
    ctx.moveTo(20.6, 4.2);
    ctx.quadraticCurveTo(17.5, 3.8, 15.2, 4.8);
  }, 1);

  // Mandarin balanced calmly on the flat crown
  drawMandarin(ctx, 7.5, -12.6, accent);
}

function drawCapyBodyAndLegs(
  ctx: Ctx,
  look: Look,
  coat: string,
  shade: string,
  patch: string,
  accent: string,
): void {
  const { mode, phase } = look;
  const lying = mode === 'sit' || mode === 'sleep';
  const bathing = mode === 'bath';
  const falling = mode === 'fall' || mode === 'leap';
  const held = mode === 'held';
  const walking = mode === 'walk' || mode === 'climb';
  const stride = phase * Math.PI * 2;
  const bob = walking ? Math.abs(Math.sin(stride)) * -0.7 : 0;
  const drop = mode === 'sleep' ? 12.5 : mode === 'sit' ? 9.5 : 0;
  const by = -25 + drop + bob;

  // Four sturdy short legs
  const feet: [number, number, number][] = [
    [-19, -19.5, 0],
    [8, 8.5, 0],
    [-13.5, -14, 0],
    [12.5, 13, 0],
  ];
  if (walking) {
    const offs = [0, 0.45, 0.5, 0.95];
    feet.forEach((f, i) => {
      const a = stride + offs[i] * Math.PI * 2;
      f[1] += Math.sin(a) * 3.2;
      f[2] = -Math.max(0, Math.cos(a)) * 2.6;
    });
  } else if (falling) {
    feet[0][1] = -22;
    feet[1][1] = 11;
    feet[2][1] = -16;
    feet[3][1] = 16;
    feet.forEach((f) => { f[2] = -2.5; });
  } else if (held) {
    feet.forEach((f, i) => {
      f[1] = f[0] - 1.5 + Math.sin(phase * 3.5 + i) * 0.6;
      f[2] = 6;
    });
  }

  if (!lying && !bathing) {
    capyLeg(ctx, feet[0][0], by + 9, feet[0][1], feet[0][2], shade, patch);
    capyLeg(ctx, feet[1][0], by + 9, feet[1][1], feet[1][2], shade, patch);
  }

  // Heavy long barrel body, rounded rump with no tail
  shape(ctx, coat, () => {
    ctx.moveTo(-27.5, by + 1);
    ctx.bezierCurveTo(-28, by - 11.5, -18, by - 14.5, -5, by - 14);
    ctx.bezierCurveTo(6, by - 14.5, 15, by - 12, 16, by - 1);
    ctx.bezierCurveTo(16.5, by + 10.5, 6, by + 12.5, -6, by + 12);
    ctx.bezierCurveTo(-19, by + 12.5, -27, by + 10, -27.5, by + 1);
    ctx.closePath();
  });

  // Soft underside belly shading
  shape(ctx, shade, () => {
    ctx.moveTo(-22, by + 7.5);
    ctx.quadraticCurveTo(-5, by + 12.2, 11.5, by + 7.5);
    ctx.quadraticCurveTo(-5, by + 9.5, -22, by + 7.5);
    ctx.closePath();
  }, 0);

  if (lying) {
    for (const px of [-15, 7]) {
      shape(ctx, shade, () => ctx.ellipse(px, -2.5, 5.5, 2.5, 0, 0, Math.PI * 2), 1.2);
    }
  } else if (!bathing) {
    capyLeg(ctx, feet[2][0], by + 9.5, feet[2][1], feet[2][2], coat, patch);
    capyLeg(ctx, feet[3][0], by + 9.5, feet[3][1], feet[3][2], coat, patch);
  }

  // Thick continuous neck bridging barrel to head
  const hx = mode === 'sleep' ? 15 : 11.5;
  const hy = mode === 'sleep' ? -7.5 : bathing ? -33 : -35 + drop + bob;
  shape(ctx, coat, () => {
    ctx.moveTo(2, by - 13);
    ctx.quadraticCurveTo(8, hy - 5, hx + 1, hy - 4);
    ctx.lineTo(hx + 6, hy + 5);
    ctx.quadraticCurveTo(15, by + 3, 13.5, by + 9);
    ctx.closePath();
  }, 0);
  // Top neck stroke for seamless outline
  strokeOnly(ctx, () => {
    ctx.moveTo(2.5, by - 13.2);
    ctx.quadraticCurveTo(7.5, hy - 6, hx - 2, hy - 6);
  });

  ctx.save();
  ctx.translate(hx, hy);
  const headTilt = mode === 'sleep' ? 0.08 : held ? 0.1 : bathing ? -0.05 : look.gaze * 0.6;
  ctx.rotate(headTilt);
  drawCapyHead(ctx, coat, shade, patch, accent, look.shut || mode === 'sleep' || bathing, held);
  ctx.restore();
}

export function drawCapybara(ctx: Ctx, look: Look): void {
  const palette = look.coat ?? SPECIES.capybara.coats[0];
  const { coat, shade, patch } = palette;
  const accent = palette.accent ?? '#f28c28';

  if (look.mode === 'bath') {
    const sink = (look.aux ?? 1) * 19;
    // Clip at the taskbar waterline y = 0 so the lower half submerges seamlessly
    ctx.save();
    ctx.beginPath();
    ctx.rect(-46, -68, 96, 68);
    ctx.clip();
    ctx.translate(0, sink);
    drawCapyBodyAndLegs(ctx, look, coat, shade, patch, accent);
    ctx.restore();

    // Calm rippling warm water line at y = -1
    const drift = Math.sin(look.phase * 2.2) * 2.5;
    shape(ctx, '#dfecea', () => {
      ctx.ellipse(drift * 0.4, -0.5, 31, 2.1, 0, Math.PI, Math.PI * 2);
    }, 0);
    strokeOnly(ctx, () => {
      ctx.moveTo(-33 + drift * 0.4, -1);
      ctx.quadraticCurveTo(-15, -2.4, 0, -1);
      ctx.quadraticCurveTo(16, 0.2, 33 - drift * 0.4, -1);
    }, 1.3);
    strokeOnly(ctx, () => {
      ctx.moveTo(-22 - drift * 0.6, -2.8);
      ctx.quadraticCurveTo(-14, -3.5, -6 - drift * 0.3, -2.8);
      ctx.moveTo(9 + drift * 0.5, -2.6);
      ctx.quadraticCurveTo(17, -3.4, 25 + drift * 0.3, -2.6);
    }, 1, '#f7f2e7');

    // Soft curling cream-white steam wisps rising gently above
    for (let i = 0; i < 3; i++) {
      const t = (look.phase * 0.65 + i * 0.33) % 1;
      const sx = -14 + i * 13 + Math.sin(t * Math.PI * 2 + i) * 3;
      const sy = -28 - t * 26;
      const alpha = Math.sin(t * Math.PI) * 0.85;
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      strokeOnly(ctx, () => {
        ctx.moveTo(sx, sy + 7);
        ctx.bezierCurveTo(sx - 3.5, sy + 3, sx + 3.5, sy - 2, sx - 1, sy - 6);
      }, 2.2, '#fbf6ea');
      ctx.restore();
    }
    return;
  }

  ctx.save();
  if (look.mode === 'held') {
    ctx.translate(0, -28);
    ctx.rotate(-0.14 + Math.sin(look.phase * 3) * 0.04);
    ctx.translate(0, 28);
  }
  drawCapyBodyAndLegs(ctx, look, coat, shade, patch, accent);
  ctx.restore();
}

export function capybaraOutline(mode: Mode): HitPoly {
  if (mode === 'bath') {
    return [
      [-28, 0],
      [-27, -14],
      [-12, -20],
      [6, -20],
      [12, -26],
      [28, -26],
      [33, -18],
      [33, -8],
      [26, 0],
    ];
  }
  if (mode === 'sleep') {
    return [
      [-28, 0],
      [-27, -18],
      [-12, -26],
      [8, -26],
      [22, -20],
      [35, -14],
      [36, -3],
      [26, 0],
    ];
  }
  if (mode === 'sit') {
    return [
      [-28, -2],
      [-27, -20],
      [-12, -29],
      [6, -29],
      [12, -34],
      [28, -34],
      [33, -25],
      [32, -16],
      [16, -2],
    ];
  }
  if (mode === 'held') {
    return [
      [-27, -4],
      [-28, -28],
      [-10, -40],
      [10, -42],
      [28, -40],
      [34, -28],
      [24, -10],
      [-14, 0],
    ];
  }
  return [
    [-28, -12],
    [-28, -32],
    [-12, -39],
    [7, -39],
    [13, -44],
    [29, -43],
    [33, -34],
    [32, -25],
    [16, -12],
    [15, 0],
    [-22, 0],
  ];
}

// ---------------------------------------------------------------------------
// Hyrax (~20 px back height, ~26 px long, buttercup behind ear)
// ---------------------------------------------------------------------------

function drawButtercup(ctx: Ctx, x: number, y: number, colour: string): void {
  shape(ctx, '#5d9e44', () => {
    ctx.moveTo(x - 1, y + 1);
    ctx.quadraticCurveTo(x - 5.5, y - 1, x - 4.8, y - 4.2);
    ctx.quadraticCurveTo(x - 1.5, y - 3, x - 1, y + 1);
    ctx.closePath();
  }, 1);
  // Five tiny petals
  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI * 2) / 5 - 0.3;
    const px = x + Math.cos(a) * 1.9;
    const py = y + Math.sin(a) * 1.9;
    shape(ctx, colour, () => {
      ctx.arc(px, py, 1.45, 0, Math.PI * 2);
    }, 0.85);
  }
  ctx.fillStyle = '#a85e22';
  ctx.beginPath();
  ctx.arc(x, y, 1.05, 0, Math.PI * 2);
  ctx.fill();
}

function hyraxPaw(ctx: Ctx, x: number, y: number, fill: string): void {
  shape(ctx, fill, () => {
    ctx.ellipse(x, y - 1.7, 2.4, 1.8, 0, 0, Math.PI * 2);
  }, 1.25);
}

function drawHyraxHead(
  ctx: Ctx,
  coat: string,
  shade: string,
  patch: string,
  accent: string,
  shut: boolean,
  shouting: boolean,
): void {
  // Far tiny rounded ear
  shape(ctx, shade, () => {
    ctx.ellipse(0.5, -5.2, 2.2, 2.4, -0.2, 0, Math.PI * 2);
  }, 1.2);

  // Blunt potato head
  shape(ctx, coat, () => {
    ctx.moveTo(-5.5, 1.5);
    ctx.bezierCurveTo(-5.5, -5, 1.5, -6.5, 5.5, -3.5);
    ctx.quadraticCurveTo(8.5, -1.5, 8.2, 2.2);
    ctx.quadraticCurveTo(7.5, 5.2, 3, 5.2);
    ctx.quadraticCurveTo(-4, 5.2, -5.5, 1.5);
    ctx.closePath();
  });

  // Lighter cheek and muzzle patch
  shape(ctx, patch, () => {
    ctx.ellipse(3.6, 2.4, 3.6, 2.2, -0.1, 0, Math.PI * 2);
  }, 0);

  // Near rounded ear
  shape(ctx, coat, () => {
    ctx.ellipse(-2.5, -4.8, 2.4, 2.6, -0.35, 0, Math.PI * 2);
  }, 1.2);
  shape(ctx, shade, () => {
    ctx.ellipse(-2.3, -4.6, 1.1, 1.3, -0.35, 0, Math.PI * 2);
  }, 0);

  // Buttercup tucked neatly behind the ear
  drawButtercup(ctx, -4.8, -5.2, accent);

  drawEye(ctx, 2.4, -1.1, shut, 1.45);

  // Blunt dark nose
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.ellipse(7.5, 0.7, 1.1, 0.85, 0.2, 0, Math.PI * 2);
  ctx.fill();

  if (shouting) {
    // Open shouting mouth with tiny cute tusk/tooth hint
    shape(ctx, '#682c26', () => {
      ctx.ellipse(5.8, 3.5, 2.4, 2, 0.1, 0, Math.PI * 2);
    }, 1.1);
    ctx.fillStyle = '#fff9ee';
    ctx.beginPath();
    ctx.moveTo(5.2, 1.8);
    ctx.lineTo(5.8, 3.1);
    ctx.lineTo(6.4, 1.8);
    ctx.closePath();
    ctx.fill();
  } else {
    strokeOnly(ctx, () => {
      ctx.moveTo(7.4, 2.8);
      ctx.quadraticCurveTo(5.6, 3.4, 4.4, 2.8);
    }, 0.9);
  }
}

export function drawHyrax(ctx: Ctx, look: Look): void {
  const palette = look.coat ?? SPECIES.hyrax.coats[0];
  const { coat, shade, patch } = palette;
  const accent = palette.accent ?? '#f3c63d';
  const { mode, phase } = look;

  if (mode === 'guard') {
    // Standing tall upright on hind legs (~26 px high), shouting alarm
    const bob = Math.sin(phase * 14) * 0.4;
    hyraxPaw(ctx, -3.5, 0, shade);
    hyraxPaw(ctx, 3.5, 0, coat);
    // Upright plump body
    shape(ctx, coat, () => {
      ctx.moveTo(-7.5, -2);
      ctx.bezierCurveTo(-9, -11, -7, -20 + bob, 0, -21 + bob);
      ctx.bezierCurveTo(6.5, -20 + bob, 8.5, -11, 7, -2);
      ctx.quadraticCurveTo(0, 0, -7.5, -2);
      ctx.closePath();
    });
    shape(ctx, patch, () => {
      ctx.ellipse(2.2, -9.5 + bob * 0.5, 4.4, 7.5, 0, 0, Math.PI * 2);
    }, 0);
    // Front paws tucked onto chest
    hyraxPaw(ctx, 2.5, -10.5 + bob, shade);
    hyraxPaw(ctx, 5, -10 + bob, coat);

    ctx.save();
    ctx.translate(1.5, -21.5 + bob);
    ctx.rotate(-0.12);
    drawHyraxHead(ctx, coat, shade, patch, accent, look.shut, true);
    ctx.restore();
    return;
  }

  if (mode === 'sun') {
    // Flattened wide sunbathing pancake sploot on y = 0
    hyraxPaw(ctx, -15, 0, shade);
    hyraxPaw(ctx, 13, 0, shade);
    shape(ctx, coat, () => {
      ctx.moveTo(-14.5, -1.5);
      ctx.bezierCurveTo(-15, -9, -6, -11, 1, -10.5);
      ctx.bezierCurveTo(8, -10.5, 13.5, -6.5, 13.5, -1.5);
      ctx.quadraticCurveTo(0, 0, -14.5, -1.5);
      ctx.closePath();
    });
    shape(ctx, patch, () => {
      ctx.ellipse(0, -3.2, 8.5, 2.6, 0, 0, Math.PI * 2);
    }, 0);
    hyraxPaw(ctx, -11.5, 0, coat);
    hyraxPaw(ctx, 10, 0, coat);

    ctx.save();
    ctx.translate(9, -5.2);
    ctx.rotate(0.14);
    drawHyraxHead(ctx, coat, shade, patch, accent, true, false);
    ctx.restore();
    return;
  }

  if (mode === 'huddle' || mode === 'sleep') {
    // Extra round cosy bun on y = 0
    shape(ctx, coat, () => {
      ctx.moveTo(-11.5, -2);
      ctx.bezierCurveTo(-12.5, -12, -5.5, -16.5, 1, -16);
      ctx.bezierCurveTo(8, -16, 12, -10, 11.5, -2);
      ctx.quadraticCurveTo(0, 0, -11.5, -2);
      ctx.closePath();
    });
    shape(ctx, patch, () => {
      ctx.ellipse(0, -4, 7.5, 3.2, 0, 0, Math.PI * 2);
    }, 0);
    hyraxPaw(ctx, -5, 0, coat);
    hyraxPaw(ctx, 6.5, 0, coat);

    ctx.save();
    ctx.translate(6.5, -9.2);
    ctx.rotate(mode === 'sleep' ? 0.18 : 0.04);
    drawHyraxHead(ctx, coat, shade, patch, accent, true, false);
    ctx.restore();
    return;
  }

  const held = mode === 'held';
  const dashing = mode === 'dash';
  const walking = mode === 'walk';
  const sitting = mode === 'sit';
  const falling = mode === 'fall' || mode === 'leap';
  const stride = phase * Math.PI * 2;
  const bob = dashing ? Math.abs(Math.sin(stride * 2)) * -1.1 : walking ? Math.abs(Math.sin(stride)) * -0.7 : 0;

  ctx.save();
  if (held) {
    ctx.translate(0, -14);
    ctx.rotate(-0.18 + Math.sin(phase * 4) * 0.07);
    ctx.translate(0, 14);
  } else if (dashing) {
    ctx.translate(0, -8);
    ctx.rotate(-0.07);
    ctx.translate(0, 8);
  }

  const drop = sitting ? 2 : dashing ? 2.5 : 0;
  const by = -11 + drop + bob;
  const stretch = dashing ? 3 : 0;

  // Stubby legs
  const paws: [number, number][] = [
    [-7.5 - stretch * 0.4, 0],
    [5.5 + stretch * 0.4, 0],
    [-4.5 - stretch * 0.4, 0],
    [7.5 + stretch * 0.4, 0],
  ];
  if (walking || dashing) {
    const amp = dashing ? 4.2 : 2.5;
    const lift = dashing ? 3.2 : 1.8;
    const offs = [0, 0.45, 0.5, 0.95];
    paws.forEach((p, i) => {
      const a = stride * (dashing ? 1.5 : 1) + offs[i] * Math.PI * 2;
      p[0] += Math.sin(a) * amp;
      p[1] = -Math.max(0, Math.cos(a)) * lift;
    });
  } else if (falling) {
    paws[0] = [-10, 2.5];
    paws[1] = [8, 2.5];
    paws[2] = [-6, 3.5];
    paws[3] = [10, 3.5];
  } else if (held) {
    paws.forEach((p, i) => {
      p[0] -= 1;
      p[1] = 3.5 + Math.sin(phase * 5 + i) * 0.8;
    });
  }

  if (!sitting) {
    hyraxPaw(ctx, paws[0][0], paws[0][1], shade);
    hyraxPaw(ctx, paws[1][0], paws[1][1], shade);
  }

  // Plump potato body (~26 px total length with head)
  shape(ctx, coat, () => {
    ctx.moveTo(-12.5 - stretch, by + 1);
    ctx.bezierCurveTo(-13 - stretch, by - 7.5, -5.5, by - 9.5, 1, by - 9);
    ctx.bezierCurveTo(7, by - 9, 10 + stretch * 0.6, by - 5.5, 10 + stretch * 0.6, by + 1);
    ctx.bezierCurveTo(10 + stretch * 0.6, by + 7, 4, by + 8.5, -3, by + 8);
    ctx.bezierCurveTo(-9.5, by + 8, -12.5 - stretch, by + 5.5, -12.5 - stretch, by + 1);
    ctx.closePath();
  });

  shape(ctx, patch, () => {
    ctx.ellipse(-1, by + 5.2, 6.5 + stretch * 0.4, 2.3, 0, 0, Math.PI * 2);
  }, 0);

  if (sitting) {
    hyraxPaw(ctx, -4.5, 0, coat);
    hyraxPaw(ctx, 6.5, 0, coat);
  } else {
    hyraxPaw(ctx, paws[2][0], paws[2][1], coat);
    hyraxPaw(ctx, paws[3][0], paws[3][1], coat);
  }

  ctx.save();
  ctx.translate(6.5 + stretch * 0.6, by - 4);
  ctx.rotate(look.gaze * 0.7);
  drawHyraxHead(ctx, coat, shade, patch, accent, look.shut, false);
  ctx.restore();
  ctx.restore();
}

export function hyraxOutline(mode: Mode): HitPoly {
  if (mode === 'guard') {
    return [
      [-9, 0],
      [-9, -15],
      [-5, -26],
      [4, -27],
      [10, -21],
      [8, -6],
      [7, 0],
    ];
  }
  if (mode === 'sun') {
    return [
      [-15, 0],
      [-14, -9],
      [0, -11],
      [14, -9],
      [17, -2],
      [14, 0],
    ];
  }
  if (mode === 'huddle' || mode === 'sleep') {
    return [
      [-12, 0],
      [-12, -11],
      [-4, -16],
      [8, -15],
      [15, -7],
      [13, 0],
    ];
  }
  if (mode === 'dash') {
    return [
      [-16, -2],
      [-15, -14],
      [-2, -17],
      [12, -16],
      [18, -9],
      [16, -1],
    ];
  }
  return [
    [-13, -3],
    [-12, -17],
    [-2, -20],
    [10, -20],
    [15, -14],
    [14, -6],
    [9, 0],
    [-8, 0],
  ];
}

// ---------------------------------------------------------------------------
// Tortoise (~17 px back height, ~26 px long, red ladybird on shell)
// ---------------------------------------------------------------------------

function drawLadybird(ctx: Ctx, x: number, y: number, colour: string, angle = 0): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  // Tiny black head on the right
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc(2.1, -0.3, 1.05, 0, Math.PI * 2);
  ctx.fill();
  // Domed red shell
  shape(ctx, colour, () => {
    ctx.ellipse(-0.2, -0.5, 2.4, 1.85, 0, 0, Math.PI * 2);
  }, 1);
  // Two tiny dots
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc(-1.1, -0.7, 0.52, 0, Math.PI * 2);
  ctx.arc(0.4, -0.9, 0.52, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function tortoiseLeg(ctx: Ctx, x: number, topY: number, footY: number, fill: string): void {
  shape(ctx, fill, () => {
    ctx.moveTo(x - 2.3, topY);
    ctx.lineTo(x - 2.5, footY - 1.2);
    ctx.quadraticCurveTo(x - 2.5, footY, x - 1, footY);
    ctx.lineTo(x + 1.4, footY);
    ctx.quadraticCurveTo(x + 2.6, footY, x + 2.5, footY - 1.2);
    ctx.lineTo(x + 2.1, topY);
    ctx.closePath();
  }, 1.3);
  // Little knee crease
  strokeOnly(ctx, () => {
    ctx.moveTo(x - 1.2, (topY + footY) * 0.5);
    ctx.lineTo(x + 1, (topY + footY) * 0.5);
  }, 0.85);
}

function drawTortoiseShell(
  ctx: Ctx,
  yRim: number,
  coat: string,
  shade: string,
  patch: string,
  accent: string,
  withLadybird: boolean,
  flipped = false,
): void {
  ctx.save();
  if (flipped) {
    // Flip shell vertically so the curved dome peak rests on y = 0 and belly faces up
    ctx.translate(0, -6.4);
    ctx.scale(1, -1);
    ctx.translate(0, 6.4);
  }

  // Flat plastron belly strip
  shape(ctx, patch, () => {
    ctx.moveTo(-10, yRim);
    ctx.lineTo(8, yRim);
    ctx.quadraticCurveTo(9, yRim + 1.6, 7, yRim + 1.8);
    ctx.lineTo(-9, yRim + 1.8);
    ctx.quadraticCurveTo(-11, yRim + 1.6, -10, yRim);
    ctx.closePath();
  }, 1.3);

  // High domed shell
  shape(ctx, patch, () => {
    ctx.moveTo(-11.5, yRim);
    ctx.bezierCurveTo(-11.5, yRim - 8.5, -6.5, yRim - 12.8, -1.5, yRim - 12.8);
    ctx.bezierCurveTo(4, yRim - 12.8, 9, yRim - 8.5, 9.2, yRim);
    ctx.closePath();
  });

  // Shaded marginal rim band along the bottom of the dome
  shape(ctx, shade, () => {
    ctx.moveTo(-10.8, yRim - 0.2);
    ctx.lineTo(-10.5, yRim - 2.3);
    ctx.quadraticCurveTo(-1.5, yRim - 2.8, 8.6, yRim - 2.3);
    ctx.lineTo(8.8, yRim - 0.2);
    ctx.closePath();
  }, 0);

  // Top geometric scute plates filled in coat colour for crisp contrast
  shape(ctx, coat, () => {
    ctx.moveTo(-5.5, yRim - 4);
    ctx.lineTo(-4.2, yRim - 9.8);
    ctx.lineTo(1.4, yRim - 9.8);
    ctx.lineTo(3, yRim - 4);
    ctx.closePath();
  }, 1.15);

  // Geometric scute plate lines across dome and rim
  strokeOnly(ctx, () => {
    // Re-stroke dome outer edge cleanly above the rim band
    ctx.moveTo(-11.5, yRim);
    ctx.bezierCurveTo(-11.5, yRim - 8.5, -6.5, yRim - 12.8, -1.5, yRim - 12.8);
    ctx.bezierCurveTo(4, yRim - 12.8, 9, yRim - 8.5, 9.2, yRim);
    ctx.closePath();
    // Marginal rim line
    ctx.moveTo(-10.8, yRim - 2.3);
    ctx.quadraticCurveTo(-1.5, yRim - 2.8, 8.6, yRim - 2.3);
    // Side scute dividers
    ctx.moveTo(-5.5, yRim - 4);
    ctx.lineTo(-9.6, yRim - 2.5);
    ctx.moveTo(3, yRim - 4);
    ctx.lineTo(7.4, yRim - 2.5);
    ctx.moveTo(-4.2, yRim - 9.8);
    ctx.lineTo(-6.2, yRim - 11.4);
    ctx.moveTo(1.4, yRim - 9.8);
    ctx.lineTo(3.4, yRim - 11.3);
    // Small rim ticks
    for (const rx of [-7.5, -3.5, 0.5, 4.5]) {
      ctx.moveTo(rx, yRim - 2.4);
      ctx.lineTo(rx, yRim - 0.1);
    }
  }, 1.1);

  if (withLadybird && !flipped) {
    drawLadybird(ctx, -1.4, yRim - 13.7, accent, 0.05);
  }
  ctx.restore();

  if (withLadybird && flipped) {
    // Clinging safely onto the upturned rim so it stays visible above ground
    drawLadybird(ctx, -6.5, -13.2, accent, -0.25);
  }
}

function drawTortoiseHead(ctx: Ctx, x: number, y: number, coat: string, shut: boolean, gaze: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(gaze * 0.6);
  // Short wrinkled neck
  shape(ctx, coat, () => {
    ctx.moveTo(-4.5, 1.8);
    ctx.quadraticCurveTo(-1, 2.2, 2.5, 1.6);
    ctx.lineTo(2.5, -1.8);
    ctx.quadraticCurveTo(-1.5, -1.8, -4.5, -1.5);
    ctx.closePath();
  }, 1.3);
  // Rounded gentle tortoise head
  shape(ctx, coat, () => {
    ctx.ellipse(3.2, -0.4, 3.6, 2.8, -0.05, 0, Math.PI * 2);
  }, 1.4);
  drawEye(ctx, 4.1, -1.1, shut, 1.1);
  // Gentle beak smile
  strokeOnly(ctx, () => {
    ctx.moveTo(6.5, 0.5);
    ctx.quadraticCurveTo(4.6, 1.1, 3.2, 0.7);
  }, 0.9);
  ctx.restore();
}

export function drawTortoise(ctx: Ctx, look: Look): void {
  const palette = look.coat ?? SPECIES.tortoise.coats[0];
  const { coat, shade, patch } = palette;
  const accent = palette.accent ?? '#d63b2f';
  const { mode, phase } = look;

  if (mode === 'hide') {
    // Head, legs, and tail completely tucked inside the domed shell flat on y = 0
    const yRim = -1.6;
    // Dark recessed leg/head openings under the shell edge
    shape(ctx, '#2b1e18', () => {
      ctx.ellipse(-6.5, -1.1, 2.6, 1.1, 0, 0, Math.PI * 2);
    }, 0);
    shape(ctx, '#2b1e18', () => {
      ctx.ellipse(5.5, -1.1, 3.1, 1.2, 0, 0, Math.PI * 2);
    }, 0);
    drawTortoiseShell(ctx, yRim, coat, shade, patch, accent, true);
    return;
  }

  if (mode === 'rock') {
    // Flipped upside down on its curved shell resting on y = 0, rocking smoothly
    const tilt = (look.aux ?? 0) * 0.35;
    ctx.save();
    ctx.translate(0, -7);
    ctx.rotate(tilt);
    ctx.translate(0, 7);

    // Four little legs waving gently in the air above the flat upturned belly
    const legs: [number, number][] = [
      [-6.5, Math.sin(phase * 6) * 1.4],
      [4.5, Math.cos(phase * 6) * 1.4],
      [-3.5, Math.sin(phase * 6 + 1.5) * 1.6],
      [6.8, Math.cos(phase * 6 + 1.5) * 1.6],
    ];
    tortoiseLeg(ctx, legs[0][0] + legs[0][1], -13, -19, shade);
    tortoiseLeg(ctx, legs[1][0] + legs[1][1], -13, -19, shade);

    // Tiny stubby tail and head peering out
    shape(ctx, shade, () => {
      ctx.moveTo(-9.5, -11.5);
      ctx.lineTo(-13, -13);
      ctx.lineTo(-9, -13.5);
      ctx.closePath();
    }, 1.1);
    drawTortoiseHead(ctx, 10.5, -12.5, coat, look.shut, -0.35);

    drawTortoiseShell(ctx, 0, coat, shade, patch, accent, true, true);

    tortoiseLeg(ctx, legs[2][0] + legs[2][1], -13, -19.5, coat);
    tortoiseLeg(ctx, legs[3][0] + legs[3][1], -13, -19.5, coat);
    ctx.restore();
    return;
  }

  const sleeping = mode === 'sleep';
  const sitting = mode === 'sit';
  const walking = mode === 'walk';
  const falling = mode === 'fall' || mode === 'leap';
  const held = mode === 'held';
  const stride = phase * Math.PI * 2;
  const bob = walking ? Math.abs(Math.sin(stride)) * -0.45 : 0;
  const yRim = sleeping ? -1.8 : sitting ? -2.8 : -4.4 + bob;

  ctx.save();
  if (held) {
    ctx.translate(0, -10);
    ctx.rotate(-0.12 + Math.sin(phase * 3.5) * 0.05);
    ctx.translate(0, 10);
  } else if (walking) {
    ctx.translate(0, -8);
    ctx.rotate(Math.sin(stride) * 0.025);
    ctx.translate(0, 8);
  }

  // Four sturdy wrinkled legs
  const legPos: [number, number, number][] = [
    [-7.2, -7.2, 0],
    [4.2, 4.2, 0],
    [-4.8, -4.8, 0],
    [6.2, 6.2, 0],
  ];
  if (walking) {
    const offs = [0, 0.5, 0.45, 0.95];
    legPos.forEach((l, i) => {
      const a = stride + offs[i] * Math.PI * 2;
      l[1] += Math.sin(a) * 2.1;
      l[2] = -Math.max(0, Math.cos(a)) * 1.4;
    });
  } else if (falling) {
    legPos[0][2] = 2.5;
    legPos[1][2] = 2.5;
    legPos[2][2] = 3;
    legPos[3][2] = 3;
  } else if (held) {
    legPos.forEach((l, i) => {
      l[1] += Math.sin(phase * 4.5 + i * 1.4) * 1.2;
      l[2] = 3.2;
    });
  }

  if (!sleeping && !sitting) {
    tortoiseLeg(ctx, legPos[0][1], yRim + 0.5, legPos[0][2], shade);
    tortoiseLeg(ctx, legPos[1][1], yRim + 0.5, legPos[1][2], shade);
  }

  // Tiny stubby tail
  shape(ctx, coat, () => {
    ctx.moveTo(-10.5, yRim - 1);
    ctx.quadraticCurveTo(-13.5, yRim - 0.5, -14, yRim + 1.1);
    ctx.quadraticCurveTo(-11.5, yRim + 1.4, -9.5, yRim + 0.8);
    ctx.closePath();
  }, 1.2);

  // Gentle head on short neck
  const headX = sleeping ? 10.5 : 9.8;
  const headY = sleeping ? -2.4 : yRim - 2.4;
  drawTortoiseHead(ctx, headX, headY, coat, look.shut || sleeping, sleeping ? 0.15 : look.gaze);

  // Domed shell + ladybird on top
  drawTortoiseShell(ctx, yRim, coat, shade, patch, accent, true);

  if (sitting) {
    shape(ctx, coat, () => ctx.ellipse(-5.5, -1.6, 2.7, 1.6, 0, 0, Math.PI * 2), 1.2);
    shape(ctx, coat, () => ctx.ellipse(5.5, -1.6, 2.7, 1.6, 0, 0, Math.PI * 2), 1.2);
  } else if (!sleeping) {
    tortoiseLeg(ctx, legPos[2][1], yRim + 0.5, legPos[2][2], coat);
    tortoiseLeg(ctx, legPos[3][1], yRim + 0.5, legPos[3][2], coat);
  } else {
    shape(ctx, coat, () => ctx.ellipse(-5, -1.1, 2.3, 1.1, 0, 0, Math.PI * 2), 1.1);
    shape(ctx, coat, () => ctx.ellipse(5, -1.1, 2.3, 1.1, 0, 0, Math.PI * 2), 1.1);
  }

  ctx.restore();
}

export function tortoiseOutline(mode: Mode): HitPoly {
  if (mode === 'hide') {
    return [
      [-12, 0],
      [-11, -10],
      [-2, -15],
      [6, -13],
      [10, -5],
      [9, 0],
    ];
  }
  if (mode === 'rock') {
    return [
      [-11, -1],
      [-13, -12],
      [-5, -16],
      [10, -16],
      [15, -11],
      [9, -1],
    ];
  }
  if (mode === 'sleep') {
    return [
      [-12, 0],
      [-11, -10],
      [-2, -15],
      [8, -12],
      [16, -5],
      [16, 0],
    ];
  }
  return [
    [-12, -2],
    [-11, -13],
    [-2, -18],
    [8, -15],
    [16, -9],
    [16, -4],
    [9, 0],
    [-9, 0],
  ];
}
