import { useSyncExternalStore } from 'react';
import { sessionRead, sessionWrite } from '../storage';
import { currentUser, onUserChange } from '../users';

export const RELIC_ID = 'game1';
export const TRASHABLE = ['paint', 'dialtone', 'experience', 'resume'] as const;
// Accounts too: thrown away for this tab only, so the CV is always back on the next visit.
const key = (): string => `trash.${currentUser().id}`;
const load = (): string[] => sessionRead<string[]>(key())?.filter((id) => TRASHABLE.some((allowed) => allowed === id)) ?? [];
let items = load();
const subs = new Set<() => void>();
onUserChange(() => {
  items = load();
  for (const fn of subs) fn();
});

export const getTrash = (): string[] => items;
export const isTrashed = (id: string): boolean => items.includes(id);
export function trash(id: string): boolean {
  if (!TRASHABLE.some((allowed) => allowed === id) || items.includes(id)) return false;
  items = [...items, id];
  sessionWrite(key(), items);
  for (const fn of subs) fn();
  return true;
}
export function restore(id: string): void {
  if (!items.includes(id)) return;
  items = items.filter((item) => item !== id);
  sessionWrite(key(), items);
  for (const fn of subs) fn();
}
export function restoreAll(): void {
  if (!items.length) return;
  items = [];
  sessionWrite(key(), items);
  for (const fn of subs) fn();
}
export function subscribe(fn: () => void): () => void {
  subs.add(fn);
  return () => subs.delete(fn);
}
export function useTrash(): string[] {
  return useSyncExternalStore(subscribe, getTrash);
}
