// Rusty Trail — 10 handcrafted Polish countryside tracks.
// Pure data and geometry builders: ZERO DOM, ZERO React, ZERO audio, ZERO randomness.

export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

export type PropKind = 'roof' | 'ramp' | 'bridge' | 'loop';

export interface TerrainProp {
  readonly kind: PropKind;
  readonly points: readonly Vec2[];
  readonly oneWay?: boolean;
  readonly thickness?: number;
  readonly normalFlip?: boolean;
}

export interface BellDef {
  readonly x: number;
  readonly y: number;
}

export interface GateDef {
  readonly x: number;
  readonly y: number;
}

export interface BarnDef {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly roofH: number;
}

export interface TreeDef {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

export interface FenceDef {
  readonly x1: number;
  readonly x2: number;
}

export interface CreekDef {
  readonly x1: number;
  readonly x2: number;
  readonly y: number;
}

export type SkyTint = 'morning' | 'noon' | 'dusk';

export interface TrackDef {
  readonly id: string;
  readonly name: string;
  readonly difficulty: 'Very easy' | 'Easy' | 'Medium' | 'Hard' | 'Tough' | 'Mean';
  readonly startX: number;
  readonly ground: readonly Vec2[];
  readonly props: readonly TerrainProp[];
  readonly bells: readonly [BellDef, BellDef, BellDef, BellDef, BellDef];
  readonly gate: GateDef;
  readonly barns: readonly BarnDef[];
  readonly trees: readonly TreeDef[];
  readonly fences: readonly FenceDef[];
  readonly creeks: readonly CreekDef[];
  readonly skyTint: SkyTint;
}

function pushPoint(pts: Vec2[], x: number, y: number): void {
  const prev = pts[pts.length - 1];
  if (prev && Math.abs(prev.x - x) < 1e-6 && Math.abs(prev.y - y) < 1e-6) return;
  pts.push({ x, y });
}

function addFlat(pts: Vec2[], x0: number, y0: number, x1: number): void {
  pushPoint(pts, x0, y0);
  pushPoint(pts, x1, y0);
}

function addCosineSlope(
  pts: Vec2[],
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  steps: number,
): void {
  pushPoint(pts, x0, y0);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const ease = 0.5 - 0.5 * Math.cos(Math.PI * t);
    pushPoint(pts, x0 + (x1 - x0) * t, y0 + (y1 - y0) * ease);
  }
}

/** A kicker, a sharp drop into a hollow and a gentle climb out. Ends at x0 + up + floor + 14. */
function addLeap(pts: Vec2[], x0: number, up: number, rise: number, fall: number, floor: number): void {
  pushPoint(pts, x0, 0);
  for (let i = 1; i <= 6; i++) {
    const t = i / 6;
    pushPoint(pts, x0 + up * t, -rise * t * t);
  }
  pushPoint(pts, x0 + up + 1, fall);
  addFlat(pts, x0 + up + 1, fall, x0 + up + floor);
  addCosineSlope(pts, x0 + up + floor, fall, x0 + up + floor + 14, 0, 6);
}

function buildLoopRing(cx: number, cy: number, radius: number, segments = 32): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = Math.PI * 0.5 - (i / segments) * Math.PI * 2;
    pts.push({
      x: cx + radius * Math.cos(a),
      y: cy + radius * Math.sin(a),
    });
  }
  return pts;
}

