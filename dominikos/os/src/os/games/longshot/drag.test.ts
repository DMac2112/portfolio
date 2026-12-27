import { describe, expect, it } from 'vitest';
import { createGame } from './engine';
import { dragToShot, missWord } from './LongShotApp';
import type { View } from './scene';

const view: View = { k: 1, left: 0, right: 960, top: 0, bottom: 600, boost: 1, names: ['You', 'Computer'], showArrow: false };

describe('Long Shot drag aiming', () => {
  const [red, blue] = createGame({ seed: 5 }).cannons;

  it('shoots along a drag toward the enemy and opposite to a slingshot drag', () => {
    expect(dragToShot(red, 100, -100, view).elevDeg).toBeCloseTo(45, 1);
    expect(dragToShot(red, -100, 100, view).elevDeg).toBeCloseTo(45, 1);
    expect(dragToShot(blue, -100, -100, view).elevDeg).toBeCloseTo(45, 1);
    expect(dragToShot(blue, 100, 100, view).elevDeg).toBeCloseTo(45, 1);
  });

  it('never fires backwards', () => {
    for (let a = 0; a < 360; a += 5) {
      const r = (a * Math.PI) / 180;
      expect(dragToShot(red, Math.cos(r) * 100, Math.sin(r) * 100, view).elevDeg).toBeLessThanOrEqual(90);
    }
    expect(dragToShot(red, 0, 100, view).elevDeg).toBeCloseTo(90, 1);
  });

  it('needs 45 % of the shorter side for full power', () => {
    expect(dragToShot(red, 270, 0, view).power).toBe(100);
    expect(dragToShot(red, 135, 0, view).power).toBeLessThan(60);
  });

  it('names a miss from the side of the shooter', () => {
    expect(missWord(900, 700, 1)).toBe('Too far');
    expect(missWord(400, 700, 1)).toBe('Too short');
    expect(missWord(40, 250, -1)).toBe('Too far');
    expect(missWord(730, 700, 1)).toBe('Close!');
  });
});
