import { describe, expect, it } from 'vitest';
import {
  BELL_COUNT,
  DT_STEP,
  FRAME_R,
  GRAVITY,
  HEAD_R,
  MAX_DT,
  TRACKS,
  WHEELBASE_HALF,
  WHEEL_R,
  bikeSpeed,
  createRide,
  formatRideTime,
  groundYAt,
  restartRide,
  stepRide,
  turnBike,
  type BikeEvent,
  type BikeState,
  type RideInput,
  type TrackDef,
} from './engine';

const IDLE: RideInput = {
  gas: false,
  brake: false,
  leanLeft: false,
  leanRight: false,
};

const GAS_ONLY: RideInput = {
  gas: true,
  brake: false,
  leanLeft: false,
  leanRight: false,
};

function wrapAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

function stabilizeBotInput(state: BikeState): RideInput {
  const angle = wrapAngle(state.frame.angle);
  const bothAir = !state.wheelL.grounded && !state.wheelR.grounded;
  const targetAngle = bothAir ? 0.1 : 0;
  const err = angle + state.frame.omega * 0.14 - targetAngle;
  const speed = bikeSpeed(state);

  return {
    gas: speed < 14.5,
    brake: false,
    leanLeft: bothAir ? err > 0.08 : err > 0.35,
    leanRight: bothAir ? err < -0.08 : err < -0.35,
  };
}

function assertAllFinite(state: BikeState): void {
  expect(Number.isFinite(state.timeSec)).toBe(true);
  expect(Number.isFinite(state.riderShift)).toBe(true);
  expect(Number.isFinite(state.rpm)).toBe(true);

  const nums = [
    state.frame.x,
    state.frame.y,
    state.frame.vx,
    state.frame.vy,
    state.frame.angle,
    state.frame.omega,
    state.wheelL.x,
    state.wheelL.y,
    state.wheelL.vx,
    state.wheelL.vy,
    state.wheelL.spin,
    state.wheelL.omegaSpin,
    state.wheelR.x,
    state.wheelR.y,
    state.wheelR.vx,
    state.wheelR.vy,
    state.wheelR.spin,
    state.wheelR.omegaSpin,
    state.head.x,
    state.head.y,
    state.head.vx,
    state.head.vy,
  ];
  for (const n of nums) {
    expect(Number.isFinite(n)).toBe(true);
  }
}

function assertWheelsAboveGround(state: BikeState): void {
  const gL = groundYAt(state.track, state.wheelL.x);
  const gR = groundYAt(state.track, state.wheelR.x);
  expect(state.wheelL.y).toBeLessThanOrEqual(gL - WHEEL_R + 0.14);
  expect(state.wheelR.y).toBeLessThanOrEqual(gR - WHEEL_R + 0.14);
}

describe('Rusty Trail tracks', () => {
  it('exports 10 handcrafted countryside tracks with unique IDs and names', () => {
    expect(TRACKS).toHaveLength(10);
    const ids = new Set(TRACKS.map((t) => t.id));
    const names = new Set(TRACKS.map((t) => t.name));
    expect(ids.size).toBe(10);
    expect(names.size).toBe(10);
  });

  it('has strictly increasing ground X coordinates spanning beyond start and gate', () => {
    for (const track of TRACKS) {
      expect(track.ground.length).toBeGreaterThan(10);
      expect(track.ground[0].x).toBeLessThanOrEqual(-12);
      expect(track.ground[track.ground.length - 1].x).toBeGreaterThanOrEqual(
        track.gate.x + 12,
      );
      for (let i = 1; i < track.ground.length; i++) {
        expect(track.ground[i].x).toBeGreaterThan(track.ground[i - 1].x);
      }
      expect(track.gate.y).toBeCloseTo(groundYAt(track, track.gate.x), 5);
    }
  });

  it('has exactly 5 bells per track placed above ground level', () => {
    for (const track of TRACKS) {
      expect(track.bells).toHaveLength(BELL_COUNT);
      for (const bell of track.bells) {
        // one bell may hang behind the start: the rider has to turn round for it
        expect(bell.x).toBeGreaterThan(track.ground[0].x + 1.5);
        expect(bell.x).toBeLessThan(track.gate.x);
        expect(bell.y).toBeLessThan(groundYAt(track, bell.x));
      }
    }
  });

  it('includes scenic barns, trees, fences, and valid sky tint on every track', () => {
    const validSky = new Set(['morning', 'noon', 'dusk']);
    for (const track of TRACKS) {
      expect(validSky.has(track.skyTint)).toBe(true);
      expect(track.barns.length).toBeGreaterThan(0);
      expect(track.trees.length).toBeGreaterThan(0);
      expect(track.fences.length).toBeGreaterThan(0);
    }
  });

  it('uses original countryside names with no fruit or blossom references in track metadata', () => {
    const forbidden = /\b(apple|apples|flower|flowers)\b/i;
    for (const track of TRACKS) {
      expect(forbidden.test(track.id)).toBe(false);
      expect(forbidden.test(track.name)).toBe(false);
      expect(forbidden.test(track.difficulty)).toBe(false);
    }
  });
});