function buildTrack1(): TrackDef {
  const g: Vec2[] = [];
  addFlat(g, -12, 0, 18);
  addCosineSlope(g, 18, 0, 52, -2.5, 10);
  addCosineSlope(g, 52, -2.5, 90, 1.5, 12);
  addCosineSlope(g, 90, 1.5, 132, -3.0, 12);
  addCosineSlope(g, 132, -3.0, 174, 1.0, 12);
  addCosineSlope(g, 174, 1.0, 218, -2.2, 12);
  addCosineSlope(g, 218, -2.2, 260, 0.8, 12);
  addCosineSlope(g, 260, 0.8, 304, -2.0, 12);
  addCosineSlope(g, 304, -2.0, 344, 0, 12);
  addFlat(g, 344, 0, 380);

  return {
    id: 'meadow-lane',
    name: 'Meadow Lane',
    difficulty: 'Very easy',
    startX: 6,
    ground: g,
    props: [],
    bells: [
      { x: 52, y: -3.15 },
      { x: 132, y: -3.65 },
      { x: 174, y: 0.35 },
      { x: 218, y: -2.85 },
      { x: 304, y: -2.65 },
    ],
    gate: { x: 358, y: 0 },
    barns: [
      { x: -2, y: 0, w: 12, h: 4.5, roofH: 2.6 },
      { x: 362, y: 0, w: 14, h: 5.0, roofH: 2.8 },
    ],
    trees: [
      { x: 24, y: -0.2, r: 2.8 },
      { x: 72, y: -0.4, r: 3.1 },
      { x: 152, y: -1.0, r: 2.6 },
      { x: 240, y: -0.6, r: 2.9 },
      { x: 326, y: -1.0, r: 3.0 },
    ],
    fences: [
      { x1: 10, x2: 40 },
      { x1: 186, x2: 214 },
      { x1: 344, x2: 356 },
    ],
    creeks: [],
    skyTint: 'morning',
  };
}

function buildTrack2(): TrackDef {
  const g: Vec2[] = [];
  addFlat(g, -12, 0, 18);
  addCosineSlope(g, 18, 0, 48, -4.0, 10);
  addCosineSlope(g, 48, -4.0, 80, 1.5, 12);
  addCosineSlope(g, 80, 1.5, 114, -1.0, 10);
  addCosineSlope(g, 114, -1.0, 134, 1.8, 8);
  addCosineSlope(g, 134, 1.8, 158, 0, 8);
  addCosineSlope(g, 158, 0, 194, -4.5, 12);
  addCosineSlope(g, 194, -4.5, 232, 1.0, 12);
  addCosineSlope(g, 232, 1.0, 270, -3.2, 12);
  addCosineSlope(g, 270, -3.2, 308, 0.8, 12);
  addCosineSlope(g, 308, 0.8, 340, 0, 10);
  addFlat(g, 340, 0, 376);

  return {
    id: 'hayfield-rollers',
    name: 'Hayfield Rollers',
    difficulty: 'Easy',
    startX: 6,
    ground: g,
    props: [
      {
        kind: 'ramp',
        oneWay: true,
        thickness: 0.35,
        points: [
          { x: 100, y: -0.3 },
          { x: 118, y: -2.6 },
        ],
      },
    ],
    bells: [
      { x: 48, y: -4.7 },
      { x: 118, y: -3.25 },
      { x: 194, y: -5.2 },
      { x: 270, y: -3.9 },
      { x: 308, y: 0.1 },
    ],
    gate: { x: 354, y: 0 },
    barns: [
      { x: 92, y: 0.4, w: 11, h: 4.0, roofH: 2.2 },
      { x: 358, y: 0, w: 13, h: 4.8, roofH: 2.7 },
    ],
    trees: [
      { x: 22, y: -0.1, r: 2.9 },
      { x: 142, y: 1.0, r: 2.5 },
      { x: 248, y: -0.5, r: 3.1 },
      { x: 326, y: 0.2, r: 2.7 },
    ],
    fences: [
      { x1: 8, x2: 32 },
      { x1: 162, x2: 184 },
      { x1: 340, x2: 352 },
    ],
    creeks: [],
    skyTint: 'morning',
  };
}

