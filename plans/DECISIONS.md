# Decisions for Dominik: one page

**Paste this to accept every recommendation:**

```
F, deploy, 2a 3a 4a, og-a
```

Or change any letter. Nothing below is live until you say "deploy".

| # | Question | Recommended | What visitors see |
|---|---|---|---|
| 1 | Which Work look stays? | **F** (scroll steps through projects) | See below |
| — | Deploy round 9 to the hidden `/v2/`? | **Yes** | Only `/v2/` changes; see `WHAT-CHANGES-round9.md` |
| 2 | Skills: nav strip only, or strip plus a section? | **a: strip only** | No change |
| 3 | About: 14 Nov text as is, or shorter? | **a: as is** | New About block after Work, your exact words |
| 4 | Old page: keep at `/classic/` or remove? | **a: keep for a few weeks** | `/v2/` becomes the home page |

Also worth a look (no reply needed now): the site settings say your address is `dominikmachowiak.com`, so Google and share links point there, not at `dmac2112.github.io`. Fine if you own that domain; see `SEO.md`. The share image is 500×500 (square card); a 1200×630 one would show bigger on LinkedIn.

**Share image (new, optional):** which picture shows when someone shares your link? Both are 1200×630 and use only real content.
- **og-a (recommended):** `plans/og/og-a-landing.png`, your purple landing with the big name and the pixel you. It matches what people see when they click.
- **og-b:** `plans/og/og-b-os-window.png`, your name and intro next to the DominikOS boot window.
- Or **keep** today's square photo. Add `og-a`, `og-b` or `keep` to your reply.

⚠️ Spotted: `public/logo192.png` and `logo512.png` (the app/home-screen icons) are the **React logo**. You asked for React to be removed. I can swap them for the DM icon after your OK.

(Education was decision 5. It's gone: `/v2/` already shows "BSc Computing and IT, The Open University, 2018–2021".)

## 1. Work look: A, C, D, E or F

Side by side: `plans/work-looks-sheet.html`.

- **F (recommended):** you said "F is good if scrolling did an animation and went to the next project". Round 9 does exactly that.
- **D:** today's default. Choosing it changes nothing.
- **A, C, E:** each would become the default with a one-line change.
- After the pick, the test switch and the other looks get removed in a separate step. I'll list what goes and you confirm before anything is deleted.

Patch: `plans/patches/look-f.patch` (default `d` → `f`).

## Deploy round 9

- **Yes (recommended):** the hidden `/v2/` gets the look F scrolling and the look C fix. `/`, `/os/` and Frostbyte don't change.
- **No:** nothing changes.

## 2. Skills

- **a (recommended):** keep the moving tool strip in the nav. It already has the logos you asked for (Claude Code, Cursor, Antigravity, Codex, Copilot, VS Code). No patch.
- **b:** add a small skills section as well. That needs a design round first.

## 3. About

- **a (recommended):** your 14 Nov text, word for word (`about.json`), as an About block after Work (before the DominikOS finale). It doesn't go right after the landing because there the landing→Work scroll jump would skip it. Patch: `plans/patches/about.patch`.
- **b:** a shorter version. You'd write or approve the new text first.

## 4. Old page and the swap

- **a (recommended):** `/v2/` becomes the home page `/`. The old page moves to `/classic/`, hidden from Google. `/v2/` links redirect to `/`. The SEO tags (title, Google preview, share card) move over. Patch: `plans/patches/swap.patch`.
- **b:** the same swap, but the old page is removed at once (later clean-up step, with a removal check).

⚠️ The swap changes the **live home page** on the next deploy. It's the big one.

## Apply / undo (run in `portfolio-rework`, in this order)

Checked 28 Nov: all 3 apply cleanly in a throwaway copy and the build passes. The home page then shows all 4 About texts word for word, has no `noindex` and has the Google/share tags. `/classic/` is `noindex` and `/v2/` redirects to `/`.

```bash
git apply plans/patches/look-f.patch
```
```bash
git apply plans/patches/about.patch
```
```bash
git apply plans/patches/swap.patch
```

Undo, in reverse order:

```bash
git apply -R plans/patches/swap.patch
```
```bash
git apply -R plans/patches/about.patch
```
```bash
git apply -R plans/patches/look-f.patch
```
