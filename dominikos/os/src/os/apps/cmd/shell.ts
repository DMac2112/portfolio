// The command prompt itself: a line goes in; text and things to do come out. No DOM.
import { drawTree, lookup, pathString, type FsDir, type FsFile } from './fs';
import { formatCv, formatPage } from './format';
import { programNames, resolveApp } from './launch';
import { SYSTEM_PID, type Process } from './processes';

export const DEFAULT_COLOR = '07';
export const PALETTE = [
  '#000000', '#2546b8', '#1f9d3a', '#1b93a0', '#b52a31', '#85308f', '#a98013', '#c0c0c0',
  '#767676', '#5c8dff', '#3dff6e', '#55e6e6', '#ff5f5f', '#e77bf0', '#ffe566', '#ffffff',
];
const COLOR_NAMES = [
  'black', 'blue', 'green', 'aqua', 'red', 'purple', 'yellow', 'white',
  'grey', 'light blue', 'light green', 'light aqua', 'light red', 'light purple', 'light yellow', 'bright white',
];

export const BANNER = ['DominikOS [Version 0.1]', '(c) Dominik Machowiak', '', 'Type help to see what this computer understands.', ''];

export const COMMANDS = [
  'cd', 'cls', 'color', 'date', 'dir', 'echo', 'exit', 'help', 'hire', 'ipconfig', 'ping', 'start',
  'taskkill', 'tasklist', 'time', 'title', 'tree', 'type', 'ver', 'whoami',
];

const HELP: Array<[string, string]> = [
  ['dir', 'List what is in this folder'],
  ['cd <folder>', 'Change folder (cd .. goes back)'],
  ['type <file>', 'Read a file, for example: type cv.txt'],
  ['tree', 'Show every folder at once'],
  ['start <name>', 'Open a program, for example: start cv'],
  ['hire dominik', 'Write him a message'],
  ['tasklist', 'What is running'],
  ['taskkill', 'End a program: taskkill /im notepad.exe'],
  ['ping <name>', 'Try: ping localhost'],
  ['color <xy>', 'Background and text colour (color /? lists them)'],
  ['title <text>', 'Rename this window'],
  ['date, time', 'What the clock says'],
  ['echo, ver, whoami, ipconfig', ''],
  ['cls, exit', 'Clear the screen, close the window'],
  ['', ''],
  ['Up and Down bring back earlier commands. Tab completes names.', ''],
  ['Ctrl+C stops what is running. Select text to copy it.', ''],
];

export type Effect =
  | { type: 'clear' }
  | { type: 'exit' }
  | { type: 'open'; appId: string }
  | { type: 'kill'; windowId: string }
  | { type: 'hang' }
  | { type: 'ping'; host: string; ip: string; count: number }
  | { type: 'rain' }
  | { type: 'color'; color: string }
  | { type: 'title'; text: string };

export interface ShellEnv {
  root: FsDir;
  cwd: string[];
  color: string;
  now: Date;
  user: string;
  processes: Process[];
  read: (url: string) => Promise<string>;
}

export interface Result { out: string[]; cwd: string[]; effects: Effect[] }

export const prompt = (cwd: readonly string[]): string => `${pathString(cwd)}>`;

export function pingReply(ip: string): string {
  return `Reply from ${ip}: bytes=32 time<1ms TTL=128`;
}

export function pingSummary(ip: string, sent: number): string[] {
  return ['', `Ping statistics for ${ip}:`, `    Packets: Sent = ${sent}, Received = ${sent}, Lost = 0 (0% loss)`];
}

const PING_HOSTS = new Map([
  ['localhost', '127.0.0.1'], ['127.0.0.1', '127.0.0.1'], ['::1', '::1'], ['dominikos', '127.0.0.1'],
]);

const split = (args: string): string[] => args.match(/"[^"]*"|\S+/g)?.map((t) => t.replace(/^"(.*)"$/, '$1')) ?? [];

async function contents(file: FsFile, read: ShellEnv['read']): Promise<string[]> {
  if (file.text !== undefined) return file.text.split('\n');
  if (!file.url) return [`${file.name} is not a text file. To open it: start ${file.name.replace(/\.\w+$/, '')}`];
  try {
    const raw = await read(file.url);
    if (file.format === 'cv') return formatCv(raw);
    if (file.format === 'page') return formatPage(raw);
    return raw.replace(/\r/g, '').replace(/\n+$/, '').split('\n');
  } catch {
    return ['The file could not be read. Check the connection and try again.'];
  }
}

function listing(dir: FsDir, path: string[], wide: boolean): string[] {
  const dirs = dir.children.filter((c) => c.kind === 'dir').length;
  const rows = wide
    ? [dir.children.map((c) => (c.kind === 'dir' ? `[${c.name}]` : c.name)).join('   ')]
    : [
        ...(path.length ? ['<DIR>     ..'] : []),
        ...dir.children.map((c) => `${c.kind === 'dir' ? '<DIR>     ' : '          '}${c.name}`),
      ];
  return [` Directory of ${pathString(path)}`, '', ...rows, '', `     ${dir.children.length - dirs} file(s), ${dirs} folder(s)`];
}

