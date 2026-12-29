// Full-screen app launcher (§10.4): 44px+ rows, Shut Down, Exit to classic site.
import { AppRegistry } from '../registry';
import { useOSStore } from '../store/osStore';
import { storage } from '../storage';
import { useTrash } from '../desktop/trashStore';
import { fullscreenElement, requestOSFullscreen, useFullscreen } from '../hooks/useFullscreen';
import { useSaver } from '../screensaver/store';
import { pictureUrl, useUser } from '../users';

interface Props {
  onClose: () => void;
  onLogOff: () => void;
  onShutDown: () => void;
}

export function MobileStartLauncher({ onClose, onLogOff, onShutDown }: Props) {
  const trash = useTrash();
  const user = useUser();
  const { isFullscreen } = useFullscreen();
  const supported = document.fullscreenEnabled || !!(document as Document & { webkitFullscreenEnabled?: boolean }).webkitFullscreenEnabled;
  const apps = Object.values(AppRegistry)
    .filter((a) => (a.startMenu?.show || a.desktop?.show) && a.id !== 'game1' && !trash.includes(a.id))
    .sort((a, b) => (a.desktop?.order ?? 50) - (b.desktop?.order ?? 50));

  return (
    <div className="mlauncher" role="dialog" aria-modal="true" aria-label="All apps">
      <header className="mlauncher__head">
        <img src={pictureUrl(user)} alt="" />
        <span>{user.name}</span>
        <button type="button" onClick={onClose} aria-label="Close the launcher">✕</button>
      </header>
      <div className="mlauncher__list">
        {apps.map((a) => (
          <button
            key={a.id}
            type="button"
            onClick={(e) => {
              useOSStore.getState().open(a.id, { trigger: e.currentTarget });
              onClose();
            }}
          >
            <img src={a.icon} alt="" />
            <span>{a.desktop?.label ?? a.title}</span>
          </button>
        ))}
        <button
          type="button"
          onClick={() => {
            useSaver.getState().openDialog();
            onClose();
          }}
        >
          <img src="/os/icons/display.svg" alt="" />
          <span>Display Properties</span>
        </button>
      </div>
      <footer className="mlauncher__foot">
        {supported && <button type="button" onClick={() => {
          if (isFullscreen || fullscreenElement()) document.exitFullscreen?.();
          else requestOSFullscreen();
          onClose();
        }}>{isFullscreen ? 'Exit full screen' : 'Full screen'}</button>}
        <button type="button" onClick={onLogOff}>Log Off</button>
        <button type="button" onClick={onShutDown}>Shut Down</button>
        <a href="/">Exit to the portfolio website</a>
        <a
          href="/os/?boot=chooser"
          onClick={() => storage.setLastBoot(null)}
        >
          Start screen
        </a>
      </footer>
    </div>
  );
}
