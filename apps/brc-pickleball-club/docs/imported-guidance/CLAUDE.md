# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## This is NOT the Next.js you know

Next.js 16.2.6 with React 19.2.4 (Turbopack default). APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.

## Commands

| Task | Command |
|------|---------|
| Dev server | `pnpm dev` (port 3000) |
| Production build | `pnpm build` |
| Lint | `pnpm lint` (eslint) |
| Typecheck | `npx tsc --noEmit` (there is no `typecheck` npm script — call directly) |
| Ping Bing IndexNow with the sitemap | `pnpm ping-indexnow` (run after a content deploy) |

Package manager is **pnpm**. Lockfile is `pnpm-lock.yaml`. Do not run `npm install` — it'll generate a `package-lock.json` and the two managers will diverge.

There is no test framework configured. Verification means: `npx tsc --noEmit` clean, `pnpm lint` clean, and for anything visual, a browser snapshot via Playwright MCP. For production-shape validation that catches things `tsc` misses (e.g. server-action module validation), run `pnpm build`.

## Architecture

Single Next.js App Router project for the Black Rock City Pickleball Club camp at Burning Man 2026. Five public routes (`/`, `/investment`, `/privacy`, `/terms`, `/disclaimer`), one webhook route (`/api/inbound-email`), and the App-Router metadata convention files (`/robots.txt`, `/sitemap.xml`, `/opengraph-image`, `/icon.svg`).

### Form submission pipeline

The interest form on `/#apply` POSTs to a Sentry-instrumented server action (`submitInterest` in `app/actions.ts`). It fans out to three downstream pipes in parallel via `Promise.all`:

1. `sendOrganizerNotification` → Resend → `info@example.org` (replyTo = applicant)
2. `sendApplicantConfirmation` → Resend → applicant (replyTo = organizer)
3. `appendInterestRow` → SheetDB → Google Sheet mirror

All three return a `{ ok: true } | { ok: false, reason: string }` shape — none throw. The user always sees the success page even when downstream pipes fail. Partial failures surface via `Sentry.addBreadcrumb` so the team can replay missed submissions from Sentry events.

After the three pipes settle, `capturePostHogServer` (`lib/posthog.ts`) ships a single `interest_form_submitted` event to PostHog with the per-pipe outcomes attached as properties (`organizer_email_ok`, `applicant_email_ok`, `sheetdb_ok`). The event is captured server-side so ad blockers can't drop it. The action then returns `applicantEmail` in the success state so the client can call `posthog.identify(email)` for cross-session funnel stitching.

Form display state (`InterestFormState`, `initialInterestState`) lives in `app/form-state.ts`, NOT `app/actions.ts`. See the "use server" rule below for why this separation is mandatory.

### Donations

Donations are not collected on-site. The `/investment` page links out to Crowded (a third-party fintech) for actual collection. There is no inline donation form. The link approach is forced — Crowded sets `X-Frame-Options: SAMEORIGIN`, so iframe embedding is impossible. This is the correct security posture for any payment processor (clickjacking defense).

### Inbound email

`app/api/inbound-email/route.ts` is a Resend inbound webhook that:
1. Verifies the Svix signature (`RESEND_WEBHOOK_SECRET`)
2. On `email.received`: fetches the full message body via `resend.emails.receiving.get()`
3. Forwards via `forwardInboundEmail` (`lib/email.ts`) to the organizer Gmail, preserving the original sender as `replyTo`

Operationally: Ellis/Parker read mail in Gmail; replies go directly to the original sender.

### Analytics (PostHog + Vercel Analytics + Google Analytics)

Three analytics layers run side by side, each serving a different audience:

- **Vercel Analytics** (`@vercel/analytics/next`) — zero-config pageviews + Web Vitals in `app/layout.tsx`. Stays in place.
- **PostHog** (`posthog-js` browser, `posthog-node` server) — product analytics, autocapture, funnels, identified-user funnels.
- **Google Analytics 4** (`@next/third-parties/google`) — `GoogleAnalytics gaId="G-G21W5E657R"` mounted outside `<body>` per the Next 16 docs. Loads `gtag.js` after hydration and auto-tracks App Router soft navigations. The measurement ID is hardcoded (GA4 measurement IDs are public identifiers, not secrets). Do **not** add the raw `<script>` gtag snippet — the third-parties wrapper handles loading order, hydration, and page tracking better than a manual script tag.

