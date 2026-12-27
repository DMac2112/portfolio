// "Corner": the DM badge bouncing about. Every wall gives it a new colour, poured in from the
// side it touched. Everyone waits for the corner.
import { CornerEngine } from './cornerEngine';
import { sizeCanvas, type SaverFactory } from './types';

// the first is the badge as it is on the Start button
const PALETTES: ReadonlyArray<{ stops: readonly [string, string, string]; edge: string; light: string }> = [
  { stops: ['#6fd066', '#2f9e43', '#1c5fc4'], edge: '#134a28', light: '62,190,110' },
  { stops: ['#ffc14d', '#f0642c', '#b4184f'], edge: '#6b1520', light: '240,110,50' },
  { stops: ['#7fd8ff', '#2f79e8', '#3b2fae'], edge: '#1b2166', light: '60,140,255' },
  { stops: ['#f79be0', '#b445c9', '#4a2a9e'], edge: '#3b1657', light: '195,80,220' },
  { stops: ['#ffe680', '#e8a51c', '#9a4a0c'], edge: '#5c3206', light: '240,180,40' },
  { stops: ['#8ff5df', '#12a9a4', '#0d4a7a'], edge: '#083c46', light: '30,200,190' },
  { stops: ['#ff9a8c', '#dc2f45', '#6d1152'], edge: '#520d24', light: '230,55,80' },
];
const WIPE = 0.55;
const ECHOES = 5;
const SPARKS = 220;

