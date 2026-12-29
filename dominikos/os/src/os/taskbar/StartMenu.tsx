// Two-column XP-style Start menu, layout per §7.10: left = Explorer, Notepad, Contact;
// right = My Documents (Résumé, Skills, Testimonials), My Projects, Games, Experience.
// Footer: Log Off (→ login) / Turn Off Computer (→ shutdown FSM). Also carries the §11.5
// escape hatches (classic accessible site, boot chooser).
import { useEffect, useRef, useState } from 'react';
import { byCategory, byId } from '../registry';
import { useOSStore } from '../store/osStore';
import { storage } from '../storage';
import { useTrash } from '../desktop/trashStore';
import { ContextMenu, type CtxMenuState } from '../desktop/ContextMenu';
import { isPinned, pin, unpin } from './quickLaunchStore';
import { useSaver } from '../screensaver/store';
import { pictureUrl, useUser } from '../users';

const RIGHT_DOC_IDS = ['resume', 'skills', 'testimonials'];
const RIGHT_PLACE_IDS = ['my-projects', 'games', 'experience', 'my-computer'];

interface Props {
  onClose: () => void;
  onLogOff: () => void;
  onShutDown: () => void;
}

/** The games list is longer than the room beside its row, so it moves up until it ends where the menu ends. */
const endAboveTaskbar = (list: HTMLDivElement | null) => {
  if (!list) return;
  const below = list.getBoundingClientRect().bottom - list.closest('.start-menu')!.getBoundingClientRect().bottom;
  if (below > 0) list.style.top = `${list.offsetTop - below}px`;
};

