// "Plumbing": the pipes are ray cast, pixel by pixel, into a buffer with its own depth, so
// crossings, joints and highlights are exact whatever order they grow in. Only the newly grown
// slice is drawn each frame.
import { DIRS, PipesEngine } from './pipesEngine';
import { sizeCanvas, type SaverFactory } from './types';

const RADIUS = 0.19;
const JOINT = 0.3;
const TICK = 0.095;
const HOLD = 2.6;
const DISSOLVE = 1.2;
const MAX_PIPES = 4;
const MUG_CHANCE = 1 / 200;

// lacquered paints and two metals
const PAINT: ReadonlyArray<readonly [number, number, number]> = [
  [204, 58, 44], [222, 166, 48], [62, 152, 74], [42, 104, 208], [146, 156, 174], [132, 74, 168], [28, 156, 164],
];
const WHITE = 7;
const COFFEE = 8;
const ALL = [...PAINT, [236, 232, 222] as const, [74, 44, 24] as const];

export const createPipes: SaverFactory = (canvas, o) => {
  const aspect = o.width / o.height;
  // supersampled: the page scales it down, which smooths every edge
  const scale = Math.min(o.mini ? 2.5 : Math.min(2, Math.max(1.5, o.dpr)), Math.sqrt(4_600_000 / (o.width * o.height)));
  const ctx = sizeCanvas(canvas, o.width, o.height, scale);
  const W = canvas.width, H = canvas.height;
  const img = ctx.createImageData(W, H);
  const pix = new Uint32Array(img.data.buffer);
  const zbuf = new Float32Array(W * H);

  const ny = aspect < 1 ? 17 : 12;
  const nx = Math.max(8, Math.min(24, Math.round(ny * aspect)));
  const nz = 10;
  const dist = Math.max(nx, ny) * 1.15 + nz * 0.3;
  const focal = dist * Math.max(W / (nx + 0.4), H / (ny + 0.4));
  const nearT = dist - nz * 0.75, farT = dist + nz * 0.8;

  const gloss = new Float32Array(512);
  for (let i = 0; i < 512; i++) gloss[i] = Math.pow(i / 511, 48) * 215 + Math.pow(i / 511, 9) * 38;

  // light from the upper left, towards the viewer
  const lx = -0.48, ly = -0.62, lz = -0.62;
  const hl = Math.hypot(lx, ly, lz - 1);
  const hx = lx / hl, hy = ly / hl, hz = (lz - 1) / hl;

  let dx0 = W, dy0 = H, dx1 = 0, dy1 = 0;

  function shade(i: number, nxn: number, nyn: number, nzn: number, t: number, color: number): void {
    const base = ALL[color];
    const lit = nxn * lx + nyn * ly + nzn * lz;
    const diff = 0.17 + (lit > 0 ? lit * 0.88 : 0);
    // a cool bounce from below right keeps the shadow side round
    const back = nxn * 0.72 + nyn * 0.62 - nzn * 0.12;
    const edge = 1 + nzn; // 0 facing us, 1 at the silhouette
    const rim = back > 0 ? back * edge * 92 : 0;
    const h = nxn * hx + nyn * hy + nzn * hz;
    const spec = h > 0 ? gloss[(h * 511) | 0] : 0;
    let fog = 1.18 - ((t - nearT) / (farT - nearT)) * 0.82;
    fog = fog > 1.08 ? 1.08 : fog < 0.22 ? 0.22 : fog;
    let r = (base[0] * diff + spec + rim * 0.45) * fog;
    let g = (base[1] * diff + spec + rim * 0.68) * fog;
    let b = (base[2] * diff + spec + rim) * fog;
    r = r > 255 ? 255 : r;
    g = g > 255 ? 255 : g;
    b = b > 255 ? 255 : b;
    pix[i] = 0xff000000 | (b << 16) | (g << 8) | r;
  }

  let minX = 0, minY = 0, maxX = 0, maxY = 0;
  function bounds(x: number, y: number, z: number, r: number, reset: boolean): void {
    const px = W / 2 + (focal * x) / z, py = H / 2 + (focal * y) / z;
    const pr = (focal * r) / (z - r) * 1.35 + 2;
    if (reset) {
      minX = px - pr; maxX = px + pr; minY = py - pr; maxY = py + pr;
    } else {
      minX = Math.min(minX, px - pr); maxX = Math.max(maxX, px + pr);
      minY = Math.min(minY, py - pr); maxY = Math.max(maxY, py + pr);
    }
  }
  function clip(): boolean {
    minX = Math.max(0, minX | 0); minY = Math.max(0, minY | 0);
    maxX = Math.min(W - 1, Math.ceil(maxX)); maxY = Math.min(H - 1, Math.ceil(maxY));
    if (minX > maxX || minY > maxY) return false;
    if (minX < dx0) dx0 = minX;
    if (minY < dy0) dy0 = minY;
    if (maxX > dx1) dx1 = maxX;
    if (maxY > dy1) dy1 = maxY;
    return true;
  }

  function sphere(x: number, y: number, z: number, r: number, color: number): void {
    bounds(x, y, z, r, true);
    if (!clip()) return;
    const c = x * x + y * y + z * z - r * r;
    for (let py = minY; py <= maxY; py++) {
      const dy = (py + 0.5 - H / 2) / focal;
      for (let px = minX; px <= maxX; px++) {
        const dx = (px + 0.5 - W / 2) / focal;
        const a = dx * dx + dy * dy + 1;
        const b = dx * x + dy * y + z;
        const disc = b * b - a * c;
        if (disc < 0) continue;
        const t = (b - Math.sqrt(disc)) / a;
        const i = py * W + px;
        if (t >= zbuf[i]) continue;
        zbuf[i] = t;
        shade(i, (t * dx - x) / r, (t * dy - y) / r, (t - z) / r, t, color);
      }
    }
  }

  /** cylinder from A + s0·U to A + s1·U */
  function tube(ax: number, ay: number, az: number, ux: number, uy: number, uz: number, s0: number, s1: number, r: number, color: number): void {
    bounds(ax + ux * s0, ay + uy * s0, az + uz * s0, r, true);
    bounds(ax + ux * s1, ay + uy * s1, az + uz * s1, r, false);
    if (!clip()) return;
    const au = ax * ux + ay * uy + az * uz;
    const qx = au * ux - ax, qy = au * uy - ay, qz = au * uz - az;
    const c = qx * qx + qy * qy + qz * qz - r * r;
    for (let py = minY; py <= maxY; py++) {
      const dy = (py + 0.5 - H / 2) / focal;
      for (let px = minX; px <= maxX; px++) {
        const dx = (px + 0.5 - W / 2) / focal;
        const du = dx * ux + dy * uy + uz;
        const ex = dx - du * ux, ey = dy - du * uy, ez = 1 - du * uz;
        const a = ex * ex + ey * ey + ez * ez;
        const b = ex * qx + ey * qy + ez * qz;
        const disc = b * b - a * c;
        if (disc < 0) continue;
        const t = (-b - Math.sqrt(disc)) / a;
        const i = py * W + px;
        if (t >= zbuf[i]) continue;
        const s = t * du - au;
        if (s < s0 || s > s1) continue;
        zbuf[i] = t;
        shade(i, (t * dx - ax - s * ux) / r, (t * dy - ay - s * uy) / r, (t - az - s * uz) / r, t, color);
      }
    }
  }

  function disc(x: number, y: number, z: number, ux: number, uy: number, uz: number, r: number, color: number): void {
    bounds(x, y, z, r, true);
    if (!clip()) return;
    const k = x * ux + y * uy + z * uz;
    for (let py = minY; py <= maxY; py++) {
      const dy = (py + 0.5 - H / 2) / focal;
      for (let px = minX; px <= maxX; px++) {
        const dx = (px + 0.5 - W / 2) / focal;
        const dn = dx * ux + dy * uy + uz;
        if (dn === 0) continue;
        const t = k / dn;
        const i = py * W + px;
        if (t >= zbuf[i]) continue;
        const ox = t * dx - x, oy = t * dy - y, oz = t - z;
        if (ox * ox + oy * oy + oz * oz > r * r) continue;
        zbuf[i] = t;
        shade(i, ux, uy, uz, t, color);
      }
    }
  }

  // camera: rotation of grid axes, chosen anew for every run
  const ax3 = new Float64Array(9);
  function newCamera(run: number): void {
    const yaw = (run % 2 ? 1 : -1) * (0.3 + o.rng() * 0.38);
    const pitch = (o.rng() < 0.3 ? -1 : 1) * (0.2 + o.rng() * 0.26);
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    ax3.set([cy, sy * sp, sy * cp, 0, cp, -sp, -sy, cy * sp, cy * cp]);
  }
  let vx = 0, vy = 0, vz = 0;
  function view(gx: number, gy: number, gz: number): void {
    const x = gx - (nx - 1) / 2, y = gy - (ny - 1) / 2, z = gz - (nz - 1) / 2;
    vx = ax3[0] * x + ax3[3] * y + ax3[6] * z;
    vy = ax3[1] * x + ax3[4] * y + ax3[7] * z;
    vz = ax3[2] * x + ax3[5] * y + ax3[8] * z + dist;
  }

  function mug(color: number): void {
    const x = vx, y = vy, z = vz;
    // "up" is the grid's -y axis
    const ux = -ax3[3], uy = -ax3[4], uz = -ax3[5];
    // the handle always sticks out to the right of the viewer, so it reads as a mug
    let sx = -uy, sy = ux;
    const sz = 0;
    if (sx < 0) { sx = -sx; sy = -sy; }
    const sl = Math.hypot(sx, sy) || 1;
    sx /= sl; sy /= sl;
    // third axis, for the rim
    const wx = uy * sz - uz * sy, wy = uz * sx - ux * sz, wz = ux * sy - uy * sx;
    const R = 0.47, H2 = 0.46;
    const band = color === 4 ? 0 : color;
    tube(x, y, z, ux, uy, uz, -H2, -0.2, R, WHITE);
    tube(x, y, z, ux, uy, uz, -0.2, 0.1, R * 1.012, band);
    tube(x, y, z, ux, uy, uz, 0.1, H2, R, WHITE);
    disc(x - ux * H2, y - uy * H2, z - uz * H2, -ux, -uy, -uz, R, WHITE);
    disc(x + ux * H2, y + uy * H2, z + uz * H2, ux, uy, uz, R, COFFEE);
    for (let k = 0; k <= 36; k++) {
      const a = -Math.PI / 2 + (k / 36) * Math.PI;
      const out = R + Math.cos(a) * 0.33, up = Math.sin(a) * 0.3;
      sphere(x + sx * out + ux * up, y + sy * out + uy * up, z + sz * out + uz * up, 0.095, WHITE);
    }
    for (let k = 0; k < 90; k++) {
      const a = (k / 90) * Math.PI * 2;
      const c = Math.cos(a) * R * 0.95, s = Math.sin(a) * R * 0.95;
      sphere(x + ux * H2 + sx * c + wx * s, y + uy * H2 + sy * c + wy * s, z + uz * H2 + sz * c + wz * s, 0.045, WHITE);
    }
  }

  // segments being grown this tick
  const grow = new Float64Array(MAX_PIPES * 6);
  const growColor = new Uint8Array(MAX_PIPES);
  let growing = 0;

  const tile = Math.max(8, Math.round(15 * scale));
  const cols = Math.ceil(W / tile);
  const order = new Int32Array(cols * Math.ceil(H / tile));

  let engine: PipesEngine;
  let run = Math.floor(o.rng() * 2);
  let phase: 'grow' | 'hold' | 'out' = 'grow';
  let clock = 0;
  let progress = 1;
  let drawn = 0;
  let cleared = 0;
  let ticks = 0;
  let push: Animation | null = null;

  function start(): void {
    engine = new PipesEngine({ nx, ny, nz, maxPipes: MAX_PIPES, colors: PAINT.length, fill: aspect < 1 ? 0.2 : 0.24, turnChance: 0.26, rng: o.rng });
    newCamera(run++);
    pix.fill(0xff000000);
    zbuf.fill(Infinity);
    ctx.putImageData(img, 0, 0);
    phase = 'grow';
    clock = ticks = growing = 0;
    progress = 1;
    // a slow push in, run by the compositor
    push?.cancel();
    push = !o.mini && typeof canvas.animate === 'function'
      ? canvas.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.075)' }], { duration: 36_000, fill: 'forwards', easing: 'ease-out' })
      : null;
  }
  start();

  function nextTick(): void {
    engine.tick();
    ticks++;
    growing = 0;
    for (let n = 0; n < engine.count; n++) {
      const e = engine.events[n];
      view(e.x, e.y, e.z);
      if (e.type !== 1) {
        sphere(vx, vy, vz, JOINT, e.color);
        continue;
      }
      const d = DIRS[e.dir];
      const ux = ax3[0] * d[0] + ax3[3] * d[1] + ax3[6] * d[2];
      const uy = ax3[1] * d[0] + ax3[4] * d[1] + ax3[7] * d[2];
      const uz = ax3[2] * d[0] + ax3[5] * d[1] + ax3[8] * d[2];
      if (e.turned) {
        if (o.rng() < MUG_CHANCE) mug(e.color);
        else sphere(vx, vy, vz, JOINT, e.color);
      } else if (o.rng() < 0.07) {
        // a coupling ring on a straight run
        tube(vx, vy, vz, ux, uy, uz, -0.09, 0.09, RADIUS * 1.32, e.color);
        disc(vx - ux * 0.09, vy - uy * 0.09, vz - uz * 0.09, -ux, -uy, -uz, RADIUS * 1.32, e.color);
        disc(vx + ux * 0.09, vy + uy * 0.09, vz + uz * 0.09, ux, uy, uz, RADIUS * 1.32, e.color);
      }
      const at = growing * 6;
      grow[at] = vx; grow[at + 1] = vy; grow[at + 2] = vz;
      grow[at + 3] = ux; grow[at + 4] = uy; grow[at + 5] = uz;
      growColor[growing++] = e.color;
    }
  }

  function extend(from: number, to: number): void {
    for (let n = 0; n < growing; n++) {
      const at = n * 6;
      const ax = grow[at], ay = grow[at + 1], az = grow[at + 2];
      const ux = grow[at + 3], uy = grow[at + 4], uz = grow[at + 5];
      tube(ax, ay, az, ux, uy, uz, Math.max(0, from - 0.03), to, RADIUS, growColor[n]);
      sphere(ax + ux * to, ay + uy * to, az + uz * to, RADIUS, growColor[n]);
    }
  }

  function flush(): void {
    if (dx1 < dx0) return;
    ctx.putImageData(img, 0, 0, dx0, dy0, dx1 - dx0 + 1, dy1 - dy0 + 1);
    dx0 = W; dy0 = H; dx1 = 0; dy1 = 0;
  }

  return {
    frame(dt) {
      if (phase === 'grow') {
        progress += dt / TICK;
        const to = Math.min(1, progress);
        extend(drawn, to);
        drawn = to;
        if (progress >= 1) {
          if (engine.full || ticks > 900) {
            phase = 'hold';
            clock = 0;
          } else {
            progress = Math.min(progress - 1, 0.5);
            drawn = 0;
            nextTick();
            extend(0, progress);
            drawn = progress;
          }
        }
        flush();
        return;
      }
      clock += dt;
      if (phase === 'hold') {
        if (clock >= HOLD) {
          phase = 'out';
          clock = 0;
          cleared = 0;
          for (let i = 0; i < order.length; i++) order[i] = i;
          for (let i = order.length - 1; i > 0; i--) {
            const j = Math.floor(o.rng() * (i + 1));
            const t = order[i];
            order[i] = order[j];
            order[j] = t;
          }
        }
        return;
      }
      // the picture breaks up into black squares
      const goal = Math.min(order.length, Math.ceil((clock / DISSOLVE) * order.length));
      ctx.fillStyle = '#000';
      for (; cleared < goal; cleared++) {
        const c = order[cleared];
        ctx.fillRect((c % cols) * tile, Math.floor(c / cols) * tile, tile, tile);
      }
      if (clock >= DISSOLVE + 0.25) start();
    },
  };
};
