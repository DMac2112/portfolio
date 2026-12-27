// The nudge and the status line, without the screen. Pure.
import { CONTACTS } from './contacts';

export const NUDGE_GAP_MS = 10_000;

/** Milliseconds left before another nudge may be sent; 0 means go ahead. */
export function nudgeWait(lastSent: number | null, now: number): number {
  return lastSent === null ? 0 : Math.max(0, NUDGE_GAP_MS - (now - lastSent));
}

const REPLIES: Record<string, string> = {
  dominik: 'Dominik is heads-down. A message through Contact reaches him; a nudge only shakes the glass.',
  paperclip: 'It looks like you are shaking me. Would you like help with that?',
  recruiter: 'Sorry, was that a yes? I have just one more quick question.',
  mum: 'Stop that. Are you eating properly?',
  brick: 'BZZZT. That was my vibration motor. Battery: 0%.',
  modem: 'KRRRSHH! You have shaken the line loose. Redialling.',
  support: 'Have you tried not nudging it?',
  sk8er: 'oi!! i was in the middle of a kickflip',
  goldfish: 'Earthquake! Wait. What earthquake?',
  y2k: 'Is it the year 2000? Did I miss it?',
  printer: 'PAPER JAM. Please do not shake the printer.',
  maze: 'The walls are moving. More than usual.',
  lunch: 'That was not me shaking the fridge.',
};

/** Each contact nudges back once; after that they have said their piece. */
export function nudgeReply(contactId: string, alreadyReplied: ReadonlySet<string>): string | null {
  if (alreadyReplied.has(contactId) || !CONTACTS.some((c) => c.id === contactId)) return null;
  return REPLIES[contactId] ?? null;
}

export const STATUS_MAX = 60;
export const READY_STATUSES = [
  'brb, mum needs the phone',
  'Do not disturb: downloading one song',
  'Same CD on repeat since Tuesday',
];
export const STATUS_KEY = 'dmos.v1.skajp.status';

export const cleanStatus = (text: string): string => text.replace(/\s+/g, ' ').trim().slice(0, STATUS_MAX);

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function loadStatus(store: () => Store = () => localStorage): string {
  try {
    return cleanStatus(store().getItem(STATUS_KEY) ?? '');
  } catch {
    return '';
  }
}

export function saveStatus(text: string, store: () => Store = () => localStorage): void {
  try {
    const line = cleanStatus(text);
    if (line) store().setItem(STATUS_KEY, line);
    else store().removeItem(STATUS_KEY);
  } catch {
    /* private mode: the line lasts until the window closes */
  }
}
