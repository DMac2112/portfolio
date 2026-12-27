// Sled Lines — built-in showcase tracks (`first-drop`, `double-loop`, `alpine-run`).
// Pure TypeScript, zero DOM/React. All curves use smooth Hermite splines and circular arcs
// so the 10-point Verlet sled glides cleanly without seam snagging.

import type { LineKind, TrackLineInput, TrackSnapshot } from './engine';

export interface BuiltinTrack extends TrackSnapshot {
  id: 'first-drop' | 'double-loop' | 'alpine-run';
  name: string;
  subtitle: string;
}

type Pt = readonly [number, number];

function pushSeg(
  lines: TrackLineInput[],
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  kind: LineKind,
): void {
  lines.push({
    x1: Math.round(x1 * 2) * 0.5,
    y1: Math.round(y1 * 2) * 0.5,
    x2: Math.round(x2 * 2) * 0.5,
    y2: Math.round(y2 * 2) * 0.5,
    kind,
  });
}

function addHermite(
  lines: TrackLineInput[],
  p0: Pt,
  t0: Pt,
  p1: Pt,
  t1: Pt,
  steps: number,
  kind: LineKind,
): void {
  let px = p0[0];
  let py = p0[1];
  for (let i = 1; i <= steps; i++) {
    const u = i / steps;
    const u2 = u * u;
    const u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1;
    const h10 = u3 - 2 * u2 + u;
    const h01 = -2 * u3 + 3 * u2;
    const h11 = u3 - u2;
    const nx = h00 * p0[0] + h10 * t0[0] + h01 * p1[0] + h11 * t1[0];
    const ny = h00 * p0[1] + h10 * t0[1] + h01 * p1[1] + h11 * t1[1];
    pushSeg(lines, px, py, nx, ny, kind);
    px = nx;
    py = ny;
  }
}

function addArcDeg(
  lines: TrackLineInput[],
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number,
  steps: number,
  kind: LineKind,
): Pt {
  const rad = Math.PI / 180;
  let px = cx + r * Math.cos(startDeg * rad);
  let py = cy + r * Math.sin(startDeg * rad);
  for (let i = 1; i <= steps; i++) {
    const deg = startDeg + ((endDeg - startDeg) * i) / steps;
    const nx = cx + r * Math.cos(deg * rad);
    const ny = cy + r * Math.sin(deg * rad);
    pushSeg(lines, px, py, nx, ny, kind);
    px = nx;
    py = ny;
  }
  return [px, py];
}

function addPine(lines: TrackLineInput[], bx: number, by: number, scale = 1): void {
  const h = 36 * scale;
  const w = 14 * scale;
  // Trunk
  pushSeg(lines, bx, by, bx, by - h * 0.25, 2);
  // Three layered boughs
  pushSeg(lines, bx - w, by - h * 0.22, bx, by - h * 0.56, 2);
  pushSeg(lines, bx, by - h * 0.56, bx + w, by - h * 0.22, 2);
  pushSeg(lines, bx - w * 0.78, by - h * 0.48, bx, by - h * 0.80, 2);
  pushSeg(lines, bx, by - h * 0.80, bx + w * 0.78, by - h * 0.48, 2);
  pushSeg(lines, bx - w * 0.52, by - h * 0.72, bx, by - h, 2);
  pushSeg(lines, bx, by - h, bx + w * 0.52, by - h * 0.72, 2);
}

function addFinishArch(lines: TrackLineInput[], cx: number, floorY: number): void {
  const w = 22;
  const h = 68;
  // Twin posts + top banner
  pushSeg(lines, cx - w, floorY, cx - w, floorY - h, 2);
  pushSeg(lines, cx + w, floorY, cx + w, floorY - h, 2);
  pushSeg(lines, cx - w - 6, floorY - h, cx + w + 6, floorY - h, 2);
  pushSeg(lines, cx - w - 6, floorY - h + 14, cx + w + 6, floorY - h + 14, 2);
  // Diagonal pennant braces
  pushSeg(lines, cx - w, floorY - h + 14, cx - w + 14, floorY - h, 2);
  pushSeg(lines, cx - w + 14, floorY - h + 14, cx - w + 28, floorY - h, 2);
  pushSeg(lines, cx - w + 28, floorY - h + 14, cx + w, floorY - h, 2);
}

