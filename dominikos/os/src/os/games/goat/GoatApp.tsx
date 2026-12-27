// Desktop Goat: the program's own small window. The goats themselves live in herd.ts.
import { useEffect, useRef } from 'react';
import { addGoat, maxGoats, sendAllHome, useHerd } from './herd';
import { drawGoat } from './draw';
import './goat.css';

/** The goat on its hill, filling whatever room the window has. */
function paintPortrait(canvas: HTMLCanvasElement): void {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx || !w || !h) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#3f7fd6');
  sky.addColorStop(1, '#bfe0f7');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  const scale = Math.min(w / 72, h / 56, 5);
  const feet = Math.round(h / 2 + 24 * scale);

  const hill = (from: number, crest: number, to: number, colour: string) => {
    ctx.beginPath();
    ctx.moveTo(0, from);
    ctx.quadraticCurveTo(w * 0.45, crest, w, to);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.fillStyle = colour;
    ctx.fill();
  };
  hill(feet - 4 * scale, feet - 20 * scale, feet - 2 * scale, '#86bb45');
  hill(feet + 3 * scale, feet - 5 * scale, feet - scale, '#5b9a32');

  ctx.translate(w / 2 - 4 * scale, feet);
  ctx.fillStyle = 'rgba(30, 60, 10, .28)';
  ctx.beginPath();
  ctx.ellipse(-1 * scale, 0, 18 * scale, 2.6 * scale, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.scale(scale, scale);
  drawGoat(ctx, { mode: 'stand', phase: 0, shut: false, gaze: 0 });
}

export default function GoatApp() {
  const count = useHerd((s) => s.count);
  const news = useHerd((s) => s.news);
  const ambient = useHerd((s) => s.ambient);
  const portrait = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!useHerd.getState().count) addGoat();
    const canvas = portrait.current;
    if (!canvas) return;
    const watch = new ResizeObserver(() => paintPortrait(canvas));
    watch.observe(canvas);
    return () => watch.disconnect();
  }, []);

  return (
    <div className="goatapp">
      <div className="goatapp__scene">
        <canvas ref={portrait} role="img" aria-label="A small goat with a red scarf, standing on a green hill" />
      </div>
      <div className="goatapp__bar">
        <p aria-live={ambient ? 'off' : 'polite'}>{news || 'No goats out. The desktop is quiet.'}</p>
        <div className="goatapp__buttons">
          <button type="button" onClick={addGoat} disabled={count >= maxGoats()}>Let another one in</button>
          <button type="button" onClick={sendAllHome} disabled={!count}>Send them home</button>
        </div>
      </div>
    </div>
  );
}
