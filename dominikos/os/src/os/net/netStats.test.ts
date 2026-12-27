import { describe, expect, it } from 'vitest';
import { connectedFor, DIAL_LINES, DIAL_MS, modemSentence, modemTime, receivedBytes, sentBytes } from './netStats';

describe('received bytes', () => {
  it('counts what was transferred, and the body size when it came from the cache', () => {
    expect(receivedBytes([
      { name: 'a', transferSize: 1300, encodedBodySize: 1000 },
      { name: 'b', transferSize: 0, encodedBodySize: 500 },
    ])).toBe(1800);
  });
  it('has nothing to say when the browser gives no numbers', () => {
    expect(receivedBytes([])).toBeNull();
    expect(receivedBytes([{ name: 'a' }, { name: 'b', transferSize: 0, encodedBodySize: 0 }])).toBeNull();
    expect(modemSentence(null)).toBeNull();
    expect(modemSentence(Number.NaN)).toBeNull();
  });
  it('estimates what was sent from the addresses asked for', () => {
    expect(sentBytes([{ name: 'abc' }])).toBe(353);
  });
});

describe('time on a 56K modem', () => {
  it('rounds to seconds and turns to minutes from 60', () => {
    expect(modemTime(0)).toBe('0 s');
    expect(modemTime(7_000)).toBe('1 s');
    expect(modemTime(417_200)).toBe('1 min'); // 59.6 s
    expect(modemTime(938_000)).toBe('2 min 14 s');
    expect(modemTime(25_200_000)).toBe('60 min'); // one hour
  });
  it('says it in one sentence', () => {
    expect(modemSentence(938_000)).toBe('On a real 56K modem, everything you have opened so far would have taken 2 min 14 s.');
  });
});

describe('the connection window', () => {
  it('shows the time connected', () => {
    expect(connectedFor(-5)).toBe('00:00:00');
    expect(connectedFor(134_900)).toBe('00:02:14');
    expect(connectedFor(3_600_000)).toBe('01:00:00');
  });
  it('dials for about nine seconds, one line after another', () => {
    const at = DIAL_LINES.map((l) => l.at);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(DIAL_MS).toBeGreaterThan(at[at.length - 1]);
    expect(DIAL_MS).toBeLessThan(10_000);
  });
});