describe('Rusty Trail helpers and initialization', () => {
  it('interpolates groundYAt linearly and clamps outside endpoints', () => {
    const track: TrackDef = TRACKS[0];
    const first = track.ground[0];
    const last = track.ground[track.ground.length - 1];
    expect(groundYAt(track, first.x - 20)).toBe(first.y);
    expect(groundYAt(track, last.x + 20)).toBe(last.y);

    const a = track.ground[10];
    const b = track.ground[11];
    const midX = 0.5 * (a.x + b.x);
    expect(groundYAt(track, midX)).toBeCloseTo(0.5 * (a.y + b.y), 6);
  });

  it('initializes ride cleanly in ready state on flat start pad', () => {
    const state = createRide(0);
    expect(state.phase).toBe('ready');
    expect(state.facing).toBe(1);
    expect(state.timeSec).toBe(0);
    expect(state.bellsCollected).toBe(0);
    expect(state.gateOpen).toBe(false);
    expect(state.bells).toHaveLength(BELL_COUNT);
    expect(bikeSpeed(state)).toBe(0);
    expect(state.wheelL.x).toBeCloseTo(state.track.startX - WHEELBASE_HALF, 6);
    expect(state.wheelR.x).toBeCloseTo(state.track.startX + WHEELBASE_HALF, 6);
    assertWheelsAboveGround(state);
  });

  it('computes bikeSpeed from frame velocity magnitude', () => {
    const state = createRide(0);
    state.frame.vx = 6;
    state.frame.vy = 8;
    expect(bikeSpeed(state)).toBeCloseTo(10, 6);
  });

  it('formats ride elapsed seconds as MM:SS.cc', () => {
    expect(formatRideTime(0)).toBe('00:00.00');
    expect(formatRideTime(-3)).toBe('00:00.00');
    expect(formatRideTime(Number.NaN)).toBe('00:00.00');
    expect(formatRideTime(24.83)).toBe('00:24.83');
    expect(formatRideTime(65.05)).toBe('01:05.05');
  });

  it('stays in ready state when no control is pressed', () => {
    const state = createRide(0);
    const events: BikeEvent[] = [];
    for (let i = 0; i < 60; i++) {
      stepRide(state, 1 / 60, IDLE, events);
    }
    expect(state.phase).toBe('ready');
    expect(state.timeSec).toBe(0);
    expect(events).toHaveLength(0);
  });
});

describe('Track completion and steering bots', () => {
  it('finishes Track 1 cleanly holding ONLY gas: true from t = 0', () => {
    const state = createRide(0);
    const events: BikeEvent[] = [];
    const dt = 1 / 60;
    for (let i = 0; i < 60 * 55; i++) {
      stepRide(state, dt, GAS_ONLY, events);
      if (state.phase === 'finished' || state.phase === 'crashed') break;
    }

    expect(state.phase).toBe('finished');
    expect(state.bellsCollected).toBe(BELL_COUNT);
    expect(state.gateOpen).toBe(true);
    expect(state.timeSec).toBeGreaterThanOrEqual(15);
    expect(state.timeSec).toBeLessThanOrEqual(50);
  });

  it('emits start, 5 bells, gate_open, and finish events in order on Track 1', () => {
    const state = createRide(0);
    const events: BikeEvent[] = [];
    for (let i = 0; i < 60 * 55; i++) {
      stepRide(state, 1 / 60, GAS_ONLY, events);
      if (state.phase === 'finished') break;
    }

    const types = events.map((e) => e.type);
    expect(types[0]).toBe('start');
    expect(types.filter((t) => t === 'bell')).toHaveLength(BELL_COUNT);
    expect(types.filter((t) => t === 'gate_open')).toHaveLength(1);
    expect(types[types.length - 1]).toBe('finish');
    expect(types.indexOf('gate_open')).toBeLessThan(types.indexOf('finish'));
    expect(types.includes('crash')).toBe(false);
  });

  it('simple stabilization bot completes Track 1 cleanly', () => {
    const state = createRide(0);
    const events: BikeEvent[] = [];
    for (let i = 0; i < 60 * 60; i++) {
      stepRide(state, 1 / 60, stabilizeBotInput(state), events);
      if (state.phase !== 'ready' && state.phase !== 'riding') break;
    }
    expect(state.phase).toBe('finished');
    expect(state.bellsCollected).toBe(BELL_COUNT);
  });

  it('simple stabilization bot completes Track 2 cleanly', () => {
    const state = createRide(1);
    const events: BikeEvent[] = [];
    for (let i = 0; i < 60 * 70; i++) {
      stepRide(state, 1 / 60, stabilizeBotInput(state), events);
      if (state.phase !== 'ready' && state.phase !== 'riding') break;
    }
    expect(state.phase).toBe('finished');
    expect(state.bellsCollected).toBe(BELL_COUNT);
  });

  it('simple stabilization bot completes Track 3 cleanly', () => {
    const state = createRide(2);
    const events: BikeEvent[] = [];
    for (let i = 0; i < 60 * 75; i++) {
      stepRide(state, 1 / 60, stabilizeBotInput(state), events);
      if (state.phase !== 'ready' && state.phase !== 'riding') break;
    }
    expect(state.phase).toBe('finished');
    expect(state.bellsCollected).toBe(BELL_COUNT);
  });
});

