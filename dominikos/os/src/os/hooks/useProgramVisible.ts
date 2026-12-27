import { useEffect, useState } from 'react';
import { useFreeze } from '../freeze/freezeStore';
import { useSaver } from '../screensaver/store';
import { usePageVisible } from './usePageVisible';

// A visible tab can still be behind another application or a modal desktop overlay.
export function useProgramVisible(): boolean {
  const visible = usePageVisible();
  const frozen = useFreeze((s) => s.hungId !== null);
  const covered = useSaver((s) => s.open || !!s.run);
  // Not every phone says when the page has the focus again, so any touch or click counts as being back.
  const [front, setFront] = useState(true);
  useEffect(() => {
    const focus = () => setFront(true);
    const blur = () => setFront(false);
    window.addEventListener('focus', focus);
    window.addEventListener('blur', blur);
    window.addEventListener('pointerdown', focus, true);
    return () => {
      window.removeEventListener('focus', focus);
      window.removeEventListener('blur', blur);
      window.removeEventListener('pointerdown', focus, true);
    };
  }, []);
  return visible && front && !frozen && !covered;
}

// Start, text editors and native controls can own focus without changing focusedId.
export function ownsShortcut(e: KeyboardEvent, canvas: HTMLCanvasElement | null): boolean {
  if (e.defaultPrevented || e.isComposing || e.altKey) return false;
  const target = e.target;
  if (!(target instanceof Element) || target === document.body) return true;
  if (target.closest('input, textarea, select, [contenteditable], [role="textbox"]')) return false;
  if ((e.key === ' ' || e.key === 'Enter') && target.closest('button, a')) return false;
  return !!canvas?.closest('.win, .mwin')?.contains(target);
}