export function StartMenu({ onClose, onLogOff, onShutDown }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const trash = useTrash();
  const user = useUser();
  const [menu, setMenu] = useState<CtxMenuState | null>(null);
  const [gamesOpen, setGamesOpen] = useState(false);

  const gameApps = byCategory('games')
    .filter((a) => a.startMenu?.show && a.startMenu?.group === 'Games' && !trash.includes(a.id))
    .sort((a, b) => a.title.localeCompare(b.title));

  useEffect(() => {
    const away = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (!ref.current?.contains(t) && !t.closest('.start-btn, .ctx-menu')) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation(); // Esc puts the menu away, not the window behind it
        if (gamesOpen) { setGamesOpen(false); return; }
        onClose();
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const items = Array.from(ref.current?.querySelectorAll<HTMLElement>('button, a') ?? []);
        const idx = items.indexOf(document.activeElement as HTMLElement);
        const next = e.key === 'ArrowDown' ? Math.min(items.length - 1, idx + 1) : Math.max(0, idx - 1);
        items[next]?.focus();
        e.preventDefault();
      }
    };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', away, true);
      document.removeEventListener('keydown', key);
    };
  }, [onClose, gamesOpen]);

  useEffect(() => { ref.current?.querySelector('button')?.focus(); }, []);

  const launch = (id: string) => (e: React.MouseEvent<HTMLButtonElement>) => {
    useOSStore.getState().open(id, { trigger: e.currentTarget });
    onClose();
  };

  const item = (id: string, subtitle?: string) => {
    const app = byId(id);
    if (!app || trash.includes(id)) return null;
    return (
      <button key={id} type="button" className="start-menu__item" role="menuitem" onClick={launch(id)}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenu({ x: e.clientX, y: e.clientY, items: [
            { label: 'Open', bold: true, onPick: () => useOSStore.getState().open(id) },
            { label: isPinned(id) ? 'Remove from taskbar' : 'Add to taskbar', onPick: () => isPinned(id) ? unpin(id) : pin(id) },
          ] });
        }}>
        <img src={app.icon} alt="" draggable={false} />
        <span>
          {app.title}
          {subtitle && <small>{subtitle}</small>}
        </span>
      </button>
    );
  };

  return (
    <div ref={ref} className="start-menu" role="menu" aria-label="Start menu">
      <div className="start-menu__header">
        <img src={pictureUrl(user)} alt="" />
        <span>{user.name}</span>
      </div>
      <div className="start-menu__accent" />
      <div className="start-menu__cols">
        <div className="start-menu__left">
          {item('explorer', 'Browse the portfolio website')}
          {item('ampdeck', 'Music player & visualiser')}
          {item('disktidy', 'Tidy drive C:')}
          {item('notepad', 'readme.txt')}
          {item('contact', 'Say hello')}
          {item('cmd', 'Type a command')}
          <div className="start-menu__spacer" />
          <div className="start-menu__sep" />
          <button
            type="button"
            className="start-menu__item"
            role="menuitem"
            onClick={() => {
              window.location.href = '/';
            }}
          >
            <img src="/os/icons/ie-doc.svg" alt="" />
            <span>
              Classic accessible site
              <small>dominikmachowiak.com</small>
            </span>
          </button>
          <button
            type="button"
            className="start-menu__item"
            role="menuitem"
            onClick={() => {
              storage.setLastBoot(null);
              window.location.href = '/os/?boot=chooser';
            }}
          >
            <img src="/os/ui/start-flag.svg" alt="" />
            <span>
              Start screen
              <small>Choose desktop / résumé / game</small>
            </span>
          </button>
        </div>
        <div className="start-menu__right">
          {RIGHT_DOC_IDS.map((id) => item(id))}
          <div className="start-menu__sep" />
          {RIGHT_PLACE_IDS.map((id) => {
            if (id !== 'games') return item(id);
            const app = byId('games');
            if (!app || trash.includes('games')) return null;
            return (
              <div
                key="games"
                className="start-menu__subwrap"
                onMouseEnter={() => setGamesOpen(true)}
                onMouseLeave={() => setGamesOpen(false)}
              >
                <button
                  type="button"
                  className="start-menu__item start-menu__item--sub"
                  role="menuitem"
                  aria-haspopup="menu"
                  aria-expanded={gamesOpen}
                  onClick={launch('games')}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowRight') {
                      e.preventDefault();
                      const row = e.currentTarget;
                      setGamesOpen(true);
                      requestAnimationFrame(() => row.parentElement?.querySelector<HTMLElement>('.start-menu__submenu button')?.focus());
                    }
                    if (e.key === 'ArrowLeft') { setGamesOpen(false); e.preventDefault(); }
                  }}
                >
                  <img src={app.icon} alt="" draggable={false} />
                  <span>{app.title}</span>
                  <span className="start-menu__caret" aria-hidden="true">▸</span>
                </button>
                {gamesOpen && gameApps.length > 0 && (
                  <div
                    ref={endAboveTaskbar}
                    className="start-menu__submenu"
                    role="menu"
                    aria-label="Games"
                    onKeyDown={(e) => {
                      if (e.key !== 'ArrowLeft') return;
                      e.preventDefault();
                      e.currentTarget.parentElement?.querySelector<HTMLElement>('.start-menu__item--sub')?.focus();
                      setGamesOpen(false);
                    }}
                  >
                    {gameApps.map((g) => item(g.id))}
                  </div>
                )}
              </div>
            );
          })}
          <div className="start-menu__sep" />
          <button type="button" className="start-menu__item" role="menuitem"
            onClick={() => {
              useSaver.getState().openDialog(document.querySelector<HTMLElement>('.start-btn'));
              onClose();
            }}>
            <img src="/os/icons/display.svg" alt="" draggable={false} />
            <span>Display Properties</span>
          </button>
          {item('run')}
        </div>
      </div>
      <ContextMenu menu={menu} onClose={() => setMenu(null)} />
      <div className="start-menu__footer">
        <button type="button" onClick={onLogOff}>
          <svg viewBox="0 0 18 18" aria-hidden="true">
            <circle cx="9" cy="9" r="7.4" fill="#ffb636" stroke="#fff" strokeWidth="1.2" />
            <path d="M9 5.4v4.2M6.6 11.5h4.8" stroke="#7a4c00" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          Log Off
        </button>
        <button type="button" onClick={onShutDown}>
          <svg viewBox="0 0 18 18" aria-hidden="true">
            <circle cx="9" cy="9" r="7.4" fill="#d24a3a" stroke="#fff" strokeWidth="1.2" />
            <path d="M9 4.6v4.4" stroke="#fff" strokeWidth="1.7" strokeLinecap="round" />
            <path d="M5.8 6.4a4.6 4.6 0 106.4 0" stroke="#fff" strokeWidth="1.5" fill="none" strokeLinecap="round" />
          </svg>
          Turn Off Computer
        </button>
      </div>
    </div>
  );
}
