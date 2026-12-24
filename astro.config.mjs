import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// Static output (default): all Sanity content is fetched at build time in
// component frontmatter, so the deployed site is plain crawlable HTML.
export default defineConfig({
  site: 'https://dominikmachowiak.com',
  // The CSS is about 10 KB compressed: in the page it saves a round trip before the first paint.
  build: { inlineStylesheets: 'always' },
  // Static meta-refresh page at /v2/ for old links.
  redirects: { '/v2': '/' },
  integrations: [
    sitemap({
      // /os/ and /game1/ are prebuilt apps vendored into public/ —
      // not Astro pages, so list them explicitly.
      customPages: [
        'https://dominikmachowiak.com/os/',
        'https://dominikmachowiak.com/game1/',
      ],
      // Keep noindex / redirect pages out of the sitemap (/v2/ is noindex
      // today and a redirect after the swap; /classic/ is noindex after it).
      filter: (page) => !/\/(v2|classic)\/?$/.test(page),
    }),
  ],
});
