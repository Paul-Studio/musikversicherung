# Tracking setup (as-built)

Analytics/consent for musikversicherung.com after the move to **Cloudflare Zaraz**
(server-side/edge tag management). Live since 2026-08. This is the record of what
was built, **why**, and the non-obvious gotchas — so the next person doesn't
re-derive them.

## The stack in one paragraph

The site is static, served by **Cloudflare Pages** (the domain runs through
Cloudflare — required for Zaraz). **Zaraz** auto-injects at the edge and loads
**GA4** and the **Meta Pixel + Conversions API** server-side. **Cookiebot** is the
visible consent UI (CMP); a small bridge relays its choices to Zaraz's consent
purposes. **Umami** (self-hosted, cookieless) stays client-side for consent-free
aggregate analytics. There is **no client-side GTM** anymore.

## How an event flows

1. Site code calls `trackEvent(name, props)` (`src/scripts/analytics.js`), which
   calls `zaraz.track()` (falls back to `dataLayer.push` only if Zaraz is absent),
   and mirrors to Umami.
2. Zaraz, at the edge, checks the event against each **tool's** triggers **and
   consent purpose**, then sends server-side to GA4 / Meta.
3. Cookiebot's accept/reject is relayed into Zaraz by the bridge in
   `BaseHead.astro`, so consent gating actually happens.

Events emitted by the code:

| Event | Fired by | Goes to |
|---|---|---|
| `Lead` | `anfrage.js` on submit success, `{ value, currency:"EUR" }` | GA4 + Meta (conversion, with value) |
| `review_submit` | `neue-bewertung.js` | Umami/GA only — **blocked from Meta** |
| `claim_submit` | `multi-step-form.js` | Umami/GA only — **blocked from Meta** |

`value` = commission estimate = insured sum × premium rate × 12% provision
(computed in `getLeadValue()`).

## Key decisions & gotchas (the hard-won part)

**1. The Meta/Facebook tool auto-forwards every `zaraz.track()` to CAPI.**
This is the big one. Zaraz's Facebook tool sends *every* tracked event to the
Conversions API as a custom event, **on top of** any custom actions you define —
and it is server-side only (no client `fbq`). So a custom "Lead" action
*double-sent* (`lead_form_submit` auto-forward + `Lead` action). **Fix:** name the
conversion event with Meta's standard name **`Lead`** and define **no** Meta
action for it — the auto-forward *is* the Lead conversion. Consequence: the
auto-forward also ships `claim_submit`/`review_submit` to Meta, so those are
suppressed with **tool-level Blocking Triggers** on the Meta tool. (GA4's tool
does *not* auto-forward — it needs explicit actions — so GA4 keeps its action.)

**2. Payload is minimal on purpose.** `Lead` sends only `{ value, currency }`.
Because the Meta tool auto-forwards the whole payload into `custom_data`, anything
extra (email, insurance type) would leak as restricted data and trip Meta's
data-use filter. So we send nothing but value + currency. `hashEmail()` /
`sha256Hex()` remain in `analytics.js` **dormant**, ready for when Google Ads /
proper advanced matching is wired up (both Meta and Google match on SHA-256 of the
trimmed+lowercased email).

**3. Consent purposes get random IDs — the bridge resolves by NAME.** Zaraz
assigns purposes opaque IDs (e.g. `eEJv`, `QLLD`), not `analytics`/`marketing`.
So the bridge in `BaseHead.astro` looks up the purpose ID by matching the purpose
**name** (`analytics` / `marketing`, case-insensitive; handles localized
`{en:"…"}` name objects). **Keep the Zaraz purpose names exactly `analytics` and
`marketing`** or the bridge stops matching.

**4. GA4 needs no API Secret.** Zaraz's GA4 tool sends server-side from the edge
using just the **Measurement ID**; there is no Measurement Protocol secret field.

**5. GA4 gets `value` + `currency` only, never PII.** GA4 conversion action:
"Include Event Properties" OFF; map `value` → `{{ client.value }}`, `currency` →
`{{ client.currency }}`.

**6. Cookiebot cookie-declaration placement.** The `<script id="CookieDeclaration"
… cd.js>` must sit **inside** the content container — it renders the cookie table
wherever the tag is. It lives in the empty `w-embed` under "1. Cookies" in
`src/partials/datenschutz.html` (not in `datenschutz.astro`, which put it at
page-wrapper level, below the container).

