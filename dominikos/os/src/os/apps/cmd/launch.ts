// What you may type after `start`, in the Run box, or on its own at the prompt.
import { AppRegistry } from '../../registry';

// the first name is the one shown in the file tree and offered by Tab
const NAMES: Record<string, string[]> = {
  resume: ['cv', 'resume'],
  about: ['about'],
  skills: ['skills'],
  testimonials: ['testimonials'],
  experience: ['experience'],
  contact: ['contact', 'email', 'mail'],
  notepad: ['notepad', 'readme'],
  paint: ['paint', 'mspaint', 'pbrush'],
  dialtone: ['skajp', 'chat', 'messenger'],
  explorer: ['explorer', 'browser', 'internet', 'iexplore'],
  cmd: ['cmd', 'command'],
  taskmgr: ['taskmgr'],
  run: ['run'],
  games: ['games'],
  'my-projects': ['projects', 'my-projects'],
  'my-computer': ['computer', 'mycomputer', 'c:', 'c:\\'],
  'recycle-bin': ['recyclebin', 'bin'],
  pinball: ['pinball'],
  mines: ['mines', 'minesweeper', 'winmine'],
  pasjans: ['solitaire', 'sol', 'pasjans'],
  freecell: ['freecell'],
  pajak: ['spider', 'pajak'],
  kierki: ['hearts', 'kierki'],
  cards: ['cards'],
  game1: ['devdistrict'],
  'proj-rubicall': ['rubicall'],
  'proj-welcom-inn': ['welcom-inn'],
  'proj-arsmedica': ['arsmedica'],
  'proj-mern': ['mern'],
};

export const fileName = (appId: string): string => NAMES[appId]?.[0] ?? appId;

/** Names Tab offers. */
export const programNames = (): string[] =>
  Object.keys(NAMES).filter((id) => AppRegistry[id]).map(fileName).sort();

export function resolveApp(input: string): string | null {
  const name = input.trim().replace(/^"(.*)"$/, '$1').toLowerCase().replace(/\.(exe|lnk|pdf|txt)$/, '');
  if (!name) return null;
  const hit = Object.entries(NAMES).find(([, names]) => names.includes(name))?.[0];
  if (hit && AppRegistry[hit]) return hit;
  if (AppRegistry[name]) return name;
  return Object.values(AppRegistry).find((a) => a.title.toLowerCase() === name)?.id ?? null;
}
