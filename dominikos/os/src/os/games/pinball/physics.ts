// Space Pinball — original table physics for DominikOS (plan §8.4 in-app game).
// Everything here is authored for this project: table geometry, constants, scoring and the
// portfolio-flavoured mission ranks. Fixed-substep integration, circle-vs-segment collision,
// capsule flippers with angular impulse. No engine, no assets, nothing sampled or copied.
//
// Table tour (all coordinates original):
//   · top dome the ball rides out of the launch lane
//   · ORBIT: an inner rail concentric with the dome forms a loop channel on the upper-left,
//     with a spinner sensor inside it
//   · three reactor-pod bumpers, two slingshots, three mission beacons (career ladder)
//   · D-E-V drop-target bank on the right — clearing it bumps the score multiplier
//   · WARP gate: swallows the ball, holds it a beat, hurls it back out (cooldown-gated)
//   · ball-search safety net: a stalled ball is re-seated or nudged out — soft-locks impossible

export const TABLE_W = 420;
export const TABLE_H = 700;
const GRAVITY = 1000;
export const MAX_SPEED = 1150;
const BALL_R = 9;
// In one tick the ball travels ≤3.84px and a flipper tip ≤5.88px.
// Even closing head-on they cannot cross the centre of a 16.5px contact.
export const TICK = 1 / 300;

export interface Ball { x: number; y: number; vx: number; vy: number; r: number }

export interface Wall {
  x1: number; y1: number; x2: number; y2: number;
  e: number;            // restitution
  kick?: number;        // extra impulse along the normal (slingshots)
  score?: number;
  sling?: boolean;      // renders + flashes as a slingshot face
  flash?: number;
  hue?: 'cyan' | 'magenta' | 'amber'; // render tint for the neon pass
}

export interface BumperC { x: number; y: number; r: number; score: number; flash: number }
export interface MissionLight { x: number; y: number; r: number; lit: boolean; flash: number }

export interface DropTarget {
  x: number; y1: number; y2: number;
  up: boolean; flash: number; label: string;
}

export interface WarpGate {
  x: number; y: number; r: number;
  holdUntil: number;     // while time < holdUntil the ball is captured here
  cooldownUntil: number; // no re-capture before this
}

export interface Spinner { x: number; y: number; r: number; spin: number; cooldownUntil: number }

export interface Flipper {
  px: number; py: number; len: number; rad: number;
  rest: number; active: number;  // absolute angles (radians, y-down canvas space)
  angle: number; omega: number; pressed: boolean; struck: boolean;
}

export type Phase = 'ready' | 'charging' | 'play' | 'over';

export interface GameEvent {
  type:
    | 'bumper' | 'sling' | 'flipper' | 'target' | 'mission' | 'launch' | 'drain' | 'newball'
    | 'gameover' | 'rankmax' | 'relaunch' | 'drop' | 'bank' | 'warp' | 'warpout' | 'spinner';
  value: number; // score awarded (already multiplied)
  x?: number;    // where it happened — the render layer spawns sparks/popups here
  y?: number;
}

/** Mission ranks — Dominik's actual career ladder, not anyone else's ranks. */
export const RANKS = [
  'Intern', 'Front-end Dev', 'React Dev', 'Automation Specialist',
  'Marketing Automation Dev', 'Automation Lead', 'DominikOS Legend',
];

export const MAX_MULT = 5;

export interface PinballState {
  phase: Phase;
  ball: Ball;
  balls: number;          // balls remaining incl. current
  score: number;
  rank: number;           // index into RANKS
  multiplier: number;     // ×1..×5, raised by clearing the drop-target bank; reset on drain
  power: number;          // plunger charge 0..1
  walls: Wall[];
  bumpers: BumperC[];
  lights: MissionLight[];
  dropTargets: DropTarget[];
  bankRestoreAt: number;  // when the collapsed bank pops back up
  warp: WarpGate;
  spinner: Spinner;
  flippers: [Flipper, Flipper];
  time: number;
  remainder: number;
  previous: { x: number; y: number; left: number; right: number };
  search: { x: number; y: number; local: number; free: number };
  wallCells: Wall[][];
  slings: Wall[];
  warpSeed: number;
}

const PLUNGER_X = 392;
const PLUNGER_Y = 612;

