// Entry (§0.5): eager BootChooser; OSShell is React.lazy behind the choice. Deep links:
//   /os/?boot=desktop → boot→login→desktop     /os/?boot=game → desktop with the games folder, login skipped
//   /os/?boot=resume  → classic site           /os/?boot=chooser → always show the chooser
// With "skip intro" saved, dmos.v1.lastBoot auto-routes to the DESKTOP (never into a game, even if
// 'game' was the saved choice) — the chooser link clears it.
import { Component, StrictMode, Suspense, lazy, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/chooser.css';
import { BootChooser, type BootMode } from './os/boot/BootChooser';
import { reloadOnceForMissingChunk } from './os/staleRelease';
import { storage } from './os/storage';

reloadOnceForMissingChunk(window);

const OSShell = lazy(() => import('./os/shell/OSShell'));

interface Launch {
  entry: 'boot' | 'desktop';
  bootApp?: string;
}

const launchFor = (mode: 'desktop' | 'game'): Launch =>
  mode === 'game' ? { entry: 'desktop', bootApp: 'games' } : { entry: 'boot' };

function initialLaunch(): Launch | null {
  const params = new URLSearchParams(window.location.search);
  // ?open=bighill lands on the desktop with that program in front; an unknown name is just the desktop
  const open = params.get('open');
  if (open) return { entry: 'desktop', bootApp: open };
  const boot = params.get('boot');
  if (boot === 'resume') {
    window.location.replace('/');
    return null;
  }
  if (boot === 'desktop' || boot === 'game') return launchFor(boot);
  if (boot === 'chooser') {
    storage.setLastBoot(null);
    return null;
  }
  const last = storage.getLastBoot(); // skip-intro (§10.3)
  if (last === 'resume') {
    window.location.replace('/');
    return null;
  }
  // A remembered choice never auto-launches a game: skip-intro lands on the desktop, whatever was
  // saved. Straight to the games stays deliberate: the chooser's card, or ?boot=game.
  if (last === 'desktop' || last === 'game') return launchFor('desktop');
  return null;
}

function StartingFallback() {
  return (
    <div style={{ display: 'grid', placeItems: 'center', minHeight: '100dvh', fontSize: 15, color: '#a9b8dc' }}>
      Starting DominikOS…
    </div>
  );
}

// If the reload did not help, say so instead of leaving an empty page.
class LoadFailure extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="chooser" role="alert">
        <main>
          <h1>DominikOS could not load</h1>
          <p className="chooser__tag">A newer version may have just been published. Reload to get it.</p>
          <div className="chooser__options">
            <button type="button" className="chooser__opt chooser__opt--primary" onClick={() => window.location.reload()}>
              Reload DominikOS
            </button>
            <a className="chooser__opt" href="/">Open the portfolio website</a>
          </div>
        </main>
      </div>
    );
  }
}

// The portfolio opens inside DM Explorer, and its button leads here again. A second desktop inside the
// first would share its saves, so it only says what is going on.
function insideItself(): boolean {
  try {
    return window.parent !== window && window.parent.location.pathname.startsWith('/os');
  } catch {
    return false;
  }
}

function AlreadyRunning() {
  return (
    <div className="chooser" role="alert">
      <main>
        <h1>DominikOS is already running</h1>
        <p className="chooser__tag">You are inside it right now.</p>
        <div className="chooser__options">
          <button type="button" className="chooser__opt chooser__opt--primary" onClick={() => window.history.back()}>
            Go back
          </button>
        </div>
      </main>
    </div>
  );
}

function Root() {
  const [launch, setLaunch] = useState<Launch | null>(initialLaunch);

  if (!launch) {
    return (
      <BootChooser
        onChoose={(mode: BootMode) => {
          if (mode !== 'resume') setLaunch(launchFor(mode));
        }}
      />
    );
  }
  return (
    <Suspense fallback={<StartingFallback />}>
      <OSShell entry={launch.entry} bootApp={launch.bootApp} />
    </Suspense>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LoadFailure>
      {insideItself() ? <AlreadyRunning /> : <Root />}
    </LoadFailure>
  </StrictMode>,
);
