// "Silk": three ribbons turning over in the dark, lit from one side, drifting through colours.
import { makeWave, sample } from './silkEngine';
import { sizeCanvas, type SaverFactory } from './types';

const RIBBONS = 3;
const N = 300;
const STEP = 0.034;
const HUES = 120;
const LEVELS = 72;

export const createSilk: SaverFactory = (canvas, o) => {
  const dpr = o.mini ? 2 : Math.min(2, o.dpr);
  const ctx = sizeCanvas(canvas, o.width, o.height, dpr);
  const W = canvas.width, H = canvas.height;
  const min = Math.min(W, H);
  const waves = Array.from({ length: RIBBONS }, () => makeWave(o.rng));
  const hueAt = [o.rng() * 360, 0, 0];
  hueAt[1] = hueAt[0] + 55;
  hueAt[2] = hueAt[0] + 190;

  const lut: string[] = [];
  for (let h = 0; h < HUES; h++) {
    for (let l = 0; l < LEVELS; l++) {
      const k = l / (LEVELS - 1);
      const light = 5 + Math.pow(k, 1.25) * 62 + (k > 0.82 ? ((k - 0.82) / 0.18) * 22 : 0);
      const sat = 84 - Math.max(0, k - 0.8) * 160;
      lut.push(`hsl(${(h * 360) / HUES} ${sat.toFixed(0)}% ${light.toFixed(1)}%)`);
    }
  }

  const total = RIBBONS * N;
  const path = new Float64Array(total * 4);
  const left = new Float32Array(total * 2), right = new Float32Array(total * 2);
  const quads = RIBBONS * (N - 1);
  const order = new Uint16Array(quads);
  const depth = new Float32Array(quads);
  const face = new Uint16Array(quads);
  const edge = new Uint16Array(quads);
  for (let i = 0; i < quads; i++) order[i] = i;
  const out = new Float64Array(4);
  let time = 20 + o.rng() * 400;

  const spanX = W * 0.47, spanY = H * 0.43, spanZ = min * 0.45;
  const half = min * (o.mini ? 0.095 : 0.085);

  return {
    frame(dt) {
      time += dt * 0.82;
      for (let r = 0; r < RIBBONS; r++) {
        for (let i = 0; i < N; i++) {
          sample(waves[r], time - i * STEP, out);
          const at = (r * N + i) * 4;
          path[at] = out[0] * spanX;
          path[at + 1] = out[1] * spanY;
          path[at + 2] = out[2] * spanZ;
          path[at + 3] = out[3];
        }
      }
      for (let r = 0; r < RIBBONS; r++) {
        for (let i = 0; i < N; i++) {
          const at = (r * N + i) * 4;
          const a = (r * N + Math.max(0, i - 1)) * 4, b = (r * N + Math.min(N - 1, i + 1)) * 4;
          let tx = path[a] - path[b], ty = path[a + 1] - path[b + 1], tz = path[a + 2] - path[b + 2];
          const tl = Math.hypot(tx, ty, tz) || 1;
          tx /= tl; ty /= tl; tz /= tl;
          // one side vector across the path on screen, one towards the viewer, turned by the twist
          let sx = ty, sy = -tx;
          const sl = Math.hypot(sx, sy) || 1;
          sx /= sl; sy /= sl;
          const bx = -tz * sy, by = tz * sx, bz = tx * sy - ty * sx;
          const c = Math.cos(path[at + 3]), s = Math.sin(path[at + 3]);
          const wx = sx * c + bx * s, wy = sy * c + by * s, wz = bz * s;
          const along = i / (N - 1);
          // a point at both ends, full in the middle
          const taper = Math.pow(Math.sin(Math.PI * Math.pow(along, 0.8)), 0.75);
          const w = half * taper;
          const q = r * N + i;
          const z = path[at + 2];
          const p1 = 1 / (1 + (z + wz * w) / (min * 1.5)), p2 = 1 / (1 + (z - wz * w) / (min * 1.5));
          left[q * 2] = W / 2 + (path[at] + wx * w) * p1;
          left[q * 2 + 1] = H / 2 + (path[at + 1] + wy * w) * p1;
          right[q * 2] = W / 2 + (path[at] - wx * w) * p2;
          right[q * 2 + 1] = H / 2 + (path[at + 1] - wy * w) * p2;
          if (i === N - 1) continue;
          // face normal
          let nx = ty * wz - tz * wy, ny = tz * wx - tx * wz, nz = tx * wy - ty * wx;
          const nl = Math.hypot(nx, ny, nz) || 1;
          nx /= nl; ny /= nl; nz /= nl;
          const front = nz < 0;
          if (!front) { nx = -nx; ny = -ny; nz = -nz; }
          const lit = Math.max(0, nx * -0.45 + ny * -0.62 + nz * -0.64);
          const spec = Math.pow(Math.max(0, nx * -0.25 + ny * -0.34 + nz * -0.9), 22);
          const far = 1 - Math.max(0, Math.min(1, (z + spanZ) / (spanZ * 2))) * 0.45;
          const level = Math.min(LEVELS - 1, ((0.14 + lit * 0.62 + spec * 0.45) * far * (1 - along * 0.3) * (LEVELS - 1)) | 0);
          const hue = hueAt[r] + time * 5.5 + along * 70 + (front ? 0 : 38);
          const h = ((((hue % 360) + 360) % 360) * HUES / 360) | 0;
          const k = r * (N - 1) + i;
          face[k] = h * LEVELS + level;
          edge[k] = h * LEVELS + Math.min(LEVELS - 1, level + 20);
          depth[k] = z;
        }
      }
      // far pieces first; the order barely changes, so insertion sort is nearly free
      for (let i = 1; i < quads; i++) {
        const k = order[i], d = depth[k];
        let j = i - 1;
        while (j >= 0 && depth[order[j]] < d) {
          order[j + 1] = order[j];
          j--;
        }
        order[j + 1] = k;
      }

      ctx.fillStyle = 'rgba(0,0,0,.34)';
      ctx.fillRect(0, 0, W, H);
      ctx.lineJoin = 'round';
      for (let n = 0; n < quads; n++) {
        const k = order[n];
        const r = (k / (N - 1)) | 0;
        const q = r * N + (k - r * (N - 1));
        const a = q * 2, b = a + 2;
        ctx.fillStyle = ctx.strokeStyle = lut[face[k]];
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(left[a], left[a + 1]);
        ctx.lineTo(left[b], left[b + 1]);
        ctx.lineTo(right[b], right[b + 1]);
        ctx.lineTo(right[a], right[a + 1]);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // a bright hem and two fine threads give it the grain of cloth
        ctx.strokeStyle = lut[edge[k]];
        ctx.lineWidth = 1.4 * dpr;
        ctx.beginPath();
        ctx.moveTo(left[a], left[a + 1]);
        ctx.lineTo(left[b], left[b + 1]);
        ctx.stroke();
        ctx.lineWidth = 0.6 * dpr;
        ctx.beginPath();
        for (let t = 0.3; t < 0.9; t += 0.42) {
          ctx.moveTo(left[a] + (right[a] - left[a]) * t, left[a + 1] + (right[a + 1] - left[a + 1]) * t);
          ctx.lineTo(left[b] + (right[b] - left[b]) * t, left[b + 1] + (right[b + 1] - left[b + 1]) * t);
        }
        ctx.stroke();
      }
    },
  };
};
