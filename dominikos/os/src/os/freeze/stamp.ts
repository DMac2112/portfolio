// Draws the one picture of the hung window. The window being dragged and every copy it leaves
// behind are this same bitmap, so they match to the pixel.
export interface StampSpec {
  width: number;
  height: number;
  title: string;
  icon: HTMLImageElement | null;
}

export const TITLE_H = 30;
export const CLOSE_BOX = { right: 6, top: 5, size: 21 };

function rounded(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h);
  ctx.closePath();
}

export function paintStamp(canvas: HTMLCanvasElement, spec: StampSpec, dpr: number): void {
  const { width: w, height: h } = spec;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const css = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;

  // frame
  rounded(ctx, 0, 0, w, h, 8);
  ctx.fillStyle = v('--luna-blue-3', '#1c5fc4');
  ctx.fill();

  // title bar
  const bar = ctx.createLinearGradient(0, 0, 0, TITLE_H);
  bar.addColorStop(0, v('--luna-blue-2', '#3f8cf3'));
  bar.addColorStop(0.14, v('--luna-blue-1', '#2f71cd'));
  bar.addColorStop(0.72, v('--luna-blue-3', '#1c5fc4'));
  bar.addColorStop(1, v('--luna-blue-4', '#0a3d91'));
  rounded(ctx, 0, 0, w, TITLE_H, 8);
  ctx.fillStyle = bar;
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.45)';
  ctx.fillRect(7, 1, w - 14, 1);

  if (spec.icon?.complete && spec.icon.naturalWidth) ctx.drawImage(spec.icon, 8, 7, 16, 16);

  ctx.save();
  ctx.beginPath();
  ctx.rect(28, 0, w - 28 - 76, TITLE_H);
  ctx.clip();
  ctx.font = `bold 12px ${v('--font-ui', 'sans-serif')}`;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(10,40,100,.9)';
  ctx.fillText(spec.title, 30, TITLE_H / 2 + 2);
  ctx.fillStyle = '#fff';
  ctx.fillText(spec.title, 29, TITLE_H / 2 + 1);
  ctx.restore();

  // minimise, maximise, close
  const { size, top, right } = CLOSE_BOX;
  for (let i = 0; i < 3; i++) {
    const x = w - right - size - i * (size + 2);
    const g = ctx.createLinearGradient(0, top, 0, top + size);
    if (i === 0) { g.addColorStop(0, '#eba28d'); g.addColorStop(0.65, '#d24a3a'); g.addColorStop(1, '#a83226'); }
    else { g.addColorStop(0, '#9dbdf0'); g.addColorStop(0.3, '#4a7fdc'); g.addColorStop(1, '#1f4aa6'); }
    ctx.fillStyle = g;
    ctx.fillRect(x, top, size, size);
    ctx.strokeStyle = 'rgba(255,255,255,.7)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, top + 0.5, size - 1, size - 1);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (i === 0) {
      ctx.moveTo(x + 6, top + 6); ctx.lineTo(x + 15, top + 15);
      ctx.moveTo(x + 15, top + 6); ctx.lineTo(x + 6, top + 15);
    } else if (i === 1) {
      ctx.rect(x + 6, top + 6, 9, 9);
    } else {
      ctx.moveTo(x + 6, top + 14.5); ctx.lineTo(x + 13, top + 14.5);
    }
    ctx.stroke();
  }

  // the body that never repaints
  ctx.fillStyle = '#fff';
  ctx.fillRect(3, TITLE_H, w - 6, h - TITLE_H - 3);
}
