// Draws the home screen icons of /os/play/ from the game's own grass block: the same 16 by 16 tiles
// the world is built from, turned into a cube. No packages: the PNG files are written with node's zlib.
//   run:  npx vite-node scripts/play-icons.ts
import fs from 'node:fs';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { paintTile } from '../src/os/games/dominikraft/art/tiles';

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'play', 'public');
const SKY = [100, 154, 207]; // #649acf, the colour behind the game
const GRASS = [0.55, 0.87, 0.31]; // the tint the renderer multiplies grass with (render/shaders.ts)
const top = paintTile('grass_top');
const side = paintTile('grass_side');
const tuft = paintTile('grass_side_overlay');

type Face = { o: [number, number]; u: [number, number]; v: [number, number]; shade: number; texel: (x: number, y: number) => number[] };
const at = (t: Uint8ClampedArray, x: number, y: number) => { const i = (y * 16 + x) * 4; return [t[i], t[i + 1], t[i + 2], t[i + 3]]; };
const k = Math.sqrt(3) / 2;
const faces: Face[] = [
  { o: [-k, -0.5], u: [k, -0.5], v: [k, 0.5], shade: 1, texel: (x, y) => at(top, x, y).map((c, i) => (i < 3 ? c * GRASS[i] : c)) },
  { o: [-k, -0.5], u: [k, 0.5], v: [0, 1], shade: 0.82, texel: sideTexel },
  { o: [0, 0], u: [k, -0.5], v: [0, 1], shade: 0.64, texel: sideTexel },
];
function sideTexel(x: number, y: number): number[] {
  const s = at(side, x, y), t = at(tuft, x, y), a = t[3] / 255;
  return [0, 1, 2].map((i) => s[i] * (1 - a) + t[i] * GRASS[i] * a).concat(255);
}
function inFace(f: Face, px: number, py: number): number[] | null {
  const dx = px - f.o[0], dy = py - f.o[1];
  const det = f.u[0] * f.v[1] - f.u[1] * f.v[0];
  const a = (dx * f.v[1] - dy * f.v[0]) / det, b = (f.u[0] * dy - f.u[1] * dx) / det;
  if (a < 0 || a >= 1 || b < 0 || b >= 1) return null;
  const c = f.texel(Math.floor(a * 16), Math.floor(b * 16));
  return c[3] < 128 ? null : [c[0] * f.shade, c[1] * f.shade, c[2] * f.shade];
}

function draw(size: number, radius: number): Buffer {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  const N = 3; // samples per side, so the edges of the cube are smooth
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const sum = [0, 0, 0];
      for (let sy = 0; sy < N; sy++) for (let sx = 0; sx < N; sx++) {
        const px = ((x + (sx + 0.5) / N) / size - 0.5) / radius, py = ((y + (sy + 0.5) / N) / size - 0.5) / radius;
        let c: number[] | null = null;
        for (const f of faces) if ((c = inFace(f, px, py))) break;
        c ??= SKY;
        for (let i = 0; i < 3; i++) sum[i] += c[i];
      }
      for (let i = 0; i < 3; i++) raw[y * (size * 3 + 1) + 1 + x * 3 + i] = Math.round(sum[i] / (N * N));
    }
  }
  return png(size, raw);
}

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body));
  return Buffer.concat([len, body, sum]);
}
function png(size: number, raw: Buffer): Buffer {
  const head = Buffer.alloc(13); head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// "any" icons: the cube fills most of the square. Maskable: it stays inside the middle 80% that every mask keeps.
const R = 0.46, RMASK = 0.34;
fs.mkdirSync(out, { recursive: true });
for (const [name, size, r] of [['icon-192.png', 192, R], ['icon-512.png', 512, R], ['icon-512-maskable.png', 512, RMASK], ['apple-touch-icon.png', 180, R]] as const) {
  fs.writeFileSync(path.join(out, name), draw(size, r));
  console.log('wrote', name);
}
