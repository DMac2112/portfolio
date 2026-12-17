# What the round 9 deploy changes

For the rule "say what changes for live visitors, then wait". Nothing here is live yet.

## TL;DR

- **Only the hidden preview page `/v2/` changes.** The main page `/`, `/os/`, Frostbyte and the game stay the same.
- `/v2/` is hidden from Google (`noindex`) and linked from nowhere, so normal visitors won't notice anything.
- No saved data, forms or accounts are affected.

## What a visitor to `/v2/` sees

| Where | Before | After |
|---|---|---|
| Work section, look F (`/v2/?layout=f`) | Scrolling moves past the projects; you click a name to switch | Scrolling stops on Work and steps through the projects one at a time, with an opening animation. After the last project the page scrolls on as normal. Scrolling up steps back |
| Work section, look C (`/v2/?layout=c`), windows about 1000–1100px wide | The project text could cover the project names | The text block grows so the text and the names no longer overlap |
| Looks A, D, E and the default look (D) | — | No change |
| Phones and tablets (below 1000px) | — | No change: they keep the tab layout |
| People who turned on "reduce motion" | — | Look F switches projects instantly, with no animation |

## What does not change

- The default look stays **D**. The look switch is still there for testing.
- `/` (the main page), `/os/`, `/frostbyte/`, `/game1/`.
- The project texts, testimonials, pictures and links.

## How the deploy works

- Command: `node scripts/deploy.mjs --skip-os` (builds the site, publishes it, then commits and pushes the source).
- Files that change: `src/v2/v2.ts` (look F scrolling), `src/v2/v2.css` (look C fix). The `plans/` notes are not part of the site.
- Also in the working tree, so it ships with the deploy: `src/layouts/Base.astro` + new `src/components/SeoHead.astro` (merge prep). The built `/` page is byte-identical, so visitors see no difference.
- Also shipping (28 Nov checks, nothing visible changes): the sitemap drops `/v2/` (`astro.config.mjs`); the Google profile data gains your degree and language (`SeoHead.astro`); the two badge images on `/v2/` load lazily (`WorkSlider.astro`). See `PERF.md` and `SEO.md`.
- Undo: deploy the previous commit again (`ccd68cf`).
- Checks after the deploy: the live `/v2/` matches the build, and `/os/` still loads.

**Waiting for Dominik's "deploy".**
