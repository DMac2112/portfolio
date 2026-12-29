import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class FakeStorage {
  map = new Map<string, string>();
  get length() { return this.map.size; }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  getItem(k: string) { return this.map.get(k) ?? null; }
  setItem(k: string, v: string) { this.map.set(k, v); }
  removeItem(k: string) { this.map.delete(k); }
}

let local: FakeStorage;
let session: FakeStorage;
let otherTab: (e: { key: string | null }) => void;

const saved = (key: string) => JSON.parse(local.getItem(`dmos.v1.${key}`) ?? 'null');

/** The page loads: every store starts again from what the browser kept. */
async function visit() {
  vi.resetModules();
  const users = await import('./users');
  const icons = await import('./desktop/iconPosStore');
  const pins = await import('./taskbar/quickLaunchStore');
  const bin = await import('./desktop/trashStore');
  return { ...users, icons, pins, bin };
}

beforeEach(() => {
  local = new FakeStorage();
  session = new FakeStorage();
  vi.stubGlobal('localStorage', local);
  vi.stubGlobal('sessionStorage', session);
  vi.stubGlobal('window', { addEventListener: (type: string, fn: typeof otherTab) => { if (type === 'storage') otherTab = fn; } });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('accounts', () => {
  it('starts as a guest with nobody else on the computer', async () => {
    const os = await visit();
    expect(os.currentUser()).toBe(os.GUEST);
    expect(os.getAccounts()).toEqual([]);
  });

  it('remembers a new account and who was here last', async () => {
    const os = await visit();
    os.signIn(os.accountFor('  Anna   Maria ', 'goat')!);
    expect(saved('accounts')).toEqual([{ name: 'Anna Maria', picture: 'goat' }]);
    expect(saved('user')).toBe('anna maria');

    const later = await visit();
    expect(later.currentUser()).toEqual({ id: 'anna maria', name: 'Anna Maria', picture: 'goat' });
    later.signIn(later.GUEST);
    expect((await visit()).currentUser().name).toBe('Guest');
  });

  it('gives the same account for the same name, and the guest for "guest"', async () => {
    const os = await visit();
    const anna = os.accountFor('Anna', 'goat');
    expect(os.accountFor('ANNA', 'cat')).toBe(anna);
    expect(os.accountFor('guest', 'cat')).toBe(os.GUEST);
    expect(os.getAccounts()).toHaveLength(1);
  });

  it('wants a name, and stops at five accounts', async () => {
    const os = await visit();
    expect(os.accountFor('   ', 'goat')).toBeNull();
    for (const name of ['A', 'B', 'C', 'D', 'E']) expect(os.accountFor(name, 'goat')?.name).toBe(name);
    expect(os.accountFor('F', 'goat')).toBeNull();
    expect(os.accountFor('b', 'goat')?.name).toBe('B');
  });

  it('cuts a long name without breaking a letter', async () => {
    const os = await visit();
    expect(os.tidyName('x'.repeat(40))).toHaveLength(os.MAX_NAME);
    expect(os.tidyName('🐐'.repeat(40))).toBe('🐐'.repeat(os.MAX_NAME));
  });

  it('survives anything found in the browser', async () => {
    for (const junk of ['not json', '"text"', '{"a":1}', '[null,3,{"name":5}]']) {
      local.setItem('dmos.v1.accounts', junk);
      expect((await visit()).getAccounts()).toEqual([]);
    }
    local.setItem('dmos.v1.accounts', JSON.stringify([{ name: 'Zed', picture: '../x' }, { name: 'zed' }, { name: 'Guest' }]));
    local.setItem('dmos.v1.user', '"nobody"');
    const os = await visit();
    expect(os.getAccounts()).toEqual([{ id: 'zed', name: 'Zed', picture: os.PICTURES[0] }]);
    expect(os.currentUser()).toBe(os.GUEST);
  });

  it('hears about accounts from another tab', async () => {
    const os = await visit();
    os.signIn(os.accountFor('Anna', 'goat')!);
    local.setItem('dmos.v1.accounts', JSON.stringify([{ name: 'Ben', picture: 'cat' }]));
    otherTab({ key: 'dmos.v1.accounts' });
    expect(os.getAccounts().map((a) => a.name)).toEqual(['Ben']);
    expect(os.currentUser()).toBe(os.GUEST);
  });

  it('forgets an account completely, whichever tab removes it', async () => {
    const here = await visit();
    const anna = here.accountFor('Anna', 'goat')!;
    local.setItem('dmos.v1.user', '"anna"'); // another tab signed in last
    here.removeAccount('anna');
    expect([...local.map.keys()]).toEqual(['dmos.version']);

    const os = await visit();
    os.signIn(os.accountFor(anna.name, 'goat')!);
    os.bin.trash('resume');
    local.setItem('dmos.v1.accounts', 'null');
    otherTab({ key: 'dmos.v1.accounts' });
    expect([...session.map.keys()]).toEqual([]);
  });
});

describe('a desktop of your own', () => {
  it("keeps an account's icons and pinned programs in the browser, and a guest's only in the tab", async () => {
    const os = await visit();
    os.icons.setPos('paint', { col: 4, row: 4 });
    os.signIn(os.accountFor('Anna', 'goat')!);
    expect(os.icons.getLayout()).toEqual({});
    os.icons.setPos('paint', { col: 2, row: 1 });
    os.pins.pin('paint');
    os.signIn(os.GUEST);
    expect(os.icons.getLayout()).toEqual({ paint: { col: 4, row: 4 } });
    expect(os.pins.getPins()).toEqual(['explorer']);

    session.map.clear(); // a new tab
    const later = await visit();
    expect(later.icons.getLayout()).toEqual({});
    later.signIn(later.getAccounts()[0]);
    expect(later.icons.getLayout()).toEqual({ paint: { col: 2, row: 1 } });
    expect(later.pins.getPins()).toEqual(['explorer', 'paint']);
  });

  it('empties the Recycle Bin back onto the desktop on the next visit, for accounts too', async () => {
    const os = await visit();
    os.signIn(os.accountFor('Anna', 'goat')!);
    os.bin.trash('resume');
    expect(os.bin.getTrash()).toEqual(['resume']);
    expect((await visit()).bin.getTrash()).toEqual(['resume']); // the same tab, reloaded
    session.map.clear();
    expect((await visit()).bin.getTrash()).toEqual([]);
  });

  it('takes over what the same person changes in another tab', async () => {
    const os = await visit();
    os.signIn(os.accountFor('Anna', 'goat')!);
    local.setItem('dmos.v1.quicklaunch.anna', '["explorer","paint"]');
    otherTab({ key: 'dmos.v1.quicklaunch.anna' });
    os.pins.pin('notepad');
    expect(saved('quicklaunch.anna')).toEqual(['explorer', 'paint', 'notepad']);
  });

  it('stays as it was for a guest who logs off and on, even when nothing can be saved', async () => {
    const blocked = () => { throw new Error('blocked'); };
    Object.assign(session, { getItem: blocked, setItem: blocked });
    const os = await visit();
    os.pins.pin('paint');
    os.signIn(os.GUEST);
    expect(os.pins.getPins()).toEqual(['explorer', 'paint']);
  });

  it('leaves nothing behind when an account is removed', async () => {
    const os = await visit();
    os.signIn(os.accountFor('Anna', 'goat')!);
    os.icons.setPos('paint', { col: 2, row: 1 });
    os.pins.pin('paint');
    os.bin.trash('resume');
    local.setItem('dmos.v1.session', JSON.stringify({ user: 'anna', windows: [] }));
    os.removeAccount('anna');
    expect(os.currentUser()).toBe(os.GUEST);
    expect([...local.map.keys()]).toEqual(['dmos.version']);
    os.signIn(os.accountFor('Anna', 'cat')!);
    expect(os.bin.getTrash()).toEqual([]);
  });
});