describe('Unbreakable ground collision (zero tunneling)', () => {
  it('never passes either wheel through Track 1 ground at full gas', () => {
    const state = createRide(0);
    const events: BikeEvent[] = [];
    for (let i = 0; i < 60 * 40; i++) {
      stepRide(state, 1 / 60, GAS_ONLY, events);
      assertWheelsAboveGround(state);
      if (state.phase === 'finished' || state.phase === 'crashed') break;
    }
  });

  it('never passes either wheel through Track 2 bumps and ramp landings at full gas', () => {
    const state = createRide(1);
    const events: BikeEvent[] = [];
    for (let i = 0; i < 60 * 40; i++) {
      stepRide(state, 1 / 60, GAS_ONLY, events);
      assertWheelsAboveGround(state);
      if (state.phase === 'finished' || state.phase === 'crashed') break;
    }
  });

  it('never passes either wheel through Track 5 jumps and creek banks at full gas', () => {
    const state = createRide(4);
    const events: BikeEvent[] = [];
    for (let i = 0; i < 60 * 45; i++) {
      stepRide(state, 1 / 60, GAS_ONLY, events);
      assertWheelsAboveGround(state);
      if (state.phase === 'finished' || state.phase === 'crashed') break;
    }
  });

  it('survives a steep high-speed vertical drop without wheel tunneling', () => {
    const state = createRide(0);
    state.phase = 'riding';
    state.frame.y -= 8;
    state.wheelL.y -= 8;
    state.wheelR.y -= 8;
    state.head.y -= 8;
    state.frame.vy = 18;
    state.wheelL.vy = 18;
    state.wheelR.vy = 18;
    state.head.vy = 18;

    const events: BikeEvent[] = [];
    for (let i = 0; i < 180; i++) {
      stepRide(state, 1 / 60, IDLE, events);
      assertWheelsAboveGround(state);
    }
    expect(state.phase).toBe('riding');
  });
});

describe('Determinism across runs and frame rates', () => {
  it('produces identical state and events for identical input sequences', () => {
    function runSequence(): { state: BikeState; events: BikeEvent[] } {
      const state = createRide(1);
      const events: BikeEvent[] = [];
      for (let i = 0; i < 600; i++) {
        const inp: RideInput = {
          gas: i % 90 < 75,
          brake: i % 90 >= 80,
          leanLeft: i % 60 < 15,
          leanRight: i % 60 >= 30 && i % 60 < 45,
          turn: i === 240,
        };
        stepRide(state, 1 / 60, inp, events);
      }
      return { state, events };
    }

    const a = runSequence();
    const b = runSequence();
    expect(a.state.timeSec).toBe(b.state.timeSec);
    expect(a.state.frame).toEqual(b.state.frame);
    expect(a.state.wheelL).toEqual(b.state.wheelL);
    expect(a.state.wheelR).toEqual(b.state.wheelR);
    expect(a.state.head).toEqual(b.state.head);
    expect(a.events).toEqual(b.events);
  });

  it('produces byte-identical rides at dt = 1/60 vs dt = 1/120', () => {
    const s60 = createRide(0);
    const e60: BikeEvent[] = [];
    for (let i = 0; i < 600; i++) {
      stepRide(s60, 1 / 60, GAS_ONLY, e60);
    }

    const s120 = createRide(0);
    const e120: BikeEvent[] = [];
    for (let i = 0; i < 1200; i++) {
      stepRide(s120, 1 / 120, GAS_ONLY, e120);
    }

    expect(s60.timeSec).toBe(s120.timeSec);
    expect(s60.frame).toEqual(s120.frame);
    expect(s60.wheelL).toEqual(s120.wheelL);
    expect(s60.wheelR).toEqual(s120.wheelR);
    expect(s60.head).toEqual(s120.head);
    expect(s60.bellsCollected).toBe(s120.bellsCollected);
    expect(e60).toEqual(e120);
  });

  it('clamps huge dt spikes to MAX_DT so simulation stays bounded', () => {
    const a = createRide(0);
    const ea: BikeEvent[] = [];
    stepRide(a, 2.5, GAS_ONLY, ea);

    const b = createRide(0);
    const eb: BikeEvent[] = [];
    stepRide(b, MAX_DT, GAS_ONLY, eb);

    expect(a.timeSec).toBe(b.timeSec);
    expect(a.frame).toEqual(b.frame);
    expect(a.wheelL).toEqual(b.wheelL);
    expect(a.wheelR).toEqual(b.wheelR);
  });
});