function addMountainRidge(lines: TrackLineInput[], pts: readonly Pt[]): void {
  for (let i = 0; i < pts.length - 1; i++) {
    pushSeg(lines, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], 2);
  }
}

function buildFirstDrop(): BuiltinTrack {
  const lines: TrackLineInput[] = [];

  // Smooth opening launch curve
  addHermite(lines, [-30, 2], [180, 10], [420, 210], [280, 80], 24, 0);
  // Boost strip through valley into gentle launch lip
  addHermite(lines, [420, 210], [160, 45], [560, 234], [140, -6], 10, 1);
  addHermite(lines, [560, 234], [100, -4], [645, 228], [100, -6], 7, 0);

  // Air gap (645 -> 710), then wide tangent-matched catch slope
  addHermite(lines, [710, 224], [220, 45], [1120, 376], [300, 65], 24, 0);

  // Rolling wave + second boost
  addHermite(lines, [1120, 376], [200, 45], [1360, 418], [180, -10], 14, 0);
  addHermite(lines, [1360, 418], [180, -10], [1570, 396], [180, -30], 12, 1);
  addHermite(lines, [1570, 396], [160, -26], [1760, 360], [200, 15], 12, 0);

  // Downhill finish runout & gentle uphill brake
  addHermite(lines, [1760, 360], [220, 25], [2080, 430], [260, 30], 18, 0);
  addHermite(lines, [2080, 430], [260, 30], [2480, 444], [240, 0], 18, 0);
  addHermite(lines, [2480, 444], [180, 0], [2720, 390], [140, -65], 12, 0);

  // Scenery ink: pine groves, mountain silhouette, finish arch
  addMountainRidge(lines, [
    [-120, -40], [140, -140], [380, -45], [640, -165], [960, -30],
    [1280, -150], [1640, -50], [1980, -170], [2380, -40], [2760, -120],
  ]);
  addPine(lines, 180, 88, 0.9);
  addPine(lines, 235, 118, 1.15);
  addPine(lines, 880, 268, 1.0);
  addPine(lines, 930, 290, 0.85);
  addPine(lines, 1260, 405, 1.1);
  addPine(lines, 1890, 382, 0.95);
  addPine(lines, 2190, 439, 1.15);
  addFinishArch(lines, 2360, 443);

  return {
    id: 'first-drop',
    name: 'First Drop',
    subtitle: 'Smooth hills, boost kicker & pine ridge',
    flagX: 0,
    flagY: 0,
    lines,
  };
}

function buildDoubleLoop(): BuiltinTrack {
  const lines: TrackLineInput[] = [];

  // Smooth drop into fast boost chute feeding Loop #1 (R = 72)
  addHermite(lines, [-30, 2], [160, 10], [210, 145], [180, 145], 16, 0);
  addHermite(lines, [210, 145], [180, 145], [450, 276], [220, 35], 18, 1);
  addHermite(lines, [450, 276], [80, 12], [518, 282], [65, 5], 6, 0);

  // Loop #1: center (600, 220), R = 72; short 75-unit tangent entry onto 95 deg (x=593.7, y=291.7)
  addArcDeg(lines, 600, 220, 72, 95, -10, 14, 1);
  const loop1Exit = addArcDeg(lines, 600, 220, 72, -10, -180, 24, 0);
  // Wide two-stage pullout passing ~95 units below Loop #1 bottom (y=292 -> y=387 at x=610)
  addHermite(lines, loop1Exit, [0, 140], [565, 348], [90, 100], 12, 0);
  addHermite(lines, [565, 348], [150, 166], [790, 455], [240, 18], 18, 0);

  // Valley boost sprint feeding Loop #2 (R = 74)
  addHermite(lines, [790, 455], [160, 12], [985, 466], [140, 8], 14, 1);
  addHermite(lines, [985, 466], [60, 4], [1030, 468], [45, 4], 5, 0);

  // Loop #2: center (1114, 404), R = 74; entry at 95 deg (x=1107.6, y=477.7)
  addArcDeg(lines, 1114, 404, 74, 95, -10, 14, 1);
  const loop2Exit = addArcDeg(lines, 1114, 404, 74, -10, -180, 24, 0);
  // Wide two-stage pullout passing ~95 units below Loop #2 bottom (y=478 -> y=573 at x=1124)
  addHermite(lines, loop2Exit, [0, 140], [1078, 534], [90, 100], 12, 0);
  addHermite(lines, [1078, 534], [150, 166], [1310, 642], [240, 18], 18, 0);

  // Sweeping finish valley & gentle brake rise
  addHermite(lines, [1310, 642], [240, 15], [1620, 654], [240, 0], 20, 0);
  addHermite(lines, [1620, 654], [180, 0], [1880, 592], [150, -65], 14, 0);

  // Scenery: loop support struts, peaks & finish gate
  pushSeg(lines, 538, 258, 524, 345, 2);
  pushSeg(lines, 662, 258, 678, 345, 2);
  pushSeg(lines, 1050, 444, 1036, 530, 2);
  pushSeg(lines, 1178, 444, 1192, 530, 2);
  addMountainRidge(lines, [
    [-100, -50], [200, -170], [490, -20], [820, -155], [1160, -10], [1540, -140], [1900, -30],
  ]);
  addPine(lines, 1430, 648, 1.05);
  addPine(lines, 1480, 651, 0.9);
  addFinishArch(lines, 1580, 654);

  return {
    id: 'double-loop',
    name: 'Twin Loop',
    subtitle: 'Boost chutes into two consecutive loops',
    flagX: 0,
    flagY: 0,
    lines,
  };
}