function buildTrack3(): TrackDef {
  const g: Vec2[] = [];
  addFlat(g, -12, 0, 18);
  addCosineSlope(g, 18, 0, 56, -4.2, 12);
  addCosineSlope(g, 56, -4.2, 70, -3.0, 6);
  addCosineSlope(g, 70, -3.0, 84, -4.2, 6);
  addCosineSlope(g, 84, -4.2, 114, 0.8, 10);
  addCosineSlope(g, 114, 0.8, 148, -3.8, 12);
  addCosineSlope(g, 148, -3.8, 164, -3.0, 6);
  addCosineSlope(g, 164, -3.0, 180, -3.8, 6);
  addCosineSlope(g, 180, -3.8, 218, 0.8, 12);
  addCosineSlope(g, 218, 0.8, 256, -3.2, 12);
  addCosineSlope(g, 256, -3.2, 270, -2.4, 6);
  addCosineSlope(g, 270, -2.4, 284, -3.2, 6);
  addCosineSlope(g, 284, -3.2, 326, 0, 12);
  addFlat(g, 326, 0, 330);
  // Brake before the drop
  addLeap(g, 330, 8, 3.5, 4, 14);
  addFlat(g, 366, 0, 406);

  return {
    id: 'old-barn-roof',
    name: 'Old Barn Roof',
    difficulty: 'Easy',
    startX: 6,
    ground: g,
    props: [
      {
        kind: 'roof',
        thickness: 0.42,
        points: [
          { x: 56, y: -4.2 },
          { x: 70, y: -7.2 },
          { x: 84, y: -4.2 },
        ],
      },
      {
        kind: 'roof',
        thickness: 0.42,
        points: [
          { x: 148, y: -3.8 },
          { x: 164, y: -7.4 },
          { x: 180, y: -3.8 },
        ],
      },
      {
        kind: 'roof',
        thickness: 0.42,
        points: [
          { x: 256, y: -3.2 },
          { x: 270, y: -6.2 },
          { x: 284, y: -3.2 },
        ],
      },
    ],
    bells: [
      { x: 40, y: -2.85 },
      { x: 70, y: -7.9 },
      { x: 114, y: 0.1 },
      { x: 164, y: -8.1 },
      { x: 270, y: -6.9 },
    ],
    gate: { x: 382, y: 0 },
    barns: [
      { x: 56, y: -4.2, w: 28, h: 4.5, roofH: 3.0 },
      { x: 148, y: -3.8, w: 32, h: 4.2, roofH: 3.6 },
      { x: 256, y: -3.2, w: 28, h: 4.0, roofH: 3.0 },
    ],
    trees: [
      { x: 20, y: -0.1, r: 2.8 },
      { x: 124, y: -0.8, r: 3.0 },
      { x: 208, y: -0.1, r: 2.7 },
      { x: 310, y: -0.9, r: 2.9 },
    ],
    fences: [
      { x1: 6, x2: 30 },
      { x1: 96, x2: 126 },
      { x1: 370, x2: 380 },
    ],
    creeks: [],
    skyTint: 'noon',
  };
}

function buildTrack4(): TrackDef {
  const g: Vec2[] = [];
  addFlat(g, -12, 0, 16);
  addCosineSlope(g, 16, 0, 48, 6.0, 12);
  addCosineSlope(g, 48, 6.0, 82, -1.5, 12);
  addCosineSlope(g, 82, -1.5, 112, 4.5, 12);
  addCosineSlope(g, 112, 4.5, 148, 1.0, 12);
  addCosineSlope(g, 148, 1.0, 184, -4.5, 12);
  addCosineSlope(g, 184, -4.5, 222, 4.0, 12);
  addCosineSlope(g, 222, 4.0, 262, -3.5, 12);
  addCosineSlope(g, 262, -3.5, 298, 0, 12);
  addFlat(g, 298, 0, 302);
  // Lean on the leap
  addLeap(g, 302, 8, 3.5, 2, 24);
  addFlat(g, 348, 0, 388);

  return {
    id: 'orchard-dip',
    name: 'Orchard Dip',
    difficulty: 'Medium',
    startX: 6,
    ground: g,
    props: [
      {
        kind: 'bridge',
        oneWay: true,
        thickness: 0.36,
        points: [
          { x: 86, y: -2.2 },
          { x: 110, y: -2.2 },
          { x: 124, y: 2.0 },
        ],
      },
    ],
    bells: [
      { x: 48, y: 5.3 },
      { x: 96, y: -2.9 },
      { x: 184, y: -5.2 },
      { x: 222, y: 3.3 },
      { x: 262, y: -4.2 },
    ],
    gate: { x: 364, y: 0 },
    barns: [
      { x: -4, y: 0, w: 12, h: 4.4, roofH: 2.5 },
      { x: 368, y: 0, w: 14, h: 5.0, roofH: 2.9 },
    ],
    trees: [
      { x: 30, y: 2.4, r: 2.8 },
      { x: 64, y: 2.6, r: 3.0 },
      { x: 162, y: -1.4, r: 3.2 },
      { x: 204, y: 0.2, r: 2.9 },
      { x: 282, y: -1.6, r: 2.7 },
    ],
    fences: [
      { x1: 6, x2: 24 },
      { x1: 350, x2: 362 },
    ],
    creeks: [],
    skyTint: 'noon',
  };
}

