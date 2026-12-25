import { execSync } from 'node:child_process';
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// The sources behind each address, for an honest <lastmod> in the sitemap: the last commit that
// touched them, or now if they have uncommitted edits (the deploy builds before it commits).
const SOURCES = {
  '/': 'src/data src/v2 src/components src/pages/index.astro',
  '/marketing-automation/': 'src/pages/marketing-automation.astro src/v2/mc.css src/v2/case.css src/assets/content/skill-mc-email-specialist.png',
  '/work/': 'src/data/case-studies.json src/data/v2-work.json src/data/testimonials.json src/pages/work src/v2/case.css',
  '/os/': 'dominikos/os/index.html dominikos/os/src dominikos/os/public',
  '/game1/': 'dominikos/game1',
  '/frostbyte/': 'dominikos/frostbyte',
};
const git = (args) => execSync(`git ${args}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
function lastmod(url) {
  const { pathname } = new URL(url);
  const key = Object.keys(SOURCES).filter((k) => pathname.startsWith(k)).sort((a, b) => b.length - a.length)[0];
  // A page no entry names would inherit the homepage's date, so it gets none instead.
  if (!key || (key === '/' && pathname !== '/')) return undefined;
  try {
    if (git(`status --porcelain -- ${SOURCES[key]}`)) return new Date().toISOString();
    return new Date(git(`log -1 --format=%cI -- ${SOURCES[key]}`)).toISOString();
  } catch {
    return undefined; // no git here: leave the date out rather than guess it
  }
}

// Static output (default): all Sanity content is fetched at build time in
// component frontmatter, so the deployed site is plain crawlable HTML.
export default defineConfig({
  site: 'https://dominikmachowiak.com',
  // The CSS is about 10 KB compressed: in the page it saves a round trip before the first paint.
  build: { inlineStylesheets: 'always' },
  // Static meta-refresh pages for old links. Netlify answers /marketing-cloud/ with a real 301 (public/_redirects).
  redirects: { '/v2': '/', '/marketing-cloud': '/marketing-automation/' },
  integrations: [
    sitemap({
      // /os/, /game1/ and /frostbyte/ are prebuilt apps vendored into public/ —
      // not Astro pages, so list them explicitly.
      customPages: [
        'https://dominikmachowiak.com/os/',
        'https://dominikmachowiak.com/game1/',
        'https://dominikmachowiak.com/frostbyte/',
      ],
      serialize: (item) => ({ ...item, lastmod: lastmod(item.url) }),
      // Keep noindex / redirect pages out of the sitemap (/v2/ is noindex
      // today and a redirect after the swap; /classic/ is noindex after it).
      filter: (page) => !/\/(v2|classic|marketing-cloud)\/?$/.test(page),
    }),
  ],
});
