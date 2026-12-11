# Reviews pipeline — form to page

How a customer review gets from `/neue-bewertung` onto `/reviews` and the
homepage.

**Status: BROKEN again since 2026-09-14, and hard-failing since the repo
transfer (first seen 2026-12-07).** See "Second outage" below. The 2026-08-19
fix never reached the Worker's `main` branch, so later deploys reverted it.
The first break is kept in "Where it broke". It explains why the corpus has a
two-month hole and why a notification mail is not proof.

> **OPEN:** the Worker is fixed and tested live (2026-12-07). Automatic site
> deploys are still disconnected since the repo transfer, so new reviews land
> in git but not on the site. See "Second outage → What was done, 2026-12-07".

The review corpus is a load-bearing asset: it feeds the count and average in
[business-facts.md](business-facts.md), the `aggregateRating` and `review`
nodes in the Product JSON-LD ([aeo-rules.md](aeo-rules.md) §4), and the trust
argument against competitors who show three testimonials
([competitors.md](competitors.md)). A frozen corpus quietly ages all three.

---

## The chain as built

1. **Form.** `/neue-bewertung` posts `Rating`, `Name`, `Review` to
   `https://automations.arise.so/webhooks/mv-review`
   (`src/partials/neue-bewertung.html:1`, submitted by fetch in
   `src/scripts/neue-bewertung.js`).
2. **Worker.** The `automations` Cloudflare Worker (separate repo, not this
   one) handles the webhook in `src/handlers/mv-review.ts`. Empty `Name` →
   `200` silently (spam filter). Otherwise it:
   a. sends the notification mail *"Neue Bewertung auf Musikversicherung.com"*
      to `info@musikversicherung.com` + `jannis@arise.so`;
   b. reads the reviews JSON from this repo via the GitHub Contents API,
      prepends the new entry (`{date, name, rating, review}`, newest first) and
      commits it to `master` as `Add review from <name>`;
   c. legacy step: dispatches `upload-to-sftp.yml` — non-fatal, and that
      workflow no longer exists here.
3. **Rebuild.** The push to `master` triggers the Cloudflare Pages build.
4. **Render.** `src/data/reviews.ts` imports `public/reviews.json` at build
   time and computes count and average. The `<Reviews>` component
   (`src/components/Reviews.astro`) takes a page's raw partial HTML, substitutes
   the cards, average and count into the reviews-section placeholder, and
   renders it. **Every page that shows reviews must go through that one
   component** — the homepage and all three `/lp` landing pages (`sinfonima`,
   `berufsmusiker`, `imsound`) as a 15-card preview (`limit={15}`), `/reviews`
   as the full corpus (no `limit`). The JSON-LD is emitted separately from each
   page's frontmatter via `structured-data.ts`.

   > **Regression, fixed 2026-09-08.** `/lp/imsound` was rendering its partial
   > with a plain `<Fragment set:html={mainHtml} />` instead of `<Reviews>`, so
   > it shipped exactly the failure the component was built to prevent: an empty
   > card list and the frozen `4,96 / 1058` placeholder baked into the partial.
   > Fixed by routing it through `<Reviews html={mainHtml} limit={15} />` like
   > its two siblings (`src/pages/lp/imsound.astro`). The lesson: adding an `/lp`
   > page means wiring the shared `<Reviews>` component, not just `set:html` on
   > the raw partial — the partial always contains a stale placeholder. Verified
   > live: 4,97 / 1089, 15 real cards.

**The email is sent before the commit.** A notification mail therefore proves
only that step 2a ran — never that the review landed.

## Where it broke (resolved 2026-08-19)

The Worker writes to the path in its `GITHUB_REVIEWS_PATH` var. Pre-migration
that was `dist/reviews.json` (the Webflow-era build directory, SFTP'd to
Strato). The Astro migration moved the corpus to `public/reviews.json`
(`d4f03c2`, 2026-07-30) and the Worker repo was updated to match the same day
(`05537ba`, *"mv-review: target public/reviews.json, drop SFTP dispatch"*).

