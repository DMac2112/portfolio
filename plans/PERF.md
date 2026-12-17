# PERF

**TL;DR:** Site is already fast. Only one safe fix existed (2 badge images on /v2/); v2 mobile went 82 -> 92 (LCP 5.0s -> 3.4s, partly run noise). Nothing else was pixel-safe.

Tool: Lighthouse CLI (Google, Apache-2.0), local `astro preview`. `/` stands in for `/classic/` (doesn't exist yet).

## Scores (Perf / A11y / Best Practices / SEO)

| Page | Device | Before | After |
|---|---|---|---|
| / | mobile | 99 / 94 / 100 / 100 | 98 / 94 / 100 / 100 |
| / | desktop | 100 / 94 / 100 / 100 | 100 / 94 / 100 / 100 |
| /v2/ | mobile | 82 / 100 / 100 / 58 | 92 / 100 / 100 / 58 |
| /v2/ | desktop | 99 / 100 / 100 / 58 | 100 / 100 / 100 / 58 |

/ mobile 99->98 is run noise (file untouched; CLS 0.081 vs 0.087 from the animated hero cells).
/v2/ SEO 58: page is not crawlable / has no meta description (SEO files are another agent's job).

## Fixes applied
- `src/v2/WorkSlider.astro:93-94` - the two credential badges got `width`/`height` (real file sizes), `loading="lazy"`, `decoding="async"`. CSS (`height:28px;width:auto`) still sets the shown size, so no visual change. Removes the "unsized image" flag and stops the big PNG loading up front.
- Screenshots at 1440 before/after: /v2/ byte-identical. / differs only in random hero grid cells and lazy About photos (home code untouched); layout matches.

## Already fine (no change needed)
Home images already use Astro `<Image>` with sizes + lazy (Hero images eager on purpose). Fonts are Fontsource (swap by default) and are found within ~50 ms.

## Bigger opportunities, not applied
- **Badge PNGs are huge for a 28px icon:** `src/assets/content/skill-mc-email-specialist.png` is 1600x1568 (~255 KB). Needs a resize/recompress; no oxipng/optipng/cwebp on this Mac, and resizing is not pixel-identical. Biggest remaining win.
- **v2 mobile LCP is the big "MACHOWIAK" heading (text animated in by `v2.ts`/`v2.css`)**; it is slow because of the intro animation, not loading. Off limits here.
- **v2 render-blocking `v2.css` (~150 ms):** inline or split it; off limits here.
- **Unused JavaScript (~150 ms, v2 mobile):** `v2.ts` bundle (~68 KB); code-split. Off limits here.
- Home accessibility 94 (contrast, target size) needs a design decision.

## 28 Nov: email badge resized (P12)

- `src/assets/content/skill-mc-email-specialist-64.png` (65×64, 7,146 bytes) replaces the 1600×1568 file (255,581 bytes) on `/v2/`. **Saves ~248 KB (−97%).** `WorkSlider.astro:14` and `:93`.
- It's shown at 28px tall, so 64px covers 2× screens.
- The original file is kept, nothing deleted.
- Proof: before/after screenshots of the credentials row at 390 and 1440 (2× pixel density) look the same: same size (888×206), and the badge is equally sharp.
- The 3 patches in `plans/patches/` still apply in order, and the build passes.
