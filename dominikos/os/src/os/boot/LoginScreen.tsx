// Sign-in (§5.7): the blue split screen, with everybody who has an account in this browser, a guest, and room for
// one more name. The click that signs in also unlocks WebAudio for the logon chime (sound stays opt-in).
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useSystem } from '../context/SystemContext';
import { dropSecondClick } from '../secondClick';
import { sound } from '../sound';
import {
  GUEST, MAX_ACCOUNTS, MAX_NAME, PICTURES,
  accountFor, currentUser, getAccounts, pictureUrl, removeAccount, signIn, tidyName, useAccounts, type Picture, type User,
} from '../users';

interface Props {
  onLogin: () => void;
  onShutDown: () => void;
}

const FULL = 'This computer is full. Remove one first.';

/** A picture nobody here has yet. */
function freePicture(): Picture {
  const free = PICTURES.filter((p) => !getAccounts().some((a) => a.picture === p));
  return free[Math.floor(Math.random() * free.length)];
}

function AddAccount({ onDone, onCancel }: { onDone: (user: User) => void; onCancel: () => void }) {
  const [name, setName] = useState('');
  const [picture, setPicture] = useState(freePicture);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    for (const p of PICTURES) new Image().src = pictureUrl({ picture: p });
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const user = accountFor(name, picture);
    if (user) onDone(user);
    else setProblem(tidyName(name) ? FULL : 'Type a name first, or click Guest.');
  };

  return (
    <form className="login__open login__add" onSubmit={submit} onKeyDown={(e) => { if (e.key === 'Escape') onCancel(); }}>
      <button
        type="button"
        className="login__pic"
        aria-label={`Change picture, now the ${picture}`}
        onClick={() => setPicture(PICTURES[(PICTURES.indexOf(picture) + 1) % PICTURES.length])}
      >
        <img src={pictureUrl({ picture })} alt="" />
        <span aria-hidden="true">Change</span>
      </button>
      <div className="login__ask">
        <label htmlFor="login-name">Type your name</label>
        <div className="login__field">
          <input
            id="login-name"
            type="text"
            autoFocus
            maxLength={MAX_NAME}
            autoComplete="given-name"
            autoCapitalize="words"
            spellCheck={false}
            enterKeyHint="go"
            aria-describedby="login-note"
            aria-invalid={problem !== ''}
            value={name}
            onChange={(e) => { setName(e.target.value); setProblem(''); }}
          />
          <button type="submit" className="login__go" aria-label="Sign in" title="Sign in">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 10h12M10.5 4.5 16 10l-5.5 5.5" /></svg>
          </button>
        </div>
        <p id="login-note" role="status" className={problem && 'is-problem'}>{problem || 'Saved only in this browser.'}</p>
      </div>
    </form>
  );
}

function RemoveQuestion({ user, onRemove, onKeep }: { user: User; onRemove: () => void; onKeep: () => void }) {
  return (
    <div
      className="login__open"
      role="group"
      aria-label={`Remove ${user.name}?`}
      onKeyDown={(e) => { if (e.key === 'Escape') onKeep(); }}
    >
      <img src={pictureUrl(user)} alt="" />
      <div className="login__ask">
        <strong>Remove {user.name}?</strong>
        <div className="login__choice">
          <button type="button" onClick={onRemove}>Remove</button>
          <button type="button" autoFocus onClick={onKeep}>Keep</button>
        </div>
      </div>
    </div>
  );
}

export function LoginScreen({ onLogin, onShutDown }: Props) {
  const { prefs } = useSystem();
  const accounts = useAccounts();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const full = accounts.length >= MAX_ACCOUNTS;

  const focus = (row: string, part = '.login__tile', how?: FocusOptions) =>
    list.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(row)}"] ${part}`)?.focus(how);

  // whoever was here last only has to press Enter; on a short screen the list still opens at the top
  useEffect(() => focus(`user ${currentUser().id}`, undefined, { preventScroll: true }), []);

  const enter = (user: User) => {
    signIn(user);
    if (!prefs.muted) sound.logon();
    onLogin();
  };

  const tile = (picture: ReactNode, name: string, line: string, onClick: () => void, disabled = false) => (
    <button type="button" className="login__tile" disabled={disabled} onClick={onClick}>
      {picture}
      <span>
        <strong>{name}</strong>
        {line && <small>{line}</small>}
      </span>
    </button>
  );

  return (
    <div className="login">
      <div className="login__band login__band--top" />
      <div className="login__center">
        <div className="login__brand">
          <img src="/os/ui/start-flag.svg" alt="" />
          <h1>
            Dominik<i>OS</i>
          </h1>
          <p>To begin, click your user name</p>
        </div>
        <div className="login__divider" aria-hidden="true" />
        <ul ref={list} className="login__list">
          {accounts.map((a) => (
            <li key={a.id} className="login__row" data-row={`user ${a.id}`}>
              {removing === a.id ? (
                <RemoveQuestion
                  user={a}
                  onRemove={() => {
                    dropSecondClick(); // the next name moves up under the pointer
                    flushSync(() => { setRemoving(null); removeAccount(a.id); });
                    focus(`user ${GUEST.id}`);
                  }}
                  onKeep={() => {
                    dropSecondClick();
                    flushSync(() => setRemoving(null));
                    focus(`user ${a.id}`, '.login__remove');
                  }}
                />
              ) : (
                <>
                  {tile(<img src={pictureUrl(a)} alt="" />, a.name, '', () => enter(a))}
                  <button
                    type="button"
                    className="login__remove"
                    aria-label={`Remove ${a.name}`}
                    title={`Remove ${a.name}`}
                    onClick={() => { setAdding(false); setRemoving(a.id); }}
                  >
                    <svg viewBox="0 0 12 12" aria-hidden="true"><path d="m2 2 8 8M10 2l-8 8" /></svg>
                  </button>
                </>
              )}
            </li>
          ))}
          <li className="login__row" data-row={`user ${GUEST.id}`}>
            {tile(<img src={pictureUrl(GUEST)} alt="" />, GUEST.name, 'Just looking around', () => enter(GUEST))}
          </li>
          <li className="login__row" data-row="add">
            {adding ? (
              <AddAccount
                onDone={enter}
                onCancel={() => {
                  flushSync(() => setAdding(false));
                  focus('add');
                }}
              />
            ) : tile(
              <svg className="login__plus" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>,
              'Add account',
              full ? FULL : 'Type your name, no password',
              // at once, inside the tap: phones only bring up the keyboard for a field focused right then
              () => flushSync(() => { setRemoving(null); setAdding(true); }),
              full,
            )}
          </li>
        </ul>
      </div>
      <div className="login__band login__band--bottom">
        <button type="button" className="login__off" onClick={onShutDown}>
          <i>⏻</i> Turn off computer
        </button>
        <span className="login__hint">No passwords here: it's a portfolio.</span>
      </div>
    </div>
  );
}
