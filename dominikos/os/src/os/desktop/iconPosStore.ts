// iconPosStore.ts — desktop-icon layout of whoever is signed in (BROWSER-PLAN §1.2). Plain module +
// useSyncExternalStore; sparse (dragged icons only). Not part of the §0.6 localStorage session blob.
import { desktopRead, desktopWrite, onUserChange } from '../users';
import type { CellPos, IconLayout } from './iconLayout';

const load = (): IconLayout => desktopRead<IconLayout>('icons') ?? {};
let layout = load();
const subs = new Set<() => void>();
onUserChange(() => {
  layout = load();
  for (const fn of subs) fn();
});

export function getLayout(): IconLayout {
  return layout;
}

export function setPos(id: string, cell: CellPos): void {
  layout = { ...layout, [id]: cell };
  desktopWrite('icons', layout);
  for (const fn of subs) fn();
}

export function clearPos(id: string): void {
  if (!(id in layout)) return;
  const next = { ...layout };
  delete next[id];
  layout = next;
  desktopWrite('icons', layout);
  for (const fn of subs) fn();
}

export function subscribe(fn: () => void): () => void {
  subs.add(fn);
  return () => subs.delete(fn);
}
