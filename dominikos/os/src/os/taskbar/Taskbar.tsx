import { useState } from 'react';
import { useOSStore } from '../store/osStore';
import { ContextMenu, type CtxMenuItem, type CtxMenuState } from '../desktop/ContextMenu';
import { StartButton } from './StartButton';
import { StartMenu } from './StartMenu';
import { QuickLaunch } from './QuickLaunch';
import { TaskButtons } from './TaskButtons';
import { SystemTray } from './SystemTray';

interface Props {
  onLogOff: () => void;
  onShutDown: () => void;
  startOpen: boolean;
  setStartOpen: (v: boolean | ((p: boolean) => boolean)) => void;
}

/** Right-click: the window's own commands on its button, and Task Manager anywhere. */
function taskbarItems(target: HTMLElement): CtxMenuItem[] {
  const s = useOSStore.getState();
  const id = target.closest<HTMLElement>('[data-taskbtn]')?.dataset.taskbtn;
  const w = id ? s.windows[id] : undefined;
  const own: CtxMenuItem[] = id && w ? [
    w.state === 'minimized'
      ? { label: 'Restore', onPick: () => { s.setState(id, 'normal'); s.focus(id); } }
      : { label: 'Minimize', onPick: () => s.setState(id, 'minimized') },
    { label: 'Close', bold: true, onPick: () => s.close(id) },
    { separator: true, label: '' },
  ] : [];
  return [
    ...own,
    {
      label: 'Show the Desktop',
      onPick: () => {
        for (const other of useOSStore.getState().order) useOSStore.getState().setState(other, 'minimized');
      },
    },
    { label: 'Task Manager', onPick: () => useOSStore.getState().open('taskmgr') },
  ];
}

export function Taskbar({ onLogOff, onShutDown, startOpen, setStartOpen }: Props) {
  const [menu, setMenu] = useState<CtxMenuState | null>(null);
  return (
    <>
      {startOpen && (
        <StartMenu onClose={() => setStartOpen(false)} onLogOff={onLogOff} onShutDown={onShutDown} />
      )}
      <nav
        className="taskbar"
        aria-label="Taskbar and Start menu"
        onContextMenu={(e) => {
          if (e.defaultPrevented) return; // quick launch and the clock have their own
          e.preventDefault();
          setMenu({ x: e.clientX, y: e.clientY, items: taskbarItems(e.target as HTMLElement) });
        }}
      >
        <StartButton open={startOpen} onToggle={() => setStartOpen((p) => !p)} />
        <QuickLaunch />
        <div className="taskbar__divider" />
        <TaskButtons />
        <SystemTray />
      </nav>
      <ContextMenu menu={menu} onClose={() => setMenu(null)} />
    </>
  );
}

/** Local state helper so Desktop owns whether Start is open (keyboard map needs it too). */
export function useStartMenuState() {
  return useState(false);
}
