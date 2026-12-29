// The ONE window store (DOMINIKOS-PLAN §0.3). Zustand: hook selectors for React AND a
// .getState() imperative facade (back-stack, Alt+Tab, drag commit). There is NO separate
// `windowManager` object — there is useOSStore + useOSStore.getState().
import { create } from 'zustand';
import type { AppManifest, Rect, SnapZone, WindowDisplayState, WindowInstance } from '../types';
import { byId } from '../registry';
import { getWorkspace, isFreeFloat, TASKBAR_H } from '../env';
import { RELIC_ID } from '../desktop/trashStore';

/** Desktop hard cap (§9.3): LRU-evicts the least-recently-focused non-game window. */
export const WINDOW_CAP = 12;
/** Phone/tablet single-window cap: the dock shows one chip per window and side-scrolls past ~4,
 *  so we hold the line at 4. Rather than evict (a game in progress would vanish), a 5th open is
 *  refused and raises the "resources low" alert — close a program (red ✕), then reopen. */
export const MOBILE_WINDOW_CAP = 4;

export interface OpenOptions {
  maximized?: boolean;
  confirmed?: boolean;
  props?: unknown;
  trigger?: HTMLElement;
  /** internal: session rehydrate (§0.6) restores saved geometry */
  rect?: Rect;
}

export type SystemDialog =
  | { kind: 'relic'; appId: string; opts?: OpenOptions }
  | { kind: 'denied'; title: string; message: string };

export interface OSStore {
  dialog: SystemDialog | null;
  showDialog: (dialog: SystemDialog) => void;
  dismissDialog: () => void;
  windows: Record<string, WindowInstance>;
  order: string[];               // z-order, last = top-most
  focusedId: string | null;
  nextZ: number;
  windowCount: number;           // total ever opened (drives cascade offset)
  resourceAlert: boolean;        // phone: a 5th-window open was refused (MOBILE_WINDOW_CAP)

  open: (appId: string, opts?: OpenOptions) => string | null;
  /** dismiss the "system resources are low" alert */
  dismissResourceAlert: () => void;
  close: (instanceId: string) => void;
  focus: (instanceId: string) => void;
  move: (instanceId: string, x: number, y: number) => void;       // commit-on-drop only (§4.3)
  resize: (instanceId: string, w: number, h: number) => void;
  setState: (instanceId: string, s: WindowDisplayState) => void;  // min/max/restore
  snap: (instanceId: string, zone: SnapZone) => void;
  topWindow: () => WindowInstance | null;
  zOrder: () => string[];        // bottom→top
  title: (instanceId: string) => string;

  /** implements AppProps.setTitle */
  retitle: (instanceId: string, title: string) => void;
  /** log-off / shutdown teardown */
  closeAll: () => void;
}

