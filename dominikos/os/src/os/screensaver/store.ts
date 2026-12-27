import { create } from 'zustand';
import { loadSettings, saveSettings, type SaverId, type SaverSettings } from './settings';

/** Last place the pointer was seen, so a saver can tell real travel from a twitch. */
export const pointer = { x: 0, y: 0, seen: false };

export interface SaverRun {
  saver: SaverId;
  preview: boolean;
  n: number;
}

interface SaverStore {
  settings: SaverSettings;
  /** Display Properties is open */
  open: boolean;
  opener: HTMLElement | null;
  run: SaverRun | null;
  balloon: boolean;
  owed: boolean;
  openDialog: (opener?: HTMLElement | null) => void;
  closeDialog: () => void;
  choose: (patch: Partial<SaverSettings>) => void;
  start: (saver: SaverId, preview: boolean) => void;
  stop: () => void;
  cornerHit: () => number;
  dismissBalloon: () => void;
}

let n = 0;

export const useSaver = create<SaverStore>((set, get) => ({
  settings: loadSettings(),
  open: false,
  opener: null,
  run: null,
  balloon: false,
  owed: false,
  openDialog: (opener) => set({ open: true, opener: opener ?? null }),
  closeDialog: () => set({ open: false }),
  choose: (patch) => {
    const settings = { ...get().settings, ...patch };
    saveSettings(settings);
    set({ settings });
  },
  start: (saver, preview) => set({ run: { saver, preview, n: ++n }, balloon: false }),
  // the news about the first corner waits until the screen is back
  stop: () => set((s) => ({ run: null, balloon: s.balloon || s.owed, owed: false })),
  cornerHit: () => {
    const cornerHits = get().settings.cornerHits + 1;
    get().choose({ cornerHits });
    if (cornerHits === 1) set({ owed: true });
    return cornerHits;
  },
  dismissBalloon: () => set({ balloon: false }),
}));
