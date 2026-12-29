// Command Prompt: a black window that works. The commands live in ./shell, the disk in ./fs;
// this file is the screen, the keyboard and the things that take time (ping, rain).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AppProps } from '../../types';
import { useOSStore } from '../../store/osStore';
import { useSystem } from '../../context/SystemContext';
import { useFreeze } from '../../freeze/freezeStore';
import { currentUser } from '../../users';
import { buildTree } from './fs';
import { completions } from './complete';
import { recall, remember } from './history';
import { processList } from './processes';
import { BANNER, DEFAULT_COLOR, PALETTE, execute, pingReply, pingSummary, prompt, type Effect } from './shell';
import { Rain, stillRain } from './Rain';
import './cmd.css';

const KEEP_LINES = 500;

// survives closing the window, the way you would expect the up arrow to, but not logging off
let past: string[] = [];
window.addEventListener('dmos:logoff', () => { past = []; });

async function readFile(url: string): Promise<string> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(String(r.status));
  return r.text();
}

export default function CommandApp({ windowId, focused, close, setTitle }: AppProps) {
  const { prefs, input: inputMode } = useSystem();
  const minimized = useOSStore((s) => s.windows[windowId]?.state === 'minimized');
  const hung = useFreeze((s) => s.hungId === windowId);
  const root = useMemo(buildTree, []);
  const [lines, setLines] = useState<string[]>(BANNER);
  const [value, setValue] = useState('');
  const [caret, setCaret] = useState(0);
  const [cwd, setCwd] = useState<string[]>([]);
  const [color, setColor] = useState(DEFAULT_COLOR);
  const [pinging, setPinging] = useState(false);
  const [raining, setRaining] = useState(false);

  const box = useRef<HTMLDivElement>(null);
  const screen = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const cwdRef = useRef(cwd);
  const colorRef = useRef(color);
  const nav = useRef({ at: past.length, draft: '' });
  const tab = useRef<{ list: string[]; at: number; shown: string } | null>(null);
  const job = useRef<{ timer: number; sent: number; ip: string } | null>(null);
  const queue = useRef<string[]>([]);
  const busy = useRef(false);

  const print = useCallback((...more: string[]) => setLines((all) => [...all, ...more].slice(-KEEP_LINES)), []);

  const put = useCallback((text: string, at = text.length) => {
    setValue(text);
    setCaret(at);
    const el = field.current;
    if (el) {
      el.value = text;
      el.setSelectionRange(at, at);
    }
  }, []);

  const focusField = useCallback(() => field.current?.focus({ preventScroll: true }), []);

  const stopPing = useCallback((interrupted: boolean) => {
    const j = job.current;
    if (!j) return;
    window.clearTimeout(j.timer);
    job.current = null;
    setPinging(false);
    print(...pingSummary(j.ip, j.sent), ...(interrupted ? ['Control-C', '^C'] : ['']));
  }, [print]);

  useEffect(() => () => {
    queue.current = [];
    if (job.current) window.clearTimeout(job.current.timer);
  }, []);

  const startPing = (ip: string, count: number) => {
    setPinging(true);
    const next = () => {
      const j = job.current!;
      print(pingReply(ip));
      j.sent++;
      if (j.sent >= count) return stopPing(false);
      j.timer = window.setTimeout(next, 900);
    };
    job.current = { timer: window.setTimeout(next, 500), sent: 0, ip };
  };

  const apply = (effect: Effect) => {
    const os = useOSStore.getState();
    switch (effect.type) {
      case 'clear': setLines([]); break;
      case 'exit': queue.current = []; close(); break; // whatever was pasted after it stays unread
      case 'open': os.open(effect.appId, { trigger: field.current ?? undefined }); break;
      case 'kill': os.close(effect.windowId); requestAnimationFrame(focusField); break;
      case 'hang': useFreeze.getState().hang(windowId); break;
      case 'ping': startPing(effect.ip, effect.count); break;
      case 'color': colorRef.current = effect.color; setColor(effect.color); break;
      case 'title': setTitle(effect.text); break;
      case 'rain':
        if (prefs.reducedMotion) print(...stillRain(), 'A quiet kind of rain today.', '');
        else setRaining(true);
        break;
    }
  };

  const run = async (line: string) => {
    busy.current = true;
    print(`${prompt(cwdRef.current)}${line}`);
    past = remember(past, line);
    nav.current = { at: past.length, draft: '' };
    const res = await execute(line, {
      root,
      cwd: cwdRef.current,
      color: colorRef.current,
      now: new Date(),
      user: currentUser().id,
      processes: processList(useOSStore.getState().windows),
      read: readFile,
    });
    if (!box.current) return; // closed while the file was on its way
    cwdRef.current = res.cwd;
    setCwd(res.cwd);
    if (res.out.length) print(...res.out);
    res.effects.forEach(apply);
    // a blank line after each answer, as the eye expects
    if (line.trim() && !res.effects.some((e) => e.type === 'clear' || e.type === 'ping')) print('');
    busy.current = false;
  };

  const drain = async () => {
    while (!busy.current && queue.current.length && !job.current) await run(queue.current.shift()!);
  };
  // lines pasted behind a ping wait for it
  useEffect(() => { if (!pinging) void drain(); });

  const submit = (...typed: string[]) => {
    queue.current.push(...typed);
    void drain();
  };

  const interrupt = () => {
    queue.current = [];
    if (job.current) return stopPing(true);
    print(`${prompt(cwdRef.current)}${value}^C`, '');
    put('');
  };

  const complete = (back: boolean) => {
    let t = tab.current;
    if (!t || t.shown !== value) t = { list: completions(value, root, cwd), at: back ? 0 : -1, shown: value };
    if (!t.list.length) return false;
    t.at = (t.at + (back ? -1 : 1) + t.list.length) % t.list.length;
    t.shown = t.list[t.at];
    tab.current = t;
    put(t.shown);
    return true;
  };

  const step = (dir: -1 | 1) => {
    if (nav.current.at === past.length) nav.current.draft = value;
    const r = recall(past, nav.current.at, dir, nav.current.draft);
    nav.current.at = r.at;
    put(r.line);
  };

  const copySelection = (): boolean => {
    const picked = window.getSelection();
    const text = picked && !picked.isCollapsed && box.current?.contains(picked.anchorNode) ? picked.toString() : '';
    if (!text) return false;
    void navigator.clipboard?.writeText(text).catch(() => {});
    picked!.removeAllRanges();
    return true;
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.target !== field.current && e.target !== box.current) return; // the phone key row
    if (raining) {
      e.preventDefault();
      e.stopPropagation();
      setRaining(false);
      return;
    }
    if (e.altKey && e.key === 'Enter') { // the old way to fill the screen
      e.preventDefault();
      const os = useOSStore.getState();
      os.setState(windowId, os.windows[windowId]?.state === 'maximized' ? 'normal' : 'maximized');
      return;
    }
    const selection = !window.getSelection()?.isCollapsed;
    if (e.ctrlKey && e.key.toLowerCase() === 'c') {
      if (selection) return;
      e.preventDefault();
      return interrupt();
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation(); // Esc clears the line here; it must not close the window
      if (job.current) stopPing(true);
      else put('');
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    // after selecting text the field has lost focus: typing goes back to the prompt
    if (e.target === box.current && (e.key.length === 1 || e.key === 'Backspace')) focusField();
    if (e.key === 'Enter') {
      e.preventDefault();
      if (copySelection() || job.current) return;
      const line = field.current?.value ?? value;
      put('');
      tab.current = null;
      submit(line);
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      step(e.key === 'ArrowUp' ? -1 : 1);
    } else if (e.key === 'F3') {
      e.preventDefault();
      put(past[past.length - 1] ?? '');
    } else if (e.key === 'Tab' && value) {
      // nothing to complete: Tab stays, as at any prompt, and Shift+Tab is the way out
      if (complete(e.shiftKey) || !e.shiftKey) e.preventDefault();
    }
  };

  const onPaste = (text: string) => {
    if (job.current) return;
    const el = field.current;
    const from = el?.selectionStart ?? value.length;
    const to = el?.selectionEnd ?? from;
    const whole = value.slice(0, from) + text.replace(/\r\n?/g, '\n') + value.slice(to);
    const parts = whole.split('\n');
    const rest = parts.pop()!;
    if (parts.length) {
      put(rest);
      submit(...parts);
    } else put(rest, from + text.length);
  };

  // the cursor belongs to whichever window is in front
  useEffect(() => {
    if (!focused || minimized || inputMode === 'touch' || hung) return;
    const raf = requestAnimationFrame(focusField);
    return () => cancelAnimationFrame(raf);
  }, [focused, minimized, inputMode, hung, focusField]);

  const toEnd = useCallback(() => {
    const el = screen.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, []);
  useEffect(toEnd, [lines, value, pinging, toEnd]);

  // phones: the keyboard covers the bottom of the page, so make room and follow the prompt
  useEffect(() => {
    const vv = window.visualViewport;
    const el = box.current;
    if (!vv || !el || inputMode !== 'touch') return;
    const fit = () => {
      const under = el.getBoundingClientRect().bottom - (vv.offsetTop + vv.height);
      el.style.paddingBottom = `${Math.max(0, under)}px`;
      requestAnimationFrame(toEnd);
    };
    vv.addEventListener('resize', fit);
    vv.addEventListener('scroll', fit);
    return () => {
      vv.removeEventListener('resize', fit);
      vv.removeEventListener('scroll', fit);
    };
  }, [inputMode, toEnd]);

  const track = () => setCaret(field.current?.selectionStart ?? value.length);

  return (
    <div
      ref={box}
      className="cmd"
      tabIndex={-1}
      style={{ '--cmd-bg': PALETTE[parseInt(color[0], 16)], '--cmd-fg': PALETTE[parseInt(color[1], 16)] } as React.CSSProperties}
      onKeyDown={onKeyDown}
      onClick={() => { if (window.getSelection()?.isCollapsed) focusField(); }}
      onContextMenu={(e) => {
        if (inputMode === 'touch') return; // a long press selects, it must not ask for the clipboard
        if (copySelection()) return e.preventDefault();
        if (!navigator.clipboard?.readText) return;
        e.preventDefault();
        focusField();
        navigator.clipboard.readText().then(onPaste, () => {});
      }}
    >
      <div ref={screen} className="cmd__screen">
        <div role="log" aria-label="Command Prompt output" aria-live="polite">
          {lines.map((text, i) => <div key={i} className="cmd__line">{text || '\u00a0'}</div>)}
        </div>
        <div className="cmd__line cmd__entry" data-busy={pinging || undefined}>
          <span aria-hidden="true">
            {!pinging && prompt(cwd)}
            {!pinging && value.slice(0, caret)}
            <span className="cmd__cursor" data-on={focused || undefined}>{(!pinging && value[caret]) || '\u00a0'}</span>
            {!pinging && value.slice(caret + 1)}
          </span>
          <input
            ref={field}
            className="cmd__input"
            aria-label={`Command, in ${prompt(cwd)}`}
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            readOnly={pinging}
            onChange={(e) => {
              if (raining) setRaining(false);
              setValue(e.target.value);
              setCaret(e.target.selectionStart ?? e.target.value.length);
              toEnd();
            }}
            onSelect={track}
            onKeyUp={track}
            onPaste={(e) => {
              e.preventDefault();
              onPaste(e.clipboardData.getData('text'));
            }}
          />
        </div>
      </div>
      {inputMode === 'touch' && (
        <div className="cmd__keys" onPointerDown={(e) => e.preventDefault()}>
          <button type="button" onClick={(e) => { e.stopPropagation(); focusField(); complete(false); }}>Tab</button>
          <button type="button" aria-label="Earlier command" onClick={(e) => { e.stopPropagation(); focusField(); step(-1); }}>↑</button>
          <button type="button" aria-label="Later command" onClick={(e) => { e.stopPropagation(); focusField(); step(1); }}>↓</button>
          <button type="button" onClick={(e) => { e.stopPropagation(); if (job.current) stopPing(true); else submit('help'); }}>{pinging ? 'Stop' : 'help'}</button>
        </div>
      )}
      {raining && (
        <Rain color={PALETTE[parseInt(color[1], 16)]} active={focused && !minimized} onStop={() => { setRaining(false); focusField(); }} />
      )}
    </div>
  );
}