function buildTrack5(): TrackDef {
  const g: Vec2[] = [];
  addFlat(g, -12, 0, 16);
  addFlat(g, 16, 0, 36);
  addCosineSlope(g, 36, 0, 48, 4.5, 6);
  addFlat(g, 48, 4.5, 66);
  addCosineSlope(g, 66, 4.5, 78, 0, 6);
  addCosineSlope(g, 78, 0, 122, -6.5, 14);
  addCosineSlope(g, 122, -6.5, 154, -2.0, 10);
  addCosineSlope(g, 154, -2.0, 180, -4.0, 10);
  addCosineSlope(g, 180, -4.0, 192, 4.5, 6);
  addFlat(g, 192, 4.5, 204);
  addCosineSlope(g, 204, 4.5, 224, 0, 8);
  addCosineSlope(g, 224, 0, 256, -3.0, 10);
  addFlat(g, 256, -3.0, 276);
  addCosineSlope(g, 276, -3.0, 308, -6.0, 10);
  addCosineSlope(g, 308, -6.0, 344, 0, 12);
  addFlat(g, 344, 0, 380);

  return {
    id: 'timber-bridge',
    name: 'Timber Bridge',
    difficulty: 'Medium',
    // One bell hangs behind the start: turn round for it
    startX: 28,
    ground: g,
    props: [
      {
        kind: 'bridge',
        thickness: 0.4,
        points: [
          { x: 34, y: 0 },
          { x: 80, y: 0 },
        ],
      },
      {
        kind: 'ramp',
        oneWay: true,
        thickness: 0.36,
        points: [
          { x: 170, y: -3.3 },
          { x: 184, y: -6.0 },
        ],
      },
      {
        kind: 'bridge',
        oneWay: true,
        thickness: 0.38,
        points: [
          { x: 192, y: -2.8 },
          { x: 224, y: 0 },
        ],
      },
    ],
    bells: [
      { x: 10, y: -0.7 },
      { x: 122, y: -7.2 },
      { x: 189, y: -5.8 },
      { x: 266, y: -3.7 },
      { x: 308, y: -6.7 },
    ],
    gate: { x: 358, y: 0 },
    barns: [
      { x: 256, y: -3.0, w: 18, h: 4.5, roofH: 2.5 },
      { x: 362, y: 0, w: 14, h: 4.8, roofH: 2.8 },
    ],
    trees: [
      { x: 22, y: 0, r: 2.7 },
      { x: 100, y: -3.2, r: 3.1 },
      { x: 142, y: -3.8, r: 2.8 },
      { x: 326, y: -2.8, r: 3.0 },
    ],
    fences: [
      { x1: 2, x2: 22 },
      { x1: 230, x2: 252 },
      { x1: 342, x2: 356 },
    ],
    creeks: [
      { x1: 42, x2: 72, y: 3.4 },
      { x1: 186, x2: 210, y: 3.4 },
    ],
    skyTint: 'noon',
  };
}

