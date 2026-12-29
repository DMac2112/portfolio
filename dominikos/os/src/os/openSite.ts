// Dominik's own websites open in DM Explorer, everything else in its own browser tab.
import type { MouseEvent } from 'react';
import { useOSStore } from './store/osStore';
import { realAddress, realSite } from './apps/browser/realSites';

/** False when DM Explorer does not know the address. */
export function openInExplorer(url: string, trigger?: HTMLElement | null): boolean {
  if (!realSite(url)) return false;
  useOSStore.getState().open('explorer', { trigger: trigger ?? undefined, props: { url: realAddress(url) } });
  return true;
}

export function openSite(url: string, trigger?: HTMLElement | null): void {
  if (!openInExplorer(url, trigger)) window.open(url, '_blank', 'noopener');
}

/** For links in a document. With Ctrl, Cmd, Shift or the middle button they stay ordinary links. */
export function onSiteLink(e: MouseEvent): void {
  if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  const link = (e.target as Element).closest<HTMLAnchorElement>('a[href]');
  if (link && openInExplorer(link.href, link)) e.preventDefault();
}
