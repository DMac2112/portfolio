// Tab completion, the old way: each press shows the next match in the same place.
import { lookup, type FsDir } from './fs';
import { programNames } from './launch';
import { COMMANDS } from './shell';

/** Every whole line that Tab may turn `line` into, in the order it offers them. */
export function completions(line: string, root: FsDir, cwd: readonly string[]): string[] {
  const at = line.lastIndexOf(' ') + 1;
  const head = line.slice(0, at);
  const partial = line.slice(at);
  const command = head.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  const starts = (name: string, p = partial) => name.toLowerCase().startsWith(p.toLowerCase());

  if (!head && !/[\\/]/.test(partial)) {
    const words = COMMANDS.filter((c) => starts(c));
    if (words.length) return partial ? words : [];
  }

  const cut = Math.max(partial.lastIndexOf('\\'), partial.lastIndexOf('/')) + 1;
  const folder = partial.slice(0, cut);
  const stem = partial.slice(cut);
  const found = lookup(root, cwd, folder);
  const dirsOnly = command === 'cd' || command === 'chdir';
  const names = found?.node.kind === 'dir'
    ? found.node.children.filter((c) => (!dirsOnly || c.kind === 'dir') && starts(c.name, stem)).map((c) => folder + c.name)
    : [];
  if (command === 'start' && !folder) {
    const programs = programNames().filter((n) => starts(n));
    return [...new Set([...programs, ...names])].map((n) => head + n);
  }
  return names.map((n) => head + n);
}