function buildTrack6(): TrackDef {
  const g: Vec2[] = [];
  addFlat(g, -12, -16, 18);
  addCosineSlope(g, 18, -16, 48, -18.5, 10);
  addCosineSlope(g, 48, -18.5, 76, -15.5, 10);
  addCosineSlope(g, 76, -15.5, 126, 0, 18);
  addFlat(g, 126, 0, 178);
  addCosineSlope(g, 178, 0, 210, -2.5, 10);
  addCosineSlope(g, 210, -2.5, 242, 2.0, 12);
  addCosineSlope(g, 242, 2.0, 284, -3.5, 14);
  addCosineSlope(g, 284, -3.5, 326, 1.0, 14);
  addCosineSlope(g, 326, 1.0, 362, 0, 12);
  addFlat(g, 362, 0, 366);
  // One more leap after the loop
  addLeap(g, 366, 5, 3.5, 4, 24);
  addFlat(g, 409, 0, 449);

  return {
    id: 'mill-wheel-loop',
    name: 'Mill Wheel Loop',
    difficulty: 'Hard',
    startX: 6,
    ground: g,
    props: [
      {
        kind: 'loop',
        thickness: 0.44,
        points: buildLoopRing(152, -4.0, 4.0, 32),
      },
      {
        kind: 'ramp',
        oneWay: true,
        thickness: 0.36,
        points: [
          { x: 202, y: -1.8 },
          { x: 218, y: -4.4 },
        ],
      },
    ],
    bells: [
      { x: 48, y: -19.2 },
      { x: 132, y: -0.7 },
      { x: 152, y: -7.2 },
      { x: 218, y: -5.0 },
      { x: 284, y: -4.2 },
    ],
    gate: { x: 425, y: 0 },
    barns: [
      { x: -6, y: -16, w: 13, h: 4.5, roofH: 2.6 },
      { x: 429, y: 0, w: 14, h: 5.0, roofH: 2.8 },
    ],
    trees: [
      { x: 24, y: -16.4, r: 2.8 },
      { x: 186, y: -0.4, r: 3.1 },
      { x: 262, y: -0.8, r: 2.9 },
      { x: 344, y: 0.5, r: 2.7 },
    ],
    fences: [
      { x1: 6, x2: 26 },
      { x1: 126, x2: 142 },
      { x1: 413, x2: 423 },
    ],
    creeks: [],
    skyTint: 'noon',
  };
}

function buildTrack7(): TrackDef {
  const g: Vec2[] = [];
  addFlat(g, -12, 0, 16);
  addCosineSlope(g, 16, 0, 38, -5.0, 10);
  addFlat(g, 38, -5.0, 62);
  addCosineSlope(g, 62, -5.0, 78, 3.0, 8);
  addFlat(g, 78, 3.0, 108);
  addCosineSlope(g, 108, 3.0, 126, -3.0, 8);
  addCosineSlope(g, 126, -3.0, 152, -11.5, 12);
  addFlat(g, 152, -11.5, 184);
  addCosineSlope(g, 184, -11.5, 214, -4.0, 12);
  addCosineSlope(g, 214, -4.0, 242, -8.8, 12);
  addCosineSlope(g, 242, -8.8, 258, 2.8, 10);
  addFlat(g, 258, 2.8, 292);
  addCosineSlope(g, 292, 2.8, 328, -4.5, 14);
  addCosineSlope(g, 328, -4.5, 366, -1.0, 12);
  addCosineSlope(g, 366, -1.0, 396, -4.2, 10);
  addCosineSlope(g, 396, -4.2, 426, 0, 10);
  addFlat(g, 426, 0, 462);

  return {
    id: 'quarry-steps',
    name: 'Quarry Steps',
    difficulty: 'Tough',
    startX: 6,
    ground: g,
    props: [
      {
        kind: 'bridge',
        oneWay: true,
        thickness: 0.38,
        points: [
          { x: 62, y: -5.0 },
          { x: 74, y: -5.0 },
          { x: 78, y: -5.7 },
        ],
      },
      {
        kind: 'bridge',
        oneWay: true,
        thickness: 0.38,
        points: [
          { x: 85, y: -3.5 },
          { x: 106, y: -3.5 },
        ],
      },
      {
        kind: 'bridge',
        oneWay: true,
        thickness: 0.38,
        points: [
          { x: 242, y: -8.8 },
          { x: 288, y: -4.8 },
        ],
      },
    ],
    bells: [
      { x: 50, y: -5.7 },
      { x: 95, y: -4.2 },
      { x: 168, y: -12.2 },
      { x: 274, y: 2.1 },
      { x: 396, y: -4.9 },
    ],
    gate: { x: 438, y: 0 },
    barns: [
      { x: 42, y: -5.0, w: 16, h: 4.5, roofH: 2.5 },
      { x: 156, y: -11.5, w: 20, h: 4.8, roofH: 2.8 },
    ],
    trees: [
      { x: 20, y: -0.6, r: 2.6 },
      { x: 202, y: -7.2, r: 3.0 },
      { x: 344, y: -2.6, r: 2.8 },
      { x: 416, y: -1.1, r: 2.7 },
    ],
    fences: [
      { x1: 6, x2: 18 },
      { x1: 426, x2: 436 },
    ],
    creeks: [{ x1: 80, x2: 106, y: 2.2 }],
    skyTint: 'dusk',
  };
}

