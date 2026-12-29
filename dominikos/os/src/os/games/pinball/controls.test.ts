import { describe, expect, it, vi } from 'vitest';
import { createControls, keyAction } from './controls';
import { createPinball, step, type GameEvent } from './physics';
import { createPinballSound } from './sound';

describe('control ownership', () => {
  it('releases fingers independently and ignores a third contact', () => {
    const s = createPinball(), input = createControls(s);
    s.phase = 'play';
    input.press(1, 'L');
    input.press(2, 'R');
    input.press(3, 'L');
    step(s, 1 / 240, []);
    expect(s.flippers.every(f => f.angle !== f.rest)).toBe(true);
    input.release(1, []);
    expect(s.flippers.map(f => f.pressed)).toEqual([false, true]);
    input.release(3, []);
    expect(s.flippers[1].pressed).toBe(true);
    input.release(2, []);
    expect(s.flippers[1].pressed).toBe(false);
  });

  it('keeps keyboard aliases and fingers independent across repeat and reset', () => {
    const s = createPinball(), input = createControls(s);
    input.press('KeyZ', keyAction('Z')!);
    input.press('KeyZ', keyAction('z')!);
    input.press('ArrowLeft', keyAction('ArrowLeft')!);
    input.press(9, 'L');
    input.release('KeyZ', []);
    input.release(9, []);
    expect(s.flippers[0].pressed).toBe(true);
    input.press('Slash', keyAction('/')!);
    input.reset();
    expect(s.flippers.every(f => !f.pressed)).toBe(true);
  });

  it('launches once on last release and cancels interrupted charges without firing', () => {
    const s = createPinball(), input = createControls(s), events: GameEvent[] = [];
    input.press(5, 'plunge');
    step(s, 0.1, events);
    input.release(5, events, true);
    expect(s.phase).toBe('ready');
    input.press('Space', 'plunge');
    input.press(1, 'R');
    step(s, 0.2, events);
    input.reset();
    input.release('Space', events);
    expect(s.phase).toBe('ready');
    expect(s.power).toBe(0);
    expect(s.ball.y).toBe(612);
    input.press('Space', 'plunge');
    input.press('ArrowDown', 'plunge');
    input.release('Space', events);
    expect(s.phase).toBe('charging');
    input.release('ArrowDown', events);
    input.release('ArrowDown', events);
    expect(events.map(e => e.type)).toEqual(['launch']);
  });
});

it('limits sound bursts and disconnects every node on completion or shutdown', () => {
  const close = vi.fn(async () => {});
  const disconnect = vi.fn();
  const voices: { onended?: () => void }[] = [];
  class FakeContext {
    currentTime = 0;
    close = close;
    createOscillator() {
      const node = { frequency: { value: 0 }, start() {}, stop() {}, disconnect,
        connect: (target: unknown) => target, onended: undefined };
      voices.push(node);
      return node;
    }
    createGain() {
      return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, disconnect };
    }
  }
  vi.stubGlobal('AudioContext', FakeContext);
  try {
    const sound = createPinballSound();
    sound.unlock();
    for (let frame = 1; frame <= 3; frame++) {
      sound.beginFrame();
      for (let i = 0; i < 50; i++) sound.tone(0, 440, 0.1, 0.05);
      expect(voices.length).toBe(Math.min(12, frame * 6));
    }
    voices[0].onended!();
    expect(disconnect).toHaveBeenCalledTimes(2);
    sound.stop();
    expect(disconnect).toHaveBeenCalledTimes(24);
    expect(close).toHaveBeenCalledOnce();
  } finally { vi.unstubAllGlobals(); }
});
