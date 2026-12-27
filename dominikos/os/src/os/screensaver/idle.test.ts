import { describe, expect, it } from 'vitest';
import { IdleClock, mayAutoStart, WakeGuard, WAKE_MOVE_PX, type Front } from './idle';
import { parseSettings, DEFAULTS } from './settings';

const bare: Front = {
  finePointerDesktop: true, reducedMotion: false, tabHidden: false, dialogOpen: false,
  partFullscreen: false, mediaPlaying: false, frameFocused: false, writing: false, window: null,
};
const win = (appId: string, kind = 'react', category = 'apps', marked = false) =>
  ({ ...bare, window: { appId, kind, category, marked } });

describe('idle clock', () => {
  it('is due after the wait and every reset starts it again', () => {
    const c = new IdleClock(0);
    expect(c.due(59_999, 1)).toBe(false);
    expect(c.due(60_000, 1)).toBe(true);
    for (const t of [30_000, 60_000, 90_000]) {
      c.reset(t);
      expect(c.due(t + 59_999, 1)).toBe(false);
      expect(c.due(t + 60_000, 1)).toBe(true);
    }
  });
  it('never fires when the wait is never', () => {
    expect(new IdleClock(0).due(1e12, 0)).toBe(false);
  });
});

describe('who may start a saver', () => {
  it('allows the bare desktop and quiet windows', () => {
    expect(mayAutoStart(bare)).toBe(true);
    expect(mayAutoStart(win('notepad', 'notepad'))).toBe(true);
    expect(mayAutoStart(win('paint'))).toBe(true);
  });
  it('blocks every excluded state', () => {
    const blocked: Front[] = [
      { ...bare, finePointerDesktop: false },
      { ...bare, reducedMotion: true },
      { ...bare, tabHidden: true },
      { ...bare, dialogOpen: true },
      { ...bare, partFullscreen: true },
      { ...bare, mediaPlaying: true },
      { ...bare, frameFocused: true },
      { ...bare, writing: true }, // a half-written message stays on screen
      win('mines', 'react', 'games'),
      win('explorer'),
      win('dialtone'),
      win('resume', 'pdf'),
      win('game1', 'iframe'),
      win('anything', 'react', 'apps', true),
    ];
    for (const f of blocked) expect(mayAutoStart(f)).toBe(false);
  });
});

describe('waking', () => {
  it('swallows the whole mouse click that woke it, then lets the next one through', () => {
    const g = new WakeGuard(0);
    expect(g.feed({ type: 'pointerdown', now: 1000 })).toBe('wake');
    for (const type of ['mousedown', 'pointerup', 'mouseup', 'click'])
      expect(g.feed({ type, now: 1100 })).toBe('swallow');
    expect(g.done(1200)).toBe(false);
    expect(g.done(1600)).toBe(true);
    expect(g.feed({ type: 'click', now: 1700 })).toBe('pass');
  });
  it('swallows a tap including the late emulated click', () => {
    const g = new WakeGuard(0);
    expect(g.feed({ type: 'pointerdown', now: 10 })).toBe('wake');
    for (const type of ['touchstart', 'pointerup', 'touchend']) expect(g.feed({ type, now: 60 })).toBe('swallow');
    for (const type of ['mousedown', 'mouseup', 'click']) expect(g.feed({ type, now: 360 })).toBe('swallow');
  });
  it('holds on while a press is still down', () => {
    const g = new WakeGuard(0);
    g.feed({ type: 'pointerdown', now: 0 });
    expect(g.done(2000)).toBe(false);
    expect(g.feed({ type: 'pointerup', now: 2000 })).toBe('swallow');
    expect(g.done(2500)).toBe(true);
  });
  it('swallows a key until it is released', () => {
    const g = new WakeGuard(0);
    expect(g.feed({ type: 'keydown', key: 'Enter', now: 5 })).toBe('wake');
    expect(g.feed({ type: 'keydown', key: 'Enter', repeat: true, now: 500 })).toBe('swallow');
    expect(g.done(600)).toBe(false);
    expect(g.feed({ type: 'keyup', key: 'Enter', now: 700 })).toBe('swallow');
    expect(g.done(700)).toBe(true);
  });
  it('ignores a keyup left over from the key that opened it', () => {
    const g = new WakeGuard(0);
    expect(g.feed({ type: 'keyup', key: 'Enter', now: 5 })).toBe('swallow');
    expect(g.done(10)).toBe(false);
  });
  it('wakes on pointer travel only past the threshold', () => {
    const g = new WakeGuard(0, 0, { x: 100, y: 100 });
    expect(g.feed({ type: 'pointermove', x: 100 + WAKE_MOVE_PX, y: 100, now: 1 })).toBe('swallow');
    expect(g.feed({ type: 'pointermove', x: 100 + WAKE_MOVE_PX + 1, y: 100, now: 2 })).toBe('wake');
    expect(g.done(2)).toBe(true);
  });
  it('lets the hand settle after a Preview click', () => {
    const g = new WakeGuard(0, 500, { x: 0, y: 0 });
    expect(g.feed({ type: 'pointermove', x: 90, y: 0, now: 100 })).toBe('swallow');
    expect(g.feed({ type: 'pointermove', x: 95, y: 0, now: 600 })).toBe('swallow');
    expect(g.feed({ type: 'pointermove', x: 140, y: 0, now: 700 })).toBe('wake');
  });
});

describe('saved settings', () => {
  it('falls back on anything unknown', () => {
    expect(parseSettings(null)).toEqual(DEFAULTS);
    expect(parseSettings({ saver: 'x', wait: 7, cornerHits: -3 })).toEqual(DEFAULTS);
    expect(parseSettings({ saver: 'silk', wait: 0, cornerHits: 2.9 })).toEqual({ wallpaper: 'hills', saver: 'silk', wait: 0, cornerHits: 2 });
    expect(parseSettings({ wallpaper: 'dunes' }).wallpaper).toBe('dunes');
    expect(parseSettings({ wallpaper: 'nope' }).wallpaper).toBe('hills');
    expect(parseSettings({ wallpaper: 7 }).wallpaper).toBe('hills');
  });
});
