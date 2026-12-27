import { describe, expect, it, vi } from 'vitest';
import { cascadeRect } from './osStore';
import { byId } from '../registry';

const ws = vi.hoisted(() => ({ x: 0, y: 0, width: 1280, height: 760 }));
vi.mock('../env', async (original) => ({ ...(await original<typeof import('../env')>()), getWorkspace: () => ws }));
const screen = (width: number, height: number) => Object.assign(ws, { width, height: height - 40 });

describe('opening size on large desktops', () => {
  const game = byId('longshot')!;

  it('keeps the manifest size at 1280x800', () => {
    screen(1280, 800);
    expect(cascadeRect(game, 0)).toEqual({ x: 56, y: 32, width: 920, height: 620 });
  });

  it('opens a canvas game larger and centred on a large desktop', () => {
    screen(1849, 1025);
    const r = cascadeRect(game, 0);
    expect(r.height).toBe(709);
    expect(r.width / r.height).toBeCloseTo(920 / 620, 2);
    expect(r.x).toBe(Math.round((1849 - r.width) / 2));
    expect(cascadeRect(game, 1).x).toBe(r.x + 26);
  });

  it('leaves other programs as they are', () => {
    screen(1849, 1025);
    expect(cascadeRect(byId('mines')!, 0).width).toBe(byId('mines')!.window.width);
  });
});