**7. Cookiebot floating widget is hidden; consent is reopened from the footer.**
Cookiebot's persistent floating badge (`#CookiebotWidget`, bottom-left) is hidden
site-wide via `#CookiebotWidget { display: none !important; }` in
`src/styles/global.css`. Visitors reopen the consent dialog from the footer
**"Cookie-Einstellungen"** button (`[data-cookie-settings]` in `Footer.astro`),
wired in `src/scripts/cookie-settings.js` to call `Cookiebot.renew()`. Note the
widget/banner does **not** render on `localhost` ("domain not authorized" warning),
so this is only visible on the deployed domain.

**8. Consent-on-accept must flush the queue — `sendQueuedEvents()`.** While
consent is missing, Zaraz blocks and **queues** the Pageview-based events that GA4
/ Meta hang off. `zaraz.consent.set()` only records the choice; it does **not**
replay those queued events. Zaraz's own consent modal flushes them automatically,
but a third-party CMP (Cookiebot) must do it via the API. So the bridge in
`BaseHead.astro` calls `window.zaraz.consent.sendQueuedEvents()` right after
`set(payload)`. Without it, gated tools fired only on the *next* page load (a fresh
Pageview with consent already stored) — i.e. accepting the banner appeared to do
nothing until a reload. Cloudflare docs:
<https://developers.cloudflare.com/zaraz/consent-management/api/> (retrieved
2026-09-09).

## Consent model — and why "server-side" is NOT a consent bypass

Consent under GDPR/ePrivacy (and §25 TTDSG) depends on **what data is processed
and why**, not where the tag runs. Meta and GA4 process personal data / device
storage for advertising and statistics → they **require consent**, server-side or
not. So "no GA/Meta event without consent" is correct and compliant — important
for a regulated insurance intermediary.

What server-side actually buys: performance (near-zero client JS), resilience for
**consented** users (first-party edge requests dodge ad-blockers/ITP → better
match quality), data governance (IP trimming, controlled payloads), and security.

Consent-free measurement is covered by **Umami** — cookieless, no PII, aggregate —
which runs under legitimate interest, so non-consenting traffic is still counted
anonymously. The lever to capture *more* is improving the Cookiebot acceptance
rate, not bypassing consent. (Google Consent Mode *modeling* can estimate the gap
from consented data; Meta has no consent-free mode. Confirm any modeling stance
with the DPO given German strictness.)

## Config reference (as configured in Zaraz)

- **Consent** (Zaraz → Consent): API enabled; purposes named `analytics` and
  `marketing`. Each tool assigned to its purpose. Cookiebot remains the UI.
- **Privacy** (Zaraz → Settings): Trim IP addresses ON. Data-layer compatibility
  mode **OFF** (it was forwarding Cookiebot's `cookie_consent_*` dataLayer pushes
  to Meta as junk events).
- **Trigger** `Lead`: Match rule → Event Name **Equals** `Lead`. Used by the GA4
  action. (Renamed from `lead_form_submit`.)
- **GA4 tool** → purpose `analytics`. Actions: Pageview; Event on the `Lead`
  trigger (value + currency only).
- **Meta tool** → purpose `marketing`. Pixel ID + CAPI token. **No custom Lead
  action** (auto-forward handles it). Tool-level **Blocking Triggers** on
  `claim_submit` and `review_submit`. Remove the **Test Event Code** after testing.
- **Umami**: still a plain client-side script in `BaseHead.astro`.

## Validation

- Real GA4/Meta events show in **GA4 Realtime/Overview** and **Meta Overview**
  (delayed ~20–60 min) and, live, in **Zaraz → Monitoring** (server-side status
  codes). **Meta Test Events only shows events carrying the Test Event Code.**
- Verified live (browser): Cookiebot→bridge→purpose flips correctly; accepting
  Statistik sets `analytics` true, Marketing stays independent; Meta receives a
  single standard `Lead` with value + currency; no client `fbq`.

## Datenschutz — DPO review still required

`src/partials/datenschutz.html` publicly names Meta Pixel/CAPI, Cloudflare/Zaraz,
GA4, Umami and (§6) the Cloudflare Workers form processor (replacing stale
Make.com text). The claims now match reality, but a DPO must verify: the legal
entities/addresses (Cloudflare, Google Ireland, Meta Platforms Ireland); any email
sub-processor of the `automations.arise.so` Worker; and US-transfer wording (Art.
49 / DPF) for Google + Meta.