export async function execute(line: string, env: ShellEnv): Promise<Result> {
  const result: Result = { out: [], cwd: env.cwd, effects: [] };
  const say = (...lines: string[]) => result.out.push(...lines);
  const done = (...lines: string[]) => { say(...lines); return result; };
  const act = (effect: Effect) => { result.effects.push(effect); return result; };

  const text = line.replace(/^\s+/, '');
  if (!text.trim()) return result;
  // cd.. / cd\ / dir/w / echo. need no space
  const glued = /^(cd|chdir|dir|echo)(?=[.\\/])/i.exec(text);
  const word = glued?.[0] ?? /^\S+/.exec(text)![0];
  const command = word.toLowerCase();
  const rest = text.slice(word.length).replace(/^ /, '');
  const args = split(rest);
  const first = args[0]?.toLowerCase() ?? '';

  switch (command) {
    case 'help':
    case '?':
    case '/?':
      return done(...HELP.map(([name, what]) => (what ? `${name.padEnd(15)} ${what}` : name)));

    case 'cls':
    case 'clear':
      return act({ type: 'clear' });

    case 'exit':
      return act({ type: 'exit' });

    case 'dir':
    case 'ls': {
      const wide = args.some((a) => a.toLowerCase() === '/w');
      const target = args.filter((a) => !/^\/\w$/.test(a)).join(' ');
      const found = lookup(env.root, env.cwd, target);
      if (!found) return done('File Not Found');
      return found.node.kind === 'dir'
        ? done(...listing(found.node, found.path, wide))
        : done(` Directory of ${pathString(found.path.slice(0, -1))}`, '', `          ${found.node.name}`);
    }

    case 'cd':
    case 'chdir': {
      const target = rest.replace(/^\/d\s+/i, '').trim();
      if (!target) return done(pathString(env.cwd));
      const found = lookup(env.root, env.cwd, target);
      if (!found) return done('The system cannot find the path specified.');
      if (found.node.kind !== 'dir') return done('The directory name is invalid.');
      result.cwd = found.path;
      return result;
    }

    case 'type':
    case 'cat':
    case 'more': {
      if (!rest.trim()) return done('Which file? For example: type cv.txt');
      const found = lookup(env.root, env.cwd, rest);
      if (!found) return done('The system cannot find the file specified.');
      if (found.node.kind === 'dir') return done('Access is denied.');
      return done(...(await contents(found.node, env.read)));
    }

    case 'tree':
      {
        // tree /f was how you asked for the files too; they are always shown here
        const found = lookup(env.root, env.cwd, args.filter((a) => !/^\/[a-z]$/i.test(a)).join(' '));
        if (!found || found.node.kind !== 'dir') return done('Invalid path.');
        return done(pathString(found.path), ...drawTree(found.node));
      }

    case 'echo': {
      if (/^[.\\/]/.test(rest) && glued) return done(rest.slice(1));
      if (!rest.trim()) return done('ECHO is on.');
      if (/^(on|off)$/i.test(rest.trim())) return result;
      return done(rest);
    }

    case 'date':
      return done(`The current date is: ${env.now.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })}`);
    case 'time':
      return done(`The current time is: ${env.now.toLocaleTimeString('en-GB')}`);

    case 'ver':
      return done('', 'DominikOS [Version 0.1]');
    case 'vol':
      return done(' Volume in drive C is PORTFOLIO');
    case 'whoami':
      return done(`dominikos\\${env.user}`);
    case 'hostname':
      return done('dominikos');
    case 'ipconfig':
      return done('', 'Local Area Connection:', '', '    IP Address . . . . . . . : 127.0.0.1', '    Subnet Mask  . . . . . . : 255.0.0.0', '    This computer lives inside your browser tab.');

    case 'title':
      return rest.trim() ? act({ type: 'title', text: rest.trim().slice(0, 60) }) : result;

    case 'color': {
      if (!first) return act({ type: 'color', color: DEFAULT_COLOR });
      if (first === '/?' || !/^[0-9a-f]{1,2}$/.test(first)) {
        return done('color XY  -  X is the background, Y is the text. For example: color 0a', '',
          ...COLOR_NAMES.map((n, i) => `    ${i.toString(16)}  ${n}`));
      }
      const color = first.length === 1 ? `0${first}` : first;
      if (color[0] === color[1]) return done('Text and background cannot be the same colour.');
      return act({ type: 'color', color });
    }

    case 'rain':
      return env.color[1] === 'a' || env.color[1] === '2'
        ? act({ type: 'rain' })
        : done('Not a cloud in sight. Try "color 0a" first.');
    case 'matrix':
      return done('You know how it goes: color 0a, then rain.');

    case 'ping': {
      // a bare number belongs to a switch, as in ping -n 10 localhost
      const host = args.find((a) => !a.startsWith('-') && !a.startsWith('/') && !/^\d+$/.test(a))?.toLowerCase();
      const times = args.findIndex((a) => /^[-/]n$/i.test(a));
      const asked = times < 0 ? 4 : Math.min(100, Math.max(1, Number(args[times + 1]) || 4));
      if (!host) return done('Usage: ping localhost');
      const ip = PING_HOSTS.get(host);
      if (!ip) return done(`Ping request could not find host ${host}.`, 'This computer has no line out. Try: ping localhost');
      const forever = args.some((a) => /^[-/]t$/i.test(a));
      say('', `Pinging ${host} [${ip}] with 32 bytes of data:`);
      return act({ type: 'ping', host, ip, count: forever ? Infinity : asked });
    }

    case 'tasklist':
      return done('', 'Image Name            PID  Window Title', '==================  =====  ========================',
        ...env.processes.map((p) => `${p.image.padEnd(18)}  ${String(p.pid).padStart(5)}  ${p.title}`));

    case 'taskkill': {
      const flags = args.map((a) => a.toLowerCase());
      const pidAt = flags.indexOf('/pid');
      const imAt = flags.indexOf('/im');
      const wanted = pidAt >= 0 ? flags[pidAt + 1] : imAt >= 0 ? flags[imAt + 1] : flags.find((a) => !a.startsWith('/'));
      if (!wanted) return done('Usage: taskkill /im notepad.exe', '       taskkill /pid 1004');
      const image = /\.exe$/.test(wanted) ? wanted : `${wanted}.exe`;
      const hits = env.processes.filter((p) => (pidAt >= 0 ? p.pid === Number(wanted) : p.image === image));
      if (!hits.length) return done(`ERROR: The process "${wanted}" was not found.`);
      for (const p of hits) {
        if (p.pid === SYSTEM_PID) return act({ type: 'hang' });
        say(`SUCCESS: The process "${p.image}" with PID ${p.pid} has been ended.`);
        act({ type: 'kill', windowId: p.windowId });
      }
      return result;
    }

    case 'start': {
      // `start "" name` is how it was typed to get round titles with spaces
      const target = args.filter(Boolean).join(' ');
      if (!target) return done('Start what? For example:', `    ${programNames().join('  ')}`);
      const appId = resolveApp(target) ?? (() => {
        const found = lookup(env.root, env.cwd, target);
        return found?.node.kind === 'file' ? found.node.appId ?? null : null;
      })();
      return appId ? act({ type: 'open', appId }) : done(`The system cannot find the file ${target}.`);
    }

    case 'hire': {
      const who = args.join(' ').trim().toLowerCase();
      if (who && !/^(dominik( machowiak)?|me|him)$/.test(who)) return done(`${args.join(' ')} is not on this computer. Dominik is: hire dominik`);
      say('Good idea. Opening a new message to Dominik.');
      return act({ type: 'open', appId: 'contact' });
    }

    case 'format':
      return done('Format drive C:? That would erase the projects, the CV and a half-finished game of solitaire.',
        'Thank you for asking, but no.');

    case 'sudo':
      return done('This is the wrong system for that. There is no sudo here.');

    case 'del': case 'erase': case 'rm': case 'rd': case 'rmdir': case 'deltree':
    case 'md': case 'mkdir': case 'ren': case 'rename': case 'copy': case 'xcopy': case 'move':
      return done('Access is denied. This disk is read-only.');

    case 'shutdown':
      return done('To switch this computer off, use Turn Off Computer in the Start menu.');

    case 'net':
      return done('No messages can be sent from here. The messenger on this computer is Skajp: start skajp');

    case 'winver':
      return done('', 'DominikOS [Version 0.1]');
    case 'regedit':
      return done('The registry is closed for stocktaking. Nothing in there needs changing.');
    case 'calc':
      return done('There is no calculator on this computer. Fingers still work.');

    case 'c:':
      return result;
    case 'd:':
      return done('The games disc is in the games folder: cd \\games');
  }

  // a file in this folder, or the name of a program, typed on its own
  const found = lookup(env.root, env.cwd, text.trim());
  if (found?.node.kind === 'file') {
    return found.node.appId
      ? act({ type: 'open', appId: found.node.appId })
      : done(...(await contents(found.node, env.read)));
  }
  // `notepad readme.txt`: the program opens even though it takes no file
  const appId = resolveApp(text.trim()) ?? resolveApp(word);
  if (appId) return act({ type: 'open', appId });
  return done(`'${word}' is not recognized as a command or a program.`, 'Type help for the list.');
}
