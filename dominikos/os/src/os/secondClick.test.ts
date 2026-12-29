import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { dropSecondClick } from './secondClick';

let now = 0;
const heard = new Map<string, Set<(e: Event) => void>>();

/** A press that happened at `at` and reaches the page at `now`. True when it gets through. */
function press(type: string, at = now): boolean {
  let through = true;
  const stop = () => { through = false; };
  for (const fn of heard.get(type) ?? []) fn({ timeStamp: at, preventDefault: stop, stopPropagation: stop } as unknown as Event);
  return through;
}

beforeEach(() => {
  now += 10_000;
  vi.stubGlobal('performance', { now: () => now });
  vi.stubGlobal('window', {
    addEventListener: (type: string, fn: (e: Event) => void) => heard.set(type, (heard.get(type) ?? new Set()).add(fn)),
  });
});
afterEach(() => { vi.unstubAllGlobals(); });

it('drops the second half of a double click and nothing later', () => {
  dropSecondClick();
  now += 200;
  for (const type of ['pointerdown', 'mousedown', 'click', 'dblclick']) expect(press(type)).toBe(false);
  now += 400;
  expect(press('click')).toBe(true);
});

it('drops a second click that a busy phone hands over late', () => {
  dropSecondClick();
  now += 1200;
  expect(press('click', now - 1000)).toBe(false);
  expect(press('click')).toBe(true);
});

it('never blocks for long, even when the browser counts event times differently', () => {
  dropSecondClick();
  now += 2600;
  expect(press('click', 5)).toBe(true);
});
