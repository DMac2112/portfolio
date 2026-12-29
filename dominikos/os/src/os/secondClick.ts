// A press that swaps the screen must not press whatever appears under it as well. The second half of a double click
// lands on the new screen, and on phones so does the end of the very tap that swapped it.
const WINDOW_MS = 500;
const LATE_MS = 2000; // a slow phone hands the press over late, with the time it really happened
let until = -Infinity;

function drop(e: Event): void {
  if (e.timeStamp >= until || performance.now() >= until + LATE_MS) return;
  e.preventDefault();
  e.stopPropagation();
}

/** Call this in the press that changes the screen. */
export function dropSecondClick(): void {
  until = performance.now() + WINDOW_MS;
  // the same listener again changes nothing
  for (const type of ['pointerdown', 'mousedown', 'click', 'dblclick']) window.addEventListener(type, drop, true);
}