// Dome geometry — centre moved DOWN so the crown (y = 12) stays on-canvas.
export const DOME = { cx: 210, cy: 210, r: 198, innerR: 148 };

// Flipper geometry (shared by the guides so they meet the pivots exactly).
// Pivots sit inboard; both flippers slope down toward a central drain gap between their tips.
const FLIP_PY = 648;
const FLIP_LX = 126;            // left pivot x
const FLIP_RX = 294;            // right pivot x
const FLIP_LEN = 63;
const FLIP_REST = 0.4636;       // ≈ atan2(28,56): tip 56 right, 28 below the pivot
// tips land at x≈182 and x≈238 → a ~56px central drain gap (≈13% of table width — playtest
// found the old 68px gap punishingly wide; classic tables run 10–12%).

function arc(cx: number, cy: number, r: number, a0: number, a1: number, n: number, e: number, hue?: Wall['hue']): Wall[] {
  const out: Wall[] = [];
  for (let i = 0; i < n; i++) {
    const t0 = a0 + ((a1 - a0) * i) / n;
    const t1 = a0 + ((a1 - a0) * (i + 1)) / n;
    out.push({
      x1: cx + r * Math.cos(t0), y1: cy + r * Math.sin(t0),
      x2: cx + r * Math.cos(t1), y2: cy + r * Math.sin(t1),
      e, hue,
    });
  }
  return out;
}

function buildWalls(): Wall[] {
  const w: Wall[] = [
    // outer left / right rails (stop where the guides take over)
    { x1: 12, y1: DOME.cy, x2: 12, y2: 540, e: 0.4, hue: 'cyan' },
    { x1: 408, y1: DOME.cy, x2: 408, y2: 632, e: 0.4, hue: 'cyan' },
    // launch-lane inner wall (full height to floor) + lane floor (plunger rests on it)
    { x1: 376, y1: 250, x2: 376, y2: 632, e: 0.4, hue: 'cyan' },
    { x1: 376, y1: 632, x2: 408, y2: 632, e: 0.2, hue: 'cyan' },
    // lane DEFLECTOR: a roof over the lane top, HIGH end on the inner side so its underside
    // faces down-LEFT — a rising ball reflects up-left over the inner wall (top y=250) and
    // onto the dome. Every launch power enters the playfield instead of yo-yoing in the lane
    // (the 2026-07-05 playtest bug). Balls dropping onto its top side roll into the lane
    // corner and the ball-search net re-serves them from the plunger.
    { x1: 376, y1: 198, x2: 406, y2: 252, e: 0.45, hue: 'cyan' },
    // inlane guides — CONTINUOUS onto each flipper base (endpoint = the flipper pivot), so a
    // ball rolls straight from the guide onto the flipper and down to the tip. No pivot pocket.
    { x1: 12, y1: 540, x2: FLIP_LX, y2: FLIP_PY, e: 0.3, hue: 'cyan' },
    { x1: 376, y1: 555, x2: FLIP_RX, y2: FLIP_PY, e: 0.3, hue: 'cyan' },
    // slingshots — lone bouncy angled faces above each flipper (two-sided segments, so NO
    // enclosing back-walls and therefore no pocket to wedge in).
    { x1: 112, y1: 552, x2: 140, y2: 610, e: 1.0, kick: 255, score: 150, sling: true, flash: 0, hue: 'magenta' },
    { x1: 308, y1: 552, x2: 280, y2: 610, e: 1.0, kick: 255, score: 150, sling: true, flash: 0, hue: 'magenta' },
  ];
  // top dome: half-circle joining both outer rails (ball rides it out of the launch lane)
  w.push(...arc(DOME.cx, DOME.cy, DOME.r, Math.PI, 2 * Math.PI, 26, 0.45, 'cyan'));
  // ORBIT inner rail: concentric arc over the upper-left — the loop channel lives between it
  // and the dome. Both ends are open; the channel walls slope, so a slow ball always exits.
  w.push(...arc(DOME.cx, DOME.cy, DOME.innerR, Math.PI, Math.PI * 1.55, 12, 0.5, 'magenta'));
  return w;
}

