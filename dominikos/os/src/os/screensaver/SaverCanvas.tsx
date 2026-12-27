import { useEffect, useRef, useState } from 'react';
import { useGameLoop } from '../hooks/useGameLoop';
import { usePageVisible } from '../hooks/usePageVisible';
import { SAVERS } from './savers';
import { mulberry32, type Saver } from './savers/types';
import type { SaverId } from './settings';

interface Props {
  saver: SaverId;
  mini?: boolean;
  /** show one finished picture and do not move */
  still?: boolean;
  cornerHits?: number;
  onCornerHit?: () => number;
}

export function SaverCanvas({ saver, mini = false, still = false, cornerHits, onCornerHit }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const live = useRef<Saver | null>(null);
  const hit = useRef(onCornerHit);
  hit.current = onCornerHit;
  const hits = useRef(cornerHits);
  hits.current = cornerHits;
  const visible = usePageVisible();
  const [size, setSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = ref.current!;
    const measure = () => setSize((s) => {
      const w = el.clientWidth, h = el.clientHeight;
      return s.w === w && s.h === h ? s : { w, h };
    });
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    if (!size.w || !size.h) return;
    const create = SAVERS.find((s) => s.id === saver)!.create;
    const made = create(ref.current!, {
      width: size.w,
      height: size.h,
      dpr: window.devicePixelRatio || 1,
      rng: mulberry32((Math.random() * 2 ** 32) >>> 0),
      mini,
      cornerHits: hits.current,
      onCornerHit: hit.current ? () => hit.current!() : undefined,
    });
    // the little monitor opens with the show already under way
    const ahead = still ? 300 : mini ? 150 : 0;
    for (let i = 0; i < ahead; i++) made.frame(1 / 30);
    live.current = made;
    return () => { live.current = null; };
  }, [saver, size, mini, still]);

  useGameLoop((dt) => live.current?.frame(dt), visible && !still && size.w > 0);

  return <canvas ref={ref} className="ss-canvas" data-saver={saver} aria-hidden="true" />;
}
