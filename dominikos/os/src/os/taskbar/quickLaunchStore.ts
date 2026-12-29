import { useSyncExternalStore } from 'react';
import { desktopRead, desktopWrite, onUserChange } from '../users';
import { announce } from '../store/osStore';

const MAX_PINS = 8;
const FORBIDDEN = ['recycle-bin', 'game1'];
const load = (): string[] => desktopRead<string[]>('quicklaunch') ?? ['explorer'];
let pins = load();
const subs = new Set<() => void>();
onUserChange(() => {
  pins = load();
  for (const fn of subs) fn();
});

export const getPins = (): string[] => pins;
export const isPinned = (id: string): boolean => pins.includes(id);
export function pin(id: string): boolean {
  if (FORBIDDEN.includes(id) || pins.includes(id)) return false;
  if (pins.length >= MAX_PINS) {
    announce('Quick Launch is full. Remove a shortcut first.');
    return false;
  }
  pins = [...pins, id];
  desktopWrite('quicklaunch', pins);
  for (const fn of subs) fn();
  return true;
}
export function unpin(id: string): void {
  if (!pins.includes(id)) return;
  pins = pins.filter((item) => item !== id);
  desktopWrite('quicklaunch', pins);
  for (const fn of subs) fn();
}
export function subscribe(fn: () => void): () => void {
  subs.add(fn);
  return () => subs.delete(fn);
}
export function usePins(): string[] {
  return useSyncExternalStore(subscribe, getPins);
}
