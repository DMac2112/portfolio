import { lazy, Suspense, useRef, useState } from 'react';
import { useSystem } from '../context/SystemContext';
import { useNowPlaying } from '../nowPlaying';
import { useOSStore } from '../store/osStore';
import { Clock } from './Clock';
import { FullscreenTray } from './FullscreenTray';

const NetworkStatus = lazy(() => import('../net/NetworkStatus'));
// the connection window counts what was loaded; the browser's usual list of 250 files could fill up
window.performance?.setResourceTimingBufferSize?.(2000);

/** Tray: now-playing indicator + sound toggle + network connection + live clock (§5.5). */
export function SystemTray() {
  const { prefs, setPref } = useSystem();
  const nowPlaying = useNowPlaying();
  const muted = prefs.muted;
  const [net, setNet] = useState(false);
  const [since] = useState(Date.now); // the tray arrives with the desktop
  const netButton = useRef<HTMLButtonElement>(null);
  return (
    <div className="tray">
      {nowPlaying.playing && (
        <button
          type="button"
          aria-label={`Now playing: ${nowPlaying.title}. Open AmpDeck`}
          title={`Playing: ${nowPlaying.title}`}
          onClick={() => useOSStore.getState().open(nowPlaying.appId)}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M6 12.2V4.5l7-1.5v7.5" fill="none" stroke="#ffcf6b" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="4.4" cy="12.2" r="1.9" fill="#ffcf6b" />
            <circle cx="11.4" cy="10.7" r="1.9" fill="#ffcf6b" />
          </svg>
        </button>
      )}
      <FullscreenTray />
      <button
        type="button"
        aria-pressed={muted}
        aria-label={muted ? 'Sound is off — turn on' : 'Sound is on — turn off'}
        title={muted ? 'Sound off' : 'Sound on'}
        onClick={() => setPref('muted', !muted)}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M2 6h3l4-3.5v11L5 10H2z" fill="#fff" />
          {muted ? (
            <path d="M11 6l4 4M15 6l-4 4" stroke="#ffcf6b" strokeWidth="1.6" strokeLinecap="round" />
          ) : (
            <path d="M11 5.5a3.5 3.5 0 010 5M12.6 3.6a6 6 0 010 8.8" stroke="#fff" strokeWidth="1.3" fill="none" strokeLinecap="round" />
          )}
        </svg>
      </button>
      <button
        ref={netButton}
        type="button"
        aria-label="DominikNet connection"
        aria-haspopup="dialog"
        aria-expanded={net}
        title="DominikNet: connected at 56.0 Kbps"
        onClick={() => setNet((v) => !v)}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <rect x="2" y="3" width="7" height="5" rx="1" fill="#cfe0fb" stroke="#fff" strokeWidth=".8" />
          <path d="M5.5 8v2.5" stroke="#fff" strokeWidth="1.2" />
          <rect x="3.5" y="10.5" width="4" height="1.6" fill="#fff" />
          <rect x="9.5" y="7" width="5" height="6.5" rx="1" fill="#cfe0fb" stroke="#fff" strokeWidth=".8" />
        </svg>
      </button>
      <Clock />
      {net && (
        <Suspense fallback={null}>
          <NetworkStatus since={since} opener={netButton} onClose={() => setNet(false)} />
        </Suspense>
      )}
    </div>
  );
}