const CELL = 48;
const COLS = Math.ceil(TABLE_W / CELL);
function indexWalls(walls: Wall[]) {
  const cells = Array.from({ length: COLS * Math.ceil(TABLE_H / CELL) }, (): Wall[] => []);
  for (const w of walls) {
    const x0 = Math.floor((Math.min(w.x1, w.x2) - BALL_R) / CELL);
    const y0 = Math.floor((Math.min(w.y1, w.y2) - BALL_R) / CELL);
    const x1 = Math.floor((Math.max(w.x1, w.x2) + BALL_R) / CELL);
    const y1 = Math.floor((Math.max(w.y1, w.y2) + BALL_R) / CELL);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) cells[y * COLS + x].push(w);
    }
  }
  return cells;
}

export function createPinball(): PinballState {
  const walls = buildWalls();
  return {
    phase: 'ready',
    ball: { x: PLUNGER_X, y: PLUNGER_Y, vx: 0, vy: 0, r: BALL_R },
    balls: 3,
    score: 0,
    rank: 0,
    multiplier: 1,
    power: 0,
    walls, wallCells: indexWalls(walls), slings: walls.filter(w => w.sling),
    bumpers: [
      { x: 130, y: 300, r: 22, score: 150, flash: 0 },
      { x: 258, y: 300, r: 22, score: 150, flash: 0 },
      { x: 194, y: 382, r: 22, score: 150, flash: 0 },
    ],
    lights: [
      { x: 58, y: 340, r: 13, lit: false, flash: 0 },
      { x: 82, y: 268, r: 13, lit: false, flash: 0 },
      { x: 124, y: 212, r: 13, lit: false, flash: 0 },
    ],
    dropTargets: [
      { x: 344, y1: 292, y2: 314, up: true, flash: 0, label: 'D' },
      { x: 344, y1: 324, y2: 346, up: true, flash: 0, label: 'E' },
      { x: 344, y1: 356, y2: 378, up: true, flash: 0, label: 'V' },
    ],
    bankRestoreAt: 0,
    warp: { x: 312, y: 160, r: 15, holdUntil: 0, cooldownUntil: 0 },
    spinner: { x: 70, y: 108, r: 16, spin: 0, cooldownUntil: 0 },
    flippers: [
      { px: FLIP_LX, py: FLIP_PY, len: FLIP_LEN, rad: 7.5, rest: FLIP_REST, active: -0.33, angle: FLIP_REST, omega: 0, pressed: false, struck: false },
      { px: FLIP_RX, py: FLIP_PY, len: FLIP_LEN, rad: 7.5, rest: Math.PI - FLIP_REST, active: Math.PI + 0.33, angle: Math.PI - FLIP_REST, omega: 0, pressed: false, struck: false },
    ],
    time: 0,
    remainder: 0, warpSeed: 1,
    previous: { x: PLUNGER_X, y: PLUNGER_Y, left: FLIP_REST, right: Math.PI - FLIP_REST },
    search: { x: PLUNGER_X, y: PLUNGER_Y, local: 0, free: 0 },
  };
}

export function newGame(s: PinballState): void {
  Object.assign(s, createPinball());
}

export function setFlipper(s: PinballState, side: 'L' | 'R', down: boolean): void {
  const f = s.flippers[side === 'L' ? 0 : 1];
  if (f.pressed !== down) f.struck = false;
  f.pressed = down;
}

export function chargePlunger(s: PinballState): void {
  if (s.phase === 'ready') { s.phase = 'charging'; s.power = 0; }
}

export function cancelPlunger(s: PinballState) {
  if (s.phase !== 'charging') return;
  s.phase = 'ready';
  s.power = 0;
  s.ball.y = s.previous.y = PLUNGER_Y;
}

export function releasePlunger(s: PinballState, events: GameEvent[]): void {
  if (s.phase !== 'charging') return;
  // Playtest-derived floor: even a zero-power tap must reach the lane deflector (y≈240,
  // 372px above the plunger) with ~350px/s to spare at GRAVITY=1000 → √(350² + 2·1000·372)
  // ≈ 930. Anything weaker used to bounce in the lane forever (the 2026-07-05 playtest bug).
  s.ball.vy = -(940 + 210 * s.power);
  s.ball.vx = 0;
  s.phase = 'play';
  s.power = 0;
  events.push({ type: 'launch', value: 0 });
}

