# AGENTS.md — Dev workflow for musikversicherung.com

The mechanical half of the operating agreement: how to **run, preview, check and
ship** changes in this repo. The editorial, factual and regulatory half lives in
[CLAUDE.md](CLAUDE.md) — this file does not repeat it.

**Order of authority:** [CLAUDE.md](CLAUDE.md) wins on *what* may change (wording,
facts, scope, legal pages). This file governs *how* you execute and verify a
change once it's allowed. For any content/markup/metadata/URL task, do the
CLAUDE.md §3 wiki-first reading **before** touching code — that step is not
optional and is not replaced by anything here.

---

## The change loop

Every time the owner asks for a change, run this loop end to end:

1. **Read first.** For content, markup, metadata, structured data, linking, IA
   or URLs: follow [CLAUDE.md](CLAUDE.md) §3 (read `wiki/index.md`, then the
   relevant pages — at minimum `on-page-rules.md`, `aeo-rules.md`, and
   `business-facts.md` for any factual claim). Skip only for pure build/tooling
   work.
2. **Make the change** in `src/` (see the structure map in [README.md](README.md)).
3. **Start the dev server** (if not already running) — `npm run dev`, in the
   background.
4. **Hand back the direct local URL** to the exact place that changed, so the
   owner can eyeball it (see "Pointing at the change" below).
5. **Run the automated checks** (see "Checks before deploy") before you call the
   change done — always before anything deploy-bound.
6. **Report honestly** per [CLAUDE.md](CLAUDE.md) §3: what changed, the URL to
   view it, the check results, and anything you did *not* do. File any new
   learning into the wiki in the same session.

---

## Running the dev server

```bash
npm run dev     # Astro dev server, hot-reload, http://localhost:4321
```

- Start it **in the background** so you can keep working and re-use it across
  edits; don't restart it for every change (hot-reload handles edits).
- Port is `4321` unless `PORT` is set (the config honours `PORT` — see
  `astro.config.mjs:33`). If 4321 is busy, start it with an explicit port
  (`PORT=4322 npm run dev`) and use that port in the URLs you hand back.
- **Known-local caveat:** `home.js` / `reviews.js` fetch review JSON from the
  production origin, which fails cross-origin on localhost. Everything else
  renders fully offline. Don't report the review-fetch console error as a
  regression — it's expected locally (README "Local development").

## Pointing at the change

After an edit, give the owner a **clickable `http://localhost:4321/…` URL that
lands on the changed thing**, not just "it's done". Routes are flat files
(`trailingSlash: "never"`, `build.format: "file"`), so the URL has no trailing
slash and no `.html`.

Map the file you edited to its URL:

| You edited | URL to hand back |
| --- | --- |
| `src/pages/index.astro` | `http://localhost:4321/` |
| `src/pages/kontakt.astro` | `http://localhost:4321/kontakt` |
| `src/pages/wissen/<slug>.astro` | `http://localhost:4321/wissen/<slug>` |
| `src/pages/lp/<slug>.astro` | `http://localhost:4321/lp/<slug>` |
| `src/partials/<page>.*` | the URL of the page that injects it |
| `src/components/*`, `src/layouts/*`, `src/styles/*`, `src/scripts/*` (shared) | pick one representative page that uses it, and say which |

- If the change is to a **specific section**, append the section's anchor so the
  browser scrolls there (e.g. `.../faqs#<id>`) when the element has an `id`.
- For a change touching **several pages**, list each URL.
- A shared component/layout/style/script affects many pages — name a concrete
  page to look at, and note "this is shared, so it also affects X, Y".

## Checks before deploy

The site deploys automatically from `master` via Cloudflare Workers Builds, which
runs `npm run build` then `npx wrangler deploy` (README "Deployment"). There is
no CI test gate in the repo — **the build is the gate**, so run it locally
before anything is considered deploy-ready.

```bash
npm run build     # the authoritative pre-deploy check — see below
```

`npm run build` is three stages, and each catches a real class of bug:

| Stage | Script | Catches |
| --- | --- | --- |
| `prebuild` | `scripts/unshallow-git.mjs` + `scripts/check-assets.mjs` | A referenced `/assets/`, `/images/` or `/documents/` path with no file in `public/` — **fails the build**. This gate exists because a deleted PDF 404'd an indexed URL for ~a year (`wiki/broken-assets.md`). |
| build | `astro build` | Compile errors, broken imports, and **invalid CSS** — the CSS runs through lightningcss, which is stricter than esbuild and rejects malformed selectors (`astro.config.mjs:37`). |
| `postbuild` | `scripts/inline-critical.mjs` | (Not a check; inlines critical CSS into the static output.) |

