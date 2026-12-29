// The real websites that open inside DM Explorer. A site can only be shown here when its own server
// allows this page to frame it (CSP frame-ancestors). The others appear as a picture of their home
// page with a button to the real one.
export interface RealSite {
  url: string;
  title: string;
  favicon: string;
  about: string;
  picture?: string;
}

export const PORTFOLIO_URL = 'https://dominikmachowiak.com/';

export const REAL_SITES: readonly RealSite[] = [
  { url: 'https://whir.pl/', title: 'whir.pl', favicon: '/os/icons/ie-doc.svg', about: 'websites and automation' },
  { url: 'https://www.rubicall.co.uk/', title: 'RubiCall', favicon: '/os/icons/ie-doc.svg', about: 'a cleaning company in Belfast' },
  {
    url: 'https://welcom-inn.co.uk/', title: 'Welcom-Inn', favicon: '/os/icons/ie-doc.svg',
    about: 'a property management company in Belfast', picture: '/os/content/media/welcom-inn-page.webp',
  },
  {
    url: 'https://e-arsmedica.pl/', title: 'Arsmedica', favicon: '/os/icons/ie-doc.svg',
    about: 'a primary-care clinic in Kalisz, Poland', picture: '/os/content/media/arsmedica-page.webp',
  },
  { url: PORTFOLIO_URL, title: 'dominikmachowiak.com', favicon: '/os/icons/ie-doc.svg', about: "the webmaster's own site" },
];

const bare = (host: string): string => host.toLowerCase().replace(/^www\./, '');

function parse(url: string): URL | null {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u : null;
  } catch {
    return null;
  }
}

export function realSite(url: string): RealSite | undefined {
  const u = parse(url);
  return u ? REAL_SITES.find((s) => bare(new URL(s.url).hostname) === bare(u.hostname)) : undefined;
}

/** The address as the site itself writes it: https, with or without www. Anything else comes back
 *  unchanged. A pictured site only has its home page. */
export function realAddress(url: string): string {
  const site = realSite(url);
  const u = parse(url);
  if (!site || !u) return url;
  return site.picture ? site.url : new URL(site.url).origin + u.pathname + u.search;
}

export const siteHost = (site: RealSite): string => bare(new URL(site.url).hostname);