function buildTrack8(): TrackDef {
  const g: Vec2[] = [];
  addFlat(g, -12, 0, 16);
  addCosineSlope(g, 16, 0, 44, -4.0, 10);
  addCosineSlope(g, 44, -4.0, 74, -3.5, 10);
  addCosineSlope(g, 74, -3.5, 112, -3.5, 12);
  addCosineSlope(g, 112, -3.5, 140, -1.0, 10);
  addCosineSlope(g, 140, -1.0, 162, -4.5, 8);
  addCosineSlope(g, 162, -4.5, 174, 4.0, 6);
  addFlat(g, 174, 4.0, 186);
  addCosineSlope(g, 186, 4.0, 204, 0, 8);
  addCosineSlope(g, 204, 0, 242, -14.5, 14);
  addCosineSlope(g, 242, -14.5, 290, 2.0, 16);
  addFlat(g, 290, 2.0, 334);
  addCosineSlope(g, 334, 2.0, 366, -4.5, 12);
  addFlat(g, 366, -4.5, 392);
  addCosineSlope(g, 392, -4.5, 422, -10.5, 12);
  addFlat(g, 422, -10.5, 448);
  addCosineSlope(g, 448, -10.5, 474, -2.0, 12);
  addCosineSlope(g, 474, -2.0, 486, -8.2, 8);
  addCosineSlope(g, 486, -8.2, 498, 1.0, 8);
  addFlat(g, 498, 1.0, 520);
  addCosineSlope(g, 520, 1.0, 536, 0, 8);
  addFlat(g, 536, 0, 574);

  return {
    id: 'devils-acre',
    name: "Devil's Acre",
    difficulty: 'Mean',
    startX: 6,
    ground: g,
    props: [
      {
        kind: 'roof',
        thickness: 0.42,
        points: [
          { x: 44, y: -4.0 },
          { x: 58, y: -9.2 },
          { x: 70, y: -4.0 },
        ],
      },
      {
        kind: 'roof',
        thickness: 0.42,
        points: [
          { x: 78, y: -3.5 },
          { x: 94, y: -9.6 },
          { x: 112, y: -3.5 },
        ],
      },
      {
        kind: 'ramp',
        oneWay: true,
        thickness: 0.36,
        points: [
          { x: 148, y: -2.0 },
          { x: 164, y: -5.8 },
        ],
      },
      {
        kind: 'bridge',
        oneWay: true,
        thickness: 0.38,
        points: [
          { x: 174, y: -2.8 },
          { x: 204, y: 0 },
        ],
      },
      {
        kind: 'loop',
        thickness: 0.44,
        points: buildLoopRing(310, -2.0, 4.0, 32),
      },
      {
        kind: 'bridge',
        oneWay: true,
        thickness: 0.38,
        points: [
          { x: 486, y: -8.2 },
          { x: 526, y: -4.2 },
        ],
      },
    ],
    bells: [
      { x: 94, y: -10.3 },
      { x: 170, y: -6.0 },
      { x: 310, y: -5.2 },
      { x: 435, y: -11.2 },
      { x: 510, y: 0.3 },
    ],
    gate: { x: 548, y: 0 },
    barns: [
      { x: 44, y: -4.0, w: 26, h: 4.5, roofH: 5.2 },
      { x: 78, y: -3.5, w: 34, h: 4.5, roofH: 6.1 },
      { x: 552, y: 0, w: 15, h: 5.2, roofH: 3.0 },
    ],
    trees: [
      { x: 24, y: -1.1, r: 2.8 },
      { x: 124, y: -2.2, r: 3.0 },
      { x: 348, y: -0.9, r: 2.9 },
      { x: 462, y: -5.8, r: 3.1 },
    ],
    fences: [
      { x1: 6, x2: 20 },
      { x1: 290, x2: 302 },
      { x1: 536, x2: 546 },
    ],
    creeks: [{ x1: 168, x2: 192, y: 3.0 }],
    skyTint: 'dusk',
  };
}