PostHog requests are **reverse-proxied through the site origin**. The browser hits `brcpickleballclub.com/ingest/*`, which `next.config.ts` rewrites to the PostHog cloud host (`NEXT_PUBLIC_POSTHOG_HOST`). Assets get a derived `*-assets.i.posthog.com` destination. This defeats ad blockers and keeps requests first-party. `skipTrailingSlashRedirect: true` is required — PostHog's ingestion endpoints are trailing-slash-sensitive.

App Router quirks:
- `capture_pageview: false` in `posthog.init` — soft navigations don't always fire the SDK's built-in `history.pushState` listener.
- `app/_components/PostHogProvider.tsx` includes a `PostHogPageView` component that uses `usePathname` + `useSearchParams` in an effect to fire `$pageview` manually. The `useSearchParams` call lives inside a Suspense boundary, otherwise the entire tree falls into client-side rendering.

Server-side capture from `submitInterest` uses `flushAt: 1` + `await client.shutdown()` so the event ships in the same Vercel function lifecycle (no risk of losing it when the lambda freezes). Errors are tagged `kind: "posthog", op: "server-capture"` in Sentry.

### Search + AI discoverability

`app/layout.tsx` and `app/page.tsx` together ship four JSON-LD blocks: `Organization`, `Event` (in layout, on every page), and `FAQPage`, `HowTo` (homepage only). Vercel Analytics is wired in `app/layout.tsx` via `<Analytics />` from `@vercel/analytics/next`.

`app/robots.ts` and `app/sitemap.ts` are App Router metadata-convention files — they produce `/robots.txt` and `/sitemap.xml` automatically. The Bing IndexNow key file lives at `public/{32-char-hex}.txt`; `scripts/ping-indexnow.mjs` auto-discovers it, fetches the sitemap, and POSTs the URL list to api.indexnow.org.

### PlayaOS integration (shipped)

`/admin` + `/member` routes are built and live. Architecture is **server-only** — `@playaos/api-client` calls go through `lib/playaos/client.ts` (the `pk_live_*` camp key never reaches the browser). No `<PlayaOSProvider>` is mounted. Sibling monorepo: `../playa-os` (Linear team "PlayaOS").

