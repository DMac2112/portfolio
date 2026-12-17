# SEO technical check

## TL;DR
- JSON-LD, canonical, og/twitter tags, lang and robots.txt are sound. Checked on today's build and on a build with look-f + about + swap applied.
- **Decision for you:** `site` in astro.config.mjs is `https://dominikmachowiak.com`, so every canonical, og:url, sitemap entry and the robots.txt Sitemap line points at that domain. The site is live at https://dmac2112.github.io/. If the custom domain does not serve this site, change `site` to the github.io address, and the Sitemap line in `public/robots.txt`, before relying on canonicals. I did not change it. The swap patch edits the same file.
- **Image:** `/dominik.png` is 500x500, not 1200x630. Cards are `summary`, which suits a square image. A 1200x630 card is still a to-do, so that is not fixed.
- **Fixed in the real repo:** /v2/ was in the sitemap while noindex, and /classic/ would be after the swap (sitemap filter). Also added a degree credential, `inLanguage` and `og:locale`.
- Nothing committed, pushed or deployed.

## Checks (today / after swap)
| # | Check | Today | After swap |
|---|---|---|---|
| 1 | JSON-LD valid, @graph Person/WebSite/ProfilePage | PASS | PASS |
| 1 | @id links consistent (#person, #website, page#) | PASS | PASS (/classic/ gets its own #page id) |
| 1 | Person name/url/jobTitle/image/sameAs | PASS (sameAs = LinkedIn only) | PASS |
| 1 | alumniOf The Open University | PASS (CollegeOrUniversity, a subtype of EducationalOrganization) | PASS |
| 2 | og:title/description/url/type/image, twitter tags | PASS | PASS |
| 2 | og:image size | WARN 500x500 (target 1200x630) | WARN same |
| 2 | twitter:card | `summary` (matches the square image) | same |
| 3 | canonical absolute, per page | PASS (`https://dominikmachowiak.com/`, see decision above) | PASS: / = site root, /classic/ canonical to itself, /v2/ redirect canonical to / |
| 3 | /classic/ noindex | n/a | PASS (`noindex, nofollow`) |
| 3 | /v2/ today | noindex (PASS) | redirect page, noindex |
| 4 | sitemap excludes /classic/ and /v2/ | was FAIL (/v2/ listed); PASS after fix | was FAIL (/classic/ listed); PASS after fix |
| 4 | robots.txt exists, points to sitemap | PASS (`sitemap-index.xml`) | PASS |
| 4 | html lang on every page | PASS (en) | PASS |

Not editable here (vendored in public/): /os/ has its own head and JSON-LD without @graph. /frostbyte/ and /game1/ have no canonical or description. /game1/ is in the sitemap.

## Fixes applied (real repo)
- `astro.config.mjs:16-18`: sitemap `filter` drops /v2/ and /classic/. It sits after `customPages` so swap.patch's context still matches. No change needed in the patch.
- `src/components/SeoHead.astro:26-33`: `hasCredential` (BSc Computing and IT Software, The Open University). Facts are from src/data/experience.json.
- `src/components/SeoHead.astro:~46`: WebSite `inLanguage: 'en'`.
- `src/components/SeoHead.astro:79`: `og:locale en_GB`.

Proof: fresh copies of the fixed repo rebuilt. The sitemap has only /, /game1/, /os/ on both builds. `git apply --check` plus apply passed for look-f, about, swap in order. No patch needed regenerating.

## Proposals (wording only, not applied)
- Title now: "Dominik Machowiak | Salesforce Marketing Cloud & Front-End Developer". Fine, about 70 characters.
- Description now: "Dominik Machowiak — Salesforce Marketing Cloud Developer at my day job and front-end developer. See my projects, or boot DominikOS: my portfolio as an interactive desktop with a 2D game." About 185 characters, so Google cuts it near 155. Proposal: "Salesforce Marketing Cloud Developer at my day job and front-end developer. Browse my projects or boot DominikOS, my portfolio as an interactive desktop."
- Add the GitHub/other profile URLs to `sameAs` only when you confirm them. None exist in src/data besides LinkedIn.
- New 1200x630 social card (DominikOS screenshot, name, role). Then set `twitter:card` to `summary_large_image` and remove the TODO in SeoHead.
