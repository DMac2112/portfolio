import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import Dominikraft from '../src/os/games/dominikraft/Dominikraft';
import { useUser } from '../src/os/users';
import { usePageVisible } from '../src/os/hooks/usePageVisible';
import './play.css';

const touch = matchMedia('(pointer: coarse)').matches;
// "Quit" goes back to the desktop, with the game's window open.
const quit = () => { window.location.href = '/os/?open=dominikraft'; };

// No pinch, no double-tap zoom, no long-press menu. (iPhone Safari ignores user-scalable=no, so the gesture is stopped here.)
for (const type of ['gesturestart', 'gesturechange', 'contextmenu', 'dblclick']) {
  document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
}

function Page() {
  const user = useUser();
  const visible = usePageVisible();
  // Sound is the game's own option here; there is no desktop to mute it.
  const [muted] = useState(false);
  return <Dominikraft alone active={visible} touch={touch} muted={muted} who={{ id: user.id, name: user.name }} onQuit={quit} />;
}

createRoot(document.getElementById('root')!).render(<StrictMode><Page /></StrictMode>);