function layer(w: number, h: number, paint: (g: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  paint(c.getContext('2d')!);
  return c;
}

function badge(size: number, p: (typeof PALETTES)[number]): HTMLCanvasElement {
  const n = Math.ceil(size);
  return layer(n, n, (g) => {
    g.scale(n / 48, n / 48);
    const fill = g.createLinearGradient(3, 3, 45, 45);
    fill.addColorStop(0, p.stops[0]);
    fill.addColorStop(0.52, p.stops[1]);
    fill.addColorStop(1, p.stops[2]);
    const box = () => {
      g.beginPath();
      g.moveTo(16, 3);
      g.arcTo(45, 3, 45, 45, 13);
      g.arcTo(45, 45, 3, 45, 13);
      g.arcTo(3, 45, 3, 3, 13);
      g.arcTo(3, 3, 45, 3, 13);
      g.closePath();
    };
    box();
    g.fillStyle = fill;
    g.fill();
    g.save();
    g.clip();
    const shine = g.createLinearGradient(0, 3, 0, 27);
    shine.addColorStop(0, 'rgba(255,255,255,.55)');
    shine.addColorStop(1, 'rgba(255,255,255,.06)');
    g.fillStyle = shine;
    g.beginPath();
    g.ellipse(21, 6, 33, 19, -0.08, 0, Math.PI * 2);
    g.fill();
    g.restore();
    box();
    g.strokeStyle = '#fff';
    g.lineWidth = 2.6;
    g.stroke();
    g.font = 'italic bold 19px "Trebuchet MS", "DejaVu Sans", sans-serif';
    g.textAlign = 'center';
    g.lineJoin = 'round';
    g.strokeStyle = p.edge;
    g.lineWidth = 2;
    g.strokeText('DM', 23.6, 31.5);
    g.fillStyle = '#fff';
    g.fillText('DM', 23.6, 31.5);
  });
}

export const createCorner: SaverFactory = (canvas, o) => {
  const dpr = o.mini ? 2 : Math.min(2, o.dpr);
  const ctx = sizeCanvas(canvas, o.width, o.height, dpr);
  const W = canvas.width, H = canvas.height;
  const min = Math.min(W, H);
  const size = Math.round(min * (o.mini ? 0.26 : o.width < o.height ? 0.27 : 0.17));
  // the badge has a 1.7/48 margin around its white edge; let that edge touch the walls
  const inset = (size * 1.7) / 48;
  const box = size - inset * 2;
  const speed = min * (o.mini ? 0.3 : 0.135);
  const engine = new CornerEngine(W, H, box, box, speed, o.rng);

  const badges = PALETTES.map((p) => badge(size, p));
  const pools = PALETTES.map((p) =>
    layer(256, 256, (g) => {
      const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
      grad.addColorStop(0, `rgba(${p.light},.34)`);
      grad.addColorStop(0.35, `rgba(${p.light},.12)`);
      grad.addColorStop(1, `rgba(${p.light},0)`);
      g.fillStyle = grad;
      g.fillRect(0, 0, 256, 256);
    }),
  );
  const rings = PALETTES.map((p) => `rgb(${p.light})`);

  const echoX = new Float32Array(ECHOES), echoY = new Float32Array(ECHOES), echoC = new Uint8Array(ECHOES);
  let echoHead = 0, echoClock = 0;
  const sparkX = new Float32Array(SPARKS), sparkY = new Float32Array(SPARKS);
  const sparkVX = new Float32Array(SPARKS), sparkVY = new Float32Array(SPARKS);
  const sparkC = new Uint8Array(SPARKS);

  let cur = 0, prev = 0;
  let since = 9; // seconds since the last bounce
  let hitX = 0, hitY = 0, wallX = false;
  let cornerX = 0, cornerY = 0;
  let party = 9;
  let hits = o.cornerHits ?? 0;
  let label = `Corner hits: ${hits}`;
  echoX.fill(-1e4);

  const font = `bold ${22 * dpr}px "Trebuchet MS", "DejaVu Sans", sans-serif`;
  const draw = (i: number, x: number, y: number) => ctx.drawImage(badges[i], x - inset, y - inset);

  return {
    frame(dt) {
      const hit = engine.step(dt);
      since += dt;
      party += dt;
      const { x, y } = engine;

      if (hit.wallX || hit.wallY) {
        prev = cur;
        cur = (cur + 1 + Math.floor(o.rng() * (PALETTES.length - 1))) % PALETTES.length;
        since = 0;
        wallX = hit.wallX;
        // where it touched
        hitX = hit.wallX ? (x < W / 2 ? 0 : W) : x + box / 2;
        hitY = hit.wallY ? (y < H / 2 ? 0 : H) : y + box / 2;
      }
      if (hit.corner) {
        party = 0;
        cornerX = hitX;
        cornerY = hitY;
        hits = o.onCornerHit ? o.onCornerHit() : hits + 1;
        label = `Corner hits: ${hits}`;
        const baseAngle = Math.atan2(H / 2 - hitY, W / 2 - hitX);
        for (let i = 0; i < SPARKS; i++) {
          const a = baseAngle + (o.rng() - 0.5) * Math.PI * 0.62;
          const v = min * (0.2 + o.rng() * 1.1);
          sparkX[i] = hitX;
          sparkY[i] = hitY;
          sparkVX[i] = Math.cos(a) * v;
          sparkVY[i] = Math.sin(a) * v;
          sparkC[i] = i % PALETTES.length;
        }
      }

      echoClock += dt;
      if (echoClock >= 0.42) {
        echoClock -= 0.42;
        echoX[echoHead] = x;
        echoY[echoHead] = y;
        echoC[echoHead] = cur;
        echoHead = (echoHead + 1) % ECHOES;
      }

      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);

      // the badge lights the dark around it
      const wipe = Math.min(1, since / WIPE);
      const mx = x + box / 2, my = y + box / 2;
      const spread = size * 5.2;
      ctx.globalAlpha = 1 - wipe;
      ctx.drawImage(pools[prev], mx - spread / 2, my - spread / 2, spread, spread);
      ctx.globalAlpha = wipe;
      ctx.drawImage(pools[cur], mx - spread / 2, my - spread / 2, spread, spread);

      // a corner lights the room: light from that corner and a frame round the screen
      if (party < 2.4) {
        const fade = (1 - party / 2.4) ** 2;
        const flare = min * (1.2 + party * 0.9);
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = fade;
        ctx.drawImage(pools[cur], cornerX - flare, cornerY - flare, flare * 2, flare * 2);
        ctx.drawImage(pools[cur], cornerX - flare / 2, cornerY - flare / 2, flare, flare);
        ctx.strokeStyle = rings[cur];
        ctx.lineWidth = 10 * dpr;
        ctx.strokeRect(0, 0, W, H);
        ctx.lineWidth = 3 * dpr;
        ctx.beginPath();
        ctx.arc(cornerX, cornerY, min * party * 0.75, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalCompositeOperation = 'source-over';
      }

      // the wall it touched glows for a moment
      if (since < 0.9) {
        ctx.globalAlpha = (1 - since / 0.9) ** 2;
        const reach = size * (1.6 + since * 3.2);
        const thick = size * 0.9;
        ctx.save();
        ctx.translate(hitX, hitY);
        ctx.scale(wallX ? thick / reach : 1, wallX ? 1 : thick / reach);
        ctx.drawImage(pools[cur], -reach, -reach, reach * 2, reach * 2);
        ctx.drawImage(pools[cur], -reach / 2, -reach / 2, reach, reach);
        ctx.restore();
        ctx.strokeStyle = rings[cur];
        ctx.lineWidth = Math.max(1, size * 0.02);
        ctx.beginPath();
        ctx.arc(hitX, hitY, size * (0.2 + since * 1.5), 0, Math.PI * 2);
        ctx.stroke();
      }

      for (let n = 0; n < ECHOES; n++) {
        const i = (echoHead + n) % ECHOES; // oldest first
        ctx.globalAlpha = 0.02 + (n / ECHOES) * 0.11;
        draw(echoC[i], echoX[i], echoY[i]);
      }

      // a short squash against the wall
      const squash = since < 0.22 ? Math.sin((since / 0.22) * Math.PI) * 0.11 : 0;
      const swell = party < 1.4 ? Math.sin((party / 1.4) * Math.PI) * 0.22 : 0;
      const kx = 1 + swell + (wallX ? -squash : squash * 0.7);
      const ky = 1 + swell + (wallX ? squash * 0.7 : -squash);
      const ox = wallX ? (x < W / 2 ? x : x + box) : mx;
      const oy = wallX ? my : y < H / 2 ? y : y + box;
      ctx.save();
      ctx.translate(ox, oy);
      ctx.scale(kx, ky);
      ctx.translate(-ox, -oy);
      ctx.globalAlpha = 1;
      draw(wipe < 1 ? prev : cur, x, y);
      if (wipe < 1) {
        ctx.beginPath();
        ctx.arc(hitX, hitY, size * 0.1 + wipe * (size * 2.2), 0, Math.PI * 2);
        ctx.clip();
        draw(cur, x, y);
      }
      ctx.restore();

      if (party < 3) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.lineCap = 'round';
        ctx.lineWidth = 3.6 * dpr;
        ctx.globalAlpha = Math.max(0, 1 - party / 3);
        const drag = Math.exp(-dt * 1.5);
        for (let i = 0; i < SPARKS; i++) {
          sparkVX[i] *= drag;
          sparkVY[i] = sparkVY[i] * drag + min * 0.2 * dt;
          sparkX[i] += sparkVX[i] * dt;
          sparkY[i] += sparkVY[i] * dt;
          ctx.strokeStyle = rings[sparkC[i]];
          ctx.beginPath();
          ctx.moveTo(sparkX[i], sparkY[i]);
          ctx.lineTo(sparkX[i] - sparkVX[i] * 0.09, sparkY[i] - sparkVY[i] * 0.09);
          ctx.stroke();
        }
        ctx.globalCompositeOperation = 'source-over';
      }

      if (!o.mini && party < 8 && hits > 0) {
        ctx.globalAlpha = Math.min(1, party * 2, (8 - party) / 2) * 0.85;
        ctx.fillStyle = '#fff';
        ctx.font = font;
        ctx.textAlign = 'center';
        ctx.fillText(label, W / 2, H - 28 * dpr);
      }
      ctx.globalAlpha = 1;
    },
  };
};
