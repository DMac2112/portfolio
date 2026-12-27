// The line under your own name. Type one, or take one of three ready ones. Kept on this device.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { READY_STATUSES, STATUS_MAX, cleanStatus, loadStatus, saveStatus } from './nudge';

export function StatusLine() {
  const [status, setStatus] = useState(() => loadStatus());
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const toggle = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLFormElement>(null);

  const shut = () => {
    setOpen(false);
    toggle.current?.focus();
  };
  const choose = (text: string) => {
    const line = cleanStatus(text);
    setStatus(line);
    saveStatus(line);
    shut();
  };

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!panel.current?.contains(t) && !toggle.current?.contains(t)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation(); // only the little panel closes, not the window
      shut();
    };
    document.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', esc, true);
    return () => {
      document.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', esc, true);
    };
  }, [open]);

  return (
    <>
      <button
        ref={toggle}
        type="button"
        className={status ? 'dialtone__statusline' : 'dialtone__statusline is-empty'}
        aria-expanded={open}
        aria-label={status ? `Your status line: ${status}. Change it` : 'Write a status line'}
        title={status || undefined}
        onClick={() => { setDraft(status); setOpen((o) => !o); }}
      >
        <span>{status || 'Write a status line...'}</span>
      </button>
      {open && (
        <form ref={panel} className="dialtone__statuspanel" onSubmit={(e: FormEvent) => { e.preventDefault(); choose(draft); }}>
          <div className="dialtone__statusrow">
            <input autoFocus value={draft} maxLength={STATUS_MAX} aria-label="Status line" placeholder="What are you up to?" onChange={(e) => setDraft(e.target.value)} />
            <button type="submit" className="dialtone__btn dialtone__btn--green">Set</button>
          </div>
          {READY_STATUSES.map((line) => (
            <button key={line} type="button" className="dialtone__ready" onClick={() => choose(line)}>{line}</button>
          ))}
          {status && <button type="button" className="dialtone__ready dialtone__ready--clear" onClick={() => choose('')}>Clear my status line</button>}
        </form>
      )}
    </>
  );
}
