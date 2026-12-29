import { expect, it } from 'vitest';
import {
  chargePlunger, createPinball, MAX_SPEED, releasePlunger, setFlipper, step,
  TABLE_H, TABLE_W, TICK, type Ball, type GameEvent, type PinballState,
} from './physics';

const games = Number(process.env.PINBALL_SOAK ?? 12);
const rates = [30, 60, 120, 144, 240];

function overlaps(b: Ball, x: number, y: number, ex: number, ey: number, pad = 0) {
  const r = b.r + pad;
  if (b.y < Math.min(y, ey) - r || b.y > Math.max(y, ey) + r ||
      b.x < Math.min(x, ex) - r || b.x > Math.max(x, ex) + r) return false;
  const dx = ex - x, dy = ey - y;
  const t = Math.max(0, Math.min(1, ((b.x - x) * dx + (b.y - y) * dy) / (dx * dx + dy * dy || 1)));
  return (b.x - x - dx * t) ** 2 + (b.y - y - dy * t) ** 2 < r * r - 1e-6;
}

function violation(s: PinballState, reference: PinballState, before: number, events: GameEvent[]) {
  const b = s.ball, r = reference.ball;
  if (b.x !== r.x || b.y !== r.y || b.vx !== r.vx || b.vy !== r.vy ||
      s.score !== reference.score || s.phase !== reference.phase || s.time !== reference.time) return 'path';
  const speed = Math.hypot(b.vx, b.vy);
  if (!Number.isFinite(b.x + b.y + speed + s.time + s.score + s.power + s.warp.holdUntil +
      s.flippers[0].angle + s.flippers[1].angle) || speed > MAX_SPEED + 1e-7) return 'speed or nonfinite';
  if (speed > before + 1000 * TICK + 1e-7 &&
      !events.some(e => ['flipper', 'bumper', 'sling', 'warpout'].includes(e.type))) return 'energy';
  if (b.x < b.r || b.x > TABLE_W - b.r || b.y < b.r || b.y > TABLE_H - b.r ||
      (b.y < 210 && Math.hypot(b.x - 210, b.y - 210) > 189.001)) return 'escape';
  if (Math.hypot(b.x - s.previous.x, b.y - s.previous.y) > 10) return 'contact jump';
  if (s.search.local > 2.01 || s.search.free > 20.01 || s.warp.holdUntil > s.time + 0.701) return 'search';
  for (const w of s.walls) if (overlaps(b, w.x1, w.y1, w.x2, w.y2)) return 'wall';
  for (const t of s.dropTargets) if (t.up && overlaps(b, t.x, t.y1, t.x, t.y2)) return 'bank';
  for (const p of s.bumpers) if (overlaps(b, p.x, p.y, p.x, p.y, p.r)) return 'bumper';
  if (b.y > 600) for (const f of s.flippers) {
    if (overlaps(b, f.px, f.py, f.px + f.len * Math.cos(f.angle),
      f.py + f.len * Math.sin(f.angle), f.rad)) return 'flipper';
  }
}

it('plays complete games with frame jitter against a single-tick replay', () => {
  let longest = 0, assists = 0, failures = 0, ticks = 0, shots = 0;
  let first = '';
  for (let game = 1; game <= games; game++) {
    let seed = game;
    const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    const s = createPinball(), ref = createPinball();
    const events: GameEvent[] = [], replay: GameEvent[] = [];
    let release = 0, flip = 0, lift = 0, warpTicks = 0, error = '';
    let anchorX = 0, anchorY = 0, stationary = 0, gameEnd = 0;
    function checkTick() {
      if (gameEnd) return;
      ticks++;
      if (s.phase === 'over') gameEnd = s.time;
      if (s.phase !== 'play' || Math.hypot(s.ball.x - anchorX, s.ball.y - anchorY) > 36) {
        stationary = 0; anchorX = s.ball.x; anchorY = s.ball.y;
      } else if (++stationary > 900) error ||= 'stalled';
      const speed = Math.hypot(ref.ball.vx, ref.ball.vy);
      step(ref, TICK, replay);
      error ||= violation(s, ref, speed, events) ?? '';
      if (s.warp.holdUntil) warpTicks++;
      else warpTicks = 0;
      if (warpTicks > 212) error ||= 'warp';
      for (const e of events) {
        if (e.type === 'relaunch') assists++;
        if (e.type === 'flipper') shots++;
      }
      events.length = replay.length = 0;
      if (s.phase === 'ready') {
        chargePlunger(s); chargePlunger(ref);
        release = s.time + random() * 1.4;
      } else if (s.phase === 'charging' && s.time >= release) {
        releasePlunger(s, events); releasePlunger(ref, replay);
      }
      if (!flip && !lift && s.phase === 'play' && s.ball.y > 570 && s.ball.vy > 0 && s.ball.x < 370) {
        flip = s.time + Math.max(0, (640 - s.ball.y) / s.ball.vy + (random() - 0.5) * 0.13);
      }
      if (flip && s.time >= flip) {
        const side = s.ball.x < 210 ? 'L' : 'R';
        setFlipper(s, side, true); setFlipper(ref, side, true);
        flip = 0; lift = s.time + 0.06 + random() * 0.13;
      }
      if (lift && s.time >= lift) {
        for (const state of [s, ref]) {
          setFlipper(state, 'L', false); setFlipper(state, 'R', false);
        }
        lift = 0;
      }
    }
    while (!error && s.phase !== 'over' && s.time < 180) {
      const dt = random() < 0.07 ? 0.05 + random() * 0.15 : 1 / rates[Math.floor(random() * rates.length)];
      step(s, dt, events, checkTick);
    }
    if (error || s.phase !== 'over' || s.balls !== 0) {
      failures++;
      first ||= 'game ' + game + ' at ' + s.time + ' ' + (error || 'timeout') + ' ' + JSON.stringify(s.ball);
    }
    longest = Math.max(longest, gameEnd || s.time);
  }
  console.log({ games, ticks, longest, shots, assists, failures });
  expect(failures, first).toBe(0);
  expect(shots).toBeGreaterThan(0);
}, Math.max(5000, games * 100));
