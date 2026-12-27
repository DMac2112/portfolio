// The rules for when a screensaver may start, and how the first input wakes it without
// reaching anything underneath. Pure: no DOM, so vitest covers it in node.

/** Pointer travel (px) that counts as "somebody is there" while a saver is showing. */
export const WAKE_MOVE_PX = 8;
/** After a press is released, late clicks and emulated mouse events are still swallowed. */
export const RELEASE_GRACE_MS = 400;
const WHEEL_QUIET_MS = 300;
const STUCK_MS = 3000;

export class IdleClock {
  constructor(private last: number) {}
  reset(now: number): void {
    this.last = now;
  }
  due(now: number, waitMinutes: number): boolean {
    return waitMinutes > 0 && now - this.last >= waitMinutes * 60_000;
  }
}

/** What is in front of the visitor right now. */
export interface Front {
  finePointerDesktop: boolean;
  reducedMotion: boolean;
  tabHidden: boolean;
  /** a system dialog, the resources alert or Display Properties is open */
  dialogOpen: boolean;
  /** one part of the page (not the whole OS) is in full screen */
  partFullscreen: boolean;
  mediaPlaying: boolean;
  frameFocused: boolean;
  /** the field with the cursor has something written in it */
  writing: boolean;
  /** the focused, not minimised window */
  window: { appId: string; kind: string; category: string; marked: boolean } | null;
}

const BUSY_APPS = new Set(['explorer', 'dialtone']);
const BUSY_KINDS = new Set(['pdf', 'iframe']);

export function mayAutoStart(f: Front): boolean {
  if (!f.finePointerDesktop || f.reducedMotion || f.tabHidden) return false;
  if (f.dialogOpen || f.partFullscreen || f.mediaPlaying || f.frameFocused || f.writing) return false;
  const w = f.window;
  if (!w) return true;
  return !(w.marked || (w.category === 'games' && w.appId !== 'goat') || BUSY_APPS.has(w.appId) || BUSY_KINDS.has(w.kind));
}

export interface WakeInput {
  type: string;
  now: number;
  key?: string;
  repeat?: boolean;
  x?: number;
  y?: number;
}

/** 'wake' = first real input (swallow it and start closing); 'swallow' = part of that same
 *  gesture or noise while the saver shows; 'pass' = the saver is over, let it through. */
export type Verdict = 'wake' | 'swallow' | 'pass';

const PRESS = new Set(['pointerdown', 'mousedown', 'touchstart', 'contextmenu', 'click', 'dblclick', 'auxclick']);
const RELEASE = new Set(['pointerup', 'pointercancel', 'mouseup', 'touchend', 'touchcancel']);
const KEYS = new Set(['keydown', 'keyup', 'keypress']);

export class WakeGuard {
  private state: 'showing' | 'key' | 'press' | 'wheel' | 'over' = 'showing';
  private key: string | undefined;
  private since = 0;
  private until = 0;
  private anchorX: number | null;
  private anchorY: number | null;

  /** `armDelay` ignores pointer travel just after a deliberate Preview click. */
  constructor(private startedAt: number, private armDelay = 0, anchor?: { x: number; y: number }) {
    this.anchorX = anchor?.x ?? null;
    this.anchorY = anchor?.y ?? null;
  }

  /** True once the waking gesture is finished and the overlay can be removed. */
  done(now: number): boolean {
    if (this.state === 'over') return true;
    if (this.state === 'showing') return false;
    if (now >= this.until || now - this.since >= STUCK_MS) this.state = 'over';
    return this.state === 'over';
  }

  feed(e: WakeInput): Verdict {
    if (this.done(e.now)) return 'pass';
    if (this.state === 'showing') return this.first(e);

    if (this.state === 'key') {
      if (e.type === 'keyup' && e.key === this.key) this.until = e.now;
      return KEYS.has(e.type) || e.type === 'click' ? 'swallow' : 'pass';
    }
    if (this.state === 'wheel') {
      if (e.type !== 'wheel') return 'pass';
      this.until = e.now + WHEEL_QUIET_MS;
      return 'swallow';
    }
    if (KEYS.has(e.type)) return 'pass';
    if (RELEASE.has(e.type)) this.until = e.now + RELEASE_GRACE_MS;
    return 'swallow';
  }

  private first(e: WakeInput): Verdict {
    if (e.type === 'keydown') {
      if (e.repeat) return 'swallow';
      this.key = e.key;
      return this.begin('key', e.now, e.now + STUCK_MS);
    }
    if (e.type === 'wheel') return this.begin('wheel', e.now, e.now + WHEEL_QUIET_MS);
    if (PRESS.has(e.type)) {
      const released = e.type === 'click' || e.type === 'contextmenu';
      return this.begin('press', e.now, e.now + (released ? RELEASE_GRACE_MS : STUCK_MS));
    }
    if ((e.type === 'pointermove' || e.type === 'mousemove') && e.x !== undefined && e.y !== undefined) {
      if (this.anchorX === null || this.anchorY === null || e.now - this.startedAt < this.armDelay) {
        this.anchorX = e.x;
        this.anchorY = e.y;
        return 'swallow';
      }
      if (Math.hypot(e.x - this.anchorX, e.y - this.anchorY) > WAKE_MOVE_PX) {
        this.state = 'over';
        return 'wake';
      }
    }
    return 'swallow';
  }

  private begin(state: 'key' | 'press' | 'wheel', now: number, until: number): Verdict {
    this.state = state;
    this.since = now;
    this.until = until;
    return 'wake';
  }
}
