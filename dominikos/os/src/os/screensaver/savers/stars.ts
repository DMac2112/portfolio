// "Star Drive": flying through a star field, with a slow helm, a surge now and then and the
// odd planet going by.
import { StarsEngine, warp } from './starsEngine';
import { sizeCanvas, type SaverFactory } from './types';

const CRUISE = 0.22;
const DEPTHS = 6;
const TINTS = ['150,188,255', '236,240,255', '255,214,170'];

function sprite(size: number, paint: (g: CanvasRenderingContext2D, s: number) => void): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  paint(c.getContext('2d')!, size);
  return c;
}

function planet(rng: () => number, hues: readonly string[], ringed: boolean): HTMLCanvasElement {
  return sprite(720, (g, s) => {
    const c = s / 2, r = s * 0.27, tilt = -0.32;
    const ring = (from: number, to: number) => {
      for (let i = 0; i < 26; i++) {
        const k = 1.32 + i * 0.022;
        g.strokeStyle = `rgba(214,196,164,${i % 7 === 3 ? 0.03 : 0.12 + rng() * 0.3})`;
        g.lineWidth = r * 0.02;
        g.beginPath();
        g.ellipse(c, c, r * k, r * k * 0.27, tilt, from, to);
        g.stroke();
      }
    };
    if (ringed) ring(Math.PI, Math.PI * 2);
    g.save();
    g.beginPath();
    g.arc(c, c, r, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = hues[0];
    g.fillRect(0, 0, s, s);
    g.translate(c, c);
    g.rotate(tilt);
    for (let i = 0; i < 46; i++) {
      const y = (rng() * 2 - 1) * r;
      g.globalAlpha = 0.14 + rng() * 0.4;
      g.fillStyle = hues[1 + Math.floor(rng() * (hues.length - 1))];
      g.beginPath();
      g.ellipse((rng() - 0.5) * r, y, r * (1 + rng()), r * (0.012 + rng() * 0.07), 0, 0, Math.PI * 2);
      g.fill();
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    // daylight from the upper left, night on the far side
    const night = g.createRadialGradient(c - r * 0.55, c - r * 0.5, r * 0.2, c - r * 0.25, c - r * 0.2, r * 1.75);
    night.addColorStop(0, 'rgba(255,255,255,.16)');
    night.addColorStop(0.28, 'rgba(0,0,0,0)');
    night.addColorStop(0.62, 'rgba(0,0,8,.62)');
    night.addColorStop(1, 'rgba(0,0,8,.97)');
    g.fillStyle = night;
    g.fillRect(0, 0, s, s);
    g.restore();
    const air = g.createRadialGradient(c, c, r * 0.96, c, c, r * 1.13);
    air.addColorStop(0, 'rgba(120,170,255,.34)');
    air.addColorStop(1, 'rgba(120,170,255,0)');
    g.fillStyle = air;
    g.beginPath();
    g.arc(c, c, r * 1.13, 0, Math.PI * 2);
    g.arc(c, c, r * 0.98, 0, Math.PI * 2, true);
    g.fill();
    if (ringed) ring(0, Math.PI);
  });
}

export const createStars: SaverFactory = (canvas, o) => {
  const dpr = o.mini ? 2 : Math.min(2, o.dpr);
  const ctx = sizeCanvas(canvas, o.width, o.height, dpr);
  const W = canvas.width, H = canvas.height;
  const min = Math.min(W, H);
  const F = min / 2;
  const count = o.mini ? 170 : Math.round(Math.min(1100, Math.max(460, (o.width * o.height) / 1700)));
  const stars = new StarsEngine(count, W / min, H / min, o.rng);
  const sx = new Float32Array(count), sy = new Float32Array(count), tx = new Float32Array(count), ty = new Float32Array(count);
  const bucket = new Int8Array(count);
  const behind = new Uint8Array(count);
  const styles: string[] = [];
  const widths: number[] = [];
  for (let d = 0; d < DEPTHS; d++) {
    const near = (d + 1) / DEPTHS;
    for (let t = 0; t < 3; t++) styles.push(`rgba(${TINTS[t]},${(0.34 + near * 0.66).toFixed(2)})`);
    widths.push((0.8 + near * near * 3) * dpr * (o.mini ? 0.7 : 1));
  }

  const nebula = document.createElement('canvas');
  nebula.width = Math.ceil(W / 5);
  nebula.height = Math.ceil(H / 5);
  {
    const g = nebula.getContext('2d')!;
    const nw = nebula.width, nh = nebula.height;
    const hues = ['38,70,170', '92,44,150', '20,110,130', '130,50,90'];
    g.globalCompositeOperation = 'lighter';
    // a loose band of dust running across the sky
    for (let i = 0; i < 70; i++) {
      const u = o.rng();
      const x = nw * (0.08 + u * 0.84) + (o.rng() - 0.5) * nw * 0.2;
      const y = nh * (0.72 - u * 0.42) + (o.rng() - 0.5) * nh * 0.26;
      const r = Math.min(nw, nh) * (0.05 + o.rng() * 0.17);
      const hue = hues[Math.min(3, Math.floor(u * 3 + o.rng()))];
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, `rgba(${hue},${(0.03 + o.rng() * 0.07).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${hue},0)`);
      g.fillStyle = grad;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }

  const glow = sprite(64, (g, s) => {
    const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    grad.addColorStop(0, 'rgba(220,232,255,.9)');
    grad.addColorStop(0.2, 'rgba(150,185,255,.3)');
    grad.addColorStop(1, 'rgba(120,160,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  });
  const planets = [
    planet(o.rng, ['#b8864f', '#e3bd8a', '#8a5a34', '#f0d9b0'], true),
    planet(o.rng, ['#24549c', '#4f8fd0', '#dfeefa', '#1d3b77'], false),
    planet(o.rng, ['#8f3a2c', '#c66a46', '#5a2420', '#e2a07a'], false),
  ];

  let time = 0;
  let surgeAt = 14 + o.rng() * 8;
  let planetAt = o.mini ? 3 : 7;
  let which = Math.floor(o.rng() * planets.length);
  let pz = 0, px = 0, py = 0, flying = false;

  return {
    frame(dt) {
      time += dt;
      if (time > surgeAt + 7) surgeAt = time + 20 + o.rng() * 22;
      const rush = warp(time - surgeAt);
      const roll = dt * (0.07 * Math.sin(time * 0.047) + 0.045 * Math.sin(time * 0.113 + 2));
      const travel = CRUISE * rush * dt;
      stars.step(travel, roll);

      if (!flying && time >= planetAt) {
        flying = true;
        which = (which + 1) % planets.length;
        const side = o.rng() < 0.5 ? -1 : 1;
        pz = 2.3;
        px = side * (0.32 + o.rng() * 0.28) * (W / min);
        py = (o.rng() - 0.5) * 0.55 * (H / min);
      }
      if (flying) {
        pz -= (0.075 + 0.05 * (rush - 1)) * dt;
        if (pz < 0.2) {
          flying = false;
          planetAt = time + 16 + o.rng() * 26;
        }
      }

      // the helm: the point we fly towards wanders
      const cx = W / 2 + W * 0.09 * Math.sin(time * 0.083) + W * 0.04 * Math.sin(time * 0.197);
      const cy = H / 2 + H * 0.08 * Math.sin(time * 0.059 + 1) + H * 0.04 * Math.sin(time * 0.161);

      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(0.18 * Math.sin(time * 0.031));
      ctx.drawImage(nebula, -W * 0.8, -H * 0.8, W * 1.6, H * 1.6);
      ctx.restore();

      const tail = CRUISE * rush * (0.1 + 0.03 * (rush - 1));
      for (let i = 0; i < count; i++) {
        const z = stars.z[i], x = stars.x[i], y = stars.y[i];
        const x1 = cx + (x / z) * F, y1 = cy + (y / z) * F;
        sx[i] = x1;
        sy[i] = y1;
        let x0 = cx + (x / (z + tail)) * F, y0 = cy + (y / (z + tail)) * F;
        if (Math.abs(x1 - x0) + Math.abs(y1 - y0) < 0.35) {
          x0 = x1 - 0.35;
          y0 = y1;
        }
        tx[i] = x0;
        ty[i] = y0;
        const near = 1 - z;
        const depth = Math.max(0, Math.min(DEPTHS - 1, (near * DEPTHS + (stars.tone[i] - 0.5) * 2) | 0));
        const tint = stars.tone[i] < 0.24 ? 0 : stars.tone[i] > 0.82 ? 2 : 1;
        bucket[i] = depth * 3 + tint;
        behind[i] = flying && z > pz ? 1 : 0;
      }

      ctx.lineCap = 'round';
      for (let pass = 1; pass >= 0; pass--) {
        for (let b = 0; b < DEPTHS * 3; b++) {
          ctx.strokeStyle = styles[b];
          ctx.lineWidth = widths[(b / 3) | 0];
          ctx.beginPath();
          for (let i = 0; i < count; i++) {
            if (bucket[i] !== b || behind[i] !== pass) continue;
            ctx.moveTo(tx[i], ty[i]);
            ctx.lineTo(sx[i], sy[i]);
          }
          ctx.stroke();
        }
        if (pass === 1 && flying) {
          const size = ((0.42 * F) / pz) * (720 / 540);
          ctx.globalAlpha = Math.min(1, (2.3 - pz) * 2.5);
          ctx.drawImage(planets[which], cx + (px / pz) * F - size / 2, cy + (py / pz) * F - size / 2, size, size);
          ctx.globalAlpha = 1;
        }
      }

      for (let i = 0; i < count; i++) {
        if (stars.tone[i] < 0.94 || stars.z[i] > 0.65) continue;
        const size = (1 - stars.z[i]) * 30 * dpr * (o.mini ? 0.4 : 1);
        ctx.drawImage(glow, sx[i] - size / 2, sy[i] - size / 2, size, size);
      }
    },
  };
};
