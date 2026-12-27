import { describe, expect, it } from 'vitest';
import { CONTACTS } from './contacts';
import { NUDGE_GAP_MS, READY_STATUSES, STATUS_MAX, cleanStatus, loadStatus, nudgeReply, nudgeWait, saveStatus } from './nudge';

describe('nudge limit', () => {
  it('allows one every ten seconds', () => {
    expect(NUDGE_GAP_MS).toBe(10_000);
    expect(nudgeWait(null, 5)).toBe(0);
    expect(nudgeWait(1000, 1001)).toBe(9999);
    expect(nudgeWait(1000, 10_999)).toBe(1);
    expect(nudgeWait(1000, 11_000)).toBe(0);
  });

  it('lets every contact nudge back once, with a line of their own', () => {
    const lines = CONTACTS.map((c) => nudgeReply(c.id, new Set()));
    expect(lines.every(Boolean)).toBe(true);
    expect(new Set(lines).size).toBe(CONTACTS.length);
    expect(nudgeReply('mum', new Set(['mum']))).toBeNull();
    expect(nudgeReply('nobody', new Set())).toBeNull();
  });
});

describe('status line', () => {
  const memory = () => {
    const data = new Map<string, string>();
    return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
  };

  it('is saved, trimmed and cleared', () => {
    const store = memory();
    saveStatus('  out   for chips  ', () => store);
    expect(loadStatus(() => store)).toBe('out for chips');
    saveStatus('   ', () => store);
    expect(loadStatus(() => store)).toBe('');
    expect(cleanStatus('x'.repeat(200))).toHaveLength(STATUS_MAX);
  });

  it('survives storage being refused', () => {
    const broken = () => { throw new Error('blocked'); };
    expect(loadStatus(broken)).toBe('');
    expect(() => saveStatus('hi', broken)).not.toThrow();
  });

  it('offers three ready ones', () => {
    expect(READY_STATUSES).toHaveLength(3);
    for (const s of READY_STATUSES) expect(cleanStatus(s)).toBe(s);
  });
});
