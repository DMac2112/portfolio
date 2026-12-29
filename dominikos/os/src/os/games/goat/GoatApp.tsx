// Desktop Zoo: the small control window. The animals themselves live in herd.ts.
import { useEffect, useRef, useState } from 'react';
import { addPet, addSurprise, maxPets, sendAllHome, useHerd } from './herd';
import { drawPet } from './draw';
import { PET_KINDS, SPECIES, type PetKind } from './species';
import './goat.css';

/** Paint the hovered or chosen animal on a bright green hill. */
function paintPortrait(canvas: HTMLCanvasElement, kind: PetKind): void {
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

  const spec = SPECIES[kind];
  const fitW = w / Math.max(58, spec.length + 28);
  const fitH = h / Math.max(40, spec.height + 24);
  const scale = Math.min(fitW, fitH, 3.6);
  const feet = Math.round(h * 0.78);

  const hill = (from: number, crest: number, to: number, colour: string) => {
    ctx.beginPath();
    ctx.moveTo(0, from);
    ctx.quadraticCurveTo(w * 0.45, crest, w, to);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.fillStyle = colour;
    ctx.fill();
  };
  hill(feet - 14, feet - 32, feet - 10, '#86bb45');
  hill(feet - 2, feet - 12, feet - 6, '#5b9a32');

  if (kind === 'sloth') {
    // A stout brown branch overhead so the sloth hangs naturally on the hill scene
    const branchY = Math.max(18, Math.round(feet - 36 * scale));
    ctx.beginPath();
    ctx.moveTo(0, branchY + 4);
    ctx.quadraticCurveTo(w * 0.48, branchY - 4, w, branchY + 6);
    ctx.lineWidth = Math.max(5, 3.5 * scale);
    ctx.strokeStyle = '#3b2a22';
    ctx.stroke();
    ctx.lineWidth = Math.max(3, 2.2 * scale);
    ctx.strokeStyle = '#8b5e3c';
    ctx.stroke();

    ctx.save();
    ctx.translate(w / 2, branchY);
    ctx.scale(scale, scale);
    drawPet(ctx, 'sloth', { mode: 'hang', phase: 0, shut: false, gaze: 0, aux: 0 });
    ctx.restore();
    return;
  }

  ctx.save();
  ctx.translate(w / 2 - (kind === 'goat' ? 3 * scale : 0), feet);
  ctx.fillStyle = 'rgba(30, 60, 10, .28)';
  ctx.beginPath();
  ctx.ellipse(0, 0, Math.max(12, spec.half * 1.15) * scale, Math.max(2, 2.2 * scale), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.scale(scale, scale);
  drawPet(ctx, kind, { mode: 'stand', phase: 0, shut: false, gaze: 0 });
  ctx.restore();
}

/** Tiny painted icon for one of the ten animal buttons. */
function PetThumb({ kind }: { kind: PetKind }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const w = 34;
    const h = 22;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const spec = SPECIES[kind];
    const s = Math.min((w - 6) / Math.max(24, spec.length + 8), (h - 3) / Math.max(18, spec.height + 6));
    ctx.save();
    ctx.translate(w / 2, h - 2);
    ctx.scale(s, s);
    drawPet(ctx, kind, { mode: 'stand', phase: 0, shut: false, gaze: 0 });
    ctx.restore();
  }, [kind]);

  return <canvas ref={ref} className="goatapp__thumb" width={34} height={22} aria-hidden="true" />;
}

export default function GoatApp() {
  const count = useHerd((s) => s.count);
  const max = useHerd((s) => s.max);
  const lastKind = useHerd((s) => s.lastKind);
  const news = useHerd((s) => s.news);
  const ambient = useHerd((s) => s.ambient);
  const [preview, setPreview] = useState<PetKind>(lastKind);
  const portrait = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!useHerd.getState().count) {
      const first = addSurprise();
      if (first) setPreview(first);
    }
  }, []);

  useEffect(() => {
    const canvas = portrait.current;
    if (!canvas) return;
    paintPortrait(canvas, preview);
    const watch = new ResizeObserver(() => paintPortrait(canvas, preview));
    watch.observe(canvas);
    return () => watch.disconnect();
  }, [preview]);

  const limit = max || maxPets();
  const full = count >= limit;
  const spec = SPECIES[preview];

  const handleAdd = (kind: PetKind) => {
    setPreview(kind);
    addPet(kind);
  };

  const handleSurprise = () => {
    const added = addSurprise();
    if (added) setPreview(added);
  };

  return (
    <div className="goatapp">
      <div className="goatapp__scene">
        <canvas ref={portrait} role="img" aria-label={spec.portraitAlt} />
        <span className="goatapp__tag" aria-hidden="true">{spec.name}</span>
      </div>
      <div className="goatapp__bar">
        <p className="goatapp__news" aria-live={ambient ? 'off' : 'polite'}>
          {news || 'No animals out. The desktop is quiet.'}
        </p>
        <div className="goatapp__grid" role="group" aria-label="Choose an animal">
          {PET_KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              className={`goatapp__pet${preview === kind ? ' goatapp__pet--active' : ''}`}
              disabled={full}
              onMouseEnter={() => setPreview(kind)}
              onFocus={() => setPreview(kind)}
              onClick={() => handleAdd(kind)}
            >
              <PetThumb kind={kind} />
              <span>{SPECIES[kind].name}</span>
            </button>
          ))}
        </div>
        <div className="goatapp__actions">
          <button type="button" onClick={handleSurprise} disabled={full}>Surprise me</button>
          <button type="button" onClick={sendAllHome} disabled={!count}>Send them home</button>
          <span className="goatapp__count" aria-label={`${count} of ${limit} animals out`}>
            {count} of {limit}
          </span>
        </div>
      </div>
    </div>
  );
}
