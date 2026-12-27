import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSystem } from '../context/SystemContext';
import { prefersReducedMotion } from '../env';
import { ac } from '../sound';
import {
  connectedFor, DIAL_LINES, DIAL_MS, DIAL_SOUND, modemSentence, receivedBytes, sentBytes, type SizedEntry,
} from './netStats';
import './net.css';

function traffic() {
  const entries = [
    ...(performance.getEntriesByType?.('navigation') ?? []),
    ...(performance.getEntriesByType?.('resource') ?? []),
  ] as unknown as SizedEntry[];
  return { received: receivedBytes(entries), sent: sentBytes(entries) };
}

function Monitors({ lit }: { lit: 'none' | 'both' | 'swap' }) {
  const screen = (
    <span className="net-pc"><span className="net-pc__screen" /><span className="net-pc__foot" /></span>
  );
  return (
    <span className="net-link" data-lit={lit} aria-hidden="true">
      {screen}<span className="net-link__wire" />{screen}
    </span>
  );
}

/** The tray's connection window. It does not block: programs opened beside it add to "Received". */
export default function NetworkStatus({ since, opener, onClose }: {
  since: number;
  opener: React.RefObject<HTMLButtonElement>;
  onClose: () => void;
}) {
  const { prefs } = useSystem();
  const still = prefs.reducedMotion || prefersReducedMotion();
  const [now, setNow] = useState(Date.now);
  const [data, setData] = useState(traffic);
  const [moving, setMoving] = useState(false);
  const [dial, setDial] = useState<{ start: number; line: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLButtonElement>(null);
  const start = dial?.start ?? null;

  // The button that leads on takes the focus: "Dial again", or "Skip" while dialing. Not when the
  // dialing ends while the visitor is busy in a program beside it.
  const opened = useRef(false);
  useEffect(() => {
    const at = document.activeElement;
    if (!opened.current || at === document.body || box.current?.contains(at)) main.current?.focus();
    opened.current = true;
  }, [start]);

  useEffect(() => {
    let dark = 0;
    let last = traffic().received;
    const tick = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      setNow(Date.now());
      const t = traffic();
      if (t.received === last) return;
      last = t.received;
      setData(t);
      setMoving(true);
      window.clearTimeout(dark);
      dark = window.setTimeout(() => setMoving(false), 900);
    }, 500);
    return () => { window.clearInterval(tick); window.clearTimeout(dark); };
  }, []);

  useEffect(() => {
    if (start === null) return;
    const end = () => setDial(null);
    const timers = DIAL_LINES.slice(1).map((l, i) =>
      window.setTimeout(() => setDial((d) => d && { ...d, line: i + 1 }), l.at));
    timers.push(window.setTimeout(end, DIAL_MS));
    // nobody listens to a hidden tab, and its timers crawl
    const hidden = () => { if (document.visibilityState === 'hidden') end(); };
    document.addEventListener('visibilitychange', hidden);
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      document.removeEventListener('visibilitychange', hidden);
    };
  }, [start]);

  // the modem is heard only with the system sound on, and stops with the dialog
  useEffect(() => {
    if (start === null || prefs.muted) return;
    let gone = false;
    let stop = () => {};
    void Promise.all([import('../apps/ampdeck/synth'), import('../apps/ampdeck/tracks')]).then(([s, t]) => {
      const track = t.TRACKS.find((x) => x.isModem);
      if (gone || !track) return;
      const synth = new s.AmpDeckSynth();
      synth.setAudioParams({ volume: 0.5 });
      const passed = Date.now() - start;
      const part = [...DIAL_SOUND].reverse().find((p) => p.at <= passed) ?? DIAL_SOUND[0];
      synth.playBuiltIn(track, part.from + Math.max(0, passed - part.at) / 1000);
      const timers = DIAL_SOUND.filter((p) => p.at > passed).map((p) =>
        window.setTimeout(() => synth.playBuiltIn(track, p.from), p.at - passed));
      stop = () => { timers.forEach((x) => window.clearTimeout(x)); synth.dispose(); };
    }).catch(() => { /* no sound, the dialog carries on */ });
    return () => { gone = true; stop(); };
  }, [start, prefs.muted]);

  const close = () => {
    onClose();
    opener.current?.focus();
  };

  // Escape from the desktop itself closes this first, not the program behind it
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || (e.target !== document.body && e.target !== opener.current)) return;
      e.preventDefault();
      e.stopPropagation();
      close();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  const redial = () => {
    if (!prefs.muted) ac(); // browsers allow sound only from the click itself
    setDial({ start: Date.now(), line: 0 });
  };
  const sentence = modemSentence(data.received);
  const title = dial ? 'Connecting to DominikNet' : 'DominikNet connection';

  return createPortal(
    <div
      ref={box}
      className="sysdlg net"
      role="dialog"
      aria-labelledby="net-title"
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        close();
      }}
    >
      <div className="sysdlg__titlebar">
        <span id="net-title">{title}</span>
        <button type="button" className="win__btn win__btn--close" aria-label="Close" onClick={close}>✕</button>
      </div>
      {dial ? (
        <div className="net__body">
          <div className="net__head">
            <Monitors lit={still ? 'both' : 'swap'} />
            <dl className="net__facts">
              <dt>User name:</dt><dd>ppp</dd>
              <dt>Phone number:</dt><dd>0 20 21 22</dd>
            </dl>
          </div>
          <ul className="net__log" role="log">
            {DIAL_LINES.slice(0, dial.line + 1).map((l) => <li key={l.at}>{l.text}</li>)}
          </ul>
        </div>
      ) : (
        <div className="net__body">
          <fieldset>
            <legend>Connection</legend>
            <dl className="net__facts net__facts--wide">
              <dt>Status:</dt><dd>Connected</dd>
              <dt>Duration:</dt><dd>{connectedFor(now - since)}</dd>
              <dt>Speed:</dt><dd>56.0 Kbps</dd>
            </dl>
          </fieldset>
          <fieldset>
            <legend>Activity</legend>
            <div className="net__activity">
              <dl><dt>Sent</dt><dd>{data.sent.toLocaleString('en-US')}</dd></dl>
              <Monitors lit={still ? 'both' : moving ? 'both' : 'none'} />
              <dl><dt>Received</dt><dd data-received>{data.received === null ? '–' : data.received.toLocaleString('en-US')}</dd></dl>
            </div>
            <p className="net__unit">Bytes</p>
          </fieldset>
          {sentence && <p className="net__sentence">{sentence}</p>}
        </div>
      )}
      <div className="sysdlg__buttons">
        {dial
          ? <button key="skip" ref={main} type="button" onClick={() => setDial(null)}>Skip</button>
          : <button key="dial" ref={main} type="button" onClick={redial}>Dial again</button>}
        <button type="button" onClick={close}>Close</button>
      </div>
    </div>,
    document.body,
  );
}
