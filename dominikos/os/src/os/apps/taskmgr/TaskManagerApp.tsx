// Task Manager: the open programs with End Task and Switch To, and a live graph of this page's
// frame times. Ending system.exe hangs this window (src/os/freeze).
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { AppProps } from '../../types';
import { useOSStore } from '../../store/osStore';
import { useSystem } from '../../context/SystemContext';
import { usePageVisible } from '../../hooks/usePageVisible';
import { useFreeze } from '../../freeze/freezeStore';
import { useSaver } from '../../screensaver/store';
import { SYSTEM_PROCESS } from '../cmd/processes';
import { formatMs, frameStats, graphCeiling, pushSample } from './frames';
import './taskmgr.css';

type Tab = 'apps' | 'perf';

// outlives the window, so the graph is not empty when you reopen it
const samples: number[] = [];

function paintGraph(canvas: HTMLCanvasElement) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!w || !h) return;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);

  const step = 2; // px per frame
  const shown = Math.min(samples.length, Math.floor(w / step));
  const top = graphCeiling(frameStats(samples, shown).slowest);
  const y = (ms: number) => h - 1 - (Math.min(ms, top) / top) * (h - 14);

  // the grid travels with the trace
  ctx.fillStyle = '#0c4d24';
  for (let x = w - ((samples.length * step) % 24); x > 0; x -= 24) ctx.fillRect(x, 0, 1, h);
  for (let gy = h - 25; gy > 0; gy -= 24) ctx.fillRect(0, gy, w, 1);

  // one screen refresh at 60 Hz
  ctx.fillStyle = '#c9a227';
  const ref = Math.round(y(1000 / 60));
  for (let x = 0; x < w; x += 8) ctx.fillRect(x, ref, 4, 1);
  ctx.font = '10px sans-serif';
  ctx.fillText('16.7', 3, ref - 3);
  ctx.fillText(`${top} ms`, 3, 10);

  ctx.strokeStyle = '#3dff6e';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  for (let i = 0; i < shown; i++) {
    const x = w - (shown - 1 - i) * step;
    const v = y(samples[samples.length - shown + i]);
    if (i) ctx.lineTo(x, v); else ctx.moveTo(x, v);
  }
  ctx.stroke();
}