## Status update 2026-12-11 (owner)

- **Meta ads stopped; paid traffic is now Google Ads** (owner, 2026-12-11).
  **Meta tool disabled in Zaraz** by the owner the same day (config kept, not
  deleted, so it can be re-enabled). `/datenschutz` §10 (Meta) **stays** — owner
  ruling 2026-12-11: Meta may be switched on and off, so the privacy page
  should rather list more than less.
- **Google Ads decision** (owner, 2026-12-11): Zaraz **Google Ads tool** with
  **Enhanced Conversions**, not a GA4 key-event import. Order: (1) add the tool
  (purpose `marketing`, conversion action on the `Lead` trigger, value +
  currency), verify conversions arrive; (2) then add the hashed email. The
  hashed email must go to Zaraz **only** — `trackEvent()` mirrors props to
  Umami, which runs consent-free and must not get pseudonymous identifiers. If
  Meta is ever re-enabled, block the hash field from its auto-forward (§1).
  > **OPEN:** `/datenschutz` has no section naming **Google Ads** (conversion
  tracking / Enhanced Conversions); only §9 (GA4) mentions "erweitertes
  Conversion-Tracking" with hashed emails to Google. Owner believes it is
  covered (2026-12-11) — needs owner/DPO confirmation before Enhanced
  Conversions go live.
- **Traffic: Umami shows >1,000 visitors/month** (owner, 2026-12-11). This rules
  out the CookieChimp free plan (500 unique visitors/month, bots counted —
  <https://cookiechimp.com/pricing>, retrieved 2026-12-11) as a Cookiebot
  replacement.
- **Google Consent Mode v2 added to the bridge** (2026-12-11). Before, the
  bridge only set Zaraz purposes and sent Google no consent signals. Now
  `BaseHead.astro` calls `zaraz.set("google_consent_update", …)` on every sync:
  Cookiebot *statistics* → `analytics_storage`; *marketing* → `ad_storage`,
  `ad_user_data`, `ad_personalization`. Called before `sendQueuedEvents()` so
  the flushed Pageview carries the granted state. The **denied default** comes
  from the Zaraz setting **"Set Google Consent Mode v2 state"** (Zaraz →
  Settings) — **turned ON by the owner 2026-12-11** ("Automatically set all
  google_consent_default purposes as denied"). Source:
  <https://developers.cloudflare.com/zaraz/advanced/google-consent-mode/>
  (retrieved 2026-12-11). **Verified on production 2026-12-11** (deploy
  `f30e76fa`, Zaraz debugger): after "Alle zulassen" the server-side GA4 hit
  carries `gcd=11n1n1n1n5` — all four signals granted. Before consent there is
  **no** Google hit at all (Zaraz purposes block the tool = "basic" consent
  mode), so there is nothing to carry a "denied" `gcd`; declining likewise
  sends nothing. The `n` (granted, *no default seen*) rather than `r`
  (denied default → granted) means Google did not register the default from
  the Zaraz setting. Harmless in basic mode (no pre-consent hits); revisit
  only if Google Ads diagnostics complain about a missing default.
- **Deploy gotcha:** Workers Builds is still disconnected since the repo
  transfer (see `wiki/reviews-pipeline.md`) — pushing to `master` does **not**
  deploy. This change shipped via manual `npx wrangler deploy` (needs
  `CLOUDFLARE_ACCOUNT_ID` set; two accounts on the login).

## Open / future

- **Meta CAPI token** was exposed in a screenshot during setup → regenerate it.
- **Google Ads**: not running now. When it returns, wire Enhanced Conversions /
  Customer Match to `{{ client.email_sha256 }}` — re-enable the `hashEmail()` call
  in `anfrage.js` and add the hashed email to the payload (mind the Meta
  auto-forward: keep restricted data out, or block the relevant fields).
- **Own conversion store**: highest-value next step is persisting each lead in the
  `automations.arise.so` Worker → Cloudflare D1 (owned, unsampled conversion data
  to reconcile against closed policies). Not built yet.
- Optional: move Umami into Zaraz; add CTA micro-conversions via `trackEvent`.
