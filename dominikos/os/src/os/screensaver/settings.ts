// Desktop picture and screensaver choices, saved under dmos.v1.screensaver. Unknown or broken values fall back.
export const SAVER_IDS = ['pipes', 'stars', 'corner', 'silk'] as const;
export type SaverId = (typeof SAVER_IDS)[number];

/** Wait choices in minutes; 0 = never. */
export const WAITS = [1, 2, 5, 0] as const;
export type Wait = (typeof WAITS)[number];

/** Desktop pictures; the id is the file name in public/wallpaper. The colour shows while it loads. */
export const WALLPAPERS = [
  { id: 'hills', name: 'Hills', solid: '#3a6ea5' },
  { id: 'night', name: 'Hills at night', solid: '#101c46' },
  { id: 'dunes', name: 'Red dunes', solid: '#6b2a2e' },
  { id: 'water', name: 'Deep water', solid: '#0a3553' },
  { id: 'blue', name: 'Plain blue', solid: '#3a6ea5' },
] as const;
export type WallpaperId = (typeof WALLPAPERS)[number]['id'];
export const wallpaperUrl = (id: WallpaperId) => `/os/wallpaper/${id}.svg`;

export interface SaverSettings {
  wallpaper: WallpaperId;
  saver: SaverId;
  wait: Wait;
  cornerHits: number;
}

export const DEFAULTS: SaverSettings = { wallpaper: 'hills', saver: 'pipes', wait: 2, cornerHits: 0 };
const KEY = 'dmos.v1.screensaver';

export function parseSettings(raw: unknown): SaverSettings {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const hits = o.cornerHits;
  return {
    wallpaper: WALLPAPERS.find((w) => w.id === o.wallpaper)?.id ?? DEFAULTS.wallpaper,
    saver: SAVER_IDS.includes(o.saver as SaverId) ? (o.saver as SaverId) : DEFAULTS.saver,
    wait: WAITS.includes(o.wait as Wait) ? (o.wait as Wait) : DEFAULTS.wait,
    cornerHits: typeof hits === 'number' && Number.isFinite(hits) && hits > 0 ? Math.floor(hits) : 0,
  };
}

export function loadSettings(): SaverSettings {
  try {
    return parseSettings(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(s: SaverSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private mode or full: keep the choice for this visit only */
  }
}
