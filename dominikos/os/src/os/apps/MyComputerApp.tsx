// My Computer (§7.9): fake drives that open real folders + Disk Tidy on C: + "About this PC".
import { useState } from 'react';
import { ContextMenu, type CtxMenuState } from '../desktop/ContextMenu';
import { useOSStore } from '../store/osStore';
import type { AppProps } from '../types';

export default function MyComputerApp(_props: AppProps) {
  const [menu, setMenu] = useState<CtxMenuState | null>(null);
  const open = (id: string) => (e: React.MouseEvent<HTMLButtonElement>) =>
    useOSStore.getState().open(id, { trigger: e.currentTarget });
  return (
    <div className="mycomputer">
      <button
        type="button"
        className="mycomputer__drive"
        onDoubleClick={open('my-projects')}
        onClick={open('my-projects')}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenu({
            x: e.clientX,
            y: e.clientY,
            items: [
              { label: 'Open', bold: true, onPick: () => useOSStore.getState().open('my-projects') },
              { separator: true, label: '' },
              { label: 'Tidy Drive (Disk Tidy)', onPick: () => useOSStore.getState().open('disktidy') },
            ],
          });
        }}
      >
        <img src="/os/icons/folder-projects.svg" alt="" />
        <span>
          <strong>Local Disk (C:) — My Projects</strong>
          <br />
          Live client sites and works in progress (right-click to Tidy)
        </span>
      </button>
      <button type="button" className="mycomputer__drive" onDoubleClick={open('games')} onClick={open('games')}>
        <img src="/os/icons/folder-games.svg" alt="" />
        <span>
          <strong>CD Drive (D:) — Games</strong>
          <br />
          Playable portfolio experiments
        </span>
      </button>
      <button type="button" className="mycomputer__drive" onDoubleClick={open('disktidy')} onClick={open('disktidy')}>
        <img src="/os/icons/disktidy.svg" alt="" />
        <span>
          <strong>Disk Tidy — Drive C: Maintenance</strong>
          <br />
          Inspect and tidy fragmented clusters on Local Disk (C:)
        </span>
      </button>
      <div className="mycomputer__about">
        <strong>About this PC</strong>
        <br />
        DominikOS — running on React 18 + Vite + TypeScript (strict), Zustand + XState,
        with XP.css for in-window controls. Window manager, taskbar and boot flow are custom.
      </div>
      <ContextMenu menu={menu} onClose={() => setMenu(null)} />
    </div>
  );
}
