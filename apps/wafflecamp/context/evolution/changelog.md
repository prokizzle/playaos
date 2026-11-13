# Changelog

## 2026-11-12 — Member shell follows the selected event (playa-0i3qp.11.109)

- The member layout, gates and dashboard read the selected event (ADR-132). The proxy resolves it per `/member` request: the link's `?eventId=`, else the event remembered in this host's own `wafflecamp-event-id` cookie, else the configured camp year. It forwards the choice to server components in a request header that a client cannot set.
- A link's `eventId` must appear once and be a UUID; anything else, or a linked event this member cannot see (a draft, or another camp's), is 404. The shell never falls back to another event's pages.
- When the camp year has several events (409 `EVENT_REQUIRED`), or the remembered event is gone, the shell asks which event the member is here for. The choices come from the camp's published events, never from the error body.
- Bike interest without a scope in its link uses the selected event, so the page and the save stay on the same scope.
- The shell's rendered scope governs everything under it. Next keeps the member layout across a soft navigation, so a page's new request could read a selection another tab had just remembered while the layout kept the old event's gates. Now member nav and gate links from a shell rendered for an event carry that event and year, and the dashboard and selection-scoped bike interest render only for the shell's own scope. On a mismatch they render nothing and refresh, so layout and page render again for one scope together (#2509 review).

## 2026-10-23 — Shared member profile and preferences

- The member profile uses canonical self-profile data and the backend’s camp year, with configured shared fields and directory preview. The live admin form is preserved.
- Profile and consent changes distinguish saved writes from failed reloads; serializable action results preserve useful production errors.
- Shared photo interactions retain the host cropper and separate original/cropped uploads. Notification controls remain role-gated; dormant phone verification is not activated.
- [ADR-122](../../../../docs/decisions/122-shared-camp-portal-components.md) records the boundary; staged acceptance remains separately tracked.

## 2026-10-23 — Shared member dashboard

- Declare the neutral UI package directly so the existing Tailwind source scan retains shared styles after local widgets are removed.

- Member dashboard widgets now share the public camp presentation while retaining Wafflecamp artwork, avatar rendering, preparation wording and destinations.
- Supplemental readiness stays in the host adapter; API-owned portal onboarding gates remain unchanged. Dashboard failures propagate instead of showing an empty success state.
- [ADR-122](../../../../docs/decisions/122-shared-camp-portal-components.md) records the extraction boundary; staged authenticated and appearance acceptance remains separately tracked.

## 2026-10-22 — Workspace import

- Site source and tests now live alongside PlayaOS shared contracts; branding, member/admin paths and backend ownership are preserved.
- Root ADR-120 and camp-site intent govern the repository/deployment move. App context remains scoped to Wafflecamp; production migration follows verified previews.


## 2026-10-21 — Keep member Payments in Waffles

- Payments navigation and overview remain on the current host under the PlayaOS backend.
- Member-bound API reads supply dues, history and donation configuration without legacy database access.
- Missing dates display as unknown; upstream failures do not masquerade as empty history.
- The unsupported embedded donation action stays hidden on the PlayaOS backend; legacy donations are unchanged.


## 2026-10-18 — Preserve legacy shelter confirmations

- Keep profile invalidation at its existing page scope so intermediate shelter saves preserve sharing and pending-payer confirmations until explicit refresh. Document signing still invalidates the grouped member layout immediately.
- Verified against Next.js implicit cache tags with a regression.

## 2026-10-18 — Shared gate lifecycle

- Keep the shared onboarding component mounted while refreshed server layouts provide ready content, so saved shelter confirmations survive until the component verifies progress. Branding, authenticated actions, and the optional name-generation transport remain camp-owned.
- Validation: 7,731 tests across 555 files passed. After installing the published API client 0.57.0, UI 0.7.0 and kit 0.3.0, all 264 onboarding regressions, lint, type checking, and the production build passed.
- [API-owned onboarding](../decisions/019-api-owned-member-onboarding.md) records the API and shared-component boundary.

## 2026-10-15 — Quarantine extra legacy deployments

- Preserve three retired/one-off function URLs as maintenance-only responders; no provider calls, document transfers or personal mappings are restored.
- Made the existing referrer search tests advance the debounce explicitly after a full-suite wall-clock timeout.
- Clearing migration flags cannot restart these routes. Source rollback artifacts remain private; final retirement and credential ownership remain separate tasks.


## 2026-10-15 — Privileged write-freeze ingress

- Added default-off maintenance gates before privileged Edge cleanup, burn sync, queue consumption, photo exports and email/push delivery.
- Legacy Vercel cron jobs pause after authentication while the source freeze is enabled.
- Documented independent Supabase/Vercel activation, in-flight drain, preserved backlog and the deployment skew threshold. Production activation and provider ownership remain pending.


## 2026-10-15 — Default-off legacy write-freeze controls

- Add a private operator toggle and database guards for direct application/storage/identity writes.
- Enforce the client connection role through security-definer calls, including changed JWT claims.
- Drain in-flight client writes at activation and reject stale repeatable-read writers.
- Gate legacy human APIs/pages/actions before privileged helpers; retain owned system ingress and new Waffles web access.
- Add real pgTAP and local Auth/REST/Storage/concurrency checks, including byte-preserving upload denial and rollback.
- Preserve Auth operational timestamp/no-op updates and password sign-in in a forward migration while blocking identity changes and truncation.
- Document old deployment/skew routing and remaining privileged-writer ownership before activation.
- No production database migration, maintenance flag, domain or provider-job change performed.

## 2026-10-15 — Same-host maintenance cutover plan

- Preserve the Waffles interface and existing admin/member URLs without DNS changes.
- Retain the independent candidate for staging rather than requiring a domain move.
- Record runtime-specific OTA maintenance and defer mandatory store-update wording until release.
- Prepare the legacy write-freeze inventory, enforcement design and isolated acceptance matrix.
- Distinguish the existing API maintenance gate from database controls that remain unimplemented.
- Align the unsent member-notice draft and remaining staging/rollback instructions with mobile maintenance.
- No production configuration, policy, data or provider changes performed.

## 2026-10-13 — Cutover review corrections

- Keep roster controls mounted during background refreshes.
- Show broadcast preparation state on compact/mobile history rows.
- Use the previewed audience when a compatible queued response omits its total.


## 2026-10-13 — Queued broadcast feedback (PLA-1376)

- Refresh the live admin roster through visible-page polling under the PlayaOS backend (PLA-1383).
- Preserve queued status from the PlayaOS communications facade.
- Show background preparation and recipient counts without claiming emails were sent.
- Record the sent analytics event only for an accepted send.


## [Unreleased]

### Fixed
- 2026-10-10: Member directory rejects malformed/unsafe pagination before backend dispatch and
  breaks legacy name-order ties by profile ID. API reference and existing access decision updated;
  mobile directory filters/details remain incomplete and its reads have not been switched.
  Required parity generator was run, but its stored baseline commit is absent from this checkout;
  its empty output/watermark advance was restored rather than claiming a completed parity audit.
  Verification: 31 directory regression tests, full backend suite, full-source Biome, TypeScript,
  production Next.js build and changed-document links passed. No mobile activation or deployment.
- Mobile application submission uses the service client for the authenticated user’s protected profile status transition (Sentry WAFFLES-ADMIN-9Z), with transition validation before saving the application.

### Added
- Project initialized with Context Mesh (retrofit onto existing waffles-admin-app)
- Created project intent
- Created feature intents: Auth & Access, Applications & Vetting, Dues & Payments, BM Ticket Tracking, Shelter/RV Assignments, Bookkeeping Sheets Export
- Created decisions: 001 Tech Stack, 002 Auth & Access, 003 Applications & Vetting, 004 Dues & Payments, 005 BM Ticket Tracking, 006 Shelter/RV Assignments, 007 Bookkeeping Sheets Export
- Created patterns: server-action-result, component-action-props, cache-invalidate-only, supabase-rls-vs-service-client, zod-api-validation
- Added Context Mesh section to CLAUDE.md (AGENTS.md is a symlink to it)

### Changed
- Disabled Sentry Session Replay (session and error-triggered recordings); retained error reporting, logs, and tracing.
- 2026-10-11: Canonical member dashboard now dispatches to the authenticated self-only PlayaOS
  aggregate through a validated server-side REST bridge. Independent failures and unknown amounts
  survive the adapter; upstream errors preserve status and never fall back to legacy storage.
  [Decision 013](../decisions/013-mobile-dashboard-parity.md) and the API reference record active-year
  configuration and canonical → companion → native deployment order. No production activation occurred.
  Verification: full suite passed 7,580 tests and found one obsolete dashboard rejection assertion;
  after correcting the retained-host list, all 41 guard/dashboard regressions passed. TypeScript,
  full-source Biome, production Next.js build and changed-document links passed.
- 2026-10-10: Mobile directory adapter supports name/playa-name, city, attendance, profile-ID and
  relationship filters before pagination. The canonical facade uses verified member directory mode;
  both backends return safe fields and opted-in socials, preserving abbreviation/photo conventions.
  Auth/access intent, directory decision and API reference updated. Deployment/native activation
  remain separate; directory mode must ship in PlayaOS before this adapter and the mobile client.
- WAF-380 mobile profile adapter exposes missing identity, directory/social, attendance, and return-trip fields; partial writes preserve explicit clears and booleans. PlayaOS reads/writes defer to the canonical active camp year, with verified Bearer profile identity and no legacy fallback. Legacy API deployment remains compatible. Existing ADR-103 facade and authorization decisions apply.
- Cutover refusal tests load route modules during setup and replace unused facade calls with failure sentinels; actual backend gates remain under test without cold-import timing failures.
- Push retry tests reject every attempt and advance fake timers, preventing accidental real-network retries in CI.
- Cutover review fixes: attendance-gated members use PlayaOS sign-out; packing APIs preserve upstream 401/403 and return JSON for authentication transport errors; packing Review remains a display/filter state but is disabled as a PlayaOS mutation. Auth & Access intent updated; ADR-103 dispositions and existing action/result patterns unchanged. Redirect tests avoid loading legacy-only client UI. The flip runbook explicitly gates on the organizer adapter/import/swap and Google reconnect/token-health monitoring.
- ADR-103 D6 sweep under `PLAYAOS_BACKEND=playaos` (playa-os ADR-103, PLA-1388/PLA-1386); `legacy` is unchanged. **Swap:** member packing (`/member/packing`, `/api/member/packing*`) uses PlayaOS v1 `/packing*` via the new `memberPacking` facade domain (opaque base64url item ids for slugs, categories by name; PlayaOS has no priority and no settable "Review" status). **Link out** to `https://{NEXT_PUBLIC_PLAYAOS_ORG_SLUG}.playaos.app` (new `getPlayaosPortalUrl()`; server-side `redirect()` from pages, external nav entries): Google Calendar, Contacts, Contacts sync, integrations/camp calendar, pay dues, payments, RV fees, public apply and apply status, account settings, account deletion and data-deletion request; Drive browse in documents points at the portal's `/admin/drive`; their server actions and APIs refuse. **Hide** (nav removed, 404): pack organizer (until PLA-1387), rideshare, gates API, Waffles MCP server (+ protected-resource metadata, MCP auth factories), `/oauth/consent`, `api/auth/google/*`, not-registered page; SMS phone verification actions refuse. The three `"use server"` legacy-write modules (bookkeeping, important dates, scheduling) refuse under `playaos`. **Sign-out** (`UserMenu`, `SignOutButton`) POSTs `/auth/playaos/logout`; `SessionMonitor` no longer creates the legacy auth client under `playaos`. New guard `src/lib/playaos/legacy-db.guard.test.ts` fails when a page, route, action or MCP module imports a legacy Supabase client without a backend decision; its `PENDING_DISPOSITION` list (non-D6 paths still on legacy) must be empty before the flip.
- Sentry feedback follows desktop media-query changes. Crash reporting uses the shared browser event filter before exposing an event ID, and the global crash screen loads its own styles and keeps its report action inside the viewport. Auth & Access intent updated; existing Sentry/Axiom decision unchanged. The real SDK capture-path regression now flushes and waits for delivery instead of sleeping 250 ms. Push retry tests reject every attempt and advance fake timers, preventing accidental real-network retries in CI.
- Browser sign-in under `PLAYAOS_BACKEND=playaos` goes through PlayaOS OAuth (authorization code + PKCE, confidential client; playa-os ADR-102, PLA-1380). New `/auth/playaos/{start,callback,logout}` routes, a sealed `playaos_session` cookie refreshed by the proxy (a failed refresh never rewrites it), `getMemberToken()` returning the PlayaOS access token, a single "Sign in with PlayaOS" login action, and the apply Google button handing off with `next=/apply`. `resolvePostAuthRedirect` no longer reads legacy `profiles` under `playaos`. New server-only env: `NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL`, `NEXT_PUBLIC_PLAYAOS_CONFIDENTIAL_CLIENT_ID`, `PLAYAOS_CLIENT_SECRET`, `PLAYAOS_OAUTH_REDIRECT_URI`, `PLAYAOS_SESSION_SECRET`. Legacy sign-in is untouched; the flip prerequisites are in `docs/runbooks/playaos-backend-flip.md`.
- The admin packing list reads categories, camp items, and year-scoped usage counts through `getPlayaos(memberToken).packing.getAdminPageData()` (PlayaOS API #2127; `@playaos/api-client` → ^0.53.0). Removed the obsolete priority field and controls per PlayaOS ADR-036. Category and item CRUD writes remain Supabase-backed and block shutdown until equivalent API operations are available.
- The admin shelters table and placement map now read shelter rows through the PlayaOS facade (playa-os #2126; `@playaos/api-client` → ^0.52.0), and RV dues badges use the existing dues facade. The legacy backend retains the equivalent shelter/profile join. The member-picker profile list and shelter slot-limit setting remain direct Supabase reads; shelter CRUD, assignment, ownership, status, and placement writes also remain Supabase-backed and are still shutdown blockers. Existing table/map behavior and ordering are preserved.
- The admin shifts page now reads planner rows, shift types, important dates, and member-tag assignments through `getPlayaos(memberToken).shifts.getAdminPageData(year)` (PlayaOS API #2125; `@playaos/api-client` → ^0.51.0). Existing planner/calendar components and write actions remain unchanged; all shift/type/signup writes still use Supabase and remain shutdown blockers.
- The admin tickets page now reads member ticket and vehicle-pass rows through
  `getPlayaos(memberToken).tickets.getAdminPageData(year)` using API client 0.50.0. Search,
  status filters, and stats still operate on the full year roster. The legacy facade retains the
  Supabase query; ticket and vehicle-pass writes remain on Supabase and are still shutdown blockers.
  Ticket-tracking feature intent is unchanged: this changes data source, not camp behavior.
- The admin bikes page reads camp-owned inventory, active bike types, and year-filtered open rentals through `getPlayaos(memberToken).bikes.getAdminPageData(year)` (PlayaOS API #2122; `@playaos/api-client` → ^0.49.0). Bike-interest reads and DustJunkie reservations remain on their existing sources. Supabase writes remain a shutdown blocker: checkout/return, inventory creation, payment marking, inventory/rental status updates, bike-interest nudges, and booking-link delivery need PlayaOS write support before Waffles-admin Supabase can be retired.
- The admin member-tags page reads through the PlayaOS facade (PLA-1189): tags with assignment counts, bulk tag assignments, and active/pending profiles now come from `getPlayaos(memberToken).tags.getAdminPageData()`. The legacy domain retains the page's Supabase reads; tag create/update/delete/assignment writes remain on Supabase (Wave 3). API support was added in playa-os #2117; client remains ^0.48.0.
- The admin documents overview, detail, and signed-documents pages read through the PlayaOS facade (PLA-1189). The new `documents` domain reads admin documents/signatures and active profiles from PlayaOS; API document content maps to legacy `html_content` only when it is a string. Sections, app config, downloads, and all writes remain on Supabase. `@playaos/api-client` → ^0.48.0.
- The admin meetings page reads through the facade (PLA-1189): the meetings list (with date options and their
  RSVPs) now comes from `getPlayaos(memberToken).meetings.listMeetings({ year })`. The new `meetings` domain's
  `legacy` half holds the page's Supabase read verbatim; its `playaos` half calls `GET /meetings` (playa-os
  PLA-1354/1355, newest-first). Create/delete stay on Supabase (Wave 3). `@playaos/api-client` → ^0.45.0.
- The bookkeeping pages read through the facade (PLA-1189): `active-year` via `bookkeeping.listYears()` and `exports`
  via `bookkeeping.getExportPreview()`. The new `bookkeeping` domain's `legacy` half holds the pages' Supabase reads
  verbatim; its `playaos` half calls `GET /bookkeeping/years` + `/bookkeeping/export-preview` (playa-os PLA-1345).
  Year-close writes stay on Supabase (Wave 3). `@playaos/api-client` → ^0.44.0.
- The reports pages read through the facade (PLA-1189): `build-strike` via `reports.getBuildStrike`, `engagement`
  via `reports.getEngagement`, and `meals` via `reports.listMealHeadcount`. The new `reports` domain's `legacy` half
  holds the pages' Supabase reads verbatim; its `playaos` half calls `GET /reports/build-strike` (new, PLA-1343),
  `/admin/dues/status` (now with `has_logged_in`), and `/logistics/headcount`. `/admin/reports/readiness` stays on the
  gates domain. `@playaos/api-client` → ^0.42.0.
- The admin logistics dashboard reads through the facade (PLA-1189): the summary tiles, daily census, and the
  RV/shelter/t-shirt breakdowns now come from `getPlayaos(memberToken).logistics.getDashboard({ year })`. The new
  `logistics` domain's `legacy` half holds the page's Supabase view reads verbatim; its `playaos` half calls
  `GET /logistics/summary` + `/headcount` + `/breakdowns` (playa-os PLA-1342). The shelter slot-limits editor stays on
  Supabase — playa-os has no equivalent setting. `@playaos/api-client` → ^0.41.0.
- The member checklist reads through the facade (PLA-1189): the template categories/items, this year's progress, and
  the member's custom items now come from
  `getPlayaos(memberToken).onboarding.getChecklist({ isFirstTimer, year })`. The new `onboarding` domain's `legacy` half
  holds the page's four Supabase reads verbatim; its `playaos` half combines `GET /onboarding/checklist` + `/progress` +
  `/custom-items` (playa-os PLA-1340, which added `checklist_items.priority`). `@playaos/api-client` → ^0.40.0.
- The admin audit page reads through the facade (PLA-1189): `email_logs` and `webhook_logs` now go through
  `getPlayaos(memberToken).audit.listEmailLogs()` / `.listWebhookLogs()`. The new `audit` domain's `legacy` half holds
  the page's Supabase reads verbatim; its `playaos` half calls `GET /audit/email-logs` + `/audit/webhook-logs`
  (playa-os PLA-1338), flattening the recipient name into the timeline's `user` shape. `@playaos/api-client` → ^0.39.0.
- The admin dues page reads through the facade (PLA-1189): `member_dues_status` and `dues_summary` now go through
  `getPlayaos(memberToken).dues.listStatus()` / `.listSummary()`, and `getDuesTypePayors` delegates to
  `.dues.listTypePayors()`. The new `dues` domain's `legacy` half holds the page's Supabase reads verbatim; its
  `playaos` half calls `GET /admin/dues/status`, `/summary`, and `/payors` (playa-os PLA-1336), normalizing the
  API's numeric strings back to numbers. `@playaos/api-client` → ^0.38.0.
- The application **detail** page's record read now goes through the facade: `getPlayaos(memberToken).applications.getById(id)`
  (PLA-1332). The domain's `legacy` half keeps the `applications` + `profiles` join verbatim; the `playaos` half calls
  `GET /admin/applications/{id}`, which now carries the applicant birthday plus `socials`, `interviewer_notes`, and
  `interview_red_flags`. Activity, admins, and the latest interview booking stay on Supabase. `@playaos/api-client` → ^0.37.0.
- The admin applications page reads through the PlayaOS backend facade (PLA-1189). `getApplications` and
  `checkCapacity` now delegate to `getPlayaos(memberToken).applications.listAdmin()` / `.capacity()`. The new
  `applications` domain's `legacy` half holds the previous Supabase reads verbatim (so the flag stays exercised),
  and its `playaos` half calls `GET /admin/applications` + `/admin/applications/capacity`, following the cursor
  so the unpaginated list is preserved. `@playaos/api-client` bumps to ^0.36.0. No visual change.
- Shared admin links now unfurl descriptively in chat apps (Slack, iMessage, WhatsApp…). Unfurl bots carry no
  auth cookies, so the middleware 307s `/admin/*` to `/login?redirect=<path>`; the login page's
  `generateMetadata` now resolves that param against a static route→title/description map
  (`src/lib/og/share-preview.ts`) and serves per-page OG/Twitter tags plus a branded 1200×630 card from the new
  public `/api/og` image route. Only static page descriptions are served to logged-out requests — never camp
  data — and `/api/og` renders only titles from the map, not caller-supplied text. A completeness test fails
  when a new admin page lacks a map entry.
- Shelter invites are now an autocomplete picker instead of a free-text name search. The owner-only candidate
  list is scoped to members attending the current camp year (`attendance_response = 'attending'`), minus the
  owner and anyone already assigned or invited to that shelter. It is fetched once by
  `listShelterInviteCandidates` and searched locally with `match-sorter` over first name, last name, the rendered
  display name, and — as an in-order subsequence — the local part of the email. The email domain only matches when
  the query contains an `@`: subsequence-matching a whole address lets a shared provider domain match nearly every
  query, so `ampl` would otherwise return the entire camp. Rows show avatar plus first name and last initial only;
  email is matched against but never rendered.
- `daily_headcount` now publishes three numbers instead of one: `total_present` (attending with known dates
  covering the day — ops truth), `unknown_dates` (attending members who never supplied travel dates), and
  `projected_present` (unknowns distributed along the known arrival/departure curve). `kitchen_ingredient_needs`
  scales food off `projected_present`, since under-ordering at BRC cannot be fixed mid-event while over-ordering
  only costs money. Migration `00292`.

### Fixed
- `daily_headcount` counted members with no arrival/departure dates as present on every day of the camp, and
  applied no `attendance_response` filter — 49 of 94 camp-year rows have no dates at all, so peak day read 93
  when 41 people had confirmed dates covering it. Migration `00291`.
- Headcount tab of the Google Sheets export reported zeros for gluten-free, dairy-free, and nut allergies: the
  `daily_headcount` view matched hyphenated keys (`gluten-free`) while the profile form writes underscored ones
  (`gluten_free`). The view now normalizes on read (lowercase, `-`/space → `_`), which also picks up title-cased
  legacy values (`Vegetarian`, `Dairy-free`, `Nut allergy`). Added Shellfish / Egg / Wheat / Other columns
  (migration `00290`) — the Google Sheet's Headcount tab needs matching row-1 headers or SheetDB drops them.
- Restored DustJunkie bike catalog availability by matching the live 2026 booking payload: fallback rental prices,
  fixed catalog options, sold-out states, camp-delivery inventory pools, and a larger Bike fetch limit.

---
*Last Updated: 2026-10-06*

## 2026-10-09 — Cutover review corrections

- Bike reads/writes, bike administration, meal phases and checklist progress use the organization’s active camp year under PlayaOS.
- Sheets sync chooses the bookkeeping domain backend consistently for rehearsal overrides, avoiding recursive legacy dispatch.
- API documentation distinguishes retained mobile-host authentication and web-host 410 endpoints; no replacement hostname is claimed.
- Page cutover tests isolate client UI boundaries; the notification component remains tested separately.
- Shelter member selection explicitly requests name order; notification settings imports the pure role predicate directly rather than loading the server auth/query barrel.

## 2026-10-09 — Member API attendance history (WAF-380)

- Profile PATCH forwards personal attendance history to the authenticated canonical profile operation. The legacy host preserves annual records by updating attendance flags; lookup failures do not fabricate empty history. The member API reference describes limits, read semantics, deployment order and legacy partial-write limits.
- Project intent now requires nondestructive history edits; [decision 009](../decisions/009-mobile-attendance-history.md) records the additive SDK type bridge and retained-host behavior. Auth/access acceptance and project intent now require nondestructive self-history updates. Dues and ticket intent remain unchanged: no member identity or ticket write permissions are added.

## 2026-10-09 — Mobile profile annual target

Profile GET returns backend and pinned annual-year metadata; PATCH accepts an optional captured year without changing installed-client defaults. Mobile replay activation remains separate.
- Verification: 537 test files / 7,498 tests passed, including 53 focused profile/facade tests; full-source Biome, TypeScript, and production Next.js build passed. No deploy or backend activation performed.

## 2026-10-09 — Bound mobile profile saves

Profile GET advertises guarded-write capability version 1. Optional PATCH expected profile/backend values reject transition races with 409 before any write. Installed-client payloads remain valid; deploy this additive contract before releasing migrated mobile saves.
- Verification: all 537 test files / 7,502 tests passed, including 51 focused profile-route tests; TypeScript, full-source Biome, and the production Next.js build passed. No deployment or backend flag change performed.

## 2026-10-09 — Member shift read migration

- Member shift reads fail explicitly when legacy profile, annual-travel or signup lookup fails.
- Canonical view tests verify member-domain forwarding, captured date, IDs and rejection without legacy fallback.
- The parity generator reported zero entries because its stored baseline commit is unavailable in this checkout. Its watermark/output changes were discarded to avoid silently skipping unexamined history. No new canonical implementation is required for these legacy read-error guards.
- Native authentication activation and device verification remain separate gates.
- Assigned shifts with missing optional types remain in the API list with `type: null`, matching the prior native read behavior.
- Verification passed: 538 files / 7,510 tests, 52 focused shift adapter tests, full-source Biome, TypeScript, changed-documentation links and production Next.js/Turbopack build. Mobile read migration is committed locally as `d5ef22b`; no deployment or native cutover is claimed.
- Local verification: 539 files / 7,537 tests passed; final directory checks passed 64 tests after the dynamic-select typing correction. TypeScript, source lint and production build passed. The unavailable historical parity baseline was not advanced.

## 2026-10-10 — Member inbox adapter

- Added authenticated inbox reads and selective receipts for both backends, safe message fields, explicit unread counts and captured profile/backend write expectations.
- [Decision 011](../decisions/011-mobile-inbox.md) records the server-only bridge and legacy latest-100 limit. Deploy the canonical prerequisite before this adapter and mobile.

- Verification: 541 files / 7,567 tests passed, plus 30 final inbox-focused tests. TypeScript, full-source Biome, production Next.js/Turbopack build and 66 mesh links passed. The parity generator's unavailable historical baseline was not advanced; generated output/watermark changes were discarded. No push, deployment or backend activation performed.

## 2026-10-10 — Mobile camp dates

- Added bearer-authenticated visible camp dates with server-owned active year under PlayaOS and calendar-year legacy compatibility. The mobile facade is pinned to the canonical backend, preventing rehearsal overrides from routing these reads to legacy storage.
- [Decision 012](../decisions/012-mobile-camp-dates.md) records the contract. Dashboard aggregation and packing/offline-write migration remain separate.

- Verification: the full run passed 7,571 tests, with six capacity tests blocked by a setup timeout under host load; all six passed on isolated rerun, alongside the final date/facade checks (18 tests). TypeScript, full-source Biome, production Next.js/Turbopack build and 74 context/API documentation links passed. The unavailable historical parity baseline was not advanced. No push/deployment or native activation performed.


## 2026-10-11 — Legacy mobile dashboard parity foundation

- Corrected completed-signature subtraction and annual signable-document scope.
- Added base-dues/attendance status, year, and JSON section failures; nullable amounts stay unknown.
- Added validated upcoming cutoff and visible-date/annual-shelter filters.
- At this prerequisite commit canonical dispatch was still rejected. The later canonical adapter and native adoption in this consolidated PR supersede that temporary gate.
- [Decision: Mobile dashboard parity foundation](../decisions/013-mobile-dashboard-parity.md).
- Validation: 542 test files / 7,573 tests pass, including 13 focused dashboard tests.
  TypeScript, Biome across 1,710 source files, and the Next.js production build pass.
  No live backend/device acceptance, push, or deployment.


## 2026-10-11 — Member profile review corrections

- Annual profile read failures now fail the response instead of returning unknown fields as empty. Current attendance follows the explicit annual response rather than row existence. Clarified captured-year write behavior and historical dashboard prerequisite notes.

- Profile feature intent is unchanged: these corrections restore its existing attendance and unavailable-data behavior. Captured-year targeting remains the accepted replay contract.

- Verification: all 543 test files / 7,584 tests pass, including annual read failure and explicit attendance response regressions. Source lint, TypeScript, and the Next.js production build pass.

## 2026-10-11 — Preserve unconfirmed history on profile round trips

- Resubmitting a retained legacy history year no longer promotes its null/undecided attendance response to attending. New selections and explicit annual responses retain their existing behavior. Profile feature intent is unchanged; this prevents incidental confirmation during a profile save. Updated the attendance decision and added both response regressions.

- Verification: all 543 test files / 7,586 tests pass, including both retained response regressions; source lint, TypeScript, and the production build pass.

## 2026-10-11 — Independent web host preparation

- Created the GitHub-linked `waffles-playaos-web` Vercel project with reviewed PlayaOS environment settings and a separate session secret. Automatic production builds remain disabled during acceptance.
- Middleware preserves the app-to-apex redirect only on the legacy backend, allowing the separate PlayaOS web host to serve browser and OAuth requests.
- Domain movement, installed-device acceptance and production OAuth rehearsal are pending; staging deployment is not cutover certification.

- Provisioned a dedicated Waffles web API key and confidential OAuth client, installed Sensitive credentials in Vercel, and verified camp-scoped API access and member-token enforcement. Browser sign-in acceptance remains pending.

## 2026-10-11 — Waffles dashboard and mobile maintenance bridge

- Replaced the PlayaOS-mode admin dashboard link-out with a local Waffles hub using the existing canonical reports API, verified admin access and active camp year. Read failures show a reload action.
- Added an independent, uncached maintenance response for member/admin API requests carrying Authorization. Cookie-based browser adapters keep their existing route authentication. It preserves route-owned bearer auth when off and does not stop cron or webhook routes. Direct legacy mobile database writes still require separate acceptance.

## 2026-10-12 — Remaining mobile API parity

- Added authenticated dues and directory helper reads for native migration.
- Packing now exposes versioned account/backend/year context and rejects stale bound writes while preserving
  older unbound clients. Canonical statuses carry their captured year through the existing API contract.
- Canonical dues remains an explicit website handoff; no invented widget, scholarship or payment state.

### WAF-380 review corrections

- Directory options preserve confirmed non-owner shelter membership despite the owner-only shelter policy,
  through an authenticated self/year-scoped server read; no policy or public access change.
- Scholarship checkout reads use the server year. Malformed packing delete JSON returns a client error.
- Directory response documentation now includes the server-owned year for both backends.

### Canonical webhook test isolation

- The canonical page/delegation test now isolates unused legacy payment, email and push replay dependencies
  with fail-fast handlers. Real legacy webhook tests remain independent; no timeout or retry change.

## 2026-10-18 — Candidate password onboarding

- Replaced the OAuth client's broken legacy password form with the existing account-settings link and explicit optional continuation. Added regression coverage for absent legacy sessions and retained legacy password behavior.
- The two active imported agreements were repaired with guarded source-content/publication backfills; existing signatures were preserved. Actual browser signature acceptance remains pending.

- The same candidate audit found the member shell omitted the local Admin Panel link for super admins. Both admin roles now retain that link behind member onboarding, with regression coverage; admin authorization is unchanged.

- CI exposed a cold dynamic-import timeout in the unrelated bike checkout fixture. The existing legacy module is now loaded during test collection; assertions, timeouts, and product behavior are unchanged.

- Review coverage also retains the role-gated Admin Panel link in the full-screen attendance header for unanswered, undecided and not-attending staff; ordinary members remain gated and see no admin link.

## 2026-10-18 — Advance the document gate after signing

- Confirmed both reported member signatures and signed PDFs exist; no signature data was rewritten.
- Document-signing invalidation now includes the member layout that owns onboarding gates, in addition to the document page.
- Regression coverage exercises both sequential signatures with updated unsigned-document props and verifies the parent layout refresh boundary.

## 2026-10-18 — Shared API-owned onboarding

The PlayaOS member layout consumes the canonical next gate and remaining count through the facade. Shared kit forms/container own progression and retries; Waffles supplies branding, menu, and authenticated actions. Legacy production retains its existing workflow. Onboarding writes use the active camp year, parent layout invalidation includes the route group, and document progress retains its full total after unsigned lists shrink. Coordinated release with PlayaOS ADR-116; validation and deployment receipts follow in PR #662.


## 2026-10-21 — Legacy Apple notification repair

- Accept signed JSON/form notifications, deactivate the correct profile with `inactive`, and remove banned-user sessions through a service-only RPC.
- Cleanup/key-service failures return retryable errors; independent revocations still run.
- Added regression and PostgreSQL isolation/cascade/grant tests. Provider setup remains pending; no production account changes.
- [Decision 020](../decisions/020-legacy-apple-revocation.md); [Auth & Access](../intent/feature-auth-access.md).

- Review follow-up: permit account deactivation despite a current-year application; preserve all other status-pair rules and add seven PostgreSQL regression checks (red against the original trigger).

## 2026-10-23 — Shared member documents (playa-3nz.2)

The member document route uses `MemberDocumentHub` from the public kit. The host
keeps authenticated document actions, legacy-record translation and its existing
file renderer. Shared signing, current/historical resources and signed-copy
receipts replace the local document-list implementation. Canonical read retries
retain saved receipts and gate refresh without repeating a signature write.
The existing backend switch, camp resource link and signed records are preserved.
See root ADR-122 and the API-owned onboarding decision; staged appearance and
member acceptance remain release gates.


## 2026-10-24 — Shared member shifts (playa-3nz.5)

Wafflecamp adopts the public assigned-schedule presentation while retaining its
travel lock and read-only web behavior. BRC uses shared opportunity/signup
controls with verified camp identity and active year, preserving the embed
self-service waitlist protocol. Signup receipts survive failed confirmation
reads and only the read is retried. Canceled/queued rows do not fill capacity;
member APIs enforce published schedules, and cancellation promotes only after
an occupied slot is released under the shared shift lock. SDK lifecycle fields
are additive. Validation evidence lives in Beads; authenticated staged parity
acceptance remains separately tracked.


## 2026-10-27 — Sentry reliability fixes (playa-1zhnc)

- Retired the inherited Vercel schedule definitions so new deployments do not register legacy jobs. Scheduler disablement for staging and live projects is recorded in the [host decision](../decisions/014-independent-playaos-web-host.md); [canonical ownership](../../../../context/decisions/031-node-scheduled-jobs-via-api.md) remains unchanged.
- Paused background refresh while offline; reconnect still refreshes, cancelled requests do not generate errors, and genuine failures remain visible.
- Filtered the confirmed injected Vercel-toolbar storage failure without filtering application storage errors or mixed stacks. [Auth/access intent](../intent/feature-auth-access.md) records the behavior; existing facade and authorization decisions are unchanged.
- Waffles recognizes the API’s explicit disabled DustJunkie integration response and shows a disabled-rentals state without logging three expected errors. Other 403 responses and vendor outages remain failures (WAFFLES-ADMIN-A5).

## 2026-10-27 — Offline notification startup

- Initial and remounted notification listeners skip inbox requests while offline and load on reconnect. Online API failures remain reportable.
- Regression reproduces the initial-fetch bypass identified in PR #2193; the online guard now lives inside the inbox refresh callback so every caller shares it.

## 2026-10-28 — Reviewer seeder credential input

PR2194 exact-secret scanning found a hardcoded reviewer password in the retained legacy seeder. Require `APPLE_REVIEWER_PASSWORD` from a private environment and stop printing it. This does not authorize running the seeder against the retired backend or changing its production write freeze.
