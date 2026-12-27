// Green rain over the console after `color 0a`, `rain`. Any key or tap stops it.
import { useRef } from 'react';
import { useGameLoop } from '../../hooks/useGameLoop';
import { useProgramVisible } from '../../hooks/useProgramVisible';

const GLYPHS = '0123456789ABCDEF<>[]{}/\\|=+*-$#%&?!';
const CELL = 16;
const any = () => GLYPHS[Math.floor(Math.random() * GLYPHS.length)];

export const stillRain = (): string[] =>
  Array.from({ length: 5 }, () => Array.from({ length: 40 }, () => (Math.random() < 0.3 ? any() : ' ')).join(''));

export function Rain({ color, active, onStop }: { color: string; active: boolean; onStop: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drops = useRef<number[]>([]);
  const due = useRef(0);

  const seen = useProgramVisible(); // not under the screensaver either
  useGameLoop((dt) => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    due.current += dt;
    if (due.current < 0.05) return; // 20 steps a second is the right kind of chunky
    due.current = 0;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const columns = Math.ceil(w / 10);
    while (drops.current.length < columns) drops.current.push(-Math.random() * (h / CELL) * 1.5);
    // fade what is already there, so each column trails off
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = 'rgba(0,0,0,.16)';
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
    ctx.font = `${CELL}px "Perfect DOS VGA 437 Win", monospace`;
    ctx.fillStyle = color;
    for (let i = 0; i < columns; i++) {
      const y = Math.floor(drops.current[i]) * CELL;
      if (y >= 0) ctx.fillText(any(), i * 10, y);
      drops.current[i] += 1;
      if (y > h && Math.random() > 0.94) drops.current[i] = -Math.random() * 12;
    }
  }, active && seen);

  return <canvas ref={ref} className="cmd__rain" aria-hidden="true" onPointerDown={onStop} />;
}
