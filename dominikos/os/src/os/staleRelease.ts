// After a release, an open desktop asks for code files that no longer exist. Vite reports that as
// `vite:preloadError`; reload once to pick up the new build. The sessionStorage flag is never
// cleared, so one tab can never loop; without storage there is no automatic reload at all.
const KEY = 'dmos.v1.staleReload';

type Host = Pick<Window, 'addEventListener' | 'sessionStorage' | 'location'>;

export function reloadOnceForMissingChunk(host: Host): void {
  host.addEventListener('vite:preloadError', (event) => {
    try {
      if (host.sessionStorage.getItem(KEY)) return;
      host.sessionStorage.setItem(KEY, '1');
    } catch {
      return;
    }
    event.preventDefault();
    host.location.reload();
  });
}
