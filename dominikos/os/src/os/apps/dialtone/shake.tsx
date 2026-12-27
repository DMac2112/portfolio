// The shake itself. It animates `translate`, which adds to the window's own transform, so the
// window ends exactly where it began and the window store never hears about it.
const PATH = [[0, 0], [-9, 3], [8, -4], [-7, -3], [9, 2], [-6, 4], [7, -2], [-5, 1], [3, -1], [0, 0]];

export function shakeWindow(from: HTMLElement | null): void {
  const frame = from?.closest<HTMLElement>('.win, .mwin');
  frame?.animate?.(PATH.map(([x, y]) => ({ translate: `${x}px ${y}px` })), { duration: 520, easing: 'linear' });
}

export function NudgeGlyph() {
  return (
    <svg viewBox="0 0 20 16" width="16" height="13" aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="1.5">
      <rect x="6" y="3" width="8" height="10" rx="1.5" />
      <path d="M6 5.8h8" />
      <path d="M3.2 4.5v7M16.8 4.5v7M.8 6.500v3M19.200 6.500v3" />
    </svg>
  );
}
