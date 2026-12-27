import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSystem } from '../context/SystemContext';
import { isFreeFloat, prefersReducedMotion } from '../env';
import { SaverCanvas } from './SaverCanvas';
import { SAVERS } from './savers';
import { WAITS, type SaverId, type Wait } from './settings';
import { useSaver } from './store';
import './screensaver.css';

// where focus goes if whatever opened the dialog is gone (a menu item, say)
const FALLBACK = ['.start-btn', '.desk-icon[tabindex="0"]', '.desk-icon'];

export default function DisplayProperties() {
  const saved = useSaver((s) => s.settings);
  const running = useSaver((s) => !!s.run);
  const [saver, setSaver] = useState<SaverId>(saved.saver);
  const [wait, setWait] = useState<Wait>(saved.wait);
  const { prefs } = useSystem();
  const still = prefs.reducedMotion || prefersReducedMotion();
  const byItself = isFreeFloat();
  const box = useRef<HTMLFormElement>(null);
  const preview = useRef<HTMLButtonElement>(null);
  const wasRunning = useRef(false);

  useEffect(() => {
    const { opener } = useSaver.getState();
    box.current?.querySelector<HTMLInputElement>('input:checked')?.focus();
    return () => {
      // logging off removes the desktop too; then there is nothing to return to
      window.setTimeout(() => {
        const back = opener?.isConnected
          ? opener
          : FALLBACK.map((q) => document.querySelector<HTMLElement>(q)).find(Boolean);
        back?.focus();
      }, 0);
    };
  }, []);

  useEffect(() => {
    if (wasRunning.current && !running) preview.current?.focus();
    wasRunning.current = running;
  }, [running]);

  const close = () => useSaver.getState().closeDialog();
  const apply = (e: React.FormEvent) => {
    e.preventDefault();
    useSaver.getState().choose({ saver, wait });
    close();
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    e.stopPropagation(); // the desktop's shortcuts wait while this is open
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }
    if (e.key !== 'Tab') return;
    const stops = Array.from(box.current?.querySelectorAll<HTMLElement>('button, select, input:checked') ?? []);
    const at = stops.indexOf(document.activeElement as HTMLElement);
    const next = at < 0 ? 0 : (at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length;
    e.preventDefault();
    stops[next]?.focus();
  };

  return createPortal(
    <div
      className="ss-back"
      onPointerDown={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        box.current?.focus();
      }}
    >
      <form
        ref={box}
        className="sysdlg ss-dlg"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ss-title"
        tabIndex={-1}
        onSubmit={apply}
        onKeyDown={onKeyDown}
      >
        <div className="sysdlg__titlebar">
          <span id="ss-title">Display Properties</span>
          <button type="button" className="win__btn win__btn--close" aria-label="Close" onClick={close}>✕</button>
        </div>
        <div className="ss-dlg__body">
          <div className="ss-monitor" aria-hidden="true">
            <div className="ss-monitor__case">
              <div className="ss-monitor__screen">
                {!running && <SaverCanvas key={saver} saver={saver} mini still={still} />}
              </div>
              <span className="ss-monitor__led" />
            </div>
            <div className="ss-monitor__neck" />
            <div className="ss-monitor__foot" />
          </div>

          <fieldset className="ss-list">
            <legend>Screen saver</legend>
            <div className="ss-list__box">
              {SAVERS.map((s) => (
                <label key={s.id}>
                  <input type="radio" name="saver" value={s.id} checked={saver === s.id} onChange={() => setSaver(s.id)} />
                  <span>{s.name}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="ss-row">
            <label htmlFor="ss-wait">Wait</label>
            <select id="ss-wait" value={wait} onChange={(e) => setWait(Number(e.target.value) as Wait)}>
              {WAITS.map((w) => (
                <option key={w} value={w}>{w === 0 ? 'Never' : w === 1 ? '1 minute' : `${w} minutes`}</option>
              ))}
            </select>
            <button ref={preview} type="button" onClick={() => useSaver.getState().start(saver, true)}>Preview</button>
          </div>

          {(still || !byItself) && (
            <p className="ss-note">
              {still
                ? 'Motion is turned down here, so it will not start by itself.'
                : 'On this screen it only runs when you press Preview.'}
            </p>
          )}
        </div>
        <div className="sysdlg__buttons">
          <button type="submit">OK</button>
          <button type="button" onClick={close}>Cancel</button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
