// Who is at the computer: a guest, or somebody who typed a name on the sign-in screen.
// Accounts are kept in this browser and never sent anywhere.
import { useSyncExternalStore } from 'react';
import { localRead, localWrite, onOtherTab, sessionRead, sessionWrite, storage } from './storage';

export const PICTURES = ['capybara', 'goat', 'cat', 'dog', 'hyrax', 'snake', 'bird', 'sloth', 'rabbit', 'tortoise'] as const;
export type Picture = (typeof PICTURES)[number];

export interface User {
  id: string; // the name in lower case, so Anna and anna are one account
  name: string;
  picture: Picture | 'guest';
}

export const GUEST: User = { id: 'guest', name: 'Guest', picture: 'guest' };
export const MAX_ACCOUNTS = 5;
export const MAX_NAME = 24;

/** What an account keeps about its desktop. */
const DESKTOP_KEYS = ['icons', 'quicklaunch'] as const;
type DesktopKey = (typeof DESKTOP_KEYS)[number];

export const pictureUrl = (user: Pick<User, 'picture'>): string => `/os/ui/accounts/${user.picture}.svg`;

export const tidyName = (name: string): string =>
  Array.from(name.replace(/\s+/g, ' ').trim()).slice(0, MAX_NAME).join('').trim();

function load(): User[] {
  const saved = localRead<unknown>('accounts');
  if (!Array.isArray(saved)) return [];
  const found = new Map<string, User>();
  for (const entry of saved as Array<{ name?: unknown; picture?: unknown } | null>) {
    const name = typeof entry?.name === 'string' ? tidyName(entry.name) : '';
    const id = name.toLowerCase();
    if (!id || id === GUEST.id || found.has(id)) continue;
    found.set(id, { id, name, picture: PICTURES.find((p) => p === entry?.picture) ?? PICTURES[0] });
  }
  return [...found.values()].slice(0, MAX_ACCOUNTS);
}

let accounts = load();
let current = accounts.find((a) => a.id === localRead<string>('user')) ?? GUEST;
const subs = new Set<() => void>();
const changed = () => { for (const fn of subs) fn(); };

onOtherTab((key) => {
  if (key !== null && key !== 'accounts') {
    // the same person in two tabs: take over what they moved or pinned there
    if (DESKTOP_KEYS.some((k) => key === `${k}.${current.id}`)) changed();
    return;
  }
  const before = accounts;
  accounts = load();
  const known = (id: string) => accounts.find((a) => a.id === id);
  for (const { id } of before) if (!known(id)) sessionWrite(`trash.${id}`, null); // each tab has its own Recycle Bin
  if (current !== GUEST) current = known(current.id) ?? GUEST;
  changed();
});

export const getAccounts = (): User[] => accounts;
export const currentUser = (): User => current;

function setAccounts(next: User[]): void {
  accounts = next;
  localWrite('accounts', next.length ? next.map(({ name, picture }) => ({ name, picture })) : null);
}

export function signIn(user: User): void {
  localWrite('user', user === GUEST ? null : user.id);
  if (user === current) return; // the same person again finds the desktop as it was, also where nothing can be saved
  current = user;
  changed();
}

/** The account for this name: a new one, or the one that already has it. Null when the name is empty or the computer is full. */
export function accountFor(typed: string, picture: Picture): User | null {
  const name = tidyName(typed);
  const id = name.toLowerCase();
  if (!id) return null;
  if (id === GUEST.id) return GUEST;
  const known = accounts.find((a) => a.id === id);
  if (known) return known;
  if (accounts.length >= MAX_ACCOUNTS) return null;
  const user: User = { id, name, picture };
  setAccounts([...accounts, user]);
  changed();
  return user;
}

/** Forget an account and everything kept for it. */
export function removeAccount(id: string): void {
  setAccounts(accounts.filter((a) => a.id !== id));
  for (const key of DESKTOP_KEYS) localWrite(`${key}.${id}`, null);
  sessionWrite(`trash.${id}`, null);
  if (storage.getSession()?.user === id) storage.setSession(null);
  if (localRead('user') === id) localWrite('user', null);
  if (current.id === id) current = GUEST;
  changed();
}

/** An account's desktop stays in this browser; a guest's goes with the tab. */
export const desktopRead = <T>(key: DesktopKey): T | null =>
  (current === GUEST ? sessionRead : localRead)<T>(`${key}.${current.id}`);
export const desktopWrite = (key: DesktopKey, value: unknown): void =>
  (current === GUEST ? sessionWrite : localWrite)(`${key}.${current.id}`, value);

export function onUserChange(fn: () => void): () => void {
  subs.add(fn);
  return () => subs.delete(fn);
}
export const useUser = (): User => useSyncExternalStore(onUserChange, currentUser);
export const useAccounts = (): User[] => useSyncExternalStore(onUserChange, getAccounts);
