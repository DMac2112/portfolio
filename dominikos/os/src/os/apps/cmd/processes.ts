// The list Task Manager, tasklist and taskkill share: one process per open window, plus the
// one you are not supposed to end.
import type { WindowInstance } from '../../types';

export const SYSTEM_PROCESS = 'system';
export const SYSTEM_PID = 4;

export interface Process { pid: number; image: string; title: string; windowId: string }

const IMAGE: Record<string, string> = { dialtone: 'skajp', resume: 'cv' };

export const imageName = (appId: string): string => `${IMAGE[appId] ?? appId}.exe`;

/** Stable for as long as the window is open: built from the store's running number. */
export function pidFor(instanceId: string): number {
  const seq = parseInt(instanceId.split('-')[1] ?? '', 36);
  return 1000 + (Number.isFinite(seq) ? seq : 0) * 4;
}

export function processList(windows: Record<string, WindowInstance>): Process[] {
  return [
    { pid: SYSTEM_PID, image: 'system.exe', title: '', windowId: SYSTEM_PROCESS },
    ...Object.values(windows)
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((w) => ({ pid: pidFor(w.instanceId), image: imageName(w.appId), title: w.title, windowId: w.instanceId })),
  ];
}