export default function TaskManagerApp({ windowId, focused }: AppProps) {
  const { prefs, input } = useSystem();
  const visible = usePageVisible();
  const windows = useOSStore((s) => s.windows);
  const covered = useSaver((s) => !!s.run);
  // on a phone the window in front hides this one completely
  const unseen = windows[windowId]?.state === 'minimized' || covered || (input === 'touch' && !focused);
  const [tab, setTab] = useState<Tab>('apps');
  const [picked, setPicked] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const graphRef = useRef<HTMLCanvasElement>(null);
  const nowRef = useRef<HTMLElement>(null);
  const avgRef = useRef<HTMLElement>(null);
  const worstRef = useRef<HTMLElement>(null);
  const slowRef = useRef<HTMLElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const rows = useMemo(() => {
    const open = Object.values(windows)
      .filter((w) => w.instanceId !== windowId)
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((w) => ({ id: w.instanceId, title: w.title, icon: w.icon as string | null }));
    return [...open, { id: SYSTEM_PROCESS, title: 'system.exe', icon: null as string | null }];
  }, [windows, windowId]);

  const selected = rows.find((r) => r.id === picked) ?? rows[0];
  const programs = rows.length - 1;

  // measure every frame while the window can be seen; write the numbers a few times a second
  useEffect(() => {
    if (!visible || unseen) return;
    let raf = 0;
    let last = 0;
    let written = 0;
    let painted = 0;
    const loop = (now: number) => {
      if (last) pushSample(samples, now - last);
      last = now;
      const graph = graphRef.current;
      // reduced motion: the graph steps once a second instead of sliding
      if (graph && (!prefs.reducedMotion || now - painted > 1000)) {
        paintGraph(graph);
        painted = now;
      }
      if (now - written > (prefs.reducedMotion ? 1000 : 250)) {
        written = now;
        const s = frameStats(samples);
        if (statusRef.current) statusRef.current.textContent = `Frame time: ${formatMs(s.average)}`;
        if (nowRef.current) nowRef.current.textContent = formatMs(s.now);
        if (avgRef.current) avgRef.current.textContent = formatMs(s.average);
        if (worstRef.current) worstRef.current.textContent = formatMs(s.slowest);
        if (slowRef.current) slowRef.current.textContent = String(s.slow);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [visible, unseen, prefs.reducedMotion, tab]);

  const endTask = () => {
    if (!selected) return;
    setNote('');
    if (selected.id === SYSTEM_PROCESS) return useFreeze.getState().hang(windowId);
    useOSStore.getState().close(selected.id);
    requestAnimationFrame(() => listRef.current?.focus({ preventScroll: true }));
  };

  const switchTo = (id: string) => {
    if (id === SYSTEM_PROCESS) return setNote('system.exe has no window to show.');
    const s = useOSStore.getState();
    if (s.windows[id]?.state === 'minimized') s.setState(id, 'normal');
    s.focus(id);
  };

  const onListKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const at = rows.findIndex((r) => r.id === selected?.id);
    let next = -1;
    if (e.key === 'ArrowDown') next = Math.min(rows.length - 1, at + 1);
    else if (e.key === 'ArrowUp') next = Math.max(0, at - 1);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = rows.length - 1;
    else if (e.key === 'Delete') { if (!e.repeat) endTask(); } // one press, one program
    else if (e.key === 'Enter' && selected) switchTo(selected.id);
    else return;
    e.preventDefault();
    if (next < 0) return;
    setPicked(rows[next].id);
    document.getElementById(`tm-${windowId}-${rows[next].id}`)?.scrollIntoView({ block: 'nearest' });
  };

  return (
    <div className="taskmgr">
      <menu role="tablist" aria-label="Task Manager views">
        <button type="button" role="tab" aria-selected={tab === 'apps'} onClick={() => setTab('apps')}>Applications</button>
        <button type="button" role="tab" aria-selected={tab === 'perf'} onClick={() => setTab('perf')}>Performance</button>
      </menu>

      <div className="taskmgr__panel" role="tabpanel">
        {tab === 'apps' ? (
          <>
            <div className="taskmgr__head" aria-hidden="true"><span>Task</span><span>Status</span></div>
            <div
              ref={listRef}
              className="taskmgr__list"
              role="listbox"
              aria-label="Open programs"
              tabIndex={0}
              aria-activedescendant={selected ? `tm-${windowId}-${selected.id}` : undefined}
              onKeyDown={onListKey}
            >
              {rows.map((r) => (
                <div
                  key={r.id}
                  id={`tm-${windowId}-${r.id}`}
                  className="taskmgr__row"
                  role="option"
                  aria-selected={r.id === selected?.id}
                  onClick={() => { setPicked(r.id); setNote(''); }}
                  onDoubleClick={() => switchTo(r.id)}
                >
                  {r.icon ? <img src={r.icon} alt="" /> : <span className="taskmgr__sys" aria-hidden="true" />}
                  <span className="taskmgr__name">{r.title}</span>
                  <span>Running</span>
                </div>
              ))}
            </div>
            <div className="taskmgr__buttons">
              <button type="button" onClick={endTask}>End Task</button>
              <button type="button" onClick={() => selected && switchTo(selected.id)}>Switch To</button>
              <button type="button" onClick={(e) => useOSStore.getState().open('run', { trigger: e.currentTarget })}>New Task...</button>
            </div>
          </>
        ) : (
          <>
            <p className="taskmgr__label">Frame time</p>
            <canvas ref={graphRef} className="taskmgr__graph" aria-label="Live graph of frame time" role="img" />
            <dl className="taskmgr__figures">
              <div><dt>Now</dt><dd ref={nowRef}>-</dd></div>
              <div><dt>Average</dt><dd ref={avgRef}>-</dd></div>
              <div><dt>Slowest</dt><dd ref={worstRef}>-</dd></div>
              <div><dt>Late frames</dt><dd ref={slowRef}>-</dd></div>
            </dl>
            <p className="taskmgr__hint">How long this page takes to draw each frame, over the last few seconds. Drag a window and watch.</p>
          </>
        )}
      </div>

      <div className="status-bar">
        <p className="status-bar-field">{note || `Programs: ${programs}`}</p>
        <p className="status-bar-field" ref={statusRef}>Frame time: -</p>
      </div>
    </div>
  );
}
