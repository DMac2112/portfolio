// OSShell (§4.4): SystemContext + XState session provider + screen router. This module is the
// code-split boundary — BootChooser lazy-imports it, so XP.css + the window manager never load
// on the chooser. Also owns §0.6 session persistence (desktop layout only; games NEVER
// auto-reopen) and the ?boot=game seed (open game1, login skipped).
import 'xp.css';
import '../../styles/tokens.css';
import '../../styles/globals.css';
import '../../styles/touch.css';
import { Suspense, lazy, useEffect, useRef } from 'react';
import { useMachine } from '@xstate/react';
import { sessionMachine, type SessionInput } from '../machines/sessionMachine';
import { SystemProvider, useSystem } from '../context/SystemContext';
import { useOSStore } from '../store/osStore';
import { byId } from '../registry';
import { isFreeFloat, isTouchPrimary } from '../env';
import { storage, type Prefs } from '../storage';
import { GUEST, currentUser, useUser } from '../users';
import { dropSecondClick } from '../secondClick';
import { sound } from '../sound';
import { BootScreen } from '../boot/BootScreen';
import { LoginScreen } from '../boot/LoginScreen';
import { ShutdownScreen } from '../boot/ShutdownScreen';

// §10.6 tree split: phones tapping "Enter the Desktop" must NOT download the desktop-only
// window manager (drag/resize/snap). Desktop and MobileShell are separate lazy chunks picked
// by capability at session start.
const Desktop = lazy(() => import('./Desktop').then((m) => ({ default: m.Desktop })));
const MobileShell = lazy(() => import('../mobile/MobileShell'));
const ScreensaverHost = lazy(() => import('../screensaver/ScreensaverHost'));

/** Kinds that rehydrate from a saved session. iframe/react (games, Explorer) never do (§0.6). */
const REHYDRATE_KINDS = new Set([
  'document', 'folder', 'timeline', 'contact', 'notepad', 'imageview', 'pdf', 'mycomputer', 'recyclebin',
]);

function rehydrateSession(): void {
  const saved = storage.getSession();
  if (!saved || (saved.user ?? GUEST.id) !== currentUser().id) return;
  const s = useOSStore.getState();
  for (const w of [...saved.windows].sort((a, b) => a.z - b.z)) {
    const m = byId(w.appId);
    if (!m || !REHYDRATE_KINDS.has(m.kind)) continue;
    const id = s.open(w.appId, { rect: w.rect });
    if (id && w.state !== 'normal') s.setState(id, w.state);
  }
}

function Shell({ entry, bootApp }: SessionInput) {
  const [state, send] = useMachine(sessionMachine, { input: { entry, bootApp } });
  const { prefs } = useSystem();
  const seeded = useRef(false);
  const user = useUser();
  const deskOf = useRef(user.id); // whose desktop is open

  const press = (type: 'LOGIN' | 'LOGOFF' | 'SHUTDOWN' | 'RESTART') => {
    dropSecondClick();
    send({ type });
  };

  // First desktop entry: rehydrate saved layout (desktop mode only), then the deep-linked game on top.
  useEffect(() => {
    if (!state.matches('desktop') || seeded.current) return;
    seeded.current = true;
    if (isFreeFloat()) rehydrateSession();
    // confirmed: the visitor picked the game on the chooser a moment ago, so don't ask again.
    if (bootApp) useOSStore.getState().open(bootApp, { maximized: isTouchPrimary(), confirmed: true });
  }, [state, bootApp]);

  // Persist the desktop layout (§0.6) — debounced, desktop mode only.
  useEffect(() => {
    let t = 0;
    const unsub = useOSStore.subscribe((s) => {
      if (!isFreeFloat()) return;
      window.clearTimeout(t);
      t = window.setTimeout(() => {
        storage.setSession({
          user: currentUser().id,
          windows: s.order.map((id) => {
            const w = s.windows[id];
            return { appId: w.appId, rect: w.rect, z: w.z, state: w.state };
          }),
        });
      }, 400);
    });
    return () => {
      window.clearTimeout(t);
      unsub();
    };
  }, []);

  const shutDown = () => {
    if (!prefs.muted) sound.shutdown();
    useOSStore.getState().closeAll();
    press('SHUTDOWN');
  };
  const logOff = () => {
    useOSStore.getState().closeAll();
    window.dispatchEvent(new Event('dmos:logoff')); // what was typed goes with the visitor
    press('LOGOFF');
  };

  // The account was removed in another tab: its desktop closes here too.
  useEffect(() => {
    if (state.matches('desktop') && user.id !== deskOf.current) logOff();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.id]);

  if (state.matches('boot')) return <BootScreen onDone={() => send({ type: 'BOOT_DONE' })} />;
  if (state.matches('login')) {
    return <LoginScreen onLogin={() => { deskOf.current = currentUser().id; press('LOGIN'); }} onShutDown={shutDown} />;
  }
  if (state.matches('shutdown')) return <ShutdownScreen onRestart={() => press('RESTART')} />;
  const Shell = isFreeFloat() ? Desktop : MobileShell;
  return (
    <Suspense fallback={<div className="app-loading" style={{ height: '100dvh' }}>Loading the desktop…</div>}>
      <Shell onLogOff={logOff} onShutDown={shutDown} />
      {/* its own boundary: the desktop never waits for it */}
      <Suspense fallback={null}>
        <ScreensaverHost />
      </Suspense>
    </Suspense>
  );
}

export interface OSShellProps extends SessionInput {
  initialPrefs?: Partial<Prefs>;
}

export default function OSShell({ entry, bootApp, initialPrefs }: OSShellProps) {
  return (
    <div className="os-root">
      <SystemProvider initialPrefs={initialPrefs}>
        <Shell entry={entry} bootApp={bootApp} />
      </SystemProvider>
    </div>
  );
}