function collideWall(b: Ball, w: Wall): number | null {
  const dx = w.x2 - w.x1, dy = w.y2 - w.y1;
  const len2 = dx * dx + dy * dy || 1;
  let t = ((b.x - w.x1) * dx + (b.y - w.y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const cx = w.x1 + t * dx, cy = w.y1 + t * dy;
  let nx = b.x - cx, ny = b.y - cy;
  const rr = b.r;
  const d2 = nx * nx + ny * ny;
  if (d2 >= rr * rr - 1e-8) return null;
  const d = Math.sqrt(d2);
  if (d) { nx /= d; ny /= d; }
  else {
    const sign = b.vx * dy > b.vy * dx ? -1 : 1;
    nx = sign * dy / Math.sqrt(len2); ny = -sign * dx / Math.sqrt(len2);
  }
  b.x += nx * (rr - d);
  b.y += ny * (rr - d);
  const vn = b.vx * nx + b.vy * ny;
  if (vn < 0) {
    b.vx -= (1 + w.e) * vn * nx;
    b.vy -= (1 + w.e) * vn * ny;
    // slight tangential damping = rolling friction
    b.vx *= 0.995; b.vy *= 0.995;
    if (w.kick && -vn > 60) { b.vx += nx * w.kick; b.vy += ny * w.kick; }
    return vn;
  }
  return 0;
}

function armDistance(b: Ball, f: Flipper) {
  const dx = b.x - f.px, dy = b.y - f.py;
  const c = Math.cos(f.angle), sn = Math.sin(f.angle);
  const along = Math.max(0, Math.min(f.len, dx * c + dy * sn));
  return Math.hypot(dx - along * c, dy - along * sn);
}

function collideFlipper(b: Ball, f: Flipper, s: PinballState, events: GameEvent[]): boolean {
  const dx = b.x - f.px, dy = b.y - f.py;
  if (Math.abs(dx) > 80 || Math.abs(dy) > 46) return false;
  const c = Math.cos(f.angle), sn = Math.sin(f.angle);
  const along = Math.max(0, Math.min(f.len, dx * c + dy * sn));
  let nx = dx - along * c, ny = dy - along * sn;
  const radius = b.r + f.rad;
  const d2 = nx * nx + ny * ny;
  if (d2 >= radius * radius - 1e-8) return false;
  const d = Math.sqrt(d2);
  if (d) { nx /= d; ny /= d; }
  else { nx = sn * Math.sign(c); ny = -Math.abs(c); }
  b.x += nx * (radius - d); b.y += ny * (radius - d);
  const vn = b.vx * nx + b.vy * ny;
  const surface = f.omega * along * (ny * c - nx * sn);
  if (vn >= surface) return true;

  // Transfer one impulse per stroke. Aim along the follow-through normal
  // so a rolling ball keeps the original shot direction and lever ratio.
  if (surface > 0 && !f.struck && f.pressed) {
    const travel = 28 / 60;
    const early = Math.abs(f.angle - f.rest) <= travel + 1e-8;
    const aim = early ? f.rest + Math.sign(f.omega) * travel : f.active;
    const ax = Math.sin(aim) * Math.sign(c), ay = -Math.abs(Math.cos(aim));
    const lever = Math.max(0, Math.min(f.len, dx * Math.cos(aim) + dy * Math.sin(aim)));
    const rate = early ? 28 : (Math.abs(f.active - f.rest) - travel) * 60;
    const rebound = -1.35 * Math.min(0, b.vx * ax + b.vy * ay);
    b.vx = (b.vx + ax * rebound) * 0.995 + ax * rate * lever * 0.9;
    b.vy = (b.vy + ay * rebound) * 0.995 + ay * rate * lever * 0.9;
    f.struck = true;
    s.search.free = 0;
    events.push({ type: 'flipper', value: 0 });
  } else if (vn < 0) {
    b.vx = (b.vx - 1.35 * vn * nx) * 0.995;
    b.vy = (b.vy - 1.35 * vn * ny) * 0.995;
  }
  return true;
}

function limitSpeed(b: Ball) {
  const v2 = b.vx * b.vx + b.vy * b.vy;
  if (v2 > MAX_SPEED * MAX_SPEED) {
    const scale = (MAX_SPEED - 1e-9) / Math.sqrt(v2);
    b.vx *= scale; b.vy *= scale;
  }
}

function seat(s: PinballState) {
  s.phase = 'ready';
  s.power = s.warp.holdUntil = s.search.local = s.search.free = 0;
  Object.assign(s.ball, { x: PLUNGER_X, y: PLUNGER_Y, vx: 0, vy: 0, r: BALL_R });
  s.previous.x = PLUNGER_X; s.previous.y = PLUNGER_Y;
}

function tick(s: PinballState, events: GameEvent[]) {
  const dt = TICK;
  const b = s.ball, prev = s.previous;
  prev.x = b.x; prev.y = b.y;
  prev.left = s.flippers[0].angle; prev.right = s.flippers[1].angle;
  s.time += dt;

  // decay flashes / spinner
  for (const b of s.bumpers) b.flash = Math.max(0, b.flash - dt * 4);
  for (const l of s.lights) l.flash = Math.max(0, l.flash - dt * 3);
  for (const w of s.slings) if (w.flash) w.flash = Math.max(0, w.flash - dt * 4);
  for (const t of s.dropTargets) t.flash = Math.max(0, t.flash - dt * 4);
  s.spinner.spin = Math.max(0, s.spinner.spin - dt * 1.6);

  // collapsed drop-target bank pops back up
  if (s.bankRestoreAt && s.time > s.bankRestoreAt &&
      !s.dropTargets.some(t => Math.abs(b.x - t.x) <= b.r && b.y >= t.y1 - b.r && b.y <= t.y2 + b.r)) {
    s.bankRestoreAt = 0;
    s.dropTargets.forEach((t) => { t.up = true; t.flash = 0.6; });
  }

  // flippers track their target angle; ω drives the impulse they impart
  for (const f of s.flippers) {
    const target = f.pressed ? f.active : f.rest;
    const maxStep = 28 * dt; // a touch snappier so shots still reach the upper table at g=1000
    const da = Math.max(-maxStep, Math.min(maxStep, target - f.angle));
    f.omega = da / dt;
    // The rotating rubber at the pivot rolls a cradled ball off the
    // guide on release. The tangential speed is bounded by the hub speed.
    if (!f.pressed && f.angle === f.active && b.y < f.py &&
        Math.abs(b.x - f.px) < b.r && armDistance(b, f) < b.r + f.rad + 0.5 &&
        b.vx ** 2 + b.vy ** 2 < 40 ** 2) {
      b.vx = 0.35 * f.omega * f.rad;
      events.push({ type: 'flipper', value: 0 });
    }
    f.angle += da;
  }

  if (s.phase === 'charging') s.power = Math.min(1, s.power + dt * 0.85);
  if (s.phase === 'ready' || s.phase === 'charging') {
    s.ball.x = PLUNGER_X;
    s.ball.y = PLUNGER_Y + s.power * 11; // spring compresses
    s.ball.vx = 0; s.ball.vy = 0;
    return;
  }
  if (s.phase !== 'play') return;

  const wg = s.warp;
  if (wg.holdUntil > 0) {
    b.x = prev.x = wg.x; b.y = prev.y = wg.y; b.vx = b.vy = 0;
    if (s.time < wg.holdUntil && wg.holdUntil - s.time <= 0.7) return;
    wg.holdUntil = 0;
    wg.cooldownUntil = Math.max(wg.cooldownUntil, s.time + 0.1);
    s.warpSeed = (Math.imul(s.warpSeed, 1664525) + 1013904223) >>> 0;
    const a = Math.PI * 0.72 + (s.warpSeed / 4294967296) * 0.12;
    b.vx = Math.cos(a) * 620; b.vy = Math.sin(a) * 620;
    events.push({ type: 'warpout', value: 0, x: wg.x, y: wg.y });
    return;
  }

  b.vy += GRAVITY * dt;
  limitSpeed(b);
  b.x += b.vx * dt;
  b.y += b.vy * dt;

  // Recheck adjacent faces after each projection, including across grid seams.
  for (let pass = 0; pass < 24; pass++) {
    let corrected = false;
    const cell = Math.floor(b.y / CELL) * COLS + Math.floor(b.x / CELL);
    for (const w of s.wallCells[cell] ?? s.walls) {
      const vn = collideWall(b, w);
      if (vn !== null) corrected = true;
      if (vn !== null && w.sling && -vn > 60) {
        w.flash = 1;
        const pts = (w.score ?? 0) * s.multiplier;
        s.score += pts;
        events.push({ type: 'sling', value: pts, x: (w.x1 + w.x2) / 2, y: (w.y1 + w.y2) / 2 });
      }
    }

    // drop targets act as walls only while up
    for (const t of s.dropTargets) {
      if (!t.up || Math.abs(b.x - t.x) >= b.r) continue;
      const seg: Wall = { x1: t.x, y1: t.y1, x2: t.x, y2: t.y2, e: 0.5 };
      const impact = collideWall(b, seg);
      if (impact !== null) corrected = true;
      if (impact !== null && impact < 0) {
        t.up = false;
        t.flash = 1;
        const pts = 300 * s.multiplier;
        s.score += pts;
        events.push({ type: 'drop', value: pts, x: t.x, y: (t.y1 + t.y2) / 2 });
        if (s.dropTargets.every((d) => !d.up)) {
          const bonus = 2000 * s.multiplier;
          s.score += bonus;
          s.multiplier = Math.min(MAX_MULT, s.multiplier + 1);
          s.bankRestoreAt = s.time + 1.2;
          events.push({ type: 'bank', value: bonus, x: t.x, y: 335 });
        }
      }
    }

    if (b.y > 600) {
      for (const f of s.flippers) if (collideFlipper(b, f, s, events)) corrected = true;
    }
    if (!corrected) break;
    if (pass === 23) {
      // A pinch has no feasible solution this tick. Keep the last safe pose.
      b.x = prev.x; b.y = prev.y;
      s.flippers[0].angle = prev.left; s.flippers[1].angle = prev.right;
    }
  }

  for (const bp of s.bumpers) {
    let nx = b.x - bp.x, ny = b.y - bp.y;
    const d2 = nx * nx + ny * ny;
    if (d2 < (b.r + bp.r) ** 2 - 1e-8) {
      const d = Math.sqrt(d2);
      if (d) { nx /= d; ny /= d; }
      else { nx = 0; ny = -1; }
      b.x = bp.x + nx * (b.r + bp.r);
      b.y = bp.y + ny * (b.r + bp.r);
      const vn = b.vx * nx + b.vy * ny;
      if (vn >= 0) continue;
      b.vx -= 2 * vn * nx; b.vy -= 2 * vn * ny;
      b.vx += nx * 220; b.vy += ny * 220;
      bp.flash = 1;
      const pts = bp.score * s.multiplier;
      s.score += pts;
      events.push({ type: 'bumper', value: pts, x: bp.x, y: bp.y });
    }
  }

  // mission lights are sensors, not geometry
  for (const l of s.lights) {
    if (!l.lit && Math.hypot(b.x - l.x, b.y - l.y) < b.r + l.r) {
      l.lit = true; l.flash = 1;
      const pts = 500 * s.multiplier; // beacons honor the bank multiplier like everything else
      s.score += pts;
      events.push({ type: 'target', value: pts, x: l.x, y: l.y });
      if (s.lights.every((x) => x.lit)) {
        s.score += 5000;
        s.lights.forEach((x) => { x.lit = false; x.flash = 1; });
        if (s.rank < RANKS.length - 1) {
          s.rank += 1;
          events.push({ type: 'mission', value: 5000, x: 90, y: 270 });
        } else {
          events.push({ type: 'rankmax', value: 5000, x: 90, y: 270 });
        }
      }
    }
  }
  limitSpeed(b);

  // spinner sensor inside the orbit channel
  const sp2 = s.spinner;
  if (s.time > sp2.cooldownUntil && Math.hypot(b.x - sp2.x, b.y - sp2.y) < b.r + sp2.r) {
    sp2.cooldownUntil = s.time + 0.35;
    sp2.spin = 1;
    const pts = 100 * s.multiplier;
    s.score += pts;
    events.push({ type: 'spinner', value: pts, x: sp2.x, y: sp2.y });
  }

  // warp gate capture (cooldown-gated so it can't chain-grab)
  if (s.time > wg.cooldownUntil && Math.hypot(b.x - wg.x, b.y - wg.y) < wg.r + b.r * 0.4) {
    wg.holdUntil = s.time + 0.7;
    wg.cooldownUntil = s.time + 4;
    const pts = 750 * s.multiplier;
    s.score += pts;
    events.push({ type: 'warp', value: pts, x: wg.x, y: wg.y });
  }

  if (b.y >= TABLE_H - b.r) {
    s.balls -= 1;
    s.multiplier = 1;
    events.push({ type: 'drain', value: 0 });
    if (s.balls > 0) {
      seat(s);
      events.push({ type: 'newball', value: 0 });
    } else {
      b.y = TABLE_H - b.r; b.vx = b.vy = 0;
      s.phase = 'over';
      events.push({ type: 'gameover', value: 0 });
    }
    return;
  }

  // Local rattles can be fast. A second deadline catches wide repeating
  // orbits, reset only by an actual shot or a ball supported by a raised bat.
  const q = s.search;
  if (b.y > 600 && b.vx ** 2 + b.vy ** 2 < 40 ** 2 &&
      s.flippers.some(f => f.pressed && f.angle === f.active &&
        b.y < f.py && armDistance(b, f) < b.r + f.rad + 0.5)) {
    q.local = q.free = 0;
    return;
  }
  if ((b.x - q.x) ** 2 + (b.y - q.y) ** 2 > 32 ** 2) {
    q.x = b.x; q.y = b.y; q.local = 0;
  }
  q.local += dt; q.free += dt;
  if (q.local >= 2 || q.free >= 20) {
    seat(s);
    events.push({ type: 'relaunch', value: 0 });
  }
}

export function step(s: PinballState, dt: number, events: GameEvent[], afterTick?: () => void): void {
  const b = s.ball;
  if (!Number.isFinite(s.time)) s.time = 0;
  if (!Number.isFinite(s.remainder) || Math.abs(s.remainder) >= TICK) s.remainder = 0;
  if (!Number.isFinite(s.bankRestoreAt)) s.bankRestoreAt = s.time || TICK;
  if (!Number.isFinite(s.spinner.cooldownUntil)) s.spinner.cooldownUntil = 0;
  if (!Number.isFinite(s.score)) s.score = 0;
  if (!Number.isFinite(s.balls)) s.balls = 3;
  if (!Number.isFinite(s.rank)) s.rank = 0;
  if (!Number.isFinite(s.multiplier)) s.multiplier = 1;
  if (!Number.isFinite(s.warpSeed)) s.warpSeed = 1;
  const q = s.search;
  if (!Number.isFinite(q.x + q.y + q.local + q.free)) q.x = q.y = q.local = q.free = 0;
  for (const p of s.bumpers) if (!Number.isFinite(p.flash)) p.flash = 0;
  for (const l of s.lights) if (!Number.isFinite(l.flash)) l.flash = 0;
  for (const t of s.dropTargets) if (!Number.isFinite(t.flash)) t.flash = 0;
  for (const w of s.slings) if (!Number.isFinite(w.flash)) w.flash = 0;
  if (!Number.isFinite(s.power)) s.power = 0;
  if (!Number.isFinite(s.warp.holdUntil)) s.warp.holdUntil = 0;
  if (!Number.isFinite(s.warp.cooldownUntil)) s.warp.cooldownUntil = 0;
  if (!Number.isFinite(s.spinner.spin)) s.spinner.spin = 0;
  for (const f of s.flippers) {
    if (!Number.isFinite(f.angle)) f.angle = f.rest;
    if (!Number.isFinite(f.omega)) f.omega = 0;
  }
  if (!Number.isFinite(b.x + b.y + b.vx + b.vy + b.r) || b.r !== BALL_R ||
      b.x < b.r || b.x > TABLE_W - b.r || b.y < b.r || b.y > TABLE_H) {
    seat(s);
    events.push({ type: 'relaunch', value: 0 });
  }
  const prev = s.previous;
  if (!Number.isFinite(prev.x + prev.y + prev.left + prev.right)) {
    prev.x = b.x; prev.y = b.y;
    prev.left = s.flippers[0].angle; prev.right = s.flippers[1].angle;
  }
  limitSpeed(b);
  if (!Number.isFinite(dt) || dt <= 0) return;
  s.remainder += Math.min(dt, 0.2);
  const ticks = Math.floor((s.remainder + 1e-12) / TICK);
  s.remainder = Math.max(0, s.remainder - ticks * TICK);
  for (let i = 0; i < ticks; i++) {
    tick(s, events);
    afterTick?.();
  }
}
