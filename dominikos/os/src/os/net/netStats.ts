// The figures behind the tray's "DominikNet connection" window. Pure, so they can be tested.

export const MODEM_BPS = 56_000;

/** The two sizes a performance entry carries, when the browser gives them at all. */
export interface SizedEntry {
  name: string;
  transferSize?: number;
  encodedBodySize?: number;
}

/** Bytes this page has loaded. A file from the cache transfers nothing, so its size counts instead.
 *  Null when the browser gives no numbers. */
export function receivedBytes(entries: readonly SizedEntry[]): number | null {
  let sum = 0;
  for (const e of entries) sum += e.transferSize || e.encodedBodySize || 0;
  return sum > 0 ? sum : null;
}

/** Roughly what asking for those files took: each address plus the usual request headers. */
export function sentBytes(entries: readonly SizedEntry[]): number {
  let sum = 0;
  for (const e of entries) sum += e.name.length + 350;
  return sum;
}

/** "14 s", "2 min 14 s", "2 min". */
export function modemTime(bytes: number): string {
  const s = Math.round((bytes * 8) / MODEM_BPS);
  if (s < 60) return `${s} s`;
  return s % 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s / 60} min`;
}

export function modemSentence(bytes: number | null): string | null {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) return null;
  return `On a real 56K modem, everything you have opened so far would have taken ${modemTime(bytes)}.`;
}

/** Time connected, as 00:02:14. */
export function connectedFor(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, '0')).join(':');
}

/** The redial: what the dialog says, and when (ms). */
export const DIAL_LINES = [
  { at: 0, text: 'Dialing 0 20 21 22...' },
  { at: 3800, text: 'Verifying user name and password...' },
  { at: 6000, text: 'Registering your computer on the network...' },
  { at: 8000, text: 'Connected at 56.0 Kbps' },
] as const;
export const DIAL_MS = 9200;

/** Where the modem track jumps to, and when: dial tone and digits, then the screech, then the chime. */
export const DIAL_SOUND = [
  { at: 0, from: 0 },
  { at: 3800, from: 9 },
  { at: 8000, from: 16 },
] as const;