**That Worker change was never deployed.** The live Worker was last deployed
2026-06-05 (Cloudflare API `modified_on`, read 2026-08-19), so it still targets
`dist/reviews.json` — a path that is in `.gitignore` and that the Astro build
neither reads nor ships.

Confirmed by the first real review since the migration: commit `b78da23` on
`origin/master`, 2026-08-19 14:58, writes a **fresh one-entry array** to
`dist/reviews.json` (the old file having been deleted by the migration), while
`public/reviews.json` stays at 1082 entries, newest 2026-05-27, untouched since
the seed commit `5289eb7`. The notification mail for it arrived at 14:58 and
matches the Worker's `buildNotificationText` byte for byte — it came from the
Worker, **not** from Make.

Consequences, all now cleared:

- **Seven reviews were lost in total** — one via the Worker (2026-08-19,
  replayed in `d4a9dd5`) and six via Make between 2026-06-02 and 2026-07-15
  (replayed in `51f671f`). See "Two failure modes" below: they were lost for
  different reasons and had to be found in different places.
- Each Worker submission pushed to `master`, so Pages rebuilt for nothing.
- `dist/reviews.json` had become tracked in git despite being gitignored.

### Two failure modes, not one

The first pass found only the Worker's loss and wrongly concluded it was the
only one, by reasoning from `Add review from …` commits. **That reasoning is
invalid**: a commit exists only where the Worker's GitHub write ran at all.
Reviews the *Make* scenario processed never touch git, so absence of a commit
proves nothing.

| | Worker-era loss | Make-era loss |
| --- | --- | --- |
| When | after the Worker took over the form | before it, through 2026-07-15 |
| Count | 1 | 6 |
| Written to | `dist/reviews.json` (gitignored) | Strato `reviews.json` + Google Sheet |
| Evidence | a git commit | **only the notification mail** |

The Make-era six were written to Strato's `reviews.json`, which the site
stopped serving when it moved to Cloudflare Pages, and to a Google Sheet owned
by a different Google account. Neither is reachable from the repo, so nothing
in git or on the live site could have revealed them.

**The notification mail is the only artefact every path produces.** It is
therefore the register of record for "was a review submitted?" — see
"Verifying it, next time".

## What was done, 2026-08-19

1. **Deployed the `automations` Worker** (127 tests + typecheck green first).
   Its live vars now read `GITHUB_REVIEWS_PATH: "public/reviews.json"`. The
   same deploy also shipped the mv-anfrage spam filters committed 2026-08-08,
   undeployed for the same reason.
