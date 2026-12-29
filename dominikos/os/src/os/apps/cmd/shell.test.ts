import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { byId } from '../../registry';
import { buildTree, drawTree, lookup } from './fs';
import { formatCv, formatPage, type Job } from './format';
import { completions } from './complete';
import { HISTORY_LIMIT, recall, remember } from './history';
import { resolveApp, programNames } from './launch';
import { pidFor, processList, type Process } from './processes';
import { execute, type ShellEnv } from './shell';

const PUBLIC = path.resolve(__dirname, '../../../../public');
const read = async (url: string) => readFileSync(path.join(PUBLIC, url.replace(/^\/os\//, '').split('?')[0]), 'utf8');
const root = buildTree();

const processes: Process[] = [
  { pid: 4, image: 'system.exe', title: '', windowId: 'system' },
  { pid: 1004, image: 'notepad.exe', title: 'readme.txt - Notepad', windowId: 'win-1-abc' },
];

const env = (over: Partial<ShellEnv> = {}): ShellEnv => ({
  root, cwd: [], color: '07', now: new Date(2026, 11, 27, 14, 5, 9), user: 'guest', processes, read, ...over,
});
const run = (line: string, over?: Partial<ShellEnv>) => execute(line, env(over));
const text = async (line: string, over?: Partial<ShellEnv>) => (await run(line, over)).out.join('\n');

describe('the disk', () => {
  it('holds the CV, the projects and the programs the desktop ships', () => {
    const tree = drawTree(root).join('\n');
    for (const name of ['cv.pdf', 'cv.txt', 'readme.txt', 'skills.txt', 'rubicall.txt', 'welcom-inn.txt', 'mines.exe', 'skajp.exe']) {
      expect(tree).toContain(name);
    }
  });

  it('resolves .., backslashes, the drive letter and any case', () => {
    expect(lookup(root, ['projects'], '..')?.path).toEqual([]);
    expect(lookup(root, [], 'C:\\PROJECTS\\RubiCall.TXT')?.path).toEqual(['projects', 'rubicall.txt']);
    expect(lookup(root, ['games'], '\\projects/')?.path).toEqual(['projects']);
    expect(lookup(root, [], '..\\..')?.path).toEqual([]);
    expect(lookup(root, [], 'nowhere')).toBeNull();
  });

  it('prints the same experience the Experience app shows', async () => {
    const jobs = JSON.parse(await read(byId('experience')!.data!)) as Job[];
    const out = await text('type cv.txt');
    for (const j of jobs) {
      expect(out).toContain(j.role);
      if (j.org) expect(out).toContain(j.org);
    }
    expect(out.indexOf(jobs[jobs.length - 1].role)).toBeLessThan(out.indexOf(jobs[0].role));
  });

  it('can read every file that says it is text', async () => {
    const walk = (dir: typeof root, at: string[]): string[] =>
      dir.children.flatMap((c) => (c.kind === 'dir' ? walk(c, [...at, c.name]) : c.url ? [`type \\${[...at, c.name].join('\\')}`] : []));
    for (const line of walk(root, [])) {
      const out = await text(line);
      expect(out.length, line).toBeGreaterThan(40);
      expect(out, line).not.toMatch(/\bwindows\b.*trademark|microsoft|could not be read/i);
    }
  });

  it('strips markup from pages', () => {
    expect(formatPage('---\ntitle: T\ntech: [A, B]\n---\n\n## H\n\n**bold** [site](https://x.y)\n\n---\n\n*A trademark note.*'))
      .toEqual(['T', 'Built with: A, B', '', 'H', '', 'bold https://x.y']);
    expect(formatCv('[{"year":"2021–2022","role":"R","body":"It’s"}]')).toContain("It's");
  });
});

describe('commands', () => {
  it('moves around', async () => {
    expect((await run('cd projects')).cwd).toEqual(['projects']);
    expect((await run('cd..', { cwd: ['projects'] })).cwd).toEqual([]);
    expect((await run('CD \\', { cwd: ['games'] })).cwd).toEqual([]);
    expect(await text('cd', { cwd: ['games'] })).toBe('C:\\games');
    expect(await text('cd readme.txt')).toMatch(/invalid/);
    expect(await text('dir', { cwd: ['projects'] })).toContain('rubicall.txt');
    expect(await text('ls')).toContain('cv.txt');
    expect(await text('dir/w')).toContain('[projects]');
  });

  it('echoes exactly, and says when the clock says', async () => {
    expect(await text('echo  two  spaces "here"')).toBe(' two  spaces "here"');
    expect(await text('echo')).toBe('ECHO is on.');
    expect(await text('echo.')).toBe('');
    expect(await text('date')).toContain('27/12/2026');
    expect(await text('time')).toContain('14:05:09');
    expect(await text('whoami')).toBe('dominikos\\guest');
    expect(await text('whoami', { user: 'anna' })).toBe('dominikos\\anna');
    expect(await text('ver')).toContain('DominikOS');
  });

  it('starts programs by name, by file and on their own', async () => {
    const opened = async (line: string) => (await run(line)).effects[0];
    expect(await opened('start cv')).toEqual({ type: 'open', appId: 'resume' });
    expect(await opened('START "" cv.pdf')).toEqual({ type: 'open', appId: 'resume' });
    expect(await opened('notepad')).toEqual({ type: 'open', appId: 'notepad' });
    expect(await opened('start c:\\')).toEqual({ type: 'open', appId: 'my-computer' });
    expect(await opened('notepad readme.txt')).toEqual({ type: 'open', appId: 'notepad' });
    expect(await opened('taskmgr.exe')).toEqual({ type: 'open', appId: 'taskmgr' });
    expect(await opened('cv.pdf')).toEqual({ type: 'open', appId: 'resume' });
    expect(await text('start nothing')).toContain('cannot find');
    expect(await text('xyzzy')).toContain('not recognized');
  });

  it('lists and ends tasks, and hangs on system.exe', async () => {
    expect(await text('tasklist')).toContain('notepad.exe');
    expect((await run('taskkill /f /im notepad.exe')).effects).toEqual([{ type: 'kill', windowId: 'win-1-abc' }]);
    expect((await run('taskkill /pid 1004')).effects).toEqual([{ type: 'kill', windowId: 'win-1-abc' }]);
    expect((await run('taskkill /im system.exe')).effects).toEqual([{ type: 'hang' }]);
    expect(await text('taskkill /im ghost')).toContain('not found');
  });

  it('reads the number after ping -n as a count, not as a host', async () => {
    expect((await run('ping -n 10 localhost')).effects[0]).toMatchObject({ host: 'localhost', count: 10 });
  });

  it('takes tree /f', async () => {
    expect(await text('tree /f')).toContain('readme.txt');
  });

  it('knows no program or host by the names JavaScript carries around', async () => {
    for (const name of ['constructor', '__proto__', 'tostring', 'valueof']) {
      expect((await run(`ping ${name}`)).effects, name).toEqual([]);
      expect((await run(`start ${name}`)).effects, name).toEqual([]);
    }
  });

  it('pings only this computer', async () => {
    expect((await run('ping localhost')).effects).toEqual([{ type: 'ping', host: 'localhost', ip: '127.0.0.1', count: 4 }]);
    expect((await run('ping -t 127.0.0.1')).effects[0]).toMatchObject({ count: Infinity });
    const away = await run('ping some-server.net');
    expect(away.effects).toEqual([]);
    expect(away.out.join()).toContain('could not find');
  });

  it('colours, then rains', async () => {
    expect((await run('color 0a')).effects).toEqual([{ type: 'color', color: '0a' }]);
    expect((await run('color a')).effects).toEqual([{ type: 'color', color: '0a' }]);
    expect((await run('color')).effects).toEqual([{ type: 'color', color: '07' }]);
    expect(await text('color 11')).toContain('cannot be the same');
    expect(await text('color /?')).toContain('light green');
    expect((await run('rain')).effects).toEqual([]);
    expect((await run('rain', { color: '0a' })).effects).toEqual([{ type: 'rain' }]);
  });

  it('refuses the dangerous ones politely', async () => {
    expect(await text('format c:')).toContain('no');
    expect((await run('format c:')).effects).toEqual([]);
    expect(await text('sudo rm -rf /')).toContain('wrong system');
    expect(await text('del cv.txt')).toContain('read-only');
    expect((await run('cls')).effects).toEqual([{ type: 'clear' }]);
    expect((await run('exit')).effects).toEqual([{ type: 'exit' }]);
    expect((await run('   ')).out).toEqual([]);
  });

  it('hire opens a message to Dominik, and only to him', async () => {
    for (const line of ['hire', 'hire dominik', 'HIRE Dominik']) {
      expect((await run(line)).effects, line).toEqual([{ type: 'open', appId: 'contact' }]);
    }
    expect((await run('hire bob')).effects).toEqual([]);
    expect(await text('hire bob')).toContain('hire dominik');
  });

  it('never names another company', async () => {
    for (const line of ['help', 'ver', 'ipconfig', 'vol', 'type about.txt', 'tree', 'start', 'net send x hi', 'color /?']) {
      expect(await text(line), line).not.toMatch(/microsoft|windows|ms-dos/i);
    }
  });
});

describe('tab completion', () => {
  it('completes commands, then files and folders', () => {
    expect(completions('ta', root, [])).toEqual(['taskkill', 'tasklist']);
    expect(completions('type cv', root, [])).toEqual(['type cv.pdf', 'type cv.txt']);
    expect(completions('cd pro', root, [])).toEqual(['cd programs', 'cd projects']);
    expect(completions('type projects\\ru', root, [])).toEqual(['type projects\\rubicall.txt']);
    expect(completions('type ru', root, ['projects'])).toEqual(['type rubicall.txt']);
    expect(completions('cd cv', root, [])).toEqual([]);
    expect(completions('read', root, [])).toEqual(['readme.txt']);
    expect(completions('', root, [])).toEqual([]);
  });

  it('offers program names after start', () => {
    expect(completions('start pai', root, [])).toEqual(['start paint']);
  });

  it('only offers names that open something', () => {
    for (const name of programNames()) expect(resolveApp(name), name).not.toBeNull();
  });
});

describe('history', () => {
  it('walks up and down and keeps the half-typed line', () => {
    const past = remember(remember(remember([], 'dir'), 'dir'), '  ');
    expect(past).toEqual(['dir']);
    const two = remember(past, 'ver');
    let at = recall(two, 2, -1, 'typ');
    expect(at).toEqual({ at: 1, line: 'ver' });
    at = recall(two, at.at, -1, 'typ');
    at = recall(two, at.at, -1, 'typ');
    expect(at).toEqual({ at: 0, line: 'dir' });
    expect(recall(two, 1, 1, 'typ')).toEqual({ at: 2, line: 'typ' });
  });

  it('is capped', () => {
    let past: string[] = [];
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) past = remember(past, `echo ${i}`);
    expect(past).toHaveLength(HISTORY_LIMIT);
  });
});

describe('processes', () => {
  it('has a stable id per window and always system.exe', () => {
    expect(pidFor('win-a-xyz')).toBe(pidFor('win-a-other'));
    expect(processList({})).toEqual([{ pid: 4, image: 'system.exe', title: '', windowId: 'system' }]);
  });
});