function buildAlpineRun(): BuiltinTrack {
  const lines: TrackLineInput[] = [];

  // Opening ski drop
  addHermite(lines, [-30, 2], [180, 10], [360, 178], [220, 90], 22, 0);

  // Boost tunnel (360..580) into gentle launch lip (580..700)
  addHermite(lines, [360, 178], [160, 65], [580, 224], [150, -4], 14, 1);
  addHermite(lines, [580, 224], [110, -3], [700, 218], [110, -6], 8, 0);

  // Tunnel canopy in scenery ink overhead
  addHermite(lines, [370, 118], [160, 62], [590, 162], [150, -4], 10, 2);
  for (let tx = 395; tx <= 570; tx += 44) {
    const u = (tx - 370) / 220;
    const topY = 118 + u * 44;
    const botY = 182 + u * 42;
    pushSeg(lines, tx, topY, tx, botY, 2);
  }

  // Air gap (700 -> 790) onto broad, gentle downhill catch & wide valley pullout
  addHermite(lines, [790, 224], [240, 56], [1260, 386], [280, 72], 26, 0);
  addHermite(lines, [1260, 386], [240, 62], [1620, 444], [220, -4], 22, 0);

  // Second boost wave & gentle launch lip
  addHermite(lines, [1620, 444], [160, -3], [1820, 434], [150, -6], 14, 1);
  addHermite(lines, [1820, 434], [110, -4], [1930, 428], [100, -6], 8, 0);

  // Second catch slope into broad alpine bowl & boost climb
  addHermite(lines, [2010, 436], [240, 48], [2460, 548], [260, 22], 24, 0);
  addHermite(lines, [2460, 548], [200, 16], [2720, 532], [200, -24], 16, 1);
  addHermite(lines, [2720, 532], [180, -22], [2920, 502], [200, 4], 14, 0);

  // Final finish plateau & brake rise
  addHermite(lines, [2920, 502], [240, 4], [3260, 514], [220, 0], 18, 0);
  addHermite(lines, [3260, 514], [180, 0], [3480, 456], [140, -65], 12, 0);

  // Alpine ridge backdrop, pine clusters, finish gate
  addMountainRidge(lines, [
    [-150, -60], [180, -210], [520, -40], [880, -235], [1240, -35],
    [1620, -220], [1980, -30], [2360, -215], [2740, -50], [3120, -190], [3500, -60],
  ]);
  addPine(lines, 160, 74, 1.0);
  addPine(lines, 990, 286, 1.1);
  addPine(lines, 1045, 308, 0.85);
  addPine(lines, 2220, 502, 1.15);
  addPine(lines, 2990, 504, 1.0);
  addFinishArch(lines, 3140, 510);

  return {
    id: 'alpine-run',
    name: 'Alpine Slalom',
    subtitle: 'Boost tunnel, twin jumps & high-altitude bowl',
    flagX: 0,
    flagY: 0,
    lines,
  };
}

export const TRACKS: readonly BuiltinTrack[] = [
  buildFirstDrop(),
  buildDoubleLoop(),
  buildAlpineRun(),
];

export function getBuiltinTrack(id: string): BuiltinTrack | undefined {
  return TRACKS.find((t) => t.id === id);
}