describe('Controls, suspension, crash, and restart', () => {
  it('turnBike flips facing without teleporting wheels and edge-triggers input.turn', () => {
    const state = createRide(0);
    const events: BikeEvent[] = [];
    const lx = state.wheelL.x;
    const ly = state.wheelL.y;
    const rx = state.wheelR.x;
    const ry = state.wheelR.y;

    turnBike(state, events);
    expect(state.facing).toBe(-1);
    expect(state.wheelL.x).toBe(lx);
    expect(state.wheelL.y).toBe(ly);
    expect(state.wheelR.x).toBe(rx);
    expect(state.wheelR.y).toBe(ry);
    expect(events).toEqual([{ type: 'turn', facing: -1 }]);

    // Holding turn: true across multiple frames fires only once
    const holdTurn: RideInput = { ...GAS_ONLY, turn: true };
    stepRide(state, 1 / 60, holdTurn, events);
    stepRide(state, 1 / 60, holdTurn, events);
    expect(state.facing).toBe(1);
    expect(events.filter((e) => e.type === 'turn')).toHaveLength(2);
  });

  it('drives in reverse after turning round to collect a bell behind the rider', () => {
    const state = createRide(0);
    const events: BikeEvent[] = [];

    // Drive forward past Bell 1 (x = 46), then turn around and collect Bell 1 going left
    for (let i = 0; i < 60 * 6; i++) {
      stepRide(state, 1 / 60, GAS_ONLY, events);
    }
    expect(state.bells[0].collected).toBe(true);

    // Place rider ahead of an uncollected bell on Track 4 and reverse into it
    restartRide(state, 3);
    events.length = 0;
    state.phase = 'riding';
    const bell0 = state.bells[0];
    const offset = bell0.x + 8 - state.frame.x;
    state.frame.x += offset;
    state.wheelL.x += offset;
    state.wheelR.x += offset;
    state.head.x += offset;
    const gy = groundYAt(state.track, state.frame.x);
    const dy = gy - WHEEL_R - state.wheelL.y;
    state.frame.y += dy;
    state.wheelL.y += dy;
    state.wheelR.y += dy;
    state.head.y += dy;

    turnBike(state, events);
    expect(state.facing).toBe(-1);

    for (let i = 0; i < 60 * 4; i++) {
      stepRide(state, 1 / 60, GAS_ONLY, events);
    }
    expect(state.frame.x).toBeLessThan(bell0.x);
    expect(state.bells[0].collected).toBe(true);
  });

  it('leanLeft pitches CCW (wheelie) and shifts rider left; leanRight pitches CW', () => {
    const airLeft = createRide(0);
    airLeft.phase = 'riding';
    airLeft.frame.y -= 5;
    airLeft.wheelL.y -= 5;
    airLeft.wheelR.y -= 5;
    airLeft.head.y -= 5;

    const eL: BikeEvent[] = [];
    for (let i = 0; i < 30; i++) {
      stepRide(airLeft, 1 / 60, { ...IDLE, leanLeft: true }, eL);
    }
    expect(airLeft.frame.angle).toBeLessThan(-0.3);
    expect(airLeft.riderShift).toBeLessThan(-0.8);

    const airRight = createRide(0);
    airRight.phase = 'riding';
    airRight.frame.y -= 5;
    airRight.wheelL.y -= 5;
    airRight.wheelR.y -= 5;
    airRight.head.y -= 5;

    const eR: BikeEvent[] = [];
    for (let i = 0; i < 30; i++) {
      stepRide(airRight, 1 / 60, { ...IDLE, leanRight: true }, eR);
    }
    expect(airRight.frame.angle).toBeGreaterThan(0.3);
    expect(airRight.riderShift).toBeGreaterThan(0.8);
  });

  it('brakes cleanly to a stop on flat ground and holds on a slope', () => {
    const state = createRide(0);
    const events: BikeEvent[] = [];
    for (let i = 0; i < 120; i++) {
      stepRide(state, 1 / 60, GAS_ONLY, events);
    }
    expect(bikeSpeed(state)).toBeGreaterThan(8);

    for (let i = 0; i < 90; i++) {
      stepRide(state, 1 / 60, { ...IDLE, brake: true }, events);
    }
    expect(bikeSpeed(state)).toBeLessThan(0.25);

    // Hold brake on a slope (~11 deg hill on Track 1 around x = 32)
    const xBefore = state.frame.x;
    for (let i = 0; i < 60; i++) {
      stepRide(state, 1 / 60, { ...IDLE, brake: true }, events);
    }
    expect(Math.abs(state.frame.x - xBefore)).toBeLessThan(0.15);
  });

  it('ends ride immediately on head collision and restartRide resets everything cleanly', () => {
    const state = createRide(0);
    const events: BikeEvent[] = [];
    state.phase = 'riding';
    state.frame.angle = Math.PI;
    state.head.x = state.frame.x;
    state.head.y = groundYAt(state.track, state.frame.x) - HEAD_R + 0.05;

    stepRide(state, 1 / 60, IDLE, events);
    expect(state.phase).toBe('crashed');
    expect(events.some((e) => e.type === 'crash')).toBe(true);

    // Further stepping after crash does not advance time
    const crashedTime = state.timeSec;
    stepRide(state, 1 / 60, GAS_ONLY, events);
    expect(state.timeSec).toBe(crashedTime);

    restartRide(state, 2);
    expect(state.trackIndex).toBe(2);
    expect(state.phase).toBe('ready');
    expect(state.timeSec).toBe(0);
    expect(state.bellsCollected).toBe(0);
    expect(state.gateOpen).toBe(false);
    expect(bikeSpeed(state)).toBe(0);
    expect(state.bells.every((b) => !b.collected)).toBe(true);
    expect(state.loopPhase.every((v) => v === 0)).toBe(true);
  });
});