let seq = 0;
const uid = () => `win-${(++seq).toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

/** Where focus returns when a system dialog closes (captured before it opens). */
let dialogReturnFocus: HTMLElement | null = null;
export const getDialogReturnFocus = (): HTMLElement | null => dialogReturnFocus;
function rememberDialogFocus(): void {
  dialogReturnFocus = typeof document === 'undefined' ? null : document.activeElement as HTMLElement | null;
}

/** Announce via the aria-live region (§11.1). No-op headless (unit tests). */
export function announce(msg: string): void {
  if (typeof document === 'undefined') return;
  const live = document.getElementById('os-announce');
  if (live) live.textContent = msg;
}

/** An opened or restored window takes the keys, so none stay on the icon or taskbar button that
 *  was used. The window itself, never a field: no on-screen keyboard. A program that has already
 *  focused something inside its window keeps it. */
function focusWindow(instanceId: string): void {
  if (typeof document === 'undefined' || typeof requestAnimationFrame === 'undefined') return;
  requestAnimationFrame(() => {
    if (useOSStore.getState().focusedId !== instanceId) return;
    const el = document.querySelector<HTMLElement>(`[data-window="${instanceId}"]`);
    if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
  });
}

/** Return DOM focus to the launch trigger on close (a11y, §0.3). */
function refocus(el: HTMLElement | null | undefined): void {
  if (!el) return;
  try {
    el.focus();
  } catch {
    /* trigger detached — nothing to do */
  }
}

/** Opening size on a large desktop for programs whose picture fills any window: about 72 % of the
 *  desktop height in the same shape, at most 75 % of its width, never below the manifest size.
 *  Null at 1280x800 and below, where nothing grows. */
function grownSize(m: AppManifest, ws: Rect): { width: number; height: number } | null {
  if (!m.window.grow || ws.width <= 1280 || ws.height <= 800 - TASKBAR_H) return null;
  const { width, height } = m.window;
  const scale = Math.min((ws.height * 0.72) / height, (ws.width * 0.75) / width);
  if (scale <= 1) return null;
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

export function cascadeRect(m: AppManifest, n: number): Rect {
  const ws = getWorkspace();
  const grown = grownSize(m, ws);
  const width = grown?.width ?? Math.min(m.window.width, Math.max(240, ws.width - 16));
  const height = grown?.height ?? Math.min(m.window.height, Math.max(180, ws.height - 16));
  const step = (n % 8) * 26;
  const left = grown ? Math.round((ws.width - width) / 2) : 56;
  const top = grown ? Math.round((ws.height - height) / 2) : 32;
  return {
    x: Math.max(4, Math.min(left + step, ws.width - width - 4)),
    y: Math.max(4, Math.min(top + step, ws.height - height - 4)),
    width,
    height,
  };
}

export const useOSStore = create<OSStore>((set, get) => ({
  dialog: null,
  showDialog: (dialog) => {
    rememberDialogFocus();
    set({ dialog });
  },
  dismissDialog: () => set({ dialog: null }),
  windows: {},
  order: [],
  focusedId: null,
  nextZ: 1,
  windowCount: 0,
  resourceAlert: false,

  dismissResourceAlert: () => set({ resourceAlert: false }),

  open: (appId, opts) => {
    const m = byId(appId);
    if (!m) return null;
    const s = get();

    // singleton → focus (and un-minimize) the existing instance (§0.3)
    if (m.window.singleton) {
      const existing = s.order.find((id) => s.windows[id].appId === appId);
      if (existing) {
        if (opts?.props) set((st) => ({ windows: { ...st.windows, [existing]: { ...st.windows[existing], props: opts.props } } }));
        if (s.windows[existing].state === 'minimized') get().setState(existing, 'normal');
        get().focus(existing);
        focusWindow(existing);
        return existing;
      }
    }

    if (appId === RELIC_ID && !opts?.confirmed) {
      rememberDialogFocus();
      set({ dialog: { kind: 'relic', appId, opts } });
      announce('Dev District: my first project. Old, dusty and rubbish. Start it anyway?');
      return null;
    }

    const free = isFreeFloat();

    // window cap (§9.6/§9.3): desktop LRU-closes the least-recently-focused non-game window.
    if (free && s.order.length >= WINDOW_CAP) {
      const victim = s.order.find((id) => byId(s.windows[id].appId)?.category !== 'games');
      if (victim) get().close(victim);
    }
    // phone/tablet: hold at MOBILE_WINDOW_CAP so the dock never side-scrolls. Refuse the open (never
    // evict — a game in progress would vanish) and raise the "resources low" alert instead. The
    // singleton re-focus above already returned, so re-opening an app that's already up is unaffected.
    // Task Manager is exempt: it is how you get out of a full dock.
    if (!free && s.order.length >= MOBILE_WINDOW_CAP && appId !== 'taskmgr') {
      set({ resourceAlert: true });
      announce('System resources are low. Close a program before opening another.');
      return null;
    }

    // on phone/tablet, force maximized (§0.3)
    const maximized = !free || !!opts?.maximized;
    const rect = opts?.rect ?? cascadeRect(m, get().windowCount);
    const id = uid();
    const win: WindowInstance = {
      instanceId: id,
      appId,
      title: m.title,
      icon: m.icon,
      rect,
      restoreRect: maximized ? { ...rect } : null,
      z: get().nextZ,
      state: maximized ? 'maximized' : 'normal',
      snap: null,
      createdAt: Date.now(),
      launchTrigger: opts?.trigger ?? null,
      props: opts?.props,
    };
    set((st) => ({
      windows: { ...st.windows, [id]: win },
      order: [...st.order, id],
      focusedId: id,
      nextZ: st.nextZ + 1,
      windowCount: st.windowCount + 1,
    }));
    announce(`${m.title} opened`);
    focusWindow(id);
    return id;
  },

  close: (instanceId) => {
    const w = get().windows[instanceId];
    if (!w) return;
    const trigger = w.launchTrigger;
    set((st) => {
      const windows = { ...st.windows };
      delete windows[instanceId];
      const order = st.order.filter((i) => i !== instanceId);
      let focusedId = st.focusedId;
      if (focusedId === instanceId) {
        focusedId =
          [...order].reverse().find((i) => windows[i].state !== 'minimized') ?? null;
      }
      return { windows, order, focusedId };
    });
    announce(`${w.title} closed`);
    refocus(trigger);
  },

  focus: (instanceId) => {
    const s = get();
    const w = s.windows[instanceId];
    if (!w) return;
    if (s.focusedId === instanceId && s.order[s.order.length - 1] === instanceId) return;
    set((st) => ({
      order: [...st.order.filter((i) => i !== instanceId), instanceId],
      windows: { ...st.windows, [instanceId]: { ...st.windows[instanceId], z: st.nextZ } },
      nextZ: st.nextZ + 1,
      focusedId: instanceId,
    }));
    announce(`${w.title} window`);
  },

  move: (instanceId, x, y) => {
    const w = get().windows[instanceId];
    if (!w) return;
    set((st) => ({
      windows: {
        ...st.windows,
        [instanceId]: { ...w, rect: { ...w.rect, x, y }, snap: null },
      },
    }));
  },

  resize: (instanceId, width, height) => {
    const w = get().windows[instanceId];
    if (!w) return;
    const m = byId(w.appId);
    const minW = m?.window.minWidth ?? 240;
    const minH = m?.window.minHeight ?? 160;
    set((st) => ({
      windows: {
        ...st.windows,
        [instanceId]: {
          ...w,
          rect: { ...w.rect, width: Math.max(minW, width), height: Math.max(minH, height) },
        },
      },
    }));
  },

  setState: (instanceId, next) => {
    const w = get().windows[instanceId];
    if (!w) return;
    if (w.state === 'minimized' && next !== 'minimized') focusWindow(instanceId);
    if (next === 'maximized') {
      set((st) => ({
        windows: {
          ...st.windows,
          [instanceId]: {
            ...w,
            restoreRect: w.state === 'normal' && !w.snap ? { ...w.rect } : w.restoreRect,
            state: 'maximized',
            snap: null,
          },
        },
      }));
      announce(`${w.title} maximized`);
    } else if (next === 'minimized') {
      set((st) => {
        const windows = {
          ...st.windows,
          [instanceId]: { ...w, state: 'minimized' as WindowDisplayState },
        };
        let focusedId = st.focusedId;
        if (focusedId === instanceId) {
          focusedId =
            [...st.order].reverse().find((i) => i !== instanceId && windows[i].state !== 'minimized') ??
            null;
        }
        return { windows, focusedId };
      });
      announce(`${w.title} minimized`);
    } else {
      // restore to normal
      const rect = w.restoreRect ?? w.rect;
      set((st) => ({
        windows: {
          ...st.windows,
          [instanceId]: { ...w, rect: { ...rect }, restoreRect: null, state: 'normal', snap: null },
        },
      }));
      get().focus(instanceId);
      announce(`${w.title} restored`);
    }
  },

  snap: (instanceId, zone) => {
    if (zone === 'top-max') {
      get().setState(instanceId, 'maximized');
      return;
    }
    if (!zone) {
      get().setState(instanceId, 'normal');
      return;
    }
    const w = get().windows[instanceId];
    if (!w) return;
    const ws = getWorkspace();
    const half: Rect = {
      x: zone === 'left' ? 0 : Math.floor(ws.width / 2),
      y: 0,
      width: Math.ceil(ws.width / 2),
      height: ws.height,
    };
    set((st) => ({
      windows: {
        ...st.windows,
        [instanceId]: {
          ...w,
          restoreRect: w.state === 'normal' && !w.snap ? { ...w.rect } : w.restoreRect,
          rect: half,
          snap: zone,
          state: 'normal',
        },
      },
    }));
    announce(`${w.title} snapped ${zone}`);
  },

  topWindow: () => {
    const s = get();
    const top = [...s.order].reverse().find((i) => s.windows[i].state !== 'minimized');
    return top ? s.windows[top] : null;
  },

  zOrder: () => [...get().order],

  title: (instanceId) => get().windows[instanceId]?.title ?? '',

  retitle: (instanceId, title) => {
    const w = get().windows[instanceId];
    if (!w || w.title === title) return;
    set((st) => ({ windows: { ...st.windows, [instanceId]: { ...w, title } } }));
  },

  closeAll: () => {
    set({ windows: {}, order: [], focusedId: null, dialog: null });
  },
}));
