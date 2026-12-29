import { describe, expect, it } from 'vitest';
import { useOSStore } from '../../store/osStore';
import { openInExplorer } from '../../openSite';
import { normalize } from './history';
import { realAddress, realSite } from './realSites';

describe('real websites in DM Explorer', () => {
  it('finds a site however its address is typed', () => {
    for (const typed of ['whir.pl', 'www.whir.pl', 'HTTP://WHIR.PL/', 'https://whir.pl/#top']) {
      expect(realAddress(normalize(typed))).toBe('https://whir.pl/');
    }
    expect(realAddress(normalize('rubicall.co.uk'))).toBe('https://www.rubicall.co.uk/');
    expect(realAddress('http://www.whir.pl/en/?a=1')).toBe('https://whir.pl/en/?a=1');
  });

  it('only has the home page of a site that is shown as a picture', () => {
    expect(realAddress('https://e-arsmedica.pl/kontakt/')).toBe('https://e-arsmedica.pl/');
  });

  it('does not take a look-alike or a made-up address for one of them', () => {
    for (const url of ['https://whir.pl.example.com/', 'https://not-whir.pl/', 'https://arsmedica.pl/', 'https://www.linkedin.com/', 'search:whir', 'javascript:alert(1)']) {
      expect(realSite(url)).toBeUndefined();
      expect(realAddress(url)).toBe(url);
      expect(openInExplorer(url)).toBe(false);
    }
  });

  it('sends the open DM Explorer window to the next site instead of opening a second one', () => {
    useOSStore.getState().closeAll();
    expect(openInExplorer('https://whir.pl')).toBe(true);
    const [id] = useOSStore.getState().order;
    expect(useOSStore.getState().windows[id].props).toEqual({ url: 'https://whir.pl/' });
    expect(openInExplorer('https://www.rubicall.co.uk/')).toBe(true);
    expect(useOSStore.getState().order).toEqual([id]);
    expect(useOSStore.getState().windows[id].props).toEqual({ url: 'https://www.rubicall.co.uk/' });
    useOSStore.getState().closeAll();
  });
});
