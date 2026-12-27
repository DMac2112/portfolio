// Command history, walked with the arrow keys. `at === list.length` is the line being typed.
export const HISTORY_LIMIT = 50;

export function remember(list: readonly string[], command: string): string[] {
  const line = command.trim();
  if (!line || list[list.length - 1] === line) return [...list];
  return [...list, line].slice(-HISTORY_LIMIT);
}

export function recall(list: readonly string[], at: number, step: -1 | 1, draft: string): { at: number; line: string } {
  const next = Math.min(list.length, Math.max(0, at + step));
  return { at: next, line: next === list.length ? draft : list[next] };
}
