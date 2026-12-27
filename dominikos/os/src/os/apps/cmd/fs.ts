// The disk the prompt walks: the same files, projects and programs the desktop already ships.
// Nothing is copied in here; a file says where its text is fetched from. Pure.
import { AppRegistry, byCategory, byId, folderChildren } from '../../registry';
import { fileName } from './launch';

export type Format = 'plain' | 'cv' | 'page';

export interface FsFile { kind: 'file'; name: string; url?: string; format?: Format; text?: string; appId?: string }
export interface FsDir { kind: 'dir'; name: string; children: FsNode[] }
export type FsNode = FsFile | FsDir;

const file = (name: string, rest: Omit<FsFile, 'kind' | 'name'>): FsFile => ({ kind: 'file', name, ...rest });
const dir = (name: string, children: FsNode[]): FsDir => ({ kind: 'dir', name, children });
const program = (appId: string): FsFile => file(`${fileName(appId)}.exe`, { appId });

function page(name: string, appId: string): FsFile[] {
  const url = byId(appId)?.content;
  return url ? [file(name, { url, format: 'page' })] : [];
}

export function buildTree(): FsDir {
  const projects = byId('my-projects');
  const experience = byId('experience')?.data;
  const readme = byId('notepad')?.content;
  return dir('C:', [
    dir('games', byCategory('games').filter((a) => a.id !== 'game1').map((a) => program(a.id))),
    dir('programs', ['notepad', 'paint', 'dialtone', 'explorer', 'cmd', 'taskmgr']
      .filter((id) => AppRegistry[id])
      .map(program)),
    dir('projects', (projects ? folderChildren(projects) : []).flatMap((p) => page(`${fileName(p.id)}.txt`, p.id))),
    dir('system', [file('system.exe', { text: 'This one keeps the computer running. Please do not end it.' })]),
    ...page('about.txt', 'about'),
    ...(byId('resume') ? [file('cv.pdf', { appId: 'resume' })] : []),
    ...(experience ? [file('cv.txt', { url: experience, format: 'cv' })] : []),
    ...(readme ? [file('readme.txt', { url: readme, format: 'plain' })] : []),
    ...page('skills.txt', 'skills'),
    ...page('testimonials.txt', 'testimonials'),
  ]);
}

export const pathString = (path: readonly string[]): string => `C:\\${path.join('\\')}`;

export interface Found { node: FsNode; path: string[] }

/** `..`, `\`, `C:\`, either slash, any case. */
export function lookup(root: FsDir, cwd: readonly string[], input: string): Found | null {
  let rest = input.trim().replace(/^"(.*)"$/, '$1').replace(/\//g, '\\');
  let path = [...cwd];
  const drive = /^c:/i.test(rest);
  if (drive) rest = rest.slice(2);
  if (rest.startsWith('\\')) path = [];
  let node: FsNode = root;
  for (const name of path) {
    const next: FsNode | undefined = (node as FsDir).children.find((c) => c.name === name);
    if (!next) return null;
    node = next;
  }
  const trail: FsNode[] = [];
  for (const part of rest.split('\\')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (!path.length) continue;
      path = path.slice(0, -1);
      node = path.reduce<FsNode>((at, name) => (at as FsDir).children.find((c) => c.name === name)!, root);
      continue;
    }
    if (node.kind !== 'dir') return null;
    const next: FsNode | undefined = node.children.find((c) => c.name.toLowerCase() === part.toLowerCase());
    if (!next) return null;
    trail.push(node);
    node = next;
    path.push(next.name);
  }
  return { node, path };
}

export function drawTree(node: FsDir, indent = ''): string[] {
  return node.children.flatMap((child, i) => {
    const last = i === node.children.length - 1;
    const line = `${indent}${last ? '└── ' : '├── '}${child.name}`;
    return child.kind === 'dir' ? [line, ...drawTree(child, indent + (last ? '    ' : '│   '))] : [line];
  });
}
