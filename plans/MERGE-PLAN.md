# MERGE-PLAN: one portfolio page from `/` and `/v2`

Plan only. Nothing here is built yet. Every step that changes the live site waits for Dominik's "deploy".

## TL;DR

- **Recommended base: `/v2`.** Dominik already called it "the base going forward", it has the newer Work section (looks A/C/D/E/F), and it is self-contained in `src/v2/`.
- Bring three things across from `/`: **About**, **Experience/Skills detail** and **SEO/meta from `Base.astro`**.
- Then make `/v2` the home page and keep the old page reachable for a while at `/classic/` (hidden, noindex).
- Open decisions for Dominik are at the bottom.

## What each page has today

| Part | `/` (main, `src/pages/index.astro`) | `/v2` (`src/pages/v2.astro` + `src/v2/*`) |
|---|---|---|
| Layout / head | `layouts/Base.astro` (full SEO meta) | `v2/V2Layout.astro` (noindex, carbon/light theme switch) |
| Nav | `components/Navbar.astro` | `v2/Nav.astro` with the scrolling tool/skill strip (`SkillStrip.astro`) |
| Opening | `sections/Hero.astro` | `v2/Landing.astro`: huge name + pixel Dominik sprite, docks into Work |
| About | `sections/About.astro` (`about.json`, 4 cards) | none |
| Work | `sections/Work.astro`, rotating tabs (`work.json`) | `v2/WorkSlider.astro` (`v2-work.json`): live captures, testimonials inside each project, 5 test looks |
| Experience | inside `sections/Skills.astro` (`experience.json`) | `v2-experience.json`, shown after Work |
| Skills | `sections/Skills.astro` (`skills.json`, 18-item strip) | names only, in the nav strip |
| Testimonials | `sections/Testimonials.astro` | merged into each Work project |
| DominikOS | `sections/OsShowcase.astro` + `components/OsLaunch.astro` | `v2/OsTrailer.astro` + `v2/OsFinale.astro` (attract-mode trailer, boot finale) |
| Contact | `sections/Contact.astro` | `v2/ContactWindow.astro` (chat-style window with the sprite) |
| Motion | `components/SignatureMotion.astro`, `Rails.astro` | GSAP + ScrollTrigger + Flip + Lenis in `v2/v2.ts` |

## Why `/v2` is the base

1. It is the newer design and the one Dominik is actively choosing looks for.
2. Its Work section already carries the testimonials and the live site captures, the two strongest proof points.
3. The OS trailer and boot finale make site → DominikOS → Frostbyte read as one product, which `/` does less directly.
4. It is isolated (`src/v2/`, `v2-*.json`), so moving it to `/` is a page swap, not a rewrite.

What `/` does better and must not be lost: the About copy (Dominik rewrote it on 14 Nov), the fuller Experience list and the SEO head.

## Steps, in order

1. **Pick the Work look.** Dominik picks one of A, C, D, E, F. Remove the test switch and the unused looks (everything marked `TEMP: remove once Dominik picks a layout`), after a removal check with him.
2. **About.** Add a short About block to `/v2` after the Landing, using `about.json` word for word (his voice, no new copy). Design it inside the v2 system, not as the old cards.
3. **Experience and skills.** Check `v2-experience.json` against `experience.json`; add any missing roles. Decide whether skills stay only in the nav strip or get a small section (decision 2 below).
   - ✅ *Prep done (28 Nov):* compared. All jobs are already in v2 (Marketing Cloud job, Welcom-Inn, Rubicall, Hawthorne; v2 has more than `/`). Education is in v2 too: the credentials line under Experience reads "BSc Computing and IT, The Open University, 2018–2021". Nothing to add.
4. **Head and SEO.** Move the meta, Open Graph and structured data from `Base.astro` into `V2Layout.astro`; drop `noindex`.
   - ✅ *Prep done (28 Nov):* the SEO tags now live in `src/components/SeoHead.astro`, and `Base.astro` uses it. The built `/` page is byte-identical to before. At the swap, V2Layout adds `<SeoHead …>` and removes its `noindex` line. Until then `/v2` stays `noindex`.
5. **Swap the pages.** `src/pages/index.astro` renders the v2 page; the old page moves to `src/pages/classic.astro` with `noindex`. Keep `/v2/` as a redirect to `/` so shared links still work.
6. **Check.** Build, then the existing checks: sizes 1280–2560 desktop, 375/390 phones, 768 tablet, light theme, no horizontal scroll, no console errors, `/os/` still 200, Landing → Work dock still lands at 56px.
7. **Deploy** only after Dominik's "deploy" (`node scripts/deploy.mjs --skip-os`), then verify live.
8. **Later clean-up (separate, asks first):** delete `/classic/`, `sections/*`, `components/Navbar.astro`, `Rails.astro`, `SignatureMotion.astro` and the unused CSS once he is happy, after a removal check.

## Needs Dominik

1. **Which Work look stays** (A, C, D, E or F). F now scroll-steps through projects; not live yet.
2. **Skills:** nav strip only, or nav strip plus a small skills section?
3. **About:** keep the 14 Nov text as is, or a shorter version for v2?
4. **Old page:** keep at `/classic/` for a few weeks, or remove at the swap?