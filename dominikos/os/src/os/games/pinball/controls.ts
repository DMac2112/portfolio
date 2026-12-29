import {
  cancelPlunger, chargePlunger, releasePlunger, setFlipper, type GameEvent, type PinballState,
} from './physics';

type Action = 'L' | 'R' | 'plunge';
export function keyAction(key: string): Action | undefined {
  switch (key) {
    case 'ArrowLeft': case 'z': case 'Z': return 'L';
    case 'ArrowRight': case '/': return 'R';
    case ' ': case 'ArrowDown': return 'plunge';
  }
}

export function createControls(s: PinballState) {
  const sources = new Map<number | string, Action>();
  function held(action: Action) {
    for (const value of sources.values()) if (value === action) return true;
    return false;
  }
  function press(id: number | string, action: Action) {
    if (sources.has(id)) return;
    if (typeof id === 'number') {
      let count = 0;
      for (const source of sources.keys()) if (typeof source === 'number') count++;
      if (count >= 2) return;
    }
    sources.set(id, action);
    if (action === 'plunge') chargePlunger(s);
    else setFlipper(s, action, true);
  }
  function release(id: number | string, events: GameEvent[], cancel = false) {
    const action = sources.get(id);
    if (!action) return;
    sources.delete(id);
    if (held(action)) return;
    if (action !== 'plunge') setFlipper(s, action, false);
    else if (cancel) cancelPlunger(s);
    else releasePlunger(s, events);
  }
  function reset() {
    sources.clear();
    setFlipper(s, 'L', false);
    setFlipper(s, 'R', false);
    cancelPlunger(s);
  }
  return { press, release, reset };
}
