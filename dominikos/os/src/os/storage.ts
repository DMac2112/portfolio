// Versioned localStorage schema (DOMINIKOS-PLAN §0.6). Namespace dmos.v1.* — bump to v2 on
// breaking change; on version mismatch, clear + reseed.
import type { Rect, WindowDisplayState } from './types';

const NS = 'dmos.v1';
const VERSION_KEY = 'dmos.version';
const VERSION = '1';

export type LastBoot = 'desktop' | 'game' | 'resume' | null;

export interface Prefs {
  reducedMotion: boolean;
  muted: boolean;
  theme: 'xp' | 'aero'; // 'aero' reserved; v1 never sets it (§15.7: XP-only)
  largeText: boolean;
}

export interface SavedSession {
  user?: string; // whose windows these are; missing = a guest's, or saved before there were accounts
  windows: Array<{ appId: string; rect: Rect; z: number; state: WindowDisplayState }>;
}

const hasStorage = (() => {
  try {
    return typeof localStorage !== 'undefined';
  } catch {
    return false;
  }
})();

/** Wipe all dmos.* keys on schema version mismatch. A missing version key is a first OS boot,
 *  not a mismatch: it must not wipe a Frostbyte save made by playing /frostbyte/ directly. */
function ensureVersion(): void {
  if (!hasStorage) return;
  try {
    const stored = localStorage.getItem(VERSION_KEY);
    if (stored === VERSION) return;
    if (stored === null) {
      localStorage.setItem(VERSION_KEY, VERSION);
      return;
    }
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith('dmos.')) localStorage.removeItem(k);
    }
    localStorage.setItem(VERSION_KEY, VERSION);
  } catch {
    /* storage unavailable (private mode etc.) — run stateless */
  }
}
ensureVersion();

export function localRead<T>(key: string): T | null {
  if (!hasStorage) return null;
  try {
    const raw = localStorage.getItem(`${NS}.${key}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function localWrite(key: string, value: unknown): void {
  if (!hasStorage) return;
  try {
    if (value === null || value === undefined) localStorage.removeItem(`${NS}.${key}`);
    else localStorage.setItem(`${NS}.${key}`, JSON.stringify(value));
  } catch {
    /* quota/private mode — run stateless */
  }
}

/** Another tab changed this key, or emptied the storage (null). */
export function onOtherTab(fn: (key: string | null) => void): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('storage', (e) => {
    if (e.key === null || e.key.startsWith(`${NS}.`)) fn(e.key && e.key.slice(NS.length + 1));
  });
}

export const storage = {
  getLastBoot: (): LastBoot => localRead<LastBoot>('lastBoot'),
  setLastBoot: (v: LastBoot) => localWrite('lastBoot', v),
  getPrefs: (): Partial<Prefs> => localRead<Partial<Prefs>>('prefs') ?? {},
  setPrefs: (p: Prefs) => localWrite('prefs', p),
  getSession: (): SavedSession | null => localRead<SavedSession>('session'),
  setSession: (s: SavedSession | null) => localWrite('session', s),
};

/* --- sessionStorage twins (BROWSER-PLAN §1.2): same NS + hardening, but the value dies with
 *     the tab. Deliberately outside the v1 wipe (that logic stays localStorage-only). --- */

const hasSession = (() => {
  try {
    return typeof sessionStorage !== 'undefined';
  } catch {
    return false;
  }
})();

export function sessionRead<T>(key: string): T | null {
  if (!hasSession) return null;
  try {
    const raw = sessionStorage.getItem(`${NS}.${key}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function sessionWrite(key: string, value: unknown): void {
  if (!hasSession) return;
  try {
    if (value === null || value === undefined) sessionStorage.removeItem(`${NS}.${key}`);
    else sessionStorage.setItem(`${NS}.${key}`, JSON.stringify(value));
  } catch {
    /* quota/private mode — run stateless */
  }
}
