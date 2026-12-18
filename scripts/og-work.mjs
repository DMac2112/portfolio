// Draws the 1200×630 share image for each case study, in the same system as public/og-image.png:
// one flat project colour, the lead line small at the top left, the project name huge at the bottom,
// and the client's own page bleeding off the right edge as it does on the case-study page.
// Run from this folder: node scripts/og-work.mjs  (needs the playwright-core path below)
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const pwPath = process.env.PLAYWRIGHT_CORE || '/Users/dom/.npm/_npx/e41f203b7505f1fb/node_modules/playwright-core/index.mjs';
const pw = (await import(pwPath)).default;
const root = resolve('.');
const studies = JSON.parse(readFileSync('src/data/case-studies.json', 'utf8'));
const work = JSON.parse(readFileSync('src/data/v2-work.json', 'utf8'));
const font = pathToFileURL(resolve('node_modules/@fontsource-variable/host-grotesk/files/host-grotesk-latin-wght-normal.woff2')).href;
const colours = { dominikos: '#2F71CD' };
mkdirSync('public/og', { recursive: true });

const browser = await pw.chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
for (const s of studies) {
  const accent = colours[s.slug] || work.find((w) => w.id === s.slug).accent;
  const shot = pathToFileURL(resolve('public' + s.media.src)).href;
  const desktop = s.media.kind === 'desktop';
  const html = resolve(tmpdir(), `og-${s.slug}.html`);
  writeFileSync(html, `<!doctype html><html><head><style>
    @font-face { font-family: HG; src: url('${font}') format('woff2'); font-weight: 100 900; }
    * { margin: 0; box-sizing: border-box; }
    body { width: 1200px; height: 630px; overflow: hidden; background: ${accent}; color: #FFFBF5; font-family: HG, sans-serif; position: relative; }
    .lead { position: absolute; left: 40px; top: 84px; width: 560px; font-size: 25px; line-height: 1.45; font-weight: 450; }
    .name { position: absolute; left: 34px; bottom: 26px; font-size: ${desktop ? 132 : 124}px; font-weight: 750; line-height: .86; letter-spacing: -.045em; text-transform: uppercase; white-space: nowrap; }
    .page { position: absolute; left: 744px; top: 64px; width: 520px; height: 640px; overflow: hidden; border-radius: 8px 0 0 0; background: #fff; }
    .page img { display: block; width: ${desktop ? '920px' : '100%'}; height: auto; }
  </style></head><body>
    <p class="lead">${s.lead}</p>
    <div class="page"><img src="${shot}"></div>
    <p class="name">${s.h1}</p>
  </body></html>`);
  // A file:// page, so the font and the screenshot load from disk.
  await page.goto(pathToFileURL(html).href, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  // Shrink the name until it ends before the client's page starts.
  const fits = await page.evaluate(() => {
    const name = document.querySelector('.name');
    let size = parseFloat(getComputedStyle(name).fontSize);
    while (name.getBoundingClientRect().right > 712 && size > 60) name.style.fontSize = `${--size}px`;
    return `${Math.round(name.getBoundingClientRect().right)} px at ${size}px, font ${document.fonts.check('750 20px HG')}`;
  });
  await page.screenshot({ path: `public/og/work-${s.slug}.jpg`, type: 'jpeg', quality: 86 });
  console.log(s.slug, accent, 'name ends at', fits);
}
await browser.close();