function buildTrack9(): TrackDef {
  const g: Vec2[] = [];
  addFlat(g, -12, 0, 16);
  addCosineSlope(g, 16, 0, 50, -4.0, 12);
  addCosineSlope(g, 50, -4.0, 66, -3.0, 6);
  addCosineSlope(g, 66, -3.0, 82, -4.0, 6);
  addCosineSlope(g, 82, -4.0, 108, -1.0, 10);
  addCosineSlope(g, 108, -1.0, 128, -4.2, 8);
  addCosineSlope(g, 128, -4.2, 142, 2.8, 8);
  addFlat(g, 142, 2.8, 164);
  addCosineSlope(g, 164, 2.8, 186, -1.0, 10);
  addCosineSlope(g, 186, -1.0, 226, -14.5, 14);
  addCosineSlope(g, 226, -14.5, 274, 0, 16);
  addFlat(g, 274, 0, 326);
  addCosineSlope(g, 326, 0, 346, -2.2, 8);
  addCosineSlope(g, 346, -2.2, 358, 4.2, 6);
  addFlat(g, 358, 4.2, 382);
  addCosineSlope(g, 382, 4.2, 398, 0, 8);
  addFlat(g, 398, 0, 414);
  addCosineSlope(g, 414, 0, 446, -8.0, 12);
  addFlat(g, 446, -8.0, 458);
  addCosineSlope(g, 458, -8.0, 498, 0, 14);
  addFlat(g, 498, 0, 538);

  return {
    id: 'twin-silos',
    name: 'Twin Silos',
    difficulty: 'Tough',
    startX: 6,
    ground: g,
    props: [
      {
        kind: 'roof',
        thickness: 0.42,
        points: [
          { x: 50, y: -4.0 },
          { x: 66, y: -8.4 },
          { x: 82, y: -4.0 },
        ],
      },
      {
        kind: 'bridge',
        oneWay: true,
        thickness: 0.38,
        points: [
          { x: 128, y: -4.2 },
          { x: 174, y: -4.2 },
        ],
      },
      {
        kind: 'loop',
        thickness: 0.44,
        points: buildLoopRing(298, -4.0, 4.0, 32),
      },
      {
        kind: 'ramp',
        oneWay: true,
        thickness: 0.36,
        points: [
          { x: 342, y: -1.8 },
          { x: 358, y: -5.8 },
        ],
      },
      {
        kind: 'bridge',
        oneWay: true,
        thickness: 0.38,
        points: [
          { x: 366, y: -2.8 },
          { x: 398, y: 0 },
        ],
      },
    ],
    bells: [
      { x: 66, y: -9.1 },
      { x: 152, y: 2.1 },
      { x: 298, y: -7.2 },
      { x: 364, y: -6.2 },
      { x: 452, y: -8.7 },
    ],
    gate: { x: 516, y: 0 },
    barns: [
      { x: -4, y: 0, w: 12, h: 4.5, roofH: 2.6 },
      { x: 50, y: -4.0, w: 32, h: 4.5, roofH: 4.4 },
      { x: 520, y: 0, w: 14, h: 5.0, roofH: 2.8 },
    ],
    trees: [
      { x: 24, y: -0.6, r: 2.8 },
      { x: 98, y: -2.0, r: 3.0 },
      { x: 204, y: -6.8, r: 2.9 },
      { x: 332, y: -0.6, r: 2.7 },
      { x: 480, y: -3.2, r: 3.1 },
    ],
    fences: [
      { x1: 6, x2: 24 },
      { x1: 274, x2: 290 },
      { x1: 500, x2: 514 },
    ],
    creeks: [{ x1: 356, x2: 384, y: 3.2 }],
    skyTint: 'morning',
  };
}