2. **Replayed the seven lost reviews** into `public/reviews.json`: 1082 → 1083
   (the Worker's, `d4a9dd5`), then → **1089** with the six Make-era ones
   (`51f671f`). Average 4,96 → **4,97**. Text, name and rating are verbatim
   from the notification mails; timestamps are the mail's local Berlin time
   converted to UTC (+2h CEST in June/July, checked against entries that
   survived), with seconds `:00` because the mail records only minutes.
3. **Normalised `public/reviews.json`** to the Worker's own output shape
   (`JSON.stringify(list, null, 2)`). It previously carried a flatter Make-era
   layout, so the Worker's next write would have reformatted all 1083 entries
   in the same commit as one new review. Its commits are now one-entry diffs.
4. **Untracked `dist/reviews.json`.**
5. **Deactivated Make scenario 1174328** (below).

Verified live: `/reviews` renders 1089 and 4,97, all restored reviews appear,
and the Product JSON-LD carries `reviewCount: 1089` with 1089 `Review` nodes.

> Check the visible count and the JSON-LD **from the same response**. Fetching
> them in separate requests can hit different edge-cache states and shows a
> phantom mismatch — it did twice during this work.

## Second outage (found 2026-12-07)

Two separate faults stacked on top of each other.

### 1. The path fix was never merged, so it was reverted (since 2026-09-14)

The 2026-08-19 Worker change (`05537ba`, `GITHUB_REVIEWS_PATH =
"public/reviews.json"`) exists only on the `automations` branch
`mv-review-reviews-path-cutover`. That branch was never merged into `main`
(read 2026-12-07 with `git branch -a --contains 05537ba`). `main`'s
`wrangler.toml:77` and `:141` still say `dist/reviews.json`. Later deploys from
`main` (spam filters 2026-08-25 `4bb4ce4`, 2026-10-11 `da2ec96`) therefore put
the old path back.

Effect: five reviews were committed to `dist/reviews.json` and **never
appeared on the site**. `public/reviews.json` still stands at 1089, newest
2026-08-19:

| Commit | Date | Name |
| --- | --- | --- |
| `aae9e62` | 2026-09-14 | Christoph Goebel |
| `de32e6e` | 2026-10-13 | Mathias Behrle |
| `f98537c` | 2026-10-29 | Sabine |
| `c21a6c2` | 2026-11-02 | Johannes LInk |
| `e6928cf` | 2026-11-20 | Laut aber Schief e.V. |

The text is verbatim in `git show e6928cf:dist/reviews.json`. Note that
`dist/reviews.json` is tracked again, and `npm run build` overwrites it, so run
`git checkout -- dist/reviews.json` after a local build.

### 2. Repo transferred, so every write fails with 404 (2026-12-07)

The GitHub repo moved from `jannispaul/musikversicherung` to
**`Paul-Studio/musikversicherung`** (`gh repo view`, 2026-12-07). The Worker
still targets `jannispaul/musikversicherung`. GitHub redirects reads but not
this write, and the PAT is scoped to `jannispaul` repos. Every submission now:

1. sends the notification mail (step 2a succeeds);
2. fails `GitHub PUT dist/reviews.json → 404`;
3. returns HTTP 500.

Source: 15 `mv-review — error` alerts in Slack `#cloudflare-automations` on
2026-12-07. Twelve are one genuine review (Musikschule Sulzbach/Saar,
14:37–14:46 CET); three are tests named "Testperson" and "Test" at 18:24–18:30.
The alert's "SHA conflict" hint is wrong for a 404. A 404 here means the token
cannot see the repo.

**Why it became 12 submissions:** `src/scripts/neue-bewertung.js` had no
`!response.ok` branch and no double-submit guard. A 500 left the page
unchanged, so the reviewer kept clicking. Fixed 2026-12-07 with the same pattern
as `/anfrage` (`docs/anfrage-flows.md`, commit `2445cdc`):

- the button is latched while a request is in flight;
- a non-2xx response or network error shows the error box and re-enables the
  button;
- on success the "Vielen Dank" box is scrolled into view. Hiding the form left
  it above the viewport.

Verified with a stubbed fetch: 5 rapid clicks send 1 request in each of the
200, 500 and network-error cases.

### What was done, 2026-12-07

1. **Site form fixed** (`d61f070`): double-submit guard, error state, success
   scrolled into view.
2. **Worker `main` fixed** (`automations` `8d70326`, with `2198f4b`
   cherry-picked from `05537ba`). `GITHUB_REVIEWS_REPO =
   "Paul-Studio/musikversicherung"` and `GITHUB_REVIEWS_PATH =
   "public/reviews.json"` are set in both `[vars]` and `[env.preview.vars]`.
   It ships through the `automations` deploy workflow (push to `main`). Both
   values now live on `main`, so a later deploy can't revert them again.
3. **Replayed six reviews** into `public/reviews.json`, 1089 → **1095**,
   average unchanged at 4,97:
   - the five from `dist/reviews.json` (verbatim, original timestamps);
   - Musikschule Sulzbach/Saar, once. The text comes from the R2 payload
     `automations-logs` (EU) `payloads/2026/12/07/mv-review/7e13aa0b-….json`;
     the date is the request's `startedAt`. The other eleven submissions were
     duplicates and the three "Test"/"Testperson" entries were tests; none of
     them were replayed.
4. **Untracked `dist/reviews.json`** again.

5. **New token** (owner, 2026-12-07): a fine-grained PAT with resource owner
   `Paul-Studio` and contents read+write, stored as the Worker secret
   **`GITHUB_MV_TOKEN`** (renamed from `GITHUB_TOKEN`, `automations`
   `bae2238`, deployed 17:57 UTC). Checked: the token reads
   `Paul-Studio/musikversicherung` (HTTP 200). A write is not yet proven; the
   next real review will prove it. If it fails, there is a Slack alert and the
   form shows its error box.

> **OPEN:** `GITHUB_MV_TOKEN` is set on prod only. The `--env preview` Worker
> still has only the old `GITHUB_TOKEN`, so the preview mv-review returns 500.
> The old `GITHUB_TOKEN` secret is now unused in both envs.

6. **Tested live, end to end** (2026-12-07 ~19:07 CET). A test review posted to
   the live webhook returned 200 in 3.6 s and committed a one-entry diff to
   `public/reviews.json` on `Paul-Studio/musikversicherung` (`8d9c65b`). It
   was reverted right away (`1e31a91`) and never deployed.
7. **Site deployed manually** with `wrangler deploy` from `1e31a91` (version
   `efe35695`, account `1bfe65de…`). Verified live: 1095 reviews on
   `/reviews`, the homepage and all three `/lp` pages; the new form script is
   served; `/anfrage`, `/schaden-melden` and `/kontakt` return 200.

> **OPEN:** Cloudflare Workers Builds is still disconnected. Its last build
> was `e6928cf`, 2026-11-20. Until the Cloudflare GitHub app is reconnected
> to `Paul-Studio/musikversicherung`, **a new review is committed but not
> published**, and so is every other push to `master`. Each needs a manual
> `wrangler deploy` until then.
>
> **Cause found 2026-12-11:** the *Cloudflare Workers and Pages* GitHub App is
> not installed on the `Paul-Studio` org (the org's only installed app is
> Netlify; `gh api orgs/Paul-Studio/installations`, 2026-12-11). The old
> installation was on the personal account the repo was transferred from, so
> Cloudflare lost access. Fix: install the app on `Paul-Studio` (org owner),
> then reconnect the repo under Worker `musikversicherung` → Settings → Builds.
> Steps: [Cloudflare GitHub integration docs](https://developers.cloudflare.com/workers/ci-cd/builds/git-integration/github-integration/)
> (retrieved 2026-12-11).

## Make scenario 1174328 — deactivated

`MV.com Review 23-03-08` (`eu1.make.com/39723/scenarios/1174328`) was still
`isActive: true` and was **deactivated on 2026-08-19**. It was already inert —
webhook-triggered, and the form has pointed at the Worker since May, giving it
4 lifetime executions — but its write targets (a Google Sheet, plus
`reviews.json` and `new-reviews.json` over Strato SFTP) made it a second,
contradicting source of truth for the same corpus. It did not produce the
2026-08-19 mail; that came from the Worker.

## Verifying it, next time

Compare `public/reviews.json` against the **notification mails**, which are the
register of record. **Do not** treat a mail as proof that a review landed: it
is sent before the commit, which is exactly how this stayed invisible for
seven weeks. And do not reason from git commits — Make-era reviews never
produced one.

Finding the mails is itself a trap. They arrive at `jannis@arise.so` and are
filed in **Trash**, and the mail client's search behaves differently per mode:

- Keyword search covers all folders but **caps at 20 results and does not
  page** — it silently omitted three of these reviews.
- Structured filters (`from:`, `subject:`) **skip Trash**, so they returned
  nothing at all for the review mails.

What works: a filtered search scoped explicitly to the folder
(`subject:Bewertung` in `jannis@arise.so:Trash`), which lists all 27 and pages
properly. Then reconcile by count: non-test mails in a period must equal
corpus entries in that period. That arithmetic is what turned "one lost" into
"seven lost".

## Related

- [business-facts.md](business-facts.md) — the review count and average as
  facts, and their provenance.
- [aeo-rules.md](aeo-rules.md) — why the ratings may only assert what the page
  displays.
- `docs/anfrage-flows.md` — the sibling `/anfrage` flow through the same Worker.