Because Cloudflare runs this **same** `npm run build` on `master`, a green local
build means the production build will not fail for the same reason. A red local
build is a red deploy — fix it before shipping.

Optional, when the change warrants it:

```bash
npx astro check   # TypeScript / Astro type check (prompts to install
                  # @astrojs/check + typescript the first time)
npm run preview   # serve the built ./dist locally to eyeball final output
```

**Never report a change as "verified" or "done" without having run the check
that would catch its failure mode** — a markup/asset change → `npm run build`; a
visual change → look at the dev URL (and `npm run preview` for the built result).

---

## Astro practices for this repo

This is a **static, Webflow-migrated** site whose explicit goal is pixel parity.
That shapes every practice below — follow them unless the owner asks otherwise.

- **Stay static. Never switch to SSR.** Do not install `@astrojs/cloudflare`, do
  not add a `main` field to `wrangler.jsonc`, do not add a server adapter. Any of
  these flips the site to SSR and breaks the static-assets Worker deploy (README
  "Deployment"). Output stays `output: static` by default.
- **Preserve visual output.** Don't refactor or "tidy" migrated markup/CSS for
  its own sake. Reproduce the existing structure; change only what the task needs.
- **Pages stay thin.** A route in `src/pages/` imports the shared `Layout`,
  injects its `src/partials/` markup, and imports only the `src/scripts/` modules
  it needs. Shared `<head>`/SEO, navbar and footer live once in
  `src/components/` — don't hand-roll `<head>` or duplicate nav/footer per page.
- **SEO goes through `BaseHead`.** Titles, meta, canonical, OG/Twitter, JSON-LD
  and `robots` are driven by the `BaseHead` component and `src/data/structured-data.ts`.
  Edit those, not raw `<head>` tags. Keep JSON-LD values true and visible on the
  page (CLAUDE.md §4).
- **Styling: tokens first.** Use the design tokens in `src/styles/variables.css`
  (colours, type, spacing, radii). Prefer Astro **scoped** `<style>` for
  page-specific rules; put genuinely global rules in `global.css`. Keep selectors
  valid — lightningcss will reject invalid ones at build time.
- **JS is plain ES modules.** No jQuery, no `webflow.js`. New interactivity goes
  in `src/scripts/` as a module, imported only by the pages that use it. The
  mobile menu, accordions etc. are CSS/native — match that minimalism.
- **URLs are contract.** `trailingSlash: "never"` + `build.format: "file"` keep
  flat `.html` output and preserve every migrated URL. A **new** route must
  mirror the existing URL conventions, and its `robots`, `canonical`, and the
  `SITEMAP_EXCLUDE_PATHS` list in `astro.config.mjs` must stay in agreement
  (README "Sitemap"). Don't rename/move an existing URL without a redirect in
  `public/_redirects`.
- **Assets live in `public/`** with their original paths preserved; every path
  referenced in `src/` must have a real file (the `check-assets` gate enforces
  this). Don't delete an asset that markup still links to; a removed asset may
  still be recoverable from git history (`wiki/broken-assets.md`).
- **Sitemap dates come from git.** `lastmod` is the newest commit touching that
  page's own file — so commit page changes for the date to be right, and never
  fake a timestamp (`astro.config.mjs`, `scripts/git-lastmod.mjs`).
- **Node version.** 22.12+ locally (Astro 7); Cloudflare builds with Node 24.
- **`dist/` is a build artifact** — git-ignored, never committed.
- **Legal pages are off-limits** for SEO/structure edits — `/impressum`,
  `/datenschutz`, `/versicherungsbedingungen` (CLAUDE.md §4). Metadata-only, only
  when asked.

---

## Quick reference

| Thing | Where |
| --- | --- |
| Dev server | `npm run dev` → `http://localhost:4321` |
| Pre-deploy gate | `npm run build` |
| Serve built output | `npm run preview` |
| Type check (optional) | `npx astro check` |
| Build / hosting / structure | [README.md](README.md) |
| Content, factual & legal rules | [CLAUDE.md](CLAUDE.md) |
| Wiki map (read before content work) | [wiki/index.md](wiki/index.md) |