function buildTrack10(): TrackDef {
  const g: Vec2[] = [];
  addFlat(g, -12, 0, 16);
  addCosineSlope(g, 16, 0, 38, -2.5, 8);
  addCosineSlope(g, 38, -2.5, 54, -1.5, 6);
  addCosineSlope(g, 54, -1.5, 68, -4.0, 6);
  addCosineSlope(g, 68, -4.0, 85, -3.0, 6);
  addCosineSlope(g, 85, -3.0, 102, -4.0, 6);
  addCosineSlope(g, 102, -4.0, 124, -0.5, 8);
  addCosineSlope(g, 124, -0.5, 144, -2.0, 8);
  addCosineSlope(g, 144, -2.0, 156, 4.2, 6);
  addFlat(g, 156, 4.2, 184);
  addCosineSlope(g, 184, 4.2, 196, 0, 6);
  addFlat(g, 196, 0, 206);
  addCosineSlope(g, 206, 0, 226, -5.5, 8);
  addFlat(g, 226, -5.5, 234);
  addCosineSlope(g, 234, -5.5, 252, -10.8, 8);
  addFlat(g, 252, -10.8, 258);
  addCosineSlope(g, 258, -10.8, 270, -15.5, 8);
  addFlat(g, 270, -15.5, 284);
  addCosineSlope(g, 284, -15.5, 332, 2.0, 16);
  addFlat(g, 332, 2.0, 382);
  addCosineSlope(g, 382, 2.0, 416, -7.6, 12);
  addFlat(g, 416, -7.6, 438);
  addCosineSlope(g, 438, -7.6, 448, 1.6, 8);
  addFlat(g, 448, 1.6, 478);
  addCosineSlope(g, 478, 1.6, 504, -1.0, 10);
  addCosineSlope(g, 504, -1.0, 522, -2.5, 8);
  addCosineSlope(g, 522, -2.5, 540, 0, 8);
  addFlat(g, 540, 0, 576);

  return {
    id: 'harvest-crown',
    name: 'Harvest Crown',
    difficulty: 'Mean',
    startX: 6,
    ground: g,
    props: [
      {
        kind: 'ramp',
        oneWay: true,
        thickness: 0.36,
        points: [
          { x: 44, y: -1.9 },
          { x: 60, y: -5.2 },
        ],
      },
      {
        kind: 'roof',
        thickness: 0.42,
        points: [
          { x: 68, y: -4.0 },
          { x: 85, y: -9.6 },
          { x: 102, y: -4.0 },
        ],
      },
      {
        kind: 'ramp',
        oneWay: true,
        thickness: 0.36,
        points: [
          { x: 134, y: -1.4 },
          { x: 150, y: -6.0 },
        ],
      },
      {
        kind: 'bridge',
        oneWay: true,
        thickness: 0.38,
        points: [
          { x: 164, y: 1.0 },
          { x: 196, y: 0 },
        ],
      },
      {
        kind: 'loop',
        thickness: 0.44,
        points: buildLoopRing(354, -2.0, 4.0, 32),
      },
      {
        kind: 'bridge',
        oneWay: true,
        thickness: 0.38,
        points: [
          { x: 438, y: -7.6 },
          { x: 480, y: -3.8 },
        ],
      },
    ],
    bells: [
      { x: 85, y: -10.3 },
      { x: 158, y: -5.8 },
      { x: 277, y: -16.2 },
      { x: 354, y: -5.2 },
      { x: 459, y: 0.9 },
    ],
    gate: { x: 556, y: 0 },
    barns: [
      { x: -4, y: 0, w: 12, h: 4.5, roofH: 2.6 },
      { x: 68, y: -4.0, w: 34, h: 4.6, roofH: 5.6 },
      { x: 560, y: 0, w: 15, h: 5.4, roofH: 3.2 },
    ],
    trees: [
      { x: 24, y: -0.9, r: 2.7 },
      { x: 114, y: -1.8, r: 3.0 },
      { x: 240, y: -7.2, r: 2.8 },
      { x: 398, y: -2.2, r: 3.1 },
      { x: 516, y: -1.8, r: 2.9 },
    ],
    fences: [
      { x1: 6, x2: 20 },
      { x1: 332, x2: 346 },
      { x1: 540, x2: 554 },
    ],
    creeks: [{ x1: 144, x2: 186, y: 3.2 }],
    skyTint: 'dusk',
  };
}

export const TRACKS: readonly TrackDef[] = [
  buildTrack1(),
  buildTrack2(),
  buildTrack3(),
  buildTrack4(),
  buildTrack5(),
  buildTrack6(),
  buildTrack7(),
  buildTrack8(),
  buildTrack9(),
  buildTrack10(),
];