describe('Gate rules, 360 loop physics, landings, and stress', () => {
  it('keeps gate locked until all 5 bells are collected, then finishes on gate entry', () => {
    const state = createRide(0);
    const events: BikeEvent[] = [];
    state.phase = 'riding';

    // Move rider directly into gate with 0 bells collected
    const dx = state.track.gate.x - state.frame.x;
    state.frame.x += dx;
    state.wheelL.x += dx;
    state.wheelR.x += dx;
    state.head.x += dx;
    stepRide(state, 1 / 60, GAS_ONLY, events);
    expect(state.gateOpen).toBe(false);
    expect(state.phase).toBe('riding');

    // Collect first 4 bells manually, still locked
    for (let i = 0; i < 4; i++) {
      state.bells[i].collected = true;
    }
    state.bellsCollected = 4;
    stepRide(state, 1 / 60, GAS_ONLY, events);
    expect(state.gateOpen).toBe(false);
    expect(state.phase).toBe('riding');

    // Move 5th bell to rider position to trigger pickup -> gate_open -> finish
    state.bells[4].x = state.frame.x;
    state.bells[4].y = state.frame.y;
    stepRide(state, 1 / 60, GAS_ONLY, events);
    expect(state.gateOpen).toBe(true);
    expect(state.phase).toBe('finished');
    expect(events.some((e) => e.type === 'gate_open')).toBe(true);
    expect(events.some((e) => e.type === 'finish')).toBe(true);
  });

  it('completes the full 360-degree barrel loop on Track 6 upside-down and exits alive', () => {
    const state = createRide(5); // Mill Wheel Loop
    const events: BikeEvent[] = [];
    let minFrameY = Infinity;
    let passedInverted = false;
    let exitedPastLoop = false;

    for (let i = 0; i < 60 * 25; i++) {
      stepRide(state, 1 / 60, GAS_ONLY, events);
      if (state.frame.x > 148 && state.frame.x < 156) {
        if (state.frame.y < minFrameY) minFrameY = state.frame.y;
        if (Math.abs(wrapAngle(state.frame.angle)) > Math.PI * 0.75) {
          passedInverted = true;
        }
      }
      if (state.frame.x > 164 && state.phase === 'riding') {
        exitedPastLoop = true;
        break;
      }
      if (state.phase === 'crashed') break;
    }

    expect(state.phase).toBe('riding');
    expect(passedInverted).toBe(true);
    expect(minFrameY).toBeLessThan(-6.0);
    expect(state.bells[2].collected).toBe(true); // Crown bell inside loop
    expect(exitedPastLoop).toBe(true);
  });

  it('emits land event on hard drop without spamming during smooth rolling', () => {
    const state = createRide(0);
    const events: BikeEvent[] = [];
    state.phase = 'riding';
    state.frame.y -= 5;
    state.wheelL.y -= 5;
    state.wheelR.y -= 5;
    state.head.y -= 5;
    state.wheelL.grounded = false;
    state.wheelR.grounded = false;

    for (let i = 0; i < 120; i++) {
      stepRide(state, 1 / 60, IDLE, events);
    }

    const lands = events.filter((e) => e.type === 'land');
    expect(lands.length).toBeGreaterThanOrEqual(1);
    expect(lands.length).toBeLessThanOrEqual(4);
  });

  it('produces zero NaN or Infinity across all 10 tracks under chaotic inputs', () => {
    const events: BikeEvent[] = [];
    for (let t = 0; t < TRACKS.length; t++) {
      const state = createRide(t);
      for (let i = 0; i < 60 * 20; i++) {
        const inp: RideInput = {
          gas: i % 17 < 12,
          brake: i % 29 > 24,
          leanLeft: i % 23 < 7,
          leanRight: i % 31 >= 15 && i % 31 < 22,
          turn: i % 180 === 90,
        };
        stepRide(state, 1 / 60, inp, events);
        assertAllFinite(state);
        if (state.phase === 'crashed' || state.phase === 'finished') {
          restartRide(state, t);
        }
      }
      events.length = 0;
    }

    // Verify key exported physics constants match design specification
    expect(DT_STEP).toBeCloseTo(1 / 240, 10);
    expect(GRAVITY).toBe(16.0);
    expect(FRAME_R).toBe(0.34);
  });

  it('completes Tracks 7 and 8 by turning around under trestle bridges to collect tucked bells', () => {
    for (const [idx, turnAt, backTarget, reqBells] of [
      [6, 305, 274, 4],
      [7, 534, 510, 5],
    ] as const) {
      const state = createRide(idx);
      const events: BikeEvent[] = [];
      let stage = 0;

      for (let i = 0; i < 60 * 90 && state.phase !== 'finished' && state.phase !== 'crashed'; i++) {
        let turn = false;
        if (stage === 0 && state.frame.x > turnAt) {
          turn = true;
          stage = 1;
        } else if (stage === 1 && state.bellsCollected >= reqBells && state.frame.x < backTarget + 1) {
          turn = true;
          stage = 2;
        }
        const a = wrapAngle(state.frame.angle);
        stepRide(
          state,
          1 / 60,
          { gas: true, brake: false, leanLeft: a > 0.25, leanRight: a < -0.25, turn },
          events,
        );
      }

      expect(state.phase).toBe('finished');
      expect(state.bellsCollected).toBe(BELL_COUNT);
      expect(state.timeSec).toBeGreaterThanOrEqual(20);
      expect(state.timeSec).toBeLessThanOrEqual(90);
    }
  });

  it('keeps the moped bounded within pasture borders and keeps Track 1 duration within 20-90s', () => {
    const state = createRide(0);
    const events: BikeEvent[] = [];
    // Reverse into left pasture border
    stepRide(state, 1 / 60, { gas: true, brake: false, leanLeft: false, leanRight: false, turn: true }, events);
    for (let i = 0; i < 60 * 8; i++) {
      stepRide(state, 1 / 60, GAS_ONLY, events);
    }
    expect(state.frame.x).toBeGreaterThanOrEqual(state.track.ground[0].x + 1.5);

    // Track 1 gas-only run stays cleanly in the 20-90 second target window
    const run = createRide(0);
    for (let i = 0; i < 60 * 90 && run.phase !== 'finished' && run.phase !== 'crashed'; i++) {
      stepRide(run, 1 / 60, GAS_ONLY, events);
    }
    expect(run.phase).toBe('finished');
    expect(run.timeSec).toBeGreaterThanOrEqual(20);
    expect(run.timeSec).toBeLessThanOrEqual(90);
  });

  it('completes the 360-degree barrel loops on Track 9 and Track 10 upside-down and exits alive', () => {
    for (const [idx, loopCx, crownYMax, bellIdx] of [
      [8, 298, -6.0, 2],
      [9, 354, -4.0, 3],
    ] as const) {
      const state = createRide(idx);
      const events: BikeEvent[] = [];
      let minFrameY = Infinity;
      let passedInverted = false;
      let exitedPastLoop = false;

      for (let i = 0; i < 60 * 60 && state.phase !== 'crashed' && state.phase !== 'finished'; i++) {
        const inLoop = Math.abs(state.frame.x - loopCx) < 7;
        const a = wrapAngle(state.frame.angle);
        const bothAir = !state.wheelL.grounded && !state.wheelR.grounded;
        const err = a + state.frame.omega * 0.14 - (bothAir ? 0.1 : 0);

        stepRide(
          state,
          1 / 60,
          {
            gas: true,
            brake: false,
            leanLeft: !inLoop && (bothAir ? err > 0.08 : a > 0.3),
            leanRight: !inLoop && (bothAir ? err < -0.08 : a < -0.3),
          },
          events,
        );

        if (state.frame.x > loopCx - 4 && state.frame.x < loopCx + 4) {
          if (state.frame.y < minFrameY) minFrameY = state.frame.y;
          if (Math.abs(wrapAngle(state.frame.angle)) > Math.PI * 0.75) {
            passedInverted = true;
          }
        }
        if (state.frame.x > loopCx + 12 && state.phase === 'riding') {
          exitedPastLoop = true;
          break;
        }
      }

      expect(state.phase).toBe('riding');
      expect(passedInverted).toBe(true);
      expect(minFrameY).toBeLessThan(crownYMax);
      expect(state.bells[bellIdx].collected).toBe(true);
      expect(exitedPastLoop).toBe(true);
    }
  });

  it('completes Track 9 (Twin Silos) and Track 10 (Harvest Crown) start-to-finish with all 5 bells and zero tunneling', () => {
    for (const [idx, turnAt, backTarget, reqBells, loopCx] of [
      [8, 190, 152, 2, 298],
      [9, 500, 459, 5, 354],
    ] as const) {
      const state = createRide(idx);
      const events: BikeEvent[] = [];
      let stage = 0;

      for (let i = 0; i < 60 * 90 && state.phase !== 'finished' && state.phase !== 'crashed'; i++) {
        let turn = false;
        if (stage === 0 && state.frame.x > turnAt) {
          turn = true;
          stage = 1;
        } else if (
          stage === 1 &&
          state.bellsCollected >= reqBells &&
          state.frame.x < backTarget + 1
        ) {
          turn = true;
          stage = 2;
        }

        const inLoop = Math.abs(state.frame.x - loopCx) < 7;
        const a = wrapAngle(state.frame.angle);
        const bothAir = !state.wheelL.grounded && !state.wheelR.grounded;
        const err = a + state.frame.omega * 0.14 - (bothAir ? 0.1 : 0);

        stepRide(
          state,
          1 / 60,
          {
            gas: true,
            brake: false,
            leanLeft: !inLoop && (bothAir ? err > 0.08 : a > 0.3),
            leanRight: !inLoop && (bothAir ? err < -0.08 : a < -0.3),
            turn,
          },
          events,
        );
        assertWheelsAboveGround(state);
        assertAllFinite(state);
      }

      expect(state.phase).toBe('finished');
      expect(state.bellsCollected).toBe(BELL_COUNT);
      expect(state.gateOpen).toBe(true);
      expect(state.timeSec).toBeGreaterThanOrEqual(20);
      expect(state.timeSec).toBeLessThanOrEqual(90);
    }
  });

  it('survives 200 seeded random plays across all 10 tracks under 3 seconds with zero tunneling, zero NaN, and clean containment', () => {
    const t0 = performance.now();
    let seed = 0x13579bdf;
    const nextRand = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const events: BikeEvent[] = [];
    const inp: RideInput = { gas: false, brake: false, leanLeft: false, leanRight: false, turn: false };
    let totalSteps = 0;
    let endedCount = 0;

    for (let play = 0; play < 200; play++) {
      const trackIdx = play % TRACKS.length;
      const state = createRide(trackIdx);
      const minX = state.track.ground[0].x + 1.5;
      const maxX = state.track.ground[state.track.ground.length - 1].x - 1.5;

      let holdFrames = 0;
      for (let step = 0; step < 480; step++) {
        if (holdFrames <= 0) {
          holdFrames = 4 + Math.floor(nextRand() * 24);
          const throttleRoll = nextRand();
          inp.gas = throttleRoll < 0.72;
          inp.brake = throttleRoll >= 0.72 && throttleRoll < 0.88;
          const leanRoll = nextRand();
          inp.leanLeft = leanRoll < 0.34;
          inp.leanRight = leanRoll >= 0.34 && leanRoll < 0.68;
          inp.turn = nextRand() < 0.04;
        } else {
          inp.turn = false;
          holdFrames--;
        }

        stepRide(state, 1 / 60, inp, events);
        totalSteps++;

        if (
          !Number.isFinite(state.frame.x) ||
          !Number.isFinite(state.frame.y) ||
          !Number.isFinite(state.wheelL.x) ||
          !Number.isFinite(state.wheelL.y) ||
          !Number.isFinite(state.wheelR.x) ||
          !Number.isFinite(state.wheelR.y) ||
          !Number.isFinite(state.head.x) ||
          !Number.isFinite(state.head.y)
        ) {
          assertAllFinite(state);
        }

        const gL = groundYAt(state.track, state.wheelL.x);
        const gR = groundYAt(state.track, state.wheelR.x);
        if (state.wheelL.y > gL - WHEEL_R + 0.14 || state.wheelR.y > gR - WHEEL_R + 0.14) {
          assertWheelsAboveGround(state);
        }

        if (state.frame.x < minX || state.frame.x > maxX) {
          expect(state.frame.x).toBeGreaterThanOrEqual(minX);
          expect(state.frame.x).toBeLessThanOrEqual(maxX);
        }

        if (state.phase === 'crashed' || state.phase === 'finished') {
          endedCount++;
          break;
        }
      }

      assertAllFinite(state);
      assertWheelsAboveGround(state);
      expect(state.frame.x).toBeGreaterThanOrEqual(minX);
      expect(state.frame.x).toBeLessThanOrEqual(maxX);
      expect(['ready', 'riding', 'crashed', 'finished']).toContain(state.phase);
      events.length = 0;
    }

    const elapsedMs = performance.now() - t0;
    expect(totalSteps).toBeGreaterThan(200);
    expect(endedCount).toBeGreaterThan(0);
    expect(elapsedMs).toBeLessThan(3000);
  });
});

