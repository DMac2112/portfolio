// The Run box: type a name, get the program. Same names as `start` at the prompt.
import { useState, type FormEvent } from 'react';
import type { AppProps } from '../../types';
import { useOSStore } from '../../store/osStore';
import { resolveApp } from '../cmd/launch';
import './run.css';

let lastTyped = '';
window.addEventListener('dmos:logoff', () => { lastTyped = ''; });

export default function RunApp({ close }: AppProps) {
  const [name, setName] = useState(lastTyped);
  const [missing, setMissing] = useState('');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const typed = name.trim();
    if (!typed) return;
    const appId = resolveApp(typed);
    if (!appId || appId === 'run') return setMissing(typed);
    lastTyped = typed;
    close();
    useOSStore.getState().open(appId);
  };

  return (
    <form className="run" onSubmit={submit} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }}>
      <div className="run__lead">
        <img src="/os/icons/run.svg" alt="" />
        <p>Type the name of a program or folder, and it will be opened for you. Try cmd or taskmgr.</p>
      </div>
      <label className="run__row">
        <span>Open:</span>
        <input
          autoFocus
          value={name}
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          onFocus={(e) => e.target.select()}
          onChange={(e) => { setName(e.target.value); setMissing(''); }}
        />
      </label>
      <p className="run__missing" role="alert">{missing && `Cannot find "${missing}". Check the name and try again.`}</p>
      <div className="run__buttons">
        <button type="submit" disabled={!name.trim()}>OK</button>
        <button type="button" onClick={close}>Cancel</button>
      </div>
    </form>
  );
}
