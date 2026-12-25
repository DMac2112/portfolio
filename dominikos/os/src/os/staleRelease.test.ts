import { describe, expect, it, vi } from 'vitest';
import { reloadOnceForMissingChunk } from './staleRelease';

function host(storage: Partial<Storage>) {
  const target = new EventTarget();
  const reload = vi.fn();
  reloadOnceForMissingChunk({
    addEventListener: target.addEventListener.bind(target),
    sessionStorage: storage as Storage,
    location: { reload } as unknown as Location,
  });
  const fail = () => {
    const event = new Event('vite:preloadError', { cancelable: true });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  return { reload, fail };
}

describe('reloadOnceForMissingChunk', () => {
  it('reloads once, then lets the error through', () => {
    const data = new Map<string, string>();
    const { reload, fail } = host({
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => void data.set(k, v),
    });
    expect(fail()).toBe(true);
    expect(fail()).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('never reloads when sessionStorage is blocked', () => {
    const { reload, fail } = host({
      getItem: () => null,
      setItem: () => {
        throw new Error('blocked');
      },
    });
    expect(fail()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