- **Installed packages** (as of api-client 0.4.0): `@playaos/api-client`, `@playaos/react` (not mounted — no Provider), `@playaos/ui-default` (DaisyUI `brc`-themed `MemberShellLayout`, `DataTable`, `Card`), `@playaos/ui` (`PageHeader`).
- **Live routes (22):** `/` `/investment` `/privacy` `/terms` `/disclaimer` `/sign-in` `/auth/callback` `/admin-403` (static) · `/admin` `/admin/applications` `/admin/applications/[id]` `/admin/members` `/member` `/member/profile` `/member/waivers` `/member/shifts` (in PR #42) `/api/auth/session` `/api/auth/refresh` `/api/inbound-email` (dynamic).
- **Namespace split**: `@playaos/*` (no hyphen) for tenant-consumed packages; `@playa-os/*` (hyphen) for internal infra (auth, db).
- **No Clerk in BRC**: sign-in is delegated entirely to PlayaOS via `<PlayaOSLogin>` (full-redirect OAuth flow, see `app/sign-in/page.tsx`). BRC only sees opaque PlayaOS session tokens — never Clerk tokens. Never add `@clerk/*` packages here.
- **SheetDB slated for retirement**: the SheetDB pipe in `submitInterest` still runs alongside the PlayaOS mirror-write. Don't add new SheetDB columns — coordinate with the PlayaOS application schema instead. Retirement is tracked in BRC-16 (blocked on PlayaOS schema exposing camp-specific fields).

### Admin portal (`/admin`)

Server-gated admin surface for Parker + Ellis to triage PlayaOS applications.

**Auth:** full-redirect OAuth2 + PKCE. `<PlayaOSLogin>` (in `/sign-in`) redirects to `auth.playaos.app/c/{slug}/login`, stashes the PKCE verifier + state in `sessionStorage`. `/auth/callback` validates state, POSTs `{ code, codeVerifier, redirectUri }` to `/api/auth/session` which runs `exchangeCode()` **server-side** (the SDK's `usePlayaOSAuth` hook doesn't surface `refreshToken`, so the exchange lives in a route handler), verifies the resulting JWT via `jose` + JWKS, asserts BRC admin claims, and sets an HttpOnly `playaos_session` cookie holding `{ idToken, refreshToken, expiresAt }`. `middleware.ts` re-verifies on every `/admin/*` hit; expired tokens swap transparently via `/api/auth/refresh`. The 403 page lives at **`/admin-403`** (outside the admin tree) to avoid the layout's auth gate redirecting non-admin users back to sign-in in a loop.

**Data:** `/admin/applications` reads from PlayaOS via the server-only `lib/playaos/client.ts` (the `pk_live_*` key never reaches the browser). `Application` and `Member` types are minimal — the camp-specific applicant fields (playa_name, burns, level, contribution, notes) live only in **SheetDB**. The triage page joins by lowercased email via `lib/sheetdb/read.ts` to render the rich rows. Status transitions go through `"use server"` actions reading the HttpOnly idToken cookie → `client.admin.applications.transition(id, { to }, { accessToken })`.

**Mirror writes:** `submitInterest` writes to PlayaOS via `client.applications.create()` as a fourth pipe alongside the existing Resend×2 + SheetDB pipes. SheetDB stays — it's still the source for camp-specific fields the SDK's read types don't expose. Mirror write is failure-tolerant (per-pipe `{ok|reason}` return, Sentry-tagged, `Sentry.addBreadcrumb` for replay). PostHog event includes `playaos_ok` for funnel attribution.

**Zero-state backfill:** if `/admin/applications` loads and PlayaOS is empty while SheetDB has rows, the page surfaces a `backfillFromSheetdb` button (server action in `app/admin/applications/actions.ts`). Idempotent — dedupes on lowercased email against existing PlayaOS applications via `members.get(userId)`.

**No `<PlayaOSProvider>`, no client data hooks this round** — keeps the publishable-key requirement off the table and ensures the camp key never ships in the bundle. The shared mapping helper `lib/playaos/application-payload.ts` (server-only) is the single source of truth for BRC-form-fields → PlayaOS `ApplicationCreatePayload`; both `submitInterest` and `backfillFromSheetdb` use it. See `docs/superpowers/specs/2026-05-29-admin-portal-mvp-design.md` and `docs/superpowers/plans/2026-05-29-admin-portal-mvp.md`.

## Critical project-specific rules

### "use server" files may ONLY export async functions

Hard runtime constraint enforced by Next.js's flight-loader at module load. Any non-async export — even a typed `const` initial state — causes:

> `Error: A "use server" file can only export async functions, found object.`

TypeScript types are erased at compile time and are fine. Runtime values are not.

Repo convention:
- `app/actions.ts` — only async server actions, top of file is `"use server";`
- `app/form-state.ts` — types + initial-state constants, no `"use server"`
- `app/member/actions.ts` — same pattern; types live in `app/member/form-state.ts`
- `app/admin/applications/actions.ts` — same pattern; annotation types live in `lib/playaos/annotation.ts`
- Components import async actions from `../actions` and types/state from `../form-state`

Do not collapse these back into one file. A previous prod crash (BRC-PICKLEBALL-CLUB-1) was caused by exactly that violation. Non-async type exports in a `"use server"` file hit the same constraint — move types to a `form-state.ts` sibling.

### JSON-LD pattern

Use a native `<script type="application/ld+json">` with `dangerouslySetInnerHTML` and the `<` escape:

```tsx
<script
  type="application/ld+json"
  dangerouslySetInnerHTML={{
    __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
  }}
/>
```

This is Next.js 16's documented approach (`node_modules/next/dist/docs/01-app/02-guides/json-ld.md`). The `<` substitution prevents the HTML parser from interpreting a `<` inside JSON as a tag opener. Do not use `next/script` for JSON-LD — the official docs explicitly say not to (next/script is for executable JS).

### Sentry instrumentation shape

Server actions wrap in `Sentry.withServerActionInstrumentation`. Downstream side-effects use `Sentry.captureException(err, { tags: { kind, op } })` — e.g. `kind: "email", op: "organizer-notify"` and `kind: "sheetdb", op: "append-interest"`. Filter in Sentry with `issue.tag.kind:email`. Multi-pipe partial failures within a single submit go through `Sentry.addBreadcrumb` so all three result statuses appear in one event context without spawning duplicate issues.

### SheetDB column header dependency

`lib/sheetdb.ts` writes rows with this exact column set, which must match the Google Sheet's row-1 headers:

```
submitted_at | name | playa_name | email | phone | city | burns
| pickleball_level | housing | bike_interest | contribution | notes
```

Renaming a field in `lib/sheetdb.ts` requires renaming the matching column header in the Google Sheet, or SheetDB silently drops that field from the appended row.

### Email sender behavior

Default Resend sender is `Ellis from Black Rock City Pickleball Club <info@brcpickleballclub.com>`. Override via `RESEND_FROM`. Override the recipient via `ORGANIZER_EMAIL` (defaults to `info@example.org`).

For Resend to actually send from `info@brcpickleballclub.com`, the domain must be verified in Resend (DKIM + SPF DNS records). Until then, sends fail with a `validation_error` (422) which surfaces in Sentry tagged `kind: "email", op: "organizer-notify" | "applicant-confirm"`.

### pnpm store migration

pnpm major-version bumps (v10→v11, etc.) change the global store location. Symptoms:

> The dependencies ... are currently linked from the store at .../v10. pnpm now wants to use the store at .../v11.

Fix:
```bash
rm -rf node_modules
pnpm install --no-frozen-lockfile
```

Only `node_modules` needs removal (the links point to the old store). The lockfile itself is store-agnostic and can be kept — removing it is harmless but unnecessary.

### Verifying a PR actually landed in main

The Graphite merge queue can report "MERGED" on `gh pr view` before the commit integrates into `origin/main` — the PR state can lag by minutes. The reliable check is **files in the tree**, not PR state:

```bash
git fetch origin main:refs/remotes/origin/main
git ls-tree -r --name-only origin/main | grep <key-file>
git log --oneline -3 origin/main          # your commit should appear
```

Do not mark a Linear issue Done until the files are confirmed in `origin/main`.

### formData.get() returns the FIRST value for duplicate names

When a form has multiple inputs with the same `name` attribute, `FormData.get()` returns the **first** value in DOM order. This is counterintuitive — most HTTP form encoding takes the last value. For a checkbox+hidden pattern:

```tsx
// WRONG: hidden first → formData.get() always returns "false"
<input type="hidden" name="opt" value="false" />
<input type="checkbox" name="opt" value="true" />

// CORRECT: checkbox first → checked="true" wins, unchecked="false" from hidden
<input type="checkbox" name="opt" value="true" />
<input type="hidden" name="opt" value="false" />
```

Use `FormData.getAll(name)` if you need every value for the name, or put the checkbox first.

## Training data overrides

Next.js / React APIs that have changed since older training data:

- "use server" files may ONLY export async functions (see above).
- `cookies()` and `headers()` are async since v15 — `await` them.
- `useSearchParams()` requires a Suspense boundary since v15.
- Turbopack is the default bundler in v16 (no opt-in flag needed).
- Server Actions use the `"use server"` directive, not API routes.
- React 19's `useActionState` replaces React 18's `useFormState`.
- `useFormStatus` is imported from `react-dom`, not `react`.

## Retrieval-first rule

Before writing Next.js code, check the bundled docs in `node_modules/next/dist/docs/` for the exact installed version (currently 16.2.6). The bundled docs are authoritative for this codebase. Context7 (`/vercel/next.js`) is the fallback for cross-version lookups.

## Env vars

See `.env.example` for the full list. The load-bearing ones:

- `RESEND_API_KEY`, `RESEND_FROM`, `ORGANIZER_EMAIL`, `RESEND_WEBHOOK_SECRET` — outbound + inbound email
- `SHEETDB_URL`, `SHEETDB_TOKEN` — Google Sheet mirror via SheetDB
- `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN` — error capture + source-map upload
- `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN`, `NEXT_PUBLIC_POSTHOG_HOST` — product analytics (browser + server). Both are `NEXT_PUBLIC_*` because the browser SDK needs them; the server SDK reads the same vars.
- `NEXT_PUBLIC_SITE_URL` — canonical base URL for absolute links (falls back to `https://${VERCEL_URL}` then the hardcoded prod domain)
- `PLAYAOS_API_KEY`, `PLAYAOS_API_BASE_URL`, `PLAYAOS_ORG_ID` — server-only PlayaOS API key + tenant base + BRC org UUID (used only by `lib/playaos/client.ts` + the JWT-claim check in `lib/playaos/verify.ts`). Never `NEXT_PUBLIC_*`. The `pk_live_*` key reads applicant PII and must stay server-side.
- `NEXT_PUBLIC_PLAYAOS_CLIENT_ID`, `NEXT_PUBLIC_PLAYAOS_ORG_SLUG`, `NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL` — public PlayaOS OAuth client id + org slug + auth host. Consumed by `<PlayaOSLogin>` and the `/auth/callback` PKCE exchange.