describe('Difficulty: more than the Go button from track 3 on', () => {
  interface Plan {
    /** Ride no faster than `max` between these x positions. */
    slow?: readonly [number, number, number];
    /** Only lean from this x on. */
    leanFrom?: number;
    /** No leaning inside the loop. */
    loop?: number;
    /** Turn round at the start for a bell behind it. */
    backFirst?: number;
    /** Turn back at `at`, then forwards again at `back` once `bells` are held. */
    turnBack?: readonly [number, number, number];
  }

  const PLANS: readonly Plan[] = [
    {},
    {},
    { slow: [308, 341, 6] },
    { leanFrom: 280 },
    { backFirst: 11 },
    { loop: 152 },
    { turnBack: [305, 275, 4] },
    { turnBack: [534, 511, 5] },
    { turnBack: [190, 153, 2], loop: 298 },
    { turnBack: [500, 460, 5], loop: 354 },
  ];

  /** Plays one track with every button press arriving `lag` frames late. */
  function ride(track: number, plan: Plan, lag: number): BikeState {
    const state = createRide(track);
    const queue: RideInput[] = [];
    const events: BikeEvent[] = [];
    let turns = 0;
    for (let i = 0; i < 60 * 90; i++) {
      const x = state.frame.x;
      const angle = wrapAngle(state.frame.angle);
      const air = !state.wheelL.grounded && !state.wheelR.grounded;
      const err = angle + state.frame.omega * 0.14 - (air ? 0.1 : 0);
      const input: RideInput = {
        gas: true,
        brake: false,
        leanLeft: air ? err > 0.08 : angle > 0.3,
        leanRight: air ? err < -0.08 : angle < -0.3,
        turn: false,
      };
      const inLoop = plan.loop !== undefined && Math.abs(x - plan.loop) < 7;
      if (inLoop || x < (plan.leanFrom ?? -Infinity)) input.leanLeft = input.leanRight = false;
      if (plan.slow && x > plan.slow[0] && x < plan.slow[1] && state.facing === 1) {
        const speed = bikeSpeed(state);
        input.gas = speed <= plan.slow[2];
        input.brake = speed > plan.slow[2] + 1.5;
      }
      const back = plan.backFirst;
      const loopBack = plan.turnBack;
      if (
        (back !== undefined &&
          ((turns === 0 && state.timeSec >= 0) || (turns === 1 && state.bellsCollected > 0 && x < back))) ||
        (loopBack &&
          ((turns === 0 && x > loopBack[0]) ||
            (turns === 1 && state.bellsCollected >= loopBack[2] && x < loopBack[1])))
      ) {
        input.turn = true;
        turns++;
      }
      queue.push(input);
      stepRide(state, 1 / 60, queue.length > lag ? queue.shift()! : GAS_ONLY, events);
      if (state.phase === 'finished' || state.phase === 'crashed') break;
    }
    return state;
  }

  it('lets tracks 1 and 2 be won with Go alone, and no track after them', () => {
    for (let t = 0; t < TRACKS.length; t++) {
      const state = createRide(t);
      const events: BikeEvent[] = [];
      for (let i = 0; i < 60 * 60 && state.phase !== 'finished' && state.phase !== 'crashed'; i++) {
        stepRide(state, 1 / 60, GAS_ONLY, events);
      }
      expect([t, state.phase === 'finished']).toEqual([t, t < 2]);
    }
  });

  it('can be won on all ten tracks, also with presses 100 ms late', () => {
    for (const lag of [0, 6]) {
      for (let t = 0; t < TRACKS.length; t++) {
        const state = ride(t, PLANS[t], lag);
        expect([t, lag, state.phase, state.bellsCollected]).toEqual([t, lag, 'finished', BELL_COUNT]);
      }
    }
  });
});
