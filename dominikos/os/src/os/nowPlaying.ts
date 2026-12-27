// Tiny decoupled pub/sub for tray now-playing indicator so AmpDeck stays 100% lazy-loaded.
import { useSyncExternalStore } from 'react';

export interface NowPlayingState {
  playing: boolean;
  title: string;
  appId: string;
}

let state: NowPlayingState = { playing: false, title: '', appId: 'ampdeck' };
const listeners = new Set<() => void>();

export function setNowPlaying(next: Partial<NowPlayingState>): void {
  const merged: NowPlayingState = { ...state, ...next };
  if (merged.playing === state.playing && merged.title === state.title && merged.appId === state.appId) return;
  state = merged;
  for (const fn of listeners) fn();
}

export function getNowPlaying(): NowPlayingState {
  return state;
}

export function subscribeNowPlaying(cb: () => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

export function useNowPlaying(): NowPlayingState {
  return useSyncExternalStore(subscribeNowPlaying, getNowPlaying, getNowPlaying);
}
